-- ============================================================
--  ДИАГНОСТИКА: почему не сохраняется
--  Ничего не меняет — только показывает состояние.
--  Supabase → SQL Editor → вставить → Run.
-- ============================================================

-- 1. Сотрудники: есть ли привязка к врачу
select
  u.email                    as почта,
  s.role                     as роль,
  s.doctor_id                as врач_id,
  d.name                     as врач_имя,
  s.telegram_chat_id         as чат,
  s.user_id is null          as нет_строки_в_staff
from auth.users u
left join public.staff s     on s.user_id = u.id
left join public.doctors d   on d.id = s.doctor_id
order by s.role nulls last, u.email;

-- 2. Политики на ключевых таблицах
select tablename as таблица, policyname as правило, cmd as действие,
       roles::text as кому
from pg_policies
where schemaname = 'public'
  and tablename in ('appointments','patients','visits','staff','staff_tg_links','doctor_blocks')
order by tablename, cmd;

-- 3. Триггеры на записях и визитах
select event_object_table as таблица, trigger_name as триггер,
       action_timing as когда, event_manipulation as событие
from information_schema.triggers
where trigger_schema = 'public'
  and event_object_table in ('appointments','patients','visits')
order by event_object_table, trigger_name;

-- 4. Пересечения в существующих записях (причина отказа по времени)
select a.id, a.name, a.date, a.time, a.duration_min, d.name as врач
from public.appointments a
left join public.doctors d on d.id = a.doctor_id
where a.status <> 'cancel'
order by a.date, a.time;
