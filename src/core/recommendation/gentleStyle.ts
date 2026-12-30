import type { GeneratedName, NamingCharacter, NamingPreference, NamingStyle } from '../../types';
import { splitPinyin, type PhoneticSyllable } from '../naming/phonetic';
import { contemporarySupport } from './eraContext';
import { masculineBalance } from './everydayStyle';
import { readLanguage, type LanguageReading } from './languageContext';
import { meaningTerms } from './nameContext';
import { NATURAL_REFERENCE } from './naturalness';
import { pairContext, soundKey } from './pairCatalog';
import { surnameFit } from './surnameUsage';
import counts from './partner-gender.json';
import { hasSparsePair, stylePairs, supportedPairs } from './stylePairs';
import { gentleStyles, styleContrast, styleProfile, type StyleGender } from './styleEvidence';
import { matchStyle, styleAdmission } from './styleAdmission';
import { warmPeers } from './warmPeers';
import { familyAdjustment, familyReading, recentPair, recentPairs } from './familyFit';
import { malePairs, wholeMaleStyle } from './maleCohort';
import { literaryStyle } from './literaryStyle';

export { gentleStyles };

export interface StyleSource {
  library: NamingCharacter[];
  eligible: NamingCharacter[];
  style: NamingStyle;
  preview?: boolean;
}

export function selectStyleSource(
  source: StyleSource | undefined, preference: NamingPreference | undefined, options: StyleOptions,
) {
  if (!source || !preference || preference.includeCharacters?.length ||
      preference.excludeStyles?.includes(source.style) ||
      preference.styles.length !== 1 || source.style !== preference.styles[0] ||
      (preference.classicPreference && preference.classicPreference !== 'none')) return;
  const gender = preference.genderExpression;
  const { gentleStyle: enabled, styleGeneration, warmInference } = options;
  if (styleGeneration && !warmInference && (source.style === '温润' || source.style === '儒雅') &&
      (gender === 'masculine' || gender === 'feminine')) return { ...source, gender };
  if (gender === 'masculine' && enabled && (enabled === true || enabled.includes(source.style))) {
    return { ...source, gender: undefined };
  }
}

// The rare-pair sample skews male. Use its own background share, not
// 50:50, and shrink small counts towards the same baseline.
function maleSupport(slot: typeof counts.start) {
  const values = slot.counts.split(',').map(Number);
  const rate = counts.total[0] / (counts.total[0] + counts.total[1]);
  return new Map([...slot.letters].map((c, i) => {
    const m = values[2 * i], f = values[2 * i + 1];
    return [c, (m - (m + f) * rate) / (m + f + 12)];
  }));
}

const beginnings = maleSupport(counts.start);
const endings = maleSupport(counts.end);

// No gender-only rejection of a neutral name. An uncommon ending alone
// cannot outweigh strong evidence in the other position.
function uncertainty(a: string, b: string) {
  const { direct, start, end } = pairContext.genderHistory(a, b);
  if (direct !== 'neutral') return 0;
  const left = beginnings.get(a) ?? 0, right = endings.get(b) ?? 0;
  const missing = Math.max(0, 1 - (start.male + end.male) / 24);
  const conflict = Math.max(0, -right - Math.max(0, left) / 2);
  return Math.min(6, 2 * missing + 18 * conflict);
}

// A whole-name inference needs evidence independent of ordinary speech.
// Keep the old soft cost for direct style matches and for a signal in just
// one register. This decision needs the current surname's actual reading.
export function everydayConflict(reading: LanguageReading) {
  return reading.independent && !reading.usage && reading.slotCost > 0 &&
    reading.dialogue.position > 0 && reading.slotCost + reading.dialogue.position >= 3;
}

export interface StyleOptions {
  gentleStyle?: boolean | readonly NamingStyle[];
  styleGeneration?: true | 'supported';
  warmPeers?: boolean;
  familyFit?: 'catalog' | 'matched' | 'guarded';
  maleCohort?: 'catalog' | 'balanced';
  partnerModel?: 'supply' | 'contrast';
  literary?: 'supply' | 'matched';
  warmBalance?: boolean;
  warmInference?: boolean;
  styleContrast?: boolean;
  styleSupply?: boolean;
  warmModel?: 'cadence' | 'support';
  styleTail?: 'contrast' | 'guarded';
}

// Compare the surname with the entire call. A shared tone alone is
// weak evidence. Equal syllables and repeated contours matter more.
export function cadenceCost(surname: PhoneticSyllable, first: PhoneticSyllable, last: PhoneticSyllable) {
  const s = splitPinyin(surname.pinyin);
  if (!s.plain) return 0;
  function echo(other: PhoneticSyllable) {
    const p = splitPinyin(other.pinyin);
    if (!p.plain) return 0;
    if (s.plain === p.plain) return 3;
    const nasal = s.final.match(/ng?$/u)?.[0];
    const rhyme = s.final === p.final ? 1.5 : nasal && p.final.endsWith(nasal) ? 0.5 : 0;
    const onset = s.initial && s.initial === p.initial ? 0.75 : 0;
    return rhyme + onset + (surname.tone === other.tone ? 1 : 0);
  }
  const flat = first.tone === last.tone && surname.tone === first.tone;
  const sharedRegister = (surname.tone <= 2) === (first.tone <= 2) && (surname.tone <= 2) === (last.tone <= 2);
  return Math.min(4, echo(first) + echo(last) + Number(flat) + Number(sharedRegister));
}

// A report from three or four families is not enough on its own. Both
// positions must have other male partners in the disjoint main catalogue.
function corroborated(a: string, b: string) {
  const { direct, start, end } = pairContext.genderHistory(a, b);
  if (direct || Math.min(start.male, end.male) < 6) return false;
  const recent = contemporarySupport(a, b);
  return recent.either >= 0.5 && pairContext.tendency(a, 'first', 'masculine', b) >= -0.2 &&
    pairContext.tendency(b, 'last', 'masculine', a) > 0.1;
}

function build(library: NamingCharacter[], style: NamingStyle, options: StyleOptions, gender?: StyleGender) {
  const { warmBalance, warmInference, styleContrast: compare } = options;
  const infer = !!warmInference && style === '温润';
  const supportWarm = options.warmModel === 'support' && infer;
  const calibrated = options.warmModel === 'cadence' && infer;
  const experimental = supportWarm || calibrated;
  const warm = (warmBalance || infer) && style === '温润';
  const separation = gender || infer || (compare && style !== '温润') ? styleContrast(library, style, gender) : undefined;
  const sparse = gender && options.styleGeneration === 'supported';
  const modern = sparse && options.styleSupply && options.familyFit;
  const cohort = modern && gender === 'masculine' && options.maleCohort;
  const extra = !options.styleSupply || !separation ? undefined :
    cohort ? malePairs() : modern && gender ? recentPairs(gender) : sparse ? supportedPairs[gender] :
      gender === 'feminine' ? undefined : stylePairs;
  const isExtra = (a: string, b: string) => !!extra?.get(a)?.includes(b);
  const byChar = new Map(library.map((c) => [c.char, c]));
  const profile = styleProfile(library, style, gender);
  const { anchors } = profile;
  const related = new Set(library.filter((c) => gentleStyles.some((tag) => c.styleTags.includes(tag))).map((c) => c.char));
  const strong = new Set(library.filter((c) => c.styleTags.includes('大气')).map((c) => c.char));
  const admission = gender && styleAdmission(gender, profile, related, strong);
  const whole = cohort ? wholeMaleStyle(style, profile, strong, !!options.partnerModel) : undefined;
  const peers = options.warmPeers && style === '温润' && gender === 'masculine' && sparse && extra
    ? warmPeers(anchors, strong) : undefined;
  // A complete gloss is stronger than a substring. A different spelling
  // must retain a character in the same position and both Mandarin tones.
  const definitions = new Set(library.flatMap(meaningTerms).filter((term) => term.length === 2));
  const readings = new Map<string, string[]>();
  for (const term of definitions) {
    const key = soundKey(term);
    const words = readings.get(key) ?? [];
    words.push(term);
    readings.set(key, words);
  }

  function directMatch(a: string, b: string) {
    const first = anchors.has(a), last = anchors.has(b);
    const additional = isExtra(a, b);
    if (modern && additional && gender && !supportedPairs[gender].get(a)?.includes(b)) return false;
    const small = !!(additional && sparse && hasSparsePair(a, b));
    if (additional && !small && !corroborated(a, b)) return false;
    if (admission) {
      if (gender === 'masculine' && pairContext.expression(a, b) === 'neutral' && uncertainty(a, b) >= 0.5) return false;
      return admission.accepts(a, b, additional, small);
    }
    if (first && last) return true;
    if (!first && !last) {
      if (!infer) return false;
      const history = pairContext.genderHistory(a, b);
      if ((!additional && history.direct !== 'masculine') || Math.min(history.start.male, history.end.male) < 4) return false;
      if (strong.has(a) && strong.has(b)) return false;
      const { start, end, meaning } = profile.signal(a, b, !additional);
      // An understated contemporary pair may share only part of the
      // style signal. Both positions need independent male usage and
      // the ending must be attested in contemporary names as well.
      if (supportWarm && related.has(a) && related.has(b) &&
          Math.min(history.start.male, history.end.male) >= 8 &&
          contemporarySupport(a, b).ending >= 0.5 &&
          pairContext.tendency(b, 'last', 'masculine', a) > 0.2 &&
          Math.max(start, end, meaning) > 0.25 && start + end + meaning > -0.5) return true;
      // An indirect style match can also come from shared meanings.
      // Require both male slots and independent contemporary evidence
      // before relaxing the partner lift test.
      if (calibrated && meaning >= 0.5 && start + end + meaning > 0 &&
          Math.min(history.start.male, history.end.male) >= 12 && contemporarySupport(a, b).either === 1 &&
          pairContext.tendency(b, 'last', 'masculine', a) > 0.2 && pairContext.affinity(a, b) > 0) return true;
      // A positive meaning association can corroborate a milder partner
      // signal if both positions are independently attested in male names.
      if (extra && meaning > 0.25 && Math.max(start, end) > 0 && start + end >= -0.4) return true;
      return Math.max(start, end) > 0 && Math.max(start, end, meaning) > 0.18 && start + end + meaning > 0;
    }
    const direct = pairContext.expression(a, b);
    if (additional || direct === 'masculine') return true;
    return direct === 'neutral' && uncertainty(a, b) < 0.5 && (endings.get(b) ?? 0) > 0 &&
      pairContext.tendency(b, 'last', 'masculine', a) > 0;
  }

  const literary = cohort && style === '儒雅' && options.literary ? literaryStyle(profile, strong) : undefined;
  const evidence = peers || modern ? matchStyle(directMatch, isExtra, anchors, modern ? gender : undefined, peers, whole, literary)
    : undefined;
  // Cache accepts(a, b) on the immutable corpus profile so repeated requests
  // and multi-pass style searches avoid re-running admission/evidence checks.
  const acceptsCache = new Map<string, boolean>();
  function accepts(a: string, b: string) {
    const key = a + b;
    let allowed = acceptsCache.get(key);
    if (allowed === undefined) {
      allowed = evidence ? !!evidence.match(a, b) : directMatch(a, b);
      acceptsCache.set(key, allowed);
    }
    return allowed;
  }
  function assess(
    surname: string, a: string, b: string, reading = readLanguage(surname, a + b), ending?: PhoneticSyllable,
    knownFamilyTotal?: number,
  ) {
    const history = pairContext.genderHistory(a, b);
    const additional = isExtra(a, b);
    const soundsLike = readings.get(soundKey(a + b))?.some((word) => word[0] === a || word[1] === b);
    // A productive everyday construction needs corroboration across
    // registers. Do not penalise a conversational character in isolation.
    const slotPressure = Math.max(0, Math.min(reading.slotCost, reading.dialogue.position - 1));
    const phrase = (experimental ? 1.5 : 1) * Math.max(definitions.has(a + b) ? 6 : soundsLike ? 3 : 0,
      reading.independent && reading.link >= 2 ? Math.min(4, reading.link) : 0, 1.5 * slotPressure);
    if (admission && gender) {
      const match = evidence?.match(a, b);
      const indirect = match?.support;
      const network = match?.basis === 'network';
      const inferred = match?.basis === 'shared' || match?.basis === 'joint' || (network && !anchors.has(a) && !anchors.has(b));
      const mismatch = separation?.(a, b, history.direct === gender, inferred) ?? 0;
      // Compare evidence on the same scale for both inferred registers.
      // A direct tag in another register is still a reason to lower it.
      // Overlap with a related style can affect preference, but the
      // matched partners already establish an independent style signal.
      const gap = network ? mismatch / 4 : options.partnerModel && inferred && style === '儒雅' ? mismatch / 2 : mismatch;
      const fit = admission.assess(a, b, gap, phrase, indirect, inferred || network);
      const expression = (!!peers || !!modern) && (definitions.has(a + b) ||
        (reading.independent && reading.link >= 2 &&
          (phrase >= 3 || reading.link > reading.usage || reading.dialogue.expression >= 1)));
      // A single light echo is not a fault. Penalise accumulated echoes
      // only, with the actual last syllable of this request's surname.
      const left = byChar.get(a), right = byChar.get(b);
      const balanced = cohort === 'balanced';
      const contrast = balanced && options.partnerModel === 'contrast';
      const calibrated = !!literary && options.literary === 'matched';
      const echoes = ending && left && right ? cadenceCost(ending, left, right) : 0;
      const cadence = Math.max(0, echoes - 1) * (contrast ? 1 : 0.5);
      const matchFit = (modern === 'matched' || modern === 'guarded') && left && right
        ? familyReading(surname, ending, byChar.get(surname), left, right, reading, contrast, calibrated, knownFamilyTotal)
        : undefined;
      const { family, emphasis } = familyAdjustment(matchFit, fit.pairing,
        contrast ? 'contrast' : balanced ? 'balanced' : modern === 'guarded' ? 'guarded' : 'matched');
      const familyWeight = calibrated ? 2 : 1;
      return { ...fit, ...(indirect !== undefined && { indirect }), cost: fit.cost + cadence + familyWeight * family + emphasis,
        ...(cohort && match && { basis: match.basis }),
        ...(network && { breadth: match.breadth }),
        ...(contrast && { emphasis }),
        ...(calibrated && { familyWeight }),
        ...(matchFit && { transition: balanced ? matchFit.relative : matchFit.fit,
          recentUsage: matchFit.period, repetition: matchFit.repetition }),
        ...(modern === 'guarded' && { guarded: true }),
        ...(modern && { contemporary: recentPair(a, b, gender) }),
        inferred, additional, imbalance: 0, cadence, family,
        conflict: expression || ((inferred || network) && fit.pairing > 1.1) ||
          (indirect !== undefined && (phrase >= 2 || fit.pairing > 2 || fit.offStyle > 2)) ||
          (everydayConflict(reading) && (!anchors.has(a) || !anchors.has(b) || additional)) };
    }
    const partner = anchors.has(a) ? 1 : 0;
    const male = history.direct === 'masculine';
    const lift = male || additional ? profile.lift(a, b, partner, male) : 0;
    const contrast = related.has(partner ? b : a) ? 0 : 1.5 * (1 - Math.max(0, lift));
    const inferred = !anchors.has(a) && !anchors.has(b);
    const separationCost = (extra ? 0.7 : 1) * (separation?.(a, b, male) ?? 0);
    const strength = inferred && profile.signal(a, b, male);
    const supplement = strength ? Math.max(0.5, 2.5 - strength.start - strength.end - strength.meaning) :
      anchors.has(a) && anchors.has(b) ? 0 : 1 + contrast - 0.75 * lift;
    const offStyle = (experimental ? 0.7 : 1) * supplement + separationCost;
    const ambiguousEnd = Math.max(0, (history.end.female - history.end.male) /
      (history.end.female + history.end.male + 6));
    const first = pairContext.tendency(a, 'first', 'masculine', b);
    const last = pairContext.tendency(b, 'last', 'masculine', a);
    const uncertain = warm || separation ? Math.max(uncertainty(a, b),
      experimental ? 8 * Math.max(0, 0.5 - Math.max(first, last), 0.25 - last) : 0,
      10 * Math.min(ambiguousEnd, Math.max(0, -(endings.get(b) ?? 0))),
      history.direct === 'neutral' ? (infer ? 10 : 7) * Math.max(0, 1 - history.end.male / 16) : 0) : uncertainty(a, b);
    const recent = contemporarySupport(a, b);
    const dated = extra || warm ? 4 * (1 - recent.either) + (extra ? 5 : 4) * (1 - recent.ending)
      : (separation ? 1.65 : 1) * (2 * (1 - recent.either) + (1 - recent.ending));
    const affinity = pairContext.affinity(a, b);
    // Prefer one distinctive position over two emphatic ones. Discount
    // the effect if their other partners support this specific order.
    const emphatic = Math.max(0, Math.min(first, last) - 0.5) * Math.max(0, 1 - 3 * affinity);
    const clash = Math.max(0, -affinity) * Math.abs(first - last);
    const force = strong.has(b) ? Math.max(0, Math.min(first, last)) * (1 - Math.max(0, affinity)) : 0;
    const base = Math.min(4, Math.max(7 * emphatic, 10 * clash, 5 * force));
    // For the softest register a strongly masculine start plus another
    // strongly marked ending can swamp the style. Require independent
    // partners in both slots before treating the observed pair as typical.
    const support = Math.min(1, Math.log2(1 + Math.min(history.start.male, history.end.male)) / 5);
    const left = byChar.get(a), right = byChar.get(b);
    const marked = Math.max(0, Math.min(first, last) - 0.25) * (1 - Math.max(0, affinity));
    // With no direct style tag, require more than a familiar syllable.
    // A soft opening and an established male ending can complement one
    // another. An emphatic ending alone should not create the impression.
    const endingRisk = inferred ? 6 * Math.max(0, 0.35 - last) + (strong.has(b) ? 2 : 0) : 0;
    const pairing = warm && left && right ? Math.max(base, 7 * (1 - support), endingRisk,
      strong.has(b) && !related.has(b) ? 4 * (1 - Math.max(0, affinity)) : 0,
      masculineBalance(left, right, affinity),
      (inferred ? 13 : 9) * marked) : separation ? Math.max(base, 4 * (1 - support), 5 * marked, Math.min(4, -8 * last)) : base;
    // Avoid turning a productive opening into the default for every
    // surname. Both slots must stand on their other male partners.
    const breadth = experimental ? Math.log2((history.start.male + 8) / (history.end.male + 8)) : 0;
    const pressure = Math.max(0, Math.abs(breadth) - 1.5);
    // Do not reward a prolific warm opening paired with a strongly
    // marked or dated partner simply because the two words are positive.
    const double = strong.has(a) && strong.has(b);
    const imbalance = supportWarm
      ? Math.max(double ? 3 : 0, Math.min(3, pressure)) * Math.min(1, (dated + pairing) / 5)
      : 0.7 * Math.min(4, 1.5 * pressure);
    // A matching surname profile can soften a minor echo by at most one
    // point. The separate slot preference saturates on both sides. If
    // there is no profile all candidates receive the same neutral prior.
    const fit = experimental ? surnameFit(surname, a, b).total : 0;
    const sound = ending && left && right ? cadenceCost(ending, left, right) : 0;
    const cadence = supportWarm ? sound / 2 : Math.max(0, sound - Math.max(-1, Math.min(1, 2 * fit)));
    const family = experimental ? Math.min(3, Math.max(0, 1.5 - 4 * fit)) : 0;
    const cost = offStyle + Math.max(phrase, uncertain, dated, pairing) + imbalance + cadence + family;
    return { offStyle, uncertain, phrase, dated, pairing, cost, inferred, separationCost, additional, imbalance, cadence, family,
      conflict: (inferred || additional) && everydayConflict(reading) };
  }
  function tailCost(a: string, b: string, naturalness: number) {
    if (naturalness > NATURAL_REFERENCE) return 0;
    const gap = separation?.(a, b, pairContext.expression(a, b) === (gender ?? 'masculine')) ?? 0;
    return Math.min(2, NATURAL_REFERENCE + 1 - naturalness, Math.max(0, gap - 0.8));
  }
  return { accepts, assess, infer: infer || !!whole, extra, isExtra, tailCost, minimum: evidence?.minimum };
}

type Profile = ReturnType<typeof build>;
export type GentleContext = ReturnType<typeof gentleContext>;
const cache = new WeakMap<NamingCharacter[], Map<string, Profile>>();

export function gentleContext(library: NamingCharacter[], style: NamingStyle, settings: StyleOptions = {}, ending?: PhoneticSyllable,
  gender?: StyleGender, personalized = false) {
  const options = personalized ? { ...settings, familyFit: undefined } : settings;
  const styles = cache.get(library) ?? new Map<string, Profile>();
  const variant = style === '温润' ? options.warmInference ? 'inferred' : options.warmBalance ? 'warm' : style
    : options.styleContrast ? style + '-contrast' : style;
  const model = style === '温润' ? options.warmModel : undefined;
  const key = variant + (options.styleSupply ? '-extended' : '') + (model ? '-' + model : '') +
    (gender ? gender + options.styleGeneration + (options.familyFit ?? '') +
      (options.maleCohort ?? '') + (options.partnerModel ?? '') + (options.literary ?? '') : '') +
    (options.warmPeers && style === '温润' && gender === 'masculine' ? '-peers' : '');
  const context = styles.get(key) ?? build(library, style, options, gender);
  styles.set(key, context);
  cache.set(library, styles);
  // Only the corpus belongs in the cache. Bind the current pronunciation
  // and release policy separately for each request.
  const assess = (surname: string, a: string, b: string, reading?: LanguageReading, knownFamilyTotal?: number) =>
    context.assess(surname, a, b, reading,
      (model && context.infer) || (gender && options.styleGeneration === 'supported') ? ending : undefined,
      knownFamilyTotal);
  const minimum = context.minimum;
  return {
    ...context,
    assess,
    allowFallback: minimum && ((name: GeneratedName) => {
      const [a, b] = name.givenName;
      return (name.scoreBreakdown.modern ?? 0) >= minimum(a, b) && !assess(name.surname, a, b).conflict;
    }),
    tailCost: options.styleTail && options.styleContrast && style !== '温润' ? context.tailCost : undefined,
  };
}

// Compare only the spellings actually exchanged. Reordering existing
// names cannot pay for a weaker replacement or a shorter list.
export function improvesStyle(before: GeneratedName[], after: GeneratedName[], gentle: GentleContext) {
  if (before.length !== after.length) return false;
  function changes(rows: GeneratedName[], other: GeneratedName[]) {
    const known = new Set(other.map((n) => n.givenName));
    let modern = 0, risk = 0, gap = 0, phrase = 0;
    for (const n of rows) {
      if (known.has(n.givenName)) continue;
      const g = gentle.assess(n.surname, n.givenName[0], n.givenName[1]);
      modern += n.scoreBreakdown.modern ?? 0;
      risk += Math.max(g.uncertain, g.dated, g.pairing);
      phrase += g.phrase;
      gap += g.separationCost;
    }
    return { modern, risk, gap, phrase };
  }
  const outgoing = changes(before, after), incoming = changes(after, before);
  return incoming.gap < outgoing.gap && incoming.modern >= outgoing.modern &&
    incoming.risk <= outgoing.risk && incoming.phrase <= outgoing.phrase;
}
