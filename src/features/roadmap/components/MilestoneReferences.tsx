import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Link2, Pencil, Plus, Trash2 } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import { ReferenceDialog } from '../../wbs/components/ReferenceDialog'
import { getReferenceTypeLabel, isWebUrl } from '../../wbs/references'
import type { ReferenceFields } from '../../wbs/references'
import { MAX_MILESTONE_REFERENCES } from '../model'

export function MilestoneReferences({
  references,
  editable,
  onChange,
}: {
  references: ReferenceFields[]
  editable: boolean
  onChange: (references: ReferenceFields[]) => void
}) {
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const current = typeof editing === 'number' ? references[editing] : undefined
  return (
    <details className="wbs-references">
      <summary>
        <Link2 size={14} aria-hidden /> Referencias ({references.length})
      </summary>
      <div className="reference-content">
        {references.length === 0 && <p className="muted">Sin referencias.</p>}
        {references.length > 0 && (
          <ul className="reference-list">
            {references.map((reference, index) => (
              <li key={index}>
                <div className="reference-title">
                  {isWebUrl(reference.url) ? (
                    <a href={reference.url} target="_blank" rel="noopener noreferrer">
                      {reference.title} <ArrowUpRight size={13} aria-hidden />
                    </a>
                  ) : (
                    <span>{reference.title} · Enlace no válido</span>
                  )}
                  <small>{getReferenceTypeLabel(reference.type)}</small>
                </div>
                {editable && (
                  <div className="reference-actions">
                    <IconButton
                      label={'Editar referencia: ' + reference.title}
                      onClick={() => setEditing(index)}
                    >
                      <Pencil size={14} />
                    </IconButton>
                    <IconButton
                      label={'Quitar referencia: ' + reference.title}
                      onClick={() => onChange(references.filter((_, entry) => entry !== index))}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <button
            type="button"
            className="button button-secondary self-start"
            disabled={references.length >= MAX_MILESTONE_REFERENCES}
            onClick={() => setEditing('new')}
          >
            <Plus size={15} aria-hidden /> Añadir referencia
          </button>
        )}
      </div>
      {editing !== null &&
        createPortal(
          <ReferenceDialog
            editor={current ? { kind: 'update', reference: current } : { kind: 'create' }}
            saving={false}
            blocked={!editable}
            error={null}
            onClose={() => setEditing(null)}
            onSubmit={(fields) => {
              onChange(
                editing === 'new'
                  ? [...references, fields]
                  : references.map((reference, index) => (index === editing ? fields : reference)),
              )
              setEditing(null)
            }}
          />,
          document.body,
        )}
    </details>
  )
}
