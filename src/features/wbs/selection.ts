import type { TreeRow } from './tree'

export type SelectionMode = 'replace' | 'toggle' | 'range' | 'addRange'
export type WbsSelection = { ids: ReadonlySet<string>; anchor: string | null }

export type ContextRequest = { id: string; x: number; y: number; origin: HTMLElement }
export type WbsViewActions = {
  selectedIds: ReadonlySet<string>
  onSelect: (id: string, mode: SelectionMode) => void
  onSelectAll: () => void
  onClear: () => void
  onContext: (request: ContextRequest) => void
}

export function selectionMode({
  ctrlKey,
  metaKey,
  shiftKey,
}: Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>): SelectionMode {
  const control = ctrlKey || metaKey
  if (shiftKey) return control ? 'addRange' : 'range'
  return control ? 'toggle' : 'replace'
}

export function contextRequest(
  id: string,
  origin: HTMLElement,
  pointer?: Pick<MouseEvent, 'clientX' | 'clientY'>,
): ContextRequest {
  if (pointer && (pointer.clientX || pointer.clientY)) {
    return { id, origin, x: pointer.clientX, y: pointer.clientY }
  }
  const bounds = origin.getBoundingClientRect()
  return { id, origin, x: bounds.left + 12, y: bounds.bottom }
}

export function changeSelection(
  current: WbsSelection,
  rows: TreeRow[],
  id: string,
  mode: SelectionMode,
): WbsSelection {
  if (mode === 'toggle') {
    const ids = new Set(current.ids)
    if (ids.has(id)) ids.delete(id)
    else ids.add(id)
    return { ids, anchor: id }
  }
  if (mode === 'range' || mode === 'addRange') {
    const anchor = rows.findIndex(({ item }) => item.id === current.anchor)
    const target = rows.findIndex(({ item }) => item.id === id)
    if (anchor >= 0 && target >= 0) {
      const range = rows.slice(Math.min(anchor, target), Math.max(anchor, target) + 1)
      const ids = new Set(mode === 'addRange' ? current.ids : [])
      range.forEach(({ item }) => ids.add(item.id))
      return { ids, anchor: current.anchor }
    }
  }
  return { ids: new Set([id]), anchor: id }
}
