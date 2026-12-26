import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { BarChart3, Layers } from 'lucide-react';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  areaFade,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { Sparkline } from '@/components/ui/DataVizKit';
import {
  PageShell,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';

export const DeliveryServiceAnalyticsPage: React.FC = () => {
  const [tab, setTab] = useState<'volume' | 'issueType' | 'productLine'>('volume');

  const months = ['7月', '8月', '9月', '10月', '11月', '12月'];
  const matrixRows = [
    { name: '项目交付', vals: [18, 22, 24, 21, 26, 25], color: '#2356D8' },
    { name: 'POC 测试', vals: [6, 8, 7, 9, 10, 8], color: '#4338CA' },
    { name: '客户巡检', vals: [12, 14, 15, 16, 18, 20], color: '#0F8A5F' },
    { name: '400 工单', vals: [15, 19, 17, 22, 18, 17], color: '#0E7490' },
    { name: '技术交流（上门）', vals: [11, 13, 16, 14, 19, 18], color: '#D97706' },
    { name: '技术交流（远程）', vals: [21, 24, 20, 26, 28, 25], color: '#0284C7' },
  ];

  const issueTypeData = useMemo(
    () => [
      { value: 38, name: '策略配置与升级', color: OA_CHART_COLORS.cobalt },
      { value: 26, name: '硬件/光衰故障', color: OA_CHART_COLORS.emerald },
      { value: 21, name: 'HA / 路由异常', color: OA_CHART_COLORS.amber },
      { value: 15, name: '终端加密调优', color: OA_CHART_COLORS.teal },
      { value: 8, name: '巡检告警', color: OA_CHART_COLORS.slateLight },
    ],
    []
  );

  const chartOption: EChartsOption = useMemo(() => {
    if (tab === 'volume') {
      return {
        tooltip: createRichAxisTooltip({
          unit: ' 项',
          pointerType: 'shadow',
          showTotal: true,
          totalLabel: '月度服务总量',
        }),
        legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
        grid: { left: 8, right: 16, top: 20, bottom: 34, containLabel: true },
        xAxis: { type: 'category', data: months, axisLine: { show: false } },
        yAxis: {
          type: 'value',
          axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11 },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        series: [
          {
            name: '交付',
            type: 'bar',
            stack: 's',
            barMaxWidth: 26,
            data: [18, 22, 24, 21, 26, 25],
            itemStyle: {
              color: vGradient('#2356D8', '#5280F5'),
              borderColor: '#FFFFFF',
              borderWidth: 1.5,
              borderRadius: [0, 0, 3, 3],
            },
            emphasis: { focus: 'series' },
          },
          {
            name: '巡检',
            type: 'bar',
            stack: 's',
            barMaxWidth: 26,
            data: [12, 14, 15, 16, 18, 20],
            itemStyle: {
              color: vGradient('#0F8A5F', '#2DB887'),
              borderColor: '#FFFFFF',
              borderWidth: 1.5,
            },
            emphasis: { focus: 'series' },
          },
          {
            name: '400工单',
            type: 'bar',
            stack: 's',
            barMaxWidth: 26,
            data: [15, 19, 17, 22, 18, 17],
            itemStyle: {
              color: '#CBD5E1',
              borderColor: '#FFFFFF',
              borderWidth: 1.5,
              borderRadius: [5, 5, 0, 0],
            },
            emphasis: { focus: 'series' },
          },
          {
            name: '技术交流',
            type: 'line',
            smooth: 0.38,
            showSymbol: false,
            symbol: 'circle',
            symbolSize: 8,
            data: [32, 37, 36, 40, 47, 43],
            lineStyle: { color: OA_CHART_COLORS.amber, width: 2.4 },
            itemStyle: { color: OA_CHART_COLORS.amber, borderColor: '#FFFFFF', borderWidth: 2 },
            areaStyle: { color: areaFade('217, 119, 6', 0.16, 0.01) },
            emphasis: { focus: 'series' },
            blur: { lineStyle: { opacity: 0.25 } },
          },
        ],
      };
    }

    const counts = [34, 41, 19, 9, 5];
    const totalTickets = counts.reduce((s, v) => s + v, 0);
    return {
      tooltip: createRichAxisTooltip({
        unit: ' 单',
        pointerType: 'shadow',
        footerFormatter: (items) => {
          const val = Number(items[0]?.value ?? 0);
          const pct = totalTickets > 0 ? ((val / totalTickets) * 100).toFixed(1) : '0.0';
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">工单占比</span>
            <span style="background:#EEF3FF;color:#1D46B8;padding:1px 7px;border-radius:999px;font-weight:700;font-variant-numeric:tabular-nums;">${pct}%</span>
          </div>`;
        },
      }),
      grid: { left: 8, right: 16, top: 24, bottom: 20, containLabel: true },
      xAxis: { type: 'category', data: ['华为', '深信服', 'IPG', '文亭', '其他'], axisLine: { show: false } },
      yAxis: {
        type: 'value',
        max: 50,
        axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        {
          name: '工单量',
          type: 'bar',
          barMaxWidth: 34,
          showBackground: true,
          backgroundStyle: { color: '#F1F5F9', borderRadius: [7, 7, 0, 0] },
          data: counts.map((v, i) => ({
            value: v,
            itemStyle: {
              borderRadius: [7, 7, 0, 0],
              color:
                i === 1
                  ? vGradient('#2356D8', '#5280F5')
                  : i === 0
                  ? vGradient('#3B6BE6', '#7BA2FA')
                  : vGradient('#64748B', '#94A3B8'),
            },
          })),
          label: {
            show: true,
            position: 'top',
            distance: 6,
            formatter: '{c} 单',
            color: OA_CHART_COLORS.ink,
            fontSize: 11.5,
            fontWeight: 600,
          },
        },
      ],
    };
  }, [tab]);

  return (
    <PageShell>
      <div className="space-y-4 p-6">
        <SurfaceCard
          title="服务趋势分析"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
          tone="brand"
          extra={
            <SegmentedTabs
              layoutId="del-ana-tab"
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              options={[
                { value: 'volume', label: '项目量' },
                { value: 'issueType', label: '问题类型' },
                { value: 'productLine', label: '产品线' },
              ]}
            />
          }
        >
          {tab === 'issueType' ? (
            <div className="flex min-h-[268px] items-center justify-center py-4">
              <DonutBreakdown
                data={issueTypeData}
                centerValue={108}
                centerLabel="工单总数"
                unit="单"
                layout="side"
                ringSize={188}
                className="w-full max-w-xl justify-center"
              />
            </div>
          ) : (
            <EChart option={chartOption} height={268} />
          )}
        </SurfaceCard>

        <SurfaceCard title="月度服务量矩阵" icon={<Layers className="h-3.5 w-3.5" />} tone="emerald" noPadding>
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[760px] text-xs">
              <thead>
                <tr>
                  <th className="px-5 py-2.5">服务项</th>
                  {months.map((m) => (
                    <th key={m} className="px-3 py-2.5 text-right">{m}</th>
                  ))}
                  <th className="px-3 py-2.5 text-center">近 6 月趋势</th>
                  <th className="px-5 py-2.5 text-right text-slate-800">合计</th>
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((row) => {
                  const sum = row.vals.reduce((a, b) => a + b, 0);
                  const rowMax = Math.max(...row.vals);
                  const rowMin = Math.min(...row.vals);
                  return (
                    <tr key={row.name} className="oa-row">
                      <td className="px-5 py-3 font-semibold text-slate-800">{row.name}</td>
                      {row.vals.map((v, i) => {
                        const ratio = rowMax > rowMin ? (v - rowMin) / (rowMax - rowMin) : 0;
                        const heatCls =
                          ratio >= 0.85
                            ? 'bg-[#EEF3FF] font-bold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70'
                            : ratio >= 0.55
                            ? 'bg-[#F5F8FF] font-medium text-slate-800'
                            : 'text-slate-600';
                        return (
                          <td key={i} className="px-2.5 py-2.5 text-right tabular-nums">
                            <span className={`inline-block min-w-[34px] rounded-md px-2 py-0.5 text-right ${heatCls}`}>
                              {v}
                            </span>
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 text-center">
                        <div className="inline-flex items-center justify-center">
                          <Sparkline data={row.vals} color={row.color} width={76} height={22} />
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right font-bold tabular-nums text-slate-900">{sum}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="px-5 py-3 text-slate-900">月度总计</td>
                  {months.map((_, i) => (
                    <td key={i} className="px-3 py-3 text-right tabular-nums text-slate-900">
                      {matrixRows.reduce((s, r) => s + r.vals[i], 0)}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-center">
                    <div className="inline-flex items-center justify-center">
                      <Sparkline
                        data={months.map((_, i) => matrixRows.reduce((s, r) => s + r.vals[i], 0))}
                        color="#2356D8"
                        width={76}
                        height={22}
                      />
                    </div>
                  </td>
                  <td className="px-5 py-3 text-right font-bold tabular-nums text-[#2356D8]">
                    {matrixRows.reduce((s, r) => s + r.vals.reduce((a, b) => a + b, 0), 0)}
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
