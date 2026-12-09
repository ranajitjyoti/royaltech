-- Run this in the Supabase SQL Editor before using the Missing Items page.

create table if not exists public.cakes_missing_item_lots (
    lot_id uuid primary key default gen_random_uuid(),
    product_key text not null,
    name text not null check (char_length(trim(name)) between 1 and 120),
    image_url text not null default '',
    quantity numeric(12, 3) not null check (quantity > 0),
    price numeric(12, 2) not null default 0,
    recorded_at timestamptz not null default now()
);

create index if not exists cakes_missing_item_lots_recorded_idx
    on public.cakes_missing_item_lots (recorded_at desc, lot_id desc);

-- Add price column if upgrading from older schema
alter table public.cakes_missing_item_lots add column if not exists price numeric(12, 2) not null default 0;

alter table public.cakes_missing_item_lots enable row level security;

revoke all on public.cakes_missing_item_lots from public, anon, authenticated;
grant select, insert on public.cakes_missing_item_lots to authenticated;

drop policy if exists "Admins can read missing item lots" on public.cakes_missing_item_lots;
create policy "Admins can read missing item lots"
    on public.cakes_missing_item_lots
    for select
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can record missing item lots" on public.cakes_missing_item_lots;
create policy "Admins can record missing item lots"
    on public.cakes_missing_item_lots
    for insert
    to authenticated
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

grant delete on public.cakes_missing_item_lots to authenticated;

drop policy if exists "Admins can delete missing item lots" on public.cakes_missing_item_lots;
create policy "Admins can delete missing item lots"
    on public.cakes_missing_item_lots
    for delete
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

-- Add refunded_at column for refund tracking (null = active, timestamp = refunded)
alter table public.cakes_missing_item_lots add column if not exists refunded_at timestamptz default null;

-- Add lot_type column: 'missing' (default) or 'damaged'
alter table public.cakes_missing_item_lots add column if not exists lot_type text not null default 'missing';

grant update on public.cakes_missing_item_lots to authenticated;

drop policy if exists "Admins can update missing item lots" on public.cakes_missing_item_lots;
create policy "Admins can update missing item lots"
    on public.cakes_missing_item_lots
    for update
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

notify pgrst, 'reload schema';
