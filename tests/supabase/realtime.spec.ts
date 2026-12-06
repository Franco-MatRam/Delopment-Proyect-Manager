import { expect, test } from '@playwright/test'
import { emptyMilestone } from '../../src/features/roadmap/model'
import type { RoadmapCommand } from '../../src/features/roadmap/model'
import { createSupabaseRepository } from '../../src/lib/supabase/repository'
import { outsider, owner, supabaseTarget } from './environment'
import { api, signIn, signInToApi } from './helpers'

test.skip(
  process.env.PM_TEST_REALTIME !== '1',
  'Requires the Realtime migration on the test instance.',
)

test('receives committed project, WBS and Roadmap changes without reload, preserving drafts', async ({
  page,
}) => {
  const writer = api()
  await signInToApi(writer, owner)
  const repository = createSupabaseRepository(writer)
  const project = await repository.createProject(crypto.randomUUID(), {
    name: 'Proyecto QA Realtime',
    description: '',
  })
  await page.goto('/wbs?project=' + project.id)
  await signIn(page)
  await expect(page.getByText('En tiempo real', { exact: true })).toBeVisible()
  const item = await repository.createItem({
    projectId: project.id,
    id: crypto.randomUUID(),
    parentId: null,
    name: 'Alcance sincronizado',
  })
  await expect(page.getByRole('treeitem', { name: /Alcance sincronizado/ })).toBeVisible({
    timeout: 4000,
  })
  await repository.updateProject(project.id, project.updated_at, {
    name: 'Proyecto actualizado',
    description: '',
  })
  await expect(page.getByLabel('Proyecto activo').locator('option:checked')).toHaveText(
    'Proyecto actualizado',
    { timeout: 4000 },
  )

  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Roadmap', exact: true })).toBeVisible()
  const command = {
    projectId: project.id,
    id: crypto.randomUUID(),
    kind: 'save',
    entity: 'milestone',
    expectedVersion: null,
    fields: { ...emptyMilestone, name: 'Hito sincronizado', wbs_item_ids: [item.id] },
  } satisfies RoadmapCommand
  const saved = await repository.changeRoadmap(command)
  await page
    .getByRole('button', { name: 'Hito sincronizado', exact: true })
    .click({ timeout: 4000 })
  const panel = page.getByRole('complementary', { name: 'Propiedades del Roadmap' })
  const draft = panel.getByRole('textbox', { name: 'Nombre', exact: true })
  await draft.fill('Borrador en lectura')
  await repository.changeRoadmap({
    ...command,
    expectedVersion: saved.milestones[0]!.version,
    fields: { ...command.fields, name: 'Hito editado desde otra sesión' },
  })
  await expect(
    page.getByRole('button', { name: 'Hito editado desde otra sesión', exact: true }),
  ).toBeVisible({ timeout: 4000 })
  await expect(draft).toHaveValue('Borrador en lectura')
  await expect(panel.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled()
})

test('rejects a nonmember and another user from private notification channels', async ({
  page,
}) => {
  const writer = api()
  const session = await signInToApi(writer, owner)
  const projectId = crypto.randomUUID()
  await createSupabaseRepository(writer).createProject(projectId, {
    name: 'Proyecto QA permisos Realtime',
    description: '',
  })
  const other = api()
  const otherSession = await signInToApi(other, outsider)
  await page.goto('/roadmap')
  const topics = [
    'pm:project:' + projectId,
    'pm:user:' + session.user.id,
    'pm:user:' + otherSession.user.id,
  ]
  const joined = await page.evaluate(
    async ({ url, key, token, topics }) => {
      const endpoint = new URL('/realtime/v1/websocket', url)
      endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
      endpoint.searchParams.set('apikey', key)
      endpoint.searchParams.set('vsn', '1.0.0')
      return Promise.all(
        topics.map(
          (topic) =>
            new Promise<string>((resolve, reject) => {
              const socket = new WebSocket(endpoint)
              const timer = setTimeout(() => {
                socket.close()
                reject(new Error('No hubo respuesta al unirse al canal.'))
              }, 8000)
              socket.addEventListener('open', () =>
                socket.send(
                  JSON.stringify({
                    topic: 'realtime:' + topic,
                    event: 'phx_join',
                    ref: '1',
                    payload: {
                      config: {
                        private: true,
                        broadcast: { ack: false, self: false },
                        presence: { enabled: false },
                        postgres_changes: [],
                      },
                      access_token: token,
                    },
                  }),
                ),
              )
              socket.addEventListener('message', ({ data }) => {
                const reply = JSON.parse(data)
                if (reply.event !== 'phx_reply' || reply.ref !== '1') return
                clearTimeout(timer)
                socket.close()
                resolve(reply.payload.status)
              })
            }),
        ),
      )
    },
    { ...supabaseTarget, token: otherSession.access_token, topics },
  )
  expect(joined).toEqual(['error', 'error', 'ok'])
})

test('keeps a connected view up to date when the WebSocket is unavailable', async ({ page }) => {
  const writer = api()
  await signInToApi(writer, owner)
  const repository = createSupabaseRepository(writer)
  const project = await repository.createProject(crypto.randomUUID(), {
    name: 'Proyecto QA sin WebSocket',
    description: '',
  })
  await page.routeWebSocket('**/realtime/v1/**', (socket) => socket.close())
  await page.goto('/roadmap?project=' + project.id)
  await signIn(page)
  await expect(page.getByText('Actualización periódica', { exact: true })).toBeVisible()
  await expect(page.getByText('Todavía no hay fases ni hitos.')).toBeVisible()
  await repository.changeRoadmap({
    projectId: project.id,
    id: crypto.randomUUID(),
    kind: 'save',
    entity: 'milestone',
    expectedVersion: null,
    fields: { ...emptyMilestone, name: 'Hito recuperado por consulta' },
  })
  await expect(page.getByRole('button', { name: 'Hito recuperado por consulta' })).toBeVisible({
    timeout: 9500,
  })
})
