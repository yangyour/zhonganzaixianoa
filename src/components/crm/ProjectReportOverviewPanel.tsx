import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Building2,
  GitCompareArrows,
  Layers,
  Target,
  TrendingUp,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { ChannelChangeModal, type ChannelChangeTarget } from '@/components/crm/ChannelChangeModal';
import { DataTableCard, EmptyState, ProgressBar, SegmentedTabs, SurfaceCard } from '@/components/ui/StripeKit';
import {
  getProjectReportOverview,
  urgeProject,
  type ProjectReportOverviewData,
  type ProjectReportRowItem,
  type ProjectReportTab,
} from '@/services/api/salesProject.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { ProjectRecord, SalesTargetRecord } from '@/types/oa';

const LINE_COLORS = ['bg-[#2356D8]', 'bg-[#0F8A5F]', 'bg-[#0E7490]', 'bg-[#4338CA]', 'bg-[#D97706]', 'bg-[#64748B]'];
const POOL_BAR_TONES: Record<string, 'emerald' | 'brand' | 'amber' | 'slate'> = {
  必签: 'emerald',
  可控: 'brand',
  参与: 'amber',
  线索: 'slate',
};

interface ProjectReportOverviewPanelProps {
  projects: ProjectRecord[];
  targets: SalesTargetRecord[];
  channelFilter: string;
  ownerFilter?: string;
  keyword: string;
  onOpenProject: (projectId: string) => void;
  onMetaChanged?: () => void;
}

export const ProjectReportOverviewPanel: React.FC<ProjectReportOverviewPanelProps> = ({
  projects,
  targets,
  channelFilter,
  ownerFilter,
  keyword,
  onOpenProject,
  onMetaChanged,
}) => {
  const { pushToast, isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const [activeTab, setActiveTab] = useState<ProjectReportTab>('全部');
  const [productLineFilter, setProductLineFilter] = useState<string>('全部');
  const [report, setReport] = useState<ProjectReportOverviewData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [urgingId, setUrgingId] = useState<string | null>(null);
  const [changeTarget, setChangeTarget] = useState<ChannelChangeTarget | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoadError('');
    void getProjectReportOverview(
      { tab: activeTab, channelId: channelFilter, productLine: productLineFilter, ownerId: ownerFilter, keyword },
      { projects, targets },
      ctrl.signal
    )
      .then((res) => {
        if (!ctrl.signal.aborted) setReport(res.data);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          const msg = err instanceof Error ? err.message : '加载项目报告失败';
          setLoadError(msg);
          pushToast(msg, 'error');
        }
      });
    return () => ctrl.abort();
  }, [activeTab, channelFilter, productLineFilter, ownerFilter, keyword, projects, targets, refreshTick, pushToast]);

  const handleUrge = async (row: ProjectReportRowItem) => {
    if (urgingId) return;
    setUrgingId(row.project.id);
    try {
      const res = await urgeProject(row.project.id, row.project);
      setRefreshTick((n) => n + 1);
      onMetaChanged?.();
      pushToast(`已向 ${row.project.salesOwner} 发起催办（累计 ${res.data.urgeCount} 次）`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '催办发送失败', 'error');
    } finally {
      setUrgingId(null);
    }
  };

  const maxFunnelAmt = useMemo(
    () => (report ? Math.max(1, ...report.stageFunnel.map((s) => s.amountWan)) : 1),
    [report]
  );

  const conversionInsights = useMemo(() => {
    if (!report) return null;
    const won = report.rows.filter((r) => r.project.projectStatus === '签约');
    const lost = report.rows.filter((r) => r.project.projectStatus === '丢单');
    const closedCount = won.length + lost.length;
    const winRate = closedCount > 0 ? Math.round((won.length / closedCount) * 100) : 0;
    const wonAmtWan = Number((won.reduce((s, r) => s + r.project.expectedAmount, 0) / 10000).toFixed(1));
    const lostAmtWan = Number((lost.reduce((s, r) => s + r.project.expectedAmount, 0) / 10000).toFixed(1));
    const bySource = (['选型', '替换', '协同'] as const).map((mode) => {
      const list = report.rows.filter((r) => r.sourceMode === mode);
      const w = list.filter((r) => r.project.projectStatus === '签约').length;
      const l = list.filter((r) => r.project.projectStatus === '丢单').length;
      const rate = w + l > 0 ? Math.round((w / (w + l)) * 100) : list.length > 0 ? Math.round((list.filter((r) => r.project.winStatus === '必签').length / list.length) * 100) : 0;
      return { mode, total: list.length, won: w, lost: l, rate };
    });
    return { wonCount: won.length, lostCount: lost.length, winRate, wonAmtWan, lostAmtWan, bySource };
  }, [report]);

  if (!report) {
    if (loadError) {
      return (
        <SurfaceCard>
          <div className="py-8 text-center text-xs text-slate-500">
            <div role="alert" className="break-words">{loadError}</div>
            <button type="button" onClick={() => setRefreshTick((n) => n + 1)} className="oa-btn-ghost mt-3 h-8 px-3 text-xs">
              重新加载
            </button>
          </div>
        </SurfaceCard>
      );
    }
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl bg-white" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="h-52 animate-pulse rounded-xl bg-white" />
          <div className="h-52 animate-pulse rounded-xl bg-white" />
          <div className="h-52 animate-pulse rounded-xl bg-white" />
        </div>
      </div>
    );
  }
  const { weightedHoldings, weightedForecast, productLineDistribution, stageFunnel, rows } = report;

  return (
    <div className="space-y-4">
      <SurfaceCard noPadding>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-2.5">
          <SegmentedTabs
            layoutId="prj-report-biz-tabs"
            value={activeTab}
            onChange={(v) => setActiveTab(v as ProjectReportTab)}
            options={[
              { value: '全部', label: '全部', count: report.tabCounts.全部 },
              { value: '自产', label: '自产', count: report.tabCounts.自产 },
              { value: '支撑', label: '支撑', count: report.tabCounts.支撑 },
              { value: '过单', label: '过单', count: report.tabCounts.过单 },
              { value: '成功', label: '成功', count: report.tabCounts.成功 },
              { value: '失败', label: '失败', count: report.tabCounts.失败 },
              { value: '成交转化', label: '成交转化' },
            ]}
          />
          {productLineFilter !== '全部' && (
            <button type="button" onClick={() => setProductLineFilter('全部')} className="text-xs font-medium text-[#2356D8] hover:underline">
              清除产品线：{productLineFilter}
            </button>
          )}
        </div>
        <div className="px-4 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <Layers className="h-3.5 w-3.5 text-[#2356D8]" />产品线金额分布
            </span>
            <span className="tabular-nums text-slate-500">
              {rows.length} 个项目 · 合计 <strong className="text-slate-900">¥{productLineDistribution.reduce((s, d) => s + d.amountWan, 0).toFixed(1)}万</strong>
            </span>
          </div>
          {productLineDistribution.length > 0 && (
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
              {productLineDistribution.map((item, idx) => (
                <button
                  key={item.line}
                  type="button"
                  title={`${item.line}：¥${item.amountWan}万 (${item.sharePct}%)`}
                  aria-pressed={productLineFilter === item.line}
                  onClick={() => setProductLineFilter((p) => (p === item.line ? '全部' : item.line))}
                  style={{ width: `${Math.max(item.sharePct, 4)}%` }}
                  className={`${LINE_COLORS[idx % LINE_COLORS.length]} h-full transition-opacity hover:opacity-85 ${productLineFilter !== '全部' && productLineFilter !== item.line ? 'opacity-30' : ''}`}
                />
              ))}
            </div>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {productLineDistribution.map((item, idx) => (
              <button
                key={item.line}
                type="button"
                aria-pressed={productLineFilter === item.line}
                onClick={() => setProductLineFilter((p) => (p === item.line ? '全部' : item.line))}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition ${productLineFilter === item.line ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]' : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#CBD5E1]'}`}
              >
                <span className={`h-2 w-2 rounded-full ${LINE_COLORS[idx % LINE_COLORS.length]}`} />
                <VendorLogo brand={item.brand} size="xs" variant="glyph" />
                <span>{item.line}</span>
                <span className="font-semibold tabular-nums text-slate-900">¥{item.amountWan}万</span>
                <span className="text-[10.5px] tabular-nums text-slate-400">({item.count})</span>
              </button>
            ))}
          </div>
        </div>
      </SurfaceCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SurfaceCard
          title="加权保有量"
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          extra={
            <span className="text-xs font-bold tabular-nums text-[#2356D8]">
              加权 ¥{weightedHoldings.totalWeightedWan.toFixed(1)}万
            </span>
          }
        >
          <div className="space-y-2.5">
            {weightedHoldings.rows.map((r) => (
              <div key={r.pool} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    {r.pool}
                    <span className="ml-1.5 text-[10.5px] font-normal tabular-nums text-slate-400">
                      {r.weightPct}% · {r.count}个
                    </span>
                  </span>
                  <span className="tabular-nums text-slate-600">
                    ¥{r.amountWan.toFixed(1)}万
                    <strong className="ml-2 text-[11px] text-slate-900">{r.amountSharePct}%</strong>
                  </span>
                </div>
                <ProgressBar value={r.amountSharePct} tone={POOL_BAR_TONES[r.pool] || 'brand'} showLabel={false} widthClass="w-full" />
              </div>
            ))}
            <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] pt-2.5 text-center">
              {weightedHoldings.bySourceMode.map((s) => (
                <div key={s.mode} className="px-1">
                  <div className="text-[11px] text-slate-500">{s.mode}</div>
                  <div className="mt-0.5 text-xs font-bold tabular-nums text-slate-900">¥{s.amountWan.toFixed(1)}万</div>
                  <div className="text-[10.5px] tabular-nums text-slate-400">{s.count}个 · {s.sharePct}%</div>
                </div>
              ))}
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="加权业绩预测"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={
            <span className="text-xs font-semibold tabular-nums text-[#0F8A5F]">
              预估达成 {weightedForecast.estimatedPct}%
            </span>
          }
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 border-b border-[#EDF2F7] pb-3">
              <div>
                <div className="text-[11px] text-slate-500">季度目标</div>
                <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                  ¥{weightedForecast.quarterTargetWan.toFixed(1)}万
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">已完成签约</div>
                <div className="mt-0.5 text-lg font-bold tabular-nums text-[#0F8A5F]">
                  ¥{weightedForecast.completedAmountWan.toFixed(1)}万
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs tabular-nums">
                <span className="text-slate-600">当前完成率</span>
                <span className="font-semibold text-slate-900">{weightedForecast.completionPct}%</span>
              </div>
              <ProgressBar value={Math.min(100, weightedForecast.completionPct)} tone="emerald" showLabel={false} widthClass="w-full" />
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs tabular-nums">
                <span className="text-slate-600">加权预估完成</span>
                <span className="font-semibold text-[#2356D8]">¥{weightedForecast.estimatedTotalWan.toFixed(1)}万</span>
              </div>
              <ProgressBar value={Math.min(100, weightedForecast.estimatedPct)} tone="brand" showLabel={false} widthClass="w-full" />
            </div>
            <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2.5 text-xs">
              <span className="text-slate-500">季度目标缺口</span>
              <span className={`font-bold tabular-nums ${weightedForecast.gapAmountWan > 0 ? 'text-[#D97706]' : 'text-[#0F8A5F]'}`}>
                {weightedForecast.gapAmountWan > 0 ? `缺口 ¥${weightedForecast.gapAmountWan.toFixed(1)}万` : '已覆盖季度目标'}
              </span>
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title={activeTab === '成交转化' ? '阶段成交转化分析' : '阶段转化漏斗'}
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
        >
          {activeTab === '成交转化' && conversionInsights && (
            <div className="mb-3 grid grid-cols-3 divide-x divide-[#EDF2F7] rounded-lg bg-[#F7F9FC] py-2 text-center text-xs tabular-nums">
              <div>
                <div className="text-[10.5px] text-slate-400">成单转化率</div>
                <div className="mt-0.5 text-sm font-bold text-[#0F8A5F]">{conversionInsights.winRate}%</div>
              </div>
              <div>
                <div className="text-[10.5px] text-slate-400">已赢单</div>
                <div className="mt-0.5 font-bold text-slate-900">{conversionInsights.wonCount} 单 · ¥{conversionInsights.wonAmtWan}万</div>
              </div>
              <div>
                <div className="text-[10.5px] text-slate-400">已丢单</div>
                <div className="mt-0.5 font-bold text-[#DC2626]">{conversionInsights.lostCount} 单 · ¥{conversionInsights.lostAmtWan}万</div>
              </div>
            </div>
          )}
          <div className="space-y-2">
            {stageFunnel.map((item) => (
              <div key={item.stage} className="space-y-1">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="truncate font-medium text-slate-700">{item.stage}</span>
                  <span className="shrink-0 tabular-nums text-slate-500">
                    {item.count}个 · <strong className="text-slate-900">¥{item.amountWan.toFixed(1)}万</strong> ·{' '}
                    <span className="text-[#2356D8]">{item.conversionPct}%</span>
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                  <div
                    className="h-full rounded-full bg-[#2356D8]/85 transition-all duration-300"
                    style={{ width: `${Math.max(6, Math.round((item.amountWan / maxFunnelAmt) * 100))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          {activeTab === '成交转化' && conversionInsights && (
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2.5 text-center text-[11px] tabular-nums">
              {conversionInsights.bySource.map((s) => (
                <div key={s.mode} className="rounded-lg bg-[#FAFBFD] px-2 py-1.5">
                  <div className="font-semibold text-slate-700">{s.mode}</div>
                  <div className="mt-0.5 font-bold text-[#2356D8]">{s.rate}%</div>
                  <div className="text-[10px] text-slate-400">赢 {s.won} / 丢 {s.lost}</div>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>

      <DataTableCard className="!mx-0 !my-0">
        {/* 手机端项目报告卡片流 (<768px) */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {rows.length === 0 ? (
            <div className="py-8"><EmptyState title="暂无匹配的项目记录" /></div>
          ) : (
            rows.map((row) => (
              <div key={row.project.id} className={`space-y-2 p-3.5 text-xs ${row.isOverdueWarn ? 'bg-rose-50/25' : 'bg-white'}`}>
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenProject(row.project.id)}
                    className="min-w-0 break-words text-left font-semibold text-slate-900 hover:text-[#2356D8]"
                  >
                    {row.project.name}
                  </button>
                  <span className="shrink-0 font-bold tabular-nums text-[#2356D8]">
                    ¥{(row.project.expectedAmount / 10000).toFixed(1)}万
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                  <VendorLogo brand={row.project.brand} size="xs" variant="pill" />
                  <StatusBadge value={row.project.winStatus} />
                  <StatusBadge value={row.project.stage} />
                  <span className="break-words">{channelEnabled && `${row.channelName || '直客'} → `}{row.project.customerName}</span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  {channelEnabled && (
                    <button
                      type="button"
                      onClick={() =>
                        setChangeTarget({
                          projectId: row.project.id,
                          projectName: row.project.name,
                          customerName: row.project.customerName,
                          fromChannelId: row.channelId,
                          fromChannelName: row.channelName,
                          fromChannelLevel: row.channelLevel,
                        })
                      }
                      className={`inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium ${
                        row.pendingChange ? 'text-[#B45309]' : 'text-[#2356D8]'
                      }`}
                    >
                      <GitCompareArrows className="h-3 w-3" />
                      {row.pendingChange ? '变更审批中' : '变更渠道'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(urgingId)}
                    onClick={() => void handleUrge(row)}
                    className="ml-auto inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-semibold tabular-nums text-slate-700 disabled:opacity-50"
                  >
                    <BellRing className="h-3 w-3" />
                    {urgingId === row.project.id ? '催办中...' : `催办 (${row.urgeCount})`}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[980px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500">
                <th className="px-4 py-2.5">项目名称</th>
                <th className="px-3 py-2.5">需求场景</th>
                {channelEnabled && <th className="px-3 py-2.5">渠道名称</th>}
                <th className="px-3 py-2.5">客户名称</th>
                <th className="px-3 py-2.5 text-right">业绩金额</th>
                <th className="px-3 py-2.5">阶段 / 把握度</th>
                <th className="px-3 py-2.5">预警提醒</th>
                <th className="px-4 py-2.5 text-right">催办</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={channelEnabled ? 8 : 7} className="py-8">
                    <EmptyState title="暂无匹配的项目记录" />
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.project.id}
                    className={`transition-colors hover:bg-[#F5F8FF]/70 ${row.isOverdueWarn ? 'bg-rose-50/25' : 'bg-white'}`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-start gap-2">
                        <VendorLogo brand={row.project.brand} size="xs" className="mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <button
                            type="button"
                            title={row.project.name}
                            onClick={() => onOpenProject(row.project.id)}
                            className="max-w-[240px] truncate text-left font-semibold text-slate-900 hover:text-[#2356D8] hover:underline"
                          >
                            {row.project.name}
                          </button>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="tabular-nums">{row.project.code}</span>
                            <span className="rounded bg-[#F3F6FA] px-1.5 text-[10px] font-medium text-slate-600">{row.bizMode}</span>
                            <span className="rounded bg-[#EEF3FF] px-1.5 text-[10px] font-medium text-[#1D46B8]">{row.sourceMode}</span>
                            <span>{row.project.salesOwner}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="max-w-[170px] px-3 py-3 text-slate-600">
                      <div className="truncate" title={row.demandScenario}>{row.demandScenario}</div>
                      <div className="mt-0.5 text-[10.5px] text-slate-400">{row.productLine}</div>
                    </td>
                    {channelEnabled && (
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="max-w-[165px] truncate font-medium text-slate-800" title={row.channelName || '直客'}>
                            {row.channelName || '直客'}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          {row.channelLevel && (
                            <span className="whitespace-nowrap rounded bg-[#EEF3FF] px-1.5 text-[10px] font-medium text-[#1D46B8]">
                              {row.channelLevel}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setChangeTarget({
                                projectId: row.project.id,
                                projectName: row.project.name,
                                customerName: row.project.customerName,
                                fromChannelId: row.channelId,
                                fromChannelName: row.channelName,
                                fromChannelLevel: row.channelLevel,
                              })
                            }
                            className={`inline-flex items-center gap-0.5 whitespace-nowrap text-[10.5px] font-medium hover:underline ${
                              row.pendingChange ? 'text-[#B45309]' : 'text-[#2356D8]'
                            }`}
                          >
                            <GitCompareArrows className="h-3 w-3" />
                            {row.pendingChange ? '变更审批中' : '变更渠道'}
                          </button>
                        </div>
                      </td>
                    )}
                    <td className="max-w-[160px] px-3 py-3 text-slate-700">
                      <div className="truncate font-medium" title={row.project.customerName}>{row.project.customerName}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">
                      ¥{(row.project.expectedAmount / 10000).toFixed(1)}万
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge value={row.project.winStatus} />
                        <StatusBadge value={row.project.stage} />
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {row.isOverdueWarn ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-inset ring-rose-200">
                          <AlertTriangle className="h-3 w-3" />
                          未跟进 {row.overdueDays} 天 ({row.warnCount})
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">正常跟进</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={Boolean(urgingId)}
                        onClick={() => void handleUrge(row)}
                        className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-semibold tabular-nums transition active:scale-[0.97] disabled:opacity-50 ${
                          row.urgeCount > 0
                            ? 'border-amber-200 bg-amber-50 text-[#B45309] hover:bg-amber-100'
                            : 'border-[#CBD5E1] bg-white text-slate-700 hover:border-[#2356D8] hover:text-[#2356D8]'
                        }`}
                      >
                        <BellRing className="h-3 w-3" />
                        {urgingId === row.project.id ? '催办中...' : `催办 (${row.urgeCount})`}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </DataTableCard>

      <ChannelChangeModal
        open={channelEnabled && Boolean(changeTarget)}
        target={changeTarget}
        onClose={() => setChangeTarget(null)}
        onChanged={() => {
          setRefreshTick((n) => n + 1);
          onMetaChanged?.();
        }}
      />
    </div>
  );
};
