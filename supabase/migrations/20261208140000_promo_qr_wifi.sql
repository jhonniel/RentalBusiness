-- Promotion QR: a "Join Wi-Fi" button on the promotion page.
--
-- The admin can put the shop's guest Wi-Fi on a promotion: network name, kind of security, and password.
-- The page then shows a Join Wi-Fi button that opens the network name, the password with a Copy button,
-- and a Wi-Fi QR code. A web page cannot connect a phone by itself; the visitor joins from their
-- phone's Wi-Fi settings, or by scanning the QR with another phone.
--
-- The password is shown to everyone who opens the promotion link, so use a guest network only.
-- It is stored as plain text because the page has to show it. Only admins can read the table;
-- the public page is served by the server and only while the promotion is active.
--
-- Needs 20261207100000_promo_qr_codes.sql first. Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo:
--   alter table public.promo_qr_codes
--     drop column if exists wifi_ssid,
--     drop column if exists wifi_password,
--     drop column if exists wifi_security;

alter table public.promo_qr_codes
  add column if not exists wifi_ssid text,
  add column if not exists wifi_password text,
  add column if not exists wifi_security text not null default 'wpa';

alter table public.promo_qr_codes drop constraint if exists promo_qr_codes_wifi_ssid_check;
alter table public.promo_qr_codes
  add constraint promo_qr_codes_wifi_ssid_check
  check (wifi_ssid is null or octet_length(wifi_ssid) between 1 and 32);

alter table public.promo_qr_codes drop constraint if exists promo_qr_codes_wifi_password_check;
alter table public.promo_qr_codes
  add constraint promo_qr_codes_wifi_password_check
  check (wifi_password is null or char_length(wifi_password) between 1 and 63);

alter table public.promo_qr_codes drop constraint if exists promo_qr_codes_wifi_security_check;
alter table public.promo_qr_codes
  add constraint promo_qr_codes_wifi_security_check
  check (wifi_security in ('wpa', 'wep', 'open'));

-- No network: no password. An open network has no password; any other kind needs one.
alter table public.promo_qr_codes drop constraint if exists promo_qr_codes_wifi_pair_check;
alter table public.promo_qr_codes
  add constraint promo_qr_codes_wifi_pair_check
  check (
    case
      when wifi_ssid is null then wifi_password is null
      when wifi_security = 'open' then wifi_password is null
      else wifi_password is not null
    end
  );

comment on column public.promo_qr_codes.wifi_ssid is
  'Wi-Fi network name for the Join Wi-Fi button on the promotion page. Null: no button.';
comment on column public.promo_qr_codes.wifi_password is
  'Wi-Fi password, shown to everyone who opens the active promotion page. Guest networks only. Null for an open network.';
comment on column public.promo_qr_codes.wifi_security is
  'wpa (WPA, WPA2, WPA3), wep, or open (no password). Only used when wifi_ssid is set.';
