import { isRemoteApiMode } from '@/services/api/auth.api';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { InputNumber, Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  Building2,
  ChevronDown,
  Crown,
  Eye,
  Gem,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { useViewport } from '@/hooks/useViewport';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  areaFade,
  computeNicePercentAxis,
  createRichAxisTooltip,
  glowLineStyle,
  vGradient,
} from '@/components/common/EChart';
import { BulletBar, RingGauge, Sparkline } from '@/components/ui/DataVizKit';
import { IronTriangleBadge, MspBadge } from '@/components/common/VisualBadges';
import { Modal } from '@/components/common/Modal';
import { CustomerFormDrawer } from '@/components/forms/CustomerFormDrawer';
import { Customer360Drawer } from '@/components/crm/Customer360Drawer';
import {
  AvatarChip,
  FilterToolbar,
  FormattedMetricValue,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  TableEmptyState,
  TableFooter,
  type SortState,
  cycleSort,
  SortableTh,
} from '@/components/ui/TableKit';
import {
  customerApi,
  safeNumber,
  safePercent,
  type CustomerOpPeriod,
  businessMonth,
  customerPeriod,
  periodKey,
  listCustomerStaff,
  type CustomerStaff,
  type RemoteCustomerRecord,
} from '@/services/api/customer.api';
import type { CustomerRecord } from '@/types/oa';

const TIER_VISUAL_META: Record<
  CustomerRecord['tier'],
  { pillCls: string; barCls: string; color: string; Icon: React.FC<{ className?: string }> }
> = {
  明星客户: {
    pillCls: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
    barCls: 'bg-[#D97706]',
    color: OA_CHART_COLORS.amber,
    Icon: Crown,
  },
  金牛客户: {
    pillCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    barCls: 'bg-[#2356D8]',
    color: OA_CHART_COLORS.cobalt,
    Icon: Gem,
  },
  潜力客户: {
    pillCls: 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80',
    barCls: 'bg-[#0E7490]',
    color: OA_CHART_COLORS.emerald,
    Icon: Sprout,
  },
  常规客户: {
    pillCls: 'bg-[#F1F5F9] text-slate-600 ring-slate-200/90',
    barCls: 'bg-slate-400',
    color: OA_CHART_COLORS.slateLight,
    Icon: Building2,
  },
};

const ADMISSION_OPTIONS = [
  { value: '金额阈值准入（年度产值/目标达标）', label: '金额阈值准入（年度产值/目标达标）' },
  { value: '战略标杆客户特批（经板块审核）', label: '战略标杆客户特批（经板块审核）' },
  { value: '高潜复购客户重点渗透', label: '高潜复购客户重点渗透' },
];

export const CustomerOperationPage: React.FC = () => {
  const { user } = useOAStore();
  return <CustomerOperations key={user?.id} />;
};

function CustomerOperations() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isMobile, width } = useViewport();
  const {
    user,
    visibleCustomers,
    methodologyConfig,
    promoteCustomersToIronTriangle,
    hasPermission,
    isFeatureEnabled,
    pushToast,
  } = useOAStore();

  const tierDisplay = (t: CustomerRecord['tier']) => methodologyConfig.tierLabels?.[t] || t;
  const amountPermission = hasPermission('field:unmaskAmount');

  const [period, setPeriod] = useState<CustomerOpPeriod>('year');
  const [chartMode, setChartMode] = useState<'trend' | 'dist'>(amountPermission ? 'trend' : 'dist');
  const [activeTier, setActiveTier] = useState<string>('全部');
  const [keyword, setKeyword] = useState(() => searchParams.get('q') || '');

  // 部门 + 销售个人同频对焦选择器
  const [selectedDept, setSelectedDept] = useState<string>('全公司');
  const [selectedOwner, setSelectedOwner] = useState<string>('全部人员');
  const [mobileScopeOpen, setMobileScopeOpen] = useState(false);
  const [mobileBoardOpen, setMobileBoardOpen] = useState(false);
  const [mobileBoardTab, setMobileBoardTab] = useState<'tier' | 'trend' | 'ka'>('tier');

  const [createOpen, setCreateOpen] = useState(false);
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [remoteCustomers, setRemoteCustomers] = useState<RemoteCustomerRecord[]>([]);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promotePreSales, setPromotePreSales] = useState('');
  const [promoteAfterSales, setPromoteAfterSales] = useState('');
  const [promoteTargetWan, setPromoteTargetWan] = useState<number | null>(null);
  const [promoteNote, setPromoteNote] = useState(ADMISSION_OPTIONS[0].value);
  const [promoteSubmitting, setPromoteSubmitting] = useState(false);

  // 4 列组切换（支持单独对焦某一列组，或切换「全景宽表」同时浏览全部 4 列组）
  const [tableLens, setTableLens] = useState<'overview' | 'revenue' | 'target' | 'plan' | 'wide'>(
    'overview'
  );

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setKeyword(q);
  }, [searchParams]);

  // remote 模式下真实消费 GET /api/v1/customers 返回的权限内 DB 客户（含真实 crm:002082 等 ID）
  useEffect(() => {
    const controller = new AbortController();
    void customerApi
      .listScopedCustomers(
        { period: 'all' },
        {
          fallbackCustomers: visibleCustomers,
          signal: controller.signal,
        }
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteCustomers(res.data.items);
        } else {
          setRemoteCustomers([]);
          if (isRemoteApiMode()) pushToast('客户数据加载失败', 'warning');
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [user?.id, reloadSeq]);

  const effectiveVisibleCustomers: RemoteCustomerRecord[] = isRemoteApiMode() ? remoteCustomers : visibleCustomers;
  const canUnmaskAmount = amountPermission && (!isRemoteApiMode() || effectiveVisibleCustomers.every(c => !!c.performance));
  const month = effectiveVisibleCustomers[0]?.performance?.month ?? businessMonth();
  const year = Number(month.slice(0, 4));
  const key = periodKey(month, period);
  const periodLabel = period === 'quarter' ? key.slice(5) : period === 'month' ? Number(month.slice(5)) + '月' : String(year);
  const empDeptMap = useMemo(() => new Map(effectiveVisibleCustomers.map(c =>
    [c.ownerId || c.salesOwner, c.salesDept || '']
  )), [effectiveVisibleCustomers]);
  const getCustomerDept = (c: RemoteCustomerRecord) => c.salesDept || '';
  const ownerKey = (c: RemoteCustomerRecord) => c.ownerId || c.salesOwner;
  const selectedPerson = effectiveVisibleCustomers.find(c => ownerKey(c) === selectedOwner);
  const mine = effectiveVisibleCustomers.find(c => c.ownerId ? c.ownerId === user?.id : c.salesOwner === user?.name);

  const deptSelectOptions = useMemo(() => {
    const counts = new Map<string, number>();
    effectiveVisibleCustomers.forEach((c) => {
      const d = getCustomerDept(c);
      if (d) counts.set(d, (counts.get(d) || 0) + 1);
    });
    return [
      { value: '全公司', label: '全公司', count: effectiveVisibleCustomers.length },
      ...Array.from(counts.entries()).map(([dept, count]) => ({
        value: dept,
        label: dept.replace(/（.*?）/, ''),
        count,
      })),
    ];
  }, [effectiveVisibleCustomers, empDeptMap]);

  const ownerSelectOptions = useMemo(() => {
    const counts = new Map<string, number>();
    effectiveVisibleCustomers.forEach((c) => {
      if (selectedDept !== '全公司' && getCustomerDept(c) !== selectedDept) return;
      counts.set(ownerKey(c), (counts.get(ownerKey(c)) || 0) + 1);
    });
    const total = Array.from(counts.values()).reduce((s, n) => s + n, 0);
    return [
      { value: '全部人员', label: '全部人员', count: total },
      ...Array.from(counts.entries()).map(([owner, count]) => ({
        value: owner,
        label: effectiveVisibleCustomers.find(c => ownerKey(c) === owner)?.salesOwner || owner,
        count,
      })),
    ];
  }, [effectiveVisibleCustomers, selectedDept, empDeptMap]);

  // 经部门 + 个人对焦后的客户与项目集（同步驱动顶部 3 张目标看板 + 下方 4 列组宽表）
  const scopedCustomers = useMemo(
    () =>
      effectiveVisibleCustomers.filter((c) => {
        if (selectedDept !== '全公司' && getCustomerDept(c) !== selectedDept) return false;
        if (selectedOwner !== '全部人员' && ownerKey(c) !== selectedOwner) return false;
        return true;
      }),
    [effectiveVisibleCustomers, selectedDept, selectedOwner, empDeptMap]
  );

  const isScopedView = selectedDept !== '全公司' || selectedOwner !== '全部人员';

  // 视角切换时自动清理已不在当前视角的勾选
  useEffect(() => {
    const scopedIdSet = new Set(scopedCustomers.map((c) => c.id));
    setSelectedIds((prev) => prev.filter((id) => scopedIdSet.has(id)));
  }, [scopedCustomers]);

  function totals(customers: RemoteCustomerRecord[], periodKey: string) {
    let actualWan = 0, pipelineWan = 0, targetWan = 0;
    for (const customer of customers) {
      const v = customerPeriod(customer, periodKey);
      actualWan += v.actual;
      pipelineWan += v.pipeline;
      targetWan += v.target;
    }
    return {
      actualWan, targetWan,
      perfPct: safePercent(actualWan, targetWan),
      oppPct: safePercent(actualWan + pipelineWan, targetWan),
    };
  }

  const tierStats = useMemo(() => {
    const tiers: CustomerRecord['tier'][] = ['明星客户', '金牛客户', '潜力客户', '常规客户'];
    return tiers.map((tier) => {
      const list = scopedCustomers.filter((c) => c.tier === tier);
      return {
        tier,
        displayName: tierDisplay(tier),
        count: list.length,
        ...totals(list, key),
        bar: TIER_VISUAL_META[tier].barCls,
        color: TIER_VISUAL_META[tier].color,
      };
    });
  }, [scopedCustomers, key, methodologyConfig.tierLabels]);

  const tierOverviewTotal = useMemo(() => totals(scopedCustomers, key), [scopedCustomers, key]);

  const chartOption: EChartsOption = useMemo(() => {
    const trendPeriod = period === 'month' ? 'month' : 'quarter';
    const qLabels = Array.from({ length: 6 }, (_, i) => periodKey(month, trendPeriod, 5 - i));
    const compactLabels = qLabels.map((lbl) =>
      width < 1280 ? lbl.replace(/^20(\d{2})-/, '$1') : lbl
    );
    const points = qLabels.map(k => totals(scopedCustomers, k));
    const barAmounts = points.map(v => Number(v.actualWan.toFixed(4)));
    const perfData = points.map(v => v.targetWan > 0 ? v.perfPct : null);
    const oppData = points.map(v => v.targetWan > 0 ? v.oppPct : null);
    const { max: yAxisPctMax, interval: yAxisPctInterval } = computeNicePercentAxis(
      Math.max(100, ...points.map(v => Math.max(v.oppPct, v.perfPct))),
      125
    );

    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v, name) =>
          name.includes('产值') ? (canUnmaskAmount ? `¥${v}万` : '***') : `${v}%`,
      }),
      legend: {
        type: 'scroll',
        bottom: 0,
        itemGap: isMobile ? 10 : 14,
        textStyle: { fontSize: isMobile ? 10.5 : 11, color: OA_CHART_COLORS.muted },
      },
      grid: { left: 6, right: 8, top: 18, bottom: 28, containLabel: true },
      xAxis: {
        type: 'category',
        data: compactLabels,
        axisLine: { show: false },
        axisLabel: {
          fontSize: width < 1280 ? 10 : 10.5,
          color: '#64748B',
          interval: 0,
        },
      },
      yAxis: [
        {
          type: 'value',
          axisLabel: {
            formatter: (v: number) => (canUnmaskAmount ? `${v}万` : '***'),
            color: OA_CHART_COLORS.muted,
            fontSize: isMobile ? 9.5 : 10.5,
          },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          min: 0,
          max: yAxisPctMax,
          interval: yAxisPctInterval,
          axisLabel: { formatter: '{value}%', color: OA_CHART_COLORS.muted, fontSize: isMobile ? 9.5 : 10.5 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: trendPeriod === 'month' ? '月产值(万)' : '季度产值(万)',
          type: 'bar',
          barMaxWidth: isMobile ? 14 : 20,
          data: barAmounts,
          itemStyle: { color: vGradient('#BFDBFE', '#93C5FD'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '业绩达成率',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: isMobile ? 5 : 6,
          data: perfData,
          lineStyle: glowLineStyle(OA_CHART_COLORS.cobalt, 2.4),
          itemStyle: { color: OA_CHART_COLORS.cobalt, borderColor: '#FFFFFF', borderWidth: 1.5, shadowBlur: 6, shadowColor: 'rgba(35,86,216,0.4)' },
          areaStyle: { color: areaFade('35, 86, 216', 0.13, 0.01) },
          emphasis: { focus: 'series' },
          blur: { lineStyle: { opacity: 0.25 } },
        },
        {
          name: '商机覆盖率',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: isMobile ? 5 : 6,
          data: oppData,
          lineStyle: glowLineStyle(OA_CHART_COLORS.emerald, 2.4),
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 1.5, shadowBlur: 6, shadowColor: 'rgba(15,138,95,0.4)' },
          emphasis: { focus: 'series' },
          blur: { lineStyle: { opacity: 0.25 } },
        },
      ],
    };
  }, [period, month, scopedCustomers, canUnmaskAmount, isMobile, width]);

  const tierDonutData = useMemo(
    () =>
      tierStats.map((t) => ({
        value: t.count,
        name: t.displayName,
        color: t.color,
      })),
    [tierStats]
  );

  // 客户目标达成 4 档分布（严控零除零、零 NaN）
  const goalCompletionData = useMemo(() => {
    let over100 = 0;
    let mid80 = 0;
    let under80 = 0;
    let unset = 0;
    scopedCustomers.forEach((c) => {
      const { target, actual } = customerPeriod(c, key);
      if (target <= 0) {
        unset += 1;
        return;
      }

      const pct = safePercent(actual, target, { decimals: 1 });
      if (pct >= 100) over100 += 1;
      else if (pct >= 80) mid80 += 1;
      else under80 += 1;
    });
    return {
      over100,
      items: [
        { value: over100, name: '≥100%', color: OA_CHART_COLORS.emerald },
        { value: mid80, name: '80-100%', color: OA_CHART_COLORS.cobalt },
        { value: under80, name: '<80%', color: OA_CHART_COLORS.amber },
        { value: unset, name: '未定标', color: OA_CHART_COLORS.slateLight },
      ],
    };
  }, [scopedCustomers, key]);

  const ironTriangleCount = useMemo(
    () => scopedCustomers.filter((c) => c.isIronTriangle).length,
    [scopedCustomers]
  );
  const ironTrianglePct = safePercent(ironTriangleCount, scopedCustomers.length);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const base = scopedCustomers.filter((c) => {
      if (activeTier !== '全部' && c.tier !== activeTier) return false;
      if (
        kw &&
        !c.name.toLowerCase().includes(kw) &&
        !(c.shortName || '').toLowerCase().includes(kw) &&
        !c.salesOwner.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
    if (!sortState) return base;
    const { key, dir } = sortState;
    return [...base].sort((a, b) => {
      const av = a[key as keyof CustomerRecord];
      const bv = b[key as keyof CustomerRecord];
      if (typeof av === 'number' || typeof bv === 'number') {
        return dir === 'asc'
          ? safeNumber(av, 0) - safeNumber(bv, 0)
          : safeNumber(bv, 0) - safeNumber(av, 0);
      }
      return dir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN')
        : String(bv ?? '').localeCompare(String(av ?? ''), 'zh-CN');
    });
  }, [scopedCustomers, activeTier, keyword, sortState]);

  const filteredOutput = totals(filtered, tableLens === 'revenue' || tableLens === 'wide' ? String(year) : key).actualWan;

  const activeCustomer = useMemo(
    () => effectiveVisibleCustomers.find((c) => c.id === activeCustomerId) || null,
    [effectiveVisibleCustomers, activeCustomerId]
  );

  const [staff, setStaff] = useState<CustomerStaff[]>([]);
  useEffect(() => {
    if (!isRemoteApiMode() || !promoteOpen) return;
    const controller = new AbortController();
    listCustomerStaff(controller.signal).then(setStaff).catch(() => {
      if (!controller.signal.aborted) pushToast('人员名单加载失败', 'warning');
    });
    return () => controller.abort();
  }, [promoteOpen]);
  const teamOptions = (isRemoteApiMode() ? staff : ORG_EMPLOYEES).map(e => ({ value: e.name, label: e.name + ' · ' + e.dept }));
  const preSalesOptions = teamOptions;
  const afterSalesOptions = teamOptions;

  const handleBatchPromoteIronTriangle = () => {
    if (selectedIds.length === 0) {
      pushToast('请先在下方列表勾选要转入铁三角的客户', 'warning');
      return;
    }
    const firstSelected = scopedCustomers.find((c) => selectedIds.includes(c.id));
    setPromotePreSales(firstSelected?.preSalesOwner || '');
    setPromoteAfterSales(firstSelected?.afterSalesOwner || '');
    setPromoteTargetWan(null);
    setPromoteOpen(true);
  };

  const confirmPromoteIronTriangle = async () => {
    if (!promotePreSales.trim() || !promoteAfterSales.trim()) {
      pushToast('请选择售前与交付负责人', 'warning');
      return;
    }
    const targetWan =
      promoteTargetWan !== null && Number.isFinite(promoteTargetWan) && promoteTargetWan > 0
        ? promoteTargetWan
        : undefined;
    setPromoteSubmitting(true);
    try {
      const results = await Promise.all(
        selectedIds.map((id) =>
          customerApi.promoteToIronTriangle(id, {
            preSalesOwner: promotePreSales.trim(),
            afterSalesOwner: promoteAfterSales.trim(),
            annualTargetWan: targetWan,
            admissionNote: promoteNote,
          })
        )
      );
      const failed = results.find((item) => item.source === 'fallback');
      if (failed) {
        setSelectedIds(selectedIds.filter((_, i) => results[i].source === 'fallback'));
        setReloadSeq((n) => n + 1);
        pushToast(failed.fallbackReason || '部分客户未保存', 'warning');
        return;
      }
      if (isRemoteApiMode()) pushToast('已保存铁三角团队', 'success');
      else promoteCustomersToIronTriangle(selectedIds, {
        preSalesOwner: promotePreSales.trim(),
        afterSalesOwner: promoteAfterSales.trim(),
        annualTargetWan: targetWan,
        admissionNote: promoteNote,
      });
      setSelectedIds([]);
      setPromoteOpen(false);
      setReloadSeq((n) => n + 1);
    } finally {
      setPromoteSubmitting(false);
    }
  };

  const renderTierPill = (tier: CustomerRecord['tier']) => {
    const meta = TIER_VISUAL_META[tier];
    const Icon = meta.Icon;
    return (
      <span
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium leading-tight ring-1 ring-inset ${meta.pillCls}`}
      >
        <Icon className="h-3 w-3 shrink-0" />
        <span>{tierDisplay(tier)}</span>
      </span>
    );
  };

  const activeTierDisplay =
    activeTier === '全部' ? '全部' : tierDisplay(activeTier as CustomerRecord['tier']);
  const totalScopedProjects = scopedCustomers.reduce((n, c) => n + (c.projectCount || 0), 0);
  const scopeLabelText =
    selectedOwner !== '全部人员'
      ? `${selectedPerson?.salesOwner || selectedOwner}（${(empDeptMap.get(selectedOwner) || '销售团队').replace(/（.*?）/, '')}）`
      : selectedDept.replace(/（.*?）/, '');
  const scopeFilterCount =
    (selectedDept !== '全公司' ? 1 : 0) + (selectedOwner !== '全部人员' ? 1 : 0);

  const tierBoardCard = (
    <SurfaceCard
      title="分层目标达成"
      icon={<Sparkles className="h-3.5 w-3.5" />}
      tone="brand"
      extra={
        <div className="ax-segmented !p-[2.5px] text-[11px]">
          {(['year', 'quarter', 'month'] as const).map((p) => {
            const active = period === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`relative rounded-[6px] px-2 py-0.5 font-medium transition-colors ${
                  active ? 'font-semibold text-[#1D46B8]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="crm-op-period-pill"
                    transition={{ type: 'spring', stiffness: 540, damping: 38 }}
                    className="absolute inset-0 rounded-[6px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#FAFBFD] shadow-[0_1px_2.5px_rgba(15,23,42,0.08),inset_0_1px_0_#FFFFFF]"
                  />
                )}
                <span className="relative z-10">
                  {p === 'year'
                    ? '全年'
                    : p === 'quarter'
                    ? periodKey(month, p).slice(5)
                    : Number(month.slice(5)) + '月'}
                </span>
              </button>
            );
          })}
        </div>
      }
      className="flex flex-col xl:col-span-4"
    >
      <div className="flex h-full flex-col justify-between">
        <div className="space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-end gap-3 px-1 text-[10.5px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-2.5 rounded-full bg-[#2356D8]" />
              业绩达成
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-2.5 rounded-full bg-[#0F8A5F]" />
              商机覆盖
            </span>
          </div>
          {tierStats.map((t) => {
            const selected = activeTier === t.tier;
            const TierIcon = TIER_VISUAL_META[t.tier].Icon;
            return (
              <div
                key={t.tier}
                onClick={() => setActiveTier(selected ? '全部' : t.tier)}
                className={`cursor-pointer rounded-lg px-2 py-1 transition sm:px-2.5 sm:py-1.5 ${
                  selected
                    ? 'bg-[#EEF3FF]/75 ring-1 ring-inset ring-[#C7D8FE]'
                    : 'hover:bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-slate-800">
                    <TierIcon className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                    <span className="truncate">{t.displayName}</span>
                    <span className="shrink-0 font-normal tabular-nums text-slate-400">
                      ({t.count}家)
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold tabular-nums">
                    <span className="text-[#2356D8]">
                      业绩 {t.targetWan > 0 ? t.perfPct + '%' : '—'}
                    </span>
                    <span className="mx-1 text-slate-300">·</span>
                    <span className="text-[#0F8A5F]">
                      商机 {t.targetWan > 0 ? t.oppPct + '%' : '—'}
                    </span>
                  </span>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEF5]">
                    <div
                      className="h-full rounded-full bg-[#2356D8] transition-all duration-300"
                      style={{ width: `${Math.min(100, t.perfPct)}%` }}
                    />
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEF5]">
                    <div
                      className="h-full rounded-full bg-[#0F8A5F] transition-all duration-300"
                      style={{ width: `${Math.min(100, t.oppPct)}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 grid grid-cols-3 divide-x divide-[#E8EEF5] border-t border-[#E8EEF5] pt-3 text-center">
          <div className="min-w-0 px-1">
            <div className="text-[10.5px] font-medium text-slate-400">周期目标</div>
            <div className="mt-1 inline-flex items-baseline text-[13px] font-semibold leading-none tabular-nums text-slate-900 sm:text-[13.5px]">
              {canUnmaskAmount ? (
                tierOverviewTotal.targetWan > 0 ? (
                  <>
                    <FormattedMetricValue
                      value={`¥${tierOverviewTotal.targetWan.toLocaleString('zh-CN')}`}
                    />
                    <span className="ml-0.5 text-[10.5px] font-medium text-slate-400">万</span>
                  </>
                ) : (
                  <span className="text-xs font-medium text-slate-400">未定标</span>
                )
              ) : (
                '***'
              )}
            </div>
          </div>
          <div className="min-w-0 px-1">
            <div className="text-[10.5px] font-medium text-slate-400">周期实绩</div>
            <div className="mt-1 inline-flex items-baseline text-[13px] font-semibold leading-none tabular-nums text-[#1D46B8] sm:text-[13.5px]">
              {canUnmaskAmount ? (
                <>
                  <FormattedMetricValue
                    value={`¥${tierOverviewTotal.actualWan.toLocaleString('zh-CN')}`}
                  />
                  <span className="ml-0.5 text-[10.5px] font-medium text-slate-400">万</span>
                </>
              ) : (
                '***'
              )}
            </div>
          </div>
          <div className="min-w-0 px-1">
            <div className="text-[10.5px] font-medium text-slate-400">综合达成</div>
            <div className="mt-1 inline-flex items-baseline text-[13px] font-semibold leading-none tabular-nums text-[#0F8A5F] sm:text-[13.5px]">
              {tierOverviewTotal.targetWan > 0 ? (
                <FormattedMetricValue value={`${tierOverviewTotal.perfPct}%`} />
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </SurfaceCard>
  );

  const trendBoardCard = (
    <SurfaceCard
      title="目标推进"
      icon={<TrendingUp className="h-3.5 w-3.5" />}
      tone="emerald"
      extra={
        <div className="ax-segmented !p-[2.5px] text-[11px]">
          {(
            [
              { id: 'trend' as const, label: '趋势', disabled: !canUnmaskAmount },
              { id: 'dist' as const, label: '分布', disabled: false },
            ] as const
          ).map((opt) => {
            const active = chartMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={opt.disabled}
                onClick={() => setChartMode(opt.id)}
                className={`relative rounded-[6px] px-2 py-0.5 font-medium transition-colors disabled:opacity-45 ${
                  active ? 'font-semibold text-[#1D46B8]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="crm-op-chart-mode-pill"
                    transition={{ type: 'spring', stiffness: 540, damping: 38 }}
                    className="absolute inset-0 rounded-[6px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#FAFBFD] shadow-[0_1px_2.5px_rgba(15,23,42,0.08),inset_0_1px_0_#FFFFFF]"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>
      }
      className="xl:col-span-5"
    >
      <AnimatePresence mode="wait">
        {canUnmaskAmount && chartMode === 'trend' ? (
          <motion.div
            key={`crm-trend-${period}`}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <EChart option={chartOption} height={isMobile ? 194 : 206} dotGrid />
          </motion.div>
        ) : (
          <motion.div
            key={`crm-dist-${period}`}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-[194px] items-center justify-center py-2 sm:min-h-[206px]"
          >
            <DonutBreakdown
              data={tierDonutData}
              centerValue={scopedCustomers.length}
              centerLabel={isScopedView ? '当前视角' : '可见客户'}
              unit="家"
              layout="auto"
              ringSize={isMobile ? 116 : 136}
              activeName={activeTierDisplay}
              onSelect={(displayName) => {
                const matched = tierStats.find((item) => item.displayName === displayName);
                const nextKey = matched?.tier || displayName;
                setActiveTier((prev) => (prev === nextKey ? '全部' : nextKey));
              }}
              className="w-full justify-center"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </SurfaceCard>
  );

  const kaBoardCard = (
    <SurfaceCard
      title="KA 覆盖与达成分布"
      icon={<Building2 className="h-3.5 w-3.5" />}
      tone="amber"
      className="md:col-span-2 xl:col-span-3"
    >
      <div className="flex flex-col items-center gap-3 md:flex-row md:items-center md:justify-evenly md:gap-6 xl:flex-col xl:gap-2.5">
        <div className="flex w-full items-center justify-center gap-4 border-b border-[#EDF2F7] pb-2.5 md:w-auto md:border-b-0 md:border-r md:pb-0 md:pr-6 xl:w-full xl:border-b xl:border-r-0 xl:pb-2.5 xl:pr-0">
          <RingGauge
            value={ironTrianglePct}
            size={54}
            strokeWidth={5.5}
            color="#2356D8"
            subLabel="KA池"
          />
          <div className="text-left text-[11px]">
            <div className="font-semibold tabular-nums text-slate-800">
              铁三角 {ironTriangleCount} 家
            </div>
            <div className="tabular-nums text-slate-400">
              占当前 {scopedCustomers.length} 家
            </div>
          </div>
        </div>
        {canUnmaskAmount && (
          <DonutBreakdown
            data={goalCompletionData.items}
            centerValue={`${goalCompletionData.over100}家`}
            centerLabel="已达标"
            unit="家"
            layout="auto"
            ringSize={96}
            showDotGrid={false}
          />
        )}
      </div>
    </SurfaceCard>
  );

  return (
    <PageShell>
      {/* 部门 + 销售个人同频对焦工具条（手机端精简摘要行 + 可折叠视角筛选，平板/桌面端保持单行全览） */}
      <FilterToolbar className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between xl:flex-nowrap">
        {/* 手机端精简视角条 */}
        <div className="flex items-center justify-between gap-2 md:hidden">
          <div className="flex min-w-0 items-center gap-1.5 text-xs">
            <Users className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
            <span className="truncate font-semibold text-slate-800">{scopeLabelText}</span>
            <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
              · {scopedCustomers.length}家
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {mine && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDept(getCustomerDept(mine) || '全公司');
                  setSelectedOwner(ownerKey(mine));
                }}
                className={`h-8 shrink-0 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-medium transition ${
                  selectedOwner === ownerKey(mine)
                    ? 'bg-[#2356D8] text-white shadow-sm'
                    : 'border border-[#DCE3EE] bg-white text-slate-600'
                }`}
              >
                只看我的
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileScopeOpen((v) => !v)}
              aria-label="切换部门与人员视角"
              className={`relative inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium transition ${
                mobileScopeOpen || isScopedView
                  ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                  : 'border-[#DCE3EE] bg-white text-slate-600'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>视角</span>
              {scopeFilterCount > 0 && (
                <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2356D8] px-1 text-[9.5px] font-bold tabular-nums text-white">
                  {scopeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {mobileScopeOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden md:hidden"
            >
              <div className="space-y-2 border-t border-[#EDF2F7] pt-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    size="small"
                    showSearch
                    optionFilterProp="label"
                    aria-label="选择部门"
                    value={selectedDept}
                    onChange={(val) => {
                      setSelectedDept(val || '全公司');
                      setSelectedOwner('全部人员');
                    }}
                    className="w-full"
                    style={{ height: 34 }}
                    options={deptSelectOptions}
                    optionRender={(opt) => (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate">{opt.data.label}</span>
                        <span className="tabular-nums text-[11px] text-slate-400">{opt.data.count}家</span>
                      </div>
                    )}
                  />
                  <Select
                    size="small"
                    showSearch
                    optionFilterProp="label"
                    aria-label="选择销售负责人"
                    value={selectedOwner}
                    onChange={(val) => setSelectedOwner(val || '全部人员')}
                    className="w-full"
                    style={{ height: 34 }}
                    options={ownerSelectOptions}
                    optionRender={(opt) => (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        {opt.data.value === '全部人员' ? (
                          <span>全部人员</span>
                        ) : (
                          <AvatarChip name={opt.data.label} showName size="sm" />
                        )}
                        <span className="tabular-nums text-[11px] text-slate-400">{opt.data.count}家</span>
                      </div>
                    )}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const params = new URLSearchParams();
                      if (selectedDept !== '全公司') params.set('dept', selectedDept);
                      if (selectedOwner !== '全部人员')
                        params.set('owner', selectedPerson?.salesOwner || selectedOwner);
                      const qs = params.toString();
                      navigate(`/application/sales/projectManage${qs ? `?${qs}` : ''}`);
                    }}
                    className="inline-flex items-center gap-0.5 font-semibold tabular-nums text-[#2356D8]"
                  >
                    <span>查看 {totalScopedProjects} 个在跟项目</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  {isScopedView && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDept('全公司');
                        setSelectedOwner('全部人员');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11.5px] font-semibold text-[#1D46B8]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      重置全公司
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 平板与桌面端视角条 */}
        <div className="hidden min-w-0 flex-wrap items-center gap-2 md:flex xl:flex-nowrap">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Users className="h-3.5 w-3.5 text-[#2356D8]" />
            视角
          </span>

          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            aria-label="选择部门"
            value={selectedDept}
            onChange={(val) => {
              setSelectedDept(val || '全公司');
              setSelectedOwner('全部人员');
            }}
            className="w-36 shrink-0"
            options={deptSelectOptions}
            optionRender={(opt) => (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate">{opt.data.label}</span>
                <span className="tabular-nums text-[11px] text-slate-400">{opt.data.count}家</span>
              </div>
            )}
          />

          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            aria-label="选择销售负责人"
            value={selectedOwner}
            onChange={(val) => setSelectedOwner(val || '全部人员')}
            className="w-32 shrink-0"
            options={ownerSelectOptions}
            optionRender={(opt) => (
              <div className="flex items-center justify-between gap-2 text-xs">
                {opt.data.value === '全部人员' ? (
                  <span>全部人员</span>
                ) : (
                  <AvatarChip name={opt.data.label} showName size="sm" />
                )}
                <span className="tabular-nums text-[11px] text-slate-400">{opt.data.count}家</span>
              </div>
            )}
          />

          {mine && (
            <button
              type="button"
              onClick={() => {
                setSelectedDept(getCustomerDept(mine) || '全公司');
                setSelectedOwner(ownerKey(mine));
              }}
              className={`h-[30px] shrink-0 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition ${
                selectedOwner === ownerKey(mine)
                  ? 'bg-[#2356D8] text-white shadow-sm'
                  : 'border border-[#DCE3EE] bg-white text-slate-600 hover:border-[#2356D8] hover:text-[#1D46B8]'
              }`}
            >
              只看我的
            </button>
          )}

          {isScopedView && (
            <button
              type="button"
              onClick={() => {
                setSelectedDept('全公司');
                setSelectedOwner('全部人员');
              }}
              className="inline-flex h-[30px] shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8] hover:bg-[#E1EAFF]"
            >
              <RotateCcw className="h-3 w-3" />
              全公司
            </button>
          )}
        </div>

        <div className="hidden shrink-0 items-center gap-2 text-xs md:flex">
          <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#F8FAFC] px-3 py-1 text-[11.5px] font-medium text-slate-600 ring-1 ring-inset ring-[#E2E8F0]">
            <span>{scopeLabelText}</span>
            <span className="text-slate-300">·</span>
            <strong className="tabular-nums text-slate-900">{scopedCustomers.length} 家客户</strong>
            <span className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => {
                const params = new URLSearchParams();
                if (selectedDept !== '全公司') params.set('dept', selectedDept);
                if (selectedOwner !== '全部人员') params.set('owner', selectedPerson?.salesOwner || selectedOwner);
                const qs = params.toString();
                navigate(`/application/sales/projectManage${qs ? `?${qs}` : ''}`);
              }}
              className="inline-flex items-center gap-0.5 font-bold tabular-nums text-[#2356D8] hover:underline"
            >
              <span>{totalScopedProjects} 个在跟项目</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 顶部三联目标与分层看板：手机端默认紧凑摘要条让首屏直出客户卡片，点开可切三签看板；平板双栏，桌面三栏全展 */}
      {isMobile ? (
        <div className="px-3 pt-2.5">
          <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              onClick={() => setMobileBoardOpen((v) => !v)}
              aria-expanded={mobileBoardOpen}
              className="flex min-h-[40px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition active:bg-[#F8FAFC]"
            >
              <div className="flex min-w-0 items-center gap-2 tabular-nums">
                <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-slate-800">
                  <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>分层与目标</span>
                </span>
                <span className="h-3 w-px shrink-0 bg-[#E2E8F0]" />
                <span className="truncate text-[11.5px] text-slate-500">
                  明星 <strong className="font-semibold text-[#B45309]">{tierStats.find((t) => t.tier === '明星客户')?.count ?? 0}</strong>
                  {' · '}金牛 <strong className="font-semibold text-[#1D46B8]">{tierStats.find((t) => t.tier === '金牛客户')?.count ?? 0}</strong>
                  {' · '}项目 <strong className="font-semibold text-slate-800">{totalScopedProjects}</strong>
                </span>
              </div>
              <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#2356D8]">
                <span>{mobileBoardOpen ? '收起' : '概览'}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    mobileBoardOpen ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>
            <AnimatePresence initial={false}>
              {mobileBoardOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden border-t border-[#EDF2F7] bg-[#F7F9FC] p-2.5"
                >
                  <div className="space-y-2.5">
                    <SegmentedTabs
                      layoutId="cus-op-mobile-board"
                      value={mobileBoardTab}
                      onChange={(v) => setMobileBoardTab(v as typeof mobileBoardTab)}
                      className="w-full justify-between !flex-nowrap [&>button]:flex-1"
                      options={[
                        { value: 'tier', label: '分层达成' },
                        { value: 'trend', label: '目标推进' },
                        { value: 'ka', label: 'KA 覆盖' },
                      ]}
                    />
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={mobileBoardTab}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      >
                        {mobileBoardTab === 'tier' && tierBoardCard}
                        {mobileBoardTab === 'trend' && trendBoardCard}
                        {mobileBoardTab === 'ka' && kaBoardCard}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 px-4 pt-3.5 md:grid-cols-2 lg:px-6 lg:pt-4 xl:grid-cols-12 xl:gap-4">
          {tierBoardCard}
          {trendBoardCard}
          {kaBoardCard}
        </div>
      )}

      {/* 分层 Tab + 4 列组切换 + 搜索与操作 */}
      <FilterToolbar className="mt-3 flex flex-col gap-2 md:mt-4 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-1.5 xl:flex-nowrap">
        {/* 手机端第一行：搜索 + 新增客户 */}
        <div className="flex items-center gap-1.5 md:hidden">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜客户 / 负责人"
            widthClass="w-full"
            className="min-w-0 flex-1 [&_input]:!h-9"
          />
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="oa-btn-brand h-9 shrink-0 px-3 text-xs whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            新增
          </button>
        </div>

        {/* 手机端第二行：分层 Tab 横滑 */}
        <div className="-mx-1 flex overflow-x-auto px-1 no-scrollbar md:hidden">
          <SegmentedTabs
            layoutId="customer-op-tier-m"
            value={activeTier}
            onChange={setActiveTier}
            className="!flex-nowrap shrink-0 [&>button]:!px-2.5"
            options={[
              { value: '全部', label: '全部', count: scopedCustomers.length },
              ...tierStats.map((t) => ({
                value: t.tier,
                label: t.displayName.replace(/客户$/, ''),
                count: t.count,
              })),
            ]}
          />
        </div>

        {/* 平板与桌面端完整控制条 */}
        <div className="hidden min-w-0 flex-wrap items-center gap-1.5 md:flex xl:flex-nowrap">
          <SegmentedTabs
            layoutId="customer-op-tier"
            value={activeTier}
            onChange={setActiveTier}
            className="!flex-nowrap [&>button]:!px-2"
            options={[
              { value: '全部', label: '全部', count: scopedCustomers.length },
              ...tierStats.map((t) => ({
                value: t.tier,
                label: t.displayName.replace(/客户$/, ''),
                count: t.count,
              })),
            ]}
          />

          <SegmentedTabs
            layoutId="customer-op-lens"
            value={tableLens}
            onChange={(v) => setTableLens(v as typeof tableLens)}
            className="!flex-nowrap [&>button]:!px-2"
            options={[
              { value: 'overview', label: '综合' },
              { value: 'revenue', label: '3年产值' },
              { value: 'target', label: '目标' },
              { value: 'plan', label: '计划' },
              { value: 'wide', label: '全景' },
            ]}
          />
        </div>

        <div className="hidden w-full shrink-0 items-center justify-between gap-1.5 md:flex xl:w-auto xl:justify-end">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜客户 / 负责人"
            widthClass="w-44 xl:w-44"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            {isFeatureEnabled('integration.erpFinance') && (
              <button
                type="button"
                disabled
                title="ERP 客户核对未接通"
                className="oa-btn-ghost hidden h-8 px-2 text-xs whitespace-nowrap xl:inline-flex"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
                ERP 未接通
              </button>
            )}
            {isFeatureEnabled('sales.ironTriangle') && (
              <button
                type="button"
                onClick={handleBatchPromoteIronTriangle}
                className="oa-btn-ghost h-8 px-2 text-xs whitespace-nowrap"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                铁三角{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="oa-btn-brand h-8 px-2.5 text-xs whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              新增客户
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 客户经营台账：手机端商业档案卡片流 + 平板端列分层 + 桌面端完整 4 列组宽表 */}
      <div className="mx-3 my-3.5 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:mx-4 sm:my-4 lg:mx-6">
        {/* 手机端勾选批量转铁三角操作条 */}
        {isMobile && selectedIds.length > 0 && isFeatureEnabled('sales.ironTriangle') && (
          <div className="flex items-center justify-between gap-2 border-b border-[#C7D8FE] bg-[#EEF3FF] px-3.5 py-2 text-xs">
            <span className="font-semibold tabular-nums text-[#1D46B8]">
              已选 {selectedIds.length} 家客户
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs font-medium text-slate-500"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleBatchPromoteIronTriangle}
                className="oa-btn-brand h-8 px-3 text-xs"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                转入铁三角
              </button>
            </div>
          </div>
        )}

        {/* 手机端（<768px）：商业客户档案卡片流 */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-12 text-center text-xs text-slate-400">
              <span>当前条件下暂无客户</span>
              {(keyword || activeTier !== '全部' || isScopedView) && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyword('');
                    setActiveTier('全部');
                    setSelectedDept('全公司');
                    setSelectedOwner('全部人员');
                  }}
                  className="oa-btn-subtle h-8 px-3 text-xs"
                >
                  重置筛选条件
                </button>
              )}
            </div>
          ) : (
            filtered.map((c) => {
              const cusContractCnt = c.coopCount;
              const cusRenewCnt = c.renewalCount || 0;
              const activeCnt = c.projectCount || 0;
              const winCnt = c.wonCount || 0;
              const lossCnt = c.lostCount || 0;
              const base = customerPeriod(c, String(year - 1) + key.slice(4)).actual;
              const yoyRate = base > 0 ? (customerPeriod(c, key).actual / base - 1) * 100 : 0;
              const { actual, target: selectedTarget } = customerPeriod(c, key);
              const targetPct = safePercent(actual, selectedTarget);
              const yoyPositive = yoyRate >= 0;
              const isSelected = selectedIds.includes(c.id);
              const industryText =
                !c.industry2 || c.industry2.trim() === (c.industry1 || '').trim()
                  ? c.industry1
                  : `${c.industry1} · ${c.industry2}`;

              return (
                <div
                  key={c.id}
                  onClick={() => setActiveCustomerId(c.id)}
                  className={`cursor-pointer px-3.5 py-3 text-xs transition-colors active:bg-[#F5F8FF] ${
                    isSelected ? 'bg-[#EEF3FF]/60' : 'bg-white'
                  }`}
                >
                  {/* 顶行：勾选 + 完整公司名独占行 + 右侧分层徽章 */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      {isFeatureEnabled('sales.ironTriangle') && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, c.id]
                                : prev.filter((id) => id !== c.id)
                            )
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#CBD5E1]"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-bold text-slate-900">
                          {c.name}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                          {c.isIronTriangle && (
                            <IronTriangleBadge
                              compact
                              title={c.ironTriangleAdmissionNote || 'KA 铁三角协同'}
                            />
                          )}
                          {c.isMspClient && <MspBadge compact />}
                          <span className="truncate">{industryText}</span>
                          {c.lifecycleStatus && (
                            <span className="shrink-0 text-slate-500">· {c.lifecycleStatus}</span>
                          )}
                          <span className="shrink-0 whitespace-nowrap tabular-nums">
                            · {cusContractCnt}单{cusRenewCnt > 0 ? `/${cusRenewCnt}续` : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">{renderTierPill(c.tier)}</div>
                  </div>

                  {/* 中区：3 格核心经营指标微条 */}
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-lg bg-[#F8FAFC] px-2.5 py-2 tabular-nums">
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">{periodLabel} 产值</div>
                      <div className="mt-0.5 truncate font-bold text-slate-900">
                        {canUnmaskAmount ? `¥${actual.toFixed(2)}万` : '***'}
                      </div>
                      {canUnmaskAmount && base > 0 && (
                        <div
                          className={`mt-0.5 text-[10px] font-semibold ${
                            yoyPositive ? 'text-[#0F8A5F]' : 'text-[#BE123C]'
                          }`}
                        >
                          {yoyPositive ? '+' : ''}
                          {yoyRate.toFixed(1)}%
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">目标达成</div>
                      <div
                        className={`mt-0.5 font-bold ${
                          selectedTarget <= 0
                            ? 'text-slate-400'
                            : targetPct >= 100
                            ? 'text-[#0F8A5F]'
                            : targetPct >= 75
                            ? 'text-[#2356D8]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {selectedTarget > 0 ? `${targetPct}%` : '未定标'}
                      </div>
                      {selectedTarget > 0 && (
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEF5]">
                          <div
                            className={`h-full rounded-full ${
                              targetPct >= 100
                                ? 'bg-[#0F8A5F]'
                                : targetPct >= 75
                                ? 'bg-[#2356D8]'
                                : 'bg-[#D97706]'
                            }`}
                            style={{ width: `${Math.min(100, targetPct)}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[10px] text-slate-400">商机动态</div>
                      <div className="mt-1 inline-flex flex-wrap justify-end gap-1 text-[10.5px] font-semibold">
                        <span
                          className={`rounded px-1 py-0.5 ${
                            activeCnt > 0
                              ? 'bg-[#EEF3FF] text-[#1D46B8]'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          跟{activeCnt}
                        </span>
                        <span
                          className={`rounded px-1 py-0.5 ${
                            winCnt > 0
                              ? 'bg-emerald-50 text-[#0F8A5F]'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          赢{winCnt}
                        </span>
                        {lossCnt > 0 && (
                          <span className="rounded bg-rose-50 px-1 py-0.5 text-[#BE123C]">
                            输{lossCnt}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 底行：责任人与最近拜访 + 360° 快捷入口 */}
                  <div
                    className="mt-2.5 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <AvatarChip name={c.salesOwner} showName size="sm" />
                      {(c.preSalesOwner || c.afterSalesOwner) && (
                        <span className="truncate text-[10.5px] text-slate-400">
                          · {[c.preSalesOwner, c.afterSalesOwner].filter(Boolean).join('/')}
                        </span>
                      )}
                      {c.lastVisitAt && (
                        <span className="shrink-0 tabular-nums text-[10.5px] text-slate-400">
                          · {c.lastVisitAt}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveCustomerId(c.id)}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-3 text-[11.5px] font-semibold text-[#1D46B8] active:bg-[#DCE7FF]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      360°
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 平板与桌面端（>=768px）：平板精准分层不溢出，桌面保持全列 */}
        <div className="hidden overflow-x-auto md:block">
          <table
            className={`oa-table w-full text-xs ${
              tableLens === 'wide' ? 'min-w-[1380px]' : 'xl:min-w-[900px]'
            }`}
          >
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                <th className="w-8 pl-3.5 pr-1 py-2.5 lg:pl-4 lg:pr-1.5">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selectedIds.length === filtered.length}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filtered.map((c) => c.id) : [])
                    }
                    className="rounded border-[#CBD5E1]"
                  />
                </th>
                <SortableTh
                  label="客户名称"
                  sortKey="name"
                  sortState={sortState}
                  onSort={(k) => setSortState((s) => cycleSort(s, k))}
                  className="px-2 py-2.5 lg:px-2.5"
                />
                <th className="whitespace-nowrap px-2 py-2.5 lg:px-2.5">负责人</th>
                <th className="whitespace-nowrap px-2 py-2.5 lg:px-2.5">层级</th>

                {tableLens === 'overview' && (
                  <>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell">客情阶段</th>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 lg:table-cell">商机动态</th>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell">近3年走势</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right lg:px-3">{periodLabel} 产值</th>
                    <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right lg:pl-2.5 lg:pr-5">同比</th>
                  </>
                )}

                {tableLens === 'revenue' && (
                  <>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell">3年曲线</th>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 text-right xl:table-cell">{year - 2} (万)</th>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 text-right lg:table-cell">{year - 1} (万)</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">{year} (万)</th>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 text-center lg:table-cell">合同 / 续费</th>
                    <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right lg:pl-2.5 lg:pr-5">同比增长</th>
                  </>
                )}

                {tableLens === 'target' && (
                  <>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">{periodLabel} 实绩</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">{periodLabel}目标</th>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 text-right xl:table-cell">
                      {period === 'year' ? '当季目标' : '年度目标'}
                    </th>
                    <th className="whitespace-nowrap pl-2.5 pr-4 py-2.5 lg:pl-3 lg:pr-5">目标达成进度</th>
                  </>
                )}

                {tableLens === 'plan' && (
                  <>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 lg:table-cell">商机动态</th>
                    <th className="px-2.5 py-2.5">当前推进计划</th>
                    <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right lg:pl-2.5 lg:pr-5">最近拜访</th>
                  </>
                )}

                {tableLens === 'wide' && (
                  <>
                    <th className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-2.5">
                      客情阶段
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5">商机动态</th>
                    <th className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-2.5 text-right">
                      {year - 2}(万)
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">{year - 1}(万)</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">{year}(万)</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">同比</th>
                    <th className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-2.5 text-right">
                      {periodLabel}目标
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5">目标达成</th>
                    <th className="border-l border-[#EDF2F7] px-2.5 py-2.5">推进计划</th>
                    <th className="whitespace-nowrap pl-2.5 pr-4 py-2.5 text-right">最近拜访</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={tableLens === 'wide' ? 14 : 10}
                  title="当前条件下暂无客户"
                  onReset={
                    keyword || activeTier !== '全部' || isScopedView
                      ? () => {
                          setKeyword('');
                          setActiveTier('全部');
                          setSelectedDept('全公司');
                          setSelectedOwner('全部人员');
                        }
                      : undefined
                  }
                />
              ) : (
                filtered.map((c) => {
                  const cusContractCnt = c.coopCount;
                  const cusRenewCnt = c.renewalCount || 0;
                  const activeCnt = c.projectCount || 0;
                  const winCnt = c.wonCount || 0;
                  const lossCnt = c.lostCount || 0;
                  const previous2 = customerPeriod(c, String(year - 2)).actual;
                  const previous = customerPeriod(c, String(year - 1)).actual;
                  const current = customerPeriod(c, String(year)).actual;
                  const yoyKey = tableLens === 'overview' ? key : String(year);
                  const base = customerPeriod(c, String(year - 1) + yoyKey.slice(4)).actual;
                  const yoyRate = base > 0 ? (customerPeriod(c, yoyKey).actual / base - 1) * 100 : 0;
                  const sparkData = [previous2, previous, current];
                  const { actual, target: selectedTarget } = customerPeriod(c, key);
                  const comparisonTarget = customerPeriod(
                    c,
                    period === 'year' ? periodKey(month, 'quarter') : String(year)
                  ).target;
                  const targetPct = safePercent(actual, selectedTarget);
                  const yoyPositive = yoyRate >= 0;

                  const oppMeter = (
                    <div className="inline-flex items-center gap-1 text-[10.5px] font-semibold tabular-nums">
                      <span
                        title="跟单中"
                        className={`rounded-md px-1.5 py-0.5 ring-1 ring-inset ${
                          activeCnt > 0
                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                            : 'bg-slate-50 text-slate-400 ring-slate-200/70'
                        }`}
                      >
                        跟 {activeCnt}
                      </span>
                      <span
                        title="已签约"
                        className={`rounded-md px-1.5 py-0.5 ring-1 ring-inset ${
                          winCnt > 0
                            ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                            : 'bg-slate-50 text-slate-400 ring-slate-200/70'
                        }`}
                      >
                        赢 {winCnt}
                      </span>
                      {lossCnt > 0 && (
                        <span
                          title="已丢单"
                          className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[#BE123C] ring-1 ring-inset ring-rose-200/80"
                        >
                          输 {lossCnt}
                        </span>
                      )}
                    </div>
                  );

                  const yoyPill =
                    !canUnmaskAmount || base <= 0 ? (
                      '—'
                    ) : (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${
                          yoyPositive
                            ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                            : 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
                        }`}
                      >
                        {yoyPositive ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : (
                          <ArrowDownRight className="h-3 w-3" />
                        )}
                        {yoyPositive ? '+' : ''}
                        {yoyRate.toFixed(1)}%
                      </span>
                    );

                  const targetBarCell =
                    selectedTarget > 0 ? (
                      <div className="flex items-center gap-2">
                        <BulletBar
                          value={targetPct}
                          target={100}
                          color={
                            targetPct >= 100
                              ? '#0F8A5F'
                              : targetPct >= 75
                              ? '#2356D8'
                              : '#D97706'
                          }
                          height={7}
                        />
                        <span
                          className={`w-10 shrink-0 text-right font-bold tabular-nums ${
                            targetPct >= 100
                              ? 'text-[#0F8A5F]'
                              : targetPct >= 75
                              ? 'text-[#2356D8]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {targetPct}%
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-400">未定标</span>
                    );

                  return (
                    <tr
                      key={c.id}
                      onClick={() => setActiveCustomerId(c.id)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="pl-4 pr-1.5 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, c.id]
                                : prev.filter((id) => id !== c.id)
                            )
                          }
                          className="rounded border-[#CBD5E1]"
                        />
                      </td>
                      <td className="max-w-[240px] px-2 py-2.5 lg:max-w-[230px] lg:px-2.5 lg:py-3">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          <span className="truncate" title={c.name}>
                            {c.name}
                          </span>
                          <span className="hidden shrink-0 items-center gap-1 xl:inline-flex">
                            {c.isIronTriangle && (
                              <IronTriangleBadge
                                compact
                                title={c.ironTriangleAdmissionNote || 'KA 铁三角协同'}
                              />
                            )}
                            {c.isMspClient && <MspBadge compact />}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-slate-400">
                          <span className="inline-flex shrink-0 items-center gap-1 xl:hidden">
                            {c.isIronTriangle && (
                              <IronTriangleBadge
                                compact
                                title={c.ironTriangleAdmissionNote || 'KA 铁三角协同'}
                              />
                            )}
                            {c.isMspClient && <MspBadge compact />}
                          </span>
                          <span className="truncate">
                            {!c.industry2 || c.industry2.trim() === (c.industry1 || '').trim()
                              ? c.industry1
                              : `${c.industry1} · ${c.industry2}`}
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 lg:px-2.5 lg:py-3">
                        <AvatarChip name={c.salesOwner} showName size="sm" />
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 lg:px-2.5 lg:py-3">
                        {renderTierPill(c.tier)}
                      </td>

                      {tableLens === 'overview' && (
                        <>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 xl:table-cell">
                            <div className="font-medium text-slate-700">
                              {c.lifecycleStatus || '—'}
                            </div>
                            <div className="tabular-nums text-[10.5px] text-slate-400">
                              {c.relationshipLevel || '—'} · {cusContractCnt}单
                              {cusRenewCnt > 0 ? ` / ${cusRenewCnt}续` : ''}
                            </div>
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 lg:table-cell">
                            {oppMeter}
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 xl:table-cell">
                            <Sparkline
                              data={sparkData}
                              color={yoyPositive ? '#0F8A5F' : '#DC2626'}
                              width={68}
                              height={22}
                            />
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-bold tabular-nums text-slate-900 lg:px-3 lg:py-3">
                            {canUnmaskAmount ? `¥${actual.toFixed(2)}万` : '***'}
                          </td>
                          <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right lg:pl-2.5 lg:pr-5 lg:py-3">
                            {yoyPill}
                          </td>
                        </>
                      )}

                      {tableLens === 'revenue' && (
                        <>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 xl:table-cell">
                            <Sparkline
                              data={sparkData}
                              color={yoyPositive ? '#0F8A5F' : '#DC2626'}
                              width={74}
                              height={24}
                            />
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-500 xl:table-cell">
                            {canUnmaskAmount ? previous2.toFixed(1) : '***'}
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-600 lg:table-cell">
                            {canUnmaskAmount ? previous.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? current.toFixed(1) : '***'}
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 text-center tabular-nums text-slate-600 lg:table-cell">
                            {cusContractCnt}单
                            {cusRenewCnt > 0 && (
                              <span className="ml-1.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                                {cusRenewCnt}续
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap pl-2 pr-4 py-3 text-right lg:pl-2.5 lg:pr-5">
                            {yoyPill}
                          </td>
                        </>
                      )}

                      {tableLens === 'target' && (
                        <>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? `¥${actual.toFixed(2)}万` : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-700">
                            {selectedTarget > 0
                              ? canUnmaskAmount
                                ? `¥${selectedTarget.toLocaleString('zh-CN', { maximumFractionDigits: 4 })}万`
                                : '***'
                              : '—'}
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-500 xl:table-cell">
                            {comparisonTarget > 0
                              ? canUnmaskAmount
                                ? `¥${comparisonTarget.toLocaleString('zh-CN', { maximumFractionDigits: 4 })}万`
                                : '***'
                              : '—'}
                          </td>
                          <td className="min-w-[140px] pl-2.5 pr-4 py-3 lg:min-w-[180px] lg:pl-3 lg:pr-5">
                            {targetBarCell}
                          </td>
                        </>
                      )}

                      {tableLens === 'plan' && (
                        <>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 lg:table-cell">
                            {oppMeter}
                          </td>
                          <td className="max-w-[240px] truncate px-2.5 py-3 text-slate-600 lg:max-w-[340px]">
                            {c.workPlanSummary || '暂未制定专项计划'}
                          </td>
                          <td className="whitespace-nowrap pl-2 pr-4 py-3 text-right tabular-nums text-slate-500 lg:pl-2.5 lg:pr-5">
                            {c.lastVisitAt}
                          </td>
                        </>
                      )}

                      {tableLens === 'wide' && (
                        <>
                          <td className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-3">
                            <div className="font-medium text-slate-700">
                              {c.lifecycleStatus || '—'}
                            </div>
                            <div className="tabular-nums text-[10.5px] text-slate-400">
                              {cusContractCnt}单{cusRenewCnt > 0 ? ` / ${cusRenewCnt}续` : ''}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3">{oppMeter}</td>
                          <td className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-3 text-right tabular-nums text-slate-500">
                            {canUnmaskAmount ? previous2.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-600">
                            {canUnmaskAmount ? previous.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? current.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right">{yoyPill}</td>
                          <td className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-3 text-right tabular-nums text-slate-700">
                            {selectedTarget > 0
                              ? canUnmaskAmount
                                ? `¥${selectedTarget.toLocaleString('zh-CN', { maximumFractionDigits: 4 })}万`
                                : '***'
                              : '—'}
                          </td>
                          <td className="min-w-[150px] px-2.5 py-3">{targetBarCell}</td>
                          <td className="max-w-[220px] truncate border-l border-[#EDF2F7] px-2.5 py-3 text-slate-600">
                            {c.workPlanSummary || '—'}
                          </td>
                          <td className="whitespace-nowrap pl-2.5 pr-4 py-3 text-right tabular-nums text-slate-500">
                            {c.lastVisitAt}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={scopedCustomers.length}
          filteredTotal={filtered.length}
          extraRight={
            <span>
              当前筛选 {tableLens === 'revenue' || tableLens === 'wide' ? year : periodLabel} 产值合计：
              <strong className="tabular-nums text-slate-800">
                {canUnmaskAmount
                  ? `¥${filteredOutput.toLocaleString('zh-CN', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}万`
                  : '***'}
              </strong>
            </span>
          }
        />
      </div>

      {/* 转入铁三角运营池弹窗 */}
      <Modal
        open={promoteOpen}
        onClose={() => setPromoteOpen(false)}
        title={`转入铁三角（已选 ${selectedIds.length} 家）`}
        icon={<ArrowRightLeft className="h-4 w-4" />}
        tone="indigo"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPromoteOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={promoteSubmitting}
              onClick={confirmPromoteIronTriangle}
              className="oa-btn-brand text-xs"
            >
              {promoteSubmitting ? '提交中...' : '确认转入'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {scopedCustomers
              .filter((c) => selectedIds.includes(c.id))
              .map((c) => (
                <span
                  key={c.id}
                  className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8]"
                >
                  <span>{c.shortName || c.name.slice(0, 8)}</span>
                  <span className="text-[10px] text-[#2356D8]/70">· {c.salesOwner}</span>
                </span>
              ))}
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">准入依据</label>
            <Select
              className="w-full"
              value={promoteNote}
              onChange={(v) => setPromoteNote(v)}
              options={ADMISSION_OPTIONS}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">售前专家 *</label>
              <Select
                className="w-full"
                showSearch
                optionFilterProp="label"
                value={promotePreSales}
                onChange={(v) => setPromotePreSales(v)}
                options={preSalesOptions}
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">
                交付 / 服务经理 *
              </label>
              <Select
                className="w-full"
                showSearch
                optionFilterProp="label"
                value={promoteAfterSales}
                onChange={(v) => setPromoteAfterSales(v)}
                options={afterSalesOptions}
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">
              年度产值目标（万元）
            </label>
            <InputNumber
              className="w-full tabular-nums"
              min={0}
              step={50}
              value={promoteTargetWan}
              onChange={(val) => setPromoteTargetWan(val)}
              placeholder="例如：300"
            />
          </div>
        </div>
      </Modal>

      <CustomerFormDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => setReloadSeq((n) => n + 1)}
      />
      <Customer360Drawer
        customerId={activeCustomerId}
        initialCustomer={activeCustomer}
        onClose={() => setActiveCustomerId(null)}
        onUpdated={() => setReloadSeq((n) => n + 1)}
        onOpenProject={(pid) => {
          setActiveCustomerId(null);
          navigate(`/application/sales/projectManage?open=${encodeURIComponent(pid)}`);
        }}
      />
    </PageShell>
  );
};
