-- Storefront visitor public IPs. Private / loopback addresses are never written.
-- Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo: drop table if exists public.site_visits;

create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  ip_address inet not null,
  country_code text,
  path text not null,
  profile_id bigint references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint site_visits_uuid_unique unique (uuid),
  constraint site_visits_path_check check (char_length(path) between 1 and 200 and path like '/%'),
  constraint site_visits_country_code_check check (country_code is null or country_code ~ '^[A-Z]{2}$')
);

alter table public.site_visits
  add column if not exists country_code text;

alter table public.site_visits
  drop constraint if exists site_visits_country_code_check;

alter table public.site_visits
  add constraint site_visits_country_code_check
  check (country_code is null or country_code ~ '^[A-Z]{2}$');

create index if not exists site_visits_created_at_idx
  on public.site_visits (created_at desc);

create index if not exists site_visits_ip_created_idx
  on public.site_visits (ip_address, created_at desc);

alter table public.site_visits enable row level security;
alter table public.site_visits force row level security;

revoke all on public.site_visits from anon, authenticated, public, service_role;
grant select, insert on public.site_visits to service_role;
grant select on public.site_visits to authenticated;

drop policy if exists site_visits_admin_read on public.site_visits;
create policy site_visits_admin_read
on public.site_visits for select
to authenticated
using (public.is_admin());

comment on table public.site_visits is
  'Storefront page views with the visitor public IP. Written by the server only. Admin read. Append-only.';
comment on column public.site_visits.ip_address is
  'Public client IP from the request. Private, loopback, and link-local addresses are not stored.';
comment on column public.site_visits.country_code is
  'ISO 3166-1 alpha-2 country for the public IP. Filled by the server. Null when unknown.';
