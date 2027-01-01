import { z } from 'zod'

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required.')
  .email('Enter a valid email address.')
  .max(254)

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(72, 'Password must be 72 characters or fewer.')

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').max(256, 'Password is too long.'),
}).strict()

export const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  email: emailSchema,
  password: passwordSchema,
  confirmPassword: z.string().min(1, 'Confirm your password.'),
  termsAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Agree to the Terms & Conditions to create an account.' }),
  }),
  privacyAcknowledged: z.literal(true, {
    errorMap: () => ({ message: 'Acknowledge the Privacy Policy to create an account.' }),
  }),
  marketingOptIn: z.boolean().optional().default(false),
  referralCode: z.string().trim().max(40).optional().or(z.literal('')),
}).strict().refine(data => data.password === data.confirmPassword, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
})

export const registerAccountSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  email: emailSchema,
  password: passwordSchema,
  termsAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Agree to the Terms & Conditions to create an account.' }),
  }),
  privacyAcknowledged: z.literal(true, {
    errorMap: () => ({ message: 'Acknowledge the Privacy Policy to create an account.' }),
  }),
  marketingOptIn: z.boolean().optional().default(false),
  next: z.string().trim().max(500).optional(),
}).strict()

export const forgotPasswordSchema = z.object({
  email: emailSchema,
}).strict()

export const resendConfirmationSchema = z.object({
  email: emailSchema,
  next: z.string().trim().max(500).optional(),
}).strict()

export const resetPasswordSchema = z.object({
  password: passwordSchema,
  confirmPassword: z.string().min(1, 'Confirm your password.'),
}).strict().refine(data => data.password === data.confirmPassword, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
})

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(256, 'Password is too long.'),
  password: passwordSchema,
  confirmPassword: z.string().min(1, 'Confirm your password.'),
}).strict().refine(data => data.password === data.confirmPassword, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
}).refine(data => data.password !== data.currentPassword, {
  message: 'Choose a different password.',
  path: ['password'],
})

export const updateProfileSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  marketingOptIn: z.boolean().optional(),
  privacyAcknowledged: z.boolean().optional(),
  termsAccepted: z.boolean().optional(),
}).strict()

export const acceptPoliciesSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  termsAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Agree to the Terms & Conditions to continue.' }),
  }),
  privacyAcknowledged: z.literal(true, {
    errorMap: () => ({ message: 'Acknowledge the Privacy Policy to continue.' }),
  }),
  marketingOptIn: z.boolean().optional().default(false),
}).strict()

export type RegisterAccountInput = z.infer<typeof registerAccountSchema>
export type LoginInput = z.infer<typeof loginSchema>
export type AcceptPoliciesInput = z.infer<typeof acceptPoliciesSchema>
export type RegisterInput = z.infer<typeof registerSchema>
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>

const FIELD_LABELS: Record<string, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  phone: 'Mobile number',
  email: 'Email',
  password: 'Password',
  currentPassword: 'Current password',
  startsOn: 'Pickup date',
  endsOn: 'Return date',
  pickupTime: 'Pickup time',
  hours: 'Hours',
  quantity: 'Units',
  productSlug: 'Equipment',
  productUuid: 'Equipment',
  notes: 'Notes',
  name: 'Name',
  hourlyPrice: 'Hourly rate',
  hourlyLess: 'Less per hour',
  hourlyLessHours: 'Hours off',
  hourlyLessMinHours: 'Minimum hours',
  dailyPrice: 'Daily rate',
  categoryUuid: 'Category',
}

export function namedFieldMessage(key: string, message: string) {
  const label = FIELD_LABELS[key]
  if (!label || message.toLowerCase().includes(label.toLowerCase())) {
    return message
  }
  if (/^invalid input:/i.test(message) || message === 'Required') {
    return `${label} is required.`
  }
  return `${label}: ${message}`
}

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {}

  for (const issue of error.issues) {
    const key = issue.path[0]
    if (typeof key === 'string' && !result[key]) {
      result[key] = namedFieldMessage(key, issue.message)
    }
  }

  return result
}

export function fieldErrorSummary(error: z.ZodError) {
  const messages = Object.values(fieldErrors(error))
  return messages.length ? messages.join(' ') : 'Please check the submitted information.'
}
