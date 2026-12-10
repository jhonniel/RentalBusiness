import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import type { ReceiptSnapshot } from '../../types/receipt'
import {
  buildReceiptPdf,
  RECEIPT_A4_PAGE_HEIGHT,
  RECEIPT_A4_PAGE_WIDTH,
  receiptPdfFilename,
} from '../../server/utils/receipt-pdf'

const snapshot: ReceiptSnapshot = {
  receiptNumber: 'RCP-20260913-00001',
  issuedAt: '2026-09-13T00:00:00.000Z',
  currency: 'PHP',
  purpose: 'booking',
  rental: {
    uuid: '11111111-1111-4111-8111-111111111111',
    code: 'LUM-20260913-00001',
    startsOn: '2026-09-13',
    endsOn: '2026-09-14',
  },
  customer: {
    name: 'Ana Guest',
    email: 'ana@example.com',
  },
  business: {
    name: 'JRY Rentals',
    email: 'jryrentals@gmail.com',
    phone: null,
    address: 'Davao City, Philippines',
  },
  items: [{
    name: 'Sony A7 IV',
    sku: 'CAM-A7IV',
    quantity: 1,
    dailyPrice: 2500,
    lineTotal: 2500,
  }],
  amounts: {
    subtotal: 2500,
    depositAmount: 10000,
    totalAmount: 12500,
    paidAmount: 2500,
  },
  payment: {
    uuid: '22222222-2222-4222-8222-222222222222',
    provider: 'shop',
    paidAt: '2026-09-13T01:00:00.000Z',
  },
  receivedBy: 'Jhonniel Ygay',
}

describe('receipt PDF', () => {
  it('names the file as an A4 receipt', () => {
    expect(receiptPdfFilename('RCP-20260913-00001')).toBe('RCP-20260913-00001-A4.pdf')
  })

  it('builds an A4 PDF when a kit line was charged the sale price', async () => {
    const pdf = await buildReceiptPdf({
      ...snapshot,
      items: [{
        name: 'Starlink Mini',
        sku: 'STL-MINI',
        quantity: 1,
        dailyPrice: 599,
        originalDailyPrice: 1000,
        lineTotal: 1797,
      }],
    }, 'https://jryrentals.online')
    expect(pdf.bytes.subarray(0, 4).toString('utf8')).toBe('%PDF')
    expect(pdf.bytes.length).toBeGreaterThan(500)
  })

  it('builds an A4 PDF buffer for email attachment', async () => {
    const pdf = await buildReceiptPdf(snapshot, 'https://jryrentals.online')
    expect(pdf.filename).toBe('RCP-20260913-00001-A4.pdf')
    expect(pdf.contentType).toBe('application/pdf')
    expect(pdf.bytes.subarray(0, 4).toString('utf8')).toBe('%PDF')
    expect(pdf.bytes.length).toBeGreaterThan(500)

    const document = await PDFDocument.load(pdf.bytes)
    const page = document.getPage(0)
    const { width, height } = page.getSize()
    expect(width).toBeCloseTo(RECEIPT_A4_PAGE_WIDTH, 1)
    expect(height).toBeCloseTo(RECEIPT_A4_PAGE_HEIGHT, 1)
  })
})
