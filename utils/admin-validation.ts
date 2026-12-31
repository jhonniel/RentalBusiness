import { z } from 'zod'
import { ADMIN_RENTAL_GROUPS, CALENDAR_RENTAL_STATUSES, RENTAL_STATUSES } from './constants'

export const adminRentalListQuerySchema = z.object({
  status: z.enum(RENTAL_STATUSES).optional(),
  group: z.enum(ADMIN_RENTAL_GROUPS).optional(),
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
}).strict()

export const profileUuidSchema = z.string().uuid('Choose a customer.')

export const linkCustomerCommissionerSchema = z.object({
  commissionerUuid: z.string().uuid('Choose a commissioner.').or(z.literal('')),
}).strict()

export const adminCustomerListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict()

export const adminAuditListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  entity: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict()

export const adminPriceHistoryListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  productUuid: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict()

export const adminCalendarQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  status: z.enum(CALENDAR_RENTAL_STATUSES).optional(),
}).strict()

export const commissionerCalendarQuerySchema = adminCalendarQuerySchema

export const adminSalesChartQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month as YYYY-MM.').optional(),
  year: z.string().regex(/^\d{4}$/, 'Choose a year as YYYY.').optional(),
}).strict().refine(query => !(query.month && query.year), {
  message: 'Choose a month or a year.',
})

export const adminCalendarFindQuerySchema = z.object({
  code: z.string()
    .trim()
    .toUpperCase()
    .min(3, 'Type at least 3 characters of the booking ID.')
    .max(40)
    .regex(/^[A-Z0-9-]+$/, 'Booking IDs use letters, numbers, and dashes.'),
}).strict()

export const notificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict()
