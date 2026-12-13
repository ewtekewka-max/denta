-- ============================================================
--  Миграция 009
--  Слоты каждый час: 09:00, 10:00, 11:00… вместо каждых 30 минут.
--
--  Меняется одна настройка врача — slot_step = 60. Функция слотов
--  читает её сама, поэтому переписывать free_slots не нужно.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  1. ШАГ СЛОТА = 60 МИНУТ
-- ============================================================

update public.doctors set slot_step = 60;

alter table public.doctors alter column slot_step set default 60;

-- ============================================================
--  2. СТОРОЖ: ЗАПИСЬ ТОЛЬКО НА НАЧАЛО ЧАСА
--     Отдельный триггер, чтобы не трогать guard_booking_rules()
--     из миграции 003/008.
--
--     Проверяет только НОВОЕ время: старую запись на 09:30 можно
--     подтвердить или отменить, но перенести на 09:30 — уже нет.
-- ============================================================

create or replace function public.guard_hour_alignment()
returns trigger language plpgsql set search_path = public as $$
begin
  if (tg_op = 'INSERT' or new.time is distinct from old.time)
     and extract(minute from new.time) <> 0 then
    raise exception 'Приём начинается в начале часа: 09:00, 10:00, 11:00…'
      using errcode = 'P0001', hint = 'HOUR_ALIGNED';
  end if;
  return new;
end $$;

drop trigger if exists trg_hour_alignment on public.appointments;
create trigger trg_hour_alignment
  before insert or update of time on public.appointments
  for each row execute function public.guard_hour_alignment();

-- ============================================================
--  3. ЕСЛИ ОСТАЛИСЬ ПОЛУЧАСОВЫЕ ЗАПИСИ — ПОКАЗЫВАЕМ
--     Их не трогаем: переносить или нет, решаете вы.
-- ============================================================

select a.date, a.time, a.name, a.status, d.name as врач
  from public.appointments a
  left join public.doctors d on d.id = a.doctor_id
 where a.status <> 'cancel'
   and extract(minute from a.time) <> 0
 order by a.date, a.time;

-- ============================================================
--  ПРОВЕРКА: слоты по дням после перехода на час
--  пн — 09:00…18:00 (9 штук), сб — 10:00…17:00 (7 штук), вс — 0
-- ============================================================

select d.name,
       g.day::date                                    as дата,
       to_char(g.day, 'Dy')                           as день,
       coalesce(array_length(array(
         select 1 from public.free_slots(d.id, g.day::date)
       ), 1), 0)                                      as слотов,
       (select min(s)::text from public.free_slots(d.id, g.day::date) s) as первый,
       (select max(s)::text from public.free_slots(d.id, g.day::date) s) as последний
  from public.doctors d
  cross join generate_series(current_date, current_date + 7, interval '1 day') g
 order by d.name, g.day;
