import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Building2, Plus, Sparkles, TrendingUp } from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import {
  EChart,
  OA_CHART_COLORS,
  areaFade,
  createDonutOption,
  createRichAxisTooltip,
} from '@/components/common/EChart';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer } from '@/components/common/Drawer';
import { maskAmount, maskPhone } from '@/components/common/PermissionGuard';
import { CustomerFormDrawer } from '@/components/forms/CustomerFormDrawer';
import { CategoryBar, RingGauge } from '@/components/ui/DataVizKit';
import {
  AvatarChip,
  FilterToolbar,
  PageShell,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  AmountCell,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import type { CustomerRecord } from '@/types/oa';

export const CustomerOperationPage: React.FC = () => {
  const { customers, projects, hubData, dailyReports, updateCustomer, hasPermission, pushToast } = useOAStore();
  const canUnmaskPhone = hasPermission('field:unmaskPhone');
  const canUnmaskAmount = hasPermission('field:unmaskAmount');
  const [period, setPeriod] = useState<'year' | 'quarter' | 'month'>('year');
  const [chartMode, setChartMode] = useState<'trend' | 'dist'>('trend');
  const [tableMode, setTableMode] = useState<'basic' | 'operation'>('operation');
  const [activeTier, setActiveTier] = useState<string>('全部');
  const [createOpen, setCreateOpen] = useState(false);
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'overview' | 'contacts' | 'projects' | 'billing'>('overview');
  const [sortState, setSortState] = useState<SortState | null>(null);

  const activeCustomer = useMemo(
    () => customers.find((c) => c.id === activeCustomerId) || null,
    [customers, activeCustomerId]
  );

  const relatedProjects = useMemo(() => {
    if (!activeCustomer) return [];
    return projects.filter((p) => p.customerName === activeCustomer.name);
  }, [projects, activeCustomer]);

  const relatedContracts = useMemo(() => {
    if (!activeCustomer) return [];
    return (hubData.salesContracts || []).filter((c) => c.customer === activeCustomer.name);
  }, [hubData.salesContracts, activeCustomer]);

  const relatedVisits = useMemo(() => {
    if (!activeCustomer) return [];
    const shortKey = activeCustomer.name.slice(0, 4);
    return dailyReports.filter(
      (r) =>
        activeCustomer.name.includes(r.customerShort) ||
        r.customerShort.includes(shortKey)
    );
  }, [dailyReports, activeCustomer]);

  const billingSummary = useMemo(() => {
    const signed = relatedContracts.reduce((s, c) => s + (c.amount || 0), 0);
    const received = relatedContracts.reduce(
      (s, c) => s + (c.receivedAmount ?? Math.round(((c.amount || 0) * (c.progress || 0)) / 100)),
      0
    );
    const rate = signed > 0 ? Number(((received / signed) * 100).toFixed(1)) : 91.5;
    return { signed, received, unreceived: Math.max(0, signed - received), rate };
  }, [relatedContracts]);

  const tierStats = useMemo(() => {
    const countOf = (tier: CustomerRecord['tier']) => customers.filter((c) => c.tier === tier).length;
    return [
      { label: '明星客户', count: countOf('明星客户'), perfPct: 118, oppPct: 142, bar: 'bg-[#D97706]' },
      { label: '金牛客户', count: countOf('金牛客户'), perfPct: 104, oppPct: 112, bar: 'bg-[#2356D8]' },
      { label: '潜力客户', count: countOf('潜力客户'), perfPct: 86, oppPct: 128, bar: 'bg-[#0E7490]' },
      { label: '常规客户', count: countOf('常规客户'), perfPct: 72, oppPct: 84, bar: 'bg-slate-400' },
      { label: '一般客户', count: countOf('一般客户'), perfPct: 0, oppPct: 0, bar: 'bg-slate-200' },
    ];
  }, [customers]);

  const chartOption: EChartsOption = useMemo(() => {
    const scale = period === 'year' ? 1 : period === 'quarter' ? 0.85 : 0.72;
    const perfData = [24, 52, 84, 112].map((v) => Math.round(v * scale));
    const oppData = [38, 71, 108, 146].map((v) => Math.round(v * scale));

    if (chartMode === 'trend') {
      return {
        tooltip: createRichAxisTooltip({
          unit: '%',
          pointerType: 'line',
          valueFormatter: (v) => `${v}%`,
          footerFormatter: (items) => {
            const idx = items[0]?.dataIndex ?? 0;
            const p = perfData[idx] || 1;
            const o = oppData[idx] || 0;
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
              <span style="color:#64748B;">商机储备覆盖倍数</span>
              <span style="font-weight:700;color:#2356D8;font-variant-numeric:tabular-nums;">${(o / p).toFixed(2)}×</span>
            </div>`;
          },
        }),
        legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
        grid: { left: 8, right: 18, top: 22, bottom: 32, containLabel: true },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: ['Q1', 'Q2', 'Q3', 'Q4'],
          axisLine: { show: false },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'value',
          max: 160,
          axisLabel: { formatter: '{value}%', color: OA_CHART_COLORS.muted, fontSize: 11 },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        series: [
          {
            name: '业绩完成',
            type: 'line',
            smooth: 0.35,
            showSymbol: true,
            symbol: 'circle',
            symbolSize: 7,
            data: perfData,
            lineStyle: { color: OA_CHART_COLORS.cobalt, width: 2.5 },
            itemStyle: { color: OA_CHART_COLORS.cobalt, borderColor: '#FFFFFF', borderWidth: 2 },
            areaStyle: { color: areaFade('35, 86, 216', 0.24, 0.01) },
            emphasis: { focus: 'series' },
            markLine: {
              symbol: ['none', 'none'],
              silent: true,
              label: {
                position: 'insideStartTop',
                distance: 4,
                formatter: '100% 基准',
                color: '#1D46B8',
                backgroundColor: '#EEF3FF',
                borderColor: '#C7D8FE',
                borderWidth: 1,
                borderRadius: 99,
                padding: [2, 7],
                fontSize: 10,
                fontWeight: 600,
              },
              lineStyle: { color: '#94A3B8', type: 'dashed', width: 1 },
              data: [{ yAxis: 100 }],
            },
          },
          {
            name: '商机储备',
            type: 'line',
            smooth: 0.35,
            showSymbol: true,
            symbol: 'circle',
            symbolSize: 7,
            data: oppData,
            lineStyle: { color: OA_CHART_COLORS.emerald, width: 2.4 },
            itemStyle: { color: OA_CHART_COLORS.emerald, borderColor: '#FFFFFF', borderWidth: 2 },
            areaStyle: { color: areaFade('15, 138, 95', 0.16, 0.01) },
            emphasis: { focus: 'series' },
          },
        ],
      };
    }

    return createDonutOption({
      centerValue: customers.length,
      centerLabel: '建档客户',
      unit: '家',
      data: [
        { value: tierStats[0].count, name: '明星客户', color: OA_CHART_COLORS.amber },
        { value: tierStats[1].count, name: '金牛客户', color: OA_CHART_COLORS.cobalt },
        { value: tierStats[2].count, name: '潜力客户', color: OA_CHART_COLORS.emerald },
        { value: tierStats[3].count + tierStats[4].count, name: '常规客户', color: OA_CHART_COLORS.slateLight },
      ],
    });
  }, [chartMode, period, customers.length, tierStats]);

  const filtered = useMemo(() => {
    const base = activeTier === '全部' ? customers : customers.filter((c) => c.tier === activeTier);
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
  }, [customers, activeTier, sortState]);

  const filteredRevenueWan = useMemo(
    () => filtered.reduce((s, c) => s + (c.totalAmount || 0), 0) / 10000,
    [filtered]
  );

  const promotePendingCustomer = () => {
    const pending = customers.find((c) => c.operationStatus === '待经营');
    if (!pending) {
      pushToast('全部客户已在经营中', 'info');
      return;
    }
    updateCustomer(pending.id, { operationStatus: '经营中' });
    setActiveCustomerId(pending.id);
  };

  return (
    <PageShell>
      {/* 客户分层筛选指标带 */}
      <div className="grid grid-cols-2 gap-3.5 px-6 py-4 lg:grid-cols-5">
        {tierStats.map((t) => {
          const active = activeTier === t.label;
          return (
            <button
              key={t.label}
              type="button"
              onClick={() => setActiveTier(active ? '全部' : t.label)}
              className={`relative overflow-hidden rounded-xl border bg-white py-3.5 pl-4 pr-3.5 text-left shadow-card transition ${
                active
                  ? 'border-[#2356D8] bg-[#F8FAFF] ring-1 ring-[#2356D8]/25 shadow-card-hover'
                  : 'border-[#E2E8F0] hover:border-[#9BB8FD]'
              }`}
            >
              <span className={`absolute bottom-3 left-0 top-3 w-[3px] rounded-r-full ${t.bar}`} aria-hidden="true" />
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">{t.label}</span>
                <span className={`tabular-nums text-[19px] font-bold ${active ? 'text-[#2356D8]' : 'text-slate-900'}`}>
                  {t.count}
                </span>
              </div>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                <div className={`h-full rounded-full ${t.bar}`} style={{ width: `${Math.min(100, t.perfPct)}%` }} />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-slate-400">
                <span>业绩 {t.perfPct}%</span>
                <span>商机 {t.oppPct}%</span>
              </div>
            </button>
          );
        })}
      </div>

      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="cusop-period"
            value={period}
            onChange={(v) => setPeriod(v as 'year' | 'quarter' | 'month')}
            options={[
              { value: 'year', label: '年度' },
              { value: 'quarter', label: '季度' },
              { value: 'month', label: '月度' },
            ]}
          />
          {activeTier !== '全部' && (
            <button
              type="button"
              onClick={() => setActiveTier('全部')}
              className="ax-filter-chip"
            >
              筛选分层：{activeTier} ×
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={promotePendingCustomer} className="oa-btn-ghost h-8 text-xs">
            转经营
          </button>
          <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand h-8 px-3.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新建客户
          </button>
        </div>
      </FilterToolbar>

      <div className="space-y-4 p-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="目标完成占比"
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            tone="brand"
            extra={
              <SegmentedTabs
                layoutId="cusop-chart-mode"
                value={chartMode}
                onChange={(v) => setChartMode(v as 'trend' | 'dist')}
                options={[
                  { value: 'trend', label: '趋势' },
                  { value: 'dist', label: '分布' },
                ]}
              />
            }
            className="lg:col-span-8"
          >
            <EChart option={chartOption} height={228} />
          </SurfaceCard>

          <SurfaceCard
            title="核心指标"
            icon={<Sparkles className="h-3.5 w-3.5" />}
            tone="emerald"
            className="lg:col-span-4"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#EDF2F7] bg-[#F8FAFC]/80 px-3.5 py-2.5">
                <div>
                  <div className="text-[11px] font-medium text-slate-500">明星 + 金牛业绩贡献</div>
                  <div className="mt-0.5 text-lg font-bold tabular-nums text-[#2356D8]">
                    58.4%
                    <span className="ml-1.5 text-[11px] font-semibold text-[#0F8A5F]">+14.2%</span>
                  </div>
                </div>
                <RingGauge value={58.4} size={46} strokeWidth={4.5} color="#2356D8" label="58%" />
              </div>

              <CategoryBar
                height={7}
                unit="家"
                segments={[
                  { label: '明星', value: 6, color: '#D97706' },
                  { label: '金牛', value: 5, color: '#2356D8' },
                  { label: '潜力', value: 22, color: '#0F8A5F' },
                  { label: '常规', value: 46, color: '#CBD5E1' },
                ]}
              />

              <div className="divide-y divide-[#EDF2F7] text-xs">
                {[
                  { label: '平均合作次数', val: '10.2 次', delta: '复购 91%' },
                  { label: '客户满意度均值', val: '4.82', delta: '/ 5.0' },
                  { label: '高活跃客户占比', val: '66.7%', delta: '健康' },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
                    <span className="text-slate-500">{row.label}</span>
                    <div className="flex items-baseline gap-2 tabular-nums">
                      <span className="font-bold text-slate-900">{row.val}</span>
                      <span className="text-[11px] font-medium text-[#0F8A5F]">{row.delta}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </SurfaceCard>
        </div>

        <SurfaceCard
          title="客户明细"
          badge={`${filtered.length} 家`}
          icon={<Building2 className="h-3.5 w-3.5" />}
          tone="amber"
          extra={
            <SegmentedTabs
              layoutId="cusop-table-mode"
              value={tableMode}
              onChange={(v) => setTableMode(v as 'basic' | 'operation')}
              options={[
                { value: 'basic', label: '基础信息' },
                { value: 'operation', label: '经营情况' },
              ]}
            />
          }
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[860px] text-xs">
              <thead>
                <tr>
                  <SortableTh
                    label="客户名称"
                    sortKey="name"
                    sortState={sortState}
                    onSort={(k) => setSortState((p) => cycleSort(p, k))}
                    className="px-5"
                  />
                  <th className="whitespace-nowrap px-3 py-2.5">等级</th>
                  {tableMode === 'basic' ? (
                    <>
                      <th className="whitespace-nowrap px-3 py-2.5">行业</th>
                      <th className="whitespace-nowrap px-3 py-2.5">上市</th>
                      <th className="whitespace-nowrap px-3 py-2.5">销售 / 售前 / 售后</th>
                      <th className="px-5 py-2.5">办公地址</th>
                    </>
                  ) : (
                    <>
                      <th className="whitespace-nowrap px-3 py-2.5">经营状态</th>
                      <th className="whitespace-nowrap px-3 py-2.5">经营人</th>
                      <SortableTh
                        label="合作总额"
                        sortKey="totalAmount"
                        sortState={sortState}
                        onSort={(k) => setSortState((p) => cycleSort(p, k))}
                        align="right"
                        className="px-3"
                      />
                      <th className="whitespace-nowrap px-3 py-2.5 text-center">项目 / 合作 / 拜访</th>
                      <SortableTh
                        label="满意度"
                        sortKey="satisfaction"
                        sortState={sortState}
                        onSort={(k) => setSortState((p) => cycleSort(p, k))}
                        align="right"
                        className="px-3"
                      />
                      <SortableTh
                        label="最近拜访"
                        sortKey="lastVisitAt"
                        sortState={sortState}
                        onSort={(k) => setSortState((p) => cycleSort(p, k))}
                        className="px-5"
                      />
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <TableEmptyState
                    colSpan={tableMode === 'basic' ? 6 : 8}
                    title="当前分层暂无客户记录"
                    onReset={activeTier !== '全部' ? () => setActiveTier('全部') : undefined}
                  />
                ) : (
                  filtered.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => setActiveCustomerId(c.id)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="px-5 py-3 font-semibold text-slate-900 group-hover:text-[#2356D8]">{c.name}</td>
                      <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={c.tier} /></td>
                      {tableMode === 'basic' ? (
                        <>
                          <td className="px-3 py-3 text-slate-600">{c.industry1} / {c.industry2}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-slate-600">{c.isListed}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-slate-600">{c.salesOwner} / {c.preSalesOwner} / {c.afterSalesOwner}</td>
                          <td className="max-w-[240px] truncate px-5 py-3 text-slate-400" title={c.address}>{c.address}</td>
                        </>
                      ) : (
                        <>
                          <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={c.operationStatus} /></td>
                          <td className="whitespace-nowrap px-3 py-3"><AvatarChip name={c.operationOwner} showName /></td>
                          <td className="whitespace-nowrap px-3 py-3 text-right">
                            <AmountCell value={Number(((c.totalAmount || 0) / 10000).toFixed(1))} unit="万" decimals={1} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-center">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F8FAFC] px-2.5 py-0.5 tabular-nums text-slate-600 ring-1 ring-inset ring-[#E2E8F0]">
                              <strong className="font-semibold text-slate-900">{c.projectCount}</strong>
                              <span className="text-slate-300">/</span>
                              <span>{c.coopCount}</span>
                              <span className="text-slate-300">/</span>
                              <span>{c.visitCount}</span>
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right">
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${
                                c.satisfaction >= 4.8
                                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                                  : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                              }`}
                            >
                              {c.satisfaction.toFixed(1)} ★
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-5 py-3 tabular-nums text-slate-400">{c.lastVisitAt}</td>
                        </>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={customers.length}
            filteredTotal={filtered.length}
            summaryMetrics={[
              { label: '累计合作总额', value: `¥${filteredRevenueWan.toFixed(1)} 万`, tone: 'brand' },
            ]}
          />
        </SurfaceCard>
      </div>

      {/* 客户 360° 全景档案与经营状态抽屉 */}
      <Drawer
        open={Boolean(activeCustomer)}
        onClose={() => {
          setActiveCustomerId(null);
          setDrawerTab('overview');
        }}
        title={activeCustomer?.name || ''}
        subtitle={activeCustomer ? `${activeCustomer.industry1} · ${activeCustomer.industry2}` : ''}
        widthClass="max-w-2xl"
      >
        {activeCustomer && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-1.5 border-b border-[#E2E8F0] pb-3">
              {[
                { id: 'overview', label: '客户全景概览' },
                { id: 'contacts', label: `联系人 (${activeCustomer.contacts?.length || 1})` },
                { id: 'projects', label: `关联项目 (${relatedProjects.length})` },
                { id: 'billing', label: '开票与履约汇总' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDrawerTab(t.id as typeof drawerTab)}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    drawerTab === t.id
                      ? 'bg-[#2356D8] text-white'
                      : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E7EDF5]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {drawerTab === 'overview' && (
              <div className="space-y-5">
                <div>
                  <div className="mb-2 font-medium text-slate-500">经营状态</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['待经营', '经营中', '运行中'] as CustomerRecord['operationStatus'][]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => updateCustomer(activeCustomer.id, { operationStatus: st })}
                        className={`rounded-lg border py-2 text-xs font-medium transition ${
                          activeCustomer.operationStatus === st
                            ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm'
                            : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 hover:border-[#C7D8FE] hover:text-[#2356D8]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 border-y border-[#EDF2F7] py-4">
                  <div>
                    <div className="text-slate-400">客户等级</div>
                    <div className="mt-1"><StatusBadge value={activeCustomer.tier} /></div>
                  </div>
                  <div>
                    <div className="text-slate-400">累计合作总额</div>
                    <div className="mt-1 font-bold tabular-nums text-[#2356D8]">
                      {canUnmaskAmount
                        ? `¥${((activeCustomer.totalAmount || 0) / 10000).toFixed(1)}万`
                        : '¥ ***,***（权限脱敏）'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">销售 / 售前</div>
                    <div className="mt-1 font-medium text-slate-800">
                      {activeCustomer.salesOwner} / {activeCustomer.preSalesOwner}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">售后 / 经营</div>
                    <div className="mt-1 font-medium text-slate-800">
                      {activeCustomer.afterSalesOwner} / {activeCustomer.operationOwner}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">项目 / 合作 / 拜访</div>
                    <div className="mt-1 tabular-nums text-slate-800">
                      {activeCustomer.projectCount} / {activeCustomer.coopCount} / {activeCustomer.visitCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">满意度</div>
                    <div className="mt-1 font-semibold tabular-nums text-slate-900">{activeCustomer.satisfaction.toFixed(1)} / 5.0</div>
                  </div>
                </div>

                <div>
                  <div className="text-slate-400">办公地址</div>
                  <div className="mt-1 text-slate-700">{activeCustomer.address}</div>
                </div>
              </div>
            )}

            {drawerTab === 'contacts' && (
              <div className="space-y-2.5">
                {(activeCustomer.contacts && activeCustomer.contacts.length > 0
                  ? activeCustomer.contacts
                  : [
                      {
                        id: 'default-c',
                        name: '张信息总监',
                        gender: '男',
                        dept: '信息技术部',
                        title: 'CIO / 负责人',
                        tendency: '支持合作',
                        authority: '决策人',
                        phone: '13823110928',
                        email: 'cio@customer.cn',
                      },
                    ]
                ).map((ct) => (
                  <div key={ct.id} className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {ct.name} · <span className="font-normal text-slate-500">{ct.dept} / {ct.title}</span>
                      </span>
                      <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                        {ct.authority}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-4 font-mono text-[11px] text-slate-500">
                      <span>电话：{maskPhone(ct.phone, canUnmaskPhone)}</span>
                      <span>邮箱：{ct.email}</span>
                      <span>态度：{ct.tendency}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {drawerTab === 'projects' && (
              <div className="space-y-2.5">
                {relatedProjects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#CBD5E1] p-6 text-center text-slate-400">
                    暂无直接关联的在跟商机项目
                  </div>
                ) : (
                  relatedProjects.map((p) => (
                    <div key={p.id} className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{p.name}</span>
                        <StatusBadge value={p.winStatus} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>阶段：{p.stage} · 品牌：{p.brand}</span>
                        <span className="font-bold tabular-nums text-[#2356D8]">
                          {maskAmount(p.expectedAmount, canUnmaskAmount)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {drawerTab === 'billing' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-4">
                  <div>
                    <div className="text-slate-400">累计历史合作总额</div>
                    <div className="mt-1 font-bold tabular-nums text-slate-900">
                      {maskAmount(activeCustomer.totalAmount || 0, canUnmaskAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">在手合同实收回款率</div>
                    <div className="mt-1 font-semibold tabular-nums text-[#0F8A5F]">
                      {relatedContracts.length > 0
                        ? `已核销 ${billingSummary.rate}%（待收 ${maskAmount(billingSummary.unreceived, canUnmaskAmount)}）`
                        : '暂无在手未结合同 · 信用良好'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">历史交付 / 拜访次数</div>
                    <div className="mt-1 font-semibold tabular-nums text-slate-800">
                      {activeCustomer.deliveryCount} 次交付 · {activeCustomer.visitCount} 次拜访
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">发票抬头与税号</div>
                    <div className="mt-1 font-mono text-[11px] text-slate-600">91440300MA5D88219X</div>
                  </div>
                </div>

                {relatedContracts.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-slate-700">关联销售合同实时核销明细（{relatedContracts.length} 份）</div>
                    {relatedContracts.map((sc) => {
                      const rec = sc.receivedAmount ?? Math.round(((sc.amount || 0) * (sc.progress || 0)) / 100);
                      return (
                        <div key={sc.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{sc.title}</span>
                            <StatusBadge value={sc.status} />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                            <span>合同号：{sc.code}</span>
                            <span>
                              签约 {maskAmount(sc.amount || 0, canUnmaskAmount)} · 已收{' '}
                              <strong className="text-[#0F8A5F]">{maskAmount(rec, canUnmaskAmount)}</strong> ({sc.progress || 0}%)
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {relatedVisits.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-slate-700">关联工作日报与拜访记录（{relatedVisits.length} 条）</div>
                    {relatedVisits.slice(0, 4).map((dr) => (
                      <div key={dr.id} className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="font-semibold text-slate-700">
                            {dr.owner} · {dr.workType}（{dr.workMode}）
                          </span>
                          <span className="tabular-nums">{dr.date}</span>
                        </div>
                        <p className="mt-1 text-slate-600">{dr.result || dr.plan}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>

      <CustomerFormDrawer open={createOpen} onClose={() => setCreateOpen(false)} />
    </PageShell>
  );
};
