import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import {
  backlogActivityPageSchema,
  backlogActivityQuerySchema,
} from '../../features/backlog/activity'
import {
  backlogCommandSchema,
  backlogSnapshotSchema,
  taskSchema,
} from '../../features/backlog/model'
import { projectFieldsSchema, projectSchema } from '../../features/projects/model'
import {
  roadmapActivityPageSchema,
  roadmapActivityQuerySchema,
} from '../../features/roadmap/activity'
import { roadmapCommandSchema, roadmapSnapshotSchema } from '../../features/roadmap/model'
import { activityPageSchema, activityQuerySchema } from '../../features/wbs/activity'
import { deleteBranchSchema, wbsBatchSchema } from '../../features/wbs/batch'
import {
  projectBackupSnapshotSchema,
  projectSnapshotSchema,
  validateImportRequest,
} from '../../features/wbs/interchange'
import { itemFieldsSchema, itemNameSchema, itemSchema } from '../../features/wbs/model'
import { referenceCommandSchema, referenceSchema } from '../../features/wbs/references'
import { fromDatabaseError, WorkspaceError } from '../errors'
import type { WorkspaceRepository } from '../repository'
import type { Database } from './database'

type RpcResponse = {
  data: unknown
  error: { code: string; message: string } | null
  status: number
}

async function parseResponse<T>(response: PromiseLike<RpcResponse>, schema: z.ZodType<T>) {
  const { data, error, status } = await response
  if (error) throw fromDatabaseError(error, status)
  const parsed = schema.safeParse(data)
  if (!parsed.success) throw new WorkspaceError('database')
  return parsed.data
}

function parseInput<T>(value: unknown, schema: z.ZodType<T>) {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new WorkspaceError('invalid_input')
  return parsed.data
}

export function createSupabaseRepository(client: SupabaseClient<Database>): WorkspaceRepository {
  return {
    listProjects: () =>
      parseResponse(client.rpc('list_workspace_projects'), z.array(projectSchema)),

    createProject: async (id, fields) => {
      const { name, description } = parseInput(fields, projectFieldsSchema)
      return parseResponse(
        client.rpc('create_workspace_project', {
          in_project_id: id,
          in_name: name,
          in_description: description,
        }),
        projectSchema,
      )
    },

    updateProject: async (id, updatedAt, fields) => {
      const { name, description } = parseInput(fields, projectFieldsSchema)
      return parseResponse(
        client.rpc('update_workspace_project', {
          in_project_id: id,
          in_expected_updated_at: updatedAt,
          in_name: name,
          in_description: description,
        }),
        projectSchema,
      )
    },

    listItems: (projectId) =>
      parseResponse(
        client.rpc('list_wbs_items', { in_project_id: projectId }),
        z.array(itemSchema),
      ),

    createItem: async ({ id, projectId, parentId, name }) =>
      parseResponse(
        client.rpc('create_wbs_item', {
          in_project_id: projectId,
          in_item_id: id,
          in_parent_id: parentId,
          in_name: parseInput(name, itemNameSchema),
        }),
        itemSchema,
      ),

    updateItem: async ({ projectId, itemId, expectedVersion, fields }) => {
      const parsed = parseInput(fields, itemFieldsSchema)
      return parseResponse(
        client.rpc('update_wbs_item', {
          in_project_id: projectId,
          in_item_id: itemId,
          in_expected_version: expectedVersion,
          in_name: parsed.name,
          in_description: parsed.description,
          in_deliverable: parsed.deliverable,
          in_acceptance_notes: parsed.acceptance_notes,
        }),
        itemSchema,
      )
    },

    setArchived: ({ projectId, itemId, expectedVersion, archived }) =>
      parseResponse(
        client.rpc('set_wbs_archived', {
          in_project_id: projectId,
          in_item_id: itemId,
          in_expected_version: expectedVersion,
          in_archived: archived,
        }),
        itemSchema,
      ),

    applyWbsBatch: async (input) => {
      const { projectId, ...command } = parseInput(input, wbsBatchSchema)
      return parseResponse(
        client.rpc('apply_wbs_batch', { in_project_id: projectId, in_command: command }),
        z.array(itemSchema),
      )
    },

    deleteBranch: async (input) => {
      const { projectId, rootId, code, targets } = parseInput(input, deleteBranchSchema)
      await parseResponse(
        client.rpc('delete_wbs_branch', {
          in_project_id: projectId,
          in_root_id: rootId,
          in_code: code,
          in_targets: targets,
        }),
        z.null(),
      )
    },

    listActivity: async (input) => {
      const query = parseInput(input, activityQuerySchema)
      return parseResponse(
        client.rpc('list_wbs_activity', {
          in_project_id: query.projectId,
          in_item_id: query.itemId ?? null,
          in_action: query.action ?? null,
          in_since: query.since ?? null,
          in_before_at: query.before?.created_at ?? null,
          in_before_id: query.before?.id ?? null,
        }),
        activityPageSchema,
      )
    },

    listReferences: (projectId, itemId) =>
      parseResponse(
        client.rpc('list_wbs_references', { in_project_id: projectId, in_item_id: itemId }),
        z.array(referenceSchema),
      ),

    changeReference: async (input) => {
      const { projectId, itemId, id, ...command } = parseInput(input, referenceCommandSchema)
      await parseResponse(
        client.rpc('change_wbs_reference', {
          in_project_id: projectId,
          in_item_id: itemId,
          in_reference_id: id,
          in_command: command,
        }),
        z.null(),
      )
    },

    readSnapshot: (projectId) =>
      parseResponse(
        client.rpc('read_wbs_snapshot', { in_project_id: projectId }),
        projectSnapshotSchema,
      ),

    readProjectBackup: (projectId) =>
      parseResponse(
        client.rpc('read_project_backup_v3', { in_project_id: projectId }),
        projectBackupSnapshotSchema.required({ backlog: true }),
      ),

    readBacklog: (projectId) =>
      parseResponse(
        client.rpc('read_backlog', { in_project_id: parseInput(projectId, z.uuid()) }),
        backlogSnapshotSchema,
      ),

    changeBacklog: async (input) => {
      const { projectId, ...command } = parseInput(input, backlogCommandSchema)
      return parseResponse(
        client.rpc('change_backlog', { in_project_id: projectId, in_command: command }),
        z.array(taskSchema),
      )
    },

    listBacklogActivity: async (input) => {
      const { projectId, taskId, before } = parseInput(input, backlogActivityQuerySchema)
      return parseResponse(
        client.rpc('list_backlog_activity', {
          in_project_id: projectId,
          in_task_id: taskId ?? null,
          in_before_at: before?.created_at ?? null,
          in_before_id: before?.id ?? null,
        }),
        backlogActivityPageSchema,
      )
    },

    readRoadmap: (projectId) =>
      parseResponse(
        client.rpc('read_roadmap', { in_project_id: projectId }),
        roadmapSnapshotSchema,
      ),

    changeRoadmap: async (input) => {
      const { projectId, ...command } = parseInput(input, roadmapCommandSchema)
      return parseResponse(
        client.rpc('change_roadmap', { in_project_id: projectId, in_command: command }),
        roadmapSnapshotSchema,
      )
    },

    listRoadmapActivity: async (input) => {
      const { projectId, target, before } = parseInput(input, roadmapActivityQuerySchema)
      return parseResponse(
        client.rpc('list_roadmap_activity', {
          in_project_id: projectId,
          in_entity_type: target?.entity ?? null,
          in_entity_id: target?.id ?? null,
          in_before_at: before?.created_at ?? null,
          in_before_id: before?.id ?? null,
        }),
        roadmapActivityPageSchema,
      )
    },

    importStructure: async (input) => {
      const { requestId, projectId, ...command } = validateImportRequest(input)
      const rpc = command.backlog
        ? 'import_project_backup_v3'
        : command.roadmap
          ? 'import_project_backup'
          : 'import_wbs_structure'
      return parseResponse(
        client.rpc(rpc, {
          in_project_id: projectId,
          in_request_id: requestId,
          in_command: command,
        }),
        projectSchema,
      )
    },
  }
}
