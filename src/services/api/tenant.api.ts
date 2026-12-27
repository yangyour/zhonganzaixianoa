import type { EditionId } from '@/config/editions';
import { authApi, type LoginResponseData } from '@/services/api/auth.api';
import { API_MODE, request } from '@/services/http';
import type {
  ApiResponse,
  UserProfile,
} from '@/types/oa';
import { getTodayStr } from '@/utils/date';

export type TenantStatus = 'active' | 'suspended' | 'expired';

export interface TenantUsageSummary {
  tenantId: string;
  code: string;
  name: string;
  editionId: EditionId;
  status: TenantStatus;
  activeSeats: number;
  maxSeats: number;
  todayAiTokensUsed: number;
  dailyAiTokenLimit: number;
  storageUsedMb: number;
  storageQuotaMb: number;
  expireDate: string;
}

export interface TenantSummary {
  id: string;
  code: string;
  name: string;
  editionId: EditionId;
  status: TenantStatus;
  activeSeats: number;
  maxSeats: number;
  todayAiTokensUsed: number;
  dailyAiTokenLimit: number;
  storageUsedMb: number;
  storageQuotaMb: number;
  expireDate: string;
  contactName?: string;
  contactPhone?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateTenantInput {
  code: string;
  name: string;
  editionId: EditionId;
  maxSeats: number;
  dailyAiTokenLimit: number;
  storageQuotaMb?: number;
  expireDate?: string;
  contactName?: string;
  contactPhone?: string;
  adminUsername: string;
  adminName: string;
  adminPassword: string;
}

export interface UpdateTenantInput {
  name?: string;
  editionId?: EditionId;
  status?: TenantStatus;
  maxSeats?: number;
  dailyAiTokenLimit?: number;
  storageQuotaMb?: number;
  expireDate?: string;
  contactName?: string;
  contactPhone?: string;
}

export type TenantUserProfile = UserProfile & { tenantName?: string };

export const TENANT_EDITION_LABELS: Record<EditionId, string> = {
  basic: '基础版', elite: '精锐版', pro: '专业版', enterprise: '旗舰版',
};

export const TENANT_STATUS_LABELS: Record<TenantStatus, string> = {
  active: '生效中', suspended: '已停用', expired: '已到期',
};

const ENDPOINTS = { usage: '/admin/tenant-usage', tenants: '/admin/tenants', byId: (id: string) => `/admin/tenants/${encodeURIComponent(id)}` } as const;

const MOCK_TENANTS_KEY = 'zhonganoa_mock_tenants_v1';
const ACTIVE_TENANT_KEY = 'zhonganoa_active_tenant_code';

const DEFAULT_MOCK_TENANTS: TenantSummary[] = [
  { id: 'default', code: 'default', name: '默认主企业空间', editionId: 'enterprise', status: 'active', activeSeats: 48, maxSeats: 500, todayAiTokensUsed: 386400, dailyAiTokenLimit: 5000000, storageUsedMb: 12480, storageQuotaMb: 51200, expireDate: '2028-12-31', contactName: '向望俊', contactPhone: '13800138000', createdAt: '2026-01-01' },
  { id: 'tenant-huadong', code: 'huadong-sec', name: '华东网安系统集成有限公司', editionId: 'pro', status: 'active', activeSeats: 62, maxSeats: 120, todayAiTokensUsed: 412000, dailyAiTokenLimit: 1500000, storageUsedMb: 8920, storageQuotaMb: 20480, expireDate: '2027-09-30', contactName: '周明远', contactPhone: '13916204418', createdAt: '2026-06-15' },
  { id: 'tenant-xinan', code: 'xinan-ict', name: '西南数智信息科技有限公司', editionId: 'elite', status: 'active', activeSeats: 24, maxSeats: 50, todayAiTokensUsed: 94200, dailyAiTokenLimit: 800000, storageUsedMb: 3150, storageQuotaMb: 10240, expireDate: '2027-03-31', contactName: '林志强', contactPhone: '13708023319', createdAt: '2026-09-01' },
];

const toEdition = (v: unknown): EditionId =>
  v === 'basic' || v === 'elite' || v === 'pro' || v === 'enterprise' ? v : 'enterprise';

const toStatus = (v: unknown): TenantStatus =>
  v === 'active' || v === 'suspended' || v === 'expired' ? v : 'active';

function normalizeTenant(raw: Record<string, unknown>, idx = 0): TenantSummary {
  const id = String(raw.id || raw.tenantId || `tenant-${idx + 1}`);
  return {
    id,
    code: String(raw.code || id),
    name: String(raw.name || '未命名企业空间'),
    editionId: toEdition(raw.editionId),
    status: toStatus(raw.status),
    activeSeats: Math.max(0, Number(raw.activeSeats ?? 0) || 0),
    maxSeats: Math.max(1, Number(raw.maxSeats ?? 200) || 200),
    todayAiTokensUsed: Math.max(0, Number(raw.todayAiTokensUsed ?? 0) || 0),
    dailyAiTokenLimit: Math.max(0, Number(raw.dailyAiTokenLimit ?? 2000000) || 0),
    storageUsedMb: Math.max(0, Number(raw.storageUsedMb ?? 0) || 0),
    storageQuotaMb: Math.max(1, Number(raw.storageQuotaMb ?? 51200) || 51200),
    expireDate: String(raw.expireDate || '').slice(0, 10),
    contactName: raw.contactName ? String(raw.contactName) : '',
    contactPhone: raw.contactPhone ? String(raw.contactPhone) : '',
    createdAt: raw.createdAt ? String(raw.createdAt).slice(0, 10) : undefined,
    updatedAt: raw.updatedAt ? String(raw.updatedAt).slice(0, 10) : undefined,
  };
}

function readMockTenants(): TenantSummary[] {
  try {
    const raw = localStorage.getItem(MOCK_TENANTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((it, i) => normalizeTenant((it || {}) as Record<string, unknown>, i));
      }
    }
  } catch {
    // ignore storage parse failure
  }
  return DEFAULT_MOCK_TENANTS.map((t) => ({ ...t }));
}

function writeMockTenants(list: TenantSummary[]): void {
  try {
    localStorage.setItem(MOCK_TENANTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage write failure
  }
}

export function getSavedTenantCode(): string {
  try {
    return (sessionStorage.getItem(ACTIVE_TENANT_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveActiveTenantCode(code?: string): void {
  try {
    const clean = (code || '').trim();
    if (!clean || clean === 'default') sessionStorage.removeItem(ACTIVE_TENANT_KEY);
    else sessionStorage.setItem(ACTIVE_TENANT_KEY, clean);
  } catch {
    // ignore storage error
  }
}

export async function getTenantUsage(signal?: AbortSignal): Promise<TenantUsageSummary> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(ENDPOINTS.usage, { method: 'GET', signal });
    const d = normalizeTenant(res.data || {});
    return { tenantId: d.id, code: d.code, name: d.name, editionId: d.editionId, status: d.status, activeSeats: d.activeSeats, maxSeats: d.maxSeats, todayAiTokensUsed: d.todayAiTokensUsed, dailyAiTokenLimit: d.dailyAiTokenLimit, storageUsedMb: d.storageUsedMb, storageQuotaMb: d.storageQuotaMb, expireDate: d.expireDate };
  }
  const list = readMockTenants();
  const activeCode = getSavedTenantCode() || 'default';
  const cur = list.find((t) => t.code === activeCode || t.id === activeCode) || list[0];
  return { tenantId: cur.id, code: cur.code, name: cur.name, editionId: cur.editionId, status: cur.status, activeSeats: cur.activeSeats, maxSeats: cur.maxSeats, todayAiTokensUsed: cur.todayAiTokensUsed, dailyAiTokenLimit: cur.dailyAiTokenLimit, storageUsedMb: cur.storageUsedMb, storageQuotaMb: cur.storageQuotaMb, expireDate: cur.expireDate };
}

export async function listTenants(signal?: AbortSignal): Promise<TenantSummary[]> {
  if (API_MODE === 'remote') {
    const res = await request<unknown>(ENDPOINTS.tenants, { method: 'GET', signal });
    const raw = res.data;
    const rows = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as { items?: unknown[] })?.items)
      ? (raw as { items: unknown[] }).items
      : Array.isArray((raw as { list?: unknown[] })?.list)
      ? (raw as { list: unknown[] }).list
      : [];
    return rows.map((it, i) => normalizeTenant((it || {}) as Record<string, unknown>, i));
  }
  return readMockTenants();
}

export async function createTenant(input: CreateTenantInput): Promise<TenantSummary> {
  const code = input.code.trim().toLowerCase();
  const name = input.name.trim();
  if (!code || !/^[a-z0-9][a-z0-9_-]{1,47}$/.test(code)) {
    throw new Error('企业编码仅支持小写字母、数字、短横线或下划线（2~48位）');
  }
  if (!name) throw new Error('请输入企业名称');
  if (!input.adminUsername.trim() || !input.adminName.trim()) throw new Error('请填写初始管理员姓名与登录账号');
  if (input.adminPassword.trim().length < 6) throw new Error('初始管理员密码长度至少 6 位');

  const body = {
    code,
    name,
    editionId: input.editionId,
    maxSeats: Math.max(1, Math.round(input.maxSeats)),
    dailyAiTokenLimit: Math.max(0, Math.round(input.dailyAiTokenLimit)),
    storageQuotaMb: input.storageQuotaMb ? Math.max(1024, Math.round(input.storageQuotaMb)) : 20480,
    expireDate: input.expireDate || undefined,
    contactName: input.contactName?.trim() || input.adminName.trim(),
    contactPhone: input.contactPhone?.trim() || '',
    adminUsername: input.adminUsername.trim(),
    adminName: input.adminName.trim(),
    adminPassword: input.adminPassword,
  };

  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(ENDPOINTS.tenants, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return normalizeTenant(res.data || body);
  }

  const list = readMockTenants();
  if (list.some((t) => t.code.toLowerCase() === code)) {
    throw new Error(`企业编码「${code}」已存在，请更换后重试`);
  }
  const created: TenantSummary = {
    id: `tenant-${code}-${Date.now().toString(36)}`,
    code,
    name,
    editionId: body.editionId,
    status: 'active',
    activeSeats: 1,
    maxSeats: body.maxSeats,
    todayAiTokensUsed: 0,
    dailyAiTokenLimit: body.dailyAiTokenLimit,
    storageUsedMb: 12,
    storageQuotaMb: body.storageQuotaMb,
    expireDate: body.expireDate || '2027-12-31',
    contactName: body.contactName,
    contactPhone: body.contactPhone,
    createdAt: getTodayStr(),
  };
  writeMockTenants([...list, created]);
  return created;
}

export async function updateTenant(id: string, patch: UpdateTenantInput): Promise<TenantSummary> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(ENDPOINTS.byId(id), {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    return normalizeTenant(res.data || { id, ...patch });
  }
  const list = readMockTenants();
  const idx = list.findIndex((t) => t.id === id);
  if (idx < 0) throw new Error('未找到对应的企业空间');
  const updated: TenantSummary = {
    ...list[idx],
    ...(patch.name !== undefined ? { name: patch.name.trim() || list[idx].name } : {}),
    ...(patch.editionId !== undefined ? { editionId: patch.editionId } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.maxSeats !== undefined ? { maxSeats: Math.max(1, Math.round(patch.maxSeats)) } : {}),
    ...(patch.dailyAiTokenLimit !== undefined ? { dailyAiTokenLimit: Math.max(0, Math.round(patch.dailyAiTokenLimit)) } : {}),
    ...(patch.storageQuotaMb !== undefined ? { storageQuotaMb: Math.max(1024, Math.round(patch.storageQuotaMb)) } : {}),
    ...(patch.expireDate !== undefined ? { expireDate: patch.expireDate } : {}),
    updatedAt: getTodayStr(),
  };
  const next = [...list];
  next[idx] = updated;
  writeMockTenants(next);
  return updated;
}

export async function loginWithTenantCode(
  username: string,
  password: string,
  tenantCode?: string
): Promise<ApiResponse<LoginResponseData & { user: TenantUserProfile }>> {
  const cleanCode = (tenantCode || '').trim().toLowerCase();
  const trimmedUser = username.trim();
  if (API_MODE === 'remote' || !cleanCode || cleanCode === 'default') {
    const result = await authApi.login(trimmedUser, password, cleanCode);
    saveActiveTenantCode(cleanCode === 'default' ? '' : cleanCode);
    return result;
  }

  const matchedTenant = readMockTenants().find((t) => t.code.toLowerCase() === cleanCode);
  if (!matchedTenant) throw new Error(`未找到企业编码「${cleanCode}」，请核对后重试`);
  if (matchedTenant.status !== 'active') throw new Error(`企业空间「${matchedTenant.name}」当前${TENANT_STATUS_LABELS[matchedTenant.status]}，请联系管理员`);
  const baseRes = await authApi.login(trimmedUser, password);
  saveActiveTenantCode(matchedTenant.code);
  return { ...baseRes, data: { ...baseRes.data, user: { ...baseRes.data.user, tenantId: matchedTenant.id, tenantName: matchedTenant.name } } };
}

export const tenantApi = {
  getTenantUsage,
  listTenants,
  createTenant,
  updateTenant,
  loginWithTenantCode,
  getSavedTenantCode,
  saveActiveTenantCode,
};
