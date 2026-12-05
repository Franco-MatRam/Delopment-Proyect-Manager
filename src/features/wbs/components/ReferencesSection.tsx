import { useState } from 'react'
import type { FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Link2, Pencil, Plus, Trash2 } from 'lucide-react'
import { Dialog } from '../../../components/ui/Dialog'
import { IconButton } from '../../../components/ui/IconButton'
import { InlineError, LoadingState } from '../../../components/ui/Notice'
import { errorMessage, isConflict } from '../../../lib/errors'
import type { WorkspaceRepository } from '../../../lib/repository'
import { activityKey, referencesKey, wbsItemsKey } from '../queries'
import {
  customReferenceType,
  getReferenceTypeLabel,
  isCustomReferenceType,
  isWebUrl,
  legacyReferenceType,
  referenceFieldsSchema,
  standardReferenceTypes,
} from '../references'
import type { ReferenceCommand, ReferenceFields, ReferenceType, WbsReference } from '../references'

type Editor =
  { kind: 'create'; id: string } | { kind: 'update' | 'delete'; reference: WbsReference }
const customOption = customReferenceType('')

export function ReferencesSection({
  repository,
  projectId,
  itemId,
  canEdit,
  itemBusy,
}: {
  repository: WorkspaceRepository
  projectId: string
  itemId: string
  canEdit: boolean
  itemBusy: boolean
}) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const queryKey = [...referencesKey(projectId), itemId]
  const references = useQuery({
    queryKey,
    queryFn: () => repository.listReferences(projectId, itemId),
    enabled: open,
  })
  const mutation = useMutation({
    mutationFn: (command: ReferenceCommand) => repository.changeReference(command),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey })
      void client.invalidateQueries({ queryKey: activityKey(projectId) })
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey })
      if (isConflict(error)) void client.invalidateQueries({ queryKey: wbsItemsKey(projectId) })
    },
  })

  function start(next: Editor) {
    mutation.reset()
    setEditor(next)
  }

  async function submit(fields: ReferenceFields) {
    if (!editor || !canEdit || mutation.isPending || isConflict(mutation.error)) return
    const target = { projectId, itemId }
    try {
      if (editor.kind === 'create') {
        await mutation.mutateAsync({ ...target, kind: 'create', id: editor.id, fields })
      } else {
        const revision = {
          ...target,
          id: editor.reference.id,
          expectedUpdatedAt: editor.reference.updated_at,
        }
        await mutation.mutateAsync(
          editor.kind === 'delete'
            ? { ...revision, kind: 'delete' }
            : { ...revision, kind: 'update', fields },
        )
      }
      setEditor(null)
    } catch {
      // Keep the draft and its original revision; no other member's edit is overwritten.
    }
  }

  return (
    <>
      <details className="wbs-references" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          <Link2 size={14} aria-hidden /> Referencias
        </summary>
        {open && (
          <div className="reference-content">
            {references.isPending && <LoadingState label="Cargando referencias…" />}
            {references.isError && (
              <>
                <InlineError>{errorMessage(references.error)}</InlineError>
                <button
                  className="button button-secondary self-start"
                  type="button"
                  onClick={() => void references.refetch()}
                >
                  Reintentar
                </button>
              </>
            )}
            {references.isSuccess && !references.data.length && (
              <p className="muted">Sin referencias.</p>
            )}
            {!!references.data?.length && (
              <ul className="reference-list">
                {references.data.map((reference) => (
                  <li key={reference.id}>
                    <div className="reference-title">
                      {isWebUrl(reference.url) ? (
                        <a href={reference.url} target="_blank" rel="noopener noreferrer">
                          {reference.title} <ArrowUpRight size={13} aria-hidden />
                        </a>
                      ) : (
                        <span>{reference.title} · Enlace no válido</span>
                      )}
                      <small>{getReferenceTypeLabel(reference.type)}</small>
                    </div>
                    {canEdit && (
                      <div className="reference-actions">
                        <IconButton
                          label={'Editar referencia: ' + reference.title}
                          disabled={itemBusy}
                          onClick={() => start({ kind: 'update', reference })}
                        >
                          <Pencil size={14} />
                        </IconButton>
                        <IconButton
                          label={'Eliminar referencia: ' + reference.title}
                          disabled={itemBusy}
                          onClick={() => start({ kind: 'delete', reference })}
                        >
                          <Trash2 size={14} />
                        </IconButton>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canEdit && (
              <button
                className="button button-secondary self-start"
                type="button"
                disabled={itemBusy}
                onClick={() => start({ kind: 'create', id: crypto.randomUUID() })}
              >
                <Plus size={15} aria-hidden /> Añadir referencia
              </button>
            )}
          </div>
        )}
      </details>
      {editor &&
        createPortal(
          <ReferenceDialog
            editor={editor}
            saving={mutation.isPending}
            blocked={!canEdit || isConflict(mutation.error)}
            error={mutation.error ? errorMessage(mutation.error) : null}
            onClose={() => setEditor(null)}
            onSubmit={(fields) => void submit(fields)}
          />,
          document.body,
        )}
    </>
  )
}

function ReferenceDialog({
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
