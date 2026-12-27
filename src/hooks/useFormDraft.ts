import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const DRAFT_PREFIX = 'zhonganoa:form-draft:';
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface StoredDraftPayload<T> {
  savedAt: string;
  data: T;
}

export interface UseFormDraftOptions {
  formKey: string;
  accountKey?: string | null;
  enabled?: boolean;
  debounceMs?: number;
  maxAgeMs?: number;
}

export interface UseFormDraftReturn<T> {
  hasDraft: boolean;
  draftSavedAt: string | null;
  draftData: T | null;
  promptVisible: boolean;
  saveDraft: (data: T) => void;
  saveDraftNow: (data: T) => void;
  restoreDraft: () => T | null;
  clearDraft: () => void;
  dismissPrompt: () => void;
}

function buildStorageKey(accountKey: string | null | undefined, formKey: string): string {
  const safeAccount = (accountKey || 'guest').trim() || 'guest';
  return `${DRAFT_PREFIX}${safeAccount}:${formKey}`;
}

function readStoredDraft<T>(storageKey: string, maxAgeMs: number): StoredDraftPayload<T> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDraftPayload<T>>;
    if (!parsed || typeof parsed.savedAt !== 'string' || !('data' in parsed)) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    const ts = Date.parse(parsed.savedAt);
    if (!Number.isFinite(ts) || Date.now() - ts > maxAgeMs) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    return { savedAt: parsed.savedAt, data: parsed.data as T };
  } catch {
    return null;
  }
}

export function formatDraftSavedAt(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function useFormDraft<T>(options: UseFormDraftOptions): UseFormDraftReturn<T> {
  const {
    formKey,
    accountKey,
    enabled = true,
    debounceMs = 600,
    maxAgeMs = DEFAULT_MAX_AGE_MS,
  } = options;

  const storageKey = useMemo(() => buildStorageKey(accountKey, formKey), [accountKey, formKey]);
  const timerRef = useRef<number | null>(null);
  const [stored, setStored] = useState<StoredDraftPayload<T> | null>(() =>
    readStoredDraft<T>(storageKey, maxAgeMs)
  );
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = readStoredDraft<T>(storageKey, maxAgeMs);
    setStored(next);
    setDismissed(false);
  }, [storageKey, maxAgeMs]);

  useEffect(() => {
    if (!enabled) return;
    const next = readStoredDraft<T>(storageKey, maxAgeMs);
    setStored(next);
    setDismissed(false);
  }, [enabled, storageKey, maxAgeMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const writeDraft = useCallback(
    (data: T) => {
      const payload: StoredDraftPayload<T> = {
        savedAt: new Date().toISOString(),
        data,
      };
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(payload));
        setStored(payload);
      } catch {
        // ignore storage quota errors
      }
    },
    [storageKey]
  );

  const saveDraftNow = useCallback(
    (data: T) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      writeDraft(data);
    },
    [writeDraft]
  );

  const saveDraft = useCallback(
    (data: T) => {
      if (!enabled) return;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        writeDraft(data);
      }, debounceMs);
    },
    [debounceMs, enabled, writeDraft]
  );

  const restoreDraft = useCallback((): T | null => {
    const latest = readStoredDraft<T>(storageKey, maxAgeMs) || stored;
    if (!latest) return null;
    setDismissed(true);
    return latest.data;
  }, [maxAgeMs, storageKey, stored]);

  const clearDraft = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore storage errors
    }
    setStored(null);
    setDismissed(true);
  }, [storageKey]);

  const dismissPrompt = useCallback(() => {
    setDismissed(true);
  }, []);

  return {
    hasDraft: Boolean(stored),
    draftSavedAt: stored?.savedAt ?? null,
    draftData: stored?.data ?? null,
    promptVisible: Boolean(stored) && !dismissed,
    saveDraft,
    saveDraftNow,
    restoreDraft,
    clearDraft,
    dismissPrompt,
  };
}
