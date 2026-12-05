import { z } from 'zod'

export const activityLabels = {
  created: 'Creación',
  updated: 'Edición de propiedades',
  renamed: 'Cambio de nombre',
  moved: 'Movimiento entre ramas',
  reordered: 'Reordenamiento',
  duplicated: 'Duplicación',
  archived: 'Archivado',
  restored: 'Restauración',
  deleted: 'Eliminación permanente',
  reference_created: 'Referencia añadida',
  reference_updated: 'Referencia editada',
  reference_deleted: 'Referencia eliminada',
  imported: 'Importación',
} as const

export const activityActionSchema = z.enum(Object.keys(activityLabels) as ActivityAction[])

const timestamp = z.iso.datetime({ offset: true })
const cursorSchema = z.object({ created_at: timestamp, id: z.uuid() })
export const ACTIVITY_PAGE_SIZE = 30

export const activityQuerySchema = z.object({
  projectId: z.uuid(),
  itemId: z.uuid().optional(),
  action: activityActionSchema.optional(),
  since: timestamp.optional(),
  before: cursorSchema.optional(),
})

const snapshotSchema = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
  .nullable()
export const activitySchema = cursorSchema.extend({
  project_id: z.uuid(),
  item_id: z.uuid().nullable(),
  actor_id: z.uuid().nullable(),
  actor_name: z.string(),
  entity_type: z.enum(['project', 'wbs_item', 'wbs_reference']),
  entity_id: z.uuid(),
  action: activityActionSchema,
  previous_data: snapshotSchema,
  new_data: snapshotSchema,
  operation_id: z.string().nullable(),
})

export const activityPageSchema = z.object({
  events: z.array(activitySchema),
  next: cursorSchema.nullable(),
})

export type ActivityAction = keyof typeof activityLabels
export type ActivityQuery = z.infer<typeof activityQuerySchema>
export type ActivityEvent = z.infer<typeof activitySchema>
export type ActivityPage = z.infer<typeof activityPageSchema>
