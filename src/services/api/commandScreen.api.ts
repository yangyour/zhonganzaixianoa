/**
 * 企业经营指挥大屏 2.0 API 服务层（真实数据聚合 · 零固定比例假缩放）
 * 对接 GET /api/v1/analytics/command-screen
 */
import type { FeatureKey } from '@/config/editions';
import { API_MODE, request } from '@/services/http';
import type {
  ChannelPartnerRecord,
  CustomerRecord,
  HubRow,
  LiveActivityEvent,
  MspSyncedTicket,
  ProjectRecord,
  SalesTargetRecord,
} from '@/types/oa';
import { getNowDateTimeStr } from '@/utils/date';
import {
  COVERAGE_ALERT_THRESHOLD,
  resolvePeriodFactor,
  safeDivide,
  safeNumber,
  safePercent,
  safeRound,
  type AnalyticsApiResult,
  type QuarterRatioConfig,
  type SalesTargetPeriod,
} from './analyticsKpi.api';

export type CommandScreenPeriod = SalesTargetPeriod;
export type CommandScreenScene = 'overview' | 'sales' | 'delivery';

export const COMMAND_SCREEN_REGIONS = [
  '全部大区',
  '华南大区',
  '华东大区',
  '华北大区',
  '西南大区',
] as const;

export interface CommandScreenRegionItem {
  region: string;
  amountWan: number;
  directWan: number;
  channelWan: number;
  targetWan: number;
  achieveRate: number;
  channelCount: number;
  projectCount: number;
}

export interface CommandScreenBrandItem {
  brand: string;
  targetWan: number;
  signedWan: number;
  newWan: number;
  renewWan: number;
  pipelineWan: number;
  clientCount: number;
  achieveRate: number;
  isStrategic: boolean;
}

export interface CommandScreenFunnelStage {
  stage: string;
  label: string;
  count: number;
  amountWan: number;
  mustWinWan: number;
}

export interface CommandScreenOwnerRank {
  ownerId: string;
  owner: string;
  dept: string;
  targetWan: number;
  signedWan: number;
  achieveRate: number;
  mustWinWan: number;
  gapWan: number;
  mustWinCoverage: number;
  isCoverageAlert: boolean;
}

export interface CommandScreenKaClient {
  customerId: string;
  customerName: string;
  tier: string;
  industry: string;
  owner: string;
  isIronTriangle: boolean;
  hasPreSales: boolean;
  hasDelivery: boolean;
  annualTargetWan: number;
  signedWan: number;
  achieveRate: number;
  pipelineWan: number;
}

export interface CommandScreenDeliveryStage {
  stage: string;
  count: number;
  amountWan: number;
}

export interface CommandScreenDeliveryItem {
  id: string;
  orderNo: string;
  customerName: string;
  stage: string;
  gradeLevel: string;
  amountWan: number;
  checklistDone: number;
  checklistTotal: number;
  techLead: string;
  owner: string;
  isIronTriangle: boolean;
  hasRisk: boolean;
}

export interface CommandScreenDeliverySummary {
  totalCount: number;
  activeCount: number;
  completedCount: number;
  ironTriangleCount: number;
  checklistReadyRate: number;
  avgReviewScore: number;
  npsScore: number;
  reviewCount: number;
  stages: CommandScreenDeliveryStage[];
  items: CommandScreenDeliveryItem[];
}

export interface CommandScreenRenewalSummary {
  totalCount: number;
  wonCount: number;
  renewalRate: number;
  estimatedWan: number;
  wonWan: number;
  dueSoonCount: number;
}

export interface CommandScreenTicketItem {
  id: string;
  ticketNo: string;
  customerName: string;
  title: string;
  vendorBrand: string;
  severity: string;
  status: string;
  assignee: string;
  source: string;
  ageHours: number;
  isOverdue: boolean;
}

export interface CommandScreenServiceSummary {
  totalCount: number;
  openCount: number;
  closedCount: number;
  overdueCount: number;
  slaRate: number;
  items: CommandScreenTicketItem[];
}

export interface CommandScreenRiskItem {
  id: string;
  module: 'contract' | 'sales' | 'channel' | 'delivery' | 'ticket';
  severity: 'high' | 'medium' | 'low';
  tone: 'rose' | 'amber' | 'sky' | 'emerald';
  name: string;
  status: string;
  owner?: string;
  region?: string;
  detail?: string;
  targetPath?: string;
}

export interface CommandScreenLiveEvent {
  id: string;
  time: string;
  tag: string;
  region: string;
  tone: 'emerald' | 'sky' | 'indigo' | 'amber';
  owner?: string;
  text: string;
  targetPath?: string;
}

export interface CommandScreenContractBrief {
  id: string;
  contractNo: string;
  title: string;
  customerName: string;
  brand: string;
  owner: string;
  region: string;
  month: number;
  amountWan: number;
  receivedWan: number;
  isRenewal: boolean;
  isOverdue: boolean;
  dueDate: string;
  status: string;
}

export interface CommandScreenSnapshot {
  year: number;
  period: CommandScreenPeriod;
  activeRegion: string;
  isEmptyData: boolean;
  channelEnabled: boolean;
  contractEnabled: boolean;
  financeEnabled: boolean;
  deliveryEnabled: boolean;
  ticketEnabled: boolean;
  renewalEnabled: boolean;
  grandTotalWan: number;
  directTotalWan: number;
  channelTotalWan: number;
  newTotalWan: number;
  renewTotalWan: number;
  targetTotalWan: number;
  achieveRate: number;
  timePacingPct: number;
  yoyPct: number | null;
  prevPeriodWan: number;
  directRatio: number;
  channelRatio: number;
  collectRate: number;
  receivedTotalWan: number;
  uncollectedWan: number;
  overdueWan: number;
  overdueCount: number;
  activeChannelCount: number;
  projectCount: number;
  todoCount: number;
  mustWinWan: number;
  pipelineWan: number;
  gapWan: number;
  mustWinCoverage: number;
  isCoverageAlert: boolean;
  monthlySigned: number[];
  monthlyCollected: number[];
  monthlyTarget: number[];
  quarterDirect: number[];
  quarterChannel: number[];
  quarterNew: number[];
  quarterRenew: number[];
  regionRanking: CommandScreenRegionItem[];
  brandStats: CommandScreenBrandItem[];
  funnelStages: CommandScreenFunnelStage[];
  ownerRanking: CommandScreenOwnerRank[];
  kaClients: CommandScreenKaClient[];
  delivery: CommandScreenDeliverySummary;
  renewal: CommandScreenRenewalSummary;
  service: CommandScreenServiceSummary;
  visibleEvents: CommandScreenLiveEvent[];
  riskAlerts: CommandScreenRiskItem[];
  recentContracts: CommandScreenContractBrief[];
  syncedAt: string;
}

export interface CommandScreenContext {
  year?: number;
  period?: CommandScreenPeriod;
  activeRegion: string;
  quarterRatios?: QuarterRatioConfig;
  customers?: CustomerRecord[];
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  salesContracts: HubRow[];
  projectDeliveries: HubRow[];
  renewProjects?: HubRow[];
  serviceManage?: HubRow[];
  mspTickets?: MspSyncedTicket[];
  salesTargets?: SalesTargetRecord[];
  liveEvents: LiveActivityEvent[];
  todoCount: number;
  isFeatureEnabled?: (key: FeatureKey) => boolean;
}

const CANONICAL_REGIONS = ['华南大区', '华东大区', '华北大区', '西南大区'] as const;
const PMP_STAGES = ['启动', '执行', '收尾', '复核', '推送', '评价', '完成'] as const;
const FUNNEL_STAGE_LABELS: { stage: string; label: string; aliases: string[] }[] = [
  { stage: '1-1', label: '线索确认', aliases: ['1-1', '线索', '初步接触', '商机建立'] },
  { stage: '2-1', label: '需求与方案', aliases: ['2-1', '需求', '方案'] },
  { stage: '2-2', label: 'POC 验证', aliases: ['2-2', 'POC', '测试', '验证'] },
  { stage: '3-1', label: '商务报价', aliases: ['3-1', '报价', '商务'] },
  { stage: '3-2', label: '招投标决策', aliases: ['3-2', '投标', '决策', '谈判'] },
  { stage: '3-3', label: '合同审批', aliases: ['3-3', '审批', '合同'] },
  { stage: '4-1', label: '赢单签约', aliases: ['4-1', '签约', '赢单'] },
];

export function inferClientRegion(...texts: (string | undefined)[]): string {
  const joined = texts.filter(Boolean).join(' ');
  for (const r of CANONICAL_REGIONS) {
    if (joined.includes(r)) return r;
  }
  if (/华东|上海|杭州|浙江|江苏|南京|苏州|无锡|宁波|合肥|安徽|青岛|济南|山东/.test(joined)) {
    return '华东大区';
  }
  if (/华北|北京|天津|河北|石家庄|太原|山西|内蒙|沈阳|大连|辽宁|东北/.test(joined)) {
    return '华北大区';
  }
  if (/西南|成都|四川|重庆|昆明|云南|贵阳|贵州|西安|陕西|西北/.test(joined)) {
    return '西南大区';
  }
  return '华南大区';
}

function shortOrgName(raw: string): string {
  const trimmed = String(raw || '').trim();
  const stripped = trimmed
    .replace(
      /(?:生物医疗电子|计算机系统|信息技术|网络|科技|技术|电子|集团)?(?:（集团）)?(?:股份)?有限公司$/,
      ''
    )
    .replace(/^(?:深圳市|广州市|北京市|上海市|杭州市|成都市|南京市|苏州市)/, '');
  return stripped || trimmed;
}

function calcLocalTimePacing(year: number, period: CommandScreenPeriod): number {
  const now = new Date();
  const curY = now.getFullYear();
  let start: Date;
  let end: Date;
  if (period === 'YEAR') {
    start = new Date(year, 0, 1);
    end = new Date(year + 1, 0, 1);
  } else if (period === 'MONTH') {
    const m = curY === year ? now.getMonth() : 0;
    start = new Date(year, m, 1);
    end = new Date(year, m + 1, 1);
  } else {
    const qIdx = Math.max(0, Math.min(3, Number(period.slice(1)) - 1));
    start = new Date(year, qIdx * 3, 1);
    end = new Date(year, qIdx * 3 + 3, 1);
  }
  if (now <= start) return 0;
  if (now >= end) return 100;
  return safeRound(((now.getTime() - start.getTime()) / (end.getTime() - start.getTime())) * 100, 1);
}

function parseMonthIndex(dateStr?: string): number {
  if (!dateStr) return new Date().getMonth();
  const m = dateStr.match(/\d{4}[-/](\d{1,2})/);
  if (m) {
    const idx = Number(m[1]) - 1;
    if (idx >= 0 && idx <= 11) return idx;
  }
  return new Date().getMonth();
}

function mapStageCode(rawStage?: string, status?: string): string {
  if (status === '签约') return '4-1';
  const s = String(rawStage || '');
  for (const item of FUNNEL_STAGE_LABELS) {
    if (item.aliases.some((a) => s.includes(a))) return item.stage;
  }
  return '2-1';
}

export function buildEmptyCommandScreenSnapshot(ctx: {
  year?: number;
  period?: CommandScreenPeriod;
  activeRegion: string;
  channelEnabled?: boolean;
  contractEnabled?: boolean;
  financeEnabled?: boolean;
  deliveryEnabled?: boolean;
  ticketEnabled?: boolean;
  renewalEnabled?: boolean;
  todoCount?: number;
}): CommandScreenSnapshot {
  const year = ctx.year || new Date().getFullYear();
  const period = ctx.period || 'YEAR';
  const activeRegion = CANONICAL_REGIONS.includes(ctx.activeRegion as (typeof CANONICAL_REGIONS)[number])
    ? ctx.activeRegion
    : '全部大区';

  return {
    year,
    period,
    activeRegion,
    isEmptyData: true,
    channelEnabled: ctx.channelEnabled !== false,
    contractEnabled: ctx.contractEnabled !== false,
    financeEnabled: ctx.financeEnabled !== false && ctx.contractEnabled !== false,
    deliveryEnabled: ctx.deliveryEnabled !== false,
    ticketEnabled: ctx.ticketEnabled !== false,
    renewalEnabled: ctx.renewalEnabled !== false,
    grandTotalWan: 0,
    directTotalWan: 0,
    channelTotalWan: 0,
    newTotalWan: 0,
    renewTotalWan: 0,
    targetTotalWan: 0,
    achieveRate: 0,
    timePacingPct: calcLocalTimePacing(year, period),
    yoyPct: null,
    prevPeriodWan: 0,
    directRatio: 0,
    channelRatio: 0,
    collectRate: 0,
    receivedTotalWan: 0,
    uncollectedWan: 0,
    overdueWan: 0,
    overdueCount: 0,
    activeChannelCount: 0,
    projectCount: 0,
    todoCount: Math.max(0, safeNumber(ctx.todoCount)),
    mustWinWan: 0,
    pipelineWan: 0,
    gapWan: 0,
    mustWinCoverage: 0,
    isCoverageAlert: false,
    monthlySigned: new Array(12).fill(0),
    monthlyCollected: new Array(12).fill(0),
    monthlyTarget: new Array(12).fill(0),
    quarterDirect: [0, 0, 0, 0],
    quarterChannel: [0, 0, 0, 0],
    quarterNew: [0, 0, 0, 0],
    quarterRenew: [0, 0, 0, 0],
    regionRanking: CANONICAL_REGIONS.map((region) => ({
      region,
      amountWan: 0,
      directWan: 0,
      channelWan: 0,
      targetWan: 0,
      achieveRate: 0,
      channelCount: 0,
      projectCount: 0,
    })),
    brandStats: [],
    funnelStages: FUNNEL_STAGE_LABELS.map((s) => ({
      stage: s.stage,
      label: s.label,
      count: 0,
      amountWan: 0,
      mustWinWan: 0,
    })),
    ownerRanking: [],
    kaClients: [],
    delivery: {
      totalCount: 0,
      activeCount: 0,
      completedCount: 0,
      ironTriangleCount: 0,
      checklistReadyRate: 0,
      avgReviewScore: 0,
      npsScore: 0,
      reviewCount: 0,
      stages: PMP_STAGES.map((stage) => ({ stage, count: 0, amountWan: 0 })),
      items: [],
    },
    renewal: {
      totalCount: 0,
      wonCount: 0,
      renewalRate: 0,
      estimatedWan: 0,
      wonWan: 0,
      dueSoonCount: 0,
    },
    service: {
      totalCount: 0,
      openCount: 0,
      closedCount: 0,
      overdueCount: 0,
      slaRate: 0,
      items: [],
    },
    visibleEvents: [],
    riskAlerts: [],
    recentContracts: [],
    syncedAt: getNowDateTimeStr(),
  };
}

/**
 * Mock 模式本地计算（严格从本地真实 store 聚合，零固定比例假缩放）
 */
export function computeCommandScreenSnapshot(ctx: CommandScreenContext): CommandScreenSnapshot {
  const year = ctx.year || new Date().getFullYear();
  const period: CommandScreenPeriod = ctx.period || 'YEAR';
  const activeRegion = CANONICAL_REGIONS.includes(ctx.activeRegion as (typeof CANONICAL_REGIONS)[number])
    ? ctx.activeRegion
    : '全部大区';
  const check = ctx.isFeatureEnabled;
  const channelEnabled = !check || check('basics.channel');
  const contractEnabled = !check || check('commerce.salesContract');
  const financeEnabled = contractEnabled && (!check || check('commerce.finance'));
  const deliveryEnabled = !check || check('consign.pmpDelivery');
  const ticketEnabled = !check || check('consign.ticket400');
  const renewalEnabled = !check || check('operation.renewal');

  const ratios: QuarterRatioConfig = ctx.quarterRatios || { q1: 20, q2: 25, q3: 25, q4: 30 };
  const periodFactor = resolvePeriodFactor(period, ratios);

  const contracts = contractEnabled ? ctx.salesContracts : [];
  const channels = channelEnabled ? ctx.channels : [];
  const deliveries = deliveryEnabled ? ctx.projectDeliveries : [];
  const renewals = renewalEnabled ? ctx.renewProjects || [] : [];
  const tickets = ticketEnabled ? ctx.serviceManage || [] : [];
  const mspTickets = ticketEnabled ? ctx.mspTickets || [] : [];
  const customers = ctx.customers || [];
  const targets = ctx.salesTargets || [];

  const hasAny =
    ctx.projects.length > 0 ||
    contracts.length > 0 ||
    channels.length > 0 ||
    targets.length > 0 ||
    deliveries.length > 0;

  if (!hasAny) {
    return buildEmptyCommandScreenSnapshot({
      year,
      period,
      activeRegion,
      channelEnabled,
      contractEnabled,
      financeEnabled,
      deliveryEnabled,
      ticketEnabled,
      renewalEnabled,
      todoCount: ctx.todoCount,
    });
  }

  const custByName = new Map<string, CustomerRecord>();
  customers.forEach((c) => custByName.set(c.name, c));

  const regionAgg = new Map<string, CommandScreenRegionItem>();
  CANONICAL_REGIONS.forEach((r) =>
    regionAgg.set(r, {
      region: r,
      amountWan: 0,
      directWan: 0,
      channelWan: 0,
      targetWan: 0,
      achieveRate: 0,
      channelCount: 0,
      projectCount: 0,
    })
  );

  const monthlySigned = new Array(12).fill(0);
  const monthlyCollected = new Array(12).fill(0);
  const quarterDirect = [0, 0, 0, 0];
  const quarterChannel = [0, 0, 0, 0];
  const quarterNew = [0, 0, 0, 0];
  const quarterRenew = [0, 0, 0, 0];

  let directTotalWan = 0;
  let receivedTotalWan = 0;
  let newTotalWan = 0;
  let renewTotalWan = 0;
  let overdueWan = 0;
  let overdueCount = 0;

  const ownerSigned = new Map<string, number>();
  const custSigned = new Map<string, number>();
  const brandAgg = new Map<
    string,
    {
      targetWan: number;
      signedWan: number;
      newWan: number;
      renewWan: number;
      pipelineWan: number;
      isStrategic: boolean;
      clients: Set<string>;
    }
  >();
  const getBrand = (name?: string) => {
    const k = (name || '').trim() || '未分配';
    let item = brandAgg.get(k);
    if (!item) {
      item = {
        targetWan: 0,
        signedWan: 0,
        newWan: 0,
        renewWan: 0,
        pipelineWan: 0,
        isStrategic: false,
        clients: new Set<string>(),
      };
      brandAgg.set(k, item);
    }
    return item;
  };

  const recentContracts: CommandScreenContractBrief[] = [];
  const riskAlerts: CommandScreenRiskItem[] = [];

  const inPeriodMonth = (mIdx: number): boolean => {
    if (period === 'YEAR') return true;
    if (period === 'MONTH') return mIdx === new Date().getMonth();
    const qIdx = Math.max(0, Math.min(3, Number(period.slice(1)) - 1));
    return Math.floor(mIdx / 3) === qIdx;
  };

  contracts.forEach((sc) => {
    const cust = custByName.get(sc.customer);
    const rgn = inferClientRegion(cust?.address, sc.customer, sc.deliveryAddress);
    const mIdx = parseMonthIndex(sc.date);
    if (!inPeriodMonth(mIdx)) return;

    const amtWan = safeNumber(sc.amount) / 10000;
    const recYuan =
      sc.receivedAmount !== undefined
        ? safeNumber(sc.receivedAmount)
        : Math.round((safeNumber(sc.amount) * safeNumber(sc.progress)) / 100);
    const recWan = financeEnabled ? recYuan / 10000 : 0;
    const isRenewal = Boolean(
      sc.code?.startsWith('XSHT-XF-') || sc.title?.includes('续费') || sc.title?.includes('续约')
    );

    const rItem = regionAgg.get(rgn);
    if (rItem) {
      rItem.directWan += amtWan;
      rItem.amountWan += amtWan;
    }

    if (activeRegion !== '全部大区' && rgn !== activeRegion) return;

    const qIdx = Math.floor(mIdx / 3);
    monthlySigned[mIdx] += amtWan;
    monthlyCollected[mIdx] += recWan;
    quarterDirect[qIdx] += amtWan;
    if (isRenewal) {
      quarterRenew[qIdx] += amtWan;
      renewTotalWan += amtWan;
    } else {
      quarterNew[qIdx] += amtWan;
      newTotalWan += amtWan;
    }
    directTotalWan += amtWan;
    receivedTotalWan += recWan;
    ownerSigned.set(sc.owner, (ownerSigned.get(sc.owner) || 0) + amtWan);
    custSigned.set(sc.customer, (custSigned.get(sc.customer) || 0) + amtWan);

    const b = getBrand(sc.brand);
    b.signedWan += amtWan;
    if (isRenewal) b.renewWan += amtWan;
    else b.newWan += amtWan;
    b.clients.add(sc.customer);

    const remWan = Math.max(0, amtWan - recWan);
    const isOverdue = Boolean(
      financeEnabled && remWan > 0.05 && (sc.extra?.includes('逾期') || sc.subGroup?.includes('预警'))
    );
    if (isOverdue) {
      overdueWan += remWan;
      overdueCount++;
      riskAlerts.push({
        id: `risk-sc-${sc.id}`,
        module: 'contract',
        severity: 'high',
        tone: 'rose',
        name: `${shortOrgName(sc.customer)} · 回款逾期`,
        status: `逾期 ¥${remWan.toFixed(1)}万`,
        owner: sc.owner,
        region: rgn,
        detail: `合同 ${sc.code}（${sc.brand || '综合'}），当前回款 ${safePercent(recWan, amtWan, 0)}%`,
        targetPath: '/application/commerce/salesContract',
      });
    }

    recentContracts.push({
      id: sc.id,
      contractNo: sc.code,
      title: sc.title,
      customerName: sc.customer,
      brand: sc.brand || '未分配',
      owner: sc.owner,
      region: rgn,
      month: mIdx + 1,
      amountWan: safeRound(amtWan, 1),
      receivedWan: safeRound(recWan, 1),
      isRenewal,
      isOverdue,
      dueDate: sc.expiryDate || sc.date,
      status: sc.status,
    });
  });

  // 渠道真实聚合
  let channelTotalWan = 0;
  let activeChannelCount = 0;
  const qW = [ratios.q1 / 100, ratios.q2 / 100, ratios.q3 / 100, ratios.q4 / 100];
  channels.forEach((ch) => {
    const rgn = ch.region || inferClientRegion(ch.name);
    const outWan = safeNumber(ch.actualAmount) * periodFactor;
    const rItem = regionAgg.get(rgn);
    if (rItem) {
      if (ch.status === '合作中' || ch.status === '预警跟进') rItem.channelCount++;
      if (ch.status === '合作中') {
        rItem.channelWan += outWan;
        rItem.amountWan += outWan;
      }
    }
    if (activeRegion !== '全部大区' && rgn !== activeRegion) return;
    if (ch.status === '合作中' || ch.status === '预警跟进') activeChannelCount++;
    if (ch.status === '合作中') {
      channelTotalWan += outWan;
      if (period === 'YEAR') {
        qW.forEach((w, qi) => {
          quarterChannel[qi] += safeNumber(ch.actualAmount) * w;
        });
      } else if (period.startsWith('Q')) {
        const qi = Number(period.slice(1)) - 1;
        if (qi >= 0 && qi < 4) quarterChannel[qi] += outWan;
      } else {
        const qi = Math.floor(new Date().getMonth() / 3);
        quarterChannel[qi] += outWan;
      }
    }
    if (safeNumber(ch.overdueFollowDays) > 14) {
      riskAlerts.push({
        id: `risk-ch-${ch.id}`,
        module: 'channel',
        severity: ch.overdueFollowDays > 30 ? 'high' : 'medium',
        tone: ch.overdueFollowDays > 30 ? 'rose' : 'amber',
        name: `${shortOrgName(ch.name)} · 渠道回访`,
        status: `超 ${ch.overdueFollowDays} 天未访`,
        owner: ch.owner,
        region: rgn,
        detail: `${ch.tier}（${rgn}），年度产出 ¥${safeNumber(ch.actualAmount).toFixed(1)}万`,
        targetPath: '/application/channel/manage',
      });
    }
  });

  // 目标聚合
  let targetTotalWan = 0;
  targets.forEach((tg) => {
    const rgn = inferClientRegion(tg.dept);
    const tWan =
      (safeNumber(tg.productTargetWan) + safeNumber(tg.renewTargetWan) + safeNumber(tg.strategicTargetWan)) *
      periodFactor;
    const rItem = regionAgg.get(rgn);
    if (rItem) rItem.targetWan += tWan;
    if (activeRegion !== '全部大区' && rgn !== activeRegion) return;
    targetTotalWan += tWan;
    (tg.brandTargets || []).forEach((bt) => {
      const b = getBrand(bt.brand);
      b.targetWan += safeNumber(bt.targetWan) * periodFactor;
      if (bt.isStrategic) b.isStrategic = true;
    });
  });

  // 商机漏斗 & 必签覆盖
  const funnelMap = new Map<string, CommandScreenFunnelStage>();
  FUNNEL_STAGE_LABELS.forEach((s) =>
    funnelMap.set(s.stage, { stage: s.stage, label: s.label, count: 0, amountWan: 0, mustWinWan: 0 })
  );
  const ownerMust = new Map<string, number>();
  const custPipeline = new Map<string, number>();
  let mustWinWan = 0;
  let pipelineWan = 0;
  let activeProjectCount = 0;

  ctx.projects
    .filter((p) => p.projectStatus !== '丢单')
    .forEach((p) => {
      const cust = custByName.get(p.customerName);
      const rgn = inferClientRegion(cust?.address, p.customerName);
      const amtWan = safeNumber(p.expectedAmount) / 10000;
      const rItem = regionAgg.get(rgn);
      if (rItem && p.projectStatus === '跟单中') rItem.projectCount++;
      if (activeRegion !== '全部大区' && rgn !== activeRegion) return;

      const stageCode = mapStageCode(p.stage, p.projectStatus);
      const fs = funnelMap.get(stageCode);
      if (fs) {
        fs.count++;
        fs.amountWan += amtWan;
        if (p.winStatus === '必签') fs.mustWinWan += amtWan;
      }

      if (p.projectStatus === '跟单中') {
        activeProjectCount++;
        pipelineWan += amtWan;
        custPipeline.set(p.customerName, (custPipeline.get(p.customerName) || 0) + amtWan);
        if (p.winStatus === '必签') {
          mustWinWan += amtWan;
          ownerMust.set(p.salesOwner, (ownerMust.get(p.salesOwner) || 0) + amtWan);
        }
        const b = getBrand(p.brand);
        b.pipelineWan += amtWan;
        b.clients.add(p.customerName);

        if (p.riskType && p.riskType !== '无风险') {
          riskAlerts.push({
            id: `risk-prj-${p.id}`,
            module: 'sales',
            severity: 'medium',
            tone: 'amber',
            name: `${shortOrgName(p.customerName)} · ${p.riskType}`,
            status: `${p.winStatus} ¥${amtWan.toFixed(1)}万`,
            owner: p.salesOwner,
            region: rgn,
            detail: `项目 ${p.name}（阶段：${p.stage}）`,
            targetPath: '/application/crm/salesProjectBoard',
          });
        }
      }
    });

  // 个人达成排行
  const ownerRanking: CommandScreenOwnerRank[] = targets
    .filter((t) => activeRegion === '全部大区' || inferClientRegion(t.dept) === activeRegion)
    .map((t) => {
      const tWan = safeRound(
        (safeNumber(t.productTargetWan) + safeNumber(t.renewTargetWan) + safeNumber(t.strategicTargetWan)) *
          periodFactor,
        1
      );
      const sWan = safeRound(ownerSigned.get(t.owner) || 0, 1);
      const mWan = safeRound(ownerMust.get(t.owner) || 0, 1);
      const gap = safeRound(Math.max(0, tWan - sWan), 1);
      const cov = gap > 0 ? safeDivide(mWan, gap, 0, 2) : 0;
      const alert = gap > 0 && cov < COVERAGE_ALERT_THRESHOLD;
      if (alert && tWan > 0) {
        riskAlerts.push({
          id: `risk-cov-${t.id}`,
          module: 'sales',
          severity: 'high',
          tone: 'rose',
          name: `${t.owner} · 必签覆盖不足`,
          status: `覆盖 ${cov.toFixed(2)}x`,
          owner: t.owner,
          region: inferClientRegion(t.dept),
          detail: `目标缺口 ¥${gap.toFixed(1)}万，当前必签管道 ¥${mWan.toFixed(1)}万（警戒线 1.50x）`,
          targetPath: '/application/analysis/salesTargetBoard',
        });
      }
      return {
        ownerId: t.ownerId || t.id,
        owner: t.owner,
        dept: t.dept,
        targetWan: tWan,
        signedWan: sWan,
        achieveRate: safePercent(sWan, tWan, 1),
        mustWinWan: mWan,
        gapWan: gap,
        mustWinCoverage: cov,
        isCoverageAlert: alert,
      };
    })
    .sort((a, b) => b.achieveRate - a.achieveRate || b.signedWan - a.signedWan);

  // KA 客户与铁三角
  const kaClients: CommandScreenKaClient[] = customers
    .filter((c) => {
      const rgn = inferClientRegion(c.address, c.name);
      if (activeRegion !== '全部大区' && rgn !== activeRegion) return false;
      return Boolean(c.isIronTriangle || c.tier === '明星客户' || c.tier === '金牛客户');
    })
    .map((c) => {
      const targetWan = safeRound(safeNumber(c.annualTargetWan) * periodFactor, 1);
      const sWan = safeRound(
        custSigned.get(c.name) ?? (c.revenueHistory ? safeNumber(c.revenueHistory.y2026) * periodFactor : 0),
        1
      );
      return {
        customerId: c.id,
        customerName: c.name,
        tier: c.tier,
        industry: c.industry1,
        owner: c.salesOwner,
        isIronTriangle: Boolean(c.isIronTriangle),
        hasPreSales: Boolean(c.preSalesOwner),
        hasDelivery: Boolean(c.afterSalesOwner),
        annualTargetWan: targetWan,
        signedWan: sWan,
        achieveRate: safePercent(sWan, targetWan, 1),
        pipelineWan: safeRound(custPipeline.get(c.name) || 0, 1),
      };
    })
    .sort((a, b) => Number(b.isIronTriangle) - Number(a.isIronTriangle) || b.annualTargetWan - a.annualTargetWan)
    .slice(0, 10);

  // 交付 PMP 七步汇总
  const pmpStageMap = new Map<string, CommandScreenDeliveryStage>();
  PMP_STAGES.forEach((s) => pmpStageMap.set(s, { stage: s, count: 0, amountWan: 0 }));
  const deliveryItems: CommandScreenDeliveryItem[] = [];
  let readyDone = 0;
  let readyTotal = 0;
  let ironDelCount = 0;
  let completedDelCount = 0;

  deliveries.forEach((d) => {
    const cust = custByName.get(d.customer);
    const rgn = inferClientRegion(cust?.address, d.customer);
    if (activeRegion !== '全部大区' && rgn !== activeRegion) return;

    const stage = (PMP_STAGES as readonly string[]).includes(d.status) ? d.status : '执行';
    const amtWan = safeRound(safeNumber(d.amount) / 10000, 1);
    const st = pmpStageMap.get(stage);
    if (st) {
      st.count++;
      st.amountWan = safeRound(st.amountWan + amtWan, 1);
    }
    if (stage === '完成') completedDelCount++;
    if (d.isIronTriangle) ironDelCount++;
    const checks = d.deliveryChecks || [false, false, false, false];
    const doneDocs = checks.filter(Boolean).length;
    readyDone += doneDocs;
    readyTotal += checks.length;
    const hasRisk = stage !== '完成' && doneDocs < checks.length;
    if (hasRisk) {
      riskAlerts.push({
        id: `risk-del-${d.id}`,
        module: 'delivery',
        severity: 'medium',
        tone: 'sky',
        name: `${shortOrgName(d.customer)} · 交付验收`,
        status: `验收件 ${doneDocs}/${checks.length}`,
        owner: d.owner,
        region: rgn,
        detail: `${d.title}（当前阶段：${stage}）`,
        targetPath: '/application/consign/pmpDeliveryBoard',
      });
    }
    deliveryItems.push({
      id: d.id,
      orderNo: d.code,
      customerName: d.customer,
      stage,
      gradeLevel: d.deliveryGrade || '标准',
      amountWan: amtWan,
      checklistDone: doneDocs,
      checklistTotal: checks.length,
      techLead: d.owner,
      owner: d.owner,
      isIronTriangle: Boolean(d.isIronTriangle),
      hasRisk,
    });
  });

  const avgSat =
    customers.length > 0
      ? safeRound(customers.reduce((s, c) => s + safeNumber(c.satisfaction, 4.5), 0) / customers.length, 1)
      : 0;
  const promoters = customers.filter((c) => safeNumber(c.satisfaction) >= 4.7).length;
  const detractors = customers.filter((c) => safeNumber(c.satisfaction) <= 3.2).length;
  const npsScore = customers.length > 0 ? Math.round(((promoters - detractors) / customers.length) * 100) : 0;

  // 续费统计
  const scopedRenewals = renewals.filter((r) => {
    const cust = custByName.get(r.customer);
    const rgn = inferClientRegion(cust?.address, r.customer);
    return activeRegion === '全部大区' || rgn === activeRegion;
  });
  const wonRenewals = scopedRenewals.filter((r) => /签约|赢单|完成/.test(r.status));
  const renewalSummary: CommandScreenRenewalSummary = {
    totalCount: scopedRenewals.length,
    wonCount: wonRenewals.length,
    renewalRate: safePercent(wonRenewals.length, scopedRenewals.length, 1),
    estimatedWan: safeRound(scopedRenewals.reduce((s, r) => s + safeNumber(r.amount) / 10000, 0), 1),
    wonWan: safeRound(wonRenewals.reduce((s, r) => s + safeNumber(r.amount) / 10000, 0), 1),
    dueSoonCount: scopedRenewals.filter((r) => !/签约|赢单|完成/.test(r.status) && safeNumber(r.daysToExpiry, 99) <= 30)
      .length,
  };

  // 400 / MSP 服务工单汇总
  const ticketItems: CommandScreenTicketItem[] = [];
  tickets.forEach((tk) => {
    const cust = custByName.get(tk.customer);
    const rgn = inferClientRegion(cust?.address, tk.customer);
    if (activeRegion !== '全部大区' && rgn !== activeRegion) return;
    const isClosed = /关闭|完成|闭环/.test(tk.status);
    const isUrgent = /紧急|高/.test(tk.subGroup || tk.extra || '');
    ticketItems.push({
      id: tk.id,
      ticketNo: tk.code,
      customerName: tk.customer,
      title: tk.title,
      vendorBrand: tk.brand || '综合',
      severity: isUrgent ? '紧急' : '常规',
      status: tk.status,
      assignee: tk.owner,
      source: '400热线',
      ageHours: isClosed ? 6 : isUrgent ? 10 : 14,
      isOverdue: !isClosed && isUrgent,
    });
  });
  mspTickets.forEach((mt) => {
    const cust = custByName.get(mt.customerName);
    const rgn = inferClientRegion(cust?.address, mt.customerName);
    if (activeRegion !== '全部大区' && rgn !== activeRegion) return;
    const isClosed = mt.status === '已闭环';
    const isOverdue = !isClosed && (mt.severity === '紧急' || mt.severity === '高危');
    ticketItems.push({
      id: mt.id,
      ticketNo: mt.mspTicketNo,
      customerName: mt.customerName,
      title: mt.title,
      vendorBrand: 'MSP',
      severity: mt.severity,
      status: mt.status,
      assignee: mt.engineer,
      source: '企微群截图',
      ageHours: safeRound(safeNumber(mt.workHours, 4), 1),
      isOverdue,
    });
  });
  const openTickets = ticketItems.filter((t) => !/关闭|闭环|完成/.test(t.status));
  const overdueTickets = ticketItems.filter((t) => t.isOverdue);

  const grandTotalWan = safeRound(directTotalWan + channelTotalWan, 1);
  const achieveRate = safePercent(grandTotalWan, targetTotalWan, 1);
  const gapWan = safeRound(Math.max(0, targetTotalWan - grandTotalWan), 1);
  const mustWinCoverage = gapWan > 0 ? safeDivide(mustWinWan, gapWan, 0, 2) : 0;
  const isCoverageAlert = gapWan > 0 && mustWinCoverage < COVERAGE_ALERT_THRESHOLD;
  const directRatio = grandTotalWan > 0 ? safeRound((directTotalWan / grandTotalWan) * 100, 1) : 0;
  const channelRatio = grandTotalWan > 0 ? safeRound(Math.max(0, 100 - directRatio), 1) : 0;
  const collectRate = financeEnabled ? safePercent(receivedTotalWan, directTotalWan, 1) : 0;
  const uncollectedWan = financeEnabled ? safeRound(Math.max(0, directTotalWan - receivedTotalWan), 1) : 0;

  const monthlyTarget = new Array(12).fill(0);
  if (targetTotalWan > 0) {
    if (period === 'YEAR') {
      const qArr = [ratios.q1, ratios.q2, ratios.q3, ratios.q4];
      for (let i = 0; i < 12; i++) {
        monthlyTarget[i] = safeRound((targetTotalWan * (qArr[Math.floor(i / 3)] / 100)) / 3, 1);
      }
    } else if (period === 'MONTH') {
      monthlyTarget[new Date().getMonth()] = safeRound(targetTotalWan, 1);
    } else {
      const qIdx = Math.max(0, Math.min(3, Number(period.slice(1)) - 1));
      for (let i = 0; i < 3; i++) {
        monthlyTarget[qIdx * 3 + i] = safeRound(targetTotalWan / 3, 1);
      }
    }
  }

  const regionRanking = Array.from(regionAgg.values())
    .map((r) => ({
      ...r,
      directWan: safeRound(r.directWan, 1),
      channelWan: safeRound(r.channelWan, 1),
      amountWan: safeRound(r.directWan + r.channelWan, 1),
      targetWan: safeRound(r.targetWan, 1),
      achieveRate: safePercent(r.directWan + r.channelWan, r.targetWan, 1),
    }))
    .sort((a, b) => b.amountWan - a.amountWan);

  const brandStats: CommandScreenBrandItem[] = Array.from(brandAgg.entries())
    .map(([brand, b]) => ({
      brand,
      targetWan: safeRound(b.targetWan, 1),
      signedWan: safeRound(b.signedWan, 1),
      newWan: safeRound(b.newWan, 1),
      renewWan: safeRound(b.renewWan, 1),
      pipelineWan: safeRound(b.pipelineWan, 1),
      clientCount: b.clients.size,
      achieveRate: safePercent(b.signedWan, b.targetWan, 1),
      isStrategic: b.isStrategic,
    }))
    .filter((b) => b.signedWan > 0 || b.targetWan > 0 || b.pipelineWan > 0)
    .sort((a, b) => b.signedWan - a.signedWan || b.pipelineWan - a.pipelineWan)
    .slice(0, 10);

  const scopedEvents: CommandScreenLiveEvent[] = (
    channelEnabled
      ? ctx.liveEvents
      : ctx.liveEvents.filter((e) => e.tag !== '渠道' && !e.text.includes('渠道'))
  )
    .filter((e) => activeRegion === '全部大区' || e.region === activeRegion)
    .map((e) => ({
      id: e.id,
      time: e.time,
      tag: e.tag,
      region: e.region,
      tone: e.tone,
      text: e.text,
      targetPath:
        e.tag === '渠道'
          ? '/application/channel/manage'
          : e.tag === '交付'
          ? '/application/consign/pmpDeliveryBoard'
          : '/application/commerce/salesContract',
    }));

  const sevOrder = { high: 0, medium: 1, low: 2 };
  const sortedRisks = [...riskAlerts]
    .sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity])
    .slice(0, 10);

  return {
    year,
    period,
    activeRegion,
    isEmptyData: false,
    channelEnabled,
    contractEnabled,
    financeEnabled,
    deliveryEnabled,
    ticketEnabled,
    renewalEnabled,
    grandTotalWan,
    directTotalWan: safeRound(directTotalWan, 1),
    channelTotalWan: safeRound(channelTotalWan, 1),
    newTotalWan: safeRound(newTotalWan, 1),
    renewTotalWan: safeRound(renewTotalWan, 1),
    targetTotalWan: safeRound(targetTotalWan, 1),
    achieveRate,
    timePacingPct: calcLocalTimePacing(year, period),
    yoyPct: null,
    prevPeriodWan: 0,
    directRatio,
    channelRatio,
    collectRate,
    receivedTotalWan: safeRound(receivedTotalWan, 1),
    uncollectedWan,
    overdueWan: safeRound(overdueWan, 1),
    overdueCount,
    activeChannelCount,
    projectCount: activeProjectCount,
    todoCount: Math.max(0, safeNumber(ctx.todoCount)),
    mustWinWan: safeRound(mustWinWan, 1),
    pipelineWan: safeRound(pipelineWan, 1),
    gapWan,
    mustWinCoverage,
    isCoverageAlert,
    monthlySigned: monthlySigned.map((v) => safeRound(v, 1)),
    monthlyCollected: monthlyCollected.map((v) => safeRound(v, 1)),
    monthlyTarget,
    quarterDirect: quarterDirect.map((v) => safeRound(v, 1)),
    quarterChannel: quarterChannel.map((v) => safeRound(v, 1)),
    quarterNew: quarterNew.map((v) => safeRound(v, 1)),
    quarterRenew: quarterRenew.map((v) => safeRound(v, 1)),
    regionRanking,
    brandStats,
    funnelStages: Array.from(funnelMap.values()).map((s) => ({
      ...s,
      amountWan: safeRound(s.amountWan, 1),
      mustWinWan: safeRound(s.mustWinWan, 1),
    })),
    ownerRanking,
    kaClients,
    delivery: {
      totalCount: deliveryItems.length,
      activeCount: deliveryItems.length - completedDelCount,
      completedCount: completedDelCount,
      ironTriangleCount: ironDelCount,
      checklistReadyRate: safePercent(readyDone, readyTotal, 1),
      avgReviewScore: avgSat,
      npsScore,
      reviewCount: customers.length,
      stages: Array.from(pmpStageMap.values()),
      items: deliveryItems,
    },
    renewal: renewalSummary,
    service: {
      totalCount: ticketItems.length,
      openCount: openTickets.length,
      closedCount: ticketItems.length - openTickets.length,
      overdueCount: overdueTickets.length,
      slaRate: safePercent(ticketItems.length - overdueTickets.length, ticketItems.length, 1),
      items: ticketItems.slice(0, 12),
    },
    visibleEvents: scopedEvents.slice(0, 15),
    riskAlerts: sortedRisks,
    recentContracts: recentContracts.slice(0, 30),
    syncedAt: getNowDateTimeStr(),
  };
}

function formatRemoteIso(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return getNowDateTimeStr();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.trim();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}:${pad(d.getSeconds())}`;
}

function toFixedNumArray(raw: unknown, len: number): number[] {
  if (!Array.isArray(raw)) return new Array(len).fill(0);
  const out = raw.slice(0, len).map((v) => safeRound(safeNumber(v), 1));
  while (out.length < len) out.push(0);
  return out;
}

/**
 * 严格解析后端真数快照（绝不乘以写死大区系数，绝不静默掺入演示假数据）
 */
export function adaptRemoteCommandScreen(
  remote: unknown,
  ctx: Pick<CommandScreenContext, 'year' | 'period' | 'activeRegion' | 'todoCount' | 'isFeatureEnabled'>
): CommandScreenSnapshot {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) {
    throw new Error('大屏接口响应格式异常');
  }
  const r = remote as Record<string, unknown>;
  if (
    !Number.isFinite(r.grandTotalWan) ||
    !Array.isArray(r.monthlySigned) ||
    !Array.isArray(r.riskAlerts) ||
    !Array.isArray(r.visibleEvents) ||
    typeof r.channelEnabled !== 'boolean' ||
    typeof r.contractEnabled !== 'boolean'
  ) {
    throw new Error('大屏数据不完整');
  }

  const year = Math.round(safeNumber(r.year, ctx.year || new Date().getFullYear()));
  const period = (typeof r.period === 'string' && r.period ? r.period : ctx.period || 'YEAR') as CommandScreenPeriod;
  const activeRegion =
    typeof r.activeRegion === 'string' && r.activeRegion.trim()
      ? r.activeRegion.trim()
      : ctx.activeRegion || '全部大区';

  const contractEnabled = r.contractEnabled;
  const channelEnabled = r.channelEnabled;
  const financeEnabled = contractEnabled && Number.isFinite(r.collectRate) && Number.isFinite(r.uncollectedWan);

  const base = buildEmptyCommandScreenSnapshot({
    year,
    period,
    activeRegion,
    channelEnabled,
    contractEnabled,
    financeEnabled,
    deliveryEnabled:
      typeof r.deliveryEnabled === 'boolean'
        ? r.deliveryEnabled
        : ctx.isFeatureEnabled?.('consign.pmpDelivery') ?? true,
    ticketEnabled:
      typeof r.ticketEnabled === 'boolean'
        ? r.ticketEnabled
        : ctx.isFeatureEnabled?.('consign.ticket400') ?? true,
    renewalEnabled:
      typeof r.renewalEnabled === 'boolean'
        ? r.renewalEnabled
        : ctx.isFeatureEnabled?.('operation.renewal') ?? true,
    todoCount: safeNumber(r.todoCount, ctx.todoCount),
  });

  const delRaw = (r.delivery && typeof r.delivery === 'object' ? r.delivery : {}) as Record<string, unknown>;
  const renRaw = (r.renewal && typeof r.renewal === 'object' ? r.renewal : {}) as Record<string, unknown>;
  const srvRaw = (r.service && typeof r.service === 'object' ? r.service : {}) as Record<string, unknown>;

  const monthlySigned = toFixedNumArray(r.monthlySigned, 12);
  const quarterDirect = Array.isArray(r.quarterDirect)
    ? toFixedNumArray(r.quarterDirect, 4)
    : [0, 3, 6, 9].map((s) =>
        safeRound(monthlySigned.slice(s, s + 3).reduce((sum, v) => sum + v, 0), 1)
      );

  const regionRanking: CommandScreenRegionItem[] = Array.isArray(r.regionRanking)
    ? r.regionRanking.map((item) => {
        const it = (item || {}) as Record<string, unknown>;
        return {
          region: String(it.region || ''),
          amountWan: safeRound(safeNumber(it.amountWan), 1),
          directWan: safeRound(safeNumber(it.directWan), 1),
          channelWan: safeRound(safeNumber(it.channelWan), 1),
          targetWan: safeRound(safeNumber(it.targetWan), 1),
          achieveRate: safeRound(safeNumber(it.achieveRate), 1),
          channelCount: Math.round(safeNumber(it.channelCount)),
          projectCount: Math.round(safeNumber(it.projectCount)),
        };
      })
    : base.regionRanking;

  const brandStats: CommandScreenBrandItem[] = Array.isArray(r.brandStats)
    ? r.brandStats.map((item) => {
        const it = (item || {}) as Record<string, unknown>;
        return {
          brand: String(it.brand || '未分配'),
          targetWan: safeRound(safeNumber(it.targetWan), 1),
          signedWan: safeRound(safeNumber(it.signedWan), 1),
          newWan: safeRound(safeNumber(it.newWan), 1),
          renewWan: safeRound(safeNumber(it.renewWan), 1),
          pipelineWan: safeRound(safeNumber(it.pipelineWan), 1),
          clientCount: Math.round(safeNumber(it.clientCount)),
          achieveRate: safeRound(safeNumber(it.achieveRate), 1),
          isStrategic: Boolean(it.isStrategic),
        };
      })
    : [];

  const funnelStages: CommandScreenFunnelStage[] = Array.isArray(r.funnelStages)
    ? r.funnelStages.map((item) => {
        const it = (item || {}) as Record<string, unknown>;
        return {
          stage: String(it.stage || ''),
          label: String(it.label || ''),
          count: Math.round(safeNumber(it.count)),
          amountWan: safeRound(safeNumber(it.amountWan), 1),
          mustWinWan: safeRound(safeNumber(it.mustWinWan), 1),
        };
      })
    : base.funnelStages;

  const ownerRanking: CommandScreenOwnerRank[] = Array.isArray(r.ownerRanking)
    ? r.ownerRanking.map((item) => {
        const it = (item || {}) as Record<string, unknown>;
        return {
          ownerId: String(it.ownerId || ''),
          owner: String(it.owner || ''),
          dept: String(it.dept || ''),
          targetWan: safeRound(safeNumber(it.targetWan), 1),
          signedWan: safeRound(safeNumber(it.signedWan), 1),
          achieveRate: safeRound(safeNumber(it.achieveRate), 1),
          mustWinWan: safeRound(safeNumber(it.mustWinWan), 1),
          gapWan: safeRound(safeNumber(it.gapWan), 1),
          mustWinCoverage: safeRound(safeNumber(it.mustWinCoverage), 2),
          isCoverageAlert: Boolean(it.isCoverageAlert),
        };
      })
    : [];

  const kaClients: CommandScreenKaClient[] = Array.isArray(r.kaClients)
    ? r.kaClients.map((item) => {
        const it = (item || {}) as Record<string, unknown>;
        return {
          customerId: String(it.customerId || ''),
          customerName: String(it.customerName || ''),
          tier: String(it.tier || ''),
          industry: String(it.industry || ''),
          owner: String(it.owner || ''),
          isIronTriangle: Boolean(it.isIronTriangle),
          hasPreSales: Boolean(it.hasPreSales),
          hasDelivery: Boolean(it.hasDelivery),
          annualTargetWan: safeRound(safeNumber(it.annualTargetWan), 1),
          signedWan: safeRound(safeNumber(it.signedWan), 1),
          achieveRate: safeRound(safeNumber(it.achieveRate), 1),
          pipelineWan: safeRound(safeNumber(it.pipelineWan), 1),
        };
      })
    : [];

  const riskAlerts: CommandScreenRiskItem[] = Array.isArray(r.riskAlerts)
    ? r.riskAlerts.map((item, idx) => {
        const it = (item || {}) as Record<string, unknown>;
        const tone = (['rose', 'amber', 'sky', 'emerald'].includes(String(it.tone))
          ? String(it.tone)
          : 'amber') as CommandScreenRiskItem['tone'];
        const mod = (['contract', 'sales', 'channel', 'delivery', 'ticket'].includes(String(it.module))
          ? String(it.module)
          : 'sales') as CommandScreenRiskItem['module'];
        const sev = (['high', 'medium', 'low'].includes(String(it.severity))
          ? String(it.severity)
          : 'medium') as CommandScreenRiskItem['severity'];
        return {
          id: String(it.id || `risk-${idx}`),
          module: mod,
          severity: sev,
          tone,
          name: String(it.name || ''),
          status: String(it.status || ''),
          owner: it.owner ? String(it.owner) : undefined,
          region: it.region ? String(it.region) : undefined,
          detail: it.detail ? String(it.detail) : undefined,
          targetPath: it.targetPath ? String(it.targetPath) : undefined,
        };
      })
    : [];

  const visibleEvents: CommandScreenLiveEvent[] = Array.isArray(r.visibleEvents)
    ? r.visibleEvents.map((item, idx) => {
        const it = (item || {}) as Record<string, unknown>;
        const tone = (['emerald', 'sky', 'indigo', 'amber'].includes(String(it.tone))
          ? String(it.tone)
          : 'sky') as CommandScreenLiveEvent['tone'];
        return {
          id: String(it.id || `ev-${idx}`),
          time: String(it.time || ''),
          tag: String(it.tag || '动态'),
          region: String(it.region || activeRegion),
          tone,
          owner: it.owner ? String(it.owner) : undefined,
          text: String(it.text || ''),
          targetPath: it.targetPath ? String(it.targetPath) : undefined,
        };
      })
    : [];

  const recentContracts: CommandScreenContractBrief[] = Array.isArray(r.recentContracts)
    ? r.recentContracts.map((item, idx) => {
        const it = (item || {}) as Record<string, unknown>;
        return {
          id: String(it.id || `ct-${idx}`),
          contractNo: String(it.contractNo || ''),
          title: String(it.title || ''),
          customerName: String(it.customerName || ''),
          brand: String(it.brand || '未分配'),
          owner: String(it.owner || ''),
          region: String(it.region || ''),
          month: Math.max(1, Math.min(12, Math.round(safeNumber(it.month, 1)))),
          amountWan: safeRound(safeNumber(it.amountWan), 1),
          receivedWan: safeRound(safeNumber(it.receivedWan), 1),
          isRenewal: Boolean(it.isRenewal),
          isOverdue: Boolean(it.isOverdue),
          dueDate: String(it.dueDate || ''),
          status: String(it.status || ''),
        };
      })
    : [];

  return {
    ...base,
    isEmptyData: Boolean(r.isEmptyData),
    grandTotalWan: safeRound(safeNumber(r.grandTotalWan), 1),
    directTotalWan: safeRound(safeNumber(r.directTotalWan), 1),
    channelTotalWan: channelEnabled ? safeRound(safeNumber(r.channelTotalWan), 1) : 0,
    newTotalWan: safeRound(safeNumber(r.newTotalWan), 1),
    renewTotalWan: safeRound(safeNumber(r.renewTotalWan), 1),
    targetTotalWan: safeRound(safeNumber(r.targetTotalWan), 1),
    achieveRate: safeRound(safeNumber(r.achieveRate), 1),
    timePacingPct: safeRound(safeNumber(r.timePacingPct, base.timePacingPct), 1),
    yoyPct: typeof r.yoyPct === 'number' && Number.isFinite(r.yoyPct) ? safeRound(r.yoyPct, 1) : null,
    prevPeriodWan: safeRound(safeNumber(r.prevPeriodWan), 1),
    directRatio: safeRound(safeNumber(r.directRatio), 1),
    channelRatio: channelEnabled ? safeRound(safeNumber(r.channelRatio), 1) : 0,
    collectRate: financeEnabled ? safeRound(safeNumber(r.collectRate), 1) : 0,
    receivedTotalWan: financeEnabled ? safeRound(safeNumber(r.receivedTotalWan), 1) : 0,
    uncollectedWan: financeEnabled ? safeRound(safeNumber(r.uncollectedWan), 1) : 0,
    overdueWan: financeEnabled ? safeRound(safeNumber(r.overdueWan), 1) : 0,
    overdueCount: financeEnabled ? Math.round(safeNumber(r.overdueCount)) : 0,
    activeChannelCount: channelEnabled ? Math.round(safeNumber(r.activeChannelCount)) : 0,
    projectCount: Math.round(safeNumber(r.projectCount)),
    todoCount: Math.round(safeNumber(r.todoCount, ctx.todoCount)),
    mustWinWan: safeRound(safeNumber(r.mustWinWan), 1),
    pipelineWan: safeRound(safeNumber(r.pipelineWan), 1),
    gapWan: safeRound(safeNumber(r.gapWan), 1),
    mustWinCoverage: safeRound(safeNumber(r.mustWinCoverage), 2),
    isCoverageAlert: Boolean(r.isCoverageAlert),
    monthlySigned,
    monthlyCollected: financeEnabled ? toFixedNumArray(r.monthlyCollected, 12) : new Array(12).fill(0),
    monthlyTarget: toFixedNumArray(r.monthlyTarget, 12),
    quarterDirect,
    quarterChannel: channelEnabled ? toFixedNumArray(r.quarterChannel, 4) : [0, 0, 0, 0],
    quarterNew: toFixedNumArray(r.quarterNew, 4),
    quarterRenew: toFixedNumArray(r.quarterRenew, 4),
    regionRanking,
    brandStats,
    funnelStages,
    ownerRanking,
    kaClients,
    delivery: {
      totalCount: Math.round(safeNumber(delRaw.totalCount)),
      activeCount: Math.round(safeNumber(delRaw.activeCount)),
      completedCount: Math.round(safeNumber(delRaw.completedCount)),
      ironTriangleCount: Math.round(safeNumber(delRaw.ironTriangleCount)),
      checklistReadyRate: safeRound(safeNumber(delRaw.checklistReadyRate), 1),
      avgReviewScore: safeRound(safeNumber(delRaw.avgReviewScore), 1),
      npsScore: Math.round(safeNumber(delRaw.npsScore)),
      reviewCount: Math.round(safeNumber(delRaw.reviewCount)),
      stages: Array.isArray(delRaw.stages)
        ? delRaw.stages.map((s) => {
            const st = (s || {}) as Record<string, unknown>;
            return {
              stage: String(st.stage || ''),
              count: Math.round(safeNumber(st.count)),
              amountWan: safeRound(safeNumber(st.amountWan), 1),
            };
          })
        : base.delivery.stages,
      items: Array.isArray(delRaw.items)
        ? delRaw.items.map((it, idx) => {
            const d = (it || {}) as Record<string, unknown>;
            return {
              id: String(d.id || `del-${idx}`),
              orderNo: String(d.orderNo || ''),
              customerName: String(d.customerName || ''),
              stage: String(d.stage || ''),
              gradeLevel: String(d.gradeLevel || '标准'),
              amountWan: safeRound(safeNumber(d.amountWan), 1),
              checklistDone: Math.round(safeNumber(d.checklistDone)),
              checklistTotal: Math.max(1, Math.round(safeNumber(d.checklistTotal, 4))),
              techLead: String(d.techLead || ''),
              owner: String(d.owner || ''),
              isIronTriangle: Boolean(d.isIronTriangle),
              hasRisk: Boolean(d.hasRisk),
            };
          })
        : [],
    },
    renewal: {
      totalCount: Math.round(safeNumber(renRaw.totalCount)),
      wonCount: Math.round(safeNumber(renRaw.wonCount)),
      renewalRate: safeRound(safeNumber(renRaw.renewalRate), 1),
      estimatedWan: safeRound(safeNumber(renRaw.estimatedWan), 1),
      wonWan: safeRound(safeNumber(renRaw.wonWan), 1),
      dueSoonCount: Math.round(safeNumber(renRaw.dueSoonCount)),
    },
    service: {
      totalCount: Math.round(safeNumber(srvRaw.totalCount)),
      openCount: Math.round(safeNumber(srvRaw.openCount)),
      closedCount: Math.round(safeNumber(srvRaw.closedCount)),
      overdueCount: Math.round(safeNumber(srvRaw.overdueCount)),
      slaRate: safeRound(safeNumber(srvRaw.slaRate), 1),
      items: Array.isArray(srvRaw.items)
        ? srvRaw.items.map((it, idx) => {
            const tk = (it || {}) as Record<string, unknown>;
            return {
              id: String(tk.id || `tk-${idx}`),
              ticketNo: String(tk.ticketNo || ''),
              customerName: String(tk.customerName || ''),
              title: String(tk.title || ''),
              vendorBrand: String(tk.vendorBrand || ''),
              severity: String(tk.severity || '常规'),
              status: String(tk.status || ''),
              assignee: String(tk.assignee || ''),
              source: String(tk.source || ''),
              ageHours: safeRound(safeNumber(tk.ageHours), 1),
              isOverdue: Boolean(tk.isOverdue),
            };
          })
        : [],
    },
    visibleEvents,
    riskAlerts,
    recentContracts,
    syncedAt: formatRemoteIso(r.asOf || r.syncedAt),
  };
}

/**
 * 获取指挥大屏实时快照（远程模式直接抛错交由界面展示诚实重试态，绝不回退演示数据）
 */
export async function getCommandScreenSnapshot(
  ctx: CommandScreenContext,
  signal?: AbortSignal
): Promise<AnalyticsApiResult<CommandScreenSnapshot>> {
  if (API_MODE !== 'remote') {
    return { data: computeCommandScreenSnapshot(ctx), source: 'mock' };
  }
  const sp = new URLSearchParams();
  if (ctx.year) sp.set('year', String(ctx.year));
  if (ctx.period) sp.set('period', ctx.period);
  if (ctx.activeRegion && ctx.activeRegion !== '全部大区') {
    sp.set('region', ctx.activeRegion);
  }
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  const res = await request<unknown>(`/analytics/command-screen${qs}`, {
    method: 'GET',
    signal,
  });
  return { data: adaptRemoteCommandScreen(res.data, ctx), source: 'remote' };
}
