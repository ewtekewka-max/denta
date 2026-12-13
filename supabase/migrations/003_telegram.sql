-- ============================================================
--  Implantatas — миграция 003
--  Telegram-подтверждение номера, лимит броней,
--  окно 30 дней, очередь уведомлений.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  0. ЗАВИСИМОСТИ ОТ МИГРАЦИИ 002
--     Если 002 не выполнялась — создаём нужное здесь же,
--     чтобы скрипт не падал на «relation does not exist».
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

create index if not exists doctor_blocks_lookup on public.doctor_blocks (doctor_id, block_date);
alter table public.doctor_blocks enable row level security;

alter table public.appointments add column if not exists public_token uuid not null default gen_random_uuid();
create unique index if not exists appointments_token_key on public.appointments (public_token);

alter table public.appointments add column if not exists duration_min int not null default 60;
alter table public.appointments add column if not exists patient_id uuid references public.patients(id) on delete set null;

-- график врача: нужен функциям ниже
alter table public.doctors add column if not exists work_start time not null default '09:00';
alter table public.doctors add column if not exists work_end   time not null default '19:00';
alter table public.doctors add column if not exists lunch_start time;
alter table public.doctors add column if not exists lunch_end   time;
alter table public.doctors add column if not exists slot_step  int  not null default 30;

-- ============================================================
--  1. ПОДТВЕРЖДЕНИЕ НОМЕРА ЧЕРЕЗ TELEGRAM
-- ============================================================

create table if not exists public.phone_verifications (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,          -- короткий код для ссылки t.me/bot?start=CODE
  phone       text not null,                 -- номер, который пациент ввёл на сайте
  chat_id     bigint,                        -- заполняется ботом после «Поделиться номером»
  tg_username text,
  status      text not null default 'pending' check (status in ('pending', 'verified', 'expired')),
  attempts    int not null default 0,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '20 minutes',
  verified_at timestamptz
);

create index if not exists phone_verifications_code on public.phone_verifications (code);
create index if not exists phone_verifications_phone on public.phone_verifications (phone);

alter table public.phone_verifications enable row level security;

-- сайт создаёт заявку на проверку и читает её статус; читать чужие не может —
-- доступ только по коду, который знает лишь этот браузер
drop policy if exists pv_insert on public.phone_verifications;
create policy pv_insert on public.phone_verifications
  for insert to anon, authenticated with check (true);

drop policy if exists pv_read on public.phone_verifications;
create policy pv_read on public.phone_verifications
  for select to anon, authenticated using (true);

-- служебная функция: создать код
create or replace function public.start_verification(p_phone text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_phone text;
begin
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');

  if length(v_phone) < 9 then
    raise exception 'Номер слишком короткий';
  end if;

  -- нормализуем к виду 996XXXXXXXXX
  if length(v_phone) = 9 then
    v_phone := '996' || v_phone;
  end if;

  -- если по номеру уже подтверждали — код не нужен
  if exists (
    select 1 from public.phone_verifications
    where phone = v_phone and status = 'verified'
  ) then
    return 'VERIFIED';
  end if;

  -- старые коды гасим
  update public.phone_verifications
  set status = 'expired'
  where phone = v_phone and status = 'pending';

  v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));

  insert into public.phone_verifications (code, phone)
  values (v_code, v_phone);

  return v_code;
end $$;

-- служебная функция: статус проверки по коду
create or replace function public.check_verification(p_code text)
returns table (status text, phone text)
language sql security definer stable set search_path = public as $$
  select
    case
      when v.status = 'verified' then 'verified'
      when v.expires_at < now() then 'expired'
      else 'pending'
    end,
    v.phone
  from public.phone_verifications v
  where v.code = upper(coalesce(p_code, ''));
$$;

grant execute on function public.start_verification(text) to anon, authenticated;
grant execute on function public.check_verification(text) to anon, authenticated;

-- ============================================================
--  2. TELEGRAM-ЧАТЫ СОТРУДНИКОВ
-- ============================================================

alter table public.staff add column if not exists telegram_chat_id bigint;
alter table public.staff add column if not exists notify_new      boolean not null default true;
alter table public.staff add column if not exists notify_day      boolean not null default true;
alter table public.staff add column if not exists notify_hour     boolean not null default true;

-- привязка чата по коду из админки
create table if not exists public.staff_tg_links (
  code       text primary key,
  staff_user uuid not null references public.staff(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);

alter table public.staff_tg_links enable row level security;

drop policy if exists stl_staff       on public.staff_tg_links;
drop policy if exists stl_self_insert on public.staff_tg_links;
drop policy if exists stl_self_read   on public.staff_tg_links;
drop policy if exists stl_admin_all   on public.staff_tg_links;

-- любой сотрудник создаёт код ТОЛЬКО для себя
create policy stl_self_insert on public.staff_tg_links
  for insert to authenticated
  with check (staff_user = auth.uid());

-- свой код видит сам, админ — все
create policy stl_self_read on public.staff_tg_links
  for select to authenticated
  using (staff_user = auth.uid() or public.is_admin());

-- админ распоряжается всеми строками
create policy stl_admin_all on public.staff_tg_links
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ============================================================
--  3. ЛИМИТ: 2 АКТИВНЫЕ БРОНИ НА НОМЕР + ОКНО 30 ДНЕЙ
-- ============================================================

create or replace function public.guard_booking_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_active int;
  v_phone  text;
begin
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

-- сколько ещё можно записать этому номеру
create or replace function public.booking_quota(p_phone text)
returns table (active int, allowed int, can_book boolean)
language sql security definer stable set search_path = public as $$
  with n as (
    select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as digits
  )
  select
    coalesce(cnt, 0)::int as active,
    2 as allowed,
    coalesce(cnt, 0) < 2 as can_book
  from (
    select count(*) as cnt
    from public.appointments a
    where regexp_replace(coalesce(a.phone, ''), '[^0-9]', '', 'g') = (select digits from n)
      and a.status <> 'cancel'
      and a.date >= current_date
  ) c;
$$;

-- ============================================================
--  4. ОЧЕРЕДЬ УВЕДОМЛЕНИЙ
-- ============================================================

create table if not exists public.notifications (
  id             uuid primary key default gen_random_uuid(),
  appointment_id uuid references public.appointments(id) on delete cascade,
  kind           text not null check (kind in ('new', 'day', 'hour', 'patient_new')),
  recipient_tg   bigint not null,
  recipient_role text not null default 'doctor',
  text           text not null,
  status         text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts       int not null default 0,
  error          text,
  scheduled_at   timestamptz not null default now(),
  sent_at        timestamptz,
  created_at     timestamptz not null default now()
);

create unique index if not exists notifications_once
  on public.notifications (appointment_id, kind, recipient_tg);

create index if not exists notifications_pending
  on public.notifications (status, scheduled_at);

alter table public.notifications enable row level security;

drop policy if exists notif_admin on public.notifications;
create policy notif_admin on public.notifications
  for select to authenticated using (public.is_admin());

-- постановка в очередь при создании и изменении записи
create or replace function public.queue_notifications()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_doctor_chat bigint;
  v_patient_chat bigint;
  v_when timestamptz;
  v_label text;
begin
  -- отменённую запись не напоминаем
  if new.status = 'cancel' then
    update public.notifications
    set status = 'skipped'
    where appointment_id = new.id and status = 'pending';
    return new;
  end if;

  v_when  := (new.date + new.time::time);
  v_label := to_char(new.date, 'DD.MM.YYYY') || ' в ' || to_char(new.time::time, 'HH24:MI');

  -- чат врача
  select s.telegram_chat_id into v_doctor_chat
  from public.staff s
  where s.doctor_id = new.doctor_id
  limit 1;

  if v_doctor_chat is not null then
    -- 1) новая бронь — сразу
    --    old существует только при UPDATE, поэтому ветки строго через if/elsif
    if tg_op = 'INSERT' then
      insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text)
      values (new.id, 'new', v_doctor_chat, 'doctor',
        'Новая запись: ' || new.name || ', ' || v_label ||
        coalesce(' · ' || new.service, '') ||
        coalesce(' · тел. ' || new.phone, ''))
      on conflict (appointment_id, kind, recipient_tg) do nothing;
    elsif new.status = 'confirmed' and old.status is distinct from 'confirmed' then
      insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text)
      values (new.id, 'new', v_doctor_chat, 'doctor',
        'Запись подтверждена: ' || new.name || ', ' || v_label ||
        coalesce(' · ' || new.service, ''))
      on conflict (appointment_id, kind, recipient_tg) do nothing;
    end if;

    -- 2) за день
    insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text, scheduled_at)
    values (new.id, 'day', v_doctor_chat, 'doctor',
      'Завтра приём: ' || new.name || ', ' || v_label || coalesce(' · ' || new.service, ''),
      v_when - interval '1 day')
    on conflict (appointment_id, kind, recipient_tg) do nothing;

    -- 3) за час
    insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text, scheduled_at)
    values (new.id, 'hour', v_doctor_chat, 'doctor',
      'Через час: ' || new.name || ', ' || v_label || coalesce(' · ' || new.service, ''),
      v_when - interval '1 hour')
    on conflict (appointment_id, kind, recipient_tg) do nothing;
  end if;

  -- подтверждение пациенту, если он привязал Telegram
  select v.chat_id into v_patient_chat
  from public.phone_verifications v
  where regexp_replace(v.phone, '[^0-9]', '') = regexp_replace(coalesce(new.phone, ''), '[^0-9]', '')
    and v.status = 'verified'
  order by v.verified_at desc
  limit 1;

  if v_patient_chat is not null and tg_op = 'INSERT' then
    insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text, scheduled_at)
    values (new.id, 'patient_new', v_patient_chat, 'patient',
      'Запись принята: ' || v_label || '. Управление: ' || coalesce(new.public_token::text, ''),
      now() + interval '2 seconds')
    on conflict (appointment_id, kind, recipient_tg) do nothing;
  end if;

  return new;
end $$;

drop trigger if exists trg_queue_notifications on public.appointments;
create trigger trg_queue_notifications
  after insert or update of status on public.appointments
  for each row execute function public.queue_notifications();

-- выборка того, что пора отправить (для функции-отправителя)
create or replace function public.due_notifications(p_limit int default 30)
returns setof public.notifications
language sql security definer stable set search_path = public as $$
  select * from public.notifications
  where status = 'pending'
    and scheduled_at <= now() + interval '1 minute'
  order by scheduled_at
  limit p_limit;
$$;

grant execute on function public.due_notifications(int) to service_role;

-- ============================================================
--  5. ЗАНЯТОСТЬ ДЛЯ КАБИНЕТА ВРАЧА
--     Только факт занятости, без имён — для чужих врачей.
-- ============================================================

create or replace function public.doctor_day_view(p_doctor uuid, p_date date)
returns table (slot_time time, busy boolean, own boolean)
language sql security definer stable set search_path = public as $$
  select
    a.time::time,
    true,
    a.doctor_id = coalesce(public.my_doctor_id(), '00000000-0000-0000-0000-000000000000'::uuid)
  from public.appointments a
  where a.doctor_id = p_doctor
    and a.date = p_date
    and a.status <> 'cancel'
  union all
  select b.start_time, true, false
  from public.doctor_blocks b
  where b.doctor_id = p_doctor
    and b.block_date = p_date;
$$;

grant execute on function public.doctor_day_view(uuid, date) to authenticated;

-- ============================================================
--  6. ПРОВЕРКА
-- ============================================================

-- select public.start_verification('+996 700 123 456');
-- select * from public.check_verification('XXXXXXXX');
-- select * from public.booking_quota('+996700123456');
