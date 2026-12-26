import { API_MODE, request } from '@/services/http';
import { INITIAL_LEADS } from '@/mock/hubSeedData';
import { INITIAL_PROJECTS, ORG_EMPLOYEES } from '@/mock/businessData';
import {
  ACTIVE_PROJECT_STAGES,
  STAGE_STAY_THRESHOLDS,
  STAGE_WIN_RATE,
  type ProjectStageName,
} from '@/config/salesSevenSteps';
import type { SalesMethodologyConfig } from '@/config/salesMethodology';
import { getTodayStr } from '@/utils/date';
import type {
  EquipmentLineItem,
  LeadItem,
  ProjectRecord,
  SalesTargetRecord,
} from '@/types/oa';

/* ============================================================================
 * M07 · 线索池公海转化与销售项目管理 API 服务层（双模：mock | remote）
 * ========================================================================== */

export const SALES_PROJECT_ENDPOINTS = {
  leads: '/sales/leads',
  leadClaim: (id: string) => `/sales/leads/${encodeURIComponent(id)}/claim`,
  leadComments: (id: string) => `/sales/leads/${encodeURIComponent(id)}/comments`,
  leadConvert: (id: string) => `/sales/leads/${encodeURIComponent(id)}/convert`,
  projects: '/sales/projects',
  projectById: (id: string) => `/sales/projects/${encodeURIComponent(id)}`,
  projectsBoard: '/sales/projects/board',
  funnel: '/sales/funnel',
  warnings: '/sales/warnings',
} as const;

export type ApiDataSource = 'remote' | 'mock' | 'fallback';

export interface SalesApiResult<T> {
  data: T;
  source: ApiDataSource;
  fallbackReason?: string;
}

export type PoolType = '必签' | '可控' | '参与';
export type ProjectStatusTab = '跟单中' | '签约' | '丢单' | '全部';
export type RhythmBucket = 'all' | 'thisWeek' | 'nextWeek' | 'thisMonth';
export type EscalationLevel = 'platform' | 'analysis' | 'normal';

export interface ListLeadsParams {
  tab?: 'pool' | 'mine' | 'all';
  currentUser?: string;
  keyword?: string;
  source?: string;
  status?: LeadItem['status'] | '全部';
  page?: number;
  pageSize?: number;
}

export interface CreateLeadPayload {
  customer: string;
  source: string;
  note?: string;
}

export interface ClaimLeadOptions {
  operator?: string;
  currentLeads?: LeadItem[];
}

export interface ClaimLeadResult {
  ok: boolean;
  conflict?: boolean;
  duplicateInFlight?: boolean;
  claimedBy?: string;
  message: string;
  data?: LeadItem;
  source: ApiDataSource;
}

export interface LeadCommentResult {
  leadId: string;
  entry: string;
  createdAt: string;
}

export interface ConvertLeadPayload {
  projectName: string;
  customerName?: string;
  brand: ProjectRecord['brand'];
  expectedAmount: number;
  expectedSignDate?: string;
  riskType?: ProjectRecord['riskType'];
  winStatus?: PoolType;
  items?: EquipmentLineItem[];
  strategyPlan?: string;
  operator?: string;
}

export interface ConvertLeadResult {
  leadId: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  customerName: string;
  brand: string;
  expectedAmount: number;
  items?: EquipmentLineItem[];
}

export interface ProjectsBoardQueryParams {
  statusTab?: ProjectStatusTab;
  keyword?: string;
  dept?: string;
  owner?: string;
  customer?: string;
  brand?: string;
  stage?: string;
  riskType?: string;
  followMode?: string;
  projectType?: string;
  driver?: string;
  source?: string;
  loanStatus?: string;
  rhythmBucket?: RhythmBucket;
  dateStart?: string;
  dateEnd?: string;
  onlyKeyProject?: boolean;
  onlyStagnantEscalation?: boolean;
  sortBy?: 'amount' | 'date';
  warnDays?: number;
  escalationDays?: number;
}

export interface RhythmWindowMetrics {
  count: number;
  wan: number;
}

export interface PoolGroupSummary {
  key: PoolType;
  rows: ProjectRecord[];
  count: number;
  amountWan: number;
  sharePct: number;
}

export interface UnifiedFunnelStage {
  stage: Exclude<ProjectStageName, '丢单/取消'>;
  winRate: number;
  count: number;
  amountWan: number;
  weightedAmountWan: number;
}

export interface ProjectsBoardMetrics {
  signedWan: number;
  targetWan: number;
  achievePct: number;
  rawTotalWan: number;
  weightedWan: number;
  weightedRatioPct: number;
  thisWeek: RhythmWindowMetrics;
  nextWeek: RhythmWindowMetrics;
  thisMonth: RhythmWindowMetrics;
  reviewWeekCnt: number;
  reviewWeekWan: number;
  reviewMonthCnt: number;
  reviewMonthWan: number;
  reviewCurrentCnt: number;
  reviewCurrentWan: number;
}

export interface EscalationSummary {
  over30: ProjectRecord[];
  over14: ProjectRecord[];
  healthyActive: ProjectRecord[];
  ironActive: ProjectRecord[];
  totalEscalated: number;
}

export interface ProjectsBoardResponse {
  filtered: ProjectRecord[];
  pools: Record<PoolType, PoolGroupSummary>;
  metrics: ProjectsBoardMetrics;
  funnel: UnifiedFunnelStage[];
  escalation: EscalationSummary;
  rhythmDates: ResolvedRhythmWindows;
}

export type CreateProjectPayload = Omit<ProjectRecord, 'id' | 'code'>;

export interface QuickUpdateProjectPayload {
  strategyPlan?: string;
  nextPlan?: string;
  winStatus?: PoolType;
  riskType?: ProjectRecord['riskType'];
  stage?: ProjectStageName;
}

export interface QuickUpdateProjectResult {
  id: string;
  patch: Partial<ProjectRecord>;
  updatedAt: string;
}

export interface SalesFunnelParams {
  dept?: string;
  owner?: string;
  brand?: string;
  dateStart?: string;
  dateEnd?: string;
}

export interface UnifiedSalesFunnelData {
  stages: UnifiedFunnelStage[];
  totalCount: number;
  totalAmountWan: number;
  totalWeightedWan: number;
}

export interface StagnationAlertsParams {
  dept?: string;
  owner?: string;
  warnDays?: number;
  escalationDays?: number;
  limit?: number;
}

export interface StagnationAlertItem {
  project: ProjectRecord;
  stageStayDays: number;
  stagnantDays: number;
  escalationLevel: EscalationLevel;
}

export interface StageStagnationAlertsData {
  warnDays: number;
  escalationDays: number;
  platformAlerts: StagnationAlertItem[];
  analysisAlerts: StagnationAlertItem[];
  stageStagnantList: StagnationAlertItem[];
  unfollowedList: StagnationAlertItem[];
  summary: {
    totalActive: number;
    platformCount: number;
    analysisCount: number;
    unfollowedOver7Count: number;
    atRiskAmountWan: number;
  };
}

export interface ResolvedRhythmWindows {
  today: string;
  thisWeekStart: string;
  thisWeekEnd: string;
  nextWeekStart: string;
  nextWeekEnd: string;
  thisMonthStart: string;
  thisMonthEnd: string;
  recentWeekStart: string;
  quarterStart: string;
  quarterEnd: string;
}

/* ============================================================================
 * 公共精确计算与辅助工具
 * ========================================================================== */

const inFlightClaimIds = new Set<string>();
const lastClaimAttemptAt = new Map<string, number>();
const CLAIM_DEBOUNCE_MS = 600;

const EMP_DEPT_LOOKUP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  ORG_EMPLOYEES.forEach((e) => map.set(e.name, e.dept));
  return map;
})();

/**
 * 整数分精确累加多行产品设备明细金额，彻底规避 IEEE-754 浮点精度漂移
 */
export function calculateEquipmentTotal(
  items: ReadonlyArray<Pick<EquipmentLineItem, 'qty' | 'unitPrice'>>
): number {
  let totalCents = 0;
  for (const item of items) {
    const qty = Number.isFinite(item.qty) && item.qty > 0 ? item.qty : 0;
    const price = Number.isFinite(item.unitPrice) && item.unitPrice > 0 ? item.unitPrice : 0;
    totalCents += Math.round(qty * Math.round(price * 100));
  }
  return Number((totalCents / 100).toFixed(2));
}

/**
 * 除零安全比率计算
 */
export function safeRate(numerator: number, denominator: number, decimals = 1): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  const value = (Math.max(0, numerator) / denominator) * 100;
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(decimals));
}

export function getProjectStageStayDays(project: Pick<ProjectRecord, 'stageStayDays' | 'stagnantDays'>): number {
  return Math.max(0, project.stageStayDays ?? project.stagnantDays ?? 0);
}

export function classifyEscalationLevel(
  project: Pick<ProjectRecord, 'projectStatus' | 'stageStayDays' | 'stagnantDays'>,
  warnDays: number = STAGE_STAY_THRESHOLDS.analysisMeetingDays,
  escalationDays: number = STAGE_STAY_THRESHOLDS.regionalPlatformDays
): EscalationLevel {
  if (project.projectStatus !== '跟单中') return 'normal';
  const stay = getProjectStageStayDays(project);
  if (stay >= escalationDays) return 'platform';
  if (stay >= warnDays) return 'analysis';
  return 'normal';
}

export function getStageWinRate(
  stage: ProjectStageName,
  methodologyConfig?: SalesMethodologyConfig
): number {
  const custom = methodologyConfig?.stages.find((s) => s.stageKey === stage);
  if (custom) return custom.winRate;
  return STAGE_WIN_RATE[stage] ?? 0;
}

function parseIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((n) => Number(n));
  return new Date(y || 2026, (m || 12) - 1, d || 26);
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(base: Date, offset: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  return next;
}

/**
 * 解析本周 / 下周 / 本月 / 本季度时间窗口：
 * - remote 模式始终以当前实时日期为锚点；
 * - mock 模式下若当前浏览器自然月暂无演示商机，则自动锚定到演示数据基准日（2026-12-26），避免指标坍缩为 0。
 */
export function resolveRhythmWindows(
  projects: ProjectRecord[],
  referenceDateStr?: string
): ResolvedRhythmWindows {
  const realToday = referenceDateStr || getTodayStr();
  let anchorStr = realToday;

  if (!referenceDateStr && API_MODE !== 'remote' && projects.length > 0) {
    const currentYm = realToday.slice(0, 7);
    const hasCurrentMonth = projects.some((p) => p.expectedSignDate?.startsWith(currentYm));
    if (!hasCurrentMonth) {
      const hasDemoMonth = projects.some((p) => p.expectedSignDate?.startsWith('2026-12'));
      if (hasDemoMonth) {
        anchorStr = '2026-12-26';
      }
    }
  }

  const anchor = parseIsoDate(anchorStr);
  const weekday = anchor.getDay(); // 0=Sun..6=Sat
  const offsetToMonday = weekday === 0 ? -6 : 1 - weekday;
  const monday = addDays(anchor, offsetToMonday);
  const sunday = addDays(monday, 6);
  const nextMonday = addDays(monday, 7);
  const nextSunday = addDays(monday, 13);

  const year = anchor.getFullYear();
  const monthIdx = anchor.getMonth();
  const monthStart = new Date(year, monthIdx, 1);
  const monthEnd = new Date(year, monthIdx + 1, 0);

  const qStartMonth = Math.floor(monthIdx / 3) * 3;
  const qStart = new Date(year, qStartMonth, 1);
  const qEnd = new Date(year, qStartMonth + 3, 0);

  const recentWeekStart = addDays(anchor, -7);

  return {
    today: anchorStr,
    thisWeekStart: formatDate(monday),
    thisWeekEnd: formatDate(sunday),
    nextWeekStart: formatDate(nextMonday),
    nextWeekEnd: formatDate(nextSunday),
    thisMonthStart: formatDate(monthStart),
    thisMonthEnd: formatDate(monthEnd),
    recentWeekStart: formatDate(recentWeekStart),
    quarterStart: formatDate(qStart),
    quarterEnd: formatDate(qEnd),
  };
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部' && v !== 'all' && v !== false) {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function getErrorMessage(err: unknown, fallback = '服务暂不可用，已切换本地视图'): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function isClaimConflictError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('409') ||
    msg.includes('conflict') ||
    msg.includes('already') ||
    msg.includes('已被') ||
    msg.includes('认领') ||
    msg.includes('抢单')
  );
}

/* ============================================================================
 * 一、公海线索池 API（列表 / 新建 / 防并发认领 / 跟进评论 / 转立项）
 * ========================================================================== */

function filterLocalLeads(leads: LeadItem[], params: ListLeadsParams = {}): LeadItem[] {
  const kw = params.keyword?.trim().toLowerCase() || '';
  const me = params.currentUser || '';
  return leads.filter((l) => {
    if (params.tab === 'pool' && l.status !== '待认领') return false;
    if (params.tab === 'mine') {
      if (!me) return l.owner !== '-';
      if (l.owner !== me && l.salesOwner !== me) return false;
    }
    if (params.status && params.status !== '全部' && l.status !== params.status) return false;
    if (params.source && l.source !== params.source) return false;
    if (
      kw &&
      !l.customer.toLowerCase().includes(kw) &&
      !l.code.toLowerCase().includes(kw) &&
      !l.comments.some((c) => c.toLowerCase().includes(kw))
    ) {
      return false;
    }
    return true;
  });
}

/**
 * 查询公海 / 我的线索列表
 * GET /api/v1/sales/leads
 */
export async function listLeads(
  params: ListLeadsParams = {},
  fallbackLeads: LeadItem[] = INITIAL_LEADS,
  signal?: AbortSignal
): Promise<SalesApiResult<LeadItem[]>> {
  if (API_MODE !== 'remote') {
    return { data: filterLocalLeads(fallbackLeads, params), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      tab: params.tab === 'all' ? undefined : params.tab,
      keyword: params.keyword?.trim(),
      source: params.source,
      status: params.status,
      page: params.page,
      pageSize: params.pageSize,
    });
    const res = await request<LeadItem[]>(`${SALES_PROJECT_ENDPOINTS.leads}${qs}`, {
      method: 'GET',
      signal,
    });
    const list = Array.isArray(res.data) ? res.data : filterLocalLeads(fallbackLeads, params);
    return { data: list, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return {
      data: filterLocalLeads(fallbackLeads, params),
      source: 'fallback',
      fallbackReason: getErrorMessage(err),
    };
  }
}

/**
 * 新建线索进入公海待认领池
 * POST /api/v1/sales/leads
 */
export async function createLead(payload: CreateLeadPayload): Promise<SalesApiResult<LeadItem>> {
  const today = getTodayStr();
  const code = `XS-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 800 + 185)}`;
  const localItem: LeadItem = {
    id: `ld-${Date.now()}`,
    code,
    customer: payload.customer.trim(),
    source: payload.source || '主动拓展',
    status: '待认领',
    owner: '-',
    salesOwner: '-',
    createdAt: today,
    claimedAt: '-',
    comments: payload.note?.trim() ? [payload.note.trim()] : [],
  };

  if (API_MODE !== 'remote') {
    return { data: localItem, source: 'mock' };
  }

  try {
    const res = await request<LeadItem>(SALES_PROJECT_ENDPOINTS.leads, {
      method: 'POST',
      body: JSON.stringify({
        customer: localItem.customer,
        source: localItem.source,
        note: payload.note?.trim() || '',
      }),
    });
    return { data: res.data || localItem, source: 'remote' };
  } catch (err) {
    return { data: localItem, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 原子认领公海线索（带同步防重入锁 + 防连点节流 + 并发已被他人认领友好提示）
 * POST /api/v1/sales/leads/:id/claim
 */
export async function claimLead(
  id: string,
  options: ClaimLeadOptions = {}
): Promise<ClaimLeadResult> {
  const now = Date.now();
  const lastAt = lastClaimAttemptAt.get(id) ?? 0;
  if (inFlightClaimIds.has(id) || now - lastAt < CLAIM_DEBOUNCE_MS) {
    return {
      ok: false,
      duplicateInFlight: true,
      message: '正在认领中，请勿重复点击',
      source: API_MODE === 'remote' ? 'remote' : 'mock',
    };
  }

  inFlightClaimIds.add(id);
  lastClaimAttemptAt.set(id, now);

  const operator = options.operator || '向望俊';
  const today = getTodayStr();

  try {
    const existing = options.currentLeads?.find((l) => l.id === id);
    if (existing && (existing.status !== '待认领' || (existing.owner && existing.owner !== '-'))) {
      const holder = existing.owner && existing.owner !== '-' ? existing.owner : '其他同事';
      return {
        ok: false,
        conflict: true,
        claimedBy: holder,
        message: `该线索已被 ${holder} 认领，请查看其它公海线索`,
        source: API_MODE === 'remote' ? 'remote' : 'mock',
      };
    }

    const updatedLocal: LeadItem = existing
      ? { ...existing, status: '跟进中', owner: operator, salesOwner: operator, claimedAt: today }
      : {
          id,
          code: id,
          customer: '',
          source: '',
          status: '跟进中',
          owner: operator,
          salesOwner: operator,
          createdAt: today,
          claimedAt: today,
          comments: [],
        };

    if (API_MODE !== 'remote') {
      return {
        ok: true,
        message: '已认领线索，进入跟进中',
        data: updatedLocal,
        source: 'mock',
      };
    }

    try {
      const res = await request<LeadItem>(SALES_PROJECT_ENDPOINTS.leadClaim(id), {
        method: 'POST',
      });
      return {
        ok: true,
        message: '已认领线索，进入跟进中',
        data: res.data || updatedLocal,
        source: 'remote',
      };
    } catch (err) {
      if (isClaimConflictError(err)) {
        return {
          ok: false,
          conflict: true,
          message: '该线索刚刚已被其他同事认领，已为您刷新公海列表',
          source: 'remote',
        };
      }
      return {
        ok: true,
        message: '已认领线索，进入跟进中',
        data: updatedLocal,
        source: 'fallback',
      };
    }
  } finally {
    inFlightClaimIds.delete(id);
  }
}

/**
 * 新增线索跟进评论
 * POST /api/v1/sales/leads/:id/comments
 */
export async function addLeadComment(
  id: string,
  content: string,
  options: { operator?: string } = {}
): Promise<SalesApiResult<LeadCommentResult>> {
  const clean = content.trim();
  const today = getTodayStr();
  const operator = options.operator || '向望俊';
  const entry = `${operator}（${today}）：${clean}`;
  const localResult: LeadCommentResult = { leadId: id, entry, createdAt: today };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<LeadCommentResult>(SALES_PROJECT_ENDPOINTS.leadComments(id), {
      method: 'POST',
      body: JSON.stringify({ content: clean }),
    });
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 线索一键转为正式销售项目（带入客户信息与预估产品设备清单）
 * POST /api/v1/sales/leads/:id/convert
 */
export async function convertLeadToProject(
  id: string,
  payload: ConvertLeadPayload
): Promise<SalesApiResult<ConvertLeadResult>> {
  const today = getTodayStr();
  const computedAmount =
    payload.items && payload.items.length > 0
      ? calculateEquipmentTotal(payload.items)
      : Math.max(0, Number(payload.expectedAmount) || 0);

  const localResult: ConvertLeadResult = {
    leadId: id,
    projectId: `prj-${Date.now()}`,
    projectCode: `PRJ-${today.slice(0, 4)}-0${Math.floor(Math.random() * 700 + 260)}`,
    projectName: payload.projectName.trim(),
    customerName: payload.customerName || '',
    brand: payload.brand,
    expectedAmount: computedAmount,
    items: payload.items,
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<ConvertLeadResult>(SALES_PROJECT_ENDPOINTS.leadConvert(id), {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        projectName: payload.projectName.trim(),
        expectedAmount: computedAmount,
      }),
    });
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/* ============================================================================
 * 二、销售项目管理三栏手风琴驾驶舱 API（12维筛选 + 顶3卡 + 漏斗 + 行内策略）
 * ========================================================================== */

export function filterProjectsForBoard(
  projects: ProjectRecord[],
  params: ProjectsBoardQueryParams,
  options: {
    empDeptMap?: Map<string, string>;
    rhythmDates?: ResolvedRhythmWindows;
    ignoreStatus?: boolean;
    ignoreRhythm?: boolean;
    ignoreStage?: boolean;
  } = {}
): ProjectRecord[] {
  const deptMap = options.empDeptMap ?? EMP_DEPT_LOOKUP;
  const rhythm = options.rhythmDates ?? resolveRhythmWindows(projects);
  const warnDays = params.warnDays ?? STAGE_STAY_THRESHOLDS.analysisMeetingDays;
  const kw = params.keyword?.trim().toLowerCase() || '';

  const list = projects.filter((p) => {
    if (!options.ignoreStatus && params.statusTab && params.statusTab !== '全部' && p.projectStatus !== params.statusTab) {
      return false;
    }
    if (params.onlyKeyProject && !p.isKeyProject && p.operationMode !== 'ironTriangle') {
      return false;
    }
    if (
      params.onlyStagnantEscalation &&
      (p.projectStatus !== '跟单中' || getProjectStageStayDays(p) < warnDays)
    ) {
      return false;
    }
    if (params.dept && params.dept !== '全部' && deptMap.get(p.salesOwner) !== params.dept) {
      return false;
    }
    if (params.owner && params.owner !== '全部' && p.salesOwner !== params.owner) {
      return false;
    }
    if (params.brand && params.brand !== '全部' && p.brand !== params.brand) {
      return false;
    }
    if (!options.ignoreStage && params.stage && params.stage !== '全部' && p.stage !== params.stage) {
      return false;
    }
    if (params.riskType && params.riskType !== '全部' && p.riskType !== params.riskType) {
      return false;
    }
    if (params.followMode && params.followMode !== '全部' && p.followMode !== params.followMode) {
      return false;
    }
    if (params.projectType && params.projectType !== '全部' && p.projectType !== params.projectType) {
      return false;
    }
    if (params.customer && params.customer !== '全部' && p.customerName !== params.customer) {
      return false;
    }
    if (params.driver && params.driver !== '全部' && p.driver !== params.driver) {
      return false;
    }
    if (params.source && params.source !== '全部' && p.source !== params.source) {
      return false;
    }
    if (params.loanStatus && params.loanStatus !== '全部' && p.loanStatus !== params.loanStatus) {
      return false;
    }
    if (!options.ignoreRhythm && params.rhythmBucket && params.rhythmBucket !== 'all') {
      if (
        params.rhythmBucket === 'thisWeek' &&
        (p.expectedSignDate < rhythm.thisWeekStart || p.expectedSignDate > rhythm.thisWeekEnd)
      ) {
        return false;
      }
      if (
        params.rhythmBucket === 'nextWeek' &&
        (p.expectedSignDate < rhythm.nextWeekStart || p.expectedSignDate > rhythm.nextWeekEnd)
      ) {
        return false;
      }
      if (
        params.rhythmBucket === 'thisMonth' &&
        (p.expectedSignDate < rhythm.thisMonthStart || p.expectedSignDate > rhythm.thisMonthEnd)
      ) {
        return false;
      }
    }
    if (params.dateStart && p.expectedSignDate < params.dateStart) return false;
    if (params.dateEnd && p.expectedSignDate > params.dateEnd) return false;
    if (
      kw &&
      !p.name.toLowerCase().includes(kw) &&
      !p.customerName.toLowerCase().includes(kw) &&
      !p.code.toLowerCase().includes(kw) &&
      !(p.ironTriangleCode || '').toLowerCase().includes(kw)
    ) {
      return false;
    }
    return true;
  });

  const sortBy = params.sortBy ?? 'amount';
  return [...list].sort((a, b) =>
    sortBy === 'date'
      ? a.expectedSignDate.localeCompare(b.expectedSignDate)
      : b.expectedAmount - a.expectedAmount
  );
}

/**
 * 纯函数同源计算三栏手风琴驾驶舱全量快照（顶3卡 / 7阶漏斗 / 必签可控参与三池 / 停滞升级统计）
 */
export function computeProjectsBoardSnapshot(
  projects: ProjectRecord[],
  targets: SalesTargetRecord[],
  params: ProjectsBoardQueryParams,
  options: {
    methodologyConfig?: SalesMethodologyConfig;
    empDeptMap?: Map<string, string>;
  } = {}
): ProjectsBoardResponse {
  const empDeptMap = options.empDeptMap ?? EMP_DEPT_LOOKUP;
  const rhythmDates = resolveRhythmWindows(projects);
  const warnDays = params.warnDays ?? options.methodologyConfig?.stageWarnDays ?? STAGE_STAY_THRESHOLDS.analysisMeetingDays;
  const escalationDays =
    params.escalationDays ??
    options.methodologyConfig?.stageEscalationDays ??
    STAGE_STAY_THRESHOLDS.regionalPlatformDays;

  const filtered = filterProjectsForBoard(projects, params, { empDeptMap, rhythmDates });
  const scopedForSigned = filterProjectsForBoard(projects, params, {
    empDeptMap,
    rhythmDates,
    ignoreStatus: true,
    ignoreRhythm: true,
  });
  const scopedForRhythm = filterProjectsForBoard(projects, params, {
    empDeptMap,
    rhythmDates,
    ignoreRhythm: true,
  });
  const scopedForFunnel = filterProjectsForBoard(projects, params, {
    empDeptMap,
    rhythmDates,
    ignoreStage: true,
  });

  // 1. 业绩目标与加权预测（严格跟随部门/负责人/品牌等当前筛选口径）
  const signedWan = Number(
    (
      scopedForSigned
        .filter((p) => p.projectStatus === '签约')
        .reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000
    ).toFixed(2)
  );
  const matchedTargets = targets.filter((t) => {
    if (params.dept && params.dept !== '全部' && t.dept !== params.dept) return false;
    if (params.owner && params.owner !== '全部' && t.owner !== params.owner) return false;
    return true;
  });
  const dynamicTargetWan = matchedTargets.reduce(
    (s, t) => s + (t.productTargetWan || 0) + (t.renewTargetWan || 0),
    0
  );
  const targetWan = dynamicTargetWan > 0 ? dynamicTargetWan : 1010;
  const rawTotalWan = Number(
    (filtered.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000).toFixed(2)
  );
  const weightedWan = Number(
    (
      filtered.reduce(
        (s, p) => s + (p.expectedAmount || 0) * (getStageWinRate(p.stage, options.methodologyConfig) / 100),
        0
      ) / 10000
    ).toFixed(2)
  );

  // 2. 本周 / 下周 / 本月签约节奏（同源响应当前全部非节奏筛选项）
  const bucketMetrics = (start: string, end: string): RhythmWindowMetrics => {
    const matched = scopedForRhythm.filter(
      (p) => p.expectedSignDate >= start && p.expectedSignDate <= end
    );
    return {
      count: matched.length,
      wan: Number((matched.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000).toFixed(2)),
    };
  };

  const thisWeek = bucketMetrics(rhythmDates.thisWeekStart, rhythmDates.thisWeekEnd);
  const nextWeek = bucketMetrics(rhythmDates.nextWeekStart, rhythmDates.nextWeekEnd);
  const thisMonth = bucketMetrics(rhythmDates.thisMonthStart, rhythmDates.thisMonthEnd);

  // 3. 商机梳理（响应当前全部筛选）
  const recentWeekReview = filtered.filter((p) => p.lastFollowAt >= rhythmDates.recentWeekStart);
  const recentMonthReview = filtered.filter((p) => p.lastFollowAt >= rhythmDates.thisMonthStart);

  // 4. 三栏项目池（必签 / 可控 / 参与）
  const buildPool = (key: PoolType): PoolGroupSummary => {
    const rows = filtered.filter((p) => p.winStatus === key);
    const amountWan = Number(
      (rows.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000).toFixed(2)
    );
    return {
      key,
      rows,
      count: rows.length,
      amountWan,
      sharePct: safeRate(amountWan, rawTotalWan, 0),
    };
  };

  // 5. 同源 7 阶商机漏斗（排除丢单/取消，按所有非阶段筛选条件实时联动）
  const funnel = computeUnifiedFunnelStages(scopedForFunnel, options.methodologyConfig);

  // 6. 停滞预警与铁三角重点统计（基于当前视角跟单中项目）
  const activeForEscalation = scopedForSigned.filter((p) => p.projectStatus === '跟单中');
  const over30 = activeForEscalation.filter((p) => getProjectStageStayDays(p) >= escalationDays);
  const over14 = activeForEscalation.filter((p) => {
    const stay = getProjectStageStayDays(p);
    return stay >= warnDays && stay < escalationDays;
  });
  const healthyActive = activeForEscalation.filter((p) => getProjectStageStayDays(p) < warnDays);
  const ironActive = scopedForSigned.filter((p) => p.operationMode === 'ironTriangle');

  return {
    filtered,
    pools: {
      必签: buildPool('必签'),
      可控: buildPool('可控'),
      参与: buildPool('参与'),
    },
    metrics: {
      signedWan,
      targetWan,
      achievePct: Math.min(100, Math.round(safeRate(signedWan, targetWan, 1))),
      rawTotalWan,
      weightedWan,
      weightedRatioPct: Math.min(100, Math.round(safeRate(weightedWan, rawTotalWan, 1))),
      thisWeek,
      nextWeek,
      thisMonth,
      reviewWeekCnt: recentWeekReview.length,
      reviewWeekWan: Number(
        (recentWeekReview.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000).toFixed(2)
      ),
      reviewMonthCnt: recentMonthReview.length,
      reviewMonthWan: Number(
        (recentMonthReview.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000).toFixed(2)
      ),
      reviewCurrentCnt: filtered.length,
      reviewCurrentWan: rawTotalWan,
    },
    funnel,
    escalation: {
      over30,
      over14,
      healthyActive,
      ironActive,
      totalEscalated: over30.length + over14.length,
    },
    rhythmDates,
  };
}

/**
 * 查询销售项目管理三栏手风琴驾驶舱数据
 * GET /api/v1/sales/projects/board
 */
export async function queryProjectsBoard(
  params: ProjectsBoardQueryParams = {},
  fallbackContext?: {
    projects?: ProjectRecord[];
    targets?: SalesTargetRecord[];
    methodologyConfig?: SalesMethodologyConfig;
    empDeptMap?: Map<string, string>;
  },
  signal?: AbortSignal
): Promise<SalesApiResult<ProjectsBoardResponse>> {
  const localSnapshot = computeProjectsBoardSnapshot(
    fallbackContext?.projects ?? INITIAL_PROJECTS,
    fallbackContext?.targets ?? [],
    params,
    {
      methodologyConfig: fallbackContext?.methodologyConfig,
      empDeptMap: fallbackContext?.empDeptMap,
    }
  );

  if (API_MODE !== 'remote') {
    return { data: localSnapshot, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      status: params.statusTab,
      keyword: params.keyword?.trim(),
      dept: params.dept,
      owner: params.owner,
      customer: params.customer,
      brand: params.brand,
      stage: params.stage,
      riskType: params.riskType,
      followMode: params.followMode,
      projectType: params.projectType,
      driver: params.driver,
      source: params.source,
      loanStatus: params.loanStatus,
      rhythmBucket: params.rhythmBucket,
      dateStart: params.dateStart,
      dateEnd: params.dateEnd,
      onlyKeyProject: params.onlyKeyProject,
      onlyStagnant: params.onlyStagnantEscalation,
      sortBy: params.sortBy,
    });
    const res = await request<ProjectsBoardResponse>(`${SALES_PROJECT_ENDPOINTS.projectsBoard}${qs}`, {
      method: 'GET',
      signal,
    });
    const rd = res.data as Partial<ProjectsBoardResponse> | undefined;
    const hasValidShape = Boolean(
      rd &&
        rd.metrics &&
        typeof rd.metrics.totalAmount === 'number' &&
        rd.escalation &&
        Array.isArray(rd.escalation.over30) &&
        Array.isArray(rd.escalation.over14) &&
        Array.isArray(rd.escalation.ironActive) &&
        Array.isArray(rd.escalation.healthyActive) &&
        Array.isArray(rd.funnel) &&
        rd.pools &&
        Array.isArray(rd.pools.mustWin) &&
        Array.isArray(rd.pools.controllable) &&
        Array.isArray(rd.pools.participate)
    );
    return { data: hasValidShape ? (rd as ProjectsBoardResponse) : localSnapshot, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return {
      data: localSnapshot,
      source: 'fallback',
      fallbackReason: getErrorMessage(err),
    };
  }
}

/**
 * 新建销售项目（含设备清单金额精确复核与风险类型必填校验）
 * POST /api/v1/sales/projects
 */
export async function createProject(
  payload: CreateProjectPayload
): Promise<SalesApiResult<ProjectRecord>> {
  if (!payload.riskType) {
    throw new Error('请选择项目风险类型');
  }
  const today = getTodayStr();
  const exactAmount =
    payload.items && payload.items.length > 0
      ? calculateEquipmentTotal(payload.items)
      : Math.max(0, Number(payload.expectedAmount) || 0);

  const localProject: ProjectRecord = {
    ...payload,
    id: `prj-${Date.now()}`,
    code: `PRJ-${today.slice(0, 4)}-0${Math.floor(Math.random() * 700 + 260)}`,
    expectedAmount: exactAmount,
    lastFollowAt: payload.lastFollowAt || today,
    stageEnteredAt: payload.stageEnteredAt || today,
  };

  if (API_MODE !== 'remote') {
    return { data: localProject, source: 'mock' };
  }

  try {
    const res = await request<ProjectRecord>(SALES_PROJECT_ENDPOINTS.projects, {
      method: 'POST',
      body: JSON.stringify(localProject),
    });
    return { data: res.data || localProject, source: 'remote' };
  } catch (err) {
    return { data: localProject, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 行内快速更新项目策略计划、下一步计划、把握度池或风险类型
 * PATCH /api/v1/sales/projects/:id
 */
export async function quickUpdateProjectStrategy(
  id: string,
  payload: QuickUpdateProjectPayload
): Promise<SalesApiResult<QuickUpdateProjectResult>> {
  const today = getTodayStr();
  const patch: Partial<ProjectRecord> = {
    ...(payload.strategyPlan !== undefined ? { strategyPlan: payload.strategyPlan.trim() } : {}),
    ...(payload.nextPlan !== undefined ? { nextPlan: payload.nextPlan.trim() } : {}),
    ...(payload.winStatus !== undefined ? { winStatus: payload.winStatus } : {}),
    ...(payload.riskType !== undefined ? { riskType: payload.riskType } : {}),
    ...(payload.stage !== undefined ? { stage: payload.stage } : {}),
    lastFollowAt: today,
    stagnantDays: 0,
  };
  const localResult: QuickUpdateProjectResult = { id, patch, updatedAt: today };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<QuickUpdateProjectResult>(SALES_PROJECT_ENDPOINTS.projectById(id), {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/* ============================================================================
 * 三、全站唯一同源 7 阶漏斗 & 阶段停滞预警聚合 API
 * ========================================================================== */

export function computeUnifiedFunnelStages(
  projects: ProjectRecord[],
  methodologyConfig?: SalesMethodologyConfig
): UnifiedFunnelStage[] {
  const activeList = projects.filter(
    (p) => p.projectStatus !== '丢单' && p.stage !== '丢单/取消'
  );
  return ACTIVE_PROJECT_STAGES.map((stage) => {
    const matched = activeList.filter((p) => p.stage === stage);
    const amountWan = Number(
      (matched.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000).toFixed(2)
    );
    const winRate = getStageWinRate(stage, methodologyConfig);
    return {
      stage,
      winRate,
      count: matched.length,
      amountWan,
      weightedAmountWan: Number(((amountWan * winRate) / 100).toFixed(2)),
    };
  });
}

/**
 * 获取全站唯一同源 7 阶商机转化漏斗
 * GET /api/v1/sales/funnel
 */
export async function getUnifiedSalesFunnel(
  params: SalesFunnelParams = {},
  fallbackContext?: {
    projects?: ProjectRecord[];
    methodologyConfig?: SalesMethodologyConfig;
  },
  signal?: AbortSignal
): Promise<SalesApiResult<UnifiedSalesFunnelData>> {
  const baseProjects = filterProjectsForBoard(fallbackContext?.projects ?? INITIAL_PROJECTS, {
    dept: params.dept,
    owner: params.owner,
    brand: params.brand,
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
    statusTab: '全部',
  });
  const stages = computeUnifiedFunnelStages(baseProjects, fallbackContext?.methodologyConfig);
  const localData: UnifiedSalesFunnelData = {
    stages,
    totalCount: stages.reduce((s, item) => s + item.count, 0),
    totalAmountWan: Number(stages.reduce((s, item) => s + item.amountWan, 0).toFixed(2)),
    totalWeightedWan: Number(stages.reduce((s, item) => s + item.weightedAmountWan, 0).toFixed(2)),
  };

  if (API_MODE !== 'remote') {
    return { data: localData, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      dept: params.dept,
      owner: params.owner,
      brand: params.brand,
      dateStart: params.dateStart,
      dateEnd: params.dateEnd,
    });
    const res = await request<UnifiedSalesFunnelData>(`${SALES_PROJECT_ENDPOINTS.funnel}${qs}`, {
      method: 'GET',
      signal,
    });
    return { data: res.data || localData, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localData, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

export function computeStageStagnationAlerts(
  projects: ProjectRecord[],
  options: {
    dept?: string;
    owner?: string;
    warnDays?: number;
    escalationDays?: number;
    limit?: number;
  } = {}
): StageStagnationAlertsData {
  const warnDays = options.warnDays ?? STAGE_STAY_THRESHOLDS.analysisMeetingDays;
  const escalationDays = options.escalationDays ?? STAGE_STAY_THRESHOLDS.regionalPlatformDays;
  const limit = options.limit ?? 8;

  const activeProjects = filterProjectsForBoard(projects, {
    dept: options.dept,
    owner: options.owner,
    statusTab: '跟单中',
  });

  const enriched: StagnationAlertItem[] = activeProjects.map((project) => {
    const stageStayDays = getProjectStageStayDays(project);
    const stagnantDays = Math.max(0, project.stagnantDays ?? 0);
    return {
      project,
      stageStayDays,
      stagnantDays,
      escalationLevel: classifyEscalationLevel(project, warnDays, escalationDays),
    };
  });

  const platformAlerts = enriched
    .filter((item) => item.escalationLevel === 'platform')
    .sort((a, b) => b.stageStayDays - a.stageStayDays);

  const analysisAlerts = enriched
    .filter((item) => item.escalationLevel === 'analysis')
    .sort((a, b) => b.stageStayDays - a.stageStayDays);

  const stageStagnantList = [...enriched]
    .sort((a, b) => b.stageStayDays - a.stageStayDays || b.project.expectedAmount - a.project.expectedAmount)
    .slice(0, limit);

  const unfollowedList = [...enriched]
    .sort((a, b) => b.stagnantDays - a.stagnantDays || b.project.expectedAmount - a.project.expectedAmount)
    .slice(0, limit);

  const atRiskIds = new Set([...platformAlerts, ...analysisAlerts].map((i) => i.project.id));
  const atRiskAmountWan = Number(
    (
      activeProjects
        .filter((p) => atRiskIds.has(p.id))
        .reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000
    ).toFixed(1)
  );

  return {
    warnDays,
    escalationDays,
    platformAlerts,
    analysisAlerts,
    stageStagnantList,
    unfollowedList,
    summary: {
      totalActive: activeProjects.length,
      platformCount: platformAlerts.length,
      analysisCount: analysisAlerts.length,
      unfollowedOver7Count: enriched.filter((i) => i.stagnantDays >= 7).length,
      atRiskAmountWan,
    },
  };
}

/**
 * 获取阶段停滞升级与超期未跟进预警清单
 * GET /api/v1/sales/warnings
 */
export async function getStageStagnationAlerts(
  params: StagnationAlertsParams = {},
  fallbackContext?: {
    projects?: ProjectRecord[];
    warnDays?: number;
    escalationDays?: number;
  },
  signal?: AbortSignal
): Promise<SalesApiResult<StageStagnationAlertsData>> {
  const localData = computeStageStagnationAlerts(fallbackContext?.projects ?? INITIAL_PROJECTS, {
    dept: params.dept,
    owner: params.owner,
    warnDays: params.warnDays ?? fallbackContext?.warnDays,
    escalationDays: params.escalationDays ?? fallbackContext?.escalationDays,
    limit: params.limit,
  });

  if (API_MODE !== 'remote') {
    return { data: localData, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      dept: params.dept,
      owner: params.owner,
      warnDays: params.warnDays,
      escalationDays: params.escalationDays,
      limit: params.limit,
    });
    const res = await request<StageStagnationAlertsData>(`${SALES_PROJECT_ENDPOINTS.warnings}${qs}`, {
      method: 'GET',
      signal,
    });
    return { data: res.data || localData, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localData, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

export const salesProjectApi = {
  listLeads,
  createLead,
  claimLead,
  addLeadComment,
  convertLeadToProject,
  queryProjectsBoard,
  createProject,
  quickUpdateProjectStrategy,
  getUnifiedSalesFunnel,
  getStageStagnationAlerts,
};
