import { roadmapActivityQuerySchema } from '../../features/roadmap/activity'
import type { RoadmapEvent } from '../../features/roadmap/activity'
import {
  findRoadmapRecord,
  isMilestone,
  milestoneFieldsSchema,
  phaseFieldsSchema,
  roadmapCommandSchema,
  roadmapEntity,
  roadmapSnapshotSchema,
} from '../../features/roadmap/model'
import type { PortableRoadmap, RoadmapRecord, RoadmapSnapshot } from '../../features/roadmap/model'
import { ACTIVITY_PAGE_SIZE } from '../../features/wbs/activity'
import { WorkspaceError } from '../errors'
import type { WorkspaceRepository } from '../repository'
import { demoActorId } from './seed'
import type { DemoWorkspace } from './seed'
import { getProject, nextTimestamp, withWorkspace } from './storage'

export function projectRoadmap(workspace: DemoWorkspace, projectId: string): RoadmapSnapshot {
  const parsed = roadmapSnapshotSchema.safeParse({
    phases: workspace.roadmap.phases.filter((entry) => entry.project_id === projectId),
    milestones: workspace.roadmap.milestones.filter((entry) => entry.project_id === projectId),
  })
  if (!parsed.success) throw new WorkspaceError('storage')
  return parsed.data
}

function recordChange(
  workspace: DemoWorkspace,
  before: RoadmapRecord | null,
  after: RoadmapRecord,
  action: RoadmapEvent['action'],
) {
  workspace.roadmapActivity.push({
    id: crypto.randomUUID(),
    project_id: after.project_id,
    actor_id: demoActorId,
    actor_name: 'Usuario local',
    entity_type: roadmapEntity(after),
    entity_id: after.id,
    action,
    previous_data: before,
    new_data: after,
    created_at: new Date().toISOString(),
  })
}

function sameFields(before: RoadmapRecord, after: RoadmapRecord) {
  const schema = isMilestone(after) ? milestoneFieldsSchema : phaseFieldsSchema
  return JSON.stringify(schema.parse(before)) === JSON.stringify(schema.parse(after))
}

function nextPosition(siblings: RoadmapRecord[]) {
  const position = siblings.reduce((next, entry) => Math.max(next, entry.position + 1), 0)
  if (position > 2147483647) throw new WorkspaceError('invalid_input')
  return position
}

function assertActivePhase(data: RoadmapSnapshot, phaseId: string | null) {
  if (!phaseId) return
  const phase = data.phases.find(({ id }) => id === phaseId)
  if (!phase) throw new WorkspaceError('roadmap_phase')
  if (phase.archived_at) throw new WorkspaceError('phase_archived')
}

function revise<T extends RoadmapRecord>(entry: T) {
  return { ...entry, version: entry.version + 1, updated_at: nextTimestamp(entry.updated_at) }
}

export function importDemoRoadmap(
  workspace: DemoWorkspace,
  projectId: string,
  data: PortableRoadmap,
) {
  const ids = new Set([...data.phases, ...data.milestones].map(({ id }) => id))
  if ([...workspace.roadmap.phases, ...workspace.roadmap.milestones].some(({ id }) => ids.has(id)))
    throw new WorkspaceError('import_collision')

  const metadata = { project_id: projectId, created_by: demoActorId, version: 1 }
  const phases = data.phases.map((entry) => ({ ...entry, ...metadata }))
  const milestones = data.milestones.map((entry) => ({ ...entry, ...metadata }))
  workspace.roadmap.phases.push(...phases)
  workspace.roadmap.milestones.push(...milestones)
  for (const entry of [...phases, ...milestones]) recordChange(workspace, null, entry, 'imported')
}

export const demoRoadmap: Pick<
  WorkspaceRepository,
  'readRoadmap' | 'changeRoadmap' | 'listRoadmapActivity'
> = {
  readRoadmap: (projectId) =>
    withWorkspace('readonly', (workspace) => {
      getProject(workspace, projectId)
      return projectRoadmap(workspace, projectId)
    }),

  changeRoadmap: (input) =>
    withWorkspace('readwrite', (workspace) => {
      const parsed = roadmapCommandSchema.safeParse(input)
      if (!parsed.success) throw new WorkspaceError('invalid_input')
      const command = parsed.data
      const { projectId, id, entity, expectedVersion } = command
      getProject(workspace, projectId, true)
      const data = projectRoadmap(workspace, projectId)
      const current = findRoadmapRecord(data, command)
      const changes: RoadmapSnapshot = { phases: [], milestones: [] }

      function commit(
        before: RoadmapRecord | null,
        after: RoadmapRecord,
        action: RoadmapEvent['action'],
      ) {
        if (isMilestone(after)) {
          const index = workspace.roadmap.milestones.findIndex((row) => row.id === after.id)
          if (index < 0) workspace.roadmap.milestones.push(after)
          else workspace.roadmap.milestones[index] = after
          changes.milestones.push(after)
        } else {
          const index = workspace.roadmap.phases.findIndex((row) => row.id === after.id)
          if (index < 0) workspace.roadmap.phases.push(after)
          else workspace.roadmap.phases[index] = after
          changes.phases.push(after)
        }
        recordChange(workspace, before, after, action)
      }

      function unchanged(entry: RoadmapRecord) {
        return isMilestone(entry)
          ? { ...changes, milestones: [entry] }
          : { ...changes, phases: [entry] }
      }

      if (expectedVersion !== null && current?.version !== expectedVersion)
        throw new WorkspaceError('conflict')

      if (command.kind === 'save') {
        const now = new Date().toISOString()
        const base = current
          ? revise(current)
          : {
              id,
              project_id: projectId,
              created_by: demoActorId,
              version: 1,
              created_at: now,
              updated_at: now,
              archived_at: null,
            }
        const creating = expectedVersion === null
        if (
          creating &&
          !current &&
          [...workspace.roadmap.phases, ...workspace.roadmap.milestones].some(
            (row) => row.id === id,
          )
        )
          throw new WorkspaceError('invalid_input')

        const fields = command.fields
        const phaseId = command.entity === 'milestone' ? command.fields.phase_id : null
        const sameGroup = current && (!isMilestone(current) || current.phase_id === phaseId)
        const position = sameGroup
          ? current.position
          : nextPosition(
              entity === 'phase'
                ? data.phases
                : data.milestones.filter((row) => row.phase_id === phaseId),
            )
        const updated = { ...base, ...fields, position } as RoadmapRecord
        if (creating && current) {
          if (
            current.created_by === demoActorId &&
            current.version === 1 &&
            sameFields(current, updated)
          )
            return unchanged(current)
          throw new WorkspaceError('conflict')
        }
        if (current?.archived_at) throw new WorkspaceError('item_archived')
        if (current && isMilestone(current)) assertActivePhase(data, current.phase_id)
        assertActivePhase(data, phaseId)
        if (isMilestone(updated)) {
          const knownIds = new Set(
            workspace.items.filter((item) => item.project_id === projectId).map((item) => item.id),
          )
          if (updated.wbs_item_ids.some((link) => !knownIds.has(link)))
            throw new WorkspaceError('roadmap_link')
        }
        if (current && sameFields(current, updated)) return unchanged(current)
        commit(current ?? null, updated, current ? 'updated' : 'created')
      } else if (current) {
        if (isMilestone(current)) assertActivePhase(data, current.phase_id)
        if (command.kind === 'archive') {
          if (Boolean(current.archived_at) === command.archived) return unchanged(current)
          const updated = revise(current)
          updated.archived_at = command.archived ? updated.updated_at : null
          commit(current, updated, command.archived ? 'archived' : 'restored')
        } else {
          const peer = findRoadmapRecord(data, { entity, id: command.peerId })
          if (peer?.version !== command.peerVersion) throw new WorkspaceError('conflict')
          if (current.archived_at || peer.archived_at) throw new WorkspaceError('item_archived')
          if (
            peer.id === id ||
            (isMilestone(current) && (!isMilestone(peer) || current.phase_id !== peer.phase_id))
          )
            throw new WorkspaceError('invalid_input')
          commit(current, { ...revise(current), position: peer.position }, 'reordered')
          commit(peer, { ...revise(peer), position: current.position }, 'reordered')
        }
      }
      return changes
    }),

  listRoadmapActivity: (input) =>
    withWorkspace('readonly', (workspace) => {
      const parsed = roadmapActivityQuerySchema.safeParse(input)
      if (!parsed.success) throw new WorkspaceError('invalid_input')
      const { projectId, target, before } = parsed.data
      getProject(workspace, projectId)
      const boundary = before ? Date.parse(before.created_at) : Infinity
      const matching = workspace.roadmapActivity
        .filter((entry) => {
          const time = Date.parse(entry.created_at)
          return (
            entry.project_id === projectId &&
            (!target || (entry.entity_type === target.entity && entry.entity_id === target.id)) &&
            (time < boundary || (before && time === boundary && entry.id < before.id))
          )
        })
        .sort(
          (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id),
        )
      const events = matching.slice(0, ACTIVITY_PAGE_SIZE)
      const last = events.at(-1)
      return {
        events,
        next:
          last && matching.length > ACTIVITY_PAGE_SIZE
            ? { created_at: last.created_at, id: last.id }
            : null,
      }
    }),
}
