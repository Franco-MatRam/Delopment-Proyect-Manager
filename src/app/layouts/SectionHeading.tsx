import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

type Props = { breadcrumbs: string[]; title: string; actions?: ReactNode }

export function SectionHeading({ breadcrumbs, title, actions }: Props) {
  return (
    <header className="section-heading">
      <div className="min-w-0">
        <nav aria-label="Ruta actual">
          <ol className="breadcrumbs">
            {breadcrumbs.map((crumb, index) => (
              <li key={index} aria-current={index === breadcrumbs.length - 1 ? 'page' : undefined}>
                {index > 0 && <ChevronRight size={13} aria-hidden="true" />}
                <span title={crumb}>{crumb}</span>
              </li>
            ))}
          </ol>
        </nav>
        <h1>{title}</h1>
      </div>
      {actions && <div className="section-actions">{actions}</div>}
    </header>
  )
}
