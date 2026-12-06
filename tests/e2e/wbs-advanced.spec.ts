import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { createDemoSeed } from '../../src/lib/demo/seed'
import { readWorkspace, seedWorkspace } from './wbs-workspace'

function row(page: Page, name: string) {
  return page.getByRole('treeitem', {
    name: new RegExp(`^[\\d.]+ ${name.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&')}$`),
  })
}

function panel(page: Page) {
  return page.getByRole('complementary', { name: 'Propiedades' })
}

async function openMenu(page: Page, name: string) {
  await row(page, name).click({ button: 'right' })
  return page.getByRole('menu', { name: 'Acciones del WBS' })
}

async function beginDrag(page: Page, name: string) {
  const grip = page.getByTitle(`Arrastrar ${name}`, { exact: true })
  await grip.hover()
  const bounds = (await grip.boundingBox())!
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 10, y, { steps: 5 })
  await expect(page.locator('.wbs-drag-preview')).toBeVisible()
}

async function hoverDrop(page: Page, target: Locator, position: 'before' | 'inside' | 'after') {
  const zone = target.locator(`[data-placement="${position}"]`)
  const bounds = (await zone.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { steps: 8 })
  await expect(zone).toHaveAttribute('data-over', 'true')
}

test('selects visible ranges, keeps shortcuts out of inputs, searches and opens the context menu with the keyboard', async ({
  page,
}) => {
  await page.goto('/wbs')
  await expect(page.getByText('v0.1.3', { exact: true })).toBeVisible()
  await expect(page.getByRole('treeitem')).toHaveCount(11)
  await page.getByRole('button', { name: 'Contraer todas las ramas' }).click()
  await row(page, 'Diseño de la solución').click()
  await row(page, 'Pruebas y validación').click({ modifiers: ['Shift'] })
  await expect(
    panel(page).getByRole('heading', { name: '3 elementos seleccionados' }),
  ).toBeVisible()
  await row(page, 'Desarrollo de software').click({ modifiers: ['Control'] })
  await expect(row(page, 'Desarrollo de software')).toHaveAttribute('aria-selected', 'false')
  await expect(
    panel(page).getByRole('heading', { name: '2 elementos seleccionados' }),
  ).toBeVisible()
  await row(page, 'Desarrollo de software').press('Control+a')
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(4)

  const search = page.getByRole('searchbox', { name: 'Buscar en WBS' })
  const term = 'RESTRICCIÓN'
  await search.fill(term)
  await search.press('Control+a')
  await expect(search).toHaveJSProperty('selectionEnd', term.length)
  await expect(page.getByText('1 coincidencia', { exact: true })).toBeVisible()
  await expect(page.getByRole('treeitem')).toHaveCount(4)
  await expect(row(page, 'Esquema de la base de datos')).toBeVisible()
  await expect(
    panel(page).getByRole('heading', { name: '4 elementos seleccionados' }),
  ).toBeVisible()
  await search.fill('01.01.02.01')
  await expect(row(page, 'Esquema de la base de datos')).toBeVisible()
  await search.fill('PROTOTÍPO')
  await expect(page.getByRole('treeitem')).toHaveCount(2)
  await expect(row(page, 'Prototipo de interfaz')).toBeVisible()
  await page.getByRole('button', { name: 'Limpiar búsqueda' }).click()
  await expect(page.getByRole('treeitem')).toHaveCount(4)
  await expect(row(page, 'Prototipo de interfaz')).toHaveCount(0)

  const operations = row(page, 'Desarrollo de software')
  await operations.press('Escape')
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(0)
  await operations.press('Shift+F10')
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(operations).toBeFocused()

  await openMenu(page, 'Desarrollo de software')
  await search.click()
  await expect(menu).toBeHidden()
  await openMenu(page, 'Diseño de la solución')
  await menu.getByRole('menuitem', { name: 'Expandir rama' }).click()
  await expect(row(page, 'Esquema de la base de datos')).toBeVisible()
  await openMenu(page, 'Diseño de la solución')
  await menu.getByRole('menuitem', { name: 'Contraer rama' }).click()
  await expect(row(page, 'Esquema de la base de datos')).toHaveCount(0)
  await openMenu(page, 'Desarrollo de software')
  await menu.getByRole('menuitem', { name: 'Cambiar nombre' }).click()
  const name = panel(page).getByRole('textbox', { name: 'Nombre', exact: true })
  await expect(name).toBeFocused()
  await expect(name).toHaveJSProperty('selectionEnd', 'Desarrollo de software'.length)
  await name.fill('Entornos abiertos')
  await name.press('Control+a')
  await name.press('Escape')
  await expect(operations).toHaveAttribute('aria-selected', 'true')
  await panel(page).getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(row(page, 'Entornos abiertos')).toBeVisible()

  await row(page, 'Entornos abiertos').press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Mover a otra rama' }).click()
  const move = page.getByRole('dialog', { name: 'Mover elemento' })
  await move
    .getByRole('combobox', { name: 'Destino' })
    .selectOption({ label: '01 · Diseño de la solución' })
  await move.getByRole('combobox', { name: 'Colocación' }).selectOption('before')
  await move.getByRole('button', { name: 'Mover', exact: true }).click()
  await expect(page.getByRole('treeitem', { name: '01 Entornos abiertos' })).toBeVisible()
})

test('reorders siblings and moves a branch by dropping inside a collapsed destination', async ({
  page,
}) => {
  await page.goto('/wbs')
  await beginDrag(page, 'Prototipo de interfaz')
  await hoverDrop(page, row(page, 'Arquitectura de la aplicación'), 'before')
  await page.mouse.up()
  await expect(page.getByRole('treeitem', { name: '01.01 Prototipo de interfaz' })).toBeVisible()
  await expect(
    page.getByRole('treeitem', { name: '01.02.02.01 Esquema de la base de datos' }),
  ).toBeVisible()

  await beginDrag(page, 'Requisitos funcionales')
  await hoverDrop(page, row(page, 'Prototipo de interfaz'), 'inside')
  await page.mouse.up()
  await expect(
    page.getByRole('treeitem', { name: '01.01.01 Requisitos funcionales' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Contraer Prototipo de interfaz' }).click()
  await expect(row(page, 'Requisitos funcionales')).toHaveCount(0)

  await beginDrag(page, 'Modelo de datos')
  await hoverDrop(page, row(page, 'Prototipo de interfaz'), 'inside')
  await expect(row(page, 'Prototipo de interfaz')).toHaveAttribute('aria-expanded', 'true')
  await page.mouse.up()
  await expect(
    page.getByRole('treeitem', { name: '01.01.02.01 Esquema de la base de datos' }),
  ).toBeVisible()

  await beginDrag(page, 'Modelo de datos')
  const ownChild = row(page, 'Esquema de la base de datos')
  await hoverDrop(page, ownChild, 'inside')
  await expect(ownChild.locator('[data-placement="inside"]')).toHaveAttribute(
    'data-invalid',
    'true',
  )
  await page.mouse.up()
  await expect(page.getByRole('alert')).toContainText('ella misma o un descendiente')

  await page.reload()
  await expect(
    page.getByRole('treeitem', { name: '01.01.02.02 Migraciones de base de datos' }),
  ).toBeVisible()
  const moved = (await readWorkspace(page)).items.find(({ name }) => name === 'Modelo de datos')!
  const seed = createDemoSeed().items.find(({ id }) => id === moved.id)!
  expect(moved.name).toBe(seed.name)
  expect(moved.parent_id).not.toBe(seed.parent_id)
})

test('duplicates, moves, archives and restores a collective selection without duplicating descendants twice', async ({
  page,
}) => {
  await page.goto('/wbs')
  await row(page, 'Arquitectura de la aplicación').click()
  await row(page, 'Modelo de datos').click({ modifiers: ['Control'] })
  await row(page, 'Desarrollo de software').click({ modifiers: ['Control'] })
  await expect(
    panel(page).getByRole('heading', { name: '3 elementos seleccionados' }),
  ).toBeVisible()
  await panel(page).getByRole('button', { name: 'Duplicar selección' }).click()
  await expect(
    panel(page).getByRole('heading', { name: '2 elementos seleccionados' }),
  ).toBeVisible()
  await expect(row(page, 'Esquema de la base de datos (copia)')).toHaveCount(1)

  await panel(page).getByRole('button', { name: 'Mover selección' }).click()
  const dialog = page.getByRole('dialog')
  await dialog
    .getByRole('combobox', { name: 'Destino' })
    .selectOption({ label: '03 · Pruebas y validación' })
  await expect(dialog.getByRole('button', { name: 'Mover', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Mover', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('treeitem', { name: '03.01 Arquitectura de la aplicación (copia)' }),
  ).toBeVisible()
  await expect(
    page.getByRole('treeitem', { name: '03.02 Desarrollo de software (copia)' }),
  ).toBeVisible()

  await panel(page).getByRole('button', { name: 'Archivar selección' }).click()
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(row(page, 'Arquitectura de la aplicación (copia)')).toBeVisible()
  await panel(page).getByRole('button', { name: 'Archivar selección' }).click()
  await dialog.getByRole('button', { name: 'Archivar ramas' }).click()
  await expect(page.getByRole('tree', { name: 'Árbol archivado' })).toBeVisible()
  const menu = await openMenu(page, 'Arquitectura de la aplicación (copia)')
  await menu.getByRole('menuitem', { name: 'Restaurar selección' }).click()
  await dialog.getByRole('button', { name: 'Restaurar ramas' }).click()
  await expect(page.getByRole('tree', { name: 'Árbol activo' })).toBeVisible()

  await page.reload()
  await expect(
    page.getByRole('treeitem', { name: '03.01.02.01 Esquema de la base de datos (copia)' }),
  ).toBeVisible()
  const { items } = await readWorkspace(page)
  const original = items.find(({ name }) => name === 'Esquema de la base de datos')!
  const copied = items.find(({ name }) => name === 'Esquema de la base de datos (copia)')!
  expect(copied.id).not.toBe(original.id)
  expect(copied.parent_id).not.toBe(original.parent_id)
  expect(copied.deliverable).toBe(original.deliverable)
  expect(new Set(items.map(({ id }) => id)).size).toBe(items.length)
})

test('rejects a stale collective archive from another tab without archiving any branch', async ({
  page,
  context,
}) => {
  await page.goto('/wbs')
  await row(page, 'Desarrollo de software').click()
  await row(page, 'Pruebas y validación').click({ modifiers: ['Control'] })
  await panel(page).getByRole('button', { name: 'Archivar selección' }).click()
  const peer = await context.newPage()
  await peer.goto('/wbs')
  await row(peer, 'Pruebas y validación').click()
  await panel(peer).getByLabel('Entregable').fill('Guardado en otra pestaña')
  await panel(peer).getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(panel(peer).getByText('Cambios guardados')).toBeVisible()

  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Archivar ramas' }).click()
  await expect(dialog.getByRole('alert')).toContainText('cambió en otra sesión')
  const { items, activity } = await readWorkspace(page)
  expect(items.every(({ archived_at }) => archived_at === null)).toBe(true)
  expect(activity.map(({ action }) => action)).toEqual(['updated'])
  expect(items.find(({ name }) => name === 'Pruebas y validación')?.deliverable).toBe(
    'Guardado en otra pestaña',
  )
})

test('opens a legacy IndexedDB workspace, autoscrolls and drops a branch at the root', async ({
  page,
}) => {
  const workspace = createDemoSeed()
  const legacyProject = workspace.projects[0]!
  legacyProject.name = 'FarmGame'
  const original = workspace.items.find(({ name }) => name === 'Prototipo de interfaz')!
  original.version = 8
  original.name = 'Ganadería'
  original.description = 'Guardado antes de la generalización'
  for (let index = 0; index < 24; index++) {
    workspace.items.push({
      ...original,
      id: crypto.randomUUID(),
      parent_id: null,
      position: 4 + index,
      name: `Elemento anterior ${index}`,
    })
  }
  await seedWorkspace(page, workspace)

  await page.goto('/wbs')
  const scroll = page.locator('.tree-scroll')
  await expect(page.getByRole('treeitem')).toHaveCount(35)
  await expect(page.getByLabel('Proyecto activo').locator('option:checked')).toHaveText(
    legacyProject.name,
  )
  expect(await readWorkspace(page)).toEqual(workspace)
  await beginDrag(page, original.name)
  const bounds = (await scroll.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 5, { steps: 12 })
  await expect.poll(() => scroll.evaluate((node) => node.scrollTop)).toBeGreaterThan(350)
  await expect
    .poll(() => scroll.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(24)
  const rootDrop = page.getByText('Soltar aquí para mover al final del nivel raíz')
  const target = (await rootDrop.boundingBox())!
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 5 })
  await expect(rootDrop).toHaveAttribute('data-over', 'true')
  await page.mouse.up()
  await expect(page.getByRole('treeitem', { name: `29 ${original.name}` })).toBeAttached()

  await page.reload()
  await expect(page.getByRole('treeitem')).toHaveCount(35)
  const saved = (await readWorkspace(page)).items.find(({ id }) => id === original.id)
  expect(saved).toMatchObject({
    id: original.id,
    version: 9,
    parent_id: null,
    description: original.description,
  })
})
