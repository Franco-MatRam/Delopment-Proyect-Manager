import { z } from 'zod'
import { activityLabels } from '../wbs/activity'
import { roadmapRecordSchema } from './model'

const cursor = z.object({ id: z.uuid(), created_at: z.iso.datetime({ offset: true }) })
const action = z.enum(['created', 'updated', 'archived', 'restored', 'reordered', 'imported'])
export const roadmapActivityQuerySchema = z.object({
  projectId: z.uuid(),
  target: z.object({ entity: z.enum(['phase', 'milestone']), id: z.uuid() }).optional(),
  before: cursor.optional(),
})
export const roadmapEventSchema = cursor.extend({
  project_id: z.uuid(),
  actor_id: z.uuid().nullable(),
  actor_name: z.string(),
  entity_type: z.enum(['phase', 'milestone']),
  entity_id: z.uuid(),
  action,
  previous_data: roadmapRecordSchema.nullable(),
  new_data: roadmapRecordSchema,
})
export const roadmapActivityPageSchema = z.object({
  events: z.array(roadmapEventSchema),
  next: cursor.nullable(),
})

export { activityLabels }
export type RoadmapActivityQuery = z.infer<typeof roadmapActivityQuerySchema>
export type RoadmapActivityPage = z.infer<typeof roadmapActivityPageSchema>
export type RoadmapEvent = z.infer<typeof roadmapEventSchema>
