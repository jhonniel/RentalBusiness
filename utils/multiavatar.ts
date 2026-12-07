import multiavatar from '@multiavatar/multiavatar/esm'

/** Stable seed for Multiavatar — prefer public uuid, then email, then name. */
export function multiavatarSeed(input: {
  uuid?: string | null
  email?: string | null
  firstName?: string | null
  lastName?: string | null
} | string | null | undefined) {
  if (typeof input === 'string') {
    return input.trim() || 'guest'
  }
  const uuid = input?.uuid?.trim()
  if (uuid) {
    return uuid
  }
  const email = input?.email?.trim().toLowerCase()
  if (email) {
    return email
  }
  const name = [input?.firstName, input?.lastName].filter(Boolean).join(' ').trim()
  return name || 'guest'
}

/** Raw SVG markup for a Multiavatar identicon. */
export function multiavatarSvg(seed: string, withoutEnvironment = false) {
  return multiavatar(multiavatarSeed(seed), withoutEnvironment) as string
}

/** Data-URL usable in <img src> without v-html. */
export function multiavatarDataUrl(seed: string, withoutEnvironment = false) {
  const svg = multiavatarSvg(seed, withoutEnvironment)
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
