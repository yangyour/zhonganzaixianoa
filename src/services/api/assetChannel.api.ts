import { normalizeVendorName } from '@/components/common/VendorLogo';
import {
  AVAILABLE_CUSTOMERS_POOL,
  DEFAULT_LIFECYCLE_MATRIX_RULES,
  buildDefaultContractsForPartner,
  computeAiLifecycleReport,
  CUSTOMER_INDUSTRY_MAP,
  loadChannelWorkspaceState,
  saveChannelWorkspaceState,
  type ChannelAiLifecycleReport,
  type ChannelBriefingRecord,
  type ChannelContactRecord,
  type ChannelContractLineItem,
  type ChannelCustomDictBundle,
  type ChannelCustomDictItem,
  type ChannelCustomerContractRecord,
  type ChannelPartnerExtRecord,
  type ChannelRelatedCustomerRecord,
  type ChannelTabItemRecord,
  type LifecycleDimensionScore,
  type LifecycleMatrixRule,
} from '@/components/channel/channelMockData';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { INITIAL_CUSTOMER_ASSETS } from '@/mock/enhancedSeedData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import { API_MODE, downloadBlob, request } from '@/services/http';
import type { ChannelPartnerRecord, CustomerAssetItem } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

export type {
  ChannelAiLifecycleReport,
  ChannelBriefingRecord,
  ChannelContactRecord,
  ChannelContractLineItem,
  ChannelCustomDictBundle,
  ChannelCustomDictItem,
  ChannelCustomerContractRecord,
  ChannelPartnerExtRecord,
  ChannelRelatedCustomerRecord,
  ChannelTabItemRecord,
  LifecycleDimensionScore,
  LifecycleMatrixRule,
};
export { AVAILABLE_CUSTOMERS_POOL };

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
  channelById: (id: string) => `/channels/${encodeURIComponent(id)}`,
  channelFollowUps: (id: string) => `/channels/${encodeURIComponent(id)}/follow-ups`,
  channelHandover: '/channels/handover',
  channelAnalytics: '/channels/analytics',
  channelTreeFacets: '/channels/tree-facets',
  channelOperationsBoard: '/channels/operations-board',
  channelTargets: (id: string) => `/channels/${encodeURIComponent(id)}/targets`,
  channelBatchAction: '/channels/batch-action',
  channelCustomDicts: '/channels/custom-dicts',
  channelCustomDictById: (id: string) => `/channels/custom-dicts/${encodeURIComponent(id)}`,
  channel360: (id: string) => `/channels/${encodeURIComponent(id)}/360`,
  channelRelatedCustomers: (id: string) => `/channels/${encodeURIComponent(id)}/related-customers`,
  channelCustomerContracts: (id: string, cid: string) =>
    `/channels/${encodeURIComponent(id)}/related-customers/${encodeURIComponent(cid)}/contracts`,
  channelTabRecords: (id: string) => `/channels/${encodeURIComponent(id)}/tab-records`,
  channelBriefings: (id: string) => `/channels/${encodeURIComponent(id)}/briefings`,
  channelCustomerRelation: (id: string) => `/channels/${encodeURIComponent(id)}/customer-relation`,
  channelAiLifecycle: (id: string) => `/channels/${encodeURIComponent(id)}/ai-lifecycle-evaluate`,
  channelLifecycleRules: '/channels/lifecycle-matrix-rules',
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
  tier?: '全部' | string;
  level?: string;
  coopStage?: string;
  tierGroup?: string;
  region?: string;
  status?: string;
  brand?: string;
  ownerId?: string;
  ownerName?: string;
  specialistName?: string;
  viewScope?: 'all' | 'mine' | 'assigned_by_me' | 'undertaken' | 'public_sea' | 'recent_90d' | 'inactive';
  opsPool?: '基本盘' | '高价值';
  currentUserName?: string;
  overdueOnly?: boolean;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export type AdaptedChannelPartnerRecord = ChannelPartnerRecord & {
  creditLimit?: number;
  creditLimitWan?: number;
  ownerId?: string;
  level?: string;
  coopStage?: string;
  tierGroup?: string;
  vendorLiaison?: string;
  opsOwnerName?: string;
  serviceSpecialistId?: string;
  serviceSpecialistName?: string;
  presalesOwnerName?: string;
  upstreamChannel?: string;
  employeeScale?: string;
  industry?: string;
  mainBusiness?: string;
  regAddress?: string;
  officeAddress?: string;
  isPublicSea?: boolean;
  seaEnteredAt?: string;
  seaReason?: string;
  assignedBy?: string;
  assignedAt?: string;
  signStatus?: string;
  erpCode?: string;
  customerCount?: number;
  oppCount?: number;
  renewalOppCount?: number;
  oppTarget?: number;
  oppActual?: number;
  newSignTarget?: number;
  devGoalNote?: string;
  workPlanNote?: string;
  yoyGrowthPct?: number;
  lastYearActual?: number;
  coopYears?: number;
  qTargets?: { Q1: number; Q2: number; Q3: number; Q4: number };
  qActuals?: { Q1: number; Q2: number; Q3: number; Q4: number };
  monthlyActuals?: number[];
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
  tier?: ChannelPartnerRecord['tier'];
  level?: string;
  coopStage?: string;
  tierGroup?: string;
  region: ChannelPartnerRecord['region'];
  status?: ChannelPartnerRecord['status'];
  owner: string;
  serviceSpecialistName?: string;
  vendorLiaison?: string;
  employeeScale?: string;
  industry?: string;
  regAddress?: string;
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

export function normalizeCustomChannelLevel(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val) return '认证伙伴';
  const lower = val.toLowerCase();
  if (lower === 'gold' || lower === 'gold_partner' || val === '金牌') return '金牌总代';
  if (lower === 'silver' || lower === 'silver_partner' || val === '银牌') return '核心银牌';
  if (lower === 'certified' || lower === 'partner') return '认证伙伴';
  return val;
}

function normalizeChannelTier(raw: unknown): ChannelPartnerRecord['tier'] {
  const val = normalizeCustomChannelLevel(raw);
  if (
    val === '金牌总代' ||
    val.includes('钻石') ||
    val.includes('铂金') ||
    val.includes('金牌')
  ) {
    return '金牌总代';
  }
  if (val === '核心银牌' || val.includes('银牌')) {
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
  const level = normalizeCustomChannelLevel(r.level ?? r.tier);
  const tier = normalizeChannelTier(level);
  const region = normalizeChannelRegion(r.region);
  const status = normalizeChannelStatus(r.status);
  const isPublicSea = Boolean(r.isPublicSea ?? r.is_public_sea ?? (String(r.coopStage ?? '') === '公海渠道'));
  const coopStage =
    (typeof r.coopStage === 'string' && r.coopStage.trim()) ||
    (typeof r.coop_stage === 'string' && r.coop_stage.trim()) ||
    (isPublicSea ? '公海渠道' : '合作运营');
  const tierGroup =
    (typeof r.tierGroup === 'string' && r.tierGroup.trim()) ||
    (typeof r.tier_group === 'string' && r.tier_group.trim()) ||
    (isPublicSea ? '公海渠道' : tier === '金牌总代' ? '基本盘渠道' : '普通渠道');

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
  const annualTarget = explicitTarget !== null && explicitTarget >= 0 ? explicitTarget : derivedTarget;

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
    level,
    coopStage,
    tierGroup,
    region,
    status,
    owner,
    ownerId: ownerIdRaw || undefined,
    vendorLiaison: typeof r.vendorLiaison === 'string' ? r.vendorLiaison : undefined,
    opsOwnerName: typeof r.opsOwnerName === 'string' ? r.opsOwnerName : owner,
    serviceSpecialistId: typeof r.serviceSpecialistId === 'string' ? r.serviceSpecialistId : undefined,
    serviceSpecialistName: typeof r.serviceSpecialistName === 'string' ? r.serviceSpecialistName : '吴思琪',
    presalesOwnerName: typeof r.presalesOwnerName === 'string' ? r.presalesOwnerName : '方明',
    upstreamChannel: typeof r.upstreamChannel === 'string' ? r.upstreamChannel : '华南直供中心',
    employeeScale: typeof r.employeeScale === 'string' ? r.employeeScale : '100-299人',
    industry: typeof r.industry === 'string' ? r.industry : '政企与行业集成',
    mainBusiness: typeof r.mainBusiness === 'string' ? r.mainBusiness : '网络安全集成与运维服务',
    regAddress: typeof r.regAddress === 'string' ? r.regAddress : '',
    officeAddress: typeof r.officeAddress === 'string' ? r.officeAddress : '',
    isPublicSea,
    seaEnteredAt: toDateOnly(r.seaEnteredAt) || undefined,
    seaReason: typeof r.seaReason === 'string' ? r.seaReason : undefined,
    assignedBy: typeof r.assignedBy === 'string' ? r.assignedBy : undefined,
    assignedAt: toDateOnly(r.assignedAt) || undefined,
    signStatus: typeof r.signStatus === 'string' ? r.signStatus : '已签约',
    erpCode: typeof r.erpCode === 'string' ? r.erpCode : undefined,
    annualTarget,
    actualAmount,
    rebateRate,
    activeCustomers: Math.max(0, Math.round(toFiniteNum(r.activeCustomers ?? r.customerCount) ?? 0)),
    customerCount: Math.max(0, Math.round(toFiniteNum(r.customerCount ?? r.activeCustomers) ?? 0)),
    contractCount: Math.max(0, Math.round(toFiniteNum(r.contractCount) ?? 0)),
    oppCount: Math.max(0, Math.round(toFiniteNum(r.oppCount) ?? 0)),
    renewalOppCount: Math.max(0, Math.round(toFiniteNum(r.renewalOppCount) ?? 0)),
    oppTarget: toFiniteNum(r.oppTarget) ?? Math.round(annualTarget * 1.3),
    oppActual: toFiniteNum(r.oppActual) ?? 0,
    qTargets: r.qTargets as AdaptedChannelPartnerRecord['qTargets'],
    qActuals: (r.qActuals as AdaptedChannelPartnerRecord['qActuals']) ?? { Q1: 0, Q2: 0, Q3: 0, Q4: 0 },
    monthlyActuals: r.monthlyActuals as number[] | undefined,
    newSignTarget: toFiniteNum(r.newSignTarget) ?? Math.round(annualTarget * 0.3),
    devGoalNote: typeof r.devGoalNote === 'string' ? r.devGoalNote : undefined,
    workPlanNote: typeof r.workPlanNote === 'string' ? r.workPlanNote : undefined,
    yoyGrowthPct: toFiniteNum(r.yoyGrowthPct) ?? undefined,
    lastYearActual: toFiniteNum(r.lastYearActual) ?? undefined,
    coopYears: toFiniteNum(r.coopYears) ?? undefined,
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
function getMockChannelPartners(): ChannelPartnerExtRecord[] {
  return loadChannelWorkspaceState().partners;
}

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
 * 查询渠道伙伴列表（支持 archive 档案视图、左侧多维树筛选与 operation 经营视图筛选）
 * GET /api/v1/channels
 */
export async function listChannels(
  params: ListChannelsParams = {},
  fallbackChannels?: ChannelPartnerRecord[],
  signal?: AbortSignal
): Promise<ChannelListResult> {
  const wsPartners = getMockChannelPartners();
  const base: AdaptedChannelPartnerRecord[] =
    API_MODE !== 'remote'
      ? wsPartners
      : fallbackChannels && fallbackChannels.length > 0
      ? fallbackChannels.map((c) => normalizeRemoteChannelPartner(c))
      : wsPartners;

  const filterLocal = (rows: AdaptedChannelPartnerRecord[]) => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    const brandFilter =
      params.brand && params.brand !== '全部' && params.brand !== '全部品牌'
        ? canonicalBrandName(params.brand)
        : null;
    return rows.filter((c) => {
      if (params.viewScope === 'public_sea' && !c.isPublicSea) return false;
      if (params.viewScope === 'mine' && params.currentUserName && (c.isPublicSea || c.owner !== params.currentUserName)) return false;
      if (params.viewScope === 'assigned_by_me' && params.currentUserName && c.assignedBy !== params.currentUserName) return false;
      if (params.viewScope === 'undertaken' && params.currentUserName && (c.isPublicSea || !c.assignedBy || c.owner !== params.currentUserName)) return false;
      if (params.viewScope === 'recent_90d' && c.overdueFollowDays > 90) return false;
      if (params.viewScope === 'inactive' && (c.isPublicSea || c.overdueFollowDays <= 30)) return false;
      if (params.mode === 'operation' && !params.tierGroup && c.status === '已冻结' && !c.isPublicSea) return false;
      if (params.mode === 'operation' && params.opsPool && (!params.tierGroup || params.tierGroup === '全部')) {
        if (params.opsPool === '高价值' && c.tierGroup !== '高价值渠道') return false;
        if (params.opsPool === '基本盘' && c.tierGroup !== '基本盘渠道' && c.tierGroup !== '高价值渠道') return false;
      }
      if (params.coopStage && params.coopStage !== '全部' && c.coopStage !== params.coopStage) return false;
      if (params.level && params.level !== '全部' && (c.level || c.tier) !== params.level) return false;
      if (params.tier && params.tier !== '全部' && c.tier !== params.tier && c.level !== params.tier) return false;
      if (params.tierGroup && params.tierGroup !== '全部' && c.tierGroup !== params.tierGroup) return false;
      if (params.region && params.region !== '全部大区' && params.region !== '全部' && c.region !== params.region) return false;
      if (params.status && params.status !== '全部' && c.status !== params.status) return false;
      if (params.ownerName && params.ownerName !== '全部' && c.owner !== params.ownerName) return false;
      if (params.specialistName && params.specialistName !== '全部' && c.serviceSpecialistName !== params.specialistName) return false;
      if (brandFilter && !c.brands.map(canonicalBrandName).includes(brandFilter)) return false;
      if (params.overdueOnly && (c.isPublicSea || c.overdueFollowDays <= 14)) return false;
      if (kw) {
        const hay = [
          c.name,
          c.code,
          c.owner,
          c.contactName,
          c.region,
          c.coopStage || '',
          c.level || '',
          c.tierGroup || '',
          c.serviceSpecialistName || '',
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
      opsPool: params.opsPool,
      tier: params.tier,
      level: params.level,
      coopStage: params.coopStage,
      tierGroup: params.tierGroup,
      region: params.region,
      status: params.status,
      brand: params.brand,
      ownerId: params.ownerId,
      ownerName: params.ownerName,
      specialistName: params.specialistName,
      viewScope: params.viewScope,
      overdueOnly: params.overdueOnly ? true : undefined,
      keyword: params.keyword?.trim(),
      page: params.page,
      pageSize: params.pageSize,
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
      params.mode === 'operation' && !params.tierGroup
        ? adapted.filter((c) => c.status !== '已冻结' || c.isPublicSea)
        : adapted;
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
    return { items: [], total: 0, source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/**
 * 新建渠道伙伴档案（支持自定义合作阶段、自定义合作等级与运营分层）
 * POST /api/v1/channels
 */
export async function createChannel(payload: CreateChannelPayload): Promise<AdaptedChannelPartnerRecord> {
  const today = getTodayStr();
  const resolvedLevel = normalizeCustomChannelLevel(payload.level ?? payload.tier ?? '核心银牌');
  const resolvedTier = payload.tier ?? normalizeChannelTier(resolvedLevel);
  const resolvedStage = payload.coopStage?.trim() || '合作孵化';
  const isPublicSea = resolvedStage === '公海渠道' || payload.tierGroup === '公海渠道';
  const resolvedTierGroup = payload.tierGroup?.trim() || (isPublicSea ? '公海渠道' : '待转化渠道');
  const defaultRebate =
    resolvedTier === '金牌总代' ? '6.0%' : resolvedTier === '核心银牌' ? '5.0%' : '4.0%';
  const parsedTarget = Number(payload.annualTarget);
  const annualTarget =
    payload.annualTarget !== undefined && Number.isFinite(parsedTarget)
      ? Math.max(0, parsedTarget)
      : 600;
  const actualAmount = Math.max(0, Number(payload.actualAmount) || 0);

  if (API_MODE === 'remote') {
    const res = await request<unknown>(ASSET_CHANNEL_ENDPOINTS.channels, {
      method: 'POST',
      body: JSON.stringify({ ...payload, level: resolvedLevel, coopStage: resolvedStage, tierGroup: resolvedTierGroup }),
    });
    return normalizeRemoteChannelPartner(res.data);
  }
  const state = loadChannelWorkspaceState();
  const seq = String(state.partners.length + 1).padStart(3, '0');
  const created: ChannelPartnerExtRecord = {
    id: `ch-${Date.now()}`,
    code: `QD-${today.slice(0, 4)}-${seq}`,
    name: payload.name.trim(),
    tier: resolvedTier,
    level: resolvedLevel,
    coopStage: resolvedStage,
    tierGroup: resolvedTierGroup,
    region: payload.region,
    status: isPublicSea ? '已冻结' : payload.status || '合作中',
    owner: isPublicSea ? '公海待认领' : payload.owner.trim() || '陈志远',
    annualTarget,
    actualAmount,
    rebateRate: payload.rebateRate || defaultRebate,
    activeCustomers: payload.activeCustomers ?? 0,
    customerCount: payload.activeCustomers ?? 0,
    contractCount: payload.contractCount ?? 0,
    oppCount: 1,
    renewalOppCount: 0,
    overdueFollowDays: 0,
    lastFollowAt: today,
    brands: (payload.brands.length ? payload.brands : ['华为', '深信服']).map(canonicalBrandName),
    contactName: payload.contactName.trim() || '待补充',
    contactPhone: payload.contactPhone.trim() || '13800000000',
    creditLevel: payload.creditLevel || 'AA',
    creditLimitWan: payload.creditLimitWan || (resolvedTier === '金牌总代' ? 500 : 200),
    vendorLiaison: payload.vendorLiaison?.trim() || '原厂区域经理',
    opsOwnerName: payload.owner.trim() || '陈志远',
    serviceSpecialistId: 'emp-s1',
    serviceSpecialistName: payload.serviceSpecialistName?.trim() || '吴思琪',
    presalesOwnerName: '方明',
    upstreamChannel: '总部直供中心',
    employeeScale: payload.employeeScale?.trim() || '50-99人',
    industry: payload.industry?.trim() || '政企行业集成',
    mainBusiness: '网络安全集成与技术服务',
    regAddress: payload.regAddress?.trim() || '',
    officeAddress: payload.regAddress?.trim() || '',
    isPublicSea,
    seaEnteredAt: isPublicSea ? today : '',
    seaReason: isPublicSea ? '建档直接进入公海池' : '',
    assignedBy: '向望俊',
    assignedAt: today,
    signStatus: '已签约',
    erpCode: `ERP-QD-${seq}`,
    oppTarget: Math.round(annualTarget * 1.3),
    oppActual: 0,
    newSignTarget: Math.round(annualTarget * 0.35),
    devGoalNote: '完成首季项目破冰，建立常规拜访节奏。',
    workPlanNote: '两周内安排联合售前赋能并对接 2 家意向客户。',
    yoyGrowthPct: 0,
    lastYearActual: 0,
    coopYears: 1,
    qTargets: {
      Q1: Math.round(annualTarget * 0.2),
      Q2: Math.round(annualTarget * 0.25),
      Q3: Math.round(annualTarget * 0.25),
      Q4: Math.max(0, annualTarget - Math.round(annualTarget * 0.7)),
    },
    qActuals: { Q1: 0, Q2: 0, Q3: 0, Q4: actualAmount },
    monthlyActuals: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, actualAmount],
    followLogs: [
      {
        id: `fl-${Date.now()}`,
        date: today,
        operator: payload.owner.trim() || '陈志远',
        content: `完成渠道伙伴「${payload.name.trim()}」建档，阶段：${resolvedStage}，等级：${resolvedLevel}。`,
      },
    ],
  };

  saveChannelWorkspaceState({
    ...state,
    partners: [created, ...state.partners],
  });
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
    const state = loadChannelWorkspaceState();
    let nextStatus: ChannelPartnerRecord['status'] = '合作中';
    const nextPartners = state.partners.map((c) => {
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
    saveChannelWorkspaceState({ ...state, partners: nextPartners });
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
    const state = loadChannelWorkspaceState();
    const nextPartners = state.partners.map((c) => {
      if (!ids.includes(c.id)) return c;
      const reasonSuffix = payload.reason?.trim() ? `（原因：${payload.reason.trim()}）` : '';
      return {
        ...c,
        owner: targetOwner,
        opsOwnerName: targetOwner,
        isPublicSea: false,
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
    saveChannelWorkspaceState({ ...state, partners: nextPartners });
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
  const base = fallbackChannels ?? getMockChannelPartners();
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

/* ============================================================================
 * 4. D03 渠道多维计数树 · 自定义分层字典 · 批量治理/公海 · 渠道运营 5 联看板 API
 * ========================================================================== */

export interface ChannelTreeFacetItem {
  label: string;
  id?: string;
  count: number;
}

export interface ChannelTreeFacetsResult {
  total: number;
  myChannels: number;
  assignedByMe: number;
  undertaken: number;
  inactive: number;
  recentThreeMonths: number;
  publicSea: number;
  byCoopStage: ChannelTreeFacetItem[];
  byLevel: ChannelTreeFacetItem[];
  byRegion: ChannelTreeFacetItem[];
  byOwner: ChannelTreeFacetItem[];
  bySpecialist: ChannelTreeFacetItem[];
  source: DataSourceMode;
}

export async function getChannelTreeFacets(
  currentUserName?: string,
  signal?: AbortSignal
): Promise<ChannelTreeFacetsResult> {
  const computeLocal = (): ChannelTreeFacetsResult => {
    const state = loadChannelWorkspaceState();
    const list = state.partners;
    const countMap = (fn: (p: ChannelPartnerExtRecord) => string) => {
      const m = new Map<string, number>();
      list.forEach((p) => {
        const k = fn(p) || '未分类';
        m.set(k, (m.get(k) || 0) + 1);
      });
      return m;
    };
    const stageMap = countMap((p) => p.coopStage);
    const levelMap = countMap((p) => p.level || p.tier);
    const regionMap = countMap((p) => p.region);
    const ownerMap = new Map<string, number>();
    const specMap = new Map<string, number>();
    list.forEach((p) => {
      if (!p.isPublicSea && p.owner && p.owner !== '公海待认领') {
        ownerMap.set(p.owner, (ownerMap.get(p.owner) || 0) + 1);
      }
      if (!p.isPublicSea && p.serviceSpecialistName && p.serviceSpecialistName !== '未分配') {
        specMap.set(p.serviceSpecialistName, (specMap.get(p.serviceSpecialistName) || 0) + 1);
      }
    });

    const stageOrdered = state.dicts.coopStages
      .filter((d) => d.status === '有效')
      .map((d) => ({ label: d.name, count: stageMap.get(d.name) || 0 }));
    stageMap.forEach((cnt, key) => {
      if (!stageOrdered.some((x) => x.label === key)) stageOrdered.push({ label: key, count: cnt });
    });

    const levelOrdered = state.dicts.coopLevels
      .filter((d) => d.status === '有效')
      .map((d) => ({ label: d.name, count: levelMap.get(d.name) || 0 }));
    levelMap.forEach((cnt, key) => {
      if (!levelOrdered.some((x) => x.label === key)) levelOrdered.push({ label: key, count: cnt });
    });

    const byRegion = REGION_ORDER.map((r) => ({ label: r, count: regionMap.get(r) || 0 }));
    const byOwner = Array.from(ownerMap.entries())
      .map(([name, count]) => ({ id: name, label: name, count }))
      .sort((a, b) => b.count - a.count);
    const bySpecialist = Array.from(specMap.entries())
      .map(([name, count]) => ({ id: name, label: name, count }))
      .sort((a, b) => b.count - a.count);

    return {
      total: list.length,
      myChannels: currentUserName
        ? list.filter((p) => !p.isPublicSea && p.owner === currentUserName).length
        : list.filter((p) => !p.isPublicSea).length,
      assignedByMe: currentUserName
        ? list.filter((p) => p.assignedBy === currentUserName).length
        : list.filter((p) => Boolean(p.assignedBy)).length,
      undertaken: currentUserName
        ? list.filter((p) => !p.isPublicSea && Boolean(p.assignedBy) && p.owner === currentUserName).length
        : list.filter((p) => !p.isPublicSea && Boolean(p.assignedBy)).length,
      inactive: list.filter((p) => !p.isPublicSea && p.overdueFollowDays > 30).length,
      recentThreeMonths: list.filter((p) => p.overdueFollowDays <= 90).length,
      publicSea: list.filter((p) => p.isPublicSea).length,
      byCoopStage: stageOrdered,
      byLevel: levelOrdered,
      byRegion,
      byOwner,
      bySpecialist,
      source: 'mock',
    };
  };

  if (API_MODE !== 'remote') return computeLocal();
  const res = await request<Omit<ChannelTreeFacetsResult, 'source'>>(
    ASSET_CHANNEL_ENDPOINTS.channelTreeFacets,
    { method: 'GET', signal }
  );
  if (res.data) return { ...res.data, source: 'remote' };
  throw new Error('渠道数据加载失败');
}

export interface ChannelOperationsBoardParams {
  year?: number;
  period?: 'YEAR' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
  month?: number | null;
  pool?: '基本盘' | '高价值';
}

export interface ChannelOperationsBoardResult {
  year: number;
  period: 'YEAR' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
  pool: '基本盘' | '高价值';
  revenueTarget: number;
  revenueActual: number;
  revenueRate: number;
  revenueYoyPct: number;
  oppTarget: number;
  oppActual: number;
  oppRate: number;
  oppYoyPct: number;
  highValueTarget: number;
  totalPoolTarget: number;
  highValueSharePct: number;
  newSignTarget: number;
  newSignActual: number;
  newSignPartnerCount: number;
  pendingConvertCount: number;
  trendPoints: { label: string; target: number; actual: number; rate: number }[];
  attainmentBuckets: { key: 'over100' | '80to100' | 'under80' | 'unset'; label: string; count: number; color: string }[];
  tierGroupCounts: { name: string; count: number }[];
  source: DataSourceMode;
}

export async function getChannelOperationsBoard(
  params: ChannelOperationsBoardParams = {},
  signal?: AbortSignal
): Promise<ChannelOperationsBoardResult> {
  const year = params.year ?? 2026;
  const period = params.period ?? 'YEAR';
  const pool = params.pool ?? '基本盘';

  const computeLocal = (): ChannelOperationsBoardResult => {
    const state = loadChannelWorkspaceState();
    const yearScale = year === 2024 ? 0.74 : year === 2025 ? 0.88 : 1;
    const periodScale = period === 'YEAR' ? 1 : period === 'Q1' ? 0.2 : period === 'Q2' ? 0.24 : period === 'Q3' ? 0.26 : 0.3;
    const monthScale = params.month ? 0.34 : 1;
    const factor = yearScale * periodScale * monthScale;

    const activePartners = state.partners.filter((p) => !p.isPublicSea);
    const poolPartners =
      pool === '高价值'
        ? activePartners.filter((p) => p.tierGroup === '高价值渠道')
        : activePartners.filter((p) => p.tierGroup === '基本盘渠道' || p.tierGroup === '高价值渠道');

    const revenueTarget = Math.round(poolPartners.reduce((s, p) => s + p.annualTarget, 0) * factor);
    const revenueActual = Math.round(poolPartners.reduce((s, p) => s + p.actualAmount, 0) * factor);
    const lastYearActual = Math.round(poolPartners.reduce((s, p) => s + p.lastYearActual, 0) * factor);
    const revenueRate = revenueTarget > 0 ? Number(((revenueActual / revenueTarget) * 100).toFixed(1)) : 0;
    const revenueYoyPct =
      lastYearActual > 0 ? Number((((revenueActual - lastYearActual) / lastYearActual) * 100).toFixed(1)) : 0;

    const oppTarget = Math.round(poolPartners.reduce((s, p) => s + p.oppTarget, 0) * factor);
    const oppActual = Math.round(poolPartners.reduce((s, p) => s + p.oppActual, 0) * factor);
    const oppRate = oppTarget > 0 ? Number(((oppActual / oppTarget) * 100).toFixed(1)) : 0;
    const oppYoyPct = Number((revenueYoyPct * 0.85 + 2.4).toFixed(1));

    const highValueTarget = Math.round(
      activePartners.filter((p) => p.tierGroup === '高价值渠道').reduce((s, p) => s + p.annualTarget, 0) * factor
    );
    const totalPoolTarget = Math.round(activePartners.reduce((s, p) => s + p.annualTarget, 0) * factor);
    const highValueSharePct = totalPoolTarget > 0 ? Number(((highValueTarget / totalPoolTarget) * 100).toFixed(1)) : 0;

    const newSignTarget = Math.round(activePartners.reduce((s, p) => s + p.newSignTarget, 0) * factor);
    const newSignActual = Math.round(
      activePartners
        .filter((p) => p.coopYears <= 2)
        .reduce((s, p) => s + p.actualAmount, 0) * factor
    );
    const newSignPartnerCount = activePartners.filter((p) => p.coopYears <= 1).length;
    const pendingConvertCount = state.partners.filter((p) => p.tierGroup === '待转化渠道').length;

    const quarters: ('Q1' | 'Q2' | 'Q3' | 'Q4')[] = ['Q1', 'Q2', 'Q3', 'Q4'];
    const trendPoints =
      period === 'YEAR'
        ? quarters.map((q) => {
            const t = Math.round(poolPartners.reduce((s, p) => s + p.qTargets[q], 0) * yearScale);
            const a = Math.round(poolPartners.reduce((s, p) => s + p.qActuals[q], 0) * yearScale);
            return { label: q, target: t, actual: a, rate: t > 0 ? Number(((a / t) * 100).toFixed(1)) : 0 };
          })
        : (() => {
            const startIdx = period === 'Q1' ? 0 : period === 'Q2' ? 3 : period === 'Q3' ? 6 : 9;
            const monthOffsets = params.month ? [params.month - 1 - startIdx].filter((o) => o >= 0 && o <= 2) : [0, 1, 2];
            const offsets = monthOffsets.length ? monthOffsets : [0, 1, 2];
            return offsets.map((offset) => {
              const mIdx = startIdx + offset;
              const t = Math.round((poolPartners.reduce((s, p) => s + p.qTargets[period], 0) * yearScale) / 3);
              const a = Math.round(poolPartners.reduce((s, p) => s + (p.monthlyActuals[mIdx] || 0), 0) * yearScale);
              return { label: `${mIdx + 1}月`, target: t, actual: a, rate: t > 0 ? Number(((a / t) * 100).toFixed(1)) : 0 };
            });
          })();

    let over100 = 0;
    let b80 = 0;
    let under80 = 0;
    let unset = 0;
    poolPartners.forEach((p) => {
      const pTarget =
        period === 'YEAR'
          ? Math.round(p.annualTarget * yearScale)
          : Math.round((p.qTargets[period] || p.annualTarget * periodScale) * yearScale * monthScale);
      const pActual =
        period === 'YEAR'
          ? Math.round(p.actualAmount * yearScale)
          : params.month
          ? Math.round((p.monthlyActuals[params.month - 1] || p.actualAmount * periodScale * 0.34) * yearScale)
          : Math.round((p.qActuals[period] || p.actualAmount * periodScale) * yearScale);
      if (!pTarget || pTarget <= 0) {
        unset += 1;
        return;
      }
      const r = (pActual / pTarget) * 100;
      if (r >= 100) over100 += 1;
      else if (r >= 80) b80 += 1;
      else under80 += 1;
    });

    const attainmentBuckets: ChannelOperationsBoardResult['attainmentBuckets'] = [
      { key: 'over100', label: '>100% 达标', count: over100, color: '#0F8A5F' },
      { key: '80to100', label: '80-100% 稳健', count: b80, color: '#2356D8' },
      { key: 'under80', label: '<80% 待追赶', count: under80, color: '#D97706' },
      { key: 'unset', label: '未定制目标', count: unset, color: '#94A3B8' },
    ];

    const tierGroupCounts = state.dicts.opsTiers
      .filter((d) => d.status === '有效')
      .map((d) => ({
        name: d.name,
        count: state.partners.filter((p) => p.tierGroup === d.name).length,
      }));

    return {
      year,
      period,
      pool,
      revenueTarget,
      revenueActual,
      revenueRate,
      revenueYoyPct,
      oppTarget,
      oppActual,
      oppRate,
      oppYoyPct,
      highValueTarget,
      totalPoolTarget,
      highValueSharePct,
      newSignTarget,
      newSignActual,
      newSignPartnerCount,
      pendingConvertCount,
      trendPoints,
      attainmentBuckets,
      tierGroupCounts,
      source: 'mock',
    };
  };

  if (API_MODE !== 'remote') return computeLocal();
  const qs = buildQueryString({ year, period, month: params.month ?? undefined, pool });
  const res = await request<Omit<ChannelOperationsBoardResult, 'source'>>(
    `${ASSET_CHANNEL_ENDPOINTS.channelOperationsBoard}${qs}`,
    { method: 'GET', signal }
  );
  if (res.data) return { ...res.data, source: 'remote' };
  throw new Error('渠道数据加载失败');
}

export interface SaveChannelTargetPayload {
  year?: number;
  annualTarget: number;
  oppTarget: number;
  newSignTarget: number;
  qTargets?: { Q1: number; Q2: number; Q3: number; Q4: number };
  devGoalNote?: string;
  workPlanNote?: string;
}

export async function saveChannelTarget(
  partnerId: string,
  payload: SaveChannelTargetPayload
): Promise<AdaptedChannelPartnerRecord | null> {
  const applyLocal = (): AdaptedChannelPartnerRecord | null => {
    const state = loadChannelWorkspaceState();
    let updated: ChannelPartnerExtRecord | null = null;
    const nextPartners = state.partners.map((p) => {
      if (p.id !== partnerId) return p;
      const annualTarget = Math.max(0, Number(payload.annualTarget) || 0);
      const qTargets = payload.qTargets ?? {
        Q1: Math.round(annualTarget * 0.2),
        Q2: Math.round(annualTarget * 0.24),
        Q3: Math.round(annualTarget * 0.26),
        Q4: Math.max(0, annualTarget - Math.round(annualTarget * 0.7)),
      };
      updated = {
        ...p,
        annualTarget,
        oppTarget: Math.max(0, Number(payload.oppTarget) || 0),
        newSignTarget: Math.max(0, Number(payload.newSignTarget) || 0),
        qTargets,
        devGoalNote: payload.devGoalNote !== undefined ? payload.devGoalNote : p.devGoalNote,
        workPlanNote: payload.workPlanNote !== undefined ? payload.workPlanNote : p.workPlanNote,
      };
      return updated;
    });
    saveChannelWorkspaceState({ ...state, partners: nextPartners });
    return updated;
  };

  if (API_MODE === 'remote') {
    const res = await request<unknown>(ASSET_CHANNEL_ENDPOINTS.channelTargets(partnerId), {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return normalizeRemoteChannelPartner(res.data);
  }
  return applyLocal();
}

export interface BatchChannelActionPayload {
  action: 'assign' | 'handover' | 'to_sea' | 'claim_sea' | 'batch_update';
  channelIds: string[];
  targetOwner?: string;
  serviceSpecialistName?: string;
  coopStage?: string;
  level?: string;
  tierGroup?: string;
  reason?: string;
  operator?: string;
}

export async function batchChannelAction(
  payload: BatchChannelActionPayload
): Promise<{ updatedCount: number; source: DataSourceMode }> {
  const today = getTodayStr();
  const ids = Array.from(new Set(payload.channelIds.filter(Boolean)));
  const operator = payload.operator?.trim() || '当前用户';

  const applyLocal = () => {
    const state = loadChannelWorkspaceState();
    let updatedCount = 0;
    const nextPartners = state.partners.map((p) => {
      if (!ids.includes(p.id)) return p;
      updatedCount += 1;
      if (payload.action === 'assign') {
        const nextOwner = payload.targetOwner?.trim() || p.owner;
        const nextSpec = payload.serviceSpecialistName?.trim() || p.serviceSpecialistName;
        return {
          ...p,
          owner: nextOwner,
          opsOwnerName: nextOwner,
          serviceSpecialistName: nextSpec,
          isPublicSea: false,
          assignedBy: operator,
          assignedAt: today,
          status: p.status === '已冻结' ? ('合作中' as const) : p.status,
          followLogs: [
            { id: `fl-as-${Date.now()}-${p.id}`, date: today, operator, content: `已分派业务接口人：${nextOwner}，服务专员：${nextSpec}。` },
            ...p.followLogs,
          ],
        };
      }
      if (payload.action === 'handover') {
        const nextOwner = payload.targetOwner?.trim() || p.owner;
        return {
          ...p,
          owner: nextOwner,
          opsOwnerName: nextOwner,
          isPublicSea: false,
          followLogs: [
            { id: `fl-ho-${Date.now()}-${p.id}`, date: today, operator, content: `工作交接至 ${nextOwner}${payload.reason ? `（${payload.reason}）` : ''}。` },
            ...p.followLogs,
          ],
        };
      }
      if (payload.action === 'to_sea') {
        return {
          ...p,
          isPublicSea: true,
          coopStage: '公海渠道',
          tierGroup: '公海渠道',
          owner: '公海待认领',
          opsOwnerName: '公海待认领',
          status: '已冻结' as const,
          seaEnteredAt: today,
          seaReason: payload.reason?.trim() || '转入渠道公海统一调配',
          followLogs: [
            { id: `fl-sea-${Date.now()}-${p.id}`, date: today, operator, content: `转入渠道公海池（原因：${payload.reason?.trim() || '资源重配'}）。` },
            ...p.followLogs,
          ],
        };
      }
      if (payload.action === 'claim_sea') {
        const nextOwner = payload.targetOwner?.trim() || operator;
        return {
          ...p,
          isPublicSea: false,
          coopStage: payload.coopStage?.trim() || '合作孵化',
          tierGroup: payload.tierGroup?.trim() || '待转化渠道',
          owner: nextOwner,
          opsOwnerName: nextOwner,
          status: '合作中' as const,
          overdueFollowDays: 0,
          lastFollowAt: today,
          seaReason: '',
          assignedBy: operator,
          assignedAt: today,
          followLogs: [
            { id: `fl-clm-${Date.now()}-${p.id}`, date: today, operator, content: `${nextOwner} 从渠道公海认领该伙伴，转入${payload.coopStage?.trim() || '合作孵化'}。` },
            ...p.followLogs,
          ],
        };
      }
      const nextLevel = payload.level?.trim() ? normalizeCustomChannelLevel(payload.level) : p.level;
      const nextStage = payload.coopStage?.trim() || p.coopStage;
      const nextGroup = payload.tierGroup?.trim() || p.tierGroup;
      return {
        ...p,
        level: nextLevel,
        tier: normalizeChannelTier(nextLevel),
        coopStage: nextStage,
        tierGroup: nextGroup,
        isPublicSea: nextStage === '公海渠道' || nextGroup === '公海渠道',
        followLogs: [
          { id: `fl-up-${Date.now()}-${p.id}`, date: today, operator, content: `批量调整分类：阶段 ${nextStage} · 等级 ${nextLevel} · 分层 ${nextGroup}。` },
          ...p.followLogs,
        ],
      };
    });
    saveChannelWorkspaceState({ ...state, partners: nextPartners });
    return updatedCount;
  };

  if (API_MODE !== 'remote') {
    return { updatedCount: applyLocal(), source: 'mock' };
  }
  const res = await request<{ updatedCount: number }>(ASSET_CHANNEL_ENDPOINTS.channelBatchAction, {
    method: 'POST', body: JSON.stringify(payload),
  });
  return { updatedCount: res.data.updatedCount, source: 'remote' };
}

export async function updateChannelPartner(
  partnerId: string,
  patch: Partial<ChannelPartnerExtRecord>
): Promise<AdaptedChannelPartnerRecord | null> {
  if (API_MODE === 'remote') {
    const res = await request<unknown>(ASSET_CHANNEL_ENDPOINTS.channelById(partnerId), {
      method: 'PUT', body: JSON.stringify(patch),
    });
    return normalizeRemoteChannelPartner(res.data);
  }
  const state = loadChannelWorkspaceState();
  let updated: ChannelPartnerExtRecord | null = null;
  const nextPartners = state.partners.map((p) => {
    if (p.id !== partnerId) return p;
    const nextLevel = patch.level ? normalizeCustomChannelLevel(patch.level) : p.level;
    const nextStage = patch.coopStage ?? p.coopStage;
    const nextTierGroup = patch.tierGroup ?? p.tierGroup;
    const nextIsSea =
      patch.isPublicSea !== undefined
        ? patch.isPublicSea
        : nextStage === '公海渠道' || nextTierGroup === '公海渠道';
    updated = {
      ...p,
      ...patch,
      level: nextLevel,
      tier: patch.level ? normalizeChannelTier(nextLevel) : p.tier,
      coopStage: nextIsSea ? '公海渠道' : nextStage,
      tierGroup: nextIsSea ? '公海渠道' : nextTierGroup,
      isPublicSea: nextIsSea,
      status: nextIsSea ? '已冻结' : p.isPublicSea && !nextIsSea ? '合作中' : patch.status ?? p.status,
      owner: nextIsSea ? '公海待认领' : p.owner === '公海待认领' ? (patch.owner || '向望俊') : (patch.owner ?? p.owner),
    };
    return updated;
  });
  saveChannelWorkspaceState({ ...state, partners: nextPartners });
  return updated;
}

export async function getChannelCustomDicts(signal?: AbortSignal): Promise<ChannelCustomDictBundle> {
  const local = () => {
    const d = loadChannelWorkspaceState().dicts;
    return {
      coopStages: [...d.coopStages].sort((a, b) => a.sortOrder - b.sortOrder),
      coopLevels: [...d.coopLevels].sort((a, b) => a.sortOrder - b.sortOrder),
      opsTiers: [...d.opsTiers].sort((a, b) => a.sortOrder - b.sortOrder),
    };
  };
  if (API_MODE !== 'remote') return local();
  const res = await request<ChannelCustomDictBundle>(ASSET_CHANNEL_ENDPOINTS.channelCustomDicts, {
    method: 'GET',
    signal,
  });
  if (res.data?.coopStages) return res.data;
  throw new Error('渠道数据加载失败');
}

export async function saveChannelCustomDictItem(payload: {
  id?: string;
  dictionaryCode: ChannelCustomDictItem['dictionaryCode'];
  name: string;
  sortOrder?: number;
}): Promise<ChannelCustomDictBundle> {
  if (API_MODE === 'remote') {
    const res = await request<ChannelCustomDictBundle>(ASSET_CHANNEL_ENDPOINTS.channelCustomDicts, {
      method: payload.id ? 'PUT' : 'POST', body: JSON.stringify(payload),
    });
    return res.data;
  }
  const state = loadChannelWorkspaceState();
  const key =
    payload.dictionaryCode === 'chn_coop_stage'
      ? 'coopStages'
      : payload.dictionaryCode === 'chn_coop_level'
      ? 'coopLevels'
      : 'opsTiers';
  const trimmed = payload.name.trim();
  const currentList = [...state.dicts[key]];
  const idx = payload.id ? currentList.findIndex((i) => i.id === payload.id) : -1;
  if (idx >= 0) {
    const oldName = currentList[idx].name;
    currentList[idx] = {
      ...currentList[idx],
      name: trimmed,
      code: trimmed,
      sortOrder: payload.sortOrder ?? currentList[idx].sortOrder,
    };
    const nextPartners = state.partners.map((p) => {
      if (key === 'coopStages' && p.coopStage === oldName) return { ...p, coopStage: trimmed };
      if (key === 'coopLevels' && p.level === oldName) return { ...p, level: trimmed };
      if (key === 'opsTiers' && p.tierGroup === oldName) return { ...p, tierGroup: trimmed };
      return p;
    });
    saveChannelWorkspaceState({
      ...state,
      partners: nextPartners,
      dicts: { ...state.dicts, [key]: currentList.sort((a, b) => a.sortOrder - b.sortOrder) },
    });
  } else {
    const newItem: ChannelCustomDictItem = {
      id: `di-custom-${Date.now()}`,
      dictionaryCode: payload.dictionaryCode,
      code: trimmed,
      name: trimmed,
      sortOrder: payload.sortOrder ?? currentList.length + 1,
      status: '有效',
    };
    currentList.push(newItem);
    saveChannelWorkspaceState({
      ...state,
      dicts: { ...state.dicts, [key]: currentList.sort((a, b) => a.sortOrder - b.sortOrder) },
    });
  }

  return getChannelCustomDicts();
}

export async function deleteChannelCustomDictItem(
  dictionaryCode: ChannelCustomDictItem['dictionaryCode'],
  id: string
): Promise<ChannelCustomDictBundle> {
  if (API_MODE === 'remote') {
    const res = await request<ChannelCustomDictBundle>(ASSET_CHANNEL_ENDPOINTS.channelCustomDictById(id), { method: 'DELETE' });
    return res.data;
  }
  const state = loadChannelWorkspaceState();
  const key =
    dictionaryCode === 'chn_coop_stage'
      ? 'coopStages'
      : dictionaryCode === 'chn_coop_level'
      ? 'coopLevels'
      : 'opsTiers';
  const removed = state.dicts[key].find((i) => i.id === id);
  const nextList = state.dicts[key]
    .filter((i) => i.id !== id)
    .map((i, idx) => ({ ...i, sortOrder: idx + 1 }));
  const fallbackName = nextList[0]?.name || '';
  const nextPartners = removed && fallbackName
    ? state.partners.map((p) => {
        if (key === 'coopStages' && p.coopStage === removed.name) return { ...p, coopStage: fallbackName };
        if (key === 'coopLevels' && p.level === removed.name) return { ...p, level: fallbackName, tier: normalizeChannelTier(fallbackName) };
        if (key === 'opsTiers' && p.tierGroup === removed.name) return { ...p, tierGroup: fallbackName };
        return p;
      })
    : state.partners;
  saveChannelWorkspaceState({
    ...state,
    partners: nextPartners,
    dicts: { ...state.dicts, [key]: nextList },
  });
  return getChannelCustomDicts();
}

/* ============================================================================
 * 5. D04 渠道 360° 全景 9 大页签 · 客户→合同→产品三级下钻 · AI 生命周期 7×3 评估 API
 * ========================================================================== */

export interface Channel360SalesBrief {
  periodType: 'YEAR' | 'QUARTER' | 'MONTH';
  targetAmount: number;
  completedAmount: number;
  completionRate: number;
  yoyPct: number;
  renewalTarget: number;
  renewalActual: number;
  renewalRate: number;
  gapLossAmount: number;
  customerOpsCount: number;
  customerOpsOppAmount: number;
  oppWinRate: number;
  customerInspectCount: number;
  inspectOppAmount: number;
  customerChurnRate: number;
}

export interface Channel360DetailResult {
  partner: ChannelPartnerExtRecord;
  isFollowed?: boolean;
  salesBrief: Channel360SalesBrief;
  tabCounts: {
    briefings: number;
    customers: number;
    opportunities: number;
    renewals: number;
    loans: number;
    contracts: number;
    deliveries: number;
    supports: number;
  };
  contacts: ChannelContactRecord[];
  trainings: { id: string; date: string; topic: string; trainer: string; attendees: number; brand: string }[];
  expenses: { id: string; code: string; date: string; category: string; amount: number; applicant: string; status: string }[];
  source: DataSourceMode;
}

function getPartnerContractsFromState(
  state: ReturnType<typeof loadChannelWorkspaceState>,
  partner: ChannelPartnerExtRecord
): ChannelCustomerContractRecord[] {
  const explicit = state.contracts.filter((c) => c.partnerId === partner.id);
  if (explicit.length > 0) return explicit;
  return buildDefaultContractsForPartner(partner);
}

export async function getChannel360(
  partnerId: string,
  params: { periodType?: 'YEAR' | 'QUARTER' | 'MONTH'; year?: number } = {},
  signal?: AbortSignal
): Promise<Channel360DetailResult | null> {
  const periodType = params.periodType ?? 'YEAR';
  const buildLocal = (): Channel360DetailResult | null => {
    const state = loadChannelWorkspaceState();
    const partner = state.partners.find((p) => p.id === partnerId);
    if (!partner) return null;
    const scale = periodType === 'YEAR' ? 1 : periodType === 'QUARTER' ? 0.28 : 0.1;
    const targetAmount = Math.round(partner.annualTarget * scale);
    const completedAmount = Math.round(partner.actualAmount * scale);
    const completionRate = targetAmount > 0 ? Number(((completedAmount / targetAmount) * 100).toFixed(1)) : 0;
    const renewalTarget = Math.round(targetAmount * 0.38);
    const renewalActual = Math.round(completedAmount * 0.41);
    const renewalRate = renewalTarget > 0 ? Number(((renewalActual / renewalTarget) * 100).toFixed(1)) : 0;
    const gapLossAmount = Math.max(0, Math.round((renewalTarget - renewalActual) * 0.45));

    const contracts = getPartnerContractsFromState(state, partner);
    const customerIds = new Set(contracts.map((c) => c.customerId));
    (state.extraCustomerLinks[partner.id] || []).forEach((c) => customerIds.add(c.customerId));
    const customRenewals = state.renewals[partner.id] || [];
    const customSupports = state.supports?.[partner.id] || [];
    const briefings = state.briefings[partner.id] || [];
    const isFollowed = (state.followedPartnerIds || []).includes(partner.id);

    const contacts = state.contacts[partner.id] || [
      {
        id: `ct-${partner.id}-1`,
        name: partner.contactName,
        title: '渠道业务总监',
        department: '渠道事业部',
        phone: partner.contactPhone,
        email: `${partner.code.toLowerCase()}@partner.cn`,
        roleTag: '高层决策',
        isPrimary: true,
      },
      {
        id: `ct-${partner.id}-2`,
        name: '林致远',
        title: '商务采买经理',
        department: '供应链商务部',
        phone: '13823019944',
        email: `biz@${partner.code.toLowerCase()}.cn`,
        roleTag: '商务结算',
        isPrimary: false,
      },
    ];

    return {
      partner,
      isFollowed,
      salesBrief: {
        periodType,
        targetAmount,
        completedAmount,
        completionRate,
        yoyPct: partner.yoyGrowthPct,
        renewalTarget,
        renewalActual,
        renewalRate,
        gapLossAmount,
        customerOpsCount: Math.max(customerIds.size, partner.customerCount),
        customerOpsOppAmount: Math.round(partner.oppActual * scale),
        oppWinRate: partner.tier === '金牌总代' ? 68.5 : partner.tier === '核心银牌' ? 54.2 : 41.0,
        customerInspectCount: Math.max(2, Math.round(partner.customerCount * 0.65 * scale)),
        inspectOppAmount: Math.round(partner.oppActual * 0.34 * scale),
        customerChurnRate: partner.overdueFollowDays > 20 ? 11.4 : 3.2,
      },
      tabCounts: {
        briefings: Math.max(briefings.length, 1),
        customers: customerIds.size,
        opportunities: 3,
        renewals: 2 + customRenewals.length,
        loans: 3,
        contracts: contracts.length,
        deliveries: Math.min(4, contracts.length),
        supports: 4 + customSupports.length,
      },
      contacts,
      trainings: [
        { id: `tr-${partner.id}-1`, date: '2026-11-12', topic: `${partner.brands[0] || '深信服'} 零信任与终端联动实战认证`, trainer: '方明', attendees: 18, brand: partner.brands[0] || '深信服' },
        { id: `tr-${partner.id}-2`, date: '2026-08-21', topic: '大客户等保 2.0 联合打单话术与招投标策略', trainer: partner.owner, attendees: 12, brand: partner.brands[1] || partner.brands[0] || '华为' },
      ],
      expenses: [
        { id: `ex-${partner.id}-1`, code: `BX-2026-${partner.code.slice(-3)}1`, date: '2026-12-08', category: '联合市场沙龙', amount: 1.8, applicant: partner.owner, status: '已打款' },
        { id: `ex-${partner.id}-2`, code: `BX-2026-${partner.code.slice(-3)}2`, date: '2026-10-25', category: '高层互访差旅', amount: 0.65, applicant: partner.serviceSpecialistName, status: '已完成' },
      ],
      source: 'mock',
    };
  };

  if (API_MODE !== 'remote') return buildLocal();
  const qs = buildQueryString({ periodType, year: params.year ?? 2026 });
  const res = await request<Omit<Channel360DetailResult, 'source'>>(
    `${ASSET_CHANNEL_ENDPOINTS.channel360(partnerId)}${qs}`,
    { method: 'GET', signal }
  );
  if (res.data?.partner) return { ...res.data, partner: normalizeRemoteChannelPartner(res.data.partner) as ChannelPartnerExtRecord, source: 'remote' };
  throw new Error('渠道数据加载失败');
}

export async function listChannelRelatedCustomers(
  partnerId: string,
  params: { continuous3Years?: boolean; keyword?: string } = {},
  signal?: AbortSignal
): Promise<{ items: ChannelRelatedCustomerRecord[]; source: DataSourceMode }> {
  const buildLocal = (): ChannelRelatedCustomerRecord[] => {
    const state = loadChannelWorkspaceState();
    const partner = state.partners.find((p) => p.id === partnerId);
    if (!partner) return [];
    const contracts = getPartnerContractsFromState(state, partner);

    const byCustomer = new Map<string, ChannelCustomerContractRecord[]>();
    contracts.forEach((c) => {
      const arr = byCustomer.get(c.customerId) || [];
      arr.push(c);
      byCustomer.set(c.customerId, arr);
    });

    const extraLinks = state.extraCustomerLinks[partnerId] || [];
    extraLinks.forEach((lk) => {
      if (!byCustomer.has(lk.customerId)) byCustomer.set(lk.customerId, []);
    });

    const rows: ChannelRelatedCustomerRecord[] = Array.from(byCustomer.entries()).map(([customerId, list]) => {
      const extraMeta = extraLinks.find((x) => x.customerId === customerId);
      const customerName = list[0]?.customerName || extraMeta?.customerName || '终端客户';
      const indMeta = CUSTOMER_INDUSTRY_MAP[customerId] || {
        industry: extraMeta?.industry || partner.industry,
        region: extraMeta?.region || partner.region,
      };
      const sales2024 = list.filter((c) => c.year === 2024).reduce((s, c) => s + c.amount, 0);
      const sales2025 = list.filter((c) => c.year === 2025).reduce((s, c) => s + c.amount, 0);
      const sales2026 = list.filter((c) => c.year === 2026).reduce((s, c) => s + c.amount, 0);
      const yoyGrowthPct =
        sales2025 > 0 ? Number((((sales2026 - sales2025) / sales2025) * 100).toFixed(1)) : sales2026 > 0 ? 100 : 0;
      const continuous3Years = sales2024 > 0 && sales2025 > 0 && sales2026 > 0;
      const rel = state.customerRelations[`${partnerId}::${customerId}`];

      return {
        customerId,
        customerName,
        industry: indMeta.industry,
        region: indMeta.region,
        sales2024,
        sales2025,
        sales2026,
        yoyGrowthPct,
        continuous3Years,
        relationStrength: rel?.relationStrength || (continuous3Years ? '核心稳固' : '常规合作'),
        opsStatus: rel?.opsStatus || (sales2026 > 0 ? '在营' : '维保续费'),
        onsiteVisitCount: rel?.onsiteVisitCount ?? (continuous3Years ? 8 : 3),
        contractCount: list.length,
        remark: rel?.remark || '渠道联合交付维护中',
      };
    });

    const kw = params.keyword?.trim().toLowerCase() || '';
    return rows
      .filter((r) => {
        if (params.continuous3Years && !r.continuous3Years) return false;
        if (kw && !`${r.customerName} ${r.industry} ${r.relationStrength}`.toLowerCase().includes(kw)) return false;
        return true;
      })
      .sort((a, b) => b.sales2026 - a.sales2026);
  };

  if (API_MODE !== 'remote') return { items: buildLocal(), source: 'mock' };
  try {
    const qs = buildQueryString({
      continuous3Years: params.continuous3Years ? true : undefined,
      keyword: params.keyword?.trim(),
    });
    const res = await request<ChannelRelatedCustomerRecord[] | { items: ChannelRelatedCustomerRecord[] }>(
      `${ASSET_CHANNEL_ENDPOINTS.channelRelatedCustomers(partnerId)}${qs}`,
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data) ? res.data : res.data?.items ?? [];
    return { items, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { items: [], source: 'fallback' };
  }
}

export async function listChannelCustomerContracts(
  partnerId: string,
  customerId: string,
  signal?: AbortSignal
): Promise<{ items: ChannelCustomerContractRecord[]; source: DataSourceMode }> {
  const buildLocal = () => {
    const state = loadChannelWorkspaceState();
    const partner = state.partners.find((p) => p.id === partnerId);
    if (!partner) return [];
    return getPartnerContractsFromState(state, partner)
      .filter((c) => c.partnerId === partnerId && c.customerId === customerId)
      .sort((a, b) => b.signDate.localeCompare(a.signDate));
  };

  if (API_MODE !== 'remote') return { items: buildLocal(), source: 'mock' };
  try {
    const res = await request<ChannelCustomerContractRecord[] | { items: ChannelCustomerContractRecord[] }>(
      ASSET_CHANNEL_ENDPOINTS.channelCustomerContracts(partnerId, customerId),
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data) ? res.data : res.data?.items ?? [];
    return { items, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { items: [], source: 'fallback' };
  }
}

export async function updateChannelCustomerRelation(
  partnerId: string,
  payload: {
    customerId: string;
    customerName?: string;
    industry?: string;
    region?: string;
    relationStrength: ChannelRelatedCustomerRecord['relationStrength'];
    opsStatus: ChannelRelatedCustomerRecord['opsStatus'];
    onsiteVisitCount: number;
    remark?: string;
  }
): Promise<{ ok: boolean }> {
  if (API_MODE === 'remote') {
    const res = await request<{ ok: boolean }>(ASSET_CHANNEL_ENDPOINTS.channelCustomerRelation(partnerId), {
      method: 'PUT', body: JSON.stringify(payload),
    });
    return res.data;
  }
  const state = loadChannelWorkspaceState();
  const nextRel = {
    ...state.customerRelations,
    [`${partnerId}::${payload.customerId}`]: {
      relationStrength: payload.relationStrength,
      opsStatus: payload.opsStatus,
      onsiteVisitCount: Math.max(0, Math.round(payload.onsiteVisitCount)),
      remark: payload.remark?.trim() || '',
    },
  };
  const existingLinks = state.extraCustomerLinks[partnerId] || [];
  const nextLinks =
    payload.customerName && !existingLinks.some((x) => x.customerId === payload.customerId)
      ? {
          ...state.extraCustomerLinks,
          [partnerId]: [
            ...existingLinks,
            {
              customerId: payload.customerId,
              customerName: payload.customerName,
              industry: payload.industry || '政企行业集成',
              region: payload.region || '华南大区',
            },
          ],
        }
      : state.extraCustomerLinks;
  saveChannelWorkspaceState({
    ...state,
    customerRelations: nextRel,
    extraCustomerLinks: nextLinks,
  });
  return { ok: true };
}

export type ChannelTabKey =
  | 'briefings'
  | 'opportunities'
  | 'renewals'
  | 'loans'
  | 'contracts'
  | 'deliveries'
  | 'supports';

export async function listChannelTabRecords(
  partnerId: string,
  tab: ChannelTabKey,
  signal?: AbortSignal
): Promise<{
  briefings?: ChannelBriefingRecord[];
  contracts?: ChannelCustomerContractRecord[];
  items?: ChannelTabItemRecord[];
  source: DataSourceMode;
}> {
  const buildLocal = () => {
    const state = loadChannelWorkspaceState();
    const partner = state.partners.find((p) => p.id === partnerId);
    if (!partner) return { items: [], source: 'mock' as const };
    const contracts = getPartnerContractsFromState(state, partner);
    const brand0 = partner.brands[0] || '深信服';
    const brand1 = partner.brands[1] || brand0;
    const cust0 = contracts[0]?.customerName || '华南智能制造集团';
    const cust1 = contracts[1]?.customerName || '深圳数科医疗中心';

    if (tab === 'briefings') {
      const list = state.briefings[partnerId] || [
        {
          id: `brf-auto-${partnerId}`,
          briefingNo: `QDHB-2026-${partner.code.slice(-3)}1`,
          partnerId,
          reporterName: partner.owner,
          senderName: partner.contactName,
          senderTitle: '渠道负责人',
          reportTime: `${partner.lastFollowAt || getTodayStr()} 15:20`,
          targetAmount: partner.annualTarget,
          completedAmount: partner.actualAmount,
          oppPipelineAmount: Math.round(partner.oppActual * 0.72),
          renewalPipelineAmount: Math.round(partner.actualAmount * 0.35),
          lostCustomerCount: partner.overdueFollowDays > 20 ? 2 : 0,
          sendStatus: '已发送' as const,
          managerReply: '',
          repliedBy: '',
        },
      ];
      return { briefings: list, source: 'mock' as const };
    }
    if (tab === 'contracts') {
      return { contracts, source: 'mock' as const };
    }
    if (tab === 'opportunities') {
      return {
        items: [
          { id: `opp-${partnerId}-1`, code: `SJ-2026-${partner.code.slice(-3)}1`, title: '零信任安全接入与边界加固二期', customerName: cust0, brand: brand0, amount: 280, stage: '方案评估', ownerName: partner.owner, presalesName: partner.presalesOwnerName, subType: '渠道报备商机', loanStatus: '已借测', date: '2026-12-28', extra: '把握度 80% · 必签' },
          { id: `opp-${partnerId}-2`, code: `SJ-2026-${partner.code.slice(-3)}2`, title: '研发终端文档防泄密全覆盖', customerName: cust1, brand: brand1, amount: 195, stage: '商务谈判', ownerName: partner.owner, presalesName: partner.presalesOwnerName, subType: '联合跟进项目', loanStatus: '测试成功', date: '2027-01-18', extra: '把握度 75% · 可控' },
          { id: `opp-${partnerId}-3`, code: `SJ-2026-${partner.code.slice(-3)}3`, title: '数据中心态势感知扩容项目', customerName: cust0, brand: brand0, amount: 340, stage: '项目立项', ownerName: partner.serviceSpecialistName, presalesName: partner.presalesOwnerName, subType: '线索培育转化', loanStatus: '未借测', date: '2027-02-26', extra: '把握度 60% · 参与' },
        ],
        source: 'mock' as const,
      };
    }
    if (tab === 'renewals') {
      const custom = state.renewals[partnerId] || [];
      const defaults: ChannelTabItemRecord[] = [
        { id: `ren-${partnerId}-1`, code: `YX-2026-${partner.code.slice(-3)}1`, title: '2027 年度原厂维保与安全托管续费', customerName: cust0, brand: brand0, amount: 145, stage: '机会推进', ownerName: partner.serviceSpecialistName, date: '2027-02-15', extra: '60天内到期 · 已覆盖 2 次', expiryBucket: '60d', mailSent: true },
        { id: `ren-${partnerId}-2`, code: `YX-2026-${partner.code.slice(-3)}2`, title: '终端加密授权年度续保扩容', customerName: cust1, brand: brand1, amount: 96, stage: '机会验证', ownerName: partner.serviceSpecialistName, date: '2027-03-20', extra: '90天内到期 · 待推送清单', expiryBucket: '90d', mailSent: false },
      ];
      return { items: [...custom, ...defaults], source: 'mock' as const };
    }
    if (tab === 'loans') {
      return {
        items: [
          { id: `ln-${partnerId}-1`, code: `JC-2026-${partner.code.slice(-3)}1`, title: `${brand0} 下一代防火墙样机 POC 测试`, customerName: cust0, brand: brand0, amount: 42, stage: '测试中', ownerName: partner.presalesOwnerName, date: '2026-12-05', plannedStart: '2026-12-05', plannedEnd: '2027-01-15', testResult: '测试中', overdueDays: 0, extra: '已收押金 ¥10万' },
          { id: `ln-${partnerId}-2`, code: `JC-2026-${partner.code.slice(-3)}2`, title: `${brand1} 数据防泄漏网关借测`, customerName: cust1, brand: brand1, amount: 28, stage: '已归还', ownerName: partner.presalesOwnerName, date: '2026-10-12', plannedStart: '2026-10-12', plannedEnd: '2026-11-12', testResult: '测试成功', overdueDays: 0, extra: '已出具测试报告并转化成交' },
          { id: `ln-${partnerId}-3`, code: `JC-2026-${partner.code.slice(-3)}3`, title: '安全感知探针一体机演示', customerName: cust0, brand: brand0, amount: 35, stage: '设备准备', ownerName: partner.presalesOwnerName, date: '2026-12-01', plannedStart: '2026-12-01', plannedEnd: '2026-12-20', testResult: '待测试', overdueDays: 8, extra: '超期 8 天未归还，待催办' },
        ],
        source: 'mock' as const,
      };
    }
    if (tab === 'deliveries') {
      return {
        items: contracts.slice(0, 4).map((c, idx) => ({
          id: `dlv-${c.id}`,
          code: `SS-2026-${partner.code.slice(-3)}${idx + 1}`,
          title: c.projectType,
          customerName: c.customerName,
          brand: c.brand,
          amount: c.amount,
          stage: idx === 0 ? '进行中' : '已完成',
          ownerName: partner.owner,
          presalesName: partner.presalesOwnerName,
          contactName: partner.contactName,
          productLine: c.items[0]?.productLine || c.brand,
          date: c.signDate,
          extra: c.serviceType,
        })),
        source: 'mock' as const,
      };
    }
    const customSupports = state.supports?.[partnerId] || [];
    const defaultSupports: ChannelTabItemRecord[] = [
      { id: `sup-${partnerId}-1`, code: `GD-2026-${partner.code.slice(-3)}1`, title: '双机 HA 策略切换告警排查', customerName: cust0, brand: brand0, amount: 0, stage: '已闭环', ownerName: partner.serviceSpecialistName, date: '2026-12-19', plannedStart: '2026-12-18', plannedEnd: '2026-12-19', actualStart: '2026-12-18', actualEnd: '2026-12-19', plannedManDays: 1.5, actualManDays: 1.2, serviceMode: '远程', sourcePlatform: 'MSP平台联动', extra: '周期 2 天 · 满意度 5.0' },
      { id: `sup-${partnerId}-2`, code: `GD-2026-${partner.code.slice(-3)}2`, title: '季度等保合规策略巡检', customerName: cust1, brand: brand1, amount: 0, stage: '处理中', ownerName: partner.serviceSpecialistName, date: '2026-12-24', plannedStart: '2026-12-24', plannedEnd: '2026-12-27', actualStart: '2026-12-24', actualEnd: '-', plannedManDays: 2.0, actualManDays: 1.0, serviceMode: '上门', sourcePlatform: 'MSP平台联动', extra: '常规巡检 · 预计 3 天' },
      { id: `sup-${partnerId}-3`, code: `GD-2026-${partner.code.slice(-3)}3`, title: '终端加密策略新版本兼容升级', customerName: cust0, brand: brand1, amount: 0, stage: '已完成', ownerName: partner.presalesOwnerName, date: '2026-11-28', plannedStart: '2026-11-26', plannedEnd: '2026-11-28', actualStart: '2026-11-26', actualEnd: '2026-11-28', plannedManDays: 2.5, actualManDays: 2.0, serviceMode: '远程', sourcePlatform: 'MSP平台联动', extra: '周期 3 天 · 远程闭环' },
      { id: `sup-${partnerId}-4`, code: `GD-2026-${partner.code.slice(-3)}4`, title: '重保期间 7×24 安全值守支持', customerName: cust1, brand: brand0, amount: 0, stage: '已闭环', ownerName: partner.serviceSpecialistName, date: '2026-10-16', plannedStart: '2026-10-10', plannedEnd: '2026-10-16', actualStart: '2026-10-10', actualEnd: '2026-10-16', plannedManDays: 5.0, actualManDays: 4.5, serviceMode: '驻场', sourcePlatform: 'MSP平台联动', extra: '周期 7 天 · 零事故' },
    ];
    return {
      items: [...customSupports, ...defaultSupports],
      source: 'mock' as const,
    };
  };

  if (API_MODE !== 'remote') return buildLocal();
  const res = await request<{
    briefings?: ChannelBriefingRecord[];
    contracts?: ChannelCustomerContractRecord[];
    items?: ChannelTabItemRecord[];
  }>(`${ASSET_CHANNEL_ENDPOINTS.channelTabRecords(partnerId)}?tab=${encodeURIComponent(tab)}`, {
    method: 'GET',
    signal,
  });
  if (res.data) return { ...res.data, source: 'remote' };
  throw new Error('渠道数据加载失败');
}

export async function createChannelBriefing(
  partnerId: string,
  payload: {
    reporterName: string;
    senderName: string;
    senderTitle?: string;
    targetAmount: number;
    completedAmount: number;
    oppPipelineAmount: number;
    renewalPipelineAmount: number;
    lostCustomerCount: number;
    managerReply?: string;
  }
): Promise<ChannelBriefingRecord> {
  if (API_MODE === 'remote') {
    const res = await request<ChannelBriefingRecord>(ASSET_CHANNEL_ENDPOINTS.channelBriefings(partnerId), {
      method: 'POST', body: JSON.stringify(payload),
    });
    return res.data;
  }
  const state = loadChannelWorkspaceState();
  const partner = state.partners.find((p) => p.id === partnerId);
  const existingList =
    state.briefings[partnerId] && state.briefings[partnerId].length > 0
      ? state.briefings[partnerId]
      : partner
      ? [
          {
            id: `brf-auto-${partnerId}`,
            briefingNo: `QDHB-2026-${partner.code.slice(-3)}1`,
            partnerId,
            reporterName: partner.owner,
            senderName: partner.contactName,
            senderTitle: '渠道负责人',
            reportTime: `${partner.lastFollowAt || getTodayStr()} 15:20`,
            targetAmount: partner.annualTarget,
            completedAmount: partner.actualAmount,
            oppPipelineAmount: Math.round(partner.oppActual * 0.72),
            renewalPipelineAmount: Math.round(partner.actualAmount * 0.35),
            lostCustomerCount: partner.overdueFollowDays > 20 ? 2 : 0,
            sendStatus: '已发送' as const,
            managerReply: '',
            repliedBy: '',
          },
        ]
      : [];
  const created: ChannelBriefingRecord = {
    id: `brf-${Date.now()}`,
    briefingNo: `QDHB-${getTodayStr().replace(/-/g, '').slice(0, 6)}-${String(existingList.length + 1).padStart(2, '0')}`,
    partnerId,
    reporterName: payload.reporterName,
    senderName: payload.senderName,
    senderTitle: payload.senderTitle || '业务对接人',
    reportTime: `${getTodayStr()} ${new Date().toTimeString().slice(0, 5)}`,
    targetAmount: Math.max(0, payload.targetAmount),
    completedAmount: Math.max(0, payload.completedAmount),
    oppPipelineAmount: Math.max(0, payload.oppPipelineAmount),
    renewalPipelineAmount: Math.max(0, payload.renewalPipelineAmount),
    lostCustomerCount: Math.max(0, payload.lostCustomerCount),
    sendStatus: '已发送',
    managerReply: payload.managerReply || '',
    repliedBy: '',
  };
  saveChannelWorkspaceState({
    ...state,
    briefings: { ...state.briefings, [partnerId]: [created, ...existingList] },
  });
  return created;
}

export async function replyChannelBriefing(
  partnerId: string,
  briefingId: string,
  replyText: string,
  replierName: string
): Promise<ChannelBriefingRecord | null> {
  if (API_MODE === 'remote') {
    const res = await request<ChannelBriefingRecord>(`${ASSET_CHANNEL_ENDPOINTS.channelBriefings(partnerId)}/${encodeURIComponent(briefingId)}`, {
      method: 'PUT', body: JSON.stringify({ managerReply: replyText.trim() }),
    });
    return res.data;
  }
  const state = loadChannelWorkspaceState();
  const partner = state.partners.find((p) => p.id === partnerId);
  const baseList =
    state.briefings[partnerId] && state.briefings[partnerId].length > 0
      ? state.briefings[partnerId]
      : partner
      ? [
          {
            id: `brf-auto-${partnerId}`,
            briefingNo: `QDHB-2026-${partner.code.slice(-3)}1`,
            partnerId,
            reporterName: partner.owner,
            senderName: partner.contactName,
            senderTitle: '渠道负责人',
            reportTime: `${partner.lastFollowAt || getTodayStr()} 15:20`,
            targetAmount: partner.annualTarget,
            completedAmount: partner.actualAmount,
            oppPipelineAmount: Math.round(partner.oppActual * 0.72),
            renewalPipelineAmount: Math.round(partner.actualAmount * 0.35),
            lostCustomerCount: partner.overdueFollowDays > 20 ? 2 : 0,
            sendStatus: '已发送' as const,
            managerReply: '',
            repliedBy: '',
          },
        ]
      : [];
  let updated: ChannelBriefingRecord | null = null;
  const nextList = baseList.map((b) => {
    if (b.id !== briefingId) return b;
    updated = {
      ...b,
      managerReply: replyText.trim(),
      repliedBy: replierName,
      sendStatus: '已批复',
    };
    return updated;
  });
  saveChannelWorkspaceState({
    ...state,
    briefings: { ...state.briefings, [partnerId]: nextList },
  });
  return updated;
}

export async function toggleChannelFollow(partnerId: string): Promise<boolean> {
  if (API_MODE === 'remote') {
    return (await request<boolean>(`${ASSET_CHANNEL_ENDPOINTS.channelById(partnerId)}/follow`, { method: 'POST' })).data;
  }
  const state = loadChannelWorkspaceState();
  const current = new Set(state.followedPartnerIds || []);
  let nextFollowed = false;
  if (current.has(partnerId)) {
    current.delete(partnerId);
    nextFollowed = false;
  } else {
    current.add(partnerId);
    nextFollowed = true;
  }
  saveChannelWorkspaceState({ ...state, followedPartnerIds: Array.from(current) });
  return nextFollowed;
}

export async function addChannelContact(
  partnerId: string,
  payload: Omit<ChannelContactRecord, 'id'>
): Promise<ChannelContactRecord> {
  if (API_MODE === 'remote') {
    return (await request<ChannelContactRecord>(`${ASSET_CHANNEL_ENDPOINTS.channelById(partnerId)}/contacts`, { method: 'POST', body: JSON.stringify(payload) })).data;
  }
  const state = loadChannelWorkspaceState();
  const partner = state.partners.find((p) => p.id === partnerId);
  const existing = state.contacts[partnerId] || (partner
    ? [
        {
          id: `ct-${partner.id}-1`,
          name: partner.contactName,
          title: '渠道业务总监',
          department: '渠道事业部',
          phone: partner.contactPhone,
          email: `${partner.code.toLowerCase()}@partner.cn`,
          roleTag: '高层决策' as const,
          isPrimary: true,
        },
      ]
    : []);
  const created: ChannelContactRecord = { ...payload, id: `ct-${Date.now()}` };
  const nextContacts = payload.isPrimary
    ? [created, ...existing.map((c) => ({ ...c, isPrimary: false }))]
    : [created, ...existing];
  saveChannelWorkspaceState({
    ...state,
    contacts: { ...state.contacts, [partnerId]: nextContacts },
  });
  return created;
}

export async function dispatchChannelSupportTicket(
  partnerId: string,
  payload: {
    title: string;
    customerName: string;
    brand: string;
    serviceMode: '远程' | '上门' | '驻场';
    plannedManDays: number;
    ownerName: string;
    operatorName: string;
  }
): Promise<ChannelTabItemRecord> {
  const state = loadChannelWorkspaceState();
  const today = getTodayStr();
  const existing = state.supports?.[partnerId] || [];
  const created: ChannelTabItemRecord = {
    id: `sup-new-${Date.now()}`,
    code: `GD-${today.replace(/-/g, '').slice(0, 6)}-${String(existing.length + 5).padStart(2, '0')}`,
    title: payload.title.trim() || '渠道技术支持协同工单',
    customerName: payload.customerName.trim() || '重点终端客户',
    brand: payload.brand || '深信服',
    amount: 0,
    stage: '处理中',
    ownerName: payload.ownerName || '吴思琪',
    date: today,
    plannedStart: today,
    plannedEnd: today,
    actualStart: today,
    actualEnd: '-',
    plannedManDays: Math.max(0.5, Number(payload.plannedManDays) || 1),
    actualManDays: 0,
    serviceMode: payload.serviceMode,
    sourcePlatform: 'MSP平台联动',
    extra: `${payload.serviceMode}支持 · 计划 ${payload.plannedManDays} 人天`,
  };
  const nextPartners = state.partners.map((p) =>
    p.id === partnerId
      ? {
          ...p,
          lastFollowAt: today,
          overdueFollowDays: 0,
          followLogs: [
            {
              id: `fl-sup-${Date.now()}`,
              date: today,
              operator: payload.operatorName,
              content: `已派发渠道技术支持工单「${created.title}」（${payload.brand} · ${payload.serviceMode} · 计划 ${created.plannedManDays} 人天），指派 ${created.ownerName} 处理。`,
            },
            ...p.followLogs,
          ],
        }
      : p
  );
  saveChannelWorkspaceState({
    ...state,
    partners: nextPartners,
    supports: { ...(state.supports || {}), [partnerId]: [created, ...existing] },
  });
  return created;
}

export async function pushChannelRenewalMail(
  partnerId: string,
  itemId: string,
  operatorName = '当前用户'
): Promise<void> {
  if (API_MODE === 'remote') {
    await request(`/operation/renewals/${encodeURIComponent(itemId)}/push-channel-mail`, { method: 'POST', body: '{}' });
    return;
  }
  const state = loadChannelWorkspaceState();
  const today = getTodayStr();
  const partner = state.partners.find((p) => p.id === partnerId);
  if (!partner) return;
  const custom = state.renewals[partnerId] || [];
  const nextCustom = custom.map((r) =>
    r.id === itemId ? { ...r, mailSent: true, extra: `${r.extra ? `${r.extra} · ` : ''}已邮件推送` } : r
  );
  const nextPartners = state.partners.map((p) =>
    p.id === partnerId
      ? {
          ...p,
          lastFollowAt: today,
          overdueFollowDays: 0,
          followLogs: [
            {
              id: `fl-mail-${Date.now()}`,
              date: today,
              operator: operatorName,
              content: `已向渠道接口人发送维保到期续费清单提醒邮件。`,
            },
            ...p.followLogs,
          ],
        }
      : p
  );
  saveChannelWorkspaceState({
    ...state,
    partners: nextPartners,
    renewals: { ...state.renewals, [partnerId]: nextCustom },
  });
}

export async function autoLinkChannelCustomers(partnerId: string): Promise<number> {
  const state = loadChannelWorkspaceState();
  const partner = state.partners.find((p) => p.id === partnerId);
  if (!partner) return 0;
  const contracts = getPartnerContractsFromState(state, partner);
  const existingIds = new Set([
    ...contracts.map((c) => c.customerId),
    ...(state.extraCustomerLinks[partnerId] || []).map((x) => x.customerId),
  ]);
  const candidates = AVAILABLE_CUSTOMERS_POOL.filter((c) => !existingIds.has(c.customerId)).slice(0, 2);
  if (candidates.length === 0) return 0;
  const nextLinks = [...(state.extraCustomerLinks[partnerId] || []), ...candidates];
  saveChannelWorkspaceState({
    ...state,
    extraCustomerLinks: { ...state.extraCustomerLinks, [partnerId]: nextLinks },
  });
  return candidates.length;
}

export async function convertChannelContractToRenewal(
  partnerId: string,
  contract: ChannelCustomerContractRecord,
  operatorName = '当前用户'
): Promise<ChannelTabItemRecord> {
  if (API_MODE === 'remote') {
    const res = await request<ChannelTabItemRecord>(
      `${ASSET_CHANNEL_ENDPOINTS.channelById(partnerId)}/contracts/${encodeURIComponent(contract.id)}/to-renewal`,
      { method: 'POST', body: '{}' }
    );
    return res.data;
  }
  const state = loadChannelWorkspaceState();
  const partner = state.partners.find((p) => p.id === partnerId);
  const existing = state.renewals[partnerId] || [];
  const dup = existing.find((r) => r.extra?.includes(contract.contractNo));
  if (dup) return dup;
  const created: ChannelTabItemRecord = {
    id: `ren-conv-${Date.now()}`,
    code: `YX-${getTodayStr().slice(0, 4)}-${contract.contractNo.slice(-4)}`,
    title: `${contract.projectType}（续费转商机）`,
    customerName: contract.customerName,
    brand: contract.brand,
    amount: Math.round(contract.amount * 0.85),
    stage: '机会推进',
    ownerName: operatorName,
    date: contract.serviceEnd,
    expiryBucket: '90d',
    mailSent: false,
    extra: `源自合同 ${contract.contractNo}`,
  };
  const hasPartnerContracts = state.contracts.some((c) => c.partnerId === partnerId);
  const baseContracts = hasPartnerContracts
    ? state.contracts
    : partner
    ? [...state.contracts, ...buildDefaultContractsForPartner(partner)]
    : state.contracts;
  const nextContracts = baseContracts.map((c) =>
    c.id === contract.id ? { ...c, convertedRenewal: true } : c
  );
  saveChannelWorkspaceState({
    ...state,
    contracts: nextContracts,
    renewals: { ...state.renewals, [partnerId]: [created, ...existing] },
  });
  return created;
}

export async function getLifecycleMatrixRules(signal?: AbortSignal): Promise<LifecycleMatrixRule[]> {
  const local = () => [...loadChannelWorkspaceState().matrixRules].sort((a, b) => a.sortOrder - b.sortOrder);
  if (API_MODE !== 'remote') return local();
  const res = await request<LifecycleMatrixRule[]>(ASSET_CHANNEL_ENDPOINTS.channelLifecycleRules, {
    method: 'GET', signal,
  });
  return res.data.length ? res.data : DEFAULT_LIFECYCLE_MATRIX_RULES;
}

export async function saveLifecycleMatrixRules(
  rules: LifecycleMatrixRule[]
): Promise<LifecycleMatrixRule[]> {
  const normalized = rules.map((r, idx) => ({ ...r, sortOrder: idx + 1 }));
  if (API_MODE === 'remote') {
    const res = await request<LifecycleMatrixRule[]>(ASSET_CHANNEL_ENDPOINTS.channelLifecycleRules, {
      method: 'PUT', body: JSON.stringify({ rules: normalized }),
    });
    return res.data;
  }
  saveChannelWorkspaceState({ ...loadChannelWorkspaceState(), matrixRules: normalized });
  return normalized;
}

export async function evaluateChannelAiLifecycle(
  partnerId: string,
  operatorName = '系统智能诊断',
  forceRegenerate = false
): Promise<ChannelAiLifecycleReport | null> {
  if (API_MODE === 'remote') {
    const res = await request<ChannelAiLifecycleReport>(
      ASSET_CHANNEL_ENDPOINTS.channelAiLifecycle(partnerId),
      { method: 'POST', body: JSON.stringify({ forceRegenerate }) }
    );
    if (!res.data?.lifecycleStage) throw new Error('评估结果不完整');
    return res.data;
  }
  const state = loadChannelWorkspaceState();
  const partner = state.partners.find((p) => p.id === partnerId);
  if (!partner) return null;
  if (!forceRegenerate && state.aiReports[partnerId]) return state.aiReports[partnerId];

  const contracts = getPartnerContractsFromState(state, partner);
  const report = computeAiLifecycleReport(partner, state.matrixRules, contracts, operatorName);
  saveChannelWorkspaceState({
    ...state,
    aiReports: { ...state.aiReports, [partnerId]: report },
  });
  return report;
}

export const assetChannelApi = {
  listCustomerGroupedAssets,
  lookupAssetBySn,
  upsertCustomerAsset,
  listChannels,
  createChannel,
  updateChannelPartner,
  addChannelFollowUp,
  handoverChannels,
  getChannelAnalytics,
  getChannelTreeFacets,
  getChannelOperationsBoard,
  saveChannelTarget,
  batchChannelAction,
  getChannelCustomDicts,
  saveChannelCustomDictItem,
  deleteChannelCustomDictItem,
  getChannel360,
  listChannelRelatedCustomers,
  listChannelCustomerContracts,
  listChannelTabRecords,
  createChannelBriefing,
  replyChannelBriefing,
  toggleChannelFollow,
  addChannelContact,
  dispatchChannelSupportTicket,
  pushChannelRenewalMail,
  autoLinkChannelCustomers,
  updateChannelCustomerRelation,
  convertChannelContractToRenewal,
  evaluateChannelAiLifecycle,
  getLifecycleMatrixRules,
  saveLifecycleMatrixRules,
  listSuppliers,
  upsertSupplier,
  listProducts,
  upsertProduct,
};
