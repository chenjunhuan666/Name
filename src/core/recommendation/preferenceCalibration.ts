import { NAMING_STYLE_OPTIONS } from '../../config/namingStyles';
import type { NameFilters } from './filters';
import type { Match } from './personalOrder';
import { learnOrder } from './preferenceLearning';
import type { NamingCharacter } from '../../types';

export type ReviewScope = {
  surname: string;
  gender: NonNullable<NameFilters['gender']>;
  style: NameFilters['style'];
};
export type Response = ReviewScope & { names: string[]; selected: string };
type Candidate = { givenName: string; scoreBreakdown?: { modern?: number } };

export const profileSchema = 'name-preferences-v1';
const sameScope = (a: ReviewScope, b: ReviewScope) =>
  a.surname === b.surname && a.gender === b.gender && a.style === b.style;

export function replaceResponses(previous: Response[], scope: ReviewScope, next: Response[]) {
  return [...previous.filter((item) => !sameScope(item, scope)), ...next];
}

const questionKey = ({ surname, gender, style, names }: Response) =>
  [surname, gender, style, ...[...names].sort()].join('/');

// Re-answering a question updates its vote even when the sides flip.
// Other answers in this scope survive subsequent rounds.
export function mergeResponses(previous: Response[], next: Response[]) {
  const entries = new Map<string, Response>();
  for (const item of [...previous, ...next]) {
    const key = questionKey(item);
    entries.delete(key);
    entries.set(key, item);
  }
  return [...entries.values()];
}

export function recordChoices(scope: ReviewScope, names: Candidate[], matches: Match[]): Response[] {
  return matches.flatMap(({ left, right, choice }) => {
    if (!choice || choice === 'skip') return [];
    const pair = [names[left].givenName, names[right].givenName];
    const selected = choice === 'left' ? pair[0] : choice === 'right' ? pair[1] : choice;
    return [{ ...scope, names: pair, selected }];
  });
}

// A profile contains choices, never user-supplied scores, weights or names
// to insert. Only exact matches in a freshly generated list can move.
export function readProfile(input: unknown): Response[] {
  if (!input || typeof input !== 'object' || !('schema' in input) || input.schema !== profileSchema ||
      !('responses' in input) || !Array.isArray(input.responses) || !input.responses.length ||
      input.responses.length > 2000) throw Error('偏好文件格式或大小不符');
  const unique = new Set<string>();
  return input.responses.map((entry) => {
    const { surname, gender, style, names, selected } = entry ?? {};
    if (typeof surname !== 'string' || !/^\p{Script=Han}{1,4}$/u.test(surname) ||
        !['male', 'female', 'all'].includes(gender) || !['全部', ...NAMING_STYLE_OPTIONS].includes(style) ||
        !Array.isArray(names) || names.length < 2 || names.length > 10 || new Set(names).size !== names.length ||
        names.some((n) => typeof n !== 'string' || !/^\p{Script=Han}{2}$/u.test(n)) ||
        !['tie', 'neither', ...names].includes(selected)) throw Error('偏好文件中有无效选项');
    const key = questionKey(entry);
    if (unique.has(key)) throw Error('偏好文件中有重复题目');
    unique.add(key);
    return { surname, gender, style, names, selected };
  });
}

export function calibrate<T extends Candidate>(names: T[], scope: ReviewScope, responses: Response[],
  characters: NamingCharacter[] = []) {
  const applicable = responses.filter((r) => sameScope(scope, r));
  const votes = new Map<string, number>();
  const rejected = new Set<string>();
  for (const { names: options, selected } of applicable) {
    if (selected === 'tie') continue;
    for (const given of options) {
      if (selected === 'neither') {
        rejected.add(given);
        votes.delete(given);
      }
      // In a shortlist question only the retained spelling was endorsed.
      // Unchosen alternatives are not pairwise losses.
      else if (selected === given || options.length === 2) {
        if (selected === given && rejected.delete(given)) votes.delete(given);
        votes.set(given, (votes.get(given) ?? 0) + (selected === given ? 1 : -1));
      }
    }
  }
  const rank = (n: T) => rejected.has(n.givenName) ? -Infinity : votes.get(n.givenName) ?? 0;
  const declined = names.filter((n) => rejected.has(n.givenName));
  const original = names.slice(0, 10);
  // A direct selection can return from lower in the list. Do not carry
  // a negative decision about one spelling to another with a shared glyph.
  const front = names.filter((n, i) => (i < 10 || rank(n) > 0) && !rejected.has(n.givenName));
  const tail = names.slice(10).filter((n) => rank(n) <= 0 && !rejected.has(n.givenName));
  front.sort((a, b) => rank(b) - rank(a));
  const reviewed = new Set(applicable.flatMap((item) => item.names));
  const positives = [...votes].filter(([, count]) => count > 0).map(([n]) => n);
  const negatives = [...new Set([...rejected, ...[...votes].filter(([, count]) => count < 0).map(([n]) => n)])];
  const questions = applicable.filter((item) => item.selected !== 'tie').length;
  const direct = [...front, ...tail, ...declined];
  const { ordered, promoted, estimates } = learnOrder(direct, characters, reviewed, positives, negatives, questions);
  const highDeclined = declined.filter((n) => (n.scoreBreakdown?.modern ?? 0) >= 95);
  const byName = new Map(names.map((n) => [n.givenName, n.scoreBreakdown?.modern]));
  const conflicts = applicable.filter(({ selected, names: options }) => {
    const score = byName.get(selected);
    return options.length === 2 && score !== undefined &&
      options.some((n) => (byName.get(n) ?? 0) > score);
  });
  const matched = names.filter((n) => votes.has(n.givenName) || rejected.has(n.givenName)).length;
  return { ordered, direct, matched, declined, highDeclined, conflicts, promoted, estimates, questions, reviewed,
    active: applicable.length > 0,
    changed: original.some((n, i) => n !== ordered[i]) };
}
