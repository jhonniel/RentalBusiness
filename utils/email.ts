export const EMAIL_TEMPLATES = {
  RECEIPT_ISSUED: 'receipt.issued',
  RECEIPT_COPY: 'receipt.copy',
  RENTAL_REMINDER_PICKUP: 'rental.reminder.pickup',
  RENTAL_REMINDER_RETURN: 'rental.reminder.return',
  RENTAL_REMINDER_RETURN_TODAY: 'rental.reminder.return.today',
  RENTAL_REMINDER_LATE: 'rental.reminder.late',
  AUTH_SIGNUP_CONFIRM: 'auth.signup.confirm',
  AUTH_PASSWORD_RESET: 'auth.password.reset',
  RENTAL_SUBMITTED: 'rental.submitted',
  RENTAL_RECEIVED: 'rental.received',
  RENTAL_CONFIRMED: 'rental.confirmed',
  RENTAL_WAIVER_INVITE: 'rental.waiver.invite',
  CHAT_BOOKING_ACCESS: 'chat.booking.access',
  RENTAL_FEEDBACK_REQUEST: 'rental.feedback.request',
  RENTAL_THANK_YOU: 'rental.thank_you',
  FEEDBACK_REWARD: 'rental.feedback.reward',
  DATABASE_BACKUP: 'database.backup',
} as const

export type EmailTemplate = (typeof EMAIL_TEMPLATES)[keyof typeof EMAIL_TEMPLATES]

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}
