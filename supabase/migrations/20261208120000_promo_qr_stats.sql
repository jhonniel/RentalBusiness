-- Promotion QR tracking: how many people opened each QR page, and how many vouchers each one handed out.
--
-- Visits: the promotion page reports one visit when it opens in a browser. A person counts
-- once per promotion per day (Asia/Manila), so reloading the page does not inflate the number.
-- Vouchers given: counted from promo_qr_draws, which the random giveaway already fills.
--
-- Needs 20261207100000_promo_qr_codes.sql and 20261208110000_promo_qr_giveaway.sql first.
-- Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo: drop function if exists public.promo_qr_visit_stats();
--          drop function if exists public.promo_qr_draw_stats();
--          drop table if exists public.promo_qr_visits;

-- One row per person per promotion per day. Rows are only ever added.
create table if not exists public.promo_qr_visits (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  promo_qr_id bigint not null references public.promo_qr_codes (id),
  visitor_key text not null,
  visit_date date not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint promo_qr_visits_uuid_unique unique (uuid),
  constraint promo_qr_visits_daily_unique unique (promo_qr_id, visitor_key, visit_date),
  constraint promo_qr_visits_visitor_key_check check (char_length(visitor_key) between 16 and 128)
);

alter table public.promo_qr_visits enable row level security;
alter table public.promo_qr_visits force row level security;

-- Visits are written by the server only (service role). Admins may read them. Nobody updates or deletes.
revoke all on public.promo_qr_visits from anon, authenticated, public, service_role;
grant select, insert on public.promo_qr_visits to service_role;
grant select on public.promo_qr_visits to authenticated;

drop policy if exists promo_qr_visits_admin_read on public.promo_qr_visits;
create policy promo_qr_visits_admin_read
on public.promo_qr_visits for select
to authenticated
using (public.is_admin());

comment on table public.promo_qr_visits is
  'Visits to promotion QR pages. One row per visitor per promotion per day (Asia/Manila); append-only.';
comment on column public.promo_qr_visits.visitor_key is
  'SHA-256 of the promotion uuid and the anonymous visitor id kept in the visitor''s browser. Not personal data.';
comment on column public.promo_qr_visits.visit_date is
  'Calendar day of the visit in Asia/Manila.';

-- Totals per promotion. Both functions run with the caller's rights, so row level security
-- still applies: only an admin (or the server) gets any rows. They return public uuids, never ids.
create or replace function public.promo_qr_visit_stats()
returns table (promo_qr_uuid uuid, visits bigint, visitors bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select q.uuid, count(*)::bigint, count(distinct v.visitor_key)::bigint
  from public.promo_qr_visits v
  join public.promo_qr_codes q on q.id = v.promo_qr_id
  group by q.uuid
$$;

create or replace function public.promo_qr_draw_stats()
returns table (promo_qr_uuid uuid, voucher_uuid uuid, given bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select q.uuid, vo.uuid, count(*)::bigint
  from public.promo_qr_draws d
  join public.promo_qr_codes q on q.id = d.promo_qr_id
  join public.vouchers vo on vo.id = d.voucher_id
  group by q.uuid, vo.uuid
$$;

revoke all on function public.promo_qr_visit_stats() from public, anon;
revoke all on function public.promo_qr_draw_stats() from public, anon;
grant execute on function public.promo_qr_visit_stats() to authenticated, service_role;
grant execute on function public.promo_qr_draw_stats() to authenticated, service_role;

comment on function public.promo_qr_visit_stats() is
  'Per promotion QR: visits (one per visitor per day) and distinct visitors. Admin only through RLS.';
comment on function public.promo_qr_draw_stats() is
  'Per promotion QR and voucher: how many times the giveaway handed that voucher out. Admin only through RLS.';
