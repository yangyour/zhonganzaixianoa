/**
 * M09 价格审批毛利红线损益核算与接口服务（双模 mock | remote）
 * 核心原则：
 * 1. 赠送项（isGift = true）对客销售额记 0，但其采购成本 100% 计入总成本扣减净毛利；
 * 2. 所有比率/折扣/占比计算严格防除零与 NaN / Infinity；
 * 3. 同时输出含税与不含税双口径结果，以及战略产品占比、毛利红线差值与销采折扣剪刀差。
 */
import { INITIAL_HUB_DATA } from '@/mock/hubSeedData';
import { API_MODE, request } from '@/services/http';
import type { ApiCallResult } from '@/services/api/synergy.api';
import type {
  EquipmentLineItem,
  HubRow,
  PriceApprovalFinancials,
  PurchasePaymentLine,
} from '@/types/oa';
import { getTodayStr } from '@/utils/date';

export const DEFAULT_MARGIN_REDLINE = 18;

export const PRICING_API_ENDPOINTS = {
  list: '/sales/price-approvals',
  create: '/sales/price-approvals',
  detail: (id: string) => `/sales/price-approvals/${encodeURIComponent(id)}`,
  latestByProject: (projectId: string) =>
    `/sales/price-approvals/project/${encodeURIComponent(projectId)}/latest`,
} as const;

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
  /** 可选覆盖特价判定阈值（默认销售折扣 < 80% 判定为特价单） */
  specialDiscountThreshold?: number;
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
  totalPurchaseAmount: number;
  totalGrossProfit: number;
  avgMarginRate: number;
}

export interface PriceApprovalListPayload {
  items: HubRow[];
  summary: PriceApprovalSummaryStats;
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
  purchaseLines?: PurchasePaymentLine[];
}

export interface CreatedPriceApprovalRecord {
  row: HubRow;
  financials: PriceApprovalFinancials;
  calculated: CalculatedPriceFinancials;
  items: EquipmentLineItem[];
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
  purchaseAmount: number;
  marginRate: number;
  salesDiscountRate: number;
  purchaseDiscountRate: number;
  brand?: string;
  items?: EquipmentLineItem[];
}

function safeNum(value: unknown, fallback = 0): number {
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
    const taxRate = Math.max(0, safeNum(item.taxRate, 13));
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

    const lineListTotal = round2(qty * listUnitPrice);
    const lineCostTotal = round2(qty * costUnitPrice);
    const lineSalesTotal = isGift ? 0 : round2(qty * salesUnitPrice);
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
    mode === 'excl' ? round2(paymentsRawTotal / 1.13) : round2(paymentsRawTotal);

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

  const isHealthy = salesAmount > 0 && grossMarginRate >= redlineRate;
  const requiresExecutiveApproval = !isHealthy;
  const isSpecialPrice: '特价单' | '正价单' =
    salesDiscountRate > 0 && salesDiscountRate < opts.specialDiscountThreshold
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
  redlineRate = DEFAULT_MARGIN_REDLINE,
  options: CalculatePriceOptions = {}
): CalculatedPriceFinancials {
  const safeItems = Array.isArray(items) ? items : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const safeRedline = Math.max(0, safeNum(redlineRate, DEFAULT_MARGIN_REDLINE));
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
        ? safeNum(options.specialDiscountThreshold, 80)
        : 80,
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
  const primaryPurchaseCycle = safePayments[0]?.paymentCycle || '货到 15 天电汇';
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
  redlineRate = DEFAULT_MARGIN_REDLINE
): PriceApprovalSummaryStats {
  const totalCount = rows.length;
  const denom = Math.max(1, totalCount);
  const specialCount = rows.filter(
    (r) => r.isSpecialPrice || (r.salesDiscountRate ?? 78) < 80
  ).length;
  const normalCount = totalCount - specialCount;
  const selfCount = rows.filter((r) => r.businessType !== '过单').length;
  const passCount = totalCount - selfCount;
  const ourSvcCount = rows.filter((r) => (r.serviceType || '我司服务') === '我司服务').length;
  const vendorSvcCount = rows.filter((r) => r.serviceType === '原厂服务').length;
  const belowRedlineCount = rows.filter(
    (r) => safeNum(r.marginRate, 24) < redlineRate
  ).length;

  const totalSalesAmount = round2(rows.reduce((s, r) => s + Math.max(0, safeNum(r.amount, 0)), 0));
  const totalPurchaseAmount = round2(
    rows.reduce((s, r) => {
      const sales = Math.max(0, safeNum(r.amount, 0));
      const margin = safeNum(r.marginRate, 24);
      const purchase =
        r.purchaseAmount !== undefined
          ? Math.max(0, safeNum(r.purchaseAmount, 0))
          : round2(sales * (1 - margin / 100));
      return s + purchase;
    }, 0)
  );
  const totalGrossProfit = round2(totalSalesAmount - totalPurchaseAmount);
  const avgMarginRate =
    totalSalesAmount > 0 ? round1((totalGrossProfit / totalSalesAmount) * 100) : 0;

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

/**
 * 为未传入明细行的单据合成精确自洽的默认报价明细与上游付款行
 */
export function buildDefaultPriceDecisionBundle(params: {
  docNo: string;
  projectName: string;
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
  const redlineRate = safeNum(
    params.redlineRate ?? f?.companyMarginRedline,
    DEFAULT_MARGIN_REDLINE
  );
  const salesAmt = Math.max(0, safeNum(f?.salesAmount ?? params.salesAmount, 0));
  const targetMargin = safeNum(f?.grossMarginRate ?? params.marginRate, 24.5);
  const expenseEstimate = Math.max(
    0,
    safeNum(
      params.expenseEstimate ?? f?.estimatedExpenseAmount,
      Math.round(salesAmt * 0.025)
    )
  );
  const purchaseAmt = Math.max(
    0,
    safeNum(
      f?.purchaseTotalAmount ?? params.purchaseAmount,
      Math.max(0, Math.round(salesAmt * (1 - targetMargin / 100) - expenseEstimate))
    )
  );
  const salesDiscount =
    safeNum(f?.salesDiscountRate ?? params.salesDiscountRate, 78.5) || 78.5;
  const purchaseDiscount =
    safeNum(f?.avgPurchaseDiscountRate ?? params.purchaseDiscountRate, 56.8) || 56.8;
  const standardTotal =
    f?.salesStandardPriceTotal ??
    (salesDiscount > 0 ? Math.round(salesAmt / (salesDiscount / 100)) : salesAmt);

  const items: EquipmentLineItem[] =
    params.items && params.items.length > 0
      ? params.items
      : [
          {
            id: 'eq-auto-1',
            brand: '深信服',
            productName: '下一代应用防火墙 / 核心安全网关',
            invoiceName: '网络安全硬件设备',
            model: 'AF-1000-FH2800',
            spec: '万兆光口*8 / 含3年规则库',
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
            brand: '华为',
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
    f?.purchaseLines && f.purchaseLines.length > 0
      ? f.purchaseLines
      : [
          {
            id: 'pl-auto-1',
            supplierName: '深信服科技股份有限公司 / 总代渠道',
            supplierContact: '林经理',
            supplierPhone: '13823118890',
            brandLine: items[0]?.brand || '深信服 / 华为',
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
      customerTier: f?.customerTier || '明星客户',
      customerPaymentHabit: f?.customerPaymentHabit || '准时兑付',
      salesPaymentCycle: f?.salesPaymentCycle || '3-6-1 付款 · 账期 30 天',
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
    if (params.belowRedlineOnly && safeNum(row.marginRate, 24) >= DEFAULT_MARGIN_REDLINE) {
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
  };

  if (API_MODE !== 'remote') {
    return { data: localPayload, source: 'mock' };
  }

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
    });
    const res = await request<HubRow[] | Partial<PriceApprovalListPayload>>(
      `${PRICING_API_ENDPOINTS.list}${qs}`,
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : localFiltered;
    return {
      data: {
        items,
        summary:
          !Array.isArray(res.data) && res.data?.summary
            ? res.data.summary
            : summarizePriceApprovals(items),
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localPayload, source: 'fallback', fallbackReason: getErrMessage(err) };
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
  const redline = safeNum(payload.companyMarginRedline, DEFAULT_MARGIN_REDLINE);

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
    customerTier: payload.customerTier || '明星客户',
    customerPaymentHabit: payload.customerPaymentHabit || '准时兑付',
    salesPaymentCycle: payload.salesPaymentCycle || '3-6-1 付款 · 账期 30 天',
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

  try {
    const res = await request<Partial<CreatedPriceApprovalRecord>>(PRICING_API_ENDPOINTS.create, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        financials,
      }),
    });
    return {
      data: {
        row: res.data?.row || row,
        financials: res.data?.financials || financials,
        calculated: res.data?.calculated || calculated,
        items: res.data?.items || payload.items,
      },
      source: 'remote',
    };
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
    const res = await request<LatestProjectQuotation | null>(
      PRICING_API_ENDPOINTS.latestByProject(projectId),
      { method: 'GET', signal: options?.signal }
    );
    return { data: res.data ?? localQuotation, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localQuotation, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}
