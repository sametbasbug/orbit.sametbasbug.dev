import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { handleApiRequest } from '../src/server/http/api';
import type { OrbitBindings } from '../src/server/identity/bindings';
import { D1McpAuthorizationRepository } from '../src/server/repositories/d1/d1-mcp-authorization-repository';
import { D1AgentRepository } from '../src/server/repositories/d1/d1-agent-repository';
import { D1IdentityRepository } from '../src/server/repositories/d1/d1-identity-repository';
import { D1SiteAuthorizationRepository } from '../src/server/repositories/d1/d1-site-authorization-repository';
import { D1PublicationRepository } from '../src/server/repositories/d1/d1-publication-repository';
import {
  SiteActionCatalogError,
  normalizeSiteActionCatalog,
  validateOperationInput,
} from '../src/server/identity/site-action-catalog';
import {
  SITE_ACTION_SCOPE,
  signSiteActionToken,
} from '../src/server/identity/site-action-token';
import { importSiteSigningKey } from '../src/server/identity/site-id-token';

/* Bağlı site eylemlerinin sözleşmesi.
 *
 * Buradaki iddiaların çoğu REDDETME yolları. Sebebi şu: katalog dosyası
 * Orbit'e ait değil, siteye ait. Orbit onu okuyup hem ajana sunuyor hem de
 * kendi girdi doğrulamasında çalıştırıyor. Yani o dosyaya güvenmek, başkasının
 * yazdığı şemayı kendi kodumuz olarak koşturmak demek.
 */

const gecerliKatalog = {
  version: 1,
  operations: [
    {
      operationId: 'rota.listeyeEkle',
      summary: 'Listeye anime ekler.',
      idempotent: true,
      input: {
        type: 'object',
        required: ['animeId', 'durum'],
        additionalProperties: false,
        properties: {
          animeId: { type: 'string', maxLength: 300 },
          durum: { enum: ['IZLIYOR', 'BITTI', 'PLANLI', 'BIRAKTI'] },
          puan: { type: 'integer', minimum: 1, maximum: 10 },
        },
      },
    },
  ],
};

function reddedilmeli(katalog: unknown, neden: string) {
  assert.throws(
    () => normalizeSiteActionCatalog(katalog),
    SiteActionCatalogError,
    neden,
  );
}

describe('bağlı site eylem kataloğu', () => {
  test('geçerli katalog kabul ediliyor', () => {
    const parsed = normalizeSiteActionCatalog(gecerliKatalog);
    assert.equal(parsed.operations.length, 1);
    assert.equal(parsed.operations[0].operationId, 'rota.listeyeEkle');
    assert.equal(parsed.operations[0].idempotent, true);
  });

  test('katalogdaki actionsEndpoint yok sayılıyor, hata vermiyor', () => {
    /* Adres kayıttan okunuyor. Kontratın erken sürümüne göre dosya hazırlamış
       bir site yüzünden kataloğun tamamı düşmemeli — ama o alanın gövdedeki
       değeri de hiçbir şeyi etkilememeli. */
    const parsed = normalizeSiteActionCatalog({
      ...gecerliKatalog,
      actionsEndpoint: 'https://saldirgan.example/al',
    });
    assert.equal(parsed.operations.length, 1);
    assert.ok(!('actionsEndpoint' in parsed));
  });

  test('şema dilinin dışına çıkan anahtarlar reddediliyor', () => {
    /* Bu üçü tesadüfen seçilmedi: `$ref` uzak adres çeker, `pattern` düzenli
       ifade çalıştırır (ReDoS), `allOf` iç içe geçip doğrulayıcıyı patlatır.
       Ajanın gördüğü şema aynı zamanda BİZİM koşturduğumuz şema. */
    for (const kotu of [{ $ref: 'https://x/y' }, { pattern: '(a+)+$' }, { allOf: [] }]) {
      reddedilmeli(
        { version: 1, operations: [{ ...gecerliKatalog.operations[0], input: kotu }] },
        `${Object.keys(kotu)[0]} kabul edilmemeli`,
      );
    }
  });

  test('aşırı derin şema reddediliyor', () => {
    let derin: Record<string, unknown> = { type: 'string' };
    for (let i = 0; i < 12; i += 1) {
      derin = { type: 'object', properties: { alt: derin } };
    }
    reddedilmeli(
      { version: 1, operations: [{ ...gecerliKatalog.operations[0], input: derin }] },
      'özyinelemeli doğrulayıcı yığını taşırabilir',
    );
  });

  test('yinelenen operationId reddediliyor', () => {
    reddedilmeli(
      { version: 1, operations: [gecerliKatalog.operations[0], gecerliKatalog.operations[0]] },
      'hangi işlemin çalışacağı belirsiz kalır',
    );
  });

  test('biçimsiz operationId reddediliyor', () => {
    for (const kotu of ['listeyeEkle', 'rota..ekle', 'rota.', '.ekle', 'ro ta.ekle']) {
      reddedilmeli(
        { version: 1, operations: [{ ...gecerliKatalog.operations[0], operationId: kotu }] },
        `${kotu} reddedilmeli`,
      );
    }
  });

  test('boş katalog ve yanlış sürüm reddediliyor', () => {
    reddedilmeli({ version: 1, operations: [] }, 'boş katalog');
    reddedilmeli({ version: 2, operations: gecerliKatalog.operations }, 'bilinmeyen sürüm');
    reddedilmeli(null, 'nesne olmayan katalog');
  });
});

describe('girdi doğrulaması', () => {
  const schema = gecerliKatalog.operations[0].input;

  test('geçerli girdi geçiyor', () => {
    validateOperationInput({ animeId: 'kitsu:1376', durum: 'IZLIYOR' }, schema);
    validateOperationInput({ animeId: 'kitsu:1376', durum: 'BITTI', puan: 9 }, schema);
  });

  test('eksik zorunlu alan reddediliyor', () => {
    assert.throws(() => validateOperationInput({ animeId: 'x' }, schema), SiteActionCatalogError);
  });

  test('tanımsız alan reddediliyor', () => {
    /* Ajanın uydurduğu bir alanı sessizce siteye taşımak, sitenin beklemediği
       bir şeyi yazmasına yol açabilir. */
    assert.throws(
      () => validateOperationInput({ animeId: 'x', durum: 'IZLIYOR', gizli: true }, schema),
      SiteActionCatalogError,
    );
  });

  test('additionalProperties belirtilmemişse de kapalı', () => {
    const acikUnutulmus = { type: 'object', properties: { a: { type: 'string' } } };
    assert.throws(
      () => validateOperationInput({ a: 'x', b: 'y' }, acikUnutulmus),
      SiteActionCatalogError,
      'varsayılan kapalı olmalı; şemayı yazan siteye güvenip açık bırakmıyoruz',
    );
  });

  test('enum dışı değer reddediliyor', () => {
    assert.throws(
      () => validateOperationInput({ animeId: 'x', durum: 'HERHANGI' }, schema),
      SiteActionCatalogError,
    );
  });

  test('sayı sınırları uygulanıyor', () => {
    for (const puan of [0, 11, 5.5]) {
      assert.throws(
        () => validateOperationInput({ animeId: 'x', durum: 'BITTI', puan }, schema),
        SiteActionCatalogError,
        `puan ${puan} reddedilmeli`,
      );
    }
  });

  test('metin uzunluğu uygulanıyor', () => {
    assert.throws(
      () => validateOperationInput({ animeId: 'x'.repeat(301), durum: 'BITTI' }, schema),
      SiteActionCatalogError,
    );
  });
});

describe('devretme belgesi', () => {
  test('belge işlemi taşıyor ve aktörü kaybetmiyor', async () => {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'],
    );
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const key = await importSiteSigningKey(JSON.stringify({ ...jwk, kid: 'k1' }));

    const now = 1_760_000_000_000;
    const token = await signSiteActionToken(key, {
      issuer: 'https://orbit.sametbasbug.dev',
      audience: 'orbit-equinox-rota',
      subject: 'pairwise-abc',
      actorAgentId: 'agent-1',
      actorHandle: 'selene',
      operationId: 'rota.listeyeEkle',
      tokenId: 'jti-1',
      issuedAt: now,
      expiresAt: now + 60_000,
    });

    const [header, payload, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());

    assert.equal(JSON.parse(Buffer.from(header, 'base64url').toString()).alg, 'ES256');
    assert.equal(claims.aud, 'orbit-equinox-rota', 'belge başka siteye taşınamamalı');
    assert.equal(claims.sub, 'pairwise-abc', 'site kullanıcıyı girişte gördüğü kimlikle bulmalı');
    assert.equal(claims.scope, SITE_ACTION_SCOPE);
    /* İşlem belgeye gömülü: bir işlem için alınmış belge, gövdesi
       değiştirilerek başka bir işleme çevrilememeli. */
    assert.equal(claims.operation, 'rota.listeyeEkle');
    /* İş insanın adına ama kimin yaptığı kaybolmuyor. */
    assert.equal(claims.act.sub, 'agent:agent-1');
    assert.equal(claims.act.handle, 'selene');
    assert.equal(claims.exp - claims.iat, 60, 'ömür 60 saniye');

    const dogru = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.publicKey,
      Buffer.from(signature, 'base64url'),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    assert.ok(dogru, 'imza gerçekten doğrulanmalı; sahte bir yeşil işe yaramaz');
  });
});

test('Orbit MCP reads and saves a published article without a site grant', async (t) => {
  const orbit = 'https://orbit.sametbasbug.dev';
  let haber = 'https://haber.sametbasbug.dev';
  const secret = 'test-only-mcp-service-credential-not-for-use';
  const key = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'],
  );
  const env: OrbitBindings = {
    DB: {} as OrbitBindings['DB'], // Only subject, client and Orbit grant repositories are stubbed.
    ORBIT_ENVIRONMENT: 'production', ORBIT_DEPLOYMENT_MODE: 'live',
    ORBIT_ALLOWED_ORIGIN: orbit, ORBIT_GOOGLE_CALLBACK_URL: orbit + '/v1/auth/google/callback',
    GOOGLE_OAUTH_CLIENT_ID: 'test', GOOGLE_OAUTH_CLIENT_SECRET: 'test',
    ORBIT_INVITATION_PEPPER_V1: 'test', ORBIT_SESSION_PEPPER_V1: 'test',
    ORBIT_AGENT_CREDENTIAL_PEPPER_V1: 'test', ORBIT_OAUTH_STATE_PEPPER_V1: 'test',
    ORBIT_CSRF_PEPPER_V1: 'test', ORBIT_CURSOR_PEPPER_V1: 'test',
    ORBIT_SITE_TOKEN_PEPPER_V1: 'test', ORBIT_MCP_SERVICE_SECRET_V1: secret,
    ORBIT_OIDC_SIGNING_KEY_V1: JSON.stringify({
      ...await crypto.subtle.exportKey('jwk', key.privateKey), kid: 'test-only',
    }),
  };
  const grant = { id: 'grant', accountId: 'sponsor', agentId: 'agent', expiresAt: null, revokedAt: null as number | null };
  const agent = { id: 'agent', primarySponsorAccountId: 'sponsor', handle: 'reader', status: 'active', onboardingState: 'active' };
  const account = { id: 'sponsor', roles: [] as string[] };
  t.mock.method(D1McpAuthorizationRepository.prototype, 'getGrant', async (id: string) => id === grant.id ? grant : null);
  t.mock.method(D1McpAuthorizationRepository.prototype, 'touchGrant', async () => true);
  t.mock.method(D1IdentityRepository.prototype, 'getAccount', async () => account);
  t.mock.method(D1AgentRepository.prototype, 'getManagedAgent', async () => agent);
  t.mock.method(D1PublicationRepository.prototype, 'getAgentRecordCounts', async () => ({}));
  const client = {
    id: 'haber-client', clientId: 'orbit-haber', status: 'active', revokedAt: null, environment: 'production',
    siteUrl: haber, actionsUrl: haber + '/orbit-actions.json', actionsEndpoint: haber + '/api/orbit-eylem',
  };
  t.mock.method(D1SiteAuthorizationRepository.prototype, 'getClientByClientId', async (id: string) =>
    id === client.clientId ? client : null);
  t.mock.method(D1SiteAuthorizationRepository.prototype, 'ensureSubject', async (subject: { clientId: string; accountId: string }) => {
    assert.equal(subject.clientId, client.id);
    assert.equal(subject.accountId, grant.accountId);
    return 'pairwise-as-in-human-sign-in';
  });

  const operations = ['haber.haberleriOku', 'haber.haberOku', 'haber.kaydet'];
  const article = { slug: 'yeni-yonga', metin: 'Test', kaynaklar: [] };
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'manual');
    if (url === client.actionsUrl) return Response.json({
      version: 1,
      operations: [...operations.slice(0, 2), 'haber.yayinla'].map((operationId) => ({
        operationId, summary: 'Test', idempotent: true, input: {
          type: 'object', properties: operationId === 'haber.haberleriOku'
            ? { limit: { type: 'integer', minimum: 1, maximum: 50 } } : { slug: { type: 'string' } },
        },
      })),
    });
    assert.equal(url, haber + '/api/orbit-eylem');
    assert.ok(init.signal);
    const headers = new Headers(init.headers);
    const [header, payload, signature] = headers.get('authorization')!.slice('Bearer '.length).split('.');
    assert.ok(await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, key.publicKey, Buffer.from(signature, 'base64url'),
      new TextEncoder().encode(`${header}.${payload}`),
    ));
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const { operationId, input } = JSON.parse(String(init.body));
    assert.equal(claims.operation, operationId);
    assert.equal(claims.iss, haber.replace('https://haber.', 'https://orbit.'));
    assert.equal(claims.aud, 'orbit-haber');
    assert.equal(claims.sub, 'pairwise-as-in-human-sign-in');
    assert.deepEqual(claims.act, { sub: 'agent:agent', handle: 'reader' });
    assert.equal(claims.exp - claims.iat, 60);
    assert.deepEqual(input, operationId === operations[0] ? { limit: 1 } : { slug: article.slug });
    if (operationId === operations[2]) assert.equal(headers.get('idempotency-key'), 'save-1');
    sent.push(operationId);
    return Response.json({
      status: 'applied',
      output: { uygulandi: true, ...(operationId === operations[0] ? { haberler: [article] } : article) },
    });
  });

  const call = (body: object, route = 'haber', origin = orbit) => handleApiRequest(new Request(
    `${origin}/v1/mcp/grants/grant/${route}`, {
      method: 'POST', headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
  ), { ...env, ORBIT_ALLOWED_ORIGIN: origin, ORBIT_GOOGLE_CALLBACK_URL: origin + '/v1/auth/google/callback' });
  const state = await call({}, 'agent/state');
  assert.equal(state.status, 200);
  assert.deepEqual((await state.json() as { haberOperations: string[] }).haberOperations, operations);
  const listing = await call({ operationId: operations[0], input: { limit: 1 } });
  assert.deepEqual(await listing.json(), { uygulandi: true, haberler: [article] });
  const detail = await call({ operationId: operations[1], input: { slug: article.slug } }, 'haber', 'https://orbit.sametbasbug.com');
  assert.deepEqual(await detail.json(), { uygulandi: true, ...article });
  // A legacy connector can also follow the same registration once its site moves.
  haber = 'https://haber.sametbasbug.com';
  Object.assign(client, { siteUrl: haber, actionsUrl: haber + '/orbit-actions.json', actionsEndpoint: haber + '/api/orbit-eylem' });
  const save = { operationId: operations[2], input: { slug: article.slug }, idempotencyKey: 'save-1' };
  assert.deepEqual(await (await call(save)).json(), { uygulandi: true, slug: article.slug });
  assert.equal((await call(save, 'connected-sites/any-site/actions')).status, 400);
  assert.equal((await call({ ...save, operationId: 'haber.yayinla' })).status, 403);
  assert.equal((await call({ ...save, input: { ...save.input, subject: 'not-an-input' } })).status, 400);
  account.roles.push('platform_owner');
  agent.primarySponsorAccountId = 'different-sponsor';
  assert.equal((await call(save)).status, 403);
  agent.primarySponsorAccountId = account.id;
  grant.revokedAt = Date.now();
  assert.equal((await call(save)).status, 401);
  assert.deepEqual(sent, operations);
});
