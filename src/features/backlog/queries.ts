import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { WorkspaceRepository } from '../../lib/repository'
import { roadmapKey } from '../roadmap/queries'
import { wbsItemsKey } from '../wbs/queries'
import type { BacklogCommand, BacklogSnapshot } from './model'

export const backlogKey = (projectId: string) => ['backlog', projectId] as const
export const backlogActivityKey = (projectId: string) => ['backlog-activity', projectId] as const

export function useBacklog(repository: WorkspaceRepository, projectId: string, enabled = true) {
  return useQuery({
    queryKey: backlogKey(projectId),
    queryFn: () => repository.readBacklog(projectId),
    enabled,
  })
}

export function useBacklogMutation(repository: WorkspaceRepository, projectId: string) {
  const client = useQueryClient()
  const queryKey = backlogKey(projectId)
  return useMutation({
    mutationFn: (command: BacklogCommand) => repository.changeBacklog(command),
    onMutate: () => client.cancelQueries({ queryKey }),
    onSuccess: (changes) => {
      client.setQueryData<BacklogSnapshot>(queryKey, (current) => {
        if (!current) return current
        const tasks = new Map(current.tasks.map((task) => [task.id, task]))
        for (const task of changes) {
          if ((tasks.get(task.id)?.version ?? 0) <= task.version) tasks.set(task.id, task)
        }
        return { ...current, tasks: [...tasks.values()] }
      })
      void client.invalidateQueries({ queryKey })
      void client.invalidateQueries({ queryKey: backlogActivityKey(projectId) })
    },
    onError: () => {
      void client.invalidateQueries({ queryKey })
      void client.invalidateQueries({ queryKey: wbsItemsKey(projectId) })
      void client.invalidateQueries({ queryKey: roadmapKey(projectId) })
    },
  })
}
