# Database schema

**Status:** Phase 2 schema through Phase 17 rental identity proof live in `supabase/migrations/`, plus the availability calendar, privacy-policy acknowledgment columns, the site maintenance singleton, and admin-blocked product dates. RLS, storage buckets, and the development seed are included.

Public identifiers are `uuid` or `code`. Internal `bigint` primary keys are never returned from public APIs or placed in URLs.

Default timezone for business dates: `Asia/Manila`. Timestamps are stored in UTC (`timestamptz`).

## Tables

### Identity

**users** — Supabase Auth identities (`auth.users`). Not owned by application migrations.

**profiles**

- `assigned_commissioner_id`, `assigned_commissioner_at`, `assigned_commissioner_by` (added in `20261026000000_customer_commissioner_binding.sql`): the commissioner a customer is linked to. Set only by administrators through the server; customers have no update grant on these columns.

| Column | Type | Notes |
| --- | --- | --- |
| id | bigint | Internal PK |
| uuid | uuid | Public id, unique |
| user_id | uuid | FK → auth.users |
| role | text | `admin` \| `customer` \| `commissioner` |
| first_name | text | |
| last_name | text | |
| phone | text | |
| privacy_policy_version | text | Version string acknowledged at registration or later |
| privacy_accepted_at | timestamptz | |
| terms_version | text | Terms & Conditions version accepted |
| terms_accepted_at | timestamptz | |
| marketing_opt_in | boolean | Separate from privacy and terms |
| marketing_opted_at | timestamptz | |
| referral_code | text | Commissioner storefront share code (`/c/{code}`). Separate from customer invites. |
| invite_code | text | Customer invite code for `/invite/{code}`. Allocated by the server. Unique when set, including case-insensitive match, and distinct from commissioner `referral_code` (`20261225170000_unique_invite_codes.sql`). |
| invite_prompted_at | timestamptz | Set when a new account claims or skips the referral prompt, or when a returning account already has a booking. Existing accounts are backfilled. |
| avatar_path | text | Chosen profile avatar key (`choice:jry-01` through `choice:jry-16`). Null keeps the default generated avatar. Written only by the server (`20261225160000_profile_avatars.sql`). |
| deleted_at / deleted_by | timestamptz / bigint | Set when an administrator deletes the account. Restore clears both. The row stays for rental, payment, and audit history. |
| created_at / updated_at | timestamptz | |

**Relationship:** `users` 1 → 1 `profiles`. The public profile email is the Auth account email, including a Google account. It is not stored on `profiles`.

### Catalog

**product_categories**

- `id`, `uuid`, `slug` (unique), `name`, `description`, `sort_order`, `is_active`

**products**

- `id`, `uuid`, `slug` (unique, generated from `name`), `sku` (unique, generated from `name`; not shown on product forms)
- `category_id` → product_categories
- `name`, `description`, `short_description`
- `daily_price`, `weekly_price`, `monthly_price`, `hourly_enabled`, `hourly_price`, `hourly_late_fee`, `hourly_discount`, `hourly_less`, `hourly_less_hours`, `hourly_less_min_hours`, `long_stay_less`, `long_stay_min_days`, `deposit_amount`, `late_fee`, `commission_per_day`, `commissioner_daily_price`, `replacement_value`
- `commissioner_daily_price` (`20261230040000_commissioner_hosted_devices.sql`) is the lowest daily price a commissioner may list for a device assigned to them. The server reads it. It is not granted to the public catalog.
- `sale_daily_price`, `sale_starts_at`, `sale_ends_at` — snapshot of the daily sale that is on now, or the next upcoming daily sale. The schedule itself is `product_daily_sales`. Needs `20261210140000_product_sale_price.sql` and `20261223190000_product_daily_sales.sql`.

**product_daily_sales**

- `id`, `uuid`, `product_id` → products (`ON DELETE CASCADE`)
- `sale_daily_price`, `starts_at`, `ends_at`, `sale_badge` — one scheduled daily sale. The sale price must be lower than the product `daily_price`. Windows on the same product cannot overlap, and one sale cannot start at the same time another sale ends. A new or changed start cannot be in the past, and it cannot fall on a day that already has a daily sale running. `sale_badge` is that sale’s storefront badge text (1–24 characters); null or blank shows `Sale`. Needs `20261224160000_product_daily_sale_badge.sql`. Until that SQL is pasted, daily sales still load and use `products.sale_badge`. While `starts_at <= now < ends_at`, the catalog shows `daily_price` crossed out and daily quotes, bookings, and extension days charge that sale price. Outside every window the real `daily_price` applies. This sale does not change the hourly rate. Add-ons have no sale. Public catalog can read sales for active or coming-soon products. Only admins write them.
- `sale_badge` — optional storefront badge label (1–24 characters) while an hourly sale is on and no daily sale is on. Null or blank shows `Sale`. Needs `20261213130000_product_sale_badge.sql`. Until that SQL is pasted, products still load and the badge stays `Sale`; saving a custom label returns 409 naming that file.
- `sale_hourly_price`, `sale_hourly_ends_at` — optional equipment hourly sale, separate from the daily sale. The hourly sale price must be lower than `hourly_price`, and hourly rental must be enabled. While `sale_hourly_ends_at` is still in the future, the catalog shows `hourly_price` crossed out and hourly quotes, bookings, and hourly extensions charge `sale_hourly_price`. After that time the real `hourly_price` applies again. `hourly_price` itself is not overwritten. Needs `20261210160000_product_sale_hourly_price.sql`.
- `sale_keep_long_stay_less`, `sale_keep_hourly_discount` — both default true. While a daily sale is on, Less per day still applies unless `sale_keep_long_stay_less` is false. While an hourly sale is on, the hourly discount still applies unless `sale_keep_hourly_discount` is false. After the matching sale ends, that discount applies again as usual. Needs `20261210150000_product_sale_discount_options.sql`.
- `hourly_enabled` is off unless an admin turns it on for that equipment. `hourly_price` is required and must be above 0 while hourly rental is on. A booking then charges `hourly_price × hours × quantity` for 1 to 24 hours. The long-stay less does not apply. Daily bookings stay on the daily price. `hourly_late_fee` is charged for each hour an hourly booking is returned late, including a part of an hour. Daily bookings keep `late_fee`. `hourly_discount` is `none`, `per_hour`, or `hours`. A booking of at least `hourly_less_min_hours` subtracts `hourly_less` for each hour, or `hourly_less_hours` of the hourly rate, for each unit. A shorter booking pays the full hourly rate. The deposit is not reduced.
- `long_stay_less` is a per-day amount. `long_stay_min_days` is the booking length that turns it on (default 3). A booking that reaches that length subtracts `long_stay_less × days × quantity`. A zero less turns it off. The deposit is not reduced.
- `hidden_price_fields` (`text[]`, default `{}`) — which of `daily`, `weekly`, `monthly`, `deposit`, `late_fee`, `replacement_value` stay off the public catalog. Stored amounts still apply to quotes and bookings, except `weekly_price` and `monthly_price`, which are display-only; `quote_rental_line` charges the daily price per day less `long_stay_less`. Weekly is calculated as 7 times `daily_price`, less `long_stay_less` times 7 when 7 is at least `long_stay_min_days`. While the daily sale is active, weekly is 7 times `sale_daily_price`, with that same less applied unless the daily sale turns Less per day off. The regular weekly amount stays the crossed-out price and still includes the less. After the daily sale ends, weekly is the regular weekly amount again. Saving a product stores that regular weekly amount.
- `quantity`, `status` (`draft` \| `active` \| `coming_soon` \| `hidden` \| `archived`). `coming_soon` is public and labeled, but not bookable.
- `condition`, `specifications` (jsonb), `included_accessories` (jsonb), `rental_rules`
- `model_path` (optional 3D), `is_featured`
- `created_at`, `updated_at`

**product_price_history**

- `id`, `uuid`, `product_id` → products (`ON DELETE CASCADE`)
- `field` — `daily_price` \| `weekly_price` \| `monthly_price` \| `hourly_price` \| `sale_daily_price` \| `sale_ends_at` \| `sale_hourly_price` \| `sale_hourly_ends_at`
- `previous_amount`, `next_amount` for money fields; `previous_ends_at`, `next_ends_at` for sale end times
- `actor_id` → profiles (nullable), `source` (`create` \| `update` \| `baseline`), `created_at`
- Append-only. Admins select and insert; customers have no access. Needs `20261212010000_product_price_history.sql`. The migration seeds one baseline row per current money price so history starts from the live catalog.

**product_images**

- `id`, `uuid`, `product_id`, `storage_path`, `alt`, `sort_order`
- `storage_path` is an object key in the public Supabase Storage `product-images` bucket (S3). Uploads are compressed to JPEG on the server before they are written. Public APIs return the Storage URL, never a local file path.

**rental_late_fees**

- One row per booking once an admin changes the late fee type, voids, restores, or pays it, or the rental is marked done while late: `fee_type`, `custom_amount`, `stopped_at`, `paid_amount`, `paid_at`, `payment_id`, `voided_at`, `voided_by`, `void_reason`, `updated_by`. Unique on `rental_id`. The amount itself is computed on the server. `fee_type` `hourly` uses `products.hourly_late_fee` for each hour late and only applies to an hourly booking. Admin select only; the server writes with the service-role key. Added in `20261024000000_rental_late_fees.sql`. `hourly` was added in `20261120120000_hourly_late_fee.sql`.

**rental_extensions**

- `uuid`, `rental_id` (cascade), `previous_ends_on`, `ends_on`, `previous_return_at`, `return_at`, `previous_total_amount`, `total_amount`, `added_amount`, `note`, `extended_by`, `created_at`.
- `billing_unit` (`day` \| `hour`, default `day`) and `billed_hours` (1–24 when hour). Day extensions keep `billed_hours` null. Paste `20261130120000_rental_extension_hourly.sql`.
- Append-only log of booking extensions. `ends_on >= previous_ends_on` and `return_at > previous_return_at` (same-day hour bumps allowed). Admin select and insert; service-role updates for cancel/edit. Added in `20261019000000_rental_extensions.sql`.

**product_blocked_dates**

- `id`, `uuid`, `product_id` → products (`ON DELETE CASCADE`)
- `starts_on`, `ends_on` (inclusive business dates), optional `reason` (max 200)
- Admin-only table. Public calendar reads use `product_blocked_ranges(product_id, starts_on, ends_on)` (security definer) and receive only overlapping date ranges.

**equipment_assets** (serialized units)

- `id`, `uuid`, `product_id`, `asset_code` (unique, e.g. `CAM-0001`)
- `serial_number`, `condition`, `status`
- statuses: `available` \| `reserved` \| `rented` \| `in_use` \| `personal_use` \| `in_merchant` \| `maintenance` \| `damaged` \| `lost` \| `retired`. Admin labels are Available, Reserved, Rented, In Use, Personal Use, In Merchant, Maintenance, Damaged, Lost, and Retired. Needs `20261227020000_equipment_asset_use_statuses.sql` before In Use, Personal Use, or In Merchant can be saved.
- `purchase_cost`, `purchase_date`, `replacement_value`
- Registered-device fields (`20261125100000_registered_devices.sql`): `public_code` (unique `jry-dev-…` QR token, auto-generated), optional `label`, `bag_pin`, `wifi_name`, `wifi_password`, `bag_contents` (jsonb string array). Empty `bag_contents` falls back to product `included_accessories` on the public scan page.

**commissioner_hosted_devices**

- `id`, `uuid`, `equipment_asset_id` → equipment_assets (one commissioner per device), `commissioner_id` → profiles, `listed_daily_price`, `created_at`, `updated_at`
- The listed price cannot be saved below the product `commissioner_daily_price`. A hosted device is left out of shop stock. Needs `20261230040000_commissioner_hosted_devices.sql`. The server uses the service role. Anon and authenticated have no table access.

**commissioner_device_borrows**

- `id`, `uuid`, `equipment_asset_id` → equipment_assets, `rental_id` → rental_requests, `requester_id` → profiles, `lender_id` → profiles, `status` (`pending` \| `approved` \| `declined` \| `cancelled`), `created_at`, `responded_at`
- A commissioner requests to borrow another commissioner’s hosted device for one booking. The owner approves or declines. An approved request holds that unit for the booking dates. Needs `20261230140000_commissioner_device_borrows.sql`. The server uses the service role. Anon and authenticated have no table access.

**rental_asset_assignments**

- `rental_id` → rental_requests
- `equipment_asset_id` → equipment_assets
- Unique `(rental_id, equipment_asset_id)`
- `assigned_at`, `released_at` (null while active). Partial unique index: one active assignment per asset. Completing or cancelling a rental releases assignments, and so does the booking's return time passing. Released rows are never deleted: they are the device record shown on the booking. `removed_at` (`20261208130000_device_assignment_removed.sql`, null by default) is set when an admin takes the device off the booking by hand (wrong unit or a swap): the row stays, but the booking no longer lists it and it is not counted as a use. Assigning the same device to the same booking again clears it. Lifetime assignment count is “most used.”

**Relationships**

- `products` 1 → many `product_images` (`ON DELETE CASCADE`)
- `products` 1 → many `product_blocked_dates` (`ON DELETE CASCADE`)
- `products` 1 → many `equipment_assets`
- `products` 1 → many `rental_items` (no cascade — rental history stays)
- Admin product delete is blocked when `rental_items` or `rental_asset_assignments` exist. Otherwise unused assets and storage objects are removed, then the product row is deleted.
- `rental_requests` 1 → many `rental_asset_assignments`
- Admin rental delete removes the request and cascaded children (`rental_items`, assignments, status history, identity, waiver acceptance, waiver invites, payments, receipts, and voucher redemptions). Identity files in `private-documents` are removed first.

### Rentals

**rental_requests**

- `id`, `uuid` (public rental number source), `code` (`JRY-YYYYMMDD-#####`). The last 5 digits are random (not sequential) via `generate_rental_code()` after `20261201140000_rental_code_random_suffix.sql`, with a uniqueness retry so codes stay unique.
- `customer_id` → profiles
- `status` (see rental statuses below)
- `starts_on`, `ends_on` (date, business calendar — pickup date and return date)
- `billing_unit` (`day` or `hour`, default `day`) and `billed_hours` (1–24, only when `billing_unit` is `hour`). An hourly booking is due back that many hours after pickup.
- `pickup_at`, `return_at` (timestamptz UTC). Return is the same Asia/Manila clock time as pickup on the return date. A 5-day rental picked up at 1:00 PM is due back at 1:00 PM on the fifth day after pickup.
- `subtotal`, `deposit_amount`, `discount_amount`, `tax_amount`, `total_amount`
- `notes`, `admin_notes`
- `created_at`, `updated_at`
- `archived_at` — set when a draft or pending booking is archived after 24 hours (`20261223180000_rental_archive_stale.sql`). Status becomes `cancelled`. Customers cannot read archived rows. Until that SQL is pasted, expiry still cancels the booking and the customer can still see the cancelled row.
- `hosted_listing`, `hosted_floor_daily`, `hosted_listed_daily` (`20261230040000_commissioner_hosted_devices.sql`) — set when the booking is made on a commissioner storefront. The shop keeps the floor and the commissioner keeps the markup. These columns are read by the server.
- Generated list-sort helpers (paste `20261130100000_admin_rental_list_sort.sql`): `admin_sort_bucket` (1 pending / 2 ongoing-active / 3 completed / 4 cancelled), `admin_sort_oldest_first` (`created_at` for pending and ongoing rows), `admin_sort_newest_first` (`created_at` for completed and cancelled rows). Admin `/admin/rentals` orders by those so pending and ongoing show oldest first, then completed and cancelled newest first.

**rental_items**

- `id`, `uuid`, `rental_id`, `product_id`
- `quantity`, `daily_price`, `line_total`, `billing_unit`, `billed_hours`, `hourly_price`
- `booked_on_sale` — true when the kit line was charged while a daily or hourly sale was active. Set at insert (app + price trigger) and kept for history after the sale ends. Powers the SALE badge on rental lists and the Promo Sale dashboard. Needs `20261212020000_rental_item_booked_on_sale.sql`. Until that SQL is pasted, rental lists still load and the badge stays off.

**addons**

- `id`, `uuid`, `name`, `description`, `unit_price`, `quantity` (stock), `bookable`, `status` (`active`|`archived`), `image_storage_path` (optional; public `addon-images` bucket)
- Simple stock: available = quantity − qty on open rentals (`draft` + inventory-occupying statuses). Not date-windowed.
- SQL helpers: `addon_held_quantity(addon_id)`, `addon_available_quantity(addon_id)`

**addon_bindings**

- `id`, `uuid`, `addon_low_id`, `addon_high_id`, `created_at`
- Pair of catalog add-ons that rent together. `addon_low_id < addon_high_id`. Each add-on is in at most one pair. Booking still writes one `rental_addon_items` line per add-on. Combined price is the sum of the two catalog prices. Needs `20261224170000_addon_bindings.sql`. Until that SQL is pasted, add-ons still rent one by one.

**product_addon_links**

- `(product_id, addon_id)` primary key — which kits offer which add-ons. Linking one member of a bound pair links the partner.

**rental_addon_items**

- `id`, `uuid`, `rental_id`, `addon_id`, `quantity`, `unit_price`, `line_total` (snapshotted at create)
- Unique `(rental_id, addon_id)`. Triggers sync parent `subtotal` / `total_amount` with kit lines + add-on lines. Deposit stays kit-only.

**rental_status_history**

- `id`, `rental_id`, `from_status`, `to_status`, `changed_by`, `note`, `created_at`

**rental_identity_verifications**

- `id`, `uuid`, `rental_id` (unique), `customer_id`
- `government_id_path`, `selfie_path` (private-documents paths, never returned to the browser)
- `submitted_at`

**Relationship:** `rental_requests` 1 → 0..1 `rental_identity_verifications`

**rental_identity_details**
- `id`, `uuid`, `identity_id` (unique), `rental_id` (unique)
- `full_name`, `birth_date`, `address`, `id_number` (admin-only reading of the government ID; age is computed from `birth_date`)
- `source_submitted_at`, `extracted_at`

**Relationship:** `rental_identity_verifications` 1 → 0..1 `rental_identity_details`. Forced RLS; only admins may select. Customers and guests have no access.

**product_booked_window(product_id, pickup_at, return_at)**

- SQL function. Half-open timestamp overlap (`pickup_at < return_at` of the other window). Counts only statuses returned by `rental_occupies_inventory`.
- A kit returning at 1:00 PM can be picked up at 1:00 PM.

**product_booked_quantity(product_id, starts_on, ends_on)**

- SQL function, not a table. Date window wrapper around `product_booked_window` for full Manila calendar days. Counts only statuses returned by `rental_occupies_inventory`.
- Anon and authenticated may `execute` it (Phase 5). The function is security definer so callers do not read other customers' rental rows.
- Application availability is `quantity - damaged - maintenance - lost - booked`. Do not use `available_quantity` alone.

**product_occupying_ranges(product_id, starts_on, ends_on)**

- Returns occupying `starts_on`, `ends_on`, `pickup_at`, `return_at`, and `quantity` for calendar and pickup-time blocking.
- Overlap is half-open on the pickup/return instants. A return day stays bookable after the kit is due back.
- Does not return rental, customer, or other identifiers.

**product_blocked_ranges(product_id, starts_on, ends_on)**

- Returns admin-blocked `starts_on` and `ends_on` that overlap the window.
- Does not return `product_id`, `reason`, or other identifiers.

**promote_profile_to_admin(profile_uuid)**

- Sets `profiles.role` from `customer` to `admin` for that public uuid.
- Security definer. Execute granted to `service_role` only.
- Sets `app.allow_role_change` for the transaction so the privilege-escalation trigger allows this one update.

Rental statuses: `draft`, `pending`, `awaiting_payment`, `paid`, `approved`, `ready_for_pickup`, `active`, `returned`, `completed`, `cancelled`, `rejected`, `overdue`.

Status changes are server-side only. Clients cannot write status columns. Customers may create `draft` or `pending` and cancel `draft`, `pending`, or unpaid `awaiting_payment` (Phase 6 and 8). Payment confirmation moves `awaiting_payment` → `paid`.

### Waivers

**waiver_versions**

- `id`, `uuid`, `version` (unique), `title`, `body`, `is_current`, `published_at`
- Historical rows keep `title`, `body`, `version`, and `uuid` immutable after acceptance. `is_current` may change so a newer version can be published.

**waiver_acceptances**

- `id`, `uuid`, `waiver_version_id`, `rental_id`, `customer_id`
- `signer_name`, `signer_email`, `signer_phone`, `signature_data`, `accepted_at`, `ip_address`, `user_agent`
- `privacy_policy_version` — the Privacy Policy version acknowledged with that rental
- `terms_version` — the Terms & Conditions version accepted with that rental
- Public APIs omit `id`, `signature_data`, `ip_address`, and `user_agent`. Those columns stay on the row for audit.

**rental_waiver_invites**

- `id`, `uuid` (public invite id), `rental_id` → rental_requests (`ON DELETE CASCADE`)
- `token_hash` — sha256 hex of the one-time token. The raw token is never stored
- `email`, `expires_at`, `used_at`, `created_by` → profiles
- Forced RLS. Anon and authenticated have no grants. Service-role only.

**Relationships**

- `rental_requests` 1 → 1 `waiver_acceptances` (for a completed flow)
- `rental_requests` 1 → many `rental_waiver_invites`
- `waiver_versions` 1 → many `waiver_acceptances`

### Vouchers

**vouchers** (`first_time_only` in `20261125090000_voucher_first_time_only.sql`, `owner_profile_id` in `20261203110000_giveaway_voucher_owner.sql`)

- `id`, `uuid`, `code` (unique, public identifier)
- `name`, `discount_type` (`percent` \| `fixed`), `discount_value`
- `max_redemptions` (null = unlimited), `redeemed_count`
- `min_subtotal`, `starts_on`, `ends_on`
- `status` (`draft` \| `active` \| `disabled`)
- `first_time_only` (default false): when true, only customers with no prior booking history on their account email may redeem
- `owner_profile_id` optional FK → `profiles`: when set, only that customer may redeem (Social QR giveaway prizes)
- Admin-only select/write. Customers never list this table.

**voucher_redemptions**

- `id`, `uuid`, `voucher_id`, `rental_id` (unique), `customer_id`
- Snapshot `code`, `name`, `discount_amount`, `redeemed_at`
- Customers may select their own rows. Apply/remove goes through the service-role client so rental money columns can update.
- `ON DELETE CASCADE` from `rental_requests`

`sync_rental_request_totals` keeps `discount_amount` and `wallet_amount` and sets `total_amount = greatest(0, subtotal - discount - wallet)`. A booking uses a voucher or wallet credit, not both. `wallet_amount` is added in `20261225180000_referral_wallet.sql`.


**rental_feedback_requests** (`20261028000000_rental_feedback.sql`)

- `id`, `uuid` (unique), `rental_id` → `rental_requests`, `token_hash` (sha256, unique; used for public verify), optional `token` (raw token for admin copy/resend; service-role only; needs `20261130130000_feedback_admin_token.sql`; older rows stay null), `email`
- `questions` (jsonb snapshot of `{ key, text, product }`), `expires_at`, `created_by`, `created_at`
- `submitted_at`, `answers` (jsonb `{ key, rating }`), `comment` (≤ 2000), `average_rating` (1–5)
- One submission per booking (partial unique index on `rental_id` where `submitted_at` is not null). Resending only expires unanswered links; submitted rows are never overwritten.
- `20261028010000_rental_feedback_lock.sql` adds trigger `rental_feedback_requests_lock_submitted`: once `submitted_at` is set, updates raise an error (even for the service role), except landing visibility toggles allowed by `20261204120000_feedback_landing_visibility.sql`. Delete is revoked, and trigger `rental_feedback_requests_block_after_submission` rejects new links for a booking that already has an answer, so each booking records exactly one answer.
- `hide_from_landing` (`20261204120000_feedback_landing_visibility.sql`, default false): when true, the submitted answer is omitted from `GET /api/feedback/showcase` on the homepage.
- `reward_eligible` (`20261028030000_feedback_reward_eligible.sql`, default true): set by the admin when sending; false means this feedback cannot earn the thank-you voucher.
- `reward_voucher_id` → `vouchers` (`20261028020000_feedback_reward_voucher.sql`): the customer's own single-use thank-you voucher (`owner_profile_id` = the renter, `first_time_only` = false, `max_redemptions` = 1).
- `reward_source_voucher_id` → `vouchers` (`20261028030000_feedback_reward_eligible.sql`): the template voucher the code was copied from. Trigger `rental_feedback_requests_limit_reward_codes` locks the template and refuses a new code once the count of rows for it reaches the template Max uses.
- Service role only; no anon or authenticated grants.

**faqs** (`20261026010000_faqs.sql`)

- `id`, `uuid` (unique), `question` (3–200 chars), `answer` (1–2000 chars)
- `sort_order`, `is_active`, `created_at`, `updated_at`
- Anyone may select active rows; admins see all rows and are the only writers. The migration seeds nine starter FAQs when the table is empty.
- Active FAQs show on `/faq` and teach the chat support. Hidden rows stay for admins only. Create, update, and delete are written to the audit log with the previous content.

**admin_database_health()** (`20261124160000_admin_database_health.sql`)

- Security-definer RPC returning database name, `pg_database_size`, and the top 20 public tables by total relation size
- `execute` granted to `service_role` only; used by `GET /api/admin/system-health`

**social_links** (`20261124150000_social_links.sql`, unique url in `20261124151000_social_links_unique_url.sql`, per-button color in `20261124170000_social_button_color_and_ads.sql`)

- `id`, `uuid` (unique), `label` (1–80 chars), `url` (http/https, max 500, unique)
- `button_color` optional `#RRGGBB`; null uses the page default from `settings.social_page.buttonColor`
- `icon` optional Lucide key (`facebook`, `instagram`, `calendar`, …) from `20261124180000_social_link_icons.sql`; null means no icon
- `sort_order`, `is_active`, `created_at`, `updated_at`
- Anyone may select active rows; admins see all rows and are the only writers. Seeds Facebook and Instagram when the table is empty.
- Active buttons show on `/links/[code]`. The page `code` is stored in `settings` key `social_page` as `{ code, buttonColor, promoQrUuid }` and is what the admin QR encodes. `promoQrUuid` is the optional Promotion QR the Social Media QR opens; null keeps `/links/[code]`. Hidden rows stay for admins only. Create, update, and delete are audited.

**social_ads** (`20261124170000_social_button_color_and_ads.sql`)

- `id`, `uuid` (unique), `title` (max 120), `subtitle` (max 240), `image_storage_path` (public `social-ad-images` bucket), `link_url` (optional http/https)
- `voucher_id` optional FK to `vouchers` (on delete set null)
- `sort_order`, `is_active`, `created_at`, `updated_at`
- Active rows must have an image and/or voucher. Inactive drafts may be empty until content is added.
- Public page shows active ads as a carousel under the buttons. Responses expose voucher `uuid`/`code`/`name`/discount label — never voucher `id`.

**promo_qr_codes** (`20261207100000_promo_qr_codes.sql`)

- `id`, `uuid` (unique), `code` (unique, `jry-` + 8–16 letters/digits) — the public page code inside the printed QR, opening `/promo/[code]`
- `code` is permanent: trigger `promo_qr_codes_keep_code` rejects any update that changes it, and the API never sends it in an update
- `name` (1–80, admin-only label), `badge` (max 40), `headline` (1–120), `message` (max 600), `highlights` (`text[]`, up to 6)
- `image_storage_path` (public `social-ad-images` bucket, folder `promo-qr/`), `voucher_logo_storage_path` + `voucher_label` (optional ticket brand; logo replaces text on the stub; needs `20261208160000_promo_qr_voucher_logo.sql`), `button_label` (max 40) + `button_url` (http/https or a site path starting with `/`; both set or both null)
- `voucher_id` optional FK to `vouchers` (on delete set null)
- `commissioner_id` optional FK to `profiles` (`20261213100000_promo_qr_commissioner.sql`, on delete set null): commissioner credited when a booking uses a voucher from this promotion; public page exposes only their `uuid` so the browser can remember the referral
- `scratch_voucher` (`20261208100000_promo_qr_scratch_voucher.sql`, default false): giveaway mode — the voucher code stays hidden until the visitor scratches the popup card. No effect without a voucher
- Style chosen by the admin: `theme` (`clean`, `bold`, `night`, `poster`, `aesthetic`, `modern`, `pixel`, `coffee`, `y2k`, `art`, `christmas`, `indie`, `valentine`, `easter`, `halloween`, `summer`; Aesthetic–Indie need `20261208150000_promo_qr_styles.sql` or later; Valentine–Summer need `20261213120000_promo_qr_seasonal_styles.sql`), `accent_color` (`#RRGGBB`), `text_align` (`center`, `left`), `button_shape` (`pill`, `rounded`, `square`), `show_social_links`
- `is_active`, `disabled_at`, `created_at`, `updated_at`
- Rows are never deleted (no delete grant or policy). A disabled row keeps its code; its page says the promotion has ended and it can be turned back on.
- Only admins may select, insert, or update through RLS. The public page is read by the server with the service role, which leaves out `name` and never returns a disabled promotion. Create, update, disable, enable, and image changes are audited.
- Random giveaway (`20261208110000_promo_qr_giveaway.sql`, which also adds `scratch_voucher` if it is missing):
  - `giveaway_pool` (`jsonb`, default `[]`, up to 20 entries): `[{ "voucherUuid": uuid, "chancePercent": number }]`. Chances add up to 100. Empty means no giveaway; when set, `voucher_id` is null. Vouchers are named by their public `uuid` and resolved on the server.
  - `giveaway_required_link_uuids` (`uuid[]`, default `{}`, up to 20): `social_links.uuid` values a visitor must open before a voucher is drawn. Empty means no rule.
- Join Wi-Fi (`20261208140000_promo_qr_wifi.sql`, additive, safe to re-run):
  - `wifi_ssid` (`text`, nullable, 1 to 32 bytes): the Wi-Fi name. Null means no Join Wi-Fi button.
  - `wifi_password` (`text`, nullable, 1 to 63 characters): shown to every visitor of the active promotion page, so it is stored as plain text and must be a guest network's password.
  - `wifi_security` (`text`, not null, default `wpa`): `wpa`, `wep`, or `open`. Only used when `wifi_ssid` is set.
  - Check `promo_qr_codes_wifi_pair_check`: no name → no password; `open` → no password; any other kind → a password.

**promo_qr_draws** (`20261208110000_promo_qr_giveaway.sql`)

- `id`, `uuid` (unique), `promo_qr_id` FK to `promo_qr_codes`, `voucher_id` FK to `vouchers`, `visitor_key`, `created_at`
- One row per voucher handed out by a promotion QR giveaway. Unique on (`promo_qr_id`, `visitor_key`): one voucher per visitor per promotion, and a returning visitor gets the same one.
- `visitor_key` is a SHA-256 hash of the promotion uuid and the anonymous visitor id kept in the visitor's browser. No personal data.
- Append-only: the service role may select and insert; admins may select; nobody has update or delete grants. Index on (`promo_qr_id`, `voucher_id`) for counting.

**promo_qr_visits** (`20261208120000_promo_qr_stats.sql`)

- `id`, `uuid` (unique), `promo_qr_id` FK to `promo_qr_codes`, `visitor_key`, `visit_date` (calendar day in Asia/Manila), `created_at`
- One row per visitor per promotion per day: unique on (`promo_qr_id`, `visitor_key`, `visit_date`), so reloading the page does not add visits.
- `visitor_key` is the same SHA-256 hash as in `promo_qr_draws` (promotion uuid + anonymous browser id). No personal data, no IP address.
- Append-only: the service role may select and insert only; admins may select; nobody has update or delete grants.
- Functions (same file), both `security invoker` so RLS still applies and only admins or the server get rows; `anon` cannot execute them:
  - `promo_qr_visit_stats()` → `promo_qr_uuid`, `visits`, `visitors` (distinct visitor keys) per promotion.
  - `promo_qr_draw_stats()` → `promo_qr_uuid`, `voucher_uuid`, `given` per promotion and voucher, counted from `promo_qr_draws`.

**social_giveaway_wins** / **social_giveaway_attempts** (`20261203100000_social_giveaway.sql`, owner bind `20261203110000_giveaway_voucher_owner.sql`)

- Wins: `claim_token` (unique), `voucher_template_id` → `vouchers`, optional `minted_voucher_id` / `profile_id`, `status` `pending|claimed|expired`, `won_on` (Manila date), `expires_at`
- Unique partial index: one `claimed` win per `profile_id`
- Attempts: unique `(attempted_on, visitor_key)`, `outcome` `miss|win|blocked`, optional `win_id`
- Settings key `social_giveaway`: `{ enabledOn, winChancePercent, maxWinnersPerDay, claimTtlHours, requiredSocialLinkUuids, voucherPoolUuids }`
- Claim requires auth; mints a 1-use voucher with `owner_profile_id` set to the winner. Redeem is blocked on other accounts. Unclaimed pending wins expire and free the daily cap slot.
- Admin Give Aways lists today’s wins with claimed winner name, email, and phone (via `profile_id`).
- Service role writes; admins may select. Public draw/claim go through Nitro + service role.

**landing_popup_ads** (`20261227160000_landing_popup_ads.sql`, `20261227170000_landing_popup_ads_many.sql`, `20261227180000_landing_popup_ads_link.sql`)

- `id`, `uuid`, `title` (max 120), `body` (max 800), `image_storage_path` (first image in the public `landing-ad-images` bucket), `link_url` (optional http/https), `sort_order`, `is_active`, `created_at`, `updated_at`
- Admin → Advertise can keep many ads. An active ad needs an image, title, or text. Public `GET /api/advertise` returns `uuid` plus title, text, image URL, images, optional link, order, and active state. It never returns the storage path or database id. Until the first SQL is pasted, the landing page still loads and the popup stays hidden. If the first file was applied as a one-ad table, paste the many-ads file before adding another advertise. Paste the link file before saving a Read more URL.

**landing_popup_ad_images** (`20261227190000_landing_popup_ads_images.sql`)

- `id`, `uuid`, `ad_id` → `landing_popup_ads` (`ON DELETE CASCADE`), `storage_path`, `sort_order`, `created_at`
- Up to 8 images per ad. Existing `image_storage_path` values are copied in when this SQL is pasted. Public read follows the parent ad. Until this SQL is pasted, each ad can still keep one image.

**device_lookup_ads** (`20261201120000_device_lookup_ads.sql`)

- `id`, `uuid` (unique), `title` (max 120), `subtitle` (max 240), `image_storage_path` (public `device-lookup-ad-images` bucket), `link_url` (optional http/https)
- `sort_order`, `is_active`, `created_at`, `updated_at`
- Active rows must have an image and/or a non-empty title. No voucher link.
- Public `/devices/lookup` shows active ads as a carousel under the booking-code form. Managed from Admin Settings → Main device QR. Responses use `uuid` only — never database ids.

**settings key `device_lookup_page`**

- `{ theme, accentColor }` for the public `/devices/lookup` page look (same theme allowlist as `promo_qr_codes.theme`, accent `#RRGGBB`)
- Defaults: `night`, `#34d399`. No migration — upserted through admin appearance PATCH.

### Payments and receipts

**payment_methods**

- `id`, `uuid`, `code` (unique), `name`
- `account_name`, `account_number`, `instructions`
- `qr_storage_path` in the public `payment-qr-images` bucket
- `sort_order`, `is_active`
- Authenticated customers may select active rows. Writes are admin-only.

**payment_transactions**

- `id`, `uuid`, `rental_id`, `customer_id`
- `amount`, `currency` (default `PHP`)
- `provider`, `provider_transaction_id`
- `status`: `pending` \| `processing` \| `paid` \| `failed` \| `refunded` \| `partially_refunded` \| `cancelled`
- `payment_method`, `paid_at`, `metadata` (jsonb)
- `created_at`
- Unique open payment per rental: at most one row in `pending` or `processing`
- `metadata.kind` says what a row is for. No kind is the booking payment. `extension` and `late_fee` are paid on their own. `balance` is extra rent paid after a paid booking changed. `refund` is rent given back after a paid booking got cheaper: status `refunded`, a positive `amount`, and `paid_at` set to the day it was given. Sales subtract it.
- A paid booking payment is not rewritten when the booking changes. The open balance or refund is worked out from these rows, so no extra table is needed.

Never trust client-reported payment status. Inserts and updates are server-only (service role). Customers may select their own rows.

**receipts**

- `id`, `uuid`, `receipt_number` (unique), `rental_id`, `payment_id`
- `snapshot` (jsonb of line items and totals at issue time). A booking line keeps the charged `dailyPrice` or `hourlyPrice`. When that rate is the sale price, the snapshot also keeps `originalDailyPrice` or `originalHourlyPrice` so the receipt can cross out the regular price.
- `issued_at`
- Unique `payment_id` so a paid payment issues exactly one receipt

### Finance

**expenses**

- `id`, `uuid`, `name`, `category`, `description`, `amount`
- `vendor`, `reference`, `status`, `notes`, `incurred_on`, `rental_id` (set for a commissioner commission, cleared if that rental is deleted)

Expense categories: `internet`, `electricity`, `maintenance`, `repairs`, `software`, `subscription`, `marketing`, `transportation`, `staff`, `insurance`, `equipment`, `office`, `commission`, `other`.

**recurring_expenses**

- `id`, `uuid`, `name`, `category`, `amount`
- `frequency`: `daily` \| `weekly` \| `monthly` \| `quarterly` \| `yearly` \| `custom`
- `interval_count`, `anchor_day` (e.g. 15th)
- `start_on`, `end_on`, `next_occurrence_on`, `vendor`, `status`

**expense_occurrences**

- `id`, `uuid`, `recurring_expense_id`, `expense_id` (nullable until posted)
- `occurs_on`, `generated_at`
- Unique (`recurring_expense_id`, `occurs_on`) for idempotency

**Relationship:** `recurring_expenses` 1 → many `expense_occurrences`

### Platform

**notifications**

- `id`, `uuid`, `recipient_id`, `type`, `title`, `body`, `read_at`, `metadata`

**email_logs**

- `id`, `uuid`, `to_email`, `template`, `provider_id`, `status`, `payload_hash`, `sent_at`
- Unique `(template, payload_hash)` when a hash is present so the same receipt or reminder is not sent twice. Signup confirmation uses template `auth.signup.confirm` and a hash of `email:token`, so a resend can go out with a new link.

**audit_logs**

- `id`, `uuid`, `actor_id`, `action`, `entity`, `entity_id`
- `previous_value` (jsonb), `new_value` (jsonb)
- `ip_address`, `metadata`, `created_at`
- Append-only. Admins list rows through `GET /api/admin/audit-logs`. Public APIs never return `id` or `actor_id`. Stored IPs are public addresses only.

**login_attempts** (`20261227150000_login_attempt_lock.sql`)

- `email_hash` (SHA-256 of the lowercased sign-in email), `failed_count`, `locked_until`, `updated_at`
- Service-role only. Forced RLS. No anon or authenticated grants. Five failed password attempts set `locked_until` 5 minutes ahead. A successful sign-in deletes the row. The raw email and password are not stored. Until this SQL is pasted, the same lock stays in server memory.

**site_visits**

- `id`, `uuid`, `ip_address` (inet, public only), `country_code` (ISO 3166-1 alpha-2, nullable), `path`, `profile_id` (nullable), `created_at`
- Server insert after a storefront page view. Admins list rows on Audit Logs → Audit logs ips through `GET /api/admin/site-visits`. Needs `20261216120000_site_visits.sql` and `20261216130000_site_visits_country.sql`.

**settings** / **business_profiles**

- Business name, logo path, contact, address
- `currency` default `PHP`
- `timezone` default `Asia/Manila`
- Late fees, deposit rules, cancellation rules, email settings
- `supabase_keep_alive` stores `{ lastPingedOn }` so the daily cron can ping the database at most once every 3 days
- `database_backup` stores `{ lastSentOn }` so the weekly SQL backup is emailed to `jryrentals@gmail.com` at most once every 7 days

**site_maintenance** / **maintenance_images**

- Singleton `site_maintenance` row (`id = 1`) with `is_enabled`, `title`, and `message`
- `maintenance_images.storage_path` in the public `maintenance-images` bucket
- Public APIs return Storage URLs and `uuid` only

## Inventory quantities

Product-level rollups (derived, not blindly trusted from the client):

- `total_quantity`
- `available_quantity` (generated from quantity minus reserved/rented/damaged/maintenance/lost; date-aware stock uses `product_booked_quantity`)
- Admin product APIs overwrite response `availableQuantity` / `rentedQuantity` / `assetCount` from equipment assets. Stock is the asset count. Available to rent counts only assets whose status is `available` and that are not on a paid/approved/ready_for_pickup/active/overdue rental whose pickup has started and whose `return_at` is still in the future. Other asset statuses stay out of available to rent. A booking that has not started yet stays in available stock. Date booking capacity uses the Available asset count when the kit has assets, then holds units only on the days that booking covers. Kits with no assets keep sellable product quantity. Do not trust the generated column alone for “available to rent” badges. Public catalog APIs expose `inStock` only (no unit counts).
- `reserved_quantity`
- `rented_quantity`
- `damaged_quantity`
- `maintenance_quantity`
- `lost_quantity`

Serialized products also track per-asset status.

## Indexes (planned)

- Unique: `profiles.uuid`, `products.slug`, `products.sku`, `rental_requests.code`, `receipts.receipt_number`, `payment_methods.uuid`, `payment_methods.code`
- `rental_requests (status, starts_on, ends_on)`
- `rental_items (product_id, rental_id)`
- `payment_transactions (provider, provider_transaction_id)`
- `expense_occurrences (recurring_expense_id, occurs_on)`

## RLS summary

Enabled on every application table. Details live in [security.md](./security.md). Customers read only their own rows. Admins use role-checked policies plus server-side service-role operations for privileged writes.

Phase 15: `quote_rental_line` and item triggers copy catalog prices onto `rental_items` and sync parent totals. Customers may update only `rental_requests.status` and `notifications.read_at`. `settings` is admin-select. `20261006000000_rental_period_days.sql` counts those days as the date difference, minimum 1, so a same-clock return the next day is one daily rate. `20261010000000_long_stay_less.sql` adds `products.long_stay_less`. `20261010010000_long_stay_less_days.sql` adds `products.long_stay_min_days` so each product chooses the booking length that turns that less on. `20261012000000_quote_rental_line_unique.sql` drops the older `quote_rental_line` overloads so the rental-item trigger has one function to call.

Phase 16: `payment_methods` stores admin QR payment options. Authenticated customers may select active rows. Writes are admin-only. QR files live in the public `payment-qr-images` bucket.

Phase 17: `rental_identity_verifications` stores government ID and selfie-with-ID paths in `private-documents`. Customers write only their own open rentals. Public APIs never return storage paths.

Phase 70: `rental_identity_details` stores the name, birthday, address, and ID number read from that government ID (`supabase/migrations/20261226120000_identity_details.sql`). Only admins can select the row. Customer and guest APIs never return those fields.

Vouchers: `vouchers` is admin-only. `voucher_redemptions` is one per rental and cascades on rental delete. Item-total sync preserves `discount_amount`.

**customer_referrals** — one successful invite per new account (`supabase/migrations/20261225150000_customer_referrals.sql`). `referrer_id` and `referee_id` point at `profiles`. After `20261225180000_referral_wallet.sql`, rewards are peso amounts (`referrer_amount`, `referee_amount`) credited to each account's wallet. Older rows may still have personal voucher ids. Public API uses the referral `uuid` only. Forced RLS; authenticated users may select their own rows; writes use the service role. Program settings live in `settings.referral_program`.

**referral_wallets** — one accumulating PHP balance per profile (`20261225180000_referral_wallet.sql`). Public API uses the wallet `uuid` only. Forced RLS; a customer reads only their own row. Credits and spends go through `credit_referral_wallet` and `debit_referral_wallet` on the service role.

**referral_wallet_entries** — append-only ledger (`invite`, `join`, `convert`, `spend`, `refund`). Credits are positive; spends are negative. Forced RLS; a customer reads only their own rows.

Site maintenance: `site_maintenance` is a singleton. `maintenance_images` are public objects in `maintenance-images`. Writes are admin-only. Public APIs never return storage paths.

## Security hardening

`20261228160000_security_hardening.sql` leaves customers with read access to their own bookings, booking items, add-on items, status history, waiver acceptances, and identity records. Writes to those tables go through the service role. `write_audit_log` and `sync_rental_request_totals` are executable only by the service role, and `private-documents` storage writes are limited to admins and the server.

`20261228170000_security_checklist.sql` switches `products` and `rental_requests` to column-level read grants that leave out commission and admin note columns. A later migration that adds a column to either table must grant `select` on that column to `anon`/`authenticated` when visitors or customers read it. It also removes customer reads of `rental_status_history` and direct `profiles` updates, makes `is_admin()` and `current_profile_id()` skip deleted profiles, and adds `rate_limit_buckets` (`key_hash`, `hits`, `reset_at`) with `consume_rate_limit(text, integer, integer)`, both available only to the service role.

## Seed data

`supabase/seed.sql` is development-only. It inserts categories, featured products, serialized assets, the current waiver version (`JRY-WAIVER-v1.2`, copied from `supabase/waiver-jry-v1.txt`, with the late-return schedule and a non-refundable down-payment clause), business settings, a Starlink recurring expense, and a sample maintenance expense. Existing databases pick up v1.2 from `20261013000000_waiver_v1_2_late_fee.sql` without rewriting accepted v1.0 or v1.1 snapshots. The current Privacy Policy text is `supabase/privacy-jry-v1.txt` (`JRY-PRIVACY-v1.0`). The current Terms & Conditions text is `supabase/terms-jry-v1.txt` (`JRY-TC-v1.0`). The current Cookie Policy text is `supabase/cookies-jry-v1.txt` (`JRY-COOKIE-v1.1`).

It also creates a development Auth user `admin@jryrentals.local` / `JryAdmin!dev` and sets that profile to `admin`. Never run the seed against production.
