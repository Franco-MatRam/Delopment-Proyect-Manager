import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { Link } from 'react-router-dom'
import { InlineError, LoadingState } from '../../components/ui/Notice'
import { errorMessage } from '../../lib/errors'
import type { WorkspaceRepository } from '../../lib/repository'
import { taskCode, taskStatusLabels } from './model'
import { useBacklog } from './queries'
import { linkedUrl } from './views'

export function RelatedTasks({
  projectId,
  repository,
  kind,
  id,
}: {
  projectId: string
  repository: WorkspaceRepository
  kind: 'wbs' | 'milestone'
  id: string
}) {
  const [open, setOpen] = useState(false)
  const result = useBacklog(repository, projectId, open)
  const tasks = result.data?.tasks
    .filter((task) => (kind === 'wbs' ? task.wbs_item_ids.includes(id) : task.milestone_id === id))
    .sort((a, b) => a.position - b.position)
  return (
    <details className="wbs-references" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <ClipboardList size={14} aria-hidden /> Tareas relacionadas
        {tasks ? ' (' + tasks.length + ')' : ''}
      </summary>
      {open && (
        <div className="reference-content">
          {result.isPending && <LoadingState label="Cargando tareas…" />}
          {result.isError && (
            <>
              <InlineError>{errorMessage(result.error)}</InlineError>
              <button
                type="button"
                className="button button-secondary self-start"
                onClick={() => void result.refetch()}
              >
                Reintentar
              </button>
            </>
          )}
          {tasks?.length === 0 && <p className="muted">Sin tareas vinculadas.</p>}
          {tasks && tasks.length > 0 && (
            <>
              <ul className="reference-list">
                {tasks.slice(0, 5).map((task) => (
                  <li key={task.id}>
                    <div className="reference-title">
                      <Link to={linkedUrl('backlog', projectId, task.id)}>
                        {taskCode(task)} · {task.name}
                      </Link>
                      <small>
                        {taskStatusLabels[task.status]}
                        {task.archived_at ? ' · Archivada' : ''}
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
              <Link
                className="button button-secondary self-start"
                to={'/backlog?' + new URLSearchParams({ project: projectId, [kind]: id })}
              >
                Ver en Backlog
              </Link>
            </>
          )}
        </div>
      )}
    </details>
  )
}
