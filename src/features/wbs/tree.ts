import { WorkspaceError } from '../../lib/errors'
import { MAX_DEPTH } from './model'
import type { WbsItem } from './model'

export type TreeRow = {
  item: WbsItem
  code: string
  depth: number
  archived: boolean
  archivedAncestorId: string | null
}

export type VisibleTreeRow = TreeRow & {
  hasChildren: boolean
  viewParentId: string | null
  viewDepth: number
}

export function buildTree(items: WbsItem[]): TreeRow[] {
  const byParent = new Map<string | null, WbsItem[]>()
  for (const item of items) {
    const siblings = byParent.get(item.parent_id)
    if (siblings) siblings.push(item)
    else byParent.set(item.parent_id, [item])
  }

  const rows: TreeRow[] = []
  function visit(parent: TreeRow | null) {
    const siblings = byParent.get(parent?.item.id ?? null) ?? []
    siblings.sort((left, right) => left.position - right.position)

    for (const item of siblings) {
      const segment = String(item.position + 1).padStart(2, '0')
      const archivedAncestorId = parent?.item.archived_at
        ? parent.item.id
        : (parent?.archivedAncestorId ?? null)
      const row: TreeRow = {
        item,
        code: parent ? `${parent.code}.${segment}` : segment,
        depth: (parent?.depth ?? 0) + 1,
        archived: Boolean(item.archived_at || archivedAncestorId),
        archivedAncestorId,
      }
      rows.push(row)
      visit(row)
    }
  }
  visit(null)
  return rows
}

export function getTreeView(rows: TreeRow[], archived: boolean) {
  const branchIds = new Set<string>()
  const depths = new Map<string, number>()
  const view = rows
    .filter((row) => row.archived === archived)
    .map((row) => {
      const viewParentId = archived && !row.archivedAncestorId ? null : row.item.parent_id
      if (viewParentId) branchIds.add(viewParentId)
      const viewDepth = (viewParentId ? (depths.get(viewParentId) ?? 0) : 0) + 1
      depths.set(row.item.id, viewDepth)
      return { ...row, viewParentId, viewDepth }
    })

  return {
    branchIds,
    rows: view.map((row) => ({ ...row, hasChildren: branchIds.has(row.item.id) })),
  }
}

export function visibleRows(rows: VisibleTreeRow[], expanded: ReadonlySet<string> | null) {
  if (!expanded) return rows

  const visible = new Set<string>()
  return rows.filter((row) => {
    const parentId = row.viewParentId
    if (parentId && (!visible.has(parentId) || !expanded.has(parentId))) return false
    visible.add(row.item.id)
    return true
  })
}

export function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es').trim()
}

export function searchTree(rows: VisibleTreeRow[], query: string) {
  const term = normalizeSearch(query)
  if (!term) return null

  const matches = new Set(
    rows
      .filter(({ item, code }) =>
        [item.name, code, item.description].some((value) => normalizeSearch(value).includes(term)),
      )
      .map(({ item }) => item.id),
  )
  const ancestors = new Set<string>()
  for (let index = rows.length - 1; index >= 0; index--) {
    const { item, viewParentId } = rows[index]!
    if (viewParentId && (matches.has(item.id) || ancestors.has(item.id)))
      ancestors.add(viewParentId)
  }
  return {
    matches,
    rows: rows
      .filter(({ item }) => matches.has(item.id) || ancestors.has(item.id))
      .map((row) => ({ ...row, hasChildren: ancestors.has(row.item.id) })),
  }
}

export function nextPosition(
  items: Pick<WbsItem, 'parent_id' | 'position'>[],
  parentId: string | null,
) {
  return items.reduce(
    (next, item) => (item.parent_id === parentId ? Math.max(next, item.position + 1) : next),
    0,
  )
}

export function assertActiveParent(tree: TreeRow[], parentId: string | null, creating = false) {
  if (parentId === null) return
  const parent = tree.find((row) => row.item.id === parentId)
  if (!parent) throw new WorkspaceError('invalid_parent')
  if (parent.archived) throw new WorkspaceError('parent_archived')
  if (creating && parent.depth >= MAX_DEPTH) throw new WorkspaceError('invalid_depth')
}
