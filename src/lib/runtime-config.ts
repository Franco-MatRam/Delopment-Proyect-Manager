export type RuntimeConfig =
  { mode: 'demo' } | { mode: 'invalid' } | { mode: 'supabase'; url: string; key: string }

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

export function getRuntimeConfig(urlValue = '', keyValue = ''): RuntimeConfig {
  const url = urlValue.trim()
  const key = keyValue.trim()
  if (!url && !key) return { mode: 'demo' }
  try {
    const address = new URL(url)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)
    const secure = address.protocol === 'https:' || (local && address.protocol === 'http:')
    if (
      secure &&
      !address.username &&
      !address.password &&
      address.pathname === '/' &&
      !address.search &&
      !address.hash &&
      isPublicKey(key)
    ) {
      return { mode: 'supabase', url: address.origin, key }
    }
  } catch {
    // A partial or invalid configuration must not fall back to the demo.
  }
  return { mode: 'invalid' }
}
