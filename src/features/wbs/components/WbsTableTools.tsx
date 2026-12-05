import type { ReactNode } from 'react'
import { Columns3, ListFilter, X } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { levelLabels } from '../model'
import { documentationFilters, emptyTableFilters } from '../table-view'
import type { TableFilters } from '../table-view'
import type { TreeRow } from '../tree'
import { tableColumnIds, tableColumns } from '../view-preferences'
import type { TableColumn } from '../view-preferences'

export function WbsTableTools({
  branches,
  filters,
  onFilters,
}: {
  branches: TreeRow[]
  filters: TableFilters
  onFilters: (filters: TableFilters) => void
}) {
  const hasFilters = Boolean(filters.level || filters.branchId || filters.missing.length)
  return (
    <div className="table-tools" aria-label="Opciones de tabla">
      <select
        className="wbs-view-select"
        aria-label="Filtrar por nivel"
        value={filters.level ?? ''}
        onChange={(event) =>
          onFilters({ ...filters, level: Number(event.currentTarget.value) || null })
        }
      >
        <option value="">Todos los niveles</option>
        {levelLabels.map((label, index) => (
          <option key={label} value={index + 1}>
            {label}
          </option>
        ))}
      </select>
      <select
        className="wbs-view-select table-branch-filter"
        aria-label="Filtrar por rama"
        value={filters.branchId ?? ''}
        onChange={(event) => onFilters({ ...filters, branchId: event.currentTarget.value || null })}
      >
        <option value="">Todas las ramas</option>
        {branches.map(({ item, code }) => (
          <option key={item.id} value={item.id}>
            {code} · {item.name}
          </option>
        ))}
      </select>
      <TableOptions
        label={
          <>
            <ListFilter size={14} aria-hidden="true" /> Documentación{' '}
            {filters.missing.length > 0 && <span>({filters.missing.length})</span>}
          </>
        }
      >
        {documentationFilters.map(([field, label]) => (
          <label key={field}>
            <input
              type="checkbox"
              checked={filters.missing.includes(field)}
              onChange={(event) =>
                onFilters({
                  ...filters,
                  missing: event.currentTarget.checked
                    ? [...filters.missing, field]
                    : filters.missing.filter((value) => value !== field),
                })
              }
            />
            {label}
          </label>
        ))}
      </TableOptions>
      {hasFilters && (
        <IconButton label="Limpiar filtros de tabla" onClick={() => onFilters(emptyTableFilters)}>
          <X size={15} aria-hidden="true" />
        </IconButton>
      )}
    </div>
  )
}

export function WbsTableColumns({
  hiddenColumns,
  onToggleColumn,
  count,
}: {
  hiddenColumns: readonly TableColumn[]
  onToggleColumn: (column: TableColumn) => void
  count: number
}) {
  return (
    <div className="table-header-actions">
      <span className="table-count" role="status">
        {count} {count === 1 ? 'elemento' : 'elementos'}
      </span>
      <TableOptions
        alignRight
        label={
          <>
            <Columns3 size={14} aria-hidden="true" /> Columnas
          </>
        }
      >
        {tableColumnIds
          .filter((column) => column !== 'name')
          .map((column) => (
            <label key={column}>
              <input
                type="checkbox"
                checked={!hiddenColumns.includes(column)}
                onChange={() => onToggleColumn(column)}
              />
              {tableColumns[column].label}
            </label>
          ))}
      </TableOptions>
    </div>
  )
}

function TableOptions({
  label,
  children,
  alignRight,
}: {
  label: ReactNode
  children: ReactNode
  alignRight?: boolean
}) {
  return (
    <details
      className={`table-options${alignRight ? ' table-options-right' : ''}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return
        event.preventDefault()
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }}
    >
      <summary className="wbs-view-select">{label}</summary>
      <div className="table-options-list">{children}</div>
    </details>
  )
}
