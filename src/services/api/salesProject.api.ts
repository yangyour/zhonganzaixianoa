import { getSalesRenewalOpsRulesSync } from '@/services/api/businessRules.api';
import { API_MODE, request } from '@/services/http';
import { INITIAL_LEADS } from '@/mock/hubSeedData';
import { INITIAL_PROJECTS, ORG_EMPLOYEES } from '@/mock/businessData';
import { INITIAL_CHANNELS } from '@/mock/channelData';
import {
  ACTIVE_PROJECT_STAGES,
  STAGE_STAY_THRESHOLDS,
  STAGE_WIN_RATE,
  type ProjectStageName,
} from '@/config/salesSevenSteps';
import type { SalesMethodologyConfig } from '@/config/salesMethodology';
import { normalizeVendorName } from '@/components/common/VendorLogo';
import { getTodayStr } from '@/utils/date';
import type {
  EquipmentLineItem,
  LeadItem,
  ProjectAnalysisEntry,
  ProjectProductLine,
  ProjectRecord,
  SalesTargetRecord,
} from '@/types/oa';

/* ============================================================================
 * M07 · 线索池公海转化与销售项目管理 API 服务层（双模：mock | remote）
 * ========================================================================== */

export const SALES_PROJECT_ENDPOINTS = {
  leads: '/sales/leads',
  leadClaim: (id: string) => `/sales/leads/${encodeURIComponent(id)}/claim`,
  leadComments: (id: string) => `/sales/leads/${encodeURIComponent(id)}/comments`,
  leadConvert: (id: string) => `/sales/leads/${encodeURIComponent(id)}/convert`,
  projects: '/sales/projects',
  projectById: (id: string) => `/sales/projects/${encodeURIComponent(id)}`,
  projectsBoard: '/sales/projects/board',
  projectReportOverview: '/sales/project-report-overview',
  projectUrge: (id: string) => `/sales/projects/${encodeURIComponent(id)}/urge`,
  projectChannelChange: (id: string) => `/sales/projects/${encodeURIComponent(id)}/channel-change`,
  reviewChannelChange: (changeId: string) => `/sales/channel-changes/${encodeURIComponent(changeId)}/review`,
  funnel: '/sales/funnel',
  warnings: '/sales/warnings',
} as const;

export type ApiDataSource = 'remote' | 'mock' | 'fallback';

export interface SalesApiResult<T> {
  data: T;
  source: ApiDataSource;
  fallbackReason?: string;
}

export type PoolType = '必签' | '可控' | '参与';
export type ProjectStatusTab = '跟单中' | '已暂停' | '签约' | '丢单' | '全部';
export type RhythmBucket = 'all' | 'thisWeek' | 'nextWeek' | 'thisMonth';
export type EscalationLevel = 'platform' | 'analysis' | 'normal';

export interface NormalizedLeadItem extends LeadItem {
  recycleOverdue?: boolean;
  title?: string;
  customerId?: string;
  vendorBrand?: string;
  /** 预估金额（元） */
  estimatedAmount?: number;
  /** 预估金额（万元） */
  estimatedAmountWan?: number;
  ownerId?: string;
  rawStatus?: string;
  isClosed?: boolean;
  isMine?: boolean;
}

export type ProjectBizMode = '自产' | '支撑' | '过单';
export type ProjectSourceMode = '选型' | '替换' | '协同';
export type ProjectReportTab = '全部' | '自产' | '支撑' | '过单' | '成功' | '失败' | '成交转化';

export interface ProjectChannelExtension {
  channelId?: string;
  channelName?: string;
  channelLevel?: string;
  demandScenario?: string;
  bizMode?: ProjectBizMode;
  sourceMode?: ProjectSourceMode;
  productLine?: string;
  urgeCount?: number;
  lastUrgedAt?: string;
  warnCount?: number;
  testStatus?: string;
}

export interface NormalizedProjectRecord extends ProjectRecord, ProjectChannelExtension {
  customerId?: string;
  ownerId?: string;
  deptId?: string;
  deptName?: string;
  priceApproved?: boolean;
  vendorBrands?: string[];
  stageCode?: string;
  escalationLevel?: string;
  riskGroup?: string;
}

export interface ListLeadsParams {
  tab?: 'pool' | 'mine' | 'all';
  currentUser?: string;
  currentUserId?: string;
  keyword?: string;
  source?: string;
  status?: LeadItem['status'] | '全部';
  page?: number;
  pageSize?: number;
}

export interface CreateLeadPayload {
  customer: string;
  source: string;
  note?: string;
  title?: string;
  customerId?: string;
  vendorBrand?: string;
  /** 预估金额（元） */
  estimatedAmount?: number;
}

export interface ClaimLeadOptions {
  operator?: string;
  operatorId?: string;
  currentLeads?: LeadItem[];
}

export interface ClaimLeadResult {
  ok: boolean;
  conflict?: boolean;
  duplicateInFlight?: boolean;
  claimedBy?: string;
  message: string;
  data?: NormalizedLeadItem;
  source: ApiDataSource;
}

export interface LeadCommentResult {
  leadId: string;
  entry: string;
  createdAt: string;
}

export interface ConvertLeadPayload {
  projectName: string;
  customerId?: string;
  customerName?: string;
  brand: ProjectRecord['brand'];
  expectedAmount: number;
  expectedSignDate?: string;
  riskType?: ProjectRecord['riskType'];
  winStatus?: PoolType;
  items?: EquipmentLineItem[];
  strategyPlan?: string;
  operator?: string;
}

export interface ConvertLeadResult {
  leadId: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  customerName: string;
  brand: string;
  expectedAmount: number;
  items?: EquipmentLineItem[];
  project?: NormalizedProjectRecord;
}

export interface ProjectsBoardQueryParams {
  statusTab?: ProjectStatusTab;
  includePaused?: boolean;
  keyword?: string;
  channelId?: string;
  dept?: string;
  owner?: string;
  customer?: string;
  brand?: string;
  stage?: string;
  riskType?: string;
  followMode?: string;
  projectType?: string;
  driver?: string;
  source?: string;
  loanStatus?: string;
  rhythmBucket?: RhythmBucket;
  dateStart?: string;
  dateEnd?: string;
  onlyKeyProject?: boolean;
  onlyStagnantEscalation?: boolean;
  sortBy?: 'amount' | 'date';
  warnDays?: number;
  escalationDays?: number;
}

export interface RhythmWindowMetrics {
  count: number;
  wan: number;
}

export interface PoolGroupSummary {
  key: PoolType;
  rows: ProjectRecord[];
  count: number;
  amountWan: number;
  sharePct: number;
}

export interface UnifiedFunnelStage {
  stage: Exclude<ProjectStageName, '丢单/取消'>;
  winRate: number;
  count: number;
  amountWan: number;
  weightedAmountWan: number;
}

export interface ProjectsBoardMetrics {
  signedWan: number;
  targetWan: number;
  achievePct: number;
  rawTotalWan: number;
  weightedWan: number;
  weightedRatioPct: number;
  thisWeek: RhythmWindowMetrics;
  nextWeek: RhythmWindowMetrics;
  thisMonth: RhythmWindowMetrics;
  reviewWeekCnt: number;
  reviewWeekWan: number;
  reviewMonthCnt: number;
  reviewMonthWan: number;
  reviewCurrentCnt: number;
  reviewCurrentWan: number;
}

export interface EscalationSummary {
  over30: ProjectRecord[];
  over14: ProjectRecord[];
  healthyActive: ProjectRecord[];
  ironActive: ProjectRecord[];
  totalEscalated: number;
}

export interface ProjectsBoardResponse {
  filtered: ProjectRecord[];
  pools: Record<PoolType, PoolGroupSummary>;
  metrics: ProjectsBoardMetrics;
  funnel: UnifiedFunnelStage[];
  escalation: EscalationSummary;
  rhythmDates: ResolvedRhythmWindows;
  allProjects?: NormalizedProjectRecord[];
  backendTargetWan?: number;
}

export type CreateProjectPayload = Omit<ProjectRecord, 'id' | 'code'> & ProjectChannelExtension;

export interface QuickUpdateProjectPayload {
  strategyPlan?: string;
  nextPlan?: string;
  winStatus?: PoolType;
  riskType?: ProjectRecord['riskType'];
  stage?: ProjectStageName;
}

export interface QuickUpdateProjectResult {
  id: string;
  patch: Partial<ProjectRecord>;
  updatedAt: string;
}

export interface SalesFunnelParams {
  dept?: string;
  owner?: string;
  brand?: string;
  dateStart?: string;
  dateEnd?: string;
}

export interface UnifiedSalesFunnelData {
  stages: UnifiedFunnelStage[];
  totalCount: number;
  totalAmountWan: number;
  totalWeightedWan: number;
}

export interface StagnationAlertsParams {
  dept?: string;
  owner?: string;
  warnDays?: number;
  escalationDays?: number;
  limit?: number;
}

export interface StagnationAlertItem {
  project: ProjectRecord;
  stageStayDays: number;
  stagnantDays: number;
  escalationLevel: EscalationLevel;
}

export interface StageStagnationAlertsData {
  warnDays: number;
  escalationDays: number;
  platformAlerts: StagnationAlertItem[];
  analysisAlerts: StagnationAlertItem[];
  stageStagnantList: StagnationAlertItem[];
  unfollowedList: StagnationAlertItem[];
  brandDistribution?: Record<string, { count: number; amountWan: number }>;
  summary: {
    totalActive: number;
    platformCount: number;
    analysisCount: number;
    unfollowedOver7Count: number;
    atRiskAmountWan: number;
  };
}

export interface ResolvedRhythmWindows {
  today: string;
  thisWeekStart: string;
  thisWeekEnd: string;
  nextWeekStart: string;
  nextWeekEnd: string;
  thisMonthStart: string;
  thisMonthEnd: string;
  recentWeekStart: string;
  quarterStart: string;
  quarterEnd: string;
}

/* ============================================================================
 * 公共精确计算与辅助工具
 * ========================================================================== */

const inFlightClaimIds = new Set<string>();
const lastClaimAttemptAt = new Map<string, number>();
const CLAIM_DEBOUNCE_MS = 600;

const EMP_DEPT_LOOKUP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  ORG_EMPLOYEES.forEach((e) => map.set(e.name, e.dept));
  return map;
})();

const USER_ID_NAME_LOOKUP: Record<string, string> = {
  'user:admin': '系统管理员',
  'user:xwj': '向望俊',
  'user:wanghy': '王海洋',
  'user:fangm': '方明',
  'user:chenzy': '陈志远',
  'user:lijh': '李嘉豪',
  'user:hezw': '何志伟',
  'user:zhaojg': '赵建国',
  'user:wusq': '吴思琪',
  'user:lium': '刘敏',
};

export function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function toNonNegInt(value: unknown, fallback = 0): number {
  const n = toFiniteNumber(value, fallback);
  return Math.max(0, Math.round(n));
}

export function yuanToWan(yuan: unknown, decimals = 2): number {
  const safe = Math.max(0, toFiniteNumber(yuan, 0));
  return Number((safe / 10000).toFixed(decimals));
}

/**
 * 格式化任意日期/ISO 微秒时间戳为 YYYY-MM-DD（杜绝微秒 ISO 字符串裸露在界面）
 */
export function formatIsoDateOnly(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback;
  const raw = String(value).trim();
  if (!raw || raw === '-') return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;

  // SQL date 列经 Go time.Time 序列化为 YYYY-MM-DDT00:00:00Z，直接取日期段防跨时区偏移
  const dateOnlyUtc = raw.match(/^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?Z$/);
  if (dateOnlyUtc) return dateOnlyUtc[1];

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDate(parsed);
  }

  const prefix = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return prefix ? prefix[1] : fallback;
}

function diffDaysFromDate(dateStr: string, referenceStr?: string): number {
  const clean = formatIsoDateOnly(dateStr);
  if (!clean) return 0;
  const ref = parseIsoDate(referenceStr || getTodayStr());
  const base = parseIsoDate(clean);
  const diff = Math.floor((ref.getTime() - base.getTime()) / (24 * 3600 * 1000));
  return Math.max(0, Number.isFinite(diff) ? diff : 0);
}

/**
 * 统一映射前后端阶段码 / 阶段名 -> 前端标准 ProjectStageName（对齐 4-0 与 4-1 为第 7 步「合同签约」）
 */
export function normalizeStageKey(raw: unknown): ProjectStageName {
  const key = String(raw ?? '').trim();
  switch (key) {
    case '1-1':
    case 'M1':
    case 'A1':
    case '需求挖掘':
    case '需求识别':
    case '痛点与指标识别':
    case '线索快筛':
      return '需求挖掘';
    case '2-1':
    case 'M2':
    case 'A2':
    case '方案评估':
    case '价值认可':
    case '决策标准验证':
    case '方案演示':
      return '方案评估';
    case '2-2':
    case 'M3':
    case 'A3':
    case '项目立项':
    case '推动立项':
    case '经济决策立项':
    case '预算确认':
      return '项目立项';
    case '3-1':
    case 'M4':
    case 'A4':
    case '采购准备':
    case '引导采购方式及标准':
    case '决策与纸面流程':
    case '采购对齐':
      return '采购准备';
    case '3-2':
    case 'M5':
    case 'A5':
    case '采购执行':
    case '制定投标策略':
    case '竞争攻坚与报价':
    case '报价冲刺':
      return '采购执行';
    case '3-3':
    case '3-3a':
    case 'M6':
    case 'A6':
    case '项目中标':
    case '定标与合同确认':
    case '成交定标':
      return '项目中标';
    case '4-1':
    case '4-0':
    case '3-3b':
    case '合同签约':
      return '合同签约';
    case 'lost':
    case '丢单':
    case '丢单/取消':
    case 'cancelled':
      return '丢单/取消';
    default:
      return '需求挖掘';
  }
}

export function stageKeyToBackendCode(stage?: string): string | undefined {
  if (!stage || stage === '全部') return undefined;
  const canonical = normalizeStageKey(stage);
  const map: Record<ProjectStageName, string> = {
    需求挖掘: '1-1',
    方案评估: '2-1',
    项目立项: '2-2',
    采购准备: '3-1',
    采购执行: '3-2',
    项目中标: '3-3',
    合同签约: '4-1',
    '丢单/取消': 'lost',
  };
  return map[canonical];
}

export function normalizeWinStatus(raw: unknown): PoolType {
  const val = String(raw ?? '').trim();
  if (val === '必签' || val === 'mustWin' || val === '必赢池') return '必签';
  if (val === '可控' || val === 'controllable' || val === '可控池') return '可控';
  return '参与';
}

export function normalizeRiskType(raw: unknown): ProjectRecord['riskType'] {
  const val = String(raw ?? '').trim();
  if (!val || val === '待评估' || val === '无风险') return '无风险';
  const shortMap: Record<string, string> = {
    资金: '资金风险',
    流程: '流程风险',
    技术: '技术风险',
    时间: '时间风险',
    竞争: '竞争风险',
    商务: '商务风险',
    客情: '客情风险',
  };
  return (shortMap[val] || val) as ProjectRecord['riskType'];
}

function resolveEmployeeName(idOrName: unknown, fallback: string): string {
  const raw = String(idOrName ?? '').trim();
  if (!raw) return fallback;
  if (USER_ID_NAME_LOOKUP[raw]) return USER_ID_NAME_LOOKUP[raw];
  if (raw.startsWith('user:')) return fallback;
  return raw;
}

function extractArrayPayload<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.list)) return obj.list as T[];
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.rows)) return obj.rows as T[];
  }
  return [];
}

function normalizeLeadComment(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const content = String(obj.content ?? obj.entry ?? '').trim();
    if (!content) return '';
    const author = String(obj.authorName ?? obj.author ?? '').trim();
    const date = formatIsoDateOnly(obj.createdAt);
    if (author && date) return `${author}（${date}）：${content}`;
    if (author) return `${author}：${content}`;
    return content;
  }
  return '';
}

function normalizeLeadStatus(raw: unknown): {
  status: LeadItem['status'];
  rawStatus: string;
  isClosed: boolean;
} {
  const s = String(raw ?? '').trim();
  if (!s || s === '公海待认领' || s === '待认领' || s === '退回公海' || s === 'public' || s === 'pending') {
    return { status: '待认领', rawStatus: s || '公海待认领', isClosed: false };
  }
  if (s === '跟进中' || s === '已认领' || s === 'claimed' || s === 'following') {
    return { status: '跟进中', rawStatus: s, isClosed: false };
  }
  if (s === '已转立项' || s === '已转项目' || s === '已转化' || s === 'converted') {
    return { status: '已转项目', rawStatus: s, isClosed: false };
  }
  if (s === '已关闭' || s === 'closed') {
    return { status: '已转项目', rawStatus: '已关闭', isClosed: true };
  }
  return { status: '待认领', rawStatus: s, isClosed: false };
}

/**
 * 后端 Lead DTO -> 前端标准 NormalizedLeadItem 适配器
 * - 后端 sal_leads.estimated_amount 单位为元（models.go money），同时产出 estimatedAmount(元) 与 estimatedAmountWan(万元)
 * - 强制格式化 createdAt / claimedAt 为 YYYY-MM-DD
 */
export function normalizeLeadDto(
  raw: unknown,
  ctx?: { fromMinePool?: boolean; currentUser?: string; currentUserId?: string }
): NormalizedLeadItem {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const { status, rawStatus, isClosed } = normalizeLeadStatus(obj.status);
  const ownerRaw = String(obj.ownerName ?? obj.owner ?? obj.salesOwner ?? '').trim();
  const owner = status === '待认领' ? '-' : ownerRaw && ownerRaw !== '-' ? ownerRaw : '-';
  const ownerId = obj.ownerId ? String(obj.ownerId).trim() : '';
  const createdAt = formatIsoDateOnly(obj.createdAt, getTodayStr());
  const claimedAt =
    status === '待认领'
      ? '-'
      : formatIsoDateOnly(obj.claimedAt ?? obj.updatedAt ?? obj.createdAt, createdAt) || '-';

  // 金额单位防误除：若已有 estimatedAmountWan 则保留，否则由后端元字段换算万元
  const hasExplicitWan =
    obj.estimatedAmountWan !== undefined &&
    obj.estimatedAmountWan !== null &&
    Number.isFinite(Number(obj.estimatedAmountWan));
  const rawYuan = obj.estimatedAmount ?? obj.amount;
  const estimatedAmount = hasExplicitWan
    ? Number((Math.max(0, toFiniteNumber(obj.estimatedAmountWan)) * 10000).toFixed(2))
    : Math.max(0, toFiniteNumber(rawYuan, 0));
  const estimatedAmountWan = hasExplicitWan
    ? Number(Math.max(0, toFiniteNumber(obj.estimatedAmountWan)).toFixed(2))
    : yuanToWan(estimatedAmount, 2);

  const rawBrand = String(obj.vendorBrand ?? obj.brand ?? '').trim();
  const vendorBrand = rawBrand ? normalizeVendorName(rawBrand) || rawBrand : '';
  const title = String(obj.title ?? '').trim();
  const comments = Array.isArray(obj.comments)
    ? obj.comments.map(normalizeLeadComment).filter(Boolean)
    : [];

  const isMine = Boolean(
    ctx?.fromMinePool ||
      (ownerId && ctx?.currentUserId && ownerId === ctx.currentUserId) ||
      (owner !== '-' && ctx?.currentUser && owner === ctx.currentUser)
  );

  const isInternalProjectId = (val: string) =>
    /^sal-p-/i.test(val) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
  const rawLinkedCode = String(obj.linkedProjectCode ?? obj.convertedProjectCode ?? '').trim();
  const rawConvertedId = String(obj.convertedProjectId ?? '').trim();
  const linkedProjectCode =
    rawLinkedCode && !isInternalProjectId(rawLinkedCode)
      ? rawLinkedCode
      : rawConvertedId && !isInternalProjectId(rawConvertedId)
      ? rawConvertedId
      : undefined;

  return {
    id: String(obj.id ?? `ld-${Date.now()}`),
    code: String(obj.leadNo ?? obj.code ?? obj.id ?? ''),
    customer: String(obj.customerName ?? obj.customer ?? title ?? '未命名客户'),
    title,
    customerId: String(obj.customerId ?? ''),
    vendorBrand,
    estimatedAmount,
    estimatedAmountWan,
    source: String(obj.source ?? '自主拓展'),
    status,
    rawStatus,
    isClosed,
    owner,
    salesOwner: owner,
    ownerId,
    isMine,
    createdAt,
    claimedAt,
    recycleOverdue: obj.recycleOverdue === true,
    linkedProjectCode,
    comments,
  };
}

/**
 * 后端 Project DTO -> 前端标准 NormalizedProjectRecord 适配器
 * - 后端 sal_projects.expected_amount 单位为元（models.go money），与前端 ProjectRecord.expectedAmount（元）一致
 * - 统一映射阶段码（含 4-0 / 4-1 -> 合同签约）、风险简称、预计签约日（YYYY-MM-DD）及停滞天数
 */
export function normalizeProjectDto(raw: unknown): NormalizedProjectRecord {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const stage = normalizeStageKey(obj.stage);
  const stageActive = obj.stageActive !== false && obj.stageSwitchOpen !== false;
  let projectStatus: ProjectRecord['projectStatus'] = '跟单中';
  if (obj.projectStatus === '签约' || obj.projectStatus === '丢单' || obj.projectStatus === '跟单中') {
    projectStatus = obj.projectStatus;
  } else if (stage === '合同签约') {
    projectStatus = '签约';
  } else if (stage === '丢单/取消') {
    projectStatus = '丢单';
  }

  const customerName = String(obj.customerName ?? obj.customer ?? '未命名客户');
  const rawBrands = Array.isArray(obj.vendorBrands)
    ? (obj.vendorBrands as unknown[]).map((b) => String(b ?? '').trim()).filter(Boolean)
    : [];
  const primaryBrandRaw = rawBrands[0] || String(obj.brand ?? '').trim() || '';
  const primaryBrand = normalizeVendorName(primaryBrandRaw) || primaryBrandRaw;
  const vendorBrands = rawBrands.length > 0 ? rawBrands.map((b) => normalizeVendorName(b) || b) : [primaryBrand];

  const today = getTodayStr();
  const expectedSignDate =
    formatIsoDateOnly(obj.expectedSignDate);
  const stageEnteredAt = formatIsoDateOnly(obj.stageEnteredAt, today);
  const lastFollowAt = formatIsoDateOnly(obj.lastFollowAt ?? obj.createdAt ?? obj.updatedAt, today);
  const stageStayDays =
    obj.stageStayDays !== undefined && obj.stageStayDays !== null
      ? toNonNegInt(obj.stageStayDays)
      : diffDaysFromDate(stageEnteredAt, today);
  const stagnantDays =
    obj.stagnantDays !== undefined && obj.stagnantDays !== null
      ? toNonNegInt(obj.stagnantDays)
      : diffDaysFromDate(lastFollowAt, today);

  const isIronTriangle = Boolean(obj.isIronTriangle || obj.operationMode === 'ironTriangle');
  const salesOwner = String(obj.ownerName ?? obj.salesOwner ?? '未分配');
  const deptName = String(obj.deptName ?? '').trim() || EMP_DEPT_LOOKUP.get(salesOwner) || '';
  const preSalesOwner = resolveEmployeeName(obj.preSalesOwner ?? obj.preSalesOwnerId, '未分配');
  const afterSalesOwner = resolveEmployeeName(obj.afterSalesOwner ?? obj.deliveryOwnerId, '未分配');

  const expectedAmount = Math.max(0, toFiniteNumber(obj.expectedAmount, 0));
  const collaboration = (obj.collaboration || {}) as Partial<ProjectRecord> & Partial<ProjectRecord['reviewGates']>;
  const checks = obj.stageChecks as ProjectRecord['stageChecks'];
  const review = (key: string) => checks?.[key]?.passed ? '已通过' : checks?.[key]?.note === '待评审' ? '待评审' : '未触发';
  const items = (obj.items || []) as (EquipmentLineItem & { ownerGroup?: string; salesScene?: string })[];

  return {
    id: String(obj.id ?? `prj-${Date.now()}`),
    code: String(obj.projectNo ?? obj.code ?? obj.id ?? ''),
    name: String(obj.name ?? obj.projectName ?? '未命名项目'),
    customerId: String(obj.customerId ?? ''),
    customerName,
    customerShortName: String(obj.customerShortName ?? '') || customerName.slice(0, 8),
    winStatus: normalizeWinStatus(obj.winStatus),
    projectStatus,
    riskType: normalizeRiskType(obj.riskType),
    projectType: obj.projectType === '过单' ? '过单' : '自产',
    followMode:
      obj.followMode === '选型报价' || obj.followMode === '配合跟进' ? obj.followMode : '主导项目',
    driver: String(obj.driver ?? ''),
    background: String(obj.background ?? ''),
    riskDetail: String(obj.riskDetail ?? ''),
    forecastMonth: collaboration.forecastMonth,
    forecastBucket: collaboration.forecastBucket,
    forecastAmountWan: collaboration.forecastAmountWan,
    coachCriteriaChecks: collaboration.coachCriteriaChecks,
    decisionChainSelection: collaboration.decisionChainSelection,
    deliveryPreReviews: collaboration.deliveryPreReviews,
    pocMeetings: collaboration.pocMeetings,
    evidenceFiles: collaboration.evidenceFiles,
    reviewGates: {
      ati: review('ATI'),
      atb: review('ATB'),
      handoverSigned: Boolean(collaboration.handoverSigned),
      handoverClientGoal: collaboration.handoverClientGoal,
      handoverSolutionBoundary: collaboration.handoverSolutionBoundary,
      handoverPocConclusion: collaboration.handoverPocConclusion,
    },
    expectedSignDate,
    expectedAmount,
    salesOwner,
    ownerId: String(obj.ownerId ?? ''),
    deptId: String(obj.deptId ?? ''),
    deptName,
    preSalesOwner,
    afterSalesOwner,
    stage,
    stageCode: String(obj.stage ?? ''),
    source: String(obj.source ?? '').trim() || '自主拓展',
    loanStatus:
      obj.loanStatus === '借测中' || obj.loanStatus === '已退库' ? obj.loanStatus : '无借测',
    followCount: Array.isArray(obj.followLogs) ? obj.followLogs.length : toNonNegInt(obj.followCount, 0),
    lastFollowAt,
    brand: primaryBrand,
    vendorBrands,
    stagnantDays,
    stageStayDays,
    stageEnteredAt,
    strategyPlan: String(obj.strategyPlan ?? ''),
    nextPlan: String(obj.nextPlan ?? ''),
    isKeyProject: Boolean(obj.isKeyProject || isIronTriangle),
    operationMode: isIronTriangle ? 'ironTriangle' : 'standard',
    admissionType: obj.admissionType as ProjectRecord['admissionType'],
    lossReason: (obj.closingSummary as ProjectRecord['closingSummary'])?.lossReason,
    stageSwitchOpen: stageActive,
    priceApproved: Boolean(obj.priceApproved),
    escalationLevel: String(obj.escalationLevel ?? ''),
    riskGroup: String(obj.riskGroup ?? ''),
    stageChecks:
      obj.stageChecks && typeof obj.stageChecks === 'object'
        ? (obj.stageChecks as ProjectRecord['stageChecks'])
        : undefined,
    analysisEntries:
      obj.analysisEntries && typeof obj.analysisEntries === 'object'
        ? (obj.analysisEntries as ProjectRecord['analysisEntries'])
        : undefined,
    followLogs: Array.isArray(obj.followLogs) ? (obj.followLogs as ProjectRecord['followLogs']) : undefined,
    items: Array.isArray(obj.items) ? (obj.items as ProjectRecord['items']) : undefined,
    productLines: Array.isArray(obj.productLines)
      ? (obj.productLines as ProjectRecord['productLines'])
      : items.map((it) => ({
          id: it.id,
          ownerGroup: it.ownerGroup || '',
          salesScene: it.salesScene || '',
          brand: it.brand,
          productLine: it.productName || it.model,
          amountWan: it.isGift ? 0 : Math.round(it.qty * it.unitPrice * 100) / 1_000_000,
        })),
    closingSummary:
      obj.closingSummary && typeof obj.closingSummary === 'object'
        ? (obj.closingSummary as ProjectRecord['closingSummary'])
        : undefined,
    channelId: String(obj.channelId ?? ''),
    channelName: String(obj.channelName ?? ''),
    channelLevel: String(obj.channelLevel ?? ''),
    demandScenario: String(obj.demandScenario ?? ''),
    bizMode:
      obj.bizMode === '支撑' || obj.bizMode === '过单' || obj.bizMode === '自产'
        ? obj.bizMode
        : obj.projectType === '过单'
        ? '过单'
        : '自产',
    sourceMode:
      obj.sourceMode === '替换' || obj.sourceMode === '协同' || obj.sourceMode === '选型'
        ? obj.sourceMode
        : '选型',
    productLine: String(obj.productLine ?? ''),
    urgeCount: toNonNegInt(obj.urgeCount, 0),
    lastUrgedAt: formatIsoDateOnly(obj.lastUrgedAt) || undefined,
    warnCount: toNonNegInt(obj.warnCount, 0),
    testStatus: String(obj.testStatus ?? '未借测'),
  };
}

/**
 * 整数分精确累加多行产品设备明细金额，彻底规避 IEEE-754 浮点精度漂移
 */
export function calculateEquipmentTotal(
  items: ReadonlyArray<Pick<EquipmentLineItem, 'qty' | 'unitPrice'>>
): number {
  let totalCents = 0;
  for (const item of items) {
    const qty = Number.isFinite(item.qty) && item.qty > 0 ? item.qty : 0;
    const price = Number.isFinite(item.unitPrice) && item.unitPrice > 0 ? item.unitPrice : 0;
    totalCents += Math.round(qty * Math.round(price * 100));
  }
  return Number((totalCents / 100).toFixed(2));
}

/**
 * 除零安全比率计算
 */
export function safeRate(numerator: number, denominator: number, decimals = 1): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  const value = (Math.max(0, numerator) / denominator) * 100;
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(decimals));
}

export function getProjectStageStayDays(project: Pick<ProjectRecord, 'stageStayDays' | 'stagnantDays'>): number {
  return Math.max(0, project.stageStayDays ?? project.stagnantDays ?? 0);
}

export function classifyEscalationLevel(
  project: Pick<ProjectRecord, 'projectStatus' | 'stageStayDays' | 'stagnantDays' | 'stageSwitchOpen'>,
  warnDays: number = STAGE_STAY_THRESHOLDS.analysisMeetingDays,
  escalationDays: number = STAGE_STAY_THRESHOLDS.regionalPlatformDays
): EscalationLevel {
  if (project.projectStatus !== '跟单中' || project.stageSwitchOpen === false) return 'normal';
  const stay = getProjectStageStayDays(project);
  if (stay >= escalationDays) return 'platform';
  if (stay >= warnDays) return 'analysis';
  return 'normal';
}

export function getStageWinRate(
  stage: ProjectStageName,
  methodologyConfig?: SalesMethodologyConfig
): number {
  const custom = methodologyConfig?.stages.find((s) => s.stageKey === stage);
  if (custom) return custom.winRate;
  return STAGE_WIN_RATE[stage] ?? 0;
}

function parseIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((n) => Number(n));
  return new Date(y || 2026, (m || 12) - 1, d || 26);
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(base: Date, offset: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  return next;
}

/**
 * 解析本周 / 下周 / 本月 / 本季度时间窗口：
 * - remote 模式始终以当前实时日期为锚点；
 * - mock 模式下若当前浏览器自然月暂无演示商机，则自动锚定到演示数据基准日（2026-12-26），避免指标坍缩为 0。
 */
export function resolveRhythmWindows(
  projects: ProjectRecord[],
  referenceDateStr?: string
): ResolvedRhythmWindows {
  const realToday = referenceDateStr || getTodayStr();
  let anchorStr = realToday;

  if (!referenceDateStr && API_MODE !== 'remote' && projects.length > 0) {
    const currentYm = realToday.slice(0, 7);
    const hasCurrentMonth = projects.some((p) => p.expectedSignDate?.startsWith(currentYm));
    if (!hasCurrentMonth) {
      const hasDemoMonth = projects.some((p) => p.expectedSignDate?.startsWith('2026-12'));
      if (hasDemoMonth) {
        anchorStr = '2026-12-26';
      }
    }
  }

  const anchor = parseIsoDate(anchorStr);
  const weekday = anchor.getDay(); // 0=Sun..6=Sat
  const offsetToMonday = weekday === 0 ? -6 : 1 - weekday;
  const monday = addDays(anchor, offsetToMonday);
  const sunday = addDays(monday, 6);
  const nextMonday = addDays(monday, 7);
  const nextSunday = addDays(monday, 13);

  const year = anchor.getFullYear();
  const monthIdx = anchor.getMonth();
  const monthStart = new Date(year, monthIdx, 1);
  const monthEnd = new Date(year, monthIdx + 1, 0);

  const qStartMonth = Math.floor(monthIdx / 3) * 3;
  const qStart = new Date(year, qStartMonth, 1);
  const qEnd = new Date(year, qStartMonth + 3, 0);

  const recentWeekStart = addDays(anchor, -7);

  return {
    today: anchorStr,
    thisWeekStart: formatDate(monday),
    thisWeekEnd: formatDate(sunday),
    nextWeekStart: formatDate(nextMonday),
    nextWeekEnd: formatDate(nextSunday),
    thisMonthStart: formatDate(monthStart),
    thisMonthEnd: formatDate(monthEnd),
    recentWeekStart: formatDate(recentWeekStart),
    quarterStart: formatDate(qStart),
    quarterEnd: formatDate(qEnd),
  };
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部' && v !== 'all' && v !== false) {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function getErrorMessage(err: unknown, fallback = '服务暂不可用，已切换本地视图'): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function isClaimConflictError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('409') ||
    msg.includes('conflict') ||
    msg.includes('already') ||
    msg.includes('已被') ||
    msg.includes('认领') ||
    msg.includes('抢单')
  );
}

/* ============================================================================
 * 一、公海线索池 API（列表 / 新建 / 防并发认领 / 跟进评论 / 转立项）
 * ========================================================================== */

function filterLocalLeads(leads: NormalizedLeadItem[], params: ListLeadsParams = {}): NormalizedLeadItem[] {
  const kw = params.keyword?.trim().toLowerCase() || '';
  const me = params.currentUser || '';
  return leads.filter((l) => {
    if (params.tab === 'pool' && l.status !== '待认领') return false;
    if (params.tab === 'mine') {
      if (l.isMine) {
        // already verified as owned by current user
      } else if (!me) {
        if (l.owner === '-') return false;
      } else if (l.owner !== me && l.salesOwner !== me) {
        return false;
      }
    }
    if (params.status && params.status !== '全部' && l.status !== params.status) return false;
    if (params.source && l.source !== params.source) return false;
    if (
      kw &&
      !l.customer.toLowerCase().includes(kw) &&
      !l.code.toLowerCase().includes(kw) &&
      !(l.title || '').toLowerCase().includes(kw) &&
      !l.comments.some((c) => c.toLowerCase().includes(kw))
    ) {
      return false;
    }
    return true;
  });
}

function mapLeadStatusToBackend(status?: LeadItem['status'] | '全部'): string | undefined {
  if (!status || status === '全部') return undefined;
  if (status === '待认领') return '公海待认领';
  if (status === '跟进中') return '跟进中';
  if (status === '已转项目') return '已转立项';
  return undefined;
}

/**
 * 查询公海 / 我的线索列表（自动做后端 Lead DTO -> 前端 NormalizedLeadItem 适配）
 * GET /api/v1/sales/leads
 */
export async function listLeads(
  params: ListLeadsParams = {},
  fallbackLeads: LeadItem[] = INITIAL_LEADS,
  signal?: AbortSignal
): Promise<SalesApiResult<NormalizedLeadItem[]>> {
  const normalizedFallback = fallbackLeads.map((l) =>
    normalizeLeadDto(l, { currentUser: params.currentUser, currentUserId: params.currentUserId })
  );

  if (API_MODE !== 'remote') {
    return { data: filterLocalLeads(normalizedFallback, params), source: 'mock' };
  }

  try {
    const fetchPool = async (pool: 'public' | 'mine'): Promise<NormalizedLeadItem[]> => {
      const qs = buildQueryString({
        pool,
        keyword: params.keyword?.trim(),
        source: params.source,
        status: mapLeadStatusToBackend(params.status),
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 200,
      });
      const res = await request<unknown>(`${SALES_PROJECT_ENDPOINTS.leads}${qs}`, {
        method: 'GET',
        signal,
      });
      return extractArrayPayload<unknown>(res.data).map((item) =>
        normalizeLeadDto(item, {
          fromMinePool: pool === 'mine',
          currentUser: params.currentUser,
          currentUserId: params.currentUserId,
        })
      );
    };

    if (params.tab === 'pool') {
      const pub = await fetchPool('public');
      return { data: pub, source: 'remote' };
    }
    if (params.tab === 'mine') {
      const mine = await fetchPool('mine');
      return { data: mine, source: 'remote' };
    }

    // 默认或 tab === 'all' 时并行拉取公海与我的线索，兼容当前登录人全部视图且严格遵守后端数据权限
    const [pubRes, mineRes] = await Promise.allSettled([fetchPool('public'), fetchPool('mine')]);
    if (pubRes.status === 'rejected' && isAbortError(pubRes.reason)) throw pubRes.reason;
    if (mineRes.status === 'rejected' && isAbortError(mineRes.reason)) throw mineRes.reason;
    if (pubRes.status === 'rejected' && mineRes.status === 'rejected') {
      throw pubRes.reason;
    }

    const mergedMap = new Map<string, NormalizedLeadItem>();
    if (pubRes.status === 'fulfilled') {
      pubRes.value.forEach((item) => mergedMap.set(item.id, item));
    }
    if (mineRes.status === 'fulfilled') {
      mineRes.value.forEach((item) => mergedMap.set(item.id, item));
    }
    return { data: Array.from(mergedMap.values()), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return {
      data: filterLocalLeads(normalizedFallback, params),
      source: 'fallback',
      fallbackReason: getErrorMessage(err),
    };
  }
}

/**
 * 新建线索进入公海待认领池
 * POST /api/v1/sales/leads
 */
export async function createLead(payload: CreateLeadPayload): Promise<SalesApiResult<NormalizedLeadItem>> {
  const today = getTodayStr();
  const code = `XS-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 800 + 185)}`;
  const customerClean = payload.customer.trim();
  const titleClean = payload.title?.trim() || payload.note?.trim().slice(0, 48) || `${customerClean}商机线索`;
  const estimatedAmount = Math.max(0, toFiniteNumber(payload.estimatedAmount, 0));

  const localItem: NormalizedLeadItem = {
    id: `ld-${Date.now()}`,
    code,
    title: titleClean,
    customer: customerClean,
    customerId: payload.customerId || '',
    vendorBrand: payload.vendorBrand || '',
    estimatedAmount,
    estimatedAmountWan: yuanToWan(estimatedAmount, 2),
    source: payload.source || '自主拓展',
    status: '待认领',
    rawStatus: '公海待认领',
    isClosed: false,
    owner: '-',
    salesOwner: '-',
    createdAt: today,
    claimedAt: '-',
    comments: payload.note?.trim() ? [payload.note.trim()] : [],
  };

  if (API_MODE !== 'remote') {
    return { data: localItem, source: 'mock' };
  }

  try {
    const res = await request<unknown>(SALES_PROJECT_ENDPOINTS.leads, {
      method: 'POST',
      body: JSON.stringify({
        title: titleClean,
        customerId: payload.customerId || '',
        customerName: customerClean,
        customer: customerClean,
        source: localItem.source,
        vendorBrand: payload.vendorBrand || '',
        estimatedAmount: Number(estimatedAmount.toFixed(2)),
      }),
    });
    if (!res.data) throw new Error('未收到线索信息，请刷新后核对');
    const adapted = normalizeLeadDto(res.data);
    return { data: adapted, source: 'remote' };
  } catch (err) {
    return { data: localItem, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 原子认领公海线索（带同步防重入锁 + 防连点节流 + 并发已被他人认领友好提示）
 * POST /api/v1/sales/leads/:id/claim
 */
export async function claimLead(
  id: string,
  options: ClaimLeadOptions = {}
): Promise<ClaimLeadResult> {
  const now = Date.now();
  const lastAt = lastClaimAttemptAt.get(id) ?? 0;
  if (inFlightClaimIds.has(id) || now - lastAt < CLAIM_DEBOUNCE_MS) {
    return {
      ok: false,
      duplicateInFlight: true,
      message: '正在认领中，请勿重复点击',
      source: API_MODE === 'remote' ? 'remote' : 'mock',
    };
  }

  inFlightClaimIds.add(id);
  lastClaimAttemptAt.set(id, now);

  const operator = options.operator || '向望俊';
  const today = getTodayStr();

  try {
    const existing = options.currentLeads?.find((l) => l.id === id);
    if (existing && (existing.status !== '待认领' || (existing.owner && existing.owner !== '-'))) {
      const holder = existing.owner && existing.owner !== '-' ? existing.owner : '其他同事';
      return {
        ok: false,
        conflict: true,
        claimedBy: holder,
        message: `该线索已被 ${holder} 认领，请查看其它公海线索`,
        source: API_MODE === 'remote' ? 'remote' : 'mock',
      };
    }

    const updatedLocal: NormalizedLeadItem = existing
      ? {
          ...normalizeLeadDto(existing),
          status: '跟进中',
          rawStatus: '跟进中',
          owner: operator,
          salesOwner: operator,
          isMine: true,
          claimedAt: today,
        }
      : {
          id,
          code: id,
          customer: '',
          source: '',
          status: '跟进中',
          rawStatus: '跟进中',
          owner: operator,
          salesOwner: operator,
          isMine: true,
          createdAt: today,
          claimedAt: today,
          comments: [],
        };

    if (API_MODE !== 'remote') {
      return {
        ok: true,
        message: '已认领线索，进入跟进中',
        data: updatedLocal,
        source: 'mock',
      };
    }

    try {
      const res = await request<unknown>(SALES_PROJECT_ENDPOINTS.leadClaim(id), {
        method: 'POST',
      });
      const adapted = res.data
        ? normalizeLeadDto(res.data, {
            fromMinePool: true,
            currentUser: operator,
            currentUserId: options.operatorId,
          })
        : updatedLocal;
      return {
        ok: true,
        message: '已认领线索，进入跟进中',
        data: adapted,
        source: 'remote',
      };
    } catch (err) {
      if (isClaimConflictError(err)) {
        return {
          ok: false,
          conflict: true,
          message: '该线索刚刚已被其他同事认领，已为您刷新公海列表',
          source: 'remote',
        };
      }
      return {
        ok: false,
        message: '认领失败，请刷新后重试',
        source: 'fallback',
      };
    }
  } finally {
    inFlightClaimIds.delete(id);
  }
}

/**
 * 新增线索跟进评论
 * POST /api/v1/sales/leads/:id/comments
 */
export async function addLeadComment(
  id: string,
  content: string,
  options: { operator?: string } = {}
): Promise<SalesApiResult<LeadCommentResult>> {
  const clean = content.trim();
  const today = getTodayStr();
  const operator = options.operator || '向望俊';
  const entry = `${operator}（${today}）：${clean}`;
  const localResult: LeadCommentResult = { leadId: id, entry, createdAt: today };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Record<string, unknown>>(SALES_PROJECT_ENDPOINTS.leadComments(id), {
      method: 'POST',
      body: JSON.stringify({ content: clean }),
    });
    if (res.data && typeof res.data === 'object') {
      const normalizedEntry = normalizeLeadComment(res.data) || entry;
      const normalizedDate = formatIsoDateOnly(res.data.createdAt, today);
      return {
        data: {
          leadId: String(res.data.leadId || id),
          entry: normalizedEntry,
          createdAt: normalizedDate,
        },
        source: 'remote',
      };
    }
    return { data: localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 线索一键转为正式销售项目（带入客户信息与预估产品设备清单）
 * POST /api/v1/sales/leads/:id/convert
 */
function projectProduct(it: EquipmentLineItem, brand?: string) {
  return {
    vendorBrand: it.brand?.trim() || brand || '华为',
    productModel: it.model?.trim() || it.productName?.trim() || '标准配置',
    productName: it.productName?.trim(),
    invoiceName: it.invoiceName?.trim(),
    spec: it.spec?.trim(),
    unit: it.unit,
    listPrice: it.listPrice,
    taxRate: it.taxRate,
    serviceYears: it.serviceYears,
    quantity: Math.max(1, Math.round(toFiniteNumber(it.qty, 1))),
    unitPrice: Number(Math.max(0, toFiniteNumber(it.unitPrice, 0)).toFixed(2)),
    isStrategic: Boolean(it.isStrategic),
    isGift: Boolean(it.isGift),
  };
}

export async function convertLeadToProject(
  id: string,
  payload: ConvertLeadPayload
): Promise<SalesApiResult<ConvertLeadResult>> {
  const today = getTodayStr();
  const computedAmount =
    payload.items && payload.items.length > 0
      ? calculateEquipmentTotal(payload.items)
      : Math.max(0, toFiniteNumber(payload.expectedAmount, 0));

  const localResult: ConvertLeadResult = {
    leadId: id,
    projectId: `prj-${Date.now()}`,
    projectCode: `PRJ-${today.slice(0, 4)}-0${Math.floor(Math.random() * 700 + 260)}`,
    projectName: payload.projectName.trim(),
    customerName: payload.customerName || '',
    brand: payload.brand,
    expectedAmount: computedAmount,
    items: payload.items,
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  try {
    const products = (payload.items || [])
      .filter((it) => it.productName.trim() || it.model.trim() || it.unitPrice > 0)
      .map((it) => projectProduct(it, payload.brand));

    const res = await request<Record<string, unknown>>(SALES_PROJECT_ENDPOINTS.leadConvert(id), {
      method: 'POST',
      body: JSON.stringify({
        name: payload.projectName.trim(),
        projectName: payload.projectName.trim(),
        customerId: payload.customerId || '',
        customerName: payload.customerName || '',
        expectedAmount: products.length ? undefined : computedAmount,
        winStatus: payload.winStatus || '可控',
        expectedSignDate: formatIsoDateOnly(payload.expectedSignDate) || undefined,
        riskType: payload.riskType || '无风险',
        strategyPlan: payload.strategyPlan || '',
        products,
      }),
    });
    const rd = res.data;
    if (rd?.projectId && rd.projectCode) {
      const mappedProject = rd.project ? normalizeProjectDto(rd.project) : undefined;
      return {
        data: {
          leadId: String(rd.leadId ?? id),
          projectId: String(rd.projectId ?? mappedProject?.id ?? localResult.projectId),
          projectCode: String(rd.projectCode ?? mappedProject?.code ?? localResult.projectCode),
          projectName: String(rd.projectName ?? mappedProject?.name ?? localResult.projectName),
          customerName: String(rd.customerName ?? mappedProject?.customerName ?? localResult.customerName),
          brand: mappedProject?.brand || payload.brand,
          expectedAmount: Math.max(
            0,
            toFiniteNumber(rd.expectedAmount ?? mappedProject?.expectedAmount, computedAmount)
          ),
          items: payload.items,
          project: mappedProject,
        },
        source: 'remote',
      };
    }
    throw new Error('立项结果不完整，请刷新后核对');
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/* ============================================================================
 * 二、销售项目管理三栏手风琴驾驶舱 API（12维筛选 + 顶3卡 + 漏斗 + 行内策略）
 * ========================================================================== */

export function filterProjectsForBoard(
  projects: ProjectRecord[],
  params: ProjectsBoardQueryParams,
  options: {
    empDeptMap?: Map<string, string>;
    rhythmDates?: ResolvedRhythmWindows;
    ignoreStatus?: boolean;
    ignoreRhythm?: boolean;
    ignoreStage?: boolean;
  } = {}
): ProjectRecord[] {
  const deptMap = options.empDeptMap ?? EMP_DEPT_LOOKUP;
  const rhythm = options.rhythmDates ?? resolveRhythmWindows(projects);
  const warnDays = params.warnDays ?? STAGE_STAY_THRESHOLDS.analysisMeetingDays;
  const kw = params.keyword?.trim().toLowerCase() || '';

  const list = projects.filter((p) => {
    const status = p.stageSwitchOpen === false && p.projectStatus === '跟单中' ? '已暂停' : p.projectStatus;
    if (!options.ignoreStatus && params.statusTab && params.statusTab !== '全部' && status !== params.statusTab) {
      return false;
    }
    if (params.onlyKeyProject && !p.isKeyProject && p.operationMode !== 'ironTriangle') {
      return false;
    }
    if (
      params.onlyStagnantEscalation &&
      (p.projectStatus !== '跟单中' || getProjectStageStayDays(p) < warnDays)
    ) {
      return false;
    }
    if (params.channelId && params.channelId !== '全部') {
      const meta = getProjectChannelMeta(p);
      if (params.channelId === '__direct__') {
        if (meta.channelId) return false;
      } else if (meta.channelId !== params.channelId) {
        return false;
      }
    }
    if (params.dept && params.dept !== '全部' && deptMap.get(p.salesOwner) !== params.dept) {
      return false;
    }
    if (params.owner && params.owner !== '全部' && p.salesOwner !== params.owner) {
      return false;
    }
    if (params.brand && params.brand !== '全部' && p.brand !== params.brand &&
        !(p as NormalizedProjectRecord).vendorBrands?.includes(params.brand)) {
      return false;
    }
    if (!options.ignoreStage && params.stage && params.stage !== '全部' && p.stage !== params.stage) {
      return false;
    }
    if (params.riskType && params.riskType !== '全部' && p.riskType !== params.riskType) {
      return false;
    }
    if (params.followMode && params.followMode !== '全部' && p.followMode !== params.followMode) {
      return false;
    }
    if (params.projectType && params.projectType !== '全部' && p.projectType !== params.projectType) {
      return false;
    }
    if (params.customer && params.customer !== '全部' && p.customerName !== params.customer) {
      return false;
    }
    if (params.driver && params.driver !== '全部' && p.driver !== params.driver) {
      return false;
    }
    if (params.source && params.source !== '全部' && p.source !== params.source) {
      return false;
    }
    if (params.loanStatus && params.loanStatus !== '全部' && p.loanStatus !== params.loanStatus) {
      return false;
    }
    if (!options.ignoreRhythm && params.rhythmBucket && params.rhythmBucket !== 'all') {
      if (
        params.rhythmBucket === 'thisWeek' &&
        (p.expectedSignDate < rhythm.thisWeekStart || p.expectedSignDate > rhythm.thisWeekEnd)
      ) {
        return false;
      }
      if (
        params.rhythmBucket === 'nextWeek' &&
        (p.expectedSignDate < rhythm.nextWeekStart || p.expectedSignDate > rhythm.nextWeekEnd)
      ) {
        return false;
      }
      if (
        params.rhythmBucket === 'thisMonth' &&
        (p.expectedSignDate < rhythm.thisMonthStart || p.expectedSignDate > rhythm.thisMonthEnd)
      ) {
        return false;
      }
    }
    if (params.dateStart && p.expectedSignDate < params.dateStart) return false;
    if (params.dateEnd && p.expectedSignDate > params.dateEnd) return false;
    if (
      kw &&
      !p.name.toLowerCase().includes(kw) &&
      !p.customerName.toLowerCase().includes(kw) &&
      !p.code.toLowerCase().includes(kw) &&
      !(p.ironTriangleCode || '').toLowerCase().includes(kw)
    ) {
      return false;
    }
    return true;
  });

  const sortBy = params.sortBy ?? 'amount';
  return [...list].sort((a, b) =>
    sortBy === 'date'
      ? a.expectedSignDate.localeCompare(b.expectedSignDate)
      : b.expectedAmount - a.expectedAmount
  );
}

/**
 * 纯函数同源计算三栏手风琴驾驶舱全量快照（顶3卡 / 7阶漏斗 / 必签可控参与三池 / 停滞升级统计）
 */
export function computeProjectsBoardSnapshot(
  projects: ProjectRecord[],
  targets: SalesTargetRecord[],
  params: ProjectsBoardQueryParams,
  options: {
    methodologyConfig?: SalesMethodologyConfig;
    empDeptMap?: Map<string, string>;
    overrideTargetWan?: number;
  } = {}
): ProjectsBoardResponse {
  const empDeptMap = new Map<string, string>(options.empDeptMap ?? EMP_DEPT_LOOKUP);
  projects.forEach((p) => {
    const ext = p as NormalizedProjectRecord;
    if (ext.deptName && p.salesOwner) {
      empDeptMap.set(p.salesOwner, ext.deptName);
    }
  });
  const rhythmDates = resolveRhythmWindows(projects);
  const warnDays = params.warnDays ?? options.methodologyConfig?.stageWarnDays ?? STAGE_STAY_THRESHOLDS.analysisMeetingDays;
  const escalationDays =
    params.escalationDays ??
    options.methodologyConfig?.stageEscalationDays ??
    STAGE_STAY_THRESHOLDS.regionalPlatformDays;

  const filtered = filterProjectsForBoard(projects, params, { empDeptMap, rhythmDates });
  const scopedForSigned = filterProjectsForBoard(projects, params, {
    empDeptMap,
    rhythmDates,
    ignoreStatus: true,
    ignoreRhythm: true,
  });
  const scopedForRhythm = filterProjectsForBoard(projects, params, {
    empDeptMap,
    rhythmDates,
    ignoreRhythm: true,
  });
  const scopedForFunnel = filterProjectsForBoard(projects, params, {
    empDeptMap,
    rhythmDates,
    ignoreStage: true,
  });

  // 1. 业绩目标与加权预测（严格跟随部门/负责人/品牌等当前筛选口径）
  const signedWan = Number(
    (
      scopedForSigned
        .filter((p) => p.projectStatus === '签约')
        .reduce((s, p) => s + toFiniteNumber(p.expectedAmount, 0), 0) / 10000
    ).toFixed(2)
  );
  const matchedTargets = targets.filter((t) => {
    if (params.dept && params.dept !== '全部' && t.dept !== params.dept) return false;
    if (params.owner && params.owner !== '全部' && t.owner !== params.owner) return false;
    return true;
  });
  const dynamicTargetWan = matchedTargets.reduce(
    (s, t) => s + toFiniteNumber(t.productTargetWan, 0) + toFiniteNumber(t.renewTargetWan, 0),
    0
  );
  const targetWan =
    options.overrideTargetWan !== undefined &&
    Number.isFinite(options.overrideTargetWan) &&
    options.overrideTargetWan > 0 &&
    (!params.owner || params.owner === '全部') &&
    (!params.dept || params.dept === '全部')
      ? Number(options.overrideTargetWan.toFixed(2))
      : dynamicTargetWan > 0
      ? Number(dynamicTargetWan.toFixed(2))
      : options.overrideTargetWan !== undefined && options.overrideTargetWan > 0
      ? Number(options.overrideTargetWan.toFixed(2))
      : 0;
  const rawTotalWan = Number(
    (filtered.reduce((s, p) => s + toFiniteNumber(p.expectedAmount, 0), 0) / 10000).toFixed(2)
  );
  const weightedWan = Number(
    (
      filtered.filter((p) => p.stageSwitchOpen !== false).reduce(
        (s, p) =>
          s +
          toFiniteNumber(p.expectedAmount, 0) *
            (getStageWinRate(p.stage, options.methodologyConfig) / 100),
        0
      ) / 10000
    ).toFixed(2)
  );

  // 2. 本周 / 下周 / 本月签约节奏（同源响应当前全部非节奏筛选项）
  const bucketMetrics = (start: string, end: string): RhythmWindowMetrics => {
    const matched = scopedForRhythm.filter(
      (p) => p.stageSwitchOpen !== false && p.expectedSignDate >= start && p.expectedSignDate <= end
    );
    return {
      count: matched.length,
      wan: Number(
        (matched.reduce((s, p) => s + toFiniteNumber(p.expectedAmount, 0), 0) / 10000).toFixed(2)
      ),
    };
  };

  const thisWeek = bucketMetrics(rhythmDates.thisWeekStart, rhythmDates.thisWeekEnd);
  const nextWeek = bucketMetrics(rhythmDates.nextWeekStart, rhythmDates.nextWeekEnd);
  const thisMonth = bucketMetrics(rhythmDates.thisMonthStart, rhythmDates.thisMonthEnd);

  // 3. 商机梳理（响应当前全部筛选）
  const recentWeekReview = filtered.filter((p) => p.lastFollowAt >= rhythmDates.recentWeekStart);
  const recentMonthReview = filtered.filter((p) => p.lastFollowAt >= rhythmDates.thisMonthStart);

  // 4. 三栏项目池（必签 / 可控 / 参与）
  const buildPool = (key: PoolType): PoolGroupSummary => {
    const rows = filtered.filter((p) => p.winStatus === key);
    const amountWan = Number(
      (rows.reduce((s, p) => s + toFiniteNumber(p.expectedAmount, 0), 0) / 10000).toFixed(2)
    );
    return {
      key,
      rows,
      count: rows.length,
      amountWan,
      sharePct: safeRate(amountWan, rawTotalWan, 0),
    };
  };

  // 5. 同源 7 阶商机漏斗（排除丢单/取消，按所有非阶段筛选条件实时联动）
  const funnel = computeUnifiedFunnelStages(scopedForFunnel, options.methodologyConfig);

  // 6. 停滞预警与铁三角重点统计（基于当前视角跟单中项目）
  const activeForEscalation = scopedForSigned.filter((p) => p.projectStatus === '跟单中' && p.stageSwitchOpen !== false);
  const over30 = activeForEscalation.filter((p) => getProjectStageStayDays(p) >= escalationDays);
  const over14 = activeForEscalation.filter((p) => {
    const stay = getProjectStageStayDays(p);
    return stay >= warnDays && stay < escalationDays;
  });
  const healthyActive = activeForEscalation.filter((p) => getProjectStageStayDays(p) < warnDays);
  const ironActive = scopedForSigned.filter((p) => p.operationMode === 'ironTriangle');

  return {
    filtered,
    pools: {
      必签: buildPool('必签'),
      可控: buildPool('可控'),
      参与: buildPool('参与'),
    },
    metrics: {
      signedWan,
      targetWan,
      achievePct: Math.min(100, Math.round(safeRate(signedWan, targetWan, 1))),
      rawTotalWan,
      weightedWan,
      weightedRatioPct: Math.min(100, Math.round(safeRate(weightedWan, rawTotalWan, 1))),
      thisWeek,
      nextWeek,
      thisMonth,
      reviewWeekCnt: recentWeekReview.length,
      reviewWeekWan: Number(
        (recentWeekReview.reduce((s, p) => s + toFiniteNumber(p.expectedAmount, 0), 0) / 10000).toFixed(2)
      ),
      reviewMonthCnt: recentMonthReview.length,
      reviewMonthWan: Number(
        (recentMonthReview.reduce((s, p) => s + toFiniteNumber(p.expectedAmount, 0), 0) / 10000).toFixed(2)
      ),
      reviewCurrentCnt: filtered.length,
      reviewCurrentWan: rawTotalWan,
    },
    funnel,
    escalation: {
      over30,
      over14,
      healthyActive,
      ironActive,
      totalEscalated: over30.length + over14.length,
    },
    rhythmDates,
    allProjects: projects as NormalizedProjectRecord[],
    backendTargetWan: options.overrideTargetWan,
  };
}

function adaptBackendBoardPayload(
  raw: unknown,
  params: ProjectsBoardQueryParams,
  fallbackContext?: {
    projects?: ProjectRecord[];
    targets?: SalesTargetRecord[];
    methodologyConfig?: SalesMethodologyConfig;
    empDeptMap?: Map<string, string>;
  }
): ProjectsBoardResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  // 情形 A：已是完整前端 ProjectsBoardResponse 结构
  const poolsObj = obj.pools as Record<string, unknown> | undefined;
  const escObj = obj.escalation as Record<string, unknown> | undefined;
  if (
    obj.metrics &&
    obj.rhythmDates &&
    escObj &&
    Array.isArray(escObj.over30) &&
    Array.isArray(escObj.over14) &&
    Array.isArray(escObj.ironActive) &&
    Array.isArray(escObj.healthyActive) &&
    Array.isArray(obj.funnel) &&
    poolsObj &&
    poolsObj['必签'] &&
    poolsObj['可控'] &&
    poolsObj['参与']
  ) {
    return obj as unknown as ProjectsBoardResponse;
  }

  // 情形 B：Go 后端真实结构 { summary: { achievement, rhythm, review }, pools: { mustWin, controllable, participate } }
  if (
    poolsObj &&
    (poolsObj.mustWin !== undefined ||
      poolsObj.controllable !== undefined ||
      poolsObj.participate !== undefined)
  ) {
    const collectRows = (bucket: unknown, defaultPool: PoolType): NormalizedProjectRecord[] => {
      if (!bucket || typeof bucket !== 'object') return [];
      const rows = extractArrayPayload<unknown>(bucket);
      return rows.map((row) => {
        const mapped = normalizeProjectDto(row);
        if (!mapped.winStatus) mapped.winStatus = defaultPool;
        return mapped;
      });
    };

    const rawList = [
      ...collectRows(poolsObj.mustWin, '必签'),
      ...collectRows(poolsObj.controllable, '可控'),
      ...collectRows(poolsObj.participate, '参与'),
    ];
    const dedupMap = new Map<string, NormalizedProjectRecord>();
    rawList.forEach((p) => dedupMap.set(p.id, p));
    const mappedProjects = Array.from(dedupMap.values());

    const summary = (obj.summary && typeof obj.summary === 'object'
      ? obj.summary
      : {}) as Record<string, unknown>;
    const achievement = (summary.achievement && typeof summary.achievement === 'object'
      ? summary.achievement
      : {}) as Record<string, unknown>;
    const backendTargetAmountYuan = toFiniteNumber(achievement.targetAmount, 0);
    const backendTargetWan =
      backendTargetAmountYuan > 0 ? yuanToWan(backendTargetAmountYuan, 2) : 0;

    return computeProjectsBoardSnapshot(mappedProjects, fallbackContext?.targets ?? [], params, {
      methodologyConfig: fallbackContext?.methodologyConfig,
      empDeptMap: fallbackContext?.empDeptMap,
      overrideTargetWan: backendTargetWan,
    });
  }

  return null;
}

/**
 * 查询销售项目管理三栏手风琴驾驶舱数据（适配真实 Go 后端 pools.{mustWin,controllable,participate} DTO）
 * GET /api/v1/sales/projects/board
 */
export async function queryProjectsBoard(
  params: ProjectsBoardQueryParams = {},
  fallbackContext?: {
    projects?: ProjectRecord[];
    targets?: SalesTargetRecord[];
    methodologyConfig?: SalesMethodologyConfig;
    empDeptMap?: Map<string, string>;
  },
  signal?: AbortSignal
): Promise<SalesApiResult<ProjectsBoardResponse>> {
  const localSnapshot = computeProjectsBoardSnapshot(
    fallbackContext?.projects ?? INITIAL_PROJECTS,
    fallbackContext?.targets ?? [],
    params,
    {
      methodologyConfig: fallbackContext?.methodologyConfig,
      empDeptMap: fallbackContext?.empDeptMap,
    }
  );

  if (API_MODE !== 'remote') {
    return { data: localSnapshot, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      dept: params.dept,
      owner: params.owner,
      customer: params.customer,
      brand: params.brand,
      keyword: params.keyword?.trim(),
      onlyKeyProject: params.onlyKeyProject,
      includePaused: params.includePaused,
      onlyStagnant: params.onlyStagnantEscalation,
      dateStart: params.dateStart,
      dateEnd: params.dateEnd,
    });
    const res = await request<unknown>(`${SALES_PROJECT_ENDPOINTS.projectsBoard}${qs}`, {
      method: 'GET',
      signal,
    });
    const adapted = adaptBackendBoardPayload(res.data, params, fallbackContext);
    if (!adapted) throw new Error('项目列表加载失败');
    return { data: adapted, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return {
      data: localSnapshot,
      source: 'fallback',
      fallbackReason: getErrorMessage(err),
    };
  }
}

/**
 * 新建销售项目（含设备清单金额精确复核与风险类型必填校验）
 * POST /api/v1/sales/projects
 */
export async function createProject(
  payload: CreateProjectPayload
): Promise<SalesApiResult<NormalizedProjectRecord>> {
  if (!payload.riskType) {
    throw new Error('请选择项目风险类型');
  }
  const today = getTodayStr();
  const exactAmount =
    payload.items && payload.items.length > 0
      ? calculateEquipmentTotal(payload.items)
      : Math.max(0, toFiniteNumber(payload.expectedAmount, 0));

  const localProject: NormalizedProjectRecord = {
    ...payload,
    id: `prj-${Date.now()}`,
    code: `PRJ-${today.slice(0, 4)}-0${Math.floor(Math.random() * 700 + 260)}`,
    expectedAmount: exactAmount,
    lastFollowAt: payload.lastFollowAt || today,
    stageEnteredAt: payload.stageEnteredAt || today,
  };

  if (API_MODE !== 'remote') {
    saveProjectChannelMeta(localProject.id, {
      channelId: payload.channelId ?? '',
      channelName: payload.channelName ?? '',
      channelLevel: payload.channelLevel ?? '',
      demandScenario: payload.demandScenario || payload.driver || '常规安全建设',
      bizMode: payload.bizMode || (payload.projectType === '过单' ? '过单' : '自产'),
      sourceMode: payload.sourceMode || '选型',
      productLine: payload.productLine || inferProductLineFromBrand(payload.brand),
      urgeCount: 0,
      warnCount: 0,
      testStatus: payload.testStatus || '未借测',
    });
    return { data: localProject, source: 'mock' };
  }

  try {
    const products =
      payload.items && payload.items.length > 0
        ? payload.items.map((it) => projectProduct(it, payload.brand))
        : [
            {
              vendorBrand: payload.brand || '华为',
              productModel: payload.name || '标准方案配置',
              quantity: 1,
              unitPrice: Number(exactAmount.toFixed(2)),
              isStrategic: false,
              isGift: false,
            },
          ];

    const res = await request<unknown>(SALES_PROJECT_ENDPOINTS.projects, {
      method: 'POST',
      body: JSON.stringify({
        name: payload.name,
        background: payload.background,
        projectType: payload.projectType,
        followMode: payload.followMode,
        source: payload.source,
        admissionType: payload.admissionType,
        driver: payload.driver,
        riskDetail: payload.riskDetail,
        customerName: payload.customerName,
        winStatus: payload.winStatus || '参与',
        expectedSignDate: formatIsoDateOnly(payload.expectedSignDate) || undefined,
        riskType: payload.riskType,
        strategyPlan: payload.strategyPlan || '',
        nextPlan: payload.nextPlan || '',
        isKeyProject: Boolean(payload.isKeyProject),
        isIronTriangle: payload.operationMode === 'ironTriangle',
        channelId: payload.channelId || '',
        channelName: payload.channelName || '',
        channelLevel: payload.channelLevel || '',
        demandScenario: payload.demandScenario || '',
        bizMode: payload.bizMode || (payload.projectType === '过单' ? '过单' : '自产'),
        sourceMode: payload.sourceMode || '选型',
        productLine: payload.productLine || '',
        testStatus: payload.testStatus || '未借测',
        products,
      }),
    });
    return {
      data: res.data ? normalizeProjectDto(res.data) : localProject,
      source: 'remote',
    };
  } catch (err) {
    return { data: localProject, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 行内快速更新项目策略计划、下一步计划、把握度池或风险类型
 * PATCH /api/v1/sales/projects/:id/quick-strategy
 */
export async function quickUpdateProjectStrategy(
  id: string,
  payload: QuickUpdateProjectPayload
): Promise<SalesApiResult<QuickUpdateProjectResult>> {
  const today = getTodayStr();
  const patch: Partial<ProjectRecord> = {
    ...(payload.strategyPlan !== undefined ? { strategyPlan: payload.strategyPlan.trim() } : {}),
    ...(payload.nextPlan !== undefined ? { nextPlan: payload.nextPlan.trim() } : {}),
    ...(payload.winStatus !== undefined ? { winStatus: payload.winStatus } : {}),
    ...(payload.riskType !== undefined ? { riskType: payload.riskType } : {}),
    ...(payload.stage !== undefined ? { stage: payload.stage } : {}),
    lastFollowAt: today,
    stagnantDays: 0,
  };
  const localResult: QuickUpdateProjectResult = { id, patch, updatedAt: today };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  // 仅发送后端 quick-strategy 支持的 4 个字段，避免只传 stage 时触发 400
  const body: Record<string, string> = {};
  if (payload.winStatus !== undefined) body.winStatus = payload.winStatus;
  if (payload.riskType !== undefined && payload.riskType.trim()) body.riskType = payload.riskType.trim();
  if (payload.strategyPlan !== undefined) body.strategyPlan = payload.strategyPlan.trim();
  if (payload.nextPlan !== undefined) body.nextPlan = payload.nextPlan.trim();

  if (Object.keys(body).length === 0) {
    return { data: localResult, source: 'fallback', fallbackReason: '没有可更新的内容' };
  }

  try {
    const res = await request<unknown>(SALES_PROJECT_ENDPOINTS.projectById(id), {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    if (res.data && typeof res.data === 'object' && (res.data as ProjectRecord).id === id) {
      const mapped = normalizeProjectDto(res.data);
      return {
        data: {
          id: mapped.id || id,
          patch: {
            ...patch,
            winStatus: mapped.winStatus,
            riskType: mapped.riskType,
            strategyPlan: mapped.strategyPlan,
            nextPlan: mapped.nextPlan,
            lastFollowAt: mapped.lastFollowAt || today,
          },
          updatedAt: mapped.lastFollowAt || today,
        },
        source: 'remote',
      };
    }
    throw new Error('未收到更新后的项目');
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/* ============================================================================
 * 三、全站唯一同源 7 阶漏斗 & 阶段停滞预警聚合 API
 * ========================================================================== */

export function computeUnifiedFunnelStages(
  projects: ProjectRecord[],
  methodologyConfig?: SalesMethodologyConfig
): UnifiedFunnelStage[] {
  const activeList = projects.filter(
    (p) => p.stageSwitchOpen !== false && p.projectStatus !== '丢单' && p.stage !== '丢单/取消'
  );
  return ACTIVE_PROJECT_STAGES.map((stage) => {
    const matched = activeList.filter((p) => p.stage === stage);
    const amountWan = Number(
      (matched.reduce((s, p) => s + toFiniteNumber(p.expectedAmount, 0), 0) / 10000).toFixed(2)
    );
    const winRate = toNonNegInt(getStageWinRate(stage, methodologyConfig), 0);
    return {
      stage,
      winRate,
      count: matched.length,
      amountWan,
      weightedAmountWan: Number(((amountWan * winRate) / 100).toFixed(2)),
    };
  });
}

/**
 * 后端 GET /api/v1/sales/funnel DTO -> 前端标准 7 阶漏斗（统一 4-0/4-1、元->万元、有限数防护）
 */
export function normalizeUnifiedFunnelData(
  raw: unknown,
  methodologyConfig?: SalesMethodologyConfig
): UnifiedSalesFunnelData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawStages = Array.isArray(obj.stages) ? (obj.stages as unknown[]) : null;
  if (!rawStages) return null;

  const acc = new Map<
    Exclude<ProjectStageName, '丢单/取消'>,
    { count: number; amountWan: number; weightedAmountWan: number; winRate: number }
  >();

  ACTIVE_PROJECT_STAGES.forEach((stageKey) => {
    acc.set(stageKey, {
      count: 0,
      amountWan: 0,
      weightedAmountWan: 0,
      winRate: toNonNegInt(getStageWinRate(stageKey, methodologyConfig), 0),
    });
  });

  rawStages.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const row = item as Record<string, unknown>;
    const stageKey = normalizeStageKey(row.stage);
    if (stageKey === '丢单/取消') return;
    const bucket = acc.get(stageKey);
    if (!bucket) return;

    const count = toNonNegInt(row.count, 0);
    const hasAmountWan =
      row.amountWan !== undefined && row.amountWan !== null && Number.isFinite(Number(row.amountWan));
    const amountWan = hasAmountWan
      ? Math.max(0, toFiniteNumber(row.amountWan, 0))
      : yuanToWan(row.amount, 2);

    const explicitWinRate =
      row.winRate !== undefined && row.winRate !== null && Number.isFinite(Number(row.winRate))
        ? Math.min(100, Math.max(0, Math.round(Number(row.winRate))))
        : bucket.winRate;

    const hasWeightedWan =
      row.weightedAmountWan !== undefined &&
      row.weightedAmountWan !== null &&
      Number.isFinite(Number(row.weightedAmountWan));
    const hasWeightedYuan =
      row.weightedAmount !== undefined &&
      row.weightedAmount !== null &&
      Number.isFinite(Number(row.weightedAmount));

    const weightedAmountWan = hasWeightedWan
      ? Math.max(0, toFiniteNumber(row.weightedAmountWan, 0))
      : hasWeightedYuan
      ? yuanToWan(row.weightedAmount, 2)
      : Number(((amountWan * explicitWinRate) / 100).toFixed(2));

    bucket.count += count;
    bucket.amountWan = Number((bucket.amountWan + amountWan).toFixed(2));
    bucket.weightedAmountWan = Number((bucket.weightedAmountWan + weightedAmountWan).toFixed(2));
    bucket.winRate = explicitWinRate;
  });

  const stages: UnifiedFunnelStage[] = ACTIVE_PROJECT_STAGES.map((stageKey) => {
    const b = acc.get(stageKey)!;
    return {
      stage: stageKey,
      winRate: b.winRate,
      count: b.count,
      amountWan: Number(toFiniteNumber(b.amountWan, 0).toFixed(2)),
      weightedAmountWan: Number(toFiniteNumber(b.weightedAmountWan, 0).toFixed(2)),
    };
  });

  return {
    stages,
    totalCount: stages.reduce((s, st) => s + st.count, 0),
    totalAmountWan: Number(stages.reduce((s, st) => s + st.amountWan, 0).toFixed(2)),
    totalWeightedWan: Number(stages.reduce((s, st) => s + st.weightedAmountWan, 0).toFixed(2)),
  };
}

/**
 * 获取全站唯一同源 7 阶商机转化漏斗
 * GET /api/v1/sales/funnel
 */
export async function getUnifiedSalesFunnel(
  params: SalesFunnelParams = {},
  fallbackContext?: {
    projects?: ProjectRecord[];
    methodologyConfig?: SalesMethodologyConfig;
  },
  signal?: AbortSignal
): Promise<SalesApiResult<UnifiedSalesFunnelData>> {
  const baseProjects = filterProjectsForBoard(fallbackContext?.projects ?? INITIAL_PROJECTS, {
    dept: params.dept,
    owner: params.owner,
    brand: params.brand,
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
    statusTab: '全部',
  });
  const stages = computeUnifiedFunnelStages(baseProjects, fallbackContext?.methodologyConfig);
  const localData: UnifiedSalesFunnelData = {
    stages,
    totalCount: stages.reduce((s, item) => s + item.count, 0),
    totalAmountWan: Number(stages.reduce((s, item) => s + item.amountWan, 0).toFixed(2)),
    totalWeightedWan: Number(stages.reduce((s, item) => s + item.weightedAmountWan, 0).toFixed(2)),
  };

  if (API_MODE !== 'remote') {
    return { data: localData, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      dept: params.dept,
      owner: params.owner,
      brand: params.brand,
      dateStart: params.dateStart,
      dateEnd: params.dateEnd,
    });
    const res = await request<unknown>(`${SALES_PROJECT_ENDPOINTS.funnel}${qs}`, {
      method: 'GET',
      signal,
    });
    const adapted = normalizeUnifiedFunnelData(res.data, fallbackContext?.methodologyConfig);
    return { data: adapted || localData, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localData, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

export function computeStageStagnationAlerts(
  projects: ProjectRecord[],
  options: {
    dept?: string;
    owner?: string;
    warnDays?: number;
    escalationDays?: number;
    limit?: number;
  } = {}
): StageStagnationAlertsData {
  const warnDays = options.warnDays ?? STAGE_STAY_THRESHOLDS.analysisMeetingDays;
  const escalationDays = options.escalationDays ?? STAGE_STAY_THRESHOLDS.regionalPlatformDays;
  const limit = options.limit ?? 8;

  const activeProjects = filterProjectsForBoard(projects, {
    dept: options.dept,
    owner: options.owner,
    statusTab: '跟单中',
  });

  const enriched: StagnationAlertItem[] = activeProjects.map((project) => {
    const stageStayDays = getProjectStageStayDays(project);
    const stagnantDays = Math.max(0, toNonNegInt(project.stagnantDays, 0));
    return {
      project,
      stageStayDays,
      stagnantDays,
      escalationLevel: classifyEscalationLevel(project, warnDays, escalationDays),
    };
  });

  const platformAlerts = enriched
    .filter((item) => item.escalationLevel === 'platform')
    .sort((a, b) => b.stageStayDays - a.stageStayDays);

  const analysisAlerts = enriched
    .filter((item) => item.escalationLevel === 'analysis')
    .sort((a, b) => b.stageStayDays - a.stageStayDays);

  const stageStagnantList = [...enriched]
    .sort((a, b) => b.stageStayDays - a.stageStayDays || b.project.expectedAmount - a.project.expectedAmount)
    .slice(0, limit);

  const unfollowedList = [...enriched]
    .sort((a, b) => b.stagnantDays - a.stagnantDays || b.project.expectedAmount - a.project.expectedAmount)
    .slice(0, limit);

  const atRiskIds = new Set([...platformAlerts, ...analysisAlerts].map((i) => i.project.id));
  const atRiskAmountWan = Number(
    (
      activeProjects
        .filter((p) => atRiskIds.has(p.id))
        .reduce((s, p) => s + toFiniteNumber(p.expectedAmount, 0), 0) / 10000
    ).toFixed(1)
  );

  return {
    warnDays,
    escalationDays,
    platformAlerts,
    analysisAlerts,
    stageStagnantList,
    unfollowedList,
    summary: {
      totalActive: activeProjects.length,
      platformCount: platformAlerts.length,
      analysisCount: analysisAlerts.length,
      unfollowedOver7Count: enriched.filter((i) => i.stagnantDays >= 7).length,
      atRiskAmountWan,
    },
  };
}

function adaptBackendWarningsPayload(
  raw: unknown,
  options: {
    warnDays: number;
    escalationDays: number;
    limit: number;
    activeProjects?: ProjectRecord[];
  }
): StageStagnationAlertsData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  // 情形 A：已是完整前端 StageStagnationAlertsData
  if (
    obj.summary &&
    typeof obj.summary === 'object' &&
    Array.isArray(obj.stageStagnantList) &&
    Array.isArray(obj.unfollowedList)
  ) {
    return obj as unknown as StageStagnationAlertsData;
  }

  // 情形 B：Go 后端结构 { meeting14: [...], platform30: [...], brandDistribution: { ... } }
  if (Array.isArray(obj.meeting14) || Array.isArray(obj.platform30) || obj.brandDistribution) {
    const platformProjects = extractArrayPayload<unknown>(obj.platform30).map(normalizeProjectDto);
    const meetingProjects = extractArrayPayload<unknown>(obj.meeting14).map(normalizeProjectDto);

    const toAlertItem = (
      project: NormalizedProjectRecord,
      level: EscalationLevel
    ): StagnationAlertItem => ({
      project,
      stageStayDays: getProjectStageStayDays(project),
      stagnantDays: Math.max(0, toNonNegInt(project.stagnantDays, 0)),
      escalationLevel: level,
    });

    const platformAlerts = platformProjects
      .map((p) => toAlertItem(p, 'platform'))
      .sort((a, b) => b.stageStayDays - a.stageStayDays);
    const analysisAlerts = meetingProjects
      .map((p) => toAlertItem(p, 'analysis'))
      .sort((a, b) => b.stageStayDays - a.stageStayDays);

    const mergedMap = new Map<string, StagnationAlertItem>();
    (options.activeProjects || []).forEach((p) => {
      if (p.projectStatus !== '跟单中') return;
      mergedMap.set(p.id, {
        project: p,
        stageStayDays: getProjectStageStayDays(p),
        stagnantDays: Math.max(0, toNonNegInt(p.stagnantDays, 0)),
        escalationLevel: classifyEscalationLevel(p, options.warnDays, options.escalationDays),
      });
    });
    analysisAlerts.forEach((a) => mergedMap.set(a.project.id, a));
    platformAlerts.forEach((a) => mergedMap.set(a.project.id, a));

    const allItems = Array.from(mergedMap.values());
    const stageStagnantList = [...allItems]
      .sort((a, b) => b.stageStayDays - a.stageStayDays || b.project.expectedAmount - a.project.expectedAmount)
      .slice(0, options.limit);
    const unfollowedList = [...allItems]
      .sort((a, b) => b.stagnantDays - a.stagnantDays || b.project.expectedAmount - a.project.expectedAmount)
      .slice(0, options.limit);

    const brandDistribution: Record<string, { count: number; amountWan: number }> = {};
    if (obj.brandDistribution && typeof obj.brandDistribution === 'object') {
      Object.entries(obj.brandDistribution as Record<string, unknown>).forEach(([brand, stat]) => {
        if (!stat || typeof stat !== 'object') return;
        const sObj = stat as Record<string, unknown>;
        const canonical = normalizeVendorName(brand) || brand;
        const prev = brandDistribution[canonical] || { count: 0, amountWan: 0 };
        brandDistribution[canonical] = {
          count: prev.count + toNonNegInt(sObj.count, 0),
          amountWan: Number((prev.amountWan + yuanToWan(sObj.amount, 2)).toFixed(2)),
        };
      });
    }

    const totalFromBrands = Object.values(brandDistribution).reduce((s, b) => s + b.count, 0);
    const atRiskItems = [...platformAlerts, ...analysisAlerts];
    const atRiskAmountWan = Number(
      (
        atRiskItems.reduce((s, i) => s + toFiniteNumber(i.project.expectedAmount, 0), 0) / 10000
      ).toFixed(1)
    );

    return {
      warnDays: options.warnDays,
      escalationDays: options.escalationDays,
      platformAlerts,
      analysisAlerts,
      stageStagnantList,
      unfollowedList,
      brandDistribution,
      summary: {
        totalActive: Math.max(allItems.length, totalFromBrands),
        platformCount: platformAlerts.length,
        analysisCount: analysisAlerts.length,
        unfollowedOver7Count: allItems.filter((i) => i.stagnantDays >= 7).length,
        atRiskAmountWan,
      },
    };
  }

  return null;
}

/**
 * 获取阶段停滞升级与超期未跟进预警清单（适配真实 Go 后端 meeting14/platform30/brandDistribution DTO）
 * GET /api/v1/sales/warnings
 */
export async function getStageStagnationAlerts(
  params: StagnationAlertsParams = {},
  fallbackContext?: {
    projects?: ProjectRecord[];
    warnDays?: number;
    escalationDays?: number;
  },
  signal?: AbortSignal
): Promise<SalesApiResult<StageStagnationAlertsData>> {
  const warnDays = params.warnDays ?? fallbackContext?.warnDays ?? STAGE_STAY_THRESHOLDS.analysisMeetingDays;
  const escalationDays =
    params.escalationDays ?? fallbackContext?.escalationDays ?? STAGE_STAY_THRESHOLDS.regionalPlatformDays;
  const limit = params.limit ?? 8;

  const localData = computeStageStagnationAlerts(fallbackContext?.projects ?? INITIAL_PROJECTS, {
    dept: params.dept,
    owner: params.owner,
    warnDays,
    escalationDays,
    limit,
  });

  if (API_MODE !== 'remote') {
    return { data: localData, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      dept: params.dept,
      owner: params.owner,
    });
    const res = await request<unknown>(`${SALES_PROJECT_ENDPOINTS.warnings}${qs}`, {
      method: 'GET',
      signal,
    });
    const adapted = adaptBackendWarningsPayload(res.data, {
      warnDays,
      escalationDays,
      limit,
      activeProjects: fallbackContext?.projects,
    });
    return { data: adapted || localData, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localData, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 读取远程项目 C631S 三环分析记录（供 ProjectLifecycleDrawer 联调回填）
 * GET /api/v1/sales/projects/:id/analysis
 */
export async function getProjectAnalysis(
  projectId: string,
  signal?: AbortSignal
): Promise<SalesApiResult<Record<string, ProjectAnalysisEntry>>> {
  if (API_MODE !== 'remote' || !projectId) {
    return { data: {}, source: 'mock' };
  }
  try {
    const res = await request<Record<string, unknown>>(
      `${SALES_PROJECT_ENDPOINTS.projectById(projectId)}/analysis`,
      { method: 'GET', signal }
    );
    const rd = res.data;
    if (rd?.projectId !== projectId || !rd.entries) throw new Error('项目分析读取失败');
    const merged: Record<string, ProjectAnalysisEntry> = {};
    if (rd && typeof rd === 'object') {
      const buckets = [rd.elements, rd.trend, rd.strategy, rd.entries];
      buckets.forEach((b) => {
        if (!b || typeof b !== 'object') return;
        Object.entries(b as Record<string, unknown>).forEach(([k, v]) => {
          if (!v || typeof v !== 'object') return;
          const ev = v as Record<string, unknown>;
          merged[k] = {
            content: String(ev.content ?? ''),
            achieved: Boolean(ev.achieved),
            updatedAt: formatIsoDateOnly(ev.updatedAt) || undefined,
          };
        });
      });
    }
    return { data: merged, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: {}, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/* ============================================================================
 * D05 · 销售项目渠道三层穿透、渠道变更申请、项目报告总览与催办预警（双模）
 * ========================================================================== */

const D05_PROJECT_META_STORAGE_KEY = 'zhonganoa_d05_project_ext_v1';
const D05_CHANNEL_CHANGES_STORAGE_KEY = 'zhonganoa_d05_channel_changes_v1';

export interface ChannelPartnerOption {
  id: string;
  code: string;
  name: string;
  tier: string;
  region: string;
  owner: string;
  contactName: string;
  contactPhone: string;
}

export const CHANNEL_PARTNER_OPTIONS: ChannelPartnerOption[] = INITIAL_CHANNELS.map((c) => ({
  id: c.id,
  code: c.code,
  name: c.name,
  tier: c.tier,
  region: c.region,
  owner: c.owner,
  contactName: c.contactName,
  contactPhone: c.contactPhone,
}));

export const DEMAND_SCENARIO_PRESETS = [
  '等保 2.0 三级合规建设',
  '边界防火墙与网关扩容',
  '零信任远程办公接入',
  '全网终端文档加密防泄密',
  '云数据中心超融合升级',
  '安全态势感知与托管运营',
  '核心网络国产化替代',
] as const;

export const PRODUCT_LINE_OPTIONS = [
  '边界安全',
  '终端安全',
  '零信任接入',
  '态势感知',
  '超融合云平台',
  '数据防泄密',
  '核心网络',
] as const;

export interface ProjectChannelChangeRecord {
  id: string;
  projectId: string;
  projectName: string;
  fromChannelId: string;
  fromChannelName: string;
  toChannelId: string;
  toChannelName: string;
  toChannelLevel: string;
  reason: string;
  applicantName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface ProjectReportOverviewParams {
  quarter?: string;
  tab?: ProjectReportTab;
  bizMode?: ProjectBizMode | '全部';
  channelId?: string;
  productLine?: string;
  region?: string;
  ownerId?: string;
  keyword?: string;
}

export interface ProductLineDistItem {
  line: string;
  brand: string;
  amountWan: number;
  count: number;
  sharePct: number;
}

export interface WeightedHoldingPoolRow {
  pool: '必签' | '可控' | '参与' | '线索';
  count: number;
  amountWan: number;
  amountSharePct: number;
  weightedAmountWan: number;
  weightPct: number;
}

export interface SourceModeBreakdownItem {
  mode: ProjectSourceMode;
  amountWan: number;
  count: number;
  sharePct: number;
}

export interface ProjectReportFunnelStage {
  stage: string;
  count: number;
  amountWan: number;
  conversionPct: number;
}

export interface ProjectReportRowItem {
  project: ProjectRecord;
  channelId: string;
  channelName: string;
  channelLevel: string;
  demandScenario: string;
  bizMode: ProjectBizMode;
  sourceMode: ProjectSourceMode;
  productLine: string;
  urgeCount: number;
  lastUrgedAt?: string;
  warnCount: number;
  isOverdueWarn: boolean;
  overdueDays: number;
  testStatus: string;
  pendingChange?: ProjectChannelChangeRecord;
}

export interface ProjectReportOverviewData {
  tabCounts: Record<Exclude<ProjectReportTab, '成交转化'>, number>;
  productLineDistribution: ProductLineDistItem[];
  weightedHoldings: {
    totalAmountWan: number;
    totalWeightedWan: number;
    rows: WeightedHoldingPoolRow[];
    bySourceMode: SourceModeBreakdownItem[];
  };
  weightedForecast: {
    quarterTargetWan: number;
    completedAmountWan: number;
    completionPct: number;
    estimatedTotalWan: number;
    estimatedPct: number;
    gapAmountWan: number;
  };
  stageFunnel: ProjectReportFunnelStage[];
  rows: ProjectReportRowItem[];
}

export interface UrgeProjectResult {
  projectId: string;
  urgeCount: number;
  lastUrgedAt: string;
}

export interface RequestChannelChangePayload {
  projectName?: string;
  fromChannelId?: string;
  fromChannelName?: string;
  toChannelId: string;
  toChannelName: string;
  toChannelLevel?: string;
  reason: string;
  applicantName?: string;
}

function safeReadStorage<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略浏览器存储配额异常
  }
}

function hashStringToIndex(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function inferProductLineFromBrand(brand?: string): string {
  const b = normalizeVendorName(brand || '') || (brand || '');
  if (b === 'IP-guard' || b === '文亭') return '终端安全';
  if (b === '华为' || b === '华三' || b === '思科') return '核心网络';
  if (b === '长亭' || b === '安恒') return '态势感知';
  if (b === '深信服') return '边界安全';
  if (b === '腾讯云' || b === '阿里云') return '超融合云平台';
  if (b === '闪捷' || b === '昂楷') return '数据防泄密';
  return '零信任接入';
}

function buildDefaultProjectChannelMeta(project: ProjectRecord): Required<ProjectChannelExtension> {
  const ext = project as NormalizedProjectRecord;
  const seed = hashStringToIndex(project.id || project.code || project.name);
  const directProject = seed % 5 === 4;
  const partner = directProject
    ? null
    : CHANNEL_PARTNER_OPTIONS[seed % CHANNEL_PARTNER_OPTIONS.length];

  const defaultBiz: ProjectBizMode =
    ext.bizMode ||
    (project.projectType === '过单'
      ? '过单'
      : seed % 4 === 1
      ? '支撑'
      : '自产');

  const sourceModes: ProjectSourceMode[] = ['选型', '替换', '协同'];
  const defaultSource: ProjectSourceMode =
    ext.sourceMode ||
    (project.followMode === '选型报价'
      ? '选型'
      : project.followMode === '配合跟进'
      ? '协同'
      : sourceModes[seed % sourceModes.length]);

  const overdueDays = Math.max(
    toNonNegInt(project.stagnantDays, 0),
    getProjectStageStayDays(project)
  );
  const defaultWarn =
    ext.warnCount !== undefined
      ? ext.warnCount
      : project.projectStatus === '跟单中' && overdueDays >= 14
      ? Math.max(1, Math.floor(overdueDays / 10))
      : 0;

  return {
    channelId: ext.channelId !== undefined ? ext.channelId : partner?.id || '',
    channelName: ext.channelName !== undefined ? ext.channelName : partner?.name || '',
    channelLevel: ext.channelLevel !== undefined ? ext.channelLevel : partner?.tier || '',
    demandScenario:
      ext.demandScenario ||
      project.driver ||
      DEMAND_SCENARIO_PRESETS[seed % DEMAND_SCENARIO_PRESETS.length],
    bizMode: defaultBiz,
    sourceMode: defaultSource,
    productLine:
      ext.productLine ||
      project.productLines?.[0]?.productLine ||
      inferProductLineFromBrand(project.brand),
    urgeCount: ext.urgeCount !== undefined ? ext.urgeCount : overdueDays >= 12 ? (seed % 3) + 1 : 0,
    lastUrgedAt: ext.lastUrgedAt || (overdueDays >= 12 ? '2026-12-23' : ''),
    warnCount: defaultWarn,
    testStatus:
      ext.testStatus ||
      (project.loanStatus === '借测中'
        ? '借测中'
        : project.loanStatus === '已退库'
        ? '已完成测试'
        : '未借测'),
  };
}

export function getProjectChannelMeta(project: ProjectRecord): Required<ProjectChannelExtension> {
  const defaults = buildDefaultProjectChannelMeta(project);
  const store = safeReadStorage<Record<string, ProjectChannelExtension>>(
    D05_PROJECT_META_STORAGE_KEY,
    {}
  );
  const saved = store[project.id];
  if (!saved) return defaults;
  return {
    ...defaults,
    ...saved,
    channelId: saved.channelId !== undefined ? saved.channelId : defaults.channelId,
    channelName: saved.channelName !== undefined ? saved.channelName : defaults.channelName,
    channelLevel: saved.channelLevel !== undefined ? saved.channelLevel : defaults.channelLevel,
  };
}

export function saveProjectChannelMeta(
  projectId: string,
  patch: ProjectChannelExtension
): void {
  if (!projectId) return;
  const store = safeReadStorage<Record<string, ProjectChannelExtension>>(
    D05_PROJECT_META_STORAGE_KEY,
    {}
  );
  store[projectId] = {
    ...(store[projectId] || {}),
    ...patch,
  };
  safeWriteStorage(D05_PROJECT_META_STORAGE_KEY, store);
}

export function listProjectChannelChanges(projectId?: string): ProjectChannelChangeRecord[] {
  const list = safeReadStorage<ProjectChannelChangeRecord[]>(D05_CHANNEL_CHANGES_STORAGE_KEY, []);
  if (!projectId) return list;
  return list.filter((item) => item.projectId === projectId);
}

function buildLocalProjectReportOverview(
  params: ProjectReportOverviewParams,
  projects: ProjectRecord[],
  targets: SalesTargetRecord[]
): ProjectReportOverviewData {
  const kw = (params.keyword || '').trim().toLowerCase();
  const changes = listProjectChannelChanges();
  const pendingByProject = new Map<string, ProjectChannelChangeRecord>();
  changes.forEach((c) => {
    if (c.status === 'PENDING' && !pendingByProject.has(c.projectId)) {
      pendingByProject.set(c.projectId, c);
    }
  });

  const enrichedAll: ProjectReportRowItem[] = projects.map((project) => {
    const meta = getProjectChannelMeta(project);
    const overdueDays = Math.max(
      toNonNegInt(project.stagnantDays, 0),
      project.projectStatus === '跟单中' ? getProjectStageStayDays(project) : 0
    );
    const isOverdueWarn = project.projectStatus === '跟单中' && overdueDays >= 10;
    const warnCount = Math.max(meta.warnCount, isOverdueWarn ? 1 : 0);
    return {
      project,
      channelId: meta.channelId,
      channelName: meta.channelName,
      channelLevel: meta.channelLevel,
      demandScenario: meta.demandScenario,
      bizMode: meta.bizMode,
      sourceMode: meta.sourceMode,
      productLine: meta.productLine,
      urgeCount: meta.urgeCount,
      lastUrgedAt: meta.lastUrgedAt || undefined,
      warnCount,
      isOverdueWarn,
      overdueDays,
      testStatus: meta.testStatus,
      pendingChange: pendingByProject.get(project.id),
    };
  });

  // 先按通用筛选（渠道、产品线、关键词、负责人）过滤，用于统计标签计数
  const baseScoped = enrichedAll.filter((item) => {
    if (params.channelId && params.channelId !== '全部') {
      if (params.channelId === '__direct__') {
        if (item.channelId) return false;
      } else if (item.channelId !== params.channelId) {
        return false;
      }
    }
    if (params.productLine && params.productLine !== '全部' && item.productLine !== params.productLine) {
      return false;
    }
    if (params.ownerId && params.ownerId !== '全部' && item.project.salesOwner !== params.ownerId) {
      return false;
    }
    if (kw) {
      const hay = [
        item.project.name,
        item.project.code,
        item.project.customerName,
        item.channelName,
        item.demandScenario,
        item.productLine,
        item.project.salesOwner,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  const tabCounts: Record<Exclude<ProjectReportTab, '成交转化'>, number> = {
    全部: baseScoped.length,
    自产: baseScoped.filter((i) => i.bizMode === '自产').length,
    支撑: baseScoped.filter((i) => i.bizMode === '支撑').length,
    过单: baseScoped.filter((i) => i.bizMode === '过单').length,
    成功: baseScoped.filter((i) => i.project.projectStatus === '签约').length,
    失败: baseScoped.filter((i) => i.project.projectStatus === '丢单').length,
  };

  const activeTab = params.tab || (params.bizMode && params.bizMode !== '全部' ? params.bizMode : '全部');
  const rows = baseScoped
    .filter((item) => {
      if (activeTab === '自产' || activeTab === '支撑' || activeTab === '过单') {
        return item.bizMode === activeTab;
      }
      if (activeTab === '成功') return item.project.projectStatus === '签约';
      if (activeTab === '失败') return item.project.projectStatus === '丢单';
      return true;
    })
    .sort((a, b) => {
      if (a.isOverdueWarn !== b.isOverdueWarn) return a.isOverdueWarn ? -1 : 1;
      return b.project.expectedAmount - a.project.expectedAmount;
    });

  // 产品线金额分布
  const lineMap = new Map<string, { brand: string; amount: number; count: number }>();
  rows.forEach((item) => {
    const key = item.productLine || '边界安全';
    const prev = lineMap.get(key) || { brand: item.project.brand, amount: 0, count: 0 };
    prev.amount += toFiniteNumber(item.project.expectedAmount, 0);
    prev.count += 1;
    lineMap.set(key, prev);
  });
  const totalLineAmt = Array.from(lineMap.values()).reduce((s, v) => s + v.amount, 0);
  const productLineDistribution: ProductLineDistItem[] = Array.from(lineMap.entries())
    .map(([line, v]) => ({
      line,
      brand: v.brand,
      amountWan: Number((v.amount / 10000).toFixed(1)),
      count: v.count,
      sharePct: safeRate(v.amount, totalLineAmt, 0),
    }))
    .sort((a, b) => b.amountWan - a.amountWan);

  // 加权保有量（默认必签 90% / 可控 60% / 参与 30% / 线索 10%，支持后台业务规则实时配置）
  const activeRows = rows.filter((r) => r.project.projectStatus === '跟单中');
  const opsWeights = getSalesRenewalOpsRulesSync().weightedPoolWeights;
  const poolWeights: { pool: '必签' | '可控' | '参与' | '线索'; weightPct: number }[] = [
    { pool: '必签', weightPct: opsWeights.mustWin },
    { pool: '可控', weightPct: opsWeights.controllable },
    { pool: '参与', weightPct: opsWeights.participate },
    { pool: '线索', weightPct: opsWeights.lead },
  ];

  const leadPoolItems = INITIAL_LEADS.filter((l) => {
    if (l.status === '已转项目') return false;
    if (params.channelId && params.channelId !== '全部' && params.channelId !== '__direct__') {
      return false;
    }
    if (params.ownerId && params.ownerId !== '全部') {
      if (l.salesOwner !== params.ownerId && l.owner !== params.ownerId) return false;
    }
    if (kw) {
      const hay = `${l.code} ${l.customer} ${l.source} ${l.owner} ${l.salesOwner} ${(l.comments || []).join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
  const avgActiveDealWan =
    activeRows.length > 0
      ? activeRows.reduce((s, r) => s + toFiniteNumber(r.project.expectedAmount, 0), 0) / activeRows.length / 10000
      : 26.5;
  const leadEstUnitWan = Math.max(12, Math.min(45, Number((avgActiveDealWan * 0.45).toFixed(1))));
  const leadPoolAmountWan = Number((leadPoolItems.length * leadEstUnitWan).toFixed(1));

  const rawPoolRows = poolWeights.map(({ pool, weightPct }) => {
    if (pool === '线索') {
      const amountWan = activeTab === '成功' || activeTab === '失败' ? 0 : leadPoolAmountWan;
      const count = activeTab === '成功' || activeTab === '失败' ? 0 : leadPoolItems.length;
      return {
        pool,
        count,
        amountWan,
        weightedAmountWan: Number(((amountWan * weightPct) / 100).toFixed(1)),
        weightPct,
      };
    }
    const matched = activeRows.filter((r) => r.project.winStatus === pool);
    const amountWan = Number(
      (matched.reduce((s, r) => s + toFiniteNumber(r.project.expectedAmount, 0), 0) / 10000).toFixed(1)
    );
    return {
      pool,
      count: matched.length,
      amountWan,
      weightedAmountWan: Number(((amountWan * weightPct) / 100).toFixed(1)),
      weightPct,
    };
  });

  const totalHoldingAmtWan = Number(
    rawPoolRows.reduce((s, r) => s + r.amountWan, 0).toFixed(1)
  );
  const totalWeightedWan = Number(
    rawPoolRows.reduce((s, r) => s + r.weightedAmountWan, 0).toFixed(1)
  );
  const holdingRows: WeightedHoldingPoolRow[] = rawPoolRows.map((r) => ({
    ...r,
    amountSharePct: safeRate(r.amountWan, totalHoldingAmtWan, 0),
  }));

  const sourceTotalAmt = activeRows.reduce((s, r) => s + toFiniteNumber(r.project.expectedAmount, 0), 0);
  const bySourceMode: SourceModeBreakdownItem[] = (['选型', '替换', '协同'] as ProjectSourceMode[]).map((mode) => {
    const matched = activeRows.filter((r) => r.sourceMode === mode);
    const amt = matched.reduce((s, r) => s + toFiniteNumber(r.project.expectedAmount, 0), 0);
    return {
      mode,
      count: matched.length,
      amountWan: Number((amt / 10000).toFixed(1)),
      sharePct: safeRate(amt, sourceTotalAmt, 0),
    };
  });

  // 加权业绩预测
  const annualTargetWan = targets.reduce(
    (s, t) => s + toFiniteNumber(t.productTargetWan, 0) + toFiniteNumber(t.renewTargetWan, 0),
    0
  );
  const quarterTargetWan = Number(
    (annualTargetWan > 0 ? annualTargetWan / 4 : 680).toFixed(1)
  );
  const completedAmountWan = Number(
    (
      baseScoped
        .filter((r) => r.project.projectStatus === '签约')
        .reduce((s, r) => s + toFiniteNumber(r.project.expectedAmount, 0), 0) / 10000
    ).toFixed(1)
  );
  const estimatedTotalWan = Number((completedAmountWan + totalWeightedWan).toFixed(1));
  const completionPct = safeRate(completedAmountWan, quarterTargetWan, 1);
  const estimatedPct = safeRate(estimatedTotalWan, quarterTargetWan, 1);
  const gapAmountWan = Number(Math.max(0, quarterTargetWan - estimatedTotalWan).toFixed(1));

  // 阶段转化漏斗
  const stageFunnel: ProjectReportFunnelStage[] = ACTIVE_PROJECT_STAGES.map((stage) => {
    const matched = baseScoped.filter((r) => r.project.stage === stage);
    const amountWan = Number(
      (matched.reduce((s, r) => s + toFiniteNumber(r.project.expectedAmount, 0), 0) / 10000).toFixed(1)
    );
    return {
      stage,
      count: matched.length,
      amountWan,
      conversionPct: STAGE_WIN_RATE[stage] ?? 20,
    };
  });

  return {
    tabCounts,
    productLineDistribution,
    weightedHoldings: {
      totalAmountWan: totalHoldingAmtWan,
      totalWeightedWan,
      rows: holdingRows,
      bySourceMode,
    },
    weightedForecast: {
      quarterTargetWan,
      completedAmountWan,
      completionPct,
      estimatedTotalWan,
      estimatedPct,
      gapAmountWan,
    },
    stageFunnel,
    rows,
  };
}

/**
 * 获取销售项目报告总览（产品线分布 / 加权保有量 / 加权业绩预测 / 阶段漏斗 / 预警台账）
 * GET /api/v1/sales/project-report-overview
 */
export async function getProjectReportOverview(
  params: ProjectReportOverviewParams = {},
  fallbackContext?: { projects?: ProjectRecord[]; targets?: SalesTargetRecord[] },
  signal?: AbortSignal
): Promise<SalesApiResult<ProjectReportOverviewData>> {
  const projects = fallbackContext?.projects ?? INITIAL_PROJECTS;
  const targets = fallbackContext?.targets ?? [];
  const localData = buildLocalProjectReportOverview(params, projects, targets);

  if (API_MODE !== 'remote') {
    return { data: localData, source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      quarter: params.quarter,
      tab: params.tab && params.tab !== '全部' ? params.tab : undefined,
      bizMode: params.bizMode && params.bizMode !== '全部' ? params.bizMode : undefined,
      channelId: params.channelId && params.channelId !== '全部' ? params.channelId : undefined,
      productLine: params.productLine && params.productLine !== '全部' ? params.productLine : undefined,
      region: params.region,
      ownerId: params.ownerId && params.ownerId !== '全部' ? params.ownerId : undefined,
      keyword: params.keyword?.trim(),
    });
    const res = await request<Partial<ProjectReportOverviewData>>(
      `${SALES_PROJECT_ENDPOINTS.projectReportOverview}${qs}`,
      { method: 'GET', signal }
    );
    const rd = res.data;
    if (rd && rd.weightedHoldings && rd.weightedForecast) {
      return {
        data: {
          ...localData,
          tabCounts: rd.tabCounts ? { ...localData.tabCounts, ...rd.tabCounts } : localData.tabCounts,
          productLineDistribution: Array.isArray(rd.productLineDistribution) && rd.productLineDistribution.length > 0
            ? rd.productLineDistribution
            : localData.productLineDistribution,
          weightedHoldings: {
            ...localData.weightedHoldings,
            ...rd.weightedHoldings,
          },
          weightedForecast: {
            ...localData.weightedForecast,
            ...rd.weightedForecast,
          },
          stageFunnel: Array.isArray(rd.stageFunnel) && rd.stageFunnel.length > 0
            ? rd.stageFunnel
            : localData.stageFunnel,
          rows: Array.isArray(rd.rows) ? rd.rows : localData.rows,
        },
        source: 'remote',
      };
    }
    return { data: localData, source: 'fallback', fallbackReason: '返回数据结构不完整' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localData, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 项目催办（原子递增催办次数并记录最近催办时间）
 * POST /api/v1/sales/projects/:id/urge
 */
export async function urgeProject(
  projectId: string,
  project?: ProjectRecord
): Promise<SalesApiResult<UrgeProjectResult>> {
  const nowStr = getTodayStr();
  const baseMeta = project
    ? getProjectChannelMeta(project)
    : safeReadStorage<Record<string, ProjectChannelExtension>>(D05_PROJECT_META_STORAGE_KEY, {})[projectId];
  const nextCount = toNonNegInt(baseMeta?.urgeCount, 0) + 1;
  const localResult: UrgeProjectResult = {
    projectId,
    urgeCount: nextCount,
    lastUrgedAt: nowStr,
  };

  if (API_MODE !== 'remote') {
    saveProjectChannelMeta(projectId, {
      urgeCount: nextCount,
      lastUrgedAt: nowStr,
    });
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<UrgeProjectResult>>(
      SALES_PROJECT_ENDPOINTS.projectUrge(projectId),
      { method: 'POST' }
    );
    const result: UrgeProjectResult = {
      projectId,
      urgeCount: toNonNegInt(res.data?.urgeCount, nextCount),
      lastUrgedAt: formatIsoDateOnly(res.data?.lastUrgedAt, nowStr),
    };
    saveProjectChannelMeta(projectId, {
      urgeCount: result.urgeCount,
      lastUrgedAt: result.lastUrgedAt,
    });
    return { data: result, source: 'remote' };
  } catch (err) {
    saveProjectChannelMeta(projectId, { urgeCount: nextCount, lastUrgedAt: nowStr });
    return { data: localResult, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 发起项目渠道变更申请
 * POST /api/v1/sales/projects/:id/channel-change
 */
export async function requestProjectChannelChange(
  projectId: string,
  payload: RequestChannelChangePayload
): Promise<SalesApiResult<ProjectChannelChangeRecord>> {
  const record: ProjectChannelChangeRecord = {
    id: `chg-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    projectId,
    projectName: payload.projectName || '',
    fromChannelId: payload.fromChannelId || '',
    fromChannelName: payload.fromChannelName || '直客（无渠道）',
    toChannelId: payload.toChannelId,
    toChannelName: payload.toChannelName || '直客（无渠道）',
    toChannelLevel: payload.toChannelLevel || '',
    reason: payload.reason.trim(),
    applicantName: payload.applicantName || '当前用户',
    status: 'PENDING',
    createdAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    const list = listProjectChannelChanges();
    safeWriteStorage(D05_CHANNEL_CHANGES_STORAGE_KEY, [record, ...list]);
    return { data: record, source: 'mock' };
  }

  try {
    const res = await request<Partial<ProjectChannelChangeRecord>>(
      SALES_PROJECT_ENDPOINTS.projectChannelChange(projectId),
      {
        method: 'POST',
        body: JSON.stringify({
          toChannelId: payload.toChannelId,
          toChannelName: payload.toChannelName,
          reason: payload.reason.trim(),
        }),
      }
    );
    const merged: ProjectChannelChangeRecord = {
      ...record,
      ...(res.data || {}),
      id: res.data?.id || record.id,
      status: (res.data?.status as ProjectChannelChangeRecord['status']) || 'PENDING',
    };
    const list = listProjectChannelChanges();
    safeWriteStorage(D05_CHANNEL_CHANGES_STORAGE_KEY, [merged, ...list]);
    return { data: merged, source: 'remote' };
  } catch (err) {
    const list = listProjectChannelChanges();
    safeWriteStorage(D05_CHANNEL_CHANGES_STORAGE_KEY, [record, ...list]);
    return { data: record, source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

/**
 * 审批项目渠道变更申请（通过后原子回写项目关联渠道）
 * POST /api/v1/sales/channel-changes/:changeId/review
 */
export async function reviewProjectChannelChange(
  changeId: string,
  decision: 'APPROVED' | 'REJECTED',
  reviewer = '销售总监'
): Promise<SalesApiResult<ProjectChannelChangeRecord | null>> {
  const list = listProjectChannelChanges();
  const target = list.find((c) => c.id === changeId);
  const nowStr = getTodayStr();

  const applyLocal = (): ProjectChannelChangeRecord | null => {
    if (!target) return null;
    const updated: ProjectChannelChangeRecord = {
      ...target,
      status: decision,
      reviewedBy: reviewer,
      reviewedAt: nowStr,
    };
    const nextList = list.map((c) => (c.id === changeId ? updated : c));
    safeWriteStorage(D05_CHANNEL_CHANGES_STORAGE_KEY, nextList);
    if (decision === 'APPROVED') {
      saveProjectChannelMeta(target.projectId, {
        channelId: target.toChannelId,
        channelName: target.toChannelId ? target.toChannelName : '',
        channelLevel: target.toChannelId ? target.toChannelLevel : '',
      });
    }
    return updated;
  };

  if (API_MODE !== 'remote') {
    return { data: applyLocal(), source: 'mock' };
  }

  try {
    await request<unknown>(SALES_PROJECT_ENDPOINTS.reviewChannelChange(changeId), {
      method: 'POST',
      body: JSON.stringify({ status: decision, reviewer }),
    });
    return { data: applyLocal(), source: 'remote' };
  } catch (err) {
    return { data: applyLocal(), source: 'fallback', fallbackReason: getErrorMessage(err) };
  }
}

export const salesProjectApi = {
  listLeads,
  createLead,
  claimLead,
  addLeadComment,
  convertLeadToProject,
  queryProjectsBoard,
  createProject,
  quickUpdateProjectStrategy,
  getUnifiedSalesFunnel,
  getStageStagnationAlerts,
  getProjectAnalysis,
  getProjectReportOverview,
  urgeProject,
  requestProjectChannelChange,
  reviewProjectChannelChange,
};

export async function saveProjectFields(id: string, patch: Partial<ProjectRecord>) {
  const { driver, background, riskDetail, strategyPlan, nextPlan, expectedSignDate, riskType,
    forecastMonth, forecastBucket, forecastAmountWan, coachCriteriaChecks, decisionChainSelection,
    deliveryPreReviews, pocMeetings, evidenceFiles, reviewGates } = patch;
  const collaboration = {
    forecastMonth, forecastBucket, forecastAmountWan, coachCriteriaChecks, decisionChainSelection,
    deliveryPreReviews, pocMeetings, evidenceFiles,
    handoverSigned: reviewGates?.handoverSigned,
    handoverClientGoal: reviewGates?.handoverClientGoal,
    handoverSolutionBoundary: reviewGates?.handoverSolutionBoundary,
    handoverPocConclusion: reviewGates?.handoverPocConclusion,
  };
  const res = await request<NormalizedProjectRecord>(SALES_PROJECT_ENDPOINTS.projectById(id), {
    method: 'PATCH',
    body: JSON.stringify({
      driver, background, riskDetail, strategyPlan, nextPlan, expectedSignDate, riskType,
      collaboration: Object.values(collaboration).some((v) => v !== undefined) ? collaboration : undefined,
    }),
  });
  if (res.data?.id !== id) throw new Error('未收到更新后的项目');
  return normalizeProjectDto(res.data);
}

// 产品线沿用设备行。已有数量不变，金额须能折算为精确到分的单价。
export async function saveProjectLines(project: ProjectRecord, lines: ProjectProductLine[]) {
  const items = lines.map((line) => {
    const original = project.items?.find((item) => item.id === line.id);
    const qty = original?.qty || 1;
    const cents = Math.round(line.amountWan * 1_000_000);
    if (!Number.isSafeInteger(cents) || cents < 0 || cents % qty !== 0 || (original?.isGift && cents !== 0)) {
      throw new RangeError(original?.isGift ? '赠品金额应为零' : '金额需能按设备数量均分到分');
    }
    return {
      ...original,
      brand: line.brand || project.brand,
      model: original?.model || line.productLine,
      productName: line.productLine.trim(),
      ownerGroup: line.ownerGroup,
      salesScene: line.salesScene,
      qty,
      unitPrice: original?.isGift ? original.unitPrice : cents / qty / 100,
    };
  });
  const res = await request<NormalizedProjectRecord>(SALES_PROJECT_ENDPOINTS.projectById(project.id), {
    method: 'PATCH', body: JSON.stringify({ items }),
  });
  if (res.data?.id !== project.id || res.data.items?.length !== lines.length) throw new Error('设备明细未更新');
  const { productLines, expectedAmount, brand, vendorBrands, priceApproved, items: saved } = normalizeProjectDto(res.data);
  return { productLines, expectedAmount, brand, vendorBrands, priceApproved, items: saved };
}
