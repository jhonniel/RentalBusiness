-- Archive abandoned draft and pending bookings after 24 hours.
-- Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo:
--   drop policy if exists rental_requests_select_own on public.rental_requests;
--   create policy rental_requests_select_own
--   on public.rental_requests for select
--   to authenticated
--   using (customer_id = public.current_profile_id() or public.is_admin());
--   drop index if exists rental_requests_archived_at_idx;
--   alter table public.rental_requests drop column if exists archived_at;

alter table public.rental_requests
  add column if not exists archived_at timestamptz;

comment on column public.rental_requests.archived_at is
  'Set when a draft or pending booking is archived after 24 hours. Status becomes cancelled. Customers cannot read archived rows. Admins keep the record.';

create index if not exists rental_requests_archived_at_idx
  on public.rental_requests (archived_at)
  where archived_at is not null;

-- Hide archived bookings from the customer. Admins still see every row.
drop policy if exists rental_requests_select_own on public.rental_requests;
create policy rental_requests_select_own
on public.rental_requests for select
to authenticated
using (
  public.is_admin()
  or (
    customer_id = public.current_profile_id()
    and archived_at is null
  )
);

-- Existing cancelled requests that never reached confirmation stay hidden from the customer.
update public.rental_requests rr
set archived_at = coalesce(rr.updated_at, timezone('utc', now()))
where rr.status = 'cancelled'
  and rr.archived_at is null
  and not exists (
    select 1
    from public.rental_status_history h
    where h.rental_id = rr.id
      and h.to_status in (
        'awaiting_payment',
        'paid',
        'approved',
        'ready_for_pickup',
        'active',
        'overdue',
        'returned',
        'completed'
      )
  );
