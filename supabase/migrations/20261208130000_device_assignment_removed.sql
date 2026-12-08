-- Registered devices: mark a device that an admin took off a booking.
--
-- A booking's device record should list the devices that were really bound to it. Until now a device
-- that was put on a booking by mistake, or swapped for another unit, stayed listed on that booking.
-- `removed_at` marks those rows. Nothing is deleted: the row and the audit log stay on file.
--
--   released_at set, removed_at null  -> the booking ended (completed, cancelled, or return time passed):
--                                        the device stays on the booking as a record.
--   removed_at set                    -> an admin took the device off the booking: it is no longer
--                                        listed on the booking, and no longer counted as a use.
--
-- Needs 20261125100000_registered_devices.sql first. Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo: alter table public.rental_asset_assignments drop column if exists removed_at;

alter table public.rental_asset_assignments
  add column if not exists removed_at timestamptz;

comment on column public.rental_asset_assignments.removed_at is
  'Set when an admin took the device off the booking (wrong unit or a swap). Null for devices that stayed until the booking ended.';

-- Devices an admin took off a booking by hand before this change. The audit log has one
-- `device.release` entry for each of them; releases made by the system have none.
update public.rental_asset_assignments a
set removed_at = a.released_at
where a.removed_at is null
  and a.released_at is not null
  and exists (
    select 1
    from public.audit_logs l
    where l.action = 'device.release'
      and l.entity = 'rental_asset_assignments'
      and l.entity_id = a.uuid::text
  );
