import { memo, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Ellipsis, Pencil } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { InlineError } from '../../../components/ui/Notice'
import { levelLabels } from '../model'
import type { ItemFields } from '../model'
import { contextRequest, selectionMode } from '../selection'
import type { WbsViewActions } from '../selection'
import { modifiedDateFormat } from '../table-view'
import type { TableRow, TableSort } from '../table-view'
import {
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  tableColumnIds,
  tableColumns,
} from '../view-preferences'
import type { TableColumn, WbsViewPreferences } from '../view-preferences'
import { TableNameEditor } from './WbsTableNameEditor'
import type { TableNameDraft } from './WbsTableNameEditor'

type TextField = Exclude<keyof ItemFields, 'name'>

type BodyProps = {
  rows: TableRow[]
  columns: TableColumn[]
  archived: boolean
  canWrite: boolean
  busy: boolean
  actions: WbsViewActions
  nameDraft: TableNameDraft | null
  editingName: string | null
  setEditingName: (id: string | null) => void
  onStartName: (id: string) => boolean
  onText: (id: string, field: TextField) => void
}

type Props = Omit<BodyProps, 'columns' | 'editingName' | 'setEditingName'> & {
  preferences: WbsViewPreferences
  sort: TableSort
  onSort: (column: TableColumn) => void
  onToggleVisible: (checked: boolean) => void
  onResize: (column: TableColumn, width: number) => void
}

const selectionWidth = 38

export function WbsTable({ preferences, sort, onSort, onToggleVisible, onResize, ...body }: Props) {
  const { rows, actions, archived, busy, nameDraft } = body
  const hidden = preferences.hiddenColumns
  const columns = useMemo(
    () => tableColumnIds.filter((column) => !hidden.includes(column)),
    [hidden],
  )
  const [editingName, setEditingName] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ column: TableColumn; width: number } | null>(null)
  const selectedCount = rows.filter(({ item }) => actions.selectedIds.has(item.id)).length
  const widthOf = (column: TableColumn) =>
    preview?.column === column
      ? preview.width
      : (preferences.widths[column] ?? tableColumns[column].width)
  const tableWidth = columns.reduce((width, column) => width + widthOf(column), selectionWidth)
  const shownEditor =
    editingName === nameDraft?.id && rows.some(({ item }) => item.id === editingName)

  return (
    <>
      {shownEditor && nameDraft?.error && (
        <div className="table-edit-feedback">
          <InlineError>{nameDraft.error}</InlineError>
          {nameDraft.conflict && (
            <button
              className="button button-secondary"
              disabled={nameDraft.refreshing}
              onClick={nameDraft.onReload}
            >
              Cargar versión actual
            </button>
          )}
        </div>
      )}
      <div
        className="table-scroll"
        role="region"
        aria-label="Área desplazable de la tabla"
        tabIndex={0}
      >
        <table
          className="wbs-table"
          aria-label={archived ? 'Tabla del WBS archivado' : 'Tabla del WBS activo'}
          style={{ width: tableWidth }}
        >
          <colgroup>
            <col style={{ width: selectionWidth }} />
            {columns.map((column) => (
              <col key={column} style={{ width: widthOf(column) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="table-select-cell">
                <input
                  type="checkbox"
                  aria-label="Seleccionar todos los elementos visibles"
                  checked={rows.length > 0 && selectedCount === rows.length}
                  ref={(input) => {
                    if (input)
                      input.indeterminate = selectedCount > 0 && selectedCount < rows.length
                  }}
                  disabled={busy || !rows.length}
                  onChange={(event) => onToggleVisible(event.currentTarget.checked)}
                />
              </th>
              {columns.map((column) => {
                const { label } = tableColumns[column]
                const sorted = sort?.column === column ? sort.direction : undefined
                const SortIcon =
                  sorted === 'ascending'
                    ? ArrowUp
                    : sorted === 'descending'
                      ? ArrowDown
                      : ArrowUpDown
                return (
                  <th scope="col" key={column} aria-sort={sorted}>
                    <button
                      type="button"
                      className="table-sort"
                      aria-label={`Ordenar por ${label}`}
                      title={
                        sorted === 'descending'
                          ? 'Volver al orden jerárquico'
                          : `Ordenar por ${label}`
                      }
                      onClick={() => onSort(column)}
                    >
                      <span>{label}</span>
                      <SortIcon size={13} aria-hidden="true" />
                    </button>
                    <ColumnResizeHandle
                      column={column}
                      width={widthOf(column)}
                      onPreview={(width) => setPreview(width === null ? null : { column, width })}
                      onResize={(width) => onResize(column, width)}
                    />
                  </th>
                )
              })}
            </tr>
          </thead>
          <TableBody
            {...body}
            columns={columns}
            editingName={editingName}
            setEditingName={setEditingName}
          />
        </table>
      </div>
    </>
  )
}

const TableBody = memo(function TableBody({
  rows,
  columns,
  archived,
  canWrite,
  busy,
  actions,
  nameDraft,
  editingName,
  setEditingName,
  onStartName,
  onText,
}: BodyProps) {
  return (
    <tbody>
      {rows.map((row) => {
        const { item } = row
        const selected = actions.selectedIds.has(item.id)
        const canEdit = canWrite && !row.archived && !busy
        const editor =
          canWrite && editingName === item.id && nameDraft?.id === item.id ? nameDraft : null
        const startName = () => {
          if (canEdit && onStartName(item.id)) setEditingName(item.id)
        }

        function handleKey(event: KeyboardEvent<HTMLTableRowElement>) {
          const origin = event.target
          if (
            !(origin instanceof HTMLElement) ||
            event.nativeEvent.isComposing ||
            (origin instanceof HTMLInputElement && origin.type !== 'checkbox')
          )
            return
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a')
            actions.onSelectAll()
          else if (event.key === 'Escape') actions.onClear()
          else if (event.key === 'F2' && canEdit) startName()
          else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            actions.onContext(contextRequest(item.id, origin))
          } else return
          event.preventDefault()
        }

        function openNameCell() {
          requestAnimationFrame(() => {
            document.getElementById(`wbs-table-name-${item.id}`)?.focus({ preventScroll: true })
          })
        }

        return (
          <tr
            key={item.id}
            data-selected={selected || undefined}
            onClick={(event) => actions.onSelect(item.id, selectionMode(event))}
            onKeyDown={handleKey}
            onContextMenu={(event) => {
              if (event.target instanceof HTMLInputElement && event.target.type !== 'checkbox')
                return
              event.preventDefault()
              const origin =
                event.currentTarget.querySelector<HTMLButtonElement>('.table-row-name') ??
                event.currentTarget
              origin.focus({ preventScroll: true })
              actions.onContext(contextRequest(item.id, origin, event))
            }}
          >
            <td className="table-select-cell">
              <input
                type="checkbox"
                aria-label={`Seleccionar ${item.name}`}
                checked={selected}
                disabled={busy}
                onClick={(event) => event.stopPropagation()}
                onChange={() => actions.onSelect(item.id, 'toggle')}
              />
            </td>
            {columns.map((column) => {
              if (column === 'name') {
                return (
                  <td key={column}>
                    {editor ? (
                      <TableNameEditor
                        key={item.id}
                        draft={editor}
                        code={row.code}
                        busy={busy}
                        onClose={() => {
                          setEditingName(null)
                          openNameCell()
                        }}
                      />
                    ) : (
                      <div className="table-name-cell">
                        <button
                          type="button"
                          className="table-row-name"
                          id={`wbs-table-name-${item.id}`}
                          title={item.name}
                        >
                          {item.name}
                        </button>
                        {canWrite && !row.archived && (
                          <IconButton
                            className="table-row-action"
                            label={`Editar nombre de ${item.name}`}
                            title="Editar nombre (F2)"
                            disabled={busy}
                            onClick={(event) => {
                              event.stopPropagation()
                              startName()
                            }}
                          >
                            <Pencil size={13} aria-hidden="true" />
                          </IconButton>
                        )}
                        <IconButton
                          className="table-row-action"
                          label={`Acciones de ${item.name}`}
                          aria-haspopup="menu"
                          disabled={busy}
                          onClick={(event) => {
                            event.stopPropagation()
                            actions.onContext(contextRequest(item.id, event.currentTarget))
                          }}
                        >
                          <Ellipsis size={15} aria-hidden="true" />
                        </IconButton>
                      </div>
                    )}
                  </td>
                )
              }
              if (
                column === 'deliverable' ||
                column === 'description' ||
                column === 'acceptance_notes'
              ) {
                return (
                  <td key={column}>
                    <button
                      type="button"
                      tabIndex={-1}
                      className="table-text-cell"
                      title={`${tableColumns[column].label} · Abrir en Propiedades`}
                      onClick={(event) => {
                        event.stopPropagation()
                        if (event.ctrlKey || event.metaKey || event.shiftKey)
                          actions.onSelect(item.id, selectionMode(event))
                        else onText(item.id, column)
                      }}
                    >
                      {item[column].trim() || '—'}
                    </button>
                  </td>
                )
              }
              return <td key={column}>{tableCell(row, column)}</td>
            })}
          </tr>
        )
      })}
      {!rows.length && (
        <tr className="table-empty">
          <td colSpan={columns.length + 1}>
            {archived
              ? 'No hay elementos archivados para mostrar.'
              : 'No hay elementos para mostrar.'}
          </td>
        </tr>
      )}
    </tbody>
  )
})

function tableCell(row: TableRow, column: Exclude<TableColumn, 'name' | TextField>): ReactNode {
  switch (column) {
    case 'code':
      return (
        <span className="tree-code" title={row.code}>
          {row.code}
        </span>
      )
    case 'level': {
      const label = levelLabels[row.depth - 1]
      return (
        <span className="table-cell-level" title={label}>
          <span className={`level-mark level-${row.depth}`} aria-hidden="true" />
          <span>{label}</span>
        </span>
      )
    }
    case 'parent': {
      const parent = row.parent
      const label = parent ? `${parent.code} · ${parent.item.name}` : '—'
      return <span title={label}>{label}</span>
    }
    case 'children':
      return row.childCount
    case 'updatedAt':
      return (
        <time dateTime={row.item.updated_at}>
          {modifiedDateFormat.format(new Date(row.item.updated_at))}
        </time>
      )
  }
}

function ColumnResizeHandle({
  column,
  width,
  onPreview,
  onResize,
}: {
  column: TableColumn
  width: number
  onPreview: (width: number | null) => void
  onResize: (width: number) => void
}) {
  const drag = useRef<{ x: number; width: number } | null>(null)
  const clamp = (value: number) =>
    Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(value)))

  return (
    <div
      className="table-resize"
      role="separator"
      tabIndex={0}
      aria-label={`Anchura de ${tableColumns[column].label}`}
      aria-orientation="vertical"
      aria-valuemin={MIN_COLUMN_WIDTH}
      aria-valuemax={MAX_COLUMN_WIDTH}
      aria-valuenow={width}
      title="Arrastra o usa ← y → para ajustar la anchura"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        drag.current = { x: event.clientX, width }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (drag.current) onPreview(clamp(drag.current.width + event.clientX - drag.current.x))
      }}
      onPointerUp={(event) => {
        if (!drag.current) return
        onResize(clamp(drag.current.width + event.clientX - drag.current.x))
        drag.current = null
        onPreview(null)
      }}
      onLostPointerCapture={() => {
        drag.current = null
        onPreview(null)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Home') onResize(tableColumns[column].width)
        else if (event.key === 'ArrowLeft') onResize(clamp(width - 16))
        else if (event.key === 'ArrowRight') onResize(clamp(width + 16))
        else return
        event.preventDefault()
      }}
    />
  )
}
