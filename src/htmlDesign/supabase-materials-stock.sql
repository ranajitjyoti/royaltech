-- Run after supabase-catalog.sql and supabase-cakes-current-stock.sql.
-- Public readers receive only materials stock keys and quantities, not the stock table.
create or replace function public.get_public_materials_stock()
returns table(product_key text, quantity numeric)
language sql
stable
security definer
set search_path = ''
as $$
    select stock.product_key, stock.quantity
    from public.cakes_current_stock as stock
    where stock.product_key <> 'order-cakes:ketchup:0'
      and (stock.category = '🎁 Non-Food Items and Packaging'
       or (stock.category = 'Other' and (exists (
           select 1
           from public.catalog_overrides as catalog
           where catalog.product_key like 'new:order-cakes:%'
             and catalog.category = '🎁 Non-Food Items and Packaging'
             and stock.product_key = 'order-cakes:' || split_part(catalog.product_key, ':', 3)
       )
       -- Legacy rows may have category "Other". Keep these keys in sync with
       -- the static non-food cards in order-cakes.html.
       or stock.product_key = any (array[
           'order-cakes:cake%20writing%20cone:0',
           'order-cakes:napkin:0',
           'order-cakes:brown%20kham%20small:0',
           'order-cakes:brown%20kham%20medium:0',
           'order-cakes:brown%20kham%20big:0',
           'order-cakes:crown:0',
           'order-cakes:balloon:0',
           'order-cakes:big%20sparkle:0',
           'order-cakes:sparkle%20small:0',
           'order-cakes:snow%20spray:0',
           'order-cakes:candle:0',
           'order-cakes:paper%20tray:0',
           'order-cakes:small%20box:0',
           'order-cakes:medium%20box:0',
           'order-cakes:8%C3%978%20cake%20box:0',
           'order-cakes:18%C3%9720%20carry:0',
           'order-cakes:14%C3%9714%20carry:0',
           'order-cakes:24%C3%9721%20carry:0',
           'order-cakes:spoon:0',
           'order-cakes:knife:0',
           'order-cakes:anniversary%20tag:0',
           'order-cakes:happy%20birthday%20tag:0',
           'order-cakes:27%C3%9724%20carry:0',
           'order-cakes:18%C3%9721%20carry:0',
           'order-cakes:12%C3%9712%20cake%20box:0',
           'order-cakes:6%C3%976%C3%974%20box:0',
           'order-cakes:10%C3%9710%20cake%20box:0',
           'order-cakes:birthday%20candle:0',
           'order-cakes:numbering%20candle:0',
           'order-cakes:small%20envelope:0',
           'order-cakes:sparkle%20medium:0',
           'order-cakes:party%20poppers%20(big):0',
           'order-cakes:party%20poppers%20(medium):0',
           'order-cakes:party%20poppers%20(small):0',
           'order-cakes:birthday%20tag:0',
           'order-cakes:birthday%20cap:0',
           'order-cakes:4.5%C3%974.5%C3%973%20box:0',
           'order-cakes:14%C3%9713%20carry:0',
           'order-cakes:7%C3%975%C3%973%20box:0'
       ]::text[]))));
$$;

revoke all on function public.get_public_materials_stock() from public, anon, authenticated;
grant execute on function public.get_public_materials_stock() to anon, authenticated;

-- Lock and classify each selected row before delegating to the existing stock
-- functions, which maintain stock lots and FIFO reductions.
create or replace function public.save_materials_stock(p_items jsonb, p_operation text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
    item jsonb;
    stock_row public.cakes_current_stock%rowtype;
    item_quantity numeric;
    safe_items jsonb := '[]'::jsonb;
begin
    if p_operation not in ('add', 'set') or p_operation is null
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
        if jsonb_typeof(item) <> 'object'
           or jsonb_typeof(item -> 'productKey') is distinct from 'string'
           or nullif(trim(item ->> 'productKey'), '') is null
           or jsonb_typeof(item -> 'name') is distinct from 'string'
           or char_length(trim(item ->> 'name')) not between 1 and 120
           or jsonb_typeof(item -> 'quantity') is distinct from 'number'
           or jsonb_typeof(item -> 'imageUrl') is distinct from 'string'
           or coalesce(jsonb_typeof(item -> 'price'), '') not in ('number', 'null')
           or item ->> 'category' is distinct from '🎁 Non-Food Items and Packaging'
           or item ->> 'productKey' = 'order-cakes:ketchup:0'
        then
            raise exception 'A materials stock item is invalid.';
        end if;
        item_quantity := (item ->> 'quantity')::numeric;
        if item_quantity < 0 or item_quantity > 999999999.999
           or item_quantity <> round(item_quantity, 3)
           or (p_operation = 'add' and item_quantity = 0) then
            raise exception 'Enter a valid quantity with up to three decimal places.';
        end if;

        insert into public.cakes_current_stock (product_key, name, price, image_url, category, quantity)
        values (item ->> 'productKey', trim(item ->> 'name'),
                (item ->> 'price')::numeric, item ->> 'imageUrl',
                '🎁 Non-Food Items and Packaging', 0)
        on conflict (product_key) do nothing;

        select * into stock_row
        from public.cakes_current_stock
        where product_key = item ->> 'productKey'
        for update;
        if stock_row.category <> '🎁 Non-Food Items and Packaging'
           and not (stock_row.category = 'Other' and exists (
               select 1 from public.get_public_materials_stock() as material
               where material.product_key = item ->> 'productKey'
           )) then
            raise exception 'Stock key % belongs to another category; no stock was changed.', item ->> 'productKey';
        end if;
        if p_operation = 'set' then
            item := item || jsonb_build_object('name', stock_row.name, 'price', stock_row.price,
                                                'imageUrl', stock_row.image_url);
        end if;
        safe_items := safe_items || jsonb_build_array(item);
    end loop;

    if p_operation = 'add' then
        perform public.add_cakes_current_stock(safe_items);
    else
        perform public.set_cakes_current_stock(safe_items);
    end if;
end;
$$;

revoke all on function public.save_materials_stock(jsonb, text) from public, anon, authenticated;
grant execute on function public.save_materials_stock(jsonb, text) to authenticated;

-- Current Stock is food-only; never delete material rows or their lots.
create or replace function public.clear_food_current_stock()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
    if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com') then
        raise exception 'Only an authorized admin can clear food stock.';
    end if;
    delete from public.cakes_current_stock as stock
    where (stock.category <> '🎁 Non-Food Items and Packaging'
           or stock.product_key = 'order-cakes:ketchup:0')
      and not exists (
          select 1 from public.get_public_materials_stock() as material
          where material.product_key = stock.product_key
      );
end;
$$;

revoke all on function public.clear_food_current_stock() from public, anon, authenticated;
grant execute on function public.clear_food_current_stock() to authenticated;
notify pgrst, 'reload schema';
