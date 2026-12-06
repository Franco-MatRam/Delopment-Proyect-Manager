import { describe, expect, it } from 'vitest'
import {
  dayMarker,
  monthIndex,
  scheduleMark,
  timelineWindow,
} from '../src/features/roadmap/calendar'
import {
  emptyMilestone,
  emptyPhase,
  milestoneFieldsSchema,
  phaseFieldsSchema,
} from '../src/features/roadmap/model'
import type { RoadmapMilestone, RoadmapPhase, RoadmapSnapshot } from '../src/features/roadmap/model'
import { initialFilters, roadmapGroups, roadmapNeighbors } from '../src/features/roadmap/views'
import {
  formatDocumentJson,
  makeDocument,
  makeProjectBackup,
  prepareImport,
  readImportSource,
  validateImportRequest,
} from '../src/features/wbs/interchange'
import { createDemoSeed } from '../src/lib/demo/seed'

const workspace = createDemoSeed()
const project = workspace.projects[0]!
const wbs = workspace.items[0]!
const base = {
  project_id: project.id,
  created_by: project.created_by,
  created_at: project.created_at,
  updated_at: project.updated_at,
  archived_at: null,
  version: 1,
  position: 0,
}
const phase: RoadmapPhase = {
  ...emptyPhase,
  ...base,
  id: crypto.randomUUID(),
  name: 'Validación práctica',
  start_on: '2026-12-10',
  end_on: '2027-01-20',
}
const milestone: RoadmapMilestone = {
  ...emptyMilestone,
  ...base,
  id: crypto.randomUUID(),
  name: 'Entrega de resultados',
  phase_id: phase.id,
  priority: 'high',
  status: 'in_progress',
  progress: 45,
  notes: 'Incluye anexos',
  target_on: '2026-12-20',
  wbs_item_ids: [wbs.id],
  references: [{ title: 'Método', url: 'https://example.test/metodo', type: 'custom:Método' }],
}
const snapshot: RoadmapSnapshot = { phases: [phase], milestones: [milestone] }

describe('Roadmap validation', () => {
  it('accepts no dates and independent status and progress, but validates calendar days, ranges and links', () => {
    expect(phaseFieldsSchema.safeParse({ ...emptyPhase, name: 'Fase' }).success).toBe(true)
    expect(phaseFieldsSchema.safeParse({ ...phase, end_on: '2026-12-09' }).success).toBe(false)
    expect(phaseFieldsSchema.safeParse({ ...phase, start_on: '2026-02-29' }).success).toBe(false)
    expect(phaseFieldsSchema.safeParse({ ...phase, start_on: '0000-01-01' }).success).toBe(false)
    expect(
      milestoneFieldsSchema.safeParse({
        ...milestone,
        target_on: null,
        progress: 0,
        status: 'completed',
      }).success,
    ).toBe(true)
    for (const progress of [-1, 100.5, 101, NaN]) {
      expect(milestoneFieldsSchema.safeParse({ ...milestone, progress }).success).toBe(false)
    }
    expect(milestoneFieldsSchema.safeParse({ ...milestone, status: 'new-status' }).success).toBe(
      false,
    )
    expect(milestoneFieldsSchema.safeParse({ ...milestone, priority: 'urgent' }).success).toBe(
      false,
    )
    expect(
      milestoneFieldsSchema.safeParse({
        ...milestone,
        wbs_item_ids: [wbs.id, wbs.id.toUpperCase()],
      }).success,
    ).toBe(false)
    expect(
      milestoneFieldsSchema.safeParse({
        ...milestone,
        references: [{ title: 'Inválida', type: 'link', url: 'file:///private' }],
      }).success,
    ).toBe(false)
  })
})

describe('Roadmap projections', () => {
  it('retains grouping through search and filters and respects effective archive and stored order', () => {
    const first = { ...milestone, id: crypto.randomUUID(), position: 3, status: 'planned' as const }
    const data = { phases: [phase], milestones: [first, milestone] }
    expect(
      roadmapGroups(data, { ...initialFilters, search: 'validacion', status: 'in_progress' }),
    ).toEqual([{ phase, showPhase: false, milestones: [milestone] }])
    expect(roadmapGroups(data, { ...initialFilters, search: 'anexos', priority: 'low' })).toEqual(
      [],
    )
    expect(roadmapNeighbors(data, milestone)).toEqual({ previous: undefined, next: first })
    const archived = { ...phase, archived_at: base.updated_at }
    const archivedData = { ...data, phases: [archived] }
    expect(roadmapGroups(archivedData, initialFilters)).toEqual([])
    expect(
      roadmapGroups(archivedData, { ...initialFilters, archived: true })[0]?.milestones,
    ).toEqual([milestone, first])
  })

  it('clips intervals by real calendar days, places markers and never invents dates', () => {
    const months = timelineWindow(monthIndex('2027-01-01'), 'months')
    expect(months.cells).toHaveLength(6)
    expect(months.cells[0]!.size).toBeGreaterThan(months.cells[1]!.size)
    expect(scheduleMark(phase, months)).toMatchObject({ shape: 'interval', left: 0 })
    expect(scheduleMark({ ...phase, end_on: null }, months)).toBeNull()
    expect(scheduleMark({ ...phase, start_on: null }, months)).toMatchObject({ shape: 'endpoint' })
    expect(scheduleMark({ ...milestone, target_on: null }, months)).toBeNull()
    expect(dayMarker('2027-07-01', months)).toBeNull()
    const quarters = timelineWindow(monthIndex('2026-12-12'), 'quarters')
    expect(quarters.cells.map(({ label }) => label)).toEqual([
      'T4 · 2026',
      'T1 · 2027',
      'T2 · 2027',
      'T3 · 2027',
    ])
    expect(scheduleMark(milestone, quarters)).toMatchObject({ shape: 'diamond' })
    expect(timelineWindow(-1, 'months').index).toBe(12)
    expect(timelineWindow(120001, 'quarters').index).toBe(monthIndex('9999-01-01'))
  })
})

describe('Roadmap backups', () => {
  const wbsSnapshot = { project, items: workspace.items, references: workspace.references }
  const backup = makeProjectBackup({ ...wbsSnapshot, roadmap: snapshot })
  const destination = { kind: 'new' as const, project: { name: 'Copia', description: '' } }

  it('exports the full project, remaps both ends of links and strips private or operational metadata', () => {
    const json = formatDocumentJson(backup)
    expect(json).not.toMatch(/"created_by"|"version"|"role"|activity/)
    expect(readImportSource(json, true)).toMatchObject({ errors: [], documents: [backup] })
    const request = prepareImport(backup, crypto.randomUUID(), destination, false)
    expect(request.roadmap?.phases[0]?.id).not.toBe(phase.id)
    expect(request.roadmap?.milestones[0]).toMatchObject({
      phase_id: request.roadmap?.phases[0]?.id,
      wbs_item_ids: [request.items[0]!.id],
      references: milestone.references,
      progress: 45,
    })
    expect(validateImportRequest(request)).toEqual(request)
    const preserved = prepareImport(backup, crypto.randomUUID(), destination, true)
    expect(preserved.roadmap).toEqual(backup.roadmap)
  })

  it('accepts V0.1.1 and rejects invalid V2 graphs without allowing partial restores', () => {
    const legacy = makeDocument(wbsSnapshot, 'fpm-project-backup')
    const parsed = readImportSource(formatDocumentJson(legacy), true)
    expect(parsed.documents[0]?.roadmap).toBeUndefined()
    expect(parsed.errors).toEqual([])
    const partial = makeDocument(wbsSnapshot, 'fpm-wbs')
    expect(
      readImportSource(JSON.stringify({ ...partial, schemaVersion: 2, roadmap: backup.roadmap }))
        .errors,
    ).not.toEqual([])
    const invalid = { ...backup, roadmap: { ...backup.roadmap, phases: [] } }
    expect(readImportSource(JSON.stringify(invalid)).errors[0]).toMatch(/fase que no figura/)
    expect(
      readImportSource(
        JSON.stringify({
          ...backup,
          roadmap: {
            ...backup.roadmap,
            milestones: [{ ...backup.roadmap.milestones[0], wbs_item_ids: [crypto.randomUUID()] }],
          },
        }),
      ).errors[0],
    ).toMatch(/vínculo WBS que no figura/)
    const request = prepareImport(backup, crypto.randomUUID(), destination, false)
    expect(() => validateImportRequest({ ...request, destination: { kind: 'root' } })).toThrow()
  })

  it('recovers V2 demo envelopes one project at a time and omits archived projects from the picker', () => {
    const another = {
      ...backup,
      project: { ...backup.project, id: crypto.randomUUID(), name: 'Otro' },
    }
    const content = {
      formatVersion: 2,
      projects: [
        { archived: false, backup },
        { archived: true, backup: another },
      ],
    }
    expect(readImportSource(JSON.stringify(content), true)).toMatchObject({
      errors: [],
      documents: [backup],
    })
    content.projects[1]!.backup = backup
    expect(readImportSource(JSON.stringify(content)).errors[0]).toMatch(
      /proyectos con identificadores duplicados/,
    )
  })
})
