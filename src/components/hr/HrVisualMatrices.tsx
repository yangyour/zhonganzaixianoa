import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  CalendarDays,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileBadge2,
  Plus,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import {
  HR_HSCROLL_TABS_CLS,
  HR_PILL_INLINE_CLS,
  HrHScrollFade,
} from '@/components/hr/HrMobileKit';
import { TrackLevelChip } from '@/components/hr/HrVizWidgets';
import { BulletBar, RingGauge } from '@/components/ui/DataVizKit';
import { ActionPill, AvatarChip, SegmentedTabs } from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';
import { BRAND_CONFIG } from '@/config/brand';
import type {
  EmployeeCertificate,
  HrAttendanceSummary,
  HrCandidateRecord,
  HrCandidateStage,
  HrEmployeeArchive,
  HrLeaveRequest,
  HrRoleTrack,
} from '@/types/hr';

/* ============================================================================
 * 1. 全员月度假勤热力日历矩阵（静谧常态 + 高对比外勤/重保 + 周分隔线 + 每日汇总行）
 * ========================================================================== */
type AttendanceCellKind = 'normal' | 'onsite' | 'overtime' | 'leave';
type AttendanceSpotlight = 'all' | AttendanceCellKind;

interface AttendanceDayMeta {
  idx: number;
  day: number;
  dateStr: string;
  weekday: string;
  isToday: boolean;
}

const DEC_2026_WORKDAYS: AttendanceDayMeta[] = [
  { idx: 0, day: 1, dateStr: '2026-12-01', weekday: '二', isToday: false },
  { idx: 1, day: 2, dateStr: '2026-12-02', weekday: '三', isToday: false },
  { idx: 2, day: 3, dateStr: '2026-12-03', weekday: '四', isToday: false },
  { idx: 3, day: 4, dateStr: '2026-12-04', weekday: '五', isToday: false },
  { idx: 4, day: 7, dateStr: '2026-12-07', weekday: '一', isToday: false },
  { idx: 5, day: 8, dateStr: '2026-12-08', weekday: '二', isToday: false },
  { idx: 6, day: 9, dateStr: '2026-12-09', weekday: '三', isToday: false },
  { idx: 7, day: 10, dateStr: '2026-12-10', weekday: '四', isToday: false },
  { idx: 8, day: 11, dateStr: '2026-12-11', weekday: '五', isToday: false },
  { idx: 9, day: 14, dateStr: '2026-12-14', weekday: '一', isToday: false },
  { idx: 10, day: 15, dateStr: '2026-12-15', weekday: '二', isToday: false },
  { idx: 11, day: 16, dateStr: '2026-12-16', weekday: '三', isToday: false },
  { idx: 12, day: 17, dateStr: '2026-12-17', weekday: '四', isToday: false },
  { idx: 13, day: 18, dateStr: '2026-12-18', weekday: '五', isToday: false },
  { idx: 14, day: 21, dateStr: '2026-12-21', weekday: '一', isToday: false },
  { idx: 15, day: 22, dateStr: '2026-12-22', weekday: '二', isToday: false },
  { idx: 16, day: 23, dateStr: '2026-12-23', weekday: '三', isToday: false },
  { idx: 17, day: 24, dateStr: '2026-12-24', weekday: '四', isToday: false },
  { idx: 18, day: 25, dateStr: '2026-12-25', weekday: '五', isToday: true },
  { idx: 19, day: 28, dateStr: '2026-12-28', weekday: '一', isToday: false },
  { idx: 20, day: 29, dateStr: '2026-12-29', weekday: '二', isToday: false },
  { idx: 21, day: 30, dateStr: '2026-12-30', weekday: '三', isToday: false },
  { idx: 22, day: 31, dateStr: '2026-12-31', weekday: '四', isToday: false },
];

const ATT_CELL_STYLE: Record<
  AttendanceCellKind,
  { label: string; dot: string; tile: string; badge: string; short: string }
> = {
  normal: {
    label: '正常在岗',
    dot: 'bg-[#0F8A5F]',
    tile: 'bg-emerald-50/85 ring-1 ring-inset ring-emerald-200/75 hover:bg-emerald-100 hover:ring-emerald-300',
    badge: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
    short: '',
  },
  onsite: {
    label: '客户现场外勤',
    dot: 'bg-[#2356D8]',
    tile: 'bg-[#2356D8] text-white shadow-[0_1px_2px_rgba(35,86,216,0.28)] hover:bg-[#1B44B0]',
    badge: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    short: '外',
  },
  overtime: {
    label: '项目重保/加班',
    dot: 'bg-[#4338CA]',
    tile: 'bg-[#4338CA] text-white shadow-[0_1px_2px_rgba(67,56,202,0.28)] hover:bg-[#3730A3]',
    badge: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
    short: '保',
  },
  leave: {
    label: '请休假/异常',
    dot: 'bg-[#D97706]',
    tile: 'bg-[#D97706] text-white shadow-[0_1px_2px_rgba(217,119,6,0.28)] hover:bg-[#B45309]',
    badge: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
    short: '假',
  },
};

export interface AttendanceMatrixRow extends HrAttendanceSummary {
  onsiteDays: number;
  rate: number;
}

interface AttTipState {
  empName: string;
  dept: string;
  track: HrRoleTrack;
  day: AttendanceDayMeta;
  kind: AttendanceCellKind;
  detail: string;
  rect: DOMRect;
}

function buildEmployee23DayCells(
  row: AttendanceMatrixRow,
  requests: HrLeaveRequest[]
): { kind: AttendanceCellKind; detail: string }[] {
  const seed = Number(row.empId.replace(/\D/g, '')) || 1;
  const cells: { kind: AttendanceCellKind; detail: string }[] = DEC_2026_WORKDAYS.map(() => ({
    kind: 'normal',
    detail: '9:00 正常打卡 · 满勤在岗',
  }));

  const onsiteTarget = Math.min(12, Math.max(0, Math.round(row.onsiteDays)));
  for (let k = 0; k < onsiteTarget; k++) {
    const pos = (seed * 3 + k * 2) % 23;
    cells[pos] = {
      kind: 'onsite',
      detail:
        row.track === '交付售后'
          ? '客户机房现场驻点实施与巡检'
          : row.track === '售前方案'
          ? '客户现场架构交流与 POC 演示'
          : '重点客户上门拜访与商机推进',
    };
  }

  const otDays = Math.min(5, Math.floor(row.overtimeHours / 6));
  for (let k = 0; k < otDays; k++) {
    const pos = (seed * 5 + k * 4 + 3) % 23;
    cells[pos] = {
      kind: 'overtime',
      detail: `重保值守与专项攻坚（本月累计 ${row.overtimeHours} 小时）`,
    };
  }

  const leaveCount = Math.min(3, Math.ceil(row.leaveDays) + row.lateCount);
  for (let k = 0; k < leaveCount; k++) {
    const pos = (19 + seed + k * 2) % 23;
    cells[pos] = {
      kind: 'leave',
      detail: row.leaveDays > 0 ? '已审批年假 / 调休备案' : '外勤途中报备晚到',
    };
  }

  requests
    .filter((r) => r.empName === row.empName)
    .forEach((r) => {
      const idx = DEC_2026_WORKDAYS.findIndex(
        (d) => d.dateStr >= r.startDate && d.dateStr <= r.endDate
      );
      if (idx >= 0) {
        const kind: AttendanceCellKind =
          r.type === '客户现场驻场'
            ? 'onsite'
            : r.type === '周末重保加班'
            ? 'overtime'
            : 'leave';
        cells[idx] = { kind, detail: `${r.type} · ${r.reason}` };
      }
    });

  return cells;
}

const AttendanceCellTooltip: React.FC<{ tip: AttTipState }> = ({ tip }) => {
  const width = 264;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const left = Math.max(12, Math.min(vw - width - 12, tip.rect.left + tip.rect.width / 2 - width / 2));
  const placeBelow = tip.rect.top < 140;
  const top = placeBelow ? tip.rect.bottom + 8 : tip.rect.top - 8;
  const meta = ATT_CELL_STYLE[tip.kind];

  return createPortal(
    <motion.div
      initial={{ opacity: 0, y: placeBelow ? -4 : 4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13 }}
      style={{
        position: 'fixed',
        left,
        top,
        width,
        transform: placeBelow ? 'translateY(0)' : 'translateY(-100%)',
        zIndex: 80,
      }}
      className="pointer-events-none rounded-xl border border-[#DCE3EE] bg-white/95 p-3 text-xs shadow-[0_12px_32px_rgba(15,23,42,0.14)] backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
          <span>{tip.empName}</span>
          <span className="font-mono text-[11px] font-normal text-slate-400">
            12/{tip.day.day} 周{tip.day.weekday}
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${meta.badge}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
          {meta.label}
        </span>
      </div>
      <div className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{tip.detail}</div>
      <div className="mt-1.5 border-t border-[#EDF2F7] pt-1.5 text-[10.5px] text-slate-400">
        {tip.dept} · 点击格子登记当日外勤/假勤
      </div>
    </motion.div>,
    document.body
  );
};

const ATT_WEEK_GROUPS = [
  { key: 'w1', label: '第1周', range: '12/1-4', indices: [0, 1, 2, 3] },
  { key: 'w2', label: '第2周', range: '12/7-11', indices: [4, 5, 6, 7, 8] },
  { key: 'w3', label: '第3周', range: '12/14-18', indices: [9, 10, 11, 12, 13] },
  { key: 'w4', label: '第4周', range: '12/21-25', indices: [14, 15, 16, 17, 18] },
  { key: 'w5', label: '第5周', range: '12/28-31', indices: [19, 20, 21, 22] },
] as const;

export const AttendanceCalendarMatrix: React.FC<{
  rows: AttendanceMatrixRow[];
  leaveRequests: HrLeaveRequest[];
  onOpenEmployee: (empName: string) => void;
  onQuickRegister: (dateStr: string) => void;
}> = ({ rows, leaveRequests, onOpenEmployee, onQuickRegister }) => {
  const { isMobile } = useViewport();
  const [spotlight, setSpotlight] = useState<AttendanceSpotlight>('all');
  const [mobileWeek, setMobileWeek] = useState<string>('w4');
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [tip, setTip] = useState<AttTipState | null>(null);

  const cellMap = useMemo(() => {
    const map = new Map<string, { kind: AttendanceCellKind; detail: string }[]>();
    rows.forEach((r) => map.set(r.empId, buildEmployee23DayCells(r, leaveRequests)));
    return map;
  }, [rows, leaveRequests]);

  const deptGroups = useMemo(() => {
    const gMap = new Map<string, AttendanceMatrixRow[]>();
    rows.forEach((r) => {
      const list = gMap.get(r.dept) || [];
      list.push(r);
      gMap.set(r.dept, list);
    });
    return Array.from(gMap.entries()).map(([dept, members]) => ({ dept, members }));
  }, [rows]);

  const { summaryCounts, dailyActiveCounts } = useMemo(() => {
    const counts = { normal: 0, onsite: 0, overtime: 0, leave: 0 };
    const daily = Array(DEC_2026_WORKDAYS.length).fill(0);
    cellMap.forEach((list) => {
      list.forEach((c, idx) => {
        counts[c.kind] += 1;
        if (c.kind === 'onsite' || c.kind === 'overtime') {
          daily[idx] += 1;
        }
      });
    });
    return { summaryCounts: counts, dailyActiveCounts: daily };
  }, [cellMap]);

  const allCollapsed = deptGroups.length > 0 && deptGroups.every((g) => collapsedDepts[g.dept]);
  const activeWeekMeta = ATT_WEEK_GROUPS.find((w) => w.key === mobileWeek) || ATT_WEEK_GROUPS[3];
  const mobileWeekDays = activeWeekMeta.indices.map((i) => DEC_2026_WORKDAYS[i]);

  return (
    <div className="mx-3 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:mx-4 lg:mx-6">
      {/* 矩阵顶栏与聚光聚焦器 */}
      <div className="flex flex-col gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC]/85 px-3.5 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/75">
              <CalendarDays className="h-3.5 w-3.5" />
            </span>
            <span className="truncate text-[13px] font-semibold text-slate-900 sm:text-[13.5px]">
              2026 年 12 月出勤与外勤日历矩阵
            </span>
            <span className="shrink-0 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] tabular-nums">
              {rows.length}人 × 23日
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const next: Record<string, boolean> = {};
              if (!allCollapsed) deptGroups.forEach((g) => (next[g.dept] = true));
              setCollapsedDepts(next);
            }}
            title={allCollapsed ? '展开全部部门' : '收起全部部门'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-500 transition hover:text-[#2356D8] lg:hidden"
          >
            {allCollapsed ? (
              <ChevronsUpDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronsDownUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-wrap lg:overflow-visible lg:pb-0">
          {(
            [
              { key: 'all', label: '全部', count: rows.length * 23, dot: 'bg-slate-400' },
              { key: 'normal', label: '正常', count: summaryCounts.normal, dot: 'bg-[#0F8A5F]' },
              { key: 'onsite', label: '外勤', count: summaryCounts.onsite, dot: 'bg-[#2356D8]' },
              { key: 'overtime', label: '重保', count: summaryCounts.overtime, dot: 'bg-[#4338CA]' },
              { key: 'leave', label: '休假', count: summaryCounts.leave, dot: 'bg-[#D97706]' },
            ] as const
          ).map((opt) => {
            const active = spotlight === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => setSpotlight(opt.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium transition active:scale-[0.97] ${
                  active
                    ? 'bg-[#2356D8] text-white shadow-[0_1px_2px_rgba(35,86,216,0.25)]'
                    : 'bg-white text-slate-600 ring-1 ring-inset ring-[#E2E8F0] hover:border-[#2356D8] hover:text-slate-900'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-white' : opt.dot}`} />
                <span>{opt.label}</span>
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    active ? 'text-white/85' : 'text-slate-400'
                  }`}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              const next: Record<string, boolean> = {};
              if (!allCollapsed) deptGroups.forEach((g) => (next[g.dept] = true));
              setCollapsedDepts(next);
            }}
            title={allCollapsed ? '展开全部部门' : '收起全部部门'}
            className="ml-1 hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-500 transition hover:text-[#2356D8] lg:inline-flex"
          >
            {allCollapsed ? (
              <ChevronsUpDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronsDownUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* 手机端 (<768px)：按周快速切换 + 零爆宽 5 日大触控格子矩阵 */}
      {isMobile ? (
        <div className="p-3">
          <SegmentedTabs
            layoutId="hr-att-matrix-week-tabs"
            value={mobileWeek}
            onChange={setMobileWeek}
            className={`mb-3 w-full ${HR_HSCROLL_TABS_CLS}`}
            options={ATT_WEEK_GROUPS.map((w) => ({
              value: w.key,
              label: `${w.label} (${w.range})`,
            }))}
          />
          <div className="overflow-hidden rounded-lg border border-[#E2E8F0]">
            <div
              className="grid items-center border-b border-[#DCE3EE] bg-[#FAFBFD] px-2.5 py-2 text-[10.5px] font-semibold text-slate-400"
              style={{
                gridTemplateColumns: `112px repeat(${mobileWeekDays.length}, minmax(0, 1fr))`,
              }}
            >
              <div className="text-slate-500">成员</div>
              {mobileWeekDays.map((d) => (
                <div
                  key={d.dateStr}
                  className={`flex flex-col items-center leading-tight tabular-nums ${
                    d.isToday ? 'text-[#2356D8]' : ''
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10.5px] ${
                      d.isToday ? 'bg-[#2356D8] font-bold text-white' : 'text-slate-700'
                    }`}
                  >
                    {d.day}
                  </span>
                  <span className="mt-0.5 text-[9.5px] font-normal">周{d.weekday}</span>
                </div>
              ))}
            </div>

            <div className="divide-y divide-[#EDF2F7]">
              {deptGroups.map(({ dept, members }) => {
                const collapsed = Boolean(collapsedDepts[dept]);
                return (
                  <div key={dept}>
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      onClick={() =>
                        setCollapsedDepts((prev) => ({ ...prev, [dept]: !prev[dept] }))
                      }
                      className="flex w-full items-center justify-between bg-[#F8FAFC] px-3 py-1.5 text-left text-[11px] font-semibold text-slate-600"
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <ChevronRight
                          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                            collapsed ? '' : 'rotate-90'
                          }`}
                        />
                        <span className="truncate">{dept.replace(/（.*?）/g, '')}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] font-normal text-slate-400 tabular-nums">
                        {members.length}人 · {members.reduce((s, m) => s + m.onsiteDays, 0)}d外勤
                      </span>
                    </button>

                    {!collapsed &&
                      members.map((row) => {
                        const days = cellMap.get(row.empId) || [];
                        return (
                          <div
                            key={row.empId}
                            className="grid items-center border-t border-[#F1F5F9] px-2.5 py-2"
                            style={{
                              gridTemplateColumns: `112px repeat(${mobileWeekDays.length}, minmax(0, 1fr))`,
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => onOpenEmployee(row.empName)}
                              className="flex min-w-0 items-center gap-1.5 text-left"
                            >
                              <AvatarChip name={row.empName} size="sm" />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-slate-800">
                                  {row.empName}
                                </div>
                                <div className="font-mono text-[9.5px] text-slate-400 tabular-nums">
                                  {row.onsiteDays}d / {row.overtimeHours}h
                                </div>
                              </div>
                            </button>

                            {mobileWeekDays.map((d) => {
                              const cell = days[d.idx] || { kind: 'normal' as const, detail: '正常在岗' };
                              const style = ATT_CELL_STYLE[cell.kind];
                              const dimmed = spotlight !== 'all' && spotlight !== cell.kind;
                              return (
                                <div key={d.dateStr} className="flex justify-center px-0.5">
                                  <button
                                    type="button"
                                    onClick={() => onQuickRegister(d.dateStr)}
                                    aria-label={`${row.empName} 12/${d.day} ${style.label}`}
                                    className={`flex h-8 w-8 items-center justify-center rounded-md text-[11px] font-bold transition active:scale-95 ${
                                      style.tile
                                    } ${dimmed ? 'opacity-15' : 'opacity-100'} ${
                                      d.isToday ? 'ring-2 ring-[#2356D8] ring-offset-1' : ''
                                    }`}
                                  >
                                    {cell.kind === 'normal' ? (
                                      <span className="h-2 w-2 rounded-full bg-[#0F8A5F]/65" />
                                    ) : (
                                      style.short
                                    )}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
      /* 平板与桌面端 (>=768px)：冻结左侧成员列 + 23 日完整矩阵 */
      <div className="overflow-x-auto">
        <div className="min-w-[960px] text-xs">
          {/* 日期表头（含每周一自然分组竖线） */}
          <div className="grid grid-cols-[176px_repeat(23,minmax(0,1fr))_78px] items-center border-b border-[#DCE3EE] bg-[#FAFBFD] pr-3 text-[10.5px] font-semibold text-slate-400 lg:grid-cols-[196px_repeat(23,minmax(0,1fr))_78px]">
            <div className="sticky left-0 z-10 bg-[#FAFBFD] py-2 pl-5 pr-2 text-slate-500 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:shadow-none">
              部门 / 成员
            </div>
            {DEC_2026_WORKDAYS.map((d) => {
              const isWeekStart = d.weekday === '一' && d.idx > 0;
              return (
                <div
                  key={d.dateStr}
                  className={`flex flex-col items-center py-2 leading-tight tabular-nums ${
                    isWeekStart ? 'border-l border-[#E2E8F0]' : ''
                  } ${d.isToday ? 'text-[#2356D8]' : ''}`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10.5px] ${
                      d.isToday ? 'bg-[#2356D8] font-bold text-white shadow-sm' : 'text-slate-700'
                    }`}
                  >
                    {d.day}
                  </span>
                  <span className="mt-0.5 text-[9.5px] font-normal">{d.weekday}</span>
                </div>
              );
            })}
            <div className="py-2 pr-1 text-right text-slate-500">外勤/加班</div>
          </div>

          {/* 部门与成员行 */}
          <div className="divide-y divide-[#EDF2F7]">
            {deptGroups.map(({ dept, members }) => {
              const collapsed = Boolean(collapsedDepts[dept]);
              return (
                <div key={dept}>
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() =>
                      setCollapsedDepts((prev) => ({ ...prev, [dept]: !prev[dept] }))
                    }
                    className="flex w-full items-center justify-between bg-[#F8FAFC]/80 px-5 py-1.5 text-left text-[11px] font-semibold text-slate-600 transition hover:bg-[#F1F5F9]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ChevronRight
                        className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                          collapsed ? '' : 'rotate-90'
                        }`}
                      />
                      <span>{dept}</span>
                      <span className="rounded-full bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 ring-1 ring-inset ring-[#E2E8F0]">
                        {members.length} 人
                      </span>
                    </span>
                    <span className="font-mono text-[10.5px] font-normal text-slate-400 tabular-nums">
                      外勤 {members.reduce((s, m) => s + m.onsiteDays, 0)} 天 · 加班{' '}
                      {members.reduce((s, m) => s + m.overtimeHours, 0)} h
                    </span>
                  </button>

                  {!collapsed &&
                    members.map((row) => {
                      const days = cellMap.get(row.empId) || [];
                      return (
                        <div
                          key={row.empId}
                          className="grid grid-cols-[176px_repeat(23,minmax(0,1fr))_78px] items-center border-t border-[#F1F5F9] pr-3 transition-colors hover:bg-[#F5F8FF]/65 lg:grid-cols-[196px_repeat(23,minmax(0,1fr))_78px]"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenEmployee(row.empName)}
                            className="sticky left-0 z-10 flex items-center gap-2 bg-white py-1.5 pl-5 pr-2 text-left shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] transition hover:text-[#2356D8] lg:bg-transparent lg:shadow-none"
                          >
                            <AvatarChip name={row.empName} size="sm" />
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-800">
                                {row.empName}
                              </div>
                              <div className="truncate text-[10px] text-slate-400">{row.track}</div>
                            </div>
                          </button>

                          {DEC_2026_WORKDAYS.map((d, di) => {
                            const cell = days[di] || { kind: 'normal' as const, detail: '正常在岗' };
                            const style = ATT_CELL_STYLE[cell.kind];
                            const dimmed = spotlight !== 'all' && spotlight !== cell.kind;
                            const isWeekStart = d.weekday === '一' && d.idx > 0;
                            return (
                              <div
                                key={d.dateStr}
                                className={`flex justify-center px-[2.5px] py-1.5 ${
                                  isWeekStart ? 'border-l border-[#EDF2F7]' : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-label={`${row.empName} 12/${d.day} ${style.label}`}
                                  onClick={() => onQuickRegister(d.dateStr)}
                                  onMouseEnter={(e) =>
                                    setTip({
                                      empName: row.empName,
                                      dept: row.dept,
                                      track: row.track,
                                      day: d,
                                      kind: cell.kind,
                                      detail: cell.detail,
                                      rect: e.currentTarget.getBoundingClientRect(),
                                    })
                                  }
                                  onMouseLeave={() => setTip(null)}
                                  className={`flex h-6 w-full max-w-[26px] items-center justify-center rounded-[5px] text-[10px] font-bold transition-all duration-150 hover:scale-110 ${
                                    style.tile
                                  } ${dimmed ? 'opacity-15' : 'opacity-100'} ${
                                    d.isToday ? 'ring-2 ring-[#2356D8] ring-offset-1' : ''
                                  }`}
                                >
                                  {cell.kind === 'normal' ? (
                                    <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]/60" />
                                  ) : (
                                    style.short
                                  )}
                                </button>
                              </div>
                            );
                          })}

                          <div className="py-1.5 pr-1 text-right font-mono text-[10.5px] tabular-nums">
                            <span className="font-semibold text-[#2356D8]">{row.onsiteDays}d</span>
                            <span className="mx-0.5 text-slate-300">/</span>
                            <span
                              className={
                                row.overtimeHours >= 20
                                  ? 'font-bold text-[#B45309]'
                                  : 'text-[#0F8A5F]'
                              }
                            >
                              {row.overtimeHours}h
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>

          {/* 底部每日外勤+重保投入统计行 */}
          <div className="grid grid-cols-[176px_repeat(23,minmax(0,1fr))_78px] items-center border-t border-[#DCE3EE] bg-[#F8FAFC] pr-3 text-[10px] font-mono tabular-nums lg:grid-cols-[196px_repeat(23,minmax(0,1fr))_78px]">
            <div className="sticky left-0 z-10 bg-[#F8FAFC] py-2 pl-5 pr-2 font-sans text-[11px] font-semibold text-slate-500 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:shadow-none">
              日外勤 / 重保人数
            </div>
            {DEC_2026_WORKDAYS.map((d, di) => {
              const cnt = dailyActiveCounts[di];
              const isWeekStart = d.weekday === '一' && d.idx > 0;
              return (
                <div
                  key={d.dateStr}
                  className={`flex justify-center py-2 ${
                    isWeekStart ? 'border-l border-[#E2E8F0]' : ''
                  }`}
                >
                  <span
                    className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded px-1 font-semibold ${
                      cnt >= 5
                        ? 'bg-[#EEF3FF] text-[#1D46B8]'
                        : cnt > 0
                        ? 'text-slate-600'
                        : 'text-slate-300'
                    }`}
                  >
                    {cnt}
                  </span>
                </div>
              );
            })}
            <div className="py-2 pr-1 text-right font-semibold text-slate-600">
              {summaryCounts.onsite + summaryCounts.overtime} 人次
            </div>
          </div>
        </div>
      </div>
      )}

      <AnimatePresence>{tip && <AttendanceCellTooltip tip={tip} />}</AnimatePresence>
    </div>
  );
};

/* ============================================================================
 * 2. 可视化组织架构树视图（无悬空折线 · 部门均分与认证摘要 · 可折叠汇报树）
 * ========================================================================== */
const DEPT_ACCENTS = [
  'bg-[#2356D8]',
  'bg-[#4338CA]',
  'bg-[#0E7490]',
  'bg-[#0F8A5F]',
  'bg-[#D97706]',
];

export const OrgArchiveTreeView: React.FC<{
  employees: HrEmployeeArchive[];
  getLiveComposite: (emp: HrEmployeeArchive) => number;
  onOpenEmployee: (empId: string) => void;
}> = ({ employees, getLiveComposite, onOpenEmployee }) => {
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});

  const activeEmps = useMemo(
    () => employees.filter((e) => e.status !== '已离职'),
    [employees]
  );

  const deptGroups = useMemo(() => {
    const map = new Map<string, HrEmployeeArchive[]>();
    activeEmps.forEach((e) => {
      const arr = map.get(e.dept) || [];
      arr.push(e);
      map.set(e.dept, arr);
    });
    return Array.from(map.entries()).map(([dept, members]) => {
      const sorted = [...members].sort((a, b) => {
        const score = (x: HrEmployeeArchive) =>
          (/总监|首席|负责人|经理/.test(x.title) ? 100 : 0) + x.currentPerfScore;
        return score(b) - score(a);
      });
      const avgScore = (
        sorted.reduce((s, m) => s + m.currentPerfScore, 0) / Math.max(1, sorted.length)
      ).toFixed(1);
      const certCount = sorted.reduce(
        (s, m) => s + m.certificates.filter((c) => c.category === '原厂认证').length,
        0
      );
      return { dept, lead: sorted[0], team: sorted.slice(1), members: sorted, avgScore, certCount };
    });
  }, [activeEmps]);

  const starCount = activeEmps.filter(
    (e) => e.currentPerfGrade === 'S' || e.currentPerfGrade === 'A'
  ).length;
  const totalVendorCerts = activeEmps.reduce(
    (s, e) => s + e.certificates.filter((c) => c.category === '原厂认证').length,
    0
  );

  if (!activeEmps.length) {
    return <p role="status" className="py-12 text-center text-sm text-slate-500">暂无匹配的在岗员工</p>;
  }

  return (
    <div className="mx-3 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:mx-4 lg:mx-6">
      {/* 公司根节点与组织总览条（单层无套盒） */}
      <div className="flex flex-col gap-2.5 border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2356D8] text-white shadow-sm">
            <Building2 className="h-4 w-4" />
          </span>
          <div className="text-[13.5px] font-bold text-slate-900">{BRAND_CONFIG.shortName} · 在岗组织架构</div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-slate-600">
          <span>
            <strong className="font-bold text-slate-900">{deptGroups.length}</strong> 部门
          </span>
          <span className="text-slate-300">·</span>
          <span>
            在岗 <strong className="font-bold text-slate-900">{activeEmps.length}</strong> 人
          </span>
          <span className="text-slate-300">·</span>
          <span>
            S/A 骨干 <strong className="font-bold text-[#0F8A5F]">{starCount}</strong> 人
          </span>
          <span className="text-slate-300">·</span>
          <span>
            原厂证 <strong className="font-bold text-[#2356D8]">{totalVendorCerts}</strong> 张
          </span>
        </div>
      </div>

      {/* 部门汇报树网格（单层细分割线，零卡片套卡片） */}
      <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] md:grid-cols-2 md:gap-4 md:divide-y-0 md:p-4 xl:grid-cols-3">
        {deptGroups.map(({ dept, lead, team, members, avgScore, certCount }, idx) => {
          const collapsed = Boolean(collapsedDepts[dept]);
          const accent = DEPT_ACCENTS[idx % DEPT_ACCENTS.length];
          const shortDept = dept.replace(/（.*?）/g, '');
          return (
            <div
              key={dept}
              className="relative flex flex-col overflow-hidden bg-white md:rounded-xl md:border md:border-[#E2E8F0] md:bg-[#FAFBFD]"
            >
              <span aria-hidden="true" className={`hidden md:block absolute inset-x-0 top-0 h-[2.5px] ${accent}`} />

              <button
                type="button"
                aria-expanded={!collapsed}
                onClick={() => setCollapsedDepts((p) => ({ ...p, [dept]: !p[dept] }))}
                className="flex items-center justify-between gap-2 bg-[#FAFBFD] px-3.5 py-2.5 text-left transition hover:bg-[#F4F7FF] md:border-b md:border-[#EDF2F7] md:bg-white md:px-4 md:py-3"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                      collapsed ? '' : 'rotate-90'
                    }`}
                  />
                  <span className={`h-2 w-2 shrink-0 rounded-full md:hidden ${accent}`} />
                  <span className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] md:flex">
                    <Users className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate text-xs font-bold text-slate-900">{shortDept}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                  <span className="text-slate-500">{members.length}人</span>
                  <span className="font-semibold text-[#0F8A5F]">均{avgScore}</span>
                  {certCount > 0 && (
                    <span className="font-semibold text-[#1D46B8]">{certCount}证</span>
                  )}
                </div>
              </button>

              {!collapsed && (
                <div className="space-y-2 p-3 md:p-3.5">
                  {/* 部门负责人节点 */}
                  {lead && (
                    <button
                      type="button"
                      onClick={() => onOpenEmployee(lead.id)}
                      className="group relative flex w-full items-start justify-between gap-2.5 overflow-hidden rounded-lg bg-[#F8FAFF] p-2.5 text-left transition hover:bg-[#EEF3FF]/70 md:border md:border-[#C7D8FE] md:bg-white md:p-3"
                    >
                      <span className={`absolute inset-y-0 left-0 w-[3px] ${accent}`} />
                      <div className="flex min-w-0 items-start gap-2.5 pl-1">
                        <AvatarChip name={lead.name} size="sm" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-900 group-hover:text-[#2356D8]">
                              {lead.name}
                            </span>
                            <TrackLevelChip track={lead.track} level={lead.level} compact />
                            <StatusBadge value={lead.currentPerfGrade} />
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">{lead.title}</div>
                          {lead.certificates.some((c) => c.vendor && isKnownVendor(c.vendor)) && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {lead.certificates
                                .filter((c) => c.vendor && isKnownVendor(c.vendor))
                                .slice(0, 3)
                                .map((c) => (
                                  <VendorLogo key={c.id} brand={c.vendor!} size="xs" variant="pill" />
                                ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-bold text-[#0F8A5F] tabular-nums">
                        {getLiveComposite(lead)}分
                      </span>
                    </button>
                  )}

                  {/* 下属成员垂直汇报线 */}
                  {team.length > 0 && (
                    <div className="relative space-y-1 pl-4 before:absolute before:bottom-3 before:left-2 before:top-0 before:w-[1.5px] before:bg-[#DCE3EE]">
                      {team.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onOpenEmployee(m.id)}
                          className="group relative flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition before:absolute before:-left-2 before:top-1/2 before:h-[1.5px] before:w-2 before:bg-[#DCE3EE] hover:bg-[#F5F8FF] md:border md:border-[#E2E8F0] md:bg-white md:hover:border-[#2356D8]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <AvatarChip name={m.name} size="sm" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-semibold text-slate-800 group-hover:text-[#2356D8]">
                                  {m.name}
                                </span>
                                <span className="font-mono text-[10.5px] text-slate-400">
                                  {m.level}
                                </span>
                                <StatusBadge value={m.currentPerfGrade} />
                              </div>
                              <div className="truncate text-[11px] text-slate-500">{m.title}</div>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                            {getLiveComposite(m)}分
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. 岗位序列 × 八大原厂资质热力矩阵（列高亮 + 底部全公司合计行 + Portal 浮层）
 * ========================================================================== */
const MATRIX_VENDORS = ['华为', '深信服', 'IP-guard', '腾讯云', '阿里云', '安恒', '天融信', '华三'];
const MATRIX_TRACKS: HrRoleTrack[] = ['销售序列', '售前方案', '交付售后', '技术开发', '商务职能'];

interface CertCellHit {
  emp: HrEmployeeArchive;
  cert: EmployeeCertificate;
  expiring: boolean;
}

interface CertMatrixTip {
  track: HrRoleTrack;
  vendor: string;
  hits: CertCellHit[];
  rect: DOMRect;
}

function isCertExpiring120(expireDate?: string): boolean {
  if (!expireDate) return false;
  const diff = (new Date(expireDate).getTime() - new Date('2026-12-25').getTime()) / 86400000;
  return diff <= 120;
}

const CertMatrixTooltip: React.FC<{ tip: CertMatrixTip }> = ({ tip }) => {
  const width = 274;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const left = Math.max(12, Math.min(vw - width - 12, tip.rect.left + tip.rect.width / 2 - width / 2));
  const placeBelow = tip.rect.top < 170;
  const top = placeBelow ? tip.rect.bottom + 8 : tip.rect.top - 8;

  return createPortal(
    <motion.div
      initial={{ opacity: 0, y: placeBelow ? -4 : 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13 }}
      style={{
        position: 'fixed',
        left,
        top,
        width,
        transform: placeBelow ? 'translateY(0)' : 'translateY(-100%)',
        zIndex: 80,
      }}
      className="pointer-events-none rounded-xl border border-[#DCE3EE] bg-white/95 p-3 text-xs shadow-[0_12px_32px_rgba(15,23,42,0.14)] backdrop-blur-md"
    >
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2">
        <div className="flex items-center gap-1.5">
          <VendorLogo brand={tip.vendor} size="xs" variant="pill" />
          <span className="font-semibold text-slate-800">{tip.track}</span>
        </div>
        <span className="font-mono text-[11px] font-bold text-[#2356D8] tabular-nums">
          {tip.hits.length} 张
        </span>
      </div>
      <div className="space-y-1.5">
        {tip.hits.map(({ emp, cert, expiring }) => (
          <div key={cert.id} className="flex items-start justify-between gap-2 text-[11px]">
            <div className="min-w-0">
              <div className="font-semibold text-slate-800">
                {emp.name} · <span className="font-normal text-slate-500">{cert.level}</span>
              </div>
              <div className="truncate text-[10.5px] text-slate-400">{cert.name}</div>
            </div>
            {expiring ? (
              <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                临期
              </span>
            ) : (
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {cert.expireDate?.slice(0, 7) || '长期'}
              </span>
            )}
          </div>
        ))}
      </div>
    </motion.div>,
    document.body
  );
};

export const VendorCertMatrixView: React.FC<{
  employees: HrEmployeeArchive[];
  onOpenEmployee: (empId: string) => void;
}> = ({ employees, onOpenEmployee }) => {
  const { isMobile } = useViewport();
  const [tip, setTip] = useState<CertMatrixTip | null>(null);
  const [hoveredVendor, setHoveredVendor] = useState<string | null>(null);
  const [mobileTrack, setMobileTrack] = useState<'全部汇总' | HrRoleTrack>('全部汇总');
  const activeEmps = useMemo(() => employees.filter((e) => e.status !== '已离职'), [employees]);

  const { matrix, vendorTotals, companyCoverPct } = useMemo(() => {
    const vTotals: Record<string, { count: number; expiring: number }> = {};
    MATRIX_VENDORS.forEach((v) => (vTotals[v] = { count: 0, expiring: 0 }));

    const rows = MATRIX_TRACKS.map((track) => {
      const members = activeEmps.filter((e) => e.track === track);
      const certifiedMembers = members.filter((m) =>
        m.certificates.some((c) => c.category === '原厂认证' || c.category === '行业资质')
      ).length;
      const cells = MATRIX_VENDORS.map((vendor) => {
        const hits: CertCellHit[] = [];
        members.forEach((emp) => {
          emp.certificates.forEach((cert) => {
            if (cert.vendor === vendor) {
              const exp = isCertExpiring120(cert.expireDate);
              hits.push({ emp, cert, expiring: exp });
              vTotals[vendor].count += 1;
              if (exp) vTotals[vendor].expiring += 1;
            }
          });
        });
        return { vendor, hits };
      });
      return {
        track,
        memberCount: members.length,
        coverPct: Math.round((certifiedMembers / Math.max(1, members.length)) * 100),
        cells,
      };
    });

    const totalCertEmp = activeEmps.filter((m) =>
      m.certificates.some((c) => c.category === '原厂认证' || c.category === '行业资质')
    ).length;

    return {
      matrix: rows,
      vendorTotals: vTotals,
      companyCoverPct: Math.round((totalCertEmp / Math.max(1, activeEmps.length)) * 100),
    };
  }, [activeEmps]);

  const mobileVendorCards = useMemo(() => {
    const scopeEmps =
      mobileTrack === '全部汇总'
        ? activeEmps
        : activeEmps.filter((e) => e.track === mobileTrack);
    return MATRIX_VENDORS.map((vendor) => {
      const hits: CertCellHit[] = [];
      scopeEmps.forEach((emp) => {
        emp.certificates.forEach((cert) => {
          if (cert.vendor === vendor) {
            hits.push({ emp, cert, expiring: isCertExpiring120(cert.expireDate) });
          }
        });
      });
      return { vendor, hits };
    });
  }, [activeEmps, mobileTrack]);

  const activeTrackRow =
    mobileTrack === '全部汇总'
      ? { memberCount: activeEmps.length, coverPct: companyCoverPct }
      : matrix.find((r) => r.track === mobileTrack) || { memberCount: 0, coverPct: 0 };

  if (!activeEmps.length) {
    return <p role="status" className="py-12 text-center text-sm text-slate-500">暂无匹配的在岗员工</p>;
  }

  return (
    <div className="mx-3 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:mx-4 lg:mx-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC]/85 px-3.5 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/75">
            <FileBadge2 className="h-3.5 w-3.5" />
          </span>
          <span className="text-[13px] font-semibold text-slate-900 sm:text-[13.5px]">
            岗位序列 × 原厂认证覆盖矩阵
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-emerald-100 ring-1 ring-emerald-300" />
            双证稳固
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-[#EEF3FF] ring-1 ring-[#C7D8FE]" />
            单人覆盖
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#D97706]" />
            含临期证
          </span>
        </div>
      </div>

      {/* 手机端 (<768px)：序列横滑筛选（带渐隐提示） + 单列无套盒官方原厂行列表 */}
      {isMobile ? (
        <div className="space-y-3 p-3.5">
          <HrHScrollFade>
            <SegmentedTabs
              layoutId="hr-cert-matrix-mobile-track"
              value={mobileTrack}
              onChange={(v) => setMobileTrack(v as typeof mobileTrack)}
              className={`w-full pr-4 ${HR_HSCROLL_TABS_CLS}`}
              options={[
                { value: '全部汇总', label: '全公司', count: activeEmps.length },
                ...MATRIX_TRACKS.map((t) => ({
                  value: t,
                  label: t.slice(0, 2),
                  count: activeEmps.filter((e) => e.track === t).length,
                })),
              ]}
            />
          </HrHScrollFade>

          <div className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] pb-2.5 text-xs">
            <span className="font-medium text-slate-600">
              {mobileTrack === '全部汇总' ? '全公司持证覆盖率' : `${mobileTrack}持证率`}
            </span>
            <div className="flex items-center gap-2">
              <div className="w-20">
                <BulletBar
                  value={activeTrackRow.coverPct}
                  target={80}
                  color={activeTrackRow.coverPct >= 80 ? '#0F8A5F' : '#2356D8'}
                  height={5}
                />
              </div>
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {activeTrackRow.coverPct}%
              </span>
            </div>
          </div>

          <div className="divide-y divide-[#EDF2F7]">
            {mobileVendorCards.map(({ vendor, hits }) => {
              const hasExpiring = hits.some((h) => h.expiring);
              return (
                <div key={vendor} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="flex shrink-0 items-center gap-2">
                    <VendorLogo brand={vendor} size="xs" variant="pill" />
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold tabular-nums ${
                        hits.length >= 2
                          ? 'text-[#0F8A5F]'
                          : hits.length === 1
                          ? 'text-[#1D46B8]'
                          : 'text-slate-400'
                      }`}
                    >
                      {hasExpiring && <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />}
                      {hits.length}张
                    </span>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
                    {hits.length === 0 ? (
                      <span className="text-[11px] text-slate-400">暂无持证</span>
                    ) : (
                      hits.map((h) => (
                        <button
                          key={h.cert.id}
                          type="button"
                          onClick={() => onOpenEmployee(h.emp.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-md bg-[#F8FAFC] px-2.5 text-xs font-medium text-slate-700 transition active:bg-[#EEF3FF] active:text-[#1D46B8]"
                        >
                          <span>{h.emp.name}</span>
                          {h.expiring && (
                            <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
      /* 平板与桌面端 (>=768px)：冻结左侧岗位序列列 + 完整八大原厂矩阵 */
      <div className="overflow-x-auto">
        <table className="oa-table min-w-[920px] text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 whitespace-nowrap bg-[#FAFBFD] py-3 pl-5 pr-3 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:static lg:shadow-none">
                岗位序列 / 在岗人数
              </th>
              {MATRIX_VENDORS.map((v) => (
                <th
                  key={v}
                  className={`whitespace-nowrap px-2 py-3 text-center transition-colors ${
                    hoveredVendor === v ? 'bg-[#EEF3FF]/70' : ''
                  }`}
                >
                  <div className="flex justify-center">
                    <VendorLogo brand={v} size="xs" variant="pill" />
                  </div>
                </th>
              ))}
              <th className="whitespace-nowrap py-3 pl-3 pr-5 text-right">序列持证率</th>
            </tr>
          </thead>
          <tbody>
            {matrix.map((row) => (
              <tr key={row.track} className="oa-row">
                <td className="sticky left-0 z-10 whitespace-nowrap bg-white py-3.5 pl-5 pr-3 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:static lg:bg-transparent lg:shadow-none">
                  <div className="flex items-center gap-2">
                    <TrackLevelChip track={row.track} />
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {row.memberCount} 人
                    </span>
                  </div>
                </td>
                {row.cells.map(({ vendor, hits }) => {
                  const hasExpiring = hits.some((h) => h.expiring);
                  return (
                    <td
                      key={vendor}
                      onMouseEnter={() => setHoveredVendor(vendor)}
                      onMouseLeave={() => setHoveredVendor(null)}
                      className={`px-2 py-2.5 text-center transition-colors ${
                        hoveredVendor === vendor ? 'bg-[#F5F8FF]/65' : ''
                      }`}
                    >
                      {hits.length === 0 ? (
                        <span className="text-slate-300">—</span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`${row.track}，${vendor}证书 ${hits.length} 张，查看${hits[0].emp.name}的档案`}
                          aria-haspopup="dialog"
                          onClick={() => { setTip(null); onOpenEmployee(hits[0].emp.id); }}
                          onFocus={(e) => {
                            setHoveredVendor(vendor);
                            setTip({ track: row.track, vendor, hits, rect: e.currentTarget.getBoundingClientRect() });
                          }}
                          onBlur={() => { setHoveredVendor(null); setTip(null); }}
                          onMouseEnter={(e) => {
                            setHoveredVendor(vendor);
                            setTip({
                              track: row.track,
                              vendor,
                              hits,
                              rect: e.currentTarget.getBoundingClientRect(),
                            });
                          }}
                          onMouseLeave={() => setTip(null)}
                          className={`relative inline-flex h-9 w-full max-w-[82px] flex-col items-center justify-center rounded-lg px-2 transition hover:scale-[1.04] ${
                            hits.length >= 2
                              ? 'bg-emerald-50/85 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/90 hover:bg-emerald-50'
                              : 'bg-[#EEF3FF]/80 text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] hover:bg-[#EEF3FF]'
                          }`}
                        >
                          {hasExpiring && (
                            <span
                              title="含临期证书"
                              className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#D97706]"
                            />
                          )}
                          <span className="font-mono text-xs font-bold leading-none tabular-nums">
                            {hits.length} 张
                          </span>
                          <span className="mt-0.5 max-w-full truncate text-[9.5px] opacity-80">
                            {hits.map((h) => h.emp.name).join('·')}
                          </span>
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="py-3 pl-3 pr-5">
                  <div className="ml-auto w-28 space-y-1">
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="font-bold text-slate-800">{row.coverPct}%</span>
                      <span className="text-[10px] text-slate-400">目标 80%</span>
                    </div>
                    <BulletBar
                      value={row.coverPct}
                      target={80}
                      color={row.coverPct >= 80 ? '#0F8A5F' : '#2356D8'}
                      height={5}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="sticky left-0 z-10 whitespace-nowrap bg-[#FAFBFD] py-2.5 pl-5 pr-3 text-slate-600 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] lg:static lg:bg-transparent lg:shadow-none">
                全公司持证合计（{activeEmps.length} 人）
              </td>
              {MATRIX_VENDORS.map((v) => {
                const stat = vendorTotals[v];
                return (
                  <td key={v} className="px-2 py-2.5 text-center font-mono tabular-nums">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        stat.count >= 2
                          ? 'bg-emerald-50 text-[#0F8A5F]'
                          : stat.count === 1
                          ? 'bg-[#EEF3FF] text-[#1D46B8]'
                          : 'bg-amber-50 text-[#B45309]'
                      }`}
                    >
                      {stat.count} 张
                    </span>
                  </td>
                );
              })}
              <td className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right font-mono font-bold text-[#0F8A5F] tabular-nums">
                总覆盖 {companyCoverPct}%
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      )}

      <AnimatePresence>{tip && <CertMatrixTooltip tip={tip} />}</AnimatePresence>
    </div>
  );
};

/* ============================================================================
 * 4. 招聘流转泳道看板（含泳道均契合度徽标与底部漏斗汇总带）
 * ========================================================================== */
const KANBAN_LANES: {
  stage: HrCandidateStage;
  accent: string;
  badge: string;
}[] = [
  { stage: '简历初筛', accent: 'bg-slate-400', badge: 'bg-slate-100 text-slate-600' },
  { stage: 'HR沟通', accent: 'bg-[#4338CA]', badge: 'bg-indigo-50 text-[#3730A3]' },
  { stage: '业务一面', accent: 'bg-[#2356D8]', badge: 'bg-[#EEF3FF] text-[#1D46B8]' },
  { stage: '业务二面', accent: 'bg-[#0E7490]', badge: 'bg-cyan-50 text-[#0E7490]' },
  { stage: 'Offer待入职', accent: 'bg-[#0F8A5F]', badge: 'bg-emerald-50 text-[#0F8A5F]' },
];

export const RecruitmentKanbanBoard: React.FC<{
  candidates: (HrCandidateRecord & { matchScore: number })[];
  onInspect: (candId: string) => void;
  onAdvance: (candId: string) => void;
  onOnboard: (candId: string) => void;
  onAddNew: () => void;
}> = ({ candidates, onInspect, onAdvance, onOnboard, onAddNew }) => {
  const { isMobile } = useViewport();
  const [mobileStage, setMobileStage] = useState<HrCandidateStage>(() => {
    const firstWithItems = KANBAN_LANES.find((l) =>
      candidates.some((c) => c.stage === l.stage)
    );
    return firstWithItems?.stage || '业务一面';
  });

  const hiredCount = candidates.filter((c) => c.stage === '已入职').length;
  const activeCount = candidates.length - hiredCount;
  const highMatchCount = candidates.filter((c) => c.matchScore >= 85).length;

  const activeLane = KANBAN_LANES.find((l) => l.stage === mobileStage) || KANBAN_LANES[0];
  const mobileLaneItems = candidates.filter((c) => c.stage === activeLane.stage);

  return (
    <div className="mx-3 space-y-3 sm:mx-4 lg:mx-6">
      {/* 手机端 (<768px)：顶部阶段 SegmentedTabs 单栏切换 */}
      {isMobile ? (
        <div className="space-y-3">
          <HrHScrollFade>
            <SegmentedTabs
              layoutId="hr-recruit-kanban-mobile-stage"
              value={mobileStage}
              onChange={(v) => setMobileStage(v as HrCandidateStage)}
              className={`w-full pr-4 ${HR_HSCROLL_TABS_CLS}`}
              options={KANBAN_LANES.map((l) => ({
                value: l.stage,
                label: l.stage,
                count: candidates.filter((c) => c.stage === l.stage).length,
              }))}
            />
          </HrHScrollFade>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeLane.stage}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-2.5"
            >
              {mobileLaneItems.length === 0 ? (
                <button
                  type="button"
                  onClick={onAddNew}
                  className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#DCE3EE] bg-white py-10 text-xs text-slate-400 active:border-[#2356D8] active:text-[#2356D8]"
                >
                  <Plus className="h-4 w-4" />
                  <span>当前阶段暂无候选人 · 点击录入</span>
                </button>
              ) : (
                mobileLaneItems.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => onInspect(c.id)}
                    className="relative overflow-hidden rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] active:bg-[#F8FAFF]"
                  >
                    <span className={`absolute inset-x-0 top-0 h-[2.5px] ${activeLane.accent}`} />
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <AvatarChip name={c.name} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <button type="button" aria-haspopup="dialog" className="truncate rounded text-left text-[13.5px] font-bold text-slate-900 focus-visible:ring-2 focus-visible:ring-brand-500">{c.name}</button>
                            <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                              {c.expectedSalaryK}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-xs text-slate-500">
                            {c.applyTitle}
                          </div>
                        </div>
                      </div>
                      <RingGauge
                        value={c.matchScore}
                        size={40}
                        strokeWidth={3.8}
                        color={
                          c.matchScore >= 85
                            ? '#0F8A5F'
                            : c.matchScore >= 75
                            ? '#2356D8'
                            : '#D97706'
                        }
                        label={`${c.matchScore}%`}
                      />
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <TrackLevelChip track={c.track} compact />
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {c.education} · {c.workYears}年经验
                      </span>
                      {c.vendorCerts.slice(0, 2).map((v) => (
                        <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                      ))}
                    </div>

                    <div className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">
                      {c.interviewNote}
                    </div>

                    <div
                      className="mt-3 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[11px] text-slate-400">面试官：{c.interviewer}</span>
                      <div className="flex items-center gap-2">
                        <ActionPill
                          variant="neutral"
                          className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                          onClick={() => onInspect(c.id)}
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                          面试评估
                        </ActionPill>
                        {c.stage === 'Offer待入职' ? (
                          <ActionPill
                            className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                            onClick={() => onOnboard(c.id)}
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            办理入职
                          </ActionPill>
                        ) : (
                          <ActionPill
                            className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                            onClick={() => onAdvance(c.id)}
                          >
                            推进
                            <ArrowRight className="h-3.5 w-3.5" />
                          </ActionPill>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      ) : (
      /* 平板竖屏 snap-x 横向轨道 / 桌面 5 泳道看板 */
      <div className="overflow-x-auto pb-1 snap-x snap-mandatory lg:snap-none">
        <div className="grid min-w-[1060px] grid-cols-5 gap-3">
          {KANBAN_LANES.map((lane) => {
            const items = candidates.filter((c) => c.stage === lane.stage);
            const avgMatch = items.length
              ? Math.round(items.reduce((s, c) => s + c.matchScore, 0) / items.length)
              : null;
            return (
              <div
                key={lane.stage}
                className="flex snap-start flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/90"
              >
                <div className="relative flex items-center justify-between gap-1.5 border-b border-[#E2E8F0] bg-white px-3.5 py-2.5">
                  <span className={`absolute inset-x-0 top-0 h-[2.5px] ${lane.accent}`} />
                  <span className="text-xs font-bold text-slate-900">{lane.stage}</span>
                  <div className="flex items-center gap-1.5">
                    {avgMatch !== null && (
                      <span className="font-mono text-[10px] font-medium text-slate-400 tabular-nums">
                        均{avgMatch}%
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums ${lane.badge}`}
                    >
                      {items.length}
                    </span>
                  </div>
                </div>

                <div className="flex-1 space-y-2.5 p-2.5">
                  {items.length === 0 ? (
                    <button
                      type="button"
                      onClick={onAddNew}
                      className="flex w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#DCE3EE] bg-white/60 py-8 text-[11px] text-slate-400 transition hover:border-[#2356D8] hover:text-[#2356D8]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>录入候选人</span>
                    </button>
                  ) : (
                    items.map((c) => (
                      <motion.div
                        key={c.id}
                        layout
                        onClick={() => onInspect(c.id)}
                        className="group cursor-pointer rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#2356D8] hover:shadow-[0_6px_16px_rgba(35,86,216,0.1)]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <AvatarChip name={c.name} size="sm" />
                            <div className="min-w-0">
                              <button type="button" aria-haspopup="dialog" className="max-w-full truncate rounded text-left text-xs font-bold text-slate-900 group-hover:text-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500">{c.name}</button>
                              <div className="truncate text-[10.5px] text-slate-500">
                                {c.applyTitle}
                              </div>
                            </div>
                          </div>
                          <RingGauge
                            value={c.matchScore}
                            size={34}
                            strokeWidth={3.5}
                            color={
                              c.matchScore >= 85
                                ? '#0F8A5F'
                                : c.matchScore >= 75
                                ? '#2356D8'
                                : '#D97706'
                            }
                            label={`${c.matchScore}%`}
                          />
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          <TrackLevelChip track={c.track} compact />
                          <span className="rounded-md bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 ring-1 ring-inset ring-[#E2E8F0]">
                            {c.expectedSalaryK}
                          </span>
                        </div>

                        {c.vendorCerts.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {c.vendorCerts.slice(0, 2).map((v) => (
                              <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                            ))}
                          </div>
                        )}

                        <div className="mt-2 line-clamp-2 text-[11px] leading-snug text-slate-500">
                          {c.interviewNote}
                        </div>

                        <div
                          className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-[#EDF2F7] pt-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <ActionPill
                            variant="neutral"
                            className={HR_PILL_INLINE_CLS}
                            onClick={() => onInspect(c.id)}
                          >
                            <Sparkles className="h-3 w-3 text-[#2356D8]" />
                            面试
                          </ActionPill>
                          {c.stage === 'Offer待入职' ? (
                            <ActionPill className={HR_PILL_INLINE_CLS} onClick={() => onOnboard(c.id)}>
                              <UserCheck className="h-3 w-3" />
                              入职
                            </ActionPill>
                          ) : (
                            <ActionPill className={HR_PILL_INLINE_CLS} onClick={() => onAdvance(c.id)}>
                              推进
                              <ArrowRight className="h-3 w-3" />
                            </ActionPill>
                          )}
                        </div>
                      </motion.div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* 底部漏斗汇总细带 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-xs text-slate-500 tabular-nums sm:px-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            在途 <strong className="font-bold text-slate-900">{activeCount}</strong> 人
          </span>
          <span className="text-slate-300">|</span>
          <span>
            高契合 <strong className="font-bold text-[#0F8A5F]">{highMatchCount}</strong> 人
          </span>
          <span className="text-slate-300">|</span>
          <span>
            已入职 <strong className="font-bold text-[#2356D8]">{hiredCount}</strong> 人
          </span>
        </div>
        <button
          type="button"
          onClick={onAddNew}
          className="inline-flex h-8 items-center gap-1 font-semibold text-[#2356D8] hover:underline sm:h-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          快捷录入新候选人
        </button>
      </div>
    </div>
  );
};
