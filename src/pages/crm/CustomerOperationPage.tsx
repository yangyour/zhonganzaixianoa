import { isRemoteApiMode } from '@/services/api/auth.api';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { InputNumber, Select } from 'antd';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  ChevronDown,
  Crown,
  Eye,
  Gem,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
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
  DataTableCard,
  EmptyState,
  FilterToolbar,
  FormattedMetricValue,
  PageSkeleton,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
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
  { pillCls: string; color: string; Icon: typeof Building2 }
> = {
  明星客户: {
    pillCls: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
    color: OA_CHART_COLORS.amber,
    Icon: Crown,
  },
  金牛客户: {
    pillCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    color: OA_CHART_COLORS.cobalt,
    Icon: Gem,
  },
  潜力客户: {
    pillCls: 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80',
    color: OA_CHART_COLORS.teal,
    Icon: Sprout,
  },
  常规客户: {
    pillCls: 'bg-[#F1F5F9] text-slate-600 ring-slate-200/90',
    color: OA_CHART_COLORS.slate,
    Icon: Building2,
  },
};

const ADMISSION_OPTIONS = [
  { value: '金额阈值准入（年度产值/目标达标）', label: '金额阈值准入（年度产值/目标达标）' },
  { value: '战略标杆客户特批（经板块审核）', label: '战略标杆客户特批（经板块审核）' },
  { value: '高潜复购客户重点渗透', label: '高潜复购客户重点渗透' },
];

const LENS_OPTIONS = [
  { value: 'overview', label: '综合' },
  { value: 'revenue', label: '3年产值' },
  { value: 'target', label: '目标' },
  { value: 'plan', label: '计划' },
  { value: 'wide', label: '全景' },
] as const;

type TableLens = (typeof LENS_OPTIONS)[number]['value'];
type LoadState = 'loading' | 'ready' | 'error';

const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2356D8]';
const panelTransition = { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const };

export const CustomerOperationPage: React.FC = () => {
  const { user } = useOAStore();
  return (
    <MotionConfig reducedMotion="user">
      <CustomerOperations key={user?.id} />
    </MotionConfig>
  );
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
  const showTeamAction = isFeatureEnabled('sales.ironTriangle');
  const showErp = isFeatureEnabled('integration.erpFinance');
  const remote = isRemoteApiMode();

  const [period, setPeriod] = useState<CustomerOpPeriod>('year');
  const [chartMode, setChartMode] = useState<'trend' | 'dist' | null>(null);
  const [activeTier, setActiveTier] = useState<string>('全部');
  const [keyword, setKeyword] = useState(() => searchParams.get('q') || '');

  const [selectedDept, setSelectedDept] = useState('全公司');
  const [selectedOwner, setSelectedOwner] = useState('全部人员');
  const [mobileScopeOpen, setMobileScopeOpen] = useState(false);
  const [mobileBoardOpen, setMobileBoardOpen] = useState(false);
  const [mobileBoardTab, setMobileBoardTab] = useState<'tier' | 'trend' | 'ka'>('tier');

  const [createOpen, setCreateOpen] = useState(false);
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [remoteCustomers, setRemoteCustomers] = useState<RemoteCustomerRecord[]>([]);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>(remote ? 'loading' : 'ready');
  const tableScroll = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLDivElement>(null);

  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promotePreSales, setPromotePreSales] = useState('');
  const [promoteAfterSales, setPromoteAfterSales] = useState('');
  const [promoteTargetWan, setPromoteTargetWan] = useState<number | null>(null);
  const [promoteNote, setPromoteNote] = useState(ADMISSION_OPTIONS[0].value);
  const [promoteSubmitting, setPromoteSubmitting] = useState(false);
  const [promoteError, setPromoteError] = useState('');
  const [tableLens, setTableLens] = useState<TableLens>('overview');
  const lens = isMobile ? 'overview' : tableLens;
  const pinCustomer = lens === 'wide' || width < 1280;

  useEffect(() => {
    setKeyword(searchParams.get('q') || '');
  }, [searchParams]);

  useEffect(() => {
    if (tableScroll.current) tableScroll.current.scrollLeft = 0;
  }, [lens]);

  useEffect(() => {
    if (!remote) return;
    const controller = new AbortController();
    setLoadState('loading');
    const onFailure = () => {
      if (controller.signal.aborted) return;
      setRemoteCustomers([]);
      setLoadState('error');
    };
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
        if (res.source !== 'remote') return onFailure();
        setRemoteCustomers(res.data.items);
        setLoadState('ready');
      })
      .catch(onFailure);
    return () => controller.abort();
  }, [remote, user?.id, reloadSeq]);

  const effectiveVisibleCustomers: RemoteCustomerRecord[] = remote ? remoteCustomers : visibleCustomers;
  const canUnmaskAmount = amountPermission && (!remote || effectiveVisibleCustomers.every(c => !!c.performance));
  const month = effectiveVisibleCustomers[0]?.performance?.month ?? businessMonth();
  const year = Number(month.slice(0, 4));
  const key = periodKey(month, period);
  const periodLabel = period === 'quarter' ? key.slice(5) : period === 'month' ? Number(month.slice(5)) + '月' : String(year);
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
  }, [effectiveVisibleCustomers]);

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
  }, [effectiveVisibleCustomers, selectedDept]);

  const scopedCustomers = useMemo(
    () =>
      effectiveVisibleCustomers.filter((c) => {
        if (selectedDept !== '全公司' && getCustomerDept(c) !== selectedDept) return false;
        if (selectedOwner !== '全部人员' && ownerKey(c) !== selectedOwner) return false;
        return true;
      }),
    [effectiveVisibleCustomers, selectedDept, selectedOwner]
  );

  const isScopedView = selectedDept !== '全公司' || selectedOwner !== '全部人员';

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
        color: TIER_VISUAL_META[tier].color,
      };
    });
  }, [scopedCustomers, key, methodologyConfig.tierLabels]);

  const tierOverviewTotal = useMemo(() => totals(scopedCustomers, key), [scopedCustomers, key]);

  const chartOption = useMemo<EChartsOption | null>(() => {
    const trendPeriod = period === 'month' ? 'month' : 'quarter';
    const qLabels = Array.from({ length: 6 }, (_, i) => periodKey(month, trendPeriod, 5 - i));
    const compactLabels = qLabels.map((lbl) =>
      width < 1440 ? lbl.replace(/^20(\d{2})-/, '$1/') : lbl
    );
    const points = qLabels.map(k => totals(scopedCustomers, k));
    if (!points.some(v => v.targetWan > 0 || v.actualWan !== 0)) return null;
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
          interval: 'auto',
          hideOverlap: true,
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

  const annualOutput = lens === 'revenue' || lens === 'wide';
  const filteredOutput = totals(filtered, annualOutput ? String(year) : key).actualWan;
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedCustomers = selectedIds.length ? filtered.filter((c) => selectedSet.has(c.id)) : [];
  const allSelected = filtered.length > 0 && selectedCustomers.length === filtered.length;

  // 搜索或切换分层后，批量操作只保留当前结果中仍可见的客户。
  useEffect(() => {
    setSelectedIds((ids) => {
      if (!ids.length) return ids;
      const visibleIds = new Set(filtered.map((customer) => customer.id));
      const retained = ids.filter((id) => visibleIds.has(id));
      return retained.length === ids.length ? ids : retained;
    });
  }, [filtered]);

  const selectCustomer = (customer: RemoteCustomerRecord) => (
    <label
      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[#EEF3FF]"
      onClick={(event) => event.stopPropagation()}
    >
      <input
        type="checkbox"
        aria-label={`选择${customer.name}`}
        checked={selectedSet.has(customer.id)}
        onChange={(event) => {
          const checked = event.currentTarget.checked;
          setSelectedIds((ids) => checked ? [...ids, customer.id] : ids.filter((id) => id !== customer.id));
        }}
        className={`h-4 w-4 cursor-pointer ${focusRing}`}
      />
    </label>
  );

  const activeCustomer = useMemo(
    () => effectiveVisibleCustomers.find((c) => c.id === activeCustomerId) || null,
    [effectiveVisibleCustomers, activeCustomerId]
  );

  // 远程 360° 取得资料后才挂载。等待时允许取消，挂载后将焦点留在本页打开的弹层内。
  const overlayTitle = createOpen ? '新建客户' : promoteOpen ? '转入铁三角' : activeCustomer?.name;
  useEffect(() => {
    if (!overlayTitle) return;
    const trigger = document.activeElement;
    let dialog: HTMLElement | undefined;
    const cancelWaiting = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) setActiveCustomerId(null);
    };
    const cycleFocus = (event: KeyboardEvent) => {
      if (!dialog || event.key !== 'Tab' || event.defaultPrevented) return;
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button, input, textarea, select, a[href], [tabindex], [contenteditable="true"]'
      )).filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (first && document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    const attach = () => {
      dialog = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'))
        .find((el) => el.getAttribute('aria-label')?.startsWith(overlayTitle));
      if (!dialog) return;
      observer.disconnect();
      window.removeEventListener('keydown', cancelWaiting);
      dialog.querySelector<HTMLElement>('.oa-close-key')?.focus({ preventScroll: true });
      dialog.addEventListener('keydown', cycleFocus);
    };
    const observer = new MutationObserver(attach);
    attach();
    if (!dialog && activeCustomerId) {
      observer.observe(document.body, { childList: true });
      window.addEventListener('keydown', cancelWaiting);
    }
    return () => {
      observer.disconnect();
      window.removeEventListener('keydown', cancelWaiting);
      dialog?.removeEventListener('keydown', cycleFocus);
      if (trigger instanceof HTMLElement && trigger.isConnected && !trigger.matches(':disabled')) {
        trigger.focus({ preventScroll: true });
      } else {
        searchBox.current?.querySelector('input')?.focus({ preventScroll: true });
      }
    };
  }, [overlayTitle, activeCustomerId]);

  const [staff, setStaff] = useState<CustomerStaff[]>([]);
  const [staffState, setStaffState] = useState<LoadState>('ready');
  const [staffRetry, setStaffRetry] = useState(0);
  useEffect(() => {
    if (!remote || !promoteOpen) return;
    const controller = new AbortController();
    setStaffState('loading');
    listCustomerStaff(controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return;
        setStaff(rows);
        setStaffState('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStaffState('error');
      });
    return () => controller.abort();
  }, [remote, promoteOpen, staffRetry]);

  const teamOptions = (remote ? staff : ORG_EMPLOYEES).map((e) => ({
    value: e.name,
    label: [e.name, e.dept].filter(Boolean).join(' · '),
  }));

  const handleBatchPromoteIronTriangle = () => {
    if (!selectedCustomers.length) {
      pushToast(filtered.length ? '请先勾选客户' : '没有可选客户', 'warning');
      tableScroll.current?.querySelector<HTMLInputElement>('tbody input[type="checkbox"]')?.focus();
      return;
    }
    const firstSelected = scopedCustomers.find((c) => selectedSet.has(c.id));
    setPromotePreSales(firstSelected?.preSalesOwner || '');
    setPromoteAfterSales(firstSelected?.afterSalesOwner || '');
    setPromoteTargetWan(null);
    setPromoteNote(ADMISSION_OPTIONS[0].value);
    setPromoteError('');
    if (remote) {
      setStaff([]);
      setStaffState('loading');
    }
    setActiveCustomerId(null);
    setPromoteOpen(true);
  };

  const closePromote = () => {
    if (!promoteSubmitting) setPromoteOpen(false);
  };

  const confirmPromoteIronTriangle = async () => {
    if (promoteSubmitting || !selectedCustomers.length || staffState !== 'ready' || loadState !== 'ready') return;
    if (!promotePreSales.trim() || !promoteAfterSales.trim()) {
      setPromoteError('请选择售前与交付负责人');
      return;
    }
    if (remote && promotePreSales.trim() === promoteAfterSales.trim()) {
      setPromoteError('售前与交付负责人不能是同一人');
      return;
    }
    const ids = selectedCustomers.map((c) => c.id);
    const payload = {
      preSalesOwner: promotePreSales.trim(),
      afterSalesOwner: promoteAfterSales.trim(),
      annualTargetWan: promoteTargetWan !== null && Number.isFinite(promoteTargetWan) && promoteTargetWan > 0
        ? promoteTargetWan
        : undefined,
      admissionNote: promoteNote,
    };
    setPromoteSubmitting(true);
    setPromoteError('');
    try {
      const results = await Promise.all(ids.map((id) => customerApi.promoteToIronTriangle(id, payload)));
      const failed = results.find((item) => item.source === 'fallback');
      if (failed) {
        const remaining = ids.filter((_, i) => results[i].source === 'fallback');
        setSelectedIds(remaining);
        setReloadSeq((n) => n + 1);
        setPromoteError(`${remaining.length} 家未保存。${failed.fallbackReason || '请重试'}`);
        return;
      }
      if (remote) pushToast(`已保存 ${ids.length} 家客户的铁三角团队`, 'success');
      else promoteCustomersToIronTriangle(ids, payload);
      setSelectedIds([]);
      setPromoteOpen(false);
      setReloadSeq((n) => n + 1);
    } catch {
      setPromoteError('未确认保存结果，请刷新后核对');
    } finally {
      setPromoteSubmitting(false);
    }
  };

  const renderTierPill = (tier: CustomerRecord['tier']) => {
    const meta = TIER_VISUAL_META[tier];
    const Icon = meta.Icon;
    return (
      <span
        title={tierDisplay(tier)}
        className={`inline-flex max-w-28 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[11.5px] font-medium leading-tight ring-1 ring-inset ${meta.pillCls}`}
      >
        <Icon className="h-3 w-3 shrink-0" />
        <span className="truncate">{tierDisplay(tier)}</span>
      </span>
    );
  };

  const activeTierDisplay =
    activeTier === '全部' ? '全部' : tierDisplay(activeTier as CustomerRecord['tier']);
  const totalScopedProjects = scopedCustomers.reduce((n, c) => n + (c.projectCount || 0), 0);
  const scopeLabelText = selectedOwner === '全部人员'
    ? selectedDept
    : selectedPerson?.salesOwner || selectedOwner;
  const mineOnly = !!mine && selectedOwner === ownerKey(mine);
  const hasFilters = !!keyword.trim() || activeTier !== '全部' || isScopedView;
  const resetScope = () => {
    setSelectedDept('全公司');
    setSelectedOwner('全部人员');
  };
  const resetFilters = () => {
    resetScope();
    setKeyword('');
    setActiveTier('全部');
    searchBox.current?.querySelector('input')?.focus({ preventScroll: true });
  };

  const openProjects = () => {
    const params = new URLSearchParams();
    if (selectedDept !== '全公司') params.set('dept', selectedDept);
    if (selectedOwner !== '全部人员') params.set('owner', scopeLabelText);
    const qs = params.toString();
    navigate(`/application/sales/projectManage${qs ? `?${qs}` : ''}`);
  };

  const tierOptions = [
    { value: '全部', label: '全部', count: scopedCustomers.length },
    ...tierStats.map((t) => ({
      value: t.tier,
      label: t.displayName.replace(/客户$/, '') || t.displayName,
      count: t.count,
    })),
  ];

  const periodControl = (
    <div role="group" aria-label="统计周期" className="ax-segmented shrink-0 text-xs">
      {(['year', 'quarter', 'month'] as const).map((p) => {
        const active = period === p;
        return (
          <button
            key={p}
            type="button"
            aria-pressed={active}
            onClick={() => setPeriod(p)}
            className={`relative h-7 rounded-md px-2 font-medium transition-colors md:h-6 ${focusRing} ${
              active ? 'text-[#1B44B0]' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {active && (
              <motion.span
                layoutId="crm-op-period-pill"
                transition={{ type: 'spring', stiffness: 540, damping: 38 }}
                className="absolute inset-0 rounded-md border border-[#D4DFEE] bg-white shadow-sm"
              />
            )}
            <span className="relative">
              {p === 'year' ? `${year}年` : p === 'quarter' ? periodKey(month, p).slice(5) : `${Number(month.slice(5))}月`}
            </span>
          </button>
        );
      })}
    </div>
  );

  const tierColumns = 'grid grid-cols-[minmax(0,1.5fr)_1fr_1fr] items-center gap-2.5 px-2';
  const tierBoardCard = (
    <SurfaceCard
      title={canUnmaskAmount ? '分层目标达成' : '客户分层'}
      icon={<BarChart3 className="h-3.5 w-3.5" />}
      extra={<span className="text-xs tabular-nums text-slate-600">{scopedCustomers.length} 家客户</span>}
      className="min-w-0"
      noPadding
    >
      <div className="px-2.5 py-3 text-xs tabular-nums sm:px-3">
        <div className={`${tierColumns} pb-1 text-right text-[11px] text-slate-500`}>
          <span className="text-left">客户层级</span>
          <span>{canUnmaskAmount ? '业绩达成' : '客户数'}</span>
          <span>{canUnmaskAmount ? '商机覆盖' : '占比'}</span>
        </div>
        {tierStats.map((t) => {
          const selected = activeTier === t.tier;
          const TierIcon = TIER_VISUAL_META[t.tier].Icon;
          return (
            <button
              key={t.tier}
              type="button"
              aria-pressed={selected}
              title={selected ? '查看全部层级' : `筛选${t.displayName}`}
              onClick={() => setActiveTier(selected ? '全部' : t.tier)}
              className={`${tierColumns} h-10 w-full rounded-lg text-right transition-colors ${focusRing} ${
                selected ? 'bg-[#EEF3FF] ring-1 ring-inset ring-[#C7D8FE]' : 'hover:bg-[#F3F6FA] active:bg-[#EEF3FF]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <TierIcon className="h-3.5 w-3.5 shrink-0" style={{ color: t.color }} />
                <span className="truncate font-medium text-slate-800">{t.displayName}</span>
                {canUnmaskAmount && <span className="ml-auto text-[11px] text-slate-500">{t.count}</span>}
              </span>
              {canUnmaskAmount ? (
                [t.perfPct, t.oppPct].map((pct, index) => (
                  <span key={index} className="min-w-0">
                    <span className={`block truncate text-[11.5px] font-semibold ${
                      t.targetWan <= 0 ? 'text-slate-500' : index === 0 ? 'text-[#2356D8]' : 'text-[#0F8A5F]'
                    }`}>
                      {t.targetWan > 0 ? `${pct}%` : '—'}
                    </span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-[#E8EEF5]">
                      <span
                        className={`block h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300 ${
                          index === 0 ? 'bg-[#2356D8]' : 'bg-[#0F8A5F]'
                        }`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </span>
                  </span>
                ))
              ) : (
                <>
                  <span className="font-medium">{t.count} 家</span>
                  <span className="text-slate-600">{safePercent(t.count, scopedCustomers.length)}%</span>
                </>
              )}
            </button>
          );
        })}
        {canUnmaskAmount && (
          <dl className="mt-2 grid grid-cols-3 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] pt-2.5 text-center">
            {[
              { label: '目标（万）', value: tierOverviewTotal.targetWan > 0 ? tierOverviewTotal.targetWan.toLocaleString('zh-CN') : '未定标' },
              { label: '实绩（万）', value: tierOverviewTotal.actualWan.toLocaleString('zh-CN') },
              { label: '综合达成', value: tierOverviewTotal.targetWan > 0 ? `${tierOverviewTotal.perfPct}%` : '—' },
            ].map(({ label, value }) => (
              <div key={label} className="min-w-0 px-1">
                <dt className="text-[11px] text-slate-500">{label}</dt>
                <dd className="mt-1 truncate text-[13px] font-semibold text-slate-900" title={value}>
                  <FormattedMetricValue value={value} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </SurfaceCard>
  );

  const trendVisible = canUnmaskAmount && (chartMode === 'trend' || (chartMode === null && !!chartOption));
  const trendBoardCard = (
    <SurfaceCard
      title={trendVisible ? '目标推进' : '客户分布'}
      icon={<TrendingUp className="h-3.5 w-3.5" />}
      tone="emerald"
      extra={
        <div role="group" aria-label="客户图表" className="ax-segmented !p-0.5">
          {(['trend', 'dist'] as const).map((mode) => {
            const active = trendVisible === (mode === 'trend');
            const disabled = mode === 'trend' && !canUnmaskAmount;
            return (
              <button
                type="button"
                key={mode}
                aria-pressed={active}
                disabled={disabled}
                title={disabled ? '暂无可查看的产值趋势' : undefined}
                onClick={() => setChartMode(mode)}
                className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${focusRing} ${
                  active ? 'text-[#1B44B0]' : 'text-slate-600 enabled:hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="crm-op-chart-mode"
                    transition={{ type: 'spring', stiffness: 540, damping: 38 }}
                    className="absolute inset-0 rounded-md border border-[#D4DFEE] bg-white shadow-sm"
                  />
                )}
                <span className="relative">{mode === 'trend' ? '趋势' : '分布'}</span>
              </button>
            );
          })}
        </div>
      }
      className="min-w-0"
      noPadding
    >
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          key={trendVisible ? 'trend' : 'dist'}
          initial={{ opacity: 0, x: trendVisible ? -8 : 8 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0 }}
          transition={panelTransition}
          className={`flex items-center justify-center px-3 py-3 ${canUnmaskAmount ? 'min-h-[265px]' : 'min-h-[204px]'}`}
        >
          {trendVisible ? (
            chartOption ? (
              <EChart option={chartOption} height={isMobile ? 216 : 240} dotGrid />
            ) : (
              <EmptyState icon={<TrendingUp className="h-5 w-5" />} title="暂无目标与产值记录" />
            )
          ) : (
            <DonutBreakdown
              data={tierDonutData}
              centerValue={scopedCustomers.length}
              centerLabel={isScopedView ? '当前视角' : '可见客户'}
              unit="家"
              layout="auto"
              ringSize={isMobile ? 116 : 136}
              activeName={activeTierDisplay}
              onSelect={(name) => {
                const tier = tierStats.find((t) => t.displayName === name)?.tier;
                if (tier) setActiveTier((prev) => prev === tier ? '全部' : tier);
              }}
              className="w-full [&_button]:!px-1.5"
            />
          )}
        </motion.div>
      </AnimatePresence>
    </SurfaceCard>
  );

  const kaBoardCard = (
    <SurfaceCard
      title={canUnmaskAmount ? 'KA 覆盖与达成分布' : 'KA 覆盖'}
      icon={<Building2 className="h-3.5 w-3.5" />}
      tone="amber"
      noPadding
      className="min-w-0 md:col-span-2 xl:col-span-1"
    >
      <div className={`flex flex-col items-center justify-center gap-3 px-3 py-3 md:flex-row md:gap-6 xl:flex-col xl:gap-3 ${
        canUnmaskAmount ? 'xl:min-h-[265px]' : 'xl:min-h-[204px]'
      }`}>
        <div className={`flex w-full shrink-0 items-center justify-center gap-3 md:w-auto xl:w-full ${
          canUnmaskAmount
            ? 'border-b border-[#EDF2F7] pb-3 md:border-b-0 md:border-r md:pb-0 md:pr-6 xl:border-b xl:border-r-0 xl:pb-3 xl:pr-0'
            : ''
        }`}>
          <RingGauge
            value={ironTrianglePct}
            size={54}
            strokeWidth={5.5}
            color="#2356D8"
            subLabel="KA池"
          />
          <div className="text-left text-xs">
            <div className="font-semibold tabular-nums text-slate-800">
              铁三角 {ironTriangleCount} 家
            </div>
            <div className="mt-1 tabular-nums text-slate-500">
              共 {scopedCustomers.length} 家客户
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
            className="md:max-w-[360px] xl:max-w-none [&_button]:!px-1.5 [&_button]:!text-[11px]"
          />
        )}
      </div>
    </SurfaceCard>
  );

  const scopeSelectors = (
    <div className="grid min-w-0 grid-cols-2 gap-2 md:flex md:items-center">
      <Select
        showSearch
        optionFilterProp="label"
        aria-label="选择部门"
        value={selectedDept}
        onChange={(value) => {
          setSelectedDept(value || '全公司');
          setSelectedOwner('全部人员');
        }}
        className="w-full min-w-0 md:w-32 xl:w-40"
        popupMatchSelectWidth={220}
        notFoundContent="未找到部门"
        options={deptSelectOptions}
        optionRender={({ data }) => (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate" title={data.value}>{data.label}</span>
            <span className="shrink-0 tabular-nums text-slate-500">{data.count} 家</span>
          </div>
        )}
      />
      <Select
        showSearch
        optionFilterProp="label"
        aria-label="选择销售负责人"
        value={selectedOwner}
        onChange={(value) => setSelectedOwner(value || '全部人员')}
        className="w-full min-w-0 md:w-28 xl:w-36"
        popupMatchSelectWidth={200}
        notFoundContent="未找到负责人"
        options={ownerSelectOptions}
        optionRender={({ data }) => (
          <div className="flex items-center justify-between gap-2 text-xs">
            {data.value === '全部人员'
              ? <span>全部人员</span>
              : <AvatarChip name={data.label} showName size="sm" />}
            <span className="shrink-0 tabular-nums text-slate-500">{data.count} 家</span>
          </div>
        )}
      />
    </div>
  );

  const mineToggle = mine && (
    <button
      type="button"
      aria-pressed={mineOnly}
      onClick={() => {
        if (mineOnly) return resetScope();
        setSelectedDept(getCustomerDept(mine) || '全公司');
        setSelectedOwner(ownerKey(mine));
      }}
      className={`h-9 shrink-0 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors md:h-8 ${focusRing} ${
        mineOnly
          ? 'border-[#C7D8FE] bg-[#EEF3FF] text-[#1B44B0]'
          : 'border-[#CBD5E1] bg-white text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]'
      }`}
    >
      只看我的
    </button>
  );

  const resetScopeButton = isScopedView && (
    <button
      type="button"
      title="重置部门和负责人"
      aria-label="重置部门和负责人"
      onClick={resetScope}
      className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#EEF3FF] hover:text-[#2356D8] ${focusRing}`}
    >
      <RotateCcw className="h-3.5 w-3.5" />
      <span className="md:hidden xl:inline">重置</span>
    </button>
  );

  const projectLink = (
    <button
      type="button"
      onClick={openProjects}
      className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md text-xs font-medium tabular-nums text-[#2356D8] hover:text-[#1B44B0] hover:underline ${focusRing}`}
    >
      {totalScopedProjects} 个在跟项目
      <ArrowUpRight className="h-3.5 w-3.5" />
    </button>
  );

  const tierFilter = (
    <SegmentedTabs
      layoutId="customer-op-tier"
      value={activeTier}
      onChange={setActiveTier}
      className={isMobile
        ? '!grid w-full grid-cols-5 [&>button]:!px-0 [&>button>span:last-child]:flex-col [&>button>span:last-child]:gap-1'
        : '!flex-nowrap [&>button]:!px-2'}
      options={tierOptions}
    />
  );

  const teamButton = showTeamAction && (
    <button
      type="button"
      disabled={!filtered.length || loadState !== 'ready'}
      title={selectedCustomers.length ? '转入铁三角' : '请先勾选客户'}
      onClick={handleBatchPromoteIronTriangle}
      className="oa-btn-ghost h-9 shrink-0 whitespace-nowrap px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-60 md:h-8"
    >
      <ArrowRightLeft className="h-3.5 w-3.5" />
      转入铁三角{selectedCustomers.length > 0 && ` (${selectedCustomers.length})`}
    </button>
  );

  if (loadState === 'loading' && !effectiveVisibleCustomers.length && !promoteOpen) {
    return <PageSkeleton variant={isMobile ? 'cards' : 'dashboard'} />;
  }

  return (
    <PageShell className="min-w-0 pb-1 [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      {effectiveVisibleCustomers.length > 0 && (
        <FilterToolbar className="flex flex-col gap-2 md:flex-row md:items-center">
          {isMobile ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setMobileScopeOpen((v) => !v)}
                  aria-label={`选择部门和负责人，当前${scopeLabelText}`}
                  aria-expanded={mobileScopeOpen}
                  className={`flex h-9 min-w-0 items-center gap-1.5 rounded-lg border px-2 text-xs transition-colors ${
                    mobileScopeOpen || isScopedView
                      ? 'border-[#C7D8FE] bg-[#EEF3FF] text-[#1B44B0]'
                      : 'border-[#CBD5E1] text-slate-700'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{scopeLabelText}</span>
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${mobileScopeOpen ? 'rotate-180' : ''}`} />
                </button>
                {mineToggle}
                {projectLink}
              </div>
              <AnimatePresence initial={false}>
                {mobileScopeOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={panelTransition}
                    className="overflow-hidden"
                  >
                    <div className="flex items-center gap-1 py-1">
                      {scopeSelectors}
                      {resetScopeButton}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          ) : (
            <>
              <Users className="hidden h-4 w-4 shrink-0 text-[#2356D8] lg:block" />
              {scopeSelectors}
              {mineToggle}
              {resetScopeButton}
              <div className="ml-auto flex shrink-0 items-center gap-3">
                {projectLink}
                <span className="h-4 w-px bg-[#E2E8F0]" />
                {periodControl}
              </div>
            </>
          )}
        </FilterToolbar>
      )}

      {scopedCustomers.length > 0 && (isMobile ? (
        <div className="mx-3 mt-3 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white sm:mx-4">
          <div className="flex items-center justify-between gap-2 px-2.5 py-2">
            <button
              type="button"
              onClick={() => setMobileBoardOpen((v) => !v)}
              aria-expanded={mobileBoardOpen}
              className="flex min-h-9 min-w-0 items-center gap-1 rounded-lg text-xs font-semibold text-slate-800 active:text-[#2356D8]"
            >
              <span className="truncate">{scopedCustomers.length} 家客户</span>
              <span className="shrink-0 font-medium text-[#2356D8]">概览</span>
              <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-[#2356D8] transition-transform ${mobileBoardOpen ? 'rotate-180' : ''}`} />
            </button>
            {periodControl}
          </div>
          <AnimatePresence initial={false}>
            {mobileBoardOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={panelTransition}
                className="overflow-hidden"
              >
                <div className="px-2.5 pb-2">
                  <SegmentedTabs
                    layoutId="cus-op-mobile-board"
                    value={mobileBoardTab}
                    onChange={(v) => setMobileBoardTab(v as typeof mobileBoardTab)}
                    className="w-full !flex-nowrap [&>button]:flex-1"
                    options={[
                      { value: 'tier', label: '分层' },
                      { value: 'trend', label: canUnmaskAmount ? '趋势与分布' : '分布' },
                      { value: 'ka', label: '铁三角' },
                    ]}
                  />
                </div>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={mobileBoardTab}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={panelTransition}
                    className="[&>section]:rounded-none [&>section]:border-0 [&>section]:shadow-none"
                  >
                    {mobileBoardTab === 'tier' && tierBoardCard}
                    {mobileBoardTab === 'trend' && trendBoardCard}
                    {mobileBoardTab === 'ka' && kaBoardCard}
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 px-4 pt-3 lg:px-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.16fr)_minmax(316px,0.95fr)] xl:gap-3.5">
          {tierBoardCard}
          {trendBoardCard}
          {kaBoardCard}
        </div>
      ))}

      <DataTableCard className="!overflow-clip">
        <FilterToolbar className="sticky top-0 z-20 flex min-w-0 flex-wrap items-center gap-2 !px-3 sm:!px-4 md:flex-nowrap">
          {!isMobile && (
            <>
              {width >= 1200 ? tierFilter : (
                <Select
                  aria-label="客户层级"
                  value={activeTier}
                  onChange={setActiveTier}
                  className="w-28 shrink-0"
                  options={tierOptions.map((t) => ({ value: t.value, label: `${t.label} · ${t.count}` }))}
                />
              )}
              {width >= (showErp && showTeamAction ? 1440 : 1280) ? (
                <SegmentedTabs
                  layoutId="customer-op-lens"
                  value={tableLens}
                  onChange={(value) => setTableLens(value as TableLens)}
                  className="!flex-nowrap shrink-0 [&>button]:!px-2"
                  options={[...LENS_OPTIONS]}
                />
              ) : (
                <Select
                  aria-label="表格视图"
                  value={tableLens}
                  onChange={(value) => setTableLens(value as TableLens)}
                  className="w-28 shrink-0"
                  options={[...LENS_OPTIONS]}
                />
              )}
            </>
          )}
          <div
            ref={searchBox}
            role="search"
            aria-label="搜索客户和负责人"
            className="min-w-0 flex-1 md:ml-auto md:min-w-[138px] md:max-w-56"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && keyword && !event.nativeEvent.isComposing) {
                event.stopPropagation();
                setKeyword('');
                searchBox.current?.querySelector('input')?.focus();
              }
            }}
          >
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜客户 / 负责人"
              widthClass="w-full"
              className="[&_button]:!right-1 [&_button]:!h-6 [&_button]:!w-6"
            />
          </div>
          {!isMobile && showErp && (
            <button
              type="button"
              disabled
              title="ERP 客户核对未接通"
              className="oa-btn-ghost !hidden h-8 shrink-0 px-2 text-xs whitespace-nowrap xl:!inline-flex"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
              ERP 未接通
            </button>
          )}
          {!isMobile && teamButton}
          <button
            type="button"
            onClick={() => {
              setActiveCustomerId(null);
              setCreateOpen(true);
            }}
            className="oa-btn-brand h-9 shrink-0 whitespace-nowrap px-3 text-xs md:h-8"
          >
            <Plus className="h-3.5 w-3.5" />
            新增客户
          </button>
          {isMobile && <div className="flex w-full min-w-0">{tierFilter}</div>}
        </FilterToolbar>

        <span className="sr-only" role="status">
          {activeCustomer
            ? `正在打开${activeCustomer.name}的客户 360°`
            : loadState === 'loading'
              ? '客户更新中'
              : loadState === 'ready' && `找到 ${filtered.length} 家客户，已选 ${selectedCustomers.length} 家`}
        </span>
        {isMobile && selectedCustomers.length > 0 && showTeamAction && (
          <div className="flex items-center justify-between gap-2 border-b border-[#C7D8FE] bg-[#EEF3FF] px-3 py-2">
            <button type="button" onClick={() => setSelectedIds([])} className="h-9 text-xs text-[#1B44B0]">
              取消选择
            </button>
            {teamButton}
          </div>
        )}

        {loadState === 'error' ? (
          <div role="alert">
            <EmptyState
              icon={<AlertCircle className="h-5 w-5 text-[#B45309]" />}
              title="客户加载失败"
              action={
                <button type="button" onClick={() => setReloadSeq((n) => n + 1)} className="oa-btn-ghost h-9 text-xs">
                  <RefreshCw className="h-3.5 w-3.5" />
                  重新加载
                </button>
              }
            />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-5 w-5 text-[#2356D8]" />}
            title={hasFilters ? '没有符合条件的客户' : '暂无客户'}
            action={hasFilters && (
              <button type="button" onClick={resetFilters} className="oa-btn-ghost h-9 text-xs">
                <RotateCcw className="h-3.5 w-3.5" />
                清空筛选
              </button>
            )}
          />
        ) : isMobile ? (
          <div className="divide-y divide-[#EDF2F7]">
            {filtered.map((c) => {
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
              const isSelected = selectedSet.has(c.id);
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
                  <div className="flex items-start gap-1.5">
                    {showTeamAction && <div className="-ml-2 -mt-1.5">{selectCustomer(c)}</div>}
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-semibold text-slate-900">{c.name}</div>
                    </div>
                    {renderTierPill(c.tier)}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                    {c.isIronTriangle && <IronTriangleBadge compact title={c.ironTriangleAdmissionNote || '铁三角'} />}
                    {c.isMspClient && <MspBadge compact />}
                    {industryText && <span className="truncate">{industryText}</span>}
                    {c.lifecycleStatus && <span>{c.lifecycleStatus}</span>}
                    <span className="whitespace-nowrap tabular-nums">
                      {cusContractCnt} 单{cusRenewCnt > 0 ? ` · 续费 ${cusRenewCnt} 单` : ''}
                    </span>
                  </div>

                  <div className="mt-2.5 grid grid-cols-[1.1fr_1fr_1fr] gap-1.5 rounded-lg bg-[#F8FAFC] px-2 py-2 tabular-nums">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500">{periodLabel} 产值</div>
                      <div className="mt-0.5 break-all font-semibold text-slate-900">
                        {canUnmaskAmount ? `¥${actual.toFixed(2)}万` : '***'}
                      </div>
                      {canUnmaskAmount && base > 0 && (
                        <div
                          className={`mt-0.5 text-[11px] font-semibold ${
                            yoyRate === 0 ? 'text-slate-500' : yoyPositive ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                          }`}
                        >
                          同比 {yoyRate > 0 ? '+' : ''}{yoyRate.toFixed(1)}%
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500">目标达成</div>
                      <div
                        className={`mt-0.5 font-bold ${
                          !canUnmaskAmount || selectedTarget <= 0
                            ? 'text-slate-500'
                            : targetPct >= 100
                            ? 'text-[#0F8A5F]'
                            : targetPct >= 80
                            ? 'text-[#2356D8]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {!canUnmaskAmount ? '***' : selectedTarget > 0 ? `${targetPct}%` : '未定标'}
                      </div>
                      {canUnmaskAmount && selectedTarget > 0 && (
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEF5]">
                          <div
                            className={`h-full rounded-full ${
                              targetPct >= 100
                                ? 'bg-[#0F8A5F]'
                                : targetPct >= 80
                                ? 'bg-[#2356D8]'
                                : 'bg-[#D97706]'
                            }`}
                            style={{ width: `${Math.min(100, targetPct)}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[11px] text-slate-500">商机动态</div>
                      <div className="mt-1 inline-flex flex-wrap justify-end gap-1 text-[11px] font-semibold">
                        <span
                          className={`rounded px-1 py-0.5 ${
                            activeCnt > 0
                              ? 'bg-[#EEF3FF] text-[#1D46B8]'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          跟{activeCnt}
                        </span>
                        <span
                          className={`rounded px-1 py-0.5 ${
                            winCnt > 0
                              ? 'bg-emerald-50 text-[#0F8A5F]'
                              : 'bg-slate-100 text-slate-500'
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

                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex min-w-0 items-center gap-1.5 [&>span]:min-w-0">
                        <AvatarChip name={c.salesOwner} showName size="sm" />
                        {(c.preSalesOwner || c.afterSalesOwner) && (
                          <span className="truncate text-[11px] text-slate-500">
                            {[c.preSalesOwner, c.afterSalesOwner].filter(Boolean).join(' / ')}
                          </span>
                        )}
                      </div>
                      {c.lastVisitAt && (
                        <div className="text-[11px] tabular-nums text-slate-500">最近拜访 {c.lastVisitAt}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`查看${c.name}的客户 360°`}
                      aria-haspopup="dialog"
                      onClick={(event) => {
                        event.stopPropagation();
                        setActiveCustomerId(c.id);
                      }}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-3 text-xs font-semibold text-[#1B44B0] active:bg-[#DCE7FF]"
                    >
                      {activeCustomerId === c.id
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : <Eye className="h-3.5 w-3.5" />}
                      360°
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            ref={tableScroll}
            tabIndex={0}
            role="region"
            aria-label="客户列表"
            className="overflow-x-auto focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-[#2356D8]"
          >
            <table
              aria-label="客户运营明细"
              className={`oa-table w-full text-xs ${
                tableLens === 'wide' ? 'min-w-[1380px]' : 'xl:min-w-[900px]'
              }`}
            >
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                  {showTeamAction && (
                    <th scope="col" className="w-11 pl-2 pr-1">
                      <label className="inline-flex h-8 w-8 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          aria-label="全选当前筛选结果"
                          ref={(node) => {
                            if (node) node.indeterminate = selectedCustomers.length > 0 && !allSelected;
                          }}
                          checked={allSelected}
                          onChange={(event) => setSelectedIds(event.target.checked ? filtered.map((c) => c.id) : [])}
                          className={`h-4 w-4 cursor-pointer ${focusRing}`}
                        />
                      </label>
                    </th>
                  )}
                  <SortableTh
                    label="客户名称"
                    sortKey="name"
                    sortState={sortState}
                    onSort={(k) => setSortState((s) => cycleSort(s, k))}
                    className={`min-w-40 px-2 py-2.5 lg:px-2.5 ${pinCustomer ? 'sticky left-0 z-10 bg-[#F8FAFC]' : ''}`}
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
                      <th className="whitespace-nowrap px-2.5 py-2.5 text-right">{year - 2} (万)</th>
                      <th className="whitespace-nowrap px-2.5 py-2.5 text-right">{year - 1} (万)</th>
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
                {filtered.map((c) => {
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
                  const sparkline = canUnmaskAmount ? (
                    <div role="img" aria-label={`近三年产值 ${previous2.toFixed(1)}、${previous.toFixed(1)}、${current.toFixed(1)} 万元`}>
                      <Sparkline
                        data={[previous2, previous, current]}
                        color={current === previous ? '#64748B' : current > previous ? '#0F8A5F' : '#DC2626'}
                        width={68}
                        height={22}
                      />
                    </div>
                  ) : '***';
                  const { actual, target: selectedTarget } = customerPeriod(c, key);
                  const comparisonTarget = customerPeriod(
                    c,
                    period === 'year' ? periodKey(month, 'quarter') : String(year)
                  ).target;
                  const targetPct = safePercent(actual, selectedTarget);
                  const yoyPositive = yoyRate >= 0;

                  const oppMeter = (
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums">
                      <span
                        title="跟单中"
                        className={`rounded-md px-1.5 py-0.5 ring-1 ring-inset ${
                          activeCnt > 0
                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                            : 'bg-slate-50 text-slate-500 ring-slate-200/70'
                        }`}
                      >
                        跟 {activeCnt}
                      </span>
                      <span
                        title="已签约"
                        className={`rounded-md px-1.5 py-0.5 ring-1 ring-inset ${
                          winCnt > 0
                            ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                            : 'bg-slate-50 text-slate-500 ring-slate-200/70'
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
                    ) : yoyRate === 0 ? (
                      <span className="text-slate-500">0.0%</span>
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
                    !canUnmaskAmount ? '***' : selectedTarget > 0 ? (
                      <div className="flex items-center gap-2">
                        <BulletBar
                          value={targetPct}
                          target={100}
                          color={
                            targetPct >= 100
                              ? '#0F8A5F'
                              : targetPct >= 80
                              ? '#2356D8'
                              : '#D97706'
                          }
                          height={7}
                        />
                        <span
                          className={`min-w-10 shrink-0 text-right font-semibold tabular-nums ${
                            targetPct >= 100
                              ? 'text-[#0F8A5F]'
                              : targetPct >= 80
                              ? 'text-[#2356D8]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {targetPct}%
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-500">未定标</span>
                    );

                  return (
                    <tr
                      key={c.id}
                      onClick={() => setActiveCustomerId(c.id)}
                      className={`oa-row group cursor-pointer focus-within:bg-[#F5F8FF] ${selectedSet.has(c.id) ? 'oa-row-selected' : ''}`}
                    >
                      {showTeamAction && (
                        <td className="w-11 pl-2 pr-1" onClick={(event) => event.stopPropagation()}>
                          {selectCustomer(c)}
                        </td>
                      )}
                      <td className={`max-w-[260px] px-2 py-2.5 lg:px-2.5 lg:py-3 ${
                        pinCustomer
                          ? `sticky left-0 z-[1] shadow-[1px_0_0_#E2E8F0] group-hover:bg-[#F5F8FF] ${selectedSet.has(c.id) ? 'bg-[#EEF3FF]' : 'bg-white'}`
                          : ''
                      }`}>
                        <button
                          type="button"
                          aria-label={`查看${c.name}的客户 360°`}
                          aria-haspopup="dialog"
                          onClick={(event) => {
                            event.stopPropagation();
                            setActiveCustomerId(c.id);
                          }}
                          title={c.name}
                          className={`block max-w-full truncate rounded text-left text-[13px] font-semibold text-slate-900 transition-colors group-hover:text-[#2356D8] focus-visible:text-[#2356D8] ${focusRing}`}
                        >
                          {activeCustomerId === c.id && <Loader2 className="mr-1 inline-block h-3.5 w-3.5 animate-spin text-[#2356D8]" />}
                          {c.name}
                        </button>
                        <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] text-slate-500">
                          {c.isIronTriangle && <IronTriangleBadge compact title={c.ironTriangleAdmissionNote || '铁三角'} />}
                          {c.isMspClient && <MspBadge compact />}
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
                            <div className="tabular-nums text-[11px] text-slate-500">
                              {c.relationshipLevel || '—'} · {cusContractCnt}单
                              {cusRenewCnt > 0 ? ` / ${cusRenewCnt}续` : ''}
                            </div>
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 lg:table-cell">
                            {oppMeter}
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 xl:table-cell">
                            {sparkline}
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
                            {sparkline}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-500">
                            {canUnmaskAmount ? previous2.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-600">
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
                          <td title={c.workPlanSummary || undefined} className="max-w-[240px] px-2.5 py-3 text-slate-600 lg:max-w-[340px]">
                            <span className="line-clamp-2 break-words">{c.workPlanSummary || '暂无计划'}</span>
                          </td>
                          <td className="whitespace-nowrap pl-2 pr-4 py-3 text-right tabular-nums text-slate-500 lg:pl-2.5 lg:pr-5">
                            {c.lastVisitAt || '—'}
                          </td>
                        </>
                      )}

                      {tableLens === 'wide' && (
                        <>
                          <td className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-3">
                            <div className="font-medium text-slate-700">
                              {c.lifecycleStatus || '—'}
                            </div>
                            <div className="tabular-nums text-[11px] text-slate-500">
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
                          <td title={c.workPlanSummary || undefined} className="max-w-[220px] truncate border-l border-[#EDF2F7] px-2.5 py-3 text-slate-600">
                            {c.workPlanSummary || '—'}
                          </td>
                          <td className="whitespace-nowrap pl-2.5 pr-4 py-3 text-right tabular-nums text-slate-500">
                            {c.lastVisitAt || '—'}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {loadState !== 'error' && (
          <TableFooter
            total={scopedCustomers.length}
            filteredTotal={filtered.length}
            selectedCount={isMobile ? 0 : selectedCustomers.length}
            extraRight={
              <>
                {loadState === 'loading' && (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    更新中
                  </span>
                )}
                {filtered.length > 0 && (
                  <span>
                    {annualOutput ? year : periodLabel} 产值合计
                    <strong className="ml-2 tabular-nums text-slate-800">
                      {canUnmaskAmount
                        ? `¥${filteredOutput.toLocaleString('zh-CN', {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          })}万`
                        : '***'}
                    </strong>
                  </span>
                )}
              </>
            }
          />
        )}
      </DataTableCard>

      <Modal
        open={promoteOpen}
        onClose={closePromote}
        title={`转入铁三角（${selectedCustomers.length} 家）`}
        icon={<ArrowRightLeft className="h-4 w-4" />}
        footer={
          <>
            <button
              type="button"
              disabled={promoteSubmitting}
              onClick={closePromote}
              className="oa-btn-ghost h-9 min-w-20 text-xs disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={promoteSubmitting || !selectedCustomers.length || staffState !== 'ready' || loadState !== 'ready'}
              onClick={confirmPromoteIronTriangle}
              className="oa-btn-brand h-9 min-w-24 text-xs disabled:cursor-not-allowed disabled:opacity-60"
            >
              {promoteSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {promoteSubmitting ? '提交中…' : '确认转入'}
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs" aria-busy={promoteSubmitting}>
          {selectedCustomers.length > 0 && (
            <ul
              aria-label="已选客户与销售负责人"
              tabIndex={selectedCustomers.length > 3 ? 0 : undefined}
              className="max-h-32 divide-y divide-[#EDF2F7] overflow-y-auto border-b border-[#E2E8F0] pb-1"
            >
              {selectedCustomers.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 py-2 first:pt-0">
                  <span className="break-words font-medium text-slate-800">{c.name}</span>
                  <span className="shrink-0 text-slate-600">{c.salesOwner}</span>
                </li>
              ))}
            </ul>
          )}
          <div>
            <label htmlFor="crm-admission" className="mb-1.5 block font-medium text-slate-700">准入依据</label>
            <Select
              id="crm-admission"
              className="w-full"
              disabled={promoteSubmitting}
              value={promoteNote}
              onChange={setPromoteNote}
              options={ADMISSION_OPTIONS}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { id: 'crm-presales', label: '售前专家', value: promotePreSales, setValue: setPromotePreSales },
              { id: 'crm-delivery', label: '交付 / 服务经理', value: promoteAfterSales, setValue: setPromoteAfterSales },
            ].map(({ id, label, value, setValue }) => (
              <div key={id}>
                <label htmlFor={id} className="mb-1.5 block font-medium text-slate-700">
                  {label} <span className="text-[#DC2626]" aria-hidden="true">*</span>
                </label>
                <Select<string>
                  id={id}
                  className="w-full"
                  aria-required="true"
                  showSearch
                  optionFilterProp="label"
                  placeholder={staffState === 'loading' ? '正在加载人员…' : '请选择'}
                  loading={staffState === 'loading'}
                  disabled={promoteSubmitting || staffState !== 'ready'}
                  status={!value && promoteError ? 'error' : undefined}
                  value={value || undefined}
                  onChange={(next) => {
                    setValue(next);
                    setPromoteError('');
                  }}
                  options={teamOptions}
                  notFoundContent="未找到人员"
                />
              </div>
            ))}
          </div>
          {(staffState === 'error' || (staffState === 'ready' && !teamOptions.length)) && (
            <div role="alert" className="flex items-center justify-between gap-2 text-[#B45309]">
              <span>{staffState === 'error' ? '人员名单加载失败' : '暂无可选人员'}</span>
              {remote && (
                <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => setStaffRetry((n) => n + 1)}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  重新加载
                </button>
              )}
            </div>
          )}
          <div>
            <label htmlFor="crm-annual-target" className="mb-1.5 block font-medium text-slate-700">
              年度产值目标（万元）
            </label>
            <InputNumber
              id="crm-annual-target"
              className="!w-full tabular-nums"
              min={0}
              step={50}
              value={promoteTargetWan}
              disabled={promoteSubmitting}
              onChange={(val) => setPromoteTargetWan(val)}
              placeholder="留空或填 0 保留原目标"
            />
          </div>
          {promoteError && <div role="alert" className="break-words text-[#DC2626]">{promoteError}</div>}
          {loadState === 'error' && <div role="alert" className="text-[#DC2626]">客户更新失败，请关闭后重新加载</div>}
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
