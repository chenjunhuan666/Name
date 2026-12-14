// Compressed rows contain consecutive keys of a fixed width. Splitting at
// code point boundaries keeps a supplementary Han character in one slot.
export function indexProfile<T extends { chars: string } | { pairs: string }>(rows: T[], width: 1 | 2) {
  const index = new Map<string, T>();
  for (const row of rows) {
    const letters = [...('chars' in row ? row.chars : row.pairs)];
    for (let i = 0; i < letters.length; i += width) {
      index.set(width === 1 ? letters[i] : letters[i] + letters[i + 1], row);
    }
  }
  return index;
}
