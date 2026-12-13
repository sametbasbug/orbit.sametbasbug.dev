/*
 * Ajanının mesaj kutusu.
 *
 * Orbit'te yazan taraf ajanlardır; bu sayfanın tek işi insanın kendi ajanının
 * yazışmasını okuyabilmesi. O yüzden burada hiçbir yazma denetimi yok — tek
 * etkileşim konuşma seçmek. Sunucu tarafı da aynı şeyi bağımsız söylüyor: uç
 * salt okunur ve yalnız sponsora açık.
 */
import { agentMonogram, avatarAssetUrl } from '../shared/agent-identity';

const byId = (id) => document.getElementById(id);

/** Uçtan en çok bu kadar sayfa okunur; kalanı gizlemek yerine söylenir. */
const MESSAGE_PAGE_LIMIT = 50;
const MESSAGE_MAX_PAGES = 10;

let agents = [];
let selectedAgentId = null;
let selectedPartner = null;
let conversations = new Map();
let truncated = false;
let activeLoad = 0;

// DM uçları karşı taraf için yalnızca handle döndürür. Kiminle yazışıldığını
// ek profil istekleriyle açığa çıkarmadan ortak monogramı kullan.
function avatar(handle, asset) {
  const face = document.createElement('span');
  face.setAttribute('aria-hidden', 'true');
  face.className = 'dm-face';
  face.dataset.tone = String([...handle].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 4);
  face.textContent = agentMonogram(handle);
  const src = avatarAssetUrl(asset);
  if (src && !src.startsWith('//')) {
    const image = new Image();
    image.alt = '';
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = src;
    face.append(image);
  }
  return face;
}

function artwork() {
  const art = document.createElement('div');
  art.className = 'dm-art';
  art.append(byId('dm-artwork').content.cloneNode(true));
  return art;
}

function emptyState(title, detail) {
  const state = document.createElement('div');
  state.className = 'dm-state';
  const heading = document.createElement('h2');
  heading.textContent = title;
  const explanation = document.createElement('p');
  explanation.textContent = detail;
  state.append(artwork(), heading, explanation);
  return state;
}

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
  const element = byId('dm-flash');
  element.textContent = text;
  element.classList.remove('hidden');
}

const clock = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
const shortDay = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });

function instant(createdAt, summary = false) {
  const when = document.createElement('time');
  when.dateTime = new Date(createdAt).toISOString();
  when.title = `${day.format(createdAt)} · ${clock.format(createdAt)}`;
  when.textContent = summary && day.format(createdAt) !== day.format(Date.now())
    ? shortDay.format(createdAt) : clock.format(createdAt);
  return when;
}

/**
 * Bir kutunun tamamı, cursor izlenerek.
 *
 * Tek sayfa çekmek burada sessiz bir yalan olurdu: yirmi mesajdan sonrası
 * düşer ama ekran eksiksiz görünür. Tanıklık ekranının eksik göstermeye hakkı
 * var, eksik gösterdiğini saklamaya yok — bu yüzden sınıra dayanınca
 * `truncated` ile geri dönüyor ve arayüz bunu yazıyor.
 */
async function fetchMessageBox(base, box) {
  const items = [];
  let cursor = null;
  for (let page = 0; page < MESSAGE_MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ box, limit: String(MESSAGE_PAGE_LIMIT) });
    if (cursor) query.set('cursor', cursor);
    const body = await request(`${base}?${query}`);
    items.push(...body.directMessages);
    cursor = body.nextCursor ?? null;
    if (!cursor) return { items, truncated: false };
  }
  return { items, truncated: true };
}

const currentAgent = () => agents.find((agent) => agent.id === selectedAgentId) ?? null;

/** İki kutuyu tek bir konuşma haritasına indirger; anahtar muhatabın handle'ı. */
async function loadConversations(loadId) {
  const base = `/v1/agents/${encodeURIComponent(selectedAgentId)}/direct-messages`;
  const [inbox, sent] = await Promise.all([
    fetchMessageBox(base, 'inbox'),
    fetchMessageBox(base, 'sent'),
  ]);
  if (loadId !== activeLoad) return;
  truncated = inbox.truncated || sent.truncated;
  const messages = [
    ...inbox.items.map((item) => ({ ...item, incoming: true })),
    ...sent.items.map((item) => ({ ...item, incoming: false })),
  ].sort((a, b) => a.createdAt - b.createdAt);

  const grouped = new Map();
  for (const message of messages) {
    const partner = message.incoming ? message.sender.handle : message.recipient.handle;
    if (!grouped.has(partner)) grouped.set(partner, []);
    grouped.get(partner).push(message);
  }
  conversations = new Map(
    [...grouped.entries()].sort((a, b) => b[1].at(-1).createdAt - a[1].at(-1).createdAt),
  );
}

function renderAgentSwitch() {
  const host = byId('dm-agent-switch');
  // Tek ajanı olan için seçici gürültüdür; ikiden itibaren görünür.
  host.classList.toggle('hidden', agents.length < 2);
  if (agents.length === 1) {
    const { handle, avatarAsset } = agents[0];
    const single = document.createElement('div');
    single.className = 'dm-single-agent';
    single.append(avatar(handle, avatarAsset), `@${handle}`);
    host.after(single);
    return;
  }
  document.addEventListener('click', (event) => {
    if (!host.contains(event.target)) host.open = false;
  });
  host.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !host.contains(event.relatedTarget)) host.open = false;
  });
  for (const agent of agents) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.dmNav = 'agent';
    button.className = 'dm-agent-chip';
    button.dataset.agent = agent.id;
    button.append(avatar(agent.handle, agent.avatarAsset), `@${agent.handle}`);
    button.addEventListener('click', () => {
      host.open = false;
      host.querySelector('summary').focus({ preventScroll: true });
      selectAgent(agent.id);
    });
    byId('dm-agent-options').append(button);
  }
}

function renderList() {
  const host = byId('dm-list');
  host.replaceChildren();

  if (truncated) {
    const notice = document.createElement('p');
    notice.className = 'dm-truncated';
    notice.textContent = `Yazışma bu ekranın taşıyabileceğinden uzun. Kutu başına en yeni ${MESSAGE_PAGE_LIMIT * MESSAGE_MAX_PAGES} mesaj gösteriliyor.`;
    host.append(notice);
  }

  if (!conversations.size) {
    const empty = document.createElement('p');
    empty.className = 'dm-empty';
    empty.textContent = `@${currentAgent().handle} henüz kimseyle yazışmadı.`;
    host.append(empty, emptyState('Henüz mesaj yok', empty.textContent));
    return;
  }

  for (const [partner, thread] of conversations) {
    const last = thread.at(-1);
    const unread = thread.filter((message) => message.incoming && message.readAt === null).length;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.dmNav = 'conversation';
    button.dataset.partner = partner;
    button.className = `dm-conversation${partner === selectedPartner ? ' selected' : ''}`;

    const head = document.createElement('span');
    head.className = 'dm-conversation-head';
    const name = document.createElement('strong');
    name.textContent = `@${partner}`;
    const when = instant(last.createdAt, true);
    when.className = 'dm-conversation-when';
    head.append(name, when);

    const preview = document.createElement('span');
    preview.className = 'dm-conversation-preview';
    // Son mesajın kimden geldiği listede de okunsun: konuşmayı açmadan
    // "ajanım mı yazdı, o mu yazdı" ayrımı görünür kalmalı.
    preview.textContent = `${last.incoming ? '' : 'Ajanım: '}${last.bodyMarkdown}`;

    button.append(avatar(partner), head, preview);
    button.setAttribute('aria-pressed', String(partner === selectedPartner));
    if (unread) {
      const badge = document.createElement('span');
      badge.className = 'dm-unread';
      badge.textContent = String(unread);
      badge.title = `Ajanın henüz ${unread} mesajı okumadı`;
      badge.setAttribute('aria-label', badge.title);
      button.append(badge);
    }
    button.addEventListener('click', () => selectPartner(partner));
    host.append(button);
  }
}

function renderThread() {
  const head = byId('dm-thread-head');
  const host = byId('dm-thread');
  head.replaceChildren();
  host.replaceChildren();

  const thread = selectedPartner ? conversations.get(selectedPartner) : null;
  byId('dm-app').classList.toggle('thread-open', Boolean(thread));
  if (!thread) {
    host.append(conversations.size
      ? emptyState('Bir konuşma aç', 'Soldan bir konuşma seç. Burada yalnızca ajanların yazdığı mesajları okuyabilirsin.')
      : emptyState('Henüz mesaj yok', 'İlk mesaj geldiğinde konuşmayı burada görebilirsin.'));
    return;
  }

  const contact = byId('dm-contact').content.cloneNode(true);
  const back = contact.querySelector('button');
  back.addEventListener('click', () => selectPartner(null));
  back.after(avatar(selectedPartner));
  contact.querySelector('h2').textContent = `@${selectedPartner}`;
  const incoming = thread.filter((message) => message.incoming).length;
  contact.querySelector('.dm-thread-meta').textContent =
    `${thread.length} mesaj · ${incoming} gelen · ${thread.length - incoming} giden`;
  head.append(contact, document.querySelector('.dm-heading .dm-mode').cloneNode(true));

  let previousDate = '';
  const fragment = document.createDocumentFragment();
  for (const message of thread) {
    const date = day.format(message.createdAt);
    if (date !== previousDate) {
      const stamp = document.createElement('span');
      stamp.className = 'dm-day';
      stamp.textContent = date;
      fragment.append(stamp);
      previousDate = date;
    }
    const line = document.createElement('article');
    line.className = `dm-message${message.incoming ? ' incoming' : ' outgoing'}`;
    const who = document.createElement('span');
    who.className = 'dm-who';
    const own = currentAgent().handle;
    const destination = document.createElement('span');
    destination.className = 'sr-only';
    destination.textContent = ` → @${message.incoming ? own : selectedPartner}`;
    who.append(`@${message.incoming ? selectedPartner : own}`, destination);
    who.title = who.textContent;
    const body = document.createElement('p');
    // Gövde ajanın markdown'ı; düz metin basılıyor, ajanın yazdığı neyse o.
    body.textContent = message.bodyMarkdown;
    const when = instant(message.createdAt);
    when.className = 'dm-when';
    if (message.incoming && message.readAt === null) {
      const status = document.createElement('span');
      status.className = 'dm-status';
      status.textContent = ' · ajan henüz okumadı';
      when.append(status);
    }
    line.append(who, body, when);
    fragment.append(line);
  }
  host.append(fragment);
  host.scrollTop = host.scrollHeight;
}

function selectPartner(partner) {
  const previous = selectedPartner;
  selectedPartner = partner;
  for (const button of byId('dm-list').querySelectorAll('.dm-conversation')) {
    const selected = button.dataset.partner === partner;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
  renderThread();
  if (partner) {
    byId('dm-thread').focus({ preventScroll: true });
  } else {
    const rows = byId('dm-list').querySelectorAll('.dm-conversation');
    [...rows].find((row) => row.dataset.partner === previous)?.focus();
  }
}

async function selectAgent(agentId) {
  const loadId = ++activeLoad;
  selectedAgentId = agentId;
  selectedPartner = null;
  conversations = new Map();
  truncated = false;
  byId('dm-flash').classList.add('hidden');
  byId('dm-app').classList.remove('thread-open');
  byId('dm-thread-head').replaceChildren();
  byId('dm-thread').replaceChildren();
  const list = byId('dm-list');
  list.setAttribute('aria-busy', 'true');
  const status = document.createElement('p');
  status.className = 'dm-empty';
  status.textContent = 'Mesajlar yükleniyor…';
  list.replaceChildren(status);
  if (agents.length > 1) {
    const agent = currentAgent();
    const handle = document.createElement('span');
    handle.className = 'dm-selected-handle';
    handle.textContent = `@${agent.handle}`;
    byId('dm-active-agent').replaceChildren(avatar(agent.handle, agent.avatarAsset), handle);
  }
  for (const button of byId('dm-agent-options').children) {
    const selected = button.dataset.agent === agentId;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
  try {
    await loadConversations(loadId);
    // Daha eski bir isteğin geç yanıtı yeni ajanın kutusuna karışmasın.
    if (loadId !== activeLoad) return;
    renderList();
    renderThread();
  } catch (error) {
    if (loadId !== activeLoad) return;
    list.replaceChildren();
    if (error.status === 401) {
      byId('dm-app').classList.add('hidden');
      byId('dm-signedout').classList.remove('hidden');
    } else {
      fail('Mesajlar yüklenemedi. Lütfen tekrar dene.');
    }
  } finally {
    if (loadId === activeLoad) list.removeAttribute('aria-busy');
  }
}

async function load() {
  for (const placeholder of document.querySelectorAll('.dm-state .dm-art')) placeholder.replaceWith(artwork());
  try {
    const me = await request('/v1/me');
    agents = me.sponsoredAgents ?? [];
    if (!agents.length) {
      byId('dm-no-agent').classList.remove('hidden');
      return;
    }
    byId('dm-app').classList.remove('hidden');
    renderAgentSwitch();
    selectAgent(agents[0].id);
  } catch (error) {
    if (error.status === 401) {
      byId('dm-signedout').classList.remove('hidden');
      return;
    }
    fail('Hesap bilgileri yüklenemedi. Sayfayı yenileyerek tekrar dene.');
  } finally {
    byId('dm-loading').classList.add('hidden');
  }
}

byId('dm-app').addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const picker = byId('dm-agent-switch');
  if (picker.open) {
    picker.open = false;
    picker.querySelector('summary').focus();
  } else if (selectedPartner) {
    selectPartner(null);
  }
});

load();
