import { z } from 'zod'
import { referenceFieldsSchema } from '../wbs/references'

export const taskTypeSchema = z.enum(['task', 'feature', 'bug', 'improvement', 'research'])
export const taskStatusSchema = z.enum(['backlog', 'todo', 'in_progress', 'in_review', 'done'])
export const taskPrioritySchema = z.enum(['critical', 'high', 'medium', 'low', 'none'])

export type TaskStatus = z.infer<typeof taskStatusSchema>
export type TaskPriority = z.infer<typeof taskPrioritySchema>

export const taskTypeLabels = {
  task: 'Tarea',
  feature: 'Funcionalidad',
  bug: 'Error',
  improvement: 'Mejora',
  research: 'Investigación',
} satisfies Record<z.infer<typeof taskTypeSchema>, string>

export const taskStatusLabels: Record<TaskStatus, string> = {
  backlog: 'Backlog',
  todo: 'Por hacer',
  in_progress: 'En progreso',
  in_review: 'En revisión',
  done: 'Completada',
}
export const taskPriorityLabels: Record<TaskPriority, string> = {
  critical: 'Crítica',
  high: 'Alta',
  medium: 'Media',
  low: 'Baja',
  none: 'Sin prioridad',
}

const uuid = z.uuid().transform((value) => value.toLowerCase())
const int = z.int().min(1).max(2147483647)
const portableText = (value: string) => !/[\0\p{Cs}]/u.test(value)
const timestamp = z.iso.datetime({ offset: true }).refine((value) => {
  const time = Date.parse(value)
  return (
    time >= Date.parse('0001-01-01T00:00:00Z') &&
    time < Date.parse('+010000-01-01T00:00:00Z') &&
    !/[+-](1[6-9]|2[0-3]):\d{2}$/.test(value)
  )
})
const notes = z
  .string()
  .max(4000, 'Máximo 4000 caracteres.')
  .refine(portableText, 'El texto contiene caracteres no válidos.')
export const MAX_TASK_REFERENCES = 50
const portableFields = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Escribe un nombre.')
    .max(120, 'Máximo 120 caracteres.')
    .refine(portableText, 'El nombre contiene caracteres no válidos.'),
  description: notes,
  type: taskTypeSchema,
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  estimated_hours: z
    .number()
    .min(0)
    .max(999999.99)
    .refine((number) => Number(number.toFixed(2)) === number, 'Usa hasta dos decimales.')
    .nullable(),
  due_on: z.iso
    .date()
    .refine((date) => !date.startsWith('0000-'), 'Usa una fecha válida.')
    .nullable(),
  acceptance_notes: notes,
  wbs_item_ids: z
    .array(uuid)
    .max(2000)
    .refine((ids) => new Set(ids).size === ids.length, 'No repitas vínculos WBS.')
    .transform((ids) => ids.sort()),
  milestone_id: uuid.nullable(),
  references: z.array(referenceFieldsSchema).max(MAX_TASK_REFERENCES),
})
export const taskFieldsSchema = portableFields.extend({ assignee_id: uuid.nullable() })
export type TaskFields = z.infer<typeof taskFieldsSchema>

const taskRecord = {
  id: uuid,
  task_number: int,
  position: z.int().min(0).max(2147483647),
  created_at: timestamp,
  updated_at: timestamp,
  archived_at: timestamp.nullable(),
}
export const portableTaskSchema = portableFields.extend(taskRecord)
export const portableBacklogSchema = z.array(portableTaskSchema)
export const taskSchema = taskFieldsSchema.extend({
  ...taskRecord,
  project_id: uuid,
  created_by: uuid,
  archived_by: uuid.nullable(),
  version: int,
})
const memberSchema = z.object({ id: uuid, label: z.string() })
export const backlogSnapshotSchema = z.object({
  tasks: z.array(taskSchema),
  members: z.array(memberSchema),
})
export type BacklogTask = z.infer<typeof taskSchema>
export type BacklogSnapshot = z.infer<typeof backlogSnapshotSchema>
export type PortableBacklog = z.infer<typeof portableBacklogSchema>

export const emptyTask: TaskFields = {
  name: '',
  description: '',
  type: 'task',
  status: 'backlog',
  priority: 'none',
  estimated_hours: null,
  due_on: null,
  acceptance_notes: '',
  assignee_id: null,
  wbs_item_ids: [],
  milestone_id: null,
  references: [],
}

const project = { projectId: uuid }
const revision = z.object({ id: uuid, expectedVersion: int })
const targets = z
  .array(revision)
  .min(1)
  .refine((entries) => new Set(entries.map(({ id }) => id)).size === entries.length)
const change = z.discriminatedUnion('field', [
  z.object({ field: z.literal('status'), value: taskStatusSchema }),
  z.object({ field: z.literal('priority'), value: taskPrioritySchema }),
  z.object({ field: z.literal('archived'), value: z.boolean() }),
])
export const backlogCommandSchema = z.discriminatedUnion('kind', [
  z.object({
    ...project,
    kind: z.literal('save'),
    id: uuid,
    expectedVersion: int.nullable(),
    fields: taskFieldsSchema,
  }),
  z
    .object({ ...project, kind: z.literal('duplicate'), source: revision, id: uuid })
    .refine(({ source, id }) => source.id !== id),
  z
    .object({ ...project, kind: z.literal('reorder'), targets: z.tuple([revision, revision]) })
    .refine(({ targets: [first, second] }) => first.id !== second.id),
  z.object({ ...project, kind: z.literal('bulk'), targets, change }),
])
export type BacklogCommand = z.infer<typeof backlogCommandSchema>
export type TaskRevision = z.infer<typeof revision>

export const taskCode = (task: Pick<BacklogTask, 'task_number'>) => 'BL-' + task.task_number
export const taskRevision = ({ id, version }: BacklogTask): TaskRevision => ({
  id,
  expectedVersion: version,
})
export const taskFields = (task: BacklogTask): TaskFields => taskFieldsSchema.parse(task)
