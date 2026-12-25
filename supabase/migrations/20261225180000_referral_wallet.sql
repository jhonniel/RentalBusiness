-- Accumulating referral wallet. Paste into the Supabase SQL editor. Safe to re-run.
-- Apply after 20261225150000_customer_referrals.sql.
--
-- Each successful invite credits one PHP balance per account.
-- Unused fixed referral vouchers convert into that balance.
--
-- To undo:
--   drop function if exists public.debit_referral_wallet(bigint, numeric, bigint);
--   drop function if exists public.credit_referral_wallet(bigint, numeric, text, bigint, bigint, bigint);
--   drop table if exists public.referral_wallet_entries;
--   drop table if exists public.referral_wallets;
--   alter table public.customer_referrals drop column if exists referee_amount;
--   alter table public.customer_referrals drop column if exists referrer_amount;
--   alter table public.rental_requests drop column if exists wallet_amount;

alter table public.rental_requests
  add column if not exists wallet_amount numeric(12, 2) not null default 0;

alter table public.rental_requests
  drop constraint if exists rental_requests_wallet_amount_nonnegative;

alter table public.rental_requests
  add constraint rental_requests_wallet_amount_nonnegative check (wallet_amount >= 0);

comment on column public.rental_requests.wallet_amount is
  'PHP referral wallet credit applied to this booking. Written only by the server.';

alter table public.customer_referrals
  add column if not exists referrer_amount numeric(12, 2);

alter table public.customer_referrals
  add column if not exists referee_amount numeric(12, 2);

comment on column public.customer_referrals.referrer_amount is
  'PHP credited to the inviter wallet for this join.';

comment on column public.customer_referrals.referee_amount is
  'PHP credited to the new-account wallet for this join.';

create table if not exists public.referral_wallets (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  profile_id bigint not null references public.profiles (id),
  balance numeric(12, 2) not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint referral_wallets_uuid_unique unique (uuid),
  constraint referral_wallets_profile_unique unique (profile_id),
  constraint referral_wallets_balance_nonnegative check (balance >= 0)
);

create table if not exists public.referral_wallet_entries (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  profile_id bigint not null references public.profiles (id),
  amount numeric(12, 2) not null,
  kind text not null,
  referral_id bigint references public.customer_referrals (id),
  rental_id bigint references public.rental_requests (id),
  voucher_id bigint references public.vouchers (id),
  created_at timestamptz not null default timezone('utc', now()),
  constraint referral_wallet_entries_uuid_unique unique (uuid),
  constraint referral_wallet_entries_kind_check check (kind in ('invite', 'join', 'convert', 'spend', 'refund')),
  constraint referral_wallet_entries_amount_nonzero check (amount <> 0)
);

create index if not exists referral_wallet_entries_profile_id_idx
  on public.referral_wallet_entries (profile_id, created_at desc);

create index if not exists referral_wallet_entries_rental_id_idx
  on public.referral_wallet_entries (rental_id)
  where rental_id is not null;

comment on table public.referral_wallets is
  'One accumulating PHP referral balance per profile. Public API uses uuid only.';

comment on table public.referral_wallet_entries is
  'Append-only referral wallet ledger. Credits are positive; spends are negative.';

alter table public.referral_wallets enable row level security;
alter table public.referral_wallets force row level security;
alter table public.referral_wallet_entries enable row level security;
alter table public.referral_wallet_entries force row level security;

revoke all on public.referral_wallets from anon, authenticated, public, service_role;
revoke all on public.referral_wallet_entries from anon, authenticated, public, service_role;
grant select, insert, update on public.referral_wallets to service_role;
grant select, insert on public.referral_wallet_entries to service_role;
grant select on public.referral_wallets to authenticated;
grant select on public.referral_wallet_entries to authenticated;

drop policy if exists referral_wallets_select_own on public.referral_wallets;
create policy referral_wallets_select_own
on public.referral_wallets for select
to authenticated
using (
  public.is_admin()
  or profile_id = public.current_profile_id()
);

drop policy if exists referral_wallet_entries_select_own on public.referral_wallet_entries;
create policy referral_wallet_entries_select_own
on public.referral_wallet_entries for select
to authenticated
using (
  public.is_admin()
  or profile_id = public.current_profile_id()
);

create or replace function public.credit_referral_wallet(
  p_profile_id bigint,
  p_amount numeric,
  p_kind text,
  p_referral_id bigint default null,
  p_rental_id bigint default null,
  p_voucher_id bigint default null
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount numeric(12, 2);
  v_balance numeric(12, 2);
begin
  v_amount := round(coalesce(p_amount, 0), 2);
  if v_amount <= 0 then
    raise exception 'Wallet credit must be greater than zero.';
  end if;
  if p_kind not in ('invite', 'join', 'convert', 'refund') then
    raise exception 'Wallet credit kind is not valid.';
  end if;

  insert into public.referral_wallets (profile_id, balance)
  values (p_profile_id, 0)
  on conflict (profile_id) do nothing;

  update public.referral_wallets
  set
    balance = round(balance + v_amount, 2),
    updated_at = timezone('utc', now())
  where profile_id = p_profile_id
  returning balance into v_balance;

  insert into public.referral_wallet_entries (
    profile_id, amount, kind, referral_id, rental_id, voucher_id
  ) values (
    p_profile_id, v_amount, p_kind, p_referral_id, p_rental_id, p_voucher_id
  );

  return v_balance;
end;
$$;

create or replace function public.debit_referral_wallet(
  p_profile_id bigint,
  p_amount numeric,
  p_rental_id bigint default null
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount numeric(12, 2);
  v_balance numeric(12, 2);
begin
  v_amount := round(coalesce(p_amount, 0), 2);
  if v_amount <= 0 then
    raise exception 'Wallet spend must be greater than zero.';
  end if;

  insert into public.referral_wallets (profile_id, balance)
  values (p_profile_id, 0)
  on conflict (profile_id) do nothing;

  update public.referral_wallets
  set
    balance = round(balance - v_amount, 2),
    updated_at = timezone('utc', now())
  where profile_id = p_profile_id
    and balance >= v_amount
  returning balance into v_balance;

  if v_balance is null then
    raise exception 'Wallet balance is not enough.';
  end if;

  insert into public.referral_wallet_entries (
    profile_id, amount, kind, rental_id
  ) values (
    p_profile_id, -v_amount, 'spend', p_rental_id
  );

  return v_balance;
end;
$$;

revoke all on function public.credit_referral_wallet(bigint, numeric, text, bigint, bigint, bigint) from public, anon, authenticated;
revoke all on function public.debit_referral_wallet(bigint, numeric, bigint) from public, anon, authenticated;
grant execute on function public.credit_referral_wallet(bigint, numeric, text, bigint, bigint, bigint) to service_role;
grant execute on function public.debit_referral_wallet(bigint, numeric, bigint) to service_role;

-- Convert unused fixed referral vouchers into the owner's wallet, then disable those codes.
do $$
declare
  rec record;
begin
  for rec in
    select v.id, v.owner_profile_id, v.discount_value
    from public.vouchers v
    where v.owner_profile_id is not null
      and v.status = 'active'
      and v.discount_type = 'fixed'
      and v.name like 'Referral ·%'
      and coalesce(v.redeemed_count, 0) = 0
      and not exists (
        select 1
        from public.voucher_redemptions r
        where r.voucher_id = v.id
      )
      and not exists (
        select 1
        from public.referral_wallet_entries e
        where e.voucher_id = v.id
          and e.kind = 'convert'
      )
  loop
    perform public.credit_referral_wallet(
      rec.owner_profile_id,
      rec.discount_value,
      'convert',
      null,
      null,
      rec.id
    );
    update public.vouchers
    set status = 'disabled'
    where id = rec.id;
  end loop;
end $$;

create or replace function public.sync_rental_request_totals(p_rental_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_subtotal numeric(12, 2);
  v_deposit numeric(12, 2);
  v_discount numeric(12, 2);
  v_wallet numeric(12, 2);
  v_addon_total numeric(12, 2);
begin
  select
    coalesce(sum(ri.line_total), 0),
    coalesce(sum(round(p.deposit_amount * ri.quantity, 2)), 0)
  into v_subtotal, v_deposit
  from public.rental_items ri
  join public.products p on p.id = ri.product_id
  where ri.rental_id = p_rental_id;

  select coalesce(sum(rai.line_total), 0)
  into v_addon_total
  from public.rental_addon_items rai
  where rai.rental_id = p_rental_id;

  v_subtotal := coalesce(v_subtotal, 0) + coalesce(v_addon_total, 0);

  select coalesce(discount_amount, 0), coalesce(wallet_amount, 0)
  into v_discount, v_wallet
  from public.rental_requests
  where id = p_rental_id;

  perform set_config('lumen.sync_rental_totals', 'on', true);

  update public.rental_requests
  set
    subtotal = v_subtotal,
    deposit_amount = v_deposit,
    total_amount = greatest(0, round(v_subtotal - v_discount - v_wallet, 2))
  where id = p_rental_id;
end;
$$;

comment on function public.credit_referral_wallet(bigint, numeric, text, bigint, bigint, bigint) is
  'Adds PHP to one referral wallet and writes a ledger row. Service role only.';

comment on function public.debit_referral_wallet(bigint, numeric, bigint) is
  'Spends PHP from one referral wallet when the balance covers it. Service role only.';
