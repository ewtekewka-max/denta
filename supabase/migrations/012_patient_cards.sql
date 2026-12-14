-- ============================================================
--  Миграция 012
--  Карточки пациентов: одна карточка на человека.
--
--  1. Схлопывает уже существующие дубликаты (по номеру телефона).
--  2. Ставит уникальный индекс — база сама не даст создать второй.
--  3. patient_card(phone) — открыть карточку из записи, даже если
--     её создал другой врач (но только если вы этого пациента ведёте).
--  4. ensure_patient(name, phone) — «найти или создать» атомарно,
--     чтобы два врача, нажавшие одновременно, получили одну карточку.
--
--  Как считается «тот же человек»: последние 9 цифр телефона.
--  +996 700 111 222 = 700111222 = 0700 111 222.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  1. СХЛОПЫВАЕМ СУЩЕСТВУЮЩИЕ ДУБЛИКАТЫ
--     Оставляем самую старую карточку, к ней переносим визиты
--     и ссылки из записей. Остальные удаляем — но только после
--     того, как всё на них ссылающееся переехало.
-- ============================================================

drop table if exists _patient_dupes;

create temp table _patient_dupes as
with norm as (
  select id,
         created_at,
         right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) as key
    from public.patients
   where length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 6
),
ranked as (
  select id, key, row_number() over (partition by key order by created_at, id) as rn
    from norm
)
select d.id as dup_id, k.id as keep_id
  from ranked d
  join ranked k on k.key = d.key and k.rn = 1
 where d.rn > 1;

-- визиты переезжают на уцелевшую карточку, история не теряется
update public.visits v
   set patient_id = m.keep_id
  from _patient_dupes m
 where v.patient_id = m.dup_id;

-- записи, если они уже были привязаны к карточке
update public.appointments a
   set patient_id = m.keep_id
  from _patient_dupes m
 where a.patient_id = m.dup_id;

delete from public.patients p
 using _patient_dupes m
 where p.id = m.dup_id;

drop table if exists _patient_dupes;

-- ============================================================
--  2. УНИКАЛЬНЫЙ ИНДЕКС
--     Телефоны в базе записаны по-разному («+996…», «0…»,
--     с пробелами), поэтому индексируем не саму колонку,
--     а нормализованные последние 9 цифр.
--     Пустые и короткие номера не индексируются — иначе все
--     пациенты без телефона считались бы одним человеком.
-- ============================================================

drop index if exists public.patients_phone_uniq;

create unique index patients_phone_uniq
  on public.patients (
    (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9))
  )
  where length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 6;

-- ============================================================
--  3. ОТКРЫТЬ КАРТОЧКУ ПО ТЕЛЕФОНУ
--     Возвращает jsonb или NULL, если карточки нет вовсе.
--
--     Кому что видно:
--       • админ — всё;
--       • свой пациент (doctor_id совпадает) — всё;
--       • чужой пациент, но у вас есть с ним запись — всё,
--         вы его лечите и обязаны видеть аллергии и историю;
--       • чужой пациент без общей записи — только факт «карточка
--         есть» (locked = true), без диагнозов и телефона.
-- ============================================================

create or replace function public.patient_card(p_phone text)
returns jsonb
language plpgsql security definer stable
set search_path = public as $$
declare
  v_tail    text;
  v_p       public.patients;
  v_allowed boolean;
begin
  v_tail := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9);
  if length(v_tail) < 6 then return null; end if;

  select * into v_p
    from public.patients p
   where right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9) = v_tail
   order by p.created_at, p.id
   limit 1;

  if v_p.id is null then return null; end if;

  v_allowed := public.is_admin()
            or v_p.doctor_id = public.my_doctor_id()
            or exists (
                 select 1 from public.appointments a
                  where a.doctor_id = public.my_doctor_id()
                    and right(regexp_replace(coalesce(a.phone, ''), '\D', '', 'g'), 9) = v_tail
               );

  if not v_allowed then
    -- факт наличия отдаём, содержимое — нет
    return jsonb_build_object(
      'id',        v_p.id,
      'locked',    true,
      'full_name', v_p.full_name
    );
  end if;

  return jsonb_build_object(
    'id',        v_p.id,
    'locked',    false,
    'full_name', v_p.full_name,
    'phone',     v_p.phone,
    'birth',     v_p.birth,
    'allergy',   v_p.allergy,
    'notes',     v_p.notes,
    'doctor_id', v_p.doctor_id,
    'created_at', v_p.created_at,
    'visits',    coalesce((
                   select jsonb_agg(to_jsonb(v) order by v.visit_date desc, v.created_at desc)
                     from public.visits v
                    where v.patient_id = v_p.id
                 ), '[]'::jsonb)
  );
end $$;

-- ============================================================
--  4. НАЙТИ ИЛИ СОЗДАТЬ
--     Возвращает id существующей карточки, если номер уже есть.
--     Второй такой же номер создать нельзя — не только этой
--     функцией, но и обычной вставкой: мешает индекс из п.2.
-- ============================================================

create or replace function public.ensure_patient(
  p_name   text,
  p_phone  text,
  p_doctor uuid default null
)
returns uuid
language plpgsql security definer
set search_path = public as $$
declare
  v_tail text;
  v_id   uuid;
begin
  v_tail := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9);
  if length(v_tail) < 6 then
    raise exception 'Телефон слишком короткий — не из чего сделать карточку'
      using errcode = 'P0001', hint = 'PHONE_TOO_SHORT';
  end if;

  select p.id into v_id
    from public.patients p
   where right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9) = v_tail
   order by p.created_at, p.id
   limit 1;

  if v_id is not null then return v_id; end if;

  insert into public.patients (full_name, phone, doctor_id)
  values (coalesce(nullif(btrim(p_name), ''), 'Без имени'), p_phone,
          coalesce(p_doctor, public.my_doctor_id()))
  on conflict do nothing
  returning id into v_id;

  -- если параллельный запрос успел вставить первым — берём его карточку
  if v_id is null then
    select p.id into v_id
      from public.patients p
     where right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9) = v_tail
     order by p.created_at, p.id
     limit 1;
  end if;

  return v_id;
end $$;

-- ============================================================
--  4.5 СПИСОК КАРТОЧЕК: какие номера уже имеют карточку
--      Нужен кабинету, чтобы рядом с записью честно писать
--      «карточка» или «нет карточки» — в том числе когда
--      карточку завёл другой врач.
--      Отдаём только id и имя, без диагнозов и аллергий.
-- ============================================================

create or replace function public.patient_cards_index()
returns table (phone_tail text, patient_id uuid, full_name text)
language sql security definer stable
set search_path = public as $$
  select right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9) as phone_tail,
         p.id,
         p.full_name
    from public.patients p
   where length(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')) >= 6
     and (
       public.is_admin()
       or p.doctor_id = public.my_doctor_id()
       or exists (
            select 1 from public.appointments a
             where a.doctor_id = public.my_doctor_id()
               and right(regexp_replace(coalesce(a.phone, ''), '\D', '', 'g'), 9)
                 = right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9)
          )
     );
$$;

-- ============================================================
--  5. ПОДТЯГИВАЕМ ССЫЛКИ В ЗАПИСЯХ
--     У appointments есть patient_id — заполним там, где
--     телефон совпал с карточкой.
--
--     Сначала для уже существующих записей: разово.
-- ============================================================

update public.appointments a
   set patient_id = p.id
  from public.patients p
 where a.patient_id is null
   and length(regexp_replace(coalesce(a.phone, ''), '\D', '', 'g')) >= 6
   and right(regexp_replace(coalesce(a.phone, ''), '\D', '', 'g'), 9)
     = right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9);

--     Дальше — на каждую новую запись. BEFORE-триггер, поэтому
--     доп. UPDATE не нужен и зациклиться нечему.
--     Карточку он НЕ создаёт: только подставляет ссылку, если
--     такая карточка уже есть.
-- ============================================================

create or replace function public.link_appointment_patient()
returns trigger
language plpgsql security definer
set search_path = public as $$
declare
  v_id uuid;
begin
  if new.patient_id is not null then return new; end if;

  if length(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g')) < 6 then
    return new;
  end if;

  select p.id into v_id
    from public.patients p
   where right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9)
       = right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 9)
   order by p.created_at, p.id
   limit 1;

  if v_id is not null then new.patient_id := v_id; end if;
  return new;
end $$;

drop trigger if exists trg_link_patient on public.appointments;
create trigger trg_link_patient
  before insert or update of phone on public.appointments
  for each row execute function public.link_appointment_patient();

-- ============================================================
--  6. ПРАВА
-- ============================================================

revoke execute on function public.patient_card(text) from public, anon;
revoke execute on function public.ensure_patient(text, text, uuid) from public, anon;
grant  execute on function public.patient_card(text) to authenticated;
grant  execute on function public.ensure_patient(text, text, uuid) to authenticated;

-- ============================================================
--  7. ПРОВЕРКА
--     Дубликатов быть не должно: 0.
-- ============================================================

select 'дубликатов телефонов' as что, count(*) as сколько
  from (
    select right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) as k
      from public.patients
     where length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 6
     group by k
    having count(*) > 1
  ) d
union all
select 'всего карточек', count(*) from public.patients
union all
select 'записей без карточки', count(*)
  from public.appointments
 where patient_id is null
   and length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 6;
