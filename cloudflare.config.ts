import { defineConfig, type WorkerConfig } from '@cloudflare/config/public';
import { fileURLToPath } from 'node:url';
import { unstable_readConfig as readWranglerConfig } from 'wrangler';

// Adapter 15 builds the local Astro renderer using Cloudflare's typed config.
// Keep the existing Wrangler contracts authoritative for local bindings and the
// separate staging/production deploys; building assets must never target them.
const local = readWranglerConfig({
  config: fileURLToPath(new URL('./wrangler.jsonc', import.meta.url)),
});
if (!local.name || !local.main || !local.compatibility_date || !local.assets?.binding) {
  throw new Error('Incomplete Orbit local build configuration.');
}
const env: NonNullable<WorkerConfig['env']> = { [local.assets.binding]: { type: 'assets' } };
for (const [name, value] of Object.entries(local.vars ?? {})) {
  if (typeof value !== 'string') throw new Error('Orbit local build vars must be text.');
  env[name] = { type: 'text', value };
}
for (const db of local.d1_databases) {
  env[db.binding] = { type: 'd1', id: db.database_id, name: db.database_name };
}

export default defineConfig({
  worker: {
    name: local.name,
    entrypoint: local.main,
    compatibilityDate: local.compatibility_date,
    compatibilityFlags: local.compatibility_flags,
    assets: { runWorkerFirst: local.assets.run_worker_first },
    env,
    triggers: (local.triggers.crons ?? []).map((schedule) => ({ type: 'scheduled' as const, schedule })),
    observability: { enabled: local.observability?.enabled ?? false },
  },
});
