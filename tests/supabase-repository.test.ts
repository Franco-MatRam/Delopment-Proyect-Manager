import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import type { Database } from '../src/lib/supabase/database'
import { createSupabaseRepository } from '../src/lib/supabase/repository'

function repositoryWith(fetch: typeof globalThis.fetch) {
  return createSupabaseRepository(
    createClient<Database>('https://example.supabase.invalid', 'sb_publishable_example', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch },
    }),
  )
}

it('reports an ambiguous transport failure and does not retry a write', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('Failed to fetch'))
  await expect(
    repositoryWith(fetch).createProject(crypto.randomUUID(), { name: 'Proyecto', description: '' }),
  ).rejects.toMatchObject({ code: 'connection' })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([
  [503, 'PGRST002', '', 'connection'],
  [404, 'PGRST202', '', 'database_setup'],
  [401, 'PGRST301', '', 'session_expired'],
  [403, '42501', 'forbidden', 'forbidden'],
  [409, 'PT409', 'project_conflict', 'project_conflict'],
])('distinguishes HTTP %d and %s from an empty workspace', async (status, code, message, error) => {
  const fetch: typeof globalThis.fetch = async () => Response.json({ code, message }, { status })
  await expect(repositoryWith(fetch).listProjects()).rejects.toMatchObject({ code: error })
})

it('accepts an empty project list but rejects an incompatible response', async () => {
  await expect(repositoryWith(async () => Response.json([])).listProjects()).resolves.toEqual([])
  await expect(
    repositoryWith(async () => Response.json({ projects: [] })).listProjects(),
  ).rejects.toMatchObject({ code: 'database' })
})

it('never sends a V2 recovery to the legacy WBS RPC when the migration is missing', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ code: 'PGRST202', message: 'Not found' }, { status: 404 }))
  await expect(
    repositoryWith(fetch).importStructure({
      requestId: crypto.randomUUID(),
      projectId: crypto.randomUUID(),
      destination: { kind: 'new', project: { name: 'Copia completa', description: '' } },
      items: [],
      references: [],
      roadmap: { phases: [], milestones: [] },
    }),
  ).rejects.toMatchObject({ code: 'database_setup' })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(String(fetch.mock.calls[0]?.[0])).toContain('/rpc/import_project_backup')
})
