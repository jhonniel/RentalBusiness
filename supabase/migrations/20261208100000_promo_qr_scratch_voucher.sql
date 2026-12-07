-- Promotion QR giveaway: hide the voucher code under a scratch card.
-- When on, the promotion page opens a popup and the visitor scratches it to see the voucher code.
-- Needs 20261207100000_promo_qr_codes.sql first. Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo: alter table public.promo_qr_codes drop column if exists scratch_voucher;

alter table public.promo_qr_codes
  add column if not exists scratch_voucher boolean not null default false;

comment on column public.promo_qr_codes.scratch_voucher is
  'Giveaway mode. True: the linked voucher code stays hidden until the visitor scratches the popup card. Has no effect without a voucher.';
