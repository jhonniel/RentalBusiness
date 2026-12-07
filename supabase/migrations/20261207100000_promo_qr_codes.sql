-- Promotion QR codes for Admin → Social Media.
-- Each row is one printed QR: its `code` (and so its link /promo/[code]) never changes.
-- Admins create a new row for the next promotion or switch an old one off; rows are never deleted.
-- The page content and style (theme, accent color, alignment, button shape) are the admin's choice.
-- Promo images reuse the public social-ad-images bucket under promo-qr/.
-- Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo: drop table if exists public.promo_qr_codes;
--          drop function if exists public.promo_qr_codes_keep_code();

create table if not exists public.promo_qr_codes (
  id bigint generated always as identity primary key,
  uuid uuid not null default gen_random_uuid(),
  code text not null,
  name text not null,
  badge text,
  headline text not null,
  message text,
  highlights text[] not null default '{}',
  image_storage_path text,
  button_label text,
  button_url text,
  voucher_id bigint references public.vouchers (id) on delete set null,
  theme text not null default 'clean',
  accent_color text not null default '#12201a',
  text_align text not null default 'center',
  button_shape text not null default 'pill',
  show_social_links boolean not null default false,
  is_active boolean not null default true,
  disabled_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint promo_qr_codes_uuid_unique unique (uuid),
  constraint promo_qr_codes_code_unique unique (code),
  constraint promo_qr_codes_code_check check (code ~ '^jry-[a-z0-9]{8,16}$'),
  constraint promo_qr_codes_name_check check (char_length(name) between 1 and 80),
  constraint promo_qr_codes_badge_check check (badge is null or char_length(badge) <= 40),
  constraint promo_qr_codes_headline_check check (char_length(headline) between 1 and 120),
  constraint promo_qr_codes_message_check check (message is null or char_length(message) <= 600),
  constraint promo_qr_codes_highlights_check check (coalesce(array_length(highlights, 1), 0) <= 6),
  constraint promo_qr_codes_button_label_check check (button_label is null or char_length(button_label) between 1 and 40),
  constraint promo_qr_codes_button_url_check check (
    button_url is null
    or (
      char_length(button_url) between 1 and 500
      and (button_url ~* '^https?://' or button_url ~ '^/[^/\\]')
    )
  ),
  constraint promo_qr_codes_button_pair_check check ((button_label is null) = (button_url is null)),
  constraint promo_qr_codes_theme_check check (theme in ('clean', 'bold', 'night', 'poster')),
  constraint promo_qr_codes_accent_color_check check (accent_color ~* '^#[0-9A-Fa-f]{6}$'),
  constraint promo_qr_codes_text_align_check check (text_align in ('center', 'left')),
  constraint promo_qr_codes_button_shape_check check (button_shape in ('pill', 'rounded', 'square'))
);

create index if not exists promo_qr_codes_created_idx
  on public.promo_qr_codes (created_at desc);

create index if not exists promo_qr_codes_voucher_idx
  on public.promo_qr_codes (voucher_id)
  where voucher_id is not null;

drop trigger if exists promo_qr_codes_set_updated_at on public.promo_qr_codes;
create trigger promo_qr_codes_set_updated_at
before update on public.promo_qr_codes
for each row execute function public.set_updated_at();

-- A printed QR must keep working, so the code can never be changed once the row exists.
create or replace function public.promo_qr_codes_keep_code()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.code is distinct from old.code then
    raise exception 'A promotion QR code is permanent and cannot be changed.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists promo_qr_codes_keep_code on public.promo_qr_codes;
create trigger promo_qr_codes_keep_code
before update on public.promo_qr_codes
for each row execute function public.promo_qr_codes_keep_code();

alter table public.promo_qr_codes enable row level security;
alter table public.promo_qr_codes force row level security;

-- No delete grant: a promotion QR is switched off, never removed.
-- Only admins read the table directly. The public page is served by the server (service role),
-- which leaves out the admin-only name and never shows a disabled promotion.
revoke all on public.promo_qr_codes from anon, authenticated, public;
grant select, insert, update on public.promo_qr_codes to authenticated;
grant select, insert, update on public.promo_qr_codes to service_role;

drop policy if exists promo_qr_codes_public_read on public.promo_qr_codes;
drop policy if exists promo_qr_codes_admin_read on public.promo_qr_codes;
create policy promo_qr_codes_admin_read
on public.promo_qr_codes for select
to authenticated
using (public.is_admin());

drop policy if exists promo_qr_codes_admin_insert on public.promo_qr_codes;
create policy promo_qr_codes_admin_insert
on public.promo_qr_codes for insert
to authenticated
with check (public.is_admin());

drop policy if exists promo_qr_codes_admin_update on public.promo_qr_codes;
create policy promo_qr_codes_admin_update
on public.promo_qr_codes for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

comment on table public.promo_qr_codes is
  'Permanent promotion QR codes from Admin → Social Media. Each code opens /promo/[code] with the content and style the admin chose. Disabled rows show "promotion ended".';
comment on column public.promo_qr_codes.code is
  'Public page code encoded in the printed QR. Never changes after insert.';
comment on column public.promo_qr_codes.name is
  'Admin-only label, for example where the QR is printed. Not shown to the public.';
