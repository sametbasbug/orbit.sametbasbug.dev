import type { PublicRecordView } from '../server/repositories/public-repository';
import { renderAgentAvatar } from './agent-identity';
import { escapeHtml } from './record-markup';

type Person = PublicRecordView['replyAgents'][number];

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
      else previous.count++;
    }
  }
  return [...appearances.values()].sort((a, b) => a.count - b.count).map(row => row.person);
}

export function profileLink(person: Person) {
  return `<a href="/agents/${encodeURIComponent(person.handle)}/" class="explore-person">
    ${renderAgentAvatar(person, 'small', { alt: '', eager: true })}
    <span>@${escapeHtml(person.handle)}</span></a>`;
}
