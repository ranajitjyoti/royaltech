-- Run after supabase-cakes-expenses.sql.
create table if not exists public.cakes_account_settings (
    singleton boolean primary key default true check (singleton),
    opening_amount numeric(12, 2) not null,
    opening_set_at timestamptz not null default clock_timestamp()
);

create table if not exists public.cakes_account_categories (
    category_id uuid primary key default gen_random_uuid(),
    kind text not null check (kind in ('expense', 'credit')),
    name text not null check (char_length(trim(name)) between 1 and 80),
    active boolean not null default true,
    check (kind <> 'credit' or lower(trim(name)) <> 'factory order')
);
create unique index if not exists cakes_account_categories_kind_name
    on public.cakes_account_categories (kind, lower(trim(name)));

create table if not exists public.cakes_account_credits (
    credit_id uuid primary key default gen_random_uuid(),
    category text not null check (char_length(trim(category)) between 1 and 80 and lower(trim(category)) <> 'factory order'),
    amount numeric(12, 2) not null check (amount > 0),
    note text not null default '' check (char_length(note) <= 200),
    created_at timestamptz not null default now()
);
create index if not exists cakes_account_credits_created_at
    on public.cakes_account_credits (created_at desc, credit_id desc);

create table if not exists public.cakes_account_preopening_records (
    kind text not null check (kind in ('expense', 'credit')),
    transaction_id uuid not null,
    primary key (kind, transaction_id)
);

alter table public.cakes_account_settings enable row level security;
alter table public.cakes_account_categories enable row level security;
alter table public.cakes_account_credits enable row level security;
alter table public.cakes_account_preopening_records enable row level security;
revoke all on public.cakes_account_settings, public.cakes_account_categories, public.cakes_account_credits,
    public.cakes_account_preopening_records
    from public, anon, authenticated;
grant select on public.cakes_account_settings to authenticated;
grant select on public.cakes_account_preopening_records to authenticated;
grant select, insert, update on public.cakes_account_categories to authenticated;
grant select, insert, update, delete on public.cakes_account_credits to authenticated;

drop policy if exists "Admins read account settings" on public.cakes_account_settings;
create policy "Admins read account settings" on public.cakes_account_settings
    for select to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));
drop policy if exists "Admins read preopening records" on public.cakes_account_preopening_records;
create policy "Admins read preopening records" on public.cakes_account_preopening_records
    for select to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));
drop policy if exists "Admins manage account categories" on public.cakes_account_categories;
create policy "Admins manage account categories" on public.cakes_account_categories
    for all to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));
drop policy if exists "Admins manage account credits" on public.cakes_account_credits;
create policy "Admins manage account credits" on public.cakes_account_credits
    for all to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

insert into public.cakes_account_categories (kind, name) values
    ('expense', 'Factory Order'),
    ('expense', 'Coffee & Tea Vendor'),
    ('expense', 'Electricity Bill'),
    ('expense', 'Rent'),
    ('expense', 'Salary'),
    ('credit', 'PhonePe'),
    ('credit', 'Bank Deposit'),
    ('credit', 'Self Funding')
on conflict do nothing;

-- Only the amount can be corrected; the original starting point never moves.
create or replace function public.set_cakes_account_opening(p_amount numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    created boolean;
begin
    if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com') then
        raise exception 'Only an authorized admin can set the opening balance.';
    end if;
    if p_amount is null or p_amount::text in ('NaN', 'Infinity', '-Infinity')
       or abs(p_amount) > 9999999999.99 or p_amount <> round(p_amount, 2) then
        raise exception 'Enter a valid opening balance with at most two decimal places.';
    end if;
    insert into public.cakes_account_settings (singleton, opening_amount)
    values (true, p_amount)
    on conflict (singleton) do nothing
    returning true into created;
    if created then
        insert into public.cakes_account_preopening_records (kind, transaction_id)
        select 'expense', e.expense_id from public.cakes_expenses as e;
        insert into public.cakes_account_preopening_records (kind, transaction_id)
        select 'credit', c.credit_id from public.cakes_account_credits as c;
    else
        update public.cakes_account_settings set opening_amount = p_amount where singleton;
    end if;
end;
$$;
revoke all on function public.set_cakes_account_opening(numeric) from public, anon, authenticated;
grant execute on function public.set_cakes_account_opening(numeric) to authenticated;

create or replace function public.get_cakes_account_summary()
returns table(opening_amount numeric, opening_set_at timestamptz, credits numeric, expenses numeric, balance numeric)
language plpgsql
security invoker
set search_path = ''
as $$
begin
    if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com') then
        raise exception 'Only an authorized admin can view accounts.';
    end if;
    return query
    select settings.opening_amount, settings.opening_set_at,
           credits.total, expenses.total,
           settings.opening_amount + credits.total - expenses.total
    from public.cakes_account_settings as settings
    cross join lateral (
        select coalesce(sum(c.amount), 0) as total from public.cakes_account_credits as c
        where not exists (
            select 1 from public.cakes_account_preopening_records as prior
            where prior.kind = 'credit' and prior.transaction_id = c.credit_id
        )
    ) as credits
    cross join lateral (
        select coalesce(sum(e.amount), 0) as total from public.cakes_expenses as e
        where not exists (
            select 1 from public.cakes_account_preopening_records as prior
            where prior.kind = 'expense' and prior.transaction_id = e.expense_id
        )
    ) as expenses
    where settings.singleton;
end;
$$;
revoke all on function public.get_cakes_account_summary() from public, anon, authenticated;
grant execute on function public.get_cakes_account_summary() to authenticated;

create or replace function public.get_cakes_account_history(p_offset integer default 0, p_limit integer default 50)
returns table(transaction_id uuid, kind text, category text, amount numeric, note text,
              transaction_date date, created_at timestamptz, counts_in_balance boolean)
language plpgsql
security invoker
set search_path = ''
as $$
begin
    if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com') then
        raise exception 'Only an authorized admin can view accounts.';
    end if;
    if p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 100 then
        raise exception 'Invalid history page.';
    end if;
    return query
    select entry.transaction_id, entry.kind, entry.category, entry.amount, entry.note,
           entry.transaction_date, entry.created_at,
           case when settings.singleton is null then null else prior.transaction_id is null end
    from (
        select e.expense_id as transaction_id, 'expense'::text as kind, e.category, e.amount, e.note,
               e.paid_on as transaction_date, e.created_at
        from public.cakes_expenses as e
        union all
        select c.credit_id, 'credit'::text, c.category, c.amount, c.note,
               (c.created_at at time zone 'Asia/Kolkata')::date, c.created_at
        from public.cakes_account_credits as c
    ) as entry
    left join public.cakes_account_settings as settings on settings.singleton
    left join public.cakes_account_preopening_records as prior
        on prior.kind = entry.kind and prior.transaction_id = entry.transaction_id
    order by entry.transaction_date desc, entry.created_at desc, entry.transaction_id desc
    offset p_offset limit p_limit;
end;
$$;
revoke all on function public.get_cakes_account_history(integer, integer) from public, anon, authenticated;
grant execute on function public.get_cakes_account_history(integer, integer) to authenticated;
notify pgrst, 'reload schema';
