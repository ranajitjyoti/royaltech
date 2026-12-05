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

grant select, insert, update on public.cakes_current_stock to anon, authenticated;

drop policy if exists "Current cakes stock is public to read" on public.cakes_current_stock;
create policy "Current cakes stock is public to read"
    on public.cakes_current_stock
    for select
    to anon, authenticated
    using (true);

drop policy if exists "Anyone can publish current cakes stock" on public.cakes_current_stock;
create policy "Anyone can publish current cakes stock"
    on public.cakes_current_stock
    for insert
    to anon, authenticated
    with check (true);

drop policy if exists "Anyone can update current cakes stock" on public.cakes_current_stock;
create policy "Anyone can update current cakes stock"
    on public.cakes_current_stock
    for update
    to anon, authenticated
    using (true)
    with check (true);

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
