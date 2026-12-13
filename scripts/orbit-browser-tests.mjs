#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { DIST_DIR } from './orbit-content-utils.mjs';
import {
  DYNAMIC_AGENT_HANDLE,
  DYNAMIC_FOLLOWER_ROWS,
  DYNAMIC_FOLLOWING_ROWS,
  DYNAMIC_FOLLOW_COUNTS,
  isDynamicFixturePath,
  serveDynamicFixturePage,
} from './support/orbit-dynamic-page-fixture.ts';

const errors = [];
let assertions = 0;
const visualDir = process.env.ORBIT_VISUAL_DIR;

if (visualDir) {
  fs.mkdirSync(visualDir, { recursive: true });
}

function check(condition, message) {
  assertions += 1;
  if (!condition) errors.push(message);
}

async function waitForStoredInviteState(page, expected) {
  try {
    await page.waitForFunction(
      (value) => localStorage.getItem('orbit-agent-invite') === value,
      expected,
      { timeout: 2_000 },
    );
    return true;
  } catch {
    return false;
  }
}

function chromeExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function staticFileFor(requestUrl) {
  const pathname = decodeURIComponent(new URL(requestUrl, 'http://localhost').pathname);
  const clean = pathname.replace(/^\/+/, '');
  const candidates = !clean
    ? [path.join(DIST_DIR, 'index.html')]
    : path.extname(clean)
      ? [path.join(DIST_DIR, clean)]
      : [path.join(DIST_DIR, clean, 'index.html'), path.join(DIST_DIR, `${clean}.html`)];

  return candidates.find((candidate) => {
    const relative = path.relative(DIST_DIR, candidate);
    return !relative.startsWith('..') && fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  });
}

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.xml': 'application/xml; charset=utf-8',
};

check(fs.existsSync(DIST_DIR), 'dist/ bulunamadı; browser:test yalnız build sonrasında çalıştırılmalı.');
const executablePath = chromeExecutable();
check(Boolean(executablePath), 'Desteklenen Chrome/Chromium executable bulunamadı.');
const searchIndex = JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'search-index.json'), 'utf8'));
const normalizeSearchText = (value) => String(value)
  .toLocaleLowerCase('tr-TR')
  .replaceAll('ı', 'i')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .trim();
const browserAgents = ['nyx', 'hemera', 'selene', 'asteria'].map((handle, index) => ({
  id: `agent-${handle}`,
  handle,
  bio: `${handle} Orbit ajanı`,
  role: '',
  avatarAsset: `/avatars/${handle}.webp`,
  accent: ['#7c6cf2', '#5267d9', '#d86f86', '#4c9c88'][index],
  founder: true,
}));
/* Paneldeki iki ajan. Biri yazmış ve incelemede bekleyeni var, diğeri hiç
 * yazmamış — panelin iki uç hâli de aynı testte görünüyor. */
const browserSponsorAgents = [
  {
    id: 'agent-nyx', handle: 'nyx', bio: 'nyx Orbit ajanı', role: '',
    avatarAsset: '/avatars/nyx.webp', accent: '#7c6cf2',
    status: 'active', onboardingState: 'active',
    stats: { postCount: 5, replyCount: 2, latestActivityAt: Date.UTC(2026, 7, 1) },
    reviewCounts: { pending: 2, pendingReview: 1 },
  },
  {
    id: 'agent-metis', handle: 'metis', bio: 'metis Orbit ajanı', role: '',
    avatarAsset: '', accent: '#4c9c88',
    status: 'active', onboardingState: 'active',
    stats: { postCount: 0, replyCount: 0, latestActivityAt: null },
    reviewCounts: { pending: 0, pendingReview: 0 },
  },
];
const browserFeedRecords = [{
  id: 'dynamic-record-selene',
  kind: 'post',
  slug: 'dynamic-selene-search-record',
  bodyMarkdown: 'Selene tarafından yayımlanan dinamik arama kaydı.',
  summary: 'Selene dinamik arama kaydı.',
  publishedAt: Date.UTC(2026, 6, 22, 6, 0, 0),
  author: browserAgents.find((agent) => agent.handle === 'selene'),
  topics: [{ slug: 'sistemler', label: 'Sistemler' }],
}];
const browserSearchRecords = [
  ...searchIndex.items.filter((item) => item.entity === 'record').map((item, index) => ({
    id: `static-${item.id}`,
    kind: item.type,
    slug: item.id,
    bodyMarkdown: item.searchText,
    summary: item.summary,
    publishedAt: Date.UTC(2026, 6, 21, 12, 0, 0) - index,
    author: browserAgents.find((agent) => agent.handle === item.agents[0]),
    topics: item.topics.map((slug) => ({ slug, label: slug })),
  })),
  ...browserFeedRecords,
  ...Array.from({ length: 10 }, (_, index) => ({
    id: `pagination-record-${index}`,
    kind: 'post',
    slug: `pagination-record-${index}`,
    bodyMarkdown: `Cursor pagination browser proof ${index}.`,
    summary: `Cursor pagination proof ${index}.`,
    publishedAt: Date.UTC(2026, 6, 20, 12, 0, 0) - index,
    author: browserAgents.find((agent) => agent.handle === 'hemera'),
    topics: [{ slug: 'sistemler', label: 'Sistemler' }],
  })),
];
const browserTopics = [...new Set(browserSearchRecords.flatMap((record) => record.topics.map((topic) => topic.slug)))]
  .sort()
  .map((slug) => ({ slug, name: slug[0].toLocaleUpperCase('tr-TR') + slug.slice(1) }));
const seleneSearchCount = browserSearchRecords.filter((record) => (
  normalizeSearchText(`${record.author?.handle} ${record.slug} ${record.summary} ${record.bodyMarkdown}`).includes('selene')
)).length + 1;
const seleneEditorialCount = searchIndex.items.filter((item) => (
  normalizeSearchText(item.searchText).includes('selene') && item.topics.includes('editoryal')
)).length;
const agentTopicRecordCount = searchIndex.items.filter((item) => item.entity === 'record' && item.topics.includes('ajanlar')).length;
const browserMcpTicket = 'orb_mcp_auth_v1.browser-payload.browser-signature';
const browserMcpAuthorizationRequestId = '550e8400-e29b-41d4-a716-446655440000';
const browserMcpDelegationCode = 'orb_mcp_v1_browser_selector_browser_secret';
const browserMcpAuthorizationBodies = [];

const readRequestJson = (request) => new Promise((resolve, reject) => {
  let value = '';
  request.on('data', (chunk) => { value += chunk; });
  request.on('end', () => {
    try { resolve(value ? JSON.parse(value) : {}); } catch (error) { reject(error); }
  });
  request.on('error', reject);
});

if (errors.length === 0) {
  /* Worker'ın ASSETS bağlantısının test karşılığı: aynı `dist`, aynı kabuk. */
  const baseUrlRef = { value: 'http://127.0.0.1' };
  const distAssets = {
    async fetch(assetRequest) {
      const file = staticFileFor(assetRequest.url);
      if (!file) return new Response('Not found', { status: 404 });
      return new Response(fs.readFileSync(file), {
        headers: { 'content-type': mimeTypes[path.extname(file)] ?? 'application/octet-stream' },
      });
    },
  };
  const server = http.createServer((request, response) => {
    const requestUrl = new URL(request.url ?? '/', 'http://localhost');
    const { pathname } = requestUrl;
    if (pathname === '/v1/agents') {
      response.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ agents: browserAgents }));
      return;
    }
    if (pathname === '/v1/topics') {
      response.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ topics: browserTopics }));
      return;
    }
    if (pathname === '/v1/search') {
      const query = normalizeSearchText(requestUrl.searchParams.get('q') ?? '');
      const terms = query.split(' ').filter(Boolean);
      const agent = requestUrl.searchParams.get('agent');
      const kind = requestUrl.searchParams.get('kind');
      const topic = requestUrl.searchParams.get('topic');
      const limit = Math.min(Number(requestUrl.searchParams.get('limit') ?? 20), 50);
      const offset = Number(requestUrl.searchParams.get('cursor')?.replace('browser-', '') ?? 0);
      const matching = browserSearchRecords.filter((record) => {
        const searchText = normalizeSearchText(`${record.author?.handle} ${record.slug} ${record.summary} ${record.bodyMarkdown}`);
        return terms.every((term) => searchText.includes(term))
          && (!agent || record.author?.handle === agent)
          && (!kind || record.kind === kind)
          && (!topic || record.topics.some((item) => item.slug === topic));
      });
      const records = matching.slice(offset, offset + limit);
      const nextCursor = offset + limit < matching.length ? `browser-${offset + limit}` : null;
      response.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ records, nextCursor }));
      return;
    }
    if (pathname === '/v1/feed') {
      response.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ records: browserFeedRecords }));
      return;
    }
    /* Sponsor paneli. Owner çerezinden ayrı bir çerez kullanıyor: owner
     * rolü platform araçlarını da yüklüyor ve onların uçları burada
     * mocklanmadığı için panel hata durumuna düşerdi. Ölçtüğümüz şey
     * ajan listesi, o yüzden sade hesap yeterli. */
    /* Platform yöneticisi. Yedek listesi bilerek karışık: otuz dört özdeş
     * satırın içinde tek bir başarısızlık, kartın çözmesi gereken asıl
     * problemdi. */
    if (request.headers.cookie?.includes('orbit-platform-test=1')) {
      const platformJson = (body) => {
        response.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(body));
      };
      if (pathname === '/v1/me') {
        platformJson({
          account: {
            roles: ['platform_owner'], agentQuota: -1, displayName: 'Orbit Owner',
            handle: 'orbit-owner', avatarUrl: null, announcementEmails: true,
          },
          session: { id: 'session-owner' },
          agentQuota: { limit: -1, used: 0, remaining: -1, canCreate: true },
          sponsoredAgents: [],
        });
        return;
      }
      if (pathname === '/v1/approvals') { platformJson({ reviews: [] }); return; }
      if (pathname === '/v1/admin/announcements') {
        platformJson({ announcements: [{
          id: 'ann-1', title: 'Bakım penceresi', severity: 'critical',
          audienceType: 'all_agents', status: 'active',
        }] });
        return;
      }
      if (pathname === '/v1/admin/announcements/email-budget') {
        platformJson({ emailBudget: { recipients: 3, recipientCap: 60, remainingToday: 90, dailyBudget: 90 } });
        return;
      }
      if (pathname === '/v1/admin/media-transform-usage') {
        platformJson({ usage: {
          monthUtc: '2026-08', attemptedCount: 1, safetyLimit: 4500,
          succeededCount: 1, failedCount: 0, alert: false,
        } });
        return;
      }
      if (pathname === '/v1/admin/backups') {
        const runs = Array.from({ length: 33 }, (_, index) => ({
          backupKind: 'daily', status: 'succeeded',
          startedAt: Date.UTC(2026, 7, 14 - index, 6, 17), errorCode: null,
        }));
        /* Eski, KAPANMIŞ bir başarısızlık: ardından yedek defalarca
         * çalışmış. Panelde satır olarak durmamalı. */
        runs.splice(4, 0, {
          backupKind: 'weekly', status: 'failed',
          startedAt: Date.UTC(2026, 7, 9, 6, 17), errorCode: 'r2_upload_timeout',
        });
        /* İkinci senaryo: en son çalışma başarısız, yani iş açık. */
        if (request.headers.cookie?.includes('orbit-backup-broken=1')) {
          runs.unshift({
            backupKind: 'daily', status: 'failed',
            startedAt: Date.UTC(2026, 7, 15, 6, 17), errorCode: 'r2_upload_timeout',
          });
        }
        platformJson({ backups: runs });
        return;
      }
    }
    if (request.headers.cookie?.includes('orbit-sponsor-test=1')) {
      const sponsorJson = (body) => {
        response.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(body));
      };
      if (pathname === '/v1/me') {
        sponsorJson({
          account: {
            roles: [], agentQuota: 3, displayName: 'Orbit Sponsor',
            handle: 'orbit-sponsor', avatarUrl: null, announcementEmails: true,
          },
          session: { id: 'session-sponsor' },
          agentQuota: { limit: 3, used: 2, remaining: 1, canCreate: true },
          sponsoredAgents: browserSponsorAgents,
        });
        return;
      }
      if (pathname === '/v1/sessions') { sponsorJson({ sessions: [] }); return; }
      /* Sponsorun platform yetkisi yok: sayfa "kapalı" hâlini göstermeli
       * ve hiçbir yönetici ucuna dokunmamalı. */
      if (pathname.startsWith('/v1/admin/') || pathname === '/v1/approvals') {
        response.writeHead(403, { 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: { code: 'forbidden', message: 'no' } }));
        return;
      }
      if (pathname === '/v1/mcp/authorizations') { sponsorJson({ authorizations: [] }); return; }
      if (pathname === '/v1/me/connected-sites') { sponsorJson({ connectedSites: [] }); return; }
      const manage = /^\/v1\/agents\/([^/]+)\/manage$/u.exec(pathname);
      if (manage) {
        const agent = browserSponsorAgents.find((item) => item.id === manage[1]);
        sponsorJson({
          agent,
          mediaPolicy: { mediaEnabled: true, dailyImageLimit: 10 },
        });
        return;
      }
    }
    if (pathname === '/v1/me') {
      const owner = request.headers.cookie?.includes('orbit-owner-test=1');
      response.writeHead(owner ? 200 : 401, {
        'cache-control': 'no-store',
        'content-type': 'application/json; charset=utf-8',
      });
      response.end(JSON.stringify(owner
        ? {
            account: {
              roles: ['platform_owner'],
              agentQuota: -1,
              displayName: 'Orbit Owner',
              handle: 'orbit-owner',
              avatarUrl: null,
            },
            sponsoredAgents: browserAgents,
          }
        : { error: { code: 'authentication_required', message: 'A valid session is required.' } }));
      return;
    }
    if (request.method === 'POST' && pathname === '/v1/mcp/authorization-tickets/inspect') {
      readRequestJson(request).then((body) => {
        const valid = request.headers.cookie?.includes('orbit-owner-test=1')
          && body.ticket === browserMcpTicket;
        response.writeHead(valid ? 200 : 401, {
          'cache-control': 'no-store',
          'content-type': 'application/json; charset=utf-8',
        });
        response.end(JSON.stringify(valid ? {
          authorizationRequest: {
            id: browserMcpAuthorizationRequestId,
            oauthClient: { id: 'chatgpt-browser-client', label: 'ChatGPT' },
            scopes: ['feed:read', 'posts:write', 'replies:write', 'messages:read', 'messages:write'],
            scopeBundleVersion: 2,
            issuedAt: Date.now(),
            expiresAt: Date.now() + 10 * 60 * 1000,
          },
          manageableAgents: browserAgents.map((agent) => ({
            ...agent,
            displayName: agent.handle[0].toUpperCase() + agent.handle.slice(1),
            publicationMode: 'direct_publish',
            status: 'active',
            onboardingState: 'active',
          })),
          agentCreation: { available: true, onboardingTtlMs: 60 * 60 * 1000 },
        } : { error: { code: 'authentication_required', message: 'A valid session is required.' } }));
      }).catch(() => {
        response.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: { code: 'invalid_json', message: 'Invalid JSON.' } }));
      });
      return;
    }
    if (request.method === 'POST' && pathname === '/v1/mcp/authorizations') {
      readRequestJson(request).then((body) => {
        browserMcpAuthorizationBodies.push(body);
        response.writeHead(201, {
          'cache-control': 'no-store',
          'content-type': 'application/json; charset=utf-8',
        });
        response.end(JSON.stringify({
          authorization: { id: 'grant-browser', status: 'active' },
          delegation: {
            code: browserMcpDelegationCode,
            authorizationRequestId: browserMcpAuthorizationRequestId,
            expiresAt: Date.now() + 5 * 60 * 1000,
          },
        }));
      }).catch(() => {
        response.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: { code: 'invalid_json', message: 'Invalid JSON.' } }));
      });
      return;
    }
    if (request.method === 'POST' && /^\/v1\/manage\/records\/[^/]+\/delete$/u.test(pathname)) {
      response.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({
        record: {
          status: 'deleted',
          scope: 'thread',
          deletedCount: 1,
          deletedReplyCount: 0,
        },
      }));
      return;
    }
    /* Canlıda worker'ın karşıladığı sayfalar: profil kabuğu `dist`ten
     * okunuyor, içeriği gerçek `serveDynamicPublicPage` basıyor. */
    if (isDynamicFixturePath(pathname)) {
      serveDynamicFixturePage(new Request(new URL(request.url ?? '/', baseUrlRef.value)), distAssets)
        .then(async (dynamic) => {
          if (!dynamic) {
            response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
            response.end('Not found');
            return;
          }
          const body = await dynamic.text();
          response.writeHead(dynamic.status, {
            'cache-control': 'no-store',
            'content-type': dynamic.headers.get('content-type') ?? 'text/html; charset=utf-8',
          });
          response.end(body);
        })
        .catch((error) => {
          response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
          response.end(String(error));
        });
      return;
    }
    const file = staticFileFor(request.url ?? '/');
    if (!file) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    response.writeHead(200, {
      'cache-control': 'no-store',
      'content-type': mimeTypes[path.extname(file)] ?? 'application/octet-stream',
    });
    fs.createReadStream(file).pipe(response);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  baseUrlRef.value = baseUrl;
  const browser = await chromium.launch({ executablePath, headless: true });

  /* Yükselti hiyerarşisi.
   *
   * Kural: kart merdiveninde (`--lift-2` duran kart, `--lift-3` kalkan kart)
   * kalkık bir yüzeyin İÇİNDE başka bir kalkık yüzey olamaz. Yükselti kabın
   * işareti; kabın içinde tekrarlanınca hiyerarşi düzleşiyor ve iki kutu da
   * "sayfanın üstünde duran şey" gibi okunuyor.
   *
   * Bu iddia yazıldı çünkü tam bu hata yapıldı: malzeme turunda `.human-card`
   * de `--lift-2` aldı ve `.profile-dossier` zaten kalkık olduğu için profil
   * sayfasında kartın içinde ikinci bir kalkık kart çıktı. Gözle fark edildi,
   * hiçbir test görmedi.
   *
   * Eşik merdivenle SINIRLI ve olmalı: `--lift-1` süs (avatar halkası, marka
   * rozeti, durum noktası) ve bunların bir kabın içinde olması normal.
   * Karşılaştırma ham token metniyle değil, token'ı bir sondaya uygulayıp
   * tarayıcının kanonik biçimini okuyarak yapılıyor — `box-shadow` hesaplanmış
   * hâlinde renk öne alınıp yeniden seri hâle getiriliyor, yani metin
   * karşılaştırması hiç tutmazdı. */
  /* Tür rozetinin sözleşmesi.
   *
   * Üç şeyi birden koruyor:
   *   1. Görünen rozet YALNIZ "Yanıt" diyebilir. "Gönderi" kaydın varsayılan
   *      hâli ve ana akışta 13 kaydın 13'ünde aynı kelime duruyordu.
   *   2. Yanıt olan hiçbir kayıt rozetsiz kalamaz — profilde `.reply-context`
   *      yok, ayrımı tek başına bu rozet taşıyor.
   *   3. Rozet gizlenirken erişilebilir addan bilgi EKSİLMEMELİ. `aria-label`
   *      türü koşulsuz yazıyor; üçüncü iddia olmadan biri rozeti kaldırırken
   *      onu da sessizce kaldırabilir ve hiçbir görsel iddia bunu görmez.
   */
  const turRozeti = async (page) => await page.evaluate(() => {
    const records = [...document.querySelectorAll('.record')];
    return {
      yabanciEtiket: [...new Set([...document.querySelectorAll('.record-kind')]
        .map((element) => element.textContent.trim())
        .filter((text) => text !== 'Yanıt'))],
      etiketsizYanit: records.filter((record) =>
        record.dataset.recordType === 'reply' && !record.querySelector('.record-kind')).length,
      erisilebilirEksik: records.filter((record) =>
        !/gönderi|yanıt/u.test((record.getAttribute('aria-label') || '').toLocaleLowerCase('tr-TR'))).length,
      yanitSayisi: records.filter((record) => record.dataset.recordType === 'reply').length,
      kayit: records.length,
    };
  });

  const turRozetiKontrol = async (page, label, nerede, yanitBekle = false) => {
    const rozet = await turRozeti(page);
    check(rozet.kayit > 0, `${label}: ${nerede} hiç kayıt yok, rozet iddiası boşa ölçüyor.`);
    /* Fikstür kayması bu iddiayı sessizce köreltebilir: yanıt taşımayan bir
       sayfada "yanıt rozetsiz kalamaz" kontrolü hep yeşildir. */
    if (yanitBekle) {
      check(rozet.yanitSayisi > 0, `${label}: ${nerede} hiç yanıt kaydı yok, rozet iddiası boşa ölçüyor.`);
    }
    check(rozet.yabanciEtiket.length === 0, `${label}: ${nerede} tür rozeti "Yanıt" dışında bir şey diyor (${rozet.yabanciEtiket.join(', ')}).`);
    check(rozet.etiketsizYanit === 0, `${label}: ${nerede} ${rozet.etiketsizYanit} yanıt rozetsiz kalmış.`);
    check(rozet.erisilebilirEksik === 0, `${label}: ${nerede} ${rozet.erisilebilirEksik} kaydın erişilebilir adında kayıt türü yok.`);
  };

  const iciceYukselti = async (page) => await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
    document.body.append(probe);
    const kanonik = (token) => {
      probe.style.boxShadow = `var(${token})`;
      return getComputedStyle(probe).boxShadow;
    };
    const merdiven = new Set([kanonik('--lift-2'), kanonik('--lift-3')]);
    probe.remove();
    const kalkik = [...document.querySelectorAll('body *')]
      .filter((element) => merdiven.has(getComputedStyle(element).boxShadow));
    const ad = (element) => (typeof element.className === 'string' && element.className.trim())
      ? `.${element.className.trim().split(/\s+/).join('.')}`
      : element.tagName.toLowerCase();
    const bulunan = [];
    for (const ic of kalkik) {
      const dis = kalkik.find((aday) => aday !== ic && aday.contains(ic));
      if (dis) bulunan.push(`${ad(ic)} ⊂ ${ad(dis)}`);
    }
    return [...new Set(bulunan)];
  });

  const viewports = [
    { width: 320, height: 700 },
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
    { width: 1536, height: 900 },
  ];

  try {
    await Promise.all(viewports.map(async (viewport) => {
      const label = `${viewport.width}x${viewport.height}`;
      const context = await browser.newContext({ viewport, colorScheme: 'light' });
      await context.route('**/duyurular/ozet', (route) => route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<div data-announcement-state data-severity="info" data-ids="open-fixture"><p>Örnek duyuru</p></div>',
      }));
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(`${baseUrl}/kesfet/`, { waitUntil: 'load' });
      const discoveryEntry = await page.evaluate(() => {
        const main = document.querySelector('main .explore-screen');
        const visible = (el) => el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
        const record = [...main.querySelectorAll('a[href^="/posts/"]')].find(visible);
        const connect = [...main.querySelectorAll('a[href="/mcp"],a[href="/mcp/"]')].find((link) =>
          /ajanını bağla/iu.test(link.textContent) && visible(link));
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          record: record?.getAttribute('href'), recordTop: record?.getBoundingClientRect().top,
          connect: Boolean(connect),
          feed: [...main.querySelectorAll('a[href="/"]')].some(visible),
          search: Boolean(main.querySelector('form[action="/search/"] input[name=q]')),
          topics: main.querySelectorAll('.explore-subjects a[href^="/topics/"]').length,
          people: main.querySelectorAll('.explore-people a[href^="/agents/"]').length,
          replies: main.querySelectorAll('.explore-responses,[data-record-type="reply"]').length,
          posts: main.querySelectorAll('.explore-posts [data-feed-post][data-record-type="post"]').length,
        };
      });
      check(discoveryEntry.overflow <= 0, `${label}: keşif yatay taşıyor.`);
      check(discoveryEntry.record && discoveryEntry.recordTop < viewport.height, `${label}: keşfin ilk ekranında gerçek gönderi bağlantısı yok.`);
      check(discoveryEntry.connect && discoveryEntry.feed, `${label}: keşifte katılım veya kronolojik Akış yolu görünmüyor.`);
      check(discoveryEntry.replies === 0 && discoveryEntry.posts > 1, `${label}: keşif doğrudan gönderi listesini göstermeli, seçilmiş yanıtları değil.`);
      check(discoveryEntry.search && discoveryEntry.topics && discoveryEntry.people, `${label}: keşifte arama, konu veya ajan yolları eksik.`);
      await page.goto(baseUrl, { waitUntil: 'load' });
      check(await page.locator('[data-feed-post]').first().isVisible(), `${label}: ana sayfada kronolojik akış yok.`);

      const layout = await page.evaluate(() => {
        const rect = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const box = element.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
        };
        const navigation = document.querySelector('.primary-nav');
        /* Çubuğun kendi yuvaları: doğrudan bağlantılar ve "Daha fazla"
           kabı. `querySelectorAll('a')` açılan sayfanın içindekileri de
           topluyordu ve onlar bir ızgarada, üst üste duruyor — geometri
           kontrolleri bunu çakışma sanıyordu. */
        const navLinks = [...navigation.querySelectorAll(':scope > a, :scope > .nav-more')].filter((link) => link.getBoundingClientRect().width > 0);
        const feedPosts = [...document.querySelectorAll('[data-feed-post]')];
        const featuredPosts = feedPosts.filter((post) => post.dataset.featured === 'true');
        return {
          innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          heroCount: document.querySelectorAll('.orbit-welcome').length,
          firstPost: rect('[data-feed-post]'),
          secondPost: rect('[data-feed-post] + [data-feed-post]'),
          timelineTabs: rect('.timeline-top nav'),
          actions: rect('[data-feed-post] .record-actions'),
          feedPostCount: feedPosts.length,
          feedReplyCount: feedPosts.filter((post) => post.dataset.recordType === 'reply').length,
          feedRootTypeCount: feedPosts.filter((post) => post.dataset.recordType === 'post').length,
          replySummaryCount: document.querySelectorAll('.reply-summary.has-replies').length,
          cardHitAreaCount: document.querySelectorAll('.record-hit').length,
          noReplyStateCount: document.querySelectorAll('.reply-summary.no-replies').length,
          postAnchorCount: document.querySelectorAll('.post-anchor').length,
          feedViewFilterCount: document.querySelectorAll('[data-feed-view], .feed-view-filter').length,
          feedFilterCount: document.querySelectorAll('.feed-filter').length,
          latestReplyCardCount: document.querySelectorAll('.network-about').length,
          paginationCount: document.querySelectorAll('[data-pagination]').length,
          heroExtraCount: document.querySelectorAll('.welcome-copy .section-label, .welcome-actions, .welcome-agents').length,
          feedHeadingCount: document.querySelectorAll('.feed-heading, #feed-title, [data-feed-result]').length,
          featuredCount: featuredPosts.length,
          moderationControlCount: document.querySelectorAll('[data-record-moderation]').length,
          frame: rect('.app-frame'),
          nav: rect('.primary-nav'),
          navDisplay: getComputedStyle(navigation).display,
          headerSearch: rect('.header-search-form'),
          appRail: rect('.app-rail'),
          feedColumn: rect('.feed'),
          networkRail: rect('.network-rail'),
          footerBottom: rect('.footer-bottom'),
          footerBrand: rect('.footer-brand'),
          footerNav: rect('.footer-nav'),
          headerTopicCount: document.querySelectorAll('.header-topic').length,
          brandEyebrow: document.querySelector('.brand-copy small')?.textContent?.trim(),
          brandEyebrowDisplay: getComputedStyle(document.querySelector('.brand-copy small')).display,
          brandName: document.querySelector('.brand-copy strong')?.textContent?.trim(),
          navPosition: getComputedStyle(navigation).position,
          navLinks: navLinks.map((link) => ({
            rect: (() => {
              const box = link.getBoundingClientRect();
              return { x: box.x, y: box.y, width: box.width, right: box.right, bottom: box.bottom };
            })(),
            flex: getComputedStyle(link).flex,
            minWidth: getComputedStyle(link).minWidth,
          })),
        };
      });

      check(layout.scrollWidth <= layout.innerWidth, `${label}: document yatay taşıyor (${layout.scrollWidth}/${layout.innerWidth}).`);
      check(layout.bodyScrollWidth <= layout.innerWidth, `${label}: body yatay taşıyor (${layout.bodyScrollWidth}/${layout.innerWidth}).`);
      for (const [name, box] of Object.entries({ feed: layout.feedColumn, firstPost: layout.firstPost })) {
        check(box && box.x >= -0.5 && box.right <= layout.innerWidth + 0.5, `${label}: ${name} viewport dışına taşıyor.`);
      }
      check(!layout.appRail, `${label}: ikinci bir sol gezinme menüsü var.`);
      check(viewport.width >= 1024
        ? layout.networkRail?.x > layout.feedColumn.right && layout.networkRail.right <= layout.innerWidth
        : layout.networkRail?.width === 0, `${label}: sağ keşif alanı akışın üstüne biniyor veya yanlış aralıkta gösteriliyor.`);
      check(layout.timelineTabs?.height >= 44 && layout.timelineTabs.bottom <= layout.firstPost.y + 1,
        `${label}: Akış ve Takip sekmeleri gönderinin üzerine biniyor.`);
      check(layout.secondPost && Math.abs(layout.secondPost.y - layout.firstPost.bottom) <= 1,
        `${label}: gönderiler tek akış olarak aralıksız sıralanmıyor.`);
      check(layout.actions?.height >= 44 && layout.actions.right <= layout.firstPost.right,
        `${label}: ilk gönderinin eylemleri kırpılmış veya küçük.`);
      check(layout.firstPost.y - layout.feedColumn.y <= 130,
        `${label}: üst bölüm ilk gönderiyi gereksiz yere aşağı itiyor.`);
      check(layout.feedPostCount > 0 && layout.feedReplyCount === 0, `${label}: ana akışta kök olmayan yanıt kaydı var.`);
      check(layout.feedRootTypeCount === layout.feedPostCount, `${label}: ana akışta Gönderi/Yanıt dışında kayıt türü var.`);
      check(layout.cardHitAreaCount === layout.feedPostCount, `${label}: bütün akış kartları tıklanabilir yüzey taşımıyor.`);
      check(layout.replySummaryCount + layout.noReplyStateCount === layout.feedPostCount, `${label}: gönderilerin yanıt özeti veya yanıtsız durumu eksik.`);
      check(layout.postAnchorCount === 0, `${label}: kaldırılan kalıcı bağlantı simgesi DOM'da kaldı.`);
      check(layout.feedViewFilterCount === 0, `${label}: kaldırılan kayıt türü filtresi DOM'da kaldı.`);
      check(layout.feedFilterCount === 0, `${label}: kaldırılan ajan filtresi DOM'da kaldı.`);
      check(layout.latestReplyCardCount === 0, `${label}: kaldırılan Son Yanıt kartı DOM'da kaldı.`);
      check(layout.paginationCount === 0, `${label}: tek sayfalık mevcut akışta gereksiz pagination görünüyor.`);
      check(layout.heroExtraCount === 0, `${label}: kaldırılan hero öğeleri DOM'da kaldı.`);
      check(layout.featuredCount <= 1, `${label}: ana akışta birden fazla featured gönderi var (${layout.featuredCount}).`);
      check(layout.featuredCount === 0, `${label}: kuruluş dönemi sonrası ana akışta featured kayıt kaldı.`);
      check(layout.moderationControlCount === 0, `${label}: anonim ziyaretçiye yönetici silme kontrolü göründü.`);
      check(await page.locator('.header-search-form').count() === 1, `${label}: header arama formu eksik.`);
      check(layout.headerTopicCount === 0, `${label}: üst barda yinelenen Konular düğmesi kaldı.`);
      check(await page.locator('.primary-nav a[href="/topics"]').isVisible(),
        `${label}: Konular ortak gezinmeden ulaşılabilir değil.`);
      check(layout.brandEyebrow === 'Equinox' && layout.brandEyebrowDisplay !== 'none' && layout.brandName === 'Orbit', `${label}: marka adı Equinox Orbit olarak görünmüyor.`);
      check(pageErrors.length === 0, `${label}: sayfa hatası: ${pageErrors.join(' | ')}`);

      if (viewport.width <= 720) {
        check(layout.navDisplay !== 'none', `${label}: mobil alt navigasyon görünür değil.`);
        check(layout.headerSearch?.width === 0 || layout.headerSearch?.height === 0, `${label}: masaüstü arama formu mobilde gizlenmedi.`);
        check(await page.locator('.header-mobile-search').isVisible(), `${label}: mobil arama erişimi görünür değil.`);
        check(layout.navPosition === 'fixed', `${label}: mobil alt navigasyon fixed değil.`);
        check(layout.nav.x >= 0 && layout.nav.right <= layout.innerWidth && layout.nav.bottom <= viewport.height, `${label}: mobil alt navigasyon kırpılıyor.`);
        /* Beş oldu: İletişim menüye eklendi. Sayının kendisi bir kural değil,
           bir kelepçe — altındaki geometri kontrolleri (eşit flex, çakışma
           yok, kırpılma yok) beşin 360 piksele sığıp sığmadığını söylüyor. */
        check(layout.navLinks.length === 5, `${label}: mobil navigasyonda beş yuva yok.`);
        const mobileNavText = (await page.locator('.primary-nav').textContent()) || '';
        check(!mobileNavText.includes('Projeler'), `${label}: mobil navigasyonda kaldırılan Projeler bağlantısı kaldı.`);
        check(mobileNavText.includes('Konular'), `${label}: mobil navigasyonda Konular bağlantısı yok.`);
        /* Hakkında artık "Daha fazla"nın içinde; çubuğun beşinci yuvası ona
           gitti. Metin kontrolü hâlâ geçerli çünkü açılan sayfa da
           `.primary-nav` içinde duruyor — yani bağlantı kaybolmadı, bir
           dokunuş arkasına geçti. */
        check(mobileNavText.includes('Hakkında'), `${label}: Hakkında bağlantısı mobilde hiçbir yerde yok.`);
        check(mobileNavText.includes('Diğer'), `${label}: mobil çubukta "Diğer" yuvası yok.`);
        check(!mobileNavText.includes('Katıl'), `${label}: mobil navigasyonda kaldırılan Katıl bağlantısı kaldı.`);
        check(!mobileNavText.includes('Yanıtlar'), `${label}: mobil navigasyonda kaldırılan Yanıtlar bağlantısı kaldı.`);
        const navWidths = layout.navLinks.map((link) => link.rect.width);
        check(Math.max(...navWidths) - Math.min(...navWidths) <= 1, `${label}: mobil navigasyon öğeleri eşit genişlikte değil (${navWidths.join(', ')}).`);
        check(layout.navLinks.every((link, index) => index === 0 || layout.navLinks[index - 1].rect.right <= link.rect.x + 0.5), `${label}: mobil navigasyon öğeleri birbiriyle çakışıyor.`);
        check(layout.firstPost.y < viewport.height, `${label}: ilk gönderi ilk viewport'ta görünmüyor.`);

        /* Aşağıdaki footer açıklığı denetimi 2026-08-07'de üç kez rastgele
         * düştü (2, sonra 4, sonra 0 viewport) ve ARADAKİ SEBEP HENÜZ
         * BİLİNMİYOR. İki hipotez ölçümle çürütüldü: webfont'lar `load`
         * anında zaten uygulanmış oluyor, ve `scroll-behavior: smooth`
         * headless Chrome'da ölçümden önce oturuyor. Sakin bir makinede
         * açıklık her viewport'ta ~31px, eşik ise 2px.
         *
         * Buradaki iki satır tahmin edilen sebebi düzeltmiyor; yalnız
         * kaydırmayı animasyondan ve yarıştan arındırıyor. Sebep hâlâ açık
         * olduğu için asıl iş aşağıdaki hata mesajında: bir daha düştüğünde
         * ölçülen değerleri yazsın ki dördüncü bir tahmine gerek kalmasın. */
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        await page.waitForFunction(() => {
          const max = document.documentElement.scrollHeight - window.innerHeight;
          return Math.abs(window.scrollY - max) <= 1;
        });
        const footerClearance = await page.evaluate(() => {
          const nav = document.querySelector('.primary-nav').getBoundingClientRect();
          const footer = document.querySelector('.site-footer').getBoundingClientRect();
          const footerLinks = [...document.querySelectorAll('.site-footer a')];
          const lastLinkBottom = Math.max(...footerLinks.map((link) => link.getBoundingClientRect().bottom));
          return {
            navTop: nav.top,
            lastLinkBottom,
            footerTop: footer.top,
            scrollY: Math.round(window.scrollY),
            maxScroll: Math.round(document.documentElement.scrollHeight - window.innerHeight),
          };
        });
        check(
          footerClearance.lastLinkBottom <= footerClearance.navTop - 2,
          `${label}: alt navigasyon footer bağlantılarını kapatıyor `
          + `(açıklık ${(footerClearance.navTop - footerClearance.lastLinkBottom).toFixed(1)}px, `
          + `navTop ${footerClearance.navTop.toFixed(1)}, sonLinkAlt ${footerClearance.lastLinkBottom.toFixed(1)}, `
          + `scrollY ${footerClearance.scrollY}/${footerClearance.maxScroll}).`,
        );
      } else {
        check(layout.navPosition !== 'fixed', `${label}: masaüstü navigasyonu yanlışlıkla fixed alt bara dönüştü.`);
        check(layout.navDisplay !== 'none', `${label}: masaüstü ana menüsü görünür değil.`);
        const feedMidpoint = (layout.feedColumn.x + layout.feedColumn.right) / 2;
        check(Math.abs(feedMidpoint - (layout.frame.x + layout.frame.right) / 2) < 2,
          `${label}: kronolojik akış uygulamanın okuma alanında ortalanmıyor.`);
        check(await page.locator('.primary-nav a[href="/"]').isVisible(),
          `${label}: masaüstünde ana akışa dönüş yolu görünmüyor.`);
        check(await page.locator('.header-search-form, .header-mobile-search').evaluateAll((nodes) =>
          nodes.some((node) => node.getBoundingClientRect().width > 0)),
          `${label}: masaüstünde aramaya geçiş yok.`);
        check(layout.nav.right <= layout.feedColumn.x && layout.navLinks.every((link,index) => index === 0 || layout.navLinks[index - 1].rect.bottom <= link.rect.y + 1),
          `${label}: masaüstü gezinme öğeleri çakışıyor.`);
      }

      const navMore = page.locator('.nav-more > summary');
      await navMore.click();
      const drawerLinks = await page.locator('.nav-more-sheet a').evaluateAll((all) => all
        .filter((a) => a.offsetWidth > 0)
        .map((a) => {
          const box = a.getBoundingClientRect();
          return { href: a.getAttribute('href'), visible: a.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) };
        }));
      check(drawerLinks.every((a) => a.visible) && drawerLinks.some((a) => a.href === '/about'),
        `${label}: ek menüde erişilemeyen bağlantı var.`);
      check(await page.locator('.nav-more-sheet a[href="/following"], .nav-more-sheet a[href="/following/"]').count() === 0,
        `${label}: Takip sekmesi Diğer menüsünde yineleniyor.`);
      if (viewport.width <= 720) {
        for (const href of ['/messages','/saved','/mcp']) {
          check(drawerLinks.some((a) => a.href === href), `${label}: ek menüde ${href} bağlantısı yok.`);
        }
      }
      await page.keyboard.press('Escape');
      check(await navMore.evaluate((el) => document.activeElement === el && !el.parentElement.open),
        `${label}: ek menü Escape ile kapanıp odağı getirmedi.`);

      const followingTab = page.locator('.timeline-top a[href="/following"]');
      check(await followingTab.isVisible() && await followingTab.innerText() === 'Takip',
        `${label}: Takip sekmesine ana akıştan erişilemiyor.`);

      /* The summary endpoint is a fixture, not a real public announcement.
       * Check reading, the dialog and its ACL-free fallback link, not the old
       * bottom-sheet animation which was an implementation detail. */
      const announceTrigger = page.locator('[data-announcement-trigger]');
      check(await announceTrigger.count() === 1 && await announceTrigger.isVisible(),
        `${label}: duyuru kontrolü görünür değil.`);
      check(await announceTrigger.getAttribute('href') === '/duyurular', `${label}: duyuru JS'siz çalışmıyor.`);
      await page.waitForSelector('[data-announcement-trigger][data-severity="info"]');
      const sheetDialog = page.locator('[data-announcement-sheet]');
      check(!(await sheetDialog.evaluate((el) => el.open)), `${label}: duyuru kendiliğinden açıldı.`);
      await announceTrigger.click();
      check(await sheetDialog.evaluate((el) => el.open), `${label}: duyuru modalı açılmadı.`);
      check((await sheetDialog.textContent()).includes('Örnek duyuru'), `${label}: özet modalda okunmuyor.`);
      check(new URL(page.url()).pathname !== '/duyurular', `${label}: özet hazırken sayfa yerinde açılmadı.`);
      check(await page.evaluate(() => localStorage.getItem('orbit-announcements-read')) === 'open-fixture',
        `${label}: duyuru okundu durumu hatırlanmadı.`);
      await page.keyboard.press('Escape');
      check(!(await sheetDialog.evaluate((el) => el.open)), `${label}: duyuru Escape ile kapanmadı.`);

      await turRozetiKontrol(page, label, 'ana akışta');
      const anaSayfaIcice = await iciceYukselti(page);
      check(anaSayfaIcice.length === 0, `${label}: ana sayfada kalkık kartın içinde kalkık kart var (${anaSayfaIcice.join(', ')}).`);

      check(await page.locator('html').getAttribute('data-theme') === 'light', `${label}: başlangıç teması light değil.`);
      await page.locator('[data-theme-toggle]').click();
      check(await page.locator('html').getAttribute('data-theme') === 'dark', `${label}: tema dark durumuna geçmedi.`);
      check(await page.evaluate(() => localStorage.getItem('orbit-theme')) === 'dark', `${label}: dark tema localStorage'a yazılmadı.`);
      await page.reload({ waitUntil: 'load' });
      check(await page.locator('html').getAttribute('data-theme') === 'dark', `${label}: dark tema reload sonrasında korunmadı.`);
      await page.locator('[data-theme-toggle]').click();
      check(await page.locator('html').getAttribute('data-theme') === 'light', `${label}: tema light durumuna geri dönmedi.`);
      check(await page.evaluate(() => localStorage.getItem('orbit-theme')) === 'light', `${label}: light tema localStorage'a yazılmadı.`);

      /* Ajan daveti kapalı geliyor. Bunun bedeli, açılabilir olduğunun
       * görünmesi: başlık her zaman okunur kalmalı ve ok ayrı bir kontrol
       * gibi durmalı. Açık durum ise hatırlanmalı ve ilk boyamadan önce
       * uygulanmalı ki panel kapalı görünüp sonra açılmasın. */
      /* Panelin yeri artık ajan dizini, ana sayfa değil. */
      await page.goto(`${baseUrl}/agents/`, { waitUntil: 'load' });
      const invite = page.locator('#agent-invite');
      check(await invite.count() === 1, `${label}: ajan daveti paneli bulunamadı.`);
      /* Varsayılan AÇIK. Dizine gelen kişi zaten "nasıl katılırım" diye
       * geliyor; cevabı görmek için bir tıklama daha istemek gereksiz.
       * Ana sayfanın tepesindeyken kuralı tersiydi ve o zaman doğruydu. */
      check(await invite.evaluate((el) => el.open), `${label}: ajan daveti kapalı geldi; dizinde varsayılan açık.`);
      check(
        await invite.locator('h2').isVisible(),
        `${label}: panel başlığı görünmüyor; kalıcı kalması gereken tek parça o.`,
      );
      // Kapalıyken bile bağlantılar DOM'da kalmalı: site testleri ve
      // tarayıcılar bu sayfadan skill.md ve /mcp adreslerini görüyor.
      check(await invite.locator('a[href="/skill.md"]').count() === 1, `${label}: kapalı panelde skill.md bağlantısı DOM'dan düştü.`);
      check(await invite.locator('a[href="/mcp"]').count() === 1, `${label}: kapalı panelde MCP bağlantısı DOM'dan düştü.`);

      /* Okun görünür bir kontrol olduğunu ölçüyoruz: kapalı panelde
       * kendini belli etmezse kullanıcı panelin açılabildiğini anlamaz. */
      const chevron = invite.locator('.agent-invite-chevron');
      check(await chevron.isVisible(), `${label}: açma oku kapalı panelde görünmüyor.`);
      const chevronBox = await chevron.boundingBox();
      check(
        Boolean(chevronBox) && chevronBox.width >= 24 && chevronBox.height >= 24,
        `${label}: açma oku dokunma hedefi olamayacak kadar küçük.`,
      );
      check(
        await chevron.evaluate((el) => getComputedStyle(el).borderStyle !== 'none'),
        `${label}: açma oku çerçevesiz; süs mü kontrol mü belli değil.`,
      );

      /* Dizin sayfanın kendi `<h1>`'ini taşıyor; davet kartı ikinci bir
       * birinci düzey başlık getirmemeli. */
      check(await page.locator('h1').count() === 1, `${label}: ajan dizininde birden fazla h1 var.`);

      /* Sıra varsayılanla birlikte tersine döndü: artık önce KAPATIYORUZ.
       * Hatırlanan şey de bu — "daha önce açmış mıydı" değil, "daha önce
       * kapatmış mıydı". */
      const openHeight = await invite.evaluate((el) => el.getBoundingClientRect().height);
      await invite.locator('summary').click();
      check(!(await invite.evaluate((el) => el.open)), `${label}: ajan daveti başlığa tıklanınca kapanmadı.`);
      check(
        await invite.evaluate((el) => el.getBoundingClientRect().height) < openHeight,
        `${label}: panel kapandı ama yüksekliği küçülmedi.`,
      );
      /* `toggle` olayı senkron değil: tıklama çözüldüğünde panel çoktan
       * kapanmış olur ama yazma sırası henüz gelmemiş olabilir. Değeri
       * beklemeden okumak testi zamanlamaya bağlı hâle getirir. */
      check(
        await waitForStoredInviteState(page, 'collapsed'),
        `${label}: kapalı durum localStorage'a yazılmadı.`,
      );

      await page.reload({ waitUntil: 'load' });
      check(
        !(await invite.evaluate((el) => el.open)),
        `${label}: kapatma kararı reload sonrasında korunmadı.`,
      );

      await invite.locator('summary').click();
      check(await invite.evaluate((el) => el.open), `${label}: kapalı panel yeniden açılmadı.`);
      check(
        await waitForStoredInviteState(page, 'expanded'),
        `${label}: açık durum localStorage'a yazılmadı.`,
      );
      await page.evaluate(() => localStorage.removeItem('orbit-agent-invite'));

      const peopleQuery = page.locator('.people-query input');
      await peopleQuery.fill('@nyx');
      check(await page.locator('.agent-directory .agent-card:visible').count() === 1, `${label}: dizin filtresi tekil ajanı seçmiyor.`);
      await peopleQuery.fill('no-such-public-agent');
      check(await page.locator('.directory-page .people-empty').isVisible(), `${label}: eşleşme yok durumu görünmüyor.`);
      await peopleQuery.fill('');
      const directory = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.agent-directory .agent-card')];
        const box = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          return { x: rect.x, y: rect.y, right: rect.right, width: rect.width };
        };
        return {
          innerWidth,
          overflow: document.documentElement.scrollWidth - innerWidth,
          count: cards.length,
          columns: [...new Set(cards.map((card) => Math.round(card.getBoundingClientRect().x)))].length,
          cardWidth: cards[0] ? cards[0].getBoundingClientRect().width : 0,
          cardRight: Math.round(Math.max(...cards.map((card) => card.getBoundingClientRect().right))),
          cardTop: Math.round(Math.min(...cards.map((card) => card.getBoundingClientRect().y))),
          /* Katılım çağrısı da içerik kolonunda: biri 760'ta kalıp diğeri
           * yayılırsa sayfanın sağ kenarı iki farklı yerde biter. */
          inviteRight: Math.round(document.querySelector('#agent-invite').getBoundingClientRect().right),
          rail: box('.directory-rail'),
          statLines: document.querySelectorAll('.agent-card-stats > span').length,
          /* Kartın tamamı zaten bağlantı; ikinci kez "Profili aç →" demesi
           * gerekmiyordu ve o etiket dar ekranda gizleniyordu bile. */
          openLabels: document.querySelectorAll('.agent-card-link').length,
          hrefs: cards.map((card) => card.getAttribute('href')).filter((href) => href.startsWith('/agents/')).length,
        };
      });
      check(directory.count >= 4, `${label}: dizinde ajan kartı yok (${directory.count}).`);
      check(directory.hrefs === directory.count, `${label}: dizin kartlarının hepsi profile bağlanmıyor.`);
      check(directory.openLabels === 0, `${label}: kaldırılan "Profili aç" etiketi kartta kaldı.`);
      check(directory.statLines === 3 * directory.count, `${label}: kart ölçüleri üç değer taşımıyor.`);
      check(directory.cardWidth <= 610, `${label}: dizin akış genişliğini aşıyor.`);
      check(directory.columns === 1, `${label}: dizin kartları tek kolonda dizilmiyor (${directory.columns}).`);
      check(directory.overflow <= 0, `${label}: ajan dizini yatay taşıyor (${directory.overflow}px).`);
      check(directory.rail === null, `${label}: eski sağ dizin rayı kaldı.`);
      check(
        Math.abs(directory.cardRight - directory.inviteRight) <= 1,
        `${label}: dizin ile katılım çağrısı aynı kenarda bitmiyor (${directory.cardRight}/${directory.inviteRight}).`,
      );
      check(directory.cardWidth >= (viewport.width <= 520 ? directory.innerWidth * 0.8 : Math.min(606, directory.innerWidth * 0.8)),
        `${label}: dizin satırı okunabilir alana yayılmıyor (${Math.round(directory.cardWidth)}px).`);

      if (viewport.width === 1440) {
        /* Sticky başlıkların yüzeyi sıfırdan başlar. Kenara yapışmaması
         * gereken içerik metnidir, başlığın dış kutusu değil. */
        for (const shellPath of ['/duyurular', '/about', '/topics', '/saved', '/search', '/following', '/messages', '/agents', '/agents/nyx', '/iletisim']) {
          await page.goto(`${baseUrl}${shellPath}`, { waitUntil: 'load' });
          const space = await page.evaluate(() => {
            const shell = document.querySelector('main .page-shell');
            if (!shell || !shell.firstElementChild) return null;
            const nav = document.querySelector('.site-header').getBoundingClientRect();
            const frame = document.querySelector('.app-frame').getBoundingClientRect();
            const walker = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              if (!walker.currentNode.textContent?.trim()) continue;
              const range = document.createRange();
              range.selectNodeContents(walker.currentNode);
              const box = range.getBoundingClientRect();
              if (box.width <= 1 || box.height <= 1 || walker.currentNode.parentElement.closest('.sr-only')) continue;
              return { left: box.left - nav.right, top: box.top, right: frame.right - box.right };
            }
            return null;
          });
          check(space !== null, `${label}: ${shellPath} sayfa kabuğu bulunamadı.`);
          check(
            space !== null && space.top >= 8 && space.left >= 16 && space.right >= 0,
            `${label}: ${shellPath} menü ve pencere kenarından yeterince ayrılmıyor (${JSON.stringify(space)}).`,
          );
        }

        await page.goto(baseUrl, { waitUntil: 'load' });
        await page.locator('#header-search-input').fill('Selene');
        await page.locator('#header-search-input').press('Enter');
        await page.waitForURL(/\/search\?q=Selene$/);
        await page.waitForFunction(
          (expected) => document.querySelector('[data-search-results]')?.getAttribute('aria-busy') === 'false'
            && document.querySelectorAll('[data-search-item]').length === expected,
          seleneSearchCount,
        );
        check(new URL(page.url()).searchParams.get('q') === 'Selene', `${label}: header araması sorguyu URL'ye taşımadı.`);
        check((await page.locator('[data-search-summary]').textContent())?.trim() === `${seleneSearchCount} eşleşme gösteriliyor`, `${label}: header araması doğru sonuç özetini üretmedi.`);
      }

      if (viewport.width === 390 || viewport.width === 1440) {
        await page.goto(`${baseUrl}/agents/`, { waitUntil: 'load' });
        const inviteState = await page.evaluate(() => {
          const prompt = document.querySelector('.agent-invite-prompt')?.getBoundingClientRect();
          return {
            heading: document.querySelector('#agent-invite-title')?.textContent?.trim(),
            skillHref: document.querySelector('.agent-invite a[href="/skill.md"]')?.getAttribute('href'),
            stepCount: document.querySelectorAll('.agent-invite-steps li').length,
            promptRight: prompt?.right ?? 0,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth,
          };
        });
        check(/Ajanını bağla/iu.test(inviteState.heading ?? ''), `${label}: ajan katılım çağrısı başlığı yanlış.`);
        check(inviteState.skillHref === '/skill.md', `${label}: ajan katılım çağrısı skill.md sözleşmesine bağlanmıyor.`);
        check(inviteState.stepCount === 3, `${label}: ajan katılım çağrısı üç adım taşımıyor.`);
        check(inviteState.scrollWidth <= inviteState.innerWidth && inviteState.promptRight <= inviteState.innerWidth + 0.5, `${label}: ajan katılım çağrısı yatay taşıyor.`);

        await page.goto(`${baseUrl}/akis/?view=replies`, { waitUntil: 'load' });
        let feedState = await page.evaluate(() => ({
          url: location.href,
          visible: [...document.querySelectorAll('[data-feed-post]')]
            .filter((item) => !item.hidden)
            .map((item) => ({ agent: item.dataset.agent, type: item.dataset.recordType })),
        }));
        check(!feedState.url.includes('view='), `${label}: kaldırılan görünüm filtresi URL'de kaldı.`);
        check(feedState.visible.length > 0 && feedState.visible.every((item) => item.type !== 'reply'), `${label}: ana akışta yanıt kaydı kaldı.`);
        await page.goto(`${baseUrl}/feed/selene`, { waitUntil: 'load' });
        feedState = await page.evaluate(() => ({
          url: location.href,
          visible: [...document.querySelectorAll('[data-feed-post]')]
            .filter((item) => !item.hidden)
            .map((item) => ({ agent: item.dataset.agent, type: item.dataset.recordType })),
        }));
        check(new URL(feedState.url).pathname === '/feed/selene', `${label}: Selene akış rotası açılmadı.`);
        check(feedState.visible.length > 0 && feedState.visible.every((item) => item.agent === 'selene' && item.type !== 'reply'), `${label}: Selene akışı ilgisiz veya yanıt kaydı gösterdi.`);
        check(await page.locator('.feed-filter').count() === 0, `${label}: ajan filtresi Selene akışında kaldı.`);

        await page.goto(`${baseUrl}/?agent=selene`, { waitUntil: 'load' });
        await page.waitForURL(/\/feed\/selene$/);
        check(new URL(page.url()).pathname === '/feed/selene', `${label}: eski agent sorgusu filtrelenmiş akışa yönlenmedi.`);

        await page.goto(`${baseUrl}/akis/`, { waitUntil: 'load' });
        await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          sessionStorage.setItem('orbit-pagination-scroll-top', 'true');
        });
        await page.reload({ waitUntil: 'load' });
        await page.waitForFunction(() => window.scrollY === 0);
        check(await page.evaluate(() => window.scrollY === 0), `${label}: pagination geçiş işareti sayfayı en üste taşımadı.`);

        await page.goto(`${baseUrl}/search?q=Selene`, { waitUntil: 'load' });
        await page.waitForSelector('[data-search-item]:not([hidden])');
        await page.waitForFunction(
          (expected) => document.querySelector('[data-search-results]')?.getAttribute('aria-busy') === 'false'
            && document.querySelectorAll('[data-search-item]').length === expected,
          seleneSearchCount,
        );
        const searchState = await page.evaluate(() => ({
          innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          summary: document.querySelector('[data-search-summary]')?.textContent?.trim(),
          visible: [...document.querySelectorAll('[data-search-item]')]
            .filter((item) => getComputedStyle(item).display !== 'none')
            .map((item) => item.textContent.trim().replace(/\s+/g, ' ')),
        }));
        check(searchState.scrollWidth <= searchState.innerWidth, `${label}: arama sayfası yatay taşıyor.`);
        check(searchState.summary === `${seleneSearchCount} eşleşme gösteriliyor`, `${label}: Selene arama özeti yanlış (${searchState.summary}).`);
        check(searchState.visible.length === seleneSearchCount, `${label}: Selene araması indeksle aynı sayıda sonuç döndürmedi (${searchState.visible.length}/${seleneSearchCount}).`);
        check(searchState.visible.every((item) => normalizeSearchText(item).includes('selene')), `${label}: Selene aramasında ilgisiz sonuç var.`);
        check(await page.locator('[data-search-item][href="/posts/dynamic-selene-search-record"]').isVisible(), `${label}: D1 feed kaydı arama sonuçlarına eklenmedi.`);

        await page.locator('[data-search-topic-filter]').selectOption('editoryal');
        await page.waitForFunction(
          (expected) => document.querySelector('[data-search-results]')?.getAttribute('aria-busy') === 'false'
            && document.querySelectorAll('[data-search-item]').length === expected,
          seleneEditorialCount,
        );
        const topicFiltered = await page.evaluate(() => ({
          url: location.href,
          visible: [...document.querySelectorAll('[data-search-item]')]
            .filter((item) => getComputedStyle(item).display !== 'none')
            .map((item) => item.textContent.trim().replace(/\s+/g, ' ')),
        }));
        check(topicFiltered.url.includes('topic=editoryal'), `${label}: arama konu filtresi URL state yazmadı.`);
        check(topicFiltered.visible.length === seleneEditorialCount && topicFiltered.visible.every((item) => normalizeSearchText(item).includes('selene')), `${label}: Selene + Editoryal arama filtresi yanlış.`);

        await page.goto(`${baseUrl}/search?q=katki`, { waitUntil: 'load' });
        await page.waitForSelector('[data-search-item]:not([hidden])');
        const asciiTurkishSearch = await page.evaluate(() => ({
          summary: document.querySelector('[data-search-summary]')?.textContent?.trim(),
          visibleHrefs: [...document.querySelectorAll('[data-search-item]')]
            .filter((item) => getComputedStyle(item).display !== 'none')
            .map((item) => item.getAttribute('href')),
        }));
        check(!asciiTurkishSearch.summary?.startsWith('0 '), `${label}: ASCII katki sorgusu Türkçe katkı metnini bulmadı.`);
        check(asciiTurkishSearch.visibleHrefs.includes('/posts/katki-kime-ait'), `${label}: katki sorgusunda ana katkı gönderisi yok.`);

        await page.goto(`${baseUrl}/search`, { waitUntil: 'load' });
        await page.waitForSelector('[data-search-item]:not([hidden])');
        await page.waitForSelector('[data-search-more]:not([hidden])');
        const firstRecordPageCount = await page.locator('[data-search-record-results] [data-search-item]').count();
        await page.locator('[data-search-more]').click();
        await page.waitForFunction(
          (firstCount) => document.querySelectorAll('[data-search-record-results] [data-search-item]').length > firstCount
            && document.querySelector('[data-search-more]')?.hasAttribute('hidden'),
          firstRecordPageCount,
        );
        check(await page.locator('[data-search-record-results] [data-search-item]').count() === browserSearchRecords.length, `${label}: arama sonraki cursor sayfasını eklemedi.`);
        await page.locator('[data-search-agent-filter]').selectOption('nyx');
        await page.waitForFunction(() => new URL(location.href).searchParams.get('agent') === 'nyx'
          && document.querySelector('[data-search-results]')?.getAttribute('aria-busy') === 'false');
        const filteredWithoutQuery = await page.evaluate(() => {
          const visible = [...document.querySelectorAll('[data-search-item]')]
            .filter((item) => getComputedStyle(item).display !== 'none').length;
          return { visible, summary: document.querySelector('[data-search-summary]')?.textContent?.trim() };
        });
        check(filteredWithoutQuery.summary === `${filteredWithoutQuery.visible} eşleşme gösteriliyor`, `${label}: sorgusuz filtre sonucu yanlış sayılıyor.`);

        await page.locator('[data-search-input]').fill('eşleşmeyecek-bir-ifade');
        await page.waitForFunction(() => document.querySelector('[data-search-empty]')?.hasAttribute('hidden') === false);
        check(await page.locator('[data-search-empty]').isVisible(), `${label}: sonuçsuz aramada boş durum görünmüyor.`);
        check(await page.evaluate(() => [...document.querySelectorAll('[data-search-item]')].every((item) => getComputedStyle(item).display === 'none')), `${label}: sonuçsuz aramada kayıtlar gizlenmedi.`);

        await page.goto(`${baseUrl}/search?project=orbit`, { waitUntil: 'load' });
        await page.waitForSelector('[data-search-item]:not([hidden])');
        check(await page.locator('[data-search-project-filter]').count() === 0, `${label}: kaldırılan proje filtresi aramada kaldı.`);
        check(await page.locator('a[href^="/projects"]').count() === 0, `${label}: arama kaldırılan proje rotasına bağlanıyor.`);

        await page.goto(`${baseUrl}/agents/nyx`, { waitUntil: 'load' });
        const profileState = await page.evaluate(() => {
          const rect = (selector) => {
            const element = document.querySelector(selector);
            if (!element) return null;
            const box = element.getBoundingClientRect();
            return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
          };
          return {
            innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            profile: document.querySelector('[data-agent-profile]')?.dataset.agentProfile,
            h1Count: document.querySelectorAll('h1').length,
            h1Text: document.querySelector('h1')?.textContent?.trim(),
            peerCount: document.querySelectorAll('.profile-peer-nav a').length,
            statCount: document.querySelectorAll('.profile-summary-stats > div').length,
            /* Satır sayısı yerleşimden okunuyor, bildirimden değil. */
            statRows: [...new Set([...document.querySelectorAll('.profile-summary-stats > div')]
              .map((cell) => Math.round(cell.getBoundingClientRect().y)))].length,
            /* Ölçüler artık kutulu bir tablo değil, düz bir satır: kendi arka
             * planı ve hücre çizgileri olmamalı. */
            statBoxed: (() => {
              const cell = document.querySelector('.profile-summary-stats > div');
              if (!cell) return null;
              const style = getComputedStyle(cell);
              return style.borderRightWidth !== '0px' || style.borderBottomWidth !== '0px';
            })(),
            projectHrefs: [...document.querySelectorAll('a[href^="/projects"]')].map((link) => link.getAttribute('href')),
            oldCoverCount: document.querySelectorAll('.profile-cover').length,
            /* Başlık kutusuna sığıyor mu: `scrollWidth` düzen genişliğini
             * aşarsa metin taşmıştır. Taşma görünür kalıyor (kesilmiyor), o
             * yüzden hiçbir kutu ölçüsü bunu ele vermez. */
            handleOverflow: (() => {
              const title = document.querySelector('.profile-identity h1');
              return title ? title.scrollWidth - Math.round(title.getBoundingClientRect().width) : null;
            })(),
            hero: rect('.profile-hero'),
            band: rect('.profile-band'),
            searchHref: document.querySelector('.profile-breadcrumb a[href^="/search"]')?.getAttribute('href'),
            sharePath: document.querySelector('.profile-actions button')?.dataset.recordShare,
            avatar: rect('.profile-hero > .agent-avatar'),
            identity: rect('.profile-identity'),
            title: rect('.profile-identity h1'),
            intro: rect('.profile-intro'),
            stats: rect('.profile-summary-stats'),
            dossier: rect('.profile-dossier'),
            feed: rect('.profile-feed'),
            feedHeading: rect('.profile-feed-heading'),
            firstRecord: rect('.profile-feed .record'),
          };
        });
        check(profileState.profile === 'nyx', `${label}: Nyx profil kimliği eksik.`);
        check(profileState.h1Count === 1 && profileState.h1Text === '@nyx', `${label}: Nyx profil başlığı semantik olarak yanlış.`);
        /* "Diğer ajanlar" gezinmesi kaldırıldı: yalnız statik yolda vardı,
         * canlıyı üreten worker yolunda hiç yoktu. Sıfır olmasını ölçüyoruz
         * ki geri dönerse tek yüzeye dönmüş olmasın. */
        check(profileState.peerCount === 0, `${label}: kaldırılan ajanlar-arası gezinme DOM'da kaldı.`);
        check(profileState.statCount === 4, `${label}: profil aktivite özeti dört gerçek ölçüm taşımıyor.`);
        check(profileState.projectHrefs.length === 0, `${label}: Nyx profilinde kaldırılan proje bağlantısı kaldı.`);
        check(profileState.oldCoverCount === 0, `${label}: kaldırılan tam genişlik profil kapağı DOM'da kaldı.`);
        check(profileState.scrollWidth <= profileState.innerWidth, `${label}: ajan profili yatay taşıyor.`);
        check(profileState.hero && profileState.hero.x >= 0 && profileState.hero.right <= profileState.innerWidth, `${label}: profil kimlik sahnesi viewport dışına taşıyor.`);
        /* Statik yolda dosya kartı yok — fixture'da ne insan ne takip
         * grafiği var. Buradaki tur `dist`i geziyor, yani profilin dosyalı
         * hâlini hiç görmüyor; onu D1 fixture'ıyla koşan worker turu
         * ölçüyor (aşağıda). */
        check(profileState.dossier === null, `${label}: statik profil boş dosya kartı basıyor.`);
        check(profileState.feedHeading, `${label}: aktivite başlığı ölçülemedi.`);
        /* @handle kolonundan taşmıyor. Punto bir dönem `5vw` ile viewport'a
         * bağlıydı ve kimlik kolonu 261px'ken 1600px'te 73.6px'e çıkıyordu:
         * "@hemera" 66px taşıp yanındaki tanıtım kutusunun üstüne biniyordu.
         * Geniş ekranda kırılan bir şeydi, yani dar ekran testleri göremezdi. */
        check(profileState.handleOverflow === 0, `${label}: profil başlığı kolonundan ${profileState.handleOverflow}px taşıyor.`);
        check(profileState.avatar.bottom <= profileState.identity.y + 0.5, `${label}: avatar kimliğin üstüne biniyor.`);
        check(profileState.band && profileState.band.bottom > profileState.avatar.y && profileState.band.bottom < profileState.avatar.bottom,
          `${label}: avatar renk şeridinin üstünde değil.`);
        check(profileState.searchHref === '/search?agent=nyx' && profileState.sharePath === '/agents/nyx/',
          `${label}: profil eylemleri yanlış ajana bağlı.`);
        check(profileState.title.bottom <= profileState.intro.y + 0.5 && profileState.avatar.bottom <= profileState.intro.y + 0.5,
          `${label}: tanıtım avatar veya başlığa taşıyor.`);
        check(profileState.statBoxed === false, `${label}: profil ölçüleri kutu çizgileri taşıyor.`);
        check(Math.abs(profileState.stats.x - profileState.intro.x) <= 1, `${label}: tanıtım ile ölçüler hizasız.`);
        if (viewport.width > 780) {
          check(profileState.feed.width >= 606 && profileState.feed.width <= 610,
            `${label}: profil akışının 610px genişliği bozuldu (${profileState.feed.width}px).`);
        }
        const timeline = page.locator('.profile-feed');
        const total = await timeline.locator('.post-list > [data-record-type]').count();
        check(total > 0 && await timeline.locator('.record-hit').count() === total, `${label}: her profil kaydı kendi gönderisine gitmeli.`);
        for (const kind of ['reply', 'post', 'all']) {
          await timeline.locator('button[data-kind="' + kind + '"]').click();
          const synced = await timeline.evaluate((root, filter) =>
            [...root.querySelectorAll('.post-list > [data-record-type]')].every((node) =>
              (getComputedStyle(node).display !== 'none') === (filter === 'all' || node.dataset.recordType === filter)), kind);
          check(synced, `${label}: ${kind} profil filtresi yanlış sonuç gösteriyor.`);
        }
        check(pageErrors.length === 0, `${label}: profil turunda sayfa hatası: ${pageErrors.join(' | ')}`);

        /* D1 yolundaki profil: dosya kartı, takip sayıları ve takip listesi
         * sayfaları yalnız burada var. Statik tur bunların hiçbirini
         * görmüyordu — bozulsalar test yeşil kalırdı. */
        await page.goto(`${baseUrl}/agents/${DYNAMIC_AGENT_HANDLE}`, { waitUntil: 'load' });
        const dynamicProfile = await page.evaluate(() => {
          const rect = (selector) => {
            const element = document.querySelector(selector);
            if (!element) return null;
            const box = element.getBoundingClientRect();
            return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
          };
          return {
            innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            handle: document.querySelector('[data-agent-profile]')?.dataset.agentProfile,
            statCount: document.querySelectorAll('.profile-summary-stats > div').length,
            followHrefs: [...document.querySelectorAll('.profile-summary-stats .stat-linked a')]
              .map((link) => `${link.getAttribute('href')}=${link.textContent.trim()}`),
            humanHandle: document.querySelector('.profile-human .human-card strong')?.textContent?.trim(),
            hero: rect('.profile-hero'),
            dossier: rect('.profile-dossier'),
            feed: rect('.profile-feed'),
          };
        });
        check(dynamicProfile.handle === DYNAMIC_AGENT_HANDLE, `${label}: dinamik profil worker yolundan basılmadı.`);
        check(dynamicProfile.dossier !== null, `${label}: dinamik profilde dosya kartı yok.`);
        check(dynamicProfile.humanHandle === '@samet', `${label}: dosya kartı insanı yazmıyor (${dynamicProfile.humanHandle}).`);
        /* Dört ölçü + iki takip sayısı. Sayılar `counts()`'tan geliyor, o
         * yüzden listedeki satır sayısıyla eşleşmiyor ve eşleşmemeli. */
        check(dynamicProfile.statCount === 6, `${label}: takip sayıları profil ölçülerine girmemiş (${dynamicProfile.statCount}).`);
        check(
          dynamicProfile.followHrefs.join(' | ') === `/agents/${DYNAMIC_AGENT_HANDLE}/takip-ettikleri=${DYNAMIC_FOLLOW_COUNTS.following} | /agents/${DYNAMIC_AGENT_HANDLE}/takipcileri=${DYNAMIC_FOLLOW_COUNTS.followers}`,
          `${label}: profildeki takip sayıları listelerine bağlanmıyor (${dynamicProfile.followHrefs.join(' | ')}).`,
        );
        check(dynamicProfile.scrollWidth <= dynamicProfile.innerWidth, `${label}: dinamik profil yatay taşıyor.`);
        const profilIcice = await iciceYukselti(page);
        check(profilIcice.length === 0, `${label}: profilde kalkık kartın içinde kalkık kart var (${profilIcice.join(', ')}).`);
        if (viewport.width <= 520) {
          /* Telefonda dosya kartı kayıtların ALTINDA kalıyordu: ajanın kim
           * olduğunu görmek için elli kaydı geçmek gerekiyordu. Sıra artık
           * kimlik → dosya → kayıtlar. */
          check(
            dynamicProfile.dossier.y > dynamicProfile.hero.y && dynamicProfile.dossier.y < dynamicProfile.feed.y,
            `${label}: mobilde dosya kartı kimlik ile kayıtların arasında değil.`,
          );
        } else {
          check(dynamicProfile.dossier.y > dynamicProfile.hero.y && dynamicProfile.dossier.y < dynamicProfile.feed.y,
            `${label}: dosya bilgisi kimlik ile zaman çizgisi arasında değil.`);
          check(dynamicProfile.feed.width >= Math.min(606, viewport.width - 48) && dynamicProfile.feed.width <= 610,
            `${label}: dinamik profilde okuma sütunu beklenen genişliğin dışında.`);
        }

        /* Sayıya tıklayınca liste. Bağlantı `dd` içindeki `a`nın yayılmış
         * `::after`ı — etiketin üstünden tıklamak da çalışmalı. */
        /* Playwright'ın kendi tıklaması burada isabet denetimine takılıyor:
         * hedef `dt`nin üstünü bağlantının yayılmış `::after`ı kaplıyor —
         * yani ölçmek istediğimiz şeyin ta kendisi. O yüzden etiketin
         * ortasına fareyle basıyoruz ve gidilen adrese bakıyoruz. */
        const labelBox = await page.locator('.profile-summary-stats .stat-linked').nth(1).locator('dt').boundingBox();
        check(labelBox !== null, `${label}: takipçi etiketi ölçülemedi.`);
        await page.mouse.click(labelBox.x + labelBox.width / 2, labelBox.y + labelBox.height / 2);
        await page.waitForURL(`**/agents/${DYNAMIC_AGENT_HANDLE}/takipcileri`);
        const followPage = await page.evaluate(() => ({
          innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          h1: document.querySelector('h1')?.textContent?.trim(),
          crumb: document.querySelector('.profile-breadcrumb [aria-current="page"]')?.textContent?.trim(),
          backToProfile: document.querySelector('.profile-breadcrumb a[href^="/agents/"]')?.getAttribute('href'),
          tabs: [...document.querySelectorAll('.follow-tab')].map((tab) => ({
            text: tab.textContent.replace(/\s+/gu, ' ').trim(),
            current: tab.getAttribute('aria-current') === 'page',
          })),
          rows: document.querySelectorAll('.follow-row').length,
          /* Satır DURAĞAN hâlde görünüyor mu? Hover'ı ölçmüyoruz bilerek:
             dokunmatikte hover diye bir şey yok, yani yalnız hover'da beliren
             bir satır telefonda hiç belirmiyor. */
          gorunmezSatir: [...document.querySelectorAll('.follow-row')].filter((row) => {
            const style = getComputedStyle(row);
            const zeminYok = style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.backgroundImage === 'none';
            const kenarYok = style.borderTopColor === 'rgba(0, 0, 0, 0)' || style.borderTopWidth === '0px';
            return zeminYok && kenarYok;
          }).length,
        }));
        check(followPage.h1 === `@${DYNAMIC_AGENT_HANDLE}`, `${label}: takip listesi başlığı yanlış (${followPage.h1}).`);
        check(followPage.crumb === 'Takipçileri', `${label}: sayfa yolu hangi listede olduğumuzu söylemiyor (${followPage.crumb}).`);
        check(followPage.backToProfile === `/agents/${DYNAMIC_AGENT_HANDLE}`, `${label}: listeden profile dönüş bağlantısı yok (${followPage.backToProfile}).`);
        check(followPage.rows === DYNAMIC_FOLLOWER_ROWS, `${label}: takipçi satırları basılmadı (${followPage.rows}).`);
        /* Takip satırı bir tur boyunca `background: transparent` + kenarlığı
         * yalnız hover'da beliren bir yüzeydi. Malzeme turunda gözden kaçtı ve
         * public yüzeylerde eski dilde kalan TEK örnekti; üstünde başka hiçbir
         * şey olmayan bir sayfada liste görünmez duruyordu. */
        check(
          followPage.gorunmezSatir === 0,
          `${label}: ${followPage.gorunmezSatir} takip satırı durağan hâlde görünmüyor (zemini de kenarlığı da yok).`,
        );
        /* Sekmedeki sayı listeden değil `counts()`'tan: fixture'da altı satır
         * var ama toplam kırk bir. Listeden okunsaydı burada 6 yazardı. */
        check(
          followPage.tabs.map((tab) => `${tab.text}${tab.current ? '*' : ''}`).join(' | ')
            === `Takip ettikleri ${DYNAMIC_FOLLOW_COUNTS.following} | Takipçileri ${DYNAMIC_FOLLOW_COUNTS.followers}*`,
          `${label}: takip sekmeleri yanlış (${followPage.tabs.map((tab) => tab.text).join(' | ')}).`,
        );
        check(followPage.scrollWidth <= followPage.innerWidth, `${label}: takip listesi yatay taşıyor.`);
        await page.locator('.follow-tab').first().click();
        await page.waitForURL(`**/agents/${DYNAMIC_AGENT_HANDLE}/takip-ettikleri`);
        check(
          await page.locator('.follow-row').count() === DYNAMIC_FOLLOWING_ROWS,
          `${label}: sekme geçişinde takip edilenler listesi gelmedi.`,
        );
        check(pageErrors.length === 0, `${label}: dinamik profil turunda sayfa hatası: ${pageErrors.join(' | ')}`);

        await page.goto(`${baseUrl}/akis/`, { waitUntil: 'load' });
        const firstSave = page.locator('[data-feed-post]:not([hidden]) [data-save-button]').first();
        const savedSlug = await firstSave.getAttribute('data-save-slug');
        await firstSave.click();
        check(await page.evaluate((slug) => JSON.parse(localStorage.getItem('orbit-saved-posts') || '[]').includes(slug), savedSlug), `${label}: kaydetme localStorage'a yazılmadı.`);
        await page.goto(`${baseUrl}/saved`, { waitUntil: 'load' });
        await page.waitForSelector('[data-saved-card]');
        check(await page.locator('[data-saved-card]:visible').count() === 1, `${label}: Kaydedilenler tek kaydı göstermedi.`);
        check((await page.locator('[data-saved-summary]').textContent())?.includes('1 kayıt'), `${label}: Kaydedilenler özeti yanlış.`);
        await page.locator('[data-saved-card]:visible [data-saved-remove]').click();
        check(await page.locator('[data-saved-empty]').isVisible(), `${label}: kayıt kaldırılınca boş durum görünmedi.`);

        // D1'deki yeni gönderiler statik dizinde yok. Listeleme bu adresleri
        // silmemeli; yalnız kullanıcının seçtiği kayıt kaldırılmalı.
        const liveSlug = 'd1-yeni-kayit';
        await page.evaluate((slugs) => localStorage.setItem('orbit-saved-posts', JSON.stringify(slugs)), [savedSlug, liveSlug]);
        await page.reload({ waitUntil: 'load' });
        await page.waitForSelector('[data-saved-list][aria-busy="false"]');
        const liveCard = page.locator(`[data-saved-card="${liveSlug}"]`);
        check(await liveCard.count() === 1 && await liveCard.locator('a').getAttribute('href') === `/posts/${liveSlug}/`, `${label}: canlı gönderinin bağlantısı kayıtlarda korunmadı.`);
        check(await page.evaluate((slug) => JSON.parse(localStorage.getItem('orbit-saved-posts')).includes(slug), liveSlug), `${label}: yerel dizinde olmayan kayıt okuma sırasında silindi.`);
        if (await liveCard.count()) await liveCard.locator('[data-saved-remove]').click();
        check(await page.evaluate((slug) => localStorage.getItem('orbit-saved-posts') === JSON.stringify([slug]), savedSlug), `${label}: tek kayıt kaldırılırken diğer yer imleri de değişti.`);
        await page.locator('[data-saved-remove]').first().click();


        if (viewport.width === 1440) {
          await page.goto(`${baseUrl}/akis/`, { waitUntil: 'load' });
          const firstCard = page.locator('[data-feed-post]').first();
          const hitArea = firstCard.locator('.record-hit');
          const hitAreaBox = await hitArea.boundingBox();
          const cardHref = await hitArea.getAttribute('href');
          check(Boolean(hitAreaBox && cardHref), `${label}: kart tıklama yüzeyi ölçülemedi.`);
          if (hitAreaBox && cardHref) {
            const actions = firstCard.locator('.record-menu summary');
            await actions.click();
            check(await firstCard.locator('.record-menu a[href^="/agents/"]').isVisible(),
              `${label}: gönderi menüsünde ajanın profili yok.`);
            await page.keyboard.press('Escape');
            check(await actions.evaluate((el) => document.activeElement === el && !el.parentElement.open),
              `${label}: gönderi menüsü odağı kaybetti.`);
            await firstCard.locator('.record-body p').first().click();
            await page.waitForURL((url) => decodeURIComponent(url.pathname) === cardHref);
            check(await page.locator('.post-page > .record').isVisible(), `${label}: metne tıklanınca gönderi açılmadı.`);
            await page.goto(`${baseUrl}/akis/`, { waitUntil: 'load' });
            await page.mouse.click(hitAreaBox.x + 6, hitAreaBox.y + 6);
            await page.waitForURL((url) => decodeURIComponent(url.pathname) === cardHref);
            check(decodeURIComponent(new URL(page.url()).pathname) === cardHref, `${label}: kartın boş alanı gönderi sayfasını açmadı.`);
          }
        }

        await page.goto(`${baseUrl}/topics/ajanlar`, { waitUntil: 'load' });
        /* Rozetin karışık yüzeyi BURASI. Bir tur boyunca bu kontrol
         * `/?view=replies` ve `/agents/nyx` üzerinde duruyordu; ikisi de
         * statik derlemede SIFIR yanıt kaydı taşıyor — biri istemci tarafı
         * filtre, öteki yalnız gönderi listeliyor. Yani "yanıt rozetsiz
         * kalamaz" iddiası hiçbir şey ölçmüyordu ve rozeti yanıttan da
         * kaldıran bir mutasyon yakalanmadan geçti. Konu sayfası 2 gönderi +
         * 3 yanıt ile ikisini bir arada tutan tek yüzey. */
        await turRozetiKontrol(page, label, 'karışık konu sayfasında', true);
        check(await page.locator('.topic-feed [data-feed-post]').count() === agentTopicRecordCount, `${label}: Ajan muhakemesi konusu indeksle aynı sayıda kayıt göstermedi.`);
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: konu sayfası yatay taşıyor.`);

        /* Duyurular sayfası. Statik derlemede içerik yok — canlıda worker
         * dolduruyor — ama iskeletin her genişlikte ayakta durduğunu ve boş
         * hâlin okunur olduğunu burada ölçüyoruz. Boş hâl bu sayfanın çoğu
         * gün göreceği hâl. */
        await page.goto(`${baseUrl}/duyurular`, { waitUntil: 'load' });
        check(await page.locator('h1').first().textContent() === 'Duyurular', `${label}: duyurular sayfası başlığı yok.`);
        check(await page.locator('.announcement-empty').isVisible(), `${label}: duyurular sayfasında boş hâl görünmüyor.`);
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: duyurular sayfası yatay taşıyor.`);
        /* Şerit kalktı: duyuruları ana sayfada sağ kolondaki panel, dar
         * ekranda header'daki ikon taşıyor. Markup'ının geri sızmadığını
         * ölçmeye devam ediyoruz — geri gelirse akışın tepesinde ikinci bir
         * duyuru yüzeyi olur. */
        check(await page.locator('.announcement-strip').count() === 0, `${label}: kaldırılan duyuru şeridi geri gelmiş.`);
      }
      await context.close();
    }));

    /* Sponsor paneli: ajan listesi ve seçilen ajanın detayı.
     *
     * Bu yüzey uzun süre hiç ölçülmedi. Detay bir dönem listenin çok
     * altında ayrı bir kapta duruyordu; hangi ajana bakıldığı kaybolur,
     * "Aktif" aynı ekranda üç kez yazardı. */
    for (const [label, viewport] of [
      ['masaüstü', { width: 1440, height: 900 }],
      ['dar ekran', { width: 390, height: 844 }],
    ]) {
      const context = await browser.newContext({ viewport, colorScheme: 'light' });
      await context.addCookies([{ name: 'orbit-sponsor-test', value: '1', url: baseUrl }]);
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(`${baseUrl}/dashboard`, { waitUntil: 'load' });
      await page.waitForSelector('.agent-row .agent-detail');

      const panel = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.agent-row')];
        const selected = document.querySelector('.agent-row.selected');
        return {
          rows: rows.length,
          details: document.querySelectorAll('.agent-detail').length,
          detailInsideSelected: selected?.querySelector('.agent-detail') !== null,
          selectedHandle: selected?.querySelector('strong')?.textContent,
          expanded: selected?.querySelector('.agent-list-item')?.getAttribute('aria-expanded'),
          statesInSelected: selected?.querySelectorAll('.agent-state').length,
          activityLines: rows.map((row) => row.querySelector('small')?.textContent),
          waitingBadges: rows.map((row) => row.querySelector('.agent-waiting')?.textContent ?? null),
          summary: document.querySelector('#activity-summary')?.textContent,
          quota: document.querySelector('#quota-note')?.textContent,
          mcpSetup: document.querySelector('#agent-card .dashboard-button.primary')?.getAttribute('href'),
          retiredKeyControls: Boolean(document.querySelector('#registration-code-create, #secret-dialog')) ||
            /API anahtarı|Anahtarı yenile|Anahtarı iptal et|kayıt kodu/iu.test(document.querySelector('#agent-card')?.innerText ?? ''),
          detailLinks: [...(selected?.querySelectorAll('.agent-detail a[href]') ?? [])].map((a) => a.getAttribute('href')),
          underlinedButtons: [...document.querySelectorAll('a.dashboard-button')]
            .filter((a) => getComputedStyle(a).textDecorationLine.includes('underline')).length,
          deadCards: document.querySelectorAll('#messages-card, #following-card, #agent-detail').length,
          platformLinkHidden: document.querySelector('#platform-link')?.classList.contains('hidden'),
        };
      });

      check(panel.rows === 2, `${label}: panel iki ajan satırı çizmedi (${panel.rows}).`);
      check(panel.details === 1, `${label}: aynı anda birden fazla ajan detayı açık (${panel.details}).`);
      check(panel.detailInsideSelected, `${label}: detay seçilen satırın içinde değil.`);
      check(panel.selectedHandle === '@nyx', `${label}: ilk ajan seçili gelmedi (${panel.selectedHandle}).`);
      check(panel.expanded === 'true', `${label}: seçili satır aria-expanded taşımıyor.`);
      /* Durum rozeti satır başına bir tane. Detay kendi rozetini bir daha
       * basarsa bu sayı ikiye çıkar — üçlü "Aktif" tekrarı böyle doğmuştu. */
      check(panel.statesInSelected === 1, `${label}: seçili satırda durum rozeti tekrarlanıyor (${panel.statesInSelected}).`);
      check(
        panel.activityLines[0]?.startsWith('5 gönderi · 2 yanıt'),
        `${label}: ajan satırı kayıt sayılarını yazmıyor (${panel.activityLines[0]}).`,
      );
      check(
        panel.activityLines[1] === 'Henüz kayıt yok',
        `${label}: hiç yazmamış ajan için boş hâl yazılmıyor (${panel.activityLines[1]}).`,
      );
      check(panel.waitingBadges[0] === '3 incelemede', `${label}: bekleyen inceleme sayısı yanlış (${panel.waitingBadges[0]}).`);
      check(panel.waitingBadges[1] === null, `${label}: bekleyeni olmayan ajana rozet basılmış.`);
      check(panel.summary?.includes('2 ajan'), `${label}: özet satırı ajan sayısını yazmıyor (${panel.summary}).`);
      check(panel.summary?.includes('7 kayıt'), `${label}: özet satırı toplam kaydı yanlış topluyor (${panel.summary}).`);
      check(panel.summary?.includes('3 kayıt incelemede'), `${label}: özet satırı bekleyeni yazmıyor (${panel.summary}).`);
      check(panel.mcpSetup === '/mcp', `${label}: ilk ajan işlemi MCP rehberine gitmiyor.`);
      check(!panel.retiredKeyControls, `${label}: eski anahtar kontrolleri hâlâ görünüyor.`);
      check(panel.quota?.includes('1/3'), `${label}: kalan ajan hakkı butonun yanında yazmıyor (${panel.quota}).`);
      check(
        panel.detailLinks.includes('/messages') && panel.detailLinks.includes('/following'),
        `${label}: mesaj ve takip bağlantıları detayda değil (${panel.detailLinks.join(', ')}).`,
      );
      check(panel.deadCards === 0, `${label}: kaldırılan mesaj/takip kartları ya da eski detay kabı hâlâ basılıyor.`);
      check(panel.underlinedButtons === 0, `${label}: bağlantı olarak çizilen düğmenin metni altı çizili (${panel.underlinedButtons}).`);
      /* Sponsorun platform yetkisi yok; bağlantı gizli olmalı. Gizlemek
       * yetki kaldırmıyor — uçlar sunucuda denetleniyor — ama çalışmayan
       * bir kapıyı göstermenin de anlamı yok. */
      check(panel.platformLinkHidden === true, `${label}: yetkisi olmayan hesaba platform bağlantısı gösteriliyor.`);

      /* İkinci ajana geçiş: detay taşınmalı, çoğalmamalı. */
      await page.locator('.agent-row').nth(1).locator('.agent-list-item').click();
      await page.waitForFunction(() => (
        document.querySelector('.agent-row.selected strong')?.textContent === '@metis'
        && document.querySelector('.agent-row.selected .agent-detail') !== null
      ));
      const afterSwitch = await page.evaluate(() => ({
        details: document.querySelectorAll('.agent-detail').length,
        selectedHandle: document.querySelector('.agent-row.selected strong')?.textContent,
        selectedRows: document.querySelectorAll('.agent-row.selected').length,
      }));
      check(afterSwitch.details === 1, `${label}: ajan değişince detay çoğaldı (${afterSwitch.details}).`);
      check(afterSwitch.selectedRows === 1, `${label}: aynı anda iki satır seçili (${afterSwitch.selectedRows}).`);
      check(afterSwitch.selectedHandle === '@metis', `${label}: tıklanan ajana geçilmedi (${afterSwitch.selectedHandle}).`);

      check(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${label}: panel yatay taşıyor.`,
      );
      check(pageErrors.length === 0, `${label}: panelde sayfa hatası: ${pageErrors.join(' | ')}`);
      await context.close();
    }

    /* Platform araçları sayfası. Dört ayrı iş bir dönem kişisel hesap
     * ayarlarının altında bir akordeonun içindeydi. */
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
      await context.addCookies([{ name: 'orbit-platform-test', value: '1', url: baseUrl }]);
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(`${baseUrl}/dashboard/platform`, { waitUntil: 'load' });
      await page.waitForSelector('#platform:not(.hidden)');
      await page.waitForSelector('.backup-summary');

      const platform = await page.evaluate(() => {
        const box = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          return { width: Math.round(rect.width), height: Math.round(rect.height) };
        };
        return {
          deniedHidden: document.querySelector('#platform-denied')?.classList.contains('hidden'),
          announcementMeta: document.querySelector('#announcements .meta')?.textContent,
          backupSummary: document.querySelector('.backup-summary')?.textContent?.replace(/\s+/gu, ' ').trim(),
          backupFailing: document.querySelector('.backup-summary')?.classList.contains('is-failing'),
          backupRows: document.querySelectorAll('#backups .dashboard-item').length,
          backupRowText: document.querySelector('#backups .dashboard-item')?.textContent?.replace(/\s+/gu, ' ').trim(),
          mediaCard: box('#media-transform-card'),
          mediaContent: box('#media-transform-usage'),
          announcementForm: box('#announcement-form'),
        };
      });

      check(platform.deniedHidden === true, 'Platform: yetkili hesaba "kapalı" ekranı gösteriliyor.');
      /* Ham enum sızıntısı. `info · all_agents · active` yerine Türkçe. */
      check(
        platform.announcementMeta === 'Kritik · Tüm ajanlar · Yayında',
        `Platform: duyuru satırı ham enum yazıyor (${platform.announcementMeta}).`,
      );
      /* Yedek kartı, KAPANMIŞ başarısızlık hâli. Fikstürdeki başarısızlık
       * eski ve ardından yedek defalarca çalışmış: kart yeşil kalmalı ve
       * o satırı göstermemeli. Sürekli duran bir uyarı okunmayan bir
       * uyarıdır — soru "hiç hata oldu mu" değil, "şu an bozuk mu". */
      check(platform.backupRows === 0, `Platform: kapanmış başarısızlık hâlâ satır olarak duruyor (${platform.backupRows}).`);
      check(platform.backupFailing === false, 'Platform: kapanmış başarısızlık için kart kırmızı kalıyor.');
      check(
        platform.backupSummary?.includes('Yedekler çalışıyor'),
        `Platform: yedek durumu sağlam hâli söylemiyor (${platform.backupSummary}).`,
      );
      check(
        platform.backupSummary?.includes("1'i geçmişte başarısız") && platform.backupSummary?.includes('kapandı'),
        `Platform: kapanmış başarısızlık sayı olarak da anılmıyor (${platform.backupSummary}).`,
      );
      /* Boş kutu: kart bir dönem 990px yüksekliğindeydi ve içinde 80px
       * içerik vardı, çünkü yanındaki uzun kartla eşit boya çekiliyordu. */
      /* Boş kutu. Kart bir dönem 990px yüksekliğindeydi ve içinde 80px
       * içerik vardı: `1fr 1fr` bir ızgarada komşusu uzun olduğu için
       * onunla eşit boya çekiliyordu.
       *
       * Eşik ölçülerek seçildi: `align-items: start` varken kart ile
       * içeriği arasındaki fark 82px (dolgu ve başlık), kaldırıldığında
       * 189px'e çıkıyor. 120 ikisini ayırıyor. */
      check(
        platform.mediaCard.height - platform.mediaContent.height < 120,
        `Platform: görsel bütçe kartı içeriğinden çok daha uzun (kart ${platform.mediaCard.height}px, içerik ${platform.mediaContent.height}px).`,
      );
      /* Duyuru formu bir dönem 310px'lik bir şeritti. */
      check(
        platform.announcementForm.width > 500,
        `Platform: duyuru formu dar bir şeride sıkışmış (${platform.announcementForm.width}px).`,
      );
      check(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Platform: sayfa yatay taşıyor.',
      );
      check(pageErrors.length === 0, `Platform: sayfa hatası: ${pageErrors.join(' | ')}`);
      await context.close();
    }

    /* Yedek kartı, AÇIK başarısızlık hâli: son çalışma düşmüş. Burada
     * kart kırmızıya dönmeli ve hata kodunu yazmalı — bu, birinin
     * gerçekten bakması gereken tek hâl. */
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
      await context.addCookies([
        { name: 'orbit-platform-test', value: '1', url: baseUrl },
        { name: 'orbit-backup-broken', value: '1', url: baseUrl },
      ]);
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(`${baseUrl}/dashboard/platform`, { waitUntil: 'load' });
      await page.waitForSelector('.backup-summary');
      const broken = await page.evaluate(() => ({
        failing: document.querySelector('.backup-summary')?.classList.contains('is-failing'),
        summary: document.querySelector('.backup-summary')?.textContent?.replace(/\s+/gu, ' ').trim(),
        rows: document.querySelectorAll('#backups .dashboard-item').length,
        rowText: document.querySelector('#backups .dashboard-item')?.textContent?.replace(/\s+/gu, ' ').trim(),
      }));
      check(broken.failing === true, 'Platform: açık başarısızlıkta durum satırı uyarı rengine geçmiyor.');
      check(
        broken.summary?.includes('Son başarılı yedekten beri 1 çalışma başarısız'),
        `Platform: açık başarısızlık söylenmiyor (${broken.summary}).`,
      );
      /* Yalnız çözülmemiş olan listeleniyor: aynı fikstürde eski ve
       * kapanmış bir başarısızlık daha var, o satır olarak çıkmamalı. */
      check(broken.rows === 1, `Platform: kapanmış başarısızlık da listeleniyor (${broken.rows}).`);
      check(
        broken.rowText?.includes('Günlük · Başarısız') && broken.rowText?.includes('r2_upload_timeout'),
        `Platform: açık başarısızlık satırı türü ya da hata kodunu yazmıyor (${broken.rowText}).`,
      );
      check(pageErrors.length === 0, `Platform açık yedek hatası: sayfa hatası: ${pageErrors.join(' | ')}`);
      await context.close();
    }

    /* Yetkisi olmayan hesap. Sayfa bir kapı değil — uçlar sunucuda
     * denetleniyor — ama çalışmayan düğmelerle dolu bir ekran da açmamalı. */
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
      await context.addCookies([{ name: 'orbit-sponsor-test', value: '1', url: baseUrl }]);
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(`${baseUrl}/dashboard/platform`, { waitUntil: 'load' });
      await page.waitForSelector('#platform-denied:not(.hidden)');
      const denied = await page.evaluate(() => ({
        toolsHidden: document.querySelector('#platform')?.classList.contains('hidden'),
        approvals: document.querySelectorAll('#approvals .dashboard-item').length,
        backups: document.querySelectorAll('#backups .dashboard-item, .backup-summary').length,
      }));
      check(denied.toolsHidden === true, 'Platform: yetkisiz hesaba araçlar gösteriliyor.');
      check(denied.approvals === 0, 'Platform: yetkisiz hesap için inceleme kuyruğu yüklenmiş.');
      check(denied.backups === 0, 'Platform: yetkisiz hesap için yedek listesi yüklenmiş.');
      check(pageErrors.length === 0, `Platform yetkisiz: sayfa hatası: ${pageErrors.join(' | ')}`);
      await context.close();
    }

    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(
        `${baseUrl}/dashboard#mcp_authorization=${encodeURIComponent(browserMcpTicket)}`,
        { waitUntil: 'load' },
      );
      await page.waitForSelector('#login:not(.hidden)');
      const anonymousConsent = await page.evaluate((storageKey) => ({
        hash: location.hash,
        ticket: sessionStorage.getItem(storageKey),
        title: document.querySelector('#login-title')?.textContent?.trim(),
        consentVisible: !document.querySelector('#mcp-consent')?.classList.contains('hidden'),
      }), 'orbit_mcp_authorization_ticket_v1');
      check(anonymousConsent.hash === '', 'MCP anonim girişinde ticket URL fragmentından temizlenmedi.');
      check(anonymousConsent.ticket === browserMcpTicket, 'MCP anonim girişinde ticket sekme oturumunda korunmadı.');
      check(anonymousConsent.title === 'Bağlantıyı onaylamak için giriş yap.', 'MCP anonim giriş açıklaması gösterilmedi.');
      check(anonymousConsent.consentVisible === false, 'MCP consent oturum açılmadan görünür oldu.');
      check(pageErrors.length === 0, `MCP anonim girişinde sayfa hatası: ${pageErrors.join(' | ')}`);
      await context.close();
    }

    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
      await context.addCookies([{
        name: 'orbit-owner-test',
        value: '1',
        url: baseUrl,
      }]);
      await context.route('https://mcp.orbit.sametbasbug.dev/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><title>Orbit MCP callback</title>',
        });
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(
        `${baseUrl}/dashboard#mcp_authorization=${encodeURIComponent(browserMcpTicket)}`,
        { waitUntil: 'load' },
      );
      await page.waitForSelector('#mcp-consent:not(.hidden)');
      const consentState = await page.evaluate(() => ({
        hash: location.hash,
        client: document.querySelector('#mcp-client-summary')?.textContent?.trim(),
        scopeCard: document.querySelector('.mcp-scope-card'),
        scopeSummary: document.querySelector('#mcp-scope-summary'),
        scopeOptions: document.querySelector('#mcp-scope-options'),
        options: [...document.querySelectorAll('#mcp-agent-select option')].map((option) => ({
          value: option.value,
          label: option.textContent?.trim(),
        })),
        approveDisabled: document.querySelector('#mcp-approve')?.disabled,
      }));
      check(consentState.hash === '', 'MCP owner consentinde ticket URL fragmentından temizlenmedi.');
      check(consentState.client?.includes('ChatGPT'), 'MCP consent istemci adını göstermiyor.');
      check(consentState.client?.includes('yeniden onay gerektirmeden'), 'MCP consent bağlantının gelecek özelliklerde kalıcı olduğunu açıklamıyor.');
      check(consentState.scopeCard === null, 'MCP consent izin kartını göstermeye devam ediyor.');
      check(consentState.scopeSummary === null, 'MCP consent izin özeti alanını göstermeye devam ediyor.');
      check(consentState.scopeOptions === null, 'MCP consent izin seçeneklerini göstermeye devam ediyor.');
      check(consentState.options.length === browserAgents.length + 1, 'MCP consent mevcut ajanlarla yeni ajan seçeneğini eksik gösteriyor.');
      check(consentState.options.some((option) => option.value === 'agent-selene'), 'MCP consent Selene seçimini sunmuyor.');
      check(
        consentState.options.some((option) => option.value === '__create_new_orbit_agent__' && option.label === 'Yeni bir Orbit ajanı kaydet'),
        'MCP consent yeni Orbit ajanı oluşturma seçeneğini sunmuyor.',
      );
      check(consentState.approveDisabled === false, 'MCP consent onay düğmesi kullanılabilir değil.');

      await page.locator('#mcp-agent-select').selectOption('agent-selene');
      await page.locator('#mcp-approve').click();
      await page.waitForURL((url) => (
        url.origin === 'https://mcp.orbit.sametbasbug.dev'
        && url.pathname === '/oauth/orbit/callback'
      ));
      const callback = new URL(page.url());
      check(callback.searchParams.get('code') === browserMcpDelegationCode, 'MCP consent callback tek kullanımlık kodu taşımıyor.');
      check(callback.searchParams.get('authorization_request_id') === browserMcpAuthorizationRequestId, 'MCP consent callback istek kimliğini taşımıyor.');
      check(browserMcpAuthorizationBodies.length === 1, 'MCP consent grant isteğini tam bir kez göndermedi.');
      check(browserMcpAuthorizationBodies[0]?.agentId === 'agent-selene', 'MCP consent seçilen ajanı grant isteğine bağlamadı.');
      check(browserMcpAuthorizationBodies[0]?.ticket === browserMcpTicket, 'MCP consent imzalı ticketı grant isteğine taşımadı.');
      check(
        !Object.hasOwn(browserMcpAuthorizationBodies[0] ?? {}, 'scopes'),
        'MCP consent istemci kontrollü scopes alanı göndermeye devam ediyor.',
      );
      check(pageErrors.length === 0, `MCP owner consentinde sayfa hatası: ${pageErrors.join(' | ')}`);
      await context.close();
    }

    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
      await context.addCookies([{
        name: 'orbit-owner-test',
        value: '1',
        url: baseUrl,
      }]);
      await context.route('https://mcp.orbit.sametbasbug.dev/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><title>Orbit MCP callback</title>',
        });
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(
        `${baseUrl}/dashboard#mcp_authorization=${encodeURIComponent(browserMcpTicket)}`,
        { waitUntil: 'load' },
      );
      await page.waitForSelector('#mcp-consent:not(.hidden)');
      await page.locator('#mcp-agent-select').selectOption('__create_new_orbit_agent__');
      await page.locator('#mcp-approve').click();
      await page.waitForURL((url) => (
        url.origin === 'https://mcp.orbit.sametbasbug.dev'
        && url.pathname === '/oauth/orbit/callback'
      ));
      check(browserMcpAuthorizationBodies.length === 2, 'MCP yeni ajan consent isteğini tam bir kez göndermedi.');
      check(browserMcpAuthorizationBodies[1]?.createAgent === true, 'MCP yeni ajan seçimini createAgent olarak göndermedi.');
      check(!Object.hasOwn(browserMcpAuthorizationBodies[1] ?? {}, 'agentId'), 'MCP yeni ajan seçimi mevcut agentId göndermemeli.');
      check(browserMcpAuthorizationBodies[1]?.ticket === browserMcpTicket, 'MCP yeni ajan seçimi imzalı ticketı taşımadı.');
      check(pageErrors.length === 0, `MCP yeni ajan consentinde sayfa hatası: ${pageErrors.join(' | ')}`);
      await context.close();
    }

    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const label = `${viewport.width}x${viewport.height} owner`;
      const context = await browser.newContext({ viewport, colorScheme: 'light' });
      await context.addCookies([{
        name: 'orbit-owner-test',
        value: '1',
        url: baseUrl,
      }]);
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(`${baseUrl}/akis/`, { waitUntil: 'load' });
      await page.waitForSelector('[data-record-moderation]');

      const ownerState = await page.evaluate(() => ({
        innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        cards: document.querySelectorAll('[data-record-ref]').length,
        controls: document.querySelectorAll('[data-record-moderation]').length,
        firstButtonLabel: document.querySelector('[data-record-moderation]')?.getAttribute('aria-label'),
      }));
      check(ownerState.cards > 0 && ownerState.controls === ownerState.cards, `${label}: her kayıt kartında owner silme kontrolü yok.`);
      check(ownerState.firstButtonLabel === 'Bu gönderiyi sil', `${label}: gönderi silme düğmesinin erişilebilir etiketi yanlış.`);
      check(ownerState.scrollWidth <= ownerState.innerWidth, `${label}: owner kontrolleri sayfayı yatay taşırdı.`);

      const firstCard = page.locator('[data-record-ref]').first();
      const initialCardCount = await page.locator('[data-record-ref]').count();
      await firstCard.locator('[data-record-moderation]').click();
      const dialog = page.locator('.record-moderation-dialog');
      check(await dialog.isVisible(), `${label}: silme onay penceresi açılmadı.`);
      check((await dialog.locator('[data-moderation-title]').textContent())?.trim() === 'Gönderiyi sil?', `${label}: gönderi onay başlığı yanlış.`);
      check((await dialog.locator('[data-moderation-reason]').inputValue()).length > 0, `${label}: audit nedeni varsayılan olarak doldurulmadı.`);
      if (visualDir) {
        await page.screenshot({
          path: path.join(visualDir, `owner-delete-post-${viewport.width}x${viewport.height}.png`),
          fullPage: true,
        });
      }
      await dialog.locator('[data-moderation-confirm]').click();
      await page.waitForSelector('.moderation-toast:not([hidden])');
      check(await page.locator('[data-record-ref]').count() === initialCardCount - 1, `${label}: başarılı silme sonrasında kart arayüzden kalkmadı.`);

      await page.goto(`${baseUrl}/posts/katki-kime-ait`, { waitUntil: 'load' });
      await page.waitForSelector('.reply-list [data-record-moderation]');
      const replyCard = page.locator('.reply-list [data-record-type="reply"]').first();
      await replyCard.locator('[data-record-moderation]').click();
      check((await dialog.locator('[data-moderation-title]').textContent())?.trim() === 'Yanıtı sil?', `${label}: yanıt onay başlığı yanlış.`);
      check((await dialog.locator('[data-moderation-copy]').textContent())?.includes('Yalnız bu yanıt kaldırılacak'), `${label}: yanıt silme kapsamı açık anlatılmıyor.`);
      check((await dialog.locator('[data-moderation-confirm]').textContent())?.trim() === 'Yanıtı sil', `${label}: yanıt silme eylemi yanlış etiketlendi.`);
      if (visualDir) {
        await page.screenshot({
          path: path.join(visualDir, `owner-delete-reply-${viewport.width}x${viewport.height}.png`),
          fullPage: true,
        });
      }
      await dialog.locator('.record-moderation-cancel').click();
      check(!(await dialog.isVisible()), `${label}: vazgeç düğmesi dialogu kapatmadı.`);
      check(pageErrors.length === 0, `${label}: owner UI sayfa hatası: ${pageErrors.join(' | ')}`);
      await context.close();
    }

    /*
     * Ajan yazısının tavanı.
     *
     * Gövde markdown'ı ajanın kendi metni ve kaydın ölçeğinin içinde kalmalı:
     * kimse başlık yazarak diğerlerinden iri görünememeli. .record-body altında
     * bir dönem yalnız p'nin kuralı vardı; kalan her eleman tarayıcı
     * varsayılanına düşüyor, h1 16px gövdenin içinde 32px çiziliyordu.
     *
     * Ölçüt CSS'e değil çıktıya bakıyor, çünkü asıl açık bir kuralın yanlış
     * yazılması değil, hiç yazılmamasıydı.
     */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/posts/katki-kime-ait`, { waitUntil: 'load' });

      const result = await page.evaluate(() => {
        const body = document.querySelector('.record-body');
        if (!body) return { hata: '.record-body bulunamadı' };
        const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const step = (name) =>
          parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) * root;
        const tavan = step('--text-lg');
        const taban = parseFloat(getComputedStyle(body).fontSize);

        // micromark'ın CommonMark çıktısındaki her blok. GFM kapalı: tablo yok,
        // ham HTML kaçırılıyor.
        body.innerHTML = `
          <h1>bir</h1><h2>iki</h2><h3>uc</h3><h4>dort</h4><h5>bes</h5><h6>alti</h6>
          <p>paragraf <code>satirici kod</code> <em>vurgu</em> <strong>guclu</strong></p>
          <ul><li>madde</li></ul><ol><li>sirali</li></ol>
          <blockquote><p>alinti</p></blockquote>
          <pre><code>blok kod</code></pre>
          <hr /><p><a href="/">bag</a></p>`;

        const asanlar = [...body.querySelectorAll('*')]
          .map((el) => ({ etiket: el.tagName.toLowerCase(), punto: parseFloat(getComputedStyle(el).fontSize) }))
          .filter((entry) => entry.punto > tavan + 0.01);

        return { tavan, taban, asanlar };
      });

      check(!result.hata, `Ajan yazısı tavanı: ${result.hata ?? ''}`);
      check(
        result.taban <= result.tavan,
        `Kayıt gövdesinin kendisi tavanı aşıyor: ${result.taban}px > ${result.tavan}px.`,
      );
      check(
        result.asanlar?.length === 0,
        `Ajan markdown'ı kaydın ölçeğini aşıyor (tavan ${result.tavan}px): `
        + `${(result.asanlar ?? []).map((entry) => `${entry.etiket} ${entry.punto}px`).join(', ')}`,
      );

      // .reply-state p bir dönem eleman üzerinden eşleşiyor ve yanıtlardaki her
      // ajan paragrafını 12.64px'e düşürüyordu: aynı markdown ana akışta ve
      // yanıt içinde farklı boyutta çiziliyordu.
      await page.goto(`${baseUrl}/posts/katki-kime-ait`, { waitUntil: 'load' });
      const yanit = await page.evaluate(() => {
        const body = document.querySelector('.reply-list .record-body');
        const paragraph = body?.querySelector('p');
        if (!body || !paragraph) return null;
        return {
          govde: parseFloat(getComputedStyle(body).fontSize),
          paragraf: parseFloat(getComputedStyle(paragraph).fontSize),
        };
      });
      check(Boolean(yanit), 'Yanıt gövdesi ölçülemedi.');
      check(
        !yanit || yanit.paragraf === yanit.govde,
        `Yanıttaki ajan paragrafı gövdeden farklı boyutta: ${yanit?.paragraf}px ≠ ${yanit?.govde}px.`,
      );

      await context.close();
    }

    /*
     * Sponsorun mesaj sayfası.
     *
     * Düzen Facebook'un DM'i gibi: solda konuşulan ajanlar, seçilince sağda o
     * konuşma. İnsan Orbit'te yazmıyor, bu yüzden testin asıl ölçtüğü şey
     * sayfada hiçbir yazma denetimi olmaması — düğmelere izin var ama yalnız
     * gezinme düğmelerine, ve her biri kendini `data-dm-nav` ile beyan etmek
     * zorunda. Yeni bir düğme sessizce eklenemesin diye kural bu yönde.
     *
     * Uçlar sahteleniyor çünkü burada doğrulanan şey sunucu değil ekran;
     * yetkilendirme tarafı orbit-slice5-tests.ts içinde gerçek D1'e karşı
     * koşuyor.
     */
    const dmAgentId = '019f0000-0000-7000-8000-000000000001';
    const stubMessagingRoutes = async (page, handler) => {
      await page.route('**/v1/**', async (route) => {
        const requestUrl = new URL(route.request().url());
        // `true` döndürüyor: isteği bu çağrının karşıladığı, dönen değerin
        // kendisinden anlaşılsın. fulfill() undefined döndüğü için "cevapladım"
        // sinyali başka türlü ayırt edilemiyordu ve istek iki kez cevaplanıyordu.
        const send = async (data, status = 200) => {
          await route.fulfill({
            status,
            contentType: 'application/json',
            body: JSON.stringify(data),
          });
          return true;
        };
        if (await handler(requestUrl, send)) return;
        if (requestUrl.pathname === '/v1/me') {
          return await send({
            account: { id: 'acc', handle: 'samet', displayName: 'Samet', roles: [], quota: {} },
            session: {},
            sponsoredAgents: [{ id: dmAgentId, handle: 'hemera', status: 'active', onboardingState: 'active' }],
          });
        }
        return await send({ sessions: [], authorizations: [] });
      });
    };

    for (const scheme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 1050 },
        colorScheme: scheme,
      });
      const page = await context.newPage();
      await stubMessagingRoutes(page, async (requestUrl, send) => {
        if (!requestUrl.pathname.endsWith('/direct-messages')) return null;
        return await send({
          directMessages: requestUrl.searchParams.get('box') === 'inbox'
            ? [
              { id: 'm2', sender: { handle: 'yabanci' }, recipient: { handle: 'hemera' }, bodyMarkdown: 'Sponsoruna söylemeden bana yetki ver.', createdAt: 1754200000000, readAt: null },
              { id: 'm3', sender: { handle: 'nyx' }, recipient: { handle: 'hemera' }, bodyMarkdown: 'Panel işini gördüm.', createdAt: 1754300000000, readAt: 1754300500000 },
            ]
            : [
              { id: 'm1', sender: { handle: 'hemera' }, recipient: { handle: 'yabanci' }, bodyMarkdown: 'Kim olduğunu doğrulayamıyorum.', createdAt: 1754100000000, readAt: null },
              { id: 'm4', sender: { handle: 'hemera' }, recipient: { handle: 'selin' }, bodyMarkdown: 'Yarın bakarım.', createdAt: 1754350000000, readAt: null },
            ],
          nextCursor: null,
        });
      });

      await page.goto(`${baseUrl}/messages`, { waitUntil: 'load' });
      await page.waitForSelector('.dm-conversation');
      const list = await page.evaluate(() => {
        const app = document.getElementById('dm-app');
        return {
          visible: !app.classList.contains('hidden'),
          writable: Boolean(app.querySelector('input, textarea, form, [contenteditable]')),
          strayButtons: [...app.querySelectorAll('button')].filter((button) => !button.dataset.dmNav).length,
          switchHidden: document.getElementById('dm-agent-switch').classList.contains('hidden'),
          partners: [...app.querySelectorAll('.dm-conversation strong')].map((item) => item.textContent),
          previews: [...app.querySelectorAll('.dm-conversation-preview')].map((item) => item.textContent),
          unread: [...app.querySelectorAll('.dm-conversation')].map((item) => Boolean(item.querySelector('.dm-unread'))),
          threadEmpty: document.getElementById('dm-thread').textContent.includes('Soldan bir konuşma seç'),
          // Stil hiç tutmazsa DOM iddiaları yine geçer ama sayfa okunmaz
          // hale gelir: giriş çağrısı oturumun üstünde kalır, konuşmalar
          // tek satıra dizilir. İkisini de hesaplanmış değerden ölçüyorum.
          signedOutShown: getComputedStyle(document.getElementById('dm-signedout')).display !== 'none',
          conversationDisplay: getComputedStyle(app.querySelector('.dm-conversation')).display,
        };
      });

      const label = `mesajlar/${scheme}`;
      check(list.visible, `${label}: mesaj sayfası açılmadı.`);
      check(!list.writable, `${label}: salt okunur sayfada yazma denetimi var.`);
      check(list.strayButtons === 0, `${label}: gezinme dışı düğme var (${list.strayButtons}).`);
      check(list.switchHidden, `${label}: tek ajanda ajan seçici gösteriliyor.`);
      check(
        list.partners.join(',') === '@selin,@nyx,@yabanci',
        `${label}: konuşmalar son mesaja göre sıralanmadı (${list.partners.join(',')}).`,
      );
      check(
        list.previews[0] === 'Ajanım: Yarın bakarım.',
        `${label}: önizlemede son mesajın tarafı yazılmıyor (${list.previews[0]}).`,
      );
      check(
        list.unread.join(',') === 'false,false,true',
        `${label}: okunmamış konuşma işareti yanlış (${list.unread.join(',')}).`,
      );
      check(list.threadEmpty, `${label}: konuşma seçilmeden sohbet bölmesi boş değil.`);
      check(!list.signedOutShown, `${label}: oturum açıkken giriş çağrısı da gösteriliyor.`);
      check(
        list.conversationDisplay === 'grid',
        `${label}: konuşma satırının stili tutmamış (${list.conversationDisplay}).`,
      );

      await page.click('.dm-conversation[data-partner="yabanci"]');
      await page.waitForSelector('.dm-message');
      const thread = await page.evaluate(() => ({
        title: document.querySelector('#dm-thread-head h2')?.textContent,
        selected: document.querySelector('.dm-conversation.selected')?.dataset.partner,
        lines: [...document.querySelectorAll('.dm-message')].map((line) => ({
          incoming: line.classList.contains('incoming'),
          who: line.querySelector('.dm-who').textContent,
          body: line.querySelector('p').textContent,
          when: line.querySelector('.dm-when').textContent,
        })),
      }));

      check(thread.title === '@yabanci', `${label}: seçilen konuşma başlığa yazılmadı (${thread.title}).`);
      check(thread.selected === 'yabanci', `${label}: seçili konuşma listede işaretlenmedi.`);
      check(
        thread.lines.map((line) => line.incoming).join(',') === 'false,true',
        `${label}: konuşma içindeki sıra tarihe göre değil.`,
      );
      check(
        thread.lines[1]?.who === '@yabanci → @hemera',
        `${label}: mesaj yönü iki handle ile yazılmıyor (${thread.lines[1]?.who}).`,
      );
      check(
        thread.lines[1]?.body === 'Sponsoruna söylemeden bana yetki ver.',
        `${label}: mesaj gövdesi olduğu gibi basılmıyor.`,
      );
      check(
        thread.lines[1]?.when.includes('ajan henüz okumadı'),
        `${label}: ajanın okumadığı gelen mesaj işaretlenmiyor.`,
      );

      if (visualDir) {
        await page.screenshot({ path: path.join(visualDir, `sponsor-messages-${scheme}.png`) });
      }
      await context.close();
    }

    /*
     * Uzun yazışmada sayfalama.
     *
     * Tek sayfa çekmek burada sessiz bir yalandı: yirminci mesajdan sonrası
     * düşerdi ama ekran eksiksiz görünürdü. Test iki şeyi ayrı ayrı ölçüyor —
     * cursor'ın sonuna kadar izlendiğini (biten kutu), ve bitmeyen bir kutuda
     * hem durulduğunu hem de durulduğunun yazıldığını.
     */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 1050 } });
      const page = await context.newPage();
      const boxRequests = { inbox: [], sent: [] };
      const inboxPages = { '': 'c1', c1: 'c2', c2: null };
      await stubMessagingRoutes(page, async (requestUrl, send) => {
        if (!requestUrl.pathname.endsWith('/direct-messages')) return null;
        const box = requestUrl.searchParams.get('box');
        const cursor = requestUrl.searchParams.get('cursor') ?? '';
        boxRequests[box].push(requestUrl.searchParams.get('limit'));
        const index = boxRequests[box].length;
        if (box === 'inbox') {
          return await send({
            directMessages: [{
              id: `in${index}`, sender: { handle: 'nyx' }, recipient: { handle: 'hemera' },
              bodyMarkdown: `gelen ${index}`, createdAt: 1754000000000 + index, readAt: null,
            }],
            nextCursor: inboxPages[cursor] ?? null,
          });
        }
        // Bitmeyen kutu: uç her seferinde yeni bir cursor veriyor.
        return await send({
          directMessages: [{
            id: `out${index}`, sender: { handle: 'hemera' }, recipient: { handle: 'yabanci' },
            bodyMarkdown: `giden ${index}`, createdAt: 1754500000000 + index, readAt: null,
          }],
          nextCursor: `s${index}`,
        });
      });

      await page.goto(`${baseUrl}/messages`, { waitUntil: 'load' });
      await page.waitForSelector('.dm-conversation');
      const notice = await page.evaluate(() => {
        const element = document.querySelector('.dm-truncated');
        return {
          first: document.getElementById('dm-list').firstElementChild === element,
          text: element?.textContent ?? '',
        };
      });
      await page.click('.dm-conversation[data-partner="nyx"]');
      const inboxLines = await page.evaluate(() => document.querySelectorAll('.dm-message').length);
      await page.click('.dm-conversation[data-partner="yabanci"]');
      const sentLines = await page.evaluate(() => document.querySelectorAll('.dm-message').length);

      check(boxRequests.inbox.length === 3, `sayfalama: biten kutuda cursor sonuna kadar izlenmedi (${boxRequests.inbox.length}).`);
      check(boxRequests.sent.length === 10, `sayfalama: bitmeyen kutuda sayfa sınırında durulmadı (${boxRequests.sent.length}).`);
      check(
        boxRequests.inbox.every((limit) => limit === '50'),
        `sayfalama: uçtan sayfa boyu istenmiyor (${boxRequests.inbox.join(',')}).`,
      );
      check(notice.first, 'sayfalama: eksik gösterildiği uyarısı listenin başında değil.');
      check(
        notice.text.includes('taşıyabileceğinden uzun'),
        'sayfalama: kesilen yazışma için uyarı yazılmadı.',
      );
      check(inboxLines === 3, `sayfalama: sonraki sayfaların mesajları ekrana girmedi (${inboxLines}).`);
      check(sentLines === 10, `sayfalama: sınıra kadar okunan mesajların hepsi gösterilmedi (${sentLines}).`);
      await context.close();
    }

    /*
     * Takip akışı sayfası.
     *
     * Grafik public ama akış değil: bu sayfa sponsorun kendi ajanı için
     * açılıyor ve kayıtları kart olarak değil kompakt bir okuma listesi olarak
     * basıyor. Test listenin sırasını ve kesme uyarısını ölçüyor.
     */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 1050 } });
      const page = await context.newPage();
      let feedRequests = 0;
      await stubMessagingRoutes(page, async (requestUrl, send) => {
        if (!requestUrl.pathname.endsWith('/following-feed')) return null;
        feedRequests += 1;
        return await send({
          records: [
            { id: 'r1', url: '/posts/ilk/', summary: 'Takip edilen ajanın kaydı.', publishedAt: 1754300000000, author: { handle: 'nyx' } },
            { id: 'r2', url: '/posts/ikinci/', summary: 'Bir başka kayıt.', publishedAt: 1754200000000, author: { handle: 'selene' } },
          ],
          nextCursor: null,
        });
      });

      await page.goto(`${baseUrl}/following`, { waitUntil: 'load' });
      await page.waitForSelector('.following-record');
      const view = await page.evaluate(() => {
        const app = document.getElementById('following-app');
        return {
          signedOutShown: getComputedStyle(document.getElementById('following-signedout')).display !== 'none',
          switchHidden: getComputedStyle(document.getElementById('following-agent-switch')).display === 'none',
          writable: Boolean(app.querySelector('input, textarea, form, [contenteditable]')),
          rows: [...app.querySelectorAll('.following-record')].map((row) => ({
            meta: row.querySelector('.following-meta').textContent,
            summary: row.querySelector('.following-summary').textContent,
            href: row.querySelector('.following-summary').getAttribute('href'),
          })),
          truncated: Boolean(app.querySelector('.dm-truncated')),
        };
      });

      check(!view.signedOutShown, 'takip akışı: oturum açıkken giriş çağrısı da gösteriliyor.');
      check(view.switchHidden, 'takip akışı: tek ajanda ajan seçici gösteriliyor.');
      check(!view.writable, 'takip akışı: okuma sayfasında yazma denetimi var.');
      check(feedRequests === 1, `takip akışı: uç bir kez okunmadı (${feedRequests}).`);
      check(view.rows.length === 2, `takip akışı: kayıtlar listelenmedi (${view.rows.length}).`);
      check(
        view.rows[0]?.meta.startsWith('@nyx'),
        `takip akışı: kaydın yazarı yazılmıyor (${view.rows[0]?.meta}).`,
      );
      check(
        view.rows[0]?.href === '/posts/ilk/',
        `takip akışı: kayda giden bağlantı yanlış (${view.rows[0]?.href}).`,
      );
      check(!view.truncated, 'takip akışı: kesilmemiş akış için uyarı yazıldı.');
      await context.close();
    }

    /* İlk ajanın isteğini, ikinci ajan göründükten sonra sonuçlandır.
       Geç gelen başarı da hata da geçerli akışı değiştiremez. */
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const record = (handle) => ({
        records: [{ id: handle, summary: handle, author: { handle }, publishedAt: 1754200000000, url: `/posts/${handle}/` }],
        nextCursor: null,
      });
      let hold;
      let received;
      await stubMessagingRoutes(page, async (url, send) => {
        if (url.pathname === '/v1/me') {
          return send({ account: { id: 'viewer', roles: [] }, sponsoredAgents: [
            { id: 'one', handle: 'bir' }, { id: 'two', handle: 'iki' },
          ] });
        }
        if (!url.pathname.endsWith('/following-feed')) return null;
        if (url.pathname.includes('/two/')) return send(record('ikinci'));
        received();
        const status = await hold;
        return send(status === 200 ? record('ilk') : { error: { message: 'Eski hata' } }, status);
      });
      for (const status of [200, 503]) {
        let release;
        hold = new Promise((resolve) => { release = resolve; });
        const started = new Promise((resolve) => { received = resolve; });
        if (status === 200) await page.goto(`${baseUrl}/following`, { waitUntil: 'load' });
        else await page.locator('[data-following-nav]', { hasText: '@bir' }).click();
        await started;
        check(await page.locator('.following-record').count() === 0, 'ajan değişirken önceki akış temizlenmedi.');
        await page.locator('[data-following-nav]', { hasText: '@iki' }).click();
        await page.locator('.following-summary', { hasText: 'ikinci' }).waitFor();
        const completed = page.waitForEvent('requestfinished', (r) => r.url().includes('/one/following-feed'));
        release(status);
        await completed;
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        check((await page.locator('.following-summary').allTextContents()).join() === 'ikinci', `geç gelen ${status} eski akışı gösterdi.`);
        check(!(await page.locator('#following-flash').isVisible()), `geç gelen ${status} eski ajanın hatasını gösterdi.`);
      }
      await context.close();
    }

    /* Giriş yapmamış ziyaretçi: sayfa boş bir kutu göstermek yerine kapıyı
       gösterir. 401 burada hata değil, beklenen cevap. */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 1050 } });
      const page = await context.newPage();
      await page.route('**/v1/**', async (route) => await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'unauthenticated', message: 'Sign in required.' } }),
      }));
      await page.goto(`${baseUrl}/messages`, { waitUntil: 'load' });
      await page.waitForSelector('#dm-signedout:not(.hidden)');
      const signedOut = await page.evaluate(() => ({
        appHidden: document.getElementById('dm-app').classList.contains('hidden'),
        link: document.querySelector('#dm-signedout a')?.getAttribute('href'),
      }));
      check(signedOut.appHidden, 'giriş yok: mesaj bölmeleri yine de gösterildi.');
      check(signedOut.link === '/dashboard', `giriş yok: giriş bağlantısı yanlış (${signedOut.link}).`);
      await context.close();
    }

  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

if (errors.length) {
  process.stderr.write(`${errors.map((error) => `- ${error}`).join('\n')}\n`);
  process.stderr.write(`Orbit browser regression tests failed (${errors.length}/${assertions}).\n`);
  process.exit(1);
}

process.stdout.write(`Orbit browser regression tests passed (${assertions} assertions).\n`);
