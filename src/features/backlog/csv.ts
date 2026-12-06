import { encodeCsv } from '../../lib/csv'
import { taskCode, taskPriorityLabels, taskStatusLabels, taskTypeLabels } from './model'
import type { BacklogSnapshot } from './model'

const headers = [
  'Identificador',
  'Nombre',
  'Descripción',
  'Tipo',
  'Estado',
  'Prioridad',
  'Responsable',
  'Esfuerzo (horas)',
  'Fecha límite',
  'Criterios de aceptación',
  'WBS (UUID)',
  'Hito (UUID)',
  'Referencias',
  'Posición',
  'Autor (UUID)',
  'Creación',
  'Modificación',
  'Archivada el',
  'Archivada por (UUID)',
]

export function makeBacklogCsv({ tasks, members }: BacklogSnapshot) {
  const labels = new Map(members.map(({ id, label }) => [id, label]))
  return encodeCsv(
    headers,
    [...tasks]
      .sort((a, b) => a.position - b.position)
      .map((task) => [
        taskCode(task),
        task.name,
        task.description,
        taskTypeLabels[task.type],
        taskStatusLabels[task.status],
        taskPriorityLabels[task.priority],
        task.assignee_id ? (labels.get(task.assignee_id) ?? task.assignee_id) : '',
        task.estimated_hours ?? '',
        task.due_on ?? '',
        task.acceptance_notes,
        task.wbs_item_ids.join(' '),
        task.milestone_id ?? '',
        task.references
          .map(({ title, type, url }) => title + ' · ' + type + ' · ' + url)
          .join('\n'),
        task.position + 1,
        task.created_by,
        task.created_at,
        task.updated_at,
        task.archived_at ?? '',
        task.archived_by ?? '',
      ]),
  )
}
