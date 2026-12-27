-- Allow many landing popup advertisements. Paste after 20261227160000_landing_popup_ads.sql
-- if that first file was applied while it still allowed only one ad. Safe to re-run.

alter table public.landing_popup_ads
  add column if not exists sort_order integer not null default 0;

drop index if exists public.landing_popup_ads_one_row_idx;

create index if not exists landing_popup_ads_active_sort_idx
  on public.landing_popup_ads (is_active, sort_order, created_at);

delete from public.landing_popup_ads
where is_active = false
  and image_storage_path is null
  and char_length(btrim(title)) = 0
  and char_length(btrim(body)) = 0;

comment on table public.landing_popup_ads is
  'Landing-page popup advertisements. Image, title, and text. Managed from Admin → Advertise.';
