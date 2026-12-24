-- Each scheduled daily sale can have its own storefront badge text.
-- Null or blank means the default label "Sale".
-- Existing daily sales copy the product sale badge when that column is present.
--
-- Paste into the Supabase SQL editor after 20261223190000_product_daily_sales.sql.
-- Safe to re-run.
--
-- To undo:
--   alter table public.product_daily_sales drop constraint if exists product_daily_sales_badge_len_check;
--   alter table public.product_daily_sales drop column if exists sale_badge;

alter table public.product_daily_sales
  add column if not exists sale_badge text;

alter table public.product_daily_sales
  drop constraint if exists product_daily_sales_badge_len_check;

alter table public.product_daily_sales
  add constraint product_daily_sales_badge_len_check
  check (sale_badge is null or char_length(btrim(sale_badge)) between 1 and 24);

comment on column public.product_daily_sales.sale_badge is
  'Optional storefront badge label for this daily sale. Null uses Sale.';

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'products'
      and column_name = 'sale_badge'
  ) then
    update public.product_daily_sales s
    set sale_badge = nullif(btrim(p.sale_badge), '')
    from public.products p
    where s.product_id = p.id
      and s.sale_badge is null
      and nullif(btrim(p.sale_badge), '') is not null;
  end if;
end
$$;
