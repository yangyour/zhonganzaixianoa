import { API_MODE, downloadBlob, request } from '@/services/http';
import { INITIAL_CUSTOMERS, INITIAL_PROJECTS } from '@/mock/businessData';
import { INITIAL_LEADS } from '@/mock/hubSeedData';
import { getCustomerCreditCode } from '@/services/api/customer.api';
import { dailyReportApi } from '@/services/api/dailyReport.api';
import { getTodayStr } from '@/utils/date';
import type { EquipmentLineItem, ProjectRecord } from '@/types/oa';

/* ============================================================================
 * 销售打单、价格锚点、报价版本/Diff、招投标保证金与周例会复盘 API（双模：mock | remote）
 * 严格对齐 docs/painpoint-upgrade-contract.md 第四章契约
 * ========================================================================== */

export const SALES_UPGRADE_ENDPOINTS = {
  historicalAnchors: '/sales/price-approvals/historical-anchors',
  expenseBudgetSummary: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/expense-budget-summary`,
  parseQuoteXlsx: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/quotes/parse-xlsx`,
  quoteVersions: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/quotes/versions`,
  bidding: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/bidding`,
  bidDeposits: '/finance/bid-deposits',
  bidDepositRefund: (depositId: string) =>
    `/finance/bid-deposits/${encodeURIComponent(depositId)}/refund`,
  sowExport: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/sow-export`,
  weeklyDelta: '/sales/projects/weekly-delta',
  ingestCase: '/ai/cases/index',
  recommendCases: '/ai/cases/recommend',
  rfpAnalyze: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/rfp-analyze`,
  rfpLatest: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/rfp-reviews/latest`,
  rfpReviewById: (projectId: string, reviewId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/rfp-reviews/${encodeURIComponent(reviewId)}`,
  rfpExport: (projectId: string, reviewId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/rfp-reviews/${encodeURIComponent(reviewId)}/export`,
  truthfulnessAudit: '/sales/projects/truthfulness-audit',
  coachReview: (projectId: string) =>
    `/sales/projects/${encodeURIComponent(projectId)}/coach-review`,
} as const;

export interface HistoricalPriceAnchorQueryItem {
  brand: string;
  model: string;
  productName: string;
}

export interface HistoricalPriceAnchor {
  sampleCount: number;
  avgUnitPrice: number;
  minUnitPrice: number;
  lastSignedAt?: string;
}

export interface VoucherExpiringWarning {
  id?: string;
  supplierName?: string;
  brandLine?: string;
  vendorApprovalNo?: string;
  validUntil: string;
  daysRemaining: number;
}

export interface ProjectExpenseBudgetSummary {
  approvedExpenseBudget: number;
  actualReimbursedTotal: number;
  pendingReimbursedTotal: number;
  budgetUsagePct: number;
  approvedGrossMarginPct: number;
  realizedNetMarginPct: number;
  voucherExpiringWarnings: VoucherExpiringWarning[];
}

export interface ParsedVendorQuoteResult {
  items: EquipmentLineItem[];
  fileName: string;
  matchedCount: number;
  warnings?: string[];
}

export interface QuoteVersionSnapshot {
  id: string;
  projectId: string;
  versionNo: number;
  versionLabel: string;
  totalSalesAmount: number;
  totalCostAmount: number;
  grossMarginPct: number;
  items: EquipmentLineItem[];
  createdBy: string;
  createdAt: string;
}

export interface QuoteVersionDiffRow {
  key: string;
  brand: string;
  productName: string;
  model: string;
  status: 'added' | 'removed' | 'changed' | 'unchanged';
  baseQty: number;
  targetQty: number;
  qtyDelta: number;
  baseUnitPrice: number;
  targetUnitPrice: number;
  unitPriceDelta: number;
  baseCostPrice: number;
  targetCostPrice: number;
  baseSubtotal: number;
  targetSubtotal: number;
  subtotalDelta: number;
}

export type AuthLetterStatus = '未申请' | '审批中' | '已签发' | '已驳回';

export interface VendorAuthLetterItem {
  id: string;
  brand: string;
  authType: '唯一授权函' | '原厂服务承诺函' | '原厂参数确认函';
  status: AuthLetterStatus;
  authNo?: string;
  issuedAt?: string;
  validUntil?: string;
  remark?: string;
}

export interface ProjectBiddingInfo {
  projectId: string;
  tenderNo: string;
  agencyName: string;
  signupDeadline: string;
  bidOpenAt: string;
  authLetters: VendorAuthLetterItem[];
  updatedAt?: string;
}

export type BidDepositType = '现金保证金' | '银行保函' | '保险保函';
export type BidDepositStatus = '已缴纳' | '部分退还' | '已全额退还' | '已转履约';

export interface BidDepositRecord {
  id: string;
  projectId: string;
  depositType: BidDepositType;
  payeeAgency: string;
  amount: number;
  paidDate: string;
  expectedRefundDate: string;
  refundedAmount: number;
  status: BidDepositStatus;
  remark?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface WeeklyDeltaItem {
  projectId: string;
  projectCode: string;
  projectName: string;
  customerName: string;
  brand: string;
  salesOwner: string;
  winStatus?: '必签' | '可控' | '参与';
  currentStage: string;
  previousStage?: string;
  expectedAmount: number;
  previousAmount?: number;
  amountDelta?: number;
  expectedSignDate: string;
  previousSignDate?: string;
  slipDays?: number;
  lossReason?: string;
  updatedAt?: string;
}

export interface WeeklyPipelineDeltaResponse {
  compareWeek: string;
  newProjects: WeeklyDeltaItem[];
  stageAdvanced: WeeklyDeltaItem[];
  wonDeals: WeeklyDeltaItem[];
  slippedSignDates: WeeklyDeltaItem[];
  shrunkAmounts: WeeklyDeltaItem[];
  lostDeals: WeeklyDeltaItem[];
}

export interface RecommendedWinCase {
  id: string;
  title: string;
  industry: string;
  brand: string;
  amountWan: number;
  marginPct?: number;
  summary: string;
  winKeyPoints: string[];
  similarityPct: number;
  signedQuarter?: string;
  referenceItems: EquipmentLineItem[];
}

export interface IngestWinCasePayload {
  projectId: string;
  projectName: string;
  customerIndustry?: string;
  brand: string;
  amountWan: number;
  summary: string;
  items?: EquipmentLineItem[];
  desensitize?: boolean;
}

/* ---------------- 通用工具与本地兜底状态 ---------------- */

function addDays(baseDate: string, offsetDays: number): string {
  const parts = baseDate.split('-').map(Number);
  const dt = new Date(parts[0] || 2026, (parts[1] || 1) - 1, (parts[2] || 1) + offsetDays);
  return getTodayStr(dt);
}

export function diffCalendarDays(targetDate: string, baseDate: string = getTodayStr()): number | null {
  if (!targetDate) return null;
  const normTarget = targetDate.slice(0, 10);
  const normBase = baseDate.slice(0, 10);
  const t = new Date(`${normTarget}T00:00:00`).getTime();
  const b = new Date(`${normBase}T00:00:00`).getTime();
  if (!Number.isFinite(t) || !Number.isFinite(b)) return null;
  return Math.round((t - b) / 86_400_000);
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function buildPriceAnchorKey(item: HistoricalPriceAnchorQueryItem): string {
  return `${(item.brand || '').trim().toLowerCase()}::${(item.model || item.productName || '')
    .trim()
    .toLowerCase()}`;
}

export function resolvePriceAnchor(
  anchors: Record<string, HistoricalPriceAnchor>,
  item: HistoricalPriceAnchorQueryItem
): HistoricalPriceAnchor | undefined {
  if (!anchors) return undefined;
  const brand = (item.brand || '').trim();
  const model = (item.model || '').trim();
  const productName = (item.productName || '').trim();
  const candidates = [
    buildPriceAnchorKey(item),
    `${brand}::${model}`,
    `${brand}|${model}`,
    `${brand}:${model}`,
    `${brand} ${model}`,
    model,
    productName,
    model.toLowerCase(),
    productName.toLowerCase(),
  ].filter(Boolean);
  for (const key of candidates) {
    if (anchors[key]) return anchors[key];
  }
  return undefined;
}

const mockQuoteVersionsStore = new Map<string, QuoteVersionSnapshot[]>();
const mockBiddingStore = new Map<string, ProjectBiddingInfo>();
const mockDepositsStore = new Map<string, BidDepositRecord[]>();
const mockIngestedCases: RecommendedWinCase[] = [];

function computeItemsTotals(items: EquipmentLineItem[]) {
  let totalSales = 0;
  let totalCost = 0;
  items.forEach((it) => {
    const qty = Math.max(0, Number(it.qty) || 0);
    const sales = it.isGift ? 0 : Math.max(0, Number(it.unitPrice) || 0) * qty;
    const cost = Math.max(0, Number(it.costPrice ?? (Number(it.unitPrice) || 0) * 0.72) || 0) * qty;
    totalSales += sales;
    totalCost += cost;
  });
  const grossMarginPct =
    totalSales > 0 ? Math.round(((totalSales - totalCost) / totalSales) * 1000) / 10 : 0;
  return {
    totalSalesAmount: Math.round(totalSales * 100) / 100,
    totalCostAmount: Math.round(totalCost * 100) / 100,
    grossMarginPct,
  };
}

/* ============================================================================
 * 1. 历史成交价格锚点
 * ========================================================================== */

export async function fetchHistoricalPriceAnchors(
  items: HistoricalPriceAnchorQueryItem[],
  signal?: AbortSignal
): Promise<Record<string, HistoricalPriceAnchor>> {
  const cleaned = items.filter((it) => it.brand || it.model || it.productName);
  if (cleaned.length === 0) return {};

  if (API_MODE === 'remote') {
    try {
      const res = await request<Record<string, HistoricalPriceAnchor>>(
        SALES_UPGRADE_ENDPOINTS.historicalAnchors,
        {
          method: 'POST',
          body: JSON.stringify({ items: cleaned }),
          signal,
        }
      );
      return res.data || {};
    } catch {
      return {};
    }
  }

  // Mock 模式：先聚合 INITIAL_PROJECTS 历史成交单价，未命中则按稳定哈希生成近 12 个月锚点
  const historyMap = new Map<string, number[]>();
  INITIAL_PROJECTS.forEach((prj) => {
    (prj.items || []).forEach((it) => {
      if (it.isGift || !it.unitPrice || it.unitPrice <= 0) return;
      const k = buildPriceAnchorKey({
        brand: it.brand,
        model: it.model,
        productName: it.productName,
      });
      const list = historyMap.get(k) || [];
      list.push(it.unitPrice);
      historyMap.set(k, list);
    });
  });

  const today = getTodayStr();
  const result: Record<string, HistoricalPriceAnchor> = {};

  cleaned.forEach((item) => {
    const key = buildPriceAnchorKey(item);
    const seed = hashSeed(`${item.brand}|${item.model}|${item.productName}`);
    const knownPrices = historyMap.get(key);
    if (knownPrices && knownPrices.length > 0) {
      const baseAvg =
        knownPrices.reduce((sum, p) => sum + p, 0) / knownPrices.length;
      const avgUnitPrice = Math.round(baseAvg * (1.03 + (seed % 7) * 0.01));
      const minUnitPrice = Math.round(
        Math.min(...knownPrices) * (seed % 3 === 0 ? 1.04 : 0.92)
      );
      result[key] = {
        sampleCount: knownPrices.length + 2 + (seed % 5),
        avgUnitPrice,
        minUnitPrice: Math.min(minUnitPrice, avgUnitPrice),
        lastSignedAt: addDays(today, -(15 + (seed % 75))),
      };
      return;
    }

    const syntheticBase = 18000 + (seed % 140) * 1500;
    const avgUnitPrice = Math.round(syntheticBase * 1.06);
    const minUnitPrice = Math.round(syntheticBase * 0.91);
    result[key] = {
      sampleCount: 3 + (seed % 7),
      avgUnitPrice,
      minUnitPrice,
      lastSignedAt: addDays(today, -(12 + (seed % 90))),
    };
  });

  return result;
}

/* ============================================================================
 * 2. 项目费用预算与扣实报费用真实净毛利
 * ========================================================================== */

export async function getProjectExpenseBudgetSummary(
  projectId: string,
  fallback?: {
    expectedAmount?: number;
    approvedGrossMarginPct?: number;
    actualReimbursedTotal?: number;
  },
  signal?: AbortSignal
): Promise<ProjectExpenseBudgetSummary> {
  if (API_MODE === 'remote') {
    return (await request<ProjectExpenseBudgetSummary>(
      SALES_UPGRADE_ENDPOINTS.expenseBudgetSummary(projectId), { signal }
    )).data;
  }

  const seed = hashSeed(projectId);
  const expectedAmount = Math.max(80_000, fallback?.expectedAmount || 650_000);
  const approvedExpenseBudget = Math.round(expectedAmount * (0.03 + (seed % 3) * 0.008));
  const actualReimbursedTotal =
    fallback?.actualReimbursedTotal && fallback.actualReimbursedTotal > 0
      ? fallback.actualReimbursedTotal
      : Math.round(approvedExpenseBudget * (0.42 + (seed % 45) * 0.01));
  const pendingReimbursedTotal = Math.round(approvedExpenseBudget * (0.08 + (seed % 12) * 0.01));
  const budgetUsagePct =
    approvedExpenseBudget > 0
      ? Math.round(((actualReimbursedTotal + pendingReimbursedTotal) / approvedExpenseBudget) * 1000) /
        10
      : 0;
  const approvedGrossMarginPct =
    fallback?.approvedGrossMarginPct && Number.isFinite(fallback.approvedGrossMarginPct)
      ? Math.round(fallback.approvedGrossMarginPct * 10) / 10
      : 22.5 + (seed % 9) * 0.8;
  const expenseDragPct =
    expectedAmount > 0 ? (actualReimbursedTotal / expectedAmount) * 100 : 0;
  const realizedNetMarginPct =
    Math.round((approvedGrossMarginPct - expenseDragPct) * 10) / 10;

  return {
    approvedExpenseBudget,
    actualReimbursedTotal,
    pendingReimbursedTotal,
    budgetUsagePct,
    approvedGrossMarginPct,
    realizedNetMarginPct,
    voucherExpiringWarnings: [],
  };
}

/* ============================================================================
 * 3. 原厂 .xlsx / .csv 配置单解析导入
 * ========================================================================== */

function parseCsvQuoteLines(text: string, fallbackBrand: string): EquipmentLineItem[] {
  const rows = text
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter(Boolean);
  if (rows.length < 2) return [];
  const items: EquipmentLineItem[] = [];
  rows.slice(1).forEach((line, idx) => {
    const cols = line.split(/[,\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) return;
    const brand = cols[0] || fallbackBrand;
    const productName = cols[1] || `${brand}设备`;
    const model = cols[2] || `STD-${idx + 1}`;
    const qty = Math.max(1, Number(cols[3]) || 1);
    const listPrice = Math.max(0, Number(cols[4]) || 0);
    const costPrice = Math.max(0, Number(cols[5]) || Math.round(listPrice * 0.52));
    const unitPrice = Math.max(0, Number(cols[6]) || Math.round(listPrice * 0.72) || Math.round(costPrice * 1.28));
    items.push({
      id: `imp-${Date.now()}-${idx}`,
      brand,
      productName,
      invoiceName: productName,
      model,
      spec: cols[7] || '含3年原厂硬件质保与特征库升级',
      unit: '台',
      qty,
      listPrice: listPrice || Math.round(unitPrice * 1.35),
      costPrice,
      unitPrice,
      taxRate: 13,
      isStrategic: idx === 0,
    });
  });
  return items;
}

function detectBrandFromFilename(fileName: string, fallbackBrand: string): string {
  const lower = fileName.toLowerCase();
  if (lower.includes('huawei') || fileName.includes('华为')) return '华为';
  if (lower.includes('sangfor') || fileName.includes('深信服')) return '深信服';
  if (lower.includes('ip-guard') || lower.includes('ipg') || fileName.includes('溢信')) return 'IP-guard';
  if (lower.includes('chaitin') || fileName.includes('长亭')) return '长亭';
  if (lower.includes('topsec') || fileName.includes('天融信')) return '天融信';
  if (lower.includes('h3c') || fileName.includes('华三')) return '华三';
  if (lower.includes('dbapp') || fileName.includes('安恒')) return '安恒';
  return fallbackBrand || '深信服';
}

export async function parseVendorQuoteXlsx(
  projectId: string,
  file: File,
  fallbackBrand = '深信服'
): Promise<ParsedVendorQuoteResult> {
  if (API_MODE === 'remote') {
    if (!/[.]xlsx$/i.test(file.name) || !file.size || file.size > 10 * 1024 * 1024) {
      throw new Error('请选择 10 MB 以内的 XLSX 报价单');
    }
    const formData = new FormData();
    formData.append('file', file);
    const res = await request<EquipmentLineItem[] | ParsedVendorQuoteResult>(
      SALES_UPGRADE_ENDPOINTS.parseQuoteXlsx(projectId),
      {
        method: 'POST',
        body: formData,
        timeoutMs: 30_000,
      }
    );
    const data = res.data;
    if (Array.isArray(data)) {
      return { items: data, fileName: file.name, matchedCount: data.length };
    }
    return {
      items: data.items || [],
      fileName: data.fileName || file.name,
      matchedCount: data.matchedCount ?? (data.items?.length || 0),
      warnings: data.warnings,
    };
  }

  // Mock 模式：支持真实 .csv/.tsv 文本解析；.xlsx 按原厂报价单模板生成可编辑预览明细
  const brand = detectBrandFromFilename(file.name, fallbackBrand);
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    const raw = await file.text();
    const parsed = parseCsvQuoteLines(raw, brand);
    if (parsed.length > 0) {
      return { items: parsed, fileName: file.name, matchedCount: parsed.length };
    }
  }

  const ts = Date.now();
  const presets: Record<string, EquipmentLineItem[]> = {
    深信服: [
      {
        id: `xlsx-${ts}-1`,
        brand: '深信服',
        productName: '下一代防火墙 AF',
        invoiceName: '网络安全防火墙',
        model: 'AF-1000-FH1600',
        spec: '万兆光口*4 / 含3年规则库与质保',
        unit: '台',
        qty: 2,
        listPrice: 128000,
        costPrice: 68500,
        unitPrice: 92000,
        taxRate: 13,
        isStrategic: true,
      },
      {
        id: `xlsx-${ts}-2`,
        brand: '深信服',
        productName: '全网行为管理 AC',
        invoiceName: '上网行为管理设备',
        model: 'AC-1000-C520',
        spec: '千兆电口*6 / 含3年URL库升级',
        unit: '台',
        qty: 1,
        listPrice: 76000,
        costPrice: 41200,
        unitPrice: 56000,
        taxRate: 13,
        isStrategic: false,
      },
      {
        id: `xlsx-${ts}-3`,
        brand: '深信服',
        productName: '终端检测响应平台 EDR',
        invoiceName: '终端安全软件许可',
        model: 'EDR-EP-500',
        spec: '500点终端授权 / 3年病毒库与云查杀',
        unit: '套',
        qty: 1,
        listPrice: 95000,
        costPrice: 49000,
        unitPrice: 69000,
        taxRate: 13,
        isStrategic: true,
      },
    ],
    华为: [
      {
        id: `xlsx-${ts}-1`,
        brand: '华为',
        productName: 'HiSecEngine USG6600F 防火墙',
        invoiceName: '安全网关设备',
        model: 'USG6635F-AC',
        spec: '双电源 / 10GE SFP+*4 / 3年IPS+AV许可',
        unit: '台',
        qty: 2,
        listPrice: 145000,
        costPrice: 78000,
        unitPrice: 105000,
        taxRate: 13,
        isStrategic: true,
      },
      {
        id: `xlsx-${ts}-2`,
        brand: '华为',
        productName: 'CloudEngine S5735 核心交换机',
        invoiceName: '网络交换机',
        model: 'S5735-L48T4X-A1',
        spec: '48口千兆电 / 4口万兆光 / 3年维保',
        unit: '台',
        qty: 4,
        listPrice: 28000,
        costPrice: 15200,
        unitPrice: 20800,
        taxRate: 13,
        isStrategic: false,
      },
    ],
  };

  const items = presets[brand] || [
    {
      id: `xlsx-${ts}-1`,
      brand,
      productName: `${brand}核心安全网关`,
      invoiceName: '信息安全设备',
      model: `${brand.toUpperCase()}-GW-2000`,
      spec: '冗余电源 / 含3年特征库与硬件维保',
      unit: '台',
      qty: 2,
      listPrice: 112000,
      costPrice: 61000,
      unitPrice: 84000,
      taxRate: 13,
      isStrategic: true,
    },
    {
      id: `xlsx-${ts}-2`,
      brand,
      productName: `${brand}安全运维审计系统`,
      invoiceName: '安全审计系统',
      model: `${brand.toUpperCase()}-AUD-500`,
      spec: '200资产许可 / 3年原厂标准服务',
      unit: '套',
      qty: 1,
      listPrice: 68000,
      costPrice: 36000,
      unitPrice: 51000,
      taxRate: 13,
      isStrategic: false,
    },
  ];

  return { items, fileName: file.name, matchedCount: items.length };
}

/* ============================================================================
 * 4. 报价版本快照与 Diff（V1 / V2 / V3）
 * ========================================================================== */

function ensureMockQuoteVersions(
  projectId: string,
  fallbackItems: EquipmentLineItem[]
): QuoteVersionSnapshot[] {
  const existing = mockQuoteVersionsStore.get(projectId);
  if (existing) return existing;

  const baseItems: EquipmentLineItem[] =
    fallbackItems.length > 0
      ? fallbackItems.map((it) => ({
          ...it,
          costPrice: it.costPrice ?? Math.round((it.unitPrice || 0) * 0.72),
        }))
      : [
          {
            id: `qv-base-${projectId}-1`,
            brand: '深信服',
            productName: '下一代防火墙 AF',
            invoiceName: '网络安全设备',
            model: 'AF-1000-FH1600',
            spec: '万兆双机热备 / 3年特征库',
            unit: '台',
            qty: 2,
            listPrice: 128000,
            costPrice: 69000,
            unitPrice: 96000,
            taxRate: 13,
            isStrategic: true,
          },
          {
            id: `qv-base-${projectId}-2`,
            brand: '深信服',
            productName: '日志审计平台 LAS',
            invoiceName: '日志审计设备',
            model: 'LAS-1000-B500',
            spec: '6TB存储 / 3年质保',
            unit: '台',
            qty: 1,
            listPrice: 72000,
            costPrice: 38500,
            unitPrice: 54000,
            taxRate: 13,
            isStrategic: false,
          },
        ];

  const v1Items = baseItems.map((it) => ({
    ...it,
    unitPrice: Math.round(it.unitPrice * 1.07),
  }));
  const v1Totals = computeItemsTotals(v1Items);
  const v2Totals = computeItemsTotals(baseItems);
  const today = getTodayStr();

  const seeded: QuoteVersionSnapshot[] = [
    {
      id: `qv-${projectId}-1`,
      projectId,
      versionNo: 1,
      versionLabel: 'V1 初版方案报价',
      ...v1Totals,
      items: v1Items,
      createdBy: '周志明',
      createdAt: `${addDays(today, -14)} 10:20`,
    },
    {
      id: `qv-${projectId}-2`,
      projectId,
      versionNo: 2,
      versionLabel: 'V2 商务议价调整',
      ...v2Totals,
      items: baseItems,
      createdBy: '周志明',
      createdAt: `${addDays(today, -4)} 16:45`,
    },
  ];
  mockQuoteVersionsStore.set(projectId, seeded);
  return seeded;
}

export async function listQuoteVersions(
  projectId: string,
  fallbackItems: EquipmentLineItem[] = [],
  signal?: AbortSignal
): Promise<QuoteVersionSnapshot[]> {
  if (API_MODE === 'remote') {
    try {
      const res = await request<QuoteVersionSnapshot[]>(
        SALES_UPGRADE_ENDPOINTS.quoteVersions(projectId),
        { signal }
      );
      return res.data || [];
    } catch {
      return [];
    }
  }
  return [...ensureMockQuoteVersions(projectId, fallbackItems)];
}

export async function saveQuoteVersion(
  projectId: string,
  payload: {
    versionLabel?: string;
    items: EquipmentLineItem[];
    createdBy?: string;
  }
): Promise<QuoteVersionSnapshot> {
  const totals = computeItemsTotals(payload.items);
  if (API_MODE === 'remote') {
    if (payload.items.some(it => !Number.isFinite(it.costPrice) || Number(it.costPrice) < 0)) {
      throw new Error('请补齐每行采购成本后再保存报价');
    }
    const res = await request<QuoteVersionSnapshot>(
      SALES_UPGRADE_ENDPOINTS.quoteVersions(projectId),
      {
        method: 'POST',
        body: JSON.stringify({
          versionLabel: payload.versionLabel,
          items: payload.items.map(item => ({ ...item, costPrice: item.costPrice })),
        }),
      }
    );
    return res.data;
  }

  const list = ensureMockQuoteVersions(projectId, payload.items);
  const nextNo = list.reduce((max, v) => Math.max(max, v.versionNo), 0) + 1;
  const created: QuoteVersionSnapshot = {
    id: `qv-${projectId}-${nextNo}-${Date.now()}`,
    projectId,
    versionNo: nextNo,
    versionLabel: payload.versionLabel?.trim() || `V${nextNo} 报价快照`,
    ...totals,
    items: payload.items.map((it) => ({ ...it })),
    createdBy: payload.createdBy || '当前用户',
    createdAt: `${getTodayStr()} ${new Date().toTimeString().slice(0, 5)}`,
  };
  mockQuoteVersionsStore.set(projectId, [...list, created]);
  return created;
}

export function diffQuoteVersions(
  baseVersion: QuoteVersionSnapshot,
  targetVersion: QuoteVersionSnapshot
): {
  rows: QuoteVersionDiffRow[];
  salesDelta: number;
  costDelta: number;
  marginDeltaPct: number;
} {
  const itemKey = (it: EquipmentLineItem) =>
    `${(it.brand || '').trim()}::${(it.model || it.productName || '').trim()}`;
  const baseMap = new Map<string, EquipmentLineItem>();
  baseVersion.items.forEach((it) => baseMap.set(itemKey(it), it));
  const targetMap = new Map<string, EquipmentLineItem>();
  targetVersion.items.forEach((it) => targetMap.set(itemKey(it), it));

  const allKeys = Array.from(new Set([...baseMap.keys(), ...targetMap.keys()]));
  const rows: QuoteVersionDiffRow[] = allKeys.map((key) => {
    const b = baseMap.get(key);
    const t = targetMap.get(key);
    const baseQty = b ? Number(b.qty) || 0 : 0;
    const targetQty = t ? Number(t.qty) || 0 : 0;
    const baseUnitPrice = b && !b.isGift ? Number(b.unitPrice) || 0 : 0;
    const targetUnitPrice = t && !t.isGift ? Number(t.unitPrice) || 0 : 0;
    const baseCostPrice = b ? Number(b.costPrice ?? 0) || 0 : 0;
    const targetCostPrice = t ? Number(t.costPrice ?? 0) || 0 : 0;
    const baseSubtotal = baseQty * baseUnitPrice;
    const targetSubtotal = targetQty * targetUnitPrice;

    let status: QuoteVersionDiffRow['status'] = 'unchanged';
    if (!b && t) status = 'added';
    else if (b && !t) status = 'removed';
    else if (
      baseQty !== targetQty ||
      Math.round(baseUnitPrice * 100) !== Math.round(targetUnitPrice * 100) ||
      Math.round(baseCostPrice * 100) !== Math.round(targetCostPrice * 100)
    ) {
      status = 'changed';
    }

    return {
      key,
      brand: t?.brand || b?.brand || '',
      productName: t?.productName || b?.productName || '',
      model: t?.model || b?.model || '',
      status,
      baseQty,
      targetQty,
      qtyDelta: targetQty - baseQty,
      baseUnitPrice,
      targetUnitPrice,
      unitPriceDelta: targetUnitPrice - baseUnitPrice,
      baseCostPrice,
      targetCostPrice,
      baseSubtotal,
      targetSubtotal,
      subtotalDelta: targetSubtotal - baseSubtotal,
    };
  });

  return {
    rows,
    salesDelta:
      Math.round((targetVersion.totalSalesAmount - baseVersion.totalSalesAmount) * 100) / 100,
    costDelta:
      Math.round((targetVersion.totalCostAmount - baseVersion.totalCostAmount) * 100) / 100,
    marginDeltaPct:
      Math.round((targetVersion.grossMarginPct - baseVersion.grossMarginPct) * 10) / 10,
  };
}

/* ============================================================================
 * 5. 招投标授权函与保证金 CRUD / 退还核销
 * ========================================================================== */

function ensureMockBidding(projectId: string, fallbackBrand = '深信服'): ProjectBiddingInfo {
  const existing = mockBiddingStore.get(projectId);
  if (existing) return existing;
  const today = getTodayStr();
  const seed = hashSeed(projectId);
  const secondBrand = fallbackBrand === '华为' ? '深信服' : '华为';
  const info: ProjectBiddingInfo = {
    projectId,
    tenderNo: `ZAGZ-ZB-2026-${String(100 + (seed % 899))}`,
    agencyName: seed % 2 === 0 ? '广东省机电设备招标中心' : '中招国际招标有限公司',
    signupDeadline: addDays(today, 3),
    bidOpenAt: addDays(today, 6 + (seed % 9)),
    authLetters: [
      {
        id: `auth-${projectId}-1`,
        brand: fallbackBrand,
        authType: '唯一授权函',
        status: '已签发',
        authNo: `AUTH-${fallbackBrand.slice(0, 2)}-2026-${String(10 + (seed % 89))}`,
        issuedAt: addDays(today, -5),
        validUntil: addDays(today, 25),
      },
      {
        id: `auth-${projectId}-2`,
        brand: secondBrand,
        authType: '原厂服务承诺函',
        status: '审批中',
        validUntil: addDays(today, 30),
      },
    ],
    updatedAt: today,
  };
  mockBiddingStore.set(projectId, info);
  return info;
}

function ensureMockDeposits(projectId: string): BidDepositRecord[] {
  const existing = mockDepositsStore.get(projectId);
  if (existing) return existing;
  const today = getTodayStr();
  const seed = hashSeed(projectId);
  const seeded: BidDepositRecord[] = [
    {
      id: `dep-${projectId}-1`,
      projectId,
      depositType: '现金保证金',
      payeeAgency: seed % 2 === 0 ? '广东省机电设备招标中心' : '中招国际招标有限公司',
      amount: 20000 + (seed % 4) * 10000,
      paidDate: addDays(today, -32),
      expectedRefundDate: addDays(today, seed % 2 === 0 ? -5 : 8),
      refundedAmount: 0,
      status: '已缴纳',
      remark: '基本户公对公转出',
      createdBy: '林晓敏',
      createdAt: addDays(today, -32),
    },
  ];
  mockDepositsStore.set(projectId, seeded);
  return seeded;
}

export async function getProjectBidding(
  projectId: string,
  fallbackBrand = '深信服',
  signal?: AbortSignal
): Promise<ProjectBiddingInfo> {
  if (API_MODE === 'remote') {
    try {
      const res = await request<ProjectBiddingInfo>(
        SALES_UPGRADE_ENDPOINTS.bidding(projectId),
        { signal }
      );
      if (res.data) {
        return {
          projectId,
          tenderNo: res.data.tenderNo || '',
          agencyName: res.data.agencyName || '',
          signupDeadline: res.data.signupDeadline || '',
          bidOpenAt: res.data.bidOpenAt || '',
          authLetters: res.data.authLetters || [],
          updatedAt: res.data.updatedAt,
        };
      }
    } catch {
      return {
        projectId,
        tenderNo: '',
        agencyName: '',
        signupDeadline: '',
        bidOpenAt: '',
        authLetters: [],
      };
    }
  }
  return { ...ensureMockBidding(projectId, fallbackBrand) };
}

export async function saveProjectBidding(
  projectId: string,
  payload: Omit<ProjectBiddingInfo, 'projectId' | 'updatedAt'>
): Promise<ProjectBiddingInfo> {
  if (API_MODE === 'remote') {
    const res = await request<ProjectBiddingInfo>(
      SALES_UPGRADE_ENDPOINTS.bidding(projectId),
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    return res.data;
  }
  const next: ProjectBiddingInfo = {
    projectId,
    ...payload,
    updatedAt: getTodayStr(),
  };
  mockBiddingStore.set(projectId, next);
  return next;
}

export async function listBidDeposits(
  projectId: string,
  signal?: AbortSignal
): Promise<BidDepositRecord[]> {
  if (API_MODE === 'remote') {
    try {
      const res = await request<BidDepositRecord[]>(
        `${SALES_UPGRADE_ENDPOINTS.bidDeposits}?projectId=${encodeURIComponent(projectId)}`,
        { signal }
      );
      return res.data || [];
    } catch {
      return [];
    }
  }
  return [...ensureMockDeposits(projectId)];
}

export async function createBidDeposit(
  payload: Omit<BidDepositRecord, 'id' | 'refundedAmount' | 'status' | 'createdAt'>
): Promise<BidDepositRecord> {
  if (API_MODE === 'remote') {
    const res = await request<BidDepositRecord>(SALES_UPGRADE_ENDPOINTS.bidDeposits, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  }
  const list = ensureMockDeposits(payload.projectId);
  const created: BidDepositRecord = {
    ...payload,
    id: `dep-${Date.now()}`,
    refundedAmount: 0,
    status: '已缴纳',
    createdAt: getTodayStr(),
  };
  mockDepositsStore.set(payload.projectId, [created, ...list]);
  return created;
}

export async function refundBidDeposit(
  depositId: string,
  payload: { projectId: string; refundedAmount: number; remark?: string }
): Promise<BidDepositRecord> {
  if (API_MODE === 'remote') {
    const res = await request<BidDepositRecord>(
      SALES_UPGRADE_ENDPOINTS.bidDepositRefund(depositId),
      {
        method: 'POST',
        body: JSON.stringify({
          refundedAmount: payload.refundedAmount,
          remark: payload.remark,
        }),
      }
    );
    return res.data;
  }

  const list = ensureMockDeposits(payload.projectId);
  let updatedRecord: BidDepositRecord | null = null;
  const nextList = list.map((item) => {
    if (item.id !== depositId) return item;
    const totalRefunded = Math.min(item.amount, (item.refundedAmount || 0) + payload.refundedAmount);
    const status: BidDepositStatus = totalRefunded >= item.amount ? '已全额退还' : '部分退还';
    updatedRecord = {
      ...item,
      refundedAmount: totalRefunded,
      status,
      remark: payload.remark ? `${item.remark ? `${item.remark}；` : ''}${payload.remark}` : item.remark,
    };
    return updatedRecord;
  });
  mockDepositsStore.set(payload.projectId, nextList);
  if (!updatedRecord) throw new Error('未找到对应的保证金记录');
  return updatedRecord;
}

/* ============================================================================
 * 6. 导出《项目实施工作说明书 SOW》
 * ========================================================================== */

export async function exportProjectSow(
  projectId: string,
  meta?: {
    code?: string;
    name?: string;
    customerName?: string;
    brand?: string;
    expectedAmount?: number;
    items?: EquipmentLineItem[];
  }
): Promise<void> {
  const safeTitle = (meta?.name || meta?.code || projectId).replace(/[\\/:*?"<>|]/g, '_');
  if (API_MODE === 'remote') {
    await downloadBlob(SALES_UPGRADE_ENDPOINTS.sowExport(projectId), `${safeTitle}_SOW.html`);
    return;
  }

  const items = meta?.items || [];
  const rowsHtml =
    items.length > 0
      ? items
          .map(
            (it, idx) =>
              `<tr><td>${idx + 1}</td><td>${it.brand}</td><td>${it.productName}</td><td>${it.model}</td><td>${it.spec}</td><td>${it.qty} ${it.unit}</td></tr>`
          )
          .join('')
      : `<tr><td colspan="6">按商务确认最终设备清单执行</td></tr>`;

  const htmlDoc = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8" /><title>项目实施工作说明书 (SOW)</title><style>body{font-family:"Microsoft YaHei",sans-serif;padding:32px;color:#0f172a;line-height:1.6}h1{font-size:20px;border-bottom:2px solid #2356D8;padding-bottom:8px}h2{font-size:15px;color:#1d46b8;margin-top:20px}table{width:100%;border-collapse:collapse;margin-top:8px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f3f6fa}</style></head><body><h1>项目实施工作说明书（SOW）</h1><p><strong>项目名称：</strong>${meta?.name || projectId}</p><p><strong>项目编号：</strong>${meta?.code || projectId}　<strong>客户名称：</strong>${meta?.customerName || '—'}　<strong>主品牌：</strong>${meta?.brand || '—'}</p><p><strong>生成日期：</strong>${getTodayStr()}</p><h2>一、交付范围与设备清单</h2><table><thead><tr><th>序号</th><th>品牌</th><th>产品名称</th><th>型号</th><th>规格与服务</th><th>数量</th></tr></thead><tbody>${rowsHtml}</tbody></table><h2>二、实施里程碑与验收标准</h2><p>1. 货物到场开箱验收（签收单）；2. 上架加电与策略联调；3. 初验测试报告签署；4. 7×24 试运行及终验单签字闭环。</p><h2>三、售后服务承诺</h2><p>严格按合同约定及原厂质保条款提供远程支持与现场巡检服务。</p></body></html>`;

  const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeTitle}_SOW.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ============================================================================
 * 7. 周例会商机变化复盘（六大清单）
 * ========================================================================== */

export function getCurrentIsoWeekLabel(offset = 0): string {
  const day = new Date(Date.now() + 8 * 3600_000 - offset * 7 * 86400_000);
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const year = day.getUTCFullYear();
  const week = 1 + Math.floor((day.getTime() - Date.UTC(year, 0, 1)) / (7 * 86400_000));
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export async function getWeeklyPipelineDelta(
  compareWeek?: string,
  fallbackProjects: ProjectRecord[] = INITIAL_PROJECTS,
  signal?: AbortSignal
): Promise<WeeklyPipelineDeltaResponse> {
  const targetWeek = compareWeek || getCurrentIsoWeekLabel();
  if (API_MODE === 'remote') {
    try {
      const qs = compareWeek ? `?compareWeek=${encodeURIComponent(compareWeek)}` : '';
      const res = await request<WeeklyPipelineDeltaResponse>(
        `${SALES_UPGRADE_ENDPOINTS.weeklyDelta}${qs}`,
        { signal }
      );
      return {
        compareWeek: res.data?.compareWeek || targetWeek,
        newProjects: res.data?.newProjects || [],
        stageAdvanced: res.data?.stageAdvanced || [],
        wonDeals: res.data?.wonDeals || [],
        slippedSignDates: res.data?.slippedSignDates || [],
        shrunkAmounts: res.data?.shrunkAmounts || [],
        lostDeals: res.data?.lostDeals || [],
      };
    } catch {
      return {
        compareWeek: targetWeek,
        newProjects: [],
        stageAdvanced: [],
        wonDeals: [],
        slippedSignDates: [],
        shrunkAmounts: [],
        lostDeals: [],
      };
    }
  }

  const pool = fallbackProjects.length > 0 ? fallbackProjects : INITIAL_PROJECTS;
  const active = pool.filter((p) => p.projectStatus === '跟单中');
  const signed = pool.filter((p) => p.projectStatus === '签约');
  const lost = pool.filter((p) => p.projectStatus === '丢单');

  const toItem = (p: ProjectRecord, extra: Partial<WeeklyDeltaItem> = {}): WeeklyDeltaItem => ({
    projectId: p.id,
    projectCode: p.code,
    projectName: p.name,
    customerName: p.customerName,
    brand: p.brand,
    salesOwner: p.salesOwner,
    winStatus: p.winStatus,
    currentStage: p.stage,
    expectedAmount: p.expectedAmount,
    expectedSignDate: p.expectedSignDate,
    updatedAt: p.lastFollowAt,
    ...extra,
  });

  const stageOrder = ['需求挖掘', '项目立项', '方案评估', '采购准备', '采购执行', '项目中标', '合同签约'];

  const newProjects = active.slice(0, 3).map((p) => toItem(p));
  const stageAdvanced = active.slice(1, 5).map((p) => {
    const idx = Math.max(1, stageOrder.indexOf(p.stage));
    return toItem(p, { previousStage: stageOrder[idx - 1] || '需求挖掘' });
  });
  const wonDeals = (signed.length > 0 ? signed : active.slice(0, 2)).slice(0, 3).map((p) =>
    toItem(p, { currentStage: '合同签约' })
  );
  const slippedSignDates = active.slice(0, 4).map((p, idx) => {
    const slipDays = [14, 21, 9, 30][idx % 4];
    const prevDate = addDays(p.expectedSignDate || getTodayStr(), -slipDays);
    return toItem(p, {
      previousSignDate: prevDate,
      slipDays,
    });
  });
  const shrunkAmounts = active.slice(2, 5).map((p, idx) => {
    const ratio = [1.22, 1.15, 1.3][idx % 3];
    const previousAmount = Math.round((p.expectedAmount * ratio) / 1000) * 1000;
    return toItem(p, {
      previousAmount,
      amountDelta: p.expectedAmount - previousAmount,
    });
  });
  const lostDeals = (lost.length > 0 ? lost : pool.slice(-2)).slice(0, 3).map((p) =>
    toItem(p, {
      currentStage: '丢单/取消',
      lossReason: p.lossReason || '价格竞争落败',
    })
  );

  return {
    compareWeek: targetWeek,
    newProjects,
    stageAdvanced,
    wonDeals,
    slippedSignDates,
    shrunkAmounts,
    lostDeals,
  };
}

/* ============================================================================
 * 8. 实战赢单案例推荐与脱敏沉淀
 * ========================================================================== */

const BUILTIN_WIN_CASES: RecommendedWinCase[] = [
  {
    id: 'case-001',
    title: '某三甲医院等保 2.0 三级全栈边界与终端加固项目',
    industry: '医疗卫生',
    brand: '深信服',
    amountWan: 118.5,
    marginPct: 26.4,
    summary: '采用双机万兆 AF 防火墙 + EDR 1200 点 + 日志审计联动，通过 POC 勒索演练打穿竞争对手方案。',
    winKeyPoints: ['双机热备零中断割接方案', 'EDR 与边界联动封堵实测', '打包3年驻场巡检拉开价值'],
    similarityPct: 93,
    signedQuarter: '2026 Q3',
    referenceItems: [
      {
        id: 'case-001-i1',
        brand: '深信服',
        productName: '下一代防火墙 AF',
        invoiceName: '网络安全防火墙',
        model: 'AF-1000-FH1600',
        spec: '万兆双机热备 / 3年规则库',
        unit: '台',
        qty: 2,
        listPrice: 128000,
        costPrice: 68000,
        unitPrice: 93000,
        taxRate: 13,
        isStrategic: true,
      },
      {
        id: 'case-001-i2',
        brand: '深信服',
        productName: '终端检测响应平台 EDR',
        invoiceName: '终端安全软件',
        model: 'EDR-EP-1000',
        spec: '1000点终端授权 / 3年维保',
        unit: '套',
        qty: 1,
        listPrice: 165000,
        costPrice: 86000,
        unitPrice: 122000,
        taxRate: 13,
        isStrategic: true,
      },
    ],
  },
  {
    id: 'case-002',
    title: '某大型制造集团研发防泄密与文档透明加密项目',
    industry: '智能制造',
    brand: 'IP-guard',
    amountWan: 84.0,
    marginPct: 31.2,
    summary: '针对 CAD/UG 图纸外发管控，实施分级加密与审批外发流程，两周完成 800 终端平滑上线。',
    winKeyPoints: ['图纸全格式无损加解密验证', '离线出差审批无缝衔接', '按产线分批上线降低阻力'],
    similarityPct: 89,
    signedQuarter: '2026 Q2',
    referenceItems: [
      {
        id: 'case-002-i1',
        brand: 'IP-guard',
        productName: 'IP-guard 终端安全管理基础平台',
        invoiceName: '终端安全管理软件',
        model: 'IPG-V4-BASE-800',
        spec: '800终端许可 / 含审计与外设管控',
        unit: '套',
        qty: 1,
        listPrice: 148000,
        costPrice: 74000,
        unitPrice: 108000,
        taxRate: 13,
        isStrategic: true,
      },
      {
        id: 'case-002-i2',
        brand: 'IP-guard',
        productName: '文档透明加密模块',
        invoiceName: '文档加密软件',
        model: 'IPG-ENC-800',
        spec: '800点研发加密许可 / 3年升级服务',
        unit: '套',
        qty: 1,
        listPrice: 192000,
        costPrice: 98000,
        unitPrice: 142000,
        taxRate: 13,
        isStrategic: true,
      },
    ],
  },
  {
    id: 'case-003',
    title: '某省属能源集团园区核心网络与零信任安全升级',
    industry: '能源电力',
    brand: '华为',
    amountWan: 162.0,
    marginPct: 24.1,
    summary: '以华为 USG6600F + CloudEngine 核心交换重构多园区骨干网，提供 5 年原厂 SLA 与本地备机。',
    winKeyPoints: ['原厂唯一授权与备机先行保障', '多分支 IPsec 零接触上线', '分期付款匹配预算节奏'],
    similarityPct: 86,
    signedQuarter: '2026 Q3',
    referenceItems: [
      {
        id: 'case-003-i1',
        brand: '华为',
        productName: 'HiSecEngine USG6600F 防火墙',
        invoiceName: '安全网关设备',
        model: 'USG6655F-AC',
        spec: '双电源 / 万兆光口 / 3年安全特征库',
        unit: '台',
        qty: 2,
        listPrice: 168000,
        costPrice: 91000,
        unitPrice: 124000,
        taxRate: 13,
        isStrategic: true,
      },
      {
        id: 'case-003-i2',
        brand: '华为',
        productName: 'CloudEngine S6730 核心交换机',
        invoiceName: '网络交换机',
        model: 'S6730-H48X6C',
        spec: '48口万兆光 / 6口100G上行 / 双电源',
        unit: '台',
        qty: 2,
        listPrice: 132000,
        costPrice: 72000,
        unitPrice: 98000,
        taxRate: 13,
        isStrategic: false,
      },
    ],
  },
  {
    id: 'case-004',
    title: '某金融城商行 Web 应用防篡改与 API 攻击防护项目',
    industry: '金融保险',
    brand: '长亭',
    amountWan: 96.0,
    marginPct: 28.5,
    summary: '部署雷池 WAF 集群与牧云主机安全，拦截自动化爬虫与 0day 漏洞利用，满足银保监渗透演练指标。',
    winKeyPoints: ['语义分析引擎零误报实测', '高并发压测 0 丢包证明', '护网期间原厂专家联合值守'],
    similarityPct: 84,
    signedQuarter: '2026 Q1',
    referenceItems: [
      {
        id: 'case-004-i1',
        brand: '长亭',
        productName: '雷池下一代 Web 应用防火墙',
        invoiceName: 'Web应用防火墙',
        model: 'SafeLine-4000',
        spec: '4Gbps吞吐 / 双机集群 / 3年规则库',
        unit: '台',
        qty: 2,
        listPrice: 158000,
        costPrice: 82000,
        unitPrice: 118000,
        taxRate: 13,
        isStrategic: true,
      },
    ],
  },
];

export async function recommendCases(
  payload: {
    projectId?: string;
    industry?: string;
    brand?: string;
    query?: string;
    limit?: number;
  },
  signal?: AbortSignal
): Promise<RecommendedWinCase[]> {
  const limit = payload.limit ?? 3;
  if (API_MODE === 'remote') {
    try {
      const res = await request<RecommendedWinCase[]>(
        `${SALES_UPGRADE_ENDPOINTS.recommendCases}?${new URLSearchParams({
          q: [payload.industry, payload.brand, payload.query].filter(Boolean).join(' '),
          projectId: payload.projectId || '',
        })}`, { signal }
      );
      return (res.data || []).slice(0, limit);
    } catch {
      return [];
    }
  }

  const all = [...mockIngestedCases, ...BUILTIN_WIN_CASES];
  const scored = all.map((c) => {
    let boost = 0;
    if (payload.brand && c.brand === payload.brand) boost += 14;
    if (payload.industry && c.industry.includes(payload.industry)) boost += 10;
    const sim = Math.min(98, Math.max(72, c.similarityPct + boost - 8));
    return { ...c, similarityPct: sim };
  });
  scored.sort((a, b) => b.similarityPct - a.similarityPct);
  return scored.slice(0, limit);
}

export async function ingestWinCase(
  payload: IngestWinCasePayload
): Promise<{ id: string; desensitizedTitle: string }> {
  if (API_MODE === 'remote') {
    const res = await request<{ id: string; desensitizedTitle?: string }>(
      SALES_UPGRADE_ENDPOINTS.ingestCase,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return {
      id: res.data?.id || `case-${Date.now()}`,
      desensitizedTitle: res.data?.desensitizedTitle || payload.projectName,
    };
  }

  const desensitizedTitle =
    payload.desensitize !== false
      ? `某${payload.customerIndustry || '行业'}客户${payload.brand}实战赢单方案`
      : payload.projectName;
  const created: RecommendedWinCase = {
    id: `case-${Date.now()}`,
    title: desensitizedTitle,
    industry: payload.customerIndustry || '综合行业',
    brand: payload.brand || '深信服',
    amountWan: payload.amountWan || 0,
    summary: payload.summary || '按标准交付方案顺利签约落地。',
    winKeyPoints: ['实战经验库已脱敏归档'],
    similarityPct: 95,
    signedQuarter: `${new Date().getFullYear()} Q${Math.ceil((new Date().getMonth() + 1) / 3)}`,
    referenceItems: (payload.items || []).map((it) => ({ ...it })),
  };
  mockIngestedCases.unshift(created);
  return { id: created.id, desensitizedTitle };
}

export async function checkLeadCollision(companyName: string, creditCode: string, signal: AbortSignal) {
  type Match = { id: string; type: string; companyName: string; ownerName: string; matchBy: string };
  if (API_MODE !== 'remote') {
    const q = companyName.trim().toLowerCase();
    const normCredit = creditCode.trim().toUpperCase();
    if (!q && normCredit.length < 6) return [] as Match[];
    const matches: Match[] = [];
    for (const c of INITIAL_CUSTOMERS) {
      const nameHit = Boolean(q && (c.name.toLowerCase().includes(q) || (c.shortName || '').toLowerCase().includes(q)));
      const creditHit = Boolean(normCredit && getCustomerCreditCode(c).toUpperCase() === normCredit);
      if (nameHit || creditHit) {
        matches.push({
          id: c.id,
          type: 'customer',
          companyName: c.name,
          ownerName: c.salesOwner || '未分配',
          matchBy: creditHit ? 'creditCode' : 'companyName',
        });
      }
    }
    for (const ld of INITIAL_LEADS) {
      if (q && ld.customer.toLowerCase().includes(q)) {
        matches.push({
          id: ld.id,
          type: 'lead',
          companyName: ld.customer,
          ownerName: ld.owner || '未分配',
          matchBy: 'companyName',
        });
      }
    }
    return matches.slice(0, 6);
  }
  const res = await request<{ hasCollision: boolean; matches: Match[] }>('/sales/leads/collision-check', {
    method: 'POST', body: JSON.stringify({ companyName, creditCode }), signal,
  });
  return res.data.matches;
}

/* ============================================================================
 * 9. N03 · 招标书 RFP 拆标排雷、资质匹配与点对点技术偏离表（双模：mock | remote）
 * ========================================================================== */

export type RfpRiskStatus = 'matched' | 'pending' | 'gap';
export type RfpDeviationType = '无偏离' | '正偏离' | '负偏离';

export interface RfpDisqualifyRiskItem {
  clauseNo: string;
  requirement: string;
  severity: 'critical' | 'high' | 'warn';
  status: RfpRiskStatus;
  advice: string;
  needAuthBrand?: string;
  needAuthType?: VendorAuthLetterItem['authType'];
}

export interface RfpCertMatchStaff {
  id: string;
  name: string;
  dept?: string;
  certName?: string;
  expireDate?: string;
}

export interface RfpCertMatchItem {
  certKeyword: string;
  inStockCount: number;
  matchedStaff: RfpCertMatchStaff[];
}

export interface RfpDeviationRow {
  seq: number;
  section: string;
  tenderSpec: string;
  ourModel: string;
  ourSpec: string;
  deviation: RfpDeviationType;
  remark: string;
}

export interface RfpReviewRecord {
  id: string;
  projectId: string;
  fileName: string;
  analysisMode?: string;
  tendencyBrand: string;
  tendencyConfidence: number;
  tendencyReason: string;
  disqualifyRisks: RfpDisqualifyRiskItem[];
  certMatches: RfpCertMatchItem[];
  deviationRows: RfpDeviationRow[];
  confirmedBy?: string;
  confirmedAt?: string;
  createdAt: string;
}

export interface AnalyzeProjectRfpPayload {
  file?: File;
  rawText?: string;
  fileName?: string;
  fallbackBrand?: string;
}

export interface SaveRfpReviewPayload {
  deviationRows: RfpDeviationRow[];
  disqualifyRisks?: RfpDisqualifyRiskItem[];
  syncToAuthLetters?: boolean;
  confirm?: boolean;
}

const MOCK_RFP_STORAGE_KEY = 'zhonganoa_n03_rfp_reviews_v1';
const mockRfpReviewsStore = new Map<string, RfpReviewRecord>();
let mockRfpSeeded = false;

function readMockRfpMap(): Record<string, RfpReviewRecord> {
  try {
    const raw = localStorage.getItem(MOCK_RFP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, RfpReviewRecord>;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function writeMockRfpRecord(projectId: string, record: RfpReviewRecord): void {
  mockRfpReviewsStore.set(projectId, record);
  try {
    const map = readMockRfpMap();
    map[projectId] = record;
    localStorage.setItem(MOCK_RFP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function ensureMockRfpSeeded(): void {
  if (mockRfpSeeded) return;
  mockRfpSeeded = true;
  const saved = readMockRfpMap();
  Object.entries(saved).forEach(([pid, rec]) => {
    if (rec && rec.id) mockRfpReviewsStore.set(pid, rec);
  });
  const seedConfigs: Array<{ projectId: string; fileName: string; rawText: string; fallbackBrand: string; confirmed?: boolean }> = [
    {
      projectId: 'prj-02',
      fileName: '迈瑞医疗全球研发网零信任接入二期_招标文件技术卷.docx',
      rawText: '须提供深信服零信任网关原厂唯一授权函，要求项目经理持有 PMP 与 CISP 认证，满足双机热备及网端联动隔离规范。',
      fallbackBrand: '深信服',
      confirmed: true,
    },
    {
      projectId: 'prj-03',
      fileName: '比亚迪精密制造研发防泄密终端加密项目_招标规范书.pdf',
      rawText: '须满足 AutoCAD/UG 透明加密及离线外发审批，提供 IP-guard 原厂唯一授权函，拟派核心实施工程师须具备 CCIE 或同级专家认证。',
      fallbackBrand: 'IP-guard',
    },
    {
      projectId: 'prj-04',
      fileName: '思乐数据海南福彩核心网安全加固与MSP托管_采购技术需求.docx',
      rawText: '边界防火墙吞吐 ≥ 20Gbps，支持深信服 AF/EDR 联动及 7×24 现场巡检，提供原厂唯一授权函。',
      fallbackBrand: '深信服',
    },
  ];
  for (const cfg of seedConfigs) {
    if (!mockRfpReviewsStore.has(cfg.projectId)) {
      const built = buildMockRfpReview(cfg.projectId, {
        fileName: cfg.fileName,
        rawText: cfg.rawText,
        fallbackBrand: cfg.fallbackBrand,
      });
      if (cfg.confirmed) {
        built.confirmedBy = '李嘉豪';
        built.confirmedAt = '2026-12-22 16:30';
      }
      mockRfpReviewsStore.set(cfg.projectId, built);
    }
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeRfpReview(raw: RfpReviewRecord): RfpReviewRecord {
  return {
    ...raw,
    tendencyBrand: raw.tendencyBrand || '',
    tendencyConfidence: Number.isFinite(raw.tendencyConfidence)
      ? Math.max(0, Math.min(100, Math.round(raw.tendencyConfidence)))
      : 0,
    tendencyReason: raw.tendencyReason || '',
    disqualifyRisks: Array.isArray(raw.disqualifyRisks) ? raw.disqualifyRisks : [],
    certMatches: Array.isArray(raw.certMatches) ? raw.certMatches : [],
    deviationRows: Array.isArray(raw.deviationRows) ? raw.deviationRows : [],
  };
}

function detectRfpBrand(text: string, fileName: string, fallbackBrand: string): string {
  const merged = `${fileName} ${text}`.toLowerCase();
  if (merged.includes('ip-guard') || merged.includes('ipg') || merged.includes('透明加密') || merged.includes('溢信')) {
    return 'IP-guard';
  }
  if (merged.includes('usg') || merged.includes('cloudengine') || merged.includes('hcie') || merged.includes('华为') || merged.includes('huawei')) {
    return '华为';
  }
  if (merged.includes('深信服') || merged.includes('sangfor') || merged.includes('af-') || merged.includes('安全感知') || merged.includes('零信任')) {
    return '深信服';
  }
  if (merged.includes('长亭') || merged.includes('雷池') || merged.includes('waf')) {
    return '长亭';
  }
  return detectBrandFromFilename(fileName, fallbackBrand || '深信服');
}

function buildMockRfpReview(projectId: string, payload: AnalyzeProjectRfpPayload): RfpReviewRecord {
  const fileName = payload.file?.name || payload.fileName?.trim() || '招标技术规范书正文.txt';
  const rawText = (payload.rawText || '').trim();
  const brand = detectRfpBrand(rawText, fileName, payload.fallbackBrand || '深信服');
  const bidding = ensureMockBidding(projectId, brand);
  const existingBrandAuth = bidding.authLetters.find((a) => a.brand === brand);
  const authIssued = existingBrandAuth?.status === '已签发';
  const today = getTodayStr();
  const nowStr = `${today} ${new Date().toTimeString().slice(0, 5)}`;

  const brandProfiles: Record<
    string,
    {
      confidence: number;
      reason: string;
      certKeyword: string;
      certStaff: RfpCertMatchStaff[];
      deviations: RfpDeviationRow[];
    }
  > = {
    深信服: {
      confidence: 86,
      reason: '命中应用识别规则库、东西向微隔离联动及零信任网关特征参数 5 处',
      certKeyword: '深信服安全认证',
      certStaff: [
        { id: 'u12', name: '李嘉豪', dept: '技术服务部', certName: '深信服 SCSA/SCSP', expireDate: '2027-09-30' },
        { id: 'u15', name: '陈宇轩', dept: '售前方案部', certName: '深信服安全架构师', expireDate: '2027-05-15' },
      ],
      deviations: [
        {
          seq: 1,
          section: '4.1.2 边界吞吐性能',
          tenderSpec: '网络层吞吐量 ≥ 20Gbps，并发连接数 ≥ 400 万，万兆光口 ≥ 4 个',
          ourModel: 'AF-2000-FH2130B',
          ourSpec: '网络层吞吐 25Gbps，并发连接 450 万，标配 6 个 10GE SFP+ 光口',
          deviation: '正偏离',
          remark: '吞吐与光口规格均高于招标基线',
        },
        {
          seq: 2,
          section: '4.2.1 威胁检测联动',
          tenderSpec: '支持与终端安全平台联动一键隔离失陷主机，提供 3 年特征库升级',
          ourModel: 'AF-2000-FH2130B + EDR-EP-500',
          ourSpec: '原生网端联动封堵策略，含 3 年 IPS/AV 规则库及原厂质保',
          deviation: '无偏离',
          remark: '完全满足原厂网端协同要求',
        },
        {
          seq: 3,
          section: '4.3.4 双机冗余割接',
          tenderSpec: '支持双机主备/双主部署，故障切换时间 ≤ 1 秒，具备双冗余电源',
          ourModel: 'AF-2000-FH2130B（双机）',
          ourSpec: '标配冗余交流双电源，HA 切换时延 < 0.8 秒',
          deviation: '正偏离',
          remark: '支持业务零中断平滑切换',
        },
        {
          seq: 4,
          section: '4.5.2 现场驻场服务',
          tenderSpec: '要求提供 7×24 小时应急响应，并包含每季度 1 次现场安全巡检',
          ourModel: '标准原厂 3 年维保 + 季度巡检包',
          ourSpec: '原厂硬件先行备机 + 本地工程师季度现场巡检与等保复核支持',
          deviation: '无偏离',
          remark: '已计入售后服务承诺条款',
        },
      ],
    },
    华为: {
      confidence: 88,
      reason: '命中双机热备状态检测、国密硬件加速卡及万兆园区核心堆叠参数 6 处',
      certKeyword: 'HCIE-Security',
      certStaff: [
        { id: 'u08', name: '何志伟', dept: '交付中心', certName: 'HCIE-Security', expireDate: '2028-01-20' },
      ],
      deviations: [
        {
          seq: 1,
          section: '3.1.1 核心防火墙性能',
          tenderSpec: '防火墙吞吐量 ≥ 30Gbps，IPSec VPN 吞吐 ≥ 10Gbps，支持 SM2/SM3/SM4 国密算法',
          ourModel: 'HiSecEngine USG6655F-AC',
          ourSpec: '整机吞吐 40Gbps，IPSec 15Gbps，内置国密硬件加速引擎',
          deviation: '正偏离',
          remark: '实测性能预留充足冗余',
        },
        {
          seq: 2,
          section: '3.2.3 园区核心交换',
          tenderSpec: '≥ 48 个万兆光口，≥ 6 个 100G 上行口，支持 CSS2 集群堆叠与双电源',
          ourModel: 'CloudEngine S6730-H48X6C',
          ourSpec: '48×10GE SFP+，6×100GE QSFP28，支持双主控冗余电源与集群',
          deviation: '无偏离',
          remark: '完全符合核心网端口与堆叠规格',
        },
        {
          seq: 3,
          section: '3.4.1 硬件原厂质保',
          tenderSpec: '要求 5 年原厂质保及 4 小时备件到场服务',
          ourModel: '华为 5 年 7×24×4 备件服务',
          ourSpec: '目前报价单默认含 3 年维保，需追加 2 年原厂续保报价',
          deviation: '负偏离',
          remark: '须在终版报价补齐第 4–5 年原厂维保服务',
        },
      ],
    },
    'IP-guard': {
      confidence: 83,
      reason: '命中 CAD/UG 图纸透明加密、离线审批外发及 USB 外设精细管控条款 4 处',
      certKeyword: 'IP-guard 实施认证',
      certStaff: [
        { id: 'u16', name: '周凯文', dept: '技术服务部', certName: 'IP-guard 高级实施工程师', expireDate: '2027-08-18' },
      ],
      deviations: [
        {
          seq: 1,
          section: '5.1.1 文档透明加密',
          tenderSpec: '支持 AutoCAD、UG、SolidWorks 图纸落地自动加密且不改变研发人员操作习惯',
          ourModel: 'IP-guard V4 文档加密模块（800点）',
          ourSpec: '驱动级透明加解密，全面兼容主流二维/三维 CAD 及办公套件',
          deviation: '无偏离',
          remark: '支持研发终端无感加密',
        },
        {
          seq: 2,
          section: '5.2.4 移动与离线审批',
          tenderSpec: '支持出差离线终端临时解密授权与移动端外发审批留痕',
          ourModel: 'IP-guard 移动审批与离线网关',
          ourSpec: '支持企业微信/移动端审批与离线策略时效控制，全过程日志审计',
          deviation: '正偏离',
          remark: '支持水印溯源与多级会签',
        },
        {
          seq: 3,
          section: '5.3.2 国产化终端适配',
          tenderSpec: '需兼容麒麟、统信 UOS 桌面终端的审计与外设管控',
          ourModel: 'IP-guard 信创终端客户端',
          ourSpec: '原生适配麒麟 V10 / UOS，支持外设白名单与打印水印',
          deviation: '无偏离',
          remark: '已完成信创互认证',
        },
      ],
    },
  };

  const profile = brandProfiles[brand] || brandProfiles['深信服'];
  const needCcie = /ccie/i.test(rawText) || brand === '华为';

  const disqualifyRisks: RfpDisqualifyRiskItem[] = [
    {
      clauseNo: '第二章 2.5',
      requirement: `须提供所投 ${brand} 核心产品针对本项目的原厂唯一授权函及售后服务承诺函原件`,
      severity: 'critical',
      status: authIssued ? 'matched' : 'pending',
      advice: authIssued
        ? `项目台账中 ${brand} 唯一授权函已签发，开标前核对盖章原件与有效期即可`
        : `当前项目台账尚未签发 ${brand} 唯一授权函，建议点击一键补入授权函追踪并加急报备`,
      needAuthBrand: brand,
      needAuthType: '唯一授权函',
    },
    {
      clauseNo: '第三章 3.2',
      requirement: '拟派项目经理须持有有效 PMP 及 CISP 认证，并提供近 6 个月本单位社保证明',
      severity: 'critical',
      status: 'matched',
      advice: '在职人员已匹配赵建国（PMP 有效）、李嘉豪（CISP 有效），请确认标书是否强制同一人双证',
    },
    {
      clauseNo: '第四章 4.6',
      requirement: needCcie
        ? '项目核心实施团队需配备至少 1 名有效 CCIE 或同等级厂商专家认证工程师'
        : '要求所投安全设备具备公安部销售许可证及等保三级兼容检测报告',
      severity: needCcie ? 'high' : 'warn',
      status: needCcie ? 'gap' : 'pending',
      advice: needCcie
        ? '全司在职暂无有效 CCIE 证书，存在废标风险，需立即联系原厂或合作方协调挂证或发起技术澄清'
        : '请提前向原厂渠道专员申领最新版本检测报告复印件并加盖公章',
    },
  ];

  const certMatches: RfpCertMatchItem[] = [
    {
      certKeyword: 'PMP',
      inStockCount: 2,
      matchedStaff: [
        { id: 'u10', name: '赵建国', dept: '交付中心', certName: 'PMP 项目管理专家', expireDate: '2027-11-30' },
        { id: 'u11', name: '林志远', dept: '交付中心', certName: 'PMP 项目管理专家', expireDate: '2027-06-30' },
      ],
    },
    {
      certKeyword: 'CISP',
      inStockCount: 1,
      matchedStaff: [
        { id: 'u12', name: '李嘉豪', dept: '技术服务部', certName: 'CISP 注册信息安全专业人员', expireDate: '2027-09-15' },
      ],
    },
    {
      certKeyword: profile.certKeyword,
      inStockCount: profile.certStaff.length,
      matchedStaff: profile.certStaff,
    },
    ...(needCcie
      ? [
          {
            certKeyword: 'CCIE',
            inStockCount: 0,
            matchedStaff: [],
          },
        ]
      : []),
  ];

  return {
    id: `rfp-${projectId}-${Date.now()}`,
    projectId,
    fileName,
    analysisMode: 'rule_standard',
    tendencyBrand: brand,
    tendencyConfidence: profile.confidence,
    tendencyReason: profile.reason,
    disqualifyRisks,
    certMatches,
    deviationRows: profile.deviations.map((row) => ({ ...row })),
    createdAt: nowStr,
  };
}

export async function analyzeProjectRfp(
  projectId: string,
  payload: AnalyzeProjectRfpPayload
): Promise<RfpReviewRecord> {
  if (API_MODE === 'remote') {
    if (payload.file) {
      if (payload.file.size > 25 * 1024 * 1024) {
        throw new Error('招标文件大小不能超过 25 MB');
      }
      const formData = new FormData();
      formData.append('file', payload.file);
      const res = await request<RfpReviewRecord>(
        SALES_UPGRADE_ENDPOINTS.rfpAnalyze(projectId),
        {
          method: 'POST',
          body: formData,
          timeoutMs: 45_000,
        }
      );
      return normalizeRfpReview(res.data);
    }
    const rawText = (payload.rawText || '').trim();
    if (!rawText) {
      throw new Error('请上传招标文件或粘贴技术要求正文');
    }
    const res = await request<RfpReviewRecord>(
      SALES_UPGRADE_ENDPOINTS.rfpAnalyze(projectId),
      {
        method: 'POST',
        body: JSON.stringify({
          rawText,
          fileName: payload.fileName?.trim() || undefined,
        }),
        timeoutMs: 45_000,
      }
    );
    return normalizeRfpReview(res.data);
  }

  if (!payload.file && !(payload.rawText || '').trim()) {
    throw new Error('请上传招标文件或粘贴技术要求正文');
  }
  ensureMockRfpSeeded();
  const created = buildMockRfpReview(projectId, payload);
  writeMockRfpRecord(projectId, created);
  return normalizeRfpReview(created);
}

export async function getLatestRfpReview(
  projectId: string,
  signal?: AbortSignal
): Promise<RfpReviewRecord | null> {
  if (API_MODE === 'remote') {
    try {
      const res = await request<RfpReviewRecord | null>(
        SALES_UPGRADE_ENDPOINTS.rfpLatest(projectId),
        { signal }
      );
      return res.data ? normalizeRfpReview(res.data) : null;
    } catch {
      return null;
    }
  }
  ensureMockRfpSeeded();
  const existing = mockRfpReviewsStore.get(projectId);
  if (!existing) return null;
  return normalizeRfpReview({
    ...existing,
    disqualifyRisks: existing.disqualifyRisks.map((r) => ({ ...r })),
    certMatches: existing.certMatches.map((c) => ({
      ...c,
      matchedStaff: c.matchedStaff.map((s) => ({ ...s })),
    })),
    deviationRows: existing.deviationRows.map((d) => ({ ...d })),
  });
}

export async function saveRfpReview(
  projectId: string,
  reviewId: string,
  payload: SaveRfpReviewPayload
): Promise<RfpReviewRecord> {
  if (API_MODE === 'remote') {
    const res = await request<RfpReviewRecord>(
      SALES_UPGRADE_ENDPOINTS.rfpReviewById(projectId, reviewId),
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    return normalizeRfpReview(res.data);
  }

  ensureMockRfpSeeded();
  const existing = mockRfpReviewsStore.get(projectId);
  if (!existing || existing.id !== reviewId) {
    throw new Error('未找到对应的拆标记录，请重新拆标');
  }

  let nextRisks = payload.disqualifyRisks
    ? payload.disqualifyRisks.map((r) => ({ ...r }))
    : existing.disqualifyRisks.map((r) => ({ ...r }));

  if (payload.syncToAuthLetters) {
    const bidding = ensureMockBidding(projectId, existing.tendencyBrand || '深信服');
    const authBrand = existing.tendencyBrand || '深信服';
    const hasLetter = bidding.authLetters.some(
      (a) => a.brand === authBrand && a.authType === '唯一授权函'
    );
    if (!hasLetter) {
      const nextLetters: VendorAuthLetterItem[] = [
        ...bidding.authLetters,
        {
          id: `auth-rfp-${Date.now()}`,
          brand: authBrand,
          authType: '唯一授权函',
          status: '审批中',
          remark: '由标书排雷自动补齐跟踪',
        },
      ];
      mockBiddingStore.set(projectId, {
        ...bidding,
        authLetters: nextLetters,
        updatedAt: getTodayStr(),
      });
    }
    nextRisks = nextRisks.map((r) =>
      r.needAuthBrand || r.requirement.includes('授权函')
        ? {
            ...r,
            status: r.status === 'matched' ? 'matched' : 'pending',
            advice: `已同步至原厂授权函台账（${authBrand} 唯一授权函），请跟进原厂盖章签发`,
          }
        : r
    );
  }

  const nowStr = `${getTodayStr()} ${new Date().toTimeString().slice(0, 5)}`;
  const updated: RfpReviewRecord = {
    ...existing,
    deviationRows: payload.deviationRows.map((row, idx) => ({ ...row, seq: idx + 1 })),
    disqualifyRisks: nextRisks,
    confirmedBy: payload.confirm ? '当前用户' : existing.confirmedBy,
    confirmedAt: payload.confirm ? nowStr : existing.confirmedAt,
  };
  writeMockRfpRecord(projectId, updated);
  return normalizeRfpReview(updated);
}

export async function exportRfpDeviationTable(
  projectId: string,
  reviewId: string,
  meta?: { projectName?: string; record?: RfpReviewRecord }
): Promise<void> {
  const safeTitle = (meta?.projectName || projectId).replace(/[\\/:*?"<>|]/g, '_');
  if (API_MODE === 'remote') {
    await downloadBlob(
      SALES_UPGRADE_ENDPOINTS.rfpExport(projectId, reviewId),
      `${safeTitle}_点对点技术偏离表.html`
    );
    return;
  }

  const record = meta?.record || mockRfpReviewsStore.get(projectId);
  const rows = record?.deviationRows || [];
  const rowsHtml =
    rows.length > 0
      ? rows
          .map(
            (r, idx) =>
              `<tr><td>${idx + 1}</td><td>${escapeHtml(r.section)}</td><td>${escapeHtml(r.tenderSpec)}</td><td>${escapeHtml(r.ourModel)}</td><td>${escapeHtml(r.ourSpec)}</td><td>${escapeHtml(r.deviation)}</td><td>${escapeHtml(r.remark)}</td></tr>`
          )
          .join('')
      : `<tr><td colspan="7">暂无偏离表条目</td></tr>`;

  const htmlDoc = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8" /><title>点对点技术规格响应与偏离表</title><style>body{font-family:"Microsoft YaHei",sans-serif;padding:28px;color:#0f172a;line-height:1.55}h1{font-size:19px;border-bottom:2px solid #2356D8;padding-bottom:8px;margin-bottom:12px}p{font-size:12px;color:#475569;margin:4px 0}table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:7px 8px;text-align:left;vertical-align:top}th{background:#f3f6fa;font-weight:700;color:#0f172a}</style></head><body><h1>点对点技术规格响应与偏离表</h1><p><strong>项目名称：</strong>${escapeHtml(meta?.projectName || projectId)}　<strong>招标文件：</strong>${escapeHtml(record?.fileName || '—')}　<strong>生成日期：</strong>${getTodayStr()}</p><p><strong>参数倾向参考：</strong>${escapeHtml(record?.tendencyBrand || '—')}（${record?.tendencyConfidence ?? 0}%）</p><table><thead><tr><th style="width:42px">序号</th><th style="width:120px">招标章节</th><th>招标技术规格要求</th><th style="width:140px">我司应标型号</th><th>应标规格响应</th><th style="width:76px">偏离情况</th><th style="width:160px">说明</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;

  const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeTitle}_点对点技术偏离表.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ============================================================================
 * 10. N07 · 商机客观行为验真与赢单教练（双模：mock | remote）
 * ========================================================================== */

export type DealTruthSignalCode =
  | 'SINGLE_THREAD'
  | 'FAKE_COMMIT'
  | 'CHRONIC_SLIP'
  | 'MISSING_AUTH'
  | string;

export interface DealTruthSignal {
  code: DealTruthSignalCode;
  label: string;
  severity: 'high' | 'warn';
  evidence: string;
}

export interface DealTruthAuditItem {
  projectId: string;
  truthScore: number;
  slipCount: number;
  signals: DealTruthSignal[];
  coachActions: string[];
}

export interface SubmitProjectCoachReviewPayload {
  actionTitle?: string;
  dueDate?: string;
  dismissSignalCode?: string;
  managerNote?: string;
}

export interface SubmitProjectCoachReviewResult {
  projectId: string;
  planId?: string;
  dismissedSignalCode?: string;
  reviewedAt: string;
}

const MOCK_COACH_DISMISSALS_KEY = 'zhonganoa_n07_coach_dismissals_v1';
const mockCoachDismissalsStore = new Set<string>(
  (() => {
    try {
      const raw = localStorage.getItem(MOCK_COACH_DISMISSALS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
      return [];
    }
  })()
);

function persistCoachDismissals(): void {
  try {
    localStorage.setItem(MOCK_COACH_DISMISSALS_KEY, JSON.stringify(Array.from(mockCoachDismissalsStore)));
  } catch {
    // ignore
  }
}

function buildMockTruthAuditForProject(project: ProjectRecord): DealTruthAuditItem {
  const seed = hashSeed(`${project.id}|${project.code}|${project.brand}`);
  const today = getTodayStr();
  const signals: DealTruthSignal[] = [];
  const isDismissed = (code: string) => mockCoachDismissalsStore.has(`${project.id}::${code}`);

  const isLargeDeal = (project.expectedAmount || 0) >= 300_000;
  const isAdvancedStage = !['需求挖掘'].includes(project.stage);
  const isOverdue = Boolean(project.expectedSignDate && project.expectedSignDate < today);
  const stagnantDays = project.stagnantDays ?? 0;

  if (isLargeDeal && isAdvancedStage && seed % 3 !== 0 && !isDismissed('SINGLE_THREAD')) {
    signals.push({
      code: 'SINGLE_THREAD',
      label: '单线联系',
      severity: 'high',
      evidence: `预签金额 ¥${(project.expectedAmount / 10000).toFixed(1)} 万，当前仅登记 1 位 IT 经办人，缺少分管领导或信息中心主任接触记录`,
    });
  }

  if (
    project.winStatus === '必签' &&
    (stagnantDays >= 14 || seed % 2 === 0) &&
    !isDismissed('FAKE_COMMIT')
  ) {
    signals.push({
      code: 'FAKE_COMMIT',
      label: '21天零推进',
      severity: 'high',
      evidence: '已归入必签池，但近 21 天内缺少上门拜访记录、报价版本更新与售前测试推进',
    });
  }

  const slipCount = isOverdue ? 2 + (seed % 2) : seed % 4 === 0 ? 2 : 0;
  if (slipCount >= 2 && !isDismissed('CHRONIC_SLIP')) {
    signals.push({
      code: 'CHRONIC_SLIP',
      label: `滑坡 x${slipCount}`,
      severity: slipCount >= 3 ? 'high' : 'warn',
      evidence: `预计签约日期累计向后推迟 ${slipCount} 次，需复核客户立项批复与付款排期`,
    });
  }

  if (
    ['招投标', '方案验证', '方案评估', '采购准备', '采购执行'].includes(project.stage) &&
    seed % 3 === 1 &&
    !isDismissed('MISSING_AUTH')
  ) {
    signals.push({
      code: 'MISSING_AUTH',
      label: '缺原厂授权',
      severity: 'warn',
      evidence: `已进入${project.stage}阶段，${project.brand || '核心原厂'}唯一授权函尚未确认签发`,
    });
  }

  const deduction = signals.reduce((sum, s) => sum + (s.severity === 'high' ? 22 : 12), 0);
  const truthScore = Math.max(28, Math.min(96, 94 - deduction));

  const coachActions: string[] = [];
  if (signals.some((s) => s.code === 'SINGLE_THREAD')) {
    coachActions.push(
      `本周安排售前架构师携 ${project.brand || '同行业'} 标杆案例拜访客户信息中心负责人，打破单线对接`
    );
  }
  if (signals.some((s) => s.code === 'FAKE_COMMIT')) {
    coachActions.push(
      '48 小时内完成一轮上门需求复盘并提交新版正式报价单，明确下一节点签字人'
    );
  }
  if (signals.some((s) => s.code === 'CHRONIC_SLIP')) {
    coachActions.push(
      '核实客户采购审批卡点与预算生效时间，若本月无法挂网则调回可控池避免预测失真'
    );
  }
  if (signals.some((s) => s.code === 'MISSING_AUTH')) {
    coachActions.push(
      `立即向 ${project.brand || '原厂'} 渠道接口人提交项目唯一授权函与参数确认函申请`
    );
  }
  const fallbacks = [
    `梳理 ${project.customerShortName || project.customerName} 关键决策链，确认技术评分与商务评审权重`,
    `拉齐销售、售前与交付三方核对 ${project.brand || '核心产品'} 交付周期与实施边界`,
    '更新本阶段证明材料并锁定下周客户高层对齐会议时间',
  ];
  for (const fb of fallbacks) {
    if (coachActions.length >= 3) break;
    coachActions.push(fb);
  }

  return {
    projectId: project.id,
    truthScore,
    slipCount,
    signals,
    coachActions: coachActions.slice(0, 3),
  };
}

export async function getProjectsTruthfulnessAudit(
  params?: {
    winStatus?: string;
    onlyRisky?: boolean;
    projects?: ProjectRecord[];
  },
  signal?: AbortSignal
): Promise<Record<string, DealTruthAuditItem>> {
  if (API_MODE === 'remote') {
    try {
      const qs = new URLSearchParams();
      if (params?.winStatus) qs.set('winStatus', params.winStatus);
      if (params?.onlyRisky) qs.set('onlyRisky', 'true');
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await request<Record<string, DealTruthAuditItem>>(
        `${SALES_UPGRADE_ENDPOINTS.truthfulnessAudit}${suffix}`,
        { signal }
      );
      const rawMap = res.data || {};
      const normalized: Record<string, DealTruthAuditItem> = {};
      Object.entries(rawMap).forEach(([pid, item]) => {
        if (!item) return;
        normalized[pid] = {
          projectId: item.projectId || pid,
          truthScore: Number.isFinite(item.truthScore) ? Math.round(item.truthScore) : 100,
          slipCount: Number.isFinite(item.slipCount) ? item.slipCount : 0,
          signals: Array.isArray(item.signals) ? item.signals : [],
          coachActions: Array.isArray(item.coachActions) ? item.coachActions : [],
        };
      });
      return normalized;
    } catch {
      return {};
    }
  }

  const pool =
    params?.projects && params.projects.length > 0 ? params.projects : INITIAL_PROJECTS;
  const result: Record<string, DealTruthAuditItem> = {};
  pool.forEach((p) => {
    if (p.projectStatus !== '跟单中') return;
    if (params?.winStatus && p.winStatus !== params.winStatus) return;
    const item = buildMockTruthAuditForProject(p);
    if (params?.onlyRisky && item.signals.length === 0) return;
    result[p.id] = item;
  });
  return result;
}

export async function submitProjectCoachReview(
  projectId: string,
  payload: SubmitProjectCoachReviewPayload
): Promise<SubmitProjectCoachReviewResult> {
  if (API_MODE === 'remote') {
    const res = await request<SubmitProjectCoachReviewResult>(
      SALES_UPGRADE_ENDPOINTS.coachReview(projectId),
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return {
      projectId,
      planId: res.data?.planId,
      dismissedSignalCode: res.data?.dismissedSignalCode ?? payload.dismissSignalCode,
      reviewedAt: res.data?.reviewedAt || getTodayStr(),
    };
  }

  if (payload.dismissSignalCode) {
    mockCoachDismissalsStore.add(`${projectId}::${payload.dismissSignalCode}`);
    persistCoachDismissals();
  }
  let createdPlanId: string | undefined;
  if (payload.actionTitle?.trim()) {
    const matchedProj = INITIAL_PROJECTS.find((p) => p.id === projectId);
    const targetMonth = (payload.dueDate || getTodayStr()).slice(0, 7);
    const created = await dailyReportApi.createWorkPlan({
      title: `[赢单整改] ${payload.actionTitle.trim()}`,
      owner: matchedProj?.salesOwner || '王海洋',
      dept: '销售一部（政企与制造）',
      progress: 10,
      targetMonth,
    });
    createdPlanId = created.data.id;
  }
  return {
    projectId,
    planId: createdPlanId,
    dismissedSignalCode: payload.dismissSignalCode,
    reviewedAt: `${getTodayStr()} ${new Date().toTimeString().slice(0, 5)}`,
  };
}
