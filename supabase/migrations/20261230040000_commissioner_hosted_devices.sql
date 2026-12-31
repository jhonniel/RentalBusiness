-- Commissioner-hosted devices.
-- Admin assigns a serialized unit to a commissioner. The commissioner may list
-- that unit at or above products.commissioner_daily_price. Hosted bookings keep
-- the admin floor for the shop and the markup for the commissioner.
-- Safe to re-run.

alter table public.products
  add column if not exists commissioner_daily_price numeric(12, 2) not null default 0;

alter table public.products
  drop constraint if exists products_commissioner_daily_price_check;

alter table public.products
  add constraint products_commissioner_daily_price_check
  check (commissioner_daily_price >= 0);

alter table public.rental_requests
  add column if not exists hosted_listing boolean not null default false;

alter table public.rental_requests
  add column if not exists hosted_floor_daily numeric(12, 2);

alter table public.rental_requests
  add column if not exists hosted_listed_daily numeric(12, 2);

create table if not exists public.commissioner_hosted_devices (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid() unique,
  equipment_asset_id bigint not null references public.equipment_assets (id) on delete cascade,
  commissioner_id bigint not null references public.profiles (id) on delete cascade,
  listed_daily_price numeric(12, 2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint commissioner_hosted_devices_price_check check (listed_daily_price >= 0),
  constraint commissioner_hosted_devices_asset_key unique (equipment_asset_id)
);

create index if not exists commissioner_hosted_devices_commissioner_idx
  on public.commissioner_hosted_devices (commissioner_id);

alter table public.commissioner_hosted_devices enable row level security;

revoke all on public.commissioner_hosted_devices from anon, authenticated;
grant select, insert, update, delete on public.commissioner_hosted_devices to service_role;
grant usage, select on sequence public.commissioner_hosted_devices_id_seq to service_role;

-- Column-level grants from the security checklist stay in place. These wholesale
-- and booking-split columns are read by the server only.
