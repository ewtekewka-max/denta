-- ============================================================
--  Миграция 010 (исправлена)
--  Все слоты дня с пометкой: свободно / занято / обед / прошло.
--
--  Зачем: раньше занятое время исчезало из списка, и пациент
--  не понимал, почему в 14:00 пусто, а в 15:00 есть.
--
--  Проверочные запросы вынесены в 099_check.sql.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  0. ФУНКЦИЯ ПРИВЕДЕНИЯ (нужна, даже если 008 не запускалась)
-- ============================================================

create or replace function public.safe_time(p_text text)
returns time
language sql immutable
as $$
  select case
           when p_text ~ '^\d{1,2}:\d{2}(:\d{2})?$' then p_text::time
         end;
$$;

grant execute on function public.safe_time(text) to anon, authenticated;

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
