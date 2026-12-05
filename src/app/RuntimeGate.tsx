import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createClient } from '@supabase/supabase-js'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { InlineError, LoadingState } from '../components/ui/Notice'
import { SignIn } from '../features/auth/SignIn'
import { demoRepository } from '../lib/demo/repository'
import type { Database } from '../lib/supabase/database'
import { createSupabaseRepository } from '../lib/supabase/repository'
import { WorkspaceFrame } from './layouts/WorkspaceFrame'
import type { WorkspaceAccess } from './workspace-context'

const config = __PM_CONFIG__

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

function ConnectedGate({ client }: { client: SupabaseClient<Database> }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState(false)
  const [repository] = useState(() => createSupabaseRepository(client))

  useEffect(() => {
    let live = true
    let receivedEvent = false
    const { data } = client.auth.onAuthStateChange((event, next) => {
      if (event === 'INITIAL_SESSION') return
      receivedEvent = true
      setError(false)
      setSession(next)
    })
    void client.auth.getSession().then(
      ({ data, error }) => {
        if (!live || receivedEvent) return
        if (error) setError(true)
        else setSession(data.session)
      },
      () => {
        if (live && !receivedEvent) setError(true)
      },
    )
    return () => {
      live = false
      data.subscription.unsubscribe()
    }
  }, [client, attempt])

  if (error) {
    return (
      <main className="gate">
        <article className="gate-card">
          <h1>No se pudo verificar la sesión</h1>
          <p>Comprueba la conexión con Supabase. Los datos de demostración no se cargarán.</p>
          <button
            className="button button-primary"
            onClick={() => {
              setError(false)
              setAttempt((value) => value + 1)
            }}
          >
            Reintentar
          </button>
          <button
            className="button button-secondary"
            onClick={async () => {
              await client.auth.signOut({ scope: 'local' }).catch(() => {})
              setSession(null)
              setError(false)
            }}
          >
            Volver al inicio de sesión
          </button>
        </article>
      </main>
    )
  }

  if (session === undefined) {
    return (
      <main className="gate">
        <LoadingState label="Verificando sesión…" />
      </main>
    )
  }

  if (session === null) {
    return (
      <SignIn
        onSignIn={async (credentials) => {
          const { error } = await client.auth.signInWithPassword(credentials)
          if (error) {
            throw new Error(
              error.code === 'invalid_credentials'
                ? 'El correo o la contraseña no son correctos.'
                : 'No pudimos iniciar sesión en Supabase. Verifica la conexión e inténtalo de nuevo.',
            )
          }
        }}
      />
    )
  }

  return (
    <UserWorkspace
      key={session.user.id}
      access={{
        mode: 'supabase',
        email: session.user.email ?? '',
        repository,
        signOut: async () => {
          const { error } = await client.auth.signOut({ scope: 'local' })
          if (error) throw error
        },
      }}
    />
  )
}

const client =
  config.mode === 'supabase'
    ? createClient<Database>(config.url, config.key, {
        auth: { storage: window.sessionStorage, detectSessionInUrl: false },
      })
    : null

export function RuntimeGate() {
  if (config.mode === 'demo') {
    return <UserWorkspace access={{ mode: 'demo', repository: demoRepository }} />
  }
  if (client) return <ConnectedGate client={client} />

  return (
    <main className="gate">
      <article className="gate-card">
        <h1>Configuración de Supabase incompleta</h1>
        <InlineError>
          Configura una URL válida y una clave pública de Supabase. Para usar la demostración deja
          ambas variables vacías. Reinicia la aplicación después de cambiarlas.
        </InlineError>
      </article>
    </main>
  )
}
