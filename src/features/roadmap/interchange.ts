import { portableRoadmapSchema } from './model'
import type { PortableRoadmap, RoadmapSnapshot } from './model'

export function findRoadmapError(roadmap: PortableRoadmap, itemIds: ReadonlySet<string>) {
  const phases = new Set(roadmap.phases.map(({ id }) => id))
  const records = [...roadmap.phases, ...roadmap.milestones]
  if (new Set(records.map(({ id }) => id)).size !== records.length)
    return 'El Roadmap tiene identificadores duplicados.'

  const phasePositions = new Set(roadmap.phases.map(({ position }) => position))
  const milestonePositions = new Set(
    roadmap.milestones.map(({ phase_id, position }) => (phase_id ?? '') + ':' + position),
  )
  if (
    phasePositions.size !== roadmap.phases.length ||
    milestonePositions.size !== roadmap.milestones.length
  )
    return 'El Roadmap tiene posiciones duplicadas dentro de un grupo.'

  for (const milestone of roadmap.milestones) {
    if (milestone.phase_id && !phases.has(milestone.phase_id))
      return 'El hito «' + milestone.name + '» tiene una fase que no figura en la copia.'
    if (milestone.wbs_item_ids.some((id) => !itemIds.has(id)))
      return 'El hito «' + milestone.name + '» tiene un vínculo WBS que no figura en la copia.'
  }
  return null
}

export function portableRoadmap(snapshot: RoadmapSnapshot) {
  return portableRoadmapSchema.safeParse(snapshot)
}

export function remapRoadmap(
  data: PortableRoadmap,
  items: ReadonlyMap<string, string>,
  keep: boolean,
) {
  const phaseIds = new Map(data.phases.map(({ id }) => [id, keep ? id : crypto.randomUUID()]))
  return {
    phases: data.phases.map((phase) => ({ ...phase, id: phaseIds.get(phase.id)! })),
    milestones: data.milestones.map((milestone) => ({
      ...milestone,
      id: keep ? milestone.id : crypto.randomUUID(),
      phase_id: milestone.phase_id ? phaseIds.get(milestone.phase_id)! : null,
      wbs_item_ids: milestone.wbs_item_ids.map((id) => items.get(id)!).sort(),
    })),
  } satisfies PortableRoadmap
}
