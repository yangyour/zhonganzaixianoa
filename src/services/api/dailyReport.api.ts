import { API_MODE, request } from '@/services/http';
import { INITIAL_DAILY_REPORTS, type DailyReportRow } from '@/mock/businessData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';
import type { ApiCallResult } from '@/services/api/synergy.api';

export interface MonthlyMatrixSummary {
  totalCount: number;
  reviewedCount: number;
  unreviewedCount: number;
  onsiteCount: number;
  reviewRate: number;
}

export interface RemoteMatrixMember {
  id: string;
  name: string;
  title?: string;
  dept: string;
}

export interface RemoteMatrixGroup {
  deptId: string;
  deptName: string;
  parentId?: string;
  members: RemoteMatrixMember[];
  totalCount: number;
  reviewedCount: number;
  unreviewedCount: number;
}

export interface MonthlyMatrixPayload {
  month: string;
  dept: string;
  owner: string;
  reports: DailyReportRow[];
  summary: MonthlyMatrixSummary;
  groups?: RemoteMatrixGroup[];
}

export interface CreateDailyReportInput {
  day: number;
  date: string;
  owner: string;
  dept: string;
  workType: DailyReportRow['workType'];
  workMode: DailyReportRow['workMode'];
  customerShort: string;
  plan: string;
  result: string;
  status: DailyReportRow['status'];
}

export interface ReviewDailyReportResult {
  id: string;
  reviewed: boolean;
  reviewer?: string;
  reviewComment: string;
  reviewedAt: string;
}

export interface DailyReportReadReceiptResult {
  id: string;
  readByOwner: boolean;
  readAt: string;
}

export interface WorkPlanRecord {
  id: string;
  docNo: string;
  title: string;
  owner: string;
  dept: string;
  progress: number;
  status: '已完成' | '跟进中';
  createdAt: string;
  targetMonth?: string;
}

export interface ListWorkPlansParams {
  month?: string;
  dept?: string;
  owner?: string;
  status?: '全部' | '已完成' | '跟进中';
}

export interface CreateWorkPlanInput {
  title: string;
  owner: string;
  dept: string;
  progress?: number;
  targetMonth?: string;
}

export const DAILY_REPORT_API_ENDPOINTS = {
  matrix: '/synergy/daily-reports/matrix',
  reports: '/synergy/daily-reports',
  review: (id: string) => `/synergy/daily-reports/${id}/review`,
  readReceipt: (id: string) => `/synergy/daily-reports/${id}/read-receipt`,
  status: (id: string) => `/synergy/daily-reports/${id}/status`,
  workPlans: '/synergy/work-plans',
} as const;

function buildQueryString(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val && val !== '全部' && val !== '全部部门' && val !== '全部成员') {
      search.set(key, val);
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function getErrMessage(err: unknown): string {
  return err instanceof Error ? err.message : '远程接口暂不可用，已切换本地数据';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function summarizeReports(reports: DailyReportRow[]): MonthlyMatrixSummary {
  const totalCount = reports.length;
  const reviewedCount = reports.filter((r) => r.reviewed).length;
  const unreviewedCount = totalCount - reviewedCount;
  const onsiteCount = reports.filter((r) => r.workMode === '现场上门').length;
  const reviewRate = totalCount > 0 ? Math.round((reviewedCount / totalCount) * 100) : 0;
  return { totalCount, reviewedCount, unreviewedCount, onsiteCount, reviewRate };
}

function buildLocalMatrix(
  month: string,
  dept = '全部部门',
  owner = '全部成员',
  sourceReports: DailyReportRow[] = INITIAL_DAILY_REPORTS
): MonthlyMatrixPayload {
  const filtered = sourceReports.filter((r) => {
    if (!r.date.startsWith(month)) return false;
    if (dept && dept !== '全部部门' && r.dept !== dept) return false;
    if (owner && owner !== '全部成员' && r.owner !== owner) return false;
    return true;
  });

  return {
    month,
    dept,
    owner,
    reports: filtered,
    summary: summarizeReports(filtered),
  };
}

/**
 * 获取月度「部门 × 成员 × 1~31 日」工作日报批复热力矩阵数据
 * GET /api/v1/synergy/daily-reports/matrix
 */
export async function getMonthlyMatrix(
  month: string,
  dept = '全部部门',
  owner = '全部成员',
  fallbackReports?: DailyReportRow[],
  signal?: AbortSignal
): Promise<ApiCallResult<MonthlyMatrixPayload>> {
  const localPayload = buildLocalMatrix(month, dept, owner, fallbackReports);

  if (API_MODE !== 'remote') {
    return { data: localPayload, source: 'mock' };
  }

  try {
    const qs = buildQueryString({ month, dept, owner });
    const res = await request<Partial<MonthlyMatrixPayload>>(
      `${DAILY_REPORT_API_ENDPOINTS.matrix}${qs}`,
      { method: 'GET', signal }
    );
    const remoteReports = Array.isArray(res.data?.reports) ? res.data.reports : localPayload.reports;
    return {
      data: {
        month: res.data?.month || month,
        dept: res.data?.dept || dept,
        owner: res.data?.owner || owner,
        reports: remoteReports,
        summary: res.data?.summary || summarizeReports(remoteReports),
        groups: Array.isArray(res.data?.groups) ? res.data.groups : undefined,
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localPayload, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 提交/补填工作日报
 * POST /api/v1/synergy/daily-reports
 */
export async function createDailyReport(
  payload: CreateDailyReportInput
): Promise<ApiCallResult<DailyReportRow>> {
  const localRow: DailyReportRow = {
    id: `dr-${Date.now()}`,
    code: `RB-${payload.date.replace(/-/g, '')}-${String(Math.floor(Math.random() * 89 + 10))}`,
    day: payload.day,
    date: payload.date,
    owner: payload.owner,
    dept: payload.dept,
    workType: payload.workType,
    workMode: payload.workMode,
    customerShort: payload.customerShort.trim() || '内部事项',
    plan: payload.plan.trim(),
    result: payload.result.trim(),
    status: payload.status,
    reviewed: false,
    readByOwner: false,
  };

  if (API_MODE !== 'remote') {
    return { data: localRow, source: 'mock' };
  }

  try {
    const res = await request<DailyReportRow>(DAILY_REPORT_API_ENDPOINTS.reports, {
      method: 'POST',
      body: JSON.stringify(localRow),
    });
    return { data: res.data || localRow, source: 'remote' };
  } catch (err) {
    return { data: localRow, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 主管行内一键批复工作日报
 * POST /api/v1/synergy/daily-reports/:id/review
 */
export async function reviewDailyReport(
  id: string,
  comment: string
): Promise<ApiCallResult<ReviewDailyReportResult>> {
  const finalComment = comment.trim() || '已阅，按计划推进。';
  const localResult: ReviewDailyReportResult = {
    id,
    reviewed: true,
    reviewComment: finalComment,
    reviewedAt: getNowMinuteStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<ReviewDailyReportResult>(DAILY_REPORT_API_ENDPOINTS.review(id), {
      method: 'POST',
      body: JSON.stringify({ comment: finalComment }),
    });
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 员工确认查看主管批复（更新已读回执）
 * POST /api/v1/synergy/daily-reports/:id/read-receipt
 */
export async function markReadReceipt(
  id: string
): Promise<ApiCallResult<DailyReportReadReceiptResult>> {
  const localResult: DailyReportReadReceiptResult = {
    id,
    readByOwner: true,
    readAt: getNowMinuteStr(),
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<DailyReportReadReceiptResult>(
      DAILY_REPORT_API_ENDPOINTS.readReceipt(id),
      { method: 'POST' }
    );
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 切换日报完成状态
 * PATCH /api/v1/synergy/daily-reports/:id/status
 */
export async function toggleReportStatus(
  id: string,
  status: DailyReportRow['status']
): Promise<ApiCallResult<{ id: string; status: DailyReportRow['status'] }>> {
  const localResult = { id, status };
  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }
  try {
    const res = await request<{ id: string; status: DailyReportRow['status'] }>(
      DAILY_REPORT_API_ENDPOINTS.status(id),
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

function getDefaultWorkPlans(): WorkPlanRecord[] {
  const rows = MODULE_SCHEMAS.lx_work_plan?.rows || [];
  return rows.map((row) => {
    const progress = Number(row.progress ?? 0);
    return {
      id: String(row.id),
      docNo: String(row.docNo ?? ''),
      title: String(row.title ?? ''),
      owner: String(row.owner ?? ''),
      dept: String(row.dept ?? ''),
      progress,
      status: progress >= 100 ? '已完成' : '跟进中',
      createdAt: String(row.createdAt ?? getTodayStr()),
      targetMonth: String(row.createdAt ?? getTodayStr()).slice(0, 7),
    };
  });
}

/**
 * 查询月度工作计划列表
 * GET /api/v1/synergy/work-plans
 */
export async function listWorkPlans(
  params: ListWorkPlansParams = {},
  fallbackPlans?: WorkPlanRecord[],
  signal?: AbortSignal
): Promise<ApiCallResult<WorkPlanRecord[]>> {
  const base = fallbackPlans ?? getDefaultWorkPlans();
  const filterLocal = (plans: WorkPlanRecord[]) =>
    plans.filter((p) => {
      if (params.month && p.targetMonth && p.targetMonth !== params.month) return false;
      if (params.dept && params.dept !== '全部部门' && !p.dept.includes(params.dept.split('（')[0])) {
        return false;
      }
      if (params.owner && params.owner !== '全部成员' && p.owner !== params.owner) return false;
      if (params.status && params.status !== '全部' && p.status !== params.status) return false;
      return true;
    });

  if (API_MODE !== 'remote') {
    return { data: filterLocal(base), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      month: params.month,
      dept: params.dept,
      owner: params.owner,
      status: params.status,
    });
    const res = await request<WorkPlanRecord[]>(`${DAILY_REPORT_API_ENDPOINTS.workPlans}${qs}`, {
      method: 'GET',
      signal,
    });
    return { data: Array.isArray(res.data) ? res.data : filterLocal(base), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: filterLocal(base), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 新增月度工作计划
 * POST /api/v1/synergy/work-plans
 */
export async function createWorkPlan(
  payload: CreateWorkPlanInput
): Promise<ApiCallResult<WorkPlanRecord>> {
  const today = getTodayStr();
  const month = payload.targetMonth || today.slice(0, 7);
  const progress = Math.min(100, Math.max(0, Number(payload.progress ?? 0)));
  const localPlan: WorkPlanRecord = {
    id: `wp-${Date.now()}`,
    docNo: `JH-${month.replace('-', '')}-${String(Math.floor(Math.random() * 89 + 10))}`,
    title: payload.title.trim(),
    owner: payload.owner,
    dept: payload.dept,
    progress,
    status: progress >= 100 ? '已完成' : '跟进中',
    createdAt: today,
    targetMonth: month,
  };

  if (API_MODE !== 'remote') {
    return { data: localPlan, source: 'mock' };
  }

  try {
    const res = await request<WorkPlanRecord>(DAILY_REPORT_API_ENDPOINTS.workPlans, {
      method: 'POST',
      body: JSON.stringify(localPlan),
    });
    return { data: res.data || localPlan, source: 'remote' };
  } catch (err) {
    return { data: localPlan, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export const markReviewRead = markReadReceipt;

export const dailyReportApi = {
  getMonthlyMatrix,
  createDailyReport,
  reviewDailyReport,
  markReadReceipt,
  markReviewRead,
  toggleReportStatus,
  listWorkPlans,
  createWorkPlan,
};
