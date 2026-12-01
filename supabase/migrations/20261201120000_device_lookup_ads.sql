-- Promo slides under Device lookup (/devices/lookup). Public bucket device-lookup-ad-images.
-- Managed from Admin Settings → Main device QR. Paste into Supabase SQL editor. Safe to re-run.

create table if not exists public.device_lookup_ads (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  title text not null default '',
  subtitle text,
  image_storage_path text,
  link_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint device_lookup_ads_uuid_unique unique (uuid),
  constraint device_lookup_ads_title_check check (char_length(title) <= 120),
  constraint device_lookup_ads_subtitle_check check (subtitle is null or char_length(subtitle) <= 240),
  constraint device_lookup_ads_link_url_check check (
    link_url is null
    or (
      char_length(link_url) between 8 and 500
      and link_url ~* '^https?://'
    )
  ),
  constraint device_lookup_ads_content_check check (
    is_active = false
    or image_storage_path is not null
    or char_length(btrim(title)) > 0
  )
);

create index if not exists device_lookup_ads_active_sort_idx
  on public.device_lookup_ads (is_active, sort_order, created_at);

drop trigger if exists device_lookup_ads_set_updated_at on public.device_lookup_ads;
create trigger device_lookup_ads_set_updated_at
before update on public.device_lookup_ads
for each row execute function public.set_updated_at();

alter table public.device_lookup_ads enable row level security;
alter table public.device_lookup_ads force row level security;

revoke all on public.device_lookup_ads from anon, authenticated, public;
grant select on public.device_lookup_ads to anon, authenticated;
grant insert, update, delete on public.device_lookup_ads to authenticated;
grant select, insert, update, delete on public.device_lookup_ads to service_role;

drop policy if exists device_lookup_ads_public_read on public.device_lookup_ads;
create policy device_lookup_ads_public_read
on public.device_lookup_ads for select
to anon, authenticated
using (is_active = true or public.is_admin());

drop policy if exists device_lookup_ads_admin_write on public.device_lookup_ads;
create policy device_lookup_ads_admin_write
on public.device_lookup_ads for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

insert into storage.buckets (id, name, public)
values ('device-lookup-ad-images', 'device-lookup-ad-images', true)
on conflict (id) do nothing;

drop policy if exists device_lookup_ad_images_public_read on storage.objects;
create policy device_lookup_ad_images_public_read
on storage.objects
for select
to public
using (bucket_id = 'device-lookup-ad-images');

drop policy if exists device_lookup_ad_images_admin_write on storage.objects;
create policy device_lookup_ad_images_admin_write
on storage.objects
for all
to authenticated
using (bucket_id = 'device-lookup-ad-images' and public.is_admin())
with check (bucket_id = 'device-lookup-ad-images' and public.is_admin());

comment on table public.device_lookup_ads is
  'Promo slides under Device lookup (/devices/lookup). Image and/or title. Hidden rows stay for admins only.';
