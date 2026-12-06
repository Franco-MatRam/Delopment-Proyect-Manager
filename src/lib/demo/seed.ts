import type { Project, ProjectRecord } from '../../features/projects/model'
import type { RoadmapEvent } from '../../features/roadmap/activity'
import type { RoadmapSnapshot } from '../../features/roadmap/model'
import type { ActivityEvent } from '../../features/wbs/activity'
import type { ReservedPosition } from '../../features/wbs/batch'
import type { WbsItem } from '../../features/wbs/model'
import type { WbsReference } from '../../features/wbs/references'

const actorId = '86faa8c4-7cc1-483d-a043-caf3dfd316e0'
const projectId = '8e03d8cb-0a33-45e6-abe8-7be86e217431'
const seedDate = '2026-12-03T00:00:00.000Z'

function seedId(index: number) {
  return `70ff0000-b5d8-40b7-b7ff-${String(index).padStart(12, '0')}`
}

export const demoFocusId = seedId(5)
export const demoActorId = actorId

export type DemoWorkspace = {
  formatVersion: 1
  projects: Project[]
  items: WbsItem[]
  references: WbsReference[]
  activity: ActivityEvent[]
  reservedPositions: (ReservedPosition & { project_id: string })[]
  imports: { id: string; fingerprint: string }[]
  roadmap: RoadmapSnapshot
  roadmapActivity: RoadmapEvent[]
}

function seedItem(
  index: number,
  parentIndex: number | null,
  position: number,
  name: string,
  notes: Partial<Pick<WbsItem, 'description' | 'deliverable' | 'acceptance_notes'>> = {},
): WbsItem {
  return {
    id: seedId(index),
    project_id: projectId,
    parent_id: parentIndex === null ? null : seedId(parentIndex),
    name,
    description: '',
    deliverable: '',
    acceptance_notes: '',
    position,
    color: null,
    created_by: actorId,
    created_at: seedDate,
    updated_at: seedDate,
    archived_at: null,
    version: 1,
    ...notes,
  }
}

export function createDemoSeed(): DemoWorkspace {
  const project: ProjectRecord = {
    id: projectId,
    name: 'Proyecto de software',
    description: 'Ejemplo de alcance y entregables para crear y publicar una aplicación.',
    created_by: actorId,
    created_at: seedDate,
    updated_at: seedDate,
    archived_at: null,
  }
  return {
    formatVersion: 1,
    projects: [{ ...project, role: 'owner' }],
    references: [],
    activity: [],
    reservedPositions: [],
    imports: [],
    roadmap: { phases: [], milestones: [] },
    roadmapActivity: [],
    items: [
      seedItem(1, null, 0, 'Diseño de la solución'),
      seedItem(2, 1, 0, 'Arquitectura de la aplicación'),
      seedItem(3, 2, 0, 'Evaluación técnica'),
      seedItem(4, 2, 1, 'Modelo de datos'),
      seedItem(5, 4, 0, 'Esquema de la base de datos', {
        description: 'Definición de entidades, relaciones y restricciones de integridad.',
        deliverable: 'Diagrama de datos y especificación de las tablas.',
        acceptance_notes:
          'Cada tabla tiene una clave primaria y sus relaciones están documentadas.',
      }),
      seedItem(6, 4, 1, 'Migraciones de base de datos'),
      seedItem(7, 1, 1, 'Prototipo de interfaz'),
      seedItem(8, 1, 2, 'Requisitos funcionales'),
      seedItem(9, null, 1, 'Desarrollo de software'),
      seedItem(10, null, 2, 'Pruebas y validación'),
      seedItem(11, null, 3, 'Salida a producción'),
    ],
  }
}
