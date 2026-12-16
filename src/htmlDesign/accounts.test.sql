-- Run only against an isolated database after the expenses and accounts SQL.
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"ranojitjyoti@gmail.com"}', true);

do $$
begin
    if exists (select 1 from public.cakes_account_settings)
       or exists (select 1 from public.cakes_expenses)
       or exists (select 1 from public.cakes_account_credits) then
        raise exception 'Account tests require an empty isolated database.';
    end if;
end;
$$;

insert into public.cakes_expenses (category, amount) values ('Old rent', 500);
select public.set_cakes_account_opening(1000);
insert into public.cakes_expenses (category, amount) values ('Factory Order', 125.25);
insert into public.cakes_account_credits (category, amount) values ('PhonePe', 200.50);

do $$
declare
    totals record;
begin
    select * into totals from public.get_cakes_account_summary();
    if totals.balance <> 1075.25 or totals.credits <> 200.50 or totals.expenses <> 125.25 then
        raise exception 'Incorrect opening balance or transaction totals.';
    end if;
    if (select count(*) from public.get_cakes_account_history(0, 50)
        where counts_in_balance = false) <> 1 then
        raise exception 'Pre-opening history was not identified.';
    end if;
end;
$$;

update public.cakes_expenses set amount = 999 where category = 'Old rent';
update public.cakes_expenses set amount = 150 where category = 'Factory Order';
update public.cakes_account_credits set amount = 100 where category = 'PhonePe';
select public.set_cakes_account_opening(1200);
delete from public.cakes_expenses where category = 'Old rent';

do $$
begin
    if (select balance from public.get_cakes_account_summary()) <> 1150 then
        raise exception 'Corrections or pre-opening edits changed the balance incorrectly.';
    end if;
    begin
        insert into public.cakes_account_credits (category, amount) values ('Factory Order', 1);
        raise exception 'Factory Order was accepted as a credit.';
    exception when check_violation then
        null;
    end;
end;
$$;

select set_config('request.jwt.claims', '{"email":"other@example.com"}', true);
do $$
begin
    begin
        perform public.get_cakes_account_summary();
        raise exception 'Unauthorized account access was accepted.';
    exception when raise_exception then
        if sqlerrm <> 'Only an authorized admin can view accounts.' then raise; end if;
    end;
end;
$$;
rollback;
