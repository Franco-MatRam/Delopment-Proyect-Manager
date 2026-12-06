import { useMemo, useState } from 'react'
import { Archive, Check, Diamond, History, Layers3, PanelRightOpen } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { SectionHeading } from '../../app/layouts/SectionHeading'
import { useWorkspace } from '../../app/workspace-context'
import { Dialog } from '../../components/ui/Dialog'
import { IconButton } from '../../components/ui/IconButton'
import { InlineError, LoadingState } from '../../components/ui/Notice'
import { LeaveWarning, useLeaveGuard } from '../../hooks/useLeaveGuard'
import { errorMessage, isConflict, WorkspaceError } from '../../lib/errors'
import type { WorkspaceRepository } from '../../lib/repository'
import type { Project } from '../projects/model'
import { monthIndex, todayKey } from './calendar'
import { RoadmapHistory } from './components/RoadmapHistory'
import { RoadmapList } from './components/RoadmapList'
import { RoadmapProperties } from './components/RoadmapProperties'
import { RoadmapTimeline } from './components/RoadmapTimeline'
import type { TimelineNavigation } from './components/RoadmapTimeline'
import { RoadmapToolbar } from './components/RoadmapToolbar'
import type { RoadmapView } from './components/RoadmapToolbar'
import { draftFromRecord } from './draft'
import type { RoadmapDraft } from './draft'
import {
  effectiveArchive,
  emptyMilestone,
  emptyPhase,
  emptyRoadmap,
  findRoadmapRecord,
  isMilestone,
  milestoneFieldsSchema,
  phaseFieldsSchema,
  roadmapEntity,
} from './model'
import type { RoadmapCommand, RoadmapEntity, RoadmapRecord } from './model'
import { useRoadmap } from './queries'
import { initialFilters, roadmapGroups, roadmapNeighbors } from './views'
import '../../styles/roadmap.css'

type Selection = { id: string; entity: RoadmapEntity }
const archivedFilters = { ...initialFilters, archived: true }

export function RoadmapPage() {
  const { access, project, projects, unavailableProject } = useWorkspace()
  const [params] = useSearchParams()
  const focus = params.get('focus')
  if (project)
    return (
      <RoadmapWorkspace
        key={project.id + ':' + (focus ?? '')}
        focus={focus}
        project={project}
        repository={access.repository}
      />
    )
  return (
    <div className="module-page">
      <SectionHeading breadcrumbs={['Proyectos', 'Roadmap']} title="Roadmap" />
      {projects.isPending ? (
        <LoadingState label="Cargando proyectos…" />
      ) : (
        <div className="empty-state">
          {projects.isError ? (
            <>
              <InlineError>{errorMessage(projects.error)}</InlineError>
              <button className="button button-secondary" onClick={() => void projects.refetch()}>
                Reintentar
              </button>
            </>
          ) : (
            <>
              <h2>{unavailableProject ? 'Proyecto no disponible' : 'Aún no hay proyectos'}</h2>
              <p>
                {unavailableProject
                  ? 'Selecciona otro proyecto en la barra lateral.'
                  : 'Crea un proyecto para planificar sus primeros hitos.'}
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

function RoadmapWorkspace({
  focus,
  project,
  repository,
}: {
  focus: string | null
  project: Project
  repository: WorkspaceRepository
}) {
  const { data, mutation } = useRoadmap(repository, project.id)
  const snapshot = data.data ?? emptyRoadmap
  const [view, setView] = useState<RoadmapView>('list')
  const [filterOverride, setFilters] = useState<typeof initialFilters | null>(null)
  const [navigation, setNavigation] = useState<TimelineNavigation>(() => ({
    anchor: monthIndex(todayKey()),
    scale: 'months',
  }))
  const [panelOpen, setPanelOpen] = useState(Boolean(focus))
  const [selection, setSelection] = useState<Selection | null>(
    focus ? { id: focus, entity: 'milestone' } : null,
  )
  const [draft, setDraft] = useState<RoadmapDraft | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<RoadmapRecord | null>(null)
  const [history, setHistory] = useState<'project' | RoadmapRecord | null>(null)
  const [validation, setValidation] = useState('')
  const [saved, setSaved] = useState('')
  const [reloading, setReloading] = useState(false)
  const busy = mutation.isPending || reloading
  const editable = project.role !== 'viewer'
  const dirty = draft !== null
  const blocker = useLeaveGuard(dirty, busy)
  const record = selection ? findRoadmapRecord(snapshot, selection) : undefined
  const form = draft ?? (record ? draftFromRecord(record) : null)
  const phase =
    record && isMilestone(record)
      ? snapshot.phases.find(({ id }) => id === record.phase_id)
      : undefined
  const archived = record ? effectiveArchive(record, phase) : false
  const phaseArchived = Boolean(phase?.archived_at)
  const filters = filterOverride ?? (focus && archived ? archivedFilters : initialFilters)
  const conflict =
    isConflict(mutation.error) ||
    Boolean(draft?.expectedVersion && draft.expectedVersion !== record?.version)
  const groups = useMemo(() => roadmapGroups(snapshot, filters), [snapshot, filters])
  const neighbors = record && !archived ? roadmapNeighbors(snapshot, record) : null
  const error =
    validation ||
    (mutation.error ? errorMessage(mutation.error) : '') ||
    (conflict ? new WorkspaceError('conflict').message : '')

  function discard() {
    setDraft(null)
    setValidation('')
    mutation.reset()
    if (draft?.expectedVersion === null && !record) setSelection(null)
  }

  function switchSelection(next: Selection) {
    if (busy) return false
    if (selection?.id !== next.id) {
      if (dirty && !window.confirm('¿Descartar los cambios pendientes del Roadmap?')) return false
      discard()
      setSelection(next)
      setSaved('')
    }
    setPanelOpen(true)
    return true
  }

  function create(entity: RoadmapEntity) {
    const id = crypto.randomUUID()
    const target = { id, expectedVersion: null }
    if (!switchSelection({ id, entity })) return
    const phaseId = record && !archived ? (isMilestone(record) ? record.phase_id : record.id) : null
    setDraft(
      entity === 'phase'
        ? { ...target, entity, fields: emptyPhase }
        : { ...target, entity, fields: { ...emptyMilestone, phase_id: phaseId } },
    )
  }

  async function run(command: RoadmapCommand) {
    if (!editable || busy || conflict) return false
    setSaved('')
    setValidation('')
    try {
      await mutation.mutateAsync(command)
      setDraft(null)
      setSaved(
        command.kind === 'archive'
          ? command.archived
            ? 'Elemento archivado'
            : 'Elemento restaurado'
          : 'Cambios guardados',
      )
      return true
    } catch {
      // Preserve the draft and version so failures can be retried without a duplicate.
      return false
    }
  }

  async function save(next: RoadmapDraft) {
    if (!dirty || archived) return
    const parsed =
      next.entity === 'phase'
        ? phaseFieldsSchema.safeParse(next.fields)
        : milestoneFieldsSchema.safeParse(next.fields)
    if (!parsed.success) {
      setValidation(parsed.error.issues[0]?.message ?? 'Revisa los campos antes de guardar.')
      return
    }
    const command = { ...next, projectId: project.id, kind: 'save' as const }
    if ((await run(command)) && next.expectedVersion === null) setFilters(initialFilters)
  }

  async function archive(entry: RoadmapRecord, value: boolean) {
    setArchiveTarget(null)
    if (
      await run({
        kind: 'archive',
        projectId: project.id,
        id: entry.id,
        entity: roadmapEntity(entry),
        expectedVersion: entry.version,
        archived: value,
      })
    )
      setFilters({ ...filters, archived: value })
  }

  async function reload() {
    if (dirty && !window.confirm('¿Descartar los cambios pendientes y cargar la versión actual?'))
      return
    setReloading(true)
    try {
      const result = await data.refetch()
      if (result.isSuccess) discard()
      else setValidation(errorMessage(result.error))
    } finally {
      setReloading(false)
    }
  }

  const select = (entry: RoadmapRecord) =>
    switchSelection({ entity: roadmapEntity(entry), id: entry.id })
  const hasRecords = Boolean(snapshot.phases.length || snapshot.milestones.length)
  const filterMessage = hasRecords
    ? 'No hay fases ni hitos que coincidan.'
    : 'Todavía no hay fases ni hitos.'

  return (
    <div className="module-page roadmap-page">
      <SectionHeading
        breadcrumbs={[project.name, 'Planificación']}
        title="Roadmap"
        actions={
          <>
            {saved && (
              <span className="section-save save-status tone-good" role="status">
                <Check size={15} aria-hidden />
                {saved}
              </span>
            )}
            {dirty && !panelOpen && (
              <span className="save-status tone-warning" role="status">
                Cambios sin guardar
              </span>
            )}
            {data.data && (
              <>
                {editable && (
                  <>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busy}
                      onClick={() => create('phase')}
                    >
                      <Layers3 size={16} aria-hidden /> Nueva fase
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={busy}
                      onClick={() => create('milestone')}
                    >
                      <Diamond size={15} aria-hidden /> Nuevo hito
                    </button>
                  </>
                )}
                <IconButton
                  label="Historial del Roadmap"
                  disabled={busy}
                  onClick={() => setHistory('project')}
                >
                  <History size={17} />
                </IconButton>
                {!panelOpen && (
                  <IconButton
                    label="Expandir propiedades"
                    disabled={busy}
                    onClick={() => setPanelOpen(true)}
                  >
                    <PanelRightOpen size={17} />
                  </IconButton>
                )}
              </>
            )}
          </>
        }
      />
      {data.isError && (
        <div className="roadmap-query-error">
          <InlineError>{errorMessage(data.error)}</InlineError>
          <button
            className="button button-secondary"
            type="button"
            disabled={data.isFetching}
            onClick={() => void data.refetch()}
          >
            Reintentar
          </button>
        </div>
      )}
      {data.isPending && <LoadingState label="Cargando el Roadmap…" />}
      {data.data && (
        <div className={'wbs-split' + (panelOpen ? ' properties-open' : '')}>
          <section className="roadmap-pane" aria-label="Planificación del proyecto">
            <RoadmapToolbar
              view={view}
              onView={setView}
              filters={filters}
              onFilters={setFilters}
              phases={snapshot.phases}
            />
            <div className="roadmap-scroll">
              {view === 'list' ? (
                groups.length > 0 ? (
                  <RoadmapList
                    groups={groups}
                    selectedId={selection?.id}
                    onSelect={select}
                    disabled={busy}
                  />
                ) : (
                  <div className="empty-state">
                    <h2>{filterMessage}</h2>
                  </div>
                )
              ) : (
                <RoadmapTimeline
                  groups={groups}
                  selectedId={selection?.id}
                  onSelect={select}
                  disabled={busy}
                  archived={filters.archived}
                  navigation={navigation}
                  onNavigation={setNavigation}
                />
              )}
            </div>
          </section>
          {panelOpen && (
            <RoadmapProperties
              key={selection?.id}
              form={form}
              record={record}
              phases={snapshot.phases}
              editable={editable}
              projectId={project.id}
              repository={repository}
              archived={archived}
              phaseArchived={phaseArchived}
              busy={busy}
              dirty={dirty}
              conflict={conflict}
              error={error}
              previous={neighbors?.previous}
              next={neighbors?.next}
              onClose={() => setPanelOpen(false)}
              onChange={(next) => {
                setDraft(next)
                setValidation('')
                setSaved('')
              }}
              onSubmit={(next) => void save(next)}
              onDiscard={discard}
              onReload={() => void reload()}
              onArchive={() => {
                if (record?.archived_at) void archive(record, false)
                else if (record) setArchiveTarget(record)
              }}
              onReorder={(peer) => {
                if (record)
                  void run({
                    kind: 'reorder',
                    projectId: project.id,
                    entity: roadmapEntity(record),
                    id: record.id,
                    expectedVersion: record.version,
                    peerId: peer.id,
                    peerVersion: peer.version,
                  })
              }}
              onHistory={() => {
                if (record) setHistory(record)
              }}
            />
          )}
        </div>
      )}
      {archiveTarget && (
        <Dialog
          title={isMilestone(archiveTarget) ? 'Archivar hito' : 'Archivar fase'}
          description={
            isMilestone(archiveTarget)
              ? 'El hito «' + archiveTarget.name + '» conservará sus referencias y vínculos.'
              : 'La fase «' +
                archiveTarget.name +
                '» y sus hitos aparecerán en Archivados sin perder sus vínculos.'
          }
          onClose={() => setArchiveTarget(null)}
        >
          <div className="dialog-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setArchiveTarget(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void archive(archiveTarget, true)}
            >
              <Archive size={15} aria-hidden /> Archivar
            </button>
          </div>
        </Dialog>
      )}
      {history && (
        <RoadmapHistory
          repository={repository}
          projectId={project.id}
          target={
            history === 'project' ? undefined : { entity: roadmapEntity(history), id: history.id }
          }
          name={history === 'project' ? undefined : history.name}
          onClose={() => setHistory(null)}
        />
      )}
      <LeaveWarning blocker={blocker} saving={busy} />
    </div>
  )
}
