import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isConflict, WorkspaceError } from '../../lib/errors'
import type { WorkspaceRepository } from '../../lib/repository'
import { wbsItemsKey } from '../wbs/queries'
import { emptyRoadmap } from './model'
import type { RoadmapCommand, RoadmapRecord, RoadmapSnapshot } from './model'

export const roadmapKey = (projectId: string) => ['roadmap', projectId] as const
export const roadmapActivityKey = (projectId: string) => ['roadmap-activity', projectId] as const

function mergeChanges<T extends RoadmapRecord>(current: T[], changes: T[]) {
  const entries = new Map(current.map((entry) => [entry.id, entry]))
  for (const entry of changes) {
    if ((entries.get(entry.id)?.version ?? 0) <= entry.version) entries.set(entry.id, entry)
  }
  return [...entries.values()]
}

export function useRoadmap(repository: WorkspaceRepository, projectId: string) {
  const client = useQueryClient()
  const queryKey = roadmapKey(projectId)
  const data = useQuery({ queryKey, queryFn: () => repository.readRoadmap(projectId) })
  const mutation = useMutation({
    mutationFn: (command: RoadmapCommand) => repository.changeRoadmap(command),
    onMutate: () => client.cancelQueries({ queryKey }),
    onSuccess: (saved) => {
      client.setQueryData<RoadmapSnapshot>(queryKey, (current = emptyRoadmap) => ({
        phases: mergeChanges(current.phases, saved.phases),
        milestones: mergeChanges(current.milestones, saved.milestones),
      }))
      void client.invalidateQueries({ queryKey })
      void client.invalidateQueries({ queryKey: roadmapActivityKey(projectId) })
    },
    onError: (error) => {
      // A rejected link can be caused by a WBS change in another session.
      void client.invalidateQueries({ queryKey: wbsItemsKey(projectId) })
      if (
        isConflict(error) ||
        (error instanceof WorkspaceError &&
          ['roadmap_phase', 'phase_archived', 'item_archived'].includes(error.code))
      )
        void client.invalidateQueries({ queryKey })
    },
  })
  return { data, mutation }
}
