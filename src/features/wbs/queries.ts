import { useMutation, useQueryClient } from '@tanstack/react-query'
import { projectsKey } from '../../app/workspace-context'
import { isConflict } from '../../lib/errors'
import type { WorkspaceRepository } from '../../lib/repository'
import type { Project } from '../projects/model'
import type { ImportRequest } from './interchange'

export const wbsItemsKey = (projectId: string) => ['wbs-items', projectId] as const
export const activityKey = (projectId: string) => ['wbs-activity', projectId] as const
export const referencesKey = (projectId: string) => ['wbs-references', projectId] as const

export function useStructureImport(repository: WorkspaceRepository) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (request: ImportRequest) => repository.importStructure(request),
    onSuccess: (project, { destination }) => {
      if (destination.kind === 'new') {
        client.setQueryData<Project[]>(projectsKey, (current = []) =>
          current.some(({ id }) => id === project.id) ? current : [...current, project],
        )
        void client.invalidateQueries({ queryKey: projectsKey })
      }
      void client.invalidateQueries({ queryKey: referencesKey(project.id) })
      void client.invalidateQueries({ queryKey: activityKey(project.id) })
      return client.invalidateQueries({ queryKey: wbsItemsKey(project.id) })
    },
    onError: (error, { projectId }) => {
      if (isConflict(error)) void client.invalidateQueries({ queryKey: wbsItemsKey(projectId) })
    },
  })
}
