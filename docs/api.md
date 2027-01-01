# API

All application APIs live under `/api`. Handlers validate input with Zod and authorize on the server. Public identifiers are `uuid` or `code`. Writes from another site return 403, oversized bodies return 413, and each IP is limited to 600 requests a minute.

**Current phase:** health through reports, public discovery, admin payment methods, rental identity proof, the operations calendar, sales ledger, business settings, site maintenance, audit logs, and production readiness flags.

## Conventions

| Topic | Rule |
| --- | --- |
| Methods | GET read, POST create, PATCH update, DELETE only when explicitly designed |
| Auth | Session from Supabase cookies; never trust a role field from the client |
| Errors | `{ message, code }` — no stack traces or SQL |
| Dates | ISO-8601 request values; business rules in `Asia/Manila`. Rentals collect `pickupTime` (`HH:mm`). Return is the same clock time on the return date. |
| Money | Decimal amounts in PHP unless a future currency setting says otherwise |
| Idempotency | Required for payments, cron, and receipt issuance |
| Cache | Public `GET /api/products`, `/api/products/:id`, `/api/categories`, `/api/advertise`, `/api/faqs`, and `/api/feedback/showcase` may be reused for a short time. Other APIs stay `private, no-store`. Availability is never cached. |

## Implemented

### `GET /api/advertise`

Public landing popup. Returns `{ items: [{ uuid, title, body, imageUrl, images, linkUrl, sortOrder, isActive }] }` for active ads that have a title, text, or image. `images` is `{ uuid, url, sortOrder }[]`. `imageUrl` is the first image. `linkUrl` is null when the ad has no link. Empty when the SQL is not pasted. The response never includes the storage path or database id.

**Auth:** public  
**Rate limit:** 60 requests / minute / IP  
**Cache:** short public cache; admin Advertise saves clear the server copy

### `GET /api/health`

Liveness check used by local development and future uptime monitors.

**Response**

```json
{
  "status": "ok",
  "phase": 16,
  "timezone": "Asia/Manila",
  "currency": "PHP",
  "supabaseConfigured": false,
  "serviceRoleConfigured": false,
  "cronConfigured": false,
  "webhookConfigured": false,
  "resendConfigured": false,
  "ready": false,
  "timestamp": "2026-09-13T00:00:00.000Z",
  "requestId": "…"
}
```

`status` is liveness (`ok` when the process can answer). The boolean flags never include secret values. `ready` is true only when Supabase anon config, the service-role key, `CRON_SECRET`, `PAYMENT_WEBHOOK_SECRET`, and email SMTP (Resend and/or Gmail via `EMAIL_PROVIDER`) are all non-empty and not placeholders. `resendConfigured` is true when the active email SMTP provider is configured.

### `POST /api/auth/login`

Checks the email and password with Supabase Auth and returns the session tokens for the browser to store. Five failed password attempts for the same email lock that sign-in for 5 minutes. A successful sign-in clears the count. The response never includes the password. The lock is stored in `login_attempts` as a hash of the email. Until `20261227150000_login_attempt_lock.sql` is pasted, the same lock stays in server memory.

**Auth:** public  
**Body:** `{ email, password }`  
**Rate limit:** 30 requests / 15 minutes / IP

```json
{
  "accessToken": "…",
  "refreshToken": "…"
}
```

A wrong password returns 401 with `Email or password is incorrect.` The fifth failed attempt, and any sign-in during the lock, returns 429 with `Too many attempts. Please wait and try again.` During that wait, `/login` keeps **Sign in** disabled for that email.

### `POST /api/auth/login-lock`

Returns whether password sign-in is locked for an email. The response never includes the password, the raw attempt count, or whether an account exists.

**Auth:** public  
**Body:** `{ email }`  
**Rate limit:** 60 requests / 15 minutes / IP

```json
{
  "locked": true,
  "lockedUntil": "2026-12-27T06:45:00.000Z"
}
```

When the email is not locked, `locked` is `false` and `lockedUntil` is `null`.

### `POST /api/auth/register`

Creates an unconfirmed customer account and emails a confirmation link through the active email SMTP provider (Resend or Gmail). The handler uses the service-role `generateLink` API so Supabase Auth does not send its own message. The response never includes tokens, hashes, or the confirmation URL.

**Auth:** public  
**Body:** `{ firstName, lastName, email, password, termsAccepted: true, privacyAcknowledged: true, marketingOptIn?, next? }`  
**`next`:** optional same-site path. When it is a safe path such as `/c/{code}` or `/rentals/new?...&host=`, the confirmation email link includes that path so the new account returns there after verify. Off-site or unsafe values are ignored.  
**Rate limit:** 8 requests / 15 minutes / IP

```json
{
  "email": "ana@example.com",
  "requiresConfirmation": true
}
```

### `POST /api/auth/forgot-password`

Creates a password recovery link on the server and emails it through the active email SMTP provider (Resend or Gmail). The reset email includes the shop website, Facebook, Instagram, email, and phone number. The handler uses the service-role `generateLink` API so Supabase Auth does not send its own message. The response is always `{ "sent": true }` so callers cannot probe whether an email is registered. The response never includes tokens, hashes, or the reset URL.

**Auth:** public  
**Body:** `{ email }`  
**Rate limit:** 8 requests / 15 minutes / IP, 5 / 15 minutes / email

```json
{
  "sent": true
}
```

### `POST /api/auth/resend-confirmation`

Sends another branded confirmation email through the active email SMTP provider. The response is always `{ "sent": true }` so callers cannot probe whether an email is registered.

**Auth:** public  
**Body:** `{ email, next? }`  
**`next`:** optional same-site return path, same rules as register.  
**Rate limit:** 8 requests / 15 minutes / IP, 5 / 15 minutes / email

### `GET /api/auth/me`

Returns the signed-in user's public profile. Role is read from `profiles`, not from the request. The email comes from the signed-in Auth account, including a Google account. If the profile first or last name is blank, the server fills it from the Google or sign-in name and keeps a name the customer already saved. A deleted account returns 403.

**Auth:** required

```json
{
  "uuid": "…",
  "role": "customer",
  "firstName": "Ana",
  "lastName": "Reyes",
  "phone": null,
  "email": "ana@example.com",
  "emailVerified": false,
  "avatarChoice": null
}
```

`avatarChoice` is the chosen profile avatar id (`jry-01` through `jry-16`), or `null` when the default generated avatar is used.

### `GET /api/profiles/:uuid/avatar`

Returns `{ choice }` for that public profile uuid. `choice` is `null` when the default avatar is used, the profile is missing, or the account is deleted. Used by avatars on public and admin screens.

**Auth:** public  
**Rate limit:** 60 requests / minute / IP+uuid

### `PATCH /api/auth/avatar`

Saves the signed-in user's chosen profile avatar. Body `{ choice }` where `choice` is `jry-01` through `jry-16`, or `null` to restore the default avatar. Returns `{ choice }`. Needs `20261225160000_profile_avatars.sql`. Until that SQL is pasted, this returns 409 naming that file.

**Auth:** required  
**Rate limit:** 20 requests / minute / user

### `DELETE /api/auth/avatar`

Restores the signed-in user's default generated avatar. Returns `{ choice: null }`.

**Auth:** required  
**Rate limit:** 20 requests / minute / user

### `GET /api/profiles/:uuid/badges`

Returns the badges for a profile uuid. The signed-in user may read their own; admins may read any profile. Used by avatars and names across the app.

- `returningClient`: at least two real bookings (anything except `draft`, `cancelled`, and `rejected`), including upcoming, active/ongoing, and completed rentals. Shown on the avatar.
- `verifiedClient`: at least one booking the shop approved, meaning its status is `approved`, `ready_for_pickup`, `active`, `overdue`, `returned`, or `completed`. A booking that was later cancelled or rejected does not count. Shown as a badge after the name.
- `verifiedTier`: the colour of the verified badge, from the customer's real booking count (the same count as `bookingCount`): `blue` for 1, `green` for 2 to 4, `gold` for 5 or more. `null` when the customer is not verified.
- `commissioner`: the profile's role is `commissioner`. Shown on the avatar in the same spot as the Returning Client badge, and replaces it when both apply.

**Auth:** required (self or admin)  
**Rate limit:** 60 requests / minute / user+uuid

```json
{
  "returningClient": true,
  "verifiedClient": true,
  "verifiedTier": "green",
  "bookingCount": 2,
  "commissioner": false
}
```

### `GET /api/referrals/:code`

Public check that an invite code can be used. Returns `{ valid: true }` only when the referral program is on, both rewards are available, and the code belongs to a customer or commissioner. It never returns a name, email, or database id.

**Auth:** public  
**Rate limit:** 30 requests / minute / IP

### `GET /api/auth/referral`

Returns the signed-in customer's invite code and path, whether they still need the one-time signup referral prompt, how many people joined with their code, and the public reward labels. `needsPrompt` is true only for a new customer or commissioner who has not claimed, skipped, or booked yet. An account that already has a booking is marked as already prompted. After the wallet SQL is pasted, those labels are peso amounts that add to one wallet. Allocates an invite code on first load. Until `20261225150000_customer_referrals.sql` is pasted, this returns an empty program with `needsPrompt: false`.

**Auth:** required  
**Rate limit:** 30 requests / minute / user

### `POST /api/auth/referral/claim`

Saves a referral code for a new signed-in account that has not claimed, skipped, or booked yet. The server blocks self-referral, a second claim, and a returning account. After `20261225180000_referral_wallet.sql` is pasted, it credits the inviter wallet and the new-account wallet with the admin peso amounts, then writes `customer_referrals`. Until that SQL is pasted, it still mints personal vouchers from the saved templates.

**Auth:** required  
**Body:** `{ code }`  
**Rate limit:** 8 requests / minute / user

### `POST /api/auth/referral/skip`

Marks the first-login referral prompt as done without a reward. A skipped account cannot claim later.

**Auth:** required  
**Rate limit:** 8 requests / minute / user

### `GET /api/admin/referrals`

Admin referral settings, a page of unique invite codes with how many people each user invited, and a page of successful invites. Names are shown to the admin. Reward rows show the credited peso amounts when the wallet SQL is in place, otherwise the older minted voucher codes. Public rows use profile `uuid` and the invite `code`.

**Auth:** admin  
**Query:** `page`, `pageSize`, `inviterPage`, `inviterPageSize`

### `PUT /api/admin/referrals`

Saves `settings.referral_program`: `{ enabled, referrerAmount, refereeAmount }`. Turning the program on requires both peso amounts.

**Auth:** admin  
**Rate limit:** 20 requests / minute / admin

### `GET /api/auth/wallet`

Returns the signed-in customer's referral wallet `{ setupReady, balance, entries }`. `balance` is one PHP amount. `entries` are recent ledger rows (`uuid`, signed `amount`, `kind`, `label`, `createdAt`). Until `20261225180000_referral_wallet.sql` is pasted, `setupReady` is false and the balance is 0.

**Auth:** required  
**Rate limit:** 60 requests / minute / user

### `GET /api/auth/vouchers`

Returns the signed-in customer's own personal voucher codes, shown under **Vouchers** on `/profile`. These are the active codes bound to the account (`vouchers.owner_profile_id`: feedback thank-you codes and giveaway prizes), plus thank-you codes earned on the customer's own bookings before vouchers carried an owner. Wallet amounts are not in this list. Newest first, at most 20.

- `label`: for example `10% off your next rental`.
- `source`: `feedback`, `giveaway`, `referral`, or `other`.
- `state`: `available`, `used` (already applied to a booking), or `expired` (past `endsOn`).

The internal voucher name is never returned (it carries the booking code and the shop's template code), and no database ids are returned.

**Auth:** required  
**Rate limit:** 60 requests / minute / user

```json
{
  "items": [
    {
      "uuid": "…",
      "code": "JRY-AB12CD",
      "label": "10% off your next rental",
      "minSubtotal": 0,
      "endsOn": null,
      "source": "feedback",
      "state": "available",
      "createdAt": "2026-12-07T15:00:00.000Z"
    }
  ]
}
```

### `PATCH /api/auth/profile`

Updates allowed profile fields. `role` is rejected by schema and by the database. The avatar is changed through `PATCH /api/auth/avatar` and `DELETE /api/auth/avatar`, not this route. The response email is the signed-in Auth email, including a Google account.

**Auth:** required  
**Body:** `{ firstName, lastName, phone? }`  
**Rate limit:** 20 requests / minute / user

### `POST /api/auth/change-password`

Lets the signed-in administrator change their own password. The server checks the current password, then updates Auth through the service-role client. The new password is never logged.

**Auth:** admin  
**Body:** `{ currentPassword, password, confirmPassword }`  
The same account page saves the administrator’s first and last name through `PATCH /api/auth/profile`. Email is not changed.  
**Rate limit:** 8 requests / 15 minutes / user

### Admin catalog

All catalog write routes require an admin session. Mutations are limited to 40 requests / minute / admin profile. Responses use `uuid`, `sku`, and `assetCode` — never database primary keys.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/categories` | All categories |
| POST | `/api/admin/categories` | Create category |
| PATCH | `/api/admin/categories/[uuid]` | Update category |
| GET | `/api/admin/products` | Search, status, category, pagination. Stock uses `assetCount`. `availableQuantity` counts equipment assets with status `available` that are not on a started rental. Other asset statuses stay out of available to rent. A later booking stays in available stock until that rental begins |
| POST | `/api/admin/products` | Create product. Also appends price-history rows for the first daily/weekly/monthly/hourly and sale amounts when set |
| GET | `/api/admin/products/[uuid]` | Product with images. Same asset stock rule as the product list |
| PATCH | `/api/admin/products/[uuid]` | Update product info and prices (name, descriptions, daily/weekly/monthly, deposit, late fee, hidden price fields, inventory, status). Changed price fields are appended to product price history |
| GET | `/api/admin/price-history` | Admin price history grouped by product (newest product activity first). Query: `search`, `productUuid`, `page`, `pageSize` (page over products). Returns `{ items, page, pageSize, total, ready }`. `ready` is false until `20261212010000_product_price_history.sql` is pasted. Public ids only |
| POST | `/api/admin/products/[uuid]/archive` | Set status to `archived` |
| DELETE | `/api/admin/products/[uuid]` | Permanently delete a product with no rental or asset-assignment history. Returns 409 if history exists — archive instead. |
| POST | `/api/admin/products/[uuid]/images` | Multipart `file` (one or more) + `alt` (JPG/PNG/WebP/HEIC, 15 MB). Server compresses to JPEG before S3. Extra photos appear under the main image on the product page. |
| PATCH | `/api/admin/images/[uuid]` | Body `{ sortOrder, alt? }`. Reorder or update alt. Lowest `sortOrder` is the main storefront image. Audited. |
| DELETE | `/api/admin/images/[uuid]` | Remove image and storage object |
| GET | `/api/admin/inventory` | Serialized assets. Units with an active registered-device assignment show `rented` for that booking's return time; leftover product holds still fall onto the next free shop units. A hosted commissioner unit shows `rented` after that commissioner assigns it to a storefront booking. The stored asset status is unchanged. Asset `status` may be `available`, `reserved`, `rented`, `in_use`, `personal_use`, `in_merchant`, `maintenance`, `damaged`, `lost`, or `retired`. |
| POST | `/api/admin/products/[uuid]/assets` | Create asset. In Use, Personal Use, and In Merchant need `20261227020000_equipment_asset_use_statuses.sql`; until that SQL is pasted, saving those statuses returns 409 naming the file. |
| PATCH | `/api/admin/assets/[uuid]` | Update asset. Same status list and missing-SQL 409 as create. |
| GET | `/api/admin/products/[uuid]/blocked-dates` | Admin-blocked date ranges for one product |
| POST | `/api/admin/products/[uuid]/blocked-dates` | Block inclusive `startsOn`–`endsOn` (optional `reason`). Past dates, `coming_soon`, and other non-active kits are rejected. |
| PUT | `/api/admin/products/[uuid]/addons` | Replace linked add-ons. Body `{ addonUuids: string[] }`. A bound partner is linked with the selected add-on. |
| GET | `/api/admin/addons` | `{ items, ready, bindingsReady }`. `ready` is false until the add-ons migration is applied. `bindingsReady` is false until `20261224170000_addon_bindings.sql` is pasted. Items include optional `imageUrl` and `boundAddonUuid`. |
| POST | `/api/admin/addons` | Create add-on. Body `{ name, description?, unitPrice, quantity, bookable, status }`. |
| PATCH | `/api/admin/addons/[uuid]` | Update add-on (same body). |
| POST | `/api/admin/addons/bind` | Bind two active add-ons. Body `{ addonUuid, boundAddonUuid }`. Each add-on can belong to only one pair. Needs `20261224170000_addon_bindings.sql`. |
| POST | `/api/admin/addons/[uuid]/unbind` | Unbind that add-on from its pair. |
| POST | `/api/admin/addons/[uuid]/image` | Multipart `file` (JPG/PNG/WebP/HEIC, 15 MB). Server compresses and stores in public `addon-images`. Needs `20261122130000_addon_images.sql`. Returned as `imageUrl`. |
| DELETE | `/api/admin/addons/[uuid]/image` | Remove the add-on reference image. |
| POST | `/api/admin/addons/[uuid]/archive` | Archive and turn off bookings. Unbinds a pair. |
| DELETE | `/api/admin/blocked-dates/[uuid]` | Remove a blocked-date range |

**Product body:** name, categoryUuid, prices, `dailySales` (array of `{ uuid?, saleDailyPrice, startsAt, endsAt, saleBadge? }`; each daily sale price must be lower than the daily price, start and end are Asia/Manila date-times stored in UTC, `saleBadge` is that sale’s storefront badge up to 24 characters, windows cannot overlap or start at the same time another sale ends, a new or changed start cannot be in the past or on a day that already has a daily sale running, at most 12). Older bodies may still send `saleDailyPrice`, `saleStartsAt`, and `saleEndsAt` for one sale. Admin product payloads return `dailySales`, `saleStartsAt`, `saleEndsAt`, `saleActive`, and `effectiveDailyPrice`, `saleBadge` (storefront badge text: the active daily sale’s badge while that sale is on, otherwise the hourly sale badge; blank/null shows `Sale`; daily sale badges need `20261224160000_product_daily_sale_badge.sql`, hourly badge needs `20261213130000_product_sale_badge.sql`), `saleHourlyPrice` and `saleHourlyEndsAt` (equipment hourly sale, separate from the daily sale; the hourly sale price must be lower than the hourly rate, hourly rental must be on, and `saleHourlyEndsAt` uses the same time rules), `saleKeepLongStayLess` and `saleKeepHourlyDiscount` (default true; when false, Less per day is skipped while the daily sale is on, and the hourly discount is skipped while the hourly sale is on), `hourlyEnabled`, `hourlyPrice`, `hourlyLateFee`, `hourlyDiscount` (`none` / `per_hour` / `hours`), `hourlyLess`, `hourlyLessHours`, `hourlyLessMinHours`, `longStayLess` (peso per day, default 0), `longStayMinDays` (default 3), deposit, `hiddenPriceFields` (`daily` / `weekly` / `monthly` / `deposit` / `lateFee` / `replacementValue`), quantities, status (`draft` / `active` / `coming_soon` / `hidden` / `archived`), specifications, accessories, rental rules, featured flag. Admin product payloads keep `dailyPrice` as the real daily price and `hourlyPrice` as the real hourly rate, and also return `saleDailyPrice`, `saleEndsAt`, `saleActive`, `effectiveDailyPrice`, `saleHourlyPrice`, `saleHourlyEndsAt`, `hourlySaleActive`, and `effectiveHourlyPrice`. Saving a daily sale before `20261210140000_product_sale_price.sql` is pasted returns 409. Saving more than one daily sale, or a daily sale that starts later, before `20261223190000_product_daily_sales.sql` is pasted returns 409. Saving an hourly sale before `20261210160000_product_sale_hourly_price.sql` is pasted returns 409. The public `slug` and unique `sku` are generated from `name` on the server. Extra fields such as `id`, `slug`, or `sku` are rejected. `coming_soon` kits appear in the public catalog with a Coming soon label and cannot be quoted, booked, or given blocked dates. Hidden price fields stay on the admin product and in quote math; the public catalog omits those amounts. Weekly and monthly prices are for display only: quotes, bookings, and extensions charge the daily price for every day, less `longStayLess` per day when the booking reaches `longStayMinDays` (`20261025000000_weekly_price_display_only.sql` makes the database price trigger match). Weekly is calculated as 7 times the daily price. The regular weekly price also subtracts `longStayLess` times 7 when 7 reaches `longStayMinDays`. A submitted `weeklyPrice` is ignored and replaced with that regular weekly amount. Admin payloads return `weeklyPrice` as that regular weekly amount, and `effectiveWeeklyPrice` as the weekly amount for the daily price currently in effect.

### Public catalog

Unauthenticated. Uses the anon Supabase client so RLS only returns active or coming-soon categories and products. Responses never include database primary keys or reserved/rented/damaged counters. Public catalog items include `comingSoon` instead of the internal status. Amounts listed in `hidden_price_fields` are returned as `null` and are not shown on the storefront. While an equipment daily sale is active and the daily price is visible, `dailyPrice` is the sale price, `originalDailyPrice` is the real daily price for the crossed-out amount, `onSale` is true, `saleBadge` is the active daily sale’s badge label (default `Sale`), and `saleEndsAt` is when the real price returns. After that time, `dailyPrice` is the real daily price again. While that daily sale is active and weekly is visible, `weeklyPrice` is 7 times the sale daily price, less Less per day when that discount still applies, and `originalWeeklyPrice` is the regular weekly amount for the crossed-out amount, including Less per day when a week reaches the minimum days. After the daily sale ends, `weeklyPrice` is that regular weekly amount again. While an hourly sale is active, `hourlyPrice` is the hourly sale price, `originalHourlyPrice` is the real hourly rate for the crossed-out amount, `onHourlySale` is true, and `saleHourlyEndsAt` is when the real hourly rate returns. After that time, `hourlyPrice` is the real hourly rate again.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/categories` | Active categories |
| GET | `/api/products` | Search, `categorySlug` or `categoryUuid`, `featured`, pagination. Public payloads use `inStock` (boolean) only — never unit counts (`availableQuantity` / stock rollups stay admin-only). `inStock` is true when at least one Available equipment asset is free right now; a booking that has not started yet does not make the kit out of stock |
| GET | `/api/products/[id]` | Active or coming-soon product by `uuid` or `slug`. Same public stock rule: `inStock` only |

**Rate limit:** 80 requests / minute / IP

### `GET /api/availability`

Capacity is the number of equipment assets with status `available` when the kit has assets. Other statuses stay out of booking capacity. Kits with no assets keep product quantity minus damaged, maintenance, and lost.

Overlap-aware stock for one active product. Booked quantity comes from occupying rentals whose pickup/return window overlaps the requested window. Return is the same Asia/Manila clock time as pickup on `endsOn`. Capacity subtracts damaged, maintenance, and lost units. A second unit stays bookable on a day when only one of two units is already booked. `canFulfill` is false when the requested quantity is greater than the units still free, or when an admin-blocked range overlaps the requested dates.

**Query:** `productUuid` or `productSlug`, `startsOn`, `endsOn`, `pickupTime` (`HH:mm`, default `09:00`), `quantity` (default 1). `startsOn` must be today or later in Asia/Manila. A pickup time today must still be in the future. Customer pickup-time lists hide times that have already passed.
**Rate limit:** 80 requests / minute / IP

```json
{
  "product": { "uuid": "…", "slug": "sony-a7-iv", "name": "Sony A7 IV", "sku": "CAM-A7IV-001" },
  "startsOn": "2026-10-05",
  "endsOn": "2026-10-10",
  "pickupTime": "13:00",
  "pickupAt": "2026-10-05T05:00:00.000Z",
  "returnAt": "2026-10-10T05:00:00.000Z",
  "capacity": 5,
  "booked": 3,
  "available": 2,
  "requested": 3,
  "canFulfill": false
}
```

### `GET /api/availability/calendar`

Returns `unavailableDates`, `bookedDates`, `capacity`, `dailySaleDates`, `hourlySaleDates`, and `occupyingWindows` for one active product. `draft` rentals hold the kit the same way as later open statuses. `bookedDates` are days that overlap any occupying rental window, including a return morning that still has later pickup slots. A day is listed in `unavailableDates` only when every remaining unit is already booked for every shop pickup time that day, or an admin blocked that day. Pickup-time controls disable a slot only when the overlapping bookings use every remaining unit. A kit due back at 2:00 PM can be booked again from 2:00 PM, not earlier that morning. Date pickers mark booked days with a dot and cross out fully closed days. On the landing Check availability calendar, the product page, and `/rentals/new`, a signed-in customer also sees a green circle on an available day and a grey circle on a closed day, plus an orange badge on days that overlap their own draft or pending booking. Past days do not show a circle. `dailySaleDates` are Asia/Manila days the daily sale is still on; `hourlySaleDates` are the same for the hourly sale. Signed-in landing Check availability, the product page, and `/rentals/new` show the word SALE under the circle on those days for the matching daily or hourly picker.

**Query:** `productUuid` or `productSlug`, `quantity` (default 1), optional `from` / `to` (default today through 180 days, max 366)  
**Rate limit:** 80 requests / minute / IP

The payload includes product `uuid` / `slug` / `name` / `sku`, the date list, and window instants only. It never includes rental or customer identifiers.

### `GET /api/availability/holds`

Authenticated. Returns `{ product, from, to, dates }` for the signed-in customer's own `draft` and `pending` rentals of one kit. `dates` are Asia/Manila calendar days those bookings cover. The payload never includes rental `uuid`, `code`, or another customer's bookings. Check availability uses this for the orange badge on the date picker.  
**Query:** `productUuid` or `productSlug`, optional `from` / `to` (default today through 180 days, max 366)  
**Rate limit:** 40 requests / minute / signed-in user

### Customer rentals

Authenticated. Customers read and create only their own rows. Totals come from `utils/pricing.ts`. Pending requests occupy inventory.

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/rentals/quote` | Server quote + availability. Optional `host` is a commissioner referral code or uuid. With `host`, the quote uses that commissioner’s hosted devices and listed daily price, applies Less per day when the stay qualifies, and rejects hourly booking. Pickup date/time must be today or later in Asia/Manila. When the booking reaches the product `longStayMinDays`, the quote subtracts `longStayLess` times the days and quantity. A zero less turns it off. The deposit is unchanged. Optional `hours` (1–24) prices an hourly booking when that equipment has hourly rental enabled: rent is the charged hourly price × hours × quantity (the hourly sale price while that sale is active), and the return is that many hours after pickup. When those hours reach `hourlyLessMinHours`, `per_hour` subtracts `hourlyLess` for each hour and `hours` subtracts that many hours of the hourly rate. Both are multiplied by the quantity. The daily long-stay less does not apply. Optional `addons: [{ uuid, quantity }]` for linked bookable add-ons; each line is a flat `unitPrice × qty` for the whole booking (not per day) and is added to `totalAmount`. Selecting one member of a bound pair adds the partner. Deposit stays kit-only. |
| POST | `/api/rentals` | Create `draft` only. `pending` is rejected. Pickup date/time must be today or later in Asia/Manila. Return is the same clock time on `endsOn`. Stock must still be free after `draft` and later open rentals, and the window must not overlap admin-blocked days. A return at 2:00 PM keeps every earlier shop pickup that day closed. Optional `addons` same as quote; rejected when not linked, not bookable, or stock is short. Optional `commissionerUuid` from a commissioner share link (`/c/{referral_code}` or legacy `/c/{uuid}`, resolved then passed as uuid via `?commissioner=`); when valid, that commissioner is assigned on the draft (wins over a permanently linked customer commissioner). Optional `host` books a commissioner storefront device: the customer pays the commissioner list price, the booking stays with that commissioner, commission per day is not added, and the commissioner share is the amount above the admin commissioner price. Admin can still reassign a shop booking with `PATCH /api/admin/rentals/[id]/commissioner`. A hosted booking stays with its commissioner. |
| GET | `/api/rentals` | Own rentals for the signed-in customer or commissioner, optional status, pagination. Archived draft/pending bookings are omitted. A commissioner sees bookings where they are the customer, not client bookings |
| GET | `/api/rentals/[id]` | By `uuid` or `code`. Archived bookings return 404 for the customer |
| POST | `/api/rentals/[id]/submit` | Own `draft` with a signed waiver and identity documents. Becomes `pending`, occupies inventory, emails `jryrentals@gmail.com` with booking number, customer, days, from/to, and total, and emails the customer (when a real address exists) with booking number, rental dates, and social links. |
| POST | `/api/rentals/[id]/cancel` | Own unpaid `draft`, `pending`, or `awaiting_payment`. A paid rental is refused. |
| POST | `/api/rentals/[id]/schedule` | Reschedule an own `draft`. Body: `startsOn`, `endsOn`, `pickupTime`, optional `preview`. Pickup date and time must be later than now in Asia/Manila. Requotes on the server with this rental left out of the availability check; a voucher discount is kept up to the new rent. `preview: true` returns the new window and amounts without saving. Saved with the service role after ownership is checked, because customers cannot write rental dates or money. Audited as `rental.schedule.customer` |
| GET | `/api/rentals/[id]/calendar` | Availability calendar for the product on an own rental, with that rental left out, for the reschedule date pickers |
| POST | `/api/rentals/[id]/identity` | Multipart `governmentId` and `selfie` (JPG/PNG/WebP/HEIC, 15 MB). The customer page captures both with the camera, with an ID placement frame and a selfie pose guide. The Government ID camera detects the card, fills it with a light blue 75% opacity tracking shape, and asks for a retake when the ID is missing or blurry. The live camera and the captured photo stay on the upload card. A missing ID or a blurry photo shows the retake reason on that card and must be retaken. Blurry photos are rejected with 422. Owner of a `draft`/`pending` rental with a signed waiver. Server compresses to JPEG before S3. |
| POST | `/api/rentals/[id]/voucher` | Apply an admin voucher code to an own `draft`, `pending`, or `awaiting_payment` rental. Discount is quoted on the server from the rental subtotal. One voucher per rental; a new code replaces the previous one. Codes with `owner_profile_id` only redeem when the rental customer matches the winner. A booking can use a voucher or wallet credit, not both. |
| DELETE | `/api/rentals/[id]/voucher` | Remove the applied voucher and restore the rental total. |
| POST | `/api/rentals/[id]/wallet` | Apply as much of the customer's referral wallet as the rent allows on an own `draft`, `pending`, or `awaiting_payment` rental. Rejected while a voucher is on the booking. Needs `20261225180000_referral_wallet.sql`. |
| DELETE | `/api/rentals/[id]/wallet` | Remove the applied wallet credit and return it to the wallet. |

**Create body:** product uuid/slug, startsOn, endsOn, pickupTime (`HH:mm`), quantity, firstName, lastName, phone?, notes?, status? (`draft` default)  
**Rate limit:** 20 creates / minute / user; 20 submits / minute / user; 12 identity uploads / minute / user; 20 voucher apply/remove / minute / user

Rental payloads include `waiver` when the customer has signed (`uuid`, `signerName`, `signerEmail`, `signerPhone`, `acceptedAt`, `privacyPolicyVersion`, `termsVersion`, bound version). They include `identity.submittedAt` after ID documents are uploaded. They include `voucher` (`uuid`, `code`, `name`, `discountAmount`) when a code is applied, plus `discountAmount` and `walletAmount` on the rental. Rental items include the product `depositAmount`, `lateFee`, and `replacementValue` used on the waiver. They never include `id`, `ip_address`, `signature_data`, or storage paths. The signed waiver body fills `{{RENTAL_EQUIPMENT}}` with those amounts, and the rented equipment name is shown in bold. The drone, Starlink, and camera clauses appear only when this rental includes that equipment. The sections that remain are numbered in order, including the late-return cross-reference. Voucher discounts reduce the rental total (down payment), not the deposit hold.

### Waivers

Current terms are public. Acceptance requires a signed-in owner of a `draft` or `pending` rental. IP and user agent are stored on the server and written to the audit log.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/waivers/current` | Current published version |
| POST | `/api/waivers/accept` | Bind current version to a rental |
| GET | `/api/waivers/invites/[uuid]` | Public invite lookup. Requires `token`. Always returns the waiver text (`uuid`, `version`, `title`, `body`) plus `signed`, `canSign`, `signerName`, `identitySubmitted`, `canUploadIdentity`, and `contact` (first name, last name, email, phone, `emailLocked`). The rental includes `totalAmount` (rent), `depositAmount`, and `amountDue` (rent plus deposit). A placeholder walk-in address is returned as a blank email. `canSign` is true only while the invite is unused and the rental has no signed waiver. After sign, the same link stays open so the customer can review the agreement and photograph ID photos. Never returns `token_hash` or signed file URLs |
| POST | `/api/waivers/invites/[uuid]/schedule` | Guest changes pickup date, return date, and pickup time on an unsigned `draft` before signing. Body: `token`, `startsOn`, `endsOn`, `pickupTime`, optional `hours` for an hourly booking. The booking keeps the daily or hourly type saved on the draft. `hours` on a daily booking is rejected. Availability ignores this rental so it does not block itself. Past dates and a pickup time that has already passed are rejected. Audited |
| GET | `/api/waivers/invites/[uuid]/calendar` | Availability calendar for that draft, with this rental left out. Requires `token` |
| POST | `/api/waivers/invites/[uuid]/contact` | Guest saves first name, last name, email, and phone before signing. Body includes `token`. A placeholder walk-in address is replaced with the email they enter. An email that already has an account is rejected. A real email already on the booking is left unchanged |
| POST | `/api/waivers/invites/[uuid]/accept` | Guest accept. Body: `token`, `waiverVersionUuid`, `signerName`, PNG `signatureData`. Refuses to sign until name, email, phone, and identity photos are on file |
| POST | `/api/waivers/invites/[uuid]/identity` | Guest ID photos for a `draft` or `pending` rental, before or after the waiver is signed. The sign page captures them with the camera, with an ID placement frame and a selfie pose guide. The Government ID camera detects the card, fills it with a light blue 75% opacity tracking shape, and asks for a retake when the ID is missing or blurry. The live camera and the captured photo stay on the upload card. A missing ID or a blurry photo shows the retake reason on that card and must be retaken. Blurry photos are rejected with 422. Multipart `token`, `governmentId`, `selfie`. Photos are compressed. No session. Never returns storage paths |
| GET | `/api/admin/waivers` | All versions |
| POST | `/api/admin/waivers` | Publish a new current version |
| GET | `/api/admin/waivers/[uuid]/pdf` | Admin PDF of a published version. `download=1` attaches the file |
| GET | `/api/admin/rentals/[id]/waiver-pdf` | Admin PDF of the signed rental waiver, including signature. Header shows live booking **From** / **To** (`pickupAt` / `returnAt`), so an extension moves the To datetime. `download=1` attaches the file. Desktop embeds the PDF; iOS/Android web use Open PDF / Download because those browsers do not render PDF blobs inside an iframe |
| PATCH | `/api/admin/rentals/[id]/continue` | Admin updates a booking (dates, pickup time, quantity, add-ons, name, phone, notes, optional `hours` for hourly arrange) while it is `draft`, `pending`, `awaiting_payment`, `paid`, `approved`, `ready_for_pickup`, `active`, or `overdue`. Optional `billingUnit: 'day'` converts an hourly booking to daily (one-way; active extensions must be cancelled first). Day → hour is rejected. Optional `addons: [{ uuid, quantity, complimentary? }]` replaces booking add-on lines (empty array clears them). `complimentary: true` prices that line at 0 and still holds stock. The pickup date may already be in the past, so an admin can extend the return date. Requotes on the server and ignores this rental when checking kit and add-on stock. The kit keeps the daily or hourly price saved on the booking when catalog or sale prices later change. Extra days or hours past the current return use the catalog price in effect at that time, the same rule as Extend. A signed `draft` becomes `pending` and holds those dates. A confirmed booking keeps its status, and the new dates stay held. An unpaid checkout amount is updated. When the booking is already paid, the paid payment keeps its amount and its `paid_at`, so the sale stays on the day it was paid. If the new dates, quantity, or add-ons cost more or less rent than what is paid, the difference stays open on the booking as an unpaid balance or an amount to refund until an admin settles it with `POST /api/admin/rentals/[id]/balance/paid` or `/balance/refunded`. Nothing is stored for the open amount: it is worked out from the payments (booking payment, plus balances paid, minus refunds given) against the current rent, leaving out extensions billed on their own and late fees. While a balance is unpaid, the commission is recorded only for the paid share of the rent (commission × paid rent ÷ rent, the same idea as an unpaid extension); the rest is added when the balance is marked paid. Only the held deposit, which is never a sale, is moved on the paid payment straight away when the deposit changes (`metadata.depositAdjustedAt`, `depositAdjustedFrom`). When the open amount moves, the response adds `paymentChange` (`paidAmount`, `newAmount`, `balanceDue`, `refundDue`) and the status history note records it. Audited as `rental.continue`. When the pickup date, return date, pickup time, or billing unit changes, a second entry `rental.schedule.admin` records the old and new schedule and billing fields, and the rental status history note lists the change |
| POST | `/api/admin/rentals/[id]/extend` | Extend an open booking. Body is either day mode (`endsOn`) or hour mode (`hours` 1–24) plus optional `note` and `preview` — not both modes. Hour mode needs the product `hourlyEnabled` with an hourly price (`20261130120000_rental_extension_hourly.sql`). With `preview: true` it returns `previousTotalAmount`, `extensionDays` / `extensionHours`, `billingUnit`, `hourlyPrice`, `extensionRentAmount`, `extensionLessAmount`, `totalAmount`, `addedAmount`, `returnAt`, and `canFulfill` without saving. Only the added time is charged (long-stay less or hourly less on the extension itself). Availability is checked from the original pickup without this rental. Writes a `rental_extensions` row, updates the rental (and hourly `billed_hours` when the booking is already hourly), commissioner commission, and payment amount. Audited as `rental.extend` |
| POST | `/api/admin/rentals/[id]/balance/paid` | Mark the unpaid balance of a paid booking paid. Body: `paymentMethod` (`cash`, `gcash`, `maya`, `bank`). Collects the unpaid rest of Total (rent + deposit) in one payment. Amounts are worked out on the server. Writes a paid `payment_transactions` row (`metadata.kind = balance`) dated now. Sales count only the rent portion on that day; any deposit in the same payment stays out of Sales. Issues a receipt. The commission share that waited for unpaid rent is recorded now; the amount added is kept on the payment as `metadata.commissionAmount`. Once the booking is fully paid and confirmed, Actual sales take the booking commission off on the later of the full-payment day and the confirmation day, even if the rental is not done yet. 409 when nothing is unpaid. Audited as `rental.balance.paid` |
| POST | `/api/admin/rentals/[id]/balance/refunded` | Mark the amount to refund on a paid booking as given back. Body: `paymentMethod` (how it was given). Always the full open refund. Writes a `payment_transactions` row with status `refunded` (`metadata.kind = refund`) dated now; Sales, Reports, and the dashboard subtract it on that day. No receipt. 409 when nothing is owed back. Audited as `rental.refund.given` |
| POST | `/api/admin/rentals/[id]/extensions/[uuid]/paid` | Mark an unpaid extension paid. Body: `paymentMethod` (`cash`, `gcash`, `maya`, `bank`). Writes a separate paid `payment_transactions` row (`metadata.kind = extension`) for the added amount, dated now, so Sales counts it only from that point. An extension made after the booking was paid stays `unpaid` until then; one made before the booking was paid is `included` in the booking payment. Paid extensions cannot be cancelled or re-dated. Audited as `rental.extension.paid` |
| PATCH | `/api/admin/rentals/[id]/late-fee` | Set the late fee type. Body: `type` (`schedule`, `product`, `half_day`, `full_day`, `hourly`, `custom`) and `customAmount` for `custom`. Not allowed once paid. The late fee is computed on the server from `return_at`: it adds up while the booking is `paid`, `approved`, `ready_for_pickup`, `active`, or `overdue` and past its return time, and stops when the rental is marked done or the fee is paid. `schedule` follows the waiver: ₱300 under 6 hours, half a day of rent from 6 to 12 hours, then 1 day of rent per day late. An hourly booking defaults to `hourly`: the equipment `hourlyLateFee` for each hour late, including a part of an hour. That rate is stated on the waiver and does not use the daily schedule. `GET /api/admin/rentals/[id]` returns it as `lateFee` (type, status `none`/`accruing`/`due`/`paid`/`void`, amount, hours late). Audited as `rental.late_fee.type` |
| POST | `/api/admin/rentals/[id]/late-fee/void` | Void an open late fee. Body: optional `reason`. Logged in status history and audited as `rental.late_fee.void` |
| POST | `/api/admin/rentals/[id]/late-fee/restore` | Restore a voided late fee. Audited as `rental.late_fee.restore` |
| POST | `/api/admin/rentals/[id]/late-fee/paid` | Record the late fee as paid. Body: `paymentMethod`. Writes a separate paid `payment_transactions` row (`metadata.kind = late_fee`) so Sales counts it; the main booking payment lookup skips it. Audited as `rental.late_fee.paid` |
| GET | `/api/admin/rentals/[id]/history` | Admin only. Status history for one rental, newest first, up to 100 entries: `uuid`, `fromStatus`, `toStatus`, `note`, `changedBy` (name of the person who made the change), `createdAt`. Includes notes for pickup and return changes. Shown as Rental history below the Summary on the continue form. Read-only; never returns internal ids |
| GET | `/api/admin/rentals/[id]/extensions` | Extension log for one rental, newest first: previous and new return, previous and new rent, added amount, note, admin name, time, `cancelledAt`, `cancelReason`, and `canCancel`. Never returns internal ids |
| PATCH | `/api/admin/rentals/[id]/extensions/[uuid]` | Edit an active extension. Body: optional `note`, and either `endsOn` (day extension) or `hours` (hour extension), optional `preview`. The note can change on any active entry. Schedule changes only on the latest unpaid active extension while the booking still ends on it: re-priced from the return before that extension. Keep the same billing mode the extension used. Stamps `edited_at`. Needs `20261023020000_rental_extension_edit.sql` and hourly columns from `20261130120000_rental_extension_hourly.sql`. Audited as `rental.extension.edit` |
| POST | `/api/admin/rentals/[id]/extensions/[uuid]/cancel` | Cancel the latest active extension while the return date is still the extended one. Optional `reason`. Moves the return back, subtracts the added amount from the rent and line, recalculates an assigned commission, updates the payment amount, and marks the log row cancelled (kept on file). Needs `20261023010000_rental_extension_cancel.sql`. Audited as `rental.extension.cancel` |
| PATCH | `/api/admin/rentals/[id]/commissioner` | Assign or clear a commissioner on a shop booking that is open, returned, or completed. Body: `commissionerUuid` or `""`. The status stays unchanged. Commission per day is recorded or voided. A storefront booking stays with that commissioner and returns 409 if the assignment would change. Audited |
| POST | `/api/admin/rentals/[id]/waiver-invite` | Admin sends a one-time `/waivers/sign/{uuid}?token=` link. Optional `email` override. Returns `{ uuid, expiresAt, sent, waiverUrl }`. Audited |
| POST | `/api/commissioner/rentals/[id]/waiver-invite` | Commissioner. Same waiver sign link for an own unsigned open booking. Optional `email`. Returns `{ uuid, expiresAt, sent, waiverUrl }`. Audited |
| POST | `/api/admin/rentals/[id]/waiver` | Admin records an in-person waiver signature on the continue form. Body: `waiverVersionUuid`, `signerName`, PNG `signatureData`. Same acknowledgments as the public sign page. Audited |
| DELETE | `/api/admin/rentals/[id]/waiver` | Admin sets a signed open rental back to unsigned so the customer or shop can agree and sign again. Previous signer name, time, and version are written to the audit log. The latest guest invite is reopened. Identity photos stay. Audited |
| POST | `/api/admin/rentals/[id]/identity` | Admin uploads `governmentId` and `selfie` for a `draft`/`pending` rental. Waiver is not required. Blurry photos are rejected with 422. Server compresses to JPEG before S3. |
| GET | `/api/admin/rentals/[id]/identity/details` | Admin only. Reads the government ID and returns `name`, `age`, `birthday`, `address`, and `idNumber`. A field that cannot be read is `null`. Never returned on customer or guest rental payloads. Needs `20261226120000_identity_details.sql`; until then returns 409 naming that file. Audited without the extracted values |

**Accept body:** rental uuid or code, `waiverVersionUuid`, `signerName`, PNG data-URL `signatureData`. The sign page also requires acknowledgment checkboxes before submit, including that the down payment is not refundable once booked; those flags are UI-only and are not stored as separate columns. On a guest sign link, any missing first name, last name, email, and phone are entered first and saved on the customer profile. The waiver stamps email and phone from that profile. The bound `waiver_versions` row is the immutable snapshot. The server also stamps the current Privacy Policy (`JRY-PRIVACY-v1.0`) and Terms (`JRY-TC-v1.0`) versions on the acceptance and on the customer profile. A guest link photographs identity documents before the waiver is accepted when the shop has not uploaded them. A signed-in customer photographs them after accept, then submits the draft request before checkout. Administrators upload the same photos from the rental and do not use the camera.

An administrator can finish a customer draft on `/admin/rentals/[id]/continue`, change pickup date, return date, pickup time, and booking add-ons (including a shop time that has already passed today), upload the government ID and selfie there, and have the customer agree and sign on that page. Saving before the waiver is signed keeps the rental a draft. Saving after the waiver is signed sets a `draft` to `pending` and holds those dates for that equipment. A confirmed booking (`pending`, `awaiting_payment`, `paid`, `approved`, `ready_for_pickup`, `active`, or `overdue`) can still be changed from the same form, including after its pickup date has passed, so the shop can extend the return date. Saving keeps that status and moves the date hold. The saved kit price stays on the booking; a later catalog or sale price applies only to extra days or hours past the current return. A returned, completed, cancelled, or rejected rental cannot be changed. New bookings still cannot start in the past. The availability check ignores this rental so it does not block itself. Continue also auto-creates a guest `/waivers/sign/{uuid}?token=` link the shop can copy even after the waiver is signed. That public page always shows the Equipment Rental Agreement. Unsigned rentals require any missing name, email, and phone, and ID photos when the shop has not uploaded them, before the acknowledgments, signature pad, and I agree and sign button can be submitted. After it is signed, the form is locked and the customer can still photograph ID photos in the browser without an account. An administrator can change that signed status back to unsigned on an open rental (`draft` through `ready_for_pickup`) so they can agree and sign again; the previous signature is kept in the audit log, not in the rental. Continue also shows an admin-only View signed waiver button. Customers cannot open that signed PDF. The raw token is never stored; `rental_waiver_invites` keeps a sha256 hash only. Guest accept stamps the rental owner’s profile and marks the invite used.

**Create booking body:** productUuid, startsOn, endsOn, pickupTime, quantity, notes?, optional `addons: [{ uuid, quantity, complimentary? }]`, and optional customerUuid, firstName, lastName, phone, and email. Equipment and dates are enough. Admin-only `complimentary: true` prices that line at 0 while still holding stock. Today’s past shop times are allowed. The rental stays `draft` and is not attached to the admin. When no customer and no email are given, the server opens a placeholder customer; that address is never emailed or returned. The response includes `waiverUrl` for `/waivers/sign/{uuid}?token=`. ID photos are optional on this page; if both files are chosen they go to `POST /api/admin/rentals/[id]/identity`.  
**Continue body:** startsOn, endsOn, pickupTime, quantity, firstName, lastName, phone?, notes?, commissionerUuid?, optional `hours` (1–24) to arrange an hourly booking, optional `billingUnit` (`day` \| `hour`). Admin-only: an hourly booking can be switched to daily with `billingUnit: 'day'` (no `hours`); active extensions must be cancelled first. A daily booking cannot be changed to hourly — use an hourly extension instead. A commissioner uuid records that person on a shop rental and writes a pending commission expense from the equipment’s commission per day. A blank value clears the commissioner and voids that expense. A storefront booking keeps that commissioner, stores commission per day as 0, and records the listed-price share instead.  
**Admin quote:** `POST /api/admin/rentals/quote` uses the same window as continue and does not reject a pickup time that has already passed today. Optional `exceptRentalUuid` leaves that rental out of the kit and add-on stock checks. Optional `commissionerUuid` adds commission per day on a shop booking. A storefront `exceptRentalUuid` quotes the listed-price share instead. Optional `addons` prices flat add-on lines into the quote and `paymentChange`. Admin lines may include `complimentary: true` to waive the catalog fee. Public `POST /api/rentals/quote` still requires a later pickup time and rejects `exceptRentalUuid`.  
**Invite body:** email?  
**Contact body:** token, firstName, lastName, email, phone.  
**Rate limit:** 80 reads / minute / IP; 20 accepts / minute / user; 40 invite reads / minute / IP; 40 invite calendars / minute / IP; 20 invite schedule updates / minute / IP; 20 invite accepts / minute / IP; 20 invite contact saves / minute / IP; 12 guest identity uploads / minute / IP; 20 admin invites / minute / admin; 20 admin in-person accepts / minute / admin; 20 admin waiver resets / minute / admin; 40 admin publishes / minute / admin; 20 PDF downloads / minute / admin

### Privacy Policy

The published policy is versioned (`JRY-PRIVACY-v1.0`) and public at `/privacy`. Registration requires a Privacy Policy acknowledgment that is stored separately from Terms acceptance, optional marketing consent, and the rental waiver.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/privacy/current` | Current version, dates, and body |

Account-level fields: `privacyPolicyVersion`, `privacyAcceptedAt`, `termsVersion`, `termsAcceptedAt`, `marketingOptIn` on `GET /api/auth/me` and `PATCH /api/auth/profile`. Clients cannot send role.  
**Rate limit:** 80 reads / minute / IP

### Terms & Conditions

The published Terms are versioned (`JRY-TC-v1.0`) and public at `/terms`. They govern the website and rental service and stay separate from the waiver and Privacy Policy. Cancellation follows the waiver: the down payment is not refundable once the rental is booked.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/terms/current` | Current version, dates, and body |

### Cookie Policy

The published Cookie Policy is versioned (`JRY-COOKIE-v1.1`) and public at `/cookies`. It describes essential session cookies used to sign in, and Google Tag Manager (`GTM-T99S8FFS`, override with `NUXT_PUBLIC_GTM_ID`) loaded only after the visitor accepts the current Cookie Policy. Visitors see a consent notice until they accept; that acknowledgment is stored only in the browser. Registration still requires Terms and Privacy, not a separate cookie checkbox.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/cookie-policy/current` | Current version, dates, and body |

**Rate limit:** 80 reads / minute / IP

### Storefront visits

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/visits` | Body `{ path }`. Server stores the request **public** IP and country (private/local IPs skipped). Same IP+path within 15 minutes is ignored. Never returns the IP. Needs `20261216120000_site_visits.sql` and `20261216130000_site_visits_country.sql`. 40 / minute / IP |

Rental payloads include `payments` (`uuid`, amount, currency, provider, status, method, paidAt, checkoutUrl). They never include `id` or `provider_transaction_id`.

### Payments

Customers see active bank and QR methods from `GET /api/payment-methods` and send the rent plus the deposit. On `/rentals/[id]/pay`, a customer who booked for themselves picks one method from a dropdown once the waiver is signed, ID photos are on file, and the request is submitted (`pending` or `awaiting_payment`). After they tap I've sent the payment, the page asks them to message a screenshot or proof of payment, with their booking code, to the JRY Rentals Facebook page (`https://www.facebook.com/jryrentals`). Admins manage the methods, QR codes, and account details on `/admin/payments`. After the return time, an administrator marks the rental done and that deposit is removed from the paid amount so sales keep the rent. Server-created intents remain available for a future live adapter. Amount and currency come from the rental total (PHP). Clients cannot send `amount` or `status`. A signed waiver, submitted identity documents, and a shop-confirmed (`awaiting_payment`) request are required for customer checkout. An administrator can also `POST /api/admin/rentals/[id]/paid` after the waiver and identity are on file as a full payment or a partial payment with `amount`; that writes a paid shop payment for the collected amount, records that share in sales, and leaves any remainder as Balance unpaid. Customer payment status otherwise changes only from a verified webhook or a server-side provider retrieve.

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/payments/create` | Create or reuse an open intent |
| GET | `/api/payments/[id]` | Owner only |
| POST | `/api/payments/[id]/verify` | Provider retrieve, then apply |
| POST | `/api/payments/webhook` | HMAC `x-lumen-payment-signature` |
| POST | `/api/payments/sandbox/complete` | Local development only, with `PAYMENT_SANDBOX_ENABLED=true` |

**Create body:** rental uuid or code  
**Webhook body:** `{ provider, providerTransactionId, status, paymentMethod?, paidAt? }`  
**Signature:** `sha256=` + hex HMAC-SHA256 of the raw body with `PAYMENT_WEBHOOK_SECRET`  
**Rate limit:** 20 creates or verifies / minute / user; 60 webhooks / minute / IP

### Payment methods

Admins configure GCash, Maya, bank transfer, or similar methods and upload a QR image. Signed-in customers read only active methods. Images are stored in the public `payment-qr-images` bucket. Responses use `uuid` and `code` — never database primary keys.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/payment-methods` | All methods |
| POST | `/api/admin/payment-methods` | Create method |
| PATCH | `/api/admin/payment-methods/[uuid]` | Update method |
| POST | `/api/admin/payment-methods/[uuid]/qr` | Multipart `file` (JPG/PNG/WebP/HEIC, 15 MB). Server compresses to JPEG before S3 |
| DELETE | `/api/admin/payment-methods/[uuid]/qr` | Remove QR image and storage object |
| POST | `/api/admin/payment-methods/[uuid]/logo` | Multipart `file` (JPG/PNG/WebP/HEIC, 15 MB). Server resizes to 512 px and stores PNG (keeps transparency) in `payment-qr-images`. Needs `20261025010000_payment_method_logo.sql`. Returned as `logoUrl` on payment methods |
| DELETE | `/api/admin/payment-methods/[uuid]/logo` | Remove the logo and its storage object |
| GET | `/api/payment-methods` | Active methods for signed-in customers |

**Method body:** name, optional code, accountName, accountNumber, instructions, sortOrder, isActive. Extra fields such as `id` are rejected.  
**Rate limit:** 40 admin writes / minute / admin; 80 customer reads / minute / user

Customers send the rental total to these bank or QR details. The methods do not confirm payment. Status still changes only from a verified webhook or a server-side provider retrieve.

Rental payloads include `receipts` (`uuid`, `receiptNumber`, `issuedAt`, snapshot). Snapshots never include internal ids.

### Receipts and email

Receipts are issued by the server when a payment is confirmed. Customers may read their own rows. A booking receipt shows the daily or hourly rate stored on the booking, which is the sale price when that line was booked during a sale. When that charged rate is the sale price, the regular price is crossed out on the receipt page, the acknowledgement email, and the A4 PDF. Discounts stay based on the charged rate. The issued-receipt email includes a thank-you message, Facebook/Instagram/website links, and an A4 PDF acknowledgement attachment. Email sends use the active SMTP provider (Resend or Gmail) and are recorded in `email_logs` with a payload hash so the same confirmation or reminder is not sent twice.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/receipts/[id]` | By `uuid` or `RCP-` number |
| POST | `/api/receipts/[id]/email` | Email the 58 mm acknowledgement receipt. Body is `{ email }`. The page prefills the address saved on the receipt, and the sender can replace it. One successful send per receipt and address |
| POST | `/api/admin/rentals/remind` | Admin pickup or return reminder. Writes the customer notification and emails them |

**Remind body:** rental uuid or code, `type`: `pickup` \| `return`  
**Rate limit:** 8 acknowledgement receipt emails / minute / user; 20 reminder sends / minute / admin

Print view: `/receipts/[number]` (signed-in owner, blank layout). The same page can email that 58 mm acknowledgement receipt. When an administrator or commissioner records Payment Receive they sign on a pad; that PNG is stored on the receipt snapshot as `receivedBySignature` and printed next to **Received by** on A4 (hidden on 58 mm). A commissioner-recorded payment prints that commissioner’s name as Received by. A shop-recorded payment still prints the shop Received by name.

### Admin operations

Admin session required. Role is loaded from `profiles`. Responses use `uuid` / `code` only.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/goal` | Monthly sales goal forecast for the current Asia/Manila month. Month sales use the same actual-sales rule as the dashboard: paid rent counts on the billed rental days, and a booking’s commission comes off those days once the booking is fully paid and confirmed, even if the rental is not done yet. Returns predicted expenses (active recurring due this month + average variable costs from up to 6 prior months), break-even and buffered sales goal (`autoSalesGoal` plus effective `salesGoal`), MTD progress, bookings needed from average paid-booking revenue, history series for charts, trend percents, `runway` (daily/weekend need + pace checklist), `pipeline` (pending / awaiting payment / unpaid balance toward the goal), `pushKits` (top kits with open days in the next week), `paceChart` (day-by-day cumulative MTD sales vs required pace), `commissionerSplit` (MTD booking sales by commissioner toward the goal), `settings` (`bufferRate`, optional manual goal), and tips (`tipsSource` `ai` via free Groq when `GROQ_API_KEY` is set, otherwise rule-based). Aggregates only — no customer PII. |
| PUT | `/api/admin/goal/settings` | Admin-only. Persist goal overrides in `settings` key `sales_goal`: `bufferRate` (0–1), `useManualGoal`, `manualSalesGoal`. Returns the refreshed Goal payload. Audited. |
| GET | `/api/admin/analytics/sales` | Admin-only actual sales for the dashboard chart. Without `month` or `year`, returns the last 14 Asia/Manila days. `month=YYYY-MM` returns that month’s days, stopping at today for the current month. `year=YYYY` returns that year’s monthly totals, stopping at the current month. Future months and years are refused, and `month` with `year` is refused. Same actual-sales rule as the dashboard chart: paid rent is counted on the booking’s billed rental days, and a stay that crosses a month is split across those days. A booking’s commission comes off those same rental days once the booking is fully paid and confirmed, even if the rental is not done yet. Until then the paid rent stays in sales. A commissioner booking counts the paid rent, and the booking commission comes off once the booking is fully paid and confirmed. A commission with no booking comes off on the day it was recorded. Returns `points`, `grain` (`day` or `month`), `month`, `year`, `startsOn`, `endsOn`, and the `months` and `years` that have sales activity. Aggregates only — no customer PII. |
| GET | `/api/admin/analytics` | KPIs (including `lastMonthSales` for the whole previous Asia/Manila month and `monthSalesDelta`, the percent change from it; `percent` is null when last month had no sales; `netRevenueShare` is net revenue as a percent of total sales, null when there are no sales), 14-day sales, status counts, top products, commissioner ranks from highest commission to lowest, recent expenses, active recurring expenses, `promoSale` (this Asia/Manila month’s sale-priced vs regular-priced booking counts and actual sales after discounts and unpaid rent balance; commission comes off once the booking is fully paid and confirmed, even before the rental is done, with `leader` `sale` \| `regular` \| `tie` \| `none`), `todayOps` (pickups today, returns today, awaiting-payment count), `openMoney` (unpaid rent on bookings awaiting payment, unpaid extension amounts, and paid bookings with a balance due, leaving out draft, pending approval, completed, cancelled, rejected, and archived bookings, plus deposits still held on fully paid open bookings), `kitUtilization` / `addonUtilization` (units booked or out — active and upcoming rentals — vs capacity/percent, plus `top` most-booked items up to 7 with per-item `availableQuantity`). Active Rentals includes `active` and `overdue` rows, plus paid, approved, and ready-for-pickup rows whose pickup time has started and whose return time has not. Overdue counts bookings still out past their return time (live; does not wait for the cron to flip status to `overdue`). Commissioner ranks sum `commission_amount` by commissioner and leave out cancelled and rejected bookings. KPIs `totalExpenses` (non-void costs, commissions excluded), `totalCommissions` (non-void commission expenses, unclaimed and collected), and `totalSpent` (both). `netRevenue` stays actual sales minus `totalExpenses`, because actual sales already deduct commissions. Dashboard actual sales (today, month, all time, 14-day chart) count paid rent on the booking’s billed rental days and take a booking's commission off those same days once the booking is fully paid and confirmed. A commission with no linked booking uses its `incurred_on` date. The commissions report still lists recorded commissions by `incurred_on`. Promo Sale uses `rental_items.booked_on_sale` and the billed rental days that fall in the month; amounts use the same actual-sale rule as the rentals list (`total_amount` after discounts and unpaid balance; commission comes off once the booking is fully paid and confirmed, even before the rental is done). It leaves out draft, cancelled, and rejected rentals. Open money uses the same balance rules as rental detail (including extensions). Deposits held count the booking deposit on each fully paid open booking until the rental is finished, including older rent-only Payment Receive rows that did not store the deposit on the payment. A booking that is not yet fully paid stays out. Kit utilization uses the same active group as the Active KPI. Aggregates only. |
| GET | `/api/admin/calendar` | Rentals (including drafts) and admin-blocked dates overlapping a `YYYY-MM` month in Asia/Manila. Days use pickup/return windows so a return morning still shows as booked. Each rental has `originalEndsOn` (last day of the first booking) when it has an active extension, so days after it are drawn as faded, striped extension days. The admin calendar draws those bookings as bars on a phone and on desktop. |
| GET | `/api/admin/calendar/find?code=` | Find up to 8 calendar bookings whose booking ID contains `code` (letters, numbers, dashes; at least 3). Same statuses as the calendar. Returns rental `uuid`/`code`, dates, equipment, and customer name only. The admin calendar jumps to the picked booking's month and highlights it; each booking ID keeps one color and is drawn as one bar per week. |
| GET | `/api/admin/sales` | Paid payments in a date range; `format=csv` exports the same sales report |
| GET | `/api/admin/settings` | Business profile for receipts |
| PATCH | `/api/admin/settings` | Update name, contact, and policy copy. Currency and timezone stay PHP / Asia/Manila |
| GET | `/api/admin/system-health` | Admin. Live health: readiness flags, Supabase latency, database size (needs `admin_database_health` RPC), storage buckets, SMTP, maintenance, and Vercel env (no secrets). 30 / minute |
| GET | `/api/admin/maintenance` | Maintenance toggle, title, explanation, and images |
| PATCH | `/api/admin/maintenance` | Enable or disable the public maintenance page |
| POST | `/api/admin/maintenance/images` | Multipart `file` (one or more) + `alt` (JPG/PNG/WebP/HEIC, 15 MB). Server compresses to JPEG before S3 |
| DELETE | `/api/admin/maintenance/images/[uuid]` | Remove image and storage object |
| GET | `/api/admin/audit-logs` | Append-only audit trail. Search action/entity/public id. Paginated |
| GET | `/api/admin/site-visits` | Admin list of storefront visits for **Audit logs ips**: visit `uuid`, public `ipAddress`, `country`, `countryCode`, `path`, `createdAt`, optional customer name. Search IP, country code, or path. Paginated |
| GET | `/api/admin/rentals` | All rentals, search code, `status`, optional `group`, pagination (`page`, `pageSize` default 10, max 100). `status=active` uses the same live window as `group=active`. `status=overdue` is live past the return time. `group` is `upcoming` (`paid`, `approved`, or `ready_for_pickup` with a pickup time still ahead), `active` (`active` or `overdue`, or a booked rental between its pickup and return time), `done` (`returned` or `completed`), or `cancelled` (`cancelled` or `rejected`). The split uses the server clock, the same rule as the dashboard Active and Upcoming counts. Sort (needs `20261130100000_admin_rental_list_sort.sql`): pending (`draft` / `pending` / `awaiting_payment`) first, then ongoing/active (`paid` / `approved` / `ready_for_pickup` / `active` / `overdue`), then completed (`returned` / `completed`), then cancelled (`cancelled` / `rejected`). Pending and ongoing are oldest `created_at` first; completed and cancelled are newest first. Each item also returns `group` (`upcoming`, `active`, `done`, `cancelled`, or `null`) and the list tags only `upcoming` and `active` rows. `/api/admin/analytics` KPIs also return `doneRentals` and `cancelledRentals` |
| POST | `/api/admin/rentals` | Admin creates a `draft` with equipment and dates. Name, phone, email, and `customerUuid` are optional. Optional `addons` attaches linked extras; `complimentary: true` prices that line at 0 and still holds stock. A new email opens a customer account on the server; with no email the server opens a placeholder customer that is never emailed. The generated password is never returned. The response includes a one-time `waiverUrl`. The booking is attached to that customer, not the admin. Audited |
| GET | `/api/admin/rentals/[id]` | By uuid or code |
| POST | `/api/admin/rentals/quote` | Admin pricing for new bookings and continue. Admin and commissioner bookings count only confirmed holds (`paid`, `approved`, `ready_for_pickup`, `active`, `overdue`) against stock, so a `draft`, `pending`, or `awaiting_payment` booking does not stop the shop from booking those dates. Customer self-bookings still count every open hold. Allows a pickup time that has already passed today. Optional `exceptRentalUuid` leaves that rental out of the kit and add-on stock checks so it does not block itself, and keeps that booking’s saved kit price unless the return moves later. Optional `addons` same as public quote, plus admin-only `complimentary` per line. Other occupying windows still block `canFulfill`. When that rental already has a paid payment and can still be changed, the quote adds `paymentChange` (`paidAmount`, `newAmount`, `balanceDue`, `refundDue`): where the booking would stand with those dates and add-ons, worked out with the same rule as the save. `paidAmount` is what is collected so far and `newAmount` is the new rent plus the held deposit. The balance or refund counts rent only |
| DELETE | `/api/admin/rentals/[id]` | Permanently delete a rental by uuid or code. Removes items, payments, receipts, waiver, identity files, and status history. Admin only, audited |
| GET | `/api/admin/vouchers` | Search code/name, status, pagination. Response includes `summary` for shop-wide tracking (not limited to the current page): `{ active, feedbackGiven, giveawayGiven, given, timesUsed, unused, usedCodes, discountGiven, mostUsed, byKind, byDiscountType, byMonth }`. `mostUsed` rows use voucher `uuid` and `code`. |
| POST | `/api/admin/vouchers` | Create a percent or fixed discount code. Blank `code` is generated as `JRY-XXXXXX` |
| PATCH | `/api/admin/vouchers/[uuid]` | Update name, code, amounts, limits, dates, or status |
| PATCH | `/api/admin/rentals/[id]/continue` | Update a `draft`, confirmed, paid, approved, ready-for-pickup, active, or overdue booking. Optional `addons` replaces booking add-on lines (`complimentary: true` waives that line). A past pickup date is allowed so the return date can be extended. Requotes dates, pickup time, quantity, and add-ons, ignoring this rental in the availability check. The kit keeps its saved price; extra time past the current return uses the current catalog price. Today’s past shop times are allowed. A signed `draft` becomes `pending`. Later statuses stay as they are, and the new dates stay held. Paid bookings keep the paid payment and surface balance due or refund due when the total changes. Audited as `rental.continue`, plus `rental.schedule.admin` when the pickup or return date or time changes |
| POST | `/api/admin/rentals/[id]/waiver-invite` | Email or copy a one-time guest waiver link. Audited |
| POST | `/api/admin/rentals/[id]/waiver` | Record an in-person agree-and-sign on the continue form. Audited |
| POST | `/api/admin/rentals/[id]/identity` | Admin ID and selfie upload for `draft`/`pending`. No waiver required. Blurry photos return 422. Compressed JPEG on S3 |
| PATCH | `/api/admin/rentals/[id]/commissioner` | Assign or clear a commissioner on `draft` through `overdue`, plus `returned` and `completed`. Cancelled bookings cannot be reassigned. Status stays unchanged. Body: `commissionerUuid` or `""`. Records or voids the commission expense. Audited |
| POST | `/api/admin/rentals/[id]/voucher` | Admin. Body `{ code }`. Apply a voucher to a `draft`, `pending`, or `awaiting_payment` booking (including walk-in bookings created for a customer). Same rules as the customer voucher endpoint: discount from subtotal, one code per rental, `owner_profile_id` must match the booking customer, and wallet credit must be removed first. Audited as `rental.voucher.admin_apply`. 40 / minute / admin |
| DELETE | `/api/admin/rentals/[id]/voucher` | Admin. Remove the applied voucher and restore the rental total. Audited as `rental.voucher.admin_remove`. 40 / minute / admin |
| POST | `/api/admin/rentals/[id]/confirm` | `pending` → `awaiting_payment`, or `approved` when a voucher covers the full total. Dates stay reserved. Emails the customer a booking confirmation with booking number, equipment, duration, from/to (no amounts), plus Facebook, Instagram, and the site link. Placeholder guest emails are skipped. Audited |
| POST | `/api/admin/rentals/[id]/cancel` | Admin cancels a `draft`, `pending`, `awaiting_payment`, `paid`, `approved`, or `ready_for_pickup` booking. Optional `reason`. Releases the dates, cancels any unpaid checkout, and voids an open commission. A paid payment is kept as `paid` with `nonRefundable` metadata, so the deposit and down payment stay in Sales and are not refunded. Active or overdue rentals cannot be cancelled. Audited |
| POST | `/api/admin/rentals/[id]/paid` | Admin records a shop payment (`cash`, `gcash`, `maya`, or `bank`). Body: `paymentMethod`, optional `paymentType` (`full` default, or `partial`), `amount` when partial, and optional `receivedBySignature` (PNG data-URL). Full payment is Total (rent + deposit). Partial records only the amount paid now (must be less than that total); rent is covered first, and the rest shows as Balance unpaid until `POST .../balance/paid`. The deposit portion of the payment is not a sale. A booking already marked paid after its rent was collected stays paid and is not reopened as Balance unpaid for the deposit. Creates a paid `payment_transactions` row so the paid rent share appears in sales and issues a receipt; when a signature is sent it is stored on the receipt snapshot for A4 **Received by**. Moves `draft`/`pending`/`awaiting_payment` to `paid` after waiver and identity are on file. Audited |
| POST | `/api/admin/rentals/[id]/complete` | Admin marks a rental done. By default after the return time; body `{ force: true }` finishes early while the period is still open (paid through overdue/returned statuses only). Status becomes `completed`. If the payment included the deposit, that deposit is subtracted from the paid amount so sales keep the rent. Also creates a feedback link and emails the customer a thank-you message with that link (placeholder guest emails skipped; failed sends do not undo finishing). Early finishes are noted in status history and audit (`forcedBeforeReturn`). Audited |
| POST | `/api/admin/rentals/[id]/approve` | `paid` → `approved`, or `awaiting_payment` when a voucher covers the full total. Audited |
| GET | `/api/admin/customers` | Customer profiles, account email, phone, rental counts, and the customer badges (`returningClient`, `verifiedClient`, `verifiedTier`). Email comes from the sign-in account and is admin-only |
| GET | `/api/admin/customers/deleted` | Deleted customer, commissioner, and admin profiles, including the sign-in email, role, and `deletedAt`. Admin only |
| GET | `/api/admin/system-users` | Profiles with `role = admin`, including the sign-in email |
| GET | `/api/admin/commissioners` | Profiles with `role = commissioner`, including the sign-in email and `referralCode`. Each commissioner has a public storefront link `/c/{referralCode}` (also shown as Copy storefront link in Admin → Customers and on the commissioner portal). Legacy `/c/{uuid}` links still resolve. Customers who book from that storefront stay with that commissioner. Needs `20261202100000_commissioner_referral_code.sql`. Each item may include `promoQrs: [{ uuid, name, code, pageUrl, isActive }]` for promotion QRs that credit that commissioner when their voucher is used (empty until `20261213100000_promo_qr_commissioner.sql`). |
| GET | `/api/commissioners/referral/[token]` | Public. Resolves a short `referral_code` or legacy commissioner uuid to `{ uuid, referralCode }`. Used by `/c/[id]` before remembering the referral and opening the storefront. Rate-limited. |
| GET | `/api/admin/commissions` | Commissions from approved bookings (approved through completed): per-commissioner unclaimed and collected totals, the unclaimed list, the collected list, and `rankings` (commission amount, booking count, and permanently linked customer count per commissioner for leaderboard charts). Rental `uuid`/`code` and commissioner `uuid` only |
| POST | `/api/admin/commissions/[uuid]/collect` | Mark an unclaimed commission collected once the commissioner is paid. The commission expense becomes `paid`. Only allowed after the booking is completed. Audited as `commission.collect` |
| POST | `/api/admin/customers/[uuid]/promote` | Make a customer a system admin. Audited. Clients cannot send `role` |
| POST | `/api/admin/customers/[uuid]/commissioner` | Make a customer a commissioner. Audited. Clients cannot send `role` |
| PATCH | `/api/admin/customers/[uuid]/assigned-commissioner` | Link a customer to a commissioner. Body: `commissionerUuid` (empty string to unlink). New bookings for that customer, whether they book online or an admin books for them, are recorded to that commissioner with the equipment's commission per day, and the commission follows the normal rules (recorded once approved, unpaid extensions not counted). Bookings made by a commissioner keep that commissioner. Existing bookings are not changed. `GET /api/admin/customers` returns `linkedCommissioner`. Needs `20261026000000_customer_commissioner_binding.sql`. Audited as `profile.commissioner_link` / `profile.commissioner_unlink` |
| DELETE | `/api/admin/customers/[uuid]` | Delete a customer, commissioner, or another admin. Not allowed on your own account, on the last admin, or while the account has an open booking (`draft` through `returned`) as customer or commissioner. The sign-in is banned and the profile is marked `deleted_at`, so it leaves the admin lists and cannot use the app, while its rentals, payments, receipts, and audit history stay. Needs `20261023030000_profile_soft_delete.sql`. Audited as `profile.delete` |
| POST | `/api/admin/customers/[uuid]/restore` | Restore a deleted customer, commissioner, or admin. Clears `deleted_at` and lifts the sign-in ban so the same profile can sign in again. Admin only. Audited as `profile.restore` |
| GET | `/api/notifications` | Signed-in recipient. Each item may include `href` to `/rentals/{code}` when the notice belongs to a booking |
| POST | `/api/notifications/[id]/read` | Mark own notification read |

Commissioner routes require `role = commissioner`. `GET /api/commissioner/dashboard` returns that commissioner’s own pending, upcoming, active, overdue, done, today’s pickups and returns, awaiting payment, commission amounts and counts, assigned device count, up to 6 recent bookings (`uuid`/`code`, product name, client first and last name), and chart series: bookings and commission for the last 14 days, bookings for the last 6 months, bookings by status, most booked equipment, status mix, and commission mix. It does not return shop-wide sales, other commissioners, ID photos, ID readings, customer email, or database ids. `GET /api/commissioner/products` lists only equipment assigned to that commissioner or equipment they requested from another commissioner, with booking prices and the admin-set commission per day. `GET /api/commissioner/promo-qrs` returns `{ items: [{ uuid, name, code, pageUrl, isActive }] }` for promotion QRs the shop linked to that commissioner (empty until the commissioner SQL is applied, or when none are linked). `GET /api/commissioner/availability/calendar` is the availability calendar for a new commissioner booking and counts only confirmed holds, like their quotes and bookings. Optional `exceptRentalUuid` leaves that commissioner’s own booking out of the hold count while they edit it. `GET /api/commissioner/calendar` is the operations calendar of that commissioner’s own bookings for a month. `POST /api/commissioner/rentals/quote` and `POST /api/commissioner/rentals` book one piece of equipment for a client. The create body can include optional `customerUuid` for an own client, `hours` for an hourly kit, and `addons`. The rental is `pending`, recorded on that commissioner, and holds the dates. The response can include a one-time `waiverUrl`. `/commissioner/bookings/new` uses the same stepped layout as the admin New booking page. `GET /api/commissioner/rentals` and `GET /api/commissioner/rentals/[id]` return only that commissioner's bookings (including customer bookings attributed via referral or a linked promotion QR voucher), with `commissionStatus` `not_recorded` \| `unclaimed` \| `collected`, waiver and ID status, sales fields, and payment balance. They do not return ID photos, ID readings, customer email, or waiver signer email or phone. `GET /api/commissioner/rentals/[id]/devices` lists assigned devices without bag or Wi-Fi secrets, that commissioner’s own devices that can be assigned, other commissioners’ matching devices with availability, and borrowed devices the owner approved. `POST /api/commissioner/rentals/[id]/devices` assigns an own storefront device on a storefront booking, or a borrowed device after approval on any rental that commissioner owns, including a rental a customer booked. `GET /api/commissioner/peer-devices` lists other commissioners’ hosted devices with availability for a booking-page borrow request. Optional `rentalUuid` limits the list to that booking’s equipment and dates. `/commissioner/equipment` does not use this list. The list returns device uuid, asset code, product name, commissioner name, and availability. It does not return serial numbers, prices, emails, phones, bag, or Wi-Fi secrets. `GET /api/commissioner/device-borrows` lists incoming and outgoing borrow requests and open rentals that can request a device, including customer bookings. `POST /api/commissioner/device-borrows` sends a request (`deviceUuid`, `rentalUuid`). `POST /api/commissioner/device-borrows/[uuid]/approve` and `/decline` are for the owning commissioner. `POST .../cancel` is for the requester. Needs `20261230140000_commissioner_device_borrows.sql`. `POST /api/commissioner/rentals/[id]/voucher` applies a voucher to that commissioner’s own `draft`, `pending`, or `awaiting_payment` booking. Body `{ code }`. Shop codes work as usual. A personal code (`owner_profile_id`) is accepted when it belongs to the booking customer or to that commissioner. Wallet credit must be removed first. Discount is quoted on the server. `DELETE /api/commissioner/rentals/[id]/voucher` removes the applied voucher. Another commissioner’s booking returns 404. Audited as `rental.voucher.commissioner_apply` / `rental.voucher.commissioner_remove`. 20 / minute / commissioner. `POST /api/commissioner/rentals/[id]/confirm` accepts a pending booking. `POST /api/commissioner/rentals/[id]/paid` records a payment after the waiver and ID are on file. `POST /api/commissioner/rentals/[id]/balance/paid` collects a remaining balance. `POST /api/commissioner/rentals/[id]/approve` confirms the booking once it is paid, or when a voucher covers the full amount. The shop can still confirm, record payment, and approve. A receipt for a commissioner-recorded payment prints that commissioner’s name as Received by. `POST /api/commissioner/rentals/[id]/extend` previews or extends the booking. `GET /api/commissioner/rentals/[id]/extensions` lists extensions. `POST /api/commissioner/rentals/[id]/extensions/[uuid]/paid` records an extension payment. `GET /api/commissioner/commissions` returns that commissioner's own `{ unclaimedAmount, collectedAmount, waitingAmount, unclaimed, collected, waiting }`. Unclaimed and collected items use the commission expense `uuid` and rental `uuid`/`code`. Waiting items are bookings that are not approved yet. A commissioner cannot see another commissioner's commissions or mark one collected. `POST .../cancel` releases the dates while the booking is still `pending` or `awaiting_payment`. Optional `reason` is saved on the status history. Commissioners and customers cannot delete bookings; only `DELETE /api/admin/rentals/[id]` deletes one. The commission amount is kept on the rental, and the commission expense is written as unclaimed once the booking is approved. Unpaid extensions are not counted; when an admin marks an extension paid, the unclaimed amount grows. If part was already collected, only the balance is recorded. Admins see it on `/admin/commissioners` as unclaimed until they mark it collected.

Approve is allowed after payment is `paid`, or when a voucher brings the rental total to ₱0. The customer receives an in-app notification. Sales KPIs sum paid payment amounts in `Asia/Manila`. Inventory value is `quantity × replacement_value` for non-archived products.

**Voucher body:** name, code? (generated when blank), discountType (`percent` \| `fixed`), discountValue, maxRedemptions?, minSubtotal, startsOn?, endsOn?, status (`draft` \| `active` \| `disabled`), firstTimeOnly (boolean, default false). Percent values cannot exceed 100. When `firstTimeOnly` is true, `POST /api/rentals/[id]/voucher` rejects customers whose account email already has a prior booking (any rental past draft except cancelled/rejected). Customers never list vouchers; they submit a code only.

### Rental feedback

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/rentals/[id]/feedback` | Admin. `{ status: not_sent \| sent \| expired \| submitted, canSend, ready, uuid, email, sentAt, expiresAt, submittedAt, averageRating, answers, comment, questions, rewardEligible, feedbackUrl }`. `feedbackUrl` is set for an open link when the raw token was saved (`20261130130000_feedback_admin_token.sql`), so admins can copy it again. `ready` is false until `20261028000000_rental_feedback.sql` is applied |
| POST | `/api/admin/rentals/[id]/feedback` | Admin only. Body `{ email?, earnsReward? }` (`earnsReward` defaults to true; false means this feedback never earns the thank-you voucher; needs `20261028030000_feedback_reward_eligible.sql`). Only for `returned` or `completed` bookings and only until the customer has answered. Expires any open link, creates a new one (valid 30 days), emails it when an email is known, and returns `{ uuid, expiresAt, sent, feedbackUrl, earnsReward }`. 20 / minute / admin |
| GET | `/api/commissioner/rentals/[id]/feedback` | Commissioner. Same payload as the admin rental feedback GET, for an own booking only. Rejects another commissioner’s booking. |
| POST | `/api/commissioner/rentals/[id]/feedback` | Commissioner. Same body and send rules as the admin rental feedback POST, for an own `returned` or `completed` booking. 20 / minute / commissioner. |
| GET | `/api/admin/feedback` | Admin. Query `search?`, `device?`, `status` (`submitted` default, `sent`, `expired`, `all`), `rating?` (1–5, rounded customer average), `page`, `pageSize` (≤ 50). Returns `{ ready, summary: { responses, averageRating, waiting, expired, responseRate, stars, devices: [{ name, responses, averageRating }] }, devices, items: [{ uuid, rentalUuid, rentalCode, customerName, products, status, sentAt, submittedAt, averageRating, comment, answers, hideFromLanding }], page, pageSize, total }`. One row per booking (the answered link, otherwise the newest) |
| PATCH | `/api/admin/feedback/[uuid]/landing` | Admin. Body `{ hideFromLanding }`. Toggles whether a submitted answer appears on the homepage showcase (default shown). Needs `20261204120000_feedback_landing_visibility.sql` |
| GET | `/api/feedback/showcase` | Public. `{ items: [{ uuid, customerUuid, displayName, returningClient, verifiedClient, verifiedTier, averageRating, comment, products, submittedAt }] }` for submitted answers with `hide_from_landing = false`. Names are masked (middle letters asterisks). `customerUuid` is the customer's public profile uuid, sent so the avatar is the same one shown on their account; `returningClient`, `verifiedClient`, and `verifiedTier` are the customer badges (see `GET /api/profiles/:uuid/badges`). No emails, tokens, or internal ids |
| GET | `/api/admin/feedback/reward` | Admin. `{ enabled, voucherUuid, ready, voucher: { uuid, code, name, label, status, endsOn, maxRedemptions, redeemedCount } \| null, given, left, open, unavailableReason }` (settings key `feedback_reward`; off by default) |
| PUT | `/api/admin/feedback/reward` | Admin. Body `{ enabled, voucherUuid }` (strict; a voucher is required to turn it on). Needs `20261028020000_feedback_reward_voucher.sql`. 20 / minute / admin |
| GET | `/api/feedback/[uuid]?token=` | Public, token-checked. `{ rentalCode, customerFirstName, products, startsOn, endsOn, questions, submitted, expired }`. 40 / minute / IP |
| POST | `/api/feedback/[uuid]` | Public, token-checked. Body `{ token, answers: [{ key, rating 1–5 }], comment? }` (strict). Every question must be rated exactly once; one submission per booking. 10 / minute / IP |

Questions are built from the rented equipment when the link is sent (Starlink: setup, connection; drones: flight, batteries, camera; cameras: quality, battery, ease of use; audio: sound, battery, Bluetooth; lighting: brightness, power, setup; other gear: works, ease of use, accessories), up to three devices, plus three questions about handover and return, service, and value. The questions are saved with the link so later catalog changes never change what was asked. Customers answer on `/feedback/[uuid]?token=` without an account. That page's link preview is `/og-feedback.png` (the JRY Rentals logo and the rating screen). The feedback email includes the same image, and the admin send screens show that preview plus a small copy of the feedback form. `GET /api/admin/rentals` and `GET /api/commissioner/rentals` add `feedback: { status, averageRating } | null` for returned or done bookings, so the Rentals list can show the rating or a Feedback link button. All responses are listed on `/admin/feedback`. Thank-you voucher: the admin picks one voucher on `/admin/vouchers` (Feedback thank-you voucher card) as a template (active or draft; draft keeps its own code from working at checkout). When the customer rates every question and writes a comment of at least 10 characters, the link earns rewards, and the template is not disabled, inside its dates, and still has codes left, the server creates a unique single-use voucher for that customer (`max_redemptions = 1`, `first_time_only = false`, `owner_profile_id` = the renter, same discount and minimum subtotal, end date kept when still valid, named `Feedback · <booking> (from <template>)`) and saves it with the template on the feedback row. The template Max uses is how many unique codes can be given; a database trigger enforces it even for simultaneous submissions, and if codes run out at that moment the feedback is saved without a voucher. The public GET returns `rewardOffer: { label, minCommentLength } | null` before answering (null when no codes are left) and `reward: { code, label, minSubtotal, endsOn } | null` after; `POST /api/feedback/[uuid]` returns `{ submitted, averageRating, reward }`. On the thank-you screen, sending feedback throws a burst of confetti (skipped for visitors who prefer reduced motion). When a voucher was earned, its code sits under a gold scratch-off strip: the customer rubs it away with a finger or the mouse (or uses **Reveal without scratching**), which throws confetti again and shows the code, a Copy button, and a reminder to take a screenshot. The browser remembers only that the strip was scratched for that link (`localStorage` key `jry-feedback-scratched:<uuid>`), never the code. The code is also kept on the customer's account: `GET /api/auth/vouchers` lists it under Your vouchers on `/profile`. The code is also emailed when the link has an email. Admins see the code on the booking feedback card and on `/admin/feedback`. Admins see the average, each rating, and the comment on the rental page.

### FAQs

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/faqs` | Public. Active FAQs in shop order: `[{ uuid, question, answer, sortOrder, isActive, updatedAt }]`. Returns the built-in starter FAQs (uuids `starter-N`) until `20261026010000_faqs.sql` is applied. 60 / minute / IP |
| GET | `/api/admin/faqs` | Admin. `{ items, ready }`; `ready` is false until the migration is applied |
| POST | `/api/admin/faqs` | Admin. Body `{ question, answer, sortOrder, isActive }` (strict) |
| PATCH | `/api/admin/faqs/[uuid]` | Admin. Same body |
| DELETE | `/api/admin/faqs/[uuid]` | Admin. Audit log keeps the deleted question and answer |
| GET | `/api/social-links` | Public. `{ links }` — active Social Media buttons only (no ads, no page code). Used by device QR unlock for icon-only links. 60 / minute / IP |
| GET | `/api/social-links/[code]` | Public. `{ title, subtitle, pageUrl, buttonColor, links, ads, promoPath, giveaway? }` for `/links/[code]`. `code` is the unique page token (settings `social_page`). `promoPath` is `/promo/{code}` when the Social Media QR is assigned to an active Promotion QR; otherwise `null`. Optional `giveaway` summary (`live`, `requiredLinkUuids`, `winnersRemainingHint`) when Social QR giveaway is configured. 404 if wrong. Active buttons and ads only. 60 / minute / IP |
| POST | `/api/social-giveaway/draw` | Public. Body `{ pageCode, visitorId, openedLinkUuids, followed: true }`. One random roll per visitor/day when admin enabled winners for the Manila date (win % + max winners ceiling — zero winners possible). Signed-in accounts that already claimed are blocked. Returns `{ outcome: miss\|win\|blocked, message, claimToken?, expiresAt?, prizeLabel? }`. Rate-limited. On `/links/[code]` a win is hidden under a gold scratch-off strip: the visitor rubs it away (or uses **Reveal without scratching**) to see the prize, which throws confetti and then shows the claim buttons. Once claimed, the same card shows the voucher code, a Copy button, and a reminder to take a screenshot. The tab remembers only the claim token of the prize already scratched (`sessionStorage` key `jry-giveaway-scratched`), so signing in to claim does not ask for a second scratch. |
| POST | `/api/social-giveaway/claim` | Auth. Body `{ claimToken }`. Mints a unique 1-use voucher owned by the signed-in profile (`owner_profile_id`). One claimed prize per account. Expired pending wins return to the pool. Rate-limited. |
| GET | `/api/admin/social-giveaway` | Admin. Settings, today’s attempt/win counts, win list with claimed winner (`uuid`, name, email, phone) when claimed. `ready` false until migration applied. |
| PUT | `/api/admin/social-giveaway` | Admin. Body `{ enabledOn, winChancePercent, maxWinnersPerDay, claimTtlHours, requiredSocialLinkUuids, voucherPoolUuids }`. Audited. |
| GET | `/api/admin/social-links` | Admin. `{ items, ads, ready, adsReady, pageUrl, code, buttonColor, promoQrUuid, promoQrChoices }`; creates a unique `code` on first load. `ready` / `adsReady` false until migrations are applied. `pageUrl` is the QR target |
| POST | `/api/admin/social-links/rotate` | Admin. Issues a new unique page `code` (old QR/URL stop working). Keeps button color and the assigned Promotion QR. Audited. 10 / minute |
| PATCH | `/api/admin/social-links/appearance` | Admin. Body `{ buttonColor }` as `#RRGGBB`. Sets the **default** public button color. Keeps the assigned Promotion QR. Audited |
| PATCH | `/api/admin/social-links/promo` | Admin. Body `{ promoQrUuid }` (`uuid` or `null`). Assigns one active Promotion QR to the Social Media QR, or `null` to open the Social Media page again. Audited. 40 / minute |
| POST | `/api/admin/social-links` | Admin. Body `{ label, url, sortOrder, isActive, buttonColor?, icon? }` (strict). Optional `buttonColor` `#RRGGBB` or null (use page default). Optional `icon` from the curated Lucide list (`facebook`, `instagram`, …) or null. `url` must be `http://` or `https://` and unique across buttons |
| PATCH | `/api/admin/social-links/[uuid]` | Admin. Same body |
| DELETE | `/api/admin/social-links/[uuid]` | Admin. Audit log keeps the deleted label and url |
| POST | `/api/admin/social-ads` | Admin. Body `{ title, subtitle?, linkUrl?, voucherUuid?, sortOrder, isActive }`. Active ads need an image and/or voucher. Image uploaded after create when needed |
| PATCH | `/api/admin/social-ads/[uuid]` | Admin. Same body |
| DELETE | `/api/admin/social-ads/[uuid]` | Admin. Removes the ad and its storage image |
| POST | `/api/admin/social-ads/[uuid]/image` | Admin. Multipart `file` promo image (compressed). Public `social-ad-images` bucket |
| DELETE | `/api/admin/social-ads/[uuid]/image` | Admin. Removes image; active ads must keep a voucher if image is the only content |
| GET | `/api/promo/[code]` | Public. Promotion page for a promotion QR: `{ code, badge, headline, message, highlights, imageUrl, buttonLabel, buttonUrl, voucher, scratchVoucher, giveaway, wifi, theme, accentColor, textAlign, buttonShape, commissionerUuid, socialLinks, socialButtonColor }`. `wifi` is `{ ssid, password, security }` for the Join Wi-Fi button (`security` is `wpa`, `wep`, or `open`; `password` is null for `open`), or null when the promotion has no Wi-Fi. The Wi-Fi password is public on purpose: every visitor of an active promotion gets it. `commissionerUuid` is set when the promotion names a commissioner (needs `20261213100000_promo_qr_commissioner.sql`); the public page remembers it like a referral link. Unknown code → 404. Disabled code → 410 "This promotion has ended." The admin-only `name`, the row `uuid`, and voucher `id` are never returned; a linked voucher shows only while its status is `active`. `scratchVoucher` true means giveaway mode: the page opens a popup and the visitor scratches a card to see the voucher code (remembered for the browser tab). `giveaway` is `{ requiredLinks }` when the promotion runs a random voucher giveaway that can still hand out a voucher, otherwise null; with a giveaway `voucher` is always null and no giveaway voucher or chance is in this response. 60 / minute / IP |
| GET | `/api/promo/[code]/giveaway?visitorId=` | Public. Whether this visitor already has a giveaway voucher: `{ status, voucher }` with `status` `none`, `drawn`, or `unavailable` (the voucher was disabled since; adds `message`). Never draws. `visitorId` is a random uuid kept in the visitor's browser. Unknown code or no giveaway → 404; disabled code → 410. 60 / minute / IP |
| POST | `/api/promo/[code]/giveaway` | Public. Body `{ visitorId, openedLinkUuids[] }` (strict). Gives the visitor one voucher picked at random by the admin's chances and records it; a visitor who already has one gets the same voucher back. `openedLinkUuids` must include every required Social Media button that is still shown, else 400. Returns `{ status: 'drawn', voucher: { uuid, code, name, discountType, discountValue, label } }`, or `{ status: 'unavailable', voucher: null, message }` when no voucher in the giveaway can be handed out. Voucher `id` is never returned. 12 / minute / IP |
| POST | `/api/promo/[code]/visit` | Public. Body `{ visitorId }` (strict; the same random browser uuid the giveaway uses). Sent by the promotion page when it opens in a browser, so the shop can count visits. One visit per visitor per promotion per day (Asia/Manila); repeats, disabled promotions, and a database without the tracking SQL are ignored quietly. Always answers `{ ok: true }` for a known code (nothing about earlier visits is returned); unknown code → 404. The page sends it for every visitor, a signed-in admin included, so the shop's own test scan is counted. 60 / minute / IP |
| GET | `/api/admin/promo-qrs` | Admin. `{ items, vouchers, ready, scratchReady, giveawayReady, statsReady, wifiReady, voucherLogoReady, commissionerReady, limit }`, newest first. `wifiReady` is false until `20261208140000_promo_qr_wifi.sql` is applied; `voucherLogoReady` is false until `20261208160000_promo_qr_voucher_logo.sql` is applied; `commissionerReady` is false until `20261213100000_promo_qr_commissioner.sql` is applied; each item has `voucherLogoUrl`; each item has `wifi: { ssid, password, security }` or null; each item has `commissioner: { uuid, firstName, lastName, referralCode }` or null. Each item has `stats: { visits, visitors, vouchersGiven }` (visits count a person once per day, `visitors` is different people, `vouchersGiven` is every voucher the random giveaway handed out), and each giveaway voucher has `given`. `stats` and `given` are null while `statsReady` is false, that is until `20261208120000_promo_qr_stats.sql` is applied, and in the answers of the create, update, status, and image routes. `vouchers` is the list the form may choose from: active vouchers as `{ uuid, code, name, discountType, discountValue, label }`, without feedback vouchers (the voucher set as the feedback thank-you and every `Feedback · …` code) and without personal codes that belong to one customer. Each item adds `uuid`, `name`, `pageUrl` (the QR target `/promo/[code]`), `showSocialLinks`, `isActive`, `disabledAt`, `createdAt`, `updatedAt`. `ready` false until `20261207100000_promo_qr_codes.sql` is applied; `scratchReady` false until `20261208100000_promo_qr_scratch_voucher.sql` (or the giveaway SQL) is applied; `giveawayReady` false until `20261208110000_promo_qr_giveaway.sql` is applied. An item with a random giveaway has `giveaway: { vouchers: [{ voucherUuid, chancePercent, code, name, label, available }], requiredLinkUuids }` and `voucher: null`; `available` is false for a voucher that is disabled, expired, used up, or gone |
| POST | `/api/admin/promo-qrs` | Admin. Body `{ name, badge?, voucherLabel?, headline, message?, highlights[], buttonLabel?, buttonUrl?, voucherUuid?, commissionerUuid?, scratchVoucher?, giveawayVouchers?, giveawayRequiredLinkUuids?, theme, accentColor, textAlign, buttonShape, showSocialLinks, wifiSsid?, wifiPassword?, wifiSecurity? }` (strict). `voucherLabel` is ticket stub text when there is no voucher logo (needs voucher logo SQL). Optional `commissionerUuid` credits that commissioner when a booking uses a voucher from this QR (needs commissioner SQL; sending one before `20261213100000_promo_qr_commissioner.sql` → 409). `wifiSsid` (up to 32 bytes) turns on the Join Wi-Fi button; `wifiSecurity` is `wpa` (default), `wep`, or `open`; `wifiPassword` is needed unless the kind is `open` (8 to 63 characters for `wpa`, 5 to 26 for `wep`), is dropped for `open`, and cannot be sent without `wifiSsid`. Sending Wi-Fi before `20261208140000_promo_qr_wifi.sql` is applied → 409 naming that file. The audit entry keeps the Wi-Fi name and kind and whether the password changed, never the password. Creates a new QR with its own permanent `code`. `theme` is `clean`, `bold`, `night`, `poster`, `aesthetic`, `modern`, `pixel`, `coffee`, `y2k`, `art`, `christmas`, `indie`, `valentine`, `easter`, `halloween`, or `summer` (`valentine`–`summer` before `20261213120000_promo_qr_seasonal_styles.sql` is applied → 409 naming that file; earlier extended styles need that file or `20261208150000_promo_qr_styles.sql`); `accentColor` is `#RRGGBB`; `textAlign` is `center` or `left`; `buttonShape` is `pill`, `rounded`, or `square`. `buttonUrl` is `https://…` or a site path like `/products`, and needs `buttonLabel` (and the reverse). `scratchVoucher` (giveaway: scratch to reveal the code) needs `voucherUuid`. `giveawayVouchers` is `[{ voucherUuid, chancePercent }]` for a random giveaway: up to 20 existing vouchers, each once, chances above 0 with two decimals that add up to exactly 100, and no `voucherUuid` alongside. `giveawayRequiredLinkUuids` (needs a giveaway) lists Social Media buttons the visitor must open first. A feedback voucher or a personal code in `voucherUuid` or `giveawayVouchers` → 422 ("Feedback vouchers are for feedback only. Choose another voucher."). Up to 6 highlights, 100 QR codes in total. Audited. 40 / minute |
| PATCH | `/api/admin/promo-qrs/[uuid]` | Admin. Same body. Changes the page content and style only; the `code` and link never change. Audited |
| PATCH | `/api/admin/promo-qrs/[uuid]/status` | Admin. Body `{ isActive }`. Disables or turns a promotion QR back on. There is no delete. Audited (`promo_qr.disable` / `promo_qr.enable`) |
| POST | `/api/admin/promo-qrs/[uuid]/image` | Admin. Multipart `file` promotion image (compressed). Stored in the public `social-ad-images` bucket under `promo-qr/` |
| DELETE | `/api/admin/promo-qrs/[uuid]/image` | Admin. Removes the promotion image |
| POST | `/api/admin/promo-qrs/[uuid]/voucher-logo` | Admin. Multipart `file` voucher logo (compressed). Separate from the page image; shown on the voucher ticket teaser. Needs `20261208160000_promo_qr_voucher_logo.sql` or 409 |
| DELETE | `/api/admin/promo-qrs/[uuid]/voucher-logo` | Admin. Removes the voucher logo |

### Registered devices

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/devices/[code]` | Public. Locked preview only (`locked: true`, label, product name). Bag pin / Wi‑Fi / bag contents stay hidden. Uses service role; 404 if code unknown. Never returns database ids. 60 / minute / IP |
| POST | `/api/devices/[code]/unlock` | Public. Body `{ rentalCode }`. Unlocks bag pin, Wi‑Fi, bag contents, and booking only when that rental is actively assigned to this device and still ongoing. 403 if not assigned / wrong code / not active. 10 / minute / IP |
| POST | `/api/devices/lookup` | Public. Body `{ rentalCode }` (same schema as unlock). Resolves an active/ongoing booking and returns `{ devices }` with bag pin, Wi‑Fi, bag contents, and booking for every registered device still assigned to that rental. 403 with a generic message when the booking is missing, finished, or has no active assignment (no enumeration). 10 / minute / IP. Used by `/devices/lookup` (Settings main device QR) |
| GET | `/api/devices/lookup/promos` | Public. `{ ads, theme, accentColor }` active Device lookup promotions plus the page style (same theme list as promotion QR codes; default `night` / `#34d399`). 60 / minute / IP. Empty ads until `20261201120000_device_lookup_ads.sql` is pasted |
| GET | `/api/admin/advertise` | Admin. `{ items, ready, manyReady, linkReady, imagesReady }`. `ready` false until `20261227160000_landing_popup_ads.sql`. `manyReady` false until `20261227170000_landing_popup_ads_many.sql` if the first file was applied as a one-ad table. `linkReady` false until `20261227180000_landing_popup_ads_link.sql`. `imagesReady` false until `20261227190000_landing_popup_ads_images.sql` |
| POST | `/api/admin/advertise` | Admin. Body `{ title, body, linkUrl, sortOrder, isActive }`. `linkUrl` is optional `http`/`https`. Active ads need a title, text, or image. Up to 20 ads. Audited. 40 / minute |
| PATCH | `/api/admin/advertise/[uuid]` | Admin. Same body. Audited |
| DELETE | `/api/admin/advertise/[uuid]` | Admin. Removes the ad and its images. Audited |
| POST | `/api/admin/advertise/[uuid]/image` | Admin. Multipart `file` advertise image or images (compressed). Up to 8 images per ad after `20261227190000_landing_popup_ads_images.sql`. Public `landing-ad-images` bucket |
| DELETE | `/api/admin/advertise/[uuid]/image` | Admin. Removes every image on that advertise |
| DELETE | `/api/admin/advertise/[uuid]/images/[imageUuid]` | Admin. Removes one advertise image. 409 until `20261227190000_landing_popup_ads_images.sql` |
| GET | `/api/admin/device-lookup-ads` | Admin. `{ items, ready, theme, accentColor }`. Manage from Settings → Main device QR |
| PATCH | `/api/admin/device-lookup-ads/appearance` | Admin. Body `{ theme, accentColor }` (`#RRGGBB`). Saves Settings key `device_lookup_page` for `/devices/lookup`. Audited. 40 / minute |
| POST | `/api/admin/device-lookup-ads` | Admin. Body `{ title, subtitle?, linkUrl?, sortOrder, isActive }`. Active ads need a title and/or image |
| PATCH | `/api/admin/device-lookup-ads/[uuid]` | Admin. Same body |
| DELETE | `/api/admin/device-lookup-ads/[uuid]` | Admin. Removes the ad and its storage image |
| POST | `/api/admin/device-lookup-ads/[uuid]/image` | Admin. Multipart `file` promo image (compressed). Public `device-lookup-ad-images` bucket |
| DELETE | `/api/admin/device-lookup-ads/[uuid]/image` | Admin. Removes image; active ads must keep a title if image is the only content |
| GET | `/api/admin/devices` | Admin. `{ items, page, pageSize, total, ready, mostRented }`. `ready` false until migration applied. Includes usage count, active assignment, hosted commissioner name when the unit is assigned to a commissioner, and top units by lifetime assignment count (`mostRented`). `status=rented` includes units with a holding assignment, even when the stored asset status is still available or reserved |
| POST | `/api/admin/devices` | Admin. Body `{ productUuid, label?, assetCode, serialNumber?, condition, status, bagPin?, wifiName?, wifiPassword?, bagContents, notes? }`. Creates asset + permanent `public_code` |
| PATCH | `/api/admin/devices/[uuid]` | Admin. Same body |
| POST | `/api/admin/devices/[uuid]/rotate` | Admin. Issues a new `public_code` (old QR stops working). Audited |
| POST | `/api/admin/devices/[uuid]/assign` | Admin. Body `{ rentalCode }`. Product must be on the rental. Past/finished bookings still accept assigns for usage counting, but those rows are released immediately so the unit stays free for upcoming bookings. Active holds only last through the rental window. A device an admin took off the same booking earlier is put back on its existing row |
| POST | `/api/admin/devices/[uuid]/release` | Admin. Ends the active assignment. The assignment is also marked removed (`removed_at`), so the booking no longer lists the device |
| GET | `/api/admin/devices/[uuid]/history` | Admin. Who used a device: `{ items, page, pageSize, total }`, newest first, with `page` and `pageSize` (default 10, max 50) in the query. Devices an admin took off a booking are left out, here and in the usage counts. Each item is one time the device was on a booking: `{ uuid, rentalUuid, rentalCode, rentalStatus, customerName, startsOn, endsOn, assignedAt, releasedAt }`; `uuid` is the assignment uuid and `releasedAt` is null while the booking still holds the device. Unknown device → 404 |
| POST | `/api/admin/rentals/[id]/devices/remove` | Admin. Body `{ deviceUuid }` (strict). Takes a released device off that booking's record (wrong unit, or never really used there). The row is kept and marked `removed_at`; the booking stops listing it and it no longer counts as a use. Device not on the record → 404; before `20261208130000_device_assignment_removed.sql` is applied → 409. Audited (`device.record_remove`). 40 / minute |
| GET | `/api/admin/rentals/[id]/devices` | Admin. `{ items, history, ready, removeReady }` for that rental (`id` = uuid or code). `items` are the devices the booking holds now. `history` is the record of devices that were on the booking and are released (free for other bookings): `{ uuid, deviceUuid, label, assetCode, productName, assignedAt, releasedAt }`, newest first, where `uuid` is the assignment uuid. `history` never carries the bag pin or Wi‑Fi details, and leaves out devices an admin took off the booking. `removeReady` is false until `20261208130000_device_assignment_removed.sql` is applied (removed devices then still show). Loading it first releases assignments whose booking is finished or past its return time |

Admins manage devices on `/admin/registered-devices` (per-unit QR print/copy) and on the rental detail “Assigned devices” block. Admin **Settings** also shows a **Main device QR** for the shared `/devices/lookup` page (booking-code → assigned unit details). Completing or cancelling a rental releases assignments automatically, and so does the return time passing. A released device stays listed on the rental detail under **Device record** (when it was on the booking and when it was released); nothing is deleted. Stock/availability math is unchanged — assignments are ops tracking only.

Admins manage FAQs on `/admin/faqs` (add, edit, hide or show, reorder, delete). Customers read them on `/faq`, which adds FAQPage structured data. The chat also knows the site pages: How it Works and About come from `utils/site-content.ts` (the same copy the pages render), and the Terms & Conditions, Privacy Policy, and Cookie Policy are read from the same versioned files as `/api/*/current`, split into numbered sections, and only the few sections that match the question are sent to the AI (with a short summary of each policy when one is named). Policy, How it Works, and About questions get a `view` button to that page. If a Groq model returns 429 or is retired, the chat tries `qwen/qwen3.8-27b`, then `openai/gpt-oss-120b`, each with its own free-tier limit (8,000 tokens per minute and 1,000 requests per day each), before answering from built-in knowledge. The chat support loads active FAQs with its other live knowledge (60 s cache), answers matching questions from them, does not run a price quote when the question clearly matches an FAQ and names no kit or dates, and suggests FAQ questions the visitor has not asked yet.

**Rate limit:** 40 FAQ writes / minute / admin

### Site maintenance

Public `GET /api/maintenance` returns `{ enabled, title, message, images, products }` with public image URLs, product slugs, and `uuid` values — never storage paths or database ids. `GET /api/maintenance?scope=status` returns only `{ enabled }`, which the app reuses briefly between page changes. `products` is the three storefront kits (Starlink Mini, DJI Air 3, DJI Osmo 360). `POST /api/maintenance/chat` accepts `{ messages: [{ role, content }] }` and returns `{ reply, actions }`. The server extracts **session conversation memory** from those messages (kit, dates, contact, booking ID, waiver link already shared) so short follow-ups continue the same thread; chats are not stored across visitors or used to train a model. The browser keeps the open thread in `sessionStorage` for the tab session only. **Understanding loose wording:** the built-in reader handles dates such as “next week Monday to Wednesday”, “next Friday”, “a week from Friday”, “Friday to Monday”, “from the 15th to the 18th”, “Dec 30-1” (the 1st means the next month), and Tagalog or Bisaya words (bukas, ugma, karon, hangtod, sunod semana, Lunes to Domingo). Weeks run Monday to Sunday, and “next” always means the week after this one. When `GROQ_API_KEY` is set and the latest message has rental or date wording, the server also asks the AI for a JSON reading of the turn (`intent` book, quote, or other; kit; pickup and return dates; quantity; the visitor's name), so “the internet one” or “pwede mag rent ug starlink ugma hangtod Sabado” lands in the same quote and booking steps. The AI never creates a booking: `parseChatUnderstanding` keeps a kit only if it is in the catalog, dates only if they are valid and not in the past, and a name only if every part was typed by the visitor; exact calendar dates and kits matched by name still come from the built-in reader; email and phone are never taken from the AI. Short replies the guided steps already read (confirm, change, a bare email, phone, or name) skip the AI call. An available quote for one kit shows a **Book here in chat** reply button (`{ kind: "reply", to: "Book this for me" }`) that starts the guided book with the quoted kit and dates. Guests and signed-in visitors can complete a **guided book** in chat (“I want to book” / “book this”): chat requires a real **email**, asks for name and phone (reuses the signed-in profile name or the name already on that email when present; the shop can still edit contact later), asks which **bookable** kit to rent (never Available soon), then pickup/return dates. The first reply with kit and dates always shows availability and the price before asking for the email. An unlabelled name (“Juan Dela Cruz”) is read only when it answers the name question or comes with an email or phone, and date wording is never read as a name. A shop question or availability check during that review is answered on its own, and the review stays open for a later confirm. A booking is saved only when the visitor confirms right after the review (“Please review your booking details”) was shown; a message that carries every detail plus “ok” or “yes” gets the review first. On confirm, the server creates a draft via `createChatGuestRental` (service-role, same stock hold as customer create, rate-limited per IP and email), mints a guest waiver invite via `sendChatWaiverInvite` (`created_by` null), emails a one-time login password for new accounts or a magic link for existing emails (password never appears in the chat reply), replies with the waiver URL and booking `code`, and tells them to message the JRY Facebook page with that code. When a **shop admin** is signed in and says “book for a customer” / walk-in with kit+dates (optional name/phone/email), chat creates a draft via `createAdminRental`, mints a guest waiver invite via `sendAdminWaiverInvite`, replies with the booking `code` and full waiver URL (emails it when a real address exists; never exposes placeholder guest emails), and may offer an Open booking action to `/admin/rentals/{uuid}`. Non-admins cannot trigger that admin path. `actions` is a list of `{ kind: "book" | "view", label, to }` buttons with site paths only: `book` opens `/rentals/new?...` or handoff steps; `view` opens products, login, waiver, verify, pay, or admin rental detail. Actions are empty while maintenance is on. The chat learns the live catalog (prices, deposits, specs, included items, rules, coming soon, and units in the shop), active payment method names, and shop policies; it never reads customers, bookings, payments, sales, or secrets. It mentions unit counts only when asked how many or when more than one unit is requested. `/rentals/new` accepts an optional `quantity` query (1–99) and shows a units control when it is above 1. The last message must be from the visitor. If they name a kit — including JBL and other catalog names — and a date, tomorrow, the next day, or a number of days, or say they want to book that kit, the server checks live availability and PHP totals through the same rental quote path as booking. If they name equipment and ask whether it is free, without a date, the server reads the next 30 days from the availability calendar and lists the booked days. The assistant is also taught the public booking steps, including messaging Facebook or Instagram with the booking code after the request is sent. Public storefront pages render a bottom-right chat-support widget; the maintenance page keeps an in-page chat. When `GROQ_API_KEY` is set, the server uses Groq's free `openai/gpt-oss-20b` model (open-weight, not a paid OpenAI API); otherwise it answers from JRY business knowledge. A signed-in customer can ask chat to change a draft booking’s dates or pickup time, or to cancel an unpaid `draft`, `pending`, or `awaiting_payment` booking. Chat previews the change and saves it only after “Yes, update the booking” or “Yes, cancel the booking”, through the same customer reschedule and cancel services. A guest must sign in first. A submitted booking and a paid booking are not changed or cancelled in chat. When the visitor asks for a gear suggestion, chat may use Groq `browser_search` on `openai/gpt-oss-20b` for general activity advice. Emails, phone numbers, links, and booking codes are removed before that search. Shop prices and availability still come from the catalog. If search is unavailable, chat falls back to the catalog recommendation. Paid OpenAI models are not used. When `enabled` is true, visitors are sent to `/maintenance` and other public storefront APIs return 503. Admin, auth, health, cron, Terms, Privacy, Cookie Policy, maintenance chat, payment webhook, and public waiver-invite routes stay available.

**Rate limit:** 20 setting writes / minute / admin; 40 image writes / minute / admin; 20 chat messages / minute / IP and 150 / hour / IP. Visitor chat messages are at most 1,000 characters.

### Expenses

Admin session required. Categories are the fixed list in `EXPENSE_CATEGORIES`. Responses use `uuid` only. Rows are voided, not deleted.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/expenses` | Search, category, status, pagination |
| POST | `/api/admin/expenses` | Create one-time expense |
| GET | `/api/admin/expenses/[id]` | By uuid |
| PATCH | `/api/admin/expenses/[id]` | Update pending or paid |
| POST | `/api/admin/expenses/[id]/void` | Soft-void, audited |
| GET | `/api/admin/recurring-expenses` | Templates |
| POST | `/api/admin/recurring-expenses` | Create template. The first bill is always the start date. That bill is recorded when the start date is today or earlier. |
| POST | `/api/admin/recurring-expenses/post-due` | Admin. Posts every active template whose next date is today or earlier, the same catch-up the daily cron runs (idempotent; a date already posted is skipped). Returns `{ job, asOf, considered, posted, skipped, failed }`. 6 / minute / admin. The Expenses page shows a Post due bills button when a template is overdue. |
| GET | `/api/admin/recurring-expenses/[id]` | Includes recent occurrences |
| PATCH | `/api/admin/recurring-expenses/[id]` | Update unless ended |
| POST | `/api/admin/recurring-expenses/[id]/pause` | `active` → `paused` |
| POST | `/api/admin/recurring-expenses/[id]/resume` | `paused` → `active` |
| POST | `/api/admin/recurring-expenses/[id]/end` | Ends the template |
| GET | `/api/admin/recurring-expenses/[id]/occurrences` | Posted dates |
| POST | `/api/admin/recurring-expenses/[id]/occurrences` | Post next due date |

`POST .../occurrences` creates a pending expense for `next_occurrence_on`, stores an occurrence (`unique(recurring_expense_id, occurs_on)`), and advances the next date. Repeating that date is idempotent. Creating a template records the start date when that day has arrived, without posting a later next bill early. The nightly cron job uses the same poster, records a skipped start date, and can catch up missed days.

**Rate limit:** 40 mutations / minute / admin

### Cron

No user session. Present `Authorization: Bearer $CRON_SECRET` or `x-cron-secret`. Vercel Cron sends the Bearer header. Jobs use the service-role client, are idempotent, and return counts only.

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST | `/api/cron/daily` | Pings Supabase when 3 days have passed, expires unconfirmed requests, then runs reminders and overdue, and emails a SQL backup to `jryrentals@gmail.com` when 7 days have passed (recurring expenses run from Cloudflare, below) |
| GET/POST | `/api/cron/database-backup` | Builds a public-schema SQL dump and emails it to `jryrentals@gmail.com` when the last backup is 7 days old or has never been sent. The response has counts only, never the dump |
| GET/POST | `/api/cron/keep-alive` | Service-role ping so a paused-idle Supabase project stays awake |
| GET/POST | `/api/cron/expire-pending` | `draft` or `pending` older than 24 hours become `cancelled` and `archived_at` is set. Customers can no longer read those bookings |
| GET/POST | `/api/cron/recurring-expenses` | Post due recurring expenses. Called every day at `0 16 * * *` UTC by the Cloudflare Worker in `cloudflare/recurring-expenses` (POST with the cron secret as a Bearer token) |
| GET/POST | `/api/cron/reminders` | Pickup reminder for tomorrow, return reminder for tomorrow, and a separate return-today reminder, in Asia/Manila. Each reminder writes an in-app notification and emails the customer. Return notices say a late fee applies after the return time |
| GET/POST | `/api/cron/overdue` | `active` → `overdue` when `ends_on` is before today. Writes a late-return notification and emails the customer that a late fee applies |

`vercel.json` schedules `/api/cron/daily` at `0 16 * * *` (midnight Asia/Manila) and `/api/cron/expire-pending` at `0 4 * * *` (noon Asia/Manila). Hobby only allows daily cron expressions. The daily job pings Supabase at most once every 3 days and stores `settings.supabase_keep_alive`. It also emails a SQL backup to `jryrentals@gmail.com` at most once every 7 days and stores `settings.database_backup`. The single-job paths stay available for manual runs. Reminder emails reuse `(template, payload_hash)`. Occurrences reuse `(recurring_expense_id, occurs_on)`. Overdue only transitions `active` rentals. Draft and pending requests older than 24 hours are also archived when availability, a quote, the customer rental list, or a customer booking page is checked.

### Reports

Admin session required. Dates are inclusive in `Asia/Manila`. Default range is the current month through today. Maximum range is 366 days. Responses use `uuid` / `code` only.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/reports/[type]` | `overview`, `sales`, `expenses`, `commissions`, `profit`, `rentals`, `late-fees`, `inventory`, `utilization`. Finance reports return `charts` (`bucket` day/week/month by range length, `trend`, and breakdowns by expense category, payment method, commissioner, equipment, and booking status). Profit is paid sales minus non-void expenses and commissions on fully paid and confirmed bookings; `margin` is profit ÷ sales. A booking commission comes off actual sales once the booking is fully paid and confirmed, even if the rental is not done yet. `expenses` also returns `paid`, `pending`, and `voidCount` in its summary and top vendors in `charts.expensesByVendor`; the Expenses page uses it for its overview with This month / Last month / Last 3 months / This year. `overview` and `profit` also return `months`: every day in the range grouped by calendar month, with month totals (sales, expenses, commissions, profit, margin). `commissions` lists non-void commission expenses as `unclaimed` or `collected` with commissioner name and rental `code`. CSV export works for every type. `overview` also returns `summary.expensesComparison` and `summary.commissionsComparison` (`startsOn`, `endsOn`, `label`, `previous`, `delta`), which compare `otherExpenses` and `commissions` with the period just before the range: the same number of whole months when the range covers whole months, otherwise the same number of days. `overview` also returns `summary.bookedDays`: the days rented across confirmed bookings starting in the range, counted the same way the booking was billed (pickup date up to the day before the return date), with an hourly booking counted as 1 day, plus `summary.bookedDaysComparison`, which compares that count with the period just before the range. It also returns `summary.bookingsComparison`, `summary.bookedValueComparison`, and `summary.averageBookingComparison`, which compare bookings, booking value, and average booking with that same previous period. Overview charts also return `bookingsTrend` and `unclaimedTrend`: booking counts and unclaimed commission amounts in each day, week, or month bucket of the selected range. Overview `unclaimedCommissions` and `unclaimedTrend` count pending commission expenses for bookings whose start date falls in the range, even when the commission was recorded on an earlier approval day. The commissions report still lists commission rows by the day the commission was recorded. |

**Query:** `startsOn`, `endsOn`, `format` (`json` default, `csv`)  
**Rate limit:** 20 CSV exports / minute / admin

The `expenses` summary also returns `commissionsUnclaimed` (commission expenses still `pending`) and `commissionsCollected` (`paid`) for the range. Commission expenses are dated when the booking is approved, so a range only shows commissions approved inside it; the Expenses page also shows the all-time unclaimed total from `/api/admin/commissions`. Sales, overview, and profit reports count paid rent on the booking’s billed rental days and take a booking commission off those same days once the booking is fully paid and confirmed, even if the rental is not done yet.

Sales sum paid rent on the billed rental days and subtract refunds given back (`refunded` rows with `metadata.kind = refund`) on those same rental days; a refund is a sales row with a negative amount and `refund: true`. A late-fee payment stays on its Manila paid date. Each sales row also has `kind` (`booking`, `extension`, `late_fee`, `balance`, `refund`, `deposit`). The sales summary includes `refunds` and `lateFees`. A finished rental's deposit is no longer inside that paid amount. Expense totals skip `void`. Profit is sales minus those expenses. Rentals are rows whose dates overlap the range, plus canceled or rejected bookings whose cancel date falls in the range. Each rental row includes `cancelledOn`, `cancelReason`, and `retainedAmount`. The rentals summary includes `canceledCount`, `canceledValue`, and `rejectedCount`. `late-fees` lists paid, due, accruing, and voided late fees with rental `code`, amount, and void reason. A voided amount is frozen at `paid_at`, `stopped_at`, or `voided_at`. Overview adds `canceledBookings`, `canceledValue`, `rejectedBookings`, `refunds`, `discounts`, `lateFeesPaid`, and `lateFeesVoided`. If `rental_late_fees` is missing, late-fee rows are empty and the other reports still load. Inventory is a live stock snapshot. Utilization is booked unit-days ÷ rentable capacity unit-days for occupying rentals. CSV exports are audited.

### Discovery

Public, unauthenticated. These are Nitro routes, not `/api` handlers.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/robots.txt` | Allows public catalog; disallows account, auth, admin, and `/api` paths. `Sitemap` names the main domain: `NUXT_PUBLIC_SITE_URL`, with the older addresses `jryrentals.vercel.app` and `www.jryrentals.online` replaced by `https://jryrentals.online` (`canonicalOrigin` in `utils/seo.ts`). |
| GET | `/sitemap.xml` | Home, `/products`, `/about`, `/faq`, `/privacy`, `/terms`, `/cookies`, active category URLs that have at least one public product (`/products?category={slug}`), and every public product slug. Product URLs include `lastmod` when the product has `updated_at`. Every URL uses the main domain, the same way as `/robots.txt`. |

### Commissioner storefront

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/commissioners/storefront/[token]` | Public. Returns the commissioner uuid, referral code, first name, last name, and assigned equipment as catalog products. Daily and weekly prices are that storefront’s listed rates. Empty `items` when no device is assigned or the SQL is not pasted. Does not return the shop commissioner price, email, or phone. |
| GET | `/api/admin/hosted-devices` | Admin. Optional `productUuid`. Lists assigned devices, commissioner, listed price, and floor. |
| POST | `/api/admin/hosted-devices` | Admin. Body: `assetUuid`, `commissionerUuid`. Assigns one device. The product commissioner price must be above 0. |
| DELETE | `/api/admin/hosted-devices/[uuid]` | Admin. Returns the device to the shop when it is not on an open booking. |
| GET | `/api/commissioner/dashboard` | Commissioner. Own booking counts, today’s pickups and returns, awaiting payment, commission amounts and counts, assigned device count, and up to 6 recent bookings. The page counts those numbers up, then they stay fully visible. Does not return shop-wide sales or another commissioner’s numbers. |
| GET | `/api/commissioner/products` | Commissioner. Assigned equipment and equipment requested from another commissioner, for a new booking: uuid, slug, name, sku, daily and hourly prices, sale flags, commission per day, and hosted listed price when that kit is on the storefront. Other shop kits are omitted. |
| GET | `/api/commissioner/products/[uuid]` | Commissioner. Same booking fields plus bookable add-on offers for that kit. Another kit returns 404. |
| GET | `/api/commissioner/customers` | Commissioner. Optional `search`. Returns only clients from that commissioner’s own bookings or linked customers: `uuid`, name, email, and phone. Another commissioner’s clients are omitted. |
| GET | `/api/commissioner/rentals/[id]` | Commissioner. Own booking by `uuid` or `code`. Includes the client name, email, and phone, waiver and ID status, sales, payment status, and `lateFee` (type, status, amount, hours late). The commissioner booking page shows this payload in the same rental layout as the admin rental page, including the Late fee box. Does not return ID photos, ID readings, or another commissioner’s booking. |
| POST | `/api/commissioner/rentals/quote` | Commissioner. Prices dates for a new booking, or for an own booking when `exceptRentalUuid` is sent. An edit quote leaves that booking out of the stock check, keeps saved add-on lines and hourly length, and can return `paymentChange` when the total moves. |
| PATCH | `/api/commissioner/rentals/[id]/continue` | Commissioner. Updates an own open booking: dates, pickup time, quantity, first name, last name, phone, and notes. Leaves this booking out of the stock check. Keeps existing add-on lines, the storefront listed price, and hourly length. Rejects another commissioner’s booking. Does not change `billingUnit` or assign a commissioner. Audited as `rental.continue`. |
| GET | `/api/commissioner/rentals/[id]/feedback` | Commissioner. Feedback status for an own booking. Same fields as `GET /api/admin/rentals/[id]/feedback`. |
| POST | `/api/commissioner/rentals/[id]/feedback` | Commissioner. Sends a customer feedback link for an own returned or done booking. |
| POST | `/api/commissioner/rentals/[id]/waiver-invite` | Commissioner. Same as the admin waiver invite: optional `email`, returns `{ uuid, expiresAt, sent, waiverUrl }` for an own unsigned open booking. Rejects another commissioner’s booking. 20 / minute / commissioner. Audited as `waiver.invite.send`. |
| GET | `/api/commissioner/calendar` | Commissioner. Own bookings overlapping a `YYYY-MM` month in Asia/Manila. Same statuses as the admin calendar. Optional `status`. Returns rental `uuid`/`code`, dates, equipment, and customer name only. Empty `blockedDates`. Does not return another commissioner’s bookings. |
| GET | `/api/commissioner/hosted-devices` | Commissioner. Own assigned devices and the floor price. |
| PATCH | `/api/commissioner/hosted-devices/[uuid]` | Commissioner. Body: `listedDailyPrice`. Rejects a price below the admin commissioner price. |

`/c/{code}` is that commissioner’s storefront and uses the same equipment listing as the main catalog. `/c/{code}/{slug}` uses the same kit page and date check. Continue opens `/rentals/new` with `host`. The storefront lists only assigned equipment, stays open when `items` is empty, and does not open the shop catalog. Missing SQL returns 409 naming `20261230040000_commissioner_hosted_devices.sql` on assign and price saves. Shop booking stays available.

## Planned endpoints

None. Phase 17 is the last documented build phase.

## Authorization checklist (every protected route)

1. Require an authenticated session.
2. Load the profile role from the database, not from the request body.
3. Enforce ownership for customer resources.
4. Rely on RLS as a second line of defense.
5. Write an audit log for admin mutations.

## Cron

Vercel Cron will call `/api/cron/*` with a shared secret header. Jobs must be idempotent and logged. See [deployment.md](./deployment.md).
