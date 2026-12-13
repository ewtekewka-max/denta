-- ============================================================
--  Миграция 008
--  Воскресенье — выходной (записей нет вообще).
--  Суббота — запись только с 10:00 до 17:00.
--
--  Правила зашиты в двух местах:
--    • free_slots()         — какие слоты предлагать пациенту
--    • guard_booking_rules() — что вообще можно записать в таблицу
--
--  Второе важнее первого: даже если кто-то обойдёт форму и отправит
--  запрос напрямую, база не примет запись на воскресенье.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  1. СЛОТЫ: воскресенье закрыто, суббота 10:00–17:00
--     extract(dow): 0 = воскресенье, 6 = суббота
-- ============================================================

create or replace function public.free_slots(p_doctor uuid, p_date date)
returns setof time
language plpgsql security definer stable set search_path = public as $$
declare
  d        record;
  step     interval;
  t        time;
  v_dow    int;
  v_from   time;
  v_until  time;   -- до какого времени слот должен успеть закончиться
begin
  select * into d from public.doctors where id = p_doctor;
  if d is null then return; end if;

  v_dow := extract(dow from p_date)::int;

  -- воскресенье — выходной, свободного времени нет
  if v_dow = 0 then return; end if;

  step := make_interval(mins => greatest(coalesce(d.slot_step, 30), 5));

  v_from  := d.work_start;
  v_until := d.work_end;

  -- суббота: начинаем не раньше 10:00, приём заканчивается к 18:00
  if v_dow = 6 then
    v_from  := greatest(d.work_start, time '10:00');
    v_until := least(d.work_end,      time '18:00');
  end if;

  t := v_from;

  while t + step <= v_until loop
    -- в субботу последняя запись начинается в 17:00
    if v_dow = 6 and t > time '17:00' then exit; end if;

    if not (p_date = current_date and t <= localtime) then
      if not exists (
        select 1 from public.doctor_busy(p_doctor, p_date) b
        where (p_date + t, p_date + t + step)
              overlaps (p_date + b.s, p_date + b.e)
      )
      and not (
        d.lunch_start is not null and d.lunch_end is not null
        and (p_date + t, p_date + t + step)
            overlaps (p_date + d.lunch_start, p_date + d.lunch_end)
      )
      then
        return next t;
      end if;
    end if;

    t := t + step;
  end loop;
  return;
end $$;

grant execute on function public.free_slots(uuid, date) to anon, authenticated;

-- ============================================================
--  2. СТОРОЖ ЗАПИСИ: те же правила, но на уровне таблицы
--     Полностью повторяет прежнюю логику (30 дней, прошлое, лимит 2)
--     и добавляет проверку дня недели и часов в субботу.
-- ============================================================

create or replace function public.guard_booking_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_active int;
  v_phone  text;
  v_dow    int;
begin
  v_dow := extract(dow from new.date)::int;

  -- воскресенье закрыто. Отменённые записи не трогаем: их закрывают
  -- задним числом, и это не должно падать.
  if v_dow = 0 and new.status <> 'cancel' then
    raise exception 'Воскресенье — выходной. Выберите другой день.'
      using errcode = 'P0001', hint = 'CLOSED_DAY';
  end if;

  -- суббота: только с 10:00 до 17:00
  if v_dow = 6 and new.status <> 'cancel'
     and (new.time < time '10:00' or new.time > time '17:00') then
    raise exception 'В субботу записываем с 10:00 до 17:00.'
      using errcode = 'P0001', hint = 'OUT_OF_HOURS';
  end if;

  -- окно записи: не дальше 30 дней и не в прошлом
  if new.date > current_date + 30 then
    raise exception 'Записаться можно не дальше 30 дней вперёд'
      using errcode = 'P0001', hint = 'TOO_FAR';
  end if;

  if new.date < current_date then
    raise exception 'Дата уже прошла'
      using errcode = 'P0001', hint = 'PAST_DATE';
  end if;

  -- лимит только для заявок с сайта: администратор может записать и третий раз
  if new.source = 'site' and new.status <> 'cancel' and new.phone is not null then
    v_phone := regexp_replace(new.phone, '[^0-9]', '', 'g');

    select count(*) into v_active
    from public.appointments a
    where regexp_replace(a.phone, '[^0-9]', '', 'g') = v_phone
      and a.status <> 'cancel'
      and a.date >= current_date
      and a.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

    if v_active >= 2 then
      raise exception 'На этом номере уже 2 активные записи. Отмените одну, чтобы записаться снова.'
        using errcode = 'P0001', hint = 'BOOKING_LIMIT';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists trg_booking_rules on public.appointments;
create trigger trg_booking_rules
  before insert or update of date, time, status on public.appointments
  for each row execute function public.guard_booking_rules();

-- ============================================================
--  3. ЧАСЫ НА САЙТЕ (если правились вручную)
-- ============================================================

update public.settings
   set hours_week = 'Пн–Пт: 09:00 – 19:00 · Сб: 10:00 – 18:00',
       hours_sun  = 'Воскресенье — выходной'
 where id = 1;

-- ============================================================
--  4. ЕСЛИ НА СУББОТУ УЖЕ СТОЯТ ЗАПИСИ ВНЕ ОКНА
--     Показываем их, но не трогаем — решать вам.
-- ============================================================

select a.date, a.time, a.name, a.status
  from public.appointments a
 where extract(dow from a.date) = 6
   and a.status <> 'cancel'
   and (a.time < time '10:00' or a.time > time '17:00');

-- ============================================================
--  ПРОВЕРКА: слоты на ближайшие дни
-- ============================================================

select d.name,
       g.day::date                                   as дата,
       to_char(g.day, 'Dy')                          as день,
       coalesce(array_length(array(
         select 1 from public.free_slots(d.id, g.day::date)
       ), 1), 0)                                     as слотов,
       (select min(s)::text from public.free_slots(d.id, g.day::date) s) as первый,
       (select max(s)::text from public.free_slots(d.id, g.day::date) s) as последний
  from public.doctors d
  cross join generate_series(current_date, current_date + 12, interval '1 day') g
 order by d.name, g.day;
