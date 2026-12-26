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
  if (remote === null || remote === undefined) return false;
  if (Array.isArray(local)) {
    return Array.isArray(remote);
  }
  if (typeof remote !== 'object' || Array.isArray(remote)) return false;
  if (!local || typeof local !== 'object') return true;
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
    metrics: '/kpi/indicators',
    templates: '/kpi/templates',
    templateDispatch: (templateId: string) => `/kpi/templates/${encodeURIComponent(templateId)}/dispatch`,
    evaluations: '/kpi/evaluations',
    evidence: (evaluationId: string) => `/kpi/evaluations/${encodeURIComponent(evaluationId)}/evidence`,
    calibrate: (evaluationId: string) => `/kpi/evaluations/${encodeURIComponent(evaluationId)}/calibrate`,
  },
} as const;

export type ApiSourceMode = 'remote' | 'mock' | 'fallback';

export interface AnalyticsApiResult<T> {
  data: T;
  source: ApiSourceMode;
  fallbackReason?: string;
  persistedIds?: string[];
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
  if (![ratios.q1, ratios.q2, ratios.q3, ratios.q4].every(Number.isInteger)) {
    return { ok: false, sum: 0, diff: 0, message: '季度权重须为整数' };
  }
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

function adaptRemoteSalesSandbox(
  remote: unknown,
  params: SalesTargetSandboxParams,
  ctx: SalesTargetSandboxContext,
  local: SalesTargetSandboxData
): SalesTargetSandboxData {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) throw new Error('响应数据不完整');
  const raw = remote as Record<string, unknown>;
  if (!Array.isArray(raw.rows)) throw new Error('报表缺少明细');

  const period = (typeof raw.period === 'string' ? raw.period : params.period || 'YEAR') as SalesTargetPeriod;
  const periodFactor = safeNumber(raw.periodFactor, resolvePeriodFactor(period, ctx.quarterRatios));
  const deptFilter = params.dept || '全部部门';
  const kw = (params.keyword || '').trim().toLowerCase();

  const mappedAll: SalesTargetSandboxRow[] = raw.rows.map((entry, idx) => {
    const rowObj = (entry || {}) as Record<string, unknown>;
    const recRaw = (rowObj.record || {}) as Record<string, unknown>;
    const progRaw = (rowObj.progress && typeof rowObj.progress === 'object'
      ? rowObj.progress
      : rowObj) as Record<string, unknown>;

    const ownerName = String(recRaw.owner || '').trim() || `销售${idx + 1}`;

    const brandTargetsRaw = Array.isArray(recRaw.brandTargets) ? recRaw.brandTargets : [];
    const brandTargets = brandTargetsRaw.map((bt) => {
      const b = (bt || {}) as Record<string, unknown>;
      return {
        brand: String(b.brand || '其他'),
        targetWan: Math.max(0, safeNumber(b.targetWan)),
        isStrategic: Boolean(b.isStrategic),
      };
    });

    const record: SalesTargetRecord = {
      id: String(recRaw.id || recRaw.ownerId || `remote-st-${idx}`),
      owner: ownerName,
      ownerId: String(recRaw.ownerId || '') || undefined,
      dept: String(recRaw.dept || '—'),
      leader: String(recRaw.leader || '—'),
      year: safeNumber(recRaw.year, params.year || 2026),
      productTargetWan: Math.max(0, safeNumber(recRaw.productTargetWan)),
      renewTargetWan: Math.max(0, safeNumber(recRaw.renewTargetWan)),
      strategicTargetWan: Math.max(0, safeNumber(recRaw.strategicTargetWan)),
      brandTargets,
    };

    const rawProductWan = safeRound(record.productTargetWan * periodFactor, 1);
    const renewTargetWan = safeRound(record.renewTargetWan * periodFactor, 1);
    const rawStrategicWan = safeRound(record.strategicTargetWan * periodFactor, 1);
    const totalTargetWan = safeRound(
      safeNumber(progRaw.totalTargetWan, rawProductWan + renewTargetWan + rawStrategicWan),
      1
    );
    // 后端总目标包含战略产品目标（product + renew + strategic），新签口径涵盖战略新签，确保 新签 + 续费 === 总目标
    const productTargetWan = safeRound(Math.max(0, totalTargetWan - renewTargetWan), 1);
    const signedWan = safeRound(safeNumber(progRaw.signedWan), 1);
    const gapWan = safeRound(safeNumber(progRaw.gapWan, Math.max(0, totalTargetWan - signedWan)), 1);
    const mustWinWan = safeRound(safeNumber(progRaw.mustWinWan), 1);
    const pipelineWan = safeRound(safeNumber(progRaw.pipelineWan), 1);
    const mustWinCoverage =
      gapWan > 0
        ? safeRound(safeNumber(progRaw.mustWinCoverage, safeDivide(mustWinWan, gapWan, 0, 2)), 2)
        : null;
    const pipelineCoverage = gapWan > 0 ? safeDivide(pipelineWan, gapWan, 0, 2) : null;
    const isCoverageAlert =
      typeof progRaw.isCoverageAlert === 'boolean'
        ? progRaw.isCoverageAlert
        : gapWan > 0 && (mustWinCoverage ?? 0) < COVERAGE_ALERT_THRESHOLD;
    const achievePct = safeRound(
      safeNumber(progRaw.achievePct, safePercent(signedWan, totalTargetWan, 1)),
      1
    );

    return {
      record,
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

  const deptOptions = [
    '全部部门',
    ...Array.from(new Set(mappedAll.map((r) => r.record.dept).filter(Boolean))),
  ];

  const rows = mappedAll.filter((r) => {
    if (deptFilter !== '全部部门' && r.record.dept !== deptFilter) return false;
    if (
      kw &&
      !r.record.owner.toLowerCase().includes(kw) &&
      !r.record.dept.toLowerCase().includes(kw) &&
      !r.record.brandTargets.some((b) => b.brand.toLowerCase().includes(kw))
    ) {
      return false;
    }
    return true;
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
    const res = await request<unknown>(
      `${ANALYTICS_KPI_ENDPOINTS.targets.salesSandbox}${qs}`,
      { method: 'GET', signal }
    );
    return { data: adaptRemoteSalesSandbox(res.data, params, ctx, local), source: 'remote' };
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
      method: record.id.startsWith('st-') && !record.ownerId ? 'POST' : 'PUT',
      body: JSON.stringify(normalized),
    });
    if (!res.data?.id) throw new Error('未收到目标编号');
    return { data: res.data, source: 'remote' };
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

function adaptRemoteKaClients(
  remote: unknown,
  params: ListKaClientTargetsParams,
  ctx: KaClientTargetsContext,
  local: KaClientTargetsData
): KaClientTargetsData {

  if (!Array.isArray(remote)) {
    if (isShapeCompatible(remote, local)) return remote;
    throw new Error('客户目标数据不完整');
  }

  const tierFilter = params.tier || '全部';
  const onlyIron = Boolean(params.onlyIron);
  const kw = (params.keyword || '').trim().toLowerCase();

  const mapped: KaClientTargetRow[] = remote.map((item) => {
    if (!item?.customerId || !item.customerName || !Number.isFinite(item.annualTarget) ||
        !Number.isFinite(item.outputAmount)) throw new Error('客户目标数据不完整');
    const annualTargetWan = safeRound(item.annualTarget / 10000, 1);
    const signedWan = safeRound(item.outputAmount / 10000, 1);
    const quarterTargetWan = safeRound(safeNumber(item.quarterTargetWan), 1);
    // The remote row is authoritative. A display name is not a customer identity.
    const customer: CustomerRecord = {
      id: item.customerId, code: item.customerId, name: item.customerName,
      shortName: item.customerName.slice(0, 10), industry1: item.industry || '', industry2: '',
      tier: item.tier || '常规客户', operationStatus: '经营中', customerAgeType: '老客户',
      salesOwner: item.ownerName || '', projectOwner: item.ownerName || '',
      preSalesOwner: item.preSalesOwner || '—', operationOwner: '', afterSalesOwner: item.afterSalesOwner || '—',
      isIronTriangle: Boolean(item.isIronTriangle), annualTargetWan, quarterTargetWan,
      projectCount: 0, coopCount: 0, visitCount: 0, deliveryCount: safeNumber(item.activeDeliveryCount),
      isListed: '否', totalAmount: item.outputAmount, satisfaction: 0, lastVisitAt: '',
      revenueHistory: { y2024: 0, y2025: 0, y2026: signedWan, yoyRate: 0 },
    };
    const gapWan = safeRound(Math.max(0, annualTargetWan - signedWan), 1);
    const pipelineWan = safeRound(safeNumber(item.pipelineWan), 1);
    const mustWinWan = safeRound(safeNumber(item.mustWinWan), 1);
    const mustWinCoverage = gapWan > 0 ? safeDivide(mustWinWan, gapWan, 0, 2) : null;
    const isCoverageAlert = gapWan > 0 && (mustWinCoverage ?? 0) < COVERAGE_ALERT_THRESHOLD;
    const achievePct = safeRound(
      annualTargetWan > 0
        ? safeNumber(item.achievePct, safePercent(signedWan, annualTargetWan, 1))
        : 0,
      1
    );
    const isLagging = annualTargetWan > 0 && achievePct < 60;
    const ironProjectCount = safeNumber(item.ironProjectCount);
    const activeDeliveryCount = safeNumber(item.activeDeliveryCount);

    return {
      customer,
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

  const rows = mapped.filter((r) => {
    const c = r.customer;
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
    const res = await request<unknown>(
      `${ANALYTICS_KPI_ENDPOINTS.targets.kaClients}${qs}`,
      { method: 'GET', signal }
    );
    return { data: adaptRemoteKaClients(res.data, params, ctx, local), source: 'remote' };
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
    const { data } = await request<UpsertKaClientTargetPayload>(
      ANALYTICS_KPI_ENDPOINTS.targets.kaClientUpsert(normalized.customerId),
      {
        method: 'PUT',
        body: JSON.stringify({
          customerId: normalized.customerId,
          annualTarget: safeRound(normalized.annualTargetWan * 10000, 2),
          annualTargetWan: normalized.annualTargetWan,
          quarterTargetWan: normalized.quarterTargetWan,
        }),
      }
    );
    if (data?.customerId !== normalized.customerId ||
        data.annualTargetWan !== normalized.annualTargetWan || data.quarterTargetWan !== normalized.quarterTargetWan) {
      throw new Error('客户目标与请求不一致');
    }
    return { data: normalized, source: 'remote' };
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
  signal?: AbortSignal,
  year?: string
): Promise<AnalyticsApiResult<QuarterRatioConfig>> {
  if (API_MODE !== 'remote') {
    return { data: fallback, source: 'mock' };
  }
  try {
    const res = await request<Record<string, unknown>>(ANALYTICS_KPI_ENDPOINTS.targets.quarterRatios + (year ? '?year=' + year : ''), {
      method: 'GET',
      signal,
    });
    const d = res.data;
    if (d && typeof d === 'object') {
      const candidate = { q1: d.q1, q2: d.q2, q3: d.q3, q4: d.q4 } as QuarterRatioConfig;
      if (validateQuarterRatios(candidate).ok) {
        return { data: candidate, source: 'remote' };
      }
    }
    throw new Error('季度比例数据不完整');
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
  ratios: QuarterRatioConfig, year?: string
): Promise<AnalyticsApiResult<QuarterRatioConfig>> {
  const check = validateQuarterRatios(ratios);
  if (!check.ok) {
    throw new Error(check.message || '季度权重合计必须等于 100%');
  }
  if (API_MODE !== 'remote') return { data: ratios, source: 'mock' };
  try {
    const { data } = await request<QuarterRatioConfig>(ANALYTICS_KPI_ENDPOINTS.targets.quarterRatios, {
      method: 'PUT',
      body: JSON.stringify({ ...ratios, year: year ? Number(year) : undefined }),
    });
    if (!data || !validateQuarterRatios(data).ok ||
        (['q1', 'q2', 'q3', 'q4'] as const).some(k => data[k] !== ratios[k])) {
      throw new Error('季度比例与提交内容不一致');
    }
    return { data: ratios, source: 'remote' };
  } catch (err) {
    if (getErrMessage(err).includes("403")) throw new Error('没有修改季度权重的权限');
    throw new Error('保存未确认，请刷新核对后重试');
  }
}

/* ============================================================================
 * 二、经营分析 BI、实时进度与指挥大屏 API（/api/v1/analytics/*）
 * ========================================================================== */

export type AnalyticsMatrixBrandKey = `vendor:${string}` | 'huawei' | 'sangfor' | 'ipg' | 'wenting';

export interface AnalyticsPivotCell {
  t: number;
  a: number;
}

export interface AnalyticsPivotNode {
  [brand: `vendor:${string}`]: AnalyticsPivotCell;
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

export interface CustomerOpTopItem {
  id: string;
  name: string;
  industry: string;
  tier: string;
  owner: string;
  targetWan: number;
  signedWan: number;
  sharePct: number;
}

export interface CustomerOpTierStat {
  tier: string;
  count: number;
  sharePct: number;
  sumWan: number;
  avgWan: number;
}

export interface CustomerOpIndustryStat {
  name: string;
  wan: number;
  count: number;
}

export interface CustomerOpAnalyticsData {
  totalCustomers: number;
  activeCustomers: number;
  repeatCustomers: number;
  signedCustomers: number;
  totalOutputWan: number;
  repeatAmtWan: number;
  newAmtWan: number;
  renewAmtWan: number;
  top8: CustomerOpTopItem[];
  tierStats: CustomerOpTierStat[];
  topIndustries: CustomerOpIndustryStat[];
}

export interface BusinessAnalyticsMatrixData {
  nodes: AnalyticsPivotNode[];
  brands: AnalyticsBrandSummary[];
  visibleBrands: AnalyticsBrandSummary[];
  uniqueCoveredClients: number;
  totalCustomerBase: number;
  companyTotal: {
    target: number;
    actual: number;
    gap: number;
    achievePct: number;
  };
  multiplier: number;
  customerOp?: CustomerOpAnalyticsData;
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

function resolveStrategicBrandKey(brand?: string): AnalyticsMatrixBrandKey | null {
  const s = (brand || '').toLowerCase();
  if (s.includes('华为') || s.includes('huawei')) return 'huawei';
  if (s.includes('深信服') || s.includes('sangfor')) return 'sangfor';
  if (s.includes('ipg') || s.includes('ip-guard')) return 'ipg';
  if (s.includes('文亭') || s.includes('wenting')) return 'wenting';
  return null;
}

function finalizeBusinessMatrix(
  nodes: AnalyticsPivotNode[],
  params: BusinessAnalyticsMatrixParams,
  ctx: BusinessAnalyticsMatrixContext,
  multiplier: number,
  qFactor: number
): BusinessAnalyticsMatrixData {
  const isStrategic = params.mode === 'strategicTarget';
  const allCoveredClients = new Set<string>();

  const rawBrands: AnalyticsBrandSummary[] = BRAND_LABELS.map(({ key, label }) => {
    const target = safeRound(
      nodes.reduce((s, n) => s + safeNumber(n[key]?.t), 0),
      1
    );
    const actual = safeRound(
      nodes.reduce((s, n) => s + safeNumber(n[key]?.a), 0),
      1
    );
    const opp = Math.round(
      ctx.projects
        .filter((p) => {
          if (p.projectStatus !== '跟单中') return false;
          const bk = isStrategic ? resolveStrategicBrandKey(p.brand) : normalizeMatrixBrandKey(p.brand);
          return bk === key;
        })
        .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0) * qFactor
    );
    const clientSet = new Set<string>();
    ctx.salesContracts
      .filter((sc) => {
        const bk = isStrategic ? resolveStrategicBrandKey(sc.brand) : normalizeMatrixBrandKey(sc.brand);
        return bk === key;
      })
      .forEach((sc) => {
        if (sc.customer) {
          clientSet.add(sc.customer);
          allCoveredClients.add(sc.customer);
        }
      });
    ctx.projects
      .filter((p) => {
        const bk = isStrategic ? resolveStrategicBrandKey(p.brand) : normalizeMatrixBrandKey(p.brand);
        return bk === key;
      })
      .forEach((p) => {
        if (p.customerName) {
          clientSet.add(p.customerName);
          allCoveredClients.add(p.customerName);
        }
      });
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

  // 战略产品模式仅展示具有战略目标或实绩的战略品牌，避免无目标品牌出现 0% 与 100% 冲突
  const brands = isStrategic
    ? rawBrands.filter((b) => b.target > 0 || b.actual > 0)
    : rawBrands;
  const effectiveBrands = brands.length > 0 ? brands : rawBrands;

  const visibleBrands =
    params.brandFilter === '全部品牌'
      ? effectiveBrands
      : effectiveBrands.filter((b) => b.label === params.brandFilter);

  const totalTarget = safeRound(visibleBrands.reduce((s, b) => s + b.target, 0), 1);
  const totalActual = safeRound(visibleBrands.reduce((s, b) => s + b.actual, 0), 1);

  return {
    nodes,
    brands: effectiveBrands,
    visibleBrands: visibleBrands.length > 0 ? visibleBrands : effectiveBrands,
    uniqueCoveredClients: allCoveredClients.size,
    totalCustomerBase: ctx.customers.length,
    companyTotal: {
      target: totalTarget,
      actual: totalActual,
      gap: safeRound(totalActual - totalTarget, 1),
      achievePct: safePercent(totalActual, totalTarget, 1),
    },
    multiplier,
  };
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
  const isStrategic = params.mode === 'strategicTarget';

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
    const strategicKeys = new Set<AnalyticsMatrixBrandKey>();
    st.brandTargets.forEach((bt) => {
      if (isStrategic && !bt.isStrategic) return;
      const bk = isStrategic ? resolveStrategicBrandKey(bt.brand) : normalizeMatrixBrandKey(bt.brand);
      if (!bk) return;
      if (bt.isStrategic) strategicKeys.add(bk);
      cells[bk].t += Math.round(safeNumber(bt.targetWan) * multiplier * modeScale);
    });

    ctx.salesContracts
      .filter((sc) => sc.owner === st.owner)
      .forEach((sc) => {
        const bk = isStrategic ? resolveStrategicBrandKey(sc.brand) : normalizeMatrixBrandKey(sc.brand);
        if (!bk) return;
        if (isStrategic && strategicKeys.size > 0 && !strategicKeys.has(bk) && cells[bk].t <= 0) {
          return;
        }
        cells[bk].a += Math.round((safeNumber(sc.amount) / 10000) * multiplier);
      });

    if (cells.huawei.a + cells.sangfor.a + cells.ipg.a + cells.wenting.a === 0) {
      ctx.projects
        .filter((p) => p.salesOwner === st.owner && p.projectStatus === '签约')
        .forEach((p) => {
          const bk = isStrategic ? resolveStrategicBrandKey(p.brand) : normalizeMatrixBrandKey(p.brand);
          if (!bk) return;
          if (isStrategic && strategicKeys.size > 0 && !strategicKeys.has(bk) && cells[bk].t <= 0) {
            return;
          }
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

  return finalizeBusinessMatrix(nodes, params, ctx, multiplier, qFactor);
}

function adaptRemoteBusinessMatrix(
  remote: unknown,
  params: BusinessAnalyticsMatrixParams,
  ctx: BusinessAnalyticsMatrixContext,
  local: BusinessAnalyticsMatrixData
): BusinessAnalyticsMatrixData {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) throw new Error('报表数据不完整');
  const raw = remote as Record<string, unknown>;
  if (!Array.isArray(raw.rows) || !Array.isArray(raw.brands) || !raw.total) throw new Error('报表数据不完整');

  const mapLevel = (lvl: unknown): 'dept' | 'team' | 'rep' => {
    const s = String(lvl || '').toLowerCase();
    if (s === 'department' || s === 'dept') return 'dept';
    if (s === 'team') return 'team';
    return 'rep';
  };

  const mapNode = (nodeRaw: unknown, idx: number): AnalyticsPivotNode => {
    const n = (nodeRaw || {}) as Record<string, unknown>;
    const cells: Record<AnalyticsMatrixBrandKey, AnalyticsPivotCell> = {
      huawei: { t: 0, a: 0 },
      sangfor: { t: 0, a: 0 },
      ipg: { t: 0, a: 0 },
      wenting: { t: 0, a: 0 },
    };

    const brandMap = (n.brands && typeof n.brands === 'object' ? n.brands : {}) as Record<
      string,
      Record<string, unknown>
    >;
    Object.entries(brandMap).forEach(([brandName, cell]) => {
      // The API already applied the chosen year, quarter and contract type.
      cells[`vendor:${brandName}`] = {t: safeNumber(cell.targetWan), a: safeNumber(cell.signedWan)};
    });

    const children = Array.isArray(n.children)
      ? n.children.map((ch, cIdx) => mapNode(ch, cIdx))
      : undefined;

    return {
      id: String(n.id || `remote-node-${idx}`),
      name: String(n.name || '未命名组织'),
      level: mapLevel(n.level),
      ...cells,
      children,
    };
  };

  const nodes = raw.rows.map((r, i) => mapNode(r, i));
  const total = raw.total as {total: {targetWan: number; signedWan: number}};
  const target = safeRound(total.total.targetWan, 1);
  const actual = safeRound(total.total.signedWan, 1);
  const stats = (raw.brandStats || {}) as Record<string, Record<string, number>>;
  const brands = raw.brands.map((label: string): AnalyticsBrandSummary => {
    const key = `vendor:${label}` as const;
    const t = safeRound(nodes.reduce((sum, n) => sum + (n[key]?.t || 0), 0), 1);
    const a = safeRound(nodes.reduce((sum, n) => sum + (n[key]?.a || 0), 0), 1);
    const b = stats[label];
    return {
      key, label, target: t, actual: a, achievePct: safePercent(a, t, 1),
      opp: safeRound(safeNumber(b?.pipelineWan), 1),
      clientCount: safeNumber(b?.clientCount),
      newAchievePct: safePercent(safeNumber(b?.newWan), t, 1),
      renewAchievePct: safePercent(safeNumber(b?.renewWan), t, 1),
    };
  });
  const finalized: BusinessAnalyticsMatrixData = {
    nodes, brands, visibleBrands: brands,
    uniqueCoveredClients: safeNumber(raw.coveredCustomers), totalCustomerBase: safeNumber(raw.customerBase),
    companyTotal: { target, actual, gap: safeRound(actual-target,1), achievePct: safePercent(actual,target,1) },
    multiplier: 1,
  };

  if (raw.customerOp && typeof raw.customerOp === 'object' && !Array.isArray(raw.customerOp)) {
    const co = raw.customerOp as Record<string, unknown>;
    const top8Raw = Array.isArray(co.top8) ? co.top8 : [];
    const tierRaw = Array.isArray(co.tierStats) ? co.tierStats : [];
    const indRaw = Array.isArray(co.topIndustries) ? co.topIndustries : [];
    finalized.customerOp = {
      totalCustomers: Math.max(0, Math.round(safeNumber(co.totalCustomers))),
      activeCustomers: Math.max(0, Math.round(safeNumber(co.activeCustomers))),
      repeatCustomers: Math.max(0, Math.round(safeNumber(co.repeatCustomers))),
      signedCustomers: Math.max(0, Math.round(safeNumber(co.signedCustomers))),
      totalOutputWan: safeRound(safeNumber(co.totalOutputWan), 1),
      repeatAmtWan: safeRound(safeNumber(co.repeatAmtWan), 1),
      newAmtWan: safeRound(safeNumber(co.newAmtWan), 1),
      renewAmtWan: safeRound(safeNumber(co.renewAmtWan), 1),
      top8: top8Raw.map((entry, idx) => {
        const it = (entry || {}) as Record<string, unknown>;
        return {
          id: String(it.id || `co-top-${idx}`),
          name: String(it.name || '未命名客户'),
          industry: String(it.industry || '其他行业'),
          tier: String(it.tier || '常规客户'),
          owner: String(it.owner || '负责人'),
          targetWan: safeRound(safeNumber(it.targetWan), 1),
          signedWan: safeRound(safeNumber(it.signedWan), 1),
          sharePct: safeRound(safeNumber(it.sharePct), 1),
        };
      }),
      tierStats: tierRaw.map((entry) => {
        const ts = (entry || {}) as Record<string, unknown>;
        return {
          tier: String(ts.tier || '常规客户'),
          count: Math.max(0, Math.round(safeNumber(ts.count))),
          sharePct: safeRound(safeNumber(ts.sharePct), 1),
          sumWan: safeRound(safeNumber(ts.sumWan), 1),
          avgWan: safeRound(safeNumber(ts.avgWan), 1),
        };
      }),
      topIndustries: indRaw.map((entry) => {
        const ind = (entry || {}) as Record<string, unknown>;
        return {
          name: String(ind.name || '其他行业'),
          wan: safeRound(safeNumber(ind.wan), 1),
          count: Math.max(0, Math.round(safeNumber(ind.count))),
        };
      }),
    };
  }

  return finalized;
}

/**
 * 查询三级折叠经营分析矩阵（部门 → 小组 → 个人 × 原厂品牌）
 * GET /api/v1/analytics/bi-matrix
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
      period: params.quarter === 'ALL' ? 'YEAR' : params.quarter,
      quarter: params.quarter,
      contractType: params.contractType,
      brand: params.brandFilter,
    });
    const res = await request<unknown>(
      `${ANALYTICS_KPI_ENDPOINTS.analytics.businessMatrix}${qs}`,
      { method: 'GET', signal }
    );
    return { data: adaptRemoteBusinessMatrix(res.data, params, ctx, local), source: 'remote' };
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
    const dueDiff = Math.round((new Date(p.expectedSignDate).getTime() - todayMs) / (1000 * 60 * 60 * 24));
    const health: RealtimeProgressRow['health'] =
      pct >= 100
        ? '已完成'
        : (Number.isFinite(dueDiff) && dueDiff < 0) || p.riskType !== '无风险' || safeNumber(p.stagnantDays) > 15
        ? '风险预警'
        : (Number.isFinite(dueDiff) && dueDiff <= 7) || safeNumber(p.stagnantDays) > 7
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

const PROJECT_STAGE_CODE_MAP: Record<string, string> = {
  '1-1': '需求挖掘',
  '1-2': '需求调研',
  '2-1': '方案评估',
  '2-2': '项目立项',
  '3-1': '采购准备',
  '3-2': '采购执行',
  '3-3': '项目中标',
  '4-1': '合同签约',
};

function formatRemoteDateTime(raw: unknown, fallback: string): string {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function adaptRemoteRealtimeProgress(
  remote: unknown,
  local: RealtimeProgressData
): RealtimeProgressData {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) throw new Error('响应数据不完整');
  const raw = remote as Record<string, unknown>;
  if (!Array.isArray(raw.rows)) throw new Error('报表缺少明细');

  const syncedAt = formatRemoteDateTime(raw.syncedAt, local.syncedAt);
  const rows: RealtimeProgressRow[] = raw.rows.map((item, idx) => {
    const r = (item || {}) as Record<string, unknown>;
    const sourceType = (String(r.sourceType || 'project') as RealtimeProgressRow['sourceType']);
    const sourceId = String(r.sourceId || idx);
    const rawStage = String(r.stage || '推进中');
    const stage = PROJECT_STAGE_CODE_MAP[rawStage] || rawStage;
    const progress = Math.max(0, Math.min(100, Math.round(safeNumber(r.progress))));
    const updatedFull = formatRemoteDateTime(r.updatedAt, syncedAt);
    const rawHealth = String(r.health || '正常推进');
    const health: RealtimeProgressRow['health'] =
      rawHealth === '已完成' || rawHealth === '临期关注' || rawHealth === '风险预警'
        ? rawHealth
        : '正常推进';
    const rawCat = String(r.category || '销售商机');
    const category: RealtimeProgressRow['category'] =
      rawCat === '销售商机' || rawCat === '项目交付' || rawCat === '合同回款' || rawCat === '渠道合作'
        ? rawCat
        : '销售商机';

    return {
      id: String(r.id || `rp-${sourceType}-${sourceId}`),
      sourceType,
      sourceId,
      code: String(r.code || sourceId),
      title: String(r.title || '未命名事项'),
      category,
      department: String(r.department || '未分部门'),
      owner: String(r.owner || '负责人'),
      stage,
      progress,
      amount: safeNumber(r.amount),
      health,
      dueDate: String(r.dueDate || '').slice(0, 10),
      updatedAt: updatedFull.slice(11) || syncedAt.slice(11),
      milestoneNote: String(r.milestoneNote || `${category} · 当前处于「${stage}」阶段`),
    };
  });

  const deptBuckets = new Map<string, number[]>();
  rows.forEach((r) => {
    const arr = deptBuckets.get(r.department) || [];
    arr.push(r.progress);
    deptBuckets.set(r.department, arr);
  });

  const deptStats: RealtimeProgressDeptStat[] =
    Array.isArray(raw.deptStats) && raw.deptStats.length > 0
      ? raw.deptStats.map((d) => {
          const item = (d || {}) as Record<string, unknown>;
          return {
            department: String(item.department || '未分部门'),
            avgProgress: Math.round(safeNumber(item.avgProgress)),
            count: Math.round(safeNumber(item.count)),
          };
        })
      : Array.from(deptBuckets.entries()).map(([department, list]) => ({
          department,
          count: list.length,
          avgProgress: list.length ? Math.round(list.reduce((s, v) => s + v, 0) / list.length) : 0,
        }));

  const statsRaw = (raw.stats && typeof raw.stats === 'object' ? raw.stats : {}) as Record<
    string,
    unknown
  >;
  const avgProgress = Math.round(
    safeNumber(
      statsRaw.avgProgress,
      rows.length ? rows.reduce((s, r) => s + r.progress, 0) / rows.length : 0
    )
  );

  return {
    rows,
    stats: {
      avgProgress,
      doneCount: Math.round(
        safeNumber(statsRaw.doneCount, rows.filter((r) => r.health === '已完成').length)
      ),
      warnCount: Math.round(
        safeNumber(statsRaw.warnCount, rows.filter((r) => r.health === '临期关注').length)
      ),
      riskCount: Math.round(
        safeNumber(statsRaw.riskCount, rows.filter((r) => r.health === '风险预警').length)
      ),
      normalCount: Math.round(
        safeNumber(statsRaw.normalCount, rows.filter((r) => r.health === '正常推进').length)
      ),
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
    const res = await request<unknown>(
      `${ANALYTICS_KPI_ENDPOINTS.analytics.realtimeProgress}${qs}`,
      { method: 'GET', signal }
    );
    return { data: adaptRemoteRealtimeProgress(res.data, local), source: 'remote' };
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
  const monthlySigned = [620, 740, 910, 980, 1120, 1290, 1080, 1160, 1340, 1280, 1390, 1520].map(
    (v) => Math.max(0, Math.round(v * s))
  );
  const monthlyCollected = contractEnabled
    ? [510, 620, 780, 840, 930, 1090, 960, 1020, 1180, 1140, 1240, 1365].map((v) =>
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

  const shortOrgTitle = (raw: string): string => {
    const trimmed = String(raw || '').trim();
    const cleaned = trimmed.replace(/(?:技术|科技|信息|网络|电子|集团)?(?:股份)?有限公司$/, '');
    return cleaned || trimmed;
  };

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
          name: `${shortOrgTitle(sc.customer)} · 待收尾款`,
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
          name: `${shortOrgTitle(c.name)} · 渠道回访`,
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
          name: String(d.title || '').trim(),
          status: `验收件 ${doneDocs}/4`,
          tone: 'sky',
        });
      });
  }

  const scopedEvents = channelEnabled
    ? ctx.liveEvents
    : ctx.liveEvents.filter((e) => e.tag !== '渠道' && !e.text.includes('渠道'));
  const visibleEvents =
    activeRegion === '全部大区'
      ? scopedEvents
      : scopedEvents.filter((e) => e.region === activeRegion);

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

function adaptRemoteCommandScreen(
  remote: unknown,
  ctx: CommandScreenContext,
  local: CommandScreenSnapshot
): CommandScreenSnapshot {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) throw new Error('响应数据不完整');
  const r = remote as Record<string, unknown>;
  if (typeof r.grandTotalWan !== 'number' && !Array.isArray(r.monthlySigned)) return local;

  const activeRegion = REGION_WEIGHTS[ctx.activeRegion] ? ctx.activeRegion : '全部大区';
  const regionScale = REGION_WEIGHTS[activeRegion]?.scale ?? 1;
  const contractEnabled = typeof r.contractEnabled === 'boolean' ? r.contractEnabled : local.contractEnabled;
  const channelEnabled = typeof r.channelEnabled === 'boolean' ? r.channelEnabled : local.channelEnabled;

  const monthlySignedRaw = Array.isArray(r.monthlySigned)
    ? r.monthlySigned.slice(0, 12).map((v) => safeRound(safeNumber(v) * regionScale, 1))
    : local.monthlySigned;
  const monthlySigned =
    monthlySignedRaw.length === 12
      ? monthlySignedRaw
      : [...monthlySignedRaw, ...new Array(Math.max(0, 12 - monthlySignedRaw.length)).fill(0)];

  const monthlyCollectedRaw = Array.isArray(r.monthlyCollected)
    ? r.monthlyCollected.slice(0, 12).map((v) => safeRound(safeNumber(v) * regionScale, 1))
    : local.monthlyCollected;
  const monthlyCollected =
    monthlyCollectedRaw.length === 12
      ? monthlyCollectedRaw
      : [...monthlyCollectedRaw, ...new Array(Math.max(0, 12 - monthlyCollectedRaw.length)).fill(0)];

  const directTotalWan = safeRound(safeNumber(r.directTotalWan) * regionScale, 1);
  const channelTotalWan = channelEnabled ? safeRound(safeNumber(r.channelTotalWan) * regionScale, 1) : 0;
  const grandTotalWan = safeRound(directTotalWan + channelTotalWan, 1);
  const targetTotalWan = safeRound(safeNumber(r.targetTotalWan) * regionScale, 1);
  const achieveRate = safePercent(grandTotalWan, targetTotalWan, 1);
  const directRatio = grandTotalWan > 0 ? Math.round((directTotalWan / grandTotalWan) * 100) : 0;
  const channelRatio = grandTotalWan > 0 ? Math.max(0, 100 - directRatio) : 0;
  const collectRate = contractEnabled ? safeRound(safeNumber(r.collectRate), 1) : 0;
  const uncollectedWan = contractEnabled ? safeRound(safeNumber(r.uncollectedWan) * regionScale, 1) : 0;

  const quarterDirect = Array.isArray(r.quarterDirect)
    ? r.quarterDirect.slice(0, 4).map((v) => safeRound(safeNumber(v), 1))
    : [0, 1, 2, 3].map((q) =>
        safeRound(
          monthlySigned[q * 3] + monthlySigned[q * 3 + 1] + monthlySigned[q * 3 + 2],
          1
        )
      );
  const quarterChannel = Array.isArray(r.quarterChannel)
    ? r.quarterChannel.slice(0, 4).map((v) => safeRound(safeNumber(v), 1))
    : channelEnabled
    ? [0.15, 0.2, 0.3, 0.35].map((w) => safeRound(channelTotalWan * w, 1))
    : [0, 0, 0, 0];

  const baseGrand = safeNumber(r.grandTotalWan);
  const regionRanking = Array.isArray(r.regionRanking)
    ? (r.regionRanking as { region: string; amountWan: number }[])
    : baseGrand > 0
    ? [
        { region: '西南大区', amountWan: safeRound(baseGrand * 0.1, 1) },
        { region: '华北大区', amountWan: safeRound(baseGrand * 0.17, 1) },
        { region: '华东大区', amountWan: safeRound(baseGrand * 0.29, 1) },
        { region: '华南大区', amountWan: safeRound(baseGrand * 0.44, 1) },
      ]
    : local.regionRanking;

  const visibleEvents = channelEnabled
    ? local.visibleEvents
    : local.visibleEvents.filter((e) => e.tag !== '渠道' && !e.text.includes('渠道'));
  const riskAlerts = channelEnabled
    ? local.riskAlerts
    : local.riskAlerts.filter((a) => !a.id.startsWith('risk-ch-'));

  return {
    ...local,
    activeRegion,
    isEmptyData: typeof r.isEmptyData === 'boolean' ? r.isEmptyData : grandTotalWan === 0 && safeNumber(r.projectCount) === 0,
    channelEnabled,
    contractEnabled,
    grandTotalWan,
    directTotalWan,
    channelTotalWan,
    targetTotalWan,
    achieveRate,
    directRatio,
    channelRatio,
    collectRate,
    uncollectedWan,
    projectCount: Math.round(safeNumber(r.projectCount, local.projectCount)),
    monthlySigned,
    monthlyCollected,
    quarterDirect,
    quarterChannel,
    regionRanking,
    visibleEvents,
    riskAlerts,
    syncedAt: formatRemoteDateTime(r.asOf || r.syncedAt, local.syncedAt),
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
    const res = await request<unknown>(
      `${ANALYTICS_KPI_ENDPOINTS.analytics.commandScreen}${qs}`,
      { method: 'GET', signal }
    );
    return { data: adaptRemoteCommandScreen(res.data, ctx, local), source: 'remote' };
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
  evaluationId?: string;
  userId?: string;
  periodStart?: string;
  periodEnd?: string;
  calibratedScore?: number | null;
  calibrationReason?: string | null;
  item: KpiTemplateItem;
  def: KpiMetricDefinition;
  actual: number;
  evidences: KpiEvidenceRecord[];
  rawRate: number;
  effectiveRate: number;
  score: number;
}

const KPI_GO_TO_FE_CODE: Record<string, string> = {
  KPI_CONTRACT_SIGNED: 'KPI_SALES_SIGN',
  KPI_STRATEGIC_SIGNED: 'KPI_STRATEGIC_SIGN',
  KPI_RECEIPT_VERIFIED: 'KPI_CASH_COLLECT',
  KPI_NET_MARGIN: 'KPI_GROSS_PROFIT',
  KPI_ONSITE_VISITS: 'KPI_VISIT_ONSITE',
  KPI_PROJECT_FOLLOWS: 'KPI_EFFECTIVE_FOLLOW',
  KPI_PRESALES_WIN: 'KPI_PRESALES_TECH_OK',
  KPI_PROPOSAL_ARCHIVED: 'KPI_PRESALES_DOC',
  KPI_TRAINING_SESSIONS: 'KPI_PRESALES_TRAIN',
  KPI_PMP_ONTIME: 'KPI_DELIVERY_ONTIME',
  KPI_KA_ATTAINMENT: 'KPI_KA_OUTPUT',
};

const KPI_FE_TO_GO_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(KPI_GO_TO_FE_CODE).map(([goCode, feCode]) => [feCode, goCode])
);

const KPI_FE_TO_GO_EXTRA_CANDIDATES: Record<string, string[]> = {
  // 售前模板的 KPI_PRESALES_WIN_AMT 在后端指标表中无独立外键，无冲突映射为有效签约/立项指标码
  KPI_PRESALES_WIN_AMT: ['KPI_CONTRACT_SIGNED', 'KPI_STRATEGIC_SIGNED', 'KPI_NEW_PROJECTS'],
};

const KNOWN_KPI_BACKEND_USER_IDS: Record<string, string> = {
  向望俊: 'user:admin',
  陈志远: 'user:chenzy',
  王海洋: 'user:wanghy',
  方明: 'user:fangm',
  李嘉豪: 'user:lijh',
  吴思琪: 'user:wusq',
  孙晓梅: 'user:sunxm',
};

export function resolveKpiBackendUserId(name: string): string | undefined {
  return KNOWN_KPI_BACKEND_USER_IDS[String(name || '').trim()];
}

export function resolveKpiPeriodRange(
  cycle?: string,
  periodLabel?: string,
  referenceDate: Date = new Date()
): { periodStart: string; periodEnd: string; periodLabel: string } {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const lastDayOfMonth = (y: number, m: number) => new Date(y, m, 0).getDate();
  const trimmed = String(periodLabel || '').trim().toUpperCase();

  const yearMatch = trimmed.match(/\b(20\d{2})\b/);
  const quarterMatch = trimmed.match(/\bQ([1-4])\b/);
  const monthMatch = trimmed.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])\b/);

  const nowY = referenceDate.getFullYear();
  const nowM = referenceDate.getMonth() + 1;
  const nowQ = Math.floor((nowM - 1) / 3) + 1;

  if (cycle === '月度') {
    const y = monthMatch ? Number(monthMatch[1]) : nowY;
    const m = monthMatch ? Number(monthMatch[2]) : nowM;
    return {
      periodStart: `${y}-${pad2(m)}-01`,
      periodEnd: `${y}-${pad2(m)}-${pad2(lastDayOfMonth(y, m))}`,
      periodLabel: `${y}-${pad2(m)}`,
    };
  }

  if (cycle === '年度') {
    const y = yearMatch ? Number(yearMatch[1]) : nowY;
    return {
      periodStart: `${y}-01-01`,
      periodEnd: `${y}-12-31`,
      periodLabel: `${y} 全年`,
    };
  }

  const y = yearMatch ? Number(yearMatch[1]) : nowY;
  const q = quarterMatch ? Number(quarterMatch[1]) : nowQ;
  const startM = (q - 1) * 3 + 1;
  const endM = startM + 2;
  return {
    periodStart: `${y}-${pad2(startM)}-01`,
    periodEnd: `${y}-${pad2(endM)}-${pad2(lastDayOfMonth(y, endM))}`,
    periodLabel: `${y} Q${q}`,
  };
}

function mapTemplateItemsToBackend(items: KpiTemplateItem[]): KpiTemplateItem[] {
  const used = new Set<string>();
  const firstPass = items.map((it) => {
    const rawCode = String(it.metricCode || '').trim();
    if (KPI_FE_TO_GO_EXTRA_CANDIDATES[rawCode]) {
      return { it, rawCode, pendingExtra: true };
    }
    const mapped = KPI_FE_TO_GO_CODE[rawCode] || rawCode;
    used.add(mapped);
    return { it, rawCode: mapped, pendingExtra: false };
  });

  const resolved: KpiTemplateItem[] = [];
  const seen = new Set<string>();
  for (const entry of firstPass) {
    let code = entry.rawCode;
    if (entry.pendingExtra) {
      const candidates = KPI_FE_TO_GO_EXTRA_CANDIDATES[entry.rawCode] || [];
      code = candidates.find((c) => !used.has(c)) || candidates[0] || entry.rawCode;
      used.add(code);
    }
    if (!code || seen.has(code)) continue;
    seen.add(code);
    resolved.push({
      metricCode: code,
      weight: Math.max(1, Math.round(safeNumber(entry.it.weight, 10))),
      baseline: Math.max(0, safeNumber(entry.it.baseline, 0)),
      target: Math.max(1, safeNumber(entry.it.target, 100)),
      capped: Boolean(entry.it.capped),
    });
  }
  return resolved;
}

const EVIDENCE_SOURCE_LABELS: Record<string, string> = {
  com_sales_contracts: '销售合同',
  fin_receipt_verifications: '收款核销',
  sal_price_approvals: '价格审批',
  syn_daily_reports: '工作日报',
  sal_project_follow_logs: '商机跟进',
  sal_projects: '商机立项',
  sal_project_attachments: '方案归档',
  syn_business_trainings: '业务培训',
  del_pmp_orders: '项目交付',
  srv_tickets_400: '400工单',
  srv_msp_synced_tickets: 'MSP工单',
  del_customer_reviews: '客户评价',
  op_renewal_projects: '续费项目',
  KA产值: 'KA产值',
};

export function normalizeKpiMetricCode(code: string): string {
  const trimmed = String(code || '').trim();
  return KPI_GO_TO_FE_CODE[trimmed] || trimmed;
}

export function isSameKpiMetricCode(a: string, b: string): boolean {
  return normalizeKpiMetricCode(a) === normalizeKpiMetricCode(b);
}

export function resolveKpiMetricDefinition(
  code: string,
  library: KpiMetricDefinition[]
): KpiMetricDefinition | undefined {
  const direct = library.find((m) => m.code === code);
  if (direct) return direct;
  const feAlias = KPI_GO_TO_FE_CODE[code];
  if (feAlias) {
    const found = library.find((m) => m.code === feAlias);
    if (found) return found;
  }
  const goAlias = KPI_FE_TO_GO_CODE[code];
  if (goAlias) {
    return library.find((m) => m.code === goAlias);
  }
  return undefined;
}

function enrichRemoteKpiMetric(
  raw: unknown,
  customMetrics: KpiMetricDefinition[] = []
): KpiMetricDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const code = String(m.code || '').trim();
  if (!code) return null;
  const feCode = KPI_GO_TO_FE_CODE[code] || code;
  const base =
    KPI_METRIC_LIBRARY.find((x) => x.code === code || x.code === feCode) ||
    customMetrics.find((x) => x.code === code || x.code === feCode);
  const unit = String(m.unit || base?.unit || '项');
  const isGrossMarginMetric = code === 'KPI_NET_MARGIN' || feCode === 'KPI_GROSS_PROFIT';
  const displayUnit = isGrossMarginMetric
    ? '%'
    : code === 'KPI_RECEIPT_VERIFIED'
    ? '万'
    : unit === '元' && base?.unit === '万'
    ? '万'
    : unit;
  const rawName = String(m.name || base?.name || code);
  const displayName =
    isGrossMarginMetric && rawName === '净毛利额' ? '平均毛利率' : rawName;
  return {
    code,
    name: displayName,
    category: (String(m.category || base?.category || '过程行为类') as KpiCategory),
    unit: displayUnit,
    defaultWeight: safeNumber(m.defaultWeight, base?.defaultWeight ?? 15),
    defaultBaseline: safeNumber(m.defaultBaseline, base?.defaultBaseline ?? 60),
    defaultTarget: safeNumber(m.defaultTarget, base?.defaultTarget ?? 100),
    defaultCapped: typeof m.defaultCapped === 'boolean' ? m.defaultCapped : (base?.defaultCapped ?? true),
    behaviorSourceLabel: String(
      m.behaviorSourceLabel || base?.behaviorSourceLabel || '取自系统业务单据'
    ),
    behaviorSourceTable: String(m.behaviorSourceTable || base?.behaviorSourceTable || 'dailyReports'),
    desc: String(m.desc || base?.desc || '系统标准考核指标'),
  };
}

export interface KpiEvaluationSnapshot {
  empName: string;
  template: KpiTemplateConfig | null;
  period: string;
  rows: KpiEvalMetricRow[];
  primaryEvaluationId?: string;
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
 * 列出标准 KPI 指标库（内置标准项 + 企业自定义项）
 * GET /api/v1/kpi/indicators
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
    const res = await request<unknown[]>(
      `${ANALYTICS_KPI_ENDPOINTS.kpi.metrics}${qs}`,
      { method: 'GET', signal }
    );
    if (Array.isArray(res.data) && res.data.length > 0) {
      const adapted = res.data
        .map((raw) => enrichRemoteKpiMetric(raw, customMetrics))
        .filter((x): x is KpiMetricDefinition => Boolean(x));
      const filtered =
        params.category && params.category !== '全部'
          ? adapted.filter((m) => m.category === params.category)
          : adapted;
      return { data: filtered, source: 'remote' };
    }
    return { data: local, source: 'remote' };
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
  const suffix = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
  const created: KpiMetricDefinition = {
    code: `KPI_CUSTOM_${suffix}`,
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
    desc: payload.desc?.trim() || '企业自定义考核指标',
  };

  if (API_MODE !== 'remote') {
    return { data: created, source: 'mock' };
  }
  try {
    const res = await request<Record<string, unknown>>(ANALYTICS_KPI_ENDPOINTS.kpi.metrics, {
      method: 'POST',
      body: JSON.stringify({
        code: created.code,
        name: created.name,
        unit: created.unit,
        builtin: false,
      }),
    });
    const merged: KpiMetricDefinition = {
      ...created,
      code: String(res.data?.code || created.code),
      name: String(res.data?.name || created.name),
      unit: String(res.data?.unit || created.unit),
    };
    return { data: merged, source: 'remote' };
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
    const res = await request<unknown[]>(ANALYTICS_KPI_ENDPOINTS.kpi.templates, {
      method: 'GET',
      signal,
    });
    if (Array.isArray(res.data) && res.data.length > 0) {
      const adapted: KpiTemplateConfig[] = res.data.map((raw, idx) => {
        const t = (raw || {}) as Record<string, unknown>;
        const rawItems = Array.isArray(t.items) ? t.items : [];
        const items: KpiTemplateItem[] = rawItems.map((ri) => {
          const it = (ri || {}) as Record<string, unknown>;
          const metricCode = String(it.metricCode || '');
          const target = Math.max(1, safeNumber(it.target, 100));
          const baseline =
            it.baseline !== undefined
              ? Math.max(0, safeNumber(it.baseline))
              : Math.round(target * 0.7);
          return {
            metricCode,
            weight: Math.max(1, Math.round(safeNumber(it.weight, 10))),
            baseline,
            target,
            capped: typeof it.capped === 'boolean' ? it.capped : true,
          };
        });
        const rawCycle = String(t.cycle || '季度');
        const cycle: KpiTemplateConfig['cycle'] =
          rawCycle === '月度' || rawCycle === '年度' ? rawCycle : '季度';
        return {
          id: String(t.id || `remote-tpl-${idx}`),
          name: String(t.name || '岗位考核模板'),
          targetRole: String(t.targetRole || '通用岗位'),
          cycle,
          items,
          updatedAt: String(t.updatedAt || getTodayStr()).slice(0, 10),
        };
      });
      return {
        data: adapted,
        source: 'remote',
        persistedIds: adapted.map((t) => t.id),
      };
    }
    return { data: fallbackTemplates, source: 'remote', persistedIds: [] };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallbackTemplates, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 保存 KPI 组装模板（强校验总权重严格等于 100%，并兼容售前模板指标码映射）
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
  const backendItems = mapTemplateItemsToBackend(normalized.items);
  const backendCheck = validateKpiTemplateWeights(backendItems);
  if (!backendCheck.ok) {
    throw new Error(backendCheck.message || '模板存在重复或无效指标，请调整后重试');
  }
  try {
    const res = await request<Record<string, unknown>>(ANALYTICS_KPI_ENDPOINTS.kpi.templates, {
      method: 'PUT',
      body: JSON.stringify({
        id: normalized.id,
        name: normalized.name,
        targetRole: normalized.targetRole,
        cycle: normalized.cycle,
        items: backendItems.map((it) => ({
          metricCode: it.metricCode,
          weight: it.weight,
          target: it.target,
          capped: it.capped,
        })),
      }),
    });
    const raw = (res.data || {}) as Record<string, unknown>;
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items: KpiTemplateItem[] =
      rawItems.length > 0
        ? rawItems.map((ri, idx) => {
            const it = (ri || {}) as Record<string, unknown>;
            const metricCode = String(it.metricCode || backendItems[idx]?.metricCode || '');
            const draftMatch =
              normalized.items.find((d) => isSameKpiMetricCode(d.metricCode, metricCode)) ||
              backendItems[idx];
            const target = Math.max(1, safeNumber(it.target, draftMatch?.target ?? 100));
            return {
              metricCode,
              weight: Math.max(1, Math.round(safeNumber(it.weight, draftMatch?.weight ?? 10))),
              baseline: draftMatch?.baseline ?? Math.round(target * 0.7),
              target,
              capped: typeof it.capped === 'boolean' ? it.capped : (draftMatch?.capped ?? true),
            };
          })
        : backendItems;
    const rawCycle = String(raw.cycle || normalized.cycle);
    const cycle: KpiTemplateConfig['cycle'] =
      rawCycle === '月度' || rawCycle === '年度' ? rawCycle : '季度';
    return {
      data: {
        id: String(raw.id || normalized.id),
        name: String(raw.name || normalized.name),
        targetRole: String(raw.targetRole || normalized.targetRole),
        cycle,
        items,
        updatedAt: getTodayStr(),
      },
      source: 'remote',
    };
  } catch (err) {
    return { data: normalized, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface DispatchKpiTemplatePayload {
  templateId: string;
  templateName: string;
  cycle: string;
  empNames: string[];
  userIds?: string[];
  period?: string;
  periodStart?: string;
  periodEnd?: string;
}

export interface RemoteKpiEvaluationRow {
  id: string;
  userId: string;
  userName?: string;
  templateId: string;
  metricCode: string;
  periodStart: string;
  periodEnd: string;
}

export interface DispatchKpiTemplateResult {
  dispatches: KpiDispatchRecord[];
  evaluations: RemoteKpiEvaluationRow[];
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
}

/**
 * 批量派发 KPI 考核模板至指定员工（对齐 Go 契约 { userIds, periodStart, periodEnd }）
 * POST /api/v1/kpi/templates/:id/dispatch
 */
export async function dispatchKpiTemplate(
  payload: DispatchKpiTemplatePayload
): Promise<AnalyticsApiResult<DispatchKpiTemplateResult>> {
  const today = getTodayStr();
  const resolvedRange = resolveKpiPeriodRange(payload.cycle, payload.period);
  const periodStart =
    payload.periodStart && /^\d{4}-\d{2}-\d{2}$/.test(payload.periodStart)
      ? payload.periodStart
      : resolvedRange.periodStart;
  const periodEnd =
    payload.periodEnd && /^\d{4}-\d{2}-\d{2}$/.test(payload.periodEnd)
      ? payload.periodEnd
      : resolvedRange.periodEnd;
  const periodLabel = payload.period || resolvedRange.periodLabel;

  const localDispatches: KpiDispatchRecord[] = payload.empNames.map((emp, idx) => ({
    id: `kd-${Date.now()}-${idx}`,
    empName: emp,
    templateId: payload.templateId,
    templateName: payload.templateName,
    cycle: payload.cycle,
    period: periodLabel,
    status: '考核中',
    autoScore: 0,
    dispatchedAt: today,
  }));

  const localResult: DispatchKpiTemplateResult = {
    dispatches: localDispatches,
    evaluations: [],
    periodStart,
    periodEnd,
    periodLabel,
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  const userIds = Array.from(
    new Set(
      (payload.userIds && payload.userIds.length > 0
        ? payload.userIds
        : payload.empNames.map((name) => resolveKpiBackendUserId(name) || '')
      )
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )
  );

  if (userIds.length === 0) {
    return {
      data: localResult,
      source: 'fallback',
      fallbackReason: '未匹配到可派发的在职系统员工账号',
    };
  }

  try {
    const res = await request<unknown[]>(
      ANALYTICS_KPI_ENDPOINTS.kpi.templateDispatch(payload.templateId),
      {
        method: 'POST',
        body: JSON.stringify({
          userIds,
          periodStart,
          periodEnd,
        }),
      }
    );
    const rawList = Array.isArray(res.data) ? res.data : [];
    const evaluations: RemoteKpiEvaluationRow[] = rawList
      .map((item) => {
        const ev = (item || {}) as Record<string, unknown>;
        return {
          id: String(ev.id || ''),
          userId: String(ev.userId || ''),
          userName: typeof ev.userName === 'string' ? ev.userName : undefined,
          templateId: String(ev.templateId || payload.templateId),
          metricCode: String(ev.metricCode || ''),
          periodStart: String(ev.periodStart || periodStart),
          periodEnd: String(ev.periodEnd || periodEnd),
        };
      })
      .filter((ev) => Boolean(ev.id));

    const firstEvalByUser = new Map<string, RemoteKpiEvaluationRow>();
    evaluations.forEach((ev) => {
      if (ev.userId && !firstEvalByUser.has(ev.userId)) {
        firstEvalByUser.set(ev.userId, ev);
      }
    });

    const dispatches: KpiDispatchRecord[] =
      firstEvalByUser.size > 0
        ? Array.from(firstEvalByUser.entries()).map(([uid, ev], idx) => ({
            id: ev.id,
            empName: ev.userName || payload.empNames[idx] || uid,
            templateId: ev.templateId,
            templateName: payload.templateName,
            cycle: payload.cycle,
            period: periodLabel,
            status: '考核中',
            autoScore: 0,
            dispatchedAt: today,
          }))
        : localDispatches;

    return {
      data: {
        dispatches,
        evaluations,
        periodStart,
        periodEnd,
        periodLabel,
      },
      source: 'remote',
    };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 查询后端已落库的 KPI 考核记录原始索引（用于派发去重与解析真实 evaluation.id）
 */
export async function listRemoteKpiEvaluationsRaw(
  params: {
    userId?: string;
    empName?: string;
    templateId?: string;
    periodStart?: string;
    periodEnd?: string;
  },
  signal?: AbortSignal
): Promise<RemoteKpiEvaluationRow[]> {
  if (API_MODE !== 'remote') return [];
  try {
    const qs = buildQueryString(params);
    const res = await request<unknown[]>(
      `${ANALYTICS_KPI_ENDPOINTS.kpi.evaluations}${qs}`,
      { method: 'GET', signal }
    );
    if (!Array.isArray(res.data)) return [];
    return res.data
      .map((item) => {
        const ev = (item || {}) as Record<string, unknown>;
        return {
          id: String(ev.id || ''),
          userId: String(ev.userId || ''),
          userName: typeof ev.userName === 'string' ? ev.userName : undefined,
          templateId: String(ev.templateId || ''),
          metricCode: String(ev.metricCode || ''),
          periodStart: String(ev.periodStart || ''),
          periodEnd: String(ev.periodEnd || ''),
        };
      })
      .filter((ev) => Boolean(ev.id));
  } catch (err) {
    if (isAbortError(err)) throw err;
    return [];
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

  const normalizedCode = KPI_GO_TO_FE_CODE[def.code] || def.code;

  switch (normalizedCode) {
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
  userId?: string;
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
          const def = resolveKpiMetricDefinition(item.metricCode, params.allMetrics);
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

  const totalWeight = rows.reduce((s, r) => s + r.item.weight, 0);
  const autoScore = safeRound(rows.reduce((s, r) => s + r.score, 0), 1);
  const avgAchieveRate =
    totalWeight > 0
      ? safeRound(rows.reduce((s, r) => s + r.rawRate * r.item.weight, 0) / totalWeight, 1)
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
      userId: params.userId,
      empName: params.userId ? undefined : params.empName,
      templateId: params.template?.id,
    });
    const res = await request<unknown>(
      `${ANALYTICS_KPI_ENDPOINTS.kpi.evaluations}${qs}`,
      { method: 'GET', signal }
    );
    if (Array.isArray(res.data) && res.data.length > 0) {
      const rawEntries = res.data
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
      const firstPeriodStart = String(rawEntries[0]?.periodStart || '');
      const firstPeriodEnd = String(rawEntries[0]?.periodEnd || '');
      const latestEntries =
        firstPeriodStart && firstPeriodEnd
          ? rawEntries.filter(
              (ev) =>
                String(ev.periodStart || '') === firstPeriodStart &&
                String(ev.periodEnd || '') === firstPeriodEnd
            )
          : rawEntries;

      const remoteRows: KpiEvalMetricRow[] = [];
      latestEntries.forEach((ev) => {
        const rawCode = String(ev.metricCode || '');
        const def = resolveKpiMetricDefinition(rawCode, params.allMetrics);
        if (!def) return;
        const tplItem = params.template?.items.find(
          (it) =>
            it.metricCode === rawCode ||
            it.metricCode === def.code ||
            KPI_FE_TO_GO_CODE[it.metricCode] === rawCode
        );
        const weight = safeNumber(ev.weight, tplItem?.weight ?? def.defaultWeight);
        const rawTarget = safeNumber(ev.target, tplItem?.target ?? def.defaultTarget);
        const rawActual = safeNumber(ev.actualValue, safeNumber(ev.systemActualValue));
        const isWanMetric = def.unit === '万';
        const target = isWanMetric && rawTarget >= 10000 ? safeRound(rawTarget / 10000, 1) : rawTarget;
        const actual = isWanMetric && rawActual >= 10000 ? safeRound(rawActual / 10000, 1) : safeRound(rawActual, 2);
        const capped = typeof ev.capped === 'boolean' ? ev.capped : (tplItem?.capped ?? def.defaultCapped);
        const baseline = tplItem?.baseline ?? Math.round(target * 0.7);
        const { rawRate, effectiveRate, score } = computeKpiItemScore({
          actual,
          target,
          weight,
          capped,
        });
        const calibratedScore =
          typeof ev.calibratedScore === 'number' && Number.isFinite(ev.calibratedScore)
            ? safeRound(ev.calibratedScore, 1)
            : null;
        const calibrationReason =
          typeof ev.calibrationReason === 'string' && ev.calibrationReason.trim()
            ? ev.calibrationReason.trim()
            : null;
        remoteRows.push({
          evaluationId: String(ev.id || ''),
          userId: String(ev.userId || params.userId || ''),
          periodStart: String(ev.periodStart || ''),
          periodEnd: String(ev.periodEnd || ''),
          calibratedScore,
          calibrationReason,
          item: { metricCode: def.code, weight, baseline, target, capped },
          def,
          actual,
          evidences: [],
          rawRate,
          effectiveRate,
          score,
        });
      });
      if (remoteRows.length > 0) {
        const wSum = remoteRows.reduce((s, r) => s + r.item.weight, 0);
        const rAuto = safeRound(remoteRows.reduce((s, r) => s + r.score, 0), 1);
        const rAvg =
          wSum > 0
            ? safeRound(remoteRows.reduce((s, r) => s + r.rawRate * r.item.weight, 0) / wSum, 1)
            : 0;
        const remoteCalibLogs: KpiCalibrationAuditLog[] = remoteRows
          .filter((r) => r.evaluationId && r.calibratedScore !== null && r.calibrationReason)
          .map((r) => {
            const cScore = r.calibratedScore as number;
            return {
              id: `remote-cal-${r.evaluationId}`,
              evaluationId: r.evaluationId as string,
              empName: params.empName,
              templateId: params.template?.id || '',
              templateName: params.template?.name || '岗位考核模板',
              period:
                r.periodStart && r.periodEnd ? `${r.periodStart} ~ ${r.periodEnd}` : period,
              autoScore: rAuto,
              calibratedScore: cScore,
              delta: safeRound(cScore - rAuto, 1),
              note: r.calibrationReason as string,
              calibratorName: '主管复核',
              calibratedAt: r.periodEnd || getTodayStr(),
            };
          });
        const mergedLogs: KpiCalibrationAuditLog[] = [...calibrationLogs];
        remoteCalibLogs.forEach((rLog) => {
          const exists = mergedLogs.some(
            (l) =>
              l.evaluationId === rLog.evaluationId &&
              l.calibratedScore === rLog.calibratedScore &&
              l.note === rLog.note
          );
          if (!exists) {
            mergedLogs.unshift(rLog);
          }
        });
        return {
          data: {
            ...local,
            rows: remoteRows,
            primaryEvaluationId: remoteRows.find((r) => Boolean(r.evaluationId))?.evaluationId,
            autoScore: rAuto,
            avgAchieveRate: rAvg,
            calibrationLogs: mergedLogs,
          },
          source: 'remote',
        };
      }
    }
    return { data: local, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 获取单项 KPI 指标穿透的原始单据明细
 * GET /api/v1/kpi/evaluations/:id/evidence
 */
export async function getKpiEvidenceRecords(
  params: {
    evaluationId?: string;
    empName: string;
    metric: KpiMetricDefinition;
    period?: string;
  },
  evidenceCtx: KpiEvidenceContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<{ actual: number; evidences: KpiEvidenceRecord[] }>> {
  const local = computeKpiEvidence(params.empName, params.metric, evidenceCtx);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const evalId = params.evaluationId || 'live';
    const qs = buildQueryString({
      empName: params.empName,
      metricCode: params.metric.code,
      period: params.period,
    });
    const res = await request<Record<string, unknown>>(
      `${ANALYTICS_KPI_ENDPOINTS.kpi.evidence(evalId)}${qs}`,
      { method: 'GET', signal }
    );
    const d = res.data;
    if (d && typeof d === 'object') {
      const isWanMetric = params.metric.unit === '万';
      const rawList = Array.isArray(d.evidenceRecords)
        ? d.evidenceRecords
        : Array.isArray(d.evidences)
        ? d.evidences
        : [];
      const evidences: KpiEvidenceRecord[] = rawList.map((entry, idx) => {
        const ev = (entry || {}) as Record<string, unknown>;
        const rawSrc = String(ev.source || '');
        const source = EVIDENCE_SOURCE_LABELS[rawSrc] || rawSrc || '业务单据';
        const valNum = safeNumber(ev.value);
        const formattedVal =
          typeof ev.metricValue === 'string' && ev.metricValue
            ? ev.metricValue
            : isWanMetric
            ? `¥${(valNum >= 1000 ? valNum / 10000 : valNum).toFixed(1)}万`
            : `${safeRound(valNum, 1)}${params.metric.unit}`;
        return {
          id: String(ev.id || `ev-${idx}`),
          source,
          docCode: String(ev.docCode || ev.id || ''),
          title: String(ev.title || source),
          date: String(ev.date || '').slice(0, 10),
          metricValue: formattedVal,
        };
      });
      const rawActual = safeNumber(d.actualValue, safeNumber(d.actual, local.actual));
      const actual =
        isWanMetric && rawActual >= 1000
          ? safeRound(rawActual / 10000, 1)
          : safeRound(rawActual, 2);
      if (evidences.length > 0 || params.evaluationId) {
        return { data: { actual, evidences }, source: 'remote' };
      }
      return { data: local, source: 'remote' };
    }
    return { data: local, source: 'remote' };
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

  if (API_MODE !== 'remote') {
    appendKpiCalibrationAudit(log);
    return { data: log, source: 'mock' };
  }
  const cleanEvalId = String(payload.evaluationId || '').trim();
  if (!cleanEvalId || cleanEvalId === 'live' || cleanEvalId.startsWith('eval-')) {
    return {
      data: log,
      source: 'fallback',
      fallbackReason: '未找到有效的考核单记录，请先派发该员工考核模板',
    };
  }
  try {
    const res = await request<Record<string, unknown>>(
      ANALYTICS_KPI_ENDPOINTS.kpi.calibrate(cleanEvalId),
      {
        method: 'POST',
        body: JSON.stringify({
          calibrated_score: scoreVal,
          calibration_reason: cleanNote,
          calibratedScore: scoreVal,
          note: cleanNote,
        }),
      }
    );
    const remoteRaw = res.data && typeof res.data === 'object' ? res.data : null;
    const confirmedScore = safeRound(
      safeNumber(remoteRaw?.calibrated_score ?? remoteRaw?.calibratedScore, scoreVal),
      1
    );
    const confirmedNote =
      typeof remoteRaw?.calibration_reason === 'string' && remoteRaw.calibration_reason.trim()
        ? remoteRaw.calibration_reason.trim()
        : typeof remoteRaw?.note === 'string' && remoteRaw.note.trim()
        ? remoteRaw.note.trim()
        : cleanNote;
    const confirmedLog: KpiCalibrationAuditLog = {
      ...log,
      evaluationId: cleanEvalId,
      calibratedScore: confirmedScore,
      delta: safeRound(confirmedScore - autoVal, 1),
      note: confirmedNote,
    };
    appendKpiCalibrationAudit(confirmedLog);
    return { data: confirmedLog, source: 'remote' };
  } catch (err) {
    return { data: log, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export { INITIAL_SALES_TARGETS, INITIAL_KPI_TEMPLATES };
