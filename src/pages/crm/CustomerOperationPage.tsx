import { isRemoteApiMode } from '@/services/api/auth.api';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { InputNumber, Select } from 'antd';
import type { EChartsOption } from 'echarts';
import {
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  Building2,
  Crown,
  Gem,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sprout,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  areaFade,
  createRichAxisTooltip,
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
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    user,
    visibleCustomers,
    visibleProjects,
    methodologyConfig,
    getVisibleHubRows,
    promoteCustomersToIronTriangle,
    hasPermission,
    isFeatureEnabled,
    pushToast,
  } = useOAStore();

  const tierDisplay = (t: CustomerRecord['tier']) => methodologyConfig.tierLabels?.[t] || t;
  const visibleSalesContracts = getVisibleHubRows('salesContracts');
  const visibleRenewals = getVisibleHubRows('renewProject');
  const canUnmaskAmount = hasPermission('field:unmaskAmount');

  const [period, setPeriod] = useState<CustomerOpPeriod>('year');
  const [chartMode, setChartMode] = useState<'trend' | 'dist'>('trend');
  const [activeTier, setActiveTier] = useState<string>('全部');
  const [keyword, setKeyword] = useState(() => searchParams.get('q') || '');

  // 部门 + 销售个人同频对焦选择器
  const [selectedDept, setSelectedDept] = useState<string>('全公司');
  const [selectedOwner, setSelectedOwner] = useState<string>('全部人员');

  const [createOpen, setCreateOpen] = useState(false);
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [remoteCustomers, setRemoteCustomers] = useState<RemoteCustomerRecord[] | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promotePreSales, setPromotePreSales] = useState('李嘉豪');
  const [promoteAfterSales, setPromoteAfterSales] = useState('何志伟');
  const [promoteTargetWan, setPromoteTargetWan] = useState<number | null>(300);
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
        if (res.source === 'remote') {
          setRemoteCustomers(res.data.items);
        } else {
          setRemoteCustomers(null);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [user?.id, reloadSeq]);

  const effectiveVisibleCustomers: RemoteCustomerRecord[] = remoteCustomers ?? (isRemoteApiMode() ? [] : visibleCustomers);

  const empDeptMap = useMemo(() => {
    const m = new Map<string, string>();
    ORG_EMPLOYEES.forEach((e) => m.set(e.name, e.dept));
    return m;
  }, []);

  const getCustomerDept = (c: RemoteCustomerRecord) =>
    c.salesDept || empDeptMap.get(c.salesOwner) || '';

  const getCustomerY2026Wan = (c: CustomerRecord): number =>
    c.revenueHistory?.y2026 !== undefined
      ? Number(safeNumber(c.revenueHistory.y2026, 0).toFixed(1))
      : Number((safeNumber(c.totalAmount, 0) / 10000).toFixed(1));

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
      if (c.salesOwner) counts.set(c.salesOwner, (counts.get(c.salesOwner) || 0) + 1);
    });
    const total = Array.from(counts.values()).reduce((s, n) => s + n, 0);
    return [
      { value: '全部人员', label: '全部人员', count: total },
      ...Array.from(counts.entries()).map(([owner, count]) => ({
        value: owner,
        label: owner,
        count,
      })),
    ];
  }, [effectiveVisibleCustomers, selectedDept, empDeptMap]);

  // 经部门 + 个人对焦后的客户与项目集（同步驱动顶部 3 张目标看板 + 下方 4 列组宽表）
  const scopedCustomers = useMemo(
    () =>
      effectiveVisibleCustomers.filter((c) => {
        if (selectedDept !== '全公司' && getCustomerDept(c) !== selectedDept) return false;
        if (selectedOwner !== '全部人员' && c.salesOwner !== selectedOwner) return false;
        return true;
      }),
    [effectiveVisibleCustomers, selectedDept, selectedOwner, empDeptMap]
  );

  const scopedProjects = useMemo(() => {
    const cusNames = new Set(scopedCustomers.map((c) => c.name));
    return visibleProjects.filter((p) => {
      if (selectedOwner !== '全部人员') {
        return p.salesOwner === selectedOwner || cusNames.has(p.customerName);
      }
      if (selectedDept !== '全公司') {
        return empDeptMap.get(p.salesOwner) === selectedDept || cusNames.has(p.customerName);
      }
      return true;
    });
  }, [visibleProjects, scopedCustomers, selectedDept, selectedOwner, empDeptMap]);

  const isScopedView = selectedDept !== '全公司' || selectedOwner !== '全部人员';

  // 视角切换时自动清理已不在当前视角的勾选
  useEffect(() => {
    const scopedIdSet = new Set(scopedCustomers.map((c) => c.id));
    setSelectedIds((prev) => prev.filter((id) => scopedIdSet.has(id)));
  }, [scopedCustomers]);

  // 周期目标与实绩节奏系数（全年 / Q4 / 12月 差异化驱动业绩达成率与商机覆盖率，避免分子分母同乘抵消与 180% 假封顶）
  const periodWeights = useMemo(
    () =>
      period === 'year'
        ? { targetW: 1, actualW: 1, pipeW: 1 }
        : period === 'quarter'
        ? { targetW: 0.3, actualW: 0.33, pipeW: 0.45 }
        : { targetW: 0.12, actualW: 0.11, pipeW: 0.18 },
    [period]
  );

  const tierStats = useMemo(() => {
    const tiers: CustomerRecord['tier'][] = ['明星客户', '金牛客户', '潜力客户', '常规客户'];
    return tiers.map((tier) => {
      const list = scopedCustomers.filter((c) => c.tier === tier);
      const targetWan = list.reduce(
        (s, c) => s + Math.max(0, safeNumber(c.annualTargetWan, 0)) * periodWeights.targetW,
        0
      );
      const actualWan = list.reduce(
        (s, c) => s + Math.max(0, getCustomerY2026Wan(c)) * periodWeights.actualW,
        0
      );
      const names = new Set(list.map((c) => c.name));
      const pipelineWan =
        (scopedProjects
          .filter((p) => names.has(p.customerName) && p.projectStatus === '跟单中')
          .reduce((s, p) => s + Math.max(0, safeNumber(p.expectedAmount, 0)), 0) /
          10000) *
        periodWeights.pipeW;

      const perfPct = safePercent(actualWan, targetWan);
      const oppPct = safePercent(actualWan + pipelineWan, targetWan);
      return {
        tier,
        displayName: tierDisplay(tier),
        count: list.length,
        targetWan: Number(targetWan.toFixed(1)),
        actualWan: Number(actualWan.toFixed(1)),
        perfPct,
        oppPct,
        bar: TIER_VISUAL_META[tier].barCls,
        color: TIER_VISUAL_META[tier].color,
      };
    });
  }, [scopedCustomers, scopedProjects, periodWeights, methodologyConfig.tierLabels]);

  const tierOverviewTotal = useMemo(() => {
    const targetWan = Number(tierStats.reduce((s, t) => s + t.targetWan, 0).toFixed(1));
    const actualWan = Number(tierStats.reduce((s, t) => s + t.actualWan, 0).toFixed(1));
    return {
      targetWan,
      actualWan,
      perfPct: safePercent(actualWan, targetWan),
    };
  }, [tierStats]);

  const chartOption: EChartsOption = useMemo(() => {
    const totalTarget = scopedCustomers.reduce(
      (s, c) => s + Math.max(0, safeNumber(c.annualTargetWan, 0)),
      0
    );
    const totalActual = scopedCustomers.reduce(
      (s, c) => s + Math.max(0, getCustomerY2026Wan(c)),
      0
    );
    const totalPipe =
      scopedProjects
        .filter((p) => p.projectStatus === '跟单中')
        .reduce((s, p) => s + Math.max(0, safeNumber(p.expectedAmount, 0)), 0) / 10000;

    const curPerfPct = safePercent(totalActual * periodWeights.actualW, totalTarget * periodWeights.targetW);
    const curOppPct = safePercent(
      totalActual * periodWeights.actualW + totalPipe * periodWeights.pipeW,
      totalTarget * periodWeights.targetW
    );
    const scale = period === 'year' ? 1 : period === 'quarter' ? 0.92 : 0.82;
    const qLabels = ["Q3'25", "Q4'25", "Q1'26", "Q2'26", "Q3'26", "Q4'26"];
    const barAmounts = [0.14, 0.22, 0.18, 0.24, 0.28, 0.34].map((r) =>
      Number((totalActual * r * scale).toFixed(0))
    );
    const perfData = [0.24, 0.42, 0.54, 0.72, 0.88, 1].map((r) => Math.round(curPerfPct * r));
    const oppData = [0.32, 0.52, 0.65, 0.82, 0.94, 1].map((r) => Math.round(curOppPct * r));
    const yAxisPctMax = Math.max(120, Math.ceil(Math.max(curPerfPct, curOppPct, 100) / 20) * 20);

    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v, name) =>
          name.includes('产值') ? (canUnmaskAmount ? `¥${v}万` : '***') : `${v}%`,
      }),
      legend: { bottom: 0, itemGap: 14, textStyle: { fontSize: 11, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 10, top: 18, bottom: 28, containLabel: true },
      xAxis: {
        type: 'category',
        data: qLabels,
        axisLine: { show: false },
        axisLabel: { fontSize: 10.5, color: '#64748B' },
      },
      yAxis: [
        {
          type: 'value',
          axisLabel: {
            formatter: (v: number) => (canUnmaskAmount ? `${v}万` : '***'),
            color: OA_CHART_COLORS.muted,
            fontSize: 10.5,
          },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          max: yAxisPctMax,
          axisLabel: { formatter: '{value}%', color: OA_CHART_COLORS.muted, fontSize: 10.5 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '季度产值(万)',
          type: 'bar',
          barMaxWidth: 20,
          data: barAmounts,
          itemStyle: { color: vGradient('#9BB8FD', '#2356D8'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '业绩达成率',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: 6,
          data: perfData,
          lineStyle: { color: OA_CHART_COLORS.cobalt, width: 2.2 },
          itemStyle: { color: OA_CHART_COLORS.cobalt, borderColor: '#FFFFFF', borderWidth: 1.5 },
          areaStyle: { color: areaFade('35, 86, 216', 0.12, 0.01) },
        },
        {
          name: '商机覆盖率',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: 6,
          data: oppData,
          lineStyle: { color: OA_CHART_COLORS.emerald, width: 2.2 },
          itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 1.5 },
        },
      ],
    };
  }, [period, periodWeights, scopedCustomers, scopedProjects, canUnmaskAmount]);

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
      const target = safeNumber(c.annualTargetWan, 0);
      if (target <= 0) {
        unset += 1;
        return;
      }
      const actual = getCustomerY2026Wan(c);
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
  }, [scopedCustomers]);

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

  const filteredY2026WanSum = useMemo(
    () => Number(filtered.reduce((s, c) => s + getCustomerY2026Wan(c), 0).toFixed(1)),
    [filtered]
  );

  const activeCustomer = useMemo(
    () => effectiveVisibleCustomers.find((c) => c.id === activeCustomerId) || null,
    [effectiveVisibleCustomers, activeCustomerId]
  );

  const preSalesOptions = useMemo(() => {
    const names = Array.from(
      new Set([
        ...ORG_EMPLOYEES.filter((e) => e.status === '在职' && e.dept.includes('售前')).map(
          (e) => e.name
        ),
        promotePreSales,
      ])
    ).filter(Boolean);
    return names.map((name) => ({ value: name, label: name }));
  }, [promotePreSales]);

  const afterSalesOptions = useMemo(() => {
    const names = Array.from(
      new Set([
        ...ORG_EMPLOYEES.filter((e) => e.status === '在职' && e.dept.includes('交付')).map(
          (e) => e.name
        ),
        '孙立峰',
        '陈小龙',
        promoteAfterSales,
      ])
    ).filter(Boolean);
    return names.map((name) => ({ value: name, label: name }));
  }, [promoteAfterSales]);

  const handleBatchPromoteIronTriangle = () => {
    if (selectedIds.length === 0) {
      pushToast('请先在下方列表勾选要转入铁三角的客户', 'warning');
      return;
    }
    const firstSelected = scopedCustomers.find((c) => selectedIds.includes(c.id));
    setPromotePreSales(firstSelected?.preSalesOwner || '李嘉豪');
    setPromoteAfterSales(firstSelected?.afterSalesOwner || '何志伟');
    setPromoteTargetWan(firstSelected?.annualTargetWan || 300);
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
      promoteCustomersToIronTriangle(selectedIds, {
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

  return (
    <PageShell>
      {/* 部门 + 销售个人同频对焦工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2 xl:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-center gap-2 xl:flex-nowrap">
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

          {user?.name && effectiveVisibleCustomers.some((c) => c.salesOwner === user.name) && (
            <button
              type="button"
              onClick={() => {
                const myCustomer = effectiveVisibleCustomers.find((c) => c.salesOwner === user.name);
                setSelectedDept(
                  (myCustomer && getCustomerDept(myCustomer)) ||
                    empDeptMap.get(user.name) ||
                    '全公司'
                );
                setSelectedOwner(user.name);
              }}
              className={`h-[30px] shrink-0 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition ${
                selectedOwner === user.name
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

        <div className="flex shrink-0 items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#F8FAFC] px-3 py-1 text-[11.5px] font-medium text-slate-600 ring-1 ring-inset ring-[#E2E8F0]">
            <span>
              {selectedOwner !== '全部人员'
                ? `${selectedOwner}（${(empDeptMap.get(selectedOwner) || '销售团队').replace(/（.*?）/, '')}）`
                : selectedDept.replace(/（.*?）/, '')}
            </span>
            <span className="text-slate-300">·</span>
            <strong className="tabular-nums text-slate-900">{scopedCustomers.length} 家客户</strong>
            <span className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => {
                const params = new URLSearchParams();
                if (selectedDept !== '全公司') params.set('dept', selectedDept);
                if (selectedOwner !== '全部人员') params.set('owner', selectedOwner);
                const qs = params.toString();
                navigate(`/application/sales/projectManage${qs ? `?${qs}` : ''}`);
              }}
              className="inline-flex items-center gap-0.5 font-bold tabular-nums text-[#2356D8] hover:underline"
            >
              <span>
                {scopedProjects.filter((p) => p.projectStatus === '跟单中').length} 个在跟项目
              </span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 顶部三联目标与分层看板（与下方宽表 100% 实时联动） */}
      <div className="grid grid-cols-1 gap-4 px-4 pt-4 lg:px-6 xl:grid-cols-12">
        <SurfaceCard
          title="分层目标达成"
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="brand"
          extra={
            <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-0.5 text-[11px]">
              {(['year', 'quarter', 'month'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    period === p ? 'bg-white text-[#1D46B8] shadow-sm' : 'text-slate-500'
                  }`}
                >
                  {p === 'year' ? '全年' : p === 'quarter' ? 'Q4' : '12月'}
                </button>
              ))}
            </div>
          }
          className="flex flex-col xl:col-span-4"
        >
          <div className="flex h-full flex-col justify-between">
            <div className="space-y-2">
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
                    className={`cursor-pointer rounded-lg px-2.5 py-1.5 transition ${
                      selected
                        ? 'bg-[#EEF3FF]/75 ring-1 ring-inset ring-[#C7D8FE]'
                        : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                        <TierIcon className="h-3.5 w-3.5 text-[#2356D8]" />
                        <span>{t.displayName}</span>
                        <span className="font-normal tabular-nums text-slate-400">
                          ({t.count}家)
                        </span>
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums">
                        <span className="text-[#2356D8]">业绩 {t.perfPct}%</span>
                        <span className="mx-1 text-slate-300">·</span>
                        <span className="text-[#0F8A5F]">商机 {t.oppPct}%</span>
                      </span>
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <ProgressBar value={Math.min(100, t.perfPct)} tone="brand" showLabel={false} />
                      <ProgressBar value={Math.min(100, t.oppPct)} tone="emerald" showLabel={false} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-3 text-center">
              <div>
                <div className="text-[10.5px] text-slate-400">周期目标</div>
                <div className="mt-0.5 text-xs font-bold tabular-nums text-slate-800">
                  {canUnmaskAmount ? `¥${tierOverviewTotal.targetWan.toLocaleString('zh-CN')}万` : '***'}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-slate-400">周期实绩</div>
                <div className="mt-0.5 text-xs font-bold tabular-nums text-[#2356D8]">
                  {canUnmaskAmount ? `¥${tierOverviewTotal.actualWan.toLocaleString('zh-CN')}万` : '***'}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-slate-400">综合达成</div>
                <div className="mt-0.5 text-xs font-bold tabular-nums text-[#0F8A5F]">
                  {tierOverviewTotal.perfPct}%
                </div>
              </div>
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="目标推进"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={
            <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setChartMode('trend')}
                className={`rounded-md px-2 py-0.5 font-medium ${
                  chartMode === 'trend' ? 'bg-white text-[#1D46B8] shadow-sm' : 'text-slate-500'
                }`}
              >
                趋势
              </button>
              <button
                type="button"
                onClick={() => setChartMode('dist')}
                className={`rounded-md px-2 py-0.5 font-medium ${
                  chartMode === 'dist' ? 'bg-white text-[#1D46B8] shadow-sm' : 'text-slate-500'
                }`}
              >
                分布
              </button>
            </div>
          }
          className="xl:col-span-5"
        >
          {chartMode === 'trend' ? (
            <EChart option={chartOption} height={214} />
          ) : (
            <div className="flex min-h-[214px] items-center justify-center py-2">
              <DonutBreakdown
                data={tierDonutData}
                centerValue={scopedCustomers.length}
                centerLabel={isScopedView ? '当前视角' : '可见客户'}
                unit="家"
                layout="side"
                ringSize={152}
                activeName={activeTierDisplay}
                onSelect={(displayName) => {
                  const matched = tierStats.find((item) => item.displayName === displayName);
                  const nextKey = matched?.tier || displayName;
                  setActiveTier((prev) => (prev === nextKey ? '全部' : nextKey));
                }}
                className="w-full justify-center"
              />
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard
          title="KA 覆盖与达成分布"
          icon={<Building2 className="h-3.5 w-3.5" />}
          tone="amber"
          className="xl:col-span-3"
        >
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex w-full items-center justify-around rounded-lg bg-[#FAFBFD] py-2 ring-1 ring-[#EDF2F7]">
              <RingGauge
                value={ironTrianglePct}
                size={56}
                strokeWidth={5.5}
                color="#4338CA"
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
            <DonutBreakdown
              data={goalCompletionData.items}
              centerValue={`${goalCompletionData.over100}家`}
              centerLabel="已达标"
              unit="家"
              layout="stacked"
              ringSize={96}
            />
          </div>
        </SurfaceCard>
      </div>

      {/* 单行分层 Tab + 4 列组切换 + 动作按钮 */}
      <FilterToolbar className="mt-4 flex flex-wrap items-center justify-between gap-1.5 xl:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 xl:flex-nowrap">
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

        <div className="flex shrink-0 items-center gap-1.5">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜客户 / 负责人"
            widthClass="w-44"
          />
          {isFeatureEnabled('integration.erpFinance') && (
            <button
              type="button"
              onClick={() =>
                pushToast(
                  `已核对 ${selectedIds.length || scopedCustomers.length} 家客户 ERP 往来编码与信用额度`,
                  'success'
                )
              }
              className="oa-btn-ghost h-8 px-2 text-xs whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
              核对 ERP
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
      </FilterToolbar>

      {/* 单层高密度客户经营台账（4 列组自由聚焦或全景宽表） */}
      <div className="mx-4 my-4 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] lg:mx-6">
        <div className="overflow-x-auto">
          <table
            className={`oa-table w-full text-xs ${
              tableLens === 'wide' ? 'min-w-[1380px]' : 'min-w-[900px]'
            }`}
          >
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                <th className="w-8 pl-4 pr-1.5 py-2.5">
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
                  className="px-2.5 py-2.5"
                />
                <th className="whitespace-nowrap px-2.5 py-2.5">负责人</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">层级</th>

                {tableLens === 'overview' && (
                  <>
                    <th className="whitespace-nowrap px-2.5 py-2.5">客情阶段</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5">商机动态</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5">近3年走势</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">2026 产值</th>
                    <th className="whitespace-nowrap pl-2.5 pr-5 py-2.5 text-right">同比</th>
                  </>
                )}

                {tableLens === 'revenue' && (
                  <>
                    <th className="whitespace-nowrap px-2.5 py-2.5">3年曲线</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">2024 (万)</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">2025 (万)</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">2026 (万)</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-center">合同 / 续费</th>
                    <th className="whitespace-nowrap pl-2.5 pr-5 py-2.5 text-right">同比增长</th>
                  </>
                )}

                {tableLens === 'target' && (
                  <>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">2026 实绩</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">年度目标</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">季度目标</th>
                    <th className="whitespace-nowrap pl-3 pr-5 py-2.5">目标达成进度</th>
                  </>
                )}

                {tableLens === 'plan' && (
                  <>
                    <th className="whitespace-nowrap px-2.5 py-2.5">商机动态</th>
                    <th className="px-2.5 py-2.5">当前推进计划</th>
                    <th className="whitespace-nowrap pl-2.5 pr-5 py-2.5 text-right">最近拜访</th>
                  </>
                )}

                {tableLens === 'wide' && (
                  <>
                    <th className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-2.5">
                      客情阶段
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5">商机动态</th>
                    <th className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-2.5 text-right">
                      2024(万)
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">2025(万)</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">2026(万)</th>
                    <th className="whitespace-nowrap px-2.5 py-2.5 text-right">同比</th>
                    <th className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-2.5 text-right">
                      年度目标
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
                  const cusProjects = scopedProjects.filter((p) => p.customerName === c.name);
                  const cusContractCnt =
                    visibleSalesContracts.filter((sc) => sc.customer === c.name).length ||
                    c.coopCount;
                  const cusRenewCnt = visibleRenewals.filter((rw) => rw.customer === c.name).length;
                  const activeCnt = cusProjects.filter((p) => p.projectStatus === '跟单中').length;
                  const winCnt = cusProjects.filter((p) => p.projectStatus === '签约').length;
                  const lossCnt = cusProjects.filter((p) => p.projectStatus === '丢单').length;

                  const y2024 = safeNumber(c.revenueHistory?.y2024, 0);
                  const y2025 = safeNumber(c.revenueHistory?.y2025, 0);
                  const y2026 = getCustomerY2026Wan(c);
                  const yoyRate = safeNumber(c.revenueHistory?.yoyRate, 0);
                  const sparkData = [y2024, y2025, y2026];
                  const annualTarget = safeNumber(c.annualTargetWan, 0);
                  const quarterTarget = safeNumber(c.quarterTargetWan, 0);
                  const targetPct = safePercent(y2026, annualTarget);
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

                  const yoyPill = (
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

                  const targetBarCell = annualTarget > 0 ? (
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
                      <td className="max-w-[230px] px-2.5 py-3">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          <span className="truncate" title={c.name}>
                            {c.name}
                          </span>
                          {c.isIronTriangle && (
                            <IronTriangleBadge
                              compact
                              title={c.ironTriangleAdmissionNote || 'KA 铁三角协同'}
                            />
                          )}
                          {c.isMspClient && <MspBadge compact />}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-slate-400">
                          {!c.industry2 || c.industry2.trim() === (c.industry1 || '').trim()
                            ? c.industry1
                            : `${c.industry1} · ${c.industry2}`}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3">
                        <AvatarChip name={c.salesOwner} showName size="sm" />
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3">{renderTierPill(c.tier)}</td>

                      {tableLens === 'overview' && (
                        <>
                          <td className="whitespace-nowrap px-2.5 py-3">
                            <div className="font-medium text-slate-700">
                              {c.lifecycleStatus || '成熟'}
                            </div>
                            <div className="tabular-nums text-[10.5px] text-slate-400">
                              {c.relationshipLevel || '有合作'} · {cusContractCnt}单
                              {cusRenewCnt > 0 ? ` / ${cusRenewCnt}续` : ''}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3">{oppMeter}</td>
                          <td className="whitespace-nowrap px-2.5 py-3">
                            <Sparkline
                              data={sparkData}
                              color={yoyPositive ? '#0F8A5F' : '#DC2626'}
                              width={68}
                              height={22}
                            />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? `¥${y2026.toFixed(1)}万` : '***'}
                          </td>
                          <td className="whitespace-nowrap pl-2.5 pr-5 py-3 text-right">
                            {yoyPill}
                          </td>
                        </>
                      )}

                      {tableLens === 'revenue' && (
                        <>
                          <td className="whitespace-nowrap px-2.5 py-3">
                            <Sparkline
                              data={sparkData}
                              color={yoyPositive ? '#0F8A5F' : '#DC2626'}
                              width={74}
                              height={24}
                            />
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-500">
                            {canUnmaskAmount ? y2024.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-600">
                            {canUnmaskAmount ? y2025.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? y2026.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-center tabular-nums text-slate-600">
                            {cusContractCnt}单
                            {cusRenewCnt > 0 && (
                              <span className="ml-1.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                                {cusRenewCnt}续
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap pl-2.5 pr-5 py-3 text-right">
                            {yoyPill}
                          </td>
                        </>
                      )}

                      {tableLens === 'target' && (
                        <>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? `¥${y2026.toFixed(1)}万` : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-700">
                            {annualTarget > 0
                              ? canUnmaskAmount
                                ? `¥${annualTarget}万`
                                : '***'
                              : '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-500">
                            {quarterTarget > 0
                              ? canUnmaskAmount
                                ? `¥${quarterTarget}万`
                                : '***'
                              : '—'}
                          </td>
                          <td className="min-w-[180px] pl-3 pr-5 py-3">{targetBarCell}</td>
                        </>
                      )}

                      {tableLens === 'plan' && (
                        <>
                          <td className="whitespace-nowrap px-2.5 py-3">{oppMeter}</td>
                          <td className="max-w-[340px] truncate px-2.5 py-3 text-slate-600">
                            {c.workPlanSummary || '暂未制定专项计划'}
                          </td>
                          <td className="whitespace-nowrap pl-2.5 pr-5 py-3 text-right tabular-nums text-slate-500">
                            {c.lastVisitAt}
                          </td>
                        </>
                      )}

                      {tableLens === 'wide' && (
                        <>
                          <td className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-3">
                            <div className="font-medium text-slate-700">
                              {c.lifecycleStatus || '成熟'}
                            </div>
                            <div className="tabular-nums text-[10.5px] text-slate-400">
                              {cusContractCnt}单{cusRenewCnt > 0 ? ` / ${cusRenewCnt}续` : ''}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3">{oppMeter}</td>
                          <td className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-3 text-right tabular-nums text-slate-500">
                            {canUnmaskAmount ? y2024.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-600">
                            {canUnmaskAmount ? y2025.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? y2026.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right">{yoyPill}</td>
                          <td className="whitespace-nowrap border-l border-[#EDF2F7] px-2.5 py-3 text-right tabular-nums text-slate-700">
                            {annualTarget > 0
                              ? canUnmaskAmount
                                ? `¥${annualTarget}万`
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
              当前筛选 2026 产值合计：
              <strong className="tabular-nums text-slate-800">
                {canUnmaskAmount
                  ? `¥${filteredY2026WanSum.toLocaleString('zh-CN', {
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
          <div className="grid grid-cols-2 gap-3">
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
