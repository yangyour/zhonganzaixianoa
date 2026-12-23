import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Briefcase,
  ClipboardCheck,
  Filter,
  FolderKanban,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { KpiCard } from '@/components/common/KpiCard';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  createRichItemTooltip,
  vGradient,
} from '@/components/common/EChart';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer } from '@/components/common/Drawer';
import {
  PageShell,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { AmountCell } from '@/components/ui/TableKit';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { CustomerRecord, ProjectRecord } from '@/types/oa';

export type RoleBoardType = 'sales' | 'presales' | 'aftersales' | 'business';

interface RoleDashboardPageProps {
  role: RoleBoardType;
}

export const RoleDashboardPage: React.FC<RoleDashboardPageProps> = ({ role }) => {
  const navigate = useNavigate();
  const { projects, customers, leads, hubData, openStartWorkflow } = useOAStore();
  const [inspectProject, setInspectProject] = useState<ProjectRecord | null>(null);
  const [inspectCustomer, setInspectCustomer] = useState<CustomerRecord | null>(null);

  const liveCounts = useMemo(() => {
    const activeDeliveries = (hubData.projectDelivery || []).filter((d) => d.status !== '完成').length;
    const active400 = (hubData.serviceManage || []).filter((s) => s.status !== '完成').length;
    const activeTests = (hubData.projectTest || []).filter((t) => t.status !== '完成').length;
    const activeLoans = (hubData.loanContracts || []).filter((l) => l.status !== '完成').length;
    const activeContracts = (hubData.salesContracts || []).filter((c) => c.status !== '已完成');
    const activeContractsWan = Math.round(activeContracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000);
    const activePurchases = (hubData.purchaseContracts || []).filter((p) => p.status !== '已完成').length;
    return {
      activeDeliveries,
      active400,
      activeTests,
      activeLoans,
      activeContractsCount: activeContracts.length,
      activeContractsWan,
      activePurchases,
    };
  }, [hubData]);

  const salesFunnelOption: EChartsOption = useMemo(() => {
    const stageOrder = ['线索挖掘', '需求挖掘', '方案评估', '标书评审', '商务谈判', '合同签约', '赢单交付'] as const;
    const stageCountAtLeast = (idx: number) =>
      projects.filter((p) => stageOrder.indexOf(p.stage) >= idx).length;
    const stages = [
      { value: leads.length + projects.length, name: '线索挖掘', c1: '#5382F3', c2: '#3B6BE6' },
      { value: Math.max(stageCountAtLeast(1), 1), name: '需求挖掘', c1: '#4474EE', c2: '#2F60E0' },
      { value: Math.max(stageCountAtLeast(2), 1), name: '方案评估', c1: '#3565E6', c2: '#2356D8' },
      { value: Math.max(stageCountAtLeast(3), 1), name: '标书评审', c1: '#2658D9', c2: '#1B44B0' },
      { value: Math.max(stageCountAtLeast(4), 1), name: '商务谈判', c1: '#1E4DC2', c2: '#163D9E' },
      { value: Math.max(stageCountAtLeast(5), 1), name: '合同签约', c1: '#146B8C', c2: '#0E7490' },
      { value: Math.max(stageCountAtLeast(6), 1), name: '赢单交付', c1: '#129A6A', c2: '#0F8A5F' },
    ];
    const totalTop = stages[0].value;
    const prevMap = new Map<string, number>();
    stages.forEach((s, i) => prevMap.set(s.name, i === 0 ? s.value : stages[i - 1].value));

    return {
      tooltip: createRichItemTooltip({
        unit: ' 个',
        total: totalTop,
        extraFormatter: (name, value) => {
          const prev = prevMap.get(name) ?? value;
          const stepRate = prev > 0 ? ((value / prev) * 100).toFixed(1) : '100.0';
          return `较上阶段留存率 <strong style="color:#0F8A5F;font-variant-numeric:tabular-nums;">${stepRate}%</strong>`;
        },
      }),
      series: [
        {
          type: 'funnel',
          left: '4%',
          right: '24%',
          top: 10,
          bottom: 10,
          minSize: '32%',
          maxSize: '100%',
          sort: 'descending',
          gap: 4,
          label: {
            show: true,
            position: 'inside',
            formatter: '{b}  {c}',
            color: '#FFFFFF',
            fontSize: 11.5,
            fontWeight: 600,
          },
          itemStyle: { borderWidth: 0, borderRadius: 5 },
          emphasis: {
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35, 86, 216, 0.25)' },
          },
          data: stages.map((s) => ({
            value: s.value,
            name: s.name,
            itemStyle: { color: vGradient(s.c1, s.c2) },
          })),
        },
        {
          type: 'funnel',
          left: '4%',
          right: '24%',
          top: 10,
          bottom: 10,
          minSize: '32%',
          maxSize: '100%',
          sort: 'descending',
          gap: 4,
          silent: true,
          itemStyle: { color: 'rgba(0,0,0,0)', borderWidth: 0 },
          labelLine: { show: true, length: 14, lineStyle: { color: '#CBD5E1', width: 1 } },
          label: {
            show: true,
            position: 'right',
            formatter: (params: { name: string; value: unknown }) => {
              const v = Number(params.value ?? 0);
              const pct = Math.round((v / totalTop) * 100);
              return `{pct|${pct}%}`;
            },
            rich: {
              pct: {
                color: '#334155',
                backgroundColor: '#F8FAFC',
                borderColor: '#DCE3EE',
                borderWidth: 1,
                borderRadius: 99,
                padding: [2, 7],
                fontSize: 10.5,
                fontWeight: 600,
              },
            },
          },
          data: stages.map((s) => ({ value: s.value, name: s.name })),
        },
      ],
    };
  }, [leads.length, projects]);

  const afterSalesRadarOption: EChartsOption = useMemo(() => {
    const scores = [4.85, 4.92, 4.95, 4.9, 4.88];
    const labels = ['及时性', '推荐度', '解决问题', '专业技能', '服务态度'];

    return {
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        borderColor: OA_CHART_COLORS.border,
        borderWidth: 1,
        padding: [10, 13],
        extraCssText:
          'border-radius: 12px; backdrop-filter: blur(12px); box-shadow: 0 12px 30px rgba(15, 23, 42, 0.11);',
      },
      legend: {
        bottom: 0,
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        itemGap: 18,
        textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted },
      },
      radar: {
        shape: 'circle',
        center: ['50%', '50%'],
        radius: '54%',
        axisNameGap: 8,
        splitNumber: 4,
        indicator: labels.map((name, i) => ({ name: `${name}\n{s|${scores[i].toFixed(2)}}`, max: 5 })),
        axisName: {
          color: '#334155',
          fontSize: 11.5,
          fontWeight: 500,
          lineHeight: 16,
          rich: {
            s: { color: OA_CHART_COLORS.cobalt, fontSize: 11, fontWeight: 700, align: 'center' },
          },
        },
        splitArea: { areaStyle: { color: ['#FFFFFF', '#F8FAFC', '#FFFFFF', '#F8FAFC'] } },
        splitLine: { lineStyle: { color: '#E2E8F0' } },
        axisLine: { lineStyle: { color: '#E2E8F0' } },
      },
      series: [
        {
          type: 'radar',
          data: [
            {
              value: [4.5, 4.5, 4.5, 4.5, 4.5],
              name: '行业标杆',
              symbol: 'none',
              lineStyle: { color: '#94A3B8', width: 1.5, type: 'dashed' },
              areaStyle: { color: 'rgba(148, 163, 184, 0.06)' },
              itemStyle: { color: '#94A3B8' },
            },
            {
              value: scores,
              name: '当前团队',
              symbol: 'circle',
              symbolSize: 6.5,
              areaStyle: {
                color: {
                  type: 'radial',
                  x: 0.5,
                  y: 0.5,
                  r: 0.6,
                  colorStops: [
                    { offset: 0, color: 'rgba(35, 86, 216, 0.06)' },
                    { offset: 1, color: 'rgba(35, 86, 216, 0.24)' },
                  ],
                },
              },
              lineStyle: { color: OA_CHART_COLORS.cobalt, width: 2.2 },
              itemStyle: { color: OA_CHART_COLORS.cobalt, borderColor: '#FFFFFF', borderWidth: 1.5 },
            },
          ],
        },
      ],
    };
  }, []);

  const businessBarOption: EChartsOption = useMemo(() => {
    const ar = [620, 740, 1180, 1640];
    const collected = [610, 725, 1090, 1290];
    const ap = [410, 490, 780, 1020];
    const collectRate = ar.map((a, i) => Number(((collected[i] / a) * 100).toFixed(1)));

    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v, seriesName) =>
          seriesName === '回款率' ? `${v.toFixed(1)}%` : `¥${v.toLocaleString('zh-CN')}万`,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const net = (collected[idx] ?? 0) - (ap[idx] ?? 0);
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">季度净现金流</span>
            <span style="font-weight:700;color:#0F8A5F;font-variant-numeric:tabular-nums;">+¥${net.toLocaleString('zh-CN')}万</span>
          </div>`;
        },
      }),
      legend: { bottom: 0, itemGap: 16, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 12, top: 18, bottom: 32, containLabel: true },
      xAxis: { type: 'category', data: ['Q1', 'Q2', 'Q3', 'Q4'], axisLine: { show: false } },
      yAxis: [
        {
          type: 'value',
          axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: 11 },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          min: 60,
          max: 105,
          axisLabel: { formatter: '{value}%', color: OA_CHART_COLORS.muted, fontSize: 11 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '应收',
          type: 'bar',
          barMaxWidth: 20,
          barGap: '22%',
          data: ar,
          itemStyle: { color: '#D4E0F7', borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '实收',
          type: 'bar',
          barMaxWidth: 20,
          data: collected,
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '应付',
          type: 'bar',
          barMaxWidth: 20,
          data: ap,
          itemStyle: { color: vGradient('#0F8A5F', '#2DB887'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
        },
        {
          name: '回款率',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.3,
          showSymbol: true,
          symbol: 'circle',
          symbolSize: 7,
          data: collectRate,
          lineStyle: { color: OA_CHART_COLORS.amber, width: 2.2 },
          itemStyle: { color: OA_CHART_COLORS.amber, borderColor: '#FFFFFF', borderWidth: 2 },
          emphasis: { focus: 'series' },
        },
      ],
    };
  }, []);

  return (
    <PageShell>
      {role === 'sales' && (
        <>
          <div className="grid grid-cols-2 gap-3.5 px-6 pt-4 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="今日计划" value={6} unit="项" subLabel="已完成 4" accent="blue" onClick={() => navigate('/application/synergy/application-list/lx_work_plan')} />
            <KpiCard label="超期项目" value={3} unit="个" trend="需督办" trendUp={false} accent="rose" onClick={() => navigate('/application/sales/productDistributionWarn')} />
            <KpiCard label="超期客户" value={5} unit="家" subLabel="超 15 天未跟进" accent="amber" onClick={() => navigate('/application/basics/CustomerOperationManage')} />
            <KpiCard label="学习进度" value="85%" subLabel="认证 3/4" accent="emerald" onClick={() => navigate('/application/synergy/application-list/lx_business_cultivate')} />
            <KpiCard label="待处理工单" value={2} unit="单" accent="violet" onClick={() => navigate('/application/synergy/application-list/lx_project_task')} />
            <KpiCard label="超时工单" value={1} unit="单" trend="临期" trendUp={false} accent="rose" onClick={() => navigate('/application/synergy/application-list/lx_project_task')} />
          </div>

          <div className="space-y-4 p-6 pt-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <SurfaceCard
                title="销售管道"
                icon={<Filter className="h-3.5 w-3.5" />}
                tone="brand"
                className="lg:col-span-5"
              >
                <EChart option={salesFunnelOption} height={284} />
              </SurfaceCard>

              <SurfaceCard
                title="季度关键项目"
                icon={<FolderKanban className="h-3.5 w-3.5" />}
                tone="emerald"
                extra={
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                    达成 118.4%
                  </span>
                }
                noPadding
                className="lg:col-span-7"
              >
                <div className="overflow-x-auto">
                  <table className="oa-table text-xs">
                    <thead>
                      <tr>
                        <th className="px-4 py-2.5">项目</th>
                        <th className="px-3 py-2.5">赢单</th>
                        <th className="px-3 py-2.5">阶段</th>
                        <th className="px-3 py-2.5 text-right">预签额</th>
                        <th className="px-4 py-2.5">风险</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projects.slice(0, 6).map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => setInspectProject(p)}
                          className="oa-row group cursor-pointer"
                        >
                          <td className="max-w-[240px] truncate px-4 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                            {p.name}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5"><StatusBadge value={p.winStatus} /></td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{p.stage}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <AmountCell value={Number((p.expectedAmount / 10000).toFixed(1))} unit="万" decimals={1} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5"><StatusBadge value={p.riskType} /></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={3} className="px-4 py-2.5 text-slate-500">
                          关键项目小计（{projects.slice(0, 6).length} 个）
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <AmountCell
                            value={Number((projects.slice(0, 6).reduce((s, p) => s + p.expectedAmount, 0) / 10000).toFixed(1))}
                            unit="万"
                            decimals={1}
                            tone="brand"
                          />
                        </td>
                        <td className="px-4 py-2.5" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </SurfaceCard>
            </div>

            <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
              <KpiCard label="本月电话" value={148} unit="通" subLabel="团队第 2" accent="blue" sparkline={[96, 112, 124, 130, 141, 148]} />
              <KpiCard label="本月拜访" value={29} unit="次" subLabel="团队第 1" accent="emerald" sparkline={[16, 19, 21, 24, 26, 29]} />
              <KpiCard label="新增立项" value={11} unit="个" trend="+37.5%" accent="violet" sparkline={[5, 6, 7, 8, 9, 11]} />
              <KpiCard label="新增商机" value="1,286" unit="万" subLabel="团队第 1" accent="amber" sparkline={[640, 780, 910, 1040, 1160, 1286]} />
            </div>
          </div>
        </>
      )}

      {role === 'presales' && (
        <>
          <div className="grid grid-cols-2 gap-3.5 px-6 pt-4 lg:grid-cols-4">
            <KpiCard label="支撑项目" value={18} unit="个" subLabel="商机额 2,840 万" accent="blue" sparkline={[11, 13, 14, 15, 17, 18]} onClick={() => navigate('/application/sales/projectManage')} />
            <KpiCard label="赢单贡献" value="1,642" unit="万" trend="团队 #1" accent="emerald" sparkline={[820, 980, 1150, 1320, 1490, 1642]} />
            <KpiCard label="方案通过率" value="94.6%" trend="+6.2%" accent="violet" sparkline={[84, 87, 89, 91, 93, 94.6]} />
            <KpiCard label="方案 / 培训" value="42 / 9" unit="份/场" accent="amber" sparkline={[24, 28, 31, 35, 39, 42]} />
          </div>
          <div className="p-6 pt-4">
            <SurfaceCard
              title="支撑项目管道"
              icon={<Briefcase className="h-3.5 w-3.5" />}
              tone="brand"
              badge={`${projects.slice(0, 7).length} 项`}
              noPadding
            >
              <div className="overflow-x-auto">
                <table className="oa-table text-xs">
                  <thead>
                    <tr>
                      <th className="px-5 py-2.5">项目名称</th>
                      <th className="px-3 py-2.5">客户</th>
                      <th className="px-3 py-2.5">品牌</th>
                      <th className="px-3 py-2.5">阶段</th>
                      <th className="px-3 py-2.5 text-right">预签额</th>
                      <th className="px-5 py-2.5 text-right">投入工时</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projects.slice(0, 7).map((p, i) => (
                      <tr
                        key={p.id}
                        onClick={() => setInspectProject(p)}
                        className="oa-row group cursor-pointer"
                      >
                        <td className="px-5 py-3 font-semibold text-slate-900 group-hover:text-[#2356D8]">{p.name}</td>
                        <td className="px-3 py-3 text-slate-600">{p.customerName}</td>
                        <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={p.brand} /></td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-600">{p.stage}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <AmountCell value={Number((p.expectedAmount / 10000).toFixed(1))} unit="万" decimals={1} />
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums text-slate-500">{(i + 2) * 14} h</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4} className="px-5 py-2.5 text-slate-500">
                        支撑管道合计（{projects.slice(0, 7).length} 项）
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <AmountCell
                          value={Number((projects.slice(0, 7).reduce((s, p) => s + p.expectedAmount, 0) / 10000).toFixed(1))}
                          unit="万"
                          decimals={1}
                          tone="brand"
                        />
                      </td>
                      <td className="px-5 py-2.5 text-right tabular-nums text-slate-700">
                        {projects.slice(0, 7).reduce((s, _, i) => s + (i + 2) * 14, 0)} h
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </SurfaceCard>
          </div>
        </>
      )}

      {role === 'aftersales' && (
        <>
          <div className="grid grid-cols-2 gap-3.5 px-6 pt-4 md:grid-cols-5">
            <KpiCard label="在手交付" value={liveCounts.activeDeliveries} unit="个" accent="blue" onClick={() => navigate('/application/consign/projectDeliveryOverview')} />
            <KpiCard label="待处理 400" value={liveCounts.active400} unit="单" accent="rose" onClick={() => navigate('/application/consign/serviceManagementOverview')} />
            <KpiCard label="本月待巡检" value={customers.length} unit="家" accent="amber" onClick={() => navigate('/application/consign/application-list/lx_project_inspection')} />
            <KpiCard label="POC 测试" value={liveCounts.activeTests} unit="项" accent="violet" onClick={() => navigate('/application/consign/projectTestOverview')} />
            <KpiCard label="客户满意度" value="4.90" unit="/ 5.0" trend="团队 #1" accent="emerald" />
          </div>
          <div className="grid grid-cols-1 gap-4 p-6 pt-4 lg:grid-cols-12">
            <SurfaceCard
              title="待巡检客户"
              icon={<ClipboardCheck className="h-3.5 w-3.5" />}
              tone="amber"
              noPadding
              className="lg:col-span-7"
            >
              <table className="oa-table text-xs">
                <thead>
                  <tr>
                    <th className="px-4 py-2.5">客户名称</th>
                    <th className="px-3 py-2.5">等级</th>
                    <th className="px-3 py-2.5">售后</th>
                    <th className="px-3 py-2.5">最近拜访</th>
                    <th className="px-4 py-2.5 text-right">评分</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.slice(0, 6).map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => setInspectCustomer(c)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">{c.name}</td>
                      <td className="whitespace-nowrap px-3 py-2.5"><StatusBadge value={c.tier} /></td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{c.afterSalesOwner}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-400">{c.lastVisitAt}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                          {c.satisfaction.toFixed(1)} ★
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SurfaceCard>
            <SurfaceCard
              title="满意度五维评分"
              icon={<Star className="h-3.5 w-3.5" />}
              tone="brand"
              className="lg:col-span-5"
            >
              <EChart option={afterSalesRadarOption} height={282} />
            </SurfaceCard>
          </div>
        </>
      )}

      {role === 'business' && (
        <>
          <div className="grid grid-cols-1 gap-3.5 px-6 pt-4 sm:grid-cols-3">
            <KpiCard label="待处理借测" value={liveCounts.activeLoans} unit="单" subLabel="在途样机跟踪" accent="amber" onClick={() => navigate('/application/commerce/loanContractsOverview')} />
            <KpiCard label="在履约销售合同" value={liveCounts.activeContractsCount} unit="份" subLabel={`合计 ${liveCounts.activeContractsWan} 万`} accent="blue" onClick={() => navigate('/application/commerce/contractsOverview')} />
            <KpiCard label="待执行采购" value={liveCounts.activePurchases} unit="单" subLabel="准确率 99.4%" accent="emerald" onClick={() => navigate('/application/commerce/purchaseContractsOverview')} />
          </div>
          <div className="grid grid-cols-1 gap-4 p-6 pt-4 lg:grid-cols-12">
            <SurfaceCard
              title="应收 / 实收 / 应付"
              icon={<BarChart3 className="h-3.5 w-3.5" />}
              tone="brand"
              className="lg:col-span-7"
            >
              <EChart option={businessBarOption} height={264} />
            </SurfaceCard>
            <SurfaceCard
              title="效能与异常"
              icon={<Activity className="h-3.5 w-3.5" />}
              tone="rose"
              className="lg:col-span-5"
            >
              <div className="divide-y divide-[#EDF2F7] text-xs">
                {[
                  { label: '自产单据准确率', val: '99.4%', st: '已完成', to: '/application/commerce/contractsOverview' },
                  { label: '过单流转及时率', val: '96.8%', st: '已完成', to: '/application/commerce/purchaseContractsOverview' },
                  { label: '超 30 天未开票合同', val: '2 份', st: '待处理', to: '/application/commerce/application-list/lx_invoice_list' },
                  { label: '到期未退库借测设备', val: '1 台', st: '已超时', to: '/application/commerce/loanContractsOverview' },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => navigate(item.to)}
                    className="group -mx-2 flex w-[calc(100%+16px)] items-center justify-between rounded-lg px-2 py-3 text-left transition hover:bg-[#F5F8FF]"
                  >
                    <span className="text-slate-600 group-hover:text-slate-900">{item.label}</span>
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold tabular-nums text-slate-900">{item.val}</span>
                      <StatusBadge value={item.st} />
                      <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#2356D8]" />
                    </div>
                  </button>
                ))}
              </div>
            </SurfaceCard>
          </div>
        </>
      )}

      {/* 项目速览抽屉 */}
      <Drawer
        open={Boolean(inspectProject)}
        onClose={() => setInspectProject(null)}
        title={inspectProject?.name || ''}
        subtitle={inspectProject ? `${inspectProject.code} · ${inspectProject.customerName}` : ''}
        widthClass="max-w-lg"
        footer={
          inspectProject ? (
            <button
              type="button"
              onClick={() => {
                const name = inspectProject.name;
                setInspectProject(null);
                navigate(`/application/sales/projectManage?q=${encodeURIComponent(name)}`);
              }}
              className="oa-btn-brand ml-auto text-xs"
            >
              前往项目管理
            </button>
          ) : null
        }
      >
        {inspectProject && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 border-b border-[#EDF2F7] pb-4">
              <div>
                <div className="text-slate-400">赢单状态</div>
                <div className="mt-1"><StatusBadge value={inspectProject.winStatus} /></div>
              </div>
              <div>
                <div className="text-slate-400">预签金额</div>
                <div className="mt-1 font-bold tabular-nums text-[#2356D8]">
                  ¥{(inspectProject.expectedAmount / 10000).toFixed(1)}万
                </div>
              </div>
              <div>
                <div className="text-slate-400">当前阶段</div>
                <div className="mt-1 font-medium text-slate-800">{inspectProject.stage}</div>
              </div>
              <div>
                <div className="text-slate-400">风险类型</div>
                <div className="mt-1"><StatusBadge value={inspectProject.riskType} /></div>
              </div>
              <div>
                <div className="text-slate-400">品牌</div>
                <div className="mt-1"><StatusBadge value={inspectProject.brand} /></div>
              </div>
              <div>
                <div className="text-slate-400">负责人</div>
                <div className="mt-1 font-medium text-slate-800">
                  {inspectProject.salesOwner} / {inspectProject.preSalesOwner}
                </div>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">推进策略</div>
              <p className="mt-1.5 leading-relaxed text-slate-700">{inspectProject.strategyPlan || '暂无'}</p>
            </div>
          </div>
        )}
      </Drawer>

      {/* 客户巡检速览抽屉 */}
      <Drawer
        open={Boolean(inspectCustomer)}
        onClose={() => setInspectCustomer(null)}
        title={inspectCustomer?.name || ''}
        subtitle={inspectCustomer ? `${inspectCustomer.industry1} · ${inspectCustomer.industry2}` : ''}
        widthClass="max-w-lg"
        footer={
          inspectCustomer ? (
            <button
              type="button"
              onClick={() => {
                setInspectCustomer(null);
                const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_400') || WORKFLOW_TEMPLATES[0];
                openStartWorkflow(tpl);
              }}
              className="oa-btn-brand ml-auto text-xs"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              发起服务工单
            </button>
          ) : null
        }
      >
        {inspectCustomer && (
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="border-b border-[#EDF2F7] pb-2.5">
              <div className="text-slate-400">客户等级</div>
              <div className="mt-1"><StatusBadge value={inspectCustomer.tier} /></div>
            </div>
            <div className="border-b border-[#EDF2F7] pb-2.5">
              <div className="text-slate-400">满意度</div>
              <div className="mt-1 font-bold tabular-nums text-[#2356D8]">{inspectCustomer.satisfaction.toFixed(1)} / 5.0</div>
            </div>
            <div className="border-b border-[#EDF2F7] pb-2.5">
              <div className="text-slate-400">销售 / 售后</div>
              <div className="mt-1 font-medium text-slate-800">
                {inspectCustomer.salesOwner} / {inspectCustomer.afterSalesOwner}
              </div>
            </div>
            <div className="border-b border-[#EDF2F7] pb-2.5">
              <div className="text-slate-400">最近拜访</div>
              <div className="mt-1 tabular-nums text-slate-700">{inspectCustomer.lastVisitAt}</div>
            </div>
            <div className="col-span-2">
              <div className="text-slate-400">办公地址</div>
              <div className="mt-1 text-slate-700">{inspectCustomer.address}</div>
            </div>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
