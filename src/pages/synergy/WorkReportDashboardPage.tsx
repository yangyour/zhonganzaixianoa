import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { DatePicker, Select } from 'antd';
import {
  Activity,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDashed,
  ClipboardList,
  Clock3,
  MessageSquareText,
  Plus,
  X,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import {
  ActionPill,
  AvatarChip,
  FilterToolbar,
  MetricBand,
  MetricTile,
  EmptyState,
  PageShell,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import type {
  MatrixDay,
  MatrixDeptGroup,
  MatrixSpotlight,
} from '@/components/ui/TeamReportMatrix';
import { TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { ORG_EMPLOYEES, type DailyReportRow } from '@/mock/businessData';
import {
  dailyReportApi,
  type RemoteMatrixGroup,
  type WorkPlanRecord,
} from '@/services/api/dailyReport.api';
import { API_MODE } from '@/services/http';
import { getTodayStr, getMonthCalendarDays } from '@/utils/date';

const SHORT_MONTHS_ZH = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
];
const SHORT_WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

function parseMonthText(text: string): Date | null {
  const m = text.trim().match(/^(\d{4})[-/年](\d{1,2})(?:[-/月](\d{1,2}))?/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = m[3] ? Number(m[3]) : 1;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return new Date(year, month - 1, day);
}

function formatNativeDate(date: Date, pattern: string): string {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const hh = date.getHours();
  const mm = date.getMinutes();
  const ss = date.getSeconds();
  return pattern.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|HH|mm|ss/g, (token) => {
    switch (token) {
      case 'YYYY':
        return String(y);
      case 'YY':
        return String(y).slice(-2);
      case 'MMMM':
      case 'MMM':
        return SHORT_MONTHS_ZH[m - 1] || `${m}月`;
      case 'MM':
        return String(m).padStart(2, '0');
      case 'M':
        return String(m);
      case 'DD':
        return String(d).padStart(2, '0');
      case 'D':
        return String(d);
      case 'HH':
        return String(hh).padStart(2, '0');
      case 'mm':
        return String(mm).padStart(2, '0');
      case 'ss':
        return String(ss).padStart(2, '0');
      default:
        return token;
    }
  });
}

type NativeDateGenerateConfig = Parameters<typeof DatePicker.generatePicker<Date>>[0];

const nativeDateGenerateConfig: NativeDateGenerateConfig = {
  getNow: () => new Date(),
  getFixedDate: (fixed) => parseMonthText(fixed) || new Date(),
  getEndDate: (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0),
  getWeekDay: (date) => date.getDay(),
  getYear: (date) => date.getFullYear(),
  getMonth: (date) => date.getMonth(),
  getDate: (date) => date.getDate(),
  getHour: (date) => date.getHours(),
  getMinute: (date) => date.getMinutes(),
  getSecond: (date) => date.getSeconds(),
  getMillisecond: (date) => date.getMilliseconds(),
  addYear: (date, diff) => {
    const next = new Date(date.getTime());
    next.setFullYear(date.getFullYear() + diff);
    return next;
  },
  addMonth: (date, diff) => {
    const targetMonth = new Date(date.getFullYear(), date.getMonth() + diff, 1);
    const maxDay = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();
    targetMonth.setDate(Math.min(date.getDate(), maxDay));
    return targetMonth;
  },
  addDate: (date, diff) => {
    const next = new Date(date.getTime());
    next.setDate(date.getDate() + diff);
    return next;
  },
  setYear: (date, year) => {
    const next = new Date(date.getTime());
    next.setFullYear(year);
    return next;
  },
  setMonth: (date, month) => {
    const target = new Date(date.getFullYear(), month, 1);
    const maxDay = new Date(date.getFullYear(), month + 1, 0).getDate();
    target.setDate(Math.min(date.getDate(), maxDay));
    return target;
  },
  setDate: (date, num) => {
    const next = new Date(date.getTime());
    next.setDate(num);
    return next;
  },
  setHour: (date, hour) => {
    const next = new Date(date.getTime());
    next.setHours(hour);
    return next;
  },
  setMinute: (date, minute) => {
    const next = new Date(date.getTime());
    next.setMinutes(minute);
    return next;
  },
  setSecond: (date, second) => {
    const next = new Date(date.getTime());
    next.setSeconds(second);
    return next;
  },
  setMillisecond: (date, ms) => {
    const next = new Date(date.getTime());
    next.setMilliseconds(ms);
    return next;
  },
  isAfter: (a, b) => a.getTime() > b.getTime(),
  isValidate: (date) => date instanceof Date && !Number.isNaN(date.getTime()),
  locale: {
    getWeekFirstDay: () => 1,
    getWeekFirstDate: (_locale, date) => {
      const day = date.getDay() || 7;
      return new Date(date.getFullYear(), date.getMonth(), date.getDate() - (day - 1));
    },
    getWeek: (_locale, date) => {
      const start = new Date(date.getFullYear(), 0, 1);
      const diff = (date.getTime() - start.getTime()) / 86400000;
      return Math.ceil((diff + start.getDay() + 1) / 7);
    },
    getShortWeekDays: () => SHORT_WEEKDAYS_ZH,
    getShortMonths: () => SHORT_MONTHS_ZH,
    format: (_locale, date, format) => formatNativeDate(date, format),
    parse: (_locale, text) => parseMonthText(text),
  },
};

const NativeDatePicker = DatePicker.generatePicker<Date>(nativeDateGenerateConfig);

const WORK_TYPE_STYLE: Record<string, string> = {
  客户拜访: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
  方案交流: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
  商务谈判: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
  项目交付: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
  客户经营: 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80',
  内部协同: 'bg-slate-100 text-slate-600 ring-slate-200/80',
};

const QUICK_REVIEW_PRESETS = [
  '已阅，推进节奏清晰，继续跟进。',
  '重点确认关键人意见，同步方案价值。',
  '注意把控回款节点与毛利底线。',
];

type NaturalReportStatus = '已完成' | '跟进中' | '未填' | '已批复' | '待批复';

type MatrixCellState = 'following' | 'unreviewed' | 'reviewed' | 'missing' | 'offday';

interface MatrixHoverTip {
  kind: 'cell' | 'day';
  owner?: string;
  dept?: string;
  day: number;
  dateStr: string;
  weekdayLabel: string;
  state?: MatrixCellState;
  items: DailyReportRow[];
  isWeekend: boolean;
  isFuture: boolean;
  isToday: boolean;
  isSelf?: boolean;
  rect: DOMRect;
}

const MATRIX_WORK_TYPE_BADGE: Record<string, string> = {
  客户拜访: 'bg-[#EEF3FF] text-[#1D46B8]',
  方案交流: 'bg-indigo-50 text-[#3730A3]',
  商务谈判: 'bg-amber-50 text-[#B45309]',
  项目交付: 'bg-emerald-50 text-[#0F8A5F]',
  客户经营: 'bg-cyan-50 text-[#0E7490]',
  内部协同: 'bg-slate-100 text-slate-600',
};

function formatMatrixMonthDay(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}月${Number(parts[2])}日`;
}

const MatrixFloatingTooltip: React.FC<{ tip: MatrixHoverTip }> = ({ tip }) => {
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
                {tip.kind === 'cell' ? tip.owner : `${formatMatrixMonthDay(tip.dateStr)} 团队汇总`}
              </span>
              {tip.isToday && (
                <span className="rounded bg-[#EEF3FF] px-1 py-0.5 text-[9.5px] font-semibold text-[#2356D8]">
                  今日
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-slate-400">
              {formatMatrixMonthDay(tip.dateStr)} · 周{tip.weekdayLabel}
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
                      MATRIX_WORK_TYPE_BADGE[row.workType] || MATRIX_WORK_TYPE_BADGE['内部协同']
                    }`}
                  >
                    {row.workType}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[10.5px] text-slate-500">
                  {row.result || row.plan}
                </div>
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
            ? '可补填当日工作日报'
            : tip.isFuture
            ? '尚未到填报日期'
            : tip.isWeekend
            ? '非工作日'
            : '当日暂无日报记录'}
        </div>
      )}
    </motion.div>,
    document.body
  );
};

type ReportCell = { owner: string; ownerId?: string; day: number };

const memberKey = (member: { id: string; name: string }) =>
  API_MODE === 'remote' ? member.id : member.name;
const reportKey = (row: { owner: string; ownerId?: string }) => row.ownerId || row.owner;

interface RefinedReportMatrixProps {
  month: string;
  days: MatrixDay[];
  groups: MatrixDeptGroup[];
  reports: DailyReportRow[];
  currentUserKey?: string;
  selectedCell: ReportCell | null;
  selectedDay: number | null;
  spotlight: MatrixSpotlight;
  onSpotlightChange: (next: MatrixSpotlight) => void;
  onSelectCell: (cell: ReportCell | null) => void;
  onSelectDay: (day: number | null) => void;
  onQuickFill: (day: number) => void;
}

const RefinedReportMatrix: React.FC<RefinedReportMatrixProps> = ({
  month,
  days,
  groups,
  reports,
  currentUserKey,
  selectedCell,
  selectedDay,
  spotlight,
  onSpotlightChange,
  onSelectCell,
  onSelectDay,
  onQuickFill,
}) => {
  const [rangeMode, setRangeMode] = useState<'month' | 'recent14'>('month');
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [tip, setTip] = useState<MatrixHoverTip | null>(null);

  useEffect(() => {
    const clearTip = () => setTip(null);
    window.addEventListener('scroll', clearTip, true);
    return () => window.removeEventListener('scroll', clearTip, true);
  }, []);

  const { byOwnerDay, byDay, byMember, totalReviewed, totalUnreviewed } = useMemo(() => {
    const ownerDayMap = new Map<string, DailyReportRow[]>();
    const dayMap = new Map<number, DailyReportRow[]>();
    const memberMap = new Map<string, { total: number; reviewed: number; unreviewed: number }>();
    let reviewed = 0;
    let unreviewed = 0;

    for (const r of reports) {
      const key = `${reportKey(r)}::${r.day}`;
      const list = ownerDayMap.get(key);
      if (list) list.push(r);
      else ownerDayMap.set(key, [r]);

      const dList = dayMap.get(r.day);
      if (dList) dList.push(r);
      else dayMap.set(r.day, [r]);

      const ms = memberMap.get(reportKey(r)) || { total: 0, reviewed: 0, unreviewed: 0 };
      ms.total += 1;
      if (r.reviewed) {
        ms.reviewed += 1;
        reviewed += 1;
      } else {
        ms.unreviewed += 1;
        unreviewed += 1;
      }
      memberMap.set(reportKey(r), ms);
    }

    return {
      byOwnerDay: ownerDayMap,
      byDay: dayMap,
      byMember: memberMap,
      totalReviewed: reviewed,
      totalUnreviewed: unreviewed,
    };
  }, [reports]);

  const visibleDays = useMemo(() => {
    if (rangeMode === 'month' || days.length <= 14) return days;
    const todayIdx = days.findIndex((d) => d.isToday);
    let endIdx = todayIdx >= 0 ? todayIdx : days.length - 1;
    if (todayIdx < 0 && reports.length > 0) {
      const latestReportDay = Math.max(...reports.map((r) => r.day));
      const repIdx = days.findIndex((d) => d.day === latestReportDay);
      if (repIdx >= 0) endIdx = Math.min(days.length - 1, repIdx + 1);
    }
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

  // 加宽左侧部门与成员固定列（216px）及右侧汇总列（104px），显著减少名称截断
  const dayMinWidth = rangeMode === 'recent14' ? '44px' : '24px';
  const gridTemplate = `216px repeat(${visibleDays.length}, minmax(${dayMinWidth}, 1fr)) 104px`;
  const tileBoxCls = rangeMode === 'recent14' ? 'h-[26px] w-[32px]' : 'h-[20px] w-[20px]';

  const getCellInfo = (owner: string, dayObj: MatrixDay) => {
    const items = byOwnerDay.get(`${owner}::${dayObj.day}`) || [];
    if (items.length > 0) {
      const pending = items.filter((r) => !r.reviewed);
      const state: MatrixCellState = !pending.length ? 'reviewed'
        : pending.some((r) => r.status === '已闭环') ? 'unreviewed' : 'following';
      return {
        items,
        count: items.length,
        state,
      };
    }
    if (dayObj.isWeekend || dayObj.isFuture) {
      return { items, count: 0, state: 'offday' as MatrixCellState };
    }
    return { items, count: 0, state: 'missing' as MatrixCellState };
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
        state: (hasUnreviewed ? 'unreviewed' : 'reviewed') as MatrixCellState,
      };
    }
    if (dayObj.isWeekend || dayObj.isFuture) {
      return { items, count: 0, state: 'offday' as MatrixCellState };
    }
    return { items, count: 0, state: 'missing' as MatrixCellState };
  };

  const activeSelectionChip = selectedCell
    ? `${selectedCell.owner} · ${Number(month.split('-')[1])}月${selectedCell.day}日`
    : selectedDay !== null
    ? `${Number(month.split('-')[1])}月${selectedDay}日 全员`
    : null;

  const spotlightChipLabel =
    spotlight === 'unreviewed'
      ? `聚焦待批复 · ${totalUnreviewed} 条`
      : spotlight === 'reviewed'
      ? `聚焦已批复 · ${totalReviewed} 条`
      : spotlight === 'missing'
      ? '聚焦未填报'
      : null;

  return (
    <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
      {/* 卡片顶栏：标题 + 交互式状态图例 + 视图聚焦切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70">
            <CalendarDays className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-[13.5px] font-semibold text-slate-900">团队日报月历</h2>
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70">
            {month}
          </span>
          {spotlightChipLabel && (
            <button
              type="button"
              onClick={() => onSpotlightChange('all')}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold shadow-sm transition ${
                spotlight === 'unreviewed'
                  ? 'bg-[#E11D48] text-white hover:bg-[#BE123C]'
                  : spotlight === 'reviewed'
                  ? 'bg-[#0F8A5F] text-white hover:bg-[#0B734E]'
                  : 'bg-[#2356D8] text-white hover:bg-[#1B44B0]'
              }`}
            >
              <span>{spotlightChipLabel}</span>
              <X className="h-3 w-3 opacity-85" />
            </button>
          )}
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

        <div className="flex flex-wrap items-center gap-2">
          {/* 可点击聚焦的状态图例 */}
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <button
              type="button"
              onClick={() => toggleSpotlight('unreviewed')}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition ${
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
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition ${
                spotlight === 'reviewed'
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-300'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#E6F6EF] ring-1 ring-inset ring-[#7DD3B0]" />
              <span>已批复</span>
              <span className="font-semibold tabular-nums text-[#0F8A5F]">{totalReviewed}</span>
            </button>

            <span className="inline-flex items-center gap-1.5 px-2 py-1 text-slate-500">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#2356D8]" />
              跟进中
            </span>
            <button
              type="button"
              onClick={() => toggleSpotlight('missing')}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition ${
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

          {/* 全月 / 近14天 范围切换 */}
          <div className="inline-flex items-center rounded-lg bg-[#EEF2F7] p-0.5 text-[11px]">
            {(
              [
                { value: 'month', label: '全月' },
                { value: 'recent14', label: '近14天' },
              ] as const
            ).map((opt) => {
              const active = rangeMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRangeMode(opt.value)}
                  className={`relative rounded-[6px] px-2.5 py-1 transition ${
                    active
                      ? 'font-semibold text-[#1D46B8]'
                      : 'font-medium text-slate-500 hover:text-slate-800'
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
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE3EE] bg-white text-slate-500 transition hover:border-[#BAC6D8] hover:bg-[#F8FAFC] hover:text-slate-800"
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

      {/* 矩阵主体 */}
      <div
        className="overflow-x-auto"
        onScroll={() => setTip(null)}
        onMouseLeave={() => {
          setHoveredRow(null);
          setHoveredDay(null);
          setTip(null);
        }}
      >
        <div className="min-w-fit w-full">
          {/* 顶部日期轴 + 每日提交量微柱（增大微柱与日期数字间距至 gap-2） */}
          <div
            className="grid border-b border-[#E2E8F0] bg-[#F8FAFC]"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            <div className="sticky left-0 z-20 flex items-end justify-between border-r border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5">
              <span className="text-[11px] font-semibold text-slate-500">部门 / 成员</span>
              <span className="text-[10.5px] font-medium tabular-nums text-slate-400">
                {totalMembers} 人
              </span>
            </div>

            {visibleDays.map((d, idx) => {
              const dayItems = byDay.get(d.day) || [];
              const dayUnreviewed = dayItems.filter((r) => !r.reviewed).length;
              const dayReviewed = dayItems.length - dayUnreviewed;
              const barTotalH =
                dayItems.length > 0
                  ? Math.max(5, Math.round((dayItems.length / maxDayVolume) * 16))
                  : 0;
              const unrevH =
                dayItems.length > 0 ? Math.round((dayUnreviewed / dayItems.length) * barTotalH) : 0;
              const revH = Math.max(0, barTotalH - unrevH);

              const isWeekStart = d.weekday === 1 && idx > 0;
              const isColHovered = hoveredDay === d.day;
              const isColSelected = selectedDay === d.day;

              return (
                <button
                  key={d.day}
                  type="button"
                  onClick={() => {
                    onSelectCell(null);
                    onSelectDay(isColSelected ? null : d.day);
                  }}
                  onMouseEnter={(e) => {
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
                  className={`group flex flex-col items-center justify-end gap-2 pb-2.5 pt-2.5 transition-colors ${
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
                  <div className="mb-0.5 flex h-[16px] items-end justify-center">
                    {dayItems.length > 0 ? (
                      <div
                        className={`flex flex-col overflow-hidden rounded-full ${
                          rangeMode === 'recent14' ? 'w-[8px]' : 'w-[5px]'
                        }`}
                        style={{ height: barTotalH }}
                      >
                        {unrevH > 0 && (
                          <div
                            className={`w-full bg-[#E11D48] transition-opacity ${
                              spotlight === 'reviewed' || spotlight === 'missing'
                                ? 'opacity-15'
                                : 'opacity-100'
                            }`}
                            style={{ height: unrevH }}
                          />
                        )}
                        {revH > 0 && (
                          <div
                            className={`w-full bg-[#10B981] transition-opacity ${
                              spotlight === 'unreviewed' || spotlight === 'missing'
                                ? 'opacity-15'
                                : 'opacity-100'
                            }`}
                            style={{ height: revH }}
                          />
                        )}
                      </div>
                    ) : (
                      <span className="h-[2px] w-[5px] rounded-full bg-slate-200/80" />
                    )}
                  </div>

                  {/* 日期与星期紧凑分组 */}
                  <div className="flex flex-col items-center gap-1">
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
                  </div>
                </button>
              );
            })}

            <div className="sticky right-0 z-20 flex items-end justify-end border-l border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5">
              <span className="text-[11px] font-semibold text-slate-500">本月统计</span>
            </div>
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
                          [group.deptName]: !prev[group.deptName],
                        }))
                      }
                      className="sticky left-0 z-20 flex h-[34px] items-center gap-1.5 border-r border-[#EDF2F7] bg-[#F8FAFC] px-3 text-left transition-colors hover:bg-[#F1F5F9]"
                    >
                      <ChevronRight
                        className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                          isCollapsed ? '' : 'rotate-90 text-slate-600'
                        }`}
                      />
                      <span className="truncate text-[12px] font-semibold text-slate-700">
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

                      if (!isCollapsed) {
                        return (
                          <div
                            key={d.day}
                            className={`h-[34px] ${
                              isWeekStart ? 'border-l border-[#EDF2F7]' : ''
                            } ${bgBase}`}
                          />
                        );
                      }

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
                                setCollapsedDepts((prev) => ({
                                  ...prev,
                                  [group.deptName]: false,
                                }));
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
                              } ${dimmed ? 'opacity-15 scale-90' : 'opacity-100'}`}
                            >
                              {deptMeta.count}
                            </button>
                          ) : null}
                        </div>
                      );
                    })}

                    <div className="sticky right-0 z-20 flex h-[34px] items-center justify-end gap-1.5 border-l border-[#EDF2F7] bg-[#F8FAFC] px-3 text-[10.5px] tabular-nums">
                      {group.unreviewedCount > 0 ? (
                        <span className="rounded-full bg-rose-50 px-1.5 py-0.5 font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
                          {group.unreviewedCount} 待批
                        </span>
                      ) : group.totalCount > 0 ? (
                        <span className="font-medium text-[#0F8A5F]">
                          已批 {group.reviewedCount}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </div>
                  </div>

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
                          const key = memberKey(emp);
                          const isRowHovered = hoveredRow === key;
                          const isRowSelected = !!selectedCell && reportKey(selectedCell) === key;
                          const isSelf = key === currentUserKey;
                          const empStat = byMember.get(key) || {
                            total: 0,
                            reviewed: 0,
                            unreviewed: 0,
                          };
                          const rowDimmed =
                            (spotlight === 'unreviewed' && empStat.unreviewed === 0) ||
                            (spotlight === 'reviewed' && empStat.reviewed === 0);

                          const stickyBg = isRowSelected
                            ? 'bg-[#F5F8FF]'
                            : isRowHovered
                            ? 'bg-[#F8FAFF]'
                            : 'bg-white';

                          return (
                            <div
                              key={emp.id}
                              className={`grid border-b border-[#F1F5F9] transition-all last:border-b-0 ${
                                isRowSelected
                                  ? 'bg-[#F5F8FF]/70'
                                  : isRowHovered
                                  ? 'bg-[#F8FAFF]'
                                  : 'bg-white'
                              }`}
                              style={{ gridTemplateColumns: gridTemplate }}
                              onMouseEnter={() => setHoveredRow(key)}
                            >
                              {/* 加宽后的成员固定列 */}
                              <div
                                className={`sticky left-0 z-10 flex h-[40px] items-center gap-2 border-r border-[#EDF2F7] pl-4 pr-3 transition-all ${stickyBg} ${
                                  rowDimmed ? 'opacity-45' : 'opacity-100'
                                }`}
                              >
                                <AvatarChip name={emp.name} size="sm" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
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
                                  {emp.title && (
                                    <div className="truncate text-[10px] leading-tight text-slate-400">
                                      {emp.title}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* 成员每日热力格 */}
                              {visibleDays.map((d, idx) => {
                                const meta = getCellInfo(key, d);
                                const isSelected =
                                  isRowSelected && selectedCell?.day === d.day;
                                const isColActive = selectedDay === d.day || hoveredDay === d.day;
                                const isWeekStart = d.weekday === 1 && idx > 0;
                                const isSpotlightMatch = spotlight === meta.state ||
                                  (spotlight === 'unreviewed' && meta.state === 'following');
                                const dimmed = spotlight !== 'all' && !isSelected && !isSpotlightMatch;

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
                                    className={`flex h-[40px] items-center justify-center transition-colors ${
                                      isWeekStart ? 'border-l border-[#EDF2F7]' : ''
                                    } ${colBg}`}
                                  >
                                    <button
                                      type="button"
                                      data-cell-state={meta.state}
                                      data-dimmed={dimmed ? 'true' : 'false'}
                                      aria-label={`${emp.name} ${d.dateStr} ${
                                        meta.count > 0 ? `${meta.count}条日报` : '无日报'
                                      }`}
                                      aria-pressed={isSelected}
                                      onClick={() => {
                                        onSelectDay(null);
                                        if (isSelected) {
                                          onSelectCell(null);
                                        } else {
                                          onSelectCell({ owner: emp.name, ownerId: key, day: d.day });
                                          if (meta.state === 'missing' && isSelf) {
                                            onQuickFill(d.day);
                                          }
                                        }
                                      }}
                                      onMouseEnter={(e) => {
                                        setHoveredRow(key);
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
                                        dimmed ? 'scale-90 opacity-15' : 'opacity-100'
                                      } ${
                                        meta.state === 'following'
                                          ? 'bg-[#2356D8] font-semibold text-white hover:bg-[#1B44B0]'
                                          : meta.state === 'unreviewed'
                                          ? `${
                                              meta.count >= 2
                                                ? 'bg-[#BE123C] shadow-[0_2px_5px_rgba(190,18,60,0.34)]'
                                                : 'bg-[#E11D48] shadow-[0_1px_3px_rgba(225,29,72,0.28)]'
                                            } font-bold text-white hover:scale-110 hover:brightness-105 ${
                                              isSelected
                                                ? 'z-10 scale-110 ring-2 ring-[#2356D8] ring-offset-1 ring-offset-white'
                                                : isSpotlightMatch
                                                ? 'ring-2 ring-rose-300/90 ring-offset-1 ring-offset-white'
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
                              <div
                                className={`sticky right-0 z-10 flex h-[40px] items-center justify-end gap-1 border-l border-[#EDF2F7] px-3 text-[11px] tabular-nums transition-all ${stickyBg} ${
                                  rowDimmed ? 'opacity-45' : 'opacity-100'
                                }`}
                              >
                                {empStat.total === 0 ? (
                                  <span className="text-slate-300">—</span>
                                ) : (
                                  <>
                                    <span className="font-semibold text-slate-700">
                                      {empStat.total}
                                      <span className="ml-0.5 text-[10px] font-normal text-slate-400">
                                        篇
                                      </span>
                                    </span>
                                    {empStat.unreviewed > 0 ? (
                                      <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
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

      <AnimatePresence>{tip && <MatrixFloatingTooltip tip={tip} />}</AnimatePresence>
    </section>
  );
};

const ReportStatusBadge: React.FC<{ value: NaturalReportStatus }> = ({ value }) => {
  const map: Record<NaturalReportStatus, { cls: string; icon: React.ReactNode }> = {
    已完成: {
      cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
      icon: <CheckCircle2 className="h-3 w-3 shrink-0" />,
    },
    已批复: {
      cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
      icon: <CheckCircle2 className="h-3 w-3 shrink-0" />,
    },
    跟进中: {
      cls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
      icon: <Activity className="h-3 w-3 shrink-0" />,
    },
    待批复: {
      cls: 'bg-rose-50 text-[#BE123C] ring-rose-200/80',
      icon: <Clock3 className="h-3 w-3 shrink-0" />,
    },
    未填: {
      cls: 'bg-[#F1F5F9] text-slate-500 ring-slate-200/90',
      icon: <CircleDashed className="h-3 w-3 shrink-0" />,
    },
  };
  const cfg = map[value];
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium leading-tight ring-1 ring-inset ${cfg.cls}`}
    >
      {cfg.icon}
      <span>{value}</span>
    </span>
  );
};

export const WorkReportDashboardPage: React.FC = () => {
  const {
    visibleDailyReports,
    addDailyReport,
    reviewDailyReport,
    toggleDailyReportStatus,
    markDailyReportRead,
    user,
    canViewRecord,
    pushToast,
  } = useOAStore();

  const [viewMode, setViewMode] = useState<'matrix' | 'plan'>('matrix');
  const remote = API_MODE === 'remote';
  const [selectedMonth, setSelectedMonth] = useState(() => remote ? getTodayStr().slice(0, 7) : '2026-12');
  const [retry, setRetry] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [planFailed, setPlanFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const [selectedDept, setSelectedDept] = useState('全部部门');
  const [selectedOwner, setSelectedOwner] = useState('全部成员');
  const [selectedCell, setSelectedCell] = useState<ReportCell | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [spotlight, setSpotlight] = useState<MatrixSpotlight>('all');

  const [remoteReports, setRemoteReports] = useState<DailyReportRow[] | null>(null);
  const [remoteGroups, setRemoteGroups] = useState<RemoteMatrixGroup[] | null>(null);
  const [workPlans, setWorkPlans] = useState<WorkPlanRecord[]>([]);
  const detailSectionRef = useRef<HTMLDivElement | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createDay, setCreateDay] = useState(23);
  const [workType, setWorkType] = useState<DailyReportRow['workType']>('客户拜访');
  const [workMode, setWorkMode] = useState<DailyReportRow['workMode']>('现场上门');
  const [createStatus, setCreateStatus] = useState<DailyReportRow['status']>('已闭环');
  const [customerShort, setCustomerShort] = useState(remote ? '' : '华强智造');
  const [plan, setPlan] = useState('');
  const [result, setResult] = useState('');

  const [planCreateOpen, setPlanCreateOpen] = useState(false);
  const [newPlanTitle, setNewPlanTitle] = useState('');
  const [newPlanProgress, setNewPlanProgress] = useState(30);

  const [reviewTarget, setReviewTarget] = useState<DailyReportRow | null>(null);
  const [reviewDraft, setReviewDraft] = useState('');

  const selectedMonthDate = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    return new Date(y || 2026, (m || 12) - 1, 1);
  }, [selectedMonth]);

  const monthDays = useMemo(() => {
    const raw = getMonthCalendarDays(selectedMonth);
    const [y, m] = selectedMonth.split('-').map(Number);
    return raw.map((c) => {
      const weekday = new Date(y || 2026, (m || 12) - 1, c.day).getDay();
      return { ...c, weekdayLabel: SHORT_WEEKDAYS_ZH[weekday] };
    });
  }, [selectedMonth]);

  // 只在服务端授权的月度数据内筛选，空结果和断线均不使用演示名单。
  useEffect(() => {
    if (!remote) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoadFailed(false);
    setRemoteReports(null);
    setRemoteGroups(null);
    dailyReportApi.getMonthlyMatrix(selectedMonth, undefined, undefined, [], signal)
      .then((res) => {
        if (signal.aborted) return;
        if (!res.ok) {
          setLoadFailed(true);
          return;
        }
        setRemoteReports(res.data.reports);
        setRemoteGroups(res.data.groups ?? []);
      })
      .catch(() => { if (!signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [remote, selectedMonth, user?.id, retry]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setWorkPlans([]);
    setPlanFailed(false);
    dailyReportApi.listWorkPlans({ month: selectedMonth }, undefined, signal)
      .then((res) => { if (!signal.aborted) setWorkPlans(res.data); })
      .catch(() => { if (!signal.aborted) setPlanFailed(true); });
    return () => controller.abort();
  }, [selectedMonth, user?.id, retry]);

  const effectiveReports = remote ? remoteReports ?? [] : visibleDailyReports;
  const filteredPlans = workPlans.filter((item) =>
    (selectedDept === '全部部门' || item.dept === selectedDept) &&
    (selectedOwner === '全部成员' || reportKey(item) === selectedOwner)
  );

  // 按所选月份、部门、成员过滤
  const monthScopedReports = useMemo(
    () =>
      effectiveReports.filter((r) => {
        if (!r.date.startsWith(selectedMonth)) return false;
        if (selectedDept !== '全部部门' && r.dept !== selectedDept) return false;
        if (selectedOwner !== '全部成员' && reportKey(r) !== selectedOwner) return false;
        return true;
      }),
    [effectiveReports, selectedDept, selectedMonth, selectedOwner]
  );

  // 可见成员池（remote 模式下优先以服务端组织矩阵名单为准，避免与本地演示名单错位）
  const visibleMemberPool = useMemo(() => {
    if (remote) {
      return (remoteGroups ?? []).flatMap((g) =>
        g.members.map((m) => ({
          id: m.id,
          name: m.name,
          title: m.title || '',
          dept: m.dept || g.deptName,
        }))
      );
    }
    const visibleMembers = ORG_EMPLOYEES.filter(
      (emp) => emp.status !== '已离职' && canViewRecord({ owner: emp.name, dept: emp.dept })
    );
    return visibleMembers.length
      ? visibleMembers
      : ORG_EMPLOYEES.filter((emp) => emp.name === user?.name);
  }, [canViewRecord, remote, remoteGroups, user?.name]);

  // 确保默认选中的单元格始终落在当前可见成员范围内，避免空表（激活状态聚焦时不覆盖）
  useEffect(() => {
    if (spotlight !== 'all') return;
    if (selectedCell) {
      const stillVisible = visibleMemberPool.some((e) => memberKey(e) === reportKey(selectedCell));
      if (stillVisible) return;
    }
    if (monthScopedReports.length > 0 && selectedDay === null) {
      const preferred =
        monthScopedReports.find((r) => !r.reviewed) || monthScopedReports[0];
      if (preferred) {
        setSelectedCell({ owner: preferred.owner, ownerId: reportKey(preferred), day: preferred.day });
      }
    } else if (selectedCell) {
      setSelectedCell(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleMemberPool, selectedMonth]);

  const allDeptOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const emp of visibleMemberPool) {
      map.set(emp.dept, (map.get(emp.dept) || 0) + 1);
    }
    return [
      { value: '全部部门', label: `全部部门 (${visibleMemberPool.length}人)` },
      ...Array.from(map.entries()).map(([dept, count]) => ({
        value: dept,
        label: `${dept.split('（')[0]} (${count}人)`,
      })),
    ];
  }, [visibleMemberPool]);

  const ownerSelectOptions = useMemo(() => {
    const filtered =
      selectedDept === '全部部门'
        ? visibleMemberPool
        : visibleMemberPool.filter((e) => e.dept === selectedDept);
    return [
      { value: '全部成员', label: '全部成员' },
      ...filtered.map((e) => ({
        value: memberKey(e),
        label: `${e.name} · ${e.title || e.dept}`,
      })),
    ];
  }, [selectedDept, visibleMemberPool]);

  const deptGroups = useMemo(() => {
    const map = new Map<string, Array<{ id: string; name: string; title?: string; dept: string }>>();
    for (const emp of visibleMemberPool) {
      if (selectedDept !== '全部部门' && emp.dept !== selectedDept) continue;
      if (selectedOwner !== '全部成员' && memberKey(emp) !== selectedOwner) continue;
      const group = map.get(emp.dept) || [];
      group.push(emp);
      map.set(emp.dept, group);
    }
    return Array.from(map.entries()).map(([deptName, members]) => {
      const deptReports = monthScopedReports.filter((r) => r.dept === deptName);
      const reviewedCount = deptReports.filter((r) => r.reviewed).length;
      const unreviewedCount = deptReports.length - reviewedCount;
      return {
        deptName,
        members,
        reviewedCount,
        unreviewedCount,
        totalCount: deptReports.length,
      };
    });
  }, [monthScopedReports, selectedDept, selectedOwner, visibleMemberPool]);

  const scrollToDetail = useCallback(() => {
    window.requestAnimationFrame(() => {
      detailSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, []);

  const handleSelectCell = useCallback(
    (cell: ReportCell | null) => {
      setSelectedCell(cell);
      if (cell) scrollToDetail();
    },
    [scrollToDetail]
  );

  const handleSelectDay = useCallback(
    (day: number | null) => {
      setSelectedDay(day);
      if (day !== null) scrollToDetail();
    },
    [scrollToDetail]
  );

  // 仅上级主管或管理员可批复下属日报，禁止本人自批
  const canReviewRow = useCallback(
    (row: DailyReportRow) => {
      if (!user || reportKey(row) === (remote ? user.id : user.name)) return false;
      if (remote) return user.isAdmin || user.dataScope === 'DEPT_AND_SUB';
      if (user.isAdmin || user.personaId === 'director' || user.dataScope === 'ALL') return true;
      if (user.dataScope === 'DEPT_AND_SUB') return true;
      return ORG_EMPLOYEES.some((e) => e.name === row.owner && e.manager === user.name);
    },
    [remote, user]
  );

  // 下半区联动日报明细
  const activeDetailRows = useMemo(() => {
    if (selectedCell) {
      return monthScopedReports.filter(
        (r) => reportKey(r) === reportKey(selectedCell) && r.day === selectedCell.day
      );
    }
    if (selectedDay !== null) {
      return monthScopedReports.filter((r) => r.day === selectedDay);
    }
    if (spotlight === 'unreviewed') {
      return monthScopedReports.filter((r) => !r.reviewed);
    }
    if (spotlight === 'reviewed') {
      return monthScopedReports.filter((r) => r.reviewed);
    }
    return monthScopedReports;
  }, [monthScopedReports, selectedCell, selectedDay, spotlight]);

  const ongoingFollowups = useMemo(
    () => monthScopedReports.filter((r) => r.status === '存在未闭环'),
    [monthScopedReports]
  );

  const unreviewedTotal = monthScopedReports.filter((r) => !r.reviewed).length;
  const reviewedTotal = monthScopedReports.filter((r) => r.reviewed).length;
  const onsiteTotal = monthScopedReports.filter((r) => r.workMode === '现场上门' && r.status === '已闭环').length;
  const onsitePct = monthScopedReports.length
    ? Math.round((onsiteTotal / monthScopedReports.length) * 100)
    : 0;
  const reviewRate = monthScopedReports.length
    ? Math.round((reviewedTotal / monthScopedReports.length) * 100)
    : 0;

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y || 2026, (m || 12) - 1 + delta, 1);
    const nextYm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    setSelectedMonth(nextYm);
    setSelectedCell(null);
    setSelectedDay(null);
  };

  const shiftActiveDay = (delta: number) => {
    if (selectedCell) {
      const nextDay = Math.max(1, Math.min(monthDays.length, selectedCell.day + delta));
      setSelectedCell({ ...selectedCell, day: nextDay });
    } else if (selectedDay !== null) {
      const nextDay = Math.max(1, Math.min(monthDays.length, selectedDay + delta));
      setSelectedDay(nextDay);
    }
  };

  const openQuickFill = (day: number) => {
    setCreateDay(Math.max(1, Math.min(monthDays.length, day)));
    setCreateOpen(true);
  };

  const save = async (commit: () => Promise<void>, failure: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await commit();
    } catch {
      pushToast(failure, 'error');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const updateRow = (id: string, fields: Partial<DailyReportRow>) => {
    setRemoteReports((rows) => rows?.map((row) => row.id === id ? { ...row, ...fields } : row) ?? null);
  };

  const handleQuickInlineReview = (row: DailyReportRow, comment = '已阅，按计划推进。') => {
    if (!canReviewRow(row) || row.reviewed) return;
    void save(async () => {
      if (remote) {
        const res = await dailyReportApi.reviewDailyReport(row.id, comment);
        if (!res.ok) {
          pushToast(res.status === 409 ? '日报已变更，请刷新后查看' : '批复失败，请重试', 'error');
          return;
        }
        updateRow(row.id, { ...res.data, readByOwner: false });
        pushToast('已批复', 'success');
      } else {
        reviewDailyReport(row.id, comment);
      }
      setReviewTarget(null);
      setReviewDraft('');
    }, '批复失败，请重试');
  };

  const handleConfirmRead = (row: DailyReportRow) => {
    if (reportKey(row) !== (remote ? user?.id : user?.name) || !row.reviewed || row.readByOwner) return;
    void save(async () => {
      if (!remote) return markDailyReportRead(row.id);
      const res = await dailyReportApi.markReadReceipt(row.id);
      if (!res.ok) throw new Error();
      updateRow(row.id, { readByOwner: true });
    }, '回执保存失败，请重试');
  };

  const canChangeStatus = (row: DailyReportRow) =>
    !remote || user?.isAdmin || reportKey(row) === (remote ? user?.id : user?.name);

  const handleToggleStatus = (row: DailyReportRow) => {
    if (!canChangeStatus(row)) return;
    void save(async () => {
      if (!remote) return toggleDailyReportStatus(row.id);
      const nextStatus = row.status === '已闭环' ? '存在未闭环' : '已闭环';
      const res = await dailyReportApi.toggleReportStatus(row.id, nextStatus);
      if (!res.ok) throw new Error();
      updateRow(row.id, { status: res.data.status });
    }, '状态更新失败，请重试');
  };

  const handleCreate = async () => {
    if (!plan.trim() || !result.trim()) {
      pushToast('请填写工作计划和工作结果', 'warning');
      return;
    }
    const dayStr = String(createDay).padStart(2, '0');
    const payload = {
      day: createDay,
      date: `${selectedMonth}-${dayStr}`,
      owner: user?.name || '王海洋',
      dept: user?.department || '销售一部（政企与制造）',
      workType,
      workMode,
      customerShort: customerShort.trim() || '内部事项',
      plan: plan.trim(),
      result: result.trim(),
      status: createStatus,
    };

    await save(async () => {
      if (remote) {
        const { data } = await dailyReportApi.createDailyReport(payload);
        setRemoteReports((prev) => [data, ...(prev ?? [])]);
        pushToast('日报已提交', 'success');
      } else {
        addDailyReport({ ...payload, reviewed: false, readByOwner: false });
      }
      setSelectedDept('全部部门');
      setSelectedOwner('全部成员');
      setSpotlight('all');
      setSelectedCell({ owner: payload.owner, ownerId: remote ? user?.id : undefined, day: createDay });
      setSelectedDay(null);
      setPlan('');
      setResult('');
      setCustomerShort('');
      setCreateStatus('已闭环');
      setCreateOpen(false);
    }, '日报提交失败，请重试');
  };

  const handleCreatePlan = async () => {
    if (!newPlanTitle.trim()) {
      pushToast('请填写计划标题', 'warning');
      return;
    }
    await save(async () => {
      const res = await dailyReportApi.createWorkPlan({
        title: newPlanTitle.trim(),
        owner: user?.name || '王海洋',
        dept: user?.department || '销售一部（政企与制造）',
        progress: newPlanProgress,
        targetMonth: selectedMonth,
      });
      setWorkPlans((prev) => [res.data, ...prev]);
      setNewPlanTitle('');
      setNewPlanProgress(30);
      setPlanCreateOpen(false);
      pushToast('工作计划已新增', 'success');
      setSelectedDept('全部部门');
      setSelectedOwner('全部成员');
    }, '计划保存失败，请重试');
  };

  const activeFillDay = selectedCell?.day ?? selectedDay ?? Math.min(new Date().getDate(), monthDays.length);
  const canFill = !selectedCell || reportKey(selectedCell) === (remote ? user?.id : user?.name);

  if (remote && !remoteReports) {
    return (
      <PageShell>
        <EmptyState
          title={loadFailed ? '日报加载失败' : '加载中…'}
          action={loadFailed && (
            <button type="button" className="oa-btn-ghost" onClick={() => setRetry((n) => n + 1)}>
              重试
            </button>
          )}
        />
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 单行筛选与快捷填报工具栏 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="daily-report-mode"
            value={viewMode}
            onChange={(v) => setViewMode(v as 'matrix' | 'plan')}
            options={[
              { value: 'matrix', label: '工作日报总览', count: monthScopedReports.length },
              {
                value: 'plan',
                label: '工作计划',
                count: filteredPlans.length,
              },
            ]}
          />

          {/* 成熟 antd 月份选择器 + 前后月快速翻切 */}
          <div className="inline-flex h-8 items-center rounded-lg border border-[#CBD5E1] bg-white">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="上一月"
              className="flex h-full w-7 items-center justify-center rounded-l-lg text-slate-400 transition hover:bg-[#F8FAFC] hover:text-slate-700"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <div className="border-x border-[#EDF2F7] px-0.5">
              <NativeDatePicker
                picker="month"
                size="small"
                variant="borderless"
                allowClear={false}
                format="YYYY-MM"
                value={selectedMonthDate}
                onChange={(date) => {
                  if (!date) return;
                  const nextYm = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
                  setSelectedMonth(nextYm);
                  setSelectedCell(null);
                  setSelectedDay(null);
                }}
                style={{ width: 108, fontSize: 12 }}
              />
            </div>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="下一月"
              className="flex h-full w-7 items-center justify-center rounded-r-lg text-slate-400 transition hover:bg-[#F8FAFC] hover:text-slate-700"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 成熟 antd 部门搜索选择 */}
          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            value={selectedDept}
            options={allDeptOptions}
            onChange={(val) => {
              setSelectedDept(val);
              setSelectedOwner('全部成员');
              setSelectedCell(null);
            }}
            style={{ minWidth: 162, height: 32 }}
          />

          {/* 成熟 antd 成员搜索选择 */}
          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            value={selectedOwner}
            options={ownerSelectOptions}
            onChange={(val) => {
              setSelectedOwner(val);
              setSelectedCell(null);
            }}
            style={{ minWidth: 146, height: 32 }}
          />
        </div>

        <div className="flex items-center gap-2">
          {viewMode === 'plan' ? (
            <button
              type="button"
              onClick={() => setPlanCreateOpen(true)}
              className="oa-btn-brand h-8 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新建计划
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openQuickFill(activeFillDay)}
              className="oa-btn-brand h-8 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增日报
            </button>
          )}
        </div>
      </FilterToolbar>

      <MetricBand cols={4}>
        <MetricTile
          label="当月累计日报"
          value={monthScopedReports.length}
          unit="条"
          subLabel={`覆盖 ${deptGroups.reduce((s, g) => s + g.members.length, 0)} 名成员`}
          icon={<CalendarDays className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="待批复日报"
          value={unreviewedTotal}
          unit="条"
          subLabel={
            spotlight === 'unreviewed'
              ? '已聚焦待批复'
              : unreviewedTotal > 0
              ? `占当月日报 ${Math.round((unreviewedTotal / Math.max(monthScopedReports.length, 1)) * 100)}%`
              : '当月已全部批复'
          }
          icon={<MessageSquareText className="h-3.5 w-3.5" />}
          tone={unreviewedTotal > 0 ? 'rose' : 'emerald'}
          highlight={spotlight === 'unreviewed'}
          onClick={() => {
            setSelectedCell(null);
            setSelectedDay(null);
            setSpotlight((prev) => (prev === 'unreviewed' ? 'all' : 'unreviewed'));
          }}
        />
        <MetricTile
          label="批复覆盖率"
          value={`${reviewRate}%`}
          progress={reviewRate}
          subLabel={`已批复 ${reviewedTotal} 条`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="现场上门拜访"
          value={onsiteTotal}
          unit="次"
          subLabel={monthScopedReports.length ? `占当月日报 ${onsitePct}%` : '当月暂无记录'}
          icon={<ClipboardList className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      {viewMode === 'matrix' && (
        <div className="space-y-4 px-4 pb-6 lg:px-6">
          {/* 上半区：31 天二维批复热力矩阵 */}
          <RefinedReportMatrix
            month={selectedMonth}
            days={monthDays}
            groups={deptGroups}
            reports={monthScopedReports}
            currentUserKey={remote ? user?.id : user?.name}
            selectedCell={selectedCell}
            selectedDay={selectedDay}
            spotlight={spotlight}
            onSpotlightChange={(value) => {
              setSelectedCell(null);
              setSelectedDay(null);
              setSpotlight(value);
            }}
            onSelectCell={handleSelectCell}
            onSelectDay={handleSelectDay}
            onQuickFill={openQuickFill}
          />

          {/* 下半区：联动日报明细与主管行内一键批复 */}
          <div ref={detailSectionRef} className="scroll-mt-4">
          <SurfaceCard
            title={
              selectedCell
                ? `${selectedMonth}-${String(selectedCell.day).padStart(2, '0')} · ${selectedCell.owner} 日报明细`
                : selectedDay !== null
                ? `${selectedMonth}-${String(selectedDay).padStart(2, '0')} · 全员日报明细`
                : spotlight === 'unreviewed'
                ? '待批复日报明细'
                : spotlight === 'reviewed'
                ? '已批复日报明细'
                : '当月全部日报明细'
            }
            badge={`${activeDetailRows.length} 条`}
            icon={<ClipboardList className="h-3.5 w-3.5" />}
            tone="emerald"
            extra={
              selectedCell || selectedDay !== null ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => shiftActiveDay(-1)}
                    className="oa-btn-ghost h-7 px-2 text-[11px]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    上一天
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftActiveDay(1)}
                    className="oa-btn-ghost h-7 px-2 text-[11px]"
                  >
                    下一天
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!canFill}
                    onClick={() => openQuickFill(activeFillDay)}
                    className="oa-btn-brand h-7 px-2.5 text-[11px]"
                  >
                    <Plus className="h-3 w-3" />
                    当日补填
                  </button>
                </div>
              ) : spotlight !== 'all' ? (
                <button
                  type="button"
                  onClick={() => setSpotlight('all')}
                  className="text-xs font-medium text-[#2356D8] hover:underline"
                >
                  显示全部
                </button>
              ) : null
            }
            noPadding
          >
            <div className="overflow-x-auto">
              <table className="oa-table min-w-[880px] text-xs">
                <thead>
                  <tr>
                    <th className="pl-5 pr-3 py-2.5">编码</th>
                    <th className="px-3 py-2.5">执行人</th>
                    <th className="px-3 py-2.5">工作类型</th>
                    <th className="px-3 py-2.5">工作方式</th>
                    <th className="px-3 py-2.5">客户简称</th>
                    <th className="px-3 py-2.5">工作计划</th>
                    <th className="px-3 py-2.5">工作结果与批复意见</th>
                    <th className="px-3 py-2.5">完成状态</th>
                    <th className="px-3 py-2.5">批复状态</th>
                    <th className="pl-3 pr-5 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDetailRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-10 text-center">
                        <div className="flex flex-col items-center gap-2.5">
                          <ReportStatusBadge value="未填" />
                          <div className="text-xs text-slate-500">
                            {selectedCell
                              ? `${selectedCell.owner} 在 ${selectedMonth}-${String(selectedCell.day).padStart(2, '0')} 暂无日报记录`
                              : '当前筛选条件下暂无日报记录'}
                          </div>
                          <button
                            type="button"
                            disabled={!canFill}
                            onClick={() => openQuickFill(activeFillDay)}
                            className="oa-btn-brand h-8 px-3 text-xs"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            补填 {selectedMonth}-{String(activeFillDay).padStart(2, '0')} 日报
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    activeDetailRows.map((row) => {
                      const allowReview = canReviewRow(row);
                      const isOwnRow = reportKey(row) === (remote ? user?.id : user?.name);
                      return (
                        <tr key={row.id} className="oa-row">
                          <td className="whitespace-nowrap pl-5 pr-3 py-3 font-mono text-[11px] text-[#1D46B8]">
                            {row.code}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <AvatarChip name={row.owner} showName size="sm" />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                                WORK_TYPE_STYLE[row.workType] || WORK_TYPE_STYLE['内部协同']
                              }`}
                            >
                              {row.workType}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-slate-600">{row.workMode}</td>
                          <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-900">
                            {row.customerShort}
                          </td>
                          <td className="max-w-[195px] px-3 py-3 text-slate-600">{row.plan}</td>
                          <td className="max-w-[260px] px-3 py-3">
                            <div className="text-slate-800">{row.result}</div>
                            {row.reviewComment && (
                              <div className="mt-1 rounded bg-emerald-50/80 px-2 py-1 text-[11px] text-[#0F8A5F] ring-1 ring-emerald-200/70">
                                {row.reviewer || '主管'}批复：{row.reviewComment}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <button
                              type="button"
                              disabled={saving || !canChangeStatus(row)}
                              onClick={() => handleToggleStatus(row)}
                              title={canChangeStatus(row) ? '切换完成状态' : undefined}
                            >
                              <ReportStatusBadge
                                value={row.status === '已闭环' ? '已完成' : '跟进中'}
                              />
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <div className="flex flex-col items-start gap-1">
                              <ReportStatusBadge value={row.reviewed ? '已批复' : '待批复'} />
                              {row.reviewed &&
                                (row.readByOwner ? (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                    已阅回执
                                  </span>
                                ) : (
                                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-[#B45309]">
                                    待本人查阅
                                  </span>
                                ))}
                            </div>
                          </td>
                          <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                            {allowReview ? (
                              row.reviewed ? (
                                <span className="text-xs text-slate-400">已批复</span>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <ActionPill
                                    variant="brand"
                                    disabled={saving}
                                    onClick={() => handleQuickInlineReview(row)}
                                  >
                                    <Check className="h-3 w-3" />
                                    一键批复
                                  </ActionPill>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReviewTarget(row);
                                      setReviewDraft(row.reviewComment || '');
                                    }}
                                    title="填写详细批复意见"
                                    className="inline-flex h-7 items-center rounded-lg border border-[#DCE3EE] bg-white px-2 text-[11px] font-medium text-slate-600 transition hover:border-[#93B4FD] hover:text-[#2356D8]"
                                  >
                                    写评语
                                  </button>
                                </div>
                              )
                            ) : isOwnRow && row.reviewed && !row.readByOwner ? (
                              <ActionPill variant="brand" disabled={saving} onClick={() => handleConfirmRead(row)}>
                                确认已阅
                              </ActionPill>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {isOwnRow ? '本人日报' : '仅查看'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <TableFooter total={activeDetailRows.length} />
          </SurfaceCard>
          </div>
        </div>
      )}

      {viewMode === 'plan' && (
        <div className="space-y-4 px-4 pb-6 lg:px-6">
          {/* 月度重点工作计划 */}
          <SurfaceCard
            title="月度重点工作计划"
            badge={`${filteredPlans.length} 项`}
            icon={<ClipboardList className="h-3.5 w-3.5" />}
            tone="brand"
            noPadding
            className="isolate"
          >
            <div className="overflow-x-auto">
              <table className="oa-table text-xs">
                <thead>
                  <tr>
                    <th className="pl-5 pr-3 py-2.5">编号</th>
                    <th className="px-3 py-2.5">计划标题</th>
                    <th className="px-3 py-2.5">负责人</th>
                    <th className="px-3 py-2.5">部门</th>
                    <th className="px-3 py-2.5">完成进度</th>
                    <th className="px-3 py-2.5">状态</th>
                    <th className="pl-3 pr-5 py-2.5 text-right">创建日期</th>
                  </tr>
                </thead>
                <tbody>
                  {planFailed ? (
                    <TableEmptyState colSpan={7} title="计划加载失败" onReset={() => setRetry((n) => n + 1)} />
                  ) : filteredPlans.length === 0 ? (
                    <TableEmptyState colSpan={7} title="当月暂无重点工作计划" />
                  ) : (
                    filteredPlans.map((wp) => (
                      <tr
                        key={wp.id}
                        className="transition-colors duration-100 hover:bg-[#F5F8FF]"
                      >
                        <td className="whitespace-nowrap pl-5 pr-3 py-3 font-mono text-[11px] text-[#1D46B8]">
                          {wp.docNo}
                        </td>
                        <td className="px-3 py-3 font-semibold text-slate-900">{wp.title}</td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <AvatarChip name={wp.owner} showName size="sm" />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-600">{wp.dept}</td>
                        <td className="w-40 px-3 py-3">
                          <ProgressBar
                            value={wp.progress}
                            tone={wp.progress >= 100 ? 'emerald' : 'brand'}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <ReportStatusBadge value={wp.status} />
                        </td>
                        <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right tabular-nums text-slate-400">
                          {wp.createdAt ? String(wp.createdAt).slice(0, 10) : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TableFooter total={filteredPlans.length} />
          </SurfaceCard>

          {/* 日报跟进中事项 */}
          <SurfaceCard
            title="跟进中工作事项"
            badge={`${ongoingFollowups.length} 项`}
            icon={<Activity className="h-3.5 w-3.5" />}
            tone="brand"
            noPadding
            className="isolate"
          >
            <div className="overflow-x-auto">
              <table className="oa-table text-xs">
                <thead>
                  <tr>
                    <th className="pl-5 pr-3 py-2.5">日期</th>
                    <th className="px-3 py-2.5">负责人</th>
                    <th className="px-3 py-2.5">客户</th>
                    <th className="px-3 py-2.5">计划内容</th>
                    <th className="px-3 py-2.5">当前进展</th>
                    <th className="px-3 py-2.5">状态</th>
                    <th className="pl-3 pr-5 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {ongoingFollowups.length === 0 ? (
                    <TableEmptyState colSpan={7} title="当前筛选下暂无跟进中事项" />
                  ) : (
                    ongoingFollowups.map((r) => (
                      <tr
                        key={r.id}
                        className="transition-colors duration-100 hover:bg-[#F5F8FF]"
                      >
                        <td className="whitespace-nowrap pl-5 pr-3 py-3 tabular-nums text-slate-500">
                          {r.date}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <AvatarChip name={r.owner} showName size="sm" />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-900">
                          {r.customerShort}
                        </td>
                        <td className="px-3 py-3 text-slate-700">{r.plan}</td>
                        <td className="px-3 py-3 text-slate-500">{r.result}</td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <ReportStatusBadge value="跟进中" />
                        </td>
                        <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                          {canChangeStatus(r) && <ActionPill variant="brand" disabled={saving} onClick={() => handleToggleStatus(r)}>
                            <Check className="h-3 w-3" />
                            标记完成
                          </ActionPill>}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TableFooter total={ongoingFollowups.length} />
          </SurfaceCard>
        </div>
      )}

      {/* 主管批复意见弹窗 */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => !saving && setReviewTarget(null)}
        title={reviewTarget ? `批复日报 · ${reviewTarget.owner}（${reviewTarget.date}）` : ''}
        footer={
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => setReviewTarget(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                if (!reviewTarget) return;
                handleQuickInlineReview(
                  reviewTarget,
                  reviewDraft.trim() || '已阅，按计划推进。'
                );
              }}
              className="oa-btn-brand text-xs"
            >
              提交批复
            </button>
          </>
        }
      >
        {reviewTarget && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="font-semibold text-slate-900">
                {reviewTarget.customerShort} · {reviewTarget.workType}（{reviewTarget.workMode}）
              </div>
              <div className="mt-1 text-slate-600">计划：{reviewTarget.plan}</div>
              <div className="mt-1 text-slate-700">成果：{reviewTarget.result}</div>
            </div>
            <div>
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {QUICK_REVIEW_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReviewDraft(preset)}
                    className="rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FF]"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <label className="mb-1.5 block font-medium text-slate-600">批复指导意见</label>
              <textarea
                rows={3}
                value={reviewDraft}
                onChange={(e) => setReviewDraft(e.target.value)}
                placeholder="输入具体指导意见"
                className="oa-input"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* 新增/补填日报抽屉 */}
      <Drawer
        open={createOpen}
        onClose={() => !saving && setCreateOpen(false)}
        title={`填报工作日报（${selectedMonth}-${String(createDay).padStart(2, '0')}）`}
        badge={
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
            {workType}
          </span>
        }
        tone="brand"
        widthClass="max-w-lg"
        footer={
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setCreateOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCreate()}
              className="oa-btn-brand text-xs"
            >
              提交日报
            </button>
          </div>
        }
      >
        <DrawerSection
          title="工作与成果填报"
          icon={<ClipboardList className="h-3.5 w-3.5" />}
          tone="brand"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">填报日期</label>
                <select
                  value={createDay}
                  onChange={(e) => setCreateDay(Number(e.target.value))}
                  className="oa-input tabular-nums"
                >
                  {monthDays.map((d) => (
                    <option key={d.day} value={d.day}>
                      {d.dateStr} (周{d.weekdayLabel})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">工作类型</label>
                <select
                  value={workType}
                  onChange={(e) => setWorkType(e.target.value as DailyReportRow['workType'])}
                  className="oa-input"
                >
                  <option value="客户拜访">客户拜访</option>
                  <option value="方案交流">方案交流</option>
                  <option value="商务谈判">商务谈判</option>
                  <option value="客户经营">客户经营</option>
                  <option value="项目交付">项目交付</option>
                  <option value="内部协同">内部协同</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">工作方式</label>
                <select
                  value={workMode}
                  onChange={(e) => setWorkMode(e.target.value as DailyReportRow['workMode'])}
                  className="oa-input"
                >
                  <option value="现场上门">现场上门</option>
                  <option value="远程会议">远程会议</option>
                  <option value="电话沟通">电话沟通</option>
                  <option value="驻场实施">驻场实施</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">关联客户简称</label>
                <input
                  value={customerShort}
                  onChange={(e) => setCustomerShort(e.target.value)}
                  placeholder="如：思乐数据 / 华强智造"
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">完成状态</label>
                <select
                  value={createStatus}
                  onChange={(e) => setCreateStatus(e.target.value as DailyReportRow['status'])}
                  className="oa-input"
                >
                  <option value="已闭环">已完成</option>
                  <option value="存在未闭环">跟进中</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">工作计划 *</label>
              <textarea
                rows={2}
                value={plan}
                onChange={(e) => setPlan(e.target.value)}
                placeholder="填写当日拜访或推进目标"
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">工作结果 *</label>
              <textarea
                rows={3}
                value={result}
                onChange={(e) => setResult(e.target.value)}
                placeholder="填写客户反馈、进展结论及下一步安排"
                className="oa-input"
              />
            </div>
          </div>
        </DrawerSection>
      </Drawer>

      {/* 新建工作计划弹窗 */}
      <Modal
        open={planCreateOpen}
        onClose={() => !saving && setPlanCreateOpen(false)}
        title={`新建工作计划（${selectedMonth}）`}
        footer={
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => setPlanCreateOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCreatePlan()}
              className="oa-btn-brand text-xs"
            >
              保存计划
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">计划标题 *</label>
            <input
              value={newPlanTitle}
              onChange={(e) => setNewPlanTitle(e.target.value)}
              placeholder="如：大客户年底续费与回款攻坚"
              className="oa-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">
              初始进度（{newPlanProgress}%）
            </label>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={newPlanProgress}
              onChange={(e) => setNewPlanProgress(Number(e.target.value))}
              className="w-full accent-[#2356D8]"
            />
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
