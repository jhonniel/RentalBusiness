-- Schedule more than one equipment daily sale, each with a start and an end.
-- While a sale window is open, catalog and daily quotes charge that sale price.
-- Between windows the real daily price applies again. Hourly sale is unchanged.
--
-- products.sale_daily_price / sale_starts_at / sale_ends_at stay as a snapshot of
-- the sale that is on now, or the next upcoming sale when none is on.
-- The schedule itself lives in product_daily_sales.
--
-- Paste into the Supabase SQL editor after the earlier sale SQL files. Safe to re-run.
--
-- To undo:
--   drop table if exists public.product_daily_sales;
--   alter table public.products drop column if exists sale_starts_at;
--   drop function if exists public.product_active_daily_sale(bigint);

alter table public.products
  add column if not exists sale_starts_at timestamptz;

comment on column public.products.sale_starts_at is
  'When the current or next daily sale starts. Stored in UTC. Null when no daily sale is scheduled.';

update public.products
set sale_starts_at = least(
  coalesce(updated_at, created_at, sale_ends_at - interval '1 minute'),
  sale_ends_at - interval '1 second'
)
where sale_daily_price is not null
  and sale_ends_at is not null
  and sale_starts_at is null;

alter table public.products
  drop constraint if exists products_sale_price_pair_check;

alter table public.products
  add constraint products_sale_price_pair_check
  check (
    (sale_daily_price is null and sale_ends_at is null and sale_starts_at is null)
    or (
      sale_daily_price is not null
      and sale_ends_at is not null
      and sale_starts_at is not null
      and sale_ends_at > sale_starts_at
    )
  );

create table if not exists public.product_daily_sales (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  product_id bigint not null references public.products (id) on delete cascade,
  sale_daily_price numeric(12, 2) not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint product_daily_sales_uuid_unique unique (uuid),
  constraint product_daily_sales_price_check check (sale_daily_price >= 0),
  constraint product_daily_sales_window_check check (ends_at > starts_at)
);

create index if not exists product_daily_sales_product_window_idx
  on public.product_daily_sales (product_id, starts_at, ends_at);

comment on table public.product_daily_sales is
  'Scheduled equipment daily sales. Each row is one sale price with a start and end in UTC.';

drop trigger if exists product_daily_sales_set_updated_at on public.product_daily_sales;
create trigger product_daily_sales_set_updated_at
before update on public.product_daily_sales
for each row
execute function public.set_updated_at();

insert into public.product_daily_sales (product_id, sale_daily_price, starts_at, ends_at)
select
  p.id,
  p.sale_daily_price,
  coalesce(p.sale_starts_at, p.sale_ends_at - interval '1 minute'),
  p.sale_ends_at
from public.products p
where p.sale_daily_price is not null
  and p.sale_ends_at is not null
  and not exists (
    select 1
    from public.product_daily_sales s
    where s.product_id = p.id
  );

alter table public.product_daily_sales enable row level security;
alter table public.product_daily_sales force row level security;

revoke all on public.product_daily_sales from anon, authenticated, public;
grant select on public.product_daily_sales to anon, authenticated;
grant insert, update, delete on public.product_daily_sales to authenticated;
grant select, insert, update, delete on public.product_daily_sales to service_role;

drop policy if exists product_daily_sales_select on public.product_daily_sales;
create policy product_daily_sales_select
on public.product_daily_sales for select
to anon, authenticated
using (
  public.is_admin()
  or exists (
    select 1
    from public.products p
    where p.id = product_id
      and p.status in ('active', 'coming_soon')
  )
);

drop policy if exists product_daily_sales_admin_insert on public.product_daily_sales;
create policy product_daily_sales_admin_insert
on public.product_daily_sales for insert
to authenticated
with check (public.is_admin());

drop policy if exists product_daily_sales_admin_update on public.product_daily_sales;
create policy product_daily_sales_admin_update
on public.product_daily_sales for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists product_daily_sales_admin_delete on public.product_daily_sales;
create policy product_daily_sales_admin_delete
on public.product_daily_sales for delete
to authenticated
using (public.is_admin());

create or replace function public.product_active_daily_sale(p_product_id bigint)
returns table (
  sale_daily_price numeric,
  starts_at timestamptz,
  ends_at timestamptz
)
language sql
stable
as $$
  select s.sale_daily_price, s.starts_at, s.ends_at
  from public.product_daily_sales s
  join public.products p on p.id = s.product_id
  where s.product_id = p_product_id
    and s.starts_at <= now()
    and s.ends_at > now()
    and s.sale_daily_price >= 0
    and s.sale_daily_price < p.daily_price
  order by s.sale_daily_price asc, s.ends_at asc
  limit 1;
$$;

create or replace function public.product_effective_daily_price(
  p_daily numeric,
  p_sale numeric,
  p_ends timestamptz
)
returns numeric
language sql
stable
as $$
  select case
    when p_sale is not null
      and p_ends is not null
      and p_ends > now()
      and p_sale >= 0
      and p_sale < p_daily
    then p_sale
    else p_daily
  end;
$$;

create or replace function public.apply_rental_item_catalog_prices()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product public.products%rowtype;
  v_rental public.rental_requests%rowtype;
  v_quote record;
  v_days integer;
  v_hours integer;
  v_rent numeric;
  v_less numeric;
  v_min_hours integer;
  v_daily numeric;
  v_hourly numeric;
  v_sale_on boolean;
  v_hourly_sale_on boolean;
  v_long_stay_less numeric;
  v_sale_price numeric;
begin
  if tg_op = 'UPDATE' and auth.role() = 'service_role' then
    return new;
  end if;

  select * into v_product
  from public.products
  where id = new.product_id;

  if not found then
    raise exception 'product not found';
  end if;

  select * into v_rental
  from public.rental_requests
  where id = new.rental_id;

  if not found then
    raise exception 'rental not found';
  end if;

  select sale.sale_daily_price
  into v_sale_price
  from public.product_active_daily_sale(v_product.id) as sale;

  if found then
    v_daily := v_sale_price;
    v_sale_on := true;
  else
    v_daily := public.product_effective_daily_price(
      v_product.daily_price,
      v_product.sale_daily_price,
      v_product.sale_ends_at
    );
    v_sale_on := v_product.sale_daily_price is not null
      and v_product.sale_ends_at is not null
      and (v_product.sale_starts_at is null or v_product.sale_starts_at <= now())
      and v_product.sale_ends_at > now()
      and v_product.sale_daily_price >= 0
      and v_product.sale_daily_price < v_product.daily_price;
    if not v_sale_on then
      v_daily := v_product.daily_price;
    end if;
  end if;

  v_long_stay_less := case
    when v_sale_on and v_product.sale_keep_long_stay_less is false then 0
    else v_product.long_stay_less
  end;

  if v_rental.billing_unit = 'hour' then
    if v_product.hourly_enabled is not true or v_product.hourly_price is null or v_product.hourly_price <= 0 then
      raise exception 'hourly rental is not enabled for this equipment';
    end if;

    v_hourly := public.product_effective_hourly_price(
      v_product.hourly_price,
      v_product.sale_hourly_price,
      v_product.sale_hourly_ends_at
    );
    v_hourly_sale_on := v_product.sale_hourly_price is not null
      and v_product.sale_hourly_ends_at is not null
      and v_product.sale_hourly_ends_at > now()
      and v_product.sale_hourly_price >= 0
      and v_product.sale_hourly_price < v_product.hourly_price;

    v_hours := least(24, greatest(1, coalesce(v_rental.billed_hours, 0)));
    v_min_hours := least(24, greatest(1, coalesce(v_product.hourly_less_min_hours, 1)));
    new.billing_unit := 'hour';
    new.billed_hours := v_hours;
    new.hourly_price := v_hourly;
    new.daily_price := v_product.daily_price;
    new.booked_on_sale := v_hourly_sale_on;
    v_rent := round((v_hourly * v_hours * greatest(1, new.quantity))::numeric, 2);
    v_less := 0;
    if v_hours >= v_min_hours and not (v_hourly_sale_on and v_product.sale_keep_hourly_discount is false) then
      if v_product.hourly_discount = 'per_hour' then
        v_less := round((greatest(0, coalesce(v_product.hourly_less, 0)) * v_hours * greatest(1, new.quantity))::numeric, 2);
      elsif v_product.hourly_discount = 'hours' then
        v_less := round((
          v_hourly
          * least(v_hours, greatest(0, coalesce(v_product.hourly_less_hours, 0)))
          * greatest(1, new.quantity)
        )::numeric, 2);
      end if;
    end if;
    if v_less > v_rent then
      v_less := v_rent;
    end if;
    new.line_total := round(v_rent - v_less, 2);
    return new;
  end if;

  v_days := greatest(1, (v_rental.ends_on - v_rental.starts_on));
  select *
  into v_quote
  from public.quote_rental_line(
    v_daily,
    v_product.weekly_price,
    v_product.monthly_price,
    v_product.deposit_amount,
    new.quantity,
    v_days,
    v_long_stay_less,
    v_product.long_stay_min_days
  );

  new.billing_unit := 'day';
  new.billed_hours := null;
  new.hourly_price := null;
  new.daily_price := v_quote.daily_price;
  new.line_total := v_quote.line_total;
  new.booked_on_sale := v_sale_on;
  return new;
end;
$$;
