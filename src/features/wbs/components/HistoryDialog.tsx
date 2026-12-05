import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Dialog } from '../../../components/ui/Dialog'
import { InlineError, LoadingState } from '../../../components/ui/Notice'
import { errorMessage } from '../../../lib/errors'
import type { WorkspaceRepository } from '../../../lib/repository'
import { activityLabels } from '../activity'
import type { ActivityAction, ActivityEvent, ActivityPage } from '../activity'
import { activityKey } from '../queries'
import { getReferenceTypeLabel, referenceTypeSchema } from '../references'

const timeFormat = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'medium' })
const detailsFields = [
  ['name', 'Nombre'],
  ['description', 'Descripción'],
  ['deliverable', 'Entregable'],
  ['acceptance_notes', 'Criterios de aceptación'],
  ['color', 'Color'],
  ['parent_id', 'Elemento superior'],
  ['position', 'Posición (desde 0)'],
  ['archived_at', 'Archivado'],
  ['title', 'Título'],
  ['type', 'Tipo de referencia'],
  ['url', 'URL'],
  ['item_count', 'Elementos importados'],
  ['reference_count', 'Referencias importadas'],
] as const

function displayValue(key: string, value: unknown) {
  if (key === 'type') {
    const type = referenceTypeSchema.safeParse(value)
    if (type.success) return getReferenceTypeLabel(type.data)
  }
  return String(value ?? '—') || '—'
}

export function HistoryDialog({
  repository,
  projectId,
  item,
  onClose,
}: {
  repository: WorkspaceRepository
  projectId: string
  item?: { id: string; name: string }
  onClose: () => void
}) {
  const [scope, setScope] = useState(item ? 'item' : 'project')
  const [action, setAction] = useState<ActivityAction | ''>('')
  const [period, setPeriod] = useState<{ days: string; since?: string }>({ days: '' })
  const itemId = scope === 'item' ? item?.id : undefined
  const history = useInfiniteQuery({
    queryKey: [...activityKey(projectId), itemId ?? null, action, period.since ?? null],
    queryFn: ({ pageParam }) =>
      repository.listActivity({
        projectId,
        itemId,
        action: action || undefined,
        since: period.since,
        before: pageParam ?? undefined,
      }),
    initialPageParam: null as ActivityPage['next'],
    getNextPageParam: (last) => last.next ?? undefined,
  })
  const events = history.data?.pages.flatMap((page) => page.events) ?? []

  return (
    <Dialog title="Historial del WBS" className="dialog-wide" onClose={onClose}>
      <div className="history-filters">
        {item && (
          <label className="field">
            <span>Ámbito</span>
            <select value={scope} onChange={(event) => setScope(event.currentTarget.value)}>
              <option value="item">Elemento seleccionado</option>
              <option value="project">Todo el proyecto</option>
            </select>
          </label>
        )}
        <label className="field">
          <span>Tipo de cambio</span>
          <select
            value={action}
            onChange={(event) => setAction(event.currentTarget.value as ActivityAction | '')}
          >
            <option value="">Todos</option>
            {Object.entries(activityLabels).map(([kind, label]) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Periodo</span>
          <select
            value={period.days}
            onChange={(event) => {
              const days = event.currentTarget.value
              const since = days
                ? new Date(Date.now() - Number(days) * 86_400_000).toISOString()
                : undefined
              setPeriod({ days, since })
            }}
          >
            <option value="">Todo el historial</option>
            <option value="7">Últimos 7 días</option>
            <option value="30">Últimos 30 días</option>
            <option value="90">Últimos 90 días</option>
          </select>
        </label>
      </div>
      {itemId && <p className="muted history-scope">{item?.name}</p>}
      {history.isPending && <LoadingState label="Cargando historial…" />}
      {!history.isPending && !history.isError && !events.length && (
        <p className="muted history-scope">
          Todavía no hay cambios que coincidan con estos filtros.
        </p>
      )}
      {events.length > 0 && (
        <ol className="wbs-history">
          {events.map((event) => (
            <HistoryEntry key={event.id} event={event} />
          ))}
        </ol>
      )}
      {history.isError && <InlineError>{errorMessage(history.error)}</InlineError>}
      <div className="dialog-actions">
        {history.isError && (
          <button
            className="button button-secondary"
            type="button"
            onClick={() => void history.refetch()}
          >
            Reintentar
          </button>
        )}
        {history.hasNextPage && !history.isError && (
          <button
            className="button button-secondary"
            type="button"
            disabled={history.isFetching}
            onClick={() => void history.fetchNextPage()}
          >
            {history.isFetchingNextPage ? 'Cargando…' : 'Cargar más cambios'}
          </button>
        )}
        <button className="button button-quiet" type="button" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </Dialog>
  )
}

function HistoryEntry({ event }: { event: ActivityEvent }) {
  const before = event.previous_data
  const after = event.new_data
  const record = after ?? before
  const subject = record?.title ?? record?.name ?? event.entity_id
  const actor = event.actor_name.trim() || event.actor_id || 'Administración o cuenta eliminada'
  const entries = detailsFields.filter(([key]) => before?.[key] !== after?.[key])
  const fields = entries.filter(([key]) => before?.[key] != null || after?.[key] != null)

  return (
    <li className="history-entry">
      <div className="history-entry-top">
        <strong>{activityLabels[event.action]}</strong>
        <time dateTime={event.created_at}>{timeFormat.format(new Date(event.created_at))}</time>
      </div>
      <p>{String(subject)}</p>
      <p className="muted" title={event.actor_id ?? undefined}>
        Por {actor}
      </p>
      {fields.length > 0 && (
        <details>
          <summary>Ver cambios</summary>
          <dl className="history-values">
            {fields.map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  <span>Anterior</span> {displayValue(key, before?.[key])}
                </dd>
                <dd>
                  <span>Posterior</span> {displayValue(key, after?.[key])}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </li>
  )
}
