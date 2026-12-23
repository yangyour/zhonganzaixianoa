import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { BarChart3, Download, Layers, SlidersHorizontal, Sparkles, TrendingUp } from 'lucide-react';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  hGradient,
  vGradient,
} from '@/components/common/EChart';
import { KpiCard } from '@/components/common/KpiCard';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Modal } from '@/components/common/Modal';
import { BarList, CategoryBar } from '@/components/ui/DataVizKit';
import {
  FilterToolbar,
  MetricBand,
  PageShell,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { useOAStore } from '@/store/OAStoreContext';
import { exportSafeCsv } from '@/utils/exportCsv';

export type AnalysisMode = 'salesTarget' | 'originalTarget' | 'strategicTarget' | 'customerOp' | 'productOp';

interface BusinessAnalyticsPageProps {
  mode: AnalysisMode;
}

interface BrandDef {
  key: 'huawei' | 'sangfor' | 'ipg' | 'wenting';
  label: string;
  target: number;
  actual: number;
  opp: number;
}

const BRAND_KEYS: BrandDef[] = [
  { key: 'huawei', label: '华为', target: 2430, actual: 2905, opp: 1680 },
  { key: 'sangfor', label: '深信服', target: 1990, actual: 2216, opp: 1290 },
  { key: 'ipg', label: 'IPG', target: 1090, actual: 1187, opp: 640 },
  { key: 'wenting', label: '文亭', target: 690, actual: 620, opp: 490 },
];

export const BusinessAnalyticsPage: React.FC<BusinessAnalyticsPageProps> = ({ mode }) => {
  const { targetRatios, updateTargetRatios, pushToast } = useOAStore();
  const [quarter, setQuarter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');
  const [brandFilter, setBrandFilter] = useState('全部品牌');
  const [ratioOpen, setRatioOpen] = useState(false);
  const [ratioDraft, setRatioDraft] = useState(targetRatios);

  const multiplier =
    quarter === 'ALL' ? 1 : (targetRatios[quarter.toLowerCase() as keyof typeof targetRatios] || 25) / 100;

  const visibleBrands = useMemo(
    () => (brandFilter === '全部品牌' ? BRAND_KEYS : BRAND_KEYS.filter((b) => b.label === brandFilter)),
    [brandFilter]
  );

  const pivotRows = useMemo(
    () => [
      {
        dept: '大客户销售部',
        huawei: { t: Math.round(1100 * multiplier), a: Math.round(1340 * multiplier) },
        sangfor: { t: Math.round(800 * multiplier), a: Math.round(920 * multiplier) },
        ipg: { t: Math.round(450 * multiplier), a: Math.round(512 * multiplier) },
        wenting: { t: Math.round(250 * multiplier), a: Math.round(240 * multiplier) },
      },
      {
        dept: '销售一部',
        huawei: { t: Math.round(950 * multiplier), a: Math.round(1180 * multiplier) },
        sangfor: { t: Math.round(750 * multiplier), a: Math.round(842 * multiplier) },
        ipg: { t: Math.round(400 * multiplier), a: Math.round(450 * multiplier) },
        wenting: { t: Math.round(300 * multiplier), a: Math.round(270 * multiplier) },
      },
      {
        dept: '客户经营部',
        huawei: { t: Math.round(260 * multiplier), a: Math.round(290 * multiplier) },
        sangfor: { t: Math.round(310 * multiplier), a: Math.round(344 * multiplier) },
        ipg: { t: Math.round(150 * multiplier), a: Math.round(160 * multiplier) },
        wenting: { t: Math.round(80 * multiplier), a: Math.round(70 * multiplier) },
      },
      {
        dept: '软件开发部',
        huawei: { t: Math.round(120 * multiplier), a: Math.round(95 * multiplier) },
        sangfor: { t: Math.round(130 * multiplier), a: Math.round(110 * multiplier) },
        ipg: { t: Math.round(90 * multiplier), a: Math.round(65 * multiplier) },
        wenting: { t: Math.round(60 * multiplier), a: Math.round(40 * multiplier) },
      },
    ],
    [multiplier]
  );

  const brandBarOption: EChartsOption = useMemo(() => {
    const targets = visibleBrands.map((b) => Math.round(b.target * multiplier));
    const actuals = visibleBrands.map((b) => Math.round(b.actual * multiplier));
    const opps = visibleBrands.map((b) => Math.round(b.opp * multiplier));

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
          const delta = a - t;
          const ok = pct >= 100;
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">目标达成 (${delta >= 0 ? '+' : ''}¥${delta}万)</span>
            <span style="background:${ok ? '#ECFDF5' : '#FFFBEB'};color:${ok ? '#0F8A5F' : '#B45309'};padding:1px 7px;border-radius:999px;font-weight:700;font-variant-numeric:tabular-nums;">${pct.toFixed(1)}%</span>
          </div>`;
        },
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 16, top: 26, bottom: 32, containLabel: true },
      xAxis: { type: 'category', data: visibleBrands.map((b) => b.label), axisLine: { show: false } },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        {
          name: '目标',
          type: 'bar',
          barMaxWidth: 26,
          barGap: '18%',
          data: targets,
          itemStyle: { color: '#D4E0F7', borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: mode === 'strategicTarget' ? '签约' : '实际',
          type: 'bar',
          barMaxWidth: 26,
          data: actuals.map((val, i) => {
            const pct = targets[i] > 0 ? (val / targets[i]) * 100 : 0;
            return {
              value: val,
              label: {
                show: true,
                position: 'top',
                distance: 5,
                formatter: `${pct.toFixed(1)}%`,
                color: pct >= 100 ? '#0F8A5F' : '#B45309',
                fontSize: 10.5,
                fontWeight: 700,
              },
            };
          }),
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        ...(mode === 'strategicTarget'
          ? [
              {
                name: '商机',
                type: 'bar' as const,
                barMaxWidth: 26,
                data: opps,
                itemStyle: { color: vGradient('#0F8A5F', '#2DB887'), borderRadius: [5, 5, 0, 0] },
                emphasis: { focus: 'series' as const },
              },
            ]
          : []),
      ],
    };
  }, [multiplier, mode, visibleBrands]);

  if (mode === 'customerOp') {
    const contributionValues = [1285, 1060, 940, 825, 760, 645, 580, 495];
    const contributionTotal = contributionValues.reduce((s, v) => s + v, 0);

    const customerContributionOption: EChartsOption = {
      tooltip: createRichAxisTooltip({
        pointerType: 'none',
        valueFormatter: (v) => `¥${v.toLocaleString('zh-CN')}万`,
        footerFormatter: (items) => {
          const val = Number(items[0]?.value ?? 0);
          const share = contributionTotal > 0 ? ((val / contributionTotal) * 100).toFixed(1) : '0.0';
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">占核心客户 TOP 8 签约比重</span>
            <span style="background:#EEF3FF;color:#1D46B8;padding:1px 7px;border-radius:999px;font-weight:700;font-variant-numeric:tabular-nums;">${share}%</span>
          </div>`;
        },
      }),
      grid: { left: 8, right: 68, top: 10, bottom: 4, containLabel: true },
      xAxis: {
        type: 'value',
        max: 1450,
        axisLabel: {
          formatter: (v: number) => `¥${v}万`,
          color: OA_CHART_COLORS.muted,
          fontSize: 11,
        },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          margin: 12,
          formatter: (name: string, index: number) => {
            const r = index + 1;
            const k = r === 1 ? 'r1' : r <= 3 ? 'r2' : 'rn';
            return `{${k}|${String(r).padStart(2, '0')}}  {lbl|${name}}`;
          },
          rich: {
            r1: {
              width: 20,
              height: 18,
              lineHeight: 18,
              align: 'center',
              borderRadius: 5,
              backgroundColor: '#2356D8',
              color: '#FFFFFF',
              fontSize: 10,
              fontWeight: 700,
            },
            r2: {
              width: 20,
              height: 18,
              lineHeight: 18,
              align: 'center',
              borderRadius: 5,
              backgroundColor: '#EEF3FF',
              color: '#1D46B8',
              fontSize: 10,
              fontWeight: 700,
            },
            rn: {
              width: 20,
              height: 18,
              lineHeight: 18,
              align: 'center',
              borderRadius: 5,
              backgroundColor: '#F1F5F9',
              color: '#64748B',
              fontSize: 10,
              fontWeight: 600,
            },
            lbl: { color: OA_CHART_COLORS.ink, fontSize: 12, fontWeight: 500 },
          },
        },
        data: ['迈瑞医疗', '华强智造', '比亚迪精密', '南方电网', '顺丰科技', '广发证券', '招商局港口', '大族激光'],
      },
      series: [
        {
          name: '年度签约产出',
          type: 'bar',
          barWidth: 12,
          showBackground: true,
          backgroundStyle: { color: '#F1F5F9', borderRadius: 6 },
          data: contributionValues.map((v, i) => ({
            value: v,
            itemStyle: {
              borderRadius: 6,
              color:
                i < 3
                  ? hGradient('#1B44B0', '#4C7CF3')
                  : hGradient('#5B87F6', '#93B4FA'),
            },
          })),
          label: {
            show: true,
            position: 'right',
            distance: 8,
            formatter: (p: { value: unknown }) => `¥${Number(p.value).toLocaleString('zh-CN')}万`,
            color: '#334155',
            fontSize: 11,
            fontWeight: 600,
          },
        },
      ],
    };

    return (
      <PageShell>
        <MetricBand cols={4}>
          <KpiCard label="客户总家数" value={77} unit="家" accent="blue" sparkline={[58, 62, 66, 70, 74, 77]} />
          <KpiCard label="跟单中客户" value={35} unit="家" subLabel="覆盖 45.5%" accent="violet" sparkline={[22, 25, 28, 30, 33, 35]} />
          <KpiCard label="本年复购产出" value={30} unit="家" trend="复购 78%" accent="emerald" sparkline={[16, 19, 22, 25, 28, 30]} />
          <KpiCard label="累计签约客户" value={37} unit="家" subLabel="满意度 4.82" accent="amber" sparkline={[24, 27, 29, 32, 35, 37]} />
        </MetricBand>

        <div className="grid grid-cols-1 gap-4 p-6 pt-2 lg:grid-cols-12">
          <SurfaceCard title="核心客户价值贡献 TOP 8（签约产出）" icon={<BarChart3 className="h-3.5 w-3.5" />} tone="brand" className="lg:col-span-7">
            <EChart option={customerContributionOption} height={292} />
          </SurfaceCard>
          <SurfaceCard title="产出结构" icon={<Sparkles className="h-3.5 w-3.5" />} tone="emerald" className="lg:col-span-5">
            <div className="space-y-4">
              <CategoryBar
                height={8}
                segments={[
                  { label: '老客复购', value: 4120, displayValue: '4,120万', color: '#2356D8' },
                  { label: '新客签约', value: 1680, displayValue: '1,680万', color: '#0F8A5F' },
                  { label: '维保续费', value: 1128, displayValue: '1,128万', color: '#D97706' },
                ]}
              />
              <BarList
                items={[
                  { label: '老客户复购', value: 4120, displayValue: '4,120 万', badge: '59.5%', color: '#2356D8' },
                  { label: '新客户签约', value: 1680, displayValue: '1,680 万', badge: '24.2%', color: '#0F8A5F' },
                  { label: '维保续费', value: 1128, displayValue: '1,128 万', badge: '16.3%', color: '#D97706' },
                  { label: '高活跃客户', value: 2520, displayValue: '28 家', badge: '36.4%', color: '#0E7490' },
                ]}
              />
            </div>
          </SurfaceCard>
        </div>
      </PageShell>
    );
  }

  if (mode === 'productOp') {
    return (
      <PageShell>
        <div className="space-y-4 p-6">
          <SurfaceCard title="品牌目标与实绩对比" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="brand">
            <EChart option={brandBarOption} height={260} />
          </SurfaceCard>
          <SurfaceCard title="品牌经营明细" icon={<Layers className="h-3.5 w-3.5" />} tone="emerald" noPadding>
            <table className="oa-table text-xs">
              <thead>
                <tr>
                  <th className="px-5 py-2.5">品牌</th>
                  <th className="px-3 py-2.5 text-right">客户家数</th>
                  <th className="px-3 py-2.5 text-right">新购达成</th>
                  <th className="px-3 py-2.5 text-right">续费达成</th>
                  <th className="px-5 py-2.5">综合达成</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { brand: '华为', clients: 26, newPct: '124.2%', renewPct: '108.5%', totalVal: 119.5 },
                  { brand: '深信服', clients: 19, newPct: '116.8%', renewPct: '112.0%', totalVal: 111.4 },
                  { brand: 'IPG', clients: 16, newPct: '110.5%', renewPct: '104.2%', totalVal: 108.9 },
                  { brand: '文亭', clients: 9, newPct: '92.4%', renewPct: '88.0%', totalVal: 89.9 },
                ].map((row) => (
                  <tr key={row.brand} className="oa-row">
                    <td className="px-5 py-3"><StatusBadge value={row.brand} /></td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.clients}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.newPct}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.renewPct}</td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <ProgressBar
                          value={Math.min(100, row.totalVal)}
                          showLabel={false}
                          widthClass="w-16"
                          tone={row.totalVal >= 100 ? 'emerald' : 'amber'}
                        />
                        <span className={`font-bold tabular-nums ${row.totalVal >= 100 ? 'text-[#0F8A5F]' : 'text-[#B45309]'}`}>
                          {row.totalVal.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="px-5 py-2.5 text-slate-900">全品牌合计</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">70</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">115.6%</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">106.4%</td>
                  <td className="px-5 py-2.5 font-bold tabular-nums text-[#2356D8]">111.7%</td>
                </tr>
              </tfoot>
            </table>
          </SurfaceCard>
        </div>
      </PageShell>
    );
  }

  const renderTriple = (cell: { t: number; a: number }, emphasize = false) => {
    const pctNum = cell.t > 0 ? (cell.a / cell.t) * 100 : 0;
    const pct = pctNum.toFixed(1);
    const hit = pctNum >= 100;
    return (
      <div className="space-y-1 text-right tabular-nums">
        <div className="flex items-baseline justify-end gap-1.5">
          <span className={`font-bold ${emphasize ? 'text-[#2356D8]' : 'text-slate-900'}`}>
            {cell.a.toLocaleString('zh-CN')}
          </span>
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-inset ${
              hit
                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                : 'bg-amber-50 text-[#B45309] ring-amber-200/80'
            }`}
          >
            {pct}%
          </span>
        </div>
        <div className="ml-auto h-1 w-20 overflow-hidden rounded-full bg-[#E8EDF5]">
          <div
            className={`h-full rounded-full ${hit ? 'bg-[#0F8A5F]' : 'bg-[#D97706]'}`}
            style={{ width: `${Math.min(100, Math.round(pctNum))}%` }}
          />
        </div>
        <div className="text-[10.5px] text-slate-400">目标 {cell.t.toLocaleString('zh-CN')}</div>
      </div>
    );
  };

  const exportPivotCsv = () => {
    const headers = ['部门', '合计实际', '合计目标', ...visibleBrands.map((b) => `${b.label}实际`)];
    const rows = pivotRows.map((row) => {
      const sumA = visibleBrands.reduce((s, b) => s + row[b.key].a, 0);
      const sumT = visibleBrands.reduce((s, b) => s + row[b.key].t, 0);
      return [row.dept, sumA, sumT, ...visibleBrands.map((b) => row[b.key].a)];
    });
    exportSafeCsv(`业绩透视_${quarter}_${brandFilter}`, headers, rows);
    pushToast('已安全导出透视表', 'success');
  };

  const ratioSum = ratioDraft.q1 + ratioDraft.q2 + ratioDraft.q3 + ratioDraft.q4;

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedTabs
            layoutId={`ana-q-${mode}`}
            value={quarter}
            onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
            options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
              value: q,
              label: q === 'ALL' ? '全年' : q,
            }))}
          />
          <span className="hidden text-xs tabular-nums text-slate-400 md:inline">
            Q1 {targetRatios.q1}% · Q2 {targetRatios.q2}% · Q3 {targetRatios.q3}% · Q4 {targetRatios.q4}%
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            <option>全部品牌</option>
            <option>华为</option>
            <option>深信服</option>
            <option>IPG</option>
            <option>文亭</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setRatioDraft(targetRatios);
              setRatioOpen(true);
            }}
            className="oa-btn-ghost h-8 text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            调整比例
          </button>
          <button type="button" onClick={exportPivotCsv} className="oa-btn-brand h-8 px-3.5 text-xs">
            <Download className="h-3.5 w-3.5" />
            导出透视表
          </button>
        </div>
      </FilterToolbar>

      <div className="space-y-4 p-6">
        <SurfaceCard title="品牌目标与实绩对比" icon={<BarChart3 className="h-3.5 w-3.5" />} tone="brand">
          <EChart option={brandBarOption} height={240} />
        </SurfaceCard>

        <SurfaceCard
          title={`部门 × 品牌透视表${brandFilter !== '全部品牌' ? ` · ${brandFilter}` : ''}`}
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={<span className="text-xs text-slate-400">单位：万元</span>}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[640px] text-xs">
              <thead>
                <tr className="divide-x divide-[#EDF2F7]">
                  <th className="sticky left-0 z-20 bg-[#F6F8FB] px-5 py-2.5">部门</th>
                  <th className="bg-[#EEF3FF]/60 px-4 py-2.5 text-right text-[#1D46B8]">
                    {brandFilter === '全部品牌' ? '总业绩' : `${brandFilter}小计`}
                  </th>
                  {visibleBrands.map((b) => (
                    <th key={b.key} className="px-4 py-2.5 text-right">
                      {b.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pivotRows.map((row) => {
                  const totalCell = {
                    t: visibleBrands.reduce((s, b) => s + row[b.key].t, 0),
                    a: visibleBrands.reduce((s, b) => s + row[b.key].a, 0),
                  };
                  return (
                    <tr key={row.dept} className="oa-row group divide-x divide-[#EDF2F7]">
                      <td className="sticky left-0 z-10 bg-white px-5 py-3 font-semibold text-slate-900 transition-colors group-hover:bg-[#F5F8FF] group-hover:text-[#2356D8]">
                        {row.dept}
                      </td>
                      <td className="bg-[#F8FAFF] px-4 py-3">{renderTriple(totalCell, true)}</td>
                      {visibleBrands.map((b) => (
                        <td key={b.key} className="px-4 py-3">
                          {renderTriple(row[b.key])}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="divide-x divide-[#E2E8F0]">
                  <td className="sticky left-0 z-10 bg-[#F6F8FB] px-5 py-3 font-bold text-slate-900">全公司合计</td>
                  <td className="bg-[#EEF3FF]/70 px-4 py-3">
                    {renderTriple(
                      {
                        t: pivotRows.reduce((s, r) => s + visibleBrands.reduce((sb, b) => sb + r[b.key].t, 0), 0),
                        a: pivotRows.reduce((s, r) => s + visibleBrands.reduce((sb, b) => sb + r[b.key].a, 0), 0),
                      },
                      true
                    )}
                  </td>
                  {visibleBrands.map((b) => (
                    <td key={b.key} className="px-4 py-3">
                      {renderTriple({
                        t: pivotRows.reduce((s, r) => s + r[b.key].t, 0),
                        a: pivotRows.reduce((s, r) => s + r[b.key].a, 0),
                      })}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </SurfaceCard>
      </div>

      {/* 季度权重就地调整弹窗 */}
      <Modal
        open={ratioOpen}
        onClose={() => setRatioOpen(false)}
        title="调整季度比例"
        subtitle={`当前合计 ${ratioSum}%`}
        footer={
          <button
            type="button"
            onClick={() => {
              if (Math.abs(ratioSum - 100) > 0.01) {
                pushToast(`四个季度合计需为 100%（当前 ${ratioSum}%）`, 'warning');
                return;
              }
              updateTargetRatios(ratioDraft);
              setRatioOpen(false);
            }}
            className="oa-btn-brand text-xs"
          >
            应用
          </button>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-xs">
          {(['q1', 'q2', 'q3', 'q4'] as const).map((k) => (
            <div key={k}>
              <label className="mb-1 block font-medium uppercase text-slate-600">{k} (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={ratioDraft[k]}
                onChange={(e) => setRatioDraft((prev) => ({ ...prev, [k]: Number(e.target.value) || 0 }))}
                className="oa-input tabular-nums"
              />
            </div>
          ))}
        </div>
      </Modal>
    </PageShell>
  );
};
