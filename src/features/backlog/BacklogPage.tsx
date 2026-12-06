import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ClipboardPlus, Download, History, PanelRightOpen } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { SectionHeading } from '../../app/layouts/SectionHeading'
import { useWorkspace } from '../../app/workspace-context'
import { Dialog } from '../../components/ui/Dialog'
import { IconButton } from '../../components/ui/IconButton'
import { InlineError, LoadingState } from '../../components/ui/Notice'
import { LeaveWarning, useLeaveGuard } from '../../hooks/useLeaveGuard'
import { datedFilename, downloadFile } from '../../lib/download'
import { errorMessage, isConflict, WorkspaceError } from '../../lib/errors'
import type { WorkspaceRepository } from '../../lib/repository'
import type { Project } from '../projects/model'
import { roadmapKey } from '../roadmap/queries'
import { wbsItemsKey } from '../wbs/queries'
import { buildTree } from '../wbs/tree'
import { BacklogBulk } from './BacklogBulk'
import type { BulkChange } from './BacklogBulk'
import { BacklogHistory } from './BacklogHistory'
import { BacklogProperties } from './BacklogProperties'
import { BacklogTable } from './BacklogTable'
import { BacklogToolbar } from './BacklogToolbar'
import { makeBacklogCsv } from './csv'
import { emptyTask, taskFields, taskFieldsSchema, taskRevision } from './model'
import type { BacklogCommand, BacklogTask, TaskFields, TaskRevision } from './model'
import { useBacklog, useBacklogMutation } from './queries'
import { emptyFilters, filterTasks } from './views'
import type { BacklogFilters, BacklogSort, SortColumn } from './views'
import '../../styles/roadmap.css'
import '../../styles/backlog.css'

type Draft = { id: string; expectedVersion: number | null; fields: TaskFields }
type ArchiveRequest = { targets: TaskRevision[] }

export function BacklogPage() {
  const { project, access, projects, unavailableProject } = useWorkspace()
  const [params] = useSearchParams()
  const focus = params.get('focus')
  const wbs = params.get('wbs') ?? ''
  const milestone = params.get('milestone') ?? ''
  if (project)
    return (
      <BacklogWorkspace
        key={[project.id, focus, wbs, milestone].join(':')}
        project={project}
        repository={access.repository}
        focus={focus}
        wbs={wbs}
        milestone={milestone}
      />
    )
  return (
    <div className="module-page">
      <SectionHeading breadcrumbs={['Gestión del proyecto']} title="Backlog" />
      {projects.isPending ? (
        <LoadingState label="Cargando proyectos…" />
      ) : (
        <div className="empty-state">
          {projects.isError ? (
            <>
              <InlineError>{errorMessage(projects.error)}</InlineError>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => void projects.refetch()}
              >
                Reintentar
              </button>
            </>
          ) : (
            <>
              <h2>{unavailableProject ? 'Proyecto no disponible' : 'Aún no hay proyectos'}</h2>
              <p>
                {unavailableProject
                  ? 'Selecciona otro proyecto en la barra lateral.'
                  : 'Crea un proyecto para organizar sus tareas.'}
              </p>
              <Link to="/settings" className="button button-primary">
                Ir a Configuración
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  )
}

const noTasks: BacklogTask[] = []

function BacklogWorkspace({
  project,
  repository,
  focus,
  wbs,
  milestone,
}: {
  project: Project
  repository: WorkspaceRepository
  focus: string | null
  wbs: string
  milestone: string
}) {
  const data = useBacklog(repository, project.id)
  const mutation = useBacklogMutation(repository, project.id)
  const wbsQuery = useQuery({
    queryKey: wbsItemsKey(project.id),
    queryFn: () => repository.listItems(project.id),
  })
  const roadmap = useQuery({
    queryKey: roadmapKey(project.id),
    queryFn: () => repository.readRoadmap(project.id),
  })
  const items = useMemo(
    () =>
      buildTree(wbsQuery.data ?? []).map(({ item, code, archived }) => ({
        id: item.id,
        label: code + ' · ' + item.name,
        archived,
      })),
    [wbsQuery.data],
  )
  const milestones = useMemo(() => {
    const archivedPhases = new Set(
      roadmap.data?.phases.filter(({ archived_at }) => archived_at).map(({ id }) => id),
    )
    return (roadmap.data?.milestones ?? []).map((entry) => ({
      id: entry.id,
      label: entry.name,
      archived: Boolean(
        entry.archived_at || (entry.phase_id && archivedPhases.has(entry.phase_id)),
      ),
    }))
  }, [roadmap.data])
  const [filters, setFilters] = useState<BacklogFilters>(() => ({
    ...emptyFilters,
    visibility: focus || wbs || milestone ? 'all' : 'active',
    wbs,
    milestone,
  }))
  const [sort, setSort] = useState<BacklogSort>(null)
  const [panel, setPanel] = useState(Boolean(focus))
  const [selectedId, setSelectedId] = useState(focus)
  const [selection, setSelection] = useState<Map<string, number>>(() => new Map())
  const [draft, setDraft] = useState<Draft | null>(null)
  const [history, setHistory] = useState<string | 'project' | null>(null)
  const [archive, setArchive] = useState<ArchiveRequest | null>(null)
  const [validation, setValidation] = useState('')
  const [notice, setNotice] = useState('')
  const [reloading, setReloading] = useState(false)
  const busy = mutation.isPending || reloading
  const editable = project.role !== 'viewer'
  const blocker = useLeaveGuard(Boolean(draft), busy)
  const tasks = data.data?.tasks ?? noTasks
  const shown = useMemo(() => filterTasks(tasks, filters, sort), [tasks, filters, sort])
  const task = tasks.find(({ id }) => id === selectedId)
  const fields = draft?.fields ?? (task ? taskFields(task) : null)
  const selected = shown.filter(({ id }) => selection.has(id))
  const active = useMemo(() => filterTasks(tasks, emptyFilters, null), [tasks])
  const activeIndex = task ? active.findIndex(({ id }) => id === task.id) : -1
  const manuallyOrdered = !sort && filters.visibility === 'active' && shown.length === active.length
  const conflict =
    Boolean(draft && draft.expectedVersion !== null && draft.expectedVersion !== task?.version) ||
    (Boolean(draft) && isConflict(mutation.error))
  const linksError = wbsQuery.error ?? roadmap.error

  function updateFilters(next: Partial<BacklogFilters>) {
    setFilters((current) => ({ ...current, ...next }))
    setSelection(new Map())
  }

  function discard() {
    if (draft?.expectedVersion === null && !task) setSelectedId(null)
    setDraft(null)
    setValidation('')
    mutation.reset()
  }

  function open(id: string) {
    if (busy) return false
    if (id !== selectedId) {
      if (draft && !window.confirm('¿Descartar los cambios pendientes de la tarea?')) return false
      discard()
      setSelectedId(id)
      setNotice('')
    }
    setPanel(true)
    return true
  }

  async function run(command: BacklogCommand, message: string) {
    if (busy || !editable) return false
    setNotice('')
    setValidation('')
    try {
      await mutation.mutateAsync(command)
      setNotice(message)
      return true
    } catch {
      // Failed saves retain their UUID, draft and expected version.
      return false
    }
  }

  async function save() {
    if (!draft || conflict || task?.archived_at) return
    const parsed = taskFieldsSchema.safeParse(draft.fields)
    if (!parsed.success) {
      setValidation(parsed.error.issues[0]?.message ?? 'Revisa los campos antes de guardar.')
      return
    }
    if (
      await run(
        { kind: 'save', projectId: project.id, ...draft, fields: parsed.data },
        'Tarea guardada.',
      )
    ) {
      setDraft(null)
      if (draft.expectedVersion === null) updateFilters(emptyFilters)
    }
  }

  async function duplicate(source: BacklogTask) {
    const retry =
      mutation.isError &&
      mutation.variables?.kind === 'duplicate' &&
      mutation.variables.source.id === source.id
        ? mutation.variables.id
        : undefined
    const id = retry ?? crypto.randomUUID()
    if (
      await run(
        { kind: 'duplicate', projectId: project.id, id, source: taskRevision(source) },
        'Tarea duplicada.',
      )
    ) {
      updateFilters(emptyFilters)
      setSelectedId(id)
    }
  }

  async function bulk(targets: TaskRevision[], change: BulkChange) {
    if (draft) return
    if (
      await run(
        { kind: 'bulk', projectId: project.id, targets, change },
        change.field === 'archived'
          ? change.value
            ? 'Tareas archivadas.'
            : 'Tareas restauradas.'
          : 'Selección actualizada.',
      )
    ) {
      setSelection(new Map())
    }
  }

  function changeSelection(change: BulkChange) {
    const targets = selected.map(({ id }) => ({ id, expectedVersion: selection.get(id)! }))
    if (change.field === 'archived' && change.value) setArchive({ targets })
    else void bulk(targets, change)
  }

  async function reloadConflict() {
    if (draft && !window.confirm('¿Descartar el borrador y cargar la versión actual?')) return
    setReloading(true)
    try {
      const result = await data.refetch()
      if (result.isSuccess) {
        discard()
        setSelection(new Map())
      } else setValidation(errorMessage(result.error))
    } finally {
      setReloading(false)
    }
  }

  function sortBy(column: SortColumn) {
    setSort((current) => ({
      column,
      descending: current?.column === column && !current.descending,
    }))
  }

  return (
    <div className="module-page">
      <SectionHeading
        breadcrumbs={[project.name, 'Gestión del proyecto']}
        title="Backlog"
        actions={
          data.data && (
            <>
              {draft && !panel && (
                <span className="save-status tone-warning" role="status">
                  Cambios sin guardar
                </span>
              )}
              {editable && (
                <button
                  type="button"
                  className="button button-primary"
                  disabled={busy}
                  onClick={() => {
                    const id = crypto.randomUUID()
                    if (open(id)) setDraft({ id, expectedVersion: null, fields: emptyTask })
                  }}
                >
                  <ClipboardPlus size={16} aria-hidden /> Nueva tarea
                </button>
              )}
              <IconButton label="Historial del Backlog" onClick={() => setHistory('project')}>
                <History size={17} />
              </IconButton>
              <IconButton
                label="Exportar Backlog CSV"
                onClick={() => {
                  downloadFile(
                    makeBacklogCsv(data.data!),
                    datedFilename(project.name, 'backlog', 'csv'),
                    'text/csv;charset=utf-8',
                  )
                }}
              >
                <Download size={17} />
              </IconButton>
              {!panel && (
                <IconButton label="Expandir propiedades" onClick={() => setPanel(true)}>
                  <PanelRightOpen size={17} />
                </IconButton>
              )}
            </>
          )
        }
      />
      {notice && (
        <div className="backlog-feedback save-status tone-good" role="status">
          {notice}
        </div>
      )}
      {data.isError && (
        <div className="roadmap-query-error">
          <InlineError>{errorMessage(data.error)}</InlineError>
          <button
            type="button"
            className="button button-secondary"
            disabled={data.isFetching}
            onClick={() => void data.refetch()}
          >
            Reintentar
          </button>
        </div>
      )}
      {data.isPending && <LoadingState label="Cargando el Backlog…" />}
      {data.data && (
        <div className={'wbs-split' + (panel ? ' properties-open' : '')}>
          <section className="backlog-pane" aria-label="Backlog del proyecto">
            <BacklogToolbar
              filters={filters}
              update={updateFilters}
              clear={() => updateFilters(emptyFilters)}
              snapshot={data.data}
              items={items}
              milestones={milestones}
              showing={shown.length}
              sorted={Boolean(sort)}
              onManualOrder={() => setSort(null)}
            />
            {linksError && (
              <div className="roadmap-query-error">
                <InlineError>No se pudieron cargar todos los vínculos del proyecto.</InlineError>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    if (wbsQuery.isError) void wbsQuery.refetch()
                    if (roadmap.isError) void roadmap.refetch()
                  }}
                >
                  Reintentar vínculos
                </button>
              </div>
            )}
            {selected.length > 0 && (
              <BacklogBulk
                tasks={selected}
                count={selected.length}
                canEdit={editable}
                disabled={busy || Boolean(draft)}
                onChange={changeSelection}
                onClear={() => setSelection(new Map())}
              />
            )}
            {(mutation.error || conflict) && (
              <div className="roadmap-query-error">
                <InlineError>
                  {mutation.error
                    ? errorMessage(mutation.error)
                    : new WorkspaceError('conflict').message}
                </InlineError>
                {(conflict || isConflict(mutation.error)) && (
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() => void reloadConflict()}
                  >
                    Cargar versión actual
                  </button>
                )}
              </div>
            )}
            <BacklogTable
              tasks={shown}
              sort={sort}
              onSort={sortBy}
              selection={selection}
              focused={panel ? selectedId : null}
              onOpen={(entry) => {
                open(entry.id)
              }}
              onToggle={(entry) =>
                setSelection((current) => {
                  const next = new Map(current)
                  if (next.has(entry.id)) next.delete(entry.id)
                  else next.set(entry.id, entry.version)
                  return next
                })
              }
              onToggleAll={(visible) =>
                setSelection((current) =>
                  visible.every(({ id }) => current.has(id))
                    ? new Map()
                    : new Map(visible.map(({ id, version }) => [id, current.get(id) ?? version])),
                )
              }
              disabled={busy}
            />
          </section>
          {panel && (
            <BacklogProperties
              key={selectedId}
              projectId={project.id}
              task={task}
              fields={fields}
              items={items}
              milestones={milestones}
              members={data.data.members}
              dirty={Boolean(draft)}
              editable={editable}
              busy={busy}
              conflict={conflict}
              error={
                validation ||
                (selectedId === focus && focus && !task && !draft
                  ? 'La tarea no está disponible en este proyecto.'
                  : '')
              }
              previous={manuallyOrdered && activeIndex > 0 ? active[activeIndex - 1] : undefined}
              next={manuallyOrdered && activeIndex >= 0 ? active[activeIndex + 1] : undefined}
              onClose={() => setPanel(false)}
              onChange={(patch) => {
                if (!fields || !selectedId) return
                setDraft({
                  fields: { ...fields, ...patch },
                  id: selectedId,
                  expectedVersion: draft ? draft.expectedVersion : task!.version,
                })
                setValidation('')
                setNotice('')
              }}
              onSave={() => void save()}
              onDiscard={discard}
              onDuplicate={() => {
                if (task) void duplicate(task)
              }}
              onArchive={() => {
                if (!task) return
                const targets = [taskRevision(task)]
                if (task.archived_at) void bulk(targets, { field: 'archived', value: false })
                else setArchive({ targets })
              }}
              onReorder={(peer) => {
                if (task)
                  void run(
                    {
                      kind: 'reorder',
                      projectId: project.id,
                      targets: [taskRevision(task), taskRevision(peer)],
                    },
                    'Orden guardado.',
                  )
              }}
              onHistory={() => {
                if (task) setHistory(task.id)
              }}
            />
          )}
        </div>
      )}
      {archive && (
        <Dialog
          title="Archivar tareas"
          description={
            'Tareas seleccionadas: ' +
            archive.targets.length +
            '. Se conservarán sus datos, vínculos e identificadores.'
          }
          onClose={() => setArchive(null)}
        >
          <div className="dialog-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setArchive(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setArchive(null)
                void bulk(archive.targets, { field: 'archived', value: true })
              }}
            >
              Confirmar archivado
            </button>
          </div>
        </Dialog>
      )}
      {history && (
        <BacklogHistory
          repository={repository}
          projectId={project.id}
          taskId={history === 'project' ? undefined : history}
          onClose={() => setHistory(null)}
        />
      )}
      <LeaveWarning blocker={blocker} saving={busy} />
    </div>
  )
}
