import { assessSemanticRoleRelation, inferSemanticRoles } from '../../data/semanticRoles';
import type { NamingCharacter } from '../../types';
import { languageCosts, readLanguage } from './languageContext';
import { emphasisCost } from './meaningContext';
import { assessConversation } from './conversation';
import { callingContext, echoesSurname } from './callingContext';
import { pairContext, partnerSpread } from './pairCatalog';
import { surnameFit, surnamePreference } from './surnameUsage';

const senses = new WeakMap<NamingCharacter, ReturnType<typeof describe>>();

function describe(item: NamingCharacter) {
  // A shared style tag (e.g. 清雅) says little about the meaning of the pair.
  const roles = inferSemanticRoles({ ...item, styleTags: [] });
  const terms: string[] = item.meaning.match(/\p{Script=Han}{2,}/gu) ?? [];
  const concepts = new Set(terms.join(''));
  concepts.delete(item.char);
  const conceptList = Array.from(concepts);
  return { roles, terms, concepts, conceptList };
}

function sensesOf(item: NamingCharacter) {
  const cached = senses.get(item);
  if (cached) return cached;
  const result = describe(item);
  senses.set(item, result);
  return result;
}

export function meaningTerms(item: NamingCharacter): readonly string[] {
  return sensesOf(item).terms;
}

export function meaningRoles(item: NamingCharacter) {
  return sensesOf(item).roles;
}

type Senses = ReturnType<typeof describe>;

function commonConcepts(a: Senses, b: Senses) {
  let common = 0;
  const small = a.conceptList.length <= b.conceptList.length ? a.conceptList : b.conceptList;
  const large = a.conceptList.length <= b.conceptList.length ? b.concepts : a.concepts;
  for (let i = 0; i < small.length; i += 1) {
    if (large.has(small[i])) common++;
  }
  return common;
}

function sharedRole(a: Senses, b: Senses) {
  const ar = a.roles;
  const br = b.roles;
  for (let i = 0; i < ar.length; i += 1) {
    const role = ar[i];
    if (role !== 'abstract' && br.includes(role)) return true;
  }
  return false;
}

function hasSharedTerm(a: Senses, b: Senses) {
  const at = a.terms;
  const bt = b.terms;
  if (!at.length || !bt.length) return false;
  for (let i = 0; i < at.length; i += 1) {
    if (bt.includes(at[i])) return true;
  }
  return false;
}

// A radical on its own says little about meaning. Require a second
// connection in the definitions or roles before treating two characters
// as a strong echo, even when one of them is a surname.
function echoes(left: NamingCharacter, right: NamingCharacter, a: Senses, b: Senses) {
  const root = Boolean(left.radical && left.radical === right.radical);
  const gloss = commonConcepts(a, b) > 0 || a.concepts.has(right.char) || b.concepts.has(left.char);
  return Number(root) + Number(gloss) + Number(sharedRole(a, b));
}

// A repeated definition is strongest when the characters also share an
// image or a radical. A common radical or a broad tag alone is insufficient.
export function sharedImage(left: NamingCharacter, right: NamingCharacter) {
  const a = sensesOf(left);
  const b = sensesOf(right);
  const sameTerm = hasSharedTerm(a, b);
  const related = echoes(left, right, a, b) >= 2;
  if (sameTerm && related) return 1;
  return sameTerm || related ? 0.5 : 0;
}

function surnameMeaning(
  surname: string, entry: NamingCharacter | undefined, first: NamingCharacter, last: NamingCharacter,
  definitions: number,
) {
  if (surname.includes(last.char) || surname.includes(first.char)) return { repetition: 4, harmony: 0 };
  const prefix = surname + first.char;
  const linked = first.meaning.includes(prefix) || (entry?.char === surname && entry.meaning.includes(prefix));
  if (definitions && linked) return { repetition: 4, harmony: 0 };
  if (entry?.char !== surname) return { repetition: 0, harmony: 0 };

  const s = sensesOf(entry);
  const a = sensesOf(first);
  const b = sensesOf(last);
  const shared = s.roles.some((role) =>
    role !== 'abstract' && a.roles.includes(role) && b.roles.includes(role));
  const firstEcho = echoes(entry, first, s, a);
  const lastEcho = echoes(entry, last, s, b);
  const both = firstEcho > 0 && lastEcho > 0;
  const repeatedSense = commonConcepts(s, a) > 0 && commonConcepts(s, b) > 0;
  if (shared || repeatedSense || (both && firstEcho + lastEcho >= 3)) {
    return { repetition: 4, harmony: 0 };
  }
  // A whole name may repeat an image even when the individual glosses
  // differ. A weaker visual echo only moves a candidate within its peers.
  if (entry.radical && entry.radical === first.radical && entry.radical === last.radical) {
    return { repetition: 1.5, harmony: 0 };
  }

  const relA = assessSemanticRoleRelation(s.roles, a.roles);
  const relB = assessSemanticRoleRelation(s.roles, b.roles);
  const repeatsTheme = sharedRole(s, a) || sharedRole(s, b);
  const harmony = !repeatsTheme && !s.roles.includes('abstract') && relA !== 'conflicting' && relB !== 'conflicting'
    && ((relA === 'coherent' && !a.roles.includes('abstract')) || (relB === 'coherent' && !b.roles.includes('abstract')));
  return { repetition: 0, harmony: Number(harmony) };
}

interface ContextOptions {
  reading?: ReturnType<typeof readLanguage>;
  checkEmphasis?: boolean;
  ending?: string;
  conversationScoring?: boolean;
  familyBonus?: number;
}

export function assessNameContext(
  surname: string, first: NamingCharacter, last: NamingCharacter, surnameChar?: NamingCharacter,
  options: ContextOptions = {},
) {
  const { checkEmphasis = true, ending = surnameChar?.pinyin, conversationScoring } = options;
  const a = sensesOf(first);
  const b = sensesOf(last);
  const given = first.char + last.char;
  const reading = options.reading ?? readLanguage(surname, given);
  const affinity = pairContext.affinity(first.char, last.char);
  const conversation = conversationScoring ? assessConversation(surname, first, last, ending, affinity) : undefined;
  const calling = conversation ? conversation.cues.family : callingContext(surname, first, last, affinity);
  const echo = !conversation && echoesSurname(ending, last);
  const relation = assessSemanticRoleRelation(a.roles, b.roles);
  const sameTerm = hasSharedTerm(a, b);
  const definitions = Number(first.meaning.includes(given)) + Number(last.meaning.includes(given));
  const common = commonConcepts(a, b);
  const pair = pairContext.evidence(first.char, last.char);
  const recorded = Boolean(pair);
  const support = Math.max(0, pair?.strength ?? 0) / 4;
  const language = languageCosts(reading, recorded, surnamePreference(surname, first.char));
  const { repetition, harmony } = surnameMeaning(surname, surnameChar, first, last, definitions);
  const sameRadical = first.radical && first.radical === last.radical;
  const reference = a.concepts.has(last.char) || b.concepts.has(first.char);
  const sameSense = sameTerm || definitions === 2 || (common && reference);
  const repetitionCost = sameSense ? 4 : common && sameRadical ? 3
    : Math.min(3, common * 0.8 + definitions);
  // Conventional pairings can carry an echo naturally. With little direct
  // support, check if both characters normally fill the same role instead.
  const substitutes = pairContext.substitutes(first.char, last.char);
  const competing = Math.max(0, substitutes - 0.1) * (1 - support) * (sharedRole(a, b) || sameRadical ? 8 : 5);
  const emphasis = checkEmphasis && relation !== 'coherent' ? emphasisCost(first, last, affinity) : 0;
  const redundancy = Math.max(repetitionCost * (1 - support * 0.4), competing, emphasis,
    relation === 'repetitive' ? 1.5 * (1 - support) : 0);
  // Two characters that both occur in many widely used combinations
  // need some evidence of a specific connection to each other. One
  // familiar character alone never triggers this adjustment.
  const frequent = Math.min(partnerSpread(first.char), partnerSpread(last.char));
  const routine = frequent * (1 - Math.max(0, affinity)) * (1 - support * 0.5);
  // Slot preferences are included in the search upper bound. Two separately
  // favored letters must not offset a redundant three-character reading.
  const wholeName = Math.max(repetition, language.boundary);
  const conflict = Math.max(wholeName, emphasis);
  const slotBonus = conflict > 0 ? (options.familyBonus ?? surnameFit(surname, first.char, last.char).bonus) : 0;
  const overlap = slotBonus * Math.min(1, conflict / 4);
  const structure = relation === 'conflicting' ? 3
    : relation === 'fragment' && !recorded ? 2 : 0;
  return {
    affinity, relation, redundancy, emphasis, wholeName, harmony, language, calling, echo, conversation, substitutes, support, routine,
    sameSense, repetition,
    // All costs are nonnegative, so the lazy selector can still stop at
    // the current upper bound. Context can influence, never exclude, a name.
    penalty: (1 - affinity) * 2.25 + (1 - harmony) * 0.75 + wholeName + overlap + structure
      + language.position + Math.max(redundancy, routine, language.expression),
  };
}
