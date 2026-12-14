-- ============================================================
--  Миграция 009 (исправлена)
--  Слоты каждый час: 09:00, 10:00, 11:00… вместо 30 минут.
--
--  ИСПРАВЛЕНО: extract(minute from new.time) не работал —
--  appointments.time имеет тип TEXT. Теперь через safe_time().
--  Этот триггер падал бы не при запуске, а при первой записи
--  пациента: plpgsql проверяет типы только при выполнении.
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

-- ============================================================
--  1. ШАГ СЛОТА = 60 МИНУТ
-- ============================================================

update public.doctors set slot_step = 60;

alter table public.doctors alter column slot_step set default 60;

-- ============================================================
--  2. СТОРОЖ: ЗАПИСЬ ТОЛЬКО НА НАЧАЛО ЧАСА
--     Проверяет только НОВОЕ время: старую запись на 09:30 можно
--     подтвердить или отменить, но перенести на 09:30 — уже нет.
-- ============================================================

create or replace function public.guard_hour_alignment()
returns trigger language plpgsql set search_path = public as $$
declare
  v_time time;
begin
  v_time := public.safe_time(new.time);

  -- если время разобрать не удалось — не блокируем
  if v_time is null then return new; end if;

  if (tg_op = 'INSERT' or new.time is distinct from old.time)
     and extract(minute from v_time) <> 0 then
    raise exception 'Приём начинается в начале часа: 09:00, 10:00, 11:00…'
      using errcode = 'P0001', hint = 'HOUR_ALIGNED';
  end if;

  return new;
end $$;

drop trigger if exists trg_hour_alignment on public.appointments;
create trigger trg_hour_alignment
  before insert or update of time on public.appointments
  for each row execute function public.guard_hour_alignment();
