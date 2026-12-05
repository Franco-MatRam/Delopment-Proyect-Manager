import type { TreeRow, VisibleTreeRow } from './tree'
import type { TableColumn } from './view-preferences'

export const documentationFilters = [
  ['description', 'Sin descripción'],
  ['deliverable', 'Sin entregable'],
  ['acceptance_notes', 'Sin criterios de aceptación'],
] as const
export type DocumentationField = (typeof documentationFilters)[number][0]

export type TableFilters = {
  level: number | null
  branchId: string | null
  missing: DocumentationField[]
}
export const emptyTableFilters: TableFilters = { level: null, branchId: null, missing: [] }

export type TableSort = { column: TableColumn; direction: 'ascending' | 'descending' } | null
export type TableRow = VisibleTreeRow & {
  parent: TreeRow | undefined
  childCount: number
  treeIndex: number
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true })
export const modifiedDateFormat = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'short',
  timeStyle: 'short',
})

export function indexTable(tree: TreeRow[]) {
  const byId = new Map<string, TreeRow>()
  const childCounts = new Map<string, number>()
  for (const row of tree) {
    const { id, parent_id: parentId } = row.item
    byId.set(id, row)
    if (parentId) childCounts.set(parentId, (childCounts.get(parentId) ?? 0) + 1)
  }
  return {
    byId,
    childCounts,
    branches: tree.filter(({ item }) => childCounts.has(item.id)),
  }
}

function sortValue(row: TableRow, column: TableColumn): string | number {
  switch (column) {
    case 'code':
      return row.treeIndex
    case 'level':
      return row.depth
    case 'parent':
      return row.parent?.item.name ?? ''
    case 'children':
      return row.childCount
    case 'updatedAt':
      return Date.parse(row.item.updated_at)
    default:
      return row.item[column]
  }
}

export function projectTableRows(
  rows: VisibleTreeRow[],
  index: ReturnType<typeof indexTable>,
  matches: ReadonlySet<string> | undefined,
  filters: TableFilters,
  sort: TableSort,
) {
  function inBranch(row: TreeRow, branchId: string) {
    let current: TreeRow | undefined = row
    while (current) {
      if (current.item.id === branchId) return true
      current = current.item.parent_id ? index.byId.get(current.item.parent_id) : undefined
    }
    return false
  }

  const displayed: TableRow[] = []
  rows.forEach((row, treeIndex) => {
    const { item, depth } = row
    if (
      (matches && !matches.has(item.id)) ||
      (filters.level !== null && depth !== filters.level) ||
      (filters.branchId && !inBranch(row, filters.branchId)) ||
      filters.missing.some((field) => item[field].trim())
    )
      return
    displayed.push({
      ...row,
      treeIndex,
      parent: item.parent_id ? index.byId.get(item.parent_id) : undefined,
      childCount: index.childCounts.get(item.id) ?? 0,
    })
  })
  if (!sort) return displayed

  const direction = sort.direction === 'ascending' ? 1 : -1
  return displayed.sort((left, right) => {
    const a = sortValue(left, sort.column)
    const b = sortValue(right, sort.column)
    const order =
      typeof a === 'number' && typeof b === 'number'
        ? a - b
        : collator.compare(String(a), String(b))
    return direction * order || left.treeIndex - right.treeIndex
  })
}

export function nextTableSort(current: TableSort, column: TableColumn): TableSort {
  if (current?.column !== column) return { column, direction: 'ascending' }
  return current.direction === 'ascending' ? { column, direction: 'descending' } : null
}
