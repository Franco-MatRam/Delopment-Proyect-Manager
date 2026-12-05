import type { FormEvent } from 'react'
import { useState } from 'react'
import { FolderTree, LockKeyhole } from 'lucide-react'
import { z } from 'zod'
import { InlineError } from '../../components/ui/Notice'

const credentialsSchema = z.object({ email: z.email(), password: z.string().min(1) })
type Credentials = z.infer<typeof credentialsSchema>

export function SignIn({ onSignIn }: { onSignIn: (credentials: Credentials) => Promise<void> }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const fields = new FormData(event.currentTarget)
    const result = credentialsSchema.safeParse({
      email: String(fields.get('email') ?? '').trim(),
      password: fields.get('password'),
    })
    if (!result.success) {
      setError('Introduce un correo válido y tu contraseña.')
      return
    }
    setPending(true)
    setError('')
    try {
      await onSignIn(result.data)
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'No pudimos iniciar sesión. Vuelve a intentarlo.',
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="gate">
      <article className="gate-card">
        <div className="product-mark" aria-hidden="true">
          <FolderTree size={25} />
        </div>
        <h1>Project Manager</h1>
        <p>Inicia sesión con una cuenta autorizada para acceder a tus proyectos.</p>
        <form className="form-stack" onSubmit={submit}>
          <label className="field">
            <span>Correo electrónico</span>
            <input name="email" type="email" autoComplete="username" required disabled={pending} />
          </label>
          <label className="field">
            <span>Contraseña</span>
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              disabled={pending}
            />
          </label>
          {error && <InlineError>{error}</InlineError>}
          <button className="button button-primary" type="submit" disabled={pending}>
            <LockKeyhole size={16} aria-hidden="true" />
            {pending ? 'Iniciando sesión…' : 'Iniciar sesión'}
          </button>
        </form>
      </article>
    </main>
  )
}
