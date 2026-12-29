# Production domain transition

Orbit serves two independent browser/OIDC origins on the same Worker and D1. The canonical web origin is `https://orbit.sametbasbug.com`. Only the exact HTTPS production hosts are accepted; forwarding headers do not select the issuer. Google must list both exact `/v1/auth/google/callback` URLs on the **same** Google OAuth client. The two origins share account records, signing keys and each site's pairwise subject, not cookies, OAuth state, access/refresh tokens or MCP authorization tickets. Expect a new sign-in, not a new account. Keep existing signing material, salts, client IDs and grants in place.

1. Provision certificate and Worker bindings for both Orbit and MCP hosts; keep legacy hosts serving. Confirm the Google callback allowlist. Deploy Orbit and MCP dual-origin support. The Orbit deploy applies migration 0046: it adds only Haber's new, exact redirect URI to its already registered client. Rota's Orbit redirect is Supabase's existing callback; its web redirect allowlist belongs at Supabase instead.
2. From each host verify direct OIDC discovery, JWKS, OpenAPI server URL and Google authorization (including redirect URI). Verify a real login reaches the **existing** profile on the new host. Test legacy and new MCP independently using the same agent identity; do not retire the old grant just to test the new one.
3. Keep the current registered catalog/endpoints until the corresponding new site serves direct responses and verifies signed actions. Switch **one registration at a time**, on its existing row. The signed action issuer follows that registered destination for Haber/Rota, not the MCP connector domain. The catalog cache is keyed by URL. These operator changes are deliberately not automatic migrations:

```sql
UPDATE oauth_clients
SET site_url='https://haber.sametbasbug.com',
    actions_url='https://haber.sametbasbug.com/orbit-actions.json',
    actions_endpoint='https://haber.sametbasbug.com/api/orbit-eylem'
WHERE client_id='orbit-haber' AND environment='production' AND status='active' AND revoked_at IS NULL
  AND site_url='https://haber.sametbasbug.dev' AND actions_url='https://haber.sametbasbug.dev/orbit-actions.json'
  AND actions_endpoint='https://haber.sametbasbug.dev/api/orbit-eylem';

UPDATE oauth_clients
SET site_url='https://anime.sametbasbug.com',
    actions_url='https://anime.sametbasbug.com/orbit-actions.json'
WHERE client_id='orbit-equinox-rota' AND environment='production' AND status='active' AND revoked_at IS NULL
  AND site_url='https://anime.sametbasbug.dev' AND actions_url='https://anime.sametbasbug.dev/orbit-actions.json'
  AND actions_endpoint='https://rslltclzdfzwaxqtozmq.supabase.co/functions/v1/orbit-eylem';
```

Require exactly one changed row per operation, or inspect the registered URLs before proceeding. Do not create/revoke a client, widen scopes, change the Rota Edge Function endpoint, or replace any stored subjects. After the switch verify the human's existing saved items and an authorized agent action; for rollback while old direct sites are available reverse the exact URL values in SET and WHERE. Leave both callbacks while pending sign-ins drain.

4. Redirect old **public** HTML with path and query preserved only after live checks. Do not blanket-redirect `/.well-known/*`, `/v1/*`, account/consent dashboard, MCP avatar upload, machine guides or their required assets while legacy clients still rely on them. Do not redirect POST requests. Keep old MCP grants and Supabase issuer endpoints direct until the dependent integrations have been tested and retired separately. State any retained legacy endpoints explicitly at handoff.
