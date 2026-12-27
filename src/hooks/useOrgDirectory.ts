import { useCallback, useEffect, useMemo, useState } from 'react';
import { API_MODE, getAuthToken } from '@/services/http';
import {
  clearStaffOptionsCache,
  listStaffOptions,
  type StaffOptionItem,
} from '@/services/api/staffDirectory.api';
import { useOAStore } from '@/store/OAStoreContext';

export type { StaffOptionItem };

export const ORG_UPDATED_EVENT = 'oa:org-updated';

let sessionCacheKey = '';
let sessionStaffCache: StaffOptionItem[] | null = null;
let sessionInflight: Promise<StaffOptionItem[]> | null = null;

function hasValidRemoteSession(userId?: string): boolean {
  if (API_MODE !== 'remote') return true;
  if (!userId) return false;
  const token = getAuthToken()?.trim();
  return Boolean(token && token !== 'null' && token !== 'undefined' && !token.startsWith('local-session-'));
}

export function notifyOrgDirectoryUpdated(): void {
  clearStaffOptionsCache();
  sessionStaffCache = null;
  sessionInflight = null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ORG_UPDATED_EVENT));
  }
}

export function resetOrgDirectorySessionCache(): void {
  clearStaffOptionsCache();
  sessionCacheKey = '';
  sessionStaffCache = null;
  sessionInflight = null;
}

const SALES_MATCH_RE = /销售|商务|大客户|营销|客户经理|管理员|总经理/;
const PRESALES_MATCH_RE = /售前|方案|架构|咨询/;
const DELIVERY_MATCH_RE = /交付|售后|实施|运维|工程|技服|服务/;

function matchesRoleTrack(item: StaffOptionItem, pattern: RegExp): boolean {
  return (
    pattern.test(item.deptName || '') ||
    pattern.test(item.title || '') ||
    pattern.test(item.roleName || '')
  );
}

export interface OrgDirectoryResult {
  staff: StaffOptionItem[];
  activeStaff: StaffOptionItem[];
  salesStaff: StaffOptionItem[];
  preSalesStaff: StaffOptionItem[];
  deliveryStaff: StaffOptionItem[];
  deptMap: Record<string, StaffOptionItem[]>;
  loading: boolean;
  refresh: () => Promise<void>;
}

export function useOrgDirectory(options?: { onlyActive?: boolean }): OrgDirectoryResult {
  const onlyActive = options?.onlyActive !== false;
  const { user } = useOAStore();
  const currentKey =
    API_MODE === 'remote' ? `${user?.id || ''}|${user?.username || ''}|${onlyActive ? '1' : '0'}` : `mock|${onlyActive ? '1' : '0'}`;

  const [staff, setStaff] = useState<StaffOptionItem[]>(() =>
    sessionCacheKey === currentKey && sessionStaffCache ? sessionStaffCache : []
  );
  const [loading, setLoading] = useState<boolean>(
    () => !(sessionCacheKey === currentKey && sessionStaffCache)
  );

  const loadDirectory = useCallback(
    async (forceRefresh = false) => {
      if (API_MODE === 'remote' && !hasValidRemoteSession(user?.id)) {
        resetOrgDirectorySessionCache();
        setStaff([]);
        setLoading(false);
        return;
      }

      if (sessionCacheKey !== currentKey) {
        clearStaffOptionsCache();
        sessionCacheKey = currentKey;
        sessionStaffCache = null;
        sessionInflight = null;
      }

      if (!forceRefresh && sessionStaffCache) {
        setStaff(sessionStaffCache);
        setLoading(false);
        return;
      }

      setLoading(true);
      if (forceRefresh) {
        clearStaffOptionsCache();
        sessionStaffCache = null;
        sessionInflight = null;
      }

      const task =
        sessionInflight ||
        listStaffOptions({ onlyActive, forceRefresh }).then((list) => {
          if (sessionCacheKey === currentKey) {
            sessionStaffCache = list;
          }
          return list;
        });

      sessionInflight = task;
      try {
        const list = await task;
        if (sessionCacheKey === currentKey) {
          setStaff(list);
        }
      } finally {
        if (sessionInflight === task) {
          sessionInflight = null;
        }
        setLoading(false);
      }
    },
    [currentKey, onlyActive, user?.id]
  );

  useEffect(() => {
    let alive = true;
    const run = async (forceRefresh = false) => {
      if (!alive) return;
      await loadDirectory(forceRefresh);
    };
    void run(false);

    const onOrgUpdated = () => {
      if (!alive) return;
      void run(true);
    };
    window.addEventListener(ORG_UPDATED_EVENT, onOrgUpdated);
    return () => {
      alive = false;
      window.removeEventListener(ORG_UPDATED_EVENT, onOrgUpdated);
    };
  }, [loadDirectory]);

  const activeStaff = useMemo(() => staff.filter((s) => s.active !== false), [staff]);

  const salesStaff = useMemo(() => {
    const matched = activeStaff.filter((s) => matchesRoleTrack(s, SALES_MATCH_RE));
    return matched.length > 0 ? matched : activeStaff;
  }, [activeStaff]);

  const preSalesStaff = useMemo(() => {
    const matched = activeStaff.filter((s) => matchesRoleTrack(s, PRESALES_MATCH_RE));
    return matched.length > 0 ? matched : activeStaff;
  }, [activeStaff]);

  const deliveryStaff = useMemo(() => {
    const matched = activeStaff.filter((s) => matchesRoleTrack(s, DELIVERY_MATCH_RE));
    return matched.length > 0 ? matched : activeStaff;
  }, [activeStaff]);

  const deptMap = useMemo(() => {
    const map: Record<string, StaffOptionItem[]> = {};
    for (const item of activeStaff) {
      const deptKey = (item.deptName || item.deptId || '未分组').trim() || '未分组';
      if (!map[deptKey]) map[deptKey] = [];
      map[deptKey].push(item);
    }
    return map;
  }, [activeStaff]);

  const refresh = useCallback(async () => {
    await loadDirectory(true);
  }, [loadDirectory]);

  return {
    staff,
    activeStaff,
    salesStaff,
    preSalesStaff,
    deliveryStaff,
    deptMap,
    loading,
    refresh,
  };
}
