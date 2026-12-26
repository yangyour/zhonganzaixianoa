import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Plus,
  X,
} from 'lucide-react';
import { AvatarChip } from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';
import type { DailyReportRow } from '@/mock/businessData';

export interface MatrixDay {
  day: number;
  dateStr: string;
  weekday: number;
  weekdayLabel: string;
  isWeekend: boolean;
  isFuture: boolean;
  isToday: boolean;
}

export interface MatrixMember {
  id: string;
  name: string;
  title?: string;
  dept: string;
}

export interface MatrixDeptGroup {
  deptName: string;
  members: MatrixMember[];
  reviewedCount: number;
  unreviewedCount: number;
  totalCount: number;
}

export type MatrixSpotlight = 'all' | 'unreviewed' | 'reviewed' | 'missing';

type CellState = 'unreviewed' | 'reviewed' | 'missing' | 'offday';

interface HoverTipData {
  kind: 'cell' | 'day';
  owner?: string;
  dept?: string;
  day: number;
  dateStr: string;
  weekdayLabel: string;
  state?: CellState;
  items: DailyReportRow[];
  isWeekend: boolean;
  isFuture: boolean;
  isToday: boolean;
  isSelf?: boolean;
  rect: DOMRect;
}

export interface TeamReportMatrixProps {
  month: string;
  days: MatrixDay[];
  groups: MatrixDeptGroup[];
  reports: DailyReportRow[];
  currentUserName?: string;
  selectedCell: { owner: string; day: number } | null;
  selectedDay: number | null;
  spotlight: MatrixSpotlight;
  onSpotlightChange: (next: MatrixSpotlight) => void;
  onSelectCell: (cell: { owner: string; day: number } | null) => void;
  onSelectDay: (day: number | null) => void;
  onQuickFill: (day: number) => void;
}

const WORK_TYPE_BADGE: Record<string, string> = {
  客户拜访: 'bg-[#EEF3FF] text-[#1D46B8]',
  方案交流: 'bg-indigo-50 text-[#3730A3]',
  商务谈判: 'bg-amber-50 text-[#B45309]',
  项目交付: 'bg-emerald-50 text-[#0F8A5F]',
  客户经营: 'bg-cyan-50 text-[#0E7490]',
  内部协同: 'bg-slate-100 text-slate-600',
};

function formatShortMonthDay(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}月${Number(parts[2])}日`;
}

const FloatingTooltip: React.FC<{ tip: HoverTipData }> = ({ tip }) => {
  const width = 276;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const centerX = tip.rect.left + tip.rect.width / 2;
  const left = Math.max(12, Math.min(vw - width - 12, centerX - width / 2));
  const placeBelow = tip.rect.top < 176;
  const top = placeBelow ? tip.rect.bottom + 8 : tip.rect.top - 8;

  const unreviewedCount = tip.items.filter((r) => !r.reviewed).length;
  const reviewedCount = tip.items.length - unreviewedCount;

  const statusBadge =
    tip.items.length > 0
      ? unreviewedCount > 0
        ? { label: `${unreviewedCount} 待批`, cls: 'bg-rose-50 text-[#DC2626] ring-rose-200/90' }
        : { label: '已批复', cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/90' }
      : tip.isFuture
      ? { label: '未到日期', cls: 'bg-slate-100 text-slate-500 ring-slate-200/80' }
      : tip.isWeekend
      ? { label: '非工作日', cls: 'bg-slate-100 text-slate-500 ring-slate-200/80' }
      : { label: '未填报', cls: 'bg-slate-100 text-slate-600 ring-slate-200/80' };

  return createPortal(
    <motion.div
      initial={{ opacity: 0, y: placeBelow ? -4 : 4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: placeBelow ? -3 : 3, scale: 0.98 }}
      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
      style={{
        position: 'fixed',
        left,
        top,
        width,
        transform: placeBelow ? 'none' : 'translateY(-100%)',
        zIndex: 90,
      }}
      className="pointer-events-none rounded-xl border border-[#DCE3EE] bg-white/95 p-3 shadow-[0_14px_34px_rgba(15,23,42,0.13)] backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {tip.kind === 'cell' && tip.owner ? (
            <AvatarChip name={tip.owner} size="sm" />
          ) : (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EEF3FF] text-[#2356D8]">
              <CalendarDays className="h-3.5 w-3.5" />
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-slate-900">
                {tip.kind === 'cell' ? tip.owner : `${formatShortMonthDay(tip.dateStr)} 团队汇总`}
              </span>
              {tip.isToday && (
                <span className="rounded bg-[#EEF3FF] px-1 py-0.5 text-[9.5px] font-semibold text-[#2356D8]">
                  今日
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-slate-400">
              {formatShortMonthDay(tip.dateStr)} · 周{tip.weekdayLabel}
              {tip.kind === 'day' && tip.items.length > 0
                ? ` · 共 ${tip.items.length} 条（已批 ${reviewedCount}）`
                : ''}
            </div>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${statusBadge.cls}`}
        >
          {statusBadge.label}
        </span>
      </div>

      {tip.items.length > 0 ? (
        <div className="mt-2.5 space-y-1.5 border-t border-[#EDF2F7] pt-2">
          {tip.items.slice(0, 3).map((row) => (
            <div key={row.id} className="flex items-start gap-2 text-[11px]">
              <span
                className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                  row.reviewed ? 'bg-[#0F8A5F]' : 'bg-[#E11D48]'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  {tip.kind === 'day' && (
                    <span className="shrink-0 font-semibold text-slate-700">{row.owner}</span>
                  )}
                  <span className="truncate font-semibold text-slate-900">{row.customerShort}</span>
                  <span
                    className={`shrink-0 rounded px-1 py-0.5 text-[9.5px] font-medium ${
                      WORK_TYPE_BADGE[row.workType] || WORK_TYPE_BADGE['内部协同']
                    }`}
                  >
                    {row.workType}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[10.5px] text-slate-500">{row.result || row.plan}</div>
              </div>
            </div>
          ))}
          {tip.items.length > 3 && (
            <div className="pl-3.5 text-[10.5px] font-medium text-slate-400">
              另有 {tip.items.length - 3} 条记录…
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2 border-t border-[#EDF2F7] pt-2 text-[11px] text-slate-400">
          {tip.kind === 'day'
            ? '当日暂无团队日报'
            : tip.isSelf && !tip.isFuture
            ? '点击即可补填当日工作日报'
            : tip.isFuture
            ? '尚未到填报日期'
            : tip.isWeekend
            ? '非工作日，无填报要求'
            : '当日暂无日报记录'}
        </div>
      )}
    </motion.div>,
    document.body
  );
};

export const TeamReportMatrix: React.FC<TeamReportMatrixProps> = ({
  month,
  days,
  groups,
  reports,
  currentUserName,
  selectedCell,
  selectedDay,
  spotlight,
  onSpotlightChange,
  onSelectCell,
  onSelectDay,
  onQuickFill,
}) => {
  const { isMobile, isTouch, width } = useViewport();
  const isXlDesktop = width >= 1280;
  const isMedium = !isMobile && !isXlDesktop;
  const viewportTier = isMobile ? 'mobile' : isXlDesktop ? 'xl' : 'medium';
  const [rangeMode, setRangeMode] = useState<'thisWeek' | 'lastWeek' | 'recent14' | 'month'>(() =>
    isMobile ? 'thisWeek' : isXlDesktop ? 'month' : 'recent14'
  );
  const prevTierRef = useRef(viewportTier);
  useEffect(() => {
    if (prevTierRef.current !== viewportTier) {
      prevTierRef.current = viewportTier;
      setRangeMode(
        viewportTier === 'mobile' ? 'thisWeek' : viewportTier === 'xl' ? 'month' : 'recent14'
      );
    }
  }, [viewportTier]);
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [tip, setTip] = useState<HoverTipData | null>(null);
  const matrixScrollRef = useRef<HTMLDivElement | null>(null);

  // Close floating tooltip on any page scroll so it never detaches visually
  useEffect(() => {
    const clearTip = () => setTip(null);
    window.addEventListener('scroll', clearTip, true);
    return () => window.removeEventListener('scroll', clearTip, true);
  }, []);

  // Pre-index all reports in O(n) for zero-jank cell lookups
  const { byOwnerDay, byDay, byMember, totalReviewed, totalUnreviewed } = useMemo(() => {
    const ownerDayMap = new Map<string, DailyReportRow[]>();
    const dayMap = new Map<number, DailyReportRow[]>();
    const memberMap = new Map<string, { total: number; reviewed: number; unreviewed: number }>();
    let reviewed = 0;
    let unreviewed = 0;

    for (const r of reports) {
      const key = `${r.owner}::${r.day}`;
      const list = ownerDayMap.get(key);
      if (list) list.push(r);
      else ownerDayMap.set(key, [r]);

      const dList = dayMap.get(r.day);
      if (dList) dList.push(r);
      else dayMap.set(r.day, [r]);

      const ms = memberMap.get(r.owner) || { total: 0, reviewed: 0, unreviewed: 0 };
      ms.total += 1;
      if (r.reviewed) {
        ms.reviewed += 1;
        reviewed += 1;
      } else {
        ms.unreviewed += 1;
        unreviewed += 1;
      }
      memberMap.set(r.owner, ms);
    }

    return {
      byOwnerDay: ownerDayMap,
      byDay: dayMap,
      byMember: memberMap,
      totalReviewed: reviewed,
      totalUnreviewed: unreviewed,
    };
  }, [reports]);

  // Compute displayed days for "本周" / "上周" / "近14天" / "全月"
  const visibleDays = useMemo(() => {
    if (rangeMode === 'month' || days.length <= 7) return days;
    const todayIdx = days.findIndex((d) => d.isToday);
    let anchorIdx = todayIdx >= 0 ? todayIdx : days.length - 1;
    if (todayIdx < 0 && reports.length > 0) {
      const latestReportDay = Math.max(...reports.map((r) => r.day));
      const repIdx = days.findIndex((d) => d.day === latestReportDay);
      if (repIdx >= 0) anchorIdx = repIdx;
    }

    if (rangeMode === 'thisWeek' || rangeMode === 'lastWeek') {
      const anchorWeekday = days[anchorIdx]?.weekday ?? 1;
      const monOffset = anchorWeekday === 0 ? 6 : anchorWeekday - 1;
      let startIdx = anchorIdx - monOffset + (rangeMode === 'lastWeek' ? -7 : 0);
      startIdx = Math.max(0, Math.min(days.length - 7, startIdx));
      return days.slice(startIdx, startIdx + 7);
    }

    if (days.length <= 14) return days;
    const endIdx = Math.min(days.length - 1, anchorIdx + (todayIdx < 0 ? 1 : 0));
    const startIdx = Math.max(0, endIdx - 13);
    const sliceEnd = Math.min(days.length, startIdx + 14);
    return days.slice(sliceEnd - 14, sliceEnd);
  }, [days, rangeMode, reports]);

  const maxDayVolume = useMemo(() => {
    let max = 1;
    for (const d of visibleDays) {
      const count = byDay.get(d.day)?.length || 0;
      if (count > max) max = count;
    }
    return max;
  }, [byDay, visibleDays]);

  const totalMembers = useMemo(
    () => groups.reduce((acc, g) => acc + g.members.length, 0),
    [groups]
  );

  const allCollapsed = useMemo(
    () => groups.length > 0 && groups.every((g) => Boolean(collapsedDepts[g.deptName])),
    [collapsedDepts, groups]
  );

  const toggleAllDepts = useCallback(() => {
    if (allCollapsed) {
      setCollapsedDepts({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of groups) next[g.deptName] = true;
      setCollapsedDepts(next);
    }
  }, [allCollapsed, groups]);

  const toggleSpotlight = (target: Exclude<MatrixSpotlight, 'all'>) => {
    onSpotlightChange(spotlight === target ? 'all' : target);
  };

  const isWeekSlice = rangeMode === 'thisWeek' || rangeMode === 'lastWeek';
  const dayMinWidth = isMobile
    ? isWeekSlice
      ? '34px'
      : '32px'
    : isMedium
    ? isWeekSlice
      ? '44px'
      : rangeMode === 'recent14'
      ? '28px'
      : '26px'
    : rangeMode === 'recent14' || isWeekSlice
    ? '38px'
    : '23px';
  const gridTemplate = isMobile
    ? `92px repeat(${visibleDays.length}, minmax(${dayMinWidth}, 1fr))`
    : isMedium
    ? `136px repeat(${visibleDays.length}, minmax(${dayMinWidth}, 1fr)) 98px`
    : `172px repeat(${visibleDays.length}, minmax(${dayMinWidth}, 1fr)) 104px`;
  const tileBoxCls = isMobile
    ? isWeekSlice
      ? 'h-[28px] w-[28px]'
      : 'h-[24px] w-[24px]'
    : isMedium
    ? rangeMode === 'recent14'
      ? 'h-[24px] w-[24px]'
      : isWeekSlice
      ? 'h-[26px] w-[30px]'
      : 'h-[20px] w-[20px]'
    : rangeMode === 'recent14' || isWeekSlice
    ? 'h-[26px] w-[28px]'
    : 'h-[20px] w-[20px]';
  const rangeOptions = isMobile
    ? ([
        { value: 'thisWeek', label: '本周' },
        { value: 'lastWeek', label: '上周' },
        { value: 'month', label: '全月' },
      ] as const)
    : isMedium
    ? ([
        { value: 'thisWeek', label: '本周' },
        { value: 'recent14', label: '近14天' },
        { value: 'month', label: '全月' },
      ] as const)
    : ([
        { value: 'month', label: '全月' },
        { value: 'recent14', label: '近14天' },
      ] as const);

  // 切至全月/近14天或切月时自动滚至最近有日报的活跃日期，并按日期列边缘精确对齐，避免左列裁切半列
  useEffect(() => {
    const el = matrixScrollRef.current;
    if (!el || isWeekSlice) return;
    const targetDay =
      selectedCell?.day ??
      selectedDay ??
      (days.find((d) => d.isToday)?.day ??
        (reports.length > 0 ? Math.max(...reports.map((r) => r.day)) : days.length));
    const idx = visibleDays.findIndex((d) => d.day === targetDay);
    if (idx < 0) return;
    window.requestAnimationFrame(() => {
      const box = matrixScrollRef.current;
      if (!box) return;
      const maxScroll = box.scrollWidth - box.clientWidth;
      if (maxScroll <= 0) return;
      const dayBtns = Array.from(box.querySelectorAll<HTMLElement>('[data-day-col]'));
      const targetBtn = dayBtns[idx];
      if (!targetBtn) {
        box.scrollLeft = maxScroll;
        return;
      }
      const stickyLeftW = box.querySelector<HTMLElement>('[data-sticky-left]')?.offsetWidth ?? 0;
      const stickyRightW = box.querySelector<HTMLElement>('[data-sticky-right]')?.offsetWidth ?? 0;
      const availW = Math.max(80, box.clientWidth - stickyLeftW - stickyRightW);
      const targetRight = targetBtn.offsetLeft + targetBtn.offsetWidth;
      let snapBtn = dayBtns[0];
      for (let i = 0; i <= idx; i += 1) {
        if (targetRight - dayBtns[i].offsetLeft <= availW + 2) {
          snapBtn = dayBtns[i];
          break;
        }
      }
      const desired = Math.max(0, snapBtn.offsetLeft - stickyLeftW);
      box.scrollLeft = Math.min(maxScroll, desired);
    });
  }, [rangeMode, month, isWeekSlice, visibleDays.length]);

  const getCellInfo = (owner: string, dayObj: MatrixDay) => {
    const items = byOwnerDay.get(`${owner}::${dayObj.day}`) || [];
    if (items.length > 0) {
      const hasUnreviewed = items.some((r) => !r.reviewed);
      return {
        items,
        count: items.length,
        state: (hasUnreviewed ? 'unreviewed' : 'reviewed') as CellState,
      };
    }
    if (dayObj.isWeekend || dayObj.isFuture) {
      return { items, count: 0, state: 'offday' as CellState };
    }
    return { items, count: 0, state: 'missing' as CellState };
  };

  const getDeptDayInfo = (memberNames: string[], dayObj: MatrixDay) => {
    const items: DailyReportRow[] = [];
    for (const name of memberNames) {
      const list = byOwnerDay.get(`${name}::${dayObj.day}`);
      if (list) items.push(...list);
    }
    if (items.length > 0) {
      const hasUnreviewed = items.some((r) => !r.reviewed);
      return {
        items,
        count: items.length,
        state: (hasUnreviewed ? 'unreviewed' : 'reviewed') as CellState,
      };
    }
    if (dayObj.isWeekend || dayObj.isFuture) {
      return { items, count: 0, state: 'offday' as CellState };
    }
    return { items, count: 0, state: 'missing' as CellState };
  };

  const activeSelectionChip = selectedCell
    ? `${selectedCell.owner} · ${Number(month.split('-')[1])}月${selectedCell.day}日`
    : selectedDay !== null
    ? `${Number(month.split('-')[1])}月${selectedDay}日 全员`
    : null;

  return (
    <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
      {/* 卡片顶栏：标题 + 交互式状态图例 + 视图聚焦切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70">
            <CalendarDays className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-[13.5px] font-semibold text-slate-900">团队日报月历</h2>
          <span className="hidden rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70 sm:inline-flex">
            {month}
          </span>
          {activeSelectionChip && (
            <button
              type="button"
              onClick={() => {
                onSelectCell(null);
                onSelectDay(null);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-[#2356D8] px-2.5 py-0.5 text-[11px] font-medium text-white shadow-sm transition hover:bg-[#1B44B0]"
            >
              <span>{activeSelectionChip}</span>
              <X className="h-3 w-3 opacity-80" />
            </button>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          {/* 可点击聚焦的状态图例 */}
          <div className="no-scrollbar flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto text-[11px] sm:flex-wrap">
            <button
              type="button"
              onClick={() => toggleSpotlight('unreviewed')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 font-medium transition sm:px-2.5 ${
                spotlight === 'unreviewed'
                  ? 'bg-rose-50 text-[#BE123C] ring-1 ring-inset ring-rose-300'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#E11D48]" />
              <span>待批复</span>
              <span className="font-semibold tabular-nums text-[#DC2626]">{totalUnreviewed}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleSpotlight('reviewed')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 font-medium transition sm:px-2.5 ${
                spotlight === 'reviewed'
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-300'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#0F8A5F]" />
              <span>已批复</span>
              <span className="font-semibold tabular-nums text-[#0F8A5F]">{totalReviewed}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleSpotlight('missing')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 font-medium transition sm:px-2.5 ${
                spotlight === 'missing'
                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD]'
                  : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
              <span>未填</span>
            </button>

            <span className="hidden items-center gap-1.5 px-2 py-1 text-slate-400 sm:inline-flex">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#E8EDF5] ring-1 ring-inset ring-[#CBD5E1]" />
              <span>休</span>
            </span>
          </div>

          <span className="hidden h-4 w-px bg-[#E2E8F0] sm:inline-block" aria-hidden="true" />

          <div className="flex items-center gap-1.5">
            {/* 本周 / 上周 / 近14天 / 全月 切片切换 */}
            <div className="inline-flex items-center rounded-lg bg-[#EEF2F7] p-0.5 text-[11px]">
              {rangeOptions.map((opt) => {
                const active = rangeMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setRangeMode(opt.value)}
                    className={`relative min-h-[28px] whitespace-nowrap rounded-[6px] px-2.5 py-1 transition sm:min-h-0 ${
                      active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="team-matrix-range"
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                        className="absolute inset-0 rounded-[6px] bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 展开/收起全部部门 */}
            {groups.length > 1 && (
              <button
                type="button"
                onClick={toggleAllDepts}
                title={allCollapsed ? '展开全部部门' : '收起全部部门'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3EE] bg-white text-slate-500 transition hover:border-[#BAC6D8] hover:bg-[#F8FAFC] hover:text-slate-800 sm:h-7 sm:w-7"
              >
                {allCollapsed ? (
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 矩阵主体 */}
      <div className="relative">
      <div
        ref={matrixScrollRef}
        className="overflow-x-auto"
        onScroll={() => setTip(null)}
        onMouseLeave={() => {
          setHoveredRow(null);
          setHoveredDay(null);
          setTip(null);
        }}
      >
        <div className="min-w-fit w-full">
          {/* 顶部日期轴 + 每日提交量微柱 */}
          <div
            className="grid border-b border-[#E2E8F0] bg-[#F8FAFC]"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            {/* 左固定列头 */}
            <div
              data-sticky-left="true"
              className="sticky left-0 z-20 flex items-end justify-between border-r border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[4px_0_10px_-4px_rgba(15,23,42,0.08)] sm:px-3.5"
            >
              <span className="text-[11px] font-semibold text-slate-500">成员</span>
              <span className="text-[10.5px] font-medium tabular-nums text-slate-400">
                {totalMembers} 人
              </span>
            </div>

            {/* 1~31 日列头 */}
            {visibleDays.map((d, idx) => {
              const dayItems = byDay.get(d.day) || [];
              const dayUnreviewed = dayItems.filter((r) => !r.reviewed).length;
              const dayReviewed = dayItems.length - dayUnreviewed;
              const barTotalH =
                dayItems.length > 0 ? Math.max(5, Math.round((dayItems.length / maxDayVolume) * 16)) : 0;
              const unrevH =
                dayItems.length > 0 ? Math.round((dayUnreviewed / dayItems.length) * barTotalH) : 0;
              const revH = Math.max(0, barTotalH - unrevH);

              const isWeekStart = d.weekday === 1 && idx > 0;
              const isColHovered = hoveredDay === d.day;
              const isColSelected = selectedDay === d.day;

              return (
                <button
                  key={d.day}
                  data-day-col={d.day}
                  type="button"
                  onClick={() => {
                    onSelectCell(null);
                    onSelectDay(isColSelected ? null : d.day);
                  }}
                  onMouseEnter={(e) => {
                    if (isTouch || isMobile) return;
                    setHoveredDay(d.day);
                    setHoveredRow(null);
                    setTip({
                      kind: 'day',
                      day: d.day,
                      dateStr: d.dateStr,
                      weekdayLabel: d.weekdayLabel,
                      items: dayItems,
                      isWeekend: d.isWeekend,
                      isFuture: d.isFuture,
                      isToday: d.isToday,
                      rect: e.currentTarget.getBoundingClientRect(),
                    });
                  }}
                  onMouseLeave={() => setTip(null)}
                  className={`group flex flex-col items-center justify-end gap-1 pb-2 pt-2 transition-colors ${
                    isWeekStart ? 'border-l border-[#E2E8F0]' : ''
                  } ${
                    isColSelected
                      ? 'bg-[#EEF3FF]'
                      : isColHovered
                      ? 'bg-[#EEF3FF]/70'
                      : d.isToday
                      ? 'bg-[#2356D8]/[0.05]'
                      : d.isWeekend
                      ? 'bg-[#F1F5F9]/75'
                      : ''
                  }`}
                >
                  {/* 顶部每日团队提交微柱 */}
                  <div className="flex h-[16px] items-end justify-center">
                    {dayItems.length > 0 ? (
                      <div
                        className={`flex flex-col overflow-hidden rounded-full ${
                          rangeMode === 'recent14' ? 'w-[8px]' : 'w-[5px]'
                        }`}
                        style={{ height: barTotalH }}
                      >
                        {unrevH > 0 && <div className="w-full bg-[#E11D48]" style={{ height: unrevH }} />}
                        {revH > 0 && <div className="w-full bg-[#10B981]" style={{ height: revH }} />}
                      </div>
                    ) : null}
                  </div>

                  {/* 日期号 */}
                  <span
                    className={`flex h-[18px] min-w-[20px] items-center justify-center rounded-[5px] px-1 text-[11px] font-semibold leading-none tabular-nums transition-colors ${
                      d.isToday
                        ? 'bg-[#2356D8] text-white shadow-sm'
                        : isColSelected || isColHovered
                        ? 'text-[#2356D8]'
                        : d.isWeekend || d.isFuture
                        ? 'text-slate-400'
                        : 'text-slate-700'
                    }`}
                  >
                    {d.day}
                  </span>

                  {/* 星期 */}
                  <span
                    className={`text-[9.5px] leading-none ${
                      d.isToday
                        ? 'font-semibold text-[#2356D8]'
                        : isColSelected || isColHovered
                        ? 'font-medium text-[#2356D8]'
                        : d.isWeekend
                        ? 'text-slate-400/90'
                        : 'text-slate-400'
                    }`}
                  >
                    {d.weekdayLabel}
                  </span>
                </button>
              );
            })}

            {/* 右固定列头 */}
            {!isMobile && (
              <div
                data-sticky-right="true"
                className="sticky right-0 z-20 flex items-end justify-end border-l border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 shadow-[-4px_0_10px_-4px_rgba(15,23,42,0.06)]"
              >
                <span className="text-[11px] font-semibold text-slate-500">本月统计</span>
              </div>
            )}
          </div>

          {/* 部门分组 + 成员行 */}
          {groups.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">当前筛选条件下暂无成员</div>
          ) : (
            groups.map((group) => {
              const isCollapsed = Boolean(collapsedDepts[group.deptName]);
              const shortDept = group.deptName.split('（')[0];
              const memberNames = group.members.map((m) => m.name);

              return (
                <div key={group.deptName} className="border-b border-[#EDF2F7] last:border-b-0">
                  {/* 部门折叠分组头（展开态全宽展示完整部门名避免截断冲突；收起态保留日历聚合热力） */}
                  {!isCollapsed ? (
                    <div className="flex h-[34px] items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC]/90 transition-colors hover:bg-[#F3F6FA]">
                      <button
                        type="button"
                        title={group.deptName}
                        onClick={() =>
                          setCollapsedDepts((prev) => ({
                            ...prev,
                            [group.deptName]: true,
                          }))
                        }
                        className="sticky left-0 z-20 inline-flex h-full items-center gap-1.5 bg-[#F8FAFC] px-2.5 pr-4 text-left sm:px-3.5"
                      >
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 rotate-90 text-slate-600 transition-transform duration-200" />
                        <span className="whitespace-nowrap text-[11.5px] font-semibold text-slate-700">
                          {isMobile ? shortDept : group.deptName}
                        </span>
                        <span className="shrink-0 text-[10.5px] font-medium tabular-nums text-slate-400">
                          · {group.members.length} 人
                        </span>
                      </button>
                      {!isMobile && (
                        <div className="sticky right-0 z-20 flex h-full items-center justify-end gap-1.5 border-l border-[#EDF2F7] bg-[#F8FAFC] px-3 text-[10.5px] tabular-nums shadow-[-4px_0_10px_-4px_rgba(15,23,42,0.06)]">
                          {group.unreviewedCount > 0 ? (
                            <span className="rounded-full bg-rose-50 px-1.5 py-0.5 font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
                              {group.unreviewedCount} 待批
                            </span>
                          ) : group.totalCount > 0 ? (
                            <span className="font-medium text-[#0F8A5F]">已批 {group.reviewedCount}</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      className="grid border-b border-[#EDF2F7] bg-[#F8FAFC]/85 transition-colors hover:bg-[#F3F6FA]"
                      style={{ gridTemplateColumns: gridTemplate }}
                    >
                      <button
                        type="button"
                        title={group.deptName}
                        onClick={() =>
                          setCollapsedDepts((prev) => ({
                            ...prev,
                            [group.deptName]: false,
                          }))
                        }
                        className="sticky left-0 z-20 flex h-[34px] items-center gap-1.5 border-r border-[#EDF2F7] bg-[#F8FAFC] px-2.5 text-left shadow-[4px_0_10px_-4px_rgba(15,23,42,0.08)] transition-colors hover:bg-[#F1F5F9]"
                      >
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200" />
                        <span className="truncate text-[11.5px] font-semibold text-slate-700">
                          {shortDept}
                        </span>
                        <span className="ml-auto shrink-0 text-[10.5px] font-medium tabular-nums text-slate-400">
                          {group.members.length}人
                        </span>
                      </button>

                      {visibleDays.map((d, idx) => {
                        const isWeekStart = d.weekday === 1 && idx > 0;
                        const bgBase = d.isToday
                          ? 'bg-[#2356D8]/[0.03]'
                          : d.isWeekend
                          ? 'bg-[#F1F5F9]/55'
                          : '';

                        const deptMeta = getDeptDayInfo(memberNames, d);
                        const dimmed = spotlight !== 'all' && deptMeta.state !== spotlight;

                        return (
                          <div
                            key={d.day}
                            className={`flex h-[34px] items-center justify-center ${
                              isWeekStart ? 'border-l border-[#EDF2F7]' : ''
                            } ${bgBase}`}
                          >
                            {deptMeta.count > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setCollapsedDepts((prev) => ({ ...prev, [group.deptName]: false }));
                                  onSelectCell(null);
                                  onSelectDay(d.day);
                                }}
                                onMouseEnter={(e) => {
                                  setHoveredDay(d.day);
                                  setTip({
                                    kind: 'day',
                                    day: d.day,
                                    dateStr: d.dateStr,
                                    weekdayLabel: d.weekdayLabel,
                                    items: deptMeta.items,
                                    isWeekend: d.isWeekend,
                                    isFuture: d.isFuture,
                                    isToday: d.isToday,
                                    rect: e.currentTarget.getBoundingClientRect(),
                                  });
                                }}
                                onMouseLeave={() => setTip(null)}
                                className={`flex h-[20px] min-w-[20px] items-center justify-center rounded-[5px] px-1 text-[10.5px] font-semibold tabular-nums transition-all duration-150 hover:scale-110 ${
                                  deptMeta.state === 'unreviewed'
                                    ? 'bg-[#E11D48] text-white shadow-sm'
                                    : 'bg-[#E6F6EF] text-[#0F8A5F] ring-1 ring-inset ring-[#99DEC2]'
                                } ${dimmed ? 'opacity-20' : ''}`}
                              >
                                {deptMeta.count}
                              </button>
                            ) : null}
                          </div>
                        );
                      })}

                      {!isMobile && (
                        <div className="sticky right-0 z-20 flex h-[34px] items-center justify-end gap-1.5 border-l border-[#EDF2F7] bg-[#F8FAFC] px-3 text-[10.5px] tabular-nums shadow-[-4px_0_10px_-4px_rgba(15,23,42,0.06)]">
                          {group.unreviewedCount > 0 ? (
                            <span className="rounded-full bg-rose-50 px-1.5 py-0.5 font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
                              {group.unreviewedCount} 待批
                            </span>
                          ) : group.totalCount > 0 ? (
                            <span className="font-medium text-[#0F8A5F]">已批 {group.reviewedCount}</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 部门成员行列表（展开后恢复 overflow: visible 确保 sticky 左右列生效） */}
                  <AnimatePresence initial={false}>
                    {!isCollapsed && (
                      <motion.div
                        initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
                        animate={{
                          height: 'auto',
                          opacity: 1,
                          transitionEnd: { overflow: 'visible' },
                        }}
                        exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      >
                        {group.members.map((emp) => {
                          const isRowHovered = hoveredRow === emp.name;
                          const isRowSelected = selectedCell?.owner === emp.name;
                          const isSelf = emp.name === currentUserName;
                          const empStat = byMember.get(emp.name) || {
                            total: 0,
                            reviewed: 0,
                            unreviewed: 0,
                          };

                          const stickyBg = isRowSelected
                            ? 'bg-[#F5F8FF]'
                            : isRowHovered
                            ? 'bg-[#F8FAFF]'
                            : 'bg-white';

                          return (
                            <div
                              key={emp.id}
                              className={`grid border-b border-[#F1F5F9] transition-colors last:border-b-0 ${
                                isRowSelected
                                  ? 'bg-[#F5F8FF]/70'
                                  : isRowHovered
                                  ? 'bg-[#F8FAFF]'
                                  : 'bg-white'
                              }`}
                              style={{ gridTemplateColumns: gridTemplate }}
                              onMouseEnter={() => setHoveredRow(emp.name)}
                            >
                              {/* 成员固定列 */}
                              <div
                                className={`sticky left-0 z-10 flex h-[44px] items-center gap-1.5 border-r border-[#EDF2F7] pl-2.5 pr-2 shadow-[4px_0_10px_-4px_rgba(15,23,42,0.09)] transition-colors sm:h-[40px] sm:gap-2 sm:pl-4 sm:pr-2.5 ${stickyBg}`}
                              >
                                <span className="hidden shrink-0 sm:inline-flex">
                                  <AvatarChip name={emp.name} size="sm" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1">
                                    <span
                                      className={`truncate text-[12px] transition-colors ${
                                        isRowSelected || isRowHovered
                                          ? 'font-semibold text-[#1D46B8]'
                                          : 'font-medium text-slate-800'
                                      }`}
                                    >
                                      {emp.name}
                                    </span>
                                    {isSelf && (
                                      <span className="shrink-0 rounded bg-[#EEF3FF] px-1 py-0.5 text-[9.5px] font-semibold text-[#2356D8]">
                                        我
                                      </span>
                                    )}
                                  </div>
                                  {isMobile && empStat.total > 0 && (
                                    <div className="truncate text-[9.5px] leading-tight tabular-nums text-slate-400">
                                      {empStat.total}篇
                                      {empStat.unreviewed > 0 ? (
                                        <span className="ml-1 font-semibold text-[#DC2626]">
                                          {empStat.unreviewed}待批
                                        </span>
                                      ) : null}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* 成员每日热力格 */}
                              {visibleDays.map((d, idx) => {
                                const meta = getCellInfo(emp.name, d);
                                const isSelected =
                                  selectedCell?.owner === emp.name && selectedCell?.day === d.day;
                                const isColActive = selectedDay === d.day || hoveredDay === d.day;
                                const isWeekStart = d.weekday === 1 && idx > 0;
                                const dimmed =
                                  spotlight !== 'all' && !isSelected && meta.state !== spotlight;

                                const colBg = isColActive
                                  ? 'bg-[#EEF3FF]/45'
                                  : d.isToday
                                  ? 'bg-[#2356D8]/[0.035]'
                                  : d.isWeekend
                                  ? 'bg-[#F8FAFC]/85'
                                  : '';

                                return (
                                  <div
                                    key={d.day}
                                    className={`flex h-[44px] items-center justify-center transition-colors sm:h-[40px] ${
                                      isWeekStart ? 'border-l border-[#EDF2F7]' : ''
                                    } ${colBg}`}
                                  >
                                    <button
                                      type="button"
                                      aria-label={`${emp.name} ${d.dateStr} ${
                                        meta.count > 0 ? `${meta.count}条日报` : '无日报'
                                      }`}
                                      aria-pressed={isSelected}
                                      onClick={() => {
                                        onSelectDay(null);
                                        if (isSelected) {
                                          onSelectCell(null);
                                        } else {
                                          onSelectCell({ owner: emp.name, day: d.day });
                                          if (meta.state === 'missing' && isSelf) {
                                            onQuickFill(d.day);
                                          }
                                        }
                                      }}
                                      onMouseEnter={(e) => {
                                        if (isTouch || isMobile) return;
                                        setHoveredRow(emp.name);
                                        setHoveredDay(d.day);
                                        setTip({
                                          kind: 'cell',
                                          owner: emp.name,
                                          dept: emp.dept,
                                          day: d.day,
                                          dateStr: d.dateStr,
                                          weekdayLabel: d.weekdayLabel,
                                          state: meta.state,
                                          items: meta.items,
                                          isWeekend: d.isWeekend,
                                          isFuture: d.isFuture,
                                          isToday: d.isToday,
                                          isSelf,
                                          rect: e.currentTarget.getBoundingClientRect(),
                                        });
                                      }}
                                      onMouseLeave={() => setTip(null)}
                                      className={`group/cell relative flex items-center justify-center rounded-[6px] transition-all duration-150 ${tileBoxCls} ${
                                        dimmed ? 'opacity-20' : 'opacity-100'
                                      } ${
                                        meta.state === 'unreviewed'
                                          ? `${
                                              meta.count >= 2
                                                ? 'bg-[#BE123C] shadow-[0_2px_5px_rgba(190,18,60,0.34)]'
                                                : 'bg-[#E11D48] shadow-[0_1px_3px_rgba(225,29,72,0.28)]'
                                            } font-bold text-white hover:scale-110 hover:brightness-105 ${
                                              isSelected
                                                ? 'z-10 scale-110 ring-2 ring-[#2356D8] ring-offset-1 ring-offset-white'
                                                : ''
                                            }`
                                          : meta.state === 'reviewed'
                                          ? `${
                                              meta.count >= 2
                                                ? 'bg-[#0F8A5F] font-bold text-white shadow-[0_1px_3px_rgba(15,138,95,0.28)] hover:bg-[#0B734E]'
                                                : 'bg-[#E6F6EF] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-[#99DEC2] hover:bg-[#D2F0E3]'
                                            } hover:scale-110 ${
                                              isSelected
                                                ? 'z-10 scale-110 ring-2 ring-[#2356D8] ring-offset-1 ring-offset-white'
                                                : ''
                                            }`
                                          : isSelected
                                          ? 'z-10 bg-[#2356D8] text-white shadow-sm ring-2 ring-[#2356D8]/25'
                                          : meta.state === 'missing'
                                          ? isSelf
                                            ? 'hover:bg-[#EEF3FF] hover:ring-1 hover:ring-inset hover:ring-[#93B4FD]'
                                            : 'hover:bg-slate-100'
                                          : 'hover:bg-slate-100/80'
                                      }`}
                                    >
                                      {meta.count > 0 ? (
                                        <span className="text-[11px] leading-none tabular-nums">
                                          {meta.count}
                                        </span>
                                      ) : isSelected ? (
                                        <span className="h-1.5 w-1.5 rounded-full bg-white" />
                                      ) : meta.state === 'missing' ? (
                                        <>
                                          <span
                                            className={`rounded-full transition-all ${
                                              spotlight === 'missing'
                                                ? 'h-3 w-3 border border-dashed border-[#64748B] bg-[#F8FAFC]'
                                                : 'h-[5px] w-[5px] bg-[#CBD5E1] group-hover/cell:scale-0'
                                            }`}
                                          />
                                          {isSelf ? (
                                            <Plus className="absolute h-3 w-3 scale-0 text-[#2356D8] transition-transform group-hover/cell:scale-100" />
                                          ) : (
                                            <span className="absolute h-1.5 w-1.5 scale-0 rounded-full bg-slate-400 transition-transform group-hover/cell:scale-100" />
                                          )}
                                        </>
                                      ) : null}
                                    </button>
                                  </div>
                                );
                              })}

                              {/* 右侧个人月度汇总 */}
                              {!isMobile && (
                                <div
                                  className={`sticky right-0 z-10 flex h-[40px] items-center justify-end gap-1 whitespace-nowrap border-l border-[#EDF2F7] px-2 text-[11px] tabular-nums shadow-[-4px_0_10px_-4px_rgba(15,23,42,0.06)] transition-colors xl:px-2.5 ${stickyBg}`}
                                >
                                  {empStat.total === 0 ? (
                                    <span className="text-slate-300">—</span>
                                  ) : (
                                    <>
                                      <span className="shrink-0 whitespace-nowrap font-semibold text-slate-700">
                                        {empStat.total}
                                        <span className="ml-0.5 text-[10px] font-normal text-slate-400">
                                          篇
                                        </span>
                                      </span>
                                      {empStat.unreviewed > 0 ? (
                                        <span className="shrink-0 whitespace-nowrap rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
                                          {empStat.unreviewed}待批
                                        </span>
                                      ) : (
                                        <CheckCircle2
                                          className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]"
                                          aria-label="已全部批复"
                                        />
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Portal 磨砂玻璃浮层提示 */}
      {isMobile && !isWeekSlice && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-20 w-6 bg-gradient-to-l from-white/95 to-transparent"
        />
      )}
      </div>
      <AnimatePresence>{tip && <FloatingTooltip tip={tip} />}</AnimatePresence>
    </section>
  );
};
