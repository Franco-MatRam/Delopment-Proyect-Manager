import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readImportSource } from '../../src/features/wbs/interchange'
import { readWorkspace, seedWorkspace, wbsOnlySeed } from './wbs-workspace'

const panel = (page: Page) => page.getByRole('complementary', { name: 'Propiedades del Roadmap' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const nameField = (page: Page) => panel(page).getByRole('textbox', { name: 'Nombre', exact: true })
const dialog = (page: Page) => page.getByRole('dialog')

test('recovers one software template with WBS, Roadmap and Backlog links', async ({ page }) => {
  const template = new URL('../../docs/examples/software-project.json', import.meta.url)
  const contents = await readFile(template)
  const document = readImportSource(contents.toString('utf8'), true).documents[0]!
  expect(document.schemaVersion).toBe(3)
  expect(document.items).toHaveLength(11)

  await page.clock.setFixedTime(new Date(2026, 11, 5, 12))
  await page.goto('/settings')
  await button(page, 'Recuperar copia').click()
  await dialog(page).getByLabel('Archivo JSON').setInputFiles({
    name: 'software-project.json',
    mimeType: 'application/json',
    buffer: contents,
  })
  await dialog(page).getByRole('button', { name: 'Revisar importación' }).click()
  await dialog(page).getByRole('button', { name: 'Restaurar ahora' }).click()
  await dialog(page).getByRole('button', { name: 'Abrir proyecto' }).click()
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
  await button(page, 'Alcance y prototipo aprobados').click()
  await panel(page).getByText('Vínculos WBS (3)', { exact: true }).click()
  await expect(panel(page).getByRole('list', { name: 'Elementos vinculados' })).toContainText(
    'Prototipo de interfaz',
  )
  await button(page, 'Temporal').click()
  await expect(
    page
      .getByRole('region', { name: 'Sin fecha asignada' })
      .getByRole('button', { name: 'Revisión posterior al lanzamiento' }),
  ).toBeVisible()

  const saved = await readWorkspace(page)
  const copy = saved.projects.find(({ id }) => id !== document.project.id)!
  const items = saved.items.filter(({ project_id }) => project_id === copy.id)
  expect(items).toHaveLength(document.items.length)
  const linkedIds = new Set(
    saved.roadmap.milestones
      .filter(({ project_id }) => project_id === copy.id)
      .flatMap(({ wbs_item_ids }) => wbs_item_ids),
  )
  expect(linkedIds).toEqual(new Set(items.map(({ id }) => id)))
  expect(saved.roadmap.phases.filter(({ project_id }) => project_id === copy.id)).toHaveLength(4)
  expect(saved.roadmap.milestones.filter(({ project_id }) => project_id === copy.id)).toHaveLength(
    6,
  )
  const tasks = saved.backlog.filter(({ project_id }) => project_id === copy.id)
  expect(tasks).toHaveLength(4)
  for (const task of tasks) {
    expect(task.wbs_item_ids.length).toBeGreaterThan(0)
    expect(task.wbs_item_ids.every((id) => linkedIds.has(id))).toBe(true)
    expect(
      saved.roadmap.milestones.some(
        ({ id, project_id }) => id === task.milestone_id && project_id === copy.id,
      ),
    ).toBe(true)
  }
  await page.getByRole('link', { name: 'Backlog', exact: true }).click()
  await expect(button(page, 'Validar el prototipo con usuarios')).toBeVisible()
})

async function save(page: Page) {
  await panel(page).getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(panel(page).getByRole('button', { name: 'Guardar', exact: true })).toHaveCount(0)
}

async function create(page: Page, kind: 'Nueva fase' | 'Nuevo hito', name: string) {
  await button(page, kind).click()
  await nameField(page).fill(name)
  await save(page)
}

test('edits a shared draft in both views, validates fields and distinguishes dated and undated plans', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 5, 12))
  await seedWorkspace(page, wbsOnlySeed())
  await page.goto('/roadmap')
  await expect(page.getByRole('heading', { name: 'Roadmap', exact: true })).toBeVisible()
  await button(page, 'Nueva fase').click()
  await nameField(page).fill('Pruebas de campo')
  await panel(page).getByLabel('Inicio', { exact: true }).fill('2026-12-04')
  await panel(page).getByLabel('Fin', { exact: true }).fill('2026-12-01')
  await panel(page).getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(panel(page).getByRole('alert')).toContainText('La fecha de fin')
  await panel(page).getByLabel('Fin', { exact: true }).fill('2026-12-18')
  await save(page)
  await button(page, 'Nuevo hito').click()
  await nameField(page).fill('Validación del método')
  await expect(
    panel(page).getByRole('combobox', { name: 'Fase', exact: true }).locator('option:checked'),
  ).toHaveText('Pruebas de campo')
  await panel(page).getByLabel('Objetivo', { exact: true }).fill('Reproducir el resultado')
  await panel(page).getByLabel('Entregable esperado').fill('Informe de validación')
  await panel(page).getByLabel('Criterios de aceptación').fill('Anexos y resultados')
  await panel(page).getByLabel('Notas', { exact: true }).fill('No requiere equipo adicional')
  await panel(page)
    .getByRole('combobox', { name: 'Estado', exact: true })
    .selectOption('in_progress')
  await panel(page).getByRole('combobox', { name: 'Prioridad', exact: true }).selectOption('high')
  await panel(page).getByLabel('Avance (%)').fill('101')
  await panel(page).getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(panel(page).getByRole('alert')).toContainText('100 %')
  await panel(page).getByLabel('Avance (%)').fill('55')
  await save(page)

  const marker = (name: string) =>
    page
      .getByRole('region', { name: 'Periodos y elementos calendarizados' })
      .getByRole('button', { name, exact: true })
  await expect(button(page, 'Validación del método')).toContainText('55 %')
  await expect(button(page, 'Validación del método')).toContainText('Alta')
  await nameField(page).fill('Validación técnica')
  await button(page, 'Temporal').click()
  await expect(nameField(page)).toHaveValue('Validación técnica')
  const unscheduled = page.getByRole('region', { name: 'Sin fecha asignada' })
  await expect(unscheduled.getByRole('button', { name: 'Validación del método' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await panel(page).getByLabel('Fecha objetivo').fill('2026-12-10')
  await save(page)
  await expect(marker('Validación técnica')).toHaveAttribute('aria-pressed', 'true')
  await expect(marker('Pruebas de campo').locator('.mark-interval')).toBeVisible()
  await expect(page.locator('time.roadmap-today')).toHaveAttribute('datetime', '2026-12-05')
  await expect(unscheduled.getByRole('button', { name: 'Validación técnica' })).toHaveCount(0)
  await button(page, 'Trimestres').click()
  await expect(page.getByText('T4 · 2026', { exact: true })).toBeVisible()
  await button(page, 'Periodo siguiente').click()
  await expect(marker('Validación técnica')).toHaveCount(0)
  await button(page, 'Hoy').click()
  await expect(marker('Validación técnica')).toBeVisible()
  await page.getByLabel('Filtrar por prioridad').selectOption('low')
  await expect(marker('Validación técnica')).toHaveCount(0)
  await page.getByLabel('Filtrar por prioridad').selectOption('high')
  await page.getByRole('searchbox', { name: 'Buscar en el Roadmap' }).fill('validacion')
  await button(page, 'Lista').click()
  await expect(button(page, 'Validación técnica')).toHaveAttribute('aria-pressed', 'true')
  expect((await readWorkspace(page)).roadmap.milestones).toHaveLength(1)
})

test('keeps links and references in old IndexedDB, orders records and restores archived phases and milestones', async ({
  page,
}) => {
  const seed = wbsOnlySeed()
  await seedWorkspace(page, {
    formatVersion: 1,
    projects: seed.projects,
    items: seed.items,
    references: seed.references,
  })
  await page.goto('/roadmap')
  await create(page, 'Nueva fase', 'Exploración')
  await create(page, 'Nueva fase', 'Cierre')
  await panel(page).getByRole('button', { name: 'Subir en el orden' }).click()
  const phases = page.locator('.roadmap-group-heading .roadmap-title')
  await expect(phases).toHaveText(['Cierre', 'Exploración'])
  await page.getByRole('button', { name: /^Exploración/ }).click()
  await button(page, 'Nuevo hito').click()
  await nameField(page).fill('Inspección')
  await panel(page).getByText('Vínculos WBS (0)', { exact: true }).click()
  await panel(page)
    .getByRole('checkbox', { name: '01 · Diseño de la solución', exact: true })
    .check()
  await panel(page)
    .getByRole('checkbox', { name: '02 · Desarrollo de software', exact: true })
    .check()
  await panel(page).getByText('Referencias (0)', { exact: true }).click()
  await panel(page).getByRole('button', { name: 'Añadir referencia' }).click()
  await dialog(page).getByLabel('Título de la referencia').fill('Protocolo')
  await dialog(page).getByLabel('Tipo de referencia').selectOption('custom:')
  await dialog(page).getByLabel('Categoría personalizada').fill('Metodología')
  await dialog(page).getByLabel('URL', { exact: true }).fill('file:///no-valido')
  await dialog(page).getByRole('button', { name: 'Guardar referencia' }).click()
  await expect(dialog(page).getByRole('alert')).toContainText('HTTP')
  await dialog(page).getByLabel('URL', { exact: true }).fill('https://example.test/protocolo')
  await dialog(page).getByRole('button', { name: 'Guardar referencia' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await save(page)

  const projectRoadmap = (await readWorkspace(page)).roadmap
  expect(projectRoadmap.milestones[0]?.wbs_item_ids).toEqual(
    [seed.items[0]!.id, seed.items[8]!.id].sort(),
  )
  await panel(page).getByRole('button', { name: 'Archivar', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Archivar', exact: true }).click()
  await expect(panel(page).getByRole('button', { name: 'Restaurar', exact: true })).toBeEnabled()
  await panel(page).getByRole('button', { name: 'Restaurar', exact: true }).click()
  await expect(button(page, 'Activos')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^Exploración/ }).click()
  await panel(page).getByRole('button', { name: 'Archivar', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Archivar', exact: true }).click()
  await button(page, 'Inspección').click()
  await expect(panel(page).getByText('Archivado por su fase')).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Restaurar' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Exploración/ }).click()
  await panel(page).getByRole('button', { name: 'Restaurar', exact: true }).click()
  await expect(button(page, 'Activos')).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await button(page, 'Inspección').click()
  await panel(page).getByText('Referencias (1)', { exact: true }).click()
  await expect(panel(page).getByRole('link', { name: 'Protocolo' })).toHaveAttribute(
    'href',
    'https://example.test/protocolo',
  )
  await panel(page).getByRole('button', { name: 'Historial de este hito' }).click()
  await expect(dialog(page).getByText('Restauración · Inspección')).toBeVisible()
  await expect(dialog(page).getByText('Archivado · Inspección')).toBeVisible()
  await expect(dialog(page).getByText('Creación · Inspección')).toBeVisible()
  expect((await readWorkspace(page)).items).toEqual(seed.items)
})

test('blocks deletion of linked WBS, then restores a complete backup in a separate project', async ({
  page,
}) => {
  await seedWorkspace(page, wbsOnlySeed())
  await page.goto('/roadmap')
  await create(page, 'Nueva fase', 'Inicio del proyecto')
  await button(page, 'Nuevo hito').click()
  await nameField(page).fill('Prototipo inicial')
  await panel(page).getByText('Vínculos WBS (0)', { exact: true }).click()
  await panel(page)
    .getByRole('checkbox', { name: '01 · Diseño de la solución', exact: true })
    .check()
  await save(page)
  const original = await readWorkspace(page)
  await page.getByRole('link', { name: 'WBS', exact: true }).click()
  const root = page.getByRole('treeitem', { name: '01 Diseño de la solución', exact: true })
  const menu = page.getByRole('menu', { name: 'Acciones del WBS' })
  await root.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Archivar', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Archivar rama', exact: true }).click()
  await root.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Eliminar permanentemente', exact: true }).click()
  await dialog(page)
    .getByRole('textbox', { name: /^Escribe el nombre exacto/ })
    .fill('Diseño de la solución')
  await dialog(page).getByRole('button', { name: 'Eliminar permanentemente' }).click()
  await expect(dialog(page).getByRole('alert')).toContainText('Roadmap')
  await dialog(page).getByRole('button', { name: 'Cancelar', exact: true }).click()
  await page.getByRole('link', { name: 'Configuración', exact: true }).click()
  const download = page.waitForEvent('download')
  await button(page, 'Descargar copia del proyecto').click()
  const path = await (await download).path()
  const backup = JSON.parse(await readFile(path, 'utf8'))
  expect(backup).toMatchObject({
    schemaVersion: 3,
    roadmap: { milestones: [{ name: 'Prototipo inicial' }] },
    backlog: [],
  })
  await button(page, 'Recuperar copia').click()
  const upload = dialog(page).getByLabel('Archivo JSON')
  await upload.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        ...backup,
        roadmap: { ...backup.roadmap, phases: [] },
      }),
    ),
  })
  await expect(dialog(page).getByRole('alert')).toContainText('fase que no figura')
  expect((await readWorkspace(page)).projects).toHaveLength(1)
  await upload.setInputFiles(path)
  await dialog(page).getByLabel('Nombre del nuevo proyecto').fill('Copia de planificación')
  await dialog(page).getByRole('button', { name: 'Revisar importación' }).click()
  await dialog(page).getByRole('button', { name: 'Restaurar ahora' }).click()
  await dialog(page).getByRole('button', { name: 'Abrir proyecto' }).click()
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
  await button(page, 'Prototipo inicial').click()
  await panel(page).getByText('Vínculos WBS (1)', { exact: true }).click()
  await expect(panel(page).getByRole('list', { name: 'Elementos vinculados' })).toContainText(
    'Archivado',
  )
  const workspace = await readWorkspace(page)
  const copy = workspace.projects.find(({ name }) => name === 'Copia de planificación')!
  const milestone = workspace.roadmap.milestones.find(({ project_id }) => project_id === copy.id)!
  expect(milestone.id).not.toBe(original.roadmap.milestones[0]!.id)
  expect(milestone.wbs_item_ids[0]).not.toBe(original.items[0]!.id)
  expect(workspace.items.find(({ id }) => id === milestone.wbs_item_ids[0])?.project_id).toBe(
    copy.id,
  )
  expect(workspace.roadmap.milestones.find(({ project_id }) => project_id !== copy.id)).toEqual(
    original.roadmap.milestones[0],
  )
  await page.getByRole('link', { name: 'Configuración', exact: true }).click()
  await button(page, 'Nuevo proyecto').click()
  await dialog(page).getByLabel('Nombre del proyecto').fill('Otro sector')
  await dialog(page).getByRole('button', { name: 'Crear proyecto' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Todavía no hay fases ni hitos.' })).toBeVisible()
})

test('preserves a failed IndexedDB draft and prevents overwriting a newer change from another tab', async ({
  page,
  context,
}) => {
  await seedWorkspace(page, wbsOnlySeed())
  await page.goto('/roadmap')
  await button(page, 'Nuevo hito').click()
  await nameField(page).fill('Instalación')
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function () {
      IDBObjectStore.prototype.put = put
      throw new DOMException('Storage unavailable', 'QuotaExceededError')
    }
  })
  await panel(page).getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(panel(page).getByRole('alert')).toContainText('No pudimos acceder')
  await expect(nameField(page)).toHaveValue('Instalación')
  await save(page)
  await nameField(page).fill('Cambio en primera pestaña')
  const other = await context.newPage()
  await other.goto(page.url())
  await button(other, 'Instalación').click()
  await nameField(other).fill('Cambio en segunda pestaña')
  await save(other)
  await panel(page).getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(panel(page).getByRole('alert')).toContainText('cambió en otra sesión')
  await expect(nameField(page)).toHaveValue('Cambio en primera pestaña')
  page.once('dialog', (opened) => void opened.accept())
  await button(page, 'Cargar versión actual').click()
  await expect(nameField(page)).toHaveValue('Cambio en segunda pestaña')
  expect((await readWorkspace(page)).roadmap.milestones).toHaveLength(1)
})
