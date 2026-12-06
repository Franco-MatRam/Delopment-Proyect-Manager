import type { Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '../../src/lib/supabase/database'
import { owner, supabaseTarget } from './environment'

export async function signIn(page: Page, password = owner.password) {
  await page.getByLabel('Correo electrónico').fill(owner.email)
  // Avoid including the password in Playwright's action logs on a failed assertion.
  await page.getByLabel('Contraseña').evaluate((input: HTMLInputElement, value) => {
    input.value = value
  }, password)
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click()
}

export function api() {
  return createClient<Database>(supabaseTarget.url, supabaseTarget.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export async function signInToApi(client: ReturnType<typeof api>, account: typeof owner) {
  const { data, error } = await client.auth.signInWithPassword(account)
  if (error || !data.session) throw new Error('No se pudo autenticar la cuenta de prueba.')
  return data.session
}
