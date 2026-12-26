import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CalendarClock,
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
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { StatusBadge } from '@/components/common/StatusBadge';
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
import { ACTIVE_PROJECT_STAGES, SALES_SEVEN_STEPS, STAGE_WIN_RATE } from '@/config/salesSevenSteps';
import { exportSafeCsv } from '@/utils/exportCsv';
import type { ProjectRecord } from '@/types/oa';

type PoolType = '必签' | '可控' | '参与';

export const SalesProjectBoardPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const {
    visibleProjects,
    visibleSalesTargets,
    customers,
    methodologyConfig,
    updateProject,
    updateProjectStrategy,
    advanceProjectStage,
    getSalesFunnelMetrics,
    hasPermission,
    pushToast,
  } = useOAStore();

  const [methodOpen, setMethodOpen] = useState(false);
  const [deptFilter, setDeptFilter] = useState(searchParams.get('dept') || '全部');

  const [keyword, setKeyword] = useState(searchParams.get('q') || '');
  const [statusTab, setStatusTab] = useState<'跟单中' | '签约' | '丢单' | '全部'>('跟单中');
  const [onlyKeyProject, setOnlyKeyProject] = useState(false);
  const [onlyStagnantEscalation, setOnlyStagnantEscalation] = useState(false);
  const [monthlyReportOpen, setMonthlyReportOpen] = useState(false);
  const [reportTab, setReportTab] = useState<'all' | 'over30' | 'over14' | 'iron'>('all');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // 12 维组合穿透筛选状态
  const [ownerFilter, setOwnerFilter] = useState(searchParams.get('owner') || '全部');
  const [brandFilter, setBrandFilter] = useState('全部');
  const [stageFilter, setStageFilter] = useState(searchParams.get('stage') || '全部');
  const [riskFilter, setRiskFilter] = useState('全部');
  const [followModeFilter, setFollowModeFilter] = useState('全部');
  const [projectTypeFilter, setProjectTypeFilter] = useState('全部');
  const [customerFilter, setCustomerFilter] = useState('全部');
  const [driverFilter, setDriverFilter] = useState('全部');
  const [sourceFilter, setSourceFilter] = useState('全部');
  const [rhythmBucket, setRhythmBucket] = useState<'all' | 'thisWeek' | 'nextWeek' | 'thisMonth'>('all');
  const [poolSortBy, setPoolSortBy] = useState<'amount' | 'date'>('amount');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');

  // 三栏横向手风琴主展开池 + 单栏全屏弹窗
  const [expandedPool, setExpandedPool] = useState<PoolType>('必签');
  const [fullscreenPool, setFullscreenPool] = useState<PoolType | null>(null);

  // 抽屉与策略弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(searchParams.get('open'));
  const [inspectCustomerId, setInspectCustomerId] = useState<string | null>(null);
  const [editingPlan, setEditingPlan] = useState<ProjectRecord | null>(null);
  const [planDraft, setPlanDraft] = useState('');

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setKeyword(q);
    const d = searchParams.get('dept');
    if (d) setDeptFilter(d);
    const o = searchParams.get('owner');
    if (o) setOwnerFilter(o);
    const st = searchParams.get('stage');
    if (st) {
      setStageFilter(st);
      setStatusTab('全部');
      setAdvancedOpen(true);
    }
    const openId = searchParams.get('open');
    if (openId) setActiveProjectId(openId);
  }, [searchParams]);

  const empDeptMap = useMemo(() => {
    const map = new Map<string, string>();
    ORG_EMPLOYEES.forEach((e) => map.set(e.name, e.dept));
    return map;
  }, []);

  const depts = useMemo(() => {
    const set = new Set<string>();
    visibleProjects.forEach((p) => {
      const d = empDeptMap.get(p.salesOwner);
      if (d) set.add(d);
    });
    return ['全部', ...Array.from(set)];
  }, [visibleProjects, empDeptMap]);

  const owners = useMemo(
    () => [
      '全部',
      ...Array.from(
        new Set(
          visibleProjects
            .filter((p) => deptFilter === '全部' || empDeptMap.get(p.salesOwner) === deptFilter)
            .map((p) => p.salesOwner)
        )
      ),
    ],
    [visibleProjects, deptFilter, empDeptMap]
  );
  const brands = useMemo(
    () => ['全部', ...Array.from(new Set(visibleProjects.map((p) => p.brand)))],
    [visibleProjects]
  );
  const customerNames = useMemo(
    () => ['全部', ...Array.from(new Set(visibleProjects.map((p) => p.customerName)))],
    [visibleProjects]
  );
  const drivers = useMemo(
    () => ['全部', ...Array.from(new Set(visibleProjects.map((p) => p.driver).filter(Boolean)))],
    [visibleProjects]
  );
  const sources = useMemo(
    () => ['全部', ...Array.from(new Set(visibleProjects.map((p) => p.source).filter(Boolean)))],
    [visibleProjects]
  );

  const activeFilterCount = [
    deptFilter !== '全部',
    ownerFilter !== '全部',
    brandFilter !== '全部',
    stageFilter !== '全部',
    riskFilter !== '全部',
    followModeFilter !== '全部',
    projectTypeFilter !== '全部',
    customerFilter !== '全部',
    driverFilter !== '全部',
    sourceFilter !== '全部',
    rhythmBucket !== 'all',
    Boolean(dateStart),
    Boolean(dateEnd),
  ].filter(Boolean).length;

  const warnDays = methodologyConfig.stageWarnDays || 14;
  const escalationDays = methodologyConfig.stageEscalationDays || 30;
  const riskOptions = methodologyConfig.options.riskTypes;
  const getStageLabel = (st: string) => {
    const found = methodologyConfig.stages.find((s) => s.stageKey === st);
    if (!found) return st;
    return found.locked ? found.title : `${found.code} ${found.title}`;
  };

  const getStageStay = (p: ProjectRecord) => p.stageStayDays ?? p.stagnantDays ?? 0;

  const escalationStats = useMemo(() => {
    const active = visibleProjects.filter((p) => p.projectStatus === '跟单中');
    const over30 = active.filter((p) => getStageStay(p) >= escalationDays);
    const over14 = active.filter(
      (p) => getStageStay(p) >= warnDays && getStageStay(p) < escalationDays
    );
    const healthyActive = active.filter((p) => getStageStay(p) < warnDays);
    const ironActive = visibleProjects.filter((p) => p.operationMode === 'ironTriangle');
    return { over30, over14, healthyActive, totalEscalated: over30.length + over14.length, ironActive };
  }, [visibleProjects, warnDays, escalationDays]);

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

  const handleExportMonthlyReport = () => {
    if (!hasPermission('data:export')) {
      pushToast('当前账号无「数据导出」权限，已由权限引擎拦截', 'warning');
      return;
    }
    exportSafeCsv(
      '铁三角重点项目月报与滞留升级清单',
      ['一项目一档编号', '项目名称', '客户名称', '当前阶段', '预签金额(万)', '阶段停留天数', '未跟进天数', '升级机制', 'POC签字', 'ATB审批', '三方交接', '销售', '售前', '交付'],
      reportRows.map((p) => {
        const stay = getStageStay(p);
        const level = stay >= 30 ? '区域管理平台会' : stay >= 14 ? '项目分析会' : '正常推进';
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

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = visibleProjects.filter((p) => {
      if (statusTab !== '全部' && p.projectStatus !== statusTab) return false;
      if (onlyKeyProject && !p.isKeyProject && p.operationMode !== 'ironTriangle') return false;
      if (
        onlyStagnantEscalation &&
        (p.projectStatus !== '跟单中' || getStageStay(p) < warnDays)
      ) {
        return false;
      }
      if (deptFilter !== '全部' && empDeptMap.get(p.salesOwner) !== deptFilter) return false;
      if (ownerFilter !== '全部' && p.salesOwner !== ownerFilter) return false;
      if (brandFilter !== '全部' && p.brand !== brandFilter) return false;
      if (stageFilter !== '全部' && p.stage !== stageFilter) return false;
      if (riskFilter !== '全部' && p.riskType !== riskFilter) return false;
      if (followModeFilter !== '全部' && p.followMode !== followModeFilter) return false;
      if (projectTypeFilter !== '全部' && p.projectType !== projectTypeFilter) return false;
      if (customerFilter !== '全部' && p.customerName !== customerFilter) return false;
      if (driverFilter !== '全部' && p.driver !== driverFilter) return false;
      if (sourceFilter !== '全部' && p.source !== sourceFilter) return false;
      if (rhythmBucket === 'thisWeek' && (p.expectedSignDate < '2026-12-21' || p.expectedSignDate > '2026-12-27')) return false;
      if (rhythmBucket === 'nextWeek' && (p.expectedSignDate < '2026-12-28' || p.expectedSignDate > '2027-01-03')) return false;
      if (rhythmBucket === 'thisMonth' && (p.expectedSignDate < '2026-12-01' || p.expectedSignDate > '2026-12-31')) return false;
      if (dateStart && p.expectedSignDate < dateStart) return false;
      if (dateEnd && p.expectedSignDate > dateEnd) return false;
      if (
        kw &&
        !p.name.toLowerCase().includes(kw) &&
        !p.customerName.toLowerCase().includes(kw) &&
        !p.code.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) =>
      poolSortBy === 'date'
        ? a.expectedSignDate.localeCompare(b.expectedSignDate)
        : b.expectedAmount - a.expectedAmount
    );
  }, [
    visibleProjects,
    statusTab,
    onlyKeyProject,
    onlyStagnantEscalation,
    deptFilter,
    empDeptMap,
    ownerFilter,
    brandFilter,
    stageFilter,
    riskFilter,
    followModeFilter,
    projectTypeFilter,
    customerFilter,
    driverFilter,
    sourceFilter,
    rhythmBucket,
    poolSortBy,
    dateStart,
    dateEnd,
    keyword,
  ]);

  const resetFilters = () => {
    setKeyword('');
    setDeptFilter('全部');
    setOwnerFilter('全部');
    setBrandFilter('全部');
    setStageFilter('全部');
    setRiskFilter('全部');
    setFollowModeFilter('全部');
    setProjectTypeFilter('全部');
    setCustomerFilter('全部');
    setDriverFilter('全部');
    setSourceFilter('全部');
    setRhythmBucket('all');
    setDateStart('');
    setDateEnd('');
    setOnlyKeyProject(false);
    setOnlyStagnantEscalation(false);
    setStatusTab('跟单中');
  };

  // 顶部三大节奏卡实时聚合（响应录屏 08:09~08:20，目标值来自销售目标 Store 同源）
  const metrics = useMemo(() => {
    const signedWan = visibleProjects
      .filter((p) => p.projectStatus === '签约')
      .reduce((s, p) => s + p.expectedAmount, 0) / 10000;
    const dynamicTarget = visibleSalesTargets
      .filter((t) => ownerFilter === '全部' || t.owner === ownerFilter)
      .reduce((s, t) => s + t.productTargetWan + t.renewTargetWan, 0);
    const targetWan = dynamicTarget > 0 ? dynamicTarget : 1010;
    const rawTotalWan = filtered.reduce((s, p) => s + p.expectedAmount, 0) / 10000;
    const weightedWan =
      filtered.reduce((s, p) => s + p.expectedAmount * (STAGE_WIN_RATE[p.stage] / 100), 0) / 10000;

    const basePool = visibleProjects.filter((p) => statusTab === '全部' || p.projectStatus === statusTab);
    const inRange = (start: string, end: string) => {
      const list = basePool.filter((p) => p.expectedSignDate >= start && p.expectedSignDate <= end);
      return {
        count: list.length,
        wan: list.reduce((s, p) => s + p.expectedAmount, 0) / 10000,
      };
    };

    const thisWeek = inRange('2026-12-21', '2026-12-27');
    const nextWeek = inRange('2026-12-28', '2027-01-03');
    const thisMonth = inRange('2026-12-01', '2026-12-31');

    const recentWeekReview = filtered.filter((p) => p.lastFollowAt >= '2026-12-18');
    const recentMonthReview = filtered.filter((p) => p.lastFollowAt >= '2026-12-01');

    return {
      signedWan,
      targetWan,
      rawTotalWan,
      weightedWan,
      thisWeek,
      nextWeek,
      thisMonth,
      reviewWeekCnt: recentWeekReview.length,
      reviewWeekWan: recentWeekReview.reduce((s, p) => s + p.expectedAmount, 0) / 10000,
      reviewMonthCnt: recentMonthReview.length,
      reviewMonthWan: recentMonthReview.reduce((s, p) => s + p.expectedAmount, 0) / 10000,
      reviewQuarterCnt: filtered.length,
      reviewQuarterWan: rawTotalWan,
    };
  }, [filtered, ownerFilter, statusTab, visibleProjects, visibleSalesTargets]);

  const funnelStages = useMemo(() => getSalesFunnelMetrics(filtered), [getSalesFunnelMetrics, filtered]);

  const pools: {
    key: PoolType;
    label: string;
    headerBg: string;
    accentText: string;
    borderTop: string;
  }[] = [
    {
      key: '必签',
      label: '必签项目',
      headerBg: 'bg-emerald-50/90',
      accentText: 'text-[#0F8A5F]',
      borderTop: 'border-t-2 border-t-[#0F8A5F]',
    },
    {
      key: '可控',
      label: '可控项目',
      headerBg: 'bg-amber-50/90',
      accentText: 'text-[#B45309]',
      borderTop: 'border-t-2 border-t-[#D97706]',
    },
    {
      key: '参与',
      label: '参与项目',
      headerBg: 'bg-rose-50/80',
      accentText: 'text-[#BE123C]',
      borderTop: 'border-t-2 border-t-[#DC2626]',
    },
  ];

  const openCustomerByName = (customerName: string) => {
    const found = customers.find((c) => c.name === customerName);
    if (found) setInspectCustomerId(found.id);
  };

  const renderFullPoolTable = (rows: ProjectRecord[]) => (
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
                title="点击切换按预签金额 / 预签日期排序"
              >
                预签额 / 日期
                <span className="rounded bg-[#EEF3FF] px-1 py-0.5 text-[9.5px] font-bold text-[#1D46B8]">
                  {poolSortBy === 'amount' ? '金额↓' : '日期↑'}
                </span>
              </button>
            </th>
            <th className="whitespace-nowrap px-2 py-2">阶段</th>
            <th className="whitespace-nowrap px-2 py-2">风险</th>
            <th className="pl-2 pr-3.5 py-2">策略计划</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <TableEmptyState colSpan={5} title="暂无项目" />
          ) : (
            rows.map((p) => (
              <tr key={p.id} className="oa-row group">
                <td className="max-w-[220px] pl-3.5 pr-2 py-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveProjectId(p.id)}
                    className="flex items-center gap-1.5 text-left font-semibold text-slate-900 hover:text-[#2356D8]"
                  >
                    {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                      <KeyProjectBadge
                        compact
                        iron={p.operationMode === 'ironTriangle'}
                        title="重点项目 / KA 铁三角"
                      />
                    )}
                    <span className="line-clamp-1" title={p.name}>{p.name}</span>
                  </button>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-400">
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
                    {p.projectStatus === '跟单中' && getStageStay(p) >= escalationDays && (
                      <EscalationBadge days={getStageStay(p)} level="platform" />
                    )}
                    {p.projectStatus === '跟单中' &&
                      getStageStay(p) >= warnDays &&
                      getStageStay(p) < escalationDays && (
                        <EscalationBadge days={getStageStay(p)} level="analysis" />
                      )}
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-2.5 text-right">
                  <AmountCell value={Number((p.expectedAmount / 10000).toFixed(1))} unit="万" decimals={1} />
                  <div
                    className={`mt-0.5 text-[10px] tabular-nums ${
                      p.projectStatus === '跟单中' && p.expectedSignDate < '2026-12-24'
                        ? 'font-bold text-[#DC2626]'
                        : 'text-slate-400'
                    }`}
                  >
                    {p.expectedSignDate.slice(5)}
                    {p.projectStatus === '跟单中' && p.expectedSignDate < '2026-12-24' ? ' 逾期' : ''}
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">
                  <select
                    value={p.stage}
                    onChange={(e) =>
                      advanceProjectStage(p.id, e.target.value as ProjectRecord['stage'])
                    }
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
                    onChange={(e) =>
                      updateProject(p.id, { riskType: e.target.value as ProjectRecord['riskType'] })
                    }
                    className="h-6 rounded-md border border-[#DCE3EE] bg-white px-1.5 text-[11px] font-medium text-slate-700 outline-none focus:border-[#2356D8]"
                  >
                    {riskOptions.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="max-w-[140px] pl-2 pr-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlan(p);
                      setPlanDraft(p.strategyPlan || '');
                    }}
                    title={p.strategyPlan || '点击添加策略计划'}
                    className="inline-flex max-w-full items-center gap-1 text-left text-[11px] text-slate-500 hover:text-[#2356D8]"
                  >
                    <Edit3 className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">{p.strategyPlan || '添加计划'}</span>
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <PageShell>
      {/* 单行控制工具条（1366px 紧致单行零折行，符合 AGENTS.md 规范） */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <SegmentedTabs
            layoutId="sales-prj-status"
            value={statusTab}
            onChange={(v) => setStatusTab(v as typeof statusTab)}
            options={[
              { value: '跟单中', label: '跟单中', count: visibleProjects.filter((p) => p.projectStatus === '跟单中').length },
              { value: '签约', label: '已签约', count: visibleProjects.filter((p) => p.projectStatus === '签约').length },
              { value: '丢单', label: '丢单', count: visibleProjects.filter((p) => p.projectStatus === '丢单').length },
              { value: '全部', label: '全部', count: visibleProjects.length },
            ]}
          />
          <button
            type="button"
            onClick={() => setOnlyKeyProject((v) => !v)}
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition ${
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
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition ${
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
              if (dateStart === '2026-10-01' && dateEnd === '2026-12-31') {
                setDateStart('');
                setDateEnd('');
              } else {
                setDateStart('2026-10-01');
                setDateEnd('2026-12-31');
              }
            }}
            className={`inline-flex h-7 items-center rounded-full px-2 text-[11px] font-medium transition ${
              dateStart === '2026-10-01'
                ? 'bg-[#0F8A5F] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Q4
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="按负责人快捷筛选"
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            {owners.map((o) => (
              <option key={o} value={o}>
                {o === '全部' ? '全部负责人' : o}
              </option>
            ))}
          </select>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜项目 / 客户"
            widthClass="w-36"
          />
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className={`oa-btn-ghost h-8 px-2 text-xs ${
              advancedOpen || activeFilterCount > 0 ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]' : ''
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            12维{activeFilterCount > 0 ? `(${activeFilterCount})` : ''}
          </button>
          {activeFilterCount > 0 && (
            <button type="button" onClick={resetFilters} className="oa-btn-ghost h-8 px-2 text-xs" title="重置筛选">
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setMethodOpen(true)}
            className="oa-btn-ghost h-8 px-2 text-xs"
            title="自定义销售阶段要点与项目分析方法论"
          >
            <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
            方法论
          </button>
          <button
            type="button"
            onClick={() => setMonthlyReportOpen(true)}
            className="oa-btn-ghost h-8 px-2 text-xs"
            title="重点项目月报与14/30天滞留升级"
          >
            <ClipboardList className="h-3.5 w-3.5 text-[#2356D8]" />
            月报
          </button>
          <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand h-8 px-2.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新建项目
          </button>
        </div>
      </FilterToolbar>

      {/* 可展开 12 维穿透筛选面板（空间连续滑出） */}
      <AnimatePresence initial={false}>
        {advancedOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-b border-[#E2E8F0] bg-[#FAFBFD]"
          >
            <div className="space-y-2.5 px-6 py-3">
              <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3 lg:grid-cols-6">
                <select
                  value={deptFilter}
                  onChange={(e) => {
                    setDeptFilter(e.target.value);
                    setOwnerFilter('全部');
                  }}
                  className="oa-input h-8 py-1 text-xs"
                >
                  {depts.map((d) => <option key={d} value={d}>部门：{d}</option>)}
                </select>
                <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {owners.map((o) => <option key={o} value={o}>负责人：{o}</option>)}
                </select>
                <select value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {customerNames.map((c) => <option key={c} value={c}>客户：{c}</option>)}
                </select>
                <select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {brands.map((b) => <option key={b} value={b}>品牌：{b}</option>)}
                </select>
                <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  <option value="全部">阶段：全部</option>
                  {[...ACTIVE_PROJECT_STAGES, '丢单/取消'].map((s) => (
                    <option key={s} value={s}>{getStageLabel(s)}</option>
                  ))}
                </select>
                <select value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  <option value="全部">风险：全部</option>
                  {riskOptions.map((r) => <option key={r} value={r}>{r}</option>)}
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
                  {drivers.map((d) => <option key={d} value={d}>驱动力：{d}</option>)}
                </select>
                <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="oa-input h-8 py-1 text-xs">
                  {sources.map((s) => <option key={s} value={s}>来源：{s}</option>)}
                </select>
                <input type="date" value={dateStart} onChange={(e) => setDateStart(e.target.value)} className="oa-input h-8 py-1 text-xs" title="预签开始日期" />
                <input type="date" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} className="oa-input h-8 py-1 text-xs" title="预签结束日期" />
                <div className="flex items-center gap-1">
                  {[
                    { label: '本月', start: '2026-12-01', end: '2026-12-31' },
                    { label: 'Q4', start: '2026-10-01', end: '2026-12-31' },
                    { label: '全年', start: '', end: '' },
                  ].map((pre) => (
                    <button
                      key={pre.label}
                      type="button"
                      onClick={() => {
                        setDateStart(pre.start);
                        setDateEnd(pre.end);
                      }}
                      className="flex-1 rounded-md border border-[#DCE3EE] bg-white py-1.5 text-[11px] font-medium text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]"
                    >
                      {pre.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-4 p-6 pt-4">
        {/* 上半区：三联核心指标卡（去掉内部重复灰盒，保留纯粹字重与细线层级） */}
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
          <SurfaceCard title="业绩目标" icon={<Target className="h-3.5 w-3.5" />} tone="brand">
            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-slate-500">已签约 / 目标</span>
                  <span className="font-bold tabular-nums text-slate-900">
                    ¥{metrics.signedWan.toFixed(1)}万 / ¥{metrics.targetWan}万
                  </span>
                </div>
                <ProgressBar value={Math.min(100, Math.round((metrics.signedWan / metrics.targetWan) * 100))} tone="brand" />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-slate-500">加权预测 / 在途</span>
                  <span className="font-bold tabular-nums text-[#0F8A5F]">
                    ¥{metrics.weightedWan.toFixed(1)}万 / ¥{metrics.rawTotalWan.toFixed(1)}万
                  </span>
                </div>
                <ProgressBar value={metrics.rawTotalWan > 0 ? Math.round((metrics.weightedWan / metrics.rawTotalWan) * 100) : 0} tone="emerald" />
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
                  清除节奏筛选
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
                <div className="text-[11px] text-slate-400">本周梳理</div>
                <div className="mt-1.5 text-[15px] font-bold tabular-nums text-slate-900">
                  {metrics.reviewWeekCnt} <span className="text-[11px] font-normal text-slate-400">个</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  ¥{metrics.reviewWeekWan.toFixed(1)}万
                </div>
              </div>
              <div className="px-2">
                <div className="text-[11px] text-slate-400">本月梳理</div>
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
                  {metrics.reviewQuarterCnt} <span className="text-[11px] font-normal text-slate-400">个</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  ¥{metrics.reviewQuarterWan.toFixed(1)}万
                </div>
              </div>
            </div>
          </SurfaceCard>
        </div>

        {/* 一体化 7 阶段商机条（去容器套容器，细线分段 + 底部高亮滑条） */}
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          {stageFilter !== '全部' && (
            <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-1.5">
              <span className="text-[11px] font-medium text-slate-600">已筛阶段：{stageFilter}</span>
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
                    active
                      ? 'bg-[#EEF3FF]/80 text-[#1D46B8]'
                      : 'bg-white text-slate-700 hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[10.5px]" title={stageTitle}>
                    <span className={`truncate ${active ? 'font-bold text-[#1D46B8]' : 'font-semibold text-slate-700'}`}>
                      {stageTitle}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-slate-400">
                      {f.winRate}%
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-1 tabular-nums">
                    <span className="text-xs font-bold text-slate-900">
                      {f.count}
                      <span className="ml-0.5 text-[10px] font-normal text-slate-400">个</span>
                    </span>
                    <span className="text-[11px] font-semibold text-[#2356D8]">
                      ¥{f.amountWan}万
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

        {/* 下半区：必签 / 可控 / 参与 三栏手风琴（平滑弹性过渡） */}
        <div className="flex flex-col gap-3 xl:flex-row">
          {pools.map((pool) => {
            const rows = filtered.filter((p) => p.winStatus === pool.key);
            const sumWan = rows.reduce((s, p) => s + p.expectedAmount, 0) / 10000;
            const isExpanded = expandedPool === pool.key;

            return (
              <motion.div
                layout
                transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                key={pool.key}
                className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${pool.borderTop} ${
                  isExpanded ? 'xl:flex-1 xl:min-w-0' : 'xl:w-[196px] xl:shrink-0 2xl:w-[224px]'
                }`}
              >
                {/* 栏标题条（点击展开为主宽表，右侧全屏图标） */}
                <div
                  onClick={() => setExpandedPool(pool.key)}
                  className={`flex cursor-pointer items-center justify-between gap-2 border-b border-[#E2E8F0] px-3.5 py-2.5 ${pool.headerBg}`}
                >
                  <div className="min-w-0">
                    <div className={`truncate text-xs font-bold ${pool.accentText}`}>
                      {pool.label}（{rows.length} 个）
                    </div>
                    <div className="mt-0.5 truncate text-[11px] font-semibold tabular-nums text-slate-600">
                      {isExpanded ? `总金额 ¥${sumWan.toFixed(1)} 万元` : `¥${sumWan.toFixed(1)}万`}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!isExpanded && (
                      <span className="hidden rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 xl:inline">
                        展开
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFullscreenPool(pool.key);
                      }}
                      className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-[#2356D8]"
                      title={`全屏查看${pool.label}`}
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* 展开态：完整 8 列宽表；折叠态：紧凑 3 列快速对比 */}
                {isExpanded ? (
                  renderFullPoolTable(rows)
                ) : (
                  <div className="divide-y divide-[#EDF2F7]">
                    {rows.length === 0 ? (
                      <div className="px-3 py-8 text-center text-xs text-slate-400">暂无项目</div>
                    ) : (
                      rows.map((p, idx) => (
                        <div
                          key={p.id}
                          onClick={() => setActiveProjectId(p.id)}
                          className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-xs transition hover:bg-[#F8FAFF]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 truncate font-semibold text-slate-800 hover:text-[#2356D8]">
                              <span className="text-[10.5px] tabular-nums text-slate-400">{idx + 1}.</span>
                              {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                                <KeyProjectBadge
                                  compact
                                  iron={p.operationMode === 'ironTriangle'}
                                />
                              )}
                              <span className="truncate">{p.name}</span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[10.5px] text-slate-400">
                              <span className="flex min-w-0 items-center gap-1 truncate">
                                <span className="truncate">{p.customerShortName || p.customerName.slice(0, 6)}</span>
                                {p.projectStatus === '跟单中' && getStageStay(p) >= escalationDays && (
                                  <span
                                    title={`阶段停留 ${getStageStay(p)} 天 · 区域管理平台会`}
                                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#DC2626]"
                                  />
                                )}
                                {p.projectStatus === '跟单中' &&
                                  getStageStay(p) >= warnDays &&
                                  getStageStay(p) < escalationDays && (
                                    <span
                                      title={`阶段停留 ${getStageStay(p)} 天 · 项目分析会`}
                                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#D97706]"
                                    />
                                  )}
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums text-slate-700">
                                ¥{(p.expectedAmount / 10000).toFixed(1)}万
                              </span>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* 重点项目月报弹窗 */}
      <Modal
        open={monthlyReportOpen}
        onClose={() => setMonthlyReportOpen(false)}
        title="重点项目月报"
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
              <div className="text-[11px] font-semibold text-[#DC2626]">停留 ≥ 30 天</div>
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
              <div className="text-[11px] font-semibold text-[#B45309]">停留 14–29 天</div>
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
                <span className="text-[10.5px] text-slate-500">一项目一档</span>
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
                  { value: 'over30', label: '≥30天', count: escalationStats.over30.length },
                  { value: 'over14', label: '14–29天', count: escalationStats.over14.length },
                  { value: 'iron', label: '重点单', count: escalationStats.ironActive.length },
                ]}
              />
            </div>
            <CategoryBar
              segments={[
                { label: '正常 (<14天)', value: escalationStats.healthyActive.length, color: '#0F8A5F' },
                { label: '14–29天', value: escalationStats.over14.length, color: '#D97706' },
                { label: '≥30天', value: escalationStats.over30.length, color: '#DC2626' },
              ]}
              unit="个"
              height={7}
            />
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E2E8F0]">
            <table className="oa-table w-full text-xs">
              <thead>
                <tr>
                  <th className="px-3 py-2">一项目一档 / 项目名称</th>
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
                    const stay = getStageStay(p);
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
                          <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">{p.name}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-slate-400">
                            <span className="font-mono text-[#1D46B8]">{p.ironTriangleCode || p.code}</span>
                            <span>· {p.customerShortName || p.customerName.slice(0, 8)}</span>
                            <span className="tabular-nums font-medium text-slate-600">¥{(p.expectedAmount / 10000).toFixed(1)}万</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5">
                          <StatusBadge value={p.stage} />
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono tabular-nums">
                          <div className={stay >= 30 ? 'font-bold text-[#DC2626]' : stay >= 14 ? 'font-bold text-[#B45309]' : 'font-semibold text-slate-800'}>
                            停 {stay} 天
                          </div>
                          <div className="text-[10px] text-slate-400">未跟进 {p.stagnantDays ?? 0} 天</div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5">
                          {stay >= 30 ? (
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold text-[#DC2626] ring-1 ring-rose-200">
                              区域管理平台会
                            </span>
                          ) : stay >= 14 ? (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-[#B45309] ring-1 ring-amber-200">
                              项目分析会
                            </span>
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
                            <span className="font-mono text-slate-500">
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

      {/* 单栏全屏查看模态框 */}
      <Modal
        open={Boolean(fullscreenPool)}
        onClose={() => setFullscreenPool(null)}
        title={fullscreenPool ? `${fullscreenPool}项目 · 全屏明细视图` : ''}
        maxWidthClass="max-w-6xl"
      >
        {fullscreenPool &&
          renderFullPoolTable(filtered.filter((p) => p.winStatus === fullscreenPool))}
      </Modal>

      {/* 策略计划快捷编辑弹窗 */}
      <Modal
        open={Boolean(editingPlan)}
        onClose={() => setEditingPlan(null)}
        title={editingPlan ? `更新推进策略 · ${editingPlan.name}` : ''}
        footer={
          <>
            <button type="button" onClick={() => setEditingPlan(null)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                if (!editingPlan) return;
                updateProjectStrategy(editingPlan.id, planDraft);
                setEditingPlan(null);
              }}
              className="oa-btn-brand text-xs"
            >
              保存策略
            </button>
          </>
        }
      >
        <textarea
          rows={4}
          value={planDraft}
          onChange={(e) => setPlanDraft(e.target.value)}
          placeholder="填写下一步推进动作、关键决策人突破点与预期时间..."
          className="oa-input text-xs"
        />
      </Modal>

      <ProjectFormDrawer open={createOpen} onClose={() => setCreateOpen(false)} />
      <ProjectLifecycleDrawer
        projectId={activeProjectId}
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
