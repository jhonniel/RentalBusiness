import { describe, expect, it } from 'vitest'
import { createCommissionerRentalSchema } from '../../utils/rental-validation'
import { toCommissionerAssignedDevice, toCommissionerRental } from '../../utils/commissioner-rental'
import type { PublicRental } from '../../types/rental'
import type { PublicRegisteredDevice } from '../../types/registered-device'

const rental = {
  uuid: '11111111-1111-4111-8111-111111111111',
  code: 'JRY-20261230-12345',
  identity: {
    submittedAt: '2026-12-30T00:00:00.000Z',
    governmentIdUrl: 'https://example.test/id',
    selfieUrl: 'https://example.test/selfie',
  },
  customer: {
    uuid: '22222222-2222-4222-8222-222222222222',
    firstName: 'Ana',
    lastName: 'Cruz',
    email: 'ana@example.test',
    phone: '09170000000',
  },
  waiver: {
    uuid: '33333333-3333-4333-8333-333333333333',
    signerName: 'Ana Cruz',
    signerEmail: 'ana@example.test',
    signerPhone: '09170000000',
    acceptedAt: '2026-12-30T00:00:00.000Z',
    privacyPolicyVersion: null,
    termsVersion: null,
    version: { uuid: '44444444-4444-4444-8444-444444444444', version: '1', title: 'Waiver', body: 'Body' },
  },
  lateFee: {
    uuid: null,
    type: 'schedule',
    status: 'due',
    amount: 300,
    hoursLate: 4,
    daysLate: 0,
    asOf: '2026-12-30T08:00:00.000Z',
    returnAt: '2026-12-30T04:00:00.000Z',
    dailyRent: 1000,
    customAmount: null,
    paidAt: null,
    voidedAt: null,
    voidReason: null,
    available: true,
  },
} as PublicRental

describe('commissioner rental payload', () => {
  it('keeps waiver and ID status and drops photos, emails, and signer contact', () => {
    const next = toCommissionerRental(rental)
    expect(next.identity).toEqual({
      submittedAt: '2026-12-30T00:00:00.000Z',
      governmentIdUrl: null,
      selfieUrl: null,
    })
    expect(next.customer?.email).toBeUndefined()
    expect(next.customer?.phone).toBe('09170000000')
    expect(next.waiver?.signerEmail).toBeNull()
    expect(next.waiver?.signerPhone).toBeNull()
    expect(next.waiver?.signerName).toBe('Ana Cruz')
    expect(next.lateFee?.amount).toBe(300)
    expect(next.lateFee?.status).toBe('due')
  })

  it('keeps the client email on a booking detail payload', () => {
    const next = toCommissionerRental(rental, { includeClientContact: true })
    expect(next.customer?.email).toBe('ana@example.test')
    expect(next.customer?.phone).toBe('09170000000')
    expect(next.identity?.governmentIdUrl).toBeNull()
  })

  it('drops bag and Wi-Fi secrets from an assigned device', () => {
    const device = {
      uuid: '55555555-5555-4555-8555-555555555555',
      assetCode: 'SL-1',
      serialNumber: 'SN1',
      status: 'available',
      bagPin: '1234',
      wifiPassword: 'secret',
      product: { uuid: '66666666-6666-4666-8666-666666666666', name: 'Starlink Mini' },
      assignment: { uuid: '77777777-7777-4777-8777-777777777777', assignedAt: '2026-12-30T00:00:00.000Z' },
    } as PublicRegisteredDevice

    expect(toCommissionerAssignedDevice(device)).toEqual({
      uuid: device.uuid,
      assetCode: 'SL-1',
      serialNumber: 'SN1',
      status: 'available',
      product: { uuid: device.product.uuid, name: 'Starlink Mini' },
      assignment: { uuid: device.assignment?.uuid, assignedAt: '2026-12-30T00:00:00.000Z' },
    })
  })
})

describe('commissioner new booking body', () => {
  it('accepts an own client, hourly hours, and add-on lines', () => {
    const parsed = createCommissionerRentalSchema.parse({
      productUuid: '11111111-1111-4111-8111-111111111111',
      startsOn: '2099-01-02',
      endsOn: '2099-01-02',
      pickupTime: '10:00',
      quantity: 1,
      hours: 3,
      customerUuid: '22222222-2222-4222-8222-222222222222',
      addons: [{ uuid: '33333333-3333-4333-8333-333333333333', quantity: 1 }],
    })

    expect(parsed.hours).toBe(3)
    expect(parsed.customerUuid).toBe('22222222-2222-4222-8222-222222222222')
    expect(parsed.addons).toEqual([{ uuid: '33333333-3333-4333-8333-333333333333', quantity: 1 }])
  })
})
