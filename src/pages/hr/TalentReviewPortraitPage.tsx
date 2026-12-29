import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Compass,
  GraduationCap,
  Grid3X3,
  History,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingUp,
  UsersRound,
  X,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoSlidersIcon } from '@/components/common/ArtisanIcons';
import { VendorLogo } from '@/components/common/VendorLogo';
import { Employee360Drawer } from '@/components/hr/Employee360Drawer';
import { EmployeeIdpDrawer, TalentRoiAnalyticsDrawer } from '@/components/hr/HrAiCopilotDrawers';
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
} from '@/components/hr/HrMobileKit';
import { DualPortraitRadar, TrackLevelChip } from '@/components/hr/HrVizWidgets';
import { useViewport } from '@/hooks/useViewport';
import { BulletBar, RingGauge } from '@/components/ui/DataVizKit';
import {
  FormField,
  LivePreviewStrip,
  MetricSliderRow,
  VendorPickerGrid,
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
import { calcPortraitMatchScore } from '@/mock/hrSeedData';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import type {
  CompetencyFiveScores,
  HrPerformanceGrade,
  PortraitTrackKey,
} from '@/types/hr';
import { hrApi } from '@/services/api/hr.api';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { request } from '@/services/http';
import type { HrNineBoxCutoffs, HrRuleSet } from '@/components/admin/rules/WorkCalendarRulesTab';
import type { SuccessProfileMiningResult } from '@/utils/hrAiEngine';

type BoxLevel = 'low' | 'mid' | 'high';

interface NineBoxCellMeta {
  id: string;
  perfAxis: BoxLevel;
  compAxis: BoxLevel;
  title: string;
  actionHint: string;
  topAccent: string;
  cellCls: string;
  badgeCls: string;
}

const NINE_BOX_META: NineBoxCellMeta[] = [
  {
    id: 'low-high',
    perfAxis: 'low',
    compAxis: 'high',
    title: '潜力专才',
    actionHint: '调优场景 · 激发转化',
    topAccent: 'bg-[#0E7490]',
    cellCls: 'bg-white hover:bg-[#F8FAFC]',
    badgeCls: 'text-[#0E7490]',
  },
  {
    id: 'mid-high',
    perfAxis: 'mid',
    compAxis: 'high',
    title: '高潜新星',
    actionHint: '重点拔擢 · 担纲核心项目',
    topAccent: 'bg-[#2356D8]',
    cellCls: 'bg-[#F8FAFF] hover:bg-[#EEF3FF]/60',
    badgeCls: 'text-[#1D46B8]',
  },
  {
    id: 'high-high',
    perfAxis: 'high',
    compAxis: 'high',
    title: '超级明星',
    actionHint: '优先晋升 · 沉淀岗位画像',
    topAccent: 'bg-[#0F8A5F]',
    cellCls: 'bg-emerald-50/35 hover:bg-emerald-50/60',
    badgeCls: 'text-[#0F8A5F]',
  },
  {
    id: 'low-mid',
    perfAxis: 'low',
    compAxis: 'mid',
    title: '待激活人员',
    actionHint: '短期目标督导',
    topAccent: 'bg-[#D97706]',
    cellCls: 'bg-white hover:bg-[#F8FAFC]',
    badgeCls: 'text-[#B45309]',
  },
  {
    id: 'mid-mid',
    perfAxis: 'mid',
    compAxis: 'mid',
    title: '稳健中坚',
    actionHint: '导师带教 · 补齐认证',
    topAccent: 'bg-slate-300',
    cellCls: 'bg-white hover:bg-[#F8FAFC]',
    badgeCls: 'text-slate-600',
  },
  {
    id: 'high-mid',
    perfAxis: 'high',
    compAxis: 'mid',
    title: '核心业绩骨干',
    actionHint: '激励保留 · 拓宽边界',
    topAccent: 'bg-[#2356D8]',
    cellCls: 'bg-[#F8FAFF]/70 hover:bg-[#EEF3FF]/50',
    badgeCls: 'text-[#1D46B8]',
  },
  {
    id: 'low-low',
    perfAxis: 'low',
    compAxis: 'low',
    title: '错配与复盘预警',
    actionHint: '调岗观察或复盘样本',
    topAccent: 'bg-[#DC2626]',
    cellCls: 'bg-rose-50/25 hover:bg-rose-50/45',
    badgeCls: 'text-[#BE123C]',
  },
  {
    id: 'mid-low',
    perfAxis: 'mid',
    compAxis: 'low',
    title: '熟练执行者',
    actionHint: '强化方案与拓客辅导',
    topAccent: 'bg-slate-300',
    cellCls: 'bg-[#FAFBFD] hover:bg-[#F1F5F9]/60',
    badgeCls: 'text-slate-600',
  },
  {
    id: 'high-low',
    perfAxis: 'high',
    compAxis: 'low',
    title: '单一业绩专家',
    actionHint: '经验沉淀 · 团队协同',
    topAccent: 'bg-[#D97706]',
    cellCls: 'bg-white hover:bg-[#F8FAFC]',
    badgeCls: 'text-[#B45309]',
  },
];

const DEFAULT_NINE_BOX_CUTOFFS: HrNineBoxCutoffs = {
  compHigh: 89,
  compMid: 78,
  perfHighGrades: ['S', 'A'],
  perfMidGrades: ['B+'],
};

function resolvePerfAxis(
  grade: HrPerformanceGrade,
  cutoffs: HrNineBoxCutoffs = DEFAULT_NINE_BOX_CUTOFFS
): BoxLevel {
  if (cutoffs.perfHighGrades.includes(grade)) return 'high';
  if (cutoffs.perfMidGrades.includes(grade)) return 'mid';
  return 'low';
}

function resolveCompAxis(
  compositeScore: number,
  cutoffs: HrNineBoxCutoffs = DEFAULT_NINE_BOX_CUTOFFS
): BoxLevel {
  if (compositeScore >= cutoffs.compHigh) return 'high';
  if (compositeScore >= cutoffs.compMid) return 'mid';
  return 'low';
}

const PORTRAIT_TRACKS: { value: PortraitTrackKey; short: string }[] = [
  { value: '销售序列', short: '销售' },
  { value: '售前方案', short: '售前' },
  { value: '交付售后', short: '售后' },
  { value: '技术开发', short: '开发' },
];

export const TalentReviewPortraitPage: React.FC = () => {
  const navigate = useNavigate();
  const { isMobile } = useViewport();
  const { isFeatureEnabled, pushToast } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const formatDimLabel = useCallback(
    (label: string) => {
      if (channelEnabled) return label;
      if (label === '渠道赋能度') return '生态协同度';
      if (label === '新渠道开拓') return '新业务开拓';
      return label;
    },
    [channelEnabled]
  );
  const formatMoldName = useCallback(
    (name: string) => {
      if (channelEnabled) return name;
      return name.replace(/与渠道|渠道与|渠道/g, '');
    },
    [channelEnabled]
  );
  const {
    employees,
    portraitMolds,
    canViewAllSalaries,
    getLiveOaMetrics,
    openEmployee360,
    updatePortraitMold,
    syncMoldToRecruitment,
    refreshHrView,
  } = useHRStore();

  useEffect(() => {
    refreshHrView('talentReview');
  }, [refreshHrView]);

  const [nineBoxCutoffs, setNineBoxCutoffs] = useState<HrNineBoxCutoffs>(DEFAULT_NINE_BOX_CUTOFFS);

  useEffect(() => {
    let active = true;
    const loadNineBoxRules = async () => {
      if (!isRemoteApiMode()) {
        try {
          const raw = localStorage.getItem('zhonganoa_hr_rules_v1');
          if (raw) {
            const parsed = JSON.parse(raw) as Partial<HrRuleSet>;
            if (active && parsed.nineBoxCutoffs) {
              setNineBoxCutoffs({
                compHigh: Number(parsed.nineBoxCutoffs.compHigh) || DEFAULT_NINE_BOX_CUTOFFS.compHigh,
                compMid: Number(parsed.nineBoxCutoffs.compMid) || DEFAULT_NINE_BOX_CUTOFFS.compMid,
                perfHighGrades: Array.isArray(parsed.nineBoxCutoffs.perfHighGrades) && parsed.nineBoxCutoffs.perfHighGrades.length
                  ? parsed.nineBoxCutoffs.perfHighGrades
                  : DEFAULT_NINE_BOX_CUTOFFS.perfHighGrades,
                perfMidGrades: Array.isArray(parsed.nineBoxCutoffs.perfMidGrades) && parsed.nineBoxCutoffs.perfMidGrades.length
                  ? parsed.nineBoxCutoffs.perfMidGrades
                  : DEFAULT_NINE_BOX_CUTOFFS.perfMidGrades,
              });
            }
          }
        } catch {
          // 忽略本地读取异常
        }
        return;
      }
      try {
        const res = await request<Partial<HrRuleSet>>('/rules/public/hr');
        const c = res.data?.nineBoxCutoffs;
        if (active && c) {
          setNineBoxCutoffs({
            compHigh: Number(c.compHigh) || DEFAULT_NINE_BOX_CUTOFFS.compHigh,
            compMid: Number(c.compMid) || DEFAULT_NINE_BOX_CUTOFFS.compMid,
            perfHighGrades: Array.isArray(c.perfHighGrades) && c.perfHighGrades.length
              ? c.perfHighGrades
              : DEFAULT_NINE_BOX_CUTOFFS.perfHighGrades,
            perfMidGrades: Array.isArray(c.perfMidGrades) && c.perfMidGrades.length
              ? c.perfMidGrades
              : DEFAULT_NINE_BOX_CUTOFFS.perfMidGrades,
          });
        }
      } catch {
        // 保持默认分界线
      }
    };
    void loadNineBoxRules();
    return () => {
      active = false;
    };
  }, []);

  const [trackFilter, setTrackFilter] = useState<'全部序列' | PortraitTrackKey>('全部序列');
  const [activePortraitTrack, setActivePortraitTrack] = useState<PortraitTrackKey>('售前方案');
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [includeResignedInBox, setIncludeResignedInBox] = useState(!isRemoteApiMode());
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');

  const [editMoldOpen, setEditMoldOpen] = useState(false);
  const [miningStars, setMiningStars] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [minedProfile, setMinedProfile] = useState<SuccessProfileMiningResult | null>(null);
  const [roiOpen, setRoiOpen] = useState(false);
  const [idpEmpId, setIdpEmpId] = useState<string | null>(null);
  const activeMold = portraitMolds[activePortraitTrack];
  const [mEdu, setMEdu] = useState(activeMold.educationReq);
  const [mExp, setMExp] = useState(activeMold.expReq);
  const [mVendors, setMVendors] = useState<string[]>(activeMold.coreVendors);
  const [mRequiredCerts, setMRequiredCerts] = useState<string[]>(activeMold.requiredCerts || []);
  const [newCertText, setNewCertText] = useState('');
  const [mTraits, setMTraits] = useState<string[]>(activeMold.hiringTraits);
  const [newTraitText, setNewTraitText] = useState('');
  const [mDimLabels, setMDimLabels] = useState<[string, string, string, string, string]>(
    [...activeMold.dimensionLabels] as [string, string, string, string, string]
  );
  const [mScores, setMScores] = useState<CompetencyFiveScores>(activeMold.benchmarkScores);

  const activeIdpEmp = useMemo(
    () => employees.find((e) => e.id === idpEmpId) || null,
    [employees, idpEmpId]
  );

  const syncRecruitment = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await syncMoldToRecruitment(activePortraitTrack);
    } catch {
      pushToast('同步招聘失败，请重试', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleMine = async () => {
    if (miningStars) return;
    setMiningStars(true);
    try {
      const res = await hrApi.minePortraitFromStarsAi(activePortraitTrack, employees, activeMold);
      if (res.source === 'fallback') {
        pushToast('暂时无法读取标杆数据', 'error');
        return;
      }
      if (!res.data.result.starNames.length) {
        pushToast('本年度暂无已完成能力评估的 A 或 S 级员工', 'info');
        return;
      }
      setMinedProfile(res.data.result);
    } catch {
      pushToast('标杆数据加载失败，请重试', 'error');
    } finally {
      setMiningStars(false);
    }
  };

  const handleTrackFilterChange = (val: '全部序列' | PortraitTrackKey) => {
    setTrackFilter(val);
    if (val !== '全部序列') {
      setActivePortraitTrack(val);
    }
  };

  const openEditMold = () => {
    setMEdu(activeMold.educationReq);
    setMExp(activeMold.expReq);
    setMVendors([...activeMold.coreVendors]);
    setMRequiredCerts([...(activeMold.requiredCerts || [])]);
    setNewCertText('');
    setMTraits([...activeMold.hiringTraits]);
    setNewTraitText('');
    setMDimLabels([...activeMold.dimensionLabels] as [string, string, string, string, string]);
    setMScores({ ...activeMold.benchmarkScores });
    setEditMoldOpen(true);
  };

  const addCertificate = () => {
    const value = newCertText.trim();
    if (!value) return;
    if (mRequiredCerts.includes(value)) return pushToast('该证书已添加', 'info');
    setMRequiredCerts((prev) => [...prev, value]);
    setNewCertText('');
  };

  const addTrait = () => {
    const value = newTraitText.trim();
    if (!value) return;
    if (mTraits.includes(value)) return pushToast('该特征已添加', 'info');
    setMTraits((prev) => [...prev, value]);
    setNewTraitText('');
  };

  const handleSaveMold = async () => {
    if (savingProfile) return;
    setSavingProfile(true);
    const cleanedDimLabels = mDimLabels.map(
      (label, idx) => label.trim() || activeMold.dimensionLabels[idx]
    ) as [string, string, string, string, string];
    const ok = await updatePortraitMold(activePortraitTrack, {
      dimensionLabels: cleanedDimLabels,
      requiredCerts: mRequiredCerts,
      educationReq: mEdu.trim() || activeMold.educationReq,
      expReq: mExp.trim() || activeMold.expReq,
      coreVendors: mVendors.length ? mVendors : activeMold.coreVendors,
      hiringTraits: mTraits.length ? mTraits : activeMold.hiringTraits,
      benchmarkScores: { ...mScores },
    }).finally(() => setSavingProfile(false));
    if (ok) setEditMoldOpen(false);
  };

  const evaluatedEmployees = useMemo(() => {
    return employees.filter((e) => e.hasPerformance !== false && e.hasCompetency !== false).map((emp) => {
      const live = getLiveOaMetrics(emp);
      const perfAxis = resolvePerfAxis(emp.currentPerfGrade, nineBoxCutoffs);
      const compAxis = resolveCompAxis(live.competencyComposite, nineBoxCutoffs);
      const cellId = `${perfAxis}-${compAxis}`;
      const cellMeta = NINE_BOX_META.find((c) => c.id === cellId) || NINE_BOX_META[4];
      const moldKey: PortraitTrackKey = emp.track === '商务职能' ? '销售序列' : emp.track;
      const matchScore = calcPortraitMatchScore(
        emp.competencyScores,
        portraitMolds[moldKey].benchmarkScores
      );
      return { emp, live, cellId, cellMeta, matchScore };
    });
  }, [employees, getLiveOaMetrics, portraitMolds, nineBoxCutoffs]);

  const perfAxisLabels = useMemo(() => {
    const high = nineBoxCutoffs.perfHighGrades.join('/') || 'S/A';
    const mid = nineBoxCutoffs.perfMidGrades.join('/') || 'B+';
    const lowList = (['S', 'A', 'B+', 'B', 'C'] as const).filter(
      (g) => !nineBoxCutoffs.perfHighGrades.includes(g) && !nineBoxCutoffs.perfMidGrades.includes(g)
    );
    const low = lowList.join('/') || 'B/C';
    return { high, mid, low };
  }, [nineBoxCutoffs]);

  const activeScopeList = useMemo(() => {
    return evaluatedEmployees.filter((item) => {
      if (trackFilter !== '全部序列' && item.emp.track !== trackFilter) return false;
      return true;
    });
  }, [evaluatedEmployees, trackFilter]);

  const boxScopeList = useMemo(
    () =>
      includeResignedInBox
        ? activeScopeList
        : activeScopeList.filter((i) => i.emp.status !== '已离职'),
    [activeScopeList, includeResignedInBox]
  );

  const onJobScopeList = useMemo(
    () => activeScopeList.filter((i) => i.emp.status !== '已离职'),
    [activeScopeList]
  );

  const tableRows = useMemo(() => {
    const base = selectedCellId
      ? boxScopeList.filter((i) => i.cellId === selectedCellId)
      : activeScopeList;
    if (!sortState) return base;
    const { key, dir } = sortState;
    return [...base].sort((a, b) => {
      const av =
        key === 'perf'
          ? a.emp.currentPerfScore
          : key === 'comp'
          ? a.live.competencyComposite
          : a.matchScore;
      const bv =
        key === 'perf'
          ? b.emp.currentPerfScore
          : key === 'comp'
          ? b.live.competencyComposite
          : b.matchScore;
      return dir === 'asc' ? av - bv : bv - av;
    });
  }, [boxScopeList, activeScopeList, selectedCellId, sortState]);

  const starPoolCount = onJobScopeList.filter((i) =>
    ['high-high', 'mid-high', 'high-mid'].includes(i.cellId)
  ).length;
  const promoteCount = onJobScopeList.filter(
    (i) => i.emp.developmentAction === '晋升选拔'
  ).length;

  const portraitRadarAxes = useMemo(() => {
    const trackEmps = employees.filter(
      (e) => e.track === activePortraitTrack && e.status !== '已离职'
    );
    const avg = (key: keyof CompetencyFiveScores) =>
      trackEmps.length
        ? Math.round(trackEmps.reduce((s, e) => s + e.competencyScores[key], 0) / trackEmps.length)
        : 80;

    return activeMold.dimensionLabels.map((rawLabel, idx) => {
      const k = `d${idx + 1}` as keyof CompetencyFiveScores;
      return {
        label: formatDimLabel(rawLabel),
        primary: activeMold.benchmarkScores[k],
        secondary: avg(k),
      };
    });
  }, [employees, activePortraitTrack, activeMold, formatDimLabel]);

  const cellPy = rowPadY(density);

  const selectedCellMeta = selectedCellId
    ? NINE_BOX_META.find((c) => c.id === selectedCellId) || null
    : null;

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 (<768px) */}
      <FilterToolbar className="md:hidden !px-3 !py-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-pressed={includeResignedInBox}
            onClick={() => setIncludeResignedInBox((v) => !v)}
            className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[9px] px-2.5 text-xs font-medium ring-1 ring-inset transition ${
              includeResignedInBox
                ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                : 'bg-[#F8FAFC] text-slate-600 ring-[#D2DCE9]'
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" />
            <span>含离职</span>
          </button>

          <div className="flex items-center gap-1.5">
            <HrFilterToggleButton
              open={mobileToolsOpen}
              onClick={() => setMobileToolsOpen((v) => !v)}
              label="工具"
            />
            <button
              type="button"
              disabled={syncing}
              onClick={syncRecruitment}
              className="oa-btn-save h-9 whitespace-nowrap px-3 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              {syncing ? '同步中…' : '同步招聘'}
            </button>
          </div>
        </div>

        <HrCollapsiblePanel open={mobileToolsOpen}>
          <div className="grid grid-cols-3 gap-2">
            {canViewAllSalaries && (
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  setRoiOpen(true);
                }}
                className="oa-btn-ghost h-9 justify-center px-2 text-xs"
              >
                <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                人效 ROI
              </button>
            )}
            <button
              type="button"
              disabled={miningStars}
              onClick={() => {
                setMobileToolsOpen(false);
                void handleMine();
              }}
              className="oa-btn-ghost h-9 justify-center px-2 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
              特征反推
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                openEditMold();
              }}
              className="oa-btn-filter h-9 justify-center px-2 text-xs"
            >
              <DuoSlidersIcon className="h-3.5 w-3.5 shrink-0" />
              微调模具
            </button>
          </div>
        </HrCollapsiblePanel>

        <div className="mt-2">
          <HrHScrollFade>
            <FilterPillGroup
              layoutId="hr-review-track-pills-mobile"
              value={trackFilter}
              onChange={(v) => handleTrackFilterChange(v as typeof trackFilter)}
              className={`pr-4 ${HR_HSCROLL_TABS_CLS}`}
              options={[
              { value: '全部序列', label: '全员', count: employees.length },
              {
                value: '销售序列',
                label: '销售',
                count: employees.filter((e) => e.track === '销售序列').length,
              },
              {
                value: '售前方案',
                label: '售前',
                count: employees.filter((e) => e.track === '售前方案').length,
              },
              {
                value: '交付售后',
                label: '售后',
                count: employees.filter((e) => e.track === '交付售后').length,
              },
              {
                value: '技术开发',
                label: '开发',
                count: employees.filter((e) => e.track === '技术开发').length,
              },
            ]}
            />
          </HrHScrollFade>
        </div>
      </FilterToolbar>

      {/* 平板与桌面单行工具条 (>=768px) */}
      <FilterToolbar className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <div className="flex flex-wrap items-center gap-2">
          <FilterPillGroup
            layoutId="hr-review-track-pills"
            value={trackFilter}
            onChange={(v) => handleTrackFilterChange(v as typeof trackFilter)}
            options={[
              { value: '全部序列', label: '全员', count: employees.length },
              {
                value: '销售序列',
                label: '销售',
                count: employees.filter((e) => e.track === '销售序列').length,
              },
              {
                value: '售前方案',
                label: '售前',
                count: employees.filter((e) => e.track === '售前方案').length,
              },
              {
                value: '交付售后',
                label: '售后',
                count: employees.filter((e) => e.track === '交付售后').length,
              },
              {
                value: '技术开发',
                label: '开发',
                count: employees.filter((e) => e.track === '技术开发').length,
              },
            ]}
          />
          <button
            type="button"
            aria-pressed={includeResignedInBox}
            onClick={() => setIncludeResignedInBox((v) => !v)}
            className={`inline-flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium ring-1 ring-inset transition ${
              includeResignedInBox
                ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                : 'bg-[#F8FAFC] text-slate-600 ring-[#E2E8F0] hover:text-slate-900'
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" />
            <span>含离职样本</span>
          </button>
          {selectedCellId && (
            <button
              type="button"
              onClick={() => setSelectedCellId(null)}
              className="ax-filter-chip"
            >
              <span>
                已筛宫格：{NINE_BOX_META.find((c) => c.id === selectedCellId)?.title}
              </span>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="hidden lg:block">
            <DensityToggle value={density} onChange={setDensity} />
          </div>
          {canViewAllSalaries && (
            <button
              type="button"
              onClick={() => setRoiOpen(true)}
              className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
            >
              <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
              人效 ROI
            </button>
          )}
          <button
            type="button"
            disabled={miningStars}
            onClick={handleMine}
            className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs active:scale-[0.98] disabled:opacity-55"
          >
            {miningStars ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#0F8A5F]" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
            )}
            {miningStars ? '反推中...' : '特征反推'}
          </button>
          <button
            type="button"
            onClick={openEditMold}
            className="oa-btn-filter h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <DuoSlidersIcon className="h-3.5 w-3.5 shrink-0" />
            微调模具
          </button>
          <button
            type="button"
            disabled={syncing}
            onClick={syncRecruitment}
            className="oa-btn-save h-8 whitespace-nowrap px-2.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            {syncing ? '同步中…' : '同步招聘'}
          </button>
        </div>
      </FilterToolbar>

      <MetricBand cols={4} className={HR_METRIC_BAND_4_CLS}>
        <MetricTile
          label="盘点档案样本库"
          value={activeScopeList.length}
          unit="人"
          subLabel={`在岗 ${onJobScopeList.length} 人 · 离职 ${
            activeScopeList.length - onJobScopeList.length
          } 人`}
          icon={<UsersRound className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="高潜与核心骨干池"
          value={starPoolCount}
          unit="人"
          progress={Math.round((starPoolCount / Math.max(1, onJobScopeList.length)) * 100)}
          subLabel={`占在岗 ${Math.round((starPoolCount / Math.max(1, onJobScopeList.length)) * 100)}%`}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="晋升选拔提名"
          value={promoteCount}
          unit="人"
          subLabel={`占在岗 ${Math.round((promoteCount / Math.max(1, onJobScopeList.length)) * 100)}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="violet"
        />
        <MetricTile
          label="岗位标杆画像"
          value={4}
          unit="套"
          subLabel="销售 / 售前 / 售后 / 开发"
          icon={<Compass className="h-3.5 w-3.5" />}
          tone="teal"
          onClick={() => navigate('/application/hr/recruitment')}
        />
      </MetricBand>

      {/* 上半区：手机端「3×3 迷你热力矩阵 + 该格人才卡片流 + 标杆画像卡」；平板/1024px 全宽零截断；桌面 1440px 左右 7:5 并排 */}
      <div className="grid grid-cols-1 gap-3.5 px-3 sm:gap-4 sm:px-4 lg:px-6 xl:grid-cols-12">
        <SurfaceCard
          title="九宫格人才盘点矩阵"
          badge={`${boxScopeList.length} 人`}
          icon={<Grid3X3 className="h-3.5 w-3.5" />}
          noPadding
          extra={
            selectedCellMeta ? (
              <button
                type="button"
                onClick={() => setSelectedCellId(null)}
                className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FE]"
              >
                <span>{selectedCellMeta.title}</span>
                <X className="h-3 w-3" />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 tabular-nums">
                <span className="h-2 w-2 rounded-full bg-[#0F8A5F]" />
                第一梯队 {starPoolCount} 人
              </span>
            )
          }
          className="xl:col-span-7"
        >
          {/* 手机端 (<768px)：精致可点击 3×3 迷你热力矩阵 */}
          <div className="p-3 md:hidden">
            <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold text-slate-500">
              <span className="text-[#2356D8]">纵轴：能力（上高潜 · 下待提升）</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {NINE_BOX_META.map((cell) => {
                const members = boxScopeList.filter((i) => i.cellId === cell.id);
                const sharePct = boxScopeList.length
                  ? Math.round((members.length / boxScopeList.length) * 100)
                  : 0;
                const isSelected = selectedCellId === cell.id;
                const isDimmed = Boolean(selectedCellId) && !isSelected;
                const heatBg =
                  isSelected
                    ? 'border-[#2356D8] bg-[#EEF3FF] ring-2 ring-[#2356D8]/25'
                    : members.length === 0
                    ? 'border-[#E2E8F0] bg-[#FAFBFD]'
                    : cell.id === 'high-high'
                    ? 'border-emerald-200 bg-emerald-50/70'
                    : cell.id === 'mid-high' || cell.id === 'high-mid'
                    ? 'border-[#C7D8FE] bg-[#F4F7FF]'
                    : cell.id === 'low-low'
                    ? 'border-rose-200 bg-rose-50/55'
                    : 'border-[#DCE4F0] bg-white';

                return (
                  <motion.button
                    key={cell.id}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                    aria-pressed={isSelected}
                    aria-label={`${cell.title}，${members.length} 人`}
                    onClick={() =>
                      setSelectedCellId((prev) => (prev === cell.id ? null : cell.id))
                    }
                    className={`relative flex min-h-[76px] flex-col justify-between overflow-hidden rounded-lg border p-2 text-left transition-colors ${heatBg} ${
                      isDimmed ? 'opacity-50' : 'opacity-100'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="talent-mobile-cell-ring"
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                        className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-inset ring-[#2356D8]"
                      />
                    )}
                    <span className={`absolute inset-x-0 top-0 h-[2.5px] ${cell.topAccent}`} />
                    <div className="truncate pt-0.5 text-[11px] font-bold leading-tight text-slate-900">
                      {cell.title}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1 tabular-nums">
                      <span
                        className={`font-mono text-base font-bold leading-none ${
                          members.length > 0 ? cell.badgeCls : 'text-slate-400'
                        }`}
                      >
                        {members.length}
                        <span className="ml-0.5 font-sans text-[10px] font-medium opacity-75">
                          人
                        </span>
                      </span>
                      {members.length > 0 && (
                        <span className="font-mono text-[10px] text-slate-400">{sharePct}%</span>
                      )}
                    </div>
                  </motion.button>
                );
              })}
            </div>

            <div className="mt-2 grid grid-cols-3 text-center text-[10.5px] font-semibold tabular-nums">
              <div className="text-slate-400">低绩效 {perfAxisLabels.low}</div>
              <div className="text-[#2356D8]">中绩效 {perfAxisLabels.mid}</div>
              <div className="text-[#0F8A5F]">高绩效 {perfAxisLabels.high}</div>
            </div>
          </div>

          {/* 平板与桌面 (>=768px)：完整 3×3 九宫格落位图 */}
          <div className="hidden px-4 py-3.5 md:block">
            <div className="flex gap-2.5">
              {/* 左侧清晰水平 Y 轴刻度（杜绝挤压扭曲竖排） */}
              <div className="hidden w-[54px] shrink-0 flex-col sm:flex">
                <div className="mb-1.5 flex items-center justify-center gap-0.5 text-[10.5px] font-semibold text-[#2356D8]">
                  <ArrowUp className="h-3 w-3 shrink-0" />
                  <span>能力</span>
                </div>
                <div className="grid flex-1 grid-rows-3 text-center text-[11px] font-semibold tabular-nums">
                  <div className="flex flex-col items-center justify-center">
                    <span className="text-[#0F8A5F]">高潜</span>
                    <span className="font-mono text-[10px] font-normal text-slate-400">
                      ≥{nineBoxCutoffs.compHigh}
                    </span>
                  </div>
                  <div className="flex flex-col items-center justify-center">
                    <span className="text-slate-600">稳健</span>
                    <span className="font-mono text-[10px] font-normal text-slate-400">
                      {nineBoxCutoffs.compMid}-{nineBoxCutoffs.compHigh - 1}
                    </span>
                  </div>
                  <div className="flex flex-col items-center justify-center">
                    <span className="text-slate-400">待提升</span>
                    <span className="font-mono text-[10px] font-normal text-slate-300">
                      &lt;{nineBoxCutoffs.compMid}
                    </span>
                  </div>
                </div>
              </div>

              <div className="min-w-0 flex-1">
                {/* 单层轻网格 3×3（仅外框 + 1px #EDF2F7 分割线，彻底去套盒） */}
                <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#EDF2F7]">
                  {NINE_BOX_META.map((cell) => {
                    const members = boxScopeList.filter((i) => i.cellId === cell.id);
                    const sharePct = boxScopeList.length
                      ? Math.round((members.length / boxScopeList.length) * 100)
                      : 0;
                    const isSelected = selectedCellId === cell.id;
                    const isDimmed = Boolean(selectedCellId) && !isSelected;
                    const maxVisible = members.length > 4 ? 3 : 4;
                    const visibleMembers = members.slice(0, maxVisible);
                    const overflowCount = Math.max(0, members.length - visibleMembers.length);

                    return (
                      <div
                        key={cell.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSelected}
                        onClick={() =>
                          setSelectedCellId((prev) => (prev === cell.id ? null : cell.id))
                        }
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            setSelectedCellId((prev) => (prev === cell.id ? null : cell.id));
                          }
                        }}
                        className={`relative flex min-h-[112px] cursor-pointer flex-col justify-between p-2.5 transition-all duration-150 focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2356D8] ${
                          cell.cellCls
                        } ${
                          isSelected
                            ? 'z-10 bg-[#EEF3FF]/65'
                            : isDimmed
                            ? 'opacity-50 hover:opacity-95'
                            : ''
                        }`}
                      >
                        {isSelected && (
                          <motion.span
                            layoutId="talent-desktop-cell-ring"
                            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                            className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-[#2356D8]"
                          />
                        )}
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1.5 truncate text-xs font-bold text-slate-900">
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cell.topAccent}`} />
                              <span className="truncate">{cell.title}</span>
                            </span>
                            <span
                              className={`shrink-0 whitespace-nowrap font-mono text-[11px] font-bold tabular-nums ${cell.badgeCls}`}
                            >
                              {members.length}
                              {members.length > 0 && (
                                <span className="ml-0.5 text-[10px] font-normal text-slate-400">
                                  ({sharePct}%)
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[10.5px] text-slate-400">
                            {cell.actionHint}
                          </div>
                        </div>

                        <div className="mt-2">
                          {members.length === 0 ? (
                            <span className="text-[11px] text-slate-300">暂无落位</span>
                          ) : (
                            <div className="grid grid-cols-1 gap-0.5 xl:grid-cols-2 xl:gap-x-1.5">
                              {visibleMembers.map(({ emp, live }) => {
                                const resigned = emp.status === '已离职';
                                return (
                                  <button
                                    key={emp.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEmployee360(emp.id);
                                    }}
                                    title={`${emp.name} · ${emp.title}（绩效 ${emp.currentPerfGrade} / 能力 ${live.competencyComposite}）`}
                                    className={`inline-flex min-w-0 items-center justify-between gap-1 rounded px-1 py-0.5 text-[11px] font-medium transition-colors ${
                                      resigned
                                        ? 'text-slate-400 hover:bg-slate-100'
                                        : 'text-slate-800 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                                    }`}
                                  >
                                    <span className="truncate">{emp.name}</span>
                                    {resigned ? (
                                      <span className="shrink-0 rounded bg-slate-100 px-1 py-[1px] text-[9.5px] font-medium text-slate-500">
                                        离职
                                      </span>
                                    ) : (
                                      <span
                                        className={`shrink-0 font-mono text-[10px] font-semibold tabular-nums ${
                                          emp.currentPerfGrade === 'S'
                                            ? 'text-[#0F8A5F]'
                                            : 'text-[#2356D8]'
                                        }`}
                                      >
                                        {live.competencyComposite}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                              {overflowCount > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedCellId(cell.id);
                                  }}
                                  className="inline-flex items-center justify-center rounded-md bg-[#EEF3FF] px-1.5 py-1 text-[10.5px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FE]"
                                >
                                  +{overflowCount} 查看全部
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 精准对齐三列的横轴刻度 */}
                <div className="mt-2 grid grid-cols-3 text-center text-[11px] font-semibold tabular-nums">
                  <div className="text-slate-400">低绩效 · {perfAxisLabels.low}</div>
                  <div className="inline-flex items-center justify-center gap-1 text-[#2356D8]">
                    <span>中绩效 · {perfAxisLabels.mid}</span>
                    <ArrowRight className="h-3 w-3 opacity-70" />
                  </div>
                  <div className="text-[#0F8A5F]">高绩效 · {perfAxisLabels.high}</div>
                </div>
              </div>
            </div>
          </div>
        </SurfaceCard>

        {/* 手机端 (<768px)：紧贴九宫格下方的选中格人才详情卡片流 */}
        <div className="space-y-2.5 md:hidden">
          <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
            <div className="flex min-w-0 items-center gap-1.5">
              {selectedCellMeta ? (
                <>
                  <span className={`h-2 w-2 shrink-0 rounded-full ${selectedCellMeta.topAccent}`} />
                  <span className="truncate font-bold text-slate-900">{selectedCellMeta.title}</span>
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-[#2356D8] tabular-nums">
                    {tableRows.length} 人
                  </span>
                  <span className="hidden truncate text-[11px] text-slate-400 sm:inline">
                    · {selectedCellMeta.actionHint}
                  </span>
                </>
              ) : (
                <>
                  <span className="font-bold text-slate-900">盘点落位人才</span>
                  <span className="font-mono text-[11px] font-semibold text-slate-400 tabular-nums">
                    {tableRows.length} 人
                  </span>
                </>
              )}
            </div>
            {selectedCellMeta ? (
              <button
                type="button"
                onClick={() => setSelectedCellId(null)}
                className="text-[11px] font-semibold text-[#2356D8]"
              >
                取消聚焦 · 全部 {activeScopeList.length} 人
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">按落位展示</span>
            )}
          </div>

          {tableRows.length === 0 ? (
            <HrMobileEmptyCard
              title="当前宫格暂无落位人员"
              onReset={() => {
                setSelectedCellId(null);
                setTrackFilter('全部序列');
              }}
            />
          ) : (
            <AnimatePresence mode="popLayout">
              {tableRows.map(({ emp, live, cellMeta, matchScore }) => (
                <motion.div
                  key={emp.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                >
                  <HrMobileCard
                    onClick={() => openEmployee360(emp.id)}
                    dimmed={emp.status === '已离职'}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <AvatarChip name={emp.name} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13.5px] font-bold text-slate-900">{emp.name}</span>
                            <StatusBadge value={emp.status} />
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-500">
                            {emp.title} · {emp.dept.replace(/（.*?）/g, '')}
                          </div>
                        </div>
                      </div>
                      <RingGauge
                        value={matchScore}
                        size={40}
                        strokeWidth={3.8}
                        color={
                          matchScore >= 88 ? '#0F8A5F' : matchScore >= 78 ? '#2356D8' : '#D97706'
                        }
                        label={`${matchScore}%`}
                      />
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <TrackLevelChip track={emp.track} level={emp.level} compact />
                      <span
                        className={`inline-flex items-center gap-1 rounded-md bg-[#F8FAFC] px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ring-[#E2E8F0] ${cellMeta.badgeCls}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${cellMeta.topAccent}`} />
                        {cellMeta.title}
                      </span>
                    </div>

                    <HrCardMetricStrip
                      className="mt-2.5"
                      items={[
                        {
                          label: '年度绩效',
                          value: `${emp.currentPerfGrade} · ${emp.currentPerfScore.toFixed(1)}`,
                        },
                        {
                          label: '能力与贡献',
                          value: `${live.competencyComposite} 分`,
                          sub: live.contributionPoints > 0 ? `+${live.contributionPoints} 贡献` : undefined,
                        },
                        {
                          label: '培养计划',
                          value: emp.developmentAction,
                          sub: emp.idpPlan ? `导师 ${emp.idpPlan.mentorName}` : undefined,
                        },
                      ]}
                    />

                    <div
                      className="mt-2.5 flex items-center justify-end gap-2 border-t border-[#EDF2F7] pt-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {emp.status !== '已离职' && (
                        <ActionPill
                          className={`!h-9 !px-3 ${HR_PILL_INLINE_CLS}`}
                          onClick={() => setIdpEmpId(emp.id)}
                        >
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                          培养方案
                        </ActionPill>
                      )}
                      <ActionPill
                        variant="neutral"
                        className="!h-9 !px-3"
                        onClick={() => openEmployee360(emp.id)}
                      >
                        360° 档案
                      </ActionPill>
                    </div>
                  </HrMobileCard>
                </motion.div>
              ))}
            </AnimatePresence>
          )}
        </div>

        {/* 右侧 / 手机端下方：岗位标杆人才画像模具 */}
        <SurfaceCard
          title={formatMoldName(activeMold.moldName)}
          icon={<Compass className="h-3.5 w-3.5" />}
          noPadding
          extra={
            <SegmentedTabs
              layoutId="hr-portrait-role-switch"
              value={activePortraitTrack}
              onChange={(v) => setActivePortraitTrack(v as PortraitTrackKey)}
              options={PORTRAIT_TRACKS.map((t) => ({ value: t.value, label: t.short }))}
            />
          }
          className="xl:col-span-5"
        >
          <div className="px-4 py-3">
          <AnimatePresence mode="wait">
            <motion.div
              key={activePortraitTrack}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-2 text-xs"
            >
              <DualPortraitRadar
                axes={portraitRadarAxes}
                primaryLabel="标杆人才模具"
                secondaryLabel="在岗团队均值"
                height={172}
              />

              {/* 5 维达标对照条（零截断维度名 + 差值微标） */}
              <div className="space-y-2 border-t border-[#EDF2F7] pt-3">
                {portraitRadarAxes.map((ax) => {
                  const gap = ax.secondary - ax.primary;
                  return (
                    <div key={ax.label} className="flex items-center gap-2.5 text-[11px]">
                      <span className="w-[74px] shrink-0 whitespace-nowrap font-medium text-slate-700">
                        {ax.label}
                      </span>
                      <div className="min-w-0 flex-1">
                        <BulletBar
                          value={ax.secondary}
                          target={ax.primary}
                          color={gap >= 0 ? '#0F8A5F' : '#2356D8'}
                          height={5}
                        />
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 font-mono tabular-nums">
                        <span className="text-slate-500">
                          {ax.secondary}/<strong className="text-[#1D46B8]">{ax.primary}</strong>
                        </span>
                        <span
                          className={`w-8 rounded-full px-1 py-0.5 text-center text-[10px] font-bold leading-none ${
                            gap >= 0
                              ? 'bg-emerald-50 text-[#0F8A5F]'
                              : 'bg-amber-50 text-[#B45309]'
                          }`}
                        >
                          {gap >= 0 ? `+${gap}` : gap}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 border-t border-[#EDF2F7] pt-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="shrink-0 text-slate-400">学历与专业</span>
                  <span className="text-right font-medium text-slate-800">
                    {activeMold.educationReq}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="shrink-0 text-slate-400">经验要求</span>
                  <span className="text-right font-medium text-slate-800">{activeMold.expReq}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="shrink-0 text-slate-400">标杆原厂认证</span>
                  <div className="flex flex-wrap justify-end gap-1">
                    {activeMold.coreVendors.map((v) => (
                      <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                    ))}
                  </div>
                </div>
              </div>

              <div className="border-t border-[#EDF2F7] pt-3">
                <div className="mb-1.5 font-semibold text-slate-800">招人与培养关键特征</div>
                <div className="flex flex-wrap gap-1.5">
                  {activeMold.hiringTraits.map((trait) => (
                    <span
                      key={trait}
                      className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70"
                    >
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-[#2356D8]" />
                      {trait}
                    </span>
                  ))}
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
          </div>
        </SurfaceCard>
      </div>

      {/* 下半区：平板与桌面端盘点落位与画像契合度明细表 */}
      <DataTableCard className="hidden md:block">
        <AnimatePresence>
          {selectedCellMeta && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden border-b border-[#EDF2F7] bg-[#F4F7FF]"
            >
              <div className="flex items-center justify-between gap-3 px-4 py-2 text-xs xl:px-5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${selectedCellMeta.topAccent}`} />
                  <span className="font-bold text-slate-900">{selectedCellMeta.title}</span>
                  <span className="text-slate-500">· {selectedCellMeta.actionHint}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1D46B8] tabular-nums ring-1 ring-inset ring-[#C7D8FE]">
                    {tableRows.length} 人
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCellId(null)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-[#2356D8] transition hover:bg-white"
                >
                  <X className="h-3 w-3" />
                  查看全部 {activeScopeList.length} 人
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-xs xl:min-w-[960px]">
            <thead>
              <tr>
                <th className="whitespace-nowrap py-2.5 pl-4 pr-2 xl:pl-5 xl:pr-3">员工</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell xl:px-3">岗位序列 / 职位</th>
                <th className="whitespace-nowrap px-2 py-2.5 xl:px-3">九宫格落位</th>
                <SortableTh
                  label="年度绩效"
                  sortKey="perf"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-2 xl:px-3"
                />
                <SortableTh
                  label="能力与贡献"
                  sortKey="comp"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-2 xl:px-3"
                />
                <SortableTh
                  label="画像契合度"
                  sortKey="match"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="center"
                  className="px-2 xl:px-3"
                />
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell xl:px-3">任用与培养计划</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell xl:px-3">状态</th>
                <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right xl:pl-3 xl:pr-5">操作</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.length === 0 ? (
                <TableEmptyState
                  colSpan={9}
                  title="当前宫格暂无落位人员"
                  onReset={() => {
                    setSelectedCellId(null);
                    setTrackFilter('全部序列');
                  }}
                />
              ) : (
                tableRows.map(({ emp, live, cellMeta, matchScore }) => (
                  <tr
                    key={emp.id}
                    onClick={() => openEmployee360(emp.id)}
                    className={`oa-row cursor-pointer ${
                      emp.status === '已离职' ? 'opacity-75' : ''
                    }`}
                  >
                    <td className={`whitespace-nowrap pl-4 pr-2 xl:pl-5 xl:pr-3 ${cellPy}`}>
                      <button type="button" aria-haspopup="dialog" className="rounded-md text-left focus-visible:ring-2 focus-visible:ring-brand-500"><AvatarChip name={emp.name} showName /></button>
                    </td>
                    <td className={`hidden px-2 xl:table-cell xl:px-3 ${cellPy}`}>
                      <div className="max-w-[148px] truncate font-semibold text-slate-800" title={emp.title}>{emp.title}</div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="max-w-[96px] truncate text-[11px] text-slate-400" title={emp.dept}>{emp.dept}</span>
                        <TrackLevelChip track={emp.track} level={emp.level} compact />
                      </div>
                    </td>
                    <td className={`whitespace-nowrap px-2 xl:px-3 ${cellPy}`}>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold ${cellMeta.badgeCls}`}
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cellMeta.topAccent}`} />
                        {cellMeta.title}
                      </span>
                    </td>
                    <td className={`whitespace-nowrap px-2 xl:px-3 ${cellPy}`}>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge value={emp.currentPerfGrade} />
                        <span className="font-medium text-slate-600 tabular-nums">
                          {emp.currentPerfScore.toFixed(1)}
                        </span>
                      </div>
                    </td>
                    <td className={`whitespace-nowrap px-2 font-semibold text-slate-900 tabular-nums xl:px-3 ${cellPy}`}>
                      {live.competencyComposite} 分
                      {live.contributionPoints > 0 && (
                        <span className="ml-1 text-[11px] text-[#0F8A5F]">
                          +{live.contributionPoints}
                          <span className="hidden lg:inline"> 贡献</span>
                        </span>
                      )}
                    </td>
                    <td className={`px-2 text-center xl:px-3 ${cellPy}`}>
                      <RingGauge
                        value={matchScore}
                        size={38}
                        strokeWidth={3.8}
                        color={
                          matchScore >= 88 ? '#0F8A5F' : matchScore >= 78 ? '#2356D8' : '#D97706'
                        }
                        label={`${matchScore}%`}
                      />
                    </td>
                    <td className={`hidden whitespace-nowrap px-2 font-medium text-slate-700 xl:table-cell xl:px-3 ${cellPy}`}>
                      <div>{emp.developmentAction}</div>
                      {emp.idpPlan && (
                        <div className="mt-0.5 text-[11px] text-[#0F8A5F]">
                          导师：{emp.idpPlan.mentorName}
                        </div>
                      )}
                    </td>
                    <td className={`hidden whitespace-nowrap px-2 xl:table-cell xl:px-3 ${cellPy}`}>
                      <StatusBadge value={emp.status} />
                    </td>
                    <td
                      className={`whitespace-nowrap pl-2 pr-4 text-right xl:pl-3 xl:pr-5 ${cellPy}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {emp.status !== '已离职' && (
                          <ActionPill className={HR_PILL_INLINE_CLS} onClick={() => setIdpEmpId(emp.id)}>
                            <Sparkles className="h-3 w-3 shrink-0" />
                            培养<span className="hidden lg:inline">方案</span>
                          </ActionPill>
                        )}
                        <ActionPill variant="neutral" className={HR_PILL_INLINE_CLS} onClick={() => openEmployee360(emp.id)}>
                          360°
                        </ActionPill>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={activeScopeList.length}
          filteredTotal={tableRows.length}
          summaryMetrics={[
            { label: '高潜第一梯队', value: `${starPoolCount} 人`, tone: 'emerald' },
            { label: '晋升提名', value: `${promoteCount} 人`, tone: 'brand' },
          ]}
        />
      </DataTableCard>

      <Drawer
        open={editMoldOpen}
        onClose={() => !savingProfile && setEditMoldOpen(false)}
        title={`编辑${formatMoldName(activeMold.moldName)}`}
        badge={
          <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
            {activePortraitTrack}
          </span>
        }
        tone="brand"
        widthClass="max-w-2xl"
        allowFullscreen={!isMobile}
        bodyClassName={HR_DRAWER_BODY_CLS}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs text-slate-500 tabular-nums">
              模具五维均分{' '}
              {Math.round((mScores.d1 + mScores.d2 + mScores.d3 + mScores.d4 + mScores.d5) / 5)} 分 · 认证要求{' '}
              {mVendors.length} 家原厂
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button type="button" disabled={savingProfile} onClick={() => setEditMoldOpen(false)} className="oa-btn-ghost h-9 text-xs sm:h-8">
                取消
              </button>
              <button type="button" disabled={savingProfile} onClick={handleSaveMold} className="oa-btn-brand h-9 text-xs sm:h-8">
                {savingProfile ? '保存中…' : '保存画像'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <DrawerSection title="五维能力名称与标杆基准线" icon={<Sliders className="h-3.5 w-3.5" />}>
            <div className="grid grid-cols-1 items-center gap-5 md:grid-cols-12">
              <div className="md:col-span-6">
                <DualPortraitRadar
                  axes={mDimLabels.map((rawLabel, idx) => {
                    const k = `d${idx + 1}` as keyof CompetencyFiveScores;
                    return {
                      label: formatDimLabel(rawLabel || activeMold.dimensionLabels[idx]),
                      primary: mScores[k],
                      secondary: portraitRadarAxes[idx]?.secondary ?? 80,
                    };
                  })}
                  primaryLabel="新模具标准"
                  secondaryLabel="在岗均值"
                  height={204}
                />
              </div>
              <div className="space-y-3 md:col-span-6">
                {mDimLabels.map((rawLabel, idx) => {
                  const label = formatDimLabel(rawLabel || activeMold.dimensionLabels[idx]);
                  const key = `d${idx + 1}` as keyof CompetencyFiveScores;
                  const val = mScores[key];
                  const teamAvg = portraitRadarAxes[idx]?.secondary ?? 80;
                  const updateDimName = (nextName: string) =>
                    setMDimLabels((prev) => {
                      const next = [...prev] as [string, string, string, string, string];
                      next[idx] = nextName;
                      return next;
                    });
                  if (isMobile) {
                    return (
                      <div key={idx} className="space-y-1.5 border-b border-[#EDF2F7] pb-2.5 last:border-b-0 last:pb-0">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <input
                            value={rawLabel}
                            onChange={(e) => updateDimName(e.target.value)}
                            aria-label={`维度 ${idx + 1} 名称`}
                            className="oa-input h-7 min-w-0 flex-1 py-0 text-xs font-semibold text-slate-800"
                          />
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`降低${label}`}
                              disabled={val <= 65}
                              onClick={() =>
                                setMScores((prev) => ({ ...prev, [key]: Math.max(65, prev[key] - 1) }))
                              }
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D8E0EB] bg-white text-slate-600 transition active:bg-[#EEF3FF] disabled:opacity-40"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-11 text-center font-mono text-sm font-bold text-[#1D46B8] tabular-nums">
                              {val}分
                            </span>
                            <button
                              type="button"
                              aria-label={`提高${label}`}
                              disabled={val >= 98}
                              onClick={() =>
                                setMScores((prev) => ({ ...prev, [key]: Math.min(98, prev[key] + 1) }))
                              }
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D8E0EB] bg-white text-slate-600 transition active:bg-[#EEF3FF] disabled:opacity-40"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <BulletBar
                          value={val}
                          target={teamAvg}
                          color={val >= teamAvg ? '#2356D8' : '#0F8A5F'}
                          height={5}
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={idx} className="space-y-1">
                      <input
                        value={rawLabel}
                        onChange={(e) => updateDimName(e.target.value)}
                        aria-label={`维度 ${idx + 1} 名称`}
                        className="oa-input h-7 w-full py-0 text-xs font-semibold text-slate-800"
                        placeholder={`维度 ${idx + 1} 名称`}
                      />
                      <MetricSliderRow
                        label={`目标线（均 ${teamAvg}）`}
                        value={val}
                        min={65}
                        max={98}
                        benchmark={teamAvg}
                        onChange={(next) =>
                          setMScores((prev) => ({ ...prev, [key]: next }))
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </DrawerSection>

          <DrawerSection title="标杆原厂认证与必备资质要求" icon={<ShieldCheck className="h-3.5 w-3.5" />} tone="emerald">
            <div className="space-y-4">
              <VendorPickerGrid
                vendors={['华为', '深信服', 'IP-guard', '腾讯云', '阿里云', '安恒', '天融信', '长亭', '华三']}
                selected={mVendors}
                onChange={setMVendors}
                multiple
              />
              <div className="border-t border-[#EDF2F7] pt-3.5">
                <FormField label="必备认证与资质证书清单">
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {mRequiredCerts.length === 0 ? (
                        <span className="text-[11px] text-slate-400">暂无限定证书，可在下方添加</span>
                      ) : (
                        mRequiredCerts.map((cert) => (
                          <span
                            key={cert}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80"
                          >
                            <span className="min-w-0 break-all">{cert}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setMRequiredCerts((prev) => prev.filter((x) => x !== cert))
                              }
                              className="ml-0.5 rounded-full p-0.5 text-[#0F8A5F]/75 hover:bg-white hover:text-[#DC2626]"
                              aria-label={`移除 ${cert}`}
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        ))
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        aria-label="新增必备证书"
                        value={newCertText}
                        onChange={(e) => setNewCertText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            addCertificate();
                          }
                        }}
                        placeholder="输入证书名称"
                        className="oa-input flex-1"
                      />
                      <button
                        type="button"
                        disabled={!newCertText.trim()}
                        onClick={addCertificate}
                        className="oa-btn-subtle shrink-0 px-3 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        添加
                      </button>
                    </div>
                  </div>
                </FormField>
              </div>
            </div>
          </DrawerSection>

          <DrawerSection title="学历与行业经验" icon={<GraduationCap className="h-3.5 w-3.5" />} tone="indigo">
            <div className="space-y-3">
              <FormField label="学历与专业要求">
                <input aria-label="学历与专业要求" value={mEdu} onChange={(e) => setMEdu(e.target.value)} className="oa-input w-full" />
              </FormField>
              <FormField label="行业经验背景要求">
                <input aria-label="行业经验背景要求" value={mExp} onChange={(e) => setMExp(e.target.value)} className="oa-input w-full" />
              </FormField>
              <FormField label="招人与培养关键特征标签">
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {mTraits.map((trait) => (
                      <span
                        key={trait}
                        className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]"
                      >
                        <span className="min-w-0 break-all">{trait}</span>
                        <button
                          type="button"
                          onClick={() => setMTraits((prev) => prev.filter((x) => x !== trait))}
                          className="ml-0.5 rounded-full p-0.5 text-[#1D46B8]/70 hover:bg-white hover:text-[#DC2626]"
                          aria-label={`移除 ${trait}`}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      aria-label="新增岗位特征"
                      value={newTraitText}
                      onChange={(e) => setNewTraitText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          addTrait();
                        }
                      }}
                      placeholder="输入岗位特征"
                      className="oa-input flex-1"
                    />
                    <button
                      type="button"
                      disabled={!newTraitText.trim()}
                      onClick={addTrait}
                      className="oa-btn-subtle shrink-0 px-3 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      添加
                    </button>
                  </div>
                </div>
              </FormField>
            </div>
          </DrawerSection>
        </div>
      </Drawer>

      {minedProfile && minedProfile.track === activePortraitTrack && <Drawer
        open
        onClose={() => !savingProfile && setMinedProfile(null)}
        title={`高绩效标杆反推 · ${formatMoldName(activeMold.moldName)}`}
        subtitle={`${activePortraitTrack} · ${minedProfile.starNames.length} 位标杆员工`}
        tone="emerald"
        widthClass="max-w-2xl"
        allowFullscreen={!isMobile}
        bodyClassName={HR_DRAWER_BODY_CLS}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500 tabular-nums">
              更新 5 项维度基准
              {minedProfile.newVendorsToInclude.length > 0
                ? ` · 新增 ${minedProfile.newVendorsToInclude.length} 项原厂资质`
                : ' · 原厂资质已对齐'}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                disabled={savingProfile}
                onClick={() => setMinedProfile(null)}
                className="oa-btn-ghost h-9 text-xs sm:h-8"
              >
                关闭
              </button>
              <button
                type="button"
                disabled={savingProfile}
                onClick={async () => {
                  setSavingProfile(true);
                  const ok = await updatePortraitMold(activePortraitTrack, {
                    benchmarkScores: minedProfile.recommendedScores,
                    coreVendors: Array.from(
                      new Set([...activeMold.coreVendors, ...minedProfile.newVendorsToInclude])
                    ),
                  }).finally(() => setSavingProfile(false));
                  if (ok) setMinedProfile(null);
                }}
                className="oa-btn-brand h-9 text-xs sm:h-8"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                {savingProfile ? '保存中…' : '采纳并更新画像'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <LivePreviewStrip
            tone="emerald"
            icon={<Sparkles className="h-4 w-4" />}
            title={`标杆样本：${minedProfile.starNames.join('、')}（${minedProfile.starNames.length} 人）`}
            detail={minedProfile.insightSummary}
            right={
              <div className="flex -space-x-1.5">
                {minedProfile.starNames.slice(0, 3).map((nm) => (
                  <AvatarChip key={nm} name={nm} size="sm" />
                ))}
              </div>
            }
          />

          <DrawerSection
            title="标杆均值与当前基准"
            icon={<Compass className="h-3.5 w-3.5" />}
          >
            <DualPortraitRadar
              axes={minedProfile.dimensionDiffs.map((d) => ({
                label: formatDimLabel(d.label),
                primary: d.recommended,
                secondary: d.currentBench,
              }))}
              primaryLabel="反推建议基准"
              secondaryLabel="现行模具基准"
              height={208}
            />
            <div className="mt-3 divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
              {minedProfile.dimensionDiffs.map((d) => (
                <div key={d.label} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="w-24 shrink-0 font-semibold text-slate-800">
                    {formatDimLabel(d.label)}
                  </span>
                  <div className="hidden flex-1 sm:block">
                    <BulletBar
                      value={d.recommended}
                      target={d.currentBench}
                      color={d.delta >= 0 ? '#0F8A5F' : '#D97706'}
                      height={5}
                    />
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                    <span className="text-[11px] text-slate-400">现 {d.currentBench}</span>
                    <span className="text-[11px] text-slate-500">均 {d.starAvg}</span>
                    <span className="font-bold text-[#1D46B8]">荐 {d.recommended}</span>
                    <span
                      className={`w-10 rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-bold ${
                        d.delta > 0
                          ? 'bg-emerald-50 text-[#0F8A5F]'
                          : d.delta < 0
                          ? 'bg-amber-50 text-[#B45309]'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {d.delta > 0 ? `+${d.delta}` : d.delta}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </DrawerSection>

          <DrawerSection
            title="标杆群体高频原厂认证"
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            tone="emerald"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {minedProfile.topStarVendors.map((v) => (
                  <VendorLogo key={v} brand={v} size="xs" variant="pill" />
                ))}
              </div>
              {minedProfile.newVendorsToInclude.length > 0 ? (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                  建议新增：{minedProfile.newVendorsToInclude.join('、')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F8A5F]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  与现行模具厂家一致
                </span>
              )}
            </div>
          </DrawerSection>
        </div>
      </Drawer>}

      <EmployeeIdpDrawer
        employee={activeIdpEmp}
        onClose={() => setIdpEmpId(null)}
      />

      {canViewAllSalaries && (
        <TalentRoiAnalyticsDrawer
          open={roiOpen}
          onClose={() => setRoiOpen(false)}
        />
      )}

      <Employee360Drawer />
    </PageShell>
  );
};
