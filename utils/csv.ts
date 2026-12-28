function escapeCsvValue(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value)
  // Spreadsheets run cells that start with these characters as formulas.
  if (typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(text) && !/^[-+]?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`
  }
  return text
}

export function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [
    headers.map(escapeCsvValue).join(','),
    ...rows.map(row => row.map(escapeCsvValue).join(',')),
  ]
  return `${lines.join('\n')}\n`
}
