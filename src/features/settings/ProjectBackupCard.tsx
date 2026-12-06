import { useState } from 'react'
import { ArchiveRestore, Download, FolderArchive } from 'lucide-react'
import { InlineError } from '../../components/ui/Notice'
import { datedFilename, downloadFile } from '../../lib/download'
import { errorMessage } from '../../lib/errors'
import type { WorkspaceRepository } from '../../lib/repository'
import type { Project } from '../projects/model'
import { formatDocumentJson, makeProjectBackup } from '../wbs/interchange'

export function ProjectBackupCard({
  project,
  repository,
  disabled,
  onRestore,
}: {
  project: Project | null
  repository: WorkspaceRepository
  disabled: boolean
  onRestore: () => void
}) {
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')

  async function download() {
    if (!project || downloading) return
    setDownloading(true)
    setError('')
    try {
      const snapshot = await repository.readProjectBackup(project.id)
      downloadFile(
        formatDocumentJson(makeProjectBackup(snapshot)),
        datedFilename(snapshot.project.name, 'copia-proyecto', 'json'),
        'application/json',
      )
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setDownloading(false)
    }
  }

  return (
    <section className="settings-card" aria-labelledby="backup-heading">
      <header className="settings-card-header">
        <div className="settings-card-title">
          <FolderArchive size={19} aria-hidden />
          <h2 id="backup-heading">Copias del proyecto</h2>
        </div>
      </header>
      <p className="muted">
        La copia incluye el WBS y el Roadmap completos, con sus vínculos, referencias y elementos
        archivados. No incluye cuentas, permisos ni historial. Se recupera en un proyecto separado.
      </p>
      <div className="settings-actions">
        <button
          className="button button-secondary"
          type="button"
          disabled={!project || disabled || downloading}
          onClick={() => void download()}
        >
          <Download size={16} aria-hidden />{' '}
          {downloading ? 'Preparando…' : 'Descargar copia del proyecto'}
        </button>
        <button
          className="button button-secondary"
          type="button"
          disabled={disabled || downloading}
          onClick={onRestore}
        >
          <ArchiveRestore size={16} aria-hidden /> Recuperar copia
        </button>
      </div>
      {error && <InlineError>{error}</InlineError>}
    </section>
  )
}
