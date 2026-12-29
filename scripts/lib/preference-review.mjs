import { digest } from './recommendation-scenarios.mjs';
import { readFile } from 'node:fs/promises';

export async function renderReview(rows, version = 33) {
  const template = await readFile(new URL('./preference-review.html', import.meta.url), 'utf8');
  const deck = makeDeck(rows, version);
  if (!deck.pairs.length) throw Error('没有需要盲选的名字');
  return template.replace('/* REVIEW_DATA */', () => preferenceReview.toString() +
    '\nconst deck=' + JSON.stringify(deck).replaceAll('<', '\\u003c') + ';');
}

// Compare one outgoing and one incoming name per changed list. When
// several names moved, prefer the earliest change at the same rank.
export function makeDeck(rows, version = 33) {
  const pairs = [];
  for (const { surname, gender, style, before, after } of rows) {
    // V35 also reviews the second half of the shortlist. A change
    // inside the first five takes priority over later admissions.
    const changed = before.slice(0, 5).some((n) => !after.slice(0, 5).some((b) => n.given === b.given));
    const end = version >= 35 && !changed ? 10 : 5;
    const left = before.slice(0, end).map((n) => n.given);
    const right = after.slice(0, end).map((n) => n.given);
    const common = left.findIndex((n, i) => !right.includes(n) && !left.includes(right[i]));
    const i = common >= 0 ? common : left.findIndex((n) => !right.includes(n));
    const j = common >= 0 ? common : right.findIndex((n) => !left.includes(n));
    if (i < 0 || j < 0) continue;
    pairs.push({ surname, gender, style, names: [left[i], right[j]], ranks: [i + 1, j + 1],
      ...(version >= 34 && { scores: [before[i].modern, after[j].modern] }) });
  }
  return { id: digest(version >= 35 ? { version, pairs } : pairs), pairs, ...(version >= 34 && { version }) };
}

// Shared between the offline page and the regression suite. No DOM,
// remote storage, account identifiers or simulated votes.
export function preferenceReview(deck) {
  const { pairs } = deck;
  const reasons = ['读音', '寓意', '连姓效果', '风格', '辨识度', '直觉'];
  const choices = ['左', '右', '相当', '都不选'];
  const schema = 'name-choice-v1';
  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }
  function start() {
    const groups = new Map();
    for (const [index, item] of pairs.entries()) {
      if (!groups.has(item.style)) groups.set(item.style, { pools: new Map(), flip: Math.random() < 0.5 });
      const { pools } = groups.get(item.style);
      if (!pools.has(item.gender)) pools.set(item.gender, []);
      pools.get(item.gender).push(index);
    }
    const queues = [...groups.values()].map(({ pools, flip }) => {
      const queue = [];
      const slots = shuffle([...pools.values()].map(shuffle));
      while (slots.some((s) => s.length)) {
        for (const pool of slots) if (pool.length) {
          queue.push({ index: pool.pop(), flip, choice: '', reason: '' });
          flip = !flip;
        }
      }
      return queue;
    });
    const cards = [];
    while (cards.length < pairs.length) for (const queue of shuffle(queues)) if (queue.length) cards.push(queue.shift());
    const session = [...globalThis.crypto.getRandomValues(new Uint8Array(12))].map((v) => v.toString(16).padStart(2, '0')).join('');
    return { schema, deck: deck.id, session, cards };
  }

  function validate(input) {
    if (input?.schema !== schema || input.deck !== deck.id) throw Error('题库或格式版本不匹配');
    if (typeof input.session !== 'string' || !/^[0-9a-f]{24}$/.test(input.session) ||
        !Array.isArray(input.cards) || input.cards.length !== pairs.length) throw Error('答卷不完整');
    const visited = new Set();
    const cards = input.cards.map((card) => {
      const { index, flip, choice, reason } = card ?? {};
      if (!Number.isInteger(index) || !pairs[index] || visited.has(index) || typeof flip !== 'boolean' ||
          !['', ...choices].includes(choice) || !['', ...reasons].includes(reason) || (!choice && reason)) {
        throw Error('题号重复、越界或选项无效');
      }
      visited.add(index);
      return { index, flip, choice, reason };
    });
    return { schema, deck: deck.id, session: input.session, cards };
  }

  function collect(records, next) {
    const incoming = validate(next);
    if (!incoming.cards.some((c) => c.choice)) throw Error('这份答卷尚未作答');
    const previous = records.get(incoming.session);
    if (previous) {
      const different = previous.cards.some((a, i) => {
        const b = incoming.cards[i];
        return a.index !== b.index || a.flip !== b.flip || (a.choice && (a.choice !== b.choice || a.reason !== b.reason));
      });
      if (different) throw Error('同一答卷存在冲突或回退，已保留原记录');
      if (previous.cards.every((a, i) => a.choice === incoming.cards[i].choice)) return false;
    }
    records.set(incoming.session, incoming);
    return true;
  }

  function tally(records) {
    const groups = new Map(), touched = new Set(), agreement = new Map();
    const highScores = new Map();
    let sessions = 0;
    for (const input of records.values()) {
      const { cards } = validate(input);
      if (cards.some((c) => c.choice)) sessions++;
      for (const { index, flip, choice, reason } of cards) {
        if (!choice) continue;
        touched.add(index);
        const item = pairs[index];
        const position = choices.indexOf(choice);
        const outcome = position < 2 && flip ? 1 - position : position;
        if (deck.version >= 36) {
          // Keep the actual comparison intact. A vote for the other name
          // is a relative preference, not an outright rejection.
          for (const [side, score] of item.scores.entries()) {
            if (!Number.isFinite(score) || score < 95) continue;
            const key = 2 * index + side;
            if (!highScores.has(key)) highScores.set(key, {
              surname: item.surname, gender: item.gender, style: item.style,
              name: item.names[side], other: item.names[1 - side], score,
              picked: 0, alternative: 0, tied: 0, neither: 0,
            });
            const field = outcome === 3 ? 'neither' : outcome === 2 ? 'tied' : outcome === side ? 'picked' : 'alternative';
            highScores.get(key)[field]++;
          }
        }
        for (const key of ['合计', item.style, { male: '男宝', female: '女宝', all: '不限性别' }[item.gender],
          ...(reason ? ['原因 · ' + reason] : [])]) {
          if (!groups.has(key)) groups.set(key, [0, 0, 0, 0]);
          groups.get(key)[outcome]++;
          if (!deck.version || deck.version < 34) continue;
          if (!agreement.has(key)) agreement.set(key, [0, 0, 0]);
          if (outcome >= 2 || !item.scores.every(Number.isFinite)) continue;
          const delta = item.scores[outcome] - item.scores[1 - outcome];
          agreement.get(key)[delta > 0 ? 0 : delta < 0 ? 1 : 2]++;
        }
      }
    }
    return { sessions, covered: touched.size, groups: Object.fromEntries(groups),
      ...(deck.version >= 36 && { highScores: [...highScores.values()].sort((a, b) =>
        b.neither - a.neither || b.alternative - a.alternative || b.score - a.score) }),
      ...(deck.version >= 34 && { agreement: Object.fromEntries(agreement) }) };
  }
  function profile(input) {
    const responses = validate(input).cards.flatMap(({ index, flip, choice }) => {
      if (!choice) return [];
      const { surname, gender, style, names } = pairs[index];
      const side = choices.indexOf(choice);
      const selected = side === 3 ? 'neither' : side === 2 ? 'tie' : names[flip ? 1 - side : side];
      return [{ surname, gender, style, names, selected }];
    });
    if (!responses.length) throw Error('请先选择名字');
    return { schema: 'name-preferences-v1', responses };
  }
  return { choices, reasons, start, validate, collect, tally, profile };
}
