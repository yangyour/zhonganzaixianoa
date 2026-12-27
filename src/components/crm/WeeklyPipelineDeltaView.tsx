import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DealTruthCoachPanel, DealTruthRiskBadges } from '@/components/crm/DealTruthCoachPanel';
import {
  getCurrentIsoWeekLabel,
  getProjectsTruthfulnessAudit,
  getWeeklyPipelineDelta,
  type DealTruthAuditItem,
  type WeeklyDeltaItem,
  type WeeklyPipelineDeltaResponse,
} from '@/services/api/salesUpgrade.api';
import type { ProjectRecord } from '@/types/oa';

export interface WeeklyPipelineDeltaViewProps {
  projects: ProjectRecord[];
  onOpenProject: (projectId: string) => void;
  onNotify?: (message: string, tone?: 'success' | 'warning' | 'info') => void;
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
  barColor: string;
  icon: (muted?: boolean) => React.ReactNode;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const SECTION_META: SectionMeta[] = [
  {
    key: 'slippedSignDates',
    label: '预签滑坡单',
    accentText: 'text-[#DC2626]',
    badgeBg: 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200/80',
    ringActive: 'border-[#DC2626] bg-rose-50/45 ring-1 ring-[#DC2626]/70',
    barColor: 'bg-[#DC2626]',
    icon: (muted) => (
      <CalendarClock className={`h-3.5 w-3.5 shrink-0 ${muted ? 'text-slate-300' : 'text-[#DC2626]'}`} />
    ),
  },
  {
    key: 'shrunkAmounts',
    label: '金额缩水单',
    accentText: 'text-[#D97706]',
    badgeBg: 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200/80',
    ringActive: 'border-[#D97706] bg-amber-50/45 ring-1 ring-[#D97706]/70',
    barColor: 'bg-[#D97706]',
    icon: (muted) => (
      <TrendingDown className={`h-3.5 w-3.5 shrink-0 ${muted ? 'text-slate-300' : 'text-[#D97706]'}`} />
    ),
  },
  {
    key: 'newProjects',
    label: '本周新立项',
    accentText: 'text-[#2356D8]',
    badgeBg: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]',
    ringActive: 'border-[#2356D8] bg-[#EEF3FF]/55 ring-1 ring-[#2356D8]/70',
    barColor: 'bg-[#2356D8]',
    icon: (muted) => (
      <PlusCircle className={`h-3.5 w-3.5 shrink-0 ${muted ? 'text-slate-300' : 'text-[#2356D8]'}`} />
    ),
  },
  {
    key: 'stageAdvanced',
    label: '阶段跃迁',
    accentText: 'text-[#0E7490]',
    badgeBg: 'bg-cyan-50 text-[#0E7490] ring-1 ring-cyan-200/80',
    ringActive: 'border-[#0E7490] bg-cyan-50/45 ring-1 ring-[#0E7490]/70',
    barColor: 'bg-[#0E7490]',
    icon: (muted) => (
      <TrendingUp className={`h-3.5 w-3.5 shrink-0 ${muted ? 'text-slate-300' : 'text-[#0E7490]'}`} />
    ),
  },
  {
    key: 'wonDeals',
    label: '赢单成交',
    accentText: 'text-[#0F8A5F]',
    badgeBg: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200/80',
    ringActive: 'border-[#0F8A5F] bg-emerald-50/45 ring-1 ring-[#0F8A5F]/70',
    barColor: 'bg-[#0F8A5F]',
    icon: (muted) => (
      <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${muted ? 'text-slate-300' : 'text-[#0F8A5F]'}`} />
    ),
  },
  {
    key: 'lostDeals',
    label: '丢单复盘',
    accentText: 'text-slate-700',
    badgeBg: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80',
    ringActive: 'border-slate-500 bg-slate-100/70 ring-1 ring-slate-500/70',
    barColor: 'bg-slate-500',
    icon: (muted) => (
      <XCircle className={`h-3.5 w-3.5 shrink-0 ${muted ? 'text-slate-300' : 'text-slate-500'}`} />
    ),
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
  onNotify,
}) => {
  const weekOptions = useMemo(() => buildRecentWeeks(), []);
  const [compareWeek, setCompareWeek] = useState(weekOptions[0].value);
  const [activeFilter, setActiveFilter] = useState<DeltaSectionKey>('all');
  const [delta, setDelta] = useState<WeeklyPipelineDeltaResponse | null>(null);
  const [truthMap, setTruthMap] = useState<Record<string, DealTruthAuditItem>>({});
  const [expandedCoachKey, setExpandedCoachKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void Promise.all([
      getWeeklyPipelineDelta(compareWeek, projects, controller.signal),
      getProjectsTruthfulnessAudit({ projects }, controller.signal),
    ])
      .then(([deltaRes, auditRes]) => {
        if (!controller.signal.aborted) {
          setDelta(deltaRes);
          setTruthMap(auditRes);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [compareWeek, projects, refreshNonce]);

  const riskyAuditCount = useMemo(
    () => Object.values(truthMap).filter((a) => a.signals.length > 0).length,
    [truthMap]
  );

  const handleCoachReviewed = (result: { projectId: string; dismissedSignalCode?: string }) => {
    if (!result.dismissedSignalCode) return;
    setTruthMap((prev) => {
      const cur = prev[result.projectId];
      if (!cur) return prev;
      const nextSignals = cur.signals.filter((s) => s.code !== result.dismissedSignalCode);
      const deduction = nextSignals.reduce((sum, s) => sum + (s.severity === 'high' ? 22 : 12), 0);
      return {
        ...prev,
        [result.projectId]: {
          ...cur,
          signals: nextSignals,
          truthScore: Math.max(28, Math.min(96, 94 - deduction)),
        },
      };
    });
  };

  const totalChangedCount = useMemo(() => {
    if (!delta) return 0;
    return SECTION_META.reduce((sum, meta) => sum + (delta[meta.key]?.length || 0), 0);
  }, [delta]);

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
            <span className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold text-[#DC2626] ring-1 ring-rose-200/80">
              <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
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
          <span className="whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-[#B45309] ring-1 ring-amber-200/80">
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
          <span className="rounded bg-cyan-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#0E7490] ring-1 ring-cyan-200/80">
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

  const isInitialLoading = loading && !delta;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 单行周期切换控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          <span className="shrink-0 font-semibold text-slate-800">复盘周期</span>
          <div className="inline-flex flex-wrap rounded-lg bg-[#F3F6FA] p-0.5">
            {weekOptions.map((opt) => {
              const active = compareWeek === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCompareWeek(opt.value)}
                  className={`h-7 whitespace-nowrap rounded-md px-2.5 text-[11px] font-semibold tabular-nums transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
                    active
                      ? 'bg-white text-[#2356D8] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {!isInitialLoading && (
            <span className="hidden text-[11px] tabular-nums text-slate-400 sm:inline">
              共 {totalChangedCount} 项变动
            </span>
          )}
          {!isInitialLoading && riskyAuditCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#BE123C] ring-1 ring-rose-200/80">
              <ShieldAlert className="h-3 w-3" />
              待核实 {riskyAuditCount} 笔
            </span>
          )}
          {activeFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="h-7 rounded-full bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#2356D8] transition hover:bg-[#E0E9FF] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30"
            >
              查看全部 6 类
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => setRefreshNonce((n) => n + 1)}
          className="oa-btn-ghost h-8 shrink-0 px-2.5 text-[11px] active:scale-[0.98] disabled:opacity-60"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin text-[#2356D8]' : ''}`} />
          刷新
        </button>
      </div>

      {/* 6 维变化统计筛选卡（零数据克制弱化，点击即时筛选高亮） */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {isInitialLoading
          ? SECTION_META.map((meta) => (
              <div
                key={meta.key}
                className="rounded-xl border border-[#E2E8F0] bg-white p-3"
                aria-busy="true"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="oa-skeleton h-3.5 w-20 rounded" />
                  <span className="oa-skeleton h-4 w-6 rounded-full" />
                </div>
                <span className="oa-skeleton mt-3 block h-6 w-24 rounded-md" />
              </div>
            ))
          : SECTION_META.map((meta) => {
              const rows = delta?.[meta.key] || [];
              const totalAmount = rows.reduce((sum, r) => sum + (r.expectedAmount || 0), 0);
              const isSelected = activeFilter === meta.key;
              const isZero = rows.length === 0;
              const isMuted = isZero && !isSelected;

              return (
                <button
                  key={meta.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setActiveFilter(isSelected ? 'all' : meta.key)}
                  className={`relative overflow-hidden rounded-xl border p-3 text-left transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
                    isSelected
                      ? meta.ringActive
                      : isZero
                      ? 'border-[#EDF2F7] bg-[#FAFBFD] hover:border-[#E2E8F0] hover:bg-white'
                      : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1] hover:bg-[#FAFBFD]'
                  }`}
                >
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-0 top-0 h-0.5 ${meta.barColor}`}
                    />
                  )}
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex min-w-0 items-center gap-1.5 truncate text-[11.5px] font-semibold ${
                        isMuted ? 'text-slate-400' : 'text-slate-700'
                      }`}
                    >
                      {meta.icon(isMuted)}
                      <span className="truncate">{meta.label}</span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums ${
                        isMuted ? 'bg-slate-100 text-slate-400' : meta.badgeBg
                      }`}
                    >
                      {rows.length}
                    </span>
                  </div>
                  <div
                    className={`mt-2 truncate text-lg font-bold tracking-tight tabular-nums ${
                      isMuted ? 'text-slate-300' : meta.accentText
                    }`}
                  >
                    {fmtWan(totalAmount)}
                  </div>
                </button>
              );
            })}
      </div>

      {/* 六大清单区（骨架屏 + 周次/筛选项平滑切换） */}
      {isInitialLoading ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-busy="true">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white ${
                idx === 0 ? 'lg:col-span-2' : ''
              }`}
            >
              <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-4 py-2.5">
                <span className="oa-skeleton h-4 w-28 rounded" />
                <span className="oa-skeleton h-4 w-16 rounded" />
              </div>
              <div className="divide-y divide-[#EDF2F7] px-4">
                {[0, 1, 2].map((row) => (
                  <div key={row} className="flex items-center justify-between gap-4 py-3">
                    <div className="flex-1 space-y-1.5">
                      <span className="oa-skeleton block h-4 w-2/5 rounded" />
                      <span className="oa-skeleton block h-3 w-3/5 rounded" />
                    </div>
                    <div className="space-y-1.5 text-right">
                      <span className="oa-skeleton ml-auto block h-4 w-16 rounded" />
                      <span className="oa-skeleton ml-auto block h-3.5 w-28 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${compareWeek}-${activeFilter}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: loading ? 0.6 : 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="grid grid-cols-1 gap-3 lg:grid-cols-2"
          >
            {visibleSections.map((meta) => {
              const rows = delta?.[meta.key] || [];
              const totalAmt = rows.reduce((sum, r) => sum + (r.expectedAmount || 0), 0);
              const isEmpty = rows.length === 0;
              const isFullWidth =
                activeFilter !== 'all' ||
                (!isEmpty && (meta.key === 'slippedSignDates' || meta.key === 'shrunkAmounts'));

              return (
                <div
                  key={meta.key}
                  className={`overflow-hidden rounded-xl border bg-white ${
                    isEmpty ? 'border-[#EDF2F7]' : 'border-[#E2E8F0]'
                  } ${isFullWidth ? 'lg:col-span-2' : ''}`}
                >
                  <div
                    className={`flex items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-2.5 text-xs ${
                      isEmpty ? 'bg-[#FAFBFD]' : 'bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {meta.icon(isEmpty)}
                      <span className={`truncate font-bold ${isEmpty ? 'text-slate-500' : 'text-slate-900'}`}>
                        {meta.label}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                          isEmpty ? 'bg-slate-100 text-slate-400' : meta.badgeBg
                        }`}
                      >
                        {rows.length} 笔
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-bold tabular-nums ${
                        isEmpty ? 'text-slate-300' : meta.accentText
                      }`}
                    >
                      {fmtWan(totalAmt)}
                    </span>
                  </div>

                  {isEmpty ? (
                    <div className="px-4 py-4 text-center text-[11.5px] text-slate-400">
                      本周期无{meta.label}记录
                    </div>
                  ) : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {rows.map((item) => {
                        const rowKey = `${meta.key}-${item.projectId}`;
                        const audit = truthMap[item.projectId];
                        const isCoachOpen = expandedCoachKey === rowKey;
                        const hasRisk = Boolean(audit && audit.signals.length > 0);
                        return (
                          <div key={rowKey}>
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => onOpenProject(item.projectId)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onOpenProject(item.projectId);
                                }
                              }}
                              className="group flex cursor-pointer flex-col gap-2 px-4 py-3 text-xs transition hover:bg-[#F7F9FC] focus-visible:bg-[#EEF3FF]/45 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <VendorLogo brand={item.brand} size="xs" />
                                  <span className="truncate font-semibold text-slate-900 transition-colors group-hover:text-[#2356D8]">
                                    {item.projectName}
                                  </span>
                                  {item.winStatus && <StatusBadge value={item.winStatus} />}
                                  <DealTruthRiskBadges audit={audit} maxBadges={2} />
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                                  <span className="truncate">{item.customerName}</span>
                                  <span className="font-mono text-[10.5px] tabular-nums text-slate-400">
                                    {item.projectCode}
                                  </span>
                                  <span className="shrink-0">{item.salesOwner}</span>
                                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                    {item.currentStage}
                                  </span>
                                </div>
                              </div>

                              <div className="flex shrink-0 flex-row items-center justify-between gap-2.5 sm:flex-col sm:items-end sm:gap-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold tabular-nums text-slate-900">
                                    {fmtWan(item.expectedAmount)}
                                  </span>
                                  {audit && (
                                    <button
                                      type="button"
                                      aria-expanded={isCoachOpen}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setExpandedCoachKey((cur) => (cur === rowKey ? null : rowKey));
                                      }}
                                      className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-semibold tabular-nums transition active:scale-[0.98] ${
                                        isCoachOpen
                                          ? 'bg-[#2356D8] text-white'
                                          : hasRisk
                                          ? 'bg-rose-50 text-[#BE123C] ring-1 ring-rose-200/80 hover:bg-rose-100'
                                          : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                                      }`}
                                    >
                                      <span>验真 {audit.truthScore}</span>
                                      <ChevronDown
                                        className={`h-3 w-3 transition-transform duration-150 ${
                                          isCoachOpen ? 'rotate-180' : ''
                                        }`}
                                      />
                                    </button>
                                  )}
                                </div>
                                {renderDeltaBadge(meta.key, item)}
                              </div>
                            </div>

                            <AnimatePresence initial={false}>
                              {isCoachOpen && (
                                <motion.div
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: 'auto', opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{ duration: 0.18, ease: EASE_OUT }}
                                  className="overflow-hidden border-t border-[#DBEAFE]"
                                >
                                  <DealTruthCoachPanel
                                    projectId={item.projectId}
                                    projectName={item.projectName}
                                    salesOwner={item.salesOwner}
                                    audit={audit ?? null}
                                    compact
                                    onReviewed={handleCoachReviewed}
                                    onNotify={onNotify}
                                  />
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
};
