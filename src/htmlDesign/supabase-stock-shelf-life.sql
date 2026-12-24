-- Run after supabase-catalog.sql, supabase-cakes-current-stock.sql,
-- supabase-cakes-return-items.sql, and supabase-materials-stock.sql.
-- Reapply this script if the current-stock or returns scripts are run again.
begin;

-- Product keys are stored exactly as used by current stock, without a foreign
-- key so configuration can precede stock and survive stock removal.
create table if not exists public.cakes_stock_shelf_lives (
    product_key text primary key,
    shelf_life_days integer not null default 3 check (shelf_life_days between 1 and 36500)
);

alter table public.cakes_stock_shelf_lives enable row level security;

revoke all on public.cakes_stock_shelf_lives from public, anon, authenticated;
grant select, insert, update, delete on public.cakes_stock_shelf_lives to authenticated;

drop policy if exists "Admins can read stock shelf lives" on public.cakes_stock_shelf_lives;
create policy "Admins can read stock shelf lives"
    on public.cakes_stock_shelf_lives for select to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can insert stock shelf lives" on public.cakes_stock_shelf_lives;
create policy "Admins can insert stock shelf lives"
    on public.cakes_stock_shelf_lives for insert to authenticated
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can update stock shelf lives" on public.cakes_stock_shelf_lives;
create policy "Admins can update stock shelf lives"
    on public.cakes_stock_shelf_lives for update to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can delete stock shelf lives" on public.cakes_stock_shelf_lives;
create policy "Admins can delete stock shelf lives"
    on public.cakes_stock_shelf_lives for delete to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

-- New stock lots start aging when stock is entered.
create or replace function public.add_cakes_current_stock(p_items jsonb)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    stock_item jsonb;
    item_quantity numeric;
    current_quantity numeric;
    lot_quantity numeric;
    stock_category text;
    stock_received_at timestamptz := now();
begin
    if p_items is null or jsonb_typeof(p_items) <> 'array' then
        raise exception 'Stock items must be provided as an array.';
    end if;

    if jsonb_array_length(p_items) = 0 then
        raise exception 'Provide at least one stock item.';
    end if;

    for stock_item in
        select value from jsonb_array_elements(p_items) as input_items(value)
    loop
        if jsonb_typeof(stock_item) <> 'object'
            or jsonb_typeof(stock_item -> 'productKey') <> 'string'
            or nullif(trim(stock_item ->> 'productKey'), '') is null
            or jsonb_typeof(stock_item -> 'name') <> 'string'
            or char_length(trim(stock_item ->> 'name')) not between 1 and 120
            or jsonb_typeof(stock_item -> 'quantity') <> 'number'
            or (stock_item -> 'price' is not null and jsonb_typeof(stock_item -> 'price') not in ('number', 'null'))
            or (stock_item -> 'imageUrl' is not null and jsonb_typeof(stock_item -> 'imageUrl') not in ('string', 'null'))
            or (stock_item ? 'category' and (
                jsonb_typeof(stock_item -> 'category') <> 'string'
                or char_length(trim(stock_item ->> 'category')) > 120
            ))
        then
            raise exception 'A stock item has invalid name, price, image, category, or quantity.';
        end if;

        item_quantity := (stock_item ->> 'quantity')::numeric;
        if item_quantity <= 0 then
            raise exception 'Stock quantities must be greater than zero.';
        end if;
        stock_category := nullif(trim(stock_item ->> 'category'), '');

        insert into public.cakes_current_stock (product_key, name, price, image_url, category, quantity)
        values (
            stock_item ->> 'productKey',
            trim(stock_item ->> 'name'),
            case
                when jsonb_typeof(stock_item -> 'price') = 'null' then null
                else (stock_item ->> 'price')::numeric
            end,
            coalesce(stock_item ->> 'imageUrl', ''),
            coalesce(stock_category, 'Other'),
            item_quantity
        )
        on conflict (product_key) do update
        set name = excluded.name,
            price = excluded.price,
            image_url = excluded.image_url,
            category = coalesce(stock_category, public.cakes_current_stock.category),
            quantity = public.cakes_current_stock.quantity + excluded.quantity,
            updated_at = now();

        select quantity
        into current_quantity
        from public.cakes_current_stock
        where product_key = stock_item ->> 'productKey';

        select coalesce(sum(quantity), 0)
        into lot_quantity
        from public.cakes_current_stock_lots
        where product_key = stock_item ->> 'productKey';

        if current_quantity - item_quantity <> lot_quantity then
            raise exception 'Stock age history does not match the current quantity. Refresh and retry.';
        end if;

        insert into public.cakes_current_stock_lots (product_key, quantity, received_at)
        values (stock_item ->> 'productKey', item_quantity, stock_received_at);
    end loop;
end;
$$;

create or replace function public.set_cakes_current_stock(p_items jsonb)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    stock_item jsonb;
    stock_key text;
    stock_name text;
    stock_price numeric;
    stock_image text;
    stock_category text;
    target_quantity numeric;
    current_quantity numeric;
    lot_quantity numeric;
    quantity_to_remove numeric;
    stock_received_at timestamptz := now();
    lot record;
begin
    if p_items is null or jsonb_typeof(p_items) <> 'array' then
        raise exception 'Stock items must be provided as an array.';
    end if;

    if jsonb_array_length(p_items) = 0 then
        raise exception 'Provide at least one stock item.';
    end if;

    for stock_item in
        select value from jsonb_array_elements(p_items) as input_items(value)
    loop
        if jsonb_typeof(stock_item) <> 'object'
            or jsonb_typeof(stock_item -> 'productKey') <> 'string'
            or nullif(trim(stock_item ->> 'productKey'), '') is null
            or jsonb_typeof(stock_item -> 'name') <> 'string'
            or char_length(trim(stock_item ->> 'name')) not between 1 and 120
            or jsonb_typeof(stock_item -> 'quantity') <> 'number'
            or (stock_item -> 'price' is not null and jsonb_typeof(stock_item -> 'price') not in ('number', 'null'))
            or (stock_item -> 'imageUrl' is not null and jsonb_typeof(stock_item -> 'imageUrl') not in ('string', 'null'))
            or (stock_item ? 'category' and (
                jsonb_typeof(stock_item -> 'category') <> 'string'
                or char_length(trim(stock_item ->> 'category')) > 120
            ))
        then
            raise exception 'A stock item has invalid name, price, image, category, or quantity.';
        end if;

        stock_key := stock_item ->> 'productKey';
        stock_name := trim(stock_item ->> 'name');
        stock_price := case
            when jsonb_typeof(stock_item -> 'price') = 'null' then null
            else (stock_item ->> 'price')::numeric
        end;
        stock_image := coalesce(stock_item ->> 'imageUrl', '');
        stock_category := nullif(trim(stock_item ->> 'category'), '');
        target_quantity := (stock_item ->> 'quantity')::numeric;
        if target_quantity < 0 then
            raise exception 'Stock quantities cannot be negative.';
        end if;

        insert into public.cakes_current_stock (product_key, name, price, image_url, category, quantity)
        values (stock_key, stock_name, stock_price, stock_image, coalesce(stock_category, 'Other'), 0)
        on conflict (product_key) do nothing;

        select quantity
        into current_quantity
        from public.cakes_current_stock
        where product_key = stock_key
        for update;

        select coalesce(sum(quantity), 0)
        into lot_quantity
        from public.cakes_current_stock_lots
        where product_key = stock_key;

        if lot_quantity <> current_quantity then
            raise exception 'Stock age history does not match the current quantity. Refresh and retry.';
        end if;

        if target_quantity > current_quantity then
            insert into public.cakes_current_stock_lots (product_key, quantity, received_at)
            values (stock_key, target_quantity - current_quantity, stock_received_at);
        elsif target_quantity < current_quantity then
            quantity_to_remove := current_quantity - target_quantity;
            for lot in
                select lot_id, quantity
                from public.cakes_current_stock_lots
                where product_key = stock_key
                order by received_at, lot_id
                for update
            loop
                if lot.quantity <= quantity_to_remove then
                    delete from public.cakes_current_stock_lots
                    where lot_id = lot.lot_id;
                    quantity_to_remove := quantity_to_remove - lot.quantity;
                else
                    update public.cakes_current_stock_lots
                    set quantity = quantity - quantity_to_remove
                    where lot_id = lot.lot_id;
                    quantity_to_remove := 0;
                    exit;
                end if;
            end loop;

            if quantity_to_remove > 0 then
                raise exception 'Stock age history does not match the current quantity. Refresh and retry.';
            end if;
        end if;

        update public.cakes_current_stock
        set name = stock_name,
            price = stock_price,
            image_url = stock_image,
            category = coalesce(stock_category, category),
            quantity = target_quantity
        where product_key = stock_key;
    end loop;
end;
$$;

-- A lot expires at the inclusive boundary; an unset shelf life is three days.
create or replace function public.get_public_cakes_available_stock()
returns table(product_key text, name text)
language sql
stable
security definer
set search_path = ''
as $$
    select stock.product_key, stock.name
    from public.cakes_current_stock as stock
    left join public.cakes_stock_shelf_lives as shelf
        on shelf.product_key = stock.product_key
    where stock.quantity > 0
      and exists (
          select 1
          from public.cakes_current_stock_lots as lot
          where lot.product_key = stock.product_key
            and lot.quantity > 0
            and lot.received_at + coalesce(shelf.shelf_life_days, 3) * interval '24 hours' > now()
      );
$$;

revoke all on function public.get_public_cakes_available_stock() from public, anon, authenticated;
grant execute on function public.get_public_cakes_available_stock() to anon, authenticated;

create or replace function public.move_cakes_stock_lot_to_returns(p_lot_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    lot_row public.cakes_current_stock_lots%rowtype;
    stock_row public.cakes_current_stock%rowtype;
    shelf_days integer;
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

    select coalesce(
        (select shelf.shelf_life_days
         from public.cakes_stock_shelf_lives as shelf
         where shelf.product_key = lot_row.product_key), 3)
    into shelf_days;

    if lot_row.received_at + shelf_days * interval '24 hours' > now() then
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

revoke all on function public.move_cakes_stock_lot_to_returns(uuid) from public, anon, authenticated;
grant execute on function public.move_cakes_stock_lot_to_returns(uuid) to authenticated;

create or replace function public.get_public_fresh_materials_stock()
returns table(product_key text, quantity numeric, expired_quantity numeric)
language sql
stable
security definer
set search_path = ''
as $$
    select material.product_key,
           coalesce(sum(lot.quantity) filter (
               where lot.received_at + coalesce(shelf.shelf_life_days, 3) * interval '24 hours' > now()
           ), 0) as quantity,
           coalesce(sum(lot.quantity) filter (
               where lot.received_at + coalesce(shelf.shelf_life_days, 3) * interval '24 hours' <= now()
           ), 0) as expired_quantity
    from public.get_public_materials_stock() as material
    left join public.cakes_stock_shelf_lives as shelf
        on shelf.product_key = material.product_key
    left join public.cakes_current_stock_lots as lot
        on lot.product_key = material.product_key and lot.quantity > 0
    group by material.product_key;
$$;

revoke all on function public.get_public_fresh_materials_stock() from public, anon, authenticated;
grant execute on function public.get_public_fresh_materials_stock() to anon, authenticated;

notify pgrst, 'reload schema';
commit;
