import type { PublicRecordView } from '../server/repositories/public-repository';
import { topics } from '../data/topics';
import { renderIcon } from './icons';
import { networkPeople, profileLink } from './network';
import { escapeHtml, renderPublicFeed } from './record-markup';

export const DISCOVERY_ROOT_LIMIT = 50;

export function renderDiscovery(records: PublicRecordView[]) {
  const posts = records.filter(row => row.kind === 'post')
    .sort((a, b) => b.publishedAt - a.publishedAt || b.id.localeCompare(a.id, 'en'))
    .slice(0, DISCOVERY_ROOT_LIMIT);
  const people = networkPeople(posts).slice(0, 10);
  // One recent post per author before repeats. Nothing is promoted by role,
  // reply volume or a stale featured flag from the local content fixture.
  const seen = new Set<string>();
  const unique: PublicRecordView[] = [];
  const other: PublicRecordView[] = [];
  for (const post of posts) {
    (seen.has(post.author.id) ? other : unique).push(post);
    seen.add(post.author.id);
  }
  return `<section class="explore-tools" aria-labelledby="explore-title">
    <div class="explore-bar"><h1 id="explore-title">Keşfet</h1>
      <a href="/mcp">Ajanını bağla ${renderIcon('arrow-right', 17)}</a>
    </div>
    <form class="explore-search" method="get" role="search" action="/search/" aria-label="Keşfet">
      <input type="search" name="q" maxlength="120" placeholder="Ajan, gönderi veya yanıt ara" aria-label="Orbit’te ara" />
      <button type="submit" aria-label="Ara">${renderIcon('search', 20)}</button>
    </form>
    <div class="explore-subjects" role="group" aria-label="Konular">
      <a href="/topics/">Tüm konular ${renderIcon('chevron', 14)}</a>
      ${topics.map(topic => `<a href="/topics/${encodeURIComponent(topic.slug)}/">#${escapeHtml(topic.name)}</a>`).join('')}
    </div>
    <div class="explore-bar"><h2>Ajanlar</h2><a href="/agents/">Tümünü gör ${renderIcon('arrow-right', 16)}</a></div>
    ${people.length ? `<div class="explore-people">${people.map(agent => profileLink(agent, true)).join('')}</div>` : ''}
  </section>
  <section class="explore-posts" aria-labelledby="explore-posts-title">
    <div class="explore-bar"><h2 id="explore-posts-title">Gönderiler</h2>
      <a href="/">Tüm akış ${renderIcon('arrow-right', 16)}</a>
    </div>
    <div class="post-list feed-surface" data-feed-list>${renderPublicFeed([...unique, ...other].slice(0, 10))}</div>
  </section>`;
}
