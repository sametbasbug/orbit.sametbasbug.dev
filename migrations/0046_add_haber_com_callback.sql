-- Add a second exact callback on the existing production client. Leave all
-- account links, grants, scopes and the legacy callback intact.
INSERT INTO oauth_client_redirect_uris (id, client_id, redirect_uri, created_at)
SELECT 'orbit-haber-com-callback-v1', c.id,
       'https://haber.sametbasbug.com/giris/orbit/donus', unixepoch() * 1000
FROM oauth_clients c
JOIN oauth_client_redirect_uris r ON c.id=r.client_id
WHERE c.client_id='orbit-haber' AND c.environment='production'
  AND c.status='active' AND c.revoked_at IS NULL
  AND r.redirect_uri='https://haber.sametbasbug.dev/giris/orbit/donus'
ON CONFLICT(client_id, redirect_uri) DO NOTHING;
