// Estimate how typical a character or transition is of conversation relative
// to personal names. Both corpora use the same population scale. Shrink sparse
// observations toward zero and cap the influence of common expressions.
function contrast(hits, nameCount, scale) {
  if (hits < 3) return 0;
  const odds = (hits * scale + 6) / (nameCount + 6);
  return Math.max(0, Math.min(5, Math.floor(Math.log2(odds)), Math.floor(Math.log2(1 + hits))));
}

function transition(corpus, pair, uses, scale) {
  const [first, last] = pair;
  const hits = corpus.adjacent.get(pair) ?? 0;
  if (hits < 3) return 0;
  const expected = corpus.chars.get(first) * corpus.chars.get(last) / corpus.size;
  if (hits < 2 * expected) return 0;
  // Fragments of a fixed longer expression, including mentions of the same
  // person or place, are weak evidence for the two characters in isolation.
  const peak = corpus.peak.get(pair) ?? 0;
  const independent = contrast(hits - peak - expected, uses, scale);
  // Preserve a weak signal for the three-character reading, while allowing
  // expressions such as 生日 to count outside the frequent 生日快乐 context.
  return peak ? Math.max(independent, Math.min(1, contrast(hits - expected, uses, scale))) : independent;
}

// Require evidence for both edges of a surname boundary in the SAME source.
// A gap skips the first given character. A profile never includes a full name.
function boundary(corpus, pair, gap) {
  const [first, last] = pair;
  const hits = (gap ? corpus.gap : corpus.adjacent).get(pair) ?? 0;
  if (hits < 3) return 0;
  const expected = corpus.chars.get(first) * corpus.chars.get(last) / corpus.size;
  return hits >= 3 * expected ? Math.min(4, Math.floor(Math.log2(1 + hits))) : 0;
}

function grouped(keys, measure) {
  const groups = new Map();
  for (const key of [...keys].sort()) {
    const values = measure(key);
    if (!values || !Object.values(values).some(Boolean)) continue;
    const bucket = Object.values(values).join(',');
    const group = groups.get(bucket) ?? { ...values, chars: '' };
    group.chars += key;
    groups.set(bucket, group);
  }
  return [...groups.values()];
}

export function buildDialogueProfile({ chat, travel }, { samples, starts, ends, namesByPair, surnames }, allowed) {
  const chatScale = samples / chat.size;
  const travelScale = samples / travel.size;
  // Character positions work even for pairs unseen in any of the corpora.
  function slot(char, counts) {
    const uses = counts.get(char) ?? 0;
    const casual = contrast(chat.chars.get(char) ?? 0, uses, chatScale);
    const task = contrast(travel.chars.get(char) ?? 0, uses, travelScale);
    return Math.max(casual, Math.min(2, task));
  }
  const positions = grouped(allowed, (char) => ({ first: slot(char, starts), last: slot(char, ends) }));
  const adjacent = grouped(new Set([...chat.adjacent.keys(), ...travel.adjacent.keys()]), (pair) => {
    const [first, last] = pair;
    if (!allowed.has(last) || (!allowed.has(first) && !surnames.has(first))) return;
    const uses = namesByPair.get(pair) ?? 0;
    return {
      chat: transition(chat, pair, uses, chatScale),
      travel: transition(travel, pair, uses, travelScale),
      chatPrefix: surnames.has(first) ? boundary(chat, pair, false) : 0,
      travelPrefix: surnames.has(first) ? boundary(travel, pair, false) : 0,
    };
  });
  const gap = grouped(new Set([...chat.gap.keys(), ...travel.gap.keys()]), (pair) => {
    const [first, last] = pair;
    if (surnames.has(first) && allowed.has(last)) {
      return { chat: boundary(chat, pair, true), travel: boundary(travel, pair, true) };
    }
  });
  return { positions, adjacent, gap };
}
