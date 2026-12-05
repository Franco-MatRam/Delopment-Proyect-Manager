import { describe, expect, it } from 'vitest'
import {
  archiveProblem,
  copyBranches,
  itemRevision,
  moveChanges,
  moveCheck,
  prepareCopies,
  selectionRoots,
  wbsBatchSchema,
} from '../src/features/wbs/batch'
import { MAX_NAME_LENGTH } from '../src/features/wbs/model'
import { changeSelection } from '../src/features/wbs/selection'
import { buildTree, getTreeView, searchTree, visibleRows } from '../src/features/wbs/tree'
import { createDemoSeed, demoActorId, demoFocusId } from '../src/lib/demo/seed'

function demo() {
  const items = createDemoSeed().items
  const tree = buildTree(items)
  const row = (name: string) => tree.find(({ item }) => item.name === name)!
  return { items, tree, row }
}

describe('WBS batch rules', () => {
  it('moves a branch, recalculates both groups of codes, and never rewrites its descendants', () => {
    const { items, tree, row } = demo()
    const source = row('Modelo de datos')
    const target = row('Prototipo de interfaz')
    const child = row('Esquema de la base de datos').item
    const changes = moveChanges(tree, [source], {
      placement: 'inside',
      anchor: itemRevision(target.item),
    })
    expect(changes).toEqual([{ item: source.item, parent_id: target.item.id, position: 0 }])
    const moved = buildTree(
      items.map((item) =>
        item.id === source.item.id ? { ...item, parent_id: target.item.id, position: 0 } : item,
      ),
    )
    expect(moved.find(({ item }) => item.id === child.id)).toMatchObject({
      item: child,
      code: '01.02.01.01',
    })
  })

  it('normalizes a collective move in tree order and keeps archived siblings in positional order', () => {
    const { items, row } = demo()
    const inspection = row('Evaluación técnica').item
    inspection.archived_at = inspection.updated_at
    const tree = buildTree(items)
    const supplies = row('Prototipo de interfaz').item
    const facility = row('Arquitectura de la aplicación').item
    const staffing = row('Requisitos funcionales').item
    const roots = selectionRoots(
      tree,
      new Set([staffing.id, supplies.id, facility.id, demoFocusId]),
    )
    expect(roots.map(({ item }) => item.id)).toEqual([facility.id, supplies.id, staffing.id])
    const rootsOnly = selectionRoots(tree, new Set([staffing.id, supplies.id]))
    const toRoot = moveChanges(tree, rootsOnly, { placement: 'root' })
    expect(toRoot.map(({ item, position }) => [item.id, position])).toEqual([
      [supplies.id, 4],
      [staffing.id, 5],
    ])

    const inside = moveChanges(tree, [row('Prototipo de interfaz')], {
      placement: 'inside',
      anchor: itemRevision(facility),
    })
    // The archived sibling still occupies a position when appending to its parent.
    expect(inside).toContainEqual({ item: supplies, parent_id: facility.id, position: 2 })
    expect(inside.some(({ item }) => item.id === inspection.id)).toBe(false)
  })

  it('rejects cyclic, too-deep, archived and cross-project destinations', () => {
    const { tree, row } = demo()
    const source = row('Modelo de datos')
    const check = moveCheck(tree, [source])
    expect(
      check({ placement: 'before', anchor: itemRevision(row('Esquema de la base de datos').item) }),
    ).toBe('invalid_cycle')
    expect(
      check({ placement: 'inside', anchor: itemRevision(row('Evaluación técnica').item) }),
    ).toBe('invalid_depth')
    expect(
      check({ placement: 'inside', anchor: { itemId: crypto.randomUUID(), expectedVersion: 1 } }),
    ).toBe('invalid_parent')
    const target = row('Prototipo de interfaz')
    expect(
      moveCheck(
        tree.map((entry) => (entry === target ? { ...entry, archived: true } : entry)),
        [source],
      )({ placement: 'inside', anchor: itemRevision(target.item) }),
    ).toBe('parent_archived')
  })

  it('duplicates a whole branch only once with new ids, names, preserved fields and independent archive flags', () => {
    const { items, row } = demo()
    const branch = row('Modelo de datos').item
    const child = row('Esquema de la base de datos').item
    branch.name = '🌱'.repeat(60)
    child.archived_at = child.updated_at
    child.color = '#112233'
    const tree = buildTree(items)
    const ids = new Set([branch.id, child.id])
    const roots = selectionRoots(tree, ids)
    const requests = prepareCopies(tree, ids)
    expect(
      wbsBatchSchema.safeParse({
        kind: 'duplicate',
        projectId: branch.project_id,
        targets: [itemRevision(branch)],
        copies: requests.map((request) => ({ ...request, newId: request.itemId })),
      }).success,
    ).toBe(false)
    const copies = copyBranches(tree, roots, requests, demoActorId, branch.created_at)
    const root = copies.find(({ parent_id }) => parent_id === branch.parent_id)!
    expect(copies).toHaveLength(3)
    expect(copies.every((copy) => !items.some(({ id }) => id === copy.id))).toBe(true)
    expect(new Set(copies.map(({ id }) => id)).size).toBe(3)
    expect(root.name).toMatch(/ \(copia\)$/u)
    expect(root.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH)
    expect(
      copies.find(({ id }) => id === requests.find(({ itemId }) => itemId === child.id)?.newId),
    ).toMatchObject({
      parent_id: root.id,
      description: child.description,
      deliverable: child.deliverable,
      acceptance_notes: child.acceptance_notes,
      color: child.color,
      archived_at: child.archived_at,
    })
    expect(() =>
      copyBranches(tree, roots, requests.slice(1), demoActorId, branch.created_at),
    ).toThrow('cambió en otra sesión')
  })

  it('normalizes archival selections without restoring independently archived descendants', () => {
    const { items, row } = demo()
    const branch = row('Modelo de datos').item
    const child = row('Esquema de la base de datos').item
    branch.archived_at = child.archived_at = branch.updated_at
    const tree = buildTree(items)
    expect(archiveProblem(selectionRoots(tree, new Set([child.id])), true)).toBe('parent_archived')
    const roots = selectionRoots(tree, new Set([child.id, branch.id]))
    expect(roots.map(({ item }) => item.id)).toEqual([branch.id])
    expect(archiveProblem(roots, true)).toBeNull()
  })
})

describe('visible WBS selection and search', () => {
  it('selects a range of visible rows, and toggles without losing the other selections', () => {
    const { tree } = demo()
    const rows = visibleRows(getTreeView(tree, false).rows, new Set())
    const [first, second, third] = rows.map(({ item }) => item.id)
    const current = { ids: new Set([first!]), anchor: first! }
    const range = changeSelection(current, rows, third!, 'range')
    expect([...range.ids]).toEqual([first, second, third])
    expect([...changeSelection(range, rows, second!, 'toggle').ids]).toEqual([first, third])
    expect([...changeSelection(range, rows, second!, 'replace').ids]).toEqual([second])
  })

  it('matches names, code and descriptions without case or accent differences and keeps ancestor context', () => {
    const { tree } = demo()
    const { rows } = getTreeView(tree, false)
    expect(searchTree(rows, 'PROTÓtipo')?.rows.map(({ item }) => item.name)).toEqual([
      'Diseño de la solución',
      'Prototipo de interfaz',
    ])
    for (const term of ['01.01.02.01', ' RESTRICCIÓN ']) {
      const found = searchTree(rows, term)!
      expect([...found.matches]).toEqual([demoFocusId])
      expect(found.rows.map(({ code }) => code)).toEqual(['01', '01.01', '01.01.02', '01.01.02.01'])
    }
    expect(searchTree(rows, '   ')).toBeNull()
    expect(searchTree(rows, 'no existe')?.rows).toEqual([])
    expect(visibleRows(rows, new Set())).toHaveLength(4)
  })
})
