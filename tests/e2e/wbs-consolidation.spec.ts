import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Download, Page } from '@playwright/test'
import { createDemoSeed } from '../../src/lib/demo/seed'
import { readWorkspace, seedWorkspace, wbsOnlySeed } from './wbs-workspace'

const demoFile = new URL('../fixtures/wbs-partial-v1.json', import.meta.url)

function row(page: Page, name: string) {
  return page.getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })
}
function panel(page: Page) {
  return page.getByRole('complementary', { name: 'Propiedades' })
}

async function menu(page: Page, name: string) {
  await row(page, name).press('Shift+F10')
  return page.getByRole('menu', { name: 'Acciones del WBS' })
}
async function downloadBytes(download: Download) {
  return readFile(await download.path())
}

test('edits safe references in a legacy workspace and keeps them through move, copy, archive and reload', async ({
  page,
}) => {
  const { formatVersion, projects, items } = createDemoSeed()
  await seedWorkspace(page, { formatVersion, projects, items })
  await page.goto('/wbs')
  await row(page, 'Prototipo de interfaz').click()
  await panel(page).getByText('Referencias', { exact: true }).click()
  await panel(page).getByRole('button', { name: 'Añadir referencia' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Título de la referencia').fill('Manual local')
  const type = dialog.getByLabel('Tipo de referencia')
  await expect(type.locator('option[value="gameplay"]')).toHaveCount(0)
  await type.selectOption('technical')
  await dialog.getByLabel('URL', { exact: true }).fill('javascript:alert(1)')
  await dialog.getByRole('button', { name: 'Guardar referencia' }).click()
  await expect(dialog.getByRole('alert')).toContainText('HTTP o HTTPS')
  expect((await readWorkspace(page)).items).toEqual(items)
  await dialog.getByLabel('URL', { exact: true }).fill('https://example.com/manual')
  await dialog.getByRole('button', { name: 'Guardar referencia' }).click()
  await expect(dialog).toBeHidden()
  const link = panel(page).getByRole('link', { name: 'Manual local' })
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(panel(page).getByText('Documentación técnica', { exact: true })).toBeVisible()

  await panel(page).getByRole('button', { name: 'Editar referencia: Manual local' }).click()
  await dialog.getByLabel('Título de la referencia').fill('Manual revisado')
  await type.selectOption({ label: 'Personalizado…' })
  await dialog.getByLabel('Categoría personalizada').fill('  Guía de instalaciones  ')
  await dialog.getByRole('button', { name: 'Guardar referencia' }).click()
  await expect(panel(page).getByRole('link', { name: 'Manual revisado' })).toBeVisible()
  await expect(panel(page).getByText('Guía de instalaciones', { exact: true })).toBeVisible()

  await (
    await menu(page, 'Prototipo de interfaz')
  )
    .getByRole('menuitem', { name: 'Mover a otra rama' })
    .click()
  await dialog
    .getByRole('combobox', { name: 'Destino' })
    .selectOption({ label: '02 · Desarrollo de software' })
  await dialog.getByRole('button', { name: 'Mover', exact: true }).click()
  await expect(dialog).toBeHidden()
  await (
    await menu(page, 'Prototipo de interfaz')
  )
    .getByRole('menuitem', { name: 'Duplicar', exact: true })
    .click()
  await expect(row(page, 'Prototipo de interfaz (copia)')).toBeVisible()
  const copied = await readWorkspace(page)
  const original = items.find(({ name }) => name === 'Prototipo de interfaz')!
  const clone = copied.items.find(({ name }) => name === 'Prototipo de interfaz (copia)')!
  expect(copied.references).toHaveLength(2)
  expect(copied.references.map(({ type }) => type)).toEqual([
    'custom:Guía de instalaciones',
    'custom:Guía de instalaciones',
  ])
  expect(copied.references.map(({ wbs_item_id }) => wbs_item_id)).toEqual([original.id, clone.id])
  expect(new Set(copied.references.map(({ id }) => id)).size).toBe(2)
  expect(copied.items.find(({ id }) => id === original.id)?.parent_id).not.toBe(original.parent_id)

  await (
    await menu(page, 'Prototipo de interfaz')
  )
    .getByRole('menuitem', { name: 'Archivar', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'Archivar rama', exact: true }).click()
  await expect(page.getByRole('tree', { name: 'Árbol archivado' })).toBeVisible()
  await (
    await menu(page, 'Prototipo de interfaz')
  )
    .getByRole('menuitem', { name: 'Restaurar', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'Restaurar rama', exact: true }).click()
  await expect(page.getByRole('tree', { name: 'Árbol activo' })).toBeVisible()

  await page.reload()
  await row(page, 'Prototipo de interfaz').click()
  await panel(page).getByText('Referencias', { exact: true }).click()
  await expect(panel(page).getByRole('link', { name: 'Manual revisado' })).toHaveAttribute(
    'href',
    'https://example.com/manual',
  )
  await panel(page).getByRole('button', { name: 'Editar referencia: Manual revisado' }).click()
  await expect(dialog.getByLabel('Categoría personalizada')).toHaveValue('Guía de instalaciones')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await panel(page).getByRole('button', { name: 'Eliminar referencia: Manual revisado' }).click()
  await expect(dialog.getByText(/Se eliminará el enlace/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Eliminar enlace' }).click()
  await expect(panel(page).getByText('Sin referencias.')).toBeVisible()
  expect((await readWorkspace(page)).references).toEqual([
    expect.objectContaining({ wbs_item_id: clone.id }),
  ])

  await panel(page).getByRole('button', { name: 'Historial del elemento' }).click()
  await dialog.getByLabel('Tipo de cambio').selectOption('reference_updated')
  await dialog.getByLabel('Periodo').selectOption('7')
  await expect(dialog.getByText('Referencia editada', { exact: true }).last()).toBeVisible()
  await dialog.getByText('Ver cambios', { exact: true }).click()
  await expect(dialog.locator('.history-values')).toContainText('Anterior Manual local')
  await expect(dialog.locator('.history-values')).toContainText('Posterior Manual revisado')
  await expect(dialog.locator('.history-values')).toContainText('Posterior Guía de instalaciones')
  await expect(dialog.getByText('Por Usuario local', { exact: true })).toBeVisible()
  await dialog.getByLabel('Tipo de cambio').selectOption('reference_deleted')
  await expect(dialog.getByText('Referencia eliminada', { exact: true }).last()).toBeVisible()
  const { activity } = await readWorkspace(page)
  expect(
    activity.filter(({ item_id }) => item_id === original.id).map(({ action }) => action),
  ).toEqual([
    'reference_created',
    'reference_updated',
    'moved',
    'archived',
    'restored',
    'reference_deleted',
  ])
  expect(
    activity.filter(({ item_id }) => item_id === clone.id).map(({ action }) => action),
  ).toEqual(['duplicated', 'reference_created'])
})

test('blocks invalid JSON, previews a branch import and refreshes the tree, diagram and filtered CSV', async ({
  page,
}) => {
  const bytes = await readFile(demoFile)
  await page.goto('/wbs')
  await row(page, 'Desarrollo de software').click()
  const importButton = page.getByRole('button', { name: 'Importar WBS' })
  await importButton.click()
  const dialog = page.getByRole('dialog', { name: 'Importar WBS' })
  const source = JSON.parse(bytes.toString('utf8'))
  source.items[0].parent_id = source.items[1].id
  const file = dialog.getByLabel('Archivo JSON')
  await file.setInputFiles({
    name: 'invalido.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(source)),
  })
  await expect(dialog.getByRole('alert')).toContainText('ciclo')
  await expect(dialog.getByRole('button', { name: 'Revisar importación' })).toBeDisabled()
  expect((await readWorkspace(page)).items).toHaveLength(11)
  await file.setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: bytes })
  await expect(dialog.getByRole('heading', { name: 'Vista previa' })).toBeVisible()
  await expect(dialog.getByText('Nivel 1: 1 · Nivel 2: 2 · Nivel 3: 0 · Nivel 4: 0')).toBeVisible()
  await dialog.getByText('Ver estructura del archivo', { exact: true }).click()
  await expect(dialog.getByText('Verificar creación de registros', { exact: true })).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Destino', exact: true }).selectOption('branch')
  await dialog.getByRole('button', { name: 'Revisar importación' }).click()
  expect((await readWorkspace(page)).items).toHaveLength(11)
  await expect(
    dialog.getByText(/Proyecto de software \/ 02 · Desarrollo de software/),
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Importar ahora' }).click()
  await expect(dialog.getByRole('status')).toContainText('3 elementos y 1 referencia')
  await dialog.getByRole('button', { name: 'Terminar' }).click()
  await expect(page.getByRole('treeitem', { name: '02.01 Prueba funcional' })).toBeVisible()
  await expect(row(page, 'Propuesta anterior')).toHaveCount(0)
  const workspace = await readWorkspace(page)
  const importedRoot = workspace.items.find(({ name }) => name === 'Prueba funcional')!
  expect(importedRoot.parent_id).toBe(
    workspace.items.find(({ name }) => name === 'Desarrollo de software')?.id,
  )
  expect(importedRoot.id).not.toBe(source.items[0].id)
  expect(workspace.references[0]?.wbs_item_id).toBe(
    workspace.items.find(({ name }) => name === 'Verificar creación de registros')?.id,
  )
  expect(workspace.references[0]?.type).toBe('custom:Guía de pruebas')
  expect(workspace.activity.filter(({ action }) => action === 'imported')).toHaveLength(4)

  await page.getByRole('tab', { name: 'Diagrama' }).click()
  await expect(
    page.getByRole('group', { name: '02.01.01 Verificar creación de registros' }),
  ).toBeVisible()
  await page.getByRole('tab', { name: 'Tabla' }).click()
  await page
    .getByRole('searchbox', { name: 'Buscar en WBS' })
    .fill('Verificar creación de registros')
  const table = page.getByRole('table')
  await expect(
    table.getByRole('button', { name: 'Verificar creación de registros', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Exportar WBS' }).click()
  const exporting = page.getByRole('dialog', { name: 'Exportar WBS' })
  await exporting.getByRole('combobox', { name: 'Formato', exact: true }).selectOption('csv')
  await exporting.getByRole('combobox', { name: 'Qué exportar' }).selectOption('filtered')
  const downloaded = page.waitForEvent('download')
  await exporting.getByRole('button', { name: 'Descargar CSV' }).click()
  const csv = (await downloadBytes(await downloaded)).toString('utf8')
  expect(csv.charCodeAt(0)).toBe(0xfeff)
  expect(csv).toContain(
    '"02.01.01","Verificar creación de registros","3","02.01","Prueba funcional"',
  )
  expect(csv).toContain(
    '"Desarrollo de software / Prueba funcional / Verificar creación de registros"',
  )
  expect(csv).not.toContain('"Prototipo de interfaz"')

  await page.getByRole('button', { name: 'Actividad del proyecto' }).click()
  const history = page.getByRole('dialog', { name: 'Historial del WBS' })
  await history.getByLabel('Tipo de cambio').selectOption('imported')
  await expect(history.locator('.wbs-history > li')).toHaveCount(4)
})

test('exports selected branches without duplicates and recovers a project without overwriting existing IDs', async ({
  page,
}) => {
  const seed = wbsOnlySeed()
  const linked = seed.items.find(({ name }) => name === 'Esquema de la base de datos')!
  const hidden = seed.items.find(({ name }) => name === 'Migraciones de base de datos')!
  hidden.archived_at = hidden.created_at
  const reference = {
    id: crypto.randomUUID(),
    wbs_item_id: linked.id,
    created_by: linked.created_by,
    created_at: linked.created_at,
    updated_at: linked.updated_at,
    title: 'Guía de accesibilidad',
    type: 'gameplay' as const, // Existing references retain their original interchange value.
    url: 'https://example.com/accesibilidad',
  }
  seed.references.push(reference)
  await seedWorkspace(page, seed)
  await page.goto('/wbs')
  await row(page, 'Arquitectura de la aplicación').click()
  await row(page, 'Modelo de datos').click({ modifiers: ['Control'] })
  await row(page, 'Desarrollo de software').click({ modifiers: ['Control'] })
  const context = await menu(page, 'Arquitectura de la aplicación')
  await context.getByRole('menuitem', { name: 'Exportar ramas seleccionadas' }).click()
  const exported = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar JSON', exact: true }).click()
  const partial = JSON.parse((await downloadBytes(await exported)).toString('utf8'))
  expect(partial.format).toBe('fpm-wbs')
  expect(partial.items).toHaveLength(6)
  expect(partial.references).toEqual([
    expect.objectContaining({ wbs_item_id: linked.id, type: reference.type }),
  ])
  expect(
    partial.items.filter(({ parent_id }: { parent_id: string | null }) => !parent_id),
  ).toHaveLength(2)

  await page.getByRole('link', { name: 'Configuración', exact: true }).click()
  const backedUp = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar copia del proyecto' }).click()
  const backupData = await downloadBytes(await backedUp)
  const backup = JSON.parse(backupData.toString('utf8'))
  expect(backup).toMatchObject({
    format: 'fpm-project-backup',
    schemaVersion: 3,
    roadmap: { phases: [], milestones: [] },
    backlog: [],
  })
  expect(backup.items).toHaveLength(11)
  expect(backupData.toString('utf8')).not.toMatch(/created_by|actor_id|"role"/)
  await page.getByRole('button', { name: 'Recuperar copia' }).click()
  const restore = page.getByRole('dialog', { name: 'Recuperar copia del proyecto' })
  await restore.getByLabel('Archivo JSON').setInputFiles({
    name: 'copia.json',
    mimeType: 'application/json',
    buffer: backupData,
  })
  await restore.getByLabel('Nombre del nuevo proyecto').fill('Proyecto de software recuperado')
  await restore.getByLabel('Conservar UUID', { exact: false }).check()
  await restore.getByRole('button', { name: 'Revisar importación' }).click()
  await restore.getByRole('button', { name: 'Restaurar ahora' }).click()
  await expect(restore.getByRole('alert')).toContainText('no se reemplazó ningún dato')
  expect((await readWorkspace(page)).projects).toHaveLength(1)
  await restore.getByRole('button', { name: 'Volver a la vista previa' }).click()
  await restore.getByLabel('Conservar UUID', { exact: false }).uncheck()
  await restore.getByRole('button', { name: 'Revisar importación' }).click()
  await restore.getByRole('button', { name: 'Restaurar ahora' }).click()
  await expect(restore.getByRole('status')).toContainText('Proyecto de software recuperado')
  await restore.getByRole('button', { name: 'Abrir proyecto' }).click()
  await expect(page.getByLabel('Nombre del proyecto', { exact: true })).toHaveValue(
    'Proyecto de software recuperado',
  )
  const recovered = await readWorkspace(page)
  expect(recovered.projects).toHaveLength(2)
  expect(recovered.items).toHaveLength(22)
  expect(new Set(recovered.items.map(({ id }) => id)).size).toBe(22)
  const copyProject = recovered.projects.find(
    ({ name }) => name === 'Proyecto de software recuperado',
  )!
  const copyOfLinked = recovered.items.find(
    ({ project_id, name }) => project_id === copyProject.id && name === linked.name,
  )
  expect(recovered.references).toHaveLength(2)
  expect(recovered.references[1]).toMatchObject({
    wbs_item_id: copyOfLinked?.id,
    type: reference.type,
    url: reference.url,
  })
  expect(recovered.references[1]?.id).not.toBe(reference.id)
  expect(
    recovered.items.find(
      ({ project_id, name }) => project_id === copyProject.id && name === hidden.name,
    )?.archived_at,
  ).toBe(hidden.archived_at)
  await page.getByRole('link', { name: 'WBS', exact: true }).click()
  await expect(page.getByRole('treeitem')).toHaveCount(10)
})

test('imports the full software template from an empty workspace', async ({ page }) => {
  await seedWorkspace(page, { formatVersion: 1, projects: [], items: [] })
  await page.goto('/wbs')
  await page.getByRole('button', { name: 'Importar WBS' }).click()
  const dialog = page.getByRole('dialog', { name: 'Importar WBS' })
  await dialog.getByLabel('Archivo JSON').setInputFiles({
    name: 'software-project.json',
    mimeType: 'application/json',
    buffer: await readFile(new URL('../../docs/examples/software-project.json', import.meta.url)),
  })
  await dialog.getByRole('button', { name: 'Revisar importación' }).click()
  await dialog.getByRole('button', { name: 'Importar ahora' }).click()
  await expect(dialog.getByRole('status')).toContainText('11 elementos y 0 referencias')
  await dialog.getByRole('button', { name: 'Abrir proyecto' }).click()
  await expect(page.getByRole('treeitem', { name: '01 Diseño de la solución' })).toBeVisible()
  await expect(page.getByRole('treeitem', { name: '04 Salida a producción' })).toBeVisible()
  expect((await readWorkspace(page)).projects).toHaveLength(1)
})
