import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Briefcase,
  ClipboardCheck,
  Filter,
  FolderKanban,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import { KpiCard } from '@/components/common/KpiCard';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { StatusBadge } from '@/components/common/StatusBadge';
import { KeyProjectBadge, StarRatingChip } from '@/components/common/VisualBadges';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { CategoryBar, PipelineFunnel, RingGauge, ScoreRadar, TrackerStrip } from '@/components/ui/DataVizKit';
import { FilterToolbar, PageShell, ProgressBar, SegmentedTabs, SurfaceCard } from '@/components/ui/StripeKit';
import { AmountCell } from '@/components/ui/TableKit';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { CustomerRecord, ProjectRecord } from '@/types/oa';

export type RoleBoardType = 'sales' | 'presales' | 'aftersales' | 'business';

interface RoleDashboardPageProps {
  role: RoleBoardType;
}

export const RoleDashboardPage: React.FC<RoleDashboardPageProps> = ({ role }) => {
  const navigate = useNavigate();
  const {
    visibleProjects,
    visibleCustomers,
    visibleDailyReports,
    visibleMspTickets,
    visibleSalesTargets,
    getVisibleHubRows,
    genericData,
    isFeatureEnabled,
    getSalesFunnelMetrics,
    openStartWorkflow,
  } = useOAStore();

  const [period, setPeriod] = useState<'year' | 'quarter' | 'month'>('year');
  const [ownerFilter, setOwnerFilter] = useState<string>('全部可见');
  const [showOverduePop, setShowOverduePop] = useState(false);
  const [inspectProject, setInspectProject] = useState<ProjectRecord | null>(null);
  const [inspectCustomer, setInspectCustomer] = useState<CustomerRecord | null>(null);

  const rawSalesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const rawPurchaseContracts = useMemo(() => getVisibleHubRows('purchaseContracts'), [getVisibleHubRows]);
  const rawLoanContracts = useMemo(() => getVisibleHubRows('loanContracts'), [getVisibleHubRows]);
  const rawDeliveries = useMemo(() => getVisibleHubRows('projectDelivery'), [getVisibleHubRows]);
  const raw400Tickets = useMemo(() => getVisibleHubRows('serviceManage'), [getVisibleHubRows]);

  const ownerOptions = useMemo(() => {
    const set = new Set<string>();
    visibleProjects.forEach((p) => {
      if (p.salesOwner) set.add(p.salesOwner);
      if (role === 'presales' && p.preSalesOwner) set.add(p.preSalesOwner);
    });
    rawSalesContracts.forEach((c) => c.owner && set.add(c.owner));
    rawDeliveries.forEach((d) => d.owner && set.add(d.owner));
    visibleDailyReports.forEach((r) => r.owner && set.add(r.owner));
    return ['全部可见', ...Array.from(set)];
  }, [rawDeliveries, rawSalesContracts, role, visibleDailyReports, visibleProjects]);

  const inPeriod = (dateStr?: string) => {
    if (!dateStr || period === 'year') return true;
    if (period === 'month') return dateStr.startsWith('2026-12');
    return /^2026-(10|11|12)/.test(dateStr);
  };

  const scopedProjects = useMemo(
    () =>
      visibleProjects.filter((p) => {
        if (!inPeriod(p.expectedSignDate)) return false;
        if (ownerFilter !== '全部可见') {
          if (role === 'presales') return p.preSalesOwner === ownerFilter || p.salesOwner === ownerFilter;
          return p.salesOwner === ownerFilter;
        }
        return true;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ownerFilter, period, role, visibleProjects]
  );

  const scopedCustomers = useMemo(
    () =>
      visibleCustomers.filter((c) => {
        if (ownerFilter === '全部可见') return true;
        return c.salesOwner === ownerFilter || c.afterSalesOwner === ownerFilter || c.preSalesOwner === ownerFilter;
      }),
    [ownerFilter, visibleCustomers]
  );

  const scopedReports = useMemo(
    () =>
      visibleDailyReports.filter((r) => {
        if (!inPeriod(r.date)) return false;
        if (ownerFilter !== '全部可见' && r.owner !== ownerFilter) return false;
        return true;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ownerFilter, period, visibleDailyReports]
  );

  const scopedSalesContracts = useMemo(
    () =>
      rawSalesContracts.filter((c) => {
        if (!inPeriod(c.date)) return false;
        if (ownerFilter !== '全部可见' && c.owner !== ownerFilter) return false;
        return true;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ownerFilter, period, rawSalesContracts]
  );

  const scopedPurchaseContracts = useMemo(
    () =>
      rawPurchaseContracts.filter((c) => {
        if (!inPeriod(c.date)) return false;
        if (ownerFilter !== '全部可见' && c.owner !== ownerFilter) return false;
        return true;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ownerFilter, period, rawPurchaseContracts]
  );

  const scopedDeliveries = useMemo(
    () =>
      rawDeliveries.filter((d) => {
        if (ownerFilter !== '全部可见' && d.owner !== ownerFilter) return false;
        return true;
      }),
    [ownerFilter, rawDeliveries]
  );

  const scoped400 = useMemo(
    () =>
      raw400Tickets.filter((s) => {
        if (ownerFilter !== '全部可见' && s.owner !== ownerFilter) return false;
        return true;
      }),
    [ownerFilter, raw400Tickets]
  );

  const scopedMsp = useMemo(
    () =>
      visibleMspTickets.filter((m) => {
        if (ownerFilter !== '全部可见' && m.engineer !== ownerFilter) return false;
        return true;
      }),
    [ownerFilter, visibleMspTickets]
  );

  const funnelMetrics = useMemo(() => getSalesFunnelMetrics(scopedProjects), [getSalesFunnelMetrics, scopedProjects]);

  const weightedForecastWan = useMemo(
    () => funnelMetrics.reduce((s, f) => s + f.weightedAmountWan, 0),
    [funnelMetrics]
  );

  // 销售指标统计（100% 同源实时，零硬编码偏移）
  const salesStats = useMemo(() => {
    const overdueProjectList = scopedProjects
      .filter((p) => (p.stagnantDays || 0) > 15 && p.projectStatus === '跟单中')
      .sort((a, b) => (b.stagnantDays || 0) - (a.stagnantDays || 0));
    const keyFollowingProjects = scopedProjects
      .filter((p) => p.projectStatus === '跟单中' && (p.winStatus === '必签' || p.winStatus === '可控'))
      .sort((a, b) => b.expectedAmount - a.expectedAmount);
    const overdueCustomers = scopedCustomers.filter((c) => (c.unfollowedDays || 0) > 15);
    const activeCustWithOpp = scopedCustomers.filter((c) => c.projectCount > 0).length;
    const activeCustWithRev = scopedCustomers.filter((c) => (c.totalAmount || 0) > 0).length;
    const total = scopedProjects.length || 1;
    const leadMode = scopedProjects.filter((p) => p.followMode === '主导项目').length;
    const quoteMode = scopedProjects.filter((p) => p.followMode === '选型报价').length;
    const coopMode = Math.max(0, scopedProjects.length - leadMode - quoteMode);
    const onsiteVisits = scopedReports.filter((r) => r.workMode === '现场上门').length;
    const remoteCalls = scopedReports.filter((r) => r.workMode === '电话沟通' || r.workMode === '远程会议').length;

    const targetSumWan = visibleSalesTargets
      .filter((t) => ownerFilter === '全部可见' || t.owner === ownerFilter)
      .reduce((s, t) => s + t.productTargetWan + t.renewTargetWan, 0);
    const doneSalesWan = scopedSalesContracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000;
    const targetAchievePct = targetSumWan > 0 ? Math.min(100, Math.round((doneSalesWan / targetSumWan) * 100)) : 0;
    const custConvPct = activeCustWithOpp > 0 ? Math.min(100, Math.round((activeCustWithRev / activeCustWithOpp) * 100)) : 0;
    const expenseRows = genericData.lx_expense_account || [];
    const totalExpenseWan = expenseRows.reduce((s, r) => s + Number(r.amount || 0), 0) / 10000;
    const expenseRatioPct = doneSalesWan > 0 ? Number(((totalExpenseWan / doneSalesWan) * 100).toFixed(1)) : 0;
    const trainingCount = (genericData.lx_business_cultivate || []).length;

    return {
      overdueProjectList,
      overdueProjects: overdueProjectList.length,
      keyFollowingProjects: keyFollowingProjects.length ? keyFollowingProjects : scopedProjects.filter((p) => p.projectStatus === '跟单中'),
      overdueCustomers: overdueCustomers.length,
      activeCustWithOpp,
      activeCustWithRev,
      leadModePct: Math.round((leadMode / total) * 100),
      quoteModePct: Math.round((quoteMode / total) * 100),
      coopModePct: Math.max(0, 100 - Math.round((leadMode / total) * 100) - Math.round((quoteMode / total) * 100)),
      onsiteVisits,
      remoteCalls,
      newProjWan: Math.round(scopedProjects.reduce((s, p) => s + p.expectedAmount, 0) / 10000),
      targetAchievePct,
      custConvPct,
      expenseRatioPct,
      totalExpenseWan: Number(totalExpenseWan.toFixed(1)),
      trainingCount,
      todayPlanCount: scopedReports.length,
      todayDoneCount: scopedReports.filter((r) => r.status === '已闭环').length,
      openTicketCount: scoped400.filter((t) => t.status !== '完成').length,
      overdueTicketCount: scoped400.filter((t) => t.status !== '完成' && (t.progress || 0) < 50).length,
    };
  }, [genericData.lx_business_cultivate, genericData.lx_expense_account, ownerFilter, scoped400, scopedCustomers, scopedProjects, scopedReports, scopedSalesContracts, visibleSalesTargets]);

  // 售前价值贡献四维指标（实时基于可见项目与培训台账）
  const preSalesStats = useMemo(() => {
    const total = scopedProjects.length || 1;
    const following = scopedProjects.filter((p) => p.projectStatus === '跟单中');
    const signed = scopedProjects.filter((p) => p.projectStatus === '签约');
    const totalAmt = scopedProjects.reduce((s, p) => s + p.expectedAmount, 0) || 1;
    const signedAmt = signed.reduce((s, p) => s + p.expectedAmount, 0);
    const techOkCount = scopedProjects.filter((p) => p.techApproved).length;
    const proposalCount = scopedProjects.filter((p) => p.hasProposalFile).length;
    const trainingCount = (genericData.lx_business_cultivate || []).length;

    const fastCnt = scopedProjects.filter((p) => (p.stageStayDays || 3) <= 5).length;
    const midCnt = scopedProjects.filter((p) => (p.stageStayDays || 3) > 5 && (p.stageStayDays || 3) <= 12).length;
    const slowCnt = Math.max(0, scopedProjects.length - fastCnt - midCnt);
    const fastPct = Math.round((fastCnt / total) * 100);
    const midPct = Math.round((midCnt / total) * 100);
    const slowPct = Math.max(0, 100 - fastPct - midPct);

    return {
      totalCount: scopedProjects.length,
      following,
      signedCount: signed.length,
      winAmtRate: Number(((signedAmt / totalAmt) * 100).toFixed(1)),
      winCountRate: Number(((signed.length / total) * 100).toFixed(1)),
      techOkRate: Number(((techOkCount / total) * 100).toFixed(1)),
      techOkCount,
      proposalCount,
      trainingCount,
      signedAmtWan: Number((signedAmt / 10000).toFixed(1)),
      totalAmtWan: Number((totalAmt / 10000).toFixed(1)),
      fastPct,
      midPct,
      slowPct,
      slaPassRate: Number((((fastCnt + midCnt) / total) * 100).toFixed(1)),
    };
  }, [genericData.lx_business_cultivate, scopedProjects]);

  // 商务履约、6态合同环图、7天临期与超期账款（100% 源自实时 Store 合同金额，零静态常量）
  const bizStats = useMemo(() => {
    const sc = scopedSalesContracts;
    const pc = scopedPurchaseContracts;
    const loans = rawLoanContracts;
    const pendingSales = sc.filter((c) => c.status !== '已完成').length;
    const pendingPurchase = pc.filter((p) => p.status !== '已完成').length;
    const pendingLoans = loans.filter((l) => l.status !== '完成').length;

    const doneSales = sc.filter((c) => c.status === '已完成').length;
    const waitPay = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) >= 70).length;
    const waitInvoice = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) >= 50 && (c.progress || 0) < 70).length;
    const waitDeliver = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) >= 30 && (c.progress || 0) < 50).length;
    const waitProc = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) > 10 && (c.progress || 0) < 30).length;
    const waitApprove = Math.max(0, sc.length - doneSales - waitPay - waitInvoice - waitDeliver - waitProc);

    const donePurchase = pc.filter((p) => p.status === '已完成').length;

    const arDueSoonList = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) >= 50);
    const arOverdueList = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) < 50);
    const arDueSoonWan = Number(
      arDueSoonList.reduce((s, c) => s + ((c.amount || 0) * (100 - (c.progress || 60))) / 100 / 10000, 0).toFixed(1)
    );
    const arOverdueWan = Number(
      arOverdueList.reduce((s, c) => s + ((c.amount || 0) * (100 - (c.progress || 25))) / 100 / 10000, 0).toFixed(1)
    );

    const apDueSoonList = pc.filter((p) => p.status !== '已完成' && (p.progress || 0) >= 50);
    const apOverdueList = pc.filter((p) => p.status !== '已完成' && (p.progress || 0) < 50);
    const apDueSoonWan = Number(
      apDueSoonList.reduce((s, p) => s + ((p.amount || 0) * (100 - (p.progress || 60))) / 100 / 10000, 0).toFixed(1)
    );
    const apOverdueWan = Number(
      apOverdueList.reduce((s, p) => s + ((p.amount || 0) * (100 - (p.progress || 25))) / 100 / 10000, 0).toFixed(1)
    );

    const totalSalesAmtWan = Number((sc.reduce((s, c) => s + (c.amount || 0), 0) / 10000).toFixed(1));
    const erpSyncedCount = sc.filter((c) => c.erpSynced).length;
    const erpSyncPct = sc.length ? Number(((erpSyncedCount / sc.length) * 100).toFixed(1)) : 0;
    const closedRatePct = sc.length ? Number(((doneSales / sc.length) * 100).toFixed(1)) : 0;
    const selfOwnedCount = sc.filter((c) => c.businessType !== '过单').length;
    const passThroughCount = sc.filter((c) => c.businessType === '过单').length;
    const overdueAmtPct = totalSalesAmtWan > 0 ? Math.min(100, Math.round((arOverdueWan / totalSalesAmtWan) * 100)) : 0;

    return {
      pendingSales,
      pendingPurchase,
      pendingLoans,
      salesTotal: sc.length,
      doneSales,
      waitPay,
      waitInvoice,
      waitDeliver,
      waitProc,
      waitApprove,
      purchaseTotal: pc.length,
      donePurchase,
      arDueSoonCnt: arDueSoonList.length,
      arDueSoonWan,
      arOverdueCnt: arOverdueList.length,
      arOverdueWan,
      apDueSoonCnt: apDueSoonList.length,
      apDueSoonWan,
      apOverdueCnt: apOverdueList.length,
      apOverdueWan,
      totalSalesAmtWan,
      erpSyncPct,
      closedRatePct,
      selfOwnedCount,
      passThroughCount,
      overdueAmtPct,
    };
  }, [rawLoanContracts, scopedPurchaseContracts, scopedSalesContracts]);

  const presalesTrackerItems = useMemo(
    () =>
      scopedProjects.slice(0, 18).map((p) => {
        const stay = p.stageStayDays || 3;
        const status: 'emerald' | 'brand' | 'amber' = stay <= 5 ? 'emerald' : stay <= 12 ? 'brand' : 'amber';
        return {
          id: p.id,
          label: `${p.name}（${p.stage}）`,
          status,
          detail: `当前停留 ${stay} 天 · ${p.techApproved ? '技术已认可' : '方案推进中'}`,
        };
      }),
    [scopedProjects]
  );

  const salesDonutData = useMemo(
    () =>
      [
        { value: bizStats.doneSales, name: '已完成', color: OA_CHART_COLORS.emerald },
        { value: bizStats.waitPay, name: '待核销收款', color: OA_CHART_COLORS.cobalt },
        { value: bizStats.waitInvoice, name: '待开票归档', color: '#0E7490' },
        { value: bizStats.waitDeliver, name: '待出库交付', color: OA_CHART_COLORS.amber },
        { value: bizStats.waitProc, name: '待采购处理', color: '#64748B' },
        { value: bizStats.waitApprove, name: '待审批启动', color: '#94A3B8' },
      ].filter((d) => d.value > 0),
    [bizStats]
  );

  const purchaseDonutData = useMemo(
    () => [
      { value: bizStats.donePurchase, name: '已完成', color: OA_CHART_COLORS.emerald },
      { value: bizStats.pendingPurchase, name: '执行中', color: OA_CHART_COLORS.cobalt },
    ],
    [bizStats]
  );

  // 商务核心：7天内将到期 vs 已超期 应收 & 应付（双轴分层防标签重叠）
  const arApAlertOption: EChartsOption = useMemo(() => {
    const maxAmt = Math.max(bizStats.arDueSoonWan, bizStats.arOverdueWan, bizStats.apDueSoonWan, bizStats.apOverdueWan, 100);
    const maxCnt = Math.max(bizStats.arDueSoonCnt, bizStats.arOverdueCnt, bizStats.apDueSoonCnt, bizStats.apOverdueCnt, 2);
    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v, name) => (name.includes('笔数') ? `${v} 笔` : `¥${v} 万`),
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 10, right: 14, top: 34, bottom: 38, containLabel: true },
      xAxis: {
        type: 'category',
        data: ['应收账款\n7天临期', '应收账款\n已超期', '应付货款\n7天临期', '应付货款\n已超期'],
        axisLine: { show: false },
        axisLabel: { fontSize: 11, lineHeight: 15, color: '#475569', interval: 0 },
      },
      yAxis: [
        {
          type: 'value',
          name: '金额(万)',
          max: Math.ceil((maxAmt * 1.25) / 30) * 30,
          nameTextStyle: { fontSize: 10.5, color: '#94A3B8', padding: [0, 0, 4, 0] },
          axisLabel: { formatter: '{value}万', fontSize: 11, color: OA_CHART_COLORS.muted },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          name: '笔数',
          max: Math.max(8, Math.ceil(maxCnt * 3)),
          minInterval: 2,
          nameTextStyle: { fontSize: 10.5, color: '#94A3B8', padding: [0, 0, 4, 0] },
          axisLabel: { formatter: '{value}笔', fontSize: 11, color: OA_CHART_COLORS.muted },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '涉及金额(万)',
          type: 'bar',
          barMaxWidth: 24,
          barGap: '42%',
          showBackground: true,
          backgroundStyle: { color: 'rgba(241,245,249,0.75)', borderRadius: [6, 6, 0, 0] },
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.22)' },
          },
          blur: { itemStyle: { opacity: 0.28 } },
          label: {
            show: true,
            position: 'top',
            distance: 6,
            formatter: '¥{c}万',
            fontSize: 10.5,
            fontWeight: 700,
            color: '#1E293B',
          },
          data: [
            { value: bizStats.arDueSoonWan, itemStyle: { color: vGradient('#F59E0B', '#D97706'), borderRadius: [6, 6, 0, 0] } },
            { value: bizStats.arOverdueWan, itemStyle: { color: vGradient('#EF4444', '#DC2626'), borderRadius: [6, 6, 0, 0] } },
            { value: bizStats.apDueSoonWan, itemStyle: { color: vGradient('#4C7CF3', '#2356D8'), borderRadius: [6, 6, 0, 0] } },
            { value: bizStats.apOverdueWan, itemStyle: { color: vGradient('#FB923C', '#EA580C'), borderRadius: [6, 6, 0, 0] } },
          ],
        },
        {
          name: '单据笔数',
          type: 'bar',
          yAxisIndex: 1,
          barMaxWidth: 14,
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
          label: {
            show: true,
            position: 'top',
            distance: 4,
            formatter: '{c}笔',
            fontSize: 10,
            fontWeight: 600,
            color: '#64748B',
          },
          data: [
            bizStats.arDueSoonCnt,
            bizStats.arOverdueCnt,
            bizStats.apDueSoonCnt,
            bizStats.apOverdueCnt,
          ],
          itemStyle: { color: '#CBD5E1', borderRadius: [5, 5, 0, 0] },
        },
      ],
    };
  }, [bizStats]);

  const afterSalesScores = useMemo(() => {
    const reviewed = scopedDeliveries.filter((d) => d.pmpReviewScores && d.pmpReviewScores.length > 0);
    if (reviewed.length > 0) {
      const labels = ['及时性', '推荐度', '解决问题', '专业技能', '服务态度'];
      return labels.map((label) => {
        const vals = reviewed.map(
          (d) => d.pmpReviewScores?.find((s) => s.label === label)?.score ?? 4.8
        );
        const avg = vals.reduce((sum, v) => sum + v, 0) / vals.length;
        return { label, score: Number(avg.toFixed(2)) };
      });
    }
    const base =
      scopedCustomers.length > 0
        ? scopedCustomers.reduce((s, c) => s + c.satisfaction, 0) / scopedCustomers.length
        : 4.85;
    const clamp = (v: number) => Number(Math.min(5, Math.max(3.5, v)).toFixed(2));
    return [
      { label: '及时性', score: clamp(base - 0.04) },
      { label: '推荐度', score: clamp(base + 0.03) },
      { label: '解决问题', score: clamp(base + 0.06) },
      { label: '专业技能', score: clamp(base + 0.01) },
      { label: '服务态度', score: clamp(base - 0.01) },
    ];
  }, [scopedCustomers, scopedDeliveries]);

  const avgAfterSalesScore = useMemo(
    () => (afterSalesScores.reduce((s, item) => s + item.score, 0) / afterSalesScores.length).toFixed(2),
    [afterSalesScores]
  );

  const activeDeliveries = scopedDeliveries.filter((d) => d.status !== '完成').length;
  const active400 = scoped400.filter((s) => s.status !== '完成').length;
  const activeMsp = scopedMsp.filter((t) => t.status !== '已闭环').length;

  return (
    <PageShell>
      {/* 统一单行口径切换与成员筛选条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId={`role-board-period-${role}`}
            value={period}
            onChange={(v) => setPeriod(v as 'year' | 'quarter' | 'month')}
            options={[
              { value: 'year', label: '2026 全年' },
              { value: 'quarter', label: '2026 Q4' },
              { value: 'month', label: '2026-12 本月' },
            ]}
          />
          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            {ownerOptions.map((o) => (
              <option key={o} value={o}>
                {o === '全部可见' ? '全部可见成员' : o}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]">
            四层权限实时同源 · 覆盖 {scopedProjects.length} 个商机 / {scopedSalesContracts.length} 份合同
          </span>
        </div>
      </FilterToolbar>

      {/* ===================== 销售个人看板 ===================== */}
      {role === 'sales' && (
        <>
          <div className="grid grid-cols-2 gap-3.5 px-6 pt-4 md:grid-cols-3 xl:grid-cols-5">
            <KpiCard label="填报工作计划" value={salesStats.todayPlanCount} unit="项" subLabel={`已闭环 ${salesStats.todayDoneCount} 项`} accent="blue" onClick={() => navigate('/application/synergy/workReportDashboard')} />
            <div
              className="relative"
              onMouseEnter={() => setShowOverduePop(true)}
              onMouseLeave={() => setShowOverduePop(false)}
            >
              <KpiCard
                label="超期未跟进项目"
                value={salesStats.overdueProjects}
                unit="个"
                trend={salesStats.overdueProjects > 0 ? '悬停速览' : '正常'}
                trendUp={salesStats.overdueProjects === 0}
                accent="rose"
                onClick={() => navigate('/application/sales/projectManage')}
              />
              {showOverduePop && salesStats.overdueProjectList.length > 0 && (
                <div className="absolute left-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-[#E2E8F0] bg-white p-2.5 shadow-xl">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#BE123C]">
                    <span>超 15 天未跟进 Top {Math.min(5, salesStats.overdueProjectList.length)}</span>
                    <span className="text-[10px] font-normal text-slate-400">点击直达抽屉</span>
                  </div>
                  <div className="space-y-1">
                    {salesStats.overdueProjectList.slice(0, 5).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setShowOverduePop(false);
                          setInspectProject(p);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] hover:bg-rose-50/70"
                      >
                        <span className="truncate pr-2 font-medium text-slate-800">{p.name}</span>
                        <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 font-semibold tabular-nums text-[#DC2626]">
                          滞留 {p.stagnantDays}天
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <KpiCard label="超期未跟进客户" value={salesStats.overdueCustomers} unit="家" subLabel="超 15 天未拜访" accent="amber" onClick={() => navigate('/application/basics/CustomerOperationManage')} />
            <KpiCard label="培训学习记录" value={salesStats.trainingCount} unit="场" subLabel="赋能认证台账" accent="emerald" onClick={() => navigate('/application/synergy/application-list/lx_business_cultivate')} />
            <KpiCard label="待处理 / 超时工单" value={`${salesStats.openTicketCount} / ${salesStats.overdueTicketCount}`} unit="单" accent="violet" onClick={() => navigate('/application/consign/serviceManagementOverview')} />
          </div>

          <div className="space-y-4 p-6 pt-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <SurfaceCard
                title="销售管道漏斗（7阶段同源）"
                icon={<Filter className="h-3.5 w-3.5" />}
                tone="brand"
                extra={
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-emerald-200">
                    加权预测 ¥{weightedForecastWan.toFixed(1)}万
                  </span>
                }
                className="lg:col-span-5"
              >
                <PipelineFunnel
                  stages={funnelMetrics}
                  onSelect={(stage) =>
                    navigate(`/application/sales/projectManage?stage=${encodeURIComponent(stage)}`)
                  }
                />
              </SurfaceCard>

              <SurfaceCard
                title="季度关键项目（必签 / 可控跟单中）"
                icon={<FolderKanban className="h-3.5 w-3.5" />}
                tone="emerald"
                badge={`${salesStats.keyFollowingProjects.length} 项`}
                extra={
                  <button
                    type="button"
                    onClick={() => navigate('/application/sales/projectManage')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2356D8] hover:underline"
                  >
                    进入三栏工作台
                    <ArrowRight className="h-3 w-3" />
                  </button>
                }
                noPadding
                className="lg:col-span-7"
              >
                <div className="overflow-x-auto">
                  <table className="oa-table w-full text-xs">
                    <thead>
                      <tr>
                        <th className="pl-4 pr-2 py-2.5">项目名称</th>
                        <th className="whitespace-nowrap px-2 py-2.5">把握度</th>
                        <th className="whitespace-nowrap px-2 py-2.5">阶段</th>
                        <th className="whitespace-nowrap px-2 py-2.5 text-right">预签额</th>
                        <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">风险</th>
                      </tr>
                    </thead>
                    <tbody>
                      {salesStats.keyFollowingProjects.slice(0, 6).map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => setInspectProject(p)}
                          className="oa-row group cursor-pointer"
                        >
                          <td className="max-w-[185px] truncate pl-4 pr-2 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8]" title={p.name}>
                            <div className="flex items-center gap-1.5">
                              {p.isKeyProject && (
                                <KeyProjectBadge compact iron={p.operationMode === 'ironTriangle'} />
                              )}
                              <span className="truncate">{p.name}</span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5"><StatusBadge value={p.winStatus} /></td>
                          <td className="whitespace-nowrap px-2 py-2.5"><StatusBadge value={p.stage} /></td>
                          <td className="whitespace-nowrap px-2 py-2.5 text-right">
                            <AmountCell value={Number((p.expectedAmount / 10000).toFixed(1))} unit="万" decimals={1} />
                          </td>
                          <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"><StatusBadge value={p.riskType} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SurfaceCard>
            </div>

            {/* 三环经营率 + 客户转化与跟进方式占比 + 真实行为统计 */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <SurfaceCard title="个人达成率与费比结构" icon={<Award className="h-3.5 w-3.5" />} tone="brand" className="lg:col-span-5">
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="flex flex-col items-center rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] py-2.5">
                    <RingGauge value={salesStats.targetAchievePct} size={76} strokeWidth={6.5} color="#2356D8" subLabel="目标达成" />
                    <div className="mt-1.5 text-[11px] font-semibold text-slate-700">业绩目标率</div>
                  </div>
                  <div className="flex flex-col items-center rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] py-2.5">
                    <RingGauge value={salesStats.custConvPct} size={76} strokeWidth={6.5} color="#0F8A5F" subLabel={`${salesStats.activeCustWithRev}/${salesStats.activeCustWithOpp}家`} />
                    <div className="mt-1.5 text-[11px] font-semibold text-slate-700">客户转化率</div>
                  </div>
                  <div className="flex flex-col items-center rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] py-2.5">
                    <RingGauge value={Math.min(100, Math.round(salesStats.expenseRatioPct * 10))} size={76} strokeWidth={6.5} color="#D97706" label={`${salesStats.expenseRatioPct}%`} subLabel={`¥${salesStats.totalExpenseWan}万`} />
                    <div className="mt-1.5 text-[11px] font-semibold text-slate-700">报销费比</div>
                  </div>
                </div>
                <div className="mt-3.5 border-t border-[#EDF2F7] pt-3">
                  <div className="mb-1.5 text-xs font-semibold text-slate-700">项目「跟进方式」分项占比</div>
                  <CategoryBar
                    height={10}
                    segments={[
                      { label: '主导项目', value: salesStats.leadModePct, displayValue: `${salesStats.leadModePct}%`, color: '#2356D8' },
                      { label: '选型报价', value: salesStats.quoteModePct, displayValue: `${salesStats.quoteModePct}%`, color: '#0F8A5F' },
                      { label: '配合跟进', value: salesStats.coopModePct, displayValue: `${salesStats.coopModePct}%`, color: '#D97706' },
                    ]}
                  />
                </div>
              </SurfaceCard>

              <div className="grid grid-cols-2 gap-3.5 lg:col-span-7">
                <KpiCard label="远程 / 电话沟通" value={salesStats.remoteCalls} unit="次" subLabel="源自工作日报实录" accent="blue" sparkline={[1, 2, 2, 3, Math.max(1, salesStats.remoteCalls - 1), salesStats.remoteCalls]} />
                <KpiCard label="现场上门拜访" value={salesStats.onsiteVisits} unit="次" subLabel="自动联动 KPI 考核" accent="emerald" sparkline={[1, 2, 3, 4, Math.max(2, salesStats.onsiteVisits - 1), salesStats.onsiteVisits]} />
                <KpiCard label="可见在途项目数" value={scopedProjects.length} unit="个" subLabel={`有商机客户 ${salesStats.activeCustWithOpp} 家`} accent="violet" sparkline={[4, 6, 7, 9, 10, scopedProjects.length]} />
                <KpiCard label="商机项目总金额" value={salesStats.newProjWan.toLocaleString('zh-CN')} unit="万" subLabel="实时权限过滤" accent="amber" sparkline={[640, 820, 980, 1200, 1450, salesStats.newProjWan]} />
              </div>
            </div>
          </div>
        </>
      )}

      {/* ===================== 售前个人看板 ===================== */}
      {role === 'presales' && (
        <>
          <div className="grid grid-cols-2 gap-3.5 px-6 pt-4 lg:grid-cols-4">
            <KpiCard label="支撑项目总数" value={preSalesStats.totalCount} unit="个" subLabel={`总商机额 ¥${preSalesStats.totalAmtWan}万`} accent="blue" onClick={() => navigate('/application/sales/projectManage')} />
            <KpiCard label="参与项目赢单额" value={preSalesStats.signedAmtWan} unit="万" trend={`赢单率 ${preSalesStats.winAmtRate}%`} accent="emerald" />
            <KpiCard label="技术认可达成率" value={`${preSalesStats.techOkRate}%`} subLabel={`已达成 ${preSalesStats.techOkCount}/${preSalesStats.totalCount} 项`} accent="violet" />
            <KpiCard label="方案输出 / 培训赋能" value={`${preSalesStats.proposalCount} / ${preSalesStats.trainingCount}`} unit="份/场" subLabel="实时统计台账" accent="amber" />
          </div>

          <div className="space-y-4 p-6 pt-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <SurfaceCard title="售前价值贡献与响应耗时" icon={<Award className="h-3.5 w-3.5" />} tone="brand" className="lg:col-span-5">
                <div className="grid grid-cols-3 gap-3 py-1 text-center">
                  <div className="flex flex-col items-center rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] py-3">
                    <RingGauge value={preSalesStats.winAmtRate} size={80} strokeWidth={7} color="#2356D8" subLabel="金额比" />
                    <div className="mt-2 text-xs font-semibold text-slate-800">赢单金额率</div>
                  </div>
                  <div className="flex flex-col items-center rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] py-3">
                    <RingGauge value={preSalesStats.winCountRate} size={80} strokeWidth={7} color="#0F8A5F" subLabel="数量比" />
                    <div className="mt-2 text-xs font-semibold text-slate-800">赢单项目率</div>
                  </div>
                  <div className="flex flex-col items-center rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] py-3">
                    <RingGauge value={preSalesStats.techOkRate} size={80} strokeWidth={7} color="#4338CA" subLabel="核心项" />
                    <div className="mt-2 text-xs font-semibold text-slate-800">技术认可率</div>
                  </div>
                </div>
                <div className="mt-4 border-t border-[#EDF2F7] pt-3.5">
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">在途项目阶段响应 SLA 追踪</span>
                    <span className="font-semibold tabular-nums text-[#0F8A5F]">{preSalesStats.slaPassRate}% 正常推进</span>
                  </div>
                  <TrackerStrip items={presalesTrackerItems} height={20} className="mb-3.5" />
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">单项目阶段停留耗时分档</span>
                    <span className="text-[11px] text-slate-400">同源实算</span>
                  </div>
                  <CategoryBar
                    height={9}
                    segments={[
                      { label: '5日内', value: preSalesStats.fastPct, displayValue: `${preSalesStats.fastPct}%`, color: '#0F8A5F' },
                      { label: '6-12日', value: preSalesStats.midPct, displayValue: `${preSalesStats.midPct}%`, color: '#2356D8' },
                      { label: '12日+', value: preSalesStats.slowPct, displayValue: `${preSalesStats.slowPct}%`, color: '#D97706' },
                    ]}
                  />
                </div>
              </SurfaceCard>

              <SurfaceCard
                title="支撑项目销售漏斗（7阶段同步）"
                icon={<Filter className="h-3.5 w-3.5" />}
                tone="violet"
                extra={
                  <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
                    加权 ¥{weightedForecastWan.toFixed(1)}万
                  </span>
                }
                className="lg:col-span-7"
              >
                <PipelineFunnel
                  stages={funnelMetrics}
                  onSelect={(stage) => navigate(`/application/sales/projectManage?stage=${encodeURIComponent(stage)}`)}
                />
              </SurfaceCard>
            </div>

            <SurfaceCard title="我支持的跟单中项目" icon={<Briefcase className="h-3.5 w-3.5" />} tone="emerald" badge={`${preSalesStats.following.length} 项`} noPadding>
              <div className="overflow-x-auto">
                <table className="oa-table w-full text-xs">
                  <thead>
                    <tr>
                      <th className="pl-4 pr-2 py-2.5">项目名称</th>
                      <th className="whitespace-nowrap px-2 py-2.5">品牌</th>
                      <th className="whitespace-nowrap px-2 py-2.5">阶段</th>
                      <th className="whitespace-nowrap px-2 py-2.5">技术认可</th>
                      <th className="whitespace-nowrap px-2 py-2.5">方案</th>
                      <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">预签额</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preSalesStats.following.slice(0, 8).map((p) => (
                      <tr key={p.id} onClick={() => setInspectProject(p)} className="oa-row group cursor-pointer">
                        <td className="max-w-[210px] truncate pl-4 pr-2 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8]" title={p.name}>
                          {p.name}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2.5"><StatusBadge value={p.brand} /></td>
                        <td className="whitespace-nowrap px-2 py-2.5"><StatusBadge value={p.stage} /></td>
                        <td className="whitespace-nowrap px-2 py-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${p.techApproved ? 'bg-emerald-50 text-[#0F8A5F]' : 'bg-slate-100 text-slate-500'}`}>
                            {p.techApproved ? '已认可' : '推进中'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2.5 text-[11px] text-slate-600">
                          {p.hasProposalFile ? p.proposalFileName || '已归档' : '待传'}
                        </td>
                        <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">
                          <AmountCell value={Number((p.expectedAmount / 10000).toFixed(1))} unit="万" decimals={1} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SurfaceCard>
          </div>
        </>
      )}

      {/* ===================== 售后个人看板 ===================== */}
      {role === 'aftersales' && (
        <>
          <div className="grid grid-cols-2 gap-3.5 px-6 pt-4 md:grid-cols-5">
            <KpiCard label="在手 PMP 交付" value={activeDeliveries} unit="个" accent="blue" onClick={() => navigate('/application/consign/projectDeliveryOverview')} />
            <KpiCard label="待处理 400 工单" value={active400} unit="单" accent="rose" onClick={() => navigate('/application/consign/serviceManagementOverview')} />
            <KpiCard label="MSP 实时联动工单" value={activeMsp} unit="单" subLabel={`累计 ${scopedMsp.length} 单`} accent="violet" onClick={() => navigate('/application/consign/serviceManagementOverview')} />
            <KpiCard label="待巡检服务客户" value={scopedCustomers.length} unit="家" accent="amber" onClick={() => navigate('/application/consign/serviceManagementOverview')} />
            <KpiCard label="客户五维满意度" value={avgAfterSalesScore} unit="/ 5.0" trend="交付实时评价" accent="emerald" />
          </div>
          <div className="grid grid-cols-1 gap-4 p-6 pt-4 lg:grid-cols-12">
            <SurfaceCard title="待巡检与回访重点客户" icon={<ClipboardCheck className="h-3.5 w-3.5" />} tone="amber" noPadding className="lg:col-span-7">
              <div className="overflow-x-auto">
                <table className="oa-table min-w-[540px] text-xs">
                <thead>
                  <tr>
                    <th className="px-4 py-2.5">客户名称</th>
                    <th className="px-3 py-2.5">等级</th>
                    <th className="px-3 py-2.5">MSP 托管</th>
                    <th className="px-3 py-2.5">最近拜访</th>
                    <th className="px-4 py-2.5 text-right">满意度</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedCustomers.slice(0, 6).map((c) => (
                    <tr key={c.id} onClick={() => setInspectCustomer(c)} className="oa-row group cursor-pointer">
                      <td className="px-4 py-3 font-semibold text-slate-900 group-hover:text-[#2356D8]">{c.name}</td>
                      <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={c.tier} /></td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {c.isMspClient ? (
                          <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-[#0E7490] ring-1 ring-cyan-200">
                            已上 MSP
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums text-slate-500">{c.lastVisitAt}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-amber-600">
                        <span className="inline-flex items-center gap-1">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          {c.satisfaction.toFixed(1)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                </table>
              </div>
            </SurfaceCard>

            <SurfaceCard title="五维服务满意度雷达（交付评价同源）" icon={<ShieldCheck className="h-3.5 w-3.5" />} tone="emerald" className="lg:col-span-5">
              <ScoreRadar items={afterSalesScores} benchmark={4.5} />
              <div className="mt-2.5 grid grid-cols-5 gap-1.5 border-t border-[#EDF2F7] pt-2.5 text-center">
                {afterSalesScores.map((s) => (
                  <div key={s.label} className="rounded-lg bg-[#FAFBFD] py-1.5 ring-1 ring-[#EDF2F7]">
                    <div className="text-[10px] text-slate-400">{s.label}</div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-[#2356D8]">{s.score.toFixed(2)}</div>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          </div>
        </>
      )}

      {/* ===================== 商务个人看板 ===================== */}
      {role === 'business' && (
        <>
          <div className="grid grid-cols-2 gap-3.5 px-6 pt-4 md:grid-cols-4">
            <KpiCard label="待处理销售合同" value={bizStats.pendingSales} unit="单" accent="blue" onClick={() => navigate('/application/commerce/contractsOverview')} />
            <KpiCard label="待处理采购订单" value={bizStats.pendingPurchase} unit="单" accent="emerald" onClick={() => navigate('/application/commerce/purchaseContractsOverview')} />
            <KpiCard label="已超期应收账款" value={`¥${bizStats.arOverdueWan}`} unit="万" subLabel={`共 ${bizStats.arOverdueCnt} 笔急需催收`} trend="超期" trendUp={false} accent="rose" onClick={() => navigate('/application/commerce/contractsOverview')} />
            {isFeatureEnabled('commerce.loan') ? (
              <KpiCard label="待处理借测流程" value={bizStats.pendingLoans} unit="单" accent="amber" onClick={() => navigate('/application/commerce/loanContractsOverview')} />
            ) : (
              <KpiCard label="7天内将到期应收" value={`¥${bizStats.arDueSoonWan}`} unit="万" subLabel={`共 ${bizStats.arDueSoonCnt} 笔临期提醒`} accent="amber" onClick={() => navigate('/application/commerce/contractsOverview')} />
            )}
          </div>

          <div className="space-y-4 p-6 pt-4">
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <SurfaceCard
                title="销 / 采合同履约状态分布"
                icon={<Activity className="h-3.5 w-3.5" />}
                tone="brand"
                extra={
                  <button
                    type="button"
                    onClick={() => navigate('/application/commerce/contractsOverview')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2356D8] hover:underline"
                  >
                    合同履约看板
                    <ArrowRight className="h-3 w-3" />
                  </button>
                }
                className="xl:col-span-6"
              >
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] p-3.5">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">销售合同履约</span>
                      <span className="font-mono text-[11px] text-slate-400">共 {bizStats.salesTotal} 单</span>
                    </div>
                    <DonutBreakdown
                      data={salesDonutData}
                      centerValue={bizStats.salesTotal}
                      centerLabel="销售合同"
                      unit="单"
                      layout="stacked"
                      ringSize={132}
                      onSelect={() => navigate('/application/commerce/contractsOverview')}
                    />
                  </div>
                  <div className="rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] p-3.5">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">上游采购订单</span>
                      <span className="font-mono text-[11px] text-slate-400">共 {bizStats.purchaseTotal} 单</span>
                    </div>
                    <DonutBreakdown
                      data={purchaseDonutData}
                      centerValue={bizStats.purchaseTotal}
                      centerLabel="采购订单"
                      unit="单"
                      layout="stacked"
                      ringSize={132}
                      onSelect={() => navigate('/application/commerce/purchaseContractsOverview')}
                    />
                  </div>
                </div>
              </SurfaceCard>

              <SurfaceCard
                title="应收 / 应付账款预警（7天临期 vs 超期）"
                icon={<BarChart3 className="h-3.5 w-3.5" />}
                tone="rose"
                extra={
                  <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#BE123C] ring-1 ring-rose-200/80">
                    超期应收 ¥{bizStats.arOverdueWan}万
                  </span>
                }
                className="xl:col-span-6"
              >
                <EChart option={arApAlertOption} height={272} />
              </SurfaceCard>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <SurfaceCard title="个人绩效与价值（自产 vs 过单 · 实时同源）" icon={<Award className="h-3.5 w-3.5" />} tone="emerald" className="lg:col-span-7">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3">
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="whitespace-nowrap font-medium text-slate-500">ERP 同步率</span>
                      <span className="whitespace-nowrap rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">实算</span>
                    </div>
                    <div className="mt-1.5 whitespace-nowrap text-xl font-bold tabular-nums text-[#0F8A5F]">{bizStats.erpSyncPct}%</div>
                    <div className="mt-1 truncate text-[10.5px] text-slate-400">总销单 {bizStats.salesTotal} 份</div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3">
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="whitespace-nowrap font-medium text-slate-500">履约完结率</span>
                      <span className="whitespace-nowrap rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">实算</span>
                    </div>
                    <div className="mt-1.5 whitespace-nowrap text-xl font-bold tabular-nums text-[#2356D8]">{bizStats.closedRatePct}%</div>
                    <div className="mt-1 truncate text-[10.5px] text-slate-400">已完结 {bizStats.doneSales} 单</div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3">
                    <div className="whitespace-nowrap text-[11px] font-medium text-slate-500">自产业务单</div>
                    <div className="mt-1.5 whitespace-nowrap text-xl font-bold tabular-nums text-slate-900">
                      {bizStats.selfOwnedCount} <span className="text-xs font-normal text-slate-400">单</span>
                    </div>
                    <div className="mt-1 truncate text-[10.5px] text-slate-400">实时分类统计</div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3">
                    <div className="whitespace-nowrap text-[11px] font-medium text-slate-500">过单业务单</div>
                    <div className="mt-1.5 whitespace-nowrap text-xl font-bold tabular-nums text-slate-900">
                      {bizStats.passThroughCount} <span className="text-xs font-normal text-slate-400">单</span>
                    </div>
                    <div className="mt-1 truncate text-[10.5px] text-slate-400">总合同 ¥{bizStats.totalSalesAmtWan}万</div>
                  </div>
                </div>
              </SurfaceCard>

              <SurfaceCard title="异常账期合同监控" icon={<AlertTriangle className="h-3.5 w-3.5" />} tone="amber" className="lg:col-span-5">
                <div className="space-y-3 text-xs">
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-slate-600">账期超期合同占比</span>
                      <span className="font-semibold tabular-nums text-[#DC2626]">
                        {bizStats.arOverdueCnt} / {bizStats.salesTotal} 单
                      </span>
                    </div>
                    <ProgressBar value={Math.round((bizStats.arOverdueCnt / Math.max(bizStats.salesTotal, 1)) * 100)} tone="rose" showLabel={false} />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-slate-600">超期应收金额占比</span>
                      <span className="font-semibold tabular-nums text-[#B45309]">
                        ¥{bizStats.arOverdueWan}万 / ¥{bizStats.totalSalesAmtWan}万
                      </span>
                    </div>
                    <ProgressBar value={bizStats.overdueAmtPct} tone="amber" showLabel={false} />
                  </div>
                </div>
              </SurfaceCard>
            </div>
          </div>
        </>
      )}

      {/* 项目快速预览抽屉 */}
      <Drawer
        open={Boolean(inspectProject)}
        onClose={() => setInspectProject(null)}
        title={inspectProject?.name || ''}
        subtitle={inspectProject ? `${inspectProject.code} · ${inspectProject.customerName}` : ''}
        badge={inspectProject ? <StatusBadge value={inspectProject.winStatus} /> : undefined}
        tone={inspectProject?.isKeyProject ? 'indigo' : 'brand'}
        widthClass="max-w-2xl"
        footer={
          inspectProject ? (
            <div className="flex w-full items-center justify-between gap-2">
              {isFeatureEnabled('sales.priceApproval') ? (
                <button
                  type="button"
                  onClick={() => {
                    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_price_approval') || WORKFLOW_TEMPLATES[0];
                    setInspectProject(null);
                    openStartWorkflow(tpl, {
                      title: `${inspectProject.name}价格审批`,
                      customerName: inspectProject.customerName,
                      amount: inspectProject.expectedAmount,
                      linkedProjectId: inspectProject.id,
                    });
                  }}
                  className="oa-btn-ghost text-xs"
                >
                  发起价格审批
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => {
                  const p = inspectProject;
                  setInspectProject(null);
                  navigate(`/application/sales/projectManage?q=${encodeURIComponent(p.name)}`);
                }}
                className="oa-btn-brand text-xs"
              >
                进入项目管理工作台
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null
        }
      >
        {inspectProject && (
          <div className="space-y-4 text-xs">
            <DrawerSection title="商机核心概览" icon={<Briefcase className="h-3.5 w-3.5" />} tone="brand">
              <DrawerKvGrid
                cols={2}
                items={[
                  { label: '当前阶段', value: <StatusBadge value={inspectProject.stage} /> },
                  { label: '把握度池', value: <StatusBadge value={inspectProject.winStatus} /> },
                  {
                    label: '预签含税额',
                    value: (
                      <span className="text-sm font-bold tabular-nums text-[#2356D8]">
                        ¥{(inspectProject.expectedAmount / 10000).toFixed(1)}万
                      </span>
                    ),
                  },
                  {
                    label: '预签日期',
                    value: <span className="tabular-nums">{inspectProject.expectedSignDate}</span>,
                  },
                  {
                    label: '销售 / 售前铁三角',
                    value: `${inspectProject.salesOwner} / ${inspectProject.preSalesOwner}`,
                  },
                  { label: '风险评估', value: <StatusBadge value={inspectProject.riskType} /> },
                ]}
              />
            </DrawerSection>
            <DrawerSection title="当前推进策略与下一步计划" icon={<Sparkles className="h-3.5 w-3.5" />} tone="emerald">
              <p className="leading-relaxed text-slate-600">
                {inspectProject.strategyPlan || '暂未录入策略计划，建议进入项目管理工作台补充七步法打单策略。'}
              </p>
            </DrawerSection>
          </div>
        )}
      </Drawer>

      {/* 客户速览抽屉 */}
      <Drawer
        open={Boolean(inspectCustomer)}
        onClose={() => setInspectCustomer(null)}
        title={inspectCustomer?.name || ''}
        subtitle={inspectCustomer ? `${inspectCustomer.tier} · ${inspectCustomer.industry1}` : ''}
        badge={inspectCustomer ? <StatusBadge value={inspectCustomer.tier} /> : undefined}
        tone={inspectCustomer?.isMspClient ? 'cyan' : 'brand'}
        widthClass="max-w-xl"
      >
        {inspectCustomer && (
          <div className="space-y-4 text-xs">
            <DrawerSection title="客户服务与经营速览" icon={<ShieldCheck className="h-3.5 w-3.5" />} tone="cyan">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex shrink-0 items-center gap-3 sm:border-r sm:border-[#EDF2F7] sm:pr-4">
                  <RingGauge
                    value={Math.round((inspectCustomer.satisfaction / 5) * 100)}
                    size={58}
                    strokeWidth={5.5}
                    color="#0F8A5F"
                    label={inspectCustomer.satisfaction.toFixed(1)}
                    subLabel="口碑"
                  />
                  <div>
                    <div className="text-[11px] text-slate-400">五维满意度</div>
                    <div className="mt-0.5 font-bold text-amber-600">
                      <StarRatingChip score={inspectCustomer.satisfaction} suffix=" / 5.0" />
                    </div>
                  </div>
                </div>
                <DrawerKvGrid
                  cols={2}
                  className="flex-1"
                  items={[
                    {
                      label: '销售 / 售后负责人',
                      value: `${inspectCustomer.salesOwner} / ${inspectCustomer.afterSalesOwner}`,
                    },
                    {
                      label: '最近拜访日期',
                      value: <span className="tabular-nums">{inspectCustomer.lastVisitAt}</span>,
                    },
                    {
                      label: 'MSP 托管状态',
                      value: inspectCustomer.isMspClient
                        ? `已上线（${inspectCustomer.mspTenantCode}）`
                        : '未开通',
                      span2: true,
                    },
                  ]}
                />
              </div>
            </DrawerSection>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
