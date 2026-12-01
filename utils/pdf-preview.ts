export function createPdfObjectUrl(data: Blob) {
  const pdf = data.type === 'application/pdf'
    ? data
    : new Blob([data], { type: 'application/pdf' })
  return URL.createObjectURL(pdf)
}

/**
 * iOS Safari and most Android browsers do not render PDF blob URLs inside iframes.
 * Those clients need Open / Download instead of an embedded preview.
 */
export function needsExternalPdfViewer(
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  maxTouchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints,
) {
  if (!userAgent) {
    return false
  }
  if (/iP(hone|od|ad)/i.test(userAgent)) {
    return true
  }
  // iPadOS can report as Macintosh while still using the mobile PDF viewer rules.
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) {
    return true
  }
  return /Android/i.test(userAgent)
}
