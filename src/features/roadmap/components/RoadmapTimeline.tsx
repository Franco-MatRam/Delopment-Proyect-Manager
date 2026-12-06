import type { CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, Diamond, Layers3 } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import {
  dayMarker,
  hasSchedule,
  monthIndex,
  monthKey,
  monthsPerWindow,
  scheduleLabel,
  scheduleMark,
  timelineWindow,
  todayKey,
} from '../calendar'
import type { TimelineScale } from '../calendar'
import { isMilestone, statusLabels } from '../model'
import type { RoadmapRecord } from '../model'
import type { RoadmapViewProps } from './RoadmapList'

export type TimelineNavigation = { anchor: number; scale: TimelineScale }

export function RoadmapTimeline({
  groups,
  selectedId,
  onSelect,
  disabled,
  archived,
  navigation,
  onNavigation,
}: RoadmapViewProps & {
  archived: boolean
  navigation: TimelineNavigation
  onNavigation: (value: TimelineNavigation) => void
}) {
  const { scale, anchor } = navigation
  const today = todayKey()
  const range = timelineWindow(anchor, scale)
  const step = monthsPerWindow(scale)
  const todayPosition = dayMarker(today, range)
  const tracks: { record: RoadmapRecord; phaseName?: string }[] = groups.flatMap(
    ({ phase, showPhase, milestones }) => [
      ...(phase && (showPhase || (milestones.length > 0 && Boolean(phase.archived_at) === archived))
        ? [{ record: phase }]
        : []),
      ...milestones.map((record) => ({ record, phaseName: phase?.name })),
    ],
  )
  const unscheduled = tracks.filter(({ record }) => !hasSchedule(record))
  const dated = tracks.filter(({ record }) => hasSchedule(record))
  const visible = dated.flatMap((entry) => {
    const mark = scheduleMark(entry.record, range)
    return mark ? [{ ...entry, mark }] : []
  })
  const grid = { gridTemplateColumns: range.cells.map(({ size }) => size + '%').join(' ') }
  const markerStyle =
    todayPosition === null ? undefined : ({ '--today': todayPosition + '%' } as CSSProperties)

  function shift(offset: number) {
    onNavigation({ scale, anchor: range.index + offset })
  }

  return (
    <div className="roadmap-timeline" aria-label="Línea temporal del Roadmap">
      <div className="roadmap-time-controls">
        <div className="archive-switch" role="group" aria-label="Escala temporal">
          <button
            type="button"
            aria-pressed={scale === 'months'}
            onClick={() => onNavigation({ scale: 'months', anchor: range.index })}
          >
            Meses
          </button>
          <button
            type="button"
            aria-pressed={scale === 'quarters'}
            onClick={() => onNavigation({ scale: 'quarters', anchor: range.index })}
          >
            Trimestres
          </button>
        </div>
        <div className="roadmap-time-navigation">
          <IconButton
            label="Periodo anterior"
            disabled={range.index <= 12}
            onClick={() => shift(-step)}
          >
            <ChevronLeft size={16} />
          </IconButton>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => onNavigation({ scale, anchor: monthIndex(today) })}
          >
            Hoy
          </button>
          <IconButton
            label="Periodo siguiente"
            disabled={range.index + step >= 120000}
            onClick={() => shift(step)}
          >
            <ChevronRight size={16} />
          </IconButton>
          <input
            type="month"
            aria-label="Ir a un mes"
            className="roadmap-select"
            min="0001-01"
            max="9999-12"
            value={monthKey(range.index)}
            onChange={(event) => {
              const date = event.currentTarget.value
              if (/^\d{4}-\d{2}$/.test(date) && event.currentTarget.validity.valid)
                onNavigation({ scale, anchor: monthIndex(date) })
            }}
          />
        </div>
      </div>

      <div
        className="roadmap-chart-scroll"
        tabIndex={0}
        role="region"
        aria-label="Periodos y elementos calendarizados"
      >
        <div className="roadmap-chart" style={markerStyle}>
          <div className="roadmap-chart-row roadmap-chart-header">
            <span className="roadmap-chart-label">Fase / Hito</span>
            <div className="roadmap-chart-track">
              <div className="roadmap-chart-grid" style={grid}>
                {range.cells.map(({ label }) => (
                  <span key={label}>{label}</span>
                ))}
              </div>
              {markerStyle && (
                <time className="roadmap-today" dateTime={today}>
                  Hoy
                </time>
              )}
            </div>
          </div>
          {visible.map(({ record, phaseName, mark }) => (
            <button
              type="button"
              key={record.id}
              className="roadmap-chart-row roadmap-chart-item"
              aria-label={record.name}
              aria-pressed={selectedId === record.id}
              disabled={disabled}
              aria-description={
                isMilestone(record)
                  ? statusLabels[record.status] + ' · ' + scheduleLabel(record)
                  : scheduleLabel(record)
              }
              onClick={() => onSelect(record)}
              title={scheduleLabel(record)}
            >
              <TimelineLabel record={record} phaseName={phaseName} />
              <span className="roadmap-chart-track">
                <span className="roadmap-chart-grid" style={grid} aria-hidden>
                  {range.cells.map(({ label }) => (
                    <span key={label} />
                  ))}
                </span>
                {markerStyle && <span className="roadmap-today-line" aria-hidden />}
                <span
                  aria-hidden
                  className={
                    'roadmap-mark mark-' +
                    mark.shape +
                    ' ' +
                    (isMilestone(record) ? 'roadmap-status-' + record.status : 'roadmap-phase-mark')
                  }
                  style={{
                    left: mark.left + '%',
                    width: mark.shape === 'interval' ? mark.width + '%' : undefined,
                  }}
                />
              </span>
            </button>
          ))}
          {!visible.length && (
            <p className="roadmap-period-empty muted">No hay elementos en este periodo.</p>
          )}
        </div>
      </div>
      {dated.length > visible.length && (
        <p className="roadmap-period-note muted">
          {dated.length - visible.length} fuera del periodo mostrado.
        </p>
      )}
      <section className="roadmap-unscheduled" aria-label="Sin fecha asignada">
        <h2>Sin fecha asignada</h2>
        {unscheduled.length === 0 ? (
          <p className="muted">No hay elementos sin fecha.</p>
        ) : (
          <ul>
            {unscheduled.map(({ record, phaseName }) => (
              <li key={record.id}>
                <button
                  type="button"
                  className="roadmap-unscheduled-row"
                  aria-label={record.name}
                  aria-pressed={record.id === selectedId}
                  disabled={disabled}
                  onClick={() => onSelect(record)}
                >
                  <TimelineLabel record={record} phaseName={phaseName} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function TimelineLabel({ record, phaseName }: { record: RoadmapRecord; phaseName?: string }) {
  const milestone = isMilestone(record)
  const Icon = milestone ? Diamond : Layers3
  return (
    <span className="roadmap-chart-label">
      <Icon
        size={15}
        aria-hidden
        className={milestone ? 'roadmap-status-' + record.status : 'roadmap-phase-mark'}
      />
      <span>
        <strong className="roadmap-title">{record.name}</strong>
        <small className="roadmap-subtitle">
          {milestone
            ? [phaseName, statusLabels[record.status], record.target_on && scheduleLabel(record)]
                .filter(Boolean)
                .join(' · ')
            : scheduleLabel(record)}
        </small>
      </span>
    </span>
  )
}
