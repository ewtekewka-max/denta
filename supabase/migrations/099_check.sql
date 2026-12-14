-- ============================================================
--  099 · ПРОВЕРКА ПОСЛЕ МИГРАЦИЙ 007–010
--
--  Этот файл ТОЛЬКО ЧИТАЕТ. Ничего не меняет, поэтому его
--  падение ничего не откатывает. Запускайте его после 010
--  и смотрите на числа.
--
--  Все сравнения времени идут через safe_time(), потому что
--  appointments.time — это текст, а не TIME.
-- ============================================================

-- ============================================================
--  1. СЛОТЫ ПО ДНЯМ: что увидит пациент
--     Ожидаем: пн — 10 строк, из них 9 свободных (13:00 обед)
--              сб —  8 строк, из них 7 свободных
--              вс —  0 строк
-- ============================================================

create or replace function public.safe_time(p_text text)
returns time language sql immutable as $$
  select case when p_text ~ '^\d{1,2}:\d{2}(:\d{2})?$' then p_text::time end;
$$;

select d.name                                                              as врач,
       g.day::date                                                         as дата,
       to_char(g.day, 'Dy')                                                as день,
       (select count(*) from public.day_slots(d.id, g.day::date))          as всего,
       (select count(*) from public.day_slots(d.id, g.day::date) s
         where s.slot_state = 'free')                                      as свободно,
       (select count(*) from public.day_slots(d.id, g.day::date) s
         where s.slot_state = 'taken')                                     as занято,
       (select string_agg(to_char(s.slot_time, 'HH24:MI'), ' ' order by s.slot_time)
          from public.day_slots(d.id, g.day::date) s
         where s.slot_state = 'free')                                      as свободные_часы
  from public.doctors d
  cross join generate_series(current_date, current_date + 6, interval '1 day') as g(day)
 where d.is_active
 order by d.name, g.day;

-- ============================================================
--  2. ШАГ СЛОТА У ВРАЧЕЙ — должно быть 60
-- ============================================================

select name as врач, slot_step as шаг_минут, work_start, work_end
  from public.doctors
 order by name;

-- ============================================================
--  3. ЗАПИСИ, НАРУШАЮЩИЕ НОВЫЕ ПРАВИЛА
--     Пусто = всё хорошо. Если что-то нашлось — эти записи
--     остались с прошлых времён, их можно подтвердить или
--     отменить, но новую такую базу уже не примет.
-- ============================================================

select a.date as дата,
       a.time as время,
       a.name as пациент,
       a.status,
       case
         when extract(dow from a.date) = 0 then 'воскресенье'
         when extract(dow from a.date) = 6 and public.safe_time(a.time) < time '10:00' then 'суббота раньше 10:00'
         when extract(dow from a.date) = 6 and public.safe_time(a.time) > time '17:00' then 'суббота позже 17:00'
         when extract(minute from public.safe_time(a.time)) <> 0 then 'не начало часа'
       end as что_не_так
  from public.appointments a
 where a.status <> 'cancel'
   and public.safe_time(a.time) is not null
   and (
        extract(dow from a.date) = 0
     or (extract(dow from a.date) = 6
         and (public.safe_time(a.time) < time '10:00'
           or public.safe_time(a.time) > time '17:00'))
     or extract(minute from public.safe_time(a.time)) <> 0
   )
 order by a.date, a.time;

-- ============================================================
--  4. ТРИГГЕРЫ НА МЕСТЕ
-- ============================================================

select tgname as триггер,
       case when tgenabled = 'O' then 'включён' else 'выключен' end as состояние
  from pg_trigger
 where tgrelid = 'public.appointments'::regclass
   and not tgisinternal
 order by tgname;
