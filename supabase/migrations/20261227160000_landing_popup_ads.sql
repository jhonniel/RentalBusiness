-- Landing page popup advertise. Many rows: image, title, and text.
-- Paste into the Supabase SQL editor. Safe to re-run.
-- Until this file is pasted, the landing page still loads and the popup stays hidden.
-- If an earlier one-ad version of this file was already pasted, also paste
-- 20261227170000_landing_popup_ads_many.sql.
--
-- To undo: drop table if exists public.landing_popup_ads;

create table if not exists public.landing_popup_ads (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  title text not null default '',
  body text not null default '',
  image_storage_path text,
  link_url text,
  sort_order integer not null default 0,
  is_active boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint landing_popup_ads_uuid_unique unique (uuid),
  constraint landing_popup_ads_title_check check (char_length(title) <= 120),
  constraint landing_popup_ads_body_check check (char_length(body) <= 800),
  constraint landing_popup_ads_content_check check (
    is_active = false
    or image_storage_path is not null
    or char_length(btrim(title)) > 0
    or char_length(btrim(body)) > 0
  )
);

alter table public.landing_popup_ads
  add column if not exists sort_order integer not null default 0;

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

drop index if exists public.landing_popup_ads_one_row_idx;

create index if not exists landing_popup_ads_active_sort_idx
  on public.landing_popup_ads (is_active, sort_order, created_at);

drop trigger if exists landing_popup_ads_set_updated_at on public.landing_popup_ads;
create trigger landing_popup_ads_set_updated_at
before update on public.landing_popup_ads
for each row execute function public.set_updated_at();

alter table public.landing_popup_ads enable row level security;
alter table public.landing_popup_ads force row level security;

revoke all on public.landing_popup_ads from anon, authenticated, public;
grant select on public.landing_popup_ads to anon, authenticated;
grant insert, update, delete on public.landing_popup_ads to authenticated;
grant select, insert, update, delete on public.landing_popup_ads to service_role;

drop policy if exists landing_popup_ads_public_read on public.landing_popup_ads;
create policy landing_popup_ads_public_read
on public.landing_popup_ads for select
to anon, authenticated
using (is_active = true or public.is_admin());

drop policy if exists landing_popup_ads_admin_write on public.landing_popup_ads;
create policy landing_popup_ads_admin_write
on public.landing_popup_ads for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

insert into storage.buckets (id, name, public)
values ('landing-ad-images', 'landing-ad-images', true)
on conflict (id) do nothing;

drop policy if exists landing_ad_images_public_read on storage.objects;
create policy landing_ad_images_public_read
on storage.objects
for select
to public
using (bucket_id = 'landing-ad-images');

drop policy if exists landing_ad_images_admin_write on storage.objects;
create policy landing_ad_images_admin_write
on storage.objects
for all
to authenticated
using (bucket_id = 'landing-ad-images' and public.is_admin())
with check (bucket_id = 'landing-ad-images' and public.is_admin());

comment on table public.landing_popup_ads is
  'Landing-page popup advertisements. Image, title, and text. Managed from Admin → Advertise.';
