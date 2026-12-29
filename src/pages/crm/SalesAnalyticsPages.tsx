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
  createRichAxisTooltip,
  glowLineStyle,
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
  getProjectChannelMeta,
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
import { useViewport } from '@/hooks/useViewport';
import type { ProjectRecord } from '@/types/oa';

const CHART_PALETTE = [
  OA_CHART_COLORS.cobalt,
  OA_CHART_COLORS.emerald,
  OA_CHART_COLORS.teal,
  OA_CHART_COLORS.amber,
  OA_CHART_COLORS.indigo,
  OA_CHART_COLORS.sky,
  '#0D9488',
  '#B45309',
  OA_CHART_COLORS.slate,
];

function safeNum(v: unknown, fallback = 0): number {
  const n = toFiniteNumber(v, fallback);
  return Number.isFinite(n) ? n : fallback;
}

/* ============================================================================
 * 1. 阶段与目标进度（活跃项目 7 阶漏斗 + 业绩排名）
 * ========================================================================== */

function SalesRefresh({ state, onRetry }: { state: 'loading' | 'ready' | 'failed'; onRetry: () => void }) {
  if (state === 'ready') return null;
  return state === 'loading' ? (
    <div role="status" className="oa-skeleton h-1"><span className="sr-only">正在更新销售数据</span></div>
  ) : (
    <div role="alert" className="flex items-center justify-center gap-3 bg-amber-50 py-2 text-xs text-amber-900">
      销售数据未完整更新
      <button className="oa-btn-ghost h-8 text-xs" type="button" onClick={onRetry}>重新加载</button>
    </div>
  );
}

export const ProjectTargetStepPage: React.FC = () => {
  const navigate = useNavigate();
  const { isMobile, isTablet } = useViewport();
  const { visibleProjects, visibleSalesTargets, methodologyConfig, getVisibleHubRows } = useOAStore();
  const visibleSalesContracts = getVisibleHubRows('salesContracts');

  const [remoteFunnel, setRemoteFunnel] = useState<UnifiedFunnelStage[] | null>(null);
  const [remoteProjects, setRemoteProjects] = useState<NormalizedProjectRecord[] | null>(null);
  const [remoteTargetWan, setRemoteTargetWan] = useState<number | undefined>(undefined);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>(API_MODE === 'remote' ? 'loading' : 'ready');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    setLoadState('loading');
    void Promise.allSettled([
      getUnifiedSalesFunnel({}, { projects: visibleProjects, methodologyConfig }, ctrl.signal),
      queryProjectsBoard(
        { statusTab: '全部' },
        { projects: visibleProjects, targets: visibleSalesTargets, methodologyConfig },
        ctrl.signal
      ),
    ]).then(([funnelRes, boardRes]) => {
      if (ctrl.signal.aborted) return;
      setLoadState(funnelRes.status === 'fulfilled' && funnelRes.value.source === 'remote'
        && boardRes.status === 'fulfilled' && boardRes.value.source === 'remote' ? 'ready' : 'failed');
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
  }, [reload, visibleProjects, visibleSalesTargets, methodologyConfig]);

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
      legend: {
        type: 'scroll',
        bottom: 0,
        itemGap: isMobile ? 12 : 18,
        textStyle: { fontSize: isMobile ? 11 : 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 8 : 16,
        top: 18,
        bottom: isMobile ? 36 : 34,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: names.length ? names : ['当前视角'],
        axisLine: { show: false },
        axisLabel: {
          color: OA_CHART_COLORS.muted,
          fontSize: isMobile ? 10.5 : 11.5,
          interval: 0,
          rotate: isMobile && names.length > 4 ? 26 : 0,
        },
      },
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
          itemStyle: { color: '#DCE6F9', borderRadius: [7, 7, 2, 2] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '实际签约',
          type: 'bar',
          barMaxWidth: 20,
          data: actuals,
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [7, 7, 2, 2] },
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 14, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '活跃加权',
          type: 'line',
          z: 10,
          smooth: 0.35,
          showSymbol: true,
          symbol: 'circle',
          symbolSize: 7.5,
          data: weighted,
          lineStyle: glowLineStyle(OA_CHART_COLORS.emerald, 2.5),
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 2, shadowBlur: 7, shadowColor: 'rgba(15,138,95,0.45)' },
          emphasis: { focus: 'series', scale: 1.2 },
          blur: { lineStyle: { opacity: 0.25 } },
        },
      ],
    };
  }, [effectiveProjects, remoteProjects, totalTargetWan, visibleSalesContracts, visibleSalesTargets, methodologyConfig, isMobile]);

  const maxFunnelAmt = Math.max(...funnelMetrics.map((m) => m.amountWan), 0);
  const maxFunnelCnt = Math.max(...funnelMetrics.map((m) => m.count), 0);

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      <SalesRefresh state={loadState} onRetry={() => setReload((n) => n + 1)} />
      <MetricBand
        cols={4}
        className="[&>div>div]:!grid-cols-2 lg:[&>div>div]:!grid-cols-4 [&>div>div>*]:min-w-0"
      >
        <KpiCard
          label="年度目标"
          value={`¥${totalTargetWan.toLocaleString('zh-CN')}`}
          unit="万"
          accent="blue"
          highlight
        />
        <KpiCard
          label="实际签约"
          value={`¥${totalActualWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`}
          unit="万"
          badge={`达成 ${achieveRateStr}`}
          badgeTone="emerald"
          accent="emerald"
        />
        <KpiCard
          label="在途加权预测"
          value={`¥${totalWeightedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`}
          unit="万"
          accent="violet"
        />
        <KpiCard
          label="活跃商机"
          value={totalPipelineCount}
          unit="个"
          badge={`¥${totalPipelineWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万`}
          badgeTone="amber"
          accent="amber"
        />
      </MetricBand>

      <div className="grid grid-cols-1 gap-4 p-4 pt-2 lg:grid-cols-12 lg:p-6 lg:pt-2">
        <SurfaceCard
          title="业绩完成排名"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
          tone="brand"
          className="lg:col-span-6"
        >
          <EChart option={rankOption} height={isMobile ? 228 : isTablet ? 256 : 276} empty={!effectiveProjects.length && !visibleSalesTargets.length} emptyText="暂无业绩数据" dotGrid />
        </SurfaceCard>
        <SurfaceCard
          title="七步阶段转化漏斗"
          icon={<Filter className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-emerald-200/80 sm:px-2.5 sm:text-[11px]">
              加权 ¥{totalWeightedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万 / 总盘 ¥{totalPipelineWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
            </span>
          }
          className="lg:col-span-6"
        >
          {/* 手机端无套盒细分割线漏斗条（单层卡内细线分隔，零卡片套卡片） */}
          <div className="-my-1 divide-y divide-[#EDF2F7] sm:hidden">
            {funnelMetrics.map((s, idx) => {
              const isEmpty = s.amountWan <= 0 && s.count <= 0;
              const barPct = isEmpty
                ? 0
                : s.amountWan > 0 && maxFunnelAmt > 0
                ? Math.min(100, Math.max(10, (s.amountWan / maxFunnelAmt) * 100))
                : maxFunnelCnt > 0
                ? Math.min(100, Math.max(10, (s.count / maxFunnelCnt) * 100))
                : 0;
              const amtText =
                s.amountWan > 0 && s.amountWan < 10
                  ? s.amountWan.toFixed(1)
                  : Math.round(s.amountWan).toLocaleString('zh-CN');
              return (
                <button
                  key={s.stage}
                  type="button"
                  onClick={() => navigate(`/application/sales/projectManage?stage=${encodeURIComponent(s.stage)}`)}
                  className="flex w-full flex-col gap-1.5 py-2.5 text-left transition active:bg-[#F5F8FF]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold text-white ${
                          isEmpty ? 'bg-slate-300' : idx >= 5 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-900">{s.stage}</span>
                      <span className="shrink-0 rounded-full bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-slate-500 ring-1 ring-[#E2E8F0]">
                        {s.winRate}%
                      </span>
                    </div>
                    <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                      <span className="text-[11px] font-medium text-slate-500">{s.count} 个</span>
                      <span className={`text-xs font-bold ${isEmpty ? 'text-slate-400' : 'text-slate-900'}`}>
                        ¥{amtText}万
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8EEF5]">
                    {!isEmpty && (
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          idx >= 5
                            ? 'bg-gradient-to-r from-[#0E7490] to-[#0F8A5F]'
                            : 'bg-gradient-to-r from-[#4C7CF3] to-[#2356D8]'
                        }`}
                        style={{ width: `${barPct}%` }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="hidden sm:block">
            <PipelineFunnel
              stages={funnelMetrics}
              onSelect={(stage) =>
                navigate(`/application/sales/projectManage?stage=${encodeURIComponent(stage)}`)
              }
            />
          </div>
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
  const { isMobile, isTablet } = useViewport();
  const { visibleProjects, visibleSalesTargets, customers, methodologyConfig, isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [remoteProjects, setRemoteProjects] = useState<NormalizedProjectRecord[] | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>(API_MODE === 'remote' ? 'loading' : 'ready');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    setLoadState('loading');
    void queryProjectsBoard(
      { statusTab: '全部' },
      { projects: visibleProjects, targets: visibleSalesTargets, methodologyConfig },
      ctrl.signal
    )
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setLoadState(res.source === 'remote' ? 'ready' : 'failed');
        if (res.source === 'remote' && res.data) {
          setRemoteProjects(
            (res.data.allProjects ?? res.data.filtered ?? []) as NormalizedProjectRecord[]
          );
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLoadState('failed');
      });
    return () => ctrl.abort();
  }, [reload, visibleProjects, visibleSalesTargets, methodologyConfig]);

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

  const channelBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; tier: string; count: number; amtWan: number; bizSelf: number; bizSupport: number; bizPass: number }>();
    scopedProjects.forEach((p) => {
      const meta = getProjectChannelMeta(p);
      const key = meta.channelId || '__direct__';
      const prev = map.get(key) || {
        name: meta.channelName || '直客（无渠道）',
        tier: meta.channelLevel || '直客',
        count: 0,
        amtWan: 0,
        bizSelf: 0,
        bizSupport: 0,
        bizPass: 0,
      };
      prev.count += 1;
      prev.amtWan = Number((prev.amtWan + safeNum(p.expectedAmount, 0) / 10000).toFixed(1));
      if (meta.bizMode === '支撑') prev.bizSupport += 1;
      else if (meta.bizMode === '过单') prev.bizPass += 1;
      else prev.bizSelf += 1;
      map.set(key, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.amtWan - a.amtWan);
  }, [scopedProjects]);

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      <SalesRefresh state={loadState} onRetry={() => setReload((n) => n + 1)} />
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

      <MetricBand
        cols={3}
        className="[&>div>div]:!grid-cols-2 sm:[&>div>div]:!grid-cols-3 [&>div>div>*]:min-w-0"
      >
        <KpiCard
          label={scope === 'active' ? '活跃项目数' : '全部项目数'}
          value={scopedProjects.length}
          unit="个"
          accent="blue"
        />
        <KpiCard
          label="跟单中商机"
          value={followingCount}
          unit="个"
          accent="emerald"
        />
        <KpiCard
          label="商机总盘金额"
          value={`¥${totalAmtWan.toLocaleString('zh-CN')}`}
          unit="万"
          accent="violet"
          className="col-span-2 sm:col-span-1"
        />
      </MetricBand>

      <div className="space-y-4 p-4 pt-2 lg:p-6 lg:pt-2">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <SurfaceCard title="跟进方式分布" icon={<PieChart className="h-3.5 w-3.5" />} tone="brand">
            <div className="flex min-h-[200px] items-center justify-center py-1 sm:min-h-[212px] sm:py-2">
              {!scopedProjects.length ? <span className="text-xs text-slate-500">暂无跟进方式数据</span> :
              <DonutBreakdown
                data={followData}
                centerValue={scopedProjects.length}
                centerLabel={scope === 'active' ? '活跃项目' : '全部项目'}
                unit="个"
                layout="auto"
                ringSize={isMobile ? 120 : isTablet ? 126 : 140}
                className="w-full justify-center"
              />}
            </div>
          </SurfaceCard>
          <SurfaceCard title="商机来源构成" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="emerald">
            <div className="flex min-h-[200px] items-center justify-center py-1 sm:min-h-[212px] sm:py-2">
              {!scopedProjects.length ? <span className="text-xs text-slate-500">暂无商机来源数据</span> :
              <DonutBreakdown
                data={sourceData}
                centerValue={scopedProjects.length}
                centerLabel="商机总数"
                unit="个"
                layout="auto"
                ringSize={isMobile ? 120 : isTablet ? 126 : 140}
                className="w-full justify-center"
              />}
            </div>
          </SurfaceCard>
        </div>

        <SurfaceCard title="行业分布明细" icon={<Layers className="h-3.5 w-3.5" />} tone="amber" noPadding>
          <div className="border-b border-[#EDF2F7] px-4 py-3 sm:px-5 sm:py-3.5">
            <CategoryBar
              height={8}
              className="[&>div:last-child]:gap-x-2"
              segments={industryRows.map((row) => ({
                label: row.ind,
                value: row.amtWan,
                displayValue: `${row.amtWan.toLocaleString('zh-CN', { minimumFractionDigits: row.amtWan % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 })}万`,
                color: row.color,
              }))}
            />
          </div>

          {/* 手机端单层分割列表卡（零横滚零挤压） */}
          <div className="divide-y divide-[#EDF2F7] md:hidden">
            {industryRows.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-400">暂无项目数据</div>
            ) : (
              <>
                {industryRows.map((row) => (
                  <button
                    key={row.ind}
                    type="button"
                    onClick={() => navigate('/application/sales/projectManage')}
                    className="flex w-full flex-col gap-2 px-4 py-3 text-left transition active:bg-[#F5F8FF]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-2 text-[13px] font-semibold text-slate-900">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                        <span className="truncate">{row.ind}</span>
                      </span>
                      <span className="shrink-0 font-bold tabular-nums text-[#2356D8]">
                        ¥{row.amtWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-[11px] tabular-nums text-slate-500">
                      <span>
                        共 <strong className="text-slate-800">{row.count}</strong> 项 · 自产 {row.self} / 过单 {row.pass}
                      </span>
                      <div className="flex items-center gap-2">
                        <ProgressBar value={row.pct} widthClass="w-16" showLabel={false} tone="brand" />
                        <span className="w-10 text-right font-semibold text-slate-700">{row.pct.toFixed(1)}%</span>
                      </div>
                    </div>
                  </button>
                ))}
                <div className="flex items-center justify-between bg-[#FAFBFD] px-4 py-2.5 text-xs tabular-nums">
                  <span className="font-semibold text-slate-700">
                    合计 {industryTotals.count} 项（自产 {industryTotals.self} · 过单 {industryTotals.pass}）
                  </span>
                  <span className="font-bold text-[#2356D8]">
                    ¥{industryTotals.amtWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="oa-table w-full lg:min-w-[640px] text-xs">
              <thead>
                <tr>
                  <th className="px-5 py-2.5">行业</th>
                  <th className="px-3 py-2.5 text-right">项目数</th>
                  <th className="px-3 py-2.5 text-right">自产</th>
                  <th className="px-3 py-2.5 text-right">过单</th>
                  <th className="px-3 py-2.5 text-right">金额</th>
                  <th className="pl-8 pr-5 py-2.5">占比</th>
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
                          <button type="button" className="rounded text-left hover:text-[#2356D8] hover:underline" title="查看项目">{row.ind}</button>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.count}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{row.self}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-400">{row.pass}</td>
                      <td className="px-3 py-3 text-right">
                        <AmountCell value={row.amtWan} unit="万" decimals={1} tone="brand" />
                      </td>
                      <td className="pl-8 pr-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <ProgressBar value={row.pct} widthClass="w-16" tone="brand" showLabel={false} />
                          <span className="w-11 text-right font-semibold tabular-nums text-slate-700">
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
                    <td className="pl-8 pr-5 py-2.5 font-semibold tabular-nums text-slate-700">100.0%</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </SurfaceCard>

        {channelEnabled && (
        <SurfaceCard title="渠道伙伴与业务类型分布" icon={<Layers className="h-3.5 w-3.5" />} tone="brand" noPadding>
          <div className="overflow-x-auto">
            <table className="oa-table w-full min-w-[640px] text-xs">
              <thead>
                <tr>
                  <th className="px-5 py-2.5">渠道伙伴</th>
                  <th className="px-3 py-2.5">等级</th>
                  <th className="px-3 py-2.5 text-right">项目数</th>
                  <th className="px-3 py-2.5 text-right">自产</th>
                  <th className="px-3 py-2.5 text-right">支撑</th>
                  <th className="px-3 py-2.5 text-right">过单</th>
                  <th className="px-5 py-2.5 text-right">商机金额</th>
                </tr>
              </thead>
              <tbody>
                {!channelBreakdown.length && <tr><td colSpan={7} className="py-8 text-center text-slate-500">暂无渠道项目</td></tr>}
                {channelBreakdown.map((row) => (
                  <tr
                    key={row.name}
                    onClick={() => navigate(`/application/sales/projectManage?channel=${encodeURIComponent(row.name)}`)}
                    className="oa-row cursor-pointer"
                  >
                    <td className="px-5 py-2.5 font-semibold text-slate-900"><button type="button" className="rounded text-left hover:text-[#2356D8] hover:underline">{row.name}</button></td>
                    <td className="px-3 py-2.5">
                      <span className="rounded bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                        {row.tier}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{row.count}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{row.bizSelf}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#2356D8]">{row.bizSupport}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{row.bizPass}</td>
                    <td className="px-5 py-2.5 text-right">
                      <AmountCell value={row.amtWan} unit="万" decimals={1} tone="brand" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
        )}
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
  const { isMobile, isTablet } = useViewport();
  const { visibleProjects, visibleSalesTargets, methodologyConfig } = useOAStore();

  const warnDays = methodologyConfig.stageWarnDays || 14;
  const escalationDays = methodologyConfig.stageEscalationDays || 30;

  const [remoteProjects, setRemoteProjects] = useState<NormalizedProjectRecord[] | null>(null);
  const [remoteAlerts, setRemoteAlerts] = useState<StageStagnationAlertsData | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>(API_MODE === 'remote' ? 'loading' : 'ready');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    setLoadState('loading');
    void queryProjectsBoard(
      { statusTab: '全部' },
      { projects: visibleProjects, targets: visibleSalesTargets, methodologyConfig },
      ctrl.signal
    )
      .then(async (boardRes) => {
        if (ctrl.signal.aborted) return;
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
        if (ctrl.signal.aborted) return;
        setLoadState(boardRes.source === 'remote' && warnRes.source === 'remote' ? 'ready' : 'failed');
        if (warnRes.source === 'remote' && warnRes.data) {
          setRemoteAlerts(warnRes.data);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLoadState('failed');
      });
    return () => ctrl.abort();
  }, [reload, visibleProjects, visibleSalesTargets, methodologyConfig, warnDays, escalationDays]);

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
      dotCls: string;
      pillCls: string;
      match: (p: ProjectRecord) => boolean;
      isLoss?: boolean;
    }[] = [
      {
        key: 'active',
        label: '活跃总盘',
        dotCls: 'bg-[#2356D8]',
        pillCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
        match: (p) => p.projectStatus !== '丢单' && p.stage !== '丢单/取消',
      },
      {
        key: 'following',
        label: '跟单中',
        dotCls: 'bg-[#0284C7]',
        pillCls: 'bg-sky-50 text-[#0369A1] ring-sky-200',
        match: (p) => p.projectStatus === '跟单中',
      },
      {
        key: 'signed',
        label: '已签约',
        dotCls: 'bg-[#0F8A5F]',
        pillCls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200',
        match: (p) => p.projectStatus === '签约',
      },
      {
        key: 'lost',
        label: '丢单',
        dotCls: 'bg-[#DC2626]',
        pillCls: 'bg-rose-50 text-[#BE123C] ring-rose-200',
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
      legend: {
        type: 'scroll',
        bottom: 0,
        itemGap: isMobile ? 10 : 18,
        textStyle: { fontSize: isMobile ? 11 : 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 8 : 16,
        top: 18,
        bottom: isMobile ? 36 : 32,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: brandColumns.length ? brandColumns : ['暂无品牌'],
        axisLine: { show: false },
        axisLabel: {
          color: OA_CHART_COLORS.muted,
          fontSize: isMobile ? 10.5 : 11.5,
          interval: 0,
          rotate: isMobile && brandColumns.length > 4 ? 24 : 0,
        },
      },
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
          itemStyle: { color: '#DCE6F9', borderRadius: [7, 7, 2, 2] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '跟单中',
          type: 'bar',
          barMaxWidth: 20,
          data: getSeries('following'),
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [7, 7, 2, 2] },
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '已签约',
          type: 'bar',
          barMaxWidth: 20,
          data: getSeries('signed'),
          itemStyle: { color: vGradient('#0F8A5F', '#2DB887'), borderRadius: [7, 7, 2, 2] },
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(15,138,95,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '丢单',
          type: 'bar',
          barMaxWidth: 20,
          data: getSeries('lost'),
          itemStyle: { color: vGradient('#FB7185', '#FDA4AF'), borderRadius: [7, 7, 2, 2] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
      ],
    };
  }, [brandColumns, matrixRows, isMobile]);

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
          ¥{stat.amountWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
        </div>
        <div className="mt-0.5 text-[10.5px] text-slate-400">{stat.count} 个项目</div>
      </div>
    );
  };

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      <SalesRefresh state={loadState} onRetry={() => setReload((n) => n + 1)} />
      <MetricBand
        cols={4}
        className="[&>div>div]:!grid-cols-2 lg:[&>div>div]:!grid-cols-4 [&>div>div>*]:min-w-0 [&>div>div>*]:!px-3 sm:[&>div>div>*]:!px-4"
      >
        <MetricTile
          label="在途产品线"
          value={brandColumns.length}
          unit="个"
          subLabel="覆盖原厂品牌"
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="跟单中商机"
          value={`¥${activeTotalWan.toLocaleString('zh-CN')}`}
          unit="万"
          subLabel={`共 ${alerts.summary.totalActive} 个活跃项目`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label={`停滞≥${escalationDays}天`}
          value={alerts.summary.platformCount}
          unit="个"
          badge="平台会"
          badgeTone="rose"
          subLabel="需平台会升级协调"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          tone="rose"
          highlight={alerts.summary.platformCount > 0}
        />
        <MetricTile
          label={`停滞${warnDays}-${escalationDays - 1}天`}
          value={alerts.summary.analysisCount}
          unit="个"
          badge="分析会"
          badgeTone="amber"
          subLabel={`预警 ¥${alerts.summary.atRiskAmountWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万`}
          icon={<Clock className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      <div className="space-y-4 p-4 pt-1 lg:p-6 lg:pt-1">
        <SurfaceCard title="产品系列分布" icon={<Layers className="h-3.5 w-3.5" />} tone="brand" noPadding>
          <div className="border-b border-[#EDF2F7] px-3.5 py-3.5 sm:px-5 sm:py-4">
            <EChart option={brandDistOption} height={isMobile ? 216 : isTablet ? 236 : 220} empty={!brandColumns.length} emptyText="暂无产品线数据" dotGrid />
          </div>

          {/* 手机端无套盒细分割线 2 列原厂分布格（彻底消灭三层卡片嵌套） */}
          <div className="-ml-px -mt-px grid grid-cols-2 md:hidden">
            {brandColumns.length === 0 ? (
              <div className="col-span-2 py-6 text-center text-xs text-slate-400">暂无产品线数据</div>
            ) : (
              brandColumns.map((b) => {
                const activeStat = matrixRows.find((r) => r.key === 'active')?.cells[b] || { count: 0, amountWan: 0 };
                const followStat = matrixRows.find((r) => r.key === 'following')?.cells[b] || { count: 0, amountWan: 0 };
                const signedStat = matrixRows.find((r) => r.key === 'signed')?.cells[b] || { count: 0, amountWan: 0 };
                const lostStat = matrixRows.find((r) => r.key === 'lost')?.cells[b] || { count: 0, amountWan: 0 };
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => navigate(`/application/sales/projectManage?brand=${encodeURIComponent(b)}`)}
                    className="flex flex-col border-l border-t border-[#EDF2F7] bg-white p-3.5 text-left transition active:bg-[#F5F8FF]"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        {isKnownVendor(b) && <VendorLogo brand={b} size="xs" variant="glyph" />}
                        <span className="truncate text-xs font-bold text-slate-900">{b}</span>
                      </span>
                      <span className="shrink-0 text-[10.5px] font-medium tabular-nums text-slate-400">
                        {activeStat.count} 项
                      </span>
                    </div>
                    <div className="mt-1.5 text-[15px] font-bold tabular-nums text-slate-900">
                      ¥{activeStat.amountWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                    </div>
                    <div className="mt-2 space-y-1 border-t border-[#F1F5F9] pt-2 text-[10.5px] tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">跟单中</span>
                        <span className="font-semibold text-[#1D46B8]">
                          ¥{followStat.amountWan.toFixed(1)}万 ({followStat.count})
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">已签约</span>
                        <span className="font-semibold text-[#0F8A5F]">
                          ¥{signedStat.amountWan.toFixed(1)}万 ({signedStat.count})
                        </span>
                      </div>
                      {lostStat.count > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">丢单</span>
                          <span className="font-semibold text-[#BE123C]">
                            ¥{lostStat.amountWan.toFixed(1)}万 ({lostStat.count})
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="oa-table min-w-[680px] text-xs">
              <thead>
                <tr className="divide-x divide-[#EDF2F7]">
                  <th className="sticky left-0 z-10 w-[112px] bg-[#FAFBFD] px-4 py-2.5 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)]">
                    项目状态
                  </th>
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
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-4 py-3 font-semibold text-slate-900 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)]">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${row.pillCls}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${row.dotCls}`} />
                        {row.label}
                      </span>
                    </td>
                    {brandColumns.map((b) => (
                      <td
                        key={b}
                        className="p-0 transition hover:bg-[#F5F8FF]"
                        >
                          <button
                            type="button"
                            aria-label={`查看${b}项目，${row.label} ${row.cells[b]?.count || 0} 个`}
                            className="block w-full px-4 py-3"
                            onClick={() => navigate(`/application/sales/projectManage?brand=${encodeURIComponent(b)}`)}
                          >
                            {renderBrandCell(row.cells[b], row.isLoss)}
                          </button>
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
                <div className="py-8 text-center text-xs text-slate-500">暂无停滞预警</div>
              ) : (
                alerts.stageStagnantList.map(({ project: p, stageStayDays, escalationLevel }) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigate(`/application/sales/projectManage?open=${encodeURIComponent(p.id)}`)}
                    className="group -mx-2 flex min-h-[54px] w-[calc(100%+16px)] items-start justify-between gap-2.5 rounded-lg px-2 py-2.5 text-left text-xs transition hover:bg-[#F5F8FF] sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                        {(p.isKeyProject || p.operationMode === 'ironTriangle') && (
                          <KeyProjectBadge compact iron={p.operationMode === 'ironTriangle'} />
                        )}
                        {isKnownVendor(p.brand) && <VendorLogo brand={p.brand} size="xs" variant="glyph" />}
                        <span className="truncate">{p.name}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] tabular-nums text-slate-400">
                        <span>{p.salesOwner}</span>
                        <span>· {p.stage}</span>
                        <span className="font-semibold text-slate-600">¥{(p.expectedAmount / 10000).toFixed(1)}万</span>
                      </div>
                    </div>
                    <div className="shrink-0 pt-0.5 sm:pt-0">
                      {escalationLevel !== 'normal' ? (
                        <EscalationBadge days={stageStayDays} level={escalationLevel} />
                      ) : (
                        <span className="shrink-0 rounded-full bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-500 ring-1 ring-inset ring-slate-200/80">
                          停留 {stageStayDays} 天
                        </span>
                      )}
                    </div>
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
                alerts.unfollowedList.map(({ project: p, stagnantDays }) => {
                  const cusPrefix = p.customerShortName || p.customerName;
                  const displayTitle =
                    cusPrefix && p.name.startsWith(cusPrefix)
                      ? p.name
                      : `${cusPrefix} · ${p.name}`;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => navigate(`/application/sales/projectManage?open=${encodeURIComponent(p.id)}`)}
                      className="group -mx-2 flex min-h-[54px] w-[calc(100%+16px)] items-start justify-between gap-2.5 rounded-lg px-2 py-2.5 text-left text-xs transition hover:bg-[#F5F8FF] sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          {isKnownVendor(p.brand) && <VendorLogo brand={p.brand} size="xs" variant="glyph" />}
                          <span title={displayTitle} className="truncate">{displayTitle}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] tabular-nums text-slate-400">
                          <span>上次 {p.lastFollowAt}</span>
                          <span>· {p.salesOwner}</span>
                          <span>
                            · 未跟进{' '}
                            <span className={stagnantDays >= 7 ? 'font-semibold text-[#B45309]' : ''}>
                              {stagnantDays} 天
                            </span>
                          </span>
                        </div>
                      </div>
                      <span className="ml-2 shrink-0 pt-0.5 font-bold tabular-nums text-[#2356D8] sm:pt-0">
                        ¥{(p.expectedAmount / 10000).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </SurfaceCard>
        </div>
      </div>
    </PageShell>
  );
};
