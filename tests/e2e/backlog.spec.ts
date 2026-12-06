import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createDemoSeed, demoActorId } from '../../src/lib/demo/seed'
import { readWorkspace, seedWorkspace, wbsOnlySeed } from './wbs-workspace'

const panel = (page: Page) => page.getByRole('complementary', { name: 'Propiedades de la tarea' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => panel(page).getByRole('textbox', { name, exact: true })
const select = (page: Page, name: string) =>
  panel(page).getByRole('combobox', { name, exact: true })
const table = (page: Page) => page.getByRole('table', { name: 'Tareas del Backlog' })
const dialog = (page: Page) => page.getByRole('dialog')

async function save(page: Page) {
  await button(page, 'Guardar tarea').click()
  await expect(button(page, 'Guardar tarea')).toHaveCount(0)
}

async function create(page: Page, name: string, description = '') {
  await button(page, 'Nueva tarea').click()
  await field(page, 'Nombre').fill(name)
  await field(page, 'Descripción').fill(description)
  await save(page)
}

test('persists tasks in an old IndexedDB, with stable IDs, filters, manual order and bulk operations', async ({
  page,
}) => {
  const { formatVersion, projects, items } = createDemoSeed()
  await seedWorkspace(page, { formatVersion, projects, items })
  await page.goto('/backlog')
  await expect(table(page).getByRole('row')).toHaveCount(1)
  await create(page, 'Zeta inicial', 'Diseño técnico')
  await select(page, 'Tipo').selectOption('research')
  await select(page, 'Responsable').selectOption(demoActorId)
  await panel(page).getByRole('spinbutton', { name: 'Esfuerzo estimado (horas)' }).fill('1.75')
  await panel(page).getByLabel('Fecha límite', { exact: true }).fill('2027-01-02')
  await field(page, 'Criterios de aceptación').fill('Validación reproducible')
  await save(page)
  await expect(table(page).getByRole('row').nth(1)).toContainText('BL-1')
  await create(page, 'Alfa siguiente')
  await expect(table(page).getByRole('row').nth(2)).toContainText('BL-2')
  await button(page, 'Subir tarea en el orden manual').click()
  await expect(table(page).getByRole('row').nth(1)).toContainText('BL-2')
  await button(page, 'Nombre').click()
  await button(page, 'Nombre').click()
  await expect(table(page).getByRole('row').nth(1)).toContainText('BL-1')
  await button(page, 'Orden manual').click()
  await page.getByRole('searchbox', { name: 'Buscar tareas' }).fill('BL-1 diseno')
  await page.getByLabel('Filtrar por tipo').selectOption('research')
  await page.getByLabel('Filtrar por responsable').selectOption(demoActorId)
  await expect(table(page).getByRole('row')).toHaveCount(2)
  await expect(table(page).getByText('BL-1')).toBeVisible()
  await button(page, 'Limpiar filtros').click()
  await table(page).getByRole('checkbox', { name: 'Seleccionar tareas visibles' }).check()
  await page.getByLabel('Cambiar estado de la selección').selectOption('in_review')
  await expect(table(page).getByText('En revisión', { exact: true })).toHaveCount(2)
  await table(page).getByRole('checkbox', { name: 'Seleccionar tareas visibles' }).check()
  await page.getByLabel('Cambiar prioridad de la selección').selectOption('critical')
  await expect(table(page).getByText('Crítica', { exact: true })).toHaveCount(2)
  await page.getByLabel('Filtrar por estado').selectOption('in_review')
  await page.getByLabel('Filtrar por prioridad').selectOption('critical')
  await button(page, 'Zeta inicial').click()
  await button(page, 'Duplicar').click()
  await expect(
    table(page).getByRole('row').filter({ hasText: 'Zeta inicial (copia)' }),
  ).toContainText('BL-3')
  await select(page, 'Responsable').selectOption('')
  await save(page)
  await table(page).getByRole('checkbox', { name: 'Seleccionar tareas visibles' }).check()
  await button(page, 'Archivar selección').click()
  await button(page, 'Confirmar archivado').click()
  await expect(table(page).getByRole('row')).toHaveCount(1)
  await button(page, 'Archivadas').click()
  await expect(table(page).getByText('Archivada', { exact: true })).toHaveCount(3)
  await table(page).getByRole('checkbox', { name: 'Seleccionar BL-1' }).check()
  await button(page, 'Restaurar selección').click()
  await button(page, 'Activas').click()
  await expect(table(page).getByText('BL-1')).toBeVisible()
  await page.reload()
  await button(page, 'Zeta inicial').click()
  await expect(field(page, 'Criterios de aceptación')).toHaveValue('Validación reproducible')
  const saved = await readWorkspace(page)
  expect(saved.items).toEqual(items)
  expect(saved.backlog.map(({ task_number }) => task_number)).toEqual([1, 2, 3])
  expect(saved.backlog.find(({ task_number }) => task_number === 3)).toMatchObject({
    assignee_id: null,
  })
})

test('navigates both ways across archived WBS and Roadmap, then audits a permanent WBS unlink', async ({
  page,
}) => {
  const seed = wbsOnlySeed()
  const projectId = seed.projects[0]!.id
  await seedWorkspace(page, seed)
  await page.goto('/roadmap')
  await button(page, 'Nuevo hito').click()
  const roadPanel = page.getByRole('complementary', { name: 'Propiedades del Roadmap' })
  await roadPanel.getByLabel('Nombre', { exact: true }).fill('Hito de prueba')
  await roadPanel.getByLabel('Avance (%)').fill('45')
  await button(page, 'Guardar').click()
  await expect(button(page, 'Hito de prueba')).toBeVisible()
  await page.getByRole('link', { name: 'Backlog', exact: true }).click()
  await create(page, 'Publicar cambios')
  await panel(page)
    .getByText(/^Vínculos del proyecto/)
    .click()
  await select(page, 'Vincular elemento WBS').selectOption({ label: '04 · Salida a producción' })
  await select(page, 'Hito del Roadmap').selectOption({ label: 'Hito de prueba' })
  await select(page, 'Estado').selectOption('done')
  await save(page)
  const taskId = (await readWorkspace(page)).backlog[0]!.id
  await page.getByRole('link', { name: 'Abrir hito en Roadmap' }).click()
  await expect(roadPanel.getByLabel('Avance (%)')).toHaveValue('45')
  await roadPanel.locator('summary').filter({ hasText: 'Tareas relacionadas' }).click()
  await roadPanel.getByRole('link', { name: 'BL-1 · Publicar cambios' }).click()
  await expect(field(page, 'Nombre')).toHaveValue('Publicar cambios')
  await panel(page)
    .getByText(/^Vínculos del proyecto/)
    .click()
  await panel(page).getByRole('link', { name: '04 · Salida a producción' }).click()
  await expect(page.getByRole('treeitem', { name: '04 Salida a producción' })).toBeVisible()
  const wbsPanel = page.getByRole('complementary', { name: 'Propiedades' })
  await wbsPanel.locator('summary').filter({ hasText: 'Tareas relacionadas' }).click()
  await page.getByRole('link', { name: 'Ver en Backlog' }).click()
  await expect(table(page).getByText('BL-1')).toBeVisible()
  const branch = seed.items.find(({ name }) => name === 'Salida a producción')!
  await expect(page.getByLabel('Filtrar por WBS')).toHaveValue(branch.id)
  const milestone = (await readWorkspace(page)).roadmap.milestones[0]!
  await page.getByLabel('Filtrar por hito').selectOption(milestone.id)
  await expect(table(page).getByText('BL-1')).toBeVisible()

  await page.goto('/roadmap?project=' + projectId + '&focus=' + milestone.id)
  await roadPanel.getByRole('button', { name: 'Archivar', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Archivar', exact: true }).click()
  await expect(roadPanel.getByRole('button', { name: 'Restaurar', exact: true })).toBeVisible()
  await page.goto('/backlog?project=' + projectId + '&focus=' + taskId)
  await panel(page)
    .getByText(/^Vínculos del proyecto/)
    .click()
  await expect(select(page, 'Hito del Roadmap')).toHaveValue(milestone.id)
  await panel(page).getByRole('link', { name: 'Abrir hito en Roadmap' }).click()
  await expect(roadPanel.getByRole('button', { name: 'Restaurar', exact: true })).toBeVisible()
  await roadPanel.getByRole('button', { name: 'Restaurar', exact: true }).click()
  await expect(roadPanel.getByLabel('Avance (%)')).toBeEnabled()

  await page.goto('/wbs?project=' + projectId + '&focus=' + branch.id)
  await expect(wbsPanel.getByRole('heading', { name: 'Salida a producción' })).toBeVisible()
  const treeItem = page.getByRole('treeitem', { name: '04 Salida a producción' })
  await treeItem.press('Shift+F10')
  const menu = page.getByRole('menu', { name: 'Acciones del WBS' })
  await menu.getByRole('menuitem', { name: 'Archivar', exact: true }).click()
  await button(page, 'Archivar rama').click()
  await expect(treeItem).toBeVisible()
  await page.goto('/backlog?project=' + projectId + '&focus=' + taskId)
  await panel(page)
    .getByText(/^Vínculos del proyecto/)
    .click()
  await panel(page).getByRole('link', { name: '04 · Salida a producción (archivado)' }).click()
  await expect(treeItem).toBeVisible()
  await treeItem.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Eliminar permanentemente', exact: true }).click()
  await dialog(page)
    .getByRole('textbox', { name: /^Escribe el nombre exacto/ })
    .fill('Salida a producción')
  await button(page, 'Eliminar permanentemente').click()
  await expect(dialog(page)).toBeHidden()
  await page.goto('/backlog?project=' + projectId + '&focus=' + taskId)
  await panel(page).getByRole('button', { name: 'Historial de esta tarea' }).click()
  await expect(dialog(page).getByText(/Desvinculación por eliminación WBS/)).toBeVisible()
  expect((await readWorkspace(page)).backlog[0]).toMatchObject({
    id: taskId,
    task_number: 1,
    wbs_item_ids: [],
    milestone_id: milestone.id,
  })
})

test('validates reference links, writes safe CSV and recovers complete backups without partial imports', async ({
  page,
}) => {
  await seedWorkspace(page, wbsOnlySeed())
  await page.goto('/backlog')
  await create(page, '=FÓRMULA', 'Nuevo documento')
  await panel(page).getByText('Referencias (0)', { exact: true }).click()
  await button(page, 'Añadir referencia').click()
  await dialog(page).getByLabel('Título').fill('Documentación técnica')
  await dialog(page).getByLabel('URL').fill('file:///local')
  await dialog(page).getByRole('button', { name: 'Guardar referencia' }).click()
  await expect(dialog(page).getByText(/Usa una URL HTTP/)).toBeVisible()
  await dialog(page).getByLabel('URL').fill('https://example.test/manual')
  await dialog(page).getByRole('button', { name: 'Guardar referencia' }).click()
  await save(page)
  const csv = page.waitForEvent('download')
  await button(page, 'Exportar Backlog CSV').click()
  expect(await readFile(await (await csv).path(), 'utf8')).toContain('"\'=FÓRMULA"')
  await page.getByRole('link', { name: 'Configuración', exact: true }).click()
  const download = page.waitForEvent('download')
  await button(page, 'Descargar copia del proyecto').click()
  const content = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(content).toMatchObject({
    schemaVersion: 3,
    backlog: [{ task_number: 1, references: [{ url: 'https://example.test/manual' }] }],
  })
  const invalid = {
    ...content,
    backlog: [{ ...content.backlog[0], milestone_id: crypto.randomUUID() }],
  }
  await button(page, 'Recuperar copia').click()
  const upload = dialog(page).getByLabel('Archivo JSON')
  const count = (await readWorkspace(page)).projects.length
  await upload.setInputFiles({
    name: 'inválida.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(invalid)),
  })
  await expect(dialog(page).getByText(/hito que no figura/)).toBeVisible()
  expect((await readWorkspace(page)).projects).toHaveLength(count)
  await upload.setInputFiles({
    name: 'válida.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(content)),
  })
  await button(page, 'Revisar importación').click()
  await button(page, 'Restaurar ahora').click()
  await button(page, 'Abrir proyecto').click()
  await page.getByRole('link', { name: 'Backlog', exact: true }).click()
  await expect(table(page).getByRole('row')).toHaveCount(2)
  const saved = await readWorkspace(page)
  expect(saved.projects).toHaveLength(count + 1)
  expect(saved.backlog.map(({ task_number }) => task_number)).toEqual([1, 1])
  expect(saved.backlog[0]!.id).not.toBe(saved.backlog[1]!.id)
})

test('does not overwrite an IndexedDB edit from another tab and preserves the rejected draft', async ({
  page,
  context,
}) => {
  await seedWorkspace(page, wbsOnlySeed())
  await page.goto('/backlog')
  await create(page, 'Tarea compartida')
  const other = await context.newPage()
  await other.goto('/backlog')
  await button(other, 'Tarea compartida').click()
  await field(other, 'Nombre').fill('Borrador anterior')
  await field(page, 'Nombre').fill('Nueva versión')
  await save(page)
  await button(other, 'Guardar tarea').click()
  await expect(other.getByText(/cambió en otra sesión/)).toBeVisible()
  await expect(field(other, 'Nombre')).toHaveValue('Borrador anterior')
  await expect(button(other, 'Guardar tarea')).toBeDisabled()
  other.once('dialog', (warning) => warning.accept())
  await button(other, 'Cargar versión actual').click()
  await expect(field(other, 'Nombre')).toHaveValue('Nueva versión')
})
