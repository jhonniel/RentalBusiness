-- Append-only price change log for equipment. Admins read it on Price history.
-- Safe to re-run.

create table if not exists public.product_price_history (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  product_id bigint not null references public.products (id) on delete cascade,
  field text not null,
  previous_amount numeric(12, 2),
  next_amount numeric(12, 2),
  previous_ends_at timestamptz,
  next_ends_at timestamptz,
  actor_id bigint references public.profiles (id) on delete set null,
  source text not null default 'update',
  created_at timestamptz not null default timezone('utc', now()),
  constraint product_price_history_uuid_unique unique (uuid),
  constraint product_price_history_field_check check (
    field in (
      'daily_price',
      'weekly_price',
      'monthly_price',
      'hourly_price',
      'sale_daily_price',
      'sale_ends_at',
      'sale_hourly_price',
      'sale_hourly_ends_at'
    )
  ),
  constraint product_price_history_source_check check (
    source in ('create', 'update', 'baseline')
  ),
  constraint product_price_history_amount_nonneg_check check (
    (previous_amount is null or previous_amount >= 0)
    and (next_amount is null or next_amount >= 0)
  )
);

create index if not exists product_price_history_product_created_idx
  on public.product_price_history (product_id, created_at desc);

create index if not exists product_price_history_created_idx
  on public.product_price_history (created_at desc);

comment on table public.product_price_history is
  'Append-only log of equipment price changes (regular, sale, and end times). Admins use it on Price history.';

alter table public.product_price_history enable row level security;
alter table public.product_price_history force row level security;

revoke all on public.product_price_history from anon, authenticated, public;
grant select on public.product_price_history to authenticated;
grant insert on public.product_price_history to authenticated;
grant select, insert, update, delete on public.product_price_history to service_role;

drop policy if exists product_price_history_admin_select on public.product_price_history;
create policy product_price_history_admin_select
on public.product_price_history for select
to authenticated
using (public.is_admin());

drop policy if exists product_price_history_admin_insert on public.product_price_history;
create policy product_price_history_admin_insert
on public.product_price_history for insert
to authenticated
with check (public.is_admin());

-- Seed current catalog prices once so history starts from what is already on each product.
-- Sale fields are not seeded here so this file still runs before the sale SQL is pasted.
-- After a sale is saved, those changes are logged going forward.
insert into public.product_price_history (
  product_id, field, previous_amount, next_amount, previous_ends_at, next_ends_at, source, created_at
)
select
  p.id,
  seed.field,
  null,
  seed.next_amount,
  null,
  null,
  'baseline',
  coalesce(p.created_at, timezone('utc', now()))
from public.products p
cross join lateral (
  values
    ('daily_price'::text, p.daily_price::numeric),
    ('weekly_price', p.weekly_price::numeric),
    ('monthly_price', p.monthly_price::numeric),
    ('hourly_price', p.hourly_price::numeric)
) as seed (field, next_amount)
where seed.next_amount is not null
and not exists (
  select 1
  from public.product_price_history existing
  where existing.product_id = p.id
);
