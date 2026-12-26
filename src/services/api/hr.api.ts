import { isRemoteApiMode } from '@/services/api/auth.api';
import { request } from '@/services/http';
import {
  INITIAL_HR_ATTENDANCE,
  INITIAL_HR_CANDIDATES,
  INITIAL_HR_EMPLOYEES,
  INITIAL_HR_LEAVES,
  INITIAL_HR_PAYROLL,
  INITIAL_ROLE_PORTRAIT_MOLDS,
  INITIAL_SALARY_HONOR_LOGS,
} from '@/mock/hrSeedData';
import type { EmployeeLiveOaMetrics } from '@/store/HRStoreContext';
import type {
  CompetencyFiveScores,
  ContributionRecord,
  EmployeeCertificate,
  EmployeeIdpPlan,
  HrAttendanceSummary,
  HrCandidateRecord,
  HrCandidateStage,
  HrEmployeeArchive,
  HrLeaveRequest,
  HrPayrollSlip,
  HrPerformanceGrade,
  HrRolePortraitMold,
  HrRoleTrack,
  HrSalaryHonorLog,
  PortraitTrackKey,
} from '@/types/hr';
import type { ChannelPartnerRecord, CustomerRecord, HubRow, ProjectRecord, UserProfile } from '@/types/oa';
import { getNowDateTimeStr, getTodayStr } from '@/utils/date';
import {
  analyzePerfCalibration,
  auditOrgCredentials,
  buildCandidateInterviewCopilot,
  buildEmployeeIdpSuggestion,
  computeOrgTalentRoi,
  computeRetentionAndMeritPlan,
  diagnoseVendorCertReadiness,
  discoverOaContributions,
  evaluateLeaveConflictAndLoad,
  mineSuccessProfileFromStars,
  parseResumeText,
  recommendCompetencyAssessment,
  recommendCustomerHandoverSuccessor,
  recommendDeliveryTechDispatch,
  recommendIronTriangleTeam,
  type CandidateInterviewCopilot,
  type DiscoveredContributionSuggestion,
  type EmployeeTalentRoiRow,
  type ExpiringCertAlert,
  type HandoverSuccessorRec,
  type IronTriangleMemberRec,
  type LeaveConflictHint,
  type MeritAndRetentionPlan,
  type ParsedResumeResult,
  type PerfCalibrationAnalysis,
  type SuccessProfileMiningResult,
  type TechDispatchCandidate,
  type TrackCertGapSummary,
  type VendorTierReadinessItem,
} from '@/utils/hrAiEngine';

/**
 * 轻量人事人才 7 大视图与五大跨系统 AI 联动引擎双模 API（mock | remote）
 * 对接 Go 后端 /api/v1/hr/* 契约
 */
export const HR_API_ENDPOINTS = {
  bootstrap: '/hr/bootstrap',
  employees: '/hr/employees',
  employeeById: (id: string) => `/hr/employees/${encodeURIComponent(id)}`,
  employee360: (id: string) => `/hr/employees/${encodeURIComponent(id)}/360`,
  employeeCerts: (empId: string) => `/hr/employees/${encodeURIComponent(empId)}/certificates`,
  renewCert: (empId: string, certId: string) =>
    `/hr/employees/${encodeURIComponent(empId)}/certificates/${encodeURIComponent(certId)}/renew`,
  employeeLifecycle: (empId: string) => `/hr/employees/${encodeURIComponent(empId)}/lifecycle`,
  offboardHandover: (empId: string) =>
    `/hr/employees/${encodeURIComponent(empId)}/offboard-handover`,
  employeeIdp: (empId: string) => `/hr/employees/${encodeURIComponent(empId)}/idp`,
  candidates: '/hr/candidates',
  candidateInterview: (id: string) => `/hr/candidates/${encodeURIComponent(id)}/interview`,
  candidateAdvance: (id: string) => `/hr/candidates/${encodeURIComponent(id)}/advance`,
  candidateOnboard: (id: string) => `/hr/candidates/${encodeURIComponent(id)}/onboard`,
  attendance: '/hr/attendance',
  leaves: '/hr/leaves',
  leaveDecision: (id: string) => `/hr/leaves/${encodeURIComponent(id)}/decision`,
  payroll: '/hr/payroll',
  payrollReleaseAll: '/hr/payroll/release-all',
  payrollReleaseOne: (id: string) => `/hr/payroll/${encodeURIComponent(id)}/release`,
  salaryHonors: '/hr/salary-honors',
  perfCalibrate: (empId: string) => `/hr/performance/${encodeURIComponent(empId)}/calibrate`,
  perfArchive: '/hr/performance/archive',
  competency: (empId: string) => `/hr/competency/${encodeURIComponent(empId)}`,
  contributions: (empId: string) => `/hr/contributions/${encodeURIComponent(empId)}`,
  portraitMolds: '/hr/portrait-molds',
  portraitMoldByTrack: (track: PortraitTrackKey) =>
    `/hr/portrait-molds/${encodeURIComponent(track)}`,
  portraitSyncRecruit: (track: PortraitTrackKey) =>
    `/hr/portrait-molds/${encodeURIComponent(track)}/sync-recruitment`,
  ai: {
    resumeParse: '/hr/ai/resume-parse',
    interviewCopilot: '/hr/ai/interview-copilot',
    credentialAudit: '/hr/ai/credential-audit',
    discoverContributions: '/hr/ai/discover-contributions',
    perfCalibration: '/hr/ai/perf-calibration',
    competencyAnchor: '/hr/ai/competency-anchor',
    leaveConflict: '/hr/ai/leave-conflict',
    retentionMerit: '/hr/ai/retention-merit',
    idpDraft: '/hr/ai/idp-draft',
    portraitMine: '/hr/ai/portrait-mine',
    ironTriangle: '/hr/ai/iron-triangle',
    vendorReadiness: '/hr/ai/vendor-cert-readiness',
    techDispatch: '/hr/ai/tech-dispatch',
    handoverSuccessor: '/hr/ai/handover-successor',
    talentRoi: '/hr/ai/talent-roi',
  },
} as const;

export interface HrApiResult<T> {
  data: T;
  source: 'remote' | 'mock' | 'fallback';
  fallbackReason?: string;
}

/**
 * 所有 AI 推荐统一包装结构：显式标注「辅助建议」并要求人工确认后生效
 */
export interface HrAiAdvisory<T> {
  advisoryLabel: '辅助建议';
  requiresHumanConfirm: true;
  generatedAt: string;
  result: T;
}

export interface HrBootstrapSnapshot {
  employees: HrEmployeeArchive[];
  candidates: HrCandidateRecord[];
  attendanceList: HrAttendanceSummary[];
  leaveRequests: HrLeaveRequest[];
  payrollSlips: HrPayrollSlip[];
  salaryHonorLogs: HrSalaryHonorLog[];
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>;
}

export interface CreateEmployeeInput {
  name: string;
  dept: string;
  title: string;
  track: HrRoleTrack;
  education: '硕士' | '本科' | '大专';
  school: string;
  major: string;
  workYears: number;
  phone: string;
  baseMonthlySalary: number;
  previousCompany?: string;
  resumeSummary?: string;
  vendorCerts?: string[];
  competencyScores?: CompetencyFiveScores;
}

export interface CreateCandidateInput {
  name: string;
  applyTitle: string;
  track: HrRoleTrack;
  dept: string;
  education: '硕士' | '本科' | '大专';
  school: string;
  workYears: number;
  lastCompany: string;
  expectedSalaryK: string;
  vendorCerts: string[];
  certSummary: string;
  interviewer: string;
  candScores?: CompetencyFiveScores;
  interviewNote?: string;
}

export interface UpdateCandidateInterviewInput {
  candScores?: CompetencyFiveScores;
  interviewNote?: string;
  interviewer?: string;
  advanceStage?: boolean;
}

export interface RecordSalaryOrHonorInput {
  empId: string;
  changeType: '年度调薪' | '晋升调薪' | '荣誉表彰';
  afterSalary?: number;
  honorTitle?: string;
  reason: string;
}

export interface OffboardHandoverInput {
  empId: string;
  detail: string;
  successorName?: string;
  customerIds?: string[];
  syncActiveProjects?: boolean;
}

export interface TalentRoiSummary {
  rows: EmployeeTalentRoiRow[];
  totalAnnualCostWan: number;
  totalAttributedWan: number;
  avgRoiMultiple: number;
  restricted?: boolean;
}

// ============================================================================
// 薪酬与个人成本权限校验（非 HR / 高管 / 财务管理员或本人严禁查看他人薪资）
// ============================================================================

const HR_EXEC_ROLE_PATTERN = /(HR|人事|薪酬|财务|总经理|总裁|高管|副总|CHO|CFO|CEO|管理员)/i;
const HR_EXEC_DEPT_PATTERN = /(总经办|人力|人事|财务中心|战略运营)/i;

export function canManageCompensation(user?: UserProfile | null): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  if (user.personaId === 'admin' || user.personaId === 'finance') return true;
  if (HR_EXEC_ROLE_PATTERN.test(user.role || '')) return true;
  if (HR_EXEC_DEPT_PATTERN.test(user.department || '') && user.dataScope === 'ALL') return true;
  return false;
}

export function isSelfEmployee(
  user: UserProfile | null | undefined,
  target: { id?: string; empId?: string; name?: string; empName?: string; username?: string }
): boolean {
  if (!user) return false;
  const targetUsername = target.username?.trim().toLowerCase();
  const userUsername = user.username?.trim().toLowerCase();
  if (targetUsername && userUsername && targetUsername === userUsername) return true;
  const targetName = (target.name || target.empName || '').trim();
  if (targetName && user.name && targetName === user.name.trim()) return true;
  const targetId = target.id || target.empId;
  if (targetId && user.id && targetId === user.id) return true;
  return false;
}

export function canViewEmployeeSalary(
  user: UserProfile | null | undefined,
  target: { id?: string; empId?: string; name?: string; empName?: string; username?: string }
): boolean {
  if (canManageCompensation(user)) return true;
  return isSelfEmployee(user, target);
}

export function maskSalaryDisplay(): string {
  return '¥***,***';
}

/**
 * 工资条严格按权限过滤：HR/高管/财务看全量，普通员工及业务主管仅可见本人
 */
export function filterAuthorizedPayrolls(
  slips: HrPayrollSlip[],
  user?: UserProfile | null
): HrPayrollSlip[] {
  if (canManageCompensation(user)) return slips;
  return slips.filter((s) => isSelfEmployee(user, { empId: s.empId, empName: s.empName }));
}

/**
 * 调薪与荣誉日志权限过滤：非 HR/高管/财务仅可看本人调薪，他人仅保留公开荣誉且脱敏薪资字段
 */
export function filterAuthorizedSalaryLogs(
  logs: HrSalaryHonorLog[],
  user?: UserProfile | null
): HrSalaryHonorLog[] {
  if (canManageCompensation(user)) return logs;
  const result: HrSalaryHonorLog[] = [];
  for (const log of logs) {
    if (isSelfEmployee(user, { empId: log.empId, empName: log.empName })) {
      result.push(log);
    } else if (log.changeType === '荣誉表彰' || log.honorTitle) {
      result.push({
        ...log,
        changeType: '荣誉表彰',
        beforeSalary: undefined,
        afterSalary: undefined,
      });
    }
  }
  return result;
}

function wrapAdvisory<T>(result: T): HrAiAdvisory<T> {
  return {
    advisoryLabel: '辅助建议',
    requiresHumanConfirm: true,
    generatedAt: getNowDateTimeStr(),
    result,
  };
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部' && v !== '全部序列') {
      sp.set(k, String(v));
    }
  });
  const q = sp.toString();
  return q ? `?${q}` : '';
}

function getErrMessage(err: unknown): string {
  return err instanceof Error ? err.message : '远程服务暂不可用，已切换本地模式';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

// ============================================================================
// 0. 全量快照初始化（remote 模式自动拉取，失败平滑降级）
// ============================================================================

export async function bootstrapHrState(
  fallback?: Partial<HrBootstrapSnapshot>,
  signal?: AbortSignal
): Promise<HrApiResult<HrBootstrapSnapshot>> {
  const local: HrBootstrapSnapshot = {
    employees: fallback?.employees?.length ? fallback.employees : INITIAL_HR_EMPLOYEES,
    candidates: fallback?.candidates?.length ? fallback.candidates : INITIAL_HR_CANDIDATES,
    attendanceList: fallback?.attendanceList?.length ? fallback.attendanceList : INITIAL_HR_ATTENDANCE,
    leaveRequests: fallback?.leaveRequests?.length ? fallback.leaveRequests : INITIAL_HR_LEAVES,
    payrollSlips: fallback?.payrollSlips?.length ? fallback.payrollSlips : INITIAL_HR_PAYROLL,
    salaryHonorLogs: fallback?.salaryHonorLogs?.length
      ? fallback.salaryHonorLogs
      : INITIAL_SALARY_HONOR_LOGS,
    portraitMolds: fallback?.portraitMolds || INITIAL_ROLE_PORTRAIT_MOLDS,
  };

  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }

  try {
    const res = await request<Partial<HrBootstrapSnapshot>>(HR_API_ENDPOINTS.bootstrap, {
      method: 'GET',
      signal,
    });
    const d = res.data || {};
    return {
      data: {
        employees: d.employees?.length ? d.employees : local.employees,
        candidates: d.candidates?.length ? d.candidates : local.candidates,
        attendanceList: d.attendanceList?.length ? d.attendanceList : local.attendanceList,
        leaveRequests: d.leaveRequests?.length ? d.leaveRequests : local.leaveRequests,
        payrollSlips: d.payrollSlips?.length ? d.payrollSlips : local.payrollSlips,
        salaryHonorLogs: d.salaryHonorLogs?.length ? d.salaryHonorLogs : local.salaryHonorLogs,
        portraitMolds: d.portraitMolds || local.portraitMolds,
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 1. 员工全周期档案 / 证书 / 360° / 离职留底一键接棒移交
// ============================================================================

export async function listEmployees(
  params: { status?: string; track?: string; keyword?: string } = {},
  fallback: HrEmployeeArchive[] = INITIAL_HR_EMPLOYEES,
  signal?: AbortSignal
): Promise<HrApiResult<HrEmployeeArchive[]>> {
  if (!isRemoteApiMode()) {
    return { data: fallback, source: 'mock' };
  }
  try {
    const res = await request<HrEmployeeArchive[]>(
      `${HR_API_ENDPOINTS.employees}${buildQuery(params)}`,
      { method: 'GET', signal }
    );
    return { data: Array.isArray(res.data) ? res.data : fallback, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallback, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function getEmployee360(
  empId: string,
  fallback?: HrEmployeeArchive | null,
  signal?: AbortSignal
): Promise<HrApiResult<HrEmployeeArchive | null>> {
  const local = fallback ?? INITIAL_HR_EMPLOYEES.find((e) => e.id === empId) ?? null;
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<HrEmployeeArchive>(HR_API_ENDPOINTS.employee360(empId), {
      method: 'GET',
      signal,
    });
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function createEmployee(
  payload: CreateEmployeeInput,
  localArchive: HrEmployeeArchive
): Promise<HrApiResult<HrEmployeeArchive>> {
  if (!isRemoteApiMode()) {
    return { data: localArchive, source: 'mock' };
  }
  try {
    const res = await request<HrEmployeeArchive>(HR_API_ENDPOINTS.employees, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { data: res.data || localArchive, source: 'remote' };
  } catch (err) {
    return { data: localArchive, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function addEmployeeCertificateApi(
  empId: string,
  cert: Omit<EmployeeCertificate, 'id'>,
  localCert: EmployeeCertificate
): Promise<HrApiResult<EmployeeCertificate>> {
  if (!isRemoteApiMode()) {
    return { data: localCert, source: 'mock' };
  }
  try {
    const res = await request<EmployeeCertificate>(HR_API_ENDPOINTS.employeeCerts(empId), {
      method: 'POST',
      body: JSON.stringify(cert),
    });
    return { data: res.data || localCert, source: 'remote' };
  } catch (err) {
    return { data: localCert, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function renewEmployeeCertificateApi(
  empId: string,
  certId: string,
  nextExpireDate: string
): Promise<HrApiResult<{ certId: string; expireDate: string }>> {
  const local = { certId, expireDate: nextExpireDate };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ certId: string; expireDate: string }>(
      HR_API_ENDPOINTS.renewCert(empId, certId),
      {
        method: 'PUT',
        body: JSON.stringify({ expireDate: nextExpireDate }),
      }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function applyLifecycleEventApi(
  empId: string,
  action: '试用转正' | '晋升调级' | '离职归档',
  detail: string,
  nextTitle?: string
): Promise<HrApiResult<{ empId: string; action: string; date: string }>> {
  const local = { empId, action, date: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ empId: string; action: string; date: string }>(
      HR_API_ENDPOINTS.employeeLifecycle(empId),
      {
        method: 'POST',
        body: JSON.stringify({ action, detail, nextTitle }),
      }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function offboardWithHandoverApi(
  payload: OffboardHandoverInput
): Promise<HrApiResult<{ empId: string; handedOverCount: number; archivedAt: string }>> {
  const local = {
    empId: payload.empId,
    handedOverCount: payload.customerIds?.length || 0,
    archivedAt: getTodayStr(),
  };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ empId: string; handedOverCount: number; archivedAt: string }>(
      HR_API_ENDPOINTS.offboardHandover(payload.empId),
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 2. 候选人招聘与 Offer 一键转入职
// ============================================================================

export async function listCandidates(
  params: { stage?: string; track?: string; keyword?: string } = {},
  fallback: HrCandidateRecord[] = INITIAL_HR_CANDIDATES,
  signal?: AbortSignal
): Promise<HrApiResult<HrCandidateRecord[]>> {
  if (!isRemoteApiMode()) {
    return { data: fallback, source: 'mock' };
  }
  try {
    const res = await request<HrCandidateRecord[]>(
      `${HR_API_ENDPOINTS.candidates}${buildQuery(params)}`,
      { method: 'GET', signal }
    );
    return { data: Array.isArray(res.data) ? res.data : fallback, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallback, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function createCandidateApi(
  payload: CreateCandidateInput,
  localCandidate: HrCandidateRecord
): Promise<HrApiResult<HrCandidateRecord>> {
  if (!isRemoteApiMode()) {
    return { data: localCandidate, source: 'mock' };
  }
  try {
    const res = await request<HrCandidateRecord>(HR_API_ENDPOINTS.candidates, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { data: res.data || localCandidate, source: 'remote' };
  } catch (err) {
    return { data: localCandidate, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function updateCandidateInterviewApi(
  candId: string,
  patch: UpdateCandidateInterviewInput
): Promise<HrApiResult<{ candId: string; updatedAt: string }>> {
  const local = { candId, updatedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ candId: string; updatedAt: string }>(
      HR_API_ENDPOINTS.candidateInterview(candId),
      { method: 'PUT', body: JSON.stringify(patch) }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function advanceCandidateStageApi(
  candId: string,
  nextStage: HrCandidateStage
): Promise<HrApiResult<{ candId: string; stage: HrCandidateStage }>> {
  const local = { candId, stage: nextStage };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ candId: string; stage: HrCandidateStage }>(
      HR_API_ENDPOINTS.candidateAdvance(candId),
      { method: 'POST', body: JSON.stringify({ stage: nextStage }) }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function onboardCandidateApi(
  candId: string,
  localEmployee: HrEmployeeArchive
): Promise<HrApiResult<{ candId: string; employee: HrEmployeeArchive }>> {
  const local = { candId, employee: localEmployee };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ candId: string; employee: HrEmployeeArchive }>(
      HR_API_ENDPOINTS.candidateOnboard(candId),
      { method: 'POST', body: JSON.stringify({ employee: localEmployee }) }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 3. 假勤管理
// ============================================================================

export async function listAttendance(
  month = '2026-12',
  fallback: HrAttendanceSummary[] = INITIAL_HR_ATTENDANCE,
  signal?: AbortSignal
): Promise<HrApiResult<HrAttendanceSummary[]>> {
  if (!isRemoteApiMode()) {
    return { data: fallback, source: 'mock' };
  }
  try {
    const res = await request<HrAttendanceSummary[]>(
      `${HR_API_ENDPOINTS.attendance}${buildQuery({ month })}`,
      { method: 'GET', signal }
    );
    return { data: Array.isArray(res.data) ? res.data : fallback, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallback, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function submitLeaveRequestApi(
  payload: Omit<HrLeaveRequest, 'id' | 'code' | 'status'>,
  localReq: HrLeaveRequest
): Promise<HrApiResult<HrLeaveRequest>> {
  if (!isRemoteApiMode()) {
    return { data: localReq, source: 'mock' };
  }
  try {
    const res = await request<HrLeaveRequest>(HR_API_ENDPOINTS.leaves, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { data: res.data || localReq, source: 'remote' };
  } catch (err) {
    return { data: localReq, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function decideLeaveRequestApi(
  id: string,
  decision: '已通过' | '驳回'
): Promise<HrApiResult<{ id: string; status: '已通过' | '驳回' }>> {
  const local = { id, status: decision };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ id: string; status: '已通过' | '驳回' }>(
      HR_API_ENDPOINTS.leaveDecision(id),
      { method: 'POST', body: JSON.stringify({ decision }) }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 4. 工资条与调薪荣誉写回（强制薪酬权限隔离）
// ============================================================================

export async function listPayrollSlips(
  user: UserProfile | null | undefined,
  month = '2026-12',
  fallback: HrPayrollSlip[] = INITIAL_HR_PAYROLL,
  signal?: AbortSignal
): Promise<HrApiResult<HrPayrollSlip[]>> {
  const authorizedLocal = filterAuthorizedPayrolls(fallback, user);
  if (!isRemoteApiMode()) {
    return { data: authorizedLocal, source: 'mock' };
  }
  try {
    const res = await request<HrPayrollSlip[]>(
      `${HR_API_ENDPOINTS.payroll}${buildQuery({ month })}`,
      { method: 'GET', signal }
    );
    const list = Array.isArray(res.data) ? filterAuthorizedPayrolls(res.data, user) : authorizedLocal;
    return { data: list, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: authorizedLocal, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function releaseAllPayrollsApi(
  user: UserProfile | null | undefined,
  month = '2026-12'
): Promise<HrApiResult<{ released: boolean; month: string }>> {
  if (!canManageCompensation(user)) {
    throw new Error('仅人事或财务管理员可批量发放工资条');
  }
  const local = { released: true, month };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ released: boolean; month: string }>(
      HR_API_ENDPOINTS.payrollReleaseAll,
      { method: 'POST', body: JSON.stringify({ month }) }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function releaseSinglePayrollApi(
  user: UserProfile | null | undefined,
  slipId: string
): Promise<HrApiResult<{ id: string; status: '已发放' }>> {
  if (!canManageCompensation(user)) {
    throw new Error('仅人事或财务管理员可确认发放工资条');
  }
  const local = { id: slipId, status: '已发放' as const };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ id: string; status: '已发放' }>(
      HR_API_ENDPOINTS.payrollReleaseOne(slipId),
      { method: 'POST' }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function recordSalaryOrHonorApi(
  user: UserProfile | null | undefined,
  payload: RecordSalaryOrHonorInput,
  localLog: HrSalaryHonorLog
): Promise<HrApiResult<HrSalaryHonorLog>> {
  if (payload.changeType !== '荣誉表彰' && !canManageCompensation(user)) {
    throw new Error('仅人事或财务管理员可登记调薪变动');
  }
  if (!isRemoteApiMode()) {
    return { data: localLog, source: 'mock' };
  }
  try {
    const res = await request<HrSalaryHonorLog>(HR_API_ENDPOINTS.salaryHonors, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { data: res.data || localLog, source: 'remote' };
  } catch (err) {
    return { data: localLog, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 5. 绩效偏差校准 / 五维能力与贡献 / IDP / 4 套人才画像模具
// ============================================================================

export async function calibratePerformanceApi(
  empId: string,
  grade: HrPerformanceGrade,
  score: number,
  note: string
): Promise<HrApiResult<{ empId: string; grade: HrPerformanceGrade; score: number }>> {
  const local = { empId, grade, score };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ empId: string; grade: HrPerformanceGrade; score: number }>(
      HR_API_ENDPOINTS.perfCalibrate(empId),
      { method: 'POST', body: JSON.stringify({ grade, score, note }) }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function archiveCyclePerformanceApi(
  year = 2026
): Promise<HrApiResult<{ archived: boolean; year: number }>> {
  const local = { archived: true, year };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ archived: boolean; year: number }>(HR_API_ENDPOINTS.perfArchive, {
      method: 'POST',
      body: JSON.stringify({ year }),
    });
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function saveCompetencyAssessmentApi(
  empId: string,
  scores: CompetencyFiveScores,
  note: string,
  developmentAction: HrEmployeeArchive['developmentAction']
): Promise<HrApiResult<{ empId: string; savedAt: string }>> {
  const local = { empId, savedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ empId: string; savedAt: string }>(
      HR_API_ENDPOINTS.competency(empId),
      { method: 'PUT', body: JSON.stringify({ scores, note, developmentAction }) }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function addContributionApi(
  empId: string,
  item: { dimension: string; title: string; metricText: string; points: number },
  localRecord: ContributionRecord
): Promise<HrApiResult<ContributionRecord>> {
  if (!isRemoteApiMode()) {
    return { data: localRecord, source: 'mock' };
  }
  try {
    const res = await request<ContributionRecord>(HR_API_ENDPOINTS.contributions(empId), {
      method: 'POST',
      body: JSON.stringify(item),
    });
    return { data: res.data || localRecord, source: 'remote' };
  } catch (err) {
    return { data: localRecord, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function saveEmployeeIdpApi(
  empId: string,
  plan: EmployeeIdpPlan
): Promise<HrApiResult<EmployeeIdpPlan>> {
  const local = { ...plan, updatedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<EmployeeIdpPlan>(HR_API_ENDPOINTS.employeeIdp(empId), {
      method: 'PUT',
      body: JSON.stringify(local),
    });
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function updatePortraitMoldApi(
  track: PortraitTrackKey,
  patch: Partial<HrRolePortraitMold>
): Promise<HrApiResult<Partial<HrRolePortraitMold> & { track: PortraitTrackKey; updatedAt: string }>> {
  const local = { ...patch, track, updatedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<HrRolePortraitMold>(HR_API_ENDPOINTS.portraitMoldByTrack(track), {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    return { data: { ...local, ...(res.data || {}) }, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function syncMoldToRecruitmentApi(
  track: PortraitTrackKey
): Promise<HrApiResult<{ track: PortraitTrackKey; syncedAt: string }>> {
  const local = { track, syncedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ track: PortraitTrackKey; syncedAt: string }>(
      HR_API_ENDPOINTS.portraitSyncRecruit(track),
      { method: 'POST' }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 6. 五大跨系统 AI 联动引擎 & 人事智能辅助（全部标注「辅助建议」+ 需人工确认）
// ============================================================================

export async function recommendIronTriangleAi(params: {
  brand: string;
  employees: HrEmployeeArchive[];
  attendanceList: HrAttendanceSummary[];
  projects: ProjectRecord[];
  deliveries: HubRow[];
}): Promise<
  HrApiResult<
    HrAiAdvisory<{
      preSales: IronTriangleMemberRec | null;
      delivery: IronTriangleMemberRec | null;
    }>
  >
> {
  const local = wrapAdvisory(recommendIronTriangleTeam(params));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{
      preSales: IronTriangleMemberRec | null;
      delivery: IronTriangleMemberRec | null;
    }>(HR_API_ENDPOINTS.ai.ironTriangle, {
      method: 'POST',
      body: JSON.stringify({ brand: params.brand }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function diagnoseVendorReadinessAi(params: {
  vendorStats: {
    brand: string;
    contractAmountWan: number;
    pipelineAmountWan: number;
    customerCount: number;
  }[];
  employees: HrEmployeeArchive[];
  baseDateStr?: string;
}): Promise<HrApiResult<HrAiAdvisory<VendorTierReadinessItem[]>>> {
  const local = wrapAdvisory(diagnoseVendorCertReadiness(params));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<VendorTierReadinessItem[]>(HR_API_ENDPOINTS.ai.vendorReadiness, {
      method: 'POST',
      body: JSON.stringify({ vendorStats: params.vendorStats, baseDateStr: params.baseDateStr }),
    });
    return {
      data: wrapAdvisory(Array.isArray(res.data) ? res.data : local.result),
      source: 'remote',
    };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function recommendTechDispatchAi(params: {
  brand?: string;
  title?: string;
  isDelivery: boolean;
  employees: HrEmployeeArchive[];
  attendanceList: HrAttendanceSummary[];
  deliveries: HubRow[];
}): Promise<HrApiResult<HrAiAdvisory<TechDispatchCandidate[]>>> {
  const local = wrapAdvisory(recommendDeliveryTechDispatch(params));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<TechDispatchCandidate[]>(HR_API_ENDPOINTS.ai.techDispatch, {
      method: 'POST',
      body: JSON.stringify({
        brand: params.brand,
        title: params.title,
        isDelivery: params.isDelivery,
      }),
    });
    return {
      data: wrapAdvisory(Array.isArray(res.data) ? res.data : local.result),
      source: 'remote',
    };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function recommendHandoverSuccessorAi(params: {
  fromOwner: string;
  targetCustomers: CustomerRecord[];
  allCustomers: CustomerRecord[];
  projects: ProjectRecord[];
  employees: HrEmployeeArchive[];
}): Promise<HrApiResult<HrAiAdvisory<HandoverSuccessorRec[]>>> {
  const local = wrapAdvisory(recommendCustomerHandoverSuccessor(params));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<HandoverSuccessorRec[]>(HR_API_ENDPOINTS.ai.handoverSuccessor, {
      method: 'POST',
      body: JSON.stringify({
        fromOwner: params.fromOwner,
        customerIds: params.targetCustomers.map((c) => c.id),
      }),
    });
    return {
      data: wrapAdvisory(Array.isArray(res.data) ? res.data : local.result),
      source: 'remote',
    };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function computeTalentRoiAi(params: {
  user: UserProfile | null | undefined;
  employees: HrEmployeeArchive[];
  payrollSlips: HrPayrollSlip[];
  projects: ProjectRecord[];
  getLiveOaMetrics: (emp: HrEmployeeArchive) => EmployeeLiveOaMetrics;
}): Promise<HrApiResult<HrAiAdvisory<TalentRoiSummary>>> {
  if (!canManageCompensation(params.user)) {
    return {
      data: wrapAdvisory({
        rows: [],
        totalAnnualCostWan: 0,
        totalAttributedWan: 0,
        avgRoiMultiple: 0,
        restricted: true,
      }),
      source: 'mock',
    };
  }

  const local = wrapAdvisory<TalentRoiSummary>(computeOrgTalentRoi(params));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<TalentRoiSummary>(HR_API_ENDPOINTS.ai.talentRoi, {
      method: 'POST',
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function parseResumeAi(
  rawText: string,
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>
): Promise<HrApiResult<HrAiAdvisory<ParsedResumeResult>>> {
  const local = wrapAdvisory(parseResumeText(rawText, portraitMolds));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<ParsedResumeResult>(HR_API_ENDPOINTS.ai.resumeParse, {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function getInterviewCopilotAi(
  cand: HrCandidateRecord,
  mold: HrRolePortraitMold,
  employees: HrEmployeeArchive[]
): Promise<HrApiResult<HrAiAdvisory<CandidateInterviewCopilot>>> {
  const local = wrapAdvisory(buildCandidateInterviewCopilot(cand, mold, employees));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<CandidateInterviewCopilot>(HR_API_ENDPOINTS.ai.interviewCopilot, {
      method: 'POST',
      body: JSON.stringify({ candidateId: cand.id }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function auditCredentialsAi(
  employees: HrEmployeeArchive[],
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>,
  baseDateStr?: string
): Promise<
  HrApiResult<HrAiAdvisory<{ expiringCerts: ExpiringCertAlert[]; trackGaps: TrackCertGapSummary[] }>>
> {
  const local = wrapAdvisory(auditOrgCredentials(employees, portraitMolds, baseDateStr));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{
      expiringCerts: ExpiringCertAlert[];
      trackGaps: TrackCertGapSummary[];
    }>(HR_API_ENDPOINTS.ai.credentialAudit, { method: 'GET' });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function discoverContributionsAi(params: {
  employees: HrEmployeeArchive[];
  customers: CustomerRecord[];
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  salesContracts: HubRow[];
  deliveries: HubRow[];
  getLiveOaMetrics: (emp: HrEmployeeArchive) => EmployeeLiveOaMetrics;
  dismissedKeys: string[];
}): Promise<HrApiResult<HrAiAdvisory<DiscoveredContributionSuggestion[]>>> {
  const local = wrapAdvisory(discoverOaContributions(params));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<DiscoveredContributionSuggestion[]>(
      HR_API_ENDPOINTS.ai.discoverContributions,
      { method: 'POST', body: JSON.stringify({ dismissedKeys: params.dismissedKeys }) }
    );
    return {
      data: wrapAdvisory(Array.isArray(res.data) ? res.data : local.result),
      source: 'remote',
    };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function analyzePerfCalibrationAi(
  emp: HrEmployeeArchive,
  draftGrade: HrPerformanceGrade,
  draftScore: number,
  activeEmployees: HrEmployeeArchive[],
  live: EmployeeLiveOaMetrics
): Promise<HrApiResult<HrAiAdvisory<PerfCalibrationAnalysis>>> {
  const local = wrapAdvisory(
    analyzePerfCalibration(emp, draftGrade, draftScore, activeEmployees, live)
  );
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<PerfCalibrationAnalysis>(HR_API_ENDPOINTS.ai.perfCalibration, {
      method: 'POST',
      body: JSON.stringify({ empId: emp.id, draftGrade, draftScore }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function recommendCompetencyAnchorAi(
  emp: HrEmployeeArchive,
  live: EmployeeLiveOaMetrics,
  moldBench: CompetencyFiveScores
): Promise<
  HrApiResult<
    HrAiAdvisory<{
      suggestedScores: CompetencyFiveScores;
      suggestedAction: HrEmployeeArchive['developmentAction'];
      draftNote: string;
      anchorHints: string[];
    }>
  >
> {
  const local = wrapAdvisory(recommendCompetencyAssessment(emp, live, moldBench));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{
      suggestedScores: CompetencyFiveScores;
      suggestedAction: HrEmployeeArchive['developmentAction'];
      draftNote: string;
      anchorHints: string[];
    }>(HR_API_ENDPOINTS.ai.competencyAnchor, {
      method: 'POST',
      body: JSON.stringify({ empId: emp.id }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function evaluateLeaveConflictAi(
  req: HrLeaveRequest,
  attendanceList: HrAttendanceSummary[],
  deliveries: HubRow[],
  projects: ProjectRecord[],
  onsiteDays: number
): Promise<HrApiResult<HrAiAdvisory<LeaveConflictHint>>> {
  const local = wrapAdvisory(
    evaluateLeaveConflictAndLoad(req, attendanceList, deliveries, projects, onsiteDays)
  );
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<LeaveConflictHint>(HR_API_ENDPOINTS.ai.leaveConflict, {
      method: 'POST',
      body: JSON.stringify({ leaveId: req.id, empName: req.empName, type: req.type }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function computeRetentionMeritAi(params: {
  user: UserProfile | null | undefined;
  emp: HrEmployeeArchive;
  activeEmployees: HrEmployeeArchive[];
  salaryHonorLogs: HrSalaryHonorLog[];
  attendanceList: HrAttendanceSummary[];
  live: EmployeeLiveOaMetrics;
  changeType?: '年度调薪' | '晋升调薪' | '荣誉表彰';
}): Promise<HrApiResult<HrAiAdvisory<MeritAndRetentionPlan | null>>> {
  if (!canManageCompensation(params.user)) {
    return { data: wrapAdvisory(null), source: 'mock' };
  }
  const local = wrapAdvisory<MeritAndRetentionPlan | null>(
    computeRetentionAndMeritPlan(
      params.emp,
      params.activeEmployees,
      params.salaryHonorLogs,
      params.attendanceList,
      params.live,
      params.changeType
    )
  );
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<MeritAndRetentionPlan>(HR_API_ENDPOINTS.ai.retentionMerit, {
      method: 'POST',
      body: JSON.stringify({ empId: params.emp.id, changeType: params.changeType }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function generateIdpDraftAi(
  emp: HrEmployeeArchive,
  allEmployees: HrEmployeeArchive[],
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>,
  live: EmployeeLiveOaMetrics
): Promise<HrApiResult<HrAiAdvisory<EmployeeIdpPlan>>> {
  const local = wrapAdvisory(
    buildEmployeeIdpSuggestion(emp, allEmployees, portraitMolds, live, getTodayStr())
  );
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<EmployeeIdpPlan>(HR_API_ENDPOINTS.ai.idpDraft, {
      method: 'POST',
      body: JSON.stringify({ empId: emp.id }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function minePortraitFromStarsAi(
  track: PortraitTrackKey,
  employees: HrEmployeeArchive[],
  currentMold: HrRolePortraitMold
): Promise<HrApiResult<HrAiAdvisory<SuccessProfileMiningResult>>> {
  const local = wrapAdvisory(mineSuccessProfileFromStars(track, employees, currentMold));
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<SuccessProfileMiningResult>(HR_API_ENDPOINTS.ai.portraitMine, {
      method: 'POST',
      body: JSON.stringify({ track }),
    });
    return { data: wrapAdvisory(res.data || local.result), source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export const hrApi = {
  bootstrapHrState,
  listEmployees,
  getEmployee360,
  createEmployee,
  addEmployeeCertificateApi,
  renewEmployeeCertificateApi,
  applyLifecycleEventApi,
  offboardWithHandoverApi,
  listCandidates,
  createCandidateApi,
  updateCandidateInterviewApi,
  advanceCandidateStageApi,
  onboardCandidateApi,
  listAttendance,
  submitLeaveRequestApi,
  decideLeaveRequestApi,
  listPayrollSlips,
  releaseAllPayrollsApi,
  releaseSinglePayrollApi,
  recordSalaryOrHonorApi,
  calibratePerformanceApi,
  archiveCyclePerformanceApi,
  saveCompetencyAssessmentApi,
  addContributionApi,
  saveEmployeeIdpApi,
  updatePortraitMoldApi,
  syncMoldToRecruitmentApi,
  recommendIronTriangleAi,
  diagnoseVendorReadinessAi,
  recommendTechDispatchAi,
  recommendHandoverSuccessorAi,
  computeTalentRoiAi,
  parseResumeAi,
  getInterviewCopilotAi,
  auditCredentialsAi,
  discoverContributionsAi,
  analyzePerfCalibrationAi,
  recommendCompetencyAnchorAi,
  evaluateLeaveConflictAi,
  computeRetentionMeritAi,
  generateIdpDraftAi,
  minePortraitFromStarsAi,
  canManageCompensation,
  canViewEmployeeSalary,
  filterAuthorizedPayrolls,
  filterAuthorizedSalaryLogs,
  maskSalaryDisplay,
};
