-- Run this in the Supabase SQL Editor AFTER supabase-cakes-current-stock.sql and supabase-cakes-return-items.sql
-- (re-run both first so the latest stock functions tag their movements) before using the Analytics page.
-- Every change to Current Stock quantity is logged here. Sales are quantity decreases tagged 'sale'
-- (e.g. your closing-time "Update current stock"); returned / removed / cleared stock is kept out of sales.

create table if not exists public.cakes_stock_movements (
    movement_id bigint generated always as identity primary key,
    business_date date not null default ((now() at time zone 'Asia/Kolkata')::date),
    moved_at timestamptz not null default now(),
    product_key text not null,
    name text not null,
    image_url text not null default '',
    price numeric(12, 2) not null default 0,
    quantity_delta numeric(12, 3) not null check (quantity_delta <> 0),
    reason text not null check (reason in ('added', 'sale', 'returned', 'removed', 'cleared'))
);

create index if not exists cakes_stock_movements_date_idx
    on public.cakes_stock_movements (business_date desc, product_key);

alter table public.cakes_stock_movements enable row level security;

revoke all on public.cakes_stock_movements from public, anon, authenticated;
grant select on public.cakes_stock_movements to authenticated;

drop policy if exists "Admins can read stock movements" on public.cakes_stock_movements;
create policy "Admins can read stock movements"
    on public.cakes_stock_movements
    for select
    to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

create or replace function public.log_cakes_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    tagged_reason text := nullif(current_setting('app.stock_reason', true), '');
    old_quantity numeric := 0;
    new_quantity numeric := 0;
    delta numeric;
    src record;
begin
    if tg_op = 'INSERT' then
        new_quantity := new.quantity;
        src := new;
    elsif tg_op = 'UPDATE' then
        old_quantity := old.quantity;
        new_quantity := new.quantity;
        src := new;
    else
        old_quantity := old.quantity;
        src := old;
        tagged_reason := coalesce(tagged_reason, 'cleared');
    end if;

    delta := new_quantity - old_quantity;
    if delta <> 0 then
        insert into public.cakes_stock_movements
            (product_key, name, image_url, price, quantity_delta, reason)
        values
            (src.product_key, src.name, coalesce(src.image_url, ''), coalesce(src.price, 0), delta,
             case when delta > 0 then 'added' else coalesce(tagged_reason, 'sale') end);
    end if;

    return src;
end;
$$;

drop trigger if exists cakes_current_stock_log_movement on public.cakes_current_stock;
create trigger cakes_current_stock_log_movement
    after insert or update of quantity or delete on public.cakes_current_stock
    for each row
    execute function public.log_cakes_stock_movement();

notify pgrst, 'reload schema';
