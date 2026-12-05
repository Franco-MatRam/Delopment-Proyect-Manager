import { z } from 'zod'
import { WorkspaceError } from '../../lib/errors'
import type { ErrorCode } from '../../lib/errors'
import { itemNameSchema, MAX_DEPTH, MAX_NAME_LENGTH } from './model'
import type { WbsItem } from './model'
import { nextPosition } from './tree'
import type { TreeRow } from './tree'

const revisionSchema = z.object({ itemId: z.uuid(), expectedVersion: z.int().positive() })
const uniqueItems = (items: { itemId: string }[]) =>
  new Set(items.map(({ itemId }) => itemId)).size === items.length
const copySchema = revisionSchema.extend({ newId: z.uuid(), name: itemNameSchema })
const destinationSchema = z.discriminatedUnion('placement', [
  z.object({ placement: z.literal('root') }),
  z.object({ placement: z.enum(['before', 'inside', 'after']), anchor: revisionSchema }),
])
const batchFields = {
  projectId: z.uuid(),
  targets: z.array(revisionSchema).min(1).refine(uniqueItems),
}

export const wbsBatchSchema = z.discriminatedUnion('kind', [
  z.object({ ...batchFields, kind: z.literal('move'), destination: destinationSchema }),
  z.object({
    ...batchFields,
    kind: z.literal('duplicate'),
    copies: z
      .array(copySchema)
      .min(1)
      .refine(uniqueItems)
      .refine((copies) => {
        const sources = new Set(copies.map(({ itemId }) => itemId))
        const ids = new Set(copies.map(({ newId }) => newId))
        return ids.size === copies.length && copies.every(({ newId }) => !sources.has(newId))
      }),
  }),
  z.object({ ...batchFields, kind: z.enum(['archive', 'restore']) }),
])

export type WbsBatch = z.infer<typeof wbsBatchSchema>
export type MoveDestination = z.infer<typeof destinationSchema>
type ItemRevision = z.infer<typeof revisionSchema>

export const deleteBranchSchema = z.object({
  ...batchFields,
  rootId: z.uuid(),
  code: z.string().regex(/^\d+(\.\d+){0,3}$/),
})
export type DeleteBranch = z.infer<typeof deleteBranchSchema>
export type ReservedPosition = { parent_id: string | null; position: number }

export function itemRevision(item: WbsItem): ItemRevision {
  return { itemId: item.id, expectedVersion: item.version }
}

// The tree is in pre-order, so a selected ancestor always takes precedence over a child.
export function branchRows(tree: TreeRow[], ids: ReadonlySet<string>) {
  const rootsById = new Map<string, TreeRow>()
  const result: { row: TreeRow; root: TreeRow }[] = []
  for (const row of tree) {
    const parentId = row.item.parent_id
    const ancestor = parentId ? rootsById.get(parentId) : undefined
    const root = ancestor ?? (ids.has(row.item.id) ? row : undefined)
    if (root) {
      rootsById.set(row.item.id, root)
      result.push({ row, root })
    }
  }
  return result
}

export function selectionRoots(tree: TreeRow[], ids: ReadonlySet<string>) {
  return branchRows(tree, ids).flatMap(({ row, root }) => (row === root ? [row] : []))
}

export function checkRevisions(tree: TreeRow[], revisions: ItemRevision[]) {
  const versions = new Map(tree.map(({ item }) => [item.id, item.version]))
  if (revisions.some(({ itemId, expectedVersion }) => versions.get(itemId) !== expectedVersion)) {
    throw new WorkspaceError('conflict')
  }
}

export function archiveProblem(roots: TreeRow[], restore: boolean): ErrorCode | null {
  if (roots.some((row) => row.archivedAncestorId)) return 'parent_archived'
  if (roots.some((row) => row.archived !== restore)) return 'conflict'
  return null
}

export function moveCheck(tree: TreeRow[], roots: TreeRow[]) {
  const byId = new Map(tree.map((row) => [row.item.id, row]))
  const branch = branchRows(tree, new Set(roots.map(({ item }) => item.id)))
  const movingBranch = new Set(branch.map(({ row }) => row.item.id))
  const height = branch.reduce((max, { row, root }) => Math.max(max, row.depth - root.depth + 1), 0)
  const includesArchived = roots.some((row) => row.archived)

  return (destination: MoveDestination): ErrorCode | null => {
    if (includesArchived) return 'item_archived'
    if (destination.placement === 'root') return null
    const anchor = byId.get(destination.anchor.itemId)
    if (!anchor) return 'invalid_parent'
    if (anchor.item.version !== destination.anchor.expectedVersion) return 'conflict'
    if (movingBranch.has(anchor.item.id)) return 'invalid_cycle'
    if (anchor.archived) return 'parent_archived'
    const parentDepth = destination.placement === 'inside' ? anchor.depth : anchor.depth - 1
    return parentDepth + height > MAX_DEPTH ? 'invalid_depth' : null
  }
}

export function moveChanges(
  tree: TreeRow[],
  roots: TreeRow[],
  destination: MoveDestination,
  reserved: ReservedPosition[] = [],
) {
  const problem = moveCheck(tree, roots)(destination)
  if (problem) throw new WorkspaceError(problem)
  const anchor =
    destination.placement === 'root'
      ? undefined
      : tree.find(({ item }) => item.id === destination.anchor.itemId)?.item
  const parentId = destination.placement === 'inside' ? anchor!.id : (anchor?.parent_id ?? null)
  const affectedParents = new Set([parentId, ...roots.map(({ item }) => item.parent_id)])
  const movingIds = new Set(roots.map(({ item }) => item.id))
  const siblings = new Map<string | null, WbsItem[]>(Array.from(affectedParents, (id) => [id, []]))
  for (const { item } of tree) {
    if (!movingIds.has(item.id)) siblings.get(item.parent_id)?.push(item)
  }
  const destinationSiblings = siblings.get(parentId)!
  const anchorIndex = destinationSiblings.findIndex(({ id }) => id === anchor?.id)
  const insertion =
    anchorIndex < 0
      ? destinationSiblings.length
      : anchorIndex + Number(destination.placement === 'after')
  destinationSiblings.splice(insertion, 0, ...roots.map(({ item }) => item))

  return Array.from(siblings).flatMap(([parent_id, items]) => {
    const blocked = new Set(
      reserved.filter((slot) => slot.parent_id === parent_id).map((slot) => slot.position),
    )
    let next = 0
    return items.flatMap((item) => {
      while (blocked.has(next)) next++
      const position = next++
      return item.parent_id === parent_id && item.position === position
        ? []
        : [{ item, parent_id, position }]
    })
  })
}

export function prepareCopies(
  tree: TreeRow[],
  ids: ReadonlySet<string>,
  newId = () => crypto.randomUUID(),
) {
  const suffix = ' (copia)'
  return branchRows(tree, ids).map(({ row }) => {
    const prefix = row.item.name
      .slice(0, MAX_NAME_LENGTH - suffix.length)
      .replace(/[\uD800-\uDBFF]$/u, '')
      .trimEnd()
    return { ...itemRevision(row.item), newId: newId(), name: prefix + suffix }
  })
}

export function copyBranches(
  tree: TreeRow[],
  roots: TreeRow[],
  copies: z.infer<typeof copySchema>[],
  actorId: string,
  now: string,
  reserved: ReservedPosition[] = [],
) {
  if (roots.some((row) => row.archived)) throw new WorkspaceError('item_archived')
  const bySource = new Map(copies.map((copy) => [copy.itemId, copy]))
  const movingIds = new Set(roots.map(({ item }) => item.id))
  const branch = branchRows(tree, movingIds)
  checkRevisions(tree, copies)
  if (branch.length !== copies.length || branch.some(({ row }) => !bySource.has(row.item.id))) {
    throw new WorkspaceError('conflict')
  }

  const slots = [...tree.map(({ item }) => item), ...reserved]
  const nextByParent = new Map<string | null, number>()
  return branch.map(({ row, root }): WbsItem => {
    const { item } = row
    const { newId: id, name } = bySource.get(item.id)!
    let parent_id = item.parent_id
    let position = item.position
    if (row === root) {
      position = nextByParent.get(parent_id) ?? nextPosition(slots, parent_id)
      nextByParent.set(parent_id, position + 1)
    } else {
      parent_id = bySource.get(parent_id!)!.newId
    }
    return {
      ...item,
      id,
      name,
      parent_id,
      position,
      created_by: actorId,
      created_at: now,
      updated_at: now,
      version: 1,
    }
  })
}
