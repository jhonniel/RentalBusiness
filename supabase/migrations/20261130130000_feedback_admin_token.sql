-- Let admins view/copy an open feedback link again without creating a new one.
-- Public verification still uses token_hash. The raw token is service-role only.
-- Paste into the Supabase SQL editor. Safe to re-run.

alter table public.rental_feedback_requests
  add column if not exists token text;

alter table public.rental_feedback_requests
  drop constraint if exists rental_feedback_requests_token_check;

alter table public.rental_feedback_requests
  add constraint rental_feedback_requests_token_check
  check (token is null or (char_length(token) >= 20 and char_length(token) <= 200));

comment on column public.rental_feedback_requests.token is
  'Raw feedback link token for admin copy/resend. Public APIs still verify with token_hash. Null on older rows.';
