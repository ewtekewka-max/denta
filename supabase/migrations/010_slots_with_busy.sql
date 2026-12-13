-- ============================================================
--  Миграция 010
--  Все слоты дня с пометкой: свободно / занято / обед / прошло.
--
--  Зачем: раньше занятое время просто исчезало из списка, и пациент
--  не понимал, почему в 14:00 пусто, а в 15:00 есть. Теперь видно
--  весь день целиком, занятые часы помечены и недоступны для выбора.
--
--  free_slots() остаётся как был — им по-прежнему пользуются для
--  проверки занятости перед записью.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

create or replace function public.day_slots(p_doctor uuid, p_date date)
returns table (slot_time time, slot_state text)
language plpgsql security definer stable set search_path = public as $$
declare
  d       record;
  step    interval;
  t       time;
  v_dow   int;
  v_from  time;
  v_until time;
begin
  select * into d from public.doctors where id = p_doctor;
  if d is null then return; end if;

  v_dow := extract(dow from p_date)::int;

  -- воскресенье — выходной: ни слотов, ни пометок
  if v_dow = 0 then return; end if;

  step := make_interval(mins => greatest(coalesce(d.slot_step, 60), 5));

  v_from  := d.work_start;
  v_until := d.work_end;

  -- суббота: с 10:00, последняя запись в 17:00, приём до 18:00
  if v_dow = 6 then
    v_from  := greatest(d.work_start, time '10:00');
    v_until := least(d.work_end,      time '18:00');
  end if;

  t := v_from;

  while t + step <= v_until loop
    if v_dow = 6 and t > time '17:00' then exit; end if;

    slot_time := t;

    if p_date = current_date and t <= localtime then
      slot_state := 'past';

    elsif d.lunch_start is not null and d.lunch_end is not null
          and (p_date + t, p_date + t + step)
              overlaps (p_date + d.lunch_start, p_date + d.lunch_end) then
      slot_state := 'lunch';

    elsif exists (
      select 1 from public.doctor_busy(p_doctor, p_date) b
       where (p_date + t, p_date + t + step)
             overlaps (p_date + b.s, p_date + b.e)
    ) then
      slot_state := 'taken';

    else
      slot_state := 'free';
    end if;

    return next;
    t := t + step;
  end loop;

  return;
end $$;

grant execute on function public.day_slots(uuid, date) to anon, authenticated;

-- ============================================================
--  ПРОВЕРКА: ближайшие дни по одному врачу
--  Ожидаем: пн — 10 строк (09:00…18:00, из них 13:00 = обед,
--                значит свободных 9),
--           сб — 7 строк 10:00…17:00,
--           вс — ни одной строки.
-- ============================================================

select g.day::date                          as дата,
       to_char(g.day, 'Dy')                 as день,
       (select count(*) from public.day_slots(d.id, g.day::date))                        as всего,
       (select count(*) from public.day_slots(d.id, g.day::date) s where s.slot_state = 'free')  as свободно,
       (select count(*) from public.day_slots(d.id, g.day::date) s where s.slot_state = 'taken') as занято,
       (select string_agg(s.slot_time::text, ' ' order by s.slot_time)
          from public.day_slots(d.id, g.day::date) s where s.slot_state = 'free')         as свободные_часы
  from public.doctors d
  cross join generate_series(current_date, current_date + 6, interval '1 day') g
 where d.is_active
 order by d.name, g.day;
