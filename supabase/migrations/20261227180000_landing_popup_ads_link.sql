-- Optional Read more link on landing popup advertisements.
-- Paste after 20261227160000_landing_popup_ads.sql. Safe to re-run.

alter table public.landing_popup_ads
  add column if not exists link_url text;

alter table public.landing_popup_ads
  drop constraint if exists landing_popup_ads_link_url_check;

alter table public.landing_popup_ads
  add constraint landing_popup_ads_link_url_check check (
    link_url is null
    or (
      char_length(link_url) <= 500
      and link_url ~* '^https?://'
    )
  );

comment on column public.landing_popup_ads.link_url is
  'Optional http or https link. The landing popup shows Read more only when this is set.';
