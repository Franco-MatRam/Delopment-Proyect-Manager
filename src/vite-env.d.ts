import type { RuntimeConfig } from './lib/runtime-config'

declare global {
  const __PM_CONFIG__: RuntimeConfig
}
