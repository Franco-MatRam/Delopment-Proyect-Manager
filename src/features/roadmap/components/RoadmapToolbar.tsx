import { CalendarDays, List, Search, X } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { priorityLabels, statusLabels } from '../model'
import type { RoadmapPhase } from '../model'
import { byPosition } from '../views'
import type { RoadmapFilters } from '../views'

export type RoadmapView = 'list' | 'timeline'

export function RoadmapToolbar({
  view,
  onView,
  filters,
  onFilters,
  phases,
}: {
  view: RoadmapView
  onView: (view: RoadmapView) => void
  filters: RoadmapFilters
  onFilters: (filters: RoadmapFilters) => void
  phases: RoadmapPhase[]
}) {
  return (
    <div className="roadmap-tools">
      <div className="wbs-toolbar roadmap-toolbar">
        <div className="view-switch" role="group" aria-label="Vista del Roadmap">
          <button
            type="button"
            className={'view-button' + (view === 'list' ? ' view-current' : '')}
            aria-pressed={view === 'list'}
            onClick={() => onView('list')}
          >
            <List size={16} aria-hidden /> Lista
          </button>
          <button
            type="button"
            className={'view-button' + (view === 'timeline' ? ' view-current' : '')}
            aria-pressed={view === 'timeline'}
            onClick={() => onView('timeline')}
          >
            <CalendarDays size={16} aria-hidden /> Temporal
          </button>
        </div>
        <label className="wbs-search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            aria-label="Buscar en el Roadmap"
            placeholder="Buscar fases e hitos"
            value={filters.search}
            onChange={(event) => onFilters({ ...filters, search: event.currentTarget.value })}
          />
          {filters.search && (
            <IconButton
              label="Limpiar búsqueda"
              onClick={() => onFilters({ ...filters, search: '' })}
            >
              <X size={14} />
            </IconButton>
          )}
        </label>
      </div>
      <div className="roadmap-filters">
        <div className="archive-switch" role="group" aria-label="Archivado del Roadmap">
          <button
            type="button"
            aria-pressed={!filters.archived}
            onClick={() => onFilters({ ...filters, archived: false })}
          >
            Activos
          </button>
          <button
            type="button"
            aria-pressed={filters.archived}
            onClick={() => onFilters({ ...filters, archived: true })}
          >
            Archivados
          </button>
        </div>
        <select
          className="roadmap-select"
          aria-label="Filtrar por fase"
          value={filters.phase}
          onChange={(event) => onFilters({ ...filters, phase: event.currentTarget.value })}
        >
          <option value="">Todas las fases</option>
          <option value="unassigned">Sin fase</option>
          {[...phases].sort(byPosition).map((phase) => (
            <option value={phase.id} key={phase.id}>
              {phase.name}
              {phase.archived_at ? ' (archivada)' : ''}
            </option>
          ))}
        </select>
        <select
          className="roadmap-select"
          aria-label="Filtrar por estado"
          value={filters.status}
          onChange={(event) =>
            onFilters({ ...filters, status: event.currentTarget.value as RoadmapFilters['status'] })
          }
        >
          <option value="">Todos los estados</option>
          {Object.entries(statusLabels).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="roadmap-select"
          aria-label="Filtrar por prioridad"
          value={filters.priority}
          onChange={(event) =>
            onFilters({
              ...filters,
              priority: event.currentTarget.value as RoadmapFilters['priority'],
            })
          }
        >
          <option value="">Todas las prioridades</option>
          {Object.entries(priorityLabels).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
