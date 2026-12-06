import { isMilestone } from './model'
import type { RoadmapRecord } from './model'

const day = 86400000
const shortDate = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeZone: 'UTC' })
const monthLabel = new Intl.DateTimeFormat('es', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

export type TimelineScale = 'months' | 'quarters'

export function todayKey(now = new Date()) {
  return [
    String(now.getFullYear()).padStart(4, '0'),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}

export function monthIndex(date: string) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1
}

export function monthKey(index: number) {
  return (
    String(Math.floor(index / 12)).padStart(4, '0') +
    '-' +
    String((index % 12) + 1).padStart(2, '0')
  )
}

export const monthsPerWindow = (scale: TimelineScale) => (scale === 'months' ? 6 : 12)

function monthStart(index: number) {
  const date = new Date(0)
  date.setUTCFullYear(Math.floor(index / 12), index % 12, 1)
  return date.getTime()
}

export function timelineWindow(anchor: number, scale: TimelineScale) {
  const step = scale === 'months' ? 1 : 3
  const width = monthsPerWindow(scale)
  const index = Math.max(12, Math.min(120000 - width, Math.floor(anchor / step) * step))
  const start = monthStart(index)
  const end = monthStart(index + width)
  const cells = Array.from({ length: width / step }, (_, offset) => {
    const cell = index + offset * step
    return {
      label:
        scale === 'months'
          ? monthLabel.format(monthStart(cell))
          : 'T' + (Math.floor((cell % 12) / 3) + 1) + ' · ' + Math.floor(cell / 12),
      size: (100 * (monthStart(cell + step) - monthStart(cell))) / (end - start),
    }
  })
  return { index, start, end, cells }
}

export function formatRoadmapDate(date: string) {
  return shortDate.format(Date.parse(date))
}

export function scheduleLabel(record: RoadmapRecord) {
  if (isMilestone(record))
    return record.target_on ? formatRoadmapDate(record.target_on) : 'Sin fecha'
  const { start_on, end_on } = record
  if (start_on && end_on) return formatRoadmapDate(start_on) + ' – ' + formatRoadmapDate(end_on)
  if (start_on) return 'Inicio: ' + formatRoadmapDate(start_on)
  if (end_on) return 'Fin: ' + formatRoadmapDate(end_on)
  return 'Sin fechas'
}

export function hasSchedule(record: RoadmapRecord) {
  return isMilestone(record) ? Boolean(record.target_on) : Boolean(record.start_on || record.end_on)
}

export function dayMarker(date: string, window: ReturnType<typeof timelineWindow>) {
  const time = Date.parse(date)
  if (time < window.start || time >= window.end) return null
  return (100 * (time + day / 2 - window.start)) / (window.end - window.start)
}

export function scheduleMark(record: RoadmapRecord, window: ReturnType<typeof timelineWindow>) {
  if (!isMilestone(record) && record.start_on && record.end_on) {
    const start = Math.max(window.start, Date.parse(record.start_on))
    const end = Math.min(window.end, Date.parse(record.end_on) + day)
    if (start >= end) return null
    return {
      shape: 'interval' as const,
      left: (100 * (start - window.start)) / (window.end - window.start),
      width: (100 * (end - start)) / (window.end - window.start),
    }
  }

  const date = isMilestone(record) ? record.target_on : (record.start_on ?? record.end_on)
  const left = date ? dayMarker(date, window) : null
  return left === null
    ? null
    : ({ shape: isMilestone(record) ? 'diamond' : 'endpoint', left } as const)
}
