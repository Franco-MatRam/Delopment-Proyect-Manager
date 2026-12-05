import { useEffect, useState } from 'react'
import { z } from 'zod'
import type { WorkspaceAccess } from '../../app/workspace-context'
import type { DiagramDirection } from './diagram-layout'

export const wbsViews = ['tree', 'diagram', 'table'] as const
export type WbsView = (typeof wbsViews)[number]

export const tableColumns = {
  code: { label: 'Código WBS', width: 110, visible: true },
  name: { label: 'Nombre', width: 220, visible: true },
  level: { label: 'Nivel', width: 156, visible: true },
  parent: { label: 'Elemento superior', width: 206, visible: true },
  description: { label: 'Descripción', width: 230, visible: false },
  deliverable: { label: 'Entregable', width: 230, visible: true },
  acceptance_notes: { label: 'Criterios de aceptación', width: 230, visible: false },
  children: { label: 'Hijos directos', width: 126, visible: false },
  updatedAt: { label: 'Última modificación', width: 177, visible: true },
}
export type TableColumn = keyof typeof tableColumns
export const tableColumnIds = Object.keys(tableColumns) as TableColumn[]
export const MIN_COLUMN_WIDTH = 78
export const MAX_COLUMN_WIDTH = 600
const columnSchema = z.enum(tableColumnIds)
const preferencesSchema = z.object({
  view: z.enum(wbsViews),
  direction: z.enum(['vertical', 'horizontal'] satisfies DiagramDirection[]),
  lineStyle: z.enum(['curved', 'straight']).catch('curved'),
  hiddenColumns: z.array(columnSchema),
  widths: z.partialRecord(columnSchema, z.int().min(MIN_COLUMN_WIDTH).max(MAX_COLUMN_WIDTH)),
})
export type WbsViewPreferences = z.infer<typeof preferencesSchema>

const defaults: WbsViewPreferences = {
  view: 'tree',
  direction: 'vertical',
  lineStyle: 'curved',
  hiddenColumns: tableColumnIds.filter((id) => !tableColumns[id].visible),
  widths: {},
}

export function getViewPreferences(storage: Pick<Storage, 'getItem'>, key: string) {
  try {
    const raw = storage.getItem(key)
    if (raw) {
      const result = preferencesSchema.safeParse(JSON.parse(raw))
      if (result.success) {
        // Keep the name column as the row's primary action and keyboard entry point.
        return {
          ...result.data,
          hiddenColumns: result.data.hiddenColumns.filter((id) => id !== 'name'),
        }
      }
    }
  } catch {
    // Invalid or unavailable visual preferences must not prevent opening the project.
  }
  return defaults
}

export function useWbsViewPreferences(mode: WorkspaceAccess['mode'], projectId: string) {
  // Keep the namespace so the new product identity does not reset saved preferences.
  const key = `fpm:wbs-view:1:${mode}:${projectId}`
  const [preferences, setPreferences] = useState(() => {
    try {
      return getViewPreferences(window.localStorage, key)
    } catch {
      return defaults
    }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(preferences))
    } catch {
      // Visual settings are optional; do not interrupt the WBS if storage is blocked or full.
    }
  }, [key, preferences])

  return [preferences, setPreferences] as const
}
