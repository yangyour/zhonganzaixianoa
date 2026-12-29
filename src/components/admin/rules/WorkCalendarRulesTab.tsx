import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Award,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Sliders,
  Sparkles,
  Target,
  Trash2,
  Users,
} from 'lucide-react';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import {
  FilterPillGroup,
  MetricBand,
  MetricTile,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { API_MODE, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

/* ============================================================================
 * 契约数据结构（对齐 docs/config-platform-contract.md §5）
 * ========================================================================== */

export interface WorkCalendarDay {
  date: string; // YYYY-MM-DD
  dayType: 'HOLIDAY' | 'WORKDAY';
  label: string;
}

export interface WorkCalendarPayload {
  year: number;
  days: WorkCalendarDay[];
  dailyReportDeadline: string;
  dailyReportBackfillDays: number;
  autoRemindMissingReport: boolean;
}

export interface HrAnnualLeaveTier {
  minYears: number;
  days: number;
}

export interface HrPerfGradeThreshold {
  grade: string;
  minScore: number;
  targetRatioPct: number;
}

export interface HrNineBoxCutoffs {
  compHigh: number;
  compMid: number;
  perfHighGrades: string[];
  perfMidGrades: string[];
}

export interface HrRuleSet {
  probationMonthsDefault: number;
  certExpiryWarnDays: number;
  certExpiryCriticalDays: number;
  annualLeaveTiers: HrAnnualLeaveTier[];
  perfGradeThresholds: HrPerfGradeThreshold[];
  nineBoxCutoffs: HrNineBoxCutoffs;
  competencyWeights: number[];
}

export interface KpiGradeBand {
  grade: string;
  minScore: number;
  color: string;
}

export interface KpiRuleSet {
  maxUncappedRatePct: number;
  coverageAlertMultiplier: number;
  enforceBaselineFloor: boolean;
  gradeBands: KpiGradeBand[];
}

/* ============================================================================
 * 默认规则与国家法定节假日预设（支持 2025 / 2026 / 2027）
 * ========================================================================== */

const CALENDAR_STORAGE_PREFIX = 'zhonganoa_work_calendar_v1_';
const HR_RULES_STORAGE_KEY = 'zhonganoa_hr_rules_v1';
const KPI_RULES_STORAGE_KEY = 'zhonganoa_kpi_rules_v1';

const WEEKDAY_CN = ['日', '一', '二', '三', '四', '五', '六'];
const ALL_PERF_GRADES = ['S', 'A', 'B+', 'B', 'C'];
const GRADE_COLOR_SWATCHES = [
  { label: '森绿', hex: '#0F8A5F' },
  { label: '钴蓝', hex: '#2356D8' },
  { label: '深靛', hex: '#4338CA' },
  { label: '青蓝', hex: '#0E7490' },
  { label: '琥珀', hex: '#D97706' },
  { label: '绯红', hex: '#DC2626' },
];

const CN_HOLIDAY_PRESETS: Record<number, WorkCalendarDay[]> = {
  2025: [
    { date: '2025-01-01', dayType: 'HOLIDAY', label: '元旦' },
    { date: '2025-01-26', dayType: 'WORKDAY', label: '春节调休上班' },
    { date: '2025-01-28', dayType: 'HOLIDAY', label: '春节（除夕）' },
    { date: '2025-01-29', dayType: 'HOLIDAY', label: '春节' },
    { date: '2025-01-30', dayType: 'HOLIDAY', label: '春节' },
    { date: '2025-01-31', dayType: 'HOLIDAY', label: '春节' },
    { date: '2025-02-01', dayType: 'HOLIDAY', label: '春节' },
    { date: '2025-02-02', dayType: 'HOLIDAY', label: '春节' },
    { date: '2025-02-03', dayType: 'HOLIDAY', label: '春节' },
    { date: '2025-02-04', dayType: 'HOLIDAY', label: '春节' },
    { date: '2025-02-08', dayType: 'WORKDAY', label: '春节调休上班' },
    { date: '2025-04-04', dayType: 'HOLIDAY', label: '清明节' },
    { date: '2025-04-27', dayType: 'WORKDAY', label: '劳动节调休上班' },
    { date: '2025-05-01', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2025-05-02', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2025-05-05', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2025-05-31', dayType: 'HOLIDAY', label: '端午节' },
    { date: '2025-06-02', dayType: 'HOLIDAY', label: '端午节' },
    { date: '2025-09-28', dayType: 'WORKDAY', label: '国庆节调休上班' },
    { date: '2025-10-01', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2025-10-02', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2025-10-03', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2025-10-06', dayType: 'HOLIDAY', label: '中秋节' },
    { date: '2025-10-07', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2025-10-08', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2025-10-11', dayType: 'WORKDAY', label: '国庆节调休上班' },
  ],
  2026: [
    { date: '2026-01-01', dayType: 'HOLIDAY', label: '元旦' },
    { date: '2026-01-02', dayType: 'HOLIDAY', label: '元旦调休' },
    { date: '2026-01-04', dayType: 'WORKDAY', label: '元旦调休上班' },
    { date: '2026-02-14', dayType: 'WORKDAY', label: '春节调休上班' },
    { date: '2026-02-15', dayType: 'HOLIDAY', label: '春节' },
    { date: '2026-02-16', dayType: 'HOLIDAY', label: '春节（除夕）' },
    { date: '2026-02-17', dayType: 'HOLIDAY', label: '春节' },
    { date: '2026-02-18', dayType: 'HOLIDAY', label: '春节' },
    { date: '2026-02-19', dayType: 'HOLIDAY', label: '春节' },
    { date: '2026-02-20', dayType: 'HOLIDAY', label: '春节' },
    { date: '2026-02-23', dayType: 'HOLIDAY', label: '春节' },
    { date: '2026-02-28', dayType: 'WORKDAY', label: '春节调休上班' },
    { date: '2026-04-04', dayType: 'HOLIDAY', label: '清明节' },
    { date: '2026-04-06', dayType: 'HOLIDAY', label: '清明节补休' },
    { date: '2026-05-01', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2026-05-04', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2026-05-05', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2026-05-09', dayType: 'WORKDAY', label: '劳动节调休上班' },
    { date: '2026-06-19', dayType: 'HOLIDAY', label: '端午节' },
    { date: '2026-09-20', dayType: 'WORKDAY', label: '国庆节调休上班' },
    { date: '2026-09-25', dayType: 'HOLIDAY', label: '中秋节' },
    { date: '2026-10-01', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2026-10-02', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2026-10-05', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2026-10-06', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2026-10-07', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2026-10-10', dayType: 'WORKDAY', label: '国庆节调休上班' },
  ],
  2027: [
    { date: '2027-01-01', dayType: 'HOLIDAY', label: '元旦' },
    { date: '2027-02-05', dayType: 'HOLIDAY', label: '春节（除夕）' },
    { date: '2027-02-06', dayType: 'HOLIDAY', label: '春节' },
    { date: '2027-02-08', dayType: 'HOLIDAY', label: '春节' },
    { date: '2027-02-09', dayType: 'HOLIDAY', label: '春节' },
    { date: '2027-02-10', dayType: 'HOLIDAY', label: '春节' },
    { date: '2027-02-11', dayType: 'HOLIDAY', label: '春节' },
    { date: '2027-02-14', dayType: 'WORKDAY', label: '春节调休上班' },
    { date: '2027-04-05', dayType: 'HOLIDAY', label: '清明节' },
    { date: '2027-05-03', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2027-05-04', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2027-05-05', dayType: 'HOLIDAY', label: '劳动节' },
    { date: '2027-06-09', dayType: 'HOLIDAY', label: '端午节' },
    { date: '2027-09-15', dayType: 'HOLIDAY', label: '中秋节' },
    { date: '2027-10-01', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2027-10-04', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2027-10-05', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2027-10-06', dayType: 'HOLIDAY', label: '国庆节' },
    { date: '2027-10-07', dayType: 'HOLIDAY', label: '国庆节' },
  ],
};

function buildDefaultCalendar(year: number): WorkCalendarPayload {
  const fallbackDays: WorkCalendarDay[] = [
    { date: `${year}-01-01`, dayType: 'HOLIDAY', label: '元旦' },
    { date: `${year}-05-01`, dayType: 'HOLIDAY', label: '劳动节' },
    { date: `${year}-10-01`, dayType: 'HOLIDAY', label: '国庆节' },
  ];
  return {
    year,
    days: (CN_HOLIDAY_PRESETS[year] || fallbackDays).map((d) => ({ ...d })),
    dailyReportDeadline: '20:00',
    dailyReportBackfillDays: 7,
    autoRemindMissingReport: true,
  };
}

const DEFAULT_HR_RULES: HrRuleSet = {
  probationMonthsDefault: 3,
  certExpiryWarnDays: 120,
  certExpiryCriticalDays: 30,
  annualLeaveTiers: [
    { minYears: 0, days: 5 },
    { minYears: 10, days: 10 },
    { minYears: 20, days: 15 },
  ],
  perfGradeThresholds: [
    { grade: 'S', minScore: 95, targetRatioPct: 10 },
    { grade: 'A', minScore: 85, targetRatioPct: 20 },
    { grade: 'B+', minScore: 75, targetRatioPct: 40 },
    { grade: 'B', minScore: 60, targetRatioPct: 20 },
    { grade: 'C', minScore: 0, targetRatioPct: 10 },
  ],
  nineBoxCutoffs: {
    compHigh: 89,
    compMid: 78,
    perfHighGrades: ['S', 'A'],
    perfMidGrades: ['B+'],
  },
  competencyWeights: [20, 20, 20, 20, 20],
};

const DEFAULT_KPI_RULES: KpiRuleSet = {
  maxUncappedRatePct: 130,
  coverageAlertMultiplier: 1.5,
  enforceBaselineFloor: false,
  gradeBands: [
    { grade: 'S', minScore: 100, color: '#0F8A5F' },
    { grade: 'A', minScore: 90, color: '#2356D8' },
    { grade: 'B+', minScore: 80, color: '#4338CA' },
    { grade: 'B', minScore: 70, color: '#D97706' },
    { grade: 'C', minScore: 0, color: '#DC2626' },
  ],
};

function normalizeCalendarPayload(raw: Partial<WorkCalendarPayload> | null | undefined, year: number): WorkCalendarPayload {
  const base = buildDefaultCalendar(year);
  if (!raw || typeof raw !== 'object') return base;
  const days: WorkCalendarDay[] = Array.isArray(raw.days)
    ? raw.days
        .filter((d): d is WorkCalendarDay => Boolean(d && typeof d.date === 'string' && d.date.trim()))
        .map((d): WorkCalendarDay => ({
          date: d.date.trim(),
          dayType: d.dayType === 'WORKDAY' ? 'WORKDAY' : 'HOLIDAY',
          label: (d.label || '').trim() || (d.dayType === 'WORKDAY' ? '调休上班' : '法定节假日'),
        }))
        .sort((a, b) => a.date.localeCompare(b.date))
    : base.days;
  return {
    year: Number(raw.year) || year,
    days,
    dailyReportDeadline: typeof raw.dailyReportDeadline === 'string' && /^\d{2}:\d{2}$/.test(raw.dailyReportDeadline)
      ? raw.dailyReportDeadline
      : base.dailyReportDeadline,
    dailyReportBackfillDays: Number.isFinite(Number(raw.dailyReportBackfillDays))
      ? Math.max(0, Math.round(Number(raw.dailyReportBackfillDays)))
      : base.dailyReportBackfillDays,
    autoRemindMissingReport: typeof raw.autoRemindMissingReport === 'boolean'
      ? raw.autoRemindMissingReport
      : base.autoRemindMissingReport,
  };
}

function normalizeHrRuleSet(raw: Partial<HrRuleSet> | null | undefined): HrRuleSet {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_HR_RULES };
  const weights = Array.isArray(raw.competencyWeights) && raw.competencyWeights.length === 5
    ? raw.competencyWeights.map((w) => Math.max(0, Math.round(Number(w) || 0)))
    : [...DEFAULT_HR_RULES.competencyWeights];
  return {
    probationMonthsDefault: Number.isFinite(Number(raw.probationMonthsDefault))
      ? Math.max(1, Math.min(12, Math.round(Number(raw.probationMonthsDefault))))
      : DEFAULT_HR_RULES.probationMonthsDefault,
    certExpiryWarnDays: Number.isFinite(Number(raw.certExpiryWarnDays))
      ? Math.max(7, Math.round(Number(raw.certExpiryWarnDays)))
      : DEFAULT_HR_RULES.certExpiryWarnDays,
    certExpiryCriticalDays: Number.isFinite(Number(raw.certExpiryCriticalDays))
      ? Math.max(1, Math.round(Number(raw.certExpiryCriticalDays)))
      : DEFAULT_HR_RULES.certExpiryCriticalDays,
    annualLeaveTiers: Array.isArray(raw.annualLeaveTiers) && raw.annualLeaveTiers.length > 0
      ? raw.annualLeaveTiers.map((t) => ({
          minYears: Math.max(0, Math.round(Number(t.minYears) || 0)),
          days: Math.max(0, Math.round(Number(t.days) || 0)),
        }))
      : DEFAULT_HR_RULES.annualLeaveTiers.map((t) => ({ ...t })),
    perfGradeThresholds: Array.isArray(raw.perfGradeThresholds) && raw.perfGradeThresholds.length > 0
      ? raw.perfGradeThresholds.map((p) => ({
          grade: String(p.grade || 'B').trim() || 'B',
          minScore: Math.max(0, Math.min(150, Number(p.minScore) || 0)),
          targetRatioPct: Math.max(0, Math.min(100, Number(p.targetRatioPct) || 0)),
        }))
      : DEFAULT_HR_RULES.perfGradeThresholds.map((p) => ({ ...p })),
    nineBoxCutoffs: {
      compHigh: Number.isFinite(Number(raw.nineBoxCutoffs?.compHigh))
        ? Number(raw.nineBoxCutoffs?.compHigh)
        : DEFAULT_HR_RULES.nineBoxCutoffs.compHigh,
      compMid: Number.isFinite(Number(raw.nineBoxCutoffs?.compMid))
        ? Number(raw.nineBoxCutoffs?.compMid)
        : DEFAULT_HR_RULES.nineBoxCutoffs.compMid,
      perfHighGrades: Array.isArray(raw.nineBoxCutoffs?.perfHighGrades) && raw.nineBoxCutoffs!.perfHighGrades.length > 0
        ? raw.nineBoxCutoffs!.perfHighGrades.map(String)
        : [...DEFAULT_HR_RULES.nineBoxCutoffs.perfHighGrades],
      perfMidGrades: Array.isArray(raw.nineBoxCutoffs?.perfMidGrades) && raw.nineBoxCutoffs!.perfMidGrades.length > 0
        ? raw.nineBoxCutoffs!.perfMidGrades.map(String)
        : [...DEFAULT_HR_RULES.nineBoxCutoffs.perfMidGrades],
    },
    competencyWeights: weights,
  };
}

function normalizeKpiRuleSet(raw: Partial<KpiRuleSet> | null | undefined): KpiRuleSet {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_KPI_RULES };
  return {
    maxUncappedRatePct: Number.isFinite(Number(raw.maxUncappedRatePct))
      ? Math.max(100, Math.min(300, Math.round(Number(raw.maxUncappedRatePct))))
      : DEFAULT_KPI_RULES.maxUncappedRatePct,
    coverageAlertMultiplier: Number.isFinite(Number(raw.coverageAlertMultiplier))
      ? Math.max(0.5, Math.min(5, Number(Number(raw.coverageAlertMultiplier).toFixed(2))))
      : DEFAULT_KPI_RULES.coverageAlertMultiplier,
    enforceBaselineFloor: typeof raw.enforceBaselineFloor === 'boolean'
      ? raw.enforceBaselineFloor
      : DEFAULT_KPI_RULES.enforceBaselineFloor,
    gradeBands: Array.isArray(raw.gradeBands) && raw.gradeBands.length > 0
      ? raw.gradeBands.map((b) => ({
          grade: String(b.grade || 'B').trim() || 'B',
          minScore: Math.max(0, Math.min(200, Number(b.minScore) || 0)),
          color: typeof b.color === 'string' && b.color.trim() ? b.color.trim() : '#2356D8',
        }))
      : DEFAULT_KPI_RULES.gradeBands.map((b) => ({ ...b })),
  };
}

function readLocalJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略受限存储异常
  }
}

function formatWeekday(dateStr: string): string {
  const dt = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return '—';
  return `周${WEEKDAY_CN[dt.getDay()]}`;
}

function rebalanceTo100(values: number[]): number[] {
  if (values.length === 0) return [];
  const safe = values.map((v) => Math.max(1, Math.round(Number(v) || 0)));
  const total = safe.reduce((s, v) => s + v, 0);
  let assigned = 0;
  return safe.map((v, idx) => {
    if (idx === safe.length - 1) return Math.max(0, 100 - assigned);
    const next = Math.max(0, Math.round((v / total) * 100));
    const clamped = Math.min(next, 100 - assigned);
    assigned += clamped;
    return clamped;
  });
}

/* ============================================================================
 * 组件主体
 * ========================================================================== */

type SectionKey = 'calendar' | 'hr' | 'kpi';

export const WorkCalendarRulesTab: React.FC<{
  onDraftState?: (dirty: boolean, saving: boolean) => void;
}> = ({ onDraftState }) => {
  const { pushToast } = useOAStore();
  const currentYear = new Date().getFullYear();
  const [section, setSection] = useState<SectionKey>('calendar');
  const [year, setYear] = useState<number>(currentYear);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  // 模块 1：通用节假日与日报规则
  const [calendar, setCalendar] = useState<WorkCalendarPayload>(() => buildDefaultCalendar(currentYear));
  const [savedCalendarSnap, setSavedCalendarSnap] = useState<WorkCalendarPayload>(() => buildDefaultCalendar(currentYear));
  const [dayTypeFilter, setDayTypeFilter] = useState<'ALL' | 'HOLIDAY' | 'WORKDAY'>('ALL');
  const [monthFilter, setMonthFilter] = useState<number | null>(null);
  const [activeGridMonth, setActiveGridMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [newDate, setNewDate] = useState(`${currentYear}-01-01`);
  const [newDayType, setNewDayType] = useState<'HOLIDAY' | 'WORKDAY'>('HOLIDAY');
  const [newDayLabel, setNewDayLabel] = useState('');

  // 模块 2：人事绩效与九宫格规则
  const [hrRules, setHrRules] = useState<HrRuleSet>(() => ({ ...DEFAULT_HR_RULES }));
  const [savedHrSnap, setSavedHrSnap] = useState<HrRuleSet>(() => ({ ...DEFAULT_HR_RULES }));

  // 模块 3：KPI 考核规则
  const [kpiRules, setKpiRules] = useState<KpiRuleSet>(() => ({ ...DEFAULT_KPI_RULES }));
  const [savedKpiSnap, setSavedKpiSnap] = useState<KpiRuleSet>(() => ({ ...DEFAULT_KPI_RULES }));

  const loadCalendar = useCallback(async (targetYear: number) => {
    if (API_MODE !== 'remote') {
      const local = readLocalJson<WorkCalendarPayload>(`${CALENDAR_STORAGE_PREFIX}${targetYear}`);
      const norm = normalizeCalendarPayload(local, targetYear);
      setCalendar(norm);
      setSavedCalendarSnap(norm);
      return;
    }
    const res = await request<WorkCalendarPayload>(`/rules/public/calendar?year=${targetYear}`);
    const norm = normalizeCalendarPayload(res.data, targetYear);
    setCalendar(norm);
    setSavedCalendarSnap(norm);
  }, []);

  const loadHrAndKpi = useCallback(async () => {
    if (API_MODE !== 'remote') {
      const hr = normalizeHrRuleSet(readLocalJson<HrRuleSet>(HR_RULES_STORAGE_KEY));
      const kpi = normalizeKpiRuleSet(readLocalJson<KpiRuleSet>(KPI_RULES_STORAGE_KEY));
      setHrRules(hr);
      setSavedHrSnap(hr);
      setKpiRules(kpi);
      setSavedKpiSnap(kpi);
      return;
    }
    const [hrRes, kpiRes] = await Promise.all([
      request<HrRuleSet>('/admin/rules/sets/hr').catch(() => request<HrRuleSet>('/rules/public/hr')),
      request<KpiRuleSet>('/admin/rules/sets/kpi').catch(() => request<KpiRuleSet>('/rules/public/kpi')),
    ]);
    const hr = normalizeHrRuleSet(hrRes.data);
    const kpi = normalizeKpiRuleSet(kpiRes.data);
    setHrRules(hr);
    setSavedHrSnap(hr);
    setKpiRules(kpi);
    setSavedKpiSnap(kpi);
  }, []);

  const loadAll = useCallback(async (targetYear: number) => {
    setLoading(true);
    try {
      await Promise.all([loadCalendar(targetYear), loadHrAndKpi()]);
    } catch {
      pushToast('规则加载失败，已回退默认配置', 'warning');
    } finally {
      setLoading(false);
    }
  }, [loadCalendar, loadHrAndKpi, pushToast]);

  useEffect(() => {
    void loadAll(year);
  }, [loadAll, year]);

  useEffect(() => {
    setNewDate(`${year}-01-01`);
    setMonthFilter(null);
    setActiveGridMonth(year === currentYear ? new Date().getMonth() + 1 : 1);
  }, [currentYear, year]);

  const isCalendarDirty = useMemo(
    () => JSON.stringify(calendar) !== JSON.stringify(savedCalendarSnap),
    [calendar, savedCalendarSnap]
  );
  const isHrDirty = useMemo(
    () => JSON.stringify(hrRules) !== JSON.stringify(savedHrSnap),
    [hrRules, savedHrSnap]
  );
  const isKpiDirty = useMemo(
    () => JSON.stringify(kpiRules) !== JSON.stringify(savedKpiSnap),
    [kpiRules, savedKpiSnap]
  );
  const isCurrentDirty =
    section === 'calendar' ? isCalendarDirty : section === 'hr' ? isHrDirty : isKpiDirty;

  React.useEffect(() => {
    onDraftState?.(isCalendarDirty || isHrDirty || isKpiDirty, saving);
  }, [onDraftState, isCalendarDirty, isHrDirty, isKpiDirty, saving]);

  const calendarDayMap = useMemo(() => {
    const map = new Map<string, WorkCalendarDay>();
    for (const d of calendar.days) map.set(d.date, d);
    return map;
  }, [calendar.days]);

  const activeMonthCells = useMemo(() => {
    const firstDate = new Date(year, activeGridMonth - 1, 1);
    const totalDays = new Date(year, activeGridMonth, 0).getDate();
    const firstWeekdayMon = (firstDate.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
    const todayIso = new Date().toISOString().slice(0, 10);
    const cells: Array<
      | { empty: true; key: string }
      | {
          empty: false;
          key: string;
          day: number;
          dateStr: string;
          isWeekend: boolean;
          isToday: boolean;
          entry?: WorkCalendarDay;
        }
    > = [];
    for (let i = 0; i < firstWeekdayMon; i += 1) {
      cells.push({ empty: true, key: `pad-${i}` });
    }
    for (let day = 1; day <= totalDays; day += 1) {
      const dateStr = `${year}-${String(activeGridMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const wd = new Date(year, activeGridMonth - 1, day).getDay();
      cells.push({
        empty: false,
        key: dateStr,
        day,
        dateStr,
        isWeekend: wd === 0 || wd === 6,
        isToday: dateStr === todayIso,
        entry: calendarDayMap.get(dateStr),
      });
    }
    return cells;
  }, [activeGridMonth, calendarDayMap, year]);

  const handleToggleCalendarCell = (dateStr: string, isWeekend: boolean) => {
    const existing = calendarDayMap.get(dateStr);
    setNewDate(dateStr);
    if (!existing) {
      const nextType: 'HOLIDAY' | 'WORKDAY' = isWeekend ? 'WORKDAY' : 'HOLIDAY';
      const nextLabel = nextType === 'WORKDAY' ? '调休上班' : '法定节假日';
      setCalendar((prev) => ({
        ...prev,
        days: [...prev.days, { date: dateStr, dayType: nextType, label: nextLabel }].sort((a, b) =>
          a.date.localeCompare(b.date)
        ),
      }));
    } else if (isWeekend && existing.dayType === 'WORKDAY') {
      setCalendar((prev) => ({
        ...prev,
        days: prev.days.map((d) =>
          d.date === dateStr ? { ...d, dayType: 'HOLIDAY', label: '法定节假日' } : d
        ),
      }));
    } else {
      setCalendar((prev) => ({
        ...prev,
        days: prev.days.filter((d) => d.date !== dateStr),
      }));
    }
  };

  const handleRevertCurrent = () => {
    if (section === 'calendar') setCalendar(savedCalendarSnap);
    else if (section === 'hr') setHrRules(savedHrSnap);
    else setKpiRules(savedKpiSnap);
    pushToast('已还原未保存的修改', 'info');
  };

  // 日历统计
  const calendarStats = useMemo(() => {
    const holidays = calendar.days.filter((d) => d.dayType === 'HOLIDAY').length;
    const workdays = calendar.days.filter((d) => d.dayType === 'WORKDAY').length;
    const byMonth = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const prefix = `${calendar.year}-${String(m).padStart(2, '0')}-`;
      const items = calendar.days.filter((d) => d.date.startsWith(prefix));
      return {
        month: m,
        holidays: items.filter((d) => d.dayType === 'HOLIDAY').length,
        workdays: items.filter((d) => d.dayType === 'WORKDAY').length,
      };
    });
    return { holidays, workdays, byMonth };
  }, [calendar]);

  const filteredCalendarDays = useMemo(() => {
    return calendar.days.filter((d) => {
      if (dayTypeFilter !== 'ALL' && d.dayType !== dayTypeFilter) return false;
      if (monthFilter !== null) {
        const prefix = `${calendar.year}-${String(monthFilter).padStart(2, '0')}-`;
        if (!d.date.startsWith(prefix)) return false;
      }
      return true;
    });
  }, [calendar, dayTypeFilter, monthFilter]);

  // HR 实时校验
  const perfRatioSum = useMemo(
    () => hrRules.perfGradeThresholds.reduce((s, r) => s + (Number(r.targetRatioPct) || 0), 0),
    [hrRules.perfGradeThresholds]
  );
  const compWeightSum = useMemo(
    () => hrRules.competencyWeights.reduce((s, w) => s + (Number(w) || 0), 0),
    [hrRules.competencyWeights]
  );
  const hrValidationError = useMemo(() => {
    if (hrRules.certExpiryCriticalDays > hrRules.certExpiryWarnDays) {
      return '紧急预警天数不能大于临期预警天数';
    }
    if (Math.abs(perfRatioSum - 100) > 0.01) {
      return `绩效正态分布比例合计须为 100%（当前 ${perfRatioSum}%）`;
    }
    if (hrRules.nineBoxCutoffs.compMid >= hrRules.nineBoxCutoffs.compHigh) {
      return '九宫格能力高分界线须大于中分界线';
    }
    if (Math.abs(compWeightSum - 100) > 0.01) {
      return `五维能力权重合计须为 100%（当前 ${compWeightSum}%）`;
    }
    return '';
  }, [hrRules, perfRatioSum, compWeightSum]);

  const kpiValidationError = useMemo(() => {
    if (kpiRules.maxUncappedRatePct < 100) return '不封顶上限比例不能低于 100%';
    if (kpiRules.coverageAlertMultiplier <= 0) return '必签覆盖预警倍数须大于 0';
    if (kpiRules.gradeBands.length === 0) return '至少保留 1 个评分等级区间';
    return '';
  }, [kpiRules]);

  const currentValidationError =
    section === 'hr' ? hrValidationError : section === 'kpi' ? kpiValidationError : '';

  const handleImportPreset = () => {
    const preset = CN_HOLIDAY_PRESETS[year];
    if (!preset) {
      pushToast(`暂未内置 ${year} 年官方排期，请手动添加日期`, 'info');
      return;
    }
    setCalendar((prev) => ({
      ...prev,
      year,
      days: preset.map((d) => ({ ...d })),
    }));
    pushToast(`已导入 ${year} 年法定节假日与调休预设（${preset.length} 天）`, 'success');
  };

  const handleAddCalendarDay = () => {
    const cleanDate = newDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      pushToast('请选择有效日期', 'warning');
      return;
    }
    if (!cleanDate.startsWith(`${year}-`)) {
      pushToast(`日期须属于当前配置年度 ${year} 年`, 'warning');
      return;
    }
    const label = newDayLabel.trim() || (newDayType === 'HOLIDAY' ? '法定节假日' : '调休上班');
    setCalendar((prev) => {
      const nextDays = [
        ...prev.days.filter((d) => d.date !== cleanDate),
        { date: cleanDate, dayType: newDayType, label },
      ].sort((a, b) => a.date.localeCompare(b.date));
      return { ...prev, days: nextDays };
    });
    setNewDayLabel('');
  };

  const handleRemoveCalendarDay = (dateStr: string) => {
    setCalendar((prev) => ({
      ...prev,
      days: prev.days.filter((d) => d.date !== dateStr),
    }));
  };

  const toggleNineBoxGrade = (bucket: 'perfHighGrades' | 'perfMidGrades', grade: string) => {
    setHrRules((prev) => {
      const otherBucket = bucket === 'perfHighGrades' ? 'perfMidGrades' : 'perfHighGrades';
      const exists = prev.nineBoxCutoffs[bucket].includes(grade);
      const nextCurrent = exists
        ? prev.nineBoxCutoffs[bucket].filter((g) => g !== grade)
        : [...prev.nineBoxCutoffs[bucket], grade];
      const nextOther = prev.nineBoxCutoffs[otherBucket].filter((g) => g !== grade);
      return {
        ...prev,
        nineBoxCutoffs: {
          ...prev.nineBoxCutoffs,
          [bucket]: nextCurrent,
          [otherBucket]: nextOther,
        },
      };
    });
  };

  const handleSaveCurrent = async () => {
    if (saving || currentValidationError) {
      if (currentValidationError) pushToast(currentValidationError, 'warning');
      return;
    }
    setSaving(true);
    try {
      if (section === 'calendar') {
        const payload: WorkCalendarPayload = {
          ...calendar,
          year,
          days: [...calendar.days].sort((a, b) => a.date.localeCompare(b.date)),
        };
        if (API_MODE === 'remote') {
          const res = await request<WorkCalendarPayload>('/admin/rules/calendar', {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          const saved = res.data ? normalizeCalendarPayload(res.data, year) : payload;
          setCalendar(saved);
          setSavedCalendarSnap(saved);
        } else {
          writeLocalJson(`${CALENDAR_STORAGE_PREFIX}${year}`, payload);
          setCalendar(payload);
          setSavedCalendarSnap(payload);
        }
        pushToast(`${year} 年工作日历与日报规则已保存`, 'success');
      } else if (section === 'hr') {
        const sortedHr: HrRuleSet = {
          ...hrRules,
          annualLeaveTiers: [...hrRules.annualLeaveTiers].sort((a, b) => a.minYears - b.minYears),
          perfGradeThresholds: [...hrRules.perfGradeThresholds].sort((a, b) => b.minScore - a.minScore),
        };
        if (API_MODE === 'remote') {
          const res = await request<HrRuleSet>('/admin/rules/sets/hr', {
            method: 'PUT',
            body: JSON.stringify(sortedHr),
          });
          const saved = res.data ? normalizeHrRuleSet(res.data) : sortedHr;
          setHrRules(saved);
          setSavedHrSnap(saved);
        } else {
          writeLocalJson(HR_RULES_STORAGE_KEY, sortedHr);
          setHrRules(sortedHr);
          setSavedHrSnap(sortedHr);
        }
        pushToast('人事绩效与九宫格规则已保存', 'success');
      } else {
        const sortedKpi: KpiRuleSet = {
          ...kpiRules,
          gradeBands: [...kpiRules.gradeBands].sort((a, b) => b.minScore - a.minScore),
        };
        if (API_MODE === 'remote') {
          const res = await request<KpiRuleSet>('/admin/rules/sets/kpi', {
            method: 'PUT',
            body: JSON.stringify(sortedKpi),
          });
          const saved = res.data ? normalizeKpiRuleSet(res.data) : sortedKpi;
          setKpiRules(saved);
          setSavedKpiSnap(saved);
        } else {
          writeLocalJson(KPI_RULES_STORAGE_KEY, sortedKpi);
          setKpiRules(sortedKpi);
          setSavedKpiSnap(sortedKpi);
        }
        pushToast('KPI 考核规则已保存', 'success');
      }
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1500);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存失败，请重试', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pb-6">
      {/* 顶部四联摘要指标带 */}
      <MetricBand cols={4}>
        <MetricTile
          label={`${year} 年日历排期`}
          value={calendarStats.holidays}
          unit="天假日"
          subLabel={`周末调休上班 ${calendarStats.workdays} 天`}
          icon={<CalendarDays className="h-3.5 w-3.5" />}
          tone="brand"
          active={section === 'calendar'}
          onClick={() => setSection('calendar')}
        />
        <MetricTile
          label="日报截止时间"
          value={calendar.dailyReportDeadline}
          subLabel={
            calendar.dailyReportBackfillDays === 0
              ? '补填不限天数'
              : `允许补填 ${calendar.dailyReportBackfillDays} 天`
          }
          icon={<Clock3 className="h-3.5 w-3.5" />}
          tone="emerald"
          onClick={() => setSection('calendar')}
        />
        <MetricTile
          label="证书预警 / 九宫格"
          value={`${hrRules.certExpiryWarnDays}天`}
          subLabel={`紧急 ${hrRules.certExpiryCriticalDays}天 · 能力高线 ≥${hrRules.nineBoxCutoffs.compHigh}`}
          icon={<ShieldAlert className="h-3.5 w-3.5" />}
          tone="amber"
          active={section === 'hr'}
          onClick={() => setSection('hr')}
        />
        <MetricTile
          label="KPI 不封顶 / 覆盖线"
          value={`${kpiRules.maxUncappedRatePct}%`}
          subLabel={`必签覆盖 ${kpiRules.coverageAlertMultiplier}x · ${kpiRules.gradeBands.length} 档评级`}
          icon={<Target className="h-3.5 w-3.5" />}
          tone="violet"
          active={section === 'kpi'}
          onClick={() => setSection('kpi')}
        />
      </MetricBand>

      {/* 内嵌式单行子模块切换与保存条（避免双层全宽顶栏） */}
      <div className="mb-4 px-3 sm:px-4 lg:px-6">
        <div className="flex flex-col gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <SegmentedTabs
              layoutId="work-calendar-rules-subtab"
              value={section}
              onChange={(v) => setSection(v as SectionKey)}
              className="shrink-0 flex-nowrap"
              options={[
                { value: 'calendar', label: '节假日与日报', count: calendar.days.length },
                { value: 'hr', label: '人事与九宫格' },
                { value: 'kpi', label: 'KPI 考核' },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {isCurrentDirty && (
              <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200">
                未保存
              </span>
            )}
            {section === 'calendar' && (
              <select
                aria-label="配置年度"
                value={year}
                disabled={loading || saving}
                  onChange={(e) => {
                    if (isCalendarDirty || isHrDirty || isKpiDirty) {
                      pushToast('请先保存或还原日历与人资规则', 'warning');
                      return;
                    }
                    setYear(Number(e.target.value));
                  }}
                className="oa-input h-8 w-auto py-1 text-xs font-semibold tabular-nums"
              >
                {[currentYear - 1, currentYear, currentYear + 1, currentYear + 2].map((y) => (
                  <option key={y} value={y}>
                    {y} 年
                  </option>
                ))}
              </select>
            )}
            {isCurrentDirty && (
              <button
                type="button"
                disabled={saving}
                onClick={handleRevertCurrent}
                className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                还原
              </button>
            )}
            <button
              type="button"
              disabled={loading || saving}
              onClick={() => {
                  if (isCalendarDirty || isHrDirty || isKpiDirty) {
                    pushToast('请先保存或还原日历与人资规则', 'warning');
                    return;
                  }
                  void loadAll(year);
                }}
              className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={saving || Boolean(currentValidationError)}
              onClick={() => void handleSaveCurrent()}
              className={`h-8 px-3.5 text-xs ${
                savedFlash
                  ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                  : 'oa-btn-brand disabled:cursor-not-allowed disabled:opacity-50'
              }`}
            >
              {savedFlash ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  已保存
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  {saving ? '保存中...' : '保存规则'}
                </>
              )}
            </motion.button>
          </div>
        </div>
      </div>

      {currentValidationError && (
        <div className="mx-3 mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/85 px-4 py-2.5 text-xs font-medium text-[#DC2626] sm:mx-4 lg:mx-6">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{currentValidationError}</span>
        </div>
      )}

      <AnimatePresence mode="wait">
        {/* ================= 模块 1：通用节假日与日报规则 ================= */}
        {section === 'calendar' && (
          <motion.div
            key="sec-calendar"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4 px-3 pb-6 sm:px-4 lg:px-6"
          >
            <SurfaceCard
              title={`${year} 年法定节假日与调休排期`}
              icon={<CalendarDays className="h-3.5 w-3.5" />}
              tone="brand"
              badge={`${calendarStats.holidays} 假日 / ${calendarStats.workdays} 调休`}
              extra={
                <div className="flex flex-wrap items-center gap-2">
                  <FilterPillGroup
                    layoutId="cal-day-type-filter"
                    value={dayTypeFilter}
                    onChange={(v) => setDayTypeFilter(v as typeof dayTypeFilter)}
                    options={[
                      { value: 'ALL', label: '全部', count: calendar.days.length },
                      { value: 'HOLIDAY', label: '节假日', count: calendarStats.holidays },
                      { value: 'WORKDAY', label: '调休上班', count: calendarStats.workdays },
                    ]}
                  />
                  <button
                    type="button"
                    onClick={handleImportPreset}
                    className="oa-btn-subtle h-7 px-2.5 text-[11px]"
                  >
                    <Download className="h-3 w-3" />
                    一键导入 {year} 年预设
                  </button>
                </div>
              }
            >
              <div className="space-y-4 text-xs">
                {/* 12 个月排期概览条（点击切换下方月历格子并筛选清单） */}
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 lg:grid-cols-12">
                  {calendarStats.byMonth.map((m) => {
                    const active = activeGridMonth === m.month;
                    const filtered = monthFilter === m.month;
                    const hasAny = m.holidays > 0 || m.workdays > 0;
                    return (
                      <button
                        key={m.month}
                        type="button"
                        onClick={() => {
                          setActiveGridMonth(m.month);
                          setMonthFilter((cur) => (cur === m.month ? null : m.month));
                        }}
                        className={`flex flex-col items-center rounded-lg border px-2 py-2 transition active:scale-[0.97] ${
                          active
                            ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8] shadow-[inset_0_1px_0_#FFFFFF]'
                            : hasAny
                            ? 'border-[#E2E8F0] bg-[#FAFBFD] text-slate-700 hover:border-[#9BB8FD]'
                            : 'border-[#EDF2F7] bg-white text-slate-400 hover:border-[#CBD5E1]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
                          {m.month}月
                          {filtered && <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />}
                        </span>
                        <div className="mt-1 flex items-center gap-1 font-mono text-[10px] tabular-nums">
                          {m.holidays > 0 && (
                            <span className="rounded bg-rose-50 px-1 text-[#DC2626]">休{m.holidays}</span>
                          )}
                          {m.workdays > 0 && (
                            <span className="rounded bg-amber-50 px-1 text-[#B45309]">班{m.workdays}</span>
                          )}
                          {!hasAny && <span className="text-slate-300">—</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* 可视化月历格子交互区（点击任意日期快速切换 休 / 班 / 清除） */}
                <div className="border-t border-[#EDF2F7] pt-3.5">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="上一月"
                        disabled={activeGridMonth <= 1}
                        onClick={() => setActiveGridMonth((m) => Math.max(1, m - 1))}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE4F0] bg-white text-slate-600 transition hover:border-[#93B4FD] hover:text-[#2356D8] active:scale-95 disabled:opacity-35"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[84px] text-center font-mono text-xs font-bold tabular-nums text-slate-900">
                        {year} 年 {activeGridMonth} 月
                      </span>
                      <button
                        type="button"
                        aria-label="下一月"
                        disabled={activeGridMonth >= 12}
                        onClick={() => setActiveGridMonth((m) => Math.min(12, m + 1))}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE4F0] bg-white text-slate-600 transition hover:border-[#93B4FD] hover:text-[#2356D8] active:scale-95 disabled:opacity-35"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2.5 w-2.5 rounded-[3px] border border-rose-200 bg-rose-50" />
                        法定节假日
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2.5 w-2.5 rounded-[3px] border border-amber-200 bg-amber-50" />
                        调休上班
                      </span>
                      <span className="hidden text-slate-400 sm:inline">点击日期切换状态</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-400 sm:gap-1.5">
                    {['一', '二', '三', '四', '五', '六', '日'].map((wd, idx) => (
                      <div key={wd} className={`py-1 ${idx >= 5 ? 'text-slate-400/80' : 'text-slate-500'}`}>
                        {wd}
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-1.5">
                    {activeMonthCells.map((cell) => {
                      if (cell.empty) {
                        return <div key={cell.key} className="h-11 sm:h-[54px]" />;
                      }
                      const isHoliday = cell.entry?.dayType === 'HOLIDAY';
                      const isWorkday = cell.entry?.dayType === 'WORKDAY';
                      return (
                        <motion.button
                          key={cell.key}
                          type="button"
                          whileTap={{ scale: 0.94 }}
                          onClick={() => handleToggleCalendarCell(cell.dateStr, cell.isWeekend)}
                          title={`${cell.dateStr} ${cell.entry ? cell.entry.label : cell.isWeekend ? '周末' : '工作日'}（点击切换）`}
                          className={`relative flex h-11 flex-col items-start justify-between rounded-lg border p-1.5 text-left transition sm:h-[54px] sm:p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/35 ${
                            isHoliday
                              ? 'border-rose-200 bg-rose-50/85 text-[#BE123C] hover:border-rose-300'
                              : isWorkday
                              ? 'border-amber-200 bg-amber-50/85 text-[#B45309] hover:border-amber-300'
                              : cell.isWeekend
                              ? 'border-[#EDF2F7] bg-[#F8FAFC] text-slate-400 hover:border-[#CBD5E1] hover:text-slate-600'
                              : 'border-[#E2E8F0] bg-white text-slate-800 hover:border-[#93B4FD] hover:bg-[#F5F8FF]'
                          } ${cell.isToday ? 'ring-1 ring-[#2356D8]' : ''}`}
                        >
                          <div className="flex w-full items-center justify-between gap-0.5">
                            <span className="font-mono text-[11.5px] font-semibold leading-none tabular-nums sm:text-xs">
                              {cell.day}
                            </span>
                            {isHoliday && (
                              <span className="rounded bg-[#DC2626] px-1 py-[1px] text-[9.5px] font-bold leading-none text-white">
                                休
                              </span>
                            )}
                            {isWorkday && (
                              <span className="rounded bg-[#D97706] px-1 py-[1px] text-[9.5px] font-bold leading-none text-white">
                                班
                              </span>
                            )}
                          </div>
                          <span className="hidden w-full truncate text-[10px] leading-tight opacity-85 sm:block">
                            {cell.entry?.label || (cell.isWeekend ? '周末' : '')}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                {/* 新增单日快捷栏 */}
                <div className="flex flex-wrap items-end gap-2.5 border-t border-[#EDF2F7] pt-3.5">
                  <div className="w-36">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500">日期</label>
                    <input
                      type="date"
                      value={newDate}
                      min={`${year}-01-01`}
                      max={`${year}-12-31`}
                      onChange={(e) => setNewDate(e.target.value)}
                      className="oa-input h-8 py-1 text-xs tabular-nums"
                    />
                  </div>
                  <div className="w-36">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500">类型</label>
                    <select
                      value={newDayType}
                      onChange={(e) => setNewDayType(e.target.value as 'HOLIDAY' | 'WORKDAY')}
                      className="oa-input h-8 py-1 text-xs"
                    >
                      <option value="HOLIDAY">法定节假日（放假）</option>
                      <option value="WORKDAY">周末调休（上班）</option>
                    </select>
                  </div>
                  <div className="min-w-[160px] flex-1">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500">节日 / 调休名称</label>
                    <input
                      value={newDayLabel}
                      onChange={(e) => setNewDayLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCalendarDay();
                        }
                      }}
                      placeholder="例如：春节、端午节、国庆调休上班"
                      className="oa-input h-8 py-1 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCalendarDay}
                    className="oa-btn-brand h-8 shrink-0 px-3 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    添加日期
                  </button>
                </div>

                {/* 日期明细表 */}
                <div className="overflow-x-auto border-t border-[#EDF2F7]">
                  <table className="oa-table w-full text-xs">
                    <thead>
                      <tr>
                        <th className="py-2 pl-2 pr-3">日期</th>
                        <th className="px-3 py-2">星期</th>
                        <th className="px-3 py-2">类型</th>
                        <th className="px-3 py-2">标注名称</th>
                        <th className="py-2 pl-3 pr-2 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCalendarDays.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400">
                            {monthFilter ? `${year} 年 ${monthFilter} 月暂无特殊排期` : '暂无节假日或调休记录'}
                          </td>
                        </tr>
                      ) : (
                        filteredCalendarDays.map((item) => (
                          <tr key={item.date} className="oa-row">
                            <td className="py-2 pl-2 pr-3 font-mono font-semibold tabular-nums text-slate-900">
                              {item.date}
                            </td>
                            <td className="px-3 py-2 text-slate-500">{formatWeekday(item.date)}</td>
                            <td className="px-3 py-2">
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                                  item.dayType === 'HOLIDAY'
                                    ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                                    : 'bg-amber-50 text-[#B45309] ring-amber-200'
                                }`}
                              >
                                {item.dayType === 'HOLIDAY' ? '法定节假日' : '调休上班'}
                              </span>
                            </td>
                            <td className="px-3 py-2 font-medium text-slate-800">{item.label}</td>
                            <td className="py-2 pl-3 pr-2 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveCalendarDay(item.date)}
                                className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                                aria-label={`删除日期 ${item.date}`} title="删除该日期"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </SurfaceCard>

            <SurfaceCard
              title="工作日报提交与提醒规则"
              icon={<Clock3 className="h-3.5 w-3.5" />}
              tone="emerald"
            >
              <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">当日提交截止时间</label>
                  <input
                    type="time"
                    value={calendar.dailyReportDeadline}
                    onChange={(e) =>
                      setCalendar((prev) => ({ ...prev, dailyReportDeadline: e.target.value || '20:00' }))
                    }
                    className="oa-input h-8 tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    允许补填天数（0 表示不限）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={calendar.dailyReportBackfillDays}
                    onChange={(e) =>
                      setCalendar((prev) => ({
                        ...prev,
                        dailyReportBackfillDays: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                      }))
                    }
                    className="oa-input h-8 text-right tabular-nums"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5">
                  <div>
                    <div className="font-semibold text-slate-800">未填自动提醒</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      工作日 {calendar.dailyReportDeadline} 前未提交时提醒
                    </div>
                  </div>
                  <SpringSwitch
                    size="md"
                    checked={calendar.autoRemindMissingReport}
                    onChange={(checked) =>
                      setCalendar((prev) => ({
                        ...prev,
                        autoRemindMissingReport: checked,
                      }))
                    }
                    ariaLabel="未填自动提醒"
                  />
                </div>
              </div>
            </SurfaceCard>
          </motion.div>
        )}

        {/* ================= 模块 2：人事绩效与九宫格规则 ================= */}
        {section === 'hr' && (
          <motion.div
            key="sec-hr"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4 px-3 pb-6 sm:px-4 lg:px-6"
          >
            <SurfaceCard
              title="试用期、证书预警与司龄年假折算"
              icon={<Users className="h-3.5 w-3.5" />}
              tone="brand"
            >
              <div className="space-y-5 text-xs">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-700">默认试用期（月）</label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={hrRules.probationMonthsDefault}
                      onChange={(e) =>
                        setHrRules((prev) => ({
                          ...prev,
                          probationMonthsDefault: Math.max(1, Math.min(12, Number(e.target.value) || 1)),
                        }))
                      }
                      className="oa-input h-8 text-right tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-700">证书临期预警天数</label>
                    <input
                      type="number"
                      min={7}
                      max={365}
                      value={hrRules.certExpiryWarnDays}
                      onChange={(e) =>
                        setHrRules((prev) => ({
                          ...prev,
                          certExpiryWarnDays: Math.max(7, Math.min(365, Number(e.target.value) || 7)),
                        }))
                      }
                      className="oa-input h-8 text-right tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-700">证书紧急预警天数</label>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={hrRules.certExpiryCriticalDays}
                      onChange={(e) =>
                        setHrRules((prev) => ({
                          ...prev,
                          certExpiryCriticalDays: Math.max(1, Math.min(180, Number(e.target.value) || 1)),
                        }))
                      }
                      className="oa-input h-8 text-right tabular-nums"
                    />
                  </div>
                </div>

                <div className="border-t border-[#EDF2F7] pt-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="font-semibold text-slate-800">司龄年假折算档位表</span>
                    <button
                      type="button"
                      onClick={() =>
                        setHrRules((prev) => ({
                          ...prev,
                          annualLeaveTiers: [
                            ...prev.annualLeaveTiers,
                            {
                              minYears: (prev.annualLeaveTiers[prev.annualLeaveTiers.length - 1]?.minYears ?? 0) + 5,
                              days: (prev.annualLeaveTiers[prev.annualLeaveTiers.length - 1]?.days ?? 5) + 5,
                            },
                          ],
                        }))
                      }
                      className="oa-btn-subtle h-7 px-2.5 text-[11px]"
                    >
                      <Plus className="h-3 w-3" />
                      新增档位
                    </button>
                  </div>
                  <table className="oa-table w-full text-xs">
                    <thead>
                      <tr>
                        <th className="py-2 pl-2">档位</th>
                        <th className="px-3 py-2 text-right">最低司龄 / 工龄（年）</th>
                        <th className="px-3 py-2 text-right">年假额度（天）</th>
                        <th className="py-2 pr-2 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {hrRules.annualLeaveTiers.map((tier, idx) => (
                        <tr key={idx} className="oa-row">
                          <td className="py-2 pl-2 font-medium text-slate-600">第 {idx + 1} 档</td>
                          <td className="px-3 py-2 text-right">
                            <input
                              type="number"
                              min={0}
                              max={50}
                              value={tier.minYears}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setHrRules((prev) => ({
                                  ...prev,
                                  annualLeaveTiers: prev.annualLeaveTiers.map((t, i) =>
                                    i === idx ? { ...t, minYears: val } : t
                                  ),
                                }));
                              }}
                              className="oa-input ml-auto h-7 w-24 py-0 text-right tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <input
                              type="number"
                              min={0}
                              max={60}
                              value={tier.days}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setHrRules((prev) => ({
                                  ...prev,
                                  annualLeaveTiers: prev.annualLeaveTiers.map((t, i) =>
                                    i === idx ? { ...t, days: val } : t
                                  ),
                                }));
                              }}
                              className="oa-input ml-auto h-7 w-24 py-0 text-right font-semibold tabular-nums"
                            />
                          </td>
                          <td className="py-2 pr-2 text-right">
                            <button
                              type="button"
                              disabled={hrRules.annualLeaveTiers.length <= 1}
                              onClick={() =>
                                setHrRules((prev) => ({
                                  ...prev,
                                  annualLeaveTiers: prev.annualLeaveTiers.filter((_, i) => i !== idx),
                                }))
                              }
                              className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] disabled:opacity-30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </SurfaceCard>

            <SurfaceCard
              title="绩效等级分数线与正态分布比例"
              icon={<Award className="h-3.5 w-3.5" />}
              tone="emerald"
              extra={
                <div className="flex items-center gap-2">
                  {Math.abs(perfRatioSum - 100) > 0.01 && (
                    <button
                      type="button"
                      onClick={() => {
                        const balanced = rebalanceTo100(
                          hrRules.perfGradeThresholds.map((r) => r.targetRatioPct)
                        );
                        setHrRules((prev) => ({
                          ...prev,
                          perfGradeThresholds: prev.perfGradeThresholds.map((r, i) => ({
                            ...r,
                            targetRatioPct: balanced[i] ?? 0,
                          })),
                        }));
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#2356D8] hover:text-white"
                    >
                      <Sparkles className="h-3 w-3" />
                      配平 100%
                    </button>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ring-1 ring-inset ${
                      Math.abs(perfRatioSum - 100) <= 0.01
                        ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                        : 'bg-rose-50 text-[#DC2626] ring-rose-200'
                    }`}
                  >
                    {Math.abs(perfRatioSum - 100) <= 0.01 ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    合计 {perfRatioSum}%
                  </span>
                </div>
              }
            >
              <div className="space-y-3 text-xs">
                {/* 分布色带预览 */}
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                  {hrRules.perfGradeThresholds.map((row, i) => {
                    const colors = ['#0F8A5F', '#2356D8', '#4338CA', '#D97706', '#DC2626'];
                    const pct = perfRatioSum > 0 ? (row.targetRatioPct / Math.max(100, perfRatioSum)) * 100 : 0;
                    return (
                      <div
                        key={row.grade + i}
                        style={{ width: `${pct}%`, backgroundColor: colors[i % colors.length] }}
                        title={`${row.grade}：${row.targetRatioPct}%`}
                        className="transition-all duration-300"
                      />
                    );
                  })}
                </div>

                <table className="oa-table w-full text-xs">
                  <thead>
                    <tr>
                      <th className="py-2 pl-2">绩效等级</th>
                      <th className="px-3 py-2 text-right">最低分数线</th>
                      <th className="px-3 py-2 text-right">正态分布建议占比（%）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hrRules.perfGradeThresholds.map((row, idx) => (
                      <tr key={idx} className="oa-row">
                        <td className="py-2 pl-2">
                          <input
                            value={row.grade}
                            onChange={(e) =>
                              setHrRules((prev) => ({
                                ...prev,
                                perfGradeThresholds: prev.perfGradeThresholds.map((r, i) =>
                                  i === idx ? { ...r, grade: e.target.value } : r
                                ),
                              }))
                            }
                            className="oa-input h-7 w-20 py-0 font-bold"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            max={150}
                            value={row.minScore}
                            onChange={(e) =>
                              setHrRules((prev) => ({
                                ...prev,
                                perfGradeThresholds: prev.perfGradeThresholds.map((r, i) =>
                                  i === idx ? { ...r, minScore: Math.max(0, Number(e.target.value) || 0) } : r
                                ),
                              }))
                            }
                            className="oa-input ml-auto h-7 w-24 py-0 text-right tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={row.targetRatioPct}
                            onChange={(e) =>
                              setHrRules((prev) => ({
                                ...prev,
                                perfGradeThresholds: prev.perfGradeThresholds.map((r, i) =>
                                  i === idx
                                    ? { ...r, targetRatioPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }
                                    : r
                                ),
                              }))
                            }
                            className="oa-input ml-auto h-7 w-24 py-0 text-right font-semibold tabular-nums"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SurfaceCard>

            <SurfaceCard
              title="九宫格分界线与五维能力权重"
              icon={<Sliders className="h-3.5 w-3.5" />}
              tone="violet"
              extra={
                <div className="flex items-center gap-2">
                  {Math.abs(compWeightSum - 100) > 0.01 && (
                    <button
                      type="button"
                      onClick={() =>
                        setHrRules((prev) => ({ ...prev, competencyWeights: [20, 20, 20, 20, 20] }))
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#2356D8] hover:text-white"
                    >
                      均分 20%
                    </button>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ring-1 ring-inset ${
                      Math.abs(compWeightSum - 100) <= 0.01
                        ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                        : 'bg-rose-50 text-[#DC2626] ring-rose-200'
                    }`}
                  >
                    权重合计 {compWeightSum}%
                  </span>
                </div>
              }
            >
              <div className="space-y-5 text-xs">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-700">能力高潜分界线（≥）</label>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      value={hrRules.nineBoxCutoffs.compHigh}
                      onChange={(e) =>
                        setHrRules((prev) => ({
                          ...prev,
                          nineBoxCutoffs: {
                            ...prev.nineBoxCutoffs,
                            compHigh: Math.max(50, Math.min(100, Number(e.target.value) || 0)),
                          },
                        }))
                      }
                      className="oa-input h-8 text-right font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-700">能力稳健分界线（≥）</label>
                    <input
                      type="number"
                      min={30}
                      max={99}
                      value={hrRules.nineBoxCutoffs.compMid}
                      onChange={(e) =>
                        setHrRules((prev) => ({
                          ...prev,
                          nineBoxCutoffs: {
                            ...prev.nineBoxCutoffs,
                            compMid: Math.max(30, Math.min(99, Number(e.target.value) || 0)),
                          },
                        }))
                      }
                      className="oa-input h-8 text-right font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-700">高绩效档位</label>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_PERF_GRADES.map((g) => {
                        const selected = hrRules.nineBoxCutoffs.perfHighGrades.includes(g);
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() => toggleNineBoxGrade('perfHighGrades', g)}
                            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                              selected
                                ? 'bg-[#0F8A5F] text-white'
                                : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E2E8F0]'
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-700">中绩效档位</label>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_PERF_GRADES.map((g) => {
                        const selected = hrRules.nineBoxCutoffs.perfMidGrades.includes(g);
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() => toggleNineBoxGrade('perfMidGrades', g)}
                            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                              selected
                                ? 'bg-[#2356D8] text-white'
                                : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E2E8F0]'
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#EDF2F7] pt-4">
                  <div className="mb-2.5 font-semibold text-slate-800">五维胜任力综合得分权重（%）</div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {hrRules.competencyWeights.map((w, idx) => (
                      <div key={idx}>
                        <label className="mb-1 block text-[11px] text-slate-500">能力维度 {idx + 1}</label>
                        <div className="relative">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={w}
                            onChange={(e) => {
                              const nextVal = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setHrRules((prev) => ({
                                ...prev,
                                competencyWeights: prev.competencyWeights.map((val, i) =>
                                  i === idx ? nextVal : val
                                ),
                              }));
                            }}
                            className="oa-input h-8 pr-6 text-right font-semibold tabular-nums"
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            %
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </SurfaceCard>
          </motion.div>
        )}

        {/* ================= 模块 3：KPI 考核规则 ================= */}
        {section === 'kpi' && (
          <motion.div
            key="sec-kpi"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4 px-3 pb-6 sm:px-4 lg:px-6"
          >
            <SurfaceCard
              title="KPI 得分上限与目标覆盖预警"
              icon={<Target className="h-3.5 w-3.5" />}
              tone="brand"
            >
              <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">不封顶达成率上限（%）</label>
                  <input
                    type="number"
                    min={100}
                    max={300}
                    step={5}
                    value={kpiRules.maxUncappedRatePct}
                    onChange={(e) =>
                      setKpiRules((prev) => ({
                        ...prev,
                        maxUncappedRatePct: Math.max(100, Math.min(300, Number(e.target.value) || 100)),
                      }))
                    }
                    className="oa-input h-8 text-right font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">必签覆盖倍数预警线（x）</label>
                  <input
                    type="number"
                    min={0.5}
                    max={5}
                    step={0.1}
                    value={kpiRules.coverageAlertMultiplier}
                    onChange={(e) =>
                      setKpiRules((prev) => ({
                        ...prev,
                        coverageAlertMultiplier: Math.max(0.5, Math.min(5, Number(e.target.value) || 1)),
                      }))
                    }
                    className="oa-input h-8 text-right font-semibold tabular-nums"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5">
                  <div>
                    <div className="font-semibold text-slate-800">全指标基线归零</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">实绩低于基线值时该项得分为 0</div>
                  </div>
                  <SpringSwitch
                    size="md"
                    checked={kpiRules.enforceBaselineFloor}
                    onChange={(checked) =>
                      setKpiRules((prev) => ({
                        ...prev,
                        enforceBaselineFloor: checked,
                      }))
                    }
                    ariaLabel="全指标基线归零"
                  />
                </div>
              </div>
            </SurfaceCard>

            <SurfaceCard
              title="KPI 评分等级区间表"
              icon={<Award className="h-3.5 w-3.5" />}
              tone="emerald"
              extra={
                <button
                  type="button"
                  onClick={() =>
                    setKpiRules((prev) => ({
                      ...prev,
                      gradeBands: [
                        ...prev.gradeBands,
                        { grade: 'D', minScore: 0, color: '#64748B' },
                      ],
                    }))
                  }
                  className="oa-btn-subtle h-7 px-2.5 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  新增等级
                </button>
              }
            >
              <div className="overflow-x-auto text-xs">
                <table className="oa-table w-full min-w-[620px]">
                  <thead>
                    <tr>
                      <th className="py-2 pl-2">等级标识</th>
                      <th className="px-3 py-2 text-right">最低分数线（≥）</th>
                      <th className="px-3 py-2">语义色</th>
                      <th className="px-3 py-2">徽章预览</th>
                      <th className="py-2 pr-2 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kpiRules.gradeBands.map((band, idx) => (
                      <tr key={idx} className="oa-row">
                        <td className="py-2 pl-2">
                          <input
                            value={band.grade}
                            onChange={(e) =>
                              setKpiRules((prev) => ({
                                ...prev,
                                gradeBands: prev.gradeBands.map((b, i) =>
                                  i === idx ? { ...b, grade: e.target.value } : b
                                ),
                              }))
                            }
                            className="oa-input h-7 w-20 py-0 font-bold"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            max={200}
                            value={band.minScore}
                            onChange={(e) =>
                              setKpiRules((prev) => ({
                                ...prev,
                                gradeBands: prev.gradeBands.map((b, i) =>
                                  i === idx ? { ...b, minScore: Math.max(0, Number(e.target.value) || 0) } : b
                                ),
                              }))
                            }
                            className="oa-input ml-auto h-7 w-24 py-0 text-right font-semibold tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {GRADE_COLOR_SWATCHES.map((sw) => (
                              <button
                                key={sw.hex}
                                type="button"
                                title={sw.label}
                                onClick={() =>
                                  setKpiRules((prev) => ({
                                    ...prev,
                                    gradeBands: prev.gradeBands.map((b, i) =>
                                      i === idx ? { ...b, color: sw.hex } : b
                                    ),
                                  }))
                                }
                                style={{ backgroundColor: sw.hex }}
                                className={`h-4 w-4 rounded-full transition ${
                                  band.color.toLowerCase() === sw.hex.toLowerCase()
                                    ? 'scale-110 ring-2 ring-slate-900 ring-offset-1'
                                    : 'opacity-70 hover:opacity-100'
                                }`}
                              />
                            ))}
                            <input
                              value={band.color}
                              onChange={(e) =>
                                setKpiRules((prev) => ({
                                  ...prev,
                                  gradeBands: prev.gradeBands.map((b, i) =>
                                    i === idx ? { ...b, color: e.target.value } : b
                                  ),
                                }))
                              }
                              className="oa-input h-7 w-24 py-0 font-mono text-[11px]"
                            />
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <span
                            style={{
                              color: band.color,
                              backgroundColor: `${band.color}16`,
                              borderColor: `${band.color}40`,
                            }}
                            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums"
                          >
                            {band.grade} 级 · ≥{band.minScore}分
                          </span>
                        </td>
                        <td className="py-2 pr-2 text-right">
                          <button
                            type="button"
                            disabled={kpiRules.gradeBands.length <= 1}
                            onClick={() =>
                              setKpiRules((prev) => ({
                                ...prev,
                                gradeBands: prev.gradeBands.filter((_, i) => i !== idx),
                              }))
                            }
                            className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SurfaceCard>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
