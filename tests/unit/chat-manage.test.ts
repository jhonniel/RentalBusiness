import { describe, expect, it } from 'vitest'
import {
  CHAT_CANCEL_CONFIRM,
  CHAT_UPDATE_CONFIRM,
  chatCancelAskReply,
  chatUpdateAskConfirmReply,
  chatUpdateRange,
  parseChatManageIntent,
  parseChatPickupTime,
  parsePendingChatCancel,
  parsePendingChatUpdate,
} from '../../utils/chat-manage'

const rental = {
  code: 'JRY-20261217-51753',
  status: 'draft' as const,
  startsOn: '2026-12-20',
  endsOn: '2026-12-22',
  pickupTime: '13:00',
  items: [{ product: { name: 'Starlink Mini' } }],
}

describe('chat booking manage', () => {
  it('reads cancel and date-change requests for an existing booking', () => {
    expect(parseChatManageIntent('Cancel my booking').kind).toBe('cancel')
    expect(parseChatManageIntent('I don\'t want to proceed').kind).toBe('stop')
    expect(parseChatManageIntent('Please cancel JRY-20261217-51753')).toEqual({
      kind: 'cancel',
      code: 'JRY-20261217-51753',
    })
    expect(parseChatManageIntent('Change my booking dates to Friday').kind).toBe('update')
    expect(parseChatManageIntent('How do I book?').kind).toBe('none')
  })

  it('confirms or declines only after the matching confirmation prompt', () => {
    const cancelAsk = chatCancelAskReply(rental)
    expect(parsePendingChatCancel(cancelAsk)).toBe(rental.code)
    expect(parseChatManageIntent(CHAT_CANCEL_CONFIRM, cancelAsk).kind).toBe('confirm-cancel')
    expect(parseChatManageIntent('yes', cancelAsk).kind).toBe('confirm-cancel')
    expect(parseChatManageIntent('no, keep it', cancelAsk).kind).toBe('decline')
    expect(parseChatManageIntent('yes', 'Which kit would you like to book?').kind).toBe('none')

    const updateAsk = chatUpdateAskConfirmReply(rental, {
      startsOn: '2026-12-24',
      endsOn: '2026-12-26',
      pickupTime: '14:00',
      days: 2,
      totalAmount: 1200,
      depositAmount: 1000,
    })
    expect(parsePendingChatUpdate(updateAsk)).toEqual({
      code: rental.code,
      startsOn: '2026-12-24',
      pickupTime: '14:00',
      endsOn: '2026-12-26',
    })
    expect(parseChatManageIntent(CHAT_UPDATE_CONFIRM, updateAsk).kind).toBe('confirm-update')
  })

  it('keeps a named pickup time and fills a missing return date', () => {
    expect(parseChatPickupTime('move pickup to 2:00 PM')).toBe('14:00')
    expect(parseChatPickupTime('tomorrow')).toBeNull()
    expect(chatUpdateRange({
      startsOn: '2026-12-24',
      endsOn: null,
      days: 3,
      bookingStartsOn: '2026-12-20',
      bookingEndsOn: '2026-12-22',
    })).toEqual({ startsOn: '2026-12-24', endsOn: '2026-12-27' })
  })
})
