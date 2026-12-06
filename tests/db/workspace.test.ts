import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { projectSchema } from '../../src/features/projects/model'
import { roadmapActivityPageSchema } from '../../src/features/roadmap/activity'
import { emptyMilestone, emptyPhase, roadmapSnapshotSchema } from '../../src/features/roadmap/model'
import type { RoadmapCommand } from '../../src/features/roadmap/model'
import { activityPageSchema } from '../../src/features/wbs/activity'
import { itemRevision, prepareCopies } from '../../src/features/wbs/batch'
import {
  formatDocumentJson,
  makeProjectBackup,
  prepareImport,
  projectBackupSnapshotSchema,
  projectSnapshotSchema,
  readImportSource,
} from '../../src/features/wbs/interchange'
import type { ImportRequest } from '../../src/features/wbs/interchange'
import { itemSchema } from '../../src/features/wbs/model'
import { referenceSchema } from '../../src/features/wbs/references'
import { buildTree } from '../../src/features/wbs/tree'

const db = new PGlite()
const ids = (index: number) => `88e6c15a-bdfa-4859-a503-${String(index).padStart(12, '0')}`
const owner = ids(1)
const editor = ids(2)
const viewer = ids(3)
const outsider = ids(4)
const projectId = ids(11)
const otherProjectId = ids(12)
const root = ids(21)
const system = ids(22)
const subsystem = ids(23)
const packageId = ids(24)
const otherRoot = ids(31)
const legacyReferenceId = ids(32)
const advancedMigration = '20261203000300_wbs_advanced.sql'
const consolidationMigration = '20261204000100_wbs_consolidation.sql'
const deletionMigration = '20261204000200_wbs_permanent_deletion.sql'
const referenceCategoriesMigration = '20261204000300_wbs_reference_categories.sql'
const roadmapMigration = '20261205000100_project_roadmap.sql'

async function asUser(id: string, role = 'authenticated') {
  await db.exec('reset role')
  await db.query('select set_config($1, $2, false)', ['request.jwt.claim.sub', id])
  await db.exec(role === 'authenticated' ? 'set role authenticated' : 'set role anon')
}

async function asAdmin() {
  await db.exec('reset role; reset request.jwt.claim.sub')
}

async function itemCall(query: string, args: unknown[]) {
  const { rows } = await db.query<{ item: unknown }>(query, args)
  return itemSchema.parse(rows[0]?.item)
}

function createItem(id: string, parent: string | null, project = projectId, name = 'Elemento') {
  return itemCall('select public.create_wbs_item($1, $2, $3, $4) as item', [
    project,
    id,
    parent,
    name,
  ])
}

function updateItem(id: string, version: number, name: string) {
  return itemCall('select public.update_wbs_item($1, $2, $3, $4, $5, $6, $7) as item', [
    projectId,
    id,
    version,
    name,
    'Alcance',
    'Resultado',
    'Criterios',
  ])
}

function archive(id: string, version: number, active: boolean) {
  return itemCall('select public.set_wbs_archived($1, $2, $3, $4) as item', [
    projectId,
    id,
    version,
    active,
  ])
}

async function applyBatch(command: object, project = projectId) {
  const { rows } = await db.query<{ items: unknown[] }>(
    'select public.apply_wbs_batch($1, $2) as items',
    [project, JSON.stringify(command)],
  )
  return rows[0]!.items.map((item) => itemSchema.parse(item))
}

async function listItems() {
  const { rows } = await db.query<{ items: unknown[] }>(
    'select public.list_wbs_items($1) as items',
    [projectId],
  )
  return rows[0]!.items.map((item) => itemSchema.parse(item))
}

beforeAll(async () => {
  // Postgres itself runs in WASM; only Supabase's Auth roles and auth.uid() are shimmed.
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
  `)
  await db.query('insert into auth.users values ($1), ($2), ($3)', [owner, editor, viewer])
  const migrations = new URL('../../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(migrations))
    .filter((name) => name.endsWith('.sql') && name < advancedMigration)
    .sort()) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  }
  await db.query('insert into auth.users values ($1)', [outsider])

  await asUser(owner)
  for (const id of [projectId, otherProjectId]) {
    await db.query('select public.create_workspace_project($1, $2, $3)', [
      id,
      'Programa comunitario',
      '',
    ])
  }
  await createItem(root, null)
  await createItem(system, root)
  await createItem(subsystem, system)
  await createItem(packageId, subsystem)
  await createItem(otherRoot, null, otherProjectId)

  await asAdmin()
  await db.query(
    "insert into public.project_members (project_id, user_id, role) values ($1, $2, 'editor'), ($1, $3, 'viewer')",
    [projectId, editor, viewer],
  )
  await db.query(
    "insert into public.wbs_references (wbs_item_id, title, url, created_by) values ($1, 'Referencia', 'https://example.test/design', $2)",
    [otherRoot, owner],
  )
  // Exercise upgrades on an already populated database, not just a fresh schema.
  await db.exec(await readFile(new URL(advancedMigration, migrations), 'utf8'))
  await db.exec(await readFile(new URL(consolidationMigration, migrations), 'utf8'))
  await db.exec(await readFile(new URL(deletionMigration, migrations), 'utf8'))
  await db.query(
    "insert into public.wbs_references (id, wbs_item_id, title, type, url, created_by) values ($1, $2, 'Diseño anterior', 'gameplay', 'https://example.test/legacy', $3)",
    [legacyReferenceId, otherRoot, owner],
  )
  await db.exec(await readFile(new URL(referenceCategoriesMigration, migrations), 'utf8'))
  await db.exec(await readFile(new URL(roadmapMigration, migrations), 'utf8'))
}, 45_000)

afterAll(async () => {
  await db.close()
})

describe('PostgreSQL migrations and RPCs', () => {
  it('enables RLS on all workspace tables and requires explicit grants without platform defaults', async () => {
    await asAdmin()
    const { rows: tables } = await db.query(`
      select cls.relname as name, cls.relrowsecurity as rls,
        has_table_privilege('anon', cls.oid, 'SELECT') as anonymous_read,
        has_table_privilege('authenticated', cls.oid, 'SELECT') as signed_in_read,
        has_table_privilege('authenticated', cls.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') as direct_write
      from pg_class as cls join pg_namespace as ns on ns.oid = cls.relnamespace
      where ns.nspname in ('public', 'fpm_private') and cls.relkind = 'r'
      order by ns.nspname, cls.relname
    `)
    expect(tables).toEqual(
      [
        ['wbs_imports', false],
        ['wbs_reserved_positions', false],
        ['activity_log', true],
        ['profiles', true],
        ['project_members', true],
        ['projects', true],
        ['roadmap_activity', true],
        ['roadmap_entries', true],
        ['roadmap_wbs_links', true],
        ['wbs_items', true],
        ['wbs_references', true],
      ].map(([name, signedInRead]) => ({
        name,
        rls: true,
        anonymous_read: false,
        signed_in_read: signedInRead,
        direct_write: false,
      })),
    )
    const { rows: functions } = await db.query(`
      select ns.nspname as schema,
        bool_or(has_function_privilege('anon', p.oid, 'EXECUTE')) as anonymous_execute,
        bool_and(has_function_privilege('authenticated', p.oid, 'EXECUTE')) as signed_in_execute,
        bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')) as any_signed_in_execute,
        bool_and(coalesce('search_path=""' = any(p.proconfig), false)) as safe_search_path
      from pg_proc as p join pg_namespace as ns on ns.oid = p.pronamespace
      where ns.nspname in ('public', 'fpm_private')
      group by ns.nspname
      order by ns.nspname
    `)
    expect(functions).toEqual([
      {
        schema: 'fpm_private',
        anonymous_execute: false,
        signed_in_execute: false,
        any_signed_in_execute: false,
        safe_search_path: true,
      },
      {
        schema: 'public',
        anonymous_execute: false,
        signed_in_execute: true,
        any_signed_in_execute: true,
        safe_search_path: true,
      },
    ])
  })

  it('creates profiles for existing and new Auth users and limits reads to their own profile', async () => {
    for (const userId of [owner, outsider]) {
      await asUser(userId)
      expect((await db.query('select id from public.profiles')).rows).toEqual([{ id: userId }])
    }
  })

  it('enforces memberships, viewer restrictions, anonymous denial, and protected audit', async () => {
    await asUser(viewer)
    const { rows } = await db.query<{ projects: unknown[] }>(
      'select public.list_workspace_projects() as projects',
    )
    expect(rows[0]?.projects.map((project) => projectSchema.parse(project))).toEqual([
      expect.objectContaining({ id: projectId, role: 'viewer' }),
    ])
    expect((await db.query('select id from public.projects')).rows).toEqual([{ id: projectId }])
    expect((await db.query('select id from public.wbs_references')).rows).toEqual([])
    expect((await db.query('select distinct project_id from public.activity_log')).rows).toEqual([
      { project_id: projectId },
    ])
    await expect(createItem(ids(201), null)).rejects.toMatchObject({ code: '42501' })
    await expect(
      db.query('select public.list_wbs_items($1)', [otherProjectId]),
    ).rejects.toMatchObject({ code: '42501' })

    await asUser(outsider)
    expect((await db.query('select id from public.wbs_items')).rows).toEqual([])
    await expect(updateItem(root, 1, 'No permitido')).rejects.toMatchObject({ code: '42501' })

    await asUser(owner)
    await expect(
      db.exec("update public.wbs_items set name = 'Cambio directo'"),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(db.exec('delete from public.activity_log')).rejects.toMatchObject({
      code: '42501',
    })
    await expect(
      db.exec("insert into public.activity_log (action) values ('created')"),
    ).rejects.toMatchObject({ code: '42501' })

    await asUser('', 'anon')
    await expect(db.exec('select * from public.projects')).rejects.toMatchObject({ code: '42501' })
    await expect(db.exec('select public.list_workspace_projects()')).rejects.toMatchObject({
      code: '42501',
    })
  })

  it('rejects invalid depth, parents from other projects, orphans, self-parenting and branch cycles', async () => {
    await asUser(owner)
    await expect(createItem(ids(202), packageId)).rejects.toMatchObject({
      message: 'invalid_depth',
    })
    await expect(createItem(ids(203), otherRoot)).rejects.toMatchObject({
      message: 'invalid_parent',
    })
    await expect(createItem(ids(204), ids(999))).rejects.toMatchObject({
      message: 'invalid_parent',
    })
    await expect(createItem(ids(205), ids(205))).rejects.toMatchObject({
      message: 'invalid_parent',
    })

    await asAdmin()
    await expect(
      db.query('update public.wbs_items set parent_id = $1, position = 90 where id = $2', [
        subsystem,
        root,
      ]),
    ).rejects.toMatchObject({ message: 'invalid_cycle' })
    await expect(
      db.query('update public.wbs_items set id = $1 where id = $2', [ids(206), system]),
    ).rejects.toMatchObject({ message: 'structure_locked' })
  })

  it('preserves identity, checks stale writes and inserts an audit record with the actual editor', async () => {
    await asUser(editor)
    const item = await createItem(ids(211), system, projectId, 'Borrador inicial')
    const repeated = await createItem(ids(211), system, projectId, 'Reintento')
    expect(repeated).toEqual(item)
    const updated = await updateItem(item.id, item.version, 'Cambios del editor')
    expect(updated).toMatchObject({
      id: item.id,
      version: 2,
      parent_id: system,
      acceptance_notes: 'Criterios',
    })
    await expect(updateItem(item.id, 1, 'Cambio obsoleto')).rejects.toMatchObject({ code: 'PT409' })
    const { rows } = await db.query(
      "select actor_id, action, new_data->>'name' as name from public.activity_log where entity_id = $1 and action = 'renamed'",
      [item.id],
    )
    expect(rows).toEqual([{ actor_id: editor, action: 'renamed', name: 'Cambios del editor' }])
  })

  it('archives a subtree without modifying descendants and preserves a child archived independently', async () => {
    await asUser(editor)
    const branch = await createItem(ids(221), null)
    const child = await createItem(ids(222), branch.id)
    const activeChild = await createItem(ids(223), branch.id)
    const archivedChild = await archive(child.id, child.version, true)
    const archivedBranch = await archive(branch.id, branch.version, true)
    await expect(
      updateItem(activeChild.id, activeChild.version, 'No editable'),
    ).rejects.toMatchObject({ message: 'parent_archived' })
    await expect(archive(child.id, archivedChild.version, false)).rejects.toMatchObject({
      message: 'parent_archived',
    })
    await expect(createItem(ids(224), branch.id)).rejects.toMatchObject({
      message: 'parent_archived',
    })
    await expect(archive(branch.id, branch.version, false)).rejects.toMatchObject({ code: 'PT409' })

    const restoredBranch = await archive(branch.id, archivedBranch.version, false)
    expect(restoredBranch).toMatchObject({
      archived_at: null,
      version: 3,
      position: branch.position,
    })
    const { rows } = await db.query<{ items: unknown[] }>(
      'select public.list_wbs_items($1) as items',
      [projectId],
    )
    const items = rows[0]?.items.map((row) => itemSchema.parse(row))
    expect(items?.find((row) => row.id === child.id)).toEqual(archivedChild)
    expect(items?.find((row) => row.id === activeChild.id)).toEqual(activeChild)
  })

  it('creates a project and its membership atomically and rejects stale metadata writes', async () => {
    await asUser(owner)
    const retryId = ids(233)
    const create = async (name: string) => {
      const { rows } = await db.query<{ project: unknown }>(
        'select public.create_workspace_project($1, $2, $3) as project',
        [retryId, name, ''],
      )
      return projectSchema.parse(rows[0]?.project)
    }
    const project = await create('Proyecto nuevo')
    expect(await create('Reintento')).toEqual(project)
    expect(project).toMatchObject({ role: 'owner' })
    expect(
      (
        await db.query('select user_id from public.project_members where project_id = $1', [
          retryId,
        ])
      ).rows,
    ).toEqual([{ user_id: owner }])
    const update = (name: string) =>
      db.query('select public.update_workspace_project($1, $2, $3, $4)', [
        retryId,
        project.updated_at,
        name,
        '',
      ])
    await update('Nuevo nombre')
    await expect(update('Versión previa')).rejects.toMatchObject({ code: 'PT409' })
  })

  it('rejects non-web or credential-bearing reference URLs and leaves the default seed inert', async () => {
    await asAdmin()
    for (const url of [
      'javascript:alert(1)',
      'https://user@example.test',
      'https://example.test/a b',
    ]) {
      await expect(
        db.query(
          "insert into public.wbs_references (wbs_item_id, title, url, created_by) values ($1, 'Referencia', $2, $3)",
          [root, url, owner],
        ),
      ).rejects.toMatchObject({ code: '23514' })
    }
    const before = await db.query('select count(*) from public.projects')
    await db.exec(await readFile(new URL('../../supabase/seed.sql', import.meta.url), 'utf8'))
    expect(await db.query('select count(*) from public.projects')).toEqual(before)
  })
})

describe('V0.1.2 SQL batch operations', () => {
  it('keeps positions, identity and version of data previously saved in V0.1.1', async () => {
    await asUser(owner)
    const rows = buildTree(await listItems())
    expect(rows.find(({ item }) => item.id === packageId)).toMatchObject({
      item: { id: packageId, project_id: projectId, parent_id: subsystem, version: 1 },
      code: '01.01.01.01',
    })
  })

  it('checks roles and membership on the new RPC and does not grant direct writes', async () => {
    const command = {
      kind: 'move',
      targets: [{ itemId: system, expectedVersion: 1 }],
      destination: { placement: 'root' },
    }
    for (const [id, role] of [
      [viewer, 'authenticated'],
      [outsider, 'authenticated'],
      ['', 'anon'],
    ] as const) {
      await asUser(id, role)
      await expect(applyBatch(command)).rejects.toMatchObject({ code: '42501' })
    }
    await asUser(editor)
    await expect(applyBatch(command, otherProjectId)).rejects.toMatchObject({ code: '42501' })
    await expect(db.exec('update public.wbs_items set parent_id = null')).rejects.toMatchObject({
      code: '42501',
    })
  })

  it('exchanges sibling positions in one version change and moves an entire branch to another parent', async () => {
    await asUser(editor)
    const source = await createItem(ids(241), null)
    const branch = await createItem(ids(242), source.id)
    const child = await createItem(ids(243), branch.id)
    const sibling = await createItem(ids(244), source.id)
    const destination = await createItem(ids(245), null)

    const reordered = await applyBatch({
      kind: 'move',
      targets: [itemRevision(sibling)],
      destination: { placement: 'before', anchor: itemRevision(branch) },
    })
    expect(reordered).toHaveLength(2)
    expect(reordered).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: branch.id, position: 1, version: 2 }),
        expect.objectContaining({ id: sibling.id, position: 0, version: 2 }),
      ]),
    )
    const updatedBranch = reordered.find(({ id }) => id === branch.id)!
    expect((await listActivity(projectId, branch.id, 'reordered')).events).toMatchObject([
      { previous_data: { position: 0 }, new_data: { position: 1 } },
    ])
    const moved = await applyBatch({
      kind: 'move',
      targets: [itemRevision(child), itemRevision(updatedBranch)],
      destination: { placement: 'inside', anchor: itemRevision(destination) },
    })
    expect(moved).toEqual([
      expect.objectContaining({
        id: branch.id,
        parent_id: destination.id,
        version: 3,
        position: 0,
      }),
    ])
    expect((await listActivity(projectId, branch.id, 'moved')).events).toMatchObject([
      { previous_data: { parent_id: source.id }, new_data: { parent_id: destination.id } },
    ])
    const tree = buildTree(await listItems())
    const parentCode = tree.find(({ item }) => item.id === destination.id)?.code
    expect(tree.find(({ item }) => item.id === child.id)).toMatchObject({
      item: child,
      code: `${parentCode}.01.01`,
    })
    const promoted = await applyBatch({
      kind: 'move',
      targets: [itemRevision(moved[0]!)],
      destination: { placement: 'root' },
    })
    expect(promoted).toEqual([
      expect.objectContaining({ id: branch.id, parent_id: null, version: 4 }),
    ])
  })

  it('rolls back all row and audit changes when an entire selection cannot move', async () => {
    await asUser(owner)
    const leaf = await createItem(ids(251), null)
    const original = await listItems()
    const current = (id: string) => itemRevision(original.find((item) => item.id === id)!)
    const audit = await db.query<{ count: number }>('select count(*) from public.activity_log')
    const move = (
      targets: ReturnType<typeof itemRevision>[],
      anchor: ReturnType<typeof itemRevision>,
    ) => applyBatch({ kind: 'move', targets, destination: { placement: 'inside', anchor } })

    await expect(
      move([itemRevision(leaf), current(root)], current(subsystem)),
    ).rejects.toMatchObject({ message: 'invalid_cycle' })
    await expect(
      move([itemRevision(leaf)], { itemId: otherRoot, expectedVersion: 1 }),
    ).rejects.toMatchObject({ message: 'invalid_parent' })
    await expect(
      move([itemRevision(leaf), current(system)], current(packageId)),
    ).rejects.toMatchObject({ message: 'invalid_cycle' })
    // The leaf fits under the subsystem, but the other selected branch (height two) also needs
    // space for its child below a depth-four destination.
    const tooDeep = await createItem(ids(252), null)
    await createItem(ids(253), tooDeep.id)
    const before = await listItems()
    const auditBefore = await db.query<{ count: number }>(
      'select count(*) from public.activity_log',
    )
    await expect(
      move([itemRevision(leaf), itemRevision(tooDeep)], current(subsystem)),
    ).rejects.toMatchObject({ message: 'invalid_depth' })
    expect(await listItems()).toEqual(before)
    expect((await db.query('select count(*) from public.activity_log')).rows).toEqual(
      auditBefore.rows,
    )
    expect(Number(auditBefore.rows[0]?.count) - Number(audit.rows[0]?.count)).toBe(2)
    await expect(
      move([itemRevision(leaf)], { ...current(subsystem), expectedVersion: 99 }),
    ).rejects.toMatchObject({ code: 'PT409' })
    expect(await listItems()).toEqual(before)
  })

  it('copies current branch snapshots atomically, preserving properties and references, with stable retry ids', async () => {
    await asUser(editor)
    const branch = await createItem(ids(261), null, projectId, 'Sistema original')
    const child = await createItem(ids(262), branch.id, projectId, 'Hijo original')
    const grandchild = await createItem(ids(263), child.id)
    const edited = await updateItem(child.id, child.version, child.name)
    const archivedChild = await archive(edited.id, edited.version, true)
    await asAdmin()
    const reference = await db.query<{ id: string }>(
      "insert into public.wbs_references (wbs_item_id, title, url, created_by) values ($1, 'Diseño', 'https://example.test/wbs', $2) returning id",
      [child.id, editor],
    )
    await asUser(editor)
    const snapshot = buildTree(await listItems())
    const targets = [itemRevision(branch), itemRevision(archivedChild)]
    const copies = prepareCopies(snapshot, new Set([branch.id, child.id]), () =>
      crypto.randomUUID(),
    )
    await expect(
      applyBatch({ kind: 'duplicate', targets, copies: copies.slice(0, -1) }),
    ).rejects.toMatchObject({ code: 'PT409' })
    expect((await listItems()).map(({ id }) => id)).not.toContain(copies[0]!.newId)
    const command = { kind: 'duplicate', targets, copies }
    await expect(
      applyBatch({ ...command, copies: copies.map((copy) => ({ ...copy, newId: copy.itemId })) }),
    ).rejects.toMatchObject({ message: 'invalid_input' })
    const saved = await applyBatch(command)
    const find = (id: string) =>
      saved.find((item) => item.id === copies.find(({ itemId }) => itemId === id)?.newId)!
    const copy = find(branch.id)
    expect(copy).toMatchObject({
      parent_id: null,
      name: 'Sistema original (copia)',
      version: 1,
      created_by: editor,
    })
    expect(saved).toHaveLength(3)
    expect(find(child.id)).toMatchObject({
      parent_id: copy.id,
      archived_at: archivedChild.archived_at,
      description: 'Alcance',
      deliverable: 'Resultado',
      acceptance_notes: 'Criterios',
      version: 1,
    })
    expect(find(grandchild.id)).toMatchObject({ parent_id: find(child.id).id, archived_at: null })
    const refs = await db.query<{ id: string; url: string; title: string }>(
      'select id, url, title from public.wbs_references where wbs_item_id = $1',
      [find(child.id).id],
    )
    expect(refs.rows).toEqual([
      expect.objectContaining({ url: 'https://example.test/wbs', title: 'Diseño' }),
    ])
    expect(refs.rows[0]?.id).not.toBe(reference.rows[0]?.id)
    await updateItem(branch.id, branch.version, 'Original actualizado después de duplicar')
    const retry = await applyBatch(command)
    expect(retry).toHaveLength(saved.length)
    expect(retry).toEqual(expect.arrayContaining(saved))
    expect(
      (
        await db.query('select id from public.wbs_references where wbs_item_id = $1', [
          find(child.id).id,
        ])
      ).rows,
    ).toHaveLength(1)
    const activity = await listActivity(projectId, find(child.id).id)
    expect(activity.events.map(({ action }) => action).sort()).toEqual([
      'duplicated',
      'reference_created',
    ])
    expect(new Set(activity.events.map(({ operation_id }) => operation_id)).size).toBe(1)
  })

  it('archives and restores separate roots together while preserving a child with its own archive marker', async () => {
    await asUser(editor)
    const branch = await createItem(ids(271), null)
    const child = await createItem(ids(272), branch.id)
    const other = await createItem(ids(273), null)
    const archivedChild = await archive(child.id, child.version, true)
    const targets = [itemRevision(archivedChild), itemRevision(other), itemRevision(branch)]
    await expect(
      applyBatch({
        kind: 'archive',
        targets: [{ ...targets[1], expectedVersion: 99 }, targets[2]!],
      }),
    ).rejects.toMatchObject({ code: 'PT409' })
    expect((await listItems()).find(({ id }) => id === branch.id)).toEqual(branch)
    const archived = await applyBatch({ kind: 'archive', targets })
    expect(archived.map(({ id }) => id).sort()).toEqual([branch.id, other.id].sort())
    await expect(
      applyBatch({ kind: 'restore', targets: [itemRevision(archivedChild)] }),
    ).rejects.toMatchObject({ message: 'parent_archived' })
    const restored = await applyBatch({
      kind: 'restore',
      targets: [...archived.map(itemRevision), itemRevision(archivedChild)],
    })
    expect(
      restored.every(({ archived_at, version }) => archived_at === null && version === 3),
    ).toBe(true)
    expect((await listItems()).find(({ id }) => id === archivedChild.id)).toEqual(archivedChild)
  })
})

async function listActivity(
  project: string,
  itemId: string | null,
  action: string | null = null,
  since: string | null = null,
  before: { created_at: string; id: string } | null = null,
) {
  const { rows } = await db.query<{ result: unknown }>(
    'select public.list_wbs_activity($1, $2, $3, $4, $5, $6) as result',
    [project, itemId, action, since, before?.created_at ?? null, before?.id ?? null],
  )
  return activityPageSchema.parse(rows[0]?.result)
}

function changeReference(project: string, item: string, id: string, command: object) {
  return db.query('select public.change_wbs_reference($1, $2, $3, $4)', [
    project,
    item,
    id,
    JSON.stringify(command),
  ])
}

async function readSnapshot(id: string) {
  const { rows } = await db.query<{ snapshot: unknown }>(
    'select public.read_wbs_snapshot($1) as snapshot',
    [id],
  )
  return projectSnapshotSchema.parse(rows[0]?.snapshot)
}

async function sqlImport(request: ImportRequest, complete = Boolean(request.roadmap)) {
  const { projectId, requestId, ...command } = request
  const { rows } = await db.query<{ imported: unknown }>(
    complete
      ? 'select public.import_project_backup($1, $2, $3) as imported'
      : 'select public.import_wbs_structure($1, $2, $3) as imported',
    [projectId, requestId, JSON.stringify(command)],
  )
  return projectSchema.parse(rows[0]?.imported)
}

async function testDocument() {
  const data = readImportSource(
    await readFile(new URL('../../docs/examples/wbs-demo.json', import.meta.url), 'utf8'),
  )
  return data.documents[0]!
}

describe('Reference categories and audit access', () => {
  it('retains legacy references and audit events through the category migration', async () => {
    await asUser(owner)
    const snapshot = await readSnapshot(otherProjectId)
    expect(snapshot.references.find(({ id }) => id === legacyReferenceId)).toMatchObject({
      wbs_item_id: otherRoot,
      type: 'gameplay',
      title: 'Diseño anterior',
    })
    const { events } = await listActivity(otherProjectId, otherRoot)
    expect(events.filter(({ entity_id }) => entity_id === legacyReferenceId)).toEqual([
      expect.objectContaining({
        action: 'reference_created',
        new_data: expect.objectContaining({ type: 'gameplay' }),
      }),
    ])
  })
  it('keeps v1 references and history readable after the migration', async () => {
    await asUser(owner)
    const old = await readSnapshot(otherProjectId)
    expect(old.references.filter(({ id }) => id !== legacyReferenceId)).toEqual([
      expect.objectContaining({ wbs_item_id: otherRoot, type: 'link' }),
    ])
    const { events } = await listActivity(otherProjectId, otherRoot)
    expect(events.filter(({ entity_id }) => entity_id !== legacyReferenceId)).toEqual([
      expect.objectContaining({
        action: 'created',
        item_id: otherRoot,
        actor_id: owner,
        operation_id: null,
      }),
    ])
  })

  it('rejects reference/audit writes by viewers and denies foreign snapshot and history reads', async () => {
    const fields = { title: 'Documento', type: 'document', url: 'https://example.test/archivo' }
    await asUser(viewer)
    expect((await listActivity(projectId, root)).events).not.toHaveLength(0)
    await expect(
      changeReference(projectId, root, ids(401), { kind: 'create', fields }),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(listActivity(otherProjectId, null)).rejects.toMatchObject({ code: '42501' })
    await expect(listActivity(projectId, otherRoot)).rejects.toMatchObject({ code: '42501' })
    await expect(readSnapshot(otherProjectId)).rejects.toMatchObject({ code: '42501' })
    await expect(
      db.query('select public.list_wbs_references($1, $2)', [projectId, otherRoot]),
    ).rejects.toMatchObject({ code: '42501' })
    expect(
      (await readSnapshot(projectId)).references.every(
        ({ wbs_item_id }) => wbs_item_id !== otherRoot,
      ),
    ).toBe(true)

    await asUser(editor)
    await expect(
      changeReference(projectId, otherRoot, ids(401), { kind: 'create', fields }),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      db.exec("update public.activity_log set action = 'archived'"),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(db.exec('delete from public.wbs_references')).rejects.toMatchObject({
      code: '42501',
    })
    await expect(
      db.exec("update public.wbs_references set title = 'Directo'"),
    ).rejects.toMatchObject({ code: '42501' })
    await asUser(outsider)
    await expect(
      db.query('select public.list_wbs_references($1, $2)', [projectId, root]),
    ).rejects.toMatchObject({ code: '42501' })
    await asUser('', 'anon')
    await expect(listActivity(projectId, null)).rejects.toMatchObject({ code: '42501' })
    await expect(
      changeReference(projectId, root, ids(401), { kind: 'create', fields }),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('audits actual reference diffs, rejects stale/invalid writes, and preserves links across archive', async () => {
    await asUser(editor)
    await db.query('update public.profiles set display_name = $1 where id = $2', [
      'Editora de pruebas',
      editor,
    ])
    const item = await createItem(ids(411), null, projectId, 'Rama con enlaces')
    const child = await createItem(ids(412), item.id)
    const read = async () => {
      const { rows } = await db.query<{ result: unknown[] }>(
        'select public.list_wbs_references($1, $2) as result',
        [projectId, child.id],
      )
      return rows[0]!.result.map((row) => referenceSchema.parse(row))
    }
    const fields = { title: 'Manual inicial', type: 'technical', url: 'https://example.test/guia' }
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,abc',
      'https://example.test:65536',
      'https://usuario@example.test',
      'http://127.1',
      'https://[::::]',
      'https://example.test/a b',
    ]) {
      await expect(
        changeReference(projectId, child.id, ids(413), {
          kind: 'create',
          fields: { ...fields, url },
        }),
      ).rejects.toMatchObject({ code: 'PT422' })
    }
    for (const type of [
      'custom:',
      'custom: Categoría',
      'custom:Control\ninterno',
      'custom:' + 'x'.repeat(81),
    ]) {
      await expect(
        changeReference(projectId, child.id, ids(413), {
          kind: 'create',
          fields: { ...fields, type },
        }),
      ).rejects.toMatchObject({ code: '23514' })
    }
    expect((await listActivity(projectId, child.id)).events.map(({ action }) => action)).toEqual([
      'created',
    ])
    await changeReference(projectId, child.id, ids(413), { kind: 'create', fields })
    await changeReference(projectId, child.id, ids(413), { kind: 'create', fields })
    await expect(
      changeReference(projectId, child.id, ids(413), {
        kind: 'create',
        fields: { ...fields, title: 'No guardar dos veces' },
      }),
    ).rejects.toMatchObject({ message: 'reference_conflict' })
    const [first] = await read()
    expect(first).toMatchObject({ id: ids(413), ...fields, created_by: editor })
    const edit = {
      kind: 'update',
      expectedUpdatedAt: first!.updated_at,
      fields: { ...fields, title: 'Manual editado', type: 'custom:Protocolo de atención' },
    }
    await changeReference(projectId, child.id, ids(413), edit)
    await expect(changeReference(projectId, child.id, ids(413), edit)).rejects.toMatchObject({
      code: 'PT409',
      message: 'reference_conflict',
    })
    const [after] = await read()
    expect(after?.type).toBe(edit.fields.type)
    await changeReference(projectId, child.id, ids(413), {
      ...edit,
      expectedUpdatedAt: after!.updated_at,
    })
    const archived = await archive(item.id, item.version, true)
    expect(await read()).toEqual([after])
    const remove = { kind: 'delete', expectedUpdatedAt: after!.updated_at }
    await expect(changeReference(projectId, child.id, ids(413), remove)).rejects.toMatchObject({
      message: 'parent_archived',
    })
    await archive(item.id, archived.version, false)
    await changeReference(projectId, child.id, ids(413), remove)
    expect(await read()).toEqual([])

    const { events } = await listActivity(projectId, child.id)
    expect(events.map(({ action }) => action)).toEqual([
      'reference_deleted',
      'reference_updated',
      'reference_created',
      'created',
    ])
    expect(events[0]).toMatchObject({
      actor_id: editor,
      actor_name: 'Editora de pruebas',
      entity_id: ids(413),
      previous_data: { title: 'Manual editado' },
      new_data: null,
    })
    expect(events[1]).toMatchObject({
      previous_data: { title: 'Manual inicial', type: fields.type },
      new_data: { title: 'Manual editado', type: edit.fields.type },
    })
    expect((await listActivity(projectId, child.id, 'reference_updated')).events).toEqual([
      events[1],
    ])
    expect((await listActivity(projectId, child.id, null, '2099-01-01T00:00:00Z')).events).toEqual(
      [],
    )
  })
})

describe('Atomic SQL WBS import', () => {
  it('creates an isolated project, remaps references, preserves data and makes duplicate requests idempotent', async () => {
    await asUser(editor)
    const doc = await testDocument()
    const request = prepareImport(doc, ids(421), { kind: 'new', project: doc.project }, false)
    const saved = await sqlImport(request)
    expect(saved).toMatchObject({
      id: request.projectId,
      role: 'owner',
      created_by: editor,
      name: doc.project.name,
    })
    expect(await sqlImport(request)).toEqual(saved)
    await expect(
      sqlImport({ ...request, items: request.items.map((item) => ({ ...item, name: 'Otro' })) }),
    ).rejects.toMatchObject({ message: 'invalid_input' })
    const restored = await readSnapshot(saved.id)
    const leaf = request.items[1]!
    expect(restored.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: leaf.id,
          parent_id: request.items[0]!.id,
          project_id: saved.id,
          version: 1,
        }),
        expect.objectContaining({ id: request.items[0]!.id, color: '#82a8dc', created_by: editor }),
        expect.objectContaining({
          id: request.items[2]!.id,
          archived_at: '2026-12-04T00:00:00+00:00',
        }),
      ]),
    )
    expect(restored.references).toEqual([
      expect.objectContaining({
        id: request.references[0]!.id,
        wbs_item_id: leaf.id,
        created_by: editor,
        type: 'custom:Guía de pruebas',
      }),
    ])
    expect(restored.items.some(({ id }) => id === doc.items[0]!.id)).toBe(false)
    const { events } = await listActivity(saved.id, null)
    expect(events.filter(({ action }) => action === 'imported')).toHaveLength(4)
    expect(
      events.filter(
        ({ entity_type, action }) => entity_type === 'project' && action === 'imported',
      ),
    ).toEqual([
      expect.objectContaining({
        new_data: expect.objectContaining({ item_count: 3, reference_count: 1 }),
      }),
    ])
    expect(new Set(events.map(({ operation_id }) => operation_id)).size).toBe(1)
    await asUser(viewer)
    await expect(readSnapshot(saved.id)).rejects.toMatchObject({ code: '42501' })
  })

  it('appends branches in order, rejects unauthorized or stale destinations and never renumbers existing siblings', async () => {
    const doc = await testDocument()
    await asUser(editor)
    const parent = await createItem(ids(431), null)
    const existing = await createItem(ids(432), parent.id)
    const target = { kind: 'branch', parentId: parent.id, expectedVersion: parent.version } as const
    let request = prepareImport(doc, projectId, target, false)
    await asUser(viewer)
    await expect(sqlImport(request)).rejects.toMatchObject({ code: '42501' })
    await asUser(outsider)
    await expect(sqlImport(request)).rejects.toMatchObject({ code: '42501' })
    await asUser('', 'anon')
    await expect(sqlImport(request)).rejects.toMatchObject({ code: '42501' })
    await asUser(editor)
    const modified = await updateItem(parent.id, parent.version, 'Destino editado')
    await expect(sqlImport(request)).rejects.toMatchObject({ message: 'conflict' })
    await expect(
      sqlImport(prepareImport(doc, projectId, { ...target, parentId: otherRoot }, false)),
    ).rejects.toMatchObject({ message: 'invalid_parent' })
    await expect(
      sqlImport(prepareImport(doc, projectId, { ...target, parentId: subsystem }, false)),
    ).rejects.toMatchObject({ message: 'invalid_depth' })
    request = prepareImport(doc, projectId, { ...target, expectedVersion: modified.version }, false)
    await sqlImport(request)
    const rows = await listItems()
    expect(rows.find(({ id }) => id === existing.id)).toEqual(existing)
    expect(rows.find(({ id }) => id === request.items[0]!.id)).toMatchObject({
      parent_id: parent.id,
      position: 1,
    })
    expect(rows.find(({ id }) => id === request.items[1]!.id)?.parent_id).toBe(request.items[0]!.id)
    const rootImport = prepareImport(doc, projectId, { kind: 'root' }, false)
    await sqlImport(rootImport)
    expect(
      (await listItems()).find(({ id }) => id === rootImport.items[0]!.id)?.parent_id,
    ).toBeNull()
  })

  it('rejects invalid payloads independently of the frontend and rolls back projects, rows, and history', async () => {
    await asUser(owner)
    const doc = await testDocument()
    const request = prepareImport(doc, ids(441), { kind: 'new', project: doc.project }, false)
    const [first, child, archived] = request.items
    const ref = request.references[0]!
    const invalid: [ImportRequest, Record<string, string>][] = [
      [
        { ...request, items: [{ ...first!, parent_id: child!.id }, child!, archived!] },
        { message: 'invalid_cycle' },
      ],
      [
        { ...request, items: [first!, { ...child!, parent_id: root }, archived!] },
        { message: 'invalid_input' },
      ],
      [
        { ...request, items: [first!, child!, { ...archived!, id: child!.id.toUpperCase() }] },
        { message: 'invalid_input' },
      ],
      [
        { ...request, items: [first!, child!, { ...archived!, position: 0 }] },
        { message: 'invalid_input' },
      ],
      [
        { ...request, references: [{ ...ref, wbs_item_id: otherRoot }] },
        { message: 'invalid_input' },
      ],
      [
        { ...request, references: [{ ...ref, url: 'data:text/html,bad' }] },
        { message: 'invalid_input' },
      ],
      [{ ...request, references: [{ ...ref, type: 'not-a-type' as 'other' }] }, { code: '23514' }],
      [{ ...request, references: [{ ...ref, type: 'custom: ' }] }, { code: '23514' }],
      [{ ...request, projectId }, { message: 'import_collision' }],
      [
        {
          ...request,
          items: [
            { ...first!, id: root },
            { ...child!, parent_id: root },
            { ...archived!, parent_id: root },
          ],
        },
        { message: 'import_collision' },
      ],
    ]
    const counts = () =>
      db
        .query(
          'select (select count(*) from public.projects) as projects, (select count(*) from public.wbs_items) as items, ' +
            '(select count(*) from public.wbs_references) as refs, (select count(*) from public.activity_log) as events',
        )
        .then(({ rows }) => rows)
    const before = await counts()
    for (const [command, error] of invalid) {
      await expect(sqlImport(command)).rejects.toMatchObject(error)
      expect(await counts()).toEqual(before)
    }
    await sqlImport(request)
    expect((await readSnapshot(request.projectId)).items).toHaveLength(3)
  })

  it('paginates newest-first without repeating or omitting same-transaction events', async () => {
    await asUser(owner)
    const doc = await testDocument()
    doc.items = Array.from({ length: 34 }, (_, position) => ({
      ...doc.items[0]!,
      id: crypto.randomUUID(),
      position,
    }))
    doc.references = []
    const request = prepareImport(doc, ids(451), { kind: 'new', project: doc.project }, false)
    await sqlImport(request)
    const first = await listActivity(request.projectId, null, 'imported')
    const second = await listActivity(request.projectId, null, 'imported', null, first.next)
    expect(first.events).toHaveLength(30)
    expect(second.events).toHaveLength(5)
    expect(second.next).toBeNull()
    const events = [...first.events, ...second.events]
    expect(new Set(events.map(({ id }) => id)).size).toBe(35)
    expect(events.map(({ created_at }) => Date.parse(created_at))).toEqual(
      events.map(({ created_at }) => Date.parse(created_at)).sort((a, b) => b - a),
    )
  })
})

async function deleteBranch(
  rootId: string,
  code: string,
  targets: ReturnType<typeof itemRevision>[],
) {
  await db.query('select public.delete_wbs_branch($1, $2, $3, $4)', [
    projectId,
    rootId,
    code,
    JSON.stringify(targets),
  ])
}

describe('Permanent branch deletion', () => {
  it('checks archive state, project permissions, confirmed code and all branch revisions', async () => {
    await asUser(owner)
    const parent = await createItem(ids(461), null)
    const child = await createItem(ids(462), parent.id)
    const code = buildTree(await listItems()).find(({ item }) => item.id === parent.id)!.code
    await expect(
      deleteBranch(parent.id, code, [itemRevision(parent), itemRevision(child)]),
    ).rejects.toMatchObject({ message: 'delete_active' })
    const archived = await archive(parent.id, parent.version, true)
    const targets = [itemRevision(archived), itemRevision(child)]
    for (const account of [viewer, outsider]) {
      await asUser(account)
      await expect(deleteBranch(parent.id, code, targets)).rejects.toMatchObject({ code: '42501' })
    }
    await asUser(editor)
    await expect(deleteBranch(otherRoot, code, targets)).rejects.toMatchObject({
      message: 'delete_conflict',
    })
    await expect(deleteBranch(parent.id, code + '.01', targets)).rejects.toMatchObject({
      message: 'delete_conflict',
    })
    await expect(deleteBranch(parent.id, code, targets.slice(0, 1))).rejects.toMatchObject({
      message: 'delete_conflict',
    })
    await expect(
      deleteBranch(parent.id, code, [targets[0]!, { ...targets[1]!, expectedVersion: 2 }]),
    ).rejects.toMatchObject({ message: 'delete_conflict' })
    expect((await listActivity(projectId, parent.id, 'deleted')).events).toEqual([])
    expect((await listItems()).map(({ id }) => id)).toContain(child.id)
  })

  it('rolls back links, audit and items if a restrictive dependency blocks the deletion', async () => {
    await asUser(editor)
    const parent = await createItem(ids(471), null)
    const child = await createItem(ids(472), parent.id)
    await changeReference(projectId, child.id, ids(473), {
      kind: 'create',
      fields: { title: 'Guía', type: 'document', url: 'https://example.test/' },
    })
    const archived = await archive(parent.id, parent.version, true)
    const targets = [itemRevision(archived), itemRevision(child)]
    const code = buildTree(await listItems()).find(({ item }) => item.id === parent.id)!.code
    const before = await readSnapshot(projectId)
    const history = await listActivity(projectId, null)
    await asAdmin()
    await db.exec(
      'create table test_dependency (item_id uuid references public.wbs_items(id) on delete restrict)',
    )
    await db.query('insert into test_dependency values ($1)', [child.id])
    try {
      await asUser(editor)
      await expect(deleteBranch(parent.id, code, targets)).rejects.toMatchObject({
        message: 'delete_dependency',
      })
      expect(await readSnapshot(projectId)).toEqual(before)
      expect(await listActivity(projectId, null)).toEqual(history)
    } finally {
      await asAdmin()
      await db.exec('drop table test_dependency')
    }
  })

  it('cascades descendants and owned links, preserves siblings and skips retired positions on writes', async () => {
    await asUser(editor)
    const parent = await createItem(ids(481), null)
    const sibling = await createItem(ids(482), parent.id)
    const target = await createItem(ids(483), parent.id)
    const child = await createItem(ids(484), target.id)
    await changeReference(projectId, child.id, ids(485), {
      kind: 'create',
      fields: { title: 'Guía', type: 'document', url: 'https://example.test/' },
    })
    const archived = await archive(target.id, target.version, true)
    const code = buildTree(await listItems()).find(({ item }) => item.id === target.id)!.code
    await deleteBranch(target.id, code, [itemRevision(archived), itemRevision(child)])
    const saved = await readSnapshot(projectId)
    expect(saved.items.find(({ id }) => id === sibling.id)).toEqual(sibling)
    expect(saved.items.some(({ id }) => id === target.id || id === child.id)).toBe(false)
    expect(saved.references.some(({ id }) => id === ids(485))).toBe(false)
    const deleted = (await listActivity(projectId, null, 'deleted')).events
    expect(deleted).toHaveLength(2)
    expect(deleted.every(({ new_data }) => new_data === null)).toBe(true)
    expect(new Set(deleted.map(({ operation_id }) => operation_id)).size).toBe(1)
    const created = await createItem(ids(486), parent.id)
    expect(created.position).toBe(target.position + 1)
    const reordered = await applyBatch({
      kind: 'move',
      targets: [itemRevision(created)],
      destination: { placement: 'before', anchor: itemRevision(sibling) },
    })
    expect(reordered.map(({ position }) => position).sort()).toEqual([0, 2])
    const updatedSibling = reordered.find(({ id }) => id === sibling.id)!
    const copies = prepareCopies(buildTree(await listItems()), new Set([sibling.id]))
    const copied = await applyBatch({
      kind: 'duplicate',
      targets: [itemRevision(updatedSibling)],
      copies,
    })
    expect(copied[0]?.position).toBe(3)

    // When the final live slot is removed, imports and copies must still append past it.
    const last = await archive(copied[0]!.id, copied[0]!.version, true)
    const lastCode = buildTree(await listItems()).find(({ item }) => item.id === last.id)!.code
    await deleteBranch(last.id, lastCode, [itemRevision(last)])
    const nextCopies = prepareCopies(buildTree(await listItems()), new Set([sibling.id]))
    const [nextCopy] = await applyBatch({
      kind: 'duplicate',
      targets: [itemRevision(updatedSibling)],
      copies: nextCopies,
    })
    expect(nextCopy?.position).toBe(4)
    const nextArchived = await archive(nextCopy!.id, nextCopy!.version, true)
    const nextCode = buildTree(await listItems()).find(({ item }) => item.id === nextCopy!.id)!.code
    await deleteBranch(nextCopy!.id, nextCode, [itemRevision(nextArchived)])
    const doc = await testDocument()
    const request = prepareImport(
      doc,
      projectId,
      {
        kind: 'branch',
        parentId: parent.id,
        expectedVersion: parent.version,
      },
      false,
    )
    await sqlImport(request)
    expect((await listItems()).find(({ id }) => id === request.items[0]!.id)?.position).toBe(5)
  })
})

async function newRoadmapProject() {
  await asUser(owner)
  const id = crypto.randomUUID()
  await db.query('select public.create_workspace_project($1, $2, $3)', [
    id,
    'Plan de investigación',
    '',
  ])
  return id
}

async function changeRoadmap(id: string, command: Record<string, unknown>) {
  const { rows } = await db.query<{ result: unknown }>(
    'select public.change_roadmap($1, $2) as result',
    [id, JSON.stringify(command)],
  )
  return roadmapSnapshotSchema.parse(rows[0]?.result)
}

const applyRoadmap = ({ projectId, ...command }: RoadmapCommand) =>
  changeRoadmap(projectId, command)

async function readRoadmap(id: string) {
  const { rows } = await db.query<{ result: unknown }>('select public.read_roadmap($1) as result', [
    id,
  ])
  return roadmapSnapshotSchema.parse(rows[0]?.result)
}

async function roadmapBackup(id: string) {
  const { rows } = await db.query<{ result: unknown }>(
    'select public.read_project_backup($1) as result',
    [id],
  )
  return projectBackupSnapshotSchema.parse(rows[0]?.result)
}

async function roadmapActivity(
  id: string,
  target?: { entity: string; id: string },
  before?: { created_at: string; id: string },
) {
  const { rows } = await db.query<{ result: unknown }>(
    'select public.list_roadmap_activity($1, $2, $3, $4, $5) as result',
    [
      id,
      target?.entity ?? null,
      target?.id ?? null,
      before?.created_at ?? null,
      before?.id ?? null,
    ],
  )
  return roadmapActivityPageSchema.parse(rows[0]?.result)
}

const phaseCommand = (id: string, name: string) =>
  ({
    projectId: id,
    kind: 'save',
    id: crypto.randomUUID(),
    entity: 'phase',
    expectedVersion: null,
    fields: { ...emptyPhase, name },
  }) satisfies RoadmapCommand

const milestoneCommand = (id: string, name: string) =>
  ({
    projectId: id,
    kind: 'save',
    id: crypto.randomUUID(),
    entity: 'milestone',
    expectedVersion: null,
    fields: { ...emptyMilestone, name },
  }) satisfies RoadmapCommand

describe('Project Roadmap in PostgreSQL with simulated Auth', () => {
  it('validates the fields server-side and rejects stale writes and cross-project relations', async () => {
    const id = await newRoadmapProject()
    const externalPhase = await applyRoadmap(phaseCommand(otherProjectId, 'Otra fase'))
    const phaseInput = phaseCommand(id, 'Análisis')
    const {
      phases: [phase],
    } = await applyRoadmap(phaseInput)
    expect(phase).toMatchObject({ start_on: null, end_on: null, position: 0, version: 1 })
    expect(await applyRoadmap(phaseInput)).toEqual({ phases: [phase], milestones: [] })
    await expect(
      applyRoadmap({ ...phaseInput, fields: { ...phaseInput.fields, name: 'UUID repetido' } }),
    ).rejects.toMatchObject({ code: 'PT409' })
    await expect(
      applyRoadmap({
        ...phaseInput,
        expectedVersion: 1,
        fields: { ...phaseInput.fields, start_on: '2027-03-01', end_on: '2027-02-28' },
      }),
    ).rejects.toMatchObject({ code: 'PT422' })
    const {
      phases: [dated],
    } = await applyRoadmap({
      ...phaseInput,
      expectedVersion: 1,
      fields: { ...phaseInput.fields, start_on: '2027-03-01', end_on: '2027-03-20' },
    })
    expect(dated).toMatchObject({
      id: phase?.id,
      version: 2,
      start_on: '2027-03-01',
      end_on: '2027-03-20',
    })
    await expect(applyRoadmap({ ...phaseInput, expectedVersion: 1 })).rejects.toMatchObject({
      code: 'PT409',
    })
    const input = milestoneCommand(id, 'Informe técnico')
    for (const [fields, message] of [
      [{ progress: 101 }, 'invalid_input'],
      [{ progress: 1.5 }, 'invalid_input'],
      [{ status: 'pausado' }, 'invalid_input'],
      [{ priority: 'urgente' }, 'invalid_input'],
      [{ target_on: '2027-02-29' }, 'invalid_input'],
      [{ target_on: 'infinity' }, 'invalid_input'],
      [{ phase_id: externalPhase.phases[0]!.id }, 'roadmap_phase'],
      [{ wbs_item_ids: [otherRoot] }, 'roadmap_link'],
      [
        { references: [{ title: 'Inválido', type: 'link', url: 'https://user@example.test' }] },
        'invalid_input',
      ],
    ] as const) {
      await expect(
        changeRoadmap(id, { ...input, fields: { ...input.fields, ...fields } }),
      ).rejects.toMatchObject({ code: 'PT422', message })
    }
    expect((await readRoadmap(id)).milestones).toEqual([])
    const {
      milestones: [milestone],
    } = await applyRoadmap({
      ...input,
      fields: {
        ...input.fields,
        phase_id: phase!.id,
        status: 'in_progress',
        priority: 'high',
        progress: 65,
      },
    })
    expect(milestone).toMatchObject({
      progress: 65,
      status: 'in_progress',
      priority: 'high',
      target_on: null,
    })
    const activity = await roadmapActivity(id, { entity: 'phase', id: phase!.id })
    expect(activity.events.map(({ action }) => action)).toEqual(['updated', 'created'])
    expect(activity.events[0]).toMatchObject({
      actor_id: owner,
      previous_data: { start_on: null },
      new_data: { start_on: '2027-03-01' },
    })
  })

  it('reorders atomically, preserves independently archived milestones and pages activity', async () => {
    const id = await newRoadmapProject()
    const phase = phaseCommand(id, 'Proyecto piloto')
    const next = phaseCommand(id, 'Publicación')
    await applyRoadmap(phase)
    await applyRoadmap(next)
    const changed = await applyRoadmap({
      kind: 'reorder',
      entity: 'phase',
      projectId: id,
      id: next.id,
      expectedVersion: 1,
      peerId: phase.id,
      peerVersion: 1,
    })
    expect(changed.phases.map(({ id, version }) => [id, version])).toEqual([
      [next.id, 2],
      [phase.id, 2],
    ])
    const first = milestoneCommand(id, 'Informe')
    const second = milestoneCommand(id, 'Revisión')
    await applyRoadmap({ ...first, fields: { ...first.fields, phase_id: phase.id } })
    await applyRoadmap({ ...second, fields: { ...second.fields, phase_id: phase.id } })
    const ordered = await applyRoadmap({
      kind: 'reorder',
      entity: 'milestone',
      projectId: id,
      id: first.id,
      expectedVersion: 1,
      peerId: second.id,
      peerVersion: 1,
    })
    expect(ordered.milestones.map(({ id, version }) => [id, version])).toEqual([
      [second.id, 2],
      [first.id, 2],
    ])
    await expect(
      applyRoadmap({
        kind: 'reorder',
        entity: 'milestone',
        projectId: id,
        id: first.id,
        expectedVersion: 2,
        peerId: second.id,
        peerVersion: 1,
      }),
    ).rejects.toMatchObject({ code: 'PT409' })
    const moved = await applyRoadmap({
      ...second,
      expectedVersion: 2,
      fields: { ...second.fields, phase_id: next.id },
    })
    expect(moved.milestones[0]).toMatchObject({ id: second.id, phase_id: next.id, position: 0 })
    const ownArchive = {
      kind: 'archive',
      entity: 'milestone',
      projectId: id,
      id: first.id,
      expectedVersion: 2,
      archived: true,
    } as const
    await applyRoadmap(ownArchive)
    const parentArchive = { ...ownArchive, entity: 'phase', id: phase.id } as const
    await applyRoadmap(parentArchive)
    await expect(
      applyRoadmap({ ...ownArchive, expectedVersion: 3, archived: false }),
    ).rejects.toMatchObject({ message: 'phase_archived' })
    await applyRoadmap({ ...parentArchive, expectedVersion: 3, archived: false })
    expect(
      (await readRoadmap(id)).milestones.find(({ id }) => id === first.id)?.archived_at,
    ).not.toBeNull()
    expect(
      (await applyRoadmap({ ...ownArchive, expectedVersion: 3, archived: false })).milestones[0]
        ?.archived_at,
    ).toBeNull()
    for (let index = 0; index < 29; index++) {
      await applyRoadmap({
        ...first,
        expectedVersion: index + 4,
        fields: {
          ...first.fields,
          phase_id: phase.id,
          progress: index + 1,
        },
      })
    }
    const firstPage = await roadmapActivity(id)
    expect(firstPage.events).toHaveLength(30)
    expect(firstPage.next).not.toBeNull()
    const secondPage = await roadmapActivity(id, undefined, firstPage.next!)
    expect(secondPage.events.length).toBeGreaterThan(0)
    expect(
      firstPage.events.some((event) => secondPage.events.some(({ id }) => event.id === id)),
    ).toBe(false)
  })

  it('keeps many-to-many WBS links during rename, move and archive, and blocks silent deletion', async () => {
    const id = await newRoadmapProject()
    const a = await createItem(crypto.randomUUID(), null, id, 'Catálogo')
    const b = await createItem(crypto.randomUUID(), null, id, 'Documentación')
    const first = milestoneCommand(id, 'Revisar')
    const second = milestoneCommand(id, 'Publicar')
    const references = [
      { title: 'Acta', url: 'https://example.test/acta', type: 'custom:Control' as const },
    ]
    await applyRoadmap({
      ...first,
      fields: { ...first.fields, wbs_item_ids: [a.id, b.id], references },
    })
    await applyRoadmap({ ...second, fields: { ...second.fields, wbs_item_ids: [a.id] } })
    const renamed = await itemCall('select public.update_wbs_item($1,$2,$3,$4,$5,$6,$7) as item', [
      id,
      a.id,
      a.version,
      'Página de catálogo',
      '',
      '',
      '',
    ])
    const changes = await applyBatch(
      {
        kind: 'move',
        targets: [itemRevision(renamed)],
        destination: { placement: 'inside', anchor: itemRevision(b) },
      },
      id,
    )
    const moved = changes.find(({ id }) => id === a.id)!
    const archived = await itemCall('select public.set_wbs_archived($1,$2,$3,true) as item', [
      id,
      a.id,
      moved.version,
    ])
    const backup = await roadmapBackup(id)
    expect(backup.roadmap.milestones[0]).toMatchObject({ id: first.id, references })
    expect(backup.roadmap.milestones[0]!.wbs_item_ids).toEqual([a.id, b.id].sort())
    expect(backup.roadmap.milestones[1]!.wbs_item_ids).toEqual([a.id])
    const code = buildTree(backup.items).find(({ item }) => item.id === a.id)!.code
    const remove = () =>
      db.query('select public.delete_wbs_branch($1,$2,$3,$4)', [
        id,
        a.id,
        code,
        JSON.stringify([itemRevision(archived)]),
      ])
    await expect(remove()).rejects.toMatchObject({ message: 'delete_dependency' })
    expect(await roadmapBackup(id)).toEqual(backup)
    await applyRoadmap({
      ...first,
      expectedVersion: 1,
      fields: { ...first.fields, references, wbs_item_ids: [b.id] },
    })
    await applyRoadmap({ ...second, expectedVersion: 1 })
    await remove()
    expect((await roadmapBackup(id)).items.map(({ id }) => id)).toEqual([b.id])
  })

  it('isolates read and write access by role and project, including history and raw relations', async () => {
    const id = await newRoadmapProject()
    const wbs = await createItem(crypto.randomUUID(), null, id)
    const input = milestoneCommand(id, 'Lectura con membresía')
    await applyRoadmap({ ...input, fields: { ...input.fields, wbs_item_ids: [wbs.id] } })
    await asAdmin()
    await db.query(
      "insert into public.project_members (project_id,user_id,role) values ($1,$2,'viewer'),($1,$3,'editor')",
      [id, viewer, editor],
    )
    await asUser(viewer)
    expect((await readRoadmap(id)).milestones[0]?.id).toBe(input.id)
    expect((await roadmapActivity(id)).events).toHaveLength(1)
    await expect(applyRoadmap(phaseCommand(id, 'No autorizado'))).rejects.toMatchObject({
      code: '42501',
    })
    await asUser(editor)
    const result = await applyRoadmap(phaseCommand(id, 'Cambio autorizado'))
    expect(result.phases[0]?.created_by).toBe(editor)
    await expect(
      db.query('update public.roadmap_entries set name = $1 where project_id = $2', [
        'Escritura directa',
        id,
      ]),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      db.query('delete from public.roadmap_activity where project_id = $1', [id]),
    ).rejects.toMatchObject({ code: '42501' })
    await asUser(outsider)
    await expect(readRoadmap(id)).rejects.toMatchObject({ code: '42501' })
    await expect(roadmapActivity(id)).rejects.toMatchObject({ code: '42501' })
    await expect(roadmapBackup(id)).rejects.toMatchObject({ code: '42501' })
    for (const table of ['roadmap_entries', 'roadmap_wbs_links', 'roadmap_activity']) {
      expect(
        (await db.query('select project_id from public.' + table + ' where project_id = $1', [id]))
          .rows,
      ).toEqual([])
    }
    await asUser('', 'anon')
    await expect(readRoadmap(id)).rejects.toMatchObject({ code: '42501' })
  })

  it('recovers V2 backups atomically with stable receipts and no old audit or permissions', async () => {
    const id = await newRoadmapProject()
    const wbs = await createItem(crypto.randomUUID(), null, id)
    const phase = phaseCommand(id, 'Trabajo inicial')
    const milestone = milestoneCommand(id, 'Entregar informe')
    await applyRoadmap(phase)
    await applyRoadmap({
      ...milestone,
      fields: {
        ...milestone.fields,
        phase_id: phase.id,
        wbs_item_ids: [wbs.id],
        progress: 85,
      },
    })
    await applyRoadmap({
      kind: 'archive',
      entity: 'phase',
      projectId: id,
      id: phase.id,
      expectedVersion: 1,
      archived: true,
    })
    const snapshot = await roadmapBackup(id)
    const doc = readImportSource(formatDocumentJson(makeProjectBackup(snapshot)), true)
      .documents[0]!
    const destination = {
      kind: 'new' as const,
      project: { name: 'Copia de investigación', description: '' },
    }
    const request = prepareImport(doc, crypto.randomUUID(), destination, false)
    await expect(sqlImport(request, false)).rejects.toMatchObject({ code: 'PT422' })
    const invalidMilestone = { ...request.roadmap!.milestones[0]!, phase_id: phase.id }
    await expect(
      sqlImport({
        ...request,
        roadmap: {
          ...request.roadmap!,
          milestones: [invalidMilestone],
        },
      }),
    ).rejects.toMatchObject({ code: 'PT422' })
    await asAdmin()
    for (const table of [
      'projects',
      'wbs_items',
      'activity_log',
      'roadmap_entries',
      'roadmap_activity',
    ]) {
      const column = table === 'projects' ? 'id' : 'project_id'
      expect(
        (
          await db.query(
            'select ' + column + ' from public.' + table + ' where ' + column + ' = $1',
            [request.projectId],
          )
        ).rows,
      ).toEqual([])
    }
    await asUser(owner)
    const saved = await sqlImport(request)
    expect(await sqlImport(request)).toEqual(saved)
    expect((await roadmapActivity(request.projectId)).events.map(({ action }) => action)).toEqual([
      'imported',
      'imported',
    ])
    const copy = await roadmapBackup(request.projectId)
    expect(copy.roadmap.milestones[0]).toMatchObject({
      id: request.roadmap?.milestones[0]?.id,
      progress: 85,
      phase_id: copy.roadmap.phases[0]?.id,
      wbs_item_ids: [copy.items[0]!.id],
    })
    expect(copy.roadmap.phases[0]?.archived_at).not.toBeNull()
    const collisions = prepareImport(doc, crypto.randomUUID(), destination, true)
    await expect(sqlImport(collisions)).rejects.toMatchObject({ message: 'import_collision' })
    expect(await roadmapBackup(id)).toEqual(snapshot)
  })
})
