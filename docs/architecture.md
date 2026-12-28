# Architecture

JRY Rentals is a production rental management and booking platform.

**Current phase:** 33 — random rental booking code suffix.

## Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Frontend | Nuxt 3, Vue 3, TypeScript | SSR where useful, typed pages |
| UI | Nuxt UI 3 + Tailwind CSS v4 | Lucide icons via Iconify. UI 4 requires Nuxt 4, so Phase 0 stays on UI 3. |
| Utilities | VueUse, Zod | Client and server validation |
| Backend data | Supabase (PostgreSQL, Auth, Storage, RLS) | Identity, catalog, rentals, finance, and platform tables are migrated. Admin catalog APIs write through repositories. Product photos, payment QR images, maintenance images, and other uploaded files live in Supabase Storage (S3). |
| Server API | Nuxt server routes / Nitro | Secure operations, webhooks, cron |
| Email | Resend SMTP and/or Gmail SMTP | When both are configured, Resend is tried first and Gmail is the failover. New pending bookings email the shop (`jryrentals@gmail.com`) and the customer; receipt emails include a thank-you, social links, and an A4 PDF acknowledgement attachment; signup confirmation, password reset, booking confirmation, return thank-you with feedback link, pickup/return reminders, late-return notices, waiver-invite templates, and a weekly SQL database backup to the shop. Customer reminders also write an in-app notification. Signup confirmations and password-reset mail are sent by the API, not by Supabase Auth. Sends are logged in `email_logs`. |
| Payments | Provider-agnostic module (`server/services/payments`) plus admin QR methods | Sandbox adapter in Phase 8. Webhooks verify HMAC before any status change. Admins upload QR images in Phase 16. Admin voucher codes reduce the rental total at checkout. |
| Landing Advertise | `landing_popup_ads` + `landing_popup_ad_images` + `/admin/advertise` + `GET /api/advertise` | Many landing ads, each with up to 8 images, title, text, and optional link. Active ads show in one popup once per browser session. A Read more button appears only when the ad has a link. Admin sidebar **Advertise** manages them. |
| Social links | `social_links` + `social_ads` + `/links/[code]` + admin QR (`uqr`) | Admins manage buttons (optional icon + per-button color), promo carousel ads (image and/or voucher), and a unique page `code` for the QR/share link. The Social Media QR can open one assigned Promotion QR page instead of `/links/[code]`. |
| Promotion QR codes | `promo_qr_codes` + `/promo/[code]` + Admin → Social Media | Admins create one permanent QR per promotion and choose its content (headline, message, highlights, image, voucher, button) and style (theme, color, alignment, button shape). Flow: `server/api/admin/promo-qrs*` → `promo-qr.service.ts` → `promo-qr.repository.ts`. Colors and mapping live in `utils/promo-qr.ts`; `components/promo/PromoQrView.vue` draws both the public page and the admin live preview. A QR is disabled or re-enabled, never deleted or re-pointed. A promotion can run a random voucher giveaway (several vouchers with chances, optional "follow us first" rule): `server/api/promo/[code]/giveaway.*` → `promo-qr-giveaway.service.ts` → `promo-qr-draw.repository.ts` (`promo_qr_draws`). The browser side is `composables/usePromoGiveaway.ts`; the picking rule is `pickPromoQrGiveawayEntry` in `utils/promo-qr.ts`. Tracking: the page reports a visit through `composables/usePromoVisit.ts` → `server/api/promo/[code]/visit.post.ts` → `promo-qr-stats.service.ts` → `promo-qr-stats.repository.ts` (`promo_qr_visits`); the admin list gets visits and vouchers given for all promotions from two database functions (two calls, not one per promotion) and `buildPromoQrStats` in `utils/promo-qr.ts` groups them. Join Wi-Fi: a promotion can carry a guest Wi-Fi (`wifi_*` columns) saved through the same admin flow; `utils/wifi.ts` holds the password rules and the Wi-Fi QR text, and `components/promo/PromoWifiJoin.vue` (lazy-loaded by `PromoQrView.vue`) shows the button and the popup with the name, password, Copy, and Wi-Fi QR. |
| Registered devices | `equipment_assets` + `rental_asset_assignments` + `/devices/[code]` + `/devices/lookup` + `device_lookup_ads` + `settings.device_lookup_page` | Permanent per-unit QR; bag/Wi‑Fi unlock via matching active rental booking code; shared Settings main QR opens booking-code lookup for assigned unit details; promo carousel under the lookup form; page style (theme + accent) shared with promotion QR palettes via `utils/promo-qr.ts`; assign to rentals; usage = assignment history count. |
| Commissioner links | `/c/{referral_code}` (legacy `/c/{uuid}` still works) + optional `?commissioner=` on booking | Each commissioner shares a short personal link. Customer bookings through that link auto-assign commission; admin can still assign or clear manually on the rental. Admin → Commissioners shows bar-chart rankings for total booking commission and permanently linked customers. The commissioner portal at `/commissioner` lists their bookings and `/commissioner/commissions` shows only their unclaimed, collected, and waiting amounts. |
| Goal | `/admin/goal` + `GET /api/admin/goal` + `PUT /api/admin/goal/settings` | Monthly sales/expense forecast from history and recurring costs; editable buffer or fixed PHP goal (`settings.sales_goal`); MTD pace vs required chart; commissioner sales toward goal; bookings needed for profit; charts; Groq free-tier tips when configured, else rule-based tips. |
| Social QR giveaway | `/admin/giveaways` + `/links/[code]` + `/api/social-giveaway/*` | Optional Follow & win on the social QR page. Managed under Admin → Give Aways (above Vouchers). Enables a Manila day, win %, max winners, required buttons, voucher pool (`settings.social_giveaway`). Random rolls; ON does not guarantee winners. Claim requires an account (one claimed prize per account) and mints a unique 1-use code bound to that profile (`vouchers.owner_profile_id`). |
| Customer referrals | `/admin/referrals` + `/invite/{code}` + `/join-referral` + `/api/auth/referral*` + `/api/auth/wallet` | Existing customers and commissioners share a unique invite code or link. A person who is not yet registered can join, then after first sign-in the app asks for the code. Admin sets a peso amount for the inviter and a peso amount for the new account (`settings.referral_program`). Each successful invite adds to one wallet balance. Profile shows wallet amounts separately from voucher codes. The customer can apply that balance or one voucher on a booking, not both. This is separate from commissioner `/c/{referral_code}` booking links. |
| Vouchers | `/admin/vouchers` + `GET /api/admin/vouchers` | Admins create percent or fixed codes. The page shows shop-wide usage charts: most used codes, voucher types customers used, percent versus fixed, monthly uses, and used versus unused codes. Chart rows use voucher `uuid` and `code`. |
| Profile avatars | `/profile` + `/admin/account` + `/api/auth/avatar` | Signed-in users pick one of the profile avatars. No photo is uploaded. The default Multiavatar is used when `profiles.avatar_path` is empty. Public screens read the choice by profile `uuid`. |
| System health | `GET /api/admin/system-health` + `admin_database_health()` | Admin page for app/Supabase/DB size/storage/SMTP/Vercel status. No secrets in the payload. |
| Hosting | Vercel | Cron at 16:00 UTC (midnight Asia/Manila); recurring expenses are posted by a Cloudflare Worker cron (`cloudflare/recurring-expenses`) at the same time. Once a week the daily job emails a SQL backup to `jryrentals@gmail.com` |

React is not used.

## Directory map

```text
assets/css/            Design tokens and global styles
components/            Presentational Vue components
composables/           Vue composition helpers
docs/                  Living architecture documentation
layouts/               Public, admin, auth, and blank shells
pages/                 File-based routes
plugins/               App-wide plugins (server error logging)
public/                Static files
server/api/            HTTP controllers
server/middleware/     Request context
server/plugins/        Nitro hooks
server/services/       Business logic
server/repositories/   Data access
server/utils/          Server-only helpers (HMAC, cron secret match, email hashes)
supabase/              Migrations and seeds
tests/                 Automated tests
types/                 Shared TypeScript contracts
utils/                 Isomorphic helpers (pricing, dates, errors)
```

## Request flow

Protected business operations follow:

`Route / API handler → Service or Action → Repository → Supabase / PostgreSQL`

- Controllers stay thin and coordinate validation, auth, and responses.
- Services own business rules (availability, pricing, rental transitions, waiver acceptance, payments, receipts, analytics, expenses, scheduled jobs, reports). A rental is created as `draft` only when the pickup date is today or later in Asia/Manila, a pickup time is set, return is the same clock time on the return date, stock is still free after occupying rentals (`draft` and later open statuses), and the window does not overlap admin-blocked dates. A 1-day rental picked up at 1:00 PM is due back at 1:00 PM the next day, and the database price trigger uses that same day count when it writes the saved total. Equipment with hourly rental enabled can also be booked for 1 to 24 hours at the admin hourly rate; that return is the pickup time plus those hours, and the same trigger prices it from the hour count. An hourly discount is either a less per hour or a number of hours off, and it starts only when the booking reaches the minimum hours set on that equipment. An hourly booking’s late fee is the equipment’s hourly late fee for each hour late. Daily bookings keep the daily late fee and the daily less. Weekly display is 7 times the daily price, and 7 times the sale daily price while a daily sale is active. An administrator can schedule more than one daily sale on equipment, each with its own start, end, and Sale badge text. Sales on the same kit cannot overlap, and one sale cannot start at the same time another sale ends. A new or changed start cannot be in the past, and it cannot fall on a day that already has a daily sale running. A daily sale charges the lower sale daily price only while that window is open, then the real daily price again. An equipment hourly sale is separate: it charges the lower hourly sale price until its own end time, then the real hourly rate again. During a daily sale, Less per day still applies unless the admin turns it off for that sale. During an hourly sale, the hourly discount still applies unless the admin turns it off for that sale. Each product sets a less-per-day amount and the number of days that turn it on. A booking that reaches that length subtracts `less × days × quantity`. Customers pay the rent plus the deposit. After the return time, an administrator marks the rental done and that deposit leaves the paid amount so sales keep the rent. Product availability uses that pickup/return window: the return day stays closed until that clock time, then later pickup slots open. Check availability, quotes, and date pickers all use the same overlap. Date pickers mark days that already have a booking; crossed-out days have no free pickup time. The operations calendar shows drafts and return mornings as booked. An administrator can create that draft for a client on `/admin/rentals/new`, then send the guest waiver link from the rental. An administrator can finish that draft, change pickup date, return date, and pickup time on the continue form (including a shop time that has already passed today), upload identity photos on the continue form, and have the customer agree and sign there. An existing booking keeps the kit price saved on its line after a catalog or sale price change; extra days or hours past the current return use the price in effect then. Continue also auto-creates a guest `/waivers/sign/{uuid}` link the shop can copy or open. After it is signed, continue shows an admin-only `/admin/rentals/{uuid}/waiver` link; customers cannot open that signed PDF. That guest page always shows the Equipment Rental Agreement; unsigned rentals get the agree-and-sign form, and after it is signed the customer can still photograph a government ID and selfie in the browser without signing in. An administrator can change a signed open rental back to unsigned so it can be signed again; the previous signature is audited. After the waiver and identity documents are on file, an administrator can mark the rental paid as a full payment (rent plus deposit) or a partial payment of a lesser amount; a shop payment is written for what was collected, that share appears in sales, and any remainder shows as Balance unpaid until it is settled. Customers still sign the current waiver before they photograph identity documents in the browser. Administrators upload those photos and do not use the camera. Identity photos are compressed in the browser when possible, then compressed to JPEG on the server before they are written to Supabase Storage (S3). Customer and guest capture screens show an ID placement frame and a selfie-with-ID pose guide. The Government ID camera detects a card in that frame, fills that card with a light blue 75% opacity shape on the live preview as the ID moves or tilts, then checks that the card is sharp. After the ID photo or the selfie photo is taken, a modal shows that photo larger so it can be kept or retaken. A missing ID or a blurry photo still opens that larger view with the retake reason, and it is not kept for upload. Tapping either saved photo opens the same larger view again. A blurry government ID or selfie is also rejected on the server before the files are stored. On the admin rental, **Show details** asks `GET /api/admin/rentals/[id]/identity/details` for the name, age, birthday, address, and ID number read from the government ID. Those fields stay off customer and guest payloads. Moving it to `pending` requires a signed waiver and identity documents and is the step that occupies inventory. An admin must confirm that request before payment. If a `draft` or `pending` booking stays in that status for 24 hours, it is archived and cancelled, those dates open again, and the customer can no longer view it. Admin still sees the record labeled Archived. Admin rental screens label an open booking **Return** in a warning color from its return day until it is marked done; same-day bookings wait for the return time (`adminRentalBadgeStatus` in `utils/rental.ts`). That submit also emails `jryrentals@gmail.com`. KPI math lives in `utils/analytics.ts`. Recurring dates live in `utils/expense.ts`. Cron due-date rules live in `utils/cron.ts`. Report totals and CSV live in `utils/report.ts`. Payment HMAC, cron secret matching, and email payload hashes live in `server/utils` so Node `crypto` never enters the browser bundle. Payment, receipt, and cron writes use the service-role client because customers cannot insert those rows.
- Repositories own queries. They never expose internal primary keys in public payloads.
- Vue components do not call Supabase service-role APIs or contain pricing/availability rules. Customers choose By the day or By the hour on the product page. `/rentals/new` and the waiver keep that booking type; dates, pickup time, and hourly hours can still change. Customers open `/rentals/new` with the kit slug, dates, and that billing choice in the query. That page follows the current query, so a booking URL still opens the request form when `/rentals/new` was already open without a product. The landing Check availability calendar, the product page date calendar, and `/rentals/new`, when the customer is signed in, show green or grey day circles from the public calendar for today and later dates, an orange badge from `GET /api/availability/holds` for that customer's draft or pending dates, and the word SALE under the circle on days listed in `dailySaleDates` or `hourlySaleDates`. Past days do not show a circle or SALE. Guests keep the crossed-out booking calendar without those status labels. Customer pickup-time lists hide times that have already passed in Asia/Manila. The public chat asks the server; the chat service matches catalog names (including JBL and other kits), quotes through `quoteRental`, and loads unavailable dates from the availability calendar so the assistant can say whether a requested day is booked, blocked, or free. Naming equipment without a date returns the booked days for the next 30 days. Short follow-ups reuse recent kit/date context and structured **conversation memory** from the current message thread (including booking IDs and waiver links the assistant already sent); the widget restores that thread from sessionStorage for the browser tab only — no cross-user chat learning; use-case questions (wedding, internet, 360) get kit recommendations. Guests and signed-in customers can book in chat through a guided collect (required email, name/phone with reuse when already on the account, bookable kits only — never Available soon, then dates). On confirm, chat creates a draft via `createChatGuestRental`, emails a one-time login password (new email) or magic link (existing email), and returns a guest waiver invite URL plus the booking `code` with a Facebook handoff. The temp password is never shown in chat. When a signed-in **admin** asks to book for a customer (or walk-in) with kit and dates filled, chat creates the draft via `createAdminRental` and returns/sends the guest waiver invite URL via `sendAdminWaiverInvite` (same rules as Admin → New booking). Groq uses medium reasoning effort when available. For loose or non-English wording the chat service first asks Groq for a structured reading of the turn (`utils/chat-understanding.ts`: intent, kit, dates, quantity, name), validates it, and lays it over the built-in reader (`overlayChatUnderstanding`); pricing, availability, the review, and saving the booking stay in `quoteRental` and the guided-book steps. The assistant prompt also includes the public How it Works steps.
- Paid kit add-ons live in `addons`, are linked per product, and use simple stock (open rentals hold units; not date-windowed). Two add-ons can be bound in `addon_bindings` so they rent as one group: the catalog, kit links, and booking screens show both names with the combined price, and the server expands a selection so one member cannot be rented alone. Optional reference images are stored in public `addon-images` and shown as icon thumbs with a modal preview. Customers select them on booking; the server prices and persists `rental_addon_items` (one line per item). Admins can add or remove lines on the continue form; totals and paid-payment balance/refund sync follow. Deposit stays on the kit only.

## Runtime boundaries

**Browser**

- Public Supabase URL and anon key only
- Password sign-in calls `POST /api/auth/login`, then the browser stores the returned session. Five failed password attempts lock that email for 5 minutes, and **Sign in** stays disabled until the wait ends
- The landing page reads `GET /api/advertise` and shows the active ads in one popup once per browser session. An ad with several photos loops those photos smoothly in one direction, continuing from the last photo into the first
- Session cookies managed by `@nuxtjs/supabase`
- No service-role key, SMTP password, payment secrets, or cron secrets

**Server**

- Service-role client (`getSupabaseAdminClient`) for privileged work
- Admin catalog writes (product info and prices) after `requireAdmin`
- Payment webhooks, email sends, cron jobs
- Structured JSON logs with redacted secrets

## Layouts

| Layout | Use |
| --- | --- |
| `default` | Public marketing and catalog |
| `admin` | Operations console (desktop sidebar, mobile drawer) |
| `commissioner` | Commissioner bookings and commissions |
| `auth` | Sign-in, register, password reset |
| `blank` | Isolated flows such as print receipts and the public maintenance page |

After sign-in, the app loads `profiles.role` from `GET /api/auth/me` and sends the account to its home: administrators open the operations console, customers open `/dashboard`. The header Account control uses the same home. Administrators who open `/dashboard` are redirected. Admin pages still use the `admin` middleware, which allows access only when the database role is `admin`. Do not trust a role value from the client. An administrator can change their own name, password, and avatar on `/admin/account`. Customers and commissioners pick an avatar on `/profile`. The server writes the choice to `profiles.avatar_path`. Avatars elsewhere load the choice from `GET /api/profiles/:uuid/avatar`, or keep the default generated Multiavatar when none is saved. Another administrator can promote a customer to a system user from `/admin/customers`.

When an administrator enables maintenance, visitors are sent to `/maintenance` and public storefront APIs return 503. Public storefront pages show a floating chat-support widget on the bottom-right edge. The maintenance page keeps an in-page chat. Admins can still sign in and use `/admin`. Auth, health, cron, and payment webhook routes stay available.

## Design system

- Brand: JRY Rentals logo, charcoal and accent blue (`lumen` token scale)
- Neutral: Tailwind `stone`
- Type: Geist
- Currency display: PHP (`en-PH`)
- Business timezone: `Asia/Manila`
- Motion is short and disabled under `prefers-reduced-motion`
- Public catalog, category, advertise, FAQ, and landing feedback reads use a short cache: 60 seconds in the server isolate and the browser tab, and `Cache-Control: public, max-age=30, stale-while-revalidate=60`. Admin saves clear the server copy. Availability, bookings, account, payment, and admin routes stay live and send `cache-control: private, no-store`
- Route changes read `GET /api/maintenance?scope=status` and reuse that answer for 30 seconds in the browser and 10 seconds on the server. Saving maintenance settings updates both right away for that admin
- Admin and commissioner route guards reuse the profile loaded for the current user. Every admin API still checks the role on the server. Pages with independent requests start them together with `Promise.all`
- Default Open Graph image is `/og.png` (JRY Rentals logo). Feedback links use `/og-feedback.png`, which shows the logo and the rating screen. The landing How It Works section loads `GET /api/feedback/showcase` (masked customer names; admins can hide individual answers). The section shows one card per customer whenever there are enough customers, and a customer with several answers takes turns on one card. The card that fades out and in is picked at random, not left to right, and is not the one that just changed when another can. Only one card changes at a time and a spot is never left empty. When every waiting answer belongs to a customer who is already on a card (for example four customers, one with two answers), the same customer may be on two cards for a moment; the next change goes to a card that clears the repeat (`utils/feedback-showcase.ts`, `components/landing/CustomerFeedbackShowcase.vue`). Account, auth, and admin paths are `noindex, nofollow`
- `/robots.txt` and `/sitemap.xml` list public URLs only (home, catalog, category filters, about, FAQ, privacy, terms, cookies, and every public product slug when Supabase is connected). Search results, catalog pages after the first, and category pages with nothing to rent are `noindex`, and empty categories are left out of the sitemap. Private routes also send `X-Robots-Tag: noindex, nofollow`
- Public pages include Open Graph, Twitter, canonical, and JSON-LD (`LocalBusiness`, `WebSite`, `HowTo`, `CollectionPage`, `AboutPage`, product `Offer`)
- The main domain is `https://jryrentals.online` (`WEBSITE_URL`). Canonical links, sharing tags, JSON-LD, `robots.txt`, and the sitemap get their address from `canonicalOrigin` in `utils/seo.ts` (pages call `useSiteOrigin()`), which replaces the older addresses `jryrentals.vercel.app` and `www.jryrentals.online` with the main domain. `vercel.json` redirects `www.jryrentals.online` to it. Emails, QR pages, and auth redirects still read `NUXT_PUBLIC_SITE_URL` directly
- Page titles and descriptions come from `rentalPageTitle` and `productMetaDescription` in `utils/seo.ts`, so every catalog and product page names the equipment, that it is for rent, and Davao City. The product `Offer` is marked as a rental (`LeaseOut`, price per day) sold by the shop; it does not claim the maker's brand
- Pages reached only from a QR (`/promo/[code]`, `/links/[code]`, `/devices/[code]`) are `noindex, follow`
- The home page shows the Google Search Console and Bing Webmaster ownership tags when `NUXT_PUBLIC_GOOGLE_SITE_VERIFICATION` or `NUXT_PUBLIC_BING_SITE_VERIFICATION` is set
- Responses set `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, and a restrictive CSP (`frame-src` / `object-src` allow `'self' blob:` for waiver PDF preview). Vercel also sends HSTS.

## Error handling

- `AppError` carries a user-safe message, HTTP status, and stable code.
- `toClientError` strips stack traces and database details. A technical failure is logged on the server and the screen says to contact the admin for support.
- Server logs use `server/utils/logger.ts` and never print secrets.
- `error.vue` renders friendly 404 and 5xx pages. A failed server request, including a development build failure, logs the real error and shows a page that asks the visitor to contact the admin. The response does not include a stack trace, file path, or source line.

## Environment

See `.env.example`. Nuxt maps `NUXT_*` variables onto `runtimeConfig`. Public keys use `NUXT_PUBLIC_*`.

## Related documents

- [Database schema](./database-schema.md)
- [API](./api.md)
- [Security](./security.md)
- [Deployment](./deployment.md)
- [Phases](./phases.md)
