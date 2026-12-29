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
import { stripRouterBase } from '@/config/productLine';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { getAuthToken, request } from '@/services/http';
import {
  canManageCompensation,
  canViewEmployeeSalary,
  filterAuthorizedPayrolls,
  filterAuthorizedSalaryLogs,
  hrApi,
  type HrViewKey,
  type MonthlyAttendance,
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
  const pathname = stripRouterBase(window.location.pathname || '');
  return pathname === '/login' || pathname.startsWith('/login/');
}

interface HrPersistedState {
  employees: HrEmployeeArchive[];
  candidates: HrCandidateRecord[];
  attendanceList: MonthlyAttendance[];
  leaveRequests: HrLeaveRequest[];
  payrollSlips: HrPayrollSlip[];
  salaryHonorLogs: HrSalaryHonorLog[];
  portraitMolds: Record<PortraitTrackKey, HrRolePortraitMold>;
  recruitmentMolds?: Record<PortraitTrackKey, HrRolePortraitMold>;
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

interface RemoteEmployeeOaMetric {
  clientCount: number;
  channelCount: number;
  projectCount: number;
  signedWan: number;
  presalesProjects: number;
  deliveryCount: number;
  ticketCount: number;
  onsiteDays: number;
}

interface HRStoreValue extends HrPersistedState {
  syncStatus: 'loading' | 'ready' | 'error';
  activeEmployee360: HrEmployeeArchive | null;
  discoveredContribs: DiscoveredContributionSuggestion[];
  canViewAllSalaries: boolean;
  serverCanManageCompensation: boolean | null;
  currentUserRole: string | null;
  refreshHrView: (view: HrViewKey, force?: boolean) => void;
  canViewSalaryOf: (target: { id?: string; empId?: string; name?: string; empName?: string; username?: string }) => boolean;
  openEmployee360: (idOrName: string) => void;
  closeEmployee360: () => void;
  getLiveOaMetrics: (emp: HrEmployeeArchive) => EmployeeLiveOaMetrics;
  addEmployee: (payload: {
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
  }) => Promise<boolean>;
  addEmployeeCertificate: (empId: string, cert: Omit<EmployeeCertificate, 'id'>) => Promise<boolean>;
  renewEmployeeCertificate: (empId: string, certId: string, nextExpireDate: string) => Promise<boolean>;
  applyLifecycleEvent: (
    empId: string,
    action: '试用转正' | '晋升调级' | '离职归档',
    detail: string,
    nextTitle?: string
  ) => Promise<boolean>;
  offboardEmployeeWithHandover: (payload: {
    empId: string;
    detail: string;
    successorId?: string;
    successorName?: string;
    customerIds?: string[];
    syncActiveProjects?: boolean;
  }) => Promise<boolean>;
  addCandidate: (payload: {
    resumeSummary?: string;
    phone?: string;
    major?: string;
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
  }) => Promise<boolean>;
  updateCandidateInterview: (
    candId: string,
    patch: {
      candScores?: CompetencyFiveScores;
      interviewNote?: string;
      interviewer?: string;
      advanceStage?: boolean;
    }
  ) => Promise<boolean>;
  advanceCandidateStage: (candId: string) => Promise<boolean>;
  onboardCandidate: (candId: string, salary?: number) => Promise<string | null>;
  submitLeaveRequest: (
    payload: Omit<HrLeaveRequest, 'id' | 'code' | 'status'> & { employeeId?: string }
  ) => Promise<boolean>;
  decideLeaveRequest: (id: string, decision: '已通过' | '驳回') => Promise<boolean>;
  releaseAllPendingPayrolls: () => Promise<boolean>;
  releaseSinglePayroll: (slipId: string) => Promise<boolean>;
  recordSalaryOrHonor: (payload: {
    empId: string;
    changeType: '年度调薪' | '晋升调薪' | '荣誉表彰';
    afterSalary?: number;
    honorTitle?: string;
    reason: string;
  }) => Promise<boolean>;
  calibrateEmployeePerf: (
    empId: string,
    grade: HrPerformanceGrade,
    score: number,
    note: string
  ) => Promise<boolean>;
  archiveCyclePerfToFiles: () => Promise<boolean>;
  saveCompetencyAssessment: (
    empId: string,
    scores: CompetencyFiveScores,
    note: string,
    developmentAction: HrEmployeeArchive['developmentAction']
  ) => Promise<boolean>;
  addContributionItem: (
    empId: string,
    item: { dimension: string; title: string; metricText: string; points: number },
    autoKeyToDismiss?: string
  ) => Promise<boolean>;
  dismissAutoContrib: (key: string) => void;
  saveEmployeeIdp: (empId: string, plan: EmployeeIdpPlan) => Promise<boolean>;
  updatePortraitMold: (track: PortraitTrackKey, patch: Partial<HrRolePortraitMold>) => Promise<boolean>;
  syncMoldToRecruitment: (track: PortraitTrackKey) => Promise<boolean>;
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
  if (isRemoteApiMode()) {
    return {
      employees: [], candidates: [], attendanceList: [], leaveRequests: [],
      payrollSlips: [], salaryHonorLogs: [], portraitMolds: INITIAL_ROLE_PORTRAIT_MOLDS,
    };
  }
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
  const { user } = useOAStore();
  // 切换账号或权限时，同时丢弃上一身份的快照、未提交表单和在途请求。
  const scope = isRemoteApiMode()
    ? [user?.id, user?.username, user?.isAdmin, user?.role, user?.dataScope, user?.personaId].join('|')
    : 'mock';
  return <HrSession key={scope}>{children}</HrSession>;
};

const HrSession: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    isFeatureEnabled,
    editionReady,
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
  const [remoteOaMetrics, setRemoteOaMetrics] = useState<Record<string, RemoteEmployeeOaMetric>>({});
  const oaMetricsAbortRef = useRef<AbortController | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const [syncStatus, setSyncStatus] = useState<HRStoreValue['syncStatus']>(isRemoteApiMode() ? 'loading' : 'ready');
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

  const hrEnabled = editionReady && isFeatureEnabled('hr.core');
  const fetchRemoteOaMetrics = useCallback(() => {
    if (!isRemoteApiMode() || !hrEnabled || !user?.id || !hasValidRemoteAuthToken() || isLoginRoute()) {
      oaMetricsAbortRef.current?.abort();
      oaMetricsAbortRef.current = null;
      setRemoteOaMetrics({});
      return;
    }
    oaMetricsAbortRef.current?.abort();
    const controller = new AbortController();
    oaMetricsAbortRef.current = controller;
    void request<Record<string, RemoteEmployeeOaMetric>>('/hr/employees/oa-metrics', {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const data = res.data;
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          setRemoteOaMetrics(data);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setRemoteOaMetrics({});
      })
      .finally(() => {
        if (oaMetricsAbortRef.current === controller) {
          oaMetricsAbortRef.current = null;
        }
      });
  }, [hrEnabled, user?.id]);

  const refreshHrView = useCallback(
    (_view: HrViewKey, force = false) => {
      if (!isRemoteApiMode() || !hrEnabled || !user?.id || !hasValidRemoteAuthToken() || isLoginRoute()) return;
      if (activeSyncAbortRef.current && !force) return;
      activeSyncAbortRef.current?.abort();
      const controller = new AbortController();
      activeSyncAbortRef.current = controller;
      setSyncStatus('loading');
      fetchRemoteOaMetrics();
      void hrApi.bootstrapHrState(undefined, controller.signal, user)
        .then((res) => {
          if (controller.signal.aborted) return;
          if (res.source !== 'remote') throw new Error();
          const { canManageCompensation, currentUserRole, ...snapshot } = res.data;
          setServerCanManageCompensation(canManageCompensation === true);
          setCurrentUserRole(currentUserRole || null);
          setState((prev) => ({ ...prev, ...snapshot }));
          setSyncStatus('ready');
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setState(loadInitialHrState());
          setServerCanManageCompensation(null);
          setDrawerEmpId(null);
          setSyncStatus('error');
        })
        .finally(() => {
          if (activeSyncAbortRef.current === controller) activeSyncAbortRef.current = null;
        });
    },
    [user, hrEnabled, fetchRemoteOaMetrics]
  );

  useEffect(() => {
    if (isRemoteApiMode() && !hrEnabled) {
      setState(loadInitialHrState());
      setServerCanManageCompensation(null);
      setCurrentUserRole(null);
      setDrawerEmpId(null);
      setRemoteOaMetrics({});
      setSyncStatus(editionReady ? 'ready' : 'loading');
      return;
    }
    refreshHrView('employeeArchive');
    return () => {
      activeSyncAbortRef.current?.abort();
      activeSyncAbortRef.current = null;
      oaMetricsAbortRef.current?.abort();
      oaMetricsAbortRef.current = null;
    };
  }, [refreshHrView, hrEnabled, editionReady]);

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
      if (isRemoteApiMode() && idOrName.startsWith('user:')) {
        setDrawerEmpId(idOrName);
        return;
      }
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
      const contributionPoints = emp.contributions
        .filter((r) => r.year === new Date().getFullYear())
        .reduce((s, c) => s + c.points, 0);
      const avgFive = calcAvgCompetency(emp.competencyScores);
      const bonusFromContrib = Math.min(8, Math.round(contributionPoints / 10));
      const competencyComposite = Math.min(99, avgFive + bonusFromContrib);

      const remoteMetric = isRemoteApiMode()
        ? remoteOaMetrics[emp.id] ??
          (emp.username ? remoteOaMetrics[emp.username] : undefined) ??
          remoteOaMetrics[emp.name]
        : undefined;

      if (isRemoteApiMode()) {
        return {
          clientCount: Number(remoteMetric?.clientCount) || 0,
          channelCount: Number(remoteMetric?.channelCount) || 0,
          projectCount: Number(remoteMetric?.projectCount) || 0,
          signedWan: Number((Number(remoteMetric?.signedWan) || 0).toFixed(1)),
          presalesProjects: Number(remoteMetric?.presalesProjects) || 0,
          deliveryCount: Number(remoteMetric?.deliveryCount) || 0,
          ticketCount: Number(remoteMetric?.ticketCount) || 0,
          onsiteDays: Number(remoteMetric?.onsiteDays) || 0,
          contributionPoints,
          competencyComposite,
        };
      }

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
      const onsiteDays = isRemoteApiMode()
        ? state.attendanceList.find((a) => a.empId === emp.id && a.month === getTodayStr().slice(0, 7))?.onsiteDays ?? 0
        : onsiteReports > 0
          ? onsiteReports
          : emp.track === '销售序列'
          ? 11
          : emp.track === '售前方案'
          ? 8
          : emp.track === '交付售后'
          ? 14
          : 3;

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
    [
      remoteOaMetrics,
      customers,
      channels,
      projects,
      salesContracts,
      deliveries,
      tickets400,
      mspTickets,
      dailyReports,
      state.attendanceList,
    ]
  );

  const addEmployee = useCallback(
    async (payload: {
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
    }): Promise<boolean> => {
      const today = getTodayStr();
      const newId = payload.employeeId?.trim() || nextHrUid('emp');
      const codeNum = String(stateRef.current.employees.length + 16).padStart(3, '0');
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
      const draftArchive: HrEmployeeArchive = {
        id: newId,
        empCode: `ZA-${codeNum}`,
        name: payload.name.trim(),
        username: payload.username?.trim() || `user${codeNum}`,
        dept: payload.dept,
        title: payload.title.trim(),
        track: payload.track,
        level: payload.workYears >= 6 ? 'P6' : 'P5',
        status: '试用期',
        joinDate: payload.hireDate || today,
        phone: payload.phone.trim() || '13800138999',
        email: `${payload.username?.trim() || `user${codeNum}`}@zhonganoa.cn`,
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

      const existingIds = new Set(stateRef.current.employees.map((e) => e.id));
      const res = await hrApi.createEmployee(payload, draftArchive, {
        existingEmployeeIds: existingIds,
        isAdmin: Boolean(user?.isAdmin),
      });
      if (res.source === 'fallback') {
        pushToast(`员工建档失败：${res.fallbackReason || '请检查填写信息后重试'}`, 'error');
        return false;
      }

      if (res.source === 'remote') {
        refreshHrView('employeeArchive', true);
        pushToast('员工已建档', 'success');
        return true;
      }
      const archive = res.data;
      const remotePayrollId = res.meta?.payrollId;
      const att: HrAttendanceSummary = {
        empId: archive.id,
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
        id: remotePayrollId || `pay-${Date.now()}`,
        month: '2026-12',
        empId: archive.id,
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
        employees: [archive, ...prev.employees.filter((e) => e.id !== archive.id)],
        attendanceList: [att, ...prev.attendanceList.filter((a) => a.empId !== archive.id)],
        payrollSlips: [slip, ...prev.payrollSlips.filter((p) => p.empId !== archive.id)],
      }));
      pushToast(`已建立 ${archive.name} 的全周期员工档案`, 'success');
      return true;
    },
    [user?.isAdmin, pushToast, refreshHrView]
  );

  const addEmployeeCertificate = useCallback(
    async (empId: string, cert: Omit<EmployeeCertificate, 'id'>): Promise<boolean> => {
      const localItem: EmployeeCertificate = { ...cert, id: nextHrUid('cert') };
      const res = await hrApi.addEmployeeCertificateApi(empId, cert, localItem);
      if (res.source === 'fallback') {
        pushToast(`归档证书失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      const savedItem = res.data;
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === empId ? { ...e, certificates: [savedItem, ...e.certificates] } : e
        ),
      }));
      pushToast(`已归档证书：${savedItem.name}`, 'success');
      return true;
    },
    [pushToast]
  );

  const renewEmployeeCertificate = useCallback(
    async (empId: string, certId: string, nextExpireDate: string): Promise<boolean> => {
      const res = await hrApi.renewEmployeeCertificateApi(empId, certId, nextExpireDate);
      if (res.source === 'fallback') {
        pushToast(`证书续期失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      const savedExpire = res.data.expireDate;
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === empId
            ? {
                ...e,
                certificates: e.certificates.map((c) =>
                  c.id === certId ? { ...c, expireDate: savedExpire } : c
                ),
              }
            : e
        ),
      }));
      pushToast(`证书有效期已更新至 ${savedExpire}`, 'success');
      return true;
    },
    [pushToast]
  );

  const applyLifecycleEvent = useCallback(
    async (
      empId: string,
      action: '试用转正' | '晋升调级' | '离职归档',
      detail: string,
      nextTitle?: string
    ): Promise<boolean> => {
      const res = await hrApi.applyLifecycleEventApi(empId, action, detail, nextTitle);
      if (res.source === 'fallback') {
        pushToast(`${action}保存失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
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
      pushToast(`已记录${action}并更新档案轨迹`, 'success');
      return true;
    },
    [pushToast]
  );

  const offboardEmployeeWithHandover = useCallback(
    async (payload: {
      empId: string;
      detail: string;
      successorId?: string;
      successorName?: string;
      customerIds?: string[];
      syncActiveProjects?: boolean;
    }): Promise<boolean> => {
      const res = await hrApi.offboardWithHandoverApi(payload);
      if (res.source === 'fallback') {
        pushToast(`离职交接归档失败：${res.fallbackReason || '请确认已选择在职销售接棒人'}`, 'error');
        return false;
      }
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === payload.empId
            ? {
                ...e,
                status: '已离职',
                leaveDate: today,
                leaveReason: payload.detail,
                developmentAction: '离职人才库留底',
                milestones: [
                  ...e.milestones,
                  {
                    id: nextHrUid('ms'),
                    date: today,
                    event: '离职归档',
                    detail: payload.detail,
                  },
                ],
              }
            : e
        ),
      }));
      pushToast('已完成离职归档与客户项目接棒交接', 'success');
      return true;
    },
    [pushToast]
  );

  const addCandidate = useCallback(
    async (payload: {
      resumeSummary?: string;
      phone?: string;
      major?: string;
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
    }): Promise<boolean> => {
      const moldKey: PortraitTrackKey =
        payload.track === '商务职能' ? '销售序列' : payload.track;
      const bench = stateRef.current.portraitMolds[moldKey].benchmarkScores;
      const boost = payload.vendorCerts.length >= 2 ? 2 : -4;
      const localCand: HrCandidateRecord = {
        id: nextHrUid('cand'),
        code: `ZP-202612-${String(stateRef.current.candidates.length + 6).padStart(2, '0')}`,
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
      const res = await hrApi.createCandidateApi(payload, localCand);
      if (res.source === 'fallback') {
        pushToast(`录入候选人失败：${res.fallbackReason || '请检查部门与岗位信息后重试'}`, 'error');
        return false;
      }
      const savedCand = res.data;
      setState((prev) => ({ ...prev, candidates: [savedCand, ...prev.candidates] }));
      pushToast(`候选人 ${savedCand.name} 已录入并完成画像匹配`, 'success');
      return true;
    },
    [pushToast]
  );

  const updateCandidateInterview = useCallback(
    async (
      candId: string,
      patch: {
        candScores?: CompetencyFiveScores;
        interviewNote?: string;
        interviewer?: string;
        advanceStage?: boolean;
      }
    ): Promise<boolean> => {
      const target = stateRef.current.candidates.find((c) => c.id === candId);
      if (!target) return false;
      const idx = CANDIDATE_STAGE_FLOW.indexOf(target.stage);
      const nextStage: HrCandidateStage =
        patch.advanceStage && target.stage !== 'Offer待入职' && target.stage !== '已入职'
          ? CANDIDATE_STAGE_FLOW[Math.min(idx + 1, CANDIDATE_STAGE_FLOW.length - 2)]
          : target.stage;

      const res = await hrApi.updateCandidateInterviewApi(candId, patch, nextStage);
      if (res.source === 'fallback') {
        pushToast(`更新面试评估失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }

      const nextStageLabel = patch.advanceStage && nextStage !== target.stage ? nextStage : '';
      setState((prev) => ({
        ...prev,
        candidates: prev.candidates.map((c) => {
          if (c.id !== candId) return c;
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
      pushToast(
        nextStageLabel
          ? `已保存面试评估并推进至「${nextStageLabel}」`
          : '候选人面试评估与画像评分已更新',
        'success'
      );
      return true;
    },
    [pushToast]
  );

  const advanceCandidateStage = useCallback(
    async (candId: string): Promise<boolean> => {
      const target = stateRef.current.candidates.find((c) => c.id === candId);
      if (!target || target.stage === '已入职') return false;
      const idx = CANDIDATE_STAGE_FLOW.indexOf(target.stage);
      const nextStage = CANDIDATE_STAGE_FLOW[Math.min(idx + 1, CANDIDATE_STAGE_FLOW.length - 2)];
      const res = await hrApi.advanceCandidateStageApi(candId, nextStage);
      if (res.source === 'fallback') {
        pushToast(`推进候选人阶段失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      setState((prev) => ({
        ...prev,
        candidates: prev.candidates.map((c) =>
          c.id === candId ? { ...c, stage: nextStage, updatedAt: getTodayStr() } : c
        ),
      }));
      pushToast(`候选人已推进至「${nextStage}」`, 'success');
      return true;
    },
    [pushToast]
  );

  const onboardCandidate = useCallback(
    async (candId: string, salary?: number): Promise<string | null> => {
      const cand = stateRef.current.candidates.find((c) => c.id === candId);
      if (!cand || cand.stage === '已入职') return null;

      const today = getTodayStr();
      const newId = nextHrUid('emp');
      const codeNum = String(stateRef.current.employees.length + 16).padStart(3, '0');
      const parsedK = parseInt(cand.expectedSalaryK, 10);
      if (isRemoteApiMode() && (salary == null || !Number.isFinite(salary) || salary < 0)) {
        pushToast('请确认录用月薪', 'error');
        return null;
      }
      const baseSalary = salary ?? (Number.isFinite(parsedK) && parsedK > 0 ? parsedK * 1000 : 18000);
      const uniqueUsername = `emp_${Date.now().toString(36)}_${codeNum}`;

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

      const draftEmp: HrEmployeeArchive = {
        id: newId,
        empCode: `ZA-${codeNum}`,
        name: cand.name,
        username: uniqueUsername,
        dept: cand.dept,
        title: cand.applyTitle,
        track: cand.track,
        level: 'P6',
        status: '试用期',
        joinDate: today,
        phone: '13823109928',
        email: `${uniqueUsername}@zhonganoa.cn`,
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

      const res = await hrApi.onboardCandidateApi(candId, draftEmp);
      if (res.source === 'fallback') {
        pushToast(`办理入职失败：${res.fallbackReason || '请确认候选人处于 Offer 阶段后重试'}`, 'error');
        return null;
      }

      const newEmp = res.data.employee;
      if (res.source === 'remote') {
        refreshHrView('employeeArchive', true);
        pushToast('已办理入职', 'success');
        return newEmp.id;
      }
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
            empId: newEmp.id,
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
            empId: newEmp.id,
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
      pushToast(`${cand.name} 已办理入职并生成员工全周期档案（${newEmp.empCode}）`, 'success');
      return newEmp.id;
    },
    [pushToast, refreshHrView]
  );

  const submitLeaveRequest = useCallback(
    async (
      payload: Omit<HrLeaveRequest, 'id' | 'code' | 'status'> & { employeeId?: string }
    ): Promise<boolean> => {
      const matchedEmp =
        (payload.employeeId &&
          stateRef.current.employees.find((e) => e.id === payload.employeeId)) ||
        stateRef.current.employees.find(
          (e) =>
            (user?.id && e.id === user.id) ||
            (user?.username &&
              (e.username.toLowerCase() === user.username.toLowerCase() ||
                e.id.toLowerCase() === `user:${user.username.toLowerCase()}`)) ||
            e.name === payload.empName
        );
      const resolvedEmpId =
        payload.employeeId?.trim() ||
        matchedEmp?.id ||
        user?.id ||
        (user?.username ? `user:${user.username.trim().toLowerCase()}` : '');

      const localReq: HrLeaveRequest = {
        empName: payload.empName,
        dept: payload.dept,
        type: payload.type,
        startDate: payload.startDate,
        endDate: payload.endDate,
        days: payload.days,
        reason: payload.reason,
        approver: payload.approver,
        id: nextHrUid('lv'),
        code: `JQ-202612-${String(stateRef.current.leaveRequests.length + 19).padStart(3, '0')}`,
        status: '待处理',
      };
      const res = await hrApi.submitLeaveRequestApi(
        { ...payload, employeeId: resolvedEmpId },
        localReq
      );
      if (res.source === 'fallback') {
        pushToast(`提交假勤失败：${res.fallbackReason || '请检查日期与事由后重试'}`, 'error');
        return false;
      }
      const savedReq = res.data;
      setState((prev) => ({ ...prev, leaveRequests: [savedReq, ...prev.leaveRequests] }));
      pushToast('假勤申请已提交', 'success');
      return true;
    },
    [user?.id, user?.username, pushToast]
  );

  const decideLeaveRequest = useCallback(
    async (id: string, decision: '已通过' | '驳回'): Promise<boolean> => {
      const res = await hrApi.decideLeaveRequestApi(id, decision);
      if (res.source === 'fallback') {
        pushToast(`假勤审批失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      setState((prev) => ({
        ...prev,
        leaveRequests: prev.leaveRequests.map((r) =>
          r.id === id ? { ...r, status: decision } : r
        ),
      }));
      pushToast(`假勤单已${decision}`, decision === '已通过' ? 'success' : 'warning');
      return true;
    },
    [pushToast]
  );

  const releaseAllPendingPayrolls = useCallback(async (): Promise<boolean> => {
    if (!canViewAllSalaries) {
      pushToast('仅人事或财务管理员可执行批量发薪', 'warning');
      return false;
    }
    try {
      const month = stateRef.current.payrollSlips.filter((p) => p.status === '待发放')
        .map((p) => p.month).sort().pop();
      if (!month) return false;
      const res = await hrApi.releaseAllPayrollsApi(user, month);
      if (res.source === 'fallback') {
        pushToast(`批量发薪失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      if (res.source === 'remote') {
        refreshHrView('compensation', true);
        if (!res.data.releasedCount) {
          pushToast('暂无待发工资条', 'info');
          return false;
        }
        pushToast(`已发放 ${res.data.releasedCount} 份工资条`, 'success');
        return true;
      }
      setState((prev) => ({
        ...prev,
        payrollSlips: prev.payrollSlips.map((p) => ({ ...p, status: '已发放' })),
      }));
      pushToast('本月待发工资条已全部确认发放', 'success');
      return true;
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '批量发薪失败', 'error');
      return false;
    }
  }, [canViewAllSalaries, user, pushToast, refreshHrView]);

  const releaseSinglePayroll = useCallback(
    async (slipId: string): Promise<boolean> => {
      if (!canViewAllSalaries) {
        pushToast('仅人事或财务管理员可确认发放工资条', 'warning');
        return false;
      }
      const targetSlip = stateRef.current.payrollSlips.find((p) => p.id === slipId);
      try {
        const res = await hrApi.releaseSinglePayrollApi(user, slipId);
        if (res.source === 'fallback') {
          pushToast(`发放工资条失败：${res.fallbackReason || '请稍后重试'}`, 'error');
          return false;
        }
        setState((prev) => ({
          ...prev,
          payrollSlips: prev.payrollSlips.map((p) =>
            p.id === slipId ? { ...p, status: '已发放' } : p
          ),
        }));
        if (targetSlip?.empName) {
          pushToast(`已向 ${targetSlip.empName} 发放本月电子工资条`, 'success');
        }
        return true;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '发放工资条失败', 'error');
        return false;
      }
    },
    [canViewAllSalaries, user, pushToast]
  );

  const recordSalaryOrHonor = useCallback(
    async (payload: {
      empId: string;
      changeType: '年度调薪' | '晋升调薪' | '荣誉表彰';
      afterSalary?: number;
      honorTitle?: string;
      reason: string;
    }): Promise<boolean> => {
      if (!canViewAllSalaries) {
        pushToast('仅人事或财务管理员可登记调薪变动', 'warning');
        return false;
      }
      const emp = stateRef.current.employees.find((e) => e.id === payload.empId);
      if (!emp) return false;
      const today = getTodayStr();
      const before = emp.baseMonthlySalary;
      const after =
        payload.changeType !== '荣誉表彰' && payload.afterSalary && payload.afterSalary > 0
          ? payload.afterSalary
          : before;
      const raisePct = before > 0 ? Number((((after - before) / before) * 100).toFixed(1)) : 0;

      const localLog: HrSalaryHonorLog = {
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

      try {
        const res = await hrApi.recordSalaryOrHonorApi(user, payload, localLog);
        if (res.source === 'fallback') {
          pushToast(`登记${payload.changeType}失败：${res.fallbackReason || '请稍后重试'}`, 'error');
          return false;
        }
        if (res.source === 'remote') {
          refreshHrView('compensation', true);
          pushToast('变动已登记', 'success');
          return true;
        }
        const logItem = res.data;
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
        pushToast(`已登记 ${emp.name} 的${payload.changeType}并记入个人成长档案`, 'success');
        return true;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : `登记${payload.changeType}失败`, 'error');
        return false;
      }
    },
    [canViewAllSalaries, user, pushToast, refreshHrView]
  );

  const calibrateEmployeePerf = useCallback(
    async (
      empId: string,
      grade: HrPerformanceGrade,
      score: number,
      note: string
    ): Promise<boolean> => {
      const year = new Date().getFullYear();
      const res = await hrApi.calibratePerformanceApi(empId, grade, score, note, year);
      if (res.source === 'fallback') {
        pushToast(`绩效校准保存失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) => {
          if (e.id !== empId) return e;
          const nextAnnual = e.annualRecords.some((r) => r.year === year)
            ? e.annualRecords.map((r) =>
                r.year === year
                  ? { ...r, hasPerformance: true, perfGrade: grade, perfScore: score, summary: note || r.summary }
                  : r
              )
            : [
                ...e.annualRecords,
                {
                  year,
                  hasSalaryChange: false,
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
            hasPerformance: true,
            currentPerfGrade: grade,
            currentPerfScore: score,
            evaluatorNote: note || e.evaluatorNote,
            annualRecords: nextAnnual,
          };
        }),
      }));
      pushToast('绩效核定结果已更新并联动人才九宫格', 'success');
      return true;
    },
    [pushToast]
  );

  const archiveCyclePerfToFiles = useCallback(async (): Promise<boolean> => {
    const res = await hrApi.archiveCyclePerformanceApi(new Date().getFullYear());
    if (res.source === 'fallback') {
      pushToast(`归档绩效失败：${res.fallbackReason || '请稍后重试'}`, 'error');
      return false;
    }
    pushToast('已归档本年度已核定绩效', 'success');
    return true;
  }, [pushToast]);

  const saveCompetencyAssessment = useCallback(
    async (
      empId: string,
      scores: CompetencyFiveScores,
      note: string,
      developmentAction: HrEmployeeArchive['developmentAction']
    ): Promise<boolean> => {
      const res = await hrApi.saveCompetencyAssessmentApi(empId, scores, note, developmentAction);
      if (res.source === 'fallback') {
        pushToast(`能力评估保存失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === empId
            ? {
                ...e,
                hasCompetency: true,
                competencyScores: { ...scores },
                evaluatorNote: note,
                developmentAction,
              }
            : e
        ),
      }));
      pushToast('年度能力评估已保存，九宫格与人才画像已刷新', 'success');
      return true;
    },
    [pushToast]
  );

  const addContributionItem = useCallback(
    async (
      empId: string,
      item: { dimension: string; title: string; metricText: string; points: number },
      autoKeyToDismiss?: string
    ): Promise<boolean> => {
      const localRec: ContributionRecord = {
        id: nextHrUid('ct'),
        year: 2026,
        dimension: item.dimension,
        title: item.title.trim(),
        metricText: item.metricText.trim(),
        points: item.points,
        verifiedBy: user?.name || '向望俊',
        date: getTodayStr(),
      };
      const res = await hrApi.addContributionApi(empId, item, localRec, autoKeyToDismiss);
      if (res.source === 'fallback') {
        pushToast(`登记贡献失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      const savedRec = res.data;
      setState((prev) => ({
        ...prev,
        dismissedContribKeys: autoKeyToDismiss
          ? Array.from(new Set([...(prev.dismissedContribKeys || []), autoKeyToDismiss]))
          : prev.dismissedContribKeys,
        employees: prev.employees.map((e) =>
          e.id === empId ? { ...e, contributions: [savedRec, ...e.contributions] } : e
        ),
      }));
      pushToast(`已核验入账（+${item.points} 贡献值）`, 'success');
      return true;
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
    async (empId: string, plan: EmployeeIdpPlan): Promise<boolean> => {
      const res = await hrApi.saveEmployeeIdpApi(empId, plan);
      if (res.source === 'fallback') {
        pushToast(`保存个人 IDP 失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      const savedPlan = res.data;
      setState((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === empId ? { ...e, idpPlan: savedPlan } : e
        ),
      }));
      pushToast('个人培养与导师带教方案已写入员工档案', 'success');
      return true;
    },
    [pushToast]
  );

  const [suggestions, setSuggestions] = useState<DiscoveredContributionSuggestion[]>([]);
  const canDiscover = canViewAllSalaries && isFeatureEnabled('hr.talent') && syncStatus === 'ready';
  useEffect(() => {
    if (isRemoteApiMode() && !canDiscover) {
      setSuggestions([]);
      return;
    }
    let active = true;
    void hrApi.discoverContributionsAi({
      employees: state.employees, customers, channels, projects, salesContracts, deliveries,
      getLiveOaMetrics, dismissedKeys: state.dismissedContribKeys || [],
    }).then((res) => {
      if (active) setSuggestions(res.source === 'fallback' ? [] : res.data.result);
    });
    return () => { active = false; };
  }, [canDiscover, state.employees, state.dismissedContribKeys, customers, channels, projects,
      salesContracts, deliveries, getLiveOaMetrics]);
  const discoveredContribs = useMemo(
    () => suggestions.filter((item) => !state.dismissedContribKeys?.includes(item.key)),
    [suggestions, state.dismissedContribKeys]
  );

  const updatePortraitMold = useCallback(
    async (track: PortraitTrackKey, patch: Partial<HrRolePortraitMold>): Promise<boolean> => {
      const currentMold = stateRef.current.portraitMolds[track];
      const res = await hrApi.updatePortraitMoldApi(track, patch, currentMold);
      if (res.source === 'fallback') {
        pushToast(`保存画像模具失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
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
      pushToast(`${track}标杆人才画像模具已保存`, 'success');
      return true;
    },
    [pushToast]
  );

  const syncMoldToRecruitment = useCallback(
    async (track: PortraitTrackKey): Promise<boolean> => {
      const currentMold = stateRef.current.portraitMolds[track];
      const res = await hrApi.syncMoldToRecruitmentApi(track, currentMold);
      if (res.source === 'fallback') {
        pushToast(`同步画像模具失败：${res.fallbackReason || '请稍后重试'}`, 'error');
        return false;
      }
      setState((prev) => ({
        ...prev,
        recruitmentMolds: { ...(prev.recruitmentMolds || prev.portraitMolds), [track]: currentMold },
        portraitMolds: {
          ...prev.portraitMolds,
          [track]: {
            ...prev.portraitMolds[track],
            updatedAt: getTodayStr(),
          },
        },
      }));
      pushToast(`已将「${track}」标杆画像同步至招聘选才标准`, 'success');
      return true;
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
      syncStatus,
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
      syncStatus,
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
