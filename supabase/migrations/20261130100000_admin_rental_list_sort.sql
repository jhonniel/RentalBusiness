-- Admin Rentals list order: pending → ongoing/active → completed → cancelled.
-- Pending + ongoing/active: oldest created_at first. Completed + cancelled: newest first.
-- Paste into the Supabase SQL editor. Safe to re-run.

alter table public.rental_requests
  add column if not exists admin_sort_bucket smallint
    generated always as (
      case
        when status in ('draft', 'pending', 'awaiting_payment') then 1
        when status in ('paid', 'approved', 'ready_for_pickup', 'active', 'overdue') then 2
        when status in ('returned', 'completed') then 3
        when status in ('cancelled', 'rejected') then 4
        else 5
      end
    ) stored;

alter table public.rental_requests
  add column if not exists admin_sort_oldest_first timestamptz
    generated always as (
      case
        when status in ('draft', 'pending', 'awaiting_payment', 'paid', 'approved', 'ready_for_pickup', 'active', 'overdue')
          then created_at
        else null
      end
    ) stored;

alter table public.rental_requests
  add column if not exists admin_sort_newest_first timestamptz
    generated always as (
      case
        when status in ('returned', 'completed', 'cancelled', 'rejected')
          then created_at
        else null
      end
    ) stored;

create index if not exists rental_requests_admin_list_sort_idx
  on public.rental_requests (
    admin_sort_bucket,
    admin_sort_oldest_first nulls last,
    admin_sort_newest_first desc nulls last,
    id
  );

comment on column public.rental_requests.admin_sort_bucket is
  'Admin Rentals list bucket: 1 pending, 2 ongoing/active, 3 completed, 4 cancelled.';
comment on column public.rental_requests.admin_sort_oldest_first is
  'created_at for pending/ongoing rows so the admin list can sort oldest first.';
comment on column public.rental_requests.admin_sort_newest_first is
  'created_at for completed/cancelled rows so the admin list can sort newest first.';
