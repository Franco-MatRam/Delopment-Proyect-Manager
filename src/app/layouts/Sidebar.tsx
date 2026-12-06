import {
  CalendarCheck2,
  ChartGantt,
  ChevronDown,
  CircleAlert,
  ClipboardList,
  Files,
  FolderTree,
  Images,
  Kanban,
  LayoutDashboard,
  ListTree,
  Map,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
} from 'lucide-react'
import { NavLink } from 'react-router-dom'
import type { Project } from '../../features/projects/model'
import { IconButton } from '../../components/ui/IconButton'

const groups = [
  {
    label: 'General',
    entries: [
      { label: 'Dashboard', Icon: LayoutDashboard },
      { label: 'Mi jornada', Icon: CalendarCheck2 },
    ],
  },
  {
    label: 'Gestión del proyecto',
    entries: [
      { label: 'WBS', Icon: ListTree, to: '/wbs' },
      { label: 'Roadmap', Icon: Map, to: '/roadmap' },
      { label: 'Backlog', Icon: ClipboardList, to: '/backlog' },
      { label: 'Kanban', Icon: Kanban },
      { label: 'Cronograma', Icon: ChartGantt },
    ],
  },
  {
    label: 'Recursos y calidad',
    entries: [
      { label: 'Recursos', Icon: Package },
      { label: 'Incidencias y calidad', Icon: CircleAlert },
      { label: 'Referencias', Icon: Images },
      { label: 'Documentación', Icon: Files },
    ],
  },
]

type Props = {
  projects: Project[]
  project: Project | null
  collapsed: boolean
  toggleCollapsed: () => void
  selectProject: (projectId: string) => void
}

export function Sidebar({ projects, project, collapsed, toggleCollapsed, selectProject }: Props) {
  const search = project ? `?project=${project.id}` : ''
  return (
    <aside className="sidebar" aria-label="Barra lateral">
      <div className="sidebar-workspace">
        <div className="product-mark" aria-hidden="true">
          <FolderTree size={22} strokeWidth={1.9} />
        </div>
        <div className="sidebar-brand sidebar-expanded">
          <span>Project Manager</span>
        </div>
        {projects.length > 0 && (
          <div className="project-select sidebar-expanded">
            <label htmlFor="active-project">Proyecto activo</label>
            <div className="select-frame">
              <select
                id="active-project"
                value={project?.id ?? ''}
                onChange={(event) => selectProject(event.currentTarget.value)}
              >
                {!project && <option value="">Seleccionar proyecto</option>}
                {projects.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </div>
          </div>
        )}
      </div>

      <nav className="sidebar-nav" aria-label="Módulos">
        {groups.map((group) => (
          <section className="nav-group" key={group.label} aria-label={group.label}>
            <div className="nav-group-label sidebar-expanded">{group.label}</div>
            {group.entries.map(({ label, Icon, to }) =>
              to ? (
                <NavLink
                  className="nav-item"
                  key={label}
                  to={{ pathname: to, search }}
                  title={label}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span className="sidebar-expanded">{label}</span>
                </NavLink>
              ) : (
                <span key={label} className="nav-item nav-future" title={`${label} · Próximamente`}>
                  <Icon size={17} aria-hidden="true" />
                  <span className="sidebar-expanded">{label}</span>
                  <span className="sr-only"> (próximamente)</span>
                </span>
              ),
            )}
          </section>
        ))}
      </nav>

      <div className="sidebar-footer">
        <NavLink className="nav-item" to={{ pathname: '/settings', search }} title="Configuración">
          <Settings2 size={17} aria-hidden="true" />
          <span className="sidebar-expanded">Configuración</span>
        </NavLink>
        <IconButton
          label={collapsed ? 'Expandir navegación' : 'Contraer navegación'}
          aria-expanded={!collapsed}
          onClick={toggleCollapsed}
          className="sidebar-toggle"
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </IconButton>
      </div>
    </aside>
  )
}
