import { Archive, ArchiveRestore, X } from 'lucide-react'
import { IconButton } from '../../components/ui/IconButton'
import { taskPriorityLabels, taskPrioritySchema, taskStatusLabels, taskStatusSchema } from './model'
import type { BacklogCommand, BacklogTask } from './model'
import { FilterSelect } from './BacklogToolbar'

export type BulkChange = Extract<BacklogCommand, { kind: 'bulk' }>['change']

export function BacklogBulk({
  tasks,
  count,
  canEdit,
  disabled,
  onChange,
  onClear,
}: {
  tasks: BacklogTask[]
  count: number
  canEdit: boolean
  disabled: boolean
  onChange: (change: BulkChange) => void
  onClear: () => void
}) {
  const archived = tasks.some((task) => Boolean(task.archived_at))
  const active = tasks.some((task) => !task.archived_at)
  return (
    <div className="roadmap-filters backlog-bulk" role="group" aria-label="Acciones de selección">
      <strong>{count} seleccionadas</strong>
      {canEdit && (
        <>
          <FilterSelect
            label="Cambiar estado de la selección"
            value=""
            empty="Cambiar estado…"
            disabled={disabled || archived}
            options={taskStatusSchema.options.map((value) => [value, taskStatusLabels[value]])}
            onChange={(value) => {
              if (value) onChange({ field: 'status', value })
            }}
          />
          <FilterSelect
            label="Cambiar prioridad de la selección"
            value=""
            empty="Cambiar prioridad…"
            disabled={disabled || archived}
            options={taskPrioritySchema.options.map((value) => [value, taskPriorityLabels[value]])}
            onChange={(value) => {
              if (value) onChange({ field: 'priority', value })
            }}
          />
          {active && (
            <button
              className="button button-secondary"
              type="button"
              disabled={disabled}
              onClick={() => onChange({ field: 'archived', value: true })}
            >
              <Archive size={15} aria-hidden /> Archivar selección
            </button>
          )}
          {archived && (
            <button
              className="button button-secondary"
              type="button"
              disabled={disabled}
              onClick={() => onChange({ field: 'archived', value: false })}
            >
              <ArchiveRestore size={15} aria-hidden /> Restaurar selección
            </button>
          )}
        </>
      )}
      <IconButton label="Limpiar selección" onClick={onClear}>
        <X size={16} />
      </IconButton>
    </div>
  )
}
