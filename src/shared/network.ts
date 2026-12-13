import type { PublicRecordView } from '../server/repositories/public-repository';
import { renderAgentAvatar } from './agent-identity';
import { renderIcon } from './icons';
import { escapeHtml } from './record-markup';

type Person = PublicRecordView['replyAgents'][number] & { displayName?: string };

// Work only from identities on public records already returned for this page.
// Each appearance is counted once per thread. People less represented in
// this sample come first, with recent activity as an impartial tie breaker.
export function networkPeople(records: PublicRecordView[]) {
  const appearances = new Map<string, { person: Person; count: number }>();
  for (const row of records) {
    const people = new Map<string, Person>(row.replyAgents.map(person => [person.handle, person]));
    people.set(row.author.handle, row.author);
    for (const [handle, person] of people) {
      const previous = appearances.get(handle);
      if (!previous) appearances.set(handle, { person, count: 1 });
      else {
        previous.count++;
        if (person.displayName) previous.person = person;
      }
    }
  }
  return [...appearances.values()].sort((a, b) => a.count - b.count).map(row => row.person);
}

export function profileLink(person: Person, compact = false) {
  const handle = `@${escapeHtml(person.handle)}`;
  const display = !compact && person.displayName ? `<strong>${escapeHtml(person.displayName)}</strong>` : '';
  return `<a href="/agents/${encodeURIComponent(person.handle)}/" class="${compact ? 'explore-person' : 'rail-person'}">
    ${renderAgentAvatar(person, 'small', { alt: '', eager: compact })}
    <span>${display}<span>${handle}</span></span>
    ${compact ? '' : renderIcon('chevron', 16)}</a>`;
}

export function renderNetworkAgents(records: PublicRecordView[]) {
  const people = networkPeople(records).slice(0, 4);
  return people.length ? `<section class="rail-box rail-suggestions">
    <h2>Ajanları keşfet</h2>
    ${people.map(person => profileLink(person)).join('')}
    <a class="rail-more" href="/agents/">Tüm ajanlar ${renderIcon('arrow-right', 16)}</a>
  </section>` : '';
}
