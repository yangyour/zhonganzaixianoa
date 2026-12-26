import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Download,
  Edit3,
  Filter,
  Maximize2,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { EscalationBadge, GateCheckChip, KeyProjectBadge } from '@/components/common/VisualBadges';
import { Modal } from '@/components/common/Modal';
import { ProjectFormDrawer } from '@/components/forms/ProjectFormDrawer';
import { ProjectLifecycleDrawer } from '@/components/crm/ProjectLifecycleDrawer';
import { Customer360Drawer } from '@/components/crm/Customer360Drawer';
import { MethodologyConfigDrawer } from '@/components/crm/MethodologyConfigPanel';
import {
  FilterToolbar,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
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

  const [methodOpen, setMethodOpen] = useState(false);
  const [keyword, setKeyword] = useState(searchParams.get('q') || '');
  const [statusTab, setStatusTab] = useState<ProjectStatusTab>('跟单中');
  const [onlyKeyProject, setOnlyKeyProject] = useState(false);
  const [onlyStagnantEscalation, setOnlyStagnantEscalation] = useState(false);
  const [monthlyReportOpen, setMonthlyReportOpen] = useState(false);
  const [reportTab, setReportTab] = useState<'all' | 'over30' | 'over14' | 'iron'>('all');
  const [advancedOpen, setAdvancedOpen] = useState(false);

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
        if (res.source === 'remote' && res.data) {
          const allList = (res.data.allProjects ?? res.data.filtered ?? []) as NormalizedProjectRecord[];
          setRemoteProjects(allList);
          setRemoteTargetWan(res.data.backendTargetWan);
        } else if (!signal?.aborted) {
          pushToast('项目看板读取失败，请刷新重试', 'warning');
        }
      } catch {
        if (!signal?.aborted) pushToast('项目看板读取失败，请刷新重试', 'warning');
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
      computeProjectsBoardSnapshot(sourceProjects, API_MODE === 'remote' ? [] : visibleSalesTargets, queryParams, {
        methodologyConfig,
        empDeptMap,
        overrideTargetWan: remoteTargetWan,
      }),
    [sourceProjects, visibleSalesTargets, queryParams, methodologyConfig, empDeptMap, remoteTargetWan]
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

  const resetFilters = () => {
    setKeyword('');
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
    if (found) setInspectCustomerId(found.id);
  };

  const startInlineEdit = (p: ProjectRecord) => {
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
                <span className="rounded bg-[#EEF3FF] px-1 py-0.5 text-[9.5px] font-bold text-[#1D46B8]">
                  {poolSortBy === 'amount' ? '金额↓' : '日期↑'}
                </span>
              </button>
            </th>
            <th className="whitespace-nowrap px-2 py-2">阶段</th>
            <th className="whitespace-nowrap px-2 py-2">风险</th>
            {isFullscreen && <th className="whitespace-nowrap px-2 py-2">把握度</th>}
            <th className="pl-2 pr-3.5 py-2">策略与下一步计划</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <TableEmptyState colSpan={isFullscreen ? 6 : 5} title="暂无匹配项目" />
          ) : (
            rows.map((p) => {
              const stay = getProjectStageStayDays(p);
              const escLevel = classifyEscalationLevel(p, warnDays, escalationDays);
              const isOverdue = p.stageSwitchOpen !== false && p.projectStatus === '跟单中' && p.expectedSignDate < rhythmDates.today;
              const isEditing = inlineEditId === p.id;

              return (
                <React.Fragment key={p.id}>
                  <tr className={`oa-row group ${isEditing ? 'bg-[#F5F8FF]' : ''}`}>
                    <td className={`${isFullscreen ? 'max-w-[300px]' : 'max-w-[235px]'} pl-3.5 pr-2 py-2.5`}>
                      <button
                        type="button"
                        onClick={() => setActiveProjectId(p.id)}
                        className="flex items-center gap-1.5 text-left font-semibold text-slate-900 transition hover:text-[#2356D8]"
                      >
                        {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                          <KeyProjectBadge
                            compact
                            iron={p.operationMode === 'ironTriangle'}
                            label={p.operationMode === 'ironTriangle' ? '铁三角' : '重点'}
                            title={p.operationMode === 'ironTriangle' ? '重点项目 · 铁三角协同' : '重点项目'}
                          />
                        )}
                        <span className="line-clamp-1" title={p.name}>
                          {p.name}
                        </span>
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-400">
                        {isKnownVendor(p.brand) && <VendorLogo brand={p.brand} size="xs" variant="glyph" />}
                        <button
                          type="button"
                          onClick={() => openCustomerByName(p.customerName)}
                          className="truncate font-medium text-slate-500 hover:text-[#2356D8] hover:underline"
                        >
                          {p.customerShortName || p.customerName.slice(0, 8)}
                        </button>
                        <span>· {p.salesOwner}</span>
                        {p.ironTriangleCode && (
                          <span className="font-mono text-[9.5px] text-[#3730A3]">{p.ironTriangleCode}</span>
                        )}
                        {escLevel !== 'normal' && <EscalationBadge days={stay} level={escLevel} />}
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-2 py-2.5 text-right">
                      <AmountCell value={Number((p.expectedAmount / 10000).toFixed(1))} unit="万" decimals={1} />
                      <div
                        className={`mt-0.5 text-[10px] tabular-nums ${
                          isOverdue ? 'font-bold text-[#DC2626]' : 'text-slate-400'
                        }`}
                      >
                        {p.expectedSignDate.slice(5)}
                        {isOverdue ? ' 逾期' : ''}
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-2 py-2.5">
                      <select
                        value={p.stage}
                        disabled={p.stageSwitchOpen === false}
                        onChange={(e) => void handleInlineStageChange(p as NormalizedProjectRecord, e.target.value as ProjectRecord['stage'])}
                        className="h-6 max-w-[132px] rounded-md border border-[#DCE3EE] bg-white px-1.5 text-[11px] font-medium text-slate-700 outline-none focus:border-[#2356D8]"
                      >
                        {[...ACTIVE_PROJECT_STAGES, '丢单/取消'].map((st) => (
                          <option key={st} value={st}>
                            {getStageLabel(st)}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="whitespace-nowrap px-2 py-2.5">
                      <select
                        value={p.riskType}
                        onChange={(e) => handleInlineRiskChange(p, e.target.value as ProjectRecord['riskType'])}
                        className={`h-6 rounded-md border px-1.5 text-[11px] font-medium outline-none focus:border-[#2356D8] ${
                          p.riskType === '无风险'
                            ? 'border-[#DCE3EE] bg-white text-slate-600'
                            : 'border-amber-200 bg-amber-50/60 text-[#B45309]'
                        }`}
                      >
                        {riskOptions.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>

                    {isFullscreen && (
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <select
                          value={p.winStatus}
                          onChange={async (e) => {
                            const nextWin = e.target.value as PoolType;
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
                          className="h-6 rounded-md border border-[#DCE3EE] bg-white px-1.5 text-[11px] font-medium text-slate-700 outline-none focus:border-[#2356D8]"
                        >
                          <option value="必签">必签</option>
                          <option value="可控">可控</option>
                          <option value="参与">参与</option>
                        </select>
                      </td>
                    )}

                    <td className={`${isFullscreen ? 'max-w-[260px]' : 'max-w-[170px]'} pl-2 pr-3.5 py-2.5`}>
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
                        <div className="flex w-full items-center gap-1 text-[11px] text-slate-700">
                          <Edit3 className="h-3 w-3 shrink-0 text-slate-400 group-hover/edit:text-[#2356D8]" />
                          <span className="truncate font-medium">
                            {p.strategyPlan || '添加推进策略'}
                          </span>
                        </div>
                        {p.nextPlan && (
                          <div className="mt-0.5 w-full truncate pl-4 text-[10px] text-[#2356D8]">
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
                                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                    e.preventDefault();
                                    void saveInlineEdit(p);
                                  }
                                }}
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
                                onClick={() => setInlineEditId(null)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                              >
                                <X className="h-3 w-3" />
                                取消
                              </button>
                              <button
                                type="button"
                                disabled={savingInline}
                                onClick={() => void saveInlineEdit(p)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#2356D8] px-3 text-[11px] font-semibold text-white transition hover:bg-[#1B44B0] disabled:opacity-50"
                              >
                                <Check className="h-3 w-3" />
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

  return (
    <PageShell>
      {/* 单行筛选与操作工具条（严禁页面大号标题横幅与副标题） */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-1.5 xl:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 xl:flex-nowrap">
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
            onClick={() => setOnlyKeyProject((v) => !v)}
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition ${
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
            onClick={() => setOnlyStagnantEscalation((v) => !v)}
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums transition ${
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
            onClick={() => {
              if (isQuarterPresetActive) {
                setDateStart('');
                setDateEnd('');
              } else {
                setDateStart(rhythmDates.quarterStart);
                setDateEnd(rhythmDates.quarterEnd);
              }
            }}
            className={`inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-medium transition ${
              isQuarterPresetActive
                ? 'bg-[#0F8A5F] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            本季
          </button>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 xl:flex-nowrap">
          <div className="relative">
            <select
              aria-label="按负责人快捷筛选"
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="oa-input h-8 w-auto appearance-none py-1 pl-2.5 pr-7 text-xs"
            >
              {owners.map((o) => (
                <option key={o} value={o}>
                  {o === '全部' ? '全部负责人' : o}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          </div>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜项目 / 客户 / 编号"
            widthClass="w-48"
          />
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className={`oa-btn-ghost h-8 px-2.5 text-xs ${
              advancedOpen || activeFilterCount > 0 ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]' : ''
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            12维{activeFilterCount > 0 ? `(${activeFilterCount})` : ''}
          </button>
          {activeFilterCount > 0 && (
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
          <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand h-8 px-3 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新建项目
          </button>
        </div>
      </FilterToolbar>

      {/* 可展开 12 维组合穿透筛选面板 */}
      <AnimatePresence initial={false}>
        {advancedOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-b border-[#E2E8F0] bg-[#FAFBFD]"
          >
            <div className="px-4 py-3 lg:px-6">
              <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3 lg:grid-cols-5">
                <select
                  value={deptFilter}
                  onChange={(e) => {
                    setDeptFilter(e.target.value);
                    setOwnerFilter('全部');
                  }}
                  className="oa-input h-8 py-1 text-xs"
                >
                  {depts.map((d) => (
                    <option key={d} value={d}>
                      部门：{d}
                    </option>
                  ))}
                </select>
                <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {owners.map((o) => (
                    <option key={o} value={o}>
                      负责人：{o}
                    </option>
                  ))}
                </select>
                <select value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {customerNames.map((c) => (
                    <option key={c} value={c}>
                      客户：{c}
                    </option>
                  ))}
                </select>
                <select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {brands.map((b) => (
                    <option key={b} value={b}>
                      品牌：{b}
                    </option>
                  ))}
                </select>
                <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  <option value="全部">阶段：全部</option>
                  {[...ACTIVE_PROJECT_STAGES, '丢单/取消'].map((s) => (
                    <option key={s} value={s}>
                      {getStageLabel(s)}
                    </option>
                  ))}
                </select>
                <select value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  <option value="全部">风险：全部</option>
                  {riskOptions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <select value={followModeFilter} onChange={(e) => setFollowModeFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  <option value="全部">跟进方式：全部</option>
                  <option value="主导项目">主导项目</option>
                  <option value="选型报价">选型报价</option>
                  <option value="配合跟进">配合跟进</option>
                </select>
                <select value={projectTypeFilter} onChange={(e) => setProjectTypeFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  <option value="全部">类型：全部</option>
                  <option value="自产">自产</option>
                  <option value="过单">过单</option>
                </select>
                <select value={driverFilter} onChange={(e) => setDriverFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {drivers.map((d) => (
                    <option key={d} value={d}>
                      驱动力：{d}
                    </option>
                  ))}
                </select>
                <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {sources.map((s) => (
                    <option key={s} value={s}>
                      来源：{s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2.5 border-t border-[#EDF2F7] pt-2.5 text-xs">
                {loanEnabled && (
                  <select value={loanStatusFilter} onChange={(e) => setLoanStatusFilter(e.target.value)} className="oa-input h-8 w-36 py-1 text-xs">
                    <option value="全部">借测：全部</option>
                    <option value="无借测">无借测</option>
                    <option value="借测中">借测中</option>
                    <option value="已退库">已退库</option>
                  </select>
                )}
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
                <div className="inline-flex items-center gap-1.5">
                  <input
                    type="date"
                    value={dateStart}
                    onChange={(e) => setDateStart(e.target.value)}
                    className="oa-input h-8 w-[140px] py-1 text-xs tabular-nums"
                    title="预签开始日期"
                    aria-label="预签开始日期"
                  />
                  <span className="text-slate-400">~</span>
                  <input
                    type="date"
                    value={dateEnd}
                    onChange={(e) => setDateEnd(e.target.value)}
                    className="oa-input h-8 w-[140px] py-1 text-xs tabular-nums"
                    title="预签结束日期"
                    aria-label="预签结束日期"
                  />
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-4 p-4 pt-4 lg:p-6 lg:pt-4">
        {/* 上半区：顶部三卡（目标达成 / 本周下周本月签约节奏 / 商机梳理）100% 跟随筛选实时联动 */}
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
          <SurfaceCard
            title="目标达成"
            icon={<Target className="h-3.5 w-3.5" />}
            tone="brand"
            extra={
              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#1D46B8]">
                {metrics.targetWan > 0 ? `${metrics.achievePct}%` : '未设目标'}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-slate-500">已签约 / 目标</span>
                  <span className="font-bold tabular-nums text-slate-900">
                    ¥{metrics.signedWan.toFixed(1)}万 / {metrics.targetWan > 0 ? `¥${metrics.targetWan.toLocaleString('zh-CN')}万` : '—'}
                  </span>
                </div>
                <ProgressBar value={metrics.achievePct} tone="brand" />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-slate-500">加权预测 / 当前商机</span>
                  <span className="font-bold tabular-nums text-[#0F8A5F]">
                    ¥{metrics.weightedWan.toFixed(1)}万 / ¥{metrics.rawTotalWan.toFixed(1)}万
                  </span>
                </div>
                <ProgressBar value={metrics.weightedRatioPct} tone="emerald" />
              </div>
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="签约节奏"
            icon={<CalendarClock className="h-3.5 w-3.5" />}
            tone="emerald"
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
            <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] py-1 text-center">
              {[
                { key: 'thisWeek' as const, label: '本周计划', data: metrics.thisWeek, cls: 'text-[#0F8A5F]' },
                { key: 'nextWeek' as const, label: '下周计划', data: metrics.nextWeek, cls: 'text-[#2356D8]' },
                { key: 'thisMonth' as const, label: '本月计划', data: metrics.thisMonth, cls: 'text-slate-900' },
              ].map((cell) => {
                const active = rhythmBucket === cell.key;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setRhythmBucket((cur) => (cur === cell.key ? 'all' : cell.key))}
                    className={`rounded-lg px-2 py-1 transition ${
                      active ? 'bg-[#EEF3FF] ring-1 ring-[#2356D8]' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className={`text-[11px] ${active ? 'font-bold text-[#1D46B8]' : 'text-slate-400'}`}>
                      {cell.label}
                    </div>
                    <div className={`mt-1.5 text-[15px] font-bold tabular-nums ${cell.cls}`}>
                      {cell.data.count} <span className="text-[11px] font-normal text-slate-400">个</span>
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                      ¥{cell.data.wan.toFixed(1)}万
                    </div>
                  </button>
                );
              })}
            </div>
          </SurfaceCard>

          <SurfaceCard title="商机梳理" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="amber">
            <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] py-1 text-center">
              <div className="px-2">
                <div className="text-[11px] text-slate-400">近7日跟进</div>
                <div className="mt-1.5 text-[15px] font-bold tabular-nums text-slate-900">
                  {metrics.reviewWeekCnt} <span className="text-[11px] font-normal text-slate-400">个</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  ¥{metrics.reviewWeekWan.toFixed(1)}万
                </div>
              </div>
              <div className="px-2">
                <div className="text-[11px] text-slate-400">本月跟进</div>
                <div className="mt-1.5 text-[15px] font-bold tabular-nums text-[#2356D8]">
                  {metrics.reviewMonthCnt} <span className="text-[11px] font-normal text-slate-400">个</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  ¥{metrics.reviewMonthWan.toFixed(1)}万
                </div>
              </div>
              <div className="px-2">
                <div className="text-[11px] text-slate-400">当前筛选</div>
                <div className="mt-1.5 text-[15px] font-bold tabular-nums text-[#B45309]">
                  {metrics.reviewCurrentCnt} <span className="text-[11px] font-normal text-slate-400">个</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  ¥{metrics.reviewCurrentWan.toFixed(1)}万
                </div>
              </div>
            </div>
          </SurfaceCard>
        </div>

        {/* 一体化 7 阶段商机条（点击筛选阶段，其余 6 阶段保留实时数量便于切换） */}
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          {stageFilter !== '全部' && (
            <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-1.5">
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
          <div className="grid grid-cols-2 divide-y divide-[#EDF2F7] sm:grid-cols-4 sm:divide-x sm:divide-y-0 xl:grid-cols-7">
            {funnelStages.map((f, idx) => {
              const active = stageFilter === f.stage;
              const stMeta = methodologyConfig.stages.find((s) => s.stageKey === f.stage);
              const stageTitle = stMeta
                ? stMeta.locked
                  ? stMeta.title
                  : `${stMeta.code} ${stMeta.title}`
                : `${idx + 1}.${f.stage}`;
              return (
                <button
                  key={f.stage}
                  type="button"
                  onClick={() => setStageFilter(active ? '全部' : f.stage)}
                  className={`relative px-3 py-2.5 text-left transition-colors ${
                    active ? 'bg-[#EEF3FF]/80 text-[#1D46B8]' : 'bg-white text-slate-700 hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[10.5px]" title={stageTitle}>
                    <span className={`truncate ${active ? 'font-bold text-[#1D46B8]' : 'font-semibold text-slate-700'}`}>
                      {stageTitle}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                      {f.winRate}%
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-1 tabular-nums">
                    <span className="text-xs font-bold text-slate-900">
                      {f.count}
                      <span className="ml-0.5 text-[10px] font-normal text-slate-400">个</span>
                    </span>
                    <span className="text-[11px] font-semibold text-[#2356D8]">
                      ¥{f.amountWan.toFixed(1)}万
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

        {/* 下半区：必签 / 可控 / 参与 三栏同屏横向手风琴看板 */}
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
                    onClick={() => setExpandedPool(pool.key)}
                    onKeyDown={(e) => {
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
                      {!isExpanded && (
                        <span className="hidden items-center gap-0.5 rounded-md bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200/70 xl:inline-flex">
                          展开
                          <ChevronRight className="h-2.5 w-2.5" />
                        </span>
                      )}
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
                              {escLevel !== 'normal' && (
                                <div className="pt-0.5">
                                  <EscalationBadge days={stay} level={escLevel} />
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

          <div className="overflow-hidden rounded-xl border border-[#E2E8F0]">
            <table className="oa-table w-full text-xs">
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
                            <span className="truncate">{p.name}</span>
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
        onClose={() => setFullscreenPool(null)}
        title={
          fullscreenPool
            ? `${fullscreenPool}项目 · ${(board?.pools?.[fullscreenPool]?.count ?? 0)} 笔 · ¥${(board?.pools?.[fullscreenPool]?.amountWan ?? 0).toFixed(1)} 万`
            : ''
        }
        maxWidthClass="max-w-6xl"
      >
        {fullscreenPool && renderFullPoolTable(board?.pools?.[fullscreenPool]?.rows ?? [], true)}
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
