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
    salesById: (id: string) => `/targets/sales/${encodeURIComponent(id)}`,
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
    metricByCode: (code: string) => `/kpi/indicators/${encodeURIComponent(code)}`,
    templates: '/kpi/templates',
    templateById: (id: string) => `/kpi/templates/${encodeURIComponent(id)}`,
    templateDispatch: (templateId: string) => `/kpi/templates/${encodeURIComponent(templateId)}/dispatch`,
    evaluations: '/kpi/evaluations',
    evidence: (evaluationId: string) => `/kpi/evaluations/${encodeURIComponent(evaluationId)}/evidence`,
    calibrate: (evaluationId: string) => `/kpi/evaluations/${encodeURIComponent(evaluationId)}/calibrate`,
  },
  rules: {
    kpi: '/rules/public/kpi',
    vendors: '/rules/public/vendors',
  },
} as const;

export interface KpiGradeBand {
  grade: string;
  minScore: number;
  color: string;
}

export interface KpiRuleSet {
  maxUncappedRatePct: number;
  coverageAlertMultiplier: number;
  enforceBaselineFloor: boolean;
  gradeBands: KpiGradeBand[];
}

export const DEFAULT_KPI_RULE_SET: KpiRuleSet = {
  maxUncappedRatePct: 130,
  coverageAlertMultiplier: COVERAGE_ALERT_THRESHOLD,
  enforceBaselineFloor: false,
  gradeBands: [
    { grade: 'S', minScore: 100, color: '#0F8A5F' },
    { grade: 'A', minScore: 90, color: '#2356D8' },
    { grade: 'B+', minScore: 80, color: '#4338CA' },
    { grade: 'B', minScore: 70, color: '#D97706' },
    { grade: 'C', minScore: 0, color: '#DC2626' },
  ],
};

export interface KpiMetricDefinitionWithMeta extends KpiMetricDefinition {
  builtin?: boolean;
}

export function isBuiltinKpiMetric(metric: KpiMetricDefinition): boolean {
  const meta = metric as KpiMetricDefinitionWithMeta;
  if (typeof meta.builtin === 'boolean') return meta.builtin;
  return KPI_METRIC_LIBRARY.some((m) => isSameKpiMetricCode(m.code, metric.code));
}

export function resolveKpiScoreGrade(
  score: number,
  bands: KpiGradeBand[] = DEFAULT_KPI_RULE_SET.gradeBands
): KpiGradeBand {
  const sorted = [...(bands.length ? bands : DEFAULT_KPI_RULE_SET.gradeBands)].sort(
    (a, b) => b.minScore - a.minScore
  );
  const val = Number.isFinite(score) ? score : 0;
  return sorted.find((b) => val >= b.minScore) || sorted[sorted.length - 1];
}

function normalizeKpiRuleSetPayload(raw: unknown): KpiRuleSet {
  if (!raw || typeof raw !== 'object') return DEFAULT_KPI_RULE_SET;
  const r = raw as Partial<KpiRuleSet>;
  const gradeBands: KpiGradeBand[] =
    Array.isArray(r.gradeBands) && r.gradeBands.length > 0
      ? r.gradeBands
          .map((b) => ({
            grade: String(b.grade || 'B').trim() || 'B',
            minScore: Math.max(0, safeNumber(b.minScore, 0)),
            color: typeof b.color === 'string' && b.color.trim() ? b.color.trim() : '#2356D8',
          }))
          .sort((a, b) => b.minScore - a.minScore)
      : DEFAULT_KPI_RULE_SET.gradeBands;
  return {
    maxUncappedRatePct: Math.max(100, safeNumber(r.maxUncappedRatePct, DEFAULT_KPI_RULE_SET.maxUncappedRatePct)),
    coverageAlertMultiplier: Math.max(
      0.5,
      safeNumber(r.coverageAlertMultiplier, DEFAULT_KPI_RULE_SET.coverageAlertMultiplier)
    ),
    enforceBaselineFloor: Boolean(r.enforceBaselineFloor),
    gradeBands,
  };
}

/**
 * 读取公开 KPI 考核规则（不封顶上限、必签覆盖预警线、评分等级区间）
 * GET /api/v1/rules/public/kpi
 */
export async function getPublicKpiRules(
  signal?: AbortSignal
): Promise<AnalyticsApiResult<KpiRuleSet>> {
  if (API_MODE !== 'remote') {
    try {
      const raw = localStorage.getItem('zhonganoa_kpi_rules_v1');
      if (raw) {
        return { data: normalizeKpiRuleSetPayload(JSON.parse(raw)), source: 'mock' };
      }
    } catch {
      // 忽略本地读取异常
    }
    return { data: DEFAULT_KPI_RULE_SET, source: 'mock' };
  }
  try {
    const res = await request<KpiRuleSet>(ANALYTICS_KPI_ENDPOINTS.rules.kpi, {
      method: 'GET',
      signal,
    });
    return { data: normalizeKpiRuleSetPayload(res.data), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return {
      data: DEFAULT_KPI_RULE_SET,
      source: 'fallback',
      fallbackReason: getErrMessage(err),
    };
  }
}

/**
 * 读取已启用的原厂品牌名称列表（兼容回退默认品牌列表）
 * GET /api/v1/rules/public/vendors
 */
export async function listPublicVendorNames(
  fallbackBrands: string[],
  signal?: AbortSignal
): Promise<string[]> {
  if (API_MODE !== 'remote') {
    return fallbackBrands;
  }
  try {
    const res = await request<
      Array<{ displayName?: string; vendorCode?: string; enabled?: boolean; sortOrder?: number }>
    >(ANALYTICS_KPI_ENDPOINTS.rules.vendors, { method: 'GET', signal });
    if (Array.isArray(res.data) && res.data.length > 0) {
      const names = res.data
        .filter((v) => v && v.enabled !== false && (v.displayName || v.vendorCode))
        .sort((a, b) => safeNumber(a.sortOrder, 999) - safeNumber(b.sortOrder, 999))
        .map((v) => String(v.displayName || v.vendorCode || '').trim())
        .filter(Boolean);
      if (names.length > 0) return Array.from(new Set(names));
    }
  } catch {
    // 回退默认品牌列表
  }
  return fallbackBrands;
}

export type ApiSourceMode = 'remote' | 'mock' | 'fallback';

export interface AnalyticsApiResult<T> {
  data: T;
  source: ApiSourceMode;
  fallbackReason?: string;
  forbidden?: boolean;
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
  month?: number;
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
  coverageThreshold?: number;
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

// 1 万元 = 1,000,000 分。先按分求和，展示时再格式化。
export function sumWan<T>(rows: readonly T[], amount: (row: T) => number): number {
  return rows.reduce((sum, row) => sum + Math.round(amount(row) * 1e6), 0) / 1e6;
}

function coverageAlert(gap: number, mustWin: number, threshold = COVERAGE_ALERT_THRESHOLD): boolean {
  return gap > 0 && Math.round(mustWin * 1e6) < Math.round(gap * 1e6) * threshold;
}

function inSalesPeriod(date: string, year: number, period: SalesTargetPeriod, month: number): boolean {
  if (!date?.startsWith(year + '-')) return false;
  const m = Number(date.slice(5, 7));
  return period === 'YEAR' || (period === 'MONTH' ? month === m : period === 'Q' + Math.ceil(m / 3));
}

export function resolvePeriodFactor(period: SalesTargetPeriod, ratios: QuarterRatioConfig, month = new Date().getMonth() + 1): number {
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
      return [safeRatios.q1, safeRatios.q2, safeRatios.q3, safeRatios.q4][Math.floor((month - 1) / 3)] / 300;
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
  const periodFactor = resolvePeriodFactor(period, ctx.quarterRatios, params.month);
  const deptFilter = params.dept || '全部部门';
  const kw = (params.keyword || '').trim().toLowerCase();
  const useContracts = ctx.contractModuleEnabled !== false;

  const deptOptions = ['全部部门', ...Array.from(new Set(ctx.salesTargets.map((t) => t.dept)))];

  const rows: SalesTargetSandboxRow[] = ctx.salesTargets
    .filter((t) => {
      if (params.year && params.year !== t.year) return false;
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
      const month = params.month ?? new Date().getMonth() + 1;
      const inPeriod = (date: string) => inSalesPeriod(date, t.year, period, month);
      const renewTargetWan = safeRound(safeNumber(t.renewTargetWan) * periodFactor, 6);
      const totalTargetWan = safeRound((safeNumber(t.productTargetWan) + safeNumber(t.strategicTargetWan)
        + safeNumber(t.renewTargetWan)) * periodFactor, 6);
      const productTargetWan = safeRound(totalTargetWan - renewTargetWan, 6);
      const signedWan = useContracts ? sumWan(ctx.salesContracts.filter((sc) =>
        sc.owner === t.owner && inPeriod(sc.date) &&
        ['已签约', '已生效', '履约中', '进行中', '已完成'].includes(sc.status)
      ), sc => safeNumber(sc.amount) / 10000) : 0;
      const gapWan = safeRound(Math.max(0, totalTargetWan - signedWan), 6);

      const activeProjects = ctx.projects.filter(
        (p) => p.salesOwner === t.owner && p.projectStatus === '跟单中' && inPeriod(p.expectedSignDate)
      );
      const pipelineWan = safeRound(
        activeProjects.reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
        6
      );
      const mustWinWan = safeRound(
        activeProjects
          .filter((p) => p.winStatus === '必签')
          .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
        6
      );

      const mustWinCoverage = gapWan > 0 ? safeDivide(mustWinWan, gapWan, 0, 2) : null;
      const pipelineCoverage = gapWan > 0 ? safeDivide(pipelineWan, gapWan, 0, 2) : null;
      const isCoverageAlert = coverageAlert(gapWan, mustWinWan, ctx.coverageThreshold);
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

  const totalTargetWan = sumWan(rows, r => r.totalTargetWan);
  const totalSignedWan = sumWan(rows, r => r.signedWan);
  const totalGapWan = safeRound(Math.max(0, totalTargetWan - totalSignedWan), 6);
  const totalMustWinWan = sumWan(rows, r => r.mustWinWan);
  const totalPipelineWan = sumWan(rows, r => r.pipelineWan);
  const mustWinCoverage = totalGapWan > 0 ? safeDivide(totalMustWinWan, totalGapWan, 0, 2) : null;
  const pipelineCoverage = totalGapWan > 0 ? safeDivide(totalPipelineWan, totalGapWan, 0, 2) : null;
  const isCoverageAlert = coverageAlert(totalGapWan, totalMustWinWan, ctx.coverageThreshold);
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
  const periodFactor = safeNumber(raw.periodFactor, resolvePeriodFactor(period, ctx.quarterRatios, params.month));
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

    const rawProductWan = safeRound(record.productTargetWan * periodFactor, 6);
    const renewTargetWan = safeRound(record.renewTargetWan * periodFactor, 6);
    const rawStrategicWan = safeRound(record.strategicTargetWan * periodFactor, 6);
    const totalTargetWan = safeRound(
      safeNumber(progRaw.totalTargetWan, rawProductWan + renewTargetWan + rawStrategicWan),
      6
    );
    // 后端总目标包含战略产品目标（product + renew + strategic），新签口径涵盖战略新签，确保 新签 + 续费 === 总目标
    const productTargetWan = safeRound(Math.max(0, totalTargetWan - renewTargetWan), 6);
    const signedWan = safeRound(safeNumber(progRaw.signedWan), 6);
    const gapWan = safeRound(safeNumber(progRaw.gapWan, Math.max(0, totalTargetWan - signedWan)), 6);
    const mustWinWan = safeRound(safeNumber(progRaw.mustWinWan), 6);
    const pipelineWan = safeRound(safeNumber(progRaw.pipelineWan), 6);
    const mustWinCoverage =
      gapWan > 0
        ? safeRound(safeNumber(progRaw.mustWinCoverage, safeDivide(mustWinWan, gapWan, 0, 2)), 2)
        : null;
    const pipelineCoverage = gapWan > 0 ? safeDivide(pipelineWan, gapWan, 0, 2) : null;
    const isCoverageAlert =
      ctx.coverageThreshold !== undefined
        ? coverageAlert(gapWan, mustWinWan, ctx.coverageThreshold)
        : typeof progRaw.isCoverageAlert === 'boolean'
        ? progRaw.isCoverageAlert
        : coverageAlert(gapWan, mustWinWan);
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

  const totalTargetWan = sumWan(rows, r => r.totalTargetWan);
  const totalSignedWan = sumWan(rows, r => r.signedWan);
  const totalGapWan = safeRound(Math.max(0, totalTargetWan - totalSignedWan), 6);
  const totalMustWinWan = sumWan(rows, r => r.mustWinWan);
  const totalPipelineWan = sumWan(rows, r => r.pipelineWan);
  const mustWinCoverage = totalGapWan > 0 ? safeDivide(totalMustWinWan, totalGapWan, 0, 2) : null;
  const pipelineCoverage = totalGapWan > 0 ? safeDivide(totalPipelineWan, totalGapWan, 0, 2) : null;
  const isCoverageAlert = coverageAlert(totalGapWan, totalMustWinWan, ctx.coverageThreshold);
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
      month: params.period === 'MONTH' ? params.month : undefined,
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
    6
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

/**
 * 删除销售年度业绩目标
 * DELETE /api/v1/targets/sales/:id
 */
export async function deleteSalesTarget(
  targetId: string
): Promise<AnalyticsApiResult<{ id: string; deleted: boolean }>> {
  const local = { id: targetId, deleted: true };
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    await request<{ id?: string }>(ANALYTICS_KPI_ENDPOINTS.targets.salesById(targetId), {
      method: 'DELETE',
    });
    return { data: local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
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
  coverageThreshold?: number;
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
      6
    );

    const gapWan = safeRound(Math.max(0, annualTargetWan - signedWan), 6);
    const activeProjects = ctx.projects.filter(
      (p) => p.customerName === c.name && p.projectStatus === '跟单中'
    );
    const pipelineWan = safeRound(
      activeProjects.reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
      6
    );
    const mustWinWan = safeRound(
      activeProjects
        .filter((p) => p.winStatus === '必签')
        .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0),
      6
    );
    const mustWinCoverage = gapWan > 0 ? safeDivide(mustWinWan, gapWan, 0, 2) : null;
    const isCoverageAlert = coverageAlert(gapWan, mustWinWan, ctx.coverageThreshold);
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

  const totalTargetWan = sumWan(rows, r => r.annualTargetWan);
  const totalQuarterTargetWan = sumWan(rows, r => r.quarterTargetWan);
  const totalSignedWan = sumWan(rows, r => r.signedWan);
  const totalGapWan = safeRound(Math.max(0, totalTargetWan - totalSignedWan), 6);
  const totalMustWinWan = sumWan(rows, r => r.mustWinWan);
  const totalPipelineWan = sumWan(rows, r => r.pipelineWan);
  const mustWinCoverage = totalGapWan > 0 ? safeDivide(totalMustWinWan, totalGapWan, 0, 2) : null;
  const isCoverageAlert = coverageAlert(totalGapWan, totalMustWinWan, ctx.coverageThreshold);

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
    const annualTargetWan = safeRound(item.annualTarget / 10000, 6);
    const signedWan = safeRound(item.outputAmount / 10000, 6);
    const quarterTargetWan = safeRound(safeNumber(item.quarterTargetWan), 6);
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
    const gapWan = safeRound(Math.max(0, annualTargetWan - signedWan), 6);
    const pipelineWan = safeRound(safeNumber(item.pipelineWan), 6);
    const mustWinWan = safeRound(safeNumber(item.mustWinWan), 6);
    const mustWinCoverage = gapWan > 0 ? safeDivide(mustWinWan, gapWan, 0, 2) : null;
    const isCoverageAlert = coverageAlert(gapWan, mustWinWan, ctx.coverageThreshold);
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

  const totalTargetWan = sumWan(rows, r => r.annualTargetWan);
  const totalQuarterTargetWan = sumWan(rows, r => r.quarterTargetWan);
  const totalSignedWan = sumWan(rows, r => r.signedWan);
  const totalGapWan = safeRound(Math.max(0, totalTargetWan - totalSignedWan), 6);
  const totalMustWinWan = sumWan(rows, r => r.mustWinWan);
  const totalPipelineWan = sumWan(rows, r => r.pipelineWan);
  const mustWinCoverage = totalGapWan > 0 ? safeDivide(totalMustWinWan, totalGapWan, 0, 2) : null;
  const isCoverageAlert = coverageAlert(totalGapWan, totalMustWinWan, ctx.coverageThreshold);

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
    annualTargetWan: Math.max(0, safeRound(safeNumber(payload.annualTargetWan), 6)),
    quarterTargetWan: Math.max(0, safeRound(safeNumber(payload.quarterTargetWan), 6)),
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
 * 删除指定年度的 KA 客户目标
 * DELETE /api/v1/targets/ka-clients/:id?year=YYYY
 */
export async function deleteKaClientTarget(
  customerId: string,
  year: number = new Date().getFullYear()
): Promise<AnalyticsApiResult<{ customerId: string; year: number; deleted: boolean }>> {
  const local = { customerId, year, deleted: true };
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    await request<{ id?: string }>(
      `${ANALYTICS_KPI_ENDPOINTS.targets.kaClientUpsert(customerId)}?year=${encodeURIComponent(String(year))}`,
      { method: 'DELETE' }
    );
    return { data: local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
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
  newWan: number;
  renewWan: number;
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

function isRenewal(sc: HubRow): boolean {
  return sc.code.startsWith('XSHT-XF-') || /续费|续约/.test(sc.title);
}

function finalizeBusinessMatrix(
  nodes: AnalyticsPivotNode[],
  params: BusinessAnalyticsMatrixParams,
  ctx: BusinessAnalyticsMatrixContext,
  multiplier: number
): BusinessAnalyticsMatrixData {
  const isStrategic = params.mode === 'strategicTarget';
  const allCoveredClients = new Set<string>();
  const selected = new Set(params.brandFilter.split(',').filter(name => name && name !== '全部品牌'));

  const rawBrands: AnalyticsBrandSummary[] = BRAND_LABELS.map(({ key, label }) => {
    const target = safeRound(
      nodes.reduce((s, n) => s + safeNumber(n[key]?.t), 0),
      6
    );
    const actual = safeRound(
      nodes.reduce((s, n) => s + safeNumber(n[key]?.a), 0),
      6
    );
    const opp = safeRound(
      ctx.projects
        .filter((p) => {
          if (p.projectStatus !== '跟单中') return false;
          const bk = isStrategic ? resolveStrategicBrandKey(p.brand) : normalizeMatrixBrandKey(p.brand);
          return bk === key;
        })
        .reduce((s, p) => s + safeNumber(p.expectedAmount) / 10000, 0), 6
    );
    const clientSet = new Set<string>();
    let newWan = 0;
    let renewWan = 0;
    ctx.salesContracts
      .filter((sc) => {
        const bk = isStrategic ? resolveStrategicBrandKey(sc.brand) : normalizeMatrixBrandKey(sc.brand);
        return bk === key;
      })
      .forEach((sc) => {
        const amount = safeNumber(sc.amount) / 10000;
        if (isRenewal(sc)) renewWan += amount;
        else newWan += amount;
        if (sc.customer) {
          clientSet.add(sc.customer);
          if (!selected.size || selected.has(label)) allCoveredClients.add(sc.customer);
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
          if (!selected.size || selected.has(label)) allCoveredClients.add(p.customerName);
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
      newWan, renewWan,
      newAchievePct: safePercent(newWan, target),
      renewAchievePct: safePercent(renewWan, target),
    };
  });

  // 战略产品模式仅展示具有战略目标或实绩的战略品牌，避免无目标品牌出现 0% 与 100% 冲突
  const brands = isStrategic
    ? rawBrands.filter((b) => b.target > 0 || b.actual > 0)
    : rawBrands;
  const effectiveBrands = brands.length > 0 ? brands : rawBrands;

  const visibleBrands =
    !selected.size
      ? effectiveBrands
      : effectiveBrands.filter((b) => selected.has(b.label));

  const totalTarget = sumWan(visibleBrands, b => b.target);
  const totalActual = sumWan(visibleBrands, b => b.actual);

  return {
    nodes,
    brands: effectiveBrands,
    visibleBrands,
    uniqueCoveredClients: allCoveredClients.size,
    totalCustomerBase: ctx.customers.length,
    companyTotal: {
      target: totalTarget,
      actual: totalActual,
      gap: safeRound(totalActual - totalTarget, 6),
      achievePct: safePercent(totalActual, totalTarget, 1),
    },
    multiplier,
  };
}

export function computeBusinessAnalyticsMatrix(
  params: BusinessAnalyticsMatrixParams,
  ctx: BusinessAnalyticsMatrixContext
): BusinessAnalyticsMatrixData {
  const period = params.quarter === 'ALL' ? 'YEAR' : params.quarter;
  const multiplier = resolvePeriodFactor(period, ctx.quarterRatios);
  const isStrategic = params.mode === 'strategicTarget';
  const inPeriod = (date: string) => inSalesPeriod(date, Number(params.year), period, 1);
  const owners = new Map(ctx.salesTargets.filter(t => t.year === Number(params.year)).map(t => [t.owner, t]));
  const included = (owner: string, brand?: string) => {
    const target = owners.get(owner);
    return target && (!isStrategic || target.brandTargets.some(b => b.isStrategic && b.brand === brand));
  };
  const salesContracts = ctx.salesContracts.filter(sc => included(sc.owner, sc.brand) && inPeriod(sc.date)
    && ['已签约', '已生效', '履约中', '进行中', '已完成'].includes(sc.status)
    && (params.contractType === '全部' || (params.contractType === '续费') === isRenewal(sc)));
  const projects = ctx.projects.filter(p => included(p.salesOwner, p.brand) && p.projectStatus === '跟单中' && inPeriod(p.expectedSignDate));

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
    if (st.year !== Number(params.year)) return;
    const cells = emptyCells();
    const strategicKeys = new Set<AnalyticsMatrixBrandKey>();
    st.brandTargets.forEach((bt) => {
      if (isStrategic && !bt.isStrategic) return;
      const bk = isStrategic ? resolveStrategicBrandKey(bt.brand) : normalizeMatrixBrandKey(bt.brand);
      if (!bk) return;
      if (bt.isStrategic) strategicKeys.add(bk);
      cells[bk].t += safeRound(safeNumber(bt.targetWan) * multiplier, 6);
    });

    salesContracts
      .filter((sc) => sc.owner === st.owner)
      .forEach((sc) => {
        const bk = isStrategic ? resolveStrategicBrandKey(sc.brand) : normalizeMatrixBrandKey(sc.brand);
        if (!bk) return;
        if (isStrategic && !strategicKeys.has(bk)) {
          return;
        }
        cells[bk].a += safeNumber(sc.amount) / 10000;
      });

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

  return finalizeBusinessMatrix(nodes, params, { ...ctx, salesContracts, projects }, multiplier);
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
  const target = safeNumber(total.total.targetWan);
  const actual = safeNumber(total.total.signedWan);
  const stats = (raw.brandStats || {}) as Record<string, Record<string, number>>;
  const brands = raw.brands.map((label: string): AnalyticsBrandSummary => {
    const key = `vendor:${label}` as const;
    const t = sumWan(nodes, n => n[key]?.t || 0);
    const a = sumWan(nodes, n => n[key]?.a || 0);
    const b = stats[label];
    return {
      key, label, target: t, actual: a, achievePct: safePercent(a, t, 1),
      opp: safeNumber(b?.pipelineWan),
      clientCount: safeNumber(b?.clientCount),
      newWan: safeNumber(b?.newWan), renewWan: safeNumber(b?.renewWan),
      newAchievePct: safePercent(safeNumber(b?.newWan), t, 1),
      renewAchievePct: safePercent(safeNumber(b?.renewWan), t, 1),
    };
  });
  const finalized: BusinessAnalyticsMatrixData = {
    nodes, brands, visibleBrands: brands,
    uniqueCoveredClients: safeNumber(raw.coveredCustomers), totalCustomerBase: safeNumber(raw.customerBase),
    companyTotal: { target, actual, gap: safeRound(actual - target, 6), achievePct: safePercent(actual,target,1) },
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
      totalOutputWan: safeNumber(co.totalOutputWan),
      repeatAmtWan: safeNumber(co.repeatAmtWan),
      newAmtWan: safeNumber(co.newAmtWan),
      renewAmtWan: safeNumber(co.renewAmtWan),
      top8: top8Raw.map((entry, idx) => {
        const it = (entry || {}) as Record<string, unknown>;
        return {
          id: String(it.id || `co-top-${idx}`),
          name: String(it.name || '未命名客户'),
          industry: String(it.industry || '其他行业'),
          tier: String(it.tier || '常规客户'),
          owner: String(it.owner || '负责人'),
          targetWan: safeNumber(it.targetWan),
          signedWan: safeNumber(it.signedWan),
          sharePct: safeRound(safeNumber(it.sharePct), 1),
        };
      }),
      tierStats: tierRaw.map((entry) => {
        const ts = (entry || {}) as Record<string, unknown>;
        return {
          tier: String(ts.tier || '常规客户'),
          count: Math.max(0, Math.round(safeNumber(ts.count))),
          sharePct: safeRound(safeNumber(ts.sharePct), 1),
          sumWan: safeNumber(ts.sumWan),
          avgWan: safeNumber(ts.avgWan),
        };
      }),
      topIndustries: indRaw.map((entry) => {
        const ind = (entry || {}) as Record<string, unknown>;
        return {
          name: String(ind.name || '其他行业'),
          wan: safeNumber(ind.wan),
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

function adaptRemoteRealtimeProgress(remote: unknown): RealtimeProgressData {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) throw new Error('响应数据不完整');
  const raw = remote as Record<string, unknown>;
  if (!Array.isArray(raw.rows)) throw new Error('报表缺少明细');

  const syncedAt = formatRemoteDateTime(raw.syncedAt, '');
  const rows: RealtimeProgressRow[] = raw.rows.map((item) => {
    const r = (item || {}) as Record<string, unknown>;
    const sourceType = r.sourceType as RealtimeProgressRow['sourceType'];
    const sourceId = String(r.sourceId ?? '');
    if (!sourceId || !['project', 'contract', 'delivery', 'channel'].includes(sourceType)) {
      throw new Error('缺少进度来源');
    }
    const rawStage = String(r.stage || '推进中');
    const stage = PROJECT_STAGE_CODE_MAP[rawStage] || rawStage;
    const progress = Math.max(0, Math.min(100, Math.round(safeNumber(r.progress))));
    const updatedFull = formatRemoteDateTime(r.updatedAt, '');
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
      updatedAt: updatedFull || '—',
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
  if (API_MODE !== 'remote') {
    return { data: computeRealtimeProgress(ctx), source: 'mock' };
  }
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
  return { data: adaptRemoteRealtimeProgress(res.data), source: 'remote' };
}

export {
  COMMAND_SCREEN_REGIONS,
  adaptRemoteCommandScreen,
  buildEmptyCommandScreenSnapshot,
  computeCommandScreenSnapshot,
  getCommandScreenSnapshot,
  inferClientRegion,
  type CommandScreenBrandItem,
  type CommandScreenContext,
  type CommandScreenContractBrief,
  type CommandScreenDeliveryItem,
  type CommandScreenDeliveryStage,
  type CommandScreenDeliverySummary,
  type CommandScreenFunnelStage,
  type CommandScreenKaClient,
  type CommandScreenLiveEvent,
  type CommandScreenOwnerRank,
  type CommandScreenPeriod,
  type CommandScreenRegionItem,
  type CommandScreenRenewalSummary,
  type CommandScreenRiskItem,
  type CommandScreenScene,
  type CommandScreenServiceSummary,
  type CommandScreenSnapshot,
  type CommandScreenTicketItem,
} from './commandScreen.api';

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

// 签约原始单据以元存储，目标和其余万元指标均使用各自的业务单位。
function displayedActual(code: string, value: number): number {
  const amount = code === 'KPI_CONTRACT_SIGNED' || code === 'KPI_STRATEGIC_SIGNED'
    ? value / 10000
    : value;
  return safeRound(amount, 4);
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
): KpiMetricDefinitionWithMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const code = String(m.code || '').trim();
  if (!code) return null;
  const feCode = KPI_GO_TO_FE_CODE[code] || code;
  const builtinBase = KPI_METRIC_LIBRARY.find((x) => x.code === code || x.code === feCode);
  const base =
    builtinBase || customMetrics.find((x) => x.code === code || x.code === feCode);
  const unit = String(m.unit || base?.unit || '项');
  const displayUnit = code === 'KPI_CONTRACT_SIGNED' || code === 'KPI_STRATEGIC_SIGNED'
    ? '万'
    : unit;
  const displayName = String(m.name || base?.name || code);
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
    builtin: typeof m.builtin === 'boolean' ? m.builtin : Boolean(builtinBase),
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
    if (!Array.isArray(res.data)) throw new Error('指标库加载失败');
    if (res.data.length > 0) {
      const adapted = res.data
        .map((raw) => enrichRemoteKpiMetric(raw, customMetrics))
        .filter((x): x is KpiMetricDefinition => Boolean(x));
      const filtered =
        params.category && params.category !== '全部'
          ? adapted.filter((m) => m.category === params.category)
          : adapted;
      return { data: filtered, source: 'remote' };
    }
    return { data: [], source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: [], source: 'fallback', fallbackReason: getErrMessage(err) };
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
        ...created,
        builtin: false,
      }),
    });
    const merged = enrichRemoteKpiMetric(res.data, [created]);
    if (!merged || merged.code !== created.code) throw new Error('指标保存结果不匹配');
    return { data: merged, source: 'remote' };
  } catch (err) {
    return { data: created, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 编辑自定义原子 KPI 指标
 * PUT /api/v1/kpi/indicators/:code
 */
export async function updateKpiMetric(
  code: string,
  payload: CreateKpiMetricPayload
): Promise<AnalyticsApiResult<KpiMetricDefinitionWithMeta>> {
  const cleanName = payload.name.trim();
  if (!cleanName) {
    throw new Error('请填写指标名称');
  }
  const target = Math.max(1, safeNumber(payload.defaultTarget, 10));
  const updated: KpiMetricDefinitionWithMeta = {
    code,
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
    builtin: false,
  };

  if (API_MODE !== 'remote') {
    return { data: updated, source: 'mock' };
  }
  try {
    const res = await request<Record<string, unknown>>(
      ANALYTICS_KPI_ENDPOINTS.kpi.metricByCode(code),
      {
        method: 'PUT',
        body: JSON.stringify({ ...updated, builtin: false }),
      }
    );
    const merged = enrichRemoteKpiMetric(res.data, [updated]);
    if (!merged) throw new Error('指标更新结果不匹配');
    return { data: merged, source: 'remote' };
  } catch (err) {
    return { data: updated, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 删除自定义原子 KPI 指标
 * DELETE /api/v1/kpi/indicators/:code
 */
export async function deleteKpiMetric(
  code: string
): Promise<AnalyticsApiResult<{ code: string; deleted: boolean }>> {
  const local = { code, deleted: true };
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    await request<{ code?: string }>(ANALYTICS_KPI_ENDPOINTS.kpi.metricByCode(code), {
      method: 'DELETE',
    });
    return { data: local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 删除 KPI 考核模板
 * DELETE /api/v1/kpi/templates/:id
 */
export async function deleteKpiTemplate(
  templateId: string
): Promise<AnalyticsApiResult<{ id: string; deleted: boolean }>> {
  const local = { id: templateId, deleted: true };
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    await request<{ id?: string }>(ANALYTICS_KPI_ENDPOINTS.kpi.templateById(templateId), {
      method: 'DELETE',
    });
    return { data: local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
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
    if (!Array.isArray(res.data)) throw new Error('考核模板加载失败');
    if (res.data.length > 0) {
      const adapted: KpiTemplateConfig[] = res.data.map((raw) => {
        const t = (raw || {}) as Record<string, unknown>;
        if (!t.id || !Array.isArray(t.items)) throw new Error('考核模板不完整');
        const rawItems = t.items;
        const items: KpiTemplateItem[] = rawItems.map((ri) => {
          const it = (ri || {}) as Record<string, unknown>;
          const metricCode = String(it.metricCode || '');
          const target = safeNumber(it.target);
          const baseline =
            it.baseline !== undefined
              ? Math.max(0, safeNumber(it.baseline))
              : Math.round(target * 0.7);
          return {
            metricCode,
            weight: safeNumber(it.weight),
            baseline,
            target,
            capped: typeof it.capped === 'boolean' ? it.capped : true,
          };
        });
        const rawCycle = String(t.cycle || '季度');
        const cycle: KpiTemplateConfig['cycle'] =
          rawCycle === '月度' || rawCycle === '年度' ? rawCycle : '季度';
        return {
          id: String(t.id),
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
    return { data: [], source: 'remote', persistedIds: [] };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: [], source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 保存 KPI 组装模板，每个指标使用独立编码，权重之和必须为 100%。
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
  const backendItems = normalized.items.map((item) => ({
    ...item,
    metricCode: KPI_FE_TO_GO_CODE[item.metricCode] || item.metricCode,
  }));
  if (backendItems.some((item) => !Number.isInteger(item.weight) || !Number.isFinite(item.target) || item.target <= 0) ||
      new Set(backendItems.map((item) => item.metricCode)).size !== backendItems.length) {
    throw new Error('权重须为正整数，目标须大于零，指标不能重复');
  }
  try {
    const res = await request<Record<string, unknown>>(ANALYTICS_KPI_ENDPOINTS.kpi.templates, {
      method: 'PUT',
      body: JSON.stringify({
        id: normalized.id,
        name: normalized.name,
        targetRole: normalized.targetRole,
        cycle: normalized.cycle,
        items: backendItems,
      }),
    });
    const saved = res.data;
    if (!saved?.id || !Array.isArray(saved.items) || saved.items.length !== backendItems.length ||
        saved.id !== normalized.id || saved.items.some((item, i) => {
          const draft = backendItems[i];
          return item.metricCode !== draft.metricCode || item.weight !== draft.weight ||
            item.baseline !== draft.baseline || item.target !== draft.target || item.capped !== draft.capped;
        })) throw new Error('模板保存结果不匹配');
    return {
      data: { ...normalized, items: backendItems },
      source: 'remote',
    };
  } catch (err) {
    return { data: normalized, source: 'fallback', fallbackReason: getErrMessage(err),
      forbidden: err instanceof Error && 'status' in err && err.status === 403 };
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

    if (firstEvalByUser.size !== userIds.length || userIds.some((id) => !firstEvalByUser.has(id))) {
      throw new Error('派发人数不一致，请刷新后核对');
    }
    const dispatches: KpiDispatchRecord[] = Array.from(firstEvalByUser.entries()).map(([uid, ev]) => ({
      id: ev.id,
      empName: ev.userName || payload.empNames[userIds.indexOf(uid)] || uid,
      templateId: ev.templateId,
      templateName: payload.templateName,
      cycle: payload.cycle,
      period: periodLabel,
      status: '考核中',
      autoScore: 0,
      dispatchedAt: today,
    }));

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
  const qs = buildQueryString(params);
  const res = await request<unknown[]>(
    `${ANALYTICS_KPI_ENDPOINTS.kpi.evaluations}${qs}`,
    { method: 'GET', signal }
  );
  if (!Array.isArray(res.data)) throw new Error('考核记录加载失败');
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
  const rows: KpiEvalMetricRow[] = API_MODE !== 'remote' && params.template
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

  const dispatchRecord = API_MODE === 'remote' ? null :
    params.dispatches.find(
      (d) => d.empName === params.empName && d.templateId === params.template?.id
    ) || null;

  const calibrationLogs = API_MODE === 'remote' ? [] : readKpiCalibrationAudits().filter(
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
    const { template } = params;
    if (!params.userId || !template) throw new Error('请选择员工和模板');
    const { periodStart, periodEnd } = resolveKpiPeriodRange(template.cycle, period);
    const qs = buildQueryString({ userId: params.userId, templateId: template.id, periodStart, periodEnd });
    const res = await request<Record<string, unknown>[]>(
      ANALYTICS_KPI_ENDPOINTS.kpi.evaluations + qs,
      { method: 'GET', signal }
    );
    if (!Array.isArray(res.data)) throw new Error('考核记录加载失败');
    const remoteRows = res.data.map((ev): KpiEvalMetricRow => {
      const code = String(ev.metricCode);
      const def = resolveKpiMetricDefinition(code, params.allMetrics);
      const item = template.items.find((it) => isSameKpiMetricCode(it.metricCode, code));
      if (!def || !item || !ev.id || ev.userId !== params.userId || ev.templateId !== template.id ||
          ev.periodStart !== periodStart || ev.periodEnd !== periodEnd ||
          !Number.isFinite(ev.actualValue) || !Number.isFinite(ev.score) ||
          ev.weight !== item.weight || ev.target !== item.target || ev.capped !== item.capped) {
        throw new Error('考核记录与当前模板不匹配，请刷新后查看');
      }
      const actual = displayedActual(code, Number(ev.actualValue));
      const rawRate = safeRound(Math.max(0, actual) / item.target * 100, 1);
      return {
        evaluationId: String(ev.id), userId: params.userId, periodStart, periodEnd,
        calibratedScore: typeof ev.calibratedScore === 'number' ? ev.calibratedScore : null,
        calibrationReason: typeof ev.calibrationReason === 'string' ? ev.calibrationReason : null,
        item, def, actual, evidences: [], rawRate, effectiveRate: item.capped ? Math.min(100, rawRate) : rawRate,
        score: Number(ev.score),
      };
    });
    const sum = remoteRows.reduce((value, row) => value + row.item.weight, 0);
    const total = safeRound(remoteRows.reduce((value, row) => value + row.score, 0), 1);
    const weighted = remoteRows.reduce((value, row) => value + row.rawRate * row.item.weight, 0);
    const logs = remoteRows.flatMap((row): KpiCalibrationAuditLog[] => {
      if (!row.evaluationId || row.calibratedScore == null || !row.calibrationReason) return [];
      return [{
        id: row.evaluationId, evaluationId: row.evaluationId, empName: params.empName,
        templateId: template.id, templateName: template.name, period,
        autoScore: total, calibratedScore: row.calibratedScore,
        delta: safeRound(row.calibratedScore - total, 1), note: row.calibrationReason,
        calibratorName: '', calibratedAt: '',
      }];
    });
    return {
      data: {
        ...local, rows: remoteRows, primaryEvaluationId: remoteRows[0]?.evaluationId,
        autoScore: total, avgAchieveRate: sum > 0 ? safeRound(weighted / sum, 1) : 0,
        calibrationLogs: logs,
      },
      source: 'remote',
    };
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
  const local = API_MODE === 'remote'
    ? { actual: 0, evidences: [] }
    : computeKpiEvidence(params.empName, params.metric, evidenceCtx);
  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock' };
  }
  try {
    const evalId = params.evaluationId;
    if (!evalId) throw new Error('没有可核验的考核记录');
    const qs = buildQueryString({ metricCode: params.metric.code });
    const res = await request<Record<string, unknown>>(
      `${ANALYTICS_KPI_ENDPOINTS.kpi.evidence(evalId)}${qs}`,
      { method: 'GET', signal }
    );
    const d = res.data;
    if (d?.id === evalId && d.metricCode === params.metric.code && Number.isFinite(d.actualValue)) {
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
        const valNum = displayedActual(params.metric.code, safeNumber(ev.value));
        const formattedVal =
          typeof ev.metricValue === 'string' && ev.metricValue
            ? ev.metricValue
            : isWanMetric
            ? `¥${valNum.toLocaleString('zh-CN', { maximumFractionDigits: 4 })}万`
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
      const actual = displayedActual(params.metric.code, Number(d.actualValue));
      return { data: { actual, evidences }, source: 'remote' };
    }
    throw new Error('实绩明细与考核记录不匹配');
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
          empName: payload.empName,
          templateId: payload.templateId,
          period: payload.period,
          autoScore: autoVal,
          calibrated_score: scoreVal,
          calibration_reason: cleanNote,
          calibratedScore: scoreVal,
          note: cleanNote,
        }),
      }
    );
    if (res.data?.evaluationId !== cleanEvalId || res.data.calibratedScore !== scoreVal ||
        res.data.note !== cleanNote) throw new Error('校准结果不匹配，请刷新后核对');
    const confirmedLog: KpiCalibrationAuditLog = {
      ...log,
      id: String(res.data.id),
      calibratorName: String(res.data.calibratorName),
      calibratedAt: String(res.data.calibratedAt),
    };
    return { data: confirmedLog, source: 'remote' };
  } catch (err) {
    return { data: log, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export { INITIAL_SALES_TARGETS, INITIAL_KPI_TEMPLATES };

// ============================================================================
// D10 全自定义产品线多级目标差距树、多岗位分级 KPI 库与人员业务 9 表
// ============================================================================

export interface CustomTargetProductLine {
  id: string;
  code: string;
  name: string;
  unit: string;
  sortOrder: number;
  enabled: boolean;
}

export interface TargetTreeNode {
  id: string;
  parentId?: string;
  name: string;
  roleLabel: string;
  level: 'org' | 'dept' | 'team' | 'person';
  totalTarget: number;
  totalActual: number;
  totalGap: number;
  completionPct: number;
  lineTargets: Record<string, number>;
  lineActuals: Record<string, number>;
  lineGaps: Record<string, number>;
  children?: TargetTreeNode[];
}

export interface CustomTargetTreeData {
  year: number;
  lines: CustomTargetProductLine[];
  roots: TargetTreeNode[];
}

const D10_PRODUCT_LINES_KEY = 'zhonganoa_d10_target_product_lines_v1';
const D10_TARGET_EDITS_KEY = 'zhonganoa_d10_target_tree_edits_v1';
const D10_KPI_METRICS_KEY = 'zhonganoa_d10_kpi_metrics_v1';
const D10_GRADED_EVALS_KEY = 'zhonganoa_d10_graded_kpi_evals_v1';

const DEFAULT_CUSTOM_PRODUCT_LINES: CustomTargetProductLine[] = [
  { id: 'tpl:1', code: 'MSS', name: 'MSS', unit: '万元', sortOrder: 1, enabled: true },
  { id: 'tpl:2', code: 'EDS', name: 'EDS', unit: '万元', sortOrder: 2, enabled: true },
  { id: 'tpl:3', code: 'CLOUD', name: '大云', unit: '万元', sortOrder: 3, enabled: true },
  { id: 'tpl:4', code: 'SEC', name: '大安全', unit: '万元', sortOrder: 4, enabled: true },
  { id: 'tpl:5', code: 'RENEW', name: '服务续费', unit: '万元', sortOrder: 5, enabled: true },
  { id: 'tpl:6', code: 'ZA_PKG', name: '众安服务包', unit: '万元', sortOrder: 6, enabled: true },
  { id: 'tpl:7', code: 'SAAS', name: 'SaaS', unit: '万元', sortOrder: 7, enabled: true },
  { id: 'tpl:8', code: 'SASE', name: 'SASE', unit: '万元', sortOrder: 8, enabled: true },
];

function readCustomProductLinesLocal(): CustomTargetProductLine[] {
  try {
    const raw = localStorage.getItem(D10_PRODUCT_LINES_KEY);
    if (!raw) {
      localStorage.setItem(D10_PRODUCT_LINES_KEY, JSON.stringify(DEFAULT_CUSTOM_PRODUCT_LINES));
      return DEFAULT_CUSTOM_PRODUCT_LINES.map((x) => ({ ...x }));
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return (parsed as CustomTargetProductLine[]).sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return DEFAULT_CUSTOM_PRODUCT_LINES.map((x) => ({ ...x }));
  } catch {
    return DEFAULT_CUSTOM_PRODUCT_LINES.map((x) => ({ ...x }));
  }
}

function writeCustomProductLinesLocal(lines: CustomTargetProductLine[]): void {
  try {
    localStorage.setItem(D10_PRODUCT_LINES_KEY, JSON.stringify(lines));
  } catch {
    // ignore
  }
}

function readTargetEditsLocal(): Record<string, Record<string, number>> {
  try {
    const raw = localStorage.getItem(D10_TARGET_EDITS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, Record<string, number>>)
      : {};
  } catch {
    return {};
  }
}

function writeTargetEditsLocal(map: Record<string, Record<string, number>>): void {
  try {
    localStorage.setItem(D10_TARGET_EDITS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export async function listCustomTargetProductLines(
  signal?: AbortSignal
): Promise<AnalyticsApiResult<CustomTargetProductLine[]>> {
  const local = readCustomProductLinesLocal();
  if (API_MODE !== 'remote') return { data: local, source: 'mock' };
  try {
    const res = await request<{ items?: CustomTargetProductLine[] } | CustomTargetProductLine[]>(
      '/analytics/target-product-lines',
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : local;
    return { data: items.sort((a, b) => a.sortOrder - b.sortOrder), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function saveCustomTargetProductLine(
  payload: Partial<CustomTargetProductLine> & { code: string; name: string }
): Promise<AnalyticsApiResult<CustomTargetProductLine>> {
  const current = readCustomProductLinesLocal();
  const existingIdx = current.findIndex(
    (x) => (payload.id && x.id === payload.id) || x.code.toUpperCase() === payload.code.trim().toUpperCase()
  );
  const nextItem: CustomTargetProductLine = {
    id: payload.id || (existingIdx >= 0 ? current[existingIdx].id : `tpl:${Date.now()}`),
    code: payload.code.trim().toUpperCase(),
    name: payload.name.trim(),
    unit: payload.unit?.trim() || '万元',
    sortOrder: payload.sortOrder ?? (existingIdx >= 0 ? current[existingIdx].sortOrder : current.length + 1),
    enabled: payload.enabled ?? true,
  };
  const updatedLocal =
    existingIdx >= 0
      ? current.map((x, idx) => (idx === existingIdx ? nextItem : x))
      : [...current, nextItem];
  writeCustomProductLinesLocal(updatedLocal.sort((a, b) => a.sortOrder - b.sortOrder));
  if (API_MODE !== 'remote') {
    return { data: nextItem, source: 'mock' };
  }
  const method = payload.id ? 'PUT' : 'POST';
  const url = payload.id
    ? `/analytics/target-product-lines/${encodeURIComponent(payload.id)}`
    : '/analytics/target-product-lines';
  try {
    const res = await request<CustomTargetProductLine>(url, {
      method,
      body: JSON.stringify(nextItem),
    });
    return { data: res.data || nextItem, source: 'remote' };
  } catch (err) {
    return { data: nextItem, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function deleteCustomTargetProductLine(id: string): Promise<AnalyticsApiResult<boolean>> {
  const next = readCustomProductLinesLocal().filter((x) => x.id !== id);
  writeCustomProductLinesLocal(next);
  if (API_MODE !== 'remote') {
    return { data: true, source: 'mock' };
  }
  try {
    await request<unknown>(`/analytics/target-product-lines/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return { data: true, source: 'remote' };
  } catch (err) {
    return { data: true, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function reorderCustomTargetProductLines(
  orderedIds: string[]
): Promise<AnalyticsApiResult<CustomTargetProductLine[]>> {
  const current = readCustomProductLinesLocal();
  const map = new Map(current.map((x) => [x.id, x]));
  const reordered = orderedIds
    .map((id, idx) => {
      const item = map.get(id);
      return item ? { ...item, sortOrder: idx + 1 } : null;
    })
    .filter((x): x is CustomTargetProductLine => Boolean(x));
  current.forEach((x) => {
    if (!orderedIds.includes(x.id)) {
      reordered.push({ ...x, sortOrder: reordered.length + 1 });
    }
  });
  if (API_MODE !== 'remote') {
    writeCustomProductLinesLocal(reordered);
    return { data: reordered, source: 'mock' };
  }
  await Promise.all(
    reordered.map((line) =>
      request<unknown>(`/analytics/target-product-lines/${encodeURIComponent(line.id)}`, {
        method: 'PUT',
        body: JSON.stringify(line),
      })
    )
  );
  return { data: reordered, source: 'remote' };
}

interface SeedPersonTargetDef {
  id: string;
  name: string;
  roleLabel: string;
  baseTargets: Record<string, number>;
  actualFactor: number;
}

const SEED_TARGET_ORG_STRUCTURE: {
  id: string;
  name: string;
  roleLabel: string;
  depts: {
    id: string;
    name: string;
    roleLabel: string;
    teams: { id: string; name: string; roleLabel: string; members: SeedPersonTargetDef[] }[];
  }[];
} = {
  id: 'org:za-dist',
  name: '众安总代事业部',
  roleLabel: '总代体系',
  depts: [
    {
      id: 'dept:sales-1',
      name: '销售一部（深圳/大湾区）',
      roleLabel: '核心区域部',
      teams: [
        {
          id: 'team:sz-a',
          name: '深圳大客户一组',
          roleLabel: '销售小组',
          members: [
            { id: 'u:chenzy', name: '陈志远', roleLabel: '高级销售', baseTargets: { MSS: 160, EDS: 120, CLOUD: 320, SEC: 380, RENEW: 110, ZA_PKG: 90, SAAS: 85, SASE: 135 }, actualFactor: 0.94 },
            { id: 'u:wanghy', name: '王海洋', roleLabel: '高级销售', baseTargets: { MSS: 120, EDS: 95, CLOUD: 260, SEC: 310, RENEW: 90, ZA_PKG: 75, SAAS: 65, SASE: 110 }, actualFactor: 0.88 },
          ],
        },
        {
          id: 'team:sz-b',
          name: '深圳渠道拓展二组',
          roleLabel: '销售小组',
          members: [
            { id: 'u:fangm', name: '方明', roleLabel: '中级销售', baseTargets: { MSS: 90, EDS: 85, CLOUD: 210, SEC: 260, RENEW: 80, ZA_PKG: 60, SAAS: 55, SASE: 90 }, actualFactor: 0.79 },
            { id: 'u:linyq', name: '林宇轩', roleLabel: '初级销售', baseTargets: { MSS: 60, EDS: 55, CLOUD: 130, SEC: 170, RENEW: 50, ZA_PKG: 40, SAAS: 35, SASE: 60 }, actualFactor: 0.71 },
          ],
        },
      ],
    },
    {
      id: 'dept:sales-2',
      name: '销售二部（广州/佛山）',
      roleLabel: '重点区域部',
      teams: [
        {
          id: 'team:gz-a',
          name: '广州政企渠道组',
          roleLabel: '销售小组',
          members: [
            { id: 'u:zhoukm', name: '周凯明', roleLabel: '高级销售', baseTargets: { MSS: 130, EDS: 100, CLOUD: 240, SEC: 300, RENEW: 95, ZA_PKG: 70, SAAS: 75, SASE: 105 }, actualFactor: 1.02 },
            { id: 'u:huangj', name: '黄健', roleLabel: '中级销售', baseTargets: { MSS: 85, EDS: 75, CLOUD: 185, SEC: 220, RENEW: 70, ZA_PKG: 55, SAAS: 50, SASE: 80 }, actualFactor: 0.84 },
          ],
        },
      ],
    },
    {
      id: 'dept:sales-3',
      name: '销售三部（珠海/中山）',
      roleLabel: '珠西区域部',
      teams: [
        {
          id: 'team:zh-a',
          name: '珠海横琴渠道组',
          roleLabel: '销售小组',
          members: [
            { id: 'u:liuw', name: '刘威', roleLabel: '中级销售', baseTargets: { MSS: 75, EDS: 65, CLOUD: 160, SEC: 205, RENEW: 65, ZA_PKG: 50, SAAS: 45, SASE: 75 }, actualFactor: 0.91 },
            { id: 'u:xuy', name: '徐洋', roleLabel: '初级销售', baseTargets: { MSS: 50, EDS: 45, CLOUD: 110, SEC: 145, RENEW: 45, ZA_PKG: 35, SAAS: 30, SASE: 50 }, actualFactor: 0.67 },
          ],
        },
      ],
    },
    {
      id: 'dept:sales-4',
      name: '销售四部（粤东/惠河）',
      roleLabel: '拓展区域部',
      teams: [
        {
          id: 'team:yd-a',
          name: '粤东惠河渠道组',
          roleLabel: '销售小组',
          members: [
            { id: 'u:zhengh', name: '郑浩', roleLabel: '中级销售', baseTargets: { MSS: 70, EDS: 60, CLOUD: 145, SEC: 185, RENEW: 60, ZA_PKG: 48, SAAS: 42, SASE: 68 }, actualFactor: 0.82 },
            { id: 'u:caox', name: '曹雪', roleLabel: '初级销售', baseTargets: { MSS: 45, EDS: 40, CLOUD: 95, SEC: 130, RENEW: 40, ZA_PKG: 32, SAAS: 28, SASE: 45 }, actualFactor: 0.76 },
          ],
        },
      ],
    },
  ],
};

function computeNodeFromChildren(
  base: { id: string; parentId?: string; name: string; roleLabel: string; level: TargetTreeNode['level'] },
  children: TargetTreeNode[],
  enabledLines: CustomTargetProductLine[]
): TargetTreeNode {
  const lineTargets: Record<string, number> = {};
  const lineActuals: Record<string, number> = {};
  const lineGaps: Record<string, number> = {};
  enabledLines.forEach((line) => {
    const t = safeRound(children.reduce((s, c) => s + (c.lineTargets[line.code] || 0), 0), 1);
    const a = safeRound(children.reduce((s, c) => s + (c.lineActuals[line.code] || 0), 0), 1);
    lineTargets[line.code] = t;
    lineActuals[line.code] = a;
    lineGaps[line.code] = safeRound(a - t, 1);
  });
  const totalTarget = safeRound(Object.values(lineTargets).reduce((s, v) => s + v, 0), 1);
  const totalActual = safeRound(Object.values(lineActuals).reduce((s, v) => s + v, 0), 1);
  return {
    ...base,
    totalTarget,
    totalActual,
    totalGap: safeRound(totalActual - totalTarget, 1),
    completionPct: safePercent(totalActual, totalTarget, 1),
    lineTargets,
    lineActuals,
    lineGaps,
    children,
  };
}

function buildLocalTargetTree(year: number, deptFilter?: string): CustomTargetTreeData {
  const allLines = readCustomProductLinesLocal();
  const enabledLines = allLines.filter((l) => l.enabled);
  const edits = readTargetEditsLocal();
  const yearScale = year === 2026 ? 1 : year > 2026 ? 1.12 : 0.88;

  const deptNodes: TargetTreeNode[] = SEED_TARGET_ORG_STRUCTURE.depts
    .filter((d) => !deptFilter || deptFilter === '全部部门' || d.name.includes(deptFilter) || d.id === deptFilter)
    .map((dept) => {
      const teamNodes: TargetTreeNode[] = dept.teams.map((team) => {
        const memberNodes: TargetTreeNode[] = team.members.map((m, mIdx) => {
          const editKey = `${year}:${m.id}`;
          const savedLineTargets = edits[editKey] || {};
          const lineTargets: Record<string, number> = {};
          const lineActuals: Record<string, number> = {};
          const lineGaps: Record<string, number> = {};

          enabledLines.forEach((line, lIdx) => {
            const defaultTarget =
              m.baseTargets[line.code] !== undefined
                ? safeRound(m.baseTargets[line.code] * yearScale, 1)
                : safeRound((40 + ((mIdx * 17 + lIdx * 13) % 45)) * yearScale, 1);
            const targetVal =
              savedLineTargets[line.code] !== undefined ? savedLineTargets[line.code] : defaultTarget;
            const variance = 0.86 + (((mIdx + 1) * (lIdx + 3)) % 28) / 100;
            const actualVal = safeRound(defaultTarget * m.actualFactor * variance, 1);
            lineTargets[line.code] = targetVal;
            lineActuals[line.code] = actualVal;
            lineGaps[line.code] = safeRound(actualVal - targetVal, 1);
          });

          const totalTarget = safeRound(Object.values(lineTargets).reduce((s, v) => s + v, 0), 1);
          const totalActual = safeRound(Object.values(lineActuals).reduce((s, v) => s + v, 0), 1);
          return {
            id: m.id,
            parentId: team.id,
            name: m.name,
            roleLabel: m.roleLabel,
            level: 'person',
            totalTarget,
            totalActual,
            totalGap: safeRound(totalActual - totalTarget, 1),
            completionPct: safePercent(totalActual, totalTarget, 1),
            lineTargets,
            lineActuals,
            lineGaps,
          };
        });
        return computeNodeFromChildren(
          { id: team.id, parentId: dept.id, name: team.name, roleLabel: team.roleLabel, level: 'team' },
          memberNodes,
          enabledLines
        );
      });
      return computeNodeFromChildren(
        { id: dept.id, parentId: SEED_TARGET_ORG_STRUCTURE.id, name: dept.name, roleLabel: dept.roleLabel, level: 'dept' },
        teamNodes,
        enabledLines
      );
    });

  const root = computeNodeFromChildren(
    {
      id: SEED_TARGET_ORG_STRUCTURE.id,
      name: SEED_TARGET_ORG_STRUCTURE.name,
      roleLabel: SEED_TARGET_ORG_STRUCTURE.roleLabel,
      level: 'org',
    },
    deptNodes,
    enabledLines
  );

  return { year, lines: allLines, roots: [root] };
}

export async function getCustomTargetTree(
  params: { year: number; orgMode?: string; deptId?: string; ownerId?: string },
  signal?: AbortSignal
): Promise<AnalyticsApiResult<CustomTargetTreeData>> {
  const local = buildLocalTargetTree(params.year, params.deptId);
  if (API_MODE !== 'remote') return { data: local, source: 'mock' };
  try {
    const qs = buildQueryString({
      year: params.year,
      orgMode: params.orgMode || 'distributor',
      deptId: params.deptId,
      ownerId: params.ownerId,
    });
    const res = await request<CustomTargetTreeData>(`/analytics/target-tree${qs}`, {
      method: 'GET',
      signal,
    });
    if (res.data?.roots) return { data: res.data, source: 'remote' };
    return { data: local, source: 'fallback' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function saveCustomTargetRow(payload: {
  year: number;
  nodeId: string;
  deptId?: string;
  lineTargets: Record<string, number>;
}): Promise<AnalyticsApiResult<CustomTargetTreeData>> {
  const edits = readTargetEditsLocal();
  const key = `${payload.year}:${payload.nodeId}`;
  edits[key] = { ...(edits[key] || {}), ...payload.lineTargets };
  writeTargetEditsLocal(edits);

  if (API_MODE !== 'remote') {
    return { data: buildLocalTargetTree(payload.year, payload.deptId), source: 'mock' };
  }
  const res = await request<CustomTargetTreeData>('/analytics/target-tree', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return { data: res.data || buildLocalTargetTree(payload.year, payload.deptId), source: 'remote' };
}

// --- D10 多岗位 × 初/中/高级 自定义 KPI 指标库与考核排名 ---

export type KpiPostCategory = '销售' | '售前' | '售后' | '服务专员' | '商务';
export type KpiGradeLevel = '初级' | '中级' | '高级' | '组长';
export type KpiPeriodType = '月度' | '季度' | '半年' | '年度';

export const KPI_POST_CATEGORIES: readonly KpiPostCategory[] = [
  '销售',
  '售前',
  '售后',
  '服务专员',
  '商务',
] as const;

export const KPI_GRADE_LEVELS: readonly KpiGradeLevel[] = [
  '初级',
  '中级',
  '高级',
  '组长',
] as const;

export const KPI_PERIOD_TYPES: readonly KpiPeriodType[] = [
  '月度',
  '季度',
  '半年',
  '年度',
] as const;

export interface CustomKpiMetricItem {
  id: string;
  code: string;
  name: string;
  category: string;
  postCategory: KpiPostCategory | '通用';
  applicableGrades: KpiGradeLevel[];
  unit: string;
  defaultWeight: number;
  formulaDesc: string;
  sourceType: '自动取数' | '主管评分';
  isCustom: boolean;
  enabled: boolean;
}

export interface GradedKpiEvaluationItemScore {
  metricId: string;
  metricName: string;
  weight: number;
  target: number;
  actual: number;
  unit: string;
  score: number;
}

export interface GradedKpiEvaluationRow {
  id: string;
  empId: string;
  empName: string;
  deptName: string;
  postCategory: KpiPostCategory;
  gradeLevel: KpiGradeLevel;
  periodType: KpiPeriodType;
  periodValue: string;
  score: number;
  rankNo: number;
  status: '考核中' | '待审批' | '已完成';
  supervisorName: string;
  approverName: string;
  deadlineDate: string;
  items: GradedKpiEvaluationItemScore[];
}

const DEFAULT_D10_KPI_METRICS: CustomKpiMetricItem[] = [
  { id: 'km-1', code: 'SALES_SIGNED_AMT', name: '销售签约额达成率', category: '业绩指标', postCategory: '销售', applicableGrades: ['初级', '中级', '高级', '组长'], unit: '万元', defaultWeight: 40, formulaDesc: '已生效销售合同含税总额 / 周期目标', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-2', code: 'SALES_MARGIN_RATE', name: '实际净利率达标', category: '利润质量', postCategory: '销售', applicableGrades: ['中级', '高级', '组长'], unit: '%', defaultWeight: 20, formulaDesc: '扣除资金利息与采购成本后的实际毛利率', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-3', code: 'CHANNEL_NEW_ACTIVE', name: '新增活跃代理商数', category: '渠道拓展', postCategory: '销售', applicableGrades: ['初级', '中级', '高级'], unit: '家', defaultWeight: 20, formulaDesc: '本周期产生有效订单的新签约下游渠道数', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-4', code: 'SALES_COLLECTION_RATE', name: '账期回款达成率', category: '资金周转', postCategory: '销售', applicableGrades: ['初级', '中级', '高级', '组长'], unit: '%', defaultWeight: 20, formulaDesc: '累计实收核销额 / 应收合同额', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-5', code: 'PRE_SOLUTION_COUNT', name: '售前方案与标书产出', category: '售前支撑', postCategory: '售前', applicableGrades: ['初级', '中级', '高级'], unit: '份', defaultWeight: 35, formulaDesc: '按期提交评审通过的技术方案与应标文档数', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-6', code: 'PRE_WIN_CONVERSION', name: '技术控标赢单率', category: '赢单贡献', postCategory: '售前', applicableGrades: ['中级', '高级', '组长'], unit: '%', defaultWeight: 40, formulaDesc: '参与支持商机的赢单金额 / 总参与金额', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-7', code: 'PRE_POC_PASS_RATE', name: 'POC 借测验收通过率', category: '技术验证', postCategory: '售前', applicableGrades: ['初级', '中级', '高级'], unit: '%', defaultWeight: 25, formulaDesc: '一次验收通过的借测测试单占比', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-8', code: 'POST_DELIVERY_ONTIME', name: 'PMP 项目按期验收率', category: '交付质量', postCategory: '售后', applicableGrades: ['初级', '中级', '高级', '组长'], unit: '%', defaultWeight: 45, formulaDesc: '按计划节点完成终验的交付项目占比', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-9', code: 'POST_SLA_RATE', name: '400/MSP 工单 SLA 达标率', category: '运维响应', postCategory: '售后', applicableGrades: ['初级', '中级', '高级'], unit: '%', defaultWeight: 35, formulaDesc: '响应与闭环均未超时的技术工单占比', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-10', code: 'POST_CSAT_SCORE', name: '客户交付满意度评分', category: '客户口碑', postCategory: '售后', applicableGrades: ['初级', '中级', '高级', '组长'], unit: '分', defaultWeight: 20, formulaDesc: '验收单客户回访满意度加权均值', sourceType: '主管评分', isCustom: false, enabled: true },
  { id: 'km-11', code: 'SVC_RENEWAL_RATE', name: '维保与订阅续费率', category: '续费增长', postCategory: '服务专员', applicableGrades: ['初级', '中级', '高级', '组长'], unit: '%', defaultWeight: 50, formulaDesc: '到期客户成功续签金额 / 到期应续总额', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-12', code: 'SVC_PATROL_FINISH', name: '季度巡检与健康报告完成率', category: '服务履约', postCategory: '服务专员', applicableGrades: ['初级', '中级', '高级'], unit: '%', defaultWeight: 30, formulaDesc: '按期出具原厂及众安服务包巡检报告占比', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-13', code: 'COM_ORDER_ACCURACY', name: '合同审核一次准确率', category: '风控合规', postCategory: '商务', applicableGrades: ['初级', '中级', '高级', '组长'], unit: '%', defaultWeight: 40, formulaDesc: '无商务差错驳回的合同单占比', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-14', code: 'COM_ORDER_SLA', name: '销采过单平均处理时效', category: '运营效率', postCategory: '商务', applicableGrades: ['初级', '中级', '高级'], unit: '小时', defaultWeight: 35, formulaDesc: '从提审到完成签章/采购下发平均耗时', sourceType: '自动取数', isCustom: false, enabled: true },
  { id: 'km-15', code: 'COM_AR_FOLLOWUP', name: '超期应收催收闭环率', category: '资金风控', postCategory: '商务', applicableGrades: ['中级', '高级', '组长'], unit: '%', defaultWeight: 25, formulaDesc: '当期超期账款催收核销闭环占比', sourceType: '自动取数', isCustom: false, enabled: true },
];

function rankGradedEvaluations(rows: GradedKpiEvaluationRow[]): GradedKpiEvaluationRow[] {
  const grouped = new Map<string, GradedKpiEvaluationRow[]>();
  rows.forEach((r) => {
    const key = `${r.postCategory}::${r.periodType}`;
    const list = grouped.get(key) || [];
    list.push(r);
    grouped.set(key, list);
  });
  const rankedMap = new Map<string, number>();
  grouped.forEach((list) => {
    const sorted = [...list].sort((a, b) => b.score - a.score);
    sorted.forEach((r, idx) => rankedMap.set(r.id, idx + 1));
  });
  return rows
    .map((r) => ({ ...r, rankNo: rankedMap.get(r.id) || 1 }))
    .sort((a, b) => a.rankNo - b.rankNo || b.score - a.score);
}

const DEFAULT_D10_GRADED_EVALS: GradedKpiEvaluationRow[] = rankGradedEvaluations([
  { id: 'ge-1', empId: 'user:chenzy', empName: '陈志远', deptName: '销售一部', postCategory: '销售', gradeLevel: '组长', periodType: '季度', periodValue: '2026-Q4', score: 95.6, rankNo: 1, status: '已完成', supervisorName: '向总', approverName: '向总', deadlineDate: '2026-12-31', items: [{ metricId: 'km-1', metricName: '销售签约额达成率', weight: 40, target: 1400, actual: 1368, unit: '万元', score: 97.7 }, { metricId: 'km-2', metricName: '实际净利率达标', weight: 30, target: 22, actual: 21.4, unit: '%', score: 97.3 }, { metricId: 'km-4', metricName: '账期回款达成率', weight: 30, target: 92, actual: 84, unit: '%', score: 91.3 }] },
  { id: 'ge-2', empId: 'user:wanghy', empName: '王海洋', deptName: '销售一部', postCategory: '销售', gradeLevel: '高级', periodType: '季度', periodValue: '2026-Q4', score: 91.2, rankNo: 2, status: '已完成', supervisorName: '陈志远', approverName: '向总', deadlineDate: '2026-12-31', items: [{ metricId: 'km-1', metricName: '销售签约额达成率', weight: 40, target: 1125, actual: 1018, unit: '万元', score: 90.5 }, { metricId: 'km-3', metricName: '新增活跃代理商数', weight: 30, target: 8, actual: 8, unit: '家', score: 100 }, { metricId: 'km-4', metricName: '账期回款达成率', weight: 30, target: 90, actual: 75, unit: '%', score: 83.3 }] },
  { id: 'ge-3', empId: 'user:fangm', empName: '方明', deptName: '销售一部', postCategory: '销售', gradeLevel: '中级', periodType: '季度', periodValue: '2026-Q4', score: 84.5, rankNo: 3, status: '待审批', supervisorName: '陈志远', approverName: '向总', deadlineDate: '2026-12-31', items: [{ metricId: 'km-1', metricName: '销售签约额达成率', weight: 50, target: 930, actual: 754, unit: '万元', score: 81.1 }, { metricId: 'km-3', metricName: '新增活跃代理商数', weight: 25, target: 6, actual: 5, unit: '家', score: 83.3 }, { metricId: 'km-4', metricName: '账期回款达成率', weight: 25, target: 88, actual: 81, unit: '%', score: 92.0 }] },
  { id: 'ge-4', empId: 'u:linyq', empName: '林宇轩', deptName: '销售一部', postCategory: '销售', gradeLevel: '初级', periodType: '季度', periodValue: '2026-Q4', score: 78.4, rankNo: 4, status: '考核中', supervisorName: '陈志远', approverName: '陈志远', deadlineDate: '2026-12-31', items: [{ metricId: 'km-1', metricName: '销售签约额达成率', weight: 50, target: 600, actual: 452, unit: '万元', score: 75.3 }, { metricId: 'km-3', metricName: '新增活跃代理商数', weight: 50, target: 5, actual: 4, unit: '家', score: 81.5 }] },
  { id: 'ge-5', empId: 'user:lijh', empName: '李嘉豪', deptName: '技术售前部', postCategory: '售前', gradeLevel: '高级', periodType: '季度', periodValue: '2026-Q4', score: 93.8, rankNo: 1, status: '已完成', supervisorName: '张总监', approverName: '向总', deadlineDate: '2026-12-31', items: [{ metricId: 'km-5', metricName: '售前方案与标书产出', weight: 35, target: 18, actual: 19, unit: '份', score: 100 }, { metricId: 'km-6', metricName: '技术控标赢单率', weight: 40, target: 65, actual: 59, unit: '%', score: 90.8 }, { metricId: 'km-7', metricName: 'POC 借测验收通过率', weight: 25, target: 90, actual: 81, unit: '%', score: 90.0 }] },
  { id: 'ge-6', empId: 'u:pre2', empName: '宋泽明', deptName: '技术售前部', postCategory: '售前', gradeLevel: '中级', periodType: '季度', periodValue: '2026-Q4', score: 87.2, rankNo: 2, status: '待审批', supervisorName: '李嘉豪', approverName: '张总监', deadlineDate: '2026-12-31', items: [{ metricId: 'km-5', metricName: '售前方案与标书产出', weight: 50, target: 14, actual: 12, unit: '份', score: 85.7 }, { metricId: 'km-7', metricName: 'POC 借测验收通过率', weight: 50, target: 85, actual: 75, unit: '%', score: 88.7 }] },
  { id: 'ge-7', empId: 'u:after1', empName: '赵建国', deptName: '工程交付部', postCategory: '售后', gradeLevel: '组长', periodType: '季度', periodValue: '2026-Q4', score: 94.1, rankNo: 1, status: '已完成', supervisorName: '张总监', approverName: '向总', deadlineDate: '2026-12-31', items: [{ metricId: 'km-8', metricName: 'PMP 项目按期验收率', weight: 50, target: 95, actual: 91, unit: '%', score: 95.8 }, { metricId: 'km-9', metricName: '400/MSP 工单 SLA 达标率', weight: 30, target: 98, actual: 93, unit: '%', score: 94.9 }, { metricId: 'km-10', metricName: '客户交付满意度评分', weight: 20, target: 95, actual: 84, unit: '分', score: 88.4 }] },
  { id: 'ge-8', empId: 'u:after2', empName: '何志伟', deptName: '技服部', postCategory: '售后', gradeLevel: '中级', periodType: '季度', periodValue: '2026-Q4', score: 89.6, rankNo: 2, status: '已完成', supervisorName: '赵建国', approverName: '张总监', deadlineDate: '2026-12-31', items: [{ metricId: 'km-8', metricName: 'PMP 项目按期验收率', weight: 45, target: 92, actual: 83, unit: '%', score: 90.2 }, { metricId: 'km-9', metricName: '400/MSP 工单 SLA 达标率', weight: 55, target: 96, actual: 85.5, unit: '%', score: 89.1 }] },
  { id: 'ge-9', empId: 'user:wusq', empName: '吴思琪', deptName: '客户经营部', postCategory: '服务专员', gradeLevel: '高级', periodType: '季度', periodValue: '2026-Q4', score: 92.4, rankNo: 1, status: '已完成', supervisorName: '向总', approverName: '向总', deadlineDate: '2026-12-31', items: [{ metricId: 'km-11', metricName: '维保与订阅续费率', weight: 60, target: 88, actual: 83, unit: '%', score: 94.3 }, { metricId: 'km-12', metricName: '季度巡检与健康报告完成率', weight: 40, target: 95, actual: 85, unit: '%', score: 89.5 }] },
  { id: 'ge-10', empId: 'user:sunxm', empName: '孙晓梅', deptName: '商务运营部', postCategory: '商务', gradeLevel: '组长', periodType: '季度', periodValue: '2026-Q4', score: 96.2, rankNo: 1, status: '已完成', supervisorName: '向总', approverName: '向总', deadlineDate: '2026-12-31', items: [{ metricId: 'km-13', metricName: '合同审核一次准确率', weight: 45, target: 98, actual: 96, unit: '%', score: 98.0 }, { metricId: 'km-14', metricName: '销采过单平均处理时效', weight: 30, target: 4, actual: 3.8, unit: '小时', score: 95.0 }, { metricId: 'km-15', metricName: '超期应收催收闭环率', weight: 25, target: 90, actual: 85, unit: '%', score: 94.4 }] },
  { id: 'ge-11', empId: 'u:com2', empName: '林嘉琪', deptName: '商务运营部', postCategory: '商务', gradeLevel: '中级', periodType: '季度', periodValue: '2026-Q4', score: 88.9, rankNo: 2, status: '待审批', supervisorName: '孙晓梅', approverName: '孙晓梅', deadlineDate: '2026-12-31', items: [{ metricId: 'km-13', metricName: '合同审核一次准确率', weight: 50, target: 96, actual: 86, unit: '%', score: 89.6 }, { metricId: 'km-14', metricName: '销采过单平均处理时效', weight: 50, target: 6, actual: 5.3, unit: '小时', score: 88.2 }] },
]);

function readD10KpiMetricsLocal(): CustomKpiMetricItem[] {
  try {
    const raw = localStorage.getItem(D10_KPI_METRICS_KEY);
    if (!raw) {
      localStorage.setItem(D10_KPI_METRICS_KEY, JSON.stringify(DEFAULT_D10_KPI_METRICS));
      return DEFAULT_D10_KPI_METRICS.map((x) => ({ ...x }));
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? (parsed as CustomKpiMetricItem[])
      : DEFAULT_D10_KPI_METRICS.map((x) => ({ ...x }));
  } catch {
    return DEFAULT_D10_KPI_METRICS.map((x) => ({ ...x }));
  }
}

function writeD10KpiMetricsLocal(items: CustomKpiMetricItem[]): void {
  try {
    localStorage.setItem(D10_KPI_METRICS_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

function readD10GradedEvalsLocal(): GradedKpiEvaluationRow[] {
  try {
    const raw = localStorage.getItem(D10_GRADED_EVALS_KEY);
    if (!raw) {
      localStorage.setItem(D10_GRADED_EVALS_KEY, JSON.stringify(DEFAULT_D10_GRADED_EVALS));
      return DEFAULT_D10_GRADED_EVALS.map((x) => ({ ...x }));
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? rankGradedEvaluations(parsed as GradedKpiEvaluationRow[])
      : DEFAULT_D10_GRADED_EVALS.map((x) => ({ ...x }));
  } catch {
    return DEFAULT_D10_GRADED_EVALS.map((x) => ({ ...x }));
  }
}

function writeD10GradedEvalsLocal(items: GradedKpiEvaluationRow[]): void {
  try {
    localStorage.setItem(D10_GRADED_EVALS_KEY, JSON.stringify(rankGradedEvaluations(items)));
  } catch {
    // ignore
  }
}

export async function listCustomKpiMetrics(
  postCategory?: string,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<CustomKpiMetricItem[]>> {
  const filterFn = (list: CustomKpiMetricItem[]) =>
    !postCategory || postCategory === '全部'
      ? list
      : list.filter((m) => m.postCategory === postCategory || m.postCategory === '通用');

  const local = filterFn(readD10KpiMetricsLocal());
  if (API_MODE !== 'remote') return { data: local, source: 'mock' };
  try {
    const qs = buildQueryString({ postCategory });
    const res = await request<{ items?: CustomKpiMetricItem[] } | CustomKpiMetricItem[]>(
      `/analytics/kpi/metrics${qs}`,
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : local;
    return { data: filterFn(items), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function saveKpiMetric(
  payload: Omit<CustomKpiMetricItem, 'id'> & { id?: string }
): Promise<AnalyticsApiResult<CustomKpiMetricItem>> {
  const current = readD10KpiMetricsLocal();
  const next: CustomKpiMetricItem = {
    ...payload,
    id: payload.id || `km-custom-${Date.now()}`,
    code: payload.code.trim().toUpperCase(),
    name: payload.name.trim(),
  };
  const exists = current.some((x) => x.id === next.id);
  const updatedLocal = exists ? current.map((x) => (x.id === next.id ? next : x)) : [next, ...current];
  writeD10KpiMetricsLocal(updatedLocal);
  if (API_MODE !== 'remote') {
    return { data: next, source: 'mock' };
  }
  const url = payload.id ? `/analytics/kpi/metrics/${encodeURIComponent(payload.id)}` : '/analytics/kpi/metrics';
  try {
    const res = await request<CustomKpiMetricItem>(url, {
      method: payload.id ? 'PUT' : 'POST',
      body: JSON.stringify(next),
    });
    return { data: res.data || next, source: 'remote' };
  } catch (err) {
    return { data: next, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function deleteCustomKpiMetric(id: string): Promise<AnalyticsApiResult<boolean>> {
  writeD10KpiMetricsLocal(readD10KpiMetricsLocal().filter((x) => x.id !== id));
  if (API_MODE !== 'remote') {
    return { data: true, source: 'mock' };
  }
  try {
    await request<unknown>(`/analytics/kpi/metrics/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return { data: true, source: 'remote' };
  } catch (err) {
    return { data: true, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function listGradedKpiEvaluations(
  params: {
    postCategory?: string;
    gradeLevel?: string;
    periodType?: string;
    periodValue?: string;
  } = {},
  signal?: AbortSignal
): Promise<AnalyticsApiResult<GradedKpiEvaluationRow[]>> {
  const filterFn = (list: GradedKpiEvaluationRow[]) =>
    rankGradedEvaluations(
      list.filter((row) => {
        if (params.postCategory && params.postCategory !== '全部' && row.postCategory !== params.postCategory) {
          return false;
        }
        if (params.gradeLevel && params.gradeLevel !== '全部' && row.gradeLevel !== params.gradeLevel) {
          return false;
        }
        if (params.periodType && params.periodType !== '全部' && row.periodType !== params.periodType) {
          return false;
        }
        return true;
      })
    );

  const local = filterFn(readD10GradedEvalsLocal());
  if (API_MODE !== 'remote') return { data: local, source: 'mock' };
  try {
    const qs = buildQueryString(params);
    const res = await request<{ items?: GradedKpiEvaluationRow[] } | GradedKpiEvaluationRow[]>(
      `/analytics/kpi/graded-evaluations${qs}`,
      { method: 'GET', signal }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : local;
    return { data: filterFn(items), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function createGradedKpiEvaluation(payload: {
  empId: string;
  empName: string;
  deptName: string;
  postCategory: KpiPostCategory;
  gradeLevel: KpiGradeLevel;
  periodType: KpiPeriodType;
  periodValue: string;
  supervisorName: string;
  approverName: string;
  deadlineDate: string;
  items: { metricId: string; metricName: string; weight: number; target: number; actual: number; unit: string }[];
}): Promise<AnalyticsApiResult<GradedKpiEvaluationRow>> {
  const totalWeight = Math.max(1, payload.items.reduce((s, it) => s + it.weight, 0));
  const scoredItems: GradedKpiEvaluationItemScore[] = payload.items.map((it) => {
    const ratio = it.target > 0 ? Math.min(1.15, it.actual / it.target) : 0.85;
    return { ...it, score: safeRound(ratio * 100, 1) };
  });
  const totalScore = safeRound(
    scoredItems.reduce((s, it) => s + (it.score * it.weight) / totalWeight, 0),
    1
  );

  const created: GradedKpiEvaluationRow = {
    id: `ge-${Date.now()}`,
    empId: payload.empId,
    empName: payload.empName,
    deptName: payload.deptName,
    postCategory: payload.postCategory,
    gradeLevel: payload.gradeLevel,
    periodType: payload.periodType,
    periodValue: payload.periodValue,
    score: totalScore,
    rankNo: 1,
    status: '考核中',
    supervisorName: payload.supervisorName || '部门主管',
    approverName: payload.approverName || '向总',
    deadlineDate: payload.deadlineDate,
    items: scoredItems,
  };

  if (API_MODE !== 'remote') {
    const updated = rankGradedEvaluations([created, ...readD10GradedEvalsLocal()]);
    writeD10GradedEvalsLocal(updated);
    const ranked = updated.find((x) => x.id === created.id) || created;
    return { data: ranked, source: 'mock' };
  }
  const res = await request<GradedKpiEvaluationRow>('/analytics/kpi/graded-evaluations', {
    method: 'POST',
    body: JSON.stringify(created),
  });
  return { data: res.data || created, source: 'remote' };
}

// --- D10 人员业务分析 9 表统一查询引擎 ---

export type StaffBusinessReportType =
  | 'presales'
  | 'aftersales'
  | 'commerce'
  | 'sales_perf'
  | 'sales_profit'
  | 'perf_yoy'
  | 'opp_yoy'
  | 'team_group'
  | 'product_line';

export const STAFF_BUSINESS_REPORT_DEFS: readonly {
  key: StaffBusinessReportType;
  label: string;
  group: string;
}[] = [
  { key: 'presales', label: '售前业绩统计', group: '岗位业绩' },
  { key: 'aftersales', label: '售后业绩统计', group: '岗位业绩' },
  { key: 'commerce', label: '商务业绩统计', group: '岗位业绩' },
  { key: 'sales_perf', label: '销售业绩报表', group: '销售分析' },
  { key: 'sales_profit', label: '销售利润排名', group: '销售分析' },
  { key: 'perf_yoy', label: '业绩同比分析', group: '同比趋势' },
  { key: 'opp_yoy', label: '商机同比分析', group: '同比趋势' },
  { key: 'team_group', label: '小组情况分析', group: '组织经营' },
  { key: 'product_line', label: '产品线销售统计', group: '产品结构' },
] as const;

export interface StaffBusinessReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
  format?: 'text' | 'wan' | 'pct' | 'count' | 'signed_pct';
}

export interface StaffBusinessReportData {
  reportType: StaffBusinessReportType;
  title: string;
  columns: StaffBusinessReportColumn[];
  rows: Record<string, string | number>[];
  summary: { label: string; value: string; tone?: 'brand' | 'emerald' | 'amber' | 'rose' }[];
  departments: string[];
  staffs: string[];
}

function buildLocalStaffBusinessReport(params: {
  reportType: StaffBusinessReportType;
  year: number;
  quarter?: string;
  deptId?: string;
  userId?: string;
}): StaffBusinessReportData {
  const qScale =
    params.quarter && params.quarter !== 'ALL' && params.quarter !== '全部' ? 0.27 : 1;
  const yScale = params.year === 2026 ? 1 : params.year > 2026 ? 1.12 : 0.88;
  const scale = (n: number) => safeRound(n * qScale * yScale, 1);

  const tables: Record<
    StaffBusinessReportType,
    { title: string; columns: StaffBusinessReportColumn[]; rows: Record<string, string | number>[] }
  > = {
    presales: {
      title: '售前业绩统计',
      columns: [
        { key: 'staffName', label: '售前架构师' },
        { key: 'deptName', label: '所属部门' },
        { key: 'projectCount', label: '支撑项目数', align: 'right', format: 'count' },
        { key: 'solutionCount', label: '方案/标书数', align: 'right', format: 'count' },
        { key: 'pocCount', label: 'POC 测试数', align: 'right', format: 'count' },
        { key: 'wonAmount', label: '赢单支撑额(万)', align: 'right', format: 'wan' },
        { key: 'winRate', label: '技术赢单率', align: 'right', format: 'pct' },
      ],
      rows: [
        { staffName: '李嘉豪', deptName: '技术售前部', projectCount: 24, solutionCount: 19, pocCount: 11, wonAmount: scale(1860), winRate: 68.5 },
        { staffName: '宋泽明', deptName: '技术售前部', projectCount: 19, solutionCount: 15, pocCount: 8, wonAmount: scale(1340), winRate: 61.2 },
        { staffName: '郭伟林', deptName: '技术售前部', projectCount: 16, solutionCount: 12, pocCount: 7, wonAmount: scale(1085), winRate: 58.4 },
        { staffName: '彭思宇', deptName: '技术售前部', projectCount: 14, solutionCount: 11, pocCount: 6, wonAmount: scale(910), winRate: 54.0 },
      ],
    },
    aftersales: {
      title: '售后业绩统计',
      columns: [
        { key: 'staffName', label: '交付/售后工程师' },
        { key: 'deptName', label: '所属部门' },
        { key: 'deliveryCount', label: '交付验收项目', align: 'right', format: 'count' },
        { key: 'ticketClosed', label: '闭环工单数', align: 'right', format: 'count' },
        { key: 'slaRate', label: 'SLA 达标率', align: 'right', format: 'pct' },
        { key: 'renewalAssist', label: '协助续费额(万)', align: 'right', format: 'wan' },
        { key: 'csat', label: '客户满意度', align: 'right', format: 'pct' },
      ],
      rows: [
        { staffName: '赵建国', deptName: '工程交付部', deliveryCount: 18, ticketClosed: 64, slaRate: 97.6, renewalAssist: scale(420), csat: 96.4 },
        { staffName: '何志伟', deptName: '技服部', deliveryCount: 14, ticketClosed: 92, slaRate: 96.2, renewalAssist: scale(315), csat: 95.0 },
        { staffName: '邓超群', deptName: '工程交付部', deliveryCount: 12, ticketClosed: 58, slaRate: 94.8, renewalAssist: scale(268), csat: 93.5 },
        { staffName: '梁志强', deptName: '技服部', deliveryCount: 10, ticketClosed: 79, slaRate: 93.1, renewalAssist: scale(195), csat: 92.8 },
      ],
    },
    commerce: {
      title: '商务业绩统计',
      columns: [
        { key: 'staffName', label: '商务专员' },
        { key: 'deptName', label: '所属部门' },
        { key: 'salesCount', label: '审核销售单', align: 'right', format: 'count' },
        { key: 'purchaseCount', label: '处理采购单', align: 'right', format: 'count' },
        { key: 'abnormalHandled', label: '异常处置数', align: 'right', format: 'count' },
        { key: 'collectionAmount', label: '核销回款额(万)', align: 'right', format: 'wan' },
        { key: 'accuracyRate', label: '一次通过率', align: 'right', format: 'pct' },
      ],
      rows: [
        { staffName: '孙晓梅', deptName: '商务运营部', salesCount: 46, purchaseCount: 38, abnormalHandled: 12, collectionAmount: scale(2480), accuracyRate: 97.8 },
        { staffName: '林嘉琪', deptName: '商务运营部', salesCount: 39, purchaseCount: 32, abnormalHandled: 9, collectionAmount: scale(1960), accuracyRate: 95.4 },
        { staffName: '陈思远', deptName: '商务运营部', salesCount: 34, purchaseCount: 27, abnormalHandled: 8, collectionAmount: scale(1610), accuracyRate: 94.1 },
        { staffName: '周雯静', deptName: '商务运营部', salesCount: 28, purchaseCount: 23, abnormalHandled: 6, collectionAmount: scale(1290), accuracyRate: 96.0 },
      ],
    },
    sales_perf: {
      title: '销售业绩报表',
      columns: [
        { key: 'staffName', label: '销售代表' },
        { key: 'deptName', label: '销售部门' },
        { key: 'targetAmount', label: '业绩目标(万)', align: 'right', format: 'wan' },
        { key: 'signedAmount', label: '签约实绩(万)', align: 'right', format: 'wan' },
        { key: 'receivedAmount', label: '实收回款(万)', align: 'right', format: 'wan' },
        { key: 'achievePct', label: '目标达成率', align: 'right', format: 'pct' },
        { key: 'channelCount', label: '活跃渠道数', align: 'right', format: 'count' },
      ],
      rows: [
        { staffName: '陈志远', deptName: '销售一部', targetAmount: scale(1400), signedAmount: scale(1324), receivedAmount: scale(1148), achievePct: 94.6, channelCount: 18 },
        { staffName: '周凯明', deptName: '销售二部', targetAmount: scale(1115), signedAmount: scale(1138), receivedAmount: scale(982), achievePct: 102.1, channelCount: 15 },
        { staffName: '王海洋', deptName: '销售一部', targetAmount: scale(1125), signedAmount: scale(992), receivedAmount: scale(865), achievePct: 88.2, channelCount: 14 },
        { staffName: '方明', deptName: '销售一部', targetAmount: scale(930), signedAmount: scale(742), receivedAmount: scale(650), achievePct: 79.8, channelCount: 11 },
        { staffName: '刘威', deptName: '销售三部', targetAmount: scale(740), signedAmount: scale(675), receivedAmount: scale(590), achievePct: 91.2, channelCount: 10 },
        { staffName: '郑浩', deptName: '销售四部', targetAmount: scale(678), signedAmount: scale(558), receivedAmount: scale(472), achievePct: 82.3, channelCount: 9 },
      ],
    },
    sales_profit: {
      title: '销售利润排名',
      columns: [
        { key: 'staffName', label: '销售代表' },
        { key: 'deptName', label: '销售部门' },
        { key: 'signedAmount', label: '含税签约额(万)', align: 'right', format: 'wan' },
        { key: 'costAmount', label: '采购与资金成本(万)', align: 'right', format: 'wan' },
        { key: 'netProfit', label: '实际净利润(万)', align: 'right', format: 'wan' },
        { key: 'profitRate', label: '净利率', align: 'right', format: 'pct' },
      ],
      rows: [
        { staffName: '陈志远', deptName: '销售一部', signedAmount: scale(1324), costAmount: scale(1018), netProfit: scale(306), profitRate: 23.1 },
        { staffName: '周凯明', deptName: '销售二部', signedAmount: scale(1138), costAmount: scale(885), netProfit: scale(253), profitRate: 22.2 },
        { staffName: '王海洋', deptName: '销售一部', signedAmount: scale(992), costAmount: scale(784), netProfit: scale(208), profitRate: 21.0 },
        { staffName: '刘威', deptName: '销售三部', signedAmount: scale(675), costAmount: scale(538), netProfit: scale(137), profitRate: 20.3 },
        { staffName: '方明', deptName: '销售一部', signedAmount: scale(742), costAmount: scale(612), netProfit: scale(130), profitRate: 17.5 },
        { staffName: '郑浩', deptName: '销售四部', signedAmount: scale(558), costAmount: scale(452), netProfit: scale(106), profitRate: 19.0 },
      ],
    },
    perf_yoy: {
      title: '业绩同比分析',
      columns: [
        { key: 'staffName', label: '部门 / 区域' },
        { key: 'deptName', label: '归属大区' },
        { key: 'lastYearAmount', label: '去年同期(万)', align: 'right', format: 'wan' },
        { key: 'thisYearAmount', label: '本年实绩(万)', align: 'right', format: 'wan' },
        { key: 'deltaAmount', label: '同比增量(万)', align: 'right', format: 'wan' },
        { key: 'yoyPct', label: '同比增长率', align: 'right', format: 'signed_pct' },
      ],
      rows: [
        { staffName: '销售一部（深圳）', deptName: '深圳大区', lastYearAmount: scale(2680), thisYearAmount: scale(3058), deltaAmount: scale(378), yoyPct: 14.1 },
        { staffName: '销售二部（广佛）', deptName: '广佛大区', lastYearAmount: scale(1610), thisYearAmount: scale(1865), deltaAmount: scale(255), yoyPct: 15.8 },
        { staffName: '销售三部（珠中）', deptName: '珠海大区', lastYearAmount: scale(960), thisYearAmount: scale(1042), deltaAmount: scale(82), yoyPct: 8.5 },
        { staffName: '销售四部（粤东惠河）', deptName: '粤东大区', lastYearAmount: scale(890), thisYearAmount: scale(862), deltaAmount: scale(-28), yoyPct: -3.1 },
      ],
    },
    opp_yoy: {
      title: '商机同比分析',
      columns: [
        { key: 'staffName', label: '销售代表' },
        { key: 'deptName', label: '所属部门' },
        { key: 'lastOppCount', label: '去年商机数', align: 'right', format: 'count' },
        { key: 'thisOppCount', label: '本年商机数', align: 'right', format: 'count' },
        { key: 'oppAmount', label: '在途商机额(万)', align: 'right', format: 'wan' },
        { key: 'yoyPct', label: '商机额同比', align: 'right', format: 'signed_pct' },
      ],
      rows: [
        { staffName: '陈志远', deptName: '销售一部', lastOppCount: 31, thisOppCount: 38, oppAmount: scale(2140), yoyPct: 22.6 },
        { staffName: '周凯明', deptName: '销售二部', lastOppCount: 25, thisOppCount: 32, oppAmount: scale(1780), yoyPct: 18.4 },
        { staffName: '王海洋', deptName: '销售一部', lastOppCount: 28, thisOppCount: 30, oppAmount: scale(1520), yoyPct: 9.2 },
        { staffName: '方明', deptName: '销售一部', lastOppCount: 22, thisOppCount: 21, oppAmount: scale(1080), yoyPct: -4.5 },
        { staffName: '刘威', deptName: '销售三部', lastOppCount: 18, thisOppCount: 23, oppAmount: scale(940), yoyPct: 16.8 },
      ],
    },
    team_group: {
      title: '小组情况分析',
      columns: [
        { key: 'staffName', label: '业务小组' },
        { key: 'deptName', label: '所属部门' },
        { key: 'headcount', label: '在岗人数', align: 'right', format: 'count' },
        { key: 'targetAmount', label: '小组目标(万)', align: 'right', format: 'wan' },
        { key: 'actualAmount', label: '小组完成(万)', align: 'right', format: 'wan' },
        { key: 'perCapita', label: '人均产值(万)', align: 'right', format: 'wan' },
        { key: 'achievePct', label: '小组达成率', align: 'right', format: 'pct' },
      ],
      rows: [
        { staffName: '深圳大客户一组', deptName: '销售一部', headcount: 6, targetAmount: scale(2525), actualAmount: scale(2316), perCapita: scale(386), achievePct: 91.7 },
        { staffName: '广州政企渠道组', deptName: '销售二部', headcount: 5, targetAmount: scale(1935), actualAmount: scale(1865), perCapita: scale(373), achievePct: 96.4 },
        { staffName: '深圳渠道拓展二组', deptName: '销售一部', headcount: 5, targetAmount: scale(1530), actualAmount: scale(1194), perCapita: scale(238.8), achievePct: 78.0 },
        { staffName: '珠海横琴渠道组', deptName: '销售三部', headcount: 4, targetAmount: scale(1250), actualAmount: scale(1042), perCapita: scale(260.5), achievePct: 83.4 },
        { staffName: '粤东惠河渠道组', deptName: '销售四部', headcount: 4, targetAmount: scale(1133), actualAmount: scale(862), perCapita: scale(215.5), achievePct: 76.1 },
      ],
    },
    product_line: {
      title: '产品线销售统计',
      columns: [
        { key: 'staffName', label: '产品线' },
        { key: 'deptName', label: '主力品牌' },
        { key: 'dealCount', label: '成交单数', align: 'right', format: 'count' },
        { key: 'targetAmount', label: '年度目标(万)', align: 'right', format: 'wan' },
        { key: 'signedAmount', label: '实际签约(万)', align: 'right', format: 'wan' },
        { key: 'achievePct', label: '达成率', align: 'right', format: 'pct' },
      ],
      rows: [
        { staffName: '大安全', deptName: '深信服 / 天融信 / 长亭', dealCount: 48, targetAmount: scale(2170), signedAmount: scale(1985), achievePct: 91.5 },
        { staffName: '大云', deptName: '华为 / 深信服 / 阿里云', dealCount: 34, targetAmount: scale(1720), signedAmount: scale(1540), achievePct: 89.5 },
        { staffName: 'MSS', deptName: '深信服 / 众安服务', dealCount: 26, targetAmount: scale(890), signedAmount: scale(842), achievePct: 94.6 },
        { staffName: 'SASE', deptName: '深信服', dealCount: 22, targetAmount: scale(813), signedAmount: scale(728), achievePct: 89.5 },
        { staffName: 'EDS', deptName: 'IP-guard / 华为', dealCount: 29, targetAmount: scale(730), signedAmount: scale(648), achievePct: 88.8 },
        { staffName: '服务续费', deptName: '全品牌维保', dealCount: 41, targetAmount: scale(665), signedAmount: scale(632), achievePct: 95.0 },
        { staffName: '众安服务包', deptName: '众安原厂服务', dealCount: 33, targetAmount: scale(530), signedAmount: scale(476), achievePct: 89.8 },
        { staffName: 'SaaS', deptName: '阿里云 / 长亭', dealCount: 19, targetAmount: scale(460), signedAmount: scale(392), achievePct: 85.2 },
      ],
    },
  };

  const def = tables[params.reportType];
  const allRows = def.rows;
  const departments = Array.from(new Set(allRows.map((r) => String(r.deptName || ''))));
  const staffs = Array.from(new Set(allRows.map((r) => String(r.staffName || ''))));

  const rows = allRows.filter((r) => {
    if (params.deptId && params.deptId !== '全部' && String(r.deptName) !== params.deptId) return false;
    if (params.userId && params.userId !== '全部' && String(r.staffName) !== params.userId) return false;
    return true;
  });

  const numericCol = def.columns.find((c) => c.format === 'wan');
  const pctCol = def.columns.find((c) => c.format === 'pct' || c.format === 'signed_pct');
  const totalWan = numericCol
    ? safeRound(rows.reduce((s, r) => s + Number(r[numericCol.key] || 0), 0), 1)
    : 0;
  const avgPct =
    pctCol && rows.length > 0
      ? safeRound(rows.reduce((s, r) => s + Number(r[pctCol.key] || 0), 0) / rows.length, 1)
      : 0;

  return {
    reportType: params.reportType,
    title: def.title,
    columns: def.columns,
    rows,
    summary: [
      { label: '统计对象', value: `${rows.length} 项`, tone: 'brand' },
      ...(numericCol
        ? [{ label: `${numericCol.label.replace('(万)', '')}合计`, value: `¥${totalWan.toLocaleString('zh-CN')}万`, tone: 'emerald' as const }]
        : []),
      ...(pctCol
        ? [{ label: `平均${pctCol.label}`, value: `${avgPct}%`, tone: avgPct >= 85 ? ('emerald' as const) : ('amber' as const) }]
        : []),
    ],
    departments,
    staffs,
  };
}

export async function getStaffBusinessReport(
  params: {
    reportType: StaffBusinessReportType;
    year: number;
    quarter?: string;
    deptId?: string;
    userId?: string;
  },
  signal?: AbortSignal
): Promise<AnalyticsApiResult<StaffBusinessReportData>> {
  const local = buildLocalStaffBusinessReport(params);
  if (API_MODE !== 'remote') return { data: local, source: 'mock' };
  try {
    const qs = buildQueryString(params);
    const res = await request<StaffBusinessReportData>(`/analytics/staff-business-reports${qs}`, {
      method: 'GET',
      signal,
    });
    if (res.data?.rows) return { data: res.data, source: 'remote' };
    return { data: local, source: 'fallback' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}
