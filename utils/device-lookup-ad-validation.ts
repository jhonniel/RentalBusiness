import { z } from 'zod'

export const deviceLookupAdInputSchema = z.object({
  title: z.string().trim().max(120, 'Keep the title under 120 characters.').default(''),
  subtitle: z.string().trim().max(240, 'Keep the subtitle under 240 characters.').nullable().optional().default(null),
  linkUrl: z.union([
    z.literal(''),
    z.string().trim().url('Enter a full link starting with https://').max(500)
      .refine(value => /^https?:\/\//i.test(value), 'Links must start with http:// or https://.'),
  ]).nullable().optional().transform(value => (!value ? null : value)),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
}).strict()

export type DeviceLookupAdInput = z.infer<typeof deviceLookupAdInputSchema>
