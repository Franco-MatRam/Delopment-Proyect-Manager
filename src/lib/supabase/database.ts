type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type Rpc<Args> = { Args: Args; Returns: Json }
type ProjectFields = { in_name: string; in_description: string }
type ProjectId = { in_project_id: string }
type ItemId = ProjectId & { in_item_id: string }
type VersionedItem = ItemId & { in_expected_version: number }

// The client only consumes these RPCs. Wire payloads are parsed by Zod.
export type Database = {
  public: {
    Tables: Record<never, never>
    Views: Record<never, never>
    Functions: {
      list_workspace_projects: Rpc<Record<never, never>>
      list_wbs_items: Rpc<ProjectId>
      create_workspace_project: Rpc<ProjectId & ProjectFields>
      update_workspace_project: Rpc<ProjectId & ProjectFields & { in_expected_updated_at: string }>
      create_wbs_item: Rpc<ItemId & { in_parent_id: string | null; in_name: string }>
      update_wbs_item: Rpc<
        VersionedItem & ProjectFields & { in_deliverable: string; in_acceptance_notes: string }
      >
      set_wbs_archived: Rpc<VersionedItem & { in_archived: boolean }>
      apply_wbs_batch: Rpc<ProjectId & { in_command: Json }>
      delete_wbs_branch: Rpc<ProjectId & { in_root_id: string; in_code: string; in_targets: Json }>
      list_wbs_activity: Rpc<
        ProjectId & {
          in_item_id: string | null
          in_action: string | null
          in_since: string | null
          in_before_at: string | null
          in_before_id: string | null
        }
      >
      list_wbs_references: Rpc<ItemId>
      change_wbs_reference: Rpc<ItemId & { in_reference_id: string; in_command: Json }>
      read_wbs_snapshot: Rpc<ProjectId>
      read_project_backup_v3: Rpc<ProjectId>
      import_wbs_structure: Rpc<ProjectId & { in_request_id: string; in_command: Json }>
      import_project_backup: Rpc<ProjectId & { in_request_id: string; in_command: Json }>
      import_project_backup_v3: Rpc<ProjectId & { in_request_id: string; in_command: Json }>
      read_backlog: Rpc<ProjectId>
      change_backlog: Rpc<ProjectId & { in_command: Json }>
      list_backlog_activity: Rpc<
        ProjectId & {
          in_task_id: string | null
          in_before_at: string | null
          in_before_id: string | null
        }
      >
      read_roadmap: Rpc<ProjectId>
      change_roadmap: Rpc<ProjectId & { in_command: Json }>
      list_roadmap_activity: Rpc<
        ProjectId & {
          in_entity_type: string | null
          in_entity_id: string | null
          in_before_at: string | null
          in_before_id: string | null
        }
      >
    }
  }
}
