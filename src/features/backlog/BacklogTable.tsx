import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { formatRoadmapDate } from '../roadmap/calendar'
import { taskCode, taskPriorityLabels, taskStatusLabels, taskTypeLabels } from './model'
import type { BacklogTask } from './model'
import type { BacklogSort, SortColumn } from './views'

const columns: { column: SortColumn; label: string }[] = [
  { column: 'task_number', label: 'ID' },
  { column: 'name', label: 'Nombre' },
  { column: 'status', label: 'Estado' },
  { column: 'priority', label: 'Prioridad' },
  { column: 'type', label: 'Tipo' },
  { column: 'due_on', label: 'Vencimiento' },
]

export function BacklogTable({
  tasks,
  sort,
  onSort,
  selection,
  focused,
  onOpen,
  onToggle,
  onToggleAll,
  disabled,
}: {
  tasks: BacklogTask[]
  sort: BacklogSort
  onSort: (column: SortColumn) => void
  selection: ReadonlyMap<string, number>
  focused: string | null
  onOpen: (task: BacklogTask) => void
  onToggle: (task: BacklogTask) => void
  onToggleAll: (tasks: BacklogTask[]) => void
  disabled: boolean
}) {
  const count = tasks.filter(({ id }) => selection.has(id)).length
  return (
    <div className="roadmap-scroll">
      <table className="backlog-table" aria-label="Tareas del Backlog">
        <thead>
          <tr>
            <th scope="col">
              <input
                type="checkbox"
                aria-label="Seleccionar tareas visibles"
                checked={tasks.length > 0 && count === tasks.length}
                disabled={disabled || !tasks.length}
                ref={(input) => {
                  if (input) input.indeterminate = count > 0 && count < tasks.length
                }}
                onChange={() => onToggleAll(tasks)}
              />
            </th>
            {columns.map(({ column, label }) => {
              const active = sort?.column === column
              const Direction = active ? (sort.descending ? ArrowDown : ArrowUp) : ChevronsUpDown
              return (
                <th
                  key={column}
                  scope="col"
                  aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}
                >
                  <button className="table-sort" type="button" onClick={() => onSort(column)}>
                    {label} <Direction size={13} aria-hidden />
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <tr
              key={task.id}
              data-focused={task.id === focused}
              data-selected={selection.has(task.id)}
            >
              <td>
                <input
                  type="checkbox"
                  aria-label={'Seleccionar ' + taskCode(task)}
                  checked={selection.has(task.id)}
                  disabled={disabled}
                  onChange={() => onToggle(task)}
                />
              </td>
              <td className="backlog-id">{taskCode(task)}</td>
              <td className="backlog-name">
                <button
                  type="button"
                  className="backlog-open"
                  disabled={disabled}
                  aria-current={task.id === focused ? 'true' : undefined}
                  onClick={() => onOpen(task)}
                >
                  {task.name}
                </button>
                {task.archived_at && <small className="muted">Archivada</small>}
              </td>
              <td>
                <span className={'backlog-tag status-' + task.status}>
                  {taskStatusLabels[task.status]}
                </span>
              </td>
              <td>
                <span className={'backlog-tag priority-' + task.priority}>
                  {taskPriorityLabels[task.priority]}
                </span>
              </td>
              <td>{taskTypeLabels[task.type]}</td>
              <td>
                {task.due_on ? (
                  <time dateTime={task.due_on}>{formatRoadmapDate(task.due_on)}</time>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!tasks.length && (
        <div className="empty-state">
          <p>No hay tareas que mostrar.</p>
        </div>
      )}
    </div>
  )
}
