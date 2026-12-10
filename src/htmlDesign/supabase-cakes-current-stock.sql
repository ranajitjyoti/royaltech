create table if not exists public.cakes_current_stock (
    product_key text primary key,
    name text not null check (char_length(trim(name)) between 1 and 120),
    category text not null default 'Other',
    price numeric(12, 2) check (price is null or price >= 0),
    quantity numeric(12, 3) not null check (quantity > 0),
    image_url text not null default '',
    updated_at timestamptz not null default now()
);

alter table public.cakes_current_stock
    add column if not exists image_url text not null default '';

alter table public.cakes_current_stock
    add column if not exists category text not null default 'Other';

do $$
begin
    if to_regclass('public.catalog_overrides') is not null
        and exists (
            select 1
            from information_schema.columns
            where table_schema = 'public'
              and table_name = 'catalog_overrides'
              and column_name = 'category'
        )
    then
        execute $sql$
            update public.cakes_current_stock as stock
            set category = coalesce(nullif(trim(overrides.category), ''), 'Other')
            from public.catalog_overrides as overrides
            where overrides.product_key = stock.product_key
              and stock.category = 'Other'
        $sql$;
    end if;
end;
$$;

update public.cakes_current_stock
set category = case
    when lower(name) ~ '(box|bag|packaging|spoon|knife|tag|candle|spray|cone|carry)' then 'Other'
    when lower(name) ~ '(pastry|croissant|danish|eclair|donut|doughnut|tart)' then 'Pastries'
    when lower(name) ~ '(snack|roll|chop|puff|bread|momo|cutlet|kebab|samosa|sandwich|burger)' then 'Snacks'
    when lower(name) ~ '(cake|muffin|brownie|mousse|sweet|dessert)' then 'Cakes'
    else 'Other'
end
where category = 'Other';

alter table public.cakes_current_stock
    drop constraint if exists cakes_current_stock_quantity_check;

alter table public.cakes_current_stock
    drop constraint if exists cakes_current_stock_quantity_nonnegative;

alter table public.cakes_current_stock
    add constraint cakes_current_stock_quantity_nonnegative check (quantity >= 0);

alter table public.cakes_current_stock enable row level security;

revoke insert, update, delete on public.cakes_current_stock from anon, authenticated;
revoke select on public.cakes_current_stock from public, anon;
grant select on public.cakes_current_stock to authenticated;
grant insert, update, delete on public.cakes_current_stock to authenticated;

drop policy if exists "Current cakes stock is public to read" on public.cakes_current_stock;
drop policy if exists "Admins can read current cakes stock" on public.cakes_current_stock;
create policy "Admins can read current cakes stock"
    on public.cakes_current_stock
    for select
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Anyone can publish current cakes stock" on public.cakes_current_stock;
drop policy if exists "Anyone can update current cakes stock" on public.cakes_current_stock;
drop policy if exists "Admins can publish current cakes stock" on public.cakes_current_stock;
create policy "Admins can publish current cakes stock"
    on public.cakes_current_stock
    for insert
    to authenticated
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can update current cakes stock" on public.cakes_current_stock;
create policy "Admins can update current cakes stock"
    on public.cakes_current_stock
    for update
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can clear current cakes stock" on public.cakes_current_stock;
create policy "Admins can clear current cakes stock"
    on public.cakes_current_stock
    for delete
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

create table if not exists public.cakes_current_stock_lots (
    lot_id uuid primary key default gen_random_uuid(),
    product_key text not null references public.cakes_current_stock(product_key) on delete cascade,
    quantity numeric(12, 3) not null check (quantity > 0),
    received_at timestamptz not null default now()
);

alter table public.cakes_current_stock_lots enable row level security;

revoke insert, update, delete on public.cakes_current_stock_lots from anon, authenticated;
revoke select on public.cakes_current_stock_lots from public, anon;
grant select on public.cakes_current_stock_lots to authenticated;
grant insert, update, delete on public.cakes_current_stock_lots to authenticated;

drop policy if exists "Current cakes stock lots are public to read" on public.cakes_current_stock_lots;
drop policy if exists "Admins can read current cakes stock lots" on public.cakes_current_stock_lots;
create policy "Admins can read current cakes stock lots"
    on public.cakes_current_stock_lots
    for select
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can add current cakes stock lots" on public.cakes_current_stock_lots;
create policy "Admins can add current cakes stock lots"
    on public.cakes_current_stock_lots
    for insert
    to authenticated
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can update current cakes stock lots" on public.cakes_current_stock_lots;
create policy "Admins can update current cakes stock lots"
    on public.cakes_current_stock_lots
    for update
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can remove current cakes stock lots" on public.cakes_current_stock_lots;
create policy "Admins can remove current cakes stock lots"
    on public.cakes_current_stock_lots
    for delete
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

insert into public.cakes_current_stock_lots (product_key, quantity, received_at)
select stock.product_key, stock.quantity, now()
from public.cakes_current_stock as stock
where stock.quantity > 0
  and not exists (
      select 1
      from public.cakes_current_stock_lots as lot
      where lot.product_key = stock.product_key
  );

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
    stock_received_at timestamptz := (
        ((now() at time zone 'Asia/Kolkata')::date + time '06:00')
        at time zone 'Asia/Kolkata'
    );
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

revoke all on function public.add_cakes_current_stock(jsonb) from public, anon;
grant execute on function public.add_cakes_current_stock(jsonb) to authenticated;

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
    stock_received_at timestamptz := (
        ((now() at time zone 'Asia/Kolkata')::date + time '06:00')
        at time zone 'Asia/Kolkata'
    );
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

revoke all on function public.set_cakes_current_stock(jsonb) from public, anon;
grant execute on function public.set_cakes_current_stock(jsonb) to authenticated;

create or replace function public.add_cakes_current_stock_lot(
    p_product_key text,
    p_quantity numeric,
    p_received_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    current_quantity numeric;
    total_lot_quantity numeric;
begin
    if p_product_key is null or nullif(trim(p_product_key), '') is null
        or p_quantity is null
        or p_received_at is null
    then
        raise exception 'Select a product, quantity, and receiving date.';
    end if;

    if p_quantity <= 0
        or p_quantity > 999999999.999
        or p_quantity <> round(p_quantity, 3)
    then
        raise exception 'The lot quantity must be greater than zero and have no more than 3 decimal places.';
    end if;

    if p_received_at > now()
        or (p_received_at at time zone 'Asia/Kolkata')::date
            < (now() at time zone 'Asia/Kolkata')::date - 3
    then
        raise exception 'The receiving date must be today or within the previous 3 days, and cannot be in the future.';
    end if;

    select quantity
    into current_quantity
    from public.cakes_current_stock
    where product_key = p_product_key
    for update;

    if not found then
        raise exception 'The selected stock product no longer exists. Refresh and try again.';
    end if;

    select coalesce(sum(quantity), 0)
    into total_lot_quantity
    from public.cakes_current_stock_lots
    where product_key = p_product_key;

    if total_lot_quantity <> current_quantity then
        raise exception 'Stock age history does not match the current quantity. Refresh and retry.';
    end if;

    if current_quantity + p_quantity > 999999999.999 then
        raise exception 'The resulting stock quantity is too large.';
    end if;

    update public.cakes_current_stock
    set quantity = current_quantity + p_quantity
    where product_key = p_product_key;

    insert into public.cakes_current_stock_lots (product_key, quantity, received_at)
    values (p_product_key, p_quantity, p_received_at);
end;
$$;

revoke all on function public.add_cakes_current_stock_lot(text, numeric, timestamptz) from public, anon;
grant execute on function public.add_cakes_current_stock_lot(text, numeric, timestamptz) to authenticated;

create or replace function public.mark_cakes_current_stock_as_new(p_product_key text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    current_quantity numeric;
    total_lot_quantity numeric;
    new_received_at timestamptz;
begin
    if p_product_key is null or nullif(trim(p_product_key), '') is null then
        raise exception 'Select a stock product to mark as new.';
    end if;

    select quantity
    into current_quantity
    from public.cakes_current_stock
    where product_key = p_product_key
    for update;

    if not found then
        raise exception 'The selected stock product no longer exists. Refresh and try again.';
    end if;

    if current_quantity <= 0 then
        raise exception 'There is no available stock to mark as new.';
    end if;

    select coalesce(sum(quantity), 0)
    into total_lot_quantity
    from public.cakes_current_stock_lots
    where product_key = p_product_key;

    if total_lot_quantity <> current_quantity then
        raise exception 'Stock age history does not match the current quantity. Refresh and retry.';
    end if;

    new_received_at := (
        (now() at time zone 'Asia/Kolkata')::date + time '06:00'
    ) at time zone 'Asia/Kolkata';

    delete from public.cakes_current_stock_lots
    where product_key = p_product_key;

    insert into public.cakes_current_stock_lots (product_key, quantity, received_at)
    values (p_product_key, current_quantity, new_received_at);

    update public.cakes_current_stock
    set quantity = current_quantity
    where product_key = p_product_key;
end;
$$;

revoke all on function public.mark_cakes_current_stock_as_new(text) from public, anon;
grant execute on function public.mark_cakes_current_stock_as_new(text) to authenticated;

create or replace function public.update_cakes_current_stock_lot_received_at(
    p_lot_id uuid,
    p_received_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    stock_key text;
    current_quantity numeric;
    lot_quantity numeric;
    total_lot_quantity numeric;
begin
    if p_lot_id is null or p_received_at is null then
        raise exception 'Select a stock lot and a receiving date.';
    end if;

    if p_received_at > now()
        or (p_received_at at time zone 'Asia/Kolkata')::date
            < (now() at time zone 'Asia/Kolkata')::date - 3
    then
        raise exception 'The receiving date must be today or within the previous 3 days, and cannot be in the future.';
    end if;

    select product_key
    into stock_key
    from public.cakes_current_stock_lots
    where lot_id = p_lot_id;

    if not found then
        raise exception 'This stock lot no longer exists. Refresh and try again.';
    end if;

    select quantity
    into current_quantity
    from public.cakes_current_stock
    where product_key = stock_key
    for update;

    if not found then
        raise exception 'The product for this stock lot no longer exists.';
    end if;

    select quantity
    into lot_quantity
    from public.cakes_current_stock_lots
    where lot_id = p_lot_id
      and product_key = stock_key
    for update;

    if not found then
        raise exception 'This stock lot was already removed. Refresh and try again.';
    end if;

    select coalesce(sum(quantity), 0)
    into total_lot_quantity
    from public.cakes_current_stock_lots
    where product_key = stock_key;

    if total_lot_quantity <> current_quantity then
        raise exception 'Stock age history does not match the current quantity. Refresh and retry.';
    end if;

    update public.cakes_current_stock_lots
    set received_at = p_received_at
    where lot_id = p_lot_id
      and product_key = stock_key;
end;
$$;

revoke all on function public.update_cakes_current_stock_lot_received_at(uuid, timestamptz) from public, anon;
grant execute on function public.update_cakes_current_stock_lot_received_at(uuid, timestamptz) to authenticated;

create or replace function public.remove_cakes_current_stock_lot(p_lot_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    stock_key text;
    current_quantity numeric;
    lot_quantity numeric;
    total_lot_quantity numeric;
begin
    if p_lot_id is null then
        raise exception 'Select a stock lot to remove.';
    end if;

    select product_key
    into stock_key
    from public.cakes_current_stock_lots
    where lot_id = p_lot_id;

    if not found then
        raise exception 'This stock lot no longer exists. Refresh and try again.';
    end if;

    select quantity
    into current_quantity
    from public.cakes_current_stock
    where product_key = stock_key
    for update;

    if not found then
        raise exception 'The product for this stock lot no longer exists.';
    end if;

      select quantity
      into lot_quantity
    from public.cakes_current_stock_lots
    where lot_id = p_lot_id
      and product_key = stock_key
    for update;

    if not found then
        raise exception 'This stock lot was already removed. Refresh and try again.';
    end if;

    select coalesce(sum(quantity), 0)
    into total_lot_quantity
    from public.cakes_current_stock_lots
    where product_key = stock_key;

    if total_lot_quantity <> current_quantity then
        raise exception 'Stock age history does not match the current quantity. Refresh and try again.';
    end if;

    delete from public.cakes_current_stock_lots
    where lot_id = p_lot_id;

    -- Tag the movement as a manual removal (not a sale) unless a caller already set a reason, e.g. 'returned'.
    perform set_config(
        'app.stock_reason',
        coalesce(nullif(current_setting('app.stock_reason', true), ''), 'removed'),
        true
    );

    update public.cakes_current_stock
    set quantity = current_quantity - lot_quantity
    where product_key = stock_key;
end;
$$;

revoke all on function public.remove_cakes_current_stock_lot(uuid) from public, anon;
grant execute on function public.remove_cakes_current_stock_lot(uuid) to authenticated;

drop function if exists public.remove_expired_cakes_current_stock_lot(uuid);

create or replace function public.touch_cakes_current_stock_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists cakes_current_stock_updated_at on public.cakes_current_stock;
create trigger cakes_current_stock_updated_at
    before update on public.cakes_current_stock
    for each row
    execute function public.touch_cakes_current_stock_updated_at();

-- Keep this in sync with Current Stock's 24-hour day.
-- A product stays visible when it has at least one positive lot under 72 hours old.
create or replace function public.get_public_cakes_available_stock()
returns table(product_key text, name text)
language sql
stable
security definer
set search_path = ''
as $$
    select stock.product_key, stock.name
    from public.cakes_current_stock as stock
    where stock.quantity > 0
      and exists (
          select 1
          from public.cakes_current_stock_lots as lot
          where lot.product_key = stock.product_key
            and lot.quantity > 0
            and lot.received_at > now() - interval '72 hours'
      );
$$;

revoke all on function public.get_public_cakes_available_stock() from public, anon, authenticated;
grant execute on function public.get_public_cakes_available_stock() to anon, authenticated;

notify pgrst, 'reload schema';
