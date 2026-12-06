import { normalizeSearch } from '../wbs/tree'
import { effectiveArchive } from './model'
import type {
  RoadmapMilestone,
  RoadmapPhase,
  RoadmapRecord,
  RoadmapSnapshot,
  priorityLabels,
  statusLabels,
} from './model'

export type RoadmapFilters = {
  search: string
  archived: boolean
  phase: string
  status: keyof typeof statusLabels | ''
  priority: keyof typeof priorityLabels | ''
}
export const initialFilters: RoadmapFilters = {
  search: '',
  archived: false,
  phase: '',
  status: '',
  priority: '',
}

export type RoadmapGroup = {
  phase: RoadmapPhase | null
  showPhase: boolean
  milestones: RoadmapMilestone[]
}

export function byPosition(a: RoadmapRecord, b: RoadmapRecord) {
  return a.position - b.position || a.id.localeCompare(b.id)
}

function searchable(record: RoadmapRecord) {
  return normalizeSearch(
    [record.name, record.description, record.objective, record.deliverable].join(' '),
  )
}

export function roadmapGroups(data: RoadmapSnapshot, filters: RoadmapFilters): RoadmapGroup[] {
  const term = normalizeSearch(filters.search)
  const phases = [...data.phases].sort(byPosition)
  const groups = new Map<string | null, RoadmapGroup>(
    phases.map((phase) => [
      phase.id,
      {
        phase,
        showPhase:
          Boolean(phase.archived_at) === filters.archived &&
          (!filters.phase || filters.phase === phase.id) &&
          !filters.status &&
          !filters.priority &&
          searchable(phase).includes(term),
        milestones: [],
      },
    ]),
  )
  groups.set(null, { phase: null, showPhase: false, milestones: [] })
  const matchingPhases = new Set(
    phases.filter((phase) => searchable(phase).includes(term)).map(({ id }) => id),
  )

  for (const milestone of [...data.milestones].sort(byPosition)) {
    const group = groups.get(milestone.phase_id)
    if (!group) continue
    if (
      effectiveArchive(milestone, group.phase ?? undefined) !== filters.archived ||
      (filters.phase && filters.phase !== (milestone.phase_id ?? 'unassigned')) ||
      (filters.status && filters.status !== milestone.status) ||
      (filters.priority && filters.priority !== milestone.priority)
    )
      continue

    const matchesPhase = milestone.phase_id && matchingPhases.has(milestone.phase_id)
    if (
      matchesPhase ||
      searchable(milestone).includes(term) ||
      normalizeSearch(milestone.acceptance_notes + ' ' + milestone.notes).includes(term)
    )
      group.milestones.push(milestone)
  }
  // A phase matched only via a milestone still anchors the group and its interval.
  return [...groups.values()].filter(
    ({ showPhase, milestones }) => showPhase || milestones.length > 0,
  )
}

export function roadmapNeighbors(data: RoadmapSnapshot, record: RoadmapRecord) {
  const siblings = (
    'phase_id' in record
      ? data.milestones.filter(({ phase_id }) => phase_id === record.phase_id)
      : data.phases
  )
    .filter(({ archived_at }) => !archived_at)
    .sort(byPosition)
  const index = siblings.findIndex(({ id }) => id === record.id)
  return {
    previous: index > 0 ? siblings[index - 1] : undefined,
    next: index >= 0 ? siblings[index + 1] : undefined,
  }
}
