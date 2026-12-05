import { useEffect, useId, useRef } from 'react'
import { Check, X } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { itemFieldsSchema, MAX_NAME_LENGTH } from '../model'
import type { ItemFields } from '../model'

export type TableNameDraft = {
  id: string
  fields: ItemFields
  dirty: boolean
  conflict: boolean
  error: string | null
  refreshing: boolean
  onChange: (name: string) => void
  onSave: (fields: ItemFields) => Promise<boolean>
  onReload: () => void
}

export function TableNameEditor({
  draft,
  code,
  busy,
  onClose,
}: {
  draft: TableNameDraft
  code: string
  busy: boolean
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const errorId = useId()
  const validation = itemFieldsSchema.safeParse(draft.fields)
  const nameError =
    draft.dirty && !validation.success
      ? validation.error.flatten().fieldErrors.name?.[0]
      : undefined

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  return (
    <form
      className="table-name-editor"
      onClick={(event) => event.stopPropagation()}
      onSubmit={async (event) => {
        event.preventDefault()
        if (!draft.dirty || busy || draft.conflict || !validation.success) return
        if (await draft.onSave(validation.data)) onClose()
      }}
    >
      <div>
        <input
          ref={input}
          aria-label={`Nombre de ${code}`}
          aria-invalid={Boolean(nameError)}
          aria-describedby={nameError ? errorId : undefined}
          maxLength={MAX_NAME_LENGTH}
          value={draft.fields.name}
          readOnly={busy}
          onChange={(event) => draft.onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && !busy) {
              event.preventDefault()
              onClose()
            }
          }}
        />
        <IconButton
          type="submit"
          label="Guardar cambios del elemento"
          disabled={busy || !draft.dirty || !validation.success || draft.conflict}
        >
          <Check size={15} aria-hidden="true" />
        </IconButton>
        <IconButton label="Cerrar edición y conservar borrador" disabled={busy} onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </IconButton>
      </div>
      {nameError && (
        <small className="field-error" id={errorId}>
          {nameError}
        </small>
      )}
    </form>
  )
}
