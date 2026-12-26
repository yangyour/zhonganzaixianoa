import React, { useEffect, useMemo, useState } from 'react';
import { Select } from 'antd';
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
  TrendingUp,
} from 'lucide-react';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  areaFade,
  createRichAxisTooltip,
  hGradient,
  vGradient,
} from '@/components/common/EChart';
import { VendorLogo } from '@/components/common/VendorLogo';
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
import {
  assetChannelApi,
  buildChannelAnalyticsSnapshot,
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

export const ChannelAnalyticsPage: React.FC = () => {
  const { channels, hasPermission, pushToast } = useOAStore();
  const canExport = hasPermission('data:export');

  const [region, setRegion] = useState('全部大区');
  const [quarter, setQuarter] = useState<ChannelQuarterFilter>('ALL');
  const [tier, setTier] = useState<'全部' | ChannelPartnerRecord['tier']>('全部');
  const [brandFilter, setBrandFilter] = useState('全部');
  const [remoteSnapshot, setRemoteSnapshot] = useState<ChannelAnalyticsResult | null>(null);

  // remote 模式下自动拉取 GET /api/v1/channels/analytics
  useEffect(() => {
    const controller = new AbortController();
    void assetChannelApi
      .getChannelAnalytics(
        { region, quarter, tier, brand: brandFilter },
        channels,
        controller.signal
      )
      .then((res) => {
        if (res.source === 'remote') {
          setRemoteSnapshot(res);
        } else {
          setRemoteSnapshot(null);
        }
      })
      .catch(() => {
        setRemoteSnapshot(null);
      });
    return () => controller.abort();
  }, [region, quarter, tier, brandFilter, channels]);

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
  const { summary, regionBreakdown, brandBreakdown, activityBreakdown, monthlyTrend, partnerRows } =
    analytics;

  const activeRatePct =
    summary.partnerCount > 0
      ? Math.round((summary.activePartnerCount / summary.partnerCount) * 100)
      : 0;

  // 1. 大区渠道产出（环形图）
  const regionDonutData = useMemo(
    () =>
      regionBreakdown.map((item, idx) => ({
        name: item.region,
        value: item.actual,
        color: REGION_PALETTE[idx % REGION_PALETTE.length],
      })),
    [regionBreakdown]
  );

  // 2. 原厂品牌渠道产出分布（横向商务蓝铂渐变条形图）
  const brandDistOption: EChartsOption = useMemo(() => {
    const ordered = [...brandBreakdown].reverse();
    return {
      tooltip: createRichAxisTooltip({ unit: '万', pointerType: 'shadow' }),
      grid: { left: 8, right: 54, top: 8, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11, formatter: '{value}万' },
      },
      yAxis: {
        type: 'category',
        data: ordered.map((b) => b.brand),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.ink, fontSize: 12, fontWeight: 600 },
      },
      series: [
        {
          name: '品牌签约产出',
          type: 'bar',
          barMaxWidth: 18,
          showBackground: true,
          backgroundStyle: { color: OA_CHART_COLORS.track, borderRadius: 6 },
          data: ordered.map((b, idx) => {
            const isTop = idx === ordered.length - 1;
            const isSelected = brandFilter !== '全部' && brandFilter === b.brand;
            return {
              value: b.actual,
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
                formatter: `${b.actual}万 · ${b.sharePct}%`,
                fontSize: 11,
                fontWeight: 600,
                color: OA_CHART_COLORS.inkSecondary,
              },
            };
          }),
        },
      ],
    };
  }, [brandBreakdown, brandFilter]);

  // 3. 渠道跟进活跃度分布 EChart
  const activityOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({ unit: '家', pointerType: 'shadow' }),
      grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: activityBreakdown.map((b) => b.label),
        axisLine: { lineStyle: { color: OA_CHART_COLORS.border } },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.inkSecondary, fontSize: 11.5 },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11, formatter: '{value}家' },
      },
      series: [
        {
          name: '渠道数量',
          type: 'bar',
          barMaxWidth: 34,
          data: activityBreakdown.map((b) => ({
            value: b.count,
            itemStyle: {
              color: vGradient(b.color, `${b.color}CC`),
              borderRadius: [6, 6, 0, 0],
            },
            label: {
              show: true,
              position: 'top',
              formatter: `${b.count}家 (${b.ratioPct}%)`,
              fontSize: 11,
              fontWeight: 600,
              color: OA_CHART_COLORS.inkSecondary,
            },
          })),
        },
      ],
    }),
    [activityBreakdown]
  );

  // 4. 核心渠道目标与实际签约对比
  const partnerCompareOption: EChartsOption = useMemo(() => {
    const names = partnerRows.map((c) => c.name.slice(0, 6));
    const targets = partnerRows.map((c) => c.target);
    const actuals = partnerRows.map((c) => c.actual);
    return {
      tooltip: createRichAxisTooltip({ unit: '万', pointerType: 'shadow' }),
      legend: { bottom: 0, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.inkSecondary } },
      grid: { left: 8, right: 16, top: 26, bottom: 32, containLabel: true },
      xAxis: {
        type: 'category',
        data: names,
        axisLine: { lineStyle: { color: OA_CHART_COLORS.border } },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.inkSecondary, fontSize: 11.5 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11, formatter: '{value}万' },
      },
      series: [
        {
          name: '渠道目标',
          type: 'bar',
          barMaxWidth: 22,
          data: targets,
          itemStyle: { color: '#D4E0F7', borderRadius: [5, 5, 0, 0] },
        },
        {
          name: '实际签约',
          type: 'bar',
          barMaxWidth: 22,
          data: actuals.map((val, i) => {
            const pct = targets[i] > 0 ? Math.round((val / targets[i]) * 100) : 0;
            return {
              value: val,
              label: {
                show: true,
                position: 'top',
                formatter: `${pct}%`,
                fontSize: 10.5,
                fontWeight: 700,
                color: pct >= 100 ? OA_CHART_COLORS.emerald : OA_CHART_COLORS.amber,
              },
            };
          }),
          itemStyle: {
            color: vGradient(OA_CHART_COLORS.cobalt, OA_CHART_COLORS.cobaltLight),
            borderRadius: [5, 5, 0, 0],
          },
        },
      ],
    };
  }, [partnerRows]);

  // 5. 直签与渠道双轨趋势
  const dualTrackTrendOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({ unit: '万', pointerType: 'line', showTotal: true }),
      legend: { bottom: 0, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.inkSecondary } },
      grid: { left: 8, right: 16, top: 20, bottom: 32, containLabel: true },
      xAxis: {
        type: 'category',
        data: monthlyTrend.map((m) => m.month),
        axisLine: { lineStyle: { color: OA_CHART_COLORS.border } },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.inkSecondary, fontSize: 11.5 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11, formatter: '{value}万' },
      },
      series: [
        {
          name: '直签客户',
          type: 'line',
          smooth: 0.38,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 7,
          data: monthlyTrend.map((m) => m.directAmount),
          lineStyle: { width: 2.5, color: OA_CHART_COLORS.cobalt },
          itemStyle: { color: OA_CHART_COLORS.cobalt, borderColor: '#FFFFFF', borderWidth: 2 },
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
          data: monthlyTrend.map((m) => m.channelAmount),
          lineStyle: { width: 2.5, color: OA_CHART_COLORS.emerald },
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 2 },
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
        value: c.actual,
        actualWan: c.actual,
        targetWan: c.target,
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
    <PageShell>
      {/* 单行筛选与导出工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="channel-ana-q"
            value={quarter}
            onChange={(v) => setQuarter(v as ChannelQuarterFilter)}
            options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
              value: q,
              label: q === 'ALL' ? '全年' : q,
            }))}
          />
          <Select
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
              onClick={() => setBrandFilter('全部')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD] transition hover:bg-[#DCE7FF]"
            >
              <VendorLogo brand={brandFilter} size="xs" />
              <span>{brandFilter}</span>
              <span className="text-slate-400">×</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="oa-btn-ghost h-8 px-3 text-xs"
          >
            <Printer className="h-3.5 w-3.5" />
            打印
          </button>
          <button
            type="button"
            onClick={handleExport}
            className={`oa-btn-primary h-8 px-3.5 text-xs ${!canExport ? 'opacity-55' : ''}`}
          >
            <Download className="h-3.5 w-3.5" />
            导出报表
          </button>
        </div>
      </FilterToolbar>

      {/* 核心指标带 */}
      <MetricBand cols={4}>
        <MetricTile
          label="渠道目标总额"
          value={`¥${summary.totalTarget.toLocaleString('zh-CN')}万`}
          tone="slate"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="渠道实际签约"
          value={`¥${summary.totalActual.toLocaleString('zh-CN')}万`}
          trend="+31.4%"
          sparkline={[3800, 4200, 4700, 5200, 5750, summary.totalActual]}
          tone="brand"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="渠道综合达成率"
          value={`${summary.attainmentRate.toFixed(1)}%`}
          progress={Math.min(100, Math.round(summary.attainmentRate))}
          tone="emerald"
          icon={<Award className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="渠道拜访活跃率"
          value={`${activeRatePct}%`}
          unit={`${summary.activePartnerCount}/${summary.partnerCount} 家`}
          progress={activeRatePct}
          tone={activeRatePct >= 75 ? 'emerald' : 'amber'}
          icon={<Activity className="h-3.5 w-3.5" />}
        />
      </MetricBand>

      <div className="space-y-4 px-4 pb-6 lg:px-6">
        {/* 第一排：大区渠道产出 + 原厂品牌产出分布 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="大区渠道产出"
            badge={region === '全部大区' ? '4 大区' : region}
            icon={<PieChart className="h-3.5 w-3.5" />}
            tone="emerald"
            className="lg:col-span-5"
          >
            <div className="flex min-h-[244px] items-center justify-center py-1">
              <DonutBreakdown
                data={regionDonutData}
                centerValue={`${summary.attainmentRate.toFixed(1)}%`}
                centerLabel="综合达成"
                unit="万"
                layout="side"
                ringSize={156}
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
            <EChart option={brandDistOption} height={192} />
            {brandBreakdown.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#EDF2F7] pt-2.5">
                {brandBreakdown.map((b) => {
                  const selected = brandFilter === b.brand;
                  return (
                    <button
                      key={b.brand}
                      type="button"
                      onClick={() =>
                        setBrandFilter((prev) => (prev === b.brand ? '全部' : b.brand))
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums transition ${
                        selected
                          ? 'bg-[#2356D8] text-white shadow-sm'
                          : 'bg-[#F8FAFC] text-slate-700 ring-1 ring-inset ring-[#E2E8F0] hover:border-[#2356D8] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                      }`}
                    >
                      <VendorLogo brand={b.brand} size="xs" />
                      <span>{b.brand}</span>
                      <span className={selected ? 'text-white/85' : 'text-slate-400'}>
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
            <EChart option={partnerCompareOption} height={240} />
          </SurfaceCard>

          <SurfaceCard
            title="渠道活跃度分布"
            badge={`均间隔 ${summary.avgFollowGapDays} 天`}
            badgeTone={summary.overdueCount > 0 ? 'amber' : 'emerald'}
            icon={<Activity className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-5"
          >
            <EChart option={activityOption} height={196} />
            <div className="mt-2 grid grid-cols-4 gap-2 border-t border-[#EDF2F7] pt-2.5 text-center text-[11px] tabular-nums">
              {activityBreakdown.map((b) => (
                <div key={b.key}>
                  <div className="text-[10.5px] text-slate-400">{b.rangeLabel}</div>
                  <div className="mt-0.5 font-bold text-slate-800">{b.count} 家</div>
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
            <EChart option={dualTrackTrendOption} height={228} />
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

        {/* 第四排：渠道绩效明细 */}
        <SurfaceCard
          title="渠道绩效明细"
          badge={`${partnerRows.length} 家`}
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[820px] text-xs">
              <thead>
                <tr>
                  <th className="px-5 py-2.5">渠道伙伴</th>
                  <th className="px-3 py-2.5">授权品牌</th>
                  <th className="px-3 py-2.5">大区 / 等级</th>
                  <th className="px-3 py-2.5 text-right">周期目标</th>
                  <th className="px-3 py-2.5 text-right">实际签约</th>
                  <th className="w-40 px-3 py-2.5">达成进度</th>
                  <th className="px-3 py-2.5 text-right">返点</th>
                  <th className="px-5 py-2.5 text-right">跟进活跃</th>
                </tr>
              </thead>
              <tbody>
                {partnerRows.map((c) => {
                  const overdueHigh = c.overdueFollowDays >= 30;
                  const overdueMed = c.overdueFollowDays > 14 && !overdueHigh;
                  return (
                    <tr key={c.id} className="oa-row">
                      <td className="px-5 py-2.5 font-semibold text-slate-900">{c.name}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {c.brands.map((b) => (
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
                      <td className="px-3 py-2.5 text-slate-600">
                        {c.region} · {c.tier}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">
                        ¥{c.target}万
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#1D46B8]">
                        ¥{c.actual}万
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <ProgressBar
                            value={Math.min(100, c.attainmentRate)}
                            tone={c.attainmentRate >= 100 ? 'emerald' : 'brand'}
                          />
                          <span className="w-10 text-right font-semibold tabular-nums">
                            {c.attainmentRate}%
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#0F8A5F]">
                        {c.rebateRate}
                      </td>
                      <td className="px-5 py-2.5 text-right tabular-nums">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                            overdueHigh
                              ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                              : overdueMed
                              ? 'bg-amber-50 text-[#B45309] ring-amber-200'
                              : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                          }`}
                        >
                          {c.overdueFollowDays} 天
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      </div>
    </PageShell>
  );
};
