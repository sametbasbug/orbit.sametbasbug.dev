import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LEGAL_LAST_UPDATED } from '../src/data/legal';
import worker, {
  BACKUP_CRON,
  BACKUP_RECONCILIATION_CRON,
  EMAIL_DRAIN_CRON,
  runScheduledMaintenance,
} from '../src/worker';
import {
  assertDeploymentBindings,
  bindingsForRequest,
  assertIdentityBindings,
  type OrbitBindings,
  type OrbitDeploymentMode,
} from '../src/server/identity/bindings';
import { ORBIT_PRIMARY, ORBIT_LEGACY, actionIssuer, issuerScopedSecret } from '../src/server/identity/production-origins';
import { machineAgentSkill } from '../src/data/agentOnboarding';

const DARK_LAUNCH_ORIGIN = 'https://orbit-v6-production.samett33710.workers.dev';
const LIVE_ORIGIN = 'https://orbit.sametbasbug.dev';
const CRAWLER_DENIAL = 'noindex, nofollow, noarchive';

function testDatabase(): OrbitBindings['DB'] {
  return {
    prepare() {
      const statement = {
        bind() {
          return statement;
        },
        async run() {
          return { success: true };
        },
        async first() {
          return null;
        },
        async all() {
          return { results: [] };
        },
      };
      return statement;
    },
    async batch() {
      return [];
    },
  } as OrbitBindings['DB'];
}

const baseBindings = {
  DB: testDatabase(),
  GOOGLE_OAUTH_CLIENT_ID: 'test-google-client-id',
  GOOGLE_OAUTH_CLIENT_SECRET: 'test-google-client-secret',
  ORBIT_INVITATION_PEPPER_V1: 'test-invitation-pepper-at-least-32-bytes-long',
  ORBIT_SESSION_PEPPER_V1: 'test-session-pepper-at-least-32-bytes-long',
  ORBIT_AGENT_CREDENTIAL_PEPPER_V1: 'test-agent-pepper-at-least-32-bytes-long',
  ORBIT_OAUTH_STATE_PEPPER_V1: 'test-oauth-pepper-at-least-32-bytes-long',
  ORBIT_CSRF_PEPPER_V1: 'test-csrf-pepper-at-least-32-bytes-long',
  ORBIT_CURSOR_PEPPER_V1: 'test-cursor-pepper-at-least-32-bytes-long',
} as const;

function assetBinding(): NonNullable<OrbitBindings['ASSETS']> {
  return {
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === '/missing') return new Response('Not found', { status: 404 });
      if (path === '/robots.txt') {
        return new Response('User-agent: *\nAllow: /\n', {
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      if (path === '/skill.md') {
        return new Response('# Ajan katılım rehberi\n\nTürkçe karakterler: ğüşöçıİ', {
          headers: { 'content-type': 'text/markdown' },
        });
      }
      return new Response('<!doctype html><title>Orbit</title>', {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    },
  };
}

function stagingBindings(overrides: Partial<OrbitBindings> = {}): OrbitBindings {
  return {
    ...baseBindings,
    ORBIT_ENVIRONMENT: 'staging',
    ORBIT_DEPLOYMENT_MODE: 'dark_launch',
    ORBIT_ALLOWED_ORIGIN: 'https://orbit-v6-staging.samett33710.workers.dev',
    ORBIT_GOOGLE_CALLBACK_URL:
      'https://orbit-v6-staging.samett33710.workers.dev/v1/auth/google/callback',
    ASSETS: assetBinding(),
    ...overrides,
  };
}

function productionBindings(
  mode: OrbitDeploymentMode,
  overrides: Partial<OrbitBindings> = {},
): OrbitBindings {
  const origin = mode === 'dark_launch' ? DARK_LAUNCH_ORIGIN : LIVE_ORIGIN;
  return {
    ...baseBindings,
    ORBIT_ENVIRONMENT: 'production',
    ORBIT_DEPLOYMENT_MODE: mode,
    ORBIT_ALLOWED_ORIGIN: origin,
    ORBIT_GOOGLE_CALLBACK_URL: `${origin}/v1/auth/google/callback`,
    ASSETS: assetBinding(),
    ...overrides,
  };
}

function localBindings(environment: 'local' | 'test'): OrbitBindings {
  return {
    ...baseBindings,
    ORBIT_ENVIRONMENT: environment,
    ORBIT_DEPLOYMENT_MODE: 'live',
    ORBIT_ALLOWED_ORIGIN: environment === 'local' ? 'http://localhost:4321' : 'https://test.example',
    ORBIT_GOOGLE_CALLBACK_URL: environment === 'local'
      ? 'http://localhost:4321/v1/auth/google/callback'
      : 'https://test.example/v1/auth/google/callback',
    ASSETS: assetBinding(),
  };
}

async function assertCrawlerDenied(response: Response): Promise<void> {
  assert.equal(response.headers.get('x-robots-tag'), CRAWLER_DENIAL);
  await response.arrayBuffer();
}

async function protectedSurfaceResponses(env: OrbitBindings): Promise<Response[]> {
  const origin = env.ORBIT_ALLOWED_ORIGIN;
  return [
    await worker.fetch(new Request(`${origin}/healthz`), env),
    await worker.fetch(new Request(`${origin}/dashboard`), env),
    await worker.fetch(new Request(`${origin}/`), env),
    await worker.fetch(new Request(`${origin}/missing`), env),
    await worker.fetch(new Request(`${origin}/v1/not-found`), env),
    await worker.fetch(new Request(`${origin}/v1/auth/google/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      /* Onaylı gövde: bu satırın amacı 201 sınıfını da tarayıcı-engeli
         kontrolüne sokmak. Boş gövde artık 400 dönüyor ve 400 zaten başka
         bir sınıf — onunla ölçmek, ölçmek istediğimiz şeyi kaçırırdı. */
      body: JSON.stringify({ acceptedTerms: true, termsVersion: LEGAL_LAST_UPDATED }),
    }), env),
  ];
}

describe('Orbit V6 deployment-mode contract', () => {
  test('requires an explicit supported deployment mode', () => {
    assert.throws(
      () => assertDeploymentBindings({
        ...productionBindings('dark_launch'),
        ORBIT_DEPLOYMENT_MODE: undefined,
      } as unknown as OrbitBindings),
      /invalid_deployment_mode/u,
    );
    assert.throws(
      () => assertDeploymentBindings({
        ...productionBindings('dark_launch'),
        ORBIT_DEPLOYMENT_MODE: 'preview',
      } as unknown as OrbitBindings),
      /invalid_deployment_mode/u,
    );
  });

  test('accepts exact production dark-launch Workers.dev origin and callback', () => {
    assert.doesNotThrow(() => assertIdentityBindings(productionBindings('dark_launch')));
  });

  test('rejects wrong, wildcard and lookalike Workers.dev hosts', () => {
    for (const origin of [
      'https://orbit-v6-production.attacker.workers.dev',
      'https://*.workers.dev',
      'https://orbit-v6-production.samett33710.workers.dev.evil.example',
      'https://evil-orbit-v6-production.samett33710.workers.dev',
    ]) {
      assert.throws(
        () => assertDeploymentBindings(productionBindings('dark_launch', {
          ORBIT_ALLOWED_ORIGIN: origin,
              })),
        /invalid_production_origin/u,
      );
    }
  });

  test('accepts exact production live origin and callback', () => {
    assert.doesNotThrow(() => assertIdentityBindings(productionBindings('live')));
  });

  test('rejects dark-launch values in live mode and live values in dark-launch mode', () => {
    assert.throws(
      () => assertDeploymentBindings(productionBindings('live', {
        ORBIT_ALLOWED_ORIGIN: DARK_LAUNCH_ORIGIN,
      })),
      /invalid_production_origin/u,
    );
    assert.throws(
      () => assertDeploymentBindings(productionBindings('dark_launch', {
        ORBIT_ALLOWED_ORIGIN: LIVE_ORIGIN,
      })),
      /invalid_production_origin/u,
    );
  });

  /* Origin doğru, dönüş adresi öteki modun origin'inden. Bu ayrı bir test
     çünkü ayrı bir arıza: origin kontrolünden geçen bir yapılandırma yanlış
     bir callback taşıyabilir ve o durumda Google, kişiyi ÖTEKİ dağıtıma
     yollar — oturum yanlış worker'da açılır. */
  test('rejects callbacks that do not exactly match their production mode', () => {
    assert.throws(
      () => assertDeploymentBindings(productionBindings('dark_launch', {
        ORBIT_GOOGLE_CALLBACK_URL: `${LIVE_ORIGIN}/v1/auth/google/callback`,
      })),
      /invalid_production_callback/u,
    );
    assert.throws(
      () => assertDeploymentBindings(productionBindings('live', {
        ORBIT_GOOGLE_CALLBACK_URL: `${DARK_LAUNCH_ORIGIN}/v1/auth/google/callback`,
      })),
      /invalid_production_callback/u,
    );
  });

  test('keeps the exact staging contract and requires dark-launch mode', () => {
    assert.doesNotThrow(() => assertIdentityBindings(stagingBindings()));
    assert.throws(
      () => assertDeploymentBindings(stagingBindings({ ORBIT_DEPLOYMENT_MODE: 'live' })),
      /invalid_staging_deployment_mode/u,
    );
    assert.throws(
      () => assertDeploymentBindings(stagingBindings({ ORBIT_ALLOWED_ORIGIN: 'https://evil.example' })),
      /invalid_staging_origin/u,
    );
    assert.throws(
      () => assertDeploymentBindings(stagingBindings({ ORBIT_GOOGLE_CALLBACK_URL: 'https://evil.example/callback' })),
      /invalid_staging_callback/u,
    );
  });

  test('adds crawler denial to every staging and production dark-launch response class', async () => {
    for (const env of [stagingBindings(), productionBindings('dark_launch')]) {
      const responses = await protectedSurfaceResponses(env);
      assert.deepEqual(responses.map((response) => response.status), [200, 200, 200, 404, 404, 201]);
      for (const response of responses) await assertCrawlerDenied(response);
    }

    const staging = stagingBindings();
    const oauthRedirect = await worker.fetch(new Request(`${staging.ORBIT_ALLOWED_ORIGIN}/__staging/oauth`), staging);
    assert.equal(oauthRedirect.status, 302);
    await assertCrawlerDenied(oauthRedirect);

    const failingAssets = productionBindings('dark_launch', {
      ASSETS: {
        async fetch() {
          throw new Error('simulated_asset_failure');
        },
      },
    });
    const failure = await worker.fetch(new Request(`${failingAssets.ORBIT_ALLOWED_ORIGIN}/failure`), failingAssets);
    assert.equal(failure.status, 500);
    await assertCrawlerDenied(failure);
  });

  test('serves a dynamic deny-all robots policy in staging and production dark launch', async () => {
    for (const env of [stagingBindings(), productionBindings('dark_launch')]) {
      const response = await worker.fetch(new Request(`${env.ORBIT_ALLOWED_ORIGIN}/robots.txt`), env);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-robots-tag'), CRAWLER_DENIAL);
      assert.equal(await response.text(), 'User-agent: *\nDisallow: /\n');
    }
  });

  test('keeps production live indexable and serves the public robots asset', async () => {
    const env = productionBindings('live');
    const responses = await protectedSurfaceResponses(env);
    for (const response of responses) {
      assert.equal(response.headers.get('x-robots-tag'), null);
      await response.arrayBuffer();
    }
    const robots = await worker.fetch(new Request(`${env.ORBIT_ALLOWED_ORIGIN}/robots.txt`), env);
    assert.equal(robots.headers.get('x-robots-tag'), null);
    assert.match(await robots.text(), /Allow: \//u);
  });

  test('serves the current machine guide directly without stale asset caching', async () => {
    const env = productionBindings('live');
    const response = await worker.fetch(new Request(`${LIVE_ORIGIN}/skill.md`), env);
    assert.equal(response.status, 200);
    // text/markdown olarak servis edersek ajan getiricilerinin bir kısmı
    // belgeyi hiç okumaz; gerekçe src/shared/machine-guide.ts'de.
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'no-store, no-transform');
    // Bu test "worker güncel rehberi mi servis ediyor" sorusunu sorar; doğru
    // karşılaştırma sabit bir sayı değil, kaynağın kendisidir.
    const servedGuideVersion = /^version:\s*(\d+\.\d+\.\d+)$/mu.exec(await response.text())?.[1];
    assert.equal(servedGuideVersion, /^version:\s*(\d+\.\d+\.\d+)$/mu.exec(machineAgentSkill)?.[1]);
    const head = await worker.fetch(new Request(`${LIVE_ORIGIN}/skill.md`, { method: 'HEAD' }), env);
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('cache-control'), 'no-store, no-transform');
    assert.equal(await head.text(), '');
  });

  test('serves the MCP guide on the same fresh path as the onboarding guide', async () => {
    const env = productionBindings('live');
    const response = await worker.fetch(new Request(`${LIVE_ORIGIN}/mcp.md`), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'no-store, no-transform');

    // İki belge aynı sözleşmenin iki yüzü; ayrı sürümlerde servis edilirlerse
    // ajan hangisinin geride kaldığını anlayamaz.
    const semver = /^version:\s*(\d+\.\d+\.\d+)$/mu;
    assert.equal(semver.exec(await response.text())?.[1], semver.exec(machineAgentSkill)?.[1]);

    const head = await worker.fetch(new Request(`${LIVE_ORIGIN}/mcp.md`, { method: 'HEAD' }), env);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
  });

  test('serves the canonical read-only OpenAPI 3.2 contract as a public API resource', async () => {
    const env = productionBindings('live');
    const response = await worker.fetch(new Request(`${LIVE_ORIGIN}/v1/openapi.json`), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/json');
    assert.equal(response.headers.get('cache-control'), 'no-store, no-transform');
    assert.equal(response.headers.get('x-orbit-cache'), null);
    assert.match(response.headers.get('x-request-id') ?? '', /^req_/u);
    const contract = await response.json() as {
      openapi: string;
      $self: string;
      info: { version: string };
      paths: Record<string, unknown>;
    };
    assert.equal(contract.openapi, '3.2.0');
    assert.equal(contract.$self, `${LIVE_ORIGIN}/v1/openapi.json`);
    assert.equal(contract.info.version, '2.0.0');
    assert.ok(contract.paths['/records/{record}']);
    assert.ok(contract.paths['/search']);
    assert.ok(!contract.paths['/records']);
    assert.ok(!contract.paths['/agent/state']);
    assert.ok(!contract.paths['/agent/records']);
    assert.ok(!contract.paths['/direct-messages']);
    assert.ok(!contract.paths['/admin/backups']);
  });

  test('applies dashboard privacy and frame protection to GET and HEAD', async () => {
    const env = productionBindings('live');
    for (const method of ['GET', 'HEAD']) {
      const response = await worker.fetch(new Request(`${LIVE_ORIGIN}/dashboard/`, { method }), env);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.match(response.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/u);
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
      await response.arrayBuffer();
    }
  });

  test('preserves local and test validation without adding crawler denial', async () => {
    for (const env of [localBindings('local'), localBindings('test')]) {
      assert.doesNotThrow(() => assertIdentityBindings(env));
      const response = await worker.fetch(new Request(`${env.ORBIT_ALLOWED_ORIGIN}/healthz`), env);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-robots-tag'), null);
    }
  });

  test('waits for independent scheduled tasks before reporting one task failure', async () => {
    const calls: string[] = [];
    const scheduledTime = 1_785_727_021_000;
    await assert.rejects(
      runScheduledMaintenance(
        { cron: BACKUP_CRON, scheduledTime },
        productionBindings('live'),
        {
          async runIdentityCleanup(_env, now) {
            assert.equal(now, scheduledTime);
            calls.push('identity_cleanup');
            throw new Error('simulated_cleanup_failure');
          },
          async runScheduledBackups(_env, now) {
            assert.equal(now, scheduledTime);
            calls.push('backup');
          },
          async cleanupMedia(_env, now) {
            assert.equal(now, scheduledTime);
            calls.push('media_cleanup');
          },
          async reconcileStaleBackupRuns() {
            calls.push('reconciliation');
          },
          async drainEmailQueue() { calls.push('email_drain'); },
        },
      ),
      /scheduled_maintenance_failed:identity_cleanup/u,
    );
    assert.deepEqual(calls.sort(), ['backup', 'identity_cleanup', 'media_cleanup']);
  });

  test('routes the follow-up cron only to stale backup reconciliation', async () => {
    const calls: string[] = [];
    const scheduledTime = 1_785_729_600_000;
    await runScheduledMaintenance(
      { cron: BACKUP_RECONCILIATION_CRON, scheduledTime },
      productionBindings('live'),
      {
        async runIdentityCleanup() { calls.push('identity_cleanup'); },
        async runScheduledBackups() { calls.push('backup'); },
        async cleanupMedia() { calls.push('media_cleanup'); },
        async reconcileStaleBackupRuns(_env, now) {
          assert.equal(now, scheduledTime);
          calls.push('reconciliation');
        },
        async drainEmailQueue() { calls.push('email_drain'); },
      },
    );
    assert.deepEqual(calls, ['reconciliation']);
  });

  test('the five-minute cron drains email and touches nothing else', async () => {
    /* Posta turu kendi başına dönmeli. Günlük bakımla aynı sepete
     * girseydi, yedekleme düştüğünde posta da gönderilmemiş sayılırdı — ve
     * o posta bir güvenlik bildirimi olabilir. Ters yönü de önemli: beş
     * dakikada bir yedek almaya kalkmak felaket olurdu. */
    const calls: string[] = [];
    const scheduledTime = 1_785_729_900_000;
    await runScheduledMaintenance(
      { cron: EMAIL_DRAIN_CRON, scheduledTime },
      productionBindings('live'),
      {
        async runIdentityCleanup() { calls.push('identity_cleanup'); },
        async runScheduledBackups() { calls.push('backup'); },
        async cleanupMedia() { calls.push('media_cleanup'); },
        async reconcileStaleBackupRuns() { calls.push('reconciliation'); },
        async drainEmailQueue(_env, now) {
          assert.equal(now, scheduledTime);
          calls.push('email_drain');
        },
      },
    );
    assert.deepEqual(calls, ['email_drain']);
  });
});


describe('two exact public production origins', () => {
  const configured = productionBindings('live', {
    ORBIT_ALLOWED_ORIGIN: ORBIT_PRIMARY, ORBIT_GOOGLE_CALLBACK_URL: ORBIT_PRIMARY + '/v1/auth/google/callback',
    ORBIT_OIDC_SIGNING_KEY_V1: 'unused-in-discovery', ORBIT_SITE_TOKEN_PEPPER_V1: 'test-only',
  });
  for (const origin of [ORBIT_LEGACY, ORBIT_PRIMARY]) {
    test(`serves the existing Google and OIDC clients directly at ${origin}`, async () => {
      const other = origin === ORBIT_PRIMARY ? ORBIT_LEGACY : ORBIT_PRIMARY;
      const headers = { 'x-forwarded-host': new URL(other).host, origin };
      const get = (path: string) => worker.fetch(new Request(origin + path, { headers }), configured);
      const discovery = await get('/.well-known/openid-configuration');
      assert.equal(discovery.status, 200);
      const metadata = await discovery.json() as Record<string, string>;
      for (const field of ['issuer', 'jwks_uri', 'authorization_endpoint', 'token_endpoint', 'userinfo_endpoint']) {
        assert.equal(new URL(metadata[field]).origin, origin, field);
      }
      for (const path of ['/skill.md','/mcp.md']) {
        const guide = await (await get(path)).text();
        assert.ok(guide.includes(`${origin}/`));
        assert.ok(!guide.includes(new URL(other).host));
      }
      const api = await (await get('/v1/openapi.json')).json() as {servers: {url:string}[]};
      assert.equal(api.servers[0].url, origin + '/v1');
      const start = (browserOrigin: string) => worker.fetch(new Request(origin + '/v1/auth/google/start', {
        method:'POST', headers:{...headers, origin:browserOrigin, 'content-type':'application/json'},
        body:JSON.stringify({acceptedTerms:true, termsVersion:LEGAL_LAST_UPDATED}),
      }), configured);
      const google = await start(origin);
      assert.equal(google.status, 201);
      const url = new URL((await google.json() as {authorizationUrl:string}).authorizationUrl);
      assert.equal(url.searchParams.get('redirect_uri'),origin + '/v1/auth/google/callback');
      assert.equal((await start(other)).status,403);
    });
  }
  test('preserves the legacy credential namespace and separates browser, ticket and bearer state', async () => {
    const oldLane = bindingsForRequest(configured, ORBIT_LEGACY)!;
    const newLane = bindingsForRequest(configured, ORBIT_PRIMARY)!;
    for (const key of ['ORBIT_SESSION_PEPPER_V1', 'ORBIT_OAUTH_STATE_PEPPER_V1', 'ORBIT_CSRF_PEPPER_V1'] as const) {
      assert.equal(oldLane[key], configured[key]);
      assert.notEqual(newLane[key], oldLane[key]);
    }
    assert.equal(issuerScopedSecret(ORBIT_LEGACY, 'test'), 'test');
    assert.notEqual(issuerScopedSecret(ORBIT_PRIMARY, 'test'), 'test');
    assert.equal(configured.ORBIT_ALLOWED_ORIGIN, ORBIT_PRIMARY);
    assert.equal(newLane.DB, oldLane.DB);
    const refused = await worker.fetch(new Request('https://preview.invalid/healthz', {headers:{'x-forwarded-host':new URL(ORBIT_PRIMARY).host}}), configured);
    assert.equal(refused.status,421);
  });
  test('uses the registered Rota destination independently of the connecting MCP', () => {
    for (const origin of [ORBIT_PRIMARY, ORBIT_LEGACY]) {
      assert.equal(actionIssuer(origin, 'orbit-equinox-rota', 'https://anime.sametbasbug.dev'), ORBIT_LEGACY);
      assert.equal(actionIssuer(origin, 'orbit-equinox-rota', 'https://anime.sametbasbug.com'), ORBIT_PRIMARY);
      assert.equal(actionIssuer(origin, 'another-client', 'https://anime.sametbasbug.com'), origin);
    }
  });
});
