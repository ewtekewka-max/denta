-- ============================================================
--  Миграция 013
--  Брони: «любой свободный врач», приём заявки, отмена.
--
--  ЧТО ДЕЛАЕТ
--  1. Заявка без врача (doctor_id is null) — это «любой свободный».
--     Такие заявки видны всем врачам, и уведомление получает
--     каждый врач, свободный в это время.
--  2. claim_appointment(id) — врач принимает заявку. Атомарно:
--     если двое нажали одновременно, второй получит «уже взяли».
--  3. cancel_booking(id, reason) — отмена врачом или админом,
--     с записью кто и почему. Пациент отменяет по своей ссылке
--     (cancel_appointment из 002) — там теперь тоже пишется автор.
--  4. Защита: на одно время нельзя создать больше заявок «любой»,
--     чем есть свободных врачей. Плюс один номер не займёт
--     дважды один и тот же слот.
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  1. КОЛОНКИ
-- ============================================================

-- адрес сайта нужен, чтобы в сообщении пациенту была готовая ссылка на отмену
alter table public.settings add column if not exists site_url text;

alter table public.appointments
  add column if not exists auto_assign   boolean not null default false,
  add column if not exists claimed_at    timestamptz,
  add column if not exists claimed_by    uuid references public.doctors(id) on delete set null,
  add column if not exists cancelled_at  timestamptz,
  add column if not exists cancelled_by  text,
  add column if not exists cancel_reason text,
  add column if not exists created_staff uuid;

-- существующие заявки без врача — это и есть «любой свободный»
update public.appointments
   set auto_assign = true
 where doctor_id is null and status <> 'cancel';

-- ============================================================
--  2. РАЗРЕШЁННЫЕ ВИДЫ УВЕДОМЛЕНИЙ
--     Добавляем «заявку приняли» и «запись отменена».
-- ============================================================

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('new', 'day', 'hour', 'patient_new', 'claimed', 'cancelled'));

-- ============================================================
--  3. ЗАНЯТ ЛИ СЛОТ У КОНКРЕТНОГО ВРАЧА
--     Учитывает и записи, и личные блокировки (обед, отпуск).
-- ============================================================

create or replace function public.slot_free_for(
  p_doctor uuid,
  p_date   date,
  p_time   text,
  p_skip   uuid default null
)
returns boolean
language plpgsql security definer stable
set search_path = public as $$
declare
  v_t     time := public.safe_time(p_time);
  -- slot_range в этой базе — tsrange без часового пояса (002),
  -- поэтому и границы держим такими же: timestamp, не timestamptz
  v_start timestamp;
  v_end   timestamp;
  v_step  int;
begin
  if p_doctor is null or p_date is null or v_t is null then
    return false;
  end if;

  select greatest(coalesce(d.slot_step, 60), 5) into v_step
    from public.doctors d where d.id = p_doctor;
  v_step := coalesce(v_step, 60);

  v_start := p_date + v_t;
  v_end   := v_start + make_interval(mins => v_step);

  if exists (
    select 1
      from public.appointments a
     where a.doctor_id = p_doctor
       and a.date = p_date
       and a.status <> 'cancel'
       and (p_skip is null or a.id <> p_skip)
       and a.slot_range is not null
       and a.slot_range && tsrange(v_start, v_end)
  ) then
    return false;
  end if;

  if exists (
    select 1
      from public.doctor_blocks b
     where b.doctor_id = p_doctor
       and b.block_date = p_date
       and (p_date + b.start_time) < v_end
       and (p_date + b.end_time)   > v_start
  ) then
    return false;
  end if;

  return true;
end $$;

-- ============================================================
--  4. КТО СВОБОДЕН В ЭТО ВРЕМЯ
-- ============================================================

create or replace function public.free_doctors(p_date date, p_time text)
returns table (doctor_id uuid, doctor_name text)
language sql security definer stable
set search_path = public as $$
  select d.id, d.name
    from public.doctors d
   where coalesce(d.is_active, true)
     and public.slot_free_for(d.id, p_date, p_time)
   order by d.sort_order, d.name;
$$;

-- ============================================================
--  5. auto_assign ДЕРЖИМ В СОГЛАСИИ С doctor_id
-- ============================================================

create or replace function public.sync_auto_assign()
returns trigger language plpgsql
set search_path = public as $$
begin
  new.auto_assign := (new.doctor_id is null);
  return new;
end $$;

drop trigger if exists trg_auto_assign on public.appointments;
create trigger trg_auto_assign
  before insert or update of doctor_id on public.appointments
  for each row execute function public.sync_auto_assign();

-- ============================================================
--  6. СТОРОЖ ПУЛА
--     Нельзя набрать заявок «любой» больше, чем есть свободных
--     врачей на это время. Иначе последний пациент придёт
--     в пустоту.
-- ============================================================

create or replace function public.guard_pool_slot()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  v_free int;
  v_pool int;
begin
  if new.doctor_id is not null or new.status = 'cancel' then
    return new;
  end if;

  select count(*) into v_free from public.free_doctors(new.date, new.time) f;

  if v_free = 0 then
    raise exception 'На это время нет свободного врача'
      using errcode = 'P0001', hint = 'SLOT_TAKEN';
  end if;

  select count(*) into v_pool
    from public.appointments a
   where a.doctor_id is null
     and a.date = new.date
     and a.status <> 'cancel'
     and a.id is distinct from new.id
     and public.safe_time(a.time) = public.safe_time(new.time);

  if v_pool >= v_free then
    raise exception 'Все свободные врачи на это время уже заняты — выберите другое'
      using errcode = 'P0001', hint = 'SLOT_TAKEN';
  end if;

  return new;
end $$;

drop trigger if exists trg_pool_slot on public.appointments;
create trigger trg_pool_slot
  before insert or update of date, time, doctor_id, status on public.appointments
  for each row execute function public.guard_pool_slot();

-- один номер не займёт один и тот же час дважды
do $$
begin
  create unique index if not exists appointments_phone_slot_uniq
    on public.appointments (
      (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9)),
      date,
      time
    )
    where status <> 'cancel';
exception
  when unique_violation then
    raise notice 'Индекс по номеру и слоту не создан: в базе уже есть дубли. Разберите их вручную.';
end $$;

-- ============================================================
--  7. КТО ОТМЕНИЛ
--     Пациент по ссылке (нет входа) → patient.
--     Врач в кабинете → doctor. Админ → admin.
-- ============================================================

create or replace function public.stamp_cancel()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.status = 'cancel' and old.status is distinct from 'cancel' then
    new.cancelled_at := now();
    new.cancelled_by := case
      when auth.uid() is null   then 'patient'
      when public.is_admin()    then 'admin'
      else 'doctor'
    end;
  end if;
  return new;
end $$;

drop trigger if exists trg_stamp_cancel on public.appointments;
create trigger trg_stamp_cancel
  before update on public.appointments
  for each row execute function public.stamp_cancel();

-- ============================================================
--  8. ВРАЧ ПРИНИМАЕТ ЗАЯВКУ
--     Атомарно. Двое нажали одновременно — второй получит
--     «уже взяли» и не сломает запись.
-- ============================================================

create or replace function public.claim_appointment(p_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public as $$
declare
  v_me   uuid := public.my_doctor_id();
  v_a    public.appointments;
  v_rows int := 0;
  v_name text;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_staff');
  end if;

  select * into v_a from public.appointments where id = p_id for update;

  if v_a.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_a.status = 'cancel' then
    return jsonb_build_object('ok', false, 'reason', 'cancelled');
  end if;

  if v_a.doctor_id = v_me then
    return jsonb_build_object('ok', true, 'reason', 'already', 'doctor_id', v_me);
  end if;

  if v_a.doctor_id is not null then
    select d.name into v_name from public.doctors d where d.id = v_a.doctor_id;
    return jsonb_build_object('ok', false, 'reason', 'taken',
                              'doctor', coalesce(v_name, 'другой врач'));
  end if;

  if not public.slot_free_for(v_me, v_a.date, v_a.time, p_id) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;

  begin
    update public.appointments
       set doctor_id  = v_me,
           status     = 'confirmed',
           claimed_at = now(),
           claimed_by = v_me,
           updated_at = now()
     where id = p_id
       and doctor_id is null
       and status <> 'cancel';

    get diagnostics v_rows = row_count;
  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'reason', 'busy');
    when unique_violation then
      return jsonb_build_object('ok', false, 'reason', 'busy');
  end;

  if v_rows = 0 then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;

  -- остальным врачам окно больше не интересно
  update public.notifications n
     set status = 'skipped'
   where n.appointment_id = p_id
     and n.status = 'pending'
     and n.kind = 'new'
     and n.recipient_tg is distinct from (
           select s.telegram_chat_id from public.staff s
            where s.doctor_id = v_me and s.telegram_chat_id is not null
            limit 1
         );

  return jsonb_build_object('ok', true, 'reason', 'claimed', 'doctor_id', v_me);
end $$;

-- ============================================================
--  9. ОТМЕНА ВРАЧОМ ИЛИ АДМИНОМ
-- ============================================================

create or replace function public.cancel_booking(p_id uuid, p_reason text default null)
returns jsonb
language plpgsql security definer
set search_path = public as $$
declare
  v_me uuid := public.my_doctor_id();
  v_a  public.appointments;
begin
  select * into v_a from public.appointments where id = p_id;

  if v_a.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_a.status = 'cancel' then
    return jsonb_build_object('ok', true, 'reason', 'already');
  end if;

  if v_a.status = 'done' then
    return jsonb_build_object('ok', false, 'reason', 'done');
  end if;

  if not (
       public.is_admin()
       or v_a.doctor_id = v_me
       or (v_a.doctor_id is null and v_me is not null)
     ) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  update public.appointments
     set status = 'cancel',
         cancel_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         updated_at = now()
   where id = p_id;

  return jsonb_build_object('ok', true, 'reason', 'cancelled');
end $$;

-- админ назначает конкретного врача на заявку «любой свободный»
create or replace function public.assign_appointment(p_id uuid, p_doctor uuid)
returns jsonb
language plpgsql security definer
set search_path = public as $$
declare
  v_a    public.appointments;
  v_rows int := 0;
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_a from public.appointments where id = p_id for update;

  if v_a.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_a.status = 'cancel' then
    return jsonb_build_object('ok', false, 'reason', 'cancelled');
  end if;

  if not public.slot_free_for(p_doctor, v_a.date, v_a.time, p_id) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;

  update public.appointments
     set doctor_id  = p_doctor,
         status     = 'confirmed',
         claimed_at = now(),
         claimed_by = p_doctor,
         updated_at = now()
   where id = p_id and status <> 'cancel';

  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  update public.notifications n
     set status = 'skipped'
   where n.appointment_id = p_id and n.status = 'pending' and n.kind = 'new'
     and n.recipient_tg is distinct from (
           select s.telegram_chat_id from public.staff s
            where s.doctor_id = p_doctor and s.telegram_chat_id is not null limit 1);

  return jsonb_build_object('ok', true, 'reason', 'assigned');
end $$;

-- пациент по ссылке: нельзя отменить то, что уже прошло
create or replace function public.cancel_appointment(p_token uuid)
returns boolean
language plpgsql security definer
set search_path = public as $$
begin
  update public.appointments
     set status = 'cancel', updated_at = now()
   where public_token = p_token
     and status in ('new', 'confirmed');
  return found;
end $$;

-- ============================================================
--  10. УВЕДОМЛЕНИЯ
--      • заявка «любой» — всем свободным в это время врачам;
--      • заявку приняли — пациенту и врачу;
--      • отмена — врачу.
-- ============================================================

create or replace function public.queue_notifications()
returns trigger language plpgsql security definer
set search_path = public as $$
declare
  v_doctor_chat  bigint;
  v_patient_chat bigint;
  v_when   timestamptz;
  v_label  text;
  v_token  text;
  v_t      time;
  v_doc    text;
  v_base   text;
  v_link   text;
begin
  v_t     := coalesce(public.safe_time(new.time), time '00:00');
  v_when  := new.date + v_t;
  v_label := to_char(new.date, 'DD.MM.YYYY') || ' в ' || to_char(v_t, 'HH24:MI');
  v_token := coalesce(new.public_token::text, '');

  /* готовая ссылка на управление записью: пациент нажимает и отменяет.
     Адрес сайта задаётся один раз: update settings set site_url = 'https://…' */
  select nullif(btrim(coalesce(s.site_url, '')), '') into v_base
    from public.settings s where s.id = 1;

  v_link := case
    when v_base is not null then rtrim(v_base, '/') || '/my.html?t=' || v_token
    else v_token
  end;

  -- ---------- отмена ----------
  if new.status = 'cancel' then
    update public.notifications
       set status = 'skipped'
     where appointment_id = new.id and status = 'pending';

    if tg_op = 'UPDATE' and old.status is distinct from 'cancel' then
      select s.telegram_chat_id into v_doctor_chat
        from public.staff s
       where s.doctor_id = coalesce(new.doctor_id, new.claimed_by)
       limit 1;

      if v_doctor_chat is not null then
        insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text)
        values (new.id, 'cancelled', v_doctor_chat, 'doctor',
          'Запись отменена: ' || new.name || ', ' || v_label ||
          coalesce(' · ' || new.cancel_reason, ''))
        on conflict (appointment_id, kind, recipient_tg) do nothing;
      end if;
    end if;

    return new;
  end if;

  -- ---------- заявка без врача: всем свободным ----------
  if new.doctor_id is null then
    insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text)
    select new.id, 'new', s.telegram_chat_id, 'doctor',
           'Свободное окно: ' || new.name || ', ' || v_label ||
           coalesce(' · ' || new.service, '') ||
           coalesce(' · тел. ' || new.phone, '') ||
           ' — может принять любой свободный врач'
      from public.staff s
     where s.telegram_chat_id is not null
       and coalesce(s.notify_new, true)
       and s.doctor_id in (select f.doctor_id from public.free_doctors(new.date, new.time) f)
    on conflict (appointment_id, kind, recipient_tg) do nothing;

  -- ---------- заявка на конкретного врача ----------
  else
    select s.telegram_chat_id into v_doctor_chat
      from public.staff s
     where s.doctor_id = new.doctor_id
     limit 1;

    if v_doctor_chat is not null then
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
          'Вы приняли запись: ' || new.name || ', ' || v_label)
        on conflict (appointment_id, kind, recipient_tg) do nothing;
      end if;

      insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text, scheduled_at)
      values (new.id, 'day', v_doctor_chat, 'doctor',
        'Завтра приём: ' || new.name || ', ' || v_label, v_when - interval '1 day')
      on conflict (appointment_id, kind, recipient_tg) do nothing;

      insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text, scheduled_at)
      values (new.id, 'hour', v_doctor_chat, 'doctor',
        'Через час: ' || new.name || ', ' || v_label, v_when - interval '1 hour')
      on conflict (appointment_id, kind, recipient_tg) do nothing;
    end if;
  end if;

  -- ---------- пациенту ----------
  select v.chat_id into v_patient_chat
    from public.phone_verifications v
   where right(regexp_replace(v.phone, '\D', '', 'g'), 9)
       = right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 9)
     and v.status = 'verified'
   order by v.verified_at desc
   limit 1;

  if v_patient_chat is not null then
    if tg_op = 'INSERT' then
      insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text, scheduled_at)
      values (new.id, 'patient_new', v_patient_chat, 'patient',
        'Запись принята: ' || v_label ||
        case when new.doctor_id is null then '. Ищем свободного врача.' else '.' end ||
        ' Отменить или перенести: ' || v_link,
        now() + interval '2 seconds')
      on conflict (appointment_id, kind, recipient_tg) do nothing;

    elsif new.status = 'confirmed' and old.status is distinct from 'confirmed' then
      select d.name into v_doc from public.doctors d where d.id = new.doctor_id;

      insert into public.notifications (appointment_id, kind, recipient_tg, recipient_role, text, scheduled_at)
      values (new.id, 'claimed', v_patient_chat, 'patient',
        'Вас записал ' || coalesce(v_doc, 'врач') || ': ' || v_label ||
        '. Отменить или перенести: ' || v_link,
        now() + interval '2 seconds')
      on conflict (appointment_id, kind, recipient_tg) do nothing;
    end if;
  end if;

  return new;
end $$;

drop trigger if exists trg_queue_notifications on public.appointments;
create trigger trg_queue_notifications
  after insert or update of status on public.appointments
  for each row execute function public.queue_notifications();

-- ============================================================
--  11. ПРАВИЛА ДОСТУПА
--      Заявки без врача должны видеть все врачи — иначе
--      некому их принимать.
-- ============================================================

drop policy if exists appointments_staff_read on public.appointments;
create policy appointments_staff_read on public.appointments
  for select to authenticated
  using (
    public.is_admin()
    or doctor_id = public.my_doctor_id()
    or doctor_id is null
  );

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
--  12. ПРАВА НА ФУНКЦИИ
-- ============================================================

revoke execute on function public.free_doctors(date, text)        from public, anon;
revoke execute on function public.claim_appointment(uuid)         from public, anon;
revoke execute on function public.cancel_booking(uuid, text)      from public, anon;
revoke execute on function public.assign_appointment(uuid, uuid)  from public, anon;
revoke execute on function public.slot_free_for(uuid, date, text, uuid) from public, anon;

grant execute on function public.free_doctors(date, text)               to authenticated, anon;
grant execute on function public.claim_appointment(uuid)                to authenticated;
grant execute on function public.cancel_booking(uuid, text)             to authenticated;
grant execute on function public.assign_appointment(uuid, uuid)         to authenticated;
grant execute on function public.slot_free_for(uuid, date, text, uuid)  to authenticated, anon;

-- ============================================================
--  13. ПРОВЕРКА
-- ============================================================

select 'заявок без врача (любой свободный)' as что,
       count(*) as сколько
  from public.appointments
 where doctor_id is null and status <> 'cancel'
union all
select 'уже приняты врачом', count(*)
  from public.appointments
 where claimed_at is not null
union all
select 'уведомлений в очереди', count(*)
  from public.notifications
 where status = 'pending';
