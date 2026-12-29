import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Pause,
  Play,
  Printer,
  RefreshCw,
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
import { Drawer, DrawerKvGrid, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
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
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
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
import { getNowDateTimeStr, getTodayStr } from '@/utils/date';
import { exportSafeCsv } from '@/utils/exportCsv';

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

function computeDueBadge(
  dueDate: string,
  done: boolean
): {
  text: string;
  tone: 'done' | 'overdue' | 'soon' | 'normal' | 'none';
  label: string;
  value?: string;
  isOverdue: boolean;
} {
  if (done) {
    return {
      text: '已闭环',
      tone: 'done',
      label: '已闭环',
      isOverdue: false,
    };
  }
  if (!dueDate) {
    return { text: '—', tone: 'none', label: '—', isOverdue: false };
  }
  const today = new Date(getTodayStr());
  const due = new Date(dueDate);
  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (Number.isNaN(diffDays)) {
    return { text: dueDate || '—', tone: 'normal', label: '截止', value: dueDate, isOverdue: false };
  }
  if (diffDays < 0) {
    return {
      text: `已超时 ${Math.abs(diffDays)} 天`,
      tone: 'overdue',
      label: '已超时',
      value: `${Math.abs(diffDays)} 天`,
      isOverdue: true,
    };
  }
  if (diffDays === 0) {
    return {
      text: '今日到期',
      tone: 'soon',
      label: '临期',
      value: '今日到期',
      isOverdue: false,
    };
  }
  if (diffDays <= 7) {
    return {
      text: `剩 ${diffDays} 天`,
      tone: 'soon',
      label: '剩',
      value: `${diffDays} 天`,
      isOverdue: false,
    };
  }
  return { text: dueDate, tone: 'normal', label: '截止', value: dueDate, isOverdue: false };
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
  const { isMobile } = useViewport();

  const [categoryTab, setCategoryTab] = useState<'全部' | RealtimeProgressRow['category']>('全部');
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
  const requestKey = JSON.stringify([user?.id, user?.username, user?.personaId, query]);
  const refresh = () => setPollTick((tick) => tick + 1);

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
    setRefreshing(true);
    getRealtimeProgress(query, { projects: [], deliveries: [], salesContracts: [], channels: [] }, ac.signal)
      .then((res) => {
        if (ac.signal.aborted) return;
        if (res.source !== 'remote') throw new Error();
        setResult({ key: requestKey, data: res.data });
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
  }, [query, requestKey, pollTick]);

  const current = result?.key === requestKey ? result : null;
  const failed = REMOTE && current !== null && !current.data;
  const pending = REMOTE && (!current || keyword.trim() !== query.keyword);
  const progressData = localProgress ?? current?.data;
  const { rows, stats, deptStats, syncedAt } = progressData ?? EMPTY_REPORT;

  const activeRow = useMemo(
    () => rows.find((r) => r.id === activeRowId) || null,
    [rows, activeRowId]
  );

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
      { value: '全部', label: '全部', count: rows.length },
      { value: '销售商机', label: '销售商机' },
    ];
    if (isFeatureEnabled('consign.pmpDelivery')) {
      opts.push({ value: '项目交付', label: '项目交付' });
    }
    if (isFeatureEnabled('commerce.salesContract')) {
      opts.push({ value: '合同回款', label: '合同回款' });
    }
    if (isFeatureEnabled('basics.channel')) {
      opts.push({ value: '渠道合作', label: '渠道合作' });
    }
    return opts;
  }, [isFeatureEnabled, rows.length]);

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
            if (isMobile && clean.length > 4) {
              return `${clean.slice(0, 4)}\n${clean.slice(4, 8)}`;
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
  }, [deptStats, deptFilter, isMobile]);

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

  return (
    <PageShell>
      <FilterToolbar className="flex flex-col gap-2">
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-2.5">
          {/* 手机端第一行：搜索 + 实时控制；桌面端按自然顺序排列 */}
          <div className="order-2 flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 md:order-1 md:mx-0 md:px-0">
            <SegmentedTabs
              layoutId="realtime-prog-cat"
              value={categoryTab}
              onChange={(v) => setCategoryTab(v as '全部' | RealtimeProgressRow['category'])}
              className="shrink-0 flex-nowrap"
              options={categoryOptions}
            />
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索编号、事项或负责人"
              widthClass="w-48"
              className="hidden md:block"
            />
          </div>

          <div className="order-1 flex items-center gap-1.5 sm:gap-2 md:order-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索编号、事项或负责人"
              widthClass="w-full"
              className="min-w-0 flex-1 md:hidden"
            />
            <span className="hidden items-center gap-1.5 rounded-full border border-[#DCE3EE] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium tabular-nums text-slate-600 sm:inline-flex">
              <span
                className={`h-2 w-2 rounded-full ${liveMode && !failed ? 'animate-pulse bg-[#0F8A5F]' : 'bg-slate-400'}`}
              />
              {refreshing || pending ? '更新中' : failed ? '未同步' : syncedAt.slice(11) || '—'}
            </span>
            <button
              type="button"
              aria-label={liveMode ? '暂停实时刷新' : '开启实时刷新'}
              onClick={() => {
                if (!liveMode) refresh();
                setLiveMode(!liveMode);
              }}
              className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs md:h-8"
            >
              {liveMode ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{liveMode ? '暂停' : '实时'}</span>
            </button>
            <button
              type="button"
              aria-label="刷新数据"
              onClick={refresh}
              disabled={refreshing}
              className="oa-btn-refresh !h-9 !w-9 shrink-0 !p-0 text-xs sm:!w-auto sm:!px-2.5 md:!h-8"
            >
              <DuoOrbitRefreshIcon spinning={refreshing} className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">刷新</span>
            </button>
            <button
              type="button"
              disabled={!progressData || pending || refreshing}
              onClick={() => window.print()}
              className="oa-btn-print hidden h-8 shrink-0 px-2.5 text-xs sm:inline-flex"
            >
              <DuoPrinterIcon className="h-3.5 w-3.5" />
              打印
            </button>
            <button
              type="button"
              disabled={!filteredRows.length || pending || refreshing || !canExport}
              onClick={handleExport}
              className="oa-btn-export h-9 shrink-0 whitespace-nowrap px-2.5 text-xs sm:px-3 md:h-8"
            >
              <DuoExportDocIcon className="h-3.5 w-3.5" />
              导出
            </button>
          </div>
        </div>

        {(healthFilter !== '全部' || deptFilter !== '全部') && (
          <div className="flex flex-wrap items-center gap-1.5">
            {deptFilter !== '全部' && (
              <span className="ax-filter-chip">
                部门：{deptFilter}
                <button type="button" onClick={() => setDeptFilter('全部')}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {healthFilter !== '全部' && (
              <span className="ax-filter-chip">
                健康度：{healthFilter}
                <button type="button" onClick={() => setHealthFilter('全部')}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>
        )}
      </FilterToolbar>

      {!progressData ? (
        <div className="flex items-center justify-center gap-3 p-10 text-sm text-slate-600" role="status">
          {failed && !refreshing ? <>
            <span>进度数据加载失败</span>
            <button className="oa-btn-ghost" type="button" onClick={refresh}>重新加载</button>
          </> : '正在加载进度…'}
        </div>
      ) : <>
      <MetricBand
        cols={4}
        className="max-sm:px-3 max-sm:py-2.5 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
      >
        <MetricTile
          label="整体推进进度"
          value={`${stats.avgProgress}%`}
          progress={stats.avgProgress}
          tone="brand"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          onClick={() => setHealthFilter('全部')}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="已闭环达成事项"
          value={stats.doneCount}
          unit="项"
          tone="emerald"
          active={healthFilter === '已完成'}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          onClick={() => setHealthFilter((p) => (p === '已完成' ? '全部' : '已完成'))}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="临期关注"
          value={stats.warnCount}
          unit="项"
          badge="7 天内"
          badgeTone="amber"
          tone="amber"
          active={healthFilter === '临期关注'}
          icon={<Clock className="h-3.5 w-3.5" />}
          onClick={() => setHealthFilter((p) => (p === '临期关注' ? '全部' : '临期关注'))}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="风险预警"
          value={stats.riskCount}
          unit="项"
          tone="rose"
          highlight={stats.riskCount > 0}
          active={healthFilter === '风险预警'}
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          onClick={() => setHealthFilter((p) => (p === '风险预警' ? '全部' : '风险预警'))}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
      </MetricBand>

      <div className="grid grid-cols-1 gap-4 px-3 sm:px-4 lg:grid-cols-12 lg:px-6">
        <SurfaceCard
          title="各部门平均推进进度"
          icon={<Activity className="h-3.5 w-3.5" />}
          tone="brand"
          className="lg:col-span-7"
        >
          {deptStats.length > 0 ? (
            <EChart option={deptBarOption} height={isMobile ? 216 : 224} dotGrid onEvents={deptEvents} />
          ) : (
            <div className="flex h-[216px] sm:h-[224px] items-center justify-center text-xs text-slate-400">
              暂无部门推进记录
            </div>
          )}
        </SurfaceCard>
        <SurfaceCard
          title="事项健康度分布"
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          className="lg:col-span-5"
        >
          <div className="flex min-h-[216px] sm:min-h-[224px] items-center justify-center py-2">
            <DonutBreakdown
              data={healthDonutData}
              centerValue={`${stats.avgProgress}%`}
              centerLabel="综合进度"
              unit="项"
              layout="auto"
              ringSize={isMobile ? 120 : 138}
              activeName={healthFilter}
              onSelect={(name) =>
                setHealthFilter((prev) =>
                  prev === name ? '全部' : (name as RealtimeProgressRow['health'])
                )
              }
              className="w-full justify-center"
            />
          </div>
        </SurfaceCard>
      </div>

      <DataTableCard className="max-sm:mx-3">
        {/* 手机端商业卡片流 (<768px) */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {filteredRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              <p>当前筛选条件下暂无进度事项</p>
              <button
                type="button"
                onClick={() => {
                  setCategoryTab('全部');
                  setHealthFilter('全部');
                  setDeptFilter('全部');
                  setKeyword('');
                }}
                className="oa-btn-ghost mt-3 h-8 text-xs"
              >
                清空筛选
              </button>
            </div>
          ) : (
            filteredRows.map((row) => {
              const due = computeDueBadge(row.dueDate, row.progress >= 100);
              const statusLabel =
                row.progress >= 100 || row.health === '已完成'
                  ? '已完成'
                  : due.isOverdue
                  ? '已超时'
                  : row.health === '风险预警'
                  ? '高风险'
                  : row.health === '临期关注'
                  ? '待处理'
                  : '进行中';
              const isDanger = due.isOverdue || row.health === '风险预警';
              return (
                <div
                  key={row.id}
                  onClick={() => setActiveRowId(row.id)}
                  className={`space-y-2 px-3.5 py-3.5 transition active:bg-[#F8FAFF] ${
                    isDanger ? 'bg-rose-50/35' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <CodeChip value={row.code} />
                      <span className="inline-flex shrink-0 whitespace-nowrap rounded-md bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                        {row.category}
                      </span>
                    </div>
                    <StatusBadge value={statusLabel} />
                  </div>

                  <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-slate-900">
                    {row.title}
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-[#EDF2F7] pt-2 tabular-nums">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <ProgressBar
                        value={row.progress}
                        showLabel={false}
                        widthClass="flex-1"
                        tone={isDanger ? 'rose' : row.progress >= 90 ? 'emerald' : 'brand'}
                      />
                      <span className="shrink-0 text-xs font-bold text-slate-800">{row.progress}%</span>
                    </div>
                    <span className="shrink-0 text-xs font-bold text-[#1D46B8]">
                      {maskAmount(row.amount, canUnmaskAmount)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex min-w-0 items-center gap-1.5 text-slate-500">
                      <AvatarChip name={row.owner} showName size="sm" />
                      <span className="truncate text-slate-400">· {row.stage}</span>
                    </div>
                    <div className="shrink-0">
                      {due.tone === 'none' ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <SlaBadge tone={due.tone} label={due.label} value={due.value} compact />
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 平板与桌面端表格 (>=768px) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="oa-table w-full lg:min-w-[760px] xl:min-w-[920px] text-xs">
            <thead>
              <tr>
                <th className="hidden whitespace-nowrap pl-5 pr-3 py-2.5 xl:table-cell">编号</th>
                <th className="whitespace-nowrap pl-3 pr-2 py-2.5 lg:pl-4 lg:pr-3 xl:pl-3">业务事项</th>
                <th className="hidden whitespace-nowrap px-3 py-2.5 lg:table-cell">条线</th>
                <th className="whitespace-nowrap px-2 py-2.5 lg:px-3">部门 / 负责人</th>
                <th className="hidden whitespace-nowrap px-3 py-2.5 lg:table-cell">当前阶段</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right lg:w-36 lg:px-3 xl:w-44">完成进度</th>
                <th className="hidden whitespace-nowrap px-3 py-2.5 text-right lg:table-cell">涉及金额</th>
                <th className="whitespace-nowrap px-2 py-2.5 lg:px-3">状态</th>
                <th className="whitespace-nowrap pl-2 pr-3 py-2.5 text-right lg:pl-3 lg:pr-5">截止时间</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <TableEmptyState
                  colSpan={9}
                  title="当前筛选条件下暂无进度事项"
                  onReset={() => {
                    setCategoryTab('全部');
                    setHealthFilter('全部');
                    setDeptFilter('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filteredRows.map((row) => {
                  const due = computeDueBadge(row.dueDate, row.progress >= 100);
                  const statusLabel =
                    row.progress >= 100 || row.health === '已完成'
                      ? '已完成'
                      : due.isOverdue
                      ? '已超时'
                      : row.health === '风险预警'
                      ? '高风险'
                      : row.health === '临期关注'
                      ? '待处理'
                      : '进行中';
                  return (
                    <tr
                      key={row.id}
                      onClick={() => setActiveRowId(row.id)}
                      className={`group cursor-pointer ${
                        due.isOverdue || row.health === '风险预警' ? 'oa-row-danger' : 'oa-row'
                      }`}
                    >
                      <td className="hidden whitespace-nowrap pl-5 pr-3 py-3 xl:table-cell">
                        <CodeChip value={row.code} />
                      </td>
                      <td className="max-w-[200px] pl-3 pr-2 py-3 font-semibold text-slate-900 group-hover:text-[#2356D8] lg:max-w-none lg:pl-4 lg:pr-3 xl:pl-3">
                        <div className="line-clamp-1">{row.title}</div>
                        <div className="mt-1 flex items-center gap-1.5 xl:hidden">
                          <CodeChip value={row.code} />
                          <span className="truncate text-[10.5px] font-normal text-slate-400 lg:hidden">
                            {row.stage}
                          </span>
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 lg:table-cell">
                        <span className="inline-flex whitespace-nowrap rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-medium text-[#1D46B8]">
                          {row.category}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 lg:px-3">
                        <div className="flex items-center gap-1.5 lg:gap-2">
                          <AvatarChip name={row.owner} showName size="sm" />
                          <span className="hidden text-slate-400 lg:inline">· {row.department}</span>
                        </div>
                        <div className="mt-0.5 max-w-[92px] truncate text-[10px] text-slate-400 lg:hidden">
                          {row.department}
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 text-slate-700 lg:table-cell">{row.stage}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-right lg:px-3">
                        <div className="inline-flex items-center justify-end gap-1.5 lg:gap-2">
                          <ProgressBar
                            value={row.progress}
                            showLabel={false}
                            widthClass="w-10 lg:w-16"
                            tone={
                              due.isOverdue || row.health === '风险预警'
                                ? 'rose'
                                : row.progress >= 90
                                ? 'emerald'
                                : 'brand'
                            }
                          />
                          <span className="w-8 text-right font-bold tabular-nums text-slate-700 lg:w-9">
                            {row.progress}%
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] font-medium tabular-nums text-slate-500 lg:hidden">
                          {maskAmount(row.amount, canUnmaskAmount)}
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-slate-800 lg:table-cell">
                        {maskAmount(row.amount, canUnmaskAmount)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 lg:px-3">
                        <StatusBadge value={statusLabel} />
                      </td>
                      <td className="whitespace-nowrap pl-2 pr-3 py-3 text-right lg:pl-3 lg:pr-5">
                        {due.tone === 'none' ? (
                          <span className="text-xs text-slate-400">—</span>
                        ) : (
                          <SlaBadge
                            tone={due.tone}
                            label={due.label}
                            value={due.value}
                            compact
                          />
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
          total={rows.length}
          filteredTotal={filteredRows.length}
          summaryMetrics={[
            { label: '综合进度', value: `${stats.avgProgress}%`, tone: 'brand' },
            { label: '风险预警', value: `${stats.riskCount} 项`, tone: 'rose' },
          ]}
        />
      </DataTableCard>

      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveRowId(null)}
        title={activeRow?.title || ''}
        subtitle={
          activeRow ? `${activeRow.code} · ${activeRow.category} · ${activeRow.updatedAt}` : ''
        }
        badge={activeRow ? <StatusBadge value={activeRow.stage} /> : undefined}
        tone={activeRow && activeRow.progress >= 100 ? 'emerald' : 'brand'}
        widthClass="max-w-2xl"
        footer={
          activeRow ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setActiveRowId(null)} className="oa-btn-ghost h-9 sm:h-8 text-xs">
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
        {activeRow && (
          <div className="space-y-4 text-xs">
            <DrawerSection>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                  <RingGauge
                    value={activeRow.progress}
                    size={62}
                    strokeWidth={6}
                    color={activeRow.progress >= 100 ? '#0F8A5F' : '#2356D8'}
                    subLabel="进度"
                  />
                  <div>
                    <div className="text-[11px] text-slate-400">当前里程碑</div>
                    <div className="mt-0.5 text-sm font-bold text-[#1D46B8]">{activeRow.stage}</div>
                  </div>
                </div>
                <DrawerKvGrid
                  cols={2}
                  className="flex-1"
                  items={[
                    { label: '责任部门', value: activeRow.department },
                    { label: '责任人', value: <AvatarChip name={activeRow.owner} size="sm" /> },
                    {
                      label: '涉及金额',
                      value: (
                        <span className="tabular-nums text-[#2356D8]">
                          {maskAmount(activeRow.amount, canUnmaskAmount)}
                        </span>
                      ),
                    },
                    {
                      label: '最近同步',
                      value: <span className="tabular-nums text-slate-600">{activeRow.updatedAt}</span>,
                    },
                  ]}
                />
              </div>
            </DrawerSection>

            {!REMOTE && <DrawerStepRail
              steps={MILESTONE_STEPS.map((s) => ({ key: s, label: s }))}
              currentIndex={Math.min(MILESTONE_STEPS.length - 1, Math.floor(activeRow.progress / 20))}
              completedAll={activeRow.progress >= 100}
            />}

            <DrawerSection title="最新进展" icon={<Activity className="h-3.5 w-3.5" />} tone="brand">
              <p className="leading-relaxed text-slate-600">{activeRow.milestoneNote}</p>
            </DrawerSection>
          </div>
        )}
      </Drawer>
      </>}
    </PageShell>
  );
};
