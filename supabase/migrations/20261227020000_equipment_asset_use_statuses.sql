-- Equipment assets: In Use, Personal Use, and In Merchant statuses.
-- Paste into the Supabase SQL editor. Safe to re-run.
-- Existing statuses stay valid. New values are stored as in_use, personal_use, and in_merchant.
--
-- To undo (first move any asset using a new status back to another status, or this fails):
--   alter table public.equipment_assets drop constraint if exists equipment_assets_status_check;
--   alter table public.equipment_assets
--     add constraint equipment_assets_status_check
--     check (status in ('available', 'reserved', 'rented', 'maintenance', 'damaged', 'lost', 'retired'));

alter table public.equipment_assets drop constraint if exists equipment_assets_status_check;
alter table public.equipment_assets
  add constraint equipment_assets_status_check
  check (status in (
    'available',
    'reserved',
    'rented',
    'in_use',
    'personal_use',
    'in_merchant',
    'maintenance',
    'damaged',
    'lost',
    'retired'
  ));
