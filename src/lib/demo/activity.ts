import { ACTIVITY_PAGE_SIZE, activityQuerySchema } from '../../features/wbs/activity'
import type { Project } from '../../features/projects/model'
import type {
  ActivityAction,
  ActivityEvent,
  ActivityPage,
  ActivityQuery,
} from '../../features/wbs/activity'
import type { WbsItem } from '../../features/wbs/model'
import { WorkspaceError } from '../errors'
import { demoActorId } from './seed'
import type { DemoWorkspace } from './seed'
import { getProject, withWorkspace } from './storage'

type RecordActivity = Omit<
  ActivityEvent,
  'id' | 'created_at' | 'actor_id' | 'actor_name' | 'operation_id'
> & { operation_id?: string }

export function recordActivity(workspace: DemoWorkspace, event: RecordActivity) {
  workspace.activity.push({
    ...event,
    id: crypto.randomUUID(),
    operation_id: event.operation_id ?? crypto.randomUUID(),
    actor_id: demoActorId,
    actor_name: 'Usuario local',
    created_at: new Date().toISOString(),
  })
}

function itemAction(before: WbsItem | null, after: WbsItem): ActivityAction {
  if (!before) return 'created'
  if (before.archived_at !== after.archived_at) return after.archived_at ? 'archived' : 'restored'
  if (before.parent_id !== after.parent_id) return 'moved'
  if (before.position !== after.position) return 'reordered'
  return before.name !== after.name ? 'renamed' : 'updated'
}

export function recordProject(
  workspace: DemoWorkspace,
  before: Project | null,
  after: Project,
  operationId?: string,
) {
  recordActivity(workspace, {
    project_id: after.id,
    item_id: null,
    entity_type: 'project',
    entity_id: after.id,
    action: before ? 'updated' : 'created',
    previous_data: before,
    new_data: { ...after },
    operation_id: operationId,
  })
}

export function recordItem(
  workspace: DemoWorkspace,
  before: WbsItem | null,
  after: WbsItem,
  group?: { id: string; action?: ActivityAction },
) {
  recordActivity(workspace, {
    project_id: after.project_id,
    item_id: after.id,
    entity_type: 'wbs_item',
    entity_id: after.id,
    action: group?.action ?? itemAction(before, after),
    previous_data: before,
    new_data: { ...after },
    operation_id: group?.id,
  })
}

export function listDemoActivity(query: ActivityQuery): Promise<ActivityPage> {
  return withWorkspace('readonly', (workspace) => {
    const parsed = activityQuerySchema.safeParse(query)
    if (!parsed.success) throw new WorkspaceError('invalid_input')
    const { projectId, itemId, action, since, before } = parsed.data
    getProject(workspace, projectId)
    if (
      itemId &&
      !workspace.items.some((item) => item.id === itemId && item.project_id === projectId)
    )
      throw new WorkspaceError('forbidden')
    const minTime = since ? Date.parse(since) : -Infinity
    const maxTime = before ? Date.parse(before.created_at) : Infinity
    const matching = workspace.activity
      .filter((event) => {
        const time = Date.parse(event.created_at)
        return (
          event.project_id === projectId &&
          (!itemId || event.item_id === itemId) &&
          (!action || event.action === action) &&
          time >= minTime &&
          (time < maxTime || (before && time === maxTime && event.id < before.id))
        )
      })
      .sort(
        (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id),
      )
    const events = matching.slice(0, ACTIVITY_PAGE_SIZE)
    const last = events.at(-1)
    return {
      events,
      next:
        last && matching.length > ACTIVITY_PAGE_SIZE
          ? { id: last.id, created_at: last.created_at }
          : null,
    }
  })
}
