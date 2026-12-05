import { expect, it } from 'vitest'
import { getRuntimeConfig } from '../src/lib/runtime-config'

const origin = 'https://example.supabase.co'
const publishable = 'sb_publishable_example'
const legacy = (role: string) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.example`

it('selects the demo only when the URL and both key settings are empty', () => {
  expect(getRuntimeConfig()).toEqual({ mode: 'demo' })
  expect(getRuntimeConfig(' ', ' ', ' ')).toEqual({ mode: 'demo' })
  expect(getRuntimeConfig(origin)).toEqual({ mode: 'invalid' })
  expect(getRuntimeConfig('', publishable)).toEqual({ mode: 'invalid' })
  expect(getRuntimeConfig('', '', legacy('anon'))).toEqual({ mode: 'invalid' })
})

it('prefers the publishable setting and accepts the legacy anon JWT in either variable', () => {
  const anon = legacy('anon')
  expect(getRuntimeConfig(` ${origin}/ `, publishable, anon)).toEqual({
    mode: 'supabase',
    url: origin,
    key: publishable,
  })
  expect(getRuntimeConfig(origin, ' ', anon)).toEqual({ mode: 'supabase', url: origin, key: anon })
  expect(getRuntimeConfig(origin, anon)).toEqual({ mode: 'supabase', url: origin, key: anon })
})

it('rejects an invalid preferred key without falling back and never accepts administrative keys', () => {
  for (const key of ['sb_secret_example', legacy('service_role'), legacy('authenticated'), 'bad']) {
    expect(getRuntimeConfig(origin, key, legacy('anon'))).toEqual({ mode: 'invalid' })
    expect(getRuntimeConfig(origin, '', key)).toEqual({ mode: 'invalid' })
  }
})

it('requires an HTTPS project origin or a local Supabase HTTP origin', () => {
  for (const url of [
    'http://remote.test',
    'https:example.supabase.co',
    'https://user:pass@example.supabase.co',
    `${origin}/rest/v1`,
    `${origin}/?key=example`,
    `${origin}/#auth`,
  ]) {
    expect(getRuntimeConfig(url, publishable)).toEqual({ mode: 'invalid' })
  }
  for (const url of ['http://localhost:54321', 'http://127.0.0.1:54321', 'http://[::1]:54321']) {
    expect(getRuntimeConfig(url, publishable)).toEqual({ mode: 'supabase', url, key: publishable })
  }
})
