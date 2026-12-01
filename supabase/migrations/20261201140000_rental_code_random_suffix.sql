-- Public rental booking codes keep JRY-YYYYMMDD-#####, but the last 5 digits are random
-- (not sequential) so codes are harder to guess. Paste into Supabase SQL editor. Safe to re-run.

create or replace function public.generate_rental_code()
returns text
language plpgsql
as $$
declare
  candidate text;
  attempt integer := 0;
begin
  loop
    attempt := attempt + 1;
    candidate := 'JRY-'
      || to_char(timezone('Asia/Manila', now()), 'YYYYMMDD')
      || '-'
      || lpad((floor(random() * 100000))::integer::text, 5, '0');

    exit when not exists (
      select 1
      from public.rental_requests
      where code = candidate
    );

    if attempt >= 32 then
      raise exception 'Could not allocate a unique rental booking code.';
    end if;
  end loop;

  return candidate;
end;
$$;

comment on function public.generate_rental_code() is
  'Public rental number JRY-YYYYMMDD-##### with a random 5-digit suffix (unique).';

comment on column public.rental_requests.code is
  'Public rental number (JRY-YYYYMMDD-#####). The last 5 digits are random for security.';
