import { useEffect, useRef } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowRightLeft,
  Archive,
  Check,
  CircleAlert,
  CircleDashed,
  Copy,
  GitBranchPlus,
  History,
  LoaderCircle,
  PanelRightClose,
  RotateCcw,
} from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { InlineError } from '../../../components/ui/Notice'
import {
  MAX_DEPTH,
  MAX_NAME_LENGTH,
  MAX_NOTES_LENGTH,
  itemFieldsSchema,
  levelLabels,
} from '../model'
import type { ItemFields } from '../model'
import type { TreeRow } from '../tree'

const dateFormat = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' })

export type PropertiesFocusRequest = { field?: keyof ItemFields; selectName?: boolean }

type Props = {
  row: TreeRow | undefined
  values: ItemFields | null
  canWrite: boolean
  dirty: boolean
  saving: boolean
  conflict: boolean
  error: string | null
  refreshing: boolean
  focusRequest?: PropertiesFocusRequest | null
  references?: ReactNode
  onHistory?: () => void
  bulk?: {
    count: number
    hidden: number
    onMove?: () => void
    onDuplicate?: () => void
    archive: { restore: boolean; reason?: string; run: () => void }
  }
  onClose: () => void
  onChange: (field: keyof ItemFields, value: string) => void
  onSave: (fields: ItemFields) => void
  onReload: () => void
  onAddChild: () => void
  onArchive: () => void
}

export function PropertiesPanel({
  row,
  values,
  canWrite,
  dirty,
  saving,
  conflict,
  error,
  refreshing,
  focusRequest,
  references,
  onHistory,
  bulk,
  onClose,
  onChange,
  onSave,
  onReload,
  onAddChild,
  onArchive,
}: Props) {
  const form = useRef<HTMLFormElement>(null)
  const editable = Boolean(row && canWrite && !row.archived)
  const validation = itemFieldsSchema.safeParse(values)
  const nameError =
    dirty && !validation.success ? validation.error.flatten().fieldErrors.name?.[0] : undefined

  useEffect(() => {
    if (!focusRequest) return
    const field = form.current?.elements.namedItem(focusRequest.field ?? 'name')
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.focus()
      if (focusRequest.selectName) field.select()
    }
  }, [focusRequest])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editable && dirty && validation.success && !saving && !conflict) onSave(validation.data)
  }

  return (
    <aside id="wbs-properties" className="properties-panel" aria-label="Propiedades">
      <div className="properties-heading">
        <span>Propiedades</span>
        <IconButton label="Ocultar propiedades" onClick={onClose}>
          <PanelRightClose size={17} />
        </IconButton>
      </div>
      {bulk ? (
        <div className="properties-body bulk-properties">
          <h2>{bulk.count} elementos seleccionados</h2>
          {bulk.hidden > 0 && <p className="muted">Fuera de la vista actual: {bulk.hidden}</p>}
          {canWrite ? (
            <div className="bulk-actions">
              {bulk.onMove && (
                <button className="button button-secondary" disabled={saving} onClick={bulk.onMove}>
                  <ArrowRightLeft size={15} aria-hidden="true" /> Mover selección
                </button>
              )}
              {bulk.onDuplicate && (
                <button
                  className="button button-secondary"
                  disabled={saving}
                  onClick={bulk.onDuplicate}
                >
                  <Copy size={15} aria-hidden="true" /> Duplicar selección
                </button>
              )}
              <button
                className="button button-secondary"
                disabled={saving || Boolean(bulk.archive.reason)}
                onClick={bulk.archive.run}
              >
                {bulk.archive.restore ? (
                  <RotateCcw size={15} aria-hidden="true" />
                ) : (
                  <Archive size={15} aria-hidden="true" />
                )}
                {bulk.archive.restore ? 'Restaurar selección' : 'Archivar selección'}
              </button>
              {bulk.archive.reason && <p className="muted">{bulk.archive.reason}</p>}
            </div>
          ) : (
            <p className="read-only-note">Solo lectura</p>
          )}
        </div>
      ) : row && values ? (
        <form className="properties-form" ref={form} onSubmit={submit}>
          <div className="properties-body">
            <div className="properties-title">
              <div className="item-kind">
                <span className={`level-mark level-${row.depth}`} aria-hidden="true" />
                <span className="item-kind-code">{row.code}</span>
                <span className="metadata-divider" aria-hidden="true">
                  /
                </span>
                <span>{levelLabels[row.depth - 1]}</span>
              </div>
              <h2>{row.item.name}</h2>
              {row.archived && (
                <div className="archive-info">
                  <Archive size={15} aria-hidden />
                  {row.archivedAncestorId
                    ? 'Archivado por su elemento superior'
                    : 'Elemento archivado'}
                </div>
              )}
              {!canWrite && <p className="read-only-note">Solo lectura</p>}
            </div>

            <div className="form-stack property-fields">
              <label className="field">
                <span>Nombre</span>
                <input
                  name="name"
                  value={values.name}
                  maxLength={MAX_NAME_LENGTH}
                  readOnly={!editable || saving}
                  onChange={(event) => onChange('name', event.currentTarget.value)}
                  aria-invalid={Boolean(nameError)}
                  aria-describedby={nameError ? 'wbs-name-error' : undefined}
                />
                {nameError && (
                  <small id="wbs-name-error" className="field-error">
                    {nameError}
                  </small>
                )}
              </label>
              {(
                [
                  ['description', 'Descripción', 'Describe el alcance de este elemento.'],
                  ['deliverable', 'Entregable', 'Define el resultado esperado.'],
                  [
                    'acceptance_notes',
                    'Criterios de aceptación',
                    'Indica cómo se comprobará el resultado.',
                  ],
                ] as const
              ).map(([field, label, placeholder]) => (
                <label className="field" key={field}>
                  <span>{label}</span>
                  <textarea
                    name={field}
                    value={values[field]}
                    readOnly={!editable || saving}
                    onChange={(event) => onChange(field, event.currentTarget.value)}
                    rows={2}
                    placeholder={editable ? placeholder : undefined}
                    maxLength={MAX_NOTES_LENGTH}
                  />
                </label>
              ))}
            </div>
            {(references || onHistory) && (
              <div className="property-links">
                {onHistory && (
                  <button className="button button-quiet" type="button" onClick={onHistory}>
                    <History size={15} aria-hidden /> Historial del elemento
                  </button>
                )}
                {references}
              </div>
            )}
            <details className="item-admin">
              <summary>Información del elemento</summary>
              <dl>
                <div>
                  <dt>Creado</dt>
                  <dd>{dateFormat.format(new Date(row.item.created_at))}</dd>
                </div>
                <div>
                  <dt>Actualizado</dt>
                  <dd>{dateFormat.format(new Date(row.item.updated_at))}</dd>
                </div>
                <div>
                  <dt>Versión</dt>
                  <dd>{row.item.version}</dd>
                </div>
                {row.item.archived_at && (
                  <div>
                    <dt>Archivado</dt>
                    <dd>{dateFormat.format(new Date(row.item.archived_at))}</dd>
                  </div>
                )}
              </dl>
            </details>
          </div>

          {canWrite && (
            <div className="properties-footer">
              {error && <InlineError>{error}</InlineError>}
              {conflict && (
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={onReload}
                  disabled={refreshing}
                >
                  <RotateCcw size={15} aria-hidden />
                  {refreshing ? 'Cargando…' : 'Cargar versión actual'}
                </button>
              )}
              {editable && (
                <>
                  <div className="properties-save">
                    <SaveStatus dirty={dirty} saving={saving} error={Boolean(error)} />
                    <button
                      className="button button-primary"
                      disabled={!dirty || !validation.success || saving || conflict}
                    >
                      Guardar
                    </button>
                  </div>
                  <div className="properties-actions">
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={onAddChild}
                      disabled={row.depth >= MAX_DEPTH || saving}
                    >
                      <GitBranchPlus size={15} aria-hidden /> Subelemento
                    </button>
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={onArchive}
                      disabled={saving}
                    >
                      <Archive size={15} aria-hidden /> Archivar
                    </button>
                  </div>
                </>
              )}
              {row.archived && !row.archivedAncestorId && (
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={onArchive}
                  disabled={saving}
                >
                  <RotateCcw size={15} aria-hidden /> Restaurar
                </button>
              )}
            </div>
          )}
        </form>
      ) : (
        <p className="properties-empty">Selecciona un elemento para consultar sus propiedades.</p>
      )}
    </aside>
  )
}

export function SaveStatus({
  dirty,
  saving,
  error,
}: {
  dirty: boolean
  saving: boolean
  error: boolean
}) {
  if (saving)
    return (
      <span className="save-status" role="status">
        <LoaderCircle size={14} className="spinner" aria-hidden /> Guardando…
      </span>
    )
  if (error)
    return (
      <span className="save-status tone-warning" role="status">
        <CircleAlert size={14} aria-hidden /> No guardado
      </span>
    )
  if (dirty)
    return (
      <span className="save-status tone-warning" role="status">
        <CircleDashed size={14} aria-hidden /> Cambios pendientes
      </span>
    )
  return (
    <span className="save-status tone-good" role="status">
      <Check size={14} aria-hidden /> Cambios guardados
    </span>
  )
}
