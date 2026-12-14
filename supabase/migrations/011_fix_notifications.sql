-- ============================================================
--  Миграция 011
--  1. ЗАКРЫВАЕТ УТЕЧКУ: очередь уведомлений была доступна всем.
--  2. Показывает состояние привязки врача к Telegram.
--
--  ЧТО БЫЛО НЕ ТАК
--  Функция due_notifications() создана в 003 с grant execute
--  только для service_role, но в Postgres по умолчанию EXECUTE
--  есть у PUBLIC. Явного REVOKE не было, поэтому функцию мог
--  вызвать кто угодно с публичным ключом из js/config.js — и
--  получить имена пациентов и их телефоны.
--
--  Проверено на живой базе: анонимный ключ возвращал 4 строки
--  с именами и номерами. После этого файла — уже нет.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  1. ЗАКРЫВАЕМ ОЧЕРЕДЬ УВЕДОМЛЕНИЙ
-- ============================================================

revoke execute on function public.due_notifications(int) from public;
revoke execute on function public.due_notifications(int) from anon;
revoke execute on function public.due_notifications(int) from authenticated;

-- функция проверки кода нужна сайту, но не всему миру
revoke execute on function public.check_verification(text) from public;
grant  execute on function public.check_verification(text) to anon, authenticated;

-- ============================================================
--  2. ПОМОЩНИК: пересчитать очередь заново
--     Если уведомления застряли в 'pending' и вы хотите, чтобы
--     они ушли после подключения рассылки.
-- ============================================================

create or replace function public.requeue_notifications()
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  update public.notifications n
     set status = 'pending', attempts = 0, error = null
   where n.status in ('pending', 'failed')
     and (n.appointment_id is null or exists (
           select 1 from public.appointments a
            where a.id = n.appointment_id
              and a.status <> 'cancel'
              and a.date >= current_date
         ));
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke execute on function public.requeue_notifications() from public, anon, authenticated;

-- ============================================================
--  3. ГРАНТЫ СЛУЖЕБНОЙ РОЛИ
--     Только если роль существует: в Supabase она есть всегда,
--     в обычном Postgres её может не быть, и файл не должен
--     из-за этого падать.
-- ============================================================

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.due_notifications(int) to service_role';
    execute 'grant execute on function public.requeue_notifications() to service_role';
  end if;
end $$;

-- ============================================================
--  4. СОСТОЯНИЕ: кто подключён к уведомлениям
--     Только чтение. чат = NULL значит врач не нажимал «Старт».
-- ============================================================

select
  coalesce(d.name, '(не привязан к врачу)')          as врач,
  s.role                                             as роль,
  s.telegram_chat_id                                 as чат,
  case when s.telegram_chat_id is null
       then 'НЕТ — врач не нажимал Старт в боте'
       else 'есть' end                               as привязка,
  s.notify_new, s.notify_day, s.notify_hour
from public.staff s
left join public.doctors d on d.id = s.doctor_id
order by роль, врач;

-- ============================================================
--  5. ОЧЕРЕДЬ: сколько сообщений ждёт отправки
--     attempts = 0 и error = NULL → никто даже не пытался.
--     Значит рассылка reminders не запущена или не задеплоена.
-- ============================================================

select status                                   as статус,
       kind                                     as тип,
       count(*)                                 as штук,
       min(scheduled_at)::timestamp(0)          as самое_раннее,
       min(attempts)                            as минимум_попыток,
       max(error)                               as последняя_ошибка
  from public.notifications
 group by status, kind
 order by status, kind;

-- ============================================================
--  6. ПОСЛЕДНИЕ 10 УВЕДОМЛЕНИЙ — видно, что дошло
-- ============================================================

select to_char(created_at, 'DD.MM HH24:MI')     as создано,
       kind                                     as тип,
       status                                   as статус,
       recipient_tg                             as чат,
       left(text, 60)                           as текст,
       error
  from public.notifications
 order by created_at desc
 limit 10;
