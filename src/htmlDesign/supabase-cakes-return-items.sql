-- Run this in the Supabase SQL Editor (after supabase-cakes-current-stock.sql) before using the Return Items page.

create table if not exists public.cakes_return_item_lots (
    lot_id uuid primary key default gen_random_uuid(),
    product_key text not null,
    name text not null check (char_length(trim(name)) between 1 and 120),
    image_url text not null default '',
    quantity numeric(12, 3) not null check (quantity > 0),
    price numeric(12, 2) not null default 0,
    stock_added_at timestamptz,
    recorded_at timestamptz not null default now(),
    refunded_at timestamptz default null
);

create index if not exists cakes_return_item_lots_recorded_idx
    on public.cakes_return_item_lots (recorded_at desc, lot_id desc);

alter table public.cakes_return_item_lots enable row level security;

revoke all on public.cakes_return_item_lots from public, anon, authenticated;
grant select, insert, update on public.cakes_return_item_lots to authenticated;

drop policy if exists "Admins can read return item lots" on public.cakes_return_item_lots;
create policy "Admins can read return item lots"
    on public.cakes_return_item_lots
    for select
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can record return item lots" on public.cakes_return_item_lots;
create policy "Admins can record return item lots"
    on public.cakes_return_item_lots
    for insert
    to authenticated
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can update return item lots" on public.cakes_return_item_lots;
create policy "Admins can update return item lots"
    on public.cakes_return_item_lots
    for update
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

-- Moves one expired stock lot (older than 72 hours) into Return Items and subtracts it from current stock.
create or replace function public.move_cakes_stock_lot_to_returns(p_lot_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    lot_row public.cakes_current_stock_lots%rowtype;
    stock_row public.cakes_current_stock%rowtype;
begin
    if p_lot_id is null then
        raise exception 'Select a stock lot to move.';
    end if;

    select * into lot_row
    from public.cakes_current_stock_lots
    where lot_id = p_lot_id
    for update;

    if not found then
        raise exception 'This stock lot no longer exists. Refresh and try again.';
    end if;

    if lot_row.received_at > now() - interval '72 hours' then
        raise exception 'Only expired stock lots can be moved to Return Items.';
    end if;

    select * into stock_row
    from public.cakes_current_stock
    where product_key = lot_row.product_key;

    if not found then
        raise exception 'The product for this stock lot no longer exists.';
    end if;

    insert into public.cakes_return_item_lots
        (product_key, name, image_url, quantity, price, stock_added_at)
    values
        (lot_row.product_key, stock_row.name, coalesce(stock_row.image_url, ''),
         lot_row.quantity, coalesce(stock_row.price, 0), lot_row.received_at);

    perform set_config('app.stock_reason', 'returned', true);
    perform public.remove_cakes_current_stock_lot(p_lot_id);
end;
$$;

revoke all on function public.move_cakes_stock_lot_to_returns(uuid) from public, anon;
grant execute on function public.move_cakes_stock_lot_to_returns(uuid) to authenticated;

notify pgrst, 'reload schema';
