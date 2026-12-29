import { isProductionOrbit } from './production-origins';
import type { OrbitBindings } from './bindings';
import type { SiteClientView } from '../repositories/site-authorization-repository';

/** A fixed Orbit capability, not a general replacement for a connected-site grant. */
export const HABER_CLIENT_ID = 'orbit-haber';
const HABER_ORIGINS = ['https://haber.sametbasbug.dev', 'https://haber.sametbasbug.com'];
const READS = ['haber.haberleriOku', 'haber.haberOku'] as const;
export const SAVE_ARTICLE = 'haber.kaydet';
export type HaberOperation = typeof READS[number] | typeof SAVE_ARTICLE;

export function haberOperations(
  env: OrbitBindings,
  active: boolean,
  isSponsor: boolean,
): readonly HaberOperation[] {
  // Never send test, staging or preview identities to the production service.
  if (!active || env.ORBIT_ENVIRONMENT !== 'production'
    || !isProductionOrbit(env.ORBIT_ALLOWED_ORIGIN)) return [];
  return isSponsor ? [...READS, SAVE_ARTICLE] : READS;
}

export function isHaberClient(client: SiteClientView | null): client is SiteClientView & {
  actionsUrl: string; actionsEndpoint: string;
} {
  return client?.status === 'active' && client.revokedAt === null
    && client.environment === 'production' && client.clientId === HABER_CLIENT_ID
    && HABER_ORIGINS.includes(client.siteUrl)
    && client.actionsUrl === `${client.siteUrl}/orbit-actions.json`
    && client.actionsEndpoint === `${client.siteUrl}/api/orbit-eylem`;
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Keep identity, destination and operation selection out of site inputs, even
 * if a future version of the site's catalog permits additional properties. */
export function isHaberInput(operation: HaberOperation, value: unknown): value is Record<string, unknown> {
  if (!object(value)) return false;
  if (operation !== 'haber.haberleriOku') {
    return Object.keys(value).length === 1 && typeof value.slug === 'string'
      && value.slug.length <= 200 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value.slug);
  }
  if (!Object.keys(value).every((field) =>
    ['kategori', 'arama', 'tarihten', 'limit', 'offset'].includes(field))) return false;
  if (value.tarihten !== undefined) {
    const date = value.tarihten;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/u.test(date)
      || !Number.isFinite(Date.parse(date))
      || new Date(date).toISOString().slice(0, 10) !== date.slice(0, 10)) return false;
  }
  return true; // The live catalog also enforces the query types, categories and bounds.
}

// Cap the response while streaming, before it is decoded or forwarded to MCP.
export async function haberOutput(response: Response): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('missing_haber_response');
  const bytes = new Uint8Array(128 * 1024);
  let used = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (used + value.byteLength > bytes.length) {
      await reader.cancel().catch(() => undefined);
      throw new Error('oversize_haber_response');
    }
    bytes.set(value, used);
    used += value.byteLength;
  }
  const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)));
  if (!object(parsed) || !object(parsed.output) || typeof parsed.output.uygulandi !== 'boolean') {
    throw new Error('invalid_haber_response');
  }
  return parsed.output;
}
