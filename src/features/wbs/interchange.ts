import { z } from 'zod'
import { WorkspaceError } from '../../lib/errors'
import { findBacklogError, portableBacklog, remapBacklog } from '../backlog/interchange'
import { portableBacklogSchema, taskSchema } from '../backlog/model'
import { projectFieldsSchema, projectRecordSchema } from '../projects/model'
import { findRoadmapError, portableRoadmap, remapRoadmap } from '../roadmap/interchange'
import { portableRoadmapSchema, roadmapSnapshotSchema } from '../roadmap/model'
import { itemFieldsSchema, itemSchema, MAX_DEPTH } from './model'
import type { WbsItem } from './model'
import { referenceFieldsSchema, referenceSchema } from './references'
import { assertActiveParent, buildTree } from './tree'
import type { TreeRow } from './tree'
import type { ReservedPosition } from './batch'

export const MAX_FILE_BYTES = 8 * 1024 * 1024
export const MAX_IMPORT_ITEMS = 2000
export const MAX_IMPORT_REFERENCES = 4000
const MAX_POSITION = 2147483647

const uuid = z.uuid().transform((value) => value.toLowerCase())
const minimumDate = Date.parse('0001-01-01T00:00:00Z')
const maximumDate = Date.parse('+010000-01-01T00:00:00Z')
const date = z.iso.datetime({ offset: true }).refine((value) => {
  const time = Date.parse(value)
  return (
    !value.startsWith('0000-') &&
    time >= minimumDate &&
    time < maximumDate &&
    !/[+-](1[6-9]|2[0-3]):[0-5][0-9]$/.test(value)
  )
}, 'Usa una fecha ISO 8601 válida.')
const portableDates = { created_at: date, updated_at: date }
const portableText = (value: string) => !/[\0\p{Cs}]/u.test(value)

const portableProjectFields = projectFieldsSchema.refine(
  ({ name, description }) => portableText(name) && portableText(description),
  'El proyecto contiene caracteres no válidos.',
)
const portableProjectSchema = portableProjectFields.safeExtend({ id: uuid })
const portableItemSchema = itemFieldsSchema
  .extend({
    id: uuid,
    parent_id: uuid.nullable(),
    position: z.int().min(0).max(MAX_POSITION),
    color: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .nullable(),
    archived_at: date.nullable(),
    ...portableDates,
  })
  .refine(
    ({ name, description, deliverable, acceptance_notes }) =>
      [name, description, deliverable, acceptance_notes].every(portableText),
    'El elemento contiene caracteres no válidos.',
  )
const portableReferenceSchema = referenceFieldsSchema.extend({
  id: uuid,
  wbs_item_id: uuid,
  ...portableDates,
})

const structureFields = {
  items: z.array(portableItemSchema).max(MAX_IMPORT_ITEMS),
  references: z.array(portableReferenceSchema).max(MAX_IMPORT_REFERENCES),
}
const legacyDocumentSchema = z.object({
  // These format IDs are a compatibility contract, not the product name.
  format: z.enum(['fpm-wbs', 'fpm-project-backup']),
  schemaVersion: z.literal(1),
  exportedAt: date,
  project: portableProjectSchema,
  ...structureFields,
  roadmap: z.never().optional(),
  backlog: z.never().optional(),
})
const backupDocumentSchema = legacyDocumentSchema.extend({
  format: z.literal('fpm-project-backup'),
  schemaVersion: z.literal(2),
  roadmap: portableRoadmapSchema,
})
const backlogDocumentSchema = backupDocumentSchema.extend({
  schemaVersion: z.literal(3),
  backlog: portableBacklogSchema,
})
const documentSchema = z.discriminatedUnion('schemaVersion', [
  legacyDocumentSchema,
  backupDocumentSchema,
  backlogDocumentSchema,
])

const legacySchema = z.object({
  formatVersion: z.literal(1),
  projects: z.array(portableProjectSchema.safeExtend({ archived_at: date.nullable() })).max(1000),
  items: z.array(portableItemSchema.safeExtend({ project_id: uuid })).max(MAX_IMPORT_ITEMS),
  references: structureFields.references.optional().default([]),
})
const demoBackupSchema = z.object({
  formatVersion: z.literal(2),
  projects: z
    .array(
      z.object({
        archived: z.boolean(),
        backup: z.union([backupDocumentSchema, backlogDocumentSchema]),
      }),
    )
    .max(1000),
})

const destinationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new'), project: portableProjectFields }),
  z.object({ kind: z.literal('root') }),
  z.object({ kind: z.literal('branch'), parentId: uuid, expectedVersion: z.int().positive() }),
])
const importRequestSchema = z.object({
  requestId: uuid,
  projectId: uuid,
  destination: destinationSchema,
  ...structureFields,
  roadmap: portableRoadmapSchema.optional(),
  backlog: portableBacklogSchema.optional(),
})

export const projectSnapshotSchema = z.object({
  project: projectRecordSchema,
  items: z.array(itemSchema),
  references: z.array(referenceSchema),
})
export const projectBackupSnapshotSchema = projectSnapshotSchema.extend({
  roadmap: roadmapSnapshotSchema,
  backlog: z.array(taskSchema).optional(),
})

export type ProjectSnapshot = z.infer<typeof projectSnapshotSchema>
export type ProjectBackupSnapshot = z.infer<typeof projectBackupSnapshotSchema>
export type PortableItem = z.infer<typeof portableItemSchema>
export type PortableReference = z.infer<typeof portableReferenceSchema>
export type WbsDocument = z.infer<typeof documentSchema>
export type ImportRequest = z.infer<typeof importRequestSchema>
export type ImportDestination = z.infer<typeof destinationSchema>
export type ImportSource = { documents: WbsDocument[]; legacy: boolean; errors: string[] }

const paths = {
  project: 'proyecto',
  projects: 'proyectos',
  items: 'elementos',
  references: 'referencias',
  backlog: 'tareas',
  parent_id: 'elemento superior',
  wbs_item_id: 'elemento asociado',
  created_at: 'fecha de creación',
  updated_at: 'fecha de modificación',
  archived_at: 'fecha de archivado',
  title: 'título',
  type: 'tipo',
  url: 'URL',
  name: 'nombre',
  description: 'descripción',
  deliverable: 'entregable',
  acceptance_notes: 'criterios de aceptación',
  position: 'posición',
  color: 'color',
}
function fieldErrors(error: z.ZodError) {
  const messages = error.issues.slice(0, 10).map(({ path, code, message }) => {
    if (code === 'too_big' && path.length === 1) {
      if (path[0] === 'items') return 'El archivo admite hasta 2000 elementos.'
      if (path[0] === 'references') return 'El archivo admite hasta 4000 referencias.'
    }
    const field = path
      .map((key) =>
        typeof key === 'number'
          ? 'fila ' + (key + 1)
          : (paths[key as keyof typeof paths] ?? String(key)),
      )
      .join(' / ')
    const detail =
      code === 'too_big' || code === 'too_small'
        ? 'Revisa la longitud o el límite permitido.'
        : 'Revisa el tipo, formato o valor requerido.'
    return (field || 'Archivo') + ': ' + (code === 'custom' ? message : detail)
  })
  if (error.issues.length > messages.length)
    messages.push('Se muestran los primeros 10 errores. Corrígelos y vuelve a validar el archivo.')
  return messages
}

function findStructureError({
  items,
  references,
  roadmap,
  backlog,
}: Pick<WbsDocument, 'items' | 'references' | 'roadmap' | 'backlog'>) {
  const nodes = new Map(items.map((item) => [item.id, item]))
  if (nodes.size !== items.length) return 'Hay identificadores de elementos duplicados.'
  if (new Set(references.map(({ id }) => id)).size !== references.length)
    return 'Hay identificadores de referencias duplicados.'
  if (references.some(({ wbs_item_id }) => !nodes.has(wbs_item_id)))
    return 'Hay referencias asociadas a elementos que no están en el archivo.'

  const positions = new Set<string>()
  for (const item of items) {
    const position = (item.parent_id ?? 'root') + ':' + item.position
    if (positions.has(position)) return 'Dos elementos hermanos tienen la misma posición.'
    positions.add(position)

    const seen = new Set([item.id])
    let parentId = item.parent_id
    while (parentId) {
      const parent = nodes.get(parentId)
      if (!parent)
        return 'El elemento «' + item.name + '» tiene un padre que no figura en el archivo.'
      if (seen.has(parentId)) return 'Se detectó un ciclo en la rama de «' + item.name + '».'
      seen.add(parentId)
      if (seen.size > MAX_DEPTH) return 'La rama de «' + item.name + '» supera los cuatro niveles.'
      parentId = parent.parent_id
    }
  }
  const itemIds = new Set(nodes.keys())
  const roadmapError = roadmap ? findRoadmapError(roadmap, itemIds) : null
  if (roadmapError) return roadmapError
  return backlog
    ? findBacklogError(backlog, itemIds, new Set(roadmap?.milestones.map(({ id }) => id)))
    : null
}

export function readImportSource(text: string, backupOnly = false): ImportSource {
  const failure = (errors: string[]) => ({ documents: [], legacy: false, errors })
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES)
    return failure(['El archivo supera el límite de 8 MiB. Divide la estructura en ramas.'])
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return failure(['El archivo no es JSON válido. Corrige la sintaxis y vuelve a seleccionarlo.'])
  }
  if (typeof raw !== 'object' || raw === null)
    return failure([
      'El archivo debe contener un objeto de intercambio WBS o una copia compatible.',
    ])

  if ('formatVersion' in raw && !('format' in raw)) {
    if (raw.formatVersion === 2) {
      const parsed = demoBackupSchema.safeParse(raw)
      if (!parsed.success) return failure(fieldErrors(parsed.error))
      const projects = new Set<string>()
      const documents: WbsDocument[] = []
      for (const { archived, backup } of parsed.data.projects) {
        const problem = findStructureError(backup)
        if (problem) return failure([backup.project.name + ': ' + problem])
        if (projects.has(backup.project.id))
          return failure(['La copia tiene proyectos con identificadores duplicados.'])
        projects.add(backup.project.id)
        if (!archived) documents.push(backup)
      }
      if (!documents.length)
        return failure(['La copia no contiene proyectos activos recuperables.'])
      return { documents, legacy: false, errors: [] }
    }
    if (raw.formatVersion !== 1)
      return failure(['La versión de la copia de demostración no es compatible.'])
    const parsed = legacySchema.safeParse(raw)
    if (!parsed.success) return failure(fieldErrors(parsed.error))
    const { projects, items, references } = parsed.data
    const exportedAt = new Date().toISOString() // The old envelope had no export timestamp.
    if (new Set(projects.map(({ id }) => id)).size !== projects.length)
      return failure(['La copia tiene proyectos con identificadores duplicados.'])
    const projectIds = new Set(projects.map(({ id }) => id))
    const itemIds = new Set(items.map(({ id }) => id))
    if (
      itemIds.size !== items.length ||
      new Set(references.map(({ id }) => id)).size !== references.length
    )
      return failure(['La copia tiene identificadores de elementos o referencias duplicados.'])
    if (
      items.some(({ project_id }) => !projectIds.has(project_id)) ||
      references.some(({ wbs_item_id }) => !itemIds.has(wbs_item_id))
    )
      return failure(['La copia contiene elementos o referencias sin un proyecto válido.'])

    const documents: WbsDocument[] = []
    for (const { archived_at, ...project } of projects) {
      const entries = items.filter(({ project_id }) => project_id === project.id)
      const ids = new Set(entries.map(({ id }) => id))
      const document: WbsDocument = {
        format: 'fpm-project-backup',
        schemaVersion: 1,
        exportedAt,
        project,
        items: entries.map((item) => portableItemSchema.parse(item)),
        references: references.filter(({ wbs_item_id }) => ids.has(wbs_item_id)),
      }
      const problem = findStructureError(document)
      if (problem) return failure([project.name + ': ' + problem])
      if (!archived_at) documents.push(document)
    }
    if (!documents.length) return failure(['La copia no contiene proyectos activos recuperables.'])
    return { documents, legacy: true, errors: [] }
  }

  if (!('format' in raw) || (raw.format !== 'fpm-wbs' && raw.format !== 'fpm-project-backup'))
    return failure(['El formato no corresponde a un intercambio WBS ni a una copia compatible.'])
  if (
    !('schemaVersion' in raw) ||
    (raw.schemaVersion !== 1 &&
      !(
        (raw.schemaVersion === 2 || raw.schemaVersion === 3) &&
        raw.format === 'fpm-project-backup'
      ))
  )
    return failure(['Versión de esquema no compatible con este formato.'])
  if (backupOnly && raw.format !== 'fpm-project-backup')
    return failure([
      'Este archivo es una estructura WBS, no una copia. Impórtalo desde la barra WBS.',
    ])
  const parsed = documentSchema.safeParse(raw)
  if (!parsed.success) return failure(fieldErrors(parsed.error))
  const problem = findStructureError(parsed.data)
  if (problem) return failure([problem])
  return { documents: [parsed.data], legacy: false, errors: [] }
}

export function summarizeStructure(items: PortableItem[]) {
  const byId = new Map(items.map((item) => [item.id, item]))
  const levels = [0, 0, 0, 0]
  let archivedCount = 0
  for (const item of items) {
    let depth = 1
    let archived = Boolean(item.archived_at)
    let parent = item.parent_id ? byId.get(item.parent_id) : undefined
    while (parent) {
      depth += 1
      archived ||= Boolean(parent.archived_at)
      parent = parent.parent_id ? byId.get(parent.parent_id) : undefined
    }
    levels[depth - 1]! += 1
    if (archived) archivedCount += 1
  }
  const depth = levels.reduce((deepest, count, index) => (count ? index + 1 : deepest), 0)
  return { levels, archivedCount, depth }
}

export function makeDocument(
  snapshot: ProjectSnapshot,
  format: WbsDocument['format'],
  scope: { includeArchived: boolean; branchIds?: ReadonlySet<string> } = { includeArchived: true },
): WbsDocument {
  const includeArchived = format === 'fpm-project-backup' || scope.includeArchived
  const branchIds = format === 'fpm-wbs' ? scope.branchIds : undefined
  const { id, name, description } = snapshot.project
  if (findStructureError(snapshot)) throw new WorkspaceError('export_invalid')
  const tree = buildTree(snapshot.items)
  const included = new Set<string>()
  const byId = new Map(tree.map((row) => [row.item.id, row.item]))
  let partialRootPosition = 0
  const items: PortableItem[] = []
  for (const { item, archived, archivedAncestorId } of tree) {
    const parentIncluded = item.parent_id !== null && included.has(item.parent_id)
    if (branchIds && !parentIncluded && !branchIds.has(item.id)) continue
    if (!includeArchived && archived) continue
    const rebase = Boolean(branchIds && !parentIncluded)
    items.push({
      id: item.id,
      parent_id: rebase ? null : item.parent_id,
      position: rebase ? partialRootPosition++ : item.position,
      name: item.name,
      description: item.description,
      deliverable: item.deliverable,
      acceptance_notes: item.acceptance_notes,
      color: item.color,
      created_at: item.created_at,
      updated_at: item.updated_at,
      archived_at:
        item.archived_at ??
        (rebase && archivedAncestorId ? (byId.get(archivedAncestorId)?.archived_at ?? null) : null),
    })
    included.add(item.id)
  }
  return {
    format,
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    project: { id, name, description },
    items,
    references: snapshot.references.flatMap(
      ({ id, wbs_item_id, title, type, url, created_at, updated_at }) =>
        included.has(wbs_item_id)
          ? [{ id, wbs_item_id, title, type, url, created_at, updated_at }]
          : [],
    ),
  }
}

export function formatDocumentJson(document: WbsDocument) {
  if (
    document.items.length > MAX_IMPORT_ITEMS ||
    document.references.length > MAX_IMPORT_REFERENCES
  )
    throw new WorkspaceError('import_limit')
  if (!documentSchema.safeParse(document).success || findStructureError(document))
    throw new WorkspaceError('export_invalid')
  const json = JSON.stringify(document, null, 2) + '\n'
  if (new TextEncoder().encode(json).length > MAX_FILE_BYTES)
    throw new WorkspaceError('import_limit')
  return json
}

export function makeProjectBackup(snapshot: ProjectBackupSnapshot) {
  // The old projection remains the source of truth for WBS ordering and portable reference fields.
  const { roadmap, backlog, ...wbs } = snapshot
  const portable = portableRoadmap(roadmap)
  if (!portable.success) throw new WorkspaceError('export_invalid')
  const base = {
    ...makeDocument(wbs, 'fpm-project-backup'),
    format: 'fpm-project-backup',
    roadmap: portable.data,
  }
  const tasks = backlog && portableBacklog(backlog)
  if (tasks && !tasks.success) throw new WorkspaceError('export_invalid')
  const backup = tasks
    ? backlogDocumentSchema.safeParse({ ...base, schemaVersion: 3, backlog: tasks.data })
    : backupDocumentSchema.safeParse({ ...base, schemaVersion: 2 })
  if (!backup.success || findStructureError(backup.data)) throw new WorkspaceError('export_invalid')
  return backup.data
}

export function prepareImport(
  document: WbsDocument,
  projectId: string,
  destination: ImportDestination,
  preserveIds: boolean,
): ImportRequest {
  const keep = preserveIds && document.format === 'fpm-project-backup' && destination.kind === 'new'
  const ids = new Map(document.items.map(({ id }) => [id, keep ? id : crypto.randomUUID()]))
  const roadmap = document.roadmap && remapRoadmap(document.roadmap, ids, keep)
  const milestoneIds = new Map(
    document.roadmap?.milestones.map(({ id }, index) => [id, roadmap!.milestones[index]!.id]),
  )
  return {
    requestId: crypto.randomUUID(),
    projectId,
    destination,
    items: document.items.map((item) => ({
      ...item,
      id: ids.get(item.id)!,
      parent_id: item.parent_id ? ids.get(item.parent_id)! : null,
    })),
    references: document.references.map((reference) => ({
      ...reference,
      id: keep ? reference.id : crypto.randomUUID(),
      wbs_item_id: ids.get(reference.wbs_item_id)!,
    })),
    ...(roadmap && { roadmap }),
    ...(document.backlog && { backlog: remapBacklog(document.backlog, ids, milestoneIds, keep) }),
  }
}

export function validateImportRequest(input: ImportRequest) {
  const parsed = importRequestSchema.safeParse(input)
  if (
    !parsed.success ||
    findStructureError(parsed.data) ||
    (parsed.data.roadmap && parsed.data.destination.kind !== 'new') ||
    (parsed.data.backlog && (!parsed.data.roadmap || parsed.data.destination.kind !== 'new')) ||
    (!parsed.data.items.length && parsed.data.destination.kind !== 'new')
  )
    throw new WorkspaceError('invalid_input')
  if (new TextEncoder().encode(JSON.stringify(parsed.data)).length > MAX_FILE_BYTES)
    throw new WorkspaceError('import_limit')
  return parsed.data
}

export function placeImportedItems(
  input: ImportRequest,
  current: WbsItem[],
  actor: string,
  reserved: ReservedPosition[] = [],
) {
  const parentId = input.destination.kind === 'branch' ? input.destination.parentId : null
  if (input.destination.kind === 'branch') {
    const tree = buildTree(current)
    assertActiveParent(tree, parentId, true)
    const parent = tree.find(({ item }) => item.id === parentId)!
    if (parent.item.version !== input.destination.expectedVersion)
      throw new WorkspaceError('conflict')
    if (parent.depth + summarizeStructure(input.items).depth > MAX_DEPTH)
      throw new WorkspaceError('invalid_depth')
  }
  const firstPosition = [...current, ...reserved].reduce(
    (next, item) => (item.parent_id === parentId ? Math.max(next, item.position + 1) : next),
    0,
  )
  const nextPositions = new Map<string | null, number>([[null, firstPosition]])
  return [...input.items]
    .sort((a, b) => a.position - b.position)
    .map((item): WbsItem => {
      const position = nextPositions.get(item.parent_id) ?? 0
      if (position > MAX_POSITION) throw new WorkspaceError('invalid_input')
      nextPositions.set(item.parent_id, position + 1)
      return {
        ...item,
        parent_id: item.parent_id ?? parentId,
        position,
        project_id: input.projectId,
        created_by: actor,
        version: 1,
      }
    })
}

export function validateImportTarget(depth: number, target: TreeRow | undefined) {
  return !target || target.archived || target.depth + depth > MAX_DEPTH
    ? 'Selecciona una rama activa donde la estructura no supere cuatro niveles.'
    : null
}
