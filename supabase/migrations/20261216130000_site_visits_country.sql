-- Country for each storefront visitor public IP.
-- Paste into the Supabase SQL editor after 20261216120000_site_visits.sql.
-- Safe to re-run.
--
-- To undo:
--   alter table public.site_visits drop constraint if exists site_visits_country_code_check;
--   alter table public.site_visits drop column if exists country_code;

alter table public.site_visits
  add column if not exists country_code text;

alter table public.site_visits
  drop constraint if exists site_visits_country_code_check;

alter table public.site_visits
  add constraint site_visits_country_code_check
  check (country_code is null or country_code ~ '^[A-Z]{2}$');

comment on column public.site_visits.country_code is
  'ISO 3166-1 alpha-2 country for the public IP. Filled by the server. Null when unknown.';
