# Phases

Build one phase at a time. The app must stay runnable after every phase. Do not start the next phase until the current one has no critical errors and the operator says to proceed.

## Phase 0 — Architecture (completed)

Project structure, documentation, environment, Supabase connection config, design system, public/admin/auth layouts, error handling, logging.

**Exit criteria:** typecheck, lint, tests, and `npm run dev` succeed. Met on 13 Sep 2026.

See the Phase 0 report in the project README and the conversation that completed this phase.

## Phase 1 — Authentication (completed)

Registration, login, logout, email verification, password reset, profile, admin role, `profiles` RLS.

Wait for: `Proceed to Phase 2`

## Phase 2 — Database (completed)

Normalized schema, FKs, indexes, constraints, RLS, policies, functions, development seed.

Wait for: `Proceed to Phase 3`

## Phase 3 — Product management (completed)

Admin product CRUD, categories, images, pricing, inventory, equipment assets.

Wait for: `Proceed to Phase 4`

## Phase 4 — Public catalog (completed)

Landing page, catalog, product details, search, filters. Admins can publish a kit as `coming_soon` so it appears with a Coming soon label and cannot be booked or given blocked dates until the status is `active`.

Wait for: `Proceed to Phase 5`

## Phase 5 — Availability engine (completed)

Overlap-aware availability. Tests for overlapping bookings, multi-unit stock, same-day rentals, cancellations, maintenance. Admins block dates from the operations Calendar so customers cannot book those days.

Wait for: `Proceed to Phase 6`

## Phase 6 — Rental flow (completed)

Dates, quantity, summary, customer details, rental creation, status `draft` / `pending`.

Wait for: `Proceed to Phase 7`

## Phase 7 — Waiver (completed)

Versioned waivers, digital acceptance, signature, audit trail. Current published text is `JRY-WAIVER-v1.2` (Equipment Rental Agreement & Liability Waiver). A late fee applies once equipment is not returned by the agreed return time: less than 6 hours is ₱300, 6 hours up to 12 hours is half a day of the rented item, and more than 12 hours is charged as 1 day of rent. It also states that the down payment is not refundable once the rental is booked. The equipment list on the waiver includes that kit’s deposit and replacement value. Older signed copies stay bound to the version accepted at the time (`JRY-WAIVER-v1.0` and `JRY-WAIVER-v1.1` remain frozen).

Wait for: `Proceed to Phase 8`

## Phase 8 — Payment (completed)

Provider-agnostic transactions, server verification, webhooks, statuses.

Wait for: `Proceed to Phase 9`

## Phase 9 — Receipts + email (completed)

Branded templates, receipts, confirmation and reminder emails.

Wait for: `Proceed to Phase 10`

## Phase 10 — Admin dashboard (completed)

KPIs, charts, sales, rentals, customers, most-rented products.

Wait for: `Proceed to Phase 11`

## Phase 11 — Expenses (completed)

One-time and recurring expenses, categories, occurrences.

Wait for: `Proceed to Phase 12`

## Phase 12 — Cron automation (completed)

Recurring expense generation, reminders, overdue detection. Idempotent and secret-protected.

Wait for: `Proceed to Phase 13`

## Phase 13 — Reporting (completed)

Sales, expense, profit, rental, inventory, utilization reports. CSV export.

Wait for: `Proceed to Phase 14`

## Phase 14 — Polish (completed)

Motion, loading/empty/error states, mobile, accessibility, SEO, performance.

Wait for: `Proceed to Phase 15`

## Phase 15 — Production hardening (completed)

Full security, RLS, payment, cron, env, Vercel, Supabase, and Resend SMTP review. All tests green.

Wait for: `Proceed to Phase 16`

## Phase 16 — Payment methods (completed)

Admin-configurable payment methods with QR image upload. Customers send the rental total to those bank or QR details. Methods do not confirm payment.

Current published Privacy Policy is `JRY-PRIVACY-v1.0` (RA 10173-oriented). Current Terms & Conditions are `JRY-TC-v1.0` and match the waiver: the down payment is not refundable once a rental is booked. Current Cookie Policy is `JRY-COOKIE-v1.1` (Google Tag Manager loads after Cookie Policy accept). Registration and Google finish-setup open Terms and Privacy in a modal; agreement is recorded only from I agree in that modal. Public `/terms`, `/privacy`, and `/cookies` pages stay for footer and SEO. Profile and waiver keep Terms, privacy acknowledgment, marketing opt-in, and the rental waiver as separate records.

Wait for: `Proceed to Phase 17`

## Phase 17 — Rental identity proof (completed)

Customers sign the waiver with name, email, and phone filled from their account. They then photograph a government ID and a selfie holding that ID in the browser. Administrators still upload those files. The request stays a draft until both are on file and the customer submits it. Files stay in `private-documents`. Admins review signed URLs on the rental and must confirm the booking before payment. A draft or submitted request stays reserved for 24 hours; if it is still a draft, or the shop does not confirm it, the request is archived and cancelled. The customer no longer sees it. Admin keeps the record labeled Archived. Payment is blocked until that confirmation, the waiver, and identity documents are present.

Admins generate voucher codes on `/admin/vouchers`. Customers enter a code on the rental or pay page before payment. The discount reduces the rental total, not the deposit hold. A ₱0 total after a voucher can be approved without a paid payment.

Administrators change their own name and password on `/admin/account`. They can promote a customer to a system admin or a commissioner from `/admin/customers`. Role still lives on `profiles.role`; clients never send it. A commissioner signs in at `/commissioner` and can book one piece of equipment for a client. The admin sets that equipment’s commission per day. The booking is recorded to the commissioner, created as `pending` so the shop still confirms it, and those dates stay blocked until an admin or that commissioner cancels it, or an admin deletes it. Only administrators can delete bookings. The commission is recorded as unclaimed once the booking is approved; unpaid extensions are not counted until an admin marks them paid. Administrators open Commissioners (below Customers) to see unclaimed commissions per commissioner and mark each one collected once it is paid out. A commissioner can also open Commissions on `/commissioner` to see their own unclaimed, collected, and waiting amounts.

Administrators can create a client booking on `/admin/rentals/new` with only the equipment and dates. Name, email, phone, and ID photos are optional. Creating the booking returns a waiver link to send. That draft belongs to the customer, or to a placeholder customer when no email was entered. They can also finish a customer draft on `/admin/rentals/[id]/continue` and send that same kind of link. After the waiver is signed, Save rental details books that draft as `pending` and holds the pickup and return dates. An administrator can still change a confirmed booking from that form. The status stays confirmed, and the new dates stay held. They can assign the booking to a commissioner so that commissioner earns the equipment’s commission, saved as a pending expense. That assignment stays available after the booking is confirmed, returned, or completed. The rental page also has Extend booking: the admin picks a later return date, sees the server-priced added amount, and saves it. Each extension is kept in an extension log with the old and new return, old and new rent, the added amount, a note, and who extended it. The customer opens `/waivers/sign/{uuid}?token=` without signing in. While the rental is still an unsigned draft, they can change the pickup date, return date, and pickup time. Before they can sign, they fill any missing first name, last name, email, and phone, and photograph a government ID and selfie when the shop did not upload them. Administrators upload those files from the rental; they do not use the camera. After it is signed, the agreement stays visible and the sign form is locked until an administrator changes the waiver status back to unsigned. The raw token is stored as a sha256 hash only.

## Phase 18 — Product add-ons catalog (completed)

Administrators manage a global paid add-on catalog on `/admin/addons` (name, unit price, stock quantity, bookable toggle, archive). They bind add-ons to kits on the product editor. Tables: `addons`, `product_addon_links`. Simple stock uses `addon_held_quantity` / `addon_available_quantity` (open rentals hold units; not date-windowed). Paste `supabase/migrations/20261121140000_product_addons.sql` in Supabase before editing.

## Phase 19 — Booking add-ons (completed)

Customers select linked, bookable, in-stock add-ons on `/rentals/new` (one of each via checkbox). Quote and create include add-on lines as a flat `unit_price × qty` for the whole booking (not per day). Deposit stays kit-only. Lines are stored on `rental_addon_items` and rolled into rental subtotal/total. Add-ons show on customer and admin rental detail and on acknowledgement receipts.

## Phase 20 — Admin continue add-ons (completed)

On `/admin/rentals/[id]/continue`, administrators can add or remove booking add-ons. Continue quote and save accept `addons`. The server replaces `rental_addon_items`, rolls totals, then runs the existing paid-payment balance sync so a paid booking shows unpaid balance or amount to refund until settled. Stock checks ignore this rental’s own holds so current lines can be kept.

Administrators can also attach add-ons when creating a booking on `/admin/rentals/new`. On create and continue, each selected line can keep the catalog price or be marked `complimentary: true` (no charge). Complimentary lines still hold stock. Customer quote/create reject `complimentary` and always use the catalog price.

## Phase 21 — Add-on reference images (completed)

Administrators upload an optional reference image per add-on on `/admin/addons`. Images live in the public `addon-images` bucket (`image_storage_path`). Lists show a small icon beside the name; tapping opens a modal for the full image. Paste `supabase/migrations/20261122130000_addon_images.sql` in Supabase.

## Phase 22 — Customer booking confirmation email (completed)

When an administrator confirms a `pending` booking (`POST /api/admin/rentals/[id]/confirm`), the customer receives a booking confirmation email. It lists booking number, equipment, quantity, duration (days or hours), from/to, plus Facebook, Instagram, the public website, and a link to the booking — no prices. Placeholder guest emails are not mailed. Failed sends are logged and do not undo the confirm.

When a booking first becomes `pending` (customer submit, admin continue after waiver, or commissioner create), the shop receives an email at `jryrentals@gmail.com` with booking number, customer name, days, from/to, and total amount. The customer also receives a “booking received” email with booking number, rental dates, and social links when a real email is on file.

## Phase 23 — Return thank-you + feedback email (completed)

When an administrator marks a rental done (`POST /api/admin/rentals/[id]/complete`), the customer receives a thank-you email that includes a fresh feedback link. The feedback request is created the same way as a manual send (reward eligible by default). Placeholder guest emails and failed sends do not undo finishing the rental. Admins may also finish early with `{ force: true }` before the return time (confirm on the rental detail page); deposit release, devices, commission, and thank-you email still run.

## Phase 24 — Social Media links + QR (completed)

Admin sidebar **Social Media** (below Settings) manages Linktree-style buttons (`label` + unique `url`). Public `/links/[code]` shows active buttons; `code` is a random unique token (regeneratable). The admin QR encodes that URL. Paste `supabase/migrations/20261124150000_social_links.sql` (and `20261124151000_social_links_unique_url.sql` if the table already existed) in Supabase.

## Phase 25 — System Health (completed)

Admin sidebar **System Health** (below Settings) shows live app/Supabase/database storage/file buckets/SMTP/maintenance/Vercel status for diagnosing outages. Paste `supabase/migrations/20261124160000_admin_database_health.sql` for database size tables. Secrets are never returned.

## Phase 26 — Social button colors + promo ads (completed)

Each Social Media button can override the page default color. Below the buttons, admins manage a promo carousel (`social_ads`): image and/or linked voucher, optional tap link, show/hide, reorder. Public `/links/[code]` rotates active slides and lets visitors copy voucher codes. Paste `supabase/migrations/20261124170000_social_button_color_and_ads.sql` (creates `social_ads` + public `social-ad-images` bucket + `social_links.button_color`).

## Phase 27 — Social button icons (completed)

Each Social Media button can show an optional Lucide icon beside the label. Admins pick from a curated list. Paste `supabase/migrations/20261124180000_social_link_icons.sql`.

## Phase 28 — First-time booker vouchers (completed)

Admins can mark a voucher **First-time bookers only**. Apply rejects customers whose account email already has booking history. Paste `supabase/migrations/20261125090000_voucher_first_time_only.sql`.

## Phase 29 — Registered Devices (completed)

Admin **Registered Devices** extends `equipment_assets` with permanent public QR codes (`/devices/[code]`), bag pin / Wi‑Fi / bag contents, and rental assignment via `rental_asset_assignments`. Assign from the devices page or rental detail. Public scan shows a locked preview; bag/Wi‑Fi unlock only after the customer enters the rental booking code that is actively assigned to that device. Bag contents override product accessories when present. Under the unlock box, active Social Media buttons appear as icon-only links (`GET /api/social-links`). Paste `supabase/migrations/20261125100000_registered_devices.sql`.

## Phase 30 — Settings main device QR (completed)

Admin **Settings** shows a printable **Main device QR** for `/devices/lookup`. Scanning opens a public page where the visitor enters a rental booking code; the server checks the booking is still active/ongoing (`isDeviceAssignmentHolding`), finds assigned registered devices, and returns the same bag / Wi‑Fi / bag contents view as a per-unit unlock. `POST /api/devices/lookup` is rate-limited 10/min/IP and returns a generic 403 when the booking is missing, finished, or unassigned. No new migration.

## Phase 31 — Admin hourly arrange + hour→day (completed)

On `/admin/rentals/[id]/continue`, admins arrange hourly bookings (pickup + hours) and may switch an hourly booking to daily billing when the customer asks (`billingUnit: 'day'`). Day → hour is not allowed; use an hourly extension on a daily booking instead. Active extensions must be cancelled before hour→day. No new migration.

## Phase 32 — Device lookup promotions (completed)

Admin **Settings → Main device QR** manages promo slides for `/devices/lookup` (`device_lookup_ads` + public `device-lookup-ad-images`). Carousel style matches Social Media promotions (image and/or title/subtitle, optional link, show/hide, reorder). Public `GET /api/devices/lookup/promos`. Paste `supabase/migrations/20261201120000_device_lookup_ads.sql`.

## Phase 51 — Custom storefront sale badge (completed)

Admins can set the red catalog badge text per product, for example Promo, Hot, or 20% off. Blank keeps `Sale`. Each daily sale has its own Sale badge text (`product_daily_sales.sale_badge`). The hourly sale uses `products.sale_badge` when no daily sale is on. Shown on product cards and the product page while a daily or hourly sale is on. Paste `supabase/migrations/20261213130000_product_sale_badge.sql` and `supabase/migrations/20261224160000_product_daily_sale_badge.sql`.

## Phase 50 — Main device QR page style (completed)

Admin **Settings → Main device QR** also picks a page style and accent color for `/devices/lookup` (same theme list as Promotion QR codes, including seasonal looks). Stored in `settings` key `device_lookup_page` as `{ theme, accentColor }` (default `night` / `#34d399`). Public `GET /api/devices/lookup/promos` and admin list return `theme` + `accentColor`; `PATCH /api/admin/device-lookup-ads/appearance` saves them. No new SQL — uses the existing `settings` table. Christmas snow follows the promo page rules (including reduced-motion hide); Valentine uses a heart card border only.

## Phase 33 — Random rental booking code suffix (completed)

`generate_rental_code()` still issues `JRY-YYYYMMDD-#####`, but the last 5 digits are random (0–99999, zero-padded) instead of `rental_code_seq`, with retries until unique. Existing codes are unchanged. Paste `supabase/migrations/20261201140000_rental_code_random_suffix.sql`.

## Phase 34 — Social QR Follow & win giveaway (completed)

Admin **Give Aways** controls a random voucher giveaway on `/links/[code]`: enable winners for the Manila day, win %, max winners/day (ceiling only — zero winners still possible), required social buttons (open + “I followed”), voucher pool. One draw per visitor/day. Wins stay pending until signup/claim mints a unique 1-use code bound to the winning account (`owner_profile_id`); one claimed prize per account; redeem only on that account. Unclaimed wins expire back to the pool. Paste `20261203100000_social_giveaway.sql` and `20261203110000_giveaway_voucher_owner.sql`.

## Phase 35 — Promotion QR codes (completed)

Admin **Social Media** gains **Promotion QR codes**: each promotion gets its own QR and public page `/promo/[code]`. The code is permanent (never rotated or deleted); the admin disables a QR when the promotion is over, turns it back on, or creates a new one, and can still edit what the page shows. Each page follows the admin's content (small label, headline, message, highlights, image, voucher, button, optional Social Media buttons) and style (Clean, Bold, Night, Poster, Aesthetic, Modern, Pixel, or Coffee theme, color, text alignment, button shape) with a live preview. QR codes can be copied, downloaded as PNG, or printed. Paste `supabase/migrations/20261207100000_promo_qr_codes.sql`.

Giveaway option: when a promotion has a voucher, the admin can switch on **scratch to reveal**. Scanning the QR then opens a popup with a scratch card; the voucher code shows only after it is scratched, with a reveal animation (card pop, gold rings and rays, letters landing one by one, confetti) that is skipped for visitors who prefer reduced motion. The popup shows the voucher as a coupon: a green stub with the discount, a notch on each side with a dashed tear line, and the code under the gold strip below. The discount ("5% OFF") is part of the surprise: the stub shows "? ? ?" and the page says only "Voucher code" until the code is revealed. For smooth scratching on phones, the coupon uses no shadow filter or mask around the foil, and the scratch card works out how much is rubbed away from the strokes themselves (`utils/scratch-coverage.ts`) instead of reading the foil's pixels back. The coupon swings down into place when the popup opens and a glint keeps crossing the stub (both also skipped for reduced motion). When the code is revealed, a short "ta-da" plays once (`public/sounds/voucher-tada.mp3`, served from the site itself, so the content security policy is unchanged). Phones only allow sound from a tap, so if the browser holds it back mid-scratch it plays when the finger lifts, or not at all if that takes longer than 1.5 seconds. It does not play when the voucher was already scratched earlier. Paste `supabase/migrations/20261208100000_promo_qr_scratch_voucher.sql`.

## Phase 36 — Promotion QR random voucher giveaway (completed)

A promotion QR can hold a **random giveaway** instead of one voucher: the admin picks several vouchers and sets the chance of each in percent (the chances must add up to 100%). Each person who scans gets one voucher at random and scratches the popup to see the code; scanning again shows the same voucher. Vouchers that are disabled, expired, or used up are skipped and the others share their chance.

Optional rule **Ask people to follow us first**: the admin chooses Social Media buttons; the visitor opens each one, and when they come back to the page the voucher is drawn and the scratch popup opens. The page cannot check that the visitor really followed, only that the buttons were opened.

The voucher is picked on the server (`POST /api/promo/[code]/giveaway`) and recorded in `promo_qr_draws`; giveaway voucher codes are never part of the page data. Paste `supabase/migrations/20261208110000_promo_qr_giveaway.sql` (it also adds the scratch column, so the earlier scratch SQL is not needed separately).

Feedback vouchers are for feedback only: the voucher set as the feedback thank-you, its `Feedback · …` codes, and personal giveaway prize codes cannot be chosen for a promotion (single voucher or random giveaway). The form does not list them and the server refuses them. A promotion saved before this rule keeps its voucher until it is edited.

Not in this phase: "no prize" outcomes. Counts of vouchers handed out came in Phase 38.

## Phase 37 — Search (SEO) on jryrentals.online (completed)

Search engines and shared links now get one address, `https://jryrentals.online`: canonical links, sharing tags, JSON-LD, `robots.txt`, and the sitemap use it even while `NUXT_PUBLIC_SITE_URL` still holds `jryrentals.vercel.app`, and `www.jryrentals.online` redirects to it. Page titles and descriptions name the equipment, that it is for rent, and Davao City (for example "Starlink Mini for Rent in Davao City"). Product data is marked as a rental with a price per day, sold by the shop. Pages reached only from a QR (`/links/[code]`, `/devices/[code]`, `/promo/[code]`) stay out of search results. The home page subtitle now says "in Davao City". A category with nothing to rent is `noindex` and is left out of the sitemap until it has a product. The About and FAQ titles say what the pages cover.

No database changes. Steps for Vercel, Supabase, Google Search Console, and Bing are in `docs/deployment.md` under "Domain and search engines".

Not in this phase: the shop's phone number and opening hours in the business data (they are not shown publicly on the site today), and a Google Business Profile, which is set up outside this app.

## Phase 38 — Promotion QR tracking (completed)

Admin → Social Media → **Your promotion QR codes** now shows, for each promotion: **visits** (how many times the page was opened, counting a person once per day), **people** (different visitors), and **vouchers given** by the random giveaway, with the count per voucher.

- Visits are reported by the page when it opens in a browser (`POST /api/promo/[code]/visit`) and stored in `promo_qr_visits`. Reloads on the same day and disabled promotions are not counted. A signed-in admin is counted like anyone else, so the shop's own test scan shows up (and matches the vouchers given, which always counted the admin's own draws). Link-preview robots do not run the page, so they are not counted either.
- Vouchers given are counted from `promo_qr_draws`, so vouchers handed out before this phase are included. A promotion with one fixed voucher shows the same code to everyone, so it has visits but no "given" number.
- Counting starts when `supabase/migrations/20261208120000_promo_qr_stats.sql` is pasted into the Supabase SQL editor; earlier visits were not recorded. Until then the list shows a hint instead of numbers and the public page works as before.
- The numbers are a guide: a visitor who clears browser data or scans on a second phone counts as a new person.

Not in this phase: charts, date ranges, and how many handed-out vouchers were later used on a booking.

## Phase 39 — Device record on a booking (completed)

The rental detail **Assigned devices** box used to list only the devices a booking holds at that moment, so a device disappeared from the booking as soon as it was released (when the booking is completed or cancelled, or when its return time passes). The box now also has **Device record**: every device that was on the booking, with when it was put on and when it was released, marked "Released". Released devices can be assigned to other bookings as before.

**Registered Devices** shows the other direction: selecting a device lists **Who used this device** — the customer, booking code, booking dates, and when the device was on that booking, five per page, newest first (`GET /api/admin/devices/[uuid]/history`). The entry of a booking that still holds the device is marked "Using now".

A booking lists only the devices that were bound to it. A device an admin takes off a booking by hand (**Remove** on the booking, or **Release** on Registered Devices) is marked removed: it leaves the booking's record, the device's list, and the usage count, and can be put back by assigning it again. A device that stays until the booking ends is released by the system and stays on the record. A released device that does not belong on a record can be removed there too. This needs `supabase/migrations/20261208130000_device_assignment_removed.sql` (one new nullable column; it also marks past hand removals found in the audit log); until it is pasted, removed devices keep showing.

Otherwise no rule changed: when a device is released, who can unlock its details, and stock counting are the same. Every assign already saves a row in `rental_asset_assignments` (device, booking, time), the booking gives the customer, and both lists are read from those rows.

## Phase 40 — Join Wi-Fi on a promotion QR (completed)

A promotion QR can carry the shop's guest Wi-Fi. In the promotion form (Admin → Social Media → Promotion QR codes) the admin switches on **Show a Join Wi-Fi button** and types the Wi-Fi name, the kind of Wi-Fi (with a password, old WEP, or no password), and the password.

- The promotion page then shows **Join our Wi-Fi** to everyone who opens it, under the promotion's own button. Tapping it opens a popup with the Wi-Fi name, the password with a **Copy password** button, three short steps, and a Wi-Fi QR code for joining with a second device. Nothing else happens on the tap: no voucher, no sign-up, no count.
- A web page cannot connect a phone to Wi-Fi by itself. The visitor copies the password and picks the network in their phone's Wi-Fi settings; a second phone or a laptop can scan the Wi-Fi QR with its camera and join in one tap.
- The password is public: anyone who opens the promotion link can read it, and the link can be passed on. The form says so and asks for a guest Wi-Fi. A disabled promotion shows nothing, as before.
- Needs `supabase/migrations/20261208140000_promo_qr_wifi.sql` (three new columns on `promo_qr_codes`). Until it is pasted the Wi-Fi switch is off with a note, and everything else about promotion QR codes works as before.
- The audit log records that a promotion's Wi-Fi was set or its password changed, never the password itself.

Code: `utils/wifi.ts` (kinds of Wi-Fi, password rules, the Wi-Fi QR text), `components/promo/PromoWifiJoin.vue` (button and popup, loaded only for promotions that have Wi-Fi), and the existing promotion flow (`promo-qr-validation.ts` → `promo-qr.service.ts` → `promo-qr.repository.ts`).

Not in this phase: counting who tapped the button, hiding the Wi-Fi behind a voucher or a follow rule, and changing the password on a schedule.

## Phase 41 — More promotion QR styles (completed)

The **Style** list of a promotion QR (Admin → Social Media → Promotion QR codes) gains eight looks next to Clean, Bold, Night, and Poster:

- **Aesthetic**: soft pastel page, frosted white card, elegant serif headline.
- **Modern**: dark gradient page, glass card, a button that glows in the promotion color.
- **Pixel**: retro 8-bit page with a grid, thick square borders, hard shadows, a pixel font, bevelled square buttons that press down when tapped, square tick boxes, and square corners everywhere.
- **Coffee**: warm cream paper, espresso brown writing, a cafe-menu serif.
- **Y2K**: pink, lilac and cyan page with little sparkles, a card with a pink-to-cyan edge, glossy buttons with a glow, and an early-2000s tech headline font (Orbitron) over a rounded body font (Nunito).
- **Art**: gallery paper with paint splashes, a card like a framed print with a flat offset shadow, and a marker headline (Permanent Marker).
- **Christmas**: mint page with live falling snow (hidden when the visitor prefers reduced motion), a card with a red and white candy-cane edge and a row of snowflakes on top, a gift icon for each highlight, and a festive headline (Mountains of Christmas).
- **Indie** (underground analog zine): photocopied paper with film grain on the page and the card, a sheet pinned a little crooked with a strip of tape on top, an ink-stamp badge, typewriter text (Special Elite headline, Courier Prime body), asterisk bullets, hard-shadow buttons that press in, and ink red as the signature color.

Each style keeps the admin's color for the button. Until the admin picks a color of their own (the default dark green), a style uses its own signature color. The web font a style needs is loaded only on that promotion page, never on other pages.

Needs `supabase/migrations/20261208150000_promo_qr_styles.sql` (paste it again if an earlier version without Indie was pasted; only widens the allowed style values; existing promotions are untouched). Until it is pasted, choosing one of the new styles is refused with a message naming that file, and the four old styles work as before.

Code: `utils/promo-qr.ts` (style list, palettes, `look`), `components/promo/PromoQrView.vue`. The scratch-to-claim popup uses the same style (colors, corners, fonts, and buttons) so the look holds until the voucher is claimed.

## Phase 49 — Seasonal promotion QR styles (completed)

The Style list gains four seasonal looks:

- **Valentine**: soft rose page, heart border around the card (no falling hearts), romance script headline (Great Vibes), heart bullets.
- **Easter**: spring meadow pastels, pastel striped card edge, Quicksand type, egg bullets.
- **Halloween**: night sky page, pumpkin-orange rim, Creepster headline, ghost bullets.
- **Summer**: sunny sky-to-sand page, sky-blue card rim, Fredoka headline, sun bullets.

Needs `supabase/migrations/20261213120000_promo_qr_seasonal_styles.sql` (widens `promo_qr_codes_theme_check`; safe to re-run). Until it is pasted, choosing one of these four is refused with a message naming that file.

## Phase 47 — Dashboard today’s ops, open money, kit utilization (completed)

Admin → Dashboard adds three blocks from `GET /api/admin/analytics`:

- **Today** — pickups today, returns today, and `awaiting_payment` count (Asia/Manila).
- **Open money** — unpaid rent on bookings awaiting payment, unpaid extension amounts, and paid-booking balances, leaving out draft, pending approval, completed, cancelled, rejected, and archived bookings, and deposits still held on fully paid open bookings until the rental is finished. A booking with unpaid rent or an unpaid extension is left out of Deposits held.
- **Utilization** — one tile with two rings (kits and add-ons) versus capacity for **active and upcoming** bookings, each with a top-7 most-booked list on the right. Each listed item includes live `availableQuantity` (capacity minus those holds) beside the booked total.

Math stays in `utils/analytics.ts`. Aggregates only; no customer PII.

## Phase 46 — Sale booking badge and Promo Sale dashboard (completed)

Kit lines store `booked_on_sale` when the booking was charged under a daily or hourly sale. Admin and customer rental screens show a small SALE badge beside the product name so staff can see later that the booking used sale pricing. The admin dashboard adds a **Promo Sale** tile for the current Asia/Manila month: booking counts and actual sales (after discounts and unpaid rent balance; commission comes off once the booking is fully paid and confirmed, even before the rental is done) at sale price versus regular price, and which side leads. Draft, cancelled, and rejected rentals are left out. A multi-item booking counts as sale when any kit line was on sale.

Needs `supabase/migrations/20261212020000_rental_item_booked_on_sale.sql`. Until it is pasted, rentals still load, badges stay off, and Promo Sale treats every line as regular.

## Phase 45 — Product price history (completed)

Admin → **Price history** sits under Payments in the sidebar. It lists every equipment price change by product: the first daily/weekly/monthly/hourly amounts, later increases, sale prices, sale end times, and cleared sales. Rows are append-only. Creating or updating a product writes only the fields that changed. Pasting `20261212010000_product_price_history.sql` seeds the current catalog prices as a starting baseline. Until that SQL is pasted, product saves still work and Price history shows a setup note.

## Phase 44 — Equipment sale price (completed)

An admin can put equipment on sale from the product editor. The daily sale and the hourly sale are separate: each has its own sale price and its own Asia/Manila end time. A daily sale price must be lower than the real daily price. An hourly sale price must be lower than the real hourly rate, and hourly rental must be on. Either sale can be set without the other.

While the daily sale is on, the catalog and product page show the real daily price crossed out next to the sale price, and daily quotes, bookings, and extension days charge the sale price. While the hourly sale is on, the real hourly price is crossed out and hourly quotes, bookings, and hourly extensions charge the hourly sale price. After each end time, that real price is shown and charged again. The stored real prices are not overwritten. Add-ons are unchanged. Existing bookings keep the price saved on the line. A booking receipt shows that saved rate, and when the rate is the sale price it crosses out the regular daily or hourly price on the receipt page, the acknowledgement email, and the A4 PDF. Long-stay and hourly discounts on the receipt stay based on the charged rate.

Weekly is calculated from the daily price as 7 days of that rate. The regular weekly price also takes off Less per day for those 7 days when a week reaches Apply from this many days. While a daily sale is on, weekly uses the sale daily price, and the catalog shows that regular weekly amount crossed out. Less per day stays in the sale weekly amount unless the daily sale turns Less per day off. After the daily sale ends, weekly returns to the regular weekly price, including that discount.

While a daily sale is on, the admin can still apply Less per day, or turn it off for that daily sale. While an hourly sale is on, the admin can still apply the hourly discount, or turn it off for that hourly sale. Both stay on unless unchecked. After the matching sale ends, that discount applies again as usual.

Needs `supabase/migrations/20261210140000_product_sale_price.sql` (`sale_daily_price`, `sale_ends_at`, and the booking price trigger), `supabase/migrations/20261210150000_product_sale_discount_options.sql` (`sale_keep_long_stay_less`, `sale_keep_hourly_discount`), and `supabase/migrations/20261210160000_product_sale_hourly_price.sql` (`sale_hourly_price`, `sale_hourly_ends_at`, and the trigger that charges the hourly sale price). Until the sale SQL is pasted, the catalog still loads and saving a sale is refused with a message naming that file. Until the discount-options SQL is pasted, both discounts stay on during a sale, and turning either one off is refused with a message naming that file. Until the hourly sale SQL is pasted, the catalog still loads and saving an hourly sale is refused with a message naming that file.

## Phase 43 — Promotion QR voucher logo (completed)

Each promotion QR can add a **voucher logo** or custom **extra ticket text** under the fixed “JRY Rentals voucher” stub line (logo wins when both are set). That brand line stays static. Separate from the page image. Logo files live in the public `social-ad-images` bucket under `promo-qr/{uuid}/voucher-logo/`.

Needs `supabase/migrations/20261208160000_promo_qr_voucher_logo.sql` (adds `voucher_logo_storage_path` and `voucher_label`). Until it is pasted, the brand fields stay off with a note, and everything else about promotion QR codes works as before.

Admin: Social Media → Promotion QR codes → **Voucher ticket brand**. API: `POST` / `DELETE` `/api/admin/promo-qrs/[uuid]/voucher-logo`; label is saved with create/update.

## Phase 48 — Promotion QR commissioner (completed)

A promotion QR can optionally name a **commissioner**. When a customer books using a voucher from that promotion (fixed voucher or giveaway pool), the booking is recorded to that commissioner. Opening `/promo/[code]` also remembers their uuid like a `/c/{code}` referral link.

Needs `supabase/migrations/20261213100000_promo_qr_commissioner.sql` (`promo_qr_codes.commissioner_id`). Until it is pasted, the commissioner field stays off with a note; saving a commissioner before that SQL → 409 naming the file. Everything else about promotion QR codes works as before.

Admin: Social Media → Promotion QR codes → **Commissioner**. Linked promos also show on Admin → Commissioners and Admin → Customers → Commissioners, and on the commissioner portal (`GET /api/commissioner/promo-qrs`). Public: `commissionerUuid` on `GET /api/promo/[code]`. Attribution runs in voucher apply (`findCommissionerUuidForPromoVoucher` → `syncAssignedCommission`).

## Phase 42 — Recurring expenses run on Cloudflare (completed)

The nightly posting of recurring expenses moved from the Vercel daily job to a Cloudflare Worker with a Cron Trigger. The Worker (`cloudflare/recurring-expenses/`) wakes at `0 16 * * *` UTC (midnight Asia/Manila, the same time as before) and calls `POST /api/cron/recurring-expenses` with the shared `CRON_SECRET`. It retries up to 3 times when the site is busy or unreachable and fails the run in Cloudflare's logs if it still did not work.

- No rule changed: which expenses are due, catching up missed days (up to 24), skipping a paused or ended template, and never posting the same date twice all stay in the app (`utils/cron.ts`, `server/services/cron.service.ts`, `unique(recurring_expense_id, occurs_on)`).
- `/api/cron/daily` on Vercel no longer includes recurring expenses; it still keeps Supabase awake, expires unconfirmed requests, sends reminders, and marks overdue rentals. Admins can still press **Post due** on Admin → Expenses.
- The Worker holds only the cron secret (a Wrangler secret) and has no database access. Deploy steps are in `docs/deployment.md` → Cloudflare cron. Deploy the Worker before this change goes live, or nothing posts recurring expenses automatically until it is deployed.

Not in this phase: moving the other daily jobs to Cloudflare, and alerting when a run fails.

## Phase 52 — Storefront visitor public IPs (completed)

The storefront records each visitor’s **public** IP and country on `site_visits` (path, optional signed-in profile, UTC time). The server reads the IP from the request; the browser never sends it. Loopback, LAN, and link-local addresses are skipped. The same public IP and path is stored at most once every 15 minutes. Admin → **Audit Logs** → **Audit logs ips** lists the IP and country. The storefront never shows them. Audit and waiver records also keep a public IP only.

Needs `supabase/migrations/20261216120000_site_visits.sql` and `supabase/migrations/20261216130000_site_visits_country.sql`. Until those are pasted, visits are ignored or country stays blank, and the admin page asks for the missing file.

## Phase 53 — Social Media QR can open one Promotion QR (completed)

Admin → Social Media → QR code can assign one active Promotion QR. Scanning the printed Social Media QR (`/links/[code]`) then opens that promotion page instead of Social Media. Clearing the assignment restores the Social Media page. The printed QR link stays `/links/[code]`. If the assigned promotion is later switched off, Social Media opens again. Stored on `settings.social_page` as `promoQrUuid`. Rotating the unique link or saving the default button color keeps the assignment. No new SQL.

## Phase 54 — Signed-in Check availability day status (completed)

On Check availability, a signed-in customer picking pickup and return dates sees a circle on each open day from today onward: green when that kit is available, grey when it is not. Past days stay blank. Days that overlap the customer's own draft or pending booking also show an orange badge. Guests still see crossed-out closed days. The circles never show unit counts. `GET /api/availability/holds` returns only the signed-in customer's draft and pending dates for that kit. No new SQL.

## Phase 55 — Check availability SALE days (completed)

On signed-in Check availability, a day that is still inside the kit’s sale window also shows the word SALE under the availability circle. Daily pickup uses the daily sale days; hourly pickup uses the hourly sale days. Past days stay blank. Guests keep the crossed-out calendar without SALE. `GET /api/availability/calendar` returns `dailySaleDates` and `hourlySaleDates`. No new SQL.

## Phase 136 — Email signup accepts the referral field (completed)

Create account with email validates the signup form even when the optional referral code is blank. A rejected form still shows a message if no field error is mapped. No new SQL.

## Phase 135 — Customers page account groups (completed)

Admin → Customers opens one account group at a time: Customers, System users, Commissioners, or Deleted. The count tiles and the sticky tabs switch the group. Each group has its own search and pagination, 20 accounts per page. Customer role, commissioner link, delete, and restore stay on the matching row. No new SQL.

## Phase 134 — Restore deleted accounts (completed)

Admin → Customers lists deleted customers, commissioners, and system users. **Restore** clears the deletion, lifts the sign-in ban, and keeps the same profile and booking history. The restore is audited as `profile.restore`. No new SQL.

## Phase 133 — Google profile email and name (completed)

A Google sign-in shows that Google account email on the profile. If the profile first or last name is still blank, the server fills it from the Google name. A name already saved on the profile stays. Profile save sends the signed-in session. A deleted account shows that the account was deleted instead of an empty profile form. No new SQL.

## Phase 132 — Actual sales follow the rental date (completed)

Dashboard, the sales chart, Goal, Promo Sale, Sales, and finance reports count a booking’s paid rent on its billed rental days. The return date is not a billed day. A stay that starts in one month and continues into the next is split across those days, so January includes the January days of a booking that started in December. A payment collected before the rental still counts on the rental days. The booking commission comes off those same rental days once the booking is fully paid and confirmed. A late fee and a cancelled booking’s retained payment stay on the Manila paid date. The Actual sale amount is still paid rent minus that commission. No new SQL.

## Phase 131 — Actual sale is rent minus commission (completed)

Actual sale is the paid rent minus the booking commission once the booking is fully paid and confirmed. A commissioner booking uses that same sale. The commissioner price stays for payout: the shop keeps that price and the commissioner keeps the rest. Dashboard, the sales chart, Goal, Promo Sale, booking Actual sale, and finance reports use this rule. A payment counts on its Manila paid date, so a sale paid across two months is split across those months. No new SQL.

## Phase 130 — Reports charts match the dashboard layout (completed)

Admin → Reports now uses dashboard-style cards. Overview keeps the dark Actual sales card with the hide-amounts eye and a banknote icon, in the same row as Expenses, Bookings, and Unclaimed commission. Unclaimed commission follows the selected date range and counts pending commissions for bookings starting in that range, the same booking dates the Bookings card uses. Bookings still uses the odometer counter and shows a percent-change badge in the upper right, compared with the period just before the range. Expenses, Bookings, Unclaimed commission, and Net profit show line graphs for the selected range, aligned on the bottom of those cards. Overview amounts stay left-aligned and sit in the vertical center of the card. Bookings keeps the centered odometer. Days booked, Booking value, and Average booking show a percent-change badge in the upper right, compared with the period just before the range. `GET /api/admin/reports/overview` returns `summary.bookingsComparison`, `summary.bookedValueComparison`, and `summary.averageBookingComparison`. Payment methods and booking status are donut charts, expenses by category are bars with a Total Expenses panel, percent change, and wallet icon, the top kit is a featured booking-value card, and commissioner commissions are ranked bars. Extra overview totals, the hide-amounts eye, and Asia/Manila rules stay. No new SQL.

## Phase 129 — Reports show canceled bookings and late fees (completed)

Admin → Reports now lists canceled and rejected bookings with the cancel date, reason, and any paid amount kept on cancel. A **Late fees** report lists paid, still due, and voided late fees, including the void reason. A voided fee keeps the amount from the void time. Overview cards add canceled bookings, rejected bookings, refunds, voucher and wallet discounts, late fees paid, and late fees voided. The sales report shows payment kind, refunds, and late-fee payments. If the late-fee table is missing, those late-fee rows stay empty and the other reports still load. No new SQL.

## Phase 128 — Commissioner sales use the commissioner price (completed)

Admin Actual sales for a booking with a commissioner and a commissioner price count that commissioner price, not the customer daily price. If the booking applied Less per day, that less comes off the commissioner price. A voucher or wallet credit also comes off. The shop sale never goes above the rent the customer pays. That commissioner-price sale is counted when rent is paid. The booking commission is not taken off those sales a second time. Shop bookings without a commissioner price keep the old rule: paid rent, then commission once the booking is fully paid and confirmed. Dashboard, the sales chart, Goal, Promo Sale, booking Actual sale, and finance reports use this rule. A hosted booking’s commissioner share is rent minus that shop sale after a voucher or wallet change. No new SQL.

## Phase 127 — Commissioners can view their own rental history (completed)

A commissioner who rents equipment on the shop or a storefront can open **My rentals** and see those bookings, the same way a customer does. `/my-rentals` lists only bookings where that commissioner is the customer. Client bookings stay on `/commissioner/bookings` and `/commissioner/rentals`. The commissioner portal, account menu, header **My Bookings**, and footer **My Bookings** all open that history. `GET /api/rentals` returns only the signed-in account’s own customer bookings. Admins still use the shop rental list. No new SQL.

## Phase 126 — Referral prompt only once after signup (completed)

**Were you invited?** shows only for a new customer or commissioner after they create an account and sign in. It shows once. Saving a code or skipping finishes that step. A returning account, or an account that already has a booking, is not asked. Opening an invite link while already signed in does not send a returning account back to that page. No new SQL.

## Phase 125 — Identity camera stays on the upload card (completed)

Government ID and selfie capture stay on the Upload ID card. **Open camera** shows the live preview in that card, with **Capture photo** and **Close camera**. The captured photo also stays on the card. A missing ID or a blurry photo shows the retake reason there and is not kept for upload. The ID frame, live card tracking, and sharpness check stay the same. No new SQL.

## Phase 124 — Storefront booking returns after sign-up or sign-in (completed)

A visitor who starts on a commissioner storefront or booking link, then creates an account or signs in, returns to that same storefront or `/rentals/new` booking path with `host` so they can finish the booking. Sign in and Create account on the storefront keep that return path. Email confirmation, Google sign-up, the verify-email page, and a resent confirmation keep the same safe same-site path. A customer who already opened a commissioner link in that browser session and later signs in without another return path goes back to that storefront. Unsafe off-site paths are ignored. No new SQL.

## Phase 123 — Commissioner equipment is assigned or requested (completed)

On `/commissioner/equipment`, a commissioner sees the devices the shop assigned to them and the devices they requested from another commissioner. Other commissioners’ remaining devices stay off that page. A borrow is still requested from the booking page. `/commissioner/bookings/new` lists only those assigned or requested equipment types. `GET /api/commissioner/products`, product detail, quote, create, and the new-booking calendar reject any other kit. Editing an existing booking still uses that booking’s equipment. No new SQL.

## Phase 122 — Commissioner New booking matches admin (completed)

`/commissioner/bookings/new` uses the same stepped New booking layout as `/admin/rentals/new`: client, equipment search, add-ons, schedule, notes, and a summary with the amount due and **Create booking**. A commissioner can pick an existing client from their own bookings or linked customers, or enter a new client. Hourly kits can be booked by the hour. Add-ons use the catalog price. A voucher can be applied after the booking is created. The summary still shows that commissioner’s commission. ID photo upload, complimentary add-ons, and shop-wide customer search stay with the shop. Pickup times that have already passed stay closed. `GET /api/commissioner/products` now includes the booking prices and hourly fields. `GET /api/commissioner/products/{uuid}` returns that kit’s bookable add-ons. `GET /api/commissioner/customers` searches only that commissioner’s own clients. `POST /api/commissioner/rentals` accepts optional `customerUuid`, `hours`, and `addons`. No new SQL.

## Phase 121 — Commissioner dashboard charts (completed)

The commissioner Dashboard on `/commissioner` keeps the existing count cards fully visible, then shows line charts for bookings and commission over the last 14 days and bookings over the last 6 months, bar charts for bookings by status and most booked equipment, and ring charts for status mix and commission mix. `GET /api/commissioner/dashboard` computes those series on the server from that commissioner’s own bookings and commission amounts. The payload still does not return shop-wide sales, other commissioners, ID photos, ID readings, customer email, or database ids. No new SQL.

## Phase 120 — Commissioner can apply a voucher (completed)

On `/commissioner/bookings/{code}`, a `draft`, `pending`, or `awaiting_payment` booking shows the same Voucher box as the admin rental page. The commissioner can enter a shop code, their own personal voucher, or the customer’s personal voucher. A personal code that belongs to someone else is refused. Wallet credit still has to be removed first. `POST` and `DELETE` `/api/commissioner/rentals/{code}/voucher` check that the booking belongs to that commissioner. Discount math stays on the server. No new SQL.

## Phase 119 — Commissioner Cancel booking matches admin (completed)

On `/commissioner/bookings/{code}`, cancel uses the same amber Cancel booking box as `/admin/rentals/{code}`: the note that the dates are released and the booking stays on record, an outline Cancel booking button, then Confirm cancel with an optional reason. The commissioner can still cancel only while the booking is `draft`, `pending`, or `awaiting_payment`. Delete stays with the shop. `POST /api/commissioner/rentals/{code}/cancel` accepts optional `reason`. No new SQL.

## Phase 118 — Commissioner Extend booking sits with Assigned devices (completed)

On `/commissioner/bookings/{code}`, **Extend booking** sits in the left column under Assigned devices, the same place as `/admin/rentals/{code}`. Customer feedback stays under that box when the rental is returned or done. Extension price, dates, and payment rules are unchanged. No new SQL.

## Phase 117 — Commissioner can send the waiver link (completed)

On `/commissioner/bookings/{code}`, an unsigned booking shows the same Waiver sign link box as the admin rental page. The commissioner can copy the link, create a new one, or email it. Creating a booking still returns a waiver link. `POST /api/commissioner/rentals/{code}/waiver-invite` checks that the booking belongs to that commissioner. They cannot send a link for another commissioner’s booking, reset a signed waiver, or open the signed PDF. The shop can still send the same kind of link. No new SQL.

## Phase 116 — Commissioner can send customer feedback when a booking is done (completed)

When a commissioner’s booking is returned or done, they can send the customer a feedback link from `/commissioner/bookings/{code}`, the same Customer feedback box as the admin rental page. `/commissioner/bookings` and `/commissioner/rentals` show a Feedback link button, or the rating after the customer answers. `GET` and `POST /api/commissioner/rentals/{code}/feedback` check that the booking belongs to that commissioner. They cannot send a link for another commissioner’s booking, or before the rental is returned or done. The shop can still send the same link. No new SQL.

## Phase 115 — Commissioner can edit their client booking (completed)

A commissioner can open **Edit booking** on `/commissioner/bookings/{code}` and change the pickup, return, pickup time, quantity, client name, phone, and notes on their own booking, the same open statuses the shop can edit. `PATCH /api/commissioner/rentals/{code}/continue` saves those changes after ownership is checked. The quote leaves this booking out of the stock check. A storefront booking keeps that storefront’s listed price. Existing add-on lines stay on the booking. A paid booking shows a balance due or amount to refund when the total changes. The commissioner still cannot assign another commissioner, convert hourly billing, give complimentary add-ons, reset the waiver, upload ID photos, or delete the booking. They can send the waiver sign link. Hourly length stays with the shop. No new SQL.

## Phase 114 — Commissioner booking shows the late fee (completed)

On `/commissioner/bookings/{code}`, a commissioner sees the same Late fee box as the admin rental page: late time, amount, type, and status. `GET /api/commissioner/rentals/{code}` already returned that late fee with the booking. The commissioner can view it. Changing the type, voiding, restoring, or recording the late fee payment stays with the shop. No new SQL.

## Phase 113 — Commissioner Assigned devices matches admin (completed)

On `/commissioner/bookings/{code}`, Assigned devices uses the same box as the admin rental page: current units, Device record for released units, and Add devices with Select all free and Assign selected. A phone shows the same assign bar at the bottom while that box is on screen. The commissioner can still assign only their own storefront device on a hosted booking, or a borrowed device the owner approved. Other commissioners’ devices stay listed so a borrow can be requested. The shop still assigns shop devices. The commissioner cannot remove a device from the booking or open Admin → Registered Devices. No new SQL.

## Phase 112 — Commissioner rental viewing matches admin (completed)

On `/commissioner/bookings/{code}`, a commissioner sees the same rental layout as `/admin/rentals/{code}`: header with equipment, client, dates, sale or balance, and Waiver / ID / Payment progress; Customer and Assigned devices on the left; rental agreement, identity status, payment, and equipment sale on the right. `/commissioner/bookings` and `/commissioner/rentals` list bookings the same way as the admin rentals list: equipment, code, client, date range, amount, and status. Accept, confirm, record payment, assign, borrow, extend, edit, send feedback, apply a voucher, and cancel stay on the commissioner page. The commissioner still cannot delete a booking, assign another commissioner, reset the waiver, or open ID photos. They can send the waiver sign link on an unsigned open booking. ID photos and ID readings stay with the shop. No new SQL.

## Phase 111 — Commissioner sees client contact on a booking (completed)

On `/commissioner/bookings/{code}`, a commissioner can see that booking’s client name, email, and phone, plus the booking notes when there are notes. A walk-in booking with no real email shows that there is no account email. `GET /api/commissioner/rentals/{code}` returns those contact fields for that commissioner’s own booking. Booking lists and the dashboard still show the client name only. ID photos and ID readings stay with the shop. No new SQL.

## Phase 110 — Commissioner booking details on one line (completed)

On a commissioner booking page, Pickup, Return, Total, and Balance sit on the left. Assigned devices sit on the right. The two cards are the same width and height. Each device keeps its name, code, and Assign button on one line. A narrow screen stacks the dates above Assigned devices. Assign, borrow, and payment rules are unchanged. No new SQL.

## Phase 109 — Commissioner dashboard number animation (completed)

On the commissioner portal, summary numbers count up from zero to the real total, the same way admin dashboard tiles do. That covers `/commissioner`, `/commissioner/bookings`, `/commissioner/rentals`, `/commissioner/commissions`, `/commissioner/equipment`, `/commissioner/storefront`, and the sale amounts on a booking page. Each number finishes fully visible. If the device prefers reduced motion, the final amount appears at once. No new SQL.

## Phase 108 — Admin calendar booking bars on a phone (completed)

On `/admin/calendar`, a phone uses the same month board as the desktop view. Each booking is drawn as a colored bar with the booking code, equipment, and client, not as a day dot. The board scrolls sideways on a narrow screen so the week stays readable. Clicking a day still opens details, and clicking a bar still opens the rental. The day list under the board stays on a phone. No new SQL.

## Phase 107 — Commissioner device borrow requests (completed)

On `/commissioner/equipment` a commissioner can see other commissioners’ hosted devices and whether each unit is available, rented, reserved, or unavailable. They request to borrow a matching device for a rental a customer booked or a booking they created. The owning commissioner approves or declines. After approval, the requesting commissioner assigns that device on the rental’s Assigned devices section. The device stays on the owner’s storefront. Booking price and commission stay with the booking’s commissioner. An approved borrow holds that unit on the owner’s storefront for those dates. `GET /api/commissioner/peer-devices` lists the other devices without bag or Wi-Fi secrets, serial numbers, prices, emails, or phones. Paste `20261230140000_commissioner_device_borrows.sql` before sending a request. Until then, viewing and requesting return 409 naming that file, and shop booking stays available.

## Phase 106 — Commissioner accept, payment, and receipt (completed)

On `/commissioner/bookings` a commissioner can accept a pending booking, record payment, collect a remaining balance, and confirm the booking after payment. `POST /api/commissioner/rentals/[id]/confirm` accepts a pending booking the same way the shop confirms one. After the waiver and ID are on file, `POST /api/commissioner/rentals/[id]/paid` records payment. `POST /api/commissioner/rentals/[id]/balance/paid` collects a remaining balance. `POST /api/commissioner/rentals/[id]/approve` confirms the booking once it is paid, or when a voucher covers the full amount. The shop can still confirm, record payment, and approve. A receipt issued for a commissioner-recorded payment prints that commissioner’s name as Received by. A shop-recorded payment still prints the shop Received by name. Receipts already issued stay as printed. No new SQL.

## Phase 105 — Commissioner equipment and storefront work UI (completed)

**Equipment** on `/commissioner/equipment` and **Storefront** on `/commissioner/storefront` use the same commissioner work layout as the dashboard: page header, full-width summary cards, search, and a device table on desktop with stacked cards on a phone. Equipment still saves a daily price at or above the shop commissioner rate. Storefront still copies and opens the public link, and lists the equipment assigned to that commissioner. Price, assignment, and payout rules are unchanged. No new SQL.

## Phase 104 — Admin sees rented commissioner devices (completed)

Hosted devices stay on Admin → Registered Devices. Each hosted row shows the commissioner who holds that unit. When a storefront booking is out and the commissioner assigns that device, Registered Devices shows **Rented** with the booking, including the Rented status filter. Inventory and the product asset list paint that same assigned unit rented. A shop quantity hold stays on shop units. Admin can still see which physical device is out. Public device pages do not return the commissioner. No new SQL.

## Phase 103 — Commissioner payout by booking source (completed)

When an admin assigns a shop rental to a commissioner, that commissioner earns the equipment commission per day. A booking from the commissioner’s link or storefront uses that storefront’s listed price. The customer pays the listed price, the shop keeps only the admin commissioner price, and the commissioner keeps the rest. That storefront share replaces commission per day on those bookings. A storefront booking stays with that commissioner. Admin can still assign or clear a commissioner on a shop rental. No new SQL.

## Phase 102 — Commissioner dashboard (completed)

A commissioner opens **Dashboard** on `/commissioner` after sign-in. The page shows pending, upcoming, active, and overdue bookings, today’s pickups and returns, awaiting-payment count, unclaimed, collected, and waiting commissions, assigned devices, recent bookings, and line, bar, and ring charts for that commissioner’s own bookings and commissions. Totals are computed on the server in Asia/Manila, count up on load, and stay fully visible. Bookings stay on `/commissioner/bookings`. `GET /api/commissioner/dashboard` counts only the signed-in commissioner’s bookings, commissions, and hosted devices. It does not return other commissioners, shop-wide sales, ID photos, ID readings, customer email, or database ids. Admins still see the shop dashboard on `/admin`. No new SQL.

## Phase 101 — Commissioner rentals for their clients (completed)

A commissioner can open **Rentals** on `/commissioner/rentals` and see only clients who booked on their link or whom they booked for. The rental page shows the client name, email, and phone, plus waiver and ID status, sales, and payment status. The commissioner can record payment after the waiver and ID are on file, assign only a device assigned to them on a storefront booking, and extend the booking. ID photos and ID readings stay with the shop. Admins still see every rental. No new SQL.

## Phase 100 — Commissioner booking calendar (completed)

A commissioner can open **Calendar** on `/commissioner` and see only their own bookings for the month, in the same month grid as the shop calendar. Clicking a booking opens `/commissioner/bookings/{code}`. `GET /api/commissioner/calendar` filters by the signed-in commissioner and does not return other commissioners’ bookings, shop-wide rentals, blocked dates, or database ids. Admins still see every booking on `/admin/calendar`. No new SQL.

## Phase 99 — Commissioner storefront matches the main website (completed)

The commissioner storefront uses the same header, footer, equipment cards, kit page, date check, and booking form as the main website. `/c/{code}` lists only the equipment assigned to that commissioner, at that storefront’s listed price. Rent, search, and the kit page stay on that storefront. Booking still uses the same `/rentals/new` flow, with `host` so the booking stays with that commissioner. No new SQL.

## Phase 98 — Commissioner storefront is their shop (completed)

Each commissioner storefront at `/c/{code}` is that commissioner’s shop. The header shows the storefront name. Equipment, item pages, and a booking started with `host` stay on that storefront. An empty storefront stays on its own page and does not open the shop catalog. Sign-in from that booking returns to the same storefront. Checkout, payment, and pickup stay with the shop. No new SQL.

## Phase 97 — Commissioner own storefront (completed)

Each commissioner has a public storefront at `/c/{code}`. The page stays on that storefront even when no device is listed yet, and it does not send the visitor to the shop catalog. Listed equipment shows the commissioner’s price, photo, and a Book button. The commissioner portal has **My storefront** with the public link. Checkout, payment, and pickup stay with the shop. No new SQL.

## Phase 96 — Commissioner storefront devices (completed)

An admin can set a commissioner price on equipment and assign individual devices to a commissioner. Those devices leave the shop catalog. The commissioner can list them on `/c/{code}` at or above that commissioner price. A customer books from that storefront, and the booking stays with that commissioner. The customer pays the commissioner price. Less per day still applies when the stay reaches the admin day count. The shop keeps the commissioner price, reduced by that same less and never above what the customer paid. The commissioner keeps the rest. That markup replaces commission per day on the hosted booking. The admin booking shows the customer price, the shop amount, the commissioner share, and actual sales. Paste `20261230040000_commissioner_hosted_devices.sql` before assigning a device. Until then, shop booking stays available and assignment returns 409 naming that file.

## Phase 95 — Chat can change a booking and suggest from the web (completed)

Signed-in customers can ask JRY Chat to change a draft booking’s pickup date, return date, or pickup time, and to cancel an unpaid draft, pending, or awaiting-payment booking. Chat shows the booking and the new dates, then waits for “Yes, update the booking” or “Yes, cancel the booking”. It uses the same `rescheduleOwnRental` and `cancelOwnRental` rules as the booking page. A booking code alone cannot change or cancel someone else’s booking. A submitted booking that is no longer a draft, and a paid booking, stay with the shop. Gear suggestions can use Groq browser search for general activity advice. Contact details and booking codes are removed before that search, and prices, deposits, and availability still come from the shop catalog. A range such as “Dec 30-1” ends on the 1st of the next month. While a booking review is open, a location question or an availability check is answered without repeating the review. No new SQL.

## Phase 94 — Commission comes off before the rental is done (completed)

A booking’s commission comes off Actual sales once the booking is fully paid and confirmed (`approved` or later), even if the rental is not done yet. A booking that is paid but not yet approved keeps the commission in sales until the shop confirms it. Partial payment, Balance unpaid, and an unpaid extension still keep the paid rent in sales until that rest is collected. The deduction uses the later of the Manila full-payment date and the Manila confirmation date. Dashboard, Goal, Promo Sale, booking Actual sale, and finance reports use this rule so the admin can see the sale after commission before the rental is finished. Commissioner earning and payout stay the same. No new SQL.

## Phase 93 — Reports days booked (completed)

The Reports overview shows **Days booked** next to **Bookings**: the total days rented across the confirmed bookings starting in the range, counted the way each booking was billed. An hourly booking counts as 1 day. The overview card numbers share one size, except Actual sales, which stays larger on the wide card. Days booked is centered with a delta badge in the upper right that compares it with the period just before the range. `GET /api/admin/reports/overview` returns `summary.bookedDays` and `summary.bookedDaysComparison`. No new SQL.

## Phase 92 — Admin page redirect (completed)

A signed-in customer who opens an `/admin` page is sent to `/dashboard`, and a commissioner is sent to `/commissioner`. Signed-out visitors still go to sign-in first. Admin APIs keep rejecting non-admin accounts. No new SQL.

## Phase 91 — Security checklist hardening (completed)

Commission amounts, admin notes, and booking history are no longer readable through the public Supabase API. Profile changes go through the server, and deleted accounts lose database access. Sensitive endpoints share rate limits across server instances, the chat AI has usage caps and stricter handling of links and instructions, and giveaway draws are capped per network. Paste `20261228170000_security_checklist.sql` after this code is deployed. Until then, the shared limits stay in server memory.

## Phase 90 — Security hardening (completed)

Sandbox checkout is off in production, so customers cannot mark their own payments paid. Booking, waiver, and audit writes go through the server. Chat and commissioner bookings no longer overwrite an existing customer's details, and an existing account's chat waiver link is sent only by email. API writes from other sites and oversized requests are rejected, admin and commissioner APIs are gated centrally, and security headers, logging, and rate limits are tightened. Paste `20261228160000_security_hardening.sql` after this code is deployed.

## Phase 89 — Expenses and commissions comparison (completed)

The **Expenses** and **Commissions** cards on Admin → Reports each show a badge with the percent change from the period just before the selected range. A whole month compares with last month, and other ranges compare with the same length just before. A rise is red and a drop is green. No new SQL.

## Phase 88 — Monthly sales comparison (completed)

The admin dashboard **This month** card shows a badge with the percent change from the whole previous month’s actual sales. The **Net revenue** card shows net revenue as a percent of total sales. Both badges stay visible while sales amounts are hidden. No new SQL.

## Phase 87 — Admin Return badge (completed)

On the admin Rentals list, rental details, and calendar, an open booking due back today or earlier shows a warning **Return** badge instead of Approved. Same-day bookings show it once the return time arrives. The saved booking status does not change. No new SQL.

## Phase 86 — Faster page and admin loading (completed)

Page changes reuse a 30-second maintenance status instead of loading the full maintenance page data each time. Admin and commissioner pages reuse the profile already loaded for the signed-in user, and each API request looks up that profile once. Pages with several independent requests now load them together. Admin product lists load their photos in one query. Admin data itself stays live. No new SQL.

## Phase 85 — Public storefront cache (completed)

Public catalog, category, advertise, FAQ, and landing feedback reads are cached for a short time so the storefront does not ask the server for the same data on every visit. The browser keeps a 60-second copy for the tab, and those public GET responses can be reused for 30 seconds. Availability, bookings, account, payment, and admin APIs stay uncached. Admin saves clear the server copy. No new SQL.

## Phase 84 — Landing Advertise multiple images (completed)

Admin → Advertise can upload several photos on one ad, up to 8. The landing popup loops those photos smoothly in one direction, continuing from the last photo into the first, and still has previous and next controls. Needs `supabase/migrations/20261227190000_landing_popup_ads_images.sql`. Until that SQL is pasted, each ad can still keep one image, the landing page still loads, and saving a second image returns a 409 that names the file.

## Phase 83 — Landing Advertise popup (completed)

Admin sidebar **Advertise** (`/admin/advertise`) can add many landing ads, each with an image, title, text, and optional link. Active ads show together in the landing popup on `/` once per browser session. If an ad has a link, the popup shows **Read more**. If it has no link, that button stays hidden. Closing it or refreshing keeps it hidden for that session. A new session shows it again. Needs `supabase/migrations/20261227160000_landing_popup_ads.sql`. If that file was already pasted as a one-ad table, also paste `supabase/migrations/20261227170000_landing_popup_ads_many.sql`. Paste `supabase/migrations/20261227180000_landing_popup_ads_link.sql` before saving a Read more link. Until the first SQL is pasted, the landing page still loads and the popup stays hidden.

## Phase 82 — Password reset email through Resend (completed)

`/forgot-password` sends the email to `POST /api/auth/forgot-password`. The server creates a recovery link and emails it through the active SMTP provider, Resend first. The reset email includes the shop website, Facebook, Instagram, email, and phone number. Supabase Auth does not send the reset message. The response never includes the reset link. Opening the link goes through `/confirm` and then `/reset-password`. No new SQL.

## Phase 81 — Password sign-in attempt lock (completed)

`/login` sends email and password to `POST /api/auth/login`. Five failed password attempts for the same email lock that sign-in for 5 minutes. During that wait, **Sign in** stays disabled for that email. A successful sign-in clears the count. The lock stores a hash of the email only. Google sign-in is unchanged. Needs `supabase/migrations/20261227150000_login_attempt_lock.sql`. Until that SQL is pasted, sign-in still works and the same lock stays in server memory.

## Phase 80 — Products stock follows equipment assets (completed)

Admin → Products **Stock** and **Available to rent** count equipment assets. Only units whose status is **Available** can be available to rent. In Use, Personal Use, In Merchant, Reserved, Rented, Maintenance, Damaged, Lost, and Retired stay out of that count. A unit that is still Available on a started rental is not free until that rental ends. A later booking stays in available stock until pickup. Date booking capacity uses the same Available asset count, then subtracts bookings on the selected dates. Kits with no assets keep the previous product-quantity capacity. Public catalog still exposes `inStock` only. Dashboard Utilization is unchanged. No new SQL.

## Phase 79 — Equipment asset In Use, Personal Use, and In Merchant (completed)

Admin → Inventory, the product asset editor, and Registered Devices can set an equipment asset to **In Use**, **Personal Use**, or **In Merchant**, alongside the existing statuses. Those labels are stored as `in_use`, `personal_use`, and `in_merchant`. Needs `supabase/migrations/20261227020000_equipment_asset_use_statuses.sql`. Until that SQL is pasted, Inventory still loads and saving one of the new statuses returns 409 naming that file.

## Phase 78 — Products stock counts kits that are out now (completed)

Admin → Products **Stock** and **Available to rent** subtract a kit only after its booking pickup has started and before return. A booking for a later date stays in available stock until that rental begins. Date booking still checks each selected day, so a future reservation holds those dates only. Dashboard Utilization still counts active and upcoming bookings. No new SQL.

## Phase 77 — Deposits held on fully paid open bookings (completed)

Admin → Dashboard **Deposits held** counts the kit deposit on each fully paid open booking until the rental is finished. An older Payment Receive row that recorded rent only still holds that deposit, because the booking stays fully paid. A partial payment against **Total (rent + deposit)** stays out until the rest is collected. Reports → Sales uses the same held-deposit rule. No new SQL.

## Phase 76 — Commission waits for full payment (completed)

A booking’s commission comes off Actual sales only after the booking is fully paid and marked `completed`. Partial payment, Balance unpaid, and an unpaid extension keep the paid rent in sales. The deduction uses the later of the Manila completion date and the Manila date the booking became fully paid. A booking already marked paid after rent only still counts as fully paid. Commissioner earning and collect-after-done stay the same. No new SQL.

## Phase 75 — Commission comes off the sale when the booking is done (completed)

Paid rent stays in Actual sales, the dashboard chart, Goal sales, Promo Sale, booking Actual sale, and finance reports until the booking is marked `completed`. The booking’s commission then comes off on the Asia/Manila date from rental history. If that history date is missing, the recorded commission date is used. A commission with no booking still comes off on the day it was recorded. Commissioner earning, recording on approval, and collect-after-done stay the same. The Commissions report still lists commissions by the day they were recorded. No new SQL.

## Phase 74 — Bookings already paid stay paid (completed)

A booking that was already marked paid after its rent was collected stays paid. Rentals does not reopen **Balance unpaid** on those bookings just because the older payment recorded rent only. A partial payment against **Total (rent + deposit)** still leaves the unpaid rest, including the deposit, on Balance unpaid. Sales still count only the rent. No new SQL.

## Phase 73 — Deposit stays inside Total (rent + deposit) (completed)

Payment Receive collects **Total (rent + deposit)** as one amount. The deposit is not a separate charge. Balance unpaid is the unpaid rest of that total. Sales still count only the rent portion. Mark balance paid records one payment for the remaining total; any deposit in that payment stays out of Sales. A booking paid earlier for rent only still shows the unpaid deposit inside Balance unpaid until that rest of the total is collected. Deposits held counts a deposit only after the total has covered it. No new SQL.

## Phase 72 — Rentals unpaid balance includes the deposit (completed)

Admin → Rentals **Balance unpaid** includes the deposit when that deposit has not been collected. The deposit stays out of Sales and out of the rent balance used for actual sales. Mark balance paid records the rent, and records an uncollected deposit as a hold. Deposits held counts a deposit only after it was collected. No new SQL.

## Phase 71 — Dashboard sales chart month filter (completed)

Admin → Dashboard **Actual sales** can stay on the last 14 days, or open a year that has sales. Clicking a year shows that year’s monthly totals and the months in that year that have sales. Changing that filter reloads only the Actual sales chart. The current month stops at today, and the current year stops at this month. `GET /api/admin/analytics/sales` returns the series plus the months and years that have sales activity. Other dashboard KPIs stay on the existing analytics payload. No new SQL.

## Phase 70 — Admin ID details (completed)

On a rental’s **Identity documents**, an administrator can click **Show details** to see the name, age, birthday, address, and ID number read from the government ID photo. Those fields stay hidden until that click, and they are never returned to the customer or guest. Age is counted from the birthday on the Manila calendar date. A field the photo does not yield shows **Not found**. Needs `supabase/migrations/20261226120000_identity_details.sql`. Until that SQL is pasted, the photos still show and **Show details** returns 409 naming that file.

## Phase 69 — Identity photo guides and blur check (completed)

Identity capture shows where to place the government ID and how to pose a selfie holding that ID. The camera overlay uses a card frame for the ID and a head-and-shoulders outline plus ID card for the selfie. On the Government ID camera, the browser watches the live preview and fills the presented ID with a light blue shape at 75% opacity that follows the card as it moves or tilts, including on a normal camera background, then checks that the card is sharp. The ID check uses that same preview shape. The live camera and the captured photo stay on the upload card. A missing ID or a blurry photo shows the retake reason on that card and is not kept for upload. The same checks run again before the customer or guest uploads. A photo that is too blurry is also rejected when an administrator picks ID files, and the server rejects a blurry photo with 422 before it is stored. No new SQL.

## Phase 68 — Keep the booked kit price (completed)

An existing booking keeps the daily or hourly price saved on its line after the catalog or a sale price changes. Editing pickup time, dates, or quantity does not reprice that kit at the new catalog rate, so a paid booking does not open a Balance unpaid just because the shop price moved. Extra days or hours past the current return, including Extend, use the catalog or sale price in effect then. Hour → day conversion still reprices at the current daily rate. No new SQL.

## Phase 56 — Hide past pickup times (completed)

Customer pickup-time lists show only times that have not passed yet in Asia/Manila. A time that is already past is left out of the dropdown. If today has no remaining shop times, the list says no pickup times are left and asks for a later date. Admin continue still lists a past shop time so the booking can be corrected. No new SQL.

## Phase 67 — Accumulating referral wallet (completed)

Each successful referral adds a peso amount to one wallet balance for the inviter and one for the new account. Admin → Referrals sets those PHP amounts. Profile **Wallet** shows **Amounts** separately from **Vouchers**, so the running balance is easy to read next to voucher codes. The customer can apply the wallet or one voucher on a booking or Pay page, not both, and the rent cannot go below ₱0. Unused unpaid bookings return the credit. Needs `supabase/migrations/20261225180000_referral_wallet.sql`. Until that SQL is pasted, Profile keeps showing voucher codes, claim still mints personal vouchers when templates exist, and wallet apply returns 409 naming that file.

## Phase 66 — Voucher usage dashboard (completed)

Admin → Vouchers shows shop-wide usage charts: the most used codes, which voucher types customers used (shop, feedback, giveaway, referral), percent versus fixed discounts, uses by month, and used versus unused codes. Totals stay on the server. Public chart rows use voucher `uuid` and `code`. No new SQL.

## Phase 65 — Unique referral codes and invite counts (completed)

Each customer or commissioner keeps one unique invite code. The code cannot match another invite code or a commissioner booking code. Admin → Referrals shows how many people each user has invited, plus the total successful invites. Needs `supabase/migrations/20261225170000_unique_invite_codes.sql`. Until that SQL is pasted, the earlier unique invite-code index still blocks duplicate invite codes, and the admin counts still load.

## Phase 64 — Profile photos (completed)

A signed-in customer, commissioner, or administrator can change their avatar on `/profile` or `/admin/account` by picking one of the profile avatars. No image is uploaded. **Use default avatar** restores the generated Multiavatar from the profile `uuid`. Public avatars still use the profile `uuid`. Needs `supabase/migrations/20261225160000_profile_avatars.sql`. Until that SQL is pasted, default avatars keep showing, and saving a choice returns 409 naming that file.

## Phase 63 — Customer referral program (completed)

An existing customer or commissioner can invite someone who is not yet on JRY Rentals with a personal code or `/invite/{code}` link. Each invite code is unique to that account. **Copy invite link** copies a short message with that code and link. After that new person confirms the account and signs in, the app asks for the referral code. Admin → Referrals sets a voucher for the person who invited and a voucher for the new account, and shows how many people each user has invited. Both rewards are unique personal codes. Phase 67 later moved those rewards onto one accumulating wallet balance. Skip is allowed once and cannot be claimed later. This is separate from commissioner booking links (`/c/{code}`). Needs `supabase/migrations/20261225150000_customer_referrals.sql`. Until that SQL is pasted, invite UI stays hidden, the prompt is skipped, and admin Referrals names the file.

## Phase 62 — Bind two add-ons as one group (completed)

An admin can bind two catalog add-ons on `/admin/addons`. Each add-on belongs to only one pair. A bound pair shows as one group with both names and the combined catalog price. Linking one member on a kit links the partner. Booking the group rents both items. The booking still stores one `rental_addon_items` line per add-on so stock stays per item. Archive unbinds the pair. Needs `supabase/migrations/20261224170000_addon_bindings.sql`. Until that SQL is pasted, add-ons still rent one by one, and bind returns 409 naming that file.

## Phase 61 — Weekly database backup email (completed)

Once a week the daily cron builds a SQL dump of the public tables and emails that `.sql` file to `jryrentals@gmail.com`. The dump includes row inserts. Schema stays in `supabase/migrations`. Auth passwords and Storage files are not in the file. The cron response returns counts only. The same backup is not sent again until 7 days have passed (`settings.database_backup`). Manual run: `GET` or `POST /api/cron/database-backup` with the cron secret. No new SQL.

## Phase 60 — Scheduled daily sales (completed)

An admin can schedule more than one daily sale on equipment from the product editor. Each sale has its own sale price, Asia/Manila start, Asia/Manila end, and Sale badge text. Sales on the same kit cannot overlap, and a sale cannot start at the same time another sale ends. A new or changed start cannot be in the past, and it cannot fall on a day that already has a daily sale running. An existing sale keeps its saved start when the product is edited. Adding another daily sale next to a saved sale keeps both. While a sale window is open, the catalog crosses out the real daily price and daily quotes, bookings, and extension days charge that sale price. Before the start, between sales, and after the end, the real daily price applies. Hourly sale stays separate and still uses its own end time. Check availability shows SALE on days covered by any scheduled daily sale. Needs `supabase/migrations/20261223190000_product_daily_sales.sql`. Each daily sale badge needs `supabase/migrations/20261224160000_product_daily_sale_badge.sql`. Until that SQL is pasted, one daily sale can still be saved with an end time, and saving more than one sale or a future start is refused with a message naming that file. Until the badge SQL is pasted, daily sales still use the product sale badge. While a daily sale is on, the catalog shows that sale’s badge.

## Phase 59 — Archive stale draft and pending bookings (completed)

A `draft` or `pending` booking that stays in that status for 24 hours is archived and treated as cancelled. The customer list and booking page no longer show it, so the customer cannot cancel or delete it. Admin keeps the record, labeled **Archived**. The same expiry also runs when the customer list or booking is loaded, and from `/api/cron/expire-pending`. Needs `supabase/migrations/20261223180000_rental_archive_stale.sql`. Until that SQL is pasted, expiry still cancels the booking, and the customer can still see the cancelled row.

## Phase 58 — Booking notifications and late-fee reminders (completed)

Signed-in customers see the notification bell on the storefront and account pages, and Notifications in the account menu. A new booking writes an in-app **Booking received** notice and still emails the customer. Shop confirmation and approval stay in-app and by email. Pickup and return reminders write an in-app notice and email the customer. The return reminder says a late fee applies if the equipment stays out past the return time. The daily job also reminds on the return day, as a separate notice and email from the day-before return reminder. When a rental becomes overdue, the customer gets a late-return notice and email. The same reminder is not sent twice. No new SQL.

## Phase 57 — Commissioner commissions (completed)

A signed-in commissioner can open **Commissions** on `/commissioner` and see only their own unclaimed, collected, and waiting amounts. Unclaimed is earned after the shop approves the booking and is not paid out yet. Collected is marked paid by the shop. Waiting is the expected amount on bookings that are not approved yet. Booking lists and the booking page show the same payout status. Commissioners cannot mark a commission collected. `GET /api/commissioner/commissions` returns rental `uuid`/`code` and expense `uuid` only. No new SQL.

## Phase report template

After each phase:

```text
PHASE COMPLETED
Implemented:
Database changes:
API changes:
Security changes:
Tests:
Known issues:
Next phase:
```
