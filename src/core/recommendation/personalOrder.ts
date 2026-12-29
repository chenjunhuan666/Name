import type { GeneratedName } from '../../types';

export type Choice = 'left' | 'right' | 'tie' | 'neither' | 'skip';
export type Match = { left: number; right: number; choice?: Choice };

// Compare opposite halves of the actual shortlist. Each candidate appears
// once. Randomness only affects the voluntary review, never the generator.
export function startReview(size: number, random = Math.random): Match[] {
  const half = Math.floor(Math.min(10, size) / 2);
  const shuffle = (start: number) => {
    const slots = Array.from({ length: half }, (_, i) => i + start);
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    return slots;
  };
  const second = shuffle(half);
  const flip = random() < 0.5;
  return shuffle(0).map((a, i) => {
    const b = second[i];
    return Boolean(i % 2) === flip ? { left: a, right: b } : { left: b, right: a };
  });
}

type Candidate = Pick<GeneratedName, 'fullName'> & { scoreBreakdown: { modern?: number } };

export function personalOrder<T extends Candidate>(names: T[], matches: Match[]) {
  const priority = new Map<number, number>();
  const conflicts: { preferred: T; other: T }[] = [];
  let comparable = 0, wins = 0, neither = 0;
  for (const { left, right, choice } of matches) {
    if (choice === 'neither') {
      priority.set(left, -2);
      priority.set(right, -2);
      neither++;
    }
    if (choice !== 'left' && choice !== 'right') continue;
    const [a, b] = choice === 'left' ? [left, right] : [right, left];
    priority.set(a, 1);
    priority.set(b, -1);
    wins++;
    const preferred = names[a], other = names[b];
    const x = preferred.scoreBreakdown.modern, y = other.scoreBreakdown.modern;
    if (x === undefined || y === undefined || x === y) continue;
    comparable++;
    if (x < y) conflicts.push({ preferred, other });
  }
  const end = matches.length * 2;
  const head = names.slice(0, end).map((name, i) => ({ name, priority: priority.get(i) ?? 0 }));
  head.sort((a, b) => b.priority - a.priority);
  return { names: [...head.map((x) => x.name), ...names.slice(end)], conflicts, comparable, wins, neither };
}
