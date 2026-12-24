-- Bind two catalog add-ons so they rent together as one group.
-- Each add-on can belong to only one pair. Booking still stores one line per add-on
-- so stock stays per item. The combined price is the sum of the two catalog prices.
--
-- Paste into the Supabase SQL editor after 20261122130000_addon_images.sql.
-- Safe to re-run.
--
-- To undo:
--   drop table if exists public.addon_bindings;

create table if not exists public.addon_bindings (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  addon_low_id bigint not null references public.addons (id) on delete cascade,
  addon_high_id bigint not null references public.addons (id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  constraint addon_bindings_uuid_unique unique (uuid),
  constraint addon_bindings_pair_order_check check (addon_low_id < addon_high_id),
  constraint addon_bindings_low_unique unique (addon_low_id),
  constraint addon_bindings_high_unique unique (addon_high_id)
);

create index if not exists addon_bindings_high_id_idx
  on public.addon_bindings (addon_high_id);

comment on table public.addon_bindings is
  'Pairs of add-ons that rent together. Public APIs use uuid. Each add-on is in at most one pair.';

alter table public.addon_bindings enable row level security;
alter table public.addon_bindings force row level security;

revoke all on public.addon_bindings from anon, authenticated, public;
grant select on public.addon_bindings to anon, authenticated;
grant select, insert, update, delete on public.addon_bindings to authenticated;
grant select, insert, update, delete on public.addon_bindings to service_role;

drop policy if exists addon_bindings_public_read on public.addon_bindings;
create policy addon_bindings_public_read
on public.addon_bindings for select
to anon, authenticated
using (
  public.is_admin()
  or (
    exists (
      select 1 from public.addons a
      where a.id = addon_low_id and a.status = 'active'
    )
    and exists (
      select 1 from public.addons a
      where a.id = addon_high_id and a.status = 'active'
    )
  )
);

drop policy if exists addon_bindings_admin_write on public.addon_bindings;
create policy addon_bindings_admin_write
on public.addon_bindings for all
to authenticated
using (public.is_admin())
with check (public.is_admin());
