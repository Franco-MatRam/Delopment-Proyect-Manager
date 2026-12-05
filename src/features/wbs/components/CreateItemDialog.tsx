import { useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog } from '../../../components/ui/Dialog'
import { InlineError } from '../../../components/ui/Notice'
import { MAX_NAME_LENGTH, itemNameSchema, levelLabels } from '../model'
import type { TreeRow } from '../tree'

export type CreateTarget = { id: string; parent: TreeRow | null }

export function CreateItemDialog({
  target,
  busy,
  error,
  onClose,
  onCreate,
}: {
  target: CreateTarget
  busy: boolean
  error: string | null
  onClose: () => void
  onCreate: (name: string) => void
}) {
  const [name, setName] = useState('')
  const [validation, setValidation] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = itemNameSchema.safeParse(name)
    if (!result.success) {
      setValidation(result.error.issues[0]?.message ?? 'Revisa el nombre.')
      return
    }
    if (!busy) onCreate(result.data)
  }

  return (
    <Dialog
      title={target.parent ? 'Nuevo subelemento' : 'Nuevo elemento raíz'}
      description={
        target.parent ? `En ${target.parent.code} · ${target.parent.item.name}` : levelLabels[0]
      }
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={submit} className="form-stack">
        <label className="field">
          <span>Nombre</span>
          <input
            autoFocus
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value)
              setValidation('')
            }}
            maxLength={MAX_NAME_LENGTH}
            aria-invalid={Boolean(validation)}
            disabled={busy}
          />
        </label>
        {(validation || error) && <InlineError>{validation || error}</InlineError>}
        <div className="dialog-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onClose}
            disabled={busy}
          >
            Cancelar
          </button>
          <button className="button button-primary" disabled={busy}>
            {busy ? 'Creando…' : 'Crear elemento'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
