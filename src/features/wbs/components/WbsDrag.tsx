import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { CollisionDetection, Over } from '@dnd-kit/core'
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { ArrowDownToLine } from 'lucide-react'
import type { ErrorCode } from '../../../lib/errors'
import { itemRevision, moveCheck } from '../batch'
import type { MoveDestination } from '../batch'
import type { TreeRow, VisibleTreeRow } from '../tree'

export type WbsDragOptions = {
  enabled: boolean
  tree: TreeRow[]
  scrollArea: RefObject<HTMLDivElement | null>
  getRoots: (id: string) => TreeRow[]
  onMove: (roots: TreeRow[], destination: MoveDestination) => void
  onInvalidDrop: (problem: ErrorCode) => void
  onExpand: (id: string) => void
}

const rootDestination: MoveDestination = { placement: 'root' }

function dropDestination(over: Over | null) {
  return (over?.data.current?.destination as MoveDestination | undefined) ?? null
}

export function WbsDrag({
  options,
  rows,
  expanded,
  children,
}: {
  options: WbsDragOptions
  rows: VisibleTreeRow[]
  expanded: ReadonlySet<string> | null
  children: (dragging: boolean, invalid: boolean) => ReactNode
}) {
  const [source, setSource] = useState<TreeRow[] | null>(null)
  const [over, setOver] = useState<MoveDestination | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const { scrollArea, tree, getRoots, onExpand, onInvalidDrop, onMove } = options
  const check = useMemo(() => source && moveCheck(tree, source), [tree, source])
  const problem = over ? check?.(over) : null
  const overId = over?.placement === 'inside' && !problem ? over.anchor.itemId : null
  const collapsed =
    overId &&
    expanded &&
    !expanded.has(overId) &&
    rows.some(({ item, hasChildren }) => item.id === overId && hasChildren)

  useEffect(() => {
    if (!collapsed || !overId) return
    const timer = window.setTimeout(() => onExpand(overId), 550)
    return () => window.clearTimeout(timer)
  }, [collapsed, overId, onExpand])

  const detect: CollisionDetection = (args) => {
    const point = args.pointerCoordinates
    const bounds = scrollArea.current?.getBoundingClientRect()
    if (
      !point ||
      !bounds ||
      point.x < bounds.left ||
      point.x > bounds.right ||
      point.y < bounds.top ||
      point.y > bounds.bottom
    )
      return []
    return pointerWithin(args)
  }

  function reset() {
    setSource(null)
    setOver(null)
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={detect}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      autoScroll={{ canScroll: (element) => element === scrollArea.current }}
      accessibility={{
        screenReaderInstructions: {
          draggable: 'Para mover con el teclado, abre el menú del elemento con Mayús + F10.',
        },
        announcements: {
          onDragStart: () => 'Arrastre iniciado.',
          onDragOver: () => undefined,
          onDragEnd: ({ over }) => (over ? 'Arrastre terminado.' : 'Sin destino.'),
          onDragCancel: () => 'Movimiento cancelado.',
        },
      }}
      onDragStart={({ active }) => {
        const roots = getRoots(String(active.id))
        if (roots.length) setSource(roots)
      }}
      onDragOver={(event) => setOver(dropDestination(event.over))}
      onDragCancel={reset}
      onDragEnd={(event) => {
        const destination = dropDestination(event.over)
        reset()
        if (!source || !destination) return
        const error = check?.(destination)
        if (error) onInvalidDrop(error)
        else onMove(source, destination)
      }}
    >
      {children(Boolean(source), Boolean(problem))}
      {source && <RootDrop invalid={Boolean(problem)} />}
      <DragOverlay dropAnimation={null}>
        {source && (
          <div className="wbs-drag-preview" aria-hidden="true">
            {source.length === 1 ? source[0]!.item.name : `Mover ${source.length} ramas`}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function RootDrop({ invalid }: { invalid: boolean }) {
  const { isOver, setNodeRef } = useDroppable({
    id: 'wbs-root-drop',
    data: { destination: rootDestination },
  })
  return (
    <div
      ref={setNodeRef}
      className="tree-root-drop"
      data-over={isOver || undefined}
      data-invalid={(isOver && invalid) || undefined}
    >
      <ArrowDownToLine size={16} aria-hidden="true" /> Soltar aquí para mover al final del nivel
      raíz
    </div>
  )
}

export function WbsDropZones({ row, invalid }: { row: VisibleTreeRow; invalid: boolean }) {
  return (
    <div className="tree-drop-zones" aria-hidden="true">
      {(['before', 'inside', 'after'] as const).map((placement) => (
        <DropZone
          key={placement}
          destination={{ placement, anchor: itemRevision(row.item) }}
          invalid={invalid}
        />
      ))}
    </div>
  )
}

function DropZone({
  destination,
  invalid,
}: {
  destination: Exclude<MoveDestination, { placement: 'root' }>
  invalid: boolean
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `${destination.anchor.itemId}:${destination.placement}`,
    data: { destination },
  })
  return (
    <span
      ref={setNodeRef}
      className="tree-drop-zone"
      data-placement={destination.placement}
      data-over={isOver || undefined}
      data-invalid={(isOver && invalid) || undefined}
    />
  )
}
