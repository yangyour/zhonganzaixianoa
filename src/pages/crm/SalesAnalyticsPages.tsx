import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  BarChart3,
  Clock,
  Filter,
  Layers,
  PieChart,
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
import { KpiCard } from '@/components/common/KpiCard';
import { StatusBadge } from '@/components/common/StatusBadge';
import { CategoryBar, PipelineFunnel } from '@/components/ui/DataVizKit';
import {
  MetricBand,
  PageShell,
  ProgressBar,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { AmountCell } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';

export const ProjectTargetStepPage: React.FC = () => {
  const navigate = useNavigate();
  const { visibleProjects, visibleSalesTargets, getVisibleHubRows, getSalesFunnelMetrics } = useOAStore();
  const visibleSalesContracts = getVisibleHubRows('salesContracts');
  const funnelMetrics = useMemo(() => getSalesFunnelMetrics(visibleProjects), [getSalesFunnelMetrics, visibleProjects]);
  const totalPipelineCount = funnelMetrics.reduce((s, m) => s + m.count, 0);
  const totalPipelineWan = funnelMetrics.reduce((s, m) => s + m.amountWan, 0);
  const totalWeightedWan = funnelMetrics.reduce((s, m) => s + m.weightedAmountWan, 0);

  const totalTargetWan = useMemo(
    () => visibleSalesTargets.reduce((s, t) => s + t.productTargetWan + t.renewTargetWan, 0),
    [visibleSalesTargets]
  );
  const totalActualWan = useMemo(
    () => Number(visibleSalesContracts.reduce((s, c) => s + (c.amount || 0) / 10000, 0).toFixed(1)),
    [visibleSalesContracts]
  );
  const achieveRateStr = totalTargetWan > 0 ? `${((totalActualWan / totalTargetWan) * 100).toFixed(1)}%` : '0%';

  const rankOption: EChartsOption = useMemo(() => {
    const names = visibleSalesTargets.map((t) => t.owner);
    const targets = visibleSalesTargets.map((t) => t.productTargetWan + t.renewTargetWan);
    const actuals = visibleSalesTargets.map((t) =>
      Number(
        visibleSalesContracts
          .filter((c) => c.owner === t.owner)
          .reduce((s, c) => s + (c.amount || 0) / 10000, 0)
          .toFixed(1)
      )
    );
    const weighted = visibleSalesTargets.map((t) => {
      const pipe = visibleProjects
        .filter((p) => p.salesOwner === t.owner && p.projectStatus === '跟单中')
        .reduce((s, p) => s + (p.expectedAmount / 10000) * 0.55, 0);
      return Number(pipe.toFixed(1));
    });

    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v) => `¥${v.toLocaleString('zh-CN')}万`,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const t = targets[idx] || 1;
          const a = actuals[idx] || 0;
          const pct = (a / t) * 100;
          const ok = pct >= 100;
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">目标达成率</span>
            <span style="background:${ok ? '#ECFDF5' : '#FFFBEB'};color:${ok ? '#0F8A5F' : '#B45309'};padding:1px 7px;border-radius:999px;font-weight:700;font-variant-numeric:tabular-nums;">${pct.toFixed(1)}%</span>
          </div>`;
        },
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 16, top: 20, bottom: 34, containLabel: true },
      xAxis: { type: 'category', data: names.length ? names : ['当前视角'], axisLine: { show: false } },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        {
          name: '目标',
          type: 'bar',
          barMaxWidth: 20,
          barGap: '20%',
          data: targets,
          itemStyle: { color: '#D4E0F7', borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '实际完成',
          type: 'bar',
          barMaxWidth: 20,
          data: actuals,
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '赢单加权',
          type: 'line',
          smooth: 0.35,
          showSymbol: true,
          symbol: 'circle',
          symbolSize: 7,
          data: weighted,
          lineStyle: { color: OA_CHART_COLORS.emerald, width: 2.3 },
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 2 },
          areaStyle: { color: areaFade('15, 138, 95', 0.14, 0.01) },
          emphasis: { focus: 'series' },
        },
      ],
    };
  }, [visibleProjects, visibleSalesContracts, visibleSalesTargets]);

  return (
    <PageShell>
      <MetricBand cols={4}>
        <KpiCard label="年度目标（同源）" value={totalTargetWan.toLocaleString('zh-CN')} unit="万" accent="blue" sparkline={[360, 420, 480, 530, 580, totalTargetWan]} />
        <KpiCard label="实际签约（同源）" value={totalActualWan.toLocaleString('zh-CN')} unit="万" trend={achieveRateStr} accent="emerald" sparkline={[120, 210, 290, 340, 410, Math.round(totalActualWan)]} />
        <KpiCard label="在途赢单加权（同源）" value={totalWeightedWan.toFixed(1)} unit="万" accent="violet" sparkline={[112, 128, 141, 159, 174, Math.round(totalWeightedWan)]} />
        <KpiCard label="全周期漏斗商机" value={totalPipelineCount} unit="个" trend={`¥${totalPipelineWan.toFixed(0)}万`} accent="amber" sparkline={[4, 6, 8, 9, 10, totalPipelineCount]} />
      </MetricBand>

      <div className="grid grid-cols-1 gap-4 p-6 pt-2 lg:grid-cols-12">
        <SurfaceCard
          title="业绩完成排名"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
          tone="brand"
          className="lg:col-span-6"
        >
          <EChart option={rankOption} height={276} />
        </SurfaceCard>
        <SurfaceCard
          title="标准七步法阶段转化漏斗（实时同源 · 点击下钻）"
          icon={<Filter className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-emerald-200/80">
              加权 ¥{totalWeightedWan.toFixed(1)}万 / 总盘 ¥{totalPipelineWan.toFixed(0)}万
            </span>
          }
          className="lg:col-span-6"
        >
          <PipelineFunnel
            stages={funnelMetrics}
            onSelect={(stage) =>
              navigate(`/application/sales/projectManage?stage=${encodeURIComponent(stage)}`)
            }
          />
        </SurfaceCard>
      </div>
    </PageShell>
  );
};

export const ProjectFeatureItemPage: React.FC = () => {
  const { visibleProjects } = useOAStore();
  const totalAmtWan = Number((visibleProjects.reduce((s, p) => s + p.expectedAmount, 0) / 10000).toFixed(1));
  const followData = useMemo(
    () => [
      { value: visibleProjects.filter((p) => p.followMode === '主导项目').length, name: '主导项目', color: OA_CHART_COLORS.cobalt },
      { value: visibleProjects.filter((p) => p.followMode === '选型报价').length, name: '选型报价', color: OA_CHART_COLORS.emerald },
      { value: visibleProjects.filter((p) => p.followMode === '配合跟进').length, name: '配合跟进', color: OA_CHART_COLORS.slateLight },
    ],
    [visibleProjects]
  );
  const sourceData = useMemo(() => {
    const map = new Map<string, number>();
    visibleProjects.forEach((p) => {
      const key = p.source || '自主拓展';
      map.set(key, (map.get(key) || 0) + 1);
    });
    const colors = [OA_CHART_COLORS.cobalt, OA_CHART_COLORS.emerald, OA_CHART_COLORS.amber, OA_CHART_COLORS.slateLight];
    return Array.from(map.entries()).map(([name, value], i) => ({
      name,
      value,
      color: colors[i % colors.length],
    }));
  }, [visibleProjects]);

  return (
    <PageShell>
      <MetricBand cols={3}>
        <KpiCard label="可见在途/历史项目" value={visibleProjects.length} unit="个" accent="blue" sparkline={[4, 6, 8, 9, 10, visibleProjects.length]} />
        <KpiCard label="跟单中商机" value={visibleProjects.filter((p) => p.projectStatus === '跟单中').length} unit="个" accent="emerald" sparkline={[3, 4, 5, 6, 7, visibleProjects.filter((p) => p.projectStatus === '跟单中').length]} />
        <KpiCard label="商机总盘金额" value={totalAmtWan.toLocaleString('zh-CN')} unit="万" accent="violet" sparkline={[320, 480, 620, 740, 860, Math.round(totalAmtWan)]} />
      </MetricBand>

      <div className="space-y-4 p-6 pt-2">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SurfaceCard title="跟进方式（实时同源）" icon={<PieChart className="h-3.5 w-3.5" />} tone="brand">
            <div className="flex min-h-[212px] items-center justify-center py-2">
              <DonutBreakdown
                data={followData}
                centerValue={visibleProjects.length}
                centerLabel="可见项目"
                unit="个"
                layout="side"
                ringSize={164}
                className="w-full justify-center"
              />
            </div>
          </SurfaceCard>
          <SurfaceCard title="商机来源" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="emerald">
            <div className="flex min-h-[212px] items-center justify-center py-2">
              <DonutBreakdown
                data={sourceData}
                centerValue={254}
                centerLabel="商机总数"
                unit="个"
                layout="side"
                ringSize={164}
                className="w-full justify-center"
              />
            </div>
          </SurfaceCard>
        </div>

        <SurfaceCard title="行业分布" icon={<Layers className="h-3.5 w-3.5" />} tone="amber" noPadding>
          <div className="border-b border-[#EDF2F7] px-5 py-3.5">
            <CategoryBar
              height={8}
              segments={[
                { label: '先进制造', value: 2890, displayValue: '2,890万', color: '#2356D8' },
                { label: '医疗健康', value: 1840, displayValue: '1,840万', color: '#0F8A5F' },
                { label: '新能源', value: 1420, displayValue: '1,420万', color: '#0E7490' },
                { label: '金融能源', value: 1285, displayValue: '1,285万', color: '#D97706' },
                { label: '物流交通', value: 790, displayValue: '790万', color: '#CBD5E1' },
              ]}
            />
          </div>
          <table className="oa-table text-xs">
            <thead>
              <tr>
                <th className="px-5 py-2.5">行业</th>
                <th className="px-3 py-2.5 text-right">项目数</th>
                <th className="px-3 py-2.5 text-right">自产</th>
                <th className="px-3 py-2.5 text-right">过单</th>
                <th className="px-3 py-2.5 text-right">金额</th>
                <th className="px-5 py-2.5">占比</th>
              </tr>
            </thead>
            <tbody>
              {[
                { ind: '先进制造与智能装备', count: 86, self: 71, pass: 15, amt: 2890, pct: 35.1 },
                { ind: '医疗健康与生物医药', count: 48, self: 42, pass: 6, amt: 1840, pct: 22.4 },
                { ind: '新能源与精密电子', count: 44, self: 36, pass: 8, amt: 1420, pct: 17.3 },
                { ind: '金融证券与能源电力', count: 42, self: 31, pass: 11, amt: 1285, pct: 15.6 },
                { ind: '现代物流与市政交通', count: 34, self: 26, pass: 8, amt: 790, pct: 9.6 },
              ].map((row) => (
                <tr key={row.ind} className="oa-row">
                  <td className="px-5 py-3 font-semibold text-slate-900">{row.ind}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.count}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.self}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-400">{row.pass}</td>
                  <td className="px-3 py-3 text-right">
                    <AmountCell value={row.amt} unit="万" tone="brand" />
                  </td>
                  <td className="px-5 py-3">
                    <ProgressBar value={row.pct} widthClass="w-16" tone="brand" />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="px-5 py-2.5 text-slate-900">全行业合计</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">254</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">206</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">48</td>
                <td className="px-3 py-2.5 text-right">
                  <AmountCell value={8225} unit="万" tone="brand" />
                </td>
                <td className="px-5 py-2.5 tabular-nums text-slate-700">100.0%</td>
              </tr>
            </tfoot>
          </table>
        </SurfaceCard>
      </div>
    </PageShell>
  );
};

export const ProductDistributionWarnPage: React.FC = () => {
  const navigate = useNavigate();
  const { visibleProjects } = useOAStore();
  const projects = visibleProjects;
  const matrixRows = [
    { state: '新增', huawei: { c: 92, a: 3420 }, ipg: { c: 54, a: 1280 }, wenting: { c: 28, a: 910 }, sangfor: { c: 77, a: 2615 } },
    { state: '跟单中', huawei: { c: 41, a: 1680 }, ipg: { c: 24, a: 640 }, wenting: { c: 14, a: 490 }, sangfor: { c: 35, a: 1290 } },
    { state: '已签约', huawei: { c: 38, a: 1420 }, ipg: { c: 22, a: 510 }, wenting: { c: 11, a: 350 }, sangfor: { c: 32, a: 1140 } },
    { state: '丢单', huawei: { c: 13, a: 320 }, ipg: { c: 8, a: 130 }, wenting: { c: 3, a: 70 }, sangfor: { c: 10, a: 185 } },
  ];

  const renderBrandCell = (cell: { c: number; a: number }, isLoss = false) => (
    <div className="text-right tabular-nums">
      <div className={`font-semibold ${isLoss ? 'text-[#BE123C]' : 'text-slate-900'}`}>
        ¥{cell.a.toLocaleString('zh-CN')}万
      </div>
      <div className="mt-0.5 text-[10.5px] text-slate-400">{cell.c} 个项目</div>
    </div>
  );

  const stagnant = useMemo(
    () => [...projects].sort((a, b) => (b.stagnantDays || 0) - (a.stagnantDays || 0)).slice(0, 5),
    [projects]
  );

  const brandDistOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v) => `¥${v.toLocaleString('zh-CN')}万`,
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 16, top: 18, bottom: 32, containLabel: true },
      xAxis: { type: 'category', data: ['华为', '深信服', 'IPG', '文亭'], axisLine: { show: false } },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        { name: '新增', type: 'bar', barMaxWidth: 20, data: [3420, 2615, 1280, 910], itemStyle: { color: '#D4E0F7', borderRadius: [5, 5, 0, 0] }, emphasis: { focus: 'series' } },
        { name: '跟单中', type: 'bar', barMaxWidth: 20, data: [1680, 1290, 640, 490], itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [5, 5, 0, 0] }, emphasis: { focus: 'series' } },
        { name: '已签约', type: 'bar', barMaxWidth: 20, data: [1420, 1140, 510, 350], itemStyle: { color: vGradient('#0F8A5F', '#2DB887'), borderRadius: [5, 5, 0, 0] }, emphasis: { focus: 'series' } },
        { name: '丢单', type: 'bar', barMaxWidth: 20, data: [320, 185, 130, 70], itemStyle: { color: '#FDA4AF', borderRadius: [5, 5, 0, 0] }, emphasis: { focus: 'series' } },
      ],
    }),
    []
  );

  return (
    <PageShell>
      <div className="space-y-4 p-6">
        <SurfaceCard title="产品系列分布（数量 / 金额）" icon={<Layers className="h-3.5 w-3.5" />} tone="brand" noPadding>
          <div className="border-b border-[#EDF2F7] px-5 py-4">
            <EChart option={brandDistOption} height={210} />
          </div>
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[720px] text-xs">
              <thead>
                <tr className="divide-x divide-[#EDF2F7]">
                  <th className="px-5 py-2.5">状态</th>
                  <th className="px-4 py-2.5 text-right"><StatusBadge value="华为" /></th>
                  <th className="px-4 py-2.5 text-right"><StatusBadge value="IPG" /></th>
                  <th className="px-4 py-2.5 text-right"><StatusBadge value="文亭" /></th>
                  <th className="px-4 py-2.5 text-right"><StatusBadge value="深信服" /></th>
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((row) => {
                  const isLoss = row.state === '丢单';
                  return (
                    <tr key={row.state} className="oa-row divide-x divide-[#EDF2F7]">
                      <td className="px-5 py-3 font-semibold text-slate-900">
                        <StatusBadge value={row.state === '丢单' ? '已作废' : row.state === '已签约' ? '已完成' : row.state === '跟单中' ? '进行中' : '未启动'} />
                        <span className="ml-2">{row.state}</span>
                      </td>
                      <td className="px-4 py-3">{renderBrandCell(row.huawei, isLoss)}</td>
                      <td className="px-4 py-3">{renderBrandCell(row.ipg, isLoss)}</td>
                      <td className="px-4 py-3">{renderBrandCell(row.wenting, isLoss)}</td>
                      <td className="px-4 py-3">{renderBrandCell(row.sangfor, isLoss)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SurfaceCard>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SurfaceCard title="长期停滞预警" icon={<AlertTriangle className="h-3.5 w-3.5" />} tone="rose">
            <div className="divide-y divide-[#EDF2F7]">
              {stagnant.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate(`/application/sales/projectManage?q=${encodeURIComponent(p.name)}`)}
                  className="group -mx-2 flex w-[calc(100%+16px)] items-center justify-between rounded-lg px-2 py-2.5 text-left text-xs transition hover:bg-[#F5F8FF]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">{p.name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{p.salesOwner} · {p.stage}</div>
                  </div>
                  <span className="ml-3 shrink-0 rounded-full bg-rose-50 px-2.5 py-0.5 font-semibold tabular-nums text-[#BE123C] ring-1 ring-inset ring-rose-200/80">
                    停滞 {p.stagnantDays || 0} 天
                  </span>
                </button>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard title="超期未跟进" icon={<Clock className="h-3.5 w-3.5" />} tone="amber">
            <div className="divide-y divide-[#EDF2F7]">
              {stagnant.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate(`/application/sales/projectManage?q=${encodeURIComponent(p.name)}`)}
                  className="group -mx-2 flex w-[calc(100%+16px)] items-center justify-between rounded-lg px-2 py-2.5 text-left text-xs transition hover:bg-[#F5F8FF]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">{p.customerName}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">上次跟进 {p.lastFollowAt} · {p.salesOwner}</div>
                  </div>
                  <span className="ml-3 shrink-0 font-bold tabular-nums text-[#2356D8]">
                    ¥{(p.expectedAmount / 10000).toFixed(1)}万
                  </span>
                </button>
              ))}
            </div>
          </SurfaceCard>
        </div>
      </div>
    </PageShell>
  );
};
