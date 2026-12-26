import { createContext } from 'react';
import type { Dispatch } from 'react';
import type { NamingAction, NamingState } from './namingStore';

export interface NamingContextValue {
  state: NamingState;
  dispatch: Dispatch<NamingAction>;
  loadingRecords: boolean;
  recordsReady: boolean;
  markInputEdited: () => void;
}

export const NamingContext = createContext<NamingContextValue | undefined>(
  undefined,
);
