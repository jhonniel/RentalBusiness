-- Multiple images on each landing popup advertisement.
-- Paste after 20261227160000_landing_popup_ads.sql. Safe to re-run.
-- Until this file is pasted, Advertise can still keep one image per ad.

create table if not exists public.landing_popup_ad_images (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  ad_id bigint not null references public.landing_popup_ads (id) on delete cascade,
  storage_path text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  constraint landing_popup_ad_images_uuid_unique unique (uuid),
  constraint landing_popup_ad_images_path_unique unique (ad_id, storage_path)
);

create index if not exists landing_popup_ad_images_ad_sort_idx
  on public.landing_popup_ad_images (ad_id, sort_order, created_at);

insert into public.landing_popup_ad_images (ad_id, storage_path, sort_order)
select ads.id, ads.image_storage_path, 0
from public.landing_popup_ads as ads
where ads.image_storage_path is not null
  and not exists (
    select 1
    from public.landing_popup_ad_images as images
    where images.ad_id = ads.id
  );

alter table public.landing_popup_ad_images enable row level security;
alter table public.landing_popup_ad_images force row level security;

revoke all on public.landing_popup_ad_images from anon, authenticated, public;
grant select on public.landing_popup_ad_images to anon, authenticated;
grant insert, update, delete on public.landing_popup_ad_images to authenticated;
grant select, insert, update, delete on public.landing_popup_ad_images to service_role;

drop policy if exists landing_popup_ad_images_public_read on public.landing_popup_ad_images;
create policy landing_popup_ad_images_public_read
on public.landing_popup_ad_images for select
to anon, authenticated
using (
  public.is_admin()
  or exists (
    select 1
    from public.landing_popup_ads as ads
    where ads.id = ad_id
      and ads.is_active = true
  )
);

drop policy if exists landing_popup_ad_images_admin_write on public.landing_popup_ad_images;
create policy landing_popup_ad_images_admin_write
on public.landing_popup_ad_images for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

comment on table public.landing_popup_ad_images is
  'Images for a landing-page popup advertisement. Managed from Admin → Advertise.';
