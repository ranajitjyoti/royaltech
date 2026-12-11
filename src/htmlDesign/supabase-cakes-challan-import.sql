-- Run after supabase-cakes-current-stock.sql. Each import is one transaction.
create table if not exists public.cakes_challan_imports (
    document_hash text primary key check (document_hash ~ '^[0-9a-f]{64}$'),
    order_number text unique,
    delivery_date date not null,
    imported_at timestamptz not null default now()
);

alter table public.cakes_challan_imports alter column order_number drop not null;

alter table public.cakes_challan_imports enable row level security;
revoke all on public.cakes_challan_imports from public, anon, authenticated;
grant select, insert on public.cakes_challan_imports to authenticated;

drop policy if exists "Admins can read challan imports" on public.cakes_challan_imports;
create policy "Admins can read challan imports" on public.cakes_challan_imports
    for select to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins can record challan imports" on public.cakes_challan_imports;
create policy "Admins can record challan imports" on public.cakes_challan_imports
    for insert to authenticated
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

create or replace function public.import_cakes_challan(
    p_document_hash text, p_order_number text, p_delivery_date date, p_items jsonb
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    item jsonb;
    amount numeric;
    current_quantity numeric;
    lot_quantity numeric;
    received_at timestamptz;
begin
    if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com') then
        raise exception 'Only an authorized admin can import stock.';
    end if;
    if p_document_hash !~ '^[0-9a-f]{64}$'
        or (p_order_number is not null and p_order_number !~ '^SAL-ORD-[0-9]{4}-[0-9]+$')
        or p_delivery_date is null or p_delivery_date > (now() at time zone 'Asia/Kolkata')::date
        or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then
        raise exception 'Invalid challan identity, date, or stock items.';
    end if;

    insert into public.cakes_challan_imports (document_hash, order_number, delivery_date)
    values (p_document_hash, p_order_number, p_delivery_date);
    received_at := least((p_delivery_date + time '06:00') at time zone 'Asia/Kolkata', now());

    for item in select value from jsonb_array_elements(p_items) loop
        if jsonb_typeof(item) is distinct from 'object'
            or jsonb_typeof(item -> 'productKey') is distinct from 'string'
            or nullif(trim(item ->> 'productKey'), '') is null
            or jsonb_typeof(item -> 'name') is distinct from 'string'
            or char_length(trim(item ->> 'name')) not between 1 and 120
            or jsonb_typeof(item -> 'quantity') is distinct from 'number'
            or coalesce(jsonb_typeof(item -> 'price'), '') not in ('number', 'null')
            or jsonb_typeof(item -> 'imageUrl') is distinct from 'string'
            or jsonb_typeof(item -> 'category') is distinct from 'string'
            or char_length(item ->> 'category') > 120
            or item ->> 'category' ~* '(non.food items and packaging|packaging)' then
            raise exception 'Invalid stock item in challan.';
        end if;
        amount := (item ->> 'quantity')::numeric;
        if amount <= 0 or amount > 100000 or amount <> trunc(amount)
            or (item ->> 'price')::numeric < 0 then
            raise exception 'Invalid stock quantity or price in challan.';
        end if;

        insert into public.cakes_current_stock (product_key, name, price, image_url, category, quantity)
        values (item ->> 'productKey', trim(item ->> 'name'), (item ->> 'price')::numeric,
                item ->> 'imageUrl', item ->> 'category', amount)
        on conflict (product_key) do update
        set name = excluded.name, price = excluded.price, image_url = excluded.image_url,
            category = excluded.category, quantity = public.cakes_current_stock.quantity + excluded.quantity,
            updated_at = now();

        select quantity into current_quantity from public.cakes_current_stock
        where product_key = item ->> 'productKey';
        select coalesce(sum(quantity), 0) into lot_quantity from public.cakes_current_stock_lots
        where product_key = item ->> 'productKey';
        if current_quantity - amount <> lot_quantity then
            raise exception 'Stock age history does not match the current quantity. Refresh and retry.';
        end if;
        insert into public.cakes_current_stock_lots (product_key, quantity, received_at)
        values (item ->> 'productKey', amount, received_at);
    end loop;
exception
    when unique_violation then
        raise exception 'This challan was already imported, or its order number was already used.';
end;
$$;

revoke all on function public.import_cakes_challan(text, text, date, jsonb) from public, anon;
grant execute on function public.import_cakes_challan(text, text, date, jsonb) to authenticated;
notify pgrst, 'reload schema';
