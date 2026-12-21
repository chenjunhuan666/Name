// Count collisions directly from the displayed characters, without importing
// the final ranker, its coefficients or its similarity functions.
export function measureVariety(names, splitPinyin) {
  const rows = names.slice(0, 20).map(({ characters: [a, b] }) => ({
    tones: a.tone + '-' + b.tone,
    ending: splitPinyin(b.pinyin).final,
    terms: new Set([a, b].flatMap(({ meaning }) => meaning.match(/\p{Script=Han}{2,}/gu) ?? [])),
    letters: [a.char, b.char],
  }));
  const head = rows.slice(0, 10);
  const pairCount = (match) => head.reduce((n, a, i) => n + head.slice(i + 1).filter((b) => match(a, b)).length, 0);
  return {
    tonePairs10: pairCount((a, b) => a.tones === b.tones),
    rhymePairs10: pairCount((a, b) => a.ending && a.ending === b.ending),
    meaningPairs10: pairCount((a, b) => [...a.terms].some((word) => b.terms.has(word))),
    reusedLetters20: rows.length * 2 - new Set(rows.flatMap(({ letters }) => letters)).size,
    repeatedEnds20: rows.length - new Set(rows.map(({ letters }) => letters[1])).size,
  };
}

export function sumVariety(cases) {
  const totals = {};
  for (const { variety } of Object.values(cases)) {
    for (const [key, value] of Object.entries(variety)) totals[key] = (totals[key] ?? 0) + value;
  }
  return totals;
}
