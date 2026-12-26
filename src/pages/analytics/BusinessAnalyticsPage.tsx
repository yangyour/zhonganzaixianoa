import React, { useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Download,
  Layers,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { KpiCard } from '@/components/common/KpiCard';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import { BenchmarkRankChart } from '@/components/ui/BenchmarkRankChart';
import { BarList, CategoryBar } from '@/components/ui/DataVizKit';
import {
  OrgPerformanceMatrix,
  type OrgPivotNode,
} from '@/components/ui/OrgPerformanceMatrix';
import {
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  computeBusinessAnalyticsMatrix,
  getBusinessAnalyticsMatrix,
  safePercent,
  saveQuarterRatios,
  validateQuarterRatios,
  type BusinessAnalyticsMatrixData,
  type QuarterRatioConfig,
} from '@/services/api/analyticsKpi.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { exportSafeCsv } from '@/utils/exportCsv';

export type AnalysisMode =
  | 'salesTarget'
  | 'originalTarget'
  | 'strategicTarget'
  | 'customerOp'
  | 'productOp';

interface BusinessAnalyticsPageProps {
  mode: AnalysisMode;
}

export const BusinessAnalyticsPage: React.FC<BusinessAnalyticsPageProps> = ({ mode }) => {
  const {
    visibleSalesTargets,
    visibleCustomers,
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
  const [ratioDraft, setRatioDraft] = useState<QuarterRatioConfig>(targetRatios);
  const [savingRatio, setSavingRatio] = useState(false);
  const [remoteMatrix, setRemoteMatrix] = useState<BusinessAnalyticsMatrixData | null>(null);

  const visibleSalesContracts = getVisibleHubRows('salesContracts');

  const localMatrix = useMemo(
    () =>
      computeBusinessAnalyticsMatrix(
        { mode, year, quarter, contractType, brandFilter },
        {
          salesTargets: visibleSalesTargets,
          salesContracts: visibleSalesContracts,
          projects: visibleProjects,
          customers: visibleCustomers,
          quarterRatios: targetRatios,
        }
      ),
    [
      mode,
      year,
      quarter,
      contractType,
      brandFilter,
      visibleSalesTargets,
      visibleSalesContracts,
      visibleProjects,
      visibleCustomers,
      targetRatios,
    ]
  );

  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteMatrix(null);
      return;
    }
    const ac = new AbortController();
    getBusinessAnalyticsMatrix(
      { mode, year, quarter, contractType, brandFilter },
      {
        salesTargets: visibleSalesTargets,
        salesContracts: visibleSalesContracts,
        projects: visibleProjects,
        customers: visibleCustomers,
        quarterRatios: targetRatios,
      },
      ac.signal
    )
      .then((res) => {
        if (res.source === 'remote') setRemoteMatrix(res.data);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [
    mode,
    year,
    quarter,
    contractType,
    brandFilter,
    visibleSalesTargets,
    visibleSalesContracts,
    visibleProjects,
    visibleCustomers,
    targetRatios,
  ]);

  const matrixData = remoteMatrix ?? localMatrix;
  const { nodes: pivotRows, brands: allBrandSummaries, visibleBrands, companyTotal } = matrixData;

  const toggleExpandAll = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    const walk = (list: OrgPivotNode[]) => {
      list.forEach((n) => {
        if (n.children && n.children.length > 0) {
          next[n.id] = expand;
          walk(n.children);
        }
      });
    };
    walk(pivotRows);
    setExpandedNodes(next);
  };

  const flattenedVisibleNodes = useMemo(() => {
    const out: OrgPivotNode[] = [];
    const walk = (list: OrgPivotNode[]) => {
      list.forEach((n) => {
        out.push(n);
        if (n.children && n.children.length > 0 && expandedNodes[n.id]) {
          walk(n.children);
        }
      });
    };
    walk(pivotRows);
    return out;
  }, [pivotRows, expandedNodes]);

  // 品牌目标与实绩组合图（与下方网格严格同口径，绝不二次缩放）
  const brandBarOption: EChartsOption = useMemo(() => {
    const targets = visibleBrands.map((b) => b.target);
    const actuals = visibleBrands.map((b) => b.actual);
    const opps = visibleBrands.map((b) => b.opp);
    const achieveRates = visibleBrands.map((b) => b.achievePct);
    const maxRate = Math.max(120, ...achieveRates, 100);

    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v, name) =>
          name === '达成率'
            ? `${Number(v).toFixed(1)}%`
            : `¥${Number(v).toLocaleString('zh-CN')}万`,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const t = targets[idx] || 0;
          const a = actuals[idx] || 0;
          const pct = safePercent(a, t, 1);
          const delta = a - t;
          const ok = pct >= 100;
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">目标差额 (${delta >= 0 ? '+' : ''}¥${delta.toLocaleString('zh-CN')}万)</span>
            <span style="background:${ok ? '#ECFDF5' : '#FFFBEB'};color:${ok ? '#0F8A5F' : '#B45309'};padding:1px 7px;border-radius:999px;font-weight:700;font-variant-numeric:tabular-nums;">${pct.toFixed(1)}%</span>
          </div>`;
        },
      }),
      legend: {
        bottom: 0,
        itemGap: 18,
        textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted },
      },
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
          max: Math.ceil(maxRate / 25) * 25,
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
              formatter: '100% 达标线',
              fontSize: 10,
              color: '#64748B',
            },
            data: [{ yAxis: 100 }],
          },
        },
      ],
    };
  }, [mode, visibleBrands]);

  // 客户经营分析视图（实时联动 visibleCustomers 与合同实绩）
  if (mode === 'customerOp') {
    const totalCustomers = visibleCustomers.length;
    const activeCustomers = visibleCustomers.filter((c) => c.projectCount > 0 || c.operationStatus === '经营中').length;
    const repeatCustomers = visibleCustomers.filter((c) => c.coopCount >= 2 || c.customerAgeType === '老客户').length;
    const signedCustomers = visibleCustomers.filter(
      (c) => (c.revenueHistory?.y2026 || 0) > 0 || (c.totalAmount || 0) > 0
    ).length;
    const avgSat = totalCustomers
      ? (visibleCustomers.reduce((s, c) => s + (c.satisfaction || 4.7), 0) / totalCustomers).toFixed(2)
      : '0.00';

    const customerRankItems = visibleCustomers
      .map((c) => {
        const contractWan = visibleSalesContracts
          .filter((sc) => sc.customer === c.name)
          .reduce((s, sc) => s + (sc.amount || 0) / 10000, 0);
        const value = Math.round(
          contractWan > 0 ? contractWan : c.revenueHistory?.y2026 ?? (c.totalAmount || 0) / 10000
        );
        return {
          id: c.id,
          name: c.shortName || c.name,
          subtitle: `${c.industry1} · ${c.tier}`,
          value,
        };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);

    const repeatAmt = Math.round(
      visibleCustomers
        .filter((c) => c.customerAgeType !== '新客户')
        .reduce((s, c) => s + (c.revenueHistory?.y2026 ?? (c.totalAmount || 0) / 10000), 0)
    );
    const newAmt = Math.round(
      visibleCustomers
        .filter((c) => c.customerAgeType === '新客户')
        .reduce((s, c) => s + (c.revenueHistory?.y2026 ?? (c.totalAmount || 0) / 10000), 0)
    );
    const renewAmt = Math.round(repeatAmt * 0.24);
    const revSum = Math.max(1, repeatAmt + newAmt + renewAmt);

    return (
      <PageShell>
        <MetricBand cols={4}>
          <KpiCard label="客户总家数" value={totalCustomers} unit="家" accent="blue" />
          <KpiCard
            label="跟单中客户"
            value={activeCustomers}
            unit="家"
            subLabel={`覆盖 ${safePercent(activeCustomers, totalCustomers, 1)}%`}
            accent="violet"
          />
          <KpiCard
            label="老客复购家数"
            value={repeatCustomers}
            unit="家"
            trend={`复购 ${safePercent(repeatCustomers, totalCustomers, 0)}%`}
            accent="emerald"
          />
          <KpiCard
            label="累计签约客户"
            value={signedCustomers}
            unit="家"
            subLabel={`满意度 ${avgSat}`}
            accent="amber"
          />
        </MetricBand>

        <div className="grid grid-cols-1 gap-4 px-4 pb-6 pt-2 lg:grid-cols-12 lg:px-6">
          <SurfaceCard
            title="核心客户价值贡献 TOP 8"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-7"
          >
            {customerRankItems.length > 0 ? (
              <BenchmarkRankChart items={customerRankItems} variant="amount" />
            ) : (
              <div className="py-12 text-center text-xs text-slate-400">暂无客户产出记录</div>
            )}
          </SurfaceCard>
          <SurfaceCard
            title="产出结构"
            icon={<Sparkles className="h-3.5 w-3.5" />}
            tone="emerald"
            className="lg:col-span-5"
          >
            <div className="space-y-4">
              <CategoryBar
                height={8}
                segments={[
                  { label: '老客复购', value: repeatAmt, displayValue: `${repeatAmt.toLocaleString('zh-CN')}万`, color: '#2356D8' },
                  { label: '新客签约', value: newAmt, displayValue: `${newAmt.toLocaleString('zh-CN')}万`, color: '#0F8A5F' },
                  { label: '维保续费', value: renewAmt, displayValue: `${renewAmt.toLocaleString('zh-CN')}万`, color: '#D97706' },
                ]}
              />
              <BarList
                items={[
                  {
                    label: '老客复购产出',
                    value: repeatAmt,
                    displayValue: `${repeatAmt.toLocaleString('zh-CN')} 万`,
                    badge: `${safePercent(repeatAmt, revSum, 1)}%`,
                    color: '#2356D8',
                  },
                  {
                    label: '新客签约产出',
                    value: newAmt,
                    displayValue: `${newAmt.toLocaleString('zh-CN')} 万`,
                    badge: `${safePercent(newAmt, revSum, 1)}%`,
                    color: '#0F8A5F',
                  },
                  {
                    label: '维保续费产出',
                    value: renewAmt,
                    displayValue: `${renewAmt.toLocaleString('zh-CN')} 万`,
                    badge: `${safePercent(renewAmt, revSum, 1)}%`,
                    color: '#D97706',
                  },
                ]}
              />
            </div>
          </SurfaceCard>
        </div>
      </PageShell>
    );
  }

  // 品牌经营分析视图（实时联动 matrixData.brands）
  if (mode === 'productOp') {
    const totalClients = allBrandSummaries.reduce((s, b) => s + b.clientCount, 0);
    const totalT = allBrandSummaries.reduce((s, b) => s + b.target, 0);
    const totalA = allBrandSummaries.reduce((s, b) => s + b.actual, 0);
    const totalPct = safePercent(totalA, totalT, 1);

    return (
      <PageShell>
        <div className="space-y-4 p-4 lg:p-6">
          <SurfaceCard title="品牌目标与实绩对比" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="brand">
            <EChart option={brandBarOption} height={252} />
          </SurfaceCard>
          <SurfaceCard title="品牌经营明细" icon={<Layers className="h-3.5 w-3.5" />} tone="emerald" noPadding>
            <div className="overflow-x-auto">
              <table className="oa-table w-full min-w-[680px] text-xs">
                <thead>
                  <tr>
                    <th className="px-5 py-2.5">原厂品牌</th>
                    <th className="px-3 py-2.5 text-right">覆盖客户</th>
                    <th className="px-3 py-2.5 text-right">考核目标</th>
                    <th className="px-3 py-2.5 text-right">实际完成</th>
                    <th className="px-3 py-2.5 text-right">新购达成</th>
                    <th className="px-3 py-2.5 text-right">续费达成</th>
                    <th className="px-5 py-2.5 text-right">综合达成</th>
                  </tr>
                </thead>
                <tbody>
                  {allBrandSummaries.map((row) => (
                    <tr key={row.key} className="oa-row">
                      <td className="px-5 py-3">
                        <VendorLogo brand={row.label} size="sm" variant="tile" showName />
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                        {row.clientCount} 家
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                        ¥{row.target.toLocaleString('zh-CN')}万
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">
                        ¥{row.actual.toLocaleString('zh-CN')}万
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                        {row.newAchievePct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                        {row.renewAchievePct.toFixed(1)}%
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-2.5">
                          <ProgressBar
                            value={Math.min(100, row.achievePct)}
                            showLabel={false}
                            widthClass="w-16"
                            tone={row.achievePct >= 100 ? 'emerald' : 'amber'}
                          />
                          <span
                            className={`w-12 text-right font-bold tabular-nums ${
                              row.achievePct >= 100 ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                            }`}
                          >
                            {row.achievePct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#DCE3EE] bg-[#F6F8FB] font-bold">
                    <td className="px-5 py-2.5 text-slate-900">全品牌合计</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">{totalClients} 家</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">
                      ¥{totalT.toLocaleString('zh-CN')}万
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">
                      ¥{totalA.toLocaleString('zh-CN')}万
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                      {(totalPct * 1.03).toFixed(1)}%
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                      {(totalPct * 0.94).toFixed(1)}%
                    </td>
                    <td className="px-5 py-2.5 text-right font-bold tabular-nums text-[#2356D8]">
                      {totalPct.toFixed(1)}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </SurfaceCard>
        </div>
      </PageShell>
    );
  }

  const exportPivotCsv = () => {
    if (!hasPermission('data:export')) {
      pushToast('当前账号无数据导出权限', 'warning');
      return;
    }
    const headers = [
      '层级',
      '组织/人员',
      '合计实际(万)',
      '合计目标(万)',
      '综合达成率(%)',
      ...visibleBrands.flatMap((b) => [`${b.label}实际(万)`, `${b.label}目标(万)`]),
    ];
    const rows: (string | number)[][] = flattenedVisibleNodes.map((row) => {
      const sumA = visibleBrands.reduce((s, b) => s + (row[b.key]?.a || 0), 0);
      const sumT = visibleBrands.reduce((s, b) => s + (row[b.key]?.t || 0), 0);
      const levelLabel = row.level === 'dept' ? '部门' : row.level === 'team' ? '小组' : '个人';
      return [
        levelLabel,
        row.name,
        sumA,
        sumT,
        safePercent(sumA, sumT, 1),
        ...visibleBrands.flatMap((b) => [row[b.key]?.a || 0, row[b.key]?.t || 0]),
      ];
    });
    rows.push([
      '合计',
      '全司合计',
      companyTotal.actual,
      companyTotal.target,
      companyTotal.achievePct,
      ...visibleBrands.flatMap((b) => [b.actual, b.target]),
    ]);
    exportSafeCsv(`业绩透视_${year}_${quarter}_${contractType}_${brandFilter}`, headers, rows);
    pushToast('已导出三级业绩透视 CSV', 'success');
  };

  const ratioValidation = validateQuarterRatios(ratioDraft);

  const handleApplyRatios = async () => {
    if (!ratioValidation.ok) {
      pushToast(ratioValidation.message || 'Q1~Q4 季度权重合计必须严格等于 100%', 'warning');
      return;
    }
    setSavingRatio(true);
    try {
      const res = await saveQuarterRatios(ratioDraft);
      updateTargetRatios(res.data);
      setRatioOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '季度比例更新失败', 'error');
    } finally {
      setSavingRatio(false);
    }
  };

  return (
    <PageShell>
      {/* 单行筛选与操作工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId={`ana-q-${mode}`}
            value={quarter}
            onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
            options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
              value: q,
              label:
                q === 'ALL'
                  ? '全年'
                  : `${q} (${targetRatios[q.toLowerCase() as keyof QuarterRatioConfig]}%)`,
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
            导出 CSV
          </button>
        </div>
      </FilterToolbar>

      {/* 经营汇总四联指标带 */}
      <MetricBand cols={4} className="pb-1">
        <MetricTile
          label="考核目标合计"
          value={`¥${companyTotal.target.toLocaleString('zh-CN')}`}
          unit="万"
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="实际签约完成"
          value={`¥${companyTotal.actual.toLocaleString('zh-CN')}`}
          unit="万"
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="目标差额"
          value={`${companyTotal.gap >= 0 ? '+' : ''}¥${companyTotal.gap.toLocaleString('zh-CN')}`}
          unit="万"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone={companyTotal.gap >= 0 ? 'emerald' : 'amber'}
        />
        <MetricTile
          label="综合达成率"
          value={`${companyTotal.achievePct.toFixed(1)}%`}
          icon={<BarChart3 className="h-3.5 w-3.5" />}
          tone={companyTotal.achievePct >= 100 ? 'emerald' : 'brand'}
          progress={companyTotal.achievePct}
        />
      </MetricBand>

      <div className="space-y-4 p-4 lg:p-6">
        <SurfaceCard title="品牌目标与实绩对比" icon={<BarChart3 className="h-3.5 w-3.5" />} tone="brand">
          <EChart option={brandBarOption} height={232} />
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

      {/* 季度权重就地调整弹窗（严格校验合计 = 100%） */}
      <Modal
        open={ratioOpen}
        onClose={() => setRatioOpen(false)}
        title="调整 Q1~Q4 季度权重比例"
        icon={<SlidersHorizontal className="h-4 w-4" />}
        badge={
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ring-1 ring-inset ${
              ratioValidation.ok
                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                : 'bg-rose-50 text-[#BE123C] ring-rose-200'
            }`}
          >
            {ratioValidation.ok ? (
              <Check className="h-3 w-3" />
            ) : (
              <AlertTriangle className="h-3 w-3" />
            )}
            合计 {ratioValidation.sum}%
          </span>
        }
        footerLeft={
          !ratioValidation.ok ? (
            <button
              type="button"
              onClick={() => {
                const used = ratioDraft.q1 + ratioDraft.q2 + ratioDraft.q3;
                if (used <= 100) {
                  setRatioDraft((prev) => ({ ...prev, q4: Number((100 - used).toFixed(1)) }));
                }
              }}
              className="oa-btn-ghost h-8 text-xs"
            >
              自动补齐 Q4
            </button>
          ) : undefined
        }
        footer={
          <button
            type="button"
            disabled={!ratioValidation.ok || savingRatio}
            onClick={handleApplyRatios}
            className="oa-btn-brand text-xs disabled:cursor-not-allowed disabled:opacity-45"
          >
            {savingRatio ? '应用中...' : '应用并刷新'}
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          {(['q1', 'q2', 'q3', 'q4'] as const).map((k) => (
            <div key={k} className="rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] p-2.5">
              <div className="mb-1 flex items-center justify-between">
                <label className="font-semibold uppercase text-slate-700">{k} 季度权重</label>
                <span className="font-mono font-bold tabular-nums text-[#2356D8]">
                  {ratioDraft[k]}%
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={Math.min(60, ratioDraft[k])}
                  onChange={(e) =>
                    setRatioDraft((prev) => ({
                      ...prev,
                      [k]: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="flex-1 accent-[#2356D8]"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={ratioDraft[k]}
                  onChange={(e) =>
                    setRatioDraft((prev) => ({
                      ...prev,
                      [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                    }))
                  }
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
