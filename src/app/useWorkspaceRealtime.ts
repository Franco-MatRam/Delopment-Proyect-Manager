import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { QueryKey } from '@tanstack/react-query'
import { backlogActivityKey, backlogKey } from '../features/backlog/queries'
import { roadmapActivityKey, roadmapKey } from '../features/roadmap/queries'
import { activityKey, referencesKey, wbsItemsKey } from '../features/wbs/queries'
import type { SubscribeWorkspace, WorkspaceSignal } from '../lib/workspace-realtime'
import { projectsKey } from './workspace-context'
import type { WorkspaceAccess } from './workspace-context'

function useSignalSubscription(
  subscribe: SubscribeWorkspace | undefined,
  scope: 'project' | 'user',
  id: string | undefined,
) {
  const client = useQueryClient()
  const [readyId, setReadyId] = useState<string>()

  useEffect(() => {
    if (!subscribe || !id) return
    let pending = new Set<QueryKey>()
    let scheduled: ReturnType<typeof setTimeout> | undefined
    let subscribed = false
    let active = true
    const wbs = [wbsItemsKey(id), referencesKey(id), activityKey(id)]
    const roadmap = [roadmapKey(id), roadmapActivityKey(id)]
    const backlog = [backlogKey(id), backlogActivityKey(id)]
    const projectKeys = {
      wbs,
      roadmap,
      backlog,
      resync: [...wbs, ...roadmap, ...backlog],
      projects: [projectsKey],
    }

    function receive(signal: WorkspaceSignal) {
      const keys = scope === 'user' ? [projectsKey] : projectKeys[signal]
      for (const key of keys) pending.add(key)
      scheduled ??= setTimeout(() => {
        const batch = pending
        pending = new Set()
        scheduled = undefined
        // An initial fetch may have started before the other PC committed.
        void Promise.all(
          [...batch].map(async (queryKey) => {
            await client.cancelQueries({ queryKey })
            if (active) await client.invalidateQueries({ queryKey })
          }),
        )
      }, 120)
    }

    const unsubscribe = subscribe(
      scope === 'user' ? { userId: id } : { projectId: id },
      receive,
      (ready) => {
        subscribed = ready
        setReadyId(ready ? id : undefined)
      },
    )
    // Keep receiving updates when a network blocks WebSockets or Realtime is not configured.
    const fallback = setInterval(() => {
      if (subscribed || !navigator.onLine || document.visibilityState !== 'visible') return
      const keys = scope === 'user' ? [projectsKey] : projectKeys.resync
      for (const queryKey of keys)
        void client.invalidateQueries({ queryKey }, { cancelRefetch: false })
    }, 5000)
    return () => {
      active = false
      unsubscribe()
      clearTimeout(scheduled)
      clearInterval(fallback)
    }
  }, [client, id, scope, subscribe])

  return id !== undefined && readyId === id
}

export function useWorkspaceRealtime(access: WorkspaceAccess, projectId?: string) {
  const connected = access.mode === 'supabase' ? access : undefined
  const userReady = useSignalSubscription(connected?.subscribeWorkspace, 'user', connected?.userId)
  const projectReady = useSignalSubscription(connected?.subscribeWorkspace, 'project', projectId)
  return userReady && (!projectId || projectReady)
}
