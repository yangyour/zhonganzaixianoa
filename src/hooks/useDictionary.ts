import { useEffect, useState } from 'react';
import { API_MODE, request } from '@/services/http';

export interface RuntimeDictItem {
  code: string;
  label: string;
  value: string;
  sortOrder: number;
  tagColor?: string;
}

const DICT_CACHE = new Map<string, { items: RuntimeDictItem[]; at: number }>();
const DICT_TTL_MS = 120_000;

export function clearDictionaryCache(code?: string) {
  if (code) {
    DICT_CACHE.delete(code);
  } else {
    DICT_CACHE.clear();
  }
}

export async function fetchRuntimeDictionaries(
  codes: string[],
  forceRefresh = false
): Promise<Record<string, RuntimeDictItem[]>> {
  const uniqueCodes = Array.from(new Set(codes.map((c) => c.trim()).filter(Boolean)));
  const result: Record<string, RuntimeDictItem[]> = {};
  if (uniqueCodes.length === 0 || API_MODE !== 'remote') return result;

  const now = Date.now();
  const missing: string[] = [];
  for (const code of uniqueCodes) {
    const hit = DICT_CACHE.get(code);
    if (!forceRefresh && hit && now - hit.at < DICT_TTL_MS) {
      result[code] = hit.items;
    } else {
      missing.push(code);
    }
  }

  if (missing.length > 0) {
    try {
      const qs = new URLSearchParams({ codes: missing.join(',') }).toString();
      const res = await request<Record<string, RuntimeDictItem[]>>(`/runtime/dictionaries?${qs}`);
      const data = res.data || {};
      const fetchedAt = Date.now();
      for (const code of missing) {
        const list = Array.isArray(data[code]) ? data[code] : [];
        DICT_CACHE.set(code, { items: list, at: fetchedAt });
        result[code] = list;
      }
    } catch {
      for (const code of missing) {
        result[code] = DICT_CACHE.get(code)?.items || [];
      }
    }
  }

  return result;
}

export function useDictionary(
  code: string,
  fallbackLabels: string[] = []
): { options: RuntimeDictItem[]; labels: string[]; loading: boolean } {
  const fallbackItems: RuntimeDictItem[] = fallbackLabels.map((label, idx) => ({
    code,
    label,
    value: label,
    sortOrder: (idx + 1) * 10,
  }));

  const [options, setOptions] = useState<RuntimeDictItem[]>(() => {
    const cached = DICT_CACHE.get(code)?.items;
    return cached && cached.length > 0 ? cached : fallbackItems;
  });
  const [loading, setLoading] = useState<boolean>(API_MODE === 'remote' && !DICT_CACHE.has(code));

  useEffect(() => {
    if (!code || API_MODE !== 'remote') {
      setOptions(fallbackItems);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    fetchRuntimeDictionaries([code])
      .then((map) => {
        if (!alive) return;
        const list = map[code];
        if (list && list.length > 0) {
          setOptions(list);
        } else {
          setOptions(fallbackItems);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  return {
    options,
    labels: options.map((o) => o.label),
    loading,
  };
}
