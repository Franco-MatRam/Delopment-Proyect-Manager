import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Database, Download, FolderPlus, LogOut, RotateCcw, ShieldCheck } from 'lucide-react'
import { SectionHeading } from '../../app/layouts/SectionHeading'
import { projectsKey, useWorkspace } from '../../app/workspace-context'
import { Dialog } from '../../components/ui/Dialog'
import { InlineError, LoadingState } from '../../components/ui/Notice'
import { LeaveWarning, useLeaveGuard } from '../../hooks/useLeaveGuard'
import { exportDemoWorkspace } from '../../lib/demo/repository'
import { downloadFile } from '../../lib/download'
import { errorMessage, isConflict, WorkspaceError } from '../../lib/errors'
import { projectFieldsSchema, projectRoleLabels } from '../projects/model'
import type { Project, ProjectFields } from '../projects/model'
import { ImportDialog } from '../wbs/components/ImportDialog'
import { useStructureImport } from '../wbs/queries'
import { ProjectBackupCard } from './ProjectBackupCard'

const emptyFields: ProjectFields = { name: '', description: '' }

type ProjectCommand =
  | { kind: 'create'; id: string; fields: ProjectFields }
  | { kind: 'update'; project: Project; fields: ProjectFields }

export function SettingsPage() {
  const { project } = useWorkspace()
  const activeKey = project?.id ?? 'none'
  // Keep the restore dialog mounted if the first project is restored into an empty workspace.
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null)
  return (
    <ProjectSettings
      key={recoveryKey ?? activeKey}
      restoring={recoveryKey !== null}
      onRestore={(open) => setRecoveryKey(open ? activeKey : null)}
    />
  )
}

function ProjectSettings({
  restoring,
  onRestore,
}: {
  restoring: boolean
  onRestore: (open: boolean) => void
}) {
  const { access, project, projects, selectProject, unavailableProject } = useWorkspace()
  const client = useQueryClient()
  const [createId, setCreateId] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ original: Project; fields: ProjectFields } | null>(null)
  const [validation, setValidation] = useState('')
  const [task, setTask] = useState<'download' | 'signout' | null>(null)
  const [taskError, setTaskError] = useState('')
  const [reloadError, setReloadError] = useState('')
  const importer = useStructureImport(access.repository)
  const mutation = useMutation({
    mutationFn: (command: ProjectCommand) =>
      command.kind === 'create'
        ? access.repository.createProject(command.id, command.fields)
        : access.repository.updateProject(
            command.project.id,
            command.project.updated_at,
            command.fields,
          ),
    onMutate: () => client.cancelQueries({ queryKey: projectsKey }),
    onSuccess: (saved) => {
      client.setQueryData<Project[]>(projectsKey, (current = []) =>
        current.some((entry) => entry.id === saved.id)
          ? current.map((entry) => (entry.id === saved.id ? saved : entry))
          : [...current, saved],
      )
      void client.invalidateQueries({ queryKey: projectsKey })
    },
    onError: (error) => {
      if (isConflict(error)) void client.invalidateQueries({ queryKey: projectsKey })
    },
  })

  const busy = mutation.isPending
  const blocker = useLeaveGuard(
    Boolean(draft),
    importer.isPending || (busy && mutation.variables?.kind === 'update'),
  )
  const fields = draft?.fields ?? project ?? emptyFields
  const canWrite = project !== null && project.role !== 'viewer'
  const conflict =
    isConflict(mutation.error) ||
    Boolean(draft && project && draft.original.updated_at !== project.updated_at)
  const updateError =
    reloadError ||
    validation ||
    (mutation.variables?.kind === 'update' && mutation.error ? errorMessage(mutation.error) : '') ||
    (conflict && !createId ? new WorkspaceError('project_conflict').message : '')

  function change(field: keyof ProjectFields, value: string) {
    if (!project) return
    setValidation('')
    setDraft((current) => {
      const original = current?.original ?? project
      const fields = {
        name: current?.fields.name ?? original.name,
        description: current?.fields.description ?? original.description,
        [field]: value,
      }
      return fields.name === original.name && fields.description === original.description
        ? null
        : { fields, original }
    })
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy || !canWrite || conflict) return
    const result = projectFieldsSchema.safeParse(draft.fields)
    if (!result.success) {
      setValidation(result.error.issues[0]?.message ?? 'Revisa los datos del proyecto.')
      return
    }
    try {
      await mutation.mutateAsync({ kind: 'update', project: draft.original, fields: result.data })
      setDraft(null)
      setReloadError('')
    } catch {
      // Preserve the project draft after a failed write.
    }
  }

  async function create(fields: ProjectFields) {
    if (!createId) return
    try {
      const saved = await mutation.mutateAsync({ kind: 'create', id: createId, fields })
      setCreateId(null)
      selectProject(saved.id)
    } catch {
      // Retain the form and its UUID for a retry.
    }
  }

  function discard() {
    setDraft(null)
    setValidation('')
    setReloadError('')
    mutation.reset()
  }

  async function reload() {
    if (draft && !window.confirm('¿Descartar los cambios pendientes del proyecto?')) return
    const result = await projects.refetch()
    if (result.isSuccess) discard()
    else setReloadError(errorMessage(result.error))
  }

  async function download() {
    setTask('download')
    setTaskError('')
    try {
      const data = await exportDemoWorkspace()
      downloadFile(
        JSON.stringify(data, null, 2),
        'project-manager-demostracion.json',
        'application/json',
      )
    } catch (error) {
      setTaskError(errorMessage(error))
    } finally {
      setTask(null)
    }
  }

  async function signOut() {
    if (access.mode !== 'supabase' || busy) return
    if (draft && !window.confirm('¿Cerrar sesión y descartar los cambios del proyecto?')) return
    setTask('signout')
    setTaskError('')
    try {
      await access.signOut()
    } catch {
      setTaskError('No pudimos cerrar la sesión. Vuelve a intentarlo.')
    } finally {
      setTask(null)
    }
  }

  return (
    <div className="module-page">
      <SectionHeading
        breadcrumbs={[project?.name ?? 'Proyectos', 'Configuración']}
        title="Configuración"
      />
      <div className="settings-scroll">
        <div className="settings-content">
          <section className="settings-card" aria-labelledby="project-heading">
            <header className="settings-card-header">
              <div>
                <h2 id="project-heading">Proyectos</h2>
                {project && <p>{projectRoleLabels[project.role]}</p>}
              </div>
              <button
                className="button button-primary"
                disabled={busy || Boolean(draft) || projects.isPending}
                onClick={() => {
                  mutation.reset()
                  setCreateId(crypto.randomUUID())
                }}
              >
                <FolderPlus size={16} aria-hidden /> Nuevo proyecto
              </button>
            </header>
            {projects.isError && (
              <div className="form-stack">
                <InlineError>{errorMessage(projects.error)}</InlineError>
                <button
                  className="button button-secondary self-start"
                  onClick={() => void projects.refetch()}
                >
                  <RotateCcw size={15} aria-hidden /> Reintentar
                </button>
              </div>
            )}
            {projects.isPending && <LoadingState label="Cargando proyectos…" />}
            {project ? (
              <form className="form-stack" onSubmit={update}>
                <ProjectInputs fields={fields} setField={change} readOnly={busy || !canWrite} />
                {updateError && <InlineError>{updateError}</InlineError>}
                {canWrite && (
                  <div className="settings-actions">
                    {conflict ? (
                      <button
                        className="button button-secondary"
                        type="button"
                        onClick={() => void reload()}
                        disabled={projects.isFetching}
                      >
                        <RotateCcw size={15} aria-hidden /> Cargar datos actuales
                      </button>
                    ) : (
                      <>
                        {draft && (
                          <button
                            className="button button-quiet"
                            type="button"
                            onClick={discard}
                            disabled={busy}
                          >
                            Descartar
                          </button>
                        )}
                        <button className="button button-primary" disabled={!draft || busy}>
                          {busy ? 'Guardando…' : 'Guardar proyecto'}
                        </button>
                      </>
                    )}
                    {mutation.isSuccess && mutation.variables?.kind === 'update' && !draft && (
                      <span className="save-status tone-good" role="status">
                        Cambios guardados
                      </span>
                    )}
                  </div>
                )}
              </form>
            ) : (
              projects.isSuccess && (
                <p className="muted">
                  {unavailableProject
                    ? 'El proyecto solicitado no está disponible.'
                    : 'Todavía no tienes proyectos.'}
                </p>
              )
            )}
          </section>

          <ProjectBackupCard
            project={project}
            repository={access.repository}
            disabled={busy || Boolean(draft)}
            onRestore={() => onRestore(true)}
          />

          <section className="settings-card" aria-labelledby="storage-heading">
            <header className="settings-card-header">
              <div className="settings-card-title">
                {access.mode === 'demo' ? (
                  <Database size={19} aria-hidden />
                ) : (
                  <ShieldCheck size={19} aria-hidden />
                )}
                <h2 id="storage-heading">
                  {access.mode === 'demo' ? 'Demostración local' : 'Sesión de Supabase'}
                </h2>
              </div>
            </header>
            {access.mode === 'demo' ? (
              <>
                <p className="muted">
                  Los datos de este espacio se guardan en este navegador y no se sincronizan con
                  otros dispositivos.
                </p>
                <p className="muted">
                  La copia de demostración v1 reúne todos los proyectos de este navegador.
                </p>
                <button
                  className="button button-secondary self-start"
                  disabled={Boolean(task)}
                  onClick={() => void download()}
                >
                  <Download size={16} aria-hidden /> {task ? 'Preparando…' : 'Descargar copia JSON'}
                </button>
              </>
            ) : (
              <>
                {access.email && <p className="muted break-all">{access.email}</p>}
                <button
                  className="button button-secondary self-start"
                  disabled={Boolean(task) || busy}
                  onClick={() => void signOut()}
                >
                  <LogOut size={16} aria-hidden /> {task ? 'Cerrando sesión…' : 'Cerrar sesión'}
                </button>
              </>
            )}
            {taskError && <InlineError>{taskError}</InlineError>}
          </section>
        </div>
      </div>

      {createId && (
        <NewProjectDialog
          busy={busy}
          error={mutation.error ? errorMessage(mutation.error) : null}
          onClose={() => {
            setCreateId(null)
            mutation.reset()
          }}
          onCreate={(fields) => void create(fields)}
        />
      )}
      {restoring && (
        <ImportDialog
          project={null}
          backupOnly
          saving={importer.isPending}
          runImport={importer.mutateAsync}
          onClose={() => onRestore(false)}
          onDone={(saved) => {
            onRestore(false)
            selectProject(saved.id)
          }}
        />
      )}
      <LeaveWarning blocker={blocker} saving={busy || importer.isPending} />
    </div>
  )
}

function ProjectInputs({
  fields,
  setField,
  readOnly,
  modal,
}: {
  fields: ProjectFields
  setField: (field: keyof ProjectFields, value: string) => void
  readOnly: boolean
  modal?: boolean
}) {
  return (
    <>
      <label className="field">
        <span>Nombre del proyecto</span>
        <input
          autoFocus={modal}
          value={fields.name}
          readOnly={readOnly}
          maxLength={100}
          onChange={(event) => setField('name', event.currentTarget.value)}
        />
      </label>
      <label className="field">
        <span>Descripción del proyecto</span>
        <textarea
          rows={3}
          value={fields.description}
          readOnly={readOnly}
          maxLength={4000}
          onChange={(event) => setField('description', event.currentTarget.value)}
        />
      </label>
    </>
  )
}

function NewProjectDialog({
  busy,
  error,
  onClose,
  onCreate,
}: {
  busy: boolean
  error: string | null
  onClose: () => void
  onCreate: (fields: ProjectFields) => void
}) {
  const [fields, setFields] = useState(emptyFields)
  const [validation, setValidation] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const result = projectFieldsSchema.safeParse(fields)
    if (result.success) onCreate(result.data)
    else setValidation(result.error.issues[0]?.message ?? 'Revisa los datos del proyecto.')
  }

  return (
    <Dialog title="Nuevo proyecto" busy={busy} onClose={onClose}>
      <form className="form-stack" onSubmit={submit}>
        <ProjectInputs
          fields={fields}
          setField={(field, value) => {
            setFields((current) => ({ ...current, [field]: value }))
            setValidation('')
          }}
          readOnly={busy}
          modal
        />
        {(validation || error) && <InlineError>{validation || error}</InlineError>}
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
            {busy ? 'Creando…' : 'Crear proyecto'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
