import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './src/worker/index.ts' with { type: 'cf-worker' }

const D1_ID = 'c821518c-b66a-4900-a65d-8530bf794f3a'

export default defineConfig(() => ({
  worker: {
    name: 'ticker',
    compatibilityDate: '2026-12-01',
    entrypoint,
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      DB: bindings.d1({ name: 'ticker', id: D1_ID }),
    },
  },
}))
