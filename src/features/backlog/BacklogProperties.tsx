import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Copy,
  History,
  PanelRightClose,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { IconButton } from '../../components/ui/IconButton'
import { InlineError } from '../../components/ui/Notice'
import { DraftReferences } from '../wbs/components/DraftReferences'
import {
  MAX_TASK_REFERENCES,
  taskCode,
  taskPriorityLabels,
  taskPrioritySchema,
  taskStatusLabels,
  taskStatusSchema,
  taskTypeLabels,
  taskTypeSchema,
} from './model'
import type { BacklogSnapshot, BacklogTask, TaskFields } from './model'
import type { LinkOption } from './BacklogToolbar'
import { linkedUrl } from './views'

const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })

function linkName(option: LinkOption) {
  return option.label + (option.archived ? ' (archivado)' : '')
}

export function BacklogProperties({
  projectId,
  task,
  fields,
  items,
  milestones,
  members,
  dirty,
  editable,
  busy,
  conflict,
  error,
  previous,
  next,
  onClose,
  onChange,
  onSave,
  onDiscard,
  onDuplicate,
  onArchive,
  onReorder,
  onHistory,
}: {
  projectId: string
  task?: BacklogTask
  fields: TaskFields | null
  items: LinkOption[]
  milestones: LinkOption[]
  members: BacklogSnapshot['members']
  dirty: boolean
  editable: boolean
  busy: boolean
  conflict: boolean
  error: string
  previous?: BacklogTask
  next?: BacklogTask
  onClose: () => void
  onChange: (fields: Partial<TaskFields>) => void
  onSave: () => void
  onDiscard: () => void
  onDuplicate: () => void
  onArchive: () => void
  onReorder: (peer: BacklogTask) => void
  onHistory: () => void
}) {
  const archived = Boolean(task?.archived_at)
  const canEdit = editable && !busy && !archived
  const canAct = editable && !dirty && !busy
  const assigneeMissing =
    fields?.assignee_id && !members.some(({ id }) => id === fields.assignee_id)
  return (
    <aside className="properties-panel" aria-label="Propiedades de la tarea">
      <div className="properties-heading">
        <span>Propiedades</span>
        <IconButton label="Contraer propiedades" onClick={onClose}>
          <PanelRightClose size={17} />
        </IconButton>
      </div>
      {!fields ? (
        <p className="properties-empty muted">{error || 'Selecciona una tarea.'}</p>
      ) : (
        <form
          className="properties-form"
          onSubmit={(event) => {
            event.preventDefault()
            onSave()
          }}
        >
          <div className="properties-body">
            <div className="properties-title">
              <div className="item-kind">{task ? taskCode(task) : 'Nueva tarea'}</div>
              <h2>{task?.name ?? 'Crear tarea'}</h2>
              {!editable && <p className="read-only-note">Solo lectura</p>}
              {archived && (
                <p className="archive-info">
                  <Archive size={14} aria-hidden /> Archivada
                </p>
              )}
            </div>
            {error && <InlineError>{error}</InlineError>}
            <fieldset className="form-stack property-fields" disabled={!canEdit}>
              <label className="field">
                Nombre
                <input
                  required
                  maxLength={120}
                  value={fields.name}
                  onChange={(event) => onChange({ name: event.currentTarget.value })}
                />
              </label>
              <label className="field">
                Descripción
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={fields.description}
                  onChange={(event) => onChange({ description: event.currentTarget.value })}
                />
              </label>
              <div className="roadmap-field-pair">
                <label className="field">
                  Tipo
                  <select
                    className="roadmap-select"
                    value={fields.type}
                    onChange={(event) =>
                      onChange({ type: taskTypeSchema.parse(event.currentTarget.value) })
                    }
                  >
                    {taskTypeSchema.options.map((type) => (
                      <option key={type} value={type}>
                        {taskTypeLabels[type]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Estado
                  <select
                    className="roadmap-select"
                    value={fields.status}
                    onChange={(event) =>
                      onChange({ status: taskStatusSchema.parse(event.currentTarget.value) })
                    }
                  >
                    {taskStatusSchema.options.map((status) => (
                      <option key={status} value={status}>
                        {taskStatusLabels[status]}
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
                      onChange({ priority: taskPrioritySchema.parse(event.currentTarget.value) })
                    }
                  >
                    {taskPrioritySchema.options.map((priority) => (
                      <option key={priority} value={priority}>
                        {taskPriorityLabels[priority]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Responsable
                  <select
                    className="roadmap-select"
                    value={fields.assignee_id ?? ''}
                    onChange={(event) =>
                      onChange({ assignee_id: event.currentTarget.value || null })
                    }
                  >
                    <option value="">Sin responsable</option>
                    {assigneeMissing && (
                      <option value={fields.assignee_id!} disabled>
                        Miembro no disponible
                      </option>
                    )}
                    {members.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Esfuerzo estimado (horas)
                  <input
                    type="number"
                    min={0}
                    max={999999.99}
                    step={0.01}
                    value={fields.estimated_hours ?? ''}
                    onChange={(event) =>
                      onChange({
                        estimated_hours:
                          event.currentTarget.value === ''
                            ? null
                            : event.currentTarget.valueAsNumber,
                      })
                    }
                  />
                </label>
                <label className="field">
                  Fecha límite
                  <input
                    type="date"
                    min="0001-01-01"
                    max="9999-12-31"
                    value={fields.due_on ?? ''}
                    onChange={(event) => onChange({ due_on: event.currentTarget.value || null })}
                  />
                </label>
              </div>
              <label className="field">
                Criterios de aceptación
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={fields.acceptance_notes}
                  onChange={(event) => onChange({ acceptance_notes: event.currentTarget.value })}
                />
              </label>
            </fieldset>
            <details className="wbs-references">
              <summary>
                Vínculos del proyecto (
                {fields.wbs_item_ids.length + Number(Boolean(fields.milestone_id))})
              </summary>
              <div className="reference-content">
                {canEdit && (
                  <label className="field">
                    Vincular elemento WBS
                    <select
                      className="roadmap-select"
                      value=""
                      onChange={(event) => {
                        const id = event.currentTarget.value
                        if (id) onChange({ wbs_item_ids: [...fields.wbs_item_ids, id] })
                      }}
                    >
                      <option value="">Seleccionar elemento…</option>
                      {items
                        .filter(({ id }) => !fields.wbs_item_ids.includes(id))
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {linkName(item)}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {fields.wbs_item_ids.length > 0 && (
                  <ul className="reference-list">
                    {fields.wbs_item_ids.map((id) => {
                      const item = items.find((option) => option.id === id)
                      return (
                        <li key={id}>
                          <div className="reference-title">
                            {item ? (
                              <Link to={linkedUrl('wbs', projectId, id)}>{linkName(item)}</Link>
                            ) : (
                              <span>Elemento WBS no disponible</span>
                            )}
                          </div>
                          {canEdit && (
                            <IconButton
                              label={'Quitar vínculo WBS: ' + (item?.label ?? id)}
                              onClick={() =>
                                onChange({
                                  wbs_item_ids: fields.wbs_item_ids.filter(
                                    (linked) => linked !== id,
                                  ),
                                })
                              }
                            >
                              ×
                            </IconButton>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
                <label className="field">
                  Hito del Roadmap
                  <select
                    className="roadmap-select"
                    disabled={!canEdit}
                    value={fields.milestone_id ?? ''}
                    onChange={(event) =>
                      onChange({ milestone_id: event.currentTarget.value || null })
                    }
                  >
                    <option value="">Sin hito</option>
                    {fields.milestone_id &&
                      !milestones.some(({ id }) => id === fields.milestone_id) && (
                        <option value={fields.milestone_id} disabled>
                          Hito no disponible
                        </option>
                      )}
                    {milestones.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {linkName(entry)}
                      </option>
                    ))}
                  </select>
                </label>
                {milestones.some(({ id }) => id === fields.milestone_id) && (
                  <Link
                    className="button button-secondary self-start"
                    to={linkedUrl('roadmap', projectId, fields.milestone_id!)}
                  >
                    Abrir hito en Roadmap
                  </Link>
                )}
              </div>
            </details>
            <DraftReferences
              references={fields.references}
              limit={MAX_TASK_REFERENCES}
              editable={canEdit}
              onChange={(references) => onChange({ references })}
            />
            {task && (
              <>
                <details className="wbs-references">
                  <summary>Fechas y autoría</summary>
                  <dl className="history-values reference-content">
                    <div>
                      <dt>Autor</dt>
                      <dd>
                        {members.find(({ id }) => id === task.created_by)?.label ?? task.created_by}
                      </dd>
                    </div>
                    <div>
                      <dt>Creación</dt>
                      <dd>{dateTime.format(new Date(task.created_at))}</dd>
                    </div>
                    <div>
                      <dt>Modificación</dt>
                      <dd>{dateTime.format(new Date(task.updated_at))}</dd>
                    </div>
                    {task.archived_at && (
                      <div>
                        <dt>Archivada el</dt>
                        <dd>{dateTime.format(new Date(task.archived_at))}</dd>
                      </div>
                    )}
                    {task.archived_by && (
                      <div>
                        <dt>Archivada por</dt>
                        <dd>
                          {members.find(({ id }) => id === task.archived_by)?.label ??
                            task.archived_by}
                        </dd>
                      </div>
                    )}
                  </dl>
                </details>
                <div className="properties-actions">
                  {editable && (
                    <>
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={!canAct}
                        onClick={onDuplicate}
                      >
                        <Copy size={15} aria-hidden /> Duplicar
                      </button>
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
                      {!archived && (
                        <>
                          <IconButton
                            label="Subir tarea en el orden manual"
                            disabled={!canAct || !previous}
                            onClick={() => {
                              if (previous) onReorder(previous)
                            }}
                          >
                            <ArrowUp size={15} />
                          </IconButton>
                          <IconButton
                            label="Bajar tarea en el orden manual"
                            disabled={!canAct || !next}
                            onClick={() => {
                              if (next) onReorder(next)
                            }}
                          >
                            <ArrowDown size={15} />
                          </IconButton>
                        </>
                      )}
                    </>
                  )}
                  <IconButton label="Historial de esta tarea" onClick={onHistory}>
                    <History size={16} />
                  </IconButton>
                </div>
              </>
            )}
            {dirty && (
              <div className="properties-save">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busy}
                  onClick={onDiscard}
                >
                  {conflict ? 'Descartar borrador' : task ? 'Descartar' : 'Cancelar'}
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={!canEdit || conflict}
                >
                  {busy ? 'Guardando…' : 'Guardar tarea'}
                </button>
              </div>
            )}
          </div>
        </form>
      )}
    </aside>
  )
}
