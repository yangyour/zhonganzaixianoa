import React, { useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Edit3,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  glowLineStyle,
  vGradient,
} from '@/components/common/EChart';
import { Modal } from '@/components/common/Modal';
import { CustomTargetTreePanel } from '@/components/analytics/CustomTargetTreePanel';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  PageSkeleton,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useViewport } from '@/hooks/useViewport';
import {
  COVERAGE_ALERT_THRESHOLD,
  computeSalesTargetSandbox,
  deleteSalesTarget as deleteSalesTargetApi,
  getPublicKpiRules,
  getQuarterRatios,
  getSalesTargetSandbox,
  listPublicVendorNames,
  upsertSalesTarget as upsertSalesTargetApi,
  type QuarterRatioConfig,
  type SalesTargetPeriod,
  type SalesTargetSandboxData,
} from '@/services/api/analyticsKpi.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type { SalesTargetRecord } from '@/types/oa';

const BRAND_CHOICES = [
  '华为',
  '深信服',
  'IP-guard',
  '长亭',
  '安恒',
  '天融信',
  '青藤云',
  '腾讯云',
  '文亭',
  '山石网科',
];

const PERIOD_LABELS: Record<SalesTargetPeriod, string> = {
  YEAR: '年度总目标',
  Q1: 'Q1 季度目标',
  Q2: 'Q2 季度目标',
  Q3: 'Q3 季度目标',
  Q4: 'Q4 季度目标',
  MONTH: '月目标',
};

const fmtWan = (v: number): string =>
  v.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 6 });

const fmtSubWan = (v: number): string =>
  Number.isInteger(v)
    ? v.toLocaleString('zh-CN')
    : v.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 6 });

export const SalesTargetBoardPage: React.FC = () => {
  const {
    user,
    hasPermission,
    visibleSalesTargets,
    getVisibleHubRows,
    visibleProjects,
    targetRatios,
    isFeatureEnabled,
    upsertSalesTarget,
    pushToast,
  } = useOAStore();

  const canManage = API_MODE !== 'remote' || hasPermission('kpi:manage');
  const { isMobile } = useViewport();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [targetViewMode, setTargetViewMode] = useState<'tree' | 'sandbox'>('tree');
  const [productLineConfigOpen, setProductLineConfigOpen] = useState(false);
  const [treeSummary, setTreeSummary] = useState<{
    totalTarget: number;
    totalActual: number;
    totalGap: number;
    completionPct: number;
  } | null>(null);
  const [month, setMonth] = useState(() => new Date().getMonth() + 1);
  const [period, setPeriod] = useState<SalesTargetPeriod>('YEAR');
  const [deptFilter, setDeptFilter] = useState('全部部门');
  const [keyword, setKeyword] = useState('');
  const [editing, setEditing] = useState<SalesTargetRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [brandChoices, setBrandChoices] = useState<string[]>(BRAND_CHOICES);
  const [newBrandName, setNewBrandName] = useState('安恒');
  const [coverageThreshold, setCoverageThreshold] = useState<number>(COVERAGE_ALERT_THRESHOLD);
  const [deletingTarget, setDeletingTarget] = useState<SalesTargetRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [localDeletedIds, setLocalDeletedIds] = useState<string[]>([]);
  const [revision,reload] = useState(0);
  const [fetchFailed,setFetchFailed] = useState(false);
  const [remoteSandbox, setRemoteSandbox] = useState<SalesTargetSandboxData | null>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  const [remoteRatios, setRemoteRatios] = useState<QuarterRatioConfig | null>(null);

  const activeRatios = remoteRatios ?? targetRatios;
  const salesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const contractEnabled = isFeatureEnabled('commerce.salesContract');

  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteRatios(null);
      return;
    }
    const ac = new AbortController();
    setRemoteRatios(null);
    getQuarterRatios(targetRatios, ac.signal, String(year))
      .then((res) => {
        if (!ac.signal.aborted && res.source === 'remote') setRemoteRatios(res.data);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [targetRatios, year, user?.id, revision]);

  useEffect(() => {
    setEditing(null);
    setTreeSummary(null);
    setDepartments([]);
    setRemoteSandbox(null);
    setDeptFilter('全部部门');
    setKeyword('');
  }, [year, user?.id]);

  useEffect(() => {
    const ac = new AbortController();
    listPublicVendorNames(BRAND_CHOICES, ac.signal).then((brands) => {
      if (!ac.signal.aborted && brands.length > 0) {
        setBrandChoices(brands);
        setNewBrandName((prev) => (brands.includes(prev) ? prev : brands[0]));
      }
    });
    getPublicKpiRules(ac.signal)
      .then((res) => {
        if (!ac.signal.aborted && res.data.coverageAlertMultiplier > 0) {
          setCoverageThreshold(res.data.coverageAlertMultiplier);
        }
      })
      .catch(() => {});
    return () => ac.abort();
  }, [user?.id]);

  const effectiveLocalTargets = useMemo(
    () => visibleSalesTargets.filter((t) => !localDeletedIds.includes(t.id)),
    [visibleSalesTargets, localDeletedIds]
  );

  const localSandbox = useMemo(
    () =>
      computeSalesTargetSandbox(
        { year, period, month, dept: deptFilter, keyword },
        {
          salesTargets: effectiveLocalTargets,
          salesContracts,
          projects: visibleProjects,
          quarterRatios: activeRatios,
          contractModuleEnabled: contractEnabled,
          coverageThreshold,
        }
      ),
    [
      year,
      period,
      month,
      deptFilter,
      keyword,
      effectiveLocalTargets,
      salesContracts,
      visibleProjects,
      activeRatios,
      contractEnabled,
      coverageThreshold,
    ]
  );

  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteSandbox(null);
      return;
    }
    setFetchFailed(false);
    const ac = new AbortController();
    getSalesTargetSandbox(
      { year, period, month, dept: deptFilter, keyword },
      {
        salesTargets: effectiveLocalTargets,
        salesContracts,
        projects: visibleProjects,
        quarterRatios: activeRatios,
        contractModuleEnabled: contractEnabled,
        coverageThreshold,
      },
      ac.signal
    )
      .then((res) => {
        if (ac.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteSandbox(res.data);
          if (deptFilter === '全部部门') setDepartments(res.data.deptOptions);
        } else setFetchFailed(true);
      })
      .catch(() => { if (!ac.signal.aborted) setFetchFailed(true); });
    return () => ac.abort();
  }, [
    revision,
    year,
    user?.id,
    period,
    month,
    deptFilter,
    keyword,
    visibleSalesTargets,
    salesContracts,
    visibleProjects,
    activeRatios,
    contractEnabled,
  ]);

  const sandbox = remoteSandbox ?? localSandbox;
  const { rows: enrichedRows, summary, deptOptions, periodFactor } = sandbox;

  const targetCompareOption: EChartsOption = useMemo(() => {
    const names = enrichedRows.map((r) => r.record.owner);
    const plottedCovs = enrichedRows.map((r) =>
      r.mustWinCoverage === null ? null : Math.min(6, r.mustWinCoverage)
    );
    const maxCov = Math.max(
      2.5,
      ...plottedCovs.filter((v): v is number => v !== null)
    );
    const covStep = maxCov <= 3 ? 1 : 2;
    const covAxisMax = Math.ceil((maxCov + 0.8) / covStep) * covStep;

    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v, name) =>
          name === '必签缺口覆盖倍数'
            ? `${Number(v).toFixed(2)}x`
            : `¥${fmtSubWan(Number(v))}万`,
      }),
      legend: {
        bottom: 0,
        type: isMobile ? 'scroll' : 'plain',
        itemGap: isMobile ? 10 : 18,
        textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: isMobile
        ? { left: 4, right: 6, top: 28, bottom: 38, containLabel: true }
        : { left: 12, right: 24, top: 32, bottom: 34, containLabel: true },
      xAxis: {
        type: 'category',
        data: names,
        axisLine: { show: false },
        axisLabel: {
          interval: 0,
          rotate: isMobile && names.length > 4 ? 24 : 0,
          fontSize: isMobile ? 10.5 : 11.5,
          color: OA_CHART_COLORS.muted,
        },
      },
      yAxis: [
        {
          type: 'value',
          axisLabel: { formatter: '{value}万', fontSize: isMobile ? 10 : 11, color: OA_CHART_COLORS.muted },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          min: 0,
          max: covAxisMax,
          interval: covStep,
          axisLabel: { formatter: '{value}x', fontSize: isMobile ? 9.5 : 10.5, color: OA_CHART_COLORS.muted },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '本期目标',
          type: 'bar',
          barMaxWidth: 20,
          barGap: '18%',
          data: enrichedRows.map((r) => r.totalTargetWan),
          itemStyle: { color: '#DCE6F9', borderRadius: [7, 7, 2, 2] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '已签约',
          type: 'bar',
          barMaxWidth: 20,
          data: enrichedRows.map((r) => r.signedWan),
          itemStyle: { color: vGradient('#0F8A5F', '#2DB887'), borderRadius: [7, 7, 2, 2] },
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(15,138,95,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '必签商机',
          type: 'bar',
          barMaxWidth: 20,
          data: enrichedRows.map((r) => r.mustWinWan),
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [7, 7, 2, 2] },
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 14, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '必签缺口覆盖倍数',
          type: 'line',
          yAxisIndex: 1,
          z: 10,
          smooth: 0.32,
          connectNulls: false,
          showSymbol: true,
          symbol: 'circle',
          symbolSize: 8,
          data: plottedCovs,
          lineStyle: glowLineStyle('#D97706', 2.5),
          itemStyle: { color: '#D97706', borderColor: '#FFFFFF', borderWidth: 2, shadowBlur: 7, shadowColor: 'rgba(217,119,6,0.45)' },
          emphasis: { focus: 'series', scale: 1.2 },
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            lineStyle: { color: '#DC2626', type: 'dashed', width: 1.2 },
            label: {
              position: 'insideStartTop',
              distance: [8, 4],
              formatter: `${coverageThreshold}x 预警线`,
              fontSize: 10.5,
              fontWeight: 600,
              color: '#DC2626',
              backgroundColor: '#FFF1F2',
              borderColor: '#FECDD3',
              borderWidth: 1,
              borderRadius: 99,
              padding: [2, 7],
            },
            data: [{ yAxis: coverageThreshold }],
          },
        },
      ],
    };
  }, [enrichedRows, isMobile, coverageThreshold]);

  if (API_MODE === 'remote' && (fetchFailed || !remoteSandbox)) {
    return (
      <PageShell>
        {fetchFailed ? (
          <div
            role="status"
            className="mx-3 my-6 rounded-xl border border-[#E2E8F0] bg-white px-5 py-10 text-center sm:mx-4 lg:mx-6"
          >
            <div className="text-sm font-semibold text-slate-800">销售目标加载失败</div>
            <div className="mt-1 text-xs text-slate-400">请稍后重试刷新数据</div>
            <button
              type="button"
              className="oa-btn-brand mt-4 h-8 text-xs active:scale-[0.98]"
              onClick={() => reload((n) => n + 1)}
            >
              重新加载
            </button>
          </div>
        ) : (
          <PageSkeleton variant="dashboard" />
        )}
      </PageShell>
    );
  }

  const handleSave = async () => {
    if (!editing || saving) return;
    if (!editing.owner.trim()) {
      pushToast('请填写销售人员姓名', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await upsertSalesTargetApi(editing);
      if (API_MODE === 'remote') {
        if (res.source !== 'remote') {
          pushToast('保存未确认，请刷新核对后重试', 'warning');
          return;
        }
        reload(n => n + 1);
        pushToast('销售目标已保存', 'success');
      } else upsertSalesTarget(res.data);
      setEditing(null);
    } catch {
      pushToast('目标保存失败，请重试', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTarget = async () => {
    if (!deletingTarget || deletingBusy) return;
    setDeletingBusy(true);
    try {
      const res = await deleteSalesTargetApi(deletingTarget.id);
      if (API_MODE === 'remote') {
        if (res.source !== 'remote') {
          pushToast(res.fallbackReason?.includes('403') ? '无权删除该目标' : '删除失败，请重试', 'error');
          return;
        }
        reload((n) => n + 1);
      } else {
        setLocalDeletedIds((prev) => [...prev, deletingTarget.id]);
      }
      pushToast(`已删除 ${deletingTarget.owner} 的 ${deletingTarget.year} 年度目标`, 'success');
      setDeletingTarget(null);
    } catch {
      pushToast('删除失败，请重试', 'error');
    } finally {
      setDeletingBusy(false);
    }
  };

  const openCreateModal = () => {
    setEditing({
      id: `st-${Date.now()}`,
      owner: '',
      dept: '',
      leader: '',
      year,
      productTargetWan: 0,
      renewTargetWan: 0,
      strategicTargetWan: 0,
      brandTargets: [],
    });
  };


  const isTreeMode = targetViewMode === 'tree';
  const bandTargetWan = isTreeMode && treeSummary ? treeSummary.totalTarget : summary.totalTargetWan;
  const bandSignedWan = isTreeMode && treeSummary ? treeSummary.totalActual : summary.totalSignedWan;
  const bandAchievePct = isTreeMode && treeSummary ? treeSummary.completionPct : summary.achievePct;
  const bandGapWan = isTreeMode && treeSummary ? Math.max(0, -treeSummary.totalGap) : summary.totalGapWan;

  const resetFilters = () => { setKeyword(''); setDeptFilter('全部部门'); };
  const hasFilters = deptFilter !== '全部部门' || !!keyword.trim();

  return (
    <PageShell>
      {/* 四联目标倒推沙盘：总目标 / 已签约 / 待冲刺缺口 / 必签缺口覆盖 */}
      <MetricBand
        cols={4}
        className="max-sm:px-3 max-sm:py-2.5 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
      >
        <MetricTile
          label={
            isTreeMode
              ? `${year} 年多级产品线目标`
              : year + ' 年 ' + (period === 'MONTH' ? month + ' 月目标' : PERIOD_LABELS[period])
          }
          value={`¥${bandTargetWan.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
          unit="万"
          subLabel={isTreeMode ? undefined : '含新签与续费目标'}
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="已签约实绩"
          value={`¥${bandSignedWan.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
          unit="万"
          subLabel={`目标达成 ${bandAchievePct.toFixed(1)}%`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={bandAchievePct}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="目标缺口"
          value={`¥${bandGapWan.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
          unit="万"
          subLabel={bandGapWan > 0 ? undefined : '已完成目标'}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone={bandGapWan > 0 ? 'amber' : 'emerald'}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="必签覆盖"
          value={
            summary.mustWinCoverage === null
              ? '已达标'
              : `${summary.mustWinCoverage.toFixed(2)}x`
          }
          badge={
            summary.mustWinCoverage !== null && summary.isCoverageAlert
              ? `低于 ${coverageThreshold}x`
              : undefined
          }
          badgeTone="rose"
          subLabel={
            summary.mustWinCoverage === null
              ? `在途总商机 ¥${fmtWan(summary.totalPipelineWan)}万`
              : summary.alertOwnerCount > 0
              ? `必签 ¥${fmtWan(summary.totalMustWinWan)}万 · ${summary.alertOwnerCount} 人预警`
              : `必签 ¥${fmtWan(summary.totalMustWinWan)}万 · 在途 ¥${fmtWan(summary.totalPipelineWan)}万`
          }
          icon={
            summary.isCoverageAlert ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )
          }
          tone={summary.isCoverageAlert ? 'rose' : 'emerald'}
          highlight={summary.isCoverageAlert}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
      </MetricBand>

      {/* 单行/移动双行筛选与操作工具条 */}
      <FilterToolbar className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-2.5">
        <div className="flex min-w-0 items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
          <SegmentedTabs
            layoutId="sales-target-view-mode"
            value={targetViewMode}
            onChange={(v) => setTargetViewMode(v as 'tree' | 'sandbox')}
            className="shrink-0 flex-nowrap"
            options={[
              { value: 'tree', label: '多级产品线差距表' },
              { value: 'sandbox', label: '覆盖率沙盘' },
            ]}
          />
          <select aria-label="目标年度" className="oa-input h-8 w-auto shrink-0 py-1 text-xs"
            value={year} onChange={(e) => { setTreeSummary(null); setYear(Number(e.target.value)); }}>
            {[currentYear + 1, currentYear, currentYear - 1].map(y => <option key={y} value={y}>{y} 年</option>)}
          </select>
          {targetViewMode === 'sandbox' && (
            <SegmentedTabs
              layoutId="sales-target-period"
              value={period}
              onChange={(v) => setPeriod(v as SalesTargetPeriod)}
              className="shrink-0 flex-nowrap [&>button]:px-2 sm:[&>button]:px-2.5"
              options={[
                { value: 'YEAR', label: '全年' },
                {
                  value: 'Q1',
                  label: isMobile || (API_MODE === 'remote' && !remoteRatios) ? 'Q1' : `Q1 (${activeRatios.q1}%)`,
                },
                {
                  value: 'Q2',
                  label: isMobile || (API_MODE === 'remote' && !remoteRatios) ? 'Q2' : `Q2 (${activeRatios.q2}%)`,
                },
                {
                  value: 'Q3',
                  label: isMobile || (API_MODE === 'remote' && !remoteRatios) ? 'Q3' : `Q3 (${activeRatios.q3}%)`,
                },
                {
                  value: 'Q4',
                  label: isMobile || (API_MODE === 'remote' && !remoteRatios) ? 'Q4' : `Q4 (${activeRatios.q4}%)`,
                },
                { value: 'MONTH', label: '月度' },
              ]}
            />
          )}

          {targetViewMode === 'sandbox' && period === 'MONTH' && (
            <select aria-label="目标月份" className="oa-input h-8 w-auto shrink-0 py-1 text-xs"
              value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>{i + 1} 月</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center gap-2">
          {targetViewMode === 'sandbox' && (
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索销售或部门"
              widthClass="w-full md:w-44"
              className="min-w-0 flex-1 md:flex-none"
            />
          )}
          <select
            aria-label="筛选部门"
            value={deptFilter}
            onChange={(e) => { setTreeSummary(null); setDeptFilter(e.target.value); }}
            className="oa-input h-8 max-w-[104px] w-auto shrink-0 py-1 text-xs sm:max-w-[180px]"
          >
            {(departments.length ? departments : deptOptions).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          {targetViewMode === 'tree' && canManage && (
            <button
              type="button"
              onClick={() => setProductLineConfigOpen(true)}
              className="oa-btn-brand h-8 shrink-0 whitespace-nowrap px-3 text-xs"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>自定义产品线</span>
            </button>
          )}
          {targetViewMode === 'sandbox' && canManage && <button type="button" onClick={openCreateModal} className="oa-btn-brand h-8 shrink-0 whitespace-nowrap px-3 sm:px-3.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            <span>新增</span>
            <span className="hidden sm:inline -ml-1">目标</span>
          </button>}
        </div>
      </FilterToolbar>

      {/* 多级产品线差距表视图 */}
      {targetViewMode === 'tree' && (
        <div className="pb-6">
          <CustomTargetTreePanel
            key={`${year}:${deptFilter}`}
            year={year}
            deptFilter={deptFilter}
            canManage={canManage}
            configModalOpen={productLineConfigOpen}
            onCloseConfigModal={() => setProductLineConfigOpen(false)}
            onSummaryChange={setTreeSummary}
          />
        </div>
      )}

      {/* 目标、实绩与必签商机覆盖倍数对照图 */}
      {targetViewMode === 'sandbox' && enrichedRows.length > 0 && (
        <div className="px-3 pt-3 sm:px-4 lg:px-6">
          <SurfaceCard
            title="个人目标与商机覆盖"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
          >
            <EChart option={targetCompareOption} height={isMobile ? 236 : 224} dotGrid />
          </SurfaceCard>
        </div>
      )}

      {/* 销售目标拆解与覆盖倍数主表（手机端精工卡片流 / 平板优先列 / 桌面全列） */}
      {targetViewMode === 'sandbox' && (
      <DataTableCard className="max-sm:mx-3">
        {/* 手机端商业卡片流 (<768px) */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {enrichedRows.length === 0 ? (
            <div role="status" className="py-12 text-center text-xs text-slate-500">
              <p>暂无匹配的销售目标记录</p>
              {hasFilters && <button type="button" className="oa-btn-ghost mt-3 h-9" onClick={resetFilters}>清空筛选</button>}
            </div>
          ) : (
            enrichedRows.map((row) => (
              <div key={row.record.id} className="space-y-2.5 px-3.5 py-3.5">
                {/* 顶行：头像姓名 + 部门 + 覆盖倍数徽标 + 拆解按钮 */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <AvatarChip name={row.record.owner} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-bold text-slate-900">
                          {row.record.owner}
                        </span>
                        {row.mustWinCoverage === null ? (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F] ring-1 ring-emerald-200">
                            达标
                          </span>
                        ) : (
                          <span
                            className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ring-1 ring-inset ${
                              row.isCoverageAlert
                                ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                                : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                            }`}
                          >
                            {row.isCoverageAlert && <AlertTriangle className="h-2.5 w-2.5" />}
                            {row.mustWinCoverage.toFixed(2)}x
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">{row.record.dept}</div>
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <ActionPill
                        className="min-h-[34px] shrink-0 whitespace-nowrap"
                        onClick={() =>
                          setEditing({
                            ...row.record,
                            brandTargets: row.record.brandTargets.map((b) => ({ ...b })),
                          })
                        }
                      >
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <Edit3 className="h-3 w-3 shrink-0" />
                          <span>拆解</span>
                        </span>
                      </ActionPill>
                      <button
                        type="button"
                        aria-label={`删除 ${row.record.owner} 的目标`}
                        onClick={() => setDeletingTarget(row.record)}
                        className="flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 text-[#DC2626] transition hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* 中区：三格核心数据微条（单层细分割线，零卡片套卡片） */}
                <div className="grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2.5 tabular-nums">
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400">本期目标</div>
                    <div className="mt-0.5 truncate text-[12.5px] font-bold text-slate-900">
                      ¥{fmtWan(row.totalTargetWan)}万
                    </div>
                    <div className="truncate text-[10px] text-slate-400">
                      新 {fmtSubWan(row.productTargetWan)} / 续 {fmtSubWan(row.renewTargetWan)}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400">已签约</div>
                    <div className="mt-0.5 truncate text-[12.5px] font-bold text-[#0F8A5F]">
                      ¥{fmtWan(row.signedWan)}万
                    </div>
                    <div className="truncate text-[10px] text-slate-400">
                      必签 ¥{fmtWan(row.mustWinWan)}万
                    </div>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-[10px] text-slate-400">待冲刺缺口</div>
                    <div
                      className={`mt-0.5 truncate text-[12.5px] font-bold ${
                        row.gapWan > 0 ? 'text-[#D97706]' : 'text-[#0F8A5F]'
                      }`}
                    >
                      {row.gapWan > 0 ? `-¥${fmtWan(row.gapWan)}万` : '已达标'}
                    </div>
                    <div className="truncate text-[10px] text-slate-400">
                      在途 ¥{fmtWan(row.pipelineWan)}万
                    </div>
                  </div>
                </div>

                {/* 进度行 */}
                <div className="flex items-center gap-2.5">
                  <ProgressBar
                    value={Math.min(100, row.achievePct)}
                    showLabel={false}
                    widthClass="flex-1"
                    tone={row.achievePct >= 100 ? 'emerald' : row.achievePct >= 75 ? 'brand' : 'amber'}
                  />
                  <span className="shrink-0 text-xs font-bold tabular-nums text-slate-800">
                    {row.achievePct.toFixed(1)}%
                  </span>
                </div>

                {/* 品牌拆解微标 */}
                {row.record.brandTargets.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {row.record.brandTargets.map((bt) => (
                      <span
                        key={bt.brand}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] tabular-nums ring-1 ring-inset ${
                          bt.isStrategic
                            ? 'bg-white font-semibold text-[#1D46B8] ring-[#C7D8FE]'
                            : 'bg-[#F8FAFC] text-slate-600 ring-[#E2E8F0]'
                        }`}
                      >
                        <VendorLogo brand={bt.brand} size="xs" />
                        <span>{bt.brand}</span>
                        <span className="font-mono">{fmtSubWan(bt.targetWan * periodFactor)}万</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
          {enrichedRows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F6F8FB] px-3.5 py-2.5 text-[11.5px] font-semibold tabular-nums text-slate-800">
              <span>合计 {enrichedRows.length} 人 · 达成 {summary.achievePct.toFixed(1)}%</span>
              <span className="text-[#0F8A5F]">
                签约 ¥{fmtWan(summary.totalSignedWan)}万 / 目标 ¥{fmtWan(summary.totalTargetWan)}万
              </span>
            </div>
          )}
        </div>

        {/* 平板与桌面端表格 (>=768px) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="oa-table w-full lg:min-w-[720px] xl:min-w-[880px] text-xs">
            <thead>
              <tr>
                <th className="whitespace-nowrap pl-3 pr-2 py-2.5 lg:pl-4">销售人员 / 部门</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right lg:px-2.5">本期目标</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right lg:px-2.5">已签约</th>
                <th className="hidden whitespace-nowrap px-2.5 py-2.5 text-right lg:table-cell">待冲刺缺口</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right lg:px-2.5">必签 / 覆盖</th>
                <th className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell">品牌目标拆解</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right lg:px-2.5">达成率</th>
                <th className="whitespace-nowrap pl-1.5 pr-3 py-2.5 text-right lg:pl-2 lg:pr-4">操作</th>
              </tr>
            </thead>
            <tbody>
              {enrichedRows.length === 0 ? (
                <TableEmptyState colSpan={8} title="暂无匹配的销售目标记录" onReset={hasFilters ? resetFilters : undefined} />
              ) : (
                enrichedRows.map((row) => (
                  <tr key={row.record.id} className="oa-row">
                    <td className="whitespace-nowrap pl-3 pr-2 py-3 lg:pl-4">
                      <AvatarChip name={row.record.owner} showName size="sm" />
                      <div className="mt-0.5 max-w-[116px] truncate text-[10.5px] text-slate-400 lg:max-w-none">{row.record.dept}</div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right font-bold tabular-nums text-slate-900 lg:px-2.5">
                      ¥{fmtWan(row.totalTargetWan)}万
                      <div className="text-[10px] font-normal text-slate-400">
                        新 {fmtSubWan(row.productTargetWan)} / 续 {fmtSubWan(row.renewTargetWan)}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right font-bold tabular-nums text-[#0F8A5F] lg:px-2.5">
                      <div>¥{fmtWan(row.signedWan)}万</div>
                      <div className={`mt-0.5 text-[10px] font-medium lg:hidden ${row.gapWan > 0 ? 'text-[#D97706]' : 'text-slate-400'}`}>
                        {row.gapWan > 0 ? `缺 ¥${fmtWan(row.gapWan)}万` : '已达标'}
                      </div>
                    </td>
                    <td className="hidden whitespace-nowrap px-2.5 py-3 text-right font-bold tabular-nums lg:table-cell">
                      <span className={row.gapWan > 0 ? 'text-[#D97706]' : 'text-[#0F8A5F]'}>
                        {row.gapWan > 0 ? `-¥${fmtWan(row.gapWan)}万` : '已达标'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums lg:px-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <span className="font-semibold text-slate-800">
                          ¥{fmtWan(row.mustWinWan)}万
                        </span>
                        {row.mustWinCoverage === null ? (
                          <span className="inline-flex rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F] ring-1 ring-emerald-200">
                            达标
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${
                              row.isCoverageAlert
                                ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                                : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                            }`}
                          >
                            {row.isCoverageAlert && <AlertTriangle className="h-2.5 w-2.5" />}
                            {row.mustWinCoverage.toFixed(2)}x
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        在途 ¥{fmtWan(row.pipelineWan)}万
                      </div>
                    </td>
                    <td className="hidden px-2.5 py-3 xl:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {row.record.brandTargets.map((bt) => (
                          <span
                            key={bt.brand}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] tabular-nums ring-1 ring-inset ${
                              bt.isStrategic
                                ? 'bg-white font-semibold text-[#1D46B8] ring-[#C7D8FE]'
                                : 'bg-[#F8FAFC] text-slate-600 ring-[#E2E8F0]'
                            }`}
                          >
                            <VendorLogo brand={bt.brand} size="xs" />
                            <span>{bt.brand}</span>
                            <span className="font-mono">
                              {fmtSubWan(bt.targetWan * periodFactor)}万
                            </span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right lg:px-2.5">
                      <div className="inline-flex items-center justify-end gap-2">
                        <ProgressBar
                          value={Math.min(100, row.achievePct)}
                          showLabel={false}
                          widthClass="w-10 lg:w-14"
                          tone={row.achievePct >= 100 ? 'emerald' : row.achievePct >= 75 ? 'brand' : 'amber'}
                        />
                        <span
                          className={`w-12 text-right font-semibold tabular-nums ${
                            row.achievePct >= 100
                              ? 'text-[#0F8A5F]'
                              : row.achievePct >= 75
                              ? 'text-[#2356D8]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {row.achievePct.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap pl-1.5 pr-3 py-3 text-right lg:pl-2 lg:pr-4">
                      {canManage && (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <ActionPill
                            className="whitespace-nowrap"
                            onClick={() =>
                              setEditing({
                                ...row.record,
                                brandTargets: row.record.brandTargets.map((b) => ({ ...b })),
                              })
                            }
                          >
                            <span className="inline-flex items-center gap-1 whitespace-nowrap">
                              <Edit3 className="h-3 w-3 shrink-0" />
                              <span>拆解</span>
                            </span>
                          </ActionPill>
                          <button
                            type="button"
                            aria-label={`删除${row.record.owner}的目标`}
                              title="删除目标"
                            onClick={() => setDeletingTarget(row.record)}
                            className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {enrichedRows.length > 0 && (
              <tfoot>
                <tr className="border-t border-[#DCE3EE] bg-[#F6F8FB] font-bold text-slate-900">
                  <td className="pl-3 pr-2 py-2.5 lg:pl-4">合计（{enrichedRows.length} 人）</td>
                  <td className="px-2 py-2.5 text-right tabular-nums lg:px-2.5">
                    ¥{fmtWan(summary.totalTargetWan)}万
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-[#0F8A5F] lg:px-2.5">
                    ¥{fmtWan(summary.totalSignedWan)}万
                  </td>
                  <td className="hidden px-2.5 py-2.5 text-right tabular-nums text-[#D97706] lg:table-cell">
                    {summary.totalGapWan > 0 ? `-¥${fmtWan(summary.totalGapWan)}万` : '已达标'}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums lg:px-2.5">
                    <span className={summary.isCoverageAlert ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}>
                      ¥{fmtWan(summary.totalMustWinWan)}万 ·{' '}
                      {summary.mustWinCoverage === null
                        ? '达标'
                        : `${summary.mustWinCoverage.toFixed(2)}x`}
                    </span>
                  </td>
                  <td className="hidden px-2.5 py-2.5 text-slate-400 font-normal xl:table-cell">
                    在途总商机 ¥{fmtWan(summary.totalPipelineWan)}万
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-[#2356D8] lg:px-2.5">
                    {summary.achievePct.toFixed(1)}%
                  </td>
                  <td className="pl-1.5 pr-3 py-2.5 lg:pl-2 lg:pr-4" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <TableFooter total={enrichedRows.length} />
      </DataTableCard>
      )}

      {/* 目标与品牌拆解编辑弹窗 */}
      <Modal
        open={Boolean(editing)}
        onClose={() => !saving && setEditing(null)}
        title={editing?.owner ? `目标拆解 · ${editing.owner}` : '新增销售目标'}
        icon={<Target className="h-4 w-4" />}
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditing(null)}
              className="oa-btn-ghost text-xs active:scale-[0.98]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="oa-btn-brand text-xs active:scale-[0.98] disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? '保存中...' : '保存配置'}
            </button>
          </>
        }
      >
        {editing && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">销售姓名</label>
                <input
                  aria-label="销售姓名"
                  value={editing.owner} readOnly={Boolean(editing.ownerId)}
                  onChange={(e) => setEditing({ ...editing, owner: e.target.value })}
                  className="oa-input h-9 sm:h-8"
                  placeholder="请输入姓名"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">所属部门</label>
                <input
                  aria-label="所属部门"
                  value={editing.dept}
                  readOnly={API_MODE === 'remote'}
                  onChange={(e) => setEditing({ ...editing, dept: e.target.value })}
                  placeholder="按销售人员所属部门确定"
                  className="oa-input h-9 sm:h-8"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">年度新签目标（万）</label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="减少年度新签目标"
                    onClick={() =>
                      setEditing({ ...editing, productTargetWan: Math.max(0, editing.productTargetWan - 50) })
                    }
                    className="oa-btn-ghost flex h-9 w-9 shrink-0 items-center justify-center !p-0 sm:hidden"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="number"
                    min={0} step={0.000001}
                    aria-label="年度新签目标（万）"
                    value={editing.productTargetWan}
                    onChange={(e) =>
                      setEditing({ ...editing, productTargetWan: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="oa-input h-9 flex-1 text-right tabular-nums sm:h-8"
                  />
                  <button
                    type="button"
                    aria-label="增加年度新签目标"
                    onClick={() =>
                      setEditing({ ...editing, productTargetWan: editing.productTargetWan + 50 })
                    }
                    className="oa-btn-ghost flex h-9 w-9 shrink-0 items-center justify-center !p-0 sm:hidden"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">年度续费目标（万）</label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="减少年度续费目标"
                    onClick={() =>
                      setEditing({ ...editing, renewTargetWan: Math.max(0, editing.renewTargetWan - 20) })
                    }
                    className="oa-btn-ghost flex h-9 w-9 shrink-0 items-center justify-center !p-0 sm:hidden"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="number"
                    min={0} step={0.000001}
                    aria-label="年度续费目标（万）"
                    value={editing.renewTargetWan}
                    onChange={(e) =>
                      setEditing({ ...editing, renewTargetWan: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="oa-input h-9 flex-1 text-right tabular-nums sm:h-8"
                  />
                  <button
                    type="button"
                    aria-label="增加年度续费目标"
                    onClick={() =>
                      setEditing({ ...editing, renewTargetWan: editing.renewTargetWan + 20 })
                    }
                    className="oa-btn-ghost flex h-9 w-9 shrink-0 items-center justify-center !p-0 sm:hidden"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* 单层原厂品牌目标拆解表（去嵌套盒） */}
            {(() => {
              const brandSum = editing.brandTargets.reduce((s, b) => s + b.targetWan, 0);
              const strategicSum = editing.brandTargets
                .filter((b) => b.isStrategic)
                .reduce((s, b) => s + b.targetWan, 0);
              const totalAnnual = editing.productTargetWan + editing.renewTargetWan;
              const assignPct = totalAnnual > 0 ? Math.min(100, Math.round((brandSum / totalAnnual) * 100)) : 0;
              return (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                  <div className="border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
                      <span>原厂品牌目标拆解（万元）</span>
                      <span className="font-mono text-[11px] tabular-nums text-[#2356D8]">
                        已拆解 {fmtSubWan(brandSum)} 万 · 战略线 {fmtSubWan(strategicSum)} 万
                      </span>
                    </div>
                    {totalAnnual > 0 && (
                      <div className="mt-2 flex items-center gap-2 text-[10.5px] tabular-nums text-slate-400">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              brandSum >= totalAnnual ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                            }`}
                            style={{ width: `${assignPct}%` }}
                          />
                        </div>
                        <span>
                          占总目标 {assignPct}%
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="divide-y divide-[#EDF2F7]">
                    {editing.brandTargets.length === 0 ? (
                      <div className="px-3.5 py-5 text-center text-[11px] text-slate-400">
                        暂未添加品牌
                      </div>
                    ) : (
                      editing.brandTargets.map((bt, idx) => (
                        <div
                          key={`${bt.brand}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 sm:flex-nowrap sm:py-2"
                        >
                          <div className="flex items-center gap-2.5">
                            <VendorLogo brand={bt.brand} size="xs" showName />
                            <label className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-500">
                              <input
                                type="checkbox"
                                checked={bt.isStrategic}
                                onChange={(e) => {
                                  const next = [...editing.brandTargets];
                                  next[idx] = { ...next[idx], isStrategic: e.target.checked };
                                  setEditing({ ...editing, brandTargets: next });
                                }}
                              />
                              战略线
                            </label>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              step={0.000001}
                              aria-label={`${bt.brand}目标（万）`}
                          value={bt.targetWan}
                              onChange={(e) => {
                                const next = [...editing.brandTargets];
                                next[idx] = {
                                  ...next[idx],
                                  targetWan: Math.max(0, Number(e.target.value) || 0),
                                };
                                setEditing({ ...editing, brandTargets: next });
                              }}
                              className="oa-input h-8 w-24 py-0 text-right tabular-nums sm:h-7"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setEditing({
                                  ...editing,
                                  brandTargets: editing.brandTargets.filter((_, i) => i !== idx),
                                })
                              }
                              className="min-h-[32px] rounded px-2 py-0.5 text-[11px] text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] sm:min-h-0 sm:px-1.5"
                            >
                              移除
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="flex items-center gap-2 border-t border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5">
                    <select
                      aria-label="选择原厂品牌"
                  value={newBrandName}
                      onChange={(e) => setNewBrandName(e.target.value)}
                      className="oa-input h-9 flex-1 bg-white py-0 text-xs sm:h-7"
                    >
                      {brandChoices.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (editing.brandTargets.some((b) => b.brand === newBrandName)) {
                          pushToast(`品牌「${newBrandName}」已存在`, 'warning');
                          return;
                        }
                        setEditing({
                          ...editing,
                          brandTargets: [
                            ...editing.brandTargets,
                            { brand: newBrandName, targetWan: 100, isStrategic: false },
                          ],
                        });
                      }}
                      className="oa-btn-ghost h-9 shrink-0 bg-white px-3 text-[11px] active:scale-[0.98] sm:h-7 sm:px-2.5"
                    >
                      <Plus className="h-3.5 w-3.5" />添加品牌
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* 删除销售目标确认弹窗 */}
      <Modal
        open={Boolean(deletingTarget)}
        onClose={() => !deletingBusy && setDeletingTarget(null)}
        title="确认删除销售目标"
        icon={<Trash2 className="h-4 w-4" />}
        maxWidthClass="max-w-sm"
        footer={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => setDeletingTarget(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => void handleDeleteTarget()}
              className="rounded-lg bg-[#DC2626] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
            >
              {deletingBusy ? '删除中...' : '确认删除'}
            </button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          确定删除 <strong className="text-slate-900">{deletingTarget?.owner}</strong> 的{' '}
          <strong className="text-slate-900">{deletingTarget?.year} 年</strong>业绩目标及品牌拆解记录？
        </p>
      </Modal>
    </PageShell>
  );
};
