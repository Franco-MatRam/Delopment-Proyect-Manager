import { backlogActivityQuerySchema } from '../../features/backlog/activity'
import type { BacklogEvent } from '../../features/backlog/activity'
import { backlogCommandSchema, taskFields, taskSchema } from '../../features/backlog/model'
import type {
  BacklogTask,
  PortableBacklog,
  TaskFields,
  TaskRevision,
} from '../../features/backlog/model'
import { WorkspaceError } from '../errors'
import type { WorkspaceRepository } from '../repository'
import { demoActorId } from './seed'
import type { DemoWorkspace } from './seed'
import { getProject, nextTimestamp, withWorkspace } from './storage'

const demoMembers = [{ id: demoActorId, label: 'Usuario de demostración' }]

export function projectBacklog(workspace: DemoWorkspace, projectId: string) {
  return workspace.backlog
    .filter((task) => task.project_id === projectId)
    .map((task) => taskSchema.parse(task))
    .sort((a, b) => a.position - b.position)
}

function audit(
  workspace: DemoWorkspace,
  task: BacklogTask,
  previous: BacklogTask | null,
  action: BacklogEvent['action'],
  operationId: string,
) {
  workspace.backlogActivity.push({
    id: crypto.randomUUID(),
    project_id: task.project_id,
    task_id: task.id,
    actor_id: demoActorId,
    actor_name: 'Usuario de demostración',
    action,
    operation_id: operationId,
    previous_data: previous,
    new_data: task,
    created_at: new Date().toISOString(),
  })
}

function replace(
  workspace: DemoWorkspace,
  previous: BacklogTask,
  changes: Partial<BacklogTask>,
  action: BacklogEvent['action'],
  operationId: string,
) {
  const task = {
    ...previous,
    ...changes,
    updated_at: nextTimestamp(previous.updated_at),
    version: previous.version + 1,
  }
  workspace.backlog[workspace.backlog.findIndex(({ id }) => id === task.id)] = task
  audit(workspace, task, previous, action, operationId)
  return task
}

export function unlinkDemoBacklog(
  workspace: DemoWorkspace,
  projectId: string,
  ids: ReadonlySet<string>,
  operationId: string,
) {
  for (const task of projectBacklog(workspace, projectId)) {
    const remaining = task.wbs_item_ids.filter((id) => !ids.has(id))
    if (remaining.length !== task.wbs_item_ids.length)
      replace(workspace, task, { wbs_item_ids: remaining }, 'wbs_unlinked', operationId)
  }
}

export function importDemoBacklog(
  workspace: DemoWorkspace,
  projectId: string,
  tasks: PortableBacklog,
  operationId: string,
) {
  const ids = new Set(tasks.map(({ id }) => id))
  if (workspace.backlog.some(({ id }) => ids.has(id))) throw new WorkspaceError('import_collision')
  for (const entry of tasks) {
    const task: BacklogTask = {
      ...entry,
      project_id: projectId,
      created_by: demoActorId,
      assignee_id: null,
      archived_by: null,
      version: 1,
    }
    workspace.backlog.push(task)
    audit(workspace, task, null, 'imported', operationId)
  }
  workspace.backlogNumbers[projectId] = Math.max(0, ...tasks.map(({ task_number }) => task_number))
}

function assertLinks(workspace: DemoWorkspace, projectId: string, fields: TaskFields) {
  if (fields.assignee_id && fields.assignee_id !== demoActorId)
    throw new WorkspaceError('backlog_assignee')
  const itemIds = new Set(
    workspace.items.filter((item) => item.project_id === projectId).map(({ id }) => id),
  )
  if (
    fields.wbs_item_ids.some((id) => !itemIds.has(id)) ||
    (fields.milestone_id &&
      !workspace.roadmap.milestones.some(
        ({ id, project_id }) => id === fields.milestone_id && project_id === projectId,
      ))
  )
    throw new WorkspaceError('backlog_link')
}

function active(task: BacklogTask) {
  if (task.archived_at) throw new WorkspaceError('item_archived')
  return task
}

export const demoBacklog: Pick<
  WorkspaceRepository,
  'readBacklog' | 'changeBacklog' | 'listBacklogActivity'
> = {
  readBacklog: (projectId) =>
    withWorkspace('readonly', (workspace) => {
      getProject(workspace, projectId)
      return { tasks: projectBacklog(workspace, projectId), members: demoMembers }
    }),
  changeBacklog: (input) =>
    withWorkspace('readwrite', (workspace) => {
      const parsed = backlogCommandSchema.safeParse(input)
      if (!parsed.success) throw new WorkspaceError('invalid_input')
      const command = parsed.data
      const { projectId } = command
      getProject(workspace, projectId, true)
      const tasks = projectBacklog(workspace, projectId)
      const operationId = crypto.randomUUID()
      const byId = new Map(tasks.map((task) => [task.id, task]))
      function versioned({ id, expectedVersion }: TaskRevision) {
        const task = byId.get(id)
        if (!task || task.version !== expectedVersion) throw new WorkspaceError('conflict')
        return task
      }

      if (
        command.kind === 'duplicate' ||
        (command.kind === 'save' && command.expectedVersion === null)
      ) {
        const existing = workspace.backlog.find(({ id }) => id === command.id)
        if (existing) {
          if (existing.project_id !== projectId || existing.created_by !== demoActorId)
            throw new WorkspaceError('invalid_input')
          return [existing]
        }
        let fields: TaskFields
        if (command.kind === 'duplicate') {
          const source = versioned(command.source)
          // Do not cut a supplementary code point in half.
          const prefix = source.name.slice(0, 112).replace(/[\uD800-\uDBFF]$/, '')
          fields = { ...taskFields(source), name: prefix + ' (copia)' }
        } else {
          fields = command.fields
        }
        assertLinks(workspace, projectId, fields)
        const now = new Date().toISOString()
        const task: BacklogTask = {
          ...fields,
          id: command.id,
          project_id: projectId,
          created_by: demoActorId,
          task_number: (workspace.backlogNumbers[projectId] ?? 0) + 1,
          position: (tasks.at(-1)?.position ?? -1) + 1,
          version: 1,
          created_at: now,
          updated_at: now,
          archived_at: null,
          archived_by: null,
        }
        if (!taskSchema.safeParse(task).success) throw new WorkspaceError('invalid_input')
        workspace.backlogNumbers[projectId] = task.task_number
        workspace.backlog.push(task)
        audit(
          workspace,
          task,
          null,
          command.kind === 'duplicate' ? 'duplicated' : 'created',
          operationId,
        )
        return [task]
      }

      if (command.kind === 'save') {
        const task = active(
          versioned({ id: command.id, expectedVersion: command.expectedVersion! }),
        )
        assertLinks(workspace, projectId, command.fields)
        if (JSON.stringify(taskFields(task)) === JSON.stringify(command.fields)) return []
        return [replace(workspace, task, command.fields, 'updated', operationId)]
      }

      const selected = command.targets.map(versioned)
      if (command.kind === 'reorder') {
        const [first, second] = selected.map(active) as [BacklogTask, BacklogTask]
        if (
          tasks.some(
            ({ archived_at, position }) =>
              !archived_at &&
              position > Math.min(first.position, second.position) &&
              position < Math.max(first.position, second.position),
          )
        )
          throw new WorkspaceError('conflict')
        return [
          replace(workspace, first, { position: second.position }, 'reordered', operationId),
          replace(workspace, second, { position: first.position }, 'reordered', operationId),
        ]
      }

      const { change } = command
      if (change.field === 'archived') {
        const now = new Date().toISOString()
        return selected
          .filter((task) => Boolean(task.archived_at) !== change.value)
          .map((task) =>
            replace(
              workspace,
              task,
              {
                archived_at: change.value ? now : null,
                archived_by: change.value ? demoActorId : null,
              },
              change.value ? 'archived' : 'restored',
              operationId,
            ),
          )
      }
      const { field, value } = change
      return selected
        .map(active)
        .filter((task) => task[field] !== value)
        .map((task) => {
          const fields = field === 'status' ? { status: value } : { priority: value }
          return replace(workspace, task, fields, 'updated', operationId)
        })
    }),
  listBacklogActivity: (input) =>
    withWorkspace('readonly', (workspace) => {
      const parsed = backlogActivityQuerySchema.safeParse(input)
      if (!parsed.success) throw new WorkspaceError('invalid_input')
      const { projectId, taskId, before } = parsed.data
      getProject(workspace, projectId)
      const events = workspace.backlogActivity
        .filter((event) => event.project_id === projectId && (!taskId || event.task_id === taskId))
        .filter(
          ({ created_at, id }) =>
            !before ||
            created_at < before.created_at ||
            (created_at === before.created_at && id < before.id),
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
        .slice(0, 51)
      const last = events[49]
      return {
        events: events.slice(0, 50),
        next: last && events.length > 50 ? { created_at: last.created_at, id: last.id } : null,
      }
    }),
}
