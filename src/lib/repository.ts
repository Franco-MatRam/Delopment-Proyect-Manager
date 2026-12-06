import type { BacklogActivityPage, BacklogActivityQuery } from '../features/backlog/activity'
import type { BacklogCommand, BacklogSnapshot, BacklogTask } from '../features/backlog/model'
import type { Project, ProjectFields } from '../features/projects/model'
import type { RoadmapActivityPage, RoadmapActivityQuery } from '../features/roadmap/activity'
import type { RoadmapCommand, RoadmapSnapshot } from '../features/roadmap/model'
import type { ActivityPage, ActivityQuery } from '../features/wbs/activity'
import type { DeleteBranch, WbsBatch } from '../features/wbs/batch'
import type {
  ImportRequest,
  ProjectBackupSnapshot,
  ProjectSnapshot,
} from '../features/wbs/interchange'
import type { ItemFields, WbsItem } from '../features/wbs/model'
import type { ReferenceCommand, WbsReference } from '../features/wbs/references'

export type CreateItem = { id: string; projectId: string; parentId: string | null; name: string }
export type ItemVersion = { projectId: string; itemId: string; expectedVersion: number }
export type UpdateItem = ItemVersion & { fields: ItemFields }
export type ArchiveItem = ItemVersion & { archived: boolean }

export interface WorkspaceRepository {
  listProjects(): Promise<Project[]>
  createProject(id: string, fields: ProjectFields): Promise<Project>
  updateProject(id: string, updatedAt: string, fields: ProjectFields): Promise<Project>
  listItems(projectId: string): Promise<WbsItem[]>
  createItem(input: CreateItem): Promise<WbsItem>
  updateItem(input: UpdateItem): Promise<WbsItem>
  setArchived(input: ArchiveItem): Promise<WbsItem>
  applyWbsBatch(input: WbsBatch): Promise<WbsItem[]>
  deleteBranch(input: DeleteBranch): Promise<void>
  listActivity(query: ActivityQuery): Promise<ActivityPage>
  listReferences(projectId: string, itemId: string): Promise<WbsReference[]>
  changeReference(command: ReferenceCommand): Promise<void>
  readSnapshot(projectId: string): Promise<ProjectSnapshot>
  readProjectBackup(projectId: string): Promise<ProjectBackupSnapshot>
  importStructure(request: ImportRequest): Promise<Project>
  readBacklog(projectId: string): Promise<BacklogSnapshot>
  changeBacklog(command: BacklogCommand): Promise<BacklogTask[]>
  listBacklogActivity(query: BacklogActivityQuery): Promise<BacklogActivityPage>
  readRoadmap(projectId: string): Promise<RoadmapSnapshot>
  changeRoadmap(command: RoadmapCommand): Promise<RoadmapSnapshot>
  listRoadmapActivity(query: RoadmapActivityQuery): Promise<RoadmapActivityPage>
}
