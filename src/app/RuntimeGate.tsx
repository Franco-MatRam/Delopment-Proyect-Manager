import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { InlineError, LoadingState } from '../components/ui/Notice'
import { SignIn } from '../features/auth/SignIn'
import { demoRepository } from '../lib/demo/repository'
import { createConnectedWorkspace } from '../lib/supabase/client'
import type { ConnectedWorkspace, WorkspaceUser } from '../lib/supabase/client'
import { WorkspaceFrame } from './layouts/WorkspaceFrame'
import type { WorkspaceAccess } from './workspace-context'

const config = __PM_CONFIG__
const connectedWorkspace = config.mode === 'supabase' ? createConnectedWorkspace(config) : null

function UserWorkspace({ access }: { access: WorkspaceAccess }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, networkMode: 'always', refetchOnReconnect: true },
          mutations: { retry: false, networkMode: 'always' },
        },
      }),
  )

  return (
    <QueryClientProvider client={client}>
      <WorkspaceFrame access={access} />
    </QueryClientProvider>
  )
}

function ConnectedGate({ workspace }: { workspace: ConnectedWorkspace }) {
  const [user, setUser] = useState<WorkspaceUser | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    let live = true
    let receivedEvent = false
    const unsubscribe = workspace.subscribeToSession((next) => {
      receivedEvent = true
      setError('')
      setUser(next)
    })
    void workspace.restoreSession().then(
      (currentUser) => {
        if (live && !receivedEvent) setUser(currentUser)
      },
      () => {
        if (live && !receivedEvent) {
          setError('Comprueba la conexión con Supabase. Los datos de demostración no se cargarán.')
        }
      },
    )
    return () => {
      live = false
      unsubscribe()
    }
  }, [workspace, attempt])

  if (error) {
    return (
      <main className="gate">
        <article className="gate-card">
          <h1>No se pudo verificar la sesión</h1>
          <InlineError>{error}</InlineError>
          <button
            className="button button-primary"
            disabled={signingOut}
            onClick={() => {
              setError('')
              setAttempt((value) => value + 1)
            }}
          >
            Reintentar
          </button>
          <button
            className="button button-secondary"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true)
              try {
                await workspace.signOut()
                setUser(null)
                setError('')
              } catch {
                setError(
                  'No pudimos cerrar la sesión. Comprueba la conexión y vuelve a intentarlo.',
                )
              } finally {
                setSigningOut(false)
              }
            }}
          >
            Volver al inicio de sesión
          </button>
        </article>
      </main>
    )
  }

  if (user === undefined) {
    return (
      <main className="gate">
        <LoadingState label="Verificando sesión…" />
      </main>
    )
  }

  if (user === null) return <SignIn onSignIn={workspace.signIn} />

  return (
    <UserWorkspace
      key={user.id}
      access={{
        mode: 'supabase',
        email: user.email ?? '',
        userId: user.id,
        subscribeWorkspace: workspace.subscribeWorkspace,
        repository: workspace.repository,
        signOut: workspace.signOut,
      }}
    />
  )
}

export function RuntimeGate() {
  if (config.mode === 'demo') {
    return <UserWorkspace access={{ mode: 'demo', repository: demoRepository }} />
  }
  if (connectedWorkspace) return <ConnectedGate workspace={connectedWorkspace} />

  return (
    <main className="gate">
      <article className="gate-card">
        <h1>Configuración de Supabase inválida o incompleta</h1>
        <InlineError>
          Configura VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY con la URL del proyecto y su
          clave pública. Para usar la demostración, elimina la URL y todas las claves de Supabase,
          incluida la clave anon heredada si la tienes. Reinicia la aplicación.
        </InlineError>
      </article>
    </main>
  )
}
