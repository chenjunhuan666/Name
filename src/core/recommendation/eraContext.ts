import profile from './era-profile.json';
import { indexProfile } from './profileIndex';

const starts = indexProfile(profile.first, 1);
const ends = indexProfile(profile.last, 1);

// Prefer a broad middle range. At both extremes the period can dominate
// the name. Apply a stronger correction only to distinctly older patterns.
function slotCost(value: number) {
  const distance = Math.max(0, 0.375 - value, value - 0.75);
  return 2 * Math.max(0, -value - 0.125) + 1.5 * distance;
}

export function eraPenalty(first: string, last: string, required: readonly string[]) {
  if (required.length === 2) return 0;
  // A fixed character is the user's choice. Only score what we supply.
  const a = (starts.get(first)?.level ?? 0) / 8;
  const b = (ends.get(last)?.level ?? 0) / 8;
  if (first === required[0]) return slotCost(b);
  if (last === required[0]) return slotCost(a);
  // At most 0.45 points. A measured affinity still outweighs the gap.
  return slotCost(a) + slotCost(b) + 0.1125 * (a - b) ** 2;
}
