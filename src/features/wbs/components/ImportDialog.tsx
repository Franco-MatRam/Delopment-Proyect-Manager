import { useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog } from '../../../components/ui/Dialog'
import { InlineError, LoadingState } from '../../../components/ui/Notice'
import { errorMessage } from '../../../lib/errors'
import { projectFieldsSchema } from '../../projects/model'
import type { Project } from '../../projects/model'
import {
  MAX_FILE_BYTES,
  prepareImport,
  readImportSource,
  summarizeStructure,
  validateImportTarget,
} from '../interchange'
import type {
  ImportDestination,
  ImportRequest,
  ImportSource,
  PortableItem,
  WbsDocument,
} from '../interchange'
import type { TreeRow } from '../tree'

type Placement = ImportDestination['kind']
const PREVIEW_PAGE_SIZE = 20

export function ImportDialog({
  project,
  target,
  backupOnly = false,
  saving,
  runImport,
  onClose,
  onDone,
}: {
  project: Project | null
  target?: TreeRow
  backupOnly?: boolean
  saving: boolean
  runImport: (request: ImportRequest) => Promise<Project>
  onClose: () => void
  onDone: (project: Project) => void
}) {
  const headingId = useId()
  const readAttempt = useRef(0)
  const [reading, setReading] = useState(false)
  const [source, setSource] = useState<ImportSource | null>(null)
  const [sourceIndex, setSourceIndex] = useState(0)
  const [placement, setPlacement] = useState<Placement>('new')
  const [newName, setNewName] = useState('')
  const [preserveIds, setPreserveIds] = useState(false)
  const [confirmation, setConfirmation] = useState<{
    request: ImportRequest
    label: string
  } | null>(null)
  const [saved, setSaved] = useState<Project | null>(null)
  const [error, setError] = useState('')
  const document = source?.documents[sourceIndex]
  const counts = useMemo(() => document && summarizeStructure(document.items), [document])
  const request = confirmation?.request
  const isBackup = document?.format === 'fpm-project-backup'
  const canAdd = Boolean(
    !isBackup && !backupOnly && project && project.role !== 'viewer' && document?.items.length,
  )
  const branchProblem = counts ? validateImportTarget(counts.depth, target) : null
  const branchName = target ? project?.name + ' / ' + target.code + ' · ' + target.item.name : ''
  const allowBranch = canAdd && !branchProblem
  const canConfirm = placement === 'new' || (placement === 'root' ? canAdd : allowBranch)

  function loadSource(parsed: ImportSource) {
    setSource(parsed)
    setSourceIndex(0)
    setNewName(parsed.documents[0]?.project.name ?? '')
    setPlacement('new')
    setPreserveIds(false)
  }

  async function readFile(file: File | undefined) {
    const attempt = ++readAttempt.current
    setSource(null)
    setError('')
    setReading(false)
    if (!file) return
    if (file.size > MAX_FILE_BYTES) {
      setError('El archivo supera el límite de 8 MiB. Divide la estructura en ramas.')
      return
    }
    setReading(true)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (attempt === readAttempt.current) loadSource(readImportSource(text, backupOnly))
    } catch {
      if (attempt === readAttempt.current)
        setError('No pudimos leer el archivo. Comprueba que sea un JSON en UTF-8.')
    } finally {
      if (attempt === readAttempt.current) setReading(false)
    }
  }

  function review() {
    if (!document || !canConfirm) return
    const newProject = projectFieldsSchema.safeParse({
      name: newName,
      description: document.project.description,
    })
    if (placement === 'new' && !newProject.success) {
      setError(newProject.error.issues[0]?.message ?? 'Revisa el nombre del nuevo proyecto.')
      return
    }
    let destination: ImportDestination
    if (placement === 'new' && newProject.success)
      destination = { kind: 'new', project: newProject.data }
    else if (placement === 'branch' && target)
      destination = {
        kind: 'branch',
        parentId: target.item.id,
        expectedVersion: target.item.version,
      }
    else destination = { kind: 'root' }

    setError('')
    setConfirmation({
      request: prepareImport(
        document,
        destination.kind === 'new' ? crypto.randomUUID() : project!.id,
        destination,
        preserveIds,
      ),
      label:
        destination.kind === 'new'
          ? 'Proyecto nuevo: ' + destination.project.name
          : destination.kind === 'branch'
            ? branchName
            : 'Nuevas ramas en ' + project?.name,
    })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || saved || reading) return
    if (!request) {
      review()
      return
    }
    setError('')
    try {
      setSaved(await runImport(request))
    } catch (failure) {
      setError(errorMessage(failure))
    }
  }

  function close() {
    readAttempt.current += 1
    if (saved) onDone(saved)
    else onClose()
  }

  const title = backupOnly ? 'Recuperar copia del proyecto' : 'Importar WBS'
  const itemCount = document?.items.length ?? 0
  const linkCount = document?.references.length ?? 0
  const roadmap = document?.roadmap
  return (
    <Dialog title={title} className="dialog-wide" busy={saving} onClose={close}>
      {saved ? (
        <>
          <p className="save-status tone-good import-success" role="status">
            Importación completada en «{saved.name}»: {itemCount}{' '}
            {itemCount === 1 ? 'elemento' : 'elementos'} y {linkCount}{' '}
            {linkCount === 1 ? 'referencia' : 'referencias'}.
            {roadmap &&
              ` Roadmap: ${roadmap.phases.length} fases y ${roadmap.milestones.length} hitos.`}
          </p>
          <div className="dialog-actions">
            <button className="button button-primary" type="button" onClick={close}>
              {request?.destination.kind === 'new' ? 'Abrir proyecto' : 'Terminar'}
            </button>
          </div>
        </>
      ) : (
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <label className="field">
            <span>Archivo JSON</span>
            <input
              type="file"
              accept=".json,application/json"
              disabled={Boolean(request) || saving}
              onChange={(event) => void readFile(event.currentTarget.files?.[0])}
            />
          </label>
          {reading && <LoadingState label="Validando archivo…" />}
          {source?.errors.map((message, index) => (
            <InlineError key={index}>{message}</InlineError>
          ))}
          {document && source && counts && (
            <section className="import-preview" aria-labelledby={headingId}>
              <h3 id={headingId}>Vista previa</h3>
              {source.documents.length > 1 ? (
                <label className="field">
                  <span>Proyecto de origen</span>
                  <select
                    value={sourceIndex}
                    disabled={Boolean(request)}
                    onChange={(event) => {
                      const index = Number(event.currentTarget.value)
                      setSourceIndex(index)
                      setNewName(source.documents[index]!.project.name)
                      setError('')
                      setPreserveIds(false)
                    }}
                  >
                    {source.documents.map((entry, index) => (
                      <option key={entry.project.id} value={index}>
                        {entry.project.name} · {index + 1}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p>
                  Origen: <strong>{document.project.name}</strong>
                </p>
              )}
              {document.project.description && (
                <p className="muted">{document.project.description}</p>
              )}
              <dl className="import-counts">
                <div>
                  <dt>Elementos</dt>
                  <dd>{document.items.length}</dd>
                </div>
                <div>
                  <dt>Referencias</dt>
                  <dd>{document.references.length}</dd>
                </div>
                <div>
                  <dt>Archivados</dt>
                  <dd>{counts.archivedCount}</dd>
                </div>
                {document.backlog && (
                  <div>
                    <dt>Tareas</dt>
                    <dd>{document.backlog.length}</dd>
                  </div>
                )}
                {roadmap && (
                  <>
                    <div>
                      <dt>Fases</dt>
                      <dd>{roadmap.phases.length}</dd>
                    </div>
                    <div>
                      <dt>Hitos</dt>
                      <dd>{roadmap.milestones.length}</dd>
                    </div>
                  </>
                )}
              </dl>
              <p className="muted">
                {counts.levels
                  .map((count, index) => 'Nivel ' + (index + 1) + ': ' + count)
                  .join(' · ')}
              </p>
              <p className="muted">
                {source.legacy
                  ? 'Copia de demostración v1 · se recupera un proyecto por vez.'
                  : isBackup
                    ? 'Copia del proyecto · esquema ' + document.schemaVersion
                    : 'Estructura WBS · esquema 1'}
              </p>
              {counts.archivedCount > 0 && (
                <p className="tone-warning">Los elementos archivados seguirán en Archivados.</p>
              )}
              {!document.items.length && (
                <p className="tone-warning">El archivo creará un proyecto sin elementos WBS.</p>
              )}
              <StructurePreview key={document.project.id} document={document} />
            </section>
          )}
          {document && !request && (
            <>
              <label className="field">
                <span>Destino</span>
                <select
                  value={placement}
                  onChange={(event) => {
                    setPlacement(event.currentTarget.value as Placement)
                    setError('')
                  }}
                >
                  <option value="new">Proyecto nuevo</option>
                  {canAdd && <option value="root">Nuevas ramas en «{project?.name}»</option>}
                  {canAdd && (
                    <option value="branch" disabled={!allowBranch}>
                      Dentro de la rama seleccionada
                    </option>
                  )}
                </select>
              </label>
              {canAdd && target && branchProblem && <p className="tone-warning">{branchProblem}</p>}
              {placement === 'branch' && target && <p className="muted">{branchName}</p>}
              {placement === 'new' && (
                <label className="field">
                  <span>Nombre del nuevo proyecto</span>
                  <input
                    value={newName}
                    required
                    maxLength={100}
                    onChange={(event) => setNewName(event.currentTarget.value)}
                  />
                </label>
              )}
              {placement === 'new' && isBackup && (
                <label className="wbs-check">
                  <input
                    type="checkbox"
                    checked={preserveIds}
                    onChange={(event) => setPreserveIds(event.currentTarget.checked)}
                  />
                  Conservar UUID de elementos y referencias si no hay colisiones
                  {roadmap &&
                    (document.backlog
                      ? ' (incluye fases, hitos y tareas)'
                      : ' (incluye fases e hitos)')}
                </label>
              )}
            </>
          )}
          {confirmation && (
            <div className="import-confirm" role="status">
              <strong>Confirma el destino</strong>
              <p>{confirmation.label}</p>
              <p className="muted">
                No se sobrescribirá ningún registro, ni se importarán cuentas o historial previo.
              </p>
            </div>
          )}
          {error && <InlineError>{error}</InlineError>}
          <div className="dialog-actions">
            <button
              className="button button-secondary"
              type="button"
              disabled={saving}
              onClick={
                request
                  ? () => {
                      setConfirmation(null)
                      setError('')
                    }
                  : close
              }
            >
              {request ? 'Volver a la vista previa' : 'Cancelar'}
            </button>
            <button
              className="button button-primary"
              disabled={!document || saving || reading || (!request && !canConfirm)}
            >
              {saving
                ? 'Importando…'
                : request
                  ? backupOnly
                    ? 'Restaurar ahora'
                    : 'Importar ahora'
                  : 'Revisar importación'}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  )
}

function StructurePreview({ document }: { document: WbsDocument }) {
  const [limit, setLimit] = useState(PREVIEW_PAGE_SIZE)
  const rows = useMemo(() => {
    const children = new Map<string | null, PortableItem[]>()
    document.items.forEach((item) => {
      const siblings = children.get(item.parent_id)
      if (siblings) siblings.push(item)
      else children.set(item.parent_id, [item])
    })
    const rows: { item: PortableItem; depth: number; archived: boolean }[] = []
    function visit(parentId: string | null, depth: number, parentArchived: boolean) {
      for (const item of (children.get(parentId) ?? []).sort((a, b) => a.position - b.position)) {
        const archived = parentArchived || Boolean(item.archived_at)
        rows.push({ item, depth, archived })
        visit(item.id, depth + 1, archived)
      }
    }
    visit(null, 0, false)
    return rows
  }, [document])

  if (!rows.length) return null
  return (
    <details className="import-tree-preview">
      <summary>Ver estructura del archivo</summary>
      <ul>
        {rows.slice(0, limit).map(({ item, depth, archived }) => (
          <li key={item.id} style={{ paddingInlineStart: depth * 14 }}>
            {item.name}
            {archived && <small className="muted"> · Archivado</small>}
          </li>
        ))}
      </ul>
      {rows.length > limit && (
        <button
          className="button button-quiet"
          type="button"
          onClick={() => setLimit((current) => current + PREVIEW_PAGE_SIZE)}
        >
          Mostrar más elementos
        </button>
      )}
    </details>
  )
}
