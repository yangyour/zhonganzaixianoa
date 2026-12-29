import { normalizeVendorName } from '@/components/common/VendorLogo';
import { INITIAL_CUSTOMERS, INITIAL_PROJECTS } from '@/mock/businessData';
import { INITIAL_CHANNELS } from '@/mock/channelData';
import { INITIAL_CUSTOMER_ASSETS } from '@/mock/enhancedSeedData';
import { INITIAL_HUB_DATA } from '@/mock/hubSeedData';
import { API_MODE, request } from '@/services/http';
import type {
  CustomerAssetItem,
  CustomerRecord,
  HubRow,
  ProjectRecord,
} from '@/types/oa';
import { getTodayStr } from '@/utils/date';

/* ============================================================================
 * M13 · 存量维保续费三栏工作台、客户经营与 20 家上游原厂生态矩阵 API（mock | remote）
 * ========================================================================== */

export const OPERATION_API_ENDPOINTS = {
  renewalBoard: '/operations/renewals/board',
  renewalsV2: '/operation/renewals',
  renewalById: (id: string) => `/operations/renewals/${encodeURIComponent(id)}`,
  renewalSubStep: (id: string) => `/operation/renewals/${encodeURIComponent(id)}/sub-step`,
  renewalPushMail: (id: string) => `/operation/renewals/${encodeURIComponent(id)}/push-channel-mail`,
  renewalDetailTabs: (id: string) => `/operation/renewals/${encodeURIComponent(id)}/detail-tabs`,
  renewalClaimPublicSea: (id: string) => `/operation/renewals/${encodeURIComponent(id)}/claim`,
  scanExpiringRenewals: '/operations/renewals/scan-expiring',
  confirmRenewalWin: (id: string) => `/operations/renewals/${encodeURIComponent(id)}/confirm-win`,
  vendorMatrix: '/operations/vendor-matrix',
  brandActions: '/operations/brand-actions',
  customerOperations: '/operations/customer-operations',
  customerOperationStage: (id: string) =>
    `/operations/customer-operations/${encodeURIComponent(id)}/stage`,
} as const;

export type OperationDataSource = 'remote' | 'mock' | 'fallback' | 'forbidden';

export interface OperationApiResult<T> {
  data: T;
  source: OperationDataSource;
  fallbackReason?: string;
  forbidden?: boolean;
}

/** 20 家标准合作上游原厂（全部已在 VendorLogo.tsx 注册离线官方矢量标识） */
export const ALL_UPSTREAM_VENDORS = [
  '深信服',
  '华为',
  '腾讯云',
  '阿里云',
  '天融信',
  '安恒',
  '长亭',
  '青藤云',
  'IP-guard',
  '华三',
  '思科',
  '山石网科',
  '科士达',
  '闪捷',
  '昂楷',
  '吉大正元',
  '派拉',
  '大疆',
  '瀚特云',
  '文亭',
] as const;

export type UpstreamVendorName = (typeof ALL_UPSTREAM_VENDORS)[number];

export type RenewalPoolKey = '必签' | '可控' | '参与';
export type RenewalExpiryFilter = '全部' | '已过保' | '30天内' | '60天内' | '90天内';
export type RenewalExpiryBucket = '已过保' | '30天内' | '60天内' | '90天内' | '90天以上';

export type RenewalAutoStage = '商机覆盖' | '项目报价' | '合同签约' | '输单';
export type RenewalStagePct = 0 | 20 | 50 | 100;
export type RenewalExpiryWindow =
  | 'all'
  | '30d'
  | '60d'
  | '90d'
  | '120d_plus'
  | 'expired'
  | 'won'
  | 'lost'
  | 'public_sea';

export interface RenewalSubSteps {
  budgetConfirmed: boolean;
  demandConfirmed: boolean;
  dealRegistered: boolean;
  bomSynced: boolean;
  priceConfirmed: boolean;
  quotePushed: boolean;
  quoteFileName?: string;
  vendorOrdered: boolean;
  contractSigned: boolean;
}

export type VendorMatrixSortKey = 'contract' | 'pipeline' | 'customer' | 'asset';
export type BrandDetailSourceType = 'contract' | 'asset' | 'productOp';
export type BrandBatchActionType = 'lead' | 'operate' | 'ticket';

export const CUSTOMER_OP_STAGES = [
  '机会分析',
  '机会验证',
  '机会跟进',
  '机会成交',
  '机会关闭',
] as const;

export type CustomerOpStage = (typeof CUSTOMER_OP_STAGES)[number];

/* ============================================================================
 * 品牌别名统一归一化（IPG -> IP-guard、H3C -> 华三 等）
 * ========================================================================== */

const EXTRA_BRAND_ALIASES: Record<string, string> = {
  ipg: 'IP-guard',
  'ip-guard': 'IP-guard',
  ipguard: 'IP-guard',
  溢信: 'IP-guard',
  h3c: '华三',
  新华三: '华三',
  华三: '华三',
  huawei: '华为',
  华为技术: '华为',
  sangfor: '深信服',
  topsec: '天融信',
  chaitin: '长亭',
  雷池: '长亭',
  cisco: '思科',
  hillstone: '山石网科',
  山石: '山石网科',
  dji: '大疆',
  kstar: '科士达',
  secsmart: '闪捷',
  ankki: '昂楷',
  jit: '吉大正元',
  paraview: '派拉',
  aliyun: '阿里云',
  阿里: '阿里云',
  tencentcloud: '腾讯云',
  腾讯: '腾讯云',
  qingteng: '青藤云',
  anheng: '安恒',
  dbappsecurity: '安恒',
  wenting: '文亭',
  hanteyun: '瀚特云',
};

export function normalizeUpstreamBrand(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const fromRegistry = normalizeVendorName(trimmed);
  if (fromRegistry) return fromRegistry;
  const fromExtra = EXTRA_BRAND_ALIASES[trimmed] || EXTRA_BRAND_ALIASES[trimmed.toLowerCase()];
  if (fromExtra) return fromExtra;
  return trimmed;
}

/* ============================================================================
 * 公共安全计算与请求工具
 * ========================================================================== */

const inFlightBatchKeys = new Set<string>();

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部' && v !== 'all') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function isForbiddenError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b403\b/.test(msg) || /无权|权限不足|无操作权限|未开通/.test(msg);
}

function getErrMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : '服务暂不可用，已使用本地数据';
}

function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${rand}`;
}

export function safeRate(numerator: number, denominator: number, decimals = 0): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  const value = (Math.max(0, numerator) / denominator) * 100;
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(decimals));
}

export function toNullableNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return null;
}

export function toSafeNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return fallback;
}

function parseIsoDateMs(dateStr?: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.trim().split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]).getTime();
}

export function resolveDaysToExpiry(
  row: Pick<HubRow, 'daysToExpiry' | 'expiryDate' | 'date'>,
  referenceDateStr?: string
): number {
  if (typeof row.daysToExpiry === 'number' && Number.isFinite(row.daysToExpiry)) {
    return row.daysToExpiry;
  }
  const endMs = parseIsoDateMs(row.expiryDate || row.date);
  const refMs = parseIsoDateMs(referenceDateStr || getTodayStr());
  if (endMs === null || refMs === null) return 45;
  return Math.round((endMs - refMs) / 86400000);
}

export function classifyExpiryBucket(days: number): RenewalExpiryBucket {
  if (days < 0) return '已过保';
  if (days <= 30) return '30天内';
  if (days <= 60) return '60天内';
  if (days <= 90) return '90天内';
  return '90天以上';
}

/* ============================================================================
 * 一、存量维保续费三栏工作台数据结构与 API
 * ========================================================================== */

export interface ListRenewalBoardParams {
  expiryFilter?: RenewalExpiryFilter;
  expiryWindow?: RenewalExpiryWindow;
  brand?: string;
  owner?: string;
  keyword?: string;
  pool?: RenewalPoolKey | '全部';
  channelId?: string;
  channelLevel?: string;
  origContractNo?: string;
  vendorOrderNo?: string;
  snCode?: string;
  isOrphan?: 'all' | 'yes' | 'no';
  renewedLastYear?: 'all' | 'yes' | 'no';
}

export interface RenewalItemView {
  customerId?: string;
  renewalContractCode?: string;
  row: HubRow;
  id: string;
  code: string;
  title: string;
  customer: string;
  owner: string;
  pool: RenewalPoolKey;
  brand: string;
  amount: number;
  amountMasked?: boolean;
  lastYearPremium: number;
  retentionDeltaPct: number | null;
  renewCount: number;
  progress: number;
  expiryDate: string;
  daysToExpiry: number;
  expiryBucket: RenewalExpiryBucket;
  snCode: string;
  originalContractCode: string;
  originalContractName: string;
  matchedAsset: CustomerAssetItem | null;
  renewalChecks: boolean[];
  checksDone: number;
  isWon: boolean;
  extra: string;
  // D07 代理商续费（服务营销）扩展维度
  channelId: string;
  channelName: string;
  channelLevel: string;
  channelStage: string;
  origContractNo: string;
  vendorOrderNo: string;
  productLine: string;
  serviceSpecialistName: string;
  isOrphanCustomer: boolean;
  renewedLastYear: boolean;
  renewalCount: number;
  useYears: number;
  autoStage: RenewalAutoStage;
  stagePct: RenewalStagePct;
  subSteps: RenewalSubSteps;
  coverageCount: number;
  mailNotifiedAt: string;
  isPublicSea: boolean;
  staleDays: number;
  serviceCount: number;
  lostType?: string;
  lostContactName?: string;
  lostRemark?: string;
  lastFollowAt: string;
}

export interface RenewalPoolSummary {
  key: RenewalPoolKey;
  items: RenewalItemView[];
  count: number;
  amount: number;
  sharePct: number;
  urgentCount: number;
}

export interface RenewalBoardMetrics {
  totalCount: number;
  totalAmount: number;
  lastYearAmount: number;
  retainRatePct: number;
  amountMasked?: boolean;
  urgentCount: number;
  expiredCount: number;
  within30Count: number;
  verifiedCount: number;
  wonCount: number;
  unclaimedExpiringAssetsCount: number;
}

export interface RenewalExpiryCounts {
  all: number;
  expired: number;
  within30: number;
  within60: number;
  within90: number;
}

export interface RenewalBoardData {
  items: RenewalItemView[];
  pools: Record<RenewalPoolKey, RenewalPoolSummary>;
  expiryCounts: RenewalExpiryCounts;
  metrics: RenewalBoardMetrics;
  brands: string[];
  owners: string[];
}

export interface RenewalBoardFallbackContext {
  renewRows?: HubRow[];
  assets?: CustomerAssetItem[];
  salesContracts?: HubRow[];
  referenceDateStr?: string;
}

export interface UpdateRenewalPayload {
  status?: RenewalPoolKey;
  progress?: number;
  renewalChecks?: boolean[];
  extra?: string;
  amount?: number;
  expiryDate?: string;
  snCode?: string;
  linkedContractCode?: string;
}

export interface UpdateRenewalResult {
  id: string;
  patch: UpdateRenewalPayload;
  updatedAt: string;
}

export interface ScanExpiringRenewalsResult {
  createdCount: number;
  scannedAt: string;
}

export interface ConfirmRenewalWinResult {
  id: string;
  contractCode?: string;
  confirmedAt: string;
  winStatus?: RenewalPoolKey;
  stage?: string;
  progress?: number;
}

function normalizeRenewalPool(status?: string): RenewalPoolKey {
  if (status === '必签' || status === '可控' || status === '参与') return status;
  return '可控';
}

function enrichRenewalRow(
  row: HubRow & { customerId?: string; renewalContractCode?: string },
  assets: CustomerAssetItem[],
  salesContracts: HubRow[],
  referenceDateStr?: string
): RenewalItemView {
  const snTrim = (row.snCode || '').trim();
  const matchedAsset =
    (snTrim
      ? assets.find(
          (a) =>
            a.snCode.toLowerCase() === snTrim.toLowerCase() ||
            a.gatewayId.toLowerCase() === snTrim.toLowerCase()
        )
      : undefined) ||
    assets.find(
      (a) =>
        a.customerName === row.customer &&
        normalizeUpstreamBrand(a.brand) === normalizeUpstreamBrand(row.brand)
    ) ||
    null;

  const matchedContract =
    (row.linkedContractCode
      ? salesContracts.find((sc) => sc.code === row.linkedContractCode)
      : undefined) ||
    (matchedAsset?.contractCode
      ? salesContracts.find((sc) => sc.code === matchedAsset.contractCode)
      : undefined) ||
    salesContracts.find(
      (sc) =>
        sc.customer === row.customer &&
        normalizeUpstreamBrand(sc.brand) === normalizeUpstreamBrand(row.brand)
    ) ||
    null;

  const brand = normalizeUpstreamBrand(row.brand || matchedAsset?.brand || matchedContract?.brand || '深信服');
  const rawAmount = (row as { amount?: number | null }).amount;
  const amountMasked = rawAmount === null;
  const amount = typeof rawAmount === 'number' && Number.isFinite(rawAmount) ? rawAmount : 0;
  const lastYearPremium =
    !amountMasked && Number.isFinite(row.lastYearPremium) && (row.lastYearPremium || 0) > 0
      ? Number(row.lastYearPremium)
      : 0;
  const retentionDeltaPct =
    !amountMasked && lastYearPremium > 0 && amount > 0
      ? Number((((amount - lastYearPremium) / lastYearPremium) * 100).toFixed(1))
      : null;

  const daysToExpiry = resolveDaysToExpiry(row, referenceDateStr);
  const expiryBucket = classifyExpiryBucket(daysToExpiry);
  const renewalChecks = Array.isArray(row.renewalChecks)
    ? [Boolean(row.renewalChecks[0]), Boolean(row.renewalChecks[1])]
    : [false, false];
  const checksDone = renewalChecks.filter(Boolean).length;
  const progress = Number.isFinite(row.progress) ? Number(row.progress) : 50;
  const origContractCode =
    row.linkedContractCode || matchedAsset?.contractCode || matchedContract?.code || '';
  const snFinal = snTrim || matchedAsset?.snCode || '';
  const d07 = resolveRenewalD07State(row, brand, origContractCode, progress, daysToExpiry);

  return {
    row,
    customerId: row.customerId,
    renewalContractCode: row.renewalContractCode || undefined,
    id: row.id,
    code: row.code,
    title: row.title,
    customer: row.customer,
    owner: d07.ownerOverride || row.owner,
    pool: normalizeRenewalPool(row.status),
    brand,
    amount,
    amountMasked,
    lastYearPremium,
    retentionDeltaPct,
    renewCount: row.renewCount || 1,
    progress: d07.autoStage === '合同签约' ? 100 : d07.autoStage === '输单' ? 0 : Math.max(progress, d07.stagePct),
    expiryDate: row.expiryDate || matchedAsset?.serviceEnd || row.date,
    daysToExpiry,
    expiryBucket,
    snCode: snFinal,
    originalContractCode: origContractCode || d07.origContractNo,
    originalContractName: matchedAsset?.contractName || matchedContract?.title || '',
    matchedAsset,
    renewalChecks,
    checksDone,
    isWon: progress >= 100 || d07.autoStage === '合同签约',
    extra: row.extra || '',
    channelId: d07.channelId,
    channelName: d07.channelName,
    channelLevel: d07.channelLevel,
    channelStage: d07.channelStage,
    origContractNo: origContractCode || d07.origContractNo,
    vendorOrderNo: d07.vendorOrderNo,
    productLine: d07.productLine,
    serviceSpecialistName: d07.serviceSpecialistName,
    isOrphanCustomer: d07.isOrphanCustomer,
    renewedLastYear: d07.renewedLastYear,
    renewalCount: row.renewCount || d07.renewalCount,
    useYears: d07.useYears,
    autoStage: d07.autoStage,
    stagePct: d07.stagePct,
    subSteps: d07.subSteps,
    coverageCount: d07.coverageCount,
    mailNotifiedAt: d07.mailNotifiedAt,
    isPublicSea: d07.isPublicSea,
    staleDays: d07.staleDays,
    serviceCount: d07.serviceCount,
    lostType: d07.lostType,
    lostContactName: d07.lostContactName,
    lostRemark: d07.lostRemark,
    lastFollowAt: d07.lastFollowAt,
  };
}

function countUnclaimedExpiringAssets(
  renewRows: HubRow[],
  assets: CustomerAssetItem[],
  referenceDateStr = '2026-12-24'
): number {
  const refMs = parseIsoDateMs(referenceDateStr) ?? Date.now();
  let count = 0;
  for (const asset of assets) {
    const endMs = parseIsoDateMs(asset.serviceEnd);
    if (endMs === null) continue;
    const diffDays = Math.round((endMs - refMs) / 86400000);
    if (diffDays > 90) continue;
    const exists = renewRows.some(
      (r) =>
        (r.snCode && r.snCode.toLowerCase() === asset.snCode.toLowerCase()) ||
        (r.customer === asset.customerName && r.title.includes(asset.productName.slice(0, 6)))
    );
    if (!exists) count += 1;
  }
  return count;
}

export function buildRenewalBoardSnapshot(
  params: ListRenewalBoardParams = {},
  context: RenewalBoardFallbackContext = {}
): RenewalBoardData {
  const renewRows = context.renewRows ?? INITIAL_HUB_DATA.renewProject;
  const assets = context.assets ?? INITIAL_CUSTOMER_ASSETS;
  const salesContracts = context.salesContracts ?? INITIAL_HUB_DATA.salesContracts;

  const enrichedAll = renewRows.map((row) =>
    enrichRenewalRow(row, assets, salesContracts, context.referenceDateStr)
  );

  const brands = Array.from(new Set(enrichedAll.map((item) => item.brand).filter(Boolean)));
  const owners = Array.from(new Set(enrichedAll.map((item) => item.owner).filter(Boolean)));

  const kw = (params.keyword || '').trim().toLowerCase();
  const targetBrand =
    params.brand && params.brand !== '全部' ? normalizeUpstreamBrand(params.brand) : '';

  // 先按关键词 / 品牌 / 负责人筛选，用于计算各到期时间窗实时计数
  const baseFiltered = enrichedAll.filter((item) => {
    if (targetBrand && item.brand !== targetBrand) return false;
    if (params.owner && params.owner !== '全部' && item.owner !== params.owner) return false;
    if (params.pool && params.pool !== '全部' && item.pool !== params.pool) return false;
    if (kw) {
      const hay = [
        item.title,
        item.customer,
        item.code,
        item.snCode,
        item.originalContractCode,
        item.originalContractName,
        item.brand,
        item.owner,
        item.matchedAsset?.productName || '',
        item.matchedAsset?.spec || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  const expiryCounts: RenewalExpiryCounts = {
    all: baseFiltered.length,
    expired: baseFiltered.filter((i) => i.daysToExpiry < 0).length,
    within30: baseFiltered.filter((i) => i.daysToExpiry >= 0 && i.daysToExpiry <= 30).length,
    within60: baseFiltered.filter((i) => i.daysToExpiry >= 0 && i.daysToExpiry <= 60).length,
    within90: baseFiltered.filter((i) => i.daysToExpiry >= 0 && i.daysToExpiry <= 90).length,
  };

  const items = baseFiltered
    .filter((item) => {
      const f = params.expiryFilter || '全部';
      if (f === '已过保') return item.daysToExpiry < 0;
      if (f === '30天内') return item.daysToExpiry >= 0 && item.daysToExpiry <= 30;
      if (f === '60天内') return item.daysToExpiry >= 0 && item.daysToExpiry <= 60;
      if (f === '90天内') return item.daysToExpiry >= 0 && item.daysToExpiry <= 90;
      return true;
    })
    .sort((a, b) => a.daysToExpiry - b.daysToExpiry);

  const totalAmount = items.reduce((sum, i) => sum + i.amount, 0);
  const lastYearAmount = items.every((i) => i.lastYearPremium > 0)
    ? items.reduce((sum, i) => sum + i.lastYearPremium, 0)
    : 0;
  const amountMasked = items.some((i) => i.amountMasked);
  const retainRatePct =
    !amountMasked && lastYearAmount > 0 ? Math.round((totalAmount / lastYearAmount) * 100) : 0;
  const expiredCount = items.filter((i) => i.daysToExpiry < 0).length;
  const within30Count = items.filter((i) => i.daysToExpiry >= 0 && i.daysToExpiry <= 30).length;
  const urgentCount = expiredCount + within30Count;
  const verifiedCount = items.filter((i) => i.checksDone === 2).length;
  const wonCount = items.filter((i) => i.isWon).length;

  const buildPool = (key: RenewalPoolKey): RenewalPoolSummary => {
    const poolItems = items.filter((i) => i.pool === key);
    const poolAmount = poolItems.reduce((sum, i) => sum + i.amount, 0);
    return {
      key,
      items: poolItems,
      count: poolItems.length,
      amount: poolAmount,
      sharePct: amountMasked ? 0 : safeRate(poolAmount, totalAmount, 0),
      urgentCount: poolItems.filter((i) => i.daysToExpiry <= 30).length,
    };
  };

  return {
    items,
    pools: {
      必签: buildPool('必签'),
      可控: buildPool('可控'),
      参与: buildPool('参与'),
    },
    expiryCounts,
    metrics: {
      totalCount: items.length,
      totalAmount,
      lastYearAmount,
      retainRatePct,
      amountMasked,
      urgentCount,
      expiredCount,
      within30Count,
      verifiedCount,
      wonCount,
      unclaimedExpiringAssetsCount: countUnclaimedExpiringAssets(
        renewRows,
        assets,
        context.referenceDateStr
      ),
    },
    brands,
    owners,
  };
}

export function createEmptyRenewalBoardData(): RenewalBoardData {
  const emptyPool = (key: RenewalPoolKey): RenewalPoolSummary => ({
    key,
    items: [],
    count: 0,
    amount: 0,
    sharePct: 0,
    urgentCount: 0,
  });
  return {
    items: [],
    pools: {
      必签: emptyPool('必签'),
      可控: emptyPool('可控'),
      参与: emptyPool('参与'),
    },
    expiryCounts: {
      all: 0,
      expired: 0,
      within30: 0,
      within60: 0,
      within90: 0,
    },
    metrics: {
      totalCount: 0,
      totalAmount: 0,
      lastYearAmount: 0,
      retainRatePct: 0,
      amountMasked: false,
      urgentCount: 0,
      expiredCount: 0,
      within30Count: 0,
      verifiedCount: 0,
      wonCount: 0,
      unclaimedExpiringAssetsCount: 0,
    },
    brands: [],
    owners: [],
  };
}

/**
 * 查询续费三栏看板（支持到期预警快筛、原合同与 SN 追溯）
 * GET /api/v1/operations/renewals/board
 */
export async function listRenewalBoard(
  params: ListRenewalBoardParams = {},
  fallbackContext: RenewalBoardFallbackContext = {},
  signal?: AbortSignal
): Promise<OperationApiResult<RenewalBoardData>> {
  const local = () => buildRenewalBoardSnapshot(params, fallbackContext);

  if (API_MODE !== 'remote') {
    return { data: local(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      expiryFilter: params.expiryFilter,
      brand: params.brand ? normalizeUpstreamBrand(params.brand) : undefined,
      owner: params.owner,
      pool: params.pool,
      keyword: params.keyword?.trim(),
    });
    type RemoteRenewalBoardEnvelope = {
      items?: HubRow[];
      expiryCounts?: Partial<RenewalExpiryCounts>;
      brands?: string[];
      owners?: string[];
      amountMasked?: boolean;
      pools?: RenewalBoardData['pools'];
    };
    const res = await request<RenewalBoardData | RemoteRenewalBoardEnvelope | HubRow[]>(
      `${OPERATION_API_ENDPOINTS.renewalBoard}${qs}`,
      { method: 'GET', signal }
    );
    if (Array.isArray(res.data)) {
      return {
        data: buildRenewalBoardSnapshot(params, { assets: [], salesContracts: [], renewRows: res.data }),
        source: 'remote',
      };
    }
    if (res.data && 'pools' in res.data && res.data.pools && Array.isArray(res.data.items)) {
      return { data: res.data as RenewalBoardData, source: 'remote' };
    }
    if (res.data && Array.isArray(res.data.items)) {
      const env = res.data as RemoteRenewalBoardEnvelope;
      const snap = buildRenewalBoardSnapshot(
        {},
        { assets: [], salesContracts: [], renewRows: env.items || [] }
      );
      const masked = Boolean(env.amountMasked) || Boolean(snap.metrics.amountMasked);
      return {
        data: {
          ...snap,
          items: masked ? snap.items.map((item) => ({ ...item, amountMasked: true })) : snap.items,
          expiryCounts: env.expiryCounts
            ? {
                all: toSafeNumber(env.expiryCounts.all, snap.expiryCounts.all),
                expired: toSafeNumber(env.expiryCounts.expired, snap.expiryCounts.expired),
                within30: toSafeNumber(env.expiryCounts.within30, snap.expiryCounts.within30),
                within60: toSafeNumber(env.expiryCounts.within60, snap.expiryCounts.within60),
                within90: toSafeNumber(env.expiryCounts.within90, snap.expiryCounts.within90),
              }
            : snap.expiryCounts,
          brands:
            Array.isArray(env.brands) && env.brands.length > 0
              ? Array.from(new Set(env.brands.map((b) => normalizeUpstreamBrand(b)).filter(Boolean)))
              : snap.brands,
          owners:
            Array.isArray(env.owners) && env.owners.length > 0 ? env.owners : snap.owners,
          metrics: {
            ...snap.metrics,
            amountMasked: masked,
          },
        },
        source: 'remote',
      };
    }
    return { data: local(), source: 'fallback', fallbackReason: '返回数据结构不完整' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    if (isForbiddenError(err)) {
      return {
        data: createEmptyRenewalBoardData(),
        source: 'forbidden',
        forbidden: true,
        fallbackReason: '请联系管理员开通续费管理查看权限',
      };
    }
    return { data: local(), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 更新续费项目的赢单池归属、进度阶段、核验状态或备注
 * PATCH /api/v1/operations/renewals/:id
 */
export async function updateRenewalPoolOrStage(
  id: string,
  payload: UpdateRenewalPayload
): Promise<OperationApiResult<UpdateRenewalResult>> {
  const localResult: UpdateRenewalResult = {
    id,
    patch: payload,
    updatedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<UpdateRenewalResult>(OPERATION_API_ENDPOINTS.renewalById(id), {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (res.data?.id !== id || !res.data.updatedAt) throw new Error('未收到有效的保存结果');
    return { data: res.data, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 触发扫描 90 天内到期在保设备并幂等生成续费商机
 * POST /api/v1/operations/renewals/scan-expiring
 */
export async function scanExpiringRenewals(
  fallbackContext: RenewalBoardFallbackContext = {}
): Promise<OperationApiResult<ScanExpiringRenewalsResult>> {
  const renewRows = fallbackContext.renewRows ?? INITIAL_HUB_DATA.renewProject;
  const assets = fallbackContext.assets ?? INITIAL_CUSTOMER_ASSETS;
  const localResult: ScanExpiringRenewalsResult = {
    createdCount: countUnclaimedExpiringAssets(renewRows, assets, fallbackContext.referenceDateStr),
    scannedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<ScanExpiringRenewalsResult>(
      OPERATION_API_ENDPOINTS.scanExpiringRenewals,
      { method: 'POST' }
    );
    if (!Number.isInteger(res.data?.createdCount) || res.data.createdCount < 0) throw new Error('未收到有效的保存结果');
    return { data: res.data, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 续费核验赢单并转续约合同
 * POST /api/v1/operations/renewals/:id/confirm-win
 */
export async function confirmRenewalWinApi(
  id: string,
  payload?: { renewalChecks?: boolean[]; amount?: number }
): Promise<OperationApiResult<ConfirmRenewalWinResult>> {
  const localResult: ConfirmRenewalWinResult = {
    id,
    confirmedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<ConfirmRenewalWinResult>(
      OPERATION_API_ENDPOINTS.confirmRenewalWin(id),
      {
        method: 'POST',
        body: JSON.stringify({
          ...(payload || {}),
          idempotencyKey: generateIdempotencyKey(`rn-win-${id}`),
        }),
      }
    );
    if (res.data?.id !== id || res.data.progress !== 100) throw new Error('未收到有效的保存结果');
    return { data: res.data, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/* ============================================================================
 * 二、20 家上游原厂实时销量矩阵与批量转化 API
 * ========================================================================== */

export interface VendorMatrixQueryParams {
  sortBy?: VendorMatrixSortKey;
  page?: 0 | 1;
  selectedBrand?: string;
  sourceType?: 'all' | BrandDetailSourceType;
  keyword?: string;
}

export interface UpstreamVendorMatrixItem {
  brand: UpstreamVendorName;
  vendorCode?: string;
  sortOrder?: number;
  tierTargetAmount?: number | null;
  requiredCertsCount?: number;
  contractAmountWan: number | null;
  contractCount: number;
  pipelineAmountWan: number | null;
  pipelineCount: number;
  customerCount: number;
  assetCount: number;
  expiringAssetCount: number;
}

export interface BrandCustomerDetailItem {
  id: string;
  code: string;
  brand: string;
  customer: string;
  title: string;
  owner: string;
  amount: number | null;
  qty?: number;
  spec?: string;
  snCode?: string;
  contractCode?: string;
  status: string;
  date: string;
  sourceType: BrandDetailSourceType;
  sourceLabel: string;
}

export interface UpstreamVendorMatrixSummary {
  totalVendors: number;
  activeVendors: number;
  totalContractWan: number | null;
  totalPipelineWan: number | null;
  totalCustomers: number;
  totalAssetQty: number;
  expiringAssetCount: number;
}

export interface BrandDetailSourceCounts {
  all: number;
  contract: number;
  asset: number;
  productOp: number;
}

export interface UpstreamVendorMatrixData {
  vendors: UpstreamVendorMatrixItem[];
  pageVendors: UpstreamVendorMatrixItem[];
  detailRows: BrandCustomerDetailItem[];
  sourceCounts: BrandDetailSourceCounts;
  summary: UpstreamVendorMatrixSummary;
}

export interface VendorMatrixFallbackContext {
  salesContracts?: HubRow[];
  projects?: ProjectRecord[];
  productOps?: HubRow[];
  assets?: CustomerAssetItem[];
  customers?: CustomerRecord[];
}

export interface BatchConvertTargetItem {
  id: string;
  code: string;
  brand: string;
  customer: string;
  title: string;
  owner: string;
  snCode?: string;
  sourceType?: BrandDetailSourceType;
}

export interface BatchConvertBrandCustomersPayload {
  operatorId?: string;
  actionType: BrandBatchActionType;
  items: BatchConvertTargetItem[];
  operator?: string;
  idempotencyKey?: string;
}

export interface BatchConvertBrandCustomersResult {
  actionType: BrandBatchActionType;
  processedCount: number;
  createdIds: string[];
  duplicateInFlight?: boolean;
  message: string;
}

/**
 * 100% 基于实时生效合同、在途商机、品牌跟进与在保设备聚合 20 家原厂矩阵（零虚构基数）
 */
export function buildUpstreamVendorMatrixSnapshot(
  params: VendorMatrixQueryParams = {},
  context: VendorMatrixFallbackContext = {}
): UpstreamVendorMatrixData {
  const salesContracts = context.salesContracts ?? INITIAL_HUB_DATA.salesContracts;
  const projects = context.projects ?? INITIAL_PROJECTS;
  const productOps = context.productOps ?? INITIAL_HUB_DATA.productOp;
  const assets = context.assets ?? INITIAL_CUSTOMER_ASSETS;
  const customers = context.customers ?? INITIAL_CUSTOMERS;

  const customerOwnerMap = new Map<string, string>();
  customers.forEach((c) => {
    customerOwnerMap.set(c.name, c.salesOwner);
  });

  const sortBy: VendorMatrixSortKey = params.sortBy || 'contract';
  const page: 0 | 1 = params.page === 1 ? 1 : 0;

  const allDistinctCustomers = new Set<string>();

  const vendors: UpstreamVendorMatrixItem[] = ALL_UPSTREAM_VENDORS.map((brand) => {
    const liveContracts = salesContracts.filter(
      (sc) => normalizeUpstreamBrand(sc.brand) === brand
    );
    const liveProjects = projects.filter(
      (p) => normalizeUpstreamBrand(p.brand) === brand
    );
    const activeProjects = liveProjects.filter((p) => p.projectStatus === '跟单中');
    const liveOps = productOps.filter(
      (po) => normalizeUpstreamBrand(po.brand) === brand
    );
    const liveAssets = assets.filter(
      (a) => normalizeUpstreamBrand(a.brand) === brand
    );

    const cusSet = new Set<string>();
    liveContracts.forEach((sc) => {
      cusSet.add(sc.customer);
      allDistinctCustomers.add(sc.customer);
    });
    liveProjects.forEach((p) => {
      cusSet.add(p.customerName);
      allDistinctCustomers.add(p.customerName);
    });
    liveOps.forEach((po) => {
      cusSet.add(po.customer);
      allDistinctCustomers.add(po.customer);
    });
    liveAssets.forEach((a) => {
      cusSet.add(a.customerName);
      allDistinctCustomers.add(a.customerName);
    });

    const contractAmtWan = liveContracts.reduce((s, r) => s + (r.amount || 0) / 10000, 0);
    const pipelineAmtWan =
      activeProjects.reduce((s, r) => s + (r.expectedAmount || 0) / 10000, 0) +
      liveOps.reduce((s, r) => s + (r.amount || 0) / 10000, 0);
    const assetCount = liveAssets.reduce((s, a) => s + Math.max(0, a.qty || 0), 0);
    const expiringAssetCount = liveAssets.filter((a) => a.status !== '在使用').length;

    return {
      brand,
      contractAmountWan: Number(contractAmtWan.toFixed(1)),
      contractCount: liveContracts.length,
      pipelineAmountWan: Number(pipelineAmtWan.toFixed(1)),
      pipelineCount: activeProjects.length + liveOps.length,
      customerCount: cusSet.size,
      assetCount,
      expiringAssetCount,
    };
  });

  vendors.sort((a, b) => {
    const aContract = a.contractAmountWan ?? 0;
    const bContract = b.contractAmountWan ?? 0;
    const aPipeline = a.pipelineAmountWan ?? 0;
    const bPipeline = b.pipelineAmountWan ?? 0;
    if (sortBy === 'customer') {
      return b.customerCount - a.customerCount || bContract - aContract;
    }
    if (sortBy === 'pipeline') {
      return bPipeline - aPipeline || bContract - aContract;
    }
    if (sortBy === 'asset') {
      return b.assetCount - a.assetCount || bContract - aContract;
    }
    return bContract - aContract || bPipeline - aPipeline || b.assetCount - a.assetCount;
  });

  const pageVendors = vendors.slice(page * 10, page * 10 + 10);

  // 汇总下方客户 × 合同 × 设备明细
  const mergedDetails: BrandCustomerDetailItem[] = [
    ...salesContracts.map((sc): BrandCustomerDetailItem => ({
      id: `sc-${sc.id}`,
      code: sc.code,
      brand: normalizeUpstreamBrand(sc.brand) || '深信服',
      customer: sc.customer,
      title: sc.title,
      owner: sc.owner,
      amount: sc.amount || 0,
      contractCode: sc.code,
      status: sc.status === '已完成' ? '已签完成' : '履约中',
      date: sc.date,
      sourceType: 'contract',
      sourceLabel: '生效合同',
    })),
    ...assets.map((asset): BrandCustomerDetailItem => ({
      id: `ast-${asset.id}`,
      code: asset.contractCode || asset.snCode,
      brand: normalizeUpstreamBrand(asset.brand) || '深信服',
      customer: asset.customerName,
      title: `${asset.productName}${asset.spec ? ` · ${asset.spec}` : ''}`,
      owner: customerOwnerMap.get(asset.customerName) || '吴思琪',
      amount: 0,
      qty: asset.qty,
      spec: asset.spec,
      snCode: asset.snCode,
      contractCode: asset.contractCode,
      status: asset.status,
      date: asset.serviceEnd,
      sourceType: 'asset',
      sourceLabel: '在保设备',
    })),
    ...productOps.map((po): BrandCustomerDetailItem => ({
      id: `po-${po.id}`,
      code: po.code,
      brand: normalizeUpstreamBrand(po.brand) || '深信服',
      customer: po.customer,
      title: po.title,
      owner: po.owner,
      amount: po.amount || 0,
      status: po.status,
      date: po.date,
      sourceType: 'productOp',
      sourceLabel: '生态跟进',
    })),
  ];

  const normalizedSelected =
    params.selectedBrand && params.selectedBrand !== '全部'
      ? normalizeUpstreamBrand(params.selectedBrand)
      : '全部';
  const kw = (params.keyword || '').trim().toLowerCase();

  const brandAndKwFiltered = mergedDetails.filter((row) => {
    if (normalizedSelected !== '全部' && row.brand !== normalizedSelected) return false;
    if (kw) {
      const hay = [
        row.customer,
        row.title,
        row.brand,
        row.code,
        row.snCode || '',
        row.contractCode || '',
        row.spec || '',
        row.owner,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  const sourceCounts: BrandDetailSourceCounts = {
    all: brandAndKwFiltered.length,
    contract: brandAndKwFiltered.filter((r) => r.sourceType === 'contract').length,
    asset: brandAndKwFiltered.filter((r) => r.sourceType === 'asset').length,
    productOp: brandAndKwFiltered.filter((r) => r.sourceType === 'productOp').length,
  };

  const detailRows =
    params.sourceType && params.sourceType !== 'all'
      ? brandAndKwFiltered.filter((r) => r.sourceType === params.sourceType)
      : brandAndKwFiltered;

  const summary: UpstreamVendorMatrixSummary = {
    totalVendors: vendors.length,
    activeVendors: vendors.filter(
      (v) =>
        (v.contractAmountWan ?? 0) > 0 ||
        (v.pipelineAmountWan ?? 0) > 0 ||
        v.contractCount > 0 ||
        v.pipelineCount > 0 ||
        v.assetCount > 0
    ).length,
    totalContractWan: Number(
      vendors.reduce((sum, v) => sum + (v.contractAmountWan ?? 0), 0).toFixed(1)
    ),
    totalPipelineWan: Number(
      vendors.reduce((sum, v) => sum + (v.pipelineAmountWan ?? 0), 0).toFixed(1)
    ),
    totalCustomers: allDistinctCustomers.size,
    totalAssetQty: vendors.reduce((sum, v) => sum + v.assetCount, 0),
    expiringAssetCount: vendors.reduce((sum, v) => sum + v.expiringAssetCount, 0),
  };

  return {
    vendors,
    pageVendors,
    detailRows,
    sourceCounts,
    summary,
  };
}

/**
 * 查询 20 家上游原厂实时销量矩阵及客户设备明细
 * GET /api/v1/operations/vendor-matrix
 */
export async function getUpstreamVendorMatrix(
  params: VendorMatrixQueryParams = {},
  fallbackContext: VendorMatrixFallbackContext = {},
  signal?: AbortSignal
): Promise<OperationApiResult<UpstreamVendorMatrixData>> {
  const local = () => buildUpstreamVendorMatrixSnapshot(params, fallbackContext);

  if (API_MODE !== 'remote') {
    return { data: local(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      sortBy: params.sortBy,
      page: params.page !== undefined ? params.page + 1 : undefined,
      brand:
        params.selectedBrand && params.selectedBrand !== '全部'
          ? normalizeUpstreamBrand(params.selectedBrand)
          : undefined,
      sourceType: params.sourceType,
      keyword: params.keyword?.trim(),
    });
    const res = await request<UpstreamVendorMatrixData>(
      `${OPERATION_API_ENDPOINTS.vendorMatrix}${qs}`,
      { method: 'GET', signal }
    );
    if (res.data && Array.isArray(res.data.vendors) && Array.isArray(res.data.detailRows)) {
      const normalizeVendor = (v: UpstreamVendorMatrixItem): UpstreamVendorMatrixItem => ({
        ...v,
        brand: (normalizeUpstreamBrand(v.brand) || v.brand) as UpstreamVendorName,
        contractAmountWan: toNullableNumber(v.contractAmountWan),
        pipelineAmountWan: toNullableNumber(v.pipelineAmountWan),
        tierTargetAmount: toNullableNumber(v.tierTargetAmount),
        requiredCertsCount: toSafeNumber(v.requiredCertsCount, 0),
        contractCount: toSafeNumber(v.contractCount, 0),
        pipelineCount: toSafeNumber(v.pipelineCount, 0),
        customerCount: toSafeNumber(v.customerCount, 0),
        assetCount: toSafeNumber(v.assetCount, 0),
        expiringAssetCount: toSafeNumber(v.expiringAssetCount, 0),
      });
      const normalizedVendors = res.data.vendors.map(normalizeVendor);
      const pageIdx = params.page === 1 ? 1 : 0;
      const rawSummary = (res.data.summary || {}) as Partial<UpstreamVendorMatrixSummary>;
      const rawCounts = (res.data.sourceCounts || {}) as Partial<BrandDetailSourceCounts>;
      return {
        data: {
          vendors: normalizedVendors,
          pageVendors:
            res.data.pageVendors && res.data.pageVendors.length > 0
              ? res.data.pageVendors.map(normalizeVendor)
              : normalizedVendors.slice(pageIdx * 10, pageIdx * 10 + 10),
          detailRows: res.data.detailRows.map((d) => ({
            ...d,
            brand: normalizeUpstreamBrand(d.brand) || d.brand,
            amount: toNullableNumber(d.amount),
            qty: d.qty !== undefined ? toSafeNumber(d.qty, 0) : undefined,
            owner: d.owner || '—',
            date: d.date || '',
            status: d.status || '',
            sourceType:
              d.sourceType === 'contract' || d.sourceType === 'asset' || d.sourceType === 'productOp'
                ? d.sourceType
                : 'asset',
            sourceLabel:
              d.sourceLabel ||
              (d.sourceType === 'contract'
                ? '生效合同'
                : d.sourceType === 'productOp'
                ? '生态跟进'
                : '在保设备'),
          })),
          sourceCounts: {
            all: toSafeNumber(rawCounts.all, res.data.detailRows.length),
            contract: toSafeNumber(rawCounts.contract, 0),
            asset: toSafeNumber(rawCounts.asset, 0),
            productOp: toSafeNumber(rawCounts.productOp, 0),
          },
          summary: {
            totalVendors: toSafeNumber(rawSummary.totalVendors, normalizedVendors.length),
            activeVendors: toSafeNumber(rawSummary.activeVendors, 0),
            totalContractWan: toNullableNumber(rawSummary.totalContractWan),
            totalPipelineWan: toNullableNumber(rawSummary.totalPipelineWan),
            totalCustomers: toSafeNumber(rawSummary.totalCustomers, 0),
            totalAssetQty: toSafeNumber(rawSummary.totalAssetQty, 0),
            expiringAssetCount: toSafeNumber(rawSummary.expiringAssetCount, 0),
          },
        },
        source: 'remote',
      };
    }
    return { data: local(), source: 'fallback', fallbackReason: '返回数据结构不完整' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local(), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 批量对原厂客户/设备明细执行「转销售线索 / 转客户运营 / 派 400 巡检」
 * POST /api/v1/operations/brand-actions
 */
export async function batchConvertBrandCustomers(
  payload: BatchConvertBrandCustomersPayload
): Promise<OperationApiResult<BatchConvertBrandCustomersResult>> {
  const normalizedItems = payload.items.map((item) => ({
    ...item,
    brand: normalizeUpstreamBrand(item.brand) || item.brand,
  }));

  const dedupKey = JSON.stringify([payload.operatorId, payload.actionType,
    normalizedItems.map(i => [i.sourceType, i.id]).sort()]);
  const receipt = 'oa:brand-action:' + dedupKey;
  if (inFlightBatchKeys.has(dedupKey)) {
    return {
      data: {
        actionType: payload.actionType,
        processedCount: 0,
        createdIds: [],
        duplicateInFlight: true,
        message: '正在处理中，请勿重复提交',
      },
      source: API_MODE === 'remote' ? 'remote' : 'mock',
    };
  }

  inFlightBatchKeys.add(dedupKey);
  try {
    const actionLabelMap: Record<BrandBatchActionType, string> = {
      lead: `已生成 ${normalizedItems.length} 条销售线索`,
      operate: `已将 ${normalizedItems.length} 项客户转入经营跟进`,
      ticket: `已派发 ${normalizedItems.length} 张 400 巡检工单`,
    };

    const localResult: BatchConvertBrandCustomersResult = {
      actionType: payload.actionType,
      processedCount: normalizedItems.length,
      createdIds: normalizedItems.map((i) => `${payload.actionType}-${i.id}`),
      message: actionLabelMap[payload.actionType],
    };

    if (API_MODE !== 'remote') {
      return { data: localResult, source: 'mock' };
    }

    // Retain the operation identifier across a lost response, retry and reload.
    const requestId = payload.idempotencyKey || sessionStorage.getItem(receipt) ||
      generateIdempotencyKey(`brand-${payload.actionType}`);
    sessionStorage.setItem(receipt, requestId);
    try {
      const res = await request<BatchConvertBrandCustomersResult>(
        OPERATION_API_ENDPOINTS.brandActions,
        {
          method: 'POST',
          body: JSON.stringify({
            actionType: payload.actionType,
            items: normalizedItems,
            operator: payload.operator,
            idempotencyKey: requestId,
          }),
        }
      );
      if (res.data?.actionType !== payload.actionType ||
          !Array.isArray(res.data.createdIds) || res.data.createdIds.length !== normalizedItems.length ||
          res.data.processedCount !== normalizedItems.length) throw new Error('批量处理结果不完整');
      sessionStorage.removeItem(receipt);
      return { data: res.data, source: 'remote' };
    } catch (err) {
      return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
    }
  } finally {
    inFlightBatchKeys.delete(dedupKey);
  }
}

/* ============================================================================
 * 三、存量客户经营 5 阶段流转 API
 * ========================================================================== */

export interface ListCustomerOperationsParams {
  stage?: CustomerOpStage | '全部';
  owner?: string;
  brand?: string;
  keyword?: string;
}

export interface CustomerOperationItem {
  row: HubRow;
  id: string;
  code: string;
  title: string;
  customer: string;
  owner: string;
  brand: string;
  amount: number;
  stage: CustomerOpStage;
  progress: number;
  date: string;
  extra: string;
}

export interface CustomerOpStageStat {
  stage: CustomerOpStage;
  count: number;
  amount: number;
}

export interface CustomerOperationsData {
  items: CustomerOperationItem[];
  stageStats: CustomerOpStageStat[];
  totalAmount: number;
  wonAmount: number;
  conversionRatePct: number;
  amountMasked?: boolean;
}

const CUSTOMER_OP_STAGE_PROGRESS: Record<CustomerOpStage, number> = {
  机会分析: 25,
  机会验证: 50,
  机会跟进: 75,
  机会成交: 100,
  机会关闭: 0,
};

function normalizeCustomerOpStage(raw?: string): CustomerOpStage {
  if (raw === '机会丢单') return '机会关闭';
  if (raw && (CUSTOMER_OP_STAGES as readonly string[]).includes(raw)) {
    return raw as CustomerOpStage;
  }
  return '机会分析';
}

function mapRemoteCustomerOpRow(raw: Record<string, unknown>): { row: HubRow; masked: boolean } {
  const stage = normalizeCustomerOpStage(String(raw.status ?? raw.stage ?? ''));
  const brand = normalizeUpstreamBrand(String(raw.brand ?? raw.vendorBrand ?? ''));
  const rawAmt = 'amount' in raw ? raw.amount : raw.estimatedAmount;
  const masked = rawAmt === null;
  const amount = toNullableNumber(rawAmt);
  const rawDate = String(raw.date ?? raw.createdAt ?? '').slice(0, 10) || getTodayStr();
  const rawProgress = toNullableNumber(raw.progress);
  const progress = rawProgress !== null ? rawProgress : CUSTOMER_OP_STAGE_PROGRESS[stage];
  const extraRaw = typeof raw.extra === 'string' ? raw.extra.trim() : '';

  return {
    masked,
    row: {
      id: String(raw.id ?? ''),
      code: String(raw.code ?? raw.operationNo ?? ''),
      title: String(raw.title ?? ''),
      customer: String(raw.customer ?? raw.customerName ?? ''),
      owner: String(raw.owner ?? raw.ownerName ?? '—'),
      brand: brand || undefined,
      amount: amount ?? undefined,
      status: stage,
      progress,
      date: rawDate,
      extra: extraRaw || (brand ? `${brand} 存量经营` : ''),
    },
  };
}

function inferBrandFromRow(row: HubRow): string {
  if (row.brand) return normalizeUpstreamBrand(row.brand);
  const text = `${row.title} ${row.extra || ''}`;
  for (const vendor of ALL_UPSTREAM_VENDORS) {
    if (text.includes(vendor)) return vendor;
  }
  if (/ipg/i.test(text)) return 'IP-guard';
  if (/h3c/i.test(text)) return '华三';
  return '';
}

export function buildCustomerOperationsSnapshot(
  params: ListCustomerOperationsParams = {},
  rows: HubRow[] = INITIAL_HUB_DATA.customerOp,
  amountMasked = false
): CustomerOperationsData {
  const normalizedAll: CustomerOperationItem[] = rows.map((rawRow) => {
    const stage = normalizeCustomerOpStage(rawRow.status);
    const brand = inferBrandFromRow(rawRow);
    const progress =
      typeof rawRow.progress === 'number' && Number.isFinite(rawRow.progress)
        ? rawRow.progress
        : CUSTOMER_OP_STAGE_PROGRESS[stage];
    const amount = toSafeNumber(rawRow.amount, 0);
    const extra = rawRow.extra || (brand ? `${brand} 存量经营` : '');
    const row: HubRow = {
      ...rawRow,
      brand: brand || rawRow.brand,
      status: stage,
      progress,
      extra,
    };
    return {
      row,
      id: row.id,
      code: row.code,
      title: row.title,
      customer: row.customer,
      owner: row.owner,
      brand,
      amount,
      stage,
      progress,
      date: row.date,
      extra,
    };
  });

  const kw = (params.keyword || '').trim().toLowerCase();
  const targetBrand =
    params.brand && params.brand !== '全部' ? normalizeUpstreamBrand(params.brand) : '';

  const baseFiltered = normalizedAll.filter((item) => {
    if (params.owner && params.owner !== '全部' && item.owner !== params.owner) return false;
    if (targetBrand && item.brand !== targetBrand) return false;
    if (kw) {
      const hay = `${item.code} ${item.title} ${item.customer} ${item.owner} ${item.brand} ${item.extra}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  const stageStats: CustomerOpStageStat[] = CUSTOMER_OP_STAGES.map((stage) => {
    const matched = baseFiltered.filter((i) => i.stage === stage);
    return {
      stage,
      count: matched.length,
      amount: matched.reduce((s, i) => s + i.amount, 0),
    };
  });

  const items =
    params.stage && params.stage !== '全部'
      ? baseFiltered.filter((i) => i.stage === params.stage)
      : baseFiltered;

  const totalAmount = items.reduce((s, i) => s + i.amount, 0);
  const wonItems = baseFiltered.filter((i) => i.stage === '机会成交');
  const wonAmount = wonItems.reduce((s, i) => s + i.amount, 0);
  const conversionRatePct = safeRate(wonItems.length, baseFiltered.length, 0);

  return {
    items,
    stageStats,
    totalAmount,
    wonAmount,
    conversionRatePct,
    amountMasked,
  };
}

/**
 * 查询存量客户经营 5 阶段机会列表
 * GET /api/v1/operations/customer-operations
 */
export async function listCustomerOperations(
  params: ListCustomerOperationsParams = {},
  fallbackRows: HubRow[] = INITIAL_HUB_DATA.customerOp,
  signal?: AbortSignal
): Promise<OperationApiResult<CustomerOperationsData>> {
  const local = () => buildCustomerOperationsSnapshot(params, fallbackRows);

  if (API_MODE !== 'remote') {
    return { data: local(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      stage: params.stage,
      owner: params.owner,
      brand: params.brand ? normalizeUpstreamBrand(params.brand) : undefined,
      keyword: params.keyword?.trim(),
    });
    const res = await request<CustomerOperationsData | Record<string, unknown>[]>(
      `${OPERATION_API_ENDPOINTS.customerOperations}${qs}`,
      { method: 'GET', signal }
    );
    if (Array.isArray(res.data)) {
      const mapped = res.data.map((raw) => mapRemoteCustomerOpRow(raw));
      const anyMasked = mapped.some((m) => m.masked);
      return {
        data: buildCustomerOperationsSnapshot(
          params,
          mapped.map((m) => m.row),
          anyMasked
        ),
        source: 'remote',
      };
    }
    if (res.data && Array.isArray(res.data.items)) {
      return { data: res.data, source: 'remote' };
    }
    return { data: buildCustomerOperationsSnapshot(params, []), source: 'fallback', fallbackReason: '返回数据结构不完整' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: buildCustomerOperationsSnapshot(params, []), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 推进存量客户经营机会阶段
 * PATCH /api/v1/operations/customer-operations/:id/stage
 */
export async function updateCustomerOperationStage(
  id: string,
  payload: { stage: CustomerOpStage; progress?: number; note?: string }
): Promise<OperationApiResult<{ id: string; stage: CustomerOpStage; updatedAt: string }>> {
  const localResult = {
    id,
    stage: payload.stage,
    updatedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<{ id: string; stage: CustomerOpStage; updatedAt: string }>(
      OPERATION_API_ENDPOINTS.customerOperationStage(id),
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
    if (res.data?.id !== id || res.data.stage !== payload.stage || !res.data.updatedAt) {
      throw new Error('未收到阶段变更结果');
    }
    return { data: res.data, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/* ============================================================================
 * 四、D07 代理商过期续费（服务营销）：4阶段状态机、覆盖计次、邮件留痕、原合同与服务次数
 * ========================================================================== */

const D07_RENEWAL_STATE_KEY = 'zhonganoa_d07_renewal_state_v1';
const D07_RENEWAL_MAIL_KEY = 'zhonganoa_d07_renewal_mails_v1';
const D07_RENEWAL_FOLLOW_KEY = 'zhonganoa_d07_renewal_follows_v1';

interface RenewalD07PersistedPatch {
  autoStage?: RenewalAutoStage;
  stagePct?: RenewalStagePct;
  subSteps?: RenewalSubSteps;
  coverageCount?: number;
  mailNotifiedAt?: string;
  isPublicSea?: boolean;
  ownerOverride?: string;
  staleDays?: number;
  lastFollowAt?: string;
  lostType?: string;
  lostContactName?: string;
  lostRemark?: string;
}

export interface RenewalOriginalContractItem {
  id: string;
  origContractNo: string;
  contractType: string;
  brand: string;
  totalAmount: number;
  renewCount: number;
  serviceStart: string;
  serviceEnd: string;
  snCode: string;
  mergedFrom?: boolean;
}

export interface RenewalServiceRecordItem {
  id: string;
  docNo: string;
  serviceTime: string;
  customerName: string;
  handleMode: '远程' | '上门';
  serviceType: '故障处理' | '技术交流' | '设备巡检' | '测试支持';
  techLeadName: string;
  workHours: number;
  summary: string;
}

export interface RenewalFollowLogItem {
  id: string;
  date: string;
  operator: string;
  stage: string;
  content: string;
}

export interface RenewalPriceApprovalItem {
  id: string;
  docNo: string;
  submitDate: string;
  applicant: string;
  listPrice: number;
  quoteAmount: number;
  discountRate: string;
  status: '已通过' | '审批中' | '待提交';
  approver: string;
}

export interface RenewalMailLogItem {
  id: string;
  renewalId: string;
  recipientName: string;
  recipientEmail: string;
  subject: string;
  bomCount: number;
  sendStatus: '已发送' | '投递中';
  triggeredMode: 'auto' | 'manual';
  sentAt: string;
  bomSummary: string;
}

export interface RenewalDetailTabsData {
  originalContracts: RenewalOriginalContractItem[];
  serviceRecords: RenewalServiceRecordItem[];
  followLogs: RenewalFollowLogItem[];
  priceApprovals: RenewalPriceApprovalItem[];
  mailLogs: RenewalMailLogItem[];
}

export interface AdvanceRenewalSubStepPayload {
  stepKey?: keyof Omit<RenewalSubSteps, 'quoteFileName'>;
  checked?: boolean;
  quoteFileName?: string;
  action?: 'mark_lost' | 'reactivate';
  lostType?: string;
  lostContactName?: string;
  lostRemark?: string;
  operator?: string;
}

export interface AdvanceRenewalSubStepResult {
  id: string;
  autoStage: RenewalAutoStage;
  stagePct: RenewalStagePct;
  subSteps: RenewalSubSteps;
  coverageCount: number;
  lostType?: string;
  lostContactName?: string;
  lostRemark?: string;
  updatedAt: string;
}

export interface PushRenewalMailPayload {
  recipientName?: string;
  recipientEmail?: string;
  subject?: string;
  triggeredMode?: 'auto' | 'manual';
  operator?: string;
}

export interface PushRenewalMailResult {
  id: string;
  mailLog: RenewalMailLogItem;
  coverageCount: number;
  mailNotifiedAt: string;
}

export interface ServiceMarketingWindowCounts {
  all: number;
  '30d': number;
  '60d': number;
  '90d': number;
  '120d_plus': number;
  expired: number;
  won: number;
  lost: number;
  public_sea: number;
}

export interface ServiceMarketingCoverageAnalysis {
  totalActive: number;
  coveredCount: number;
  uncoveredCount: number;
  coverageRatePct: number;
  staleCount: number;
  mailSentCount: number;
  stageBreakdown: { stage: RenewalAutoStage; count: number; amountWan: number; sharePct: number }[];
  topChannels: { channelId: string; channelName: string; totalCount: number; coveredCount: number; coverageRatePct: number; amountWan: number }[];
}

export interface ServiceMarketingSnapshot {
  items: RenewalItemView[];
  windowCounts: ServiceMarketingWindowCounts;
  channels: { id: string; name: string; level: string }[];
  weightedHoldings: {
    rows: { pool: RenewalPoolKey | '提醒'; weightPct: number; count: number; amountWan: number; sharePct: number; weightedWan: number }[];
    totalAmountWan: number;
    totalWeightedWan: number;
  };
  weightedForecast: {
    quarterTargetWan: number;
    wonAmountWan: number;
    completionPct: number;
    estimatedTotalWan: number;
    gapAmountWan: number;
  };
  coverageAnalysis: ServiceMarketingCoverageAnalysis;
}

export const EXTRA_SERVICE_MARKETING_ROWS: HubRow[] = [
  {
    id: 'rp-pub-1',
    code: 'XF-202612-068',
    title: '珠海格力智能装备深信服 EDR 终端续费',
    customer: '珠海格力智能装备有限公司',
    owner: '公海待认领',
    amount: 168000,
    lastYearPremium: 158000,
    renewCount: 2,
    brand: '深信服',
    snCode: 'SF-EDR-202409821',
    linkedContractCode: 'HT-2024-0318',
    status: '可控',
    progress: 20,
    date: '2027-01-22',
    expiryDate: '2027-01-22',
    daysToExpiry: 29,
    extra: '原渠道离职转入服务营销公海池，待认领对接',
    renewalChecks: [false, false],
  },
  {
    id: 'rp-120-1',
    code: 'XF-202612-072',
    title: '中广核工程华为核心交换机三年维保续签',
    customer: '中广核工程有限公司',
    owner: '吴思琪',
    amount: 520000,
    lastYearPremium: 490000,
    renewCount: 3,
    brand: '华为',
    snCode: 'HW-CE12800-88321',
    linkedContractCode: 'HT-2024-0102',
    status: '必签',
    progress: 50,
    date: '2027-05-18',
    expiryDate: '2027-05-18',
    daysToExpiry: 145,
    extra: '提前 120 天+ 锁定渠道年度框采预算',
    renewalChecks: [true, false],
  },
  {
    id: 'rp-won-1',
    code: 'XF-202612-039',
    title: '招商局港口文亭防泄密系统年度续保',
    customer: '招商局港口集团股份有限公司',
    owner: '陈志远',
    amount: 345000,
    lastYearPremium: 320000,
    renewCount: 4,
    brand: '文亭',
    snCode: 'WT-DLP-20231109',
    linkedContractCode: 'HT-2023-0845',
    status: '必签',
    progress: 100,
    date: '2027-01-05',
    expiryDate: '2027-01-05',
    daysToExpiry: 12,
    extra: '已完成原厂下单与渠道年度续费合同用印',
    renewalChecks: [true, true],
  },
];

function readD07Storage<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeD07Storage(key: string, value: unknown): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略本地配额错误
  }
}

function hashD07Seed(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) {
    h = (h * 33 + text.charCodeAt(i)) >>> 0;
  }
  return h;
}

function inferRenewalProductLine(brand: string): string {
  const b = normalizeUpstreamBrand(brand);
  if (b === 'IP-guard' || b === '文亭') return '终端防泄密';
  if (b === '华为' || b === '华三' || b === '思科') return '核心网络维保';
  if (b === '长亭' || b === '安恒') return 'Web安全防护';
  return '边界安全与超融合';
}

function resolveRenewalD07State(
  row: HubRow,
  brand: string,
  origContractCode: string,
  progress: number,
  daysToExpiry: number
) {
  const seed = hashD07Seed(row.id || row.code);
  const partner = INITIAL_CHANNELS[seed % INITIAL_CHANNELS.length];
  const savedMap = readD07Storage<Record<string, RenewalD07PersistedPatch>>(D07_RENEWAL_STATE_KEY, {});
  const saved = savedMap[row.id];

  const isSeedWon = progress >= 100 || row.id === 'rp-won-1';
  const isSeedQuote = !isSeedWon && (progress >= 60 || row.id === 'rp1' || row.id === 'rp2' || row.id === 'rp-120-1');

  const defaultSubSteps: RenewalSubSteps = {
    budgetConfirmed: isSeedWon || isSeedQuote || row.id === 'rp4',
    demandConfirmed: isSeedWon || isSeedQuote || row.id === 'rp4',
    dealRegistered: isSeedWon || isSeedQuote,
    bomSynced: isSeedWon || isSeedQuote || row.id === 'rp3',
    priceConfirmed: isSeedWon || isSeedQuote,
    quotePushed: isSeedWon || row.id === 'rp1',
    quoteFileName: isSeedWon || row.id === 'rp1' ? `${row.code}_标准续费报价清单.xlsx` : undefined,
    vendorOrdered: isSeedWon,
    contractSigned: isSeedWon,
  };

  const defaultStage: RenewalAutoStage = isSeedWon
    ? '合同签约'
    : isSeedQuote
    ? '项目报价'
    : '商机覆盖';
  const defaultPct: RenewalStagePct = isSeedWon ? 100 : isSeedQuote ? 50 : 20;

  const defaultStaleDays =
    row.id === 'rp3'
      ? 18
      : row.id === 'rp5'
      ? 12
      : row.id === 'rp-pub-1'
      ? 15
      : row.id === 'rp4'
      ? 6
      : 2;

  const defaultCoverage = isSeedWon ? 4 : isSeedQuote ? 2 : row.id === 'rp3' ? 1 : 1;
  const defaultServiceCount =
    row.id === 'rp1'
      ? 6
      : row.id === 'rp2'
      ? 9
      : row.id === 'rp3'
      ? 4
      : row.id === 'rp4'
      ? 5
      : row.id === 'rp5'
      ? 3
      : 4 + (seed % 4);

  const subSteps: RenewalSubSteps = saved?.subSteps ? { ...defaultSubSteps, ...saved.subSteps } : defaultSubSteps;
  const autoStage: RenewalAutoStage = saved?.autoStage ?? defaultStage;
  const stagePct: RenewalStagePct = saved?.stagePct ?? defaultPct;

  return {
    channelId: partner.id,
    channelName: partner.name,
    channelLevel: partner.tier,
    channelStage: partner.status,
    origContractNo: origContractCode || `HT-2024-0${210 + (seed % 680)}`,
    vendorOrderNo: `VO-${brand === '华为' ? 'HW' : brand === 'IP-guard' ? 'IPG' : 'SF'}-2025${1020 + (seed % 780)}`,
    productLine: inferRenewalProductLine(brand),
    serviceSpecialistName: seed % 2 === 0 ? '吴思琪' : '林小燕',
    isOrphanCustomer: row.id === 'rp-pub-1' || row.id === 'rp5',
    renewedLastYear: row.id !== 'rp5' && row.id !== 'rp-pub-1',
    renewalCount: row.renewCount || (seed % 3) + 1,
    useYears: (row.renewCount || 1) + 1,
    autoStage,
    stagePct,
    subSteps,
    coverageCount: saved?.coverageCount ?? defaultCoverage,
    mailNotifiedAt:
      saved?.mailNotifiedAt ??
      (defaultCoverage >= 2 || daysToExpiry <= 30 ? '2026-12-18' : ''),
    isPublicSea: saved?.isPublicSea ?? row.id === 'rp-pub-1',
    ownerOverride: saved?.ownerOverride,
    staleDays: saved?.staleDays ?? (autoStage === '合同签约' || autoStage === '输单' ? 0 : defaultStaleDays),
    serviceCount: defaultServiceCount,
    lostType: saved?.lostType,
    lostContactName: saved?.lostContactName,
    lostRemark: saved?.lostRemark,
    lastFollowAt: saved?.lastFollowAt ?? (defaultStaleDays >= 10 ? '2026-12-10' : '2026-12-22'),
  };
}

function computeNextStageFromSubSteps(steps: RenewalSubSteps): { stage: RenewalAutoStage; pct: RenewalStagePct } {
  if (steps.vendorOrdered || steps.contractSigned) {
    return { stage: '合同签约', pct: 100 };
  }
  if (steps.priceConfirmed || steps.quotePushed || Boolean(steps.quoteFileName)) {
    return { stage: '项目报价', pct: 50 };
  }
  return { stage: '商机覆盖', pct: 20 };
}

/**
 * 构建服务营销台账多维视图快照（含公海池、时间窗统计、加权保有量与加权预测）
 */
export function buildServiceMarketingSnapshot(
  params: ListRenewalBoardParams = {},
  context: RenewalBoardFallbackContext = {}
): ServiceMarketingSnapshot {
  const baseRows = context.renewRows ?? INITIAL_HUB_DATA.renewProject;
  const existingIds = new Set(baseRows.map((r) => r.id));
  const mergedRows = [
    ...baseRows,
    ...EXTRA_SERVICE_MARKETING_ROWS.filter((r) => !existingIds.has(r.id)),
  ];
  const assets = context.assets ?? INITIAL_CUSTOMER_ASSETS;
  const salesContracts = context.salesContracts ?? INITIAL_HUB_DATA.salesContracts;

  const allEnriched = mergedRows.map((r) =>
    enrichRenewalRow(r, assets, salesContracts, context.referenceDateStr)
  );

  const channels = INITIAL_CHANNELS.map((c) => ({ id: c.id, name: c.name, level: c.tier }));
  const kw = (params.keyword || '').trim().toLowerCase();
  const targetBrand = params.brand && params.brand !== '全部' ? normalizeUpstreamBrand(params.brand) : '';

  const advFiltered = allEnriched.filter((item) => {
    if (targetBrand && item.brand !== targetBrand) return false;
    if (params.channelId && params.channelId !== '全部' && item.channelId !== params.channelId) return false;
    if (params.channelLevel && params.channelLevel !== '全部' && item.channelLevel !== params.channelLevel) return false;
    if (params.origContractNo && !item.origContractNo.toLowerCase().includes(params.origContractNo.trim().toLowerCase())) return false;
    if (params.vendorOrderNo && !item.vendorOrderNo.toLowerCase().includes(params.vendorOrderNo.trim().toLowerCase())) return false;
    if (params.snCode && !item.snCode.toLowerCase().includes(params.snCode.trim().toLowerCase())) return false;
    if (params.isOrphan === 'yes' && !item.isOrphanCustomer) return false;
    if (params.isOrphan === 'no' && item.isOrphanCustomer) return false;
    if (params.renewedLastYear === 'yes' && !item.renewedLastYear) return false;
    if (params.renewedLastYear === 'no' && item.renewedLastYear) return false;
    if (kw) {
      const hay = [
        item.title,
        item.code,
        item.customer,
        item.channelName,
        item.origContractNo,
        item.vendorOrderNo,
        item.snCode,
        item.brand,
        item.owner,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  const windowCounts: ServiceMarketingWindowCounts = {
    all: advFiltered.length,
    '30d': advFiltered.filter((i) => !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry >= 0 && i.daysToExpiry <= 30).length,
    '60d': advFiltered.filter((i) => !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry > 30 && i.daysToExpiry <= 60).length,
    '90d': advFiltered.filter((i) => !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry >= 0 && i.daysToExpiry <= 90).length,
    '120d_plus': advFiltered.filter((i) => !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry > 90).length,
    expired: advFiltered.filter((i) => !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry < 0).length,
    won: advFiltered.filter((i) => i.autoStage === '合同签约').length,
    lost: advFiltered.filter((i) => i.autoStage === '输单').length,
    public_sea: advFiltered.filter((i) => i.isPublicSea).length,
  };

  const win = params.expiryWindow || 'all';
  const items = advFiltered
    .filter((i) => {
      if (win === '30d') return !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry >= 0 && i.daysToExpiry <= 30;
      if (win === '60d') return !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry > 30 && i.daysToExpiry <= 60;
      if (win === '90d') return !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry >= 0 && i.daysToExpiry <= 90;
      if (win === '120d_plus') return !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry > 90;
      if (win === 'expired') return !i.isPublicSea && i.autoStage !== '合同签约' && i.autoStage !== '输单' && i.daysToExpiry < 0;
      if (win === 'won') return i.autoStage === '合同签约';
      if (win === 'lost') return i.autoStage === '输单';
      if (win === 'public_sea') return i.isPublicSea;
      return true;
    })
    .sort((a, b) => b.staleDays - a.staleDays || a.daysToExpiry - b.daysToExpiry);

  // 加权保有量（必签 90% / 可控 60% / 参与 30% / 提醒 10%）与加权业绩预测
  const activePoolItems = advFiltered.filter((i) => i.autoStage !== '合同签约' && i.autoStage !== '输单');
  const isRemindBucket = (i: RenewalItemView) =>
    i.isPublicSea || (i.pool === '参与' && (i.daysToExpiry > 90 || i.coverageCount === 0));
  const poolDefs: { pool: RenewalPoolKey | '提醒'; weightPct: number }[] = [
    { pool: '必签', weightPct: 90 },
    { pool: '可控', weightPct: 60 },
    { pool: '参与', weightPct: 30 },
    { pool: '提醒', weightPct: 10 },
  ];
  const rawActiveAmt = activePoolItems.reduce((s, i) => s + i.amount, 0);
  const holdingRows = poolDefs.map(({ pool, weightPct }) => {
    const matched = activePoolItems.filter((i) =>
      pool === '提醒' ? isRemindBucket(i) : !isRemindBucket(i) && i.pool === pool
    );
    const amt = matched.reduce((s, i) => s + i.amount, 0);
    const amountWan = Number((amt / 10000).toFixed(1));
    return {
      pool,
      weightPct,
      count: matched.length,
      amountWan,
      sharePct: safeRate(amt, rawActiveAmt, 0),
      weightedWan: Number(((amountWan * weightPct) / 100).toFixed(1)),
    };
  });
  const totalAmountWan = Number((rawActiveAmt / 10000).toFixed(1));
  const totalWeightedWan = Number(holdingRows.reduce((s, r) => s + r.weightedWan, 0).toFixed(1));

  const quarterTargetWan = 220;
  const wonAmountWan = Number(
    (advFiltered.filter((i) => i.autoStage === '合同签约').reduce((s, i) => s + i.amount, 0) / 10000).toFixed(1)
  );
  const estimatedTotalWan = Number((wonAmountWan + totalWeightedWan).toFixed(1));

  // 覆盖推进分析（覆盖率、4阶段分布、渠道覆盖排行）
  const coveredCount = activePoolItems.filter((i) => i.coverageCount > 0 || Boolean(i.mailNotifiedAt)).length;
  const uncoveredCount = Math.max(0, activePoolItems.length - coveredCount);
  const staleCount = activePoolItems.filter((i) => i.staleDays >= 7).length;
  const mailSentCount = advFiltered.filter((i) => Boolean(i.mailNotifiedAt)).length;
  const stageOrder: RenewalAutoStage[] = ['商机覆盖', '项目报价', '合同签约', '输单'];
  const stageBreakdown = stageOrder.map((st) => {
    const list = advFiltered.filter((i) => i.autoStage === st);
    return {
      stage: st,
      count: list.length,
      amountWan: Number((list.reduce((s, i) => s + i.amount, 0) / 10000).toFixed(1)),
      sharePct: safeRate(list.length, advFiltered.length, 0),
    };
  });
  const chMap = new Map<string, { channelId: string; channelName: string; totalCount: number; coveredCount: number; amount: number }>();
  advFiltered.forEach((i) => {
    const prev = chMap.get(i.channelId) || {
      channelId: i.channelId,
      channelName: i.channelName,
      totalCount: 0,
      coveredCount: 0,
      amount: 0,
    };
    prev.totalCount += 1;
    if (i.coverageCount > 0 || Boolean(i.mailNotifiedAt) || i.autoStage === '合同签约') prev.coveredCount += 1;
    prev.amount += i.amount;
    chMap.set(i.channelId, prev);
  });
  const topChannels = Array.from(chMap.values())
    .map((c) => ({
      channelId: c.channelId,
      channelName: c.channelName,
      totalCount: c.totalCount,
      coveredCount: c.coveredCount,
      coverageRatePct: safeRate(c.coveredCount, c.totalCount, 0),
      amountWan: Number((c.amount / 10000).toFixed(1)),
    }))
    .sort((a, b) => b.amountWan - a.amountWan)
    .slice(0, 8);

  return {
    items,
    windowCounts,
    channels,
    weightedHoldings: {
      rows: holdingRows,
      totalAmountWan,
      totalWeightedWan,
    },
    weightedForecast: {
      quarterTargetWan,
      wonAmountWan,
      completionPct: safeRate(wonAmountWan, quarterTargetWan, 1),
      estimatedTotalWan,
      gapAmountWan: Number(Math.max(0, quarterTargetWan - estimatedTotalWan).toFixed(1)),
    },
    coverageAnalysis: {
      totalActive: activePoolItems.length,
      coveredCount,
      uncoveredCount,
      coverageRatePct: safeRate(coveredCount, activePoolItems.length, 0),
      staleCount,
      mailSentCount,
      stageBreakdown,
      topChannels,
    },
  };
}

/**
 * 查询服务营销台账快照（remote 模式直连 /api/v1/operation/renewals）
 */
export async function listServiceMarketingRenewals(
  params: ListRenewalBoardParams = {},
  context: RenewalBoardFallbackContext = {},
  signal?: AbortSignal
): Promise<OperationApiResult<ServiceMarketingSnapshot>> {
  const local = buildServiceMarketingSnapshot(params, context);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({
      expiryWindow: params.expiryWindow,
      brand: params.brand,
      keyword: params.keyword,
      channelId: params.channelId,
      channelLevel: params.channelLevel,
      origContractNo: params.origContractNo,
      vendorOrderNo: params.vendorOrderNo,
      snCode: params.snCode,
      isOrphan: params.isOrphan,
      renewedLastYear: params.renewedLastYear,
    });
    const res = await request<Partial<ServiceMarketingSnapshot>>(
      `${OPERATION_API_ENDPOINTS.renewalsV2}${qs}`,
      { method: 'GET', signal }
    );
    const rd = res.data;
    if (rd && Array.isArray(rd.items)) {
      return {
        data: {
          ...local,
          ...rd,
          items: rd.items,
          windowCounts: rd.windowCounts || local.windowCounts,
          channels: rd.channels?.length ? rd.channels : local.channels,
          weightedHoldings: rd.weightedHoldings || local.weightedHoldings,
          weightedForecast: rd.weightedForecast || local.weightedForecast,
          coverageAnalysis: rd.coverageAnalysis || local.coverageAnalysis,
        },
        source: 'remote',
      };
    }
    return { data: local, source: 'fallback', fallbackReason: '服务端返回数据为空' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 推进续费 4 阶段子步骤（自动计算 20% -> 50% -> 100% / 0% 与覆盖计次）
 * POST /api/v1/operation/renewals/:id/sub-step
 */
export async function advanceRenewalSubStep(
  item: RenewalItemView,
  payload: AdvanceRenewalSubStepPayload
): Promise<OperationApiResult<AdvanceRenewalSubStepResult>> {
  const today = getTodayStr();
  const savedMap = readD07Storage<Record<string, RenewalD07PersistedPatch>>(D07_RENEWAL_STATE_KEY, {});
  const curSteps: RenewalSubSteps = { ...item.subSteps };
  let nextStage: RenewalAutoStage = item.autoStage;
  let nextPct: RenewalStagePct = item.stagePct;
  let nextCoverage = item.coverageCount;
  let lostType = item.lostType;
  let lostContactName = item.lostContactName;
  let lostRemark = item.lostRemark;
  let followNote = '';

  if (payload.action === 'mark_lost') {
    if (!payload.lostType?.trim() || !payload.lostContactName?.trim() || !payload.lostRemark?.trim()) {
      throw new Error('请完整填写输单类型、客户联系人与输单说明');
    }
    nextStage = '输单';
    nextPct = 0;
    lostType = payload.lostType.trim();
    lostContactName = payload.lostContactName.trim();
    lostRemark = payload.lostRemark.trim();
    followNote = `登记输单（${lostType} · 联系人 ${lostContactName}）：${lostRemark}`;
  } else if (payload.action === 'reactivate') {
    const computed = computeNextStageFromSubSteps(curSteps);
    nextStage = computed.stage;
    nextPct = computed.pct;
    lostType = undefined;
    lostContactName = undefined;
    lostRemark = undefined;
    followNote = `重新激活续费商机，恢复至「${nextStage} (${nextPct}%)」`;
  } else {
    if (payload.stepKey) {
      curSteps[payload.stepKey] = Boolean(payload.checked);
      if (payload.stepKey === 'bomSynced' && payload.checked) {
        nextCoverage += 1;
      }
    }
    if (payload.quoteFileName) {
      curSteps.quoteFileName = payload.quoteFileName;
      curSteps.quotePushed = true;
      curSteps.priceConfirmed = true;
    }
    const computed = computeNextStageFromSubSteps(curSteps);
    nextStage = computed.stage;
    nextPct = computed.pct;
    const stepLabels: Record<string, string> = {
      budgetConfirmed: '预算确认',
      demandConfirmed: '需求确认',
      dealRegistered: '商机报备',
      bomSynced: '清单同步',
      priceConfirmed: '确认价格',
      quotePushed: '报价推送',
      vendorOrdered: '原厂下单',
      contractSigned: '合同签定',
    };
    followNote = payload.quoteFileName
      ? `上传报价清单「${payload.quoteFileName}」，自动推进至「${nextStage} (${nextPct}%)」`
      : `更新子步骤「${stepLabels[payload.stepKey || ''] || '阶段动作'}」，当前阶段「${nextStage} (${nextPct}%)」`;
  }

  const persistLocal = () => {
    savedMap[item.id] = {
      ...(savedMap[item.id] || {}),
      autoStage: nextStage,
      stagePct: nextPct,
      subSteps: curSteps,
      coverageCount: nextCoverage,
      staleDays: 0,
      lastFollowAt: today,
      lostType,
      lostContactName,
      lostRemark,
    };
    writeD07Storage(D07_RENEWAL_STATE_KEY, savedMap);
    appendLocalRenewalFollowLog(item.id, {
      id: `rfl-${Date.now()}`,
      date: today,
      operator: payload.operator || item.owner || '吴思琪',
      stage: `${nextStage} ${nextPct}%`,
      content: followNote,
    });
  };

  const localResult: AdvanceRenewalSubStepResult = {
    id: item.id,
    autoStage: nextStage,
    stagePct: nextPct,
    subSteps: curSteps,
    coverageCount: nextCoverage,
    lostType,
    lostContactName,
    lostRemark,
    updatedAt: today,
  };

  if (API_MODE !== 'remote') {
    persistLocal();
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<AdvanceRenewalSubStepResult>>(
      OPERATION_API_ENDPOINTS.renewalSubStep(item.id),
      { method: 'POST', body: JSON.stringify(payload) }
    );
    persistLocal();
    return {
      data: { ...localResult, ...(res.data || {}), id: item.id },
      source: 'remote',
    };
  } catch (err) {
    persistLocal();
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 推送标准产品清单及维保到期通知邮件给渠道接口人（自动留痕 + 覆盖计次 +1）
 * POST /api/v1/operation/renewals/:id/push-channel-mail
 */
export async function pushRenewalChannelMail(
  item: RenewalItemView,
  payload: PushRenewalMailPayload = {}
): Promise<OperationApiResult<PushRenewalMailResult>> {
  const today = getTodayStr();
  const partner = INITIAL_CHANNELS.find((c) => c.id === item.channelId) || INITIAL_CHANNELS[0];
  const recipientName = payload.recipientName || partner.contactName;
  const recipientEmail =
    payload.recipientEmail ||
    `${partner.code.toLowerCase().replace(/[^a-z0-9]/g, '')}@partner-channel.cn`;
  const subject =
    payload.subject ||
    `【维保到期续费提醒】${item.customer} ${item.brand} 标准产品清单（到期日 ${item.expiryDate}）`;

  const mailLog: RenewalMailLogItem = {
    id: `rml-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    renewalId: item.id,
    recipientName,
    recipientEmail,
    subject,
    bomCount: Math.max(2, item.renewalCount + 1),
    sendStatus: '已发送',
    triggeredMode: payload.triggeredMode || 'manual',
    sentAt: `${today} ${new Date().toTimeString().slice(0, 5)}`,
    bomSummary: `${item.brand} ${item.productLine} · SN ${item.snCode || '标准序列号'} · 原合同 ${item.origContractNo}`,
  };

  const nextCoverage = item.coverageCount + 1;

  const persistLocal = () => {
    const savedMap = readD07Storage<Record<string, RenewalD07PersistedPatch>>(D07_RENEWAL_STATE_KEY, {});
    const nextSteps: RenewalSubSteps = { ...item.subSteps, bomSynced: true };
    const computed = item.autoStage === '输单' ? { stage: item.autoStage, pct: item.stagePct } : computeNextStageFromSubSteps(nextSteps);
    savedMap[item.id] = {
      ...(savedMap[item.id] || {}),
      subSteps: nextSteps,
      autoStage: computed.stage,
      stagePct: computed.pct,
      coverageCount: nextCoverage,
      mailNotifiedAt: today,
      staleDays: 0,
      lastFollowAt: today,
    };
    writeD07Storage(D07_RENEWAL_STATE_KEY, savedMap);

    const allMails = readD07Storage<Record<string, RenewalMailLogItem[]>>(D07_RENEWAL_MAIL_KEY, {});
    allMails[item.id] = [mailLog, ...(allMails[item.id] || [])];
    writeD07Storage(D07_RENEWAL_MAIL_KEY, allMails);

    appendLocalRenewalFollowLog(item.id, {
      id: `rfl-m-${Date.now()}`,
      date: today,
      operator: payload.operator || item.owner || '吴思琪',
      stage: `${computed.stage} ${computed.pct}%`,
      content: `向渠道接口人 ${recipientName}（${recipientEmail}）推送到期清单邮件，已覆盖累计 ${nextCoverage} 次`,
    });
  };

  const localResult: PushRenewalMailResult = {
    id: item.id,
    mailLog,
    coverageCount: nextCoverage,
    mailNotifiedAt: today,
  };

  if (API_MODE !== 'remote') {
    persistLocal();
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<PushRenewalMailResult>>(
      OPERATION_API_ENDPOINTS.renewalPushMail(item.id),
      { method: 'POST', body: JSON.stringify({ recipientName, recipientEmail, subject }) }
    );
    persistLocal();
    return {
      data: { ...localResult, ...(res.data || {}), id: item.id },
      source: 'remote',
    };
  } catch (err) {
    persistLocal();
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

function appendLocalRenewalFollowLog(renewalId: string, log: RenewalFollowLogItem): void {
  const all = readD07Storage<Record<string, RenewalFollowLogItem[]>>(D07_RENEWAL_FOLLOW_KEY, {});
  all[renewalId] = [log, ...(all[renewalId] || [])];
  writeD07Storage(D07_RENEWAL_FOLLOW_KEY, all);
}

export function addRenewalFollowLog(
  renewalId: string,
  content: string,
  operator: string,
  stageLabel: string
): RenewalFollowLogItem {
  const today = getTodayStr();
  const log: RenewalFollowLogItem = {
    id: `rfl-${Date.now()}`,
    date: today,
    operator,
    stage: stageLabel,
    content: content.trim(),
  };
  appendLocalRenewalFollowLog(renewalId, log);
  const savedMap = readD07Storage<Record<string, RenewalD07PersistedPatch>>(D07_RENEWAL_STATE_KEY, {});
  savedMap[renewalId] = { ...(savedMap[renewalId] || {}), staleDays: 0, lastFollowAt: today };
  writeD07Storage(D07_RENEWAL_STATE_KEY, savedMap);
  return log;
}

/**
 * 公海池续费商机一键认领
 * POST /api/v1/operation/renewals/:id/claim
 */
export async function claimRenewalPublicSea(
  id: string,
  claimantName: string
): Promise<OperationApiResult<{ id: string; owner: string; claimedAt: string }>> {
  const today = getTodayStr();
  const applyLocal = () => {
    const savedMap = readD07Storage<Record<string, RenewalD07PersistedPatch>>(D07_RENEWAL_STATE_KEY, {});
    savedMap[id] = {
      ...(savedMap[id] || {}),
      isPublicSea: false,
      ownerOverride: claimantName,
      staleDays: 0,
      lastFollowAt: today,
    };
    writeD07Storage(D07_RENEWAL_STATE_KEY, savedMap);
    appendLocalRenewalFollowLog(id, {
      id: `rfl-claim-${Date.now()}`,
      date: today,
      operator: claimantName,
      stage: '公海认领',
      content: `${claimantName} 从服务营销公海池认领该续费商机，启动渠道覆盖跟进`,
    });
  };

  const localResult = { id, owner: claimantName, claimedAt: today };
  if (API_MODE !== 'remote') {
    applyLocal();
    return { data: localResult, source: 'mock' };
  }
  try {
    await request<unknown>(OPERATION_API_ENDPOINTS.renewalClaimPublicSea(id), {
      method: 'POST',
      body: JSON.stringify({ claimantName }),
    });
    applyLocal();
    return { data: localResult, source: 'remote' };
  } catch (err) {
    applyLocal();
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

function buildLocalRenewalDetailTabs(item: RenewalItemView): RenewalDetailTabsData {
  const seed = hashD07Seed(item.id || item.code);
  const partner = INITIAL_CHANNELS.find((c) => c.id === item.channelId) || INITIAL_CHANNELS[0];

  const originalContracts: RenewalOriginalContractItem[] = [
    {
      id: `oc-${item.id}-1`,
      origContractNo: item.origContractNo,
      contractType: '主设备销售及首年维保合同',
      brand: item.brand,
      totalAmount: Math.round(item.amount * 1.15),
      renewCount: item.renewalCount,
      serviceStart: '2025-01-15',
      serviceEnd: item.expiryDate,
      snCode: item.snCode || `SN-${seed % 900000}`,
      mergedFrom: false,
    },
    {
      id: `oc-${item.id}-2`,
      origContractNo: `HT-2024-0${310 + (seed % 500)}`,
      contractType: '扩容节点补充维保协议（已合并）',
      brand: item.brand,
      totalAmount: Math.round(item.amount * 0.42),
      renewCount: Math.max(1, item.renewalCount - 1),
      serviceStart: '2025-03-01',
      serviceEnd: item.expiryDate,
      snCode: `${item.snCode || 'SN'}-EX02`,
      mergedFrom: true,
    },
  ];

  const serviceTemplates: Omit<RenewalServiceRecordItem, 'id' | 'docNo' | 'customerName'>[] = [
    {
      serviceTime: '2026-12-11',
      handleMode: '上门',
      serviceType: '设备巡检',
      techLeadName: '何志伟',
      workHours: 4,
      summary: `${item.brand} 核心网关双机热备状态与规则库健康度巡检，输出年度巡检报告`,
    },
    {
      serviceTime: '2026-11-19',
      handleMode: '远程',
      serviceType: '故障处理',
      techLeadName: '周明辉',
      workHours: 2.5,
      summary: '紧急排查分支隧道策略抖动并完成特征库热升级，15 分钟内恢复业务',
    },
    {
      serviceTime: '2026-10-08',
      handleMode: '上门',
      serviceType: '技术交流',
      techLeadName: '李嘉豪',
      workHours: 3,
      summary: '联合渠道伙伴向终端客户汇报年度安全拦截态势与新版本维保升级价值',
    },
    {
      serviceTime: '2026-08-22',
      handleMode: '远程',
      serviceType: '故障处理',
      techLeadName: '何志伟',
      workHours: 2,
      summary: '协助客户完成高危漏洞应急虚拟补丁下发与策略回归验证',
    },
    {
      serviceTime: '2026-06-15',
      handleMode: '上门',
      serviceType: '设备巡检',
      techLeadName: '陈凯文',
      workHours: 4,
      summary: '半年度现场硬件电源/风扇/日志审计容量全面巡检与配置备份',
    },
    {
      serviceTime: '2026-04-03',
      handleMode: '远程',
      serviceType: '测试支持',
      techLeadName: '周明辉',
      workHours: 3,
      summary: '配合客户等保测评完成安全策略合规基线调优与报表导出',
    },
  ];

  const serviceRecords: RenewalServiceRecordItem[] = Array.from(
    { length: Math.max(0, item.serviceCount) },
    (_, idx) => {
      const tpl = serviceTemplates[(idx + seed) % serviceTemplates.length];
      return {
        id: `srv-${item.id}-${idx}`,
        docNo:
          tpl.serviceType === '设备巡检'
            ? `XJ-2026-${1104 + idx * 17 + (seed % 50)}`
            : `GD-400-2026-${4201 + idx * 23 + (seed % 80)}`,
        customerName: item.customer,
        ...tpl,
      };
    }
  );

  const persistedFollows = readD07Storage<Record<string, RenewalFollowLogItem[]>>(
    D07_RENEWAL_FOLLOW_KEY,
    {}
  )[item.id] || [];
  const seededFollows: RenewalFollowLogItem[] = [
    {
      id: `rfl-seed-${item.id}-1`,
      date: item.lastFollowAt,
      operator: item.owner,
      stage: `${item.autoStage} ${item.stagePct}%`,
      content: `已与渠道 ${partner.name} 接口人 ${partner.contactName} 核对在保设备 SN 与到期清单，确认终端客户下月预算评审节点。`,
    },
    {
      id: `rfl-seed-${item.id}-2`,
      date: '2026-12-05',
      operator: item.serviceSpecialistName,
      stage: '商机覆盖 20%',
      content: '到期前 90 天触发首轮续费清单同步，附带本年度服务支撑记录发送至渠道接口人。',
    },
  ];

  const listPrice = Math.round(item.amount * 1.18);
  const priceApprovals: RenewalPriceApprovalItem[] = [
    {
      id: `pa-${item.id}-1`,
      docNo: `JG-2026-${610 + (seed % 320)}`,
      submitDate: '2026-12-16',
      applicant: item.owner,
      listPrice,
      quoteAmount: item.amount,
      discountRate: `${Math.round((item.amount / Math.max(1, listPrice)) * 100)}折`,
      status: item.stagePct >= 50 ? '已通过' : '审批中',
      approver: '赵建国',
    },
  ];

  const persistedMails = readD07Storage<Record<string, RenewalMailLogItem[]>>(
    D07_RENEWAL_MAIL_KEY,
    {}
  )[item.id] || [];
  const seededMails: RenewalMailLogItem[] = item.mailNotifiedAt
    ? [
        {
          id: `rml-seed-${item.id}`,
          renewalId: item.id,
          recipientName: partner.contactName,
          recipientEmail: `${partner.code.toLowerCase().replace(/[^a-z0-9]/g, '')}@partner-channel.cn`,
          subject: `【维保到期续费提醒】${item.customer} ${item.brand} 标准产品清单（到期日 ${item.expiryDate}）`,
          bomCount: originalContracts.length + 1,
          sendStatus: '已发送',
          triggeredMode: 'auto',
          sentAt: `${item.mailNotifiedAt} 09:30`,
          bomSummary: `${item.brand} ${item.productLine} · SN ${item.snCode || '标准序列号'} · 原合同 ${item.origContractNo}`,
        },
      ]
    : [];

  return {
    originalContracts,
    serviceRecords,
    followLogs: [...persistedFollows, ...seededFollows],
    priceApprovals,
    mailLogs: [...persistedMails, ...seededMails],
  };
}

/**
 * 查询续费商机 6 大关联详情页签数据（原销售合同 / 客户服务次数 / 销售跟进 / 价格审批 / 邮件推送）
 * GET /api/v1/operation/renewals/:id/detail-tabs
 */
export async function getRenewalDetailTabs(
  item: RenewalItemView,
  signal?: AbortSignal
): Promise<OperationApiResult<RenewalDetailTabsData>> {
  const localData = buildLocalRenewalDetailTabs(item);
  if (API_MODE !== 'remote') {
    return { data: localData, source: 'mock' };
  }
  try {
    const res = await request<Partial<RenewalDetailTabsData>>(
      OPERATION_API_ENDPOINTS.renewalDetailTabs(item.id),
      { method: 'GET', signal }
    );
    const rd = res.data;
    if (rd && (Array.isArray(rd.originalContracts) || Array.isArray(rd.serviceRecords))) {
      return {
        data: {
          originalContracts: Array.isArray(rd.originalContracts) ? rd.originalContracts : localData.originalContracts,
          serviceRecords: Array.isArray(rd.serviceRecords) ? rd.serviceRecords : localData.serviceRecords,
          followLogs: Array.isArray(rd.followLogs) ? rd.followLogs : localData.followLogs,
          priceApprovals: Array.isArray(rd.priceApprovals) ? rd.priceApprovals : localData.priceApprovals,
          mailLogs: Array.isArray(rd.mailLogs) ? rd.mailLogs : localData.mailLogs,
        },
        source: 'remote',
      };
    }
    return { data: localData, source: 'fallback', fallbackReason: '详情数据结构不完整' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localData, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export const operationApi = {
  endpoints: OPERATION_API_ENDPOINTS,
  normalizeUpstreamBrand,
  buildRenewalBoardSnapshot,
  buildServiceMarketingSnapshot,
  listServiceMarketingRenewals,
  listRenewalBoard,
  updateRenewalPoolOrStage,
  scanExpiringRenewals,
  confirmRenewalWinApi,
  advanceRenewalSubStep,
  pushRenewalChannelMail,
  getRenewalDetailTabs,
  claimRenewalPublicSea,
  addRenewalFollowLog,
  buildUpstreamVendorMatrixSnapshot,
  getUpstreamVendorMatrix,
  batchConvertBrandCustomers,
  buildCustomerOperationsSnapshot,
  listCustomerOperations,
  updateCustomerOperationStage,
};
