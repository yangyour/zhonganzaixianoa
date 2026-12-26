import { isRemoteApiMode } from '@/services/api/auth.api';
import { getAuthToken, request } from '@/services/http';
import {
  INITIAL_HR_ATTENDANCE,
  INITIAL_HR_CANDIDATES,
  INITIAL_HR_EMPLOYEES,
  INITIAL_HR_LEAVES,
  INITIAL_HR_PAYROLL,
  INITIAL_ROLE_PORTRAIT_MOLDS,
  INITIAL_SALARY_HONOR_LOGS,
  TRACK_DIMENSION_LABELS,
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
  offboardHandover: (empId: string) =>
    `/hr/employees/${encodeURIComponent(empId)}/offboard-handover`,
  certificates: '/hr/certificates',
  certificateById: (id: string) => `/hr/certificates/${encodeURIComponent(id)}`,
  candidates: '/hr/candidates',
  candidateById: (id: string) => `/hr/candidates/${encodeURIComponent(id)}`,
  candidateOnboard: (id: string) => `/hr/candidates/${encodeURIComponent(id)}/onboard`,
  attendance: '/hr/attendance',
  leaves: '/hr/leaves',
  leaveById: (id: string) => `/hr/leaves/${encodeURIComponent(id)}`,
  payroll: '/hr/payroll',
  payrollReleaseAll: '/hr/payroll/release-all',
  payrollReleaseOne: (id: string) => `/hr/payroll/${encodeURIComponent(id)}/release`,
  salaryHonors: '/hr/salary-honors',
  salaryAdjust: '/hr/salary-adjust',
  performance: '/hr/performance',
  performanceById: (id: string) => `/hr/performance/${encodeURIComponent(id)}`,
  competencyList: '/hr/competency',
  competencyById: (id: string) => `/hr/competency/${encodeURIComponent(id)}`,
  contributionsList: '/hr/contributions',
  idpList: '/hr/idp',
  idpById: (id: string) => `/hr/idp/${encodeURIComponent(id)}`,
  talentGrid: '/hr/talent-grid',
  portraits: '/hr/portraits',
  portraitById: (id: string) => `/hr/portraits/${encodeURIComponent(id)}`,
  portraitMolds: '/hr/portrait-molds',
  orgUsers: '/admin/org/users',
  orgDepts: '/admin/org/depts',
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
  meta?: Record<string, string>;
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

export type HrViewKey =
  | 'employeeArchive'
  | 'recruitment'
  | 'attendance'
  | 'compensation'
  | 'performance'
  | 'competency'
  | 'talentReview';

export interface HrBootstrapSnapshot {
  employees: HrEmployeeArchive[];
  candidates: HrCandidateRecord[];
  attendanceList: HrAttendanceSummary[];
  leaveRequests: HrLeaveRequest[];
  payrollSlips: HrPayrollSlip[];
  salaryHonorLogs: HrSalaryHonorLog[];
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>;
  canManageCompensation?: boolean;
  currentUserRole?: string;
}

export interface CreateEmployeeInput {
  employeeId?: string;
  deptId?: string;
  username?: string;
  hireDate?: string;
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

export interface OrgAccountOption {
  id: string;
  username: string;
  name: string;
  deptId: string;
  deptName: string;
  title: string;
  phone: string;
}

export interface SubmitLeaveInput extends Omit<HrLeaveRequest, 'id' | 'code' | 'status'> {
  employeeId?: string;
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
  successorId?: string;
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
// 薪酬与个人成本权限校验（非管理员 / HR / 财务严禁查看他人薪资）
// ============================================================================

const HR_EXEC_ROLE_PATTERN = /(HRBP|HR|人事经理|人事专员|人力资源|薪酬|财务|总经理|总裁|CHO|CFO|CEO|系统管理员|超级管理员)/i;
const HR_EXEC_DEPT_PATTERN = /(总经办|人力|人事|财务中心|战略运营)/i;

function readJwtSubject(): string | null {
  try {
    const token = getAuthToken();
    if (!token || token.split('.').length < 2) return null;
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded)) as { sub?: unknown };
    return typeof decoded.sub === 'string' && decoded.sub ? decoded.sub : null;
  } catch {
    return null;
  }
}

export function canManageCompensation(
  user?: UserProfile | null,
  serverCanManage?: boolean | null
): boolean {
  if (!user) return false;
  // 后端明确返回不可管理薪酬时，无条件锁定个人隔离模式
  if (serverCanManage === false) return false;
  // 在远程模式下若 JWT 主体指向非管理员普通账号且与前端缓存账号不一致，优先锁死等待后端鉴权
  if (isRemoteApiMode() && serverCanManage == null) {
    const sub = readJwtSubject();
    const expectedSub = user.username ? `user:${user.username.trim().toLowerCase()}` : '';
    if (sub && expectedSub && sub.toLowerCase() !== expectedSub && sub.toLowerCase() !== 'user:admin') {
      return false;
    }
  }
  // 普通员工 SELF_ONLY 非管理员严禁访问全公司薪酬
  if (!user.isAdmin && user.dataScope === 'SELF_ONLY') return false;
  if (user.isAdmin) return true;
  if (serverCanManage === true) return true;
  if (user.role === 'HRBP' || user.role === '人事经理') return true;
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
  const userUsername = user.username?.trim().toLowerCase() || '';
  const targetUsername = target.username?.trim().toLowerCase() || '';
  if (targetUsername && userUsername && targetUsername === userUsername) return true;

  const targetName = (target.name || target.empName || '').trim();
  if (targetName && user.name && targetName === user.name.trim()) return true;

  const targetId = (target.id || target.empId || '').trim().toLowerCase();
  if (targetId) {
    if (user.id && targetId === user.id.trim().toLowerCase()) return true;
    if (userUsername && (targetId === userUsername || targetId === `user:${userUsername}`)) return true;
    const jwtSub = readJwtSubject();
    if (jwtSub && targetId === jwtSub.trim().toLowerCase()) return true;
  }
  return false;
}

export function canViewEmployeeSalary(
  user: UserProfile | null | undefined,
  target: { id?: string; empId?: string; name?: string; empName?: string; username?: string },
  serverCanManage?: boolean | null
): boolean {
  if (canManageCompensation(user, serverCanManage)) return true;
  return isSelfEmployee(user, target);
}

export function maskSalaryDisplay(): string {
  return '¥***,***';
}

/**
 * 工资条严格按权限过滤：管理员/HR/财务看全量，普通员工仅可见本人
 */
export function filterAuthorizedPayrolls(
  slips: HrPayrollSlip[],
  user?: UserProfile | null,
  serverCanManage?: boolean | null
): HrPayrollSlip[] {
  if (canManageCompensation(user, serverCanManage)) return slips;
  return slips.filter((s) => isSelfEmployee(user, { empId: s.empId, empName: s.empName }));
}

/**
 * 调薪与荣誉日志权限过滤：非管理员/HR 仅可看本人调薪，他人仅保留公开荣誉且脱敏薪资字段
 */
export function filterAuthorizedSalaryLogs(
  logs: HrSalaryHonorLog[],
  user?: UserProfile | null,
  serverCanManage?: boolean | null
): HrSalaryHonorLog[] {
  if (canManageCompensation(user, serverCanManage)) return logs;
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

// ============================================================================
// 后端 DTO 健壮适配（兼容 /hr/bootstrap 与各分模块接口蛇形/驼峰混合返回）
// ============================================================================

type RawRec = Record<string, unknown>;

const VALID_TRACKS: HrRoleTrack[] = ['销售序列', '售前方案', '交付售后', '技术开发', '商务职能'];
const VALID_PORTRAIT_TRACKS: PortraitTrackKey[] = ['销售序列', '售前方案', '交付售后', '技术开发'];

const DEPT_ID_NAME_MAP: Record<string, string> = {
  'dept:sales-1': '销售一部（政企与制造）',
  'dept:sales-2': '销售二部（金融与大客户）',
  'dept:13': '销售二部（金融与大客户）',
  'dept:09': '销售三部',
  'dept:14': '销售四部',
  'dept:08': '销售部',
  'dept:10': '大客户商业部',
  'dept:11': '品牌事业部',
  'dept:presales': '技术售前与解决方案部',
  'dept:delivery': '交付工程与售后服务中心',
  'dept:05': '交付工程与售后服务中心',
  'dept:commerce': '商务与供应链部',
  'dept:06': '商务与供应链部',
  'dept:07': '采购部',
  'dept:finance': '商务与财务中心',
  'dept:02': '软件开发部',
  'dept:hq': '总经办 / 战略运营中心',
  'dept:office': '总经办 / 战略运营中心',
  'dept:hr': '人力资源与行政部',
  'dept:04': '人力资源与行政部',
};

const DEPT_SHORT_NAME_MAP: Record<string, string> = {
  '销售一部': '销售一部',
  '销售二部': '销售二部',
  '销售三部': '销售三部',
  '销售四部': '销售四部',
  '销售部': '销售部',
  '大客户商业部': '大客户商业部',
  '品牌事业部': '品牌事业部',
  '技术售前与解决方案部': '售前部',
  '技术售前部': '售前部',
  '售前方案部': '售前部',
  '售前部': '售前部',
  '交付工程与售后服务中心': '售后部',
  '交付售后部': '售后部',
  '交付部': '售后部',
  '售后服务中心': '售后部',
  '售后部': '售后部',
  '商务与供应链部': '商务部',
  '商务部': '商务部',
  '采购部': '采购',
  '采购': '采购',
  '商务与财务中心': '财务部',
  '财务中心': '财务部',
  '财务部': '财务部',
  '软件开发部': '软件开发部',
  '技术开发部': '软件开发部',
  '研发部': '软件开发部',
  '人力资源与行政部': '职能中心',
  '行政人事部': '职能中心',
  '职能中心': '职能中心',
  '总经办 / 战略运营中心': '龙讯智算',
  '总经办': '龙讯智算',
  '龙讯智算': '龙讯智算',
};

const DEPT_NAME_TO_ID_MAP: Record<string, string> = {
  '销售一部': 'dept:sales-1',
  '销售一部（政企与制造）': 'dept:sales-1',
  '销售二部': 'dept:13',
  '销售二部（金融与大客户）': 'dept:13',
  '销售三部': 'dept:09',
  '销售四部': 'dept:14',
  '销售部': 'dept:08',
  '大客户商业部': 'dept:10',
  '品牌事业部': 'dept:11',
  '售前部': 'dept:presales',
  '技术售前与解决方案部': 'dept:presales',
  '售后部': 'dept:05',
  '交付部': 'dept:05',
  '交付工程与售后服务中心': 'dept:05',
  '商务部': 'dept:06',
  '商务与供应链部': 'dept:06',
  '采购': 'dept:07',
  '采购部': 'dept:07',
  '财务部': 'dept:finance',
  '商务与财务中心': 'dept:finance',
  '软件开发部': 'dept:02',
  '技术开发部': 'dept:02',
  '职能中心': 'dept:04',
  '人力资源与行政部': 'dept:04',
  '龙讯智算': 'dept:office',
  '总经办': 'dept:office',
  '总经办 / 战略运营中心': 'dept:office',
};

export const PORTRAIT_TRACK_ID_MAP: Record<PortraitTrackKey, 'sales' | 'presales' | 'delivery' | 'development'> = {
  销售序列: 'sales',
  售前方案: 'presales',
  交付售后: 'delivery',
  技术开发: 'development',
};

// 记录远程后端各子表的主键 ID（支持 PUT /hr/<resource>/:id 精确更新，避免 UNIQUE 冲突）
const perfRecordIdCache = new Map<string, string>();
const competencyRecordIdCache = new Map<string, string>();
const idpRecordIdCache = new Map<string, string>();

export function cleanDeptShortName(dept: string): string {
  const trimmed = (dept || '').trim();
  if (!trimmed) return '销售一部';
  if (DEPT_SHORT_NAME_MAP[trimmed]) return DEPT_SHORT_NAME_MAP[trimmed];
  const stripped = trimmed.replace(/[（(][^）)]*[）)]/g, '').trim();
  if (DEPT_SHORT_NAME_MAP[stripped]) return DEPT_SHORT_NAME_MAP[stripped];
  return stripped || '销售一部';
}

export function resolveDeptId(
  dept: string,
  liveDepts?: Array<{ id: string; name: string }>
): string {
  const trimmed = (dept || '').trim();
  if (!trimmed) return 'dept:sales-1';
  if (trimmed.startsWith('dept:')) return trimmed;
  const shortName = cleanDeptShortName(trimmed);
  if (liveDepts && liveDepts.length > 0) {
    const exact = liveDepts.find((d) => d.name === trimmed || d.name === shortName);
    if (exact?.id) return exact.id;
    const fuzzy = liveDepts.find(
      (d) =>
        (shortName && d.name.includes(shortName)) ||
        (d.name && shortName.includes(d.name))
    );
    if (fuzzy?.id) return fuzzy.id;
  }
  return DEPT_NAME_TO_ID_MAP[trimmed] || DEPT_NAME_TO_ID_MAP[shortName] || 'dept:sales-1';
}

function toBackendCandidateStatus(
  stage: HrCandidateStage | string
): 'applied' | 'interview' | 'offer' | 'rejected' | 'onboarded' {
  const s = (stage || '').trim();
  const low = s.toLowerCase();
  if (s === '已入职' || low === 'onboarded' || low === 'hired') return 'onboarded';
  if (s === 'Offer待入职' || low === 'offer') return 'offer';
  if (s === '已淘汰' || s === '淘汰' || low === 'rejected') return 'rejected';
  if (
    s === 'HR沟通' ||
    s === '业务一面' ||
    s === '业务二面' ||
    low === 'interview' ||
    low === 'interview1' ||
    low === 'interview2' ||
    low === 'hr'
  ) {
    return 'interview';
  }
  return 'applied';
}

function clampScore(v: unknown, fallback = 80): number {
  const n = numVal(v, fallback);
  return Math.min(100, Math.max(0, Math.round(n)));
}

function fiveScoresToArray(scores: CompetencyFiveScores): [number, number, number, number, number] {
  return [
    clampScore(scores.d1),
    clampScore(scores.d2),
    clampScore(scores.d3),
    clampScore(scores.d4),
    clampScore(scores.d5),
  ];
}

function normalizeIsoDate(val: string | undefined, fallback: string): string {
  const s = (val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return fallback;
}

async function lookupRemoteRecordId(
  endpoint: string,
  empId: string,
  year?: number
): Promise<string | null> {
  try {
    const res = await request<unknown>(
      `${endpoint}?employeeId=${encodeURIComponent(empId)}`,
      { method: 'GET' }
    );
    const rows = asRecArray(res.data);
    if (rows.length === 0) return null;
    if (year !== undefined) {
      const matched = rows.find((r) => numVal(r.year) === year);
      return matched ? strVal(matched.id) || null : null;
    }
    return strVal(rows[0].id) || null;
  } catch {
    return null;
  }
}

function asRec(val: unknown): RawRec {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as RawRec) : {};
}

function asRecArray(val: unknown): RawRec[] {
  if (Array.isArray(val)) return val.map(asRec);
  const obj = asRec(val);
  if (Array.isArray(obj.items)) return (obj.items as unknown[]).map(asRec);
  if (Array.isArray(obj.list)) return (obj.list as unknown[]).map(asRec);
  return [];
}

function strVal(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val.trim() || fallback;
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return fallback;
}

function numVal(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function normDate(val: unknown, fallback: string): string {
  const s = strVal(val);
  if (!s) return fallback;
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function normMonth(val: unknown, fallback = '2026-12'): string {
  const s = strVal(val);
  if (!s) return fallback;
  return s.length >= 7 ? s.slice(0, 7) : s;
}

function normTrack(val: unknown, fallback: HrRoleTrack = '销售序列'): HrRoleTrack {
  const s = strVal(val);
  if (VALID_TRACKS.includes(s as HrRoleTrack)) return s as HrRoleTrack;
  const low = s.toLowerCase();
  if (low.includes('sale') || low.includes('销售')) return '销售序列';
  if (low.includes('presale') || low.includes('售前')) return '售前方案';
  if (low.includes('deliver') || low.includes('售后') || low.includes('交付')) return '交付售后';
  if (low.includes('dev') || low.includes('技术') || low.includes('研发')) return '技术开发';
  if (low.includes('comm') || low.includes('bus') || low.includes('商务') || low.includes('职能')) return '商务职能';
  return fallback;
}

function normLifecycleStatus(val: unknown, fallback: HrEmployeeArchive['status'] = '在职'): HrEmployeeArchive['status'] {
  const s = strVal(val).toLowerCase();
  if (!s) return fallback;
  if (s === 'resigned' || s === 'offboarded' || s === '已离职' || s === '离职') return '已离职';
  if (s === 'probation' || s === '试用期' || s === '试用') return '试用期';
  if (s === 'active' || s === '在职') return '在职';
  return fallback;
}

function normCandidateStage(val: unknown, fallback: HrCandidateStage = '简历初筛'): HrCandidateStage {
  const s = strVal(val);
  const stages: HrCandidateStage[] = ['简历初筛', 'HR沟通', '业务一面', '业务二面', 'Offer待入职', '已入职'];
  if (stages.includes(s as HrCandidateStage)) return s as HrCandidateStage;
  const low = s.toLowerCase();
  if (low === 'onboarded' || low === 'hired') return '已入职';
  if (low === 'offer') return 'Offer待入职';
  if (low === 'interview2' || low === 'final') return '业务二面';
  if (low === 'interview' || low === 'interview1') return '业务一面';
  if (low === 'hr' || low === 'hr_screen') return 'HR沟通';
  if (low === 'applied' || low === 'screening' || low === 'rejected') return '简历初筛';
  return fallback;
}

function normPerfGrade(val: unknown, fallback: HrPerformanceGrade = 'B+'): HrPerformanceGrade {
  const s = strVal(val).toUpperCase();
  if (s === 'S' || s === 'A' || s === 'B+' || s === 'B' || s === 'C') return s;
  if (s === 'D') return 'C';
  return fallback;
}

function normLeaveStatus(val: unknown, fallback: HrLeaveRequest['status'] = '待处理'): HrLeaveRequest['status'] {
  const s = strVal(val).toLowerCase();
  if (s === 'approved' || s === '已通过') return '已通过';
  if (s === 'rejected' || s === '驳回') return '驳回';
  if (s === 'pending' || s === '待处理') return '待处理';
  return fallback;
}

function normEducation(val: unknown, fallback: '硕士' | '本科' | '大专' = '本科'): '硕士' | '本科' | '大专' {
  const s = strVal(val);
  if (s === '硕士' || s === '本科' || s === '大专') return s;
  if (s.includes('硕') || s.includes('博')) return '硕士';
  if (s.includes('专')) return '大专';
  return fallback;
}

function parseFiveScores(raw: unknown, fallback: CompetencyFiveScores): CompetencyFiveScores {
  let target = raw;
  if (typeof target === 'string' && target.trim().startsWith('[') || (typeof target === 'string' && target.trim().startsWith('{'))) {
    try {
      target = JSON.parse(target);
    } catch {
      target = null;
    }
  }
  const clamp = (n: number, fb: number) => {
    const v = Number.isFinite(n) ? Math.round(n) : fb;
    return Math.min(100, Math.max(0, v));
  };
  if (Array.isArray(target) && target.length >= 5) {
    return {
      d1: clamp(numVal(target[0], fallback.d1), fallback.d1),
      d2: clamp(numVal(target[1], fallback.d2), fallback.d2),
      d3: clamp(numVal(target[2], fallback.d3), fallback.d3),
      d4: clamp(numVal(target[3], fallback.d4), fallback.d4),
      d5: clamp(numVal(target[4], fallback.d5), fallback.d5),
    };
  }
  if (target && typeof target === 'object' && !Array.isArray(target)) {
    const o = target as RawRec;
    if (o.d1 !== undefined || o.d2 !== undefined) {
      return {
        d1: clamp(numVal(o.d1, fallback.d1), fallback.d1),
        d2: clamp(numVal(o.d2, fallback.d2), fallback.d2),
        d3: clamp(numVal(o.d3, fallback.d3), fallback.d3),
        d4: clamp(numVal(o.d4, fallback.d4), fallback.d4),
        d5: clamp(numVal(o.d5, fallback.d5), fallback.d5),
      };
    }
  }
  return { ...fallback };
}

function resolveDeptName(raw: RawRec, seedDept?: string): string {
  const direct = strVal(raw.dept) || strVal(raw.deptName) || strVal(raw.department);
  if (direct && !direct.startsWith('dept:')) return direct;
  const deptId = strVal(raw.deptId) || direct;
  if (deptId && DEPT_ID_NAME_MAP[deptId]) return DEPT_ID_NAME_MAP[deptId];
  return seedDept || direct || '业务与技术中心';
}

function findSeedEmployee(raw: RawRec): HrEmployeeArchive | undefined {
  const id = strVal(raw.id || raw.employeeId || raw.empId).toLowerCase();
  const uname = strVal(raw.username).toLowerCase() || (id.startsWith('user:') ? id.slice(5) : '');
  const name = strVal(raw.name || raw.empName);
  return INITIAL_HR_EMPLOYEES.find(
    (s) =>
      (id && s.id.toLowerCase() === id) ||
      (uname && s.username.toLowerCase() === uname) ||
      (name && s.name === name)
  );
}

function adaptPortraitMolds(
  rawPortraits: unknown,
  fallback: Record<PortraitTrackKey, HrRolePortraitMold>
): Record<PortraitTrackKey, HrRolePortraitMold> {
  const next: Record<PortraitTrackKey, HrRolePortraitMold> = {
    销售序列: { ...fallback['销售序列'] },
    售前方案: { ...fallback['售前方案'] },
    交付售后: { ...fallback['交付售后'] },
    技术开发: { ...fallback['技术开发'] },
  };
  if (!rawPortraits) return next;

  const applyOne = (item: RawRec, keyHint?: string) => {
    const trackCandidate = normTrack(item.track ?? keyHint, '销售序列');
    if (!VALID_PORTRAIT_TRACKS.includes(trackCandidate as PortraitTrackKey)) return;
    const key = trackCandidate as PortraitTrackKey;
    const base = next[key];
    const traitsRaw = item.hiringTraits ?? item.traits;
    const hiringTraits = Array.isArray(traitsRaw)
      ? traitsRaw.map((t) => strVal(t)).filter(Boolean)
      : typeof traitsRaw === 'string' && traitsRaw.trim()
      ? traitsRaw
          .split(/[、,，;；\n]+/)
          .map((t) => t.trim())
          .filter(Boolean)
      : base.hiringTraits;
    const coreVendors = Array.isArray(item.coreVendors)
      ? item.coreVendors.map((v) => strVal(v)).filter(Boolean)
      : base.coreVendors;
    const dimLabels =
      Array.isArray(item.dimensionLabels) && item.dimensionLabels.length === 5
        ? (item.dimensionLabels.map((d) => strVal(d)) as [string, string, string, string, string])
        : base.dimensionLabels;

    next[key] = {
      ...base,
      moldName: strVal(item.moldName, base.moldName),
      dimensionLabels: dimLabels,
      benchmarkScores: parseFiveScores(item.benchmarkScores ?? item.benchmark_scores, base.benchmarkScores),
      educationReq: strVal(item.educationReq, base.educationReq),
      expReq: strVal(item.expReq, base.expReq),
      coreVendors: coreVendors.length ? coreVendors : base.coreVendors,
      requiredCerts: Array.isArray(item.requiredCerts)
        ? item.requiredCerts.map((c) => strVal(c)).filter(Boolean)
        : base.requiredCerts,
      hiringTraits: hiringTraits.length ? hiringTraits : base.hiringTraits,
      updatedAt: normDate(item.updatedAt, base.updatedAt),
    };
  };

  if (Array.isArray(rawPortraits)) {
    rawPortraits.forEach((row) => applyOne(asRec(row)));
  } else if (typeof rawPortraits === 'object') {
    Object.entries(rawPortraits as Record<string, unknown>).forEach(([k, v]) => {
      applyOne(asRec(v), k);
    });
  }
  return next;
}

function adaptEmployeesFromRaw(
  rawEmployees: RawRec[],
  aux: {
    performance?: RawRec[];
    competency?: RawRec[];
    talentGrid?: RawRec[];
    certificates?: RawRec[];
    contributions?: RawRec[];
    milestones?: RawRec[];
    idp?: RawRec[];
    payroll?: RawRec[];
  },
  allowAllSalaries: boolean,
  user?: UserProfile | null
): HrEmployeeArchive[] {
  const groupByEmp = (list?: RawRec[]) => {
    const map = new Map<string, RawRec[]>();
    (list || []).forEach((item) => {
      const k = strVal(item.employeeId || item.empId || item.id);
      if (!k) return;
      const arr = map.get(k) || [];
      arr.push(item);
      map.set(k, arr);
    });
    return map;
  };

  const perfMap = groupByEmp(aux.performance);
  const compMap = groupByEmp(aux.competency);
  const gridMap = groupByEmp(aux.talentGrid);
  const certMap = groupByEmp(aux.certificates);
  const contribMap = groupByEmp(aux.contributions);
  const milestoneMap = groupByEmp(aux.milestones);
  const idpMap = groupByEmp(aux.idp);
  const payrollMap = groupByEmp(aux.payroll);

  // 缓存远程记录真实主键 ID，供后续 PUT 更新对齐后端 PK 避免 UNIQUE 冲突
  (aux.performance || []).forEach((row) => {
    const rid = strVal(row.id);
    const eid = strVal(row.employeeId || row.empId);
    const yr = numVal(row.year, 2026);
    if (rid && eid) perfRecordIdCache.set(`${eid}:${yr}`, rid);
  });
  (aux.competency || []).forEach((row) => {
    const rid = strVal(row.id);
    const eid = strVal(row.employeeId || row.empId);
    const yr = numVal(row.year, 2026);
    if (rid && eid) competencyRecordIdCache.set(`${eid}:${yr}`, rid);
  });
  (aux.idp || []).forEach((row) => {
    const rid = strVal(row.id);
    const eid = strVal(row.employeeId || row.empId);
    if (rid && eid) idpRecordIdCache.set(eid, rid);
  });

  const empNameById = new Map<string, string>();
  rawEmployees.forEach((raw) => {
    const eid = strVal(raw.id || raw.employeeId);
    const ename = strVal(raw.name || raw.empName);
    if (eid && ename) empNameById.set(eid, ename);
  });
  INITIAL_HR_EMPLOYEES.forEach((s) => {
    if (!empNameById.has(s.id)) empNameById.set(s.id, s.name);
    if (s.username && !empNameById.has(`user:${s.username}`)) {
      empNameById.set(`user:${s.username}`, s.name);
    }
  });

  const resolvedSeeds = rawEmployees.map((raw) => findSeedEmployee(raw));
  const usedCodes = new Set<string>();
  const assignedCodes: string[] = new Array(rawEmployees.length).fill('');

  // 第一轮：优先保留数据库显式工号（若源数据本身撞号则去重）
  rawEmployees.forEach((raw, idx) => {
    const explicitCode = strVal(raw.empCode || raw.emp_code || raw.employeeCode);
    if (explicitCode && !usedCodes.has(explicitCode)) {
      assignedCodes[idx] = explicitCode;
      usedCodes.add(explicitCode);
    }
  });

  // 第二轮：保留匹配到的种子员工工号（如王海洋 ZA-005）
  rawEmployees.forEach((_, idx) => {
    if (assignedCodes[idx]) return;
    const seedCode = resolvedSeeds[idx]?.empCode?.trim();
    if (seedCode && !usedCodes.has(seedCode)) {
      assignedCodes[idx] = seedCode;
      usedCodes.add(seedCode);
    }
  });

  // 第三轮：为缺省员工分配绝对不重复的递增工号 ZA-00X
  let nextCodeNum = 1;
  rawEmployees.forEach((_, idx) => {
    if (assignedCodes[idx]) return;
    let candidate = `ZA-${String(nextCodeNum).padStart(3, '0')}`;
    while (usedCodes.has(candidate)) {
      nextCodeNum += 1;
      candidate = `ZA-${String(nextCodeNum).padStart(3, '0')}`;
    }
    assignedCodes[idx] = candidate;
    usedCodes.add(candidate);
    nextCodeNum += 1;
  });

  return rawEmployees.map((raw, idx) => {
    const seed = resolvedSeeds[idx];
    const id = strVal(raw.id || raw.employeeId, seed?.id || `emp-remote-${idx + 1}`);
    const name = strVal(raw.name || raw.empName, seed?.name || `员工${idx + 1}`);
    const username =
      strVal(raw.username) ||
      (id.startsWith('user:') ? id.slice(5) : '') ||
      seed?.username ||
      `user${idx + 1}`;
    const track = normTrack(raw.track, seed?.track || '销售序列');
    const dept = resolveDeptName(raw, seed?.dept);
    const title = strVal(raw.title, seed?.title || (track === '销售序列' ? '客户经理' : '专业工程师'));
    const status = normLifecycleStatus(raw.status, seed?.status || '在职');
    const joinDate = normDate(raw.joinDate ?? raw.hireDate, seed?.joinDate || '2024-01-15');
    const leaveDate = raw.leaveDate || raw.offboardDate ? normDate(raw.leaveDate ?? raw.offboardDate, '') : seed?.leaveDate;

    const empPerfRows = (perfMap.get(id) || []).sort((a, b) => numVal(b.year) - numVal(a.year));
    const latestPerf = empPerfRows[0];
    const empCompRows = (compMap.get(id) || []).sort((a, b) => numVal(b.year) - numVal(a.year));
    const latestComp = empCompRows[0];
    const gridRow = (gridMap.get(id) || [])[0];
    const slipRow = (payrollMap.get(id) || [])[0];

    const canSeeSalary = allowAllSalaries || isSelfEmployee(user, { id, name, username });
    const rawSalary =
      raw.baseMonthlySalary ?? raw.baseSalary ?? slipRow?.basePay ?? slipRow?.baseSalary;
    const baseMonthlySalary = canSeeSalary
      ? numVal(rawSalary, seed?.baseMonthlySalary ?? 16000)
      : 0;

    const currentPerfGrade = normPerfGrade(
      raw.currentPerfGrade ?? raw.grade ?? latestPerf?.grade ?? gridRow?.grade,
      seed?.currentPerfGrade || 'B+'
    );
    const currentPerfScore = numVal(
      raw.currentPerfScore ?? raw.score ?? latestPerf?.score,
      seed?.currentPerfScore ?? 84
    );

    const fallbackScores: CompetencyFiveScores = seed?.competencyScores || {
      d1: 84,
      d2: 82,
      d3: 84,
      d4: 83,
      d5: 82,
    };
    const rawScores =
      raw.competencyScores ??
      raw.dimensions ??
      latestComp?.dimensions ??
      latestComp?.scores;
    const competencyScores = rawScores
      ? parseFiveScores(rawScores, fallbackScores)
      : gridRow && numVal(gridRow.compositeScore) > 0
      ? (() => {
          const s = Math.min(98, Math.max(60, Math.round(numVal(gridRow.compositeScore))));
          return { d1: s, d2: Math.max(60, s - 2), d3: s, d4: Math.max(60, s - 1), d5: Math.max(60, s - 2) };
        })()
      : { ...fallbackScores };

    // Certificates
    const rawCerts = Array.isArray(raw.certificates)
      ? (raw.certificates as unknown[]).map(asRec)
      : certMap.get(id) || [];
    const certificates: EmployeeCertificate[] =
      rawCerts.length > 0
        ? rawCerts.map((c, ci) => {
            const vendor = strVal(c.vendor || c.vendorBrand) || undefined;
            const catRaw = strVal(c.category);
            const category: EmployeeCertificate['category'] =
              catRaw === '学历学位' || catRaw === '原厂认证' || catRaw === '行业资质'
                ? catRaw
                : vendor
                ? '原厂认证'
                : '行业资质';
            return {
              id: strVal(c.id, `cert-${id}-${ci}`),
              name: strVal(c.name, vendor ? `${vendor}原厂认证` : '专业资质证书'),
              category,
              vendor,
              level: strVal(c.level, vendor ? '原厂认证' : '专业级'),
              certNo: strVal(c.certNo, `CERT-${String(ci + 1).padStart(4, '0')}`),
              issueDate: normDate(c.issueDate, '2025-01-15'),
              expireDate: c.expireDate ? normDate(c.expireDate, '') || undefined : undefined,
            };
          })
        : seed?.certificates || [];

    // Annual records
    const rawAnnual = Array.isArray(raw.annualRecords)
      ? (raw.annualRecords as unknown[]).map(asRec)
      : [];
    const annualRecords =
      rawAnnual.length > 0
        ? rawAnnual.map((r) => ({
            year: numVal(r.year, 2026),
            perfGrade: normPerfGrade(r.perfGrade ?? r.grade, currentPerfGrade),
            perfScore: numVal(r.perfScore ?? r.score, currentPerfScore),
            salaryMonthlyBefore: canSeeSalary ? numVal(r.salaryMonthlyBefore, baseMonthlySalary) : 0,
            salaryMonthlyAfter: canSeeSalary ? numVal(r.salaryMonthlyAfter, baseMonthlySalary) : 0,
            raisePercent: canSeeSalary ? numVal(r.raisePercent, 0) : 0,
            honors: Array.isArray(r.honors) ? r.honors.map((h) => strVal(h)).filter(Boolean) : [],
            summary: strVal(r.summary, '年度综合考核达标'),
          }))
        : empPerfRows.length > 0
        ? empPerfRows.map((r) => {
            const seedYr = seed?.annualRecords.find((sr) => sr.year === numVal(r.year, 2026));
            return {
              year: numVal(r.year, 2026),
              perfGrade: normPerfGrade(r.grade, currentPerfGrade),
              perfScore: numVal(r.score, currentPerfScore),
              salaryMonthlyBefore: canSeeSalary ? (seedYr?.salaryMonthlyBefore ?? baseMonthlySalary) : 0,
              salaryMonthlyAfter: canSeeSalary ? (seedYr?.salaryMonthlyAfter ?? baseMonthlySalary) : 0,
              raisePercent: canSeeSalary ? (seedYr?.raisePercent ?? 0) : 0,
              honors: seedYr?.honors || [],
              summary: strVal(r.summary, seedYr?.summary || '年度绩效考核核定'),
            };
          })
        : seed?.annualRecords || [
            {
              year: 2026,
              perfGrade: currentPerfGrade,
              perfScore: currentPerfScore,
              salaryMonthlyBefore: baseMonthlySalary,
              salaryMonthlyAfter: baseMonthlySalary,
              raisePercent: 0,
              honors: [],
              summary: '年度综合考核记录',
            },
          ];

    // Contributions
    const rawContribs = Array.isArray(raw.contributions)
      ? (raw.contributions as unknown[]).map(asRec)
      : contribMap.get(id) || [];
    const contributions: ContributionRecord[] =
      rawContribs.length > 0
        ? rawContribs.map((ct, ci) => {
            const rawDesc = strVal(ct.title || ct.description, '业务专项贡献');
            let parsedDim = strVal(ct.dimension);
            let parsedTitle = rawDesc;
            let parsedMetric = strVal(ct.metricText);
            if (!parsedDim && rawDesc.startsWith('[')) {
              const closeIdx = rawDesc.indexOf(']');
              if (closeIdx > 1) {
                parsedDim = rawDesc.slice(1, closeIdx).trim();
                parsedTitle = rawDesc.slice(closeIdx + 1).trim();
              }
            }
            if (!parsedMetric) {
              const mMatch = parsedTitle.match(/^(.*?)（([^）]+)）$/);
              if (mMatch) {
                parsedTitle = mMatch[1].trim() || parsedTitle;
                parsedMetric = mMatch[2].trim();
              }
            }
            return {
              id: strVal(ct.id, `ct-${id}-${ci}`),
              year: numVal(ct.year, 2026),
              dimension: parsedDim || TRACK_DIMENSION_LABELS[track][0],
              title: parsedTitle || '业务专项贡献',
              metricText: parsedMetric || '已核验生效',
              points: numVal(ct.points, 15),
              verifiedBy: strVal(ct.verifiedBy, '管理员'),
              date: normDate(ct.date ?? ct.createdAt, getTodayStr()),
            };
          })
        : seed?.contributions || [];

    // Milestones
    const rawMs = Array.isArray(raw.milestones)
      ? (raw.milestones as unknown[]).map(asRec)
      : milestoneMap.get(id) || [];
    const validMsEvents = ['入职建档', '试用转正', '晋升调级', '岗位调动', '年度表彰', '离职归档'] as const;
    const milestones =
      rawMs.length > 0
        ? rawMs.map((m, mi) => {
            const evStr = strVal(m.event, '入职建档');
            const event = (validMsEvents.find((v) => v === evStr) ||
              (evStr.includes('离职')
                ? '离职归档'
                : evStr.includes('调') || evStr.includes('晋升')
                ? '晋升调级'
                : evStr.includes('转正')
                ? '试用转正'
                : '入职建档')) as HrEmployeeArchive['milestones'][number]['event'];
            return {
              id: strVal(m.id, `ms-${id}-${mi}`),
              date: normDate(m.date ?? m.occurredAt, joinDate),
              event,
              detail: strVal(m.detail, evStr),
            };
          })
        : seed?.milestones || [
            {
              id: `ms-${id}-0`,
              date: joinDate,
              event: '入职建档' as const,
              detail: `入职${dept}，担任${title}`,
            },
          ];

    // IDP
    const rawIdp = raw.idpPlan ? asRec(raw.idpPlan) : (idpMap.get(id) || [])[0];
    const resolvedMentorRaw = rawIdp ? strVal(rawIdp.mentorName || rawIdp.mentorId) : '';
    const resolvedMentorName =
      (resolvedMentorRaw && empNameById.get(resolvedMentorRaw)) ||
      resolvedMentorRaw ||
      '陈志远';
    const idpPlan: EmployeeIdpPlan | undefined = rawIdp
      ? {
          mentorName: resolvedMentorName,
          mentorTitle: strVal(rawIdp.mentorTitle, '业务导师'),
          focusDimensions: Array.isArray(rawIdp.focusDimensions)
            ? rawIdp.focusDimensions.map((d) => strVal(d)).filter(Boolean)
            : [TRACK_DIMENSION_LABELS[track][0]],
          targetCert: strVal(rawIdp.targetCert, '原厂高级专业认证'),
          targetVendor: strVal(rawIdp.targetVendor) || undefined,
          milestones: {
            day30: strVal(asRec(rawIdp.milestones).day30 ?? rawIdp.day30, '完成岗位标杆方法论对齐'),
            day60: strVal(asRec(rawIdp.milestones).day60 ?? rawIdp.day60, '独立交付重点项目方案'),
            day90: strVal(asRec(rawIdp.milestones).day90 ?? rawIdp.day90, '完成能力跃迁复盘验收'),
          },
          updatedAt: normDate(rawIdp.updatedAt, getTodayStr()),
        }
      : seed?.idpPlan;

    const devActions: HrEmployeeArchive['developmentAction'][] = [
      '晋升选拔',
      '核心激励保留',
      '高潜导师带教',
      '专项能力辅导',
      '离职人才库留底',
    ];
    const rawDev = strVal(raw.developmentAction);
    const developmentAction = devActions.includes(rawDev as HrEmployeeArchive['developmentAction'])
      ? (rawDev as HrEmployeeArchive['developmentAction'])
      : status === '已离职'
      ? '离职人才库留底'
      : seed?.developmentAction || (currentPerfGrade === 'S' || currentPerfGrade === 'A' ? '核心激励保留' : '高潜导师带教');

    return {
      id,
      empCode: assignedCodes[idx],
      name,
      username,
      dept,
      title,
      track,
      level: strVal(raw.level, seed?.level || 'P6'),
      status,
      joinDate,
      regularDate: raw.regularDate ? normDate(raw.regularDate, '') : seed?.regularDate,
      leaveDate: leaveDate || undefined,
      leaveReason: strVal(raw.leaveReason, seed?.leaveReason || '') || undefined,
      phone: strVal(raw.phone, seed?.phone || '13800138000'),
      email: strVal(raw.email, seed?.email || `${username}@zhonganoa.cn`),
      education: normEducation(raw.education, seed?.education || '本科'),
      school: strVal(raw.school, seed?.school || '华南理工大学'),
      major: strVal(raw.major, seed?.major || '计算机与信息安全'),
      workYears: numVal(raw.workYears, seed?.workYears ?? 5),
      previousCompany: strVal(raw.previousCompany, seed?.previousCompany || '同行业集成服务企业'),
      resumeSummary: strVal(raw.resumeSummary, seed?.resumeSummary || `${track}骨干成员，熟悉政企安全与网络集成项目。`),
      baseMonthlySalary,
      perfMonthlyTarget: canSeeSalary ? numVal(raw.perfMonthlyTarget, seed?.perfMonthlyTarget ?? Math.round(baseMonthlySalary * 0.3)) : 0,
      currentPerfGrade,
      currentPerfScore,
      competencyScores,
      evaluatorNote: strVal(raw.evaluatorNote || latestPerf?.summary, seed?.evaluatorNote || '年度综合表现稳健'),
      developmentAction,
      certificates,
      annualRecords,
      milestones,
      contributions,
      idpPlan,
    };
  });
}

function adaptCandidatesFromRaw(rawCandidates: RawRec[]): HrCandidateRecord[] {
  return rawCandidates.map((raw, idx) => {
    const id = strVal(raw.id, `cand-remote-${idx + 1}`);
    const name = strVal(raw.name, `候选人${idx + 1}`);
    const seed = INITIAL_HR_CANDIDATES.find((c) => c.id === id || c.name === name);
    const track = normTrack(raw.track, seed?.track || '售前方案');
    const vendorCerts = Array.isArray(raw.vendorCerts)
      ? raw.vendorCerts.map((v) => strVal(v)).filter(Boolean)
      : seed?.vendorCerts || [];
    return {
      id,
      code: strVal(raw.code, seed?.code || `ZP-202612-${String(idx + 1).padStart(2, '0')}`),
      name,
      applyTitle: strVal(raw.applyTitle || raw.title, seed?.applyTitle || '高级解决方案顾问'),
      track,
      dept: resolveDeptName(raw, seed?.dept),
      stage: normCandidateStage(raw.stage ?? raw.status, seed?.stage || '简历初筛'),
      education: normEducation(raw.education, seed?.education || '本科'),
      school: strVal(raw.school, seed?.school || '深圳大学'),
      workYears: numVal(raw.workYears, seed?.workYears ?? 4),
      lastCompany: strVal(raw.lastCompany, seed?.lastCompany || '行业技术服务企业'),
      expectedSalaryK: strVal(raw.expectedSalaryK, seed?.expectedSalaryK || '18K–22K'),
      vendorCerts,
      certSummary: strVal(raw.certSummary, seed?.certSummary || (vendorCerts.length ? `${vendorCerts.join(' / ')} 原厂认证` : '行业相关资质')),
      candScores: parseFiveScores(raw.candScores ?? raw.scores, seed?.candScores || { d1: 84, d2: 82, d3: 85, d4: 83, d5: 80 }),
      interviewer: strVal(raw.interviewer, seed?.interviewer || '李嘉豪'),
      interviewNote: strVal(raw.interviewNote, seed?.interviewNote || '候选人综合履历与岗位匹配良好'),
      updatedAt: normDate(raw.updatedAt, seed?.updatedAt || getTodayStr()),
    };
  });
}

function adaptAttendanceFromRaw(
  rawList: RawRec[],
  employees: HrEmployeeArchive[]
): HrAttendanceSummary[] {
  return rawList.map((raw, idx) => {
    const empId = strVal(raw.empId || raw.employeeId, `emp-${idx + 1}`);
    const emp = employees.find((e) => e.id === empId || e.name === strVal(raw.empName));
    const seed = INITIAL_HR_ATTENDANCE.find(
      (a) => a.empId === empId || (emp && a.empName === emp.name) || a.empName === strVal(raw.empName)
    );
    const shouldDays = numVal(raw.shouldDays, seed?.shouldDays ?? 23);
    const actualDays = numVal(raw.actualDays ?? raw.days, seed?.actualDays ?? shouldDays);
    return {
      empId,
      empName: strVal(raw.empName, emp?.name || seed?.empName || `员工${idx + 1}`),
      dept: resolveDeptName(raw, emp?.dept || seed?.dept),
      track: normTrack(raw.track, emp?.track || seed?.track || '销售序列'),
      month: normMonth(raw.month, '2026-12'),
      shouldDays,
      actualDays,
      lateCount: numVal(raw.lateCount, seed?.lateCount ?? 0),
      leaveDays: numVal(raw.leaveDays, Math.max(0, Number((shouldDays - actualDays).toFixed(1)))),
      overtimeHours: numVal(raw.overtimeHours, seed?.overtimeHours ?? 10),
      annualLeaveLeft: numVal(raw.annualLeaveLeft, seed?.annualLeaveLeft ?? 5),
    };
  });
}

function adaptLeavesFromRaw(
  rawList: RawRec[],
  employees: HrEmployeeArchive[]
): HrLeaveRequest[] {
  const validTypes: HrLeaveRequest['type'][] = ['年假', '事假', '病假', '调休', '客户现场驻场', '周末重保加班'];
  return rawList.map((raw, idx) => {
    const empId = strVal(raw.empId || raw.employeeId);
    const emp = employees.find((e) => e.id === empId || e.name === strVal(raw.empName));
    const startDate = normDate(raw.startDate, getTodayStr());
    const endDate = normDate(raw.endDate, startDate);
    const calcDays = (() => {
      const s = new Date(startDate).getTime();
      const e = new Date(endDate).getTime();
      if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
      return Math.max(0.5, Math.round((e - s) / 86400000) + 1);
    })();
    const rawReason = strVal(raw.reason, '假勤申请');
    const typeStr = strVal(raw.type);
    let parsedType: HrLeaveRequest['type'] | null = validTypes.includes(
      typeStr as HrLeaveRequest['type']
    )
      ? (typeStr as HrLeaveRequest['type'])
      : null;
    let displayReason = rawReason;
    if (!parsedType) {
      const prefixMatch = rawReason.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (prefixMatch && validTypes.includes(prefixMatch[1] as HrLeaveRequest['type'])) {
        parsedType = prefixMatch[1] as HrLeaveRequest['type'];
        displayReason = prefixMatch[2].trim() || rawReason;
      } else if (rawReason.includes('驻场') || rawReason.includes('外勤')) {
        parsedType = '客户现场驻场';
      } else if (rawReason.includes('重保') || rawReason.includes('加班')) {
        parsedType = '周末重保加班';
      } else if (rawReason.includes('病假')) {
        parsedType = '病假';
      } else if (rawReason.includes('事假')) {
        parsedType = '事假';
      } else if (rawReason.includes('调休')) {
        parsedType = '调休';
      } else {
        parsedType = '年假';
      }
    }
    return {
      id: strVal(raw.id, `lv-remote-${idx + 1}`),
      code: strVal(raw.code, `JQ-202612-${String(idx + 1).padStart(3, '0')}`),
      empName: strVal(raw.empName, emp?.name || '企业成员'),
      dept: resolveDeptName(raw, emp?.dept),
      type: parsedType,
      startDate,
      endDate,
      days: numVal(raw.days, calcDays),
      reason: displayReason,
      status: normLeaveStatus(raw.status, '待处理'),
      approver: strVal(raw.approver, '陈志远'),
    };
  });
}

function adaptPayrollFromRaw(
  rawList: RawRec[],
  employees: HrEmployeeArchive[],
  user?: UserProfile | null
): HrPayrollSlip[] {
  return rawList.map((raw, idx) => {
    const empId = strVal(raw.empId || raw.employeeId, `emp-${idx + 1}`);
    const emp = employees.find((e) => e.id === empId || e.name === strVal(raw.empName));
    const selfFallback = isSelfEmployee(user, { empId, empName: strVal(raw.empName) }) ? user : null;
    const empName = strVal(raw.empName, emp?.name || selfFallback?.name || `员工${idx + 1}`);
    const seed = INITIAL_HR_PAYROLL.find((p) => p.empId === empId || p.empName === empName);
    const basePay = numVal(raw.basePay ?? raw.baseSalary, seed?.basePay ?? 0);
    const hasExplicitBreakdown = raw.perfBonus !== undefined || raw.socialDeduction !== undefined;
    const socialDeduction = hasExplicitBreakdown
      ? numVal(raw.socialDeduction, Math.round(basePay * 0.13))
      : seed && seed.basePay === basePay
      ? seed.socialDeduction
      : Math.round(basePay * 0.13);
    const contributionBonus = hasExplicitBreakdown
      ? numVal(raw.contributionBonus, 0)
      : seed && seed.basePay === basePay
      ? seed.contributionBonus
      : 0;
    const rawNet = raw.netPay !== undefined && raw.netPay !== null ? numVal(raw.netPay) : null;
    const perfBonus = hasExplicitBreakdown
      ? numVal(raw.perfBonus, 0)
      : rawNet !== null
      ? Math.max(0, Math.round(rawNet + socialDeduction - basePay - contributionBonus))
      : seed?.perfBonus ?? Math.round(basePay * 0.25);
    const netPay = rawNet !== null ? rawNet : Math.max(0, basePay + perfBonus + contributionBonus - socialDeduction);
    const statusRaw = strVal(raw.status);
    const status: HrPayrollSlip['status'] =
      statusRaw === '已发放' || statusRaw === '待发放'
        ? statusRaw
        : raw.published === true || statusRaw.toLowerCase() === 'published'
        ? '已发放'
        : '待发放';

    return {
      id: strVal(raw.id, `pay-remote-${idx + 1}`),
      month: normMonth(raw.month, '2026-12'),
      empId,
      empName,
      dept: resolveDeptName(raw, emp?.dept || selfFallback?.department || seed?.dept),
      title: strVal(raw.title, emp?.title || selfFallback?.role || seed?.title || '员工'),
      basePay,
      perfBonus,
      contributionBonus,
      socialDeduction,
      netPay,
      status,
    };
  });
}

function adaptSalaryLogsFromRaw(
  rawList: RawRec[],
  employees: HrEmployeeArchive[]
): HrSalaryHonorLog[] {
  return rawList.map((raw, idx) => {
    const empId = strVal(raw.empId || raw.employeeId);
    const emp = employees.find((e) => e.id === empId || e.name === strVal(raw.empName));
    const date = normDate(raw.date ?? raw.createdAt, getTodayStr());
    const beforeRaw = raw.beforeSalary ?? raw.previousSalary;
    const afterRaw = raw.afterSalary ?? raw.newSalary;
    const ctRaw = strVal(raw.changeType);
    const changeType: HrSalaryHonorLog['changeType'] =
      ctRaw === '年度调薪' || ctRaw === '晋升调薪' || ctRaw === '荣誉表彰'
        ? ctRaw
        : beforeRaw !== undefined || afterRaw !== undefined
        ? '年度调薪'
        : '荣誉表彰';
    return {
      id: strVal(raw.id, `sh-remote-${idx + 1}`),
      year: numVal(raw.year, Number(date.slice(0, 4)) || 2026),
      date,
      empId: empId || emp?.id || `emp-${idx + 1}`,
      empName: strVal(raw.empName, emp?.name || '员工'),
      dept: resolveDeptName(raw, emp?.dept),
      changeType,
      beforeSalary: beforeRaw !== undefined && beforeRaw !== null ? numVal(beforeRaw) : undefined,
      afterSalary: afterRaw !== undefined && afterRaw !== null ? numVal(afterRaw) : undefined,
      honorTitle: strVal(raw.honorTitle) || undefined,
      reason: strVal(raw.reason, '年度薪酬与荣誉核定'),
    };
  });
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
// 0. 全量快照初始化（优先消费 GET /api/v1/hr/bootstrap，兼容各分模块接口降级）
// ============================================================================

export async function bootstrapHrState(
  fallback?: Partial<HrBootstrapSnapshot>,
  signal?: AbortSignal,
  user?: UserProfile | null
): Promise<HrApiResult<HrBootstrapSnapshot>> {
  const localCanManage = canManageCompensation(user);
  const local: HrBootstrapSnapshot = {
    employees: fallback?.employees?.length ? fallback.employees : INITIAL_HR_EMPLOYEES,
    candidates: fallback?.candidates?.length ? fallback.candidates : INITIAL_HR_CANDIDATES,
    attendanceList: fallback?.attendanceList?.length ? fallback.attendanceList : INITIAL_HR_ATTENDANCE,
    leaveRequests: fallback?.leaveRequests?.length ? fallback.leaveRequests : INITIAL_HR_LEAVES,
    payrollSlips: filterAuthorizedPayrolls(
      fallback?.payrollSlips?.length ? fallback.payrollSlips : INITIAL_HR_PAYROLL,
      user,
      localCanManage
    ),
    salaryHonorLogs: filterAuthorizedSalaryLogs(
      fallback?.salaryHonorLogs?.length ? fallback.salaryHonorLogs : INITIAL_SALARY_HONOR_LOGS,
      user,
      localCanManage
    ),
    portraitMolds: fallback?.portraitMolds || INITIAL_ROLE_PORTRAIT_MOLDS,
    canManageCompensation: localCanManage,
    currentUserRole: user?.role,
  };

  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }

  try {
    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.bootstrap, {
      method: 'GET',
      signal,
    });
    const d = asRec(res.data);
    const serverCanManage =
      typeof d.canManageCompensation === 'boolean' ? d.canManageCompensation : null;
    const effectiveCanManage = canManageCompensation(user, serverCanManage);
    const currentUserRole = strVal(d.currentUserRole, user?.role || '');

    const rawEmployees = asRecArray(d.employees);
    const rawPerformance = asRecArray(d.performance);
    const rawCompetency = asRecArray(d.competency);
    const rawTalentGrid = asRecArray(d.talentGrid);
    const rawCertificates = asRecArray(d.certificates);
    const rawContributions = asRecArray(d.contributions);
    const rawMilestones = asRecArray(d.milestones);
    const rawIdp = asRecArray(d.idp);
    const hasPayrollField = d.payroll !== undefined || d.payrollSlips !== undefined;
    const rawPayroll = asRecArray(d.payroll ?? d.payrollSlips);
    const hasSalaryLogsField = d.salaryAdjustments !== undefined || d.salaryHonorLogs !== undefined;
    const rawSalaryLogs = asRecArray(d.salaryAdjustments ?? d.salaryHonorLogs);
    const rawCandidates = asRecArray(d.candidates);
    const rawAttendance = asRecArray(d.attendance ?? d.attendanceList);
    const rawLeaves = asRecArray(d.leaves ?? d.leaveRequests);

    const employees =
      rawEmployees.length > 0
        ? adaptEmployeesFromRaw(
            rawEmployees,
            {
              performance: rawPerformance,
              competency: rawCompetency,
              talentGrid: rawTalentGrid,
              certificates: rawCertificates,
              contributions: rawContributions,
              milestones: rawMilestones,
              idp: rawIdp,
              payroll: rawPayroll,
            },
            effectiveCanManage,
            user
          )
        : local.employees;

    const candidates =
      rawCandidates.length > 0
        ? adaptCandidatesFromRaw(rawCandidates)
        : d.candidates !== undefined && !effectiveCanManage
        ? []
        : local.candidates;

    const attendanceList =
      rawAttendance.length > 0 ? adaptAttendanceFromRaw(rawAttendance, employees) : local.attendanceList;

    const leaveRequests =
      rawLeaves.length > 0 ? adaptLeavesFromRaw(rawLeaves, employees) : local.leaveRequests;

    // 薪酬数据严格按后端返回与当前用户权限收敛，绝不回填他人 mock 工资条
    const payrollSlips = hasPayrollField
      ? filterAuthorizedPayrolls(adaptPayrollFromRaw(rawPayroll, employees, user), user, effectiveCanManage)
      : filterAuthorizedPayrolls(local.payrollSlips, user, effectiveCanManage);

    const salaryHonorLogs = hasSalaryLogsField
      ? filterAuthorizedSalaryLogs(adaptSalaryLogsFromRaw(rawSalaryLogs, employees), user, effectiveCanManage)
      : filterAuthorizedSalaryLogs(local.salaryHonorLogs, user, effectiveCanManage);

    const portraitMolds = adaptPortraitMolds(d.portraits ?? d.portraitMolds, local.portraitMolds);

    return {
      data: {
        employees,
        candidates,
        attendanceList,
        leaveRequests,
        payrollSlips,
        salaryHonorLogs,
        portraitMolds,
        canManageCompensation: effectiveCanManage,
        currentUserRole: currentUserRole || undefined,
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 分视图真实接口联调入口：优先消费 /hr/bootstrap，若后端暂未部署 bootstrap 则平滑回退至对应安全子接口
 */
export async function syncHrViewSnapshot(
  view: HrViewKey,
  user?: UserProfile | null,
  fallback?: Partial<HrBootstrapSnapshot>,
  signal?: AbortSignal
): Promise<HrApiResult<HrBootstrapSnapshot>> {
  const boot = await bootstrapHrState(fallback, signal, user);
  if (boot.source === 'remote' || boot.source === 'mock') {
    return boot;
  }

  // bootstrap 不可用时，回退至现有安全分模块接口（普通员工不主动请求 HR-only 私有接口，避免 403 控制台报错）
  const allowHrPrivate = canManageCompensation(user);
  const next: HrBootstrapSnapshot = { ...boot.data };
  let anyRemote = false;

  try {
    if (view === 'employeeArchive' || view === 'performance' || view === 'competency' || view === 'talentReview') {
      const empRes = await request<unknown>(HR_API_ENDPOINTS.employees, { method: 'GET', signal });
      const rawEmps = asRecArray(empRes.data);
      let rawPerf: RawRec[] = [];
      let rawComp: RawRec[] = [];
      let rawGrid: RawRec[] = [];
      if (view === 'performance' || view === 'talentReview') {
        try {
          const pRes = await request<unknown>(HR_API_ENDPOINTS.performance, { method: 'GET', signal });
          rawPerf = asRecArray(pRes.data);
        } catch (e) {
          if (isAbortError(e)) throw e;
        }
      }
      if (view === 'competency' || view === 'talentReview') {
        try {
          const cRes = await request<unknown>(HR_API_ENDPOINTS.competencyList, { method: 'GET', signal });
          rawComp = asRecArray(cRes.data);
        } catch (e) {
          if (isAbortError(e)) throw e;
        }
      }
      if (view === 'talentReview' && allowHrPrivate) {
        try {
          const [gRes, mRes] = await Promise.all([
            request<unknown>(HR_API_ENDPOINTS.talentGrid, { method: 'GET', signal }),
            request<unknown>(HR_API_ENDPOINTS.portraits, { method: 'GET', signal }),
          ]);
          rawGrid = asRecArray(gRes.data);
          next.portraitMolds = adaptPortraitMolds(mRes.data, next.portraitMolds);
        } catch (e) {
          if (isAbortError(e)) throw e;
        }
      }
      if (rawEmps.length > 0) {
        next.employees = adaptEmployeesFromRaw(
          rawEmps,
          { performance: rawPerf, competency: rawComp, talentGrid: rawGrid },
          allowHrPrivate,
          user
        );
      }
      anyRemote = true;
    } else if (view === 'recruitment') {
      const ep = allowHrPrivate ? HR_API_ENDPOINTS.candidates : HR_API_ENDPOINTS.employees;
      const res = await request<unknown>(ep, { method: 'GET', signal });
      const rows = asRecArray(res.data);
      if (allowHrPrivate && rows.length > 0) {
        next.candidates = adaptCandidatesFromRaw(rows);
      }
      anyRemote = true;
    } else if (view === 'attendance') {
      const [attRes, lvRes] = await Promise.all([
        request<unknown>(HR_API_ENDPOINTS.attendance, { method: 'GET', signal }),
        request<unknown>(HR_API_ENDPOINTS.leaves, { method: 'GET', signal }),
      ]);
      const rawAtt = asRecArray(attRes.data);
      const rawLv = asRecArray(lvRes.data);
      if (rawAtt.length > 0) next.attendanceList = adaptAttendanceFromRaw(rawAtt, next.employees);
      if (rawLv.length > 0) next.leaveRequests = adaptLeavesFromRaw(rawLv, next.employees);
      anyRemote = true;
    } else if (view === 'compensation') {
      const payRes = await request<unknown>(HR_API_ENDPOINTS.payroll, { method: 'GET', signal });
      const rawPay = asRecArray(payRes.data);
      next.payrollSlips = filterAuthorizedPayrolls(
        adaptPayrollFromRaw(rawPay, next.employees, user),
        user,
        allowHrPrivate
      );
      if (allowHrPrivate) {
        try {
          const adjRes = await request<unknown>(HR_API_ENDPOINTS.salaryAdjust, { method: 'GET', signal });
          const rawAdj = asRecArray(adjRes.data);
          if (rawAdj.length > 0) {
            next.salaryHonorLogs = adaptSalaryLogsFromRaw(rawAdj, next.employees);
          }
        } catch (e) {
          if (isAbortError(e)) throw e;
        }
      }
      anyRemote = true;
    }
  } catch (err) {
    if (isAbortError(err)) throw err;
  }

  return anyRemote ? { data: next, source: 'remote' } : boot;
}

// ============================================================================
// 1. 员工全周期档案 / 证书 / 360° / 离职留底一键接棒移交
// ============================================================================

export async function listEmployees(
  params: { status?: string; track?: string; keyword?: string } = {},
  fallback: HrEmployeeArchive[] = INITIAL_HR_EMPLOYEES,
  signal?: AbortSignal,
  user?: UserProfile | null
): Promise<HrApiResult<HrEmployeeArchive[]>> {
  if (!isRemoteApiMode()) {
    return { data: fallback, source: 'mock' };
  }
  try {
    const res = await request<unknown>(
      `${HR_API_ENDPOINTS.employees}${buildQuery(params)}`,
      { method: 'GET', signal }
    );
    const raw = asRecArray(res.data);
    return {
      data: raw.length > 0 ? adaptEmployeesFromRaw(raw, {}, canManageCompensation(user), user) : fallback,
      source: 'remote',
    };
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

async function fetchOrgDeptsSafe(): Promise<Array<{ id: string; name: string }>> {
  if (!isRemoteApiMode()) return [];
  try {
    const res = await request<unknown>(HR_API_ENDPOINTS.orgDepts, { method: 'GET' });
    return asRecArray(res.data)
      .map((d) => ({ id: strVal(d.id), name: strVal(d.name) }))
      .filter((d) => Boolean(d.id && d.name));
  } catch {
    return [];
  }
}

export async function listOrgUnarchivedUsers(
  existingEmployeeIds: Set<string>
): Promise<OrgAccountOption[]> {
  if (!isRemoteApiMode()) return [];
  try {
    const res = await request<unknown>(`${HR_API_ENDPOINTS.orgUsers}?status=active`, {
      method: 'GET',
    });
    return asRecArray(res.data)
      .map((u) => ({
        id: strVal(u.id),
        username: strVal(u.username),
        name: strVal(u.name),
        deptId: strVal(u.deptId),
        deptName: strVal(u.deptName || u.department),
        title: strVal(u.title),
        phone: strVal(u.phone),
      }))
      .filter((u) => Boolean(u.id && u.name) && !existingEmployeeIds.has(u.id));
  } catch {
    return [];
  }
}

export async function createEmployee(
  payload: CreateEmployeeInput,
  localArchive: HrEmployeeArchive,
  options?: { existingEmployeeIds?: Set<string>; isAdmin?: boolean }
): Promise<HrApiResult<HrEmployeeArchive>> {
  if (!isRemoteApiMode()) {
    return { data: localArchive, source: 'mock' };
  }
  try {
    const existingIds = options?.existingEmployeeIds ?? new Set<string>();
    const liveDepts = options?.isAdmin ? await fetchOrgDeptsSafe() : [];
    const deptId = payload.deptId?.trim() || resolveDeptId(payload.dept, liveDepts);
    let employeeId = payload.employeeId?.trim() || '';
    let resolvedUsername = payload.username?.trim() || localArchive.username;

    if (!employeeId) {
      // 1) 若组织中已存在同姓名/同账号的未建档在职账号，优先直接关联
      if (options?.isAdmin) {
        const unarchived = await listOrgUnarchivedUsers(existingIds);
        const matched = unarchived.find(
          (u) =>
            u.name.trim() === payload.name.trim() ||
            (resolvedUsername && u.username.toLowerCase() === resolvedUsername.toLowerCase())
        );
        if (matched) {
          employeeId = matched.id;
          resolvedUsername = matched.username || resolvedUsername;
        }
      }

      // 2) 若尚未关联在职系统账号，管理员自动先在 sys_users 开通在职账号
      if (!employeeId && options?.isAdmin) {
        const uniqueUsername = `emp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        const userRes = await request<Record<string, unknown>>(HR_API_ENDPOINTS.orgUsers, {
          method: 'POST',
          body: JSON.stringify({
            username: uniqueUsername,
            name: payload.name.trim(),
            deptId,
            title: payload.title.trim(),
            phone: payload.phone.trim(),
            email: `${uniqueUsername}@zhonganoa.cn`,
            roleIds: [],
            dataScope: 'SELF_ONLY',
            status: 'active',
          }),
        });
        const createdUser = asRec(userRes.data);
        employeeId = strVal(createdUser.id);
        resolvedUsername = strVal(createdUser.username, uniqueUsername);
      }

      if (!employeeId) {
        return {
          data: localArchive,
          source: 'fallback',
          fallbackReason: '请先选择已有在职账号，或联系管理员在组织架构中开通账号后再建档',
        };
      }
    }

    const hireDate = normalizeIsoDate(payload.hireDate, localArchive.joinDate || getTodayStr());
    const archivePayload = {
      employeeId,
      id: employeeId,
      name: payload.name.trim(),
      deptId,
      track: payload.track,
      title: payload.title.trim(),
      hireDate,
    };

    const res = existingIds.has(employeeId)
      ? await request<Record<string, unknown>>(HR_API_ENDPOINTS.employeeById(employeeId), {
          method: 'PUT',
          body: JSON.stringify(archivePayload),
        })
      : await request<Record<string, unknown>>(HR_API_ENDPOINTS.employees, {
          method: 'POST',
          body: JSON.stringify(archivePayload),
        });
    const serverId = strVal(asRec(res.data).id, employeeId);

    // 同步初始原厂证书至后端（逐条写入并回填真实证书 ID）
    const syncedCerts = await Promise.all(
      localArchive.certificates.map(async (c) => {
        if (c.category !== '原厂认证') return c;
        try {
          const certRes = await request<Record<string, unknown>>(HR_API_ENDPOINTS.certificates, {
            method: 'POST',
            body: JSON.stringify({
              employeeId: serverId,
              vendorBrand: c.vendor?.trim() || c.category || '原厂认证',
              name: c.name.trim(),
              expireDate: normalizeIsoDate(c.expireDate, '2028-06-15'),
              fileKey: c.certNo || '',
            }),
          });
          const realCertId = strVal(asRec(certRes.data).id, c.id);
          return { ...c, id: realCertId };
        } catch {
          return c;
        }
      })
    );

    // 若为首次新建档，补充初始化当月考勤与待发工资条，保证后续发薪/调薪与页面刷新一致
    let initialPayrollId: string | undefined;
    if (!existingIds.has(employeeId)) {
      const monthDate = `${(hireDate || getTodayStr()).slice(0, 7)}-01`;
      try {
        await request<Record<string, unknown>>(HR_API_ENDPOINTS.attendance, {
          method: 'POST',
          body: JSON.stringify({
            employeeId: serverId,
            month: monthDate,
            days: 23,
          }),
        });
      } catch {
        // 已有当月考勤记录时忽略
      }
      try {
        const payRes = await request<Record<string, unknown>>(HR_API_ENDPOINTS.payroll, {
          method: 'POST',
          body: JSON.stringify({
            employeeId: serverId,
            month: monthDate,
            baseSalary: Math.max(0, Number(payload.baseMonthlySalary) || 0),
            published: false,
          }),
        });
        initialPayrollId = strVal(asRec(payRes.data).id) || undefined;
      } catch {
        // 已有当月工资条或无写薪资权限时忽略
      }
    }

    return {
      data: {
        ...localArchive,
        id: serverId,
        username: resolvedUsername,
        email: `${resolvedUsername}@zhonganoa.cn`,
        certificates: syncedCerts,
      },
      source: 'remote',
      ...(initialPayrollId ? { meta: { payrollId: initialPayrollId } } : {}),
    };
  } catch (err) {
    return { data: localArchive, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function addEmployeeCertificateApi(
  empId: string,
  cert: Omit<EmployeeCertificate, 'id'> & { fileKey?: string },
  localCert: EmployeeCertificate
): Promise<HrApiResult<EmployeeCertificate>> {
  if (!isRemoteApiMode()) {
    return { data: localCert, source: 'mock' };
  }
  try {
    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.certificates, {
      method: 'POST',
      body: JSON.stringify({
        employeeId: empId,
        vendorBrand: cert.vendor?.trim() || cert.category || '通用资质',
        name: cert.name.trim(),
        expireDate: normalizeIsoDate(cert.expireDate, '2099-12-31'),
        fileKey: cert.fileKey ?? cert.certNo ?? '',
      }),
    });
    const serverId = strVal(asRec(res.data).id, localCert.id);
    return { data: { ...localCert, id: serverId }, source: 'remote' };
  } catch (err) {
    return { data: localCert, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function renewEmployeeCertificateApi(
  _empId: string,
  certId: string,
  nextExpireDate: string
): Promise<HrApiResult<{ certId: string; expireDate: string }>> {
  const safeExpireDate = normalizeIsoDate(nextExpireDate, getTodayStr());
  const local = { certId, expireDate: safeExpireDate };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    await request<Record<string, unknown>>(HR_API_ENDPOINTS.certificateById(certId), {
      method: 'PUT',
      body: JSON.stringify({ expireDate: safeExpireDate }),
    });
    return { data: local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function applyLifecycleEventApi(
  empId: string,
  action: '试用转正' | '晋升调级' | '离职归档',
  _detail: string,
  nextTitle?: string
): Promise<HrApiResult<{ empId: string; action: string; date: string }>> {
  const local = { empId, action, date: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    if (action === '晋升调级' && nextTitle?.trim()) {
      await request<Record<string, unknown>>(HR_API_ENDPOINTS.employeeById(empId), {
        method: 'PUT',
        body: JSON.stringify({ title: nextTitle.trim() }),
      });
    }
    return { data: local, source: 'remote' };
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
    const res = await request<Record<string, unknown>>(
      HR_API_ENDPOINTS.offboardHandover(payload.empId),
      {
        method: 'POST',
        body: JSON.stringify({
          successorId: payload.successorId || undefined,
          successorName: payload.successorName?.trim() || undefined,
        }),
      }
    );
    const d = asRec(res.data);
    return {
      data: {
        empId: strVal(d.empId, payload.empId),
        handedOverCount: numVal(d.handedOverCount, local.handedOverCount),
        archivedAt: getTodayStr(),
      },
      source: 'remote',
    };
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
    const res = await request<unknown>(
      `${HR_API_ENDPOINTS.candidates}${buildQuery(params)}`,
      { method: 'GET', signal }
    );
    const raw = asRecArray(res.data);
    return { data: raw.length > 0 ? adaptCandidatesFromRaw(raw) : fallback, source: 'remote' };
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
    const deptShort = cleanDeptShortName(payload.dept);
    const deptId = resolveDeptId(payload.dept);
    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.candidates, {
      method: 'POST',
      body: JSON.stringify({
        name: payload.name.trim(),
        deptId,
        dept: deptShort,
        track: payload.track,
        title: payload.applyTitle.trim(),
        status: 'applied',
        resumeKey: payload.certSummary?.trim() || '',
      }),
    });
    const serverId = strVal(asRec(res.data).id, localCandidate.id);
    return { data: { ...localCandidate, id: serverId }, source: 'remote' };
  } catch (err) {
    return { data: localCandidate, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function updateCandidateInterviewApi(
  candId: string,
  patch: UpdateCandidateInterviewInput,
  targetStage?: HrCandidateStage
): Promise<HrApiResult<{ candId: string; updatedAt: string }>> {
  const local = { candId, updatedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const backendStatus = toBackendCandidateStatus(targetStage || '业务一面');
    const body: Record<string, unknown> = {};
    if (backendStatus !== 'onboarded') {
      body.status = backendStatus;
    }
    if (patch.interviewNote !== undefined) {
      body.resumeKey = patch.interviewNote.trim().slice(0, 240);
    }
    if (Object.keys(body).length === 0) {
      body.status = 'interview';
    }
    await request<Record<string, unknown>>(HR_API_ENDPOINTS.candidateById(candId), {
      method: 'PUT',
      body: JSON.stringify(body),
    });
    return { data: local, source: 'remote' };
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
    const backendStatus = toBackendCandidateStatus(nextStage);
    if (backendStatus === 'onboarded') {
      return {
        data: local,
        source: 'fallback',
        fallbackReason: '请通过「办理入职」流程完成候选人转正建档',
      };
    }
    await request<Record<string, unknown>>(HR_API_ENDPOINTS.candidateById(candId), {
      method: 'PUT',
      body: JSON.stringify({ status: backendStatus }),
    });
    return { data: local, source: 'remote' };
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
    const safeUsername =
      localEmployee.username && localEmployee.username.trim().length >= 2
        ? localEmployee.username.trim().slice(0, 64)
        : `emp_${Date.now().toString(36)}`;
    const safeSalary = Math.max(0, Number(localEmployee.baseMonthlySalary) || 18000);
    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.candidateOnboard(candId), {
      method: 'POST',
      body: JSON.stringify({
        username: safeUsername,
        baseSalary: safeSalary,
        employee: {
          username: safeUsername,
          baseMonthlySalary: safeSalary,
        },
      }),
    });
    const d = asRec(res.data);
    const realEmpId = strVal(d.employeeId, localEmployee.id);
    return {
      data: {
        candId,
        employee: { ...localEmployee, id: realEmpId, username: safeUsername },
      },
      source: 'remote',
    };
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
    const res = await request<unknown>(
      `${HR_API_ENDPOINTS.attendance}${buildQuery({ month })}`,
      { method: 'GET', signal }
    );
    const raw = asRecArray(res.data);
    return {
      data: raw.length > 0 ? adaptAttendanceFromRaw(raw, INITIAL_HR_EMPLOYEES) : fallback,
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallback, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function submitLeaveRequestApi(
  payload: SubmitLeaveInput,
  localReq: HrLeaveRequest
): Promise<HrApiResult<HrLeaveRequest>> {
  if (!isRemoteApiMode()) {
    return { data: localReq, source: 'mock' };
  }
  try {
    const employeeId = payload.employeeId?.trim() || '';
    if (!employeeId) {
      return {
        data: localReq,
        source: 'fallback',
        fallbackReason: '未匹配到申请人档案编号，无法提交假勤申请',
      };
    }
    const startDate = normalizeIsoDate(payload.startDate, getTodayStr());
    const endDate = normalizeIsoDate(payload.endDate, startDate);
    if (endDate < startDate) {
      return {
        data: localReq,
        source: 'fallback',
        fallbackReason: '结束日期不能早于开始日期',
      };
    }
    const rawReason = payload.reason.trim();
    const formattedReason = rawReason.startsWith(`[${payload.type}]`)
      ? rawReason
      : `[${payload.type}] ${rawReason}`;
    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.leaves, {
      method: 'POST',
      body: JSON.stringify({
        employeeId,
        startDate,
        endDate,
        reason: formattedReason,
        status: 'pending',
      }),
    });
    const serverId = strVal(asRec(res.data).id, localReq.id);
    return { data: { ...localReq, id: serverId }, source: 'remote' };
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
    await request<Record<string, unknown>>(HR_API_ENDPOINTS.leaveById(id), {
      method: 'PUT',
      body: JSON.stringify({ status: decision === '已通过' ? 'approved' : 'rejected' }),
    });
    return { data: local, source: 'remote' };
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
    const res = await request<unknown>(
      `${HR_API_ENDPOINTS.payroll}${buildQuery({ month })}`,
      { method: 'GET', signal }
    );
    const raw = asRecArray(res.data);
    const list = filterAuthorizedPayrolls(
      adaptPayrollFromRaw(raw, INITIAL_HR_EMPLOYEES, user),
      user
    );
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
    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.salaryHonors, {
      method: 'POST',
      body: JSON.stringify({
        employeeId: payload.empId,
        empId: payload.empId,
        changeType: payload.changeType,
        newSalary: payload.changeType !== '荣誉表彰' ? payload.afterSalary : undefined,
        afterSalary: payload.changeType !== '荣誉表彰' ? payload.afterSalary : undefined,
        honorTitle: payload.honorTitle?.trim() || undefined,
        reason: payload.reason.trim(),
        confirmed: true,
      }),
    });
    const serverId = strVal(asRec(res.data).id, localLog.id);
    return { data: { ...localLog, id: serverId }, source: 'remote' };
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
  note: string,
  year = 2026
): Promise<HrApiResult<{ empId: string; grade: HrPerformanceGrade; score: number; recordId?: string }>> {
  const safeScore = Number(Math.min(100, Math.max(0, Number(score) || 0)).toFixed(2));
  const local = { empId, grade, score: safeScore };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const cacheKey = `${empId}:${year}`;
    let recordId = perfRecordIdCache.get(cacheKey) || null;
    if (!recordId) {
      recordId = await lookupRemoteRecordId(HR_API_ENDPOINTS.performance, empId, year);
      if (recordId) perfRecordIdCache.set(cacheKey, recordId);
    }

    if (recordId) {
      await request<Record<string, unknown>>(HR_API_ENDPOINTS.performanceById(recordId), {
        method: 'PUT',
        body: JSON.stringify({ year, grade, score: safeScore, summary: note }),
      });
      return { data: { ...local, recordId }, source: 'remote' };
    }

    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.performance, {
      method: 'POST',
      body: JSON.stringify({
        employeeId: empId,
        year,
        grade,
        score: safeScore,
        summary: note,
      }),
    });
    const createdId = strVal(asRec(res.data).id);
    if (createdId) perfRecordIdCache.set(cacheKey, createdId);
    return { data: { ...local, recordId: createdId || undefined }, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function archiveCyclePerformanceApi(
  year = 2026,
  employees?: HrEmployeeArchive[]
): Promise<HrApiResult<{ archived: boolean; year: number }>> {
  const local = { archived: true, year };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const active = (employees || []).filter((e) => e.status !== '已离职');
    for (const emp of active) {
      const r = await calibratePerformanceApi(
        emp.id,
        emp.currentPerfGrade,
        emp.currentPerfScore,
        emp.evaluatorNote || '年度绩效考核归档',
        year
      );
      if (r.source === 'fallback') {
        return { data: local, source: 'fallback', fallbackReason: r.fallbackReason };
      }
    }
    return { data: local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function saveCompetencyAssessmentApi(
  empId: string,
  scores: CompetencyFiveScores,
  _note: string,
  _developmentAction: HrEmployeeArchive['developmentAction'],
  options?: { year?: number; compositeScore?: number }
): Promise<HrApiResult<{ empId: string; savedAt: string; recordId?: string }>> {
  const local = { empId, savedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const year = options?.year ?? 2026;
    const dimensions = fiveScoresToArray(scores);
    const avg = (dimensions[0] + dimensions[1] + dimensions[2] + dimensions[3] + dimensions[4]) / 5;
    const compositeScore = Number(
      Math.min(100, Math.max(0, options?.compositeScore ?? avg)).toFixed(2)
    );
    const cacheKey = `${empId}:${year}`;
    let recordId = competencyRecordIdCache.get(cacheKey) || null;
    if (!recordId) {
      recordId = await lookupRemoteRecordId(HR_API_ENDPOINTS.competencyList, empId, year);
      if (recordId) competencyRecordIdCache.set(cacheKey, recordId);
    }

    if (recordId) {
      await request<Record<string, unknown>>(HR_API_ENDPOINTS.competencyById(recordId), {
        method: 'PUT',
        body: JSON.stringify({ year, dimensions, compositeScore }),
      });
      return { data: { ...local, recordId }, source: 'remote' };
    }

    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.competencyList, {
      method: 'POST',
      body: JSON.stringify({
        employeeId: empId,
        year,
        dimensions,
        compositeScore,
      }),
    });
    const createdId = strVal(asRec(res.data).id);
    if (createdId) competencyRecordIdCache.set(cacheKey, createdId);
    return { data: { ...local, recordId: createdId || undefined }, source: 'remote' };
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
    const description = [
      item.dimension?.trim() ? `[${item.dimension.trim()}]` : '',
      item.title.trim(),
      item.metricText?.trim() ? `（${item.metricText.trim()}）` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.contributionsList, {
      method: 'POST',
      body: JSON.stringify({
        employeeId: empId,
        description: description || item.title.trim() || '业务专项贡献',
        points: Math.round(Number(item.points) || 0),
      }),
    });
    const serverId = strVal(asRec(res.data).id, localRecord.id);
    return { data: { ...localRecord, id: serverId }, source: 'remote' };
  } catch (err) {
    return { data: localRecord, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function saveEmployeeIdpApi(
  empId: string,
  plan: EmployeeIdpPlan,
  options?: { mentorId?: string }
): Promise<HrApiResult<EmployeeIdpPlan>> {
  const local = { ...plan, updatedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const mentorId = options?.mentorId?.trim() || empId;
    const day30 = plan.milestones.day30?.trim() || '完成岗位标杆方法论对齐';
    const day60 = plan.milestones.day60?.trim() || '独立交付重点项目方案';
    const day90 = plan.milestones.day90?.trim() || '完成能力跃迁复盘验收';

    let recordId = idpRecordIdCache.get(empId) || null;
    if (!recordId) {
      recordId = await lookupRemoteRecordId(HR_API_ENDPOINTS.idpList, empId);
      if (recordId) idpRecordIdCache.set(empId, recordId);
    }

    if (recordId) {
      await request<Record<string, unknown>>(HR_API_ENDPOINTS.idpById(recordId), {
        method: 'PUT',
        body: JSON.stringify({ mentorId, day30, day60, day90 }),
      });
      return { data: local, source: 'remote' };
    }

    const res = await request<Record<string, unknown>>(HR_API_ENDPOINTS.idpList, {
      method: 'POST',
      body: JSON.stringify({
        employeeId: empId,
        mentorId,
        day30,
        day60,
        day90,
      }),
    });
    const createdId = strVal(asRec(res.data).id);
    if (createdId) idpRecordIdCache.set(empId, createdId);
    return { data: local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function updatePortraitMoldApi(
  track: PortraitTrackKey,
  patch: Partial<HrRolePortraitMold>,
  currentMold?: HrRolePortraitMold
): Promise<HrApiResult<Partial<HrRolePortraitMold> & { track: PortraitTrackKey; updatedAt: string }>> {
  const local = { ...patch, track, updatedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const portraitId = PORTRAIT_TRACK_ID_MAP[track];
    const baseMold = currentMold || INITIAL_ROLE_PORTRAIT_MOLDS[track];
    const mergedScores = patch.benchmarkScores || baseMold.benchmarkScores;
    const mergedTraits = patch.hiringTraits || baseMold.hiringTraits || [];
    const traitsStr = mergedTraits
      .map((t) => t.trim())
      .filter(Boolean)
      .join('、');

    await request<Record<string, unknown>>(HR_API_ENDPOINTS.portraitById(portraitId), {
      method: 'PUT',
      body: JSON.stringify({
        track,
        benchmarkScores: fiveScoresToArray(mergedScores),
        traits: traitsStr || baseMold.moldName,
      }),
    });
    return { data: local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function syncMoldToRecruitmentApi(
  track: PortraitTrackKey,
  currentMold?: HrRolePortraitMold
): Promise<HrApiResult<{ track: PortraitTrackKey; syncedAt: string }>> {
  const local = { track, syncedAt: getTodayStr() };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  const baseMold = currentMold || INITIAL_ROLE_PORTRAIT_MOLDS[track];
  const res = await updatePortraitMoldApi(
    track,
    { benchmarkScores: baseMold.benchmarkScores, hiringTraits: baseMold.hiringTraits },
    baseMold
  );
  if (res.source === 'fallback') {
    return { data: local, source: 'fallback', fallbackReason: res.fallbackReason };
  }
  return { data: local, source: 'remote' };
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
  syncHrViewSnapshot,
  listEmployees,
  listOrgUnarchivedUsers,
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
