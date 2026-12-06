import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { WorkspaceError, isConflict } from '../../lib/errors'
import type { CreateItem, UpdateItem, WorkspaceRepository } from '../../lib/repository'
import { backlogActivityKey, backlogKey } from '../backlog/queries'
import type { DeleteBranch, WbsBatch } from './batch'
import type { WbsItem } from './model'
import { activityKey, referencesKey, wbsItemsKey } from './queries'

type Command =
  | { action: 'create'; input: CreateItem }
  | { action: 'update'; input: UpdateItem }
  | { action: 'batch'; input: WbsBatch }
  | { action: 'delete'; input: DeleteBranch }

export function useWbsData(repository: WorkspaceRepository, projectId: string) {
  const client = useQueryClient()
  const key = wbsItemsKey(projectId)
  const items = useQuery({ queryKey: key, queryFn: () => repository.listItems(projectId) })
  const mutation = useMutation({
    mutationFn: async ({ action, input }: Command) => {
      switch (action) {
        case 'create':
          return [await repository.createItem(input)]
        case 'update':
          return [await repository.updateItem(input)]
        case 'batch':
          return repository.applyWbsBatch(input)
        case 'delete':
          await repository.deleteBranch(input)
          return []
      }
    },
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onSuccess: (saved, command) => {
      client.setQueryData<WbsItem[]>(key, (current = []) => {
        const byId = new Map(current.map((item) => [item.id, item]))
        if (command.action === 'delete')
          for (const { itemId } of command.input.targets) byId.delete(itemId)
        for (const item of saved) {
          if ((byId.get(item.id)?.version ?? 0) <= item.version) byId.set(item.id, item)
        }
        return Array.from(byId.values())
      })
      void client.invalidateQueries({ queryKey: key })
      void client.invalidateQueries({ queryKey: activityKey(projectId) })
      if (command.action === 'delete') {
        void client.invalidateQueries({ queryKey: backlogKey(projectId) })
        void client.invalidateQueries({ queryKey: backlogActivityKey(projectId) })
      }
      if (
        command.action === 'delete' ||
        (command.action === 'batch' && command.input.kind === 'duplicate')
      )
        void client.invalidateQueries({ queryKey: referencesKey(projectId) })
    },
    onError: (error, command) => {
      const archived =
        error instanceof WorkspaceError &&
        (error.code === 'parent_archived' || error.code === 'item_archived')
      if (
        isConflict(error) ||
        archived ||
        command.action === 'batch' ||
        command.action === 'delete'
      )
        void client.invalidateQueries({ queryKey: key })
    },
  })

  return { items, mutation }
}
