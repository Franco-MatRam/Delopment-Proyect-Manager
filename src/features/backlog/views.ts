import { taskCode, taskPrioritySchema, taskStatusSchema, taskTypeLabels } from './model'
import type { BacklogTask, TaskPriority, TaskStatus } from './model'

export type BacklogFilters = {
  query: string
  visibility: 'active' | 'archived' | 'all'
  status: TaskStatus | ''
  priority: TaskPriority | ''
  type: BacklogTask['type'] | ''
  assignee: string
  wbs: string
  milestone: string
}
export const emptyFilters: BacklogFilters = {
  query: '',
  visibility: 'active',
  status: '',
  priority: '',
  type: '',
  assignee: '',
  wbs: '',
  milestone: '',
}
export type SortColumn = 'task_number' | 'name' | 'status' | 'priority' | 'type' | 'due_on'
export type BacklogSort = { column: SortColumn; descending: boolean } | null
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' })
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function compare(a: BacklogTask, b: BacklogTask, column: SortColumn) {
  if (column === 'status')
    return taskStatusSchema.options.indexOf(a.status) - taskStatusSchema.options.indexOf(b.status)
  if (column === 'priority')
    return (
      taskPrioritySchema.options.indexOf(a.priority) -
      taskPrioritySchema.options.indexOf(b.priority)
    )
  if (column === 'type') return collator.compare(taskTypeLabels[a.type], taskTypeLabels[b.type])
  return collator.compare(String(a[column] ?? ''), String(b[column] ?? ''))
}

export function filterTasks(tasks: BacklogTask[], filters: BacklogFilters, sort: BacklogSort) {
  const terms = normalize(filters.query.trim()).split(/\s+/).filter(Boolean)
  return tasks
    .filter((task) => {
      if (
        filters.visibility !== 'all' &&
        Boolean(task.archived_at) !== (filters.visibility === 'archived')
      )
        return false
      if (filters.status && task.status !== filters.status) return false
      if (filters.priority && task.priority !== filters.priority) return false
      if (filters.type && task.type !== filters.type) return false
      if (filters.assignee && (task.assignee_id ?? 'unassigned') !== filters.assignee) return false
      if (filters.wbs && !task.wbs_item_ids.includes(filters.wbs)) return false
      if (filters.milestone && task.milestone_id !== filters.milestone) return false
      const haystack = normalize(taskCode(task) + ' ' + task.name + ' ' + task.description)
      return terms.every((term) => haystack.includes(term))
    })
    .sort(
      (a, b) =>
        (sort ? compare(a, b, sort.column) * (sort.descending ? -1 : 1) : 0) ||
        a.position - b.position,
    )
}

export function linkedUrl(module: 'wbs' | 'roadmap' | 'backlog', projectId: string, focus: string) {
  return '/' + module + '?' + new URLSearchParams({ project: projectId, focus })
}
