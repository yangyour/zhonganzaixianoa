import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bookmark, Check, Loader2, Plus, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { API_MODE, getAuthToken, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

const VIEW_BAR_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface SavedViewItem {
  id: string;
  pageCode: string;
  viewName: string;
  filters: Record<string, unknown>;
  isDefault: boolean;
  createdAt: string;
}

export interface SavedViewBarProps<T extends Record<string, unknown> = Record<string, unknown>> {
  pageCode: string;
  currentFilters: T;
  onApplyView: (filters: T, view: SavedViewItem) => void;
  activeViewId?: string | null;
  className?: string;
  maxViews?: number;
}

const STORAGE_PREFIX = 'zhonganoa:saved-views:';

function buildLocalKey(accountKey: string, pageCode: string): string {
  return `${STORAGE_PREFIX}${accountKey}:${pageCode}`;
}

function readLocalViews(key: string): SavedViewItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedViewItem[]) : [];
  } catch {
    return [];
  }
}

function writeLocalViews(key: string, items: SavedViewItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function stableStringify(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of keys) {
    normalized[k] = obj[k];
  }
  return JSON.stringify(normalized);
}

function canUseRemoteSavedViews(userId?: string): boolean {
  if (API_MODE !== 'remote' || !userId) return false;
  const token = getAuthToken()?.trim();
  return Boolean(token && token !== 'null' && token !== 'undefined' && !token.startsWith('local-session-'));
}

export function SavedViewBar<T extends Record<string, unknown> = Record<string, unknown>>({
  pageCode,
  currentFilters,
  onApplyView,
  activeViewId,
  className = '',
  maxViews = 10,
}: SavedViewBarProps<T>) {
  const { user, pushToast } = useOAStore();
  const accountKey = (user?.id || user?.username || 'guest').trim() || 'guest';
  const localKey = useMemo(() => buildLocalKey(accountKey, pageCode), [accountKey, pageCode]);

  const [views, setViews] = useState<SavedViewItem[]>(() => readLocalViews(localKey));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<SavedViewItem | null>(null);
  const [removing, setRemoving] = useState(false);
  const [viewName, setViewName] = useState('');
  const [invalidName, setInvalidName] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const creatorBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setViews(readLocalViews(localKey));
    setSelectedId(null);
    if (!canUseRemoteSavedViews(user?.id)) return;

    const controller = new AbortController();
    void request<SavedViewItem[]>(
      `/user-preferences/saved-views?pageCode=${encodeURIComponent(pageCode)}`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const list = Array.isArray(res.data) ? res.data : [];
        setViews(list);
        writeLocalViews(localKey, list);
      })
      .catch(() => {
        // 远端暂不可用时保持本地视图缓存
      });

    return () => controller.abort();
  }, [localKey, pageCode, user?.id]);

  useEffect(() => {
    if (!creating) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (
        creatorBoxRef.current &&
        !creatorBoxRef.current.contains(ev.target as Node) &&
        !viewName.trim() &&
        !saving
      ) {
        setCreating(false);
        setInvalidName(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [creating, saving, viewName]);

  const currentFingerprint = useMemo(() => stableStringify(currentFilters), [currentFilters]);

  const effectiveActiveId = useMemo(() => {
    if (activeViewId !== undefined) return activeViewId;
    if (selectedId) {
      const matched = views.find((v) => v.id === selectedId);
      if (matched && stableStringify(matched.filters) === currentFingerprint) {
        return selectedId;
      }
    }
    const autoMatched = views.find((v) => stableStringify(v.filters) === currentFingerprint);
    return autoMatched?.id ?? null;
  }, [activeViewId, currentFingerprint, selectedId, views]);

  const handleSave = useCallback(async () => {
    if (saving) return;
    const trimmed = viewName.trim();
    if (!trimmed) {
      setInvalidName(true);
      inputRef.current?.focus();
      pushToast('请输入视图名称', 'warning');
      return;
    }
    setInvalidName(false);
    if (views.length >= maxViews && !views.some(v => v.viewName === trimmed)) {
      pushToast(`最多可保存 ${maxViews} 个常用视图`, 'warning');
      return;
    }

    setSaving(true);
    try {
      let created: SavedViewItem | null = null;
      if (canUseRemoteSavedViews(user?.id)) {
        try {
          const res = await request<SavedViewItem>('/user-preferences/saved-views', {
            method: 'POST',
            body: JSON.stringify({
              pageCode,
              viewName: trimmed,
              filters: currentFilters,
              isDefault: false,
            }),
          });
          if (res.data && res.data.id) {
            created = res.data;
          }
        } catch {
          pushToast('保存失败，请重试', 'warning');
          return;
        }
      }

      if (!created) {
        created = {
          id: `local-view-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pageCode,
          viewName: trimmed,
          filters: { ...currentFilters },
          isDefault: false,
          createdAt: new Date().toISOString(),
        };
      }

      const next = [...views.filter(v => v.id !== created.id && v.viewName !== trimmed), created];
      setViews(next);
      writeLocalViews(localKey, next);
      setSelectedId(created.id);
      setViewName('');
      setCreating(false);
      pushToast(`已保存视图「${created.viewName}」`, 'success');
    } finally {
      setSaving(false);
    }
  }, [currentFilters, localKey, maxViews, pageCode, pushToast, saving, user?.id, viewName, views]);

  const handleDelete = useCallback(
    async (target: SavedViewItem) => {
      if (canUseRemoteSavedViews(user?.id) && !target.id.startsWith('local-view-')) {
        try {
          await request(`/user-preferences/saved-views/${encodeURIComponent(target.id)}`, {
            method: 'DELETE',
          });
        } catch {
          pushToast('删除失败，请重试', 'warning');
          return;
        }
      }
      const next = views.filter((v) => v.id !== target.id);
      setRemoveTarget(null);
      setViews(next);
      writeLocalViews(localKey, next);
      if (selectedId === target.id) setSelectedId(null);

      pushToast(`已删除视图「${target.viewName}」`, 'info');
    },
    [localKey, pushToast, selectedId, user?.id, views]
  );

  const handleApply = useCallback(
    (view: SavedViewItem) => {
      setSelectedId(view.id);
      onApplyView(view.filters as T, view);
    },
    [onApplyView]
  );

  return (
    <div
      className={`no-print flex min-h-[28px] items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 text-xs ${className}`}
    >
      {(views.length > 0 || creating) && (
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-400">
          <Bookmark className="h-3 w-3" />
          <span>视图</span>
        </span>
      )}

      <AnimatePresence initial={false}>
        {views.map((view) => {
          const isActive = effectiveActiveId === view.id;
          return (
            <motion.div
              key={view.id}
              layout="position"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9, width: 0 }}
              transition={{ duration: 0.18, ease: VIEW_BAR_EASE }}
              className={`group inline-flex h-7 shrink-0 items-center rounded-full border pl-2.5 pr-1.5 text-[11.5px] font-medium transition ${
                isActive
                  ? 'border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8] shadow-[inset_0_1px_0_#FFFFFF]'
                  : 'border-[#DCE3EE] bg-white text-slate-600 hover:border-[#B8C7DC] hover:text-slate-900'
              }`}
            >
              <button
                type="button"
                aria-pressed={isActive}
                onClick={() => handleApply(view)}
                className="inline-flex max-w-[136px] items-center gap-1.5 truncate leading-none outline-none focus-visible:underline active:scale-[0.98]"
                title={view.viewName}
              >
                {isActive && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" />}
                <span className="truncate">{view.viewName}</span>
              </button>
              <button
                type="button"
                onClick={() => setRemoveTarget(view)}
                aria-label={`删除视图 ${view.viewName}`}
                className={`ml-1 inline-flex h-6 w-6 items-center justify-center rounded-full transition active:scale-90 ${
                  isActive
                    ? 'text-[#2356D8]/70 hover:bg-[#DCE7FE] hover:text-[#1D46B8]'
                    : 'text-slate-300 opacity-70 hover:bg-slate-100 hover:text-slate-600 group-hover:opacity-100'
                }`}
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>

      <AnimatePresence mode="wait" initial={false}>
        {creating ? (
          <motion.div
            key="saved-view-creator"
            ref={creatorBoxRef}
            initial={{ opacity: 0, scale: 0.94, width: 100 }}
            animate={{ opacity: 1, scale: 1, width: 'auto' }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.18, ease: VIEW_BAR_EASE }}
            className={`inline-flex h-7 shrink-0 items-center gap-1 overflow-hidden rounded-full border bg-white pl-2.5 pr-1 ${
              invalidName
                ? 'border-[#DC2626] shadow-[0_0_0_2px_rgba(220,38,38,0.12)]'
                : 'border-[#93B4FD] shadow-[0_0_0_2px_rgba(35,86,216,0.10)]'
            }`}
          >
            <input
              ref={inputRef}
              autoFocus
              aria-label="视图名称"
              aria-invalid={invalidName}
              disabled={saving}
              value={viewName}
              onChange={(e) => {
                setViewName(e.target.value);
                if (invalidName) setInvalidName(false);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || saving) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSave();
                } else if (e.key === 'Escape') {
                  setCreating(false);
                  setViewName('');
                  setInvalidName(false);
                }
              }}
              maxLength={20}
              placeholder="输入视图名称"
              className="w-28 bg-transparent text-[11.5px] text-slate-900 outline-none placeholder:text-slate-400"
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              aria-label="保存视图"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#2356D8] text-white transition hover:bg-[#1B44B0] active:scale-95 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Check className="h-3 w-3" />}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setCreating(false);
                setViewName('');
                setInvalidName(false);
              }}
              aria-label="取消保存"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 active:scale-95"
            >
              <X className="h-3 w-3" />
            </button>
          </motion.div>
        ) : (
          <motion.button
            key="saved-view-add-trigger"
            type="button"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.16, ease: VIEW_BAR_EASE }}
            onClick={() => {
              setInvalidName(false);
              setCreating(true);
            }}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-dashed border-[#CBD5E1] bg-white/80 px-2.5 text-[11.5px] font-medium text-slate-500 transition hover:border-[#2356D8] hover:bg-[#EEF3FF]/60 hover:text-[#1D46B8] active:scale-[0.98]"
          >
            {views.length === 0 ? <Bookmark className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            <span>{views.length === 0 ? '存为常用视图' : '存为视图'}</span>
          </motion.button>
        )}
      </AnimatePresence>
      <Modal
        open={!!removeTarget}
        title="删除常用视图？"
        onClose={() => { if (!removing) setRemoveTarget(null); }}
        tone="rose"
        maxWidthClass="max-w-sm"
        footer={
          <>
            <button type="button" className="oa-btn-ghost text-xs" disabled={removing} onClick={() => setRemoveTarget(null)}>取消</button>
            <button type="button" className="oa-btn-reject text-xs" disabled={removing}
              onClick={() => {
                if (!removeTarget || removing) return;
                setRemoving(true);
                void handleDelete(removeTarget).finally(() => setRemoving(false));
              }}>{removing ? '删除中…' : '确认删除'}</button>
          </>
        }
      >
        <p className="text-sm text-slate-600">删除「{removeTarget?.viewName}」不会删除业务记录。</p>
      </Modal>
    </div>
  );
}
