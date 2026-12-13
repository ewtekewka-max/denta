-- ============================================================
--  ФИКС: привязка Telegram для врача
--  Ошибка 42501 «new row violates row-level security policy
--  for table staff_tg_links» возникала потому, что политика
--  разрешала вставку только админу (is_admin()), а врач
--  имеет роль 'doctor'.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  1. ПРАВИЛА НА staff_tg_links
-- ============================================================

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
--  2. ПРОВЕРКА: есть ли у вас строка в staff
--     Без неё вставка упадёт на внешнем ключе (код 23503),
--     даже когда RLS пропускает.
-- ============================================================

select
  u.email                                as почта,
  s.role                                 as роль,
  s.doctor_id                            as врач,
  s.telegram_chat_id                     as чат_telegram,
  (select count(*) from pg_policies
   where tablename = 'staff_tg_links')    as правил_на_таблице
from auth.users u
left join public.staff s on s.user_id = u.id
where u.email is not null
order by s.role nulls last, u.email;
