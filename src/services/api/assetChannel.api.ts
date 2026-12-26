import { normalizeVendorName } from '@/components/common/VendorLogo';
import { INITIAL_CHANNELS } from '@/mock/channelData';
import { INITIAL_CUSTOMER_ASSETS } from '@/mock/enhancedSeedData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import { API_MODE, request } from '@/services/http';
import type { ChannelPartnerRecord, CustomerAssetItem } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

/* ============================================================================
 * M06 客户资产维保台账 · 渠道伙伴体系 · 供应链主数据 双模 API（mock | remote）
 * ========================================================================== */

export type DataSourceMode = 'remote' | 'mock' | 'fallback';

export const ASSET_CHANNEL_ENDPOINTS = {
  groupedAssets: '/assets/grouped-by-customer',
  snLookup: '/assets/sn-lookup',
  assets: '/assets',
  channels: '/channels',
  channelFollowUps: (id: string) => `/channels/${encodeURIComponent(id)}/follow-ups`,
  channelHandover: '/channels/handover',
  channelAnalytics: '/channels/analytics',
  suppliers: '/master/suppliers',
  products: '/master/products',
} as const;

export const WARRANTY_SOON_DAYS = 90;

export type AssetWarrantyStatus = CustomerAssetItem['status'];

export interface AssetWarrantyMetrics {
  status: AssetWarrantyStatus;
  remainDays: number | null;
  pct: number;
  remainLabel: string;
  tone: 'emerald' | 'amber' | 'rose';
}

export interface CustomerAssetFilters {
  keyword?: string;
  brand?: string;
  status?: '全部' | AssetWarrantyStatus;
  customerName?: string;
}

export interface CustomerAssetContractGroup {
  contractCode: string;
  contractName?: string;
  items: CustomerAssetItem[];
  totalQty: number;
}

export interface CustomerAssetCompanyGroup {
  key: string;
  customerName: string;
  brands: string[];
  contracts: CustomerAssetContractGroup[];
  itemCount: number;
  totalQty: number;
  earliestEnd: string;
  earliestRemainDays: number | null;
  worstStatus: AssetWarrantyStatus;
  expiringCount: number;
  expiredCount: number;
}

export interface GroupedCustomerAssetsSummary {
  totalCustomers: number;
  totalContracts: number;
  totalItems: number;
  totalDevices: number;
  activeCount: number;
  expiringCount: number;
  expiredCount: number;
}

export interface GroupedCustomerAssetsResult {
  groups: CustomerAssetCompanyGroup[];
  items: CustomerAssetItem[];
  summary: GroupedCustomerAssetsSummary;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface SnLookupResult {
  query: string;
  exactMatch: CustomerAssetItem | null;
  matches: CustomerAssetItem[];
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface UpsertCustomerAssetPayload {
  id?: string;
  customerName: string;
  brand: string;
  productName: string;
  spec: string;
  snCode: string;
  gatewayId?: string;
  qty: number;
  serviceStart?: string;
  serviceEnd: string;
  contractCode?: string;
  contractName?: string;
  status?: AssetWarrantyStatus;
}

export interface ListChannelsParams {
  mode?: 'archive' | 'operation';
  tier?: '全部' | ChannelPartnerRecord['tier'];
  region?: string;
  status?: string;
  overdueOnly?: boolean;
  keyword?: string;
}

export interface ChannelListResult {
  items: ChannelPartnerRecord[];
  total: number;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface ChannelCreditProfile {
  creditLevel: ChannelPartnerRecord['creditLevel'];
  creditLimitWan: number;
  creditUsedWan: number;
  availableWan: number;
  utilizationPct: number;
  termDays: number;
  validUntil: string;
  auditStatus: string;
}

export interface CreateChannelPayload {
  name: string;
  tier: ChannelPartnerRecord['tier'];
  region: ChannelPartnerRecord['region'];
  status?: ChannelPartnerRecord['status'];
  owner: string;
  annualTarget: number;
  actualAmount?: number;
  rebateRate?: string;
  activeCustomers?: number;
  contractCount?: number;
  brands: string[];
  contactName: string;
  contactPhone: string;
  creditLevel: ChannelPartnerRecord['creditLevel'];
  creditLimitWan?: number;
}

export interface AddChannelFollowUpPayload {
  content: string;
  operator?: string;
  followType?: string;
}

export interface AddChannelFollowUpResult {
  channelId: string;
  log: { id: string; date: string; operator: string; content: string };
  overdueFollowDays: number;
  lastFollowAt: string;
  status: ChannelPartnerRecord['status'];
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface HandoverChannelsPayload {
  channelIds: string[];
  targetOwner: string;
  reason?: string;
  operator?: string;
}

export interface HandoverChannelsResult {
  updatedIds: string[];
  targetOwner: string;
  handedOverAt: string;
  source: DataSourceMode;
  fallbackReason?: string;
}

export type ChannelQuarterFilter = 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4';

export interface ChannelAnalyticsParams {
  region?: string;
  quarter?: ChannelQuarterFilter;
  tier?: '全部' | ChannelPartnerRecord['tier'];
  brand?: string;
}

export interface ChannelRegionOutputItem {
  region: ChannelPartnerRecord['region'];
  target: number;
  actual: number;
  attainmentRate: number;
  partnerCount: number;
  activeCustomers: number;
}

export interface ChannelBrandOutputItem {
  brand: string;
  actual: number;
  target: number;
  partnerCount: number;
  sharePct: number;
}

export interface ChannelActivityBucket {
  key: 'active' | 'normal' | 'warn' | 'dormant';
  label: string;
  rangeLabel: string;
  count: number;
  ratioPct: number;
  color: string;
}

export interface ChannelMonthlyTrendPoint {
  month: string;
  directAmount: number;
  channelAmount: number;
}

export interface ChannelAnalyticsPartnerRow {
  id: string;
  code: string;
  name: string;
  region: ChannelPartnerRecord['region'];
  tier: ChannelPartnerRecord['tier'];
  status: ChannelPartnerRecord['status'];
  owner: string;
  brands: string[];
  creditLevel: ChannelPartnerRecord['creditLevel'];
  target: number;
  actual: number;
  attainmentRate: number;
  rebateRate: string;
  activeCustomers: number;
  overdueFollowDays: number;
}

export interface ChannelAnalyticsResult {
  summary: {
    totalTarget: number;
    totalActual: number;
    attainmentRate: number;
    goldSharePct: number;
    partnerCount: number;
    activePartnerCount: number;
    overdueCount: number;
    avgFollowGapDays: number;
  };
  regionBreakdown: ChannelRegionOutputItem[];
  brandBreakdown: ChannelBrandOutputItem[];
  activityBreakdown: ChannelActivityBucket[];
  monthlyTrend: ChannelMonthlyTrendPoint[];
  partnerRows: ChannelAnalyticsPartnerRow[];
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface SupplierMasterRecord {
  id: string;
  code: string;
  name: string;
  tier: string;
  brandLines: string[];
  bank: string;
  account: string;
  paymentTerm: string;
  contactName?: string;
  contactPhone?: string;
  status: '启用' | '停用';
  createdAt: string;
  updatedAt?: string;
}

export interface ListSuppliersParams {
  keyword?: string;
  tier?: string;
  status?: '全部' | '启用' | '停用';
}

export interface UpsertSupplierPayload {
  id?: string;
  code?: string;
  name: string;
  tier: string;
  brandLines?: string[];
  bank: string;
  account: string;
  paymentTerm?: string;
  contactName?: string;
  contactPhone?: string;
  status?: '启用' | '停用';
}

export interface SupplierMasterListResult {
  items: SupplierMasterRecord[];
  total: number;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface ProductMasterRecord {
  id: string;
  brand: string;
  code: string;
  name: string;
  model: string;
  spec: string;
  unit: string;
  listPrice: number;
  invoiceName?: string;
  isStrategic?: boolean;
  status: '在售' | '停产';
  createdAt: string;
  updatedAt?: string;
}

export interface ListProductsParams {
  keyword?: string;
  brand?: string;
  status?: '全部' | '在售' | '停产';
}

export interface UpsertProductPayload {
  id?: string;
  brand: string;
  code: string;
  name: string;
  model: string;
  spec: string;
  unit?: string;
  listPrice: number;
  invoiceName?: string;
  isStrategic?: boolean;
  status?: '在售' | '停产';
}

export interface ProductMasterListResult {
  items: ProductMasterRecord[];
  total: number;
  source: DataSourceMode;
  fallbackReason?: string;
}

/* ============================================================================
 * 公共计算与归一化工具（前后端双模共用，确保维保剩余天数、授信额度与品牌口径一致）
 * ========================================================================== */

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部' && v !== '全部大区' && v !== '全部品牌') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function getErrReason(err: unknown): string {
  return err instanceof Error ? err.message : '远程服务暂不可用，已切换本地数据';
}

export function canonicalBrandName(raw: string): string {
  return normalizeVendorName(raw) || raw.trim();
}

export function parseDateMs(dateStr?: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.trim().split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]).getTime();
}

export function computeWarrantyTrack(
  serviceStart: string | undefined,
  serviceEnd: string,
  fallbackStatus?: AssetWarrantyStatus,
  todayMs?: number
): AssetWarrantyMetrics {
  const nowMs = todayMs ?? parseDateMs(getTodayStr()) ?? Date.now();
  const endMs = parseDateMs(serviceEnd);
  const startMs = parseDateMs(serviceStart) ?? (endMs ? endMs - 365 * 3 * 86400000 : null);

  if (!endMs || !startMs) {
    const resolved: AssetWarrantyStatus = fallbackStatus || '在使用';
    return {
      status: resolved,
      remainDays: null,
      pct: resolved === '已过保' ? 100 : 50,
      remainLabel: serviceEnd || '-',
      tone: resolved === '已过保' ? 'rose' : resolved === '即将过保' ? 'amber' : 'emerald',
    };
  }

  const remainDays = Math.ceil((endMs - nowMs) / 86400000);
  const totalSpan = Math.max(86400000, endMs - startMs);
  const elapsed = Math.max(0, Math.min(totalSpan, nowMs - startMs));
  const pct = Math.max(4, Math.min(100, Math.round((elapsed / totalSpan) * 100)));

  if (remainDays <= 0) {
    return {
      status: '已过保',
      remainDays,
      pct: 100,
      remainLabel: remainDays < 0 ? `已过保 ${Math.abs(remainDays)} 天` : '今日到期',
      tone: 'rose',
    };
  }

  if (remainDays <= WARRANTY_SOON_DAYS) {
    return {
      status: '即将过保',
      remainDays,
      pct,
      remainLabel: `剩 ${remainDays} 天`,
      tone: 'amber',
    };
  }

  return {
    status: '在使用',
    remainDays,
    pct,
    remainLabel: `剩 ${remainDays} 天`,
    tone: 'emerald',
  };
}

export function getChannelCreditProfile(ch: ChannelPartnerRecord): ChannelCreditProfile {
  const baseLimit =
    ch.creditLevel === 'AAA'
      ? Math.max(500, Math.round((ch.annualTarget * 0.32) / 50) * 50)
      : ch.creditLevel === 'AA'
      ? Math.max(200, Math.round((ch.annualTarget * 0.24) / 20) * 20)
      : Math.max(80, Math.round((ch.annualTarget * 0.16) / 10) * 10);

  const termDays = ch.creditLevel === 'AAA' ? 90 : ch.creditLevel === 'AA' ? 60 : 30;
  const rawUsed = Math.round(ch.actualAmount * 0.14);
  const creditUsedWan = Math.min(Math.round(baseLimit * 0.85), Math.max(0, rawUsed));
  const availableWan = Math.max(0, baseLimit - creditUsedWan);
  const utilizationPct = baseLimit > 0 ? Math.min(100, Math.round((creditUsedWan / baseLimit) * 100)) : 0;

  return {
    creditLevel: ch.creditLevel,
    creditLimitWan: baseLimit,
    creditUsedWan,
    availableWan,
    utilizationPct,
    termDays,
    validUntil: '2027-12-31',
    auditStatus: ch.status === '准入审核' ? '准入复核中' : '年度复核通过',
  };
}

export function groupCustomerAssets(
  assets: CustomerAssetItem[],
  filters: CustomerAssetFilters = {},
  todayMs?: number
): Omit<GroupedCustomerAssetsResult, 'source' | 'fallbackReason'> {
  const refMs = todayMs ?? parseDateMs(getTodayStr()) ?? Date.now();
  const normalizedAssets: CustomerAssetItem[] = assets.map((a) => {
    const track = computeWarrantyTrack(a.serviceStart, a.serviceEnd, a.status, refMs);
    return {
      ...a,
      brand: canonicalBrandName(a.brand),
      status: track.status,
    };
  });

  const kw = filters.keyword?.trim().toLowerCase() || '';
  const targetBrand =
    filters.brand && filters.brand !== '全部' && filters.brand !== '全部品牌'
      ? canonicalBrandName(filters.brand)
      : null;
  const targetStatus =
    filters.status && filters.status !== '全部' ? filters.status : null;
  const targetCustomer = filters.customerName?.trim() || '';

  const filtered = normalizedAssets.filter((item) => {
    if (targetBrand && item.brand !== targetBrand) return false;
    if (targetStatus && item.status !== targetStatus) return false;
    if (targetCustomer && item.customerName !== targetCustomer) return false;
    if (kw) {
      const hay = [
        item.customerName,
        item.snCode,
        item.gatewayId,
        item.productName,
        item.spec,
        item.brand,
        item.contractCode || '',
        item.contractName || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  const companyMap = new Map<string, CustomerAssetItem[]>();
  filtered.forEach((item) => {
    const arr = companyMap.get(item.customerName) || [];
    arr.push(item);
    companyMap.set(item.customerName, arr);
  });

  let totalContracts = 0;
  const groups: CustomerAssetCompanyGroup[] = Array.from(companyMap.entries()).map(
    ([customerName, items]) => {
      const contractMap = new Map<string, CustomerAssetItem[]>();
      items.forEach((it) => {
        const cKey = it.contractCode?.trim() || '未关联合同';
        const arr = contractMap.get(cKey) || [];
        arr.push(it);
        contractMap.set(cKey, arr);
      });

      const contracts: CustomerAssetContractGroup[] = Array.from(contractMap.entries()).map(
        ([cCode, cItems]) => ({
          contractCode: cCode,
          contractName: cItems.find((x) => x.contractName)?.contractName,
          items: cItems,
          totalQty: cItems.reduce((sum, x) => sum + x.qty, 0),
        })
      );
      totalContracts += contracts.length;

      const brands = Array.from(new Set(items.map((x) => x.brand)));
      const sortedDates = items
        .map((x) => ({
          end: x.serviceEnd,
          remain: computeWarrantyTrack(x.serviceStart, x.serviceEnd, x.status, refMs).remainDays,
        }))
        .sort((a, b) => a.end.localeCompare(b.end));

      const expiredCount = items.filter((x) => x.status === '已过保').length;
      const expiringCount = items.filter((x) => x.status === '即将过保').length;
      const worstStatus: AssetWarrantyStatus =
        expiredCount > 0 ? '已过保' : expiringCount > 0 ? '即将过保' : '在使用';

      return {
        key: customerName,
        customerName,
        brands,
        contracts,
        itemCount: items.length,
        totalQty: items.reduce((sum, x) => sum + x.qty, 0),
        earliestEnd: sortedDates[0]?.end || '-',
        earliestRemainDays: sortedDates[0]?.remain ?? null,
        worstStatus,
        expiringCount,
        expiredCount,
      };
    }
  );

  return {
    groups,
    items: filtered,
    summary: {
      totalCustomers: groups.length,
      totalContracts,
      totalItems: filtered.length,
      totalDevices: filtered.reduce((sum, x) => sum + x.qty, 0),
      activeCount: filtered.filter((x) => x.status === '在使用').length,
      expiringCount: filtered.filter((x) => x.status === '即将过保').length,
      expiredCount: filtered.filter((x) => x.status === '已过保').length,
    },
  };
}

/* ============================================================================
 * Mock 会话内存态（支持双模切换下增改查一致）
 * ========================================================================== */

let mockAssets: CustomerAssetItem[] = INITIAL_CUSTOMER_ASSETS.map((a) => ({ ...a }));
let mockChannels: ChannelPartnerRecord[] = INITIAL_CHANNELS.map((c) => ({
  ...c,
  brands: [...c.brands],
  followLogs: c.followLogs.map((l) => ({ ...l })),
}));

let mockSuppliers: SupplierMasterRecord[] = (MODULE_SCHEMAS.lx_supplier_info?.rows || []).map(
  (row, idx) => ({
    id: String(row.id || `sup-${idx + 1}`),
    code: `GYS-${String(idx + 1).padStart(3, '0')}`,
    name: String(row.name || ''),
    tier: String(row.tier || '核心总代'),
    brandLines:
      idx === 0
        ? ['华为', '深信服']
        : idx === 1
        ? ['深信服']
        : idx === 2
        ? ['华为', '华三']
        : idx === 3
        ? ['IP-guard']
        : ['文亭'],
    bank: String(row.bank || ''),
    account: String(row.account || ''),
    paymentTerm: idx % 2 === 0 ? '月结 30 天' : '款到发货',
    status: '启用',
    createdAt: String(row.createdAt || '2025-01-10'),
  })
);

let mockProducts: ProductMasterRecord[] = (MODULE_SCHEMAS.lx_product_info?.rows || []).map(
  (row, idx) => ({
    id: String(row.id || `prd-${idx + 1}`),
    brand: canonicalBrandName(String(row.brand || '华为')),
    code: String(row.code || `PRD-${idx + 1}`),
    name: String(row.name || ''),
    model: String(row.model || ''),
    spec: String(row.spec || ''),
    unit: String(row.unit || '台'),
    listPrice: Number(row.listPrice || 0),
    isStrategic: true,
    status: '在售',
    createdAt: String(row.createdAt || '2025-02-01'),
  })
);

/* ============================================================================
 * 1. 客户资产维保台账 API
 * ========================================================================== */

/**
 * 按「客户公司 → 合同 → 原厂设备维保清单」分组查询资产台账
 * GET /api/v1/assets/grouped-by-customer
 */
export async function listCustomerGroupedAssets(
  filters: CustomerAssetFilters = {},
  fallbackAssets?: CustomerAssetItem[],
  signal?: AbortSignal
): Promise<GroupedCustomerAssetsResult> {
  const localBase = fallbackAssets ?? mockAssets;
  const computeLocal = () => groupCustomerAssets(localBase, filters);

  if (API_MODE !== 'remote') {
    return { ...computeLocal(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      keyword: filters.keyword?.trim(),
      brand: filters.brand,
      status: filters.status,
      customerName: filters.customerName,
    });
    const res = await request<Partial<GroupedCustomerAssetsResult> & { items?: CustomerAssetItem[] }>(
      `${ASSET_CHANNEL_ENDPOINTS.groupedAssets}${qs}`,
      { method: 'GET', signal }
    );
    if (res.data?.groups && Array.isArray(res.data.groups)) {
      const items = Array.isArray(res.data.items)
        ? res.data.items
        : res.data.groups.flatMap((g) => g.contracts.flatMap((c) => c.items));
      const summary =
        res.data.summary ?? groupCustomerAssets(items, {}).summary;
      return {
        groups: res.data.groups,
        items,
        summary,
        source: 'remote',
      };
    }
    if (Array.isArray(res.data?.items)) {
      return { ...groupCustomerAssets(res.data.items, filters), source: 'remote' };
    }
    return { ...computeLocal(), source: 'fallback', fallbackReason: '返回数据结构不完整' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { ...computeLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/**
 * SN 码 / 网关 ID 快速反查归属客户与维保状态
 * GET /api/v1/assets/sn-lookup?q=...
 */
export async function lookupAssetBySn(
  q: string,
  fallbackAssets?: CustomerAssetItem[],
  signal?: AbortSignal
): Promise<SnLookupResult> {
  const trimmed = q.trim();
  const base = fallbackAssets ?? mockAssets;

  const runLocal = (): Omit<SnLookupResult, 'source' | 'fallbackReason'> => {
    if (!trimmed) {
      return { query: '', exactMatch: null, matches: [] };
    }
    const lower = trimmed.toLowerCase();
    const refMs = parseDateMs(getTodayStr()) ?? Date.now();
    const normalized = base.map((item) => ({
      ...item,
      brand: canonicalBrandName(item.brand),
      status: computeWarrantyTrack(item.serviceStart, item.serviceEnd, item.status, refMs).status,
    }));

    const exactMatch =
      normalized.find(
        (a) =>
          a.snCode.toLowerCase() === lower ||
          (a.gatewayId && a.gatewayId.toLowerCase() === lower)
      ) || null;

    const matches = normalized.filter(
      (a) =>
        a.snCode.toLowerCase().includes(lower) ||
        (a.gatewayId && a.gatewayId.toLowerCase().includes(lower)) ||
        a.spec.toLowerCase().includes(lower) ||
        (a.contractCode && a.contractCode.toLowerCase().includes(lower))
    );

    matches.sort((a, b) => {
      if (exactMatch && a.id === exactMatch.id) return -1;
      if (exactMatch && b.id === exactMatch.id) return 1;
      const aStarts = a.snCode.toLowerCase().startsWith(lower) ? 0 : 1;
      const bStarts = b.snCode.toLowerCase().startsWith(lower) ? 0 : 1;
      return aStarts - bStarts;
    });

    return {
      query: trimmed,
      exactMatch: exactMatch || (matches.length === 1 ? matches[0] : null),
      matches,
    };
  };

  if (!trimmed || API_MODE !== 'remote') {
    return { ...runLocal(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({ q: trimmed });
    const res = await request<{ exactMatch?: CustomerAssetItem | null; matches?: CustomerAssetItem[] } | CustomerAssetItem[]>(
      `${ASSET_CHANNEL_ENDPOINTS.snLookup}${qs}`,
      { method: 'GET', signal }
    );
    if (Array.isArray(res.data)) {
      const exact =
        res.data.find((a) => a.snCode.toLowerCase() === trimmed.toLowerCase()) ||
        (res.data.length === 1 ? res.data[0] : null);
      return { query: trimmed, exactMatch: exact, matches: res.data, source: 'remote' };
    }
    const matches = Array.isArray(res.data?.matches) ? res.data.matches : [];
    const exactMatch = res.data?.exactMatch ?? (matches.length === 1 ? matches[0] : null);
    return { query: trimmed, exactMatch, matches, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { ...runLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/**
 * 新增或更新客户资产设备记录
 * POST /api/v1/assets
 */
export async function upsertCustomerAsset(
  payload: UpsertCustomerAssetPayload
): Promise<CustomerAssetItem> {
  const today = getTodayStr();
  const serviceStart = payload.serviceStart?.trim() || today;
  const serviceEnd = payload.serviceEnd.trim();
  const computed = computeWarrantyTrack(serviceStart, serviceEnd, payload.status);

  const normalizedRecord: CustomerAssetItem = {
    id: payload.id || `ast-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    customerName: payload.customerName.trim(),
    brand: canonicalBrandName(payload.brand),
    productName: payload.productName.trim(),
    spec: payload.spec.trim() || payload.productName.trim(),
    snCode: payload.snCode.trim(),
    gatewayId: payload.gatewayId?.trim() || payload.snCode.trim(),
    qty: Math.max(1, Math.round(Number(payload.qty) || 1)),
    serviceStart,
    serviceEnd,
    contractCode: payload.contractCode?.trim() || 'XSHT-NEW',
    contractName: payload.contractName?.trim() || undefined,
    status: computed.status,
  };

  if (API_MODE === 'remote') {
    try {
      const res = await request<CustomerAssetItem>(ASSET_CHANNEL_ENDPOINTS.assets, {
        method: 'POST',
        body: JSON.stringify(normalizedRecord),
      });
      if (res.data) return res.data;
    } catch {
      // 后端尚未就绪时降级写入本地状态
    }
  }

  const idx = mockAssets.findIndex((a) => a.id === normalizedRecord.id);
  if (idx >= 0) {
    mockAssets = mockAssets.map((a, i) => (i === idx ? normalizedRecord : a));
  } else {
    mockAssets = [normalizedRecord, ...mockAssets];
  }
  return { ...normalizedRecord };
}

/* ============================================================================
 * 2. 渠道伙伴体系与经营分析 API
 * ========================================================================== */

/**
 * 查询渠道伙伴列表（支持 archive 档案视图与 operation 经营视图筛选）
 * GET /api/v1/channels
 */
export async function listChannels(
  params: ListChannelsParams = {},
  fallbackChannels?: ChannelPartnerRecord[],
  signal?: AbortSignal
): Promise<ChannelListResult> {
  const base = fallbackChannels ?? mockChannels;

  const filterLocal = (rows: ChannelPartnerRecord[]) => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    return rows.filter((c) => {
      if (params.mode === 'operation' && c.status === '已冻结') return false;
      if (params.tier && params.tier !== '全部' && c.tier !== params.tier) return false;
      if (params.region && params.region !== '全部大区' && c.region !== params.region) return false;
      if (params.status && params.status !== '全部' && c.status !== params.status) return false;
      if (params.overdueOnly && c.overdueFollowDays <= 14) return false;
      if (kw) {
        const hay = [
          c.name,
          c.code,
          c.owner,
          c.contactName,
          c.region,
          ...c.brands.map(canonicalBrandName),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  };

  if (API_MODE !== 'remote') {
    const items = filterLocal(base);
    return { items, total: items.length, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      mode: params.mode,
      tier: params.tier,
      region: params.region,
      status: params.status,
      overdueOnly: params.overdueOnly ? true : undefined,
      keyword: params.keyword?.trim(),
    });
    const res = await request<ChannelPartnerRecord[] | { items: ChannelPartnerRecord[]; total?: number }>(
      `${ASSET_CHANNEL_ENDPOINTS.channels}${qs}`,
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : filterLocal(base);
    return {
      items,
      total: Array.isArray(res.data) ? items.length : res.data?.total ?? items.length,
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    const items = filterLocal(base);
    return { items, total: items.length, source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/**
 * 新建渠道伙伴档案
 * POST /api/v1/channels
 */
export async function createChannel(payload: CreateChannelPayload): Promise<ChannelPartnerRecord> {
  const today = getTodayStr();
  const seq = String(mockChannels.length + 1).padStart(3, '0');
  const defaultRebate =
    payload.tier === '金牌总代' ? '6.0%' : payload.tier === '核心银牌' ? '5.0%' : '4.0%';

  const created: ChannelPartnerRecord = {
    id: `ch-${Date.now()}`,
    code: `QD-${today.slice(0, 4)}-${seq}`,
    name: payload.name.trim(),
    tier: payload.tier,
    region: payload.region,
    status: payload.status || '准入审核',
    owner: payload.owner.trim() || '陈志远',
    annualTarget: Math.max(0, Number(payload.annualTarget) || 600),
    actualAmount: Math.max(0, Number(payload.actualAmount) || 0),
    rebateRate: payload.rebateRate || defaultRebate,
    activeCustomers: payload.activeCustomers ?? 0,
    contractCount: payload.contractCount ?? 0,
    overdueFollowDays: 0,
    lastFollowAt: today,
    brands: (payload.brands.length ? payload.brands : ['华为', '深信服']).map(canonicalBrandName),
    contactName: payload.contactName.trim() || '待补充',
    contactPhone: payload.contactPhone.trim() || '13800000000',
    creditLevel: payload.creditLevel || 'AA',
    followLogs: [
      {
        id: `fl-${Date.now()}`,
        date: today,
        operator: payload.owner.trim() || '陈志远',
        content: `完成渠道伙伴「${payload.name.trim()}」准入建档，分配等级 ${payload.tier}。`,
      },
    ],
  };

  if (API_MODE === 'remote') {
    try {
      const res = await request<ChannelPartnerRecord>(ASSET_CHANNEL_ENDPOINTS.channels, {
        method: 'POST',
        body: JSON.stringify({ ...created, creditLimitWan: payload.creditLimitWan }),
      });
      if (res.data) return res.data;
    } catch {
      // 降级本地落库
    }
  }

  mockChannels = [created, ...mockChannels];
  return { ...created };
}

/**
 * 提交渠道商务跟进纪要（自动清零超期未访天数）
 * POST /api/v1/channels/:id/follow-ups
 */
export async function addChannelFollowUp(
  id: string,
  payload: AddChannelFollowUpPayload
): Promise<AddChannelFollowUpResult> {
  const today = getTodayStr();
  const content = payload.content.trim();
  const log = {
    id: `fl-${Date.now()}`,
    date: today,
    operator: payload.operator?.trim() || '当前用户',
    content,
  };

  const applyLocal = (): Omit<AddChannelFollowUpResult, 'source' | 'fallbackReason'> => {
    let nextStatus: ChannelPartnerRecord['status'] = '合作中';
    mockChannels = mockChannels.map((c) => {
      if (c.id !== id) return c;
      nextStatus = c.status === '预警跟进' ? '合作中' : c.status;
      return {
        ...c,
        overdueFollowDays: 0,
        lastFollowAt: today,
        status: nextStatus,
        followLogs: [log, ...c.followLogs],
      };
    });
    return {
      channelId: id,
      log,
      overdueFollowDays: 0,
      lastFollowAt: today,
      status: nextStatus,
    };
  };

  if (API_MODE !== 'remote') {
    return { ...applyLocal(), source: 'mock' };
  }

  try {
    const res = await request<Partial<AddChannelFollowUpResult>>(
      ASSET_CHANNEL_ENDPOINTS.channelFollowUps(id),
      {
        method: 'POST',
        body: JSON.stringify({
          content,
          operator: log.operator,
          followType: payload.followType || '渠道跟进',
        }),
      }
    );
    const local = applyLocal();
    return {
      ...local,
      ...(res.data || {}),
      source: 'remote',
    };
  } catch (err) {
    return { ...applyLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/**
 * 批量交接渠道归属负责人
 * POST /api/v1/channels/handover
 */
export async function handoverChannels(
  payload: HandoverChannelsPayload
): Promise<HandoverChannelsResult> {
  const today = getTodayStr();
  const ids = Array.from(new Set(payload.channelIds.filter(Boolean)));
  const targetOwner = payload.targetOwner.trim();

  const applyLocal = (): Omit<HandoverChannelsResult, 'source' | 'fallbackReason'> => {
    mockChannels = mockChannels.map((c) => {
      if (!ids.includes(c.id)) return c;
      const reasonSuffix = payload.reason?.trim() ? `（原因：${payload.reason.trim()}）` : '';
      return {
        ...c,
        owner: targetOwner,
        followLogs: [
          {
            id: `fl-ho-${Date.now()}-${c.id}`,
            date: today,
            operator: payload.operator?.trim() || '当前用户',
            content: `渠道负责人已交接至 ${targetOwner}${reasonSuffix}`,
          },
          ...c.followLogs,
        ],
      };
    });
    return {
      updatedIds: ids,
      targetOwner,
      handedOverAt: today,
    };
  };

  if (API_MODE !== 'remote') {
    return { ...applyLocal(), source: 'mock' };
  }

  try {
    const res = await request<Partial<HandoverChannelsResult>>(
      ASSET_CHANNEL_ENDPOINTS.channelHandover,
      {
        method: 'POST',
        body: JSON.stringify({
          channelIds: ids,
          targetOwner,
          reason: payload.reason?.trim(),
        }),
      }
    );
    const local = applyLocal();
    return {
      ...local,
      ...(res.data || {}),
      source: 'remote',
    };
  } catch (err) {
    return { ...applyLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

const REGION_ORDER: ChannelPartnerRecord['region'][] = [
  '华南大区',
  '华东大区',
  '华北大区',
  '西南大区',
];

const QUARTER_SCALE_MAP: Record<ChannelQuarterFilter, number> = {
  ALL: 1,
  Q1: 0.18,
  Q2: 0.22,
  Q3: 0.27,
  Q4: 0.33,
};

export function buildChannelAnalyticsSnapshot(
  channels: ChannelPartnerRecord[],
  params: ChannelAnalyticsParams = {}
): Omit<ChannelAnalyticsResult, 'source' | 'fallbackReason'> {
  const quarter = params.quarter || 'ALL';
  const scale = QUARTER_SCALE_MAP[quarter] ?? 1;
  const brandFilter =
    params.brand && params.brand !== '全部' && params.brand !== '全部品牌'
      ? canonicalBrandName(params.brand)
      : null;

  const scoped = channels.filter((c) => {
    if (params.region && params.region !== '全部大区' && c.region !== params.region) return false;
    if (params.tier && params.tier !== '全部' && c.tier !== params.tier) return false;
    if (brandFilter && !c.brands.map(canonicalBrandName).includes(brandFilter)) return false;
    return true;
  });

  const totalTarget = Math.round(scoped.reduce((s, c) => s + c.annualTarget, 0) * scale);
  const totalActual = Math.round(scoped.reduce((s, c) => s + c.actualAmount, 0) * scale);
  const attainmentRate =
    totalTarget > 0 ? Number(((totalActual / totalTarget) * 100).toFixed(1)) : 0;

  const goldActual = Math.round(
    scoped
      .filter((c) => c.tier === '金牌总代')
      .reduce((s, c) => s + c.actualAmount, 0) * scale
  );
  const goldSharePct = totalActual > 0 ? Math.round((goldActual / totalActual) * 100) : 0;
  const activePartnerCount = scoped.filter((c) => c.overdueFollowDays <= 14).length;
  const overdueCount = scoped.filter((c) => c.overdueFollowDays > 14).length;
  const avgFollowGapDays =
    scoped.length > 0
      ? Number((scoped.reduce((s, c) => s + c.overdueFollowDays, 0) / scoped.length).toFixed(1))
      : 0;

  // 大区维度始终基于 tier/brand 过滤后的全大区集合，便于点击环段联动筛选
  const regionBase = channels.filter((c) => {
    if (params.tier && params.tier !== '全部' && c.tier !== params.tier) return false;
    if (brandFilter && !c.brands.map(canonicalBrandName).includes(brandFilter)) return false;
    return true;
  });

  const regionBreakdown: ChannelRegionOutputItem[] = REGION_ORDER.map((r) => {
    const list = regionBase.filter((c) => c.region === r);
    const target = Math.round(list.reduce((s, c) => s + c.annualTarget, 0) * scale);
    const actual = Math.round(list.reduce((s, c) => s + c.actualAmount, 0) * scale);
    return {
      region: r,
      target,
      actual,
      attainmentRate: target > 0 ? Number(((actual / target) * 100).toFixed(1)) : 0,
      partnerCount: list.length,
      activeCustomers: list.reduce((s, c) => s + c.activeCustomers, 0),
    };
  });

  // 原厂品牌产出分布（按渠道授牌品牌权重分摊签约产出）
  const brandAgg = new Map<string, { actual: number; target: number; partners: Set<string> }>();
  scoped.forEach((c) => {
    const canonicalBrands = Array.from(new Set(c.brands.map(canonicalBrandName)));
    if (!canonicalBrands.length) return;
    const shareActual = (c.actualAmount * scale) / canonicalBrands.length;
    const shareTarget = (c.annualTarget * scale) / canonicalBrands.length;
    canonicalBrands.forEach((b) => {
      const cur = brandAgg.get(b) || { actual: 0, target: 0, partners: new Set<string>() };
      cur.actual += shareActual;
      cur.target += shareTarget;
      cur.partners.add(c.id);
      brandAgg.set(b, cur);
    });
  });

  const brandTotalActual = Array.from(brandAgg.values()).reduce((s, v) => s + v.actual, 0);
  const brandBreakdown: ChannelBrandOutputItem[] = Array.from(brandAgg.entries())
    .map(([brand, v]) => ({
      brand,
      actual: Math.round(v.actual),
      target: Math.round(v.target),
      partnerCount: v.partners.size,
      sharePct: brandTotalActual > 0 ? Number(((v.actual / brandTotalActual) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.actual - a.actual);

  // 渠道跟进活跃度分桶
  const totalScoped = scoped.length;
  const activeCnt = scoped.filter((c) => c.overdueFollowDays <= 7).length;
  const normalCnt = scoped.filter((c) => c.overdueFollowDays > 7 && c.overdueFollowDays <= 14).length;
  const warnCnt = scoped.filter((c) => c.overdueFollowDays > 14 && c.overdueFollowDays <= 30).length;
  const dormantCnt = scoped.filter((c) => c.overdueFollowDays > 30).length;

  const toPct = (n: number) => (totalScoped > 0 ? Number(((n / totalScoped) * 100).toFixed(1)) : 0);
  const activityBreakdown: ChannelActivityBucket[] = [
    { key: 'active', label: '高频活跃', rangeLabel: '7天内拜访', count: activeCnt, ratioPct: toPct(activeCnt), color: '#0F8A5F' },
    { key: 'normal', label: '常规跟进', rangeLabel: '8-14天', count: normalCnt, ratioPct: toPct(normalCnt), color: '#2356D8' },
    { key: 'warn', label: '超期预警', rangeLabel: '15-30天', count: warnCnt, ratioPct: toPct(warnCnt), color: '#D97706' },
    { key: 'dormant', label: '沉睡待激活', rangeLabel: '30天以上', count: dormantCnt, ratioPct: toPct(dormantCnt), color: '#DC2626' },
  ];

  // 月度直签 × 渠道趋势（随大区/周期比例响应）
  const regionRatio =
    channels.length > 0
      ? Math.max(0.15, scoped.reduce((s, c) => s + c.actualAmount, 0) / Math.max(1, channels.reduce((s, c) => s + c.actualAmount, 0)))
      : 1;
  const baseMonths: { month: string; direct: number; channel: number }[] =
    quarter === 'Q1'
      ? [
          { month: '1月', direct: 410, channel: 345 },
          { month: '2月', direct: 385, channel: 320 },
          { month: '3月', direct: 490, channel: 430 },
        ]
      : quarter === 'Q2'
      ? [
          { month: '4月', direct: 510, channel: 455 },
          { month: '5月', direct: 560, channel: 495 },
          { month: '6月', direct: 625, channel: 570 },
        ]
      : quarter === 'Q3'
      ? [
          { month: '7月', direct: 540, channel: 460 },
          { month: '8月', direct: 590, channel: 510 },
          { month: '9月', direct: 680, channel: 610 },
        ]
      : quarter === 'Q4'
      ? [
          { month: '10月', direct: 650, channel: 645 },
          { month: '11月', direct: 720, channel: 705 },
          { month: '12月', direct: 795, channel: 765 },
        ]
      : [
          { month: '7月', direct: 540, channel: 460 },
          { month: '8月', direct: 590, channel: 510 },
          { month: '9月', direct: 680, channel: 610 },
          { month: '10月', direct: 650, channel: 645 },
          { month: '11月', direct: 720, channel: 705 },
          { month: '12月', direct: 795, channel: 765 },
        ];

  const monthlyTrend: ChannelMonthlyTrendPoint[] = baseMonths.map((pt) => ({
    month: pt.month,
    directAmount: Math.round(pt.direct * regionRatio),
    channelAmount: Math.round(pt.channel * regionRatio),
  }));

  const partnerRows: ChannelAnalyticsPartnerRow[] = [...scoped]
    .sort((a, b) => b.actualAmount - a.actualAmount)
    .map((c) => {
      const target = Math.round(c.annualTarget * scale);
      const actual = Math.round(c.actualAmount * scale);
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        region: c.region,
        tier: c.tier,
        status: c.status,
        owner: c.owner,
        brands: c.brands.map(canonicalBrandName),
        creditLevel: c.creditLevel,
        target,
        actual,
        attainmentRate: target > 0 ? Math.round((actual / target) * 100) : 0,
        rebateRate: c.rebateRate,
        activeCustomers: c.activeCustomers,
        overdueFollowDays: c.overdueFollowDays,
      };
    });

  return {
    summary: {
      totalTarget,
      totalActual,
      attainmentRate,
      goldSharePct,
      partnerCount: scoped.length,
      activePartnerCount,
      overdueCount,
      avgFollowGapDays,
    },
    regionBreakdown,
    brandBreakdown,
    activityBreakdown,
    monthlyTrend,
    partnerRows,
  };
}

/**
 * 获取渠道经营分析汇总（大区产出、原厂品牌分布、活跃度与双轨趋势）
 * GET /api/v1/channels/analytics
 */
export async function getChannelAnalytics(
  params: ChannelAnalyticsParams = {},
  fallbackChannels?: ChannelPartnerRecord[],
  signal?: AbortSignal
): Promise<ChannelAnalyticsResult> {
  const base = fallbackChannels ?? mockChannels;
  const computeLocal = () => buildChannelAnalyticsSnapshot(base, params);

  if (API_MODE !== 'remote') {
    return { ...computeLocal(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      region: params.region,
      quarter: params.quarter,
      tier: params.tier,
      brand: params.brand,
    });
    const res = await request<Partial<ChannelAnalyticsResult>>(
      `${ASSET_CHANNEL_ENDPOINTS.channelAnalytics}${qs}`,
      { method: 'GET', signal }
    );
    const local = computeLocal();
    const rd = res.data;
    const validSummary =
      rd?.summary &&
      typeof rd.summary.totalTarget === 'number' &&
      typeof rd.summary.totalActual === 'number' &&
      typeof rd.summary.attainmentRate === 'number' &&
      typeof rd.summary.partnerCount === 'number' &&
      typeof rd.summary.activePartnerCount === 'number';
    const validRegions =
      Array.isArray(rd?.regionBreakdown) &&
      rd.regionBreakdown.every((r) => r && typeof r.actual === 'number' && typeof r.region === 'string');
    const validBrands =
      Array.isArray(rd?.brandBreakdown) &&
      rd.brandBreakdown.every((b) => b && typeof b.actual === 'number' && typeof b.brand === 'string');
    return {
      summary: validSummary ? rd!.summary! : local.summary,
      regionBreakdown: validRegions ? rd!.regionBreakdown! : local.regionBreakdown,
      brandBreakdown: validBrands ? rd!.brandBreakdown! : local.brandBreakdown,
      activityBreakdown: Array.isArray(rd?.activityBreakdown) && rd.activityBreakdown.length > 0 ? rd.activityBreakdown : local.activityBreakdown,
      monthlyTrend: Array.isArray(rd?.monthlyTrend) && rd.monthlyTrend.length > 0 ? rd.monthlyTrend : local.monthlyTrend,
      partnerRows: Array.isArray(rd?.partnerRows) && rd.partnerRows.length > 0 ? rd.partnerRows : local.partnerRows,
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { ...computeLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/* ============================================================================
 * 3. 供应链主数据 API（供应商档案 & 标准产品库）
 * ========================================================================== */

/**
 * 查询供应商主数据列表
 * GET /api/v1/master/suppliers
 */
export async function listSuppliers(
  params: ListSuppliersParams = {},
  signal?: AbortSignal
): Promise<SupplierMasterListResult> {
  const filterLocal = (rows: SupplierMasterRecord[]) => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    return rows.filter((s) => {
      if (params.tier && params.tier !== '全部' && s.tier !== params.tier) return false;
      if (params.status && params.status !== '全部' && s.status !== params.status) return false;
      if (kw) {
        const hay = [s.code, s.name, s.bank, s.account, ...s.brandLines].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  };

  if (API_MODE !== 'remote') {
    const items = filterLocal(mockSuppliers);
    return { items, total: items.length, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      keyword: params.keyword?.trim(),
      tier: params.tier,
      status: params.status,
    });
    const res = await request<SupplierMasterRecord[] | { items: SupplierMasterRecord[]; total?: number }>(
      `${ASSET_CHANNEL_ENDPOINTS.suppliers}${qs}`,
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : filterLocal(mockSuppliers);
    return {
      items,
      total: Array.isArray(res.data) ? items.length : res.data?.total ?? items.length,
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    const items = filterLocal(mockSuppliers);
    return { items, total: items.length, source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/**
 * 新增或更新供应商主数据
 * POST /api/v1/master/suppliers
 */
export async function upsertSupplier(
  payload: UpsertSupplierPayload
): Promise<SupplierMasterRecord> {
  const today = getTodayStr();
  const existing = payload.id ? mockSuppliers.find((s) => s.id === payload.id) : undefined;
  const saved: SupplierMasterRecord = {
    id: existing?.id || payload.id || `sup-${Date.now()}`,
    code:
      payload.code?.trim() ||
      existing?.code ||
      `GYS-${String(mockSuppliers.length + 1).padStart(3, '0')}`,
    name: payload.name.trim(),
    tier: payload.tier.trim() || '核心总代',
    brandLines: (payload.brandLines || existing?.brandLines || []).map(canonicalBrandName),
    bank: payload.bank.trim(),
    account: payload.account.trim(),
    paymentTerm: payload.paymentTerm?.trim() || existing?.paymentTerm || '月结 30 天',
    contactName: payload.contactName?.trim() || existing?.contactName,
    contactPhone: payload.contactPhone?.trim() || existing?.contactPhone,
    status: payload.status || existing?.status || '启用',
    createdAt: existing?.createdAt || today,
    updatedAt: today,
  };

  if (API_MODE === 'remote') {
    try {
      const res = await request<SupplierMasterRecord>(ASSET_CHANNEL_ENDPOINTS.suppliers, {
        method: 'POST',
        body: JSON.stringify(saved),
      });
      if (res.data) return res.data;
    } catch {
      // 降级本地落库
    }
  }

  if (existing) {
    mockSuppliers = mockSuppliers.map((s) => (s.id === existing.id ? saved : s));
  } else {
    mockSuppliers = [saved, ...mockSuppliers];
  }
  return { ...saved };
}

/**
 * 查询标准产品库主数据
 * GET /api/v1/master/products
 */
export async function listProducts(
  params: ListProductsParams = {},
  signal?: AbortSignal
): Promise<ProductMasterListResult> {
  const filterLocal = (rows: ProductMasterRecord[]) => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    const brand =
      params.brand && params.brand !== '全部' && params.brand !== '全部品牌'
        ? canonicalBrandName(params.brand)
        : null;
    return rows.filter((p) => {
      if (brand && canonicalBrandName(p.brand) !== brand) return false;
      if (params.status && params.status !== '全部' && p.status !== params.status) return false;
      if (kw) {
        const hay = [p.code, p.name, p.model, p.spec, p.brand].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  };

  if (API_MODE !== 'remote') {
    const items = filterLocal(mockProducts);
    return { items, total: items.length, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      keyword: params.keyword?.trim(),
      brand: params.brand,
      status: params.status,
    });
    const res = await request<ProductMasterRecord[] | { items: ProductMasterRecord[]; total?: number }>(
      `${ASSET_CHANNEL_ENDPOINTS.products}${qs}`,
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : filterLocal(mockProducts);
    return {
      items,
      total: Array.isArray(res.data) ? items.length : res.data?.total ?? items.length,
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    const items = filterLocal(mockProducts);
    return { items, total: items.length, source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/**
 * 新增或更新标准产品主数据
 * POST /api/v1/master/products
 */
export async function upsertProduct(
  payload: UpsertProductPayload
): Promise<ProductMasterRecord> {
  const today = getTodayStr();
  const existing = payload.id ? mockProducts.find((p) => p.id === payload.id) : undefined;
  const saved: ProductMasterRecord = {
    id: existing?.id || payload.id || `prd-${Date.now()}`,
    brand: canonicalBrandName(payload.brand),
    code: payload.code.trim(),
    name: payload.name.trim(),
    model: payload.model.trim(),
    spec: payload.spec.trim(),
    unit: payload.unit?.trim() || existing?.unit || '台',
    listPrice: Math.max(0, Number(payload.listPrice) || 0),
    invoiceName: payload.invoiceName?.trim() || existing?.invoiceName,
    isStrategic: payload.isStrategic ?? existing?.isStrategic ?? true,
    status: payload.status || existing?.status || '在售',
    createdAt: existing?.createdAt || today,
    updatedAt: today,
  };

  if (API_MODE === 'remote') {
    try {
      const res = await request<ProductMasterRecord>(ASSET_CHANNEL_ENDPOINTS.products, {
        method: 'POST',
        body: JSON.stringify(saved),
      });
      if (res.data) return res.data;
    } catch {
      // 降级本地落库
    }
  }

  if (existing) {
    mockProducts = mockProducts.map((p) => (p.id === existing.id ? saved : p));
  } else {
    mockProducts = [saved, ...mockProducts];
  }
  return { ...saved };
}

export const assetChannelApi = {
  listCustomerGroupedAssets,
  lookupAssetBySn,
  upsertCustomerAsset,
  listChannels,
  createChannel,
  addChannelFollowUp,
  handoverChannels,
  getChannelAnalytics,
  listSuppliers,
  upsertSupplier,
  listProducts,
  upsertProduct,
};
