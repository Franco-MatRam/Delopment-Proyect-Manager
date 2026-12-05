import { useRef } from 'react'
import {
  Download,
  History,
  ListTree,
  Network,
  PanelRightOpen,
  Search,
  Table2,
  Upload,
  X,
} from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { wbsViews } from '../view-preferences'
import type { WbsView } from '../view-preferences'

const viewTabs = {
  tree: { label: 'Árbol', Icon: ListTree },
  diagram: { label: 'Diagrama', Icon: Network },
  table: { label: 'Tabla', Icon: Table2 },
}

export function WbsToolbar({
  view,
  onView,
  propertiesOpen,
  openProperties,
  query,
  onSearch,
  onImport,
  onExport,
  onHistory,
  toolsDisabled,
}: {
  view: WbsView
  onView: (view: WbsView) => void
  propertiesOpen: boolean
  openProperties: () => void
  query: string
  onSearch: (query: string) => void
  onImport: () => void
  onExport: () => void
  onHistory: () => void
  toolsDisabled: boolean
}) {
  const search = useRef<HTMLInputElement>(null)

  function clearSearch() {
    onSearch('')
    search.current?.focus()
  }

  return (
    <div className="wbs-toolbar">
      <div className="view-switch" role="tablist" aria-label="Vistas de la estructura">
        {wbsViews.map((id, index) => {
          const { label, Icon } = viewTabs[id]
          const active = view === id
          return (
            <button
              key={id}
              id={`wbs-tab-${id}`}
              type="button"
              role="tab"
              className={`view-button${active ? ' view-current' : ''}`}
              tabIndex={active ? 0 : -1}
              aria-selected={active}
              aria-controls="wbs-active-view"
              onClick={() => onView(id)}
              onKeyDown={(event) => {
                let next: WbsView
                switch (event.key) {
                  case 'ArrowLeft':
                    next = wbsViews[(index + wbsViews.length - 1) % wbsViews.length]!
                    break
                  case 'ArrowRight':
                    next = wbsViews[(index + 1) % wbsViews.length]!
                    break
                  case 'Home':
                    next = wbsViews[0]
                    break
                  case 'End':
                    next = wbsViews[2]
                    break
                  default:
                    return
                }
                event.preventDefault()
                document.getElementById(`wbs-tab-${next}`)?.focus()
                onView(next)
              }}
            >
              <Icon size={16} aria-hidden="true" /> {label}
            </button>
          )
        })}
      </div>
      <div className="wbs-search" role="search">
        <Search size={15} aria-hidden="true" />
        <input
          ref={search}
          type="search"
          aria-label="Buscar en WBS"
          placeholder="Buscar en WBS"
          title="Busca por nombre, código o descripción"
          value={query}
          onChange={(event) => onSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query && !event.nativeEvent.isComposing) {
              event.preventDefault()
              clearSearch()
            }
          }}
        />
        {query && (
          <IconButton label="Limpiar búsqueda" onClick={clearSearch}>
            <X size={14} />
          </IconButton>
        )}
      </div>
      <div className="wbs-data-actions" role="group" aria-label="Datos del WBS">
        <IconButton label="Actividad del proyecto" onClick={onHistory} disabled={toolsDisabled}>
          <History size={17} />
        </IconButton>
        <IconButton label="Importar WBS" onClick={onImport} disabled={toolsDisabled}>
          <Upload size={17} />
        </IconButton>
        <IconButton label="Exportar WBS" onClick={onExport} disabled={toolsDisabled}>
          <Download size={17} />
        </IconButton>
        {!propertiesOpen && (
          <IconButton
            label="Mostrar propiedades"
            onClick={openProperties}
            aria-controls="wbs-properties"
          >
            <PanelRightOpen size={18} />
          </IconButton>
        )}
      </div>
    </div>
  )
}
