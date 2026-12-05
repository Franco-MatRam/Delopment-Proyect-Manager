import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog } from '../../../components/ui/Dialog'
import { InlineError } from '../../../components/ui/Notice'
import { WorkspaceError } from '../../../lib/errors'
import { itemRevision, moveCheck } from '../batch'
import type { MoveDestination } from '../batch'
import type { TreeRow } from '../tree'

type Placement = Exclude<MoveDestination['placement'], 'root'>

export function MoveDialog({
  tree,
  roots,
  busy,
  error,
  conflict,
  onMove,
  onClose,
}: {
  tree: TreeRow[]
  roots: TreeRow[]
  busy: boolean
  error: string | null
  conflict: boolean
  onMove: (destination: MoveDestination) => void
  onClose: () => void
}) {
  const [anchor, setAnchor] = useState<ReturnType<typeof itemRevision> | null>(null)
  const [placement, setPlacement] = useState<Placement>('inside')
  const check = useMemo(() => moveCheck(tree, roots), [tree, roots])
  const active = tree.filter((row) => !row.archived)
  const destination: MoveDestination = anchor ? { placement, anchor } : { placement: 'root' }
  const problem = check(destination)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!busy && !conflict && !problem) onMove(destination)
  }

  return (
    <Dialog
      title={roots.length === 1 ? 'Mover elemento' : 'Mover elementos'}
      description={
        roots.length === 1
          ? `Elige el destino de «${roots[0]!.item.name}».`
          : `Elige el destino de ${roots.length} ramas.`
      }
      busy={busy}
      onClose={onClose}
    >
      <form className="form-stack" onSubmit={submit}>
        <label className="field">
          <span>Destino</span>
          <select
            autoFocus
            value={anchor?.itemId ?? ''}
            disabled={busy}
            onChange={(event) => {
              const row = active.find(({ item }) => item.id === event.currentTarget.value)
              setAnchor(row ? itemRevision(row.item) : null)
            }}
          >
            <option value="">Nivel raíz (al final)</option>
            {anchor && !active.some(({ item }) => item.id === anchor.itemId) && (
              <option value={anchor.itemId} disabled>
                Destino no disponible
              </option>
            )}
            {active.map(({ item, code }) => (
              <option
                key={item.id}
                value={item.id}
                disabled={
                  check({ placement: 'before', anchor: itemRevision(item) }) === 'invalid_cycle'
                }
              >
                {code} · {item.name}
              </option>
            ))}
          </select>
        </label>
        {anchor && (
          <label className="field">
            <span>Colocación</span>
            <select
              value={placement}
              disabled={busy}
              onChange={(event) => setPlacement(event.currentTarget.value as Placement)}
            >
              <option value="inside">Dentro (como subelemento)</option>
              <option value="before">Antes (como hermano)</option>
              <option value="after">Después (como hermano)</option>
            </select>
          </label>
        )}
        {(error || problem) && (
          <InlineError>{error ?? new WorkspaceError(problem!).message}</InlineError>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cancelar
          </button>
          <button className="button button-primary" disabled={busy || conflict || Boolean(problem)}>
            {busy ? 'Guardando…' : 'Mover'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
