import { describe, expect, it } from 'vitest'
import { rentalReminderEmail } from '../../utils/email-templates'
import { customerNotificationHref, notificationDedupeKey } from '../../utils/notification'

describe('notifications', () => {
  it('links a booking notification to the customer rental page', () => {
    expect(customerNotificationHref({ rentalCode: 'JRY-20261015-00026' })).toBe('/rentals/JRY-20261015-00026')
    expect(customerNotificationHref({ rentalUuid: 'not-a-code' })).toBeNull()
  })

  it('builds a stable reminder key', () => {
    expect(notificationDedupeKey(['rental.reminder.return', 'abc', '2026-12-23', '2026-12-24']))
      .toBe('rental.reminder.return:abc:2026-12-23:2026-12-24')
  })

  it('warns that a late return incurs a late fee', () => {
    const reminder = rentalReminderEmail({
      type: 'return',
      customerName: 'Ana',
      rentalCode: 'JRY-20261015-00026',
      startsOn: '2026-10-16',
      endsOn: '2026-10-18',
      returnAt: '2026-10-18T02:00:00.000Z',
      rentalUrl: 'https://jryrentals.online/rentals/JRY-20261015-00026',
    })
    const today = rentalReminderEmail({
      type: 'returnToday',
      customerName: 'Ana',
      rentalCode: 'JRY-20261015-00026',
      startsOn: '2026-10-16',
      endsOn: '2026-10-18',
      returnAt: '2026-10-18T02:00:00.000Z',
      rentalUrl: 'https://jryrentals.online/rentals/JRY-20261015-00026',
    })
    const late = rentalReminderEmail({
      type: 'late',
      customerName: 'Ana',
      rentalCode: 'JRY-20261015-00026',
      startsOn: '2026-10-16',
      endsOn: '2026-10-18',
      returnAt: '2026-10-18T02:00:00.000Z',
      rentalUrl: 'https://jryrentals.online/rentals/JRY-20261015-00026',
    })

    expect(reminder.html).toContain('late fee will apply')
    expect(today.subject).toContain('Return today')
    expect(today.html).toContain('late fee will apply')
    expect(late.subject).toContain('Late return')
    expect(late.html).toContain('A late fee applies')
  })
})
