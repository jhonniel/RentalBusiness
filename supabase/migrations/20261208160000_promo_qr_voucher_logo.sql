-- Promotion QR: optional voucher logo and voucher ticket text (separate from the page image).
--
-- On the voucher ticket teaser before the code is revealed:
--   - voucher_logo_storage_path shows a logo when set
--   - otherwise voucher_label shows (admin text; blank falls back to the shop name + "voucher")
-- Stored in the public social-ad-images bucket under promo-qr/{uuid}/voucher-logo/.
--
-- Needs 20261207100000_promo_qr_codes.sql first. Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo:
--   alter table public.promo_qr_codes drop column if exists voucher_logo_storage_path;
--   alter table public.promo_qr_codes drop column if exists voucher_label;

alter table public.promo_qr_codes
  add column if not exists voucher_logo_storage_path text;

alter table public.promo_qr_codes
  add column if not exists voucher_label text;
