import { z } from 'zod'
import { getRuntimeConfig } from '../../src/lib/runtime-config'

const target = getRuntimeConfig(
  process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  process.env.VITE_SUPABASE_ANON_KEY,
)
if (target.mode !== 'supabase') {
  throw new Error('Configura explícitamente la URL y una clave pública del Supabase de pruebas.')
}

const testAccounts = z
  .object({
    owner: z.object({ email: z.email(), password: z.string().min(1) }),
    outsider: z.object({ email: z.email(), password: z.string().min(1) }),
  })
  .safeParse({
    owner: { email: process.env.PM_TEST_OWNER_EMAIL, password: process.env.PM_TEST_OWNER_PASSWORD },
    outsider: {
      email: process.env.PM_TEST_OTHER_EMAIL,
      password: process.env.PM_TEST_OTHER_PASSWORD,
    },
  })
if (
  !testAccounts.success ||
  testAccounts.data.owner.email.toLowerCase() === testAccounts.data.outsider.email.toLowerCase()
) {
  throw new Error('Configura dos cuentas distintas de prueba (PM_TEST_OWNER_* y PM_TEST_OTHER_*).')
}

export const supabaseTarget = target
export const { owner, outsider } = testAccounts.data
