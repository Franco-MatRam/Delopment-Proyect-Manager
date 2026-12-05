import { defineConfig } from '@playwright/test'
import { supabaseTarget } from './tests/supabase/environment'

const baseURL = 'http://127.0.0.1:4176'

export default defineConfig({
  // Opt-in: the suite writes only new fixtures to the explicitly configured target.
  testDir: './tests/supabase',
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    channel: process.env.PM_PW_CHANNEL ?? process.env.FPM_PW_CHANNEL,
    viewport: { width: 1440, height: 900 },
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'npm run dev -- --port 4176 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: supabaseTarget.url,
      VITE_SUPABASE_PUBLISHABLE_KEY: process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
      VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY ?? '',
    },
  },
})
