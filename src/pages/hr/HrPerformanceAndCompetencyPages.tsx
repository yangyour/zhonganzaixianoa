import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  CheckCheck,
  CheckCircle2,
  Compass,
  FileCheck2,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  DuoAiStarsIcon,
  DuoApproveSealIcon,
  DuoPlusStarIcon,
} from '@/components/common/ArtisanIcons';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { Employee360Drawer } from '@/components/hr/Employee360Drawer';
import { PerfNormalDistChart } from '@/components/hr/HrAdvancedCharts';
import {
  HR_DRAWER_BODY_CLS,
  HR_HSCROLL_TABS_CLS,
  HR_METRIC_BAND_4_CLS,
  HR_PILL_INLINE_CLS,
  HrCardMetricStrip,
  HrCollapsiblePanel,
  HrFilterToggleButton,
  HrHScrollFade,
  HrMobileCard,
  HrMobileEmptyCard,
  HrMobilePager,
} from '@/components/hr/HrMobileKit';
import { DualPortraitRadar, TrackLevelChip } from '@/components/hr/HrVizWidgets';
import { useViewport } from '@/hooks/useViewport';
import { BenchmarkRankChart } from '@/components/ui/BenchmarkRankChart';
import { BulletBar, RingGauge } from '@/components/ui/DataVizKit';
import {
  ChoiceCardGroup,
  FormField,
  LivePreviewStrip,
  MetricSliderRow,
  QuickPresetChips,
  StepperNumberInput,
} from '@/components/ui/OverlayFormKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  DensityToggle,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  rowPadY,
  type SortState,
  type TableDensity,
} from '@/components/ui/TableKit';
import { TRACK_DIMENSION_LABELS, calcAvgCompetency } from '@/mock/hrSeedData';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import type {
  CompetencyFiveScores,
  HrEmployeeArchive,
  HrPerformanceGrade,
  HrRoleTrack,
  PortraitTrackKey,
} from '@/types/hr';
import {
  analyzePerfCalibration,
  recommendCompetencyAssessment,
} from '@/utils/hrAiEngine';

const GRADES: HrPerformanceGrade[] = ['S', 'A', 'B+', 'B', 'C'];

/* ============================================================================
 * 5. 绩效管理系统 —— 正态分布 + 标杆排行图 + 等级校准与 KPI 联动
 * ========================================================================== */
export const HrPerformancePage: React.FC = () => {
  const navigate = useNavigate();
  const { isMobile } = useViewport();
  const { isFeatureEnabled, pushToast } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const formatEvidenceSummary = useCallback(
    (text: string) => {
      if (channelEnabled) return text;
      return text
        .replace(/、渠道\s*\d+\s*家/g, '')
        .replace(/渠道\s*\d+\s*家、/g, '')
        .replace(/渠道\s*\d+\s*家/g, '');
    },
    [channelEnabled]
  );
  const {
    employees,
    getLiveOaMetrics,
    openEmployee360,
    calibrateEmployeePerf,
    archiveCyclePerfToFiles,
    refreshHrView,
  } = useHRStore();

  useEffect(() => {
    refreshHrView('performance');
  }, [refreshHrView]);

  const [gradeFilter, setGradeFilter] = useState<'全部' | HrPerformanceGrade>('全部');
  const [keyword, setKeyword] = useState('');
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');

  const [calibEmp, setCalibEmp] = useState<HrEmployeeArchive | null>(null);
  const [calibAuditOpen, setCalibAuditOpen] = useState(false);
  const [auditFilter, setAuditFilter] = useState<'all' | 'bias' | 'ok'>('all');
  const [draftGrade, setDraftGrade] = useState<HrPerformanceGrade>('A');
  const [draftScore, setDraftScore] = useState<number>(88);
  const [draftNote, setDraftNote] = useState('');

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status !== '已离职'),
    [employees]
  );

  const calibrationAudits = useMemo(
    () =>
      activeEmployees.filter((e) => e.hasPerformance !== false).map((emp) => ({
        emp,
        analysis: analyzePerfCalibration(
          emp,
          emp.currentPerfGrade,
          emp.currentPerfScore,
          activeEmployees,
          getLiveOaMetrics(emp)
        ),
      })),
    [activeEmployees, getLiveOaMetrics]
  );

  const biasCount = useMemo(
    () => calibrationAudits.filter((a) => Boolean(a.analysis.biasWarning)).length,
    [calibrationAudits]
  );

  const filtered = useMemo(() => {
    const list = activeEmployees.filter((e) => {
      if (gradeFilter !== '全部' && (e.hasPerformance === false || e.currentPerfGrade !== gradeFilter)) return false;
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        return (
          e.name.toLowerCase().includes(kw) ||
          e.dept.toLowerCase().includes(kw) ||
          e.title.toLowerCase().includes(kw)
        );
      }
      return true;
    });

    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      const av =
        key === 'score'
          ? a.currentPerfScore
          : getLiveOaMetrics(a).competencyComposite;
      const bv =
        key === 'score'
          ? b.currentPerfScore
          : getLiveOaMetrics(b).competencyComposite;
      return dir === 'asc' ? av - bv : bv - av;
    });
  }, [activeEmployees, gradeFilter, keyword, sortState, getLiveOaMetrics]);

  const rated = useMemo(() => activeEmployees.filter((e) => e.hasPerformance !== false), [activeEmployees]);
  const highPerfCount = rated.filter(
    (e) => e.currentPerfGrade === 'S' || e.currentPerfGrade === 'A'
  ).length;
  const highPerfPct = Math.round((highPerfCount / Math.max(1, rated.length)) * 100);
  const avgScore = rated.length
    ? (
        rated.reduce((s, e) => s + e.currentPerfScore, 0) / rated.length
      ).toFixed(1)
    : '—';

  const gradeCounts = useMemo<Record<HrPerformanceGrade, number>>(
    () => ({
      S: rated.filter((e) => e.currentPerfGrade === 'S').length,
      A: rated.filter((e) => e.currentPerfGrade === 'A').length,
      'B+': rated.filter((e) => e.currentPerfGrade === 'B+').length,
      B: rated.filter((e) => e.currentPerfGrade === 'B').length,
      C: rated.filter((e) => e.currentPerfGrade === 'C').length,
    }),
    [rated]
  );

  const rankItems = useMemo(
    () =>
      [...rated]
        .sort((a, b) => b.currentPerfScore - a.currentPerfScore)
        .slice(0, 6)
        .map((e) => ({
          id: e.id,
          name: e.name,
          subtitle: `${e.track} · ${e.currentPerfGrade}级`,
          value: e.currentPerfScore,
          metaTag: e.currentPerfGrade,
        })),
    [rated]
  );

  const cellPy = rowPadY(density);

  const [archiving, setArchiving] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const archivePerformance = async () => {
    if (archiving) return;
    setArchiving(true);
    try {
      await archiveCyclePerfToFiles();
    } catch {
      pushToast('归档失败，请重试', 'error');
    } finally {
      setArchiving(false);
    }
  };

  const openCalibrate = (emp: HrEmployeeArchive) => {
    setCalibEmp(emp);
    setDraftGrade(emp.currentPerfGrade);
    setDraftScore(emp.currentPerfScore);
    setDraftNote(emp.evaluatorNote);
  };

  const handleSaveCalibrate = async () => {
    if (!calibEmp || calibrating) return;
    setCalibrating(true);
    try {
      const ok = await calibrateEmployeePerf(calibEmp.id, draftGrade, draftScore, draftNote);
      if (ok) setCalibEmp(null);
    } catch {
      pushToast('绩效核定失败，请重试', 'error');
    } finally {
      setCalibrating(false);
    }
  };

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 (<768px) */}
      <FilterToolbar className="md:hidden !px-3 !py-2.5">
        <div className="flex items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索姓名、部门"
            widthClass="w-full"
            className="min-w-0 flex-1"
          />
          <HrFilterToggleButton
            open={mobileToolsOpen}
            onClick={() => setMobileToolsOpen((v) => !v)}
            label="巡检"
            alertDot={biasCount > 0}
          />
          <button
            type="button"
            disabled={archiving}
            onClick={archivePerformance}
            className="oa-btn-approve h-9 shrink-0 whitespace-nowrap px-2.5 text-xs"
          >
            <DuoApproveSealIcon className="h-3.5 w-3.5 shrink-0" />
            {archiving ? '归档中…' : '归档'}
          </button>
        </div>

        <HrCollapsiblePanel open={mobileToolsOpen}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                setCalibAuditOpen(true);
              }}
              className="oa-btn-ghost h-9 flex-1 justify-center px-2.5 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
              <span>实绩巡检</span>
              {biasCount > 0 && (
                <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-[#B45309] tabular-nums ring-1 ring-inset ring-amber-200/80">
                  {biasCount}
                </span>
              )}
            </button>
            {isFeatureEnabled('kpi.builder') && (
              <button
                type="button"
                onClick={() => navigate('/application/kpi/application-list/lx_performance_protocol')}
                className="oa-btn-ghost h-9 flex-1 justify-center px-2.5 text-xs"
              >
                <Target className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                KPI 指标库
              </button>
            )}
          </div>
        </HrCollapsiblePanel>

        <div className="mt-2">
          <HrHScrollFade>
            <FilterPillGroup
              layoutId="hr-perf-grade-pills-mobile"
              value={gradeFilter}
              onChange={(v) => setGradeFilter(v as typeof gradeFilter)}
              className={`pr-4 ${HR_HSCROLL_TABS_CLS}`}
              options={[
                { value: '全部', label: '全部', count: activeEmployees.length },
                ...GRADES.map((g) => ({
                  value: g,
                  label: g,
                  count: rated.filter((e) => e.currentPerfGrade === g).length,
                })),
              ]}
            />
          </HrHScrollFade>
        </div>
      </FilterToolbar>

      {/* 平板与桌面单行工具条 (>=768px) */}
      <FilterToolbar className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <div className="flex flex-wrap items-center gap-2">
          <FilterPillGroup
            layoutId="hr-perf-grade-pills"
            value={gradeFilter}
            onChange={(v) => setGradeFilter(v as typeof gradeFilter)}
            options={[
              { value: '全部', label: '全部', count: activeEmployees.length },
              ...GRADES.map((g) => ({
                value: g,
                label: g,
                count: rated.filter((e) => e.currentPerfGrade === g).length,
              })),
            ]}
          />
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索姓名、部门"
            widthClass="w-44 lg:w-48"
          />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden lg:block">
            <DensityToggle value={density} onChange={setDensity} />
          </div>
          <button
            type="button"
            onClick={() => setCalibAuditOpen(true)}
            className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
            <span>实绩巡检</span>
            {biasCount > 0 && (
              <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-[#B45309] tabular-nums ring-1 ring-inset ring-amber-200/80">
                {biasCount}
              </span>
            )}
          </button>
          {isFeatureEnabled('kpi.builder') && (
            <button
              type="button"
              onClick={() => navigate('/application/kpi/application-list/lx_performance_protocol')}
              className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
            >
              <Target className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
              KPI 指标库
            </button>
          )}
          <button
            type="button"
            disabled={archiving}
            onClick={archivePerformance}
            className="oa-btn-approve h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <DuoApproveSealIcon className="h-3.5 w-3.5 shrink-0" />
            {archiving ? '归档中…' : '归档绩效'}
          </button>
        </div>
      </FilterToolbar>

      <MetricBand cols={4} className={HR_METRIC_BAND_4_CLS}>
        <MetricTile
          label="本年度已核定人数"
          value={rated.length}
          unit="人"
          subLabel={`S 级 ${gradeCounts.S} 人 · A 级 ${gradeCounts.A} 人`}
          icon={<Award className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="S / A 绩优占比"
          value={`${highPerfPct}%`}
          progress={highPerfPct}
          subLabel={`共 ${highPerfCount} 人`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="全员平均考核分"
          value={avgScore}
          unit="分"
          subLabel="绩优基准 88 分"
          icon={<Target className="h-3.5 w-3.5" />}
          tone="teal"
        />
        <MetricTile
          label="调薪晋升资格达标"
          value={highPerfCount}
          unit="人"
          subLabel={`占参评人数 ${highPerfPct}%`}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      {/* 上半区：左正态分布校准 + 右绩优标杆榜（1024px 及以上双栏并排） */}
      <div className="grid grid-cols-1 gap-3.5 px-3 sm:gap-4 sm:px-4 lg:grid-cols-12 lg:px-6">
        <SurfaceCard
          title="本年度绩效等级分布"
          badge={`${rated.length} 人`}
          icon={<Award className="h-3.5 w-3.5" />}
          className="lg:col-span-7"
        >
          <PerfNormalDistChart
            counts={gradeCounts}
            total={rated.length}
            selectedGrade={gradeFilter}
            onSelectGrade={setGradeFilter}
          />
          <div className="mt-4 grid grid-cols-2 gap-y-1 border-t border-[#EDF2F7] pt-3 md:grid-cols-4 md:divide-x md:divide-[#EDF2F7] lg:grid-cols-2 lg:divide-x-0 xl:grid-cols-4 xl:divide-x">
            {[
              {
                key: 'S' as HrPerformanceGrade,
                grade: 'S 卓越',
                guide: '建议 ≤20%',
                maxPct: 20,
                count: rated.filter((e) => e.currentPerfGrade === 'S').length,
                tone: 'text-[#2356D8]',
              },
              {
                key: 'A' as HrPerformanceGrade,
                grade: 'A 优秀',
                guide: '建议 30%',
                maxPct: 40,
                count: rated.filter((e) => e.currentPerfGrade === 'A').length,
                tone: 'text-[#0F8A5F]',
              },
              {
                key: 'B+' as HrPerformanceGrade,
                grade: 'B+ 良好',
                guide: '建议 35%',
                maxPct: 45,
                count: rated.filter((e) => e.currentPerfGrade === 'B+').length,
                tone: 'text-[#0E7490]',
              },
              {
                key: 'B' as HrPerformanceGrade,
                grade: 'B / C 辅导',
                guide: '建议 ≤15%',
                maxPct: 20,
                count: rated.filter(
                  (e) => e.currentPerfGrade === 'B' || e.currentPerfGrade === 'C'
                ).length,
                tone: 'text-[#D97706]',
              },
            ].map((item) => {
              const actualPct = Math.round(
                (item.count / Math.max(1, rated.length)) * 100
              );
              const overQuota = actualPct > item.maxPct;
              const active = gradeFilter === item.key;
              return (
                <button
                  key={item.grade}
                  type="button"
                  aria-pressed={gradeFilter === item.key}
                  onClick={() => setGradeFilter((p) => (p === item.key ? '全部' : item.key))}
                  className={`px-3 py-1.5 text-left transition active:scale-[0.985] ${
                    active
                      ? 'bg-[#EEF3FF]/75 text-[#1D46B8]'
                      : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="whitespace-nowrap font-semibold text-slate-700">{item.grade}</span>
                    <span className="whitespace-nowrap text-slate-400">{item.guide}</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-1 tabular-nums">
                    <span className={`text-base font-bold ${item.tone}`}>{item.count} 人</span>
                    <span
                      className={`text-[11px] font-semibold ${
                        overQuota ? 'text-[#B45309]' : 'text-slate-400'
                      }`}
                    >
                      占 {actualPct}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="绩效高分标杆榜"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
          className="lg:col-span-5"
        >
          <BenchmarkRankChart
            items={rankItems}
            variant="attainment"
            targetThreshold={88}
            unit=" 分"
            thresholdLabel="绩优线"
            qualifiedLabel="绩优达标"
            showAvatar
            compact
            onItemClick={(it) => openEmployee360(it.id)}
          />
        </SurfaceCard>
      </div>

      {/* 手机端精工商业卡片流 (<768px) */}
      <div className="space-y-2.5 px-3 pb-4 md:hidden">
        {filtered.length === 0 ? (
          <HrMobileEmptyCard
            title="当前筛选下暂无参评人员"
            onReset={() => {
              setGradeFilter('全部');
              setKeyword('');
            }}
          />
        ) : (
          filtered.map((emp) => {
            const live = getLiveOaMetrics(emp);
            const bizChips: { label: string; value: string; tone?: 'brand' | 'emerald' | 'neutral' }[] =
              emp.track === '销售序列'
                ? [
                    { label: '客户', value: `${live.clientCount}家` },
                    ...(channelEnabled
                      ? [{ label: '渠道', value: `${live.channelCount}家`, tone: 'brand' as const }]
                      : []),
                    { label: '项目', value: `${live.projectCount}个`, tone: 'emerald' as const },
                  ]
                : emp.track === '售前方案'
                ? [
                    { label: '支撑项目', value: `${live.presalesProjects || live.projectCount}个`, tone: 'brand' },
                    { label: '贡献值', value: `+${live.contributionPoints}`, tone: 'emerald' },
                  ]
                : emp.track === '交付售后'
                ? [
                    { label: '交付/工单', value: `${live.deliveryCount + live.ticketCount}单`, tone: 'brand' },
                    { label: '贡献值', value: `+${live.contributionPoints}`, tone: 'emerald' },
                  ]
                : [
                    { label: '重点贡献', value: `${emp.contributions.length}项`, tone: 'brand' },
                    { label: '贡献值', value: `+${live.contributionPoints}`, tone: 'emerald' },
                  ];

            return (
              <HrMobileCard key={emp.id} onClick={() => openEmployee360(emp.id)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <AvatarChip name={emp.name} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-bold text-slate-900">{emp.name}</span>
                        <TrackLevelChip track={emp.track} compact />
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {emp.title} · {emp.dept.replace(/（.*?）/g, '')}
                      </div>
                    </div>
                  </div>
                  <StatusBadge value={emp.hasPerformance === false ? '待核定' : emp.currentPerfGrade} />
                </div>

                <HrCardMetricStrip
                  cols={2}
                  className="mt-2.5"
                  items={[
                    {
                      label: '年度绩效分（线 88）',
                      value: (
                        <span className={emp.currentPerfScore >= 88 ? 'text-[#0F8A5F]' : 'text-[#2356D8]'}>
                          {emp.hasPerformance === false ? '—' : `${emp.currentPerfScore.toFixed(1)} 分`}
                        </span>
                      ),
                    },
                    {
                      label: '综合能力与贡献',
                      value: `${live.competencyComposite} 分`,
                      sub: live.contributionPoints > 0 ? `贡献 +${live.contributionPoints}` : undefined,
                    },
                  ]}
                />

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {bizChips.map((chip) => (
                    <span
                      key={chip.label}
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums ring-1 ring-inset ${
                        chip.tone === 'brand'
                          ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/70'
                          : chip.tone === 'emerald'
                          ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/70'
                          : 'bg-[#F8FAFC] text-slate-600 ring-[#E2E8F0]'
                      }`}
                    >
                      <span className="opacity-70">{chip.label}</span>
                      <strong className="font-semibold">{chip.value}</strong>
                    </span>
                  ))}
                </div>

                {emp.evaluatorNote && (
                  <div className="mt-2 line-clamp-2 text-[11.5px] leading-snug text-slate-500">
                    {emp.evaluatorNote}
                  </div>
                )}

                <div
                  className="mt-2.5 flex items-center justify-end gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <ActionPill
                    variant="neutral"
                    className="!h-9 !px-3"
                    onClick={() => openEmployee360(emp.id)}
                  >
                    360° 档案
                  </ActionPill>
                  <ActionPill
                    className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                    onClick={() => openCalibrate(emp)}
                  >
                    <Sliders className="h-3.5 w-3.5" />
                    等级校准
                  </ActionPill>
                </div>
              </HrMobileCard>
            );
          })
        )}

        <HrMobilePager
          total={activeEmployees.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '均分', value: `${avgScore} 分`, tone: 'brand' },
            { label: 'S/A 绩优', value: `${highPerfCount} 人`, tone: 'emerald' },
          ]}
        />
      </div>

      {/* 平板优先级列分层 + 桌面完整表 (>=768px) */}
      <DataTableCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-xs xl:min-w-[960px]">
            <thead>
              <tr>
                <th className="whitespace-nowrap py-2.5 pl-4 pr-2 xl:pl-5 xl:pr-3">员工</th>
                <th className="whitespace-nowrap px-2 py-2.5 xl:px-3">部门 / 序列</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell xl:px-3">OA 业务产出摘要</th>
                <SortableTh
                  label="能力与贡献"
                  sortKey="competency"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-2 xl:px-3"
                />
                <SortableTh
                  label="年度绩效分"
                  sortKey="score"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-2 xl:px-3"
                />
                <th className="whitespace-nowrap px-2 py-2.5 xl:px-3">核定等级</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell xl:px-3">考核评语</th>
                <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right xl:pl-3 xl:pr-5">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title="当前筛选下暂无参评人员"
                  onReset={() => {
                    setGradeFilter('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filtered.map((emp) => {
                  const live = getLiveOaMetrics(emp);
                  const bizChips: { label: string; value: string; tone?: 'brand' | 'emerald' | 'neutral' }[] =
                    emp.track === '销售序列'
                      ? [
                          { label: '客户', value: `${live.clientCount}家` },
                          ...(channelEnabled
                            ? [{ label: '渠道', value: `${live.channelCount}家`, tone: 'brand' as const }]
                            : []),
                          { label: '项目', value: `${live.projectCount}个`, tone: 'emerald' as const },
                        ]
                      : emp.track === '售前方案'
                      ? [
                          { label: '支撑项目', value: `${live.presalesProjects || live.projectCount}个`, tone: 'brand' },
                          { label: '贡献值', value: `+${live.contributionPoints}`, tone: 'emerald' },
                        ]
                      : emp.track === '交付售后'
                      ? [
                          { label: '交付/工单', value: `${live.deliveryCount + live.ticketCount}单`, tone: 'brand' },
                          { label: '贡献值', value: `+${live.contributionPoints}`, tone: 'emerald' },
                        ]
                      : [
                          { label: '重点贡献', value: `${emp.contributions.length}项`, tone: 'brand' },
                          { label: '贡献值', value: `+${live.contributionPoints}`, tone: 'emerald' },
                        ];

                  return (
                    <tr
                      key={emp.id}
                      onClick={() => openEmployee360(emp.id)}
                      className="oa-row cursor-pointer"
                    >
                      <td className={`whitespace-nowrap pl-4 pr-2 xl:pl-5 xl:pr-3 ${cellPy}`}>
                        <button type="button" className="rounded-md text-left focus-visible:ring-2 focus-visible:ring-brand-500" aria-haspopup="dialog"><AvatarChip name={emp.name} showName /></button>
                      </td>
                      <td className={`px-2 xl:px-3 ${cellPy}`}>
                        <div className="max-w-[120px] truncate font-semibold text-slate-800 lg:max-w-[164px]" title={emp.title}>
                          {emp.title}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="max-w-[74px] truncate text-[11px] text-slate-400 lg:max-w-[116px]" title={emp.dept}>
                            {emp.dept}
                          </span>
                          <TrackLevelChip track={emp.track} compact />
                        </div>
                      </td>
                      <td className={`hidden px-2 xl:table-cell xl:px-3 ${cellPy}`}>
                        <div className="flex flex-wrap items-center gap-1">
                          {bizChips.map((chip) => (
                            <span
                              key={chip.label}
                              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ring-1 ring-inset ${
                                chip.tone === 'brand'
                                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/70'
                                  : chip.tone === 'emerald'
                                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/70'
                                  : 'bg-[#F8FAFC] text-slate-600 ring-[#E2E8F0]'
                              }`}
                            >
                              <span className="opacity-70">{chip.label}</span>
                              <strong className="font-semibold">{chip.value}</strong>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className={`px-2 xl:px-3 ${cellPy}`}>
                        <RingGauge
                          value={live.competencyComposite}
                          size={36}
                          strokeWidth={3.8}
                          color={live.competencyComposite >= 88 ? '#0F8A5F' : '#2356D8'}
                          label={`${live.competencyComposite}`}
                        />
                      </td>
                      <td className={`px-2 xl:px-3 ${cellPy}`}>
                        <div className="w-24 space-y-1 lg:w-32">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="font-bold text-slate-900">
                              {emp.hasPerformance === false ? '—' : emp.currentPerfScore.toFixed(1)} 分
                            </span>
                            <span className="text-slate-400">线 88</span>
                          </div>
                          <BulletBar
                            value={emp.currentPerfScore}
                            target={88}
                            color={emp.currentPerfScore >= 88 ? '#0F8A5F' : '#2356D8'}
                            height={5}
                          />
                        </div>
                      </td>
                      <td className={`whitespace-nowrap px-2 xl:px-3 ${cellPy}`}>
                        <StatusBadge value={emp.hasPerformance === false ? '待核定' : emp.currentPerfGrade} />
                      </td>
                      <td className={`hidden max-w-[240px] truncate px-2 text-slate-600 xl:table-cell xl:px-3 ${cellPy}`}>
                        {emp.evaluatorNote}
                      </td>
                      <td
                        className={`whitespace-nowrap pl-2 pr-4 text-right xl:pl-3 xl:pr-5 ${cellPy}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openCalibrate(emp);
                        }}
                      >
                        <ActionPill variant="neutral" className={HR_PILL_INLINE_CLS}>
                          <Sliders className="h-3 w-3 shrink-0" />
                          <span className="hidden lg:inline">等级</span>校准
                        </ActionPill>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={activeEmployees.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '均分', value: `${avgScore} 分`, tone: 'brand' },
            { label: 'S/A 绩优', value: `${highPerfCount} 人`, tone: 'emerald' },
          ]}
        />
      </DataTableCard>

      <Modal
        open={Boolean(calibEmp)}
        onClose={() => !calibrating && setCalibEmp(null)}
        title={calibEmp ? `${calibEmp.name} · 年度绩效等级校准` : ''}
        icon={<Sliders className="h-4 w-4" />}
        tone="brand"
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button type="button" disabled={calibrating} onClick={() => setCalibEmp(null)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" disabled={calibrating} onClick={handleSaveCalibrate} className="oa-btn-brand text-xs">
              {calibrating ? '核定中…' : '确认核定'}
            </button>
          </>
        }
      >
        {calibEmp &&
          (() => {
            const live = getLiveOaMetrics(calibEmp);
            const compScore = live.competencyComposite;
            const calibAnalysis = analyzePerfCalibration(
              calibEmp,
              draftGrade,
              draftScore,
              activeEmployees,
              live
            );
            const highComp = compScore >= 89;
            const midComp = compScore >= 78 && compScore < 89;
            const boxPredict =
              draftGrade === 'S' || draftGrade === 'A'
                ? highComp
                  ? '超级明星（标杆模具）'
                  : midComp
                  ? '核心业绩骨干'
                  : '单一业绩专家'
                : draftGrade === 'B+'
                ? highComp
                  ? '高潜新星'
                  : midComp
                  ? '稳健中坚'
                  : '熟练执行者'
                : highComp
                ? '潜力专才'
                : midComp
                ? '待激活人员'
                : '错配与复盘预警';

            return (
              <div className="space-y-4">
                <LivePreviewStrip
                  tone={draftGrade === 'S' || draftGrade === 'A' ? 'emerald' : draftGrade === 'C' ? 'rose' : 'brand'}
                  icon={<AvatarChip name={calibEmp.name} size="sm" />}
                  title={`九宫格盘点落位预测：${boxPredict}`}
                  detail={
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <span>原等级 {calibEmp.currentPerfGrade}（{calibEmp.currentPerfScore}分）</span>
                      <ArrowRight className="h-3 w-3" />
                      <span className="font-bold">核定 {draftGrade}（{draftScore}分）</span>
                    </span>
                  }
                />

                <div className="rounded-xl border border-[#DCE3EE] bg-[#FAFBFD] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-800">
                      <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                      <span>
                        实绩支撑参考：{calibAnalysis.recommendedGrade} 级（{calibAnalysis.recommendedScore} 分）
                      </span>
                      <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                        辅助建议
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftGrade(calibAnalysis.recommendedGrade);
                          setDraftScore(calibAnalysis.recommendedScore);
                        }}
                        className="rounded-md bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FE]"
                      >
                        套用参考分
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraftNote(calibAnalysis.draftNote)}
                        className="rounded-md border border-[#D8E0EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-[#2356D8] hover:text-[#2356D8]"
                      >
                        按实绩起草评语
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500">
                    依据：{formatEvidenceSummary(calibAnalysis.evidenceSummary)}
                  </div>
                  {calibAnalysis.biasWarning && (
                    <div
                      className={`mt-2 flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] ${
                        calibAnalysis.biasWarning.tone === 'rose'
                          ? 'bg-rose-50 text-[#BE123C]'
                          : calibAnalysis.biasWarning.tone === 'amber'
                          ? 'bg-amber-50 text-[#B45309]'
                          : 'bg-[#EEF3FF] text-[#1D46B8]'
                      }`}
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <div>
                        <strong className="mr-1">{calibAnalysis.biasWarning.title}：</strong>
                        <span>{calibAnalysis.biasWarning.detail}</span>
                      </div>
                    </div>
                  )}
                </div>

                <FormField label="核定绩效等级" required>
                  <ChoiceCardGroup
                    cols={5}
                    compact
                    value={draftGrade}
                    onChange={(g) => {
                      setDraftGrade(g);
                      const presetScore: Record<HrPerformanceGrade, number> = {
                        S: 94,
                        A: 89,
                        'B+': 82,
                        B: 75,
                        C: 66,
                      };
                      setDraftScore(presetScore[g]);
                    }}
                    options={[
                      { value: 'S', label: 'S 卓越', hint: '≥93分', accent: 'brand' },
                      { value: 'A', label: 'A 优秀', hint: '86–92', accent: 'emerald' },
                      { value: 'B+', label: 'B+ 良好', hint: '80–85', accent: 'cyan' },
                      { value: 'B', label: 'B 达标', hint: '72–79', accent: 'amber' },
                      { value: 'C', label: 'C 辅导', hint: '<72分', accent: 'rose' },
                    ]}
                  />
                </FormField>

                <div className="rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] px-4 py-3">
                  <MetricSliderRow
                    label="精确考核分"
                    value={Math.round(draftScore)}
                    onChange={(v) => setDraftScore(v)}
                    min={60}
                    max={100}
                    benchmark={88}
                    unit="分"
                  />
                </div>

                <FormField label="年度考核校准评语">
                  <textarea aria-label="年度考核校准评语"
                    rows={3}
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    className="oa-input w-full py-2"
                  />
                </FormField>
              </div>
            );
          })()}
      </Modal>

      <Drawer
        open={calibAuditOpen}
        onClose={() => setCalibAuditOpen(false)}
        title="绩效与业务实绩对齐巡检"
        subtitle={`参评 ${calibrationAudits.length} 人 · 实绩吻合 ${calibrationAudits.length - biasCount} 人 · 待复核 ${biasCount} 人`}
        tone={biasCount > 0 ? 'amber' : 'emerald'}
        widthClass="max-w-4xl"
        allowFullscreen={!isMobile}
        bodyClassName={HR_DRAWER_BODY_CLS}
        footer={
          <div className="flex w-full items-center justify-end">
            <button
              type="button"
              onClick={() => setCalibAuditOpen(false)}
              className="oa-btn-ghost h-9 px-3.5 text-xs sm:h-8"
            >
              关闭
            </button>
          </div>
        }
      >
        {(() => {
          const okCount = calibrationAudits.length - biasCount;
          const visibleAudits = calibrationAudits.filter(({ analysis }) => {
            if (auditFilter === 'bias') return Boolean(analysis.biasWarning);
            if (auditFilter === 'ok') return !analysis.biasWarning;
            return true;
          });
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white sm:gap-3 sm:divide-x-0 sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent">
                <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div>
                    <div className="text-[10.5px] font-medium text-slate-400 sm:text-[11px]">参评人数</div>
                    <div className="mt-1 text-base font-bold text-slate-900 tabular-nums sm:text-lg">
                      {calibrationAudits.length}
                      <span className="ml-0.5 text-[11px] font-medium text-slate-400">人</span>
                    </div>
                  </div>
                  <span className="hidden h-9 w-9 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80 sm:flex">
                    <Sliders className="h-4 w-4" />
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div>
                    <div className="text-[10.5px] font-medium text-slate-400 sm:text-[11px]">实绩吻合</div>
                    <div className="mt-1 text-base font-bold text-[#0F8A5F] tabular-nums sm:text-lg">
                      {okCount}
                      <span className="ml-0.5 text-[11px] font-medium text-slate-400">人</span>
                    </div>
                  </div>
                  <span className="hidden h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80 sm:flex">
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5 sm:rounded-xl sm:border sm:border-[#E2E8F0] sm:bg-white sm:px-4 sm:py-3 sm:shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div>
                    <div className="text-[10.5px] font-medium text-slate-400 sm:text-[11px]">偏差待复核</div>
                    <div className="mt-1 text-base font-bold text-[#B45309] tabular-nums sm:text-lg">
                      {biasCount}
                      <span className="ml-0.5 text-[11px] font-medium text-slate-400">人</span>
                    </div>
                  </div>
                  <span className="hidden h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-[#D97706] ring-1 ring-inset ring-amber-200/80 sm:flex">
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                </div>
              </div>

              <HrHScrollFade>
                <SegmentedTabs
                  layoutId="hr-perf-audit-tabs"
                  value={auditFilter}
                  onChange={(v) => setAuditFilter(v as typeof auditFilter)}
                  className={`w-full pr-4 ${HR_HSCROLL_TABS_CLS}`}
                  options={[
                    { value: 'all', label: '全部参评', count: calibrationAudits.length },
                    { value: 'bias', label: '仅看偏差', count: biasCount },
                    { value: 'ok', label: '实绩吻合', count: okCount },
                  ]}
                />
              </HrHScrollFade>

              <DrawerSection
                title="参评人员实绩参考对照表"
                icon={<Sliders className="h-3.5 w-3.5" />}
                noPadding
              >
                {/* 手机端扁平细线清单 (<768px，单层白卡零套盒) */}
                <div className="divide-y divide-[#EDF2F7] md:hidden">
                  {visibleAudits.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">当前筛选条件下暂无记录</div>
                  ) : (
                    visibleAudits.map(({ emp, analysis }) => {
                      const scoreGap = Number(
                        (emp.currentPerfScore - analysis.recommendedScore).toFixed(1)
                      );
                      return (
                        <div key={emp.id} className="px-3.5 py-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <AvatarChip name={emp.name} size="sm" />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-bold text-slate-900">{emp.name}</div>
                                <div className="truncate text-[10.5px] text-slate-400">{emp.dept}</div>
                              </div>
                            </div>
                            {analysis.biasWarning ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                {analysis.biasWarning.title}
                              </span>
                            ) : (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                                <Check className="h-3 w-3 shrink-0" />
                                实绩吻合
                              </span>
                            )}
                          </div>

                          <HrCardMetricStrip
                            cols={2}
                            className="mt-2.5"
                            items={[
                              {
                                label: '当前核定',
                                value: `${emp.hasPerformance === false ? '待核定' : emp.currentPerfGrade} · ${emp.hasPerformance === false ? '—' : emp.currentPerfScore.toFixed(1)}分`,
                              },
                              {
                                label: '实绩参考',
                                value: `${analysis.recommendedGrade} · ${analysis.recommendedScore}分`,
                                sub: Math.abs(scoreGap) >= 1 ? `差值 ${scoreGap > 0 ? `+${scoreGap}` : scoreGap}` : '偏差极小',
                              },
                            ]}
                          />

                          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2">
                            <span className="min-w-0 line-clamp-2 text-[11px] text-slate-500">
                              {analysis.biasWarning
                                ? analysis.biasWarning.detail
                                : formatEvidenceSummary(analysis.evidenceSummary)}
                            </span>
                            <ActionPill
                              className={`!h-9 shrink-0 !px-3 ${HR_PILL_INLINE_CLS}`}
                              variant={analysis.biasWarning ? 'brand' : 'neutral'}
                              onClick={() => {
                                setCalibAuditOpen(false);
                                openCalibrate(emp);
                              }}
                            >
                              调整校准
                            </ActionPill>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="hidden overflow-x-auto md:block">
                  <table className="oa-table text-xs">
                    <thead>
                      <tr>
                        <th className="whitespace-nowrap px-4 py-2.5">员工 / 部门</th>
                        <th className="whitespace-nowrap px-3 py-2.5">当前核定</th>
                        <th className="whitespace-nowrap px-3 py-2.5">实绩参考</th>
                        <th className="whitespace-nowrap px-3 py-2.5">校准诊断</th>
                        <th className="whitespace-nowrap px-4 py-2.5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleAudits.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                            当前筛选条件下暂无记录
                          </td>
                        </tr>
                      ) : (
                        visibleAudits.map(({ emp, analysis }) => {
                          const scoreGap = Number(
                            (emp.currentPerfScore - analysis.recommendedScore).toFixed(1)
                          );
                          return (
                            <tr key={emp.id} className="oa-row">
                              <td className="whitespace-nowrap px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  <AvatarChip name={emp.name} size="sm" />
                                  <div>
                                    <div className="font-semibold text-slate-900">{emp.name}</div>
                                    <div className="text-[11px] text-slate-400">{emp.dept}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                                <div className="inline-flex items-center gap-1.5">
                                  <StatusBadge value={emp.hasPerformance === false ? '待核定' : emp.currentPerfGrade} />
                                  <span className="font-semibold text-slate-800">
                                    {emp.hasPerformance === false ? '—' : emp.currentPerfScore.toFixed(1)}分
                                  </span>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                                <div className="inline-flex items-center gap-1.5">
                                  <StatusBadge value={analysis.recommendedGrade} />
                                  <span className="font-medium text-slate-600">
                                    {analysis.recommendedScore}分
                                  </span>
                                  {Math.abs(scoreGap) >= 1 && (
                                    <span
                                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                        Math.abs(scoreGap) >= 5
                                          ? 'bg-amber-50 text-[#B45309]'
                                          : 'bg-slate-100 text-slate-500'
                                      }`}
                                    >
                                      {scoreGap > 0 ? `+${scoreGap}` : scoreGap}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="min-w-[230px] px-3 py-3">
                                {analysis.biasWarning ? (
                                  <div>
                                    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                                      <AlertTriangle className="h-3 w-3 shrink-0" />
                                      {analysis.biasWarning.title}
                                    </span>
                                    <div className="mt-1 text-[11px] leading-snug text-slate-500">
                                      {analysis.biasWarning.detail}
                                    </div>
                                  </div>
                                ) : (
                                  <div>
                                    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                                      <Check className="h-3 w-3 shrink-0" />
                                      评分与实绩吻合
                                    </span>
                                    <div className="mt-1 max-w-[260px] truncate text-[11px] text-slate-400">
                                      {formatEvidenceSummary(analysis.evidenceSummary)}
                                    </div>
                                  </div>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-right">
                                <ActionPill
                                  variant={analysis.biasWarning ? 'brand' : 'neutral'}
                                  onClick={() => {
                                    setCalibAuditOpen(false);
                                    openCalibrate(emp);
                                  }}
                                >
                                  调整校准
                                </ActionPill>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>

      <Employee360Drawer />
    </PageShell>
  );
};

/* ============================================================================
 * 6. 人才测评 —— 多维度能力与业务贡献值评估（Retina SVG 冰山雷达 + 实时滑块联动）
 * ========================================================================== */
const TRACK_FILTERS: ('全部序列' | HrRoleTrack)[] = [
  '全部序列',
  '销售序列',
  '售前方案',
  '交付售后',
  '技术开发',
  '商务职能',
];

const DIMENSION_SUGGESTIONS: Record<HrRoleTrack, string[]> = {
  销售序列: ['新开渠道', '新开客户', '新增项目', '战略产品破局'],
  售前方案: ['产品方案能力', '标杆白皮书沉淀', '渠道技术赋能', 'POC攻坚突破'],
  交付售后: ['PMP复杂交付攻坚', '售后巡检转商机', '疑难故障SOP沉淀', 'MSP零投诉重保'],
  技术开发: ['产品方案能力', '平台自动化提效', '定制对接组件复用', '核心架构突破'],
  商务职能: ['供应链锁价降本', '合同风控零差错', '逾期账款催收突破'],
};

export const CompetencyAssessPage: React.FC = () => {
  const { isMobile } = useViewport();
  const { pushToast, isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const formatDimLabel = useCallback(
    (label: string) => {
      if (channelEnabled) return label;
      if (label === '新渠道开拓') return '新业务开拓';
      if (label === '渠道赋能度') return '生态协同度';
      return label;
    },
    [channelEnabled]
  );
  const formatContribDimension = useCallback(
    (dim: string) => {
      if (channelEnabled) return dim;
      if (dim === '新开渠道') return '新业务开拓';
      if (dim === '渠道技术赋能') return '生态技术赋能';
      return dim.replace(/渠道/g, '生态');
    },
    [channelEnabled]
  );
  const formatContribCopy = useCallback(
    (text: string) => {
      if (channelEnabled) return text;
      return text
        .replace(/核心二级渠道/g, '行业重点客户')
        .replace(/核心渠道伙伴/g, '行业生态伙伴')
        .replace(/渠道伙伴/g, '生态伙伴')
        .replace(/渠道售前/g, '生态技术团队')
        .replace(/渠道/g, '生态');
    },
    [channelEnabled]
  );
  const getDimSuggestions = useCallback(
    (track: HrRoleTrack) => {
      const base = DIMENSION_SUGGESTIONS[track];
      if (channelEnabled) return base;
      return base.map((item) => {
        if (item === '新开渠道') return '新业务开拓';
        if (item === '渠道技术赋能') return '生态技术赋能';
        return item;
      });
    },
    [channelEnabled]
  );
  const {
    employees,
    portraitMolds,
    discoveredContribs,
    getLiveOaMetrics,
    openEmployee360,
    saveCompetencyAssessment,
    addContributionItem,
    dismissAutoContrib,
    refreshHrView,
  } = useHRStore();

  useEffect(() => {
    refreshHrView('competency');
  }, [refreshHrView]);

  const [trackTab, setTrackTab] = useState<'全部序列' | HrRoleTrack>('全部序列');
  const [keyword, setKeyword] = useState('');
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [savingScores, setSavingScores] = useState(false);
  const [discoverTrack, setDiscoverTrack] = useState<'全部' | HrRoleTrack>('全部');

  const activeList = useMemo(
    () => employees.filter((e) => e.status !== '已离职'),
    [employees]
  );

  const filtered = useMemo(() => {
    const list = activeList.filter((e) => {
      if (trackTab !== '全部序列' && e.track !== trackTab) return false;
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        return (
          e.name.toLowerCase().includes(kw) ||
          e.title.toLowerCase().includes(kw) ||
          e.dept.toLowerCase().includes(kw)
        );
      }
      return true;
    });

    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      const av =
        key === 'contrib'
          ? getLiveOaMetrics(a).contributionPoints
          : getLiveOaMetrics(a).competencyComposite;
      const bv =
        key === 'contrib'
          ? getLiveOaMetrics(b).contributionPoints
          : getLiveOaMetrics(b).competencyComposite;
      return dir === 'asc' ? av - bv : bv - av;
    });
  }, [activeList, trackTab, keyword, sortState, getLiveOaMetrics]);

  const [selectedId, setSelectedId] = useState<string>(activeList[0]?.id || 'emp-01');
  const selectedEmp = useMemo(
    () => filtered.find((e) => e.id === selectedId) || filtered[0],
    [filtered, selectedId]
  );

  const [draftScores, setDraftScores] = useState<CompetencyFiveScores>(
    selectedEmp?.competencyScores || { d1: 85, d2: 85, d3: 85, d4: 85, d5: 85 }
  );
  const [draftNote, setDraftNote] = useState<string>(selectedEmp?.evaluatorNote || '');
  const [draftAction, setDraftAction] = useState<HrEmployeeArchive['developmentAction']>(
    selectedEmp?.developmentAction || '核心激励保留'
  );
  const [anchoredAdvisory, setAnchoredAdvisory] = useState(false);

  useEffect(() => {
    if (!selectedEmp) return;
    setDraftScores({ ...selectedEmp.competencyScores });
    setDraftNote(selectedEmp.evaluatorNote);
    setDraftAction(selectedEmp.developmentAction);
    setAnchoredAdvisory(false);
  }, [selectedEmp]);

  const [contribOpen, setContribOpen] = useState(false);
  const [cDim, setCDim] = useState(channelEnabled ? '新开渠道' : '新业务开拓');
  const [cTitle, setCTitle] = useState('');
  const [cMetric, setCMetric] = useState('');
  const [cPoints, setCPoints] = useState(20);
  const [savingContribution, setSavingContribution] = useState(false);

  const openContribModal = () => {
    if (selectedEmp) {
      setCDim(getDimSuggestions(selectedEmp.track)[0]);
    }
    setContribOpen(true);
  };

  const handleAddContrib = async () => {
    if (!selectedEmp || !cTitle.trim() || savingContribution) return;
    setSavingContribution(true);
    try {
      const ok = await addContributionItem(selectedEmp.id, {
        dimension: cDim,
        title: cTitle,
        metricText: cMetric || '经业务部门核验有效',
        points: cPoints,
      });
      if (!ok) return;
      setCTitle('');
      setCMetric('');
      setContribOpen(false);
    } finally {
      setSavingContribution(false);
    }
  };

  const selectedMoldBench = useMemo(() => {
    if (!selectedEmp) return { d1: 85, d2: 85, d3: 85, d4: 85, d5: 85 };
    const moldKey: PortraitTrackKey =
      selectedEmp.track === '商务职能' ? '销售序列' : selectedEmp.track;
    return portraitMolds[moldKey].benchmarkScores;
  }, [selectedEmp, portraitMolds]);

  const radarAxes = useMemo(() => {
    if (!selectedEmp) return [];
    const labels = TRACK_DIMENSION_LABELS[selectedEmp.track];
    return labels.map((rawLabel, idx) => {
      const k = `d${idx + 1}` as keyof CompetencyFiveScores;
      return {
        label: formatDimLabel(rawLabel),
        primary: draftScores[k],
        secondary: selectedMoldBench[k],
      };
    });
  }, [selectedEmp, draftScores, selectedMoldBench, formatDimLabel]);

  const annualContributions = selectedEmp?.contributions.filter((c) => c.year === new Date().getFullYear()) || [];
  const liveDraftComposite = useMemo(() => {
    if (!selectedEmp) return 85;
    const pts = getLiveOaMetrics(selectedEmp).contributionPoints;
    return Math.min(99, calcAvgCompetency(draftScores) + Math.min(8, Math.round(pts / 10)));
  }, [selectedEmp, draftScores]);

  const isAssessmentDirty = useMemo(() => {
    if (!selectedEmp) return false;
    const orig = selectedEmp.competencyScores;
    return (
      draftScores.d1 !== orig.d1 ||
      draftScores.d2 !== orig.d2 ||
      draftScores.d3 !== orig.d3 ||
      draftScores.d4 !== orig.d4 ||
      draftScores.d5 !== orig.d5 ||
      draftNote !== selectedEmp.evaluatorNote ||
      draftAction !== selectedEmp.developmentAction
    );
  }, [selectedEmp, draftScores, draftNote, draftAction]);

  const totalContribs = activeList.reduce((s, e) => s + e.contributions.length, 0);
  const highCompCount = activeList.filter(
    (e) => getLiveOaMetrics(e).competencyComposite >= 88
  ).length;
  const cellPy = rowPadY(density);

  const focusEmpOnMobile = (empId: string) => {
    setSelectedId(empId);
    if (isMobile) {
      window.setTimeout(() => {
        document.getElementById('hr-competency-cockpit')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 40);
    }
  };

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 (<768px) */}
      <FilterToolbar className="md:hidden !px-3 !py-2.5">
        <div className="flex items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索姓名或职位"
            widthClass="w-full"
            className="min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={() => setDiscoverOpen(true)}
            className="oa-btn-ghost h-9 shrink-0 whitespace-nowrap px-2.5 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
            <span>认领</span>
            {discoveredContribs.length > 0 && (
              <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F] tabular-nums ring-1 ring-inset ring-emerald-200/80">
                {discoveredContribs.length}
              </span>
            )}
          </button>
          <button
            type="button"
            disabled={!selectedEmp}
            onClick={openContribModal}
            className="oa-btn-create h-9 shrink-0 whitespace-nowrap text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            贡献
          </button>
        </div>

        <div className="mt-2">
          <HrHScrollFade>
            <FilterPillGroup
              layoutId="hr-comp-track-pills-mobile"
              value={trackTab}
              onChange={(v) => setTrackTab(v as typeof trackTab)}
              className={`pr-4 ${HR_HSCROLL_TABS_CLS}`}
              options={TRACK_FILTERS.map((t) => ({
                value: t,
                label: t === '全部序列' ? '全部' : t,
                count:
                  t === '全部序列'
                    ? activeList.length
                    : activeList.filter((e) => e.track === t).length,
              }))}
            />
          </HrHScrollFade>
        </div>
      </FilterToolbar>

      {/* 平板单行紧凑 + 桌面完整工具条 (>=768px) */}
      <FilterToolbar className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <select
            value={trackTab}
            onChange={(e) => setTrackTab(e.target.value as typeof trackTab)}
            aria-label="按岗位序列筛选"
            className="h-8 rounded-lg border border-[#D8E0EB] bg-[#F8FAFC] px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white xl:hidden"
          >
            {TRACK_FILTERS.map((t) => (
              <option key={t} value={t}>
                {t} ({t === '全部序列' ? activeList.length : activeList.filter((e) => e.track === t).length})
              </option>
            ))}
          </select>
          <div className="hidden xl:block">
            <FilterPillGroup
              layoutId="hr-comp-track-pills"
              value={trackTab}
              onChange={(v) => setTrackTab(v as typeof trackTab)}
              options={TRACK_FILTERS.map((t) => ({
                value: t,
                label: t,
                count:
                  t === '全部序列'
                    ? activeList.length
                    : activeList.filter((e) => e.track === t).length,
              }))}
            />
          </div>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索姓名或职位"
            widthClass="w-40 lg:w-44"
          />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden xl:block">
            <DensityToggle value={density} onChange={setDensity} />
          </div>
          <button
            type="button"
            onClick={() => setDiscoverOpen(true)}
            className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
            <span>待认领实绩贡献</span>
            {discoveredContribs.length > 0 && (
              <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#0F8A5F] tabular-nums ring-1 ring-inset ring-emerald-200/80">
                {discoveredContribs.length}
              </span>
            )}
          </button>
          <button type="button" disabled={!selectedEmp || savingContribution} onClick={openContribModal} className="oa-btn-create h-8 whitespace-nowrap text-xs">
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            登记突出贡献
          </button>
        </div>
      </FilterToolbar>

      <MetricBand cols={4} className={HR_METRIC_BAND_4_CLS}>
        <MetricTile
          label="能力高潜人才"
          value={highCompCount}
          unit="人"
          progress={Math.round((highCompCount / Math.max(1, activeList.length)) * 100)}
          subLabel="测评 ≥ 88 分"
          icon={<Compass className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="本年价值贡献立项"
          value={totalContribs}
          unit="项"
          subLabel={`累计 +${activeList.reduce((s, e) => s + getLiveOaMetrics(e).contributionPoints, 0)} 贡献值`}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="岗位分序列模型"
          value={5}
          unit="套"
          subLabel="覆盖全岗位序列"
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="violet"
        />
        <MetricTile
          label="测评完成覆盖率"
          value="100%"
          progress={100}
          subLabel={`${activeList.length} / ${activeList.length} 人已完成`}
          icon={<Check className="h-3.5 w-3.5" />}
          tone="teal"
        />
      </MetricBand>

      <div className="grid grid-cols-1 gap-3.5 px-3 pb-24 sm:gap-4 sm:px-4 sm:pb-8 lg:px-6 xl:grid-cols-12">
        {/* 左侧：按岗位序列差异化的多维能力与贡献台账（手机端卡片流 + 平板桌面表格） */}
        <div className="space-y-2.5 md:hidden">
          {filtered.length === 0 ? (
            <HrMobileEmptyCard
              title="当前筛选下暂无员工"
              onReset={() => {
                setTrackTab('全部序列');
                setKeyword('');
              }}
            />
          ) : (
            filtered.map((emp) => {
              const active = selectedEmp?.id === emp.id;
              const live = getLiveOaMetrics(emp);
              const vendorCerts = emp.certificates.filter(
                (c) => c.vendor && isKnownVendor(c.vendor)
              );
              const contribChips: { label: string; value: string; accent?: boolean }[] =
                emp.track === '销售序列'
                  ? [
                      ...(channelEnabled
                        ? [{ label: '渠道', value: `${live.channelCount}家`, accent: true }]
                        : []),
                      { label: '客户', value: `${live.clientCount}家`, accent: !channelEnabled },
                      { label: '立项', value: `${live.projectCount}个` },
                    ]
                  : emp.track === '售前方案'
                  ? [
                      { label: '方案支撑', value: `${live.presalesProjects || live.projectCount}项`, accent: true },
                      { label: '沉淀', value: `${emp.contributions.length}套` },
                    ]
                  : emp.track === '交付售后'
                  ? [
                      { label: 'PMP交付', value: `${live.deliveryCount}单`, accent: true },
                      { label: '技服闭环', value: `${live.ticketCount}单` },
                    ]
                  : [
                      { label: '方案与组件', value: `${emp.contributions.length}项`, accent: true },
                    ];

              return (
                <HrMobileCard
                  key={emp.id}
                  selected={active}
                  onClick={() => focusEmpOnMobile(emp.id)}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <AvatarChip name={emp.name} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13.5px] font-bold text-slate-900">{emp.name}</span>
                          <TrackLevelChip track={emp.track} compact />
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          {emp.title}
                        </div>
                      </div>
                    </div>
                    <RingGauge
                      value={live.competencyComposite}
                      size={40}
                      strokeWidth={3.8}
                      color={live.competencyComposite >= 88 ? '#0F8A5F' : '#2356D8'}
                      label={`${live.competencyComposite}`}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    {contribChips.map((chip) => (
                      <span
                        key={chip.label}
                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums ring-1 ring-inset ${
                          chip.accent
                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/75'
                            : 'bg-[#F8FAFC] text-slate-600 ring-[#E2E8F0]'
                        }`}
                      >
                        <span className="opacity-70">{chip.label}</span>
                        <strong className="font-semibold">{chip.value}</strong>
                      </span>
                    ))}
                    {vendorCerts.slice(0, 2).map((vc) => (
                      <VendorLogo key={vc.id} brand={vc.vendor!} size="xs" variant="pill" />
                    ))}
                  </div>

                  <div
                    className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-[#0F8A5F] tabular-nums">
                      贡献 +{live.contributionPoints}
                    </span>
                    <div className="flex items-center gap-2">
                      <ActionPill
                        variant="neutral"
                        className="!h-9 !px-3"
                        onClick={() => openEmployee360(emp.id)}
                      >
                        360°
                      </ActionPill>
                      <ActionPill
                        className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                        onClick={() => focusEmpOnMobile(emp.id)}
                      >
                        <Compass className="h-3.5 w-3.5 shrink-0" />
                        五维打分
                      </ActionPill>
                    </div>
                  </div>
                </HrMobileCard>
              );
            })
          )}
          <HrMobilePager
            total={activeList.length}
            filteredTotal={filtered.length}
            summaryMetrics={[
              { label: '高潜人才', value: `${highCompCount} 人`, tone: 'emerald' },
              { label: '贡献立项', value: `${totalContribs} 项`, tone: 'brand' },
            ]}
          />
        </div>

        <SurfaceCard
          title="员工多维能力与价值贡献台账"
          badge={`${filtered.length} 人`}
          noPadding
          className="hidden md:block xl:col-span-7"
        >
          <div className="overflow-x-auto">
            <table className="oa-table w-full text-xs lg:min-w-[580px]">
              <thead>
                <tr>
                  <th className="py-2.5 pl-4 pr-2">员工 / 序列</th>
                  <th className="px-2 py-2.5">岗位价值贡献</th>
                  <SortableTh
                    label="贡献值"
                    sortKey="contrib"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    align="right"
                    className="px-2"
                  />
                  <SortableTh
                    label="综合能力"
                    sortKey="composite"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    align="center"
                    className="px-2"
                  />
                  <th className="py-2.5 pl-2 pr-4 text-right">档案</th>
                </tr>
              </thead>
              <tbody>
                {!filtered.length && (
                  <TableEmptyState
                    colSpan={5}
                    title="当前筛选下暂无员工"
                    onReset={keyword.trim() || trackTab !== '全部序列' ? () => {
                      setTrackTab('全部序列');
                      setKeyword('');
                    } : undefined}
                  />
                )}
                {filtered.map((emp) => {
                  const active = selectedEmp?.id === emp.id;
                  const live = getLiveOaMetrics(emp);
                  const vendorCerts = emp.certificates.filter(
                    (c) => c.vendor && isKnownVendor(c.vendor)
                  );

                  const contribChips: { label: string; value: string; accent?: boolean }[] =
                    emp.track === '销售序列'
                      ? [
                          ...(channelEnabled
                            ? [{ label: '渠道', value: `${live.channelCount}家`, accent: true }]
                            : []),
                          { label: '客户', value: `${live.clientCount}家`, accent: !channelEnabled },
                          { label: '立项', value: `${live.projectCount}个` },
                        ]
                      : emp.track === '售前方案'
                      ? [
                          { label: '方案支撑', value: `${live.presalesProjects || live.projectCount}项`, accent: true },
                          { label: '沉淀', value: `${emp.contributions.length}套` },
                        ]
                      : emp.track === '交付售后'
                      ? [
                          { label: 'PMP交付', value: `${live.deliveryCount}单`, accent: true },
                          { label: '技服闭环', value: `${live.ticketCount}单` },
                        ]
                      : [
                          { label: '方案与组件贡献', value: `${emp.contributions.length}项`, accent: true },
                        ];

                  return (
                    <tr
                      key={emp.id}
                      onClick={() => setSelectedId(emp.id)}
                      className={`cursor-pointer ${active ? 'oa-row-selected' : 'oa-row'}`}
                    >
                      <td className={`pl-4 pr-3 ${cellPy}`}>
                        <div className="flex items-center gap-2.5">
                          <AvatarChip name={emp.name} size="md" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <button type="button" aria-pressed={active} className="rounded font-semibold text-slate-900 hover:text-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500">{emp.name}</button>
                              <TrackLevelChip track={emp.track} compact />
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-400">
                              {emp.title}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className={`px-3 ${cellPy}`}>
                        <div className="flex flex-wrap items-center gap-1">
                          {contribChips.map((chip) => (
                            <span
                              key={chip.label}
                              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ring-1 ring-inset ${
                                chip.accent
                                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/75'
                                  : 'bg-[#F8FAFC] text-slate-600 ring-[#E2E8F0]'
                              }`}
                            >
                              <span className="opacity-70">{chip.label}</span>
                              <strong className="font-semibold">{chip.value}</strong>
                            </span>
                          ))}
                          {vendorCerts.slice(0, 2).map((vc) => (
                            <VendorLogo key={vc.id} brand={vc.vendor!} size="xs" variant="pill" />
                          ))}
                        </div>
                      </td>
                      <td className={`px-3 text-right font-bold text-[#0F8A5F] tabular-nums ${cellPy}`}>
                        +{live.contributionPoints}
                      </td>
                      <td className={`px-3 text-center ${cellPy}`}>
                        <RingGauge
                          value={live.competencyComposite}
                          size={36}
                          strokeWidth={3.8}
                          color={live.competencyComposite >= 88 ? '#0F8A5F' : '#2356D8'}
                          label={`${live.competencyComposite}`}
                        />
                      </td>
                      <td
                        className={`pl-3 pr-4 text-right ${cellPy}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openEmployee360(emp.id);
                        }}
                      >
                        <ActionPill variant="neutral">360°</ActionPill>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={activeList.length}
            filteredTotal={filtered.length}
            summaryMetrics={[
              { label: '高潜人才', value: `${highCompCount} 人`, tone: 'emerald' },
              { label: '贡献立项', value: `${totalContribs} 项`, tone: 'brand' },
            ]}
          />
        </SurfaceCard>

        {/* 右侧 / 手机端下方：冰山五维能力测评与突出贡献打分舱 */}
        {selectedEmp && (
          <div id="hr-competency-cockpit" className="scroll-mt-4 self-start xl:sticky xl:top-4 xl:col-span-5">
          <SurfaceCard
            title={`${selectedEmp.name} · 五维测评`}
            badge={isAssessmentDirty ? '待保存' : undefined}
            badgeTone="amber"
            icon={<Compass className="h-3.5 w-3.5" />}
            extra={
              <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                {isAssessmentDirty && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftScores({ ...selectedEmp.competencyScores });
                      setDraftNote(selectedEmp.evaluatorNote);
                      setDraftAction(selectedEmp.developmentAction);
                      setAnchoredAdvisory(false);
                    }}
                    title="撤销未提交修改"
                    aria-label="撤销未提交修改"
                    className="oa-btn-ghost h-8 shrink-0 px-2 text-xs sm:h-7"
                  >
                    <RotateCcw className="h-3 w-3 shrink-0" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const rec = recommendCompetencyAssessment(
                      selectedEmp,
                      getLiveOaMetrics(selectedEmp),
                      selectedMoldBench
                    );
                    setDraftScores(rec.suggestedScores);
                    setDraftAction(rec.suggestedAction);
                    setDraftNote(rec.draftNote);
                    setAnchoredAdvisory(true);
                    pushToast('已填入建议，请核对后保存', 'info');
                  }}
                  title="按 OA 实绩与在档认证锚定参考分（辅助建议）"
                  className="oa-btn-ghost h-8 shrink-0 whitespace-nowrap px-2.5 text-xs sm:h-7 sm:px-2"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-[#2356D8]" />
                  实绩锚定
                </button>
                <button
                  type="button"
                  disabled={savingScores}
                  onClick={async () => {
                    if (savingScores) return;
                    setSavingScores(true);
                    const ok = await saveCompetencyAssessment(
                      selectedEmp.id,
                      draftScores,
                      draftNote,
                      draftAction
                    ).catch(() => {
                            pushToast('评估保存失败，请重试', 'error');
                            return false;
                          }).finally(() => setSavingScores(false));
                    if (ok) setAnchoredAdvisory(false);
                  }}
                  className="oa-btn-brand h-8 shrink-0 whitespace-nowrap px-3 text-xs sm:h-7 sm:px-2.5"
                >
                  <Save className="h-3.5 w-3.5 shrink-0" />
                  {savingScores ? '保存中…' : '保存'}
                </button>
              </div>
            }
          >
            <div className="space-y-4">
              {/* 手机端打分舱快捷切人横滑条 */}
              {isMobile && filtered.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {filtered.map((emp) => {
                    const isCur = emp.id === selectedEmp.id;
                    return (
                      <button
                        key={emp.id}
                        type="button"
                        aria-pressed={isCur}
                        onClick={() => setSelectedId(emp.id)}
                        className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition ${
                          isCur
                            ? 'bg-[#2356D8] text-white shadow-sm'
                            : 'bg-[#F3F6FA] text-slate-600'
                        }`}
                      >
                        <span>{emp.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {anchoredAdvisory && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/70 px-3 py-2 text-[11px] text-[#1D46B8]">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      <strong>辅助建议</strong>：已按业务实绩预填五维参考分，请复核后点击「保存」生效
                    </span>
                  </span>
                </div>
              )}
              {/* 顶部实时综合分预览条（单层分割线，去套盒） */}
              <div className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] pb-3">
                <div className="flex items-center gap-2.5">
                  <AvatarChip name={selectedEmp.name} size="md" />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900">{selectedEmp.title}</span>
                      <TrackLevelChip track={selectedEmp.track} level={selectedEmp.level} compact />
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      五维均分 {calcAvgCompetency(draftScores)} · 贡献加成 +
                      {Math.min(
                        8,
                        Math.round(
                          getLiveOaMetrics(selectedEmp).contributionPoints / 10
                        )
                      )}
                    </div>
                  </div>
                </div>
                <RingGauge
                  value={liveDraftComposite}
                  size={44}
                  strokeWidth={4.2}
                  color={liveDraftComposite >= 88 ? '#0F8A5F' : '#2356D8'}
                  label={`${liveDraftComposite}`}
                />
              </div>

              <DualPortraitRadar
                axes={radarAxes}
                primaryLabel={`${selectedEmp.name} 实时评估`}
                secondaryLabel="岗位标杆画像"
                height={212}
              />

              {/* 5 维可实时拖拽评分条（手机端附带 -/+ 精准步进微调，彻底防滑屏误触） */}
              <div className="space-y-3 border-t border-[#EDF2F7] pt-3 sm:space-y-2.5">
                {TRACK_DIMENSION_LABELS[selectedEmp.track].map((rawDimName, idx) => {
                  const dimName = formatDimLabel(rawDimName);
                  const key = `d${idx + 1}` as keyof CompetencyFiveScores;
                  const val = draftScores[key];
                  const bench = selectedMoldBench[key];
                  const delta = val - bench;
                  return isMobile ? (
                    <div key={dimName} className="flex items-center justify-between gap-2 py-0.5 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-800">{dimName}</span>
                          <span
                            className={`rounded-full px-1.5 py-[1px] font-mono text-[10px] font-bold tabular-nums ${
                              delta >= 0
                                ? 'bg-emerald-50 text-[#0F8A5F]'
                                : 'bg-amber-50 text-[#B45309]'
                            }`}
                          >
                            {delta >= 0 ? `+${delta}` : delta}
                          </span>
                        </div>
                        <div className="mt-1">
                          <BulletBar
                            value={val}
                            target={bench}
                            color={delta >= 0 ? '#0F8A5F' : '#2356D8'}
                            height={5}
                          />
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`减少${dimName}分值`}
                          disabled={val <= 50 || savingScores}
                          onClick={() =>
                            setDraftScores((prev) => ({
                              ...prev,
                              [key]: Math.max(50, prev[key] - 1),
                            }))
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D2DCE9] bg-white text-slate-600 active:bg-[#EEF3FF] active:text-[#2356D8]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-8 text-center font-mono text-xs font-bold text-slate-900 tabular-nums">
                          {val}
                        </span>
                        <button
                          type="button"
                          aria-label={`增加${dimName}分值`}
                          disabled={val >= 100 || savingScores}
                          onClick={() =>
                            setDraftScores((prev) => ({
                              ...prev,
                              [key]: Math.min(100, prev[key] + 1),
                            }))
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D2DCE9] bg-white text-slate-600 active:bg-[#EEF3FF] active:text-[#2356D8]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <MetricSliderRow
                      key={dimName}
                      label={dimName}
                      value={val}
                      benchmark={bench}
                      onChange={(next) =>
                        setDraftScores((prev) => ({
                          ...prev,
                          [key]: next,
                        }))
                      }
                    />
                  );
                })}
              </div>

              <div className="space-y-3 border-t border-[#EDF2F7] pt-3 text-xs">
                <FormField label="培养与任用决策">
                  <ChoiceCardGroup
                    cols={2}
                    compact
                    value={draftAction}
                    onChange={(v) => setDraftAction(v)}
                    options={[
                      { value: '晋升选拔', label: '晋升选拔', accent: 'emerald' },
                      { value: '核心激励保留', label: '核心激励保留', accent: 'brand' },
                      { value: '高潜导师带教', label: '高潜导师带教', accent: 'cyan' },
                      { value: '专项能力辅导', label: '专项能力辅导', accent: 'amber' },
                    ]}
                  />
                </FormField>
                <FormField label="年度能力与价值评语">
                  <textarea aria-label="年度能力与价值评语"
                    rows={2}
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    className="oa-input w-full py-1.5"
                  />
                </FormField>
              </div>

              <div className="border-t border-[#EDF2F7] pt-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    本年突出贡献（{annualContributions.length} 项）
                  </span>
                  <button
                    type="button"
                    onClick={openContribModal}
                    className="text-xs font-semibold text-[#2356D8] hover:underline"
                  >
                    + 新增贡献项
                  </button>
                </div>
                {annualContributions.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#DCE3EE] py-4 text-center text-[11.5px] text-slate-400">
                    暂无专项贡献
                  </div>
                ) : (
                  <div className="divide-y divide-[#EDF2F7]">
                    {annualContributions.map((ct) => (
                      <div
                        key={ct.id}
                        className="flex items-start justify-between gap-2.5 py-2 first:pt-0 last:pb-0 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 leading-snug">
                            <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                              {formatContribDimension(ct.dimension)}
                            </span>
                            <span className="font-medium text-slate-900">
                              {formatContribCopy(ct.title)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {formatContribCopy(ct.metricText)}
                          </div>
                        </div>
                        <span className="mt-0.5 shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-[#0F8A5F] tabular-nums ring-1 ring-inset ring-emerald-200/75">
                          +{ct.points}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </SurfaceCard>
          </div>
        )}
      </div>

      <Modal
        open={contribOpen}
        onClose={() => !savingContribution && setContribOpen(false)}
        title={selectedEmp ? `为 ${selectedEmp.name} 登记年度价值贡献` : '登记突出贡献'}
        icon={<Sparkles className="h-4 w-4" />}
        tone="emerald"
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button type="button" disabled={savingContribution} onClick={() => setContribOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={!cTitle.trim() || savingContribution}
              onClick={handleAddContrib}
              className="oa-btn-brand text-xs"
            >
              {savingContribution ? '保存中…' : '保存贡献值'}
            </button>
          </>
        }
      >
        {selectedEmp &&
          (() => {
            const curPts = getLiveOaMetrics(selectedEmp).contributionPoints;
            const nextPts = curPts + cPoints;
            const dims = getDimSuggestions(selectedEmp.track);
            return (
              <div className="space-y-4">
                <LivePreviewStrip
                  tone="emerald"
                  icon={<AvatarChip name={selectedEmp.name} size="sm" />}
                  title={`${selectedEmp.name} · ${selectedEmp.track}隐性价值贡献`}
                  detail={
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <span>当前累计 +{curPts} 贡献值</span>
                      <ArrowRight className="h-3 w-3" />
                      <span className="font-bold">登记后 +{nextPts} 贡献值</span>
                    </span>
                  }
                  right={
                    <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-[#0F8A5F] tabular-nums shadow-sm">
                      +{cPoints} 分
                    </span>
                  }
                />

                <FormField label="贡献评估维度" required>
                  <ChoiceCardGroup
                    cols={2}
                    compact
                    value={cDim}
                    onChange={setCDim}
                    options={dims.map((d) => ({
                      value: d,
                      label: d,
                      accent: 'emerald',
                    }))}
                  />
                </FormField>

                <FormField label="核定贡献分值" required>
                  <div className="space-y-2">
                    <StepperNumberInput
                      value={cPoints}
                      onChange={setCPoints}
                      min={5}
                      max={50}
                      step={5}
                      prefix="+"
                      unit="贡献值"
                    />
                    <QuickPresetChips
                      options={['10', '20', '30', '40']}
                      activeValue={String(cPoints)}
                      onSelect={(v) => setCPoints(Number(v))}
                    />
                  </div>
                </FormField>

                <FormField label="具体贡献事项" required>
                  <input aria-label="具体贡献事项"
                    value={cTitle}
                    onChange={(e) => setCTitle(e.target.value)}
                    placeholder={
                      channelEnabled
                        ? '如：新开拓 2 家制造行业核心渠道伙伴 / 输出零信任标准方案集'
                        : '如：新开拓 2 家制造行业标杆客户 / 输出零信任标准方案集'
                    }
                    className="oa-input w-full"
                  />
                </FormField>

                <FormField label="量化成效说明">
                  <input aria-label="量化成效说明"
                    value={cMetric}
                    onChange={(e) => setCMetric(e.target.value)}
                    placeholder="如：带来联合立项 350 万 / 复用赢单 6 个项目"
                    className="oa-input w-full"
                  />
                </FormField>
              </div>
            );
          })()}
      </Modal>

      <Drawer
        open={discoverOpen}
        onClose={() => !verifying && setDiscoverOpen(false)}
        title="待认领实绩贡献"
        subtitle={`待核验 ${discoveredContribs.length} 项 · 合计可计入 +${discoveredContribs.reduce(
          (s, i) => s + i.points,
          0
        )} 贡献值`}
        tone="emerald"
        widthClass="max-w-2xl"
        allowFullscreen={!isMobile}
        bodyClassName={HR_DRAWER_BODY_CLS}
        footer={(() => {
          const visibleItems =
            discoverTrack === '全部'
              ? discoveredContribs
              : discoveredContribs.filter((i) => i.track === discoverTrack);
          return (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500 tabular-nums">
                当前显示 {visibleItems.length} 项（+
                {visibleItems.reduce((s, i) => s + i.points, 0)} 贡献值）
              </span>
              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => setDiscoverOpen(false)}
                  className="oa-btn-ghost h-9 px-3 text-xs sm:h-8"
                >
                  关闭
                </button>
                {visibleItems.length > 0 && (
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={async () => {
                      if (verifying) return;
                      setVerifying(true);
                      try {
                        for (const item of visibleItems) {
                          await addContributionItem(
                            item.empId,
                            {
                              dimension: item.dimension,
                              title: item.title,
                              metricText: item.metricText,
                              points: item.points,
                            },
                            item.key
                          );
                        }
                      } catch {
                        pushToast('核验中断，请核对待认领记录', 'error');
                      } finally {
                        setVerifying(false);
                      }
                    }}
                    className="oa-btn-brand h-9 px-3 text-xs sm:h-8"
                  >
                    <CheckCheck className="h-3.5 w-3.5 shrink-0" />
                    {verifying ? '核验中…' : `全部核验 (${visibleItems.length})`}
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      >
        {(() => {
          const visibleItems =
            discoverTrack === '全部'
              ? discoveredContribs
              : discoveredContribs.filter((i) => i.track === discoverTrack);
          const totalPts = visibleItems.reduce((s, i) => s + i.points, 0);
          return (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/55 px-3.5 py-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F8A5F]">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>待核验 {discoveredContribs.length} 项业务实绩</span>
                </span>
                <span className="font-mono font-bold text-[#0F8A5F] tabular-nums">
                  +{totalPts} 贡献值
                </span>
              </div>

              <HrHScrollFade>
                <SegmentedTabs
                  layoutId="hr-discover-track-tabs"
                  value={discoverTrack}
                  onChange={(v) => setDiscoverTrack(v as typeof discoverTrack)}
                  className={`w-full pr-4 ${HR_HSCROLL_TABS_CLS}`}
                  options={[
                    { value: '全部', label: '全部', count: discoveredContribs.length },
                    {
                      value: '销售序列',
                      label: '销售',
                      count: discoveredContribs.filter((i) => i.track === '销售序列').length,
                    },
                    {
                      value: '售前方案',
                      label: '售前',
                      count: discoveredContribs.filter((i) => i.track === '售前方案').length,
                    },
                    {
                      value: '交付售后',
                      label: '售后',
                      count: discoveredContribs.filter((i) => i.track === '交付售后').length,
                    },
                    {
                      value: '技术开发',
                      label: '开发',
                      count: discoveredContribs.filter((i) => i.track === '技术开发').length,
                    },
                  ]}
                />
              </HrHScrollFade>

              <DrawerSection
                title="待核验实绩清单"
                icon={<Sparkles className="h-3.5 w-3.5" />}
                tone="emerald"
                badge={
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] tabular-nums">
                    {visibleItems.length} 项
                  </span>
                }
              >
                {visibleItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-xs text-slate-400">
                    <CheckCircle2 className="h-5 w-5 text-[#0F8A5F]" />
                    <span>当前筛选下的突出实绩已全部核验归档</span>
                  </div>
                ) : (
                  <div className="divide-y divide-[#EDF2F7] text-xs">
                    <AnimatePresence initial={false}>
                      {visibleItems.map((item) => (
                        <motion.div
                          key={item.key}
                          layout
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: 24, transition: { duration: 0.16 } }}
                          className="py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <AvatarChip name={item.empName} size="sm" />
                              <span className="font-semibold text-slate-900">{item.empName}</span>
                              <TrackLevelChip track={item.track} compact />
                              <span className="rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                                {item.dimension}
                              </span>
                            </div>
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-[#0F8A5F] tabular-nums ring-1 ring-inset ring-emerald-200/80">
                              +{item.points} 贡献值
                            </span>
                          </div>

                          <div className="mt-1.5 font-medium text-slate-800">{item.title}</div>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span>
                              成效：{item.metricText} · 来源：{item.sourceLabel}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <ActionPill
                                className={`!h-9 !px-3 sm:!h-7 sm:!px-2.5 ${HR_PILL_INLINE_CLS}`}
                                disabled={verifying}
                                onClick={() => {
                                  if (verifying) return;
                                  setVerifying(true);
                                  addContributionItem(
                                    item.empId,
                                    {
                                      dimension: item.dimension,
                                      title: item.title,
                                      metricText: item.metricText,
                                      points: item.points,
                                    },
                                    item.key
                                  ).finally(() => setVerifying(false));
                                  }}
                              >
                                <Check className="h-3 w-3 shrink-0" />
                                核验入账
                              </ActionPill>
                              <ActionPill
                                variant="neutral"
                                className={`!h-9 !px-3 sm:!h-7 sm:!px-2.5 ${HR_PILL_INLINE_CLS}`}
                                disabled={verifying}
                                onClick={() => dismissAutoContrib(item.key)}
                              >
                                <X className="h-3 w-3 shrink-0" />
                                忽略
                              </ActionPill>
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>

      <Employee360Drawer />
    </PageShell>
  );
};
