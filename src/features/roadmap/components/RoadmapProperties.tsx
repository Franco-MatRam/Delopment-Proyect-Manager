import { Archive, ArchiveRestore, ArrowDown, ArrowUp, History, PanelRightClose } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { InlineError } from '../../../components/ui/Notice'
import type { WorkspaceRepository } from '../../../lib/repository'
import { RelatedTasks } from '../../backlog/RelatedTasks'
import type { RoadmapDraft } from '../draft'
import { isMilestone, MAX_MILESTONE_REFERENCES, priorityLabels, statusLabels } from '../model'
import type { MilestoneFields, PhaseFields, RoadmapPhase, RoadmapRecord } from '../model'
import { byPosition } from '../views'
import { DraftReferences } from '../../wbs/components/DraftReferences'
import { WbsLinks } from './WbsLinks'

const adminDate = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })

export function RoadmapProperties({
  form,
  record,
  phases,
  repository,
  projectId,
  editable,
  archived,
  phaseArchived,
  busy,
  dirty,
  conflict,
  error,
  previous,
  next,
  onChange,
  onClose,
  onSubmit,
  onDiscard,
  onReload,
  onArchive,
  onReorder,
  onHistory,
}: {
  form: RoadmapDraft | null
  record?: RoadmapRecord
  phases: RoadmapPhase[]
  repository: WorkspaceRepository
  projectId: string
  editable: boolean
  archived: boolean
  phaseArchived: boolean
  busy: boolean
  dirty: boolean
  conflict: boolean
  error: string
  previous?: RoadmapRecord
  next?: RoadmapRecord
  onChange: (draft: RoadmapDraft) => void
  onClose: () => void
  onSubmit: (form: RoadmapDraft) => void
  onDiscard: () => void
  onReload: () => void
  onArchive: () => void
  onReorder: (peer: RoadmapRecord) => void
  onHistory: () => void
}) {
  const typeLabel = form?.entity === 'phase' ? 'Fase' : 'Hito'
  const canChange = editable && !archived && !busy
  const canAct = editable && !dirty && !busy && !conflict

  function commonChange(
    fields: Partial<Pick<PhaseFields, 'name' | 'description' | 'objective' | 'deliverable'>>,
  ) {
    if (form?.entity === 'phase') onChange({ ...form, fields: { ...form.fields, ...fields } })
    else if (form) onChange({ ...form, fields: { ...form.fields, ...fields } })
  }

  return (
    <aside className="properties-panel" aria-label="Propiedades del Roadmap">
      <div className="properties-heading">
        <span>Propiedades</span>
        <IconButton label="Contraer propiedades" onClick={onClose}>
          <PanelRightClose size={17} />
        </IconButton>
      </div>
      {!form ? (
        <p className="properties-empty muted">Selecciona una fase o un hito.</p>
      ) : (
        <form
          className="properties-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            onSubmit(form)
          }}
        >
          <div className="properties-body">
            <div className="properties-title">
              <div className="item-kind">
                {form.expectedVersion === null
                  ? form.entity === 'phase'
                    ? 'Nueva fase'
                    : 'Nuevo hito'
                  : typeLabel}
              </div>
              <h2>{record?.name ?? (form.entity === 'phase' ? 'Crear fase' : 'Crear hito')}</h2>
              {!editable && <p className="read-only-note">Solo lectura</p>}
              {archived && (
                <p className="archive-info">
                  <Archive size={14} aria-hidden />{' '}
                  {phaseArchived ? 'Archivado por su fase' : 'Archivado'}
                </p>
              )}
            </div>
            <fieldset className="form-stack property-fields" disabled={!canChange}>
              <label className="field">
                Nombre
                <input
                  required
                  maxLength={120}
                  value={form.fields.name}
                  autoFocus={form.expectedVersion === null}
                  onChange={(event) => commonChange({ name: event.currentTarget.value })}
                />
              </label>
              {form.entity === 'phase' ? (
                <div className="roadmap-field-pair">
                  <DateField
                    label="Inicio"
                    value={form.fields.start_on}
                    onChange={(start_on) =>
                      onChange({ ...form, fields: { ...form.fields, start_on } })
                    }
                  />
                  <DateField
                    label="Fin"
                    value={form.fields.end_on}
                    onChange={(end_on) => onChange({ ...form, fields: { ...form.fields, end_on } })}
                  />
                </div>
              ) : (
                <MilestonePlanning
                  fields={form.fields}
                  phases={phases}
                  onChange={(fields) => onChange({ ...form, fields })}
                />
              )}
              <TextField
                label="Descripción"
                value={form.fields.description}
                onChange={(description) => commonChange({ description })}
              />
              <TextField
                label="Objetivo"
                value={form.fields.objective}
                onChange={(objective) => commonChange({ objective })}
              />
              <TextField
                label="Entregable esperado"
                value={form.fields.deliverable}
                onChange={(deliverable) => commonChange({ deliverable })}
              />
              {form.entity === 'milestone' && (
                <>
                  <TextField
                    label="Criterios de aceptación"
                    value={form.fields.acceptance_notes}
                    onChange={(acceptance_notes) =>
                      onChange({ ...form, fields: { ...form.fields, acceptance_notes } })
                    }
                  />
                  <TextField
                    label="Notas"
                    value={form.fields.notes}
                    onChange={(notes) => onChange({ ...form, fields: { ...form.fields, notes } })}
                  />
                </>
              )}
            </fieldset>
            {form.entity === 'milestone' && (
              <>
                <WbsLinks
                  ids={form.fields.wbs_item_ids}
                  projectId={projectId}
                  repository={repository}
                  editable={canChange}
                  onChange={(wbs_item_ids) =>
                    onChange({ ...form, fields: { ...form.fields, wbs_item_ids } })
                  }
                />
                <DraftReferences
                  limit={MAX_MILESTONE_REFERENCES}
                  references={form.fields.references}
                  editable={canChange}
                  onChange={(references) =>
                    onChange({ ...form, fields: { ...form.fields, references } })
                  }
                />
              </>
            )}
            {record && (
              <details className="item-admin">
                <summary>Datos administrativos</summary>
                <dl>
                  <div>
                    <dt>Identificador</dt>
                    <dd className="roadmap-record-id">{record.id}</dd>
                  </div>
                  <div>
                    <dt>Creación</dt>
                    <dd>{adminDate.format(new Date(record.created_at))}</dd>
                  </div>
                  <div>
                    <dt>Último cambio</dt>
                    <dd>{adminDate.format(new Date(record.updated_at))}</dd>
                  </div>
                  {record.archived_at && (
                    <div>
                      <dt>Archivado</dt>
                      <dd>{adminDate.format(new Date(record.archived_at))}</dd>
                    </div>
                  )}
                </dl>
              </details>
            )}
          </div>
          <div className="properties-footer roadmap-properties-footer">
            {error && <InlineError>{error}</InlineError>}
            {conflict && (
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={onReload}
              >
                Cargar versión actual
              </button>
            )}
            {record && isMilestone(record) && (
              <RelatedTasks
                repository={repository}
                projectId={projectId}
                kind="milestone"
                id={record.id}
              />
            )}
            {record && form.expectedVersion !== null && (
              <div className="properties-actions">
                {editable && !phaseArchived && (
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={!canAct}
                    onClick={onArchive}
                  >
                    {archived ? (
                      <ArchiveRestore size={15} aria-hidden />
                    ) : (
                      <Archive size={15} aria-hidden />
                    )}
                    {archived ? 'Restaurar' : 'Archivar'}
                  </button>
                )}
                {editable && !archived && (
                  <>
                    <IconButton
                      label="Subir en el orden"
                      disabled={!canAct || !previous}
                      onClick={() => {
                        if (previous) onReorder(previous)
                      }}
                    >
                      <ArrowUp size={15} />
                    </IconButton>
                    <IconButton
                      label="Bajar en el orden"
                      disabled={!canAct || !next}
                      onClick={() => {
                        if (next) onReorder(next)
                      }}
                    >
                      <ArrowDown size={15} />
                    </IconButton>
                  </>
                )}
                <IconButton
                  label={'Historial de ' + (isMilestone(record) ? 'este hito' : 'esta fase')}
                  disabled={busy}
                  onClick={onHistory}
                >
                  <History size={16} />
                </IconButton>
              </div>
            )}
            {dirty && (
              <div className="properties-save">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busy}
                  onClick={onDiscard}
                >
                  {form.expectedVersion === null ? 'Cancelar' : 'Descartar'}
                </button>
                <button className="button button-primary" disabled={!canChange || conflict}>
                  {busy ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            )}
          </div>
        </form>
      )}
    </aside>
  )
}

function TextField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="field">
      {label}
      <textarea
        maxLength={4000}
        rows={2}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </label>
  )
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string | null
  onChange: (value: string | null) => void
}) {
  return (
    <label className="field">
      {label}
      <input
        type="date"
        min="0001-01-01"
        max="9999-12-31"
        value={value ?? ''}
        onChange={(event) => onChange(event.currentTarget.value || null)}
      />
    </label>
  )
}

function MilestonePlanning({
  fields,
  phases,
  onChange,
}: {
  fields: MilestoneFields
  phases: RoadmapPhase[]
  onChange: (fields: MilestoneFields) => void
}) {
  return (
    <>
      <label className="field">
        Fase
        <select
          className="roadmap-select"
          value={fields.phase_id ?? ''}
          onChange={(event) => onChange({ ...fields, phase_id: event.currentTarget.value || null })}
        >
          <option value="">Sin fase</option>
          {phases
            .filter((phase) => !phase.archived_at || phase.id === fields.phase_id)
            .sort(byPosition)
            .map((phase) => (
              <option key={phase.id} value={phase.id} disabled={Boolean(phase.archived_at)}>
                {phase.name}
                {phase.archived_at ? ' (archivada)' : ''}
              </option>
            ))}
        </select>
      </label>
      <div className="roadmap-field-pair">
        <label className="field">
          Estado
          <select
            className="roadmap-select"
            value={fields.status}
            onChange={(event) =>
              onChange({
                ...fields,
                status: event.currentTarget.value as MilestoneFields['status'],
              })
            }
          >
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Prioridad
          <select
            className="roadmap-select"
            value={fields.priority}
            onChange={(event) =>
              onChange({
                ...fields,
                priority: event.currentTarget.value as MilestoneFields['priority'],
              })
            }
          >
            {Object.entries(priorityLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <DateField
          label="Fecha objetivo"
          value={fields.target_on}
          onChange={(target_on) => onChange({ ...fields, target_on })}
        />
        <label className="field">
          Avance (%)
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            required
            value={Number.isNaN(fields.progress) ? '' : fields.progress}
            onChange={(event) =>
              onChange({ ...fields, progress: event.currentTarget.valueAsNumber })
            }
          />
        </label>
      </div>
    </>
  )
}
