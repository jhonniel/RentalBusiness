-- Storefront sale badge text per product (catalog card / product page).
-- Null or blank means the default label "Sale".
--
-- Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo:
--   alter table public.products drop constraint if exists products_sale_badge_len_check;
--   alter table public.products drop column if exists sale_badge;

alter table public.products
  add column if not exists sale_badge text;

alter table public.products
  drop constraint if exists products_sale_badge_len_check;

alter table public.products
  add constraint products_sale_badge_len_check
  check (sale_badge is null or char_length(btrim(sale_badge)) between 1 and 24);

comment on column public.products.sale_badge is
  'Optional storefront badge label while a daily or hourly sale is on. Null uses Sale.';
