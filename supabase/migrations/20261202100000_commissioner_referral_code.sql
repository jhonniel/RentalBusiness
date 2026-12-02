-- Short public booking codes for commissioners: /c/{referral_code}
-- Paste into Supabase SQL editor. Safe to re-run.

alter table public.profiles
  add column if not exists referral_code text;

comment on column public.profiles.referral_code is
  'Short public booking token for commissioners (/c/{code}). Null for non-commissioners.';

create unique index if not exists profiles_referral_code_uidx
  on public.profiles (referral_code)
  where referral_code is not null;

create or replace function public.generate_commissioner_referral_code()
returns text
language plpgsql
as $$
declare
  alphabet text := 'abcdefghjkmnpqrstuvwxyz23456789';
  body text := '';
  i integer;
begin
  for i in 1..6 loop
    body := body || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
  end loop;
  return body;
end;
$$;

comment on function public.generate_commissioner_referral_code() is
  'Six-character commissioner share code (no ambiguous characters).';

create or replace function public.allocate_commissioner_referral_code()
returns text
language plpgsql
as $$
declare
  candidate text;
  attempt integer := 0;
begin
  loop
    attempt := attempt + 1;
    candidate := public.generate_commissioner_referral_code();
    exit when not exists (
      select 1
      from public.profiles
      where referral_code = candidate
    );
    if attempt >= 32 then
      raise exception 'Could not allocate a unique commissioner referral_code.';
    end if;
  end loop;
  return candidate;
end;
$$;

create or replace function public.promote_profile_to_commissioner(p_profile_uuid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_role text;
  next_code text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not authorized';
  end if;

  select role into target_role
  from public.profiles
  where uuid = p_profile_uuid
  for update;

  if target_role is null then
    raise exception 'profile not found';
  end if;

  if target_role is distinct from 'customer' then
    raise exception 'only a customer can become a commissioner';
  end if;

  next_code := public.allocate_commissioner_referral_code();

  perform set_config('app.allow_role_change', 'on', true);

  update public.profiles
  set
    role = 'commissioner',
    referral_code = coalesce(referral_code, next_code)
  where uuid = p_profile_uuid;
end;
$$;

revoke all on function public.promote_profile_to_commissioner(uuid) from public;
revoke all on function public.promote_profile_to_commissioner(uuid) from anon, authenticated;
grant execute on function public.promote_profile_to_commissioner(uuid) to service_role;

comment on function public.promote_profile_to_commissioner(uuid) is
  'Promotes a customer profile to commissioner and allocates a short referral_code. Callable only with the service-role key after requireAdmin.';

-- Backfill codes for existing commissioners.
do $$
declare
  row_id bigint;
  candidate text;
begin
  for row_id in
    select id
    from public.profiles
    where role = 'commissioner'
      and (referral_code is null or btrim(referral_code) = '')
      and deleted_at is null
  loop
    candidate := public.allocate_commissioner_referral_code();
    update public.profiles
    set referral_code = candidate
    where id = row_id;
  end loop;
end $$;
