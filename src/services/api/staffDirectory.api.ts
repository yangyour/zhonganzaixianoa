import { useEffect, useState } from 'react';
import { API_MODE, request } from '@/services/http';
import { ORG_EMPLOYEES } from '@/mock/businessData';

export interface StaffOptionItem {
  id: string;
  username: string;
  name: string;
  deptId: string;
  deptName: string;
  title: string;
  roleName: string;
  isDeptLead: boolean;
  active: boolean;
}

const CACHE_TTL_MS = 60_000;
let cachedOptions: StaffOptionItem[] | null = null;
let cachedAt = 0;
let inflight: Promise<StaffOptionItem[]> | null = null;

function buildMockStaffOptions(): StaffOptionItem[] {
  return ORG_EMPLOYEES.map((emp) => ({
    id: emp.id,
    username: emp.username || emp.id,
    name: emp.name,
    deptId: emp.dept,
    deptName: emp.dept,
    title: emp.title || emp.role || '员工',
    roleName: emp.role || '普通员工',
    isDeptLead: /总监|经理|主管|总经理/.test(emp.title || emp.role || ''),
    active: emp.status !== '停用' && emp.status !== '离职',
  }));
}

export function clearStaffOptionsCache() {
  cachedOptions = null;
  cachedAt = 0;
}

export async function listStaffOptions(params?: {
  keyword?: string;
  deptId?: string;
  onlyActive?: boolean;
  forceRefresh?: boolean;
}): Promise<StaffOptionItem[]> {
  const onlyActive = params?.onlyActive !== false;
  if (API_MODE !== 'remote') {
    const base = buildMockStaffOptions();
    return filterStaffOptions(base, params?.keyword, params?.deptId, onlyActive);
  }

  const now = Date.now();
  const hasFilter = Boolean(params?.keyword?.trim() || params?.deptId?.trim() || !onlyActive);
  if (!hasFilter && !params?.forceRefresh && cachedOptions && now - cachedAt < CACHE_TTL_MS) {
    return cachedOptions;
  }

  if (!hasFilter && !params?.forceRefresh && inflight) {
    return inflight;
  }

  const qs = new URLSearchParams();
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim());
  if (params?.deptId?.trim()) qs.set('deptId', params.deptId.trim());
  qs.set('onlyActive', String(onlyActive));
  const query = qs.toString() ? `?${qs.toString()}` : '';

  const fetcher = (async () => {
    try {
      const res = await request<StaffOptionItem[]>(`/org/staff-options${query}`);
      const list = Array.isArray(res.data) ? res.data : [];
      if (!hasFilter) {
        cachedOptions = list;
        cachedAt = Date.now();
      }
      return list;
    } catch {
      return cachedOptions ? filterStaffOptions(cachedOptions, params?.keyword, params?.deptId, onlyActive) : [];
    } finally {
      if (!hasFilter) inflight = null;
    }
  })();

  if (!hasFilter) inflight = fetcher;
  return fetcher;
}

function filterStaffOptions(
  list: StaffOptionItem[],
  keyword?: string,
  deptId?: string,
  onlyActive = true
): StaffOptionItem[] {
  const q = (keyword || '').trim().toLowerCase();
  return list.filter((item) => {
    if (onlyActive && !item.active) return false;
    if (deptId && item.deptId !== deptId && item.deptName !== deptId) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.deptName.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.username.toLowerCase().includes(q)
    );
  });
}

export function useStaffDirectory(onlyActive = true) {
  const [staff, setStaff] = useState<StaffOptionItem[]>(() =>
    API_MODE === 'remote' ? cachedOptions || [] : buildMockStaffOptions()
  );
  const [loading, setLoading] = useState<boolean>(API_MODE === 'remote' && !cachedOptions);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    listStaffOptions({ onlyActive })
      .then((list) => {
        if (alive) setStaff(list);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [onlyActive]);

  return { staff, loading };
}
