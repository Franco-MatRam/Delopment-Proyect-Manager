import { projectFieldsSchema } from '../../features/projects/model'
import type { Project, ProjectFields } from '../../features/projects/model'
import {
  archiveProblem,
  branchRows,
  checkRevisions,
  copyBranches,
  deleteBranchSchema,
  moveChanges,
  selectionRoots,
  wbsBatchSchema,
} from '../../features/wbs/batch'
import { makeProjectBackup, MAX_FILE_BYTES } from '../../features/wbs/interchange'
import { itemFieldsSchema, itemNameSchema } from '../../features/wbs/model'
import type { WbsItem } from '../../features/wbs/model'
import { assertActiveParent, buildTree, nextPosition } from '../../features/wbs/tree'
import { WorkspaceError } from '../errors'
import type { ItemVersion, WorkspaceRepository } from '../repository'
import { demoBacklog, projectBacklog, unlinkDemoBacklog } from './backlog'
import { recordActivity, recordItem, recordProject } from './activity'
import { demoConsolidation, demoWbsSnapshot, recordReference } from './consolidation'
import { demoRoadmap, projectRoadmap } from './roadmap'
import { demoActorId } from './seed'
import type { DemoWorkspace } from './seed'
import {
  getProject,
  nextTimestamp,
  projectItems,
  projectReservedPositions,
  withWorkspace,
} from './storage'

function readProjectFields(fields: ProjectFields) {
  const parsed = projectFieldsSchema.safeParse(fields)
  if (!parsed.success) throw new WorkspaceError('invalid_input')
  return parsed.data
}

function getVersionedItem(workspace: DemoWorkspace, input: ItemVersion) {
  getProject(workspace, input.projectId, true)
  const tree = buildTree(projectItems(workspace, input.projectId))
  const item = tree.find((row) => row.item.id === input.itemId)?.item
  if (!item) throw new WorkspaceError('forbidden')
  if (item.version !== input.expectedVersion) throw new WorkspaceError('conflict')
  assertActiveParent(tree, item.parent_id)
  return item
}

export const demoRepository: WorkspaceRepository = {
  ...demoConsolidation,
  ...demoRoadmap,
  ...demoBacklog,
  listProjects: () =>
    withWorkspace('readonly', ({ projects }) => projects.filter((project) => !project.archived_at)),

  createProject: (id, fields) =>
    withWorkspace('readwrite', (workspace) => {
      const existing = workspace.projects.find((project) => project.id === id)
      if (existing) return getProject(workspace, id)
      const now = new Date().toISOString()
      const project: Project = {
        ...readProjectFields(fields),
        id,
        created_by: demoActorId,
        created_at: now,
        updated_at: now,
        archived_at: null,
        role: 'owner',
      }
      workspace.projects.push(project)
      recordProject(workspace, null, project)
      return project
    }),

  updateProject: (id, updatedAt, fields) =>
    withWorkspace('readwrite', (workspace) => {
      const project = getProject(workspace, id, true)
      if (project.updated_at !== updatedAt) throw new WorkspaceError('project_conflict')
      const changes = readProjectFields(fields)
      if (project.name === changes.name && project.description === changes.description)
        return project
      const before = { ...project }
      Object.assign(project, changes, { updated_at: nextTimestamp(updatedAt) })
      recordProject(workspace, before, project)
      return project
    }),

  listItems: (projectId) =>
    withWorkspace('readonly', (workspace) => projectItems(workspace, projectId)),

  createItem: ({ id, projectId, parentId, name }) =>
    withWorkspace('readwrite', (workspace) => {
      getProject(workspace, projectId, true)
      const items = projectItems(workspace, projectId)
      const existing = workspace.items.find((item) => item.id === id)
      if (existing) {
        if (existing.project_id !== projectId) throw new WorkspaceError('forbidden')
        return existing
      }
      assertActiveParent(buildTree(items), parentId, true)
      const parsed = itemNameSchema.safeParse(name)
      if (!parsed.success) throw new WorkspaceError('invalid_input')

      const now = new Date().toISOString()
      const item: WbsItem = {
        id,
        project_id: projectId,
        parent_id: parentId,
        name: parsed.data,
        description: '',
        deliverable: '',
        acceptance_notes: '',
        position: nextPosition(
          [...items, ...projectReservedPositions(workspace, projectId)],
          parentId,
        ),
        color: null,
        created_by: demoActorId,
        created_at: now,
        updated_at: now,
        archived_at: null,
        version: 1,
      }
      workspace.items.push(item)
      recordItem(workspace, null, item)
      return item
    }),

  updateItem: (input) =>
    withWorkspace('readwrite', (workspace) => {
      const item = getVersionedItem(workspace, input)
      if (item.archived_at) throw new WorkspaceError('item_archived')
      const parsed = itemFieldsSchema.safeParse(input.fields)
      if (!parsed.success) throw new WorkspaceError('invalid_input')
      if (Object.entries(parsed.data).every(([key, value]) => item[key as keyof WbsItem] === value))
        return item
      const before = { ...item }
      Object.assign(item, parsed.data, {
        updated_at: nextTimestamp(item.updated_at),
        version: item.version + 1,
      })
      recordItem(workspace, before, item)
      return item
    }),

  setArchived: (input) =>
    withWorkspace('readwrite', (workspace) => {
      const item = getVersionedItem(workspace, input)
      if (input.archived === Boolean(item.archived_at)) return item
      const before = { ...item }
      const now = nextTimestamp(item.updated_at)
      item.archived_at = input.archived ? now : null
      item.updated_at = now
      item.version += 1
      recordItem(workspace, before, item)
      return item
    }),

  applyWbsBatch: (input) =>
    withWorkspace('readwrite', (workspace) => {
      const parsed = wbsBatchSchema.safeParse(input)
      if (!parsed.success) throw new WorkspaceError('invalid_input')
      const batch = parsed.data
      getProject(workspace, batch.projectId, true)
      const tree = buildTree(projectItems(workspace, batch.projectId))
      const reserved = projectReservedPositions(workspace, batch.projectId)

      if (batch.kind === 'duplicate') {
        const ids = new Set(batch.copies.map(({ newId }) => newId))
        const existing = workspace.items.filter(({ id }) => ids.has(id))
        if (existing.length) {
          if (
            existing.length === ids.size &&
            existing.every(
              (item) => item.project_id === batch.projectId && item.created_by === demoActorId,
            )
          )
            return existing
          throw new WorkspaceError('invalid_input')
        }
      }

      checkRevisions(tree, batch.targets)
      const roots = selectionRoots(tree, new Set(batch.targets.map(({ itemId }) => itemId)))
      const group = { id: crypto.randomUUID() }
      if (batch.kind === 'duplicate') {
        const now = new Date().toISOString()
        const copies = copyBranches(tree, roots, batch.copies, demoActorId, now, reserved)
        workspace.items.push(...copies)
        for (const item of copies)
          recordItem(workspace, null, item, { ...group, action: 'duplicated' })
        const mapping = new Map(batch.copies.map(({ itemId, newId }) => [itemId, newId]))
        const linked = workspace.references.filter(({ wbs_item_id }) => mapping.has(wbs_item_id))
        for (const original of linked) {
          const reference = {
            ...original,
            id: crypto.randomUUID(),
            wbs_item_id: mapping.get(original.wbs_item_id)!,
            created_by: demoActorId,
            created_at: now,
            updated_at: now,
          }
          workspace.references.push(reference)
          recordReference(workspace, batch.projectId, reference, null, 'create', group.id)
        }
        return copies
      }
      if (batch.kind === 'move') {
        return moveChanges(tree, roots, batch.destination, reserved).map(
          ({ item, parent_id, position }) => {
            const before = { ...item }
            Object.assign(item, {
              parent_id,
              position,
              updated_at: nextTimestamp(item.updated_at),
              version: item.version + 1,
            })
            recordItem(workspace, before, item, group)
            return item
          },
        )
      }

      const restore = batch.kind === 'restore'
      const problem = archiveProblem(roots, restore)
      if (problem) throw new WorkspaceError(problem)
      return roots.map(({ item }) => {
        const before = { ...item }
        const now = nextTimestamp(item.updated_at)
        Object.assign(item, {
          archived_at: restore ? null : now,
          updated_at: now,
          version: item.version + 1,
        })
        recordItem(workspace, before, item, group)
        return item
      })
    }),

  deleteBranch: (input) =>
    withWorkspace('readwrite', (workspace) => {
      const parsed = deleteBranchSchema.safeParse(input)
      if (!parsed.success) throw new WorkspaceError('invalid_input')
      const { projectId, rootId, code, targets } = parsed.data
      getProject(workspace, projectId, true)
      const tree = buildTree(projectItems(workspace, projectId))
      const root = tree.find(({ item }) => item.id === rootId)
      if (!root || root.code !== code) throw new WorkspaceError('delete_conflict')
      if (!root.archived) throw new WorkspaceError('delete_active')
      const branch = branchRows(tree, new Set([rootId]))
      const revisions = new Map(
        targets.map(({ itemId, expectedVersion }) => [itemId, expectedVersion]),
      )
      if (
        branch.length !== revisions.size ||
        branch.some(({ row }) => revisions.get(row.item.id) !== row.item.version)
      )
        throw new WorkspaceError('delete_conflict')
      const ids = new Set(revisions.keys())
      // Check raw relations too, so malformed or cross-project records cannot be orphaned.
      if (
        workspace.items.some(
          (item) => item.parent_id && ids.has(item.parent_id) && !ids.has(item.id),
        ) ||
        workspace.roadmap.milestones.some(({ wbs_item_ids }) =>
          wbs_item_ids.some((id) => ids.has(id)),
        )
      )
        throw new WorkspaceError('delete_dependency')
      const groupId = crypto.randomUUID()
      unlinkDemoBacklog(workspace, projectId, ids, groupId)
      workspace.references = workspace.references.filter((reference) => {
        if (!ids.has(reference.wbs_item_id)) return true
        recordReference(workspace, projectId, reference, reference, 'delete', groupId)
        return false
      })
      workspace.items = workspace.items.filter(({ id }) => !ids.has(id))
      workspace.reservedPositions = workspace.reservedPositions.filter(
        ({ parent_id }) => !parent_id || !ids.has(parent_id),
      )
      workspace.reservedPositions.push({
        project_id: projectId,
        parent_id: root.item.parent_id,
        position: root.item.position,
      })
      for (const { row } of branch) {
        recordActivity(workspace, {
          project_id: projectId,
          item_id: row.item.id,
          entity_id: row.item.id,
          entity_type: 'wbs_item',
          action: 'deleted',
          previous_data: {
            name: row.item.name,
            position: row.item.position,
            parent_id: row.item.parent_id,
          },
          new_data: null,
          operation_id: groupId,
        })
      }
    }),
}

export function exportDemoWorkspace() {
  return withWorkspace('readonly', (workspace) => {
    if (workspace.projects.length > 1000) throw new WorkspaceError('import_limit')
    const projects = workspace.projects.map((project) => ({
      archived: Boolean(project.archived_at),
      backup: makeProjectBackup({
        ...demoWbsSnapshot(workspace, project),
        roadmap: projectRoadmap(workspace, project.id),
        backlog: projectBacklog(workspace, project.id),
      }),
    }))
    const json = JSON.stringify({ formatVersion: 2, projects }, null, 2) + '\n'
    if (new TextEncoder().encode(json).length > MAX_FILE_BYTES)
      throw new WorkspaceError('import_limit')
    return json
  })
}
