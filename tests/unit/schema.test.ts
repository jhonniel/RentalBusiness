import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const schema = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913180000_phase2_core_schema.sql'),
  'utf8',
)
const rls = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913180001_phase2_rls.sql'),
  'utf8',
)
const seed = readFileSync(resolve(process.cwd(), 'supabase/seed.sql'), 'utf8')
const availabilityGrants = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913190000_phase5_availability_grants.sql'),
  'utf8',
)
const rentalPolicies = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913191000_phase6_rental_customer_policies.sql'),
  'utf8',
)
const waiverPolicies = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913192000_phase7_waiver_policies.sql'),
  'utf8',
)
const paymentPolicies = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913200000_phase8_payment_policies.sql'),
  'utf8',
)
const receiptPolicies = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913210000_phase9_receipt_email.sql'),
  'utf8',
)
const hardeningPolicies = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913220000_phase15_hardening.sql'),
  'utf8',
)
const rentalPeriodDays = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261006000000_rental_period_days.sql'),
  'utf8',
)
const longStayLess = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261010000000_long_stay_less.sql'),
  'utf8',
)
const longStayLessDays = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261010010000_long_stay_less_days.sql'),
  'utf8',
)
const quoteRentalLineUnique = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261012000000_quote_rental_line_unique.sql'),
  'utf8',
)
const paymentMethods = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913230000_phase16_payment_methods.sql'),
  'utf8',
)
const availabilityCalendar = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913240000_availability_calendar.sql'),
  'utf8',
)
const privacyPolicy = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913250000_privacy_policy.sql'),
  'utf8',
)
const termsConditions = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913260000_terms_conditions.sql'),
  'utf8',
)
const existingPolicyVersions = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913280000_grandfather_existing_policy_versions.sql'),
  'utf8',
)
const rentalIdentity = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913290000_phase17_rental_identity.sql'),
  'utf8',
)
const siteMaintenance = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913300000_site_maintenance.sql'),
  'utf8',
)
const waiverDownPayment = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260913310000_waiver_v1_1_nonrefundable_downpayment.sql'),
  'utf8',
)
const waiverLateFee = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261013000000_waiver_v1_2_late_fee.sql'),
  'utf8',
)
const productComingSoon = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260919120000_product_coming_soon.sql'),
  'utf8',
)
const hiddenPriceFields = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260919130000_product_hidden_price_fields.sql'),
  'utf8',
)
const adminRentalDelete = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260919140000_admin_rental_delete.sql'),
  'utf8',
)
const vouchers = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260919150000_vouchers.sql'),
  'utf8',
)
const productBlockedDates = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260922100000_product_blocked_dates.sql'),
  'utf8',
)
const promoteAdmin = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20260928100000_promote_profile_to_admin.sql'),
  'utf8',
)
const waiverInvites = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261005100000_rental_waiver_invites.sql'),
  'utf8',
)
const rentalPickupTimes = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261005110000_rental_pickup_return_times.sql'),
  'utf8',
)
const rentalCodePrefix = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261005120000_rental_code_jry_prefix.sql'),
  'utf8',
)
const rentalCodeRandomSuffix = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261201140000_rental_code_random_suffix.sql'),
  'utf8',
)
const occupyingWindows = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261005130000_occupying_ranges_pickup_return.sql'),
  'utf8',
)
const waiverInviteOptionalEmail = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261005140000_waiver_invite_optional_email.sql'),
  'utf8',
)

describe('phase 2 schema', () => {
  it('creates the required operational tables', () => {
    const tables = [
      'product_categories',
      'products',
      'product_images',
      'equipment_assets',
      'rental_requests',
      'rental_items',
      'rental_status_history',
      'waiver_versions',
      'waiver_acceptances',
      'payment_transactions',
      'receipts',
      'expenses',
      'recurring_expenses',
      'expense_occurrences',
      'notifications',
      'email_logs',
      'audit_logs',
      'settings',
      'business_profiles',
    ]

    for (const table of tables) {
      expect(schema).toContain(`create table if not exists public.${table}`)
    }
  })

  it('does not recreate profiles', () => {
    expect(schema).not.toContain('create table if not exists public.profiles')
  })

  it('uses overlap-aware availability instead of total inventory alone', () => {
    expect(schema).toContain('product_booked_quantity')
    expect(schema).toContain('rr.starts_on <= p_ends_on')
    expect(schema).toContain('rr.ends_on >= p_starts_on')
    expect(schema).toContain('rental_occupies_inventory')
  })

  it('keeps accepted waiver versions immutable and occurrences unique', () => {
    expect(schema).toContain('accepted waiver versions are immutable')
    expect(schema).toContain('constraint expense_occurrences_unique unique (recurring_expense_id, occurs_on)')
    expect(schema).toContain('constraint rental_requests_code_unique unique (code)')
    expect(schema).toContain('constraint receipts_number_unique unique (receipt_number)')
  })
})

describe('phase 2 RLS', () => {
  it('forces RLS on operational tables', () => {
    expect(rls).toContain('alter table public.rental_requests force row level security')
    expect(rls).toContain('alter table public.payment_transactions force row level security')
    expect(rls).toContain('alter table public.expenses force row level security')
    expect(rls).toContain('alter table public.audit_logs force row level security')
  })

  it('lets customers create and read only their own rentals', () => {
    expect(rls).toContain('rental_requests_insert_own')
    expect(rls).toContain('customer_id = public.current_profile_id()')
    expect(rls).toContain('status in (\'draft\', \'pending\')')
  })

  it('does not allow customers to write payments or expenses', () => {
    expect(rls).toContain('payment_transactions_select_own')
    expect(rls).not.toContain('payment_transactions_insert')
    expect(rls).toContain('expenses_admin_all')
    expect(rls).toContain('audit_logs_admin_select')
  })
})

describe('phase 5 availability grants', () => {
  it('lets anon and authenticated call the overlap function', () => {
    expect(availabilityGrants).toContain('grant execute on function public.product_booked_quantity')
    expect(availabilityGrants).toContain('to anon, authenticated')
  })
})

describe('phase 6 rental policies', () => {
  it('lets customers cancel open requests and delete failed drafts', () => {
    expect(rentalPolicies).toContain('rental_requests_cancel_own')
    expect(rentalPolicies).toContain('rental_requests_delete_own_draft')
    expect(rentalPolicies).toContain('status = \'cancelled\'')
  })
})

describe('phase 7 waiver policies', () => {
  it('lets customers read versions they signed and rotate current after acceptance', () => {
    expect(waiverPolicies).toContain('waiver_versions_select_accepted')
    expect(waiverPolicies).toContain('new.title is distinct from old.title')
    expect(waiverPolicies).toContain('accepted waiver versions are immutable')
  })
})

describe('phase 8 payment policies', () => {
  it('keeps one open payment per rental and lets customers cancel unpaid checkout', () => {
    expect(paymentPolicies).toContain('payment_transactions_one_open_idx')
    expect(paymentPolicies).toContain('awaiting_payment')
    expect(paymentPolicies).toContain('status = \'cancelled\'')
  })
})

describe('phase 9 receipt email', () => {
  it('keeps one receipt per payment and idempotent email hashes', () => {
    expect(receiptPolicies).toContain('receipts_payment_id_unique')
    expect(receiptPolicies).toContain('email_logs_template_hash_idx')
  })
})

describe('phase 15 hardening', () => {
  it('recomputes item prices from the catalog and freezes customer money edits', () => {
    expect(hardeningPolicies).toContain('quote_rental_line')
    expect(hardeningPolicies).toContain('apply_rental_item_catalog_prices')
    expect(hardeningPolicies).toContain('freeze_customer_rental_money')
    expect(hardeningPolicies).toContain('grant update (status) on public.rental_requests to authenticated')
    expect(hardeningPolicies).toContain('wv.is_current = true')
    expect(hardeningPolicies).toContain('to_status in (\'draft\', \'pending\', \'cancelled\')')
    expect(hardeningPolicies).toContain('grant update (read_at) on public.notifications to authenticated')
    expect(hardeningPolicies).toContain('settings_admin_select')
  })

  it('bills the next calendar date at the same clock as one day', () => {
    expect(rentalPeriodDays).toContain('greatest(1, (v_rental.ends_on - v_rental.starts_on))')
    expect(rentalPeriodDays).not.toContain('+ 1')
  })
})

describe('phase 16 payment methods', () => {
  it('creates the catalog table, RLS, and public QR bucket', () => {
    expect(paymentMethods).toContain('create table if not exists public.payment_methods')
    expect(paymentMethods).toContain('constraint payment_methods_uuid_unique unique (uuid)')
    expect(paymentMethods).toContain('constraint payment_methods_code_unique unique (code)')
    expect(paymentMethods).toContain('alter table public.payment_methods force row level security')
    expect(paymentMethods).toContain('payment_methods_select_active_or_admin')
    expect(paymentMethods).toContain('payment_methods_admin_write')
    expect(paymentMethods).toContain('payment-qr-images')
    expect(paymentMethods).not.toContain('grant insert on public.payment_methods to anon')
  })
})

describe('availability calendar', () => {
  it('exposes occupying ranges without rental or customer identifiers', () => {
    expect(availabilityCalendar).toContain('create or replace function public.product_occupying_ranges')
    expect(availabilityCalendar).toContain('grant execute on function public.product_occupying_ranges')
    expect(availabilityCalendar).toContain('to anon, authenticated')
    expect(availabilityCalendar).not.toContain('customer_id')
    expect(availabilityCalendar).not.toContain('rr.uuid')
  })
})

describe('terms and conditions acknowledgments', () => {
  it('stores a Terms version on the profile and on each waiver acceptance', () => {
    expect(termsConditions).toContain('terms_version')
    expect(termsConditions).toContain('terms_accepted_at')
    expect(termsConditions).toContain('raw_user_meta_data ->> \'terms_version\'')
    expect(termsConditions).not.toContain('grant insert on public.profiles to anon')
  })
})

describe('rental identity verification', () => {
  it('stores private ID paths and one verification per rental', () => {
    expect(rentalIdentity).toContain('create table if not exists public.rental_identity_verifications')
    expect(rentalIdentity).toContain('constraint rental_identity_verifications_rental_unique unique (rental_id)')
    expect(rentalIdentity).toContain('signer_email')
    expect(rentalIdentity).toContain('force row level security')
    expect(rentalIdentity).not.toContain('grant insert on public.rental_identity_verifications to anon')
  })
})

describe('site maintenance', () => {
  it('creates a singleton page, public images, and a public storage bucket', () => {
    expect(siteMaintenance).toContain('create table if not exists public.site_maintenance')
    expect(siteMaintenance).toContain('constraint site_maintenance_singleton check (id = 1)')
    expect(siteMaintenance).toContain('create table if not exists public.maintenance_images')
    expect(siteMaintenance).toContain('constraint maintenance_images_uuid_unique unique (uuid)')
    expect(siteMaintenance).toContain('alter table public.site_maintenance force row level security')
    expect(siteMaintenance).toContain('site_maintenance_public_read')
    expect(siteMaintenance).toContain('maintenance_images_admin_write')
    expect(siteMaintenance).toContain('maintenance-images')
    expect(siteMaintenance).not.toContain('grant insert on public.site_maintenance to anon')
  })
})

describe('existing account policy versions', () => {
  it('stamps current Terms and Privacy versions on profiles that signed up earlier', () => {
    expect(existingPolicyVersions).toContain('JRY-PRIVACY-v1.0')
    expect(existingPolicyVersions).toContain('JRY-TC-v1.0')
    expect(existingPolicyVersions).toContain('privacy_policy_version is null')
    expect(existingPolicyVersions).toContain('terms_version is null')
  })
})

describe('privacy policy acknowledgments', () => {
  it('stores a version on the profile and on each waiver acceptance', () => {
    expect(privacyPolicy).toContain('privacy_policy_version')
    expect(privacyPolicy).toContain('marketing_opt_in')
    expect(privacyPolicy).toContain('raw_user_meta_data ->> \'privacy_policy_version\'')
    expect(privacyPolicy).not.toContain('grant insert on public.profiles to anon')
  })
})

describe('product coming soon', () => {
  it('publishes coming soon kits without opening them for booking', () => {
    expect(productComingSoon).toContain("'coming_soon'")
    expect(productComingSoon).toContain("status in ('active', 'coming_soon')")
    expect(productComingSoon).toContain('products_public_read')
  })
})

describe('admin rental delete', () => {
  it('lets admins delete a rental and cascaded payment and waiver rows', () => {
    expect(adminRentalDelete).toContain('rental_requests_admin_delete')
    expect(adminRentalDelete).toContain('on delete cascade')
    expect(adminRentalDelete).toContain('waiver_acceptances_admin_delete')
    expect(adminRentalDelete).toContain('payment_transactions_admin_delete')
    expect(adminRentalDelete).toContain('receipts_admin_delete')
    expect(adminRentalDelete).not.toContain('grant delete on public.rental_requests to anon')
  })
})

describe('rental pickup times', () => {
  it('stores pickup and return instants and overlaps them by time', () => {
    expect(rentalPickupTimes).toContain('add column if not exists pickup_at timestamptz')
    expect(rentalPickupTimes).toContain('add column if not exists return_at timestamptz')
    expect(rentalPickupTimes).toContain('product_booked_window')
    expect(rentalPickupTimes).toContain('rr.pickup_at < p_return_at')
    expect(rentalPickupTimes).toContain('rr.return_at > p_pickup_at')
    expect(rentalPickupTimes).toContain('grant execute on function public.product_booked_window')
  })
})

describe('waiver invites', () => {
  it('stores only a token hash and keeps the table off anon and authenticated clients', () => {
    expect(waiverInvites).toContain('create table if not exists public.rental_waiver_invites')
    expect(waiverInvites).toContain('token_hash')
    expect(waiverInvites).toContain('char_length(token_hash) = 64')
    expect(waiverInvites).toContain('grant select, insert, update, delete on public.rental_waiver_invites to service_role')
    expect(waiverInvites).toContain('revoke all on public.rental_waiver_invites from anon, authenticated, public')
    expect(waiverInvites).not.toContain('grant select on public.rental_waiver_invites to anon')
    expect(waiverInvites).not.toContain('grant select on public.rental_waiver_invites to authenticated')
    expect(waiverInviteOptionalEmail).toContain('alter column email drop not null')
  })
})

describe('admin promotion', () => {
  it('lets the service-role promote a customer without granting role updates to clients', () => {
    expect(promoteAdmin).toContain('promote_profile_to_admin')
    expect(promoteAdmin).toContain('app.allow_role_change')
    expect(promoteAdmin).toContain('grant execute on function public.promote_profile_to_admin(uuid) to service_role')
    expect(promoteAdmin).toContain('role cannot be changed')
    expect(promoteAdmin).not.toContain('grant execute on function public.promote_profile_to_admin(uuid) to anon')
    expect(promoteAdmin).not.toContain('grant execute on function public.promote_profile_to_admin(uuid) to authenticated')
  })
})

describe('product blocked dates', () => {
  it('lets admins lock days without exposing product ids on the public calendar', () => {
    expect(productBlockedDates).toContain('create table if not exists public.product_blocked_dates')
    expect(productBlockedDates).toContain('product_blocked_ranges')
    expect(productBlockedDates).toContain('product_blocked_dates_admin_all')
    expect(productBlockedDates).toContain('grant execute on function public.product_blocked_ranges')
    expect(productBlockedDates).not.toContain('grant select on public.product_blocked_dates to anon')
    expect(productBlockedDates).toContain('Does not expose product_id, reason, or other identifiers')
  })
})

describe('vouchers', () => {
  it('stores admin-only codes and keeps rental discounts when items sync', () => {
    expect(vouchers).toContain('create table if not exists public.vouchers')
    expect(vouchers).toContain('create table if not exists public.voucher_redemptions')
    expect(vouchers).toContain('constraint voucher_redemptions_rental_unique unique (rental_id)')
    expect(vouchers).toContain('vouchers_admin_all')
    expect(vouchers).toContain('voucher_redemptions_select_own_or_admin')
    expect(vouchers).toContain('total_amount = greatest(0, round(v_subtotal - v_discount, 2))')
    expect(vouchers).not.toContain('grant select on public.vouchers to anon')
  })
})

describe('hidden product prices', () => {
  it('lets admins hide listed price fields without dropping stored amounts', () => {
    expect(hiddenPriceFields).toContain('hidden_price_fields')
    expect(hiddenPriceFields).toContain('late_fee')
    expect(hiddenPriceFields).toContain('replacement_value')
    expect(hiddenPriceFields).toContain("default '{}'")
  })
})

describe('waiver late fee schedule', () => {
  it('publishes JRY-WAIVER-v1.2 without rewriting accepted earlier copies', () => {
    expect(waiverLateFee).toContain('JRY-WAIVER-v1.2')
    expect(waiverLateFee).toContain('A late fee applies once the equipment is not returned by the agreed return time.')
    expect(waiverLateFee).toContain('Less than 6 hours after the return time, the late fee is ₱300.00.')
    expect(waiverLateFee).toContain('6 hours or more, and up to 12 hours, after the return time, the late fee is half a day of the rented item.')
    expect(waiverLateFee).toContain('More than 12 hours after the return time, the late return is charged as 1 day of rent.')
    expect(waiverLateFee).toContain('Accepted JRY-WAIVER-v1.0 and JRY-WAIVER-v1.1 snapshots stay frozen')
    expect(waiverLateFee).toContain('on conflict (version) do nothing')
  })
})

describe('waiver down payment refund', () => {
  it('publishes JRY-WAIVER-v1.1 without rewriting accepted v1.0 copies', () => {
    expect(waiverDownPayment).toContain('JRY-WAIVER-v1.1')
    expect(waiverDownPayment).toContain('The down payment is not refundable once the Renter has booked the rental.')
    expect(waiverDownPayment).toContain('Accepted JRY-WAIVER-v1.0 snapshots stay frozen')
    expect(waiverDownPayment).toContain('on conflict (version) do nothing')
  })
})

describe('occupying rental windows', () => {
  it('returns pickup and return instants for the product calendar', () => {
    expect(occupyingWindows).toContain('pickup_at timestamptz')
    expect(occupyingWindows).toContain('return_at timestamptz')
    expect(occupyingWindows).toContain('rr.pickup_at < ((p_ends_on + 1)::timestamp at time zone \'Asia/Manila\')')
    expect(occupyingWindows).toContain('rr.return_at > (p_starts_on::timestamp at time zone \'Asia/Manila\')')
  })
})

describe('long stay less', () => {
  it('subtracts the product less for bookings of 3 days or more', () => {
    expect(longStayLess).toContain('long_stay_less')
    expect(longStayLess).toContain('if v_days >= 3 then')
    expect(longStayLess).toContain('greatest(1, (v_rental.ends_on - v_rental.starts_on))')
    expect(longStayLess).toContain('v_product.long_stay_less')
    expect(longStayLessDays).toContain('long_stay_min_days')
    expect(longStayLessDays).toContain('if v_days >= v_min_days then')
    expect(longStayLessDays).toContain('v_product.long_stay_min_days')
    expect(quoteRentalLineUnique).toContain('drop function if exists public.quote_rental_line(numeric, numeric, numeric, numeric, integer, integer)')
    expect(quoteRentalLineUnique).toContain('drop function if exists public.quote_rental_line(numeric, numeric, numeric, numeric, integer, integer, numeric)')
    expect(quoteRentalLineUnique).toContain('drop function if exists public.quote_rental_line(numeric, numeric, numeric, numeric, integer, integer, numeric, integer)')
    expect(quoteRentalLineUnique).toContain('v_product.long_stay_min_days')
  })
})

describe('rental code prefix', () => {
  it('issues JRY public rental numbers', () => {
    expect(rentalCodePrefix).toContain("select 'JRY-'")
    expect(rentalCodePrefix).toContain("set lumen.sync_rental_totals = 'on'")
    expect(rentalCodePrefix).toContain("set code = 'JRY-' || substr(code, 5)")
    expect(rentalCodePrefix).toContain("where code like 'LUM-%'")
  })

  it('uses a random unique 5-digit suffix instead of the sequence', () => {
    expect(rentalCodeRandomSuffix).toContain('create or replace function public.generate_rental_code()')
    expect(rentalCodeRandomSuffix).toContain('floor(random() * 100000)')
    expect(rentalCodeRandomSuffix).toContain("|| '-'")
    expect(rentalCodeRandomSuffix).toContain('not exists')
    expect(rentalCodeRandomSuffix).toContain('rental_requests')
    expect(rentalCodeRandomSuffix).not.toContain('rental_code_seq')
  })
})

describe('development seed', () => {
  it('is marked development-only and seeds a local admin login', () => {
    expect(seed).toContain('Do not run against production')
    expect(seed).toContain('Starlink Mini')
    expect(seed).toContain('JRY-WAIVER-v1.2')
    expect(seed).toContain('The down payment is not refundable once a rental is booked.')
    expect(seed).toContain('admin@jryrentals.local')
    expect(seed).toContain('insert into auth.users')
    expect(seed).toContain('insert into public.profiles')
    expect(seed).not.toMatch(/update public\.profiles\s+set[\s\S]*?role = 'admin'/)
  })
})

describe('commissioner role', () => {
  const commissionerRole = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261013010000_commissioner_role.sql'),
    'utf8',
  )
  const commissionerReferralCode = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261202100000_commissioner_referral_code.sql'),
    'utf8',
  )

  it('adds a commissioner role, a daily equipment commission, and a commission expense', () => {
    expect(commissionerRole).toContain("role in ('admin', 'customer', 'commissioner')")
    expect(commissionerRole).toContain('commission_per_day')
    expect(commissionerRole).toContain('commissioner_id')
    expect(commissionerRole).toContain("'commission'")
    expect(commissionerRole).toContain('promote_profile_to_commissioner')
    expect(commissionerRole).toContain('grant execute on function public.promote_profile_to_commissioner(uuid) to service_role')
    expect(commissionerRole).toContain('only a customer can become a commissioner')
  })

  it('lets an admin assign a device to a commissioner storefront', () => {
    const hosted = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261230040000_commissioner_hosted_devices.sql'),
      'utf8',
    )
    expect(hosted).toContain('commissioner_daily_price')
    expect(hosted).toContain('commissioner_hosted_devices')
    expect(hosted).toContain('hosted_listing')
    expect(hosted).toContain('listed_daily_price')
    expect(hosted).toContain('revoke all on public.commissioner_hosted_devices from anon, authenticated')
  })

  it('lets a commissioner request to borrow another commissioner’s device', () => {
    const borrows = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261230140000_commissioner_device_borrows.sql'),
      'utf8',
    )
    expect(borrows).toContain('commissioner_device_borrows')
    expect(borrows).toContain('requester_id')
    expect(borrows).toContain('lender_id')
    expect(borrows).toContain('revoke all on public.commissioner_device_borrows from anon, authenticated')
  })

  it('adds short referral codes for commissioner booking links', () => {
    expect(commissionerReferralCode).toContain('add column if not exists referral_code text')
    expect(commissionerReferralCode).toContain('generate_commissioner_referral_code')
    expect(commissionerReferralCode).toContain('allocate_commissioner_referral_code')
    expect(commissionerReferralCode).toContain('profiles_referral_code_uidx')
    expect(commissionerReferralCode).toContain('coalesce(referral_code, next_code)')
  })
})

describe('admin-only rental delete', () => {
  const adminOnlyDelete = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261020000000_admin_only_rental_delete.sql'),
    'utf8',
  )

  it('removes the customer delete policy so only admins can delete bookings', () => {
    expect(adminOnlyDelete).toContain('drop policy if exists rental_requests_delete_own_draft on public.rental_requests')
    expect(adminOnlyDelete).not.toContain('create policy')
    expect(existsSync(resolve(process.cwd(), 'server/api/commissioner/rentals/[id].delete.ts'))).toBe(false)
  })
})

describe('extension cancel and edit', () => {
  const cancel = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261023010000_rental_extension_cancel.sql'), 'utf8')
  const edit = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261023020000_rental_extension_edit.sql'), 'utf8')

  it('lets only the server update the cancel and edit columns', () => {
    expect(cancel).toContain('grant update (cancelled_at, cancelled_by, cancel_reason) on public.rental_extensions to service_role')
    expect(edit).toContain('add column if not exists edited_at timestamptz')
    expect(edit).toContain('to service_role')
    expect(`${cancel}\n${edit}`).not.toMatch(/to (anon|authenticated)/)
    expect(`${cancel}\n${edit}`).not.toContain('delete')
  })
})

describe('extension line price', () => {
  const extensionLinePrice = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261023000000_extension_line_price.sql'),
    'utf8',
  )

  it('keeps the server price on service-role updates and still prices customer writes', () => {
    expect(extensionLinePrice).toContain("if tg_op = 'UPDATE' and auth.role() = 'service_role' then")
    expect(extensionLinePrice).toContain('v_product.long_stay_min_days')
    expect(extensionLinePrice).toContain('new.line_total := v_quote.line_total')
  })
})

describe('rental extensions', () => {
  const rentalExtensions = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261019000000_rental_extensions.sql'),
    'utf8',
  )
  const hourlyExtensions = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261130120000_rental_extension_hourly.sql'),
    'utf8',
  )

  it('logs each extension with the old and new return date and amount, admin only', () => {
    expect(rentalExtensions).toContain('create table if not exists public.rental_extensions')
    expect(rentalExtensions).toContain('previous_ends_on date not null')
    expect(rentalExtensions).toContain('added_amount numeric(12, 2) not null')
    expect(rentalExtensions).toContain('check (ends_on > previous_ends_on)')
    expect(rentalExtensions).toContain('alter table public.rental_extensions force row level security')
    expect(rentalExtensions).toContain('using (public.is_admin())')
    expect(rentalExtensions).not.toContain('to anon')
    expect(rentalExtensions).not.toMatch(/grant[^;]*(update|delete)[^;]*rental_extensions/)
  })

  it('allows same-day hourly extensions with billing_unit and billed_hours', () => {
    expect(hourlyExtensions).toContain("add column if not exists billing_unit text not null default 'day'")
    expect(hourlyExtensions).toContain('add column if not exists billed_hours integer')
    expect(hourlyExtensions).toContain('ends_on >= previous_ends_on')
    expect(hourlyExtensions).toContain('return_at > coalesce(previous_return_at')
    expect(hourlyExtensions).toContain('billing_unit,')
    expect(hourlyExtensions).toContain('billed_hours')
  })
})

describe('hourly rental', () => {
  const hourlyRental = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261120000000_hourly_rental.sql'),
    'utf8',
  )

  it('lets an admin enable an hourly rate and prices that booking by the hour', () => {
    expect(hourlyRental).toContain('hourly_enabled boolean not null default false')
    expect(hourlyRental).toContain('hourly rental is not enabled for this equipment')
    expect(hourlyRental).toContain('billing_unit = \'hour\' and billed_hours between 1 and 24')
    expect(hourlyRental).toContain('new.line_total := round((v_product.hourly_price * v_hours * greatest(1, new.quantity))::numeric, 2)')
  })
})

describe('hourly late fee', () => {
  const hourlyLateFee = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261120120000_hourly_late_fee.sql'),
    'utf8',
  )

  it('stores a per-hour late fee that daily bookings do not use', () => {
    expect(hourlyLateFee).toContain('hourly_late_fee numeric(12, 2) not null default 0')
    expect(hourlyLateFee).toContain('check (hourly_late_fee >= 0)')
    expect(hourlyLateFee).toContain('\'hourly\'')
  })
})

describe('hourly discount', () => {
  const hourlyDiscount = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261120130000_hourly_discount.sql'),
    'utf8',
  )

  it('stores a less per hour or a number of hours off after a minimum', () => {
    expect(hourlyDiscount).toContain('hourly_discount text not null default \'none\'')
    expect(hourlyDiscount).toContain('hourly_discount in (\'none\', \'per_hour\', \'hours\')')
    expect(hourlyDiscount).toContain('if v_hours >= v_min_hours then')
    expect(hourlyDiscount).toContain('v_product.hourly_less')
    expect(hourlyDiscount).toContain('v_product.hourly_less_hours')
    expect(hourlyDiscount).toContain('v_product.long_stay_less')
    expect(hourlyDiscount).toContain('::numeric, 2)')
  })
})

describe('hourly line rounding', () => {
  const hourlyRound = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261120140000_hourly_line_round.sql'),
    'utf8',
  )

  it('rounds the hourly total as numeric', () => {
    expect(hourlyRound).toContain('round((v_product.hourly_price * v_hours * greatest(1, new.quantity))::numeric, 2)')
    expect(hourlyRound).not.toContain('trunc(new.quantity)')
  })
})

describe('product add-ons', () => {
  const productAddons = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261121140000_product_addons.sql'),
    'utf8',
  )
  const addonImages = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261122130000_addon_images.sql'),
    'utf8',
  )

  it('stores add-ons, product links, rental lines, and simple stock helpers', () => {
    expect(productAddons).toContain('create table if not exists public.addons')
    expect(productAddons).toContain('create table if not exists public.product_addon_links')
    expect(productAddons).toContain('create table if not exists public.rental_addon_items')
    expect(productAddons).toContain('addon_held_quantity')
    expect(productAddons).toContain('addon_available_quantity')
    expect(productAddons).toContain('rental_addon_items_sync_totals')
    expect(productAddons).toContain('addons_admin_write')
    expect(productAddons).toContain('rental_addon_items_insert_own')
  })

  it('stores optional add-on reference images in a public bucket', () => {
    expect(addonImages).toContain('image_storage_path')
    expect(addonImages).toContain('addon-images')
    expect(addonImages).toContain('addon_images_public_read')
    expect(addonImages).toContain('addon_images_admin_write')
  })

  it('stores bound add-on pairs with forced RLS', () => {
    const bindings = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261224170000_addon_bindings.sql'),
      'utf8',
    )
    expect(bindings).toContain('create table if not exists public.addon_bindings')
    expect(bindings).toContain('addon_bindings_pair_order_check')
    expect(bindings).toContain('addon_bindings_low_unique')
    expect(bindings).toContain('addon_bindings_high_unique')
    expect(bindings).toContain('force row level security')
    expect(bindings).toContain('addon_bindings_admin_write')
  })

  it('stores customer referral invites with forced RLS', () => {
    const referrals = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261225150000_customer_referrals.sql'),
      'utf8',
    )
    expect(referrals).toContain('invite_code')
    expect(referrals).toContain('invite_prompted_at')
    expect(referrals).toContain('create table if not exists public.customer_referrals')
    expect(referrals).toContain('customer_referrals_referee_unique')
    expect(referrals).toContain('customer_referrals_not_self')
    expect(referrals).toContain('force row level security')
    expect(referrals).toContain('customer_referrals_select_own')
    expect(referrals).toContain('profiles_invite_code_uidx')
  })

  it('keeps customer invite codes unique', () => {
    const uniqueInvites = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261225170000_unique_invite_codes.sql'),
      'utf8',
    )
    expect(uniqueInvites).toContain('profiles_invite_code_upper_uidx')
    expect(uniqueInvites).toContain('protect_unique_invite_code')
    expect(uniqueInvites).toContain('Invite code must be unique.')
  })

  it('stores password sign-in locks without exposing them to clients', () => {
    const loginAttempts = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261227150000_login_attempt_lock.sql'),
      'utf8',
    )
    expect(loginAttempts).toContain('create table if not exists public.login_attempts')
    expect(loginAttempts).toContain('email_hash')
    expect(loginAttempts).toContain('force row level security')
    expect(loginAttempts).toContain('grant select, insert, update, delete on public.login_attempts to service_role')
    expect(loginAttempts).not.toContain('grant select on public.login_attempts to anon')
    expect(loginAttempts).not.toContain('grant select on public.login_attempts to authenticated')
  })

  it('keeps landing popup advertisements public to read and open to many ads', () => {
    const landingAds = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261227160000_landing_popup_ads.sql'),
      'utf8',
    )
    const manyAds = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261227170000_landing_popup_ads_many.sql'),
      'utf8',
    )
    const linkAds = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261227180000_landing_popup_ads_link.sql'),
      'utf8',
    )
    const imageAds = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261227190000_landing_popup_ads_images.sql'),
      'utf8',
    )
    expect(landingAds).toContain('create table if not exists public.landing_popup_ads')
    expect(landingAds).toContain('sort_order')
    expect(landingAds).toContain('link_url')
    expect(landingAds).toContain('landing-ad-images')
    expect(landingAds).toContain('force row level security')
    expect(landingAds).toContain('grant select on public.landing_popup_ads to anon, authenticated')
    expect(landingAds).toContain('drop index if exists public.landing_popup_ads_one_row_idx')
    expect(landingAds).not.toContain('create unique index')
    expect(landingAds).not.toContain('grant select on public.landing_popup_ads to public')
    expect(manyAds).toContain('drop index if exists public.landing_popup_ads_one_row_idx')
    expect(manyAds).toContain('sort_order')
    expect(linkAds).toContain('link_url')
    expect(linkAds).toContain('https?://')
    expect(imageAds).toContain('create table if not exists public.landing_popup_ad_images')
    expect(imageAds).toContain('landing_popup_ad_images_public_read')
    expect(imageAds).toContain('force row level security')
    expect(imageAds).not.toContain('grant select on public.landing_popup_ad_images to public')
  })

  it('adds in use, personal use, and in merchant equipment asset statuses', () => {
    const statuses = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261227020000_equipment_asset_use_statuses.sql'),
      'utf8',
    )
    expect(statuses).toContain('equipment_assets_status_check')
    expect(statuses).toContain('in_use')
    expect(statuses).toContain('personal_use')
    expect(statuses).toContain('in_merchant')
  })

  it('stores the chosen profile avatar on the profile', () => {
    const avatars = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261225160000_profile_avatars.sql'),
      'utf8',
    )
    expect(avatars).toContain('add column if not exists avatar_path text')
    expect(avatars).toContain('choice:{id}')
  })
})
