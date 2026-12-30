import type {
  Bazi,
  BaziAnalysis,
  BirthInfo,
  CalendarResult,
  FavoriteNameRecord,
  GeneratedName,
  Gender,
  InputMode,
  NamingHistoryRecord,
  RecentNameViewRecord,
} from '../types';
import {
  MAX_NAMING_HISTORY,
  MAX_RECENT_VIEWS,
  type NamingPersistenceData,
} from '../core/storage/namingPersistenceCore';
import { initialNameFilters, type NameFilters } from './nameFilters';
import { canPreviewWarm, defaultSort } from '../core/recommendation/filters';

export interface NamingState extends NamingPersistenceData {
  inputMode: InputMode;
  surname: string;
  gender: Gender;
  birthInfo?: BirthInfo;
  calendarResult?: CalendarResult;
  bazi?: Bazi;
  analysis?: BaziAnalysis;
  nameFilters: NameFilters;
  generatedNames: GeneratedName[];
}

type NamingRecordAction =
  | { type: 'SET_FAVORITE'; payload: { record: FavoriteNameRecord; saved: boolean } }
  | { type: 'RECORD_NAME_VIEW'; payload: RecentNameViewRecord }
  | { type: 'ADD_NAMING_HISTORY'; payload: NamingHistoryRecord }
  | { type: 'CLEAR_NAMING_HISTORY' }
  | { type: 'CLEAR_RECENT_VIEWS' }
  | { type: 'RESET' };

export type NamingAction =
  | { type: 'SET_INPUT_MODE'; payload: InputMode }
  | { type: 'SET_SURNAME'; payload: string }
  | { type: 'SET_GENDER'; payload: Gender }
  | { type: 'SET_BIRTH_INFO'; payload: BirthInfo }
  | { type: 'SET_CALENDAR_RESULT'; payload: CalendarResult }
  | { type: 'CLEAR_BIRTH_RESULT' }
  | { type: 'SET_BAZI'; payload: Bazi }
  | { type: 'SET_ANALYSIS'; payload: BaziAnalysis }
  | { type: 'UPDATE_NAME_FILTERS'; payload: Partial<NameFilters> }
  | { type: 'SET_GENERATED_NAMES'; payload: GeneratedName[] }
  | { type: 'RESTORE_NAMING_HISTORY'; payload: NamingHistoryRecord }
  | { type: 'SYNC_NAMING_RECORDS'; payload: NamingPersistenceData }
  | NamingRecordAction;

const emptyNamingRecords: NamingPersistenceData = {
  favorites: [],
  namingHistory: [],
  recentViews: [],
};

export const initialNamingState: NamingState = {
  inputMode: 'birth',
  surname: '',
  gender: 'male',
  nameFilters: initialNameFilters,
  generatedNames: [],
  ...emptyNamingRecords,
};

export function isNamingRecordAction(action: NamingAction): action is NamingRecordAction {
  switch (action.type) {
    case 'SET_FAVORITE':
    case 'RECORD_NAME_VIEW':
    case 'ADD_NAMING_HISTORY':
    case 'CLEAR_NAMING_HISTORY':
    case 'CLEAR_RECENT_VIEWS':
    case 'RESET':
      return true;
    default:
      return false;
  }
}

// Check the affected records inside the write transaction. A different tab may
// have committed a change before its notification reaches the visible list.
export function canApplyRecordAction(
  data: NamingPersistenceData,
  displayed: NamingPersistenceData | undefined,
  action: NamingRecordAction,
): boolean {
  const unchanged = (key: keyof NamingPersistenceData) =>
    !!displayed && JSON.stringify(data[key]) === JSON.stringify(displayed[key]);
  switch (action.type) {
    case 'CLEAR_NAMING_HISTORY':
      return unchanged('namingHistory');
    case 'CLEAR_RECENT_VIEWS':
      return unchanged('recentViews');
    case 'RESET':
      return unchanged('favorites') && unchanged('namingHistory') && unchanged('recentViews');
    case 'SET_FAVORITE': {
      if (action.payload.saved) return true;
      const id = action.payload.record.name.id;
      const favorite = (records: NamingPersistenceData) => records.favorites.find((item) => item.name.id === id);
      return !!displayed && JSON.stringify(favorite(data)) === JSON.stringify(favorite(displayed));
    }
    default:
      return true;
  }
}

export function updateNamingRecords(
  data: NamingPersistenceData,
  action: NamingRecordAction,
): NamingPersistenceData {
  switch (action.type) {
    case 'SET_FAVORITE': {
      const { record, saved } = action.payload;
      const exists = data.favorites.some(({ name }) => name.id === record.name.id);
      if (exists === saved) return data;
      const favorites = saved
        ? [record, ...data.favorites]
        : data.favorites.filter(({ name }) => name.id !== record.name.id);
      return { ...data, favorites };
    }
    case 'RECORD_NAME_VIEW':
      return {
        ...data,
        recentViews: [
          action.payload,
          ...data.recentViews.filter(({ name }) => name.id !== action.payload.name.id),
        ].slice(0, MAX_RECENT_VIEWS),
      };
    case 'ADD_NAMING_HISTORY':
      return {
        ...data,
        namingHistory: [
          action.payload,
          ...data.namingHistory.filter(({ id }) => id !== action.payload.id),
        ].slice(0, MAX_NAMING_HISTORY),
      };
    case 'CLEAR_NAMING_HISTORY':
      return { ...data, namingHistory: [] };
    case 'CLEAR_RECENT_VIEWS':
      return { ...data, recentViews: [] };
    case 'RESET':
      return emptyNamingRecords;
  }
}

export function namingReducer(
  state: NamingState,
  action: NamingAction,
): NamingState {
  switch (action.type) {
    case 'SET_INPUT_MODE':
      return { ...state, inputMode: action.payload };
    case 'SET_SURNAME':
      return action.payload === state.surname ? state
        : { ...state, surname: action.payload, nameFilters: initialNameFilters, generatedNames: [] };
    case 'SET_GENDER':
      return action.payload === state.gender ? state
        : { ...state, gender: action.payload, nameFilters: initialNameFilters, generatedNames: [] };
    case 'SET_BIRTH_INFO':
      return { ...state, birthInfo: action.payload };
    case 'SET_CALENDAR_RESULT':
      return { ...state, calendarResult: action.payload };
    case 'CLEAR_BIRTH_RESULT':
      return {
        ...state,
        birthInfo: undefined,
        calendarResult: undefined,
      };
    case 'SET_BAZI':
      return {
        ...state,
        bazi: action.payload,
        analysis: undefined,
        nameFilters: initialNameFilters,
        generatedNames: [],
      };
    case 'SET_ANALYSIS':
      return { ...state, analysis: action.payload };
    case 'UPDATE_NAME_FILTERS': {
      const nameFilters = { ...state.nameFilters, ...action.payload };
      const genderChanged = (nameFilters.gender ?? state.gender) !== (state.nameFilters.gender ?? state.gender);
      if (nameFilters.warmPreview && !canPreviewWarm(nameFilters, nameFilters.gender ?? state.gender)) {
        delete nameFilters.warmPreview;
      }
      if (nameFilters.mode === 'combined' || genderChanged) nameFilters.favoritePreference = undefined;
      if (!nameFilters.preferDistinct || genderChanged) nameFilters.styleExamples = undefined;
      if (nameFilters.sortBy === 'element' && !state.analysis?.namingTendencies?.length) {
        nameFilters.sortBy = defaultSort(nameFilters.mode, nameFilters.scoreWeights);
      }
      return { ...state, nameFilters };
    }
    case 'SET_GENERATED_NAMES':
      return { ...state, generatedNames: action.payload };
    case 'SET_FAVORITE':
    case 'RECORD_NAME_VIEW':
    case 'ADD_NAMING_HISTORY':
    case 'CLEAR_NAMING_HISTORY':
    case 'CLEAR_RECENT_VIEWS':
      return { ...state, ...updateNamingRecords(state, action) };
    case 'SYNC_NAMING_RECORDS':
      return { ...state, quarantinedCount: 0, ...action.payload };
    case 'RESTORE_NAMING_HISTORY':
      return {
        ...state,
        inputMode: action.payload.inputMode,
        surname: action.payload.surname,
        gender: action.payload.gender,
        birthInfo: action.payload.birthInfo,
        calendarResult: action.payload.calendarResult,
        bazi: action.payload.bazi,
        analysis: action.payload.analysis,
        nameFilters: initialNameFilters,
        generatedNames: [],
      };
    case 'RESET':
      return initialNamingState;
  }
}
