import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  PlusCircle,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  getWeeklyPipelineDelta, getCurrentIsoWeekLabel,
  type WeeklyDeltaItem,
  type WeeklyPipelineDeltaResponse,
} from '@/services/api/salesUpgrade.api';
import type { ProjectRecord } from '@/types/oa';

export interface WeeklyPipelineDeltaViewProps {
  projects: ProjectRecord[];
  onOpenProject: (projectId: string) => void;
}

type DeltaSectionKey =
  | 'all'
  | 'slippedSignDates'
  | 'shrunkAmounts'
  | 'newProjects'
  | 'stageAdvanced'
  | 'wonDeals'
  | 'lostDeals';

interface SectionMeta {
  key: Exclude<DeltaSectionKey, 'all'>;
  label: string;
  accentText: string;
  badgeBg: string;
  ringActive: string;
  icon: React.ReactNode;
}

const SECTION_META: SectionMeta[] = [
  {
    key: 'slippedSignDates',
    label: '预签滑坡单',
    accentText: 'text-[#DC2626]',
    badgeBg: 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200',
    ringActive: 'border-[#DC2626] bg-rose-50/50 ring-1 ring-[#DC2626]',
    icon: <CalendarClock className="h-3.5 w-3.5 text-[#DC2626]" />,
  },
  {
    key: 'shrunkAmounts',
    label: '金额缩水单',
    accentText: 'text-[#D97706]',
    badgeBg: 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200',
    ringActive: 'border-[#D97706] bg-amber-50/50 ring-1 ring-[#D97706]',
    icon: <TrendingDown className="h-3.5 w-3.5 text-[#D97706]" />,
  },
  {
    key: 'newProjects',
    label: '本周新立项',
    accentText: 'text-[#2356D8]',
    badgeBg: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]',
    ringActive: 'border-[#2356D8] bg-[#EEF3FF]/60 ring-1 ring-[#2356D8]',
    icon: <PlusCircle className="h-3.5 w-3.5 text-[#2356D8]" />,
  },
  {
    key: 'stageAdvanced',
    label: '阶段跃迁',
    accentText: 'text-[#0E7490]',
    badgeBg: 'bg-cyan-50 text-[#0E7490] ring-1 ring-cyan-200',
    ringActive: 'border-[#0E7490] bg-cyan-50/50 ring-1 ring-[#0E7490]',
    icon: <TrendingUp className="h-3.5 w-3.5 text-[#0E7490]" />,
  },
  {
    key: 'wonDeals',
    label: '赢单成交',
    accentText: 'text-[#0F8A5F]',
    badgeBg: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200',
    ringActive: 'border-[#0F8A5F] bg-emerald-50/50 ring-1 ring-[#0F8A5F]',
    icon: <CheckCircle2 className="h-3.5 w-3.5 text-[#0F8A5F]" />,
  },
  {
    key: 'lostDeals',
    label: '丢单复盘',
    accentText: 'text-slate-700',
    badgeBg: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
    ringActive: 'border-slate-500 bg-slate-100/70 ring-1 ring-slate-500',
    icon: <XCircle className="h-3.5 w-3.5 text-slate-500" />,
  },
];

function buildRecentWeeks(): { value: string; label: string }[] {
  const labels = ['本周复盘', '上周复盘', '两周前'];
  return [0, 1, 2].map((offset) => {
    const code = getCurrentIsoWeekLabel(offset);
    return { value: code, label: `${labels[offset]} (${code})` };
  });
}

function fmtWan(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}¥${(Math.abs(amount) / 10000).toFixed(1)}万`;
}

export const WeeklyPipelineDeltaView: React.FC<WeeklyPipelineDeltaViewProps> = ({
  projects,
  onOpenProject,
}) => {
  const weekOptions = useMemo(() => buildRecentWeeks(), []);
  const [compareWeek, setCompareWeek] = useState(weekOptions[0].value);
  const [activeFilter, setActiveFilter] = useState<DeltaSectionKey>('all');
  const [delta, setDelta] = useState<WeeklyPipelineDeltaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void getWeeklyPipelineDelta(compareWeek, projects, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setDelta(res);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [compareWeek, projects, refreshNonce]);

  const visibleSections = useMemo(
    () =>
      activeFilter === 'all'
        ? SECTION_META
        : SECTION_META.filter((m) => m.key === activeFilter),
    [activeFilter]
  );

  const renderDeltaBadge = (sectionKey: Exclude<DeltaSectionKey, 'all'>, item: WeeklyDeltaItem) => {
    if (sectionKey === 'slippedSignDates') {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5 tabular-nums">
          <span className="text-[11px] text-slate-400 line-through">
            {item.previousSignDate || '—'}
          </span>
          <ArrowRight className="h-3 w-3 shrink-0 text-[#DC2626]" />
          <span className="font-semibold text-slate-900">{item.expectedSignDate || '—'}</span>
          {typeof item.slipDays === 'number' && item.slipDays > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-2 py-0.5 text-[10.5px] font-bold text-[#DC2626]">
              <AlertTriangle className="h-2.5 w-2.5" />
              推迟 {item.slipDays} 天
            </span>
          )}
        </div>
      );
    }

    if (sectionKey === 'shrunkAmounts') {
      const shrinkAmt =
        item.amountDelta !== undefined
          ? item.amountDelta
          : item.previousAmount !== undefined
          ? item.expectedAmount - item.previousAmount
          : 0;
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5 tabular-nums">
          <span className="text-[11px] text-slate-400 line-through">
            {fmtWan(item.previousAmount ?? item.expectedAmount)}
          </span>
          <ArrowRight className="h-3 w-3 shrink-0 text-[#D97706]" />
          <span className="font-semibold text-slate-900">{fmtWan(item.expectedAmount)}</span>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-[#B45309]">
            {fmtWan(shrinkAmt)}
          </span>
        </div>
      );
    }

    if (sectionKey === 'stageAdvanced') {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] text-slate-500">
            {item.previousStage || '上一阶段'}
          </span>
          <ArrowRight className="h-3 w-3 shrink-0 text-[#0E7490]" />
          <span className="rounded bg-cyan-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#0E7490] ring-1 ring-cyan-200">
            {item.currentStage}
          </span>
        </div>
      );
    }

    if (sectionKey === 'lostDeals') {
      return (
        <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
          {item.lossReason || '已标记丢单'}
        </span>
      );
    }

    return (
      <span className="text-[11px] tabular-nums text-slate-500">
        预签 {item.expectedSignDate || '—'}
      </span>
    );
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 顶行：周期选择 + 六大复盘指标带 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-800">复盘周期</span>
          <div className="inline-flex rounded-lg bg-[#F3F6FA] p-0.5">
            {weekOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setCompareWeek(opt.value)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold tabular-nums transition ${
                  compareWeek === opt.value
                    ? 'bg-white text-[#2356D8] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {activeFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#2356D8] hover:bg-[#E0E9FF]"
            >
              查看全部 6 类
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setRefreshNonce((n) => n + 1)}
          className="oa-btn-ghost h-7 px-2.5 text-[11px]"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin text-[#2356D8]' : ''}`} />
          刷新
        </button>
      </div>

      {/* 6 维变化 KPI 切换带 */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {SECTION_META.map((meta) => {
          const rows = delta?.[meta.key] || [];
          const totalAmount = rows.reduce((sum, r) => sum + (r.expectedAmount || 0), 0);
          const isSelected = activeFilter === meta.key;
          return (
            <button
              key={meta.key}
              type="button"
              onClick={() => setActiveFilter(isSelected ? 'all' : meta.key)}
              className={`rounded-xl border p-3 text-left transition ${
                isSelected
                  ? meta.ringActive
                  : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1] hover:bg-[#FAFBFD]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-700">
                  {meta.icon}
                  {meta.label}
                </span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums ${meta.badgeBg}`}>
                  {rows.length}
                </span>
              </div>
              <div className={`mt-2 text-lg font-bold tracking-tight tabular-nums ${meta.accentText}`}>
                {fmtWan(totalAmount)}
              </div>
            </button>
          );
        })}
      </div>

      {/* 六大清单区（单层白卡 + 细分割线，点击行直开项目抽屉） */}
      {loading && !delta ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white py-12 text-center text-xs text-slate-400">
          正在汇总本周商机变化...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visibleSections.map((meta) => {
            const rows = delta?.[meta.key] || [];
            const totalAmt = rows.reduce((sum, r) => sum + (r.expectedAmount || 0), 0);
            const isFullWidth =
              activeFilter !== 'all' || meta.key === 'slippedSignDates' || meta.key === 'shrunkAmounts';
            return (
              <div
                key={meta.key}
                className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white ${
                  isFullWidth ? 'lg:col-span-2' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC] px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    {meta.icon}
                    <span className="font-bold text-slate-900">{meta.label}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${meta.badgeBg}`}>
                      {rows.length} 笔
                    </span>
                  </div>
                  <span className={`font-bold tabular-nums ${meta.accentText}`}>
                    {fmtWan(totalAmt)}
                  </span>
                </div>

                {rows.length === 0 ? (
                  <div className="px-4 py-7 text-center text-xs text-slate-400">
                    本周期无{meta.label}记录
                  </div>
                ) : (
                  <div className="divide-y divide-[#EDF2F7]">
                    {rows.map((item) => (
                      <div
                        key={`${meta.key}-${item.projectId}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenProject(item.projectId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenProject(item.projectId);
                          }
                        }}
                        className="flex cursor-pointer flex-col gap-2 px-4 py-3 text-xs transition hover:bg-[#F7F9FC] sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <VendorLogo brand={item.brand} size="xs" />
                            <span className="truncate font-semibold text-slate-900 hover:text-[#2356D8]">
                              {item.projectName}
                            </span>
                            {item.winStatus && <StatusBadge value={item.winStatus} />}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                            <span>{item.customerName}</span>
                            <span className="font-mono text-[10.5px] text-slate-400">
                              {item.projectCode}
                            </span>
                            <span>{item.salesOwner}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                              {item.currentStage}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-1">
                          <div className="font-bold tabular-nums text-slate-900">
                            {fmtWan(item.expectedAmount)}
                          </div>
                          {renderDeltaBadge(meta.key, item)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
