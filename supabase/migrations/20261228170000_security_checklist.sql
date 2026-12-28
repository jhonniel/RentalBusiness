-- Security checklist hardening.
-- Deploy the matching app code before pasting this file. Older app versions read these columns with the visitor session.
-- Safe to re-run.
--
-- products and rental_requests now use column-level read grants. A column added to either table later
-- must be granted to anon/authenticated in that migration if visitors or customers need to read it.

-- Internal commission and admin note columns are readable only by the server.
do $$
declare
  product_columns text;
  rental_columns text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into product_columns
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'products'
    and column_name <> 'commission_per_day';

  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into rental_columns
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'rental_requests'
    and column_name not in ('admin_notes', 'commission_per_day', 'commission_amount');

  revoke select on public.products from anon, authenticated;
  execute format('grant select (%s) on public.products to anon, authenticated', product_columns);

  revoke select on public.rental_requests from anon, authenticated;
  execute format('grant select (%s) on public.rental_requests to authenticated', rental_columns);
end $$;

grant select on public.products to service_role;
grant select on public.rental_requests to service_role;

-- Booking history notes can include commission amounts. Only the server reads them.
revoke select on public.rental_status_history from anon, authenticated;
drop policy if exists rental_status_history_select_own on public.rental_status_history;
grant select on public.rental_status_history to service_role;

-- Profile changes go through the server, which validates names and records the current policy versions.
revoke update on public.profiles from anon, authenticated;
revoke update (
  first_name,
  last_name,
  phone,
  privacy_policy_version,
  privacy_accepted_at,
  terms_version,
  terms_accepted_at,
  marketing_opt_in,
  marketing_opted_at,
  updated_at
) on public.profiles from authenticated;
drop policy if exists profiles_update_own on public.profiles;
grant select, update on public.profiles to service_role;

-- Deleted accounts lose database access even while an old session token is still valid.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where user_id = auth.uid()
      and role = 'admin'
      and deleted_at is null
  );
$$;

create or replace function public.current_profile_id()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.profiles
  where user_id = auth.uid()
    and deleted_at is null;
$$;

-- Rate limits shared by every server instance. Keys are stored as hashes only.
create table if not exists public.rate_limit_buckets (
  key_hash text primary key,
  hits integer not null default 1,
  reset_at timestamptz not null,
  constraint rate_limit_buckets_key_hash_check check (key_hash ~ '^[a-f0-9]{64}$'),
  constraint rate_limit_buckets_hits_check check (hits >= 0)
);

create index if not exists rate_limit_buckets_reset_at_idx on public.rate_limit_buckets (reset_at);

alter table public.rate_limit_buckets enable row level security;
alter table public.rate_limit_buckets force row level security;

revoke all on public.rate_limit_buckets from anon, authenticated, public, service_role;
grant select, insert, update, delete on public.rate_limit_buckets to service_role;

create or replace function public.consume_rate_limit(p_key_hash text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hits integer;
begin
  if p_limit < 1 or p_window_seconds < 1 then
    raise exception 'invalid rate limit';
  end if;

  insert into public.rate_limit_buckets as bucket (key_hash, hits, reset_at)
  values (p_key_hash, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key_hash) do update
  set hits = case when bucket.reset_at <= now() then 1 else least(bucket.hits + 1, p_limit + 1) end,
      reset_at = case when bucket.reset_at <= now() then now() + make_interval(secs => p_window_seconds) else bucket.reset_at end
  returning hits into v_hits;

  if random() < 0.01 then
    delete from public.rate_limit_buckets where reset_at < now() - interval '1 hour';
  end if;

  return v_hits <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
