# Supabase

Apply migrations in order, then seed only in development.

## Migrations

1. `20260913170000_profiles_and_rls.sql` — identity
2. `20260913180000_phase2_core_schema.sql` — catalog, rentals, finance, platform
3. `20260913180001_phase2_rls.sql` — row level security
4. `20260913180002_phase2_storage.sql` — storage buckets
5. Later phase files through `20260913300000_site_maintenance.sql` — availability, rental, waiver, payment, receipt, hardening, admin QR payment methods, availability calendar, privacy-policy acknowledgments, Terms & Conditions acknowledgments, Google OAuth profile names, existing-account policy versions, rental identity documents, and the public maintenance page

Development seed (never production):

```bash
# After migrations
psql "$DATABASE_URL" -f supabase/seed.sql
```

Or paste `supabase/seed.sql` into a development SQL editor.

## Auth configuration

1. Enable email confirmations for production.
2. Add redirect URLs:
   - `http://localhost:3000/confirm`
   - `{NUXT_PUBLIC_SITE_URL}/confirm`
3. Set the site URL to `NUXT_PUBLIC_SITE_URL`.
4. Enable the Google provider when ready. Authorized redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`. Keep Client ID and Client Secret in the Supabase dashboard only.

## Development admin

`supabase/seed.sql` (and `supabase/seed-admin.sql`) create a confirmed admin for local use only:

| Email | Password |
| --- | --- |
| `admin@jryrentals.local` | `JryAdmin!dev` |

Sign in at `/login`. The app checks `profiles.role` and opens the operations console for administrators. Never run this seed against production.

To promote a different account, use **Customers → Make admin** in the operations console. That calls `promote_profile_to_admin(uuid)` through the admin API. Do not `update` `role` from the client — `prevent_profile_privilege_escalation` blocks that unless the trusted function sets `app.allow_role_change`.

Apply `20261005100000_rental_waiver_invites.sql` before using **Continue form** or sending a guest waiver link. That table is service-role only and stores a token hash, never the raw token.

Apply `20261005110000_rental_pickup_return_times.sql` so rentals store pickup and return instants. Return is the same clock time as pickup on the return date.

Apply `20261006000000_rental_period_days.sql` so saved totals use that 24-hour length. Pickup on 5 Oct at 2:00 PM and return on 6 Oct at 2:00 PM is 1 day. The migration also reprices existing rental lines.

Apply `20261010000000_long_stay_less.sql`, then `20261010010000_long_stay_less_days.sql`. Each product stores a less amount per day and the number of days that turn it on. A booking that reaches that length subtracts the less times the days and the quantity. A zero less turns it off. The deposit is unchanged. Then apply `20261012000000_quote_rental_line_unique.sql` so only one `quote_rental_line` function remains. Two overloads make every rental item insert fail.

Apply `20261013000000_waiver_v1_2_late_fee.sql` to publish `JRY-WAIVER-v1.2`. A late return under 6 hours is ₱300, 6 hours up to 12 hours is half a day of the rented item, and more than 12 hours is charged as 1 day of rent. Signed v1.0 and v1.1 copies stay unchanged.

Apply `20261013010000_commissioner_role.sql` to add the commissioner role, a per-day commission on each product, and commission expenses. Paste it before using commissioner bookings or opening rentals, because rental reads include the new commissioner link.

Apply `20261227150000_login_attempt_lock.sql` so failed password sign-in locks are stored in `login_attempts`. Five failed attempts for the same email lock that sign-in for 5 minutes. The table stores a hash of the email only. Until that SQL is pasted, sign-in still works and the lock stays in server memory.

Apply `20261227160000_landing_popup_ads.sql` so Admin → Advertise can keep many landing ads with image, title, text, and an optional link. Until that SQL is pasted, the landing page still loads and the popup stays hidden. If an earlier one-ad copy of that file was already pasted, also apply `20261227170000_landing_popup_ads_many.sql`. Apply `20261227180000_landing_popup_ads_link.sql` so Advertise can save a Read more link. Apply `20261227190000_landing_popup_ads_images.sql` so one advertise can keep several photos. Until that images file is pasted, each ad can still keep one image.

Do not hard-code admin emails in the application.

## Availability

Use `public.product_booked_quantity(product_id, starts_on, ends_on)` for overlap-aware stock. Do not compare against `products.quantity` alone. Use `public.product_occupying_ranges` for calendar days that should be unselectable.
