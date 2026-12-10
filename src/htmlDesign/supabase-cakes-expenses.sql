-- Run this in the Supabase SQL Editor before using the Expenses page.

create table if not exists public.cakes_expenses (
    expense_id uuid primary key default gen_random_uuid(),
    paid_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
    category text not null check (char_length(trim(category)) between 1 and 80),
    supplier text not null default '',
    amount numeric(12, 2) not null check (amount > 0),
    note text not null default '',
    created_at timestamptz not null default now()
);

create index if not exists cakes_expenses_paid_on_idx
    on public.cakes_expenses (paid_on desc, created_at desc);

alter table public.cakes_expenses enable row level security;

revoke all on public.cakes_expenses from public, anon, authenticated;
grant select, insert, update, delete on public.cakes_expenses to authenticated;

drop policy if exists "Admins manage expenses" on public.cakes_expenses;
create policy "Admins manage expenses" on public.cakes_expenses
    for all to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

notify pgrst, 'reload schema';
