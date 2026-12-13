-- ============================================================
--  Миграция 006
--  1. Фото работы: два кадра — «до» и «после».
--  2. Визит может записать только его автор (врач — на себя).
--
--  Запускать в Supabase → SQL Editor → Run.
--  Повторный запуск безопасен.
-- ============================================================

-- ============================================================
--  1. ВТОРОЕ ФОТО У РАБОТЫ
-- ============================================================

alter table public.works add column if not exists image_url_after text;

comment on column public.works.image_url is 'Фото «до»';
comment on column public.works.image_url_after is 'Фото «после»';

-- ============================================================
--  2. ВИЗИТ ПИШЕТСЯ ТОЛЬКО НА СЕБЯ
--     Админ может записать визит на любого врача.
--     Врач — только на себя, иначе база откажет.
-- ============================================================

create or replace function public.guard_visit_doctor()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  my_doc uuid;
begin
  if public.is_admin() then
    return new;
  end if;

  my_doc := public.my_doctor_id();

  -- аккаунт не привязан к врачу — писать нечего
  if my_doc is null then
    raise exception 'Аккаунт не привязан к врачу'
      using errcode = 'P0001', hint = 'NO_DOCTOR';
  end if;

  -- пытаются записать на чужого врача
  if new.doctor_id is not null and new.doctor_id <> my_doc then
    raise exception 'Визит можно записать только на себя'
      using errcode = 'P0001', hint = 'VISIT_DOCTOR_LOCKED';
  end if;

  -- пустое поле — подставляем себя
  new.doctor_id := my_doc;
  return new;
end $$;

drop trigger if exists trg_guard_visit_doctor on public.visits;
create trigger trg_guard_visit_doctor
  before insert or update on public.visits
  for each row execute function public.guard_visit_doctor();

-- ============================================================
--  3. ПРОВЕРКА
-- ============================================================

select
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'works'
     and column_name = 'image_url_after')                 as колонка_фото_после,
  (select count(*) from pg_trigger
   where tgname = 'trg_guard_visit_doctor')               as правило_визита,
  (select count(*) from public.works)                     as работ_в_галерее;
