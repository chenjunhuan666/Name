// Compressed rows contain consecutive keys of a fixed width. Splitting at
// code point boundaries keeps a supplementary Han character in one slot.
function hasSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdfff) return true;
  }
  return false;
}

export function indexProfile<T extends { chars: string } | { pairs: string }>(rows: T[], width: 1 | 2) {
  const index = new Map<string, T>();
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    const source = 'chars' in row ? row.chars : row.pairs;
    if (!hasSurrogate(source)) {
      const len = source.length;
      if (width === 1) {
        for (let i = 0; i < len; i += 1) {
          index.set(source[i], row);
        }
      } else {
        for (let i = 0; i < len; i += 2) {
          index.set(source.slice(i, i + 2), row);
        }
      }
    } else {
      const letters = [...source];
      for (let i = 0; i < letters.length; i += width) {
        index.set(width === 1 ? letters[i] : letters[i] + letters[i + 1], row);
      }
    }
  }
  return index;
}
