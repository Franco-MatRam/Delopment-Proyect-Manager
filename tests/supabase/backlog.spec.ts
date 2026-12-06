import { expect, test } from '@playwright/test'
import { emptyTask, taskFields } from '../../src/features/backlog/model'
import {
  formatDocumentJson,
  makeProjectBackup,
  prepareImport,
} from '../../src/features/wbs/interchange'
import { createSupabaseRepository } from '../../src/lib/supabase/repository'
import { outsider, owner } from './environment'
import { api, signIn, signInToApi } from './helpers'

test('uses real Auth and PostgREST for Backlog, keeps datasets separate and recovers a complete copy', async ({
  page,
}) => {
  const writer = api()
  const session = await signInToApi(writer, owner)
  const repo = createSupabaseRepository(writer)
  const project = await repo.createProject(crypto.randomUUID(), {
    name: 'QA Backlog conectado',
    description: '',
  })
  const item = await repo.createItem({
    projectId: project.id,
    id: crypto.randomUUID(),
    parentId: null,
    name: 'Alcance de pruebas',
  })
  await page.goto('/backlog?project=' + project.id)
  await signIn(page)
  const table = page.getByRole('table', { name: 'Tareas del Backlog' })
  await expect(table).toBeVisible()
  await expect(page.getByText('Supabase conectado', { exact: true })).toBeVisible()

  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const panel = page.getByRole('complementary', { name: 'Propiedades de la tarea' })
  await button('Nueva tarea').click()
  await panel.getByLabel('Nombre', { exact: true }).fill('Tarea conectada')
  await panel
    .getByRole('combobox', { name: 'Responsable', exact: true })
    .selectOption(session.user.id)
  await panel.getByText('Vínculos del proyecto (0)', { exact: true }).click()
  await panel
    .getByRole('combobox', { name: 'Vincular elemento WBS', exact: true })
    .selectOption(item.id)

  let requests = 0
  await page.route('**/rest/v1/rpc/change_backlog', async (route) => {
    requests += 1
    if (requests === 1) await route.abort('failed')
    else await route.continue()
  })
  await button('Guardar tarea').click()
  await expect(page.getByText(/No se pudo conectar con Supabase/)).toBeVisible()
  await expect(panel.getByLabel('Nombre', { exact: true })).toHaveValue('Tarea conectada')
  await button('Guardar tarea').click()
  await expect(table.getByText('BL-1')).toBeVisible()
  const snapshot = await repo.readBacklog(project.id)
  expect(snapshot.tasks).toHaveLength(1)
  expect(snapshot.tasks[0]).toMatchObject({
    wbs_item_ids: [item.id],
    assignee_id: session.user.id,
    created_by: session.user.id,
  })
  expect(
    await page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name)),
  ).not.toContain('farmgame-production-manager-demo')

  const other = api()
  await signInToApi(other, outsider)
  const otherRepo = createSupabaseRepository(other)
  await expect(otherRepo.readBacklog(project.id)).rejects.toMatchObject({ code: 'forbidden' })
  await expect(otherRepo.listBacklogActivity({ projectId: project.id })).rejects.toMatchObject({
    code: 'forbidden',
  })
  await expect(
    otherRepo.changeBacklog({
      kind: 'save',
      expectedVersion: null,
      projectId: project.id,
      id: crypto.randomUUID(),
      fields: { ...emptyTask, name: 'Intento de cuenta ajena' },
    }),
  ).rejects.toMatchObject({ code: 'forbidden' })

  const document = makeProjectBackup(await repo.readProjectBackup(project.id))
  expect(formatDocumentJson(document)).not.toMatch(/assignee_id|actor_id|created_by/)
  const request = prepareImport(
    document,
    crypto.randomUUID(),
    { kind: 'new', project: { name: 'QA Backlog recuperado', description: '' } },
    false,
  )
  const saved = await repo.importStructure(request)
  const copy = (await repo.readBacklog(saved.id)).tasks[0]!
  expect(copy).toMatchObject({
    task_number: 1,
    name: 'Tarea conectada',
    assignee_id: null,
    version: 1,
  })
  expect(copy.wbs_item_ids[0]).not.toBe(item.id)
})

test('refreshes Backlog via private Realtime and preserves a draft with a stale version', async ({
  page,
}) => {
  test.skip(
    process.env.PM_TEST_REALTIME !== '1',
    'Requires Realtime on the isolated test instance.',
  )
  const writer = api()
  await signInToApi(writer, owner)
  const repo = createSupabaseRepository(writer)
  const project = await repo.createProject(crypto.randomUUID(), {
    name: 'QA Realtime Backlog',
    description: '',
  })
  await page.goto('/backlog?project=' + project.id)
  await signIn(page)
  await expect(page.getByText('En tiempo real', { exact: true })).toBeVisible()

  const [task] = await repo.changeBacklog({
    kind: 'save',
    projectId: project.id,
    id: crypto.randomUUID(),
    expectedVersion: null,
    fields: { ...emptyTask, name: 'Primera versión Backlog' },
  })
  await page
    .getByRole('button', { name: 'Primera versión Backlog', exact: true })
    .click({ timeout: 4000 })
  const panel = page.getByRole('complementary', { name: 'Propiedades de la tarea' })
  const input = panel.getByLabel('Nombre', { exact: true })
  await input.fill('Borrador que debe conservarse')
  await repo.changeBacklog({
    kind: 'save',
    projectId: project.id,
    id: task!.id,
    expectedVersion: task!.version,
    fields: { ...taskFields(task!), name: 'Segunda versión Backlog' },
  })
  await expect(
    page.getByRole('button', { name: 'Segunda versión Backlog', exact: true }),
  ).toBeVisible({ timeout: 4000 })
  await expect(input).toHaveValue('Borrador que debe conservarse')
  await expect(panel.getByRole('button', { name: 'Guardar tarea' })).toBeDisabled()
})

test('refreshes Backlog periodically if the network blocks WebSockets', async ({ page }) => {
  test.skip(
    process.env.PM_TEST_REALTIME !== '1',
    'Requires Realtime on the isolated test instance.',
  )
  const writer = api()
  await signInToApi(writer, owner)
  const repo = createSupabaseRepository(writer)
  const project = await repo.createProject(crypto.randomUUID(), {
    name: 'QA Backlog sin socket',
    description: '',
  })
  await page.routeWebSocket('**/realtime/v1/websocket*', (socket) => socket.close())
  await page.goto('/backlog?project=' + project.id)
  await signIn(page)
  await expect(page.getByText('Actualización periódica', { exact: true })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Tareas del Backlog' })).toBeVisible()
  await repo.changeBacklog({
    kind: 'save',
    projectId: project.id,
    id: crypto.randomUUID(),
    expectedVersion: null,
    fields: { ...emptyTask, name: 'Tarea recibida sin socket' },
  })
  await expect(
    page.getByRole('button', { name: 'Tarea recibida sin socket', exact: true }),
  ).toBeVisible({ timeout: 8000 })
})
