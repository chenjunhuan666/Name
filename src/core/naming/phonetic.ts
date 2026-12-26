import type { PhoneticAssessment } from '../../types';
import { PHONETIC_SCORE, PINYIN_CACHE_LIMIT } from '../../config/namingScore';

const INITIALS = [
  'zh',
  'ch',
  'sh',
  'b',
  'p',
  'm',
  'f',
  'd',
  't',
  'n',
  'l',
  'g',
  'k',
  'h',
  'j',
  'q',
  'x',
  'r',
  'z',
  'c',
  's',
  'y',
  'w',
] as const;

export interface PhoneticSyllable {
  pinyin: string;
  tone: number;
}

const normalizedPinyinCache = new Map<string, string>();

export function normalizePinyin(value: string): string {
  const cached = normalizedPinyinCache.get(value);
  if (cached !== undefined) return cached;
  const normalized = value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-züv]/gi, '')
    .replace(/ü/g, 'v')
    .toLowerCase();
  if (normalizedPinyinCache.size >= PINYIN_CACHE_LIMIT) normalizedPinyinCache.clear();
  normalizedPinyinCache.set(value, normalized);
  return normalized;
}

export function splitPinyin(pinyin: string): {
  plain: string;
  initial: string;
  final: string;
} {
  const plain = normalizePinyin(pinyin);
  const initial = INITIALS.find((item) => plain.startsWith(item)) ?? '';

  return {
    plain,
    initial,
    final: plain.slice(initial.length),
  };
}

function countAdjacentMatches<T>(values: T[]): number {
  return values.slice(1).reduce(
    (count, value, index) => count + Number(value === values[index]),
    0,
  );
}

export interface AssessPhoneticsOptions {
  toneSandhi?: boolean;
}

export function assessPhonetics(
  syllables: PhoneticSyllable[],
  options?: AssessPhoneticsOptions,
): PhoneticAssessment {
  const useSandhi = Boolean(options?.toneSandhi);
  const parts = syllables.map(({ pinyin }) => splitPinyin(pinyin));
  const tones = syllables.map(({ tone }) => tone);
  const initials = parts.map(({ initial }) => initial);
  const finals = parts.map(({ final }) => final);
  const plains = parts.map(({ plain }) => plain);
  const notes: string[] = [];
  let score = PHONETIC_SCORE.base;

  if (
    tones.length >= PHONETIC_SCORE.allSameToneMinimumLength &&
    new Set(tones).size === 1
  ) {
    if (useSandhi && tones[0] === 3) {
      score -= Math.round(PHONETIC_SCORE.allSameTonePenalty / 2);
      notes.push(`连续 ${tones.length} 个音节均为上声，普通话连读触发上声变调，已按变调口径减轻扣分。`);
    } else {
      score -= PHONETIC_SCORE.allSameTonePenalty;
      notes.push(`连续 ${tones.length} 个音节为同声调，节奏变化较少。`);
    }
  } else if (useSandhi) {
    let sandhiPairs = 0;
    let thirdRun = tones[0] === 3 ? 1 : 0;
    let longestRun = thirdRun;
    let nonSandhiRepeats = 0;
    for (let i = 1; i < tones.length; i += 1) {
      thirdRun = tones[i] === 3 ? thirdRun + 1 : 0;
      longestRun = Math.max(longestRun, thirdRun);
      if (tones[i] === tones[i - 1]) {
        if (tones[i] === 3) {
          sandhiPairs += 1;
        } else {
          nonSandhiRepeats += 1;
        }
      }
    }
    if (nonSandhiRepeats) {
      score -= nonSandhiRepeats * PHONETIC_SCORE.repeatedTonePenalty;
      notes.push(`有 ${nonSandhiRepeats} 处相邻同声调，已适度降分。`);
    }
    if (sandhiPairs) {
      score -= sandhiPairs * Math.round(PHONETIC_SCORE.repeatedTonePenalty / 2);
      notes.push(longestRun >= 3
        ? `有连续 ${longestRun} 个上声，实际变调受语音分组影响，扣分已减半。`
        : `有 ${sandhiPairs} 处相邻上声，普通话连读时前一个上声通常发生变调，扣分已减半。`);
    }
  } else {
    const repeatedTones = countAdjacentMatches(tones);
    if (repeatedTones) {
      score -= repeatedTones * PHONETIC_SCORE.repeatedTonePenalty;
      notes.push(`有 ${repeatedTones} 处相邻同声调，已适度降分。`);
    }
  }

  const repeatedInitials = initials.slice(1).reduce(
    (count, initial, index) =>
      count + Number(Boolean(initial) && initial === initials[index]),
    0,
  );
  if (repeatedInitials) {
    score -= repeatedInitials * PHONETIC_SCORE.repeatedInitialPenalty;
    notes.push(`有 ${repeatedInitials} 处相邻声母重复。`);
  }

  const repeatedFinals = countAdjacentMatches(finals);
  if (repeatedFinals) {
    score -= repeatedFinals * PHONETIC_SCORE.repeatedFinalPenalty;
    notes.push(`有 ${repeatedFinals} 处相邻韵母重复。`);
  }

  const repeatedSyllables = countAdjacentMatches(plains);
  if (repeatedSyllables) {
    score -= repeatedSyllables * PHONETIC_SCORE.repeatedSyllablePenalty;
    notes.push('存在相邻同音节，连读辨识度较低。');
  }

  if (!notes.length) {
    notes.push('声调有变化，声母与韵母未触发相邻重复扣分。');
  }

  return {
    score: Math.max(PHONETIC_SCORE.minimum, score),
    initials,
    finals,
    notes,
  };
}
