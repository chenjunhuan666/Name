import {
  GENERATOR_LIMITS,
  V3_DIVERSITY_LIMITS,
} from '../../../config/namingScore';
import type {
  CharacterPronunciation,
  ClassicReference,
  ClassicWork,
  ElementTendency,
  GeneratedName,
  HomophoneAssessment,
  NamingCharacter,
  NamingPreference,
  SemanticPairAssessment,
} from '../../../types';
import { resolveSurnamePronunciations } from '../../../data/surnamePronunciations';
import { createClassicPhraseIndex } from '../../classics/classicRepository';
import { rerankForDiversity } from '../diversity';
import { passesHomophoneFilter } from '../filters/homophoneFilter';
import { passesPairFilter } from '../filters/pairFilter';
import { assessHomophone } from '../homophone';
import { assessPhonetics } from '../phonetic';
import { scoreName, scoreNameV3 } from '../scorer';
import { assessSemanticPair, assessSemanticPairV3, assessSemanticPairRepair } from '../semanticPair';
import { scoreNamingCharacter } from './buckets';

export interface PairSearchOptions {
  surname: string;
  characters: readonly NamingCharacter[];
  tendencies?: ElementTendency[];
  pronunciations?: CharacterPronunciation[];
  classicWorks?: ClassicWork[];
  preference?: NamingPreference;
  limit: number;
  beamWidthPerFirst: number;
  rankingModel?: 'v2' | 'v3' | 'repair';
  traceGivenNames?: readonly string[];
  surnameReadings?: boolean;
  toneSandhi?: boolean;
}

export interface PairTrace {
  pairEligible: boolean;
  beamSelected: boolean;
  scored: boolean;
  rankBeforeDiversity: number | null;
  finalRank: number | null;
  stoppedAt: 'pair-filter' | 'classic-filter' | 'homophone-filter' | 'beam' | 'score' | 'retained-capacity' | 'diversity' | 'returned';
}

export interface PairSearchResult {
  names: GeneratedName[];
  consideredPairCount: number;
  beamCandidateCount: number;
  fullScoreCandidateCount: number;
  retrievedGivenNames: string[];
  traces: Record<string, PairTrace>;
}

interface BeamCandidate {
  first: NamingCharacter;
  second: NamingCharacter;
  classic?: ClassicReference;
  semantic: SemanticPairAssessment;
  homophone: HomophoneAssessment;
  cheapScore: number;
}

function primaryElements(character: NamingCharacter) {
  return Array.isArray(character.element)
    ? character.element
    : [character.element];
}

function createNameId(fullName: string): string {
  return [...fullName]
    .map((character) => character.codePointAt(0)?.toString(16) ?? '')
    .join('-');
}

function compareNames(left: GeneratedName, right: GeneratedName): number {
  return (
    right.score - left.score ||
    right.scoreBreakdown.phonetic - left.scoreBreakdown.phonetic ||
    right.scoreBreakdown.element - left.scoreBreakdown.element ||
    left.givenName.localeCompare(right.givenName, 'zh-CN')
  );
}

function matchesClassicPreference(
  classic: ClassicReference | undefined,
  preference: NamingPreference['classicPreference'],
): boolean {
  if (!preference || preference === 'none') {
    return true;
  }
  if (!classic) {
    return false;
  }

  const sourceGroups: Record<
    Exclude<NamingPreference['classicPreference'], undefined | 'none'>,
    string[]
  > = {
    shijing: ['shijing'],
    chuci: ['chuci'],
    confucian: ['lunyu', 'mengzi', 'zhouyi'],
    taoist: ['zhuangzi'],
    tang: ['tang'],
    song: ['songci'],
  };
  return sourceGroups[preference].includes(classic.source);
}

export function cheapPairScore(
  first: NamingCharacter,
  second: NamingCharacter,
  semanticScore: number,
  tendencies?: ElementTendency[],
  preference?: NamingPreference,
): number {
  const characterScore =
    scoreNamingCharacter(first, tendencies, preference) +
    scoreNamingCharacter(second, tendencies, preference);
  const toneDifference = first.tone === second.tone ? 0 : 20;
  const styleOverlap = first.styleTags.some((style) =>
    second.styleTags.includes(style),
  )
    ? 10
    : 0;
  return characterScore + semanticScore * 5 + toneDifference + styleOverlap;
}

function buildGeneratedName(
  candidate: BeamCandidate,
  context: {
    surname: string;
    surnamePinyin: string[];
    surnameSyllables: { pinyin: string; tone: number }[];
    surnamePinyinDisplay: string;
    surnameTones: CharacterPronunciation['tone'][];
    surnameStrokes: number[];
    hasCompleteSurnamePronunciation: boolean;
    tendencies?: ElementTendency[];
    rankingModel: 'v2' | 'v3' | 'repair';
    toneSandhi?: boolean;
  },
): GeneratedName {
  const { first, second, classic, semantic: semanticAssessment, homophone: homophoneAssessment } = candidate;
  const givenName = first.char + second.char;
  const givenPinyin = [first.pinyin, second.pinyin];
  const phoneticAssessment = assessPhonetics(
    [
      ...context.surnameSyllables,
      { pinyin: first.pinyin, tone: first.tone },
      { pinyin: second.pinyin, tone: second.tone },
    ],
    { toneSandhi: context.toneSandhi },
  );
  if (!context.hasCompleteSurnamePronunciation) {
    phoneticAssessment.notes.push(
      '姓氏读音未完整收录，音律分仅基于已知读音与名字两字。',
    );
  }
  const scoring = (context.rankingModel === 'v3' ? scoreNameV3 : scoreName)({
    characters: [first, second],
    tendencies: context.tendencies,
    phonetic: phoneticAssessment,
    homophone: homophoneAssessment,
    surnameStrokes: context.surnameStrokes,
    classic,
    semantic: semanticAssessment,
  });
  const elements = [...primaryElements(first), ...primaryElements(second)];
  const styleTags = [...new Set([...first.styleTags, ...second.styleTags])];
  const fullName = context.surname + givenName;

  return {
    id: createNameId(fullName),
    surname: context.surname,
    givenName,
    fullName,
    pinyin: `${context.surnamePinyinDisplay} ${givenPinyin[0]} ${givenPinyin[1]}`,
    tones: [...context.surnameTones, first.tone, second.tone],
    elements,
    characters: [first, second],
    meaning: `${first.char}：${first.meaning}；${second.char}：${second.meaning}`,
    styleTags,
    score: scoring.score,
    scoreBreakdown: scoring.scoreBreakdown,
    scoreExplanations: scoring.scoreExplanations,
    phoneticAssessment,
    homophoneAssessment,
    semanticAssessment,
    recommendation: `${elements.join('、')}按当前起名倾向参与匹配；${semanticAssessment.notes[0]}；${phoneticAssessment.notes[0]}普通话基础负面谐音库未发现精确命中。${classic ? `${classic.level} 级文化关联见${classic.display}。` : '当前典籍语料未发现可核对文化关联。'}`,
    classic,
  };
}

export function searchNamePairs({
  surname,
  characters,
  tendencies,
  pronunciations = [],
  classicWorks = [],
  preference,
  limit,
  beamWidthPerFirst,
  rankingModel = 'v2',
  traceGivenNames = [],
  surnameReadings = false,
  toneSandhi = false,
}: PairSearchOptions): PairSearchResult {
  const normalizedSurname = surname.trim();
  const safeBeamWidth = Math.max(1, Math.floor(beamWidthPerFirst));
  const pronunciationMap = surnameReadings
    ? undefined
    : new Map(pronunciations.map((item) => [item.char, item]));
  const classicPhraseIndex = createClassicPhraseIndex(classicWorks);
  const surnamePronunciations = surnameReadings
    ? resolveSurnamePronunciations(normalizedSurname, pronunciations)
    : [...normalizedSurname]
        .map((character) => pronunciationMap!.get(character))
        .filter((item): item is CharacterPronunciation => Boolean(item));
  const surnamePinyin = surnamePronunciations.map(({ pinyin }) => pinyin);
  const surnameStrokes = surnamePronunciations
    .map(({ strokes }) => strokes)
    .filter((value): value is number => typeof value === 'number');
  const hasCompleteSurnamePronunciation =
    surnamePronunciations.length === [...normalizedSurname].length;
  const surnameSyllables = surnamePronunciations.map(({ pinyin, tone }) => ({
    pinyin,
    tone,
  }));
  const surnamePinyinDisplay = hasCompleteSurnamePronunciation
    ? surnamePinyin.join(' ')
    : normalizedSurname;
  const surnameTones = surnamePronunciations.map(({ tone }) => tone);
  const evaluateSemantic = rankingModel === 'repair'
    ? assessSemanticPairRepair
    : rankingModel === 'v3'
      ? assessSemanticPairV3
      : assessSemanticPair;
  const beam: BeamCandidate[] = [];
  let consideredPairCount = 0;
  const traces: Record<string, PairTrace> = {};
  const tracked = !traceGivenNames.length ? undefined : new Set(traceGivenNames);

  for (const first of characters) {
    const firstScore = scoreNamingCharacter(first, tendencies, preference);
    const perFirst: BeamCandidate[] = [];
    for (const second of characters) {
      consideredPairCount += 1;
      const givenName = first.char + second.char;
      const trace: PairTrace | undefined = tracked?.has(givenName) ? {
        pairEligible: false, beamSelected: false, scored: false,
        rankBeforeDiversity: null, finalRank: null, stoppedAt: 'pair-filter',
      } : undefined;
      if (trace) traces[givenName] = trace;
      const semantic = evaluateSemantic(first, second);
      if (!passesPairFilter(first, second, semantic, preference)) {
        continue;
      }
      const classic = classicPhraseIndex.get(givenName);
      if (!matchesClassicPreference(classic, preference?.classicPreference)) {
        if (trace) trace.stoppedAt = 'classic-filter';
        continue;
      }
      // Full-name hard rejects must never consume the limited Beam quota.
      const homophone = assessHomophone(surnamePinyin, [first.pinyin, second.pinyin]);
      if (!passesHomophoneFilter(homophone)) {
        if (trace) trace.stoppedAt = 'homophone-filter';
        continue;
      }
      if (trace) { trace.pairEligible = true; trace.stoppedAt = 'beam'; }
      const toneDifference = first.tone === second.tone ? 0 : 20;
      const styleOverlap = first.styleTags.some((style) =>
        second.styleTags.includes(style),
      )
        ? 10
        : 0;
      const cheapScore =
        firstScore +
        scoreNamingCharacter(second, tendencies, preference) +
        semantic.score * 5 +
        toneDifference +
        styleOverlap;
      perFirst.push({
        first,
        second,
        classic,
        semantic,
        homophone,
        cheapScore,
      });
    }
    perFirst
      .sort(
        (left, right) =>
          right.cheapScore - left.cheapScore ||
          left.second.char.localeCompare(right.second.char, 'zh-CN'),
      )
      .slice(0, safeBeamWidth)
      .forEach((candidate) => beam.push(candidate));
  }

  const generated: GeneratedName[] = [];
  const retainedCapacity = Math.max(
    limit * GENERATOR_LIMITS.retainedBufferFactor,
    limit,
  );
  for (const candidate of beam) {
    const trace = traces[candidate.first.char + candidate.second.char];
    if (trace) { trace.beamSelected = true; trace.stoppedAt = 'score'; }
    const name = buildGeneratedName(candidate, {
      surname: normalizedSurname,
      surnamePinyin,
      surnameSyllables,
      surnamePinyinDisplay,
      surnameTones,
      surnameStrokes,
      hasCompleteSurnamePronunciation,
      tendencies,
      rankingModel,
      toneSandhi,
    });
    generated.push(name);
    if (trace) { trace.scored = true; trace.stoppedAt = 'retained-capacity'; }
    if (
      generated.length >=
      retainedCapacity * GENERATOR_LIMITS.compactionTriggerFactor
    ) {
      generated.sort(compareNames).splice(retainedCapacity);
    }
  }

  const sorted = generated.sort(compareNames).slice(0, retainedCapacity);
  const names = rerankForDiversity(sorted, limit, rankingModel !== 'v2' ? V3_DIVERSITY_LIMITS : undefined);
  sorted.forEach((name, index) => {
    const trace = traces[name.givenName];
    if (trace) { trace.rankBeforeDiversity = index + 1; trace.stoppedAt = 'diversity'; }
  });
  names.forEach((name, index) => {
    const trace = traces[name.givenName];
    if (trace) { trace.finalRank = index + 1; trace.stoppedAt = 'returned'; }
  });
  return {
    names,
    traces,
    consideredPairCount,
    beamCandidateCount: beam.length,
    fullScoreCandidateCount: beam.length,
    retrievedGivenNames: beam.map(
      ({ first, second }) => first.char + second.char,
    ),
  };
}
