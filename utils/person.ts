/** Display label for a person when first/last name may be empty (e.g. Google OAuth). */
export function personDisplayName(person: {
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  walkIn?: boolean
}, fallback = 'No name yet') {
  const name = `${person.firstName || ''} ${person.lastName || ''}`.trim()
  if (name) {
    return name
  }
  if (person.walkIn) {
    return 'Walk-in customer'
  }
  return person.email?.trim() || fallback
}

/** Public display: keep first and last letter of each word, asterisk the middle. */
export function maskPersonName(name: string, fallback = 'Customer') {
  const trimmed = name.trim().replace(/\s+/g, ' ')
  if (!trimmed) {
    return fallback
  }
  return trimmed.split(' ').map((part) => {
    if (part.length <= 1) {
      return `${part}*`
    }
    if (part.length === 2) {
      return `${part[0]}*`
    }
    return `${part[0]}${'*'.repeat(part.length - 2)}${part[part.length - 1]}`
  }).join(' ')
}
