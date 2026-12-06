import { isMilestone, milestoneFieldsSchema, phaseFieldsSchema } from './model'
import type { MilestoneFields, PhaseFields, RoadmapRecord } from './model'

type DraftTarget = { id: string; expectedVersion: number | null }
export type RoadmapDraft =
  | (DraftTarget & { entity: 'phase'; fields: PhaseFields })
  | (DraftTarget & { entity: 'milestone'; fields: MilestoneFields })

export function draftFromRecord(record: RoadmapRecord): RoadmapDraft {
  const target = { id: record.id, expectedVersion: record.version }
  return isMilestone(record)
    ? { ...target, entity: 'milestone', fields: milestoneFieldsSchema.parse(record) }
    : { ...target, entity: 'phase', fields: phaseFieldsSchema.parse(record) }
}
