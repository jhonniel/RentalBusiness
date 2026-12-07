-- Promotion QR random voucher giveaway.
-- A promotion can hold several vouchers, each with a chance in percent. A person who scans the QR
-- gets one of them at random and scratches a popup to see the code. The admin can also ask people
-- to open chosen Social Media buttons ("follow us") before the voucher is drawn.
-- One draw per visitor per promotion: a returning visitor sees the same voucher again.
--
-- Needs 20261207100000_promo_qr_codes.sql first. This file also adds the scratch_voucher column
-- from 20261208100000_promo_qr_scratch_voucher.sql, so pasting only this one is enough.
-- Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo: drop table if exists public.promo_qr_draws;
--          alter table public.promo_qr_codes
--            drop column if exists giveaway_pool,
--            drop column if exists giveaway_required_link_uuids;

alter table public.promo_qr_codes
  add column if not exists scratch_voucher boolean not null default false,
  add column if not exists giveaway_pool jsonb not null default '[]'::jsonb,
  add column if not exists giveaway_required_link_uuids uuid[] not null default '{}'::uuid[];

alter table public.promo_qr_codes
  drop constraint if exists promo_qr_codes_giveaway_pool_check;
alter table public.promo_qr_codes
  add constraint promo_qr_codes_giveaway_pool_check check (
    jsonb_typeof(giveaway_pool) = 'array'
    and jsonb_array_length(giveaway_pool) <= 20
  );

alter table public.promo_qr_codes
  drop constraint if exists promo_qr_codes_giveaway_links_check;
alter table public.promo_qr_codes
  add constraint promo_qr_codes_giveaway_links_check check (
    coalesce(array_length(giveaway_required_link_uuids, 1), 0) <= 20
  );

comment on column public.promo_qr_codes.giveaway_pool is
  'Random voucher giveaway: [{ "voucherUuid": uuid, "chancePercent": number }]. Chances add up to 100. Empty array: no giveaway.';
comment on column public.promo_qr_codes.giveaway_required_link_uuids is
  'Social Media buttons (social_links.uuid) a visitor must open before the giveaway voucher is drawn. Empty: no rule.';

-- One row per voucher handed out. Rows are only ever added, so the history of who got what stays intact.
create table if not exists public.promo_qr_draws (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  promo_qr_id bigint not null references public.promo_qr_codes (id),
  voucher_id bigint not null references public.vouchers (id),
  visitor_key text not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint promo_qr_draws_uuid_unique unique (uuid),
  constraint promo_qr_draws_visitor_unique unique (promo_qr_id, visitor_key),
  constraint promo_qr_draws_visitor_key_check check (char_length(visitor_key) between 16 and 128)
);

create index if not exists promo_qr_draws_voucher_idx
  on public.promo_qr_draws (promo_qr_id, voucher_id);

alter table public.promo_qr_draws enable row level security;
alter table public.promo_qr_draws force row level security;

-- Draws are written by the server only (service role). Admins may read them. Nobody updates or deletes.
revoke all on public.promo_qr_draws from anon, authenticated, public;
grant select, insert on public.promo_qr_draws to service_role;
grant select on public.promo_qr_draws to authenticated;

drop policy if exists promo_qr_draws_admin_read on public.promo_qr_draws;
create policy promo_qr_draws_admin_read
on public.promo_qr_draws for select
to authenticated
using (public.is_admin());

comment on table public.promo_qr_draws is
  'Vouchers handed out by promotion QR giveaways. One row per visitor per promotion; append-only.';
comment on column public.promo_qr_draws.visitor_key is
  'SHA-256 of the promotion uuid and the anonymous visitor id kept in the visitor''s browser. Not personal data.';
