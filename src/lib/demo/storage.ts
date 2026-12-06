import { WorkspaceError } from '../errors'
import { createDemoSeed } from './seed'
import type { DemoWorkspace } from './seed'

const storeName = 'workspace'
const workspaceKey = 'production-demo'
let database: Promise<IDBDatabase> | undefined

function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    // The database name is a persistent key. Only a fresh database receives the new seed.
    const request = indexedDB.open('farmgame-production-manager-demo', 1)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(storeName)
      store.add(createDemoSeed(), workspaceKey)
    }
    request.onerror = () => reject(new WorkspaceError('storage'))
    request.onsuccess = () => {
      const connection = request.result
      connection.onversionchange = () => {
        connection.close()
        database = undefined
      }
      connection.onclose = () => {
        database = undefined
      }
      resolve(connection)
    }
  }).catch(() => {
    database = undefined
    throw new WorkspaceError('storage')
  })
  return database
}

export async function withWorkspace<T>(
  mode: IDBTransactionMode,
  operation: (workspace: DemoWorkspace) => T,
): Promise<T> {
  const connection = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction(storeName, mode)
    const store = transaction.objectStore(storeName)
    const request = store.get(workspaceKey)
    let result: T
    let failure: WorkspaceError | undefined

    request.onsuccess = () => {
      try {
        const record = request.result as Partial<DemoWorkspace> | undefined
        if (
          record?.formatVersion !== 1 ||
          !Array.isArray(record.projects) ||
          !Array.isArray(record.items)
        )
          throw new WorkspaceError('storage')
        // Additive record fields: old workspaces keep their UUIDs, versions and storage key.
        const workspace: DemoWorkspace = {
          ...record,
          formatVersion: 1,
          projects: record.projects,
          items: record.items,
          references: record.references ?? [],
          activity: record.activity ?? [],
          reservedPositions: record.reservedPositions ?? [],
          imports: record.imports ?? [],
          roadmap: record.roadmap ?? { phases: [], milestones: [] },
          roadmapActivity: record.roadmapActivity ?? [],
          backlog: record.backlog ?? [],
          backlogActivity: record.backlogActivity ?? [],
          backlogNumbers: record.backlogNumbers ?? {},
        }
        result = operation(workspace)
        if (mode === 'readwrite') store.put(workspace, workspaceKey)
      } catch (error) {
        failure = error instanceof WorkspaceError ? error : new WorkspaceError('storage')
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(failure ?? new WorkspaceError('storage'))
  })
}

export function getProject(workspace: DemoWorkspace, id: string, editable = false) {
  const project = workspace.projects.find((entry) => entry.id === id && !entry.archived_at)
  if (!project || (editable && project.role === 'viewer')) throw new WorkspaceError('forbidden')
  return project
}

export function projectItems(workspace: DemoWorkspace, projectId: string) {
  getProject(workspace, projectId)
  return workspace.items.filter((item) => item.project_id === projectId)
}

export function projectReservedPositions(workspace: DemoWorkspace, projectId: string) {
  return workspace.reservedPositions.filter((slot) => slot.project_id === projectId)
}

export function nextTimestamp(previous: string) {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString()
}
