export function downloadFile(content: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function datedFilename(projectName: string, label: string, extension: 'json' | 'csv') {
  const slug = projectName
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 70)
  return (
    (slug || 'proyecto') +
    '-' +
    label +
    '-' +
    new Date().toISOString().slice(0, 10) +
    '.' +
    extension
  )
}
