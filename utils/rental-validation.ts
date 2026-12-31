import { z } from 'zod'
import { adminRentalAddonsField, rentalAddonsField } from './addon-validation'
import { RENTAL_STATUSES } from './constants'
import { LATE_FEE_TYPES } from './late-fee'
import { calendarDateInZone, isPastBusinessDate } from './datetime'
import { DEFAULT_PICKUP_TIME, MAX_RENTAL_HOURS, MIN_RENTAL_HOURS, isPastBusinessDateTime, isPickupTime } from './rental-window'

const pickupTimeField = z.string().trim().default(DEFAULT_PICKUP_TIME).refine(isPickupTime, {
  message: 'Choose a pickup time.',
})

const optionalHours = z.preprocess(
  value => value === '' || value === null ? undefined : value,
  z.coerce.number({ error: 'Hours is required.' }).int('Enter a whole number of hours.').min(MIN_RENTAL_HOURS, 'Choose at least 1 hour.').max(MAX_RENTAL_HOURS, 'Hourly rental can be at most 24 hours.').optional(),
)

const rentalWindow = {
  startsOn: z.string().date('Choose a start date.'),
  endsOn: z.string().date('Choose a return date.'),
  pickupTime: pickupTimeField,
  quantity: z.coerce.number().int().min(1).max(99).default(1),
  hours: optionalHours,
}

function addDateWindowChecks<T extends z.ZodType<{ startsOn: string, endsOn: string, pickupTime: string }>>(schema: T) {
  return schema.refine(data => data.startsOn <= data.endsOn, {
    message: 'Return date must be on or after the pickup date.',
    path: ['endsOn'],
  }).refine(data => !isPastBusinessDate(data.startsOn, calendarDateInZone()), {
    message: 'Choose today or a future date.',
    path: ['startsOn'],
  })
}

function addEditWindowChecks<T extends z.ZodType<{ startsOn: string, endsOn: string, pickupTime: string }>>(schema: T) {
  return schema.refine(data => data.startsOn <= data.endsOn, {
    message: 'Return date must be on or after the pickup date.',
    path: ['endsOn'],
  })
}

function addWindowChecks<T extends z.ZodType<{ startsOn: string, endsOn: string, pickupTime: string }>>(schema: T) {
  return addDateWindowChecks(schema).refine(data => !isPastBusinessDateTime(data.startsOn, data.pickupTime), {
    message: 'Choose a later pickup time.',
    path: ['pickupTime'],
  })
}

export const rentalQuoteQuerySchema = addWindowChecks(z.object({
  productUuid: z.string().uuid().optional(),
  productSlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid product.').optional(),
  ...rentalWindow,
  addons: rentalAddonsField,
  host: z.string().trim().max(40).optional().or(z.literal('')),
}).strict().refine(data => Boolean(data.productUuid || data.productSlug), {
  message: 'Choose a product.',
  path: ['productUuid'],
}))

export const createRentalSchema = addWindowChecks(z.object({
  productUuid: z.string().uuid().optional(),
  productSlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid product.').optional(),
  ...rentalWindow,
  addons: rentalAddonsField,
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  /** Optional referral from a commissioner share link (`/c/{uuid}` or `?commissioner=`). */
  commissionerUuid: z.string().uuid().optional(),
  host: z.string().trim().max(40).optional().or(z.literal('')),
  status: z.enum(['draft', 'pending']).default('draft'),
}).strict().refine(data => Boolean(data.productUuid || data.productSlug), {
  message: 'Choose a product.',
  path: ['productUuid'],
}))

export const rentalListQuerySchema = z.object({
  status: z.enum(RENTAL_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict()

export const rentalIdentifierSchema = z.string().trim().min(1).max(40)

export const adminRentalQuoteSchema = addEditWindowChecks(z.object({
  productUuid: z.string().uuid().optional(),
  productSlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid product.').optional(),
  exceptRentalUuid: z.string().uuid().optional(),
  commissionerUuid: z.string().uuid().optional(),
  ...rentalWindow,
  addons: adminRentalAddonsField,
}).strict().refine(data => Boolean(data.productUuid || data.productSlug), {
  message: 'Choose a product.',
  path: ['productUuid'],
}).refine(data => Boolean(data.exceptRentalUuid) || !isPastBusinessDate(data.startsOn, calendarDateInZone()), {
  message: 'Choose today or a future date.',
  path: ['startsOn'],
}))

export const createAdminRentalSchema = addDateWindowChecks(z.object({
  productUuid: z.string().uuid('Choose a product.'),
  ...rentalWindow,
  addons: adminRentalAddonsField,
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  customerUuid: z.string().uuid().optional(),
  firstName: z.string().trim().max(80).optional().or(z.literal('')),
  lastName: z.string().trim().max(80).optional().or(z.literal('')),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email.').max(160).optional().or(z.literal('')),
}).strict())

/** Public JRY chat guest booking — email required; no placeholder guest addresses. */
export const createChatGuestRentalSchema = addWindowChecks(z.object({
  productUuid: z.string().uuid().optional(),
  productSlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid product.').optional(),
  ...rentalWindow,
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  firstName: z.string().trim().max(80).optional().or(z.literal('')),
  lastName: z.string().trim().max(80).optional().or(z.literal('')),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email.').max(160),
}).strict().refine(data => Boolean(data.productUuid || data.productSlug), {
  message: 'Choose a product.',
  path: ['productUuid'],
}))

export const createCommissionerRentalSchema = addWindowChecks(z.object({
  productUuid: z.string().uuid('Choose equipment.'),
  ...rentalWindow,
  addons: rentalAddonsField,
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  customerUuid: z.string().uuid().optional(),
  firstName: z.string().trim().max(80).optional().or(z.literal('')),
  lastName: z.string().trim().max(80).optional().or(z.literal('')),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email.').max(160).optional().or(z.literal('')),
}).strict())

export const continueCommissionerRentalSchema = addEditWindowChecks(z.object({
  ...rentalWindow,
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
}).strict())

export const commissionerRentalQuoteSchema = addEditWindowChecks(z.object({
  productUuid: z.string().uuid().optional(),
  productSlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid product.').optional(),
  exceptRentalUuid: z.string().uuid().optional(),
  ...rentalWindow,
  addons: rentalAddonsField,
}).strict().refine(data => Boolean(data.productUuid || data.productSlug), {
  message: 'Choose a product.',
  path: ['productUuid'],
}).refine(data => Boolean(data.exceptRentalUuid) || !isPastBusinessDate(data.startsOn, calendarDateInZone()), {
  message: 'Choose today or a future date.',
  path: ['startsOn'],
}).refine(data => Boolean(data.exceptRentalUuid) || !isPastBusinessDateTime(data.startsOn, data.pickupTime), {
  message: 'Choose a later pickup time.',
  path: ['pickupTime'],
}))

export const continueAdminRentalSchema = addEditWindowChecks(z.object({
  ...rentalWindow,
  /** Admin-only: keep `hour` or switch an hourly booking to `day`. Day → hour is rejected in the service. */
  billingUnit: z.enum(['day', 'hour']).optional(),
  addons: adminRentalAddonsField,
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  commissionerUuid: z.string().uuid('Choose a commissioner.').optional().or(z.literal('')),
}).strict().superRefine((data, ctx) => {
  if (data.billingUnit === 'day' && typeof data.hours === 'number') {
    ctx.addIssue({
      code: 'custom',
      message: 'Daily billing does not use hours. Clear hours or keep hourly billing.',
      path: ['hours'],
    })
  }
  if (data.billingUnit === 'hour' && typeof data.hours !== 'number') {
    ctx.addIssue({
      code: 'custom',
      message: 'Choose how many hours for this hourly booking.',
      path: ['hours'],
    })
  }
}))

export const editAdminRentalExtensionSchema = z.object({
  endsOn: z.string().date('Choose the new return date.').optional(),
  hours: optionalHours,
  note: z.string().trim().max(500).optional().or(z.literal('')),
  preview: z.boolean().optional(),
}).strict().superRefine((data, ctx) => {
  if (data.endsOn && typeof data.hours === 'number') {
    ctx.addIssue({
      code: 'custom',
      message: 'Choose either a return date or hours, not both.',
      path: ['hours'],
    })
  }
})

export const adminLateFeeTypeSchema = z.object({
  type: z.enum(LATE_FEE_TYPES),
  customAmount: z.coerce.number().min(0, 'Enter zero or more.').max(1_000_000).optional(),
}).strict().refine(data => data.type !== 'custom' || data.customAmount !== undefined, {
  message: 'Enter the custom late fee.',
  path: ['customAmount'],
})

export const voidAdminLateFeeSchema = z.object({
  reason: z.string().trim().max(500).optional().or(z.literal('')),
}).strict()

export const cancelAdminRentalSchema = z.object({
  reason: z.string().trim().max(500).optional().or(z.literal('')),
}).strict()

/** Optional early finish before the agreed return time. */
export const completeAdminRentalSchema = z.object({
  force: z.boolean().optional(),
}).strict()

export type CompleteAdminRentalInput = z.infer<typeof completeAdminRentalSchema>

export const extendAdminRentalSchema = z.object({
  endsOn: z.string().date('Choose the new return date.').optional(),
  hours: optionalHours,
  note: z.string().trim().max(500).optional().or(z.literal('')),
  preview: z.boolean().optional(),
}).strict().superRefine((data, ctx) => {
  const hasEndsOn = Boolean(data.endsOn)
  const hasHours = typeof data.hours === 'number'
  if (hasEndsOn === hasHours) {
    ctx.addIssue({
      code: 'custom',
      message: hasEndsOn
        ? 'Choose either a return date or hours, not both.'
        : 'Choose a new return date or hours.',
      path: hasEndsOn ? ['hours'] : ['endsOn'],
    })
  }
})

export const assignAdminCommissionerSchema = z.object({
  commissionerUuid: z.string().uuid('Choose a commissioner.').or(z.literal('')),
}).strict()

export const rescheduleOwnRentalSchema = addWindowChecks(z.object({
  startsOn: z.string().date('Choose a pickup date.'),
  endsOn: z.string().date('Choose a return date.'),
  pickupTime: pickupTimeField,
  preview: z.boolean().optional(),
}).strict())

export const updateWaiverInviteScheduleSchema = addWindowChecks(z.object({
  token: z.string().trim().min(20, 'This sign link is invalid.').max(200),
  startsOn: z.string().date('Choose a start date.'),
  endsOn: z.string().date('Choose a return date.'),
  pickupTime: pickupTimeField,
  hours: optionalHours,
}).strict())

export type CreateRentalInput = z.infer<typeof createRentalSchema>
export type CreateAdminRentalInput = z.infer<typeof createAdminRentalSchema>
export type CreateChatGuestRentalInput = z.infer<typeof createChatGuestRentalSchema>
export type CreateCommissionerRentalInput = z.infer<typeof createCommissionerRentalSchema>
export type ContinueAdminRentalInput = z.infer<typeof continueAdminRentalSchema>
export type ContinueCommissionerRentalInput = z.infer<typeof continueCommissionerRentalSchema>
export type CommissionerRentalQuoteQuery = z.infer<typeof commissionerRentalQuoteSchema>
export type AssignAdminCommissionerInput = z.infer<typeof assignAdminCommissionerSchema>
export type ExtendAdminRentalInput = z.infer<typeof extendAdminRentalSchema>
export type CancelAdminRentalInput = z.infer<typeof cancelAdminRentalSchema>
export type AdminLateFeeTypeInput = z.infer<typeof adminLateFeeTypeSchema>
export type VoidAdminLateFeeInput = z.infer<typeof voidAdminLateFeeSchema>
export type EditAdminRentalExtensionInput = z.infer<typeof editAdminRentalExtensionSchema>
export type UpdateWaiverInviteScheduleInput = z.infer<typeof updateWaiverInviteScheduleSchema>
export type RescheduleOwnRentalInput = z.infer<typeof rescheduleOwnRentalSchema>
export type RentalQuoteQuery = z.infer<typeof rentalQuoteQuerySchema>
export type AdminRentalQuoteQuery = z.infer<typeof adminRentalQuoteSchema>
