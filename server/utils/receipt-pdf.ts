import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import sharp from 'sharp'
import type { ReceiptSnapshot } from '../../types/receipt'
import {
  APP_NAME,
  BUSINESS_ADDRESS,
  BUSINESS_EMAIL,
  FACEBOOK_URL,
  INSTAGRAM_URL,
  RECEIPT_RECEIVED_BY,
  WEBSITE_URL,
} from '../../utils/constants'
import { formatMoney } from '../../utils/currency'
import { formatBusinessDate } from '../../utils/datetime'
import { RECEIPT_PURPOSE_LABELS, receiptAddonItems, receiptBookingWindow, receiptItemSaleOriginal, receiptKitItems } from '../../utils/receipt'
import { sanitizeWaiverPdfText, wrapWaiverPdfLines } from './waiver-pdf'

/** ISO A4 in PDF points. */
export const RECEIPT_A4_PAGE_WIDTH = 595.28
export const RECEIPT_A4_PAGE_HEIGHT = 841.89
const MARGIN_X = 45
const MARGIN_Y = 40
const FONT_SIZE = 10
const MUTED = rgb(0.35, 0.32, 0.3)
const INK = rgb(0.11, 0.1, 0.09)

function pdfMoney(amount: number, currency: string) {
  return sanitizeWaiverPdfText(formatMoney(amount, currency))
}

function pngBytesFromDataUrl(value?: string | null) {
  if (!value?.startsWith('data:image/png;base64,')) {
    return null
  }
  try {
    return Buffer.from(value.slice('data:image/png;base64,'.length), 'base64')
  }
  catch {
    return null
  }
}

/** Drop near-white pixels so signature ink can sit over the printed name. */
async function transparentSignaturePng(bytes: Buffer) {
  const { data, info } = await sharp(bytes, { limitInputPixels: 16_000_000 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i] ?? 0
    const g = data[i + 1] ?? 0
    const b = data[i + 2] ?? 0
    if (r > 240 && g > 240 && b > 240) {
      data[i + 3] = 0
    }
  }

  return sharp(data, {
    raw: {
      width: info.width,
      height: info.height,
      channels: 4,
    },
  }).png().toBuffer()
}

export function receiptPdfFilename(receiptNumber: string) {
  const slug = receiptNumber.trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  return `${slug || 'jry-receipt'}-A4.pdf`
}

/** Builds the A4 acknowledgement receipt PDF used as the email attachment. */
export async function buildReceiptPdf(snapshot: ReceiptSnapshot, _siteUrl?: string) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  const bold = await document.embedFont(StandardFonts.HelveticaBold)
  let page = document.addPage([RECEIPT_A4_PAGE_WIDTH, RECEIPT_A4_PAGE_HEIGHT])
  let y = RECEIPT_A4_PAGE_HEIGHT - MARGIN_Y
  const contentWidth = RECEIPT_A4_PAGE_WIDTH - MARGIN_X * 2
  const colGap = 24
  const colWidth = (contentWidth - colGap) / 2
  const website = WEBSITE_URL
  const websiteLabel = website.replace(/^https?:\/\//, '')
  const facebookLabel = FACEBOOK_URL.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
  const instagramLabel = INSTAGRAM_URL.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
  const businessName = snapshot.business.name || APP_NAME
  const purpose = snapshot.purpose ?? 'booking'
  const purposeLabel = snapshot.description || RECEIPT_PURPOSE_LABELS[purpose]
  const bookingWindow = receiptBookingWindow({ snapshot: snapshot.rental })
  const rentedDays = bookingWindow.days

  const ensureSpace = (height: number) => {
    if (y - height < MARGIN_Y) {
      page = document.addPage([RECEIPT_A4_PAGE_WIDTH, RECEIPT_A4_PAGE_HEIGHT])
      y = RECEIPT_A4_PAGE_HEIGHT - MARGIN_Y
    }
  }

  const drawCentered = (text: string, options?: { size?: number, weight?: 'regular' | 'bold', color?: ReturnType<typeof rgb>, gap?: number }) => {
    const size = options?.size ?? FONT_SIZE
    const face = options?.weight === 'bold' ? bold : font
    const color = options?.color ?? INK
    const lines = wrapWaiverPdfLines(text, value => face.widthOfTextAtSize(value, size), contentWidth)
    for (const line of lines) {
      ensureSpace(size + 4)
      if (line) {
        const width = face.widthOfTextAtSize(line, size)
        page.drawText(line, {
          x: MARGIN_X + (contentWidth - width) / 2,
          y: y - size,
          size,
          font: face,
          color,
        })
      }
      y -= options?.gap ?? size + 4
    }
  }

  const drawLeft = (text: string, options?: { size?: number, weight?: 'regular' | 'bold', color?: ReturnType<typeof rgb>, gap?: number, x?: number, maxWidth?: number }) => {
    const size = options?.size ?? FONT_SIZE
    const face = options?.weight === 'bold' ? bold : font
    const color = options?.color ?? INK
    const x = options?.x ?? MARGIN_X
    const maxWidth = options?.maxWidth ?? contentWidth
    const lines = wrapWaiverPdfLines(text, value => face.widthOfTextAtSize(value, size), maxWidth)
    for (const line of lines) {
      ensureSpace(size + 4)
      if (line) {
        page.drawText(line, {
          x,
          y: y - size,
          size,
          font: face,
          color,
        })
      }
      y -= options?.gap ?? size + 4
    }
  }

  const drawRow = (left: string, right: string, options?: { weight?: 'regular' | 'bold' }) => {
    const size = FONT_SIZE
    const face = options?.weight === 'bold' ? bold : font
    ensureSpace(size + 8)
    const rightWidth = face.widthOfTextAtSize(right, size)
    const leftMax = contentWidth - rightWidth - 12
    const leftLines = wrapWaiverPdfLines(left, value => face.widthOfTextAtSize(value, size), leftMax)
    const startY = y
    leftLines.forEach((line, index) => {
      ensureSpace(size + 4)
      page.drawText(line, {
        x: MARGIN_X,
        y: y - size,
        size,
        font: face,
        color: INK,
      })
      if (index < leftLines.length - 1) {
        y -= size + 3
      }
    })
    page.drawText(right, {
      x: MARGIN_X + contentWidth - rightWidth,
      y: startY - size,
      size,
      font: face,
      color: INK,
    })
    y -= size + 8
  }

  const drawSaleKitRow = (prefix: string, original: number | null, detail: string, right: string) => {
    if (original == null) {
      drawRow(`${prefix}${detail ? `  ${detail}` : ''}`, right)
      return
    }
    const size = FONT_SIZE
    ensureSpace(size + 8)
    const rightWidth = font.widthOfTextAtSize(right, size)
    const startY = y
    const baseline = y - size
    let x = MARGIN_X
    page.drawText(prefix, { x, y: baseline, size, font, color: INK })
    x += font.widthOfTextAtSize(`${prefix}  `, size)
    const originalText = pdfMoney(original, snapshot.currency)
    const originalWidth = font.widthOfTextAtSize(originalText, size)
    page.drawText(originalText, { x, y: baseline, size, font, color: MUTED })
    page.drawLine({
      start: { x, y: baseline + size * 0.35 },
      end: { x: x + originalWidth, y: baseline + size * 0.35 },
      thickness: 0.7,
      color: MUTED,
    })
    x += originalWidth + font.widthOfTextAtSize(' ', size)
    const rest = sanitizeWaiverPdfText(detail)
    const restWidth = font.widthOfTextAtSize(rest, size)
    const limit = MARGIN_X + contentWidth - rightWidth - 12
    if (rest && x + restWidth > limit) {
      y -= size + 3
      page.drawText(rest, { x: MARGIN_X, y: y - size, size, font, color: INK })
    }
    else if (rest) {
      page.drawText(rest, { x, y: baseline, size, font, color: INK })
    }
    page.drawText(right, {
      x: MARGIN_X + contentWidth - rightWidth,
      y: startY - size,
      size,
      font,
      color: INK,
    })
    y -= size + 8
  }

  const drawRule = () => {
    ensureSpace(12)
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: MARGIN_X + contentWidth, y },
      thickness: 0.8,
      color: rgb(0.8, 0.78, 0.75),
    })
    y -= 14
  }

  // Header
  drawCentered(businessName, { size: 14, weight: 'bold', gap: 14 })
  if (snapshot.business.address || BUSINESS_ADDRESS) {
    drawCentered(snapshot.business.address || BUSINESS_ADDRESS, { size: 9, color: MUTED, gap: 12 })
  }
  const contact = [
    snapshot.business.email || BUSINESS_EMAIL,
    snapshot.business.phone,
  ].filter(Boolean).join(' · ')
  if (contact) {
    drawCentered(contact, { size: 9, color: MUTED, gap: 14 })
  }
  drawRule()

  drawCentered('Acknowledgement Receipt', { size: 14, weight: 'bold', gap: 14 })
  drawCentered(snapshot.receiptNumber, { size: 10, weight: 'bold', gap: 12 })
  drawCentered(purposeLabel, { size: 9, color: MUTED, gap: 12 })
  drawCentered(`Issued ${formatBusinessDate(snapshot.issuedAt)}`, { size: 9, color: MUTED, gap: 18 })

  // Meta grid (2 columns)
  const pickup = formatBusinessDate(bookingWindow.startsOn)
  const returned = formatBusinessDate(bookingWindow.endsOn)
  const paid = snapshot.payment.paidAt
    ? `${snapshot.payment.provider} · ${formatBusinessDate(snapshot.payment.paidAt)}`
    : `${snapshot.payment.provider} · Paid`
  const meta: Array<[string, string]> = [
    ['Rental', snapshot.rental.code],
    ['Customer', snapshot.customer.name],
    ['Pickup', pickup],
    ['Return', returned],
    ['Payment', paid],
    ['Received by', snapshot.receivedBy || RECEIPT_RECEIVED_BY],
  ]

  let receivedByNameBaseline: { x: number, y: number } | null = null

  for (let index = 0; index < meta.length; index += 2) {
    const left = meta[index]
    const right = meta[index + 1]
    ensureSpace(44)
    const rowTop = y
    let rowBottom = rowTop - 36
    if (left) {
      page.drawText(left[0], {
        x: MARGIN_X,
        y: rowTop - 9,
        size: 8,
        font,
        color: MUTED,
      })
      const leftLines = wrapWaiverPdfLines(left[1], value => bold.widthOfTextAtSize(value, 10), colWidth)
      let valueY = rowTop - 22
      for (const line of leftLines) {
        page.drawText(line, {
          x: MARGIN_X,
          y: valueY,
          size: 10,
          font: bold,
          color: INK,
        })
        valueY -= 12
      }
      rowBottom = Math.min(rowBottom, valueY)
    }
    if (right) {
      const rightX = MARGIN_X + colWidth + colGap
      page.drawText(right[0], {
        x: rightX,
        y: rowTop - 9,
        size: 8,
        font,
        color: MUTED,
      })
      const rightLines = wrapWaiverPdfLines(right[1], value => bold.widthOfTextAtSize(value, 10), colWidth)
      let valueY = rowTop - 22
      if (right[0] === 'Received by' && rightLines[0]) {
        receivedByNameBaseline = { x: rightX, y: valueY }
      }
      for (const line of rightLines) {
        page.drawText(line, {
          x: rightX,
          y: valueY,
          size: 10,
          font: bold,
          color: INK,
        })
        valueY -= 12
      }
      rowBottom = Math.min(rowBottom, valueY)
    }
    y = rowBottom - 10
  }

  // Overlay transparent signature ink on the Received by name.
  const signatureBytes = pngBytesFromDataUrl(snapshot.receivedBySignature)
  if (signatureBytes?.length && receivedByNameBaseline) {
    try {
      const prepared = await transparentSignaturePng(signatureBytes)
      const image = await document.embedPng(prepared)
      const maxWidth = 150
      const maxHeight = 42
      const scale = Math.min(maxWidth / image.width, maxHeight / image.height, 1)
      const width = image.width * scale
      const height = image.height * scale
      page.drawImage(image, {
        x: receivedByNameBaseline.x,
        y: receivedByNameBaseline.y - 6,
        width,
        height,
      })
    }
    catch {
      // Signature is optional on the PDF attachment.
    }
  }

  drawRule()

  // Line items
  if (purpose === 'booking') {
    for (const item of receiptKitItems(snapshot)) {
      const detail = item.lineTotal > 0
        ? (item.billingUnit === 'hour' && item.billedHours
            ? `${pdfMoney(item.hourlyPrice ?? 0, snapshot.currency)} / hour x ${item.billedHours} hour${item.billedHours === 1 ? '' : 's'}`
            : `${pdfMoney(item.dailyPrice, snapshot.currency)} / day x ${rentedDays} day${rentedDays === 1 ? '' : 's'}`)
        : ''
      drawLeft(item.name, { weight: 'bold', gap: 12 })
      drawSaleKitRow(
        `Qty ${item.quantity}`,
        detail ? receiptItemSaleOriginal(item) : null,
        detail,
        item.lineTotal > 0 ? pdfMoney(item.lineTotal, snapshot.currency) : '',
      )
    }
    const addons = receiptAddonItems(snapshot)
    if (addons.length) {
      y -= 4
      drawLeft('Add-ons', { size: 8, color: MUTED, gap: 12 })
      for (const item of addons) {
        drawLeft(item.name, { weight: 'bold', gap: 12 })
        drawRow(`Qty ${item.quantity}`, item.lineTotal > 0 ? pdfMoney(item.lineTotal, snapshot.currency) : '')
      }
    }
  }
  else {
    drawRow(purposeLabel, pdfMoney(snapshot.amounts.paidAmount, snapshot.currency), { weight: 'bold' })
    const names = [...receiptKitItems(snapshot), ...receiptAddonItems(snapshot)].map(item => item.name).join(', ')
    if (names) {
      drawLeft(names, { size: 9, color: MUTED, gap: 14 })
    }
  }

  drawRule()
  drawRow('Total paid', pdfMoney(snapshot.amounts.paidAmount, snapshot.currency), { weight: 'bold' })
  drawLeft(`Deposit hold ${pdfMoney(snapshot.amounts.depositAmount, snapshot.currency)}`, { size: 9, color: MUTED, gap: 18 })

  drawRule()
  drawCentered(`Thank you for renting with ${businessName}!`, { size: 11, weight: 'bold', gap: 14 })
  drawCentered('We appreciate your trust and look forward to serving you again.', { size: 9, color: MUTED, gap: 14 })
  drawCentered(websiteLabel, { size: 9, gap: 12 })
  drawCentered(facebookLabel, { size: 9, gap: 12 })
  drawCentered(instagramLabel, { size: 9, gap: 12 })
  if (snapshot.business.email || BUSINESS_EMAIL) {
    drawCentered(snapshot.business.email || BUSINESS_EMAIL, { size: 9, gap: 12 })
  }
  drawCentered('Keep this receipt for your records.', { size: 8, color: MUTED, gap: 12 })

  const bytes = await document.save()
  return {
    filename: receiptPdfFilename(snapshot.receiptNumber),
    bytes: Buffer.from(bytes),
    contentType: 'application/pdf' as const,
  }
}
