-- Optional commissioner on a promotion QR.
-- When a visitor books with a voucher from that promotion, the booking is recorded to this commissioner.
-- Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo: alter table public.promo_qr_codes drop column if exists commissioner_id;

alter table public.promo_qr_codes
  add column if not exists commissioner_id bigint references public.profiles (id) on delete set null;

create index if not exists promo_qr_codes_commissioner_idx
  on public.promo_qr_codes (commissioner_id)
  where commissioner_id is not null;

comment on column public.promo_qr_codes.commissioner_id is
  'Optional commissioner credited when a booking uses a voucher from this promotion QR.';
