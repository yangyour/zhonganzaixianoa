import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import { ArrowDownRight, ArrowRightLeft, ArrowUpRight, Building2, Plus, RefreshCw, RotateCcw, Sparkles, TrendingUp, Users } from 'lucide-react';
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
import { StatusBadge } from '@/components/common/StatusBadge';
import { IronTriangleBadge, MspBadge } from '@/components/common/VisualBadges';
import { Modal } from '@/components/common/Modal';
import { maskAmount } from '@/components/common/PermissionGuard';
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
import type { CustomerRecord } from '@/types/oa';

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
    pushToast,
  } = useOAStore();
  const tierDisplay = (t: CustomerRecord['tier']) => methodologyConfig.tierLabels?.[t] || t;
  const visibleSalesContracts = getVisibleHubRows('salesContracts');
  const visibleRenewals = getVisibleHubRows('renewProject');
  const canUnmaskAmount = hasPermission('field:unmaskAmount');

  const [period, setPeriod] = useState<'year' | 'quarter' | 'month'>('year');
  const [chartMode, setChartMode] = useState<'trend' | 'dist'>('trend');
  const [activeTier, setActiveTier] = useState<string>('全部');
  const [keyword, setKeyword] = useState(() => searchParams.get('q') || '');

  // 部门 + 个人同频对焦查询器（全公司 / 某部门 / 某销售个人，整页看板与列表实时联动）
  const [selectedDept, setSelectedDept] = useState<string>('全公司');
  const [selectedOwner, setSelectedOwner] = useState<string>('全部人员');

  const empDeptMap = useMemo(() => {
    const m = new Map<string, string>();
    ORG_EMPLOYEES.forEach((e) => m.set(e.name, e.dept));
    return m;
  }, []);

  const deptOptions = useMemo(() => {
    const depts = new Set<string>();
    visibleCustomers.forEach((c) => {
      const d = empDeptMap.get(c.salesOwner);
      if (d) depts.add(d);
    });
    return ['全公司', ...Array.from(depts)];
  }, [visibleCustomers, empDeptMap]);

  const ownerOptions = useMemo(() => {
    const owners = new Set<string>();
    visibleCustomers.forEach((c) => {
      if (selectedDept !== '全公司' && empDeptMap.get(c.salesOwner) !== selectedDept) return;
      if (c.salesOwner) owners.add(c.salesOwner);
    });
    return ['全部人员', ...Array.from(owners)];
  }, [visibleCustomers, selectedDept, empDeptMap]);

  // 经部门 + 个人过滤后的同频客户与项目集（同步驱动顶部 3 张目标看板 + 分层统计 + 列表）
  const scopedCustomers = useMemo(
    () =>
      visibleCustomers.filter((c) => {
        if (selectedDept !== '全公司' && empDeptMap.get(c.salesOwner) !== selectedDept) return false;
        if (selectedOwner !== '全部人员' && c.salesOwner !== selectedOwner) return false;
        return true;
      }),
    [visibleCustomers, selectedDept, selectedOwner, empDeptMap]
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

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setKeyword(q);
  }, [searchParams]);
  const [createOpen, setCreateOpen] = useState(false);
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promotePreSales, setPromotePreSales] = useState('李嘉豪');
  const [promoteAfterSales, setPromoteAfterSales] = useState('何志伟');
  const [promoteTargetWan, setPromoteTargetWan] = useState('300');
  const [promoteNote, setPromoteNote] = useState('金额阈值准入（年度产值/目标达标）');

  // 视图透视模式（取代传统多选复选框与双层合并表头）
  const [tableLens, setTableLens] = useState<'overview' | 'revenue' | 'target' | 'plan'>('overview');

  const tierStats = useMemo(() => {
    const periodFactor = period === 'year' ? 1 : period === 'quarter' ? 0.35 : 0.12;
    const calcTier = (tier: CustomerRecord['tier'], bar: string) => {
      const list = scopedCustomers.filter((c) => c.tier === tier);
      const targetWan = list.reduce((s, c) => s + (c.annualTargetWan || 120) * periodFactor, 0);
      const actualWan = list.reduce(
        (s, c) => s + (c.revenueHistory?.y2026 ?? (c.totalAmount || 0) / 10000) * periodFactor,
        0
      );
      const names = new Set(list.map((c) => c.name));
      const pipelineWan =
        scopedProjects
          .filter((p) => names.has(p.customerName) && p.projectStatus === '跟单中')
          .reduce((s, p) => s + p.expectedAmount, 0) / 10000;
      const perfPct = targetWan > 0 ? Math.min(160, Math.round((actualWan / targetWan) * 100)) : 0;
      const oppPct = targetWan > 0 ? Math.min(180, Math.round(((actualWan + pipelineWan) / targetWan) * 100)) : 0;
      return { label: tier, count: list.length, perfPct, oppPct, bar };
    };
    return [
      calcTier('明星客户', 'bg-[#D97706]'),
      calcTier('金牛客户', 'bg-[#2356D8]'),
      calcTier('潜力客户', 'bg-[#0E7490]'),
      calcTier('常规客户', 'bg-slate-400'),
    ];
  }, [scopedCustomers, scopedProjects, period]);

  const chartOption: EChartsOption = useMemo(() => {
    const totalTarget = scopedCustomers.reduce((s, c) => s + (c.annualTargetWan || 100), 0) || 1;
    const totalActual = scopedCustomers.reduce(
      (s, c) => s + (c.revenueHistory?.y2026 ?? (c.totalAmount || 0) / 10000),
      0
    );
    const totalPipe =
      scopedProjects
        .filter((p) => p.projectStatus === '跟单中')
        .reduce((s, p) => s + p.expectedAmount, 0) / 10000;
    const curPerfPct = Math.min(150, Math.round((totalActual / totalTarget) * 100));
    const curOppPct = Math.min(160, Math.round(((totalActual + totalPipe) / totalTarget) * 100));
    const scale = period === 'year' ? 1 : period === 'quarter' ? 0.92 : 0.82;
    const qLabels = ["Q3'25", "Q4'25", "Q1'26", "Q2'26", "Q3'26", "Q4'26"];
    const barAmounts = [0.14, 0.22, 0.18, 0.24, 0.28, 0.34].map((r) =>
      Number((totalActual * r * scale).toFixed(0))
    );
    const perfData = [0.24, 0.42, 0.54, 0.72, 0.88, 1].map((r) => Math.round(curPerfPct * r * scale));
    const oppData = [0.32, 0.52, 0.65, 0.82, 0.94, 1].map((r) => Math.round(curOppPct * r * scale));

    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v, name) => (name.includes('产值') ? `¥${v}万` : `${v}%`),
      }),
      legend: { bottom: 0, itemGap: 14, textStyle: { fontSize: 11, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 10, top: 18, bottom: 28, containLabel: true },
      xAxis: { type: 'category', data: qLabels, axisLine: { show: false }, axisLabel: { fontSize: 10.5, color: '#64748B' } },
      yAxis: [
        {
          type: 'value',
          axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: 10.5 },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          max: 160,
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
  }, [period, scopedCustomers, scopedProjects]);

  const tierDonutData = useMemo(
    () => [
      { value: tierStats[0].count, name: '明星客户', color: OA_CHART_COLORS.amber },
      { value: tierStats[1].count, name: '金牛客户', color: OA_CHART_COLORS.cobalt },
      { value: tierStats[2].count, name: '潜力客户', color: OA_CHART_COLORS.emerald },
      { value: tierStats[3].count, name: '常规客户', color: OA_CHART_COLORS.slateLight },
    ],
    [tierStats]
  );

  // 客户目标达成 4 档分布
  const goalCompletionData = useMemo(() => {
    let over100 = 0;
    let mid80 = 0;
    let under80 = 0;
    let unset = 0;
    scopedCustomers.forEach((c) => {
      if (!c.annualTargetWan) {
        unset += 1;
        return;
      }
      const actual = c.revenueHistory?.y2026 || (c.totalAmount || 0) / 10000;
      const pct = (actual / c.annualTargetWan) * 100;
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

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const base = scopedCustomers.filter((c) => {
      if (activeTier !== '全部' && c.tier !== activeTier) return false;
      if (kw && !c.name.toLowerCase().includes(kw) && !c.salesOwner.toLowerCase().includes(kw)) {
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
        return dir === 'asc' ? (Number(av) || 0) - (Number(bv) || 0) : (Number(bv) || 0) - (Number(av) || 0);
      }
      return dir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN')
        : String(bv ?? '').localeCompare(String(av ?? ''), 'zh-CN');
    });
  }, [scopedCustomers, activeTier, keyword, sortState]);

  const handleBatchPromoteIronTriangle = () => {
    if (selectedIds.length === 0) {
      pushToast('请先在下方列表勾选要转入 KA 铁三角运营池的客户', 'warning');
      return;
    }
    const firstSelected = visibleCustomers.find((c) => selectedIds.includes(c.id));
    setPromotePreSales(firstSelected?.preSalesOwner || '李嘉豪');
    setPromoteAfterSales(firstSelected?.afterSalesOwner || '何志伟');
    setPromoteTargetWan(String(firstSelected?.annualTargetWan || 300));
    setPromoteOpen(true);
  };

  const confirmPromoteIronTriangle = () => {
    if (!promotePreSales.trim() || !promoteAfterSales.trim()) {
      pushToast('请完整绑定铁三角售前与交付（大客户服务经理）负责人', 'warning');
      return;
    }
    const parsedTarget = Number(promoteTargetWan);
    promoteCustomersToIronTriangle(selectedIds, {
      preSalesOwner: promotePreSales.trim(),
      afterSalesOwner: promoteAfterSales.trim(),
      annualTargetWan: Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : undefined,
      admissionNote: promoteNote,
    });
    setSelectedIds([]);
    setPromoteOpen(false);
  };

  return (
    <PageShell>
      {/* 部门 + 个人同频对焦工具条（与部门经理/销售 1v1 对客户与项目） */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Users className="h-3.5 w-3.5 text-[#2356D8]" />
            查看视角
          </span>
          <select
            aria-label="选择部门"
            value={selectedDept}
            onChange={(e) => {
              setSelectedDept(e.target.value);
              setSelectedOwner('全部人员');
            }}
            className="oa-input h-8 w-auto py-1 text-xs font-medium"
          >
            {deptOptions.map((d) => {
              const cnt =
                d === '全公司'
                  ? visibleCustomers.length
                  : visibleCustomers.filter((c) => empDeptMap.get(c.salesOwner) === d).length;
              return (
                <option key={d} value={d}>
                  {d}（{cnt} 家）
                </option>
              );
            })}
          </select>

          <select
            aria-label="选择销售负责人"
            value={selectedOwner}
            onChange={(e) => setSelectedOwner(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs font-medium"
          >
            {ownerOptions.map((o) => {
              const cnt =
                o === '全部人员'
                  ? visibleCustomers.filter(
                      (c) => selectedDept === '全公司' || empDeptMap.get(c.salesOwner) === selectedDept
                    ).length
                  : visibleCustomers.filter((c) => c.salesOwner === o).length;
              return (
                <option key={o} value={o}>
                  {o}（{cnt} 家）
                </option>
              );
            })}
          </select>

          {user?.name && visibleCustomers.some((c) => c.salesOwner === user.name) && (
            <button
              type="button"
              onClick={() => {
                setSelectedDept(empDeptMap.get(user.name) || '全公司');
                setSelectedOwner(user.name);
              }}
              className={`h-8 rounded-lg px-2.5 text-xs font-medium transition ${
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
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8] hover:bg-[#E1EAFF]"
            >
              <RotateCcw className="h-3 w-3" />
              恢复全公司
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] px-3 py-1 text-[11.5px] font-medium text-slate-600 ring-1 ring-inset ring-[#E2E8F0]">
            <span>
              {selectedOwner !== '全部人员'
                ? `${selectedOwner}（${(empDeptMap.get(selectedOwner) || '销售团队').replace(/（.*?）/, '')}）`
                : selectedDept}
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
              title="带当前部门/销售视角一键跳转对项目"
            >
              <span>{scopedProjects.filter((p) => p.projectStatus === '跟单中').length} 个在跟项目</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 顶部三联目标与分层看板（随部门/个人视角实时联动） */}
      <div className="grid grid-cols-1 gap-4 px-6 pt-4 xl:grid-cols-12">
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
                  {p === 'year' ? '年度' : p === 'quarter' ? 'Q4' : '12月'}
                </button>
              ))}
            </div>
          }
          className="xl:col-span-4"
        >
          <div className="space-y-3">
            {tierStats.map((t) => (
              <div
                key={t.label}
                onClick={() => setActiveTier(activeTier === t.label ? '全部' : t.label)}
                className="cursor-pointer rounded-lg px-2 py-1.5 transition hover:bg-[#F8FAFC]"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    {tierDisplay(t.label)} <span className="font-normal tabular-nums text-slate-400">({t.count}家)</span>
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums text-[#2356D8]">
                    业绩 {t.perfPct}% · 商机 {t.oppPct}%
                  </span>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <ProgressBar value={Math.min(100, t.perfPct)} tone="brand" showLabel={false} />
                  <ProgressBar value={Math.min(100, t.oppPct)} tone="emerald" showLabel={false} />
                </div>
              </div>
            ))}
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
                className={`rounded-md px-2 py-0.5 font-medium ${chartMode === 'trend' ? 'bg-white text-[#1D46B8] shadow-sm' : 'text-slate-500'}`}
              >
                趋势
              </button>
              <button
                type="button"
                onClick={() => setChartMode('dist')}
                className={`rounded-md px-2 py-0.5 font-medium ${chartMode === 'dist' ? 'bg-white text-[#1D46B8] shadow-sm' : 'text-slate-500'}`}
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
                activeName={activeTier}
                onSelect={(name) => setActiveTier((prev) => (prev === name ? '全部' : name))}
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
                value={
                  scopedCustomers.length
                    ? Math.round(
                        (scopedCustomers.filter((c) => c.isIronTriangle).length / scopedCustomers.length) *
                          100
                      )
                    : 0
                }
                size={56}
                strokeWidth={5.5}
                color="#4338CA"
                subLabel="KA池"
              />
              <div className="text-left text-[11px]">
                <div className="font-semibold text-slate-800">
                  铁三角 {scopedCustomers.filter((c) => c.isIronTriangle).length} 家
                </div>
                <div className="text-slate-400">
                  占当前客户 {scopedCustomers.length} 家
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

      {/* 单行控制工具条：4 级分层 Tab + 4 组动态列显隐开关 + 动作按钮 */}
      <FilterToolbar className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedTabs
            layoutId="customer-op-tier"
            value={activeTier}
            onChange={setActiveTier}
            options={[
              { value: '全部', label: '全部', count: scopedCustomers.length },
              ...tierStats.map((t) => ({
                value: t.label,
                label: tierDisplay(t.label).replace('客户', ''),
                count: t.count,
              })),
            ]}
          />

          <SegmentedTabs
            layoutId="customer-op-lens"
            value={tableLens}
            onChange={(v) => setTableLens(v as 'overview' | 'revenue' | 'target' | 'plan')}
            options={[
              { value: 'overview', label: '综合经营' },
              { value: 'revenue', label: '3年产值' },
              { value: 'target', label: '年度目标' },
              { value: 'plan', label: '推进计划' },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索客户或负责人"
            widthClass="w-44"
          />
          <button
            type="button"
            onClick={() =>
              pushToast(
                `已完成 ${selectedIds.length || visibleCustomers.length} 家客户 ERP 往来单位编码与信用额度双向核对`,
                'success'
              )
            }
            className="oa-btn-ghost h-8 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
            对接 ERP
          </button>
          <button
            type="button"
            onClick={handleBatchPromoteIronTriangle}
            className="oa-btn-ghost h-8 text-xs"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            转铁三角运营
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="oa-btn-brand h-8 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新增客户
          </button>
        </div>
      </FilterToolbar>

      {/* 单层高密度可视化客户经营台账（Sparkline 走势 + 商机胶囊 + BulletBar 达成轨） */}
      <div className="mx-4 my-4 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] lg:mx-6">
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-[900px] text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                <th className="w-8 pl-4 pr-1.5 py-2.5">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selectedIds.length === filtered.length}
                    onChange={(e) => setSelectedIds(e.target.checked ? filtered.map((c) => c.id) : [])}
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
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState colSpan={10} title="暂无客户" />
              ) : (
                filtered.map((c) => {
                  const cusProjects = visibleProjects.filter((p) => p.customerName === c.name);
                  const cusContractCnt =
                    visibleSalesContracts.filter((sc) => sc.customer === c.name).length || c.coopCount;
                  const cusRenewCnt = visibleRenewals.filter((rw) => rw.customer === c.name).length;
                  const activeCnt = cusProjects.filter((p) => p.projectStatus === '跟单中').length;
                  const winCnt = cusProjects.filter((p) => p.projectStatus === '签约').length;
                  const lossCnt = cusProjects.filter((p) => p.projectStatus === '丢单').length;
                  const rev = c.revenueHistory || {
                    y2024: 0,
                    y2025: 0,
                    y2026: Number(((c.totalAmount || 0) / 10000).toFixed(1)),
                    yoyRate: 0,
                  };
                  const sparkData = [rev.y2024, rev.y2025, rev.y2026];
                  const targetPct = c.annualTargetWan
                    ? Math.round((rev.y2026 / c.annualTargetWan) * 100)
                    : 0;
                  const yoyPositive = rev.yoyRate >= 0;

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
                      {rev.yoyRate.toFixed(1)}%
                    </span>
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
                              e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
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
                          {c.industry1} · {c.industry2}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3">
                        <AvatarChip name={c.salesOwner} showName size="sm" />
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3">
                        <StatusBadge value={c.tier} />
                      </td>

                      {tableLens === 'overview' && (
                        <>
                          <td className="whitespace-nowrap px-2.5 py-3">
                            <div className="font-medium text-slate-700">
                              {c.lifecycleStatus || '成熟'}
                            </div>
                            <div className="text-[10.5px] text-slate-400">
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
                            {canUnmaskAmount ? `¥${rev.y2026.toFixed(1)}万` : '***'}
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
                            {canUnmaskAmount ? rev.y2024.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-600">
                            {canUnmaskAmount ? rev.y2025.toFixed(1) : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? rev.y2026.toFixed(1) : '***'}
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
                            {canUnmaskAmount ? `¥${rev.y2026.toFixed(1)}万` : '***'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-700">
                            {c.annualTargetWan ? `¥${c.annualTargetWan}万` : '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-slate-500">
                            {c.quarterTargetWan ? `¥${c.quarterTargetWan}万` : '—'}
                          </td>
                          <td className="min-w-[180px] pl-3 pr-5 py-3">
                            {c.annualTargetWan ? (
                              <div className="flex items-center gap-2.5">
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
                            )}
                          </td>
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
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={filtered.length}
          extraRight={
            <span>
              当前筛选累计产值：
              <strong className="tabular-nums text-slate-800">
                {maskAmount(
                  filtered.reduce((s, c) => s + (c.totalAmount || 0), 0),
                  canUnmaskAmount
                )}
              </strong>
            </span>
          }
        />
      </div>

      <Modal
        open={promoteOpen}
        onClose={() => setPromoteOpen(false)}
        title={`转铁三角运营（已选 ${selectedIds.length} 家）`}
        footer={
          <>
            <button type="button" onClick={() => setPromoteOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" onClick={confirmPromoteIronTriangle} className="oa-btn-brand text-xs">
              确认转入
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {visibleCustomers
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
            <label className="mb-1 block font-medium text-slate-600">准入依据</label>
            <select
              value={promoteNote}
              onChange={(e) => setPromoteNote(e.target.value)}
              className="oa-input"
            >
              <option value="金额阈值准入（年度产值/目标达标）">金额阈值准入（年度产值/目标达标）</option>
              <option value="战略标杆客户特批（经板块审核）">战略标杆客户特批（经板块审核）</option>
              <option value="高潜复购客户重点渗透">高潜复购客户重点渗透</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">绑定售前专家 *</label>
              <select
                value={promotePreSales}
                onChange={(e) => setPromotePreSales(e.target.value)}
                className="oa-input"
              >
                {Array.from(
                  new Set([
                    ...ORG_EMPLOYEES.filter((e) => e.dept.includes('售前')).map((e) => e.name),
                    promotePreSales,
                  ])
                )
                  .filter(Boolean)
                  .map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">绑定交付 / 大客户服务经理 *</label>
              <select
                value={promoteAfterSales}
                onChange={(e) => setPromoteAfterSales(e.target.value)}
                className="oa-input"
              >
                {Array.from(
                  new Set([
                    ...ORG_EMPLOYEES.filter((e) => e.dept.includes('交付')).map((e) => e.name),
                    '孙立峰',
                    '陈小龙',
                    promoteAfterSales,
                  ])
                )
                  .filter(Boolean)
                  .map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">设定年度产值目标（万元，可选）</label>
            <input
              type="number"
              min={0}
              value={promoteTargetWan}
              onChange={(e) => setPromoteTargetWan(e.target.value)}
              className="oa-input tabular-nums"
            />
          </div>
        </div>
      </Modal>

      <CustomerFormDrawer open={createOpen} onClose={() => setCreateOpen(false)} />
      <Customer360Drawer
        customerId={activeCustomerId}
        onClose={() => setActiveCustomerId(null)}
        onOpenProject={(pid) => {
          setActiveCustomerId(null);
          navigate(`/application/sales/projectManage?open=${encodeURIComponent(pid)}`);
        }}
      />
    </PageShell>
  );
};
