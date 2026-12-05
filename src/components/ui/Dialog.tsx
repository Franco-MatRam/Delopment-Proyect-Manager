import { useEffect, useId, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './IconButton'

type Props = {
  title: string
  description?: string
  onClose: () => void
  busy?: boolean
  className?: string
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}

export function Dialog({
  title,
  description,
  onClose,
  busy,
  className = '',
  initialFocus,
  children,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    initialFocus?.current?.focus()
    return () => dialog?.close()
  }, [initialFocus])

  return (
    <dialog
      ref={ref}
      className={'dialog ' + className}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-description` : undefined}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="dialog-header">
        <h2 id={`${id}-title`}>{title}</h2>
        <IconButton label="Cerrar diálogo" onClick={onClose} disabled={busy}>
          <X size={17} />
        </IconButton>
      </div>
      {description && (
        <p id={`${id}-description`} className="dialog-description">
          {description}
        </p>
      )}
      {children}
    </dialog>
  )
}
