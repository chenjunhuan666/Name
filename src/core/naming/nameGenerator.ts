import type {
  CharacterPronunciation,
  ClassicReference,
  ClassicWork,
  ElementTendency,
  GeneratedName,
  NamingCharacter,
  NamingPreference,
  SemanticPairAssessment,
} from '../../types';
import { FEATURES } from '../../config/featureFlags';
import { GENERATOR_LIMITS } from '../../config/namingScore';
import { createClassicPhraseIndex, matchesClassicSource } from '../classics/classicRepository';
import { rerankForDiversity } from './diversity';
import { filterCharacterPool } from './filters/characterFilter';
import { passesHomophoneFilter } from './filters/homophoneFilter';
import { passesPairFilter } from './filters/pairFilter';
import { passesRarityFilter } from './filters/rarityFilter';
import { assessHomophone } from './homophone';
import { assessPhonetics } from './phonetic';
import { scoreName } from './scorer';
import { assessSemanticPair } from './semanticPair';
import { rankNamingCharacters } from './retrieval/buckets';
import { generateNamesV3 } from './retrieval';
import { attachNameExplanations } from '../explanation/nameExplanation';
import { resolveSurnamePronunciations } from '../../data/surnamePronunciations';
import { isValidSurname } from '../validators/surnameValidator';

export { rankNamingCharacters } from './retrieval/buckets';

export interface GenerateNamesOptions {
  surname: string;
  characters: NamingCharacter[];
  tendencies?: ElementTendency[];
  pronunciations?: CharacterPronunciation[];
  classicWorks?: ClassicWork[];
  preference?: NamingPreference;
  limit?: number;
}

function createNameId(fullName: string): string {
  return [...fullName]
    .map((character) => character.codePointAt(0)?.toString(16) ?? '')
    .join('-');
}

function primaryElements(character: NamingCharacter) {
  return Array.isArray(character.element)
    ? character.element
    : [character.element];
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
  return Boolean(classic && matchesClassicSource(classic.source, preference));
}

export function createPairVerifierV2({
  surname,
  tendencies,
  pronunciations = [],
  classicWorks = [],
  preference,
  surnameReadings = false,
  toneSandhi = false,
}: Omit<GenerateNamesOptions, 'characters' | 'limit'> & {
  surnameReadings?: boolean;
  toneSandhi?: boolean;
}) {
  const normalizedSurname = surname.trim();
  const validSurname = isValidSurname(normalizedSurname);
  const classicPhraseIndex = createClassicPhraseIndex(classicWorks);
  const pronunciationMap = surnameReadings
    ? undefined
    : new Map(pronunciations.map((item) => [item.char, item]));
  const surnamePronunciations = surnameReadings
    ? resolveSurnamePronunciations(normalizedSurname, pronunciations)
    : [...normalizedSurname]
        .map((character) => pronunciationMap!.get(character))
        .filter((item): item is CharacterPronunciation => Boolean(item));
  const hasCompleteSurnamePronunciation =
    surnamePronunciations.length === [...normalizedSurname].length;
  const surnamePinyin = surnamePronunciations.map(({ pinyin }) => pinyin);
  const surnameSyllables = surnamePronunciations.map(({ pinyin, tone }) => ({
    pinyin,
    tone,
  }));
  const surnameStrokes = surnamePronunciations
    .map(({ strokes }) => strokes)
    .filter((value): value is number => typeof value === 'number');
  const surnamePinyinDisplay = hasCompleteSurnamePronunciation
    ? surnamePinyin.join(' ')
    : normalizedSurname;
  const surnameTones = surnamePronunciations.map(({ tone }) => tone);
  const excluded = new Set(preference?.excludeCharacters ?? []);
  const excludedStyles = new Set<string>(preference?.excludeStyles ?? []);

  function isEligibleCharacter(character: NamingCharacter): boolean {
    return (
      [...character.char].length === 1 &&
      !character.negative &&
      !excluded.has(character.char) &&
      !character.styleTags.some((style) => excludedStyles.has(style)) &&
      passesRarityFilter(character, preference)
    );
  }

  return function verifyPair(
    firstCharacter: NamingCharacter,
    secondCharacter: NamingCharacter,
    precomputedSemantic?: SemanticPairAssessment,
    skipCharacterEligibility = false,
  ): GeneratedName | undefined {
    if (!validSurname) {
      return undefined;
    }
    if (
      !skipCharacterEligibility &&
      (!isEligibleCharacter(firstCharacter) || !isEligibleCharacter(secondCharacter))
    ) {
      return undefined;
    }

    const semanticAssessment =
      precomputedSemantic ?? assessSemanticPair(firstCharacter, secondCharacter);
    if (
      !passesPairFilter(
        firstCharacter,
        secondCharacter,
        semanticAssessment,
        preference,
      )
    ) {
      return undefined;
    }

    const givenName = firstCharacter.char + secondCharacter.char;
    const classic = classicPhraseIndex.get(givenName);
    if (!matchesClassicPreference(classic, preference?.classicPreference)) {
      return undefined;
    }

    const givenPinyin = [firstCharacter.pinyin, secondCharacter.pinyin];
    const homophoneAssessment = assessHomophone(surnamePinyin, givenPinyin);
    if (!passesHomophoneFilter(homophoneAssessment)) {
      return undefined;
    }

    const phoneticAssessment = assessPhonetics(
      [
        ...surnameSyllables,
        { pinyin: firstCharacter.pinyin, tone: firstCharacter.tone },
        { pinyin: secondCharacter.pinyin, tone: secondCharacter.tone },
      ],
      { toneSandhi },
    );
    if (!hasCompleteSurnamePronunciation) {
      phoneticAssessment.notes.push(
        '姓氏读音未完整收录，音律分仅基于已知读音与名字两字。',
      );
    }

    const scoring = scoreName({
      characters: [firstCharacter, secondCharacter],
      tendencies,
      phonetic: phoneticAssessment,
      homophone: homophoneAssessment,
      surnameStrokes,
      classic,
      semantic: semanticAssessment,
    });
    const fullName = normalizedSurname + givenName;
    const elements = [
      ...primaryElements(firstCharacter),
      ...primaryElements(secondCharacter),
    ];
    const styleTags = [
      ...new Set([
        ...firstCharacter.styleTags,
        ...secondCharacter.styleTags,
      ]),
    ];

    return {
      id: createNameId(fullName),
      surname: normalizedSurname,
      givenName,
      fullName,
      pinyin: `${surnamePinyinDisplay} ${givenPinyin[0]} ${givenPinyin[1]}`,
      tones: [...surnameTones, firstCharacter.tone, secondCharacter.tone],
      elements,
      characters: [firstCharacter, secondCharacter],
      meaning: `${firstCharacter.char}：${firstCharacter.meaning}；${secondCharacter.char}：${secondCharacter.meaning}`,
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
  };
}

export function generateNamesV2({
  surname,
  characters,
  tendencies,
  pronunciations = [],
  classicWorks = [],
  preference,
  limit = GENERATOR_LIMITS.defaultResultLimit,
}: GenerateNamesOptions): GeneratedName[] {
  const normalizedSurname = surname.trim();
  if (
    !isValidSurname(normalizedSurname) ||
    characters.length < GENERATOR_LIMITS.minimumCharacterPool ||
    limit <= 0
  ) {
    return [];
  }

  const verifyPair = createPairVerifierV2({
    surname: normalizedSurname,
    tendencies,
    pronunciations,
    classicWorks,
    preference,
  });
  const eligibleCharacters = filterCharacterPool(characters, preference);
  const rankedCharacters = rankNamingCharacters(
    eligibleCharacters,
    tendencies,
    preference,
  );
  const firstPool = rankedCharacters.slice(0, GENERATOR_LIMITS.firstCharacterTopK);
  const secondPool = rankedCharacters.slice(0, GENERATOR_LIMITS.secondCharacterTopK);
  const generated: GeneratedName[] = [];
  const retainedCapacity = Math.max(
    limit * GENERATOR_LIMITS.retainedBufferFactor,
    limit,
  );

  firstPool.forEach((firstCharacter) => {
    secondPool.forEach((secondCharacter) => {
      const candidate = verifyPair(firstCharacter, secondCharacter, undefined, true);
      if (!candidate) {
        return;
      }

      generated.push(candidate);

      if (
        generated.length >=
        retainedCapacity * GENERATOR_LIMITS.compactionTriggerFactor
      ) {
        generated.sort(compareNames).splice(retainedCapacity);
      }
    });
  });

  const sorted = generated.sort(compareNames).slice(0, retainedCapacity);
  return rerankForDiversity(sorted, limit);
}

export function generateNames(options: GenerateNamesOptions): GeneratedName[] {
  const names = FEATURES.dynamicRetrieval
    ? generateNamesV3(options)
    : generateNamesV2(options);
  return attachNameExplanations(names, FEATURES.advancedExplanation);
}
