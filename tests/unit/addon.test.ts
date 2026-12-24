import { describe, expect, it } from 'vitest'
import { expandAddonSelections, groupAddonOffers, groupAddonQuoteLines, quoteAddonLine, sumAddonQuoteLines, toPublicAddon } from '../../utils/addon'
import { addonBindSchema, addonInputSchema, adminRentalAddonsField, rentalAddonsField } from '../../utils/addon-validation'

describe('quoteAddonLine', () => {
  it('charges a flat fee for the booking', () => {
    expect(quoteAddonLine({ unitPrice: 100, quantity: 1 })).toEqual({
      unitPrice: 100,
      quantity: 1,
      lineTotal: 100,
    })
    expect(quoteAddonLine({ unitPrice: 150, quantity: 1 })).toEqual({
      unitPrice: 150,
      quantity: 1,
      lineTotal: 150,
    })
  })
})

describe('addon helpers', () => {
  it('maps stock and available counts', () => {
    expect(toPublicAddon({
      uuid: '11111111-1111-1111-1111-111111111111',
      name: 'Battery',
      description: '',
      unit_price: 200,
      quantity: 5,
      bookable: true,
      status: 'active',
      held_quantity: 2,
      updated_at: null,
    })).toMatchObject({
      available: 3,
      heldQuantity: 2,
      bookable: true,
      imageUrl: null,
    })
    expect(toPublicAddon({
      uuid: '11111111-1111-1111-1111-111111111111',
      name: 'Battery',
      description: '',
      unit_price: 200,
      quantity: 5,
      bookable: true,
      status: 'active',
      image_storage_path: '11111111-1111-1111-1111-111111111111/a.jpg',
      held_quantity: 0,
      updated_at: null,
    }, 'https://example.supabase.co')).toMatchObject({
      imageUrl: 'https://example.supabase.co/storage/v1/object/public/addon-images/11111111-1111-1111-1111-111111111111/a.jpg',
    })
  })

  it('sums quote lines', () => {
    expect(sumAddonQuoteLines([
      { uuid: 'a', name: 'A', quantity: 1, unitPrice: 100, lineTotal: 100, available: 1 },
      { uuid: 'b', name: 'B', quantity: 2, unitPrice: 50, lineTotal: 200, available: 2 },
    ])).toBe(300)
  })
})

describe('addon validation', () => {
  it('accepts add-on input', () => {
    expect(addonInputSchema.parse({
      name: 'Tripod',
      unitPrice: 100,
      quantity: 3,
      bookable: true,
    })).toMatchObject({ name: 'Tripod', unitPrice: 100, quantity: 3, bookable: true })
  })

  it('accepts empty add-on selections', () => {
    expect(rentalAddonsField.parse(undefined)).toEqual([])
  })

  it('rejects binding an add-on to itself', () => {
    const uuid = '11111111-1111-4111-8111-111111111111'
    expect(addonBindSchema.safeParse({ addonUuid: uuid, boundAddonUuid: uuid }).success).toBe(false)
    expect(addonBindSchema.parse({
      addonUuid: uuid,
      boundAddonUuid: '22222222-2222-4222-8222-222222222222',
    })).toMatchObject({ addonUuid: uuid })
  })

  it('groups a bound pair and expands one selected member to both', () => {
    const battery = {
      uuid: '11111111-1111-4111-8111-111111111111',
      name: 'Battery',
      description: '',
      unitPrice: 200,
      available: 2,
      bookable: true,
      imageUrl: null,
      boundAddonUuid: '22222222-2222-4222-8222-222222222222',
    }
    const tripod = {
      uuid: '22222222-2222-4222-8222-222222222222',
      name: 'Tripod',
      description: '',
      unitPrice: 150,
      available: 1,
      bookable: true,
      imageUrl: null,
      boundAddonUuid: battery.uuid,
    }
    expect(groupAddonOffers([battery, tripod])).toMatchObject([{
      members: [{ name: 'Battery' }, { name: 'Tripod' }],
      unitPrice: 350,
      available: 1,
      bookable: true,
    }])
    expect(expandAddonSelections(
      [{ uuid: battery.uuid, quantity: 1 }],
      new Map([[battery.uuid, tripod.uuid], [tripod.uuid, battery.uuid]]),
    ).map(item => item.uuid).sort()).toEqual([battery.uuid, tripod.uuid].sort())
    expect(expandAddonSelections(
      [{ uuid: battery.uuid, quantity: 1 }],
      new Map([[battery.uuid, tripod.uuid], [tripod.uuid, battery.uuid]]),
      [battery.uuid],
    )).toEqual([{ uuid: battery.uuid, quantity: 1 }])
    expect(groupAddonQuoteLines([
      { uuid: battery.uuid, name: 'Battery', quantity: 1, unitPrice: 200, lineTotal: 200, available: 2, boundAddonUuid: tripod.uuid },
      { uuid: tripod.uuid, name: 'Tripod', quantity: 1, unitPrice: 150, lineTotal: 150, available: 1, boundAddonUuid: battery.uuid },
    ])).toEqual([{
      key: [battery.uuid, tripod.uuid].sort().join(':'),
      name: 'Battery + Tripod',
      lineTotal: 350,
    }])
  })

  it('lets admin selections waive a catalog fee and rejects that field on customer lines', () => {
    const uuid = '11111111-1111-4111-8111-111111111111'
    expect(adminRentalAddonsField.parse([{ uuid, quantity: 1, complimentary: true }])).toEqual([
      { uuid, quantity: 1, complimentary: true },
    ])
    expect(rentalAddonsField.safeParse([{ uuid, quantity: 1, complimentary: true }]).success).toBe(false)
    expect(quoteAddonLine({ unitPrice: 0, quantity: 1 })).toEqual({
      unitPrice: 0,
      quantity: 1,
      lineTotal: 0,
    })
  })
})
