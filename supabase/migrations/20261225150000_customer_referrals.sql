-- Customer referral program: invite codes, first-login prompt, and awarded vouchers.
-- Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo:
--   drop table if exists public.customer_referrals;
--   alter table public.profiles drop column if exists invite_prompted_at;
--   alter table public.profiles drop column if exists invite_code;

alter table public.profiles
  add column if not exists invite_code text;

do $$
declare
  added_prompt boolean := false;
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'invite_prompted_at'
  ) then
    added_prompt := true;
  end if;

  alter table public.profiles
    add column if not exists invite_prompted_at timestamptz;

  -- Accounts that already existed before this program are not asked for a code.
  -- Re-running this file must not mark later new accounts as already prompted.
  if added_prompt then
    update public.profiles
    set invite_prompted_at = coalesce(created_at, timezone('utc', now()))
    where invite_prompted_at is null;
  end if;
end $$;

comment on column public.profiles.invite_code is
  'Public customer invite code for /invite/{code}. Separate from commissioner referral_code.';

comment on column public.profiles.invite_prompted_at is
  'Set when a new account claims or skips the referral prompt. Existing accounts are backfilled so they are not asked.';

create unique index if not exists profiles_invite_code_uidx
  on public.profiles (invite_code)
  where invite_code is not null;

create table if not exists public.customer_referrals (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  referrer_id bigint not null references public.profiles (id),
  referee_id bigint not null references public.profiles (id),
  invite_code text not null,
  referrer_voucher_id bigint references public.vouchers (id),
  referee_voucher_id bigint references public.vouchers (id),
  created_at timestamptz not null default timezone('utc', now()),
  constraint customer_referrals_uuid_unique unique (uuid),
  constraint customer_referrals_referee_unique unique (referee_id),
  constraint customer_referrals_not_self check (referrer_id <> referee_id)
);

create index if not exists customer_referrals_referrer_id_idx
  on public.customer_referrals (referrer_id, created_at desc);

comment on table public.customer_referrals is
  'One successful invite per new account. Rewards are personal vouchers minted by the server.';

alter table public.customer_referrals enable row level security;
alter table public.customer_referrals force row level security;

revoke all on public.customer_referrals from anon, authenticated, public, service_role;
grant select, insert on public.customer_referrals to service_role;
grant select on public.customer_referrals to authenticated;

drop policy if exists customer_referrals_select_own on public.customer_referrals;
create policy customer_referrals_select_own
on public.customer_referrals for select
to authenticated
using (
  public.is_admin()
  or referrer_id = public.current_profile_id()
  or referee_id = public.current_profile_id()
);
