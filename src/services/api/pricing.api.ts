/**
 * M09 价格审批毛利红线损益核算与接口服务（双模 mock | remote）
 * 核心原则：
 * 1. 赠送项（isGift = true）对客销售额记 0，但其采购成本 100% 计入总成本扣减净毛利；
 * 2. 所有比率/折扣/占比计算严格防除零与 NaN / Infinity；
 * 3. 同时输出含税与不含税双口径结果，以及战略产品占比、毛利红线差值与销采折扣剪刀差。
 */
import { INITIAL_HUB_DATA } from '@/mock/hubSeedData';
import {
  DEFAULT_MARGIN_REDLINES,
  DEFAULT_PRICING_RULE_SET,
  getPublicRuleSet,
  listPublicMarginRedlines,
  type MarginRedlineItem,
  type PricingRuleSet,
} from '@/services/api/businessRules.api';
import { API_BASE_URL, API_MODE, getAuthToken, request, setAuthToken } from '@/services/http';
import type { ApiCallResult } from '@/services/api/synergy.api';
import type {
  ApiResponse,
  EquipmentLineItem,
  HubRow,
  PriceApprovalFinancials,
  PurchasePaymentLine,
} from '@/types/oa';
import { getTodayStr } from '@/utils/date';

export const DEFAULT_MARGIN_REDLINE = 18;
export const DEFAULT_SPECIAL_DISCOUNT_THRESHOLD = 80;
export const DEFAULT_TAX_RATE = 13;

export const PRICING_API_ENDPOINTS = {
  list: '/sales/price-approvals',
  create: '/sales/price-approvals',
  calculate: '/sales/price-approvals/calculate',
  marginRedlines: '/sales/margin-redlines',
  publicPricingRules: '/rules/public/pricing',
  detail: (id: string) => `/sales/price-approvals/${encodeURIComponent(id)}`,
  action: (id: string) => `/sales/price-approvals/${encodeURIComponent(id)}/action`,
  workflowTaskAction: (taskId: string) =>
    `/workflows/tasks/${encodeURIComponent(taskId)}/action`,
  latestByProject: (projectId: string) =>
    `/sales/price-approvals/project/${encodeURIComponent(projectId)}/latest`,
} as const;

const PRICING_RULES_CACHE_TTL_MS = 60_000;

interface PricingRulesCacheState {
  pricing: PricingRuleSet;
  redlines: MarginRedlineItem[];
  loadedAt: number;
  inflight: Promise<{ pricing: PricingRuleSet; redlines: MarginRedlineItem[] }> | null;
}

const pricingRulesCache: PricingRulesCacheState = {
  pricing: { ...DEFAULT_PRICING_RULE_SET },
  redlines: API_MODE === 'mock' ? [...DEFAULT_MARGIN_REDLINES] : [],
  loadedAt: 0,
  inflight: null,
};

function readMockPricingSnapshot(): {
  pricing: PricingRuleSet;
  redlines: MarginRedlineItem[];
} {
  let pricing = { ...DEFAULT_PRICING_RULE_SET };
  let redlines = [...DEFAULT_MARGIN_REDLINES];
  try {
    const rawSet = localStorage.getItem('zhonganoa_business_rules_v1_set_pricing');
    if (rawSet) {
      const parsed = JSON.parse(rawSet) as Partial<PricingRuleSet>;
      pricing = { ...DEFAULT_PRICING_RULE_SET, ...parsed };
    }
    const rawRedlines = localStorage.getItem('zhonganoa_business_rules_v1_margin_redlines');
    if (rawRedlines) {
      const parsed = JSON.parse(rawRedlines) as MarginRedlineItem[];
      if (Array.isArray(parsed)) {
        redlines = parsed.filter((r) => r.enabled !== false);
      }
    }
  } catch {
    // ignore storage read errors
  }
  return { pricing, redlines };
}

export function clearPricingRulesCache() {
  pricingRulesCache.loadedAt = 0;
  pricingRulesCache.inflight = null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('zhonganoa:rules-updated', (ev) => {
    const key = (ev as CustomEvent<{ key?: string }>).detail?.key;
    if (!key || key === 'pricing' || key === 'margin-redlines') {
      clearPricingRulesCache();
      if (API_MODE !== 'remote') {
        const snap = readMockPricingSnapshot();
        pricingRulesCache.pricing = snap.pricing;
        pricingRulesCache.redlines = snap.redlines;
      } else {
        void loadPricingRulesConfig(true);
      }
    }
  });
}

export function getCachedPricingRuleSet(): PricingRuleSet {
  if (API_MODE !== 'remote') {
    const snap = readMockPricingSnapshot();
    pricingRulesCache.pricing = snap.pricing;
    pricingRulesCache.redlines = snap.redlines;
  }
  return pricingRulesCache.pricing;
}

export function getCachedMarginRedlines(): MarginRedlineItem[] {
  if (API_MODE !== 'remote') {
    const snap = readMockPricingSnapshot();
    pricingRulesCache.pricing = snap.pricing;
    pricingRulesCache.redlines = snap.redlines;
  }
  return pricingRulesCache.redlines;
}

/**
 * 加载报价规则与毛利红线矩阵（带 60s 缓存与安全默认值 18 / 80 / 13）
 * - GET /api/v1/rules/public/pricing
 * - GET /api/v1/sales/margin-redlines
 */
export async function loadPricingRulesConfig(
  forceRefresh = false,
  signal?: AbortSignal
): Promise<{ pricing: PricingRuleSet; redlines: MarginRedlineItem[] }> {
  if (API_MODE !== 'remote') {
    const snap = readMockPricingSnapshot();
    pricingRulesCache.pricing = snap.pricing;
    pricingRulesCache.redlines = snap.redlines;
    pricingRulesCache.loadedAt = Date.now();
    return snap;
  }

  const now = Date.now();
  if (
    !forceRefresh &&
    pricingRulesCache.loadedAt > 0 &&
    now - pricingRulesCache.loadedAt < PRICING_RULES_CACHE_TTL_MS
  ) {
    return {
      pricing: pricingRulesCache.pricing,
      redlines: pricingRulesCache.redlines,
    };
  }

  if (!forceRefresh && pricingRulesCache.inflight) {
    return pricingRulesCache.inflight;
  }

  const task = (async () => {
    try {
      const [pricing, redlines] = await Promise.all([
        getPublicRuleSet<PricingRuleSet>('pricing', {
          fallback: DEFAULT_PRICING_RULE_SET,
          forceRefresh,
          signal,
        }),
        listPublicMarginRedlines({ forceRefresh, signal }),
      ]);
      const safePricing: PricingRuleSet = {
        ...DEFAULT_PRICING_RULE_SET,
        ...pricing,
        defaultMarginRedlinePct: safeNum(
          pricing?.defaultMarginRedlinePct,
          DEFAULT_MARGIN_REDLINE
        ),
        specialDiscountThresholdPct: safeNum(
          pricing?.specialDiscountThresholdPct,
          DEFAULT_SPECIAL_DISCOUNT_THRESHOLD
        ),
        defaultTaxRate: safeNum(pricing?.defaultTaxRate, DEFAULT_TAX_RATE),
      };
      const safeRedlines = Array.isArray(redlines)
        ? redlines.filter((r) => r.enabled !== false)
        : [];
      pricingRulesCache.pricing = safePricing;
      pricingRulesCache.redlines = safeRedlines;
      pricingRulesCache.loadedAt = Date.now();
      return { pricing: safePricing, redlines: safeRedlines };
    } catch {
      return {
        pricing: pricingRulesCache.pricing,
        redlines: pricingRulesCache.redlines,
      };
    } finally {
      pricingRulesCache.inflight = null;
    }
  })();

  pricingRulesCache.inflight = task;
  return task;
}

/**
 * 动态解析适用毛利红线（%）：
 * - 与后端 redlineFor 算法保持完全一致：逐行按「产品线 × 品牌」精确度优先匹配，同级或混合报价取较高红线
 * - 无细分规则匹配时回退至全局报价规则 defaultMarginRedlinePct（安全默认 18%）
 */
export function resolveMarginRedlinePct(options?: {
  productLine?: string;
  vendorBrand?: string;
  items?: EquipmentLineItem[];
}): number {
  const pricing = getCachedPricingRuleSet();
  const fallbackDefault = safeNum(pricing.defaultMarginRedlinePct, DEFAULT_MARGIN_REDLINE);
  const rules = getCachedMarginRedlines().filter((r) => r.enabled !== false);
  if (rules.length === 0) return fallbackDefault;

  const matchSingle = (productLine: string, vendorBrand: string): number | null => {
    let bestLevel = -1;
    let bestPct: number | null = null;
    const pl = productLine.trim();
    const vb = vendorBrand.trim();
    for (const r of rules) {
      const rpl = r.productLine.trim();
      const rvb = r.vendorBrand.trim();
      if ((rpl && rpl !== pl) || (rvb && rvb !== vb)) continue;
      const level = (rpl ? 1 : 0) + (rvb ? 1 : 0);
      const pct = safeNum(r.minMarginPct, fallbackDefault);
      if (level > bestLevel || (level === bestLevel && (bestPct === null || pct > bestPct))) {
        bestLevel = level;
        bestPct = pct;
      }
    }
    return bestPct;
  };

  if (options?.items && options.items.length > 0) {
    let highest: number | null = null;
    for (const item of options.items) {
      const matched = matchSingle(
        item.productName || item.invoiceName || '',
        item.brand || ''
      );
      if (matched !== null && (highest === null || matched > highest)) {
        highest = matched;
      }
    }
    return highest !== null ? highest : fallbackDefault;
  }

  if (options?.productLine || options?.vendorBrand) {
    const matched = matchSingle(options.productLine || '', options.vendorBrand || '');
    return matched !== null ? matched : fallbackDefault;
  }

  const globalMatch = matchSingle('', '');
  return globalMatch !== null ? globalMatch : fallbackDefault;
}

export type PriceTaxMode = 'incl' | 'excl';

export interface CalculatedLineFinancial {
  id: string;
  item: EquipmentLineItem;
  qty: number;
  taxRate: number;
  isGift: boolean;
  isStrategic: boolean;
  listUnitPrice: number;
  costUnitPrice: number;
  salesUnitPrice: number;
  lineListTotal: number;
  lineCostTotal: number;
  lineSalesTotal: number;
  lineGrossProfit: number;
  lineSalesDiscountRate: number;
  lineMarginRate: number;
}

export interface TaxBasisFinancialSummary {
  salesStandardPriceTotal: number;
  salesAmount: number;
  purchaseTotalAmount: number;
  giftCostAmount: number;
  estimatedExpenseAmount: number;
  grossProfitAmount: number;
  grossMarginRate: number;
  marginRedlineDiff: number;
  strategicSalesAmount: number;
  strategicProductRatio: number;
  salesDiscountRate: number;
  avgPurchaseDiscountRate: number;
  discountSpread: number;
  purchaseSharePct: number;
  expenseSharePct: number;
  profitSharePct: number;
  isHealthy: boolean;
  requiresExecutiveApproval: boolean;
  isSpecialPrice: '特价单' | '正价单';
}

export interface CalculatedPriceFinancials extends TaxBasisFinancialSummary {
  taxMode: PriceTaxMode;
  companyMarginRedline: number;
  giftCount: number;
  strategicCount: number;
  totalItemCount: number;
  paymentsTotalAmount: number;
  primaryPurchaseCycle: string;
  hasSpecialPurchase: boolean;
  incl: TaxBasisFinancialSummary;
  excl: TaxBasisFinancialSummary;
  lineResults: CalculatedLineFinancial[];
}

export interface CalculatePriceOptions {
  taxMode?: PriceTaxMode;
  /** 当单品未传 costPrice 时的保守成本兜底比例（默认 0.72） */
  defaultCostRatio?: number;
  /** 当单品未传 listPrice 时的目录价推算系数（默认 0.78） */
  defaultListDiscount?: number;
  /** 可选覆盖特价判定阈值（默认取报价规则 specialDiscountThresholdPct，安全兜底 80%） */
  specialDiscountThreshold?: number;
  /** 可选覆盖默认增值税率（默认取报价规则 defaultTaxRate，安全兜底 13%） */
  defaultTaxRate?: number;
}

export interface PriceApprovalListParams {
  keyword?: string;
  status?: string;
  brand?: string;
  businessType?: '自产' | '过单' | '全部';
  serviceType?: string;
  linkedProjectId?: string;
  customer?: string;
  belowRedlineOnly?: boolean;
}

export interface PriceApprovalSummaryStats {
  totalCount: number;
  specialCount: number;
  normalCount: number;
  specialPct: number;
  normalPct: number;
  belowRedlineCount: number;
  selfCount: number;
  passCount: number;
  selfPct: number;
  passPct: number;
  ourSvcPct: number;
  vendorSvcPct: number;
  otherSvcPct: number;
  totalSalesAmount: number;
  totalPurchaseAmount?: number;
  totalGrossProfit?: number;
  avgMarginRate?: number;
}

export interface BackendFinancialSummaryDTO {
  salesTotal?: string | number;
  purchaseCost?: string | number;
  expenseEstimate?: string | number;
  netMargin?: string | number;
  marginRate?: string | number;
  redlineRate?: string | number;
  belowRedline?: boolean;
  strategicAmount?: string | number;
  isSpecial?: boolean;
}

export interface BackendPriceItemDTO {
  productLine?: string;
  vendorBrand?: string;
  productModel?: string;
  quantity?: number;
  listPrice?: string | number;
  salesUnitPrice?: string | number;
  purchaseUnitPrice?: string | number;
  salesDiscount?: string | number;
  purchaseDiscount?: string | number;
  taxRate?: string | number;
  isStrategic?: boolean;
  isGift?: boolean;
  serviceYears?: number;
}

export interface PriceVoucher {
  validUntil?: string;
  name: string;
  size: number;
  contentType: 'application/pdf' | 'image/png' | 'image/jpeg';
}

export interface QuotedPayment extends PurchasePaymentLine {
  approvalId?: string;
  paymentId?: string;
  voucher?: PriceVoucher;
  canUploadVoucher?: boolean;
}

export interface BackendPricePaymentDTO {
  id?: string;
  voucher?: PriceVoucher;
  canUploadVoucher?: boolean;
  supplierName?: string;
  brandLine?: string;
  paymentCycle?: string;
  dueDate?: string | null;
  purchaseAmount?: string | number;
  purchaseDiscountRate?: string | number;
  isSpecialPurchase?: boolean;
  vendorApprovalNo?: string;
}

export interface BackendPriceApprovalDTO extends BackendFinancialSummaryDTO {
  title?: string;
  businessType?: '自产' | '过单';
  serviceType?: PriceApprovalFinancials['serviceType'];
  applyReason?: string;
  salesPaymentCycle?: string;
  id: string;
  approvalNo?: string;
  projectId?: string;
  projectName?: string;
  customerName?: string;
  ownerId?: string;
  ownerName?: string;
  brand?: string;
  salesDiscountRate?: string | number;
  purchaseDiscountRate?: string | number;
  status?: string;
  workflowId?: string;
  currentNodeName?: string;
  pendingTaskId?: string;
  pendingTaskAction?: 'approve' | 'forceComplete' | string;
  createdAt?: string;
  items?: BackendPriceItemDTO[];
  payments?: BackendPricePaymentDTO[];
  excl?: BackendFinancialSummaryDTO | null;
}

export interface BackendCalculatedBasis {
  salesAmount: number;
  purchaseTotalAmount: number;
  estimatedExpenseAmount: number;
  grossProfitAmount: number;
  grossMarginRate: number;
  companyMarginRedline: number;
  marginRedlineDiff: number;
  strategicSalesAmount: number;
  strategicProductRatio: number;
  belowRedline: boolean;
  isSpecial: boolean;
}

export interface PriceApprovalRecordMeta {
  id: string;
  source: 'remote' | 'local';
  workflowId?: string;
  pendingTaskId?: string;
  pendingTaskAction?: 'approve' | 'forceComplete';
  currentNodeName?: string;
  expenseEstimate?: number;
  netMargin?: number;
  redlineRate?: number;
  strategicAmount?: number;
  belowRedline?: boolean;
  masked?: boolean;
  items?: EquipmentLineItem[];
  purchaseLines?: QuotedPayment[];
  financials?: PriceApprovalFinancials;
  backendIncl?: BackendCalculatedBasis;
  backendExcl?: BackendCalculatedBasis;
}

export interface PriceApprovalListPayload {
  items: HubRow[];
  summary: PriceApprovalSummaryStats;
  detailsById?: Record<string, PriceApprovalRecordMeta>;
  remoteHasRows?: boolean;
}

export interface PriceApprovalPreviewResult {
  taxMode: PriceTaxMode;
  incl: BackendCalculatedBasis;
  excl: BackendCalculatedBasis;
  salesDiscountRate?: number;
  purchaseDiscountRate?: number;
}

export interface SubmitPriceApprovalActionPayload {
  action: 'approve' | 'reject' | 'cancel';
  comment?: string;
  pendingTaskId?: string;
  pendingTaskAction?: 'approve' | 'forceComplete';
}

export interface SubmitPriceApprovalActionResult {
  ok: boolean;
  id: string;
  action: 'approve' | 'reject' | 'cancel';
  status: string;
  message: string;
  updatedAt: string;
}

export interface ResolvedPriceRowMetrics {
  salesAmount: number;
  purchaseAmount: number;
  expenseEstimate: number;
  grossProfitAmount: number;
  marginRate: number;
  salesDiscountRate: number;
  purchaseDiscountRate: number;
  redlineRate: number;
  isBelowRedline: boolean;
  isSpecialPrice: boolean;
  serviceType: PriceApprovalFinancials['serviceType'];
  masked: boolean;
}

export interface CreatePriceApprovalPayload {
  title: string;
  customerName: string;
  owner: string;
  linkedProjectId?: string;
  projectType?: '新签销售' | '续费维保';
  businessType?: '自产' | '过单';
  serviceType?: PriceApprovalFinancials['serviceType'];
  customerTier?: string;
  customerPaymentHabit?: string;
  salesPaymentCycle?: string;
  applyReason?: string;
  estimatedExpenseAmount?: number;
  companyMarginRedline?: number;
  items: EquipmentLineItem[];
  purchaseLines?: (PurchasePaymentLine & { scan?: File })[];
}

export interface CreatedPriceApprovalRecord {
  row: HubRow;
  financials?: PriceApprovalFinancials;
  calculated?: CalculatedPriceFinancials;
  items: EquipmentLineItem[];
  meta?: PriceApprovalRecordMeta;
}

export interface LatestProjectQuotation {
  approvalId: string;
  code: string;
  title: string;
  customerName: string;
  linkedProjectId?: string;
  status: string;
  date: string;
  salesAmount: number;
  purchaseAmount?: number;
  marginRate?: number;
  salesDiscountRate?: number;
  purchaseDiscountRate?: number;
  brand?: string;
  items?: EquipmentLineItem[];
}

function safeNum(value: unknown, fallback = 0): number {
  if (value == null || (typeof value === 'string' && !value.trim())) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function round1(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round((n + Number.EPSILON) * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function getErrMessage(err: unknown): string {
  return err instanceof Error ? err.message : '价格审批接口暂不可用，已切换本地测算';
}

function computeTaxBasis(
  items: EquipmentLineItem[],
  payments: PurchasePaymentLine[],
  expenseEstimate: number,
  redlineRate: number,
  mode: PriceTaxMode,
  opts: Required<Omit<CalculatePriceOptions, 'taxMode'>>
): { summary: TaxBasisFinancialSummary; lines: CalculatedLineFinancial[] } {
  const strip = (amount: number, taxRate: number) =>
    mode === 'excl' ? amount / (1 + Math.max(0, taxRate) / 100) : amount;

  let paidListTotal = 0;
  let allListTotalForCost = 0;
  let salesTotal = 0;
  let itemsCostTotal = 0;
  let giftCostTotal = 0;
  let strategicSalesTotal = 0;

  const lines: CalculatedLineFinancial[] = items.map((item) => {
    const qty = Math.max(0, safeNum(item.qty, 0));
    const taxRate = Math.max(0, safeNum(item.taxRate, opts.defaultTaxRate));
    const isGift = Boolean(item.isGift);
    const isStrategic = Boolean(item.isStrategic);

    const rawUnitPrice = Math.max(0, safeNum(item.unitPrice, 0));
    const rawListPrice =
      item.listPrice !== undefined
        ? Math.max(0, safeNum(item.listPrice, 0))
        : rawUnitPrice > 0
        ? round2(rawUnitPrice / opts.defaultListDiscount)
        : 0;
    const rawCostPrice =
      item.costPrice !== undefined
        ? Math.max(0, safeNum(item.costPrice, 0))
        : isGift
        ? round2(rawListPrice * 0.6)
        : round2(rawUnitPrice * opts.defaultCostRatio);

    const listUnitPrice = round2(strip(rawListPrice, taxRate));
    const costUnitPrice = round2(strip(rawCostPrice, taxRate));
    // 硬性财务约束：赠送项对客销售额严格记 0，但采购成本 100% 计入总成本
    const salesUnitPrice = isGift ? 0 : round2(strip(rawUnitPrice, taxRate));

    const lineListTotal = round2(strip(qty * rawListPrice, taxRate));
    const lineCostTotal = round2(strip(qty * rawCostPrice, taxRate));
    const lineSalesTotal = isGift ? 0 : round2(strip(qty * rawUnitPrice, taxRate));
    const lineGrossProfit = round2(lineSalesTotal - lineCostTotal);

    const lineSalesDiscountRate =
      isGift || lineListTotal <= 0 ? 0 : round1((lineSalesTotal / lineListTotal) * 100);
    const lineMarginRate =
      lineSalesTotal > 0 ? round1((lineGrossProfit / lineSalesTotal) * 100) : 0;

    if (!isGift) {
      paidListTotal += lineListTotal;
      salesTotal += lineSalesTotal;
      if (isStrategic) {
        strategicSalesTotal += lineSalesTotal;
      }
    } else {
      giftCostTotal += lineCostTotal;
    }

    allListTotalForCost += lineListTotal;
    itemsCostTotal += lineCostTotal;

    return {
      id: item.id,
      item,
      qty,
      taxRate,
      isGift,
      isStrategic,
      listUnitPrice,
      costUnitPrice,
      salesUnitPrice,
      lineListTotal,
      lineCostTotal,
      lineSalesTotal,
      lineGrossProfit,
      lineSalesDiscountRate,
      lineMarginRate,
    };
  });

  const paymentsRawTotal = payments.reduce(
    (sum, p) => sum + Math.max(0, safeNum(p.purchaseAmount, 0)),
    0
  );
  const paymentsAdjustedTotal =
    mode === 'excl'
      ? round2(paymentsRawTotal / (1 + Math.max(0, opts.defaultTaxRate) / 100))
      : round2(paymentsRawTotal);

  const salesStandardPriceTotal = round2(paidListTotal);
  const salesAmount = round2(salesTotal);
  // 若明细行存在则以明细行总采购成本为准（100% 涵盖赠送项采购成本），无明细行时兜底采购付款表
  const purchaseTotalAmount =
    items.length > 0 ? round2(itemsCostTotal) : paymentsAdjustedTotal;
  const giftCostAmount = round2(giftCostTotal);
  const estimatedExpenseAmount = round2(Math.max(0, safeNum(expenseEstimate, 0)));

  // 净毛利允许为负值，完整暴露亏损单或赠品侵蚀毛利风险
  const grossProfitAmount = round2(salesAmount - purchaseTotalAmount - estimatedExpenseAmount);
  const grossMarginRate =
    salesAmount > 0 ? round1((grossProfitAmount / salesAmount) * 100) : 0;
  const marginRedlineDiff = round1(grossMarginRate - redlineRate);

  const strategicSalesAmount = round2(strategicSalesTotal);
  const strategicProductRatio =
    salesAmount > 0 ? round1((strategicSalesAmount / salesAmount) * 100) : 0;

  const salesDiscountRate =
    salesStandardPriceTotal > 0
      ? round1((salesAmount / salesStandardPriceTotal) * 100)
      : salesAmount > 0
      ? 100
      : 0;

  // 采购综合折扣：优先按付款明细加权，否则按全量明细成本/目录价计算
  let avgPurchaseDiscountRate = 0;
  const weightedPaymentNumerator = payments.reduce((sum, p) => {
    const amt = Math.max(0, safeNum(p.purchaseAmount, 0));
    const disc = Math.max(0, safeNum(p.purchaseDiscountRate, 0));
    return sum + amt * disc;
  }, 0);

  if (paymentsRawTotal > 0 && weightedPaymentNumerator > 0) {
    avgPurchaseDiscountRate = round1(weightedPaymentNumerator / paymentsRawTotal);
  } else if (allListTotalForCost > 0) {
    avgPurchaseDiscountRate = round1((purchaseTotalAmount / allListTotalForCost) * 100);
  }

  const discountSpread = round1(salesDiscountRate - avgPurchaseDiscountRate);

  // 瀑布构成比例（安全处理零销售额与亏损边界，总和绝不溢出 100%）
  const waterfallBase = Math.max(
    salesAmount,
    purchaseTotalAmount + estimatedExpenseAmount,
    1
  );
  const purchaseSharePct = Math.min(
    100,
    Math.max(0, Math.round((purchaseTotalAmount / waterfallBase) * 100))
  );
  const expenseSharePct = Math.min(
    100 - purchaseSharePct,
    Math.max(0, Math.round((estimatedExpenseAmount / waterfallBase) * 100))
  );
  const profitSharePct =
    grossProfitAmount > 0
      ? Math.max(0, 100 - purchaseSharePct - expenseSharePct)
      : 0;

  const isHealthy = salesAmount > 0 && grossProfitAmount * 100 >= salesAmount * redlineRate;
  const requiresExecutiveApproval = !isHealthy;
  const isSpecialPrice: '特价单' | '正价单' =
    payments.some(row => row.isSpecialPurchase || row.vendorApprovalNo?.trim()) ||
    (salesStandardPriceTotal > 0 && salesAmount * 100 < opts.specialDiscountThreshold * salesStandardPriceTotal)
      ? '特价单'
      : '正价单';

  return {
    summary: {
      salesStandardPriceTotal,
      salesAmount,
      purchaseTotalAmount,
      giftCostAmount,
      estimatedExpenseAmount,
      grossProfitAmount,
      grossMarginRate,
      marginRedlineDiff,
      strategicSalesAmount,
      strategicProductRatio,
      salesDiscountRate,
      avgPurchaseDiscountRate,
      discountSpread,
      purchaseSharePct,
      expenseSharePct,
      profitSharePct,
      isHealthy,
      requiresExecutiveApproval,
      isSpecialPrice,
    },
    lines,
  };
}

/**
 * 确定性价格审批损益精算纯函数（无副作用、防除零 NaN）
 * - 赠送项（isGift = true）对客销售额记 0，采购成本 100% 计入总成本扣减净毛利
 * - 同步输出毛利额、综合毛利率、红线差值、战略产品占比、双折扣对比与含税/未税双口径
 */
export function calculatePriceFinancials(
  items: EquipmentLineItem[] = [],
  payments: PurchasePaymentLine[] = [],
  expenseEstimate = 0,
  redlineRate?: number,
  options: CalculatePriceOptions = {}
): CalculatedPriceFinancials {
  const safeItems = Array.isArray(items) ? items : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const cachedPricing = getCachedPricingRuleSet();
  const dynamicRedline = resolveMarginRedlinePct({ items: safeItems });
  const safeRedline =
    redlineRate === undefined || redlineRate === DEFAULT_MARGIN_REDLINE
      ? Math.max(0, safeNum(dynamicRedline, DEFAULT_MARGIN_REDLINE))
      : Math.max(0, safeNum(redlineRate, dynamicRedline));
  const safeExpense = Math.max(0, safeNum(expenseEstimate, 0));
  const taxMode: PriceTaxMode = options.taxMode || 'incl';

  const resolvedOpts = {
    defaultCostRatio:
      options.defaultCostRatio !== undefined ? safeNum(options.defaultCostRatio, 0.72) : 0.72,
    defaultListDiscount:
      options.defaultListDiscount !== undefined && safeNum(options.defaultListDiscount, 0.78) > 0
        ? safeNum(options.defaultListDiscount, 0.78)
        : 0.78,
    specialDiscountThreshold:
      options.specialDiscountThreshold !== undefined
        ? safeNum(options.specialDiscountThreshold, DEFAULT_SPECIAL_DISCOUNT_THRESHOLD)
        : safeNum(cachedPricing.specialDiscountThresholdPct, DEFAULT_SPECIAL_DISCOUNT_THRESHOLD),
    defaultTaxRate:
      options.defaultTaxRate !== undefined
        ? safeNum(options.defaultTaxRate, DEFAULT_TAX_RATE)
        : safeNum(cachedPricing.defaultTaxRate, DEFAULT_TAX_RATE),
  };

  const inclCalc = computeTaxBasis(
    safeItems,
    safePayments,
    safeExpense,
    safeRedline,
    'incl',
    resolvedOpts
  );
  const exclCalc = computeTaxBasis(
    safeItems,
    safePayments,
    safeExpense,
    safeRedline,
    'excl',
    resolvedOpts
  );

  const active = taxMode === 'excl' ? exclCalc : inclCalc;
  const giftCount = safeItems.filter((it) => Boolean(it.isGift)).length;
  const strategicCount = safeItems.filter((it) => !it.isGift && Boolean(it.isStrategic)).length;
  const paymentsTotalAmount = round2(
    safePayments.reduce((s, p) => s + Math.max(0, safeNum(p.purchaseAmount, 0)), 0)
  );
  const primaryPurchaseCycle = safePayments[0]?.paymentCycle || (API_MODE === 'remote' ? '—' : '货到 15 天电汇');
  const hasSpecialPurchase = safePayments.some((p) => Boolean(p.isSpecialPurchase));

  return {
    ...active.summary,
    taxMode,
    companyMarginRedline: safeRedline,
    giftCount,
    strategicCount,
    totalItemCount: safeItems.length,
    paymentsTotalAmount,
    primaryPurchaseCycle,
    hasSpecialPurchase,
    incl: inclCalc.summary,
    excl: exclCalc.summary,
    lineResults: active.lines,
  };
}

/**
 * 汇总价格审批台账结构指标（供台账视图与决策舱复用）
 */
export function summarizePriceApprovals(
  rows: HubRow[],
  redlineRate?: number,
  details?: Record<string, PriceApprovalRecordMeta>
): PriceApprovalSummaryStats {
  const cachedPricing = getCachedPricingRuleSet();
  const effectiveRedline =
    redlineRate === undefined || redlineRate === DEFAULT_MARGIN_REDLINE
      ? resolveMarginRedlinePct()
      : safeNum(redlineRate, resolveMarginRedlinePct());
  const specialThreshold = safeNum(
    cachedPricing.specialDiscountThresholdPct,
    DEFAULT_SPECIAL_DISCOUNT_THRESHOLD
  );
  const totalCount = rows.length;
  const denom = Math.max(1, totalCount);
  const specialCount = rows.filter(
    (r) => r.isSpecialPrice ?? (r.salesDiscountRate != null && r.salesDiscountRate < specialThreshold)
  ).length;
  const normalCount = totalCount - specialCount;
  const selfCount = rows.filter((r) => r.businessType !== '过单').length;
  const passCount = totalCount - selfCount;
  const ourSvcCount = rows.filter((r) => (r.serviceType || '我司服务') === '我司服务').length;
  const vendorSvcCount = rows.filter((r) => r.serviceType === '原厂服务').length;
  const belowRedlineCount = rows.filter(
    (r) =>
      details?.[r.id]?.belowRedline ??
      (r.marginRate != null &&
        r.marginRate <
          (details?.[r.id]?.redlineRate ??
            resolveMarginRedlinePct({ vendorBrand: r.brand }) ??
            effectiveRedline))
  ).length;

  const totalSalesAmount = round2(rows.reduce((s, r) => s + Math.max(0, safeNum(r.amount, 0)), 0));
  const complete = rows.every(r => r.purchaseAmount != null && r.marginRate != null &&
    (!details || details[r.id]?.netMargin != null));
  const totalPurchaseAmount = complete
    ? round2(rows.reduce((sum, r) => sum + r.purchaseAmount!, 0))
    : undefined;
  const totalGrossProfit = complete
    ? round2(rows.reduce((sum, r) => sum + (details?.[r.id]?.netMargin ?? (r.amount ?? 0) * r.marginRate! / 100), 0))
    : undefined;
  const avgMarginRate = totalGrossProfit != null && totalSalesAmount > 0
    ? round1((totalGrossProfit / totalSalesAmount) * 100)
    : undefined;

  const ourSvcPct = Math.round((ourSvcCount / denom) * 100);
  const vendorSvcPct = Math.round((vendorSvcCount / denom) * 100);

  return {
    totalCount,
    specialCount,
    normalCount,
    specialPct: Math.round((specialCount / denom) * 100),
    normalPct: Math.round((normalCount / denom) * 100),
    belowRedlineCount,
    selfCount,
    passCount,
    selfPct: Math.round((selfCount / denom) * 100),
    passPct: Math.round((passCount / denom) * 100),
    ourSvcPct,
    vendorSvcPct,
    otherSvcPct: Math.max(0, 100 - ourSvcPct - vendorSvcPct),
    totalSalesAmount,
    totalPurchaseAmount,
    totalGrossProfit,
    avgMarginRate,
  };
}

function inferServiceType(row: HubRow): PriceApprovalFinancials['serviceType'] {
  const raw = row.serviceType || row.extra || '';
  if (raw.includes('原厂服务')) return '原厂服务';
  if (raw.includes('总代服务')) return '总代服务';
  if (raw.includes('第三方服务')) return '第三方服务';
  if (raw.includes('无服务')) return '无服务';
  return '我司服务';
}

/**
 * 统一解析价格审批单据的含税核心损益口径（列表与抽屉共用同一口径，确保零偏差）
 */
export function resolvePriceRowMetrics(
  row: HubRow,
  meta?: PriceApprovalRecordMeta
): ResolvedPriceRowMetrics {
  const cachedPricing = getCachedPricingRuleSet();
  const fallbackRedline = resolveMarginRedlinePct({
    vendorBrand: row.brand,
    items: meta?.items,
  });
  const salesAmount = Math.max(0, round2(safeNum(meta?.backendIncl?.salesAmount ?? row.amount, 0)));
  const redlineRate = safeNum(
    meta?.redlineRate ?? meta?.backendIncl?.companyMarginRedline,
    fallbackRedline
  );
  const masked = Boolean(meta?.masked || (API_MODE === 'remote' && !meta?.backendIncl));

  let purchaseAmount = 0;
  let expenseEstimate = 0;
  let grossProfitAmount = 0;
  let marginRate = 0;

  if (!masked) {
    if (meta?.backendIncl) {
      purchaseAmount = Math.max(0, round2(meta.backendIncl.purchaseTotalAmount));
      expenseEstimate = Math.max(0, round2(meta.backendIncl.estimatedExpenseAmount));
      grossProfitAmount = round2(meta.backendIncl.grossProfitAmount);
      marginRate = round1(meta.backendIncl.grossMarginRate);
    } else if (meta?.netMargin !== undefined && meta?.expenseEstimate !== undefined) {
      purchaseAmount = Math.max(0, round2(safeNum(row.purchaseAmount, 0)));
      expenseEstimate = Math.max(0, round2(meta.expenseEstimate));
      grossProfitAmount = round2(meta.netMargin);
      marginRate =
        row.marginRate !== undefined
          ? round1(safeNum(row.marginRate, 0))
          : salesAmount > 0
          ? round1((grossProfitAmount / salesAmount) * 100)
          : 0;
    } else {
      marginRate = round1(safeNum(row.marginRate, 24.5));
      purchaseAmount =
        row.purchaseAmount !== undefined
          ? Math.max(0, round2(safeNum(row.purchaseAmount, 0)))
          : round2(salesAmount * (1 - marginRate / 100));
      if (row.purchaseAmount !== undefined && row.marginRate !== undefined) {
        expenseEstimate = Math.max(
          0,
          round2(salesAmount - purchaseAmount - (salesAmount * marginRate) / 100)
        );
      } else {
        expenseEstimate = round2(salesAmount * 0.025);
      }
      grossProfitAmount = round2(salesAmount - purchaseAmount - expenseEstimate);
      if (salesAmount > 0 && row.marginRate === undefined) {
        marginRate = round1((grossProfitAmount / salesAmount) * 100);
      }
    }
  }

  const salesDiscountRate = round1(
    safeNum(row.salesDiscountRate, API_MODE === 'remote' ? 0 : marginRate < 20 ? 74.5 : 81.2)
  );
  const purchaseDiscountRate = round1(safeNum(row.purchaseDiscountRate, API_MODE === 'remote' ? 0 : 56.8));
  const isBelowRedline = meta?.belowRedline ?? (!masked && marginRate < redlineRate);
  const specialThreshold = safeNum(
    cachedPricing.specialDiscountThresholdPct,
    DEFAULT_SPECIAL_DISCOUNT_THRESHOLD
  );
  const isSpecialPrice = Boolean(row.isSpecialPrice ?? salesDiscountRate < specialThreshold);

  return {
    salesAmount,
    purchaseAmount,
    expenseEstimate,
    grossProfitAmount,
    marginRate,
    salesDiscountRate,
    purchaseDiscountRate,
    redlineRate,
    isBelowRedline,
    isSpecialPrice,
    serviceType: inferServiceType(row),
    masked,
  };
}

function getBrandDefaultProduct(brand?: string): {
  brand: string;
  productName: string;
  model: string;
  spec: string;
} {
  const b = (brand || '').trim();
  if (b.includes('华为')) {
    return {
      brand: '华为',
      productName: '数据中心核心交换机 / 安全网关',
      model: 'CE12804S / USG6635E',
      spec: '双主控冗余 / 万兆光口*24',
    };
  }
  if (b.includes('IP-guard') || b.includes('IPG')) {
    return {
      brand: 'IP-guard',
      productName: '终端安全加密与数据防泄密套件',
      model: 'IPG-DLP-ENT',
      spec: '全模块授权 / 含 3 年原厂升级',
    };
  }
  if (b.includes('长亭')) {
    return {
      brand: '长亭',
      productName: '雷池 WAF 与全流量态势感知探针',
      model: 'SafeLine-NG-40G',
      spec: '40G 检测吞吐 / 双电源冗余',
    };
  }
  return {
    brand: b || '深信服',
    productName: '下一代应用防火墙 / 超融合安全底座',
    model: 'AF-1000-FH2800',
    spec: '万兆光口*8 / 含3年规则库',
  };
}

/**
 * 为未传入明细行的单据合成精确自洽的默认报价明细与上游付款行
 */
export function buildDefaultPriceDecisionBundle(params: {
  docNo: string;
  projectName: string;
  brand?: string;
  salesAmount: number;
  purchaseAmount?: number;
  marginRate?: number;
  salesDiscountRate?: number;
  purchaseDiscountRate?: number;
  expenseEstimate?: number;
  redlineRate?: number;
  financials?: PriceApprovalFinancials;
  items?: EquipmentLineItem[];
}): {
  items: EquipmentLineItem[];
  purchaseLines: PurchasePaymentLine[];
  expenseEstimate: number;
  redlineRate: number;
  meta: Pick<
    PriceApprovalFinancials,
    | 'projectType'
    | 'customerTier'
    | 'customerPaymentHabit'
    | 'salesPaymentCycle'
    | 'serviceType'
    | 'applyReason'
  >;
} {
  const f = params.financials;
  const dynamicRedline = resolveMarginRedlinePct({
    vendorBrand: params.brand,
    items: params.items,
  });
  const redlineRate = safeNum(
    params.redlineRate ?? f?.companyMarginRedline,
    dynamicRedline
  );
  const salesAmt = Math.max(0, safeNum(f?.salesAmount ?? params.salesAmount, 0));
  const targetMargin = safeNum(f?.grossMarginRate ?? params.marginRate, 24.5);
  const hasExplicitPurchase = (f?.purchaseTotalAmount ?? params.purchaseAmount) !== undefined;
  const purchaseAmt = Math.max(
    0,
    safeNum(
      f?.purchaseTotalAmount ?? params.purchaseAmount,
      Math.max(0, Math.round(salesAmt * (1 - targetMargin / 100) - Math.round(salesAmt * 0.025)))
    )
  );
  // 若外部传入了销售额、采购成本与目标毛利率，则反推一致的预估费用，确保列表与抽屉含税毛利 100% 统一
  const derivedExpense =
    hasExplicitPurchase && (f?.grossMarginRate ?? params.marginRate) !== undefined
      ? Math.max(0, Math.round(salesAmt - purchaseAmt - (salesAmt * targetMargin) / 100))
      : Math.round(salesAmt * 0.025);
  const expenseEstimate = Math.max(
    0,
    safeNum(params.expenseEstimate ?? f?.estimatedExpenseAmount, API_MODE === 'remote' ? 0 : derivedExpense)
  );
  const salesDiscount =
    safeNum(f?.salesDiscountRate ?? params.salesDiscountRate, 78.5) || 78.5;
  const purchaseDiscount =
    safeNum(f?.avgPurchaseDiscountRate ?? params.purchaseDiscountRate, 56.8) || 56.8;
  const standardTotal =
    f?.salesStandardPriceTotal ??
    (salesDiscount > 0 ? Math.round(salesAmt / (salesDiscount / 100)) : salesAmt);

  const primaryProduct = getBrandDefaultProduct(params.brand);
  const items: EquipmentLineItem[] =
    API_MODE === 'remote' ? params.items ?? [] : params.items && params.items.length > 0
      ? params.items
      : [
          {
            id: 'eq-auto-1',
            brand: primaryProduct.brand,
            productName: primaryProduct.productName,
            invoiceName: '网络安全硬件设备',
            model: primaryProduct.model,
            spec: primaryProduct.spec,
            unit: '台',
            qty: 2,
            listPrice: Math.round((standardTotal * 0.65) / 2),
            costPrice: Math.round((purchaseAmt * 0.65) / 2),
            unitPrice: Math.round((salesAmt * 0.65) / 2),
            taxRate: 13,
            isStrategic: true,
            isGift: false,
          },
          {
            id: 'eq-auto-2',
            brand: primaryProduct.brand === '华为' ? '深信服' : '华为',
            productName: '原厂标准安装调测与 3 年金牌维保服务',
            invoiceName: '技术服务费',
            model: 'SVC-GOLD-3Y',
            spec: '7x24 响应 / 季度健康巡检',
            unit: '项',
            qty: 1,
            listPrice: Math.max(0, standardTotal - Math.round((standardTotal * 0.65) / 2) * 2),
            costPrice: Math.max(0, purchaseAmt - Math.round((purchaseAmt * 0.65) / 2) * 2),
            unitPrice: Math.max(0, salesAmt - Math.round((salesAmt * 0.65) / 2) * 2),
            taxRate: 6,
            isStrategic: false,
            isGift: false,
          },
        ];

  const docSuffix = params.docNo.slice(-6) || '261201';
  const purchaseLines: PurchasePaymentLine[] =
    API_MODE === 'remote' ? f?.purchaseLines ?? [] : f?.purchaseLines && f.purchaseLines.length > 0
      ? f.purchaseLines
      : [
          {
            id: 'pl-auto-1',
            supplierName: `${primaryProduct.brand}科技 / 核心总代渠道`,
            supplierContact: '林经理',
            supplierPhone: '13823118890',
            brandLine: items[0]?.brand || primaryProduct.brand,
            paymentCycle: '货到 15 天电汇',
            isSpecialPurchase: purchaseDiscount < 65,
            purchaseDiscountRate: purchaseDiscount,
            purchaseAmount: Math.round(purchaseAmt * 0.72),
            vendorApprovalNo: `VDR-${docSuffix}-A`,
            customOrderNo: `PO-${docSuffix}-01`,
          },
          {
            id: 'pl-auto-2',
            supplierName: '神州数码（深圳）有限公司',
            supplierContact: '周总监',
            supplierPhone: '13922886612',
            brandLine: '配件与原厂维保服务',
            paymentCycle: '月结 30 天',
            isSpecialPurchase: false,
            purchaseDiscountRate: round1(Math.min(75, purchaseDiscount + 4.5)),
            purchaseAmount: Math.max(0, purchaseAmt - Math.round(purchaseAmt * 0.72)),
            vendorApprovalNo: `VDR-${docSuffix}-B`,
            customOrderNo: `PO-${docSuffix}-02`,
          },
        ];

  return {
    items,
    purchaseLines,
    expenseEstimate,
    redlineRate,
    meta: {
      projectType: f?.projectType || (params.projectName.includes('续') ? '续费维保' : '新签销售'),
      customerTier: f?.customerTier ?? '',
      customerPaymentHabit: f?.customerPaymentHabit ?? '',
      salesPaymentCycle: f?.salesPaymentCycle || '—',
      serviceType: f?.serviceType || '我司服务',
      applyReason: f?.applyReason || '',
    },
  };
}

function filterLocalApprovals(rows: HubRow[], params: PriceApprovalListParams): HubRow[] {
  return rows.filter((row) => {
    if (params.linkedProjectId && row.linkedProjectId !== params.linkedProjectId) return false;
    if (params.customer && row.customer !== params.customer) return false;
    if (params.status && params.status !== '全部' && row.status !== params.status) return false;
    if (params.brand && params.brand !== '全部' && row.brand !== params.brand) return false;
    if (params.businessType && params.businessType !== '全部') {
      const bt = row.businessType || '自产';
      if (bt !== params.businessType) return false;
    }
    if (params.serviceType && params.serviceType !== '全部') {
      const st = row.serviceType || '我司服务';
      if (st !== params.serviceType) return false;
    }
    if (
      params.belowRedlineOnly &&
      safeNum(row.marginRate, 24) >= resolveMarginRedlinePct({ vendorBrand: row.brand })
    ) {
      return false;
    }
    if (params.keyword?.trim()) {
      const q = params.keyword.trim().toLowerCase();
      const hay = `${row.code} ${row.title} ${row.customer} ${row.owner} ${row.brand || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function buildQueryString(params: Record<string, string | boolean | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部') {
      search.set(k, String(v));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function mapBackendStatusToZh(status?: string): string {
  switch ((status || '').trim().toLowerCase()) {
    case 'draft':
      return '审批草稿';
    case 'pending':
      return '审批中';
    case 'approved':
      return '审批完成';
    case 'rejected':
      return '已驳回';
    case 'cancelled':
      return '已作废';
    default:
      return status || '审批中';
  }
}

function backendRateToPercent(val: string | number | undefined, fallback = 0): number {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  // 服务端始终返回比率，亏损超过销售额时毛利率可小于 -1。
  return round1(n * 100);
}

function hasNumber(value: unknown): boolean {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
    Number.isFinite(Number(value));
}

function adaptBackendFinancialBasis(
  dto: BackendFinancialSummaryDTO | null | undefined
): BackendCalculatedBasis | undefined {
  if (!dto || ![dto.salesTotal, dto.purchaseCost, dto.expenseEstimate, dto.netMargin, dto.marginRate, dto.redlineRate].every(hasNumber)) {
    return undefined;
  }
  const salesAmount = round2(Number(dto.salesTotal));
  const purchaseTotalAmount = round2(Number(dto.purchaseCost));
  const estimatedExpenseAmount = round2(Number(dto.expenseEstimate));
  const grossProfitAmount = round2(Number(dto.netMargin));
  const grossMarginRate = backendRateToPercent(dto.marginRate);
  const companyMarginRedline = backendRateToPercent(
    dto.redlineRate,
    resolveMarginRedlinePct()
  );
  const strategicSalesAmount = round2(safeNum(dto.strategicAmount, 0));
  const strategicProductRatio =
    salesAmount > 0 ? round1((strategicSalesAmount / salesAmount) * 100) : 0;

  return {
    salesAmount,
    purchaseTotalAmount,
    estimatedExpenseAmount,
    grossProfitAmount,
    grossMarginRate,
    companyMarginRedline,
    marginRedlineDiff: round1(grossMarginRate - companyMarginRedline),
    strategicSalesAmount,
    strategicProductRatio,
    belowRedline: Boolean(dto.belowRedline),
    isSpecial: Boolean(dto.isSpecial),
  };
}

function isBackendPriceApprovalDTO(raw: unknown): raw is BackendPriceApprovalDTO {
  if (!raw || typeof raw !== 'object') return false;
  const rec = raw as Record<string, unknown>;
  return 'approvalNo' in rec || 'salesTotal' in rec || 'projectName' in rec;
}

export function adaptBackendPriceApproval(dto: BackendPriceApprovalDTO): {
  row: HubRow;
  meta: PriceApprovalRecordMeta;
} {
  const backendIncl = adaptBackendFinancialBasis(dto);
  const masked = !backendIncl;
  const backendExcl = masked ? undefined : adaptBackendFinancialBasis(dto.excl);

  const items: EquipmentLineItem[] | undefined =
    Array.isArray(dto.items) && dto.items.length > 0
      ? dto.items.map((it, idx) => ({
          id: `${dto.id}-item-${idx + 1}`,
          brand: it.vendorBrand || dto.brand || '',
          productName: it.productLine || it.productModel || '产品报价明细',
          invoiceName: it.productLine || '信息安全产品',
          model: it.productModel || '-',
          spec: it.serviceYears ? `含 ${it.serviceYears} 年维保服务` : '标准配置',
          unit: '台',
          qty: Math.max(1, safeNum(it.quantity, 1)),
          listPrice: safeNum(it.listPrice, 0),
          costPrice:
            !masked && hasNumber(it.purchaseUnitPrice)
              ? safeNum(it.purchaseUnitPrice, 0)
              : undefined,
          unitPrice: safeNum(it.salesUnitPrice, 0),
          taxRate: backendRateToPercent(it.taxRate, 13),
          isStrategic: Boolean(it.isStrategic),
          isGift: Boolean(it.isGift),
          serviceYears: it.serviceYears,
        }))
      : undefined;

  const purchaseLines: QuotedPayment[] | undefined =
    !masked && Array.isArray(dto.payments)
      ? dto.payments.map((p, idx) => ({
          id: dto.id + '-pay-' + (p.id || idx + 1),
          approvalId: dto.id,
          paymentId: p.id,
          voucher: p.voucher,
          canUploadVoucher: p.canUploadVoucher,
          supplierName: p.supplierName?.trim() || '—',
          supplierContact: '',
          supplierPhone: '',
          brandLine: p.brandLine?.trim() || '—',
          paymentCycle: p.paymentCycle?.trim() || '',
          isSpecialPurchase: Boolean(p.isSpecialPurchase),
          purchaseDiscountRate: backendRateToPercent(p.purchaseDiscountRate, Number.NaN),
          purchaseAmount: hasNumber(p.purchaseAmount) ? round2(Number(p.purchaseAmount)) : Number.NaN,
          vendorApprovalNo: p.vendorApprovalNo?.trim() || undefined,
        }))
      : masked ? undefined : [];

  const salesAmount = round2(safeNum(dto.salesTotal, 0));
  const purchaseAmount = masked ? undefined : round2(safeNum(dto.purchaseCost, 0));
  const expenseEstimate = round2(safeNum(dto.expenseEstimate, 0));
  const netMargin = masked ? undefined : round2(safeNum(dto.netMargin, 0));
  const marginRate = masked ? undefined : backendRateToPercent(dto.marginRate, 0);
  const redlineRate = backendRateToPercent(
    dto.redlineRate,
    resolveMarginRedlinePct({ vendorBrand: dto.brand, items })
  );
  const salesDiscountRate = hasNumber(dto.salesDiscountRate)
    ? backendRateToPercent(dto.salesDiscountRate) : undefined;
  const purchaseDiscountRate = !masked && hasNumber(dto.purchaseDiscountRate)
    ? backendRateToPercent(dto.purchaseDiscountRate) : undefined;
  const brand = dto.brand || items?.[0]?.brand || undefined;
  const dateStr = dto.createdAt ? String(dto.createdAt).slice(0, 10) : getTodayStr();
  const status = mapBackendStatusToZh(dto.status);

  const financials: PriceApprovalFinancials | undefined = !masked
    ? {
        projectType: (dto.projectName || '').includes('续') ? '续费维保' : '新签销售',
        salesStandardPriceTotal:
          salesDiscountRate != null && salesDiscountRate > 0
            ? round2(salesAmount / (salesDiscountRate / 100))
            : salesAmount,
        salesAmount,
        salesDiscountRate: salesDiscountRate ?? Number.NaN,
        isSpecialPrice: dto.isSpecial ? '特价单' : '正价单',
        purchaseTotalAmount: purchaseAmount ?? 0,
        avgPurchaseDiscountRate: purchaseDiscountRate ?? Number.NaN,
        estimatedExpenseAmount: expenseEstimate,
        grossProfitAmount: netMargin ?? 0,
        grossMarginRate: marginRate ?? 0,
        companyMarginRedline: redlineRate,
        customerTier: '',
        customerPaymentHabit: '',
        salesPaymentCycle: dto.salesPaymentCycle?.trim() || '',
        serviceType: dto.serviceType || '我司服务',
        applyReason: dto.applyReason || '',
        purchaseLines: purchaseLines || [],
      }
    : undefined;

  const row: HubRow = {
    id: dto.id,
    code: dto.approvalNo || dto.id,
    title: dto.title || dto.projectName || '价格审批单',
    customer: dto.customerName || '-',
    owner: dto.ownerName || dto.ownerId || '未知',
    amount: salesAmount,
    purchaseAmount,
    marginRate,
    salesDiscountRate,
    purchaseDiscountRate,
    isSpecialPrice: Boolean(dto.isSpecial),
    businessType: dto.businessType || '自产',
    serviceType: dto.serviceType || '我司服务',
    brand,
    status,
    date: dateStr,
    linkedProjectId: dto.projectId,
    extra: dto.currentNodeName
      ? `当前审批：${dto.currentNodeName}`
      : dto.belowRedline
      ? `低于 ${redlineRate.toFixed(1)}% 红线，需总经理终审`
      : dto.isSpecial
      ? '特价审批单'
      : '正价审批单',
  };

  const pendingAction =
    dto.pendingTaskAction === 'approve' || dto.pendingTaskAction === 'forceComplete'
      ? dto.pendingTaskAction
      : undefined;

  const meta: PriceApprovalRecordMeta = {
    id: dto.id,
    source: 'remote',
    workflowId: dto.workflowId || undefined,
    pendingTaskId: dto.pendingTaskId || undefined,
    pendingTaskAction: pendingAction,
    currentNodeName: dto.currentNodeName || undefined,
    expenseEstimate,
    netMargin,
    redlineRate,
    strategicAmount: round2(safeNum(dto.strategicAmount, 0)),
    belowRedline: Boolean(dto.belowRedline),
    masked,
    items,
    purchaseLines,
    financials,
    backendIncl,
    backendExcl,
  };

  return { row, meta };
}

/**
 * 查询价格审批台账列表与结构汇总
 * GET /api/v1/sales/price-approvals
 */
export async function listPriceApprovals(
  params: PriceApprovalListParams = {},
  fallbackRows: HubRow[] = INITIAL_HUB_DATA.priceApproval || [],
  signal?: AbortSignal
): Promise<ApiCallResult<PriceApprovalListPayload>> {
  const localFiltered = filterLocalApprovals(fallbackRows, params);
  const localPayload: PriceApprovalListPayload = {
    items: localFiltered,
    summary: summarizePriceApprovals(localFiltered),
    detailsById: {},
    remoteHasRows: false,
  };

  if (API_MODE !== 'remote') {
    return { data: localPayload, source: 'mock' };
  }

  void loadPricingRulesConfig(false, signal);

  try {
    const qs = buildQueryString({
      keyword: params.keyword,
      status: params.status,
      brand: params.brand,
      businessType: params.businessType,
      serviceType: params.serviceType,
      linkedProjectId: params.linkedProjectId,
      customer: params.customer,
      belowRedlineOnly: params.belowRedlineOnly ? true : undefined,
      pageSize: '100',
    });
    const res = await request<
      (HubRow | BackendPriceApprovalDTO)[] | Partial<PriceApprovalListPayload>
    >(`${PRICING_API_ENDPOINTS.list}${qs}`, { method: 'GET', signal });

    const rawList = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : [];

    if (res.meta && res.meta.pageSize > 0) {
      for (let page = 2; (page - 1) * res.meta.pageSize < res.meta.total; page++) {
        const next = await request<BackendPriceApprovalDTO[]>(
          PRICING_API_ENDPOINTS.list + qs + '&page=' + page, { signal }
        );
        rawList.push(...next.data);
      }
    }
    const detailsById: Record<string, PriceApprovalRecordMeta> = {};
    const adaptedItems: HubRow[] = rawList.map((entry) => {
      if (isBackendPriceApprovalDTO(entry)) {
        const adapted = adaptBackendPriceApproval(entry);
        detailsById[adapted.row.id] = adapted.meta;
        return adapted.row;
      }
      return entry as HubRow;
    });

    return {
      data: {
        items: adaptedItems,
        summary: summarizePriceApprovals(adaptedItems, resolveMarginRedlinePct(), detailsById),
        detailsById,
        remoteHasRows: true,
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: { items: [], summary: summarizePriceApprovals([]), detailsById: {} }, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 获取单条价格审批详情（含服务端含税/不含税双口径高精度核算、明细行、采购付款与待办任务）
 * GET /api/v1/sales/price-approvals/:id
 */
export async function getPriceApprovalDetail(
  id: string,
  fallbackRow?: HubRow,
  signal?: AbortSignal
): Promise<ApiCallResult<{ row?: HubRow; meta: PriceApprovalRecordMeta }>> {
  const localMeta: PriceApprovalRecordMeta = {
    id,
    source: 'local',
  };

  if (API_MODE !== 'remote') {
    return { data: { row: fallbackRow, meta: localMeta }, source: 'mock' };
  }

  try {
    const res = await request<BackendPriceApprovalDTO>(PRICING_API_ENDPOINTS.detail(id), {
      method: 'GET',
      signal,
    });
    if (res.data && isBackendPriceApprovalDTO(res.data)) {
      const adapted = adaptBackendPriceApproval(res.data);
      return { data: adapted, source: 'remote' };
    }
    throw new Error('未收到报价详情');
  } catch (err) {
    if (isAbortError(err)) throw err;
    return {
      data: { meta: localMeta },
      source: 'fallback',
      fallbackReason: getErrMessage(err),
    };
  }
}

/**
 * 服务端实时高精度双口径（含税 / 不含税）毛利红线测算
 * POST /api/v1/sales/price-approvals/calculate
 */
export async function previewPriceCalculation(
  payload: {
    items: EquipmentLineItem[];
    purchaseLines?: PurchasePaymentLine[];
    expenseEstimate: number;
    redlineRate?: number;
    taxMode: PriceTaxMode;
  },
  signal?: AbortSignal
): Promise<ApiCallResult<PriceApprovalPreviewResult>> {
  if (API_MODE === 'remote' && pricingRulesCache.loadedAt === 0) {
    await loadPricingRulesConfig(false, signal);
  }
  const dynamicRedline = resolveMarginRedlinePct({ items: payload.items });
  const redline =
    payload.redlineRate === undefined || payload.redlineRate === DEFAULT_MARGIN_REDLINE
      ? dynamicRedline
      : safeNum(payload.redlineRate, dynamicRedline);
  const cachedTaxRate = safeNum(getCachedPricingRuleSet().defaultTaxRate, DEFAULT_TAX_RATE);
  const localCalc = calculatePriceFinancials(
    payload.items,
    payload.purchaseLines || [],
    payload.expenseEstimate,
    redline,
    { taxMode: payload.taxMode }
  );

  const toBasis = (s: TaxBasisFinancialSummary): BackendCalculatedBasis => ({
    salesAmount: s.salesAmount,
    purchaseTotalAmount: s.purchaseTotalAmount,
    estimatedExpenseAmount: s.estimatedExpenseAmount,
    grossProfitAmount: s.grossProfitAmount,
    grossMarginRate: s.grossMarginRate,
    companyMarginRedline: redline,
    marginRedlineDiff: s.marginRedlineDiff,
    strategicSalesAmount: s.strategicSalesAmount,
    strategicProductRatio: s.strategicProductRatio,
    belowRedline: !s.isHealthy,
    isSpecial: s.isSpecialPrice === '特价单',
  });

  const localResult: PriceApprovalPreviewResult = {
    taxMode: payload.taxMode,
    incl: toBasis(localCalc.incl),
    excl: toBasis(localCalc.excl),
    salesDiscountRate: localCalc.salesDiscountRate,
    purchaseDiscountRate: localCalc.avgPurchaseDiscountRate,
  };

  if (API_MODE !== 'remote' || payload.items.length === 0) {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<{
      taxMode?: PriceTaxMode;
      incl?: BackendFinancialSummaryDTO;
      excl?: BackendFinancialSummaryDTO;
      salesDiscountRate?: string | number;
      purchaseDiscountRate?: string | number;
    }>(PRICING_API_ENDPOINTS.calculate, {
      method: 'POST',
      signal,
      body: JSON.stringify({
        taxMode: payload.taxMode,
        estimatedExpenseAmount: round2(Math.max(0, safeNum(payload.expenseEstimate, 0))),
        companyMarginRedline: redline,
        items: payload.items.map((it) => ({
          brand: it.brand,
          model: it.model,
          productLine: it.productName,
          qty: Math.max(1, Math.round(safeNum(it.qty, 1))),
          listPrice: round2(Math.max(0, safeNum(it.listPrice, it.unitPrice))),
          unitPrice: round2(Math.max(0, safeNum(it.unitPrice, 0))),
          costPrice: round2(Math.max(0, safeNum(it.costPrice, 0))),
          taxRate: safeNum(it.taxRate, cachedTaxRate),
          isStrategic: Boolean(it.isStrategic),
          isGift: Boolean(it.isGift),
          serviceYears: Math.max(0, Math.round(safeNum(it.serviceYears, 0))),
        })),
        purchaseLines: (payload.purchaseLines || []).map((p) => ({
          supplierName: p.supplierName,
          brandLine: p.brandLine,
          paymentCycle: p.paymentCycle,
          purchaseAmount: round2(Math.max(0, safeNum(p.purchaseAmount, 0))),
          purchaseDiscountRate: safeNum(p.purchaseDiscountRate, 0),
          isSpecialPurchase: Boolean(p.isSpecialPurchase),
          vendorApprovalNo: p.vendorApprovalNo || '',
        })),
      }),
    });

    const incl = adaptBackendFinancialBasis(res.data?.incl) || localResult.incl;
    const excl = adaptBackendFinancialBasis(res.data?.excl) || localResult.excl;
    return {
      data: {
        taxMode: res.data?.taxMode || payload.taxMode,
        incl,
        excl,
        salesDiscountRate:
          res.data?.salesDiscountRate !== undefined && res.data?.salesDiscountRate !== ''
            ? backendRateToPercent(res.data.salesDiscountRate, localResult.salesDiscountRate)
            : localResult.salesDiscountRate,
        purchaseDiscountRate:
          res.data?.purchaseDiscountRate !== undefined && res.data?.purchaseDiscountRate !== ''
            ? backendRateToPercent(
                res.data.purchaseDiscountRate,
                localResult.purchaseDiscountRate
              )
            : localResult.purchaseDiscountRate,
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

async function requestPricingJson<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<ApiResponse<T>> {
  const { timeoutMs = 15000, signal: externalSignal, ...fetchOpts } = options;
  const token = getAuthToken();
  const headers: HeadersInit = {
    ...(fetchOpts.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOpts.headers || {}),
  };

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOpts,
      headers,
      signal: controller.signal,
    });

    if (getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
    if (response.status === 401) {
      setAuthToken(null);
      window.dispatchEvent(new CustomEvent('oa:auth-expired'));
      throw new Error('登录状态已过期，请重新登录');
    }

    let payload: Partial<ApiResponse<T>> | null = null;
    try {
      payload = (await response.json()) as Partial<ApiResponse<T>>;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const msg =
        payload && typeof payload.message === 'string' && payload.message.trim()
          ? payload.message.trim()
          : `接口请求失败 (${response.status})`;
      throw new Error(msg);
    }

    if (!payload || payload.code !== 0) {
      throw new Error(payload?.message?.trim() || '业务请求异常');
    }
    return payload as ApiResponse<T>;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

const voucherPath = (approvalId: string, paymentId: string) =>
  PRICING_API_ENDPOINTS.detail(approvalId) + '/payments/' + encodeURIComponent(paymentId) + '/voucher';

export async function uploadPriceVoucher(approvalId: string, paymentId: string, file: File, validUntil?: string) {
  const body = new FormData();
  body.append('file', file);
  if (validUntil) body.append('validUntil', validUntil);
  const { data } = await requestPricingJson<{
    approvalId: string; paymentId: string; uploaded: boolean; voucher?: PriceVoucher;
  }>(voucherPath(approvalId, paymentId), { method: 'POST', body, timeoutMs: 60000 });
  if (!data?.uploaded || data.approvalId !== approvalId || data.paymentId !== paymentId) {
    throw new Error('未确认上传结果，请刷新核对');
  }
  return data;
}

export async function readPriceVoucher(
  approvalId: string, paymentId: string, voucher: PriceVoucher, signal: AbortSignal
): Promise<Blob> {
  const token = getAuthToken();
  const response = await fetch(API_BASE_URL + voucherPath(approvalId, paymentId), {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw new Error(response.status === 403 ? '无权查看批文' : '批文读取失败');
  const file = await response.blob();
  if (signal.aborted || getAuthToken() !== token) throw new DOMException('已取消', 'AbortError');
  if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type) ||
      file.type !== voucher.contentType || !file.size || file.size !== voucher.size) {
    throw new Error('批文内容不完整，请重新查看');
  }
  return file;
}

function formatBackendRate(raw: unknown, fallbackRate = 0.13): string {
  const n = safeNum(raw, fallbackRate);
  if (!hasNumber(raw) || n < 0) return fallbackRate.toFixed(4);
  const ratio = n / 100;
  return Math.min(1, Math.max(0, ratio)).toFixed(4);
}

/**
 * 提交价格审批决策动作（优先走工作流待办真接口，否则走价格审批单真接口）
 * POST /api/v1/workflows/tasks/:taskId/action 或 POST /api/v1/sales/price-approvals/:id/action
 */
export async function submitPriceApprovalAction(
  id: string,
  payload: SubmitPriceApprovalActionPayload
): Promise<ApiCallResult<SubmitPriceApprovalActionResult>> {
  const statusMap: Record<SubmitPriceApprovalActionPayload['action'], string> = {
    approve: '审批完成',
    reject: '已驳回',
    cancel: '已作废',
  };
  const labelMap: Record<SubmitPriceApprovalActionPayload['action'], string> = {
    approve: '已审批通过',
    reject: '已驳回修订',
    cancel: '已作废',
  };
  const localResult: SubmitPriceApprovalActionResult = {
    ok: true,
    id,
    action: payload.action,
    status: statusMap[payload.action],
    message: labelMap[payload.action],
    updatedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    if (payload.pendingTaskId) {
      const wfAction =
        payload.action === 'approve' && payload.pendingTaskAction === 'forceComplete'
          ? 'forceComplete'
          : payload.action;
      await requestPricingJson(PRICING_API_ENDPOINTS.workflowTaskAction(payload.pendingTaskId), {
        method: 'POST',
        body: JSON.stringify({
          action: wfAction,
          comment: payload.comment?.trim() || '',
        }),
      });
    } else {
      await requestPricingJson(PRICING_API_ENDPOINTS.action(id), {
        method: 'POST',
        body: JSON.stringify({
          action: payload.action,
          comment: payload.comment?.trim() || '',
        }),
      });
    }
    const latest = await getPriceApprovalDetail(id);
    const status = latest.data.row?.status ?? '';
    return { data: { ...localResult, status, message: status || '已提交审批意见，请刷新核对' }, source: 'remote' };
  } catch (err) {
    return {
      data: {
        ...localResult,
        status: '',
        ok: false,
        message: getErrMessage(err),
      },
      source: 'fallback',
      fallbackReason: getErrMessage(err),
    };
  }
}

/**
 * 创建价格审批单（本地先精确试算，remote 模式由服务端二次复核落库）
 * POST /api/v1/sales/price-approvals
 */
export async function createPriceApproval(
  payload: CreatePriceApprovalPayload
): Promise<ApiCallResult<CreatedPriceApprovalRecord>> {
  const purchaseLines = payload.purchaseLines || [];
  const expense = Math.max(0, safeNum(payload.estimatedExpenseAmount, 0));
  if (API_MODE === 'remote' && pricingRulesCache.loadedAt === 0) {
    await loadPricingRulesConfig();
  }
  const dynamicRedline = resolveMarginRedlinePct({ items: payload.items });
  const redline =
    payload.companyMarginRedline === undefined ||
    payload.companyMarginRedline === DEFAULT_MARGIN_REDLINE
      ? dynamicRedline
      : safeNum(payload.companyMarginRedline, dynamicRedline);
  const defaultTaxRatio =
    safeNum(getCachedPricingRuleSet().defaultTaxRate, DEFAULT_TAX_RATE) / 100;

  const calculated = calculatePriceFinancials(
    payload.items,
    purchaseLines,
    expense,
    redline,
    { taxMode: 'incl' }
  );

  const today = getTodayStr();
  const code = `JGSP-${today.slice(0, 7).replace('-', '')}-${String(
    Math.floor(Math.random() * 800 + 180)
  )}`;

  const financials: PriceApprovalFinancials = {
    projectType: payload.projectType || '新签销售',
    salesStandardPriceTotal: calculated.salesStandardPriceTotal,
    salesAmount: calculated.salesAmount,
    salesDiscountRate: calculated.salesDiscountRate,
    isSpecialPrice: calculated.isSpecialPrice,
    purchaseTotalAmount: calculated.purchaseTotalAmount,
    avgPurchaseDiscountRate: calculated.avgPurchaseDiscountRate,
    estimatedExpenseAmount: calculated.estimatedExpenseAmount,
    grossProfitAmount: calculated.grossProfitAmount,
    grossMarginRate: calculated.grossMarginRate,
    companyMarginRedline: calculated.companyMarginRedline,
    customerTier: payload.customerTier || '',
    customerPaymentHabit: payload.customerPaymentHabit || '',
    salesPaymentCycle: payload.salesPaymentCycle?.trim() || '',
    serviceType: payload.serviceType || '我司服务',
    applyReason: payload.applyReason || '',
    purchaseLines,
  };

  const row: HubRow = {
    id: `pa-${Date.now()}`,
    code,
    title: payload.title,
    customer: payload.customerName,
    owner: payload.owner,
    amount: calculated.salesAmount,
    purchaseAmount: calculated.purchaseTotalAmount,
    marginRate: calculated.grossMarginRate,
    salesDiscountRate: calculated.salesDiscountRate,
    purchaseDiscountRate: calculated.avgPurchaseDiscountRate,
    isSpecialPrice: calculated.isSpecialPrice === '特价单',
    businessType: payload.businessType || '自产',
    serviceType: financials.serviceType,
    brand: payload.items[0]?.brand,
    status: '审批中',
    date: today,
    linkedProjectId: payload.linkedProjectId,
    extra: `${calculated.isSpecialPrice} · 毛利 ¥${(calculated.grossProfitAmount / 10000).toFixed(2)}万 (${calculated.grossMarginRate.toFixed(1)}%)`,
  };

  const localResult: CreatedPriceApprovalRecord = {
    row,
    financials,
    calculated,
    items: payload.items,
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  const projectId = payload.linkedProjectId?.trim() || '';
  if (!projectId) {
    return {
      data: localResult,
      source: 'fallback',
      fallbackReason: '请先选择关联的销售项目',
    };
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    return {
      data: localResult,
      source: 'fallback',
      fallbackReason: '请至少填写一条产品报价明细',
    };
  }

  if (payload.items.some(item => !hasNumber(item.costPrice) || Number(item.costPrice) < 0)) {
    return { data: localResult, source: 'fallback', fallbackReason: '请填写各项采购单价' };
  }
  const backendItems = payload.items.map((item) => {
    const quantity = Math.max(1, Math.round(safeNum(item.qty, 1)));
    const listUnit = Math.max(0, safeNum(item.listPrice, 0));
    const salesUnit = item.isGift ? 0 : Math.max(0, safeNum(item.unitPrice, 0));
    const purchaseUnit = Number(item.costPrice);
    return {
      productLine: item.productName?.trim() || item.invoiceName?.trim() || item.model?.trim() || '标准产品',
      vendorBrand: item.brand?.trim() || '',
      productModel: item.model?.trim() || item.productName?.trim() || '标准型号',
      quantity,
      listPrice: round2(listUnit).toFixed(2),
      salesUnitPrice: round2(salesUnit).toFixed(2),
      purchaseUnitPrice: round2(purchaseUnit).toFixed(2),
      taxRate: formatBackendRate(item.taxRate, defaultTaxRatio),
      isStrategic: Boolean(item.isStrategic),
      isGift: Boolean(item.isGift),
      serviceYears: Math.max(0, Math.round(safeNum(item.serviceYears, 0))),
    };
  });

  if (purchaseLines.some(line => !hasNumber(line.purchaseAmount) || line.purchaseAmount < 0 ||
    !hasNumber(line.purchaseDiscountRate) || line.purchaseDiscountRate < 0 || line.purchaseDiscountRate > 100)) {
    return { data: localResult, source: 'fallback', fallbackReason: '请核对采购金额和采购折扣' };
  }
  const quote = JSON.stringify({
    projectId,
    title: payload.title.trim(),
    businessType: payload.businessType || '自产',
    serviceType: payload.serviceType || '我司服务',
    salesPaymentCycle: payload.salesPaymentCycle?.trim() || '',
    applyReason: payload.applyReason?.trim() || '',
    linkedProjectId: projectId,
    expenseEstimate: round2(expense).toFixed(2),
    items: backendItems,
    payments: purchaseLines.map(line => ({
      supplierName: line.supplierName?.trim() || '',
      brandLine: line.brandLine?.trim() || '',
      paymentCycle: line.paymentCycle?.trim() || '',
      purchaseAmount: round2(line.purchaseAmount).toFixed(2),
      purchaseDiscountRate: formatBackendRate(line.purchaseDiscountRate, 0),
      isSpecialPurchase: Boolean(line.isSpecialPurchase),
      vendorApprovalNo: line.vendorApprovalNo?.trim() || '',
      validUntil: line.scan ? line.validUntil : undefined,
    })),
  });

  try {
    let body: string | FormData = quote;
    if (purchaseLines.some(line => line.scan)) {
      const form = new FormData();
      form.append('quote', quote);
      purchaseLines.forEach(({ scan }, index) => {
        if (scan) form.append('voucher-' + index, scan);
      });
      body = form;
    }
    const res = await requestPricingJson<BackendPriceApprovalDTO>(
      PRICING_API_ENDPOINTS.create,
      { method: 'POST', body, timeoutMs: body instanceof FormData ? 60000 : 15000 }
    );

    if (isBackendPriceApprovalDTO(res.data) && res.data.id && res.data.projectId === projectId) {
      const adapted = adaptBackendPriceApproval(res.data);
      return {
        data: {
          row: adapted.row,
          financials: adapted.meta.financials,
          items: adapted.meta.items ?? [],
          meta: adapted.meta,
        },
        source: 'remote',
      };
    }

    throw new Error('报价结果不完整，请刷新后核对');
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 拉取指定项目最新有效报价单（优先已审批通过单据，其次最新审批中单据）
 * 供 M08 项目详情「产品信息 → 同步报价单价格」消费
 * GET /api/v1/sales/price-approvals/project/:projectId/latest
 */
export async function getLatestProjectQuotation(
  projectId: string,
  options?: {
    customerName?: string;
    fallbackRows?: HubRow[];
    fallbackItems?: EquipmentLineItem[];
    signal?: AbortSignal;
  }
): Promise<ApiCallResult<LatestProjectQuotation | null>> {
  const sourceRows = options?.fallbackRows || INITIAL_HUB_DATA.priceApproval || [];
  const matched = sourceRows.filter(
    (r) =>
      r.linkedProjectId === projectId ||
      (options?.customerName && r.customer === options.customerName)
  );
  // 优先选择「审批完成 / 已通过」，同级按日期降序
  const sorted = [...matched].sort((a, b) => {
    const aDone = a.status === '审批完成' || a.status === '已通过' ? 1 : 0;
    const bDone = b.status === '审批完成' || b.status === '已通过' ? 1 : 0;
    if (aDone !== bDone) return bDone - aDone;
    return (b.date || '').localeCompare(a.date || '');
  });

  const picked = sorted[0];
  const localQuotation: LatestProjectQuotation | null = picked
    ? {
        approvalId: picked.id,
        code: picked.code,
        title: picked.title,
        customerName: picked.customer,
        linkedProjectId: picked.linkedProjectId || projectId,
        status: picked.status,
        date: picked.date,
        salesAmount: Math.max(0, safeNum(picked.amount, 0)),
        purchaseAmount: Math.max(
          0,
          safeNum(
            picked.purchaseAmount,
            round2(safeNum(picked.amount, 0) * (1 - safeNum(picked.marginRate, 24) / 100))
          )
        ),
        marginRate: safeNum(picked.marginRate, 24),
        salesDiscountRate: safeNum(picked.salesDiscountRate, 78.5),
        purchaseDiscountRate: safeNum(picked.purchaseDiscountRate, 56.8),
        brand: picked.brand,
        items: options?.fallbackItems,
      }
    : null;

  if (API_MODE !== 'remote') {
    return { data: localQuotation, source: 'mock' };
  }

  try {
    const res = await request<LatestProjectQuotation | BackendPriceApprovalDTO | null>(
      PRICING_API_ENDPOINTS.latestByProject(projectId),
      { method: 'GET', signal: options?.signal }
    );
    if (!res.data) {
      return { data: null, source: 'remote' };
    }
    if (isBackendPriceApprovalDTO(res.data)) {
      const adapted = adaptBackendPriceApproval(res.data);
      const q: LatestProjectQuotation = {
        approvalId: adapted.row.id,
        code: adapted.row.code,
        title: adapted.row.title,
        customerName: adapted.row.customer,
        linkedProjectId: adapted.row.linkedProjectId || projectId,
        status: adapted.row.status,
        date: adapted.row.date,
        salesAmount: adapted.row.amount || 0,
        purchaseAmount: adapted.row.purchaseAmount,
        marginRate: adapted.row.marginRate,
        salesDiscountRate: adapted.row.salesDiscountRate,
        purchaseDiscountRate: adapted.row.purchaseDiscountRate,
        brand: adapted.row.brand,
        items: adapted.meta.items,
      };
      return { data: q, source: 'remote' };
    }
    return { data: res.data, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: null, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}
