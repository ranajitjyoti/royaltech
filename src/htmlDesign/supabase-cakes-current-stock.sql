create table if not exists public.cakes_current_stock (
    product_key text primary key,
    name text not null check (char_length(trim(name)) between 1 and 120),
    price numeric(12, 2) check (price is null or price >= 0),
    quantity numeric(12, 3) not null check (quantity > 0),
    image_url text not null default '',
    updated_at timestamptz not null default now()
);

alter table public.cakes_current_stock
    add column if not exists image_url text not null default '';

alter table public.cakes_current_stock enable row level security;

revoke insert, update, delete on public.cakes_current_stock from anon, authenticated;
grant select on public.cakes_current_stock to anon, authenticated;
grant insert, update, delete on public.cakes_current_stock to authenticated;

drop policy if exists "Current cakes stock is public to read" on public.cakes_current_stock;
create policy "Current cakes stock is public to read"
    on public.cakes_current_stock
    for select
    to anon, authenticated
    using (true);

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

create or replace function public.add_cakes_current_stock(p_items jsonb)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    stock_item jsonb;
    item_quantity numeric;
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
        then
            raise exception 'A stock item has invalid name, price, image, or quantity.';
        end if;

        item_quantity := (stock_item ->> 'quantity')::numeric;
        if item_quantity <= 0 then
            raise exception 'Stock quantities must be greater than zero.';
        end if;

        insert into public.cakes_current_stock (product_key, name, price, image_url, quantity)
        values (
            stock_item ->> 'productKey',
            trim(stock_item ->> 'name'),
            case
                when jsonb_typeof(stock_item -> 'price') = 'null' then null
                else (stock_item ->> 'price')::numeric
            end,
            coalesce(stock_item ->> 'imageUrl', ''),
            item_quantity
        )
        on conflict (product_key) do update
        set name = excluded.name,
            price = excluded.price,
            image_url = excluded.image_url,
            quantity = public.cakes_current_stock.quantity + excluded.quantity,
            updated_at = now();
    end loop;
end;
$$;

revoke all on function public.add_cakes_current_stock(jsonb) from public, anon;
grant execute on function public.add_cakes_current_stock(jsonb) to authenticated;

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

notify pgrst, 'reload schema';
