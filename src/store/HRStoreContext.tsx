import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  INITIAL_HR_ATTENDANCE,
  INITIAL_HR_CANDIDATES,
  INITIAL_HR_EMPLOYEES,
  INITIAL_HR_LEAVES,
  INITIAL_HR_PAYROLL,
  INITIAL_ROLE_PORTRAIT_MOLDS,
  INITIAL_SALARY_HONOR_LOGS,
  calcAvgCompetency,
} from '@/mock/hrSeedData';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { getAuthToken } from '@/services/http';
import {
  canManageCompensation,
  canViewEmployeeSalary,
  filterAuthorizedPayrolls,
  filterAuthorizedSalaryLogs,
  hrApi,
  type HrViewKey,
} from '@/services/api/hr.api';
import { useOAStore } from '@/store/OAStoreContext';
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
import {
  discoverOaContributions,
  type DiscoveredContributionSuggestion,
} from '@/utils/hrAiEngine';
import { getTodayStr } from '@/utils/date';

const HR_STORAGE_KEY = 'zhonganoa_hr_light_state_v1';

let hrUidSeq = 0;
function nextHrUid(prefix: string): string {
  hrUidSeq += 1;
  return `${prefix}-${Date.now()}-${hrUidSeq}`;
}

function hasValidRemoteAuthToken(): boolean {
  const token = getAuthToken()?.trim();
  if (!token || token === 'null' || token === 'undefined') return false;
  if (token.startsWith('local-session-')) return false;
  return true;
}

function isLoginRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const pathname = window.location.pathname || '';
  return pathname === '/login' || pathname.startsWith('/login/');
}

interface HrPersistedState {
  employees: HrEmployeeArchive[];
  candidates: HrCandidateRecord[];
  attendanceList: HrAttendanceSummary[];
  leaveRequests: HrLeaveRequest[];
  payrollSlips: HrPayrollSlip[];
  salaryHonorLogs: HrSalaryHonorLog[];
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>;
  dismissedContribKeys?: string[];
}

export interface EmployeeLiveOaMetrics {
  clientCount: number;
  channelCount: number;
  projectCount: number;
  signedWan: number;
  presalesProjects: number;
  deliveryCount: number;
  ticketCount: number;
  onsiteDays: number;
  contributionPoints: number;
  competencyComposite: number;
}

interface HRStoreValue extends HrPersistedState {
  activeEmployee360: HrEmployeeArchive | null;
  discoveredContribs: DiscoveredContributionSuggestion[];
  canViewAllSalaries: boolean;
  serverCanManageCompensation: boolean | null;
  currentUserRole: string | null;
  refreshHrView: (view: HrViewKey) => void;
  canViewSalaryOf: (target: { id?: string; empId?: string; name?: string; empName?: string; username?: string }) => boolean;
  openEmployee360: (idOrName: string) => void;
  closeEmployee360: () => void;
  getLiveOaMetrics: (emp: HrEmployeeArchive) => EmployeeLiveOaMetrics;
  addEmployee: (payload: {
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
  }) => void;
  addEmployeeCertificate: (empId: string, cert: Omit<EmployeeCertificate, 'id'>) => void;
  renewEmployeeCertificate: (empId: string, certId: string, nextExpireDate: string) => void;
  applyLifecycleEvent: (
    empId: string,
    action: '试用转正' | '晋升调级' | '离职归档',
    detail: string,
    nextTitle?: string
  ) => void;
  offboardEmployeeWithHandover: (payload: {
    empId: string;
    detail: string;
    successorName?: string;
    customerIds?: string[];
    syncActiveProjects?: boolean;
  }) => void;
  addCandidate: (payload: {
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
  }) => void;
  updateCandidateInterview: (
    candId: string,
    patch: {
      candScores?: CompetencyFiveScores;
      interviewNote?: string;
      interviewer?: string;
      advanceStage?: boolean;
    }
  ) => void;
  advanceCandidateStage: (candId: string) => void;
  onboardCandidate: (candId: string) => string | null;
  submitLeaveRequest: (payload: Omit<HrLeaveRequest, 'id' | 'code' | 'status'>) => void;
  decideLeaveRequest: (id: string, decision: '已通过' | '驳回') => void;
  releaseAllPendingPayrolls: () => void;
  releaseSinglePayroll: (slipId: string) => void;
  recordSalaryOrHonor: (payload: {
    empId: string;
    changeType: '年度调薪' | '晋升调薪' | '荣誉表彰';
    afterSalary?: number;
    honorTitle?: string;
    reason: string;
  }) => void;
  calibrateEmployeePerf: (
    empId: string,
    grade: HrPerformanceGrade,
    score: number,
    note: string
  ) => void;
  archiveCyclePerfToFiles: () => void;
  saveCompetencyAssessment: (
    empId: string,
    scores: CompetencyFiveScores,
    note: string,
    developmentAction: HrEmployeeArchive['developmentAction']
  ) => void;
  addContributionItem: (
    empId: string,
    item: { dimension: string; title: string; metricText: string; points: number },
    autoKeyToDismiss?: string
  ) => void;
  dismissAutoContrib: (key: string) => void;
  saveEmployeeIdp: (empId: string, plan: EmployeeIdpPlan) => void;
  updatePortraitMold: (track: PortraitTrackKey, patch: Partial<HrRolePortraitMold>) => void;
  syncMoldToRecruitment: (track: PortraitTrackKey) => void;
}

const CANDIDATE_STAGE_FLOW: HrCandidateStage[] = [
  '简历初筛',
  'HR沟通',
  '业务一面',
  '业务二面',
  'Offer待入职',
  '已入职',
];

function loadInitialHrState(): HrPersistedState {
  const defaults: HrPersistedState = {
    employees: INITIAL_HR_EMPLOYEES,
    candidates: INITIAL_HR_CANDIDATES,
    attendanceList: INITIAL_HR_ATTENDANCE,
    leaveRequests: INITIAL_HR_LEAVES,
    payrollSlips: INITIAL_HR_PAYROLL,
    salaryHonorLogs: INITIAL_SALARY_HONOR_LOGS,
    portraitMolds: INITIAL_ROLE_PORTRAIT_MOLDS,
  };
  try {
    const raw = localStorage.getItem(HR_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<HrPersistedState>;
    return {
      employees: parsed.employees?.length ? parsed.employees : defaults.employees,
      candidates: parsed.candidates?.length ? parsed.candidates : defaults.candidates,
      attendanceList: parsed.attendanceList?.length ? parsed.attendanceList : defaults.attendanceList,
      leaveRequests: parsed.leaveRequests?.length ? parsed.leaveRequests : defaults.leaveRequests,
      payrollSlips: parsed.payrollSlips?.length ? parsed.payrollSlips : defaults.payrollSlips,
      salaryHonorLogs: parsed.salaryHonorLogs?.length ? parsed.salaryHonorLogs : defaults.salaryHonorLogs,
      portraitMolds: parsed.portraitMolds || defaults.portraitMolds,
      dismissedContribKeys: parsed.dismissedContribKeys || [],
    };
  } catch {
    return defaults;
  }
}

const HRStoreContext = createContext<HRStoreValue | null>(null);

export const HRStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    customers,
    channels,
    projects,
    dailyReports,
    mspTickets,
    getVisibleHubRows,
    pushToast,
  } = useOAStore();

  const [state, setState] = useState<HrPersistedState>(() => loadInitialHrState());
  const [drawerEmpId, setDrawerEmpId] = useState<string | null>(null);
  const [serverCanManageCompensation, setServerCanManageCompensation] = useState<boolean | null>(null);
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const lastSyncRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const activeSyncAbortRef = useRef<AbortController | null>(null);

  const canViewAllSalaries = useMemo(
    () => canManageCompensation(user, serverCanManageCompensation),
    [user, serverCanManageCompensation]
  );
  const canViewSalaryOf = useCallback(
    (target: { id?: string; empId?: string; name?: string; empName?: string; username?: string }) =>
      canViewEmployeeSalary(user, target, serverCanManageCompensation),
    [user, serverCanManageCompensation]
  );

  const refreshHrView = useCallback(
    (view: HrViewKey) => {
      if (!isRemoteApiMode() || !user?.id || !hasValidRemoteAuthToken() || isLoginRoute()) return;
      const syncKey = `${user.id}:${user.username}:${view}`;
      const now = Date.now();
      if (lastSyncRef.current.key === syncKey && now - lastSyncRef.current.ts < 180) {
        return;
      }
      lastSyncRef.current = { key: syncKey, ts: now };

      activeSyncAbortRef.current?.abort();
      const controller = new AbortController();
      activeSyncAbortRef.current = controller;

      void hrApi
        .syncHrViewSnapshot(view, user, stateRef.current, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          if (res.source === 'remote') {
            if (typeof res.data.canManageCompensation === 'boolean') {
              setServerCanManageCompensation(res.data.canManageCompensation);
            }
            if (res.data.currentUserRole) {
              setCurrentUserRole(res.data.currentUserRole);
            }
            setState((prev) => ({
              ...prev,
              employees: res.data.employees,
              candidates: res.data.candidates,
              attendanceList: res.data.attendanceList,
              leaveRequests: res.data.leaveRequests,
              payrollSlips: res.data.payrollSlips,
              salaryHonorLogs: res.data.salaryHonorLogs,
              portraitMolds: res.data.portraitMolds,
            }));
          }
        })
        .catch(() => {
          // 忽略中断或远端未就绪时的静默降级
        });
    },
    [user]
  );

  // 登录账号或角色切换时立即重置后端权限标识，并拉取当前身份的真实 HR 快照
  useEffect(() => {
    setServerCanManageCompensation(null);
    setCurrentUserRole(user?.role || null);
    if (!isRemoteApiMode() || !user?.id || !hasValidRemoteAuthToken() || isLoginRoute()) {
      return;
    }
    const controller = new AbortController();
    void hrApi
      .bootstrapHrState(stateRef.current, controller.signal, user)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          if (typeof res.data.canManageCompensation === 'boolean') {
            setServerCanManageCompensation(res.data.canManageCompensation);
          }
          if (res.data.currentUserRole) {
            setCurrentUserRole(res.data.currentUserRole);
          }
          setState((prev) => ({
            ...prev,
            employees: res.data.employees,
            candidates: res.data.candidates,
            attendanceList: res.data.attendanceList,
            leaveRequests: res.data.leaveRequests,
            payrollSlips: res.data.payrollSlips,
            salaryHonorLogs: res.data.salaryHonorLogs,
            portraitMolds: res.data.portraitMolds,
          }));
        }
      })
      .catch(() => {
        // 忽略中断或远端未就绪时的静默降级
      });
    return () => controller.abort();
  }, [user, user?.id, user?.username, user?.personaId]);

  useEffect(() => {
    return () => {
      activeSyncAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    // 远程模式下避免将敏感薪资跨账号写入本地缓存
    if (isRemoteApiMode()) return;
    try {
      localStorage.setItem(HR_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  const activeEmployee360 = useMemo(
    () => state.employees.find((e) => e.id === drawerEmpId) || null,
    [state.employees, drawerEmpId]
  );

  const openEmployee360 = useCallback(
    (idOrName: string) => {
      const found = state.employees.find((e) => e.id === idOrName || e.name === idOrName);
      if (found) {
        setDrawerEmpId(found.id);
      } else {
        pushToast(`暂未建档：${idOrName}`, 'info');
      }
    },
    [state.employees, pushToast]
  );

  const closeEmployee360 = useCallback(() => setDrawerEmpId(null), []);

  const salesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const deliveries = useMemo(() => getVisibleHubRows('projectDelivery'), [getVisibleHubRows]);
  const tickets400 = useMemo(() => getVisibleHubRows('serviceManage'), [getVisibleHubRows]);

  const getLiveOaMetrics = useCallback(
    (emp: HrEmployeeArchive): EmployeeLiveOaMetrics => {
      const n = emp.name;
      const clientCount = customers.filter(
        (c) => c.salesOwner === n || c.preSalesOwner === n || c.afterSalesOwner === n
      ).length;
      const channelCount = channels.filter((ch) => ch.owner === n).length;
      const projectCount = projects.filter(
        (p) => p.salesOwner === n || p.preSalesOwner === n || p.afterSalesOwner === n
      ).length;
      const signedRaw = salesContracts
        .filter((c) => c.owner === n)
        .reduce((sum, c) => sum + (c.amount || 0), 0);
      const signedWan = Number((signedRaw / 10000).toFixed(1));
      const presalesProjects = projects.filter((p) => p.preSalesOwner === n).length;
      const deliveryCount = deliveries.filter(
        (d) => d.owner === n || d.pmpTechOwner === n
      ).length;
      const ticketCount =
        tickets400.filter((t) => t.owner === n).length +
        mspTickets.filter((m) => m.engineer === n).length;
      const onsiteReports = dailyReports.filter(
        (r) => r.owner === n && (r.workMode?.includes('上门') || r.workMode?.includes('现场'))
      ).length;
      const onsiteDays =
        onsiteReports > 0
          ? onsiteReports
          : emp.track === '销售序列'
          ? 11
          : emp.track === '售前方案'
          ? 8
          : emp.track === '交付售后'
          ? 14
          : 3;

      const contributionPoints = emp.contributions.reduce((s, c) => s + c.points, 0);
      const avgFive = calcAvgCompetency(emp.competencyScores);
      const bonusFromContrib = Math.min(8, Math.round(contributionPoints / 10));
      const competencyComposite = Math.min(99, avgFive + bonusFromContrib);

      return {
        clientCount,
        channelCount,
        projectCount,
        signedWan,
        presalesProjects,
        deliveryCount,
        ticketCount,
        onsiteDays,
        contributionPoints,
        competencyComposite,
      };
    },
    [customers, channels, projects, salesContracts, deliveries, tickets400, mspTickets, dailyReports]
  );

  const addEmployee = useCallback(
    (payload: {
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
    }) => {
      const today = getTodayStr();
      const newId = nextHrUid('emp');
      const codeNum = String(state.employees.length + 16).padStart(3, '0');
      const extraVendorCerts: EmployeeCertificate[] = (payload.vendorCerts || []).map((v, idx) => ({
        id: nextHrUid(`cert-v-${idx}`),
        name: `${v}原厂专业认证`,
        category: '原厂认证',
        vendor: v,
        level: '高级认证',
        certNo: `VC-${Date.now().toString().slice(-5)}-${idx + 1}`,
        issueDate: '2025-06-15',
        expireDate: '2028-06-15',
      }));
      const archive: HrEmployeeArchive = {
        id: newId,
        empCode: `ZA-${codeNum}`,
        name: payload.name.trim(),
        username: `user${codeNum}`,
        dept: payload.dept,
        title: payload.title.trim(),
        track: payload.track,
        level: payload.workYears >= 6 ? 'P6' : 'P5',
        status: '试用期',
        joinDate: today,
        phone: payload.phone.trim() || '13800138999',
        email: `user${codeNum}@zhonganoa.cn`,
        education: payload.education,
        school: payload.school.trim() || '深圳大学',
        major: payload.major.trim() || '计算机科学与技术',
        workYears: payload.workYears,
        previousCompany: payload.previousCompany?.trim() || '行业同类型集成服务企业',
        resumeSummary:
          payload.resumeSummary?.trim() ||
          `${payload.workYears}年${payload.track}相关从业经验，按岗位人才画像标准录用建档。`,
        baseMonthlySalary: payload.baseMonthlySalary,
        perfMonthlyTarget: Math.round(payload.baseMonthlySalary * 0.3),
        currentPerfGrade: 'B+',
        currentPerfScore: 82,
        competencyScores: payload.competencyScores || { d1: 82, d2: 80, d3: 82, d4: 81, d5: 80 },
        evaluatorNote: '新入职试用期考察中',
        developmentAction: '高潜导师带教',
        certificates: [
          {
            id: `cert-${Date.now()}`,
            name: `${payload.education}学历学位证书`,
            category: '学历学位',
            level: `全日制${payload.education}`,
            certNo: `EDU-${Date.now().toString().slice(-8)}`,
            issueDate: '2021-06-28',
          },
          ...extraVendorCerts,
        ],
        annualRecords: [
          {
            year: 2026,
            perfGrade: 'B+',
            perfScore: 82,
            salaryMonthlyBefore: payload.baseMonthlySalary,
            salaryMonthlyAfter: payload.baseMonthlySalary,
            raisePercent: 0,
            honors: [],
            summary: '新入职建档，进入试用期目标跟踪',
          },
        ],
        milestones: [
          {
            id: `ms-${Date.now()}`,
            date: today,
            event: '入职建档',
            detail: `入职${payload.dept}，担任${payload.title}`,
          },
        ],
        contributions: [],
      };

      const att: HrAttendanceSummary = {
        empId: newId,
        empName: archive.name,
        dept: archive.dept,
        track: archive.track,
        month: '2026-12',
        shouldDays: 23,
        actualDays: 23,
        lateCount: 0,
        leaveDays: 0,
        overtimeHours: 0,
        annualLeaveLeft: 5,
      };

      const social = Math.round(payload.baseMonthlySalary * 0.13);
      const perf = Math.round(payload.baseMonthlySalary * 0.25);
      const slip: HrPayrollSlip = {
        id: `pay-${Date.now()}`,
        month: '2026-12',
        empId: newId,
        empName: archive.name,
        dept: archive.dept,
        title: archive.title,
        basePay: payload.baseMonthlySalary,
        perfBonus: perf,
        contributionBonus: 0,
        socialDeduction: social,
        netPay: payload.baseMonthlySalary + perf - social,
        status: '待发放',
      };

      setState((prev) => ({
        ...prev,
        employees: [archive, ...prev.employees],
        attendanceList: [att, ...prev.attendanceList],
        payrollSlips: [slip, ...prev.payrollSlips],
      }));
      void hrApi.createEmployee(payload, archive);
      pushToast(`已建立 ${archive.name} 的全周期员工档案`, 'success');
    },
    [state.employees.length, pushToast]
  );

  const addEmployeeCertificate = useCallback(
    (empId: string, cert: Omit<EmployeeCertificate, 'id'>) => {
      const item: EmployeeCertificate = { ...cert, id: nextHrUid('cert') };
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === empId ? { ...e, certificates: [item, ...e.certificates] } : e
        ),
      }));
      void hrApi.addEmployeeCertificateApi(empId, cert, item);
      pushToast(`已归档证书：${cert.name}`, 'success');
    },
    [pushToast]
  );

  const renewEmployeeCertificate = useCallback(
    (empId: string, certId: string, nextExpireDate: string) => {
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === empId
            ? {
                ...e,
                certificates: e.certificates.map((c) =>
                  c.id === certId ? { ...c, expireDate: nextExpireDate } : c
                ),
              }
            : e
        ),
      }));
      void hrApi.renewEmployeeCertificateApi(empId, certId, nextExpireDate);
      pushToast(`证书有效期已更新至 ${nextExpireDate}`, 'success');
    },
    [pushToast]
  );

  const applyLifecycleEvent = useCallback(
    (
      empId: string,
      action: '试用转正' | '晋升调级' | '离职归档',
      detail: string,
      nextTitle?: string
    ) => {
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) => {
          if (e.id !== empId) return e;
          const milestone = {
            id: nextHrUid('ms'),
            date: today,
            event: action,
            detail,
          };
          if (action === '试用转正') {
            return {
              ...e,
              status: '在职',
              regularDate: today,
              milestones: [...e.milestones, milestone],
            };
          }
          if (action === '晋升调级') {
            return {
              ...e,
              title: nextTitle?.trim() || e.title,
              milestones: [...e.milestones, milestone],
            };
          }
          return {
            ...e,
            status: '已离职',
            leaveDate: today,
            leaveReason: detail,
            developmentAction: '离职人才库留底',
            milestones: [...e.milestones, milestone],
          };
        }),
      }));
      void hrApi.applyLifecycleEventApi(empId, action, detail, nextTitle);
      pushToast(`已记录${action}并更新档案轨迹`, 'success');
    },
    [pushToast]
  );

  const offboardEmployeeWithHandover = useCallback(
    (payload: {
      empId: string;
      detail: string;
      successorName?: string;
      customerIds?: string[];
      syncActiveProjects?: boolean;
    }) => {
      applyLifecycleEvent(payload.empId, '离职归档', payload.detail);
      void hrApi.offboardWithHandoverApi(payload);
    },
    [applyLifecycleEvent]
  );

  const addCandidate = useCallback(
    (payload: {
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
    }) => {
      const moldKey: PortraitTrackKey =
        payload.track === '商务职能' ? '销售序列' : payload.track;
      const bench = state.portraitMolds[moldKey].benchmarkScores;
      const boost = payload.vendorCerts.length >= 2 ? 2 : -4;
      const cand: HrCandidateRecord = {
        id: nextHrUid('cand'),
        code: `ZP-202612-${String(state.candidates.length + 6).padStart(2, '0')}`,
        name: payload.name.trim(),
        applyTitle: payload.applyTitle.trim(),
        track: payload.track,
        dept: payload.dept,
        stage: '简历初筛',
        education: payload.education,
        school: payload.school.trim() || '华南师范大学',
        workYears: payload.workYears,
        lastCompany: payload.lastCompany.trim() || '同行业技术服务公司',
        expectedSalaryK: payload.expectedSalaryK.trim() || '16K–20K',
        vendorCerts: payload.vendorCerts,
        certSummary: payload.certSummary.trim() || '持行业相关资格证书',
        candScores: payload.candScores || {
          d1: Math.min(95, Math.max(65, bench.d1 + boost)),
          d2: Math.min(95, Math.max(65, bench.d2 + boost - 2)),
          d3: Math.min(95, Math.max(65, bench.d3 + boost)),
          d4: Math.min(95, Math.max(65, bench.d4 + boost - 1)),
          d5: Math.min(95, Math.max(65, bench.d5 + boost)),
        },
        interviewer: payload.interviewer,
        interviewNote: payload.interviewNote?.trim() || '已按岗位人才画像模具完成简历初评',
        updatedAt: getTodayStr(),
      };
      setState((prev) => ({ ...prev, candidates: [cand, ...prev.candidates] }));
      void hrApi.createCandidateApi(payload, cand);
      pushToast(`候选人 ${cand.name} 已录入并完成画像匹配`, 'success');
    },
    [state.candidates.length, state.portraitMolds, pushToast]
  );

  const updateCandidateInterview = useCallback(
    (
      candId: string,
      patch: {
        candScores?: CompetencyFiveScores;
        interviewNote?: string;
        interviewer?: string;
        advanceStage?: boolean;
      }
    ) => {
      let nextStageLabel = '';
      setState((prev) => ({
        ...prev,
        candidates: prev.candidates.map((c) => {
          if (c.id !== candId) return c;
          const idx = CANDIDATE_STAGE_FLOW.indexOf(c.stage);
          const nextStage =
            patch.advanceStage && c.stage !== 'Offer待入职' && c.stage !== '已入职'
              ? CANDIDATE_STAGE_FLOW[Math.min(idx + 1, CANDIDATE_STAGE_FLOW.length - 2)]
              : c.stage;
          if (patch.advanceStage && nextStage !== c.stage) {
            nextStageLabel = nextStage;
          }
          return {
            ...c,
            candScores: patch.candScores ? { ...patch.candScores } : c.candScores,
            interviewNote: patch.interviewNote !== undefined ? patch.interviewNote : c.interviewNote,
            interviewer: patch.interviewer || c.interviewer,
            stage: nextStage,
            updatedAt: getTodayStr(),
          };
        }),
      }));
      void hrApi.updateCandidateInterviewApi(candId, patch);
      pushToast(
        nextStageLabel
          ? `已保存面试评估并推进至「${nextStageLabel}」`
          : '候选人面试评估与画像评分已更新',
        'success'
      );
    },
    [pushToast]
  );

  const advanceCandidateStage = useCallback(
    (candId: string) => {
      let nextStageValue: HrCandidateStage | '' = '';
      setState((prev) => ({
        ...prev,
        candidates: prev.candidates.map((c) => {
          if (c.id !== candId) return c;
          const idx = CANDIDATE_STAGE_FLOW.indexOf(c.stage);
          const next = CANDIDATE_STAGE_FLOW[Math.min(idx + 1, CANDIDATE_STAGE_FLOW.length - 2)];
          nextStageValue = next;
          return { ...c, stage: next, updatedAt: getTodayStr() };
        }),
      }));
      if (nextStageValue) {
        void hrApi.advanceCandidateStageApi(candId, nextStageValue);
        pushToast(`候选人已推进至「${nextStageValue}」`, 'success');
      }
    },
    [pushToast]
  );

  const onboardCandidate = useCallback(
    (candId: string): string | null => {
      const cand = state.candidates.find((c) => c.id === candId);
      if (!cand || cand.stage === '已入职') return null;

      const today = getTodayStr();
      const newId = nextHrUid('emp');
      const codeNum = String(state.employees.length + 16).padStart(3, '0');
      const parsedK = parseInt(cand.expectedSalaryK, 10);
      const baseSalary = Number.isFinite(parsedK) && parsedK > 0 ? parsedK * 1000 : 18000;

      const certs: EmployeeCertificate[] = [
        {
          id: nextHrUid('cert-edu'),
          name: `${cand.education}学历学位证书`,
          category: '学历学位',
          level: `全日制${cand.education}`,
          certNo: `EDU-${Date.now().toString().slice(-8)}`,
          issueDate: '2020-06-28',
        },
        ...cand.vendorCerts.map((v, idx) => ({
          id: nextHrUid(`cert-v-${idx}`),
          name: `${v}原厂专业技术/销售认证`,
          category: '原厂认证' as const,
          vendor: v,
          level: '高级认证',
          certNo: `VC-${Date.now().toString().slice(-5)}-${idx + 1}`,
          issueDate: '2025-05-10',
          expireDate: '2028-05-10',
        })),
      ];

      const newEmp: HrEmployeeArchive = {
        id: newId,
        empCode: `ZA-${codeNum}`,
        name: cand.name,
        username: `emp${codeNum}`,
        dept: cand.dept,
        title: cand.applyTitle,
        track: cand.track,
        level: 'P6',
        status: '试用期',
        joinDate: today,
        phone: '13823109928',
        email: `emp${codeNum}@zhonganoa.cn`,
        education: cand.education,
        school: cand.school,
        major: '网络与信息安全',
        workYears: cand.workYears,
        previousCompany: cand.lastCompany,
        resumeSummary: `${cand.certSummary}。面试结论：${cand.interviewNote}`,
        baseMonthlySalary: baseSalary,
        perfMonthlyTarget: Math.round(baseSalary * 0.3),
        currentPerfGrade: 'A',
        currentPerfScore: 86,
        competencyScores: { ...cand.candScores },
        evaluatorNote: '由招聘系统按岗位人才画像录用转化，试用期跟进中',
        developmentAction: '高潜导师带教',
        certificates: certs,
        annualRecords: [
          {
            year: 2026,
            perfGrade: 'A',
            perfScore: 86,
            salaryMonthlyBefore: baseSalary,
            salaryMonthlyAfter: baseSalary,
            raisePercent: 0,
            honors: [],
            summary: `按${cand.track}标杆画像录用入职`,
          },
        ],
        milestones: [
          {
            id: nextHrUid('ms'),
            date: today,
            event: '入职建档',
            detail: `Offer 录用入职 ${cand.dept}（面试官：${cand.interviewer}）`,
          },
        ],
        contributions: [],
      };

      const social = Math.round(baseSalary * 0.13);
      const perf = Math.round(baseSalary * 0.25);

      setState((prev) => ({
        ...prev,
        candidates: prev.candidates.map((c) =>
          c.id === candId ? { ...c, stage: '已入职', updatedAt: today } : c
        ),
        employees: [newEmp, ...prev.employees],
        attendanceList: [
          {
            empId: newId,
            empName: cand.name,
            dept: cand.dept,
            track: cand.track,
            month: '2026-12',
            shouldDays: 23,
            actualDays: 23,
            lateCount: 0,
            leaveDays: 0,
            overtimeHours: 0,
            annualLeaveLeft: 5,
          },
          ...prev.attendanceList,
        ],
        payrollSlips: [
          {
            id: nextHrUid('pay'),
            month: '2026-12',
            empId: newId,
            empName: cand.name,
            dept: cand.dept,
            title: cand.applyTitle,
            basePay: baseSalary,
            perfBonus: perf,
            contributionBonus: 0,
            socialDeduction: social,
            netPay: baseSalary + perf - social,
            status: '待发放',
          },
          ...prev.payrollSlips,
        ],
      }));
      void hrApi.onboardCandidateApi(candId, newEmp);
      pushToast(`${cand.name} 已办理入职并生成员工全周期档案（${newEmp.empCode}）`, 'success');
      return newId;
    },
    [state.candidates, state.employees.length, pushToast]
  );

  const submitLeaveRequest = useCallback(
    (payload: Omit<HrLeaveRequest, 'id' | 'code' | 'status'>) => {
      const req: HrLeaveRequest = {
        ...payload,
        id: nextHrUid('lv'),
        code: `JQ-202612-${String(state.leaveRequests.length + 19).padStart(3, '0')}`,
        status: '待处理',
      };
      setState((prev) => ({ ...prev, leaveRequests: [req, ...prev.leaveRequests] }));
      void hrApi.submitLeaveRequestApi(payload, req);
      pushToast('假勤申请已提交', 'success');
    },
    [state.leaveRequests.length, pushToast]
  );

  const decideLeaveRequest = useCallback(
    (id: string, decision: '已通过' | '驳回') => {
      setState((prev) => ({
        ...prev,
        leaveRequests: prev.leaveRequests.map((r) =>
          r.id === id ? { ...r, status: decision } : r
        ),
      }));
      void hrApi.decideLeaveRequestApi(id, decision);
      pushToast(`假勤单已${decision}`, decision === '已通过' ? 'success' : 'warning');
    },
    [pushToast]
  );

  const releaseAllPendingPayrolls = useCallback(() => {
    if (!canViewAllSalaries) {
      pushToast('仅人事或财务管理员可执行批量发薪', 'warning');
      return;
    }
    setState((prev) => ({
      ...prev,
      payrollSlips: prev.payrollSlips.map((p) => ({ ...p, status: '已发放' })),
    }));
    void hrApi.releaseAllPayrollsApi(user);
    pushToast('本月待发工资条已全部确认发放', 'success');
  }, [canViewAllSalaries, user, pushToast]);

  const releaseSinglePayroll = useCallback(
    (slipId: string) => {
      if (!canViewAllSalaries) {
        pushToast('仅人事或财务管理员可确认发放工资条', 'warning');
        return;
      }
      let empName = '';
      setState((prev) => ({
        ...prev,
        payrollSlips: prev.payrollSlips.map((p) => {
          if (p.id !== slipId) return p;
          empName = p.empName;
          return { ...p, status: '已发放' };
        }),
      }));
      void hrApi.releaseSinglePayrollApi(user, slipId);
      if (empName) pushToast(`已向 ${empName} 发放本月电子工资条`, 'success');
    },
    [canViewAllSalaries, user, pushToast]
  );

  const recordSalaryOrHonor = useCallback(
    (payload: {
      empId: string;
      changeType: '年度调薪' | '晋升调薪' | '荣誉表彰';
      afterSalary?: number;
      honorTitle?: string;
      reason: string;
    }) => {
      if (payload.changeType !== '荣誉表彰' && !canViewAllSalaries) {
        pushToast('仅人事或财务管理员可登记调薪变动', 'warning');
        return;
      }
      const emp = state.employees.find((e) => e.id === payload.empId);
      if (!emp) return;
      const today = getTodayStr();
      const before = emp.baseMonthlySalary;
      const after =
        payload.changeType !== '荣誉表彰' && payload.afterSalary && payload.afterSalary > 0
          ? payload.afterSalary
          : before;
      const raisePct = before > 0 ? Number((((after - before) / before) * 100).toFixed(1)) : 0;

      const logItem: HrSalaryHonorLog = {
        id: nextHrUid('sh'),
        year: 2026,
        date: today,
        empId: emp.id,
        empName: emp.name,
        dept: emp.dept,
        changeType: payload.changeType,
        beforeSalary: payload.changeType !== '荣誉表彰' ? before : undefined,
        afterSalary: payload.changeType !== '荣誉表彰' ? after : undefined,
        honorTitle: payload.honorTitle?.trim() || undefined,
        reason: payload.reason.trim(),
      };

      setState((prev) => ({
        ...prev,
        salaryHonorLogs: [logItem, ...prev.salaryHonorLogs],
        payrollSlips: prev.payrollSlips.map((p) =>
          p.empId === emp.id
            ? {
                ...p,
                basePay: after,
                netPay: after + p.perfBonus + p.contributionBonus - p.socialDeduction,
              }
            : p
        ),
        employees: prev.employees.map((e) => {
          if (e.id !== emp.id) return e;
          const has2026 = e.annualRecords.some((r) => r.year === 2026);
          const nextAnnual = has2026
            ? e.annualRecords.map((r) =>
                r.year === 2026
                  ? {
                      ...r,
                      salaryMonthlyAfter: after,
                      raisePercent:
                        r.salaryMonthlyBefore > 0
                          ? Number(
                              (
                                ((after - r.salaryMonthlyBefore) / r.salaryMonthlyBefore) *
                                100
                              ).toFixed(1)
                            )
                          : raisePct,
                      honors: payload.honorTitle?.trim()
                        ? Array.from(new Set([...r.honors, payload.honorTitle.trim()]))
                        : r.honors,
                      summary: payload.reason.trim() || r.summary,
                    }
                  : r
              )
            : [
                ...e.annualRecords,
                {
                  year: 2026,
                  perfGrade: e.currentPerfGrade,
                  perfScore: e.currentPerfScore,
                  salaryMonthlyBefore: before,
                  salaryMonthlyAfter: after,
                  raisePercent: raisePct,
                  honors: payload.honorTitle?.trim() ? [payload.honorTitle.trim()] : [],
                  summary: payload.reason.trim(),
                },
              ];

          return {
            ...e,
            baseMonthlySalary: after,
            annualRecords: nextAnnual,
            milestones: [
              ...e.milestones,
              {
                id: nextHrUid('ms'),
                date: today,
                event: payload.changeType === '荣誉表彰' ? '年度表彰' : '晋升调级',
                detail: `${payload.changeType}${
                  payload.honorTitle ? `「${payload.honorTitle}」` : ''
                }：${payload.reason}`,
              },
            ],
          };
        }),
      }));
      void hrApi.recordSalaryOrHonorApi(user, payload, logItem);
      pushToast(`已登记 ${emp.name} 的${payload.changeType}并记入个人成长档案`, 'success');
    },
    [canViewAllSalaries, state.employees, user, pushToast]
  );

  const calibrateEmployeePerf = useCallback(
    (empId: string, grade: HrPerformanceGrade, score: number, note: string) => {
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) => {
          if (e.id !== empId) return e;
          const nextAnnual = e.annualRecords.some((r) => r.year === 2026)
            ? e.annualRecords.map((r) =>
                r.year === 2026
                  ? { ...r, perfGrade: grade, perfScore: score, summary: note || r.summary }
                  : r
              )
            : [
                ...e.annualRecords,
                {
                  year: 2026,
                  perfGrade: grade,
                  perfScore: score,
                  salaryMonthlyBefore: e.baseMonthlySalary,
                  salaryMonthlyAfter: e.baseMonthlySalary,
                  raisePercent: 0,
                  honors: [],
                  summary: note,
                },
              ];
          return {
            ...e,
            currentPerfGrade: grade,
            currentPerfScore: score,
            evaluatorNote: note || e.evaluatorNote,
            annualRecords: nextAnnual,
          };
        }),
      }));
      void hrApi.calibratePerformanceApi(empId, grade, score, note);
      pushToast('绩效核定结果已更新并联动人才九宫格', 'success');
    },
    [pushToast]
  );

  const archiveCyclePerfToFiles = useCallback(() => {
    void hrApi.archiveCyclePerformanceApi(2026);
    pushToast('本周期全员绩效结果已归档至员工历年档案', 'success');
  }, [pushToast]);

  const saveCompetencyAssessment = useCallback(
    (
      empId: string,
      scores: CompetencyFiveScores,
      note: string,
      developmentAction: HrEmployeeArchive['developmentAction']
    ) => {
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === empId
            ? {
                ...e,
                competencyScores: { ...scores },
                evaluatorNote: note,
                developmentAction,
              }
            : e
        ),
      }));
      void hrApi.saveCompetencyAssessmentApi(empId, scores, note, developmentAction);
      pushToast('年度能力评估已保存，九宫格与人才画像已刷新', 'success');
    },
    [pushToast]
  );

  const addContributionItem = useCallback(
    (
      empId: string,
      item: { dimension: string; title: string; metricText: string; points: number },
      autoKeyToDismiss?: string
    ) => {
      const rec: ContributionRecord = {
        id: nextHrUid('ct'),
        year: 2026,
        dimension: item.dimension,
        title: item.title.trim(),
        metricText: item.metricText.trim(),
        points: item.points,
        verifiedBy: user?.name || '向望俊',
        date: getTodayStr(),
      };
      setState((prev) => ({
        ...prev,
        dismissedContribKeys: autoKeyToDismiss
          ? Array.from(new Set([...(prev.dismissedContribKeys || []), autoKeyToDismiss]))
          : prev.dismissedContribKeys,
        employees: prev.employees.map((e) =>
          e.id === empId ? { ...e, contributions: [rec, ...e.contributions] } : e
        ),
      }));
      void hrApi.addContributionApi(empId, item, rec);
      pushToast(`已核验入账（+${item.points} 贡献值）`, 'success');
    },
    [user?.name, pushToast]
  );

  const dismissAutoContrib = useCallback((key: string) => {
    setState((prev) => ({
      ...prev,
      dismissedContribKeys: Array.from(new Set([...(prev.dismissedContribKeys || []), key])),
    }));
  }, []);

  const saveEmployeeIdp = useCallback(
    (empId: string, plan: EmployeeIdpPlan) => {
      const savedPlan = { ...plan, updatedAt: getTodayStr() };
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === empId ? { ...e, idpPlan: savedPlan } : e
        ),
      }));
      void hrApi.saveEmployeeIdpApi(empId, savedPlan);
      pushToast('个人培养与导师带教方案已写入员工档案', 'success');
    },
    [pushToast]
  );

  const discoveredContribs = useMemo(
    () =>
      discoverOaContributions({
        employees: state.employees,
        customers,
        channels,
        projects,
        salesContracts,
        deliveries,
        getLiveOaMetrics,
        dismissedKeys: state.dismissedContribKeys || [],
      }),
    [
      state.employees,
      state.dismissedContribKeys,
      customers,
      channels,
      projects,
      salesContracts,
      deliveries,
      getLiveOaMetrics,
    ]
  );

  const updatePortraitMold = useCallback(
    (track: PortraitTrackKey, patch: Partial<HrRolePortraitMold>) => {
      setState((prev) => ({
        ...prev,
        portraitMolds: {
          ...prev.portraitMolds,
          [track]: {
            ...prev.portraitMolds[track],
            ...patch,
            updatedAt: getTodayStr(),
          },
        },
      }));
      void hrApi.updatePortraitMoldApi(track, patch);
      pushToast(`${track}标杆人才画像模具已保存`, 'success');
    },
    [pushToast]
  );

  const syncMoldToRecruitment = useCallback(
    (track: PortraitTrackKey) => {
      setState((prev) => ({
        ...prev,
        portraitMolds: {
          ...prev.portraitMolds,
          [track]: {
            ...prev.portraitMolds[track],
            updatedAt: getTodayStr(),
          },
        },
      }));
      void hrApi.syncMoldToRecruitmentApi(track);
      pushToast(`已将「${track}」标杆画像同步至招聘选才标准`, 'success');
    },
    [pushToast]
  );

  const authorizedPayrollSlips = useMemo(
    () => filterAuthorizedPayrolls(state.payrollSlips, user, serverCanManageCompensation),
    [state.payrollSlips, user, serverCanManageCompensation]
  );

  const authorizedSalaryHonorLogs = useMemo(
    () => filterAuthorizedSalaryLogs(state.salaryHonorLogs, user, serverCanManageCompensation),
    [state.salaryHonorLogs, user, serverCanManageCompensation]
  );

  const value = useMemo<HRStoreValue>(
    () => ({
      ...state,
      payrollSlips: authorizedPayrollSlips,
      salaryHonorLogs: authorizedSalaryHonorLogs,
      activeEmployee360,
      discoveredContribs,
      canViewAllSalaries,
      serverCanManageCompensation,
      currentUserRole,
      refreshHrView,
      canViewSalaryOf,
      openEmployee360,
      closeEmployee360,
      getLiveOaMetrics,
      addEmployee,
      addEmployeeCertificate,
      renewEmployeeCertificate,
      applyLifecycleEvent,
      offboardEmployeeWithHandover,
      addCandidate,
      updateCandidateInterview,
      advanceCandidateStage,
      onboardCandidate,
      submitLeaveRequest,
      decideLeaveRequest,
      releaseAllPendingPayrolls,
      releaseSinglePayroll,
      recordSalaryOrHonor,
      calibrateEmployeePerf,
      archiveCyclePerfToFiles,
      saveCompetencyAssessment,
      addContributionItem,
      dismissAutoContrib,
      saveEmployeeIdp,
      updatePortraitMold,
      syncMoldToRecruitment,
    }),
    [
      state,
      authorizedPayrollSlips,
      authorizedSalaryHonorLogs,
      activeEmployee360,
      discoveredContribs,
      canViewAllSalaries,
      serverCanManageCompensation,
      currentUserRole,
      refreshHrView,
      canViewSalaryOf,
      openEmployee360,
      closeEmployee360,
      getLiveOaMetrics,
      addEmployee,
      addEmployeeCertificate,
      renewEmployeeCertificate,
      applyLifecycleEvent,
      offboardEmployeeWithHandover,
      addCandidate,
      updateCandidateInterview,
      advanceCandidateStage,
      onboardCandidate,
      submitLeaveRequest,
      decideLeaveRequest,
      releaseAllPendingPayrolls,
      releaseSinglePayroll,
      recordSalaryOrHonor,
      calibrateEmployeePerf,
      archiveCyclePerfToFiles,
      saveCompetencyAssessment,
      addContributionItem,
      dismissAutoContrib,
      saveEmployeeIdp,
      updatePortraitMold,
      syncMoldToRecruitment,
    ]
  );

  return <HRStoreContext.Provider value={value}>{children}</HRStoreContext.Provider>;
};

export function useHRStore(): HRStoreValue {
  const ctx = useContext(HRStoreContext);
  if (!ctx) {
    throw new Error('useHRStore must be used within HRStoreProvider');
  }
  return ctx;
}
