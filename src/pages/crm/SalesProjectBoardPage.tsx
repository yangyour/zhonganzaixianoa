import { useProjectChannels } from '@/hooks/useProjectChannels';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Download,
  Edit3,
  Maximize2,
  RotateCcw,
  Settings2,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { EscalationBadge, GateCheckChip, KeyProjectBadge, SlaBadge } from '@/components/common/VisualBadges';
import { DuoCloudCheckIcon, DuoPlusStarIcon, DuoSlidersIcon } from '@/components/common/ArtisanIcons';
import { Modal } from '@/components/common/Modal';
import { ProjectFormDrawer } from '@/components/forms/ProjectFormDrawer';
import { ProjectLifecycleDrawer } from '@/components/crm/ProjectLifecycleDrawer';
import { ProjectReportOverviewPanel } from '@/components/crm/ProjectReportOverviewPanel';
import { WeeklyPipelineDeltaView } from '@/components/crm/WeeklyPipelineDeltaView';
import { DealTruthRiskBadges } from '@/components/crm/DealTruthCoachPanel';
import { Customer360Drawer } from '@/components/crm/Customer360Drawer';
import { MethodologyConfigDrawer } from '@/components/crm/MethodologyConfigPanel';
import {
  FilterToolbar,
  FormattedMetricValue,
  PageShell,
  PageSkeleton,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { SavedViewBar } from '@/components/ui/SavedViewBar';
import { AmountCell, TableEmptyState } from '@/components/ui/TableKit';
import { CategoryBar } from '@/components/ui/DataVizKit';
import { ACTIVE_PROJECT_STAGES, SALES_SEVEN_STEPS } from '@/config/salesSevenSteps';
import { API_MODE } from '@/services/http';
import {
  advanceProjectStage as advanceProjectStageApi,
  getMethodologyConfig,
  validateStageAdvanceGate,
} from '@/services/api/methodology.api';
import {
  classifyEscalationLevel,
  computeProjectsBoardSnapshot,
  getProjectStageStayDays,
  normalizeStageKey,
  queryProjectsBoard,
  quickUpdateProjectStrategy,
  resolveRhythmWindows,
  type NormalizedProjectRecord,
  type PoolType,
  type ProjectStatusTab,
  type ProjectsBoardQueryParams,
  type RhythmBucket,
} from '@/services/api/salesProject.api';
import {
  getProjectsTruthfulnessAudit,
  type DealTruthAuditItem,
} from '@/services/api/salesUpgrade.api';
import { exportSafeCsv } from '@/utils/exportCsv';
import type { ProjectRecord } from '@/types/oa';

const POOL_META: {
  key: PoolType;
  label: string;
  shortLabel: string;
  headerBg: string;
  accentText: string;
  badgeBg: string;
  borderTop: string;
  dotColor: string;
}[] = [
  {
    key: '必签',
    label: '必签项目',
    shortLabel: '必签',
    headerBg: 'bg-emerald-50/85',
    accentText: 'text-[#0F8A5F]',
    badgeBg: 'bg-emerald-100/80 text-[#0F8A5F]',
    borderTop: 'border-t-2 border-t-[#0F8A5F]',
    dotColor: 'bg-[#0F8A5F]',
  },
  {
    key: '可控',
    label: '可控项目',
    shortLabel: '可控',
    headerBg: 'bg-amber-50/85',
    accentText: 'text-[#B45309]',
    badgeBg: 'bg-amber-100/80 text-[#B45309]',
    borderTop: 'border-t-2 border-t-[#D97706]',
    dotColor: 'bg-[#D97706]',
  },
  {
    key: '参与',
    label: '参与项目',
    shortLabel: '参与',
    headerBg: 'bg-rose-50/80',
    accentText: 'text-[#BE123C]',
    badgeBg: 'bg-rose-100/80 text-[#BE123C]',
    borderTop: 'border-t-2 border-t-[#DC2626]',
    dotColor: 'bg-[#DC2626]',
  },
];

export const SalesProjectBoardPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const {
    visibleProjects,
    visibleSalesTargets,
    customers,
    methodologyConfig: storedConfig,
    isFeatureEnabled,
    isProjectPriceApproved,
    updateProject,
    updateProjectStrategy,
    advanceProjectStage,
    hasPermission,
    pushToast,
  } = useOAStore();
  const projectChannels = useProjectChannels();

  const [methodologyConfig, setMethodologyConfig] = useState(storedConfig);
  useEffect(() => {
    if (API_MODE !== 'remote') {
      setMethodologyConfig(storedConfig);
      return;
    }
    const controller = new AbortController();
    void getMethodologyConfig(storedConfig, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.source === 'remote') setMethodologyConfig(result.data);
      else pushToast('销售方法论加载失败，请刷新重试', 'warning');
    }).catch(() => {});
    return () => controller.abort();
  }, [storedConfig, pushToast]);

  const loanEnabled = isFeatureEnabled('commerce.loan');
  const channelEnabled = isFeatureEnabled('basics.channel');

  const [methodOpen, setMethodOpen] = useState(false);
  const [boardViewMode, setBoardViewMode] = useState<'board' | 'report'>('board');
  const [channelFilter, setChannelFilter] = useState<string>('全部');
  const [channelMetaVersion, setChannelMetaVersion] = useState(0);
  const [keyword, setKeyword] = useState(searchParams.get('q') || '');
  const [statusTab, setStatusTab] = useState<ProjectStatusTab>('跟单中');
  const [onlyKeyProject, setOnlyKeyProject] = useState(false);
  const [onlyStagnantEscalation, setOnlyStagnantEscalation] = useState(false);
  const [onlyTruthRisk, setOnlyTruthRisk] = useState(false);
  const [truthAuditMap, setTruthAuditMap] = useState<Record<string, DealTruthAuditItem>>({});
  const [monthlyReportOpen, setMonthlyReportOpen] = useState(false);
  const [reportTab, setReportTab] = useState<'all' | 'over30' | 'over14' | 'iron'>('all');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [mobileCockpitOpen, setMobileCockpitOpen] = useState(false);
  const [weeklyReviewMode, setWeeklyReviewMode] = useState(false);

  // 12 维组合穿透筛选状态
  const [deptFilter, setDeptFilter] = useState(searchParams.get('dept') || '全部');
  const [ownerFilter, setOwnerFilter] = useState(searchParams.get('owner') || '全部');
  const [customerFilter, setCustomerFilter] = useState('全部');
  const [brandFilter, setBrandFilter] = useState('全部');
  const [stageFilter, setStageFilter] = useState(searchParams.get('stage') || '全部');
  const [riskFilter, setRiskFilter] = useState('全部');
  const [followModeFilter, setFollowModeFilter] = useState('全部');
  const [projectTypeFilter, setProjectTypeFilter] = useState('全部');
  const [driverFilter, setDriverFilter] = useState('全部');
  const [sourceFilter, setSourceFilter] = useState('全部');
  const [loanStatusFilter, setLoanStatusFilter] = useState('全部');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');

  // 签约节奏桶与排序
  const [rhythmBucket, setRhythmBucket] = useState<RhythmBucket>('all');
  const [poolSortBy, setPoolSortBy] = useState<'amount' | 'date'>('amount');

  // 三栏横向手风琴主展开池 + 单栏全屏弹窗
  const [expandedPool, setExpandedPool] = useState<PoolType>('必签');
  const [fullscreenPool, setFullscreenPool] = useState<PoolType | null>(null);

  // 抽屉状态（严格保留 ProjectLifecycleDrawer 的 projectId 契约）
  const [createOpen, setCreateOpen] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(searchParams.get('open'));
  const [inspectCustomerId, setInspectCustomerId] = useState<string | null>(null);

  // 行内快速编辑策略与下一步计划状态
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [strategyDraft, setStrategyDraft] = useState('');
  const [nextPlanDraft, setNextPlanDraft] = useState('');
  const [winStatusDraft, setWinStatusDraft] = useState<PoolType>('可控');
  const [savingInline, setSavingInline] = useState(false);

  // Remote 模式真实项目池与年度目标（与后端 /api/v1/sales/projects/board 完整适配）
  const [remoteProjects, setRemoteProjects] = useState<NormalizedProjectRecord[] | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(API_MODE === 'remote');
  const [boardFailed, setBoardFailed] = useState(false);
  const [remoteTargetWan, setRemoteTargetWan] = useState<number | undefined>(undefined);
  const fallbackProjectsRef = useRef(visibleProjects);
  fallbackProjectsRef.current = visibleProjects;
  const fallbackTargetsRef = useRef(visibleSalesTargets);
  fallbackTargetsRef.current = visibleSalesTargets;

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setKeyword(q);
    const d = searchParams.get('dept');
    if (d) setDeptFilter(d);
    const o = searchParams.get('owner');
    if (o) setOwnerFilter(o);
    const b = searchParams.get('brand');
    if (b) {
      setBrandFilter(b);
      setAdvancedOpen(true);
    }
    const st = searchParams.get('stage');
    if (st) {
      setStageFilter(st === '全部' ? '全部' : normalizeStageKey(st));
      setStatusTab('全部');
      setAdvancedOpen(true);
    }
    const ch = searchParams.get('channel');
    if (ch) {
      if (ch === '全部' || ch === '__direct__') {
        setChannelFilter(ch);
      } else {
        const matchedCh = projectChannels.find((c) => c.id === ch || c.name === ch);
        setChannelFilter(matchedCh ? matchedCh.id : '全部');
      }
    }
    const openId = searchParams.get('open');
    if (openId) setActiveProjectId(openId);
  }, [searchParams]);

  const baseEmpDeptMap = useMemo(() => {
    const map = new Map<string, string>();
    ORG_EMPLOYEES.forEach((e) => map.set(e.name, e.dept));
    return map;
  }, []);

  const reloadRemoteBoard = useCallback(
    async (signal?: AbortSignal) => {
      if (API_MODE !== 'remote') return;
      setRemoteLoading(true);
      setBoardFailed(false);
      try {
        const res = await queryProjectsBoard(
          { statusTab: '全部', includePaused: true },
          {
            projects: fallbackProjectsRef.current,
            targets: fallbackTargetsRef.current,
            empDeptMap: baseEmpDeptMap,
          },
          signal
        );
        if (signal?.aborted) return;
        if (res.source === 'remote' && res.data) {
          const allList = (res.data.allProjects ?? res.data.filtered ?? []) as NormalizedProjectRecord[];
          setRemoteProjects(allList);
          setRemoteTargetWan(res.data.backendTargetWan);
        } else if (!signal?.aborted) {
          setBoardFailed(true);
        }
      } catch {
        if (!signal?.aborted) setBoardFailed(true);
      } finally {
        if (!signal?.aborted) setRemoteLoading(false);
      }
    },
    [baseEmpDeptMap, pushToast]
  );

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    void reloadRemoteBoard(ctrl.signal);
    return () => ctrl.abort();
  }, [reloadRemoteBoard]);

  const sourceProjects: NormalizedProjectRecord[] = useMemo(
    () => (API_MODE === 'remote' ? remoteProjects ?? [] : (visibleProjects as NormalizedProjectRecord[])),
    [remoteProjects, visibleProjects]
  );

  useEffect(() => {
    const controller = new AbortController();
    void getProjectsTruthfulnessAudit({ projects: sourceProjects }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setTruthAuditMap(res);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [sourceProjects]);

  const truthRiskIdSet = useMemo(
    () =>
      new Set(
        Object.values(truthAuditMap)
          .filter((item) => item.signals.length > 0)
          .map((item) => item.projectId)
      ),
    [truthAuditMap]
  );
  const truthRiskCount = truthRiskIdSet.size;

  const effectiveBoardProjects = useMemo(
    () => (onlyTruthRisk ? sourceProjects.filter((p) => truthRiskIdSet.has(p.id)) : sourceProjects),
    [onlyTruthRisk, sourceProjects, truthRiskIdSet]
  );

  const empDeptMap = useMemo(() => {
    const map = new Map<string, string>(baseEmpDeptMap);
    sourceProjects.forEach((p) => {
      if (p.deptName && p.salesOwner) {
        map.set(p.salesOwner, p.deptName);
      }
    });
    return map;
  }, [baseEmpDeptMap, sourceProjects]);

  const warnDays = methodologyConfig.stageWarnDays || 14;
  const escalationDays = methodologyConfig.stageEscalationDays || 30;
  const riskOptions = methodologyConfig.options.riskTypes;

  const getStageLabel = (st: string) => {
    const found = methodologyConfig.stages.find((s) => s.stageKey === st);
    if (!found) return st;
    return found.locked ? found.title : `${found.code} ${found.title}`;
  };

  const depts = useMemo(() => {
    const set = new Set<string>();
    sourceProjects.forEach((p) => {
      const d = p.deptName || empDeptMap.get(p.salesOwner);
      if (d) set.add(d);
    });
    return ['全部', ...Array.from(set)];
  }, [sourceProjects, empDeptMap]);

  const owners = useMemo(
    () => [
      '全部',
      ...Array.from(
        new Set(
          sourceProjects
            .filter((p) => deptFilter === '全部' || (p.deptName || empDeptMap.get(p.salesOwner)) === deptFilter)
            .map((p) => p.salesOwner)
        )
      ),
    ],
    [sourceProjects, deptFilter, empDeptMap]
  );

  const brands = useMemo(
    () => ['全部', ...Array.from(new Set(sourceProjects.flatMap((p) => p.vendorBrands || [p.brand]).filter(Boolean)))],
    [sourceProjects]
  );
  const customerNames = useMemo(
    () => ['全部', ...Array.from(new Set(sourceProjects.map((p) => p.customerName).filter(Boolean)))],
    [sourceProjects]
  );
  const drivers = useMemo(
    () => ['全部', ...Array.from(new Set(sourceProjects.map((p) => p.driver).filter(Boolean)))],
    [sourceProjects]
  );
  const sources = useMemo(
    () => ['全部', ...Array.from(new Set(sourceProjects.map((p) => p.source).filter(Boolean)))],
    [sourceProjects]
  );

  const queryParams: ProjectsBoardQueryParams = useMemo(
    () => ({
      statusTab,
      keyword,
      channelId: channelFilter,
      dept: deptFilter,
      owner: ownerFilter,
      customer: customerFilter,
      brand: brandFilter,
      stage: stageFilter,
      riskType: riskFilter,
      followMode: followModeFilter,
      projectType: projectTypeFilter,
      driver: driverFilter,
      source: sourceFilter,
      loanStatus: loanEnabled ? loanStatusFilter : '全部',
      rhythmBucket,
      dateStart,
      dateEnd,
      onlyKeyProject,
      onlyStagnantEscalation,
      sortBy: poolSortBy,
      warnDays,
      escalationDays,
    }),
    [
      statusTab,
      keyword,
      channelFilter,
      channelMetaVersion,
      deptFilter,
      ownerFilter,
      customerFilter,
      brandFilter,
      stageFilter,
      riskFilter,
      followModeFilter,
      projectTypeFilter,
      driverFilter,
      sourceFilter,
      loanEnabled,
      loanStatusFilter,
      rhythmBucket,
      dateStart,
      dateEnd,
      onlyKeyProject,
      onlyStagnantEscalation,
      poolSortBy,
      warnDays,
      escalationDays,
    ]
  );

  // 基于真实项目池计算三栏手风琴驾驶舱快照（12 维筛选 + 节奏桶 + 7 阶漏斗 + 停滞升级统计）
  const board = useMemo(
    () =>
      computeProjectsBoardSnapshot(effectiveBoardProjects, API_MODE === 'remote' ? [] : visibleSalesTargets, queryParams, {
        methodologyConfig,
        empDeptMap,
        overrideTargetWan: remoteTargetWan,
      }),
    [effectiveBoardProjects, visibleSalesTargets, queryParams, methodologyConfig, empDeptMap, remoteTargetWan]
  );

  const fallbackRhythm = useMemo(() => resolveRhythmWindows(sourceProjects), [sourceProjects]);
  const metrics = board?.metrics ?? {
    signedWan: 0,
    targetWan: remoteTargetWan ?? 0,
    achievePct: 0,
    rawTotalWan: 0,
    weightedWan: 0,
    weightedRatioPct: 0,
    thisWeek: { count: 0, wan: 0 },
    nextWeek: { count: 0, wan: 0 },
    thisMonth: { count: 0, wan: 0 },
    reviewWeekCnt: 0,
    reviewWeekWan: 0,
    reviewMonthCnt: 0,
    reviewMonthWan: 0,
    reviewCurrentCnt: 0,
    reviewCurrentWan: 0,
  };
  const funnelStages = Array.isArray(board?.funnel) ? board.funnel : [];
  const escalationStats = {
    over30: Array.isArray(board?.escalation?.over30) ? board.escalation.over30 : [],
    over14: Array.isArray(board?.escalation?.over14) ? board.escalation.over14 : [],
    healthyActive: Array.isArray(board?.escalation?.healthyActive) ? board.escalation.healthyActive : [],
    ironActive: Array.isArray(board?.escalation?.ironActive) ? board.escalation.ironActive : [],
    totalEscalated: Number.isFinite(board?.escalation?.totalEscalated)
      ? board.escalation.totalEscalated
      : 0,
  };
  const rhythmDates = board?.rhythmDates ?? fallbackRhythm;

  const handleRemoteProjectPatch = useCallback((id: string, patch: Partial<ProjectRecord>) => {
    setRemoteProjects((prev) =>
      prev ? prev.map((p) => (p.id === id ? { ...p, ...patch } : p)) : prev
    );
    setChannelMetaVersion((v) => v + 1);
  }, []);

  const activeProjectRecord = useMemo(
    () => (activeProjectId ? sourceProjects.find((p) => p.id === activeProjectId) || null : null),
    [activeProjectId, sourceProjects]
  );

  const activeFilterCount = [
    deptFilter !== '全部',
    ownerFilter !== '全部',
    customerFilter !== '全部',
    brandFilter !== '全部',
    stageFilter !== '全部',
    riskFilter !== '全部',
    followModeFilter !== '全部',
    projectTypeFilter !== '全部',
    driverFilter !== '全部',
    sourceFilter !== '全部',
    loanEnabled && loanStatusFilter !== '全部',
    rhythmBucket !== 'all',
    Boolean(dateStart),
    Boolean(dateEnd),
  ].filter(Boolean).length;

  const totalEvidenceSlots = useMemo(
    () => SALES_SEVEN_STEPS.reduce((s, st) => s + st.evidences.length, 0),
    []
  );

  const reportRows = useMemo(() => {
    if (reportTab === 'over30') return escalationStats.over30;
    if (reportTab === 'over14') return escalationStats.over14;
    if (reportTab === 'iron') return escalationStats.ironActive;
    const seen = new Set<string>();
    return [
      ...escalationStats.over30,
      ...escalationStats.over14,
      ...escalationStats.ironActive,
    ].filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [reportTab, escalationStats]);

  const isQuarterPresetActive =
    dateStart === rhythmDates.quarterStart && dateEnd === rhythmDates.quarterEnd;

  const hasAnyFilter =
    activeFilterCount > 0 ||
    channelFilter !== '全部' ||
    Boolean(keyword.trim()) ||
    onlyKeyProject ||
    onlyStagnantEscalation ||
    onlyTruthRisk ||
    statusTab !== '跟单中';

  const savedViewFilters = useMemo(
    () => ({
      statusTab,
      keyword,
      channelFilter,
      deptFilter,
      ownerFilter,
      customerFilter,
      brandFilter,
      stageFilter,
      riskFilter,
      followModeFilter,
      projectTypeFilter,
      driverFilter,
      sourceFilter,
      loanStatusFilter,
      rhythmBucket,
      dateStart,
      dateEnd,
      onlyKeyProject,
      onlyStagnantEscalation,
      onlyTruthRisk,
    }),
    [
      statusTab,
      keyword,
      channelFilter,
      deptFilter,
      ownerFilter,
      customerFilter,
      brandFilter,
      stageFilter,
      riskFilter,
      followModeFilter,
      projectTypeFilter,
      driverFilter,
      sourceFilter,
      loanStatusFilter,
      rhythmBucket,
      dateStart,
      dateEnd,
      onlyKeyProject,
      onlyStagnantEscalation,
      onlyTruthRisk,
    ]
  );

  const handleApplySavedView = useCallback((filters: Partial<typeof savedViewFilters>) => {
    setStatusTab((filters.statusTab as ProjectStatusTab) || '跟单中');
    setKeyword(typeof filters.keyword === 'string' ? filters.keyword : '');
    setChannelFilter(typeof filters.channelFilter === 'string' ? filters.channelFilter : '全部');
    setDeptFilter(typeof filters.deptFilter === 'string' ? filters.deptFilter : '全部');
    setOwnerFilter(typeof filters.ownerFilter === 'string' ? filters.ownerFilter : '全部');
    setCustomerFilter(typeof filters.customerFilter === 'string' ? filters.customerFilter : '全部');
    setBrandFilter(typeof filters.brandFilter === 'string' ? filters.brandFilter : '全部');
    setStageFilter(typeof filters.stageFilter === 'string' ? filters.stageFilter : '全部');
    setRiskFilter(typeof filters.riskFilter === 'string' ? filters.riskFilter : '全部');
    setFollowModeFilter(typeof filters.followModeFilter === 'string' ? filters.followModeFilter : '全部');
    setProjectTypeFilter(typeof filters.projectTypeFilter === 'string' ? filters.projectTypeFilter : '全部');
    setDriverFilter(typeof filters.driverFilter === 'string' ? filters.driverFilter : '全部');
    setSourceFilter(typeof filters.sourceFilter === 'string' ? filters.sourceFilter : '全部');
    setLoanStatusFilter(typeof filters.loanStatusFilter === 'string' ? filters.loanStatusFilter : '全部');
    setRhythmBucket((filters.rhythmBucket as RhythmBucket) || 'all');
    setDateStart(typeof filters.dateStart === 'string' ? filters.dateStart : '');
    setDateEnd(typeof filters.dateEnd === 'string' ? filters.dateEnd : '');
    setOnlyKeyProject(Boolean(filters.onlyKeyProject));
    setOnlyStagnantEscalation(Boolean(filters.onlyStagnantEscalation));
    setOnlyTruthRisk(Boolean(filters.onlyTruthRisk));
  }, []);

  const resetFilters = () => {
    setKeyword('');
    setChannelFilter('全部');
    setDeptFilter('全部');
    setOwnerFilter('全部');
    setCustomerFilter('全部');
    setBrandFilter('全部');
    setStageFilter('全部');
    setRiskFilter('全部');
    setFollowModeFilter('全部');
    setProjectTypeFilter('全部');
    setDriverFilter('全部');
    setSourceFilter('全部');
    setLoanStatusFilter('全部');
    setRhythmBucket('all');
    setDateStart('');
    setDateEnd('');
    setOnlyKeyProject(false);
    setOnlyStagnantEscalation(false);
    setOnlyTruthRisk(false);
    setStatusTab('跟单中');
  };

  const handleExportMonthlyReport = () => {
    if (!hasPermission('data:export')) {
      pushToast('当前账号无导出权限', 'warning');
      return;
    }
    exportSafeCsv(
      '重点项目月报与滞留升级清单',
      [
        '项目编号',
        '项目名称',
        '客户名称',
        '当前阶段',
        '预签金额(万)',
        '阶段停留天数',
        '未跟进天数',
        '升级机制',
        'POC签字',
        'ATB审批',
        '三方交接',
        '销售',
        '售前',
        '交付',
      ],
      reportRows.map((p) => {
        const stay = getProjectStageStayDays(p);
        const level =
          stay >= escalationDays ? '区域管理平台会' : stay >= warnDays ? '项目分析会' : '正常推进';
        return [
          p.ironTriangleCode || p.code,
          p.name,
          p.customerName,
          p.stage,
          (p.expectedAmount / 10000).toFixed(1),
          stay,
          p.stagnantDays ?? 0,
          level,
          p.pocMeetings?.signedReportUploaded ? '已签字' : '待完成',
          p.reviewGates?.atb || '未触发',
          p.reviewGates?.handoverSigned ? '已签认' : '待签认',
          p.salesOwner,
          p.preSalesOwner,
          p.afterSalesOwner || '何志伟',
        ];
      })
    );
  };

  const openCustomerByName = (customerName: string) => {
    const found = customers.find((c) => c.name === customerName);
    if (found) {
      setFullscreenPool(null);
      setInspectCustomerId(found.id);
    } else {
      pushToast('未找到可查看的客户档案', 'warning');
    }
  };

  const startInlineEdit = (p: ProjectRecord) => {
    if (savingInline) return;
    if (inlineEditId === p.id) {
      setInlineEditId(null);
      return;
    }
    setInlineEditId(p.id);
    setStrategyDraft(p.strategyPlan || '');
    setNextPlanDraft(p.nextPlan || '');
    setWinStatusDraft(p.winStatus);
  };

  const saveInlineEdit = async (project: ProjectRecord) => {
    if (savingInline) return;
    setSavingInline(true);
    try {
      const strategyClean = strategyDraft.trim();
      const nextPlanClean = nextPlanDraft.trim();
      const patch: Partial<ProjectRecord> = {
        strategyPlan: strategyClean,
        nextPlan: nextPlanClean,
        winStatus: winStatusDraft,
        ...(API_MODE !== 'remote' ? { lastFollowAt: rhythmDates.today, stagnantDays: 0 } : {}),
      };
      const result = await quickUpdateProjectStrategy(project.id, {
        strategyPlan: strategyClean,
        nextPlan: nextPlanClean,
        winStatus: winStatusDraft,
      });

      if (result.source === 'fallback') {
        pushToast('策略未保存，请刷新后重试', 'warning');
        return;
      }
      const inStore = API_MODE !== 'remote' && visibleProjects.some((x) => x.id === project.id);
      handleRemoteProjectPatch(project.id, patch);

      if (inStore) {
        const changedOtherFields =
          nextPlanClean !== (project.nextPlan || '') || winStatusDraft !== project.winStatus;
        if (changedOtherFields) {
          updateProject(project.id, patch);
        } else {
          updateProjectStrategy(project.id, strategyClean);
        }
      } else {
        pushToast('策略与下一步计划已保存', 'success');
      }

      setInlineEditId(null);
    } finally {
      setSavingInline(false);
    }
  };

  const handleInlineRiskChange = async (project: ProjectRecord, nextRisk: ProjectRecord['riskType']) => {
    const result = await quickUpdateProjectStrategy(project.id, { riskType: nextRisk });
    if (result.source === 'fallback') {
      pushToast('风险类型未保存', 'warning');
      return;
    }
    handleRemoteProjectPatch(project.id, { riskType: nextRisk });
    if (API_MODE !== 'remote' && visibleProjects.some((x) => x.id === project.id)) {
      updateProject(project.id, { riskType: nextRisk });
    } else {
      pushToast(`风险类型已更新为「${nextRisk}」`, 'success');
    }
  };

  const handleInlineStageChange = async (
    project: NormalizedProjectRecord,
    nextStage: ProjectRecord['stage']
  ) => {
    if (nextStage === project.stage) return;
    if (API_MODE === 'remote' && nextStage === '丢单/取消') {
      setActiveProjectId(project.id);
      pushToast('请填写丢单总结', 'info');
      return;
    }
    const inStore = API_MODE !== 'remote' && visibleProjects.some((x) => x.id === project.id);
    if (inStore && API_MODE !== 'remote') {
      advanceProjectStage(project.id, nextStage);
      return;
    }

    const effectivePriceApproved =
      Boolean(project.priceApproved) || (API_MODE !== 'remote' && isProjectPriceApproved(project.id));
    const gate = validateStageAdvanceGate({
      project,
      targetStage: nextStage,
      methodologyConfig,
      ironTriangleEnabled: isFeatureEnabled('sales.ironTriangle'),
      priceApprovalEnabled: isFeatureEnabled('sales.priceApproval'),
      priceApproved: effectivePriceApproved,
    });

    if (API_MODE !== 'remote' && !gate.ok) {
      pushToast(gate.message || '请先在项目详情内完成必检要点后再推进阶段', 'warning');
      setActiveProjectId(project.id);
      return;
    }

    const result = await advanceProjectStageApi(project.id, {
      targetStage: nextStage,
      currentStage: project.stage,
      project,
      methodologyConfig,
      ironTriangleEnabled: isFeatureEnabled('sales.ironTriangle'),
      priceApprovalEnabled: isFeatureEnabled('sales.priceApproval'),
      priceApproved: effectivePriceApproved,
    });

    if (result.source === 'fallback' || !result.data.ok) {
      pushToast(result.fallbackReason || result.data.message || '阶段未更新', 'warning');
      return;
    }
    const patch: Partial<ProjectRecord> = {
      stage: nextStage,
      projectStatus:
        nextStage === '合同签约' ? '签约' : nextStage === '丢单/取消' ? '丢单' : '跟单中',
      winStatus: project.winStatus,
      stageStayDays: 0,
      ...(API_MODE !== 'remote' ? { lastFollowAt: rhythmDates.today, stagnantDays: 0 } : {}),
    };
    handleRemoteProjectPatch(project.id, patch);
    if (inStore) {
      advanceProjectStage(project.id, nextStage);
    } else {
      pushToast(`已推进至「${nextStage}」`, 'success');
    }
  };

  const renderMobileProjectCards = (rows: ProjectRecord[]) => {
    if (rows.length === 0) {
      return (
        <div className="rounded-xl border border-[#DCE4F0] bg-white px-4 py-10 text-center text-xs text-slate-400">
          <div>暂无匹配项目</div>
          {hasAnyFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="oa-btn-ghost mt-3 h-8 px-3 text-xs active:scale-[0.98]"
            >
              重置筛选条件
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        {rows.map((p) => {
          const stay = getProjectStageStayDays(p);
          const escLevel = classifyEscalationLevel(p, warnDays, escalationDays);
          const isOverdue =
            p.stageSwitchOpen !== false &&
            p.projectStatus === '跟单中' &&
            p.expectedSignDate < rhythmDates.today;
          const isEditing = inlineEditId === p.id;
          const stageIdx = ACTIVE_PROJECT_STAGES.indexOf(
            p.stage === '丢单/取消' ? '需求挖掘' : p.stage
          );
          const stageCfg = methodologyConfig.stages.find((s) => s.stageKey === p.stage);

          return (
            <article
              key={p.id}
              className={`overflow-hidden rounded-xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors ${
                isEditing ? 'border-[#93B4FD] ring-1 ring-[#C7D8FE]' : 'border-[#DCE4F0]'
              }`}
            >
              <div className="p-3.5">
                {/* 顶行：重点/铁三角标记 + 项目名 + 原厂 Logo */}
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => { setFullscreenPool(null); setActiveProjectId(p.id); }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                        <KeyProjectBadge
                          compact
                          iron={p.operationMode === 'ironTriangle'}
                          label={p.operationMode === 'ironTriangle' ? '铁三角' : '重点'}
                        />
                      )}
                      <span className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900">
                        {p.name}
                      </span>
                    </div>
                  </button>
                  {isKnownVendor(p.brand) && (
                    <div className="shrink-0 pt-0.5">
                      <VendorLogo brand={p.brand} size="xs" variant="glyph" />
                    </div>
                  )}
                </div>

                {/* 客户、负责人与滞留预警 */}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                  <button
                    type="button"
                    onClick={() => openCustomerByName(p.customerName)}
                    className="max-w-[180px] truncate font-medium text-slate-600 hover:text-[#2356D8]"
                  >
                    {p.customerShortName || p.customerName.slice(0, 10)}
                  </button>
                  <span className="text-slate-300">·</span>
                  <span>{p.salesOwner}</span>
                  {p.ironTriangleCode && (
                    <span className="font-mono text-[10px] text-[#3730A3]">{p.ironTriangleCode}</span>
                  )}
                  {escLevel !== 'normal' && <EscalationBadge days={stay} level={escLevel} />}
                  <DealTruthRiskBadges audit={truthAuditMap[p.id]} maxBadges={2} />
                </div>

                {/* 七步进度微轨 */}
                <button
                  type="button"
                  onClick={() => { setFullscreenPool(null); setActiveProjectId(p.id); }}
                  className="mt-2.5 block w-full text-left"
                >
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#1D46B8]">{getStageLabel(p.stage)}</span>
                    <span className="font-mono text-[10.5px] tabular-nums text-slate-400">
                      {stageIdx >= 0 ? `${stageIdx + 1}/7` : '已关闭'}
                      {stageCfg ? ` · ${stageCfg.winRate}%` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {ACTIVE_PROJECT_STAGES.map((st, idx) => {
                      const passed = stageIdx >= 0 && idx < stageIdx;
                      const current = stageIdx >= 0 && idx === stageIdx;
                      return (
                        <span
                          key={st}
                          className={`h-1.5 flex-1 rounded-full ${
                            passed
                              ? 'bg-[#0F8A5F]'
                              : current
                              ? 'bg-[#2356D8]'
                              : 'bg-[#E8EEF5]'
                          }`}
                        />
                      );
                    })}
                  </div>
                </button>

                {/* 中区：三格浅铂核心微条 */}
                <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-[11px]">
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400">预签金额</div>
                    <div className="mt-0.5 truncate text-[12.5px] font-bold tabular-nums text-slate-900">
                      ¥{(p.expectedAmount / 10000).toFixed(1)}万
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400">预签日期</div>
                    <div className="mt-0.5">
                      {isOverdue ? (
                        <SlaBadge tone="overdue" label="逾期" value={p.expectedSignDate.slice(5)} compact />
                      ) : (
                        <span className="font-semibold tabular-nums text-slate-700">
                          {p.expectedSignDate.slice(5)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-[10px] text-slate-400">风险评估</div>
                    <div
                      className={`mt-0.5 truncate font-semibold ${
                        p.riskType === '无风险' ? 'text-slate-600' : 'text-[#B45309]'
                      }`}
                    >
                      {p.riskType}
                    </div>
                  </div>
                </div>

                {/* 策略与下一步计划预览（细分割线直出，杜绝卡片套边框盒） */}
                {(p.strategyPlan || p.nextPlan) && (
                  <button
                    type="button"
                    onClick={() => startInlineEdit(p)}
                    className="mt-2.5 flex w-full flex-col items-start gap-0.5 border-t border-[#EDF2F7] pt-2 text-left text-[11px] transition active:opacity-80"
                  >
                    {p.strategyPlan && (
                      <div className="line-clamp-1 text-slate-700">
                        <span className="font-medium text-slate-400">策略：</span>
                        {p.strategyPlan}
                      </div>
                    )}
                    {p.nextPlan && (
                      <div className="line-clamp-1 text-[#1D46B8]">
                        <span className="font-medium text-slate-400">下步：</span>
                        {p.nextPlan}
                      </div>
                    )}
                  </button>
                )}

                {/* 底行快捷操作（阶段推进 / 风险 / 策略编辑） */}
                <div className="mt-2.5 flex items-center gap-2 border-t border-[#EDF2F7] pt-2.5">
                  <div className="min-w-0 flex-1">
                    <Select
                      aria-label="推进阶段"
                      size="small"
                      disabled={p.stageSwitchOpen === false}
                      value={p.stage}
                      onChange={(next) =>
                        void handleInlineStageChange(
                          p as NormalizedProjectRecord,
                          next as ProjectRecord['stage']
                        )
                      }
                      popupMatchSelectWidth={false}
                      className="oa-antd-select-xs w-full"
                      styles={{ popup: { root: { minWidth: 196 } } }}
                      options={[...ACTIVE_PROJECT_STAGES, '丢单/取消'].map((st) => ({
                        value: st,
                        label: getStageLabel(st),
                      }))}
                    />
                  </div>
                  <div className="w-[104px] shrink-0">
                    <Select
                      aria-label="风险类型"
                      size="small"
                      value={p.riskType}
                      onChange={(next) =>
                        handleInlineRiskChange(p, next as ProjectRecord['riskType'])
                      }
                      popupMatchSelectWidth={false}
                      className={`oa-antd-select-xs w-full ${
                        p.riskType === '无风险' ? '' : 'oa-antd-select-amber'
                      }`}
                      styles={{ popup: { root: { minWidth: 148 } } }}
                      options={riskOptions.map((r) => ({ value: r, label: r }))}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => startInlineEdit(p)}
                    className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                      isEditing
                        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                        : 'border-[#DCE3EE] bg-white text-slate-600'
                    }`}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    策略
                  </button>
                </div>
              </div>

              {/* 行内展开快速编辑区 */}
              <AnimatePresence initial={false}>
                {isEditing && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden border-t border-[#DBEAFE] bg-[#F8FAFF]"
                  >
                    <div
                      ref={(el) => {
                        if (el) {
                          window.requestAnimationFrame(() =>
                            el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                          );
                        }
                      }}
                      className="scroll-mb-24 space-y-2.5 p-3.5 text-xs"
                    >
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          推进策略
                        </label>
                        <textarea
                          rows={2}
                          value={strategyDraft}
                          onChange={(e) => setStrategyDraft(e.target.value)}
                          aria-label="打单策略"
                          placeholder="填写打单关键突破点或风险化解方案..."
                          className="oa-input resize-none bg-white py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          下一步计划
                        </label>
                        <textarea
                          rows={2}
                          value={nextPlanDraft}
                          onChange={(e) => setNextPlanDraft(e.target.value)}
                          aria-label="下一步计划"
                          placeholder="填写本周具体跟进动作..."
                          className="oa-input resize-none bg-white py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5">
                          {(['必签', '可控', '参与'] as const).map((poolKey) => (
                            <button
                              key={poolKey}
                              type="button"
                              aria-pressed={winStatusDraft === poolKey}
                              onClick={() => setWinStatusDraft(poolKey)}
                              className={`min-h-[30px] rounded-full px-2.5 text-[11px] font-semibold transition ${
                                winStatusDraft === poolKey
                                  ? 'bg-[#2356D8] text-white'
                                  : 'bg-white text-slate-600 ring-1 ring-[#DCE3EE]'
                              }`}
                            >
                              {poolKey}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={savingInline}
                            onClick={() => setInlineEditId(null)}
                            className="oa-btn-ghost h-8 px-2.5 text-xs"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={savingInline}
                            onClick={() => void saveInlineEdit(p)}
                            className="oa-btn-save h-8 px-3 text-xs"
                          >
                            {savingInline ? '保存中...' : '保存'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </article>
          );
        })}
      </div>
    );
  };

  const renderFullPoolTable = (rows: ProjectRecord[], isFullscreen = false) => (
    <div className="overflow-x-auto">
      <table className="oa-table w-full text-xs">
        <thead>
          <tr>
            <th className="pl-3.5 pr-2 py-2">项目与客户</th>
            <th className="whitespace-nowrap px-2 py-2 text-right">
                <button
                  type="button"
                  onClick={() => setPoolSortBy((s) => (s === 'amount' ? 'date' : 'amount'))}
                  className="inline-flex items-center gap-1 hover:text-[#2356D8]"
                  title="切换按预签金额 / 预签日期排序"
                >
                  预签额 / 日期
                  <span className="inline-flex items-center gap-0.5 rounded bg-[#EEF3FF] px-1 py-0.5 text-[9.5px] font-bold text-[#1D46B8]">
                    {poolSortBy === 'amount' ? (
                      <>
                        金额
                        <ArrowDown className="h-2.5 w-2.5" />
                      </>
                    ) : (
                      <>
                        日期
                        <ArrowUp className="h-2.5 w-2.5" />
                      </>
                    )}
                  </span>
                </button>
            </th>
            <th className="whitespace-nowrap px-2 py-2">阶段</th>
            <th className="hidden whitespace-nowrap px-2 py-2 lg:table-cell">风险</th>
            {isFullscreen && <th className="whitespace-nowrap px-2 py-2">把握度</th>}
            <th className="pl-2 pr-3.5 py-2">策略与下一步计划</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <TableEmptyState
              colSpan={isFullscreen ? 6 : 5}
              title="暂无匹配项目"
              onReset={hasAnyFilter ? resetFilters : undefined}
            />
          ) : (
            rows.map((p) => {
              const stay = getProjectStageStayDays(p);
              const escLevel = classifyEscalationLevel(p, warnDays, escalationDays);
              const isOverdue = p.stageSwitchOpen !== false && p.projectStatus === '跟单中' && p.expectedSignDate < rhythmDates.today;
              const isEditing = inlineEditId === p.id;

              return (
                <React.Fragment key={p.id}>
                  <tr className={`oa-row group ${isEditing ? 'bg-[#F5F8FF]' : ''}`}>
                    <td className={`${isFullscreen ? 'max-w-[300px]' : 'max-w-[260px]'} pl-3.5 pr-2 py-2.5`}>
                      <button
                        type="button"
                        onClick={() => { setFullscreenPool(null); setActiveProjectId(p.id); }}
                        className="flex max-w-full items-center gap-1.5 text-left font-semibold text-slate-900 transition hover:text-[#2356D8]"
                      >
                        {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                          <KeyProjectBadge
                            compact
                            iron={p.operationMode === 'ironTriangle'}
                            label={p.operationMode === 'ironTriangle' ? '铁三角' : '重点'}
                            title={p.operationMode === 'ironTriangle' ? '重点项目 · 铁三角协同' : '重点项目'}
                          />
                        )}
                        <span className="line-clamp-2 lg:line-clamp-1" title={p.name}>
                          {p.name}
                        </span>
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10.5px] text-slate-400">
                        {isKnownVendor(p.brand) && <VendorLogo brand={p.brand} size="xs" variant="glyph" />}
                        <button
                          type="button"
                          title={p.customerName}
                          onClick={() => openCustomerByName(p.customerName)}
                          className="max-w-[110px] truncate font-medium text-slate-500 hover:text-[#2356D8] hover:underline"
                        >
                          {p.customerShortName || p.customerName.slice(0, 8)}
                        </button>
                        <span className="shrink-0">· {p.salesOwner}</span>
                        {p.ironTriangleCode && (
                          <span className="hidden shrink-0 font-mono text-[9.5px] text-[#3730A3] 2xl:inline">{p.ironTriangleCode}</span>
                        )}
                        {escLevel !== 'normal' && <EscalationBadge days={stay} level={escLevel} />}
                        <DealTruthRiskBadges audit={truthAuditMap[p.id]} maxBadges={2} />
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-2 py-2.5 text-right">
                      <AmountCell value={Number((p.expectedAmount / 10000).toFixed(1))} unit="万" decimals={1} />
                      {isOverdue ? (
                        <div className="mt-1 flex justify-end">
                          <SlaBadge tone="overdue" label="逾期" value={p.expectedSignDate.slice(5)} compact />
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[10px] tabular-nums text-slate-400">
                          {p.expectedSignDate.slice(5)}
                        </div>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <Select
                        aria-label="推进阶段"
                        size="small"
                        value={p.stage}
                        disabled={p.stageSwitchOpen === false}
                        onChange={(next) =>
                          void handleInlineStageChange(
                            p as NormalizedProjectRecord,
                            next as ProjectRecord['stage']
                          )
                        }
                        popupMatchSelectWidth={false}
                        className="oa-antd-select-xs w-[152px]"
                        styles={{ popup: { root: { minWidth: 196 } } }}
                        options={[...ACTIVE_PROJECT_STAGES, '丢单/取消'].map((st) => {
                          const rawLbl = getStageLabel(st);
                          const shortLbl = rawLbl.replace('引导采购方式及标准', '引导采购标准');
                          return { value: st, label: shortLbl };
                        })}
                      />
                    </td>

                    <td className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell" onClick={(e) => e.stopPropagation()}>
                      <Select
                        aria-label="风险类型"
                        size="small"
                        value={p.riskType}
                        onChange={(next) =>
                          handleInlineRiskChange(p, next as ProjectRecord['riskType'])
                        }
                        popupMatchSelectWidth={false}
                        className={`oa-antd-select-xs w-[100px] ${
                          p.riskType === '无风险' ? '' : 'oa-antd-select-amber'
                        }`}
                        styles={{ popup: { root: { minWidth: 148 } } }}
                        options={riskOptions.map((r) => ({ value: r, label: r }))}
                      />
                    </td>

                    {isFullscreen && (
                      <td className="whitespace-nowrap px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <Select
                          aria-label="把握度池"
                          size="small"
                          value={p.winStatus}
                          onChange={async (next) => {
                            const nextWin = next as PoolType;
                            const result = await quickUpdateProjectStrategy(p.id, { winStatus: nextWin });
                            if (result.source === 'fallback') {
                              pushToast('项目分组未更新', 'warning');
                              return;
                            }
                            handleRemoteProjectPatch(p.id, { winStatus: nextWin });
                            if (API_MODE !== 'remote' && visibleProjects.some((x) => x.id === p.id)) {
                              updateProject(p.id, { winStatus: nextWin });
                            } else {
                              pushToast(`已移入${nextWin}池`, 'success');
                            }
                          }}
                          popupMatchSelectWidth={false}
                          className={`oa-antd-select-xs w-[76px] ${
                            p.winStatus === '必签' ? 'oa-antd-select-active' : ''
                          }`}
                          styles={{ popup: { root: { minWidth: 96 } } }}
                          options={[
                            { value: '必签', label: '必签' },
                            { value: '可控', label: '可控' },
                            { value: '参与', label: '参与' },
                          ]}
                        />
                      </td>
                    )}

                    <td className={`${isFullscreen ? 'max-w-[260px]' : 'max-w-[200px] lg:max-w-[170px]'} pl-2 pr-3.5 py-2.5`}>
                      <button
                        type="button"
                        onClick={() => startInlineEdit(p)}
                        title={
                          [p.strategyPlan && `策略：${p.strategyPlan}`, p.nextPlan && `下一步：${p.nextPlan}`]
                            .filter(Boolean)
                            .join('\n') || '点击行内编辑策略与下一步计划'
                        }
                        className={`group/edit flex w-full flex-col items-start rounded-md px-1.5 py-1 text-left transition ${
                          isEditing
                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                            : 'hover:bg-[#F1F5F9]'
                        }`}
                      >
                        <div className="flex w-full items-start gap-1 text-[11px] text-slate-700">
                          <Edit3 className="mt-0.5 h-3 w-3 shrink-0 text-slate-400 group-hover/edit:text-[#2356D8]" />
                          <span className="line-clamp-2 font-medium lg:line-clamp-1">
                            {p.strategyPlan || '添加推进策略'}
                          </span>
                        </div>
                        {p.nextPlan && (
                          <div className="mt-0.5 w-full line-clamp-1 pl-4 text-[10px] text-[#2356D8]">
                            下一步：{p.nextPlan}
                          </div>
                        )}
                      </button>
                    </td>
                  </tr>

                  {/* 行内展开快速编辑策略与下一步计划面板（空间连续滑出，无二次弹窗堆叠） */}
                  {isEditing && (
                    <tr className="bg-[#F8FAFF]">
                      <td colSpan={isFullscreen ? 6 : 5} className="border-t border-[#DBEAFE] px-4 py-3">
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                                推进策略
                              </label>
                              <textarea
                                rows={2}
                                value={strategyDraft}
                                onChange={(e) => setStrategyDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing) return;
                                  if (e.key === 'Escape') {
                                    e.stopPropagation();
                                    if (savingInline) return;
                                    e.preventDefault();
                                    setInlineEditId(null);
                                  }
                                }}
                                aria-label="打单策略"
                                placeholder="填写打单关键突破点、商务策略或风险化解方案..."
                                className="oa-input py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                                下一步计划
                              </label>
                              <textarea
                                rows={2}
                                value={nextPlanDraft}
                                onChange={(e) => setNextPlanDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing) return;
                                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                    e.preventDefault();
                                    void saveInlineEdit(p);
                                  } else if (e.key === 'Escape') {
                                    e.stopPropagation();
                          if (savingInline) return;
                                    e.preventDefault();
                                    setInlineEditId(null);
                                  }
                                }}
                                aria-label="下一步计划"
                                placeholder="填写本周具体跟进动作与预计达成节点..."
                                className="oa-input py-1.5 text-xs"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <span className="font-medium text-slate-500">把握度池：</span>
                              {(['必签', '可控', '参与'] as const).map((poolKey) => (
                                <button
                                  key={poolKey}
                                  type="button"
                                  aria-pressed={winStatusDraft === poolKey}
                                  onClick={() => setWinStatusDraft(poolKey)}
                                  className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                                    winStatusDraft === poolKey
                                      ? 'bg-[#2356D8] text-white'
                                      : 'bg-white text-slate-600 ring-1 ring-[#DCE3EE] hover:border-[#2356D8]'
                                  }`}
                                >
                                  {poolKey}
                                </button>
                              ))}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={savingInline}
                                onClick={() => setInlineEditId(null)}
                                className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                              >
                                <X className="h-3 w-3" />
                                取消
                              </button>
                              <button
                                type="button"
                                disabled={savingInline}
                                onClick={() => void saveInlineEdit(p)}
                                className="oa-btn-save h-7 px-3 text-[11px]"
                              >
                                <DuoCloudCheckIcon className="h-3.5 w-3.5" />
                                {savingInline ? '保存中...' : '保存更新'}
                              </button>
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );

  const mobileFilterBadgeCount =
    activeFilterCount +
    (channelFilter !== '全部' ? 1 : 0) +
    (onlyKeyProject ? 1 : 0) +
    (onlyStagnantEscalation ? 1 : 0) +
    (onlyTruthRisk ? 1 : 0);

  if (API_MODE === 'remote' && remoteProjects === null && remoteLoading) {
    return <PageSkeleton variant="dashboard" />;
  }

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      {boardFailed && (
        <div role="alert" className="flex items-center justify-center gap-3 bg-amber-50 p-2 text-xs text-amber-900">
          项目看板更新失败
          <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => void reloadRemoteBoard()}>重新加载</button>
        </div>
      )}
      {/* 手机端黄金双行工具条 + 平板/桌面端单行筛选控制条 */}
      <FilterToolbar className="space-y-2 md:space-y-0">
        {/* 手机端（<768px）：第1行 搜索+12维筛选触发+新建；第2行 单行横滑状态与快捷胶囊 */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜项目 / 客户 / 编号"
              widthClass="w-full h-9"
              className="min-w-0 flex-1"
            />
            <button
              type="button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
              className={`oa-btn-filter h-9 shrink-0 px-2.5 text-xs ${
                advancedOpen || mobileFilterBadgeCount > 0
                  ? 'is-on !border-[#2356D8] !bg-[#EEF3FF] !text-[#1D46B8]'
                  : ''
              }`}
            >
              <DuoSlidersIcon className="h-3.5 w-3.5" />
              <span>筛选</span>
              {mobileFilterBadgeCount > 0 && (
                <span className="oa-filter-cnt">{mobileFilterBadgeCount}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="oa-btn-create h-9 shrink-0 px-3 text-xs"
            >
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              新建
            </button>
          </div>

          <div className="oa-scroll-fade-r no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-7">
            <SegmentedTabs
              layoutId="sales-prj-view-mobile"
              value={boardViewMode}
              onChange={(v) => {
                const next = v as 'board' | 'report';
                setBoardViewMode(next);
                if (next === 'report') {
                  setWeeklyReviewMode(false);
                  setAdvancedOpen(false);
                }
              }}
              className="!flex-nowrap shrink-0 [&>button]:!px-2.5 [&>button]:!py-1.5"
              options={[
                { value: 'board', label: '打单看板' },
                { value: 'report', label: '项目报告总览' },
              ]}
            />
            {boardViewMode === 'board' && (
              <>
                <SegmentedTabs
                  layoutId="sales-prj-status-mobile"
                  value={statusTab}
                  onChange={(v) => setStatusTab(v as ProjectStatusTab)}
                  className="!flex-nowrap shrink-0 [&>button]:!px-2.5 [&>button]:!py-1.5"
                  options={[
                    {
                      value: '跟单中',
                      label: '跟单中',
                      count: sourceProjects.filter((p) => p.projectStatus === '跟单中' && p.stageSwitchOpen !== false).length,
                    },
                    ...(API_MODE === 'remote'
                      ? [{
                          value: '已暂停' as const,
                          label: '已暂停',
                          count: sourceProjects.filter((p) => p.projectStatus === '跟单中' && p.stageSwitchOpen === false).length,
                        }]
                      : []),
                    {
                      value: '签约',
                      label: '已签约',
                      count: sourceProjects.filter((p) => p.projectStatus === '签约').length,
                    },
                    {
                      value: '丢单',
                      label: '丢单',
                      count: sourceProjects.filter((p) => p.projectStatus === '丢单').length,
                    },
                    { value: '全部', label: '全部', count: sourceProjects.length },
                  ]}
                />
                <button
                  type="button"
                  aria-pressed={onlyKeyProject}
                  onClick={() => setOnlyKeyProject((v) => !v)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition ${
                    onlyKeyProject
                      ? 'bg-[#2356D8] text-white shadow-sm'
                      : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  重点
                </button>
                <button
                  type="button"
                  aria-pressed={onlyStagnantEscalation}
                  onClick={() => setOnlyStagnantEscalation((v) => !v)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums transition ${
                    onlyStagnantEscalation
                      ? 'bg-[#DC2626] text-white shadow-sm'
                      : escalationStats.totalEscalated > 0
                      ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <AlertTriangle className="h-3 w-3" />
                  滞留({escalationStats.totalEscalated})
                </button>
                <button
                  type="button"
                  aria-pressed={onlyTruthRisk}
                  onClick={() => setOnlyTruthRisk((v) => !v)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums transition ${
                    onlyTruthRisk
                      ? 'bg-[#D97706] text-white shadow-sm'
                      : truthRiskCount > 0
                      ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <ShieldAlert className="h-3 w-3" />
                  待核实重点单({truthRiskCount})
                </button>
                <button
                  type="button"
                  aria-pressed={weeklyReviewMode}
                  onClick={() => setWeeklyReviewMode((v) => !v)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition ${
                    weeklyReviewMode
                      ? 'bg-[#2356D8] text-white shadow-sm'
                      : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                  }`}
                >
                  <CalendarClock className="h-3 w-3" />
                  周例会复盘
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setMonthlyReportOpen(true)}
              className="oa-btn-ghost h-8 shrink-0 px-2.5 text-[11px]"
            >
              <ClipboardList className="h-3.5 w-3.5 text-[#2356D8]" />
              月报
            </button>
            <button
              type="button"
              onClick={() => setMethodOpen(true)}
              className="oa-btn-ghost h-8 shrink-0 px-2.5 text-[11px]"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
              方法论
            </button>
          </div>
        </div>

        {/* 平板与桌面端（>=768px）：保持单行高密控制条，零退化 */}
        <div className="hidden flex-wrap items-center justify-between gap-1.5 md:flex 2xl:flex-nowrap">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 2xl:flex-nowrap">
            <SegmentedTabs
              layoutId="sales-prj-view-mode"
              value={boardViewMode}
              onChange={(v) => {
                const next = v as 'board' | 'report';
                setBoardViewMode(next);
                if (next === 'report') {
                  setWeeklyReviewMode(false);
                  setAdvancedOpen(false);
                }
              }}
              className="!flex-nowrap [&>button]:!px-2.5"
              options={[
                { value: 'board', label: '打单看板' },
                { value: 'report', label: '项目报告总览' },
              ]}
            />
            {boardViewMode === 'board' && (
              <>
                <SegmentedTabs
                  layoutId="sales-prj-status"
                  value={statusTab}
                  onChange={(v) => setStatusTab(v as ProjectStatusTab)}
                  className="!flex-nowrap [&>button]:!px-2"
                  options={[
                    {
                      value: '跟单中',
                      label: '跟单中',
                      count: sourceProjects.filter((p) => p.projectStatus === '跟单中' && p.stageSwitchOpen !== false).length,
                    },
                    ...(API_MODE === 'remote' ? [{
                      value: '已暂停' as const,
                      label: '已暂停',
                      count: sourceProjects.filter((p) => p.projectStatus === '跟单中' && p.stageSwitchOpen === false).length,
                    }] : []),
                    {
                      value: '签约',
                      label: '已签约',
                      count: sourceProjects.filter((p) => p.projectStatus === '签约').length,
                    },
                    {
                      value: '丢单',
                      label: '丢单',
                      count: sourceProjects.filter((p) => p.projectStatus === '丢单').length,
                    },
                    { value: '全部', label: '全部', count: sourceProjects.length },
                  ]}
                />
                <button
                  type="button"
                  aria-pressed={onlyKeyProject}
                  onClick={() => setOnlyKeyProject((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
                    onlyKeyProject
                      ? 'bg-[#2356D8] text-white shadow-sm'
                      : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#E0E9FF]'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  重点
                </button>
                <button
                  type="button"
                  aria-pressed={onlyStagnantEscalation}
                  onClick={() => setOnlyStagnantEscalation((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]/30 ${
                    onlyStagnantEscalation
                      ? 'bg-[#DC2626] text-white shadow-sm'
                      : escalationStats.totalEscalated > 0
                      ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200 hover:bg-rose-100'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <AlertTriangle className="h-3 w-3" />
                  滞留({escalationStats.totalEscalated})
                </button>
                <button
                  type="button"
                  aria-pressed={onlyTruthRisk}
                  onClick={() => setOnlyTruthRisk((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]/30 ${
                    onlyTruthRisk
                      ? 'bg-[#D97706] text-white shadow-sm'
                      : truthRiskCount > 0
                      ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200 hover:bg-amber-100'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <ShieldAlert className="h-3 w-3" />
                  待核实重点单({truthRiskCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isQuarterPresetActive) {
                      setDateStart('');
                      setDateEnd('');
                    } else {
                      setDateStart(rhythmDates.quarterStart);
                      setDateEnd(rhythmDates.quarterEnd);
                    }
                  }}
                  className={`inline-flex h-8 items-center rounded-full px-2.5 text-[11px] font-medium transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F8A5F]/30 ${
                    isQuarterPresetActive
                      ? 'bg-[#0F8A5F] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  本季
                </button>
                <button
                  type="button"
                  aria-pressed={weeklyReviewMode}
                  onClick={() => setWeeklyReviewMode((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
                    weeklyReviewMode
                      ? 'bg-[#2356D8] text-white shadow-sm'
                      : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#E0E9FF]'
                  }`}
                >
                  <CalendarClock className="h-3 w-3" />
                  周例会复盘
                </button>
              </>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5 2xl:flex-nowrap">
            {channelEnabled && (
              <Select
                aria-label="按渠道伙伴筛选"
                size="small"
                showSearch
                optionFilterProp="label"
                popupMatchSelectWidth={false}
                value={channelFilter}
                onChange={(next) => setChannelFilter(next)}
                className={`oa-antd-select-xs w-[124px] ${
                  channelFilter !== '全部' ? 'oa-antd-select-active' : ''
                }`}
                styles={{ popup: { root: { minWidth: 220 } } }}
                options={[
                  { value: '全部', label: '全部渠道' },
                  { value: '__direct__', label: '直客' },
                  ...projectChannels.map((c) => ({
                    value: c.id,
                    label: `${c.name} · ${c.tier}`,
                  })),
                ]}
              />
            )}
            <Select
              aria-label="按负责人快捷筛选"
              size="small"
              showSearch
              optionFilterProp="label"
              popupMatchSelectWidth={false}
              value={ownerFilter}
              onChange={(next) => setOwnerFilter(next)}
              className={`oa-antd-select-xs w-[112px] ${
                ownerFilter !== '全部' ? 'oa-antd-select-active' : ''
              }`}
              styles={{ popup: { root: { minWidth: 148 } } }}
              options={owners.map((o) => ({
                value: o,
                label: o === '全部' ? '全部负责人' : o,
              }))}
            />
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜项目 / 客户 / 编号"
              widthClass="w-40 lg:w-48"
            />
            {boardViewMode === 'board' && (
              <button
                type="button"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((v) => !v)}
                className={`oa-btn-filter h-8 px-2.5 text-xs ${
                  advancedOpen || activeFilterCount > 0 ? 'is-on' : ''
                }`}
              >
                <DuoSlidersIcon className="h-3.5 w-3.5" />
                <span>12维</span>
                {activeFilterCount > 0 && <span className="oa-filter-cnt">{activeFilterCount}</span>}
              </button>
            )}
            {(activeFilterCount > 0 || channelFilter !== '全部') && (
              <button type="button" onClick={resetFilters} className="oa-btn-ghost h-8 px-2 text-xs" title="重置全部筛选">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMethodOpen(true)}
              className="oa-btn-ghost h-8 px-2 text-xs"
              title="销售阶段与方法论配置"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
              方法论
            </button>
            <button
              type="button"
              onClick={() => setMonthlyReportOpen(true)}
              className="oa-btn-ghost h-8 px-2 text-xs"
              title="重点项目月报与滞留升级"
            >
              <ClipboardList className="h-3.5 w-3.5 text-[#2356D8]" />
              月报
            </button>
            <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-create h-8 text-xs active:scale-[0.98]">
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              新建项目
            </button>
          </div>
        </div>

        {/* 个人常用视图保存与一键切换条 */}
        {!weeklyReviewMode && boardViewMode === 'board' && (
          <SavedViewBar
            pageCode="sales-projects"
            currentFilters={savedViewFilters}
            onApplyView={(filters) => handleApplySavedView(filters)}
            className="mt-1.5 border-t border-[#EDF2F7] pt-1.5"
          />
        )}
      </FilterToolbar>

      {/* 可展开 12 维组合穿透筛选面板 */}
      <AnimatePresence initial={false}>
        {advancedOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-b border-[#DCE4F0] bg-white shadow-[0_6px_16px_-8px_rgba(15,23,42,0.08)] md:bg-[#FAFBFD] md:shadow-none"
          >
            <div className="px-4 py-3 lg:px-6">
              <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3 lg:grid-cols-5">
                {channelEnabled && (
                  <Select
                    aria-label="渠道筛选"
                    size="small"
                    showSearch
                    optionFilterProp="label"
                    popupMatchSelectWidth={false}
                    value={channelFilter}
                    onChange={setChannelFilter}
                    className={`oa-antd-select-xs w-full md:hidden ${channelFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                    styles={{ popup: { root: { minWidth: 220, maxWidth: 'calc(100vw - 24px)' } } }}
                    options={[
                      { value: '全部', label: '渠道：全部' },
                      { value: '__direct__', label: '渠道：直客' },
                      ...projectChannels.map((c) => ({
                        value: c.id,
                        label: `${c.name} · ${c.tier}`,
                      })),
                    ]}
                  />
                )}
                <Select
                  aria-label="部门筛选"
                  size="small"
                  showSearch
                  optionFilterProp="label"
                  value={deptFilter}
                  onChange={(val) => {
                    setDeptFilter(val);
                    setOwnerFilter('全部');
                  }}
                  className={`oa-antd-select-xs w-full ${deptFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  options={depts.map((d) => ({ value: d, label: `部门：${d}` }))}
                />
                <Select
                  aria-label="负责人筛选"
                  size="small"
                  showSearch
                  optionFilterProp="label"
                  value={ownerFilter}
                  onChange={setOwnerFilter}
                  className={`oa-antd-select-xs w-full ${ownerFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  options={owners.map((o) => ({ value: o, label: `负责人：${o}` }))}
                />
                <Select
                  aria-label="客户筛选"
                  size="small"
                  showSearch
                  optionFilterProp="label"
                  popupMatchSelectWidth={false}
                  value={customerFilter}
                  onChange={setCustomerFilter}
                  className={`oa-antd-select-xs w-full ${customerFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  styles={{ popup: { root: { minWidth: 240, maxWidth: 'calc(100vw - 24px)' } } }}
                  options={customerNames.map((c) => ({ value: c, label: `客户：${c}` }))}
                />
                <Select
                  aria-label="品牌筛选"
                  size="small"
                  showSearch
                  optionFilterProp="label"
                  popupMatchSelectWidth={false}
                  value={brandFilter}
                  onChange={setBrandFilter}
                  className={`oa-antd-select-xs w-full ${brandFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  styles={{ popup: { root: { minWidth: 168 } } }}
                  options={brands.map((b) => ({ value: b, label: b === '全部' ? '品牌：全部' : b }))}
                  labelRender={(props) => {
                    const b = String(props.value || '');
                    if (!b || b === '全部') return <span>品牌：全部</span>;
                    return (
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        {isKnownVendor(b) && <VendorLogo brand={b} size="xs" variant="glyph" />}
                        <span className="truncate">{b}</span>
                      </span>
                    );
                  }}
                  optionRender={(oriOption) => {
                    const b = String(oriOption.data.value || '');
                    if (b === '全部') return <span className="text-slate-600">品牌：全部</span>;
                    return (
                      <div className="flex items-center gap-2 py-0.5">
                        {isKnownVendor(b) && <VendorLogo brand={b} size="xs" variant="glyph" />}
                        <span className="truncate font-medium text-slate-800">{b}</span>
                      </div>
                    );
                  }}
                />
                <Select
                  aria-label="阶段筛选"
                  size="small"
                  popupMatchSelectWidth={false}
                  value={stageFilter}
                  onChange={setStageFilter}
                  className={`oa-antd-select-xs w-full ${stageFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  styles={{ popup: { root: { minWidth: 200 } } }}
                  options={[
                    { value: '全部', label: '阶段：全部' },
                    ...[...ACTIVE_PROJECT_STAGES, '丢单/取消'].map((s) => ({
                      value: s,
                      label: getStageLabel(s),
                    })),
                  ]}
                />
                <Select
                  aria-label="风险筛选"
                  size="small"
                  value={riskFilter}
                  onChange={setRiskFilter}
                  className={`oa-antd-select-xs w-full ${riskFilter !== '全部' ? 'oa-antd-select-amber' : ''}`}
                  options={[
                    { value: '全部', label: '风险：全部' },
                    ...riskOptions.map((r) => ({ value: r, label: r })),
                  ]}
                />
                <Select
                  aria-label="跟进方式筛选"
                  size="small"
                  value={followModeFilter}
                  onChange={setFollowModeFilter}
                  className={`oa-antd-select-xs w-full ${followModeFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  options={[
                    { value: '全部', label: '跟进方式：全部' },
                    { value: '主导项目', label: '主导项目' },
                    { value: '选型报价', label: '选型报价' },
                    { value: '配合跟进', label: '配合跟进' },
                  ]}
                />
                <Select
                  aria-label="项目类型筛选"
                  size="small"
                  value={projectTypeFilter}
                  onChange={setProjectTypeFilter}
                  className={`oa-antd-select-xs w-full ${projectTypeFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  options={[
                    { value: '全部', label: '类型：全部' },
                    { value: '自产', label: '自产' },
                    { value: '过单', label: '过单' },
                  ]}
                />
                <Select
                  aria-label="驱动力筛选"
                  size="small"
                  showSearch
                  optionFilterProp="label"
                  value={driverFilter}
                  onChange={setDriverFilter}
                  className={`oa-antd-select-xs w-full ${driverFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  options={drivers.map((d) => ({ value: d, label: `驱动力：${d}` }))}
                />
                <Select
                  aria-label="来源筛选"
                  size="small"
                  showSearch
                  optionFilterProp="label"
                  value={sourceFilter}
                  onChange={setSourceFilter}
                  className={`oa-antd-select-xs w-full ${sourceFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                  options={sources.map((s) => ({ value: s, label: `来源：${s}` }))}
                />
                {loanEnabled && (
                  <Select
                    aria-label="借测状态筛选"
                    size="small"
                    value={loanStatusFilter}
                    onChange={setLoanStatusFilter}
                    className={`oa-antd-select-xs w-full ${loanStatusFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
                    options={[
                      { value: '全部', label: '借测：全部' },
                      { value: '无借测', label: '无借测' },
                      { value: '借测中', label: '借测中' },
                      { value: '已退库', label: '已退库' },
                    ]}
                  />
                )}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2.5 border-t border-[#EDF2F7] pt-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="shrink-0 text-[11px] font-medium text-slate-500">预签周期</span>
                  <div className="inline-flex items-center gap-1">
                    {[
                      { label: '本月', start: rhythmDates.thisMonthStart, end: rhythmDates.thisMonthEnd },
                      { label: '本季', start: rhythmDates.quarterStart, end: rhythmDates.quarterEnd },
                      { label: '全部', start: '', end: '' },
                    ].map((pre) => {
                      const active = dateStart === pre.start && dateEnd === pre.end;
                      return (
                        <button
                          key={pre.label}
                          type="button"
                          onClick={() => {
                            setDateStart(pre.start);
                            setDateEnd(pre.end);
                          }}
                          className={`rounded-md border px-3 py-1.5 text-[11px] font-medium transition ${
                            active
                              ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                              : 'border-[#DCE3EE] bg-white text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]'
                          }`}
                        >
                          {pre.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:inline-flex sm:w-auto">
                  <input
                    type="date"
                    value={dateStart}
                    onChange={(e) => setDateStart(e.target.value)}
                    className="oa-input h-8 w-full py-1 text-xs tabular-nums sm:w-[140px]"
                    title="预签开始日期"
                    aria-label="预签开始日期"
                  />
                  <span className="text-slate-400">~</span>
                  <input
                    type="date"
                    value={dateEnd}
                    onChange={(e) => setDateEnd(e.target.value)}
                    className="oa-input h-8 w-full py-1 text-xs tabular-nums sm:w-[140px]"
                    title="预签结束日期"
                    aria-label="预签结束日期"
                  />
                </div>
                <div className="grid w-full grid-cols-2 gap-2 pt-1.5 md:hidden">
                  <button type="button" onClick={resetFilters} className="oa-btn-ghost h-9 justify-center px-3 text-xs">
                    <RotateCcw className="h-3.5 w-3.5" />
                    重置全部
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen(false)}
                    className="oa-btn-brand h-9 justify-center px-3.5 text-xs"
                  >
                    完成筛选
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-3 p-3.5 pt-3 sm:space-y-4 sm:p-4 sm:pt-4 lg:p-6 lg:pt-4">
        <AnimatePresence mode="wait" initial={false}>
        {weeklyReviewMode ? (
          <motion.div
            key="weekly-delta-view"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <WeeklyPipelineDeltaView
              projects={sourceProjects}
              onOpenProject={(pid) => setActiveProjectId(pid)}
              onNotify={pushToast}
            />
          </motion.div>
        ) : boardViewMode === 'report' ? (
          <motion.div
            key="sales-report-overview-view"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <ProjectReportOverviewPanel
              projects={sourceProjects}
              targets={visibleSalesTargets}
              channelFilter={channelFilter}
              ownerFilter={ownerFilter}
              keyword={keyword}
              onOpenProject={(pid) => setActiveProjectId(pid)}
              onMetaChanged={() => setChannelMetaVersion((v) => v + 1)}
            />
          </motion.div>
        ) : (
        <motion.div
          key="sales-board-view"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3 sm:space-y-4"
        >
        {/* 手机端首屏紧凑经营概览条（默认折叠，首屏直见 7 阶漏斗 + 必签/可控/参与项目卡片） */}
        <div className="md:hidden">
          <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              aria-expanded={mobileCockpitOpen}
              onClick={() => setMobileCockpitOpen((v) => !v)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                  <Target className="h-3.5 w-3.5 text-[#2356D8]" />
                  达成 {metrics.targetWan > 0 ? `${metrics.achievePct}%` : '—'}
                </span>
                <span className="text-slate-300">|</span>
                <span className="font-semibold text-[#0F8A5F]">
                  加权 ¥{metrics.weightedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                </span>
                <span className="text-slate-300">|</span>
                <span className="text-slate-600">
                  本月 {metrics.thisMonth.count}个
                </span>
              </div>
              <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#2356D8]">
                {mobileCockpitOpen ? '收起' : '概览'}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${mobileCockpitOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>
            <AnimatePresence initial={false}>
              {mobileCockpitOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden border-t border-[#EDF2F7]"
                >
                  <div className="divide-y divide-[#EDF2F7] text-xs">
                    <div className="space-y-2.5 p-3.5">
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <span className="text-slate-500">已签约 / 目标</span>
                          <span className="font-bold tabular-nums text-slate-900">
                            ¥{metrics.signedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万 / {metrics.targetWan > 0 ? `¥${metrics.targetWan.toLocaleString('zh-CN')}万` : '—'}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                          <div className="h-full rounded-full bg-[#2356D8]" style={{ width: `${Math.min(100, metrics.achievePct)}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <span className="text-slate-500">加权预测 / 当前商机</span>
                          <span className="font-bold tabular-nums text-[#0F8A5F]">
                            ¥{metrics.weightedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万 / ¥{metrics.rawTotalWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                          <div className="h-full rounded-full bg-[#0F8A5F]" style={{ width: `${Math.min(100, metrics.weightedRatioPct)}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 divide-x divide-[#EDF2F7]">
                      {[
                        { key: 'thisWeek' as const, label: '本周计划', data: metrics.thisWeek, cls: 'text-[#0F8A5F]' },
                        { key: 'nextWeek' as const, label: '下周计划', data: metrics.nextWeek, cls: 'text-[#1D46B8]' },
                        { key: 'thisMonth' as const, label: '本月计划', data: metrics.thisMonth, cls: 'text-slate-900' },
                      ].map((cell) => {
                        const active = rhythmBucket === cell.key;
                        return (
                          <button
                            key={cell.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setRhythmBucket((cur) => (cur === cell.key ? 'all' : cell.key))}
                            className={`px-2 py-2.5 text-center transition ${
                              active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'bg-white'
                            }`}
                          >
                            <div className="text-[11px] text-slate-400">{cell.label}</div>
                            <div className={`mt-1 text-[15px] font-bold tabular-nums ${cell.cls}`}>
                              {cell.data.count}<span className="ml-0.5 text-[10px] font-normal text-slate-400">个</span>
                            </div>
                            <div className="mt-0.5 text-[10.5px] tabular-nums text-slate-500">
                              ¥{cell.data.wan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* 上半区（平板与桌面端）：顶部三卡（目标达成 / 签约节奏 / 商机梳理）100% 跟随筛选实时联动 */}
        <div className="hidden grid-cols-1 gap-3 md:grid md:grid-cols-2 lg:grid-cols-3 lg:gap-3.5">
          <SurfaceCard
            title="目标达成"
            icon={<Target className="h-3.5 w-3.5" />}
            tone="brand"
            className="md:col-span-2 lg:col-span-1"
            extra={
              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#1D46B8]">
                {metrics.targetWan > 0 ? `${metrics.achievePct}%` : '未设目标'}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500">已签约 / 目标</span>
                  <span className="font-bold tabular-nums text-slate-900">
                    ¥{metrics.signedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万 / {metrics.targetWan > 0 ? `¥${metrics.targetWan.toLocaleString('zh-CN')}万` : '—'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="h-[6.5px] flex-1 overflow-hidden rounded-full bg-[#E8EEF6]">
                    <div
                      className="h-full rounded-full bg-[#2356D8] transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, Math.round(metrics.achievePct)))}%` }}
                    />
                  </div>
                  <span className="w-9 shrink-0 text-right text-[11px] font-semibold tabular-nums text-slate-600">
                    {Math.round(metrics.achievePct)}%
                  </span>
                </div>
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500">加权预测 / 当前商机</span>
                  <span className="font-bold tabular-nums text-[#0F8A5F]">
                    ¥{metrics.weightedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万 / ¥{metrics.rawTotalWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="h-[6.5px] flex-1 overflow-hidden rounded-full bg-[#E8EEF6]">
                    <div
                      className="h-full rounded-full bg-[#0F8A5F] transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, Math.round(metrics.weightedRatioPct)))}%` }}
                    />
                  </div>
                  <span className="w-9 shrink-0 text-right text-[11px] font-semibold tabular-nums text-slate-600">
                    {Math.round(metrics.weightedRatioPct)}%
                  </span>
                </div>
              </div>
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="签约节奏"
            icon={<CalendarClock className="h-3.5 w-3.5" />}
            tone="emerald"
            noPadding
            extra={
              rhythmBucket !== 'all' ? (
                <button
                  type="button"
                  onClick={() => setRhythmBucket('all')}
                  className="text-[11px] font-semibold text-[#2356D8] hover:underline"
                >
                  重置节奏
                </button>
              ) : null
            }
          >
            <div className="-ml-px -mt-px grid h-full grid-cols-3">
              {[
                { key: 'thisWeek' as const, label: '本周计划', data: metrics.thisWeek, cls: 'text-[#0F8A5F]', bar: 'bg-[#0F8A5F]' },
                { key: 'nextWeek' as const, label: '下周计划', data: metrics.nextWeek, cls: 'text-[#1D46B8]', bar: 'bg-[#2356D8]' },
                { key: 'thisMonth' as const, label: '本月计划', data: metrics.thisMonth, cls: 'text-slate-900', bar: 'bg-slate-600' },
              ].map((cell) => {
                const active = rhythmBucket === cell.key;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRhythmBucket((cur) => (cur === cell.key ? 'all' : cell.key))}
                    className={`group relative flex flex-col items-center justify-center border-l border-t border-[#E8EEF5] px-2.5 py-4 text-center transition-colors duration-150 ${
                      active
                        ? 'bg-[#F4F7FF] ring-1 ring-inset ring-[#93B4FD]/75'
                        : 'bg-white hover:bg-[#F8FAFD]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] origin-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${cell.bar} ${
                        active ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-75 group-hover:scale-x-100'
                      }`}
                    />
                    <div className={`text-[11.5px] font-medium ${active ? 'text-[#1D46B8]' : 'text-slate-400 group-hover:text-slate-600'}`}>
                      {cell.label}
                    </div>
                    <div className={`mt-1.5 inline-flex items-baseline gap-0.5 text-[18px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${cell.cls}`}>
                      <FormattedMetricValue value={cell.data.count} />
                      <span className="text-[11px] font-medium text-slate-400">个</span>
                    </div>
                    <div className="mt-1.5 inline-flex items-baseline text-[11.5px] font-medium tabular-nums text-slate-500">
                      <span>¥{cell.data.wan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
                      <span className="ml-0.5 text-[10.5px] text-slate-400">万</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </SurfaceCard>

          <SurfaceCard title="商机梳理" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="amber" noPadding>
            <div className="-ml-px -mt-px grid h-full grid-cols-3">
              {[
                { label: '近7日跟进', count: metrics.reviewWeekCnt, wan: metrics.reviewWeekWan, cls: 'text-slate-900' },
                { label: '本月跟进', count: metrics.reviewMonthCnt, wan: metrics.reviewMonthWan, cls: 'text-[#1D46B8]' },
                { label: '当前筛选', count: metrics.reviewCurrentCnt, wan: metrics.reviewCurrentWan, cls: 'text-[#B45309]' },
              ].map((cell) => (
                <div
                  key={cell.label}
                  className="flex flex-col items-center justify-center border-l border-t border-[#E8EEF5] bg-white px-2.5 py-4 text-center"
                >
                  <div className="text-[11.5px] font-medium text-slate-400">{cell.label}</div>
                  <div className={`mt-1.5 inline-flex items-baseline gap-0.5 text-[18px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${cell.cls}`}>
                    <FormattedMetricValue value={cell.count} />
                    <span className="text-[11px] font-medium text-slate-400">个</span>
                  </div>
                  <div className="mt-1.5 inline-flex items-baseline text-[11.5px] font-medium tabular-nums text-slate-500">
                    <span>¥{cell.wan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
                    <span className="ml-0.5 text-[10.5px] text-slate-400">万</span>
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>
        </div>

        {/* 一体化 7 阶段商机条（点击筛选阶段，其余 6 阶段保留实时数量便于切换） */}
        <div className="relative overflow-hidden rounded-xl border border-[#D8E1EE] bg-white text-xs shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_12px_-4px_rgba(15,23,42,0.04)]">
          {stageFilter !== '全部' && (
            <div className="flex items-center justify-between border-b border-[#E8EEF5] bg-[#FAFBFD] px-3.5 py-1.5">
              <span className="text-[11px] font-medium text-slate-600">
                已筛阶段：{getStageLabel(stageFilter)}
              </span>
              <button
                type="button"
                onClick={() => setStageFilter('全部')}
                className="text-[11px] font-medium text-[#2356D8] hover:underline"
              >
                查看全部阶段
              </button>
            </div>
          )}
          <div className="oa-scroll-fade-r sm:oa-scroll-fade-none no-scrollbar flex overflow-x-auto divide-x divide-[#E8EEF5] pr-7 sm:-ml-px sm:-mt-px sm:grid sm:grid-cols-4 sm:divide-x-0 sm:overflow-visible sm:pr-0 xl:grid-cols-7">
            {funnelStages.map((f, idx) => {
              const active = stageFilter === f.stage;
              const stMeta = methodologyConfig.stages.find((s) => s.stageKey === f.stage);
              const rawStageTitle = stMeta
                ? stMeta.locked
                  ? stMeta.title
                  : `${stMeta.code} ${stMeta.title}`
                : `${idx + 1}.${f.stage}`;
              const stageTitle = rawStageTitle.replace('引导采购方式及标准', '引导采购标准');
              return (
                <button
                  key={f.stage}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStageFilter(active ? '全部' : f.stage)}
                  className={`group relative min-w-[144px] shrink-0 px-3 py-2.5 text-left transition-colors duration-150 sm:min-w-0 sm:shrink sm:border-l sm:border-t sm:border-[#E8EEF5] sm:px-3.5 ${
                    active
                      ? 'bg-gradient-to-b from-[#F4F7FF] to-[#EEF3FF]/65 text-[#1D46B8]'
                      : 'bg-gradient-to-b from-white via-white to-[#FCFDFE] text-slate-700 hover:from-[#F9FBFF] hover:to-[#F4F8FF]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px]" title={rawStageTitle}>
                    <span className={`truncate ${active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-500 group-hover:text-slate-800'}`}>
                      {stageTitle}
                    </span>
                    <span className="shrink-0 rounded bg-[#F3F6FA] px-1 py-0.5 font-mono text-[10px] font-medium leading-none tabular-nums text-slate-400">
                      {f.winRate}%
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-1 tabular-nums">
                    <span className="inline-flex items-baseline gap-0.5 text-[15px] font-semibold leading-none tracking-[-0.02em] text-slate-900">
                      <FormattedMetricValue value={f.count} />
                      <span className="text-[10.5px] font-medium text-slate-400">个</span>
                    </span>
                    <span className="inline-flex items-baseline text-[11.5px] font-semibold leading-none text-[#1D46B8]">
                      <FormattedMetricValue value={`¥${f.amountWan.toFixed(1)}`} />
                      <span className="ml-0.5 text-[10px] font-medium text-slate-400">万</span>
                    </span>
                  </div>
                  {active && (
                    <motion.span
                      layoutId="sales-funnel-active-bar"
                      transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                      className="absolute inset-x-0 bottom-0 h-[2.5px] bg-[#2356D8]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 下半区 1（手机端 <768px）：顶部带条数与总金额的单层栏位切换 + 单栏全宽项目卡片流 */}
        <div className="space-y-3 md:hidden">
          <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            {POOL_META.map((pool) => {
              const group = board?.pools?.[pool.key] ?? {
                key: pool.key,
                rows: [],
                count: 0,
                amountWan: 0,
                sharePct: 0,
              };
              const active = expandedPool === pool.key;
              return (
                <button
                  key={pool.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setExpandedPool(pool.key)}
                  className={`relative flex min-h-[54px] flex-col items-center justify-center px-2 py-2 text-center transition ${
                    active ? 'bg-[#F4F7FF] text-slate-900' : 'bg-white text-slate-500'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="sales-mobile-pool-tab"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-x-0 bottom-0 h-[2.5px] bg-[#2356D8]"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1 text-xs font-bold">
                    <span className={`h-2 w-2 rounded-full ${pool.dotColor}`} />
                    <span>{pool.shortLabel}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums ${
                        active ? pool.badgeBg : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {group.count}
                    </span>
                  </span>
                  <span className="relative z-10 mt-1 text-[10.5px] font-semibold tabular-nums text-slate-600">
                    ¥{group.amountWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                  </span>
                </button>
              );
            })}
          </div>

          {(() => {
            const activeMeta = POOL_META.find((m) => m.key === expandedPool) || POOL_META[0];
            const activeGroup = board?.pools?.[activeMeta.key] ?? {
              key: activeMeta.key,
              rows: [],
              count: 0,
              amountWan: 0,
              sharePct: 0,
            };
            return (
              <>
                <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-700 tabular-nums">
                    <span className={`h-2 w-2 rounded-full ${activeMeta.dotColor}`} />
                    <span>{activeMeta.label}</span>
                    <span className="text-slate-400">
                      {activeGroup.count} 笔 · ¥{activeGroup.amountWan.toFixed(1)}万
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPoolSortBy((s) => (s === 'amount' ? 'date' : 'amount'))}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-[11px] font-semibold text-[#1D46B8] active:scale-[0.98]"
                  >
                    {poolSortBy === 'amount' ? (
                      <>
                        按金额
                        <ArrowDown className="h-3 w-3" />
                      </>
                    ) : (
                      <>
                        按预签日
                        <ArrowUp className="h-3 w-3" />
                      </>
                    )}
                  </button>
                </div>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={activeMeta.key}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {renderMobileProjectCards(activeGroup.rows)}
                  </motion.div>
                </AnimatePresence>
              </>
            );
          })()}
        </div>

        {/* 下半区 2（平板端 768px–1279px）：聚焦单栏全宽表 + 下方两栏并排折叠概览 */}
        <div className="hidden space-y-3 md:block xl:hidden">
          {(() => {
            const activeMeta = POOL_META.find((m) => m.key === expandedPool) || POOL_META[0];
            const activeGroup = board?.pools?.[activeMeta.key] ?? {
              key: activeMeta.key,
              rows: [],
              count: 0,
              amountWan: 0,
              sharePct: 0,
            };
            const otherPools = POOL_META.filter((m) => m.key !== activeMeta.key);
            return (
              <>
                <div className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${activeMeta.borderTop}`}>
                  <div className={`flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-2.5 ${activeMeta.headerBg}`}>
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${activeMeta.dotColor}`} />
                      <span className={`text-xs font-bold ${activeMeta.accentText}`}>{activeMeta.label}</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${activeMeta.badgeBg}`}>
                        {activeGroup.count} 笔
                      </span>
                      <span className="text-xs font-semibold tabular-nums text-slate-700">
                        ¥{activeGroup.amountWan.toFixed(1)} 万
                      </span>
                      {activeGroup.sharePct > 0 && (
                        <span className="text-[11px] tabular-nums text-slate-400">
                          占比 {activeGroup.sharePct}%
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setFullscreenPool(activeMeta.key)}
                      className="rounded-md p-1 text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                      title={`全屏查看${activeMeta.label}`}
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {renderFullPoolTable(activeGroup.rows, false)}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {otherPools.map((pool) => {
                    const group = board?.pools?.[pool.key] ?? {
                      key: pool.key,
                      rows: [],
                      count: 0,
                      amountWan: 0,
                      sharePct: 0,
                    };
                    return (
                      <div
                        key={pool.key}
                        className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${pool.borderTop}`}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setExpandedPool(pool.key)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setExpandedPool(pool.key);
                            }
                          }}
                          className={`flex cursor-pointer items-center justify-between gap-2 border-b border-[#E2E8F0] px-3.5 py-2.5 ${pool.headerBg}`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className={`h-2 w-2 shrink-0 rounded-full ${pool.dotColor}`} />
                              <span className={`truncate text-xs font-bold ${pool.accentText}`}>
                                {pool.label}
                              </span>
                              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${pool.badgeBg}`}>
                                {group.count} 笔
                              </span>
                            </div>
                            <div className="mt-1 text-[11.5px] font-semibold tabular-nums text-slate-700">
                              ¥{group.amountWan.toFixed(1)} 万
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-white/85 px-2 py-1 text-[10.5px] font-medium text-slate-600 ring-1 ring-slate-200/80">
                            展开
                            <ChevronRight className="h-3 w-3" />
                          </span>
                        </div>
                        <div className="divide-y divide-[#EDF2F7]">
                          {group.rows.length === 0 ? (
                            <div className="px-3 py-6 text-center text-xs text-slate-400">暂无项目</div>
                          ) : (
                            group.rows.slice(0, 5).map((p, idx) => (
                              <div
                                key={p.id}
                                onClick={() => setActiveProjectId(p.id)}
                                className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#F5F8FF]"
                              >
                                <span className="truncate font-medium text-slate-800">
                                  <span className="mr-1 text-[10.5px] tabular-nums text-slate-400">{idx + 1}.</span>
                                  {p.name}
                                </span>
                                <span className="shrink-0 font-semibold tabular-nums text-slate-700">
                                  ¥{(p.expectedAmount / 10000).toFixed(1)}万
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>

        {/* 下半区 3（桌面端 >=1280px）：必签 / 可控 / 参与 三栏同屏横向手风琴看板（零退化） */}
        <div className="hidden xl:block">
          <LayoutGroup id="sales-pool-accordion">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-stretch">
            {POOL_META.map((pool) => {
              const group = board?.pools?.[pool.key] ?? {
                key: pool.key,
                rows: [],
                count: 0,
                amountWan: 0,
                sharePct: 0,
              };
              const isExpanded = expandedPool === pool.key;

              return (
                <motion.div
                  layout
                  transition={{ type: 'spring', stiffness: 380, damping: 34 }}
                  key={pool.key}
                  className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${pool.borderTop} ${
                    isExpanded
                      ? 'xl:min-w-0 xl:flex-1'
                      : 'xl:w-[216px] xl:shrink-0 2xl:w-[244px]'
                  }`}
                >
                  {/* 栏顶条：点击丝滑展开为主工作区，其余两栏自动折叠展示笔数与汇总金额 */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedPool(pool.key)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setExpandedPool(pool.key);
                      }
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 border-b border-[#E2E8F0] px-3.5 py-2.5 transition-colors ${pool.headerBg}`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${pool.dotColor}`} />
                        <span className={`truncate text-xs font-bold ${pool.accentText}`}>
                          {pool.label}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${pool.badgeBg}`}
                        >
                          {group.count} 笔
                        </span>
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5 truncate text-[11.5px] font-semibold tabular-nums text-slate-700">
                        <span>¥{group.amountWan.toFixed(1)} 万</span>
                        {group.sharePct > 0 && (
                          <span className="text-[10px] font-medium text-slate-400">
                            占比 {group.sharePct}%
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {!isExpanded ? (
                        <span className="hidden items-center gap-0.5 rounded-md bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200/70 xl:inline-flex">
                          展开
                          <ChevronRight className="h-2.5 w-2.5" />
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFullscreenPool(pool.key);
                          }}
                          className="rounded-md p-1 text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                          title={`全屏查看${pool.label}`}
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 展开态：完整交互宽表；折叠态：精简高密汇总列 */}
                  {isExpanded ? (
                    <motion.div
                      key={`${pool.key}-expanded`}
                      initial={{ opacity: 0.7 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.16 }}
                    >
                      {renderFullPoolTable(group.rows, false)}
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`${pool.key}-collapsed`}
                      initial={{ opacity: 0.75 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.16 }}
                      className="divide-y divide-[#EDF2F7]"
                    >
                      {group.rows.length === 0 ? (
                        <div className="px-3 py-8 text-center text-xs text-slate-400">暂无项目</div>
                      ) : (
                        group.rows.map((p, idx) => {
                          const stay = getProjectStageStayDays(p);
                          const escLevel = classifyEscalationLevel(p, warnDays, escalationDays);
                          return (
                            <div
                              key={p.id}
                              onClick={() => setActiveProjectId(p.id)}
                              className="group/row flex cursor-pointer flex-col gap-1 px-3 py-2.5 text-xs transition hover:bg-[#F5F8FF]"
                            >
                              <div className="flex items-center gap-1 font-semibold text-slate-800 group-hover/row:text-[#2356D8]">
                                <span className="text-[10.5px] tabular-nums text-slate-400">{idx + 1}.</span>
                                {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                                  <KeyProjectBadge
                                    compact
                                    iron={p.operationMode === 'ironTriangle'}
                                    label={p.operationMode === 'ironTriangle' ? '铁三角' : '重点'}
                                  />
                                )}
                                <span className="truncate" title={p.name}>
                                  {p.name}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-1 text-[10.5px] text-slate-400">
                                <span className="truncate">
                                  {p.customerShortName || p.customerName.slice(0, 6)} · {p.salesOwner}
                                </span>
                                <span className="shrink-0 font-semibold tabular-nums text-slate-700">
                                  ¥{(p.expectedAmount / 10000).toFixed(1)}万
                                </span>
                              </div>
                              {(escLevel !== 'normal' || truthRiskIdSet.has(p.id)) && (
                                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                  {escLevel !== 'normal' && <EscalationBadge days={stay} level={escLevel} />}
                                  <DealTruthRiskBadges audit={truthAuditMap[p.id]} maxBadges={1} compact />
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </motion.div>
                  )}
                </motion.div>
              );
            })}
          </div>
        </LayoutGroup>
        </div>
        </motion.div>
        )}
        </AnimatePresence>
      </div>

      {/* 重点项目月报弹窗 */}
      <Modal
        open={monthlyReportOpen}
        onClose={() => setMonthlyReportOpen(false)}
        title="重点项目月报与滞留升级"
        maxWidthClass="max-w-5xl"
        footer={
          <div className="flex w-full items-center justify-end gap-2 text-xs">
            <button type="button" onClick={handleExportMonthlyReport} className="oa-btn-ghost h-8 text-xs">
              <Download className="h-3.5 w-3.5" />
              导出 CSV
            </button>
            <button type="button" onClick={() => setMonthlyReportOpen(false)} className="oa-btn-brand h-8 text-xs">
              关闭
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              aria-pressed={reportTab === 'over30'}
              onClick={() => setReportTab(reportTab === 'over30' ? 'all' : 'over30')}
              className={`rounded-xl border p-3 text-left transition ${
                reportTab === 'over30'
                  ? 'border-[#DC2626] bg-rose-50 ring-1 ring-[#DC2626]'
                  : 'border-rose-200 bg-rose-50/45 hover:border-rose-300'
              }`}
            >
              <div className="text-[11px] font-semibold text-[#DC2626]">停留 ≥ {escalationDays} 天</div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold tabular-nums text-[#DC2626]">
                  {escalationStats.over30.length} <span className="text-xs font-normal">个</span>
                </span>
                <span className="text-[10.5px] text-slate-500">区域管理平台会</span>
              </div>
            </button>
            <button
              type="button"
              aria-pressed={reportTab === 'over14'}
              onClick={() => setReportTab(reportTab === 'over14' ? 'all' : 'over14')}
              className={`rounded-xl border p-3 text-left transition ${
                reportTab === 'over14'
                  ? 'border-[#D97706] bg-amber-50 ring-1 ring-[#D97706]'
                  : 'border-amber-200 bg-amber-50/45 hover:border-amber-300'
              }`}
            >
              <div className="text-[11px] font-semibold text-[#B45309]">
                停留 {warnDays}–{escalationDays - 1} 天
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold tabular-nums text-[#B45309]">
                  {escalationStats.over14.length} <span className="text-xs font-normal">个</span>
                </span>
                <span className="text-[10.5px] text-slate-500">项目分析会</span>
              </div>
            </button>
            <button
              type="button"
              aria-pressed={reportTab === 'iron'}
              onClick={() => setReportTab(reportTab === 'iron' ? 'all' : 'iron')}
              className={`rounded-xl border p-3 text-left transition ${
                reportTab === 'iron'
                  ? 'border-[#2356D8] bg-[#EEF3FF] ring-1 ring-[#2356D8]'
                  : 'border-[#C7D8FE] bg-[#EEF3FF]/50 hover:border-[#9BB8FD]'
              }`}
            >
              <div className="text-[11px] font-semibold text-[#1D46B8]">铁三角重点单</div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold tabular-nums text-[#2356D8]">
                  {escalationStats.ironActive.length} <span className="text-xs font-normal">个</span>
                </span>
                <span className="text-[10.5px] text-slate-500">三方协同保障</span>
              </div>
            </button>
          </div>

          <div className="space-y-2 border-y border-[#EDF2F7] py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-700">阶段滞留分布</span>
              <SegmentedTabs
                layoutId="iron-monthly-report-tabs"
                value={reportTab}
                onChange={(v) => setReportTab(v as typeof reportTab)}
                options={[
                  { value: 'all', label: '全部' },
                  { value: 'over30', label: `≥${escalationDays}天`, count: escalationStats.over30.length },
                  { value: 'over14', label: `${warnDays}–${escalationDays - 1}天`, count: escalationStats.over14.length },
                  { value: 'iron', label: '重点单', count: escalationStats.ironActive.length },
                ]}
              />
            </div>
            <CategoryBar
              segments={[
                { label: `正常 (<${warnDays}天)`, value: escalationStats.healthyActive.length, color: '#0F8A5F' },
                { label: `${warnDays}–${escalationDays - 1}天`, value: escalationStats.over14.length, color: '#D97706' },
                { label: `≥${escalationDays}天`, value: escalationStats.over30.length, color: '#DC2626' },
              ]}
              unit="个"
              height={7}
            />
          </div>

          {/* 手机端月报卡片列表 */}
          <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:hidden">
            {reportRows.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-400">当前分类暂无项目记录</div>
            ) : (
              reportRows.map((p) => {
                const stay = getProjectStageStayDays(p);
                const escLevel = classifyEscalationLevel(p, warnDays, escalationDays);
                const evDone = Object.values(p.evidenceFiles || {}).filter(Boolean).length;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setMonthlyReportOpen(false);
                      setActiveProjectId(p.id);
                    }}
                    className="flex w-full flex-col gap-2 px-3.5 py-3 text-left transition active:bg-[#F5F8FF]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                            <KeyProjectBadge compact iron={p.operationMode === 'ironTriangle'} />
                          )}
                          <span className="truncate">{p.name}</span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] tabular-nums text-slate-400">
                          {p.ironTriangleCode || p.code} · {p.customerShortName || p.customerName.slice(0, 8)} · ¥
                          {(p.expectedAmount / 10000).toFixed(1)}万
                        </div>
                      </div>
                      <StatusBadge value={p.stage} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                      <div className="flex items-center gap-2">
                        {escLevel !== 'normal' ? (
                          <EscalationBadge days={stay} level={escLevel} />
                        ) : (
                          <span className="font-semibold text-slate-700">停 {stay} 天</span>
                        )}
                        <span className="text-slate-400">未跟进 {p.stagnantDays ?? 0} 天</span>
                      </div>
                      <span className="text-slate-500">
                        {p.salesOwner} · 证 {evDone}/{totalEvidenceSlots}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="hidden overflow-x-auto rounded-xl border border-[#E2E8F0] md:block">
            <table className="oa-table w-full min-w-[680px] text-xs">
              <thead>
                <tr>
                  <th className="px-3 py-2">编号 / 项目名称</th>
                  <th className="px-2.5 py-2">当前阶段</th>
                  <th className="px-2.5 py-2 text-right">停留 / 未跟进</th>
                  <th className="px-2.5 py-2">升级机制</th>
                  <th className="px-2.5 py-2">关键关卡与留证</th>
                  <th className="px-3 py-2 text-right">铁三角责任人</th>
                </tr>
              </thead>
              <tbody>
                {reportRows.length === 0 ? (
                  <TableEmptyState colSpan={6} title="当前分类暂无项目记录" />
                ) : (
                  reportRows.map((p) => {
                    const stay = getProjectStageStayDays(p);
                    const escLevel = classifyEscalationLevel(p, warnDays, escalationDays);
                    const evDone = Object.values(p.evidenceFiles || {}).filter(Boolean).length;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => {
                          setMonthlyReportOpen(false);
                          setActiveProjectId(p.id);
                        }}
                        className="oa-row group cursor-pointer"
                      >
                        <td className="max-w-[230px] px-3 py-2.5">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                            {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                              <KeyProjectBadge compact iron={p.operationMode === 'ironTriangle'} />
                            )}
                            <button type="button" className="min-w-0 truncate text-left hover:underline" title={p.name}>{p.name}</button>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-slate-400">
                            <span className="font-mono text-[#1D46B8]">{p.ironTriangleCode || p.code}</span>
                            <span>· {p.customerShortName || p.customerName.slice(0, 8)}</span>
                            <span className="font-medium tabular-nums text-slate-600">
                              ¥{(p.expectedAmount / 10000).toFixed(1)}万
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5">
                          <StatusBadge value={p.stage} />
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono tabular-nums">
                          <div
                            className={
                              stay >= escalationDays
                                ? 'font-bold text-[#DC2626]'
                                : stay >= warnDays
                                ? 'font-bold text-[#B45309]'
                                : 'font-semibold text-slate-800'
                            }
                          >
                            停 {stay} 天
                          </div>
                          <div className="text-[10px] text-slate-400">未跟进 {p.stagnantDays ?? 0} 天</div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5">
                          {escLevel !== 'normal' ? (
                            <EscalationBadge days={stay} level={escLevel} />
                          ) : (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-[#0F8A5F] ring-1 ring-emerald-200">
                              正常推进
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5">
                          <div className="flex flex-wrap items-center gap-1 text-[10px] font-semibold">
                            <GateCheckChip label="POC" passed={Boolean(p.pocMeetings?.signedReportUploaded)} />
                            <span
                              className={`inline-flex items-center rounded-full px-1.5 py-0.5 ring-1 ring-inset ${
                                p.reviewGates?.atb === '已通过'
                                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                                  : p.reviewGates?.atb === '待评审'
                                  ? 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                                  : 'bg-slate-50 text-slate-400 ring-slate-200/80'
                              }`}
                            >
                              ATB·{p.reviewGates?.atb || '未触发'}
                            </span>
                            <GateCheckChip label="交接" passed={Boolean(p.reviewGates?.handoverSigned)} tone="indigo" />
                            <span className="font-mono tabular-nums text-slate-500">
                              证 {evDone}/{totalEvidenceSlots}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right text-[11px] text-slate-600">
                          <div className="font-medium text-slate-800">{p.salesOwner}</div>
                          <div className="text-[10px] text-slate-400">
                            {p.preSalesOwner} / {p.afterSalesOwner || '何志伟'}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      {/* 单栏全屏明细弹窗 */}
      <Modal
        open={Boolean(fullscreenPool)}
        onClose={() => { if (!savingInline) setFullscreenPool(null); }}
        title={
          fullscreenPool
            ? `${fullscreenPool}项目 · ${(board?.pools?.[fullscreenPool]?.count ?? 0)} 笔 · ¥${(board?.pools?.[fullscreenPool]?.amountWan ?? 0).toFixed(1)} 万`
            : ''
        }
        maxWidthClass="max-w-6xl"
      >
        {fullscreenPool && (
          <>
            <div className="md:hidden">
              {renderMobileProjectCards(board?.pools?.[fullscreenPool]?.rows ?? [])}
            </div>
            <div className="hidden md:block">
              {renderFullPoolTable(board?.pools?.[fullscreenPool]?.rows ?? [], true)}
            </div>
          </>
        )}
      </Modal>

      <ProjectFormDrawer
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          if (API_MODE === 'remote') {
            void reloadRemoteBoard();
          }
        }}
      />
      <ProjectLifecycleDrawer
        key={activeProjectId || 'closed'}
        projectId={activeProjectId}
        projectOverride={activeProjectRecord}
        methodologyOverride={methodologyConfig}
        remoteProjects={sourceProjects}
        onProjectPatched={handleRemoteProjectPatch}
        onClose={() => setActiveProjectId(null)}
        onOpenCustomer={(cname) => {
          setActiveProjectId(null);
          openCustomerByName(cname);
        }}
      />
      <Customer360Drawer
        customerId={inspectCustomerId}
        onClose={() => setInspectCustomerId(null)}
        onOpenProject={(pid) => {
          setInspectCustomerId(null);
          setActiveProjectId(pid);
        }}
      />
      <MethodologyConfigDrawer
        open={methodOpen}
        onClose={() => setMethodOpen(false)}
        initialTab="stages"
      />
    </PageShell>
  );
};
