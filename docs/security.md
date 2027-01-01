# Security

Security is enforced in the database and on the server. Frontend route guards are a convenience, not a control.

## Secrets

Never commit `.env`. Never send these values to the browser:

- `SUPABASE_SERVICE_ROLE_KEY`
- `RESEND_API_KEY`
- `SMTP_PASS`
- `PAYMENT_PROVIDER_KEY`
- `PAYMENT_WEBHOOK_SECRET`
- `CRON_SECRET`
- `GROQ_API_KEY` (optional; free Groq key for the maintenance chat)

The browser may receive `NUXT_PUBLIC_SUPABASE_URL` and the anon / publishable key only.

## Headers

Nitro sets `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, and CSP on every response. The site cannot be framed (`frame-ancestors 'none'`). CSP allows `frame-src` / `object-src` of `'self' blob:` so the admin waiver PDF preview can render a same-origin blob. After cookie consent, GTM may load from `https://www.googletagmanager.com` and send measurement hits to Google Analytics hosts. Other third-party scripts stay off the page.

Production also sends `Strict-Transport-Security` and drops `'unsafe-eval'` from `script-src`. Inline event attributes are blocked. `Cross-Origin-Opener-Policy` is `same-origin-allow-popups`, and API responses send `Cross-Origin-Resource-Policy: same-origin`. Waiver, feedback, confirm, and reset-password pages use `Referrer-Policy: strict-origin` so link tokens stay out of referrers.

## Request guard

`server/middleware/01-z-request-guard.ts` runs before every API route:

- Writes sent by a browser from another site are rejected with 403. Cron and the payment webhook are exempt and keep their own secret checks.
- JSON bodies over 2 MB and uploads over 40 MB are rejected with 413.
- Each IP may make 600 API requests a minute.
- Every `/api/admin/*` route requires an admin and every `/api/commissioner/*` route requires a commissioner before the route runs.
- `x-request-id` is kept only when it is a short plain value.

## Authentication

- Supabase Auth: email/password, Google OAuth, verification, password reset. Password-reset mail is sent by `POST /api/auth/forgot-password` through Resend SMTP, not by Supabase Auth.
- Password sign-in goes through `POST /api/auth/login`. Five failed password attempts for the same email lock that sign-in for 5 minutes. The lock stores a SHA-256 hash of the email, never the password. During the wait, `/login` keeps **Sign in** disabled for that email. `POST /api/auth/login-lock` only reports whether that email is locked. Google sign-in is unchanged.
- Session cookies via `@nuxtjs/supabase` (`useSsrCookies`). Do not set `httpOnly` on those cookies; the browser client must persist them after Google and email sign-in so `/api/auth/me` can see the session
- API auth also accepts the session access token as `Authorization: Bearer`
- A missing profile fetch is not treated as “needs policies.” Only a loaded profile without Terms or Privacy versions goes to `/accept-policies`
- No access tokens in `localStorage`
- The browser attaches the access token only to same-site requests. The server never attaches a session to the shared `$fetch`, so one visitor's session cannot reach another visitor's render.
- Sign-ins for the same email run one at a time, so parallel guesses still count toward the lock.
- Post-login redirects accept only same-site paths without backslashes or control characters.
- Register and resend-confirmation may include an optional `next` return path. The server keeps it only when it is a safe same-site path, then puts that path on the confirmation link. A storefront or hosted booking path can therefore survive sign-up and email verify.
- Named middleware (`auth`, `guest`, `admin`, `customer-home`) — not a global login wall, so the catalog stays public
- After sign-in, the server-loaded profile role chooses the account home. Administrators are sent to the operations console so they do not open `/admin` by hand. Commissioners are sent to `/commissioner`. Customers stay on `/dashboard`. A signed-in customer or commissioner who opens an `/admin` page is sent to their own account home. A commissioner who opens `/dashboard` is sent to `/commissioner`. A commissioner who rented as a customer can open `/my-rentals` and see only those own bookings.
- Google sign-in uses the same cookie session. New Google accounts without stored Terms/Privacy versions must accept them once. Accounts that already signed up are not sent back to that screen. The profile email is the Google account email. A blank profile name is filled from the Google name and is not overwritten after the customer saves a name. Profile save sends the signed-in session. A deleted account cannot load or update the profile. An administrator can restore that same profile from Admin → Customers. Restore clears `deleted_at` and lifts the sign-in ban.
- Auth forms use `method="post"` and `@submit.prevent` (do not use `UAuthForm`)

## Authorization

Roles live on `profiles.role` (`admin` | `customer` | `commissioner`).

Admin pages require:

1. Authenticated session
2. Role loaded server-side
3. RLS policies that match that role

Clients cannot change rental status, payment status, or another user’s records.

## Row Level Security

RLS is enabled and forced on every application table.

Landing Advertise (`landing_popup_ads` and `landing_popup_ad_images`) is forced RLS. The public may read active ads and their images. Only administrators can change them. Public `GET /api/advertise` never returns the storage path or database id. Optional `linkUrl` values must be `http` or `https`.

Profile rules:

- Authenticated users can select their own row (`user_id = auth.uid()`)
- Profile avatar choices (`profiles.avatar_path`) are written only by the server after the signed-in user picks through `PATCH /api/auth/avatar`. Clients have no update grant on that column. The server accepts only the known avatar ids. Public `GET /api/profiles/:uuid/avatar` returns only the choice id. Deleted accounts return no choice.
- Customer invite codes (`profiles.invite_code`) and `invite_prompted_at` are written only by the server. Each invite code is unique and cannot match a commissioner booking code. Public `GET /api/referrals/:code` returns validity only. A new account may claim one code once after signup; skip is final. A returning account, or an account that already has a booking, cannot claim. Self-referral is rejected. `customer_referrals` is forced RLS; customers read only rows where they are the inviter or the joiner. Admin reward amounts live in `settings.referral_program` and are never taken from the client at claim time. Wallet balances (`referral_wallets`, `referral_wallet_entries`) are forced RLS; a customer reads only their own rows, and credits or spends go through the server. `rental_requests.wallet_amount` is written only by the server. A booking can use wallet credit or one voucher, not both. Admin → Referrals lists invite counts by user.
- Admins can select all profiles via `public.is_admin()`
- Users may update only `first_name`, `last_name`, `phone`
- A trigger rejects changes to `role`, `user_id`, and `uuid` unless `app.allow_role_change` is set for the current transaction
- New users always receive `role = 'customer'` from a security-definer trigger
- Late fees are computed on the server from the booking return time; clients never send an amount except a `custom` fee, and only administrators can change the type, void, restore, or record payment. A commissioner can view the late fee on their own booking and cannot change it. An hourly booking uses the equipment hourly late fee for each hour late. Daily bookings keep the waiver day schedule. `rental_late_fees` has RLS forced, no anon or customer access, and admin-only select.
- Only administrators may arrange an hourly booking’s hours/window or convert hour → day on `PATCH /api/admin/rentals/[id]/continue` (`requireAdmin`). Day → hour is rejected; daily bookings gain extra hours only through admin hourly extensions. Active extensions must be cancelled before hour → day. Customers cannot change `billing_unit`. A commissioner can edit dates, quantity, client name, phone, and notes on their own booking through `PATCH /api/commissioner/rentals/[id]/continue`, and still cannot change `billing_unit` or hourly length. A customer booking keeps the daily or hourly choice from the product page on `/rentals/new` and on the waiver. A guest waiver date change rejects `hours` on a daily booking and keeps an hourly booking hourly. Continue, customer reschedule, and a guest waiver date change keep the kit price saved on the booking. Extra days or hours past the current return use the current catalog price. Clients cannot send a replacement kit price.
- New rental booking codes stay `JRY-YYYYMMDD-#####`, but after `20261201140000_rental_code_random_suffix.sql` the last 5 digits are random (not from `rental_code_seq`) and checked for uniqueness before issue, so sequential guessing of nearby codes is harder.
- Role promotion is `POST /api/admin/customers/[uuid]/promote` after `requireAdmin`. The service-role client calls `promote_profile_to_admin(uuid)`. `POST /api/admin/customers/[uuid]/commissioner` calls `promote_profile_to_commissioner(uuid)` and only a customer can become a commissioner. Clients cannot send `role`. Commissioner booking APIs require that role and use the service-role client. Public share links `/c/{referral_code}` (legacy `/c/{uuid}` still works) open that commissioner’s own storefront. The storefront uses the main website pages and lists only equipment assigned to that commissioner. Booking uses the same `/rentals/new` flow with `host`. The public storefront payload returns the commissioner uuid, referral code, name, and listed hosted equipment. It does not return email, phone, or the shop commissioner price. `GET /api/commissioner/dashboard` returns only the signed-in commissioner’s booking counts, commission amounts, assigned device count, recent booking codes, and chart series built from those same bookings. The server filters by the loaded profile id and ignores any commissioner id from the client. `GET /api/commissioner/calendar` returns only the signed-in commissioner’s bookings for that month. The server filters by the loaded profile id and ignores any commissioner id from the client. Commissioner rental APIs return only that commissioner’s bookings. The booking detail returns that client’s name, email, and phone, and the late fee for that booking. They show waiver and ID status without ID photos or ID readings. A commissioner can view the late fee. Only administrators can change the type, void, restore, or record the late fee payment. Accept, payment, balance collection, confirm, edit, extension, waiver-link send, feedback send, and device assignment on those bookings still check ownership on the server. A commissioner can confirm only their own booking. A commissioner can assign a device assigned to them on a storefront booking, or a borrowed device the owner approved on any rental that commissioner owns. On `/commissioner/equipment`, a commissioner sees assigned devices and devices they requested from another commissioner. A booking page can still list another commissioner’s matching devices with availability only, so a borrow can be requested for that rental. `GET /api/commissioner/products` and a new commissioner booking accept only assigned or requested equipment. Borrow requests stay on the server. The owner approves or declines. The list does not return serial numbers, prices, emails, phones, bag, or Wi-Fi secrets. Optional `commissionerUuid` on `POST /api/rentals` only assigns when the uuid is an active commissioner; the shop can still override with `PATCH /api/admin/rentals/[id]/commissioner`. A commissioner can book one piece of equipment for a client. `GET /api/commissioner/customers` returns only that commissioner’s own clients. `POST /api/commissioner/rentals` accepts `customerUuid` only when that client is already on that commissioner’s bookings or linked to them. Another customer’s uuid returns 404. The booking is stored on the client and on `rental_requests.commissioner_id`. It is created as `pending`, so it holds the dates until an admin or that commissioner confirms it, an admin or that commissioner cancels it, or an admin deletes it. A commissioner-recorded payment prints that commissioner’s name on the receipt as Received by. Only administrators can delete bookings. `20261020000000_admin_only_rental_delete.sql` drops the customer draft delete policy; the server removes a half-created draft with the service-role key. Those holds are not cancelled by the 24-hour unconfirmed-request job. An administrator can assign a commissioner on the continue form. The commission is snapshotted on the rental from the equipment’s commission per day. An admin assignment on a shop rental still uses commission per day. A booking from the commissioner link or storefront stores commission per day as 0 and records the commissioner markup instead. That storefront booking stays with that commissioner. `commissioner_daily_price`, hosted booking split columns, and `commissioner_hosted_devices` are server-only. The commission expense is written once the booking is approved (and kept through completion), as unclaimed (`pending`). Unpaid extensions are left out until an admin marks them paid. An admin marks it collected (`paid`) on `/admin/commissioners`. A commissioner can list only their own commissions on `GET /api/commissioner/commissions`; the server filters by the signed-in profile and does not accept a commissioner id from the client. Commissioners cannot mark a commission collected. Cancel, delete, or clearing the commissioner voids any unclaimed commission expense; a collected one stays as history. Admin customer and system-user lists include the sign-in email from Auth. That email is not returned on public or guest waiver payloads. Admins change their own password on `POST /api/auth/change-password` after the current password is checked. That route is admin-only.

Phase 2 additions:

- Public catalog read is limited to active products and categories
- Customers insert rentals only as `draft` or `pending` for their own profile
- Customers cannot write `payment_transactions`, `receipts`, `expenses`, `email_logs`, or `audit_logs`
- Accepted waiver versions cannot be updated or deleted. Publishing `JRY-WAIVER-v1.2` only rotates `is_current`; signed `JRY-WAIVER-v1.0` and `JRY-WAIVER-v1.1` bodies stay frozen. v1.2 states that a late fee applies once equipment is not returned by the agreed return time: less than 6 hours is ₱300, 6 hours up to 12 hours is half a day of the rented item, and more than 12 hours is charged as 1 day of rent.
- `expense_occurrences` is unique on `(recurring_expense_id, occurs_on)` for idempotent cron
- Storage: public `product-images`, public `payment-qr-images`, public `maintenance-images`, public `addon-images`, private `private-documents` (path prefixed by `auth.uid()`)

Phase 3 additions:

- Catalog mutations require an authenticated admin session (`requireAdmin`) plus a 40/min rate limit
- Product delete (`DELETE /api/admin/products/[uuid]`) is rejected with 409 when `rental_items` or `rental_asset_assignments` exist so rental history is preserved. Unused images and assets are removed only when delete is allowed
- Product, category, image, and asset payloads are strict Zod schemas and reject internal `id`
- Product `slug` is derived from the product name on the server. Clients cannot send `slug`
- Public catalog mappers expose `uuid` / `sku` / `asset_code` only
- Admin mutations write `audit_logs` through `write_audit_log` without failing the save if audit insert fails
- `product_price_history` is admin-only (select/insert). Customers cannot read or write it. Product saves append changed price fields without failing the save when the history table is missing; `GET /api/admin/price-history` then returns `ready: false` with the SQL file name

Phase 4 additions:

- Public catalog APIs use the anon/session client so RLS limits reads to active or coming-soon products and active categories. Coming-soon kits cannot be quoted or booked.
- Public list queries reject `status` and internal `id`
- Public product payloads omit operational inventory counters
- Public catalog payloads null out price amounts the admin marked hidden; quote and booking APIs still use the stored amounts
- Catalog GETs are rate-limited at 80 requests / minute / IP

Phase 5 additions:

- `GET /api/availability` uses the anon/session client and `product_booked_quantity` (security definer). Capacity is the count of equipment assets with status `available` when the kit has assets; the server reads those statuses with the service-role client and returns only availability, never asset rows
- Public catalog `inStock` uses the same Available-asset count on the server. Asset statuses stay admin-only
- Availability queries reject internal `id` and require `uuid` or `slug`
- Pages display API results only; overlap math stays in `utils/availability.ts` and SQL
- `GET /api/availability/calendar` uses security-definer `product_occupying_ranges` and `product_blocked_ranges` and returns booked dates, pickup/return windows, and public sale days only, never rental, customer, or blocked-date identifiers
- `GET /api/availability/holds` requires a signed-in session, reads only that customer's `draft` and `pending` rows, and returns covered dates only
- Admin blocked dates are written only through admin APIs. The public table is not granted to `anon`
- `GET /api/admin/calendar` requires an admin session and returns rental `uuid`/`code` plus blocked-date `uuid` / product `uuid` only, never database primary keys
- `GET /api/admin/sales` requires an admin session, reuses paid-sales report rules, and returns payment `uuid` plus rental `uuid`/`code` only
- `GET`/`PATCH /api/admin/settings` require an admin session. Clients cannot change `currency` or `timezone`. The payload uses `uuid` only
- `GET /api/admin/system-health` is admin-only and rate-limited. It returns status flags, hostnames, project ref, sizes, and Vercel metadata — never service-role keys, SMTP passwords, cron secrets, or webhook secrets. `admin_database_health()` is granted to `service_role` only
- `GET /api/admin/audit-logs` is admin-only and read-only. Payloads use log `uuid` and actor profile `uuid`. Secrets in stored JSON are redacted. Rows are never updated or deleted from this API
- Storefront visits save the request public IP and country on `site_visits` (`POST /api/visits`). The client cannot supply the IP or country. Private and loopback addresses are dropped. Customers and anon cannot read the table; admins list it at `GET /api/admin/site-visits` on Admin → Audit Logs → Audit logs ips. Public APIs never return stored visit IPs or countries

Phase 6 additions:

- Rental create/list/detail/cancel require a signed-in session; RLS keeps rows to `current_profile_id()`
- Customers may insert only `draft` or `pending`, and may cancel those statuses
- Quotes and totals are computed on the server; clients cannot send `totalAmount` or `status: approved`
- Failed draft inserts can be deleted by the owner so incomplete rentals are not left behind
- `DELETE /api/admin/rentals/[id]` is admin-only. Customers cannot delete another account's rental. The delete is audited and cascades dependent rental rows.
- Voucher codes are admin-generated. Customers cannot list or enumerate `vouchers`. The one exception is `GET /api/auth/vouchers`, which returns only the caller's own personal codes: the server resolves the profile id from the session (never from the request), reads with the service-role client, and filters to vouchers owned by that profile or earned as a feedback reward on that profile's bookings. It returns the code, discount label, dates, and state, never the internal name, owner id, or template code, and is limited to 60/min/user. They submit a code to `POST /api/rentals/[id]/voucher`; lookup and money updates use the service-role client. Discount math stays on the server. Customers may select only their own `voucher_redemptions`. First-time-only vouchers are enforced server-side by checking the authenticated account email’s prior `rental_requests` history (excluding the current rental, drafts, cancelled, and rejected).
- A voucher may be applied or replaced only while the rental is `draft`, `pending`, or `awaiting_payment`. Paid rentals cannot change a discount. One redemption per rental.
- A commissioner can apply or remove a voucher on their own booking through `POST` / `DELETE /api/commissioner/rentals/[id]/voucher` after `requireCommissionerClient`. Another commissioner’s booking returns 404. Shop codes follow the same date, use, and first-time rules. A personal code is allowed when `owner_profile_id` is the booking customer or the signed-in commissioner. The client cannot send an owner id. Discount math stays on the server. 20 / minute / commissioner.

Phase 7 additions:

- Customers accept only the current published waiver, bound 1:1 to a rental they own
- Clients cannot send `id`, `ipAddress`, or `userAgent`; the server records IP, user agent, and an audit log
- Accepted versions cannot change `title`, `body`, `version`, or `uuid`; `is_current` may rotate so a newer version can be published
- Customers may re-read versions they signed after a newer current version is published
- Signature payloads are PNG data URLs with a size cap; accept is limited to 20/min/user
- The chat's AI reading of a turn (kit, dates, quantity, name) is advice only. It is validated on the server (catalog kit, valid dates from today onward, name parts the visitor typed), never supplies an email or phone, and cannot create a booking: a draft is saved only after the review was shown and the visitor confirmed. Links are stripped from the transcript sent for that reading, so waiver tokens are not included.
- Chat may change or cancel a booking only for the signed-in customer who owns it, and only after that customer confirms in the chat. It calls the same draft reschedule and unpaid cancel services as the booking page. A booking code, chat memory, or guest session is not enough. Chat booking changes are limited to 10 an hour per account. While the site is in maintenance, chat does not change or cancel bookings.
- Gear suggestions may use Groq browser search. The search question drops emails, phone numbers, links, and booking codes. Code execution is not enabled. Shop prices, stock, and cancellation rules are not taken from the web, and links outside the shop are stripped from the reply.
- Public `POST /api/maintenance/chat` may create a draft for a guest when the guided book slots are complete. Email is required (placeholder `@guests.jryrentals.online` addresses are rejected). The server uses the service-role client, `ensureBookingCustomer`, and the same stock occupancy as customer `createRental`. Creates are rate-limited (5/hour/IP and 5/hour/email). The waiver invite is minted with `created_by` null and audited as source `chat`. New emails receive a one-time login password by email; existing emails receive a magic link (password is not overwritten). Responses expose only booking `code` and the one-time waiver URL — never internal ids or Auth passwords in the chat JSON. For an existing account the waiver URL is emailed instead of shown in chat.
- An administrator may create a client booking with `POST /api/admin/rentals` using only the equipment and dates. Name, email, and phone are optional. The rental is stored on a customer profile, not the admin. A new email is opened with the service-role Auth admin API; the generated password is never returned or emailed. With no email, the server opens a placeholder customer at `booking.<random>@guests.jryrentals.online`. That address is never emailed or returned on the waiver link. The create response includes a one-time `waiverUrl`. On that link the customer can change the pickup date, return date, and pickup time while the rental is still an unsigned draft. Availability for that change ignores this rental, and the public calendar API does not accept an exclude id. They must enter any missing name, email, and phone, and photograph ID documents if they are not already uploaded, before the waiver can be signed. An existing customer is chosen by profile uuid. The route is admin-only. An administrator may finish a customer `draft`, change pickup date, return date, and pickup time (including a shop time that has already passed today), record an in-person waiver signature, and send a guest sign link. A commissioner may send that same guest sign link for their own unsigned open booking through `POST /api/commissioner/rentals/[id]/waiver-invite`. Another commissioner’s booking returns 404. After it is signed, the shop can copy an admin-only `/admin/rentals/{uuid}/waiver` URL; `GET /api/admin/rentals/[id]/waiver-pdf` requires an admin session. An administrator may `DELETE /api/admin/rentals/[id]/waiver` on an open signed rental to set it unsigned so it can be signed again; the previous signer, time, and version are audited and the signature image is not stored in that log. `rental_waiver_invites` is forced RLS; anon and authenticated have no grants. Only a sha256 token hash is stored. Public lookup compares the query `token` with a timing-safe hash check
- Invite pages and APIs stay available during maintenance. `/waivers` is `noindex` and is disallowed in `robots.txt`. Tokens are never returned in JSON after send except as the one-time `waiverUrl` for the admin or commissioner who created it. Email is optional so the shop or that commissioner can copy the link and send it another way. The same token can submit contact details and identity photos captured in the browser before the waiver is signed, and can still submit identity photos after sign. Guest identity responses never include storage paths or signed URLs. `Permissions-Policy` allows `camera=(self)` so customers can photograph an ID on that page.

Privacy Policy additions:

- Privacy acknowledgment is separate from Terms acceptance, optional marketing consent, and the rental waiver
- The current Privacy Policy and Terms versions are stored on the profile and again on each waiver acceptance
- Customers may update marketing preference and acknowledge the current policy or Terms; they cannot change `role`, `user_id`, or `uuid`

Phase 8 additions:

- Customers cannot insert or update `payment_transactions`; the server uses the service-role client
- Create/verify require a signed-in owner; webhook has no session and rejects unsigned or tampered bodies
- Clients cannot send `amount` or `status`; amount is the rental total in PHP
- One open (`pending`/`processing`) payment per rental
- Paid payments cannot transition to `failed`
- Customers may cancel `awaiting_payment` only when no paid payment exists; open intents are cancelled with the rental

Phase 9 additions:

- Customers cannot insert receipts or email logs; issuance and sends use the service-role client
- One receipt per payment; email sends are idempotent on `(template, payload_hash)`
- Receipt snapshots omit internal ids
- Reminder sends require an admin session
- A signed-in reader can email a receipt they can already open. The address is the one they submit. The same receipt is sent once to each address (`receipt.copy` plus that address)
- `RESEND_API_KEY` / `SMTP_PASS` stay on the server; missing Resend credentials log a failed send and do not roll back the receipt

Phase 10 additions:

- Analytics, admin rental, and customer lists require an admin session. The dashboard sales chart series is `GET /api/admin/analytics/sales` and returns daily or monthly aggregates only
- Confirm is server-side only from `pending` to `awaiting_payment` (or `approved` when a voucher covers the total) and writes an audit log
- Approve is server-side only from `paid` to `approved` and writes an audit log
- Notifications are readable and markable only by the recipient
- KPI, ranking, Promo Sale, today’s ops, open money, and kit utilization math stays in `utils/analytics.ts`; pages display API results. Dashboard aggregates do not include customer PII. `booked_on_sale` is a historical flag on kit lines (not a client-trusted role)
- Public payloads omit profile and rental internal ids

Phase 11 additions:

- Expense and recurring-expense APIs require an admin session
- Customers still have no select or write on `expenses`, `recurring_expenses`, or `expense_occurrences`
- Expenses are voided, not deleted; ended templates cannot be reopened
- Occurrence posting is idempotent on `(recurring_expense_id, occurs_on)`
- Clients cannot send internal ids; public payloads use `uuid` only
- Date math stays in `utils/expense.ts`; pages display API results

Phase 12 additions:

- `/api/cron/*` requires `CRON_SECRET` and never trusts a browser session
- Due-date, reminder, and 24-hour unconfirmed-request expiry rules stay in `utils/cron.ts`
- Failed items in a job do not abort the rest of the run

Phase 13 additions:

- Report APIs require an admin session
- CSV export is rate-limited and written to the audit log
- Report math stays in `utils/report.ts`; pages display API results
- Public report payloads and CSV files omit internal ids
- Late-fee and cancel report rows use rental `uuid`/`code` only. Void reasons and cancel reasons are operational notes. Customer emails and phones stay off report payloads. Missing `rental_late_fees` returns empty late-fee rows instead of failing the rest of Reports.
- The dashboard sales eye also hides Reports Actual sales, Booking value, Expenses, and Net profit with one asterisk per digit. The same `jry-admin-dashboard-sales-visible` cookie is used. CSV exports still contain the real amounts.

Phase 15 additions:

- Customers may UPDATE only `rental_requests.status` and `notifications.read_at`
- Item `daily_price` / `line_total` are overwritten from catalog prices (`quote_rental_line`), including the product less once the booking reaches `long_stay_min_days` (`long_stay_less × days × quantity`). While a scheduled daily sale window is open (`product_daily_sales.starts_at` through `ends_at`), that daily amount is the sale price; outside every window it is `daily_price` again. Clients cannot set the sale price. While a daily sale is on, the long-stay less is skipped when `sale_keep_long_stay_less` is false. An hourly booking’s line total is set by the same trigger from the hourly rate, or from `sale_hourly_price` while the hourly sale is active and before `sale_hourly_ends_at`. That total is then reduced by the equipment hourly discount once the booked hours reach `hourly_less_min_hours`, unless the hourly sale is on and `sale_keep_hourly_discount` is false. Clients do not send that discount.
- Parent rental totals are synced from items; customers cannot keep a forged `total_amount`
- Waiver accept requires the current published version and an open `draft`/`pending` rental
- Customer status-history inserts are limited to `draft`, `pending`, and `cancelled`
- `settings` is admin-select only
- Placeholder webhook/cron/service-role secrets are rejected
- Session cookies are `SameSite=Lax` and `Secure` in production
- Account, booking, payment, availability, and admin API routes send `cache-control: private, no-store`. Public catalog, category, advertise, FAQ, and landing feedback GET responses may be cached briefly and never include private account or booking data
- Admin and commissioner route guards may reuse the profile already loaded for the same signed-in user. This only affects navigation; every admin and commissioner API still authorizes on the server
- In-memory rate limits are best-effort on Vercel (per isolate). Password sign-in also locks an email for 5 minutes after 5 failed attempts. That lock is stored in `login_attempts` when `20261227150000_login_attempt_lock.sql` is pasted; until then it stays in server memory.

Phase 17 additions:

- `rental_identity_verifications` is forced RLS; customers insert/update only their own open rentals
- Government ID and selfie files live in `private-documents` under `{auth.uid()}/rentals/{rentalUuid}/`
- Public APIs never return storage paths. Admins receive short-lived signed URLs
- Name, age, birthday, address, and ID number read from the government ID live in `rental_identity_details`. Forced RLS lets only admins select that table. `GET /api/admin/rentals/[id]/identity/details` is admin-only, rate-limited, and audited without those values. Customer, guest, and commissioner APIs never return them. The admin rental page keeps them hidden until **Show details**
- Payment create requires a signed waiver, submitted identity documents, and a shop-confirmed (`awaiting_payment`) request
- Admins may record a shop payment (`POST /api/admin/rentals/[id]/paid`) after the waiver and identity documents are on file. Full payment is Total (rent + deposit). Partial payment accepts an `amount` less than that total; the booking still moves to `paid` and the remainder stays open as Balance unpaid until `POST /api/admin/rentals/[id]/balance/paid`. Balance unpaid is the unpaid rest of that total. A booking already marked paid after its rent was collected stays paid and is not reopened for the deposit. The deposit portion is not a sale. `POST /api/admin/rentals/[id]/complete` after the return time removes a held deposit from the paid amount when that payment included one. When a paid booking changes, the paid payment is left as it was; the rent difference stays open until an admin records it with `POST /api/admin/rentals/[id]/balance/paid` or `/balance/refunded`. Balance settle endpoints are admin-only, take only a payment method, work the amount out on the server, and are audited (`rental.balance.paid`, `rental.refund.given`)
- Actual sales count a booking’s paid rent on its billed rental days in Asia/Manila. A stay that crosses a month is split across those days. The server takes a booking’s commission off those same rental days once the booking is fully paid and confirmed, even if the rental is not done yet. Confirmation and full payment still decide whether the commission comes off. A paid booking that is not yet approved keeps the commission in sales. Partial payment, an unpaid balance, and an unpaid extension keep the paid rent in sales until that rest is collected. A late fee and a cancelled booking’s retained payment stay on the Manila paid date. The browser does not send the rental dates, payment state, or booking status used for that rule
- Actual sales count paid rent. The booking commission comes off once the booking is fully paid and confirmed. The commissioner price stays on the server for payout. Customer APIs do not return it
- Customers create rentals as `draft` only. `POST /api/rentals/[id]/submit` moves a draft to `pending` after the waiver and identity documents are on file
- Customers photograph a government ID and selfie in the browser. The capture screen shows where to place the ID and how to pose a selfie holding that ID. The Government ID camera detects when a card is in the frame, fills that card with a light blue 75% opacity shape on the live preview as the ID moves or tilts, then checks sharpness. The live camera and the captured photo stay on the upload card. A missing ID or a blurry photo is rejected in the browser on that card and must be retaken. A blurry photo is also rejected on the server. Admins upload those files and do not use the camera; a blurry file is still rejected. A signed-in customer still needs a signed waiver before uploading identity documents. A guest waiver link can upload those photos for a `draft` or `pending` rental before the waiver is signed. Admins may upload identity photos for a `draft` or `pending` rental without that waiver
- Image uploads accept JPG, PNG, WebP, and HEIC up to 15 MB. The server compresses them to JPEG before writing to Supabase Storage (S3)
- Waiver email and phone are copied from the server-loaded profile

Admin waiver PDFs are generated on the server. They may include the stored signature image. They never include `ip_address`, `user_agent`, or `signature_data` in JSON APIs.

Site maintenance additions:

- `site_maintenance` and `maintenance_images` are forced RLS; anon and authenticated may select, only admins write
- Maintenance image uploads require `requireAdmin` plus a 40/min rate limit
- Public `GET /api/maintenance` never returns storage paths. It may include up to three catalog kits by public slug.
- `POST /api/maintenance/chat` is public, rate-limited, and stays open during maintenance. The Groq key stays on the server. Availability and price answers reuse `quoteRental` and never expose database primary keys.
- When maintenance is enabled, public storefront APIs return 503. Admin, auth, health, cron, Terms, Privacy, Cookie Policy, maintenance chat, payment webhook, and public waiver-invite routes stay open
- Administrators can still sign in and use `/admin` to turn the page off

- `rental_feedback_requests` is forced RLS with service-role grants only. Admins can create feedback links (`requireAdminClient`, 20/min). A commissioner can create a feedback link only for their own returned or done booking (`requireCommissionerClient`, 20/min) through `POST /api/commissioner/rentals/[id]/feedback`. Another commissioner’s booking returns 404. Links carry a 32-byte random token; public verify uses its sha256 hash in constant time. After `20261130130000_feedback_admin_token.sql`, the raw token is also kept for admin copy/resend via service-role GET only and is never returned on public feedback routes. Public feedback routes look up by `uuid`, never expose database ids or customer contact details, accept a strict body with 1–5 integer ratings for exactly the saved questions, and allow one submission per link and per booking (10/min/IP). A database trigger rejects any change to an answered row, and rows cannot be deleted. Comments are rendered as plain text. Sending and submitting are written to the audit log. Thank-you voucher codes are given only by the server, at most once per answered booking, and only while the admin-chosen voucher is active and has codes left; each minted code is bound to the renter (`owner_profile_id`), never first-time-only, and redeemable only while the booking is draft/pending/awaiting payment; reward settings are admin-only and audited.
- `faqs` is forced RLS. `anon` and `authenticated` may select active rows; only admins (`public.is_admin()`) can select hidden rows or write. Admin FAQ routes use `requireAdminClient`, strict Zod bodies, and a 40/min rate limit. FAQ answers are rendered as plain text, never HTML.
- `social_links` is forced RLS. `anon` and `authenticated` may select active rows; only admins can select hidden rows or write. Button `url` values are unique. Optional `button_color` is a hex string only. Optional `icon` must be from a curated Lucide allowlist (never free-form HTML). Admin social-link routes use `requireAdminClient`, strict Zod bodies (`https?://` URLs only), and a 40/min rate limit. The public page is `/links/[code]` where `code` is a random token in `settings.social_page` (admin-only setting). Public GET requires the correct code or returns 404. Responses use `uuid` only — never database primary keys. Button labels are plain text. The optional linked Promotion QR (`promoQrUuid`) also lives on that setting; `PATCH /api/admin/social-links/promo` is audited. The public payload may include `promoPath` (`/promo/{code}`) only when that promotion is active.
- `social_ads` is forced RLS with the same active-read / admin-write pattern. Promo images live in public `social-ad-images` (admin write). Active ads require image and/or `voucher_id`. Admin ad routes are rate-limited 40/min; image uploads compress and reject oversized non-images. Linked vouchers are resolved by `uuid` on the server.
- `promo_qr_codes` is forced RLS. Only admins (`public.is_admin()`) can select, insert, or update; `anon` has no access to the table. Nobody has a delete grant: a promotion QR is switched off, never removed, so a printed code is never reused for something else. A trigger blocks any change to `code`. Admin routes use `requireAdminClient`, strict Zod bodies (the body cannot carry `code` or `isActive`), and a 40/min rate limit. The public page is loaded with the service role after the code format is checked (60/min per IP); unknown codes return 404 and disabled codes 410 with no promotion content. The response never includes the admin-only `name`, the row `uuid`, or voucher `id`, and a linked voucher is shown only while it is `active`. The scratch giveaway is presentation only: the same shared voucher code is in the page data for every visitor, so it is not a secret and redemption rules stay on the voucher itself (max uses, dates, first-time only). A random voucher giveaway is different: its vouchers and chances never reach the browser. The server picks the voucher with `crypto.randomInt`, only after the required Social Media buttons were reported as opened, and returns just that one voucher (public fields only). Each draw is stored in `promo_qr_draws` (forced RLS; service role inserts, admins read, no update or delete for anyone) under a SHA-256 hash of the promotion uuid and a random visitor id from the visitor's browser, so a visitor keeps one voucher per promotion and no personal data is stored. Limits to know: the follow rule only checks that the buttons were opened, not that the visitor followed; and a visitor who clears their browser data can draw again, which the 12/min per IP limit on `POST /api/promo/[code]/giveaway` slows but does not prevent. Giveaway vouchers are shared codes, so their own limits (max uses, dates, first-time only) still decide who can redeem. Which vouchers a promotion may use is decided on the server (`promoQrVoucherBlockReason`): create and update reject the feedback thank-you voucher, `Feedback · …` codes, and any code with an owner, and the admin form only lists what the server allows. All promotion text is rendered as plain text, never HTML. Style is limited to allowlisted theme, alignment, and button-shape keys plus a `#RRGGBB` color. The button link must be `http(s)://` or a same-site path starting with a single `/` (no `//`, no `javascript:`); outside links open with `rel="noopener noreferrer"`. Images go through the same compression and type checks as promo ads.
- Optional commissioner on a promotion QR (`promo_qr_codes.commissioner_id`, needs `20261213100000_promo_qr_commissioner.sql`): only an active commissioner profile may be linked (validated server-side). The public page returns only `commissionerUuid` (same visibility as `/c/{code}` referrals) so the browser can remember attribution; names and referral codes stay admin-only. Applying a voucher that belongs to that promotion (direct `voucher_id` or giveaway pool) credits the commissioner through `syncAssignedCommission` on the server — the client cannot invent a commissioner for a voucher that has no linked promo. Saving a commissioner before the SQL is applied returns 409.
- Join Wi-Fi on a promotion QR (`promo_qr_codes.wifi_ssid`, `wifi_password`, `wifi_security`): the Wi-Fi password is **public by design**. It is part of `GET /api/promo/[code]` for every visitor of an active promotion, shown on the page, and encoded in the Wi-Fi QR, so anyone with the promotion link (or a photo of the printed QR) can read it and pass it on. It is therefore stored as plain text, the admin form warns to use a guest network only, and it must never be the password of a network that business devices use. What still protects it: the table is admin-only under RLS and read for the public page by the server only; a disabled promotion answers 410 with no content, so switching a promotion off stops handing the password out (it does not change the password on the router, which is the only real way to revoke it); the admin promotion routes (list, create, update, status, image) are the only other place it is returned. The audit log stores the Wi-Fi name and kind and whether the password changed, with the password itself replaced by `[hidden]`. The name and password are rendered as plain text, the Wi-Fi QR is built in the browser from those values with the reserved characters escaped, and it is shown as an image, not injected as HTML. A web page cannot join a device to Wi-Fi, so there is no profile download or deep link that could be abused.
- `promo_qr_visits` (promotion QR visit counts) is forced RLS and append-only: the service role may only select and insert, admins may only select, `anon` has nothing. A visit is reported by the visitor's browser through `POST /api/promo/[code]/visit` (60/min per IP, strict body) and stored under a SHA-256 hash of the promotion uuid and a random browser id, with the Manila calendar day; no name, account, or IP address is stored, and the same browser gets a different hash on every promotion. The route answers the same for a first and a repeat visit. The counts are a guide, not an audit figure: a person who clears their browser data or uses a second device counts again, and someone could send made-up visits within the rate limit. Vouchers given are counted from `promo_qr_draws`, which only the server writes. The totals come from `promo_qr_visit_stats()` and `promo_qr_draw_stats()`, which run with the caller's rights (admin only through RLS), return public uuids only, and are loaded only by the admin promotion list.
- `device_lookup_ads` is forced RLS with the same active-read / admin-write pattern. Promo images live in public `device-lookup-ad-images` (admin write). Active ads require an image and/or a non-empty title (no vouchers). Admin routes use `requireAdminClient`, Zod bodies, and a 40/min rate limit; public `GET /api/devices/lookup/promos` is 60/min/IP. Page style (`theme`, `accentColor`) lives in admin-only `settings` key `device_lookup_page` and is allowlisted to the same theme keys and `#RRGGBB` colors as promotion QR codes; `PATCH /api/admin/device-lookup-ads/appearance` is audited. Responses use `uuid` only.
- Registered devices reuse `equipment_assets` (admin write via existing RLS). The device usage list (`GET /api/admin/devices/[uuid]/history`: customer name and booking per assignment) is admin only through `requireAdminClient` and RLS, is paginated on the server, and returns uuids and booking codes only. Public `/devices/[code]` is loaded with the service role after validating an unguessable `public_code` (`jry-dev-…`); wrong codes return 404. The GET preview is locked (label + product name only). Bag pin, Wi‑Fi, bag contents, and booking details require `POST /api/devices/[code]/unlock` with the rental booking code that is actively assigned to that device and still ongoing (`isDeviceAssignmentHolding`). Wrong or inactive codes return 403 without leaking secrets. Unlock is rate-limited 10/min/IP. `POST /api/devices/lookup` (Settings main QR → `/devices/lookup`) uses the same booking-code Zod schema and rate limit; it only returns secrets when the rental is holding and has at least one active assignment, and uses one generic 403 otherwise. Responses expose `uuid` / codes only — never database primary keys. Admin device routes use `requireAdminClient`, Zod bodies, and rate limits (40/min writes; 20/min rotate). Assign validates the rental line product and enforces one active assignment per asset. Admin Registered Devices still lists hosted commissioner units and, after that commissioner assigns a storefront booking, shows the unit as rented with the booking. The admin list may include the commissioner name. Public device pages do not return the commissioner. The main device QR is admin-only on `/admin/settings` (print/copy); the lookup page itself is public by design.
- `addons`, `addon_bindings`, `product_addon_links`, and `rental_addon_items` are forced RLS. Active add-ons, product links, and bindings of two active add-ons are readable publicly for catalog/booking. Only admins write add-ons, bindings, and links. Bind and unbind use `requireAdminClient`, strict Zod bodies with public uuids, and a 40/min rate limit. Quote and create expand a bound pair on the server so one member cannot be rented alone; clients never send prices. Optional reference images live in public `addon-images` (admin write). Customers may insert/select `rental_addon_items` only on their own draft/pending rentals (same pattern as `rental_items`). Quote and create validate link, bookable, and simple stock on the server. Administrators may mark a booking add-on `complimentary` so the server prices that line at 0; customers cannot send that flag. Bind before `20261224170000_addon_bindings.sql` is pasted returns 409.

Phase 16 additions:

- `payment_methods` is forced RLS; customers may select active rows only
- Admin create/update/QR upload require `requireAdmin` plus a 40/min rate limit
- QR uploads reject non-image types and files larger than 15 MB, then compress to JPEG before S3
- Payment method payloads are strict Zod schemas and reject internal `id`
- QR images are public objects; they never change payment or rental status

Customers may:

- Read and update allowed fields on their own profile
- Read their own rentals that are not archived, plus payments, receipts, waivers, notifications, and active payment methods
- Create draft rental requests for themselves
- Submit their own draft after a signed waiver and identity documents
- Cancel their own open requests

Customers must not:

- Read other users, rentals, or payments
- Modify payments or skip rental statuses
- Read expenses, analytics, audit logs, or settings writes

Admins may access operations data through policies that check `profiles.role = 'admin'`. After that server check, catalog writes (product info and prices) use the service-role client so the save still works when the browser session cookie is missing. Privileged jobs use the service-role client on the server only. Customers never write catalog prices.

## Phase 90 hardening

- Customer booking create, submit, cancel, and waiver acceptance are written by the server with the service-role client after it confirms the signed-in customer owns the booking. Submit and cancel only apply while the booking is still in the status that was checked.
- Audit logs are written by the server with the service-role client.
- `20261228160000_security_hardening.sql` removes direct customer writes to `rental_requests`, `rental_items`, `rental_addon_items`, `rental_status_history`, `waiver_acceptances`, and `rental_identity_verifications`. It limits `write_audit_log` and `sync_rental_request_totals` to the service role and removes customer writes to `private-documents` storage. Customers keep reading their own rows. Deploy the app code before pasting it.
- Chat guest and commissioner bookings keep an existing customer's name and phone. Admin, commissioner, and deleted accounts are rejected before any profile change. When a chat booking uses an existing account, the waiver link is emailed only, unless that same customer is signed in.
- Cached public catalog, category, and FAQ responses are loaded with a visitor-only Supabase client. The server cache holds at most 500 entries.
- Search terms drop characters that change database filters. CSV exports prefix cells that a spreadsheet would run as formulas. JSON-LD is escaped.
- Image decoding is capped at 100 megapixels and signature images at 16 megapixels.
- Device unlock and lookup share a 60/hour/IP limit, and each device allows 40 unlock tries an hour. Voucher tries are limited to 60/hour/user. Customers may email 20 receipt copies a day. Rate-limit memory is bounded.
- Logs drop query strings and redact tokens. On Vercel, only `x-vercel-ip-country` is trusted for visitor country.

## Phase 91 checklist hardening

- `20261228170000_security_checklist.sql` hides `products.commission_per_day` and `rental_requests.admin_notes`, `commission_per_day`, and `commission_amount` from anon and authenticated sessions. `rental_status_history` is readable only by the server. Deploy the app code before pasting it.
- Profile updates and policy acknowledgments are written by the server with the service-role client. The same migration removes direct profile updates.
- `is_admin()` and `current_profile_id()` ignore deleted accounts.
- Sign-in, registration, password reset, confirmation resend, password change, referral claims, device lookup and unlock, receipt emails, vouchers, booking creation and submission, identity uploads, and chat use rate limits stored in `rate_limit_buckets`, shared by every server instance. Keys are SHA-256 hashes. If that table is unavailable, the limits fall back to server memory.
- Chat AI calls are capped at 60 an hour per IP and 1,500 a day overall. Past the cap, chat answers from its built-in knowledge. Visitor messages are limited to 1,000 characters, link tokens are removed before history is sent to the AI provider, AI replies lose links that are not the shop's, and chat buttons open only this site or the shop's social pages.
- New giveaway draws are capped per IP per day: 30 for each promo QR giveaway and 20 for the social giveaway.
- The app refuses to start when the public Supabase key is a service-role or secret key. Client source maps are off and the `x-powered-by` header is removed.

## Payments

- Payment status is accepted only from the provider webhook or a server-side verification call.
- Sandbox checkout (`/api/payments/create` with the sandbox provider and `/api/payments/sandbox/complete`) is off unless `PAYMENT_SANDBOX_ENABLED=true` in local development. It never runs in production or on Vercel.
- Webhook signatures are verified (`x-lumen-payment-signature`) in `server/utils/payment-signature.ts` before any state change.
- Customers pay by sending the rental total to admin-uploaded bank or QR methods. The payment module stays provider-agnostic for a future live adapter. Status still changes only from a verified webhook or a server-side retrieve.
- `PAYMENT_PROVIDER_KEY` and `PAYMENT_WEBHOOK_SECRET` stay on the server.
- Admin payment methods and QR uploads require `requireAdmin`. Customers may read only active methods. QR files live in the public `payment-qr-images` bucket. These methods never confirm payment status.

## Cron

- Cron routes reject requests that do not present `CRON_SECRET` (`Authorization: Bearer` or `x-cron-secret`)
- Vercel schedules `/api/cron/daily` and `/api/cron/expire-pending` once per day. Hobby rejects cron expressions that run more than once a day
- A Cloudflare Worker (`cloudflare/recurring-expenses`) calls `POST /api/cron/recurring-expenses` once a day with `Authorization: Bearer <CRON_SECRET>`. The secret is a Wrangler secret (`wrangler secret put CRON_SECRET`), never in `wrangler.toml`, Git, or the browser. The Worker only accepts an `https://` site address, refuses an empty or placeholder secret, never puts the secret in the URL, and has no database or other credentials. The route's own `CRON_SECRET` check is the only gate; a wrong secret returns 401 and is not retried
- Compare uses a length-checked timing-safe match in `server/utils/cron-secret.ts`; query-string secrets are not accepted
- Recurring expense posting is idempotent on `(recurring_expense_id, occurs_on)`
- Reminder emails are idempotent on `(template, payload_hash)`
- The weekly database backup is built on the server with the service-role client, emailed only to `jryrentals@gmail.com`, and never returned by the cron response. The SQL file contains customer records. Auth passwords and Storage files are not included. The same backup is not emailed again until 7 days have passed (`settings.database_backup`)
- Overdue detection only moves `active` → `overdue` and writes status history plus a customer notification and late-return email
- Booking received, confirmation, pickup/return reminders, and late-return notices are written for the booking customer only. Reminder notifications reuse a `dedupeKey` so the same notice is not stored twice
- Draft or pending bookings older than 24 hours become `cancelled`, `archived_at` is set, and those dates are freed. Customers cannot select archived rows. Admins still read them and see the Archived label
- Daily cron pings Supabase at most once every 3 days so an idle free-tier project does not pause. The last ping date is stored in `settings` as `supabase_keep_alive`
- Cron uses the service-role client on the server; `CRON_SECRET` never goes to the browser

## Storage

Private buckets for waivers, receipts, and customer documents. Catalog photos, payment QR images, maintenance images, and add-on reference images are stored in public Supabase Storage buckets (`product-images`, `payment-qr-images`, `maintenance-images`, `addon-images`) on S3. Private files are served through signed URLs. Pages never write image bytes to the local disk. Profile avatars are chosen from the built-in set; users do not upload an avatar image.

## Logging and audit

- Structured server logs with redacted secret-like keys
- Audit log for admin actions: actor, action, entity, previous/new values, timestamp, IP when appropriate
- Email sends recorded in `email_logs`
- Signup confirmation and password-reset links are generated on the server and emailed over Resend SMTP. Tokens and `token_hash` values are never returned to the browser in the register, resend, or forgot-password response.

## Search engines

- Public catalog pages allow indexing (`index, follow`)
- Auth, account, receipt, payment, admin, waiver-invite, and maintenance paths set `noindex, nofollow`
- `/robots.txt` disallows the same private prefixes
- `/sitemap.xml` lists only public catalog, category, and legal URLs and never includes `uuid` or database ids. Private routes also send `X-Robots-Tag: noindex, nofollow`

## Error disclosure

Users see friendly messages. APIs return `{ message, code }` only. Stack traces stay on the server.

## Production checklist

- [x] No secrets in git (`.env` ignored; only public Supabase values are in `runtimeConfig.public`)
- [x] RLS enabled and forced on every application table; Phase 15 freezes customer money and item prices
- [x] Admin authorization verified on API (`requireAdmin`) and UI (`admin` middleware)
- [x] Zod validation on every mutating endpoint
- [x] Payment webhook signature verified; placeholder webhook secrets return 503
- [x] Cron secret verified with a timing-safe compare; query-string secrets are not read
- [x] Rate limiting on auth profile/me, payments, catalog, rentals, vouchers, identity uploads, waivers, privacy policy, terms, cookie policy, and notifications (in-memory / per isolate)
- [x] Session cookies: `SameSite=Lax`, `Secure` in production
- [x] Storage policies reviewed (`product-images`, `payment-qr-images`, `maintenance-images`, and `addon-images` public read, `private-documents` owner/admin)
- [x] Audit logging on admin mutations
- [x] `npm audit` reviewed (`@nuxt/ui@3.3.7` reports GHSA-gj2h-2fpw-fhv9; do not use `UAuthForm`/`UForm` without an explicit POST method)
- [x] Health readiness flags and production env warning; live Vercel/Supabase/Resend SMTP values are still an operations step before go-live
