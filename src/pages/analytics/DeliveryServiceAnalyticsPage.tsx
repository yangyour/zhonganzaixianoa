import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption, SeriesOption } from 'echarts';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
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
  createRichAxisTooltip,
  glowLineStyle,
  vGradient,
} from '@/components/common/EChart';
import { useNavigate } from 'react-router-dom';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { StarRatingChip } from '@/components/common/VisualBadges';
import { Sparkline } from '@/components/ui/DataVizKit';
import {
  AvatarChip,
  DataTableCard,
  EmptyState,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { CodeChip, TableFooter } from '@/components/ui/TableKit';
import { useViewport } from '@/hooks/useViewport';
import {
  getDeliveryPortalOverview,
  getDeliveryServiceAnalytics,
  type AnalyticsServiceScope,
  type AnalyticsTimeRange,
  type DeliveryPortalOverview,
  type DeliveryServiceAnalyticsData,
} from '@/services/api/delivery.api';
import { IS_DMP } from '@/config/productLine';
import { useOAStore } from '@/store/OAStoreContext';

const TIME_RANGE_OPTIONS: { value: AnalyticsTimeRange; label: string }[] = [
  { value: 'quarter', label: '近 3 月' },
  { value: '6m', label: '近 6 月' },
  { value: '12m', label: '近 12 月' },
];

const SERVICE_SCOPE_OPTIONS: { value: AnalyticsServiceScope; label: string }[] = IS_DMP
  ? [
      { value: '全部', label: '全部服务' },
      { value: '总代服务', label: '总代服务' },
      { value: '服务中心', label: '服务中心' },
      { value: '渠道服务', label: '渠道服务' },
      { value: '原厂服务', label: '原厂服务' },
      { value: '无服务', label: '无服务' },
    ]
  : [
      { value: '全部', label: '全部服务' },
      { value: '服务中心', label: '服务中心' },
      { value: '原厂服务', label: '原厂服务' },
      { value: '无服务', label: '无服务' },
    ];

export const DeliveryServiceAnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const { isMobile, isTablet } = useViewport();
  const { getVisibleHubRows, isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const deliveryRows = getVisibleHubRows('projectDelivery');
  const testRows = getVisibleHubRows('projectTest');
  const serviceRows = getVisibleHubRows('serviceManage');

  const fallbackRef = useRef({ deliveryRows, testRows, serviceRows });
  fallbackRef.current = { deliveryRows, testRows, serviceRows };

  const [range, setRange] = useState<AnalyticsTimeRange>('6m');
  const [serviceMode, setServiceMode] = useState<AnalyticsServiceScope>('全部');
  const [regionFilter, setRegionFilter] = useState<string>('全部');
  const [ownerFilter, setOwnerFilter] = useState<string>('全部');
  const [matrixDisplay, setMatrixDisplay] = useState<'summary' | 'table'>('summary');
  const [data, setData] = useState<DeliveryServiceAnalyticsData | null>(null);
  const [portalData, setPortalData] = useState<DeliveryPortalOverview | null>(null);
  const [updating, setUpdating] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [hiddenTrendKeys, setHiddenTrendKeys] = useState<string[]>([]);
  const [hoveredTrendKey, setHoveredTrendKey] = useState<string | null>(null);
  const [hoveredIssue, setHoveredIssue] = useState<string | null>(null);
  const [hoveredBrand, setHoveredBrand] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setFailed(false);
    setUpdating(true);

    Promise.all([
      getDeliveryServiceAnalytics(
        { range, serviceMode },
        {
          fallbackDeliveryRows: fallbackRef.current.deliveryRows,
          fallbackTestRows: fallbackRef.current.testRows,
          fallbackServiceRows: fallbackRef.current.serviceRows,
          signal: controller.signal,
        }
      ),
      getDeliveryPortalOverview({ range, serviceMode, region: regionFilter, owner: ownerFilter }, controller.signal),
    ])
      .then(([res, portal]) => {
        if (alive) {
          setData(res);
          setPortalData(portal);
        }
      })
      .catch(() => {
        if (alive) {
          setData(null);
          setPortalData(null);
          setFailed(true);
        }
      })
      .finally(() => { if (alive) setUpdating(false); });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [range, serviceMode, regionFilter, ownerFilter, retry, deliveryRows.length, testRows.length, serviceRows.length]);

  const monthlyTotals = useMemo(() => {
    if (!data) return [];
    return data.months.map((_, i) =>
      data.matrixRows.reduce((sum, row) => sum + (row.vals[i] || 0), 0)
    );
  }, [data]);

  const trendLegendItems = useMemo(() => {
    if (!data) return [];
    const sum = (arr: number[]) => arr.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
    return [
      { key: 'delivery', name: '项目交付', color: '#2356D8', total: sum(data.trendSeries.delivery), isLine: false },
      { key: 'pocTest', name: 'POC 测试', color: '#4338CA', total: sum(data.trendSeries.pocTest), isLine: false },
      { key: 'inspection', name: '客户巡检', color: '#0F8A5F', total: sum(data.trendSeries.inspection), isLine: false },
      { key: 'ticket400', name: '400 工单', color: '#0E7490', total: sum(data.trendSeries.ticket400), isLine: false },
      { key: 'techExchange', name: '技术交流', color: '#D97706', total: sum(data.trendSeries.techExchange), isLine: true },
    ];
  }, [data]);

  const toggleTrendSeries = (key: string) => {
    setHiddenTrendKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= trendLegendItems.length - 1) return prev;
      return [...prev, key];
    });
  };

  const trendChartOption: EChartsOption = useMemo(() => {
    if (!data) return {};
    const denseMonths = isMobile && data.months.length > 6;
    const isVisible = (k: string) => !hiddenTrendKeys.includes(k);

    const barDefs = [
      {
        key: 'delivery',
        name: '项目交付',
        data: data.trendSeries.delivery,
        grad: vGradient('#2356D8', '#4C7CF3'),
        shadow: 'rgba(35,86,216,0.28)',
      },
      {
        key: 'pocTest',
        name: 'POC 测试',
        data: data.trendSeries.pocTest,
        grad: vGradient('#4338CA', '#6366F1'),
        shadow: 'rgba(67,56,202,0.26)',
      },
      {
        key: 'inspection',
        name: '客户巡检',
        data: data.trendSeries.inspection,
        grad: vGradient('#0F8A5F', '#22B07D'),
        shadow: 'rgba(15,138,95,0.26)',
      },
      {
        key: 'ticket400',
        name: '400 工单',
        data: data.trendSeries.ticket400,
        grad: vGradient('#0E7490', '#22B8CF'),
        shadow: 'rgba(14,116,144,0.26)',
      },
    ].filter((b) => b.data.length > 0 && isVisible(b.key));

    const visibleStackTotals = data.months.map((_, i) =>
      barDefs.reduce((acc, b) => acc + (Number(b.data[i]) || 0), 0)
    );
    const maxStack = Math.max(
      ...visibleStackTotals,
      ...(isVisible('techExchange') ? data.trendSeries.techExchange : [0]),
      10
    );
    const yStep = maxStack <= 40 ? 10 : maxStack <= 100 ? 20 : maxStack <= 200 ? 40 : 50;
    const yMax = Math.ceil((maxStack * 1.09) / yStep) * yStep;

    const barSeries: SeriesOption[] = barDefs.map((b, idx) => {
      const isTop = idx === barDefs.length - 1;
      const isDim = hoveredTrendKey !== null && hoveredTrendKey !== b.key;
      const isHi = hoveredTrendKey === b.key;
      return {
        name: b.name,
        type: 'bar',
        stack: 'srv',
        barMaxWidth: isMobile ? 18 : 26,
        data: b.data,
        itemStyle: {
          color: b.grad,
          borderColor: '#FFFFFF',
          borderWidth: 2,
          borderRadius: 5,
          opacity: isDim ? 0.25 : 1,
          shadowBlur: isHi ? 12 : 0,
          shadowColor: b.shadow,
        },
        label: isTop
          ? {
              show: true,
              position: 'top',
              distance: 6,
              formatter: (p: { dataIndex?: number }) => {
                const t = visibleStackTotals[p.dataIndex ?? 0] ?? 0;
                return t > 0 ? String(t) : '';
              },
              fontSize: isMobile ? 10 : 11,
              fontWeight: 700,
              color: '#334155',
            }
          : { show: false },
        emphasis: {
          focus: 'series',
          itemStyle: { shadowBlur: 14, shadowColor: b.shadow },
        },
        blur: { itemStyle: { opacity: 0.24 } },
      };
    });

    const lineSeries: SeriesOption[] =
      isVisible('techExchange') && data.trendSeries.techExchange.length > 0
        ? [
            {
              name: '技术交流',
              type: 'line',
              z: 10,
              smooth: 0.36,
              showSymbol: true,
              symbol: 'circle',
              symbolSize: hoveredTrendKey === 'techExchange' ? 8.5 : 6.5,
              data: data.trendSeries.techExchange,
              lineStyle: {
                ...glowLineStyle(OA_CHART_COLORS.amber, hoveredTrendKey === 'techExchange' ? 3 : 2.5),
                opacity: hoveredTrendKey !== null && hoveredTrendKey !== 'techExchange' ? 0.28 : 1,
              },
              itemStyle: {
                color: OA_CHART_COLORS.amber,
                borderColor: '#FFFFFF',
                borderWidth: 2,
                shadowBlur: 7,
                shadowColor: 'rgba(217,119,6,0.45)',
                opacity: hoveredTrendKey !== null && hoveredTrendKey !== 'techExchange' ? 0.28 : 1,
              },
              emphasis: { focus: 'series', scale: 1.25 },
              blur: { lineStyle: { opacity: 0.22 }, itemStyle: { opacity: 0.22 } },
            },
          ]
        : [];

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
      legend: { show: false },
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 8 : 14,
        top: isMobile ? 22 : 26,
        bottom: isMobile ? 10 : 8,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: data.months,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#475569',
          fontSize: isMobile ? 10.5 : 11.5,
          fontWeight: 500,
          margin: 10,
          interval: denseMonths ? 1 : 0,
          rotate: denseMonths ? 28 : 0,
        },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yMax,
        interval: yStep,
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11 },
      },
      series: [...barSeries, ...lineSeries],
    };
  }, [data, isMobile, hiddenTrendKeys, hoveredTrendKey]);

  const productLineChartOption: EChartsOption = useMemo(() => {
    if (!data) return {};
    const brands = data.productLines.map((p) => p.brand);
    const maxCnt = Math.max(
      ...data.productLines.map((p) => Math.max(p.deliveryCount, p.ticketCount)),
      10
    );
    const cntStep = maxCnt <= 20 ? 5 : maxCnt <= 60 ? 15 : 25;
    const cntMax = Math.ceil((maxCnt * 1.18) / cntStep) * cntStep;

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
        itemGap: isMobile ? 14 : 22,
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: '#475569', fontWeight: 500 },
      },
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 6 : 12,
        top: isMobile ? 22 : 28,
        bottom: isMobile ? 34 : 36,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: brands,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: OA_CHART_COLORS.ink,
          fontSize: isMobile ? 10.5 : 11.5,
          fontWeight: 600,
          margin: 10,
          interval: 0,
          rotate: isMobile && brands.length > 5 ? 24 : 0,
        },
      },
      yAxis: [
        {
          type: 'value',
          min: 0,
          max: cntMax,
          interval: cntStep,
          axisLabel: { color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11 },
        },
        {
          type: 'value',
          min: 80,
          max: 100,
          interval: 5,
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
          barMaxWidth: isMobile ? 15 : 22,
          barGap: '22%',
          itemStyle: {
            color: vGradient('#2356D8', '#5280F5'),
            borderRadius: [7, 7, 2, 2],
          },
          data: data.productLines.map((p) => {
            const isDim = hoveredBrand !== null && hoveredBrand !== p.brand;
            const isHi = hoveredBrand === p.brand;
            return {
              value: p.deliveryCount,
              itemStyle: {
                color: vGradient('#2356D8', '#5280F5'),
                borderRadius: [7, 7, 2, 2],
                opacity: isDim ? 0.28 : 1,
                shadowBlur: isHi ? 14 : 0,
                shadowColor: 'rgba(35,86,216,0.34)',
              },
            };
          }),
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 14, shadowColor: 'rgba(35,86,216,0.3)' },
          },
          blur: { itemStyle: { opacity: 0.26 } },
        },
        {
          name: '400 工单',
          type: 'bar',
          barMaxWidth: isMobile ? 15 : 22,
          itemStyle: {
            color: vGradient('#60A5FA', '#BFDBFE'),
            borderRadius: [7, 7, 2, 2],
          },
          data: data.productLines.map((p) => {
            const isDim = hoveredBrand !== null && hoveredBrand !== p.brand;
            const isHi = hoveredBrand === p.brand;
            return {
              value: p.ticketCount,
              itemStyle: {
                color: vGradient('#60A5FA', '#BFDBFE'),
                borderRadius: [7, 7, 2, 2],
                opacity: isDim ? 0.28 : 1,
                shadowBlur: isHi ? 12 : 0,
                shadowColor: 'rgba(96,165,250,0.34)',
              },
            };
          }),
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(96,165,250,0.3)' },
          },
          blur: { itemStyle: { opacity: 0.26 } },
        },
        {
          name: '一次解决率',
          type: 'line',
          yAxisIndex: 1,
          z: 10,
          smooth: 0.34,
          showSymbol: true,
          symbol: 'circle',
          symbolSize: isMobile ? 6.5 : 8,
          data: data.productLines.map((p) => p.firstFixRate),
          lineStyle: glowLineStyle(OA_CHART_COLORS.emerald, 2.5),
          itemStyle: {
            color: OA_CHART_COLORS.emerald,
            borderColor: '#FFFFFF',
            borderWidth: 2,
            shadowBlur: 7,
            shadowColor: 'rgba(15,138,95,0.45)',
          },
          label: {
            show: !isMobile,
            position: 'top',
            distance: 6,
            formatter: (p: { value?: unknown }) => `${Number(p.value ?? 0).toFixed(1)}%`,
            fontSize: 10.5,
            fontWeight: 700,
            color: '#0F8A5F',
            backgroundColor: 'rgba(255,255,255,0.88)',
            borderRadius: 99,
            padding: [1, 5],
          },
          emphasis: { focus: 'series', scale: 1.2 },
          blur: { lineStyle: { opacity: 0.25 } },
        },
      ],
    };
  }, [data, isMobile, hoveredBrand]);

  const productLineEvents = useMemo(
    () => ({
      mouseover: (params: unknown) => {
        const name = (params as { name?: string })?.name;
        if (name) setHoveredBrand(name);
      },
      mouseout: () => setHoveredBrand(null),
    }),
    []
  );

  const donutData = useMemo(
    () =>
      (data?.issueTypes || []).map((item) => ({
        name: item.name,
        value: item.value,
        color: item.color,
      })),
    [data]
  );

  const portalServiceDonut = useMemo(
    () =>
      (portalData?.byServiceType || []).map((item) => ({
        name: item.name,
        value: item.count,
        color: item.color,
      })),
    [portalData]
  );

  const portalStageOption: EChartsOption = useMemo(() => {
    if (!portalData) return {};
    return {
      tooltip: { ...createRichAxisTooltip({ unit: ' 单', pointerType: 'shadow' }), confine: true },
      grid: { left: 8, right: 12, top: 24, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: portalData.byStage.map((s) => s.stage),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#475569', fontSize: 11, fontWeight: 500 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 10.5 },
      },
      series: [
        {
          name: channelEnabled ? '总代交付单' : '项目交付单',
          type: 'bar',
          barMaxWidth: 26,
          data: portalData.byStage.map((s) => ({
            value: s.count,
            itemStyle: {
              color: s.stage === '完成' ? vGradient('#0F8A5F', '#22B07D') : vGradient('#2356D8', '#5280F5'),
              borderRadius: [6, 6, 2, 2],
            },
          })),
          label: { show: true, position: 'top', fontSize: 11, fontWeight: 700, color: '#334155' },
        },
      ],
    };
  }, [portalData]);

  const overdueRiskOption: EChartsOption = useMemo(() => {
    if (!portalData) return {};
    return {
      tooltip: { ...createRichAxisTooltip({ unit: ' 单', pointerType: 'shadow' }), confine: true },
      grid: { left: 8, right: 12, top: 24, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: portalData.overdueRiskBuckets.map((b) => b.bucket),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#475569', fontSize: 11, fontWeight: 600 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 10.5 },
      },
      series: [
        {
          name: '交付项目数',
          type: 'bar',
          barMaxWidth: 32,
          data: portalData.overdueRiskBuckets.map((b) => ({
            value: b.count,
            itemStyle: { color: b.color, borderRadius: [6, 6, 2, 2] },
          })),
          label: { show: true, position: 'top', fontSize: 11, fontWeight: 700, color: '#334155' },
        },
      ],
    };
  }, [portalData]);

  const portalProductLineOption: EChartsOption = useMemo(() => {
    if (!portalData) return {};
    return {
      tooltip: { ...createRichAxisTooltip({ unit: ' 单', pointerType: 'shadow' }), confine: true },
      legend: {
        bottom: 0,
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        textStyle: { fontSize: 11, color: '#475569' },
      },
      grid: { left: 8, right: 12, top: 22, bottom: 32, containLabel: true },
      xAxis: {
        type: 'category',
        data: portalData.byProductLine.map((p) => p.brand),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#334155', fontSize: 11, fontWeight: 600 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 10.5 },
      },
      series: [
        {
          name: '累计交付',
          type: 'bar',
          barMaxWidth: 22,
          data: portalData.byProductLine.map((p) => p.count),
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [6, 6, 2, 2] },
        },
        {
          name: '未完成',
          type: 'bar',
          barMaxWidth: 22,
          data: portalData.byProductLine.map((p) => p.unfinishedCount),
          itemStyle: { color: vGradient('#D97706', '#F59E0B'), borderRadius: [6, 6, 2, 2] },
        },
      ],
    };
  }, [portalData]);

  if (!data) {
    return (
      <PageShell>
        {failed ? (
          <div role="alert" className="flex items-center gap-3 p-6 text-sm text-slate-600">
            交付服务分析加载失败
            <button className="oa-btn-subtle" onClick={() => setRetry(n => n + 1)}>重试</button>
          </div>
        ) : <div role="status" className="p-6 text-xs text-slate-500">正在加载服务数据…</div>}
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
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              layoutId="del-ana-range"
              value={range}
              onChange={(v) => setRange(v as AnalyticsTimeRange)}
              options={TIME_RANGE_OPTIONS}
              className="!flex-nowrap"
            />
            <select
              aria-label="按大区筛选"
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              className="oa-input h-8 w-auto max-w-[45%] text-xs"
            >
              <option value="全部">全部大区</option>
              {(portalData?.regions || ['华南大区', '华东大区', '华北大区', '西南大区']).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <select
              aria-label="按负责人筛选"
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="oa-input h-8 w-auto max-w-[48%] text-xs"
            >
              <option value="全部">全部工程师</option>
              {(portalData?.owners || ['赵建国', '何志伟', '陈小龙', '周文涛', '林子轩']).map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </div>
          <div className="-mx-1 overflow-x-auto px-1 no-scrollbar lg:mx-0 lg:overflow-visible lg:px-0">
            <FilterPillGroup
              layoutId="del-ana-scope"
              value={serviceMode}
              onChange={(v) => setServiceMode(v as AnalyticsServiceScope)}
              options={SERVICE_SCOPE_OPTIONS}
              className="!flex-nowrap w-max lg:w-auto lg:!flex-wrap"
            />
          </div>
        </div>
      </FilterToolbar>
      {updating && <div role="status" aria-label="正在更新服务数据" className="h-0.5 animate-pulse bg-brand-200 motion-reduce:animate-none" />}

      <div className="space-y-4 px-3.5 py-3.5 sm:px-4 sm:py-4 lg:px-6">
        {/* 总代项目交付门户：5 类服务模式占比 + 总代阶段分布 + 升级原厂 */}
        {portalData && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <SurfaceCard
              title="交付服务类型占比"
              icon={<PieChartIcon className="h-3.5 w-3.5" />}
              tone="brand"
              className="lg:col-span-5 [&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5"
            >
              <div className="flex flex-col gap-3.5">
                <div className="flex justify-center">
                  <DonutBreakdown
                    data={portalServiceDonut}
                    centerValue={portalData.byServiceType.reduce((s, x) => s + x.count, 0)}
                    centerLabel="交付总单"
                    unit="单"
                    layout="auto"
                    ringSize={isMobile ? 116 : 132}
                    className="w-full justify-center"
                  />
                </div>
                <div className="grid grid-cols-2 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] pt-3 text-xs tabular-nums">
                  <div className="pr-3">
                    <div className="text-[11px] text-slate-400">
                      {channelEnabled ? '总代服务未完成' : '在途交付单'}
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1.5">
                      <span className="text-base font-bold text-[#2356D8]">{portalData.unfinishedDistributorCount}</span>
                      <span className="text-[11px] text-slate-400">/ {portalData.distributorTotalCount} 单</span>
                    </div>
                  </div>
                  <div className="pl-3">
                    <div className="flex items-center gap-1 text-[11px] text-slate-400">
                      <ArrowUpRight className="h-3 w-3 text-[#D97706]" />
                      <span>升级原厂</span>
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1.5">
                      <span className="text-base font-bold text-[#D97706]">{portalData.escalatedVendorCount}</span>
                      <span className="text-[11px] text-slate-400">单 ({portalData.escalatedVendorPct}%)</span>
                    </div>
                  </div>
                </div>
              </div>
            </SurfaceCard>

            <SurfaceCard
              title={channelEnabled ? '总代服务阶段分布' : '项目交付阶段分布'}
              icon={<BarChart3 className="h-3.5 w-3.5" />}
              tone="violet"
              extra={
                <div className="flex items-center gap-2 text-[11px] tabular-nums text-slate-500">
                  {portalData.byProjectCategory.map((c) => (
                    <span key={c.name} className="rounded-md bg-[#F3F6FA] px-2 py-0.5 font-medium text-slate-700">
                      {c.name} <strong>{c.count}</strong>
                    </span>
                  ))}
                </div>
              }
              className="lg:col-span-7 [&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5"
            >
              <EChart option={portalStageOption} height={isMobile ? 210 : 238} dotGrid />
            </SurfaceCard>
          </div>
        )}

        {/* 总代超期风险周期分段（3/7/15/30天+）+ 交付量 TOP5 工程师排行 */}
        {portalData && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <SurfaceCard
              title="超期时长分布"
              icon={<AlertTriangle className="h-3.5 w-3.5" />}
              tone="rose"
              className="lg:col-span-7 [&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5"
            >
              <EChart option={overdueRiskOption} height={isMobile ? 210 : 230} dotGrid />
              <div className="mt-3 grid grid-cols-5 gap-2 border-t border-[#EDF2F7] pt-3 text-center text-xs tabular-nums">
                {portalData.overdueRiskBuckets.map((b) => (
                  <div key={b.bucket} className="min-w-0">
                    <div className="truncate text-[11px] text-slate-500">{b.bucket}</div>
                    <div className="mt-0.5 text-sm font-bold" style={{ color: b.color }}>
                      {b.count}
                    </div>
                  </div>
                ))}
              </div>
            </SurfaceCard>

            <SurfaceCard
              title="工程师交付量 TOP 5"
              icon={<Award className="h-3.5 w-3.5" />}
              tone="emerald"
              className="lg:col-span-5 [&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5"
            >
              {portalData.top5Engineers.length === 0 ? (
                <EmptyState title="当前筛选条件下暂无工程师排行数据" />
              ) : (
                <div className="space-y-3 text-xs">
                  {portalData.top5Engineers.map((eng, idx) => {
                    const maxTotal = portalData.top5Engineers[0]?.totalCount || 1;
                    const pct = Math.round((eng.totalCount / maxTotal) * 100);
                    return (
                      <div key={eng.name} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 tabular-nums">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                idx === 0
                                  ? 'bg-[#2356D8] text-white'
                                  : idx <= 2
                                  ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                  : 'bg-[#F3F6FA] text-slate-500'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <AvatarChip name={eng.name} showName size="sm" />
                          </div>
                          <div className="flex shrink-0 items-center gap-2.5">
                            <span className="text-[11px] text-slate-500">{eng.manDays} 人天</span>
                            <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F]">
                              准时 {eng.onTimeRate}%
                            </span>
                            <span className="font-bold text-slate-900">{eng.totalCount} 单</span>
                          </div>
                        </div>
                        <ProgressBar value={pct} tone={idx === 0 ? 'brand' : 'emerald'} showLabel={false} />
                      </div>
                    );
                  })}
                </div>
              )}
            </SurfaceCard>
          </div>
        )}

        {/* 各产品线交付总量与未完成分布 */}
        {portalData && portalData.byProductLine.length > 0 && (
          <SurfaceCard
            title="产品线交付总量与未完成分布"
            icon={<Layers className="h-3.5 w-3.5" />}
            tone="brand"
            className="[&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5"
          >
            <EChart option={portalProductLineOption} height={isMobile ? 200 : 224} dotGrid />
          </SurfaceCard>
        )}

        {/* 第一排：月度服务趋势 + 问题类型分布 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="月度服务趋势"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
            className={`${data.issueTypes.length ? 'lg:col-span-7' : 'lg:col-span-12'} [&>div:last-child]:p-3.5 sm:[&>div:last-child]:p-5`}
          >
            <div className="flex h-full flex-col justify-between gap-3.5">
              <EChart option={trendChartOption} height={isMobile ? 248 : isTablet ? 268 : 304} dotGrid />
              {/* 交互式磨砂图例与周期合计条（点击切换显隐，悬浮高亮对应系列） */}
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EDF2F7] pt-3 sm:gap-2">
                {trendLegendItems.map((it) => {
                  const hidden = hiddenTrendKeys.includes(it.key);
                  const active = hoveredTrendKey === it.key;
                  return (
                    <button
                      key={it.key}
                      type="button"
                      aria-pressed={!hidden}
                      disabled={!hidden && hiddenTrendKeys.length >= trendLegendItems.length - 1}
                      title={!hidden && hiddenTrendKeys.length >= trendLegendItems.length - 1 ? '至少保留一项趋势' : undefined}
                      onFocus={() => !hidden && setHoveredTrendKey(it.key)}
                      onBlur={() => setHoveredTrendKey(null)}
                      onClick={() => toggleTrendSeries(it.key)}
                      onMouseEnter={() => !hidden && setHoveredTrendKey(it.key)}
                      onMouseLeave={() => setHoveredTrendKey(null)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-all duration-150 ${
                        hidden
                          ? 'border-[#EDF2F7] bg-[#F8FAFC] text-slate-400 line-through opacity-55'
                          : active
                          ? 'border-[#C7D8FE] bg-[#EEF3FF] text-slate-900 shadow-[0_3px_10px_rgba(35,86,216,0.08)]'
                          : 'border-[#E8EDF5] bg-white text-slate-600 hover:border-[#CBD5E1]'
                      }`}
                    >
                      {it.isLine ? (
                        <span
                          className="h-[2.5px] w-3 shrink-0 rounded-full"
                          style={{
                            backgroundColor: hidden ? '#CBD5E1' : it.color,
                            boxShadow: hidden ? 'none' : `0 0 6px ${it.color}70`,
                          }}
                        />
                      ) : (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: hidden ? '#CBD5E1' : it.color,
                            boxShadow: hidden ? 'none' : `0 0 6px ${it.color}75`,
                          }}
                        />
                      )}
                      <span className="font-medium">{it.name}</span>
                      <span className="font-bold tabular-nums text-slate-900">{it.total}</span>
                    </button>
                  );
                })}
              </div>
            </div>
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
                  layout="auto"
                  ringSize={isMobile ? 118 : 134}
                  hoveredName={hoveredIssue}
                  onHoverChange={setHoveredIssue}
                  className="w-full justify-center"
                />
              </div>
              <div className="border-t border-[#EDF2F7] pt-2.5">
                <div className="grid grid-cols-12 px-2 pb-1 text-[11px] font-medium text-slate-400">
                  <span className="col-span-6">处理效能明细</span>
                  <span className="col-span-3 text-right">平均耗时</span>
                  <span className="col-span-3 text-right">一次解决</span>
                </div>
                <div className="space-y-0.5">
                  {data.issueTypes.map((it) => {
                    const isHi = hoveredIssue === it.name;
                    const isDim = hoveredIssue !== null && !isHi;
                    const fixRate = Number.isFinite(it.firstFixRate) ? it.firstFixRate : 0;
                    return (
                      <div
                        key={it.name}
                        tabIndex={0}
                        onFocus={() => setHoveredIssue(it.name)}
                        onBlur={() => setHoveredIssue(null)}
                        onMouseEnter={() => setHoveredIssue(it.name)}
                        onMouseLeave={() => setHoveredIssue(null)}
                        className={`grid cursor-default grid-cols-12 items-center rounded-lg px-2 py-1.5 text-[11.5px] transition-all duration-150 sm:text-xs tabular-nums ${
                          isHi ? 'bg-[#EEF3FF] ring-1 ring-inset ring-[#C7D8FE]' : 'hover:bg-[#F8FAFC]'
                        } ${isDim ? 'opacity-45' : 'opacity-100'}`}
                      >
                        <span className="col-span-6 flex min-w-0 items-center gap-2 font-medium text-slate-700">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full transition-transform ${isHi ? 'scale-125' : ''}`}
                            style={{
                              backgroundColor: it.color,
                              boxShadow: `0 0 ${isHi ? 7 : 4}px ${it.color}70`,
                            }}
                          />
                          <span className={`truncate ${isHi ? 'font-semibold text-[#1D46B8]' : ''}`}>
                            {it.name}
                          </span>
                        </span>
                        <span className="col-span-3 text-right font-medium text-slate-600">
                          {Number.isFinite(it.avgHours) ? it.avgHours : 0}h
                        </span>
                        <span className="col-span-3 flex justify-end">
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                              fixRate >= 92
                                ? 'bg-emerald-50 text-[#0F8A5F]'
                                : 'bg-amber-50 text-[#B45309]'
                            }`}
                          >
                            {fixRate}%
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </SurfaceCard>}
        </div>

        {/* 第二排：产品线服务效能分析（官方品牌 Logo + 双轴图表 + 双向悬浮联动） */}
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
                height={isMobile ? 225 : isTablet ? 245 : 254}
                dotGrid
                onEvents={productLineEvents}
              />
            </div>
            <div className="lg:col-span-5 lg:pl-5">
              <div className="grid grid-cols-12 px-2 pb-2 text-[11px] font-medium text-slate-400">
                <span className="col-span-5 sm:col-span-4">原厂产品线</span>
                <span className="col-span-3 text-right">交付/工单</span>
                <span className="col-span-2 text-right">均耗</span>
                <span className="col-span-2 sm:col-span-3 text-right">满意度</span>
              </div>
              <div className="space-y-1">
                {data.productLines.map((item) => {
                  const isHi = hoveredBrand === item.brand;
                  const isDim = hoveredBrand !== null && !isHi;
                  return (
                    <div
                      key={item.brand}
                      tabIndex={0}
                      onFocus={() => setHoveredBrand(item.brand)}
                      onBlur={() => setHoveredBrand(null)}
                      onMouseEnter={() => setHoveredBrand(item.brand)}
                      onMouseLeave={() => setHoveredBrand(null)}
                      className={`grid cursor-default grid-cols-12 items-center gap-1 rounded-xl px-2 py-2 text-[11.5px] transition-all duration-150 sm:text-xs tabular-nums ${
                        isHi
                          ? 'bg-[#EEF3FF] ring-1 ring-inset ring-[#C7D8FE]'
                          : 'hover:bg-[#F8FAFC]'
                      } ${isDim ? 'opacity-45' : 'opacity-100'}`}
                    >
                      <div className="col-span-5 sm:col-span-4 flex min-w-0 items-center overflow-hidden">
                        <VendorLogo brand={item.brand} size="xs" variant="pill" />
                      </div>
                      <div className="col-span-3 text-right font-medium text-slate-700 whitespace-nowrap">
                        <span className="font-bold text-[#2356D8]">{item.deliveryCount}</span>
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
                  );
                })}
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

        {/* 第四排：项目交付汇总明细表 */}
        {portalData && (
          <SurfaceCard
            title="项目交付汇总明细"
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            tone="brand"
            noPadding
            extra={
              <button
                type="button"
                onClick={() => navigate('/application/consign/projectDeliveryOverview')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2356D8] hover:underline"
              >
                进入交付工作台
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            }
          >
            <div>
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {portalData.detailSummaryRows.length === 0 ? (
                  <div className="py-8"><EmptyState title="暂无匹配的交付明细" /></div>
                ) : (
                  portalData.detailSummaryRows.map((row) => (
                    <div
                      key={row.id}
                      onClick={() => navigate('/application/consign/projectDeliveryOverview')}
                      className="cursor-pointer space-y-1.5 px-4 py-3 active:bg-[#F7F9FC]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <button type="button" className="max-w-full truncate text-left text-sm font-semibold text-slate-900 hover:text-brand-500" title="前往项目交付">{row.projectName}</button>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span className="font-mono">{row.code}</span>
                            <span>·</span>
                            <span>{row.serviceType}</span>
                          </div>
                        </div>
                        <StatusBadge value={row.stage} />
                      </div>
                      <div className="flex items-center justify-between text-[11px] tabular-nums text-slate-500">
                        <span>{row.engineer} · {row.manDays} 人天</span>
                        <span className={row.overdueDays > 0 ? 'font-semibold text-[#DC2626]' : 'text-[#0F8A5F]'}>
                          {row.overdueDays > 0 ? `超期 ${row.overdueDays} 天` : `到期 ${row.dueDate}`}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="oa-table min-w-[960px] w-full text-xs">
                  <thead>
                    <tr>
                      <th className="py-2.5 pl-5 pr-3">交付单号与项目</th>
                      <th className="px-3 py-2.5">{channelEnabled ? '关联渠道 / 终端客户' : '关联客户'}</th>
                      <th className="px-3 py-2.5">品牌 / 服务模式</th>
                      <th className="px-3 py-2.5">当前阶段</th>
                      <th className="px-3 py-2.5">负责人</th>
                      <th className="px-3 py-2.5 text-right">投入人天</th>
                      <th className="py-2.5 pl-3 pr-5 text-right">交付期限 / 风险</th>
                    </tr>
                  </thead>
                  <tbody>
                    {portalData.detailSummaryRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8">
                          <EmptyState title="暂无匹配的交付明细" />
                        </td>
                      </tr>
                    ) : (
                      portalData.detailSummaryRows.map((row) => (
                        <tr
                          key={row.id}
                          onClick={() => navigate('/application/consign/projectDeliveryOverview')}
                          className="oa-row cursor-pointer"
                        >
                          <td className="max-w-[240px] py-3 pl-5 pr-3">
                            <button type="button" className="block max-w-full truncate text-left font-semibold text-slate-900 hover:text-brand-500" title={row.projectName}>
                              {row.projectName}
                            </button>
                            <div className="mt-1 flex items-center gap-1.5">
                              <CodeChip value={row.code} />
                              {row.escalatedToVendor && (
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] ring-1 ring-amber-200">
                                  升级原厂
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="max-w-[220px] px-3 py-3">
                            {channelEnabled ? (
                              <>
                                <div className="truncate font-medium text-slate-800" title={row.channelName}>{row.channelName}</div>
                                <div className="mt-0.5 truncate text-[11px] text-slate-500" title={row.customer}>{row.customer}</div>
                              </>
                            ) : (
                              <div className="truncate font-medium text-slate-800" title={row.customer}>{row.customer}</div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              <VendorLogo brand={row.brand} size="xs" variant="pill" />
                              <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                                {row.serviceType}
                              </span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <StatusBadge value={row.stage} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <AvatarChip name={row.engineer} showName size="sm" />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#2356D8]">
                            {row.manDays.toFixed(1)} 人天
                          </td>
                          <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right tabular-nums">
                            <div className={row.overdueDays > 0 ? 'font-semibold text-[#DC2626]' : 'text-slate-700'}>
                              {row.dueDate}
                            </div>
                            {row.overdueDays > 0 ? (
                              <span className="mt-0.5 inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-rose-200">
                                超期 {row.overdueDays} 天
                              </span>
                            ) : (
                              <span className="text-[11px] text-[#0F8A5F]">进度正常</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <TableFooter
                total={portalData.detailSummaryRows.length}
                filteredTotal={portalData.detailSummaryRows.length}
                summaryMetrics={[
                  {
                    label: '汇总人天',
                    value: `${portalData.detailSummaryRows.reduce((s, r) => s + r.manDays, 0).toFixed(1)} 人天`,
                    tone: 'brand',
                  },
                  {
                    label: '超期项目',
                    value: `${portalData.detailSummaryRows.filter((r) => r.overdueDays > 0).length} 单`,
                    tone: portalData.detailSummaryRows.some((r) => r.overdueDays > 0) ? 'rose' : 'emerald',
                  },
                ]}
              />
            </div>
          </SurfaceCard>
        )}
      </div>
    </PageShell>
  );
};
