import { normalizeVendorName } from '@/components/common/VendorLogo';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { INITIAL_CHANNELS } from '@/mock/channelData';
import { INITIAL_CUSTOMER_ASSETS } from '@/mock/enhancedSeedData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import { API_MODE, downloadBlob, request } from '@/services/http';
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
  assetById: (id: string) => `/assets/${encodeURIComponent(id)}`,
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
  customerId?: string;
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
  remark?: string;
}

export interface ListChannelsParams {
  mode?: 'archive' | 'operation';
  tier?: '全部' | ChannelPartnerRecord['tier'];
  region?: string;
  status?: string;
  brand?: string;
  overdueOnly?: boolean;
  keyword?: string;
}

export type AdaptedChannelPartnerRecord = ChannelPartnerRecord & {
  creditLimit?: number;
  creditLimitWan?: number;
  ownerId?: string;
};

export interface ChannelListResult {
  items: AdaptedChannelPartnerRecord[];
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

const OWNER_ID_NAME_MAP: Record<string, string> = {
  'user:admin': '向望俊',
  'user:xiangwangjun': '向望俊',
  'user:chenzy': '陈志远',
  'user:wanghy': '王海洋',
  'user:fangm': '方明',
  'user:lijh': '李嘉豪',
  'user:wusq': '吴思琪',
  'user:sunxm': '孙晓梅',
  ...Object.fromEntries(ORG_EMPLOYEES.map((e) => [e.id, e.name])),
  ...Object.fromEntries(ORG_EMPLOYEES.map((e) => [`user:${e.username}`, e.name])),
};

const TIER_DEFAULT_TARGET: Record<ChannelPartnerRecord['tier'], number> = {
  金牌总代: 1200,
  核心银牌: 600,
  认证伙伴: 100,
};

const TIER_DEFAULT_REBATE: Record<ChannelPartnerRecord['tier'], string> = {
  金牌总代: '6.0%',
  核心银牌: '5.0%',
  认证伙伴: '4.0%',
};

function toFiniteNum(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toWanFromYuan(value: unknown): number | null {
  const n = toFiniteNum(value);
  if (n === null || n < 0) return null;
  if (n === 0) return 0;
  const wan = n / 10000;
  return Number.isInteger(wan) ? wan : Number(wan.toFixed(1));
}

function toDateOnly(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : trimmed.slice(0, 10);
}

function computeOverdueDaysFromDate(dateStr: string): number {
  const visitMs = parseDateMs(dateStr);
  const todayMs = parseDateMs(getTodayStr());
  if (visitMs === null || todayMs === null) return 0;
  return Math.max(0, Math.floor((todayMs - visitMs) / 86400000));
}

function mapWarrantyStatusToApi(status?: '全部' | AssetWarrantyStatus): string | undefined {
  if (!status || status === '全部') return undefined;
  if (status === '在使用') return 'active';
  if (status === '即将过保') return 'expiring90';
  if (status === '已过保') return 'expired';
  return undefined;
}

function mapApiWarrantyStatus(raw: unknown): AssetWarrantyStatus | undefined {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val === 'active' || val === '在使用' || val === '在保') return '在使用';
  if (val === 'expiring90' || val === 'expiring' || val === '即将过保' || val === '临期') return '即将过保';
  if (val === 'expired' || val === '已过保') return '已过保';
  return undefined;
}

export function normalizeRemoteAssetItem(
  raw: unknown,
  fallbackCustomerName?: string
): CustomerAssetItem & { customerId?: string; remark?: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const serviceStart = toDateOnly(r.serviceStart) || '';
  const serviceEnd = toDateOnly(r.serviceEnd ?? r.expireDate) || '';
  const mappedStatus = mapApiWarrantyStatus(r.warrantyStatus ?? r.status);
  const computed = computeWarrantyTrack(serviceStart, serviceEnd, mappedStatus);
  const snRaw = String(r.snCode ?? r.serialNo ?? '').trim();
  const gwRaw = String(r.gatewayId ?? '').trim();
  const modelRaw = String(r.productModel ?? r.model ?? '').trim();
  const productNameRaw = String(r.productName ?? '').trim();
  const specRaw = String(r.spec ?? '').trim();

  return {
    id: String(r.id ?? `ast-${Math.random().toString(36).slice(2, 8)}`),
    customerId: typeof r.customerId === 'string' ? r.customerId : undefined,
    customerName: String(r.customerName ?? fallbackCustomerName ?? '未命名客户').trim() || '未命名客户',
    brand: canonicalBrandName(String(r.vendorBrand ?? r.brand ?? '其他')),
    remark: typeof r.remark === 'string' ? r.remark.trim() : undefined,
    productName: productNameRaw || modelRaw || '网络安全设备',
    spec: specRaw || modelRaw || productNameRaw || '-',
    snCode: snRaw || gwRaw || '-',
    gatewayId: gwRaw,
    qty: Math.max(1, Math.round(toFiniteNum(r.quantity ?? r.qty) ?? 1)),
    serviceStart,
    serviceEnd,
    contractCode: String(r.contractNo ?? r.contractCode ?? '').trim() || '未关联合同',
    contractName: typeof r.contractName === 'string' && r.contractName.trim() ? r.contractName.trim() : undefined,
    status: mappedStatus ?? computed.status,
  };
}

function normalizeChannelTier(raw: unknown): ChannelPartnerRecord['tier'] {
  const val = typeof raw === 'string' ? raw.trim() : '';
  const lower = val.toLowerCase();
  if (val === '金牌总代' || val === '金牌' || lower === 'gold' || lower === 'gold_partner') {
    return '金牌总代';
  }
  if (val === '核心银牌' || val === '银牌' || lower === 'silver' || lower === 'silver_partner') {
    return '核心银牌';
  }
  return '认证伙伴';
}

function normalizeChannelStatus(raw: unknown): ChannelPartnerRecord['status'] {
  const val = typeof raw === 'string' ? raw.trim() : '';
  const lower = val.toLowerCase();
  if (val === '预警跟进' || val === '超期预警' || lower === 'warning' || lower === 'warn' || lower === 'overdue') {
    return '预警跟进';
  }
  if (val === '准入审核' || val === '待审核' || lower === 'pending' || lower === 'review' || lower === 'audit') {
    return '准入审核';
  }
  if (val === '已冻结' || val === '暂停合作' || val === '已停用' || lower === 'inactive' || lower === 'disabled' || lower === 'frozen') {
    return '已冻结';
  }
  return '合作中';
}

function normalizeChannelRegion(raw: unknown): ChannelPartnerRecord['region'] {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (val === '华南大区' || val.includes('华南')) return '华南大区';
  if (val === '华东大区' || val.includes('华东')) return '华东大区';
  if (val === '华北大区' || val.includes('华北')) return '华北大区';
  if (val === '西南大区' || val.includes('西南')) return '西南大区';
  return '华南大区';
}

export function normalizeRemoteChannelPartner(raw: unknown): AdaptedChannelPartnerRecord {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const tier = normalizeChannelTier(r.tier ?? r.level);
  const region = normalizeChannelRegion(r.region);
  const status = normalizeChannelStatus(r.status);

  const explicitActual = toFiniteNum(r.actualAmount);
  const outputWan = toWanFromYuan(r.annualOutput);
  const actualAmount = Math.max(0, explicitActual ?? outputWan ?? 0);

  const creditLimitYuan = toFiniteNum(r.creditLimit);
  const explicitCreditWan = toFiniteNum(r.creditLimitWan);
  const creditLimitWan = explicitCreditWan ?? toWanFromYuan(r.creditLimit) ?? undefined;

  const explicitTarget = toFiniteNum(r.annualTarget);
  const derivedTarget = Math.max(
    TIER_DEFAULT_TARGET[tier],
    actualAmount > 0 ? Math.round((actualAmount * 1.12) / 10) * 10 : TIER_DEFAULT_TARGET[tier]
  );
  const annualTarget = explicitTarget !== null && explicitTarget > 0 ? explicitTarget : derivedTarget;

  const rawCreditLevel = typeof r.creditLevel === 'string' ? r.creditLevel.trim().toUpperCase() : '';
  const creditLevel: ChannelPartnerRecord['creditLevel'] =
    rawCreditLevel === 'AAA' || rawCreditLevel === 'AA' || rawCreditLevel === 'A'
      ? rawCreditLevel
      : creditLimitWan !== undefined
      ? creditLimitWan >= 200
        ? 'AAA'
        : creditLimitWan >= 100
        ? 'AA'
        : 'A'
      : tier === '金牌总代'
      ? 'AAA'
      : tier === '核心银牌'
      ? 'AA'
      : 'A';

  const ownerIdRaw = typeof r.ownerId === 'string' ? r.ownerId.trim() : '';
  const owner =
    (typeof r.owner === 'string' && r.owner.trim()) ||
    (typeof r.ownerName === 'string' && r.ownerName.trim()) ||
    OWNER_ID_NAME_MAP[ownerIdRaw] ||
    (ownerIdRaw && !ownerIdRaw.startsWith('user:') ? ownerIdRaw : '') ||
    '渠道运营';

  const lastFollowAt = toDateOnly(r.lastFollowAt ?? r.lastVisitAt);
  const explicitOverdue = toFiniteNum(r.overdueFollowDays);
  const overdueFollowDays =
    explicitOverdue !== null && explicitOverdue >= 0
      ? Math.round(explicitOverdue)
      : lastFollowAt
      ? computeOverdueDaysFromDate(lastFollowAt)
      : status === '预警跟进'
      ? 21
      : 0;

  const brands = Array.isArray(r.brands)
    ? Array.from(new Set(r.brands.map((b) => canonicalBrandName(String(b))).filter(Boolean)))
    : [];

  const followLogs = Array.isArray(r.followLogs)
    ? r.followLogs
        .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
        .map((l, idx) => ({
          id: String(l.id ?? `fl-${idx}`),
          date: toDateOnly(l.date ?? l.createdAt) || getTodayStr(),
          operator: String(
            l.operator ?? OWNER_ID_NAME_MAP[String(l.operatorId ?? '')] ?? '渠道运营'
          ),
          content: String(l.content ?? ''),
        }))
    : [];

  const rebateRate =
    typeof r.rebateRate === 'string' && r.rebateRate.trim()
      ? r.rebateRate.trim()
      : TIER_DEFAULT_REBATE[tier];

  return {
    id: String(r.id ?? r.code ?? `ch-${Math.random().toString(36).slice(2, 8)}`),
    code: String(r.code ?? r.id ?? '-'),
    name: String(r.name ?? '未命名渠道'),
    tier,
    region,
    status,
    owner,
    ownerId: ownerIdRaw || undefined,
    annualTarget,
    actualAmount,
    rebateRate,
    activeCustomers: Math.max(0, Math.round(toFiniteNum(r.activeCustomers) ?? 0)),
    contractCount: Math.max(0, Math.round(toFiniteNum(r.contractCount) ?? 0)),
    overdueFollowDays,
    lastFollowAt,
    brands,
    contactName: String(r.contactName ?? '').trim() || '待补充',
    contactPhone: String(r.contactPhone ?? '').trim(),
    creditLevel,
    creditLimit: creditLimitYuan ?? undefined,
    creditLimitWan,
    followLogs,
  };
}

export function getChannelCreditProfile(ch: AdaptedChannelPartnerRecord): ChannelCreditProfile {
  const derivedLimit =
    ch.creditLevel === 'AAA'
      ? Math.max(500, Math.round((ch.annualTarget * 0.32) / 50) * 50)
      : ch.creditLevel === 'AA'
      ? Math.max(200, Math.round((ch.annualTarget * 0.24) / 20) * 20)
      : Math.max(80, Math.round((ch.annualTarget * 0.16) / 10) * 10);

  const baseLimit =
    typeof ch.creditLimitWan === 'number' && Number.isFinite(ch.creditLimitWan) && ch.creditLimitWan > 0
      ? ch.creditLimitWan
      : derivedLimit;

  const termDays = ch.creditLevel === 'AAA' ? 90 : ch.creditLevel === 'AA' ? 60 : 30;
  const rawUsed = Math.round((ch.actualAmount || 0) * 0.14);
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
    const key = (item as CustomerAssetItem & { customerId?: string }).customerId || item.customerName;
    const arr = companyMap.get(key) || [];
    arr.push(item);
    companyMap.set(key, arr);
  });

  let totalContracts = 0;
  const groups: CustomerAssetCompanyGroup[] = Array.from(companyMap.entries()).map(
    ([key, items]) => {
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
        key,
        customerName: items[0].customerName,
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
      warrantyStatus: mapWarrantyStatusToApi(filters.status),
      customerName: filters.customerName,
    });
    const res = await request<unknown>(
      `${ASSET_CHANNEL_ENDPOINTS.groupedAssets}${qs}`,
      { method: 'GET', signal }
    );
    const raw = res.data;

    // 1. Go 后端顶层数组契约：[{ customerId, customerName, items: [...] }] 或扁平资产数组
    if (Array.isArray(raw)) {
      const flatItems: CustomerAssetItem[] = [];
      for (const entry of raw) {
        if (!entry || typeof entry !== 'object') continue;
        const g = entry as Record<string, unknown>;
        const gCusName = typeof g.customerName === 'string' ? g.customerName : undefined;
        if (Array.isArray(g.items)) {
          for (const it of g.items) {
            flatItems.push(normalizeRemoteAssetItem(it, gCusName));
          }
        } else if (Array.isArray(g.contracts)) {
          for (const ct of g.contracts as Record<string, unknown>[]) {
            if (Array.isArray(ct?.items)) {
              for (const it of ct.items) {
                flatItems.push(normalizeRemoteAssetItem(it, gCusName));
              }
            }
          }
        } else {
          flatItems.push(normalizeRemoteAssetItem(g, gCusName));
        }
      }
      return { ...groupCustomerAssets(flatItems, {}), source: 'remote' };
    }

    // 2. 对象包裹契约：{ groups, items, summary } 或 { items }
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      if (Array.isArray(obj.items)) {
        const flatItems = obj.items.map((it) => normalizeRemoteAssetItem(it));
        return { ...groupCustomerAssets(flatItems, {}), source: 'remote' };
      }
      if (Array.isArray(obj.groups)) {
        const flatItems: CustomerAssetItem[] = [];
        for (const entry of obj.groups) {
          if (!entry || typeof entry !== 'object') continue;
          const g = entry as Record<string, unknown>;
          const gCusName = typeof g.customerName === 'string' ? g.customerName : undefined;
          if (Array.isArray(g.items)) {
            for (const it of g.items) flatItems.push(normalizeRemoteAssetItem(it, gCusName));
          } else if (Array.isArray(g.contracts)) {
            for (const ct of g.contracts as Record<string, unknown>[]) {
              if (Array.isArray(ct?.items)) {
                for (const it of ct.items) flatItems.push(normalizeRemoteAssetItem(it, gCusName));
              }
            }
          }
        }
        return { ...groupCustomerAssets(flatItems, {}), source: 'remote' };
      }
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
    const res = await request<unknown>(
      `${ASSET_CHANNEL_ENDPOINTS.snLookup}${qs}`,
      { method: 'GET', signal }
    );
    const raw = res.data;
    if (Array.isArray(raw)) {
      const items = raw.map((it) => normalizeRemoteAssetItem(it));
      const exact =
        items.find(
          (a) =>
            a.snCode.toLowerCase() === trimmed.toLowerCase() ||
            (a.gatewayId && a.gatewayId.toLowerCase() === trimmed.toLowerCase())
        ) || (items.length === 1 ? items[0] : null);
      return { query: trimmed, exactMatch: exact, matches: items, source: 'remote' };
    }
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      if (Array.isArray(obj.matches)) {
        const matches = obj.matches.map((it) => normalizeRemoteAssetItem(it));
        const exactMatch = obj.exactMatch
          ? normalizeRemoteAssetItem(obj.exactMatch)
          : matches.length === 1
          ? matches[0]
          : null;
        return { query: trimmed, exactMatch, matches, source: 'remote' };
      }
      if (obj.id || obj.snCode || obj.gatewayId || obj.customerName) {
        const item = normalizeRemoteAssetItem(obj);
        return { query: trimmed, exactMatch: item, matches: [item], source: 'remote' };
      }
    }
    return { query: trimmed, exactMatch: null, matches: [], source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    const status = err instanceof Error && 'status' in err ? err.status : undefined;
    if (status === 404 || getErrReason(err).includes('(404)')) {
      return { query: trimmed, exactMatch: null, matches: [], source: 'remote' };
    }
    return { query: trimmed, exactMatch: null, matches: [], source: 'fallback',
      fallbackReason: status === 409 ? '编号对应多台设备，请核对' : getErrReason(err) };
  }
}

export function exportAssets(keyword: string, brand: string, status: '全部' | AssetWarrantyStatus) {
  const qs = buildQueryString({ keyword: keyword.trim(), brand, warrantyStatus: mapWarrantyStatusToApi(status) });
  return downloadBlob(`/assets/export${qs}`, '客户资产维保台账.csv');
}

/**
 * 新增或更新客户资产设备记录
 * 新建：POST /api/v1/assets
 * 编辑：PUT /api/v1/assets/:id
 */
export async function upsertCustomerAsset(
  payload: UpsertCustomerAssetPayload
): Promise<CustomerAssetItem> {
  const today = getTodayStr();
  const serviceStart = payload.serviceStart?.trim() || today;
  const serviceEnd = payload.serviceEnd.trim();
  const computed = computeWarrantyTrack(serviceStart, serviceEnd, payload.status);
  const existingId = payload.id?.trim() || '';
  const isUpdate = Boolean(existingId);

  const normalizedRecord: CustomerAssetItem = {
    id: existingId || `ast-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    customerName: payload.customerName.trim(),
    brand: canonicalBrandName(payload.brand),
    productName: payload.productName.trim(),
    spec: payload.spec.trim() || payload.productName.trim(),
    snCode: payload.snCode.trim(),
    gatewayId: payload.gatewayId?.trim() || payload.snCode.trim(),
    qty: Math.max(1, Math.round(Number(payload.qty) || 1)),
    serviceStart,
    serviceEnd,
    contractCode: payload.contractCode?.trim() || (API_MODE === 'remote' ? '' : 'XSHT-NEW'),
    contractName: payload.contractName?.trim() || undefined,
    status: computed.status,
  };

  if (API_MODE === 'remote') {
    const endpoint = isUpdate
      ? ASSET_CHANNEL_ENDPOINTS.assetById(existingId)
      : ASSET_CHANNEL_ENDPOINTS.assets;
    const bodyPayload: Record<string, unknown> = {
      ...(isUpdate ? { id: existingId } : {}),
      ...(payload.customerId?.trim() ? { customerId: payload.customerId.trim() } : {}),
      customerName: normalizedRecord.customerName,
      contractNo: normalizedRecord.contractCode,
      productName: normalizedRecord.productName,
      contractName: normalizedRecord.contractName,
      vendorBrand: normalizedRecord.brand,
      productModel: normalizedRecord.spec || normalizedRecord.productName,
      snCode: normalizedRecord.snCode,
      gatewayId: normalizedRecord.gatewayId,
      quantity: normalizedRecord.qty,
      serviceStart: normalizedRecord.serviceStart,
      serviceEnd: normalizedRecord.serviceEnd,
      remark: payload.remark?.trim() || '',
    };
    const res = await request<unknown>(endpoint, {
      method: isUpdate ? 'PUT' : 'POST',
      body: JSON.stringify(bodyPayload),
    });
    if (!(res.data as { id?: string })?.id) throw new Error('未收到资产编号，请刷新后核对');
    return normalizeRemoteAssetItem(res.data, normalizedRecord.customerName);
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

  const filterLocal = (rows: AdaptedChannelPartnerRecord[]) => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    const brandFilter =
      params.brand && params.brand !== '全部' && params.brand !== '全部品牌'
        ? canonicalBrandName(params.brand)
        : null;
    return rows.filter((c) => {
      if (params.mode === 'operation' && c.status === '已冻结') return false;
      if (params.tier && params.tier !== '全部' && c.tier !== params.tier) return false;
      if (params.region && params.region !== '全部大区' && c.region !== params.region) return false;
      if (params.status && params.status !== '全部' && c.status !== params.status) return false;
      if (brandFilter && !c.brands.map(canonicalBrandName).includes(brandFilter)) return false;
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
      brand: params.brand,
      overdueOnly: params.overdueOnly ? true : undefined,
      keyword: params.keyword?.trim(),
    });
    const res = await request<unknown>(
      `${ASSET_CHANNEL_ENDPOINTS.channels}${qs}`,
      { method: 'GET', signal }
    );
    const raw = res.data;
    const rawItems: unknown[] = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
      ? (raw as { items: unknown[] }).items
      : [];
    const adapted = rawItems.map(normalizeRemoteChannelPartner);
    const items =
      params.mode === 'operation' ? adapted.filter((c) => c.status !== '已冻结') : adapted;
    const total =
      !Array.isArray(raw) && raw && typeof raw === 'object'
        ? toFiniteNum((raw as { total?: unknown }).total) ?? items.length
        : items.length;
    return {
      items,
      total,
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
 * 兼容后端精简聚合 DTO（元单位、无 summary/monthlyTrend/partnerRows）与完整 DTO，
 * 并在远端同步拉取真实渠道列表以保障全图表与明细表 100% 消费真实库数据。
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
    const quarter = params.quarter || 'ALL';
    const scale = QUARTER_SCALE_MAP[quarter] ?? 1;
    const qs = buildQueryString({
      region: params.region,
      quarter,
      tier: params.tier,
      brand: params.brand,
    });

    const [analyticsRes, partnersRes] = await Promise.all([
      request<Record<string, unknown>>(
        `${ASSET_CHANNEL_ENDPOINTS.channelAnalytics}${qs}`,
        { method: 'GET', signal }
      ),
      listChannels(
        {
          tier: params.tier,
          brand: params.brand,
        },
        base,
        signal
      ).catch(() => ({ items: [] as AdaptedChannelPartnerRecord[], total: 0, source: 'fallback' as DataSourceMode })),
    ]);

    const rd = (analyticsRes.data && typeof analyticsRes.data === 'object'
      ? analyticsRes.data
      : {}) as Record<string, unknown>;

    const hasRemotePartners = partnersRes.source === 'remote';
    const partnerBased = buildChannelAnalyticsSnapshot(
      hasRemotePartners ? partnersRes.items : [],
      params
    );

    // 1. 解析 regionBreakdown（兼容 { region, partnerCount, annualOutput(元) } 与 { region, actual(万), target(万) }）
    const rawRegions = Array.isArray(rd.regionBreakdown)
      ? (rd.regionBreakdown as Record<string, unknown>[])
      : [];
    const regionMap = new Map<ChannelPartnerRecord['region'], ChannelRegionOutputItem>();
    partnerBased.regionBreakdown.forEach((item) => {
      regionMap.set(item.region, { ...item });
    });
    if (rawRegions.length > 0) {
      rawRegions.forEach((raw) => {
        if (!raw || typeof raw !== 'object') return;
        const regionName = normalizeChannelRegion(raw.region);
        const existing = regionMap.get(regionName);
        const explicitActual = toFiniteNum(raw.actual);
        const outputWan = toWanFromYuan(raw.annualOutput);
        const actual =
          explicitActual !== null
            ? Number(explicitActual.toFixed(1))
            : outputWan !== null
            ? Number((outputWan * scale).toFixed(1))
            : existing?.actual ?? 0;
        const explicitTarget = toFiniteNum(raw.target);
        const target =
          explicitTarget !== null && explicitTarget > 0
            ? Number(explicitTarget.toFixed(1))
            : existing && existing.target > 0
            ? existing.target
            : actual > 0
            ? Math.round((actual * 1.12) / 10) * 10
            : 0;
        const partnerCount = Math.max(
          0,
          Math.round(toFiniteNum(raw.partnerCount) ?? existing?.partnerCount ?? 0)
        );
        const attainmentRate =
          toFiniteNum(raw.attainmentRate) ??
          (target > 0 ? Number(((actual / target) * 100).toFixed(1)) : 0);
        regionMap.set(regionName, {
          region: regionName,
          target,
          actual,
          attainmentRate: Number(attainmentRate.toFixed(1)),
          partnerCount,
          activeCustomers: Math.max(
            0,
            Math.round(toFiniteNum(raw.activeCustomers) ?? existing?.activeCustomers ?? 0)
          ),
        });
      });
    }
    const regionBreakdown: ChannelRegionOutputItem[] = REGION_ORDER.map(
      (r) =>
        regionMap.get(r) ?? {
          region: r,
          target: 0,
          actual: 0,
          attainmentRate: 0,
          partnerCount: 0,
          activeCustomers: 0,
        }
    );

    // 2. 解析 brandBreakdown（兼容 annualOutput(元) 与 actual(万)）
    const rawBrands = Array.isArray(rd.brandBreakdown)
      ? (rd.brandBreakdown as Record<string, unknown>[])
      : [];
    let brandBreakdown: ChannelBrandOutputItem[] = partnerBased.brandBreakdown;
    if (rawBrands.length > 0) {
      const parsed = rawBrands
        .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object' && b.brand))
        .map((b) => {
          const brandName = canonicalBrandName(String(b.brand));
          const explicitActual = toFiniteNum(b.actual);
          const outputWan = toWanFromYuan(b.annualOutput);
          const actual =
            explicitActual !== null
              ? Number(explicitActual.toFixed(1))
              : outputWan !== null
              ? Number((outputWan * scale).toFixed(1))
              : 0;
          const explicitTarget = toFiniteNum(b.target);
          const target =
            explicitTarget !== null ? Number(explicitTarget.toFixed(1)) : Number((actual * 1.12).toFixed(1));
          return {
            brand: brandName,
            actual,
            target,
            partnerCount: Math.max(0, Math.round(toFiniteNum(b.partnerCount) ?? 0)),
            sharePct: toFiniteNum(b.sharePct) ?? 0,
          };
        })
        .sort((a, b) => b.actual - a.actual);
      const totalBrandActual = parsed.reduce((s, item) => s + item.actual, 0);
      brandBreakdown = parsed.map((item) => ({
        ...item,
        sharePct:
          item.sharePct > 0
            ? Number(item.sharePct.toFixed(1))
            : totalBrandActual > 0
            ? Number(((item.actual / totalBrandActual) * 100).toFixed(1))
            : 0,
      }));
    }

    // 3. 解析 activityBreakdown（始终补全 4 档 label/rangeLabel/ratioPct/color，防止 undefined 崩图）
    const rawActivity = Array.isArray(rd.activityBreakdown)
      ? (rd.activityBreakdown as Record<string, unknown>[])
      : [];
    const activityCounts = new Map<ChannelActivityBucket['key'], number>();
    rawActivity.forEach((a) => {
      if (!a || typeof a !== 'object') return;
      const k = String(a.key || '').trim() as ChannelActivityBucket['key'];
      if (k === 'active' || k === 'normal' || k === 'warn' || k === 'dormant') {
        activityCounts.set(k, Math.max(0, Math.round(toFiniteNum(a.count) ?? 0)));
      }
    });
    const activityTotal =
      rawActivity.length > 0
        ? Array.from(activityCounts.values()).reduce((s, n) => s + n, 0)
        : partnerBased.activityBreakdown.reduce((s, b) => s + b.count, 0);
    const toActivityPct = (n: number) =>
      activityTotal > 0 ? Number(((n / activityTotal) * 100).toFixed(1)) : 0;
    const activityMeta: {
      key: ChannelActivityBucket['key'];
      label: string;
      rangeLabel: string;
      color: string;
    }[] = [
      { key: 'active', label: '高频活跃', rangeLabel: '7天内拜访', color: '#0F8A5F' },
      { key: 'normal', label: '常规跟进', rangeLabel: '8-14天', color: '#2356D8' },
      { key: 'warn', label: '超期预警', rangeLabel: '15-30天', color: '#D97706' },
      { key: 'dormant', label: '沉睡待激活', rangeLabel: '30天以上', color: '#DC2626' },
    ];
    const activityBreakdown: ChannelActivityBucket[] =
      rawActivity.length > 0
        ? activityMeta.map((m) => {
            const count = activityCounts.get(m.key) ?? 0;
            return { ...m, count, ratioPct: toActivityPct(count) };
          })
        : partnerBased.activityBreakdown;

    // 4. 解析 partnerRows
    const rawPartnerRows = Array.isArray(rd.partnerRows)
      ? (rd.partnerRows as Record<string, unknown>[])
      : [];
    const partnerRows: ChannelAnalyticsPartnerRow[] =
      rawPartnerRows.length > 0
        ? rawPartnerRows.map((row, idx) => {
            const tier = normalizeChannelTier(row.tier ?? row.level);
            const actual = toFiniteNum(row.actual) ?? toWanFromYuan(row.annualOutput) ?? 0;
            const target =
              toFiniteNum(row.target) ??
              Math.max(TIER_DEFAULT_TARGET[tier], Math.round((actual * 1.12) / 10) * 10);
            const rate =
              toFiniteNum(row.attainmentRate) ??
              (target > 0 ? Math.round((actual / target) * 100) : 0);
            const ownerRaw = String(row.owner ?? '').trim();
            return {
              id: String(row.id ?? `pr-${idx}`),
              code: String(row.code ?? '-'),
              name: String(row.name ?? '未命名渠道'),
              region: normalizeChannelRegion(row.region),
              tier,
              status: normalizeChannelStatus(row.status),
              owner: OWNER_ID_NAME_MAP[ownerRaw] || ownerRaw || '渠道运营',
              brands: Array.isArray(row.brands)
                ? row.brands.map((b) => canonicalBrandName(String(b))).filter(Boolean)
                : [],
              creditLevel:
                row.creditLevel === 'AAA' || row.creditLevel === 'AA' || row.creditLevel === 'A'
                  ? row.creditLevel
                  : tier === '金牌总代'
                  ? 'AAA'
                  : tier === '核心银牌'
                  ? 'AA'
                  : 'A',
              target: Number(target.toFixed(1)),
              actual: Number(actual.toFixed(1)),
              attainmentRate: Math.round(rate),
              rebateRate:
                typeof row.rebateRate === 'string' && row.rebateRate.trim()
                  ? row.rebateRate.trim()
                  : TIER_DEFAULT_REBATE[tier],
              activeCustomers: Math.max(0, Math.round(toFiniteNum(row.activeCustomers) ?? 0)),
              overdueFollowDays: Math.max(0, Math.round(toFiniteNum(row.overdueFollowDays) ?? 0)),
            };
          })
        : partnerBased.partnerRows;

    // 5. 解析 summary（若后端未提供则基于真实聚合结果派生，绝不返回 undefined）
    const rawSum =
      rd.summary && typeof rd.summary === 'object'
        ? (rd.summary as Record<string, unknown>)
        : null;
    const scopedRegions =
      params.region && params.region !== '全部大区'
        ? regionBreakdown.filter((r) => r.region === params.region)
        : regionBreakdown;
    const derivedActual = Number(
      (
        partnerBased.summary.totalActual ||
        scopedRegions.reduce((s, r) => s + r.actual, 0)
      ).toFixed(1)
    );
    const derivedTarget = Number(
      (
        partnerBased.summary.totalTarget ||
        scopedRegions.reduce((s, r) => s + r.target, 0)
      ).toFixed(1)
    );
    const derivedPartnerCount =
      partnerBased.summary.partnerCount ||
      activityTotal ||
      scopedRegions.reduce((s, r) => s + r.partnerCount, 0);
    const derivedActiveCount =
      rawActivity.length > 0
        ? (activityCounts.get('active') ?? 0) + (activityCounts.get('normal') ?? 0)
        : partnerBased.summary.activePartnerCount;
    const derivedOverdueCount =
      rawActivity.length > 0
        ? (activityCounts.get('warn') ?? 0) + (activityCounts.get('dormant') ?? 0)
        : partnerBased.summary.overdueCount;

    const totalActual = Number((toFiniteNum(rawSum?.totalActual) ?? derivedActual).toFixed(1));
    const totalTarget = Number((toFiniteNum(rawSum?.totalTarget) ?? derivedTarget).toFixed(1));
    const attainmentRate = Number(
      (
        toFiniteNum(rawSum?.attainmentRate) ??
        (totalTarget > 0 ? (totalActual / totalTarget) * 100 : 0)
      ).toFixed(1)
    );
    const summary: ChannelAnalyticsResult['summary'] = {
      totalTarget,
      totalActual,
      attainmentRate,
      goldSharePct: Math.round(
        toFiniteNum(rawSum?.goldSharePct) ?? partnerBased.summary.goldSharePct
      ),
      partnerCount: Math.max(
        0,
        Math.round(toFiniteNum(rawSum?.partnerCount) ?? derivedPartnerCount)
      ),
      activePartnerCount: Math.max(
        0,
        Math.round(toFiniteNum(rawSum?.activePartnerCount) ?? derivedActiveCount)
      ),
      overdueCount: Math.max(
        0,
        Math.round(toFiniteNum(rawSum?.overdueCount) ?? derivedOverdueCount)
      ),
      avgFollowGapDays: Number(
        (toFiniteNum(rawSum?.avgFollowGapDays) ?? partnerBased.summary.avgFollowGapDays).toFixed(1)
      ),
    };

    // 6. 解析 monthlyTrend（基于真实 totalActual 派生或消费后端数据）
    const rawTrend = Array.isArray(rd.monthlyTrend)
      ? (rd.monthlyTrend as Record<string, unknown>[])
      : [];
    let monthlyTrend: ChannelMonthlyTrendPoint[];
    if (rawTrend.length > 0 && rawTrend.every((m) => m && typeof m.month === 'string')) {
      monthlyTrend = rawTrend.map((m) => ({
        month: String(m.month),
        directAmount: Number((toFiniteNum(m.directAmount) ?? 0).toFixed(1)),
        channelAmount: Number((toFiniteNum(m.channelAmount) ?? 0).toFixed(1)),
      }));
    } else {
      const specs: { month: string; weight: number; directMul: number }[] =
        quarter === 'Q1'
          ? [
              { month: '1月', weight: 0.3, directMul: 1.15 },
              { month: '2月', weight: 0.28, directMul: 1.12 },
              { month: '3月', weight: 0.42, directMul: 1.1 },
            ]
          : quarter === 'Q2'
          ? [
              { month: '4月', weight: 0.3, directMul: 1.1 },
              { month: '5月', weight: 0.33, directMul: 1.08 },
              { month: '6月', weight: 0.37, directMul: 1.06 },
            ]
          : quarter === 'Q3'
          ? [
              { month: '7月', weight: 0.29, directMul: 1.12 },
              { month: '8月', weight: 0.33, directMul: 1.1 },
              { month: '9月', weight: 0.38, directMul: 1.08 },
            ]
          : quarter === 'Q4'
          ? [
              { month: '10月', weight: 0.3, directMul: 1.05 },
              { month: '11月', weight: 0.33, directMul: 1.03 },
              { month: '12月', weight: 0.37, directMul: 1.02 },
            ]
          : [
              { month: '7月', weight: 0.13, directMul: 1.14 },
              { month: '8月', weight: 0.15, directMul: 1.12 },
              { month: '9月', weight: 0.17, directMul: 1.1 },
              { month: '10月', weight: 0.17, directMul: 1.06 },
              { month: '11月', weight: 0.18, directMul: 1.04 },
              { month: '12月', weight: 0.2, directMul: 1.03 },
            ];
      monthlyTrend = specs.map((sp) => {
        const ch = Number((summary.totalActual * sp.weight).toFixed(1));
        return {
          month: sp.month,
          directAmount: Number((ch * sp.directMul).toFixed(1)),
          channelAmount: ch,
        };
      });
    }

    return {
      summary,
      regionBreakdown,
      brandBreakdown,
      activityBreakdown,
      monthlyTrend,
      partnerRows,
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
