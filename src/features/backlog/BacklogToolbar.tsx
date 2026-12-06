import { Search } from 'lucide-react'
import { taskPriorityLabels, taskStatusLabels, taskTypeLabels } from './model'
import type { BacklogSnapshot, BacklogTask, TaskPriority, TaskStatus } from './model'
import type { BacklogFilters } from './views'

export type LinkOption = { id: string; label: string; archived: boolean }

export function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
  empty,
  disabled,
}: {
  label: string
  value: T | ''
  onChange: (value: T | '') => void
  options: [T, string][]
  empty: string
  disabled?: boolean
}) {
  return (
    <select
      className="roadmap-select"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.value as T | '')}
    >
      <option value="">{empty}</option>
      {options.map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  )
}

const statusOptions = Object.entries(taskStatusLabels) as [TaskStatus, string][]
const priorityOptions = Object.entries(taskPriorityLabels) as [TaskPriority, string][]
const typeOptions = Object.entries(taskTypeLabels) as [BacklogTask['type'], string][]
const linkOptions = (options: LinkOption[]): [string, string][] =>
  options.map(({ id, label, archived }) => [id, label + (archived ? ' (archivado)' : '')])

export function BacklogToolbar({
  filters,
  update,
  clear,
  snapshot,
  items,
  milestones,
  showing,
  sorted,
  onManualOrder,
}: {
  filters: BacklogFilters
  update: (fields: Partial<BacklogFilters>) => void
  clear: () => void
  snapshot: BacklogSnapshot
  items: LinkOption[]
  milestones: LinkOption[]
  showing: number
  sorted: boolean
  onManualOrder: () => void
}) {
  const counts = { backlog: 0, todo: 0, in_progress: 0, in_review: 0, done: 0 }
  let archived = 0
  for (const task of snapshot.tasks) {
    if (task.archived_at) archived += 1
    else counts[task.status] += 1
  }
  return (
    <div>
      <div className="roadmap-toolbar backlog-toolbar">
        <div className="archive-switch" role="group" aria-label="Visibilidad de tareas">
          {(
            [
              ['active', 'Activas'],
              ['archived', 'Archivadas'],
              ['all', 'Todas'],
            ] as const
          ).map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={filters.visibility === value}
              className={filters.visibility === value ? 'active' : undefined}
              onClick={() => update({ visibility: value })}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="wbs-search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            aria-label="Buscar tareas"
            placeholder="Buscar por ID, nombre o descripción"
            value={filters.query}
            onChange={(event) => update({ query: event.currentTarget.value })}
          />
        </label>
        {sorted && (
          <button className="button button-secondary" type="button" onClick={onManualOrder}>
            Orden manual
          </button>
        )}
      </div>
      <div className="roadmap-filters" role="group" aria-label="Filtros del Backlog">
        <FilterSelect
          label="Filtrar por estado"
          value={filters.status}
          onChange={(status) => update({ status })}
          options={statusOptions}
          empty="Todos los estados"
        />
        <FilterSelect
          label="Filtrar por prioridad"
          value={filters.priority}
          onChange={(priority) => update({ priority })}
          options={priorityOptions}
          empty="Todas las prioridades"
        />
        <FilterSelect
          label="Filtrar por tipo"
          value={filters.type}
          onChange={(type) => update({ type })}
          options={typeOptions}
          empty="Todos los tipos"
        />
        <FilterSelect
          label="Filtrar por responsable"
          value={filters.assignee}
          onChange={(assignee) => update({ assignee })}
          options={[
            ['unassigned', 'Sin responsable'],
            ...snapshot.members.map(({ id, label }): [string, string] => [id, label]),
          ]}
          empty="Todos los responsables"
        />
        <FilterSelect
          label="Filtrar por WBS"
          value={filters.wbs}
          onChange={(wbs) => update({ wbs })}
          options={linkOptions(items)}
          empty="Todo el WBS"
        />
        <FilterSelect
          label="Filtrar por hito"
          value={filters.milestone}
          onChange={(milestone) => update({ milestone })}
          options={linkOptions(milestones)}
          empty="Todos los hitos"
        />
        <button className="button button-secondary" type="button" onClick={clear}>
          Limpiar filtros
        </button>
      </div>
      <div className="backlog-counts muted" role="status">
        <strong>
          {showing} de {snapshot.tasks.length} tareas
        </strong>
        {statusOptions.map(([status, label]) => (
          <span key={status}>
            {label}: {counts[status]}
          </span>
        ))}
        <span>Archivadas: {archived}</span>
      </div>
    </div>
  )
}
