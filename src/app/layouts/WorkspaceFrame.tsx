import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useSearchParams } from 'react-router-dom'
import { version } from '../../../package.json'
import { useNetworkStatus } from '../../hooks/useNetworkStatus'
import { projectsKey } from '../workspace-context'
import type { WorkspaceAccess, WorkspaceContext } from '../workspace-context'
import { useWorkspaceRealtime } from '../useWorkspaceRealtime'
import { Sidebar } from './Sidebar'

export function WorkspaceFrame({ access }: { access: WorkspaceAccess }) {
  const [collapsed, setCollapsed] = useState(() => window.innerWidth <= 740)
  const [params, setParams] = useSearchParams()
  const online = useNetworkStatus()
  const projects = useQuery({
    queryKey: projectsKey,
    queryFn: () => access.repository.listProjects(),
  })
  const activeId = params.get('project')
  const project = activeId
    ? (projects.data?.find((entry) => entry.id === activeId) ?? null)
    : (projects.data?.[0] ?? null)
  const live = useWorkspaceRealtime(access, project?.id)

  const context: WorkspaceContext = {
    access,
    projects,
    project,
    unavailableProject: Boolean(activeId && projects.isSuccess && !project),
    selectProject: (projectId) => setParams({ project: projectId }),
  }

  let connection = { label: 'Supabase conectado', tone: 'good' }
  if (access.mode === 'demo') connection = { label: 'Demostración local', tone: 'info' }
  else if (!online) connection = { label: 'Sin conexión', tone: 'warning' }
  else if (projects.isError) connection = { label: 'Supabase no disponible', tone: 'warning' }
  else if (projects.isPending) connection = { label: 'Conectando', tone: 'neutral' }

  return (
    <div className={`workspace-frame ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <a
        className="skip-link"
        href="#workspace-content"
        onClick={(event) => {
          const content = document.getElementById('workspace-content')
          if (!content) return
          event.preventDefault()
          content.focus()
        }}
      >
        Saltar al contenido
      </a>
      <header className="app-chrome">
        <span className="app-title">Project Manager</span>
        <div className="chrome-meta">
          <span className="version-chip">v{version}</span>
          <span className={`connection-state tone-${connection.tone}`} role="status">
            <span className="state-dot" aria-hidden="true" />
            {connection.label}
          </span>
          {access.mode === 'supabase' && online && projects.isSuccess && (
            <span
              className={`realtime-status ${live ? 'tone-good' : 'tone-warning'}`}
              role="status"
            >
              {live ? 'En tiempo real' : 'Actualización periódica'}
            </span>
          )}
        </div>
      </header>
      <Sidebar
        projects={projects.data ?? []}
        project={project}
        collapsed={collapsed}
        toggleCollapsed={() => setCollapsed((value) => !value)}
        selectProject={context.selectProject}
      />
      <main className="workspace-content" id="workspace-content" tabIndex={-1}>
        <Outlet context={context} />
      </main>
    </div>
  )
}
