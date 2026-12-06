import { CalendarDays, Diamond, Layers3, Link2 } from 'lucide-react'
import { scheduleLabel } from '../calendar'
import { priorityLabels, statusLabels } from '../model'
import type { RoadmapRecord } from '../model'
import type { RoadmapGroup } from '../views'

export type RoadmapViewProps = {
  groups: RoadmapGroup[]
  selectedId?: string
  onSelect: (record: RoadmapRecord) => void
  disabled: boolean
}

export function RoadmapList({ groups, selectedId, onSelect, disabled }: RoadmapViewProps) {
  return (
    <div className="roadmap-list" aria-label="Lista de fases e hitos">
      {groups.map(({ phase, milestones }) => (
        <section
          key={phase?.id ?? 'unassigned'}
          className="roadmap-group"
          aria-label={phase?.name ?? 'Sin fase'}
        >
          <h2 className="roadmap-group-heading">
            {phase ? (
              <button
                type="button"
                className="roadmap-phase-row"
                aria-pressed={phase.id === selectedId}
                disabled={disabled}
                onClick={() => onSelect(phase)}
              >
                <Layers3 size={16} aria-hidden />
                <span className="roadmap-title">{phase.name}</span>
                {phase.archived_at && <span className="roadmap-subtitle">Archivada</span>}
                <span className="roadmap-date">
                  <CalendarDays size={13} aria-hidden />
                  {scheduleLabel(phase)}
                </span>
              </button>
            ) : (
              <span className="roadmap-phase-row">
                <Layers3 size={16} aria-hidden />
                Sin fase
              </span>
            )}
          </h2>
          {milestones.length > 0 && (
            <ul>
              {milestones.map((milestone) => (
                <li key={milestone.id}>
                  <button
                    type="button"
                    className="roadmap-milestone-row"
                    aria-label={milestone.name}
                    aria-description={[
                      statusLabels[milestone.status],
                      'Prioridad ' + priorityLabels[milestone.priority],
                      scheduleLabel(milestone),
                      milestone.progress + ' %',
                    ].join(' · ')}
                    aria-pressed={milestone.id === selectedId}
                    disabled={disabled}
                    onClick={() => onSelect(milestone)}
                  >
                    <span className="roadmap-milestone-name">
                      <Diamond
                        size={14}
                        aria-hidden
                        className={'roadmap-status-' + milestone.status}
                      />
                      <span>
                        <span className="roadmap-title">{milestone.name}</span>
                        {(milestone.deliverable || milestone.objective) && (
                          <span className="roadmap-subtitle roadmap-row-summary">
                            {milestone.deliverable || milestone.objective}
                          </span>
                        )}
                      </span>
                      {milestone.wbs_item_ids.length > 0 && (
                        <span
                          className="roadmap-link-count"
                          title={milestone.wbs_item_ids.length + ' vínculos WBS'}
                        >
                          <Link2 size={13} aria-hidden /> {milestone.wbs_item_ids.length}
                        </span>
                      )}
                    </span>
                    <span className="roadmap-milestone-meta">
                      <span className={'roadmap-status roadmap-status-' + milestone.status}>
                        {statusLabels[milestone.status]}
                      </span>
                      <span className={'roadmap-priority roadmap-priority-' + milestone.priority}>
                        {priorityLabels[milestone.priority]}
                      </span>
                      <span className="roadmap-date">{scheduleLabel(milestone)}</span>
                      <span className="roadmap-progress">
                        <progress value={milestone.progress} max={100} aria-label="Avance" />
                        <span>{milestone.progress} %</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
