-- Social Media QR voucher giveaway.
-- Admin enables a Manila calendar day, sets win %, max winners, required social buttons,
-- and a voucher pool. Public /links/[code] draws once per visitor/day. Wins stay pending
-- until signup/claim mints a unique 1-use voucher; unclaimed wins expire. Safe to re-run.

create table if not exists public.social_giveaway_wins (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  claim_token uuid not null default gen_random_uuid(),
  voucher_template_id bigint not null references public.vouchers (id),
  minted_voucher_id bigint references public.vouchers (id),
  profile_id bigint references public.profiles (id),
  status text not null default 'pending',
  won_on date not null,
  expires_at timestamptz not null,
  claimed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint social_giveaway_wins_uuid_unique unique (uuid),
  constraint social_giveaway_wins_claim_token_unique unique (claim_token),
  constraint social_giveaway_wins_status_check check (status in ('pending', 'claimed', 'expired'))
);

create index if not exists social_giveaway_wins_won_on_status_idx
  on public.social_giveaway_wins (won_on, status);

create index if not exists social_giveaway_wins_expires_idx
  on public.social_giveaway_wins (expires_at)
  where status = 'pending';

create table if not exists public.social_giveaway_attempts (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  attempted_on date not null,
  visitor_key text not null,
  profile_id bigint references public.profiles (id),
  outcome text not null,
  win_id bigint references public.social_giveaway_wins (id),
  created_at timestamptz not null default timezone('utc', now()),
  constraint social_giveaway_attempts_uuid_unique unique (uuid),
  constraint social_giveaway_attempts_day_visitor_unique unique (attempted_on, visitor_key),
  constraint social_giveaway_attempts_outcome_check check (outcome in ('miss', 'win', 'blocked')),
  constraint social_giveaway_attempts_visitor_key_check check (char_length(visitor_key) between 16 and 128)
);

create index if not exists social_giveaway_attempts_day_idx
  on public.social_giveaway_attempts (attempted_on);

drop trigger if exists social_giveaway_wins_set_updated_at on public.social_giveaway_wins;
create trigger social_giveaway_wins_set_updated_at
before update on public.social_giveaway_wins
for each row execute function public.set_updated_at();

alter table public.social_giveaway_wins enable row level security;
alter table public.social_giveaway_wins force row level security;
alter table public.social_giveaway_attempts enable row level security;
alter table public.social_giveaway_attempts force row level security;

revoke all on public.social_giveaway_wins from anon, authenticated, public;
revoke all on public.social_giveaway_attempts from anon, authenticated, public;
grant select, insert, update, delete on public.social_giveaway_wins to service_role;
grant select, insert, update, delete on public.social_giveaway_attempts to service_role;
grant select on public.social_giveaway_wins to authenticated;
grant select on public.social_giveaway_attempts to authenticated;

drop policy if exists social_giveaway_wins_admin_read on public.social_giveaway_wins;
create policy social_giveaway_wins_admin_read
on public.social_giveaway_wins for select
to authenticated
using (public.is_admin());

drop policy if exists social_giveaway_attempts_admin_read on public.social_giveaway_attempts;
create policy social_giveaway_attempts_admin_read
on public.social_giveaway_attempts for select
to authenticated
using (public.is_admin());

comment on table public.social_giveaway_wins is
  'Pending/claimed/expired Social QR giveaway prizes. Codes mint only on claim.';
comment on table public.social_giveaway_attempts is
  'One draw attempt per visitor key per Manila calendar day.';
