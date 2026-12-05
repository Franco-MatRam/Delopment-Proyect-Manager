import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { itemRevision, prepareCopies } from '../../src/features/wbs/batch'
import {
  formatDocumentJson,
  makeDocument,
  prepareImport,
  readImportSource,
} from '../../src/features/wbs/interchange'
import { buildTree } from '../../src/features/wbs/tree'
import type { Database } from '../../src/lib/supabase/database'
import { createSupabaseRepository } from '../../src/lib/supabase/repository'
import { outsider, owner, supabaseTarget } from './environment'

const { url, key } = supabaseTarget
const fixtureName = () => `Validación Supabase ${crypto.randomUUID()}`

async function signIn(page: Page, password = owner.password) {
  await page.getByLabel('Correo electrónico').fill(owner.email)
  // Avoid including the password in Playwright's action logs on a failed assertion.
  await page.getByLabel('Contraseña').evaluate((input: HTMLInputElement, value) => {
    input.value = value
  }, password)
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click()
}

test('signs in, recovers a session, keeps the WBS in sync and preserves a failed draft', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  await page.goto('/settings')
  await expect(page.getByLabel('Contraseña')).toBeVisible()
  await signIn(page, crypto.randomUUID())
  await expect(page.getByRole('alert')).toContainText('El correo o la contraseña no son correctos.')
  await signIn(page)
  await expect(page.getByRole('status').filter({ hasText: 'Supabase conectado' })).toBeVisible()

  const name = fixtureName()
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nombre del proyecto').fill(name)
  await dialog.getByRole('button', { name: 'Crear proyecto' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('link', { name: 'WBS', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'La estructura está vacía' })).toBeVisible()
  const wbsUrl = page.url()

  await page.getByRole('button', { name: 'Nuevo elemento', exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Entrega inicial')
  await dialog.getByRole('button', { name: 'Crear elemento' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('treeitem', { name: '01 Entrega inicial' })).toBeVisible()

  const panel = page.getByRole('complementary', { name: 'Propiedades' })
  const save = panel.getByRole('button', { name: 'Guardar', exact: true })
  const draft = panel.getByRole('textbox', { name: 'Nombre', exact: true })
  await draft.fill('Entrega revisada')
  // Only this request is simulated; the rest of the test uses Auth and PostgREST.
  const updateUrl = `${url}/rest/v1/rpc/update_wbs_item`
  await page.route(updateUrl, (route) => route.abort())
  await save.click()
  await expect(panel.getByRole('alert')).toContainText('No se pudo conectar con Supabase')
  await expect(draft).toHaveValue('Entrega revisada')
  await expect(page.getByText('Demostración local', { exact: true })).toHaveCount(0)
  await page.unroute(updateUrl)
  await save.click()
  await expect(page.getByRole('treeitem', { name: '01 Entrega revisada' })).toBeVisible()
  await page.getByRole('tab', { name: 'Diagrama' }).click()
  await expect(page.getByRole('group', { name: '01 Entrega revisada' })).toBeVisible()
  await page.getByRole('tab', { name: 'Tabla' }).click()
  await expect(page.getByRole('row', { name: /Entrega revisada/ })).toBeVisible()

  const refreshed = page.waitForResponse(
    (response) => response.url() === `${url}/auth/v1/token?grant_type=refresh_token`,
  )
  // Make the cached expiry stale without reading tokens out of the browser.
  await page.evaluate((storageKey) => {
    const cached = localStorage.getItem(storageKey)
    if (!cached) throw new Error('No se encontró la sesión guardada.')
    localStorage.setItem(
      storageKey,
      JSON.stringify({ ...JSON.parse(cached), expires_at: Math.floor(Date.now() / 1000) - 1 }),
    )
  }, `pm-auth:${url}`)
  await page.reload()
  expect((await refreshed).ok()).toBe(true)
  await expect(page.getByRole('row', { name: /Entrega revisada/ })).toBeVisible()
  const sharedTab = await context.newPage()
  await sharedTab.goto(wbsUrl)
  await expect(sharedTab.getByRole('row', { name: /Entrega revisada/ })).toBeVisible()

  const secondDevice = await browser.newContext({ baseURL })
  try {
    const otherPage = await secondDevice.newPage()
    await otherPage.goto(wbsUrl)
    await expect(otherPage.getByLabel('Contraseña')).toBeVisible()
    await signIn(otherPage)
    await expect(otherPage.getByRole('treeitem', { name: '01 Entrega revisada' })).toBeVisible()

    await page.getByRole('link', { name: 'Configuración', exact: true }).click()
    await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click()
    await expect(page.getByLabel('Contraseña')).toBeVisible()
    await expect(sharedTab.getByLabel('Contraseña')).toBeVisible()
    await otherPage.reload()
    await expect(otherPage.getByRole('treeitem', { name: '01 Entrega revisada' })).toBeVisible()
  } finally {
    await secondDevice.close()
  }
})

function api() {
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function signInToApi(client: ReturnType<typeof api>, account: typeof owner) {
  const { data, error } = await client.auth.signInWithPassword(account)
  if (error || !data.session) throw new Error('No se pudo autenticar la cuenta de prueba.')
  return data.session
}

test('persists transactional RPC operations and denies direct access to nonmembers', async () => {
  const anonymous = api()
  expect((await anonymous.rpc('list_workspace_projects')).error?.code).toBe('42501')
  const signUp = await anonymous.auth.signUp({ email: owner.email, password: crypto.randomUUID() })
  expect(signUp.error?.code).toBe('signup_disabled')

  const ownerClient = api()
  const session = await signInToApi(ownerClient, owner)
  const repository = createSupabaseRepository(ownerClient)
  const name = fixtureName()
  const projectId = crypto.randomUUID()
  const project = await repository.createProject(projectId, { name, description: '' })
  expect(project).toMatchObject({ id: projectId, role: 'owner' })
  const description = 'Revisión de persistencia.'
  expect(
    await repository.updateProject(projectId, project.updated_at, { name, description }),
  ).toMatchObject({ description })

  const anchor = await repository.createItem({
    id: crypto.randomUUID(),
    projectId,
    parentId: null,
    name: 'Alcance',
  })
  const branch = await repository.createItem({
    id: crypto.randomUUID(),
    projectId,
    parentId: null,
    name: 'Entregables',
  })
  const deliverable = await repository.createItem({
    id: crypto.randomUUID(),
    projectId,
    parentId: branch.id,
    name: 'Informe',
  })
  const reference = {
    id: crypto.randomUUID(),
    projectId,
    itemId: deliverable.id,
    kind: 'create' as const,
    fields: {
      title: 'Especificación',
      url: 'https://example.test/plan',
      type: 'custom:Especificación' as const,
    },
  }
  await repository.changeReference(reference)
  expect(await repository.listReferences(projectId, deliverable.id)).toMatchObject([
    { id: reference.id, ...reference.fields },
  ])

  const [moved] = await repository.applyWbsBatch({
    kind: 'move',
    projectId,
    targets: [itemRevision(branch)],
    destination: { placement: 'inside', anchor: itemRevision(anchor) },
  })
  expect(moved).toMatchObject({ id: branch.id, parent_id: anchor.id, position: 0 })
  const copies = prepareCopies(
    buildTree(await repository.listItems(projectId)),
    new Set([branch.id]),
  )
  await repository.applyWbsBatch({
    kind: 'duplicate',
    projectId,
    targets: [itemRevision(moved!)],
    copies,
  })
  const archiveInput = { projectId, itemId: branch.id, expectedVersion: moved!.version }
  const archived = await repository.setArchived({ ...archiveInput, archived: true })
  expect(archived.archived_at).not.toBeNull()
  const restored = await repository.setArchived({
    ...archiveInput,
    expectedVersion: archived.version,
    archived: false,
  })
  expect(restored.archived_at).toBeNull()
  await expect(repository.setArchived({ ...archiveInput, archived: true })).rejects.toMatchObject({
    code: 'conflict',
  })
  const snapshot = await repository.readSnapshot(projectId)
  expect(buildTree(snapshot.items).map(({ code }) => code)).toEqual([
    '01',
    '01.01',
    '01.01.01',
    '01.02',
    '01.02.01',
  ])
  expect(snapshot.references).toHaveLength(2)
  const { events } = await repository.listActivity({ projectId })
  expect(events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ action: 'moved', actor_id: session.user.id, item_id: branch.id }),
      expect.objectContaining({ action: 'reference_created', actor_id: session.user.id }),
    ]),
  )

  const backup = formatDocumentJson(makeDocument(snapshot, 'fpm-project-backup'))
  const source = readImportSource(backup, true)
  expect(source.errors).toEqual([])
  const request = prepareImport(
    source.documents[0]!,
    crypto.randomUUID(),
    {
      kind: 'new',
      project: { name: `${name} (copia)`, description },
    },
    false,
  )
  await repository.importStructure(request)
  const restoredCopy = await repository.readSnapshot(request.projectId)
  expect(restoredCopy.items).toHaveLength(snapshot.items.length)
  expect(restoredCopy.references).toHaveLength(snapshot.references.length)
  const original = await repository.readSnapshot(projectId)
  expect(buildTree(original.items)).toEqual(buildTree(snapshot.items))
  expect(original.references).toEqual(snapshot.references)

  const otherClient = api()
  const otherSession = await signInToApi(otherClient, outsider)
  const otherRepository = createSupabaseRepository(otherClient)
  expect((await otherRepository.listProjects()).map(({ id }) => id)).not.toContain(projectId)
  await expect(otherRepository.listItems(projectId)).rejects.toMatchObject({ code: 'forbidden' })
  await expect(otherRepository.readSnapshot(projectId)).rejects.toMatchObject({ code: 'forbidden' })
  await expect(
    otherRepository.createItem({
      id: crypto.randomUUID(),
      projectId,
      parentId: null,
      name: 'No autorizado',
    }),
  ).rejects.toMatchObject({ code: 'forbidden' })

  const endpoint = new URL('/rest/v1/projects', url)
  endpoint.search = new URLSearchParams({ id: `eq.${projectId}`, select: 'id' }).toString()
  const hidden = await fetch(endpoint, {
    headers: { apikey: key, Authorization: `Bearer ${otherSession.access_token}` },
  })
  expect(hidden.status).toBe(200)
  expect(await hidden.json()).toEqual([])
  const denied = await fetch(endpoint, {
    method: 'PATCH',
    headers: {
      apikey: key,
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: 'Escritura directa no autorizada' }),
  })
  expect(denied.status).toBe(403)
  expect((await repository.readSnapshot(projectId)).project.name).toBe(name)
})
