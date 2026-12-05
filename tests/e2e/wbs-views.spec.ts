import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { PROJECT_NODE_ID } from '../../src/features/wbs/diagram-layout'
import { createDemoSeed } from '../../src/lib/demo/seed'
import { readWorkspace, seedWorkspace } from './wbs-workspace'

const tab = (page: Page, name: 'Árbol' | 'Diagrama' | 'Tabla') =>
  page.getByRole('tab', { name, exact: true })
const graph = (page: Page) => page.getByRole('application', { name: /^Diagrama/ })
const node = (page: Page, name: string) => graph(page).getByRole('group', { name, exact: true })
const table = (page: Page) => page.getByRole('table', { name: /^Tabla del WBS/ })
const tableRows = (page: Page) => table(page).locator('tbody tr:not(.table-empty)')
const tableRow = (page: Page, name: string) =>
  tableRows(page).filter({
    has: page.getByRole('button', { name, exact: true }),
  })
const properties = (page: Page) => page.getByRole('complementary', { name: 'Propiedades' })
const search = (page: Page) => page.getByRole('searchbox', { name: 'Buscar en WBS' })

test('navigates, searches and selects diagram nodes without writing the hierarchy', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/wbs')
  await expect(page.getByRole('treeitem')).toHaveCount(11)
  const before = await readWorkspace(page)

  await tab(page, 'Diagrama').click()
  await expect(node(page, 'Proyecto Proyecto de software')).toBeVisible()
  await expect(graph(page).locator('.react-flow__node')).toHaveCount(12)
  await expect(graph(page).locator('.react-flow__edge')).toHaveCount(11)
  await expect(graph(page).getByRole('img', { name: 'Minimapa del WBS' })).toBeVisible()
  const viewport = graph(page).locator('.react-flow__viewport')
  const viewBeforeZoom = await viewport.getAttribute('style')
  await graph(page).getByRole('button', { name: 'Acercar' }).click()
  await expect(viewport).not.toHaveAttribute('style', viewBeforeZoom!)
  await graph(page).getByRole('button', { name: 'Alejar' }).click()

  const branch = node(page, '01 Diseño de la solución')
  await branch.getByRole('button', { name: 'Contraer Diseño de la solución' }).click()
  await expect(graph(page).locator('.react-flow__node')).toHaveCount(5)
  await expect(graph(page).locator('.react-flow__edge')).toHaveCount(4)
  await search(page).fill('BASE DE DATOS')
  await expect(graph(page).locator('[data-match]')).toHaveCount(2)
  await expect(node(page, '01.01 Arquitectura de la aplicación')).toBeVisible()
  await graph(page).getByRole('button', { name: 'Enfocar coincidencia siguiente' }).click()
  await expect(
    graph(page).getByRole('button', { name: 'Enfocar coincidencia 2 de 2' }),
  ).toBeVisible()
  const match = node(page, '01.01.02.02 Migraciones de base de datos')
  await expect
    .poll(async () => {
      const bounds = (await graph(page).boundingBox())!
      const target = (await match.boundingBox())!
      return Math.abs(bounds.x + bounds.width / 2 - target.x - target.width / 2)
    })
    .toBeLessThan(5)
  await search(page).fill('')
  await expect(graph(page).locator('.react-flow__node')).toHaveCount(5)

  await page.getByLabel('Orientación del diagrama').selectOption('horizontal')
  await graph(page).getByRole('button', { name: 'Ajustar vista al contenido' }).click()
  const operations = node(page, '02 Desarrollo de software')
  const materials = node(page, '03 Pruebas y validación')
  await operations.click()
  await materials.click({ modifiers: ['Control'] })
  await expect(
    properties(page).getByRole('heading', { name: '2 elementos seleccionados' }),
  ).toBeVisible()
  await expect(materials).toHaveAttribute('aria-description', 'Seleccionado')
  await tab(page, 'Tabla').click()
  await expect(
    table(page).getByRole('checkbox', { name: 'Seleccionar Desarrollo de software' }),
  ).toBeChecked()
  await expect(
    table(page).getByRole('checkbox', { name: 'Seleccionar Pruebas y validación' }),
  ).toBeChecked()
  await tab(page, 'Árbol').click()
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(2)
  await expect(page.getByRole('treeitem')).toHaveCount(4)
  expect(await readWorkspace(page)).toEqual(before)
  expect(errors).toEqual([])
})

test('selects an area, pans freely and opens the shared menu from a diagram node', async ({
  page,
}) => {
  await page.goto('/wbs')
  await tab(page, 'Diagrama').click()
  await page.getByRole('button', { name: 'Contraer todas las ramas' }).click()
  await graph(page).getByRole('button', { name: 'Ajustar vista al contenido' }).click()
  const operations = node(page, '02 Desarrollo de software')
  const materials = node(page, '03 Pruebas y validación')
  const left = (await operations.boundingBox())!
  const right = (await materials.boundingBox())!
  await page.mouse.move(left.x - 4, left.y + 3)
  await page.keyboard.down('Shift')
  await page.mouse.down()
  await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2, { steps: 12 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(
    properties(page).getByRole('heading', { name: '2 elementos seleccionados' }),
  ).toBeVisible()
  await expect(operations).toHaveAttribute('aria-description', 'Seleccionado')
  await expect(materials).toHaveAttribute('aria-description', 'Seleccionado')

  const bounds = (await graph(page).boundingBox())!
  const viewport = graph(page).locator('.react-flow__viewport')
  const prior = await viewport.getAttribute('style')
  await page.mouse.move(bounds.x + 12, bounds.y + 40)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 52, bounds.y + 62, { steps: 7 })
  await page.mouse.up()
  await expect(viewport).not.toHaveAttribute('style', prior!)

  await materials.press('Shift+F10')
  await expect(page.getByRole('menuitem', { name: 'Mover selección' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(materials).toBeFocused()
})

test('uses the existing create, duplicate, move, archive and restore commands from the diagram', async ({
  page,
}) => {
  await page.goto('/wbs')
  await tab(page, 'Diagrama').click()
  const menu = page.getByRole('menu', { name: 'Acciones del WBS' })
  const dialog = page.getByRole('dialog')
  await node(page, '01.02 Prototipo de interfaz').press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Crear subelemento' }).click()
  await dialog.getByLabel('Nombre').fill('Inventario de prueba')
  await dialog.getByRole('button', { name: 'Crear elemento' }).click()
  const original = node(page, '01.02.01 Inventario de prueba')
  await expect(original).toBeVisible()
  await original.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Duplicar', exact: true }).click()
  const copy = node(page, '01.02.02 Inventario de prueba (copia)')
  await expect(copy).toBeVisible()
  await copy.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Mover a otra rama' }).click()
  await dialog.getByLabel('Destino').selectOption({ label: '02 · Desarrollo de software' })
  await dialog.getByRole('button', { name: 'Mover', exact: true }).click()
  const moved = node(page, '02.01 Inventario de prueba (copia)')
  await expect(moved).toBeVisible()
  await moved.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Archivar', exact: true }).click()
  await dialog.getByRole('button', { name: 'Archivar rama' }).click()
  await expect(page.getByRole('application', { name: 'Diagrama archivado' })).toBeVisible()
  await expect(moved).toBeVisible()
  await moved.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Restaurar', exact: true }).click()
  await dialog.getByRole('button', { name: 'Restaurar rama' }).click()
  await expect(page.getByRole('application', { name: 'Diagrama activo' })).toBeVisible()
  await expect(moved).toBeVisible()
  await tab(page, 'Tabla').click()
  await expect(
    tableRow(page, 'Inventario de prueba (copia)').getByText('02 · Desarrollo de software'),
  ).toBeVisible()
})

test('sorts and filters table rows and applies collective operations to the same selection', async ({
  page,
}) => {
  await page.goto('/wbs')
  await tab(page, 'Tabla').click()
  await expect(tableRows(page)).toHaveCount(11)
  const nameSort = table(page).getByRole('button', { name: 'Ordenar por Nombre' })
  await nameSort.click()
  await expect(tableRows(page).first()).toContainText('Arquitectura de la aplicación')
  await nameSort.click()
  await expect(tableRows(page).first()).toContainText('Salida a producción')
  await nameSort.click()
  await expect(tableRows(page).first()).toContainText('01')
  await expect(tableRows(page).last()).toContainText('Salida a producción')

  await page
    .getByLabel('Filtrar por rama')
    .selectOption({ label: '01.01 · Arquitectura de la aplicación' })
  await page.getByLabel('Filtrar por nivel').selectOption('4')
  await expect(tableRows(page)).toHaveCount(2)
  await page
    .getByRole('tabpanel', { name: 'Tabla' })
    .getByText('Documentación', { exact: true })
    .click()
  await page.getByRole('checkbox', { name: 'Sin entregable' }).check()
  await expect(tableRows(page)).toHaveCount(1)
  await expect(tableRows(page).first()).toContainText('Migraciones de base de datos')
  await search(page).fill('restriccion')
  await expect(tableRows(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Limpiar filtros de tabla' }).click()
  await expect(tableRows(page)).toHaveCount(1)
  await expect(tableRows(page).first()).toContainText('Esquema de la base de datos')
  await search(page).fill('')

  await table(page)
    .getByRole('checkbox', { name: 'Seleccionar Esquema de la base de datos' })
    .uncheck()
  await table(page).getByRole('checkbox', { name: 'Seleccionar Desarrollo de software' }).check()
  await table(page).getByRole('checkbox', { name: 'Seleccionar Pruebas y validación' }).check()
  await expect(
    properties(page).getByRole('heading', { name: '2 elementos seleccionados' }),
  ).toBeVisible()
  await tableRow(page, 'Desarrollo de software')
    .getByRole('button', { name: 'Desarrollo de software', exact: true })
    .press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Archivar selección' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Archivar ramas' }).click()
  await expect(page.getByRole('table', { name: 'Tabla del WBS archivado' })).toBeVisible()
  await expect(tableRows(page)).toHaveCount(2)
  await properties(page).getByRole('button', { name: 'Restaurar selección' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restaurar ramas' }).click()
  await expect(tableRows(page)).toHaveCount(11)
})

test('preserves a shared draft when changing views and saves a name and long text from the table', async ({
  page,
}) => {
  await page.goto('/wbs')
  await tab(page, 'Árbol').press('End')
  await expect(tab(page, 'Tabla')).toHaveAttribute('aria-selected', 'true')
  const row = tableRow(page, 'Prototipo de interfaz')
  await row.getByRole('button', { name: 'Editar nombre de Prototipo de interfaz' }).click()
  const name = table(page).getByRole('textbox', { name: 'Nombre de 01.02' })
  await expect(name).toBeFocused()
  await name.fill('Inventario de mobiliario')
  await name.press('Control+a')
  await expect(name).toHaveJSProperty('selectionEnd', 'Inventario de mobiliario'.length)
  await expect(table(page).locator('tr[data-selected]')).toHaveCount(1)
  await tab(page, 'Diagrama').click()
  const panel = properties(page)
  await expect(panel.getByRole('textbox', { name: 'Nombre', exact: true })).toHaveValue(
    'Inventario de mobiliario',
  )
  await expect(panel.getByText('Cambios pendientes')).toBeVisible()
  await tab(page, 'Tabla').click()
  await row.getByRole('button', { name: 'Prototipo de interfaz', exact: true }).press('F2')
  await expect(name).toHaveValue('Inventario de mobiliario')
  await name.press('Enter')
  const renamed = tableRow(page, 'Inventario de mobiliario')
  await expect(renamed).toBeVisible()
  await renamed.getByRole('button', { name: '—', exact: true }).click()
  const deliverable = panel.getByLabel('Entregable')
  await expect(deliverable).toBeFocused()
  await deliverable.fill('Especificación del inventario de mobiliario.')
  await panel.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(renamed.getByText('Especificación del inventario de mobiliario.')).toBeVisible()

  await page.reload()
  await expect(tab(page, 'Tabla')).toHaveAttribute('aria-selected', 'true')
  await expect(renamed.getByText('Especificación del inventario de mobiliario.')).toBeVisible()
  const saved = (await readWorkspace(page)).items.find(
    ({ name: savedName }) => savedName === 'Inventario de mobiliario',
  )
  const previous = createDemoSeed().items.find(
    ({ name: originalName }) => originalName === 'Prototipo de interfaz',
  )!
  expect(saved).toMatchObject({
    id: previous.id,
    parent_id: previous.parent_id,
    position: previous.position,
    version: 3,
  })
})

test('does not overwrite a newer edit when saving an inline draft', async ({ page, context }) => {
  await page.goto('/wbs')
  await tab(page, 'Tabla').click()
  await page.getByRole('button', { name: 'Ocultar propiedades' }).click()
  await tableRow(page, 'Prototipo de interfaz')
    .getByRole('button', { name: 'Editar nombre de Prototipo de interfaz' })
    .click()
  const name = table(page).getByRole('textbox', { name: 'Nombre de 01.02' })
  await name.fill('Borrador de tabla')
  const peer = await context.newPage()
  await peer.goto('/wbs')
  await tab(peer, 'Árbol').click()
  await peer.getByRole('treeitem', { name: '01.02 Prototipo de interfaz' }).click()
  const panel = properties(peer)
  await panel.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Cambio en otra pestaña')
  await panel.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(panel.getByText('Cambios guardados')).toBeVisible()

  await name.press('Enter')
  await expect(page.getByRole('alert')).toContainText('cambió en otra sesión')
  await expect(name).toHaveValue('Borrador de tabla')
  await expect(
    table(page).getByRole('button', { name: 'Guardar cambios del elemento' }),
  ).toBeDisabled()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Cargar versión actual' }).click()
  await expect(name).toHaveValue('Cambio en otra pestaña')
})

test('persists columns, last view, diagram orientation and line style per project', async ({
  page,
}) => {
  await page.goto('/wbs')
  await tab(page, 'Diagrama').click()
  const direction = page.getByLabel('Orientación del diagrama')
  await direction.selectOption('horizontal')
  const lineStyle = page.getByLabel('Estilo de líneas')
  const edge = graph(page).locator('.react-flow__edge-path').first()
  await expect(edge).toHaveAttribute('d', /C/)
  await lineStyle.selectOption('straight')
  await expect(edge).toHaveAttribute('d', /H .* V .* H /)
  await direction.selectOption('vertical')
  await expect(edge).toHaveAttribute('d', /V .* H .* V /)
  await direction.selectOption('horizontal')
  await lineStyle.selectOption('curved')
  await expect(edge).toHaveAttribute('d', /C/)
  await lineStyle.selectOption('straight')
  await tab(page, 'Tabla').click()
  await page.getByText('Columnas', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Descripción', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Descripción', exact: true }).press('Escape')
  const description = table(page).getByRole('button', { name: 'Ordenar por Descripción' })
  await expect(description).toBeAttached()
  const resize = table(page).getByRole('separator', { name: 'Anchura de Código WBS' })
  await expect(resize).toHaveAttribute('aria-valuenow', '110')
  const bounds = (await resize.boundingBox())!
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 52, y, { steps: 8 })
  await page.mouse.up()
  await expect(resize).toHaveAttribute('aria-valuenow', '162')
  await resize.press('ArrowRight')
  await expect(resize).toHaveAttribute('aria-valuenow', '178')
  await page.reload()
  await expect(tab(page, 'Tabla')).toHaveAttribute('aria-selected', 'true')
  await expect(description).toBeAttached()
  await expect(resize).toHaveAttribute('aria-valuenow', '178')
  await tab(page, 'Diagrama').click()
  await expect(direction).toHaveValue('horizontal')
  await expect(lineStyle).toHaveValue('straight')
  await expect(edge).toHaveAttribute('d', /H .* V .* H /)
  await tab(page, 'Tabla').click()

  await page.getByRole('link', { name: 'Configuración' }).click()
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nombre del proyecto').fill('Otro proyecto')
  await dialog.getByRole('button', { name: 'Crear proyecto' }).click()
  await page.getByRole('link', { name: 'WBS', exact: true }).click()
  await expect(tab(page, 'Árbol')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: 'La estructura está vacía' })).toBeVisible()
  await tab(page, 'Diagrama').click()
  await expect(direction).toHaveValue('vertical')
  await expect(lineStyle).toHaveValue('curved')
  await expect(node(page, 'Proyecto Otro proyecto')).toBeVisible()
  await page.getByLabel('Proyecto activo').selectOption({ label: 'Proyecto de software' })
  await expect(tab(page, 'Tabla')).toHaveAttribute('aria-selected', 'true')
  await expect(resize).toHaveAttribute('aria-valuenow', '178')
})

test('renders a wide four-level V0.1.2 workspace and keeps its stored rows intact', async ({
  page,
}) => {
  const workspace = createDemoSeed()
  const base = workspace.items[0]!
  for (let index = 4; index < 112; index++) {
    let parentId: string | null = null
    for (let level = 1; level <= 4; level++) {
      const id = crypto.randomUUID()
      workspace.items.push({
        ...base,
        id,
        parent_id: parentId,
        position: level === 1 ? index : 0,
        version: 8,
        name: `Área ${index + 1} — nivel ${level}`,
        updated_at: '2026-12-03T21:00:00.000Z',
      })
      parentId = id
    }
  }
  const archived = workspace.items.find(({ name }) => name === 'Desarrollo de software')!
  archived.archived_at = archived.updated_at
  await seedWorkspace(page, workspace)
  await page.goto('/wbs')
  const count = workspace.items.length - 1
  await tab(page, 'Tabla').click()
  await expect(tableRows(page)).toHaveCount(count)
  const codes = await tableRows(page).locator('td:nth-child(2)').allTextContents()
  expect(codes.indexOf('99')).toBeLessThan(codes.indexOf('100'))
  expect(codes.slice(-4)).toEqual(['112', '112.01', '112.01.01', '112.01.01.01'])
  const scroll = page.getByRole('region', { name: 'Área desplazable de la tabla' })
  const header = table(page).getByRole('button', { name: 'Ordenar por Código WBS' })
  const headerY = (await header.boundingBox())!.y
  await scroll.evaluate((element) => {
    element.scrollTop = 2000
  })
  expect((await header.boundingBox())!.y).toBeCloseTo(headerY, 0)
  expect(await scroll.evaluate((element) => element.scrollWidth)).toBeGreaterThan(
    await scroll.evaluate((element) => element.clientWidth),
  )

  await tab(page, 'Diagrama').click()
  await expect(graph(page).locator('.react-flow__node')).toHaveCount(count + 1)
  await expect(graph(page).locator('.react-flow__edge')).toHaveCount(count)
  await search(page).fill('112.01.01.01')
  await expect(graph(page).locator('.react-flow__node')).toHaveCount(5)
  await expect(graph(page).getByTestId(`rf__node-${PROJECT_NODE_ID}`)).toBeAttached()
  const deep = node(page, '112.01.01.01 Área 112 — nivel 4')
  await deep.click()
  await expect(properties(page).getByRole('heading', { name: 'Área 112 — nivel 4' })).toBeVisible()
  await search(page).fill('')
  await page.getByRole('button', { name: /^Archivados/ }).click()
  await expect(node(page, '02 Desarrollo de software')).toBeVisible()
  await expect(graph(page).locator('.react-flow__node')).toHaveCount(2)
  await tab(page, 'Tabla').click()
  await expect(tableRow(page, 'Desarrollo de software')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    page.viewportSize()?.width,
  )
  expect(await readWorkspace(page)).toEqual(workspace)
})
