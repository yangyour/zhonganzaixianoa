import React, { useMemo } from 'react';
import { Select } from 'antd';
import type { EChartsOption } from 'echarts';
import {
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownRight,
  Building2,
  Check,
  Download,
  Plus,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserPlus,
  Waves,
} from 'lucide-react';
import { EChart, OA_CHART_COLORS, vGradient } from '@/components/common/EChart';
import { FilterToolbar, SearchPillInput, SegmentedTabs } from '@/components/ui/StripeKit';
import type { ChannelOperationsBoardResult } from '@/services/api/assetChannel.api';

export interface OpsColumnGroups {
  basic: boolean;
  targets: boolean;
  workPlan: boolean;
}

interface ChannelOpsDashboardHeaderProps {
  board: ChannelOperationsBoardResult | null;
  year: number;
  onYearChange: (year: number) => void;
  period: 'YEAR' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
  onPeriodChange: (period: 'YEAR' | 'Q1' | 'Q2' | 'Q3' | 'Q4') => void;
  month: number | null;
  onMonthChange: (month: number | null) => void;
  pool: '基本盘' | '高价值';
  onPoolChange: (pool: '基本盘' | '高价值') => void;
  activeTierGroup: string;
  onTierGroupChange: (tierGroup: string) => void;
  columnGroups: OpsColumnGroups;
  onToggleColumnGroup: (key: keyof OpsColumnGroups) => void;
  keyword: string;
  onKeywordChange: (v: string) => void;
  selectedCount: number;
  hasSeaSelected?: boolean;
  canManage: boolean;
  canExport: boolean;
  onBatchUpdate?: () => void;
  onBatchAssign: () => void;
  onBatchHandover: () => void;
  onBatchSea?: () => void;
  onOpenDictConfig?: () => void;
  onExport: () => void;
  onCreate: () => void;
  onSwitchMode: (mode: 'archive' | 'operation') => void;
}

const QUARTER_MONTHS: Record<'Q1' | 'Q2' | 'Q3' | 'Q4', number[]> = {
  Q1: [1, 2, 3],
  Q2: [4, 5, 6],
  Q3: [7, 8, 9],
  Q4: [10, 11, 12],
};

function fmtWan(n: number | undefined): string {
  return Math.round(n || 0).toLocaleString('zh-CN');
}

export const ChannelOpsDashboardHeader: React.FC<ChannelOpsDashboardHeaderProps> = ({
  board,
  year,
  onYearChange,
  period,
  onPeriodChange,
  month,
  onMonthChange,
  pool,
  onPoolChange,
  activeTierGroup,
  onTierGroupChange,
  columnGroups,
  onToggleColumnGroup,
  keyword,
  onKeywordChange,
  selectedCount,
  hasSeaSelected = false,
  canManage,
  canExport,
  onBatchUpdate,
  onBatchAssign,
  onBatchHandover,
  onBatchSea,
  onOpenDictConfig,
  onExport,
  onCreate,
  onSwitchMode,
}) => {
  const trendOption = useMemo<EChartsOption>(() => {
    const pts = board?.trendPoints ?? [];
    return {
      tooltip: { trigger: 'axis', backgroundColor: '#fff', borderColor: '#DCE3EE', textStyle: { color: '#0F172A', fontSize: 11 } },
      grid: { left: 32, right: 32, top: 20, bottom: 22 },
      xAxis: {
        type: 'category',
        data: pts.map((p) => p.label),
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisLabel: { color: '#64748B', fontSize: 10 },
      },
      yAxis: [
        { type: 'value', splitLine: { lineStyle: { color: '#F1F5F9' } }, axisLabel: { color: '#94A3B8', fontSize: 10 } },
        { type: 'value', max: 140, splitLine: { show: false }, axisLabel: { color: '#94A3B8', fontSize: 10, formatter: '{value}%' } },
      ],
      series: [
        {
          name: '目标',
          type: 'bar',
          barWidth: 10,
          itemStyle: { color: '#DCE7FE', borderRadius: [3, 3, 0, 0] },
          data: pts.map((p) => p.target),
        },
        {
          name: '达成',
          type: 'bar',
          barWidth: 10,
          itemStyle: { color: vGradient('#3B6DF0', '#2356D8'), borderRadius: [3, 3, 0, 0] },
          data: pts.map((p) => p.actual),
        },
        {
          name: '达成率',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 5,
          lineStyle: { color: OA_CHART_COLORS.emerald, width: 2 },
          itemStyle: { color: OA_CHART_COLORS.emerald },
          data: pts.map((p) => p.rate),
        },
      ],
    };
  }, [board]);

  const highValueDonutOption = useMemo<EChartsOption>(() => {
    const share = board?.highValueSharePct ?? 0;
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {d}%', backgroundColor: '#fff', borderColor: '#DCE3EE', textStyle: { color: '#0F172A', fontSize: 11 } },
      series: [
        {
          type: 'pie',
          radius: ['62%', '84%'],
          center: ['50%', '50%'],
          label: { show: false },
          data: [
            { value: Math.max(0.1, share), name: '高价值目标', itemStyle: { color: '#2356D8' } },
            { value: Math.max(0.1, 100 - share), name: '其他渠道目标', itemStyle: { color: '#E2E8F0' } },
          ],
        },
      ],
    };
  }, [board]);

  const bucketDonutOption = useMemo<EChartsOption>(() => {
    const buckets = board?.attainmentBuckets ?? [];
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} 家', backgroundColor: '#fff', borderColor: '#DCE3EE', textStyle: { color: '#0F172A', fontSize: 11 } },
      series: [
        {
          type: 'pie',
          radius: ['58%', '82%'],
          center: ['50%', '50%'],
          label: { show: false },
          data: buckets.map((b) => ({
            value: b.count,
            name: b.label,
            itemStyle: { color: b.color },
          })),
        },
      ],
    };
  }, [board]);

  const revRate = board?.revenueRate ?? 0;
  const oppRate = board?.oppRate ?? 0;
  const newSignRate =
    board && board.newSignTarget > 0 ? Math.min(100, Math.round((board.newSignActual / board.newSignTarget) * 100)) : 0;

  return (
    <div className="space-y-3">
      {/* 顶层周期与分层池切换栏 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="channel-mode-view-switch"
            value="operation"
            onChange={(v) => onSwitchMode(v as 'archive' | 'operation')}
            options={[
              { value: 'archive', label: '渠道档案', icon: <Building2 className="h-3.5 w-3.5" /> },
              { value: 'operation', label: '渠道经营', icon: <TrendingUp className="h-3.5 w-3.5" /> },
            ]}
          />
          <span className="h-4 w-px bg-[#DCE3EE]" aria-hidden="true" />
          <Select
            size="small"
            aria-label="经营年度"
            value={year}
            onChange={onYearChange}
            className="w-[84px]"
            style={{ height: 30 }}
            options={[
              { value: 2026, label: '2026年' },
              { value: 2025, label: '2025年' },
              { value: 2024, label: '2024年' },
            ]}
          />
          <SegmentedTabs
            layoutId="channel-ops-period"
            value={period}
            onChange={(v) => {
              onPeriodChange(v as 'YEAR' | 'Q1' | 'Q2' | 'Q3' | 'Q4');
              onMonthChange(null);
            }}
            options={[
              { value: 'YEAR', label: '全年' },
              { value: 'Q1', label: 'Q1' },
              { value: 'Q2', label: 'Q2' },
              { value: 'Q3', label: 'Q3' },
              { value: 'Q4', label: 'Q4' },
            ]}
          />
          {period !== 'YEAR' && (
            <div className="flex items-center gap-1">
              {QUARTER_MONTHS[period].map((m) => {
                const active = month === m;
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onMonthChange(active ? null : m)}
                    className={`rounded-full px-2 min-h-8 py-1 text-[11px] font-medium tabular-nums transition ${
                      active
                        ? 'bg-[#2356D8] text-white'
                        : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E2E8F0]'
                    }`}
                  >
                    {m}月
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <SegmentedTabs
          layoutId="channel-ops-pool"
          value={pool}
          onChange={(v) => onPoolChange(v as '基本盘' | '高价值')}
          options={[
            { value: '基本盘', label: '基本盘' },
            { value: '高价值', label: '高价值' },
          ]}
        />
      </FilterToolbar>

      {/* 5 联商务蓝铂图表指标带（中屏 3 列 + 宽屏 5 列，杜绝 1280px 环图标签挤压） */}
      <div className="grid grid-cols-1 gap-3 px-3 sm:px-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 lg:px-6">
        {/* 1. 目标完成占比双进度条 */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-slate-800">{pool}目标达成</span>
            <span
              className={`inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
                (board?.revenueYoyPct ?? 0) >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
              }`}
            >
              {(board?.revenueYoyPct ?? 0) >= 0 ? (
                <ArrowUpRight className="h-3 w-3" />
              ) : (
                <ArrowDownRight className="h-3 w-3" />
              )}
              同比 {(board?.revenueYoyPct ?? 0) >= 0 ? '+' : ''}
              {board?.revenueYoyPct ?? 0}%
            </span>
          </div>
          <div className="mt-3 space-y-2.5 tabular-nums">
            <div>
              <div className="flex items-baseline justify-between text-[11.5px]">
                <span className="text-slate-500">业绩 ¥{fmtWan(board?.revenueActual)}/{fmtWan(board?.revenueTarget)}万</span>
                <span className="font-bold text-[#2356D8]">{revRate}%</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#EDF2F7]">
                <div className="h-full rounded-full bg-[#2356D8] transition-all duration-300" style={{ width: `${Math.min(100, revRate)}%` }} />
              </div>
            </div>
            <div>
              <div className="flex items-baseline justify-between text-[11.5px]">
                <span className="text-slate-500">
                  商机 ¥{fmtWan(board?.oppActual)}/{fmtWan(board?.oppTarget)}万
                  <span className={`ml-1 text-[10.5px] font-medium ${(board?.oppYoyPct ?? 0) >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}`}>
                    ({(board?.oppYoyPct ?? 0) >= 0 ? '+' : ''}{board?.oppYoyPct ?? 0}%)
                  </span>
                </span>
                <span className="font-bold text-[#0F8A5F]">{oppRate}%</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#EDF2F7]">
                <div className="h-full rounded-full bg-[#0F8A5F] transition-all duration-300" style={{ width: `${Math.min(100, oppRate)}%` }} />
              </div>
            </div>
          </div>
        </div>

        {/* 2. 季度/月度达成趋势柱线图 */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold text-slate-800">{period === 'YEAR' ? '季度达成趋势' : `${period} 月度趋势`}</span>
            <span className="text-[10.5px] text-slate-400">单位:万</span>
          </div>
          <div className="mt-1 h-[112px]">
            <EChart option={trendOption} height={112} />
          </div>
        </div>

        {/* 3. 高价值目标占比环图 */}
        <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="relative h-[96px] w-[96px] shrink-0">
            <EChart option={highValueDonutOption} height={96} />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center tabular-nums">
              <span className="text-[14px] font-bold text-slate-900">{board?.highValueSharePct ?? 0}%</span>
              <span className="text-[9.5px] text-slate-400">占比</span>
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-1.5 tabular-nums">
            <div className="text-[12px] font-semibold text-slate-800">高价值目标占比</div>
            <div className="text-[11px] text-slate-500">
              高价值 <strong className="text-[#2356D8]">¥{fmtWan(board?.highValueTarget)}万</strong>
            </div>
            <div className="text-[11px] text-slate-500">
              总目标 <strong className="text-slate-800">¥{fmtWan(board?.totalPoolTarget)}万</strong>
            </div>
          </div>
        </div>

        {/* 4. 达标家数分段环图 */}
        <div className="flex items-center gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="h-[96px] w-[88px] shrink-0">
            <EChart option={bucketDonutOption} height={96} />
          </div>
          <div className="min-w-0 flex-1 space-y-1 tabular-nums">
            <div className="text-[12px] font-semibold text-slate-800">达标家数分布</div>
            {(board?.attainmentBuckets ?? []).map((b) => (
              <div key={b.key} className="flex items-center justify-between text-[10.5px]">
                <span className="flex items-center gap-1 text-slate-600 truncate">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: b.color }} />
                  <span className="truncate">{b.label}</span>
                </span>
                <span className="font-semibold text-slate-900">{b.count}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 5. 新签目标卡 */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-slate-800">新签目标</span>
            <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
          </div>
          <div className="mt-2 tabular-nums">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[20px] font-bold text-slate-900">¥{fmtWan(board?.newSignActual)}</span>
              <span className="text-[11px] text-slate-400">/ {fmtWan(board?.newSignTarget)}万</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#EDF2F7]">
              <div className="h-full rounded-full bg-[#4338CA] transition-all duration-300" style={{ width: `${newSignRate}%` }} />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
              <span>新签伙伴 {board?.newSignPartnerCount ?? 0} 家</span>
              <span className="text-[#D97706]">待转化 {board?.pendingConvertCount ?? 0} 家</span>
            </div>
          </div>
        </div>
      </div>

      {/* 下半部：6 层自定义运营分层页签 + 单行控制条 */}
      <div className="mx-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:mx-4 lg:mx-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2">
          <div className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto py-0.5 md:flex-wrap">
            <button
              type="button"
              aria-pressed={activeTierGroup === '全部'}
              onClick={() => onTierGroupChange('全部')}
              className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-[12px] font-medium transition ${
                activeTierGroup === '全部'
                  ? 'bg-[#EEF3FF] font-semibold text-[#2356D8]'
                  : 'text-slate-600 hover:bg-[#F3F6FA]'
              }`}
            >
              全部分层
            </button>
            {(board?.tierGroupCounts ?? []).map((tg) => {
              const active = activeTierGroup === tg.name;
              return (
                <button
                  key={tg.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onTierGroupChange(tg.name)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 text-[12px] font-medium transition ${
                    active
                      ? 'bg-[#EEF3FF] font-semibold text-[#2356D8]'
                      : 'text-slate-600 hover:bg-[#F3F6FA]'
                  }`}
                >
                  <span>{tg.name}</span>
                  <span className={`tabular-nums text-[10.5px] ${active ? 'text-[#2356D8]' : 'text-slate-400'}`}>
                    {tg.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { key: 'basic', label: '基本信息' },
              { key: 'targets', label: '年季度目标' },
              { key: 'workPlan', label: '工作计划' },
            ] as const).map((g) => {
              const checked = columnGroups[g.key];
              const checkedCount =
                Number(columnGroups.basic) + Number(columnGroups.targets) + Number(columnGroups.workPlan);
              const isOnlyChecked = checked && checkedCount <= 1;
              return (
                <button
                  key={g.key}
                  type="button"
                  disabled={isOnlyChecked}
                  title={isOnlyChecked ? '至少保留一组展示列' : undefined}
                  aria-pressed={checked}
                  onClick={() => onToggleColumnGroup(g.key)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 min-h-8 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-65 ${
                    checked
                      ? 'border-[#C7D8FE] bg-[#EEF3FF] text-[#2356D8]'
                      : 'border-[#DCE3EE] bg-white text-slate-500 hover:border-slate-300'
                  }`}
                >
                  {checked && <Check className="h-3 w-3" />}
                  <span>{g.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <SearchPillInput
            value={keyword}
            onChange={onKeywordChange}
            placeholder="搜渠道名称 / 编码 / 接口人 / 工作计划"
            widthClass="w-full sm:w-64" className="w-full sm:w-auto"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {canManage && selectedCount > 0 && (
              <>
                {onBatchUpdate && (
                  <button
                    type="button"
                    onClick={onBatchUpdate}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#2356D8]" />
                    <span>改阶段/等级 ({selectedCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onBatchAssign}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  <UserPlus className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>分派</span>
                </button>
                <button
                  type="button"
                  onClick={onBatchHandover}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5 text-[#0E7490]" />
                  <span>交接</span>
                </button>
                {onBatchSea && (
                  <button
                    type="button"
                    onClick={onBatchSea}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <Waves className="h-3.5 w-3.5 text-[#D97706]" />
                    <span>{hasSeaSelected ? '公海认领' : '转公海'}</span>
                  </button>
                )}
              </>
            )}
            {canManage && onOpenDictConfig && (
              <button
                type="button"
                onClick={onOpenDictConfig}
                className="oa-btn-ghost h-8 px-2.5 text-xs"
              >
                <Settings2 className="h-3.5 w-3.5" />
                分类配置
              </button>
            )}
            <button
              type="button"
              disabled={!canExport}
              title={!canExport ? '当前账号暂无导出权限' : '导出当前运营台账 CSV'}
              onClick={onExport}
              className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              导出
            </button>
            {canManage && (
              <button type="button" onClick={onCreate} className="oa-btn-brand h-8 px-3 text-xs">
                <Plus className="h-3.5 w-3.5" />
                新增渠道
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
