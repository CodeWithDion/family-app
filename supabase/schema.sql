-- Family app database. Run once: Supabase dashboard > SQL Editor > paste > Run.
-- Then add your family's emails at the bottom of this file (or run that part on its own).

-- Who may use the app. Nobody can read or edit this through the website.
create table if not exists public.family_members (
  email text primary key
);
alter table public.family_members enable row level security;
revoke all on public.family_members from anon, authenticated;

create or replace function public.is_family()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.family_members
    where lower(email) = lower(auth.jwt() ->> 'email')
  );
$$;

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  shop text not null,
  date date not null,
  total_cents integer not null check (total_cents > 0),
  items jsonb not null default '[]',
  photo_path text,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('income', 'expense')),
  amount_cents integer not null check (amount_cents > 0),
  category text not null,
  note text not null default '',
  date date not null,
  receipt_id uuid references public.receipts (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.grocery_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  qty numeric not null default 1 check (qty > 0),
  on_list boolean not null default true,
  price_cents integer check (price_cents > 0),
  last_price_cents integer,
  created_at timestamptz not null default now()
);

create table if not exists public.todos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  period text not null check (period in ('day', 'week', 'month', 'year')),
  period_start date not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

-- Signed-in family members can do everything; everyone else can do nothing.
do $$
declare t text;
begin
  foreach t in array array['receipts', 'transactions', 'grocery_items', 'todos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists family_all on public.%I', t);
    execute format(
      'create policy family_all on public.%I for all to authenticated using (public.is_family()) with check (public.is_family())', t);
  end loop;
end $$;

-- Saving a receipt, its expense and the trolley happens all together or not at all.
create or replace function public.checkout(
  p_shop text, p_date date, p_total_cents integer, p_category text,
  p_items jsonb, p_item_ids uuid[], p_photo_path text
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  rid uuid;
  moved integer;
begin
  if not public.is_family() then
    raise exception 'Not a family member';
  end if;

  update public.grocery_items
     set on_list = false, last_price_cents = price_cents, price_cents = null
   where id = any (p_item_ids) and price_cents is not null;
  get diagnostics moved = row_count;
  if moved <> cardinality(p_item_ids) then
    raise exception 'The trolley changed. Please check it again.';
  end if;

  insert into public.receipts (shop, date, total_cents, items, photo_path)
  values (p_shop, p_date, p_total_cents, p_items, p_photo_path)
  returning id into rid;

  insert into public.transactions (type, amount_cents, category, note, date, receipt_id)
  values ('expense', p_total_cents, p_category, p_shop, p_date, rid);

  return rid;
end $$;

revoke all on function public.checkout(text, date, integer, text, jsonb, uuid[], text) from public, anon;
grant execute on function public.checkout(text, date, integer, text, jsonb, uuid[], text) to authenticated;
revoke all on function public.is_family() from public, anon;
grant execute on function public.is_family() to authenticated;

-- Private storage for receipt photos.
insert into storage.buckets (id, name, public)
values ('receipts', 'receipts', false)
on conflict (id) do nothing;

drop policy if exists family_receipt_photos on storage.objects;
create policy family_receipt_photos on storage.objects
  for all to authenticated
  using (bucket_id = 'receipts' and public.is_family())
  with check (bucket_id = 'receipts' and public.is_family());

-- EDIT THESE, then run: one row per family member.
-- insert into public.family_members (email) values
--   ('parent@example.com'),
--   ('child@example.com');
