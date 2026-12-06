import { z } from 'zod'
import { taskSchema } from './model'

const cursor = z.object({ id: z.uuid(), created_at: z.iso.datetime({ offset: true }) })
export const backlogActionLabels = {
  created: 'Creación',
  updated: 'Edición',
  duplicated: 'Duplicación',
  reordered: 'Reordenación',
  archived: 'Archivado',
  restored: 'Restauración',
  imported: 'Recuperación',
  wbs_unlinked: 'Desvinculación por eliminación WBS',
  assignee_removed: 'Responsable retirado del proyecto',
}
const action = z.enum(Object.keys(backlogActionLabels) as (keyof typeof backlogActionLabels)[])
export const backlogActivityQuerySchema = z.object({
  projectId: z.uuid(),
  taskId: z.uuid().optional(),
  before: cursor.optional(),
})
export const backlogEventSchema = cursor.extend({
  project_id: z.uuid(),
  task_id: z.uuid(),
  actor_id: z.uuid().nullable(),
  actor_name: z.string(),
  operation_id: z.uuid(),
  action,
  previous_data: taskSchema.nullable(),
  new_data: taskSchema,
})
export const backlogActivityPageSchema = z.object({
  events: z.array(backlogEventSchema),
  next: cursor.nullable(),
})
export type BacklogEvent = z.infer<typeof backlogEventSchema>
export type BacklogActivityPage = z.infer<typeof backlogActivityPageSchema>
export type BacklogActivityQuery = z.infer<typeof backlogActivityQuerySchema>
