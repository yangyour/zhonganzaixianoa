import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Inbox,
  Pause,
  Play,
  RotateCcw,
  SearchX,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { Drawer, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { maskAmount } from '@/components/common/PermissionGuard';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SlaBadge } from '@/components/common/VisualBadges';
import {
  DuoExportDocIcon,
  DuoOrbitRefreshIcon,
  DuoPrinterIcon,
} from '@/components/common/ArtisanIcons';
import { RingGauge } from '@/components/ui/DataVizKit';
import {
  AvatarChip,
  DataTableCard,
  EmptyState,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
  STRIPE_TONE_HEX,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { CodeChip, TableFooter } from '@/components/ui/TableKit';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useViewport } from '@/hooks/useViewport';
import {
  computeRealtimeProgress,
  getRealtimeProgress,
  type RealtimeProgressData,
  type RealtimeProgressRow,
} from '@/services/api/analyticsKpi.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { copyText } from '@/utils/copyText';
import { getNowDateTimeStr, getTodayStr } from '@/utils/date';
import { exportSafeCsv } from '@/utils/exportCsv';

import './RealtimeProgressReportPage.css';

const REMOTE = API_MODE === 'remote';
const SOURCE_PAGES = {
  project: { label: '前往项目管理', path: '/application/sales/projectManage' },
  contract: { label: '前往销售合同', path: '/application/commerce/contractsOverview' },
  delivery: { label: '前往项目交付', path: '/application/consign/projectDeliveryOverview' },
  channel: { label: '前往渠道档案', path: '/application/basics/channelManage' },
};
const EMPTY_REPORT: RealtimeProgressData = {
  rows: [], deptStats: [], syncedAt: '',
  stats: { avgProgress: 0, doneCount: 0, warnCount: 0, riskCount: 0, normalCount: 0 },
};

const MILESTONE_STEPS = ['立项启动', '方案/备货', '执行推进', '复核验收', '回款闭环'];

function computeDueBadge(dueDate: string, done: boolean) {
  if (done) return { tone: 'done', label: '已闭环' } as const;
  if (!dueDate) return null;
  const today = new Date(getTodayStr());
  const due = new Date(dueDate);
  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (Number.isNaN(diffDays) || diffDays > 7) return null;
  if (diffDays < 0) {
    return { tone: 'overdue', label: '已超时', value: `${Math.abs(diffDays)} 天` } as const;
  }
  if (diffDays === 0) return { tone: 'soon', label: '今日到期' } as const;
  return { tone: 'soon', label: '剩', value: `${diffDays} 天` } as const;
}

function getRowPresentation(row: RealtimeProgressRow) {
  const done = row.progress >= 100 || row.health === '已完成';
  const due = computeDueBadge(row.dueDate, done);
  const danger = due?.tone === 'overdue' || row.health === '风险预警';
  const status = done ? '已完成' : due?.tone === 'overdue' ? '已超时' : danger ? '高风险'
    : row.health === '临期关注' ? '待处理' : '进行中';
  const tone = done ? 'emerald' : danger ? 'rose' : row.health === '临期关注' ? 'amber' : 'brand';
  return { due, danger, status, tone } as const;
}

export const RealtimeProgressReportPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    visibleProjects,
    channels,
    getVisibleHubRows,
    canViewRecord,
    isFeatureEnabled,
    advanceRealtimeProgress,
    hasPermission,
    pushToast,
  } = useOAStore();

  const visibleDeliveries = getVisibleHubRows('projectDelivery');
  const visibleSalesContracts = getVisibleHubRows('salesContracts');
  const visibleChannels = useMemo(
    () => channels.filter((ch) => canViewRecord({ owner: ch.owner })),
    [canViewRecord, channels]
  );
  const canUnmaskAmount = hasPermission('field:unmaskAmount');
  const canExport = hasPermission('data:export');
  const { width, isMobile } = useViewport();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const searchRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const manualRefreshKey = useRef<string | null>(null);

  const [selectedCategory, setCategoryTab] = useState<'全部' | RealtimeProgressRow['category']>('全部');
  const categoryTab = !channelEnabled && selectedCategory === '渠道合作' ? '全部' : selectedCategory;
  const [healthFilter, setHealthFilter] = useState<'全部' | RealtimeProgressRow['health']>('全部');
  const [deptFilter, setDeptFilter] = useState<string>('全部');
  const [keyword, setKeyword] = useState('');
  const debouncedKw = useDebouncedValue(keyword, 180);
  const [liveMode, setLiveMode] = useState(true);
  const [pollTick, setPollTick] = useState(0);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [result, setResult] = useState<{ key: string; data?: RealtimeProgressData } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const query = useMemo(() => ({
    category: categoryTab, health: healthFilter, department: deptFilter, keyword: debouncedKw.trim(),
  }), [categoryTab, healthFilter, deptFilter, debouncedKw]);
  const requestKey = JSON.stringify([user?.id, user?.username, user?.personaId, channelEnabled, query]);
  const refresh = () => setPollTick((tick) => tick + 1);
  const requestRefresh = () => {
    if (REMOTE) manualRefreshKey.current = requestKey;
    else pushToast('已刷新进度');
    refresh();
  };

  useEffect(() => {
    if (!liveMode) return;
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('online', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
    };
  }, [liveMode]);

  const localProgress = useMemo(() => REMOTE ? null : computeRealtimeProgress({
    projects: visibleProjects,
    deliveries: visibleDeliveries,
    salesContracts: visibleSalesContracts,
    channels: visibleChannels,
    syncedAt: getNowDateTimeStr(),
    isFeatureEnabled,
  }), [visibleProjects, visibleDeliveries, visibleSalesContracts, visibleChannels, pollTick, isFeatureEnabled]);

  useEffect(() => {
    if (!REMOTE) return;
    const ac = new AbortController();
    const manual = manualRefreshKey.current === requestKey;
    manualRefreshKey.current = null;
    setRefreshing(true);
    getRealtimeProgress(query, { projects: [], deliveries: [], salesContracts: [], channels: [] }, ac.signal)
      .then((res) => {
        if (ac.signal.aborted) return;
        if (res.source !== 'remote') throw new Error();
        setResult({ key: requestKey, data: res.data });
        if (manual) pushToast('已刷新进度');
      })
      .catch(() => {
        if (ac.signal.aborted) return;
        setActiveRowId(null);
        setResult({ key: requestKey });
      })
      .finally(() => {
        if (!ac.signal.aborted) setRefreshing(false);
      });
    return () => ac.abort();
  }, [query, requestKey, pollTick, pushToast]);

  const current = result?.key === requestKey ? result : null;
  const pending = keyword.trim() !== query.keyword || (REMOTE && !current);
  const failed = REMOTE && !pending && current !== null && !current.data && !refreshing;
  const progressData = useMemo(() => {
    const report = localProgress ?? current?.data;
    if (!report || channelEnabled || !REMOTE) return report;

    // 渠道可见性由产品线、组织模式和套餐共同决定。仅当接口混入渠道事项时，
    // 按本页可见明细展示统计，保留没有事项明细的独立部门进度。
    const visible = report.rows.filter((row) => row.sourceType !== 'channel' && row.category !== '渠道合作');
    if (visible.length === report.rows.length) return report;
    const byDepartment = new Map<string, { count: number; sum: number }>();
    const stats = { ...EMPTY_REPORT.stats };
    let total = 0;
    for (const row of visible) {
      total += row.progress;
      const dept = byDepartment.get(row.department) ?? { count: 0, sum: 0 };
      dept.sum += row.progress;
      dept.count++;
      byDepartment.set(row.department, dept);
      if (row.health === '已完成') stats.doneCount++;
      else if (row.health === '临期关注') stats.warnCount++;
      else if (row.health === '风险预警') stats.riskCount++;
      else stats.normalCount++;
    }
    stats.avgProgress = visible.length ? Math.round(total / visible.length) : 0;
    const deptStats = report.deptStats.flatMap((item) => {
      const dept = byDepartment.get(item.department);
      if (!dept) return item.count === 0 ? [item] : [];
      return [{ ...item, count: dept.count, avgProgress: Math.round(dept.sum / dept.count) }];
    });
    return { ...report, rows: visible, stats, deptStats };
  }, [localProgress, current, channelEnabled]);
  const { rows, stats, deptStats, syncedAt } = progressData ?? EMPTY_REPORT;

  const activeRow = rows.find((row) => row.id === activeRowId);
  const activeInfo = activeRow && getRowPresentation(activeRow);
  const activeId = activeRow?.id;

  // 抽屉通过 portal 渲染，限制 Tab 在当前详情内循环，关闭后回到原事项。
  useEffect(() => {
    const dialog = closeRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!activeId || !dialog) return;
    const opener = openerRef.current;
    closeRef.current?.focus({ preventScroll: true });
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button:enabled'))
        .filter((button) => button.getClientRects().length);
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    dialog.addEventListener('keydown', keepFocus);
    return () => {
      dialog.removeEventListener('keydown', keepFocus);
      opener?.focus({ preventScroll: true });
    };
  }, [activeId]);

  useEffect(() => {
    if (activeRowId && !activeId) setActiveRowId(null);
  }, [activeRowId, activeId]);

  const filteredRows = useMemo(() => {
    // 后端还支持按阶段查询，避免在页面二次过滤掉有效的返回行。
    if (REMOTE) return rows;
    const kw = debouncedKw.trim().toLowerCase();
    return rows.filter((r) => {
      if (categoryTab !== '全部' && r.category !== categoryTab) return false;
      if (healthFilter !== '全部' && r.health !== healthFilter) return false;
      if (deptFilter !== '全部' && r.department !== deptFilter) return false;
      if (
        kw &&
        !r.title.toLowerCase().includes(kw) &&
        !r.code.toLowerCase().includes(kw) &&
        !r.owner.toLowerCase().includes(kw) &&
        !r.department.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, categoryTab, healthFilter, deptFilter, debouncedKw]);

  const categoryOptions = useMemo(() => {
    const opts: { value: string; label: string; count?: number }[] = [
      { value: '全部', label: '全部', count: categoryTab === '全部' && !pending && progressData ? rows.length : undefined },
      { value: '销售商机', label: '销售商机' },
    ];
    if (isFeatureEnabled('consign.pmpDelivery')) {
      opts.push({ value: '项目交付', label: '项目交付' });
    }
    if (isFeatureEnabled('commerce.salesContract')) {
      opts.push({ value: '合同回款', label: '合同回款' });
    }
    if (channelEnabled) {
      opts.push({ value: '渠道合作', label: '渠道合作' });
    }
    return opts;
  }, [isFeatureEnabled, channelEnabled, categoryTab, pending, progressData, rows.length]);

  const compactChart = width < 1190;
  const deptBarOption: EChartsOption = useMemo(() => {
    const depts = deptStats.map((d) => d.department);
    const values = deptStats.map((d) => d.avgProgress);
    return {
      tooltip: createRichAxisTooltip({ unit: '%', pointerType: 'shadow' }),
      grid: isMobile
        ? { left: 4, right: 8, top: 22, bottom: 28, containLabel: true }
        : { left: 10, right: 16, top: 24, bottom: 20, containLabel: true },
      xAxis: {
        type: 'category',
        data: depts,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          interval: 0,
          rotate: 0,
          fontSize: isMobile ? 10 : 11,
          lineHeight: 13,
          color: OA_CHART_COLORS.ink,
          margin: 10,
          formatter: (val: string) => {
            const clean = val.replace(/（.*?）/g, '');
            if (compactChart && clean.length > 4) {
              return `${clean.slice(0, 4)}\n${clean.length > 8 ? clean.slice(4, 7) + '…' : clean.slice(4)}`;
            }
            return clean.length > 7 ? `${clean.slice(0, 6)}…` : clean;
          },
        },
      },
      yAxis: {
        type: 'value',
        max: 100,
        axisLabel: { formatter: '{value}%', fontSize: isMobile ? 10 : 11 },
      },
      series: [
        {
          name: '平均完成进度',
          type: 'bar',
          barMaxWidth: isMobile ? 20 : 28,
          cursor: 'pointer',
          showBackground: true,
          backgroundStyle: { color: '#F1F5F9', borderRadius: [6, 6, 0, 0] },
          emphasis: {
            focus: 'self',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.3 } },
          data: values.map((v, i) => ({
            value: v,
            itemStyle: {
              borderRadius: [6, 6, 0, 0],
              color:
                deptFilter === '全部' || deptFilter === depts[i]
                  ? vGradient('#2356D8', '#5280F5')
                  : '#CBD5E1',
            },
          })),
          label: {
            show: true,
            position: 'top',
            distance: 6,
            formatter: '{c}%',
            fontSize: 11,
            fontWeight: 700,
            color: '#1D46B8',
          },
        },
      ],
    };
  }, [deptStats, deptFilter, isMobile, compactChart]);

  const healthDonutData = useMemo(
    () => [
      { name: '正常推进', value: stats.normalCount, color: OA_CHART_COLORS.cobalt },
      { name: '已完成', value: stats.doneCount, color: OA_CHART_COLORS.emerald },
      { name: '临期关注', value: stats.warnCount, color: OA_CHART_COLORS.amber },
      { name: '风险预警', value: stats.riskCount, color: OA_CHART_COLORS.crimson },
    ],
    [stats]
  );

  const deptEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const name = (params as { name?: string })?.name;
        if (name) setDeptFilter((prev) => (prev === name ? '全部' : name));
      },
    }),
    []
  );

  const hasChartFilters = healthFilter !== '全部' || deptFilter !== '全部';
  const hasFilters = categoryTab !== '全部' || hasChartFilters || !!keyword.trim();
  const busy = refreshing || pending;
  // 无事项明细时，接口仍可能返回来自工作计划或服务工单的部门进度。
  const departmentOnly = !rows.length && deptStats.some((dept) => dept.avgProgress > 0);
  const canPrint = !busy && (filteredRows.length > 0 || departmentOnly);
  const syncText = busy ? '更新中' : failed ? '更新失败' : syncedAt.slice(11) || '—';
  const changeCategory = (value: string) => setCategoryTab(value as typeof categoryTab);
  const toggleHealth = (value: string) =>
    setHealthFilter((prev) => prev === value ? '全部' : value as RealtimeProgressRow['health']);

  // 远程筛选会卸载原图表，焦点丢失时保留一个可直接撤销筛选的入口。
  useEffect(() => {
    if (document.activeElement === document.body) {
      filterRef.current?.querySelector('button')?.focus({ preventScroll: true });
    }
  }, [deptFilter, healthFilter]);

  const clearFilters = () => {
    setCategoryTab('全部');
    setHealthFilter('全部');
    setDeptFilter('全部');
    setKeyword('');
    searchRef.current?.querySelector('input')?.focus();
  };

  const codeButton = (code: string, showFull = false) => (
    <button
      type="button"
      aria-label={`复制编号 ${code}`}
      title={`复制 ${code}`}
      className="print-keep group/code inline-flex max-w-full items-center gap-1 rounded-md py-1 align-middle"
      onClick={async (event) => {
        event.stopPropagation();
        try {
          await copyText(code);
          pushToast('已复制编号');
        } catch {
          pushToast('复制失败，请手动复制编号', 'warning');
        }
      }}
    >
      {showFull ? (
        <span className="select-text break-all text-left font-mono text-xs text-slate-600">{code}</span>
      ) : (
        <CodeChip
          value={code}
          copyable={false}
          className="group-hover/code:border-[#C7D8FE] group-hover/code:text-[#2356D8]"
        />
      )}
      <Copy aria-hidden className="h-3 w-3 shrink-0 text-slate-400 group-hover/code:text-[#2356D8] print:hidden" />
    </button>
  );

  const advanceProgress = (row: RealtimeProgressRow, delta: number) => {
    if (REMOTE) return;
    advanceRealtimeProgress(row.sourceType, row.sourceId, delta);
    refresh();
  };

  const handleExport = () => {
    if (!canExport) {
      pushToast('当前账号无报表导出权限', 'warning');
      return;
    }
    exportSafeCsv(
      '实时经营进度报表',
      ['单据编号', '事项名称', '业务条线', '责任部门', '负责人', '当前阶段', '实时进度(%)', '涉及金额', '健康状态', '截止日期'],
      filteredRows.map((r) => [
        r.code,
        r.title,
        r.category,
        r.department,
        r.owner,
        r.stage,
        r.progress,
        canUnmaskAmount ? r.amount : '已脱敏',
        r.health,
        r.dueDate,
      ])
    );
    pushToast(`已导出 ${filteredRows.length} 条实时进度记录`, 'success');
  };

  const appliedFilters = (
    <>
      {deptFilter !== '全部' && (
        <button
          type="button"
          className="ax-filter-chip max-w-full"
          aria-label={`取消部门筛选 ${deptFilter}`}
          onClick={() => setDeptFilter('全部')}
        >
          <span className="truncate">{deptFilter}</span>
          <X className="h-3.5 w-3.5 shrink-0" />
        </button>
      )}
      {healthFilter !== '全部' && (
        <button
          type="button"
          className="ax-filter-chip"
          aria-label={`取消状态筛选 ${healthFilter}`}
          onClick={() => setHealthFilter('全部')}
        >
          {healthFilter}
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </>
  );

  const emptyState = (
    <EmptyState
      icon={hasFilters ? <SearchX className="h-5 w-5" /> : <Inbox className="h-5 w-5" />}
      title={hasFilters ? '当前筛选条件下暂无进度事项' : '暂无进度事项'}
      action={hasFilters && !hasChartFilters && (
        <button className="oa-btn-ghost h-9" type="button" onClick={clearFilters}>
          <RotateCcw className="h-3.5 w-3.5" />
          清空筛选
        </button>
      )}
    />
  );

  const departmentChart = (
    <SurfaceCard
      title="部门平均进度"
      icon={<Activity className="h-3.5 w-3.5" />}
      tone="brand"
      extra={deptStats.length > 0 && (
        <select
          className="oa-input no-print h-8 w-auto max-w-[124px] truncate py-0 pl-2 text-xs"
          aria-label="按部门筛选"
          value={deptFilter}
          onChange={(event) => setDeptFilter(event.target.value)}
        >
          <option value="全部">全部部门</option>
          {deptStats.map(({ department, avgProgress, count }) => (
            <option key={department} value={department}>
              {department}{count || avgProgress ? ` · ${avgProgress}%` : ''}
            </option>
          ))}
        </select>
      )}
      noPadding
    >
      {isMobile && deptStats.length > 0 ? (
        <div role="group" aria-label="部门进度" className="px-3 py-1.5">
          {deptStats.map(({ department, avgProgress }) => {
            const selected = deptFilter === department;
            return (
              <button
                key={department}
                type="button"
                aria-pressed={selected}
                onClick={() => setDeptFilter(selected ? '全部' : department)}
                className={`grid min-h-10 w-full grid-cols-[minmax(0,40%)_1fr_40px] items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors active:bg-[#EEF3FF] ${
                  selected ? 'bg-[#EEF3FF] text-[#1B44B0]' : 'text-slate-700'
                }`}
              >
                <span className="break-words py-1.5">{department}</span>
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <span
                    className="block h-full rounded-full bg-[#2356D8] motion-safe:transition-[width]"
                    style={{ width: `${Math.max(0, Math.min(100, avgProgress))}%` }}
                  />
                </span>
                <span className="text-right font-semibold tabular-nums">{avgProgress}%</span>
              </button>
            );
          })}
        </div>
      ) : deptStats.length > 0 ? (
        <div className="rp-departments m-2 overflow-x-auto sm:mx-3">
          <div style={{ minWidth: deptStats.length * (compactChart ? 48 : 72) + 56 }}>
            <EChart option={deptBarOption} height={isMobile ? 216 : 224} dotGrid onEvents={deptEvents} />
          </div>
        </div>
      ) : (
        <div className="grid h-[224px] place-items-center text-xs text-slate-500">暂无部门进度</div>
      )}
    </SurfaceCard>
  );

  return (
    <PageShell className="realtime-report">
      <FilterToolbar className="rp-toolbar no-print flex items-center gap-2.5">
        <div className="rp-tabs shrink-0" role="group" aria-label={`业务条线，已选${categoryTab}`}>
          <SegmentedTabs
            layoutId="realtime-prog-cat"
            value={categoryTab}
            onChange={changeCategory}
            className="!flex-nowrap align-middle"
            options={categoryOptions}
          />
        </div>
        <div className="rp-category relative shrink-0">
          <select
            value={categoryTab}
            onChange={(event) => changeCategory(event.target.value)}
            aria-label="业务条线"
            className="oa-input h-9 w-auto pl-2 text-xs font-semibold text-slate-800 md:h-8"
          >
            {categoryOptions.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        <div
          role="search"
          aria-label="搜索编号、事项或负责人"
          ref={searchRef}
          className="min-w-0 max-w-[280px] flex-1"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && keyword) {
              setKeyword('');
              searchRef.current?.querySelector('input')?.focus();
            }
          }}
        >
          <SearchPillInput
            value={keyword}
            onChange={(value) => {
              setKeyword(value);
              if (!value) searchRef.current?.querySelector('input')?.focus();
            }}
            placeholder={width < 450 ? '搜索' : '搜索编号、事项或负责人'}
            widthClass="w-full"
          />
        </div>
        <div className="rp-actions ml-auto flex shrink-0 items-center gap-2">
          <span
            className="rp-sync inline-flex min-w-[72px] items-center justify-end gap-1.5 pr-1 text-xs font-medium tabular-nums text-slate-600"
            title={syncedAt ? `最近更新 ${syncedAt}` : undefined}
          >
            <span
              aria-hidden
              className={`h-1.5 w-1.5 rounded-full ${failed ? 'bg-[#DC2626]' : busy ? 'bg-[#2356D8]' : liveMode ? 'bg-[#0F8A5F]' : 'bg-slate-400'}`}
            />
            {syncText}
          </span>
          <button
            type="button"
            aria-label={liveMode ? '暂停实时刷新' : '开启实时刷新'}
            title={liveMode ? '暂停自动刷新（每 30 秒）' : '恢复自动刷新'}
            onClick={() => {
              if (!liveMode) refresh();
              setLiveMode(!liveMode);
              pushToast(liveMode ? '已暂停自动刷新' : '已恢复自动刷新', 'info');
            }}
            className={`oa-btn-ghost h-9 px-2.5 text-xs md:h-8 ${liveMode ? '' : 'text-[#2356D8]'}`}
          >
            {liveMode ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{liveMode ? '暂停' : '恢复'}</span>
          </button>
          <button
            type="button"
            aria-label="刷新数据"
            title="刷新数据"
            onClick={requestRefresh}
            disabled={busy}
            className="oa-btn-refresh h-9 w-auto px-2.5 text-xs md:h-8"
          >
            <DuoOrbitRefreshIcon spinning={refreshing} className="h-3.5 w-3.5" />
            <span>刷新</span>
          </button>
          <button
            type="button"
            aria-label="打印"
            title="打印当前报表"
            disabled={!canPrint}
            onClick={() => window.print()}
            className="oa-btn-print h-9 px-2.5 text-xs md:h-8"
          >
            <DuoPrinterIcon className="h-3.5 w-3.5" />
            <span>打印</span>
          </button>
          <button
            type="button"
            aria-label="导出"
            title={canExport ? '导出当前明细' : '当前账号无报表导出权限'}
            disabled={busy || !filteredRows.length || !canExport}
            onClick={handleExport}
            className="oa-btn-export h-9 px-3 text-xs md:h-8"
          >
            <DuoExportDocIcon className="h-3.5 w-3.5" />
            <span>导出</span>
          </button>
        </div>
      </FilterToolbar>

      {hasChartFilters && (
        <div ref={filterRef} className="no-print flex flex-wrap items-center gap-2 px-3 pt-2.5 sm:px-4 lg:px-6">
          {appliedFilters}
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-slate-600 transition-colors hover:bg-[#EEF3FF] hover:text-[#2356D8]"
          >
            <RotateCcw className="h-3 w-3" />
            清空筛选
          </button>
        </div>
      )}

      <div className="sr-only" role="status">
        {failed ? '更新失败，请重新加载' : pending || !progressData ? '正在加载进度' : `共 ${filteredRows.length} 条进度记录`}
      </div>
      {canPrint && (
        <div className="hidden pb-3 print:block">
          <strong>实时进度报表</strong>
          <div className="mt-1 text-xs">
            {[syncedAt, categoryTab, deptFilter, healthFilter, query.keyword].filter((v) => v && v !== '全部').join(' · ')}
          </div>
        </div>
      )}
      {failed ? (
        <DataTableCard>
          <EmptyState
            icon={<AlertTriangle className="h-5 w-5 text-[#D97706]" />}
            title="进度数据加载失败"
            action={
              <button className="oa-btn-ghost h-9" type="button" onClick={requestRefresh}>
                <DuoOrbitRefreshIcon className="h-4 w-4" />
                重新加载
              </button>
            }
          />
        </DataTableCard>
      ) : !progressData || pending ? (
        <div className="space-y-3 px-3 py-3 sm:px-4 lg:px-6" aria-hidden="true">
          <div className="oa-skeleton h-20 rounded-xl" />
          <div className="rp-charts grid gap-4">
            <div className="oa-skeleton h-72 rounded-xl" />
            <div className="oa-skeleton h-72 rounded-xl" />
          </div>
          <div className="oa-skeleton h-48 rounded-xl" />
        </div>
      ) : !filteredRows.length ? (
        departmentOnly ? (
          <div className="rp-charts grid gap-3 px-3 py-3 sm:gap-4 sm:px-4 lg:px-6">
            {departmentChart}
            <SurfaceCard>{emptyState}</SurfaceCard>
          </div>
        ) : (
          <DataTableCard>{emptyState}</DataTableCard>
        )
      ) : (
        <>
          <MetricBand cols={4}>
            <MetricTile
              label="平均进度"
              value={`${stats.avgProgress}%`}
              progress={stats.avgProgress}
              tone="brand"
              icon={<TrendingUp />}
              onClick={healthFilter !== '全部' ? () => setHealthFilter('全部') : undefined}
            />
            <MetricTile
              label="已完成"
              value={stats.doneCount}
              unit="项"
              tone="emerald"
              active={healthFilter === '已完成'}
              icon={<CheckCircle2 />}
              onClick={() => toggleHealth('已完成')}
            />
            <MetricTile
              label="临期关注"
              value={stats.warnCount}
              unit="项"
              badge={width >= 1200 ? '7 天内' : undefined}
              tone="amber"
              active={healthFilter === '临期关注'}
              icon={<Clock />}
              onClick={() => toggleHealth('临期关注')}
            />
            <MetricTile
              label="风险预警"
              value={stats.riskCount}
              unit="项"
              tone="rose"
              highlight={stats.riskCount > 0}
              active={healthFilter === '风险预警'}
              icon={<AlertTriangle />}
              onClick={() => toggleHealth('风险预警')}
            />
          </MetricBand>

          <div className="rp-charts grid gap-3 px-3 sm:gap-4 sm:px-4 lg:px-6">
            {departmentChart}
            <SurfaceCard
              title="事项健康度"
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
              tone="emerald"
              noPadding
            >
              <div className="rp-health flex items-center justify-center p-2 sm:px-3">
                <DonutBreakdown
                  data={healthDonutData}
                  centerValue={`${stats.avgProgress}%`}
                  centerLabel="综合进度"
                  unit="项"
                  layout={width < 370 ? 'stacked' : 'auto'}
                  ringSize={isMobile ? 120 : 138}
                  activeName={healthFilter}
                  onSelect={toggleHealth}
                  className="w-full"
                />
              </div>
            </SurfaceCard>
          </div>

          <DataTableCard className="print:!mx-0 print:!overflow-visible">
            <table className="rp-table oa-table table-fixed text-xs" aria-label="进度明细">
              <thead>
                <tr>
                  <th scope="col" className="w-[16%]">编号</th>
                  <th scope="col">业务事项</th>
                  <th scope="col" className="w-[14%]">负责人 / 部门</th>
                  <th scope="col" className="w-[13%] text-right">完成进度</th>
                  <th scope="col" className="w-[13%] text-right">涉及金额</th>
                  <th scope="col" className="w-[10%] text-center">状态</th>
                  <th scope="col" className="w-[14%] text-right">截止日期</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const { due, danger, status, tone } = getRowPresentation(row);
                  const amount = maskAmount(row.amount, canUnmaskAmount);
                  return (
                    <tr
                      key={row.id}
                      className={`group cursor-pointer transition-colors focus-within:bg-[#F5F8FF] ${danger ? 'oa-row-danger' : 'oa-row'}`}
                      onClick={(event) => {
                        openerRef.current = event.currentTarget.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
                        setActiveRowId(row.id);
                      }}
                    >
                      <td className="rp-code">{codeButton(row.code)}</td>
                      <td className="rp-title">
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          title={row.title}
                          className="print-keep flex w-full items-center gap-1 rounded text-left text-[13px] font-semibold leading-snug text-slate-900 transition-colors group-hover:text-[#2356D8] focus-visible:text-[#2356D8]"
                        >
                          <span className="line-clamp-2 break-all">{row.title}</span>
                          <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#2356D8] print:hidden" />
                        </button>
                        <div className="mt-1 truncate text-[11px] text-slate-500" title={row.stage}>
                          {row.category} · {row.stage}
                        </div>
                      </td>
                      <td className="rp-owner">
                        <div className="flex [&>span]:min-w-0" title={row.owner}>
                          <AvatarChip name={row.owner} showName />
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500" title={row.department}>
                          {row.department}
                        </div>
                      </td>
                      <td className="rp-progress">
                        <div className="flex items-center gap-2 tabular-nums [&>div]:min-w-0 [&>div]:flex-1">
                          <ProgressBar value={row.progress} showLabel={false} widthClass="w-full" tone={tone} />
                          <span className="w-9 shrink-0 text-right font-semibold text-slate-800">{row.progress}%</span>
                        </div>
                      </td>
                      <td className="rp-amount text-right font-semibold tabular-nums text-slate-800">
                        <div className="truncate" title={amount}>{amount}</div>
                      </td>
                      <td className="rp-status text-center">
                        <StatusBadge value={status} />
                      </td>
                      <td className="rp-due text-right tabular-nums text-slate-600">
                        {due && due.tone !== 'done' ? (
                          <div title={row.dueDate}>
                            <SlaBadge {...due} compact />
                            <div className="mt-0.5 text-[11px] text-slate-500">{row.dueDate}</div>
                          </div>
                        ) : row.dueDate || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <TableFooter
              total={rows.length}
              filteredTotal={filteredRows.length}
              summaryMetrics={[
                { label: '平均进度', value: `${stats.avgProgress}%`, tone: 'brand' },
                { label: '风险预警', value: `${stats.riskCount} 项`, tone: 'rose' },
              ]}
            />
          </DataTableCard>
        </>
      )}

      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveRowId(null)}
        title={activeRow?.category || ''}
        badge={activeInfo && <StatusBadge value={activeInfo.status} />}
        tone={activeInfo?.tone}
        widthClass="max-w-2xl"
        footer={
          activeRow ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <button ref={closeRef} type="button" onClick={() => setActiveRowId(null)} className="oa-btn-ghost h-9 sm:h-8 text-xs">
                关闭
              </button>
              {REMOTE ? (
                <button
                  type="button"
                  className="oa-btn-brand h-9 sm:h-8 text-xs"
                  onClick={() => {
                    // 汇总报表没有统一写入接口，阶段、验收和回款都由原业务单据办理。
                    const source = SOURCE_PAGES[activeRow.sourceType];
                    const suffix = activeRow.sourceType === 'project' ? '?open=' + encodeURIComponent(activeRow.sourceId) : '';
                    navigate(source.path + suffix);
                  }}
                >
                  {SOURCE_PAGES[activeRow.sourceType].label}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : activeRow.progress < 100 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => advanceProgress(activeRow, 10)}
                    className="oa-btn-subtle h-9 sm:h-8 text-xs"
                  >
                    推进 +10%
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceProgress(activeRow, 100)}
                    className="oa-btn-brand h-9 sm:h-8 text-xs"
                  >
                    <span>标记已验收闭环</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ) : null
        }
      >
        {activeRow && activeInfo && (
          <div className="mx-auto max-w-4xl space-y-4 text-xs">
            <DrawerSection>
              <div className="flex items-center gap-4 border-b border-[#EDF2F7] pb-4">
                <RingGauge
                  value={activeRow.progress}
                  size={76}
                  strokeWidth={6}
                  color={STRIPE_TONE_HEX[activeInfo.tone]}
                  subLabel="完成进度"
                />
                <div className="min-w-0">
                  <h3 className="break-all text-base font-semibold leading-snug text-slate-900">{activeRow.title}</h3>
                  <div className="mt-1">{codeButton(activeRow.code, true)}</div>
                </div>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 break-words text-[13px] font-medium leading-5 text-slate-800 [&_dt]:mb-1 [&_dt]:text-xs [&_dt]:font-normal [&_dt]:text-slate-500">
                <div>
                  <dt>当前里程碑</dt>
                  <dd className="font-semibold text-[#1B44B0]">{activeRow.stage}</dd>
                </div>
                <div>
                  <dt>截止日期</dt>
                  <dd className="flex flex-wrap items-center gap-1.5 tabular-nums">
                    {activeRow.dueDate || '—'}
                    {activeInfo.due && <SlaBadge {...activeInfo.due} compact />}
                  </dd>
                </div>
                <div>
                  <dt>责任部门</dt>
                  <dd>{activeRow.department}</dd>
                </div>
                <div>
                  <dt>负责人</dt>
                  <dd className="flex items-center gap-2">
                    <AvatarChip name={activeRow.owner} />
                    <span className="min-w-0">{activeRow.owner}</span>
                  </dd>
                </div>
                <div>
                  <dt>涉及金额</dt>
                  <dd className="font-semibold tabular-nums">{maskAmount(activeRow.amount, canUnmaskAmount)}</dd>
                </div>
                <div>
                  <dt>更新时间</dt>
                  <dd className="tabular-nums">{activeRow.updatedAt}</dd>
                </div>
              </dl>
            </DrawerSection>

            {!REMOTE && (
              <DrawerStepRail
                steps={MILESTONE_STEPS.map((s) => ({ key: s, label: s }))}
                currentIndex={Math.min(MILESTONE_STEPS.length - 1, Math.floor(activeRow.progress / 20))}
                completedAll={activeRow.progress >= 100}
              />
            )}

            {activeRow.milestoneNote && (
              <DrawerSection title="最新进展" icon={<Activity className="h-3.5 w-3.5" />} tone="brand">
                <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-600">{activeRow.milestoneNote}</p>
              </DrawerSection>
            )}
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
