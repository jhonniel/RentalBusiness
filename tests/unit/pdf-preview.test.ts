import { describe, expect, it } from 'vitest'
import { createPdfObjectUrl, needsExternalPdfViewer } from '../../utils/pdf-preview'

describe('pdf preview helpers', () => {
  it('marks iOS and Android browsers as needing an external PDF viewer', () => {
    expect(needsExternalPdfViewer('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true)
    expect(needsExternalPdfViewer('Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)')).toBe(true)
    expect(needsExternalPdfViewer('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36')).toBe(true)
    expect(needsExternalPdfViewer('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 5)).toBe(true)
    expect(needsExternalPdfViewer('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36', 0)).toBe(false)
    expect(needsExternalPdfViewer('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0')).toBe(false)
  })

  it('builds a PDF object URL from a blob', () => {
    const url = createPdfObjectUrl(new Blob(['%PDF'], { type: 'application/octet-stream' }))
    expect(url.startsWith('blob:')).toBe(true)
    URL.revokeObjectURL(url)
  })
})
