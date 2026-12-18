import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './src/worker/index.ts' with { type: 'cf-worker' }

const D1_ID = 'c821518c-b66a-4900-a65d-8530bf794f3a'

// Cloudflare Access in front of the deployed Worker (Workers & Pages → ticker →
// Access tab → "Protect this Worker behind Access"). Not secrets: the Worker
// uses them to check that requests really came through Access.
//   ACCESS_TEAM: the <team> in <team>.cloudflareaccess.com (Zero Trust → Settings)
//   ACCESS_AUD:  the Application Audience (AUD) Tag of the Access application
//                created for the Worker (Zero Trust → Access → Applications)
const ACCESS_TEAM = 'tmoody'
const ACCESS_AUD = '6deb52f707e3b2f320d9d0d5aab168caeb8b987dbe70336195d94bab99a1703e'

export default defineConfig(({ mode }) => ({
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
      ACCESS_TEAM: bindings.text(ACCESS_TEAM),
      ACCESS_AUD: bindings.text(ACCESS_AUD),
      // `cf dev` has no Access in front: act as user 1. Never set for builds/deploys.
      AUTH_DEV_USER: bindings.text(mode === 'development' ? '1' : ''),
    },
  },
}))
