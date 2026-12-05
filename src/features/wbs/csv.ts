import { indexTable } from './table-view'
import type { TreeRow } from './tree'

const headers = [
  'Código WBS',
  'Nombre',
  'Nivel',
  'Código del elemento superior',
  'Nombre del elemento superior',
  'Ruta jerárquica',
  'Descripción',
  'Entregable',
  'Criterios de aceptación',
  'Cantidad de hijos directos',
  'Estado de archivado',
  'Fecha de creación',
  'Fecha de modificación',
]

function csvCell(value: string | number) {
  const text = String(value)
  // Treat spreadsheet formula starters as text, also after whitespace/control characters.
  const safe = /^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function makeWbsCsv(tree: TreeRow[], rows: TreeRow[]) {
  const { byId, childCounts } = indexTable(tree)
  const lines = rows.map((row) => {
    const { item } = row
    const parent = item.parent_id ? byId.get(item.parent_id) : undefined
    const names = [item.name]
    let ancestor = parent
    while (ancestor) {
      names.unshift(ancestor.item.name)
      ancestor = ancestor.item.parent_id ? byId.get(ancestor.item.parent_id) : undefined
    }
    return [
      row.code,
      item.name,
      row.depth,
      parent?.code ?? '',
      parent?.item.name ?? '',
      names.join(' / '),
      item.description,
      item.deliverable,
      item.acceptance_notes,
      childCounts.get(item.id) ?? 0,
      row.archived ? 'Archivado' : 'Activo',
      item.created_at,
      item.updated_at,
    ]
  })
  return (
    '\uFEFF' + [headers, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n'
  )
}
