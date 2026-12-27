-- Password sign-in lock after 5 failed attempts. The server stores a hash of the email only.
-- Paste into the Supabase SQL editor. Safe to re-run.
-- Until this file is pasted, sign-in still works and the same 5-attempt / 5-minute lock stays in server memory.
--
-- To undo: drop table if exists public.login_attempts;

create table if not exists public.login_attempts (
  email_hash text primary key,
  failed_count integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default timezone('utc', now()),
  constraint login_attempts_email_hash_check check (email_hash ~ '^[a-f0-9]{64}$'),
  constraint login_attempts_failed_count_check check (failed_count >= 0)
);

alter table public.login_attempts enable row level security;
alter table public.login_attempts force row level security;

revoke all on public.login_attempts from anon, authenticated, public, service_role;
grant select, insert, update, delete on public.login_attempts to service_role;
