-- Promotion QR: four seasonal page styles.
--
-- Adds Valentine, Easter, Halloween, and Summer to the styles an admin can choose.
-- Only the list of allowed values changes; existing promotions keep the style they have.
--
-- Needs 20261207100000_promo_qr_codes.sql first. Paste into the Supabase SQL editor. Safe to re-run.
-- This list also keeps every earlier style (Aesthetic through Indie).
--
-- To undo (first switch any promotion using a seasonal style back to another one, or this fails):
--   alter table public.promo_qr_codes drop constraint if exists promo_qr_codes_theme_check;
--   alter table public.promo_qr_codes
--     add constraint promo_qr_codes_theme_check
--     check (theme in ('clean', 'bold', 'night', 'poster', 'aesthetic', 'modern', 'pixel', 'coffee', 'y2k', 'art', 'christmas', 'indie'));

alter table public.promo_qr_codes drop constraint if exists promo_qr_codes_theme_check;
alter table public.promo_qr_codes
  add constraint promo_qr_codes_theme_check
  check (theme in (
    'clean', 'bold', 'night', 'poster',
    'aesthetic', 'modern', 'pixel', 'coffee', 'y2k', 'art', 'christmas', 'indie',
    'valentine', 'easter', 'halloween', 'summer'
  ));
