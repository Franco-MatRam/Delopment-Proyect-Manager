function csvCell(value: string | number) {
  const text = String(value)
  // Treat spreadsheet formula starters as text, also after whitespace/control characters.
  const safe = /^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function encodeCsv(headers: string[], rows: (string | number)[][]) {
  return (
    '\uFEFF' + [headers, ...rows].map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n'
  )
}
