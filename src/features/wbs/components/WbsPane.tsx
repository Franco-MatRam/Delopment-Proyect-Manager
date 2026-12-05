import { useRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { Archive, ChevronsDownUp, ChevronsUpDown, ListTree, RotateCcw, X } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { InlineError, LoadingState } from '../../../components/ui/Notice'
import type { WbsView } from '../view-preferences'
import type { WbsDragOptions } from './WbsDrag'
import { WbsTree } from './WbsTree'

type Props = {
  activeView: WbsView
  archived: boolean
  matches?: ReadonlySet<string>
  tools?: ReactNode
  filters?: ReactNode
  children: ReactNode
  counts: { active: number; archived: number }
  busy: boolean
  onArchiveView: (archived: boolean) => void
  load: {
    pending: boolean
    fetching: boolean
    hasData: boolean
    error: string | null
    retry: () => void
  }
  feedback: {
    error: string | null
    success: string | null
    retryDuplicate?: () => void
    dismiss: () => void
  }
}

export function WbsPane({
  activeView,
  archived,
  matches,
  tools,
  filters,
  children,
  counts,
  busy,
  onArchiveView,
  load,
  feedback,
}: Props) {
  return (
    <section
      className="tree-pane"
      id="wbs-active-view"
      role="tabpanel"
      aria-labelledby={`wbs-tab-${activeView}`}
    >
      <div>
        <header className="tree-controls">
          <div className="archive-switch" aria-label="Estado de los elementos">
            <button
              type="button"
              aria-pressed={!archived}
              onClick={() => onArchiveView(false)}
              disabled={busy}
            >
              Activos <span>{counts.active}</span>
            </button>
            <button
              type="button"
              aria-pressed={archived}
              onClick={() => onArchiveView(true)}
              disabled={busy}
            >
              Archivados <span>{counts.archived}</span>
            </button>
          </div>
          {tools}
        </header>
        {filters}
        {(matches || feedback.error || feedback.success) && (
          <div className="tree-feedback">
            {matches && (
              <span className="muted" role="status">
                {matches.size} {matches.size === 1 ? 'coincidencia' : 'coincidencias'}
              </span>
            )}
            {(feedback.error || feedback.success) && (
              <div className="batch-feedback">
                {feedback.error ? (
                  <InlineError>{feedback.error}</InlineError>
                ) : (
                  <span className="tone-good" role="status">
                    {feedback.success}
                  </span>
                )}
                {feedback.retryDuplicate && (
                  <button
                    className="button button-secondary"
                    disabled={busy}
                    onClick={feedback.retryDuplicate}
                  >
                    Reintentar duplicación
                  </button>
                )}
                <IconButton label="Cerrar aviso" onClick={feedback.dismiss} disabled={busy}>
                  <X size={15} />
                </IconButton>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="wbs-pane-content">
        {load.error && (
          <div className="tree-error">
            <InlineError>{load.error}</InlineError>
            <button
              className="button button-secondary"
              onClick={load.retry}
              disabled={load.fetching}
            >
              <RotateCcw size={15} aria-hidden="true" /> Reintentar
            </button>
          </div>
        )}
        {load.pending ? <LoadingState label="Cargando la estructura…" /> : load.hasData && children}
      </div>
    </section>
  )
}

export function WbsBranchControls({
  expanded,
  disabled,
  onExpandAll,
}: {
  expanded: ReadonlySet<string> | null
  disabled: boolean
  onExpandAll: (open: boolean) => void
}) {
  return (
    <>
      <IconButton
        label="Expandir todas las ramas"
        onClick={() => onExpandAll(true)}
        disabled={disabled || !expanded}
      >
        <ChevronsUpDown size={16} />
      </IconButton>
      <IconButton
        label="Contraer todas las ramas"
        onClick={() => onExpandAll(false)}
        disabled={disabled || expanded?.size === 0}
      >
        <ChevronsDownUp size={16} />
      </IconButton>
    </>
  )
}

export function WbsTreePane({
  tree,
  drag,
  canWrite,
}: {
  tree: Omit<ComponentProps<typeof WbsTree>, 'drag'>
  drag: Omit<WbsDragOptions, 'scrollArea'>
  canWrite: boolean
}) {
  const scrollArea = useRef<HTMLDivElement>(null)
  const { archived, matches, rows } = tree
  return (
    <div className="tree-scroll" ref={scrollArea}>
      {rows.length ? (
        <WbsTree {...tree} drag={{ ...drag, scrollArea }} />
      ) : (
        <div className="empty-state tree-empty">
          {archived ? (
            <Archive size={26} aria-hidden="true" />
          ) : (
            <ListTree size={26} aria-hidden="true" />
          )}
          <h2>
            {matches
              ? 'No hay coincidencias'
              : archived
                ? 'No hay elementos archivados'
                : 'La estructura está vacía'}
          </h2>
          {!archived && canWrite && !matches && (
            <p>Crea un elemento raíz para empezar a organizar el alcance.</p>
          )}
        </div>
      )}
    </div>
  )
}
