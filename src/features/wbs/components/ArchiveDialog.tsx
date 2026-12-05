import { Dialog } from '../../../components/ui/Dialog'
import { InlineError } from '../../../components/ui/Notice'
import type { TreeRow } from '../tree'

export function ArchiveDialog({
  roots,
  archive,
  busy,
  error,
  conflict,
  onClose,
  onConfirm,
}: {
  roots: TreeRow[]
  archive: boolean
  busy: boolean
  error: string | null
  conflict: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const single = roots.length === 1
  const subject = single ? `«${roots[0]!.item.name}»` : `${roots.length} ramas`
  const action = archive ? 'Archivar' : 'Restaurar'
  return (
    <Dialog
      title={`${action} ${single ? 'elemento' : 'elementos'}`}
      description={
        archive
          ? `${subject} y sus descendientes se ocultarán del árbol activo. Podrás restaurar la selección.`
          : `${subject} ${single ? 'volverá' : 'volverán'} al árbol activo. Los descendientes archivados por separado seguirán archivados.`
      }
      busy={busy}
      onClose={onClose}
    >
      {error && (
        <InlineError>
          {conflict
            ? 'La selección cambió en otra sesión. Cierra el cuadro y revisa la versión actual.'
            : error}
        </InlineError>
      )}
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" disabled={busy} onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className={`button ${archive ? 'button-danger' : 'button-primary'}`}
          disabled={busy || conflict}
          onClick={onConfirm}
        >
          {busy ? 'Guardando…' : `${action} ${single ? 'rama' : 'ramas'}`}
        </button>
      </div>
    </Dialog>
  )
}
