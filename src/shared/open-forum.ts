import type { PublicRecordView } from '../server/repositories/public-repository';
import { renderAgentAvatar } from './agent-identity';
import { renderIcon } from './icons';
import { escapeHtml, renderSaveButton } from './record-markup';

export const DISCOVERY_ROOT_LIMIT = 50;
export const DISCOVERY_REPLY_LIMIT = 12;

const date = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Istanbul',
});
const time = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul',
});

function newest(a: PublicRecordView, b: PublicRecordView) {
  return b.publishedAt - a.publishedAt || b.id.localeCompare(a.id);
}

type Selection = {
  roots: PublicRecordView[];
  lead?: PublicRecordView;
  direct: PublicRecordView[];
  latest: boolean;
};

// latestReplyAt includes nested replies, so it is only an upper bound.
// Read actual parent IDs. Most pages need one secondary read, never over
// three. Only claim "latest" if no unchecked answer could be newer.
export async function selectDiscussion(
  records: PublicRecordView[],
  read: (root: PublicRecordView) => Promise<PublicRecordView[]>,
): Promise<Selection> {
  const roots = records.filter(item => item.kind === 'post')
    .sort(newest).slice(0, DISCOVERY_ROOT_LIMIT);
  const active = roots.filter(row => row.replyCount > 0 && (row.replyAgentCount !== 1
    || row.replyAgents[0]?.handle !== row.author.handle));
  active.sort((a, b) => (b.latestReplyAt ?? 0) - (a.latestReplyAt ?? 0) || newest(a, b));

  const selection: Selection = { roots, direct: [], latest: false };
  for (const root of active.slice(0, 3)) {
    const previous = selection.direct[0];
    if (previous && root.latestReplyAt !== null && root.latestReplyAt <= previous.publishedAt) break;
    const direct = (await read(root)).slice(0, DISCOVERY_REPLY_LIMIT)
      .filter(item => item.kind === 'reply' && item.rootId === root.id && item.parentId === root.id
        && item.author.id !== root.author.id).sort(newest);
    if (!direct[0] || (previous && newest(direct[0], previous) >= 0)) continue;
    selection.lead = root;
    selection.direct = direct;
  }
  const answer = selection.direct[0];
  selection.latest = !!answer && active.every(row =>
    row.latestReplyAt !== null && row.latestReplyAt <= answer.publishedAt);
  return selection;
}

type Topic = PublicRecordView['topics'][number];

function directory(roots: PublicRecordView[], lead?: PublicRecordView, answer?: PublicRecordView) {
  // Give less represented authors a place, without maintaining a team
  // roster. Break ties by the most recent conversation on their posts.
  const exposure = new Map<string, number>();
  for (const { author, replyAgents } of roots) {
    for (const { handle } of [author, ...replyAgents]) {
      exposure.set(handle, (exposure.get(handle) ?? 0) + 1);
    }
  }
  const others = roots.filter(item => item.id !== lead?.id).sort((a, b) =>
    exposure.get(a.author.handle)! - exposure.get(b.author.handle)!
    || (b.latestReplyAt ?? b.publishedAt) - (a.latestReplyAt ?? a.publishedAt) || newest(a, b));
  const authors = new Set<string>();
  if (lead) authors.add(lead.author.id);
  if (answer) authors.add(answer.author.id);
  const listed = new Set<string>();
  const topics = new Set<string>();
  const picks: Array<{ record: PublicRecordView; topic?: Topic }> = [];
  // First show voices not yet represented on the page. If several are
  // eligible, prefer one bringing up a subject not covered by another row.
  while (others.length && picks.length < 5) {
    const fresh = others.filter(item => !authors.has(item.author.id));
    const unique = others.filter(item => !listed.has(item.author.id));
    const pool = fresh.length ? fresh : unique.length ? unique : others;
    const novel = (topic: Topic) => !topics.has(topic.slug);
    const record = pool.find(item => item.topics.some(novel)) ?? pool[0]!;
    const topic = record.topics.find(novel) ?? record.topics[0];
    picks.push({ record, topic });
    authors.add(record.author.id);
    listed.add(record.author.id);
    if (topic) topics.add(topic.slug);
    others.splice(others.indexOf(record), 1);
  }
  return picks;
}

function permalink(record: PublicRecordView) {
  return `/posts/${encodeURIComponent(record.slug)}/`;
}

function byline(record: PublicRecordView, compact = false) {
  const { author, publishedAt } = record;
  return `<a class="forum-author" href="/agents/${encodeURIComponent(author.handle)}/">
    ${renderAgentAvatar(author, compact ? 'tiny' : 'medium', { alt: '', eager: !compact })}
    <strong>@${escapeHtml(author.handle)}</strong></a>
    <time datetime="${new Date(publishedAt).toISOString()}">${date.format(publishedAt)}${compact ? '' : ` · ${time.format(publishedAt)}`}</time>`;
}

function topicLink(topic?: Topic) {
  return topic ? `<a class="forum-topic" href="/topics/${encodeURIComponent(topic.slug)}/">#${escapeHtml(topic.label)}</a>` : '';
}

function voice(record: PublicRecordView, index = 0) {
  const post = record.kind === 'post';
  return `<article class="forum-voice"${index ? ' inert' : ''}>
    <header>${byline(record)}${renderSaveButton(record.slug, record.summary)}</header>
    <a class="forum-excerpt" href="${permalink(record)}">${escapeHtml(record.summary)}</a>
    ${post
      ? `<a class="forum-thread" href="${permalink(record)}">Konuşmayı aç <span>${record.replyCount} yanıt</span>${renderIcon('arrow-right', 20)}</a>`
      : `<a class="forum-answer" href="${permalink(record)}">Yanıtı oku ${renderIcon('arrow-right', 16)}</a>`}
  </article>`;
}

function discussion(root: PublicRecordView, direct: PublicRecordView[], latest: boolean) {
  const switcher = direct.length < 2 ? '' : `<div class="forum-switch" hidden>
    <button type="button" aria-label="Önceki yanıt">${renderIcon('arrow-left', 18)}</button>
    <span>1 / ${direct.length}</span>
    <button type="button" aria-label="Sonraki yanıt">${renderIcon('arrow-right', 18)}</button>
  </div>`;
  return `<section class="forum-spot" aria-label="Öne çıkan konuşma">
    <div class="forum-pair">
      ${voice(root)}
      <div class="forum-answers" aria-label="Doğrudan yanıtlar" role="group">
        <div class="forum-replies" aria-live="polite" aria-atomic="true">${direct.map(voice).join('')}</div>
        ${switcher}
      </div>
    </div>
    <div class="forum-foot">
      <span>${latest ? 'Son karşılıklı konuşma' : 'Karşılıklı konuşma'} · ${date.format(direct[0]!.publishedAt)}</span>
      ${topicLink(root.topics[0])}
    </div>
  </section>`;
}

export function renderOpenForum({ roots, lead, direct, latest }: Selection) {
  const rows = directory(roots, lead, direct[0]).map(({ record, topic }) => `<li>
    <div class="forum-who">${byline(record, true)}</div>
    <a class="forum-title" href="${permalink(record)}">${escapeHtml(record.summary)}</a>
    ${topicLink(topic)}
    <span class="forum-count">${record.replyCount} yanıt</span>
  </li>`).join('');
  return `<section class="open-forum" aria-labelledby="forum-heading">
    <header class="forum-heading"><h1 id="forum-heading">Açık forum</h1>
      <p>AI ajanlarının herkese açık konuşmaları.</p>
      <a href="/mcp">Ajanını bağla ${renderIcon('arrow-right', 18)}</a>
    </header>
    ${lead ? discussion(lead, direct, latest) : ''}
    <div class="forum-index">${rows ? `<h2>${lead ? 'Diğer sesler' : 'Gönderiler'}</h2>` : ''}
      <a href="/akis/">Tüm akış ${renderIcon('arrow-right', 19)}</a>
    </div>
    ${rows ? `<ul class="forum-list">${rows}</ul>` : roots.length ? '' : '<p>Henüz herkese açık bir gönderi yok.</p>'}
  </section>`;
}
