import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Briefcase,
  Building2,
  CalendarCheck2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock3,
  Code2,
  Compass,
  Download,
  Eye,
  EyeOff,
  FileBadge2,
  GraduationCap,
  Lock,
  MapPin,
  Plus,
  Printer,
  Receipt,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserPlus,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  DuoExportDocIcon,
  DuoPaperJetIcon,
  DuoPlusStarIcon,
} from '@/components/common/ArtisanIcons';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { Employee360Drawer } from '@/components/hr/Employee360Drawer';
import {
  CandidateInterviewDrawer,
  OrgCredentialAndRetentionDrawer,
  ResumeSmartParseBox,
  TalentRoiAnalyticsDrawer,
  TeamMeritMatrixDrawer,
} from '@/components/hr/HrAiCopilotDrawers';
import { DeptPayrollStackedChart } from '@/components/hr/HrAdvancedCharts';
import {
  HR_DRAWER_BODY_CLS,
  HR_HSCROLL_TABS_CLS,
  HR_METRIC_BAND_4_CLS,
  HR_PILL_INLINE_CLS,
  HrCardMetricStrip,
  HrCollapsiblePanel,
  HrFilterToggleButton,
  HrHScrollFade,
  HrMobileAnalyticsToggle,
  HrMobileCard,
  HrMobileEmptyCard,
  HrMobilePager,
} from '@/components/hr/HrMobileKit';
import {
  OrgArchiveTreeView,
  RecruitmentKanbanBoard,
  VendorCertMatrixView,
} from '@/components/hr/HrVisualMatrices';
import { RecruitStageTrack, TrackLevelChip } from '@/components/hr/HrVizWidgets';
import { useViewport } from '@/hooks/useViewport';
import { BenchmarkRankChart } from '@/components/ui/BenchmarkRankChart';
import {
  BulletBar,
  CategoryBar,
  RingGauge,
  Sparkline,
  TrackerStrip,
  type TrackerItem,
} from '@/components/ui/DataVizKit';
import {
  ChoiceCardGroup,
  FormField,
  LivePreviewStrip,
  QuickPresetChips,
  StepperNumberInput,
  VendorPickerGrid,
} from '@/components/ui/OverlayFormKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  AmountCell,
  CodeChip,
  DensityToggle,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  rowPadY,
  type SortState,
  type TableDensity,
} from '@/components/ui/TableKit';
import { calcPortraitMatchScore } from '@/mock/hrSeedData';
import {
  hrApi,
  maskSalaryDisplay,
  type OrgAccountOption,
} from '@/services/api/hr.api';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { request } from '@/services/http';
import type {
  HrRuleSet,
  WorkCalendarDay,
  WorkCalendarPayload,
} from '@/components/admin/rules/WorkCalendarRulesTab';
import { getTodayStr } from '@/utils/date';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import type {
  CompetencyFiveScores,
  HrAttendanceSummary,
  HrCandidateStage,
  HrLeaveRequest,
  HrPayrollSlip,
  HrRoleTrack,
  PortraitTrackKey,
} from '@/types/hr';
import { exportSafeCsv } from '@/utils/exportCsv';
import {
  auditOrgCredentials,
  computeRetentionAndMeritPlan,
  evaluateLeaveConflictAndLoad,
} from '@/utils/hrAiEngine';

const TRACK_OPTIONS: HrRoleTrack[] = ['销售序列', '售前方案', '交付售后', '技术开发', '商务职能'];
const DEPT_OPTIONS = [
  '销售一部（政企与制造）',
  '销售二部（金融与大客户）',
  '技术售前与解决方案部',
  '交付工程与售后服务中心',
  '商务与供应链部',
  '总经办 / 战略运营中心',
];
const VENDOR_CERT_CHOICES = ['华为', '深信服', 'IP-guard', '腾讯云', '阿里云', '安恒', '天融信', '长亭', '华三'];

/* ============================================================================
 * 1. 组织人事系统 —— 员工全周期档案（入职至离职留底 · 简历 · 证书 · 历年薪绩荣誉）
 * ========================================================================== */
export const EmployeeArchivePage: React.FC = () => {
  const { isMobile } = useViewport();
  const { user, pushToast, hasPermission } = useOAStore();
  const {
    employees,
    portraitMolds,
    canViewSalaryOf,
    openEmployee360,
    getLiveOaMetrics,
    addEmployee,
    refreshHrView,
  } = useHRStore();

  useEffect(() => {
    refreshHrView('employeeArchive');
  }, [refreshHrView]);

  const [statusFilter, setStatusFilter] = useState<'active' | 'probation' | 'resigned' | 'all'>('all');
  const [empViewMode, setEmpViewMode] = useState<'table' | 'org' | 'certs'>('table');
  const [trackFilter, setTrackFilter] = useState<string>('全部序列');
  const [keyword, setKeyword] = useState('');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [newOpen, setNewOpen] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [fEmployeeId, setFEmployeeId] = useState('');
  const [unarchivedAccounts, setUnarchivedAccounts] = useState<OrgAccountOption[]>([]);
  const [creatingEmp, setCreatingEmp] = useState(false);
  const [fName, setFName] = useState('');
  const [fDept, setFDept] = useState(DEPT_OPTIONS[0]);
  const [fTitle, setFTitle] = useState('高级客户经理');
  const [fTrack, setFTrack] = useState<HrRoleTrack>('销售序列');
  const [fEdu, setFEdu] = useState<'硕士' | '本科' | '大专'>('本科');
  const [fSchool, setFSchool] = useState('');
  const [fMajor, setFMajor] = useState('');
  const [fYears, setFYears] = useState(4);
  const [fPhone, setFPhone] = useState('');
  const [fSalary, setFSalary] = useState(16000);
  const [fLastCo, setFLastCo] = useState('');
  const [fResumeSummary, setFResumeSummary] = useState('');
  const [fVendors, setFVendors] = useState<string[]>([]);
  const [fParsedScores, setFParsedScores] = useState<CompetencyFiveScores | undefined>(undefined);
  const [certWarnDays, setCertWarnDays] = useState<number>(120);
  const [certCriticalDays, setCertCriticalDays] = useState<number>(30);
  const [probationMonthsDefault, setProbationMonthsDefault] = useState<number>(3);

  useEffect(() => {
    let active = true;
    const applyRules = (parsed: Partial<HrRuleSet>) => {
      if (!active) return;
      if (Number.isFinite(Number(parsed.certExpiryWarnDays))) {
        setCertWarnDays(Math.max(7, Number(parsed.certExpiryWarnDays)));
      }
      if (Number.isFinite(Number(parsed.certExpiryCriticalDays))) {
        setCertCriticalDays(Math.max(3, Number(parsed.certExpiryCriticalDays)));
      }
      if (Number.isFinite(Number(parsed.probationMonthsDefault))) {
        setProbationMonthsDefault(Math.max(1, Math.min(12, Number(parsed.probationMonthsDefault))));
      }
    };
    const loadHrCertRules = async () => {
      if (!isRemoteApiMode()) {
        try {
          const raw = localStorage.getItem('zhonganoa_hr_rules_v1');
          if (raw) applyRules(JSON.parse(raw) as Partial<HrRuleSet>);
        } catch {
          // 忽略本地异常
        }
        return;
      }
      try {
        const res = await request<Partial<HrRuleSet>>('/rules/public/hr');
        if (res.data) applyRules(res.data);
      } catch {
        // 保持默认规则
      }
    };
    void loadHrCertRules();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!newOpen || !user?.isAdmin) return;
    let active = true;
    const existingIds = new Set(employees.map((e) => e.id));
    void hrApi.listOrgUnarchivedUsers(existingIds).then((list) => {
      if (active) setUnarchivedAccounts(list);
    });
    return () => {
      active = false;
    };
  }, [newOpen, user?.isAdmin, employees]);

  const { inspectAlertCount, criticalCertCount } = useMemo(() => {
    const todayMs = new Date(`${getTodayStr()}T00:00:00`).getTime();
    let warn = 0;
    let critical = 0;
    employees.forEach((emp) => {
      if (emp.status === '已离职') return;
      emp.certificates.forEach((cert) => {
        if (!cert.expireDate) return;
        const expMs = new Date(`${cert.expireDate.slice(0, 10)}T00:00:00`).getTime();
        if (Number.isNaN(expMs)) return;
        const daysLeft = Math.ceil((expMs - todayMs) / 86_400_000);
        if (daysLeft <= certWarnDays) warn += 1;
        if (daysLeft <= certCriticalDays) critical += 1;
      });
    });
    return { inspectAlertCount: warn, criticalCertCount: critical };
  }, [employees, certWarnDays, certCriticalDays]);

  const getProbationDueLabel = (joinDate: string): { label: string; urgent: boolean } | null => {
    const start = new Date(`${joinDate.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(start.getTime())) return null;
    const due = new Date(start);
    due.setMonth(due.getMonth() + probationMonthsDefault);
    const todayMs = new Date(`${getTodayStr()}T00:00:00`).getTime();
    const diffDays = Math.ceil((due.getTime() - todayMs) / 86_400_000);
    if (diffDays <= 0) return { label: '已到期转正', urgent: true };
    if (diffDays <= 30) return { label: `剩 ${diffDays} 天转正`, urgent: true };
    return { label: `预计 ${due.toLocaleDateString('sv-SE').slice(5)} 转正`, urgent: false };
  };

  const stats = useMemo(() => {
    const onJob = employees.filter((e) => e.status !== '已离职');
    const resigned = employees.filter((e) => e.status === '已离职').length;
    const vendorCertTotal = employees.reduce(
      (s, e) => s + e.certificates.filter((c) => c.category === '原厂认证').length,
      0
    );
    const certCovered = onJob.filter((e) =>
      e.certificates.some((c) => c.category === '原厂认证' || c.category === '行业资质')
    ).length;
    const honorsThisYear = employees.reduce((s, e) => {
      const annual = e.annualRecords.find((r) => r.year === new Date().getFullYear());
      return s + (annual?.honors.length ?? 0);
    }, 0);
    const rated = onJob.filter((e) => e.hasPerformance !== false);
    const avgPerf = rated.length
      ? (rated.reduce((s, e) => s + e.currentPerfScore, 0) / rated.length).toFixed(1)
      : '—';
    return {
      onJobCount: onJob.length,
      resigned,
      vendorCertTotal,
      certCoverPct: Math.round((certCovered / Math.max(1, onJob.length)) * 100),
      honorsThisYear,
      avgPerf,
    };
  }, [employees]);

  const trackSegments = useMemo(
    () => [
      { label: '销售序列', value: employees.filter((e) => e.track === '销售序列').length, color: '#2356D8' },
      { label: '售前方案', value: employees.filter((e) => e.track === '售前方案').length, color: '#4338CA' },
      { label: '交付售后', value: employees.filter((e) => e.track === '交付售后').length, color: '#0E7490' },
      { label: '技术开发', value: employees.filter((e) => e.track === '技术开发').length, color: '#0F8A5F' },
      { label: '商务职能', value: employees.filter((e) => e.track === '商务职能').length, color: '#D97706' },
    ],
    [employees]
  );

  const filtered = useMemo(() => {
    const list = employees.filter((e) => {
      if (statusFilter === 'active' && e.status !== '在职') return false;
      if (statusFilter === 'probation' && e.status !== '试用期') return false;
      if (statusFilter === 'resigned' && e.status !== '已离职') return false;
      if (trackFilter !== '全部序列' && e.track !== trackFilter) return false;
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        const certHit = e.certificates.some(
          (c) => c.name.toLowerCase().includes(kw) || (c.vendor && c.vendor.toLowerCase().includes(kw))
        );
        return (
          e.name.toLowerCase().includes(kw) ||
          e.empCode.toLowerCase().includes(kw) ||
          e.dept.toLowerCase().includes(kw) ||
          e.title.toLowerCase().includes(kw) ||
          e.school.toLowerCase().includes(kw) ||
          certHit
        );
      }
      return true;
    });

    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      let av: number | string = '';
      let bv: number | string = '';
      if (key === 'empCode') {
        av = a.empCode;
        bv = b.empCode;
      } else if (key === 'workYears') {
        av = a.workYears;
        bv = b.workYears;
      } else if (key === 'perf') {
        av = a.currentPerfScore;
        bv = b.currentPerfScore;
      } else if (key === 'competency') {
        av = getLiveOaMetrics(a).competencyComposite;
        bv = getLiveOaMetrics(b).competencyComposite;
      }
      if (typeof av === 'number' && typeof bv === 'number') {
        return dir === 'asc' ? av - bv : bv - av;
      }
      return dir === 'asc'
        ? String(av).localeCompare(String(bv), 'zh-CN')
        : String(bv).localeCompare(String(av), 'zh-CN');
    });
  }, [employees, statusFilter, trackFilter, keyword, sortState, getLiveOaMetrics]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );
  const cellPy = rowPadY(density);

  const handleCreate = async () => {
    if (!fName.trim() || !fTitle.trim() || creatingEmp) return;
    setCreatingEmp(true);
    try {
      const selectedAcc = unarchivedAccounts.find((a) => a.id === fEmployeeId);
      const ok = await addEmployee({
        employeeId: selectedAcc?.id || fEmployeeId || undefined,
        deptId: selectedAcc?.deptId || undefined,
        username: selectedAcc?.username || undefined,
        name: fName,
        dept: fDept,
        title: fTitle,
        track: fTrack,
        education: fEdu,
        school: fSchool,
        major: fMajor,
        workYears: fYears,
        phone: fPhone,
        baseMonthlySalary: fSalary,
        previousCompany: fLastCo || undefined,
        resumeSummary: fResumeSummary || undefined,
        vendorCerts: fVendors.length > 0 ? fVendors : undefined,
        competencyScores: fParsedScores,
      });
      if (!ok) return;
      setFEmployeeId('');
      setFName('');
      setFSchool('');
      setFMajor('');
      setFPhone('');
      setFLastCo('');
      setFResumeSummary('');
      setFVendors([]);
      setFParsedScores(undefined);
      setNewOpen(false);
    } catch {
      pushToast('员工建档失败，请重试', 'error');
    } finally {
      setCreatingEmp(false);
    }
  };

  const mobileEmpActiveFilters = (trackFilter !== '全部序列' ? 1 : 0);

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 (<768px) */}
      <FilterToolbar className="md:hidden !px-3 !py-2.5">
        <div className="flex items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={(v) => {
              setKeyword(v);
              setPage(1);
            }}
            placeholder="搜索姓名、工号、认证"
            widthClass="w-full"
            className="min-w-0 flex-1"
          />
          <HrFilterToggleButton
            open={mobileFilterOpen}
            onClick={() => setMobileFilterOpen((v) => !v)}
            activeCount={mobileEmpActiveFilters}
            alertDot={inspectAlertCount > 0}
          />
          <button
            type="button"
            onClick={() => setNewOpen(true)}
            className="oa-btn-create h-9 shrink-0 whitespace-nowrap text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            建档
          </button>
        </div>

        <HrCollapsiblePanel open={mobileFilterOpen}>
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <select
                value={trackFilter}
                onChange={(e) => {
                  setTrackFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="按岗位序列筛选"
                className="h-9 flex-1 rounded-lg border border-[#D8E0EB] bg-[#F8FAFC] px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white"
              >
                <option value="全部序列">全部岗位序列</option>
                {TRACK_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setMobileFilterOpen(false);
                  setInspectOpen(true);
                }}
                className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs"
              >
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                <span>资质巡检</span>
                {inspectAlertCount > 0 && (
                  <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-[#B45309] tabular-nums">
                    {inspectAlertCount}
                  </span>
                )}
              </button>
              {hasPermission('data:export') && (
                <button
                  type="button"
                  onClick={() => {
                    exportSafeCsv(
                      '员工全周期档案名册',
                      ['工号', '姓名', '部门', '岗位序列', '职位', '职级', '学历', '院校', '工作年限', '入职日期', '绩效等级', '综合能力分', '状态'],
                      filtered.map((e) => [
                        e.empCode,
                        e.name,
                        e.dept,
                        e.track,
                        e.title,
                        e.level,
                        e.education,
                        e.school,
                        e.workYears,
                        e.joinDate,
                        e.currentPerfGrade,
                        getLiveOaMetrics(e).competencyComposite,
                        e.status,
                      ])
                    );
                    pushToast(`已导出 ${filtered.length} 份员工档案名册（CSV）`, 'success');
                  }}
                  className="oa-btn-export h-9 shrink-0 px-2.5 text-xs"
                >
                  <DuoExportDocIcon className="h-3.5 w-3.5 shrink-0" />
                  导出
                </button>
              )}
            </div>
            <SegmentedTabs
              layoutId="hr-emp-view-mode-mobile"
              value={empViewMode}
              onChange={(v) => setEmpViewMode(v as typeof empViewMode)}
              className={`w-full ${HR_HSCROLL_TABS_CLS}`}
              options={[
                { value: 'table', label: '员工名册' },
                { value: 'org', label: '组织架构树' },
                { value: 'certs', label: '原厂资质矩阵' },
              ]}
            />
          </div>
        </HrCollapsiblePanel>

        <div className="mt-2 flex items-center justify-between gap-2">
          <HrHScrollFade className="min-w-0 flex-1">
            <SegmentedTabs
              layoutId="hr-emp-status-tabs-mobile"
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v as typeof statusFilter);
                setPage(1);
              }}
              className={`w-full ${HR_HSCROLL_TABS_CLS}`}
              options={[
                { value: 'all', label: '全部', count: employees.length },
                { value: 'active', label: '在职', count: employees.filter((e) => e.status === '在职').length },
                { value: 'probation', label: '试用', count: employees.filter((e) => e.status === '试用期').length },
                { value: 'resigned', label: '离职', count: stats.resigned },
              ]}
            />
          </HrHScrollFade>
          <button
            type="button"
            onClick={() =>
              setEmpViewMode((prev) =>
                prev === 'table' ? 'org' : prev === 'org' ? 'certs' : 'table'
              )
            }
            className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[#D2DCE9] bg-[#F8FAFC] px-2 text-[11px] font-semibold text-[#1D46B8]"
          >
            {empViewMode === 'table' ? '名册' : empViewMode === 'org' ? '组织树' : '资质'}
          </button>
        </div>
      </FilterToolbar>

      {/* 平板与桌面单行工具条 (>=768px) */}
      <FilterToolbar className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="hr-emp-status-tabs"
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v as typeof statusFilter);
              setPage(1);
            }}
            options={[
              { value: 'all', label: '全部', count: employees.length },
              { value: 'active', label: '在职', count: employees.filter((e) => e.status === '在职').length },
              { value: 'probation', label: '试用', count: employees.filter((e) => e.status === '试用期').length },
              { value: 'resigned', label: '离职', count: stats.resigned },
            ]}
          />
          <select
            aria-label="按岗位序列筛选"
            value={trackFilter}
            onChange={(e) => {
              setTrackFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-lg border border-[#D8E0EB] bg-[#F8FAFC] px-2.5 text-xs font-medium text-slate-700 outline-none transition hover:border-[#BAC6D8] focus:border-[#2356D8] focus:bg-white"
          >
            <option value="全部序列">全部序列</option>
            {TRACK_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <SearchPillInput
            value={keyword}
            onChange={(v) => {
              setKeyword(v);
              setPage(1);
            }}
            placeholder="搜索姓名、工号"
            widthClass="w-40 xl:w-52"
          />
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="hr-emp-view-mode"
            value={empViewMode}
            onChange={(v) => setEmpViewMode(v as typeof empViewMode)}
            options={[
              { value: 'table', label: '名册' },
              { value: 'org', label: '组织树' },
              { value: 'certs', label: '资质矩阵' },
            ]}
          />
          <button
            type="button"
            onClick={() => setInspectOpen(true)}
            title={`按 HR 规则提前 ${certWarnDays} 天预警到期证书`}
            className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
            <span>资质巡检</span>
            {inspectAlertCount > 0 && (
              <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-[#B45309] tabular-nums ring-1 ring-inset ring-amber-200/80">
                {inspectAlertCount}
              </span>
            )}
          </button>
          {hasPermission('data:export') && (
            <button
              type="button"
              onClick={() => {
                exportSafeCsv(
                  '员工全周期档案名册',
                  ['工号', '姓名', '部门', '岗位序列', '职位', '职级', '学历', '院校', '工作年限', '入职日期', '绩效等级', '综合能力分', '状态'],
                  filtered.map((e) => [
                    e.empCode,
                    e.name,
                    e.dept,
                    e.track,
                    e.title,
                    e.level,
                    e.education,
                    e.school,
                    e.workYears,
                    e.joinDate,
                    e.currentPerfGrade,
                    getLiveOaMetrics(e).competencyComposite,
                    e.status,
                  ])
                );
                pushToast(`已导出 ${filtered.length} 份员工档案名册（CSV）`, 'success');
              }}
              className="oa-btn-export h-8 whitespace-nowrap px-2.5 text-xs"
            >
              <DuoExportDocIcon className="h-3.5 w-3.5 shrink-0" />
              导出
            </button>
          )}
          <button
            type="button"
            onClick={() => setNewOpen(true)}
            className="oa-btn-create h-8 whitespace-nowrap text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            入职建档
          </button>
        </div>
      </FilterToolbar>

      <MetricBand
        cols={4}
        className={`${HR_METRIC_BAND_4_CLS} ${empViewMode === 'table' ? '' : 'hidden md:block'}`}
      >
        <MetricTile
          label="在岗员工"
          value={stats.onJobCount}
          unit="人"
          badge={`试用 ${employees.filter((e) => e.status === '试用期').length} 人`}
          subLabel={`正式 ${stats.onJobCount - employees.filter((e) => e.status === '试用期').length} 人 · 试用 ${probationMonthsDefault} 个月`}
          icon={<UsersRound className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="在档原厂认证"
          value={stats.vendorCertTotal}
          unit="张"
          badge={inspectAlertCount > 0 ? `${inspectAlertCount} 项临期` : undefined}
          badgeTone={criticalCertCount > 0 ? 'rose' : 'amber'}
          progress={stats.certCoverPct}
          subLabel={
            inspectAlertCount > 0
              ? `${certWarnDays}天预警 · ${criticalCertCount > 0 ? `紧急 ${criticalCertCount} 项` : `持证率 ${stats.certCoverPct}%`}`
              : `持证覆盖率 ${stats.certCoverPct}%`
          }
          icon={<FileBadge2 className="h-3.5 w-3.5" />}
          tone="emerald"
          onClick={() => setInspectOpen(true)}
        />
        <MetricTile
          label="本年荣誉表彰"
          value={stats.honorsThisYear}
          unit="项"
          subLabel={`在岗绩效均分 ${stats.avgPerf} 分`}
          icon={<Award className="h-3.5 w-3.5" />}
          tone="amber"
        />
        <MetricTile
          label="离职封存留底"
          value={stats.resigned}
          unit="份"
          subLabel={`档案总数 ${employees.length} 份`}
          icon={<Briefcase className="h-3.5 w-3.5" />}
          tone="slate"
        />
      </MetricBand>

      {/* 组织序列分布细带 */}
      <div
        className={`mx-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:mx-4 sm:px-5 sm:py-3 lg:mx-6 ${
          empViewMode === 'table' ? '' : 'hidden md:block'
        }`}
      >
        <CategoryBar segments={trackSegments} unit="人" />
      </div>

      {empViewMode === 'org' ? (
        <OrgArchiveTreeView
          employees={filtered}
          getLiveComposite={(e) => getLiveOaMetrics(e).competencyComposite}
          onOpenEmployee={openEmployee360}
        />
      ) : empViewMode === 'certs' ? (
        <VendorCertMatrixView employees={filtered} onOpenEmployee={openEmployee360} />
      ) : (
      <>
      {/* 手机端员工档案商业卡片流 (<768px) */}
      <div className="space-y-2.5 px-3 pb-4 md:hidden">
        {pagedRows.length === 0 ? (
          <HrMobileEmptyCard
            title="未找到匹配的员工档案"
            onReset={() => {
              setStatusFilter('all');
              setTrackFilter('全部序列');
              setKeyword('');
            }}
          />
        ) : (
          pagedRows.map((emp) => {
            const latestRec = [...emp.annualRecords].sort((a, b) => b.year - a.year)[0];
            const vendorCerts = emp.certificates.filter((c) => c.vendor && isKnownVendor(c.vendor));
            const live = getLiveOaMetrics(emp);
            const showSalary = canViewSalaryOf(emp);

            return (
              <HrMobileCard
                key={emp.id}
                onClick={() => openEmployee360(emp.id)}
                dimmed={emp.status === '已离职'}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <AvatarChip name={emp.name} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-bold text-slate-900">{emp.name}</span>
                        <CodeChip
                          value={emp.empCode}
                          onCopied={(v) => pushToast(`已复制工号 ${v}`, 'info')}
                        />
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {emp.title} · {emp.dept.replace(/（.*?）/g, '')}
                      </div>
                    </div>
                  </div>
                  <StatusBadge value={emp.status} />
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <TrackLevelChip track={emp.track} level={emp.level} compact />
                  {vendorCerts.slice(0, 2).map((vc) => (
                    <VendorLogo key={vc.id} brand={vc.vendor!} size="xs" variant="pill" />
                  ))}
                  {vendorCerts.length > 2 && (
                    <span className="rounded-full bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 tabular-nums">
                      +{vendorCerts.length - 2}
                    </span>
                  )}
                </div>

                <HrCardMetricStrip
                  className="mt-2.5"
                  items={[
                    {
                      label: '绩效 / 调薪',
                      value: emp.hasPerformance === false ? '待核定' : `${emp.currentPerfGrade} · ${emp.currentPerfScore.toFixed(1)}`,
                      sub:
                        showSalary && latestRec && latestRec.raisePercent > 0
                          ? `调薪 +${latestRec.raisePercent}%`
                          : latestRec?.honors[0] || undefined,
                    },
                    {
                      label: '能力与贡献',
                      value: `${live.competencyComposite} 分`,
                      sub: live.contributionPoints > 0 ? `贡献 +${live.contributionPoints}` : undefined,
                    },
                    {
                      label: '学历 / 司龄',
                      value: `${emp.education} · ${emp.workYears}年`,
                      sub: emp.school,
                    },
                  ]}
                />

                <div
                  className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    入职 {emp.joinDate}
                  </span>
                  <ActionPill
                    className={`!h-9 !px-3.5 ${HR_PILL_INLINE_CLS}`}
                    onClick={() => openEmployee360(emp.id)}
                  >
                    360° 档案
                  </ActionPill>
                </div>
              </HrMobileCard>
            );
          })
        )}

        <HrMobilePager
          total={employees.length}
          filteredTotal={filtered.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          summaryMetrics={[
            { label: '绩效均分', value: `${stats.avgPerf} 分`, tone: 'brand' },
            { label: '持证率', value: `${stats.certCoverPct}%`, tone: 'emerald' },
          ]}
        />
      </div>

      {/* 平板优先级列分层 + 桌面完整表 (>=768px) */}
      <DataTableCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-xs xl:min-w-[960px]">
            <thead>
              <tr>
                <SortableTh
                  label="员工 / 工号"
                  sortKey="empCode"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-4 pr-2"
                />
                <th className="whitespace-nowrap px-2 py-2.5">部门与岗位</th>
                <SortableTh
                  label="学历与司龄"
                  sortKey="workYears"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="hidden px-2 xl:table-cell"
                />
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">原厂与专业认证</th>
                <SortableTh
                  label="绩效 / 调薪"
                  sortKey="perf"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-2"
                />
                <SortableTh
                  label="能力与贡献"
                  sortKey="competency"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="hidden px-2 lg:table-cell"
                />
                <th className="whitespace-nowrap px-2 py-2.5">状态</th>
                <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title="未找到匹配的员工档案"
                  onReset={() => {
                    setStatusFilter('all');
                    setTrackFilter('全部序列');
                    setKeyword('');
                  }}
                />
              ) : (
                pagedRows.map((emp) => {
                  const sortedAnnual = emp.annualRecords.filter((r) => r.hasSalaryChange !== false).sort((a, b) => a.year - b.year);
                  const latestRec = [...emp.annualRecords].sort((a, b) => b.year - a.year)[0];
                  const salaryPoints =
                    sortedAnnual.length >= 2
                      ? sortedAnnual.map((r) => r.salaryMonthlyAfter)
                      : [emp.baseMonthlySalary, emp.baseMonthlySalary];
                  const vendorCerts = emp.certificates.filter((c) => c.vendor && isKnownVendor(c.vendor));
                  const industryCerts = emp.certificates.filter((c) => c.category === '行业资质');
                  const live = getLiveOaMetrics(emp);
                  const moldKey: PortraitTrackKey = emp.track === '商务职能' ? '销售序列' : emp.track;
                  const benchAvg = Math.round(
                    (portraitMolds[moldKey].benchmarkScores.d1 +
                      portraitMolds[moldKey].benchmarkScores.d2 +
                      portraitMolds[moldKey].benchmarkScores.d3 +
                      portraitMolds[moldKey].benchmarkScores.d4 +
                      portraitMolds[moldKey].benchmarkScores.d5) /
                      5
                  );

                  return (
                    <tr
                      key={emp.id}
                      onClick={() => openEmployee360(emp.id)}
                      className={`oa-row cursor-pointer ${
                        emp.status === '已离职' ? 'opacity-75' : ''
                      }`}
                    >
                      <td className={`min-w-[140px] whitespace-nowrap pl-4 pr-2 ${cellPy}`}>
                        <div className="flex items-center gap-2">
                          <AvatarChip name={emp.name} size="sm" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <button type="button" aria-haspopup="dialog" className="rounded font-semibold text-slate-900 hover:text-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500">{emp.name}</button>
                              <CodeChip
                                value={emp.empCode}
                                onCopied={(v) => pushToast(`已复制工号 ${v}`, 'info')}
                              />
                            </div>
                            <div className="mt-0.5 whitespace-nowrap text-[11px] text-slate-400 tabular-nums">
                              入职 {emp.joinDate}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className={`max-w-[148px] px-2 xl:max-w-[176px] ${cellPy}`}>
                        <div className="truncate font-semibold text-slate-800" title={emp.title}>
                          {emp.title}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="max-w-[84px] truncate text-[11px] text-slate-400 xl:max-w-[104px]" title={emp.dept}>
                            {emp.dept}
                          </span>
                          <TrackLevelChip track={emp.track} level={emp.level} compact />
                        </div>
                      </td>
                      <td className={`hidden max-w-[144px] px-2 xl:table-cell ${cellPy}`}>
                        <div className="truncate font-medium text-slate-800" title={`${emp.education} · ${emp.school}`}>
                          {emp.education} · {emp.school}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-400 tabular-nums" title={`${emp.major} · ${emp.workYears} 年`}>
                          {emp.major} · {emp.workYears}年
                        </div>
                      </td>
                      <td className={`hidden max-w-[148px] px-2 xl:table-cell ${cellPy}`}>
                        <div className="flex flex-wrap items-center gap-1">
                          {vendorCerts.slice(0, 2).map((vc) => (
                            <VendorLogo key={vc.id} brand={vc.vendor!} size="xs" variant="pill" />
                          ))}
                          {vendorCerts.length > 2 && (
                            <span className="rounded-full bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 tabular-nums">
                              +{vendorCerts.length - 2}
                            </span>
                          )}
                          {vendorCerts.length < 2 &&
                            industryCerts.slice(0, 1).map((ic) => (
                              <span
                                key={ic.id}
                                className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200"
                              >
                                {ic.name.split(' ')[0]}
                              </span>
                            ))}
                          {vendorCerts.length === 0 && industryCerts.length === 0 && (
                            <span className="text-slate-400">基础学历在档</span>
                          )}
                        </div>
                      </td>
                      <td className={`px-2 ${cellPy}`}>
                        {(() => {
                          const showSalary = canViewSalaryOf(emp);
                          return (
                            <div className="flex items-center gap-2">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1">
                                  <StatusBadge value={emp.hasPerformance === false ? '待核定' : emp.currentPerfGrade} />
                                  {showSalary && latestRec && latestRec.raisePercent > 0 && (
                                    <span className="text-[11px] font-semibold text-[#0F8A5F] tabular-nums">
                                      +{latestRec.raisePercent}%
                                    </span>
                                  )}
                                </div>
                                {latestRec && latestRec.honors.length > 0 && (
                                  <div className="flex items-center gap-1 text-[10.5px] font-medium text-[#B45309]">
                                    <Award className="h-3 w-3 shrink-0" />
                                    <span className="max-w-[92px] truncate">{latestRec.honors[0]}</span>
                                  </div>
                                )}
                              </div>
                              {showSalary && (
                                <span className="hidden xl:inline-flex">
                                  <Sparkline
                                    data={salaryPoints}
                                    color={latestRec?.raisePercent ? '#0F8A5F' : '#94A3B8'}
                                    width={38}
                                    height={18}
                                    showEndDot={false}
                                  />
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className={`hidden px-2 lg:table-cell ${cellPy}`}>
                        <div className="w-20 space-y-1 xl:w-24">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="font-bold text-slate-900">{live.competencyComposite}分</span>
                            {live.contributionPoints > 0 && (
                              <span className="font-semibold text-[#2356D8]">
                                +{live.contributionPoints}
                              </span>
                            )}
                          </div>
                          <BulletBar
                            value={live.competencyComposite}
                            target={benchAvg}
                            color={live.competencyComposite >= benchAvg ? '#0F8A5F' : '#2356D8'}
                            height={5}
                          />
                        </div>
                      </td>
                      <td className={`whitespace-nowrap px-2 ${cellPy}`}>
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge value={emp.status} />
                          {emp.status === '试用期' &&
                            (() => {
                              const due = getProbationDueLabel(emp.joinDate);
                              if (!due) return null;
                              return (
                                <span
                                  className={`text-[10px] font-medium tabular-nums ${
                                    due.urgent ? 'text-[#B45309]' : 'text-slate-400'
                                  }`}
                                >
                                  {due.label}
                                </span>
                              );
                            })()}
                        </div>
                      </td>
                      <td
                        className={`whitespace-nowrap pl-2 pr-4 text-right ${cellPy}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openEmployee360(emp.id);
                        }}
                      >
                        <ActionPill className={HR_PILL_INLINE_CLS}>360° 档案</ActionPill>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={employees.length}
          filteredTotal={filtered.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
          summaryMetrics={[
            { label: '绩效均分', value: `${stats.avgPerf} 分`, tone: 'brand' },
            { label: '持证率', value: `${stats.certCoverPct}%`, tone: 'emerald' },
          ]}
        />
      </DataTableCard>
      </>
      )}

      <Drawer
        open={newOpen}
        onClose={() => !creatingEmp && setNewOpen(false)}
        title="新员工入职建档"
        badge={
          <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
            {fTrack}
          </span>
        }
        tone="brand"
        widthClass="max-w-2xl"
        allowFullscreen={!isMobile}
        bodyClassName={HR_DRAWER_BODY_CLS}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs text-slate-500 tabular-nums">
              预计月综合包 ¥{Math.round(fSalary * 1.3).toLocaleString()}（含 30% 绩效）
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button type="button" disabled={creatingEmp} onClick={() => setNewOpen(false)} className="oa-btn-ghost h-9 text-xs sm:h-8">
                取消
              </button>
              <button
                type="button"
                disabled={creatingEmp || !fName.trim() || !fTitle.trim()}
                onClick={handleCreate}
                className="oa-btn-brand h-9 text-xs sm:h-8"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {creatingEmp ? '建档中…' : '创建员工档案'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <ResumeSmartParseBox
            onParsed={(res) => {
              setFName(res.name);
              setFPhone(res.phone);
              if (res.dept) setFDept(res.dept);
              setFTrack(res.track);
              if (res.applyTitle) setFTitle(res.applyTitle);
              setFSalary(res.baseMonthlySalary);
              if (res.education) setFEdu(res.education);
              setFYears(res.workYears);
              setFSchool(res.school);
              setFMajor(res.major);
              setFLastCo(res.lastCompany);
              setFResumeSummary(res.resumeSummary);
              setFVendors(res.vendorCerts);
              setFParsedScores(isRemoteApiMode() ? undefined : res.candScores);
            }}
          />

          <LivePreviewStrip
            tone="brand"
            icon={<UserPlus className="h-4 w-4" />}
            title={
              fName.trim()
                ? `${fName.trim()} · ${fTitle || '待定岗位'}`
                : `待建档员工 · 工号 ZA-${String(employees.length + 16).padStart(3, '0')}`
            }
            detail={`${fDept} · ${fEdu} · ${fYears} 年经验`}
            right={
              <div className="text-right">
                <div className="text-[10.5px] opacity-75">月基本薪</div>
                <div className="text-sm font-bold tabular-nums">
                  ¥{fSalary.toLocaleString()}
                </div>
              </div>
            }
          />

          <DrawerSection title="基础身份与岗位归属" icon={<Briefcase className="h-3.5 w-3.5" />}>
            <div className="space-y-3.5">
              {unarchivedAccounts.length > 0 && (
                <FormField label="关联已有在职账号">
                  <select aria-label="关联已有在职账号"
                    value={fEmployeeId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setFEmployeeId(nextId);
                      const acc = unarchivedAccounts.find((a) => a.id === nextId);
                      if (acc) {
                        setFName(acc.name);
                        if (acc.title) setFTitle(acc.title);
                        if (acc.phone) setFPhone(acc.phone);
                        const matchedDept = DEPT_OPTIONS.find(
                          (d) => d === acc.deptName || (acc.deptName && d.includes(acc.deptName))
                        );
                        if (matchedDept) setFDept(matchedDept);
                      }
                    }}
                    className="oa-input w-full"
                  >
                    <option value="">自动开通新系统账号并建档</option>
                    {unarchivedAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}（{acc.username}）{acc.deptName ? ` · ${acc.deptName}` : ''}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="员工姓名" required>
                  <input aria-label="员工姓名"
                    value={fName}
                    onChange={(e) => setFName(e.target.value)}
                    placeholder="输入员工姓名"
                    className="oa-input w-full"
                  />
                </FormField>
                <FormField label="联系电话">
                  <input aria-label="联系电话"
                    type="tel" autoComplete="tel"
                    value={fPhone}
                    onChange={(e) => setFPhone(e.target.value)}
                    placeholder="请输入联系电话"
                    className="oa-input w-full tabular-nums"
                  />
                </FormField>
              </div>

              <FormField label="岗位序列" required>
                <ChoiceCardGroup
                  cols={3}
                  compact
                  value={fTrack}
                  onChange={(v) => setFTrack(v)}
                  options={[
                    { value: '销售序列', label: '销售序列', icon: <TrendingUp className="h-3.5 w-3.5" />, accent: 'brand' },
                    { value: '售前方案', label: '售前方案', icon: <Compass className="h-3.5 w-3.5" />, accent: 'indigo' },
                    { value: '交付售后', label: '交付售后', icon: <ShieldCheck className="h-3.5 w-3.5" />, accent: 'cyan' },
                    { value: '技术开发', label: '技术开发', icon: <Code2 className="h-3.5 w-3.5" />, accent: 'emerald' },
                    { value: '商务职能', label: '商务职能', icon: <Building2 className="h-3.5 w-3.5" />, accent: 'amber' },
                  ]}
                />
              </FormField>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="所属部门" required>
                  <select aria-label="所属部门" value={fDept} onChange={(e) => setFDept(e.target.value)} className="oa-input w-full">
                    {DEPT_OPTIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="岗位名称" required>
                  <input aria-label="岗位名称" value={fTitle} onChange={(e) => setFTitle(e.target.value)} className="oa-input w-full" />
                </FormField>
              </div>
            </div>
          </DrawerSection>

          <DrawerSection title="学历背景与定薪参数" icon={<GraduationCap className="h-3.5 w-3.5" />} tone="emerald">
            <div className="space-y-3.5">
              <FormField label="最高学历" required>
                <ChoiceCardGroup
                  cols={3}
                  compact
                  value={fEdu}
                  onChange={(v) => setFEdu(v)}
                  options={[
                    { value: '硕士', label: '硕士研究生', accent: 'indigo' },
                    { value: '本科', label: '全日制本科', accent: 'brand' },
                    { value: '大专', label: '全日制大专', accent: 'cyan' },
                  ]}
                />
              </FormField>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="毕业院校">
                  <input aria-label="毕业院校"
                    value={fSchool}
                    onChange={(e) => setFSchool(e.target.value)}
                    placeholder="如：华南理工大学"
                    className="oa-input w-full"
                  />
                </FormField>
                <FormField label="所学专业">
                  <input aria-label="所学专业"
                    value={fMajor}
                    onChange={(e) => setFMajor(e.target.value)}
                    placeholder="如：网络空间安全"
                    className="oa-input w-full"
                  />
                </FormField>
                <FormField label="工作年限">
                  <StepperNumberInput
                    value={fYears}
                    onChange={setFYears}
                    min={0}
                    max={35}
                    step={1}
                    unit="年"
                  />
                </FormField>
                <FormField label="月基本薪资">
                  <StepperNumberInput
                    value={fSalary}
                    onChange={setFSalary}
                    min={5000}
                    max={100000}
                    step={1000}
                    prefix="¥"
                    unit="/月"
                  />
                </FormField>
              </div>

              <FormField label="持有原厂认证">
                <VendorPickerGrid
                  vendors={VENDOR_CERT_CHOICES}
                  selected={fVendors}
                  onChange={setFVendors}
                  multiple
                />
              </FormField>
            </div>
          </DrawerSection>
        </div>
      </Drawer>

      <OrgCredentialAndRetentionDrawer
        open={inspectOpen}
        onClose={() => setInspectOpen(false)}
      />

      <Employee360Drawer />
    </PageShell>
  );
};

/* ============================================================================
 * 2. 招聘管理系统 —— 阶梯转化漏斗 + 岗位画像模具对照 + 一键办理入职建档
 * ========================================================================== */
const STAGE_FLOW: HrCandidateStage[] = [
  '简历初筛',
  'HR沟通',
  '业务一面',
  '业务二面',
  'Offer待入职',
  '已入职',
];

const FUNNEL_STAGE_COLORS = [
  ['#3B6EEB', '#2356D8'],
  ['#2E60DE', '#1D46B8'],
  ['#4338CA', '#3730A3'],
  ['#0E7490', '#0C5F76'],
  ['#0D9488', '#0F766E'],
  ['#109668', '#0F8A5F'],
];

export const RecruitmentPage: React.FC = () => {
  const navigate = useNavigate();
  const { isMobile, width } = useViewport();
  const isDesktopXl = width >= 1280;
  const { pushToast, isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const {
    employees,
    candidates,
    recruitmentMolds,
    portraitMolds: draftMolds,
    canViewAllSalaries,
    openEmployee360,
    addCandidate,
    advanceCandidateStage,
    onboardCandidate,
    refreshHrView,
  } = useHRStore();

  const portraitMolds = recruitmentMolds || draftMolds;

  useEffect(() => {
    refreshHrView('recruitment');
  }, [refreshHrView]);

  const [stageTab, setStageTab] = useState<'全部' | HrCandidateStage>('全部');
  const [recruitView, setRecruitView] = useState<'table' | 'kanban'>('table');
  const [trackFilter, setTrackFilter] = useState<'全部' | PortraitTrackKey>('全部');
  const [keyword, setKeyword] = useState('');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [mobileAnalyticsOpen, setMobileAnalyticsOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density] = useState<TableDensity>('comfortable');

  const [addOpen, setAddOpen] = useState(false);
  const [addingCandidate, setAddingCandidate] = useState(false);
  const [interviewCandId, setInterviewCandId] = useState<string | null>(null);
  const [onboardTargetId, setOnboardTargetId] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  const [offerSalary, setOfferSalary] = useState('');
  useEffect(() => setOfferSalary(''), [onboardTargetId]);
  const [open360AfterOnboard, setOpen360AfterOnboard] = useState(true);
  const [cName, setCName] = useState('');
  const [cTitle, setCTitle] = useState('高级售前解决方案架构师');
  const [cTrack, setCTrack] = useState<HrRoleTrack>('售前方案');
  const [cDept, setCDept] = useState(DEPT_OPTIONS[2]);
  const [cEdu, setCEdu] = useState<'硕士' | '本科' | '大专'>('本科');
  const [cSchool, setCSchool] = useState('');
  const [cYears, setCYears] = useState(5);
  const [cLastCo, setCLastCo] = useState('');
  const [cSalary, setCSalary] = useState('');
  const [cResume, setCResume] = useState('');
  const [cMajor, setCMajor] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cVendors, setCVendors] = useState<string[]>([]);
  const [cCertText, setCCertText] = useState('');
  const [cInterviewer, setCInterviewer] = useState('');
  const [cParsedScores, setCParsedScores] = useState<CompetencyFiveScores | undefined>(undefined);

  const activeInterviewCand = useMemo(
    () => candidates.find((c) => c.id === interviewCandId) || null,
    [candidates, interviewCandId]
  );

  const onboardTargetCand = useMemo(
    () => candidates.find((c) => c.id === onboardTargetId) || null,
    [candidates, onboardTargetId]
  );

  const enrichedCandidates = useMemo(() => {
    return candidates.map((c) => {
      const moldKey: PortraitTrackKey = c.track === '商务职能' ? '销售序列' : c.track;
      const mold = portraitMolds[moldKey];
      const matchScore = calcPortraitMatchScore(c.candScores, mold.benchmarkScores);
      return { ...c, matchScore, mold };
    });
  }, [candidates, portraitMolds]);

  const funnelStats = useMemo(() => {
    const total = Math.max(1, enrichedCandidates.length);
    return STAGE_FLOW.map((stage, idx) => {
      const stageIdx = idx;
      const countAtStage = enrichedCandidates.filter((c) => c.stage === stage).length;
      const reachedCount = enrichedCandidates.filter(
        (c) => STAGE_FLOW.indexOf(c.stage) >= stageIdx
      ).length;
      return {
        stage,
        countAtStage,
        reachedCount,
        ratioPct: Math.round((reachedCount / total) * 100),
      };
    });
  }, [enrichedCandidates]);

  const filtered = useMemo(() => {
    const list = enrichedCandidates.filter((c) => {
      if (stageTab !== '全部' && c.stage !== stageTab) return false;
      if (trackFilter !== '全部' && c.track !== trackFilter) return false;
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        return (
          c.name.toLowerCase().includes(kw) ||
          c.code.toLowerCase().includes(kw) ||
          c.applyTitle.toLowerCase().includes(kw) ||
          c.lastCompany.toLowerCase().includes(kw) ||
          c.certSummary.toLowerCase().includes(kw)
        );
      }
      return true;
    });

    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      if (key === 'matchScore') {
        return dir === 'asc' ? a.matchScore - b.matchScore : b.matchScore - a.matchScore;
      }
      if (key === 'workYears') {
        return dir === 'asc' ? a.workYears - b.workYears : b.workYears - a.workYears;
      }
      return dir === 'asc'
        ? a.updatedAt.localeCompare(b.updatedAt)
        : b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [enrichedCandidates, stageTab, trackFilter, keyword, sortState]);

  const highMatchCount = enrichedCandidates.filter((c) => c.matchScore >= 85).length;
  const offerCount = enrichedCandidates.filter((c) => c.stage === 'Offer待入职').length;
  const previewMold = portraitMolds[trackFilter === '全部' ? '售前方案' : trackFilter];
  const cellPy = rowPadY(density);

  const handleConfirmOnboard = async () => {
    if (!onboardTargetCand || onboarding) return;
    if (!offerSalary.trim() || !Number.isFinite(Number(offerSalary)) || Number(offerSalary) < 0) {
      pushToast('请确认录用月薪', 'error');
      return;
    }
    setOnboarding(true);
    const createdEmpId = await onboardCandidate(onboardTargetCand.id, Number(offerSalary)).finally(() => setOnboarding(false));
    if (!createdEmpId) return;
    setOnboardTargetId(null);
    if (open360AfterOnboard) {
      openEmployee360(createdEmpId);
    }
  };

  const handleAddCandidate = async () => {
    if (addingCandidate || !cName.trim() || !cTitle.trim()) return;
    setAddingCandidate(true);
    const ok = await addCandidate({
      name: cName,
      resumeSummary: cResume,
      phone: cPhone,
      major: cMajor,
      applyTitle: cTitle,
      track: cTrack,
      dept: cDept,
      education: cEdu,
      school: cSchool,
      workYears: cYears,
      lastCompany: cLastCo,
      expectedSalaryK: cSalary,
      vendorCerts: cVendors,
      certSummary: cCertText,
      interviewer: cInterviewer,
      candScores: cParsedScores,
    }).catch(() => {
      pushToast('候选人保存失败，请重试', 'error');
      return false;
    }).finally(() => setAddingCandidate(false));
    if (!ok) return;
    setCName('');
    setCResume('');
    setCMajor('');
    setCPhone('');
    setCVendors([]);
    setCSalary('');
    setCSchool('');
    setCLastCo('');
    setCCertText('');
    setCParsedScores(undefined);
    setAddOpen(false);
  };

  const mobileRecruitActiveFilters = stageTab !== '全部' ? 1 : 0;

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 (<768px) */}
      <FilterToolbar className="md:hidden !px-3 !py-2.5">
        <div className="flex items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索候选人、资质"
            widthClass="w-full"
            className="min-w-0 flex-1"
          />
          <HrFilterToggleButton
            open={mobileFilterOpen}
            onClick={() => setMobileFilterOpen((v) => !v)}
            activeCount={mobileRecruitActiveFilters}
          />
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="oa-btn-create h-9 shrink-0 whitespace-nowrap text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            录入
          </button>
        </div>

        <HrCollapsiblePanel open={mobileFilterOpen}>
          <div className="flex items-center gap-2">
            <select
              value={stageTab}
              onChange={(e) => setStageTab(e.target.value as typeof stageTab)}
              aria-label="按面试阶段筛选"
              className="h-9 flex-1 rounded-lg border border-[#D8E0EB] bg-[#F8FAFC] px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white"
            >
              <option value="全部">全部阶段 ({candidates.length})</option>
              {STAGE_FLOW.map((st) => (
                <option key={st} value={st}>
                  {st} ({candidates.filter((c) => c.stage === st).length})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => navigate('/application/hr/talentReview')}
              className="oa-btn-ghost h-9 shrink-0 whitespace-nowrap px-2.5 text-xs"
            >
              <Compass className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
              画像模具
            </button>
          </div>
        </HrCollapsiblePanel>

        <div className="mt-2 flex items-center justify-between gap-2">
          <HrHScrollFade className="min-w-0 flex-1">
            <SegmentedTabs
              layoutId="hr-recruit-track-tabs-mobile"
              value={trackFilter}
              onChange={(v) => setTrackFilter(v as typeof trackFilter)}
              className={`w-full ${HR_HSCROLL_TABS_CLS}`}
              options={[
                { value: '全部', label: '全部', count: candidates.length },
                { value: '销售序列', label: '销售' },
                { value: '售前方案', label: '售前' },
                { value: '交付售后', label: '售后' },
                { value: '技术开发', label: '开发' },
              ]}
            />
          </HrHScrollFade>
          <button
            type="button"
            onClick={() => setRecruitView((v) => (v === 'table' ? 'kanban' : 'table'))}
            className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8]"
          >
            {recruitView === 'table' ? '切看板' : '切列表'}
          </button>
        </div>
      </FilterToolbar>

      {/* 平板与桌面单行工具条 (>=768px) */}
      <FilterToolbar className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="hr-recruit-track-tabs"
            value={trackFilter}
            onChange={(v) => setTrackFilter(v as typeof trackFilter)}
            options={[
              { value: '全部', label: '全部模具', count: candidates.length },
              { value: '销售序列', label: '销售' },
              { value: '售前方案', label: '售前' },
              { value: '交付售后', label: '售后' },
              { value: '技术开发', label: '开发' },
            ]}
          />
          <select
            aria-label="按面试阶段筛选"
            value={stageTab}
            onChange={(e) => setStageTab(e.target.value as typeof stageTab)}
            className="h-8 rounded-lg border border-[#D8E0EB] bg-[#F8FAFC] px-2.5 text-xs font-medium text-slate-700 outline-none transition hover:border-[#BAC6D8] focus:border-[#2356D8] focus:bg-white"
          >
            <option value="全部">全部阶段 ({candidates.length})</option>
            {STAGE_FLOW.map((st) => (
              <option key={st} value={st}>
                {st} ({candidates.filter((c) => c.stage === st).length})
              </option>
            ))}
          </select>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索候选人、资质"
            widthClass="w-36 xl:w-48"
          />
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="hr-recruit-view-mode"
            value={recruitView}
            onChange={(v) => setRecruitView(v as typeof recruitView)}
            options={[
              { value: 'table', label: '列表' },
              { value: 'kanban', label: '泳道看板' },
            ]}
          />
          <button
            type="button"
            onClick={() => navigate('/application/hr/talentReview')}
            className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <Compass className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
            画像模具
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="oa-btn-create h-8 whitespace-nowrap text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            录入候选人
          </button>
        </div>
      </FilterToolbar>

      <MetricBand
        cols={4}
        className={`${HR_METRIC_BAND_4_CLS} ${recruitView === 'kanban' ? 'hidden md:block' : ''}`}
      >
        <MetricTile
          label="在途候选人"
          value={candidates.filter((c) => c.stage !== '已入职').length}
          unit="人"
          subLabel={`总计 ${candidates.length} 名候选人`}
          icon={<UsersRound className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="画像高契合人才"
          value={highMatchCount}
          unit="人"
          progress={Math.round((highMatchCount / Math.max(1, candidates.length)) * 100)}
          subLabel="契合度 ≥ 85%"
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="Offer 待入职"
          value={offerCount}
          unit="人"
          subLabel={`Offer 率 ${Math.round(((offerCount + candidates.filter((c) => c.stage === '已入职').length) / Math.max(1, candidates.length)) * 100)}%`}
          icon={<UserCheck className="h-3.5 w-3.5" />}
          tone="amber"
        />
        <MetricTile
          label="已入职转化"
          value={candidates.filter((c) => c.stage === '已入职').length}
          unit="人"
          subLabel={`共 ${candidates.length} 名候选人`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="teal"
        />
      </MetricBand>

      {/* 手机端列表模式：折叠分析摘要条，首屏直出候选人卡片流 */}
      {recruitView === 'table' && (
        <div className="px-3 md:hidden">
          <HrMobileAnalyticsToggle
            title="招聘转化漏斗与选才模具"
            summary={`共 ${candidates.length} 人 · 契合 ≥85% 共 ${highMatchCount} 人 · ${previewMold.moldName}`}
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            open={mobileAnalyticsOpen}
            onToggle={() => setMobileAnalyticsOpen((v) => !v)}
          />
        </div>
      )}

      {/* 上半区：左 6 阶招聘漏斗 + 右当前选才标杆模具参考 */}
      <div
        className={`grid-cols-1 gap-3.5 px-3 sm:gap-4 sm:px-4 lg:grid-cols-12 lg:px-6 ${
          recruitView === 'table' && mobileAnalyticsOpen ? 'grid' : 'hidden md:grid'
        }`}
      >
        <SurfaceCard
          title="招聘转化漏斗"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          extra={
            stageTab !== '全部' && (
              <button
                type="button"
                onClick={() => setStageTab('全部')}
                className="text-xs font-semibold text-[#2356D8] hover:underline"
              >
                查看全部
              </button>
            )
          }
          className="lg:col-span-7"
        >
          <div className="space-y-2">
            {funnelStats.map((st, idx) => {
              const [from, to] = FUNNEL_STAGE_COLORS[idx % FUNNEL_STAGE_COLORS.length];
              const barPct = st.reachedCount === 0 ? 0 : Math.max(16, Math.min(100, st.ratioPct));
              const active = stageTab === st.stage;
              return (
                <button
                  key={st.stage}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStageTab((p) => (p === st.stage ? '全部' : st.stage))}
                  className={`group flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left transition ${
                    active ? 'bg-[#EEF3FF] ring-1 ring-[#C7D8FE]' : 'hover:bg-[#F5F8FF]'
                  }`}
                >
                  <div className="flex w-[96px] shrink-0 items-center gap-1.5">
                    <span
                      className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold text-white"
                      style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
                    >
                      {idx + 1}
                    </span>
                    <span className="truncate text-[11.5px] font-semibold text-slate-800 sm:text-xs">{st.stage}</span>
                  </div>
                  <div className="relative h-6 min-w-0 flex-1 overflow-hidden rounded-lg bg-[#F1F5F9]">
                    {barPct > 0 && (
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${barPct}%` }}
                        transition={{ duration: 0.45, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
                        className="flex h-full items-center justify-between gap-2 rounded-lg px-2 text-[11px] font-semibold text-white sm:px-2.5"
                        style={{ background: `linear-gradient(90deg, ${from}, ${to})` }}
                      >
                        {barPct >= 36 && (
                          <span className="whitespace-nowrap tabular-nums">
                            {isMobile ? `${st.countAtStage}人` : `当前 ${st.countAtStage} 人`}
                          </span>
                        )}
                        {barPct >= 56 && !isMobile && (barPct >= 75 || isDesktopXl) && (
                          <span className="whitespace-nowrap text-[10.5px] tabular-nums text-white/90">
                            累计通过 {st.reachedCount} 人
                          </span>
                        )}
                      </motion.div>
                    )}
                    {(barPct === 0 || barPct < 36) && (
                      <span
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[10.5px] font-semibold tabular-nums text-slate-600 sm:text-[11px]"
                        style={{
                          left: barPct === 0 ? '10px' : `calc(${barPct}% + 8px)`,
                        }}
                      >
                        {isMobile
                          ? `${st.countAtStage}人`
                          : `当前 ${st.countAtStage} 人${st.reachedCount > 0 ? ` · 累计 ${st.reachedCount} 人` : ''}`}
                      </span>
                    )}
                  </div>
                  <span className="w-11 shrink-0 text-right font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                    {st.ratioPct}%
                  </span>
                </button>
              );
            })}
          </div>
        </SurfaceCard>

        <SurfaceCard
          title={previewMold.moldName}
          badge={isDesktopXl ? '招人模具' : undefined}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          extra={
            <button
              type="button"
              onClick={() => navigate('/application/hr/talentReview')}
              className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#2356D8] hover:underline"
            >
              调整模具
            </button>
          }
          className="lg:col-span-5"
        >
          <div className="space-y-3 text-xs">
            <div className="divide-y divide-[#EDF2F7]">
              <div className="flex items-start justify-between gap-2 pb-2">
                <span className="shrink-0 text-slate-400">学历要求</span>
                <span className="text-right font-medium text-slate-800">{previewMold.educationReq}</span>
              </div>
              <div className="flex items-start justify-between gap-2 py-2">
                <span className="shrink-0 text-slate-400">经验要求</span>
                <span className="text-right font-medium text-slate-800">{previewMold.expReq}</span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2">
                <span className="shrink-0 text-slate-400">优先原厂资质</span>
                <div className="flex flex-wrap justify-end gap-1">
                  {previewMold.coreVendors.map((v) => (
                    <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                  ))}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-[#EDF2F7] pt-3">
              {previewMold.hiringTraits.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1D46B8]"
                >
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-[#2356D8]" />
                  {t}
                </span>
              ))}
            </div>
          </div>
        </SurfaceCard>
      </div>

      {recruitView === 'kanban' ? (
        <RecruitmentKanbanBoard
          candidates={filtered}
          onInspect={(id) => setInterviewCandId(id)}
          onAdvance={advanceCandidateStage}
          onOnboard={(id) => setOnboardTargetId(id)}
          onAddNew={() => setAddOpen(true)}
        />
      ) : (
      <>
      {/* 手机端候选人商业卡片流 (<768px) */}
      <div className="space-y-2.5 px-3 pb-4 md:hidden">
        {filtered.length === 0 ? (
          <HrMobileEmptyCard
            title="当前筛选下暂无候选人"
            onReset={() => {
              setStageTab('全部');
              setTrackFilter('全部');
              setKeyword('');
            }}
          />
        ) : (
          filtered.map((c) => (
            <HrMobileCard key={c.id} onClick={() => setInterviewCandId(c.id)}>
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <AvatarChip name={c.name} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[13.5px] font-bold text-slate-900">{c.name}</span>
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                        {c.expectedSalaryK}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">{c.applyTitle}</div>
                  </div>
                </div>
                <RingGauge
                  value={c.matchScore}
                  size={40}
                  strokeWidth={3.8}
                  color={
                    c.matchScore >= 85
                      ? '#0F8A5F'
                      : c.matchScore >= 75
                      ? '#2356D8'
                      : '#D97706'
                  }
                  label={`${c.matchScore}%`}
                />
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <TrackLevelChip track={c.track} compact />
                <RecruitStageTrack stage={c.stage} compact />
                {c.vendorCerts.slice(0, 2).map((v) => (
                  <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                ))}
              </div>

              <HrCardMetricStrip
                cols={2}
                className="mt-2.5"
                items={[
                  {
                    label: '学历与院校',
                    value: `${c.education} · ${c.workYears}年`,
                    sub: c.school,
                  },
                  {
                    label: '上家背景',
                    value: c.lastCompany || '行业背景',
                    sub: `面试官：${c.interviewer}`,
                  },
                ]}
              />

              {c.interviewNote && (
                <div className="mt-2 line-clamp-2 text-[11.5px] leading-snug text-slate-500">
                  {c.interviewNote}
                </div>
              )}

              <div
                className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                onClick={(e) => e.stopPropagation()}
              >
                <CodeChip value={c.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                <div className="flex items-center gap-1.5">
                  <ActionPill
                    variant="neutral"
                    className={`!h-9 !px-2.5 ${HR_PILL_INLINE_CLS}`}
                    onClick={() => setInterviewCandId(c.id)}
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                    面试
                  </ActionPill>
                  {c.stage === 'Offer待入职' ? (
                    <ActionPill
                      className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                      onClick={() => setOnboardTargetId(c.id)}
                    >
                      <UserCheck className="h-3.5 w-3.5 shrink-0" />
                      入职
                    </ActionPill>
                  ) : c.stage === '已入职' ? (
                    <ActionPill
                      variant="neutral"
                      className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                      onClick={() => openEmployee360(c.employeeId || c.name)}
                    >
                      查看档案
                    </ActionPill>
                  ) : (
                    <ActionPill
                      className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                      onClick={() => advanceCandidateStage(c.id)}
                    >
                      推进
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </ActionPill>
                  )}
                </div>
              </div>
            </HrMobileCard>
          ))
        )}

        <HrMobilePager
          total={candidates.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '高契合', value: `${highMatchCount} 人`, tone: 'emerald' },
            { label: '待入职', value: `${offerCount} 人`, tone: 'brand' },
          ]}
        />
      </div>

      {/* 平板优先级列分层 + 桌面完整表 (>=768px) */}
      <DataTableCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-xs xl:min-w-[960px]">
            <thead>
              <tr>
                <th className="whitespace-nowrap py-2.5 pl-3 pr-1.5 xl:pl-4">候选人</th>
                <th className="whitespace-nowrap px-1.5 py-2.5">应聘岗位</th>
                <SortableTh
                  label="学历与履历"
                  sortKey="workYears"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="hidden px-1.5 xl:table-cell"
                />
                <th className="hidden whitespace-nowrap px-1.5 py-2.5 xl:table-cell">原厂资质</th>
                <SortableTh
                  label="契合度"
                  sortKey="matchScore"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="center"
                  className="px-1.5"
                />
                <th className="whitespace-nowrap px-1.5 py-2.5">面试进度</th>
                <th className="hidden whitespace-nowrap px-1.5 py-2.5 xl:table-cell">面试结论</th>
                <th className="whitespace-nowrap py-2.5 pl-1.5 pr-3 text-right xl:pr-4">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title="当前筛选下暂无候选人"
                  onReset={() => {
                    setStageTab('全部');
                    setTrackFilter('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setInterviewCandId(c.id)}
                    className="oa-row cursor-pointer"
                  >
                    <td className={`whitespace-nowrap pl-3 pr-1.5 xl:pl-4 ${cellPy}`}>
                      <div className="flex items-center gap-2">
                        <AvatarChip name={c.name} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <button type="button" aria-haspopup="dialog" className="rounded font-semibold text-slate-900 hover:text-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500">{c.name}</button>
                            <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                              {c.expectedSalaryK}
                            </span>
                          </div>
                          <div className="mt-0.5">
                            <CodeChip
                              value={c.code}
                              onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                            />
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className={`px-1.5 ${cellPy}`}>
                      <div className="max-w-[112px] truncate font-medium text-slate-800 xl:max-w-[124px]" title={c.applyTitle}>
                        {c.applyTitle}
                      </div>
                      <div className="mt-0.5">
                        <TrackLevelChip track={c.track} compact />
                      </div>
                    </td>
                    <td className={`hidden px-1.5 xl:table-cell ${cellPy}`}>
                      <div className="max-w-[122px] truncate font-medium text-slate-800" title={`${c.education} · ${c.school}`}>
                        {c.education} · {c.school}
                      </div>
                      <div className="mt-0.5 max-w-[122px] truncate text-[11px] text-slate-400 tabular-nums" title={`${c.lastCompany} · ${c.workYears} 年经验`}>
                        {c.lastCompany} · {c.workYears}年
                      </div>
                    </td>
                    <td className={`hidden max-w-[116px] px-1.5 xl:table-cell ${cellPy}`}>
                      <div className="flex flex-wrap items-center gap-1">
                        {c.vendorCerts.slice(0, 2).map((v) => (
                          <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                        ))}
                        {c.vendorCerts.length > 2 && (
                          <span className="rounded-full bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 tabular-nums">
                            +{c.vendorCerts.length - 2}
                          </span>
                        )}
                        {c.vendorCerts.length === 0 && (
                          <span className="max-w-[106px] truncate text-slate-400">{c.certSummary}</span>
                        )}
                      </div>
                    </td>
                    <td className={`px-1.5 text-center ${cellPy}`}>
                      <RingGauge
                        value={c.matchScore}
                        size={36}
                        strokeWidth={3.6}
                        color={
                          c.matchScore >= 85
                            ? '#0F8A5F'
                            : c.matchScore >= 75
                            ? '#2356D8'
                            : '#D97706'
                        }
                        label={`${c.matchScore}%`}
                      />
                    </td>
                    <td className={`whitespace-nowrap px-1.5 ${cellPy}`}>
                      <RecruitStageTrack stage={c.stage} compact={!isDesktopXl} />
                    </td>
                    <td className={`hidden px-1.5 xl:table-cell ${cellPy}`}>
                      <div className="max-w-[118px] truncate text-slate-600" title={c.interviewNote}>
                        {c.interviewNote}
                      </div>
                      <div className="mt-0.5 max-w-[118px] truncate text-[11px] text-slate-400">面试官：{c.interviewer}</div>
                    </td>
                    <td
                      className={`whitespace-nowrap pl-1.5 pr-3 text-right xl:pr-4 ${cellPy}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1">
                        <ActionPill
                          variant="neutral"
                          className={HR_PILL_INLINE_CLS}
                          onClick={() => setInterviewCandId(c.id)}
                        >
                          <Sparkles className="h-3 w-3 shrink-0 text-[#2356D8]" />
                          面试
                        </ActionPill>
                        {c.stage === 'Offer待入职' ? (
                          <ActionPill
                            className={HR_PILL_INLINE_CLS}
                            onClick={() => setOnboardTargetId(c.id)}
                          >
                            <UserCheck className="h-3.5 w-3.5 shrink-0" />
                            <span className="hidden xl:inline">办理</span>入职
                          </ActionPill>
                        ) : c.stage === '已入职' ? (
                          <button
                            type="button"
                            onClick={() => openEmployee360(c.employeeId || c.name)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80 transition hover:bg-emerald-100"
                          >
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            查看档案
                          </button>
                        ) : (
                          <ActionPill
                            variant="neutral"
                            className={HR_PILL_INLINE_CLS}
                            onClick={() => advanceCandidateStage(c.id)}
                          >
                            <span className="hidden xl:inline">下一阶段</span>
                            <span className="xl:hidden">推进</span>
                            <ArrowRight className="h-3 w-3 shrink-0" />
                          </ActionPill>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={candidates.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '高契合人选', value: `${highMatchCount} 人`, tone: 'emerald' },
            { label: '待入职', value: `${offerCount} 人`, tone: 'brand' },
          ]}
        />
      </DataTableCard>
      </>
      )}

      <Drawer
        open={addOpen}
        onClose={() => !addingCandidate && setAddOpen(false)}
        title="录入候选人"
        subtitle={portraitMolds[cTrack === '商务职能' ? '销售序列' : cTrack].moldName}
        badge={
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
            画像选才
          </span>
        }
        tone="emerald"
        widthClass="max-w-2xl"
        allowFullscreen={!isMobile}
        bodyClassName={HR_DRAWER_BODY_CLS}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs text-slate-500">
              已选原厂认证 {cVendors.length} 项 · 面试官：{cInterviewer}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button type="button" disabled={addingCandidate} onClick={() => setAddOpen(false)} className="oa-btn-ghost h-9 text-xs sm:h-8">
                取消
              </button>
              <button
                type="button"
                disabled={addingCandidate || !cName.trim() || !cTitle.trim()}
                onClick={handleAddCandidate}
                className="oa-btn-brand h-9 text-xs sm:h-8"
              >
                {addingCandidate ? '保存中…' : '保存并匹配画像'}
              </button>
            </div>
          </div>
        }
      >
        {(() => {
          const moldKey: PortraitTrackKey = cTrack === '商务职能' ? '销售序列' : cTrack;
          const estScore = cParsedScores
            ? calcPortraitMatchScore(cParsedScores, portraitMolds[moldKey].benchmarkScores)
            : Math.min(
                97,
                Math.max(
                  68,
                  76 +
                    (cEdu === '硕士' ? 6 : cEdu === '本科' ? 4 : 0) +
                    Math.min(6, cYears) +
                    cVendors.length * 4
                )
              );
          return (
            <div className="space-y-4">
              <ResumeSmartParseBox
                onParsed={(res) => {
                  setCName(res.name);
                  setCResume(res.resumeSummary);
                  setCMajor(res.major);
                  setCPhone(res.phone);
                  if (res.applyTitle) setCTitle(res.applyTitle);
                  setCTrack(res.track);
                  if (res.dept) setCDept(res.dept);
                  if (res.education) setCEdu(res.education);
                  setCYears(res.workYears);
                  setCSchool(res.school);
                  setCLastCo(res.lastCompany);
                  setCSalary(res.expectedSalaryK);
                  setCVendors(res.vendorCerts);
                  setCCertText(res.certSummary);
                  setCParsedScores(isRemoteApiMode() ? undefined : res.candScores);
                }}
              />
              <LivePreviewStrip
                tone={estScore >= 85 ? 'emerald' : 'brand'}
                icon={<Sparkles className="h-4 w-4" />}
                title={`画像预估契合度（辅助建议）· ${cTrack}`}
                detail={
                  estScore >= 85
                    ? '高度契合岗位标杆模具，请面试官人工复核后推进'
                    : channelEnabled
                    ? '基础匹配，建议在初筛中重点核验原厂方案或渠道履历'
                    : '基础匹配，建议在初筛中重点核验原厂方案或客户项目履历'
                }
                right={
                  <RingGauge
                    value={estScore}
                    size={46}
                    strokeWidth={4.2}
                    color={estScore >= 85 ? '#0F8A5F' : '#2356D8'}
                    label={`${estScore}%`}
                  />
                }
              />

              <DrawerSection title="应聘岗位与画像序列" icon={<Briefcase className="h-3.5 w-3.5" />}>
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField label="候选人姓名" required>
                      <input aria-label="候选人姓名"
                        value={cName}
                        onChange={(e) => setCName(e.target.value)}
                        placeholder="输入姓名"
                        className="oa-input w-full"
                      />
                    </FormField>
                    <FormField label="应聘岗位" required>
                      <input aria-label="应聘岗位"
                        value={cTitle}
                        onChange={(e) => setCTitle(e.target.value)}
                        className="oa-input w-full"
                      />
                    </FormField>
                  </div>

                  <FormField label="对应人才画像序列" required>
                    <ChoiceCardGroup
                      cols={3}
                      compact
                      value={cTrack}
                      onChange={(v) => setCTrack(v)}
                      options={[
                        { value: '销售序列', label: '销售序列', icon: <TrendingUp className="h-3.5 w-3.5" />, accent: 'brand' },
                        { value: '售前方案', label: '售前方案', icon: <Compass className="h-3.5 w-3.5" />, accent: 'indigo' },
                        { value: '交付售后', label: '交付售后', icon: <ShieldCheck className="h-3.5 w-3.5" />, accent: 'cyan' },
                        { value: '技术开发', label: '技术开发', icon: <Code2 className="h-3.5 w-3.5" />, accent: 'emerald' },
                        { value: '商务职能', label: '商务职能', icon: <Building2 className="h-3.5 w-3.5" />, accent: 'amber' },
                      ]}
                    />
                  </FormField>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <FormField label="用人部门">
                      <select aria-label="用人部门" value={cDept} onChange={(e) => setCDept(e.target.value)} className="oa-input w-full">
                        {DEPT_OPTIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="期望薪资">
                      <input aria-label="期望薪资" value={cSalary} onChange={(e) => setCSalary(e.target.value)} className="oa-input w-full" />
                    </FormField>
                    <FormField label="主面官">
                      <input aria-label="主面官"
                        value={cInterviewer}
                        onChange={(e) => setCInterviewer(e.target.value)}
                        className="oa-input w-full"
                      />
                    </FormField>
                  </div>
                </div>
              </DrawerSection>

              <DrawerSection title="学历履历与原厂认证资质" icon={<FileBadge2 className="h-3.5 w-3.5" />} tone="emerald">
                <div className="space-y-3.5">
                  <FormField label="最高学历">
                    <ChoiceCardGroup
                      cols={3}
                      compact
                      value={cEdu}
                      onChange={(v) => setCEdu(v)}
                      options={[
                        { value: '硕士', label: '硕士研究生', accent: 'indigo' },
                        { value: '本科', label: '全日制本科', accent: 'brand' },
                        { value: '大专', label: '全日制大专', accent: 'cyan' },
                      ]}
                    />
                  </FormField>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <FormField label="工作年限">
                      <StepperNumberInput value={cYears} onChange={setCYears} min={0} max={30} unit="年" />
                    </FormField>
                    <FormField label="毕业院校">
                      <input aria-label="毕业院校" value={cSchool} onChange={(e) => setCSchool(e.target.value)} placeholder="如：西安邮电大学" className="oa-input w-full" />
                    </FormField>
                    <FormField label="上家单位">
                      <input aria-label="上家单位" value={cLastCo} onChange={(e) => setCLastCo(e.target.value)} placeholder="如：深信服/奇安信" className="oa-input w-full" />
                    </FormField>
                  </div>

                  <FormField label="持有原厂认证（多选）">
                    <VendorPickerGrid
                      vendors={VENDOR_CERT_CHOICES}
                      selected={cVendors}
                      onChange={setCVendors}
                      multiple
                    />
                  </FormField>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField label="专业">
                      <input aria-label="专业" value={cMajor} onChange={(e) => setCMajor(e.target.value)} className="oa-input w-full" />
                    </FormField>
                    <FormField label="电话">
                      <input aria-label="电话" type="tel" value={cPhone} onChange={(e) => setCPhone(e.target.value)} className="oa-input w-full" />
                    </FormField>
                  </div>
                  <FormField label="简历摘要">
                    <textarea aria-label="简历摘要" rows={3} value={cResume} onChange={(e) => setCResume(e.target.value)} className="oa-input w-full" />
                  </FormField>
                  <FormField label="资质与核心成果补充">
                    <input aria-label="资质与核心成果补充"
                      value={cCertText}
                      onChange={(e) => setCCertText(e.target.value)}
                      placeholder="如：持深信服 SCSP + CISP，有 3 家头部制造企业防泄密落地案例"
                      className="oa-input w-full"
                    />
                  </FormField>
                </div>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>

      <CandidateInterviewDrawer
        candidate={activeInterviewCand}
        onOnboard={setOnboardTargetId}
        onClose={() => setInterviewCandId(null)}
      />

      <Modal
        open={Boolean(onboardTargetCand)}
        onClose={() => !onboarding && setOnboardTargetId(null)}
        title={onboardTargetCand ? `Offer 一键转入职 · ${onboardTargetCand.name}` : ''}
        icon={<UserCheck className="h-4 w-4" />}
        tone="emerald"
        maxWidthClass="max-w-lg"
        footerLeft="确认后生成员工 360° 档案、考勤台账与电子工资条"
        footer={
          <>
            <button
              type="button"
              disabled={onboarding}
              onClick={() => setOnboardTargetId(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={onboarding}
              onClick={handleConfirmOnboard}
              className="oa-btn-brand text-xs"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {onboarding ? '办理中…' : '确认办理入职'}
            </button>
          </>
        }
      >
        {onboardTargetCand && (
          <div className="space-y-4 text-xs">
            <LivePreviewStrip
              tone="emerald"
              icon={<AvatarChip name={onboardTargetCand.name} size="sm" />}
              title={`${onboardTargetCand.name} · ${onboardTargetCand.applyTitle}`}
              detail={onboardTargetCand.dept}
            />
            <label className="block space-y-1.5 text-slate-700">
              <span>录用月薪（元）</span>
              <input className="oa-input w-full tabular-nums" type="number" min="0" step="0.01"
                disabled={onboarding}
                value={offerSalary} onChange={(e) => setOfferSalary(e.target.value)} />
            </label>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
              <div>
                <div className="text-[11px] text-slate-400">学历与院校</div>
                <div className="mt-0.5 font-semibold text-slate-800">
                  {onboardTargetCand.education} · {onboardTargetCand.school}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">
                  {canViewAllSalaries ? '期望薪资' : '主面官'}
                </div>
                <div className="mt-0.5 font-semibold text-slate-800 tabular-nums">
                  {canViewAllSalaries
                    ? onboardTargetCand.expectedSalaryK
                    : onboardTargetCand.interviewer}
                </div>
              </div>
              <div className="col-span-2">
                <div className="mb-1.5 text-[11px] text-slate-400">自动转入档案的原厂认证</div>
                <div className="flex flex-wrap gap-1.5">
                  {onboardTargetCand.vendorCerts.length > 0 ? (
                    onboardTargetCand.vendorCerts.map((v) => (
                      <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                    ))
                  ) : (
                    <span className="text-slate-500">基础学历与岗位履历归档</span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={open360AfterOnboard}
              onClick={() => setOpen360AfterOnboard((v) => !v)}
              className="flex w-full items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-left transition hover:bg-[#FAFBFD]"
            >
              <span className="font-medium text-slate-700">
                办结入职后立即打开 {onboardTargetCand.name} 的 360° 员工档案
              </span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  open360AfterOnboard ? 'bg-[#0F8A5F]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                    open360AfterOnboard ? 'translate-x-[18px]' : 'translate-x-[3px]'
                  }`}
                />
              </span>
            </button>
          </div>
        )}
      </Modal>

      <Employee360Drawer />
    </PageShell>
  );
};

/* ============================================================================
 * 3. 假勤管理系统 —— 动态工作日历出勤健康追踪 + 外勤联动 + 请休假/重保审批
 * ========================================================================== */
type AttendanceCellKind = 'normal' | 'onsite' | 'overtime' | 'leave';
type AttendanceSpotlight = 'all' | AttendanceCellKind;

interface AttendanceDayMeta {
  idx: number;
  day: number;
  month: number;
  dateStr: string;
  weekday: string;
  isToday: boolean;
  isMakeupWorkday?: boolean;
  holidayLabel?: string;
}

interface MonthHolidayTag {
  date: string;
  day: number;
  label: string;
}

interface CalendarWeekBucket {
  key: string;
  label: string;
  range: string;
  indices: number[];
}

interface AttendanceDayCell {
  kind: AttendanceCellKind;
  detail: string;
}

interface EnrichedAttendanceRow extends HrAttendanceSummary {
  onsiteDays: number;
  rate: number;
  calendarCells: AttendanceDayCell[];
}

interface AttendanceSummaryCounts {
  normal: number;
  onsite: number;
  overtime: number;
  leave: number;
}

interface AttendanceTipState {
  empName: string;
  dept: string;
  track: HrRoleTrack;
  day: AttendanceDayMeta;
  kind: AttendanceCellKind;
  detail: string;
  rect: DOMRect;
}

const WEEKDAY_LABELS_CN = ['日', '一', '二', '三', '四', '五', '六'];

function buildMonthCalendarData(
  yearMonth: string,
  calendarDays: WorkCalendarDay[],
  todayStr: string
): {
  year: number;
  month: number;
  workdays: AttendanceDayMeta[];
  monthHolidays: MonthHolidayTag[];
  weeks: CalendarWeekBucket[];
  teamMonthTracker: TrackerItem[];
} {
  const [yPart, mPart] = yearMonth.split('-').map(Number);
  const year = Number.isFinite(yPart) && yPart >= 2020 ? yPart : Number(todayStr.slice(0, 4)) || 2026;
  const month = Number.isFinite(mPart) && mPart >= 1 && mPart <= 12 ? mPart : Number(todayStr.slice(5, 7)) || 12;
  const daysInMonth = new Date(year, month, 0).getDate();
  const overrideMap = new Map<string, WorkCalendarDay>();
  calendarDays.forEach((d) => {
    if (d && d.date) overrideMap.set(d.date, d);
  });

  const workdays: AttendanceDayMeta[] = [];
  const monthHolidays: MonthHolidayTag[] = [];
  const pad2 = (n: number) => String(n).padStart(2, '0');

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${pad2(month)}-${pad2(day)}`;
    const dow = new Date(year, month - 1, day).getDay();
    const override = overrideMap.get(dateStr);

    if (override?.dayType === 'HOLIDAY') {
      monthHolidays.push({ date: dateStr, day, label: override.label || '法定节假日' });
      continue;
    }

    const isWeekend = dow === 0 || dow === 6;
    const isMakeupWorkday = override?.dayType === 'WORKDAY';
    if (isWeekend && !isMakeupWorkday) {
      continue;
    }

    workdays.push({
      idx: workdays.length,
      day,
      month,
      dateStr,
      weekday: WEEKDAY_LABELS_CN[dow],
      isToday: dateStr === todayStr,
      isMakeupWorkday,
      holidayLabel: isMakeupWorkday ? override?.label || '调休上班' : undefined,
    });
  }

  // 按自然周将当月工作日分组，供手机端按周切换
  const weeks: CalendarWeekBucket[] = [];
  let currentIndices: number[] = [];
  workdays.forEach((d, idx) => {
    if (idx > 0 && d.weekday === '一' && currentIndices.length > 0) {
      const first = workdays[currentIndices[0]];
      const last = workdays[currentIndices[currentIndices.length - 1]];
      weeks.push({
        key: `w${weeks.length + 1}`,
        label: `第${weeks.length + 1}周`,
        range: `${month}/${first.day}-${last.day}`,
        indices: currentIndices,
      });
      currentIndices = [idx];
    } else {
      currentIndices.push(idx);
    }
  });
  if (currentIndices.length > 0) {
    const first = workdays[currentIndices[0]];
    const last = workdays[currentIndices[currentIndices.length - 1]];
    weeks.push({
      key: `w${weeks.length + 1}`,
      label: `第${weeks.length + 1}周`,
      range: `${month}/${first.day}-${last.day}`,
      indices: currentIndices,
    });
  }

  const teamMonthTracker: TrackerItem[] = workdays.map((d, i) => {
    const dateLabel = `${month}月${d.day}日`;
    if (d.isMakeupWorkday) {
      return {
        id: `d-${d.dateStr}`,
        label: dateLabel,
        status: 'amber',
        detail: `${d.holidayLabel || '调休上班'} · 全员出勤`,
      };
    }
    if ((i + 1) === 9 || (i + 1) === 16) {
      return { id: `d-${d.dateStr}`, label: dateLabel, status: 'amber', detail: '含 1 人请休假备案' };
    }
    if ((i + 1) % 4 === 0 || (i + 1) === 18) {
      return {
        id: `d-${d.dateStr}`,
        label: dateLabel,
        status: 'brand',
        detail: '大客户现场外勤 / 交付高峰',
      };
    }
    return { id: `d-${d.dateStr}`, label: dateLabel, status: 'emerald', detail: '全员正常出勤' };
  });

  return { year, month, workdays, monthHolidays, weeks, teamMonthTracker };
}

const ATT_CELL_STYLE: Record<
  AttendanceCellKind,
  { label: string; dot: string; tile: string; badge: string; short: string }
> = {
  normal: {
    label: '正常在岗',
    dot: 'bg-[#0F8A5F]',
    tile: 'bg-emerald-50/85 ring-1 ring-inset ring-emerald-200/75 hover:bg-emerald-100 hover:ring-emerald-300',
    badge: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
    short: '',
  },
  onsite: {
    label: '客户现场外勤',
    dot: 'bg-[#2356D8]',
    tile: 'bg-[#2356D8] text-white shadow-[0_1px_2px_rgba(35,86,216,0.28)] hover:bg-[#1B44B0]',
    badge: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    short: '外',
  },
  overtime: {
    label: '项目重保/加班',
    dot: 'bg-[#4338CA]',
    tile: 'bg-[#4338CA] text-white shadow-[0_1px_2px_rgba(67,56,202,0.28)] hover:bg-[#3730A3]',
    badge: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
    short: '保',
  },
  leave: {
    label: '请休假/异常',
    dot: 'bg-[#D97706]',
    tile: 'bg-[#D97706] text-white shadow-[0_1px_2px_rgba(217,119,6,0.28)] hover:bg-[#B45309]',
    badge: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
    short: '假',
  },
};

function buildEmployeeWorkdayCells(
  row: HrAttendanceSummary & { onsiteDays: number },
  requests: HrLeaveRequest[],
  workdays: AttendanceDayMeta[]
): AttendanceDayCell[] {
  const total = Math.max(1, workdays.length);
  const seed = Number(row.empId.replace(/\D/g, '')) || 1;
  const cells: AttendanceDayCell[] = workdays.map((d) => ({
    kind: 'normal',
    detail: d.isMakeupWorkday ? `9:00 调休打卡 · ${d.holidayLabel || '周末调休上班'}` : '9:00 正常打卡 · 满勤在岗',
  }));

  const onsiteTarget = Math.min(Math.min(12, total), Math.max(0, Math.round(row.onsiteDays)));
  for (let k = 0; k < onsiteTarget; k++) {
    const pos = (seed * 3 + k * 2) % total;
    cells[pos] = {
      kind: 'onsite',
      detail:
        row.track === '交付售后'
          ? '客户机房现场驻点实施与巡检'
          : row.track === '售前方案'
          ? '客户现场架构交流与 POC 演示'
          : '重点客户上门拜访与商机推进',
    };
  }

  const otDays = Math.min(5, Math.floor(row.overtimeHours / 6));
  for (let k = 0; k < otDays; k++) {
    const pos = (seed * 5 + k * 4 + 3) % total;
    cells[pos] = {
      kind: 'overtime',
      detail: `重保值守与专项攻坚（本月累计 ${row.overtimeHours} 小时）`,
    };
  }

  const leaveCount = Math.min(3, Math.ceil(row.leaveDays) + row.lateCount);
  for (let k = 0; k < leaveCount; k++) {
    const pos = (19 + seed + k * 2) % total;
    cells[pos] = {
      kind: 'leave',
      detail: row.leaveDays > 0 ? '已审批年假 / 调休备案' : '外勤途中报备晚到',
    };
  }

  requests
    .filter((r) => r.empName === row.empName)
    .forEach((r) => {
      const idx = workdays.findIndex(
        (d) => d.dateStr >= r.startDate && d.dateStr <= r.endDate
      );
      if (idx >= 0) {
        const kind: AttendanceCellKind =
          r.type === '客户现场驻场'
            ? 'onsite'
            : r.type === '周末重保加班'
            ? 'overtime'
            : 'leave';
        cells[idx] = { kind, detail: `${r.type} · ${r.reason}` };
      }
    });

  return cells;
}

function buildEmpMiniStrip(
  empId: string,
  calendarCells: AttendanceDayCell[],
  workdays: AttendanceDayMeta[]
): TrackerItem[] {
  const recentDays = workdays.slice(-10);
  const offset = workdays.length - recentDays.length;
  return recentDays.map((day, idx) => {
    const cell = calendarCells[offset + idx] || { kind: 'normal' as const, detail: '正常在岗' };
    const status: TrackerItem['status'] =
      cell.kind === 'onsite'
        ? 'brand'
        : cell.kind === 'leave'
        ? 'amber'
        : cell.kind === 'overtime'
        ? 'brand'
        : 'emerald';
    return {
      id: `${empId}-${day.dateStr}`,
      label: `${day.month}/${day.day}`,
      status,
      detail: cell.detail,
    };
  });
}

const AttendanceCellTooltip: React.FC<{ tip: AttendanceTipState }> = ({ tip }) => {
  const width = 264;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const left = Math.max(12, Math.min(vw - width - 12, tip.rect.left + tip.rect.width / 2 - width / 2));
  const placeBelow = tip.rect.top < 140;
  const top = placeBelow ? tip.rect.bottom + 8 : tip.rect.top - 8;
  const meta = ATT_CELL_STYLE[tip.kind];

  return createPortal(
    <motion.div
      initial={{ opacity: 0, y: placeBelow ? -4 : 4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13 }}
      style={{
        position: 'fixed',
        left,
        top,
        width,
        transform: placeBelow ? 'translateY(0)' : 'translateY(-100%)',
        zIndex: 80,
      }}
      className="pointer-events-none rounded-xl border border-[#DCE3EE] bg-white/95 p-3 text-xs shadow-[0_12px_32px_rgba(15,23,42,0.14)] backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
          <span>{tip.empName}</span>
          <span className="font-mono text-[11px] font-normal text-slate-400">
            {tip.day.month}/{tip.day.day} 周{tip.day.weekday}
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${meta.badge}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
          {meta.label}
        </span>
      </div>
      <div className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{tip.detail}</div>
      <div className="mt-1.5 border-t border-[#EDF2F7] pt-1.5 text-[10.5px] text-slate-400">
        {tip.dept} · 点击格子登记当日外勤/假勤
      </div>
    </motion.div>,
    document.body
  );
};

const MonthlyAttendanceCalendar: React.FC<{
  year: number;
  month: number;
  workdays: AttendanceDayMeta[];
  monthHolidays: MonthHolidayTag[];
  weeks: CalendarWeekBucket[];
  rows: EnrichedAttendanceRow[];
  summaryCounts: AttendanceSummaryCounts;
  dailyActiveCounts: number[];
  onOpenEmployee: (empName: string) => void;
  onQuickRegister: (dateStr: string) => void;
}> = ({
  year,
  month,
  workdays,
  monthHolidays,
  weeks,
  rows,
  summaryCounts,
  dailyActiveCounts,
  onOpenEmployee,
  onQuickRegister,
}) => {
  const { isMobile } = useViewport();
  const [spotlight, setSpotlight] = useState<AttendanceSpotlight>('all');
  const [mobileWeek, setMobileWeek] = useState<string>('w1');
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [tip, setTip] = useState<AttendanceTipState | null>(null);

  useEffect(() => {
    const todayIdx = workdays.findIndex((d) => d.isToday);
    const matchedWeek =
      todayIdx >= 0 ? weeks.find((w) => w.indices.includes(todayIdx)) : weeks[0];
    if (matchedWeek) setMobileWeek(matchedWeek.key);
  }, [workdays, weeks]);

  const deptGroups = useMemo(() => {
    const gMap = new Map<string, EnrichedAttendanceRow[]>();
    rows.forEach((r) => {
      const list = gMap.get(r.dept) || [];
      list.push(r);
      gMap.set(r.dept, list);
    });
    return Array.from(gMap.entries()).map(([dept, members]) => ({ dept, members }));
  }, [rows]);

  const allCollapsed = deptGroups.length > 0 && deptGroups.every((g) => collapsedDepts[g.dept]);
  const activeWeekMeta = weeks.find((w) => w.key === mobileWeek) || weeks[0] || {
    key: 'w1',
    label: '第1周',
    range: '',
    indices: [],
  };
  const mobileWeekDays = activeWeekMeta.indices
    .map((i) => workdays[i])
    .filter((d): d is AttendanceDayMeta => Boolean(d));
  const desktopGridCols = `188px repeat(${Math.max(1, workdays.length)}, minmax(0, 1fr)) 78px`;

  return (
    <div className="mx-3 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:mx-4 lg:mx-6">
      <div className="flex flex-col gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC]/85 px-3.5 py-3 sm:px-5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/75">
              <CalendarDays className="h-3.5 w-3.5" />
            </span>
            <span className="truncate text-[13px] font-semibold text-slate-900 sm:text-[13.5px]">
              {year} 年 {month} 月全员出勤与外勤日历
            </span>
            <span className="shrink-0 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] tabular-nums">
              {rows.length}人 × {workdays.length}日
            </span>
            {monthHolidays.slice(0, 3).map((h) => (
              <span
                key={h.date}
                className="hidden shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200/80 sm:inline-flex"
              >
                休 {month}/{h.day} {h.label}
              </span>
            ))}
            {monthHolidays.length > 3 && (
              <span className="hidden shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-[#DC2626] sm:inline-flex">
                共 {monthHolidays.length} 天法定假日
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              const next: Record<string, boolean> = {};
              if (!allCollapsed) deptGroups.forEach((g) => (next[g.dept] = true));
              setCollapsedDepts(next);
            }}
            title={allCollapsed ? '展开全部部门' : '收起全部部门'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-500 transition hover:text-[#2356D8] xl:hidden"
          >
            {allCollapsed ? (
              <ChevronsUpDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronsDownUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden xl:flex-wrap xl:overflow-visible xl:pb-0">
          {(
            [
              { key: 'all', label: '全部', count: rows.length * workdays.length, dot: 'bg-slate-400' },
              { key: 'normal', label: '正常', count: summaryCounts.normal, dot: 'bg-[#0F8A5F]' },
              { key: 'onsite', label: '外勤', count: summaryCounts.onsite, dot: 'bg-[#2356D8]' },
              { key: 'overtime', label: '重保', count: summaryCounts.overtime, dot: 'bg-[#4338CA]' },
              { key: 'leave', label: '休假', count: summaryCounts.leave, dot: 'bg-[#D97706]' },
            ] as const
          ).map((opt) => {
            const active = spotlight === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => setSpotlight(opt.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium transition active:scale-[0.97] ${
                  active
                    ? 'bg-[#2356D8] text-white shadow-[0_1px_2px_rgba(35,86,216,0.25)]'
                    : 'bg-white text-slate-600 ring-1 ring-inset ring-[#E2E8F0] hover:border-[#2356D8] hover:text-slate-900'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-white' : opt.dot}`} />
                <span>{opt.label}</span>
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    active ? 'text-white/85' : 'text-slate-400'
                  }`}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              const next: Record<string, boolean> = {};
              if (!allCollapsed) deptGroups.forEach((g) => (next[g.dept] = true));
              setCollapsedDepts(next);
            }}
            title={allCollapsed ? '展开全部部门' : '收起全部部门'}
            className="ml-1 hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-500 transition hover:text-[#2356D8] xl:inline-flex"
          >
            {allCollapsed ? (
              <ChevronsUpDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronsDownUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* 手机端 (<768px)：按周切换大触控格子矩阵 */}
      {isMobile ? (
        <div className="p-3">
          {weeks.length > 0 && (
            <SegmentedTabs
              layoutId="hr-att-local-week-tabs"
              value={mobileWeek}
              onChange={setMobileWeek}
              className="mb-3 w-full"
              options={weeks.map((w) => ({
                value: w.key,
                label: w.label,
              }))}
            />
          )}
          <div className="overflow-hidden rounded-lg border border-[#E2E8F0]">
            <div
              className="grid items-center border-b border-[#DCE3EE] bg-[#FAFBFD] px-2.5 py-2 text-[10.5px] font-semibold text-slate-400"
              style={{
                gridTemplateColumns: `112px repeat(${Math.max(1, mobileWeekDays.length)}, minmax(0, 1fr))`,
              }}
            >
              <div className="flex items-center gap-1 text-slate-500">
                <span>成员</span>
                <span className="font-mono text-[9.5px] font-normal text-slate-400 tabular-nums">
                  {activeWeekMeta.range}
                </span>
              </div>
              {mobileWeekDays.map((d) => (
                <div
                  key={d.dateStr}
                  className={`flex flex-col items-center leading-tight tabular-nums ${
                    d.isToday ? 'text-[#2356D8]' : ''
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10.5px] ${
                      d.isToday
                        ? 'bg-[#2356D8] font-bold text-white'
                        : d.isMakeupWorkday
                        ? 'bg-amber-50 font-bold text-[#B45309]'
                        : 'text-slate-700'
                    }`}
                  >
                    {d.day}
                  </span>
                  <span className="mt-0.5 text-[9.5px] font-normal">
                    {d.isMakeupWorkday ? '班' : `周${d.weekday}`}
                  </span>
                </div>
              ))}
            </div>

            <div className="divide-y divide-[#EDF2F7]">
              {deptGroups.map(({ dept, members }) => {
                const collapsed = Boolean(collapsedDepts[dept]);
                return (
                  <div key={dept}>
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      onClick={() =>
                        setCollapsedDepts((prev) => ({ ...prev, [dept]: !prev[dept] }))
                      }
                      className="flex w-full items-center justify-between bg-[#F8FAFC] px-3 py-1.5 text-left text-[11px] font-semibold text-slate-600"
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <ChevronRight
                          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                            collapsed ? '' : 'rotate-90'
                          }`}
                        />
                        <span className="truncate">{dept.replace(/（.*?）/g, '')}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] font-normal text-slate-400 tabular-nums">
                        {members.length}人 · {members.reduce((s, m) => s + m.onsiteDays, 0)}d外勤
                      </span>
                    </button>

                    {!collapsed &&
                      members.map((row) => {
                        const days = row.calendarCells;
                        return (
                          <div
                            key={row.empId}
                            className="grid items-center border-t border-[#F1F5F9] px-2.5 py-2"
                            style={{
                              gridTemplateColumns: `112px repeat(${Math.max(1, mobileWeekDays.length)}, minmax(0, 1fr))`,
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => onOpenEmployee(row.empName)}
                              className="flex min-w-0 items-center gap-1.5 text-left"
                            >
                              <AvatarChip name={row.empName} size="sm" />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-slate-800">
                                  {row.empName}
                                </div>
                                <div className="font-mono text-[9.5px] text-slate-400 tabular-nums">
                                  {row.onsiteDays}d / {row.overtimeHours}h
                                </div>
                              </div>
                            </button>

                            {mobileWeekDays.map((d) => {
                              const cell = days[d.idx] || { kind: 'normal' as const, detail: '正常在岗' };
                              const style = ATT_CELL_STYLE[cell.kind];
                              const dimmed = spotlight !== 'all' && spotlight !== cell.kind;
                              return (
                                <div key={d.dateStr} className="flex justify-center px-0.5">
                                  <button
                                    type="button"
                                    onClick={() => onQuickRegister(d.dateStr)}
                                    aria-label={`${row.empName} ${d.month}/${d.day} ${style.label}`}
                                    className={`flex h-8 w-8 items-center justify-center rounded-md text-[11px] font-bold transition active:scale-95 ${
                                      style.tile
                                    } ${dimmed ? 'opacity-15' : 'opacity-100'} ${
                                      d.isToday ? 'ring-2 ring-[#2356D8] ring-offset-1' : ''
                                    }`}
                                  >
                                    {cell.kind === 'normal' ? (
                                      <span className="h-2 w-2 rounded-full bg-[#0F8A5F]/65" />
                                    ) : (
                                      style.short
                                    )}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
      /* 平板与桌面 (>=768px)：冻结左侧成员列 + 动态工作日完整矩阵 */
      <div className="relative">
      <div className="overflow-x-auto">
        <div className="min-w-[960px] text-xs">
          <div
            style={{ gridTemplateColumns: desktopGridCols }}
            className="grid items-center border-b border-[#DCE3EE] bg-[#FAFBFD] pr-3 text-[10.5px] font-semibold text-slate-400"
          >
            <div className="sticky left-0 z-10 bg-[#FAFBFD] py-2 pl-5 pr-2 text-slate-500 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:shadow-none">
              部门 / 成员
            </div>
            {workdays.map((d) => {
              const isWeekStart = d.weekday === '一' && d.idx > 0;
              return (
                <div
                  key={d.dateStr}
                  title={d.holidayLabel || undefined}
                  className={`flex flex-col items-center py-2 leading-tight tabular-nums ${
                    isWeekStart ? 'border-l border-[#E2E8F0]' : ''
                  } ${d.isToday ? 'text-[#2356D8]' : d.isMakeupWorkday ? 'text-[#B45309]' : ''}`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10.5px] ${
                      d.isToday
                        ? 'bg-[#2356D8] font-bold text-white shadow-sm'
                        : d.isMakeupWorkday
                        ? 'bg-amber-50 font-bold text-[#B45309] ring-1 ring-amber-200'
                        : 'text-slate-700'
                    }`}
                  >
                    {d.day}
                  </span>
                  <span className="mt-0.5 text-[9.5px] font-normal">
                    {d.isMakeupWorkday ? '班' : d.weekday}
                  </span>
                </div>
              );
            })}
            <div className="py-2 pr-1 text-right text-slate-500">外勤/加班</div>
          </div>

          <div className="divide-y divide-[#EDF2F7]">
            {deptGroups.map(({ dept, members }) => {
              const collapsed = Boolean(collapsedDepts[dept]);
              return (
                <div key={dept}>
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() =>
                      setCollapsedDepts((prev) => ({ ...prev, [dept]: !prev[dept] }))
                    }
                    className="flex w-full items-center justify-between bg-[#F8FAFC]/80 px-5 py-1.5 text-left text-[11px] font-semibold text-slate-600 transition hover:bg-[#F1F5F9]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ChevronRight
                        className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                          collapsed ? '' : 'rotate-90'
                        }`}
                      />
                      <span>{dept}</span>
                      <span className="rounded-full bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 ring-1 ring-inset ring-[#E2E8F0]">
                        {members.length} 人
                      </span>
                    </span>
                    <span className="font-mono text-[10.5px] font-normal text-slate-400 tabular-nums">
                      外勤 {members.reduce((s, m) => s + m.onsiteDays, 0)} 天 · 加班{' '}
                      {members.reduce((s, m) => s + m.overtimeHours, 0)} h
                    </span>
                  </button>

                  {!collapsed &&
                    members.map((row) => {
                      const days = row.calendarCells;
                      return (
                        <div
                          key={row.empId}
                          style={{ gridTemplateColumns: desktopGridCols }}
                          className="grid items-center border-t border-[#F1F5F9] pr-3 transition-colors hover:bg-[#F5F8FF]/65"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenEmployee(row.empName)}
                            className="sticky left-0 z-10 flex items-center gap-2 bg-white py-1.5 pl-5 pr-2 text-left shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] transition hover:text-[#2356D8] lg:bg-transparent lg:shadow-none"
                          >
                            <AvatarChip name={row.empName} size="sm" />
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-800">
                                {row.empName}
                              </div>
                              <div className="truncate text-[10px] text-slate-400">{row.track}</div>
                            </div>
                          </button>

                          {workdays.map((d, di) => {
                            const cell = days[di] || { kind: 'normal' as const, detail: '正常在岗' };
                            const style = ATT_CELL_STYLE[cell.kind];
                            const dimmed = spotlight !== 'all' && spotlight !== cell.kind;
                            const isWeekStart = d.weekday === '一' && d.idx > 0;
                            return (
                              <div
                                key={d.dateStr}
                                className={`flex justify-center px-[2.5px] py-1.5 ${
                                  isWeekStart ? 'border-l border-[#EDF2F7]' : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-label={`${row.empName} ${d.month}月${d.day}日 ${style.label}，登记假勤或外勤`}
                                  onFocus={(e) => setTip({
                                    empName: row.empName, dept: row.dept, track: row.track, day: d,
                                    kind: cell.kind, detail: cell.detail, rect: e.currentTarget.getBoundingClientRect(),
                                  })}
                                  onBlur={() => setTip(null)}
                                  onClick={() => { setTip(null); onQuickRegister(d.dateStr); }}
                                  onMouseEnter={(e) =>
                                    setTip({
                                      empName: row.empName,
                                      dept: row.dept,
                                      track: row.track,
                                      day: d,
                                      kind: cell.kind,
                                      detail: cell.detail,
                                      rect: e.currentTarget.getBoundingClientRect(),
                                    })
                                  }
                                  onMouseLeave={() => setTip(null)}
                                  className={`flex h-6 w-full max-w-[26px] items-center justify-center rounded-[5px] text-[10px] font-bold transition-all duration-150 hover:scale-110 ${
                                    style.tile
                                  } ${dimmed ? 'opacity-15' : 'opacity-100'} ${
                                    d.isToday ? 'ring-2 ring-[#2356D8] ring-offset-1' : ''
                                  }`}
                                >
                                  {cell.kind === 'normal' ? (
                                    <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]/60" />
                                  ) : (
                                    style.short
                                  )}
                                </button>
                              </div>
                            );
                          })}

                          <div className="py-1.5 pr-1 text-right font-mono text-[10.5px] tabular-nums">
                            <span className="font-semibold text-[#2356D8]">{row.onsiteDays}d</span>
                            <span className="mx-0.5 text-slate-300">/</span>
                            <span
                              className={
                                row.overtimeHours >= 20
                                  ? 'font-bold text-[#B45309]'
                                  : 'text-[#0F8A5F]'
                              }
                            >
                              {row.overtimeHours}h
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>

          <div
            style={{ gridTemplateColumns: desktopGridCols }}
            className="grid items-center border-t border-[#DCE3EE] bg-[#F8FAFC] pr-3 text-[10px] font-mono tabular-nums"
          >
            <div className="sticky left-0 z-10 bg-[#F8FAFC] py-2 pl-5 pr-2 font-sans text-[11px] font-semibold text-slate-500 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:shadow-none">
              日外勤 / 重保人数
            </div>
            {workdays.map((d, di) => {
              const cnt = dailyActiveCounts[di] || 0;
              const isWeekStart = d.weekday === '一' && d.idx > 0;
              return (
                <div
                  key={d.dateStr}
                  className={`flex justify-center py-2 ${
                    isWeekStart ? 'border-l border-[#E2E8F0]' : ''
                  }`}
                >
                  <span
                    className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded px-1 font-semibold ${
                      cnt >= 5
                        ? 'bg-[#EEF3FF] text-[#1D46B8]'
                        : cnt > 0
                        ? 'text-slate-600'
                        : 'text-slate-300'
                    }`}
                  >
                    {cnt}
                  </span>
                </div>
              );
            })}
            <div className="py-2 pr-1 text-right font-semibold text-slate-600">
              {summaryCounts.onsite + summaryCounts.overtime} 人次
            </div>
          </div>
        </div>
      </div>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 z-20 w-6 bg-gradient-to-l from-white/95 to-transparent xl:hidden"
      />
      </div>
      )}

      <AnimatePresence>{tip && <AttendanceCellTooltip tip={tip} />}</AnimatePresence>
    </div>
  );
};

function HrSyncNotice({ retry }: { retry: () => void }) {
  const { syncStatus } = useHRStore();
  if (syncStatus === 'error') {
    return (
      <PageShell>
        <div role="status" className="mx-3 my-6 rounded-xl border border-[#E2E8F0] bg-white px-5 py-10 text-center sm:mx-4 lg:mx-6">
          <div className="text-sm font-semibold text-slate-800">人事数据加载失败</div>
          <div className="mt-1 text-xs text-slate-400">请检查网络连接后重试</div>
          <button type="button" className="oa-btn-brand mt-4 h-8 text-xs active:scale-[0.98]" onClick={retry}>
            重新加载
          </button>
        </div>
      </PageShell>
    );
  }
  return (
    <PageShell>
      <div className="space-y-3 p-3 sm:p-4 lg:px-6" role="status" aria-busy="true">
        <div className="h-12 animate-pulse rounded-xl border border-[#E2E8F0] bg-white" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-[#E2E8F0] bg-white p-4">
              <div className="h-3 w-20 rounded bg-slate-200/80" />
              <div className="mt-3 h-6 w-24 rounded bg-slate-100" />
            </div>
          ))}
        </div>
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center justify-between gap-4 border-b border-[#EDF2F7] px-4 py-3.5 last:border-b-0">
              <div className="h-4 w-44 animate-pulse rounded bg-slate-200/75" />
              <div className="h-4 w-28 animate-pulse rounded bg-slate-100" />
              <div className="h-5 w-16 animate-pulse rounded-full bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    </PageShell>
  );
}

export const AttendancePage: React.FC = () => {
  const remote = isRemoteApiMode();
  const { user, projects, getVisibleHubRows, pushToast } = useOAStore();
  const deliveries = useMemo(() => getVisibleHubRows('projectDelivery'), [getVisibleHubRows]);
  const {
    employees,
    attendanceList,
    leaveRequests,
    getLiveOaMetrics,
    openEmployee360,
    submitLeaveRequest,
    decideLeaveRequest,
    syncStatus,
    serverCanManageCompensation,
    refreshHrView,
  } = useHRStore();

  useEffect(() => {
    refreshHrView('attendance');
  }, [refreshHrView]);

  const todayStr = getTodayStr();
  const [selectedMonth, setSelectedMonth] = useState<string>(() => todayStr.slice(0, 7));
  const selectedYear = Number(selectedMonth.slice(0, 4)) || new Date().getFullYear();
  const [calendarDays, setCalendarDays] = useState<WorkCalendarDay[]>([]);
  const [annualLeaveTiers, setAnnualLeaveTiers] = useState<Array<{ minYears: number; days: number }>>([
    { minYears: 1, days: 5 },
    { minYears: 10, days: 10 },
    { minYears: 20, days: 15 },
  ]);

  useEffect(() => {
    let active = true;
    const loadHrLeaveRules = async () => {
      if (!remote) {
        try {
          const raw = localStorage.getItem('zhonganoa_hr_rules_v1');
          if (raw) {
            const parsed = JSON.parse(raw) as Partial<HrRuleSet>;
            if (active && Array.isArray(parsed.annualLeaveTiers) && parsed.annualLeaveTiers.length > 0) {
              setAnnualLeaveTiers(parsed.annualLeaveTiers);
            }
          }
        } catch {
          // 忽略本地异常
        }
        return;
      }
      try {
        const res = await request<Partial<HrRuleSet>>('/rules/public/hr');
        if (active && Array.isArray(res.data?.annualLeaveTiers) && res.data.annualLeaveTiers.length > 0) {
          setAnnualLeaveTiers(res.data.annualLeaveTiers);
        }
      } catch {
        // 保持默认年假阶梯
      }
    };
    void loadHrLeaveRules();
    return () => {
      active = false;
    };
  }, [remote]);

  const annualLeaveTierHint = useMemo(() => {
    const sorted = [...annualLeaveTiers].sort((a, b) => a.minYears - b.minYears);
    return sorted.map((t) => `${t.minYears}年${t.days}天`).join(' / ');
  }, [annualLeaveTiers]);

  const currentUserAnnualEntitlement = useMemo(() => {
    const selfEmp = employees.find(
      (e) =>
        (user?.id && e.id === user.id) ||
        (user?.name && e.name === user.name)
    );
    if (!selfEmp) return null;
    const sorted = [...annualLeaveTiers].sort((a, b) => b.minYears - a.minYears);
    const matched = sorted.find((t) => selfEmp.workYears >= t.minYears);
    return { workYears: selfEmp.workYears, days: matched?.days ?? 0 };
  }, [employees, user?.id, user?.name, annualLeaveTiers]);

  useEffect(() => {
    let active = true;
    const loadCalendar = async () => {
      if (!remote) {
        try {
          const raw = localStorage.getItem(`zhonganoa_work_calendar_v1_${selectedYear}`);
          if (raw) {
            const parsed = JSON.parse(raw) as Partial<WorkCalendarPayload>;
            if (active && Array.isArray(parsed.days)) {
              setCalendarDays(parsed.days);
              return;
            }
          }
        } catch {
          // 忽略本地异常
        }
        if (active) setCalendarDays([]);
        return;
      }
      try {
        const res = await request<WorkCalendarPayload>(`/rules/public/calendar?year=${selectedYear}`);
        if (active && Array.isArray(res.data?.days)) {
          setCalendarDays(res.data.days);
        }
      } catch {
        if (active) setCalendarDays([]);
      }
    };
    void loadCalendar();
    return () => {
      active = false;
    };
  }, [remote, selectedYear]);

  const monthCal = useMemo(
    () => buildMonthCalendarData(selectedMonth, calendarDays, todayStr),
    [selectedMonth, calendarDays, todayStr]
  );

  const [tab, setTab] = useState<'calendar' | 'monthly' | 'requests'>(remote ? 'monthly' : 'calendar');
  const [keyword, setKeyword] = useState('');
  const [mobileHealthOpen, setMobileHealthOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');
  const [reqOpen, setReqOpen] = useState(false);
  const [rType, setRType] = useState<'年假' | '事假' | '调休' | '客户现场驻场' | '周末重保加班'>('客户现场驻场');
  const [rStart, setRStart] = useState(() => todayStr);
  const [rEnd, setREnd] = useState(() => todayStr);
  const [rDays, setRDays] = useState(1);
  const [rReason, setRReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const submitDecision = async (id: string, decision: '已通过' | '驳回') => {
    if (deciding) return;
    setDeciding(id);
    try {
      await decideLeaveRequest(id, decision);
    } catch {
      pushToast('审批失败，请重试', 'error');
    } finally {
      setDeciding(null);
    }
  };
  const invalidRange = !rStart || !rEnd || rEnd < rStart;
  const pendingCount = leaveRequests.filter((r) => r.status === '待处理').length;
  const fullAttCount = attendanceList.filter((a) => a.lateCount === 0 && a.leaveDays === 0).length;
  const fullAttPct = Math.round((fullAttCount / Math.max(1, attendanceList.length)) * 100);

  const baseAttendanceRows = useMemo<EnrichedAttendanceRow[]>(() => {
    const shouldWorkdays = Math.max(1, monthCal.workdays.length);
    return attendanceList.map((a) => {
      // 远程考勤按员工与月份汇总，没有逐日打卡明细。
      if (remote) {
        return {
          ...a,
          shouldDays: shouldWorkdays,
          onsiteDays: a.onsiteDays ?? 0,
          rate: Math.round((a.actualDays / shouldWorkdays) * 100),
          calendarCells: [],
        };
      }
      const emp = employees.find((e) => e.id === a.empId || e.name === a.empName);
      const seedOnsiteDays = emp ? getLiveOaMetrics(emp).onsiteDays : 4;
      const actualDays = Math.min(shouldWorkdays, a.actualDays);
      const rate = Math.round((actualDays / shouldWorkdays) * 100);
      const calendarCells = buildEmployeeWorkdayCells(
        { ...a, shouldDays: shouldWorkdays, actualDays, onsiteDays: seedOnsiteDays },
        leaveRequests,
        monthCal.workdays
      );
      const onsiteDays = calendarCells.filter((c) => c.kind === 'onsite').length;
      return { ...a, shouldDays: shouldWorkdays, actualDays, onsiteDays, rate, calendarCells };
    });
  }, [attendanceList, employees, getLiveOaMetrics, leaveRequests, monthCal.workdays, remote]);

  const enrichedAttendance = useMemo(() => {
    const list = baseAttendanceRows.filter((a) => {
      if (!keyword.trim()) return true;
      const kw = keyword.trim().toLowerCase();
      return a.empName.toLowerCase().includes(kw) || a.dept.toLowerCase().includes(kw);
    });

    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      const av = Number(a[key as keyof typeof a]) || 0;
      const bv = Number(b[key as keyof typeof b]) || 0;
      return dir === 'asc' ? av - bv : bv - av;
    });
  }, [baseAttendanceRows, keyword, sortState]);

  const { calendarSummaryCounts, dailyActiveCounts } = useMemo(() => {
    const counts: AttendanceSummaryCounts = { normal: 0, onsite: 0, overtime: 0, leave: 0 };
    const daily = Array(monthCal.workdays.length).fill(0);
    enrichedAttendance.forEach((row) => {
      row.calendarCells.forEach((cell, idx) => {
        counts[cell.kind] += 1;
        if (cell.kind === 'onsite' || cell.kind === 'overtime') {
          daily[idx] += 1;
        }
      });
    });
    return { calendarSummaryCounts: counts, dailyActiveCounts: daily };
  }, [enrichedAttendance, monthCal.workdays.length]);

  const filteredLeaveRequests = useMemo(() => {
    if (!keyword.trim()) return leaveRequests;
    const kw = keyword.trim().toLowerCase();
    return leaveRequests.filter(
      (r) =>
        r.empName.toLowerCase().includes(kw) ||
        r.dept.toLowerCase().includes(kw) ||
        r.code.toLowerCase().includes(kw) ||
        r.type.toLowerCase().includes(kw) ||
        r.reason.toLowerCase().includes(kw)
    );
  }, [leaveRequests, keyword]);

  const totalOnsiteDays = enrichedAttendance.reduce((sum, row) => sum + row.onsiteDays, 0);
  const totalOvertimeHours = enrichedAttendance.reduce((s, a) => s + a.overtimeHours, 0);
  const cellPy = rowPadY(density);

  const handleCreateLeave = async () => {
    if (!rReason.trim() || invalidRange || submitting) return;
    const selfEmp = employees.find(
      (e) =>
        (user?.id && e.id === user.id) ||
        (user?.username &&
          (e.username.toLowerCase() === user.username.toLowerCase() ||
            e.id.toLowerCase() === `user:${user.username.toLowerCase()}`)) ||
        (!remote && user?.name && e.name === user.name)
    );
    const employeeId =
      selfEmp?.id ||
      user?.id ||
      (user?.username ? `user:${user.username.trim().toLowerCase()}` : undefined);
    setSubmitting(true);
    const ok = await submitLeaveRequest({
      employeeId,
      empName: user?.name || selfEmp?.name || '王海洋',
      dept: user?.department || selfEmp?.dept || '销售一部（政企与制造）',
      type: rType,
      startDate: rStart,
      endDate: rEnd,
      days: rDays,
      reason: rReason.trim(),
      approver: user?.managerName || '',
    }).finally(() => setSubmitting(false));
    if (!ok) return;
    setRReason('');
    setReqOpen(false);
    setTab('requests');
  };

  if (syncStatus !== 'ready') return <HrSyncNotice retry={() => refreshHrView('attendance', true)} />;

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 (<768px) */}
      <FilterToolbar className="md:hidden !px-3 !py-2.5">
        <div className="flex items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索姓名或部门"
            widthClass="w-full"
            className="min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={() => setReqOpen(true)}
            className="oa-btn-create h-9 shrink-0 whitespace-nowrap text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            假勤/外勤
          </button>
        </div>

        <div className="mt-2">
          <HrHScrollFade>
            <SegmentedTabs
              layoutId="hr-attendance-tabs-mobile"
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              className={`w-full ${HR_HSCROLL_TABS_CLS}`}
              options={[
                ...(!remote ? [{ value: 'calendar', label: '出勤日历' }] : []),
                { value: 'monthly', label: '月度台账', count: attendanceList.length },
                { value: 'requests', label: '请假与重保', count: pendingCount },
              ]}
            />
          </HrHScrollFade>
        </div>
      {tab !== 'requests' && (
        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          统计月份
          <input type="month" value={selectedMonth} className="oa-input h-9 min-w-0 flex-1 text-xs tabular-nums"
            onChange={(e) => e.target.value && setSelectedMonth(e.target.value)} />
        </label>
      )}
      </FilterToolbar>

      {/* 平板与桌面单行工具条 (>=768px) */}
      <FilterToolbar className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="hr-attendance-tabs"
            value={tab}
            onChange={(v) => setTab(v as typeof tab)}
            options={[
              ...(!remote ? [{ value: 'calendar', label: '月度出勤日历' }] : []),
              { value: 'monthly', label: '月度出勤台账', count: attendanceList.length },
              { value: 'requests', label: '请休假与重保', count: pendingCount },
            ]}
          />
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索姓名或部门..."
            widthClass="w-36 xl:w-48"
          />
          <input
            type="month"
            aria-label="统计月份"
            value={selectedMonth}
            onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs tabular-nums"
          />
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden xl:block">
            <DensityToggle value={density} onChange={setDensity} />
          </div>
          <button type="button" onClick={() => setReqOpen(true)} className="oa-btn-create h-8 whitespace-nowrap text-xs">
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            登记假勤 / 外勤
          </button>
        </div>
      </FilterToolbar>

      {remote ? (
        <MetricBand cols={4} className={HR_METRIC_BAND_4_CLS}>
          <MetricTile
            label="累计出勤"
            value={enrichedAttendance.reduce((sum, a) => sum + a.actualDays, 0)}
            unit="人天"
            subLabel={
              monthCal.monthHolidays.length > 0
                ? `${monthCal.month}月应出勤 ${monthCal.workdays.length} 天 · 含 ${monthCal.monthHolidays.length} 天节假日`
                : `${monthCal.month}月应出勤 ${monthCal.workdays.length} 天`
            }
            icon={<CalendarCheck2 className="h-3.5 w-3.5" />}
            tone="emerald"
          />
          <MetricTile
            label="客户现场外勤累计"
            value={totalOnsiteDays}
            unit="人天"
            icon={<Briefcase className="h-3.5 w-3.5" />}
            tone="brand"
          />
          <MetricTile
            label="待审批假勤单"
            value={pendingCount}
            unit="单"
            icon={<Clock3 className="h-3.5 w-3.5" />}
            tone="amber"
          />
          <MetricTile
            label="已通过假勤单"
            value={leaveRequests.filter((r) => r.status === '已通过').length}
            unit="单"
            icon={<UserCheck className="h-3.5 w-3.5" />}
            tone="teal"
          />
        </MetricBand>
      ) : <>
      <MetricBand cols={4} className={HR_METRIC_BAND_4_CLS}>
        <MetricTile
          label="本月全勤达标率"
          value={`${fullAttPct}%`}
          progress={fullAttPct}
          subLabel={`${fullAttCount} / ${attendanceList.length} 人 · 应出勤 ${monthCal.workdays.length} 天`}
          icon={<CalendarCheck2 className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="客户现场外勤累计"
          value={totalOnsiteDays}
          unit="人天"
          subLabel={`人均 ${(totalOnsiteDays / Math.max(1, enrichedAttendance.length)).toFixed(1)} 天`}
          icon={<Briefcase className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="待审批假勤单"
          value={pendingCount}
          unit="单"
          subLabel={`加班累计 ${totalOvertimeHours} 小时`}
          icon={<Clock3 className="h-3.5 w-3.5" />}
          tone="amber"
        />
        <MetricTile
          label="人均剩余年假"
          value={
            attendanceList.length
              ? (
                  attendanceList.reduce((s, a) => s + a.annualLeaveLeft, 0) / attendanceList.length
                ).toFixed(1)
              : '0'
          }
          unit="天"
          subLabel={`年假规则：${annualLeaveTierHint}`}
          icon={<UsersRound className="h-3.5 w-3.5" />}
          tone="teal"
        />
      </MetricBand>

      {/* 手机端出勤日历：折叠 23 日健康与负荷榜，首屏直出按周出勤矩阵 */}
      {tab === 'calendar' && (
        <div className="px-3 md:hidden">
          <HrMobileAnalyticsToggle
            title={`${monthCal.workdays.length} 日出勤健康与加班负荷榜`}
            summary={`全勤 ${fullAttPct}% · 外勤 ${totalOnsiteDays} 人天 · 加班 ${totalOvertimeHours} h`}
            icon={<CalendarCheck2 className="h-3.5 w-3.5" />}
            open={mobileHealthOpen}
            onToggle={() => setMobileHealthOpen((v) => !v)}
          />
        </div>
      )}

      {/* 上半区双栏：左动态工作日健康条与序列外勤分布 + 右重保/加班高负荷榜 */}
      <div
        className={`grid-cols-1 gap-3.5 px-3 sm:gap-4 sm:px-4 lg:grid-cols-12 lg:px-6 ${
          tab === 'calendar' && mobileHealthOpen ? 'grid' : 'hidden md:grid'
        }`}
      >
        <SurfaceCard
          title={`${selectedMonth} 全员 ${monthCal.workdays.length} 个工作日出勤健康条`}
          icon={<CalendarCheck2 className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#0F8A5F]" />
                满勤
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#2356D8]" />
                外勤高峰
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#D97706]" />
                请休假
              </span>
            </div>
          }
          className="lg:col-span-7"
        >
          <div className="space-y-4">
            <TrackerStrip items={monthCal.teamMonthTracker} height={26} />
            <div className="border-t border-[#EDF2F7] pt-3">
              <div className="mb-2 flex items-center justify-between text-[11.5px]">
                <span className="font-semibold text-slate-700">各岗位序列客户现场外勤投入分布</span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  合计 {totalOnsiteDays} 人天
                </span>
              </div>
              <CategoryBar
                segments={[
                  {
                    label: '销售序列',
                    value: enrichedAttendance
                      .filter((a) => a.track === '销售序列')
                      .reduce((s, a) => s + a.onsiteDays, 0),
                    color: '#2356D8',
                  },
                  {
                    label: '售前方案',
                    value: enrichedAttendance
                      .filter((a) => a.track === '售前方案')
                      .reduce((s, a) => s + a.onsiteDays, 0),
                    color: '#4338CA',
                  },
                  {
                    label: '交付售后',
                    value: enrichedAttendance
                      .filter((a) => a.track === '交付售后')
                      .reduce((s, a) => s + a.onsiteDays, 0),
                    color: '#0E7490',
                  },
                  {
                    label: '技术与商务',
                    value: enrichedAttendance
                      .filter((a) => a.track === '技术开发' || a.track === '商务职能')
                      .reduce((s, a) => s + a.onsiteDays, 0),
                    color: '#0F8A5F',
                  },
                ]}
                unit="天"
              />
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="重保与加班负荷榜"
          icon={<Clock3 className="h-3.5 w-3.5" />}
          tone="amber"
          className="lg:col-span-5"
        >
          <BenchmarkRankChart
            items={[...enrichedAttendance]
              .sort((a, b) => b.overtimeHours - a.overtimeHours)
              .slice(0, 5)
              .map((a) => ({
                id: a.empId,
                name: a.empName,
                subtitle: `${a.track} · 外勤 ${a.onsiteDays}天`,
                value: a.overtimeHours,
                metaTag: `${a.overtimeHours}h`,
              }))}
            variant="attainment"
            targetThreshold={20}
            unit=" h"
            thresholdLabel="预警线"
            qualifiedLabel="超负荷"
            decimals={0}
            warnOnExceed
            showAvatar
            compact
            onItemClick={(it) => openEmployee360(it.name)}
          />
        </SurfaceCard>
      </div>

      </>}
      {tab === 'calendar' ? (
        <MonthlyAttendanceCalendar
          year={monthCal.year}
          month={monthCal.month}
          workdays={monthCal.workdays}
          monthHolidays={monthCal.monthHolidays}
          weeks={monthCal.weeks}
          rows={enrichedAttendance}
          summaryCounts={calendarSummaryCounts}
          dailyActiveCounts={dailyActiveCounts}
          onOpenEmployee={openEmployee360}
          onQuickRegister={(dateStr) => {
            setRStart(dateStr);
            setREnd(dateStr);
            setReqOpen(true);
          }}
        />
      ) : tab === 'monthly' ? (
        <>
        {/* 手机端月度出勤台账卡片流 (<768px) */}
        <div className="space-y-2.5 px-3 pb-4 md:hidden">
          {enrichedAttendance.length === 0 ? (
            <HrMobileEmptyCard title="未找到匹配的出勤记录" onReset={keyword.trim() ? () => setKeyword('') : undefined} />
          ) : (
            enrichedAttendance.map((row) => (
              <HrMobileCard key={row.empId + row.month} onClick={() => openEmployee360(row.empId)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <AvatarChip name={row.empName} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-bold text-slate-900">{row.empName}</span>
                        <TrackLevelChip track={row.track} compact />
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {row.dept.replace(/（.*?）/g, '')}
                      </div>
                    </div>
                  </div>
                  {!remote && (
                    <StatusBadge value={row.lateCount === 0 ? '运行正常' : '待处理'} />
                  )}
                </div>

                <HrCardMetricStrip
                  className="mt-2.5"
                  items={
                    remote
                      ? [
                          { label: '实出勤', value: `${row.actualDays} 天` },
                          { label: '客户外勤', value: <span className="text-[#2356D8]">{row.onsiteDays} 天</span> },
                          { label: '统计月份', value: row.month },
                        ]
                      : [
                          {
                            label: '实出勤 / 达成',
                            value: `${row.actualDays}/${row.shouldDays}天`,
                            sub: `出勤率 ${row.rate}%`,
                          },
                          {
                            label: '客户外勤',
                            value: <span className="text-[#2356D8]">{row.onsiteDays} 天</span>,
                          },
                          {
                            label: '重保/加班',
                            value: <span className="text-[#0F8A5F]">{row.overtimeHours} 小时</span>,
                            sub: `年假剩 ${row.annualLeaveLeft}天`,
                          },
                        ]
                  }
                />

                {!remote && (
                  <div className="mt-2.5 space-y-1.5 border-t border-[#EDF2F7] pt-2">
                    <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                      <span>近 10 日出勤脉络</span>
                      {(row.overtimeHours >= 20 || row.onsiteDays >= 13) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          高负荷 · 宜调休
                        </span>
                      )}
                    </div>
                    <TrackerStrip
                      items={buildEmpMiniStrip(row.empId, row.calendarCells, monthCal.workdays)}
                      height={14}
                    />
                  </div>
                )}
              </HrMobileCard>
            ))
          )}
          <HrMobilePager
            total={attendanceList.length}
            filteredTotal={enrichedAttendance.length}
            summaryMetrics={[
              { label: '外勤合计', value: `${totalOnsiteDays} 人天`, tone: 'brand' },
              ...(remote ? [] : [{ label: '加班合计', value: `${totalOvertimeHours} h`, tone: 'emerald' as const }]),
            ]}
          />
        </div>

        {/* 平板优先级列分层 + 桌面完整表 (>=768px) */}
        <DataTableCard className="hidden md:block">
          <div className="overflow-x-auto">
            <table className="oa-table w-full text-xs xl:min-w-[820px]">
              <thead>
                <tr>
                  <th className="whitespace-nowrap py-2.5 pl-4 pr-2">员工</th>
                  <th className="whitespace-nowrap px-2 py-2.5">部门 / 序列</th>
                  <SortableTh
                    label={remote ? '实出勤' : '实出勤 / 达成'}
                    sortKey="actualDays"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    className="px-2"
                  />
                  <SortableTh
                    label="客户外勤"
                    sortKey="onsiteDays"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    align="right"
                    className="px-2"
                  />
                  {remote ? <th className="px-2 py-2.5 text-right">月份</th> : <>
                  <SortableTh
                    label="重保/加班"
                    sortKey="overtimeHours"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    align="right"
                    className="px-2"
                  />
                  <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">近 10 日出勤脉络</th>
                  <th className="hidden whitespace-nowrap px-2 py-2.5 text-right xl:table-cell">剩余年假</th>
                  <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">状态</th>
                  </>}
                </tr>
              </thead>
              <tbody>
                {enrichedAttendance.length === 0 ? (
                  <TableEmptyState
                    colSpan={remote ? 5 : 8}
                    title="未找到匹配的出勤记录"
                    onReset={keyword.trim() ? () => setKeyword('') : undefined}
                  />
                ) : (
                  enrichedAttendance.map((row) => (
                  <tr
                    key={row.empId + row.month}
                    onClick={() => openEmployee360(row.empId)}
                    className="oa-row cursor-pointer"
                  >
                    <td className={`whitespace-nowrap pl-4 pr-2 ${cellPy}`}>
                      <button type="button" aria-haspopup="dialog" className="rounded-md text-left focus-visible:ring-2 focus-visible:ring-brand-500"><AvatarChip name={row.empName} showName /></button>
                    </td>
                    <td className={`max-w-[144px] px-2 xl:max-w-[180px] ${cellPy}`}>
                      <div className="truncate text-slate-700" title={row.dept}>{row.dept}</div>
                      <div className="mt-0.5">
                        <TrackLevelChip track={row.track} compact />
                      </div>
                    </td>
                    <td className={`px-2 ${cellPy}`}>
                      {remote ? row.actualDays + ' 天' : <div className="w-24 space-y-1 xl:w-28">
                        <div className="flex items-center justify-between text-[11px] tabular-nums">
                          <span className="font-semibold text-slate-900">
                            {row.actualDays} / {row.shouldDays} 天
                          </span>
                          <span className="text-slate-400">{row.rate}%</span>
                        </div>
                        <BulletBar
                          value={row.rate}
                          target={100}
                          color={row.rate >= 100 ? '#0F8A5F' : '#2356D8'}
                          height={5}
                        />
                      </div>}
                    </td>
                    <td className={`whitespace-nowrap px-2 text-right font-semibold text-[#2356D8] tabular-nums ${cellPy}`}>
                      {row.onsiteDays} 天
                    </td>
                    {remote ? <td className="px-2 text-right tabular-nums">{row.month}</td> : <>
                    <td className={`whitespace-nowrap px-2 text-right font-medium text-[#0F8A5F] tabular-nums ${cellPy}`}>
                      {row.overtimeHours} 小时
                    </td>
                    <td className={`hidden w-44 px-2 xl:table-cell ${cellPy}`} onClick={(e) => e.stopPropagation()}>
                      <TrackerStrip
                        items={buildEmpMiniStrip(row.empId, row.calendarCells, monthCal.workdays)}
                        height={14}
                      />
                    </td>
                    <td className={`hidden whitespace-nowrap px-2 text-right text-slate-700 tabular-nums xl:table-cell ${cellPy}`}>
                      {row.annualLeaveLeft} 天
                    </td>
                    <td className={`whitespace-nowrap pl-2 pr-4 text-right ${cellPy}`}>
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {(row.overtimeHours >= 20 || row.onsiteDays >= 13) && (
                          <span className="hidden items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80 xl:inline-flex">
                            <AlertTriangle className="h-3 w-3" />
                            高负荷 · 宜调休
                          </span>
                        )}
                        <StatusBadge value={row.lateCount === 0 ? '运行正常' : '待处理'} />
                      </div>
                    </td>
                    </>}
                  </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={attendanceList.length}
            filteredTotal={enrichedAttendance.length}
            summaryMetrics={[
              { label: '客户外勤合计', value: `${totalOnsiteDays} 人天`, tone: 'brand' },
              ...(remote ? [] : [{ label: '重保加班合计', value: totalOvertimeHours + ' 小时', tone: 'emerald' as const }]),
            ]}
          />
        </DataTableCard>
        </>
      ) : (
        <>
        {/* 手机端请休假与重保审批卡片流 (<768px) */}
        <div className="space-y-2.5 px-3 pb-4 md:hidden">
          {filteredLeaveRequests.length === 0 ? (
            <HrMobileEmptyCard title="未找到匹配的假勤申请单" onReset={keyword.trim() ? () => setKeyword('') : undefined} />
          ) : (
            filteredLeaveRequests.map((req) => {
              const attRow = baseAttendanceRows.find((a) => a.empName === req.empName);
              const empObj = employees.find((e) => e.name === req.empName);
              const onsiteDays = attRow
                ? attRow.onsiteDays
                : empObj
                ? getLiveOaMetrics(empObj).onsiteDays
                : 6;
              const conflict = evaluateLeaveConflictAndLoad(
                req,
                attendanceList,
                deliveries,
                projects,
                onsiteDays
              );
              return (
                <HrMobileCard key={req.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <AvatarChip name={req.empName} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-bold text-slate-900">{req.empName}</span>
                          <span
                            className={`inline-flex shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                              req.type === '客户现场驻场'
                                ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                                : req.type === '周末重保加班'
                                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                                : req.type === '年假'
                                ? 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80'
                                : req.type === '调休'
                                ? 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80'
                                : 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                            }`}
                          >
                            {req.type}
                          </span>
                        </div>
                        <div className="mt-0.5">
                          <CodeChip value={req.code} onCopied={(v) => pushToast(`已复制单号 ${v}`, 'info')} />
                        </div>
                      </div>
                    </div>
                    <StatusBadge value={req.status} />
                  </div>

                  <HrCardMetricStrip
                    cols={2}
                    className="mt-2.5"
                    items={[
                      {
                        label: '起止日期',
                        value:
                          req.startDate === req.endDate
                            ? req.startDate
                            : `${req.startDate} ~ ${req.endDate.slice(5)}`,
                      },
                      { label: '申请时长', value: `${req.days} 天` },
                    ]}
                  />

                  <div className="mt-2 text-xs leading-relaxed text-slate-700">{req.reason}</div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                        conflict.level === 'warn'
                          ? 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80'
                          : conflict.level === 'care'
                          ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                          : 'bg-emerald-50 text-[#0F8A5F]'
                      }`}
                    >
                      {conflict.level === 'warn' ? (
                        <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                      ) : conflict.level === 'care' ? (
                        <Clock3 className="h-2.5 w-2.5 shrink-0" />
                      ) : (
                        <Check className="h-2.5 w-2.5 shrink-0" />
                      )}
                      {conflict.tag}
                    </span>
                    <span className="text-[11px] text-slate-400">{conflict.detail}</span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5">
                    <span className="text-[11px] text-slate-400">
                      审批人：{req.approver || '待处理'}
                    </span>
                    {req.status === '待处理' && (!remote || serverCanManageCompensation) && (
                      <div className="flex items-center gap-2">
                        <ActionPill
                          variant="danger"
                          className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                          disabled={Boolean(deciding)} onClick={() => void submitDecision(req.id, '驳回')}
                        >
                          <X className="h-3.5 w-3.5 shrink-0" />
                          驳回
                        </ActionPill>
                        <ActionPill
                          className={`!h-9 !px-3.5 ${HR_PILL_INLINE_CLS}`}
                          disabled={Boolean(deciding)} onClick={() => void submitDecision(req.id, '已通过')}
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          同意
                        </ActionPill>
                      </div>
                    )}
                  </div>
                </HrMobileCard>
              );
            })
          )}
          <HrMobilePager
            total={leaveRequests.length}
            filteredTotal={filteredLeaveRequests.length}
            summaryMetrics={[{ label: '待审批', value: `${pendingCount} 单`, tone: 'brand' }]}
          />
        </div>

        {/* 平板优先级列分层 + 桌面完整表 (>=768px) */}
        <DataTableCard className="hidden md:block">
          <div className="overflow-x-auto">
            <table className="oa-table w-full text-xs xl:min-w-[920px]">
              <thead>
                <tr>
                  <th className="hidden whitespace-nowrap py-2.5 pl-4 pr-2 xl:table-cell">单号</th>
                  <th className="whitespace-nowrap px-2 py-2.5 pl-4 xl:pl-2">申请人</th>
                  <th className="whitespace-nowrap px-2 py-2.5">类型</th>
                  <th className="whitespace-nowrap px-2 py-2.5">起止日期</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right">天数</th>
                  <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">事由说明</th>
                  <th className="whitespace-nowrap px-2 py-2.5">状态</th>
                  <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">审批操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredLeaveRequests.length === 0 ? (
                  <TableEmptyState
                    colSpan={8}
                    title="未找到匹配的假勤申请单"
                    onReset={keyword.trim() ? () => setKeyword('') : undefined}
                  />
                ) : (
                  filteredLeaveRequests.map((req) => {
                  const attRow = baseAttendanceRows.find((a) => a.empName === req.empName);
                  const empObj = employees.find((e) => e.name === req.empName);
                  const onsiteDays = attRow
                    ? attRow.onsiteDays
                    : empObj
                    ? getLiveOaMetrics(empObj).onsiteDays
                    : 6;
                  const conflict = evaluateLeaveConflictAndLoad(
                    req,
                    attendanceList,
                    deliveries,
                    projects,
                    onsiteDays
                  );
                  return (
                  <tr key={req.id} className="oa-row">
                    <td className={`hidden whitespace-nowrap pl-4 pr-2 xl:table-cell ${cellPy}`}>
                      <CodeChip
                        value={req.code}
                        onCopied={(v) => pushToast(`已复制单号 ${v}`, 'info')}
                      />
                    </td>
                    <td className={`whitespace-nowrap px-2 pl-4 xl:pl-2 ${cellPy}`}>
                      <AvatarChip name={req.empName} showName />
                    </td>
                    <td className={`px-2 ${cellPy}`}>
                      <span
                        className={`inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                          req.type === '客户现场驻场'
                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                            : req.type === '周末重保加班'
                            ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                            : req.type === '年假'
                            ? 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80'
                            : req.type === '调休'
                            ? 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80'
                            : 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                        }`}
                      >
                        {req.type}
                      </span>
                    </td>
                    <td className={`whitespace-nowrap px-2 text-slate-600 tabular-nums ${cellPy}`}>
                      {req.startDate === req.endDate
                        ? req.startDate
                        : `${req.startDate} ~ ${req.endDate.slice(5)}`}
                    </td>
                    <td className={`whitespace-nowrap px-2 text-right font-semibold text-slate-900 tabular-nums ${cellPy}`}>
                      {req.days} 天
                    </td>
                    <td className={`hidden min-w-[260px] max-w-[340px] px-2 xl:table-cell ${cellPy}`}>
                      <div className="text-slate-700">{req.reason}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            conflict.level === 'warn'
                              ? 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80'
                              : conflict.level === 'care'
                              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                              : 'bg-emerald-50 text-[#0F8A5F]'
                          }`}
                        >
                          {conflict.level === 'warn' ? (
                            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                          ) : (
                            <Check className="h-2.5 w-2.5 shrink-0" />
                          )}
                          {conflict.tag}
                        </span>
                        <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          辅助建议
                        </span>
                        <span className="text-[11px] leading-snug text-slate-400">
                          {conflict.detail}
                        </span>
                      </div>
                    </td>
                    <td className={`whitespace-nowrap px-2 ${cellPy}`}>
                      <StatusBadge value={req.status} />
                    </td>
                    <td className={`whitespace-nowrap pl-2 pr-4 text-right ${cellPy}`}>
                      {req.status === '待处理' && (!remote || serverCanManageCompensation) ? (
                        <div className="inline-flex items-center gap-1.5">
                          <ActionPill
                            className={HR_PILL_INLINE_CLS}
                            disabled={Boolean(deciding)} onClick={() => void submitDecision(req.id, '已通过')}
                          >
                            <Check className="h-3 w-3 shrink-0" />
                            同意
                          </ActionPill>
                          <ActionPill
                            variant="danger"
                            className={HR_PILL_INLINE_CLS}
                            disabled={Boolean(deciding)} onClick={() => void submitDecision(req.id, '驳回')}
                          >
                            <X className="h-3 w-3 shrink-0" />
                            驳回
                          </ActionPill>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">{req.approver || '—'}</span>
                      )}
                    </td>
                  </tr>
                  );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={leaveRequests.length}
            filteredTotal={filteredLeaveRequests.length}
            summaryMetrics={[{ label: '待审批', value: `${pendingCount} 单`, tone: 'brand' }]}
          />
        </DataTableCard>
        </>
      )}

      <Modal
        open={reqOpen}
        onClose={() => { if (!submitting) setReqOpen(false); }}
        title="登记假勤 / 客户现场外勤"
        icon={<CalendarCheck2 className="h-4 w-4" />}
        tone="cyan"
        maxWidthClass="max-w-xl"
        footerLeft={invalidRange ? '请检查起止日期' : user?.managerName}
        footer={
          <>
            <button type="button" disabled={submitting} onClick={() => setReqOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={!rReason.trim() || invalidRange || submitting}
              onClick={handleCreateLeave}
              className="oa-btn-brand text-xs"
            >
              {submitting ? '提交中…' : '提交申请'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <LivePreviewStrip
            tone="cyan"
            icon={<AvatarChip name={user?.name || '王海洋'} size="sm" />}
            title={`${user?.name || '王海洋'} · ${rType}`}
            detail={
              rType === '年假' && currentUserAnnualEntitlement
                ? `${rStart} 至 ${rEnd} · 共 ${rDays} 天（司龄 ${currentUserAnnualEntitlement.workYears} 年，年假标准 ${currentUserAnnualEntitlement.days} 天）`
                : `${rStart} 至 ${rEnd} · 共 ${rDays} 天`
            }
          />

          <FormField label="假勤与外勤类型" required>
            <ChoiceCardGroup
              cols={3}
              compact
              value={rType}
              onChange={(v) => setRType(v)}
              options={[
                { value: '客户现场驻场', label: '客户现场驻场', icon: <MapPin className="h-3.5 w-3.5" />, accent: 'brand' },
                { value: '周末重保加班', label: '周末重保加班', icon: <ShieldCheck className="h-3.5 w-3.5" />, accent: 'emerald' },
                { value: '年假', label: '年假', icon: <CalendarCheck2 className="h-3.5 w-3.5" />, accent: 'cyan' },
                { value: '调休', label: '调休', icon: <Clock3 className="h-3.5 w-3.5" />, accent: 'indigo' },
                { value: '事假', label: '事假', icon: <Briefcase className="h-3.5 w-3.5" />, accent: 'amber' },
              ]}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField label="开始日期" required>
              <input aria-label="开始日期"
                type="date"
                value={rStart}
                onChange={(e) => setRStart(e.target.value)}
                className="oa-input w-full tabular-nums"
              />
            </FormField>
            <FormField label="结束日期" required>
              <input aria-label="结束日期"
                type="date"
                min={rStart || undefined}
                aria-invalid={invalidRange}
                value={rEnd}
                onChange={(e) => setREnd(e.target.value)}
                className="oa-input w-full tabular-nums"
              />
            </FormField>
            <FormField label="合计时长" required>
              <StepperNumberInput
                value={rDays}
                onChange={setRDays}
                min={0.5}
                max={15}
                step={0.5}
                unit="天"
              />
            </FormField>
          </div>

          {invalidRange && <p role="alert" className="text-xs text-rose-700">{!rStart || !rEnd ? '请选择起止日期' : '结束日期不能早于开始日期'}</p>}
          <FormField label="事由与关联客户/项目" required>
            <div className="space-y-2">
              <textarea
                aria-label="事由与关联客户或项目"
                rows={3}
                value={rReason}
                onChange={(e) => setRReason(e.target.value)}
                placeholder="填写具体事由或现场服务客户名称"
                className="oa-input w-full py-2"
              />
              <QuickPresetChips
                options={[
                  '客户园区防火墙割接重保现场值守',
                  '大客户终验签字与二期方案交流外勤',
                  '个人事务调休，在途工作已交接',
                ]}
                activeValue={rReason}
                onSelect={setRReason}
              />
            </div>
          </FormField>
        </div>
      </Modal>

      <Employee360Drawer />
    </PageShell>
  );
};

/* ============================================================================
 * 4. 薪酬管理系统 —— 薪酬结构可视化 + 月度工资条精算 + 年度调薪与荣誉登记
 * ========================================================================== */
export const CompensationPage: React.FC = () => {
  const { user, isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const {
    employees,
    payrollSlips,
    salaryHonorLogs,
    attendanceList,
    canViewAllSalaries,
    syncStatus,
    getLiveOaMetrics,
    openEmployee360,
    releaseAllPendingPayrolls,
    releaseSinglePayroll,
    recordSalaryOrHonor,
    refreshHrView,
  } = useHRStore();

  useEffect(() => {
    refreshHrView('compensation');
  }, [refreshHrView]);

  const hasCompManageAccess = canViewAllSalaries;
  const visiblePayrolls = payrollSlips;
  const visibleSalaryHonorLogs = salaryHonorLogs;
  const [tab, setTab] = useState<'payroll' | 'raises'>('payroll');
  const [keyword, setKeyword] = useState('');
  const [privacyMasked, setPrivacyMasked] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const releasePayroll = async (slipId?: string) => {
    if (releasing) return;
    setReleasing(true);
    try {
      if (slipId) await releaseSinglePayroll(slipId);
      else await releaseAllPendingPayrolls();
    } finally {
      setReleasing(false);
    }
  };
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [mobileChartsOpen, setMobileChartsOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [meritDrawerOpen, setMeritDrawerOpen] = useState(false);
  const [roiDrawerOpen, setRoiDrawerOpen] = useState(false);
  const [activePayslipId, setActivePayslipId] = useState<string | null>(null);
  const activePayslip: HrPayrollSlip | null = useMemo(
    () => visiblePayrolls.find((p) => p.id === activePayslipId) || null,
    [visiblePayrolls, activePayslipId]
  );
  const activeEmps = useMemo(() => employees.filter((e) => e.status !== '已离职'), [employees]);
  const [selEmpId, setSelEmpId] = useState('');
  const [saving, setSaving] = useState(false);
  const [changeType, setChangeType] = useState<'年度调薪' | '晋升调薪' | '荣誉表彰'>('年度调薪');
  const [afterSalary, setAfterSalary] = useState<number>(
    activeEmps[0]?.baseMonthlySalary ? activeEmps[0].baseMonthlySalary + 2000 : 20000
  );
  const [honorTitle, setHonorTitle] = useState('');
  const [reason, setReason] = useState('');

  const isMaskedSelf = privacyMasked;

  const totals = useMemo(() => {
    const base = visiblePayrolls.reduce((s, p) => s + p.basePay, 0);
    const perf = visiblePayrolls.reduce((s, p) => s + p.perfBonus, 0);
    const contrib = visiblePayrolls.reduce((s, p) => s + p.contributionBonus, 0);
    const net = visiblePayrolls.reduce((s, p) => s + p.netPay, 0);
    const pending = visiblePayrolls.filter((p) => p.status === '待发放').length;
    const releasedPct = visiblePayrolls.length
      ? Math.round(((visiblePayrolls.length - pending) / visiblePayrolls.length) * 100)
      : 0;
    return { base, perf, contrib, incentive: perf + contrib, net, pending, releasedPct };
  }, [visiblePayrolls]);

  const paySegments = useMemo(
    () => [
      {
        label: '固定基本薪资',
        value: totals.base,
        displayValue: isMaskedSelf
          ? maskSalaryDisplay()
          : hasCompManageAccess
          ? `¥${(totals.base / 10000).toFixed(2)}万`
          : `¥${totals.base.toLocaleString()}`,
        color: '#2356D8',
      },
      {
        label: '绩效浮动奖金',
        value: totals.perf,
        displayValue: isMaskedSelf
          ? maskSalaryDisplay()
          : hasCompManageAccess
          ? `¥${(totals.perf / 10000).toFixed(2)}万`
          : `¥${totals.perf.toLocaleString()}`,
        color: '#0F8A5F',
      },
      {
        label: '突出贡献激励',
        value: totals.contrib,
        displayValue: isMaskedSelf
          ? maskSalaryDisplay()
          : hasCompManageAccess
          ? `¥${(totals.contrib / 10000).toFixed(2)}万`
          : `¥${totals.contrib.toLocaleString()}`,
        color: '#D97706',
      },
    ],
    [totals, hasCompManageAccess, isMaskedSelf]
  );

  const filteredPayrolls = useMemo(() => {
    const list = visiblePayrolls.filter((p) => {
      if (!keyword.trim()) return true;
      const kw = keyword.trim().toLowerCase();
      return (
        p.empName.toLowerCase().includes(kw) ||
        p.dept.toLowerCase().includes(kw) ||
        p.title.toLowerCase().includes(kw)
      );
    });
    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      const av = Number(a[key as keyof typeof a]) || 0;
      const bv = Number(b[key as keyof typeof b]) || 0;
      return dir === 'asc' ? av - bv : bv - av;
    });
  }, [visiblePayrolls, keyword, sortState]);

  const filteredSalaryHonorLogs = useMemo(() => {
    if (!keyword.trim()) return visibleSalaryHonorLogs;
    const kw = keyword.trim().toLowerCase();
    return visibleSalaryHonorLogs.filter(
      (l) =>
        l.empName.toLowerCase().includes(kw) ||
        l.changeType.toLowerCase().includes(kw) ||
        (l.honorTitle && l.honorTitle.toLowerCase().includes(kw)) ||
        l.reason.toLowerCase().includes(kw)
    );
  }, [visibleSalaryHonorLogs, keyword]);

  const cellPy = rowPadY(density);

  const handleSelectEmp = (id: string) => {
    setSelEmpId(id);
    const found = employees.find((e) => e.id === id);
    if (found) setAfterSalary(Math.max(5000, Math.min(120000, found.baseMonthlySalary + 1800)));
    setReason('');
    setHonorTitle('');
  };

  const selectedSlip = visiblePayrolls.filter((p) => p.empId === selEmpId)
    .sort((a, b) => b.month.localeCompare(a.month))[0];
  const salaryBlock = !isRemoteApiMode() || changeType === '荣誉表彰' ? ''
    : !selectedSlip ? '暂无工资条，无法调薪'
    : selectedSlip.status === '已发放' ? '工资条已发放，无法调薪' : '';
  const canSubmit = hasCompManageAccess && activeEmps.some((e) => e.id === selEmpId) &&
    !saving && !salaryBlock && reason.trim() &&
    (changeType === '荣誉表彰' ? honorTitle.trim() : afterSalary > 0 && afterSalary !== selectedSlip?.basePay);

  const openAdjustment = () => {
    if (!activeEmps.length) return;
    handleSelectEmp(activeEmps[0].id);
    setChangeType('年度调薪');
    setAdjustOpen(true);
  };

  const handleSaveAdjust = async () => {
    if (!canSubmit) return;
    setSaving(true);
    const ok = await recordSalaryOrHonor({
      empId: selEmpId,
      changeType,
      afterSalary,
      honorTitle,
      reason,
    }).finally(() => setSaving(false));
    if (!ok) return;
    setHonorTitle('');
    setReason('');
    setAdjustOpen(false);
    setTab('raises');
  };

  if (syncStatus !== 'ready') return <HrSyncNotice retry={() => refreshHrView('compensation', true)} />;

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 (<768px) */}
      <FilterToolbar className="md:hidden !px-3 !py-2.5">
        <div className="flex items-center gap-1.5">
          {hasCompManageAccess || tab === 'raises' ? (
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder={hasCompManageAccess ? '搜索姓名、部门' : '搜索记录'}
              widthClass="w-full"
              className="min-w-0 flex-1"
            />
          ) : (
            <span className="inline-flex h-9 min-w-0 flex-1 items-center gap-1.5 truncate rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/70 px-2.5 text-xs font-medium text-[#1D46B8]">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">个人薪资隐私保护</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => setPrivacyMasked((v) => !v)}
            aria-label={privacyMasked ? '显示金额' : '隐藏金额'}
            className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-[9px] border px-2.5 text-xs font-medium transition active:scale-[0.98] ${
              privacyMasked
                ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                : 'border-[#D2DCE9] bg-white text-slate-700'
            }`}
          >
            {privacyMasked ? (
              <Eye className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{privacyMasked ? '显示' : '隐藏'}</span>
          </button>
          {hasCompManageAccess && (
            <>
              <HrFilterToggleButton
                open={mobileToolsOpen}
                onClick={() => setMobileToolsOpen((v) => !v)}
                label="工具"
                alertDot={totals.pending > 0}
              />
              <button
                type="button"
                disabled={!activeEmps.length}
                onClick={openAdjustment}
                className="oa-btn-create h-9 shrink-0 whitespace-nowrap text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                调薪
              </button>
            </>
          )}
        </div>

        {hasCompManageAccess && (
          <HrCollapsiblePanel open={mobileToolsOpen}>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  setRoiDrawerOpen(true);
                }}
                className="oa-btn-ghost h-9 flex-1 justify-center px-2.5 text-xs"
              >
                <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                人效 ROI
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  setMeritDrawerOpen(true);
                }}
                className="oa-btn-ghost h-9 flex-1 justify-center px-2.5 text-xs"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                分位调薪
              </button>
              {totals.pending > 0 && (
                <button
                  type="button"
                  disabled={releasing}
                  onClick={() => {
                    setMobileToolsOpen(false);
                    void releasePayroll();
                  }}
                  className="oa-btn-transfer h-9 w-full justify-center px-2.5 text-xs"
                >
                  <DuoPaperJetIcon className="h-3.5 w-3.5 shrink-0" />
                  {releasing ? '发放中…' : `批量发薪 (${totals.pending})`}
                </button>
              )}
            </div>
          </HrCollapsiblePanel>
        )}

        <div className="mt-2">
          <HrHScrollFade>
            <SegmentedTabs
              layoutId="hr-comp-tabs-mobile"
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              className={`w-full ${HR_HSCROLL_TABS_CLS}`}
              options={[
                {
                  value: 'payroll',
                  label: hasCompManageAccess ? '月度工资条' : '我的薪资明细',
                  count: visiblePayrolls.length,
                },
                {
                  value: 'raises',
                  label: hasCompManageAccess ? '调薪与荣誉' : '个人调薪与荣誉',
                  count: visibleSalaryHonorLogs.length,
                },
              ]}
            />
          </HrHScrollFade>
        </div>
      </FilterToolbar>

      {/* 平板与桌面单行工具条 (>=768px) */}
      <FilterToolbar className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="hr-comp-tabs"
            value={tab}
            onChange={(v) => setTab(v as typeof tab)}
            options={[
              {
                value: 'payroll',
                label: hasCompManageAccess ? '工资条' : '我的个人薪资明细',
                count: visiblePayrolls.length,
              },
              {
                value: 'raises',
                label: hasCompManageAccess ? '调薪与荣誉' : '个人调薪与荣誉',
                count: visibleSalaryHonorLogs.length,
              },
            ]}
          />
          {(hasCompManageAccess || tab === 'raises') && (
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder={hasCompManageAccess ? '搜索姓名、部门' : '搜索记录'}
              widthClass="w-32 xl:w-44"
            />
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 xl:gap-2">
          <button
            type="button"
            aria-label={privacyMasked ? '显示金额' : '隐藏金额'}
            onClick={() => setPrivacyMasked((v) => !v)}
            className={`oa-btn-ghost h-8 whitespace-nowrap px-2 text-xs xl:px-2.5 ${
              privacyMasked ? '!border-[#C7D8FE] !bg-[#EEF3FF] !text-[#1D46B8]' : ''
            }`}
          >
            {privacyMasked ? (
              <>
                <Eye className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                <span>
                  显示<span className="hidden xl:inline">金额</span>
                </span>
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span>
                  隐藏<span className="hidden xl:inline">金额</span>
                </span>
              </>
            )}
          </button>
          {hasCompManageAccess ? (
            <>
              <div className="hidden xl:block">
                <DensityToggle value={density} onChange={setDensity} />
              </div>
              <button
                type="button"
                onClick={() => setRoiDrawerOpen(true)}
                className="oa-btn-ghost h-8 whitespace-nowrap px-2 text-xs xl:px-2.5"
              >
                <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                人效 ROI
              </button>
              <button
                type="button"
                onClick={() => setMeritDrawerOpen(true)}
                className="oa-btn-ghost h-8 whitespace-nowrap px-2 text-xs xl:px-2.5"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                分位调薪
              </button>
              {totals.pending > 0 && (
                <button
                  type="button"
                  disabled={releasing}
                  onClick={() => void releasePayroll()}
                  className="oa-btn-transfer h-8 whitespace-nowrap px-2 text-xs xl:px-2.5"
                >
                  <DuoPaperJetIcon className="h-3.5 w-3.5 shrink-0" />
                  {releasing ? '发放中…' : `批量发薪 (${totals.pending})`}
                </button>
              )}
              <button
                type="button"
                disabled={!activeEmps.length}
                onClick={openAdjustment}
                className="oa-btn-create h-8 whitespace-nowrap text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                调薪 / 荣誉
              </button>
            </>
          ) : (
            <span className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/70 px-3 text-xs font-medium text-[#1D46B8]">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              个人薪资隐私保护
            </span>
          )}
        </div>
      </FilterToolbar>

      <MetricBand cols={4} className={HR_METRIC_BAND_4_CLS}>
        {hasCompManageAccess ? (
          <>
            <MetricTile
              label="本月实发总额"
              value={isMaskedSelf ? maskSalaryDisplay() : `¥${(totals.net / 10000).toFixed(2)}`}
              unit={isMaskedSelf ? undefined : '万'}
              subLabel={`已发放 ${visiblePayrolls.length - totals.pending} 人 · 待发 ${totals.pending} 人`}
              icon={<Wallet className="h-3.5 w-3.5" />}
              tone="brand"
              highlight
            />
            <MetricTile
              label="绩效激励"
              value={isMaskedSelf ? maskSalaryDisplay() : `¥${(totals.incentive / 10000).toFixed(2)}`}
              unit={isMaskedSelf ? undefined : '万'}
              badge={`占 ${Math.round((totals.incentive / Math.max(1, totals.base + totals.incentive)) * 100)}%`}
              subLabel={isMaskedSelf ? '金额已隐藏' : `贡献激励 ¥${(totals.contrib / 10000).toFixed(2)}万`}
              icon={<TrendingUp className="h-3.5 w-3.5" />}
              tone="emerald"
            />
            <MetricTile
              label="本年调薪与荣誉"
              value={visibleSalaryHonorLogs.length}
              unit="笔"
              subLabel="本年度累计"
              icon={<Award className="h-3.5 w-3.5" />}
              tone="amber"
            />
            <MetricTile
              label="工资条发放进度"
              value={`${totals.releasedPct}%`}
              progress={totals.releasedPct}
              subLabel={`${visiblePayrolls.length - totals.pending} / ${visiblePayrolls.length} 份已发放`}
              icon={<UserCheck className="h-3.5 w-3.5" />}
              tone="teal"
            />
          </>
        ) : (
          <>
            <MetricTile
              label="本人本月实发"
              value={isMaskedSelf ? maskSalaryDisplay() : `¥${totals.net.toLocaleString()}`}
              subLabel={visiblePayrolls[0]?.status || '暂未生成'}
              icon={<Wallet className="h-3.5 w-3.5" />}
              tone="brand"
              highlight
            />
            <MetricTile
              label="固定基本薪资"
              value={isMaskedSelf ? maskSalaryDisplay() : `¥${totals.base.toLocaleString()}`}
              subLabel={visiblePayrolls[0]?.month || '当月周期'}
              icon={<Briefcase className="h-3.5 w-3.5" />}
              tone="slate"
            />
            <MetricTile
              label="绩效与贡献激励"
              value={isMaskedSelf ? maskSalaryDisplay() : `¥${totals.incentive.toLocaleString()}`}
              badge={`占比 ${Math.round((totals.incentive / Math.max(1, totals.base + totals.incentive)) * 100)}%`}
              subLabel="绩效与专项激励"
              icon={<TrendingUp className="h-3.5 w-3.5" />}
              tone="emerald"
            />
            <MetricTile
              label="年度荣誉与调薪"
              value={visibleSalaryHonorLogs.length}
              unit="条"
              subLabel="本年度记录"
              icon={<Award className="h-3.5 w-3.5" />}
              tone="amber"
            />
          </>
        )}
      </MetricBand>

      {/* 上半区：管理员展示部门堆叠对比 + 发薪进度；普通员工仅展示个人薪资构成 */}
      {hasCompManageAccess ? (
        <>
          {tab === 'payroll' && (
            <div className="px-3 md:hidden">
              <HrMobileAnalyticsToggle
                title="部门薪酬构成与发薪进度"
                summary={`应发 ${
                  isMaskedSelf
                    ? maskSalaryDisplay()
                    : `¥${((totals.base + totals.incentive) / 10000).toFixed(2)}万`
                } · 已发 ${totals.releasedPct}%`}
                icon={<Wallet className="h-3.5 w-3.5" />}
                open={mobileChartsOpen}
                onToggle={() => setMobileChartsOpen((v) => !v)}
              />
            </div>
          )}
          <div
            className={`grid-cols-1 gap-3.5 px-3 sm:gap-4 sm:px-4 lg:grid-cols-12 lg:px-6 ${
              tab === 'payroll' && mobileChartsOpen ? 'grid' : 'hidden md:grid'
            }`}
          >
            <SurfaceCard
              title="各部门薪酬构成对比"
              icon={<Wallet className="h-3.5 w-3.5" />}
              tone="brand"
              className="lg:col-span-7"
            >
              <DeptPayrollStackedChart slips={visiblePayrolls} masked={isMaskedSelf} />
            </SurfaceCard>

            <SurfaceCard
              title="应发结构与发薪进度"
              icon={<TrendingUp className="h-3.5 w-3.5" />}
              tone="emerald"
              extra={
                <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                  应发 {isMaskedSelf ? maskSalaryDisplay() : `¥${((totals.base + totals.incentive) / 10000).toFixed(2)} 万`}
                </span>
              }
              className="lg:col-span-5"
            >
              <div className="space-y-4">
                <CategoryBar segments={paySegments} />
                <div className="flex items-center justify-between gap-2.5 border-t border-[#EDF2F7] pt-4">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <RingGauge
                      value={totals.releasedPct}
                      size={48}
                      strokeWidth={4.5}
                      color={totals.releasedPct === 100 ? '#0F8A5F' : '#2356D8'}
                    />
                    <div className="min-w-0 text-xs">
                      <div className="truncate font-semibold text-slate-900">本月电子工资条已发</div>
                      <div className="mt-0.5 whitespace-nowrap text-[11px] text-slate-500 tabular-nums">
                        已发 {visiblePayrolls.length - totals.pending}/{visiblePayrolls.length} 份 · 待发{' '}
                        {totals.pending} 份
                      </div>
                    </div>
                  </div>
                  {totals.pending > 0 && (
                    <ActionPill className={`shrink-0 ${HR_PILL_INLINE_CLS}`} onClick={releaseAllPendingPayrolls}>
                      一键发薪
                    </ActionPill>
                  )}
                </div>
              </div>
            </SurfaceCard>
          </div>
        </>
      ) : (
        <div className="px-3 sm:px-4 lg:px-6">
          <SurfaceCard
            title="我的个人薪资明细"
            badge={visiblePayrolls[0]?.month || '2026-12'}
            icon={<Wallet className="h-3.5 w-3.5" />}
            tone="brand"
            extra={
              visiblePayrolls[0] && (
                <ActionPill
                  className={HR_PILL_INLINE_CLS}
                  onClick={() => setActivePayslipId(visiblePayrolls[0].id)}
                >
                  <Receipt className="h-3 w-3 shrink-0" />
                  查看电子工资条
                </ActionPill>
              )
            }
          >
            <CategoryBar segments={paySegments} />
          </SurfaceCard>
        </div>
      )}

      {tab === 'payroll' ? (
        <>
        {/* 手机端电子工资条商业卡片流 (<768px) */}
        <div className="space-y-2.5 px-3 pb-4 md:hidden">
          {filteredPayrolls.length === 0 ? (
            <HrMobileEmptyCard
              title={hasCompManageAccess ? '未找到匹配的工资条记录' : '本月个人工资条待生成'}
              onReset={keyword ? () => setKeyword('') : undefined}
            />
          ) : (
            filteredPayrolls.map((p) => (
              <HrMobileCard key={p.id} onClick={() => setActivePayslipId(p.id)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <AvatarChip name={p.empName} size="md" />
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-bold text-slate-900">{p.empName}</div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {p.title} · {p.dept.replace(/（.*?）/g, '')}
                      </div>
                    </div>
                  </div>
                  <StatusBadge value={p.status} />
                </div>

                {/* 本月实发金额主读数条 */}
                <div className="mt-2.5 flex items-baseline justify-between rounded-lg bg-[#F4F7FF] px-3 py-2 tabular-nums">
                  <span className="text-[11px] font-medium text-[#1D46B8]">本月实发金额</span>
                  {isMaskedSelf ? (
                    <span className="font-mono text-base font-bold text-slate-500">
                      {maskSalaryDisplay()}
                    </span>
                  ) : (
                    <AmountCell value={p.netPay} className="text-base" />
                  )}
                </div>

                <HrCardMetricStrip
                  className="mt-2"
                  items={[
                    {
                      label: '基本薪',
                      value: isMaskedSelf ? maskSalaryDisplay() : `¥${p.basePay.toLocaleString()}`,
                    },
                    {
                      label: '绩效奖',
                      value: isMaskedSelf ? (
                        maskSalaryDisplay()
                      ) : (
                        <span className="text-[#0F8A5F]">¥{p.perfBonus.toLocaleString()}</span>
                      ),
                    },
                    {
                      label: '贡献激励',
                      value: isMaskedSelf ? (
                        maskSalaryDisplay()
                      ) : p.contributionBonus > 0 ? (
                        <span className="text-[#2356D8]">+¥{p.contributionBonus.toLocaleString()}</span>
                      ) : (
                        <span className="text-slate-400">¥0</span>
                      ),
                    },
                  ]}
                />

                <div
                  className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    五险一金 {isMaskedSelf ? maskSalaryDisplay() : `-¥${p.socialDeduction.toLocaleString()}`}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <ActionPill
                      variant="neutral"
                      className={`!h-9 !px-2.5 ${HR_PILL_INLINE_CLS}`}
                      onClick={() => openEmployee360(p.empId)}
                    >
                      360°
                    </ActionPill>
                    <ActionPill
                      className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                      onClick={() => setActivePayslipId(p.id)}
                    >
                      <Receipt className="h-3.5 w-3.5 shrink-0" />
                      工资条
                    </ActionPill>
                  </div>
                </div>
              </HrMobileCard>
            ))
          )}
          <HrMobilePager
            total={visiblePayrolls.length}
            filteredTotal={filteredPayrolls.length}
            summaryMetrics={[
              {
                label: hasCompManageAccess ? '实发合计' : '本人实发',
                value: isMaskedSelf
                  ? maskSalaryDisplay()
                  : `¥${filteredPayrolls.reduce((s, p) => s + p.netPay, 0).toLocaleString()}`,
                tone: 'brand',
              },
            ]}
          />
        </div>

        {/* 平板优先级列分层 + 桌面完整表 (>=768px) */}
        <DataTableCard className="hidden md:block">
          <div className="overflow-x-auto">
            <table className="oa-table w-full text-xs xl:min-w-[920px]">
              <thead>
                <tr>
                  <th className="whitespace-nowrap py-2.5 pl-4 pr-2">员工</th>
                  <th className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">部门 / 职位</th>
                  <SortableTh
                    label="固定基本薪资"
                    sortKey="basePay"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    align="right"
                    className="px-2"
                  />
                  <SortableTh
                    label="绩效浮动奖金"
                    sortKey="perfBonus"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    align="right"
                    className="px-2"
                  />
                  <SortableTh
                    label="突出贡献激励"
                    sortKey="contributionBonus"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    align="right"
                    className="hidden px-2 xl:table-cell"
                  />
                  <th className="hidden whitespace-nowrap px-2 py-2.5 text-right xl:table-cell">五险一金个人</th>
                  <SortableTh
                    label="本月实发金额"
                    sortKey="netPay"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    align="right"
                    className="px-2"
                  />
                  <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">状态 / 工资条</th>
                </tr>
              </thead>
              <tbody>
                {filteredPayrolls.length === 0 ? (
                  <TableEmptyState
                    colSpan={8}
                    title={hasCompManageAccess ? '未找到匹配的工资条记录' : '本月个人工资条待生成'}
                    onReset={keyword ? () => setKeyword('') : undefined}
                  />
                ) : (
                  filteredPayrolls.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => setActivePayslipId(p.id)}
                    className="oa-row cursor-pointer"
                  >
                    <td
                      className={`whitespace-nowrap pl-4 pr-2 ${cellPy}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEmployee360(p.empId);
                      }}
                    >
                      <AvatarChip name={p.empName} showName />
                    </td>
                    <td className={`hidden max-w-[136px] px-2 lg:table-cell xl:max-w-[180px] ${cellPy}`}>
                      <div className="truncate font-medium text-slate-800" title={p.title}>{p.title}</div>
                      <div className="truncate text-[11px] text-slate-400" title={p.dept}>{p.dept}</div>
                    </td>
                    <td className={`whitespace-nowrap px-2 text-right ${cellPy}`}>
                      {isMaskedSelf ? (
                        <span className="font-mono text-slate-400">{maskSalaryDisplay()}</span>
                      ) : (
                        <AmountCell value={p.basePay} tone="muted" />
                      )}
                    </td>
                    <td className={`whitespace-nowrap px-2 text-right ${cellPy}`}>
                      {isMaskedSelf ? (
                        <span className="font-mono text-slate-400">{maskSalaryDisplay()}</span>
                      ) : (
                        <AmountCell value={p.perfBonus} tone="emerald" />
                      )}
                    </td>
                    <td className={`hidden whitespace-nowrap px-2 text-right xl:table-cell ${cellPy}`}>
                      {isMaskedSelf ? (
                        <span className="font-mono text-slate-400">{maskSalaryDisplay()}</span>
                      ) : p.contributionBonus > 0 ? (
                        <AmountCell value={p.contributionBonus} prefix="+¥" tone="brand" />
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className={`hidden whitespace-nowrap px-2 text-right text-slate-400 tabular-nums xl:table-cell ${cellPy}`}>
                      {isMaskedSelf ? maskSalaryDisplay() : `-¥${p.socialDeduction.toLocaleString()}`}
                    </td>
                    <td className={`whitespace-nowrap px-2 text-right ${cellPy}`}>
                      {isMaskedSelf ? (
                        <span className="font-mono font-semibold text-slate-500">{maskSalaryDisplay()}</span>
                      ) : (
                        <AmountCell value={p.netPay} />
                      )}
                    </td>
                    <td
                      className={`whitespace-nowrap pl-2 pr-4 text-right ${cellPy}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-2">
                        <StatusBadge value={p.status} />
                        <ActionPill
                          variant="neutral"
                          className={HR_PILL_INLINE_CLS}
                          onClick={() => setActivePayslipId(p.id)}
                        >
                          <Receipt className="h-3 w-3 shrink-0" />
                          工资条
                        </ActionPill>
                      </div>
                    </td>
                  </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={visiblePayrolls.length}
            filteredTotal={filteredPayrolls.length}
            summaryMetrics={[
              {
                label: hasCompManageAccess ? '筛选实发合计' : '本人实发金额',
                value: isMaskedSelf
                  ? maskSalaryDisplay()
                  : `¥${filteredPayrolls.reduce((s, p) => s + p.netPay, 0).toLocaleString()}`,
                tone: 'brand',
              },
              {
                label: hasCompManageAccess ? '贡献激励合计' : '贡献激励',
                value: isMaskedSelf
                  ? maskSalaryDisplay()
                  : `¥${filteredPayrolls.reduce((s, p) => s + p.contributionBonus, 0).toLocaleString()}`,
                tone: 'emerald',
              },
            ]}
          />
        </DataTableCard>
        </>
      ) : (
        <>
        {/* 手机端调薪与荣誉卡片流 (<768px) */}
        <div className="space-y-2.5 px-3 pb-4 md:hidden">
          {filteredSalaryHonorLogs.length === 0 ? (
            <HrMobileEmptyCard
              title="未找到匹配的调薪或荣誉记录"
              onReset={keyword.trim() ? () => setKeyword('') : undefined}
            />
          ) : (
            filteredSalaryHonorLogs.map((log) => {
              const pct =
                log.beforeSalary && log.afterSalary && log.beforeSalary > 0
                  ? (((log.afterSalary - log.beforeSalary) / log.beforeSalary) * 100).toFixed(1)
                  : null;
              return (
                <HrMobileCard key={log.id} onClick={() => openEmployee360(log.empId)}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <AvatarChip name={log.empName} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-bold text-slate-900">{log.empName}</span>
                          <StatusBadge value={log.changeType} />
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                      {log.date}
                    </span>
                  </div>

                  {log.beforeSalary && log.afterSalary && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs tabular-nums">
                      <span className="text-[11px] text-slate-400">月基本薪变动</span>
                      {isMaskedSelf ? (
                        <span className="font-mono text-slate-400">{maskSalaryDisplay()}</span>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <AmountCell value={log.beforeSalary} tone="muted" />
                          <span className="text-slate-300">→</span>
                          <AmountCell value={log.afterSalary} tone="emerald" />
                          {pct && (
                            <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-bold text-[#0F8A5F]">
                              +{pct}%
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {log.honorTitle && (
                    <div className="mt-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                        <Award className="h-3 w-3 shrink-0" />
                        {log.honorTitle}
                      </span>
                    </div>
                  )}

                  <div className="mt-2 text-xs leading-relaxed text-slate-600">{log.reason}</div>
                </HrMobileCard>
              );
            })
          )}
          <HrMobilePager
            total={visibleSalaryHonorLogs.length}
            filteredTotal={filteredSalaryHonorLogs.length}
            summaryMetrics={[
              {
                label: hasCompManageAccess ? '年度记录数' : '可见记录',
                value: `${visibleSalaryHonorLogs.length} 条`,
                tone: 'emerald',
              },
            ]}
          />
        </div>

        {/* 平板优先级列分层 + 桌面完整表 (>=768px) */}
        <DataTableCard className="hidden md:block">
          <div className="overflow-x-auto">
            <table className="oa-table w-full text-xs xl:min-w-[880px]">
              <thead>
                <tr>
                  <th className="whitespace-nowrap py-2.5 pl-4 pr-2">生效日期</th>
                  <th className="whitespace-nowrap px-2 py-2.5">员工</th>
                  <th className="whitespace-nowrap px-2 py-2.5">变更类别</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right">月基本薪变动</th>
                  <th className="whitespace-nowrap px-2 py-2.5">授予荣誉</th>
                  <th className="hidden whitespace-nowrap py-2.5 pl-2 pr-4 xl:table-cell">评定依据说明</th>
                </tr>
              </thead>
              <tbody>
                {filteredSalaryHonorLogs.length === 0 ? (
                  <TableEmptyState
                    colSpan={6}
                    title="未找到匹配的调薪或荣誉记录"
                    onReset={keyword.trim() ? () => setKeyword('') : undefined}
                  />
                ) : (
                  filteredSalaryHonorLogs.map((log) => {
                  const pct =
                    log.beforeSalary && log.afterSalary && log.beforeSalary > 0
                      ? (((log.afterSalary - log.beforeSalary) / log.beforeSalary) * 100).toFixed(1)
                      : null;
                  return (
                    <tr
                      key={log.id}
                      onClick={() => openEmployee360(log.empId)}
                      className="oa-row cursor-pointer"
                    >
                      <td className={`pl-5 pr-3 font-mono text-[11.5px] text-slate-500 tabular-nums ${cellPy}`}>
                        {log.date}
                      </td>
                      <td className={`px-3 ${cellPy}`}>
                        <button type="button" aria-haspopup="dialog" className="rounded-md text-left focus-visible:ring-2 focus-visible:ring-brand-500"><AvatarChip name={log.empName} showName /></button>
                      </td>
                      <td className={`px-3 ${cellPy}`}>
                        <StatusBadge value={log.changeType} />
                      </td>
                      <td className={`px-3 text-right ${cellPy}`}>
                        {log.beforeSalary && log.afterSalary ? (
                          isMaskedSelf ? (
                            <span className="font-mono text-slate-400">{maskSalaryDisplay()}</span>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <AmountCell value={log.beforeSalary} tone="muted" />
                              <span className="text-slate-300">→</span>
                              <AmountCell value={log.afterSalary} tone="emerald" />
                              {pct && (
                                <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-bold text-[#0F8A5F] tabular-nums">
                                  +{pct}%
                                </span>
                              )}
                            </div>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className={`px-3 ${cellPy}`}>
                        {log.honorTitle ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                            <Award className="h-3 w-3 shrink-0" />
                            {log.honorTitle}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className={`hidden pl-2 pr-4 text-slate-600 xl:table-cell ${cellPy}`}>{log.reason}</td>
                    </tr>
                  );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={visibleSalaryHonorLogs.length}
            filteredTotal={filteredSalaryHonorLogs.length}
            summaryMetrics={[
              {
                label: hasCompManageAccess ? '年度记录数' : '个人可见记录',
                value: `${visibleSalaryHonorLogs.length} 条`,
                tone: 'emerald',
              },
            ]}
          />
        </DataTableCard>
        </>
      )}

      {hasCompManageAccess && (
      <Modal
        open={adjustOpen}
        onClose={() => { if (!saving) setAdjustOpen(false); }}
        title="登记年度调薪与荣誉表彰"
        icon={<Award className="h-4 w-4" />}
        tone="amber"
        maxWidthClass="max-w-xl"
        footerLeft={salaryBlock || (changeType === '荣誉表彰' ? '' : selectedSlip?.month)}
        footer={
          <>
            <button type="button" disabled={saving} onClick={() => setAdjustOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleSaveAdjust}
              className="oa-btn-brand text-xs"
            >
              {saving ? '保存中…' : '确认并记入档案'}
            </button>
          </>
        }
      >
        {(() => {
          const targetEmp = activeEmps.find((e) => e.id === selEmpId);
          const curSalary = targetEmp?.baseMonthlySalary ?? 0;
          const delta = afterSalary - curSalary;
          const pct = curSalary > 0 ? ((delta / curSalary) * 100).toFixed(1) : '0.0';
          const meritPlan = targetEmp
            ? computeRetentionAndMeritPlan(
                targetEmp,
                activeEmps,
                salaryHonorLogs,
                attendanceList,
                getLiveOaMetrics(targetEmp),
                changeType
              )
            : null;
          return (
            <div className="space-y-4">
              {meritPlan && (
                <div className="rounded-xl border border-[#DCE3EE] bg-[#FAFBFD] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                      <span className="font-semibold text-slate-800">
                        同序列分位 {meritPlan.compaRatioPct}%（{meritPlan.bandLabel}）
                      </span>
                      <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                        辅助建议
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          meritPlan.retentionLevel === '重点保留'
                            ? 'bg-rose-50 text-[#BE123C]'
                            : meritPlan.retentionLevel === '持续关注'
                            ? 'bg-amber-50 text-[#B45309]'
                            : 'bg-emerald-50 text-[#0F8A5F]'
                        }`}
                      >
                        {meritPlan.retentionLevel}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {changeType !== '荣誉表彰' && (
                        <button
                          type="button"
                          onClick={() => setAfterSalary(meritPlan.suggestedSalary)}
                          className="rounded-md bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FE]"
                        >
                          套用建议 ¥{meritPlan.suggestedSalary.toLocaleString()}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setReason(meritPlan.draftReason);
                          if (!honorTitle) setHonorTitle(meritPlan.suggestedHonor);
                        }}
                        className="rounded-md border border-[#D8E0EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-[#2356D8] hover:text-[#2356D8]"
                      >
                        生成评定依据
                      </button>
                    </div>
                  </div>
                  {changeType !== '荣誉表彰' && (
                    <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                      参考区间：+{meritPlan.suggestedMinPct}% ~ +{meritPlan.suggestedMaxPct}%（同序列中位月薪 ¥
                      {meritPlan.trackMedianSalary.toLocaleString()}）
                    </div>
                  )}
                </div>
              )}

              <FormField label="登记类型" required>
                <ChoiceCardGroup
                  cols={3}
                  value={changeType}
                  onChange={(v) => setChangeType(v)}
                  options={[
                    { value: '年度调薪', label: '年度调薪', hint: '结合年度绩效', icon: <TrendingUp className="h-3.5 w-3.5" />, accent: 'emerald' },
                    { value: '晋升调薪', label: '晋升调薪', hint: '职级跃迁定薪', icon: <Sparkles className="h-3.5 w-3.5" />, accent: 'indigo' },
                    { value: '荣誉表彰', label: '荣誉表彰', hint: '仅授予荣誉勋章', icon: <Award className="h-3.5 w-3.5" />, accent: 'amber' },
                  ]}
                />
              </FormField>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="选择员工" required>
                  <select aria-label="选择员工"
                    value={selEmpId}
                    onChange={(e) => handleSelectEmp(e.target.value)}
                    className="oa-input w-full"
                  >
                    {activeEmps.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} · {e.title}{!privacyMasked && `（¥${e.baseMonthlySalary.toLocaleString()}）`}
                      </option>
                    ))}
                  </select>
                </FormField>
                {changeType !== '荣誉表彰' && (
                  <FormField label="调整后月基本薪资" required>
                    <StepperNumberInput
                      value={afterSalary}
                      onChange={setAfterSalary}
                      min={5000}
                      max={120000}
                      step={500}
                      prefix="¥"
                      unit="/月"
                    />
                  </FormField>
                )}
              </div>

              {changeType !== '荣誉表彰' && targetEmp && (
                <LivePreviewStrip
                  tone={delta >= 0 ? 'emerald' : 'amber'}
                  icon={<Wallet className="h-4 w-4" />}
                  title={`${targetEmp.name} 月薪变动测算`}
                  detail={
                    <span className="tabular-nums">
                      ¥{curSalary.toLocaleString()} → ¥{afterSalary.toLocaleString()}（年增 ¥
                      {(delta * 12).toLocaleString()}）
                    </span>
                  }
                  right={
                    <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold tabular-nums shadow-sm">
                      {delta >= 0 ? `+${pct}%` : `${pct}%`}
                    </span>
                  }
                />
              )}

              <FormField required={changeType === '荣誉表彰'} label={changeType === '荣誉表彰' ? '授予荣誉称号' : '同步授予年度荣誉（选填）'}>
                <div className="space-y-2">
                  <input
                    aria-label="荣誉称号"
                    value={honorTitle}
                    onChange={(e) => setHonorTitle(e.target.value)}
                    placeholder="输入荣誉称号或点选下方常用奖项"
                    className="oa-input w-full"
                  />
                  <QuickPresetChips
                    options={[
                      channelEnabled ? '年度新渠道开拓先锋' : '年度新业务开拓先锋',
                      '金牌解决方案架构师',
                      'MSP 服务卓越之星',
                      '技术创新突破金奖',
                    ]}
                    activeValue={honorTitle}
                    onSelect={setHonorTitle}
                  />
                </div>
              </FormField>

              <FormField label="调薪 / 表彰依据" required>
                <textarea aria-label="调薪 / 表彰依据"
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    channelEnabled
                      ? '填写关键业绩达成、新开渠道/客户或产品方案贡献事迹'
                      : '填写关键业绩达成、新开客户或产品方案贡献事迹'
                  }
                  className="oa-input w-full py-2"
                />
              </FormField>
            </div>
          );
        })()}
      </Modal>
      )}

      <Modal
        open={Boolean(activePayslip)}
        onClose={() => !releasing && setActivePayslipId(null)}
        title={activePayslip ? `${activePayslip.month} 电子工资条` : ''}
        subtitle={activePayslip ? `${activePayslip.empName} · ${activePayslip.dept} · ${activePayslip.title}` : ''}
        icon={<Receipt className="h-4 w-4" />}
        badge={activePayslip ? <StatusBadge value={activePayslip.status} /> : undefined}
        tone={activePayslip?.status === '已发放' ? 'emerald' : 'brand'}
        maxWidthClass="max-w-lg"
        footer={
          activePayslip ? (
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className="oa-btn-ghost text-xs"
              >
                <Printer className="h-3.5 w-3.5" />
                打印凭证
              </button>
              {hasCompManageAccess && activePayslip.status === '待发放' ? (
                <button
                  type="button"
                  disabled={releasing}
                  onClick={() => void releasePayroll(activePayslip.id)}
                  className="oa-btn-brand text-xs"
                >
                  <Send className="h-3.5 w-3.5" />
                  {releasing ? '发放中…' : '确认发放本份'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const empId = activePayslip.empId;
                    setActivePayslipId(null);
                    openEmployee360(empId);
                  }}
                  className="oa-btn-subtle text-xs"
                >
                  查看 360° 档案
                </button>
              )}
            </>
          ) : null
        }
      >
        {activePayslip && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/65 px-4 py-3 sm:px-5 sm:py-4">
              <div>
                <div className="text-[11px] font-medium text-[#1D46B8]">本月实发金额（税后）</div>
                <div className="mt-1 font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {isMaskedSelf
                    ? maskSalaryDisplay()
                    : `¥${activePayslip.netPay.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`}
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="font-semibold text-slate-800">{activePayslip.month} 薪资周期</div>
                <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  应发{' '}
                  {isMaskedSelf
                    ? maskSalaryDisplay()
                    : `¥${(
                        activePayslip.basePay +
                        activePayslip.perfBonus +
                        activePayslip.contributionBonus
                      ).toLocaleString()}`}
                </div>
              </div>
            </div>

            <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0] bg-white px-4 text-xs">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-slate-600">固定基本薪资</span>
                {isMaskedSelf ? (
                  <span className="font-mono text-slate-400">{maskSalaryDisplay()}</span>
                ) : (
                  <AmountCell value={activePayslip.basePay} />
                )}
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-slate-600">绩效浮动奖金</span>
                {isMaskedSelf ? (
                  <span className="font-mono text-slate-400">{maskSalaryDisplay()}</span>
                ) : (
                  <AmountCell value={activePayslip.perfBonus} prefix="+¥" tone="emerald" />
                )}
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-slate-600">突出贡献专项激励</span>
                {isMaskedSelf ? (
                  <span className="font-mono text-slate-400">{maskSalaryDisplay()}</span>
                ) : activePayslip.contributionBonus > 0 ? (
                  <AmountCell value={activePayslip.contributionBonus} prefix="+¥" tone="brand" />
                ) : (
                  <span className="text-slate-400">¥0</span>
                )}
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-slate-600">五险一金个人代扣</span>
                <span className="font-semibold text-slate-500 tabular-nums">
                  {isMaskedSelf
                    ? maskSalaryDisplay()
                    : `-¥${activePayslip.socialDeduction.toLocaleString()}`}
                </span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {hasCompManageAccess && (
        <>
          <TeamMeritMatrixDrawer
            open={meritDrawerOpen}
            onClose={() => setMeritDrawerOpen(false)}
            onPickEmployeeForRaise={(plan) => {
              setSelEmpId(plan.empId);
              setChangeType('年度调薪');
              setAfterSalary(plan.suggestedSalary);
              setHonorTitle(plan.suggestedHonor);
              setReason(plan.draftReason);
              setAdjustOpen(true);
            }}
          />

          <TalentRoiAnalyticsDrawer
            open={roiDrawerOpen}
            onClose={() => setRoiDrawerOpen(false)}
          />
        </>
      )}

      <Employee360Drawer />
    </PageShell>
  );
};
