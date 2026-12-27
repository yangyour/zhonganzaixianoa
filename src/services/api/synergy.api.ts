import { API_BASE_URL, API_MODE, getAuthToken, setAuthToken, type HttpRequestOptions } from '@/services/http';
import { INITIAL_INFO_ARTICLES } from '@/mock/businessData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';
import type { ApiResponse, InfoArticle } from '@/types/oa';

export type PortalPeriod = 'year' | 'quarter';
export type RoleBoardType = 'sales' | 'presales' | 'aftersales' | 'business';

export class RemoteApiError extends Error {
  status?: number;
  code?: number;

  constructor(message: string, status?: number, code?: number) {
    super(message);
    this.name = 'RemoteApiError';
    this.status = status;
    this.code = code;
  }
}

export interface ApiCallResult<T> {
  data: T;
  source: 'remote' | 'mock' | 'fallback';
  ok?: boolean;
  error?: string;
  status?: number;
  fallbackReason?: string;
}

export interface PortalMetricItem {
  key: 'sales' | 'strategic' | 'collection';
  title: string;
  rate: number;
  actualWan: number;
  targetWan: number;
  hasTarget: boolean;
  sparkline: number[];
  to: string;
}

export interface PortalRankItem {
  id: string;
  name: string;
  subtitle?: string;
  value: number;
  actualWan: number;
  targetWan: number;
}

export interface PortalOverviewData {
  period: PortalPeriod;
  degradedFromProjects?: boolean;
  metrics: PortalMetricItem[];
  personalRankings: PortalRankItem[];
  teamRankings: PortalRankItem[];
  articles?: InfoArticle[];
  todoCount?: number;
  unreadCount?: number;
  salesRate?: number;
  strategicRate?: number;
  collectRate?: number;
  personalMean?: number;
  teamMean?: number;
}

export interface RoleDashboardQuery {
  period?: 'year' | 'quarter' | 'month';
  owner?: string;
}

export interface RoleFunnelStageItem {
  stage: string;
  winRate: number;
  count: number;
  amountWan: number;
  weightedAmountWan: number;
}

export interface RoleRemoteProjectItem {
  id: string;
  code?: string;
  projectNo?: string;
  name: string;
  customerName?: string;
  brand?: string;
  stage: string;
  projectStatus?: string;
  winStatus?: string;
  riskType?: string;
  expectedAmount?: number;
  expectedSignDate?: string;
  salesOwner?: string;
  preSalesOwner?: string;
  strategyPlan?: string;
  isKeyProject?: boolean;
  operationMode?: 'ironTriangle' | 'standard' | string;
  stagnantDays?: number;
  stageStayDays?: number;
  techApproved?: boolean;
  hasProposalFile?: boolean;
  proposalFileName?: string;
}

export interface RoleRemoteCustomerItem {
  id: string;
  code?: string;
  name: string;
  tier?: string;
  industry1?: string;
  industry?: string;
  isMspClient?: boolean;
  mspTenantCode?: string;
  lastVisitAt?: string;
  satisfaction?: number;
  salesOwner?: string;
  preSalesOwner?: string;
  afterSalesOwner?: string;
}

export interface RoleSalesStats {
  overdueProjectList: RoleRemoteProjectItem[];
  overdueProjects: number;
  keyFollowingProjects: RoleRemoteProjectItem[];
  overdueCustomers: number;
  activeCustWithOpp: number;
  activeCustWithRev: number;
  leadModePct: number;
  quoteModePct: number;
  coopModePct: number;
  onsiteVisits: number;
  remoteCalls: number;
  newProjWan: number;
  targetAchievePct: number;
  custConvPct: number;
  expenseRatioPct: number;
  totalExpenseWan: number;
  trainingCount: number;
  todayPlanCount: number;
  todayDoneCount: number;
  openTicketCount: number;
  overdueTicketCount: number;
}

export interface RolePreSalesStats {
  totalCount: number;
  following: RoleRemoteProjectItem[];
  signedCount: number;
  winAmtRate: number;
  winCountRate: number;
  techOkRate: number;
  techOkCount: number;
  proposalCount: number;
  trainingCount: number;
  signedAmtWan: number;
  totalAmtWan: number;
  lt3Cnt: number;
  d3to5Cnt: number;
  gt5Cnt: number;
  lt3Pct: number;
  d3to5Pct: number;
  gt5Pct: number;
  slaPassRate: number;
}

export interface RoleTrackerItem {
  id: string;
  label: string;
  status: 'emerald' | 'brand' | 'amber' | 'rose' | 'slate';
  detail?: string;
}

export interface RoleBizStats {
  pendingSales: number;
  pendingPurchase: number;
  pendingLoans: number;
  salesTotal: number;
  doneSales: number;
  waitPay: number;
  waitInvoice: number;
  waitDeliver: number;
  waitProc: number;
  waitApprove: number;
  purchaseTotal: number;
  donePurchase: number;
  arDueSoonCnt: number;
  arDueSoonWan: number;
  arOverdueCnt: number;
  arOverdueWan: number;
  apUndatedCnt?: number;
  arUndatedCnt?: number;
  apDueSoonCnt: number;
  apDueSoonWan: number | null;
  apOverdueCnt: number;
  apOverdueWan: number | null;
  totalSalesAmtWan: number;
  erpSyncPct: number;
  closedRatePct: number;
  selfOwnedCount: number;
  passThroughCount: number;
  selfOwnedWan: number;
  passThroughWan: number;
  selfOwnedPct: number;
  passThroughPct: number;
  overdueAmtPct: number;
  overdueCntPct: number;
}

export interface RoleDashboardPayload {
  role: RoleBoardType;
  period: 'year' | 'quarter' | 'month';
  owner: string;
  syncedAt?: string;
  summary?: Record<string, number | string>;
  projectCount?: number;
  salesContractCount?: number;
  ownerOptions?: string[];
  funnelMetrics?: RoleFunnelStageItem[];
  weightedForecastWan?: number;
  salesStats?: RoleSalesStats;
  preSalesStats?: RolePreSalesStats;
  presalesTrackerItems?: RoleTrackerItem[];
  afterSalesScores?: { label: string; score: number }[];
  avgAfterSalesScore?: number;
  activeDeliveries?: number;
  doneDeliveries?: number;
  deliveryTotal?: number;
  deliveryDonePct?: number;
  active400?: number;
  activeMsp?: number;
  mspTotal?: number;
  slaRate?: number;
  onsiteLoadCount?: number;
  scopedCustomers?: RoleRemoteCustomerItem[];
  bizStats?: RoleBizStats;
  arApAlerts?: { key: string; amountWan: number | null; count: number }[];
  salesDonutData?: { name: string; value: number }[];
  purchaseDonutData?: { name: string; value: number }[];
}

export interface ListArticlesParams {
  category?: string;
  keyword?: string;
  unreadOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CreateArticleInput {
  category: InfoArticle['category'];
  title: string;
  author: string;
  targetAudience: string;
  version?: string;
  date?: string;
  pinned?: boolean;
  summary?: string;
  content: string;
}

export interface ArticleReadReceipt {
  id: string;
  readAt: string;
  views?: number;
  readCount?: number;
  totalAudienceCount?: number;
}

export interface ExpenseRecord {
  workflowId?: string;
  id: string;
  docNo: string;
  date: string;
  applicant: string;
  customer: string;
  category: string;
  amount: number;
  status: '审批中' | '已审批' | '已打款' | string;
  remark: string;
}

export interface ListExpensesParams {
  applicant?: string;
  status?: string;
  keyword?: string;
}

export interface CreateExpenseInput {
  idempotencyKey?: string;
  date: string;
  applicant: string;
  customer: string;
  category: string;
  amount: number;
  remark: string;
}

export interface TrainingRecord {
  id: string;
  date: string;
  type: string;
  topic: string;
  lecturer: string;
  assistant?: string;
  attendees: string;
}

export interface ListTrainingsParams {
  type?: string;
  keyword?: string;
}

export interface CreateTrainingInput {
  date: string;
  type: string;
  topic: string;
  lecturer: string;
  assistant?: string;
  attendees?: string;
}

export const SYNERGY_API_ENDPOINTS = {
  portalOverview: '/synergy/portal/overview',
  roleDashboard: (role: RoleBoardType) => `/synergy/dashboards/${role}`,
  articles: '/synergy/articles',
  articleById: (id: string) => `/synergy/articles/${id}`,
  articleRead: (id: string) => `/synergy/articles/${id}/read`,
  expenses: '/synergy/expenses',
  trainings: '/synergy/trainings',
} as const;

/**
 * 除零安全比率计算：分母 <= 0 或非有限数时恒返回 0，杜绝 NaN% / Infinity%
 */
export function safeRate(numerator: number, denominator: number, decimals = 1): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  const raw = (Math.max(0, numerator) / denominator) * 100;
  if (!Number.isFinite(raw)) return 0;
  return Number(raw.toFixed(decimals));
}

export function formatSafePercent(value: number, decimals = 1): string {
  const safe = Number.isFinite(value) && value >= 0 ? value : 0;
  return `${safe.toFixed(decimals)}%`;
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== '' && val !== '全部' && val !== '全部可见') {
      search.set(key, String(val));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function getErrMessage(err: unknown): string {
  return err instanceof Error ? err.message : '远程接口请求失败';
}

function getErrStatus(err: unknown): number | undefined {
  return err instanceof RemoteApiError ? err.status : undefined;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

/**
 * 统一远程 JSON 请求：解析后端 4xx/5xx 业务错误 message 并抛出 RemoteApiError，不静默吞错
 */
export async function remoteJsonRequest<T>(
  path: string,
  options: HttpRequestOptions = {}
): Promise<ApiResponse<T>> {
  const { timeoutMs = 15000, signal: externalSignal, ...fetchOpts } = options;
  const token = getAuthToken();
  const isFormData = typeof FormData !== 'undefined' && fetchOpts.body instanceof FormData;
  const headers: HeadersInit = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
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

    let parsed: Partial<ApiResponse<T>> | null = null;
    try {
      parsed = (await response.json()) as Partial<ApiResponse<T>>;
    } catch {
      parsed = null;
    }

    if (getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
    if (response.status === 401) {
      setAuthToken(null);
      window.dispatchEvent(new CustomEvent('oa:auth-expired'));
      throw new RemoteApiError(
        parsed?.message || '登录状态已过期，请重新登录',
        401,
        typeof parsed?.code === 'number' ? parsed.code : 40101
      );
    }

    if (!response.ok) {
      throw new RemoteApiError(
        parsed?.message || `接口请求失败 (${response.status})`,
        response.status,
        typeof parsed?.code === 'number' ? parsed.code : undefined
      );
    }

    if (!parsed || typeof parsed.code !== 'number') {
      throw new RemoteApiError('服务端返回格式异常', response.status);
    }

    if (parsed.code !== 0) {
      throw new RemoteApiError(
        parsed.message || '业务请求异常',
        response.status,
        parsed.code
      );
    }

    return parsed as ApiResponse<T>;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

const VALID_ARTICLE_CATEGORIES = new Set<InfoArticle['category']>([
  '公司公告',
  '公司制度',
  '行政服务',
  '公司文化与员工文采',
  '业务流程',
  '行业信息资讯',
  '公司案例集',
  '知识库',
]);

function normalizeArticle(raw: unknown): InfoArticle {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawCat = String(r.category ?? '公司公告').trim() as InfoArticle['category'];
  const category = VALID_ARTICLE_CATEGORIES.has(rawCat) ? rawCat : '公司公告';
  const content = String(r.content ?? '');
  const summary = String(r.summary ?? '').trim() || content.trim().slice(0, 60);
  const viewsNum = Number(r.views ?? 0);
  return {
    id: String(r.id ?? ''),
    category,
    title: String(r.title ?? ''),
    author: String(r.author ?? ''),
    targetAudience: String(r.targetAudience ?? '').trim() || '全体员工',
    version: String(r.version ?? '').trim() || 'V1.0',
    date: String(r.date ?? '').slice(0, 10) || getTodayStr(),
    unread: Boolean(r.unread),
    pinned: Boolean(r.pinned),
    summary,
    content,
    views: Number.isFinite(viewsNum) && viewsNum >= 0 ? viewsNum : 0,
  };
}

function normalizeExpense(raw: unknown): ExpenseRecord {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const amountNum = Number(r.amount ?? 0);
  const id = String(r.id ?? '');
  return {
    id,
    docNo: String(r.docNo ?? id),
    date: String(r.date ?? '').slice(0, 10) || getTodayStr(),
    applicant: String(r.applicant ?? r.owner ?? ''),
    workflowId: typeof r.workflowId === 'string' ? r.workflowId : undefined,
    customer: String(r.customer ?? ''),
    category: String(r.category ?? ''),
    amount: Number.isFinite(amountNum) ? amountNum : 0,
    status: String(r.status ?? '审批中'),
    remark: String(r.remark ?? ''),
  };
}

function normalizeTraining(raw: unknown): TrainingRecord {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    id: String(r.id ?? ''),
    date: String(r.date ?? '').slice(0, 10) || getTodayStr(),
    type: String(r.type ?? ''),
    topic: String(r.topic ?? ''),
    lecturer: String(r.lecturer ?? r.owner ?? ''),
    assistant: r.assistant ? String(r.assistant) : '',
    attendees: String(r.attendees ?? '').trim() || '待统计',
  };
}

/**
 * 获取企业门户核心目标三率与排行榜聚合数据
 * GET /api/v1/synergy/portal/overview?period=year|quarter
 */
export async function getPortalOverview(
  period: PortalPeriod,
  fallback?: PortalOverviewData,
  signal?: AbortSignal
): Promise<ApiCallResult<PortalOverviewData>> {
  const emptyFallback: PortalOverviewData = fallback ?? {
    period,
    metrics: [],
    personalRankings: [],
    teamRankings: [],
  };

  if (API_MODE !== 'remote') {
    return { data: emptyFallback, source: 'mock', ok: true };
  }

  try {
    const res = await remoteJsonRequest<PortalOverviewData>(
      `${SYNERGY_API_ENDPOINTS.portalOverview}${buildQueryString({ period })}`,
      { method: 'GET', signal }
    );
    return { data: res.data, source: 'remote', ok: true };
  } catch (err) {
    if (isAbortError(err)) throw err;
    const message = getErrMessage(err);
    return {
      data: emptyFallback,
      source: 'fallback',
      ok: false,
      error: message,
      status: getErrStatus(err),
      fallbackReason: message,
    };
  }
}

/**
 * 获取 4 类岗位角色个人看板实时聚合指标
 * GET /api/v1/synergy/dashboards/:role
 */
export async function getRoleDashboard(
  role: RoleBoardType,
  params: RoleDashboardQuery = {},
  fallback?: RoleDashboardPayload,
  signal?: AbortSignal
): Promise<ApiCallResult<RoleDashboardPayload>> {
  const defaultPayload: RoleDashboardPayload = fallback ?? {
    role,
    period: params.period ?? 'year',
    owner: params.owner ?? '全部可见',
  };

  if (API_MODE !== 'remote') {
    return { data: defaultPayload, source: 'mock', ok: true };
  }

  try {
    const qs = buildQueryString({
      period: params.period,
      owner: params.owner,
    });
    const res = await remoteJsonRequest<RoleDashboardPayload>(
      `${SYNERGY_API_ENDPOINTS.roleDashboard(role)}${qs}`,
      { method: 'GET', signal }
    );
    return { data: res.data, source: 'remote', ok: true };
  } catch (err) {
    if (isAbortError(err)) throw err;
    const message = getErrMessage(err);
    return {
      data: defaultPayload,
      source: 'fallback',
      ok: false,
      error: message,
      status: getErrStatus(err),
      fallbackReason: message,
    };
  }
}

/**
 * 查询企业公告 / 制度 / 知识库文章列表
 * GET /api/v1/synergy/articles
 */
export async function listArticles(
  params: ListArticlesParams = {},
  fallbackArticles: InfoArticle[] = INITIAL_INFO_ARTICLES,
  signal?: AbortSignal
): Promise<ApiCallResult<InfoArticle[]>> {
  const filterLocal = (rows: InfoArticle[]) => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    return rows.filter((item) => {
      if (params.category && params.category !== '全部' && item.category !== params.category) {
        return false;
      }
      if (params.unreadOnly && !item.unread) return false;
      if (
        kw &&
        !item.title.toLowerCase().includes(kw) &&
        !item.summary.toLowerCase().includes(kw) &&
        !item.author.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  };

  if (API_MODE !== 'remote') {
    return { data: filterLocal(fallbackArticles), source: 'mock', ok: true };
  }

  const qs = buildQueryString({
    category: params.category,
    keyword: params.keyword?.trim(),
    unreadOnly: params.unreadOnly ? true : undefined,
    page: params.page,
    pageSize: params.pageSize,
  });
  const res = await remoteJsonRequest<InfoArticle[] | null>(
    `${SYNERGY_API_ENDPOINTS.articles}${qs}`,
    { method: 'GET', signal }
  );
  const list = Array.isArray(res.data) ? res.data.map(normalizeArticle) : [];
  return { data: list, source: 'remote', ok: true };
}

/**
 * 发布新公告 / 制度 / 知识库文章
 * POST /api/v1/synergy/articles
 */
export async function createArticle(payload: CreateArticleInput): Promise<ApiCallResult<InfoArticle>> {
  const summary = payload.summary?.trim() || payload.content.trim().slice(0, 60);
  const localArticle: InfoArticle = {
    id: `art-${Date.now()}`,
    category: payload.category,
    title: payload.title.trim(),
    author: payload.author,
    targetAudience: payload.targetAudience || '全体员工',
    version: payload.version || 'V1.0',
    date: payload.date || getTodayStr(),
    unread: true,
    pinned: Boolean(payload.pinned),
    summary,
    content: payload.content.trim(),
    views: 1,
  };

  if (API_MODE !== 'remote') {
    return { data: localArticle, source: 'mock', ok: true };
  }

  const remotePayload = {
    category: payload.category,
    title: payload.title.trim(),
    author: payload.author,
    targetAudience: payload.targetAudience || '全体员工',
    version: payload.version || 'V1.0',
    date: payload.date || getTodayStr(),
    pinned: Boolean(payload.pinned),
    summary,
    content: payload.content.trim(),
  };

  const res = await remoteJsonRequest<InfoArticle>(SYNERGY_API_ENDPOINTS.articles, {
    method: 'POST',
    body: JSON.stringify(remotePayload),
  });
  if (!res.data || !res.data.id) {
    throw new RemoteApiError('发布成功但未返回有效公告编号');
  }
  return { data: normalizeArticle(res.data), source: 'remote', ok: true };
}

/**
 * 记录资讯已读回执
 * POST /api/v1/synergy/articles/:id/read
 */
export async function markArticleRead(id: string): Promise<ApiCallResult<ArticleReadReceipt>> {
  const localReceipt: ArticleReadReceipt = {
    id,
    readAt: getNowMinuteStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localReceipt, source: 'mock', ok: true };
  }

  try {
    const res = await remoteJsonRequest<ArticleReadReceipt>(
      SYNERGY_API_ENDPOINTS.articleRead(encodeURIComponent(id)),
      { method: 'POST' }
    );
    if (res.data?.id !== id || !res.data.readAt) {
      throw new RemoteApiError('未收到已读回执');
    }
    return { data: res.data, source: 'remote', ok: true };
  } catch (err) {
    const message = getErrMessage(err);
    return {
      data: localReceipt,
      source: 'fallback',
      ok: false,
      error: message,
      status: getErrStatus(err),
      fallbackReason: message,
    };
  }
}

function getDefaultExpenses(): ExpenseRecord[] {
  const rows = MODULE_SCHEMAS.lx_expense_account?.rows || [];
  return rows.map((row) => ({
    id: String(row.id),
    docNo: String(row.docNo ?? ''),
    date: String(row.date ?? ''),
    applicant: String(row.applicant ?? ''),
    customer: String(row.customer ?? ''),
    category: String(row.category ?? ''),
    amount: Number(row.amount ?? 0),
    status: String(row.status ?? '审批中'),
    remark: String(row.remark ?? ''),
  }));
}

/**
 * 查询费用报销台账
 * GET /api/v1/synergy/expenses
 */
export async function listExpenses(
  params: ListExpensesParams = {},
  fallbackRows?: ExpenseRecord[],
  signal?: AbortSignal
): Promise<ApiCallResult<ExpenseRecord[]>> {
  const base = fallbackRows ?? getDefaultExpenses();
  const filterLocal = (rows: ExpenseRecord[]) => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    return rows.filter((row) => {
      if (params.applicant && !row.applicant.includes(params.applicant)) return false;
      if (params.status && params.status !== '全部' && row.status !== params.status) return false;
      if (
        kw &&
        !row.docNo.toLowerCase().includes(kw) &&
        !row.customer.toLowerCase().includes(kw) &&
        !row.remark.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  };

  if (API_MODE !== 'remote') {
    return { data: filterLocal(base), source: 'mock', ok: true };
  }

  const qs = buildQueryString({
    applicant: params.applicant,
    status: params.status,
    keyword: params.keyword?.trim(),
  });
  const res = await remoteJsonRequest<ExpenseRecord[] | null>(
    `${SYNERGY_API_ENDPOINTS.expenses}${qs}`,
    { method: 'GET', signal }
  );
  const list = Array.isArray(res.data) ? res.data.map(normalizeExpense) : [];
  return { data: list, source: 'remote', ok: true };
}

/**
 * 新增费用报销单
 * POST /api/v1/synergy/expenses
 */
export async function createExpense(payload: CreateExpenseInput): Promise<ApiCallResult<ExpenseRecord>> {
  const dateStr = (payload.date || getTodayStr()).slice(0, 10);
  const ym = dateStr.slice(0, 7).replace('-', '');
  const numericAmount = Number(payload.amount);
  const roundedAmount = Number.isFinite(numericAmount) ? Number(numericAmount.toFixed(2)) : 0;

  const localExpense: ExpenseRecord = {
    id: `exp-${Date.now()}`,
    docNo: `FYBX-${ym}-${String(Math.floor(Math.random() * 8999 + 1000))}`,
    date: dateStr,
    applicant: payload.applicant,
    customer: payload.customer.trim(),
    category: payload.category,
    amount: Math.max(0, roundedAmount),
    status: '审批中',
    remark: payload.remark.trim(),
  };

  if (API_MODE !== 'remote') {
    return { data: localExpense, source: 'mock', ok: true };
  }

  if (!Number.isFinite(numericAmount) || roundedAmount <= 0) {
    throw new RemoteApiError('报销金额须大于 0', 400);
  }

  const remotePayload = {
    date: dateStr,
    applicant: payload.applicant,
    customer: payload.customer.trim(),
    category: payload.category.trim(),
    amount: roundedAmount,
    remark: payload.remark.trim(),
  };

  const res = await remoteJsonRequest<ExpenseRecord>(SYNERGY_API_ENDPOINTS.expenses, {
    method: 'POST',
    headers: payload.idempotencyKey ? { 'Idempotency-Key': payload.idempotencyKey } : undefined,
    body: JSON.stringify(remotePayload),
  });
  if (!res.data || !res.data.id) {
    throw new RemoteApiError('提交成功但未返回报销单记录');
  }
  return { data: normalizeExpense(res.data), source: 'remote', ok: true };
}

function getDefaultTrainings(): TrainingRecord[] {
  const rows = MODULE_SCHEMAS.lx_business_cultivate?.rows || [];
  return rows.map((row) => ({
    id: String(row.id),
    date: String(row.date ?? ''),
    type: String(row.type ?? ''),
    topic: String(row.topic ?? ''),
    lecturer: String(row.lecturer ?? ''),
    assistant: row.assistant ? String(row.assistant) : undefined,
    attendees: String(row.attendees ?? '0人'),
  }));
}

/**
 * 查询业务培训台账
 * GET /api/v1/synergy/trainings
 */
export async function listTrainings(
  params: ListTrainingsParams = {},
  fallbackRows?: TrainingRecord[],
  signal?: AbortSignal
): Promise<ApiCallResult<TrainingRecord[]>> {
  const base = fallbackRows ?? getDefaultTrainings();
  const filterLocal = (rows: TrainingRecord[]) => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    return rows.filter((row) => {
      if (params.type && params.type !== '全部' && row.type !== params.type) return false;
      if (
        kw &&
        !row.topic.toLowerCase().includes(kw) &&
        !row.lecturer.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  };

  if (API_MODE !== 'remote') {
    return { data: filterLocal(base), source: 'mock', ok: true };
  }

  const qs = buildQueryString({
    type: params.type,
    keyword: params.keyword?.trim(),
  });
  const res = await remoteJsonRequest<TrainingRecord[] | null>(
    `${SYNERGY_API_ENDPOINTS.trainings}${qs}`,
    { method: 'GET', signal }
  );
  const list = Array.isArray(res.data) ? res.data.map(normalizeTraining) : [];
  return { data: list, source: 'remote', ok: true };
}

/**
 * 新增业务培训记录
 * POST /api/v1/synergy/trainings
 */
export async function createTraining(payload: CreateTrainingInput): Promise<ApiCallResult<TrainingRecord>> {
  const dateStr = (payload.date || getTodayStr()).slice(0, 10);
  const localTraining: TrainingRecord = {
    id: `tr-${Date.now()}`,
    date: dateStr,
    type: payload.type,
    topic: payload.topic.trim(),
    lecturer: payload.lecturer.trim(),
    assistant: payload.assistant?.trim(),
    attendees: payload.attendees?.trim() || '待统计',
  };

  if (API_MODE !== 'remote') {
    return { data: localTraining, source: 'mock', ok: true };
  }

  const remotePayload = {
    date: dateStr,
    type: payload.type.trim(),
    topic: payload.topic.trim(),
    lecturer: payload.lecturer.trim(),
    assistant: payload.assistant?.trim() || '',
    attendees: payload.attendees?.trim() || '待统计',
  };

  const res = await remoteJsonRequest<TrainingRecord>(SYNERGY_API_ENDPOINTS.trainings, {
    method: 'POST',
    body: JSON.stringify(remotePayload),
  });
  if (!res.data || !res.data.id) {
    throw new RemoteApiError('提交成功但未返回培训记录');
  }
  return { data: normalizeTraining(res.data), source: 'remote', ok: true };
}

export const listInfoArticles = listArticles;
export const saveInfoArticle = createArticle;

export const synergyApi = {
  getPortalOverview,
  getRoleDashboard,
  listArticles,
  listInfoArticles,
  createArticle,
  saveInfoArticle,
  markArticleRead,
  listExpenses,
  createExpense,
  listTrainings,
  createTraining,
};
