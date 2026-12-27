import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, Plus, X } from 'lucide-react';
import { API_MODE, getAuthToken, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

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
  const [viewName, setViewName] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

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
        // 远端接口未就绪或网络波动时静默降级至本地视图
      });

    return () => controller.abort();
  }, [localKey, pageCode, user?.id]);

  useEffect(() => {
    if (creating) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [creating]);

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
    const trimmed = viewName.trim();
    if (!trimmed) {
      pushToast('请输入视图名称', 'warning');
      return;
    }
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
  }, [currentFilters, localKey, maxViews, pageCode, pushToast, user?.id, viewName, views]);

  const handleDelete = useCallback(
    async (e: React.MouseEvent, target: SavedViewItem) => {
      e.stopPropagation();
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
      className={`no-print flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 text-xs ${className}`}
    >
      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-400">
        <Bookmark className="h-3 w-3" />
        <span>视图</span>
      </span>

      {views.map((view) => {
        const isActive = effectiveActiveId === view.id;
        return (
          <div
            key={view.id}
            className={`group inline-flex h-7 shrink-0 items-center rounded-full border pl-2.5 pr-1.5 text-[11.5px] font-medium transition ${
              isActive
                ? 'border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8]'
                : 'border-[#DCE3EE] bg-white text-slate-600 hover:border-[#B8C7DC] hover:text-slate-900'
            }`}
          >
            <button
              type="button"
              onClick={() => handleApply(view)}
              className="max-w-[132px] truncate leading-none"
              title={view.viewName}
            >
              {view.viewName}
            </button>
            <button
              type="button"
              onClick={(e) => void handleDelete(e, view)}
              aria-label={`删除视图 ${view.viewName}`}
              className={`ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full transition ${
                isActive
                  ? 'text-[#2356D8]/70 hover:bg-[#DCE7FE] hover:text-[#1D46B8]'
                  : 'text-slate-300 opacity-70 hover:bg-slate-100 hover:text-slate-600 group-hover:opacity-100'
              }`}
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        );
      })}

      {creating ? (
        <div className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[#93B4FD] bg-white pl-2.5 pr-1 shadow-[0_0_0_2px_rgba(35,86,216,0.10)]">
          <input
            ref={inputRef}
            value={viewName}
            onChange={(e) => setViewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSave();
              } else if (e.key === 'Escape') {
                setCreating(false);
                setViewName('');
              }
            }}
            maxLength={20}
            placeholder="输入视图名称"
            className="w-24 bg-transparent text-[11.5px] text-slate-900 outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            aria-label="保存视图"
            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#2356D8] text-white transition hover:bg-[#1B44B0] disabled:opacity-50"
          >
            <Check className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreating(false);
              setViewName('');
            }}
            aria-label="取消保存"
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-dashed border-[#CBD5E1] bg-white/70 px-2.5 text-[11.5px] font-medium text-slate-500 transition hover:border-[#2356D8] hover:bg-[#EEF3FF]/60 hover:text-[#1D46B8]"
        >
          <Plus className="h-3 w-3" />
          <span>存为视图</span>
        </button>
      )}
    </div>
  );
}
