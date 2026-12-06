import type { Project, ProjectRecord } from '../../features/projects/model'
import { placeImportedItems, validateImportRequest } from '../../features/wbs/interchange'
import { referenceCommandSchema } from '../../features/wbs/references'
import type { ReferenceFields, WbsReference } from '../../features/wbs/references'
import { assertActiveParent, buildTree } from '../../features/wbs/tree'
import { WorkspaceError } from '../errors'
import type { WorkspaceRepository } from '../repository'
import { listDemoActivity, recordActivity, recordItem, recordProject } from './activity'
import { importDemoBacklog, projectBacklog } from './backlog'
import { importDemoRoadmap, projectRoadmap } from './roadmap'
import { demoActorId } from './seed'
import type { DemoWorkspace } from './seed'
import {
  getProject,
  nextTimestamp,
  projectItems,
  projectReservedPositions,
  withWorkspace,
} from './storage'

function getItem(workspace: DemoWorkspace, projectId: string, itemId: string) {
  const item = workspace.items.find((row) => row.id === itemId && row.project_id === projectId)
  if (!item) throw new WorkspaceError('forbidden')
  return item
}

function matchesFields(reference: WbsReference, { title, type, url }: ReferenceFields) {
  return reference.title === title && reference.type === type && reference.url === url
}

export function recordReference(
  workspace: DemoWorkspace,
  projectId: string,
  reference: WbsReference,
  previous: WbsReference | null,
  kind: 'create' | 'update' | 'delete',
  operationId?: string,
) {
  recordActivity(workspace, {
    project_id: projectId,
    item_id: reference.wbs_item_id,
    entity_type: 'wbs_reference',
    entity_id: reference.id,
    action: (
      {
        create: 'reference_created',
        update: 'reference_updated',
        delete: 'reference_deleted',
      } as const
    )[kind],
    previous_data: previous,
    new_data: kind === 'delete' ? null : { ...reference },
    operation_id: operationId,
  })
}

export function demoWbsSnapshot(workspace: DemoWorkspace, project: ProjectRecord) {
  const items = workspace.items.filter(({ project_id }) => project_id === project.id)
  const ids = new Set(items.map(({ id }) => id))
  return {
    project,
    items,
    references: workspace.references.filter(({ wbs_item_id }) => ids.has(wbs_item_id)),
  }
}

export const demoConsolidation: Pick<
  WorkspaceRepository,
  | 'listReferences'
  | 'changeReference'
  | 'listActivity'
  | 'readSnapshot'
  | 'readProjectBackup'
  | 'importStructure'
> = {
  listActivity: listDemoActivity,

  listReferences: (projectId, itemId) =>
    withWorkspace('readonly', (workspace) => {
      getProject(workspace, projectId)
      getItem(workspace, projectId, itemId)
      return workspace.references
        .filter(({ wbs_item_id }) => wbs_item_id === itemId)
        .sort(
          (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
        )
    }),

  changeReference: (input) =>
    withWorkspace('readwrite', (workspace) => {
      const parsed = referenceCommandSchema.safeParse(input)
      if (!parsed.success) throw new WorkspaceError('invalid_input')
      const command = parsed.data
      const { projectId, itemId, id, kind } = command
      getProject(workspace, projectId, true)
      const item = getItem(workspace, projectId, itemId)
      assertActiveParent(buildTree(projectItems(workspace, projectId)), item.parent_id)
      if (item.archived_at) throw new WorkspaceError('item_archived')

      const index = workspace.references.findIndex((reference) => reference.id === id)
      const existing = workspace.references[index]
      if (kind === 'create') {
        if (existing) {
          if (existing.wbs_item_id !== itemId || existing.created_by !== demoActorId)
            throw new WorkspaceError('invalid_input')
          if (!matchesFields(existing, command.fields))
            throw new WorkspaceError('reference_conflict')
          return
        }
        const now = new Date().toISOString()
        const reference: WbsReference = {
          ...command.fields,
          id,
          wbs_item_id: itemId,
          created_by: demoActorId,
          created_at: now,
          updated_at: now,
        }
        workspace.references.push(reference)
        recordReference(workspace, projectId, reference, null, kind)
      } else {
        if (
          !existing ||
          existing.wbs_item_id !== itemId ||
          existing.updated_at !== command.expectedUpdatedAt
        )
          throw new WorkspaceError('reference_conflict')
        if (kind === 'delete') {
          workspace.references.splice(index, 1)
          recordReference(workspace, projectId, existing, existing, kind)
        } else {
          if (matchesFields(existing, command.fields)) return
          const saved = {
            ...existing,
            ...command.fields,
            updated_at: nextTimestamp(existing.updated_at),
          }
          workspace.references[index] = saved
          recordReference(workspace, projectId, saved, existing, kind)
        }
      }
    }),

  readSnapshot: (projectId) =>
    withWorkspace('readonly', (workspace) =>
      demoWbsSnapshot(workspace, getProject(workspace, projectId)),
    ),

  readProjectBackup: (projectId) =>
    withWorkspace('readonly', (workspace) => {
      return {
        ...demoWbsSnapshot(workspace, getProject(workspace, projectId)),
        roadmap: projectRoadmap(workspace, projectId),
        backlog: projectBacklog(workspace, projectId),
      }
    }),

  importStructure: async (input) => {
    const request = validateImportRequest(input)
    const buffer = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(request)),
    )
    const fingerprint = Array.from(new Uint8Array(buffer), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    return withWorkspace('readwrite', (workspace) => {
      const { destination, projectId, requestId } = request
      const receipt = workspace.imports.find(({ id }) => id === requestId)
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) throw new WorkspaceError('invalid_input')
        return getProject(workspace, projectId, true)
      }
      const now = new Date().toISOString()
      let project: Project
      if (destination.kind === 'new') {
        if (workspace.projects.some(({ id }) => id === projectId))
          throw new WorkspaceError('import_collision')
        project = {
          ...destination.project,
          id: projectId,
          role: 'owner',
          created_by: demoActorId,
          created_at: now,
          updated_at: now,
          archived_at: null,
        }
        workspace.projects.push(project)
        recordProject(workspace, null, project, requestId)
      } else {
        project = getProject(workspace, projectId, true)
      }
      const itemIds = new Set(request.items.map(({ id }) => id))
      const referenceIds = new Set(request.references.map(({ id }) => id))
      if (
        workspace.items.some(({ id }) => itemIds.has(id)) ||
        workspace.references.some(({ id }) => referenceIds.has(id))
      )
        throw new WorkspaceError('import_collision')

      const items = placeImportedItems(
        request,
        projectItems(workspace, projectId),
        demoActorId,
        projectReservedPositions(workspace, projectId),
      )
      const references = request.references.map((reference) => ({
        ...reference,
        created_by: demoActorId,
      }))
      workspace.items.push(...items)
      workspace.references.push(...references)
      if (request.roadmap) importDemoRoadmap(workspace, projectId, request.roadmap)
      if (request.backlog) importDemoBacklog(workspace, projectId, request.backlog, requestId)
      for (const item of items)
        recordItem(workspace, null, item, { id: requestId, action: 'imported' })
      for (const reference of references)
        recordReference(workspace, projectId, reference, null, 'create', requestId)
      recordActivity(workspace, {
        project_id: projectId,
        item_id: null,
        entity_type: 'project',
        entity_id: projectId,
        action: 'imported',
        previous_data: null,
        new_data: {
          name: project.name,
          item_count: items.length,
          reference_count: references.length,
          parent_id: destination.kind === 'branch' ? destination.parentId : null,
        },
        operation_id: requestId,
      })
      workspace.imports.push({ id: requestId, fingerprint })
      return project
    })
  },
}
