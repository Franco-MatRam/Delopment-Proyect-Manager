import { describe, expect, it } from 'vitest'
import { createDemoSeed, demoFocusId } from '../src/lib/demo/seed'
import {
  assertActiveParent,
  buildTree,
  getTreeView,
  nextPosition,
  visibleRows,
} from '../src/features/wbs/tree'

describe('WBS tree rules', () => {
  it('assigns position-based codes independent of input order and keeps the item identity', () => {
    const rows = buildTree(createDemoSeed().items.reverse())
    const target = rows.find((row) => row.item.id === demoFocusId)
    expect(target).toMatchObject({ code: '01.01.02.01', depth: 4, archived: false })

    const item = createDemoSeed().items.find((entry) => entry.id === demoFocusId)!
    const renamed = createDemoSeed().items.map((entry) =>
      entry.id === item.id ? { ...entry, name: 'Nombre distinto', position: 4 } : entry,
    )
    const result = buildTree(renamed).find((row) => row.item.id === item.id)
    expect(result).toMatchObject({
      code: '01.01.02.05',
      item: { id: item.id, name: 'Nombre distinto' },
    })
  })

  it('derives archive visibility without changing the descendants or their codes', () => {
    const { items } = createDemoSeed()
    const child = items.find((item) => item.id === demoFocusId)!
    const parent = items.find((item) => item.id === child.parent_id)!
    child.archived_at = child.updated_at
    parent.archived_at = parent.updated_at
    const archive = getTreeView(buildTree(items), true)
    expect(archive.rows).toHaveLength(3)
    expect(archive.rows[0]).toMatchObject({ item: { id: parent.id }, viewDepth: 1 })
    expect(archive.rows[1]).toMatchObject({
      item: { id: child.id },
      viewDepth: 2,
      archivedAncestorId: parent.id,
    })
    expect(visibleRows(archive.rows, new Set())).toHaveLength(1)

    parent.archived_at = null
    const restored = buildTree(items)
    expect(restored.find((row) => row.item.id === child.id)).toMatchObject({
      archived: true,
      archivedAncestorId: null,
      code: '01.01.02.01',
    })
    expect(nextPosition(items, parent.id)).toBe(2)
  })

  it('rejects missing, archived, and maximum-depth parents', () => {
    const { items } = createDemoSeed()
    const tree = buildTree(items)
    expect(() => assertActiveParent(tree, 'another-project', true)).toThrow(
      'El elemento superior no existe',
    )
    expect(() => assertActiveParent(tree, demoFocusId, true)).toThrow('cuatro niveles')
    const first = items[0]!
    first.archived_at = first.updated_at
    expect(() => assertActiveParent(buildTree(items), items[1]!.id, true)).toThrow(
      'Restaura primero',
    )
  })
})
