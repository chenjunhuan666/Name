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

const splitPinyinCache = new Map<string, { plain: string; initial: string; final: string }>();

export function splitPinyin(pinyin: string): {
  plain: string;
  initial: string;
  final: string;
} {
  const cached = splitPinyinCache.get(pinyin);
  if (cached !== undefined) return cached;
  const plain = normalizePinyin(pinyin);
  let initial = '';
  for (let i = 0; i < INITIALS.length; i += 1) {
    if (plain.startsWith(INITIALS[i])) {
      initial = INITIALS[i];
      break;
    }
  }
  const result = {
    plain,
    initial,
    final: plain.slice(initial.length),
  };
  if (splitPinyinCache.size >= PINYIN_CACHE_LIMIT) splitPinyinCache.clear();
  splitPinyinCache.set(pinyin, result);
  return result;
}

function countAdjacentMatches<T>(values: T[]): number {
  let count = 0;
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] === values[i - 1]) count += 1;
  }
  return count;
}

export interface AssessPhoneticsOptions {
  toneSandhi?: boolean;
}

export function assessPhoneticScore(
  syllables: PhoneticSyllable[],
  options?: AssessPhoneticsOptions,
): number {
  const len = syllables.length;
  if (!len) return PHONETIC_SCORE.base;
  const useSandhi = Boolean(options?.toneSandhi);
  let score = PHONETIC_SCORE.base;

  const firstTone = syllables[0].tone;
  let allSameTone = len >= PHONETIC_SCORE.allSameToneMinimumLength;
  if (allSameTone) {
    for (let i = 1; i < len; i += 1) {
      if (syllables[i].tone !== firstTone) {
        allSameTone = false;
        break;
      }
    }
  }

  if (allSameTone) {
    if (useSandhi && firstTone === 3) {
      score -= Math.round(PHONETIC_SCORE.allSameTonePenalty / 2);
    } else {
      score -= PHONETIC_SCORE.allSameTonePenalty;
    }
  } else if (useSandhi) {
    let sandhiPairs = 0;
    let nonSandhiRepeats = 0;
    for (let i = 1; i < len; i += 1) {
      const tone = syllables[i].tone;
      if (tone === syllables[i - 1].tone) {
        if (tone === 3) sandhiPairs += 1;
        else nonSandhiRepeats += 1;
      }
    }
    if (nonSandhiRepeats) score -= nonSandhiRepeats * PHONETIC_SCORE.repeatedTonePenalty;
    if (sandhiPairs) score -= sandhiPairs * Math.round(PHONETIC_SCORE.repeatedTonePenalty / 2);
  } else {
    let repeatedTones = 0;
    for (let i = 1; i < len; i += 1) {
      if (syllables[i].tone === syllables[i - 1].tone) repeatedTones += 1;
    }
    if (repeatedTones) score -= repeatedTones * PHONETIC_SCORE.repeatedTonePenalty;
  }

  let prev = splitPinyin(syllables[0].pinyin);
  let repeatedInitials = 0;
  let repeatedFinals = 0;
  let repeatedSyllables = 0;
  for (let i = 1; i < len; i += 1) {
    const cur = splitPinyin(syllables[i].pinyin);
    if (cur.initial && cur.initial === prev.initial) repeatedInitials += 1;
    if (cur.final === prev.final) repeatedFinals += 1;
    if (cur.plain === prev.plain) repeatedSyllables += 1;
    prev = cur;
  }
  if (repeatedInitials) score -= repeatedInitials * PHONETIC_SCORE.repeatedInitialPenalty;
  if (repeatedFinals) score -= repeatedFinals * PHONETIC_SCORE.repeatedFinalPenalty;
  if (repeatedSyllables) score -= repeatedSyllables * PHONETIC_SCORE.repeatedSyllablePenalty;
  return score < PHONETIC_SCORE.minimum ? PHONETIC_SCORE.minimum : score;
}

export function assessPhonetics(
  syllables: PhoneticSyllable[],
  options?: AssessPhoneticsOptions,
): PhoneticAssessment {
  const len = syllables.length;
  const useSandhi = Boolean(options?.toneSandhi);
  const initials = new Array<string>(len);
  const finals = new Array<string>(len);
  const plains = new Array<string>(len);
  const tones = new Array<number>(len);
  for (let i = 0; i < len; i += 1) {
    const part = splitPinyin(syllables[i].pinyin);
    initials[i] = part.initial;
    finals[i] = part.final;
    plains[i] = part.plain;
    tones[i] = syllables[i].tone;
  }
  const notes: string[] = [];
  let score = PHONETIC_SCORE.base;

  let allSameTone = len >= PHONETIC_SCORE.allSameToneMinimumLength;
  if (allSameTone) {
    const firstTone = tones[0];
    for (let i = 1; i < len; i += 1) {
      if (tones[i] !== firstTone) {
        allSameTone = false;
        break;
      }
    }
  }

  if (allSameTone) {
    if (useSandhi && tones[0] === 3) {
      score -= Math.round(PHONETIC_SCORE.allSameTonePenalty / 2);
      notes.push(`连续 ${len} 个音节均为上声，普通话连读触发上声变调，已按变调口径减轻扣分。`);
    } else {
      score -= PHONETIC_SCORE.allSameTonePenalty;
      notes.push(`连续 ${len} 个音节为同声调，节奏变化较少。`);
    }
  } else if (useSandhi) {
    let sandhiPairs = 0;
    let thirdRun = tones[0] === 3 ? 1 : 0;
    let longestRun = thirdRun;
    let nonSandhiRepeats = 0;
    for (let i = 1; i < len; i += 1) {
      thirdRun = tones[i] === 3 ? thirdRun + 1 : 0;
      if (thirdRun > longestRun) longestRun = thirdRun;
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

  let repeatedInitials = 0;
  for (let i = 1; i < len; i += 1) {
    if (initials[i] && initials[i] === initials[i - 1]) repeatedInitials += 1;
  }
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
