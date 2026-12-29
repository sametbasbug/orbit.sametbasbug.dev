export const ORBIT_PRIMARY = 'https://orbit.sametbasbug.com';
export const ORBIT_LEGACY = 'https://orbit.sametbasbug.dev';

export function isProductionOrbit(origin: string): boolean {
  return origin === ORBIT_PRIMARY || origin === ORBIT_LEGACY;
}

/** Use the registered destination, not the calling connector, during cutover. */
export function actionIssuer(origin: string, clientId: string, siteUrl: string): string {
  if (!isProductionOrbit(origin)) return origin;
  if (clientId === 'orbit-haber' || clientId === 'orbit-equinox-rota') {
    const prefix = clientId === 'orbit-haber' ? 'haber' : 'anime';
    if (siteUrl === `https://${prefix}.sametbasbug.dev`) return ORBIT_LEGACY;
    if (siteUrl === `https://${prefix}.sametbasbug.com`) return ORBIT_PRIMARY;
  }
  return origin;
}

/** Keep pre-migration token digests intact; the new issuer uses its own context. */
export function issuerScopedSecret(origin: string, secret: string): string {
  return origin === ORBIT_PRIMARY ? `orbit:com:v1:${secret}` : secret;
}
