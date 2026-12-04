-- Landing showcase visibility for submitted feedback.
-- Default is show (hide_from_landing = false). Admins may hide individual answers
-- without unlocking the rest of a submitted row.

alter table public.rental_feedback_requests
  add column if not exists hide_from_landing boolean not null default false;

comment on column public.rental_feedback_requests.hide_from_landing is
  'When true, this submitted answer is hidden from the public landing showcase. Default false (shown).';

create index if not exists rental_feedback_requests_landing_idx
  on public.rental_feedback_requests (hide_from_landing, submitted_at desc)
  where submitted_at is not null;

create or replace function public.lock_submitted_feedback()
returns trigger
language plpgsql
as $$
begin
  if old.submitted_at is not null then
    -- Allow admin landing visibility toggles after submission.
    if (to_jsonb(new) - 'hide_from_landing') = (to_jsonb(old) - 'hide_from_landing') then
      return new;
    end if;
    raise exception 'This feedback was already submitted and cannot be changed.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
