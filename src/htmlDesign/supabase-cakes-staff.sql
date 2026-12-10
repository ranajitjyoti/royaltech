-- Run this in the Supabase SQL Editor before using the Staff Management page.

create table if not exists public.cakes_staff (
    staff_id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(trim(name)) between 1 and 120),
    phone text not null default '',
    role text not null default '',
    pay_type text not null default 'daily' check (pay_type in ('daily', 'weekly', 'monthly')),
    pay_rate numeric(12, 2) not null default 0 check (pay_rate >= 0),
    joined_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
    default_in text not null default '10:00',
    default_out text not null default '20:00',
    active boolean not null default true,
    created_at timestamptz not null default now()
);

alter table public.cakes_staff
    add column if not exists default_in text not null default '10:00',
    add column if not exists default_out text not null default '20:00';

create table if not exists public.cakes_staff_attendance (
    attendance_id uuid primary key default gen_random_uuid(),
    staff_id uuid not null references public.cakes_staff (staff_id) on delete cascade,
    work_date date not null,
    status text not null default 'present' check (status in ('present', 'half_day', 'short_time', 'absent', 'leave')),
    check_in timestamptz,
    check_out timestamptz,
    note text not null default '',
    updated_at timestamptz not null default now(),
    unique (staff_id, work_date),
    check (check_out is null or check_in is null or check_out >= check_in)
);

alter table public.cakes_staff_attendance
    drop constraint if exists cakes_staff_attendance_status_check,
    add constraint cakes_staff_attendance_status_check
        check (status in ('present', 'half_day', 'short_time', 'absent', 'leave'));

create index if not exists cakes_staff_attendance_date_idx
    on public.cakes_staff_attendance (work_date desc);

create table if not exists public.cakes_staff_payments (
    payment_id uuid primary key default gen_random_uuid(),
    staff_id uuid not null references public.cakes_staff (staff_id) on delete cascade,
    paid_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
    amount numeric(12, 2) not null check (amount > 0),
    pay_type text not null default 'daily' check (pay_type in ('daily', 'weekly', 'monthly', 'advance', 'bonus')),
    period_from date,
    period_to date,
    note text not null default '',
    created_at timestamptz not null default now()
);

create index if not exists cakes_staff_payments_date_idx
    on public.cakes_staff_payments (paid_on desc);

alter table public.cakes_staff enable row level security;
alter table public.cakes_staff_attendance enable row level security;
alter table public.cakes_staff_payments enable row level security;

revoke all on public.cakes_staff, public.cakes_staff_attendance, public.cakes_staff_payments from public, anon, authenticated;
grant select, insert, update, delete on public.cakes_staff, public.cakes_staff_attendance, public.cakes_staff_payments to authenticated;

drop policy if exists "Admins manage staff" on public.cakes_staff;
create policy "Admins manage staff" on public.cakes_staff
    for all to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins manage staff attendance" on public.cakes_staff_attendance;
create policy "Admins manage staff attendance" on public.cakes_staff_attendance
    for all to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

drop policy if exists "Admins manage staff payments" on public.cakes_staff_payments;
create policy "Admins manage staff payments" on public.cakes_staff_payments
    for all to authenticated
    using (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'))
    with check (lower(auth.jwt() ->> 'email') in ('ranojitjyoti@gmail.com', 'connect@deeplinkdata.com'));

notify pgrst, 'reload schema';
