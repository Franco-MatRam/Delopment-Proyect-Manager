import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ListTree } from 'lucide-react'
import { InlineError, LoadingState } from '../../../components/ui/Notice'
import type { WorkspaceRepository } from '../../../lib/repository'
import { wbsItemsKey } from '../../wbs/queries'
import { buildTree, normalizeSearch } from '../../wbs/tree'

export function WbsLinks({
  projectId,
  repository,
  ids,
  editable,
  onChange,
}: {
  projectId: string
  repository: WorkspaceRepository
  ids: string[]
  editable: boolean
  onChange: (ids: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const wbs = useQuery({
    queryKey: wbsItemsKey(projectId),
    queryFn: () => repository.listItems(projectId),
    enabled: open,
  })
  const rows = useMemo(() => (wbs.data ? buildTree(wbs.data) : []), [wbs.data])
  const selected = new Set(ids)
  const term = normalizeSearch(search)
  const matches = rows.filter(({ code, item }) =>
    normalizeSearch(code + ' ' + item.name).includes(term),
  )
  const linked = rows.filter(({ item }) => selected.has(item.id))
  const known = new Set(linked.map(({ item }) => item.id))
  const unavailable = wbs.data ? ids.filter((id) => !known.has(id)) : []

  return (
    <details className="wbs-references" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <ListTree size={14} aria-hidden /> Vínculos WBS ({ids.length})
      </summary>
      {open && (
        <div className="reference-content">
          {wbs.isPending && <LoadingState label="Cargando el WBS…" />}
          {wbs.isError && (
            <>
              <InlineError>No pudimos consultar los elementos WBS.</InlineError>
              <button
                type="button"
                className="button button-secondary self-start"
                onClick={() => void wbs.refetch()}
              >
                Reintentar
              </button>
            </>
          )}
          {wbs.data && (
            <>
              {ids.length === 0 && <p className="muted">Sin elementos vinculados.</p>}
              {ids.length > 0 && (
                <ul className="roadmap-linked-items" aria-label="Elementos vinculados">
                  {linked.map(({ code, item, archived }) => (
                    <li key={item.id}>
                      <span>
                        <strong>{code}</strong> {item.name}
                        {archived && <small> · Archivado</small>}
                      </span>
                      {editable && (
                        <button
                          type="button"
                          className="button button-quiet"
                          aria-label={'Quitar vínculo: ' + item.name}
                          onClick={() => onChange(ids.filter((id) => id !== item.id))}
                        >
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                  {unavailable.map((id) => (
                    <li key={id}>
                      <span>
                        Elemento no disponible <small>{id}</small>
                      </span>
                      {editable && (
                        <button
                          type="button"
                          className="button button-quiet"
                          onClick={() => onChange(ids.filter((entry) => entry !== id))}
                        >
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {editable && rows.length > 0 && (
                <>
                  <label className="field">
                    Buscar elementos WBS
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.currentTarget.value)}
                    />
                  </label>
                  <ul className="roadmap-link-picker" aria-label="Elementos WBS disponibles">
                    {matches.map(({ code, item, archived }) => (
                      <li key={item.id}>
                        <label className="wbs-check">
                          <input
                            type="checkbox"
                            checked={selected.has(item.id)}
                            disabled={!selected.has(item.id) && ids.length >= 2000}
                            onChange={(event) =>
                              onChange(
                                event.currentTarget.checked
                                  ? [...ids, item.id]
                                  : ids.filter((id) => id !== item.id),
                              )
                            }
                          />
                          <span>
                            {code} · {item.name}
                            {archived && <small> · Archivado</small>}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  {matches.length === 0 && <p className="muted">No hay coincidencias.</p>}
                </>
              )}
            </>
          )}
        </div>
      )}
    </details>
  )
}
