import profile from './language-profile.json';
import { indexProfile } from './profileIndex';

const positions = indexProfile(profile.dialogue.positions, 1);
const adjacent = indexProfile(profile.dialogue.adjacent, 2);
const gap = indexProfile(profile.dialogue.gap, 2);

export function* frequentSpokenPairs() {
  for (const [pair, row] of adjacent) {
    if (row.chat >= 4) yield pair;
  }
}

export function spokenPosition(char: string, slot: 'first' | 'last') {
  return positions.get(char)?.[slot] ?? 0;
}

// A common surname + first character does not establish a continuous phrase.
// Check the outer two characters within the same source. A frequent personal
// reading (including repeated mentions of a person) weakens the middle link.
function boundary(head: number, outer: number, body: number) {
  if (!head || !outer || !body) return 0;
  return Math.min(5, (head + outer) / 2 + body);
}

export function dialogueChatLevel(given: string) {
  return adjacent.get(given)?.chat ?? 0;
}

export function readDialogue(surname: string, first: string, last: string, writtenLink: number, given = first + last) {
  const body = adjacent.get(given);
  const chat = body?.chat ?? 0;
  const travel = body?.travel ?? 0;
  const position = spokenPosition(first, 'first') + spokenPosition(last, 'last');
  // One level corresponds to about a doubling of the text-to-name ratio.
  // Travel requests are repetitive: they may corroborate but cannot veto.
  const phrase = chat >= 4 || (chat >= 3 && (writtenLink >= 2 || travel >= 2 || position >= 3))
    || (chat >= 2 && travel >= 3 && position >= 3);
  let connected = 0;
  if (chat > 0 || travel > 0) {
    const head = adjacent.get(surname + first);
    const outer = gap.get(surname + last);
    connected = Math.max(
      boundary(head?.chatPrefix ?? 0, outer?.chat ?? 0, chat),
      boundary(head?.travelPrefix ?? 0, outer?.travel ?? 0, travel) / 2,
    );
  }
  const expression = Math.min(6, chat * 1.25 + Math.min(2, travel * 0.5));
  return { position, expression, boundary: connected, phrase };
}
