-- Commissioner device borrow requests.
-- A commissioner can ask another commissioner to lend a hosted device for one booking.
-- The owning commissioner approves or declines. The device stays on the owner's storefront.
-- Safe to re-run.

create table if not exists public.commissioner_device_borrows (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid() unique,
  equipment_asset_id bigint not null references public.equipment_assets (id) on delete cascade,
  rental_id bigint not null references public.rental_requests (id) on delete cascade,
  requester_id bigint not null references public.profiles (id) on delete cascade,
  lender_id bigint not null references public.profiles (id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint commissioner_device_borrows_status_check
    check (status in ('pending', 'approved', 'declined', 'cancelled')),
  constraint commissioner_device_borrows_parties_check
    check (requester_id <> lender_id)
);

create unique index if not exists commissioner_device_borrows_open_uidx
  on public.commissioner_device_borrows (equipment_asset_id, rental_id)
  where status in ('pending', 'approved');

create index if not exists commissioner_device_borrows_requester_idx
  on public.commissioner_device_borrows (requester_id, created_at desc);

create index if not exists commissioner_device_borrows_lender_idx
  on public.commissioner_device_borrows (lender_id, created_at desc);

create index if not exists commissioner_device_borrows_asset_idx
  on public.commissioner_device_borrows (equipment_asset_id, status);

alter table public.commissioner_device_borrows enable row level security;

revoke all on public.commissioner_device_borrows from anon, authenticated;
grant select, insert, update, delete on public.commissioner_device_borrows to service_role;
grant usage, select on sequence public.commissioner_device_borrows_id_seq to service_role;
