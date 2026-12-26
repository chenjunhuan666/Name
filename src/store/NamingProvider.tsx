import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import {
  loadStoredNamingData,
  NAMING_STORAGE_KEY,
  updateNamingData,
  type NamingPersistenceData,
} from '../core/storage/namingPersistence';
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
  const pendingRead = useRef<Promise<NamingPersistenceData | undefined> | undefined>(undefined);
  const initialized = useRef(false);
  const recordsReady = !loadingRecords && !readFailed;
  const { favorites, namingHistory, recentViews } = state;

  const acceptRecords = useCallback((records: NamingPersistenceData) => {
    // A committed transaction supersedes any earlier, still pending startup read.
    pendingRead.current = undefined;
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

    const displayed = recordsReady ? { favorites, namingHistory, recentViews } : undefined;
    let conflict = false;
    void updateNamingData((data) => {
      conflict = !canApplyRecordAction(data, displayed, action);
      return conflict ? data : updateNamingRecords(data, action);
    }).then((records) => {
      if (records) {
        acceptRecords(records);
        if (conflict) {
          setWriteError('本地记录已更新，未执行删除。请核对最新记录后重试。');
          return;
        }
        if (action.type === 'RESET') dispatchState(action);
        if (action.type !== 'RECORD_NAME_VIEW') setWriteError('');
        changes.current?.postMessage(null);
      } else {
        const operation = action.type === 'SET_FAVORITE' ? (action.payload.saved ? '收藏' : '取消收藏')
          : action.type === 'ADD_NAMING_HISTORY' ? '保存起名记录'
          : action.type === 'RECORD_NAME_VIEW' ? '保存浏览记录' : '清空记录';
        setWriteError(operation + '失败。请检查浏览器存储权限和剩余空间后重试。');
      }
    });
  }, [markInputEdited, acceptRecords, recordsReady, favorites, namingHistory, recentViews]);

  const syncRecords = useCallback(() => {
    const request = loadStoredNamingData();
    pendingRead.current = request;
    void request.then((records) => {
      if (request !== pendingRead.current) return;
      if (records) acceptRecords(records);
      else {
        // Only the IndexedDB transaction can decide whether a legacy import is needed.
        pendingRead.current = undefined;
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

  return (
    <NamingContext.Provider value={{ state, dispatch, loadingRecords, recordsReady, markInputEdited }}>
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
