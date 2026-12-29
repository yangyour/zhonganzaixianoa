import React, { useEffect, useMemo, useState } from 'react';
import { ConfigProvider, Select, theme } from 'antd';
import type { EChartsOption } from 'echarts';
import {
  Award,
  BarChart3,
  Building2,
  ChevronRight,
  Layers,
  MapPin,
  RefreshCw,
  RotateCcw,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { EChart, createRichAxisTooltip } from '@/components/common/EChart';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  getDistributorSalesScreen,
  type DistributorSalesScreenData,
  type DistributorSalesScreenParams,
} from '@/services/api/commandScreen.api';

interface DistributorSalesScreenPanelProps {
  darkMode?: boolean;
  defaultYear?: number;
}

type DetailModalKind = 'channels' | 'lines' | 'regions' | 'teams' | 'persons' | null;

export const DistributorSalesScreenPanel: React.FC<DistributorSalesScreenPanelProps> = ({
  darkMode = false,
  defaultYear = 2026,
}) => {
  const [filters, setFilters] = useState<DistributorSalesScreenParams>({
    year: defaultYear,
    quarter: '全部',
    region: '全部',
    ownerId: '全部',
    brand: '全部',
    channelLevel: '全部',
    contractMode: '全部',
    coopStage: '全部',
  });
  const [data, setData] = useState<DistributorSalesScreenData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retryTick, setRetryTick] = useState(0);
  const [detailKind, setDetailKind] = useState<DetailModalKind>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void getDistributorSalesScreen(filters, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setData(res.data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setData(null);
          setDetailKind(null);
          setLoadError('总代业绩加载失败');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, retryTick]);

  const hasActiveFilters = useMemo(
    () =>
      filters.year !== defaultYear ||
      filters.quarter !== '全部' ||
      filters.region !== '全部' ||
      filters.ownerId !== '全部' ||
      filters.brand !== '全部' ||
      filters.channelLevel !== '全部' ||
      filters.contractMode !== '全部' ||
      filters.coopStage !== '全部',
    [filters, defaultYear]
  );

  const patchFilter = <K extends keyof DistributorSalesScreenParams>(
    key: K,
    val: DistributorSalesScreenParams[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: val }));
  };

  const resetFilters = () => {
    setFilters({
      year: defaultYear,
      quarter: '全部',
      region: '全部',
      ownerId: '全部',
      brand: '全部',
      channelLevel: '全部',
      contractMode: '全部',
      coopStage: '全部',
    });
  };

  const cardCls = darkMode
    ? 'rounded-xl border border-slate-700/70 bg-slate-900/75 text-slate-100'
    : 'rounded-xl border border-[#E2E8F0] bg-white text-slate-900';
  const subTextCls = darkMode ? 'text-slate-400' : 'text-slate-500';
  const borderDivCls = darkMode ? 'border-slate-800' : 'border-[#EDF2F7]';
  const trackBgCls = darkMode ? 'bg-slate-800' : 'bg-[#F1F5F9]';

  const axisColor = darkMode ? '#94A3B8' : '#64748B';
  const splitColor = darkMode ? 'rgba(148,163,184,0.12)' : '#EDF2F7';

  const quarterlyOption: EChartsOption = useMemo(() => {
    const rows = data?.quarterlyTrend || [];
    return {
      tooltip: createRichAxisTooltip({ unit: '万', dark: darkMode }),
      legend: { top: 0, right: 0, textStyle: { color: axisColor, fontSize: 11 } },
      grid: { left: 8, right: 10, top: 28, bottom: 4, containLabel: true },
      xAxis: {
        type: 'category',
        data: rows.map((r) => r.quarter),
        axisLabel: { color: axisColor, fontSize: 11 },
        axisLine: { lineStyle: { color: splitColor } },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitColor } },
      },
      series: [
        {
          name: '季度目标',
          type: 'bar',
          barMaxWidth: 16,
          itemStyle: { color: darkMode ? '#334155' : '#CBD5E1', borderRadius: [4, 4, 0, 0] },
          data: rows.map((r) => r.target),
        },
        {
          name: '实际完成',
          type: 'bar',
          barMaxWidth: 16,
          itemStyle: { color: '#2356D8', borderRadius: [4, 4, 0, 0] },
          data: rows.map((r) => r.actual),
        },
      ],
    };
  }, [data, darkMode, axisColor, splitColor]);

  const bucketOption: EChartsOption = useMemo(() => {
    const rows = data?.renewalAmountBuckets || [];
    return {
      tooltip: createRichAxisTooltip({ unit: '万', dark: darkMode }),
      legend: { top: 0, right: 0, textStyle: { color: axisColor, fontSize: 11 } },
      grid: { left: 8, right: 10, top: 28, bottom: 4, containLabel: true },
      xAxis: {
        type: 'category',
        data: rows.map((r) => r.bucket),
        axisLabel: { color: axisColor, fontSize: 10.5 },
        axisLine: { lineStyle: { color: splitColor } },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitColor } },
      },
      series: [
        {
          name: '跟进中',
          type: 'bar',
          barMaxWidth: 14,
          itemStyle: { color: '#D97706', borderRadius: [4, 4, 0, 0] },
          data: rows.map((r) => r.followingAmount),
        },
        {
          name: '已成交',
          type: 'bar',
          barMaxWidth: 14,
          itemStyle: { color: '#0F8A5F', borderRadius: [4, 4, 0, 0] },
          data: rows.map((r) => r.wonAmount),
        },
      ],
    };
  }, [data, darkMode, axisColor, splitColor]);

  const yearlyLevelOption: EChartsOption = useMemo(() => {
    const rows = data?.channelLevelYearlyCompare || [];
    return {
      tooltip: createRichAxisTooltip({ unit: '家', dark: darkMode }),
      legend: { top: 0, right: 0, textStyle: { color: axisColor, fontSize: 11 } },
      grid: { left: 8, right: 10, top: 28, bottom: 4, containLabel: true },
      xAxis: {
        type: 'category',
        data: rows.map((r) => r.level),
        axisLabel: { color: axisColor, fontSize: 10.5 },
        axisLine: { lineStyle: { color: splitColor } },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitColor } },
      },
      series: [
        { name: '2024', type: 'bar', barMaxWidth: 12, itemStyle: { color: '#94A3B8', borderRadius: [3, 3, 0, 0] }, data: rows.map((r) => r.y2024) },
        { name: '2025', type: 'bar', barMaxWidth: 12, itemStyle: { color: '#0E7490', borderRadius: [3, 3, 0, 0] }, data: rows.map((r) => r.y2025) },
        { name: '2026', type: 'bar', barMaxWidth: 12, itemStyle: { color: '#2356D8', borderRadius: [3, 3, 0, 0] }, data: rows.map((r) => r.y2026) },
      ],
    };
  }, [data, darkMode, axisColor, splitColor]);

  const opts = data?.filterOptions;
  const summary = data?.summary;
  const maxChannelAmt = Math.max(1, ...(data?.top10Channels || []).map((c) => c.amount));
  const maxLineAmt = Math.max(1, ...(data?.top10ProductLines || []).map((l) => l.amount));
const detailRows = {
  channels: data?.top10Channels,
  lines: data?.top10ProductLines,
  regions: data?.byRegion,
  teams: data?.byTeam,
  persons: data?.byPerson,
};

  return (
    <div className="space-y-3.5" aria-busy={loading}>
      {/* 顶部 8 维联动筛选条 */}
      <ConfigProvider
        theme={
          darkMode
            ? {
                algorithm: theme.darkAlgorithm,
                token: {
                  colorBgContainer: '#0F172A',
                  colorBgElevated: '#1E293B',
                  colorBorder: '#334155',
                  colorText: '#E2E8F0',
                  colorTextPlaceholder: '#94A3B8',
                },
              }
            : undefined
        }
      >
        <div className={`${cardCls} px-3.5 py-2.5`}>
          <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap max-sm:[&>.ant-select]:!w-full">
            <Select
              size="small"
              aria-label="年份"
              value={filters.year}
              onChange={(v) => patchFilter('year', v)}
              className="oa-antd-select-xs w-[86px]"
              options={(opts?.years || [2026, 2025, 2024]).map((y) => ({ value: y, label: `${y}年` }))}
            />
            <Select
              size="small"
              aria-label="季度"
              value={filters.quarter}
              onChange={(v) => patchFilter('quarter', v)}
              className="oa-antd-select-xs w-[86px]"
              options={(opts?.quarters || ['全部', 'Q1', 'Q2', 'Q3', 'Q4']).map((q) => ({
                value: q,
                label: q === '全部' ? '全年季度' : q,
              }))}
            />
            <Select
              size="small"
              aria-label="区域"
              value={filters.region}
              onChange={(v) => patchFilter('region', v)}
              className="oa-antd-select-xs w-[96px]"
              options={(opts?.regions || ['全部']).map((r) => ({
                value: r,
                label: r === '全部' ? '全部区域' : r,
              }))}
            />
            <Select
              size="small"
              aria-label="业务员"
              value={filters.ownerId}
              onChange={(v) => patchFilter('ownerId', v)}
              className="oa-antd-select-xs w-[106px]"
              options={[
                { value: '全部', label: '全部业务员' },
                ...(opts?.owners || []).map((o) => ({ value: o.id, label: o.name })),
              ]}
            />
            <Select
              size="small"
              aria-label="品牌"
              value={filters.brand}
              onChange={(v) => patchFilter('brand', v)}
              className="oa-antd-select-xs w-[104px]"
              options={(opts?.brands || ['全部']).map((b) => ({
                value: b,
                label: b === '全部' ? '全部品牌' : b,
              }))}
            />
            <Select
              size="small"
              aria-label="渠道等级"
              value={filters.channelLevel}
              onChange={(v) => patchFilter('channelLevel', v)}
              className="oa-antd-select-xs w-[106px]"
              options={(opts?.channelLevels || ['全部']).map((l) => ({
                value: l,
                label: l === '全部' ? '渠道等级' : l,
              }))}
            />
            <Select
              size="small"
              aria-label="合同类型"
              value={filters.contractMode}
              onChange={(v) => patchFilter('contractMode', v)}
              className="oa-antd-select-xs w-[98px]"
              options={(opts?.contractModes || ['全部', '自产', '过单']).map((m) => ({
                value: m,
                label: m === '全部' ? '合同类型' : m,
              }))}
            />
            <Select
              size="small"
              aria-label="合作阶段"
              value={filters.coopStage}
              onChange={(v) => patchFilter('coopStage', v)}
              className="oa-antd-select-xs w-[104px]"
              options={(opts?.coopStages || ['全部']).map((s) => ({
                value: s,
                label: s === '全部' ? '合作阶段' : s,
              }))}
            />
            <div className="col-span-2 ml-auto flex items-center gap-2">
              {loading && (
                <RefreshCw
                  className={`h-3.5 w-3.5 animate-spin ${darkMode ? 'text-[#93B4FD]' : 'text-[#2356D8]'}`}
                  aria-label="加载中"
                />
              )}
              <button
                type="button"
                disabled={!hasActiveFilters}
                onClick={resetFilters}
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  darkMode
                    ? 'border-slate-700 text-slate-300 hover:border-[#5280F5] hover:text-white'
                    : 'border-[#DCE4F0] text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]'
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                <span>重置</span>
              </button>
            </div>
          </div>
        </div>
      </ConfigProvider>

      {loadError && (
        <div
          role="alert"
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            darkMode
              ? 'border-rose-500/40 bg-rose-950/50 text-rose-200'
              : 'border-rose-200 bg-rose-50/80 text-[#BE123C]'
          }`}
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setRetryTick((n) => n + 1)}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition ${
              darkMode
                ? 'border-rose-400/50 text-rose-100 hover:bg-rose-500/20'
                : 'border-rose-200 bg-white text-[#BE123C] hover:bg-rose-50'
            }`}
          >
            <RefreshCw className="h-3 w-3" />
            <span>重试</span>
          </button>
        </div>
      )}

      {/* 销售目标 / 实际完成 / 实际完成率 三大主卡 */}
      {loading && !data && <div role="status" className={`py-10 text-center text-sm ${subTextCls}`}>正在读取业绩…</div>}
      {data && !loadError && <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className={`${cardCls} p-4`}>
          <div className="flex items-center justify-between text-xs">
            <span className={subTextCls}>销售目标</span>
            <Target className="h-4 w-4 text-[#2356D8]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums">
            ¥{(summary?.targetAmount ?? 0).toLocaleString('zh-CN', { minimumFractionDigits: 1 })}
            <span className={`ml-1 text-xs font-normal ${subTextCls}`}>万</span>
          </div>
          <div className={`mt-1 text-[11px] tabular-nums ${subTextCls}`}>
            活跃渠道 {summary?.activeChannelCount ?? 0} 家
          </div>
        </div>
        <div className={`${cardCls} p-4`}>
          <div className="flex items-center justify-between text-xs">
            <span className={subTextCls}>实际完成</span>
            <TrendingUp className="h-4 w-4 text-[#0F8A5F]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-[#2356D8]">
            ¥{(summary?.actualAmount ?? 0).toLocaleString('zh-CN', { minimumFractionDigits: 1 })}
            <span className={`ml-1 text-xs font-normal ${subTextCls}`}>万</span>
          </div>
          <div className={`mt-1 text-[11px] tabular-nums ${subTextCls}`}>
            累计成单 {summary?.dealCount ?? 0} 笔
          </div>
        </div>
        <div className={`${cardCls} p-4`}>
          <div className="flex items-center justify-between text-xs">
            <span className={subTextCls}>实际完成率</span>
            <Award className="h-4 w-4 text-[#D97706]" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span
              className={`text-2xl font-bold tabular-nums ${
                (summary?.completionPct || 0) >= 90
                  ? 'text-[#0F8A5F]'
                  : (summary?.completionPct || 0) >= 75
                  ? 'text-[#2356D8]'
                  : 'text-[#D97706]'
              }`}
            >
              {(summary?.completionPct ?? 0).toFixed(1)}%
            </span>
            <span className={`text-[11px] tabular-nums ${subTextCls}`}>
              差额 ¥{Math.max(0, (summary?.targetAmount || 0) - (summary?.actualAmount || 0)).toFixed(1)}万
            </span>
          </div>
          <div className={`mt-2 h-1.5 w-full overflow-hidden rounded-full ${trackBgCls}`}>
            <div
              className="h-full rounded-full bg-[#2356D8] transition-all duration-300"
              style={{ width: `${Math.min(100, summary?.completionPct || 0)}%` }}
            />
          </div>
        </div>
      </div>

      {/* 三栏综合视图 */}
      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        {/* 左栏：渠道 TOP10 + 产品线 TOP10 */}
        <div className="space-y-3.5 xl:col-span-4">
          <div className={`${cardCls} p-3.5`}>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <Building2 className="h-3.5 w-3.5 text-[#2356D8]" />
                渠道 TOP10
              </span>
              <button
                type="button"
                aria-label="查看渠道业绩明细"
                aria-haspopup="dialog"
                disabled={loading}
                onClick={() => setDetailKind('channels')}
                className={`inline-flex min-h-7 items-center gap-0.5 text-xs font-semibold hover:underline disabled:opacity-50 ${darkMode ? 'text-sky-300' : 'text-brand-500'}`}
              >
                <span>更多</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {(data?.top10Channels || []).length === 0 ? (
                <div className={`py-6 text-center text-xs ${subTextCls}`}>当前筛选条件下暂无渠道业绩</div>
              ) : (
                (data?.top10Channels || []).slice(0, 10).map((c, idx) => (
                  <div key={c.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold tabular-nums ${
                            idx < 3
                              ? darkMode ? 'bg-[#2356D8]/25 text-[#93B4FD]' : 'bg-[#EEF3FF] text-[#2356D8]'
                              : darkMode
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-[#F1F5F9] text-slate-500'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="truncate font-medium">{c.name}</span>
                        <span className={`shrink-0 text-[10px] ${subTextCls}`}>{c.region}</span>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">
                        ¥{c.amount.toFixed(1)}万
                      </span>
                    </div>
                    <div className={`h-1.5 w-full overflow-hidden rounded-full ${trackBgCls}`}>
                      <div
                        className="h-full rounded-full bg-[#2356D8]"
                        style={{ width: `${Math.round((c.amount / maxChannelAmt) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className={`${cardCls} p-3.5`}>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <Layers className="h-3.5 w-3.5 text-[#0F8A5F]" />
                产品线 TOP10
              </span>
              <button
                type="button"
                aria-label="查看产品线业绩明细"
                aria-haspopup="dialog"
                disabled={loading}
                onClick={() => setDetailKind('lines')}
                className={`inline-flex min-h-7 items-center gap-0.5 text-xs font-semibold hover:underline disabled:opacity-50 ${darkMode ? 'text-sky-300' : 'text-brand-500'}`}
              >
                <span>更多</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {(data?.top10ProductLines || []).length === 0 ? (
                <div className={`py-6 text-center text-xs ${subTextCls}`}>当前筛选条件下暂无产品线数据</div>
              ) : (
                (data?.top10ProductLines || []).slice(0, 10).map((l) => (
                  <div key={l.line} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <VendorLogo brand={l.brand} size="xs" />
                        <span className="truncate font-medium">{l.line}</span>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">
                        ¥{l.amount.toFixed(1)}万
                      </span>
                    </div>
                    <div className={`h-1.5 w-full overflow-hidden rounded-full ${trackBgCls}`}>
                      <div
                        className="h-full rounded-full bg-[#0F8A5F]"
                        style={{ width: `${Math.round((l.amount / maxLineAmt) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* 中栏：季度销售额 + 营销商机区间 + 渠道等级近三年对比 */}
        <div className="space-y-3.5 xl:col-span-4">
          <div className={`${cardCls} p-3.5`}>
            <div className="mb-1 flex items-center justify-between text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-[#2356D8]" />
                季度销售额对比
              </span>
              <span className={`text-[10.5px] font-normal ${subTextCls}`}>单位：万元</span>
            </div>
            <EChart option={quarterlyOption} height={175} />
          </div>

          <div className={`${cardCls} p-3.5`}>
            <div className="mb-1 flex items-center justify-between text-xs font-semibold">
              <span>营销商机金额区间分布</span>
              <span className={`text-[10.5px] font-normal ${subTextCls}`}>跟进中 / 已成交</span>
            </div>
            <EChart option={bucketOption} height={175} />
          </div>

          <div className={`${cardCls} p-3.5`}>
            <div className="mb-1 flex items-center justify-between text-xs font-semibold">
              <span>渠道等级近三年合作数量</span>
              <span className={`text-[10.5px] font-normal ${subTextCls}`}>2024 - 2026</span>
            </div>
            <EChart option={yearlyLevelOption} height={175} />
          </div>
        </div>

        {/* 右栏：区域业绩 + 团队业绩排名 + 个人业绩排名 */}
        <div className="space-y-3.5 xl:col-span-4">
          <div className={`${cardCls} p-3.5`}>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <MapPin className="h-3.5 w-3.5 text-[#0E7490]" />
                区域业绩
              </span>
              <button
                type="button"
                aria-label="查看区域业绩明细"
                aria-haspopup="dialog"
                disabled={loading}
                onClick={() => setDetailKind('regions')}
                className={`inline-flex min-h-7 items-center gap-0.5 text-xs font-semibold hover:underline disabled:opacity-50 ${darkMode ? 'text-sky-300' : 'text-brand-500'}`}
              >
                <span>更多</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
            {(data?.byRegion || []).length === 0 ? (
              <div className={`py-6 text-center text-xs ${subTextCls}`}>当前筛选条件下暂无区域业绩</div>
            ) : (
              <div className="grid grid-cols-2 gap-2 text-xs">
                {(data?.byRegion || []).map((r) => {
                  const selected = filters.region === r.region;
                  return (
                    <button
                      key={r.region}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => patchFilter('region', selected ? '全部' : r.region)}
                      className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${borderDivCls} ${
                        selected
                          ? darkMode
                            ? 'border-[#5280F5] bg-[#2356D8]/20'
                            : 'border-[#2356D8] bg-[#EEF3FF]/60'
                          : darkMode
                          ? 'hover:border-[#5280F5]/60'
                          : 'hover:border-[#93B4FD]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{r.region}</span>
                        <span className="text-[10.5px] font-semibold tabular-nums text-[#0F8A5F]">
                          {r.pct}%
                        </span>
                      </div>
                      <div className="mt-1 font-bold tabular-nums text-[#2356D8]">
                        ¥{r.amount.toFixed(1)}万
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className={`${cardCls} p-3.5`}>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <Users className="h-3.5 w-3.5 text-[#4338CA]" />
                团队业绩排名
              </span>
              <button
                type="button"
                aria-label="查看团队业绩明细"
                aria-haspopup="dialog"
                disabled={loading}
                onClick={() => setDetailKind('teams')}
                className={`inline-flex min-h-7 items-center gap-0.5 text-xs font-semibold hover:underline disabled:opacity-50 ${darkMode ? 'text-sky-300' : 'text-brand-500'}`}
              >
                <span>更多</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
            <div className={`divide-y ${borderDivCls} text-xs`}>
              {(data?.byTeam || []).length === 0 ? (
                <div className={`py-5 text-center text-xs ${subTextCls}`}>暂无团队业绩数据</div>
              ) : (
                (data?.byTeam || []).map((t, idx) => (
                  <div key={t.deptName} className="flex items-center justify-between py-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#2356D8]">#{idx + 1}</span>
                      <span className="font-semibold">{t.deptName}</span>
                      <span className={`text-[10.5px] ${subTextCls}`}>{t.leadName}</span>
                    </div>
                    <div className="text-right tabular-nums">
                      <span className="font-bold">¥{t.amount.toFixed(1)}万</span>
                      <span className="ml-2 text-[10.5px] font-semibold text-[#0F8A5F]">{t.pct}%</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className={`${cardCls} p-3.5`}>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <Award className="h-3.5 w-3.5 text-[#D97706]" />
                个人业绩排名
              </span>
              <button
                type="button"
                aria-label="查看个人业绩明细"
                aria-haspopup="dialog"
                disabled={loading}
                onClick={() => setDetailKind('persons')}
                className={`inline-flex min-h-7 items-center gap-0.5 text-xs font-semibold hover:underline disabled:opacity-50 ${darkMode ? 'text-sky-300' : 'text-brand-500'}`}
              >
                <span>更多</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
            <div className={`divide-y ${borderDivCls} text-xs`}>
              {(data?.byPerson || []).length === 0 ? (
                <div className={`py-5 text-center text-xs ${subTextCls}`}>暂无个人业绩数据</div>
              ) : (
                (data?.byPerson || []).slice(0, 6).map((p, idx) => (
                  <div key={p.userId} className="flex items-center justify-between py-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-400">{idx + 1}</span>
                      <span className="font-semibold">{p.userName}</span>
                      <span className={`text-[10.5px] ${subTextCls}`}>{p.deptName}</span>
                    </div>
                    <div className="text-right tabular-nums">
                      <span className="font-bold">¥{p.amount.toFixed(1)}万</span>
                      <span className="ml-2 text-[10.5px] font-semibold text-[#2356D8]">{p.pct}%</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
</>}
      {/* 明细展开抽屉 */}
      <Drawer
        open={detailKind !== null}
        onClose={() => setDetailKind(null)}
        title={
          detailKind === 'channels' ? '渠道业绩 TOP 10'
            : detailKind === 'lines' ? '产品线业绩 TOP 10'
            : detailKind === 'regions' ? '区域业绩明细'
            : detailKind === 'teams' ? '团队业绩排名' : '个人业绩排名'
        }
        widthClass="max-w-2xl"
      >
        <div role="region" aria-label="业绩明细" tabIndex={0} className="overflow-x-auto rounded-lg bg-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500">
          <table className="oa-table min-w-[540px] text-xs text-slate-700 [&_tr>:nth-child(2)]:sticky [&_tr>:nth-child(2)]:left-0 [&_tr>:nth-child(2)]:bg-white">
            <thead>
              <tr>
                <th className="py-2 pl-3 pr-2">#</th>
                <th className="px-2 py-2">名称</th>
                <th className="px-2 py-2">归属 / 维度</th>
                <th className="px-2 py-2 text-right">实际完成(万)</th>
                <th className="py-2 pl-2 pr-3 text-right">达成率 / 占比</th>
              </tr>
            </thead>
            <tbody>
              {detailKind && !detailRows[detailKind]?.length && (
                <tr><td colSpan={5} className="py-8 text-center text-slate-500">暂无匹配的业绩记录</td></tr>
              )}
              {detailKind === 'channels' && (data?.top10Channels || []).map((c, i) => (
                    <tr key={c.id} className="oa-row">
                      <td className="py-2 pl-3 pr-2 font-mono text-slate-400">{i + 1}</td>
                      <td className="px-2 py-2 font-semibold text-slate-900">{c.name}</td>
                      <td className="px-2 py-2">
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <StatusBadge value={c.level} />
                          <span>{c.region}</span>
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right font-semibold tabular-nums">¥{c.amount.toFixed(1)}万</td>
                      <td className="py-2 pl-2 pr-3 text-right font-semibold tabular-nums text-[#0F8A5F]">{c.completionPct}%</td>
                    </tr>
                  ))
                }
              {detailKind === 'lines' &&
                (data?.top10ProductLines || []).map((l, i) => (
                  <tr key={l.line} className="oa-row">
                    <td className="py-2 pl-3 pr-2 font-mono text-slate-400">{i + 1}</td>
                    <td className="px-2 py-2 font-semibold text-slate-900">{l.line}</td>
                    <td className="px-2 py-2"><VendorLogo brand={l.brand} size="xs" variant="pill" /></td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">¥{l.amount.toFixed(1)}万</td>
                    <td className="py-2 pl-2 pr-3 text-right font-semibold tabular-nums text-[#2356D8]">{l.sharePct}%</td>
                  </tr>
                ))}
              {detailKind === 'regions' &&
                (data?.byRegion || []).map((r, i) => (
                  <tr key={r.region} className="oa-row">
                    <td className="py-2 pl-3 pr-2 font-mono text-slate-400">{i + 1}</td>
                    <td className="px-2 py-2 font-semibold text-slate-900">{r.region}</td>
                    <td className="px-2 py-2 text-slate-500">渠道 {r.channelCount} 家</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">¥{r.amount.toFixed(1)}万</td>
                    <td className="py-2 pl-2 pr-3 text-right font-semibold tabular-nums text-[#0F8A5F]">{r.pct}%</td>
                  </tr>
                ))}
              {detailKind === 'teams' &&
                (data?.byTeam || []).map((t, i) => (
                  <tr key={t.deptName} className="oa-row">
                    <td className="py-2 pl-3 pr-2 font-mono text-slate-400">{i + 1}</td>
                    <td className="px-2 py-2 font-semibold text-slate-900">{t.deptName}</td>
                    <td className="px-2 py-2 text-slate-500">负责人 {t.leadName}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">¥{t.amount.toFixed(1)}万</td>
                    <td className="py-2 pl-2 pr-3 text-right font-semibold tabular-nums text-[#0F8A5F]">{t.pct}%</td>
                  </tr>
                ))}
              {detailKind === 'persons' &&
                (data?.byPerson || []).map((p, i) => (
                  <tr key={p.userId} className="oa-row">
                    <td className="py-2 pl-3 pr-2 font-mono text-slate-400">{i + 1}</td>
                    <td className="px-2 py-2 font-semibold text-slate-900">{p.userName}</td>
                    <td className="px-2 py-2 text-slate-500">{p.deptName} · {p.region}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">¥{p.amount.toFixed(1)}万</td>
                    <td className="py-2 pl-2 pr-3 text-right font-semibold tabular-nums text-[#2356D8]">{p.pct}%</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Drawer>
    </div>
  );
};
