import { portableBacklogSchema } from './model'
import type { BacklogTask, PortableBacklog } from './model'

export function portableBacklog(tasks: BacklogTask[]) {
  // Accounts, audit, and collaboration state are not portable.
  return portableBacklogSchema.safeParse(tasks)
}

export function findBacklogError(
  tasks: PortableBacklog,
  itemIds: ReadonlySet<string>,
  milestoneIds: ReadonlySet<string>,
) {
  if (
    new Set(tasks.map(({ id }) => id)).size !== tasks.length ||
    new Set(tasks.map(({ task_number }) => task_number)).size !== tasks.length ||
    new Set(tasks.map(({ position }) => position)).size !== tasks.length
  )
    return 'El Backlog contiene identificadores o posiciones duplicados.'
  for (const task of tasks) {
    if (task.wbs_item_ids.some((id) => !itemIds.has(id)))
      return 'La tarea «' + task.name + '» tiene un vínculo WBS que no figura en la copia.'
    if (task.milestone_id && !milestoneIds.has(task.milestone_id))
      return 'La tarea «' + task.name + '» tiene un hito que no figura en la copia.'
  }
  return null
}

export function remapBacklog(
  tasks: PortableBacklog,
  items: ReadonlyMap<string, string>,
  milestones: ReadonlyMap<string, string>,
  keep: boolean,
): PortableBacklog {
  return tasks.map((task) => ({
    ...task,
    id: keep ? task.id : crypto.randomUUID(),
    wbs_item_ids: task.wbs_item_ids.map((id) => items.get(id)!).sort(),
    milestone_id: task.milestone_id ? milestones.get(task.milestone_id)! : null,
  }))
}
