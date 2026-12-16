-- Run this in the Supabase SQL Editor after supabase-cakes-current-stock.sql.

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

create or replace function public.move_cakes_stock_lot_to_missing(p_lot_id uuid, p_quantity numeric)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    stock_key text;
    stock_row public.cakes_current_stock%rowtype;
    lot_quantity numeric;
    total_lot_quantity numeric;
begin
    if p_lot_id is null or p_quantity is null
        or p_quantity::text in ('NaN', 'Infinity', '-Infinity')
        or p_quantity <= 0 or p_quantity > 999999999.999
        or p_quantity <> round(p_quantity, 3)
    then
        raise exception 'Choose a valid quantity greater than zero, with at most three decimal places.';
    end if;

    select product_key into stock_key
    from public.cakes_current_stock_lots
    where lot_id = p_lot_id;
    if not found then
        raise exception 'This stock lot no longer exists. Refresh and try again.';
    end if;

    select * into stock_row
    from public.cakes_current_stock
    where product_key = stock_key
    for update;
    if not found then
        raise exception 'The product for this stock lot no longer exists.';
    end if;

    select quantity into lot_quantity
    from public.cakes_current_stock_lots
    where lot_id = p_lot_id and product_key = stock_key
    for update;
    if not found then
        raise exception 'This stock lot no longer exists. Refresh and try again.';
    end if;
    if p_quantity > lot_quantity then
        raise exception 'The selected quantity exceeds this lot. Refresh and try again.';
    end if;

    select coalesce(sum(quantity), 0) into total_lot_quantity
    from public.cakes_current_stock_lots
    where product_key = stock_key;
    if total_lot_quantity <> stock_row.quantity then
        raise exception 'Stock age history does not match the current quantity. Refresh and try again.';
    end if;

    insert into public.cakes_missing_item_lots
        (product_key, name, image_url, quantity, price, lot_type)
    values
        (stock_key, stock_row.name, coalesce(stock_row.image_url, ''),
         p_quantity, coalesce(stock_row.price, 0), 'missing');

    if p_quantity = lot_quantity then
        delete from public.cakes_current_stock_lots where lot_id = p_lot_id;
    else
        update public.cakes_current_stock_lots
        set quantity = lot_quantity - p_quantity
        where lot_id = p_lot_id;
    end if;

    perform set_config('app.stock_reason', 'removed', true);
    update public.cakes_current_stock
    set quantity = stock_row.quantity - p_quantity
    where product_key = stock_key;
end;
$$;

revoke all on function public.move_cakes_stock_lot_to_missing(uuid, numeric) from public, anon;
grant execute on function public.move_cakes_stock_lot_to_missing(uuid, numeric) to authenticated;

-- Run after supabase-materials-stock.sql so food and materials remain separate.
create or replace function public.bulk_update_food_stock(p_items jsonb, p_action text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    item jsonb;
    stock_row public.cakes_current_stock%rowtype;
    lot record;
    lot_total numeric;
begin
    if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com') then
        raise exception 'Only an authorized admin can update food stock.';
    end if;
    if p_action is null or p_action not in ('remove', 'missing')
       or p_items is null or jsonb_typeof(p_items) <> 'array' then
        raise exception 'Choose a valid stock action and items.';
    end if;
    if jsonb_array_length(p_items) = 0 or exists (
        select 1 from jsonb_array_elements(p_items) as input(value)
        group by value ->> 'productKey' having count(*) > 1
    ) then
        raise exception 'Select at least one item without duplicate stock keys.';
    end if;

    for item in
        select value from jsonb_array_elements(p_items) as input(value)
        order by value ->> 'productKey'
    loop
        if jsonb_typeof(item) is distinct from 'object'
           or jsonb_typeof(item -> 'productKey') is distinct from 'string'
           or nullif(trim(item ->> 'productKey'), '') is null
           or jsonb_typeof(item -> 'quantity') is distinct from 'number' then
            raise exception 'Invalid stock selection. Refresh and try again.';
        end if;
        select * into stock_row from public.cakes_current_stock
        where product_key = item ->> 'productKey' for update;
        if not found or stock_row.quantity <= 0 or stock_row.quantity <> (item ->> 'quantity')::numeric then
            raise exception 'Stock has changed. Refresh and select the items again.';
        end if;
        if (stock_row.category = '🎁 Non-Food Items and Packaging' and stock_row.product_key <> 'order-cakes:ketchup:0')
           or exists (select 1 from public.get_public_materials_stock() as material
                      where material.product_key = stock_row.product_key) then
            raise exception 'Materials cannot be updated from Current Food Stock.';
        end if;
        select coalesce(sum(quantity), 0) into lot_total
        from public.cakes_current_stock_lots where product_key = stock_row.product_key;
        if lot_total <> stock_row.quantity then
            raise exception 'Stock age history does not match the current quantity. Refresh and try again.';
        end if;
        perform set_config('app.stock_reason', 'removed', true);
        for lot in
            select lot_id, quantity from public.cakes_current_stock_lots
            where product_key = stock_row.product_key order by received_at, lot_id
        loop
            if p_action = 'missing' then
                perform public.move_cakes_stock_lot_to_missing(lot.lot_id, lot.quantity);
            else
                perform public.remove_cakes_current_stock_lot(lot.lot_id);
            end if;
        end loop;
    end loop;
end;
$$;

revoke all on function public.bulk_update_food_stock(jsonb, text) from public, anon, authenticated;
grant execute on function public.bulk_update_food_stock(jsonb, text) to authenticated;

notify pgrst, 'reload schema';
