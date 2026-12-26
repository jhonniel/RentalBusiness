-- Admin-only fields read from a government ID photo.
-- Paste into the Supabase SQL editor. Safe to re-run.
-- Public APIs must never return these values. Customers cannot select this table.
--
-- To undo:
--   drop table if exists public.rental_identity_details;

create table if not exists public.rental_identity_details (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  identity_id bigint not null references public.rental_identity_verifications (id) on delete cascade,
  rental_id bigint not null references public.rental_requests (id) on delete cascade,
  full_name text,
  birth_date date,
  address text,
  id_number text,
  source_submitted_at timestamptz not null,
  extracted_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint rental_identity_details_uuid_unique unique (uuid),
  constraint rental_identity_details_identity_unique unique (identity_id),
  constraint rental_identity_details_rental_unique unique (rental_id)
);

comment on table public.rental_identity_details is
  'Name, birthday, address, and ID number read from a government ID. Admin-only. Never return to customers.';
comment on column public.rental_identity_details.uuid is 'Public identifier. Never expose id.';
comment on column public.rental_identity_details.full_name is 'Name read from the government ID. Admin-only.';
comment on column public.rental_identity_details.birth_date is 'Birthday read from the government ID. Age is computed from this date.';
comment on column public.rental_identity_details.address is 'Address read from the government ID. Admin-only.';
comment on column public.rental_identity_details.id_number is 'ID number read from the government ID. Admin-only.';
comment on column public.rental_identity_details.source_submitted_at is 'Identity submitted_at that this reading belongs to. A newer upload is read again.';

create index if not exists rental_identity_details_rental_id_idx
  on public.rental_identity_details (rental_id);

drop trigger if exists rental_identity_details_set_updated_at on public.rental_identity_details;
create trigger rental_identity_details_set_updated_at
before update on public.rental_identity_details
for each row
execute function public.set_updated_at();

alter table public.rental_identity_details enable row level security;
alter table public.rental_identity_details force row level security;

revoke all on public.rental_identity_details from anon, authenticated, public, service_role;
grant select on public.rental_identity_details to authenticated;
grant select, insert, update, delete on public.rental_identity_details to service_role;

drop policy if exists rental_identity_details_select_admin on public.rental_identity_details;
create policy rental_identity_details_select_admin
on public.rental_identity_details
for select
to authenticated
using (public.is_admin());
