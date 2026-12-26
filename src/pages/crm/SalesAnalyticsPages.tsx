import React, { useEffect, useMemo, useState } from 'react';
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
import { VendorLogo, isKnownVendor, normalizeVendorName } from '@/components/common/VendorLogo';
import { EscalationBadge, KeyProjectBadge } from '@/components/common/VisualBadges';
import { CategoryBar, PipelineFunnel } from '@/components/ui/DataVizKit';
import {
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { AmountCell } from '@/components/ui/TableKit';
import { API_MODE } from '@/services/http';
import {
  computeStageStagnationAlerts,
  computeUnifiedFunnelStages,
  getStageStagnationAlerts,
  getStageWinRate,
  getUnifiedSalesFunnel,
  queryProjectsBoard,
  safeRate,
  toFiniteNumber,
  type NormalizedProjectRecord,
  type StageStagnationAlertsData,
  type UnifiedFunnelStage,
} from '@/services/api/salesProject.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { ProjectRecord } from '@/types/oa';

const CHART_PALETTE = [
  OA_CHART_COLORS.cobalt,
  OA_CHART_COLORS.emerald,
  OA_CHART_COLORS.teal,
  OA_CHART_COLORS.amber,
  OA_CHART_COLORS.indigo,
  OA_CHART_COLORS.slateLight,
];

function safeNum(v: unknown, fallback = 0): number {
  const n = toFiniteNumber(v, fallback);
  return Number.isFinite(n) ? n : fallback;
}

function buildSparkline(finalValue: number): number[] {
  const safe = Math.max(0, safeNum(finalValue, 0));
  if (safe === 0) return [0, 0, 0, 0, 0, 0];
  return [0.52, 0.64, 0.73, 0.82, 0.91, 1].map((r) => Number((safe * r).toFixed(1)));
}

/* ============================================================================
 * 1. 阶段与目标进度（活跃项目 7 阶漏斗 + 业绩排名）
 * ========================================================================== */

export const ProjectTargetStepPage: React.FC = () => {
  const navigate = useNavigate();
  const { visibleProjects, visibleSalesTargets, methodologyConfig, getVisibleHubRows } = useOAStore();
  const visibleSalesContracts = getVisibleHubRows('salesContracts');

  const [remoteFunnel, setRemoteFunnel] = useState<UnifiedFunnelStage[] | null>(null);
  const [remoteProjects, setRemoteProjects] = useState<NormalizedProjectRecord[] | null>(null);
  const [remoteTargetWan, setRemoteTargetWan] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    void Promise.allSettled([
      getUnifiedSalesFunnel({}, { projects: visibleProjects, methodologyConfig }, ctrl.signal),
      queryProjectsBoard(
        { statusTab: '全部' },
        { projects: visibleProjects, targets: visibleSalesTargets, methodologyConfig },
        ctrl.signal
      ),
    ]).then(([funnelRes, boardRes]) => {
      if (
        funnelRes.status === 'fulfilled' &&
        funnelRes.value.source === 'remote' &&
        Array.isArray(funnelRes.value.data?.stages)
      ) {
        setRemoteFunnel(funnelRes.value.data.stages);
      }
      if (boardRes.status === 'fulfilled' && boardRes.value.source === 'remote' && boardRes.value.data) {
        const list = (boardRes.value.data.allProjects ?? boardRes.value.data.filtered ?? []) as NormalizedProjectRecord[];
        setRemoteProjects(list);
        setRemoteTargetWan(boardRes.value.data.backendTargetWan);
      }
    });
    return () => ctrl.abort();
  }, [visibleProjects, visibleSalesTargets, methodologyConfig]);

  const effectiveProjects = useMemo(
    () => (API_MODE === 'remote' && remoteProjects !== null ? remoteProjects : visibleProjects),
    [remoteProjects, visibleProjects]
  );

  const localFunnel = useMemo(
    () => computeUnifiedFunnelStages(effectiveProjects, methodologyConfig),
    [effectiveProjects, methodologyConfig]
  );

  const funnelMetrics = useMemo(() => {
    const raw = API_MODE === 'remote' && remoteFunnel ? remoteFunnel : localFunnel;
    return raw.map((m) => {
      const amountWan = Math.max(0, safeNum(m.amountWan, 0));
      const winRate = Math.min(100, Math.max(0, Math.round(safeNum(m.winRate, getStageWinRate(m.stage, methodologyConfig)))));
      const weightedAmountWan = Number.isFinite(Number(m.weightedAmountWan))
        ? Math.max(0, Number(m.weightedAmountWan))
        : Number(((amountWan * winRate) / 100).toFixed(2));
      return {
        stage: m.stage,
        count: Math.max(0, Math.round(safeNum(m.count, 0))),
        amountWan: Number(amountWan.toFixed(2)),
        winRate,
        weightedAmountWan: Number(weightedAmountWan.toFixed(2)),
      };
    });
  }, [remoteFunnel, localFunnel, methodologyConfig]);

  const totalPipelineCount = funnelMetrics.reduce((s, m) => s + m.count, 0);
  const totalPipelineWan = Number(funnelMetrics.reduce((s, m) => s + m.amountWan, 0).toFixed(1));
  const totalWeightedWan = Number(
    funnelMetrics.reduce((s, m) => s + m.weightedAmountWan, 0).toFixed(1)
  );

  const totalTargetWan = useMemo(() => {
    if (API_MODE === 'remote' && remoteTargetWan !== undefined && remoteTargetWan > 0) {
      return Number(remoteTargetWan.toFixed(1));
    }
    return Number(
      visibleSalesTargets
        .reduce((s, t) => s + safeNum(t.productTargetWan, 0) + safeNum(t.renewTargetWan, 0), 0)
        .toFixed(1)
    );
  }, [remoteTargetWan, visibleSalesTargets]);

  const totalActualWan = useMemo(() => {
    if (API_MODE === 'remote' && remoteProjects !== null) {
      return Number(
        remoteProjects
          .filter((p) => p.projectStatus === '签约' || p.stage === '合同签约')
          .reduce((s, p) => s + safeNum(p.expectedAmount, 0) / 10000, 0)
          .toFixed(1)
      );
    }
    const contractSum = visibleSalesContracts.reduce((s, c) => s + safeNum(c.amount, 0) / 10000, 0);
    if (contractSum > 0) return Number(contractSum.toFixed(1));
    return Number(
      effectiveProjects
        .filter((p) => p.projectStatus === '签约')
        .reduce((s, p) => s + safeNum(p.expectedAmount, 0) / 10000, 0)
        .toFixed(1)
    );
  }, [remoteProjects, visibleSalesContracts, effectiveProjects]);

  const achieveRateStr = `${safeRate(totalActualWan, totalTargetWan, 1).toFixed(1)}%`;

  const rankOption: EChartsOption = useMemo(() => {
    const useRemoteOwners = API_MODE === 'remote' && remoteProjects !== null && remoteProjects.length > 0;
    const ownerNames = useRemoteOwners
      ? Array.from(new Set(remoteProjects.map((p) => p.salesOwner).filter(Boolean)))
      : visibleSalesTargets.map((t) => t.owner);
    const names = ownerNames.length > 0 ? ownerNames : ['当前视角'];

    const perOwnerTarget =
      useRemoteOwners && totalTargetWan > 0 && names.length > 0
        ? Number((totalTargetWan / names.length).toFixed(1))
        : 0;

    const targets = names.map((owner) => {
      const matched = visibleSalesTargets.find((t) => t.owner === owner);
      if (matched) return Number((safeNum(matched.productTargetWan, 0) + safeNum(matched.renewTargetWan, 0)).toFixed(1));
      return perOwnerTarget;
    });

    const actuals = names.map((owner) => {
      if (useRemoteOwners) {
        return Number(
          effectiveProjects
            .filter((p) => p.salesOwner === owner && (p.projectStatus === '签约' || p.stage === '合同签约'))
            .reduce((s, p) => s + safeNum(p.expectedAmount, 0) / 10000, 0)
            .toFixed(1)
        );
      }
      return Number(
        visibleSalesContracts
          .filter((c) => c.owner === owner)
          .reduce((s, c) => s + safeNum(c.amount, 0) / 10000, 0)
          .toFixed(1)
      );
    });

    const weighted = names.map((owner) => {
      const pipe = effectiveProjects
        .filter((p) => p.salesOwner === owner && p.projectStatus !== '丢单' && p.stage !== '丢单/取消')
        .reduce(
          (s, p) =>
            s + (safeNum(p.expectedAmount, 0) / 10000) * (getStageWinRate(p.stage, methodologyConfig) / 100),
          0
        );
      return Number(pipe.toFixed(1));
    });

    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v) => `¥${v.toLocaleString('zh-CN')}万`,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const t = targets[idx] || 0;
          const a = actuals[idx] || 0;
          const pct = safeRate(a, t, 1);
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
          name: '年度目标',
          type: 'bar',
          barMaxWidth: 20,
          barGap: '20%',
          data: targets,
          itemStyle: { color: '#D4E0F7', borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '实际签约',
          type: 'bar',
          barMaxWidth: 20,
          data: actuals,
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '活跃加权',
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
  }, [effectiveProjects, remoteProjects, totalTargetWan, visibleSalesContracts, visibleSalesTargets, methodologyConfig]);

  return (
    <PageShell>
      <MetricBand cols={4}>
        <KpiCard
          label="年度目标"
          value={totalTargetWan.toLocaleString('zh-CN')}
          unit="万"
          accent="blue"
          sparkline={buildSparkline(totalTargetWan)}
        />
        <KpiCard
          label="实际签约"
          value={totalActualWan.toLocaleString('zh-CN')}
          unit="万"
          trend={achieveRateStr}
          accent="emerald"
          sparkline={buildSparkline(totalActualWan)}
        />
        <KpiCard
          label="在途加权预测"
          value={totalWeightedWan.toFixed(1)}
          unit="万"
          accent="violet"
          sparkline={buildSparkline(totalWeightedWan)}
        />
        <KpiCard
          label="活跃商机"
          value={totalPipelineCount}
          unit="个"
          trend={`¥${totalPipelineWan.toFixed(1)}万`}
          accent="amber"
          sparkline={buildSparkline(totalPipelineCount)}
        />
      </MetricBand>

      <div className="grid grid-cols-1 gap-4 p-4 pt-2 lg:grid-cols-12 lg:p-6 lg:pt-2">
        <SurfaceCard
          title="业绩完成排名"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
          tone="brand"
          className="lg:col-span-6"
        >
          <EChart option={rankOption} height={276} />
        </SurfaceCard>
        <SurfaceCard
          title="七步阶段转化漏斗"
          icon={<Filter className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-emerald-200/80">
              加权 ¥{totalWeightedWan.toFixed(1)}万 / 总盘 ¥{totalPipelineWan.toFixed(1)}万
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

/* ============================================================================
 * 2. 项目特征分项（100% 聚合自活跃项目，零静态写死）
 * ========================================================================== */

export const ProjectFeatureItemPage: React.FC = () => {
  const navigate = useNavigate();
  const { visibleProjects, visibleSalesTargets, customers, methodologyConfig } = useOAStore();
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [remoteProjects, setRemoteProjects] = useState<NormalizedProjectRecord[] | null>(null);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    void queryProjectsBoard(
      { statusTab: '全部' },
      { projects: visibleProjects, targets: visibleSalesTargets, methodologyConfig },
      ctrl.signal
    )
      .then((res) => {
        if (res.source === 'remote' && res.data) {
          setRemoteProjects(
            (res.data.allProjects ?? res.data.filtered ?? []) as NormalizedProjectRecord[]
          );
        }
      })
      .catch(() => {
        // 网络不可用时保持本地实时聚合
      });
    return () => ctrl.abort();
  }, [visibleProjects, visibleSalesTargets, methodologyConfig]);

  const baseProjects = useMemo(
    () => (API_MODE === 'remote' && remoteProjects !== null ? remoteProjects : visibleProjects),
    [remoteProjects, visibleProjects]
  );

  const activeProjects = useMemo(
    () => baseProjects.filter((p) => p.projectStatus !== '丢单' && p.stage !== '丢单/取消'),
    [baseProjects]
  );

  const scopedProjects = useMemo(
    () => (scope === 'active' ? activeProjects : baseProjects),
    [scope, activeProjects, baseProjects]
  );

  const customerIndustryMap = useMemo(() => {
    const map = new Map<string, string>();
    customers.forEach((c) => {
      map.set(c.name, c.industry1 || '综合政企');
    });
    return map;
  }, [customers]);

  const totalAmtWan = useMemo(
    () => Number((scopedProjects.reduce((s, p) => s + safeNum(p.expectedAmount, 0), 0) / 10000).toFixed(1)),
    [scopedProjects]
  );

  const followingCount = useMemo(
    () => scopedProjects.filter((p) => p.projectStatus === '跟单中').length,
    [scopedProjects]
  );

  const selfRatio = useMemo(
    () =>
      safeRate(
        scopedProjects.filter((p) => p.projectType === '自产').length,
        scopedProjects.length,
        1
      ),
    [scopedProjects]
  );

  const followData = useMemo(
    () => [
      {
        value: scopedProjects.filter((p) => p.followMode === '主导项目').length,
        name: '主导项目',
        color: OA_CHART_COLORS.cobalt,
      },
      {
        value: scopedProjects.filter((p) => p.followMode === '选型报价').length,
        name: '选型报价',
        color: OA_CHART_COLORS.emerald,
      },
      {
        value: scopedProjects.filter((p) => p.followMode === '配合跟进').length,
        name: '配合跟进',
        color: OA_CHART_COLORS.slateLight,
      },
    ],
    [scopedProjects]
  );

  const sourceData = useMemo(() => {
    const map = new Map<string, number>();
    scopedProjects.forEach((p) => {
      const key = p.source || '自主拓展';
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, value], i) => ({
        name,
        value,
        color: CHART_PALETTE[i % CHART_PALETTE.length],
      }));
  }, [scopedProjects]);

  const industryRows = useMemo(() => {
    const map = new Map<
      string,
      { ind: string; count: number; self: number; pass: number; amtWan: number }
    >();
    scopedProjects.forEach((p) => {
      const ind = customerIndustryMap.get(p.customerName) || '综合政企';
      const entry = map.get(ind) || { ind, count: 0, self: 0, pass: 0, amtWan: 0 };
      entry.count += 1;
      if (p.projectType === '自产') entry.self += 1;
      else entry.pass += 1;
      entry.amtWan += (p.expectedAmount || 0) / 10000;
      map.set(ind, entry);
    });
    const list = Array.from(map.values())
      .map((row) => ({
        ...row,
        amtWan: Number(row.amtWan.toFixed(1)),
      }))
      .sort((a, b) => b.amtWan - a.amtWan);

    const grandWan = list.reduce((s, r) => s + r.amtWan, 0);
    return list.map((row, idx) => ({
      ...row,
      pct: safeRate(row.amtWan, grandWan, 1),
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }));
  }, [scopedProjects, customerIndustryMap]);

  const industryTotals = useMemo(
    () => ({
      count: industryRows.reduce((s, r) => s + r.count, 0),
      self: industryRows.reduce((s, r) => s + r.self, 0),
      pass: industryRows.reduce((s, r) => s + r.pass, 0),
      amtWan: Number(industryRows.reduce((s, r) => s + r.amtWan, 0).toFixed(1)),
    }),
    [industryRows]
  );

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedTabs
          layoutId="feature-scope-tab"
          value={scope}
          onChange={(v) => setScope(v as 'active' | 'all')}
          options={[
            { value: 'active', label: '活跃项目', count: activeProjects.length },
            { value: 'all', label: '全部项目', count: baseProjects.length },
          ]}
        />
        <span className="text-xs font-medium tabular-nums text-slate-500">
          自产占比 <strong className="text-[#2356D8]">{selfRatio}%</strong> · 总盘{' '}
          <strong className="text-slate-900">¥{totalAmtWan.toLocaleString('zh-CN')}万</strong>
        </span>
      </FilterToolbar>

      <MetricBand cols={3}>
        <KpiCard
          label={scope === 'active' ? '活跃项目数' : '全部项目数'}
          value={scopedProjects.length}
          unit="个"
          accent="blue"
          sparkline={buildSparkline(scopedProjects.length)}
        />
        <KpiCard
          label="跟单中商机"
          value={followingCount}
          unit="个"
          accent="emerald"
          sparkline={buildSparkline(followingCount)}
        />
        <KpiCard
          label="商机总盘金额"
          value={totalAmtWan.toLocaleString('zh-CN')}
          unit="万"
          accent="violet"
          sparkline={buildSparkline(totalAmtWan)}
        />
      </MetricBand>

      <div className="space-y-4 p-4 pt-2 lg:p-6 lg:pt-2">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SurfaceCard title="跟进方式分布" icon={<PieChart className="h-3.5 w-3.5" />} tone="brand">
            <div className="flex min-h-[212px] items-center justify-center py-2">
              <DonutBreakdown
                data={followData}
                centerValue={scopedProjects.length}
                centerLabel={scope === 'active' ? '活跃项目' : '全部项目'}
                unit="个"
                layout="side"
                ringSize={164}
                className="w-full justify-center"
              />
            </div>
          </SurfaceCard>
          <SurfaceCard title="商机来源构成" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="emerald">
            <div className="flex min-h-[212px] items-center justify-center py-2">
              <DonutBreakdown
                data={sourceData}
                centerValue={scopedProjects.length}
                centerLabel="商机总数"
                unit="个"
                layout="side"
                ringSize={164}
                className="w-full justify-center"
              />
            </div>
          </SurfaceCard>
        </div>

        <SurfaceCard title="行业分布明细" icon={<Layers className="h-3.5 w-3.5" />} tone="amber" noPadding>
          <div className="border-b border-[#EDF2F7] px-5 py-3.5">
            <CategoryBar
              height={8}
              segments={industryRows.map((row) => ({
                label: row.ind,
                value: row.amtWan,
                displayValue: `${row.amtWan.toLocaleString('zh-CN')}万`,
                color: row.color,
              }))}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[640px] text-xs">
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
                {industryRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                      暂无项目数据
                    </td>
                  </tr>
                ) : (
                  industryRows.map((row) => (
                    <tr
                      key={row.ind}
                      onClick={() => navigate('/application/sales/projectManage')}
                      className="oa-row cursor-pointer"
                    >
                      <td className="px-5 py-3 font-semibold text-slate-900">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: row.color }}
                          />
                          {row.ind}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.count}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.self}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-400">{row.pass}</td>
                      <td className="px-3 py-3 text-right">
                        <AmountCell value={row.amtWan} unit="万" decimals={1} tone="brand" />
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <ProgressBar value={row.pct} widthClass="w-16" tone="brand" />
                          <span className="w-10 text-right tabular-nums text-slate-500">
                            {row.pct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {industryRows.length > 0 && (
                <tfoot>
                  <tr>
                    <td className="px-5 py-2.5 font-semibold text-slate-900">合计</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                      {industryTotals.count}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">
                      {industryTotals.self}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">
                      {industryTotals.pass}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <AmountCell value={industryTotals.amtWan} unit="万" decimals={1} tone="brand" />
                    </td>
                    <td className="px-5 py-2.5 font-semibold tabular-nums text-slate-700">100.0%</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </SurfaceCard>
      </div>
    </PageShell>
  );
};

/* ============================================================================
 * 3. 产品分布与停滞预警（100% 实时聚合自项目数据 + 14/30 天预警接口）
 * ========================================================================== */

interface BrandCellStat {
  count: number;
  amountWan: number;
}

export const ProductDistributionWarnPage: React.FC = () => {
  const navigate = useNavigate();
  const { visibleProjects, visibleSalesTargets, methodologyConfig } = useOAStore();

  const warnDays = methodologyConfig.stageWarnDays || 14;
  const escalationDays = methodologyConfig.stageEscalationDays || 30;

  const [remoteProjects, setRemoteProjects] = useState<NormalizedProjectRecord[] | null>(null);
  const [remoteAlerts, setRemoteAlerts] = useState<StageStagnationAlertsData | null>(null);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    void queryProjectsBoard(
      { statusTab: '全部' },
      { projects: visibleProjects, targets: visibleSalesTargets, methodologyConfig },
      ctrl.signal
    )
      .then(async (boardRes) => {
        const fetchedProjects =
          boardRes.source === 'remote' && boardRes.data
            ? ((boardRes.data.allProjects ?? boardRes.data.filtered ?? []) as NormalizedProjectRecord[])
            : visibleProjects;
        if (boardRes.source === 'remote' && boardRes.data) {
          setRemoteProjects(fetchedProjects);
        }
        const warnRes = await getStageStagnationAlerts(
          { warnDays, escalationDays, limit: 6 },
          { projects: fetchedProjects, warnDays, escalationDays },
          ctrl.signal
        );
        if (warnRes.source === 'remote' && warnRes.data) {
          setRemoteAlerts(warnRes.data);
        }
      })
      .catch(() => {
        // 网络不可用时保持本地实时聚合
      });
    return () => ctrl.abort();
  }, [visibleProjects, visibleSalesTargets, methodologyConfig, warnDays, escalationDays]);

  const effectiveProjects = useMemo(
    () => (API_MODE === 'remote' && remoteProjects !== null ? remoteProjects : visibleProjects),
    [remoteProjects, visibleProjects]
  );

  const localAlerts = useMemo(
    () =>
      computeStageStagnationAlerts(effectiveProjects, {
        warnDays,
        escalationDays,
        limit: 6,
      }),
    [effectiveProjects, warnDays, escalationDays]
  );

  const alertsRaw = API_MODE === 'remote' && remoteAlerts ? remoteAlerts : localAlerts;
  const alerts: StageStagnationAlertsData = {
    warnDays: alertsRaw?.warnDays ?? warnDays,
    escalationDays: alertsRaw?.escalationDays ?? escalationDays,
    platformAlerts: Array.isArray(alertsRaw?.platformAlerts) ? alertsRaw.platformAlerts : [],
    analysisAlerts: Array.isArray(alertsRaw?.analysisAlerts) ? alertsRaw.analysisAlerts : [],
    stageStagnantList: Array.isArray(alertsRaw?.stageStagnantList) ? alertsRaw.stageStagnantList : [],
    unfollowedList: Array.isArray(alertsRaw?.unfollowedList) ? alertsRaw.unfollowedList : [],
    brandDistribution: alertsRaw?.brandDistribution,
    summary: {
      totalActive: safeNum(alertsRaw?.summary?.totalActive, 0),
      platformCount: safeNum(alertsRaw?.summary?.platformCount, 0),
      analysisCount: safeNum(alertsRaw?.summary?.analysisCount, 0),
      unfollowedOver7Count: safeNum(alertsRaw?.summary?.unfollowedOver7Count, 0),
      atRiskAmountWan: safeNum(alertsRaw?.summary?.atRiskAmountWan, 0),
    },
  };

  // 实时提取所有可见项目涉及的原厂品牌并按总金额排序
  const brandColumns = useMemo(() => {
    const totals = new Map<string, number>();
    effectiveProjects.forEach((p) => {
      const canonical = normalizeVendorName(p.brand) || p.brand || '其他品牌';
      totals.set(canonical, (totals.get(canonical) || 0) + safeNum(p.expectedAmount, 0));
    });
    return Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
  }, [effectiveProjects]);

  const matrixRows = useMemo(() => {
    const defs: {
      key: 'active' | 'following' | 'signed' | 'lost';
      label: string;
      badge: string;
      match: (p: ProjectRecord) => boolean;
      isLoss?: boolean;
    }[] = [
      {
        key: 'active',
        label: '活跃总盘',
        badge: '未启动',
        match: (p) => p.projectStatus !== '丢单' && p.stage !== '丢单/取消',
      },
      {
        key: 'following',
        label: '跟单中',
        badge: '进行中',
        match: (p) => p.projectStatus === '跟单中',
      },
      {
        key: 'signed',
        label: '已签约',
        badge: '已完成',
        match: (p) => p.projectStatus === '签约',
      },
      {
        key: 'lost',
        label: '丢单',
        badge: '已作废',
        match: (p) => p.projectStatus === '丢单',
        isLoss: true,
      },
    ];

    return defs.map((def) => {
      const cells: Record<string, BrandCellStat> = {};
      brandColumns.forEach((b) => {
        const matched = effectiveProjects.filter((p) => {
          const canonical = normalizeVendorName(p.brand) || p.brand || '其他品牌';
          return canonical === b && def.match(p);
        });
        cells[b] = {
          count: matched.length,
          amountWan: Number(
            (matched.reduce((s, p) => s + safeNum(p.expectedAmount, 0), 0) / 10000).toFixed(1)
          ),
        };
      });
      return { ...def, cells };
    });
  }, [effectiveProjects, brandColumns]);

  const brandDistOption: EChartsOption = useMemo(() => {
    const getSeries = (rowKey: 'active' | 'following' | 'signed' | 'lost') => {
      const row = matrixRows.find((r) => r.key === rowKey);
      return brandColumns.map((b) => row?.cells[b]?.amountWan ?? 0);
    };

    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v) => `¥${v.toLocaleString('zh-CN')}万`,
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 16, top: 18, bottom: 32, containLabel: true },
      xAxis: { type: 'category', data: brandColumns.length ? brandColumns : ['暂无品牌'], axisLine: { show: false } },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        {
          name: '活跃总盘',
          type: 'bar',
          barMaxWidth: 20,
          data: getSeries('active'),
          itemStyle: { color: '#D4E0F7', borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '跟单中',
          type: 'bar',
          barMaxWidth: 20,
          data: getSeries('following'),
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '已签约',
          type: 'bar',
          barMaxWidth: 20,
          data: getSeries('signed'),
          itemStyle: { color: vGradient('#0F8A5F', '#2DB887'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '丢单',
          type: 'bar',
          barMaxWidth: 20,
          data: getSeries('lost'),
          itemStyle: { color: '#FDA4AF', borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
      ],
    };
  }, [brandColumns, matrixRows]);

  const activeTotalWan = useMemo(
    () =>
      Number(
        (
          effectiveProjects
            .filter((p) => p.projectStatus === '跟单中')
            .reduce((s, p) => s + safeNum(p.expectedAmount, 0), 0) / 10000
        ).toFixed(1)
      ),
    [effectiveProjects]
  );

  const renderBrandCell = (cell: BrandCellStat | undefined, isLoss = false) => {
    const stat = cell || { count: 0, amountWan: 0 };
    return (
      <div className="text-right tabular-nums">
        <div
          className={`font-semibold ${
            stat.count === 0
              ? 'text-slate-300'
              : isLoss
              ? 'text-[#BE123C]'
              : 'text-slate-900'
          }`}
        >
          ¥{stat.amountWan.toLocaleString('zh-CN')}万
        </div>
        <div className="mt-0.5 text-[10.5px] text-slate-400">{stat.count} 个项目</div>
      </div>
    );
  };

  return (
    <PageShell>
      <MetricBand cols={4}>
        <MetricTile
          label="在途产品线"
          value={brandColumns.length}
          unit="个品牌"
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="跟单中商机"
          value={`¥${activeTotalWan.toLocaleString('zh-CN')}`}
          unit={`万 · ${alerts.summary.totalActive}个`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label={`停滞 ≥ ${escalationDays} 天`}
          value={alerts.summary.platformCount}
          unit="个 · 平台会"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          tone="rose"
        />
        <MetricTile
          label={`停滞 ${warnDays}–${escalationDays - 1} 天`}
          value={alerts.summary.analysisCount}
          unit="个 · 分析会"
          subLabel={`预警金额 ¥${alerts.summary.atRiskAmountWan}万`}
          icon={<Clock className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      <div className="space-y-4 p-4 pt-1 lg:p-6 lg:pt-1">
        <SurfaceCard title="产品系列分布" icon={<Layers className="h-3.5 w-3.5" />} tone="brand" noPadding>
          <div className="border-b border-[#EDF2F7] px-5 py-4">
            <EChart option={brandDistOption} height={220} />
          </div>
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[680px] text-xs">
              <thead>
                <tr className="divide-x divide-[#EDF2F7]">
                  <th className="px-5 py-2.5">项目状态</th>
                  {brandColumns.map((b) => (
                    <th key={b} className="px-4 py-2.5 text-right">
                      <div className="inline-flex justify-end">
                        {isKnownVendor(b) ? (
                          <VendorLogo brand={b} size="xs" variant="pill" />
                        ) : (
                          <StatusBadge value={b} />
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((row) => (
                  <tr key={row.key} className="oa-row divide-x divide-[#EDF2F7]">
                    <td className="whitespace-nowrap px-5 py-3 font-semibold text-slate-900">
                      <StatusBadge value={row.badge} />
                      <span className="ml-2">{row.label}</span>
                    </td>
                    {brandColumns.map((b) => (
                      <td
                        key={b}
                        onClick={() =>
                          navigate(`/application/sales/projectManage?brand=${encodeURIComponent(b)}`)
                        }
                        className="cursor-pointer px-4 py-3 transition hover:bg-[#F5F8FF]"
                      >
                        {renderBrandCell(row.cells[b], row.isLoss)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfaceCard>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SurfaceCard
            title="阶段停滞预警"
            icon={<AlertTriangle className="h-3.5 w-3.5" />}
            tone="rose"
            extra={
              <span className="text-[11px] font-medium tabular-nums text-slate-400">
                阈值 {warnDays}天 / {escalationDays}天
              </span>
            }
          >
            <div className="divide-y divide-[#EDF2F7]">
              {alerts.stageStagnantList.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">当前跟单中项目均推进正常</div>
              ) : (
                alerts.stageStagnantList.map(({ project: p, stageStayDays, escalationLevel }) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigate(`/application/sales/projectManage?open=${encodeURIComponent(p.id)}`)}
                    className="group -mx-2 flex w-[calc(100%+16px)] items-center justify-between gap-2 rounded-lg px-2 py-2.5 text-left text-xs transition hover:bg-[#F5F8FF]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                        {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                          <KeyProjectBadge compact iron={p.operationMode === 'ironTriangle'} />
                        )}
                        <span className="truncate">{p.name}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {p.salesOwner} · {p.stage} · ¥{(p.expectedAmount / 10000).toFixed(1)}万
                      </div>
                    </div>
                    {escalationLevel !== 'normal' ? (
                      <EscalationBadge days={stageStayDays} level={escalationLevel} />
                    ) : (
                      <span className="shrink-0 rounded-full bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-500 ring-1 ring-inset ring-slate-200/80">
                        停留 {stageStayDays} 天
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="超期未跟进"
            icon={<Clock className="h-3.5 w-3.5" />}
            tone="amber"
            extra={
              <span className="text-[11px] font-medium tabular-nums text-slate-400">
                ≥7天未跟进 {alerts.summary.unfollowedOver7Count} 个
              </span>
            }
          >
            <div className="divide-y divide-[#EDF2F7]">
              {alerts.unfollowedList.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">暂无跟单中项目</div>
              ) : (
                alerts.unfollowedList.map(({ project: p, stagnantDays }) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigate(`/application/sales/projectManage?open=${encodeURIComponent(p.id)}`)}
                    className="group -mx-2 flex w-[calc(100%+16px)] items-center justify-between gap-2 rounded-lg px-2 py-2.5 text-left text-xs transition hover:bg-[#F5F8FF]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                        {p.customerShortName || p.customerName} · {p.name}
                      </div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                        上次跟进 {p.lastFollowAt} · {p.salesOwner} · 未跟进{' '}
                        <span className={stagnantDays >= 7 ? 'font-semibold text-[#B45309]' : ''}>
                          {stagnantDays} 天
                        </span>
                      </div>
                    </div>
                    <span className="ml-3 shrink-0 font-bold tabular-nums text-[#2356D8]">
                      ¥{(p.expectedAmount / 10000).toFixed(1)}万
                    </span>
                  </button>
                ))
              )}
            </div>
          </SurfaceCard>
        </div>
      </div>
    </PageShell>
  );
};
