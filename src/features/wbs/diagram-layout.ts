import type { VisibleTreeRow } from './tree'

export const PROJECT_NODE_ID = 'wbs-project'
export const DIAGRAM_NODE_WIDTH = 190
export const DIAGRAM_NODE_HEIGHT = 64
export type DiagramDirection = 'vertical' | 'horizontal'

type DiagramEntry = {
  id: string
  row: VisibleTreeRow | null
  childCount: number
  position: { x: number; y: number }
}

// The input is a parent-first projection of one project, not another hierarchy to persist.
export function layoutDiagram(
  rows: VisibleTreeRow[],
  viewRows: VisibleTreeRow[],
  direction: DiagramDirection,
) {
  const childrenByParent = new Map<string, VisibleTreeRow[]>()
  const childCounts = new Map<string, number>()
  for (const row of rows) {
    const parentId = row.viewParentId ?? PROJECT_NODE_ID
    const siblings = childrenByParent.get(parentId)
    if (siblings) siblings.push(row)
    else childrenByParent.set(parentId, [row])
  }
  for (const row of viewRows) {
    const id = row.viewParentId ?? PROJECT_NODE_ID
    childCounts.set(id, (childCounts.get(id) ?? 0) + 1)
  }

  const vertical = direction === 'vertical'
  const breadthStep = vertical ? DIAGRAM_NODE_WIDTH + 24 : DIAGRAM_NODE_HEIGHT + 18
  const depthStep = vertical ? DIAGRAM_NODE_HEIGHT + 39 : DIAGRAM_NODE_WIDTH + 48
  const entries: DiagramEntry[] = []
  let nextSlot = 0

  // Give each visible subtree a disjoint span. Center its parent over the outermost
  // direct children so even an uneven branch cannot route through a neighboring branch.
  function place(row: VisibleTreeRow | null): number {
    const id = row?.item.id ?? PROJECT_NODE_ID
    const depth = row?.viewDepth ?? 0
    const entry = { id, row, childCount: childCounts.get(id) ?? 0, position: { x: 0, y: 0 } }
    entries.push(entry)
    const children = childrenByParent.get(id)
    let center: number
    if (children?.length) {
      const first = place(children[0]!)
      let last = first
      for (const child of children.slice(1)) last = place(child)
      center = (first + last) / 2
    } else {
      center = nextSlot++
    }
    const breadth = center * breadthStep
    entry.position = vertical
      ? { x: breadth, y: depth * depthStep }
      : { x: depth * depthStep, y: breadth }
    return center
  }
  place(null)
  const edges = rows.map(({ item, viewParentId }) => ({
    id: item.id,
    source: viewParentId ?? PROJECT_NODE_ID,
    target: item.id,
  }))

  return { entries, edges }
}
