-- ============================================================
--  Implantatas — начальная схема базы Supabase
--  Как применить: Supabase → SQL Editor → New query → вставить
--  всё содержимое → Run. Скрипт можно запускать повторно.
-- ============================================================

create extension if not exists pgcrypto;

-- ============================================================
--  1. ТАБЛИЦЫ
-- ============================================================

-- ---------- врачи ----------
create table if not exists public.doctors (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  role        text,
  description text,
  photo_url   text,
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- работы (галерея) ----------
create table if not exists public.works (
  id              uuid primary key default gen_random_uuid(),
  title           text not null,
  category        text,
  description     text,
  image_url       text,
  patient_consent boolean not null default false,
  sort_order      int not null default 0,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------- услуги и цены ----------
create table if not exists public.services (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  note       text,
  price_from int,
  price_to   int,
  is_active  boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- настройки клиники (одна строка) ----------
create table if not exists public.settings (
  id         int primary key default 1 check (id = 1),
  name       text default 'Implantatas',
  phone      text,
  phone2     text,
  whatsapp   text,
  instagram  text,
  address    text,
  address_note text,
  city       text,
  hours_week text,
  hours_sun  text,
  map_url    text,
  updated_at timestamptz not null default now()
);

-- ---------- записи на приём ----------
create table if not exists public.appointments (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 2 and 80),
  phone      text not null check (char_length(phone) between 7 and 25),
  doctor_id  uuid references public.doctors(id) on delete set null,
  service    text,
  date       date not null,
  time       text not null,
  comment    text check (comment is null or char_length(comment) <= 500),
  status     text not null default 'new'
             check (status in ('new','confirmed','done','cancel')),
  source     text not null default 'site',
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists appointments_date_idx   on public.appointments (date);
create index if not exists appointments_doctor_idx on public.appointments (doctor_id);
create index if not exists appointments_phone_idx  on public.appointments (phone);

-- ---------- пациенты ----------
create table if not exists public.patients (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null,
  phone      text,
  birth      date,
  allergy    text,
  notes      text,
  doctor_id  uuid references public.doctors(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists patients_phone_idx  on public.patients (phone);
create index if not exists patients_doctor_idx on public.patients (doctor_id);

-- ---------- визиты (история болезни) ----------
create table if not exists public.visits (
  id         uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id  uuid references public.doctors(id) on delete set null,
  visit_date date not null default current_date,
  tooth      text,
  complaint  text,
  diagnosis  text,
  treatment  text,
  amount     text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists visits_patient_idx on public.visits (patient_id);
create index if not exists visits_date_idx    on public.visits (visit_date);

-- ---------- сотрудники (связь аккаунта с врачом и ролью) ----------
create table if not exists public.staff (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  doctor_id  uuid references public.doctors(id) on delete set null,
  role       text not null default 'doctor' check (role in ('admin','doctor')),
  full_name  text,
  created_at timestamptz not null default now()
);

-- ---------- журнал изменений ----------
create table if not exists public.audit_log (
  id         bigserial primary key,
  table_name text not null,
  row_id     uuid,
  action     text not null,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  payload    jsonb
);

create index if not exists audit_at_idx on public.audit_log (changed_at desc);

-- ============================================================
--  2. ОБНОВЛЕНИЕ updated_at
-- ============================================================

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['doctors','works','services','settings','appointments','patients','visits']
  loop
    execute format('drop trigger if exists trg_touch_%1$s on public.%1$s', t);
    execute format('create trigger trg_touch_%1$s before update on public.%1$s
                    for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ============================================================
--  3. АУДИТ ИЗМЕНЕНИЙ ИСТОРИИ БОЛЕЗНИ
-- ============================================================

create or replace function public.log_change()
returns trigger language plpgsql security definer as $$
begin
  insert into public.audit_log (table_name, row_id, action, changed_by, payload)
  values (
    tg_table_name,
    coalesce(new.id, old.id),
    lower(tg_op),
    auth.uid(),
    case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

drop trigger if exists trg_audit_visits on public.visits;
create trigger trg_audit_visits
  after insert or update or delete on public.visits
  for each row execute function public.log_change();

drop trigger if exists trg_audit_patients on public.patients;
create trigger trg_audit_patients
  after delete on public.patients
  for each row execute function public.log_change();

-- ============================================================
--  4. ФУНКЦИИ ДОСТУПА
-- ============================================================

create or replace function public.is_admin()
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (
    select 1 from public.staff s
    where s.user_id = auth.uid() and s.role = 'admin'
  );
$$;

create or replace function public.my_doctor_id()
returns uuid language sql security definer stable
set search_path = public as $$
  select s.doctor_id from public.staff s where s.user_id = auth.uid();
$$;

create or replace function public.is_staff()
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (select 1 from public.staff s where s.user_id = auth.uid());
$$;

-- ============================================================
--  5. ПРАВА ДОСТУПА (RLS)
-- ============================================================

alter table public.doctors      enable row level security;
alter table public.works        enable row level security;
alter table public.services     enable row level security;
alter table public.settings     enable row level security;
alter table public.appointments enable row level security;
alter table public.patients     enable row level security;
alter table public.visits       enable row level security;
alter table public.staff        enable row level security;
alter table public.audit_log    enable row level security;

-- ---------- ВРАЧИ ----------
drop policy if exists doctors_read      on public.doctors;
drop policy if exists doctors_admin_all on public.doctors;

create policy doctors_read on public.doctors
  for select using (is_active or public.is_admin());

create policy doctors_admin_all on public.doctors
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- РАБОТЫ ----------
drop policy if exists works_read      on public.works;
drop policy if exists works_admin_all on public.works;

create policy works_read on public.works
  for select using (is_active or public.is_admin());

create policy works_admin_all on public.works
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- УСЛУГИ ----------
drop policy if exists services_read      on public.services;
drop policy if exists services_admin_all on public.services;

create policy services_read on public.services
  for select using (is_active or public.is_staff());

create policy services_admin_all on public.services
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- НАСТРОЙКИ ----------
drop policy if exists settings_read      on public.settings;
drop policy if exists settings_admin_all on public.settings;

create policy settings_read on public.settings
  for select using (true);

create policy settings_admin_all on public.settings
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- ЗАПИСИ ----------
drop policy if exists appointments_book       on public.appointments;
drop policy if exists appointments_staff_read on public.appointments;
drop policy if exists appointments_staff_upd  on public.appointments;
drop policy if exists appointments_admin_del  on public.appointments;

-- заявку может отправить любой посетитель сайта
create policy appointments_book on public.appointments
  for insert to anon, authenticated with check (true);

-- сотрудник видит свои записи, админ — все
create policy appointments_staff_read on public.appointments
  for select to authenticated
  using (public.is_admin() or doctor_id = public.my_doctor_id());

-- подтверждать и менять статус
create policy appointments_staff_upd on public.appointments
  for update to authenticated
  using (public.is_admin() or doctor_id = public.my_doctor_id())
  with check (public.is_admin() or doctor_id = public.my_doctor_id());

-- удалять — только админ
create policy appointments_admin_del on public.appointments
  for delete to authenticated using (public.is_admin());

-- ---------- ПАЦИЕНТЫ ----------
drop policy if exists patients_scope on public.patients;

create policy patients_scope on public.patients
  for all to authenticated
  using (public.is_admin() or doctor_id = public.my_doctor_id())
  with check (public.is_admin() or doctor_id = public.my_doctor_id());

-- ---------- ВИЗИТЫ ----------
drop policy if exists visits_scope on public.visits;

create policy visits_scope on public.visits
  for all to authenticated
  using (
    public.is_admin()
    or doctor_id = public.my_doctor_id()
    or patient_id in (select p.id from public.patients p where p.doctor_id = public.my_doctor_id())
  )
  with check (
    public.is_admin()
    or doctor_id = public.my_doctor_id()
    or patient_id in (select p.id from public.patients p where p.doctor_id = public.my_doctor_id())
  );

-- ---------- СОТРУДНИКИ ----------
drop policy if exists staff_read_self  on public.staff;
drop policy if exists staff_admin_all  on public.staff;

create policy staff_read_self on public.staff
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy staff_admin_all on public.staff
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- ЖУРНАЛ ----------
drop policy if exists audit_admin_read on public.audit_log;

create policy audit_admin_read on public.audit_log
  for select to authenticated using (public.is_admin());

-- ============================================================
--  6. ХРАНИЛИЩЕ ФОТО
-- ============================================================

insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do nothing;

drop policy if exists photos_public_read  on storage.objects;
drop policy if exists photos_staff_insert on storage.objects;
drop policy if exists photos_staff_update on storage.objects;
drop policy if exists photos_admin_delete on storage.objects;

create policy photos_public_read on storage.objects
  for select using (bucket_id = 'photos');

create policy photos_staff_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and public.is_staff());

create policy photos_staff_update on storage.objects
  for update to authenticated using (bucket_id = 'photos' and public.is_staff());

create policy photos_admin_delete on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and public.is_admin());

-- ============================================================
--  7. НАЧАЛЬНЫЕ ДАННЫЕ
-- ============================================================

insert into public.settings (id, name, phone, phone2, whatsapp, instagram, address, address_note, city, hours_week, hours_sun, map_url)
values (
  1,
  'Implantatas',
  '+996 770 54 77 97',
  '+996 (312) 54-79-97',
  '996770547797',
  'https://www.instagram.com/implantatas',
  'ул. Жусупа Абдрахманова, 307',
  'цокольный этаж · Октябрьский район',
  'Бишкек, 720005',
  'Пн–Сб: 09:00 – 19:00',
  'Воскресенье — выходной',
  'https://2gis.kg/bishkek/search/%D0%90%D0%B1%D0%B4%D1%80%D0%B0%D1%85%D0%BC%D0%B0%D0%BD%D0%BE%D0%B2%D0%B0%20307'
)
on conflict (id) do nothing;

insert into public.doctors (id, name, role, description, photo_url, sort_order)
values
  ('11111111-1111-4111-8111-111111111111', 'Аман Жергезбаев', 'Главный врач · ортопед, имплантолог', 'Стаж 14 лет. Имплантация, протезирование, сложные случаи.', 'assets/doc-aman.svg', 1),
  ('22222222-2222-4222-8222-222222222222', 'Айгуль Сыдыкова', 'Терапевт · эндодонтист', 'Стаж 9 лет. Лечение каналов, реставрация зубов.', 'assets/doc-aigul.svg', 2),
  ('33333333-3333-4333-8333-333333333333', 'Данияр Осмонов', 'Хирург · имплантолог', 'Стаж 11 лет. Удаление, имплантация, костная пластика.', 'assets/doc-daniyar.svg', 3),
  ('44444444-4444-4444-8444-444444444444', 'Айжан Маматова', 'Детский стоматолог', 'Стаж 7 лет. Дети с 1 года, лечение без страха.', 'assets/doc-aizhan.svg', 4)
on conflict (id) do nothing;

insert into public.services (name, note, price_from, price_to, sort_order)
select * from (values
  ('Консультация и осмотр', null, 0, 0, 1),
  ('Снимок (прицельный)', null, 300, 300, 2),
  ('Лечение кариеса', 'пломба из светового композита', 1800, 4500, 3),
  ('Лечение каналов', 'за 1 канал', 3000, 3000, 4),
  ('Профессиональная чистка', 'ультразвук + Air Flow', 2500, 3500, 5),
  ('Удаление зуба', null, 1500, 5000, 6),
  ('Имплант под ключ', 'имплант + коронка', 28000, 45000, 7),
  ('Коронка', 'цирконий / металлокерамика', 12000, 22000, 8),
  ('Брекеты, полный курс', null, 35000, 75000, 9),
  ('Детский приём', null, 1200, 3000, 10)
) as v(name, note, price_from, price_to, sort_order)
where not exists (select 1 from public.services);

insert into public.works (id, title, category, description, image_url, sort_order)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Реставрация фронтальных зубов', 'Лечение', 'Композитная реставрация, 2 визита', 'assets/photos/work-1.jpg', 1),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Имплантация + коронка', 'Имплантация', 'Имплант Osstem, коронка из циркония', 'assets/photos/work-2.jpg', 2),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Керамические виниры', 'Виниры', '6 виниров, цифровое моделирование улыбки', 'assets/photos/work-3.jpg', 3)
on conflict (id) do nothing;

-- ============================================================
--  8. ЧТО СДЕЛАТЬ ПОСЛЕ ЗАПУСКА
-- ============================================================
-- 1) Authentication → Users → Add user — создать почту+пароль администратора.
-- 2) Взять его user id (в списке пользователей) и выполнить:
--
--    insert into public.staff (user_id, role, full_name)
--    values ('<USER_ID>', 'admin', 'Администратор')
--    on conflict (user_id) do update set role = 'admin';
--
-- 3) Для каждого врача — свой пользователь и привязка к карточке:
--
--    insert into public.staff (user_id, doctor_id, role, full_name)
--    values ('<USER_ID>', '11111111-1111-4111-8111-111111111111', 'doctor', 'Аман Жергезбаев')
--    on conflict (user_id) do update set doctor_id = excluded.doctor_id;
--
-- 4) Settings → API: скопировать Project URL и anon key в js/config.js
-- 5) Authentication → Providers → Email: выключить «Allow new users to sign up»,
--    чтобы посторонние не создавали аккаунты.
