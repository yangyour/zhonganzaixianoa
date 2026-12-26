import { API_MODE } from '@/services/http';
import { getTodayStr } from '@/utils/date';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Popover, Select } from 'antd';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Briefcase,
  ChevronRight,
  ClipboardCheck,
  Filter,
  FolderKanban,
  ShieldCheck,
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
import { VendorLogo } from '@/components/common/VendorLogo';
import { KeyProjectBadge, StarRatingChip } from '@/components/common/VisualBadges';
import { Drawer } from '@/components/common/Drawer';
import {
  CategoryBar,
  PipelineFunnel,
  RingGauge,
  ScoreRadar,
  TrackerStrip,
} from '@/components/ui/DataVizKit';
import {
  FilterToolbar,
  EmptyState,
  MetricBand,
  PageShell,
  PageSkeleton,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { AmountCell } from '@/components/ui/TableKit';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import { useViewport } from '@/hooks/useViewport';
import {
  formatSafePercent,
  safeRate,
  synergyApi,
  type RoleBoardType,
  type RoleDashboardPayload,
  type RoleRemoteCustomerItem,
  type RoleRemoteProjectItem,
} from '@/services/api/synergy.api';
import type { CustomerRecord, ProjectRecord } from '@/types/oa';

export type { RoleBoardType };

function toProjectRecord(item: RoleRemoteProjectItem): ProjectRecord {
  const stage = (item.stage || '需求挖掘') as ProjectRecord['stage'];
  const winStatus = (
    item.winStatus === '必签' || item.winStatus === '可控' ? item.winStatus : '参与'
  ) as ProjectRecord['winStatus'];
  const projectStatus = (
    item.projectStatus === '签约' || item.projectStatus === '丢单'
      ? item.projectStatus
      : '跟单中'
  ) as ProjectRecord['projectStatus'];
  const rawRisk = item.riskType || '无风险';
  const riskType: ProjectRecord['riskType'] =
    rawRisk === '无风险' ||
    rawRisk === '客情风险' ||
    rawRisk === '商务风险' ||
    rawRisk === '技术风险' ||
    rawRisk === '时间风险'
      ? rawRisk
      : rawRisk.includes('技术')
      ? '技术风险'
      : rawRisk.includes('时间')
      ? '时间风险'
      : rawRisk.includes('资金') || rawRisk.includes('竞争') || rawRisk.includes('商务')
      ? '商务风险'
      : rawRisk.includes('流程') || rawRisk.includes('客情')
      ? '客情风险'
      : '无风险';
  const expectedAmount = Number(item.expectedAmount || 0);
  return {
    id: item.id,
    code: item.code || item.projectNo || item.id,
    name: item.name,
    customerName: item.customerName || '—',
    customerShortName: item.customerName || '—',
    winStatus,
    projectStatus,
    riskType,
    projectType: '自产',
    followMode: '主导项目',
    driver: '',
    expectedSignDate: (item.expectedSignDate || '').slice(0, 10) || '—',
    expectedAmount,
    salesOwner: item.salesOwner || '—',
    preSalesOwner: item.preSalesOwner || '—',
    afterSalesOwner: '—',
    stage,
    source: '存量挖掘',
    loanStatus: '无借测',
    followCount: 1,
    lastFollowAt: '',
    brand: item.brand || '华为',
    stagnantDays: Number(item.stagnantDays ?? item.stageStayDays ?? 0),
    stageStayDays: Number(item.stageStayDays ?? item.stagnantDays ?? 0),
    strategyPlan: item.strategyPlan || '',
    isKeyProject: Boolean(item.isKeyProject),
    operationMode: item.operationMode === 'ironTriangle' ? 'ironTriangle' : 'standard',
    stageSwitchOpen: projectStatus === '跟单中',
    techApproved: Boolean(item.techApproved),
    hasProposalFile: Boolean(item.hasProposalFile),
    proposalFileName: item.proposalFileName,
  };
}

function toCustomerRecord(item: RoleRemoteCustomerItem): CustomerRecord {
  const tier = (
    item.tier === '明星客户' ||
    item.tier === '金牛客户' ||
    item.tier === '潜力客户'
      ? item.tier
      : '常规客户'
  ) as CustomerRecord['tier'];
  return {
    id: item.id,
    code: item.code || item.id,
    name: item.name,
    shortName: item.name,
    tier,
    industry1: item.industry1 || item.industry || '—',
    industry2: '',
    industryPosition: '挑战者',
    customerAgeType: '老客户',
    purchasePreference: ['技术决策型'],
    relationshipLevel: '有教练有合作',
    paymentHabit: '准时兑付',
    lifecycleStatus: '成熟',
    salesOwner: item.salesOwner || '—',
    projectOwner: item.afterSalesOwner || '—',
    preSalesOwner: item.preSalesOwner || '—',
    afterSalesOwner: item.afterSalesOwner || '—',
    operationOwner: '—',
    coopCount: 1,
    visitCount: 1,
    deliveryCount: 1,
    operationStatus: '经营中',
    satisfaction: Number(item.satisfaction ?? 0),
    isListed: '否',
    lastVisitAt: item.lastVisitAt || '—',
    unfollowedDays: 0,
    profileCompleteness: 80,
    projectCount: 1,
    source: '存量挖掘',
    scale: '500-1000人',
    address: '',
    activeStatus: '正常',
    totalAmount: 0,
    isMspClient: Boolean(item.isMspClient),
    mspTenantCode: item.mspTenantCode || '',
    contacts: [],
  };
}

const SALES_DONUT_COLORS: Record<string, string> = {
  已完成: OA_CHART_COLORS.emerald,
  待收款: OA_CHART_COLORS.cobalt,
  待收款核销: OA_CHART_COLORS.cobalt,
  待核销收款: OA_CHART_COLORS.cobalt,
  待开票: '#0E7490',
  待开票归档: '#0E7490',
  待出库: OA_CHART_COLORS.amber,
  待出库交付: OA_CHART_COLORS.amber,
  待采购: '#64748B',
  待采购处理: '#64748B',
  待审批: '#94A3B8',
  待审批启动: '#94A3B8',
};

const PURCHASE_DONUT_COLORS: Record<string, string> = {
  已完成: OA_CHART_COLORS.emerald,
  执行中: OA_CHART_COLORS.cobalt,
};

interface RoleDashboardPageProps {
  role: RoleBoardType;
}

export const RoleDashboardPage: React.FC<RoleDashboardPageProps> = ({ role }) => {
  const navigate = useNavigate();
  const { isMobile } = useViewport();
  const {
    user,
    visibleProjects,
    visibleCustomers,
    visibleDailyReports,
    visibleMspTickets,
    visibleSalesTargets,
    channels,
    getVisibleHubRows,
    genericData,
    isFeatureEnabled,
    getSalesFunnelMetrics,
    openStartWorkflow,
  } = useOAStore();

  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState<'year' | 'quarter' | 'month'>('year');
  const [ownerFilter, setOwnerFilter] = useState<string>('全部可见');
  const [showOverduePop, setShowOverduePop] = useState(false);
  const [inspectProject, setInspectProject] = useState<ProjectRecord | null>(null);
  const [inspectCustomer, setInspectCustomer] = useState<CustomerRecord | null>(null);
  const [remoteDashboard, setRemoteDashboard] = useState<RoleDashboardPayload | null>(null);
  const [loadedUser, setLoadedUser] = useState<string>();
  const [remoteOwnerCache, setRemoteOwnerCache] = useState<string[]>([]);

  // 角色看板切换时重置成员筛选、远程缓存与浮层，杜绝跨角色残留筛选与 ECharts 竞态
  useEffect(() => {
    setOwnerFilter('全部可见');
    setShowOverduePop(false);
    setInspectProject(null);
    setInspectCustomer(null);
    setRemoteDashboard(null);
    setRemoteOwnerCache([]);
  }, [role, user?.id]);

  // remote 模式下同步拉取岗位看板聚合数据，快速切换自动中止旧请求
  useEffect(() => {
    if (API_MODE !== 'remote') return;
    setFailed(false);
    setRemoteDashboard(null);
    const controller = new AbortController();
    let active = true;
    synergyApi
      .getRoleDashboard(role, { period, owner: ownerFilter }, undefined, controller.signal)
      .then((res) => {
        if (!active) return;
        if (res.source === 'remote' && res.data?.role === role &&
            res.data.period === period && res.data.owner === ownerFilter) {
          setLoadedUser(user?.id);
          setRemoteDashboard(res.data);
          if (ownerFilter === '全部可见' && Array.isArray(res.data.ownerOptions)) {
            setRemoteOwnerCache(res.data.ownerOptions);
          }
        } else {
          setFailed(true);
        }
      })
      .catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      controller.abort();
    };
  }, [role, period, ownerFilter, retry, user?.id]);

  const isRemoteActive = loadedUser === user?.id && remoteDashboard?.role === role &&
    remoteDashboard.period === period && remoteDashboard.owner === ownerFilter;

  const rawSalesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const rawPurchaseContracts = useMemo(
    () => getVisibleHubRows('purchaseContracts'),
    [getVisibleHubRows]
  );
  const rawLoanContracts = useMemo(() => getVisibleHubRows('loanContracts'), [getVisibleHubRows]);
  const rawDeliveries = useMemo(() => getVisibleHubRows('projectDelivery'), [getVisibleHubRows]);
  const raw400Tickets = useMemo(() => getVisibleHubRows('serviceManage'), [getVisibleHubRows]);

  const ownerOptions = useMemo(() => {
    if (isRemoteActive) {
      const names =
        remoteOwnerCache.length > 0
          ? remoteOwnerCache
          : remoteDashboard?.ownerOptions || [];
      return [
        { value: '全部可见', label: '全部成员' },
        ...names.map((name) => ({ value: name, label: name })),
      ];
    }
    const set = new Set<string>();
    visibleProjects.forEach((p) => {
      if (p.salesOwner) set.add(p.salesOwner);
      if (role === 'presales' && p.preSalesOwner) set.add(p.preSalesOwner);
    });
    rawSalesContracts.forEach((c) => c.owner && set.add(c.owner));
    rawDeliveries.forEach((d) => d.owner && set.add(d.owner));
    visibleDailyReports.forEach((r) => r.owner && set.add(r.owner));
    return [
      { value: '全部可见', label: '全部成员' },
      ...Array.from(set).map((name) => ({ value: name, label: name })),
    ];
  }, [
    isRemoteActive,
    rawDeliveries,
    rawSalesContracts,
    remoteDashboard?.ownerOptions,
    remoteOwnerCache,
    role,
    visibleDailyReports,
    visibleProjects,
  ]);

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
          if (role === 'presales') {
            return p.preSalesOwner === ownerFilter || p.salesOwner === ownerFilter;
          }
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
        return (
          c.salesOwner === ownerFilter ||
          c.afterSalesOwner === ownerFilter ||
          c.preSalesOwner === ownerFilter
        );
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

  const funnelMetrics = useMemo(() => {
    if (isRemoteActive && Array.isArray(remoteDashboard?.funnelMetrics)) {
      return remoteDashboard.funnelMetrics;
    }
    return getSalesFunnelMetrics(scopedProjects);
  }, [getSalesFunnelMetrics, isRemoteActive, remoteDashboard?.funnelMetrics, scopedProjects]);

  const weightedForecastWan = useMemo(() => {
    if (isRemoteActive && typeof remoteDashboard?.weightedForecastWan === 'number') {
      return remoteDashboard.weightedForecastWan;
    }
    return funnelMetrics.reduce((s, f) => s + f.weightedAmountWan, 0);
  }, [funnelMetrics, isRemoteActive, remoteDashboard?.weightedForecastWan]);

  // 1. 销售指标统计（remote 模式严格使用后端聚合数据，避免 mock 混显）
  const salesStats = useMemo(() => {
    if (isRemoteActive && remoteDashboard?.salesStats) {
      const rs = remoteDashboard.salesStats;
      const withRev = Number(rs.activeCustWithRev ?? 0);
      const withOpp = Number(rs.activeCustWithOpp ?? 0);
      const effectiveWithOpp = Math.max(withOpp, withRev);
      const custConvPct =
        effectiveWithOpp > 0
          ? Math.min(100, Math.round(safeRate(withRev, effectiveWithOpp, 0)))
          : 0;
      return {
        ...rs,
        activeCustWithOpp: effectiveWithOpp,
        activeCustWithRev: withRev,
        custConvPct,
        overdueProjectList: (rs.overdueProjectList || []).map(toProjectRecord),
        keyFollowingProjects: (rs.keyFollowingProjects || []).map(toProjectRecord),
      };
    }
    const overdueProjectList = scopedProjects
      .filter((p) => (p.stagnantDays || 0) > 15 && p.projectStatus === '跟单中')
      .sort((a, b) => (b.stagnantDays || 0) - (a.stagnantDays || 0));
    const keyFollowingProjects = scopedProjects
      .filter(
        (p) => p.projectStatus === '跟单中' && (p.winStatus === '必签' || p.winStatus === '可控')
      )
      .sort((a, b) => b.expectedAmount - a.expectedAmount);
    const overdueCustomers = scopedCustomers.filter((c) => (c.unfollowedDays || 0) > 15);
    const rawCustWithOpp = scopedCustomers.filter((c) => c.projectCount > 0).length;
    const activeCustWithRev = scopedCustomers.filter((c) => (c.totalAmount || 0) > 0).length;
    const activeCustWithOpp = Math.max(rawCustWithOpp, activeCustWithRev);

    const totalProj = scopedProjects.length;
    const leadMode = scopedProjects.filter((p) => p.followMode === '主导项目').length;
    const quoteMode = scopedProjects.filter((p) => p.followMode === '选型报价').length;
    const leadModePct = Math.round(safeRate(leadMode, totalProj, 0));
    const quoteModePct = Math.round(safeRate(quoteMode, totalProj, 0));
    const coopModePct = totalProj > 0 ? Math.max(0, 100 - leadModePct - quoteModePct) : 0;

    const onsiteVisits = scopedReports.filter((r) => r.workMode === '现场上门').length;
    const remoteCalls = scopedReports.filter(
      (r) => r.workMode === '电话沟通' || r.workMode === '远程会议'
    ).length;

    const periodTargetRatio = period === 'quarter' ? 0.4 : period === 'month' ? 0.12 : 1;
    const periodChannelRatio = period === 'quarter' ? 0.35 : period === 'month' ? 0.12 : 1;
    const targetSumWan =
      visibleSalesTargets
        .filter((t) => ownerFilter === '全部可见' || t.owner === ownerFilter)
        .reduce((s, t) => s + t.productTargetWan + t.renewTargetWan, 0) * periodTargetRatio;
    const channelWan =
      channels
        .filter((c) => ownerFilter === '全部可见' || c.owner === ownerFilter)
        .reduce((s, c) => s + (c.actualAmount || 0), 0) * periodChannelRatio;
    const doneSalesWan =
      scopedSalesContracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000 + channelWan;
    const targetAchievePct = Math.round(safeRate(doneSalesWan, targetSumWan, 0));
    const custConvPct = Math.min(100, Math.round(safeRate(activeCustWithRev, activeCustWithOpp, 0)));
    const expenseRows = genericData.lx_expense_account || [];
    const totalExpenseWan =
      expenseRows.reduce((s, r) => s + Number(r.amount || 0), 0) / 10000;
    const expenseRatioPct = safeRate(totalExpenseWan, doneSalesWan, 1);
    const trainingCount = (genericData.lx_business_cultivate || []).length;

    return {
      overdueProjectList,
      overdueProjects: overdueProjectList.length,
      keyFollowingProjects: keyFollowingProjects.length
        ? keyFollowingProjects
        : scopedProjects.filter((p) => p.projectStatus === '跟单中'),
      overdueCustomers: overdueCustomers.length,
      activeCustWithOpp,
      activeCustWithRev,
      leadModePct,
      quoteModePct,
      coopModePct,
      onsiteVisits,
      remoteCalls,
      newProjWan: Math.round(
        scopedProjects.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000
      ),
      targetAchievePct,
      custConvPct,
      expenseRatioPct,
      totalExpenseWan: Number(totalExpenseWan.toFixed(1)),
      trainingCount,
      todayPlanCount: scopedReports.length,
      todayDoneCount: scopedReports.filter((r) => r.status === '已闭环').length,
      openTicketCount: scoped400.filter((t) => t.status !== '完成').length,
      overdueTicketCount: scoped400.filter((t) => t.status !== '完成' && (t.progress || 0) < 50)
        .length,
    };
  }, [
    genericData.lx_business_cultivate,
    genericData.lx_expense_account,
    channels,
    isRemoteActive,
    ownerFilter,
    period,
    remoteDashboard?.salesStats,
    scoped400,
    scopedCustomers,
    scopedProjects,
    scopedReports,
    scopedSalesContracts,
    visibleSalesTargets,
  ]);

  // 2. 售前追踪项与耗时统计（tracker 色块与 5 天内响应率严格同源计算）
  const presalesTrackerItems = useMemo(() => {
    const rankOrder: Record<string, number> = {
      emerald: 0,
      brand: 1,
      amber: 2,
      rose: 3,
      slate: 4,
    };
    const raw =
      isRemoteActive && Array.isArray(remoteDashboard?.presalesTrackerItems)
        ? remoteDashboard.presalesTrackerItems
        : scopedProjects.map((p) => {
            const stay = p.stageStayDays ?? p.stagnantDays ?? 3;
            const status: 'emerald' | 'brand' | 'amber' =
              stay < 3 ? 'emerald' : stay <= 5 ? 'brand' : 'amber';
            return {
              id: p.id,
              label: `${p.name}（${p.stage}）`,
              status,
              detail: `耗时 ${stay} 天 · ${p.techApproved ? '技术已认可' : '方案推进中'}`,
            };
          });
    return [...raw].sort((a, b) => (rankOrder[a.status] ?? 9) - (rankOrder[b.status] ?? 9));
  }, [isRemoteActive, remoteDashboard?.presalesTrackerItems, scopedProjects]);

  // 头部“5天内响应”与下方达标方块统一森绿 #0F8A5F 语义色（<3天与3-5天均属5天内达标）
  const presalesSlaTrackerItems = useMemo(
    () =>
      presalesTrackerItems.map((it) => ({
        ...it,
        status: it.status === 'brand' ? ('emerald' as const) : it.status,
      })),
    [presalesTrackerItems]
  );

  const preSalesStats = useMemo(() => {
    const trackerTotal = presalesTrackerItems.length;
    const lt3Cnt = presalesTrackerItems.filter((it) => it.status === 'emerald').length;
    const d3to5Cnt = presalesTrackerItems.filter((it) => it.status === 'brand').length;
    const gt5Cnt = Math.max(0, trackerTotal - lt3Cnt - d3to5Cnt);
    const slaPassCount = lt3Cnt + d3to5Cnt;
    const lt3Pct = Math.round(safeRate(lt3Cnt, trackerTotal, 0));
    const d3to5Pct = Math.round(safeRate(d3to5Cnt, trackerTotal, 0));
    const gt5Pct = trackerTotal > 0 ? Math.max(0, 100 - lt3Pct - d3to5Pct) : 0;
    const slaPassRate = safeRate(slaPassCount, trackerTotal, 1);

    if (isRemoteActive && remoteDashboard?.preSalesStats) {
      const rp = remoteDashboard.preSalesStats;
      return {
        ...rp,
        following: (rp.following || []).map(toProjectRecord),
        lt3Cnt,
        d3to5Cnt,
        gt5Cnt,
        lt3Pct,
        d3to5Pct,
        gt5Pct,
        slaPassCount,
        trackerTotal,
        slaPassRate,
      };
    }

    const total = scopedProjects.length;
    const following = scopedProjects.filter((p) => p.projectStatus === '跟单中');
    const signed = scopedProjects.filter((p) => p.projectStatus === '签约');
    const totalAmt = scopedProjects.reduce((s, p) => s + (p.expectedAmount || 0), 0);
    const signedAmt = signed.reduce((s, p) => s + (p.expectedAmount || 0), 0);
    const techOkCount = scopedProjects.filter((p) => p.techApproved).length;
    const proposalCount = scopedProjects.filter((p) => p.hasProposalFile).length;
    const trainingCount = (genericData.lx_business_cultivate || []).length;

    return {
      totalCount: total,
      following,
      signedCount: signed.length,
      winAmtRate: safeRate(signedAmt, totalAmt, 1),
      winCountRate: safeRate(signed.length, total, 1),
      techOkRate: safeRate(techOkCount, total, 1),
      techOkCount,
      proposalCount,
      trainingCount,
      signedAmtWan: Number((signedAmt / 10000).toFixed(1)),
      totalAmtWan: Number((totalAmt / 10000).toFixed(1)),
      lt3Cnt,
      d3to5Cnt,
      gt5Cnt,
      lt3Pct,
      d3to5Pct,
      gt5Pct,
      slaPassCount,
      trackerTotal,
      slaPassRate,
    };
  }, [
    genericData.lx_business_cultivate,
    isRemoteActive,
    presalesTrackerItems,
    remoteDashboard?.preSalesStats,
    scopedProjects,
  ]);

  // 3. 商务指标统计（7天将到期 vs 已超期应收应付 & 自产 vs 过单）
  const bizStats = useMemo(() => {
    if (isRemoteActive && remoteDashboard?.bizStats) {
      return remoteDashboard.bizStats;
    }
    const sc = scopedSalesContracts;
    const pc = scopedPurchaseContracts;
    const loans = rawLoanContracts;
    const pendingSales = sc.filter((c) => c.status !== '已完成').length;
    const pendingPurchase = pc.filter((p) => p.status !== '已完成').length;
    const pendingLoans = loans.filter((l) => l.status !== '完成').length;

    const doneSales = sc.filter((c) => c.status === '已完成').length;
    const waitPay = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) >= 70).length;
    const waitInvoice = sc.filter(
      (c) => c.status !== '已完成' && (c.progress || 0) >= 50 && (c.progress || 0) < 70
    ).length;
    const waitDeliver = sc.filter(
      (c) => c.status !== '已完成' && (c.progress || 0) >= 30 && (c.progress || 0) < 50
    ).length;
    const waitProc = sc.filter(
      (c) => c.status !== '已完成' && (c.progress || 0) > 10 && (c.progress || 0) < 30
    ).length;
    const waitApprove = Math.max(
      0,
      sc.length - doneSales - waitPay - waitInvoice - waitDeliver - waitProc
    );

    const donePurchase = pc.filter((p) => p.status === '已完成').length;

    const arDueSoonList = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) >= 50);
    const arOverdueList = sc.filter((c) => c.status !== '已完成' && (c.progress || 0) < 50);
    const arDueSoonWan = Number(
      arDueSoonList
        .reduce((s, c) => s + (((c.amount || 0) * (100 - (c.progress || 60))) / 100) / 10000, 0)
        .toFixed(1)
    );
    const arOverdueWan = Number(
      arOverdueList
        .reduce((s, c) => s + (((c.amount || 0) * (100 - (c.progress || 25))) / 100) / 10000, 0)
        .toFixed(1)
    );

    const sevenDays = new Date();
    const today = getTodayStr(sevenDays);
    sevenDays.setDate(sevenDays.getDate() + 7);
    const limit = getTodayStr(sevenDays);
    const unpaid = rawPurchaseContracts.filter((p) =>
      (ownerFilter === '全部可见' || p.owner === ownerFilter) &&
      ['待入库', '部分入库', '已入库', '待出库', '已出库', '已完成'].includes(p.status) &&
      (p.amount ?? 0) > (p.receivedAmount ?? 0)
    );
    const apDueSoonList = unpaid.filter((p) => p.expiryDate && p.expiryDate >= today && p.expiryDate <= limit);
    const apOverdueList = unpaid.filter((p) => p.expiryDate && p.expiryDate < today);
    const unpaidWan = (rows: typeof unpaid) =>
      rows.reduce((sum, p) => sum + Math.round(((p.amount ?? 0) - (p.receivedAmount ?? 0)) * 100), 0) / 1e6;
    const apDueSoonWan = unpaidWan(apDueSoonList);
    const apOverdueWan = unpaidWan(apOverdueList);

    const totalSalesAmtWan = Number(
      (sc.reduce((s, c) => s + (c.amount || 0), 0) / 10000).toFixed(1)
    );
    const erpSyncedCount = sc.filter((c) => c.erpSynced).length;
    const erpSyncPct = safeRate(erpSyncedCount, sc.length, 1);
    const closedRatePct = safeRate(doneSales, sc.length, 1);

    const selfOwnedList = sc.filter((c) => c.businessType !== '过单');
    const passThroughList = sc.filter((c) => c.businessType === '过单');
    const selfOwnedWan = Number(
      (selfOwnedList.reduce((s, c) => s + (c.amount || 0), 0) / 10000).toFixed(1)
    );
    const passThroughWan = Number(
      (passThroughList.reduce((s, c) => s + (c.amount || 0), 0) / 10000).toFixed(1)
    );
    const selfOwnedPct = Math.round(safeRate(selfOwnedList.length, sc.length, 0));
    const passThroughPct = sc.length > 0 ? Math.max(0, 100 - selfOwnedPct) : 0;

    const overdueAmtPct = Math.min(100, Math.round(safeRate(arOverdueWan, totalSalesAmtWan, 0)));
    const overdueCntPct = Math.min(100, Math.round(safeRate(arOverdueList.length, sc.length, 0)));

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
      selfOwnedCount: selfOwnedList.length,
      passThroughCount: passThroughList.length,
      selfOwnedWan,
      passThroughWan,
      selfOwnedPct,
      passThroughPct,
      overdueAmtPct,
      overdueCntPct,
    };
  }, [
    isRemoteActive,
    rawLoanContracts,
    rawPurchaseContracts,
    ownerFilter,
    remoteDashboard?.bizStats,
    scopedPurchaseContracts,
    scopedSalesContracts,
  ]);

  const salesDonutData = useMemo(() => {
    if (isRemoteActive && Array.isArray(remoteDashboard?.salesDonutData)) {
      const items = remoteDashboard.salesDonutData
        .filter((d) => d.value > 0)
        .map((d) => ({
          name: d.name,
          value: d.value,
          color: SALES_DONUT_COLORS[d.name] || OA_CHART_COLORS.cobalt,
        }));
      return items.length > 0 ? items : [{ value: 0, name: '暂无合同', color: '#CBD5E1' }];
    }
    const items = [
      { value: bizStats.doneSales, name: '已完成', color: OA_CHART_COLORS.emerald },
      { value: bizStats.waitPay, name: '待收款', color: OA_CHART_COLORS.cobalt },
      { value: bizStats.waitInvoice, name: '待开票', color: '#0E7490' },
      { value: bizStats.waitDeliver, name: '待出库', color: OA_CHART_COLORS.amber },
      { value: bizStats.waitProc, name: '待采购', color: '#64748B' },
      { value: bizStats.waitApprove, name: '待审批', color: '#94A3B8' },
    ].filter((d) => d.value > 0);
    return items.length > 0 ? items : [{ value: 0, name: '暂无合同', color: '#CBD5E1' }];
  }, [bizStats, isRemoteActive, remoteDashboard?.salesDonutData]);

  const purchaseDonutData = useMemo(() => {
    if (isRemoteActive && Array.isArray(remoteDashboard?.purchaseDonutData)) {
      const items = remoteDashboard.purchaseDonutData
        .filter((d) => d.value > 0)
        .map((d) => ({
          name: d.name,
          value: d.value,
          color: PURCHASE_DONUT_COLORS[d.name] || OA_CHART_COLORS.cobalt,
        }));
      return items.length > 0 ? items : [{ value: 0, name: '暂无订单', color: '#CBD5E1' }];
    }
    const items = [
      { value: bizStats.donePurchase, name: '已完成', color: OA_CHART_COLORS.emerald },
      { value: bizStats.pendingPurchase, name: '执行中', color: OA_CHART_COLORS.cobalt },
    ].filter((d) => d.value > 0);
    return items.length > 0 ? items : [{ value: 0, name: '暂无订单', color: '#CBD5E1' }];
  }, [bizStats, isRemoteActive, remoteDashboard?.purchaseDonutData]);

  const bizArApEmpty =
    bizStats.arDueSoonWan <= 0 &&
    bizStats.arOverdueWan <= 0 &&
    (bizStats.apDueSoonWan ?? 0) <= 0 &&
    (bizStats.apOverdueWan ?? 0) <= 0 &&
    bizStats.arDueSoonCnt <= 0 &&
    bizStats.arOverdueCnt <= 0 &&
    bizStats.apDueSoonCnt <= 0 &&
    bizStats.apOverdueCnt <= 0;

  // 商务核心：7 天将到期 vs 已超期 应收 & 应付双柱（无灰底柱槽 + 宽松 X 轴双行留白）
  const arApAlertOption: EChartsOption = useMemo(() => {
    const maxAmt = Math.max(
      bizStats.arDueSoonWan,
      bizStats.arOverdueWan,
      bizStats.apDueSoonWan ?? 0,
      bizStats.apOverdueWan ?? 0,
      0.01
    );
    const maxCnt = Math.max(
      bizStats.arDueSoonCnt,
      bizStats.arOverdueCnt,
      bizStats.apDueSoonCnt,
      bizStats.apOverdueCnt,
      2
    );
    const rawStep = maxAmt / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, 0.01))));
    const norm = rawStep / mag;
    const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    const amtStep = Number((niceNorm * mag).toFixed(2));
    const amtAxisMax = Number((Math.ceil((maxAmt * 1.18) / amtStep) * amtStep).toFixed(2));
    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v, name) => {
          if (!Number.isFinite(v)) return '已隐藏';
          if (name.includes('笔数')) return `${v} 笔`;
          return `¥${(v * 10000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        },
      }),
      legend: {
        top: 2,
        left: 'center',
        itemGap: isMobile ? 14 : 20,
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: {
        left: isMobile ? 4 : 12,
        right: isMobile ? 6 : 16,
        top: isMobile ? 38 : 44,
        bottom: isMobile ? 10 : 14,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: isMobile
          ? ['应收\n7天到期', '应收\n已超期', '应付\n7天到期', '应付\n已超期']
          : ['应收账款\n7天将到期', '应收账款\n已超期', '应付货款\n7天将到期', '应付货款\n已超期'],
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisTick: { show: false },
        axisLabel: {
          fontSize: isMobile ? 10.5 : 11.5,
          lineHeight: isMobile ? 14 : 16,
          margin: isMobile ? 8 : 12,
          color: '#475569',
          interval: 0,
        },
      },
      yAxis: [
        {
          type: 'value',
          name: isMobile ? '万' : '金额(万)',
          min: 0,
          max: amtAxisMax,
          interval: amtStep,
          nameTextStyle: { fontSize: isMobile ? 10 : 10.5, color: '#94A3B8', padding: [0, 0, 6, 0] },
          axisLabel: { formatter: '{value}万', fontSize: isMobile ? 10 : 11, color: OA_CHART_COLORS.muted },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          name: '笔数',
          min: 0,
          max: Math.max(5, Math.ceil((maxCnt * 1.6) / 5) * 5),
          splitNumber: isMobile ? 4 : 5,
          minInterval: 1,
          nameTextStyle: { fontSize: isMobile ? 10 : 10.5, color: '#94A3B8', padding: [0, 0, 6, 0] },
          axisLabel: { formatter: '{value}笔', fontSize: isMobile ? 10 : 11, color: OA_CHART_COLORS.muted },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '未结金额',
          type: 'bar',
          barMaxWidth: isMobile ? 20 : 26,
          barGap: isMobile ? '32%' : '46%',
          barCategoryGap: isMobile ? '24%' : '30%',
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.22)' },
          },
          blur: { itemStyle: { opacity: 0.28 } },
          label: {
            show: true,
            position: 'top',
            distance: isMobile ? 5 : 8,
            formatter: (p: { value?: unknown }) => {
              const value = Number(p.value);
              if (!value) return '';
              return value < 1 ? `¥${Number((value * 10000).toFixed(2))}` : `¥${Number(value.toFixed(2))}万`;
            },
            fontSize: isMobile ? 9.5 : 10.5,
            fontWeight: 700,
            color: '#1E293B',
          },
          data: [
            {
              value: bizStats.arDueSoonWan,
              itemStyle: { color: vGradient('#F59E0B', '#D97706'), borderRadius: [6, 6, 0, 0] },
            },
            {
              value: bizStats.arOverdueWan,
              itemStyle: { color: vGradient('#EF4444', '#DC2626'), borderRadius: [6, 6, 0, 0] },
            },
            {
              value: bizStats.apDueSoonWan ?? '-',
              itemStyle: { color: vGradient('#4C7CF3', '#2356D8'), borderRadius: [6, 6, 0, 0] },
            },
            {
              value: bizStats.apOverdueWan ?? '-',
              itemStyle: { color: vGradient('#FB923C', '#EA580C'), borderRadius: [6, 6, 0, 0] },
            },
          ],
        },
        {
          name: '单据笔数',
          type: 'bar',
          yAxisIndex: 1,
          barMaxWidth: isMobile ? 18 : 24,
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
          label: {
            show: true,
            position: 'inside',
            formatter: (params: unknown) => {
              const v = Number((params as { value?: unknown })?.value ?? 0);
              return v > 0 ? `${v}笔` : '';
            },
            fontSize: 10,
            fontWeight: 700,
            color: '#FFFFFF',
          },
          data: [
            bizStats.arDueSoonCnt,
            bizStats.arOverdueCnt,
            bizStats.apDueSoonCnt,
            bizStats.apOverdueCnt,
          ],
          itemStyle: { color: '#64748B', borderRadius: [5, 5, 0, 0] },
        },
      ],
    };
  }, [bizStats, isMobile]);

  // 4. 售后五维满意度与 SLA / 负荷指标
  const effectiveAfterSalesCustomers = useMemo(() => {
    if (isRemoteActive) {
      return (remoteDashboard?.scopedCustomers ?? []).map(toCustomerRecord);
    }
    return scopedCustomers;
  }, [isRemoteActive, remoteDashboard?.scopedCustomers, scopedCustomers]);

  const afterSalesScores = useMemo(() => {
    if (isRemoteActive) return remoteDashboard?.afterSalesScores ?? [];
    const reviewed = scopedDeliveries.filter(
      (d) => d.pmpReviewScores && d.pmpReviewScores.length > 0
    );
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
  }, [isRemoteActive, remoteDashboard?.afterSalesScores, scopedCustomers, scopedDeliveries]);

  const avgAfterSalesScore = useMemo(() => {
    if (isRemoteActive && typeof remoteDashboard?.avgAfterSalesScore === 'number') {
      return remoteDashboard.avgAfterSalesScore.toFixed(2);
    }
    return (
      afterSalesScores.reduce((s, item) => s + item.score, 0) / afterSalesScores.length
    ).toFixed(2);
  }, [afterSalesScores, isRemoteActive, remoteDashboard?.avgAfterSalesScore]);

  const hasAfterSalesScore = Number(avgAfterSalesScore) > 0;
  const hasAfterSalesRadarData = useMemo(
    () => afterSalesScores.some((item) => item.score > 0),
    [afterSalesScores]
  );

  const afterSalesStats = useMemo(() => {
    if (isRemoteActive && remoteDashboard) {
      const activeDeliveries = Number(remoteDashboard.activeDeliveries ?? 0);
      const deliveryTotal = Number(remoteDashboard.deliveryTotal ?? activeDeliveries);
      const doneDeliveries = Number(
        remoteDashboard.doneDeliveries ?? Math.max(0, deliveryTotal - activeDeliveries)
      );
      return {
        activeDeliveries,
        doneDeliveries,
        deliveryTotal,
        deliveryDonePct: Number(
          remoteDashboard.deliveryDonePct ?? safeRate(doneDeliveries, deliveryTotal, 0)
        ),
        active400: Number(remoteDashboard.active400 ?? 0),
        activeMsp: Number(remoteDashboard.activeMsp ?? 0),
        mspTotal: Number(remoteDashboard.mspTotal ?? 0),
        slaRate: Number(remoteDashboard.slaRate ?? 0),
        onsiteLoadCount: Number(remoteDashboard.onsiteLoadCount ?? 0),
      };
    }
    const activeDeliveries = scopedDeliveries.filter((d) => d.status !== '完成').length;
    const doneDeliveries = scopedDeliveries.length - activeDeliveries;
    const active400 = scoped400.filter((s) => s.status !== '完成').length;
    const activeMsp = scopedMsp.filter((t) => t.status !== '已闭环').length;
    const totalTickets = scoped400.length + scopedMsp.length;
    const slaOkTickets =
      scoped400.filter((s) => s.status === '完成' || (s.progress || 0) >= 50).length +
      scopedMsp.filter((t) => t.status !== '待响应').length;
    const slaRate = safeRate(slaOkTickets, totalTickets, 1);
    const onsiteLoadCount = scopedReports.filter(
      (r) => r.workMode === '驻场实施' || r.workMode === '现场上门'
    ).length;
    const deliveryDonePct = safeRate(doneDeliveries, scopedDeliveries.length, 0);

    return {
      activeDeliveries,
      doneDeliveries,
      deliveryTotal: scopedDeliveries.length,
      deliveryDonePct,
      active400,
      activeMsp,
      mspTotal: scopedMsp.length,
      slaRate,
      onsiteLoadCount,
    };
  }, [isRemoteActive, remoteDashboard, scoped400, scopedDeliveries, scopedMsp, scopedReports]);

  const effectiveProjectCount =
    isRemoteActive && typeof remoteDashboard?.projectCount === 'number'
      ? remoteDashboard.projectCount
      : scopedProjects.length;
  const effectiveSalesContractCount =
    isRemoteActive && typeof remoteDashboard?.salesContractCount === 'number'
      ? remoteDashboard.salesContractCount
      : scopedSalesContracts.length;

  if (API_MODE === 'remote' && (!isRemoteActive)) {
    return (
      <PageShell>
        {failed ? (
          <EmptyState
            icon={<Activity className="h-5 w-5" />}
            title="加载失败"
            action={
              <button type="button" className="oa-btn-ghost" onClick={() => setRetry((n) => n + 1)}>
                重试
              </button>
            }
          />
        ) : (
          <PageSkeleton variant="dashboard" />
        )}
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 单行口径与成员筛选栏（全端保持单行紧凑） */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2 sm:gap-2.5">
        <div className="flex w-full items-center justify-between gap-2 md:w-auto md:justify-start">
          <SegmentedTabs
            layoutId={`role-board-period-${role}`}
            value={period}
            onChange={(v) => setPeriod(v as 'year' | 'quarter' | 'month')}
            options={[
              { value: 'year', label: '本年度' },
              { value: 'quarter', label: '本季度' },
              { value: 'month', label: '本月' },
            ]}
          />
          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            value={ownerFilter}
            options={ownerOptions}
            onChange={(val) => setOwnerFilter(val)}
            style={{ minWidth: isMobile ? 104 : 132, height: 32 }}
          />
        </div>
        <div className="hidden items-center justify-end gap-2 text-xs tabular-nums text-slate-500 md:flex">
          <span className="rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11.5px] font-medium text-slate-600 ring-1 ring-inset ring-[#DCE3EE] sm:text-xs">
            {role === 'sales' ? (
              <>
                商机 <strong className="font-semibold text-slate-900">{effectiveProjectCount}</strong> 个 ·
                合同 <strong className="font-semibold text-slate-900">{effectiveSalesContractCount}</strong> 份
              </>
            ) : role === 'presales' ? (
              <>
                支撑项目 <strong className="font-semibold text-slate-900">{preSalesStats.totalCount}</strong> 个 ·
                已赢单 <strong className="font-semibold text-slate-900">{preSalesStats.signedCount}</strong> 个
              </>
            ) : role === 'aftersales' ? (
              <>
                交付 <strong className="font-semibold text-slate-900">{afterSalesStats.deliveryTotal}</strong> 项 ·
                客户 <strong className="font-semibold text-slate-900">{effectiveAfterSalesCustomers.length}</strong> 家
              </>
            ) : (
              <>
                销售合同 <strong className="font-semibold text-slate-900">{bizStats.salesTotal}</strong> 份 ·
                采购单 <strong className="font-semibold text-slate-900">{bizStats.purchaseTotal}</strong> 份
              </>
            )}
          </span>
        </div>
      </FilterToolbar>

      {/* ===================== 销售个人看板 ===================== */}
      <motion.div
        key={`${role}-${period}-${ownerFilter}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
      {role === 'sales' && (
        <>
          <MetricBand
            cols={5}
            className="pb-1 [&>div>div]:grid-cols-2 sm:[&>div>div]:grid-cols-6 sm:[&>div>div>*:last-child:nth-child(odd)]:!col-span-2 xl:[&>div>div]:grid-cols-5 xl:[&>div>div>*:last-child:nth-child(odd)]:!col-span-1"
          >
            <KpiCard
              label="工作日报记录"
              value={salesStats.todayPlanCount}
              unit="条"
              subLabel={`已完成 ${salesStats.todayDoneCount} 条`}
              accent="blue"
              className="sm:col-span-3 xl:col-span-1"
              onClick={() => navigate('/application/synergy/workReportDashboard')}
            />
            {salesStats.overdueProjectList.length > 0 && !isMobile ? (
              <Popover
                open={showOverduePop}
                onOpenChange={setShowOverduePop}
                placement="bottomLeft"
                trigger="hover"
                arrow={false}
                styles={{ container: { padding: 10, borderRadius: 12 } }}
                content={
                  <div className="w-64">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#BE123C]">
                      <span>超 15 天未跟进 Top {Math.min(5, salesStats.overdueProjectList.length)}</span>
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
                }
              >
                <div className="flex h-full flex-col sm:col-span-3 xl:col-span-1">
                  <KpiCard
                    label="超期项目"
                    value={salesStats.overdueProjects}
                    unit="个"
                    subLabel="超 15 天未推进"
                    badge={salesStats.overdueProjects > 0 ? '需关注' : '正常'}
                    badgeTone={salesStats.overdueProjects > 0 ? 'rose' : 'emerald'}
                    highlight={salesStats.overdueProjects > 0}
                    accent="rose"
                    className="h-full flex-1"
                    onClick={() => navigate('/application/sales/projectManage')}
                  />
                </div>
              </Popover>
            ) : (
              <KpiCard
                label="超期项目"
                value={salesStats.overdueProjects}
                unit="个"
                subLabel="超 15 天未推进"
                badge={salesStats.overdueProjects > 0 ? '需关注' : '正常'}
                badgeTone={salesStats.overdueProjects > 0 ? 'rose' : 'emerald'}
                highlight={salesStats.overdueProjects > 0}
                accent="rose"
                className="sm:col-span-3 xl:col-span-1"
                onClick={() => navigate('/application/sales/projectManage')}
              />
            )}
            <KpiCard
              label="超期客户"
              value={salesStats.overdueCustomers}
              unit="家"
              subLabel="超 15 天未拜访"
              accent="amber"
              className="sm:col-span-2 xl:col-span-1"
              onClick={() => navigate('/application/basics/CustomerOperationManage')}
            />
            <KpiCard
              label="培训学习记录"
              value={salesStats.trainingCount}
              unit="场"
              subLabel="累计参训"
              accent="emerald"
              className="sm:col-span-2 xl:col-span-1"
              onClick={() =>
                navigate('/application/synergy/application-list/lx_business_cultivate')
              }
            />
            <KpiCard
              label="待处理 / 超时工单"
              value={`${salesStats.openTicketCount} / ${salesStats.overdueTicketCount}`}
              unit="单"
              badge={salesStats.overdueTicketCount > 0 ? '待催办' : undefined}
              badgeTone="rose"
              subLabel={salesStats.overdueTicketCount > 0 ? `超时 ${salesStats.overdueTicketCount} 单待催办` : '无超时工单'}
              accent={salesStats.overdueTicketCount > 0 ? 'rose' : 'blue'}
              className="col-span-2 sm:!col-span-2 xl:!col-span-1"
              onClick={() => navigate('/application/consign/serviceManagementOverview')}
            />
          </MetricBand>

          <div className="space-y-3.5 px-3.5 pb-5 pt-3 sm:space-y-4 sm:p-4 sm:pt-4 lg:p-6 lg:pt-4">
            <div className="grid grid-cols-1 gap-3.5 sm:gap-4 xl:grid-cols-12">
              <SurfaceCard
                title="销售管道漏斗"
                icon={<Filter className="h-3.5 w-3.5" />}
                tone="brand"
                noPadding
                extra={
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-emerald-200">
                    加权预测 ¥{weightedForecastWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                  </span>
                }
                className="xl:col-span-5"
              >
                <div className="p-3.5 sm:p-5">
                  <PipelineFunnel
                    stages={funnelMetrics}
                    onSelect={(stage) =>
                      navigate(`/application/sales/projectManage?stage=${encodeURIComponent(stage)}`)
                    }
                  />
                </div>
              </SurfaceCard>

              <SurfaceCard
                title="关键跟进项目"
                icon={<FolderKanban className="h-3.5 w-3.5" />}
                tone="emerald"
                badge={`${salesStats.keyFollowingProjects.length} 项`}
                extra={
                  <button
                    type="button"
                    onClick={() => navigate('/application/sales/projectManage')}
                    className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold text-[#2356D8] hover:underline"
                  >
                    项目管理
                    <ArrowRight className="h-3 w-3" />
                  </button>
                }
                noPadding
                className="xl:col-span-7"
              >
                {/* 手机端（<768px）精工项目商业卡片流 */}
                <div className="divide-y divide-[#EDF2F7] md:hidden">
                  {salesStats.keyFollowingProjects.length === 0 ? (
                    <div className="px-4 py-10 text-center text-xs text-slate-400">
                      当前筛选条件下暂无跟进中重点项目
                    </div>
                  ) : (
                    salesStats.keyFollowingProjects.slice(0, 6).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setInspectProject(p)}
                        className="group block w-full px-3.5 py-3 text-left transition active:bg-[#F5F8FF]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            {p.isKeyProject && (
                              <KeyProjectBadge
                                compact
                                iron={p.operationMode === 'ironTriangle'}
                              />
                            )}
                            <span className="line-clamp-1 text-[13.5px] font-semibold text-slate-900 group-hover:text-[#2356D8]">
                              {p.name}
                            </span>
                          </div>
                          <span className="shrink-0">
                            <StatusBadge value={p.winStatus} />
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge value={p.stage} />
                            <StatusBadge value={p.riskType} />
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <AmountCell
                              value={Number((p.expectedAmount / 10000).toFixed(1))}
                              unit="万"
                              decimals={1}
                            />
                            <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>

                {/* 平板与桌面端（>=768px）表格 */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="oa-table w-full text-xs">
                    <thead>
                      <tr>
                        <th className="w-[44%] pl-4 pr-2 py-2.5">项目名称</th>
                        <th className="w-[12%] whitespace-nowrap px-2 py-2.5">把握度</th>
                        <th className="w-[16%] whitespace-nowrap px-2 py-2.5">阶段</th>
                        <th className="w-[14%] whitespace-nowrap px-2 py-2.5 text-right">预签额</th>
                        <th className="w-[14%] whitespace-nowrap pl-2 pr-4 py-2.5 text-right">风险</th>
                      </tr>
                    </thead>
                    <tbody>
                      {salesStats.keyFollowingProjects.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-400">
                            当前筛选条件下暂无跟进中重点项目
                          </td>
                        </tr>
                      ) : (
                        salesStats.keyFollowingProjects.slice(0, 6).map((p) => (
                          <tr
                            key={p.id}
                            onClick={() => setInspectProject(p)}
                            className="oa-row group cursor-pointer"
                          >
                            <td
                              className="min-w-[160px] max-w-[340px] truncate pl-4 pr-2 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8] lg:min-w-[220px]"
                              title={p.name}
                            >
                              <div className="flex items-center gap-1.5">
                                {p.isKeyProject && (
                                  <KeyProjectBadge
                                    compact
                                    iron={p.operationMode === 'ironTriangle'}
                                  />
                                )}
                                <span className="truncate">{p.name}</span>
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5">
                              <StatusBadge value={p.winStatus} />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5">
                              <StatusBadge value={p.stage} />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right">
                              <AmountCell
                                value={Number((p.expectedAmount / 10000).toFixed(1))}
                                unit="万"
                                decimals={1}
                              />
                            </td>
                            <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">
                              <StatusBadge value={p.riskType} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </SurfaceCard>
            </div>

            {/* 三环达成率 + 跟进方式占比 + 业务行为统计 */}
            <div className="grid grid-cols-1 gap-3.5 sm:gap-4 xl:grid-cols-12">
              <SurfaceCard
                title="个人达成率与费比"
                icon={<Award className="h-3.5 w-3.5" />}
                tone="brand"
                noPadding
                className="xl:col-span-5"
              >
                <div className="p-3.5 sm:p-5">
                  <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] text-center">
                    <div className="flex flex-col items-center px-1 py-1">
                      <RingGauge
                        value={Math.min(100, salesStats.targetAchievePct)}
                        size={isMobile ? 68 : 76}
                        strokeWidth={6}
                        color={salesStats.targetAchievePct >= 100 ? '#0F8A5F' : '#2356D8'}
                        label={`${salesStats.targetAchievePct}%`}
                        subLabel="目标达成"
                      />
                      <div className="mt-1.5 text-[10.5px] font-semibold text-slate-700 sm:text-[11px]">
                        业绩目标率
                      </div>
                    </div>
                    <div className="flex flex-col items-center px-1 py-1">
                      <RingGauge
                        value={salesStats.custConvPct}
                        size={isMobile ? 68 : 76}
                        strokeWidth={6}
                        color="#0F8A5F"
                        subLabel={`${salesStats.activeCustWithRev}/${Math.max(salesStats.activeCustWithOpp, salesStats.activeCustWithRev)}家`}
                      />
                      <div className="mt-1.5 text-[10.5px] font-semibold text-slate-700 sm:text-[11px]">
                        客户转化率
                      </div>
                    </div>
                    <div className="flex flex-col items-center px-1 py-1">
                      <RingGauge
                        value={Math.min(100, salesStats.expenseRatioPct)}
                        size={isMobile ? 68 : 76}
                        strokeWidth={6}
                        color={salesStats.expenseRatioPct > 10 ? '#DC2626' : '#D97706'}
                        label={formatSafePercent(salesStats.expenseRatioPct, 1)}
                        subLabel={`¥${salesStats.totalExpenseWan}万`}
                      />
                      <div className="mt-1.5 text-[10.5px] font-semibold text-slate-700 sm:text-[11px]">
                        报销费比
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 border-t border-[#EDF2F7] pt-3">
                    <div className="mb-1.5 text-xs font-semibold text-slate-700">跟进方式占比</div>
                    <CategoryBar
                      height={10}
                      segments={[
                        {
                          label: '主导项目',
                          value: salesStats.leadModePct,
                          displayValue: `${salesStats.leadModePct}%`,
                          color: '#2356D8',
                        },
                        {
                          label: '选型报价',
                          value: salesStats.quoteModePct,
                          displayValue: `${salesStats.quoteModePct}%`,
                          color: '#0F8A5F',
                        },
                        {
                          label: '配合跟进',
                          value: salesStats.coopModePct,
                          displayValue: `${salesStats.coopModePct}%`,
                          color: '#D97706',
                        },
                      ]}
                    />
                  </div>
                </div>
              </SurfaceCard>

              <div className="grid grid-cols-2 gap-3 sm:gap-3.5 xl:col-span-7">
                <KpiCard
                  label="远程 / 电话沟通"
                  value={salesStats.remoteCalls}
                  unit="次"
                  accent="blue"
                />
                <KpiCard
                  label="现场上门拜访"
                  value={salesStats.onsiteVisits}
                  unit="次"
                  accent="emerald"
                />
                <KpiCard
                  label="在途商机项目"
                  value={effectiveProjectCount}
                  unit="个"
                  subLabel={`覆盖 ${salesStats.activeCustWithOpp} 家客户`}
                  accent="cyan"
                />
                <KpiCard
                  label="在途商机总额"
                  value={`¥${salesStats.newProjWan.toLocaleString('zh-CN')}`}
                  unit="万"
                  accent="amber"
                />
              </div>
            </div>
          </div>
        </>
      )}

      {/* ===================== 售前个人看板 ===================== */}
      {role === 'presales' && (
        <>
          <MetricBand
            cols={4}
            className="pb-1 [&>div>div]:grid-cols-2 xl:[&>div>div]:grid-cols-4"
          >
            <KpiCard
              label="支撑项目总数"
              value={preSalesStats.totalCount}
              unit="个"
              subLabel={`商机总额 ¥${preSalesStats.totalAmtWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万`}
              accent="blue"
              onClick={() => navigate('/application/sales/projectManage')}
            />
            <KpiCard
              label="参与项目赢单额"
              value={`¥${preSalesStats.signedAmtWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`}
              unit="万"
              subLabel={`赢单率 ${formatSafePercent(preSalesStats.winAmtRate, 1)}`}
              accent="emerald"
            />
            <KpiCard
              label="技术认可达成率"
              value={formatSafePercent(preSalesStats.techOkRate, 1)}
              subLabel={`已达成 ${preSalesStats.techOkCount} / ${preSalesStats.totalCount} 项`}
              accent="cyan"
            />
            <KpiCard
              label="方案输出"
              value={preSalesStats.proposalCount}
              unit="份"
              subLabel={`赋能培训 ${preSalesStats.trainingCount} 场`}
              accent="amber"
            />
          </MetricBand>

          <div className="space-y-3.5 px-3.5 pb-5 pt-3 sm:space-y-4 sm:p-4 sm:pt-4 lg:p-6 lg:pt-4">
            <div className="grid grid-cols-1 gap-3.5 sm:gap-4 xl:grid-cols-12">
              <SurfaceCard
                title="售前价值与响应耗时"
                icon={<Award className="h-3.5 w-3.5" />}
                tone="brand"
                noPadding
                className="xl:col-span-5"
              >
                <div className="p-3.5 sm:p-5">
                  <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] py-1 text-center">
                    <div className="flex flex-col items-center px-1 py-1">
                      <RingGauge
                        value={preSalesStats.winAmtRate}
                        size={isMobile ? 68 : 78}
                        strokeWidth={6.5}
                        color="#2356D8"
                        subLabel="金额比"
                      />
                      <div className="mt-2 text-[11px] font-semibold text-slate-800 sm:text-xs">
                        赢单金额率
                      </div>
                    </div>
                    <div className="flex flex-col items-center px-1 py-1">
                      <RingGauge
                        value={preSalesStats.winCountRate}
                        size={isMobile ? 68 : 78}
                        strokeWidth={6.5}
                        color="#0F8A5F"
                        subLabel="数量比"
                      />
                      <div className="mt-2 text-[11px] font-semibold text-slate-800 sm:text-xs">
                        赢单项目率
                      </div>
                    </div>
                    <div className="flex flex-col items-center px-1 py-1">
                      <RingGauge
                        value={preSalesStats.techOkRate}
                        size={isMobile ? 68 : 78}
                        strokeWidth={6.5}
                        color="#4338CA"
                        subLabel={`${preSalesStats.techOkCount}/${preSalesStats.totalCount}`}
                      />
                      <div className="mt-2 text-[11px] font-semibold text-slate-800 sm:text-xs">
                        技术认可率
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 border-t border-[#EDF2F7] pt-3.5">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
                      <span className="font-semibold text-slate-700">项目响应达标追踪</span>
                      <span className="text-[11px] font-semibold tabular-nums text-[#0F8A5F] sm:text-xs">
                        {preSalesStats.slaPassCount}/{preSalesStats.trackerTotal} 项 ·{' '}
                        {formatSafePercent(preSalesStats.slaPassRate, 1)} 5天内响应
                      </span>
                    </div>
                    <TrackerStrip items={presalesSlaTrackerItems} height={20} className="mb-3.5" />
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
                      <span className="font-semibold text-slate-700">单项目耗时分布</span>
                      <span className="tabular-nums text-[11px] text-slate-400">
                        &lt;3天 {preSalesStats.lt3Cnt} · 3-5天 {preSalesStats.d3to5Cnt} · &gt;5天{' '}
                        {preSalesStats.gt5Cnt}
                      </span>
                    </div>
                    <CategoryBar
                      height={9}
                      segments={[
                        {
                          label: '<3天',
                          value: preSalesStats.lt3Pct,
                          displayValue: `${preSalesStats.lt3Pct}%`,
                          color: '#0F8A5F',
                        },
                        {
                          label: '3-5天',
                          value: preSalesStats.d3to5Pct,
                          displayValue: `${preSalesStats.d3to5Pct}%`,
                          color: '#2356D8',
                        },
                        {
                          label: '>5天',
                          value: preSalesStats.gt5Pct,
                          displayValue: `${preSalesStats.gt5Pct}%`,
                          color: '#D97706',
                        },
                      ]}
                    />
                  </div>
                </div>
              </SurfaceCard>

              <SurfaceCard
                title="支撑项目漏斗"
                icon={<Filter className="h-3.5 w-3.5" />}
                tone="brand"
                noPadding
                extra={
                  <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
                    加权 ¥{weightedForecastWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                  </span>
                }
                className="xl:col-span-7"
              >
                <div className="p-3.5 sm:p-5">
                  <PipelineFunnel
                    stages={funnelMetrics}
                    onSelect={(stage) =>
                      navigate(`/application/sales/projectManage?stage=${encodeURIComponent(stage)}`)
                    }
                  />
                </div>
              </SurfaceCard>
            </div>

            <SurfaceCard
              title="跟进中支撑项目"
              icon={<Briefcase className="h-3.5 w-3.5" />}
              tone="emerald"
              badge={`${preSalesStats.following.length} 项`}
              noPadding
            >
              {/* 手机端（<768px）支撑项目商业卡片流 */}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {preSalesStats.following.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-slate-400">
                    当前筛选条件下暂无跟进中支撑项目
                  </div>
                ) : (
                  preSalesStats.following.slice(0, 8).map((p) => {
                    const stay = p.stageStayDays ?? 3;
                    const stayCls =
                      stay < 3
                        ? 'bg-emerald-50 text-[#0F8A5F]'
                        : stay <= 5
                        ? 'bg-[#EEF3FF] text-[#1D46B8]'
                        : 'bg-amber-50 text-[#B45309]';
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setInspectProject(p)}
                        className="group block w-full px-3.5 py-3 text-left transition active:bg-[#F5F8FF]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 min-w-0 flex-1 text-[13.5px] font-semibold leading-snug text-slate-900 group-hover:text-[#2356D8]">
                            {p.name}
                          </span>
                          <span className="shrink-0">
                            <VendorLogo brand={p.brand} variant="pill" size="xs" />
                          </span>
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-2 border-t border-[#F1F5F9] pt-2 text-[11px]">
                          <div className="min-w-0">
                            <div className="text-[10px] text-slate-400">阶段</div>
                            <div className="mt-0.5 truncate font-semibold text-slate-700">{p.stage}</div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[10px] text-slate-400">阶段耗时</div>
                            <div className="mt-0.5">
                              <span className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${stayCls}`}>
                                {stay} 天
                              </span>
                            </div>
                          </div>
                          <div className="min-w-0 text-right">
                            <div className="text-[10px] text-slate-400">预签额</div>
                            <div className="mt-0.5">
                              <AmountCell
                                value={Number((p.expectedAmount / 10000).toFixed(1))}
                                unit="万"
                                decimals={1}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                              p.techApproved
                                ? 'bg-emerald-50 text-[#0F8A5F]'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            技术{p.techApproved ? '已认可' : '推进中'}
                          </span>
                          <span className="truncate text-slate-500">
                            方案：{p.hasProposalFile ? p.proposalFileName || '已归档' : '待传'}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* 平板与桌面端（>=768px）优先级列分层表格 */}
              <div className="hidden overflow-x-auto md:block">
                <table className="oa-table w-full text-xs">
                  <thead>
                    <tr>
                      <th className="pl-4 pr-2 py-2.5">项目名称</th>
                      <th className="whitespace-nowrap px-2 py-2.5">品牌</th>
                      <th className="whitespace-nowrap px-2 py-2.5">阶段</th>
                      <th className="whitespace-nowrap px-2 py-2.5">阶段耗时</th>
                      <th className="whitespace-nowrap px-2 py-2.5">技术认可</th>
                      <th className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">方案</th>
                      <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">预签额</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preSalesStats.following.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-400">
                          当前筛选条件下暂无跟进中支撑项目
                        </td>
                      </tr>
                    ) : (
                      preSalesStats.following.slice(0, 8).map((p) => {
                      const stay = p.stageStayDays ?? 3;
                      const stayCls =
                        stay < 3
                          ? 'bg-emerald-50 text-[#0F8A5F]'
                          : stay <= 5
                          ? 'bg-[#EEF3FF] text-[#1D46B8]'
                          : 'bg-amber-50 text-[#B45309]';
                      return (
                        <tr
                          key={p.id}
                          onClick={() => setInspectProject(p)}
                          className="oa-row group cursor-pointer"
                        >
                          <td
                            className="min-w-[160px] max-w-[360px] truncate pl-4 pr-2 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8] lg:min-w-[240px]"
                            title={p.name}
                          >
                            {p.name}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5">
                            <VendorLogo brand={p.brand} variant="pill" size="xs" />
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5">
                            <StatusBadge value={p.stage} />
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${stayCls}`}
                            >
                              {stay} 天
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                p.techApproved
                                  ? 'bg-emerald-50 text-[#0F8A5F]'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {p.techApproved ? '已认可' : '推进中'}
                            </span>
                          </td>
                          <td className="hidden whitespace-nowrap px-2 py-2.5 text-[11px] text-slate-600 lg:table-cell">
                            {p.hasProposalFile ? p.proposalFileName || '已归档' : '待传'}
                          </td>
                          <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">
                            <AmountCell
                              value={Number((p.expectedAmount / 10000).toFixed(1))}
                              unit="万"
                              decimals={1}
                            />
                          </td>
                        </tr>
                      );
                    })
                    )}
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
          <MetricBand
            cols={5}
            className="pb-1 [&>div>div]:grid-cols-2 sm:[&>div>div]:grid-cols-6 sm:[&>div>div>*:last-child:nth-child(odd)]:!col-span-2 xl:[&>div>div]:grid-cols-5 xl:[&>div>div>*:last-child:nth-child(odd)]:!col-span-1"
          >
            <KpiCard
              label="在手交付项目"
              value={afterSalesStats.activeDeliveries}
              unit="个"
              subLabel={`已完成 ${afterSalesStats.doneDeliveries} 个`}
              accent="blue"
              className="sm:col-span-3 xl:col-span-1"
              onClick={() => navigate('/application/consign/projectDeliveryOverview')}
            />
            <KpiCard
              label="待处理 400 工单"
              value={afterSalesStats.active400}
              unit="单"
              subLabel={afterSalesStats.active400 > 0 ? '待跟进闭环' : '已全部清空'}
              accent="rose"
              className="sm:col-span-3 xl:col-span-1"
              onClick={() => navigate('/application/consign/serviceManagementOverview')}
            />
            <KpiCard
              label="MSP 联动工单"
              value={afterSalesStats.activeMsp}
              unit="单"
              subLabel={`累计 ${afterSalesStats.mspTotal} 单`}
              accent="cyan"
              className="sm:col-span-2 xl:col-span-1"
              onClick={() => navigate('/application/consign/serviceManagementOverview')}
            />
            <KpiCard
              label="工单 SLA 达标率"
              value={formatSafePercent(afterSalesStats.slaRate, 1)}
              subLabel={`本月现场/驻场 ${afterSalesStats.onsiteLoadCount} 次`}
              accent="amber"
              className="sm:col-span-2 xl:col-span-1"
              onClick={() => navigate('/application/consign/serviceManagementOverview')}
            />
            <KpiCard
              label="客户满意度"
              value={avgAfterSalesScore}
              unit="/ 5.0"
              badge={hasAfterSalesScore ? '交付评价' : '待评价'}
              badgeTone={hasAfterSalesScore ? 'emerald' : 'slate'}
              subLabel={hasAfterSalesScore ? '五维综合评分' : '暂无交付评价'}
              accent={hasAfterSalesScore ? 'emerald' : 'slate'}
              className="col-span-2 sm:!col-span-2 xl:!col-span-1"
            />
          </MetricBand>

          <div className="grid grid-cols-1 gap-3.5 px-3.5 pb-5 pt-3 sm:gap-4 sm:p-4 sm:pt-4 lg:p-6 lg:pt-4 xl:grid-cols-12">
            <SurfaceCard
              title="待巡检与回访客户"
              icon={<ClipboardCheck className="h-3.5 w-3.5" />}
              tone="amber"
              extra={
                <span className="text-[11px] font-medium tabular-nums text-slate-500">
                  交付完结率{' '}
                  <strong className="font-semibold text-[#0F8A5F]">
                    {formatSafePercent(afterSalesStats.deliveryDonePct, 0)}
                  </strong>
                </span>
              }
              noPadding
              className="xl:col-span-7"
            >
              {/* 手机端（<768px）待巡检客户商业卡片流 */}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {effectiveAfterSalesCustomers.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-slate-400">
                    当前筛选条件下暂无待巡检与回访客户
                  </div>
                ) : (
                  effectiveAfterSalesCustomers.slice(0, 6).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setInspectCustomer(c)}
                      className="group block w-full px-3.5 py-3 text-left transition active:bg-[#F5F8FF]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-1 text-[13.5px] font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          {c.name}
                        </span>
                        <span className="shrink-0">
                          <StatusBadge value={c.tier} />
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          {c.isMspClient ? (
                            <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0E7490] ring-1 ring-cyan-200">
                              已上 MSP
                            </span>
                          ) : (
                            <span className="text-slate-400">未开通 MSP</span>
                          )}
                          <span className="tabular-nums text-slate-500">拜访 {c.lastVisitAt}</span>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 font-semibold tabular-nums text-amber-600">
                          {c.satisfaction > 0 ? (
                            <span className="inline-flex items-center gap-0.5">
                              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                              {c.satisfaction.toFixed(1)}
                            </span>
                          ) : (
                            <span className="text-slate-400">暂无评价</span>
                          )}
                          <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>

              {/* 平板与桌面端（>=768px）表格 */}
              <div className="hidden overflow-x-auto md:block">
                <table className="oa-table w-full text-xs">
                  <thead>
                    <tr>
                      <th className="px-4 py-2.5">客户名称</th>
                      <th className="whitespace-nowrap px-3 py-2.5">等级</th>
                      <th className="whitespace-nowrap px-3 py-2.5">MSP 托管</th>
                      <th className="whitespace-nowrap px-3 py-2.5">最近拜访</th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-right">满意度</th>
                    </tr>
                  </thead>
                  <tbody>
                    {effectiveAfterSalesCustomers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-400">
                          当前筛选条件下暂无待巡检与回访客户
                        </td>
                      </tr>
                    ) : (
                      effectiveAfterSalesCustomers.slice(0, 6).map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => setInspectCustomer(c)}
                        className="oa-row group cursor-pointer"
                      >
                        <td className="px-4 py-3 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          {c.name}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <StatusBadge value={c.tier} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          {c.isMspClient ? (
                            <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-[#0E7490] ring-1 ring-cyan-200">
                              已上 MSP
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 tabular-nums text-slate-500">
                          {c.lastVisitAt}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-amber-600">
                          {c.satisfaction > 0 ? (
                            <span className="inline-flex items-center gap-1">
                              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                              {c.satisfaction.toFixed(1)}
                            </span>
                          ) : <span className="text-slate-500">暂无评价</span>}
                        </td>
                      </tr>
                    ))
                    )}
                  </tbody>
                </table>
              </div>
            </SurfaceCard>

            <SurfaceCard
              title="五维服务满意度"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              tone={hasAfterSalesRadarData ? 'emerald' : 'slate'}
              noPadding
              className="xl:col-span-5"
            >
              <div className="p-3.5 sm:p-5">
                {hasAfterSalesRadarData ? (
                  <>
                    <ScoreRadar items={afterSalesScores} benchmark={4.5} />
                    <div className="mt-2.5 grid grid-cols-5 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] pt-2.5 text-center">
                      {afterSalesScores.map((s) => (
                        <div key={s.label} className="px-0.5 py-1 sm:px-1">
                          <div className="truncate text-[10px] text-slate-400 sm:text-[10.5px]">
                            {s.label}
                          </div>
                          <div className="mt-0.5 text-xs font-bold tabular-nums text-[#2356D8]">
                            {s.score.toFixed(2)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center pt-10 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F3F6FA] text-slate-400 ring-1 ring-inset ring-[#E2E8F0]">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <div className="mt-3 text-xs font-semibold text-slate-600">
                      暂无已回收交付评价
                    </div>
                    <div className="mt-10 grid w-full grid-cols-5 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] pt-2.5 text-center">
                      {afterSalesScores.map((s) => (
                        <div key={s.label} className="px-0.5 py-1 sm:px-1">
                          <div className="truncate text-[10px] text-slate-400 sm:text-[10.5px]">
                            {s.label}
                          </div>
                          <div className="mt-0.5 text-xs font-semibold tabular-nums text-slate-300">
                            —
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </SurfaceCard>
          </div>
        </>
      )}

      {/* ===================== 商务个人看板 ===================== */}
      {role === 'business' && (
        <>
          <MetricBand
            cols={4}
            className="pb-1 [&>div>div]:grid-cols-2 xl:[&>div>div]:grid-cols-4"
          >
            <KpiCard
              label="待处理销售合同"
              value={bizStats.pendingSales}
              unit="单"
              subLabel={`共 ${bizStats.salesTotal} 单 · 已完结 ${bizStats.doneSales} 单`}
              accent="blue"
              onClick={() => navigate('/application/commerce/contractsOverview')}
            />
            <KpiCard
              label="待处理采购订单"
              value={bizStats.pendingPurchase}
              unit="单"
              subLabel={`共 ${bizStats.purchaseTotal} 单 · 已完结 ${bizStats.donePurchase} 单`}
              accent="emerald"
              onClick={() => navigate('/application/commerce/purchaseContractsOverview')}
            />
            <KpiCard
              label="已超期应收账款"
              value={`¥${bizStats.arOverdueWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`}
              unit="万"
              subLabel={`共 ${bizStats.arOverdueCnt} 笔超期`}
              highlight={bizStats.arOverdueCnt > 0}
              accent="rose"
              onClick={() => navigate('/application/commerce/contractsOverview')}
            />
            {isFeatureEnabled('commerce.loan') ? (
              <KpiCard
                label="待处理借测单"
                value={bizStats.pendingLoans}
                unit="单"
                subLabel={bizStats.pendingLoans > 0 ? '待审结 / 归还' : '当前无在途借测'}
                accent="amber"
                onClick={() => navigate('/application/commerce/loanContractsOverview')}
              />
            ) : (
              <KpiCard
                label="7天将到期应收"
                value={`¥${bizStats.arDueSoonWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`}
                unit="万"
                subLabel={`共 ${bizStats.arDueSoonCnt} 笔`}
                accent="amber"
                onClick={() => navigate('/application/commerce/contractsOverview')}
              />
            )}
          </MetricBand>

          <div className="space-y-3.5 px-3.5 pb-5 pt-3 sm:space-y-3 sm:px-4 sm:pb-4 lg:px-6">
            <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
              <SurfaceCard
                title="销 / 采合同履约分布"
                icon={<Activity className="h-3.5 w-3.5" />}
                tone="brand"
                extra={
                  <button
                    type="button"
                    onClick={() => navigate('/application/commerce/contractsOverview')}
                    className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold text-[#2356D8] hover:underline"
                  >
                    合同总览
                    <ArrowRight className="h-3 w-3" />
                  </button>
                }
                noPadding
                className="xl:col-span-6"
              >
                <div className="px-3.5 py-3.5 sm:px-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:divide-x sm:divide-[#EDF2F7]">
                    <div className="sm:pr-2">
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">销售合同</span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400">
                          共 {bizStats.salesTotal} 单
                        </span>
                      </div>
                      <DonutBreakdown
                        key={`biz-sales-donut-${period}-${ownerFilter}`}
                        data={salesDonutData}
                        centerValue={bizStats.salesTotal}
                        centerLabel="销售合同"
                        unit="单"
                        layout="stacked"
                        ringSize={isMobile ? 124 : 132}
                        onSelect={() => navigate('/application/commerce/contractsOverview')}
                      />
                    </div>
                    <div className="border-t border-[#EDF2F7] pt-3.5 sm:border-t-0 sm:pl-5 sm:pt-0">
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">采购订单</span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400">
                          共 {bizStats.purchaseTotal} 单
                        </span>
                      </div>
                      <DonutBreakdown
                        key={`biz-purchase-donut-${period}-${ownerFilter}`}
                        data={purchaseDonutData}
                        centerValue={bizStats.purchaseTotal}
                        centerLabel="采购订单"
                        unit="单"
                        layout="stacked"
                        ringSize={isMobile ? 124 : 132}
                        onSelect={() => navigate('/application/commerce/purchaseContractsOverview')}
                      />
                    </div>
                  </div>
                </div>
              </SurfaceCard>

              <SurfaceCard
                title="应收 / 应付账款预警"
                icon={<BarChart3 className="h-3.5 w-3.5" />}
                tone="rose"
                extra={
                  <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#BE123C] ring-1 ring-rose-200/80">
                    超期应收 ¥{bizStats.arOverdueWan}万
                  </span>
                }
                noPadding
                className="xl:col-span-6"
              >
                <div className="px-2.5 py-3 sm:px-4">
                  <EChart
                    key={`biz-ar-ap-chart-${period}-${ownerFilter}-${isMobile ? 'm' : 'd'}`}
                    option={arApAlertOption}
                    height={isMobile ? 225 : 240}
                    empty={bizArApEmpty}
                    emptyText="当前周期暂无到期或超期账款"
                  />
                  {isRemoteActive && remoteDashboard?.bizStats && (
                    <div className="flex flex-wrap gap-3 px-1 text-xs text-slate-600">
                      {remoteDashboard.bizStats.apDueSoonWan === null && <span>应付金额已隐藏</span>}
                      {!!remoteDashboard.bizStats.arUndatedCnt && <span>应收未填到期日 {remoteDashboard.bizStats.arUndatedCnt} 笔</span>}
                      {!!remoteDashboard.bizStats.apUndatedCnt && <span>应付未填到期日 {remoteDashboard.bizStats.apUndatedCnt} 笔</span>}
                    </div>
                  )}
                </div>
              </SurfaceCard>
            </div>

            <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
              <SurfaceCard
                title="自产与过单业务履约"
                icon={<Award className="h-3.5 w-3.5" />}
                tone="emerald"
                noPadding
                className="xl:col-span-7"
              >
                <div className="px-3.5 py-3.5 sm:px-5">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 sm:gap-0 sm:divide-x sm:divide-[#EDF2F7]">
                    <div className="py-0.5 sm:pr-4">
                      <div className="text-[11px] font-medium text-slate-500">自产业务</div>
                      <div className="mt-1 whitespace-nowrap text-lg font-bold tabular-nums text-[#2356D8] sm:text-xl">
                        {bizStats.selfOwnedCount}{' '}
                        <span className="text-xs font-normal text-slate-400">单</span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] tabular-nums text-slate-400">
                        ¥{bizStats.selfOwnedWan.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万
                      </div>
                    </div>
                    <div className="border-l border-[#EDF2F7] py-0.5 pl-4 sm:border-l-0 sm:px-4">
                      <div className="text-[11px] font-medium text-slate-500">过单业务</div>
                      <div className="mt-1 whitespace-nowrap text-lg font-bold tabular-nums text-slate-900 sm:text-xl">
                        {bizStats.passThroughCount}{' '}
                        <span className="text-xs font-normal text-slate-400">单</span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] tabular-nums text-slate-400">
                        ¥{bizStats.passThroughWan.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万
                      </div>
                    </div>
                    <div className="border-t border-[#EDF2F7] pt-3 sm:border-t-0 sm:px-4 sm:py-0.5">
                      <div className="text-[11px] font-medium text-slate-500">ERP 同步率</div>
                      <div
                        className={`mt-1 whitespace-nowrap text-lg font-bold tabular-nums sm:text-xl ${
                          bizStats.erpSyncPct >= 80
                            ? 'text-[#0F8A5F]'
                            : bizStats.erpSyncPct > 0
                            ? 'text-[#D97706]'
                            : 'text-slate-500'
                        }`}
                      >
                        {formatSafePercent(bizStats.erpSyncPct, 1)}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] tabular-nums text-slate-400">
                        总销单 {bizStats.salesTotal} 份
                      </div>
                    </div>
                    <div className="border-l border-t border-[#EDF2F7] pl-4 pt-3 sm:border-l-0 sm:border-t-0 sm:py-0.5 sm:pl-4">
                      <div className="text-[11px] font-medium text-slate-500">履约完结率</div>
                      <div className="mt-1 whitespace-nowrap text-lg font-bold tabular-nums text-[#2356D8] sm:text-xl">
                        {formatSafePercent(bizStats.closedRatePct, 1)}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] tabular-nums text-slate-400">
                        已完结 {bizStats.doneSales} 单
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 border-t border-[#EDF2F7] pt-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">自产 / 过单结构占比</span>
                      <span className="tabular-nums text-[11px] text-slate-400">
                        合同总额 ¥{bizStats.totalSalesAmtWan.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万
                      </span>
                    </div>
                    <CategoryBar
                      height={9}
                      segments={[
                        {
                          label: '自产业务',
                          value: bizStats.selfOwnedPct,
                          displayValue: `${bizStats.selfOwnedPct}%`,
                          color: '#2356D8',
                        },
                        {
                          label: '过单业务',
                          value: bizStats.passThroughPct,
                          displayValue: `${bizStats.passThroughPct}%`,
                          color: '#0F8A5F',
                        },
                      ]}
                    />
                  </div>
                </div>
              </SurfaceCard>

              <SurfaceCard
                title="异常账期合同监控"
                icon={<AlertTriangle className="h-3.5 w-3.5" />}
                tone="amber"
                noPadding
                className="xl:col-span-5"
              >
                <div className="space-y-4 px-3.5 py-4 text-xs sm:px-5">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-slate-600">账期超期合同占比</span>
                      <span className="shrink-0 font-semibold tabular-nums text-[#DC2626]">
                        {bizStats.arOverdueCnt} / {bizStats.salesTotal} 单（{bizStats.overdueCntPct}%）
                      </span>
                    </div>
                    <div className="h-[6px] w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                      <div
                        className="h-full rounded-full bg-[#DC2626] transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, bizStats.overdueCntPct))}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-slate-600">超期应收金额占比</span>
                      <span className="shrink-0 font-semibold tabular-nums text-[#B45309]">
                        ¥{bizStats.arOverdueWan.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万 / ¥{bizStats.totalSalesAmtWan.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万
                      </span>
                    </div>
                    <div className="h-[6px] w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                      <div
                        className="h-full rounded-full bg-[#D97706] transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, bizStats.overdueAmtPct))}%` }}
                      />
                    </div>
                  </div>
                </div>
              </SurfaceCard>
            </div>
          </div>
        </>
      )}

      </motion.div>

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
            <div className="grid w-full grid-cols-2 gap-2.5 pb-[env(safe-area-inset-bottom)] sm:flex sm:items-center sm:justify-between">
              {isFeatureEnabled('sales.priceApproval') ? (
                <button
                  type="button"
                  onClick={() => {
                    const tpl =
                      WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_price_approval') ||
                      WORKFLOW_TEMPLATES[0];
                    setInspectProject(null);
                    openStartWorkflow(tpl, {
                      title: `${inspectProject.name}价格审批`,
                      customerName: inspectProject.customerName,
                      amount: inspectProject.expectedAmount,
                      linkedProjectId: inspectProject.id,
                    });
                  }}
                  className="oa-btn-ghost min-h-[40px] justify-center text-xs sm:h-8 sm:min-h-0"
                >
                  发起价格审批
                </button>
              ) : (
                <span className="hidden sm:inline" />
              )}
              <button
                type="button"
                onClick={() => {
                  const p = inspectProject;
                  setInspectProject(null);
                  navigate(`/application/sales/projectManage?q=${encodeURIComponent(p.name)}`);
                }}
                className={`oa-btn-brand min-h-[40px] justify-center text-xs sm:h-8 sm:min-h-0 ${
                  !isFeatureEnabled('sales.priceApproval') ? 'col-span-2' : ''
                }`}
              >
                进入项目管理
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null
        }
      >
        {inspectProject && (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 text-xs sm:p-5">
            <h3 className="mb-3 text-[15px] font-bold leading-snug text-slate-900 sm:hidden">
              {inspectProject.name}
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 border-b border-[#EDF2F7] pb-4">
              <div>
                <dt className="text-[11px] text-slate-400">当前阶段</dt>
                <dd className="mt-1">
                  <StatusBadge value={inspectProject.stage} />
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-400">主推品牌</dt>
                <dd className="mt-1">
                  <VendorLogo brand={inspectProject.brand} variant="pill" size="xs" />
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-400">预签含税额</dt>
                <dd className="mt-1 text-[15px] font-bold tabular-nums text-[#2356D8]">
                  ¥{(inspectProject.expectedAmount / 10000).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-400">预签日期</dt>
                <dd className="mt-1 font-medium tabular-nums text-slate-800">
                  {inspectProject.expectedSignDate}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-400">销售 / 售前</dt>
                <dd className="mt-1 font-medium text-slate-800">
                  {inspectProject.salesOwner} / {inspectProject.preSalesOwner}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-400">风险评估</dt>
                <dd className="mt-1">
                  <StatusBadge value={inspectProject.riskType} />
                </dd>
              </div>
            </dl>
            <div className="pt-4">
              <div className="mb-1.5 text-[11px] font-semibold text-slate-500">
                推进策略与下一步计划
              </div>
              <p className="text-[13px] leading-relaxed text-slate-700 sm:text-xs">
                {inspectProject.strategyPlan || '暂未录入策略计划，可进入项目管理补充。'}
              </p>
            </div>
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
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 text-xs sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="flex shrink-0 items-center gap-3 border-b border-[#EDF2F7] pb-3.5 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-5">
                <RingGauge
                  value={Math.round((inspectCustomer.satisfaction / 5) * 100)}
                  size={58}
                  strokeWidth={5.5}
                  color="#0F8A5F"
                  label={inspectCustomer.satisfaction > 0 ? inspectCustomer.satisfaction.toFixed(1) : '—'}
                  subLabel="口碑"
                />
                <div>
                  <div className="text-[11px] text-slate-400">五维满意度</div>
                  <div className="mt-0.5 font-bold text-amber-600">
                    {inspectCustomer.satisfaction > 0
                      ? <StarRatingChip score={inspectCustomer.satisfaction} suffix=" / 5.0" />
                      : <span className="text-slate-500">暂无评价</span>}
                  </div>
                </div>
              </div>
              <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-3">
                <div>
                  <dt className="text-[11px] text-slate-400">销售 / 售后负责人</dt>
                  <dd className="mt-1 font-medium text-slate-800">
                    {inspectCustomer.salesOwner} / {inspectCustomer.afterSalesOwner}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-400">最近拜访日期</dt>
                  <dd className="mt-1 font-medium tabular-nums text-slate-800">
                    {inspectCustomer.lastVisitAt}
                  </dd>
                </div>
                <div className="col-span-2 border-t border-[#EDF2F7] pt-2.5">
                  <dt className="text-[11px] text-slate-400">MSP 托管状态</dt>
                  <dd className="mt-1 font-medium text-slate-800">
                    {inspectCustomer.isMspClient
                      ? inspectCustomer.mspTenantCode ? `已上线（${inspectCustomer.mspTenantCode}）` : '已上线'
                      : '未开通'}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
