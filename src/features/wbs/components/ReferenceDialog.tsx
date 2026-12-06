import { useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog } from '../../../components/ui/Dialog'
import { InlineError } from '../../../components/ui/Notice'
import {
  customReferenceType,
  getReferenceTypeLabel,
  isCustomReferenceType,
  legacyReferenceType,
  referenceFieldsSchema,
  standardReferenceTypes,
} from '../references'
import type { ReferenceFields, ReferenceType } from '../references'

type Editor = { kind: 'create' } | { kind: 'update' | 'delete'; reference: ReferenceFields }
const customOption = customReferenceType('')

export function ReferenceDialog({
  editor,
  saving,
  blocked,
  error,
  onClose,
  onSubmit,
}: {
  editor: Editor
  saving: boolean
  blocked: boolean
  error: string | null
  onClose: () => void
  onSubmit: (fields: ReferenceFields) => void
}) {
  const existing = editor.kind === 'create' ? null : editor.reference
  const [fields, setFields] = useState<ReferenceFields>({
    title: existing?.title ?? '',
    type: existing?.type ?? 'document',
    url: existing?.url ?? '',
  })
  const [validation, setValidation] = useState('')
  const customCategory = isCustomReferenceType(fields.type)
    ? getReferenceTypeLabel(fields.type)
    : null
  const removing = editor.kind === 'delete'
  const title = {
    create: 'Nueva referencia',
    update: 'Editar referencia',
    delete: 'Eliminar referencia',
  }[editor.kind]

  function submit(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (saving || blocked) return
    if (removing) onSubmit(fields)
    else {
      const parsed = referenceFieldsSchema.safeParse({
        ...fields,
        type: customCategory === null ? fields.type : customReferenceType(customCategory.trim()),
      })
      if (parsed.success) {
        setValidation('')
        onSubmit(parsed.data)
      } else setValidation(parsed.error.issues[0]?.message ?? 'Revisa la referencia.')
    }
  }

  return (
    <Dialog
      title={title}
      description={
        removing ? 'Se eliminará el enlace «' + existing?.title + '» del elemento.' : undefined
      }
      onClose={onClose}
      busy={saving}
    >
      <form className="form-stack" onSubmit={submit}>
        {!removing && (
          <fieldset
            className="form-stack"
            disabled={saving || blocked}
            onChange={() => setValidation('')}
          >
            <label className="field">
              <span>Título de la referencia</span>
              <input
                autoFocus
                required
                maxLength={160}
                value={fields.title}
                onChange={(event) => setFields({ ...fields, title: event.currentTarget.value })}
              />
            </label>
            <label className="field">
              <span>Tipo de referencia</span>
              <select
                value={customCategory === null ? fields.type : customOption}
                onChange={(event) =>
                  setFields({ ...fields, type: event.currentTarget.value as ReferenceType })
                }
              >
                {standardReferenceTypes.map((type) => (
                  <option key={type} value={type}>
                    {getReferenceTypeLabel(type)}
                  </option>
                ))}
                {existing?.type === legacyReferenceType && (
                  <option value={legacyReferenceType}>
                    {getReferenceTypeLabel(legacyReferenceType)}
                  </option>
                )}
                <option value={customOption}>Personalizado…</option>
              </select>
            </label>
            {customCategory !== null && (
              <label className="field">
                <span>Categoría personalizada</span>
                <input
                  required
                  value={customCategory}
                  onChange={(event) =>
                    setFields({ ...fields, type: customReferenceType(event.currentTarget.value) })
                  }
                />
              </label>
            )}
            <label className="field">
              <span>URL</span>
              <input
                required
                inputMode="url"
                maxLength={2048}
                placeholder="https://"
                value={fields.url}
                onChange={(event) => setFields({ ...fields, url: event.currentTarget.value })}
              />
            </label>
          </fieldset>
        )}
        {(validation || error) && <InlineError>{validation || error}</InlineError>}
        <div className="dialog-actions">
          <button
            className="button button-secondary"
            type="button"
            disabled={saving}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            className={'button ' + (removing ? 'button-danger' : 'button-primary')}
            disabled={saving || blocked}
          >
            {saving ? 'Guardando…' : removing ? 'Eliminar enlace' : 'Guardar referencia'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
