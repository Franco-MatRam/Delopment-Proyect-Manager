import { useRef, useState } from 'react'
import { Dialog } from '../../../components/ui/Dialog'
import { InlineError } from '../../../components/ui/Notice'

export function DeleteBranchDialog({
  name,
  code,
  count,
  error,
  busy,
  conflict,
  onClose,
  onConfirm,
}: {
  name: string
  code: string
  count: number
  error: string | null
  busy: boolean
  conflict: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  const [confirmation, setConfirmation] = useState('')
  const canConfirm = !busy && !conflict && confirmation === name
  return (
    <Dialog
      title="Eliminar permanentemente"
      description={`«${name}» (${code}). Total: ${count} ${count === 1 ? 'elemento' : 'elementos'}.`}
      busy={busy}
      onClose={onClose}
      initialFocus={cancel}
    >
      <p className="muted">
        Se eliminará la rama completa, incluidos sus descendientes y sus referencias. No se puede
        deshacer.
      </p>
      <p className="muted">
        Las tareas del Backlog se conservan. Si esta rama tiene tareas vinculadas, se quitarán esos
        vínculos y el cambio quedará en su historial.
      </p>
      <label className="field mt-3">
        <span>
          Escribe el nombre exacto: <strong>{name}</strong>
        </span>
        <input
          type="text"
          value={confirmation}
          onChange={(event) => setConfirmation(event.currentTarget.value)}
          autoComplete="off"
          spellCheck={false}
          disabled={busy || conflict}
        />
      </label>
      {error && <InlineError>{error}</InlineError>}
      <div className="dialog-actions">
        <button
          type="button"
          className="button button-secondary"
          ref={cancel}
          disabled={busy}
          onClick={onClose}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="button button-danger"
          disabled={!canConfirm}
          onClick={onConfirm}
        >
          {busy ? 'Eliminando…' : 'Eliminar permanentemente'}
        </button>
      </div>
    </Dialog>
  )
}
