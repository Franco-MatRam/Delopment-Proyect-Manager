import { z } from 'zod'
import { referenceFieldsSchema } from '../wbs/references'

export const statusLabels = {
  planned: 'Planificado',
  in_progress: 'En curso',
  blocked: 'Bloqueado',
  completed: 'Completado',
} as const
export const priorityLabels = { low: 'Baja', normal: 'Normal', high: 'Alta' } as const
export const statusSchema = z.enum(Object.keys(statusLabels) as (keyof typeof statusLabels)[])
export const prioritySchema = z.enum(Object.keys(priorityLabels) as (keyof typeof priorityLabels)[])

const uuid = z.uuid().transform((value) => value.toLowerCase())
const date = z.iso
  .date('Usa una fecha válida.')
  .refine((value) => !value.startsWith('0000-'), 'Usa un año entre 1 y 9999.')
  .nullable()
const timestamp = z.iso.datetime({ offset: true }).refine((value) => {
  const year = Date.parse(value)
  return (
    !value.startsWith('0000-') &&
    year >= Date.parse('0001-01-01T00:00:00Z') &&
    year < Date.parse('+010000-01-01T00:00:00Z') &&
    !/[+-](1[6-9]|2[0-3]):/.test(value)
  )
}, 'Usa una fecha administrativa ISO válida.')
const version = z.int().positive().max(2147483647)
function text(max: number, required = false) {
  const value = required ? z.string().trim().min(1, 'Escribe un nombre.') : z.string()
  return value
    .max(max, 'Máximo ' + max + ' caracteres.')
    .refine((entry) => !/[\0\p{Cs}]/u.test(entry), 'El texto contiene caracteres no válidos.')
}

export const MAX_MILESTONE_REFERENCES = 50
const wbsLinks = z
  .array(uuid)
  .max(2000, 'El hito admite hasta 2000 vínculos WBS.')
  .refine((ids) => new Set(ids).size === ids.length, 'Hay elementos WBS vinculados más de una vez.')
  .transform((ids) => ids.sort())
const commonFields = {
  name: text(120, true),
  description: text(4000),
  objective: text(4000),
  deliverable: text(4000),
}
export const phaseFieldsSchema = z
  .object({ ...commonFields, start_on: date, end_on: date })
  .refine(({ start_on, end_on }) => !start_on || !end_on || start_on <= end_on, {
    path: ['end_on'],
    message: 'La fecha de fin no puede ser anterior a la de inicio.',
  })
export const milestoneFieldsSchema = z.object({
  ...commonFields,
  phase_id: uuid.nullable(),
  acceptance_notes: text(4000),
  target_on: date,
  priority: prioritySchema,
  status: statusSchema,
  progress: z
    .int('Usa un porcentaje entero.')
    .min(0, 'El avance mínimo es 0 %.')
    .max(100, 'El avance máximo es 100 %.'),
  wbs_item_ids: wbsLinks,
  references: z.array(referenceFieldsSchema).max(MAX_MILESTONE_REFERENCES),
  notes: text(4000),
})

const portableFields = {
  id: uuid,
  position: z.int().min(0).max(2147483647),
  created_at: timestamp,
  updated_at: timestamp,
  archived_at: timestamp.nullable(),
}
const recordFields = { project_id: uuid, created_by: uuid, version }
const portablePhaseSchema = phaseFieldsSchema.safeExtend(portableFields)
const portableMilestoneSchema = milestoneFieldsSchema.extend(portableFields)
export const phaseSchema = portablePhaseSchema.safeExtend(recordFields)
export const milestoneSchema = portableMilestoneSchema.extend(recordFields)
export const roadmapRecordSchema = z.union([milestoneSchema, phaseSchema])
export const roadmapSnapshotSchema = z.object({
  phases: z.array(phaseSchema),
  milestones: z.array(milestoneSchema),
})
export const portableRoadmapSchema = z.object({
  phases: z.array(portablePhaseSchema).max(2000),
  milestones: z.array(portableMilestoneSchema).max(2000),
})

const target = { projectId: uuid, id: uuid }
const versioned = { ...target, expectedVersion: version }
const entity = z.enum(['phase', 'milestone'])
export const roadmapCommandSchema = z.union([
  z.object({
    kind: z.literal('save'),
    ...target,
    expectedVersion: version.nullable(),
    entity: z.literal('phase'),
    fields: phaseFieldsSchema,
  }),
  z.object({
    kind: z.literal('save'),
    ...target,
    expectedVersion: version.nullable(),
    entity: z.literal('milestone'),
    fields: milestoneFieldsSchema,
  }),
  z.object({ kind: z.literal('archive'), ...versioned, entity, archived: z.boolean() }),
  z.object({
    kind: z.literal('reorder'),
    ...versioned,
    entity,
    peerId: uuid,
    peerVersion: version,
  }),
])

export type RoadmapEntity = z.infer<typeof entity>
export type PhaseFields = z.infer<typeof phaseFieldsSchema>
export type MilestoneFields = z.infer<typeof milestoneFieldsSchema>
export type RoadmapPhase = z.infer<typeof phaseSchema>
export type RoadmapMilestone = z.infer<typeof milestoneSchema>
export type RoadmapRecord = RoadmapPhase | RoadmapMilestone
export type RoadmapSnapshot = z.infer<typeof roadmapSnapshotSchema>
export type RoadmapCommand = z.infer<typeof roadmapCommandSchema>
export type PortableRoadmap = z.infer<typeof portableRoadmapSchema>

export const emptyRoadmap: RoadmapSnapshot = { phases: [], milestones: [] }
const commonDefaults = { name: '', description: '', objective: '', deliverable: '' }
export const emptyPhase: PhaseFields = { ...commonDefaults, start_on: null, end_on: null }
export const emptyMilestone: MilestoneFields = {
  ...commonDefaults,
  phase_id: null,
  acceptance_notes: '',
  target_on: null,
  priority: 'normal',
  status: 'planned',
  progress: 0,
  wbs_item_ids: [],
  references: [],
  notes: '',
}

export function isMilestone(record: RoadmapRecord): record is RoadmapMilestone {
  return 'phase_id' in record
}

export function roadmapEntity(record: RoadmapRecord): RoadmapEntity {
  return isMilestone(record) ? 'milestone' : 'phase'
}

export function findRoadmapRecord(
  data: RoadmapSnapshot,
  target: { entity: RoadmapEntity; id: string },
) {
  return (target.entity === 'phase' ? data.phases : data.milestones).find(
    ({ id }) => id === target.id,
  )
}

export function effectiveArchive(record: RoadmapRecord, phase?: RoadmapPhase) {
  return Boolean(record.archived_at || (isMilestone(record) && phase?.archived_at))
}
