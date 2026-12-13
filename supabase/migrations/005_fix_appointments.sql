-- ============================================================
--  ФИКС: подтверждение записи не сохранялось
--
--  Причина. Политика appointments_staff_upd из 001 разрешала
--  обновление только админу (is_admin) или врачу, к которому
--  привязана сама запись (doctor_id = my_doctor_id()).
--  Если запись создана с сайта и doctor_id пустой или чужой —
--  Postgres молча отказывал, а страница показывала «подтверждено».
--  После перезагрузки запись возвращалась в статус «новая».
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

drop policy if exists appointments_staff_upd on public.appointments;

/* Сотрудник может менять статус:
     • своих записей  — doctor_id = мой врач,
     • «любому врачу» — doctor_id пустой, такие приходят с сайта,
       когда пациент выбрал «любой свободный»;
     • админ          — любые. */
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
--  ПРОВЕРКА: покажет вашу роль и сколько записей без врача
-- ============================================================

select
  (select s.role from public.staff s where s.user_id = auth.uid())        as моя_роль,
  (select s.doctor_id from public.staff s where s.user_id = auth.uid())    as мой_врач_id,
  (select count(*) from public.appointments where doctor_id is null)       as записей_без_врача,
  (select count(*) from public.appointments where status = 'new')          as новых_заявок,
  (select count(*) from pg_policies
   where tablename = 'appointments' and policyname = 'appointments_staff_upd') as правило_обновления;
