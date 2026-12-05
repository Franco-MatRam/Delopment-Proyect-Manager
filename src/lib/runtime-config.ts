export type SupabaseConfig = { mode: 'supabase'; url: string; key: string }
export type RuntimeConfig = { mode: 'demo' } | { mode: 'invalid' } | SupabaseConfig

function isPublicKey(key: string) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true
  if (!/^eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+$/.test(key)) return false
  try {
    const payload = key.split('.')[1] ?? ''
    const claims: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return Boolean(
      claims && typeof claims === 'object' && 'role' in claims && claims.role === 'anon',
    )
  } catch {
    return false
  }
}

export function getRuntimeConfig(urlValue = '', publishableKey = '', anonKey = ''): RuntimeConfig {
  const url = urlValue.trim()
  const key = publishableKey.trim() || anonKey.trim()
  if (!url && !key) return { mode: 'demo' }
  // Accept an origin, not an Auth/Data API endpoint or a database connection string.
  if (!/^https?:\/\/[^/@\\?#\s]+\/?$/i.test(url) || !isPublicKey(key)) return { mode: 'invalid' }
  try {
    const address = new URL(url)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)
    if (address.protocol === 'https:' || local) {
      return { mode: 'supabase', url: address.origin, key }
    }
  } catch {
    // A partial or invalid configuration must not fall back to the demo.
  }
  return { mode: 'invalid' }
}
