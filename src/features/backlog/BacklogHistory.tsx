import { useInfiniteQuery } from '@tanstack/react-query'
import { Dialog } from '../../components/ui/Dialog'
import { InlineError, LoadingState } from '../../components/ui/Notice'
import { errorMessage } from '../../lib/errors'
import type { WorkspaceRepository } from '../../lib/repository'
import { backlogActionLabels } from './activity'
import type { BacklogActivityQuery, BacklogEvent } from './activity'
import { taskCode, taskPriorityLabels, taskStatusLabels, taskTypeLabels } from './model'
import type { BacklogTask } from './model'
import { backlogActivityKey } from './queries'

const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })

function describe(task: BacklogTask): Record<string, string> {
  return {
    Nombre: task.name,
    Descripción: task.description,
    Tipo: taskTypeLabels[task.type],
    Estado: taskStatusLabels[task.status],
    Prioridad: taskPriorityLabels[task.priority],
    Responsable: task.assignee_id ?? '',
    Esfuerzo: task.estimated_hours?.toString() ?? '',
    Fecha: task.due_on ?? '',
    'Criterios de aceptación': task.acceptance_notes,
    WBS: task.wbs_item_ids.join('\n'),
    Hito: task.milestone_id ?? '',
    Referencias: task.references
      .map(({ title, type, url }) => title + ' · ' + type + ' · ' + url)
      .join('\n'),
    Posición: String(task.position + 1),
    Archivada: task.archived_at ? 'Sí' : 'No',
  }
}

function HistoryEntry({ event }: { event: BacklogEvent }) {
  const before = event.previous_data && describe(event.previous_data)
  const changed = Object.entries(describe(event.new_data)).filter(([key, value]) =>
    before ? before[key] !== value : Boolean(value),
  )
  return (
    <li className="history-entry">
      <div className="history-entry-top">
        <strong>
          {backlogActionLabels[event.action]} · {taskCode(event.new_data)} · {event.new_data.name}
        </strong>
        <time dateTime={event.created_at}>{dateTime.format(new Date(event.created_at))}</time>
      </div>
      <p className="muted">{event.actor_name}</p>
      <details>
        <summary>Ver cambios</summary>
        <dl className="history-values roadmap-history-values">
          {changed.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>
                {before && <span>Antes: {before[key] || '—'}</span>}
                <span>
                  {before ? 'Después: ' : ''}
                  {value || '—'}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </li>
  )
}

export function BacklogHistory({
  repository,
  projectId,
  taskId,
  onClose,
}: {
  repository: WorkspaceRepository
  projectId: string
  taskId?: string
  onClose: () => void
}) {
  const history = useInfiniteQuery({
    queryKey: [...backlogActivityKey(projectId), taskId],
    queryFn: ({ pageParam }) =>
      repository.listBacklogActivity({ projectId, taskId, before: pageParam }),
    initialPageParam: undefined as BacklogActivityQuery['before'],
    getNextPageParam: (page) => page.next ?? undefined,
  })
  const events = history.data?.pages.flatMap((page) => page.events) ?? []
  return (
    <Dialog
      title={taskId ? 'Historial de la tarea' : 'Historial del Backlog'}
      className="dialog-wide"
      onClose={onClose}
    >
      {history.isPending && <LoadingState label="Cargando historial…" />}
      {history.isError && (
        <>
          <InlineError>{errorMessage(history.error)}</InlineError>
          {!history.isFetchNextPageError && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void history.refetch()}
            >
              Reintentar
            </button>
          )}
        </>
      )}
      {history.isSuccess && !events.length && (
        <p className="muted">Aún no hay cambios registrados.</p>
      )}
      {!!events.length && (
        <ul className="wbs-history">
          {events.map((event) => (
            <HistoryEntry key={event.id} event={event} />
          ))}
        </ul>
      )}
      {history.hasNextPage && (
        <button
          type="button"
          className="button button-secondary"
          disabled={history.isFetching}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
        </button>
      )}
    </Dialog>
  )
}
