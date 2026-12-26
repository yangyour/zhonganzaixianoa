import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DatePicker, Select } from 'antd';
import {
  Activity,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  ClipboardList,
  Clock3,
  MessageSquareText,
  Plus,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { TeamReportMatrix, type MatrixSpotlight } from '@/components/ui/TeamReportMatrix';
import { TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { ORG_EMPLOYEES, type DailyReportRow } from '@/mock/businessData';
import {
  dailyReportApi,
  type WorkPlanRecord,
} from '@/services/api/dailyReport.api';
import { getMonthCalendarDays } from '@/utils/date';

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
  const [selectedMonth, setSelectedMonth] = useState('2026-12');
  const [selectedDept, setSelectedDept] = useState('全部部门');
  const [selectedOwner, setSelectedOwner] = useState('全部成员');
  const [selectedCell, setSelectedCell] = useState<{ owner: string; day: number } | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [spotlight, setSpotlight] = useState<MatrixSpotlight>('all');

  const [remoteReports, setRemoteReports] = useState<DailyReportRow[] | null>(null);
  const [workPlans, setWorkPlans] = useState<WorkPlanRecord[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [createDay, setCreateDay] = useState(23);
  const [workType, setWorkType] = useState<DailyReportRow['workType']>('客户拜访');
  const [workMode, setWorkMode] = useState<DailyReportRow['workMode']>('现场上门');
  const [createStatus, setCreateStatus] = useState<DailyReportRow['status']>('已闭环');
  const [customerShort, setCustomerShort] = useState('华强智造');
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

  // remote 模式自动同步月度矩阵，异常自动回落本地数据
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    dailyReportApi
      .getMonthlyMatrix(
        selectedMonth,
        selectedDept,
        selectedOwner,
        visibleDailyReports,
        controller.signal
      )
      .then((res) => {
        if (!active) return;
        if (res.source === 'remote') {
          setRemoteReports(res.data.reports);
        } else {
          setRemoteReports(null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedMonth, selectedDept, selectedOwner, visibleDailyReports]);

  // 加载月度工作计划
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    dailyReportApi
      .listWorkPlans(
        { month: selectedMonth, dept: selectedDept, owner: selectedOwner },
        undefined,
        controller.signal
      )
      .then((res) => {
        if (active) setWorkPlans(res.data);
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedMonth, selectedDept, selectedOwner]);

  const effectiveReports = remoteReports ?? visibleDailyReports;

  // 按所选月份、部门、成员过滤
  const monthScopedReports = useMemo(
    () =>
      effectiveReports.filter((r) => {
        if (!r.date.startsWith(selectedMonth)) return false;
        if (selectedDept !== '全部部门' && r.dept !== selectedDept) return false;
        if (selectedOwner !== '全部成员' && r.owner !== selectedOwner) return false;
        return true;
      }),
    [effectiveReports, selectedDept, selectedMonth, selectedOwner]
  );

  // 可见成员池
  const visibleMemberPool = useMemo(() => {
    const visibleMembers = ORG_EMPLOYEES.filter(
      (emp) => emp.status !== '已离职' && canViewRecord({ owner: emp.name, dept: emp.dept })
    );
    return visibleMembers.length
      ? visibleMembers
      : ORG_EMPLOYEES.filter((emp) => emp.name === user?.name);
  }, [canViewRecord, user?.name]);

  // 确保默认选中的单元格始终落在当前可见成员范围内，避免空表
  useEffect(() => {
    if (selectedCell) {
      const stillVisible = visibleMemberPool.some((e) => e.name === selectedCell.owner);
      if (stillVisible) return;
    }
    if (monthScopedReports.length > 0 && selectedDay === null) {
      const preferred =
        monthScopedReports.find((r) => !r.reviewed) || monthScopedReports[0];
      if (preferred) {
        setSelectedCell({ owner: preferred.owner, day: preferred.day });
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
        value: e.name,
        label: `${e.name} · ${e.title}`,
      })),
    ];
  }, [selectedDept, visibleMemberPool]);

  const deptGroups = useMemo(() => {
    const map = new Map<string, typeof ORG_EMPLOYEES>();
    for (const emp of visibleMemberPool) {
      if (selectedDept !== '全部部门' && emp.dept !== selectedDept) continue;
      if (selectedOwner !== '全部成员' && emp.name !== selectedOwner) continue;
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

  // 仅上级主管或管理员可批复下属日报，禁止本人自批
  const canReviewRow = useCallback(
    (row: DailyReportRow) => {
      if (!user || row.owner === user.name) return false;
      if (user.isAdmin || user.personaId === 'director' || user.dataScope === 'ALL') return true;
      if (user.dataScope === 'DEPT_AND_SUB') return true;
      return ORG_EMPLOYEES.some((e) => e.name === row.owner && e.manager === user.name);
    },
    [user]
  );

  // 下半区联动日报明细
  const activeDetailRows = useMemo(() => {
    if (selectedCell) {
      return monthScopedReports.filter(
        (r) => r.owner === selectedCell.owner && r.day === selectedCell.day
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
  const onsiteTotal = monthScopedReports.filter((r) => r.workMode === '现场上门').length;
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

  const handleQuickInlineReview = useCallback(
    (row: DailyReportRow, comment = '已阅，按计划推进。') => {
      if (!canReviewRow(row)) return;
      reviewDailyReport(row.id, comment);
      if (remoteReports) {
        setRemoteReports((prev) =>
          prev
            ? prev.map((item) =>
                item.id === row.id
                  ? {
                      ...item,
                      reviewed: true,
                      reviewer: user?.name || '主管',
                      reviewComment: comment,
                      readByOwner: false,
                    }
                  : item
              )
            : prev
        );
      }
      void dailyReportApi.reviewDailyReport(row.id, comment);
    },
    [canReviewRow, remoteReports, reviewDailyReport, user?.name]
  );

  const handleConfirmRead = useCallback(
    (row: DailyReportRow) => {
      markDailyReportRead(row.id);
      if (remoteReports) {
        setRemoteReports((prev) =>
          prev ? prev.map((it) => (it.id === row.id ? { ...it, readByOwner: true } : it)) : prev
        );
      }
      void dailyReportApi.markReadReceipt(row.id);
    },
    [markDailyReportRead, remoteReports]
  );

  const handleToggleStatus = useCallback(
    (row: DailyReportRow) => {
      const nextStatus: DailyReportRow['status'] =
        row.status === '已闭环' ? '存在未闭环' : '已闭环';
      toggleDailyReportStatus(row.id);
      if (remoteReports) {
        setRemoteReports((prev) =>
          prev ? prev.map((it) => (it.id === row.id ? { ...it, status: nextStatus } : it)) : prev
        );
      }
      void dailyReportApi.toggleReportStatus(row.id, nextStatus);
    },
    [remoteReports, toggleDailyReportStatus]
  );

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

    const res = await dailyReportApi.createDailyReport(payload);
    addDailyReport({
      ...payload,
      reviewed: false,
      readByOwner: false,
    });
    if (remoteReports) {
      setRemoteReports((prev) => (prev ? [res.data, ...prev] : prev));
    }
    setSelectedCell({ owner: payload.owner, day: createDay });
    setSelectedDay(null);
    setPlan('');
    setResult('');
    setCreateStatus('已闭环');
    setCreateOpen(false);
  };

  const handleCreatePlan = async () => {
    if (!newPlanTitle.trim()) {
      pushToast('请填写计划标题', 'warning');
      return;
    }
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
  };

  const activeFillDay = selectedCell?.day ?? selectedDay ?? Math.min(23, monthDays.length);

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
                count: ongoingFollowups.length + workPlans.length,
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
          subLabel={spotlight === 'unreviewed' ? '已筛选待批 · 再次点击恢复' : '点击筛选待批复'}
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
          {/* 上半区：31 天二维批复热力矩阵（支持点击未填格预填补填） */}
          <TeamReportMatrix
            month={selectedMonth}
            days={monthDays}
            groups={deptGroups}
            reports={monthScopedReports}
            currentUserName={user?.name}
            selectedCell={selectedCell}
            selectedDay={selectedDay}
            spotlight={spotlight}
            onSpotlightChange={setSpotlight}
            onSelectCell={setSelectedCell}
            onSelectDay={setSelectedDay}
            onQuickFill={openQuickFill}
          />

          {/* 下半区：联动日报明细与主管行内一键批复 */}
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
                      const isOwnRow = row.owner === user?.name;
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
                              onClick={() => handleToggleStatus(row)}
                              title="点击切换完成状态"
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
                                ) : isOwnRow ? (
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmRead(row)}
                                    className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] hover:bg-[#DCE7FF]"
                                  >
                                    确认已阅
                                  </button>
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
                                <ActionPill
                                  variant="neutral"
                                  onClick={() => {
                                    setReviewTarget(row);
                                    setReviewDraft(row.reviewComment || '');
                                  }}
                                >
                                  追加批复
                                </ActionPill>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <ActionPill
                                    variant="brand"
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
                              <ActionPill variant="brand" onClick={() => handleConfirmRead(row)}>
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
      )}

      {viewMode === 'plan' && (
        <div className="space-y-4 px-4 pb-6 lg:px-6">
          {/* 日报跟进中事项 */}
          <SurfaceCard
            title="跟进中工作事项"
            badge={`${ongoingFollowups.length} 项`}
            icon={<Activity className="h-3.5 w-3.5" />}
            tone="brand"
            noPadding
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
                      <tr key={r.id} className="oa-row">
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
                          <ActionPill variant="brand" onClick={() => handleToggleStatus(r)}>
                            <Check className="h-3 w-3" />
                            标记完成
                          </ActionPill>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TableFooter total={ongoingFollowups.length} />
          </SurfaceCard>

          {/* 月度重点工作计划 */}
          <DataTableCard className="mx-0 my-0 lg:mx-0">
            <div className="flex items-center justify-between border-b border-[#EDF2F7] px-5 py-3">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-slate-900">
                <ClipboardList className="h-4 w-4 text-[#2356D8]" />
                <span>月度重点工作计划</span>
                <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
                  {workPlans.length} 项
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPlanCreateOpen(true)}
                className="oa-btn-ghost h-7 px-2.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                新建计划
              </button>
            </div>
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
                  {workPlans.length === 0 ? (
                    <TableEmptyState colSpan={7} title="当月暂无重点工作计划" />
                  ) : (
                    workPlans.map((wp) => (
                      <tr key={wp.id} className="oa-row">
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
                          {wp.createdAt}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TableFooter total={workPlans.length} />
          </DataTableCard>
        </div>
      )}

      {/* 主管批复意见弹窗 */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={reviewTarget ? `批复日报 · ${reviewTarget.owner}（${reviewTarget.date}）` : ''}
        footer={
          <>
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                if (!reviewTarget) return;
                handleQuickInlineReview(
                  reviewTarget,
                  reviewDraft.trim() || '已阅，按计划推进。'
                );
                setReviewTarget(null);
                setReviewDraft('');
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
        onClose={() => setCreateOpen(false)}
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
              onClick={() => setCreateOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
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
        onClose={() => setPlanCreateOpen(false)}
        title={`新建工作计划（${selectedMonth}）`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setPlanCreateOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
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
