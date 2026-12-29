import React, { useEffect, useMemo, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  Award,
  BarChart3,
  Download,
  Layers,
  PieChart,
  Printer,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  areaFade,
  createRichAxisTooltip,
  glowLineStyle,
  hGradient,
  vGradient,
} from '@/components/common/EChart';
import { VendorLogo } from '@/components/common/VendorLogo';
import { DistributorSalesScreenPanel } from '@/components/analytics/DistributorSalesScreenPanel';
import { BenchmarkRankChart, type BenchmarkRankItem } from '@/components/ui/BenchmarkRankChart';
import {
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';
import {
  assetChannelApi,
  buildChannelAnalyticsSnapshot,
  canonicalBrandName,
  type ChannelAnalyticsResult,
  type ChannelQuarterFilter,
} from '@/services/api/assetChannel.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { ChannelPartnerRecord } from '@/types/oa';
import { exportSafeCsv } from '@/utils/exportCsv';

const REGION_PALETTE = [
  OA_CHART_COLORS.cobalt,
  OA_CHART_COLORS.emerald,
  OA_CHART_COLORS.amber,
  OA_CHART_COLORS.teal,
];

function safeNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function formatWan(value: unknown): string {
  const n = safeNum(value, 0);
  return n.toLocaleString('zh-CN', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 1,
    maximumFractionDigits: 1,
  });
}

function shortChannelLabel(name: unknown, maxLen: number): string {
  const cleaned = String(name || '渠道')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/(系统集成|信息技术|网络科技|数据安全|数安科技|科技有限公司|有限公司|科技|信息|集团).*$/, '')
    .trim();
  const base = cleaned || String(name || '渠道');
  return base.length > maxLen ? base.slice(0, maxLen) : base;
}

export const ChannelAnalyticsPage: React.FC = () => {
  const { isMobile, width } = useViewport();
  const { user, channels, hasPermission, pushToast } = useOAStore();
  const canExport = hasPermission('data:export');

  const [channelBoardMode, setChannelBoardMode] = useState<'distributor' | 'detail'>('distributor');
  const [region, setRegion] = useState('全部大区');
  const [quarter, setQuarter] = useState<ChannelQuarterFilter>('ALL');
  const [tier, setTier] = useState<'全部' | ChannelPartnerRecord['tier']>('全部');
  const [brandFilter, setBrandFilter] = useState('全部');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [remoteSnapshot, setRemoteSnapshot] = useState<ChannelAnalyticsResult | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const activeFilterCount =
    (region !== '全部大区' ? 1 : 0) +
    (tier !== '全部' ? 1 : 0) +
    (brandFilter !== '全部' ? 1 : 0);

  // remote 模式下自动拉取 GET /api/v1/channels/analytics（同步按当前登录态权限隔离刷新）
  useEffect(() => {
    const controller = new AbortController();
    setLoadFailed(false);
    void assetChannelApi
      .getChannelAnalytics(
        { region, quarter, tier, brand: brandFilter },
        channels,
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setLoadFailed(res.source === 'fallback');
        if (res.source === 'remote') {
          setRemoteSnapshot(res);
        } else {
          setRemoteSnapshot(null);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLoadFailed(true);
        setRemoteSnapshot(null);
      });
    return () => controller.abort();
  }, [refresh, user?.id, region, quarter, tier, brandFilter, channels]);

  const localSnapshot = useMemo(
    () =>
      buildChannelAnalyticsSnapshot(channels, {
        region,
        quarter,
        tier,
        brand: brandFilter,
      }),
    [channels, region, quarter, tier, brandFilter]
  );

  const analytics = remoteSnapshot ?? localSnapshot;
  const rawSummary = analytics?.summary;
  const summary = {
    totalTarget: safeNum(rawSummary?.totalTarget, 0),
    totalActual: safeNum(rawSummary?.totalActual, 0),
    attainmentRate: safeNum(rawSummary?.attainmentRate, 0),
    goldSharePct: safeNum(rawSummary?.goldSharePct, 0),
    partnerCount: Math.max(0, Math.round(safeNum(rawSummary?.partnerCount, 0))),
    activePartnerCount: Math.max(0, Math.round(safeNum(rawSummary?.activePartnerCount, 0))),
    overdueCount: Math.max(0, Math.round(safeNum(rawSummary?.overdueCount, 0))),
    avgFollowGapDays: safeNum(rawSummary?.avgFollowGapDays, 0),
  };
  const regionBreakdown = Array.isArray(analytics?.regionBreakdown)
    ? analytics.regionBreakdown
    : [];
  const brandBreakdown = Array.isArray(analytics?.brandBreakdown)
    ? analytics.brandBreakdown
    : [];
  const activityBreakdown = Array.isArray(analytics?.activityBreakdown)
    ? analytics.activityBreakdown
    : [];
  const monthlyTrend = Array.isArray(analytics?.monthlyTrend)
    ? analytics.monthlyTrend
    : [];
  const partnerRows = Array.isArray(analytics?.partnerRows)
    ? analytics.partnerRows
    : [];

  const activeRatePct =
    summary.partnerCount > 0
      ? Math.min(100, Math.round((summary.activePartnerCount / summary.partnerCount) * 100))
      : 0;

  const actualSparkline = useMemo(() => {
    const pts = monthlyTrend.map((m) => safeNum(m?.channelAmount, 0));
    if (pts.length >= 2) return pts;
    const base = summary.totalActual;
    return [0.55, 0.66, 0.74, 0.85, 0.93, 1].map((r) => Number((base * r).toFixed(1)));
  }, [monthlyTrend, summary.totalActual]);

  const actualTrendLabel = useMemo(() => {
    if (monthlyTrend.length < 2) return undefined;
    const first = safeNum(monthlyTrend[0]?.channelAmount, 0);
    const last = safeNum(monthlyTrend[monthlyTrend.length - 1]?.channelAmount, 0);
    if (first <= 0 || last <= 0) return undefined;
    const pct = ((last - first) / first) * 100;
    if (!Number.isFinite(pct)) return undefined;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
  }, [monthlyTrend]);

  // 1. 大区渠道产出（环形图）
  const regionDonutData = useMemo(
    () =>
      regionBreakdown.map((item, idx) => ({
        name: item?.region || '其他大区',
        value: safeNum(item?.actual, 0),
        color: REGION_PALETTE[idx % REGION_PALETTE.length],
      })),
    [regionBreakdown]
  );

  // 2. 原厂品牌渠道产出分布（横向商务蓝铂渐变条形图）
  const brandDistOption: EChartsOption = useMemo(() => {
    const ordered = [...brandBreakdown].reverse();
    const maxVal = Math.max(...ordered.map((b) => safeNum(b?.actual, 0)), 1000);
    const axisMax = Math.ceil((maxVal * 1.12) / 1000) * 1000;
    const compactAxis = width < 1280;
    return {
      tooltip: createRichAxisTooltip({ unit: '万', pointerType: 'shadow' }),
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 54 : compactAxis ? 96 : 112,
        top: 8,
        bottom: 8,
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        max: axisMax,
        interval: compactAxis ? Math.max(1000, Math.ceil(axisMax / 3 / 500) * 500) : undefined,
        splitNumber: compactAxis ? 3 : 4,
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11, formatter: '{value}万' },
      },
      yAxis: {
        type: 'category',
        data: ordered.map((b) => canonicalBrandName(b?.brand || '其他')),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.ink, fontSize: isMobile ? 11 : 12, fontWeight: 600 },
      },
      series: [
        {
          name: '品牌签约产出',
          type: 'bar',
          barMaxWidth: isMobile ? 15 : 18,
          showBackground: true,
          backgroundStyle: { color: OA_CHART_COLORS.track, borderRadius: 6 },
          emphasis: {
            focus: 'self',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.3 } },
          data: ordered.map((b, idx) => {
            const actual = safeNum(b?.actual, 0);
            const sharePct = safeNum(b?.sharePct, 0);
            const isTop = idx === ordered.length - 1;
            const isSelected = brandFilter !== '全部' && brandFilter === b?.brand;
            return {
              value: actual,
              itemStyle: {
                color:
                  isSelected || isTop
                    ? hGradient(OA_CHART_COLORS.cobaltDeep, OA_CHART_COLORS.cobaltLight)
                    : hGradient(OA_CHART_COLORS.cobalt, '#6F98F8'),
                borderRadius: [0, 6, 6, 0],
              },
              label: {
                show: true,
                position: 'right',
                formatter: isMobile
                  ? `${formatWan(actual)}万`
                  : `${formatWan(actual)}万 · ${sharePct.toFixed(1)}%`,
                fontSize: isMobile ? 10.5 : 11,
                fontWeight: 600,
                color: OA_CHART_COLORS.inkSecondary,
              },
            };
          }),
        },
      ],
    };
  }, [brandBreakdown, brandFilter, isMobile, width]);

  // 3. 渠道跟进活跃度分布 EChart
  const activityOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({ unit: '家', pointerType: 'shadow' }),
      grid: { left: 10, right: 12, top: 28, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: activityBreakdown.map((b) => b?.label || b?.key || '未分组'),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: OA_CHART_COLORS.inkSecondary,
          fontSize: isMobile ? 10 : 11.5,
          interval: 0,
        },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        max: (v: { max: number }) => Math.max(v.max + 1, 2),
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11, formatter: '{value}家' },
      },
      series: [
        {
          name: '渠道数量',
          type: 'bar',
          barMaxWidth: isMobile ? 26 : 34,
          emphasis: {
            focus: 'self',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.26)' },
          },
          blur: { itemStyle: { opacity: 0.32 } },
          data: activityBreakdown.map((b) => {
            const count = Math.max(0, Math.round(safeNum(b?.count, 0)));
            const ratioPct = safeNum(b?.ratioPct, 0);
            const color = typeof b?.color === 'string' && b.color.startsWith('#') ? b.color : OA_CHART_COLORS.cobalt;
            return {
              value: count,
              itemStyle: {
                color: vGradient(color, `${color}CC`),
                borderRadius: [6, 6, 0, 0],
              },
              label: {
                show: true,
                position: 'top',
                formatter: width < 1280 ? `${count}家` : `${count}家 (${ratioPct.toFixed(0)}%)`,
                fontSize: isMobile ? 10.5 : 11,
                fontWeight: 600,
                color: OA_CHART_COLORS.inkSecondary,
              },
            };
          }),
        },
      ],
    }),
    [activityBreakdown, isMobile, width]
  );

  // 4. 核心渠道目标与实际签约对比
  const partnerCompareOption: EChartsOption = useMemo(() => {
    const names = partnerRows.map((c) => shortChannelLabel(c?.name, isMobile ? 4 : 6));
    const targets = partnerRows.map((c) => safeNum(c?.target, 0));
    const actuals = partnerRows.map((c) => safeNum(c?.actual, 0));
    return {
      tooltip: createRichAxisTooltip({ unit: '万', pointerType: 'shadow' }),
      legend: {
        type: 'scroll',
        bottom: 0,
        textStyle: { fontSize: isMobile ? 11 : 11.5, color: OA_CHART_COLORS.inkSecondary },
      },
      grid: { left: 6, right: 12, top: 26, bottom: isMobile ? 36 : 32, containLabel: true },
      xAxis: {
        type: 'category',
        data: names,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: OA_CHART_COLORS.inkSecondary,
          fontSize: isMobile ? 10 : 11.5,
          interval: 0,
          rotate: isMobile && names.length > 4 ? 22 : 0,
        },
      },
      yAxis: {
        type: 'value',
        splitNumber: isMobile ? 4 : 5,
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11, formatter: '{value}万' },
      },
      series: [
        {
          name: '渠道目标',
          type: 'bar',
          barMaxWidth: isMobile ? 16 : 22,
          data: targets,
          itemStyle: { color: '#DCE6F9', borderRadius: [7, 7, 2, 2] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '实际签约',
          type: 'bar',
          barMaxWidth: isMobile ? 16 : 22,
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 14, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.25 } },
          data: actuals.map((val, i) => {
            const t = safeNum(targets[i], 0);
            const pct = t > 0 ? Math.round((val / t) * 100) : 0;
            return {
              value: val,
              label: {
                show: true,
                position: 'top',
                distance: 5,
                formatter: `${pct}%`,
                fontSize: isMobile ? 9.5 : 10.5,
                fontWeight: 700,
                color: pct >= 100 ? OA_CHART_COLORS.emerald : OA_CHART_COLORS.amber,
                backgroundColor: 'rgba(255,255,255,0.88)',
                borderRadius: 99,
                padding: [1, 5],
              },
            };
          }),
          itemStyle: {
            color: vGradient(OA_CHART_COLORS.cobalt, OA_CHART_COLORS.cobaltLight),
            borderRadius: [7, 7, 2, 2],
          },
        },
      ],
    };
  }, [partnerRows, isMobile]);

  // 5. 直签与渠道双轨趋势
  const dualTrackTrendOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({ unit: '万', pointerType: 'line', showTotal: true }),
      legend: {
        type: 'scroll',
        bottom: 0,
        textStyle: { fontSize: isMobile ? 11 : 11.5, color: OA_CHART_COLORS.inkSecondary },
      },
      grid: { left: 6, right: 12, top: 20, bottom: 32, containLabel: true },
      xAxis: {
        type: 'category',
        data: monthlyTrend.map((m) => m?.month || ''),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.inkSecondary, fontSize: isMobile ? 10 : 11.5 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11, formatter: '{value}万' },
      },
      series: [
        {
          name: '直签客户',
          type: 'line',
          smooth: 0.38,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 7,
          data: monthlyTrend.map((m) => safeNum(m?.directAmount, 0)),
          lineStyle: glowLineStyle(OA_CHART_COLORS.cobalt, 2.6),
          itemStyle: { color: OA_CHART_COLORS.cobalt, borderColor: '#FFFFFF', borderWidth: 2, shadowBlur: 6, shadowColor: 'rgba(35,86,216,0.4)' },
          areaStyle: { color: areaFade('35, 86, 216', 0.2, 0.01) },
          emphasis: { focus: 'series' },
          blur: { lineStyle: { opacity: 0.25 } },
        },
        {
          name: '渠道伙伴',
          type: 'line',
          smooth: 0.38,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 7,
          data: monthlyTrend.map((m) => safeNum(m?.channelAmount, 0)),
          lineStyle: glowLineStyle(OA_CHART_COLORS.emerald, 2.6),
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 2, shadowBlur: 6, shadowColor: 'rgba(15,138,95,0.4)' },
          areaStyle: { color: areaFade('15, 138, 95', 0.16, 0.01) },
          emphasis: { focus: 'series' },
          blur: { lineStyle: { opacity: 0.25 } },
        },
      ],
    }),
    [monthlyTrend]
  );

  const channelRankItems: BenchmarkRankItem[] = useMemo(
    () =>
      partnerRows.map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: `${c.region} · ${c.tier}`,
        value: safeNum(c.actual, 0),
        actualWan: safeNum(c.actual, 0),
        targetWan: safeNum(c.target, 0),
      })),
    [partnerRows]
  );

  const handleExport = () => {
    if (!canExport) {
      pushToast('当前账号未授予报表导出权限', 'warning');
      return;
    }
    exportSafeCsv(
      '渠道经营分析',
      ['渠道名称', '大区', '等级', '授权品牌', '周期目标(万)', '实际签约(万)', '达成率(%)', '返点', '活跃客户', '未访天数'],
      partnerRows.map((c) => [
        c.name,
        c.region,
        c.tier,
        c.brands.join(' / '),
        c.target,
        c.actual,
        c.attainmentRate,
        c.rebateRate,
        c.activeCustomers,
        c.overdueFollowDays,
      ])
    );
    pushToast(`已导出 ${partnerRows.length} 条渠道分析数据`, 'success');
  };

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      {/* 单行筛选与导出工具条（手机端季度横滑 + 可折叠大区/等级筛选） */}
      <FilterToolbar className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between xl:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 md:flex-wrap md:justify-start xl:flex-nowrap">
          <SegmentedTabs
            layoutId="channel-board-mode"
            value={channelBoardMode}
            onChange={(v) => setChannelBoardMode(v as 'distributor' | 'detail')}
            className="!flex-nowrap shrink-0 [&>button]:!px-2.5"
            options={[
              { value: 'distributor', label: '总代销售业绩' },
              { value: 'detail', label: '渠道明细分析' },
            ]}
          />
          {channelBoardMode === 'detail' && (
          <div className="order-last flex min-w-0 flex-1 basis-full md:order-none md:basis-auto overflow-x-auto px-1 no-scrollbar md:mx-0 md:flex-none md:overflow-visible md:px-0">
            <SegmentedTabs
              layoutId="channel-ana-q"
              value={quarter}
              onChange={(v) => setQuarter(v as ChannelQuarterFilter)}
              className="!flex-nowrap w-full max-md:[&>button]:flex-1 md:w-auto [&>button]:!px-2.5"
              options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
                value: q,
                label: q === 'ALL' ? '全年' : q,
              }))}
            />
          </div>
          )}

          {/* 手机端筛选切换 + 导出（仅传统渠道大盘模式展示，避免总代 8 维大屏模式下出现无效按钮） */}
          {channelBoardMode !== 'distributor' && (
          <div className="flex shrink-0 items-center gap-1.5 md:hidden">
            <button
              type="button"
              onClick={() => setMobileFilterOpen((v) => !v)}
              aria-label="筛选渠道" aria-expanded={mobileFilterOpen}
              className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition ${
                mobileFilterOpen || activeFilterCount > 0
                  ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                  : 'border-[#D2DCE9] bg-white text-slate-600'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              {activeFilterCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2356D8] px-1 text-[9.5px] font-bold tabular-nums text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={!canExport} title={canExport ? '导出渠道明细' : '暂无导出权限'}
              onClick={handleExport}
              className={`oa-btn-primary h-9 px-2.5 text-xs ${!canExport ? 'opacity-55' : ''}`}
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出</span>
            </button>
          </div>
          )}

          {channelBoardMode !== 'distributor' && (
          <div className="hidden items-center gap-2 md:flex">
            <Select
              aria-label="区域筛选"
              value={region}
              onChange={setRegion}
              size="small"
              className="w-[108px]"
              style={{ height: 32 }}
              options={[
                { value: '全部大区', label: '全部大区' },
                { value: '华南大区', label: '华南大区' },
                { value: '华东大区', label: '华东大区' },
                { value: '华北大区', label: '华北大区' },
                { value: '西南大区', label: '西南大区' },
              ]}
            />
            <Select
              aria-label="级别筛选"
              value={tier}
              onChange={(v) => setTier(v as '全部' | ChannelPartnerRecord['tier'])}
              size="small"
              className="w-[108px]"
              style={{ height: 32 }}
              options={[
                { value: '全部', label: '全部等级' },
                { value: '金牌总代', label: '金牌总代' },
                { value: '核心银牌', label: '核心银牌' },
                { value: '认证伙伴', label: '认证伙伴' },
              ]}
            />
            {brandFilter !== '全部' && (
              <button
                type="button"
                aria-label="清除品牌筛选"
                onClick={() => setBrandFilter('全部')}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD] transition hover:bg-[#DCE7FF]"
              >
                <VendorLogo brand={brandFilter} size="xs" />
                <span>{brandFilter}</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          )}
        </div>

        {/* 手机端折叠筛选面板 */}
        <AnimatePresence initial={false}>
          {channelBoardMode !== 'distributor' && mobileFilterOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden md:hidden"
            >
              <div className="space-y-2 border-t border-[#EDF2F7] pt-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    aria-label="区域筛选"
                    value={region}
                    onChange={setRegion}
                    size="small"
                    className="w-full"
                    style={{ height: 34 }}
                    options={[
                      { value: '全部大区', label: '全部大区' },
                      { value: '华南大区', label: '华南大区' },
                      { value: '华东大区', label: '华东大区' },
                      { value: '华北大区', label: '华北大区' },
                      { value: '西南大区', label: '西南大区' },
                    ]}
                  />
                  <Select
                    aria-label="级别筛选"
                    value={tier}
                    onChange={(v) => setTier(v as '全部' | ChannelPartnerRecord['tier'])}
                    size="small"
                    className="w-full"
                    style={{ height: 34 }}
                    options={[
                      { value: '全部', label: '全部等级' },
                      { value: '金牌总代', label: '金牌总代' },
                      { value: '核心银牌', label: '核心银牌' },
                      { value: '认证伙伴', label: '认证伙伴' },
                    ]}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  {brandFilter !== '全部' ? (
                    <button
                      type="button"
                      aria-label="清除品牌筛选"
                      onClick={() => setBrandFilter('全部')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD]"
                    >
                      <VendorLogo brand={brandFilter} size="xs" />
                      <span>{brandFilter}</span>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    打印
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="hidden items-center gap-2 md:flex">
          <button
            type="button"
            onClick={() => window.print()}
            className="oa-btn-ghost h-8 px-3 text-xs"
          >
            <Printer className="h-3.5 w-3.5" />
            打印
          </button>
          {channelBoardMode !== 'distributor' && (
            <button
              type="button"
              disabled={!canExport} title={canExport ? '导出渠道明细' : '暂无导出权限'}
              onClick={handleExport}
              className={`oa-btn-primary h-8 px-3.5 text-xs ${!canExport ? 'opacity-55' : ''}`}
            >
              <Download className="h-3.5 w-3.5" />
              导出报表
            </button>
          )}
        </div>
      </FilterToolbar>

      {channelBoardMode === 'distributor' ? (
        <div className="px-3 py-3 sm:px-4 lg:px-6">
          <DistributorSalesScreenPanel darkMode={false} />
        </div>
      ) : (
      <>
      {loadFailed && (
            <div role="alert" className="flex items-center justify-center gap-3 bg-amber-50 p-2 text-xs text-amber-900">
              渠道分析数据更新失败
              <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => setRefresh((v) => v + 1)}>重新加载</button>
            </div>
          )}
      {/* 核心指标带（手机紧凑 2 列，平板与桌面 4 列一行；四格同基准线齐平、绝不截断数字） */}
      <MetricBand
        cols={4}
        className="!px-3 sm:!px-4 lg:!px-6 [&>div>div]:!grid-cols-2 md:[&>div>div]:!grid-cols-4 [&>div>div>*]:min-w-0 max-md:[&>div>div>div]:!px-3 max-md:[&>div>div>div]:!py-2.5 md:max-xl:[&>div>div>div]:!px-3.5 md:max-xl:[&>div>div>div]:!py-2.5"
      >
        <MetricTile
          label="渠道目标总额"
          value={`¥${formatWan(summary.totalTarget)}`}
          unit="万"
          subLabel={`共 ${summary.partnerCount} 家伙伴`}
          tone="slate"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="渠道实际签约"
          value={`¥${formatWan(summary.totalActual)}`}
          unit="万"
          subLabel={actualTrendLabel ? `较期初 ${actualTrendLabel}` : '全渠道实绩'}
          trend={width >= 1280 ? actualTrendLabel : undefined}
          sparkline={width >= 1280 ? actualSparkline : undefined}
          tone="brand"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="渠道综合达成率"
          value={`${summary.attainmentRate.toFixed(1)}%`}
          subLabel={`金牌占比 ${summary.goldSharePct.toFixed(0)}%`}
          progress={Math.min(100, Math.round(summary.attainmentRate))}
          tone="emerald"
          icon={<Award className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="渠道拜访活跃率"
          value={`${activeRatePct}%`}
          subLabel={`${summary.activePartnerCount} / ${summary.partnerCount} 家活跃`}
          progress={activeRatePct}
          tone={activeRatePct >= 75 ? 'emerald' : 'amber'}
          icon={<Activity className="h-3.5 w-3.5" />}
        />
      </MetricBand>

      <div className="space-y-4 px-3 pb-6 sm:px-4 lg:px-6">
        {/* 第一排：大区渠道产出 + 原厂品牌产出分布 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="大区渠道产出"
            badge={region === '全部大区' ? '4 大区' : region}
            icon={<PieChart className="h-3.5 w-3.5" />}
            tone="emerald"
            className="lg:col-span-5"
          >
            <div className="flex min-h-[192px] items-center justify-center py-1 lg:min-h-[228px]">
              <DonutBreakdown
                data={regionDonutData}
                centerValue={`${summary.attainmentRate.toFixed(1)}%`}
                centerLabel="综合达成"
                unit="万"
                layout="auto"
                ringSize={isMobile ? 116 : 134}
                activeName={region === '全部大区' ? '全部' : region}
                onSelect={(name) => setRegion((prev) => (prev === name ? '全部大区' : name))}
                className="w-full justify-center"
              />
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="原厂品牌产出分布"
            badge={`${brandBreakdown.length} 品牌`}
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-7"
          >
            <EChart option={brandDistOption} height={isMobile ? 204 : 192} empty={!brandBreakdown.length} emptyText="暂无品牌数据" dotGrid />
            {brandBreakdown.length > 0 && (
              <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-[#EDF2F7] pt-2.5 sm:flex sm:flex-wrap sm:items-center">
                {brandBreakdown.map((b) => {
                  const canon = canonicalBrandName(b.brand);
                  const selected = brandFilter === b.brand;
                  return (
                    <button
                      key={b.brand}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setBrandFilter((prev) => (prev === b.brand ? '全部' : b.brand))
                      }
                      className={`inline-flex items-center justify-between gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums transition sm:justify-start ${
                        selected
                          ? 'bg-[#2356D8] text-white shadow-sm'
                          : 'bg-[#F8FAFC] text-slate-700 ring-1 ring-inset ring-[#E2E8F0] hover:border-[#2356D8] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                      }`}
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <VendorLogo brand={canon} size="xs" />
                        <span className="truncate">{canon}</span>
                      </span>
                      <span className={`shrink-0 ${selected ? 'text-white/85' : 'text-slate-400'}`}>
                        {b.partnerCount}家 · {b.sharePct}%
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </SurfaceCard>
        </div>

        {/* 第二排：核心渠道目标与实际签约 + 渠道活跃度分布 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="核心渠道目标与实际签约"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-7"
          >
            <EChart option={partnerCompareOption} height={isMobile ? 228 : 240} empty={!partnerRows.length} emptyText="暂无渠道伙伴" dotGrid />
          </SurfaceCard>

          <SurfaceCard
            title="渠道活跃度分布"
            badge={`均间隔 ${summary.avgFollowGapDays} 天`}
            badgeTone={summary.overdueCount > 0 ? 'amber' : 'emerald'}
            icon={<Activity className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-5"
          >
            <EChart option={activityOption} height={isMobile ? 204 : 196} dotGrid />
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#EDF2F7] pt-2.5 text-center text-[11px] tabular-nums sm:grid-cols-4">
              {activityBreakdown.map((b) => (
                <div key={b.key} className="min-w-0">
                  <div className="truncate text-[10.5px] text-slate-400">{b.rangeLabel}</div>
                  <div className="mt-0.5 font-semibold text-slate-700">
                    {safeNum(b.ratioPct, 0).toFixed(0)}%
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>
        </div>

        {/* 第三排：双轨增长趋势 + 签约贡献排行 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="直签与渠道双轨趋势"
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-7"
          >
            <EChart option={dualTrackTrendOption} height={isMobile ? 216 : 228} dotGrid />
          </SurfaceCard>

          <SurfaceCard
            title="渠道签约贡献排行"
            icon={<Award className="h-3.5 w-3.5" />}
            tone="amber"
            className="lg:col-span-5"
          >
            <BenchmarkRankChart
              items={channelRankItems}
              variant="amount"
              compact
              animateKey={`${quarter}-${region}-${tier}-${brandFilter}`}
            />
          </SurfaceCard>
        </div>

        {/* 第四排：渠道绩效明细（手机卡片流 + 平板列分层 + 桌面完整表） */}
        <SurfaceCard
          title="渠道绩效明细"
          badge={`${partnerRows.length} 家`}
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
          noPadding
        >
          {/* 手机端商业卡片流 */}
          <div className="divide-y divide-[#EDF2F7] md:hidden">
            {partnerRows.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-400">
                当前筛选条件下暂无渠道伙伴数据
              </div>
            ) : (
              partnerRows.map((c) => {
                const overdueDays = Math.max(0, Math.round(safeNum(c.overdueFollowDays, 0)));
                const overdueHigh = overdueDays >= 30;
                const overdueMed = overdueDays > 14 && !overdueHigh;
                const rate = Math.max(0, Math.round(safeNum(c.attainmentRate, 0)));
                const brands = Array.isArray(c.brands) ? c.brands : [];
                return (
                  <div key={c.id} className="space-y-2.5 px-3.5 py-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="break-words text-[13.5px] font-bold text-slate-900">
                          {c.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {c.region} · {c.tier}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ring-1 ring-inset ${
                          overdueHigh
                            ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                            : overdueMed
                            ? 'bg-amber-50 text-[#B45309] ring-amber-200'
                            : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                        }`}
                      >
                        未访 {overdueDays} 天
                      </span>
                    </div>

                    {brands.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {brands.map((b) => (
                          <VendorLogo
                            key={b}
                            brand={b}
                            size="xs"
                            variant="pill"
                            className="!px-2 !py-0.5 !text-[10px]"
                          />
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#F8FAFC] px-2.5 py-2 tabular-nums">
                      <div className="min-w-0">
                        <div className="text-[10px] text-slate-400">周期目标</div>
                        <div className="mt-0.5 truncate font-semibold text-slate-700">
                          ¥{formatWan(c.target)}万
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] text-slate-400">实际签约</div>
                        <div className="mt-0.5 truncate font-bold text-[#1D46B8]">
                          ¥{formatWan(c.actual)}万
                        </div>
                      </div>
                      <div className="min-w-0 text-right">
                        <div className="text-[10px] text-slate-400">阶梯返点</div>
                        <div className="mt-0.5 font-semibold text-[#0F8A5F]">
                          {c.rebateRate || '4.0%'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="shrink-0 text-[11px] text-slate-500">达成</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E8EEF5]">
                        <div
                          className={`h-full rounded-full ${
                            rate >= 100 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                          }`}
                          style={{ width: `${Math.min(100, rate)}%` }}
                        />
                      </div>
                      <span className="w-10 shrink-0 text-right text-[11.5px] font-bold tabular-nums text-slate-800">
                        {rate}%
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 平板与桌面端表格（md..lg 隐藏独立品牌列并入首列避免 1024px 侧栏挤出，xl+ 完整 8 列） */}
          <div className="hidden overflow-x-auto md:block">
            <table className="oa-table w-full text-xs xl:min-w-[820px]">
              <thead>
                <tr>
                  <th className="whitespace-nowrap px-4 py-2.5 xl:px-5">渠道伙伴</th>
                  <th className="hidden whitespace-nowrap px-3 py-2.5 xl:table-cell">授权品牌</th>
                  <th className="whitespace-nowrap px-3 py-2.5">大区 / 等级</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">周期目标</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">实际签约</th>
                  <th className="w-32 whitespace-nowrap px-3 py-2.5 xl:w-40">达成进度</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right">返点</th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right xl:px-5">跟进活跃</th>
                </tr>
              </thead>
              <tbody>
                {partnerRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-xs text-slate-400">
                      当前筛选条件下暂无渠道伙伴数据
                    </td>
                  </tr>
                ) : (
                  partnerRows.map((c) => {
                    const overdueDays = Math.max(0, Math.round(safeNum(c.overdueFollowDays, 0)));
                    const overdueHigh = overdueDays >= 30;
                    const overdueMed = overdueDays > 14 && !overdueHigh;
                    const rate = Math.max(0, Math.round(safeNum(c.attainmentRate, 0)));
                    const brands = Array.isArray(c.brands) ? c.brands : [];
                    return (
                      <tr key={c.id} className="oa-row">
                        <td className="px-4 py-2.5 xl:px-5">
                          <div className="font-semibold text-slate-900">{c.name}</div>
                          {brands.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1 xl:hidden">
                              {brands.slice(0, 3).map((b) => (
                                <VendorLogo key={b} brand={b} size="xs" />
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="hidden px-3 py-2.5 xl:table-cell">
                          <div className="flex flex-wrap gap-1">
                            {brands.map((b) => (
                              <VendorLogo
                                key={b}
                                brand={b}
                                size="xs"
                                variant="pill"
                                className="!px-2 !py-0.5 !text-[10px]"
                              />
                            ))}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                          {c.region} · {c.tier}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-500">
                          ¥{formatWan(c.target)}万
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums text-[#1D46B8]">
                          ¥{formatWan(c.actual)}万
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E8EEF5]">
                              <div
                                className={`h-full rounded-full ${
                                  rate >= 100 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                                }`}
                                style={{ width: `${Math.min(100, rate)}%` }}
                              />
                            </div>
                            <span className="w-10 shrink-0 text-right font-semibold tabular-nums">
                              {rate}%
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-[#0F8A5F]">
                          {c.rebateRate || '4.0%'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums lg:px-5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                              overdueHigh
                                ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                                : overdueMed
                                ? 'bg-amber-50 text-[#B45309] ring-amber-200'
                                : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                            }`}
                          >
                            {overdueDays} 天
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      </div>
      </>
      )}
    </PageShell>
  );
};
