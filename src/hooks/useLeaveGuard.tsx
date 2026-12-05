import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import { Dialog } from '../components/ui/Dialog'

export function useLeaveGuard(dirty: boolean, saving: boolean) {
  useEffect(() => {
    if (!dirty && !saving) return
    function preventUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [dirty, saving])

  return useBlocker(dirty || saving)
}

export function LeaveWarning({
  blocker,
  saving,
}: {
  blocker: ReturnType<typeof useLeaveGuard>
  saving: boolean
}) {
  if (blocker.state !== 'blocked') return null
  return (
    <Dialog
      title={saving ? 'Guardado en curso' : 'Cambios sin guardar'}
      description={
        saving
          ? 'Espera a que termine la operación antes de salir de esta vista.'
          : 'Si sales de esta vista, se descartarán los cambios pendientes.'
      }
      onClose={blocker.reset}
    >
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" onClick={blocker.reset}>
          Volver
        </button>
        {!saving && (
          <button type="button" className="button button-danger" onClick={blocker.proceed}>
            Salir sin guardar
          </button>
        )}
      </div>
    </Dialog>
  )
}
