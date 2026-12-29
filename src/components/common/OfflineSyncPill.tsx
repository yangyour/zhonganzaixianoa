import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, CloudOff, RefreshCw } from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import {
  flushOfflineQueue,
  getPendingOfflineCount,
  subscribeOfflineQueue,
  type FlushOfflineQueueResult,
} from '@/utils/offlineFieldQueue';

export interface OfflineSyncPillProps {
  /** 可选指定账号隔离键，默认自动读取当前登录用户 ID */
  userId?: string;
  className?: string;
  onSynced?: (result: FlushOfflineQueueResult) => void;
}

export const OfflineSyncPill: React.FC<OfflineSyncPillProps> = ({
  userId: propUserId,
  className = '',
  onSynced,
}) => {
  const { user, pushToast } = useOAStore();
  const activeUserId = propUserId || user?.id || 'default';

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [recentSyncedCount, setRecentSyncedCount] = useState(0);
  const clearBannerTimerRef = useRef<number | null>(null);

  const scheduleBannerClear = useCallback(() => {
    if (clearBannerTimerRef.current) window.clearTimeout(clearBannerTimerRef.current);
    clearBannerTimerRef.current = window.setTimeout(() => {
      setRecentSyncedCount(0);
    }, 4200);
  }, []);

  const refreshCount = useCallback(async () => {
    try {
      const count = await getPendingOfflineCount(activeUserId);
      setPendingCount(count);
      return count;
    } catch {
      return 0;
    }
  }, [activeUserId]);

  const runFlush = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    setSyncing(true);
    try {
      const result = await flushOfflineQueue({ userId: activeUserId });
      setPendingCount(result.remainingCount);
      if (result.syncedCount > 0) {
        setRecentSyncedCount(result.syncedCount);
        scheduleBannerClear();
        pushToast(`已同步 ${result.syncedCount} 条离线外勤记录`, 'success');
        onSynced?.(result);
      }
    } finally {
      setSyncing(false);
    }
  }, [activeUserId, onSynced, pushToast, scheduleBannerClear]);

  useEffect(() => {
    void refreshCount().then((count) => {
      if (count > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
        void runFlush();
      }
    });
  }, [refreshCount, runFlush]);

  useEffect(() => {
    const unsubscribe = subscribeOfflineQueue((evt) => {
      if (evt.userId !== activeUserId) return;
      setPendingCount(evt.pendingCount);
      if (evt.type === 'synced' && evt.syncedCount && evt.syncedCount > 0) {
        setRecentSyncedCount(evt.syncedCount);
        scheduleBannerClear();
      }
    });

    const handleOnline = () => {
      setIsOnline(true);
      void runFlush();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (clearBannerTimerRef.current) window.clearTimeout(clearBannerTimerRef.current);
    };
  }, [activeUserId, runFlush, scheduleBannerClear]);

  const visible = !isOnline || pendingCount > 0 || syncing || recentSyncedCount > 0;
  const isSyncedSuccess = isOnline && !syncing && pendingCount === 0 && recentSyncedCount > 0;

  const statusText = isSyncedSuccess
    ? `已同步 ${recentSyncedCount} 条外勤记录`
    : syncing
    ? `正在同步 ${pendingCount} 项...`
    : !isOnline
    ? pendingCount > 0
      ? `离线暂存 ${pendingCount} 项 · 联网同步`
      : '离线模式 · 暂存本机'
    : `待同步 ${pendingCount} 项 · 点击同步`;

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          key={isSyncedSuccess ? 'synced' : 'pending'}
          type="button"
          aria-label={statusText}
          initial={{ opacity: 0, y: -4, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.96 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => {
            if (isOnline && pendingCount > 0 && !syncing) {
              void runFlush();
            }
          }}
          disabled={!isOnline || syncing || isSyncedSuccess}
          title={
            !isOnline
              ? '当前网络不可用，记录已安全暂存在本机，恢复联网后自动同步'
              : pendingCount > 0
              ? '点击立即同步离线暂存记录'
              : '离线外勤记录已全部同步'
          }
          className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-full border text-[11px] font-semibold tabular-nums shadow-[inset_0_1px_0_#FFFFFF,0_1px_2px_rgba(15,23,42,0.04)] transition ${
            pendingCount > 0 ? 'w-auto px-2 xl:max-w-[196px] xl:px-2.5' : 'w-7 xl:w-auto xl:max-w-[196px] xl:px-2.5'
          } ${
            isSyncedSuccess
              ? 'border-[#96E0C3] bg-gradient-to-b from-[#F0FDF9] to-[#DCFCE7] text-[#0F8A5F]'
              : 'border-[#FBC882] bg-gradient-to-b from-[#FFFDF5] to-[#FEF3C7] text-[#B45309] hover:border-[#F59E0B]'
          } disabled:cursor-default ${className}`}
        >
          {isSyncedSuccess ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
          ) : syncing ? (
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#D97706]" />
          ) : (
            <CloudOff className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
          )}
          {pendingCount > 0 && !isSyncedSuccess && (
            <span className="text-[10.5px] leading-none xl:hidden">{pendingCount}</span>
          )}
          <span className="sr-only xl:not-sr-only xl:truncate">{statusText}</span>
        </motion.button>
      )}
    </AnimatePresence>
  );
};
