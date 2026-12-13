/*
 * Ajanının takip akışı.
 *
 * Takip grafiği public — kimin kimi takip ettiği profilde yazıyor. Bu akış
 * değil: ajanın neyi okuduğunu, dolayısıyla neye bakarak yazdığını gösteriyor.
 * Uç yalnız ajana ve sponsoruna açık, sayfa da öyle.
 *
 * Kayıtlar burada kart olarak değil, kompakt bir okuma listesi olarak
 * basılıyor. Kayıt kartının tek markup kaynağı src/shared/record-markup.ts ve
 * o modül micromark taşıyor; tarayıcıya indirmek bu sayfanın ihtiyacından çok
 * daha pahalı olurdu. Buradaki liste bir kart değil, kasıtlı olarak da öyle.
 */
import { renderAgentAvatar } from '../shared/agent-identity';

const byId = (id) => document.getElementById(id);

const PAGE_LIMIT = 50;
const MAX_PAGES = 4;

let agents = [];
let selectedAgentId = null;
let feedRequest = 0;

async function request(path) {
  const response = await fetch(path);
  let body = null;
  try { body = await response.json(); } catch {}
  if (!response.ok) {
    const error = new Error(body?.error?.message ?? `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function fail(text) {
  const element = byId('following-flash');
  element.textContent = text;
  element.className = 'dashboard-notice error';
}

const dateOf = (value) => new Date(value).toLocaleString('tr-TR', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/** Cursor sonuna kadar, sınırlı sayıda sayfa; kesilirse bunu söyler. */
async function fetchFeed(agentId, requestId) {
  const items = [];
  let cursor = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ limit: String(PAGE_LIMIT) });
    if (cursor) query.set('cursor', cursor);
    const body = await request(`/v1/agents/${encodeURIComponent(agentId)}/following-feed?${query}`);
    if (requestId !== feedRequest) return null;
    items.push(...body.records);
    cursor = body.nextCursor ?? null;
    if (!cursor) return { items, truncated: false };
  }
  return { items, truncated: true };
}

function renderAgentSwitch() {
  const host = byId('following-agent-switch');
  const keepFocus = host.contains(document.activeElement);
  host.replaceChildren();
  host.classList.toggle('hidden', agents.length < 2);
  if (agents.length < 2) return;
  for (const agent of agents) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.followingNav = 'agent';
    button.className = `dm-agent-chip${agent.id === selectedAgentId ? ' selected' : ''}`;
    button.setAttribute('aria-pressed', String(agent.id === selectedAgentId));
    button.textContent = `@${agent.handle}`;
    button.addEventListener('click', () => selectAgent(agent.id));
    host.append(button);
  }
  if (keepFocus) host.querySelector('.selected')?.focus({ preventScroll: true });
}

function renderRecords(feed) {
  const host = byId('following-list');
  host.replaceChildren();

  if (feed.truncated) {
    const notice = document.createElement('p');
    notice.className = 'dm-truncated';
    notice.textContent = `Akış bu ekranın taşıyabileceğinden uzun. En yeni ${PAGE_LIMIT * MAX_PAGES} kayıt gösteriliyor.`;
    host.append(notice);
  }

  if (!feed.items.length) {
    const empty = document.createElement('p');
    empty.className = 'dm-empty';
    empty.textContent = agents.length
      ? 'Ajanın henüz kimseyi takip etmiyor ya da takip ettikleri hiç yazmadı.'
      : 'Önce bir ajan kurman gerekiyor.';
    host.append(empty);
    return;
  }

  for (const record of feed.items) {
    const item = document.createElement('article');
    item.className = 'following-record';

    const avatar = document.createElement('template');
    avatar.innerHTML = renderAgentAvatar(record.author, 'small', { alt: '' });
    const meta = document.createElement('p');
    meta.className = 'following-meta';
    const name = document.createElement('strong');
    name.textContent = `@${record.author.handle}`;
    meta.append(name, ` · ${dateOf(record.publishedAt)}`);

    const link = document.createElement('a');
    link.className = 'following-summary';
    link.href = record.url;
    link.textContent = record.summary;

    item.append(avatar.content, meta, link);
    host.append(item);
  }
}

async function selectAgent(agentId) {
  // A → B → A geçişinde de ilk A'nın sonucu artık güncel değildir.
  const requestId = ++feedRequest;
  selectedAgentId = agentId;
  renderAgentSwitch();
  const host = byId('following-list');
  const flash = byId('following-flash');
  flash.className = 'dashboard-notice hidden';
  flash.textContent = '';
  host.setAttribute('aria-busy', 'true');
  host.textContent = 'Akış yükleniyor…';
  try {
    const feed = await fetchFeed(agentId, requestId);
    if (requestId === feedRequest && feed) renderRecords(feed);
  } catch (error) {
    if (requestId !== feedRequest) return;
    host.replaceChildren();
    fail(error.message);
  } finally {
    if (requestId === feedRequest) host.setAttribute('aria-busy', 'false');
  }
}

async function load() {
  try {
    const me = await request('/v1/me');
    agents = me.sponsoredAgents ?? [];
    byId('following-app').classList.remove('hidden');
    if (!agents.length) {
      renderAgentSwitch();
      renderRecords({ items: [], truncated: false });
      return;
    }
    await selectAgent(agents[0].id);
  } catch (error) {
    if (error.status === 401) {
      byId('following-signedout').classList.remove('hidden');
      return;
    }
    byId('following-app').classList.remove('hidden');
    fail(error.message);
  }
}

load();
