-- Equipment hourly sale: a lower hourly price with its own end time, separate from the daily sale.
--
-- sale_hourly_price is the hourly sale amount in PHP. sale_hourly_ends_at is when that hourly sale stops
-- (timestamptz, stored in UTC). Daily sale stays on sale_daily_price and sale_ends_at.
-- While the hourly sale is on, the catalog shows the real hourly price crossed out and hourly quotes,
-- bookings, and hourly extensions charge sale_hourly_price. After sale_hourly_ends_at, hourly_price applies again.
-- The booking price trigger stores the hourly sale price on the line while it is active.
-- While an hourly sale is on, the hourly discount is skipped when sale_keep_hourly_discount is false.
-- Less per day still follows the daily sale and sale_keep_long_stay_less.
--
-- Paste after 20261210140000_product_sale_price.sql and 20261210150000_product_sale_discount_options.sql.
-- Safe to re-run.
--
-- To undo:
--   alter table public.products drop constraint if exists products_sale_hourly_price_pair_check;
--   alter table public.products drop constraint if exists products_sale_hourly_price_check;
--   alter table public.products drop column if exists sale_hourly_price;
--   alter table public.products drop column if exists sale_hourly_ends_at;
--   drop function if exists public.product_effective_hourly_price(numeric, numeric, timestamptz);

alter table public.products
  add column if not exists sale_hourly_price numeric(12, 2);

alter table public.products
  add column if not exists sale_hourly_ends_at timestamptz;

alter table public.products
  drop constraint if exists products_sale_hourly_price_check;

alter table public.products
  add constraint products_sale_hourly_price_check
  check (sale_hourly_price is null or sale_hourly_price >= 0);

alter table public.products
  drop constraint if exists products_sale_hourly_price_pair_check;

alter table public.products
  add constraint products_sale_hourly_price_pair_check
  check (
    (sale_hourly_price is null and sale_hourly_ends_at is null)
    or (sale_hourly_price is not null and sale_hourly_ends_at is not null)
  );

create or replace function public.product_effective_hourly_price(
  p_hourly numeric,
  p_sale numeric,
  p_ends timestamptz
)
returns numeric
language sql
stable
as $$
  select case
    when p_hourly is not null
      and p_sale is not null
      and p_ends is not null
      and p_ends > now()
      and p_sale >= 0
      and p_sale < p_hourly
    then p_sale
    else p_hourly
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
  v_days integer;
  v_hours integer;
  v_min_hours integer;
  v_rent numeric;
  v_less numeric;
  v_quote record;
  v_daily numeric;
  v_hourly numeric;
  v_sale_on boolean;
  v_hourly_sale_on boolean;
  v_long_stay_less numeric;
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

  v_daily := public.product_effective_daily_price(
    v_product.daily_price,
    v_product.sale_daily_price,
    v_product.sale_ends_at
  );
  v_sale_on := v_product.sale_daily_price is not null
    and v_product.sale_ends_at is not null
    and v_product.sale_ends_at > now()
    and v_product.sale_daily_price >= 0
    and v_product.sale_daily_price < v_product.daily_price;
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
  return new;
end;
$$;
