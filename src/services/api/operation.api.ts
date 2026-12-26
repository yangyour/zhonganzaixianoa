import { normalizeVendorName } from '@/components/common/VendorLogo';
import { INITIAL_CUSTOMERS, INITIAL_PROJECTS } from '@/mock/businessData';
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
  renewalById: (id: string) => `/operations/renewals/${encodeURIComponent(id)}`,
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
  brand?: string;
  owner?: string;
  keyword?: string;
  pool?: RenewalPoolKey | '全部';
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

  return {
    row,
    customerId: row.customerId,
    renewalContractCode: row.renewalContractCode || undefined,
    id: row.id,
    code: row.code,
    title: row.title,
    customer: row.customer,
    owner: row.owner,
    pool: normalizeRenewalPool(row.status),
    brand,
    amount,
    amountMasked,
    lastYearPremium,
    retentionDeltaPct,
    renewCount: row.renewCount || 1,
    progress,
    expiryDate: row.expiryDate || matchedAsset?.serviceEnd || row.date,
    daysToExpiry,
    expiryBucket,
    snCode: snTrim || matchedAsset?.snCode || '',
    originalContractCode:
      row.linkedContractCode || matchedAsset?.contractCode || matchedContract?.code || '',
    originalContractName:
      matchedAsset?.contractName || matchedContract?.title || '',
    matchedAsset,
    renewalChecks,
    checksDone,
    isWon: progress >= 100,
    extra: row.extra || '',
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

export const operationApi = {
  endpoints: OPERATION_API_ENDPOINTS,
  normalizeUpstreamBrand,
  buildRenewalBoardSnapshot,
  listRenewalBoard,
  updateRenewalPoolOrStage,
  scanExpiringRenewals,
  confirmRenewalWinApi,
  buildUpstreamVendorMatrixSnapshot,
  getUpstreamVendorMatrix,
  batchConvertBrandCustomers,
  buildCustomerOperationsSnapshot,
  listCustomerOperations,
  updateCustomerOperationStage,
};
