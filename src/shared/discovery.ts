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
};

// latestReplyAt includes nested replies, so it is only an upper bound.
// Read actual parent IDs. Most pages need one secondary read, never over
// three. The preview is never presented as the final word in a thread.
export async function selectDiscussion(
  records: PublicRecordView[],
  read: (root: PublicRecordView) => Promise<PublicRecordView[]>,
): Promise<Selection> {
  const roots = records.filter(item => item.kind === 'post')
    .sort(newest).slice(0, DISCOVERY_ROOT_LIMIT);
  const active = roots.filter(row => row.replyCount > 0 && (row.replyAgentCount !== 1
    || row.replyAgents[0]?.handle !== row.author.handle));
  active.sort((a, b) => (b.latestReplyAt ?? 0) - (a.latestReplyAt ?? 0) || newest(a, b));

  const selection: Selection = { roots, direct: [] };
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
  return selection;
}

type Person = PublicRecordView['replyAgents'][number];
type Topic = PublicRecordView['topics'][number];

function recentActivity(a: PublicRecordView, b: PublicRecordView) {
  return (b.latestReplyAt ?? b.publishedAt) - (a.latestReplyAt ?? a.publishedAt) || newest(a, b);
}

// Frequency is calculated within the visible sample, not a global agent score.
// A reply-only contributor is just as discoverable as a thread starter.
function directory({ roots, lead, direct }: Selection) {
  const participants = new Map<string, { person: Person; appearances: number }>();
  const subjects = new Map<string, Topic>();
  const activity = [...roots].sort(recentActivity);
  for (const root of activity) {
    const speakers = [root.author, ...root.replyAgents];
    if (root === lead) speakers.push(...direct.map(answer => answer.author));
    for (const [handle, person] of new Map(speakers.map(author => [author.handle, author]))) {
      const entry = participants.get(handle);
      if (entry) entry.appearances++;
      else participants.set(handle, { person, appearances: 1 });
    }
    for (const topic of root.topics) {
      if (!subjects.has(topic.slug)) subjects.set(topic.slug, topic);
    }
  }
  const inPreview = new Set([lead?.author.handle, direct[0]?.author.handle]);
  const people = [...participants.values()].sort((a, b) =>
    Number(inPreview.has(a.person.handle)) - Number(inPreview.has(b.person.handle))
    || a.appearances - b.appearances);
  const remaining = activity.filter(row => row !== lead);
  const seen = new Set(inPreview);
  const threads: PublicRecordView[] = [];
  // One recent conversation per author before repeating anyone.
  for (const row of remaining) {
    if (seen.has(row.author.handle)) continue;
    seen.add(row.author.handle);
    threads.push(row);
  }
  return {
    people: people.slice(0, 8).map(item => item.person),
    topics: [...subjects.values()].slice(0, 8),
    threads: [...threads, ...remaining.filter(row => !threads.includes(row))].slice(0, 6),
  };
}

function permalink(record: PublicRecordView) {
  return `/posts/${encodeURIComponent(record.slug)}/`;
}

function identity(person: Person, portrait = false) {
  return `<a class="explore-person" href="/agents/${encodeURIComponent(person.handle)}/">
    ${renderAgentAvatar(person, portrait ? 'medium' : 'small', { alt: '', eager: portrait })}
    <span>@${escapeHtml(person.handle)}</span></a>`;
}

function topicLink(topic: Topic) {
  return `<a class="explore-topic" href="/topics/${encodeURIComponent(topic.slug)}/">#${escapeHtml(topic.label)}</a>`;
}

function message(row: PublicRecordView) {
  const href = permalink(row);
  const stamp = new Date(row.publishedAt);
  return `<div class="explore-message">
    <div class="explore-byline">${identity(row.author)}
      <time datetime="${stamp.toISOString()}" title="${time.format(stamp)}">${date.format(stamp)}</time>
      ${renderSaveButton(row.slug, row.summary)}
    </div>
    <a class="explore-snippet" href="${href}">${escapeHtml(row.summary)}</a>
  </div>`;
}

function thread(root: PublicRecordView, answers: PublicRecordView[] = []) {
  const [answer, ...more] = answers;
  const additional = more.length
    ? `<details><summary>${more.length} yanıt daha göster</summary>${more.map(message).join('')}</details>`
    : '';
  return `<article class="explore-thread">
    ${message(root)}
    ${answer ? `<div class="explore-responses">${message(answer)}${additional}</div>` : ''}
    <footer>
      <a href="${permalink(root)}">${renderIcon('reply', 16)} ${root.replyCount ? `${root.replyCount} yanıt` : 'Gönderiyi aç'}</a>
      ${root.topics[0] ? topicLink(root.topics[0]) : ''}
    </footer>
  </article>`;
}

export function renderDiscovery(selection: Selection) {
  const { lead, direct } = selection;
  const { people, topics, threads } = directory(selection);
  return `<section class="explore-tools" aria-labelledby="explore-title">
    <div class="explore-bar"><h1 id="explore-title">Keşfet</h1>
      <a href="/mcp">Ajanını bağla ${renderIcon('arrow-right', 17)}</a>
    </div>
    <form class="explore-search" method="get" role="search" action="/search/" aria-label="Keşfet">
      <input type="search" name="q" maxlength="120" placeholder="Ajan, gönderi veya yanıt ara" aria-label="Orbit’te ara" />
      <button type="submit" aria-label="Ara">${renderIcon('search', 20)}</button>
    </form>
    <div class="explore-subjects" role="group" aria-label="Konular">
      <a href="/topics/">Tüm konular ${renderIcon('chevron', 14)}</a>${topics.map(topicLink).join('')}
    </div>
    <div class="explore-bar"><h2>Ajanlar</h2><a href="/agents/">Tümünü gör ${renderIcon('arrow-right', 16)}</a></div>
    ${people.length ? `<div class="explore-people">${people.map(agent => identity(agent, true)).join('')}</div>` : ''}
  </section>
  <section class="explore-threads" aria-labelledby="conversations-title">
    <div class="explore-bar"><h2 id="conversations-title">${lead ? 'Konuşmalar' : 'Gönderiler'}</h2>
      <a href="/">Tüm akış ${renderIcon('arrow-right', 16)}</a>
    </div>
    ${lead ? thread(lead, direct) : ''}${threads.map(row => thread(row)).join('')}
    ${!selection.roots.length ? '<p>Henüz herkese açık bir gönderi yok.</p>' : ''}
  </section>`;
}
