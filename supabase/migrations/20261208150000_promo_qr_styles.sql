-- Promotion QR: eight more page styles.
--
-- Adds Aesthetic, Modern, Pixel, Coffee, Y2K, Art, Christmas, and Indie to the styles an admin can choose for a promotion page.
-- Only the list of allowed values changes; existing promotions keep the style they have.
--
-- Needs 20261207100000_promo_qr_codes.sql first. Paste into the Supabase SQL editor. Safe to re-run:
-- if you pasted an earlier version of this file (without Indie), paste it again.
--
-- To undo (first switch any promotion using a new style back to another one, or this fails):
--   alter table public.promo_qr_codes drop constraint if exists promo_qr_codes_theme_check;
--   alter table public.promo_qr_codes
--     add constraint promo_qr_codes_theme_check check (theme in ('clean', 'bold', 'night', 'poster'));

alter table public.promo_qr_codes drop constraint if exists promo_qr_codes_theme_check;
alter table public.promo_qr_codes
  add constraint promo_qr_codes_theme_check
  check (theme in ('clean', 'bold', 'night', 'poster', 'aesthetic', 'modern', 'pixel', 'coffee', 'y2k', 'art', 'christmas', 'indie'));
