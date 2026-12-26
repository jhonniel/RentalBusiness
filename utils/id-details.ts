import { calendarDateInZone } from './datetime'

export const IDENTITY_DETAILS_SETUP_MESSAGE
  = 'Paste supabase/migrations/20261226120000_identity_details.sql in Supabase to show ID details.'

export interface IdentityIdDetails {
  name: string | null
  age: number | null
  birthday: string | null
  address: string | null
  idNumber: string | null
}

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

const STOP_LABEL = /^(last name|surname|first name|given name|middle name|name|date of birth|birth ?date|birthday|dob|address|sex|gender|nationality|civil status|blood type|expiry|expiration|date issued|issued|id no|id number|license no|passport)\b/i

export function ageFromBirthday(birthday: string, today = calendarDateInZone()) {
  const born = splitDate(birthday)
  const now = splitDate(today)
  if (!born || !now) {
    return null
  }

  let age = now.year - born.year
  if (now.month < born.month || (now.month === born.month && now.day < born.day)) {
    age -= 1
  }

  return age >= 0 && age <= 120 ? age : null
}

export function parseIdentityIdDetails(text: string, today = calendarDateInZone()): IdentityIdDetails {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  const birthday = findBirthday(lines, today)
  return {
    name: findName(lines),
    age: birthday ? ageFromBirthday(birthday, today) : null,
    birthday,
    address: findAddress(lines),
    idNumber: findIdNumber(lines, text),
  }
}

function findName(lines: string[]) {
  const last = labeledValue(lines, /^(last name|surname|apelyido)\b/i)
  const first = labeledValue(lines, /^(first name|given names?|given name)\b/i)
  const middle = labeledValue(lines, /^(middle name|middle initial)\b/i)
  if (first || last) {
    return cleanName([first, middle, last].filter(Boolean).join(' '))
  }

  const full = labeledValue(lines, /^(full name|name)\b/i)
  return full ? cleanName(full) : null
}

function findBirthday(lines: string[], today: string) {
  for (const line of lines) {
    if (!/(date of birth|birth ?date|birthday|\bdob\b|kapanganakan)/i.test(line)) {
      continue
    }
    const parsed = parseDateToken(line)
    if (parsed && isPlausibleBirthday(parsed, today)) {
      return parsed
    }
  }

  const candidates = lines
    .flatMap(line => dateTokens(line))
    .filter(value => isPlausibleBirthday(value, today))
    .sort()

  return candidates[0] ?? null
}

function findAddress(lines: string[]) {
  const start = lines.findIndex(line => /^(address|tirahan|residence)\b/i.test(line))
  if (start < 0) {
    return null
  }

  const parts: string[] = []
  const first = labeledValue([lines[start] ?? ''], /^(address|tirahan|residence)\b/i)
  if (first) {
    parts.push(first)
  }

  for (let i = start + 1; i < lines.length && parts.join(' ').length < 180; i += 1) {
    const line = lines[i] ?? ''
    if (STOP_LABEL.test(line) || parseDateToken(line)) {
      break
    }
    parts.push(line)
  }

  const address = parts.join(', ').replace(/\s+,/g, ',').trim()
  return address.length >= 6 ? address : null
}

function findIdNumber(lines: string[], text: string) {
  const labeled = labeledValue(
    lines,
    /^(id(?:\s*(?:no|number|#))?|license(?:\s*no)?|passport(?:\s*no)?|crn|pcn|umid|philsys(?:\s*card)?(?:\s*number)?)\b/i,
  )
  if (labeled && /[A-Z0-9]/i.test(labeled)) {
    return cleanIdNumber(labeled)
  }

  const pcn = text.match(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/)
  if (pcn) {
    return cleanIdNumber(pcn[0])
  }

  const license = text.match(/\b[A-Z]\d{2}-\d{2}-\d{6}\b/i)
  return license ? cleanIdNumber(license[0]) : null
}

function labeledValue(lines: string[], label: RegExp) {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (!label.test(line)) {
      continue
    }
    const sameLine = line.replace(label, '').replace(/^[\s:.#-]+/, '').trim()
    if (sameLine && !STOP_LABEL.test(sameLine)) {
      return sameLine
    }
    const next = lines[i + 1] ?? ''
    if (next && !STOP_LABEL.test(next)) {
      return next
    }
  }
  return null
}

function parseDateToken(value: string) {
  return dateTokens(value)[0] ?? null
}

function dateTokens(value: string) {
  const found: string[] = []
  const named = value.matchAll(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\b|\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/g)
  for (const match of named) {
    const day = Number(match[1] || match[5])
    const month = MONTHS[(match[2] || match[4] || '').toLowerCase()]
    const year = Number(match[3] || match[6])
    const iso = toIsoDate(year, month, day)
    if (iso) {
      found.push(iso)
    }
  }

  const numeric = value.matchAll(/\b(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})\b|\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)
  for (const match of numeric) {
    if (match[1]) {
      const iso = toIsoDate(Number(match[1]), Number(match[2]), Number(match[3]))
      if (iso) {
        found.push(iso)
      }
      continue
    }

    const first = Number(match[4])
    const second = Number(match[5])
    const year = Number(match[6])
    const iso = first > 12
      ? toIsoDate(year, second, first)
      : second > 12
        ? toIsoDate(year, first, second)
        : toIsoDate(year, first, second) || toIsoDate(year, second, first)
    if (iso) {
      found.push(iso)
    }
  }

  return found
}

function toIsoDate(year: number, month: number | undefined, day: number) {
  if (!month || year < 1900 || year > 2100 || day < 1 || day > 31 || month < 1 || month > 12) {
    return null
  }
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function isPlausibleBirthday(birthday: string, today: string) {
  const age = ageFromBirthday(birthday, today)
  return age !== null && age >= 15 && age <= 100
}

function cleanName(value: string) {
  const name = value.replace(/[^A-Za-zÑñ .'-]/g, ' ').replace(/\s+/g, ' ').trim()
  return name.length >= 3 ? name : null
}

function cleanIdNumber(value: string) {
  const id = value.replace(/\s+/g, '').toUpperCase()
  return id.length >= 5 ? id : null
}

function splitDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) {
    return null
  }
  return { year, month, day }
}
