/// <reference lib="webworker" />

import { recommendNames } from './index';
import { FEATURES } from '../../config/featureFlags';
import { explainNameForDisplay } from '../explanation/nameExplanation';
import { conversationExamples } from './conversation';
import { fullNameWarning } from './nameUsage';
import { minimumPairSamples } from './pairCatalog';
import { usageProfile } from './usageProfile';
import { prepareRecommendation, visibleRecommendations, type RecommendationLibrary } from './presentation';
import type {
  NameDetailRequest,
  NameDetailResponse,
  RecommendationViewResult,
  RecommendationWorkerRequest,
  RecommendationWorkerResponse,
} from './workerProtocol';

const worker = self as unknown as DedicatedWorkerGlobalScope;

let library: RecommendationLibrary | undefined;
let lastGeneration: {
  id: number;
  result: Omit<RecommendationViewResult, 'visibleNames'>;
} | undefined;

function describeName({ name, id }: NameDetailRequest): NameDetailResponse {
  try {
    const warning = fullNameWarning(name);
    return {
      kind: 'detail', id, warning, examples: conversationExamples(name),
      ...(FEATURES.advancedExplanation ? { explanations: explainNameForDisplay(name, warning) }
        : { usage: usageProfile(name.givenName), minimumPairSamples }),
    };
  } catch {
    return { kind: 'detail', id, error: '暂时无法补充姓名解读，仍可查看保存的姓名信息。' };
  }
}

worker.onmessage = ({ data }: MessageEvent<RecommendationWorkerRequest | NameDetailRequest>) => {
  if ('kind' in data) {
    worker.postMessage(describeName(data));
    return;
  }
  const { id, generationId, input, sortBy, visibleLimit } = data;
  const reply = (response: RecommendationWorkerResponse) => worker.postMessage(response);
  try {
    if (data.library) {
      const nextCharacters = data.library.characters ?? library?.characters ?? [];
      const nextPronunciations = data.library.pronunciations ?? library?.pronunciations ?? [];
      const nextClassicWorks = data.library.classicWorks ?? library?.classicWorks ?? [];
      if (
        !library ||
        library.characters !== nextCharacters ||
        library.pronunciations !== nextPronunciations ||
        library.classicWorks !== nextClassicWorks
      ) {
        library = {
          characters: nextCharacters,
          pronunciations: nextPronunciations,
          classicWorks: nextClassicWorks,
        };
        lastGeneration = undefined;
      }
    }
    if (!library) throw new Error('起名数据尚未加载。');

    if (lastGeneration?.id !== generationId) {
      const request = prepareRecommendation(library, input.surname, input.tendencies, input.filters);
      const result = recommendNames(request, input.mode);
      // Whole-name filters can select both characters outside the tagged
      // shortlist. Show the actual characters in the current generated batch.
      const characters = result.wholeStyleNote
        ? [...new Map(result.names.flatMap((name) => name.characters.map((c) => [c.char, c] as const))).values()]
        : request.characters;
      const showUsage = input.filters.preferDistinct || request.preference?.includeCharacters?.length === 2;
      lastGeneration = {
        id: generationId,
        result: {
          ...result,
          notices: Object.fromEntries([...result.names, ...result.alternatives ?? []].map((name) => [name.id, {
            warning: fullNameWarning(name),
            usage: showUsage ? usageProfile(name.givenName) : undefined,
          }])),
          filteredCharacterCount: characters.length,
          visibleCharacters: characters.slice(0, 30),
        },
      };
    }
    const result = lastGeneration.result;
    reply({ id, result: { ...result, visibleNames: visibleRecommendations(result.names, { sortBy, visibleLimit }) } });
  } catch (error) {
    reply({ id, error: error instanceof Error ? error.message : '姓名推荐计算失败。' });
  }
};
