-- ============================================================
--  Миграция 007
--  1. Часы работы: Пн–Пт 09:00–19:00, Сб 10:00–18:00, Вс выходной
--  2. Врач видит только свои записи (было — все записи клиники)
--  3. Обновление: заявку без врача может взять любой врач
--  4. Занятость коллег — через представление без личных данных
--  5. Оплата визита — число, а не текст (чтобы суммировать)
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  1. ЧАСЫ РАБОТЫ
-- ============================================================

update public.settings
   set hours_week = 'Пн–Пт: 09:00 – 19:00 · Сб: 10:00 – 18:00',
       hours_sun  = 'Воскресенье — выходной'
 where id = 1;

-- ============================================================
--  2. ВРАЧ ВИДИТ ТОЛЬКО СВОИ ЗАПИСИ
--     Админ — все. Чужие имена и телефоны врачу больше не приходят.
-- ============================================================

drop policy if exists appointments_staff_read on public.appointments;
create policy appointments_staff_read on public.appointments
  for select to authenticated using (
    public.is_admin()
    or doctor_id = public.my_doctor_id()
  );

-- ============================================================
--  3. ОБНОВЛЕНИЕ: заявку без врача может взять любой
--     Без «doctor_id is null» такие строки выпадали из UPDATE,
--     Postgres молча не обновлял ничего, а кабинет показывал успех.
-- ============================================================

drop policy if exists appointments_staff_upd on public.appointments;
create policy appointments_staff_upd on public.appointments
  for update to authenticated
  using (
    public.is_admin()
    or doctor_id = public.my_doctor_id()
    or doctor_id is null
  )
  with check (
    public.is_admin()
    or doctor_id = public.my_doctor_id()
    or doctor_id is null
  );

-- ============================================================
--  4. ЗАНЯТОСТЬ КОЛЛЕГ БЕЗ ЛИЧНЫХ ДАННЫХ
--     График должен показывать, что коллега занят, но не показывать
--     кто именно и с каким телефоном.
--     Представление создаётся владельцем (postgres) и обходит RLS,
--     поэтому отдаём в нём только безопасные колонки.
-- ============================================================

drop view if exists public.appointments_busy;
create view public.appointments_busy as
  select id, doctor_id, date, time, duration_min, status
    from public.appointments
   where status <> 'cancel';

revoke all on public.appointments_busy from anon, authenticated;
grant select on public.appointments_busy to authenticated;

-- ============================================================
--  5. ОПЛАТА ВИЗИТА — ЧИСЛО
--     Было text: «3 500 сом» нельзя сложить. Стало numeric(12,2).
--     Каст терпит пробелы, «сом», запятую вместо точки.
-- ============================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'visits'
       and column_name = 'amount' and data_type <> 'numeric'
  ) then
    alter table public.visits
      alter column amount type numeric(12,2)
      using (
        nullif(
          replace(
            regexp_replace(coalesce(amount::text, ''), '[^0-9.,]', '', 'g'),
            ',', '.'
          ), ''
        )::numeric
      );
  end if;
end $$;

-- ============================================================
--  6. ВЫРУЧКА ПО НЕДЕЛЯМ (для сводки и админки)
-- ============================================================

drop view if exists public.revenue_weekly;
create view public.revenue_weekly with (security_invoker = true) as
  select doctor_id,
         date_trunc('week', visit_date)::date as week_start,
         count(*)                            as visits_count,
         sum(amount)                         as total
    from public.visits
   where amount is not null
   group by 1, 2;

grant select on public.revenue_weekly to authenticated;

-- ============================================================
--  ПРОВЕРКА
-- ============================================================

select
  (select hours_week from public.settings where id = 1)              as часы,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'appointments'
      and policyname = 'appointments_staff_read')                    as правило_чтения,
  (select qual from pg_policies
    where schemaname = 'public' and tablename = 'appointments'
      and policyname = 'appointments_staff_upd')                     as правило_записи,
  (select data_type from information_schema.columns
    where table_schema = 'public' and table_name = 'visits'
      and column_name = 'amount')                                    as тип_оплаты,
  (select count(*) from information_schema.views
    where table_schema = 'public' and table_name = 'appointments_busy') as представление_занятости;
