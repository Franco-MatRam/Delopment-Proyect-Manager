import { expect, test } from '@playwright/test'
import { emptyMilestone, emptyPhase } from '../../src/features/roadmap/model'
import type { RoadmapCommand } from '../../src/features/roadmap/model'
import {
  formatDocumentJson,
  makeProjectBackup,
  prepareImport,
  readImportSource,
} from '../../src/features/wbs/interchange'
import { createSupabaseRepository } from '../../src/lib/supabase/repository'
import { outsider, owner, supabaseTarget } from './environment'
import { api, signIn, signInToApi } from './helpers'

test('keeps a failed connected Roadmap draft, then saves it and reloads both views', async ({
  page,
}) => {
  const client = api()
  await signInToApi(client, owner)
  const repository = createSupabaseRepository(client)
  const projectId = crypto.randomUUID()
  await repository.createProject(projectId, { name: 'Roadmap QA ' + projectId, description: '' })
  await page.goto('/roadmap?project=' + projectId)
  await signIn(page)
  await page.getByRole('button', { name: 'Nuevo hito', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Propiedades del Roadmap' })
  const name = panel.getByRole('textbox', { name: 'Nombre', exact: true })
  const save = panel.getByRole('button', { name: 'Guardar', exact: true })
  await name.fill('Entrega sin fecha')
  await panel.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('in_progress')
  await panel.getByLabel('Avance (%)').fill('33')
  // Only the network error is simulated; Auth and all successful reads and saves are real.
  const mutationUrl = supabaseTarget.url + '/rest/v1/rpc/change_roadmap'
  await page.route(mutationUrl, (route) => route.abort())
  await save.click()
  await expect(panel.getByRole('alert')).toContainText('No se pudo conectar con Supabase')
  await expect(name).toHaveValue('Entrega sin fecha')
  await expect(page.getByText('Demostración local', { exact: true })).toHaveCount(0)
  expect((await repository.readRoadmap(projectId)).milestones).toEqual([])
  await page.unroute(mutationUrl)
  await save.click()
  await expect(page.getByRole('button', { name: 'Entrega sin fecha', exact: true })).toContainText(
    '33 %',
  )
  await page.reload()
  await page.getByRole('button', { name: 'Temporal', exact: true }).click()
  const milestone = page
    .getByRole('region', { name: 'Sin fecha asignada' })
    .getByRole('button', { name: 'Entrega sin fecha' })
  await milestone.click()
  await expect(panel.getByLabel('Avance (%)')).toHaveValue('33')
  expect((await repository.readRoadmap(projectId)).milestones).toHaveLength(1)
})

test('persists Roadmap links, audit and V2 recovery through Auth and PostgREST, with access isolation', async () => {
  const { url, key } = supabaseTarget
  const client = api()
  const session = await signInToApi(client, owner)
  const repository = createSupabaseRepository(client)
  const projectId = crypto.randomUUID()
  const project = { name: 'Roadmap QA ' + projectId, description: '' }
  await repository.createProject(projectId, project)
  const wbs = await repository.createItem({
    projectId,
    id: crypto.randomUUID(),
    parentId: null,
    name: 'Informe',
  })
  const phaseId = crypto.randomUUID()
  const phase = {
    kind: 'save',
    projectId,
    id: phaseId,
    entity: 'phase',
    expectedVersion: null,
    fields: { ...emptyPhase, name: 'Publicación', start_on: '2027-01-01', end_on: '2027-02-01' },
  } satisfies RoadmapCommand
  await repository.changeRoadmap(phase)
  const milestone = {
    kind: 'save',
    projectId,
    id: crypto.randomUUID(),
    entity: 'milestone',
    expectedVersion: null,
    fields: {
      ...emptyMilestone,
      phase_id: phaseId,
      name: 'Revisión',
      priority: 'high',
      status: 'blocked',
      wbs_item_ids: [wbs.id],
      references: [{ title: 'Anexo', type: 'link', url: 'https://example.test/anexo' }],
    },
  } satisfies RoadmapCommand
  await repository.changeRoadmap(milestone)
  await repository.changeRoadmap(milestone)
  const updated = await repository.changeRoadmap({
    ...milestone,
    expectedVersion: 1,
    fields: { ...milestone.fields, status: 'completed', progress: 100 },
  })
  expect(updated.milestones).toMatchObject([{ id: milestone.id, version: 2, progress: 100 }])
  await expect(
    repository.changeRoadmap({ ...milestone, expectedVersion: 1 }),
  ).rejects.toMatchObject({ code: 'conflict' })
  await repository.setArchived({
    projectId,
    itemId: wbs.id,
    expectedVersion: wbs.version,
    archived: true,
  })
  const snapshot = await repository.readProjectBackup(projectId)
  expect(snapshot.items[0]?.archived_at).not.toBeNull()
  expect(snapshot.roadmap.milestones).toMatchObject([{ id: milestone.id, wbs_item_ids: [wbs.id] }])
  const { events } = await repository.listRoadmapActivity({
    projectId,
    target: { entity: 'milestone', id: milestone.id },
  })
  expect(events.map(({ action }) => action)).toEqual(['updated', 'created'])
  expect(events[0]).toMatchObject({
    actor_id: session.user.id,
    previous_data: { progress: 0 },
    new_data: { progress: 100 },
  })

  const v2 = makeProjectBackup({
    project: snapshot.project,
    items: snapshot.items,
    references: snapshot.references,
    roadmap: snapshot.roadmap,
  })
  expect(v2.schemaVersion).toBe(2)
  const document = readImportSource(formatDocumentJson(v2), true).documents[0]!
  const request = prepareImport(
    document,
    crypto.randomUUID(),
    { kind: 'new', project: { name: project.name + ' (copia)', description: '' } },
    false,
  )
  await repository.importStructure(request)
  const copy = await repository.readProjectBackup(request.projectId)
  expect(copy.backlog).toEqual([])
  expect(copy.roadmap.milestones[0]).toMatchObject({
    phase_id: copy.roadmap.phases[0]?.id,
    wbs_item_ids: [copy.items[0]!.id],
  })
  expect(copy.roadmap.milestones[0]?.id).not.toBe(milestone.id)
  expect(await repository.readProjectBackup(projectId)).toEqual(snapshot)

  const otherClient = api()
  const otherSession = await signInToApi(otherClient, outsider)
  const other = createSupabaseRepository(otherClient)
  await expect(other.readRoadmap(projectId)).rejects.toMatchObject({ code: 'forbidden' })
  await expect(other.listRoadmapActivity({ projectId })).rejects.toMatchObject({
    code: 'forbidden',
  })
  await expect(other.changeRoadmap({ ...phase, id: crypto.randomUUID() })).rejects.toMatchObject({
    code: 'forbidden',
  })
  await expect(createSupabaseRepository(api()).readRoadmap(projectId)).rejects.toMatchObject({
    code: 'forbidden',
  })

  for (const table of ['roadmap_entries', 'roadmap_wbs_links', 'roadmap_activity']) {
    const endpoint = new URL('/rest/v1/' + table, url)
    endpoint.searchParams.set('project_id', 'eq.' + projectId)
    const hidden = await fetch(endpoint, {
      headers: { apikey: key, Authorization: 'Bearer ' + otherSession.access_token },
    })
    expect(hidden.ok).toBe(true)
    expect(await hidden.json()).toEqual([])
    const denied = await fetch(endpoint, {
      method: 'DELETE',
      headers: { apikey: key, Authorization: 'Bearer ' + session.access_token },
    })
    expect(denied.status).toBe(403)
  }
  expect(await repository.readProjectBackup(projectId)).toEqual(snapshot)
})
