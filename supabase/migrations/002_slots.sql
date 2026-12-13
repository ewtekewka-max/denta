-- ============================================================
--  Implantatas — миграция 002 (переработана)
--  График врача, длительность приёма, слоты по 30 минут,
--  защита от двойной записи, ссылка пациента на свою запись.
--
--  ЗАПУСКАТЬ ТОЛЬКО ОДИН ФАЙЛ: этот.
--  Порядок важен: сначала все колонки, потом всё, что их использует.
--
--  Supabase выполняет скрипт в одной транзакции: любая ошибка
--  откатывает ВСЁ. Поэтому колонки добавляются в самом начале.
--
--  Файл можно запускать повторно — все определения идемпотентны.
-- ============================================================

create extension if not exists btree_gist;

-- ============================================================
--  1. КОЛОНКИ — ДО ЛЮБОГО ИСПОЛЬЗОВАНИЯ
-- ============================================================

-- график врача
alter table public.doctors add column if not exists work_start  time not null default '09:00';
alter table public.doctors add column if not exists work_end    time not null default '19:00';
alter table public.doctors add column if not exists lunch_start time;
alter table public.doctors add column if not exists lunch_end   time;
alter table public.doctors add column if not exists slot_step   int  not null default 30;

update public.doctors
set lunch_start = '13:00', lunch_end = '14:00'
where lunch_start is null;

-- длительность услуг
alter table public.services add column if not exists duration_min int not null default 60;

update public.services set duration_min = 30  where name ilike 'Консультация%';
update public.services set duration_min = 30  where name ilike 'Снимок%';
update public.services set duration_min = 90  where name ilike 'Лечение кариеса%';
update public.services set duration_min = 90  where name ilike 'Лечение каналов%';
update public.services set duration_min = 60  where name ilike 'Профессиональная чистка%';
update public.services set duration_min = 60  where name ilike 'Удаление зуба%';
update public.services set duration_min = 120 where name ilike 'Имплант%';
update public.services set duration_min = 90  where name ilike 'Коронка%';
update public.services set duration_min = 60  where name ilike 'Брекеты%';
update public.services set duration_min = 45  where name ilike 'Детский%';

-- поля записи
alter table public.appointments add column if not exists duration_min int not null default 60;
alter table public.appointments add column if not exists patient_id uuid
  references public.patients(id) on delete set null;
alter table public.appointments add column if not exists public_token uuid
  not null default gen_random_uuid();
alter table public.appointments add column if not exists updated_by uuid;

create unique index if not exists appointments_token_key
  on public.appointments (public_token);

-- ============================================================
--  2. ЗАЩИТА ОТ ДВОЙНОЙ ЗАПИСИ
--     time хранится как text, а text::time НЕ immutable,
--     поэтому генерируемую колонку использовать нельзя.
--     Обычная колонка + триггер.
-- ============================================================

alter table public.appointments drop column if exists slot_range;
alter table public.appointments add column slot_range tsrange;

create or replace function public.fill_slot_range()
returns trigger language plpgsql as $$
begin
  new.slot_range := tsrange(
    (new.date + new.time::time),
    (new.date + new.time::time) + make_interval(mins => coalesce(new.duration_min, 60)),
    '[)'
  );
  return new;
end $$;

drop trigger if exists trg_fill_slot_range on public.appointments;
create trigger trg_fill_slot_range
  before insert or update of date, time, duration_min on public.appointments
  for each row execute function public.fill_slot_range();

-- заполнить существующие записи (только с корректным временем)
update public.appointments a
set slot_range = tsrange(
  (a.date + a.time::time),
  (a.date + a.time::time) + make_interval(mins => coalesce(a.duration_min, 60)),
  '[)'
)
where a.slot_range is null
  and a.time ~ '^\d{1,2}:\d{2}';

-- запрет двух приёмов в одно время у одного врача
alter table public.appointments drop constraint if exists appointments_no_overlap;

do $$
begin
  alter table public.appointments
    add constraint appointments_no_overlap
    exclude using gist (doctor_id with =, slot_range with &&)
    where (status <> 'cancel' and doctor_id is not null);
exception
  when others then
    raise notice 'Пересечения в существующих записях — ограничение не добавлено: %', sqlerrm;
end $$;

-- одна заявка с сайта на телефон в ту же дату
create or replace function public.guard_patient_duplicate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'site' and exists (
    select 1 from public.appointments a
    where regexp_replace(a.phone, '[^0-9]', '', 'g') =
          regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g')
      and a.date = new.date
      and a.status <> 'cancel'
  ) then
    raise exception 'На эту дату у вас уже есть запись'
      using errcode = 'P0001', hint = 'DUPLICATE_BOOKING';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_duplicate on public.appointments;
create trigger trg_guard_duplicate
  before insert on public.appointments
  for each row execute function public.guard_patient_duplicate();

-- ============================================================
--  3. БЛОКИРОВКИ ГРАФИКА (операция, обучение, личное)
-- ============================================================

create table if not exists public.doctor_blocks (
  id         uuid primary key default gen_random_uuid(),
  doctor_id  uuid not null references public.doctors(id) on delete cascade,
  block_date date not null,
  start_time time not null,
  end_time   time not null,
  reason     text,
  created_by uuid,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);

create index if not exists doctor_blocks_lookup
  on public.doctor_blocks (doctor_id, block_date);

alter table public.doctor_blocks enable row level security;

drop policy if exists blocks_read on public.doctor_blocks;
drop policy if exists blocks_staff on public.doctor_blocks;

create policy blocks_read on public.doctor_blocks
  for select using (true);

create policy blocks_staff on public.doctor_blocks
  for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- ============================================================
--  4. ЗАНЯТЫЕ И СВОБОДНЫЕ СЛОТЫ
-- ============================================================

create or replace function public.doctor_busy(p_doctor uuid, p_date date)
returns table (s time, e time)
language sql security definer stable set search_path = public as $$
  select a.time::time,
         (a.time::time + make_interval(mins => coalesce(a.duration_min, 60)))::time
  from public.appointments a
  where a.doctor_id = p_doctor
    and a.date = p_date
    and a.status <> 'cancel'
    and a.time ~ '^\d{1,2}:\d{2}'
  union all
  select b.start_time, b.end_time
  from public.doctor_blocks b
  where b.doctor_id = p_doctor
    and b.block_date = p_date;
$$;

create or replace function public.free_slots(p_doctor uuid, p_date date)
returns setof time
language plpgsql security definer stable set search_path = public as $$
declare
  d record;
  step interval;
  t time;
begin
  select * into d from public.doctors where id = p_doctor;
  if d is null then return; end if;

  step := make_interval(mins => greatest(coalesce(d.slot_step, 30), 5));
  t := d.work_start;

  while t + step <= d.work_end loop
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

grant execute on function public.doctor_busy(uuid, date) to anon, authenticated;
grant execute on function public.free_slots(uuid, date) to anon, authenticated;

-- ============================================================
--  5. ССЫЛКА ПАЦИЕНТА НА СВОЮ ЗАПИСЬ
-- ============================================================

create or replace function public.appointment_by_token(p_token uuid)
returns table (
  id uuid, appt_date date, appt_time text, status text, service text,
  doctor_name text, patient_name text, comment text, duration_min int
)
language sql security definer stable set search_path = public as $$
  select a.id, a.date, a.time, a.status, a.service,
         coalesce(d.name, 'Любой свободный врач'), a.name, a.comment, a.duration_min
  from public.appointments a
  left join public.doctors d on d.id = a.doctor_id
  where a.public_token = p_token;
$$;

create or replace function public.cancel_appointment(p_token uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.appointments
  set status = 'cancel', updated_at = now()
  where public_token = p_token and status <> 'cancel';
  return found;
end $$;

create or replace function public.reschedule_appointment(p_token uuid, p_date date, p_time text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  a record;
begin
  select * into a from public.appointments where public_token = p_token;
  if a is null then
    raise exception 'Запись не найдена';
  end if;

  if exists (
    select 1 from public.doctor_busy(a.doctor_id, p_date) b
    where (p_date + p_time::time,
           p_date + p_time::time + make_interval(mins => coalesce(a.duration_min, 60)))
          overlaps (p_date + b.s, p_date + b.e)
  ) then
    raise exception 'Это время уже занято'
      using errcode = 'P0001', hint = 'SLOT_TAKEN';
  end if;

  update public.appointments
  set date = p_date, time = p_time, status = 'new', updated_at = now()
  where public_token = p_token;
  return true;
end $$;

grant execute on function public.appointment_by_token(uuid)               to anon, authenticated;
grant execute on function public.cancel_appointment(uuid)                 to anon, authenticated;
grant execute on function public.reschedule_appointment(uuid, date, text) to anon, authenticated;

-- ============================================================
--  6. ОБЩАЯ ИСТОРИЯ ПАЦИЕНТА
--     Все сотрудники видят. Удалять нельзя никому. Правки фиксируются.
-- ============================================================

alter table public.patients add column if not exists updated_by uuid;
alter table public.visits   add column if not exists updated_by uuid;

create or replace function public.stamp_editor()
returns trigger language plpgsql as $$
begin
  new.updated_by = auth.uid();
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists trg_editor_patients on public.patients;
create trigger trg_editor_patients before update on public.patients
  for each row execute function public.stamp_editor();

drop trigger if exists trg_editor_visits on public.visits;
create trigger trg_editor_visits before update on public.visits
  for each row execute function public.stamp_editor();

drop trigger if exists trg_audit_patients_upd on public.patients;
create trigger trg_audit_patients_upd
  after update on public.patients
  for each row execute function public.log_change();

drop policy if exists patients_scope      on public.patients;
drop policy if exists patients_read_all   on public.patients;
drop policy if exists patients_write_all  on public.patients;
drop policy if exists patients_update_all on public.patients;

create policy patients_read_all on public.patients
  for select to authenticated using (public.is_staff());

create policy patients_write_all on public.patients
  for insert to authenticated with check (public.is_staff());

create policy patients_update_all on public.patients
  for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- политики на DELETE нет — удаление запрещено на уровне базы

drop policy if exists visits_scope      on public.visits;
drop policy if exists visits_read_all   on public.visits;
drop policy if exists visits_write_all  on public.visits;
drop policy if exists visits_update_all on public.visits;

create policy visits_read_all on public.visits
  for select to authenticated using (public.is_staff());

create policy visits_write_all on public.visits
  for insert to authenticated with check (public.is_staff());

create policy visits_update_all on public.visits
  for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- ============================================================
--  7. ЗАПИСИ: видеть могут все сотрудники
-- ============================================================

drop policy if exists appointments_staff_read on public.appointments;
create policy appointments_staff_read on public.appointments
  for select to authenticated using (public.is_staff());

-- ============================================================
--  8. ИТОГОВАЯ ПРОВЕРКА — покажет одну строку
-- ============================================================

select
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'appointments'
     and column_name = 'duration_min')                        as колонка_duration_min,
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'doctors'
     and column_name = 'slot_step')                           as колонка_slot_step,
  (select count(*) from pg_trigger
   where tgname = 'trg_fill_slot_range')                      as триггер_диапазона,
  (select count(*) from pg_constraint
   where conname = 'appointments_no_overlap')                 as запрет_пересечений,
  (select count(*) from information_schema.routines
   where routine_schema = 'public' and routine_name = 'free_slots') as функция_слотов,
  (select count(*) from information_schema.tables
   where table_schema = 'public' and table_name = 'doctor_blocks')  as таблица_блокировок;
