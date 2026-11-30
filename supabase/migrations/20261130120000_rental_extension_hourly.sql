-- Hourly booking extensions: store billing unit / hours, allow same-day return bumps.
-- Paste into the Supabase SQL editor. Safe to re-run.

alter table public.rental_extensions
  add column if not exists billing_unit text not null default 'day',
  add column if not exists billed_hours integer;

alter table public.rental_extensions
  drop constraint if exists rental_extensions_billing_unit_check;

alter table public.rental_extensions
  add constraint rental_extensions_billing_unit_check
  check (billing_unit in ('day', 'hour'));

alter table public.rental_extensions
  drop constraint if exists rental_extensions_billed_hours_check;

alter table public.rental_extensions
  add constraint rental_extensions_billed_hours_check
  check (
    (billing_unit = 'day' and billed_hours is null)
    or (billing_unit = 'hour' and billed_hours between 1 and 24)
  );

alter table public.rental_extensions
  drop constraint if exists rental_extensions_dates_check;

alter table public.rental_extensions
  add constraint rental_extensions_dates_check
  check (
    ends_on >= previous_ends_on
    and return_at > coalesce(previous_return_at, return_at - interval '1 second')
  );

grant update (
  ends_on,
  return_at,
  total_amount,
  added_amount,
  note,
  edited_at,
  edited_by,
  billing_unit,
  billed_hours
) on public.rental_extensions to service_role;

comment on column public.rental_extensions.billing_unit is
  'How this extension was priced: day (calendar) or hour (hourly rate).';
comment on column public.rental_extensions.billed_hours is
  'Hours added when billing_unit is hour; null for day extensions.';
