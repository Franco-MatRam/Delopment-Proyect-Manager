import { useDraggable } from '@dnd-kit/core'
import { useRef, useState } from 'react'
import type { CSSProperties, HTMLAttributes, KeyboardEvent } from 'react'
import { Archive, ChevronRight, Ellipsis, GripVertical } from 'lucide-react'
import { contextRequest, selectionMode } from '../selection'
import type { WbsViewActions } from '../selection'
import type { VisibleTreeRow } from '../tree'
import { WbsDrag, WbsDropZones } from './WbsDrag'
import type { WbsDragOptions } from './WbsDrag'

type Props = WbsViewActions & {
  rows: VisibleTreeRow[]
  expanded: ReadonlySet<string> | null
  archived: boolean
  matches: ReadonlySet<string> | undefined
  drag?: WbsDragOptions
  onToggle: (id: string) => void
}

export function WbsTree({
  rows,
  selectedIds,
  expanded,
  archived,
  matches,
  drag,
  onSelect,
  onSelectAll,
  onClear,
  onToggle,
  onContext,
}: Props) {
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const focused = rows.find((row) => row.item.id === focusedId)
  const selected = rows.find((row) => selectedIds.has(row.item.id))
  const tabbable = (focused ?? selected ?? rows[0])?.item.id

  function handleKey(
    event: KeyboardEvent<HTMLDivElement>,
    row: VisibleTreeRow,
    index: number,
    dragging: boolean,
  ) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing || dragging) return
    const id = row.item.id
    const isOpen = !expanded || expanded.has(id)
    let target: string | undefined | null

    switch (event.key) {
      case 'a':
      case 'A':
        if (!event.ctrlKey && !event.metaKey) return
        onSelectAll()
        break
      case 'Escape':
        onClear()
        break
      case 'F10':
        if (!event.shiftKey) return
        onContext(contextRequest(id, event.currentTarget))
        break
      case 'ContextMenu':
        onContext(contextRequest(id, event.currentTarget))
        break
      case 'ArrowDown':
        target = rows[index + 1]?.item.id
        break
      case 'ArrowUp':
        target = rows[index - 1]?.item.id
        break
      case 'Home':
        target = rows[0]?.item.id
        break
      case 'End':
        target = rows.at(-1)?.item.id
        break
      case 'ArrowRight':
        if (row.hasChildren && !isOpen) onToggle(id)
        else if (row.hasChildren) target = rows[index + 1]?.item.id
        break
      case 'ArrowLeft':
        if (row.hasChildren && isOpen && !matches) onToggle(id)
        else target = row.viewParentId
        break
      case 'Enter':
      case ' ':
        onSelect(id, selectionMode(event))
        break
      default:
        return
    }
    event.preventDefault()
    if (target) {
      const index = rows.findIndex(({ item }) => item.id === target)
      const node = event.currentTarget.parentElement?.children.item(index)
      if (node instanceof HTMLElement) node.focus()
    }
  }

  function renderTree(dragging: boolean, invalidDrop: boolean) {
    return (
      <div
        className="wbs-tree"
        role="tree"
        aria-multiselectable="true"
        aria-label={archived ? 'Árbol archivado' : 'Árbol activo'}
      >
        {rows.map((row, index) => {
          const id = row.item.id
          return (
            <TreeItem
              key={id}
              row={row}
              expanded={!expanded || expanded.has(id)}
              searching={Boolean(matches)}
              match={matches?.has(id) ?? false}
              dragEnabled={Boolean(drag?.enabled)}
              dragging={dragging}
              invalidDrop={invalidDrop}
              onToggle={() => onToggle(id)}
              onMenu={(element) => onContext(contextRequest(id, element))}
              aria-selected={selectedIds.has(id)}
              tabIndex={id === tabbable ? 0 : -1}
              onFocus={() => setFocusedId(id)}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true })
                onSelect(id, selectionMode(event))
              }}
              onKeyDown={(event) => handleKey(event, row, index, dragging)}
              onContextMenu={(event) => {
                event.preventDefault()
                event.currentTarget.focus({ preventScroll: true })
                onContext(contextRequest(id, event.currentTarget, event))
              }}
            />
          )
        })}
      </div>
    )
  }

  return drag ? (
    <WbsDrag options={drag} rows={rows} expanded={expanded}>
      {renderTree}
    </WbsDrag>
  ) : (
    renderTree(false, false)
  )
}

type RowProps = HTMLAttributes<HTMLDivElement> & {
  row: VisibleTreeRow
  expanded: boolean
  searching: boolean
  match: boolean
  dragEnabled: boolean
  dragging: boolean
  invalidDrop: boolean
  onToggle: () => void
  onMenu: (origin: HTMLDivElement) => void
}

function TreeItem({
  row,
  expanded,
  searching,
  match,
  dragEnabled,
  dragging,
  invalidDrop,
  onToggle,
  onMenu,
  ...props
}: RowProps) {
  const { item } = row
  const { listeners, setActivatorNodeRef, setNodeRef, isDragging } = useDraggable({
    id: item.id,
    disabled: !dragEnabled,
  })
  const chevronLabel = `${expanded ? 'Contraer' : 'Expandir'} ${item.name}`
  const chevron = <ChevronRight size={15} aria-hidden="true" />
  const chevronClass = `tree-chevron ${expanded ? 'is-open' : ''}`
  const element = useRef<HTMLDivElement>(null)

  return (
    <div
      {...props}
      ref={(node) => {
        element.current = node
        setNodeRef(node)
      }}
      className="tree-row"
      data-dragging={isDragging || undefined}
      data-match={match || undefined}
      role="treeitem"
      aria-label={`${row.code} ${item.name}`}
      aria-level={row.viewDepth}
      aria-expanded={row.hasChildren ? expanded : undefined}
      style={{ '--row-indent': row.viewDepth - 1 } as CSSProperties}
    >
      {!row.hasChildren ? (
        <span className="tree-chevron-placeholder" aria-hidden="true" />
      ) : searching ? (
        <span className={chevronClass} aria-hidden="true">
          {chevron}
        </span>
      ) : (
        <button
          type="button"
          className={chevronClass}
          aria-label={chevronLabel}
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation()
            element.current?.focus({ preventScroll: true })
            onToggle()
          }}
        >
          {chevron}
        </button>
      )}
      <span aria-hidden="true" className={`level-mark level-${row.depth}`} />
      <span className="tree-code">{row.code}</span>
      <span className="tree-label" title={item.name}>
        {item.name}
      </span>
      <div className="tree-row-actions">
        {item.archived_at && <Archive size={14} className="tree-archive-icon" aria-hidden="true" />}
        {dragEnabled && (
          <span
            className="tree-grip"
            ref={setActivatorNodeRef}
            {...listeners}
            title={`Arrastrar ${item.name}`}
            aria-hidden="true"
            onClick={(event) => event.stopPropagation()}
          >
            <GripVertical size={15} />
          </span>
        )}
        <button
          type="button"
          className="tree-more"
          aria-haspopup="menu"
          aria-label={`Acciones de ${item.name}`}
          tabIndex={-1}
          title="Acciones (Mayús + F10)"
          onClick={(event) => {
            event.stopPropagation()
            if (element.current) onMenu(element.current)
          }}
        >
          <Ellipsis size={16} aria-hidden="true" />
        </button>
      </div>
      {dragging && <WbsDropZones row={row} invalid={invalidDrop} />}
    </div>
  )
}
