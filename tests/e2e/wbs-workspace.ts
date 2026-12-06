import type { Page } from '@playwright/test'
import { createDemoSeed } from '../../src/lib/demo/seed'
import type { DemoWorkspace } from '../../src/lib/demo/seed'

type WorkspaceSeed = Pick<DemoWorkspace, 'formatVersion' | 'projects' | 'items'> &
  Partial<DemoWorkspace>

export async function seedWorkspace(page: Page, workspace: WorkspaceSeed) {
  await page.addInitScript((savedWorkspace) => {
    const request = indexedDB.open('farmgame-production-manager-demo', 1)
    request.onupgradeneeded = () =>
      request.result.createObjectStore('workspace').add(savedWorkspace, 'production-demo')
    request.onsuccess = () => request.result.close()
  }, workspace)
}

export async function readWorkspace(page: Page): Promise<DemoWorkspace> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('farmgame-production-manager-demo', 1)
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const database = request.result
          const transaction = database.transaction('workspace', 'readonly')
          const read = transaction.objectStore('workspace').get('production-demo')
          read.onsuccess = () => resolve(read.result)
          read.onerror = () => reject(read.error)
          transaction.oncomplete = () => database.close()
        }
      }),
  )
}

export function wbsOnlySeed() {
  const seed = createDemoSeed()
  return { ...seed, roadmap: { phases: [], milestones: [] }, backlog: [], backlogNumbers: {} }
}
