import template from '../../../docs/examples/software-project.json' with { type: 'json' }
import { readImportSource } from '../../features/wbs/interchange'
import type { Project, ProjectRecord } from '../../features/projects/model'
import type { BacklogEvent } from '../../features/backlog/activity'
import type { BacklogTask } from '../../features/backlog/model'
import type { RoadmapEvent } from '../../features/roadmap/activity'
import type { RoadmapSnapshot } from '../../features/roadmap/model'
import type { ActivityEvent } from '../../features/wbs/activity'
import type { ReservedPosition } from '../../features/wbs/batch'
import type { WbsItem } from '../../features/wbs/model'
import type { WbsReference } from '../../features/wbs/references'

const actorId = '86faa8c4-7cc1-483d-a043-caf3dfd316e0'
export const demoFocusId = '70ff0000-b5d8-40b7-b7ff-000000000005'
export const demoActorId = actorId

export type DemoWorkspace = {
  formatVersion: 1
  projects: Project[]
  items: WbsItem[]
  references: WbsReference[]
  activity: ActivityEvent[]
  reservedPositions: (ReservedPosition & { project_id: string })[]
  imports: { id: string; fingerprint: string }[]
  roadmap: RoadmapSnapshot
  roadmapActivity: RoadmapEvent[]
  backlog: BacklogTask[]
  backlogActivity: BacklogEvent[]
  backlogNumbers: Record<string, number>
}

export function createDemoSeed(): DemoWorkspace {
  const { documents } = readImportSource(JSON.stringify(template), true)
  const document = documents[0]
  if (document?.schemaVersion !== 3) throw new Error('Plantilla de demostración no válida.')

  const { project, items, references, roadmap, backlog } = document
  const metadata = { project_id: project.id, created_by: actorId, version: 1 }
  const date = document.exportedAt
  const record: ProjectRecord = {
    ...project,
    created_by: actorId,
    created_at: date,
    updated_at: date,
    archived_at: null,
  }
  return {
    formatVersion: 1,
    projects: [{ ...record, role: 'owner' }],
    items: items.map((item) => ({ ...item, ...metadata })),
    references: references.map((reference) => ({ ...reference, created_by: actorId })),
    roadmap: {
      phases: roadmap.phases.map((phase) => ({ ...phase, ...metadata })),
      milestones: roadmap.milestones.map((milestone) => ({ ...milestone, ...metadata })),
    },
    backlog: backlog.map((task) => ({
      ...task,
      ...metadata,
      assignee_id: null,
      archived_by: null,
    })),
    backlogNumbers: { [project.id]: Math.max(0, ...backlog.map(({ task_number }) => task_number)) },
    activity: [],
    roadmapActivity: [],
    backlogActivity: [],
    reservedPositions: [],
    imports: [],
  }
}
