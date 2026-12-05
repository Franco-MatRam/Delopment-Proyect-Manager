import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createDemoSeed } from '../../src/lib/demo/seed'
import { readWorkspace, seedWorkspace } from './wbs-workspace'

const treeItem = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const menu = (page: Page) => page.getByRole('menu', { name: 'Acciones del WBS' })
const confirmation = (page: Page) =>
  dialog(page).getByRole('textbox', { name: /^Escribe el nombre exacto/ })

async function treeAction(page: Page, name: string, action: string) {
  await treeItem(page, name).press('Shift+F10')
  await menu(page).getByRole('menuitem', { name: action, exact: true }).click()
}

test('deletes an archived branch, preserves sibling codes and syncs all views after reload', async ({
  page,
}) => {
  const seed = createDemoSeed()
  const [inside, outside] = [seed.items[4]!, seed.items[8]!]
  for (const item of [inside, outside]) {
    seed.references.push({
      id: crypto.randomUUID(),
      wbs_item_id: item.id,
      title: 'Guía',
      type: 'document',
      url: 'https://example.test/guia',
      created_by: item.created_by,
      created_at: item.created_at,
      updated_at: item.updated_at,
    })
  }
  await seedWorkspace(page, seed)
  await page.goto('/wbs')

  const root = '01 Diseño de la solución'
  await treeItem(page, root).press('Shift+F10')
  await expect(menu(page).getByRole('menuitem', { name: 'Eliminar permanentemente' })).toHaveCount(
    0,
  )
  await menu(page).getByRole('menuitem', { name: 'Archivar', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Archivar rama', exact: true }).click()
  await expect(treeItem(page, '01.01 Arquitectura de la aplicación')).toBeVisible()
  await treeAction(page, root, 'Eliminar permanentemente')
  await expect(
    dialog(page).getByText('«Diseño de la solución» (01). Total: 8 elementos.'),
  ).toBeVisible()
  await expect(dialog(page).getByRole('button', { name: 'Cancelar' })).toBeFocused()
  const deleteButton = dialog(page).getByRole('button', { name: 'Eliminar permanentemente' })
  await expect(deleteButton).toBeDisabled()
  await confirmation(page).fill('Arquitectura de la aplicación')
  await expect(deleteButton).toBeDisabled()
  await confirmation(page).fill('diseño de la solución')
  await expect(deleteButton).toBeDisabled()
  await confirmation(page).fill('Diseño de la solución')
  await expect(deleteButton).toBeEnabled()
  await dialog(page).getByRole('button', { name: 'Cancelar' }).click()
  expect((await readWorkspace(page)).items).toHaveLength(11)

  await page.getByRole('tab', { name: 'Diagrama' }).click()
  const diagramNode = page.getByRole('group', { name: root, exact: true })
  await diagramNode.press('Shift+F10')
  await menu(page).getByRole('menuitem', { name: 'Eliminar permanentemente', exact: true }).click()
  await expect(confirmation(page)).toHaveValue('')
  await confirmation(page).fill('Diseño de la solución')
  await deleteButton.click()
  await expect(dialog(page)).toBeHidden()
  await expect(diagramNode).toHaveCount(0)
  await page.getByRole('tab', { name: 'Tabla' }).click()
  await expect(
    page.getByRole('button', { name: 'Diseño de la solución', exact: true }),
  ).toHaveCount(0)
  await page.getByRole('tab', { name: 'Árbol' }).click()
  await expect(page.getByRole('treeitem')).toHaveCount(0)

  const saved = await readWorkspace(page)
  expect(saved.items).toEqual(seed.items.slice(8))
  expect(saved.references).toEqual([seed.references[1]])
  expect(saved.activity.filter(({ action }) => action === 'deleted')).toHaveLength(8)

  await page.getByRole('button', { name: /^Activos/ }).click()
  await expect(treeItem(page, '02 Desarrollo de software')).toBeVisible()
  const last = '04 Salida a producción'
  await treeAction(page, last, 'Archivar')
  await dialog(page).getByRole('button', { name: 'Archivar rama', exact: true }).click()
  await treeAction(page, last, 'Eliminar permanentemente')
  await confirmation(page).fill('Salida a producción')
  await dialog(page).getByRole('button', { name: 'Eliminar permanentemente' }).click()
  await expect(dialog(page)).toBeHidden()

  await page.reload()
  await page.getByRole('button', { name: 'Nuevo elemento' }).click()
  await dialog(page).getByRole('textbox', { name: 'Nombre' }).fill('Nuevo tras eliminar')
  await dialog(page).getByRole('button', { name: 'Crear elemento' }).click()
  await expect(treeItem(page, '05 Nuevo tras eliminar')).toBeVisible()
  await expect(treeItem(page, '02 Desarrollo de software')).toBeVisible()
  await expect(treeItem(page, last)).toHaveCount(0)
})

test('rejects a confirmation when the branch was restored in another tab', async ({
  page,
  context,
}) => {
  const name = '02 Desarrollo de software'
  await page.goto('/wbs')
  await treeAction(page, name, 'Archivar')
  await dialog(page).getByRole('button', { name: 'Archivar rama', exact: true }).click()
  await treeAction(page, name, 'Eliminar permanentemente')

  const peer = await context.newPage()
  await peer.goto('/wbs')
  await peer.getByRole('button', { name: /^Archivados/ }).click()
  await treeAction(peer, name, 'Restaurar')
  await dialog(peer).getByRole('button', { name: 'Restaurar rama', exact: true }).click()
  await expect(treeItem(peer, name)).toBeVisible()
  await confirmation(page).fill('Desarrollo de software')
  await dialog(page).getByRole('button', { name: 'Eliminar permanentemente' }).click()
  await expect(dialog(page).getByRole('alert')).toContainText(
    'Solo puedes eliminar permanentemente elementos archivados',
  )
  expect((await readWorkspace(page)).activity.filter(({ action }) => action === 'deleted')).toEqual(
    [],
  )
})
