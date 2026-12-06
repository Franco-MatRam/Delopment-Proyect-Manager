import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { makeBacklogCsv } from '../src/features/backlog/csv'
import { emptyTask, taskSchema } from '../src/features/backlog/model'
import type { BacklogTask } from '../src/features/backlog/model'
import { emptyFilters, filterTasks } from '../src/features/backlog/views'
import { prepareImport, readImportSource } from '../src/features/wbs/interchange'

const id = (): string => crypto.randomUUID()
const projectId = id()
const author = id()
const wbs = id()
const milestone = id()
const now = '2026-12-06T00:00:00.000Z'
function task(index: number, patch: Partial<BacklogTask> = {}) {
  return taskSchema.parse({
    ...emptyTask,
    id: id(),
    project_id: projectId,
    created_by: author,
    archived_at: null,
    archived_by: null,
    position: index,
    task_number: index + 1,
    name: 'Prueba ' + index,
    created_at: now,
    updated_at: now,
    version: 1,
    ...patch,
  })
}

it('searches accent-insensitively across ID, name and description and combines every filter', () => {
  const exact = task(10, {
    name: 'Diseño',
    description: 'Borrador',
    milestone_id: milestone,
    wbs_item_ids: [wbs],
    assignee_id: author,
    priority: 'high',
    status: 'todo',
    type: 'improvement',
  })
  const tasks = [
    exact,
    task(8, { ...exact, id: id(), task_number: 9, position: 8, status: 'in_review' }),
    task(9, { ...exact, id: id(), task_number: 10, position: 9, archived_at: now }),
  ]
  const filters = {
    ...emptyFilters,
    query: 'diseno borrador bl-11',
    milestone,
    wbs,
    assignee: author,
    priority: 'high',
    status: 'todo',
    type: 'improvement',
  } as const
  expect(filterTasks(tasks, filters, null)).toEqual([exact])
  expect(filterTasks(tasks, { ...filters, query: '', visibility: 'archived' }, null)).toEqual([
    tasks[2],
  ])
  expect(
    filterTasks(tasks, { ...filters, query: '', visibility: 'all', assignee: 'unassigned' }, null),
  ).toEqual([])
  expect(
    filterTasks(
      tasks,
      { ...emptyFilters, visibility: 'all' },
      { column: 'task_number', descending: true },
    ).map(({ task_number }) => task_number),
  ).toEqual([11, 10, 9])
  expect(tasks[0]?.position).toBe(10)
})

it('exports archived and active tasks with quoted cells and safe spreadsheet text', () => {
  const csv = makeBacklogCsv({
    tasks: [
      task(1, { name: ' +1', description: 'Con "comillas",\n salto', archived_at: now }),
      task(2),
    ],
    members: [],
  })
  expect(csv).toMatch(/^\uFEFF"Identificador"/)
  expect(csv).toContain('"BL-2","\'+1","Con ""comillas"",\n salto"')
  expect(csv).toContain('"BL-3"')
  expect(csv).toContain(now)
})

it('keeps the example optional, remaps both kinds of links, and strips supplied account fields', async () => {
  const raw = JSON.parse(
    await readFile(new URL('../docs/examples/software-project.json', import.meta.url), 'utf8'),
  )
  raw.backlog[0].assignee_id = author
  raw.backlog[0].created_by = author
  const { documents, errors } = readImportSource(JSON.stringify(raw), true)
  expect(errors).toEqual([])
  const document = documents[0]!
  const copy = prepareImport(document, id(), { kind: 'new', project: document.project }, false)
  expect(copy.roadmap?.milestones.some(({ id }) => id === copy.backlog?.[0]?.milestone_id)).toBe(
    true,
  )
  expect(copy.items.some(({ id }) => id === copy.backlog?.[0]?.wbs_item_ids[0])).toBe(true)
  expect(copy.backlog?.[0]?.id).not.toBe(raw.backlog[0].id)
  expect(JSON.stringify(copy)).not.toContain(author)
  const invalid = { ...raw, backlog: [...raw.backlog, { ...raw.backlog[0], id: id() }] }
  expect(readImportSource(JSON.stringify(invalid), true).errors).not.toEqual([])
})
