import { useOutletContext } from 'react-router-dom'
import type { UseQueryResult } from '@tanstack/react-query'
import type { Project } from '../features/projects/model'
import type { WorkspaceRepository } from '../lib/repository'

export const projectsKey = ['projects'] as const

export type WorkspaceAccess =
  | { mode: 'demo'; repository: WorkspaceRepository }
  | {
      mode: 'supabase'
      repository: WorkspaceRepository
      email: string
      signOut: () => Promise<void>
    }

export type WorkspaceContext = {
  access: WorkspaceAccess
  project: Project | null
  projects: UseQueryResult<Project[]>
  unavailableProject: boolean
  selectProject: (projectId: string) => void
}

export function useWorkspace() {
  return useOutletContext<WorkspaceContext>()
}
