import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import {
  loadStoredNamingDataIfChanged,
  NAMING_STORAGE_KEY,
  updateNamingDataWithSnapshot,
  type NamingPersistenceData,
  type NamingSyncResult,
} from '../core/storage/namingPersistenceCore';
import { NamingContext } from './namingContext';
import {
  canApplyRecordAction,
  initialNamingState,
  isNamingRecordAction,
  namingReducer,
  updateNamingRecords,
  type NamingAction,
} from './namingStore';

export function NamingProvider({ children }: PropsWithChildren) {
  const [state, dispatchState] = useReducer(namingReducer, initialNamingState);
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [readFailed, setReadFailed] = useState(false);
  const [writeError, setWriteError] = useState('');
  const [slow, setSlow] = useState(false);
  const edited = useRef(false);
  const markInputEdited = useCallback(() => { edited.current = true; }, []);
  const changes = useRef<BroadcastChannel | undefined>(undefined);
  const pendingRead = useRef<Promise<NamingSyncResult> | undefined>(undefined);
  const lastSyncedRaw = useRef<string | undefined>(undefined);
  const writeChain = useRef<Promise<void>>(Promise.resolve());
  const initialized = useRef(false);
  const recordsReady = !loadingRecords && !readFailed;
  const recordsSnapshot = useRef<{ ready: boolean; data: NamingPersistenceData }>({
    ready: false,
    data: {
      favorites: initialNamingState.favorites,
      namingHistory: initialNamingState.namingHistory,
      recentViews: initialNamingState.recentViews,
    },
  });

  const acceptRecords = useCallback((records: NamingPersistenceData, raw?: string) => {
    // A committed transaction supersedes any earlier, still pending startup read.
    pendingRead.current = undefined;
    lastSyncedRaw.current = raw;
    recordsSnapshot.current = {
      ready: true,
      data: {
        favorites: records.favorites,
        namingHistory: records.namingHistory,
        recentViews: records.recentViews,
      },
    };
    dispatchState({ type: 'SYNC_NAMING_RECORDS', payload: records });
    if (!initialized.current && !edited.current && records.namingHistory[0]) {
      dispatchState({ type: 'RESTORE_NAMING_HISTORY', payload: records.namingHistory[0] });
    }
    initialized.current = true;
    setReadFailed(false);
    setLoadingRecords(false);
  }, []);

  const dispatch = useCallback((action: NamingAction) => {
    if (action.type !== 'SET_GENERATED_NAMES' && action.type !== 'SYNC_NAMING_RECORDS'
      && action.type !== 'RECORD_NAME_VIEW') markInputEdited();
    if (!isNamingRecordAction(action)) {
      dispatchState(action);
      return;
    }

    // Serialize writes within this tab so rapid consecutive actions see each
    // other's committed snapshot without false optimistic-concurrency conflicts.
    writeChain.current = writeChain.current.then(async () => {
      try {
        const current = recordsSnapshot.current;
        const displayed = current.ready ? current.data : undefined;
        let conflict = false;
        const snapshot = await updateNamingDataWithSnapshot((data) => {
          conflict = !canApplyRecordAction(data, displayed, action);
          return conflict ? data : updateNamingRecords(data, action);
        });
        if (snapshot) {
          acceptRecords(snapshot.data, snapshot.raw);
          if (conflict) {
            setWriteError('本地记录已更新，未执行删除。请核对最新记录后重试。');
            return;
          }
          if (action.type === 'RESET') dispatchState(action);
          if (action.type !== 'RECORD_NAME_VIEW') setWriteError('');
          try {
            changes.current?.postMessage(null);
          } catch {
            // Channel may already be closed during unmount; focus sync still recovers.
          }
        } else {
          const operation = action.type === 'SET_FAVORITE' ? (action.payload.saved ? '收藏' : '取消收藏')
            : action.type === 'ADD_NAMING_HISTORY' ? '保存起名记录'
            : action.type === 'RECORD_NAME_VIEW' ? '保存浏览记录' : '清空记录';
          setWriteError(operation + '失败。请检查浏览器存储权限和剩余空间后重试。');
        }
      } catch {
        setWriteError('本地记录保存异常，请重试。');
      }
    });
  }, [markInputEdited, acceptRecords]);

  const syncRecords = useCallback(() => {
    const knownRaw = recordsSnapshot.current.ready ? lastSyncedRaw.current : undefined;
    const request = loadStoredNamingDataIfChanged(knownRaw);
    pendingRead.current = request;
    void request.then((result) => {
      if (request !== pendingRead.current) return;
      if (result.status === 'unchanged') {
        pendingRead.current = undefined;
        return;
      }
      if (result.status === 'updated') acceptRecords(result.data, result.raw);
      else {
        // Only the IndexedDB transaction can decide whether a legacy import is needed.
        pendingRead.current = undefined;
        lastSyncedRaw.current = undefined;
        recordsSnapshot.current = { ...recordsSnapshot.current, ready: false };
        setReadFailed(true);
        setLoadingRecords(false);
      }
    });
  }, [acceptRecords]);

  useEffect(() => {
    let channel: BroadcastChannel | undefined;
    try {
      if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(NAMING_STORAGE_KEY);
    } catch {
      // Focus still refreshes records when the browser blocks this channel.
    }
    changes.current = channel;
    const timer = setTimeout(() => setSlow(true), 400);

    syncRecords();

    channel?.addEventListener('message', syncRecords);
    window.addEventListener('focus', syncRecords);
    return () => {
      pendingRead.current = undefined;
      clearTimeout(timer);
      changes.current = undefined;
      channel?.close();
      window.removeEventListener('focus', syncRecords);
    };
  }, [syncRecords]);

  const contextValue = useMemo(
    () => ({ state, dispatch, loadingRecords, recordsReady, markInputEdited }),
    [state, dispatch, loadingRecords, recordsReady, markInputEdited],
  );

  return (
    <NamingContext.Provider value={contextValue}>
      {children}
      {writeError ? (
        <div className="storageNotice" role="alert">
          {writeError}
          <button type="button" onClick={() => setWriteError('')}>知道了</button>
        </div>
      ) : readFailed ? (
        <div className="storageNotice" role="alert">
          本地记录读取失败，已暂停删除操作。仍可继续起名。
          <button type="button" onClick={syncRecords}>重新读取</button>
        </div>
      ) : loadingRecords && slow && (
        <div className="storageNotice" role="status">正在读取本地记录，可先填写起名信息。</div>
      )}
    </NamingContext.Provider>
  );
}
