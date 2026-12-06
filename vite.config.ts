import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { getRuntimeConfig } from './src/lib/runtime-config'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_SUPABASE_')
  const config = getRuntimeConfig(
    env.VITE_SUPABASE_URL,
    env.VITE_SUPABASE_PUBLISHABLE_KEY,
    env.VITE_SUPABASE_ANON_KEY,
  )
  if (mode === 'github-pages' && (config.mode !== 'supabase' || !config.url.startsWith('https:'))) {
    throw new Error('GitHub Pages requiere la URL HTTPS y la clave pública de Supabase válidas.')
  }
  return {
    plugins: [react(), tailwindcss()],
    // Only validated configuration gets to the browser, never an invalid key.
    envPrefix: [],
    define: { __PM_CONFIG__: JSON.stringify(config) },
    test: {
      include: ['tests/**/*.test.{ts,tsx}'],
    },
  }
})
