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
