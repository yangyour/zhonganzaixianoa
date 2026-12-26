import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Award, BarChart3, Download, GitMerge, Layers, PieChart, Printer, TrendingUp } from 'lucide-react';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  areaFade,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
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
import { useOAStore } from '@/store/OAStoreContext';
import { exportSafeCsv } from '@/utils/exportCsv';

export const ChannelAnalyticsPage: React.FC = () => {
  const { channels, pushToast } = useOAStore();
  const [region, setRegion] = useState('全部大区');
  const [quarter, setQuarter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');

  const scale = quarter === 'ALL' ? 1 : quarter === 'Q4' ? 0.36 : quarter === 'Q3' ? 0.28 : 0.18;

  const visibleChannels = useMemo(
    () => (region === '全部大区' ? channels : channels.filter((c) => c.region === region)),
    [channels, region]
  );

  const summary = useMemo(() => {
    const target = Math.round(visibleChannels.reduce((s, c) => s + c.annualTarget, 0) * scale);
    const actual = Math.round(visibleChannels.reduce((s, c) => s + c.actualAmount, 0) * scale);
    const rate = target > 0 ? ((actual / target) * 100).toFixed(1) : '0.0';
    const goldShare =
      actual > 0
        ? Math.round(
            (visibleChannels
              .filter((c) => c.tier === '金牌总代')
              .reduce((s, c) => s + c.actualAmount * scale, 0) /
              actual) *
              100
          )
        : 0;
    return { target, actual, rate, goldShare };
  }, [visibleChannels, scale]);

  const partnerCompareOption: EChartsOption = useMemo(() => {
    const names = visibleChannels.map((c) => c.name.slice(0, 6));
    const targets = visibleChannels.map((c) => Math.round(c.annualTarget * scale));
    const actuals = visibleChannels.map((c) => Math.round(c.actualAmount * scale));
    return {
      tooltip: createRichAxisTooltip({ unit: '万', pointerType: 'shadow' }),
      legend: { bottom: 0, textStyle: { fontSize: 11.5 } },
      grid: { left: 8, right: 16, top: 26, bottom: 32, containLabel: true },
      xAxis: { type: 'category', data: names },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}万' } },
      series: [
        {
          name: '渠道目标',
          type: 'bar',
          barMaxWidth: 24,
          data: targets,
          itemStyle: { color: '#D4E0F7', borderRadius: [5, 5, 0, 0] },
        },
        {
          name: '实际签约',
          type: 'bar',
          barMaxWidth: 24,
          data: actuals.map((val, i) => {
            const pct = targets[i] > 0 ? ((val / targets[i]) * 100).toFixed(0) : '0';
            return {
              value: val,
              label: {
                show: true,
                position: 'top',
                formatter: `${pct}%`,
                fontSize: 10.5,
                fontWeight: 700,
                color: Number(pct) >= 100 ? '#0F8A5F' : '#B45309',
              },
            };
          }),
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [5, 5, 0, 0] },
        },
      ],
    };
  }, [visibleChannels, scale]);

  const dualTrackTrendOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({ unit: '万', pointerType: 'line', showTotal: true }),
      legend: { bottom: 0, textStyle: { fontSize: 11.5 } },
      grid: { left: 8, right: 16, top: 20, bottom: 32, containLabel: true },
      xAxis: { type: 'category', data: ['7月', '8月', '9月', '10月', '11月', '12月'] },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}万' } },
      series: [
        {
          name: '直签客户签约',
          type: 'line',
          smooth: 0.38,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 8,
          data: [540, 590, 680, 650, 720, 795],
          lineStyle: { width: 2.5, color: OA_CHART_COLORS.cobalt },
          itemStyle: { color: OA_CHART_COLORS.cobalt, borderColor: '#FFFFFF', borderWidth: 2 },
          areaStyle: { color: areaFade('35, 86, 216', 0.22, 0.01) },
          emphasis: { focus: 'series' },
          blur: { lineStyle: { opacity: 0.25 } },
        },
        {
          name: '渠道伙伴签约',
          type: 'line',
          smooth: 0.38,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 8,
          data: [460, 510, 610, 645, 705, 765],
          lineStyle: { width: 2.5, color: OA_CHART_COLORS.emerald },
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 2 },
          areaStyle: { color: areaFade('15, 138, 95', 0.18, 0.01) },
          emphasis: { focus: 'series' },
          blur: { lineStyle: { opacity: 0.25 } },
        },
      ],
    }),
    []
  );

  const regionDonutData = useMemo(
    () =>
      ['华南大区', '华东大区', '华北大区', '西南大区'].map((r, i) => ({
        name: r,
        value: Math.round(
          channels.filter((c) => c.region === r).reduce((s, c) => s + c.actualAmount, 0) * scale
        ),
        color: [OA_CHART_COLORS.cobalt, OA_CHART_COLORS.emerald, OA_CHART_COLORS.amber, OA_CHART_COLORS.teal][i],
      })),
    [channels, scale]
  );

  const channelRankItems: BenchmarkRankItem[] = useMemo(() => {
    return [...visibleChannels]
      .sort((a, b) => b.actualAmount - a.actualAmount)
      .map((c) => {
        const act = Math.round(c.actualAmount * scale);
        const tgt = Math.round(c.annualTarget * scale);
        return {
          id: c.id,
          name: c.name,
          subtitle: `${c.region} · ${c.tier}`,
          value: act,
          actualWan: act,
          targetWan: tgt,
        };
      });
  }, [visibleChannels, scale]);

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedTabs
            layoutId="channel-ana-q"
            value={quarter}
            onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
            options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
              value: q,
              label: q === 'ALL' ? '全年' : q,
            }))}
          />
          <select
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            <option>全部大区</option>
            <option>华南大区</option>
            <option>华东大区</option>
            <option>华北大区</option>
            <option>西南大区</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => window.print()} className="oa-btn-ghost h-8 px-3 text-xs">
            <Printer className="h-3.5 w-3.5" />
            打印
          </button>
          <button
            type="button"
            onClick={() => {
              exportSafeCsv(
                '渠道经营业务分析',
                ['渠道名称', '大区', '等级', '目标(万)', '实际(万)', '返点'],
                visibleChannels.map((c) => [
                  c.name,
                  c.region,
                  c.tier,
                  Math.round(c.annualTarget * scale),
                  Math.round(c.actualAmount * scale),
                  c.rebateRate,
                ])
              );
              pushToast('已安全导出渠道经营分析报表', 'success');
            }}
            className="oa-btn-primary h-8 px-3.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            导出报表
          </button>
        </div>
      </FilterToolbar>

      <MetricBand cols={4}>
        <MetricTile
          label="渠道目标总额"
          value={`¥${summary.target.toLocaleString('zh-CN')}万`}
          tone="slate"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="渠道实际签约"
          value={`¥${summary.actual.toLocaleString('zh-CN')}万`}
          trend="+31.4%"
          sparkline={[3800, 4200, 4700, 5200, 5750, summary.actual]}
          tone="brand"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="渠道综合达成率"
          value={`${summary.rate}%`}
          progress={Math.min(100, Math.round(Number(summary.rate)))}
          tone="emerald"
          icon={<Award className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="金牌伙伴贡献占比"
          value={`${summary.goldShare}%`}
          progress={summary.goldShare}
          tone="brand"
          icon={<GitMerge className="h-3.5 w-3.5" />}
        />
      </MetricBand>

      <div className="space-y-4 px-6 pb-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard title="核心渠道目标与实际签约对比" icon={<BarChart3 className="h-3.5 w-3.5" />} tone="brand" className="lg:col-span-7">
            <EChart option={partnerCompareOption} height={240} />
          </SurfaceCard>
          <SurfaceCard title="各大区渠道贡献占比（点击环段筛选）" icon={<PieChart className="h-3.5 w-3.5" />} tone="emerald" className="lg:col-span-5">
            <div className="flex min-h-[240px] items-center justify-center py-2">
              <DonutBreakdown
                data={regionDonutData}
                centerValue={`${summary.rate}%`}
                centerLabel="总达成率"
                unit="万"
                layout="side"
                ringSize={160}
                activeName={region === '全部大区' ? '全部' : region}
                onSelect={(name) => setRegion((prev) => (prev === name ? '全部大区' : name))}
                className="w-full justify-center"
              />
            </div>
          </SurfaceCard>
          <SurfaceCard title="直签客户 × 渠道伙伴双轨增长趋势" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="brand" className="lg:col-span-7">
            <EChart option={dualTrackTrendOption} height={228} />
          </SurfaceCard>
          <SurfaceCard title="渠道伙伴签约贡献排行" icon={<Award className="h-3.5 w-3.5" />} tone="amber" className="lg:col-span-5">
            <BenchmarkRankChart
              items={channelRankItems}
              variant="amount"
              compact
              animateKey={`${quarter}-${region}`}
            />
          </SurfaceCard>
        </div>

        <SurfaceCard title="渠道伙伴绩效达成明细矩阵" icon={<Layers className="h-3.5 w-3.5" />} tone="brand" noPadding>
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[720px] text-xs">
              <thead>
                <tr>
                  <th className="px-5 py-2.5">渠道伙伴</th>
                  <th className="px-3 py-2.5">大区 / 等级</th>
                  <th className="px-3 py-2.5 text-right">周期目标</th>
                  <th className="px-3 py-2.5 text-right">实际签约</th>
                  <th className="px-3 py-2.5 w-44">达成进度</th>
                  <th className="px-3 py-2.5 text-right">返点档位</th>
                  <th className="px-5 py-2.5 text-right">活跃客户</th>
                </tr>
              </thead>
              <tbody>
                {visibleChannels.map((c) => {
                  const t = Math.round(c.annualTarget * scale);
                  const a = Math.round(c.actualAmount * scale);
                  const pct = t > 0 ? Math.round((a / t) * 100) : 0;
                  return (
                    <tr key={c.id} className="oa-row">
                      <td className="px-5 py-2.5 font-semibold text-slate-900">{c.name}</td>
                      <td className="px-3 py-2.5 text-slate-600">{c.region} · {c.tier}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">¥{t}万</td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#1D46B8]">¥{a}万</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <ProgressBar value={Math.min(100, pct)} tone={pct >= 100 ? 'emerald' : 'brand'} />
                          <span className="w-10 text-right font-semibold tabular-nums">{pct}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#0F8A5F]">{c.rebateRate}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums text-slate-600">{c.activeCustomers} 家</td>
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
