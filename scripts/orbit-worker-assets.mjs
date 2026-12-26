import { cp, lstat, readFile, writeFile } from 'node:fs/promises';
import { build } from 'astro';

await build({ configFile: './astro.worker.config.mjs' });

// Adapter 15 writes the versioned Cloudflare Build Output. Only its public
// assets belong in Wrangler's existing, CI-verified production artifact.
const source = new URL('../.cloudflare/output/v1/workers/default/assets/', import.meta.url);
const target = new URL('../dist/client/', import.meta.url);
for (const name of ['index.html', 'orbit-runtime/post/index.html', '_headers']) {
  if (!(await lstat(new URL(name, source))).isFile()) throw new Error('Incomplete Orbit asset bundle.');
}
await cp(source, target, { recursive: true, force: false, errorOnExist: true });
// Keep the upload exclusions and verification contract from adapter 14.
const exclusions = 'wrangler.json\n.dev.vars\n';
const ignore = new URL('.assetsignore', target);
try {
  await writeFile(ignore, exclusions, { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST' || await readFile(ignore, 'utf8') !== exclusions) throw error;
}
