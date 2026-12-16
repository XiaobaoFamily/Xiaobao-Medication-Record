-- 在 Supabase Dashboard > SQL Editor 中执行整份文件。
create extension if not exists pgcrypto;

create table if not exists public.medication_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  type text not null check (type in ('inhaled', 'oral', 'behavior', 'brushing', 'elimination', 'supplement')),
  supplement_action text,
  medicine text,
  dose_amount numeric,
  dose_unit text check (dose_unit in ('mcg', 'mg', 'g', 'mL', 'IU', '片', '粒', '滴', '喷')),
  frequency text,
  bowel_movement boolean,
  urine_amount integer check (urine_amount >= 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint medication_details_match_type check (
    (type = 'supplement' and (medicine is null or length(btrim(medicine)) > 0) and dose_amount is not null and dose_amount > 0 and dose_unit is not null and (frequency is null or length(btrim(frequency)) > 0) and bowel_movement is null and urine_amount is null)
    or
    (type = 'inhaled' and medicine is not null and dose_amount > 0 and dose_unit is not null and frequency is not null and bowel_movement is null and urine_amount is null)
    or (type = 'oral' and medicine is not null and dose_amount > 0 and dose_unit is not null and frequency is not null and bowel_movement is null and urine_amount is null)
    or (type in ('behavior', 'brushing') and medicine is null and dose_amount is null and dose_unit is null and frequency is null and bowel_movement is null and urine_amount is null)
    or (type = 'elimination' and medicine is null and dose_amount is null and dose_unit is null and frequency is null and bowel_movement is not null and urine_amount is not null)
  ),
  constraint supplement_action_matches_type check (
    (type = 'supplement' and supplement_action is not null and supplement_action in ('start', 'end'))
    or (type <> 'supplement' and supplement_action is null)
  )
);

create index if not exists medication_records_user_time_idx
  on public.medication_records (user_id, occurred_at desc);

create table if not exists public.medical_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  occurred_on date not null default current_date,
  event_type text not null check (event_type in ('vaccine', 'illness', 'medication_start', 'medication_change')),
  title text not null check (length(btrim(title)) > 0),
  dose text check (dose is null or length(btrim(dose)) > 0),
  frequency text check (frequency is null or length(btrim(frequency)) > 0),
  source_medication_record_id uuid references public.medication_records(id) on delete set null,
  is_user_edited boolean not null default false,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint medical_history_details_match_type check (
    (event_type in ('vaccine', 'illness') and dose is null and frequency is null)
    or (event_type = 'medication_start' and dose is not null and frequency is not null)
    or (event_type = 'medication_change' and (dose is not null or frequency is not null))
  )
);

alter table public.medical_history
add column if not exists source_medication_record_id uuid
references public.medication_records(id) on delete set null;

alter table public.medical_history
add column if not exists is_user_edited boolean not null default false;

alter table public.medical_history
drop constraint if exists medical_history_event_type_check;

alter table public.medical_history
add constraint medical_history_event_type_check
check (event_type in ('vaccine', 'illness', 'medication_start', 'medication_change'));

alter table public.medical_history
drop constraint if exists medical_history_details_match_type;

alter table public.medical_history
add constraint medical_history_details_match_type check (
  (event_type in ('vaccine', 'illness') and dose is null and frequency is null)
  or (event_type = 'medication_start' and dose is not null and frequency is not null)
  or (event_type = 'medication_change' and (dose is not null or frequency is not null))
);

create table if not exists public.medications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('inhaled', 'oral')),
  medicine text not null check (length(btrim(medicine)) > 0),
  medicine_key text not null check (length(btrim(medicine_key)) > 0),
  status text not null default 'active' check (status in ('active', 'finished', 'stopped')),
  started_on date not null,
  current_dose_amount numeric not null check (current_dose_amount > 0),
  current_dose_unit text not null,
  current_frequency text not null check (length(btrim(current_frequency)) > 0),
  last_recorded_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint medications_type_key_unique unique (type, medicine_key)
);

create index if not exists medical_history_user_date_idx
  on public.medical_history (user_id, occurred_on desc, created_at desc);

create unique index if not exists medical_history_source_record_idx
  on public.medical_history (source_medication_record_id)
  where source_medication_record_id is not null;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists medication_records_set_updated_at on public.medication_records;
create trigger medication_records_set_updated_at
before update on public.medication_records
for each row execute function public.set_updated_at();

drop trigger if exists medical_history_set_updated_at on public.medical_history;
create trigger medical_history_set_updated_at
before update on public.medical_history
for each row execute function public.set_updated_at();

drop trigger if exists medications_set_updated_at on public.medications;
create trigger medications_set_updated_at
before update on public.medications
for each row execute function public.set_updated_at();

create or replace function public.record_medication_change_in_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_record public.medication_records%rowtype;
  medication_label text;
  dose_changed boolean;
  frequency_changed boolean;
begin
  if new.type not in ('inhaled', 'oral') then
    return new;
  end if;

  medication_label := case new.type when 'inhaled' then '吸入药' else '口服药' end;

  insert into public.medications (
    user_id,
    type,
    medicine,
    medicine_key,
    started_on,
    current_dose_amount,
    current_dose_unit,
    current_frequency,
    last_recorded_at
  )
  values (
    new.user_id,
    new.type,
    new.medicine,
    lower(btrim(new.medicine)),
    (new.occurred_at at time zone 'America/Chicago')::date,
    new.dose_amount,
    new.dose_unit,
    new.frequency,
    new.occurred_at
  )
  on conflict (type, medicine_key)
  do update set
    medicine = case
      when excluded.last_recorded_at >= medications.last_recorded_at then excluded.medicine
      else medications.medicine
    end,
    started_on = least(medications.started_on, excluded.started_on),
    current_dose_amount = case
      when excluded.last_recorded_at >= medications.last_recorded_at then excluded.current_dose_amount
      else medications.current_dose_amount
    end,
    current_dose_unit = case
      when excluded.last_recorded_at >= medications.last_recorded_at then excluded.current_dose_unit
      else medications.current_dose_unit
    end,
    current_frequency = case
      when excluded.last_recorded_at >= medications.last_recorded_at then excluded.current_frequency
      else medications.current_frequency
    end,
    last_recorded_at = greatest(medications.last_recorded_at, excluded.last_recorded_at);

  select record.*
  into previous_record
  from public.medication_records as record
  where record.id <> new.id
    and record.type = new.type
    and lower(btrim(record.medicine)) = lower(btrim(new.medicine))
    and (record.occurred_at, record.created_at, record.id)
      < (new.occurred_at, new.created_at, new.id)
  order by record.occurred_at desc, record.created_at desc, record.id desc
  limit 1;

  if not found then
    insert into public.medical_history (
      user_id,
      occurred_on,
      event_type,
      title,
      dose,
      frequency,
      source_medication_record_id,
      note
    )
    values (
      new.user_id,
      (new.occurred_at at time zone 'America/Chicago')::date,
      'medication_start',
      format('新增%s：%s', medication_label, new.medicine),
      concat(new.dose_amount, ' ', new.dose_unit),
      new.frequency,
      new.id,
      format(
        '由%s记录自动生成。这是药物 %s 的首次记录，初始方案：%s %s，%s。',
        medication_label,
        new.medicine,
        new.dose_amount,
        new.dose_unit,
        new.frequency
      )
    )
    on conflict (source_medication_record_id)
      where source_medication_record_id is not null
      do nothing;

    return new;
  end if;

  dose_changed := previous_record.dose_amount is distinct from new.dose_amount
    or previous_record.dose_unit is distinct from new.dose_unit;
  frequency_changed := previous_record.frequency is distinct from new.frequency;

  if not dose_changed and not frequency_changed then
    return new;
  end if;

  insert into public.medical_history (
    user_id,
    occurred_on,
    event_type,
    title,
    dose,
    frequency,
    source_medication_record_id,
    note
  )
  values (
    new.user_id,
    (new.occurred_at at time zone 'America/Chicago')::date,
    'medication_change',
    format('%s：%s', medication_label, new.medicine),
    case when dose_changed then concat(new.dose_amount, ' ', new.dose_unit) else null end,
    case when frequency_changed then new.frequency else null end,
    new.id,
    format(
      '由%s记录自动生成。药物 %s 的原方案：%s %s，%s；新方案：%s %s，%s。',
      medication_label,
      new.medicine,
      previous_record.dose_amount,
      previous_record.dose_unit,
      previous_record.frequency,
      new.dose_amount,
      new.dose_unit,
      new.frequency
    )
  )
  on conflict (source_medication_record_id)
    where source_medication_record_id is not null
    do nothing;

  return new;
end;
$$;

drop trigger if exists medication_records_add_history on public.medication_records;
create trigger medication_records_add_history
after insert on public.medication_records
for each row execute function public.record_medication_change_in_history();

alter table public.medication_records enable row level security;
alter table public.medical_history enable row level security;

drop policy if exists "Users can read own records" on public.medication_records;
drop policy if exists "Users can insert own records" on public.medication_records;
drop policy if exists "Users can update own records" on public.medication_records;
drop policy if exists "Users can delete own records" on public.medication_records;
drop policy if exists "Caregivers can read shared records" on public.medication_records;
drop policy if exists "Caregivers can insert shared records" on public.medication_records;
drop policy if exists "Caregivers can update shared records" on public.medication_records;
drop policy if exists "Caregivers can delete shared records" on public.medication_records;

-- 只有这两个 Supabase Auth 用户可以访问；两人共享全部记录。
create policy "Caregivers can read shared records"
on public.medication_records for select
to authenticated
using (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
);

create policy "Caregivers can insert shared records"
on public.medication_records for insert
to authenticated
with check (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
  and (select auth.uid()) = user_id
);

create policy "Caregivers can update shared records"
on public.medication_records for update
to authenticated
using (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
)
with check (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
  and user_id in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
);

create policy "Caregivers can delete shared records"
on public.medication_records for delete
to authenticated
using (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
);

drop policy if exists "Caregivers can read shared medical history" on public.medical_history;
drop policy if exists "Caregivers can insert shared medical history" on public.medical_history;
drop policy if exists "Caregivers can update shared medical history" on public.medical_history;
drop policy if exists "Caregivers can delete shared medical history" on public.medical_history;

create policy "Caregivers can read shared medical history"
on public.medical_history for select
to authenticated
using (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
);

create policy "Caregivers can insert shared medical history"
on public.medical_history for insert
to authenticated
with check (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
  and (select auth.uid()) = user_id
);

create policy "Caregivers can update shared medical history"
on public.medical_history for update
to authenticated
using (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
)
with check (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
  and user_id in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
);

create policy "Caregivers can delete shared medical history"
on public.medical_history for delete
to authenticated
using (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
);

alter table public.medications enable row level security;

drop policy if exists "Caregivers can read shared medications" on public.medications;
drop policy if exists "Caregivers can update shared medications" on public.medications;

create policy "Caregivers can read shared medications"
on public.medications for select
to authenticated
using (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
);

create policy "Caregivers can update shared medications"
on public.medications for update
to authenticated
using (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
)
with check (
  (select auth.uid()) in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
  and user_id in (
    'f95b14d7-4881-4433-8442-a401831544e6'::uuid,
    '45d59985-1e2c-424c-841a-18857c9a21a8'::uuid
  )
);

-- 从现有用药记录建立药物清单；已有状态不会被覆盖。
with medication_versions as (
  select
    record.*,
    min((record.occurred_at at time zone 'America/Chicago')::date) over medication_group as started_on,
    row_number() over (
      partition by record.type, lower(btrim(record.medicine))
      order by record.occurred_at desc, record.created_at desc, record.id desc
    ) as latest_number
  from public.medication_records as record
  where record.type in ('inhaled', 'oral')
  window medication_group as (
    partition by record.type, lower(btrim(record.medicine))
  )
)
insert into public.medications (
  user_id,
  type,
  medicine,
  medicine_key,
  started_on,
  current_dose_amount,
  current_dose_unit,
  current_frequency,
  last_recorded_at
)
select
  version.user_id,
  version.type,
  version.medicine,
  lower(btrim(version.medicine)),
  version.started_on,
  version.dose_amount,
  version.dose_unit,
  version.frequency,
  version.occurred_at
from medication_versions as version
where version.latest_number = 1
on conflict (type, medicine_key)
do update set
  medicine = excluded.medicine,
  started_on = least(medications.started_on, excluded.started_on),
  current_dose_amount = excluded.current_dose_amount,
  current_dose_unit = excluded.current_dose_unit,
  current_frequency = excluded.current_frequency,
  last_recorded_at = excluded.last_recorded_at;

-- 清除尚未手动编辑的旧自动事件，再按“类型 + 药名”重新生成，修复不同口服药互相切换时的误判。
delete from public.medical_history
where source_medication_record_id is not null
  and not is_user_edited;

-- 补齐已有记录中的首次用药和同一种药的方案变化。
with ordered_medication as (
  select
    record.*,
    lag(record.id) over medication_order as previous_id,
    lag(record.dose_amount) over medication_order as previous_dose_amount,
    lag(record.dose_unit) over medication_order as previous_dose_unit,
    lag(record.frequency) over medication_order as previous_frequency
  from public.medication_records as record
  where record.type in ('inhaled', 'oral')
  window medication_order as (
    partition by record.type, lower(btrim(record.medicine))
    order by record.occurred_at, record.created_at, record.id
  )
),
changed_medication as (
  select
    ordered.*,
    ordered.previous_id is null as medicine_is_new,
    (
      ordered.previous_id is not null
      and (
        ordered.previous_dose_amount is distinct from ordered.dose_amount
        or ordered.previous_dose_unit is distinct from ordered.dose_unit
      )
    ) as dose_changed,
    (
      ordered.previous_id is not null
      and ordered.previous_frequency is distinct from ordered.frequency
    ) as frequency_changed
  from ordered_medication as ordered
)
insert into public.medical_history (
  user_id,
  occurred_on,
  event_type,
  title,
  dose,
  frequency,
  source_medication_record_id,
  note
)
select
  changed.user_id,
  (changed.occurred_at at time zone 'America/Chicago')::date,
  case when changed.medicine_is_new then 'medication_start' else 'medication_change' end,
  case
    when changed.medicine_is_new then format(
      '新增%s：%s',
      case changed.type when 'inhaled' then '吸入药' else '口服药' end,
      changed.medicine
    )
    else format(
      '%s：%s',
      case changed.type when 'inhaled' then '吸入药' else '口服药' end,
      changed.medicine
    )
  end,
  case
    when changed.medicine_is_new or changed.dose_changed
      then concat(changed.dose_amount, ' ', changed.dose_unit)
    else null
  end,
  case
    when changed.medicine_is_new or changed.frequency_changed
      then changed.frequency
    else null
  end,
  changed.id,
  case
    when changed.medicine_is_new then format(
      '由历史%s记录自动补充。这是药物 %s 的首次记录，初始方案：%s %s，%s。',
      case changed.type when 'inhaled' then '吸入药' else '口服药' end,
      changed.medicine,
      changed.dose_amount,
      changed.dose_unit,
      changed.frequency
    )
    else format(
      '由历史%s记录自动补充。药物 %s 的原方案：%s %s，%s；新方案：%s %s，%s。',
      case changed.type when 'inhaled' then '吸入药' else '口服药' end,
      changed.medicine,
      changed.previous_dose_amount,
      changed.previous_dose_unit,
      changed.previous_frequency,
      changed.dose_amount,
      changed.dose_unit,
      changed.frequency
    )
  end
from changed_medication as changed
where changed.medicine_is_new
  or changed.dose_changed
  or changed.frequency_changed
on conflict (source_medication_record_id)
  where source_medication_record_id is not null
  do update set
    occurred_on = excluded.occurred_on,
    event_type = excluded.event_type,
    title = excluded.title,
    dose = excluded.dose,
    frequency = excluded.frequency,
    note = excluded.note
  where not medical_history.is_user_edited;


-- 呼吸、体重、食物记录（独立于用药事件）
-- 在 Supabase SQL Editor 执行整份文件。可重复运行，不修改既有用药记录。
begin;

create or replace function public.valid_health_foods(items jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare item jsonb;
begin
  if items is null or jsonb_typeof(items) <> 'array' then return false; end if;
  if jsonb_array_length(items) = 0 then return false; end if;
  for item in select * from jsonb_array_elements(items) loop
    if jsonb_typeof(item) <> 'object'
      or jsonb_typeof(item->'name') is distinct from 'string'
      or length(btrim(item->>'name')) = 0
      or jsonb_typeof(item->'unit') is distinct from 'string'
      or length(btrim(item->>'unit')) = 0
      or jsonb_typeof(item->'base') is distinct from 'number'
      or jsonb_typeof(item->'calories') is distinct from 'number'
      or jsonb_typeof(item->'quantity') is distinct from 'number'
      then return false; end if;
    if (item->>'base')::numeric <= 0 or (item->>'calories')::numeric < 0
      or (item->>'quantity')::numeric < 0 then return false; end if;
    if item ? 'trackGrams' and jsonb_typeof(item->'trackGrams') <> 'boolean' then return false; end if;
    if item->'grams' is not null and item->'grams' <> 'null'::jsonb then
      if jsonb_typeof(item->'grams') <> 'number' then return false; end if;
      if (item->>'grams')::numeric <= 0 then return false; end if;
    end if;
  end loop;
  return true;
end;
$$;

create table if not exists public.health_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('breathing', 'weight', 'food')),
  occurred_at timestamptz not null default now(),
  value numeric,
  state text,
  foods jsonb,
  note text,
  created_at timestamptz not null default now(),
  constraint health_record_details check (
    (kind = 'breathing' and value is not null and value > 0 and value < 'Infinity'::numeric
      and state is not null and state in ('sleeping', 'resting', 'active', 'other') and foods is null)
    or (kind = 'weight' and value is not null and value > 0 and value < 'Infinity'::numeric and state is null and foods is null)
    or (kind = 'food' and value is null and state is null and public.valid_health_foods(foods)
      and jsonb_path_exists(foods, '$[*] ? (@.quantity > 0)'))
  )
);
create index if not exists health_records_time_idx on public.health_records (occurred_at desc, id desc);

create table if not exists public.health_settings (
  id text primary key check (id = 'food_defaults'),
  foods jsonb not null check (public.valid_health_foods(foods))
);

-- 沿用两位照护者共享权限；新增记录的 user_id 必须为当前登录用户。
alter table public.health_records enable row level security;
alter table public.health_settings enable row level security;

do $$
declare table_name text;
  caregivers text := '(select auth.uid()) in (''f95b14d7-4881-4433-8442-a401831544e6''::uuid, ''45d59985-1e2c-424c-841a-18857c9a21a8''::uuid)';
begin
  foreach table_name in array array['health_records', 'health_settings'] loop
    execute format('drop policy if exists "Caregivers read health" on public.%I', table_name);
    execute format('drop policy if exists "Caregivers insert health" on public.%I', table_name);
    execute format('drop policy if exists "Caregivers update health" on public.%I', table_name);
    execute format('drop policy if exists "Caregivers delete health" on public.%I', table_name);
    execute format('create policy "Caregivers read health" on public.%I for select to authenticated using (%s)', table_name, caregivers);
    execute format('create policy "Caregivers insert health" on public.%I for insert to authenticated with check (%s %s)', table_name, caregivers,
      case when table_name = 'health_records' then 'and user_id = (select auth.uid())' else '' end);
    execute format('create policy "Caregivers update health" on public.%I for update to authenticated using (%s) with check (%s %s)', table_name, caregivers, caregivers,
      case when table_name = 'health_records' then 'and user_id in (''f95b14d7-4881-4433-8442-a401831544e6''::uuid, ''45d59985-1e2c-424c-841a-18857c9a21a8''::uuid)' else '' end);
    execute format('create policy "Caregivers delete health" on public.%I for delete to authenticated using (%s)', table_name, caregivers);
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
    execute format('revoke all on public.%I from anon', table_name);
  end loop;
end;
$$;

insert into public.health_settings (id, foods) values ('food_defaults', '[
  {"name":"大冻干","unit":"颗","base":3,"calories":5,"grams":null,"quantity":0},
  {"name":"小冻干","unit":"颗","base":1,"calories":1,"grams":null,"quantity":0},
  {"name":"猫条","unit":"根","base":1,"calories":15,"grams":null,"trackGrams":false,"quantity":0},
  {"name":"湿粮","unit":"袋","base":1,"calories":80,"grams":null,"trackGrams":false,"quantity":1.5},
  {"name":"湿粮","unit":"罐","base":1,"calories":0,"grams":null,"trackGrams":false,"quantity":0},
  {"name":"干粮","unit":"克","base":1,"calories":4.1,"grams":1,"quantity":15}
]'::jsonb) on conflict (id) do nothing;

notify pgrst, 'reload schema';
commit;
