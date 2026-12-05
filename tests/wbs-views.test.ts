import { describe, expect, test } from 'vitest'
import {
  DIAGRAM_NODE_HEIGHT,
  DIAGRAM_NODE_WIDTH,
  layoutDiagram,
  PROJECT_NODE_ID,
} from '../src/features/wbs/diagram-layout'
import {
  emptyTableFilters,
  indexTable,
  nextTableSort,
  projectTableRows,
} from '../src/features/wbs/table-view'
import { buildTree, getTreeView, searchTree, visibleRows } from '../src/features/wbs/tree'
import { getViewPreferences } from '../src/features/wbs/view-preferences'
import { createDemoSeed } from '../src/lib/demo/seed'

describe('diagram projection', () => {
  test('derives an edge per item and places ordered siblings without intersecting', () => {
    const seed = createDemoSeed()
    const rows = getTreeView(buildTree(seed.items), false).rows
    const vertical = layoutDiagram(rows, rows, 'vertical')
    const horizontal = layoutDiagram(rows, rows, 'horizontal')
    expect(vertical.entries.map(({ id }) => id)).toEqual([
      PROJECT_NODE_ID,
      ...rows.map(({ item }) => item.id),
    ])
    expect(vertical.edges).toEqual(
      rows.map(({ item }) => ({
        id: item.id,
        source: item.parent_id ?? PROJECT_NODE_ID,
        target: item.id,
      })),
    )
    expect(horizontal.edges).toEqual(vertical.edges)
    const verticalRoots = vertical.entries.filter(({ row }) => row?.depth === 1)
    const horizontalRoots = horizontal.entries.filter(({ row }) => row?.depth === 1)
    expect(verticalRoots[1]!.position.x - verticalRoots[0]!.position.x).toBeGreaterThan(
      DIAGRAM_NODE_WIDTH,
    )
    expect(horizontalRoots[1]!.position.y - horizontalRoots[0]!.position.y).toBeGreaterThan(
      DIAGRAM_NODE_HEIGHT,
    )
    const deepest = vertical.entries.find(({ row }) => row?.depth === 4)!
    expect(deepest.position.y).toBeGreaterThan(
      verticalRoots[0]!.position.y + 3 * DIAGRAM_NODE_HEIGHT,
    )
    expect(layoutDiagram(rows, rows, 'vertical')).toEqual(vertical)
    expect(seed).toEqual(createDemoSeed())
  })

  test.each(['vertical', 'horizontal'] as const)(
    'keeps uneven branches in separate spans (%s)',
    (direction) => {
      const { items } = createDemoSeed()
      const operations = items.find(({ name }) => name === 'Desarrollo de software')!
      items.push({ ...operations, id: crypto.randomUUID(), parent_id: operations.id, position: 0 })
      const view = getTreeView(buildTree(items), false)
      for (const rows of [
        view.rows,
        visibleRows(view.rows, new Set([items[0]!.id, operations.id])),
      ]) {
        const { entries } = layoutDiagram(rows, view.rows, direction)
        const axis = direction === 'vertical' ? 'x' : 'y'
        const size = direction === 'vertical' ? DIAGRAM_NODE_WIDTH : DIAGRAM_NODE_HEIGHT
        const preparationBranch = entries.filter(({ row }) => /^01(?:\.|$)/.test(row?.code ?? ''))
        const operationsBranch = entries.filter(({ row }) => /^02(?:\.|$)/.test(row?.code ?? ''))
        expect(operationsBranch).toHaveLength(2)
        expect(
          Math.max(...preparationBranch.map(({ position }) => position[axis] + size)),
        ).toBeLessThan(Math.min(...operationsBranch.map(({ position }) => position[axis])))
      }
    },
  )

  test('keeps child counts when collapsed and uses the search path without changing expansion', () => {
    const view = getTreeView(buildTree(createDemoSeed().items), false)
    const expanded = new Set<string>()
    const collapsed = layoutDiagram(visibleRows(view.rows, expanded), view.rows, 'vertical')
    expect(collapsed.entries).toHaveLength(5)
    expect(collapsed.entries[1]?.childCount).toBe(3)
    expect(collapsed.edges.every(({ source }) => source === PROJECT_NODE_ID)).toBe(true)

    const result = searchTree(view.rows, 'RESTRICCIÓN')!
    const search = layoutDiagram(result.rows, view.rows, 'vertical')
    expect(search.entries.map(({ row }) => row?.code)).toEqual([
      undefined,
      '01',
      '01.01',
      '01.01.02',
      '01.01.02.01',
    ])
    expect(search.edges).toHaveLength(4)
    expect(expanded.size).toBe(0)
  })

  test('attaches an archived branch to the virtual root but retains its true code and level', () => {
    const { items } = createDemoSeed()
    const root = items.find(({ name }) => name === 'Modelo de datos')!
    root.archived_at = root.updated_at
    const rows = getTreeView(buildTree(items), true).rows
    const diagram = layoutDiagram(rows, rows, 'horizontal')
    expect(diagram.entries[1]?.row).toMatchObject({ code: '01.01.02', depth: 3 })
    expect(diagram.edges[0]).toMatchObject({ source: PROJECT_NODE_ID, target: root.id })
    expect(diagram.edges.slice(1).map(({ source }) => source)).toEqual([root.id, root.id])
  })
})

describe('table projection', () => {
  test('orders three-digit codes by position and uses stable column sorting without mutating the tree', () => {
    const { items } = createDemoSeed()
    const base = items[0]!
    items.push(
      { ...base, id: crypto.randomUUID(), position: 104, name: 'Área 105' },
      { ...base, id: crypto.randomUUID(), position: 98, name: 'Área 99' },
      { ...base, id: crypto.randomUUID(), position: 99, name: 'Área 100' },
    )
    const tree = buildTree(items)
    const rows = getTreeView(tree, false).rows
    const index = indexTable(tree)
    const defaultOrder = projectTableRows(rows, index, undefined, emptyTableFilters, null)
    expect(defaultOrder.map(({ code }) => code)).toEqual(tree.map(({ code }) => code))
    expect(defaultOrder.slice(-3).map(({ code }) => code)).toEqual(['99', '100', '105'])
    const sort = nextTableSort(nextTableSort(null, 'code'), 'code')
    const sorted = projectTableRows(rows, index, undefined, emptyTableFilters, sort)
    expect(sorted.slice(0, 3).map(({ code }) => code)).toEqual(['105', '100', '99'])
    expect(nextTableSort(sort, 'code')).toBeNull()
    expect(rows.map(({ code }) => code)).toEqual(defaultOrder.map(({ code }) => code))
  })

  test('combines branch, effective archive, level, search and missing-documentation filters', () => {
    const { items } = createDemoSeed()
    const ancestor = items.find(({ name }) => name === 'Arquitectura de la aplicación')!
    const parent = items.find(({ name }) => name === 'Modelo de datos')!
    const candidate = items.find(({ name }) => name === 'Migraciones de base de datos')!
    parent.archived_at = parent.updated_at
    candidate.deliverable = '  '
    const tree = buildTree(items)
    const view = getTreeView(tree, true)
    const index = indexTable(tree)
    const matches = searchTree(view.rows, 'ACCESIBILIDAD')?.matches
    const filters = {
      level: 4,
      branchId: ancestor.id,
      missing: ['deliverable', 'acceptance_notes'],
    } as const
    const combined = { ...filters, missing: [...filters.missing] }
    expect(projectTableRows(view.rows, index, matches, combined, null)).toEqual([])
    const shown = projectTableRows(view.rows, index, undefined, combined, null)
    expect(shown).toMatchObject([
      { item: { id: candidate.id }, parent: { item: { id: parent.id } }, childCount: 0 },
    ])
    const branch = projectTableRows(
      view.rows,
      index,
      undefined,
      { ...combined, level: 3, missing: [] },
      null,
    )
    expect(branch).toMatchObject([
      { item: { id: parent.id }, parent: { item: { id: ancestor.id } }, childCount: 2 },
    ])
  })
})

test('loads validated visual preferences and falls back on invalid or blocked storage', () => {
  const preferences = {
    view: 'table',
    direction: 'horizontal',
    hiddenColumns: ['name', 'children'],
    widths: { code: 330 },
  }
  expect(getViewPreferences({ getItem: () => JSON.stringify(preferences) }, 'project')).toEqual({
    ...preferences,
    lineStyle: 'curved',
    hiddenColumns: ['children'],
  })
  for (const getItem of [
    () => '{malformed',
    () => JSON.stringify({ ...preferences, widths: { code: -1 } }),
    () => {
      throw new Error('blocked')
    },
  ]) {
    expect(getViewPreferences({ getItem }, 'project')).toMatchObject({
      view: 'tree',
      direction: 'vertical',
      widths: {},
    })
  }
})
