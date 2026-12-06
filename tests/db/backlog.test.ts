import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { backlogActivityPageSchema } from '../../src/features/backlog/activity'
import {
  backlogSnapshotSchema,
  emptyTask,
  taskFields,
  taskRevision,
  taskSchema,
} from '../../src/features/backlog/model'
import type { BacklogCommand, TaskFields } from '../../src/features/backlog/model'
import { emptyMilestone, emptyPhase } from '../../src/features/roadmap/model'
import {
  makeProjectBackup,
  prepareImport,
  projectBackupSnapshotSchema,
} from '../../src/features/wbs/interchange'
import { itemSchema } from '../../src/features/wbs/model'

const db = new PGlite()
const id = (): string => crypto.randomUUID()
const owner = id()
const editor = id()
const viewer = id()
const outsider = id()
const project = id()
const other = id()
const backlogMigration = '20261206000100_project_backlog.sql'

async function asUser(user: string, role = 'authenticated') {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec(role === 'anon' ? 'set role anon' : 'set role authenticated')
}
const admin = () => db.exec('reset role; reset request.jwt.claim.sub')

async function rpc(name: string, args: unknown[]) {
  const placeholders = args.map((_, index) => '$' + (index + 1)).join(',')
  const { rows } = await db.query<{ result: unknown }>(
    `select public.${name}(${placeholders}) as result`,
    args,
  )
  return rows[0]?.result
}

function createProject(projectId: string) {
  return rpc('create_workspace_project', [projectId, 'Proyecto QA', ''])
}

async function snapshot(projectId = project) {
  return backlogSnapshotSchema.parse(await rpc('read_backlog', [projectId]))
}

async function change(
  command:
    | Omit<Extract<BacklogCommand, { kind: 'save' }>, 'projectId'>
    | Omit<Extract<BacklogCommand, { kind: 'duplicate' }>, 'projectId'>
    | Omit<Extract<BacklogCommand, { kind: 'reorder' }>, 'projectId'>
    | Omit<Extract<BacklogCommand, { kind: 'bulk' }>, 'projectId'>,
  projectId = project,
) {
  const rows = await rpc('change_backlog', [projectId, JSON.stringify(command)])
  return taskSchema.array().parse(rows)
}

function add(name: string, fields: Partial<TaskFields> = {}) {
  return change({
    kind: 'save',
    id: id(),
    expectedVersion: null,
    fields: { ...emptyTask, name, ...fields },
  })
}

async function activity(taskId: string, projectId = project) {
  return backlogActivityPageSchema.parse(
    await rpc('list_backlog_activity', [projectId, taskId, null, null]),
  ).events
}

async function wbs(projectId = project, parentId: string | null = null) {
  return itemSchema.parse(await rpc('create_wbs_item', [projectId, id(), parentId, 'Alcance QA']))
}

async function roadmapEntry(projectId = project, entity: 'phase' | 'milestone' = 'milestone') {
  const entryId = id()
  const fields = entity === 'phase' ? emptyPhase : emptyMilestone
  await rpc('change_roadmap', [
    projectId,
    JSON.stringify({
      kind: 'save',
      entity,
      id: entryId,
      expectedVersion: null,
      fields: { ...fields, name: 'Plan QA' },
    }),
  ])
  return entryId
}

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    create schema realtime;
    create table realtime.messages (extension text);
    alter table realtime.messages enable row level security;
    create function realtime.topic() returns text language sql stable as $$ select null::text $$;
    create table realtime.test_signals (event text, topic text);
    create function realtime.send(jsonb, text, text, boolean) returns void language sql as
      $$ insert into realtime.test_signals values ($2, $3) $$;
  `)
  for (const [user, email] of [
    [owner, 'owner@example.test'],
    [editor, 'editor@example.test'],
    [viewer, 'viewer@example.test'],
    [outsider, 'other@example.test'],
  ])
    await db.query('insert into auth.users values ($1, $2)', [user, email])
  const migrations = new URL('../../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()) {
    if (file === backlogMigration) {
      // Upgrade a populated v0.1.2 database, including Realtime.
      await asUser(owner)
      await createProject(project)
      await wbs()
      await roadmapEntry()
      await asUser(outsider)
      await createProject(other)
      await wbs(other)
      await roadmapEntry(other)
      await admin()
      await db.query(
        "insert into public.project_members(project_id,user_id,role) values ($1,$2,'editor'),($1,$3,'viewer')",
        [project, editor, viewer],
      )
    }
    await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  }
}, 30000)
afterAll(() => db.close())

it('starts empty on upgraded projects, assigns stable independent IDs and retries creates and copies', async () => {
  await asUser(owner)
  const initial = await snapshot()
  expect(initial.tasks).toEqual([])
  expect(initial.members.map(({ id }) => id)).toEqual(
    expect.arrayContaining([owner, editor, viewer]),
  )
  const original = {
    kind: 'save',
    id: id(),
    expectedVersion: null,
    fields: {
      ...emptyTask,
      name: ' Diseño ',
      assignee_id: editor,
      estimated_hours: 3.75,
      due_on: '2026-12-10',
    },
  } as const
  const [task] = await change(original)
  expect(task).toMatchObject({
    name: 'Diseño',
    task_number: 1,
    version: 1,
    created_by: owner,
    assignee_id: editor,
  })
  expect(await change(original)).toEqual([task])
  const [edited] = await change({
    ...original,
    expectedVersion: 1,
    fields: { ...original.fields, status: 'in_review', priority: 'critical' },
  })
  expect(edited).toMatchObject({
    version: 2,
    task_number: 1,
    status: 'in_review',
    priority: 'critical',
  })
  const copy = { kind: 'duplicate', source: taskRevision(edited!), id: id() } as const
  const [duplicate] = await change(copy)
  expect(duplicate).toMatchObject({
    task_number: 2,
    name: 'Diseño (copia)',
    assignee_id: editor,
    version: 1,
  })
  expect(await change(copy)).toEqual([duplicate])
  expect((await activity(task!.id)).map(({ action }) => action)).toEqual(['updated', 'created'])
})

it('checks every bulk revision, swaps only adjacent active tasks, and restores without renumbering', async () => {
  await asUser(owner)
  const [first] = await add('Primera')
  const [second] = await add('Segunda')
  const [third] = await add('Tercera')
  await expect(
    change({ kind: 'reorder', targets: [taskRevision(first!), taskRevision(third!)] }),
  ).rejects.toMatchObject({ code: 'PT409' })
  await change({ kind: 'reorder', targets: [taskRevision(first!), taskRevision(second!)] })
  const reordered = (await snapshot()).tasks.filter(
    ({ id }) => id === first!.id || id === second!.id,
  )
  expect(reordered.map(({ task_number }) => task_number)).toEqual([
    second!.task_number,
    first!.task_number,
  ])
  await expect(
    change({
      kind: 'bulk',
      targets: [taskRevision(third!), taskRevision(second!)],
      change: { field: 'status', value: 'done' },
    }),
  ).rejects.toMatchObject({ code: 'PT409' })
  expect((await snapshot()).tasks.find(({ id }) => id === third!.id)?.status).toBe('backlog')
  const updated = await change({
    kind: 'bulk',
    targets: reordered.map(taskRevision),
    change: { field: 'status', value: 'done' },
  })
  const prioritized = await change({
    kind: 'bulk',
    targets: updated.map(taskRevision),
    change: { field: 'priority', value: 'low' },
  })
  const archived = await change({
    kind: 'bulk',
    targets: prioritized.map(taskRevision),
    change: { field: 'archived', value: true },
  })
  expect(
    archived.every(
      (task) => task.archived_at && task.archived_by === owner && task.status === 'done',
    ),
  ).toBe(true)
  const restored = await change({
    kind: 'bulk',
    targets: archived.map(taskRevision),
    change: { field: 'archived', value: false },
  })
  expect(
    restored.map(({ task_number, archived_at, archived_by, priority }) => [
      task_number,
      archived_at,
      archived_by,
      priority,
    ]),
  ).toEqual(reordered.map(({ task_number }) => [task_number, null, null, 'low']))
  const [leftEvent] = await activity(restored[0]!.id)
  const [rightEvent] = await activity(restored[1]!.id)
  expect(leftEvent?.operation_id).toBe(rightEvent?.operation_id)
})

it('protects reads, writes, links, assignments and audit with roles and same-project constraints', async () => {
  await asUser(outsider)
  const foreign = await wbs(other)
  const foreignMilestone = await roadmapEntry(other)
  await expect(snapshot()).rejects.toMatchObject({ code: '42501' })
  expect((await db.query('select * from public.backlog_tasks')).rows).toEqual([])
  expect((await db.query('select * from public.backlog_activity')).rows).toEqual([])
  expect((await db.query('select * from public.backlog_wbs_links')).rows).toEqual([])
  await asUser(viewer)
  expect((await snapshot()).tasks.length).toBeGreaterThan(0)
  await expect(add('Viewer no escribe')).rejects.toMatchObject({ code: '42501' })
  await asUser(editor)
  await expect(add('Fuera del proyecto', { wbs_item_ids: [foreign.id] })).rejects.toMatchObject({
    message: 'backlog_link',
  })
  await expect(add('Hito ajeno', { milestone_id: foreignMilestone })).rejects.toMatchObject({
    message: 'backlog_link',
  })
  await expect(add('Sin membresía', { assignee_id: outsider })).rejects.toMatchObject({
    message: 'backlog_assignee',
  })
  const phase = await roadmapEntry(project, 'phase')
  await expect(add('Enlace a fase', { milestone_id: phase })).rejects.toMatchObject({
    message: 'backlog_link',
  })
  await expect(
    add('Enlace inseguro', {
      references: [{ type: 'document', title: 'Documento', url: 'javascript:alert(1)' }],
    }),
  ).rejects.toMatchObject({ code: 'PT422' })
  const [valid] = await add('Tarea del editor', { assignee_id: viewer })
  expect(valid).toMatchObject({ created_by: editor, assignee_id: viewer })
  await expect(
    db.query("update public.backlog_tasks set name = 'Escritura directa'"),
  ).rejects.toMatchObject({ code: '42501' })
  await expect(db.query('delete from public.backlog_activity')).rejects.toMatchObject({
    code: '42501',
  })
  await asUser(owner, 'anon')
  await expect(snapshot()).rejects.toMatchObject({ code: '42501' })
  await admin()
  await db.query('delete from public.project_members where project_id=$1 and user_id=$2', [
    project,
    viewer,
  ])
  await db.query(
    "insert into public.project_members(project_id,user_id,role) values ($1,$2,'viewer')",
    [project, viewer],
  )
  await asUser(owner)
  expect((await snapshot()).tasks.find(({ id }) => id === valid!.id)).toMatchObject({
    assignee_id: null,
    version: 2,
  })
  expect((await activity(valid!.id))[0]?.action).toBe('assignee_removed')
})

it('preserves archived links and atomically unlinks deleted WBS branches without modifying Roadmap progress', async () => {
  await asUser(owner)
  const root = await wbs()
  const child = await wbs(project, root.id)
  const retained = await wbs()
  const milestone = id()
  const plan = { ...emptyMilestone, name: 'Cierre', progress: 42, wbs_item_ids: [child.id] }
  const savePlan = (fields: typeof plan, expectedVersion: number | null) =>
    rpc('change_roadmap', [
      project,
      JSON.stringify({ kind: 'save', entity: 'milestone', id: milestone, expectedVersion, fields }),
    ])
  await savePlan(plan, null)
  const [task] = await add('Implementación', {
    wbs_item_ids: [root.id, child.id, retained.id],
    milestone_id: milestone,
  })
  const archivedRoot = itemSchema.parse(
    await rpc('set_wbs_archived', [project, root.id, root.version, true]),
  )
  const targets = JSON.stringify(
    [archivedRoot, child].map(({ id, version }) => ({ itemId: id, expectedVersion: version })),
  )
  const code = String(root.position + 1).padStart(2, '0')
  const deleteBranch = () => rpc('delete_wbs_branch', [project, root.id, code, targets])
  await expect(deleteBranch()).rejects.toMatchObject({ message: 'delete_dependency' })
  expect((await snapshot()).tasks.find(({ id }) => id === task!.id)).toMatchObject({
    version: 1,
    wbs_item_ids: task!.wbs_item_ids,
  })
  await savePlan({ ...plan, wbs_item_ids: [] }, 1)
  await deleteBranch()
  const unlinked = (await snapshot()).tasks.find(({ id }) => id === task!.id)!
  expect(unlinked).toMatchObject({
    version: 2,
    wbs_item_ids: [retained.id],
    milestone_id: milestone,
    task_number: task!.task_number,
  })
  expect((await activity(task!.id))[0]).toMatchObject({
    action: 'wbs_unlinked',
    previous_data: { wbs_item_ids: task!.wbs_item_ids },
    new_data: { wbs_item_ids: [retained.id] },
  })
  await expect(
    change({ kind: 'save', id: task!.id, expectedVersion: 1, fields: taskFields(task!) }),
  ).rejects.toMatchObject({ code: 'PT409' })
  await change({
    kind: 'bulk',
    targets: [taskRevision(unlinked)],
    change: { field: 'status', value: 'done' },
  })
  expect(await rpc('read_roadmap', [project])).toMatchObject({
    milestones: expect.arrayContaining([expect.objectContaining({ id: milestone, progress: 42 })]),
  })
  await admin()
  expect(
    (
      await db.query("select * from realtime.test_signals where event='backlog' and topic=$1", [
        'pm:project:' + project,
      ])
    ).rows.length,
  ).toBeGreaterThan(0)
})

it('restores v3 copies with remapped links, rejects corrupt backups atomically, and preserves v2 recovery', async () => {
  await asUser(owner)
  const lastItem = await wbs()
  const milestone = await roadmapEntry()
  const [source] = await add('Tarea portable', {
    wbs_item_ids: [lastItem.id],
    milestone_id: milestone,
    assignee_id: owner,
  })
  const snap = projectBackupSnapshotSchema.parse(await rpc('read_project_backup_v3', [project]))
  const backup = makeProjectBackup(snap)
  expect(backup.schemaVersion).toBe(3)
  expect(JSON.stringify(backup)).not.toMatch(/assignee_id|archived_by|created_by|actor_id/)
  const request = prepareImport(
    backup,
    id(),
    { kind: 'new', project: { name: 'Restauración', description: '' } },
    false,
  )
  const runImport = (command: object) =>
    rpc('import_project_backup_v3', [request.projectId, request.requestId, JSON.stringify(command)])
  const corrupted = {
    ...request,
    backlog: request.backlog!.map((task) => ({ ...task, wbs_item_ids: [id()] })),
  }
  await expect(runImport(corrupted)).rejects.toMatchObject({ code: 'PT422' })
  expect(await rpc('list_workspace_projects', [])).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ id: request.projectId })]),
  )
  await expect(
    rpc('import_project_backup', [request.projectId, request.requestId, JSON.stringify(request)]),
  ).rejects.toMatchObject({ code: 'PT422' })
  await runImport(request)
  await runImport(request)
  const restored = await snapshot(request.projectId)
  const copy = restored.tasks.find(({ task_number }) => task_number === source!.task_number)!
  expect(copy).toMatchObject({ assignee_id: null, created_by: owner, version: 1 })
  expect(copy.id).not.toBe(source!.id)
  expect(copy.wbs_item_ids[0]).not.toBe(lastItem.id)
  expect(copy.milestone_id).not.toBe(milestone)
  expect((await activity(copy.id, request.projectId)).map(({ action }) => action)).toEqual([
    'imported',
  ])

  const { backlog: ignored, ...oldSnapshot } = snap
  expect(ignored?.length).toBeGreaterThan(0)
  const legacy = prepareImport(
    makeProjectBackup(oldSnapshot),
    id(),
    { kind: 'new', project: { name: 'Copia v2', description: '' } },
    false,
  )
  await rpc('import_project_backup', [legacy.projectId, legacy.requestId, JSON.stringify(legacy)])
  expect((await snapshot(legacy.projectId)).tasks).toEqual([])
})
