import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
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
  const { getVisibleHubRows } = useOAStore();
  const deliveryRows = getVisibleHubRows('projectDelivery');
  const testRows = getVisibleHubRows('projectTest');
  const serviceRows = getVisibleHubRows('serviceManage');

  const fallbackRef = useRef({ deliveryRows, testRows, serviceRows });
  fallbackRef.current = { deliveryRows, testRows, serviceRows };

  const [range, setRange] = useState<AnalyticsTimeRange>('6m');
  const [serviceMode, setServiceMode] = useState<AnalyticsServiceScope>('全部');
  const [data, setData] = useState<DeliveryServiceAnalyticsData | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;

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
        // 请求取消时静默忽略
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [range, serviceMode, deliveryRows.length, testRows.length, serviceRows.length]);

  const monthlyTotals = useMemo(() => {
    if (!data) return [];
    return data.months.map((_, i) =>
      data.matrixRows.reduce((sum, row) => sum + (row.vals[i] || 0), 0)
    );
  }, [data]);

  const trendChartOption: EChartsOption = useMemo(() => {
    if (!data) return {};
    return {
      tooltip: createRichAxisTooltip({
        unit: ' 项',
        pointerType: 'shadow',
        showTotal: true,
        totalLabel: '月度服务总量',
      }),
      legend: {
        bottom: 0,
        itemGap: 16,
        icon: 'roundRect',
        itemWidth: 10,
        itemHeight: 8,
        textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: { left: 8, right: 16, top: 18, bottom: 34, containLabel: true },
      xAxis: {
        type: 'category',
        data: data.months,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        {
          name: '项目交付',
          type: 'bar',
          stack: 'srv',
          barMaxWidth: 24,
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
          barMaxWidth: 24,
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
          barMaxWidth: 24,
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
          barMaxWidth: 24,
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
      ],
    };
  }, [data]);

  const productLineChartOption: EChartsOption = useMemo(() => {
    if (!data) return {};
    const brands = data.productLines.map((p) => p.brand);
    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (val, name) => (name === '一次解决率' ? `${val}%` : `${val} 单`),
      }),
      legend: {
        bottom: 0,
        itemGap: 18,
        icon: 'roundRect',
        itemWidth: 10,
        itemHeight: 8,
        textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: { left: 8, right: 12, top: 20, bottom: 34, containLabel: true },
      xAxis: {
        type: 'category',
        data: brands,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.inkSecondary, fontSize: 11.5, fontWeight: 500 },
      },
      yAxis: [
        {
          type: 'value',
          axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11 },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          min: 80,
          max: 100,
          axisLabel: {
            color: OA_CHART_COLORS.muted,
            fontSize: 11,
            formatter: '{value}%',
          },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '项目交付',
          type: 'bar',
          barMaxWidth: 20,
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
          barMaxWidth: 20,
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
          symbolSize: 7,
          data: data.productLines.map((p) => p.firstFixRate),
          lineStyle: { color: OA_CHART_COLORS.emerald, width: 2.2 },
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 2 },
          emphasis: { focus: 'series' },
        },
      ],
    };
  }, [data]);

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
        <div className="p-6 text-xs text-slate-400">正在加载服务效能数据...</div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 顶部 4 栏核心服务效能指标带 */}
      <MetricBand cols={4}>
        <MetricTile
          label="累计服务总量"
          value={data.summary.totalServices}
          unit="项"
          trend={`${data.summary.momGrowthPct >= 0 ? '+' : ''}${data.summary.momGrowthPct}%`}
          trendUp={data.summary.momGrowthPct >= 0}
          sparkline={monthlyTotals}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="交付一次终验率"
          value={`${data.summary.firstPassAcceptanceRate}%`}
          unit={`交付 ${data.summary.deliveryTotalCount} 单`}
          progress={data.summary.firstPassAcceptanceRate}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="工单平均闭环时长"
          value={data.summary.avgClosureHours}
          unit={`h · SLA ${data.summary.slaComplianceRate}%`}
          icon={<Clock3 className="h-3.5 w-3.5" />}
          tone="teal"
        />
        <MetricTile
          label="客户五维满意度"
          value={
            Number.isFinite(data.summary.avgSatisfaction)
              ? data.summary.avgSatisfaction.toFixed(2)
              : '0.00'
          }
          unit="/ 5.0"
          icon={<Star className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      {/* 单行筛选工具条 */}
      <FilterToolbar>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            layoutId="del-ana-range"
            value={range}
            onChange={(v) => setRange(v as AnalyticsTimeRange)}
            options={TIME_RANGE_OPTIONS}
          />
          <FilterPillGroup
            layoutId="del-ana-scope"
            value={serviceMode}
            onChange={(v) => setServiceMode(v as AnalyticsServiceScope)}
            options={SERVICE_SCOPE_OPTIONS}
          />
        </div>
      </FilterToolbar>

      <div className="space-y-4 px-4 py-4 lg:px-6">
        {/* 第一排：月度服务趋势 + 问题类型分布 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="月度服务趋势"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-7"
          >
            <EChart option={trendChartOption} height={312} />
          </SurfaceCard>

          <SurfaceCard
            title="问题类型分布"
            icon={<PieChartIcon className="h-3.5 w-3.5" />}
            tone="teal"
            className="lg:col-span-5"
          >
            <div className="flex flex-col justify-between gap-3">
              <div className="flex justify-center pt-1">
                <DonutBreakdown
                  data={donutData}
                  centerValue={data.summary.totalTickets}
                  centerLabel="工单总数"
                  unit="单"
                  layout="side"
                  ringSize={148}
                  className="w-full justify-center"
                />
              </div>
              <div className="border-t border-[#EDF2F7] pt-2">
                <div className="grid grid-cols-12 pb-1 text-[11px] font-medium text-slate-400">
                  <span className="col-span-5">类型</span>
                  <span className="col-span-2 text-right">占比</span>
                  <span className="col-span-2 text-right">均耗</span>
                  <span className="col-span-3 text-right">一次解决</span>
                </div>
                <div className="divide-y divide-[#F1F5F9]">
                  {data.issueTypes.map((it) => (
                    <div
                      key={it.name}
                      className="grid grid-cols-12 items-center py-1.5 text-xs tabular-nums"
                    >
                      <span className="col-span-5 flex items-center gap-1.5 truncate font-medium text-slate-700">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: it.color }}
                        />
                        <span className="truncate">{it.name}</span>
                      </span>
                      <span className="col-span-2 text-right text-slate-500">
                        {Number.isFinite(it.sharePct) ? it.sharePct : 0}%
                      </span>
                      <span className="col-span-2 text-right text-slate-600">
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
          </SurfaceCard>
        </div>

        {/* 第二排：产品线服务效能分析（官方品牌 Logo + 双轴图表） */}
        <SurfaceCard
          title="产品线服务效能"
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone="violet"
        >
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:divide-x lg:divide-[#EDF2F7]">
            <div className="lg:col-span-7">
              <EChart option={productLineChartOption} height={248} />
            </div>
            <div className="lg:col-span-5 lg:pl-5">
              <div className="grid grid-cols-12 pb-2 text-[11px] font-medium text-slate-400">
                <span className="col-span-4">原厂产品线</span>
                <span className="col-span-3 text-right">交付 / 工单</span>
                <span className="col-span-2 text-right">均耗</span>
                <span className="col-span-3 text-right">满意度</span>
              </div>
              <div className="divide-y divide-[#EDF2F7]">
                {data.productLines.map((item) => (
                  <div
                    key={item.brand}
                    className="grid grid-cols-12 items-center py-2.5 text-xs tabular-nums"
                  >
                    <div className="col-span-4 flex items-center">
                      <VendorLogo brand={item.brand} size="xs" variant="pill" />
                    </div>
                    <div className="col-span-3 text-right font-medium text-slate-700">
                      <span className="font-semibold text-[#2356D8]">{item.deliveryCount}</span>
                      <span className="mx-1 text-slate-300">/</span>
                      <span>{item.ticketCount}</span>
                    </div>
                    <div className="col-span-2 text-right text-slate-600">
                      {item.avgClosureHours}h
                    </div>
                    <div className="col-span-3 flex justify-end">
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
        </SurfaceCard>

        {/* 第三排：月度交付量矩阵 */}
        <SurfaceCard
          title="月度交付量矩阵"
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="emerald"
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[760px] text-xs">
              <thead>
                <tr>
                  <th className="px-5 py-2.5">服务项</th>
                  {data.months.map((m) => (
                    <th key={m} className="px-2.5 py-2.5 text-right">
                      {m}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-center">趋势</th>
                  <th className="px-3 py-2.5 text-right">环比</th>
                  <th className="px-5 py-2.5 text-right text-slate-800">合计</th>
                </tr>
              </thead>
              <tbody>
                {data.matrixRows.map((row) => {
                  const rowMax = row.vals.length ? Math.max(...row.vals) : 0;
                  const rowMin = row.vals.length ? Math.min(...row.vals) : 0;
                  return (
                    <tr key={row.key} className="oa-row">
                      <td className="px-5 py-2.5 font-semibold text-slate-800">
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
                      <td className="px-5 py-2.5 text-right font-bold tabular-nums text-slate-900">
                        {row.total}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="px-5 py-3 font-semibold text-slate-900">月度总计</td>
                  {monthlyTotals.map((total, i) => (
                    <td key={i} className="px-2.5 py-3 text-right font-semibold tabular-nums text-slate-900">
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
                  <td className="px-5 py-3 text-right font-bold tabular-nums text-[#2356D8]">
                    {data.summary.totalServices}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </SurfaceCard>
      </div>
    </PageShell>
  );
};
