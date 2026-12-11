-- Remember when a booking line was priced during an equipment sale.
-- Used for the SALE badge on rentals and the Promo Sale dashboard.
-- Safe to re-run. Paste after the sale price SQL files.

alter table public.rental_items
  add column if not exists booked_on_sale boolean not null default false;

comment on column public.rental_items.booked_on_sale is
  'True when this line was charged the sale daily or hourly price at booking time. Kept for history after the sale ends.';

create index if not exists rental_items_booked_on_sale_idx
  on public.rental_items (booked_on_sale)
  where booked_on_sale = true;

-- Best-effort backfill for lines that still match the current sale price.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'products' and column_name = 'sale_daily_price'
  ) then
    update public.rental_items ri
    set booked_on_sale = true
    from public.products p
    where ri.product_id = p.id
      and ri.booked_on_sale = false
      and coalesce(ri.billing_unit, 'day') <> 'hour'
      and p.sale_daily_price is not null
      and ri.daily_price = p.sale_daily_price
      and ri.daily_price < p.daily_price;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'products' and column_name = 'sale_hourly_price'
  ) then
    update public.rental_items ri
    set booked_on_sale = true
    from public.products p
    where ri.product_id = p.id
      and ri.booked_on_sale = false
      and ri.billing_unit = 'hour'
      and p.sale_hourly_price is not null
      and ri.hourly_price is not null
      and ri.hourly_price = p.sale_hourly_price
      and p.hourly_price is not null
      and ri.hourly_price < p.hourly_price;
  end if;
end $$;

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
