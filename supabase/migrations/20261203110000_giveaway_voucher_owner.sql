-- Bind giveaway vouchers to the winning account, and allow only one claimed
-- Social QR giveaway win per profile. Safe to re-run.

alter table public.vouchers
  add column if not exists owner_profile_id bigint references public.profiles (id);

create index if not exists vouchers_owner_profile_id_idx
  on public.vouchers (owner_profile_id)
  where owner_profile_id is not null;

comment on column public.vouchers.owner_profile_id is
  'When set, only this customer profile may redeem the voucher (giveaway / personal prizes).';

-- One claimed Social QR giveaway prize per account.
drop index if exists public.social_giveaway_wins_one_claimed_per_profile_idx;
create unique index if not exists social_giveaway_wins_one_claimed_per_profile_idx
  on public.social_giveaway_wins (profile_id)
  where status = 'claimed' and profile_id is not null;
