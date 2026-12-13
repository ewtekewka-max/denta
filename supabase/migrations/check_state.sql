-- ============================================================
--  ПРОВЕРКА: что уже есть в базе
--  Скопируйте всё, вставьте в SQL Editor, нажмите Run.
--  Ничего не меняет — только смотрит.
-- ============================================================

select 'таблица' as что, table_name as имя
from information_schema.tables
where table_schema = 'public'
order by table_name;

-- какие колонки добавились
select table_name as таблица, column_name as колонка
from information_schema.columns
where table_schema = 'public'
  and column_name in (
    'work_start','work_end','lunch_start','lunch_end','slot_step',
    'duration_min','public_token','patient_id','telegram_chat_id'
  )
order by table_name, column_name;

-- какие функции созданы
select routine_name as функция
from information_schema.routines
where routine_schema = 'public'
  and routine_name in (
    'is_staff','is_admin','my_doctor_id',
    'free_slots','doctor_busy','doctor_day_view',
    'start_verification','check_verification','booking_quota',
    'due_notifications','queue_notifications','guard_booking_rules'
  )
order by routine_name;

-- какие триггеры висят на записях
select trigger_name as триггер
from information_schema.triggers
where event_object_table = 'appointments'
order by trigger_name;
