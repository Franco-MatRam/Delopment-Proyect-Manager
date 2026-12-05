import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  Archive,
  ArrowRightLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Download,
  GitBranchPlus,
  History,
  Pencil,
  RotateCcw,
  TextCursorInput,
  Trash2,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { WorkspaceError } from '../../../lib/errors'
import type { ErrorCode } from '../../../lib/errors'
import type { WbsBatch } from '../batch'
import { MAX_DEPTH } from '../model'
import type { ContextRequest } from '../selection'
import type { TreeRow } from '../tree'

type MenuItem = {
  label: string
  Icon: LucideIcon
  run: () => void
  reason?: string
}

type Props = {
  request: ContextRequest
  row: TreeRow
  canWrite: boolean
  multiple: boolean
  archiveProblem: ErrorCode | null
  branch?: {
    ids: string[]
    expanded: ReadonlySet<string> | null
    searching: boolean
    toggle: (open: boolean) => void
  }
  onCreate: () => void
  onEdit: (selectName: boolean) => void
  onBatch: (kind: WbsBatch['kind']) => void
  onExport: () => void
  onHistory: () => void
  onDelete?: () => void
  onClose: () => void
}

function actionsFor({
  row,
  canWrite,
  multiple,
  archiveProblem,
  branch,
  onCreate,
  onEdit,
  onBatch,
  onExport,
  onHistory,
  onDelete,
}: Props): MenuItem[] {
  const readOnly = canWrite ? undefined : 'Solo lectura.'
  const single = readOnly ?? (multiple ? 'Selecciona un solo elemento.' : undefined)
  const activeActions: MenuItem[] = row.archived
    ? []
    : [
        {
          label: 'Crear subelemento',
          Icon: GitBranchPlus,
          run: onCreate,
          reason:
            single ??
            (row.depth >= MAX_DEPTH ? new WorkspaceError('invalid_depth').message : undefined),
        },
        { label: 'Editar', Icon: Pencil, run: () => onEdit(false), reason: single },
        { label: 'Cambiar nombre', Icon: TextCursorInput, run: () => onEdit(true), reason: single },
        {
          label: multiple ? 'Duplicar selección' : 'Duplicar',
          Icon: Copy,
          run: () => onBatch('duplicate'),
          reason: readOnly,
        },
        {
          label: multiple ? 'Mover selección' : 'Mover a otra rama',
          Icon: ArrowRightLeft,
          run: () => onBatch('move'),
          reason: readOnly,
        },
      ]
  const archiveLabel = row.archived ? 'Restaurar' : 'Archivar'

  return [
    ...activeActions,
    ...(branch ? branchActions(branch) : []),
    {
      label: multiple ? `${archiveLabel} selección` : archiveLabel,
      Icon: row.archived ? RotateCcw : Archive,
      run: () => onBatch(row.archived ? 'restore' : 'archive'),
      reason: readOnly ?? (archiveProblem ? new WorkspaceError(archiveProblem).message : undefined),
    },
    {
      label: multiple ? 'Exportar ramas seleccionadas' : 'Exportar rama',
      Icon: Download,
      run: onExport,
    },
    {
      label: multiple ? 'Actividad del proyecto' : 'Historial del elemento',
      Icon: History,
      run: onHistory,
    },
    ...(row.archived && canWrite && onDelete
      ? [{ label: 'Eliminar permanentemente', Icon: Trash2, run: onDelete }]
      : []),
  ]
}

function branchActions({
  ids,
  expanded,
  searching,
  toggle,
}: NonNullable<Props['branch']>): MenuItem[] {
  const expansion = searching
    ? 'Limpia la búsqueda para cambiar la expansión.'
    : !ids.length
      ? 'Este elemento no tiene subelementos visibles.'
      : undefined
  return [
    {
      label: 'Expandir rama',
      Icon: ChevronsUpDown,
      run: () => toggle(true),
      reason:
        expansion ??
        (!expanded || ids.every((id) => expanded.has(id))
          ? 'La rama ya está expandida.'
          : undefined),
    },
    {
      label: 'Contraer rama',
      Icon: ChevronsDownUp,
      run: () => toggle(false),
      reason:
        expansion ??
        (expanded && ids.every((id) => !expanded.has(id))
          ? 'La rama ya está contraída.'
          : undefined),
    },
  ]
}

export function WbsMenu(props: Props) {
  const { request, onClose } = props
  const actions = actionsFor(props)
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const node = menu.current
    if (!node) return
    const { width, height } = node.getBoundingClientRect()
    node.style.left = `${Math.max(8, Math.min(request.x, window.innerWidth - width - 8))}px`
    node.style.top = `${Math.max(8, Math.min(request.y, window.innerHeight - height - 8))}px`
    const first =
      node.querySelector<HTMLButtonElement>('[aria-disabled="false"]') ??
      node.querySelector('button')
    first?.focus({ preventScroll: true })
  }, [request])

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) onClose()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  function closeAndFocus() {
    onClose()
    request.origin.focus({ preventScroll: true })
  }

  return createPortal(
    <div
      className="wbs-menu"
      ref={menu}
      role="menu"
      aria-label="Acciones del WBS"
      onContextMenu={(event) => event.preventDefault()}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || event.key === 'Tab') {
          if (event.key === 'Escape') event.preventDefault()
          closeAndFocus()
          return
        }

        const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
        const current = buttons.findIndex((button) => button === document.activeElement)
        let next: number
        switch (event.key) {
          case 'ArrowDown':
            next = (current + 1) % buttons.length
            break
          case 'ArrowUp':
            next = (current - 1 + buttons.length) % buttons.length
            break
          case 'Home':
            next = 0
            break
          case 'End':
            next = buttons.length - 1
            break
          default:
            return
        }
        event.preventDefault()
        buttons[next]?.focus()
      }}
    >
      {actions.map(({ label, Icon, run, reason }) => (
        <button
          type="button"
          key={label}
          role="menuitem"
          tabIndex={-1}
          aria-disabled={Boolean(reason)}
          aria-description={reason}
          title={reason}
          onClick={() => {
            if (reason) return
            closeAndFocus()
            run()
          }}
        >
          <Icon size={15} aria-hidden="true" /> {label}
        </button>
      ))}
    </div>,
    document.body,
  )
}
