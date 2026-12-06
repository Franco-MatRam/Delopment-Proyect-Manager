import { createClient, isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import { WorkspaceError } from '../errors'
import type { SupabaseConfig } from '../runtime-config'
import type { Database } from './database'
import { createSupabaseRepository } from './repository'

export type WorkspaceUser = { id: string; email?: string }
export type ConnectedWorkspace = ReturnType<typeof createConnectedWorkspace>

export function createConnectedWorkspace({ url, key }: SupabaseConfig) {
  const client = createClient<Database>(url, key, {
    auth: {
      storageKey: `pm-auth:${url}`,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    db: { timeout: 30_000 },
  })
  const auth = client.auth

  return {
    repository: createSupabaseRepository(client),
    async restoreSession(): Promise<WorkspaceUser | null> {
      const { data, error } = await auth.getSession()
      if (error) throw error
      return data.session?.user ?? null
    },
    subscribeToSession(onChange: (user: WorkspaceUser | null) => void) {
      const { data } = auth.onAuthStateChange((event, session) => {
        // On startup getSession() distinguishes an empty session from a failed refresh.
        if (event !== 'INITIAL_SESSION') onChange(session?.user ?? null)
      })
      return () => data.subscription.unsubscribe()
    },
    async signIn(credentials: { email: string; password: string }) {
      try {
        const { error } = await auth.signInWithPassword(credentials)
        if (error) throw error
      } catch (error) {
        if (isAuthRetryableFetchError(error)) throw new WorkspaceError('connection')
        if (isAuthError(error) && error.code === 'invalid_credentials') {
          throw new Error('El correo o la contraseña no son correctos.', { cause: error })
        }
        throw new Error(
          'No pudimos iniciar sesión en Supabase. Comprueba la configuración o que la cuenta esté habilitada.',
          { cause: error },
        )
      }
    },
    async signOut() {
      const { error } = await auth.signOut({ scope: 'local' })
      if (error) throw error
    },
  }
}
