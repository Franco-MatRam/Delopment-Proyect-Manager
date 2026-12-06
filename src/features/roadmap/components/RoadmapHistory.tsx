import { useInfiniteQuery } from '@tanstack/react-query'
import { Dialog } from '../../../components/ui/Dialog'
import { InlineError, LoadingState } from '../../../components/ui/Notice'
import { errorMessage } from '../../../lib/errors'
import type { WorkspaceRepository } from '../../../lib/repository'
import { activityLabels } from '../activity'
import type { RoadmapActivityQuery, RoadmapEvent } from '../activity'
import { isMilestone, priorityLabels, statusLabels } from '../model'
import type { RoadmapRecord } from '../model'
import { formatRoadmapDate } from '../calendar'
import { roadmapActivityKey } from '../queries'

const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })

function details(record: RoadmapRecord) {
  return {
    Nombre: record.name,
    Descripción: record.description,
    Objetivo: record.objective,
    Entregable: record.deliverable,
    Posición: String(record.position + 1),
    Archivado: record.archived_at ? 'Sí' : 'No',
    ...(isMilestone(record)
      ? {
          'Fase (UUID)': record.phase_id ?? 'Sin fase',
          Estado: statusLabels[record.status],
          Prioridad: priorityLabels[record.priority],
          Avance: record.progress + ' %',
          'Fecha objetivo': record.target_on ? formatRoadmapDate(record.target_on) : 'Sin fecha',
          'Criterios de aceptación': record.acceptance_notes,
          Notas: record.notes,
          'Vínculos WBS (UUID)': record.wbs_item_ids.join('\n'),
          Referencias: record.references
            .map(({ title, type, url }) => title + ' · ' + type + ' · ' + url)
            .join('\n'),
        }
      : {
          Inicio: record.start_on ? formatRoadmapDate(record.start_on) : '',
          Fin: record.end_on ? formatRoadmapDate(record.end_on) : '',
        }),
  }
}

function HistoryEntry({ event }: { event: RoadmapEvent }) {
  const before: Record<string, string> = event.previous_data ? details(event.previous_data) : {}
  const changed = Object.entries(details(event.new_data)).filter(([key, value]) =>
    event.previous_data ? before[key] !== value : Boolean(value),
  )
  return (
    <li className="history-entry">
      <div className="history-entry-top">
        <strong>
          {activityLabels[event.action]} · {event.new_data.name}
        </strong>
        <time dateTime={event.created_at}>{dateTime.format(new Date(event.created_at))}</time>
      </div>
      <p className="muted">
        {event.entity_type === 'phase' ? 'Fase' : 'Hito'} · {event.actor_name}
      </p>
      <details>
        <summary>Ver cambios</summary>
        <dl className="history-values roadmap-history-values">
          {changed.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>
                {event.previous_data && <span>Antes: {before[key] || '—'}</span>}
                <span>
                  {event.previous_data ? 'Después: ' : ''}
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

export function RoadmapHistory({
  repository,
  projectId,
  target,
  name,
  onClose,
}: {
  repository: WorkspaceRepository
  projectId: string
  target?: RoadmapActivityQuery['target']
  name?: string
  onClose: () => void
}) {
  const history = useInfiniteQuery({
    queryKey: [...roadmapActivityKey(projectId), target?.entity, target?.id],
    queryFn: ({ pageParam }) =>
      repository.listRoadmapActivity({ projectId, target, before: pageParam }),
    initialPageParam: undefined as RoadmapActivityQuery['before'],
    getNextPageParam: (page) => page.next ?? undefined,
  })
  const events = history.data?.pages.flatMap((page) => page.events) ?? []
  return (
    <Dialog
      title="Historial del Roadmap"
      description={name ? 'Cambios en «' + name + '».' : undefined}
      className="dialog-wide"
      onClose={onClose}
    >
      {history.isPending && <LoadingState label="Cargando historial…" />}
      {history.isError && <InlineError>{errorMessage(history.error)}</InlineError>}
      {history.isError && !history.isFetchNextPageError && (
        <button
          type="button"
          className="button button-secondary"
          onClick={() => void history.refetch()}
        >
          Reintentar
        </button>
      )}
      {history.isSuccess && events.length === 0 && (
        <p className="muted">Aún no hay cambios registrados.</p>
      )}
      {events.length > 0 && (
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
