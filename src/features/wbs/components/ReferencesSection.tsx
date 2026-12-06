import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Link2, Pencil, Plus, Trash2 } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { InlineError, LoadingState } from '../../../components/ui/Notice'
import { errorMessage, isConflict } from '../../../lib/errors'
import type { WorkspaceRepository } from '../../../lib/repository'
import { activityKey, referencesKey, wbsItemsKey } from '../queries'
import { getReferenceTypeLabel, isWebUrl } from '../references'
import type { ReferenceCommand, ReferenceFields, WbsReference } from '../references'

import { ReferenceDialog } from './ReferenceDialog'

type Editor =
  { kind: 'create'; id: string } | { kind: 'update' | 'delete'; reference: WbsReference }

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
