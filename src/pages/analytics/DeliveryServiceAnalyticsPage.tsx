import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption, SeriesOption } from 'echarts';
import {
  BarChart3,
  CheckCircle2,
  Clock3,
  Layers,
  PieChart as PieChartIcon,
  ShieldCheck,
  Star,
  TrendingUp,
} from 'lucide-react';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  areaFade,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { VendorLogo } from '@/components/common/VendorLogo';
import { StarRatingChip } from '@/components/common/VisualBadges';
import { Sparkline } from '@/components/ui/DataVizKit';
import {
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';
import {
  getDeliveryServiceAnalytics,
  type AnalyticsServiceScope,
  type AnalyticsTimeRange,
  type DeliveryServiceAnalyticsData,
} from '@/services/api/delivery.api';
import { useOAStore } from '@/store/OAStoreContext';

const TIME_RANGE_OPTIONS: { value: AnalyticsTimeRange; label: string }[] = [
  { value: 'quarter', label: '近 3 月' },
  { value: '6m', label: '近 6 月' },
  { value: '12m', label: '近 12 月' },
];

const SERVICE_SCOPE_OPTIONS: { value: AnalyticsServiceScope; label: string }[] = [
  { value: '全部', label: '全部服务' },
  { value: '我司服务', label: '我司服务' },
  { value: '原厂服务', label: '原厂服务' },
  { value: '第三方服务', label: '第三方服务' },
];

export const DeliveryServiceAnalyticsPage: React.FC = () => {
  const { isMobile, isTablet, width } = useViewport();
  const stackDonut = isMobile || (width >= 1024 && width < 1280);
  const { getVisibleHubRows } = useOAStore();
  const deliveryRows = getVisibleHubRows('projectDelivery');
  const testRows = getVisibleHubRows('projectTest');
  const serviceRows = getVisibleHubRows('serviceManage');

  const fallbackRef = useRef({ deliveryRows, testRows, serviceRows });
  fallbackRef.current = { deliveryRows, testRows, serviceRows };

  const [range, setRange] = useState<AnalyticsTimeRange>('6m');
  const [serviceMode, setServiceMode] = useState<AnalyticsServiceScope>('全部');
  const [matrixDisplay, setMatrixDisplay] = useState<'summary' | 'table'>('summary');
  const [data, setData] = useState<DeliveryServiceAnalyticsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setFailed(false);
    setData(null);

    getDeliveryServiceAnalytics(
      { range, serviceMode },
      {
        fallbackDeliveryRows: fallbackRef.current.deliveryRows,
        fallbackTestRows: fallbackRef.current.testRows,
        fallbackServiceRows: fallbackRef.current.serviceRows,
        signal: controller.signal,
      }
    )
      .then((res) => {
        if (alive) setData(res);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [range, serviceMode, retry, deliveryRows.length, testRows.length, serviceRows.length]);

  const monthlyTotals = useMemo(() => {
    if (!data) return [];
    return data.months.map((_, i) =>
      data.matrixRows.reduce((sum, row) => sum + (row.vals[i] || 0), 0)
    );
  }, [data]);

  const trendChartOption: EChartsOption = useMemo(() => {
    if (!data) return {};
    const denseMonths = isMobile && data.months.length > 6;
    return {
      tooltip: {
        ...createRichAxisTooltip({
          unit: ' 项',
          pointerType: 'shadow',
          showTotal: true,
          totalLabel: '月度服务总量',
        }),
        confine: true,
      },
      legend: {
        type: 'plain',
        bottom: 0,
        itemGap: isMobile ? 10 : 16,
        icon: 'roundRect',
        itemWidth: isMobile ? 8 : 10,
        itemHeight: isMobile ? 7 : 8,
        textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 8 : 16,
        top: isMobile ? 14 : 18,
        bottom: isMobile ? 52 : 34,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: data.months,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: OA_CHART_COLORS.muted,
          fontSize: isMobile ? 10 : 11,
          interval: denseMonths ? 1 : 0,
          rotate: denseMonths ? 28 : 0,
        },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: ([
        {
          name: '项目交付',
          type: 'bar',
          stack: 'srv',
          barMaxWidth: isMobile ? 16 : 24,
          data: data.trendSeries.delivery,
          itemStyle: {
            color: vGradient('#2356D8', '#4C7CF3'),
            borderColor: '#FFFFFF',
            borderWidth: 1.5,
            borderRadius: [0, 0, 3, 3],
          },
          emphasis: { focus: 'series' },
        },
        {
          name: 'POC 测试',
          type: 'bar',
          stack: 'srv',
          barMaxWidth: isMobile ? 16 : 24,
          data: data.trendSeries.pocTest,
          itemStyle: {
            color: vGradient('#4338CA', '#6366F1'),
            borderColor: '#FFFFFF',
            borderWidth: 1.5,
          },
          emphasis: { focus: 'series' },
        },
        {
          name: '客户巡检',
          type: 'bar',
          stack: 'srv',
          barMaxWidth: isMobile ? 16 : 24,
          data: data.trendSeries.inspection,
          itemStyle: {
            color: vGradient('#0F8A5F', '#22B07D'),
            borderColor: '#FFFFFF',
            borderWidth: 1.5,
          },
          emphasis: { focus: 'series' },
        },
        {
          name: '400 工单',
          type: 'bar',
          stack: 'srv',
          barMaxWidth: isMobile ? 16 : 24,
          data: data.trendSeries.ticket400,
          itemStyle: {
            color: '#CBD5E1',
            borderColor: '#FFFFFF',
            borderWidth: 1.5,
            borderRadius: [4, 4, 0, 0],
          },
          emphasis: { focus: 'series' },
        },
        {
          name: '技术交流',
          type: 'line',
          smooth: 0.36,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 7,
          data: data.trendSeries.techExchange,
          lineStyle: { color: OA_CHART_COLORS.amber, width: 2.2 },
          itemStyle: { color: OA_CHART_COLORS.amber, borderColor: '#FFFFFF', borderWidth: 2 },
          areaStyle: { color: areaFade('217, 119, 6', 0.14, 0.01) },
          emphasis: { focus: 'series' },
        },
      ] satisfies SeriesOption[]).filter(series => series.data.length > 0),
    };
  }, [data, isMobile]);

  const productLineChartOption: EChartsOption = useMemo(() => {
    if (!data) return {};
    const brands = data.productLines.map((p) => p.brand);
    return {
      tooltip: {
        ...createRichAxisTooltip({
          pointerType: 'shadow',
          valueFormatter: (val, name) => (name === '一次解决率' ? `${val}%` : `${val} 单`),
        }),
        confine: true,
      },
      legend: {
        type: 'plain',
        bottom: 0,
        itemGap: isMobile ? 12 : 18,
        icon: 'roundRect',
        itemWidth: isMobile ? 8 : 10,
        itemHeight: isMobile ? 7 : 8,
        textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 6 : 12,
        top: isMobile ? 14 : 20,
        bottom: isMobile ? 32 : 34,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: brands,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: OA_CHART_COLORS.inkSecondary,
          fontSize: isMobile ? 10 : 11.5,
          fontWeight: 500,
          interval: 0,
          rotate: isMobile && brands.length > 5 ? 24 : 0,
        },
      },
      yAxis: [
        {
          type: 'value',
          axisLabel: { color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11 },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          min: 80,
          max: 100,
          axisLabel: {
            color: OA_CHART_COLORS.muted,
            fontSize: isMobile ? 10 : 11,
            formatter: '{value}%',
          },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '项目交付',
          type: 'bar',
          barMaxWidth: isMobile ? 14 : 20,
          barGap: '18%',
          data: data.productLines.map((p) => p.deliveryCount),
          itemStyle: {
            color: vGradient('#2356D8', '#5280F5'),
            borderRadius: [5, 5, 0, 0],
          },
          emphasis: { focus: 'series' },
        },
        {
          name: '400 工单',
          type: 'bar',
          barMaxWidth: isMobile ? 14 : 20,
          data: data.productLines.map((p) => p.ticketCount),
          itemStyle: {
            color: vGradient('#93B4FD', '#C7D8FE'),
            borderRadius: [5, 5, 0, 0],
          },
          emphasis: { focus: 'series' },
        },
        {
          name: '一次解决率',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.3,
          symbol: 'circle',
          symbolSize: isMobile ? 6 : 7,
          data: data.productLines.map((p) => p.firstFixRate),
          lineStyle: { color: OA_CHART_COLORS.emerald, width: 2.2 },
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 2 },
          emphasis: { focus: 'series' },
        },
      ],
    };
  }, [data, isMobile]);

  const donutData = useMemo(
    () =>
      (data?.issueTypes || []).map((item) => ({
        name: item.name,
        value: item.value,
        color: item.color,
      })),
    [data]
  );

  if (!data) {
    return (
      <PageShell>
        {failed ? (
          <div role="alert" className="flex items-center gap-3 p-6 text-sm text-slate-600">
            交付服务分析加载失败
            <button className="oa-btn-subtle" onClick={() => setRetry(n => n + 1)}>重试</button>
          </div>
        ) : <div className="p-6 text-xs text-slate-500">正在加载服务效能数据...</div>}
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 顶部 4 栏核心服务效能指标带（手机/平板竖屏 2×2 紧凑矩阵，桌面 4 栏） */}
      <MetricBand cols={4} className="[&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4">
        <MetricTile
          label={data.orderStats ? '交付与测试总量' : '服务总量'}
          value={data.summary.totalServices}
          unit="项"
          trend={`${data.summary.momGrowthPct >= 0 ? '+' : ''}${data.summary.momGrowthPct}%`}
          trendUp={data.summary.momGrowthPct >= 0}
          sparkline={isMobile ? undefined : monthlyTotals}
          subLabel={`近 ${data.months.length} 月累计`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label={data.orderStats ? '交付完成率' : '交付一次终验率'}
          value={data.summary.deliveryTotalCount ? `${data.summary.firstPassAcceptanceRate}%` : '—'}
          subLabel={`累计交付 ${data.summary.deliveryTotalCount} 单`}
          progress={data.summary.firstPassAcceptanceRate}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label={data.orderStats ? '未解决风险' : '工单平均闭环时长'}
          value={data.orderStats?.activeRisks ?? data.summary.avgClosureHours}
          unit={data.orderStats ? '项' : 'h'}
          subLabel={data.orderStats ? undefined : `SLA 达标 ${data.summary.slaComplianceRate}%`}
          icon={<Clock3 className="h-3.5 w-3.5" />}
          tone="teal"
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="客户满意度"
          value={
            data.orderStats?.reviewCount === 0 ? '—' : Number.isFinite(data.summary.avgSatisfaction)
              ? data.summary.avgSatisfaction.toFixed(2)
              : '0.00'
          }
          unit="/ 5.0"
          subLabel={data.orderStats ? `${data.orderStats.reviewCount} 条评价` : '交付与服务评分'}
          icon={<Star className="h-3.5 w-3.5" />}
          tone="amber"
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
      </MetricBand>

      {/* 单行/双行自适应筛选工具条 */}
      <FilterToolbar>
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center justify-between gap-2">
            <SegmentedTabs
              layoutId="del-ana-range"
              value={range}
              onChange={(v) => setRange(v as AnalyticsTimeRange)}
              options={TIME_RANGE_OPTIONS}
              className="!flex-nowrap"
            />
          </div>
          <div className="-mx-1 overflow-x-auto px-1 no-scrollbar md:mx-0 md:overflow-visible md:px-0">
            <FilterPillGroup
              layoutId="del-ana-scope"
              value={serviceMode}
              onChange={(v) => setServiceMode(v as AnalyticsServiceScope)}
              options={SERVICE_SCOPE_OPTIONS}
              className="!flex-nowrap w-max md:w-auto md:!flex-wrap"
            />
          </div>
        </div>
      </FilterToolbar>

      <div className="space-y-4 px-3.5 py-3.5 sm:px-4 sm:py-4 lg:px-6">
        {/* 第一排：月度服务趋势 + 问题类型分布 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="月度服务趋势"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
            className={`${data.issueTypes.length ? 'lg:col-span-7' : 'lg:col-span-12'} [&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5`}
          >
            <EChart option={trendChartOption} height={isMobile ? 255 : isTablet ? 270 : 312} />
          </SurfaceCard>

          {data.issueTypes.length > 0 && <SurfaceCard
            title="问题类型分布"
            icon={<PieChartIcon className="h-3.5 w-3.5" />}
            tone="teal"
            className="lg:col-span-5 [&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5"
          >
            <div className="flex flex-col justify-between gap-3">
              <div className="flex justify-center pt-1">
                <DonutBreakdown
                  data={donutData}
                  centerValue={data.summary.totalTickets}
                  centerLabel="工单总数"
                  unit="单"
                  layout={stackDonut ? 'stacked' : 'side'}
                  ringSize={isMobile ? 132 : stackDonut ? 132 : 148}
                  className="w-full justify-center"
                />
              </div>
              <div className="border-t border-[#EDF2F7] pt-2">
                <div className="grid grid-cols-12 pb-1 text-[11px] font-medium text-slate-400">
                  <span className="col-span-6">处理效能明细</span>
                  <span className="col-span-3 text-right">平均耗时</span>
                  <span className="col-span-3 text-right">一次解决</span>
                </div>
                <div className="divide-y divide-[#F1F5F9]">
                  {data.issueTypes.map((it) => (
                    <div
                      key={it.name}
                      className="grid grid-cols-12 items-center py-1.5 text-[11.5px] sm:text-xs tabular-nums"
                    >
                      <span className="col-span-6 flex min-w-0 items-center gap-1.5 font-medium text-slate-700">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: it.color }}
                        />
                        <span className="truncate">{it.name}</span>
                      </span>
                      <span className="col-span-3 text-right text-slate-600">
                        {Number.isFinite(it.avgHours) ? it.avgHours : 0}h
                      </span>
                      <span className="col-span-3 text-right font-semibold text-[#0F8A5F]">
                        {Number.isFinite(it.firstFixRate) ? it.firstFixRate : 0}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </SurfaceCard>}
        </div>

        {/* 第二排：产品线服务效能分析（官方品牌 Logo + 双轴图表） */}
        {data.productLines.length > 0 && <SurfaceCard
          title="产品线服务效能"
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone="violet"
          className="[&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5"
        >
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:divide-x lg:divide-[#EDF2F7]">
            <div className="lg:col-span-7">
              <EChart
                option={productLineChartOption}
                height={isMobile ? 225 : isTablet ? 245 : 248}
              />
            </div>
            <div className="lg:col-span-5 lg:pl-5">
              <div className="grid grid-cols-12 pb-2 text-[11px] font-medium text-slate-400">
                <span className="col-span-5 sm:col-span-4">原厂产品线</span>
                <span className="col-span-3 text-right">交付/工单</span>
                <span className="col-span-2 text-right">均耗</span>
                <span className="col-span-2 sm:col-span-3 text-right">满意度</span>
              </div>
              <div className="divide-y divide-[#EDF2F7]">
                {data.productLines.map((item) => (
                  <div
                    key={item.brand}
                    className="grid grid-cols-12 items-center gap-1 py-2.5 text-[11.5px] sm:text-xs tabular-nums"
                  >
                    <div className="col-span-5 sm:col-span-4 flex min-w-0 items-center overflow-hidden">
                      <VendorLogo brand={item.brand} size="xs" variant="pill" />
                    </div>
                    <div className="col-span-3 text-right font-medium text-slate-700 whitespace-nowrap">
                      <span className="font-semibold text-[#2356D8]">{item.deliveryCount}</span>
                      <span className="mx-0.5 text-slate-300">/</span>
                      <span>{item.ticketCount}</span>
                    </div>
                    <div className="col-span-2 text-right text-slate-600 whitespace-nowrap">
                      {item.avgClosureHours}h
                    </div>
                    <div className="col-span-2 sm:col-span-3 flex justify-end">
                      <StarRatingChip
                        score={item.satisfaction}
                        className="font-semibold text-slate-800"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </SurfaceCard>}

        {/* 第三排：月度交付量矩阵（手机支持摘要卡 / 冻结首列矩阵一键切换；平板与桌面保持完整矩阵） */}
        <SurfaceCard
          title="月度交付量矩阵"
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="emerald"
          noPadding
          extra={
            <div className="md:hidden">
              <SegmentedTabs
                layoutId="del-matrix-view-mobile"
                value={matrixDisplay}
                onChange={(v) => setMatrixDisplay(v as 'summary' | 'table')}
                options={[
                  { value: 'summary', label: '摘要' },
                  { value: 'table', label: '矩阵' },
                ]}
                className="!flex-nowrap"
              />
            </div>
          }
        >
          {/* 手机端精简摘要视图 */}
          {matrixDisplay === 'summary' && (
            <div className="divide-y divide-[#EDF2F7] md:hidden">
              {data.matrixRows.map((row) => {
                const recentMonths = data.months.slice(-3);
                const recentVals = row.vals.slice(-3);
                return (
                  <div key={row.key} className="px-3.5 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-2 font-semibold text-slate-900">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="truncate">{row.name}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-2 tabular-nums">
                        <span
                          className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
                            row.momPct >= 0
                              ? 'bg-emerald-50 text-[#0F8A5F]'
                              : 'bg-rose-50 text-[#DC2626]'
                          }`}
                        >
                          {row.momPct >= 0 ? '+' : ''}
                          {row.momPct}%
                        </span>
                        <span className="text-[14px] font-bold text-slate-900">{row.total}</span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5">
                      <div className="grid flex-1 grid-cols-3 gap-1.5 text-[11px] tabular-nums">
                        {recentMonths.map((m, idx) => (
                          <div key={m} className="min-w-0">
                            <div className="text-[10px] text-slate-400">{m}</div>
                            <div className="font-semibold text-slate-800">{recentVals[idx] ?? 0}</div>
                          </div>
                        ))}
                      </div>
                      <Sparkline data={row.vals} color={row.color} width={64} height={20} />
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center justify-between bg-[#F8FAFC] px-3.5 py-3 text-xs tabular-nums">
                <span className="font-semibold text-slate-900">月度总计</span>
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
                      data.summary.momGrowthPct >= 0
                        ? 'bg-emerald-50 text-[#0F8A5F]'
                        : 'bg-rose-50 text-[#DC2626]'
                    }`}
                  >
                    {data.summary.momGrowthPct >= 0 ? '+' : ''}
                    {data.summary.momGrowthPct}%
                  </span>
                  <span className="text-[15px] font-bold text-[#2356D8]">
                    {data.summary.totalServices}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 完整冻结首列矩阵表（桌面/平板常驻，手机端切换至「矩阵」可见） */}
          <div className={matrixDisplay === 'summary' ? 'hidden md:block' : 'block'}>
            <div className="overflow-x-auto">
              <table className="oa-table min-w-[700px] text-xs">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 whitespace-nowrap bg-[#FAFBFD] px-4 py-2.5 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:px-5">
                      服务项
                    </th>
                    {data.months.map((m) => (
                      <th key={m} className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        {m}
                      </th>
                    ))}
                    <th className="whitespace-nowrap px-3 py-2.5 text-center">趋势</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">环比</th>
                    <th className="whitespace-nowrap px-4 py-2.5 text-right text-slate-800 lg:px-5">
                      合计
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.matrixRows.map((row) => {
                    const rowMax = row.vals.length ? Math.max(...row.vals) : 0;
                    const rowMin = row.vals.length ? Math.min(...row.vals) : 0;
                    return (
                      <tr key={row.key} className="oa-row">
                        <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-4 py-2.5 font-semibold text-slate-800 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:px-5">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: row.color }}
                            />
                            <span>{row.name}</span>
                          </span>
                        </td>
                        {row.vals.map((v, i) => {
                          const ratio = rowMax > rowMin ? (v - rowMin) / (rowMax - rowMin) : 0;
                          const heatCls =
                            ratio >= 0.85
                              ? 'bg-[#EEF3FF] font-bold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70'
                              : ratio >= 0.55
                              ? 'bg-[#F5F8FF] font-medium text-slate-800'
                              : 'text-slate-600';
                          return (
                            <td key={i} className="px-2 py-2.5 text-right tabular-nums">
                              <span
                                className={`inline-block min-w-[32px] rounded-md px-2 py-0.5 text-right ${heatCls}`}
                              >
                                {v}
                              </span>
                            </td>
                          );
                        })}
                        <td className="px-3 py-2 text-center">
                          <div className="inline-flex items-center justify-center">
                            <Sparkline data={row.vals} color={row.color} width={72} height={22} />
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          <span
                            className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
                              row.momPct >= 0
                                ? 'bg-emerald-50 text-[#0F8A5F]'
                                : 'bg-rose-50 text-[#DC2626]'
                            }`}
                          >
                            {row.momPct >= 0 ? '+' : ''}
                            {row.momPct}%
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold tabular-nums text-slate-900 lg:px-5">
                          {row.total}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-[#F8FAFC] px-4 py-3 font-semibold text-slate-900 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:px-5">
                      月度总计
                    </td>
                    {monthlyTotals.map((total, i) => (
                      <td
                        key={i}
                        className="px-2.5 py-3 text-right font-semibold tabular-nums text-slate-900"
                      >
                        {total}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-center">
                      <div className="inline-flex items-center justify-center">
                        <Sparkline data={monthlyTotals} color="#2356D8" width={72} height={22} />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      <span
                        className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
                          data.summary.momGrowthPct >= 0
                            ? 'bg-emerald-50 text-[#0F8A5F]'
                            : 'bg-rose-50 text-[#DC2626]'
                        }`}
                      >
                        {data.summary.momGrowthPct >= 0 ? '+' : ''}
                        {data.summary.momGrowthPct}%
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-[#2356D8] lg:px-5">
                      {data.summary.totalServices}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </SurfaceCard>
      </div>
    </PageShell>
  );
};
