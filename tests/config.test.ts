import { expect, it } from 'vitest'
import { getRuntimeConfig } from '../src/lib/runtime-config'

it('selects the demo only when both public settings are absent', () => {
  expect(getRuntimeConfig()).toEqual({ mode: 'demo' })
  expect(getRuntimeConfig('https://example.supabase.co')).toEqual({ mode: 'invalid' })
  expect(getRuntimeConfig('', 'sb_publishable_example')).toEqual({ mode: 'invalid' })
})

it('accepts publishable or legacy anon keys and rejects administrative or insecure configuration', () => {
  const origin = 'https://example.supabase.co'
  const legacy = (role: string) =>
    `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.example`
  expect(getRuntimeConfig(origin, 'sb_publishable_example').mode).toBe('supabase')
  expect(getRuntimeConfig(origin, legacy('anon')).mode).toBe('supabase')
  expect(getRuntimeConfig(origin, legacy('service_role')).mode).toBe('invalid')
  expect(getRuntimeConfig(origin, 'sb_secret_example').mode).toBe('invalid')
  expect(getRuntimeConfig('http://remote.test', 'sb_publishable_example').mode).toBe('invalid')
  expect(getRuntimeConfig('http://127.0.0.1:54321', 'sb_publishable_example').mode).toBe('supabase')
})
