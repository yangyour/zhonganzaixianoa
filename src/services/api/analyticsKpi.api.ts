/**
 * M14 销售与 KA 目标倒推沙盘、三级折叠经营分析 BI、KPI 组装器与指挥大屏 API 服务层
 * 双模运行（mock | remote），所有财务、比率、覆盖倍数与达成率计算均做严格除零与 NaN 保护。
 */
import type { FeatureKey } from '@/config/editions';
import {
  KPI_METRIC_LIBRARY,
  computeKpiItemScore,
  type KpiCategory,
  type KpiMetricDefinition,
} from '@/config/kpiLibrary';
import type { DailyReportRow } from '@/mock/businessData';
import { INITIAL_KPI_TEMPLATES, INITIAL_SALES_TARGETS } from '@/mock/enhancedSeedData';
import { API_MODE, request } from '@/services/http';
import type {
  ChannelPartnerRecord,
  CustomerRecord,
  GenericRow,
  HubRow,
  KpiDispatchRecord,
  KpiTemplateConfig,
  KpiTemplateItem,
  LiveActivityEvent,
  MspSyncedTicket,
  ProjectRecord,
  SalesTargetRecord,
} from '@/types/oa';
import { getNowDateTimeStr, getTodayStr } from '@/utils/date';

export const COVERAGE_ALERT_THRESHOLD = 1.5;

export function isShapeCompatible<T>(remote: unknown, local: T): remote is T {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) return false;
  if (!local || typeof local !== 'object' || Array.isArray(local)) return true;
  const r = remote as Record<string, unknown>;
  for (const [k, lv] of Object.entries(local as Record<string, unknown>)) {
    const rv = r[k];
    if (lv === null || lv === undefined) continue;
    if (Array.isArray(lv)) {
      if (!Array.isArray(rv)) return false;
    } else if (typeof lv === 'object') {
      if (!rv || typeof rv !== 'object' || Array.isArray(rv)) return false;
      const rSub = rv as Record<string, unknown>;
      for (const [sk, slv] of Object.entries(lv as Record<string, unknown>)) {
        if (slv === null || slv === undefined) continue;
        if (Array.isArray(slv) ? !Array.isArray(rSub[sk]) : typeof rSub[sk] !== typeof slv) {
          return false;
        }
      }
    } else if (typeof rv !== typeof lv) {
      return false;
    }
  }
  return true;
}

function pickSafePayload<T>(remote: unknown, local: T): T {
  return isShapeCompatible(remote, local) ? remote : local;
}

const ANALYTICS_KPI_ENDPOINTS = {
  targets: {
    salesSandbox: '/targets/sales-sandbox',
    salesUpsert: '/targets/sales',
    kaClients: '/targets/ka-clients',
    kaClientUpsert: (customerId: string) => `/targets/ka-clients/${encodeURIComponent(customerId)}`,
    quarterRatios: '/targets/quarter-ratios',
  },
  analytics: {
    businessMatrix: '/analytics/bi-matrix',
    realtimeProgress: '/analytics/realtime-progress',
    commandScreen: '/analytics/command-screen',
  },
  kpi: {
    metrics: '/kpi/metrics',
    templates: '/kpi/templates',
    templateDispatch: (templateId: string) => `/kpi/templates/${encodeURIComponent(templateId)}/dispatch`,
    evaluations: '/kpi/evaluations',
    evidence: '/kpi/evaluations/evidence',
    calibrate: (evaluationId: string) => `/kpi/evaluations/${encodeURIComponent(evaluationId)}/calibrate`,
  },
} as const;

export type ApiSourceMode = 'remote' | 'mock' | 'fallback';

export interface AnalyticsApiResult<T> {
  data: T;
  source: ApiSourceMode;
  fallbackReason?: string;
}

export interface QuarterRatioConfig {
  q1: number;
  q2: number;
  q3: number;
  q4: number;
}

export interface WeightValidationResult {
  ok: boolean;
  sum: number;
  diff: number;
  message?: string;
}

/* ============================================================================
 * 通用数值安全工具（杜绝除零、NaN 与 Infinity）
 * ========================================================================== */

export function safeNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function safeRound(value: number, decimals = 1): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function safeDivide(numerator: number, denominator: number, fallback = 0, decimals = 2): number {
  const num = safeNumber(numerator, 0);
  const den = safeNumber(denominator, 0);
  if (den <= 0) return fallback;
  return safeRound(num / den, decimals);
}

export function safePercent(numerator: number, denominator: number, decimals = 1): number {
  const num = safeNumber(numerator, 0);
  const den = safeNumber(denominator, 0);
  if (den <= 0) return 0;
  return safeRound((Math.max(0, num) / den) * 100, decimals);
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function getErrMessage(err: unknown, fallback = '接口暂不可用，已切换本地视图'): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部' && v !== '全部部门' && v !== '全部品牌' && v !== '全部大区') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

/* ============================================================================
 * 严格 100% 校验工具（季度权重 & KPI 模板权重）
 * ========================================================================== */

export function validateQuarterRatios(ratios: QuarterRatioConfig): WeightValidationResult {
  const q1 = safeNumber(ratios.q1, 0);
  const q2 = safeNumber(ratios.q2, 0);
  const q3 = safeNumber(ratios.q3, 0);
  const q4 = safeNumber(ratios.q4, 0);
  if (q1 < 0 || q2 < 0 || q3 < 0 || q4 < 0) {
    return { ok: false, sum: safeRound(q1 + q2 + q3 + q4, 1), diff: 0, message: '各季度权重不能为负数' };
  }
  const sum = safeRound(q1 + q2 + q3 + q4, 2);
  const diff = safeRound(100 - sum, 2);
  if (Math.abs(diff) > 0.001) {
    return {
      ok: false,
      sum,
      diff,
      message: `Q1~Q4 季度权重合计必须严格等于 100%（当前 ${sum}%，${diff > 0 ? `还差 ${diff}%` : `超出 ${Math.abs(diff)}%`}）`,
    };
  }
  return { ok: true, sum: 100, diff: 0 };
}

export function validateKpiTemplateWeights(items: KpiTemplateItem[]): WeightValidationResult {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, sum: 0, diff: 100, message: '请至少选择 1 项 KPI 指标' };
  }
  const hasInvalid = items.some((it) => !Number.isFinite(it.weight) || it.weight <= 0);
  const sum = safeRound(
    items.reduce((s, it) => s + Math.max(0, safeNumber(it.weight, 0)), 0),
    2
  );
  const diff = safeRound(100 - sum, 2);
  if (hasInvalid) {
    return { ok: false, sum, diff, message: '每项指标权重必须大于 0%' };
  }
  if (Math.abs(diff) > 0.001) {
    return {
      ok: false,
      sum,
      diff,
      message: `模板指标权重合计必须严格等于 100%（当前 ${sum}%，${diff > 0 ? `还差 ${diff}%` : `超出 ${Math.abs(diff)}%`}）`,
    };
  }
  return { ok: true, sum: 100, diff: 0 };
}

export function normalizeWeightsTo100(items: KpiTemplateItem[]): KpiTemplateItem[] {
  if (items.length === 0) return items;
  const total = items.reduce((s, it) => s + Math.max(1, safeNumber(it.weight, 1)), 0);
  let assigned = 0;
  return items.map((it, idx) => {
    if (idx === items.length - 1) {
      return { ...it, weight: Math.max(1, 100 - assigned) };
    }
    const raw = Math.max(1, Math.round((Math.max(1, safeNumber(it.weight, 1)) / total) * 100));
    const clamped = Math.min(raw, 100 - assigned - (items.length - 1 - idx));
    assigned += clamped;
    return { ...it, weight: clamped };
  });
}

/* ============================================================================
 * 一、目标管理 API（/api/v1/targets/*）
 * ========================================================================== */

export type SalesTargetPeriod = 'YEAR' | 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'MONTH';

export interface SalesTargetSandboxParams {
  period?: SalesTargetPeriod;
  dept?: string;
  keyword?: string;
  year?: number;
}

export interface SalesTargetSandboxContext {
  salesTargets: SalesTargetRecord[];
  salesContracts: HubRow[];
  projects: ProjectRecord[];
  quarterRatios: QuarterRatioConfig;
  contractModuleEnabled?: boolean;
}

export interface SalesTargetSandboxRow {
  record: SalesTargetRecord;
  totalTargetWan: number;
  productTargetWan: number;
  renewTargetWan: number;
  signedWan: number;
  gapWan: number;
  mustWinWan: number;
  pipelineWan: number;
  mustWinCoverage: number | null;
  pipelineCoverage: number | null;
  isCoverageAlert: boolean;
  achievePct: number;
}

export interface SalesTargetSandboxSummary {
  totalTargetWan: number;
  totalSignedWan: number;
  totalGapWan: number;
  totalMustWinWan: number;
  totalPipelineWan: number;
  mustWinCoverage: number | null;
  pipelineCoverage: number | null;
  isCoverageAlert: boolean;
  alertOwnerCount: number;
  achievePct: number;
}

export interface SalesTargetSandboxData {
  period: SalesTargetPeriod;
  periodFactor: number;
  rows: SalesTargetSandboxRow[];
  summary: SalesTargetSandboxSummary;
  deptOptions: string[];
}

export function resolvePeriodFactor(period: SalesTargetPeriod, ratios: QuarterRatioConfig): number {
  const safeRatios = {
    q1: Math.max(0, safeNumber(ratios.q1, 15)),
    q2: Math.max(0, safeNumber(ratios.q2, 15)),
    q3: Math.max(0, safeNumber(ratios.q3, 30)),
    q4: Math.max(0, safeNumber(ratios.q4, 40)),
  };
  switch (period) {
    case 'Q1':
      return safeRatios.q1 / 100;
    case 'Q2':
      return safeRatios.q2 / 100;
    case 'Q3':
      return safeRatios.q3 / 100;
    case 'Q4':
      return safeRatios.q4 / 100;
    case 'MONTH':
      return safeRatios.q4 / 300;
    case 'YEAR':
    default:
      return 1;
  }
}

export function computeSalesTargetSandbox(
  params: SalesTargetSandboxParams,
  ctx: SalesTargetSandboxContext
): SalesTargetSandboxData {
  const period: SalesTargetPeriod = params.period || 'YEAR';
  const periodFactor = resolvePeriodFactor(period, ctx.quarterRatios);
  const deptFilter = params.dept || '全部部门';
  const kw = (params.keyword || '').trim().toLowerCase();
  const useContracts = ctx.contractModuleEnabled !== false;

  const deptOptions = ['全部部门', ...Array.from(new Set(ctx.salesTargets.map((t) => t.dept)))];

  const rows: SalesTargetSandboxRow[] = ctx.salesTargets
    .filter((t) => {
      if (deptFilter !== '全部部门' && t.dept !== deptFilter) return false;
      if (
        kw &&
        !t.owner.toLowerCase().includes(kw) &&
        !t.dept.toLowerCase().includes(kw) &&
        !t.brandTargets.some((b) => b.brand.toLowerCase().includes(kw))
      ) {
        return false;
      }
      return true;
    })
    .map((t) => {
      const productTargetWan = safeRound(safeNumber(t.productTargetWan) * periodFactor, 1);
      const renewTargetWan = safeRound(safeNumber(t.renewTargetWan) * periodFactor, 1);
      const totalTargetWan = safeRound(productTargetWan + renewTargetWan, 1);

      const contractSignedRaw = ctx.salesContracts
        .filter((sc) => sc.owner === t.owner)
        .reduce((s, sc) => s + safeNumber(sc.amount) / 10000, 0);
      const projectSignedRaw = ctx.projects
        .filter((p) => p.salesOwner === t.owner && p.projectStatus === '签约')
        .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0);

      const signedBase = useContracts && contractSignedRaw > 0 ? contractSignedRaw : projectSignedRaw;
      const signedWan = safeRound(signedBase * periodFactor, 1);
      const gapWan = safeRound(Math.max(0, totalTargetWan - signedWan), 1);

      const activeProjects = ctx.projects.filter(
        (p) => p.salesOwner === t.owner && p.projectStatus === '跟单中'
      );
      const pipelineWan = safeRound(
        activeProjects.reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
        1
      );
      const mustWinWan = safeRound(
        activeProjects
          .filter((p) => p.winStatus === '必签')
          .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
        1
      );

      const mustWinCoverage = gapWan > 0 ? safeDivide(mustWinWan, gapWan, 0, 2) : null;
      const pipelineCoverage = gapWan > 0 ? safeDivide(pipelineWan, gapWan, 0, 2) : null;
      const isCoverageAlert = gapWan > 0 && (mustWinCoverage ?? 0) < COVERAGE_ALERT_THRESHOLD;
      const achievePct = safePercent(signedWan, totalTargetWan, 1);

      return {
        record: t,
        totalTargetWan,
        productTargetWan,
        renewTargetWan,
        signedWan,
        gapWan,
        mustWinWan,
        pipelineWan,
        mustWinCoverage,
        pipelineCoverage,
        isCoverageAlert,
        achievePct,
      };
    });

  const totalTargetWan = safeRound(rows.reduce((s, r) => s + r.totalTargetWan, 0), 1);
  const totalSignedWan = safeRound(rows.reduce((s, r) => s + r.signedWan, 0), 1);
  const totalGapWan = safeRound(Math.max(0, totalTargetWan - totalSignedWan), 1);
  const totalMustWinWan = safeRound(rows.reduce((s, r) => s + r.mustWinWan, 0), 1);
  const totalPipelineWan = safeRound(rows.reduce((s, r) => s + r.pipelineWan, 0), 1);
  const mustWinCoverage = totalGapWan > 0 ? safeDivide(totalMustWinWan, totalGapWan, 0, 2) : null;
  const pipelineCoverage = totalGapWan > 0 ? safeDivide(totalPipelineWan, totalGapWan, 0, 2) : null;
  const isCoverageAlert = totalGapWan > 0 && (mustWinCoverage ?? 0) < COVERAGE_ALERT_THRESHOLD;
  const alertOwnerCount = rows.filter((r) => r.isCoverageAlert).length;
  const achievePct = safePercent(totalSignedWan, totalTargetWan, 1);

  return {
    period,
    periodFactor,
    rows,
    summary: {
      totalTargetWan,
      totalSignedWan,
      totalGapWan,
      totalMustWinWan,
      totalPipelineWan,
      mustWinCoverage,
      pipelineCoverage,
      isCoverageAlert,
      alertOwnerCount,
      achievePct,
    },
    deptOptions,
  };
}

/**
 * 获取销售目标倒推四联沙盘
 * GET /api/v1/targets/sales-sandbox
 */
export async function getSalesTargetSandbox(
  params: SalesTargetSandboxParams,
  ctx: SalesTargetSandboxContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<SalesTargetSandboxData>> {
  const local = computeSalesTargetSandbox(params, ctx);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({
      period: params.period,
      dept: params.dept,
      keyword: params.keyword?.trim(),
      year: params.year,
    });
    const res = await request<SalesTargetSandboxData>(
      `${ANALYTICS_KPI_ENDPOINTS.targets.salesSandbox}${qs}`,
      { method: 'GET', signal }
    );
    return { data: pickSafePayload(res.data, local), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 新建或更新个人年度业绩目标与品牌拆解
 * PUT /api/v1/targets/sales
 */
export async function upsertSalesTarget(
  record: SalesTargetRecord
): Promise<AnalyticsApiResult<SalesTargetRecord>> {
  const strategicSum = safeRound(
    record.brandTargets
      .filter((b) => b.isStrategic)
      .reduce((s, b) => s + Math.max(0, safeNumber(b.targetWan)), 0),
    1
  );
  const normalized: SalesTargetRecord = {
    ...record,
    owner: record.owner.trim(),
    dept: record.dept.trim() || '销售一部（政企与制造）',
    productTargetWan: Math.max(0, safeNumber(record.productTargetWan)),
    renewTargetWan: Math.max(0, safeNumber(record.renewTargetWan)),
    strategicTargetWan: strategicSum,
    brandTargets: record.brandTargets.map((b) => ({
      ...b,
      targetWan: Math.max(0, safeNumber(b.targetWan)),
    })),
  };

  if (API_MODE !== 'remote') {
    return { data: normalized, source: 'mock' };
  }
  try {
    const res = await request<SalesTargetRecord>(ANALYTICS_KPI_ENDPOINTS.targets.salesUpsert, {
      method: 'PUT',
      body: JSON.stringify(normalized),
    });
    return { data: res.data || normalized, source: 'remote' };
  } catch (err) {
    return { data: normalized, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface ListKaClientTargetsParams {
  tier?: string;
  onlyIron?: boolean;
  keyword?: string;
}

export interface KaClientTargetsContext {
  customers: CustomerRecord[];
  projects: ProjectRecord[];
  salesContracts: HubRow[];
  deliveries: HubRow[];
  contractModuleEnabled?: boolean;
}

export interface KaClientTargetRow {
  customer: CustomerRecord;
  annualTargetWan: number;
  quarterTargetWan: number;
  signedWan: number;
  gapWan: number;
  mustWinWan: number;
  pipelineWan: number;
  mustWinCoverage: number | null;
  isCoverageAlert: boolean;
  achievePct: number;
  isLagging: boolean;
  ironProjectCount: number;
  activeDeliveryCount: number;
}

export interface KaClientTargetsSummary {
  totalTargetWan: number;
  totalQuarterTargetWan: number;
  totalSignedWan: number;
  totalGapWan: number;
  totalMustWinWan: number;
  totalPipelineWan: number;
  mustWinCoverage: number | null;
  isCoverageAlert: boolean;
  achievePct: number;
  ironCount: number;
  lagCount: number;
  alertCount: number;
}

export interface KaClientTargetsData {
  rows: KaClientTargetRow[];
  summary: KaClientTargetsSummary;
}

export function computeKaClientTargets(
  params: ListKaClientTargetsParams,
  ctx: KaClientTargetsContext
): KaClientTargetsData {
  const tierFilter = params.tier || '全部';
  const onlyIron = Boolean(params.onlyIron);
  const kw = (params.keyword || '').trim().toLowerCase();
  const useContracts = ctx.contractModuleEnabled !== false;

  const filtered = ctx.customers.filter((c) => {
    if (tierFilter !== '全部' && c.tier !== tierFilter) return false;
    if (onlyIron && !c.isIronTriangle) return false;
    if (
      kw &&
      !c.name.toLowerCase().includes(kw) &&
      !c.salesOwner.toLowerCase().includes(kw) &&
      !c.industry1.toLowerCase().includes(kw)
    ) {
      return false;
    }
    return true;
  });

  const rows: KaClientTargetRow[] = filtered.map((c) => {
    const annualTargetWan = Math.max(0, safeNumber(c.annualTargetWan));
    const quarterTargetWan = Math.max(0, safeNumber(c.quarterTargetWan));

    const contractWan = ctx.salesContracts
      .filter((sc) => sc.customer === c.name)
      .reduce((s, sc) => s + safeNumber(sc.amount) / 10000, 0);
    const wonProjectWan = ctx.projects
      .filter((p) => p.customerName === c.name && p.projectStatus === '签约')
      .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0);
    const signedWan = safeRound(
      useContracts && contractWan > 0
        ? contractWan
        : wonProjectWan > 0
        ? wonProjectWan
        : c.revenueHistory?.y2026 ?? safeNumber(c.totalAmount) / 10000,
      1
    );

    const gapWan = safeRound(Math.max(0, annualTargetWan - signedWan), 1);
    const activeProjects = ctx.projects.filter(
      (p) => p.customerName === c.name && p.projectStatus === '跟单中'
    );
    const pipelineWan = safeRound(
      activeProjects.reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
      1
    );
    const mustWinWan = safeRound(
      activeProjects
        .filter((p) => p.winStatus === '必签')
        .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
      1
    );
    const mustWinCoverage = gapWan > 0 ? safeDivide(mustWinWan, gapWan, 0, 2) : null;
    const isCoverageAlert = gapWan > 0 && (mustWinCoverage ?? 0) < COVERAGE_ALERT_THRESHOLD;
    const achievePct = safePercent(signedWan, annualTargetWan, 1);
    const isLagging = annualTargetWan > 0 && achievePct < 60;
    const ironProjectCount = activeProjects.filter((p) => p.operationMode === 'ironTriangle').length;
    const activeDeliveryCount = ctx.deliveries.filter(
      (d) => d.customer === c.name && d.status !== '完成'
    ).length;

    return {
      customer: c,
      annualTargetWan,
      quarterTargetWan,
      signedWan,
      gapWan,
      mustWinWan,
      pipelineWan,
      mustWinCoverage,
      isCoverageAlert,
      achievePct,
      isLagging,
      ironProjectCount,
      activeDeliveryCount,
    };
  });

  const totalTargetWan = safeRound(rows.reduce((s, r) => s + r.annualTargetWan, 0), 1);
  const totalQuarterTargetWan = safeRound(rows.reduce((s, r) => s + r.quarterTargetWan, 0), 1);
  const totalSignedWan = safeRound(rows.reduce((s, r) => s + r.signedWan, 0), 1);
  const totalGapWan = safeRound(Math.max(0, totalTargetWan - totalSignedWan), 1);
  const totalMustWinWan = safeRound(rows.reduce((s, r) => s + r.mustWinWan, 0), 1);
  const totalPipelineWan = safeRound(rows.reduce((s, r) => s + r.pipelineWan, 0), 1);
  const mustWinCoverage = totalGapWan > 0 ? safeDivide(totalMustWinWan, totalGapWan, 0, 2) : null;
  const isCoverageAlert = totalGapWan > 0 && (mustWinCoverage ?? 0) < COVERAGE_ALERT_THRESHOLD;

  return {
    rows,
    summary: {
      totalTargetWan,
      totalQuarterTargetWan,
      totalSignedWan,
      totalGapWan,
      totalMustWinWan,
      totalPipelineWan,
      mustWinCoverage,
      isCoverageAlert,
      achievePct: safePercent(totalSignedWan, totalTargetWan, 1),
      ironCount: rows.filter((r) => r.customer.isIronTriangle).length,
      lagCount: rows.filter((r) => r.isLagging).length,
      alertCount: rows.filter((r) => r.isCoverageAlert).length,
    },
  };
}

/**
 * 查询 KA 客户年度/季度产出目标与覆盖倍数沙盘
 * GET /api/v1/targets/ka-clients
 */
export async function listKaClientTargets(
  params: ListKaClientTargetsParams,
  ctx: KaClientTargetsContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<KaClientTargetsData>> {
  const local = computeKaClientTargets(params, ctx);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({
      tier: params.tier,
      onlyIron: params.onlyIron ? true : undefined,
      keyword: params.keyword?.trim(),
    });
    const res = await request<KaClientTargetsData>(
      `${ANALYTICS_KPI_ENDPOINTS.targets.kaClients}${qs}`,
      { method: 'GET', signal }
    );
    return { data: pickSafePayload(res.data, local), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface UpsertKaClientTargetPayload {
  customerId: string;
  annualTargetWan: number;
  quarterTargetWan: number;
}

/**
 * 更新 KA 客户年度与季度产出目标
 * PUT /api/v1/targets/ka-clients/:id
 */
export async function upsertKaClientTarget(
  payload: UpsertKaClientTargetPayload
): Promise<AnalyticsApiResult<UpsertKaClientTargetPayload>> {
  const normalized: UpsertKaClientTargetPayload = {
    customerId: payload.customerId,
    annualTargetWan: Math.max(0, safeRound(safeNumber(payload.annualTargetWan), 1)),
    quarterTargetWan: Math.max(0, safeRound(safeNumber(payload.quarterTargetWan), 1)),
  };

  if (API_MODE !== 'remote') {
    return { data: normalized, source: 'mock' };
  }
  try {
    const res = await request<UpsertKaClientTargetPayload>(
      ANALYTICS_KPI_ENDPOINTS.targets.kaClientUpsert(normalized.customerId),
      {
        method: 'PUT',
        body: JSON.stringify(normalized),
      }
    );
    return { data: res.data || normalized, source: 'remote' };
  } catch (err) {
    return { data: normalized, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 读取 Q1~Q4 季度权重比例配置
 * GET /api/v1/targets/quarter-ratios
 */
export async function getQuarterRatios(
  fallback: QuarterRatioConfig = { q1: 15, q2: 15, q3: 30, q4: 40 },
  signal?: AbortSignal
): Promise<AnalyticsApiResult<QuarterRatioConfig>> {
  if (API_MODE !== 'remote') {
    return { data: fallback, source: 'mock' };
  }
  try {
    const res = await request<QuarterRatioConfig>(ANALYTICS_KPI_ENDPOINTS.targets.quarterRatios, {
      method: 'GET',
      signal,
    });
    return { data: res.data || fallback, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallback, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 保存 Q1~Q4 季度权重比例（强校验严格等于 100%）
 * PUT /api/v1/targets/quarter-ratios
 */
export async function saveQuarterRatios(
  ratios: QuarterRatioConfig
): Promise<AnalyticsApiResult<QuarterRatioConfig>> {
  const check = validateQuarterRatios(ratios);
  if (!check.ok) {
    throw new Error(check.message || '季度权重合计必须等于 100%');
  }
  const normalized: QuarterRatioConfig = {
    q1: safeRound(ratios.q1, 2),
    q2: safeRound(ratios.q2, 2),
    q3: safeRound(ratios.q3, 2),
    q4: safeRound(ratios.q4, 2),
  };

  if (API_MODE !== 'remote') {
    return { data: normalized, source: 'mock' };
  }
  try {
    const res = await request<QuarterRatioConfig>(ANALYTICS_KPI_ENDPOINTS.targets.quarterRatios, {
      method: 'PUT',
      body: JSON.stringify(normalized),
    });
    return { data: res.data || normalized, source: 'remote' };
  } catch (err) {
    return { data: normalized, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/* ============================================================================
 * 二、经营分析 BI、实时进度与指挥大屏 API（/api/v1/analytics/*）
 * ========================================================================== */

export type AnalyticsMatrixBrandKey = 'huawei' | 'sangfor' | 'ipg' | 'wenting';

export interface AnalyticsPivotCell {
  t: number;
  a: number;
}

export interface AnalyticsPivotNode {
  id: string;
  name: string;
  level: 'dept' | 'team' | 'rep';
  roleHint?: string;
  huawei: AnalyticsPivotCell;
  sangfor: AnalyticsPivotCell;
  ipg: AnalyticsPivotCell;
  wenting: AnalyticsPivotCell;
  children?: AnalyticsPivotNode[];
}

export interface AnalyticsBrandSummary {
  key: AnalyticsMatrixBrandKey;
  label: string;
  target: number;
  actual: number;
  opp: number;
  achievePct: number;
  clientCount: number;
  newAchievePct: number;
  renewAchievePct: number;
}

export interface BusinessAnalyticsMatrixParams {
  mode: 'salesTarget' | 'originalTarget' | 'strategicTarget' | 'customerOp' | 'productOp';
  year: '2026' | '2025';
  quarter: 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
  contractType: '全部' | '新购' | '续费';
  brandFilter: string;
}

export interface BusinessAnalyticsMatrixContext {
  salesTargets: SalesTargetRecord[];
  salesContracts: HubRow[];
  projects: ProjectRecord[];
  customers: CustomerRecord[];
  quarterRatios: QuarterRatioConfig;
}

export interface BusinessAnalyticsMatrixData {
  nodes: AnalyticsPivotNode[];
  brands: AnalyticsBrandSummary[];
  visibleBrands: AnalyticsBrandSummary[];
  companyTotal: {
    target: number;
    actual: number;
    gap: number;
    achievePct: number;
  };
  multiplier: number;
}

const BRAND_LABELS: readonly { key: AnalyticsMatrixBrandKey; label: string }[] = [
  { key: 'huawei', label: '华为' },
  { key: 'sangfor', label: '深信服' },
  { key: 'ipg', label: 'IPG' },
  { key: 'wenting', label: '文亭' },
] as const;

export function normalizeMatrixBrandKey(brand?: string): AnalyticsMatrixBrandKey {
  const s = (brand || '').toLowerCase();
  if (s.includes('华为') || s.includes('huawei')) return 'huawei';
  if (s.includes('深信服') || s.includes('sangfor')) return 'sangfor';
  if (s.includes('ipg') || s.includes('ip-guard')) return 'ipg';
  return 'wenting';
}

export function computeBusinessAnalyticsMatrix(
  params: BusinessAnalyticsMatrixParams,
  ctx: BusinessAnalyticsMatrixContext
): BusinessAnalyticsMatrixData {
  const yearFactor = params.year === '2026' ? 1 : 0.84;
  const typeFactor = params.contractType === '全部' ? 1 : params.contractType === '新购' ? 0.74 : 0.26;
  const qFactor =
    params.quarter === 'ALL'
      ? 1
      : safeNumber(
          ctx.quarterRatios[params.quarter.toLowerCase() as keyof QuarterRatioConfig],
          25
        ) / 100;
  const multiplier = qFactor * yearFactor * typeFactor;
  const modeScale = params.mode === 'originalTarget' ? 0.92 : params.mode === 'strategicTarget' ? 0.78 : 1;

  const emptyCells = (): Record<AnalyticsMatrixBrandKey, AnalyticsPivotCell> => ({
    huawei: { t: 0, a: 0 },
    sangfor: { t: 0, a: 0 },
    ipg: { t: 0, a: 0 },
    wenting: { t: 0, a: 0 },
  });

  const addCells = (
    dst: Record<AnalyticsMatrixBrandKey, AnalyticsPivotCell>,
    src: Record<AnalyticsMatrixBrandKey, AnalyticsPivotCell>
  ) => {
    BRAND_LABELS.forEach(({ key }) => {
      dst[key].t += src[key].t;
      dst[key].a += src[key].a;
    });
  };

  const deptMap = new Map<string, Map<string, AnalyticsPivotNode[]>>();

  ctx.salesTargets.forEach((st) => {
    const cells = emptyCells();
    st.brandTargets.forEach((bt) => {
      if (params.mode === 'strategicTarget' && !bt.isStrategic) return;
      const bk = normalizeMatrixBrandKey(bt.brand);
      cells[bk].t += Math.round(safeNumber(bt.targetWan) * multiplier * modeScale);
    });

    ctx.salesContracts
      .filter((sc) => sc.owner === st.owner)
      .forEach((sc) => {
        const bk = normalizeMatrixBrandKey(sc.brand);
        cells[bk].a += Math.round((safeNumber(sc.amount) / 10000) * multiplier);
      });

    if (cells.huawei.a + cells.sangfor.a + cells.ipg.a + cells.wenting.a === 0) {
      ctx.projects
        .filter((p) => p.salesOwner === st.owner && p.projectStatus === '签约')
        .forEach((p) => {
          const bk = normalizeMatrixBrandKey(p.brand);
          cells[bk].a += Math.round((safeNumber(p.expectedAmount) / 10000) * multiplier);
        });
    }

    const repNode: AnalyticsPivotNode = {
      id: `rep-${st.id}`,
      name: st.owner,
      level: 'rep',
      roleHint: `主管 ${st.leader}`,
      ...cells,
    };
    const teamName = `${st.leader}小组`;
    if (!deptMap.has(st.dept)) deptMap.set(st.dept, new Map());
    const tMap = deptMap.get(st.dept)!;
    const arr = tMap.get(teamName) || [];
    arr.push(repNode);
    tMap.set(teamName, arr);
  });

  const nodes: AnalyticsPivotNode[] = [];
  let dIdx = 1;
  deptMap.forEach((tMap, deptName) => {
    const deptCells = emptyCells();
    const teamNodes: AnalyticsPivotNode[] = [];
    let tIdx = 1;
    tMap.forEach((reps, teamName) => {
      const teamCells = emptyCells();
      reps.forEach((r) => addCells(teamCells, r));
      addCells(deptCells, teamCells);
      teamNodes.push({
        id: `team-${dIdx}-${tIdx}`,
        name: teamName,
        level: 'team',
        ...teamCells,
        children: reps,
      });
      tIdx += 1;
    });
    nodes.push({
      id: `dept-${dIdx}`,
      name: deptName,
      level: 'dept',
      ...deptCells,
      children: teamNodes,
    });
    dIdx += 1;
  });

  const brands: AnalyticsBrandSummary[] = BRAND_LABELS.map(({ key, label }) => {
    const target = nodes.reduce((s, n) => s + n[key].t, 0);
    const actual = nodes.reduce((s, n) => s + n[key].a, 0);
    const opp = Math.round(
      ctx.projects
        .filter((p) => p.projectStatus === '跟单中' && normalizeMatrixBrandKey(p.brand) === key)
        .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0) * qFactor
    );
    const clientSet = new Set<string>();
    ctx.salesContracts
      .filter((sc) => normalizeMatrixBrandKey(sc.brand) === key)
      .forEach((sc) => clientSet.add(sc.customer));
    ctx.projects
      .filter((p) => normalizeMatrixBrandKey(p.brand) === key)
      .forEach((p) => clientSet.add(p.customerName));
    const achievePct = safePercent(actual, target, 1);
    return {
      key,
      label,
      target,
      actual,
      opp,
      achievePct,
      clientCount: clientSet.size,
      newAchievePct: safeRound(achievePct * 1.03, 1),
      renewAchievePct: safeRound(achievePct * 0.94, 1),
    };
  });

  const visibleBrands =
    params.brandFilter === '全部品牌'
      ? brands
      : brands.filter((b) => b.label === params.brandFilter);

  const totalTarget = visibleBrands.reduce((s, b) => s + b.target, 0);
  const totalActual = visibleBrands.reduce((s, b) => s + b.actual, 0);

  return {
    nodes,
    brands,
    visibleBrands,
    companyTotal: {
      target: totalTarget,
      actual: totalActual,
      gap: totalActual - totalTarget,
      achievePct: safePercent(totalActual, totalTarget, 1),
    },
    multiplier,
  };
}

/**
 * 查询三级折叠经营分析矩阵（部门 → 小组 → 个人 × 原厂品牌）
 * GET /api/v1/analytics/business-matrix
 */
export async function getBusinessAnalyticsMatrix(
  params: BusinessAnalyticsMatrixParams,
  ctx: BusinessAnalyticsMatrixContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<BusinessAnalyticsMatrixData>> {
  const local = computeBusinessAnalyticsMatrix(params, ctx);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({
      mode: params.mode,
      year: params.year,
      quarter: params.quarter,
      contractType: params.contractType,
      brand: params.brandFilter,
    });
    const res = await request<BusinessAnalyticsMatrixData>(
      `${ANALYTICS_KPI_ENDPOINTS.analytics.businessMatrix}${qs}`,
      { method: 'GET', signal }
    );
    return { data: pickSafePayload(res.data, local), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface RealtimeProgressRow {
  id: string;
  sourceType: 'project' | 'delivery' | 'contract' | 'channel';
  sourceId: string;
  code: string;
  title: string;
  category: '销售商机' | '项目交付' | '合同回款' | '渠道合作';
  department: string;
  owner: string;
  stage: string;
  progress: number;
  amount: number;
  health: '正常推进' | '临期关注' | '风险预警' | '已完成';
  dueDate: string;
  updatedAt: string;
  milestoneNote: string;
}

export interface RealtimeProgressDeptStat {
  department: string;
  avgProgress: number;
  count: number;
}

export interface RealtimeProgressData {
  rows: RealtimeProgressRow[];
  stats: {
    avgProgress: number;
    doneCount: number;
    warnCount: number;
    riskCount: number;
    normalCount: number;
  };
  deptStats: RealtimeProgressDeptStat[];
  syncedAt: string;
}

export interface RealtimeProgressParams {
  category?: '全部' | RealtimeProgressRow['category'];
  health?: '全部' | RealtimeProgressRow['health'];
  department?: string;
  keyword?: string;
}

export interface RealtimeProgressContext {
  projects: ProjectRecord[];
  deliveries: HubRow[];
  salesContracts: HubRow[];
  channels: ChannelPartnerRecord[];
  syncedAt?: string;
  isFeatureEnabled?: (key: FeatureKey) => boolean;
}

export function computeRealtimeProgress(ctx: RealtimeProgressContext): RealtimeProgressData {
  const syncedAt = ctx.syncedAt || getNowDateTimeStr();
  const timePart = syncedAt.slice(11) || syncedAt;
  const todayMs = new Date(getTodayStr()).getTime();
  const check = ctx.isFeatureEnabled;

  const projectRows: RealtimeProgressRow[] = ctx.projects.slice(0, 12).map((p, idx) => {
    const stageMap: Record<string, number> = {
      需求挖掘: 20,
      方案评估: 30,
      项目立项: 50,
      采购准备: 60,
      采购执行: 70,
      项目中标: 90,
      合同签约: 100,
      '丢单/取消': 0,
    };
    const pct = stageMap[p.stage] ?? 50;
    const health: RealtimeProgressRow['health'] =
      pct >= 100
        ? '已完成'
        : p.riskType !== '无风险' || safeNumber(p.stagnantDays) > 15
        ? '风险预警'
        : safeNumber(p.stagnantDays) > 7
        ? '临期关注'
        : '正常推进';
    return {
      id: `rp-prj-${p.id}`,
      sourceType: 'project',
      sourceId: p.id,
      code: p.code,
      title: p.name,
      category: '销售商机',
      department: idx % 2 === 0 ? '大客户销售部' : '销售一部',
      owner: p.salesOwner,
      stage: p.stage,
      progress: pct,
      amount: safeNumber(p.expectedAmount),
      health,
      dueDate: p.expectedSignDate,
      updatedAt: timePart,
      milestoneNote: p.strategyPlan || '按七步法推进方案评审与报价确认。',
    };
  });

  const deliveryEnabled = !check || check('consign.pmpDelivery');
  const deliveryRows: RealtimeProgressRow[] = deliveryEnabled
    ? ctx.deliveries.map((d) => {
        const pct = Math.max(0, Math.min(100, safeNumber(d.progress)));
        const done = d.status === '完成' || pct >= 100;
        const checked = (d.deliveryChecks || []).filter(Boolean).length;
        const dueDiff = Math.round((new Date(d.date).getTime() - todayMs) / (1000 * 60 * 60 * 24));
        const health: RealtimeProgressRow['health'] = done
          ? '已完成'
          : Number.isFinite(dueDiff) && dueDiff < 0
          ? '风险预警'
          : (Number.isFinite(dueDiff) && dueDiff <= 7) || checked < 3
          ? '临期关注'
          : '正常推进';
        return {
          id: `rp-del-${d.id}`,
          sourceType: 'delivery',
          sourceId: d.id,
          code: d.code,
          title: d.title,
          category: '项目交付',
          department: '交付实施部',
          owner: d.owner,
          stage: `${d.status} · 验收件 ${checked}/4`,
          progress: done ? 100 : pct,
          amount: safeNumber(d.amount),
          health,
          dueDate: d.date,
          updatedAt: timePart,
          milestoneNote: d.extra || '按交付验收清单推进现场实施与终验签收。',
        };
      })
    : [];

  const contractEnabled = !check || check('commerce.salesContract');
  const contractRows: RealtimeProgressRow[] = contractEnabled
    ? ctx.salesContracts.map((sc) => {
        const total = Math.max(0, safeNumber(sc.amount));
        const received =
          sc.receivedAmount !== undefined
            ? Math.max(0, safeNumber(sc.receivedAmount))
            : Math.round((total * safeNumber(sc.progress)) / 100);
        const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : safeNumber(sc.progress);
        const done = sc.status === '已完成' || pct >= 100;
        const dueDiff = Math.round((new Date(sc.date).getTime() - todayMs) / (1000 * 60 * 60 * 24));
        const health: RealtimeProgressRow['health'] = done
          ? '已完成'
          : (Number.isFinite(dueDiff) && dueDiff < 0) || sc.extra?.includes('逾期')
          ? '风险预警'
          : (Number.isFinite(dueDiff) && dueDiff <= 7) || sc.subGroup?.includes('预警')
          ? '临期关注'
          : '正常推进';
        return {
          id: `rp-con-${sc.id}`,
          sourceType: 'contract',
          sourceId: sc.id,
          code: sc.code,
          title: `${sc.title}（回款）`,
          category: '合同回款',
          department: '商务与财务中心',
          owner: sc.owner,
          stage: done ? '全额核销' : `已收 ¥${(received / 10000).toFixed(1)}万`,
          progress: pct,
          amount: total,
          health,
          dueDate: sc.date,
          updatedAt: timePart,
          milestoneNote:
            sc.extra ||
            `合同总额 ¥${total.toLocaleString('zh-CN')}，尚待核销 ¥${Math.max(0, total - received).toLocaleString('zh-CN')}。`,
        };
      })
    : [];

  const channelEnabled = !check || check('basics.channel');
  const channelRows: RealtimeProgressRow[] = channelEnabled
    ? ctx.channels.slice(0, 6).map((ch) => {
        const pct = Math.min(100, Math.round(safePercent(ch.actualAmount, ch.annualTarget, 1)));
        return {
          id: `rp-ch-${ch.id}`,
          sourceType: 'channel',
          sourceId: ch.id,
          code: ch.code,
          title: `${ch.name} 年度签约进度`,
          category: '渠道合作',
          department: ch.region,
          owner: ch.owner,
          stage: `${ch.tier} · ${ch.status}`,
          progress: pct,
          amount: safeNumber(ch.actualAmount) * 10000,
          health: pct >= 100 ? '已完成' : safeNumber(ch.overdueFollowDays) > 14 ? '风险预警' : '正常推进',
          dueDate: '2026-12-31',
          updatedAt: timePart,
          milestoneNote: `覆盖 ${ch.activeCustomers} 家终端客户，返点档位 ${ch.rebateRate}。`,
        };
      })
    : [];

  const rows = [...projectRows, ...deliveryRows, ...contractRows, ...channelRows];
  const avgProgress = rows.length
    ? Math.round(rows.reduce((s, r) => s + r.progress, 0) / rows.length)
    : 0;

  const deptBuckets = new Map<string, number[]>();
  rows.forEach((r) => {
    const arr = deptBuckets.get(r.department) || [];
    arr.push(r.progress);
    deptBuckets.set(r.department, arr);
  });

  const deptStats: RealtimeProgressDeptStat[] = Array.from(deptBuckets.entries()).map(
    ([department, list]) => ({
      department,
      count: list.length,
      avgProgress: list.length ? Math.round(list.reduce((s, v) => s + v, 0) / list.length) : 0,
    })
  );

  return {
    rows,
    stats: {
      avgProgress,
      doneCount: rows.filter((r) => r.health === '已完成').length,
      warnCount: rows.filter((r) => r.health === '临期关注').length,
      riskCount: rows.filter((r) => r.health === '风险预警').length,
      normalCount: rows.filter((r) => r.health === '正常推进').length,
    },
    deptStats,
    syncedAt,
  };
}

/**
 * 获取实时经营进度快照
 * GET /api/v1/analytics/realtime-progress
 */
export async function getRealtimeProgress(
  params: RealtimeProgressParams,
  ctx: RealtimeProgressContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<RealtimeProgressData>> {
  const local = computeRealtimeProgress(ctx);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({
      category: params.category,
      health: params.health,
      department: params.department,
      keyword: params.keyword?.trim(),
    });
    const res = await request<RealtimeProgressData>(
      `${ANALYTICS_KPI_ENDPOINTS.analytics.realtimeProgress}${qs}`,
      { method: 'GET', signal }
    );
    return { data: pickSafePayload(res.data, local), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface CommandScreenRiskItem {
  id: string;
  name: string;
  status: string;
  tone: 'rose' | 'amber' | 'sky' | 'emerald';
}

export interface CommandScreenSnapshot {
  activeRegion: string;
  isEmptyData: boolean;
  channelEnabled: boolean;
  contractEnabled: boolean;
  deliveryEnabled: boolean;
  grandTotalWan: number;
  directTotalWan: number;
  channelTotalWan: number;
  targetTotalWan: number;
  achieveRate: number;
  directRatio: number;
  channelRatio: number;
  collectRate: number;
  uncollectedWan: number;
  activeChannelCount: number;
  projectCount: number;
  todoCount: number;
  monthlySigned: number[];
  monthlyCollected: number[];
  quarterDirect: number[];
  quarterChannel: number[];
  regionRanking: { region: string; amountWan: number }[];
  visibleEvents: LiveActivityEvent[];
  riskAlerts: CommandScreenRiskItem[];
  syncedAt: string;
}

export interface CommandScreenContext {
  activeRegion: string;
  pulseDelta?: number;
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  salesContracts: HubRow[];
  projectDeliveries: HubRow[];
  salesTargets?: SalesTargetRecord[];
  liveEvents: LiveActivityEvent[];
  todoCount: number;
  isFeatureEnabled?: (key: FeatureKey) => boolean;
}

const REGION_WEIGHTS: Record<string, { baseDirect: number; target: number; scale: number }> = {
  全部大区: { baseDirect: 6322, target: 11800, scale: 1 },
  华南大区: { baseDirect: 2514, target: 5200, scale: 0.44 },
  华东大区: { baseDirect: 1980, target: 3500, scale: 0.29 },
  华北大区: { baseDirect: 1190, target: 2000, scale: 0.17 },
  西南大区: { baseDirect: 638, target: 1100, scale: 0.1 },
};

export function computeCommandScreenSnapshot(ctx: CommandScreenContext): CommandScreenSnapshot {
  const activeRegion = REGION_WEIGHTS[ctx.activeRegion] ? ctx.activeRegion : '全部大区';
  const regionConf = REGION_WEIGHTS[activeRegion];
  const pulse = Math.max(0, safeNumber(ctx.pulseDelta));
  const check = ctx.isFeatureEnabled;

  const channelEnabled = !check || check('basics.channel');
  const contractEnabled = !check || check('commerce.salesContract');
  const deliveryEnabled = !check || check('consign.pmpDelivery');

  const scopedChannels = channelEnabled
    ? activeRegion === '全部大区'
      ? ctx.channels
      : ctx.channels.filter((c) => c.region === activeRegion)
    : [];

  const signedContracts = contractEnabled ? ctx.salesContracts : [];
  const wonProjects = ctx.projects.filter((p) => p.projectStatus === '签约');

  const hasAnyRealData =
    ctx.projects.length > 0 ||
    signedContracts.length > 0 ||
    scopedChannels.length > 0 ||
    (ctx.salesTargets?.length || 0) > 0;

  if (!hasAnyRealData) {
    return {
      activeRegion,
      isEmptyData: true,
      channelEnabled,
      contractEnabled,
      deliveryEnabled,
      grandTotalWan: 0,
      directTotalWan: 0,
      channelTotalWan: 0,
      targetTotalWan: 0,
      achieveRate: 0,
      directRatio: 0,
      channelRatio: 0,
      collectRate: 0,
      uncollectedWan: 0,
      activeChannelCount: 0,
      projectCount: 0,
      todoCount: Math.max(0, safeNumber(ctx.todoCount)),
      monthlySigned: new Array(12).fill(0),
      monthlyCollected: new Array(12).fill(0),
      quarterDirect: [0, 0, 0, 0],
      quarterChannel: [0, 0, 0, 0],
      regionRanking: ['西南大区', '华北大区', '华东大区', '华南大区'].map((region) => ({
        region,
        amountWan: 0,
      })),
      visibleEvents: [],
      riskAlerts: [],
      syncedAt: getNowDateTimeStr(),
    };
  }

  const contractSignedWan =
    signedContracts.reduce((s, c) => s + Math.max(0, safeNumber(c.amount)), 0) / 10000;
  const contractReceivedWan =
    signedContracts.reduce((s, c) => {
      const amt = Math.max(0, safeNumber(c.amount));
      const rec =
        c.receivedAmount !== undefined
          ? Math.max(0, safeNumber(c.receivedAmount))
          : Math.round((amt * Math.max(0, safeNumber(c.progress))) / 100);
      return s + rec;
    }, 0) / 10000;
  const uncollectedWan = safeRound(Math.max(0, contractSignedWan - contractReceivedWan), 1);

  const wonProjectWan =
    wonProjects.reduce((s, p) => s + Math.max(0, safeNumber(p.expectedAmount)), 0) / 10000;

  const liveDirectSourceWan = contractEnabled ? contractSignedWan : wonProjectWan;
  const channelTotalWan = safeRound(
    scopedChannels.reduce((s, c) => s + Math.max(0, safeNumber(c.actualAmount)), 0),
    0
  );

  // 低配版（关闭渠道或合同时）按实际开启的模块动态计算目标与直签基数，绝不虚构关闭模块的业绩
  const directBase = contractEnabled
    ? regionConf.baseDirect
    : Math.round(regionConf.baseDirect * 0.45);
  const directTotalWan = Math.round(directBase + liveDirectSourceWan * regionConf.scale);
  const grandTotalWan = Math.max(0, directTotalWan + channelTotalWan);

  const dynamicTargetSum = (ctx.salesTargets || []).reduce(
    (s, t) => s + Math.max(0, safeNumber(t.productTargetWan) + safeNumber(t.renewTargetWan)),
    0
  );
  const targetTotalWan = Math.max(
    0,
    Math.round(
      channelEnabled && contractEnabled
        ? regionConf.target
        : (dynamicTargetSum > 0 ? dynamicTargetSum : regionConf.target * 0.55) * regionConf.scale
    )
  );

  const achieveRate = safePercent(grandTotalWan, targetTotalWan, 1);
  const directRatio = grandTotalWan > 0 ? Math.round((directTotalWan / grandTotalWan) * 100) : 0;
  const channelRatio = grandTotalWan > 0 ? Math.max(0, 100 - directRatio) : 0;

  const collectRate = contractEnabled
    ? safePercent(
        directBase * 0.905 + contractReceivedWan * regionConf.scale,
        directBase + contractSignedWan * regionConf.scale,
        1
      )
    : 0;

  const s = regionConf.scale * (contractEnabled ? 1 : 0.48);
  const monthlySigned = [620, 740, 910, 980, 1120, 1290, 1080, 1160, 1340, 1280, 1390, 1520 + pulse * 2].map(
    (v) => Math.max(0, Math.round(v * s))
  );
  const monthlyCollected = contractEnabled
    ? [510, 620, 780, 840, 930, 1090, 960, 1020, 1180, 1140, 1240, 1365 + pulse].map((v) =>
        Math.max(0, Math.round(v * s))
      )
    : new Array(12).fill(0);

  const quarterDirect = [1220, 1580, 1940, 2188].map((v) => Math.max(0, Math.round(v * s)));
  const quarterChannel = channelEnabled
    ? [980, 1410, 1790, 2067].map((v) => Math.max(0, Math.round(v * regionConf.scale)))
    : [0, 0, 0, 0];

  const regionRanking = [
    { region: '西南大区', amountWan: Math.round(1420 * (channelEnabled ? 1 : 0.56)) },
    { region: '华北大区', amountWan: Math.round(2380 * (channelEnabled ? 1 : 0.56)) },
    { region: '华东大区', amountWan: Math.round(3890 * (channelEnabled ? 1 : 0.56)) },
    { region: '华南大区', amountWan: Math.round(5485 * (channelEnabled ? 1 : 0.56)) },
  ];

  const riskAlerts: CommandScreenRiskItem[] = [];
  if (contractEnabled) {
    signedContracts.forEach((sc) => {
      const amt = Math.max(0, safeNumber(sc.amount));
      const rec =
        sc.receivedAmount !== undefined
          ? Math.max(0, safeNumber(sc.receivedAmount))
          : Math.round((amt * safeNumber(sc.progress)) / 100);
      const rem = Math.max(0, amt - rec);
      if (rem > 0 && (sc.extra?.includes('逾期') || sc.subGroup?.includes('预警'))) {
        riskAlerts.push({
          id: `risk-sc-${sc.id}`,
          name: `${sc.customer.slice(0, 7)}待收尾款`,
          status: `待收 ¥${(rem / 10000).toFixed(1)}万`,
          tone: 'rose',
        });
      }
    });
  }
  if (channelEnabled) {
    ctx.channels
      .filter((c) => safeNumber(c.overdueFollowDays) > 14)
      .forEach((c) => {
        riskAlerts.push({
          id: `risk-ch-${c.id}`,
          name: `${c.name.slice(0, 8)}渠道回访`,
          status: `超 ${c.overdueFollowDays} 天未访`,
          tone: 'amber',
        });
      });
  }
  if (deliveryEnabled) {
    ctx.projectDeliveries
      .filter((d) => d.status !== '完成' && d.deliveryChecks && !d.deliveryChecks.every(Boolean))
      .forEach((d) => {
        const doneDocs = (d.deliveryChecks || []).filter(Boolean).length;
        riskAlerts.push({
          id: `risk-del-${d.id}`,
          name: d.title.slice(0, 10),
          status: `验收件 ${doneDocs}/4`,
          tone: 'sky',
        });
      });
  }

  const visibleEvents =
    activeRegion === '全部大区'
      ? ctx.liveEvents
      : ctx.liveEvents.filter((e) => e.region === activeRegion);

  return {
    activeRegion,
    isEmptyData: false,
    channelEnabled,
    contractEnabled,
    deliveryEnabled,
    grandTotalWan,
    directTotalWan,
    channelTotalWan,
    targetTotalWan,
    achieveRate,
    directRatio,
    channelRatio,
    collectRate,
    uncollectedWan,
    activeChannelCount: scopedChannels.length,
    projectCount: ctx.projects.length,
    todoCount: Math.max(0, safeNumber(ctx.todoCount)),
    monthlySigned,
    monthlyCollected,
    quarterDirect,
    quarterChannel,
    regionRanking,
    visibleEvents,
    riskAlerts: riskAlerts.slice(0, 4),
    syncedAt: getNowDateTimeStr(),
  };
}

/**
 * 获取指挥大屏实时快照（支持空数据与低配版本零除零保护）
 * GET /api/v1/analytics/command-screen
 */
export async function getCommandScreenSnapshot(
  ctx: CommandScreenContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<CommandScreenSnapshot>> {
  const local = computeCommandScreenSnapshot(ctx);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({ region: ctx.activeRegion });
    const res = await request<CommandScreenSnapshot>(
      `${ANALYTICS_KPI_ENDPOINTS.analytics.commandScreen}${qs}`,
      { method: 'GET', signal }
    );
    return { data: pickSafePayload(res.data, local), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/* ============================================================================
 * 三、KPI 指标库、模板组装器、证据链与主管校准留痕 API（/api/v1/kpi/*）
 * ========================================================================== */

export interface KpiEvidenceRecord {
  id: string;
  source: string;
  docCode: string;
  title: string;
  date: string;
  metricValue: string;
}

export interface KpiCalibrationAuditLog {
  id: string;
  evaluationId: string;
  empName: string;
  templateId: string;
  templateName: string;
  period: string;
  autoScore: number;
  calibratedScore: number;
  delta: number;
  note: string;
  calibratorName: string;
  calibratedAt: string;
}

export interface KpiEvidenceContext {
  salesContracts: HubRow[];
  priceApprovals: HubRow[];
  deliveries: HubRow[];
  serviceTickets: HubRow[];
  renewals: HubRow[];
  projects: ProjectRecord[];
  dailyReports: DailyReportRow[];
  mspTickets: MspSyncedTicket[];
  customers: CustomerRecord[];
  trainings: GenericRow[];
}

export interface KpiEvalMetricRow {
  item: KpiTemplateItem;
  def: KpiMetricDefinition;
  actual: number;
  evidences: KpiEvidenceRecord[];
  rawRate: number;
  effectiveRate: number;
  score: number;
}

export interface KpiEvaluationSnapshot {
  empName: string;
  template: KpiTemplateConfig | null;
  period: string;
  rows: KpiEvalMetricRow[];
  autoScore: number;
  avgAchieveRate: number;
  dispatchRecord: KpiDispatchRecord | null;
  calibrationLogs: KpiCalibrationAuditLog[];
}

const KPI_AUDIT_STORAGE_KEY = 'zhonganoa_kpi_calibration_audit_v1';

export function readKpiCalibrationAudits(): KpiCalibrationAuditLog[] {
  try {
    const raw = localStorage.getItem(KPI_AUDIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as KpiCalibrationAuditLog[]) : [];
  } catch {
    return [];
  }
}

function appendKpiCalibrationAudit(log: KpiCalibrationAuditLog): KpiCalibrationAuditLog[] {
  const next = [log, ...readKpiCalibrationAudits()].slice(0, 120);
  try {
    localStorage.setItem(KPI_AUDIT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 忽略受限存储异常
  }
  return next;
}

/**
 * 列出全量原子 KPI 指标库（内置 17 项 + 企业自定义项）
 * GET /api/v1/kpi/metrics
 */
export async function listKpiMetrics(
  params: { category?: KpiCategory | '全部' } = {},
  customMetrics: KpiMetricDefinition[] = [],
  signal?: AbortSignal
): Promise<AnalyticsApiResult<KpiMetricDefinition[]>> {
  const combined = [...KPI_METRIC_LIBRARY, ...customMetrics];
  const local =
    params.category && params.category !== '全部'
      ? combined.filter((m) => m.category === params.category)
      : combined;

  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({ category: params.category });
    const res = await request<KpiMetricDefinition[]>(
      `${ANALYTICS_KPI_ENDPOINTS.kpi.metrics}${qs}`,
      { method: 'GET', signal }
    );
    return { data: Array.isArray(res.data) ? res.data : local, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface CreateKpiMetricPayload {
  name: string;
  category: KpiCategory;
  unit: string;
  defaultTarget: number;
  defaultWeight?: number;
  defaultBaseline?: number;
  defaultCapped?: boolean;
  behaviorSourceLabel?: string;
  behaviorSourceTable?: string;
  desc?: string;
}

/**
 * 新建企业自定义原子 KPI 指标
 * POST /api/v1/kpi/metrics
 */
export async function createKpiMetric(
  payload: CreateKpiMetricPayload
): Promise<AnalyticsApiResult<KpiMetricDefinition>> {
  const cleanName = payload.name.trim();
  if (!cleanName) {
    throw new Error('请填写指标名称');
  }
  const target = Math.max(1, safeNumber(payload.defaultTarget, 10));
  const created: KpiMetricDefinition = {
    code: `KPI_CUSTOM_${Date.now().toString().slice(-4)}`,
    name: cleanName,
    category: payload.category,
    unit: payload.unit.trim() || '次',
    defaultWeight: Math.max(1, Math.min(100, safeNumber(payload.defaultWeight, 15))),
    defaultBaseline:
      payload.defaultBaseline !== undefined
        ? Math.max(0, safeNumber(payload.defaultBaseline))
        : Math.round(target * 0.7),
    defaultTarget: target,
    defaultCapped: payload.defaultCapped ?? true,
    behaviorSourceLabel: payload.behaviorSourceLabel?.trim() || '取自企业自定义行为规则',
    behaviorSourceTable: payload.behaviorSourceTable || 'dailyReports',
    desc: payload.desc?.trim() || '企业自定义考核原子指标',
  };

  if (API_MODE !== 'remote') {
    return { data: created, source: 'mock' };
  }
  try {
    const res = await request<KpiMetricDefinition>(ANALYTICS_KPI_ENDPOINTS.kpi.metrics, {
      method: 'POST',
      body: JSON.stringify(created),
    });
    return { data: res.data || created, source: 'remote' };
  } catch (err) {
    return { data: created, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 获取岗位 KPI 模板列表
 * GET /api/v1/kpi/templates
 */
export async function listKpiTemplates(
  fallbackTemplates: KpiTemplateConfig[] = INITIAL_KPI_TEMPLATES,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<KpiTemplateConfig[]>> {
  if (API_MODE !== 'remote') {
    return { data: fallbackTemplates, source: 'mock' };
  }
  try {
    const res = await request<KpiTemplateConfig[]>(ANALYTICS_KPI_ENDPOINTS.kpi.templates, {
      method: 'GET',
      signal,
    });
    return { data: Array.isArray(res.data) ? res.data : fallbackTemplates, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallbackTemplates, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 保存 KPI 组装模板（强校验总权重严格等于 100%）
 * PUT /api/v1/kpi/templates
 */
export async function saveKpiTemplate(
  template: KpiTemplateConfig
): Promise<AnalyticsApiResult<KpiTemplateConfig>> {
  const check = validateKpiTemplateWeights(template.items);
  if (!check.ok) {
    throw new Error(check.message || '模板权重之和必须严格等于 100%');
  }
  const normalized: KpiTemplateConfig = {
    ...template,
    name: template.name.trim() || '未命名考核模板',
    targetRole: template.targetRole.trim() || '通用岗位',
    updatedAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: normalized, source: 'mock' };
  }
  try {
    const res = await request<KpiTemplateConfig>(ANALYTICS_KPI_ENDPOINTS.kpi.templates, {
      method: 'PUT',
      body: JSON.stringify(normalized),
    });
    return { data: res.data || normalized, source: 'remote' };
  } catch (err) {
    return { data: normalized, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface DispatchKpiTemplatePayload {
  templateId: string;
  templateName: string;
  cycle: string;
  empNames: string[];
  period: string;
}

/**
 * 批量派发 KPI 考核模板至指定员工
 * POST /api/v1/kpi/templates/:id/dispatch
 */
export async function dispatchKpiTemplate(
  payload: DispatchKpiTemplatePayload
): Promise<AnalyticsApiResult<KpiDispatchRecord[]>> {
  const today = getTodayStr();
  const localRecords: KpiDispatchRecord[] = payload.empNames.map((emp, idx) => ({
    id: `kd-${Date.now()}-${idx}`,
    empName: emp,
    templateId: payload.templateId,
    templateName: payload.templateName,
    cycle: payload.cycle,
    period: payload.period,
    status: '考核中',
    autoScore: 0,
    dispatchedAt: today,
  }));

  if (API_MODE !== 'remote') {
    return { data: localRecords, source: 'mock' };
  }
  try {
    const res = await request<KpiDispatchRecord[]>(
      ANALYTICS_KPI_ENDPOINTS.kpi.templateDispatch(payload.templateId),
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return { data: Array.isArray(res.data) ? res.data : localRecords, source: 'remote' };
  } catch (err) {
    return { data: localRecords, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 纯函数：严格按被考核员工本人真实系统单据提取行为实绩与原始证据链（原始实绩不可手改）
 */
export function computeKpiEvidence(
  empName: string,
  def: KpiMetricDefinition,
  ctx: KpiEvidenceContext
): { actual: number; evidences: KpiEvidenceRecord[] } {
  const empContracts = ctx.salesContracts.filter((c) => c.owner === empName);
  const empProjects = ctx.projects.filter(
    (p) => p.salesOwner === empName || p.preSalesOwner === empName || p.afterSalesOwner === empName
  );
  const empReports = ctx.dailyReports.filter((r) => r.owner === empName);
  const empDeliveries = ctx.deliveries.filter(
    (d) => d.owner === empName || d.pmpTechOwner === empName
  );
  const empTickets = ctx.serviceTickets.filter((t) => t.owner === empName);
  const empMsp = ctx.mspTickets.filter((t) => t.engineer === empName);
  const empCustomers = ctx.customers.filter(
    (c) =>
      c.salesOwner === empName ||
      c.preSalesOwner === empName ||
      c.operationOwner === empName ||
      c.afterSalesOwner === empName
  );
  const empRenewals = ctx.renewals.filter((r) => r.owner === empName);

  switch (def.code) {
    case 'KPI_SALES_SIGN': {
      const totalWan = safeRound(
        empContracts.reduce((s, c) => s + safeNumber(c.amount) / 10000, 0),
        1
      );
      return {
        actual: totalWan,
        evidences: empContracts.map((c) => ({
          id: c.id,
          source: '销售合同',
          docCode: c.code,
          title: c.title,
          date: c.date,
          metricValue: `¥${(safeNumber(c.amount) / 10000).toFixed(1)}万`,
        })),
      };
    }
    case 'KPI_STRATEGIC_SIGN': {
      const list = empContracts.filter((c) =>
        ['华为', '深信服', 'IP-guard', 'IPG'].includes(c.brand || '')
      );
      const totalWan = safeRound(
        list.reduce((s, c) => s + safeNumber(c.amount) / 10000, 0),
        1
      );
      return {
        actual: totalWan,
        evidences: list.map((c) => ({
          id: c.id,
          source: `战略线·${c.brand}`,
          docCode: c.code,
          title: `${c.customer} · ${c.title}`,
          date: c.date,
          metricValue: `¥${(safeNumber(c.amount) / 10000).toFixed(1)}万`,
        })),
      };
    }
    case 'KPI_CASH_COLLECT': {
      const amt = empContracts.reduce((s, c) => s + safeNumber(c.amount), 0);
      const rec = empContracts.reduce((s, c) => s + safeNumber(c.receivedAmount), 0);
      return {
        actual: safePercent(rec, amt, 1),
        evidences: empContracts.map((c) => ({
          id: c.id,
          source: '收款核销',
          docCode: c.code,
          title: `${c.customer} · ${c.title}`,
          date: c.date,
          metricValue: `已收 ¥${(safeNumber(c.receivedAmount) / 10000).toFixed(1)} / ¥${(
            safeNumber(c.amount) / 10000
          ).toFixed(1)}万`,
        })),
      };
    }
    case 'KPI_GROSS_PROFIT': {
      const list = ctx.priceApprovals.filter((p) => p.owner === empName);
      const avg = list.length
        ? safeRound(list.reduce((s, p) => s + safeNumber(p.marginRate, 22), 0) / list.length, 1)
        : 0;
      return {
        actual: avg,
        evidences: list.map((p) => ({
          id: p.id,
          source: '价格审批',
          docCode: p.code,
          title: p.title,
          date: p.date,
          metricValue: `毛利率 ${safeNumber(p.marginRate, 22).toFixed(1)}%`,
        })),
      };
    }
    case 'KPI_VISIT_ONSITE': {
      const onsite = empReports.filter((r) => r.workMode === '现场上门');
      return {
        actual: onsite.length,
        evidences: onsite.map((r) => ({
          id: r.id,
          source: '工作日报',
          docCode: r.date,
          title: `${r.customerShort} · ${r.plan}`,
          date: r.date,
          metricValue: r.workMode,
        })),
      };
    }
    case 'KPI_EFFECTIVE_FOLLOW': {
      const sumFollows = empProjects.reduce((s, p) => s + safeNumber(p.followCount, 1), 0);
      return {
        actual: sumFollows,
        evidences: empProjects.map((p) => ({
          id: p.id,
          source: '商机跟进',
          docCode: p.code,
          title: p.name,
          date: p.lastFollowAt,
          metricValue: `${p.followCount} 次`,
        })),
      };
    }
    case 'KPI_NEW_PROJECTS': {
      return {
        actual: empProjects.length,
        evidences: empProjects.map((p) => ({
          id: p.id,
          source: '项目立项',
          docCode: p.code,
          title: p.name,
          date: p.expectedSignDate,
          metricValue: `¥${(safeNumber(p.expectedAmount) / 10000).toFixed(1)}万 · ${p.stage}`,
        })),
      };
    }
    case 'KPI_REPORT_ONTIME': {
      const reviewed = empReports.filter((r) => r.reviewed).length;
      const rate = empReports.length
        ? Math.min(100, Math.round(((reviewed + empReports.length) / (empReports.length * 2)) * 100))
        : 0;
      return {
        actual: rate,
        evidences: empReports.map((r) => ({
          id: r.id,
          source: '工作日报',
          docCode: r.date,
          title: `${r.customerShort} · ${r.workType}`,
          date: r.date,
          metricValue: r.reviewed ? '已批复' : '待批复',
        })),
      };
    }
    case 'KPI_PRESALES_TECH_OK': {
      const okCount = empProjects.filter((p) => p.techApproved).length;
      return {
        actual: safePercent(okCount, empProjects.length, 0),
        evidences: empProjects.map((p) => ({
          id: p.id,
          source: '方案评估',
          docCode: p.code,
          title: p.name,
          date: p.lastFollowAt,
          metricValue: p.techApproved ? '已获技术认可' : '评估推进中',
        })),
      };
    }
    case 'KPI_PRESALES_DOC': {
      const list = empProjects.filter((p) => p.hasProposalFile);
      return {
        actual: list.length,
        evidences: list.map((p) => ({
          id: p.id,
          source: '方案归档',
          docCode: p.code,
          title: p.name,
          date: p.lastFollowAt,
          metricValue: p.proposalFileName || '已归档方案文档',
        })),
      };
    }
    case 'KPI_PRESALES_TRAIN': {
      const strict = ctx.trainings.filter((tr) => String(tr.owner || tr.trainer || '') === empName);
      return {
        actual: strict.length,
        evidences: strict.map((tr) => ({
          id: String(tr.id),
          source: '业务培训',
          docCode: String(tr.date || '2026-12'),
          title: String(tr.title || tr.name || '技术方案赋能培训'),
          date: String(tr.date || '2026-12'),
          metricValue: String(tr.owner || tr.trainer || empName),
        })),
      };
    }
    case 'KPI_PRESALES_WIN_AMT': {
      const list = empProjects.filter((p) => p.projectStatus === '签约' || p.winStatus === '必签');
      const sumWan = safeRound(
        list.reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
        1
      );
      return {
        actual: sumWan,
        evidences: list.map((p) => ({
          id: p.id,
          source: '售前赢单',
          docCode: p.code,
          title: p.name,
          date: p.expectedSignDate,
          metricValue: `¥${(safeNumber(p.expectedAmount) / 10000).toFixed(1)}万`,
        })),
      };
    }
    case 'KPI_DELIVERY_ONTIME': {
      const avgPct = empDeliveries.length
        ? Math.round(
            empDeliveries.reduce((s, d) => s + safeNumber(d.progress, 75), 0) / empDeliveries.length
          )
        : 0;
      return {
        actual: avgPct,
        evidences: empDeliveries.map((d) => ({
          id: d.id,
          source: 'PMP交付',
          docCode: d.code,
          title: d.title,
          date: d.date,
          metricValue: `${d.status} · ${safeNumber(d.progress)}%`,
        })),
      };
    }
    case 'KPI_TICKET_CLOSED': {
      return {
        actual: empTickets.length + empMsp.length,
        evidences: [
          ...empTickets.map((t) => ({
            id: t.id,
            source: t.ticketSource || '400工单',
            docCode: t.code,
            title: t.title,
            date: t.date,
            metricValue: t.status,
          })),
          ...empMsp.map((m) => ({
            id: m.id,
            source: 'MSP工单',
            docCode: m.mspTicketNo,
            title: m.title,
            date: m.createdAt,
            metricValue: `${m.status} · ${m.workHours}h`,
          })),
        ],
      };
    }
    case 'KPI_CLIENT_CSAT': {
      const avg = empCustomers.length
        ? safeRound(
            empCustomers.reduce((s, c) => s + safeNumber(c.satisfaction, 4.7), 0) / empCustomers.length,
            2
          )
        : 0;
      return {
        actual: avg,
        evidences: empCustomers.map((c) => ({
          id: c.id,
          source: '客户评价',
          docCode: c.code || c.id,
          title: c.name,
          date: c.lastVisitAt,
          metricValue: `${safeNumber(c.satisfaction, 4.7).toFixed(1)} 分`,
        })),
      };
    }
    case 'KPI_RENEWAL_RATE': {
      const mustOrDone = empRenewals.filter(
        (r) => r.status === '必签' || safeNumber(r.progress) >= 80
      );
      return {
        actual: safePercent(mustOrDone.length, empRenewals.length, 0),
        evidences: empRenewals.map((r) => ({
          id: r.id,
          source: '续费项目',
          docCode: r.code,
          title: r.title,
          date: r.expiryDate || r.date,
          metricValue: `${r.status} · ¥${(safeNumber(r.amount) / 10000).toFixed(1)}万`,
        })),
      };
    }
    case 'KPI_KA_OUTPUT': {
      const kaList = empCustomers.filter((c) => safeNumber(c.annualTargetWan) > 0);
      const sumT = kaList.reduce((s, c) => s + safeNumber(c.annualTargetWan), 0);
      const sumA = kaList.reduce((s, c) => s + safeNumber(c.revenueHistory?.y2026), 0);
      return {
        actual: safePercent(sumA, sumT, 0),
        evidences: kaList.map((c) => ({
          id: c.id,
          source: 'KA产值',
          docCode: c.code || c.id,
          title: c.name,
          date: '2026年度',
          metricValue: `¥${safeNumber(c.revenueHistory?.y2026)} / ¥${safeNumber(c.annualTargetWan)}万`,
        })),
      };
    }
    default:
      return {
        actual: empReports.length,
        evidences: empReports.slice(0, 8).map((r) => ({
          id: r.id,
          source: '工作日报',
          docCode: r.date,
          title: `${r.customerShort} · ${r.workType}`,
          date: r.date,
          metricValue: r.status,
        })),
      };
  }
}

export interface ListKpiEvaluationsParams {
  empName: string;
  template: KpiTemplateConfig | null;
  period?: string;
  allMetrics: KpiMetricDefinition[];
  dispatches: KpiDispatchRecord[];
}

/**
 * 查询员工 KPI 自动取数考核结果与校准留痕
 * GET /api/v1/kpi/evaluations
 */
export async function listKpiEvaluations(
  params: ListKpiEvaluationsParams,
  evidenceCtx: KpiEvidenceContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<KpiEvaluationSnapshot>> {
  const period = params.period || '2026 Q4';
  const rows: KpiEvalMetricRow[] = params.template
    ? params.template.items
        .map((item) => {
          const def = params.allMetrics.find((m) => m.code === item.metricCode);
          if (!def) return null;
          const { actual, evidences } = computeKpiEvidence(params.empName, def, evidenceCtx);
          const { rawRate, effectiveRate, score } = computeKpiItemScore({
            actual,
            target: item.target,
            weight: item.weight,
            capped: item.capped,
          });
          return { item, def, actual, evidences, rawRate, effectiveRate, score };
        })
        .filter((x): x is KpiEvalMetricRow => Boolean(x))
    : [];

  const autoScore = safeRound(rows.reduce((s, r) => s + r.score, 0), 1);
  const avgAchieveRate = rows.length
    ? Math.round(rows.reduce((s, r) => s + r.rawRate, 0) / rows.length)
    : 0;

  const dispatchRecord =
    params.dispatches.find(
      (d) => d.empName === params.empName && d.templateId === params.template?.id
    ) || null;

  const calibrationLogs = readKpiCalibrationAudits().filter(
    (log) =>
      log.empName === params.empName &&
      (!params.template || log.templateId === params.template.id)
  );

  const local: KpiEvaluationSnapshot = {
    empName: params.empName,
    template: params.template,
    period,
    rows,
    autoScore,
    avgAchieveRate,
    dispatchRecord,
    calibrationLogs,
  };

  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({
      empName: params.empName,
      templateId: params.template?.id,
      period,
    });
    const res = await request<KpiEvaluationSnapshot>(
      `${ANALYTICS_KPI_ENDPOINTS.kpi.evaluations}${qs}`,
      { method: 'GET', signal }
    );
    return { data: pickSafePayload(res.data, local), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 获取单项 KPI 指标穿透的原始单据证据链
 * GET /api/v1/kpi/evaluations/evidence
 */
export async function getKpiEvidenceRecords(
  params: { empName: string; metric: KpiMetricDefinition; period?: string },
  evidenceCtx: KpiEvidenceContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<{ actual: number; evidences: KpiEvidenceRecord[] }>> {
  const local = computeKpiEvidence(params.empName, params.metric, evidenceCtx);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const qs = buildQueryString({
      empName: params.empName,
      metricCode: params.metric.code,
      period: params.period,
    });
    const res = await request<{ actual: number; evidences: KpiEvidenceRecord[] }>(
      `${ANALYTICS_KPI_ENDPOINTS.kpi.evidence}${qs}`,
      { method: 'GET', signal }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface CalibrateKpiScorePayload {
  evaluationId: string;
  empName: string;
  templateId: string;
  templateName: string;
  period: string;
  autoScore: number;
  calibratedScore: number;
  note: string;
  calibratorName: string;
}

/**
 * 主管复核校准 KPI 终评得分（强制填写校准说明并生成审计留痕，原始系统实绩永不篡改）
 * POST /api/v1/kpi/evaluations/:id/calibrate
 */
export async function calibrateKpiScore(
  payload: CalibrateKpiScorePayload
): Promise<AnalyticsApiResult<KpiCalibrationAuditLog>> {
  const cleanNote = payload.note.trim();
  if (cleanNote.length < 2) {
    throw new Error('请填写校准依据说明（至少 2 个字）后方可提交');
  }
  if (!Number.isFinite(payload.calibratedScore) || payload.calibratedScore < 0 || payload.calibratedScore > 150) {
    throw new Error('校准终评分数须在 0 ~ 150 分之间');
  }

  const scoreVal = safeRound(payload.calibratedScore, 1);
  const autoVal = safeRound(payload.autoScore, 1);
  const log: KpiCalibrationAuditLog = {
    id: `kcal-${Date.now()}`,
    evaluationId: payload.evaluationId,
    empName: payload.empName,
    templateId: payload.templateId,
    templateName: payload.templateName,
    period: payload.period,
    autoScore: autoVal,
    calibratedScore: scoreVal,
    delta: safeRound(scoreVal - autoVal, 1),
    note: cleanNote,
    calibratorName: payload.calibratorName || '主管',
    calibratedAt: getNowDateTimeStr(),
  };

  appendKpiCalibrationAudit(log);

  if (API_MODE !== 'remote') {
    return { data: log, source: 'mock' };
  }
  try {
    const res = await request<KpiCalibrationAuditLog>(
      ANALYTICS_KPI_ENDPOINTS.kpi.calibrate(payload.evaluationId),
      {
        method: 'POST',
        body: JSON.stringify({
          calibratedScore: scoreVal,
          autoScore: autoVal,
          note: cleanNote,
          empName: payload.empName,
          templateId: payload.templateId,
          period: payload.period,
        }),
      }
    );
    return { data: res.data || log, source: 'remote' };
  } catch (err) {
    return { data: log, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export { INITIAL_SALES_TARGETS, INITIAL_KPI_TEMPLATES };
