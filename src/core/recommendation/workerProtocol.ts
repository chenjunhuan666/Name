import type { ElementTendency, ExplanationBundle, GeneratedName, NamingCharacter } from '../../types';
import type { conversationExamples } from './conversation';
import type { usageProfile } from './usageProfile';
import type { NameFilters } from './filters';
import type { RecommendationMode, RecommendationResult } from './index';
import type { RecommendationFilters, RecommendationLibrary } from './presentation';

export interface RecommendationInput {
  surname: string;
  tendencies: ElementTendency[] | undefined;
  mode: RecommendationMode;
  filters: RecommendationFilters;
}

type RecommendationView = Pick<NameFilters, 'sortBy' | 'visibleLimit'>;

export interface RecommendationJob extends RecommendationView {
  library: RecommendationLibrary;
  input: RecommendationInput;
}

export type RecommendationLibraryPatch = Partial<RecommendationLibrary>;

export interface RecommendationWorkerRequest extends RecommendationView {
  id: number;
  generationId: number;
  library?: RecommendationLibraryPatch;
  input: RecommendationInput;
}

export interface RecommendationViewResult extends RecommendationResult {
  notices: Record<string, NameNotice>;
  filteredCharacterCount: number;
  visibleCharacters: NamingCharacter[];
  visibleNames: GeneratedName[];
}

export type RecommendationOutcome =
  | { result: RecommendationViewResult; error?: never }
  | { result?: never; error: string };

export type RecommendationWorkerResponse = RecommendationOutcome & { id: number };

export interface NameNotice {
  warning?: string;
  usage?: ReturnType<typeof usageProfile>;
}

export interface NameDetailRequest {
  kind: 'detail';
  id: number;
  name: GeneratedName;
}

export interface NameDetailResponse extends NameNotice {
  kind: 'detail';
  id: number;
  explanations?: ExplanationBundle;
  examples?: ReturnType<typeof conversationExamples>;
  minimumPairSamples?: number;
  error?: string;
}
