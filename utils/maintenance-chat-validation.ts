import { z } from 'zod'
import { MAINTENANCE_CHAT_CONTENT_MAX, MAINTENANCE_CHAT_USER_MAX } from './chat-security'

export const maintenanceChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1, 'Add a message.').max(MAINTENANCE_CHAT_CONTENT_MAX),
}).strict().refine(message => message.role !== 'user' || message.content.length <= MAINTENANCE_CHAT_USER_MAX, {
  message: 'Keep your message shorter.',
  path: ['content'],
})

export const maintenanceChatInputSchema = z.object({
  messages: z.array(maintenanceChatMessageSchema).min(1).max(12),
}).strict().refine(value => value.messages.at(-1)?.role === 'user', {
  message: 'The last message must come from the visitor.',
  path: ['messages'],
})

export type MaintenanceChatInput = z.infer<typeof maintenanceChatInputSchema>
