-- Unique customer invite codes. Paste into the Supabase SQL editor. Safe to re-run.
-- Apply after 20261225150000_customer_referrals.sql.

update public.profiles
set invite_code = upper(btrim(invite_code))
where invite_code is not null
  and invite_code <> upper(btrim(invite_code));

do $$
begin
  if exists (
    select 1
    from public.profiles
    where invite_code is not null
    group by upper(invite_code)
    having count(*) > 1
  ) then
    raise exception 'Duplicate invite codes must be fixed before unique invite codes can be enforced.';
  end if;
end $$;

create unique index if not exists profiles_invite_code_upper_uidx
  on public.profiles (upper(invite_code))
  where invite_code is not null;

create or replace function public.protect_unique_invite_code()
returns trigger
language plpgsql
as $$
begin
  if new.invite_code is not null then
    new.invite_code := upper(btrim(new.invite_code));
    if new.invite_code = '' then
      new.invite_code := null;
    end if;
  end if;

  if new.invite_code is not null and exists (
    select 1
    from public.profiles
    where id <> coalesce(new.id, -1)
      and (
        upper(invite_code) = new.invite_code
        or upper(referral_code) = new.invite_code
      )
  ) then
    raise exception 'Invite code must be unique.';
  end if;

  if new.referral_code is not null and exists (
    select 1
    from public.profiles
    where id <> coalesce(new.id, -1)
      and upper(invite_code) = upper(new.referral_code)
  ) then
    raise exception 'Invite code must be unique.';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_protect_unique_invite_code on public.profiles;
create trigger profiles_protect_unique_invite_code
before insert or update of invite_code, referral_code
on public.profiles
for each row
execute function public.protect_unique_invite_code();

comment on function public.protect_unique_invite_code() is
  'Keeps customer invite codes unique and distinct from commissioner booking codes.';
