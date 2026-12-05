import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { makeWbsCsv } from '../src/features/wbs/csv'
import {
  formatDocumentJson,
  makeDocument,
  MAX_FILE_BYTES,
  placeImportedItems,
  prepareImport,
  readImportSource,
  summarizeStructure,
  validateImportRequest,
} from '../src/features/wbs/interchange'
import type { WbsDocument } from '../src/features/wbs/interchange'
import { isWebUrl } from '../src/features/wbs/references'
import { buildTree } from '../src/features/wbs/tree'
import { createDemoSeed, demoActorId } from '../src/lib/demo/seed'

const example = readFileSync(new URL('../docs/examples/wbs-demo.json', import.meta.url), 'utf8')
const date = '2026-12-04T00:00:00Z'

function readExample() {
  return readImportSource(example).documents[0]!
}

function snapshot() {
  const { projects, items } = createDemoSeed()
  const archiveRoot = items[1]!
  archiveRoot.archived_at = date
  items[3]!.color = '#c39ab0'
  const reference = {
    id: crypto.randomUUID(),
    wbs_item_id: items[3]!.id,
    title: 'Diseño',
    type: 'technical' as const,
    url: 'https://example.test/diseño',
    created_at: date,
    updated_at: date,
    created_by: demoActorId,
  }
  return { project: projects[0]!, items, references: [reference] }
}

describe('Versioned WBS interchange and backups', () => {
  it('validates the documented example and totals levels and inherited archive markers', () => {
    const result = readImportSource('\uFEFF' + example)
    expect(result.errors).toEqual([])
    expect(summarizeStructure(result.documents[0]!.items)).toEqual({
      depth: 2,
      archivedCount: 1,
      levels: [1, 2, 0, 0],
    })
    expect(readImportSource(example, true).errors[0]).toContain('no una copia')
  })

  it('exports full projects, strips author data and does not mutate stored rows', () => {
    const source = snapshot()
    const before = structuredClone(source)
    const document = makeDocument(source, 'fpm-wbs')
    expect(document.items).toHaveLength(source.items.length)
    expect(document.references).toEqual([
      expect.objectContaining({ wbs_item_id: source.items[3]!.id, type: 'technical' }),
    ])
    const text = formatDocumentJson(document)
    expect(text).not.toMatch(/created_by|"role"|"version"|actor_id|password|token/)
    expect(readImportSource(text).documents[0]).toEqual(document)
    expect(source).toEqual(before)
    const activeOnly = makeDocument(source, 'fpm-wbs', { includeArchived: false })
    expect(activeOnly.items).toHaveLength(source.items.length - 5)
    expect(activeOnly.references).toHaveLength(0)
  })

  it('exports multiple disjoint roots, rebases branches and does not activate inherited archives', () => {
    const source = snapshot()
    const [, archivedParent, archivedLeaf, archivedBranch, child, , activeBranch] = source.items
    const chosen = new Set([archivedLeaf!.id, archivedBranch!.id, child!.id, activeBranch!.id])
    const partial = makeDocument(source, 'fpm-wbs', { branchIds: chosen, includeArchived: true })
    expect(partial.items).toHaveLength(5)
    expect(
      partial.items.filter(({ parent_id }) => !parent_id).map(({ position }) => position),
    ).toEqual([0, 1, 2])
    expect(partial.items.find(({ id }) => id === archivedBranch!.id)).toMatchObject({
      parent_id: null,
      color: '#c39ab0',
      archived_at: archivedParent!.archived_at,
    })
    expect(partial.items.filter(({ id }) => id === child!.id)).toEqual([
      expect.objectContaining({ parent_id: archivedBranch!.id, archived_at: null }),
    ])
    expect(summarizeStructure(partial.items).archivedCount).toBe(4)
    expect(readImportSource(formatDocumentJson(partial)).errors).toEqual([])
  })

  it('keeps project backups complete and reads V1 multi-project demo copies without trusting metadata', () => {
    const source = snapshot()
    const backup = makeDocument(source, 'fpm-project-backup', {
      includeArchived: false,
      branchIds: new Set(),
    })
    expect(readImportSource(formatDocumentJson(backup), true).documents[0]).toEqual(backup)
    expect(backup.items).toHaveLength(source.items.length)

    const otherProject = { ...source.project, id: crypto.randomUUID(), name: 'Otro proyecto' }
    const legacy = JSON.stringify({
      formatVersion: 1,
      projects: [source.project, otherProject],
      items: source.items,
      session: { token: 'not read' },
    })
    const result = readImportSource(legacy, true)
    expect(result).toMatchObject({ legacy: true, errors: [] })
    expect(result.documents[0]?.items).toHaveLength(source.items.length)
    expect(result.documents[1]).toMatchObject({
      project: { name: 'Otro proyecto' },
      items: [],
      references: [],
    })
    expect(JSON.stringify(result)).not.toMatch(/created_by|"role"|token/)
  })

  it('validates structure, formats, positions, size and reference associations before writing', () => {
    const invalid = (modify: (document: WbsDocument) => void, message: RegExp) => {
      const edited = readExample()
      modify(edited)
      const result = readImportSource(JSON.stringify(edited))
      expect(result.documents).toEqual([])
      expect(result.errors.join(' ')).toMatch(message)
    }
    invalid((doc) => {
      doc.items[0]!.parent_id = doc.items[1]!.id
    }, /ciclo/)
    invalid((doc) => {
      doc.items[1]!.parent_id = crypto.randomUUID()
    }, /padre/)
    invalid((doc) => {
      doc.items[2]!.id = doc.items[1]!.id.toUpperCase()
    }, /duplicados/)
    invalid((doc) => {
      doc.items[2]!.position = 0
    }, /misma posición/)
    invalid((doc) => {
      doc.items[2]!.position = -1
    }, /posición/)
    invalid((doc) => {
      doc.items[2]!.id = 'not-a-uuid'
    }, /id/)
    invalid((doc) => {
      doc.items[2]!.created_at = 'ayer'
    }, /fecha de creación/)
    invalid((doc) => {
      doc.items[2]!.description = 'x'.repeat(8001)
    }, /descripción/)
    invalid((doc) => {
      doc.references[0]!.wbs_item_id = crypto.randomUUID()
    }, /asociadas/)
    invalid((doc) => {
      doc.references.push({ ...doc.references[0]! })
    }, /referencias duplicados/)
    invalid((doc) => {
      doc.references[0]!.url = 'data:text/plain,unsafe'
    }, /URL/)
    invalid((doc) => {
      doc.references[0]!.type = 'custom: '
    }, /tipo/)
    invalid((doc) => {
      let parent = doc.items[1]!
      for (let depth = 3; depth <= 5; depth += 1) {
        const child = { ...parent, id: crypto.randomUUID(), parent_id: parent.id }
        doc.items.push(child)
        parent = child
      }
    }, /cuatro niveles/)
    expect(
      readImportSource(example.replace('"schemaVersion": 1', '"schemaVersion": 2')).errors[0],
    ).toMatch(/esquema/)
    expect(readImportSource('{oops').errors[0]).toContain('JSON válido')
    expect(readImportSource(' '.repeat(MAX_FILE_BYTES + 1)).errors[0]).toContain('8 MiB')
  })

  it('remaps IDs, preserves links and archive state, and validates the current destination version', () => {
    const original = readExample()
    const source = snapshot()
    const target = source.items[0]!
    const request = prepareImport(
      original,
      source.project.id,
      {
        kind: 'branch',
        parentId: target.id,
        expectedVersion: target.version,
      },
      true,
    )
    expect(validateImportRequest(request)).toEqual(request)
    const [root, child, archived] = request.items
    expect(root?.id).not.toBe(original.items[0]!.id)
    expect(child?.parent_id).toBe(root?.id)
    expect(request.references[0]).toMatchObject({ wbs_item_id: child?.id })
    expect(archived?.archived_at).toBe(date)
    const result = placeImportedItems(request, source.items, demoActorId)
    expect(result.find(({ id }) => id === root?.id)).toMatchObject({
      parent_id: target.id,
      position: 3,
      version: 1,
    })
    expect(() => placeImportedItems(request, [{ ...target, version: 2 }], demoActorId)).toThrow(
      /otra sesión/,
    )
    expect(() =>
      validateImportRequest({
        ...request,
        references: [{ ...request.references[0]!, wbs_item_id: target.id }],
      }),
    ).toThrow(/Revisa los datos/)
    const recovered = prepareImport(
      { ...original, format: 'fpm-project-backup' },
      crypto.randomUUID(),
      { kind: 'new', project: original.project },
      true,
    )
    expect(recovered.items.map(({ id }) => id)).toEqual(original.items.map(({ id }) => id))
    expect(recovered.references[0]?.id).toBe(original.references[0]!.id)
  })
})

describe('CSV and web links', () => {
  it('escapes Unicode, formulas, delimiters, quotes and line breaks without changing source data', () => {
    const { items } = snapshot()
    const root = items[0]!
    root.name = '+Cosecha, café "andino"'
    root.description = '\tprimera línea\nsegunda línea'
    root.deliverable = '  =SUM(1,2)'
    root.acceptance_notes = '@resultado'
    const tree = buildTree(items)
    const selected = tree.find(({ item }) => item.id === items[1]!.id)!
    const csv = makeWbsCsv(tree, [tree[0]!, selected])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('"Código del elemento superior"')
    expect(csv).toContain("'+Cosecha")
    expect(csv).toContain('café ""andino""')
    expect(csv).toContain("'\tprimera línea\nsegunda línea")
    expect(csv).toContain("'  =SUM(1,2)")
    expect(csv).toContain("'@resultado")
    expect(csv).toContain('andino"" / Arquitectura de la aplicación')
    expect(csv).toContain('"Archivado"')
    expect(root.name).toBe('+Cosecha, café "andino"')
  })

  it.each([
    'javascript:alert(1)',
    'data:text/plain,abc',
    'file:///a',
    'https://usuario:clave@example.test/',
    'https://example.test:65536',
    'https://[::::]',
    'https://example.test\\r',
    'https://example.test/a b',
    'https://127.01.0.1/',
    'https://0x7f000001',
    'http://intranet/a\nb',
  ])('rejects invalid or unsafe URL %s', (url) => expect(isWebUrl(url)).toBe(false))

  it('accepts normal HTTP(S) links without rewriting stored URLs', () => {
    expect(isWebUrl('https://example.test/guía?q=café#parte')).toBe(true)
    expect(isWebUrl('http://[::1]:5173/documento')).toBe(true)
    expect(isWebUrl('http://127.0.0.1:5173/')).toBe(true)
  })
})
