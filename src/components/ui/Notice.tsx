import { AlertCircle, LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

export function InlineError({ children }: { children: ReactNode }) {
  return (
    <div className="inline-error" role="alert">
      <AlertCircle size={16} aria-hidden="true" />
      <span>{children}</span>
    </div>
  )
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div className="loading-state" role="status">
      <LoaderCircle size={19} aria-hidden="true" className="spinner" />
      {label}
    </div>
  )
}
