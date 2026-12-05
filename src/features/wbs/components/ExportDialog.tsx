import { useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog } from '../../../components/ui/Dialog'
import { InlineError } from '../../../components/ui/Notice'
import { datedFilename, downloadFile } from '../../../lib/download'
import { errorMessage } from '../../../lib/errors'
import type { WorkspaceRepository } from '../../../lib/repository'
import type { Project } from '../../projects/model'
import { makeWbsCsv } from '../csv'
import { formatDocumentJson, makeDocument } from '../interchange'
import { buildTree } from '../tree'

type Scope = 'project' | 'selection' | 'filtered'

export function ExportDialog({
  repository,
  project,
  selectedIds,
  filteredIds,
  initialScope,
  onClose,
}: {
  repository: WorkspaceRepository
  project: Project
  selectedIds: ReadonlySet<string>
  filteredIds: string[]
  initialScope: Exclude<Scope, 'filtered'>
  onClose: () => void
}) {
  const [format, setFormat] = useState<'json' | 'csv'>('json')
  const [scope, setScope] = useState<Scope>(initialScope)
  const [includeArchived, setIncludeArchived] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function exportStructure(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const snapshot = await repository.readSnapshot(project.id)
      const name = datedFilename(
        snapshot.project.name,
        scope === 'selection' ? 'wbs-seleccion' : 'wbs',
        format,
      )
      if (format === 'json') {
        const document = makeDocument(snapshot, 'fpm-wbs', {
          includeArchived,
          branchIds: scope === 'selection' ? selectedIds : undefined,
        })
        if (scope === 'selection' && !document.items.length) {
          setError('No hay ramas para exportar con esta opción de archivado.')
          return
        }
        downloadFile(formatDocumentJson(document), name, 'application/json')
      } else {
        const tree = buildTree(snapshot.items)
        const byId = new Map(tree.map((row) => [row.item.id, row]))
        const rows =
          scope === 'project'
            ? tree.filter((row) => includeArchived || !row.archived)
            : scope === 'selection'
              ? tree.filter(({ item }) => selectedIds.has(item.id))
              : filteredIds.flatMap((id) => {
                  const row = byId.get(id)
                  return row ? [row] : []
                })
        downloadFile(makeWbsCsv(tree, rows), name, 'text/csv;charset=utf-8')
      }
      onClose()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="Exportar WBS" description={project.name} onClose={onClose} busy={busy}>
      <form
        className="form-stack"
        onSubmit={(event) => void exportStructure(event)}
        onChange={() => setError('')}
      >
        <fieldset className="form-stack" disabled={busy}>
          <label className="field">
            <span>Formato</span>
            <select
              value={format}
              onChange={(event) => {
                const next = event.currentTarget.value === 'csv' ? 'csv' : 'json'
                setFormat(next)
                if (next === 'json' && scope === 'filtered') setScope('project')
              }}
            >
              <option value="json">JSON · estructura intercambiable</option>
              <option value="csv">CSV · hoja de cálculo</option>
            </select>
          </label>
          <label className="field">
            <span>Qué exportar</span>
            <select
              value={scope}
              onChange={(event) => setScope(event.currentTarget.value as Scope)}
            >
              <option value="project">Todo el proyecto</option>
              <option value="selection" disabled={!selectedIds.size}>
                {format === 'json' ? 'Ramas seleccionadas' : 'Solo elementos seleccionados'}
              </option>
              {format === 'csv' && (
                <option value="filtered">Resultados de los filtros ({filteredIds.length})</option>
              )}
            </select>
          </label>
          {(format === 'json' || scope === 'project') && (
            <label className="wbs-check">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(event) => setIncludeArchived(event.currentTarget.checked)}
              />
              Incluir elementos archivados
            </label>
          )}
          {format === 'json' && scope === 'selection' && (
            <p className="muted">
              Incluye descendientes y referencias de las ramas seleccionadas, sin duplicados.
            </p>
          )}
        </fieldset>
        {error && <InlineError>{error}</InlineError>}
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
            {busy ? 'Preparando…' : 'Descargar ' + format.toUpperCase()}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
