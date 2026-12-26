import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  BarChart3,
  Download,
  Layers,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { KpiCard } from '@/components/common/KpiCard';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { Modal } from '@/components/common/Modal';
import { BarList, CategoryBar } from '@/components/ui/DataVizKit';
import { BenchmarkRankChart } from '@/components/ui/BenchmarkRankChart';
import { OrgPerformanceMatrix } from '@/components/ui/OrgPerformanceMatrix';
import {
  FilterPillGroup,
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
  const {
    visibleSalesTargets,
    getVisibleHubRows,
    visibleProjects,
    targetRatios,
    updateTargetRatios,
    hasPermission,
    pushToast,
  } = useOAStore();
  const [year, setYear] = useState<'2026' | '2025'>('2026');
  const [contractType, setContractType] = useState<'全部' | '新购' | '续费'>('全部');
  const [quarter, setQuarter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');
  const [brandFilter, setBrandFilter] = useState('全部品牌');
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [ratioOpen, setRatioOpen] = useState(false);
  const [ratioDraft, setRatioDraft] = useState(targetRatios);

  const visibleSalesContracts = getVisibleHubRows('salesContracts');
  const yearFactor = year === '2026' ? 1 : 0.84;
  const typeFactor = contractType === '全部' ? 1 : contractType === '新购' ? 0.74 : 0.26;
  const multiplier =
    (quarter === 'ALL' ? 1 : (targetRatios[quarter.toLowerCase() as keyof typeof targetRatios] || 25) / 100) *
    yearFactor *
    typeFactor;

  const normalizeBrandKey = (b?: string): BrandDef['key'] => {
    const s = (b || '').toLowerCase();
    if (s.includes('华为') || s.includes('huawei')) return 'huawei';
    if (s.includes('深信服') || s.includes('sangfor')) return 'sangfor';
    if (s.includes('ipg') || s.includes('ip-guard')) return 'ipg';
    return 'wenting';
  };

  interface PivotCell {
    t: number;
    a: number;
  }
  interface PivotNode {
    id: string;
    name: string;
    level: 'dept' | 'team' | 'rep';
    roleHint?: string;
    huawei: PivotCell;
    sangfor: PivotCell;
    ipg: PivotCell;
    wenting: PivotCell;
    children?: PivotNode[];
  }

  // 从 Store 的 visibleSalesTargets + visibleSalesContracts + visibleProjects 实时构建 3 级透视树（含 mode 差异计算）
  const pivotTree: PivotNode[] = useMemo(() => {
    const emptyCells = (): Record<BrandDef['key'], PivotCell> => ({
      huawei: { t: 0, a: 0 },
      sangfor: { t: 0, a: 0 },
      ipg: { t: 0, a: 0 },
      wenting: { t: 0, a: 0 },
    });
    const addCells = (dst: Record<BrandDef['key'], PivotCell>, src: Record<BrandDef['key'], PivotCell>) => {
      (['huawei', 'sangfor', 'ipg', 'wenting'] as const).forEach((k) => {
        dst[k].t += src[k].t;
        dst[k].a += src[k].a;
      });
    };

    const deptMap = new Map<string, Map<string, PivotNode[]>>();
    const modeScale = mode === 'originalTarget' ? 0.92 : mode === 'strategicTarget' ? 0.78 : 1;

    visibleSalesTargets.forEach((st) => {
      const cells = emptyCells();
      st.brandTargets.forEach((bt) => {
        if (mode === 'strategicTarget' && !bt.isStrategic) return;
        const bk = normalizeBrandKey(bt.brand);
        cells[bk].t += Math.round(bt.targetWan * multiplier * modeScale);
      });
      visibleSalesContracts
        .filter((sc) => sc.owner === st.owner)
        .forEach((sc) => {
          const bk = normalizeBrandKey(sc.brand);
          cells[bk].a += Math.round(((sc.amount || 0) / 10000) * multiplier);
        });
      // 若当期尚无直接绑定合同，用已签约商机自动回填
      if (cells.huawei.a + cells.sangfor.a + cells.ipg.a + cells.wenting.a === 0) {
        visibleProjects
          .filter((p) => p.salesOwner === st.owner && p.projectStatus === '签约')
          .forEach((p) => {
            const bk = normalizeBrandKey(p.brand);
            cells[bk].a += Math.round((p.expectedAmount / 10000) * multiplier);
          });
      }

      const repNode: PivotNode = {
        id: `rep-${st.id}`,
        name: st.owner,
        level: 'rep',
        roleHint: `主管 ${st.leader}`,
        ...cells,
      };
      const teamName = `${st.leader}团队`;
      if (!deptMap.has(st.dept)) deptMap.set(st.dept, new Map());
      const tMap = deptMap.get(st.dept)!;
      const arr = tMap.get(teamName) || [];
      arr.push(repNode);
      tMap.set(teamName, arr);
    });

    const result: PivotNode[] = [];
    let dIdx = 1;
    deptMap.forEach((tMap, deptName) => {
      const deptCells = emptyCells();
      const teamNodes: PivotNode[] = [];
      let tIdx = 1;
      tMap.forEach((reps, teamName) => {
        const teamCells = emptyCells();
        reps.forEach((r) => addCells(teamCells, r));
        addCells(deptCells, teamCells);
        teamNodes.push({
          id: `team-${dIdx}-${tIdx}`,
          name: teamName,
          level: 'team',
          ...teamCells,
          children: reps,
        });
        tIdx += 1;
      });
      result.push({
        id: `dept-${dIdx}`,
        name: deptName,
        level: 'dept',
        ...deptCells,
        children: teamNodes,
      });
      dIdx += 1;
    });
    return result;
  }, [mode, multiplier, visibleProjects, visibleSalesContracts, visibleSalesTargets]);

  const liveBrandDefs: BrandDef[] = useMemo(() => {
    const labels: { key: BrandDef['key']; label: string }[] = [
      { key: 'huawei', label: '华为' },
      { key: 'sangfor', label: '深信服' },
      { key: 'ipg', label: 'IPG' },
      { key: 'wenting', label: '文亭' },
    ];
    return labels.map(({ key, label }) => {
      const target = pivotTree.reduce((s, n) => s + n[key].t, 0);
      const actual = pivotTree.reduce((s, n) => s + n[key].a, 0);
      const opp = Math.round(
        visibleProjects
          .filter((p) => p.projectStatus === '跟单中' && normalizeBrandKey(p.brand) === key)
          .reduce((s, p) => s + p.expectedAmount / 10000, 0)
      );
      return { key, label, target, actual, opp };
    });
  }, [pivotTree, visibleProjects]);

  const visibleBrands = useMemo(
    () => (brandFilter === '全部品牌' ? liveBrandDefs : liveBrandDefs.filter((b) => b.label === brandFilter)),
    [brandFilter, liveBrandDefs]
  );

  const pivotRows = pivotTree;

  const toggleExpandAll = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    const walk = (nodes: PivotNode[]) => {
      nodes.forEach((n) => {
        if (n.children && n.children.length > 0) {
          next[n.id] = expand;
          walk(n.children);
        }
      });
    };
    walk(pivotTree);
    setExpandedNodes(next);
  };

  const flattenedVisibleNodes = useMemo(() => {
    const out: PivotNode[] = [];
    const walk = (nodes: PivotNode[]) => {
      nodes.forEach((n) => {
        out.push(n);
        if (n.children && n.children.length > 0 && expandedNodes[n.id]) {
          walk(n.children);
        }
      });
    };
    walk(pivotTree);
    return out;
  }, [pivotTree, expandedNodes]);

  const brandBarOption: EChartsOption = useMemo(() => {
    const targets = visibleBrands.map((b) => Math.round(b.target * multiplier));
    const actuals = visibleBrands.map((b) => Math.round(b.actual * multiplier));
    const opps = visibleBrands.map((b) => Math.round(b.opp * multiplier));
    const achieveRates = visibleBrands.map((_, i) =>
      targets[i] > 0 ? Number(((actuals[i] / targets[i]) * 100).toFixed(1)) : 0
    );

    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v, name) =>
          name === '达成率' ? `${v.toFixed(1)}%` : `¥${v.toLocaleString('zh-CN')}万`,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const t = targets[idx] || 1;
          const a = actuals[idx] || 0;
          const pct = (a / t) * 100;
          const delta = a - t;
          const ok = pct >= 100;
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">目标差额 (${delta >= 0 ? '+' : ''}¥${delta}万)</span>
            <span style="background:${ok ? '#ECFDF5' : '#FFFBEB'};color:${ok ? '#0F8A5F' : '#B45309'};padding:1px 7px;border-radius:999px;font-weight:700;font-variant-numeric:tabular-nums;">${pct.toFixed(1)}%</span>
          </div>`;
        },
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 14, top: 30, bottom: 34, containLabel: true },
      xAxis: { type: 'category', data: visibleBrands.map((b) => b.label), axisLine: { show: false } },
      yAxis: [
        {
          type: 'value',
          axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: 11 },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          min: 0,
          max: 150,
          axisLabel: { formatter: '{value}%', color: OA_CHART_COLORS.muted, fontSize: 10.5 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '目标',
          type: 'bar',
          barMaxWidth: 26,
          barGap: '20%',
          data: targets,
          itemStyle: { color: '#DCE6F9', borderRadius: [6, 6, 0, 0] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: mode === 'strategicTarget' ? '签约' : '实际',
          type: 'bar',
          barMaxWidth: 26,
          data: actuals,
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [6, 6, 0, 0] },
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.25)' },
          },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        ...(mode === 'strategicTarget'
          ? [
              {
                name: '商机',
                type: 'bar' as const,
                barMaxWidth: 26,
                data: opps,
                itemStyle: { color: vGradient('#0E7490', '#22B8CF'), borderRadius: [6, 6, 0, 0] },
                emphasis: { focus: 'series' as const },
                blur: { itemStyle: { opacity: 0.25 } },
              },
            ]
          : []),
        {
          name: '达成率',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: 8,
          data: achieveRates,
          lineStyle: { color: '#0F8A5F', width: 2.4 },
          itemStyle: { color: '#0F8A5F', borderColor: '#FFFFFF', borderWidth: 2 },
          label: {
            show: true,
            position: 'top',
            distance: 6,
            formatter: '{c}%',
            color: '#0F8A5F',
            fontSize: 10.5,
            fontWeight: 700,
          },
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            lineStyle: { color: '#94A3B8', type: 'dashed', width: 1 },
            label: {
              position: 'insideEndTop',
              formatter: '100%达标线',
              fontSize: 10,
              color: '#64748B',
            },
            data: [{ yAxis: 100 }],
          },
        },
      ],
    };
  }, [multiplier, mode, visibleBrands]);

  if (mode === 'customerOp') {
    const customerRankItems = [
      { id: 'c1', name: '迈瑞医疗', subtitle: '医疗器械 · 战略KA', value: 1285 },
      { id: 'c2', name: '华强智造', subtitle: '高端制造 · 战略KA', value: 1060 },
      { id: 'c3', name: '比亚迪精密', subtitle: '汽车制造 · 战略KA', value: 940 },
      { id: 'c4', name: '南方电网', subtitle: '能源央企 · 核心客户', value: 825 },
      { id: 'c5', name: '顺丰科技', subtitle: '物流科技 · 核心客户', value: 760 },
      { id: 'c6', name: '广发证券', subtitle: '证券金融 · 核心客户', value: 645 },
      { id: 'c7', name: '招商局港口', subtitle: '港口物流 · 重点客户', value: 580 },
      { id: 'c8', name: '大族激光', subtitle: '装备制造 · 重点客户', value: 495 },
    ];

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
            <BenchmarkRankChart items={customerRankItems} variant="amount" />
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
                    <td className="px-5 py-3">
                      <VendorLogo brand={row.brand} size="sm" variant="tile" showName />
                    </td>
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

  const exportPivotCsv = () => {
    if (!hasPermission('data:export')) {
      pushToast('权限拦截：当前账号无「数据导出」权限，已拒绝导出透视表', 'warning');
      return;
    }
    const headers = ['层级', '组织/人员', '合计实际', '合计目标', ...visibleBrands.map((b) => `${b.label}实际`)];
    const rows = flattenedVisibleNodes.map((row) => {
      const sumA = visibleBrands.reduce((s, b) => s + row[b.key].a, 0);
      const sumT = visibleBrands.reduce((s, b) => s + row[b.key].t, 0);
      const levelLabel = row.level === 'dept' ? '部门' : row.level === 'team' ? '小组' : '业务员';
      return [levelLabel, row.name, sumA, sumT, ...visibleBrands.map((b) => row[b.key].a)];
    });
    exportSafeCsv(`业绩透视_${year}_${quarter}_${contractType}_${brandFilter}`, headers, rows);
    pushToast('已安全导出三级业绩透视表', 'success');
  };

  const ratioSum = ratioDraft.q1 + ratioDraft.q2 + ratioDraft.q3 + ratioDraft.q4;

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId={`ana-q-${mode}`}
            value={quarter}
            onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
            options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
              value: q,
              label: q === 'ALL' ? '全年' : q,
            }))}
          />
          <SegmentedTabs
            layoutId={`ana-year-${mode}`}
            value={year}
            onChange={(v) => setYear(v as '2026' | '2025')}
            options={[
              { value: '2026', label: '2026' },
              { value: '2025', label: '2025' },
            ]}
          />
          <SegmentedTabs
            layoutId={`ana-type-${mode}`}
            value={contractType}
            onChange={(v) => setContractType(v as '全部' | '新购' | '续费')}
            options={[
              { value: '全部', label: '全部合同' },
              { value: '新购', label: '新购' },
              { value: '续费', label: '续费' },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <FilterPillGroup
            layoutId={`ana-brand-${mode}`}
            value={brandFilter}
            onChange={setBrandFilter}
            options={['全部品牌', '华为', '深信服', 'IPG', '文亭'].map((b) => ({
              value: b,
              label: b === '全部品牌' ? '全部' : b,
              icon: b !== '全部品牌' ? <VendorLogo brand={b} size="xs" /> : undefined,
            }))}
          />
          <button
            type="button"
            onClick={() => {
              setRatioDraft(targetRatios);
              setRatioOpen(true);
            }}
            className="oa-btn-ghost h-8 text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            季度比例
          </button>
          <button type="button" onClick={exportPivotCsv} className="oa-btn-brand h-8 px-3.5 text-xs">
            <Download className="h-3.5 w-3.5" />
            导出
          </button>
        </div>
      </FilterToolbar>

      <div className="space-y-4 p-6">
        <SurfaceCard title="品牌目标与实绩对比" icon={<BarChart3 className="h-3.5 w-3.5" />} tone="brand">
          <EChart option={brandBarOption} height={240} />
        </SurfaceCard>

        <OrgPerformanceMatrix
          title={`组织业绩透视${brandFilter !== '全部品牌' ? ` · ${brandFilter}` : ''}`}
          nodes={pivotRows}
          brands={visibleBrands}
          brandFilterLabel={brandFilter}
          expandedNodes={expandedNodes}
          onToggleNode={(id) =>
            setExpandedNodes((prev) => ({ ...prev, [id]: !prev[id] }))
          }
          onToggleExpandAll={toggleExpandAll}
        />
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
        <div className="space-y-3 text-xs">
          {(['q1', 'q2', 'q3', 'q4'] as const).map((k) => (
            <div key={k} className="rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] p-2.5">
              <div className="mb-1 flex items-center justify-between">
                <label className="font-semibold uppercase text-slate-700">{k} 季度权重</label>
                <span className="font-mono font-bold text-[#2356D8]">{ratioDraft[k]}%</span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={ratioDraft[k]}
                  onChange={(e) => setRatioDraft((prev) => ({ ...prev, [k]: Number(e.target.value) || 0 }))}
                  className="flex-1 accent-[#2356D8]"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={ratioDraft[k]}
                  onChange={(e) => setRatioDraft((prev) => ({ ...prev, [k]: Number(e.target.value) || 0 }))}
                  className="oa-input h-7 w-16 py-0 text-right tabular-nums"
                />
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </PageShell>
  );
};
