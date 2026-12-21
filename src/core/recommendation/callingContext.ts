import type { NamingCharacter } from '../../types';
import { splitPinyin } from '../naming/phonetic';
import { frequentSpokenPairs, readDialogue } from './dialogueContext';
import { hasPairedExamples } from './meaningContext';
import { minimumPairSamples, pairContext, soundKey } from './pairCatalog';
import { familiarSurname } from './surnameUsage';
import { independentExpressions } from './languageContext';

// Preserve ü and syllable boundaries. Only transfer readings with known
// tones, and only if the current character records agree with the index.
function plain(key: string) {
  return key.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c1-5]/gu, '');
}

const spoken = new Map<string, string[]>();
for (const word of frequentSpokenPairs()) {
  const key = soundKey(word);
  if (!/^\S+[1-5] \S+[1-5]$/u.test(key)) continue;
  const root = plain(key);
  spoken.set(root, [...(spoken.get(root) ?? []), word]);
}

const readings = new WeakMap<NamingCharacter, { key: string; root: string }>();

function reading(char: NamingCharacter) {
  const known = readings.get(char);
  if (known) return known;
  const key = char.pinyin.trim().toLowerCase().normalize('NFC') + char.tone;
  const value = { key, root: plain(key) };
  readings.set(char, value);
  return value;
}

const diminutive = soundKey('小');
const written = new Map<string, string[]>();
for (const word of independentExpressions()) {
  const key = soundKey(word);
  if (/^\S+[1-5] \S+[1-5]$/u.test(key)) written.set(key, [...(written.get(key) ?? []), word]);
}

export function attestedSound(first: NamingCharacter, last: NamingCharacter) {
  const key = reading(first).key + ' ' + reading(last).key;
  return soundKey(first.char + last.char) === key ? key : undefined;
}

export function writtenAlternative(key: string, given: string) {
  return written.get(key)?.find((word) => word !== given);
}

// The general rhythm score already counts identical finals. Compare
// different medials around the same open vowel and coda (ang/iang/uang)
// across the full call, including the final syllable of compound surnames.
export function echoesSurname(ending: string | undefined, last: NamingCharacter) {
  if (!ending) return false;
  const a = splitPinyin(ending).final;
  const b = splitPinyin(last.pinyin).final;
  const rhyme = (value: string) => value.match(/^[iu]?(a(?:i|o|ng?)?)$/u)?.[1];
  const root = rhyme(a);
  return a !== b && root !== undefined && root === rhyme(b);
}

export function spokenCall(surname: string, first: NamingCharacter, last: NamingCharacter) {
  const given = first.char + last.char;
  const left = reading(first);
  const right = reading(last);
  const alternatives = spoken.get(left.root + ' ' + right.root);
  const key = left.key + ' ' + right.key;
  let strongest: { strength: number; detail: string; ambiguity?: boolean } | undefined;
  if ((alternatives || left.key === diminutive) && soundKey(given) === key) {
    // A vocative needs an actual family name in the second position.
    const family = left.key === diminutive && familiarSurname(last.char);
    if (family) {
      strongest = { strength: family === last.char ? 2 : 1, ambiguity: family === last.char,
        detail: '单独叫名字时，听起来像在称呼“小' + family + '”' };
    }
    for (const word of alternatives ?? []) {
      if (word === given) continue;
      const [a, b] = [...word];
      const exact = soundKey(word) === key;
      // A difference in tone is only relevant when the other character
      // is retained verbatim. A common sound alone is insufficient.
      if (!exact && a !== first.char && b !== last.char) continue;
      const connected = readDialogue(surname, a, b, 0).boundary;
      const strength = Math.max(exact ? 2 : 1.5, Math.min(3, connected));
      if (strongest && strongest.strength > strength) continue;
      strongest = {
        strength, ambiguity: exact,
        detail: '名字和对话中常见的“' + word + '”' + (exact ? '同音' : '读音相近'),
      };
    }
  }

  return strongest;
}

// Other personal names can support the same reading even when the word
// appears in both dictionary entries. A single slot alone is not enough.
export function personalReadingSupport(coverage: number, affinity: number) {
  return Math.min(1, Math.max(coverage / (6 * minimumPairSamples), affinity / 0.25));
}

export function callingContext(surname: string, first: NamingCharacter, last: NamingCharacter, affinity: number) {
  const strongest = spokenCall(surname, first, last);
  const given = first.char + last.char;
  // An established personal reading or clear independent support for
  // this order outweighs examples under both dictionary headwords.
  if (!hasPairedExamples(given)) return strongest;
  const coverage = pairContext.evidence(first.char, last.char)?.surnames ?? 0;
  const confidence = personalReadingSupport(coverage, affinity);
  const strength = 1.5 * (1 - confidence);
  if (strength <= (strongest?.strength ?? 0)) return strongest;
  return { strength, detail: '两字也可连用作一个词，其他人名对这个字序的支持较弱' };
}
