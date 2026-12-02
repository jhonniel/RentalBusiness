import { z } from 'zod'

export const GOAL_SETTING_KEY = 'sales_goal'
export const DEFAULT_GOAL_BUFFER_RATE = 0.15

export interface GoalSettings {
  /** Extra profit cushion on top of break-even / history (0–1). */
  bufferRate: number
  /** When true, use manualSalesGoal instead of the auto forecast. */
  useManualGoal: boolean
  /** Fixed PHP sales target for the month when useManualGoal is on. */
  manualSalesGoal: number | null
}

export const DEFAULT_GOAL_SETTINGS: GoalSettings = {
  bufferRate: DEFAULT_GOAL_BUFFER_RATE,
  useManualGoal: false,
  manualSalesGoal: null,
}

export const goalSettingsSchema = z.object({
  bufferRate: z.number().min(0).max(1),
  useManualGoal: z.boolean(),
  manualSalesGoal: z.number().min(0).nullable(),
}).strict().superRefine((value, ctx) => {
  if (value.useManualGoal && (value.manualSalesGoal == null || value.manualSalesGoal <= 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Enter a sales goal in pesos.',
      path: ['manualSalesGoal'],
    })
  }
})

export type GoalSettingsInput = z.infer<typeof goalSettingsSchema>

export function readGoalSettings(value: unknown): GoalSettings {
  const parsed = goalSettingsSchema.safeParse(value)
  if (!parsed.success) {
    return { ...DEFAULT_GOAL_SETTINGS }
  }
  return {
    bufferRate: parsed.data.bufferRate,
    useManualGoal: parsed.data.useManualGoal,
    manualSalesGoal: parsed.data.manualSalesGoal,
  }
}

export function bufferRatePercent(bufferRate: number) {
  return Math.round(bufferRate * 1000) / 10
}
