import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readImportSource } from '../../src/features/wbs/interchange'

function properties(page: Page) {
  return page.getByRole('complementary', { name: 'Propiedades' })
}

async function addItem(page: Page, name: string, child = false) {
  await page
    .getByRole('button', { name: child ? 'Subelemento' : 'Nuevo elemento', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Nombre', exact: true }).fill(name)
  await dialog.getByRole('button', { name: 'Crear elemento' }).click()
  await expect(dialog).toBeHidden()
  await expect(properties(page).getByRole('heading', { name, exact: true })).toBeVisible()
}

async function createProject(page: Page, name: string, description: string) {
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nombre del proyecto').fill(name)
  await dialog.getByLabel('Descripción del proyecto').fill(description)
  await dialog.getByRole('button', { name: 'Crear proyecto' }).click()
  await expect(dialog).toBeHidden()
}

test('opens the demo, exposes the active view, and collapses both panels', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('pageerror', (error) => consoleErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(`${message.text()} [${message.location().url}]`)
    }
  })
  await page.goto('/')
  await expect(page).toHaveTitle('Development Proyect Manager')
  await expect(page.getByRole('heading', { name: 'Estructura de trabajo' })).toBeVisible()
  await expect(page.getByText('Demostración local', { exact: true })).toBeVisible()
  await expect(
    properties(page).getByRole('heading', { name: 'Esquema de la base de datos' }),
  ).toBeVisible()
  await expect(page.getByRole('treeitem')).toHaveCount(11)
  await page.getByRole('button', { name: 'Contraer todas las ramas' }).click()
  await expect(page.getByRole('treeitem')).toHaveCount(4)
  await page.getByRole('button', { name: 'Expandir todas las ramas' }).click()
  await expect(page.getByRole('treeitem')).toHaveCount(11)

  await page.getByRole('button', { name: 'Ocultar propiedades' }).click()
  await expect(properties(page)).toBeHidden()
  await page.getByRole('button', { name: 'Mostrar propiedades' }).click()
  await expect(properties(page)).toBeVisible()
  await page.getByRole('button', { name: 'Contraer navegación' }).click()
  await expect(page.getByLabel('Proyecto activo')).toBeHidden()
  await page.getByRole('button', { name: 'Expandir navegación' }).click()
  await expect(page.getByLabel('Proyecto activo')).toBeVisible()

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    page.viewportSize()?.width,
  )
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Alcance y prototipo aprobados' })).toBeVisible()
  await page.getByRole('link', { name: 'Backlog', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Validar el prototipo con usuarios' }),
  ).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Storage.clearDataForOrigin', {
    origin: new URL(page.url()).origin,
    storageTypes: 'indexeddb',
  })
  await cdp.detach()
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Validar el prototipo con usuarios' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Alcance y prototipo aprobados' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('creates, edits, persists, archives and restores a complete branch', async ({ page }) => {
  await page.goto('/wbs')
  await expect(page.getByRole('treeitem').first()).toBeVisible()
  await addItem(page, 'Presupuesto de prueba')
  await addItem(page, 'Costos de prueba', true)
  const panel = properties(page)
  await panel.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Costos de suministros')
  await panel
    .getByRole('textbox', { name: 'Descripción', exact: true })
    .fill('Precios base de los suministros.')
  await panel.getByRole('textbox', { name: 'Entregable', exact: true }).fill('Tabla de precios.')
  await panel
    .getByRole('textbox', { name: 'Criterios de aceptación' })
    .fill('Cada suministro tiene un precio.')
  await expect(panel.getByText('Cambios pendientes')).toBeVisible()
  await panel.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(panel.getByText('Cambios guardados')).toBeVisible()

  await page.reload()
  await page.getByRole('treeitem', { name: '05.01 Costos de suministros' }).click()
  await expect(panel.getByRole('textbox', { name: 'Entregable' })).toHaveValue('Tabla de precios.')
  await expect(panel.getByRole('textbox', { name: 'Criterios de aceptación' })).toHaveValue(
    'Cada suministro tiene un precio.',
  )
  await page.getByRole('treeitem', { name: '05 Presupuesto de prueba' }).click()
  await panel.getByRole('button', { name: 'Archivar', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Archivar rama' }).click()
  await expect(page.getByRole('tree', { name: 'Árbol archivado' })).toBeVisible()
  await expect(page.getByRole('treeitem', { name: '05.01 Costos de suministros' })).toBeVisible()
  await page.getByRole('button', { name: /^Activos/ }).click()
  await expect(page.getByRole('treeitem', { name: '05 Presupuesto de prueba' })).toHaveCount(0)

  await page.reload()
  await page.getByRole('button', { name: /^Archivados/ }).click()
  await page.getByRole('treeitem', { name: '05 Presupuesto de prueba' }).click()
  await panel.getByRole('button', { name: 'Restaurar', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restaurar rama' }).click()
  await expect(page.getByRole('tree', { name: 'Árbol activo' })).toBeVisible()
  await page.getByRole('treeitem', { name: '05.01 Costos de suministros' }).click()
  await expect(panel.getByRole('textbox', { name: 'Descripción' })).toHaveValue(
    'Precios base de los suministros.',
  )
})

test('creates independent projects across sectors, saves metadata and exports a JSON backup', async ({
  page,
}) => {
  const demo = 'Proyecto de software'
  const clinic = 'Clínica: digitalización de turnos'
  const game = 'Videojuego: prototipo narrativo'
  await page.goto('/settings')
  await expect(page.getByLabel('Nombre del proyecto')).toHaveValue(demo)
  await createProject(page, 'Clínica: gestión de turnos', 'Organizar el proceso de citas.')
  await expect(page.getByLabel('Nombre del proyecto')).toHaveValue('Clínica: gestión de turnos')
  await page.getByLabel('Nombre del proyecto').fill(clinic)
  await page.getByRole('button', { name: 'Guardar proyecto' }).click()
  await expect(page.getByText('Cambios guardados', { exact: true })).toBeVisible()

  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar copia JSON' }).click()
  const download = await downloadEvent
  expect(download.suggestedFilename()).toBe('project-manager-demostracion.json')
  const json = await readFile(await download.path(), 'utf8')
  expect(JSON.parse(json)).toMatchObject({ formatVersion: 2 })
  const source = readImportSource(json, true)
  expect(source.errors).toEqual([])
  expect(source.documents.find(({ project }) => project.name === clinic)?.roadmap).toEqual({
    phases: [],
    milestones: [],
  })
  expect(source.documents.find(({ project }) => project.name === demo)?.items).toHaveLength(11)

  const wbsLink = page.getByRole('link', { name: 'WBS', exact: true })
  const empty = page.getByRole('heading', { name: 'La estructura está vacía' })
  const activeProject = page.getByLabel('Proyecto activo')
  await wbsLink.click()
  await expect(empty).toBeVisible()
  await addItem(page, 'Admisión de pacientes')
  await addItem(page, 'Validar el registro de turnos', true)

  await page.getByRole('link', { name: 'Configuración', exact: true }).click()
  await createProject(page, game, 'Validar una historia interactiva.')
  await wbsLink.click()
  await expect(empty).toBeVisible()
  await addItem(page, 'Diseño de niveles')
  await expect(page.getByRole('treeitem')).toHaveCount(1)

  await activeProject.selectOption({ label: clinic })
  await expect(
    page.getByRole('treeitem', { name: '01.01 Validar el registro de turnos' }),
  ).toBeVisible()
  await expect(page.getByRole('treeitem')).toHaveCount(2)
  await activeProject.selectOption({ label: demo })
  await expect(page.getByRole('treeitem')).toHaveCount(11)
})

test('keeps a stale draft separate and does not overwrite a newer write in another tab', async ({
  page,
  context,
}) => {
  await page.goto('/wbs')
  const peer = await context.newPage()
  await peer.goto('/wbs')
  const first = properties(page)
  const second = properties(peer)
  await first.getByLabel('Entregable').fill('Borrador sin guardar')
  await second.getByLabel('Entregable').fill('Guardado en otra pestaña')
  await second.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(second.getByText('Cambios guardados')).toBeVisible()

  const save = first.getByRole('button', { name: 'Guardar', exact: true })
  // If a focus refetch already detected the newer version, the UI blocks Save itself.
  await save.evaluate((element: HTMLButtonElement) => element.click())
  await expect(first.getByRole('alert')).toContainText('cambió en otra sesión')
  await expect(first.getByLabel('Entregable')).toHaveValue('Borrador sin guardar')
  await expect(save).toBeDisabled()
  page.once('dialog', (dialog) => dialog.accept())
  await first.getByRole('button', { name: 'Cargar versión actual' }).click()
  await expect(first.getByLabel('Entregable')).toHaveValue('Guardado en otra pestaña')
  await expect(first.getByText('Cambios guardados')).toBeVisible()
})
