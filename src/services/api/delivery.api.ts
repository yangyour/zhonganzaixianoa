import { normalizeVendorName } from '@/components/common/VendorLogo';
import { computeDeliveryGrade, IRON_DELIVERY_KCP_LIST } from '@/config/salesSevenSteps';
import { DELIVERY_CHECK_LABELS, INITIAL_HUB_DATA } from '@/mock/hubSeedData';
import { API_MODE, request } from '@/services/http';
import type {
  DeliveryGradeLevel,
  DeliveryKcpGates,
  HubRow,
  PmpRiskLog,
  PmpStakeholder,
} from '@/types/oa';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';

/* ============================================================================
 * M11 · PMP 7 步项目交付与 POC 测试工作台 + 服务效能分析 双模 API（mock | remote）
 * ========================================================================== */

export type PmpHubType = 'projectDelivery' | 'projectTest';
export type KcpGateCode = keyof DeliveryKcpGates;
export type DataSourceMode = 'remote' | 'mock' | 'fallback';

export const PMP_STEPS = ['启动', '执行', '收尾', '复核', '推送', '评价', '完成'] as const;
export type PmpStepName = (typeof PMP_STEPS)[number];

export interface PmpChecklistItemDef {
  key: string;
  phase: '1.启动' | '2.执行' | '3.收尾';
  label: string;
  kcpCode?: KcpGateCode;
}

export const PMP_DELIVERY_CHECK_ITEMS: readonly PmpChecklistItemDef[] = [
  { key: 'kickoffMeeting', phase: '1.启动', label: '召开内外部项目启动会并明确范围边界（KCP1）', kcpCode: 'kcp1' },
  { key: 'stakeholderNotified', phase: '1.启动', label: '群发干系人启动会纪要、排期并建保障群' },
  { key: 'topoUploaded', phase: '1.启动', label: '核对现网拓扑图与实施方案并归档' },
  { key: 'hldReviewed', phase: '2.执行', label: '完成详细建设方案评审与闭环（KCP2）', kcpCode: 'kcp2' },
  { key: 'hardwareArrived', phase: '2.执行', label: '硬件/授权到货开箱与 SN 验货签收' },
  { key: 'envReady', phase: '2.执行', label: '客户机房供电、网络与安全策略就绪' },
  { key: 'rackMounted', phase: '2.执行', label: '核心设备上架加电与管理口连通测试' },
  { key: 'configBaseline', phase: '2.执行', label: '实施配置与安全基线核查通过' },
  { key: 'cutoverVerified', phase: '2.执行', label: '核心业务上线与切换验证通过' },
  { key: 'clientTrained', phase: '2.执行', label: '完成客户管理员操作培训与应急手册移交' },
  { key: 'outcomeSelfCheck', phase: '3.收尾', label: '完成上线成效自检并确认达成目标（KCP3）', kcpCode: 'kcp3' },
  { key: 'completionReport', phase: '3.收尾', label: '提交竣工报告、拓扑文档与 SN 资产清册' },
  { key: 'supportHandover', phase: '3.收尾', label: '移交 400 客服与企微维保保障通道' },
  { key: 'acceptanceSigned', phase: '3.收尾', label: '价值认可 1 个月内客户终验签字（KCP4）', kcpCode: 'kcp4' },
];

export const PMP_TEST_CHECK_ITEMS: readonly PmpChecklistItemDef[] = [
  { key: 'kickoffMeeting', phase: '1.启动', label: '召开测试启动会并确认验证目标' },
  { key: 'stakeholderNotified', phase: '1.启动', label: '确认客户测试环境、接口人与样机发运' },
  { key: 'topoUploaded', phase: '1.启动', label: '输出测试接入拓扑与回退预案' },
  { key: 'hardwareArrived', phase: '2.执行', label: '测试样机/云授权就绪并完成初始化部署' },
  { key: 'envReady', phase: '2.执行', label: '完成测试环境与策略接入配置' },
  { key: 'configBaseline', phase: '2.执行', label: '逐项执行核心功能与性能压测用例' },
  { key: 'cutoverVerified', phase: '2.执行', label: '召开测试中期复盘并补齐验证短板' },
  { key: 'outcomeSelfCheck', phase: '3.收尾', label: '整理功能与性能实测对比报告' },
  { key: 'completionReport', phase: '3.收尾', label: '提交正式测试报告并汇报评审' },
  { key: 'acceptanceSigned', phase: '3.收尾', label: '获取客户认可签字并安排样机退库' },
];

export const PMP_REVIEW_DIMENSIONS = ['及时性', '推荐度', '解决问题', '专业技能', '服务态度'] as const;

export const PMP_EXEC_SWITCHES: readonly {
  key: 'rackMounted' | 'reqDelivered' | 'bizVerified' | 'clientTrained' | 'supportNotified' | 'reviewApproved';
  label: string;
}[] = [
  { key: 'rackMounted', label: '设备上架通电' },
  { key: 'reqDelivered', label: '核心需求实现' },
  { key: 'bizVerified', label: '客户业务验证' },
  { key: 'clientTrained', label: '客户操作培训' },
  { key: 'supportNotified', label: '服务通路交接' },
  { key: 'reviewApproved', label: '内部质量复核' },
];

export const DELIVERY_API_ENDPOINTS = {
  orders: '/delivery/orders',
  orderById: (id: string) => `/delivery/orders/${encodeURIComponent(id)}`,
  checklist: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/checklist`,
  checklistToggle: (id: string, key: string) =>
    `/delivery/orders/${encodeURIComponent(id)}/checklist/${encodeURIComponent(key)}`,
  kcp: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/kcp`,
  kcpToggle: (id: string, kcpCode: string) =>
    `/delivery/orders/${encodeURIComponent(id)}/kcp/${encodeURIComponent(kcpCode)}`,
  advanceStage: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/advance`,
  notifyStakeholders: (id: string) =>
    `/delivery/orders/${encodeURIComponent(id)}/stakeholders/notify`,
  risks: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/risks`,
  techLead: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/tech-lead`,
  review: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/review`,
  manDays: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/man-days`,
  reviewApproval: (id: string) =>
    `/workflows/delivery-orders/${encodeURIComponent(id)}/approval`,
  workflowInstances: '/workflows/instances',
  publicRules: '/rules/public/delivery',
  analytics: '/delivery/analytics',
} as const;

export type PmpRiskLevel = PmpRiskLog['level'] | '阻塞风险';

export interface DeliveryChecklistRuleItem {
  key: string;
  stage: '启动' | '执行' | '收尾';
  label: string;
  required: boolean;
}

export interface DeliveryRuleSet {
  kcpRequiredGrades: string[];
  gradeThresholdsWan: { ss: number; s: number; a: number };
  requireReviewApprovalBeforePush: boolean;
  riskNoticeTitles: string[];
  deliveryChecklist: DeliveryChecklistRuleItem[];
  testChecklist: DeliveryChecklistRuleItem[];
}

export interface DeliveryApprovalStatus {
  orderId: string;
  orderNo: string;
  pmpStage: string;
  workflowId?: string;
  approvalStatus: '' | 'RUNNING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | string;
  approvalUpdatedAt?: string;
}

export const DELIVERY_RULE_STORAGE_KEY = 'zhonganoa_rule_set_delivery_v1';
const MOCK_DELIVERY_APPROVAL_STORAGE_KEY = 'zhonganoa_mock_delivery_approvals_v1';

function phaseToRuleStage(phase: PmpChecklistItemDef['phase']): DeliveryChecklistRuleItem['stage'] {
  if (phase === '1.启动') return '启动';
  if (phase === '2.执行') return '执行';
  return '收尾';
}

function ruleStageToPhase(stage: DeliveryChecklistRuleItem['stage']): PmpChecklistItemDef['phase'] {
  if (stage === '启动') return '1.启动';
  if (stage === '执行') return '2.执行';
  return '3.收尾';
}

export const DEFAULT_DELIVERY_RULE_SET: DeliveryRuleSet = {
  kcpRequiredGrades: ['SS', 'S', 'A'],
  gradeThresholdsWan: { ss: 200, s: 100, a: 50 },
  requireReviewApprovalBeforePush: true,
  riskNoticeTitles: ['交付经理', '技术总监', '销售经理'],
  deliveryChecklist: PMP_DELIVERY_CHECK_ITEMS.map((item) => ({
    key: item.key,
    stage: phaseToRuleStage(item.phase),
    label: item.label,
    required: true,
  })),
  testChecklist: PMP_TEST_CHECK_ITEMS.map((item) => ({
    key: item.key,
    stage: phaseToRuleStage(item.phase),
    label: item.label,
    required: true,
  })),
};

export function normalizeDeliveryRuleSet(raw: unknown): DeliveryRuleSet {
  const source =
    raw && typeof raw === 'object' && 'payload' in raw && (raw as { payload?: unknown }).payload && typeof (raw as { payload?: unknown }).payload === 'object'
      ? ((raw as { payload: Record<string, unknown> }).payload)
      : (raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {});

  const kcpRequiredGrades = Array.isArray(source.kcpRequiredGrades)
    ? source.kcpRequiredGrades.map(String).filter((g) => ['SS', 'S', 'A', '标准'].includes(g))
    : DEFAULT_DELIVERY_RULE_SET.kcpRequiredGrades;

  const rawThresholds =
    source.gradeThresholdsWan && typeof source.gradeThresholdsWan === 'object'
      ? (source.gradeThresholdsWan as Record<string, unknown>)
      : {};
  const ss = Number(rawThresholds.ss);
  const s = Number(rawThresholds.s);
  const a = Number(rawThresholds.a);

  const parseChecklist = (
    val: unknown,
    fallback: DeliveryChecklistRuleItem[]
  ): DeliveryChecklistRuleItem[] => {
    if (!Array.isArray(val) || val.length === 0) return fallback;
    const mapped = val
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => {
        const fb = fallback[idx];
        const stageRaw = String(item.stage || fb?.stage || '执行');
        const stage: DeliveryChecklistRuleItem['stage'] =
          stageRaw === '启动' || stageRaw === '执行' || stageRaw === '收尾' ? stageRaw : '执行';
        return {
          key: String(item.key || fb?.key || `item_${idx + 1}`),
          stage,
          label: String(item.label || fb?.label || '').trim() || fb?.label || `检查项 ${idx + 1}`,
          required: typeof item.required === 'boolean' ? item.required : true,
        };
      });
    return mapped.length > 0 ? mapped : fallback;
  };

  return {
    kcpRequiredGrades: kcpRequiredGrades.length > 0 ? kcpRequiredGrades : DEFAULT_DELIVERY_RULE_SET.kcpRequiredGrades,
    gradeThresholdsWan: {
      ss: Number.isFinite(ss) && ss > 0 ? ss : DEFAULT_DELIVERY_RULE_SET.gradeThresholdsWan.ss,
      s: Number.isFinite(s) && s > 0 ? s : DEFAULT_DELIVERY_RULE_SET.gradeThresholdsWan.s,
      a: Number.isFinite(a) && a > 0 ? a : DEFAULT_DELIVERY_RULE_SET.gradeThresholdsWan.a,
    },
    requireReviewApprovalBeforePush:
      typeof source.requireReviewApprovalBeforePush === 'boolean'
        ? source.requireReviewApprovalBeforePush
        : DEFAULT_DELIVERY_RULE_SET.requireReviewApprovalBeforePush,
    riskNoticeTitles: Array.isArray(source.riskNoticeTitles)
      ? source.riskNoticeTitles.map((v) => String(v).trim()).filter(Boolean)
      : DEFAULT_DELIVERY_RULE_SET.riskNoticeTitles,
    deliveryChecklist: parseChecklist(source.deliveryChecklist, DEFAULT_DELIVERY_RULE_SET.deliveryChecklist),
    testChecklist: parseChecklist(source.testChecklist, DEFAULT_DELIVERY_RULE_SET.testChecklist),
  };
}

export async function getPublicDeliveryRules(signal?: AbortSignal): Promise<DeliveryRuleSet> {
  if (API_MODE !== 'remote') {
    try {
      const saved = localStorage.getItem(DELIVERY_RULE_STORAGE_KEY);
      if (saved) return normalizeDeliveryRuleSet(JSON.parse(saved));
    } catch {
      // ignore localStorage parse error
    }
    return DEFAULT_DELIVERY_RULE_SET;
  }
  try {
    const res = await request<unknown>(DELIVERY_API_ENDPOINTS.publicRules, {
      method: 'GET',
      signal,
    });
    return normalizeDeliveryRuleSet(res.data);
  } catch (err) {
    if (isAbortError(err)) throw err;
    return DEFAULT_DELIVERY_RULE_SET;
  }
}

function readMockDeliveryApprovals(): Record<string, DeliveryApprovalStatus> {
  try {
    const raw = localStorage.getItem(MOCK_DELIVERY_APPROVAL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, DeliveryApprovalStatus>) : {};
  } catch {
    return {};
  }
}

function writeMockDeliveryApprovals(map: Record<string, DeliveryApprovalStatus>): void {
  try {
    localStorage.setItem(MOCK_DELIVERY_APPROVAL_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export async function getDeliveryReviewApproval(
  orderId: string,
  signal?: AbortSignal
): Promise<DeliveryApprovalStatus> {
  if (API_MODE !== 'remote') {
    const map = readMockDeliveryApprovals();
    return (
      map[orderId] || {
        orderId,
        orderNo: orderId,
        pmpStage: '复核',
        approvalStatus: '',
      }
    );
  }
  const res = await request<DeliveryApprovalStatus>(
    DELIVERY_API_ENDPOINTS.reviewApproval(orderId),
    { method: 'GET', signal }
  );
  return {
    orderId: res.data?.orderId || orderId,
    orderNo: res.data?.orderNo || '',
    pmpStage: res.data?.pmpStage || '',
    workflowId: res.data?.workflowId || '',
    approvalStatus: res.data?.approvalStatus || '',
    approvalUpdatedAt: res.data?.approvalUpdatedAt,
  };
}

export async function startDeliveryReviewApproval(
  order: Pick<HubRow, 'id' | 'code' | 'title' | 'customer'>
): Promise<DeliveryApprovalStatus> {
  if (API_MODE !== 'remote') {
    const next: DeliveryApprovalStatus = {
      orderId: order.id,
      orderNo: order.code,
      pmpStage: '复核',
      workflowId: `WF-DEL-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      approvalStatus: 'RUNNING',
      approvalUpdatedAt: new Date().toISOString(),
    };
    const map = readMockDeliveryApprovals();
    map[order.id] = next;
    writeMockDeliveryApprovals(map);
    return next;
  }

  const res = await request<{ id?: string; status?: string }>(
    DELIVERY_API_ENDPOINTS.workflowInstances,
    {
      method: 'POST',
      body: JSON.stringify({
        templateCode: 'wf_delivery',
        title: `${order.title || order.code} 交付复核审批`,
        relatedBizType: 'delivery',
        relatedBizId: order.id,
        formData: {
          orderCode: order.code,
          customerName: order.customer,
        },
      }),
    }
  );
  return {
    orderId: order.id,
    orderNo: order.code,
    pmpStage: '复核',
    workflowId: res.data?.id || '',
    approvalStatus: res.data?.status || 'RUNNING',
    approvalUpdatedAt: new Date().toISOString(),
  };
}

/* ============================================================================
 * 类型定义
 * ========================================================================== */

export interface PmpChecklistSummary {
  done: number;
  pending: number;
  total: number;
  pct: number;
  nextPending: PmpChecklistItemDef | null;
}

export interface ListPmpOrdersFilters {
  serviceMode?: string;
  stage?: string;
  onlyIron?: boolean;
  onlyRisk?: boolean;
  grade?: DeliveryGradeLevel | '全部';
  keyword?: string;
}

export interface PmpOrdersMetrics {
  total: number;
  doneCount: number;
  activeRisks: number;
  avgChecklistPct: number;
  avgDoneCount: number;
  avgScore: string;
}

export interface ListPmpOrdersResult {
  items: HubRow[];
  allItems?: HubRow[];
  metrics: PmpOrdersMetrics;
  stageCounts: Record<string, number>;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface ToggleChecklistItemResult {
  id: string;
  key: string;
  checked: boolean;
  pmpChecks: Record<string, boolean>;
  kcpGates?: DeliveryKcpGates;
  deliveryChecks?: boolean[];
  valueConfirmedAt?: string;
  progress: number;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface ToggleKcpGateResult {
  id: string;
  kcpCode: KcpGateCode;
  passed: boolean;
  kcpGates: DeliveryKcpGates;
  pmpChecks: Record<string, boolean>;
  deliveryChecks?: boolean[];
  valueConfirmedAt?: string;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface AdvancePmpStageResult {
  ok: boolean;
  id: string;
  fromStage: string;
  toStage?: string;
  progress?: number;
  isFinal?: boolean;
  blockedBy?: 'kcp' | 'deliveryChecks' | 'terminal';
  missingKcpCode?: string;
  missingKcpTitle?: string;
  missingDocs?: string[];
  message: string;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface NotifyStakeholdersPayload {
  hub?: PmpHubType;
  mode?: HubRow['pmpMeetingMode'];
  location?: string;
  startDate?: string;
  endDate?: string;
  stakeholderIds?: string[];
  subject?: string;
  currentRow?: HubRow;
}

export interface NotifyStakeholdersResult {
  id: string;
  notifiedCount: number;
  sentAt: string;
  stakeholders: PmpStakeholder[];
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface ReportPmpRiskPayload {
  hub?: PmpHubType;
  level: PmpRiskLevel;
  title: string;
  impactDays: number;
  owner: string;
}

export interface ReportPmpRiskResult {
  id: string;
  risk: PmpRiskLog;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface AssignTechLeadResult {
  id: string;
  techLeadId: string;
  techLeadName: string;
  assignedAt: string;
  source: DataSourceMode;
  fallbackReason?: string;
}

export interface CustomerReviewScoreItem {
  label: string;
  score: number;
}

export interface SubmitCustomerReviewResult {
  id: string;
  scores: CustomerReviewScoreItem[];
  avgScore: number;
  warrantyStart: string;
  warrantyEnd: string;
  submittedAt: string;
  source: DataSourceMode;
  fallbackReason?: string;
}

export type AnalyticsTimeRange = '6m' | 'quarter' | '12m';
export type AnalyticsServiceScope = '全部' | '我司服务' | '原厂服务' | '第三方服务';

export interface DeliveryServiceAnalyticsParams {
  range?: AnalyticsTimeRange;
  serviceMode?: AnalyticsServiceScope;
}

export interface DeliveryMatrixRow {
  key: string;
  name: string;
  color: string;
  vals: number[];
  total: number;
  momPct: number;
}

export interface ServiceIssueTypeItem {
  name: string;
  value: number;
  sharePct: number;
  avgHours: number;
  firstFixRate: number;
  color: string;
}

export interface ProductLineEfficiencyItem {
  brand: string;
  deliveryCount: number;
  ticketCount: number;
  avgClosureHours: number;
  firstFixRate: number;
  satisfaction: number;
}

export interface DeliveryServiceAnalyticsData {
  range: AnalyticsTimeRange;
  serviceMode: AnalyticsServiceScope;
  months: string[];
  summary: {
    totalServices: number;
    momGrowthPct: number;
    firstPassAcceptanceRate: number;
    deliveryCompletedCount: number;
    deliveryTotalCount: number;
    avgClosureHours: number;
    slaComplianceRate: number;
    avgSatisfaction: number;
    totalTickets: number;
  };
  trendSeries: {
    delivery: number[];
    pocTest: number[];
    inspection: number[];
    ticket400: number[];
    techExchange: number[];
  };
  matrixRows: DeliveryMatrixRow[];
  orderStats?: { reviewCount: number; activeRisks: number };
  issueTypes: ServiceIssueTypeItem[];
  productLines: ProductLineEfficiencyItem[];
  source: DataSourceMode;
  fallbackReason?: string;
}

/* ============================================================================
 * Go 后端 DTO 类型定义与适配器
 * ========================================================================== */

interface BackendDeliveryRiskDto {
  id: string;
  orderId?: string;
  riskLevel?: string;
  description?: string;
  impactDays?: number;
  owner?: string;
  mitigationPlan?: string;
  resolved?: boolean;
  reportedBy?: string;
  createdAt?: string;
}

interface BackendDeliveryReviewDto {
  id: string;
  orderId?: string;
  timeliness: number;
  recommendation: number;
  problemSolving: number;
  expertise: number;
  attitude: number;
  avgScore: number;
  comment?: string;
  createdAt?: string;
}

interface BackendDeliveryStakeholderDto {
  id: string;
  orderId?: string;
  batchId?: string;
  name: string;
  email: string;
  sentBy?: string;
  status?: string;
  createdAt?: string;
}

interface BackendDeliveryOrderDto {
  id: string;
  orderNo: string;
  orderType: 'DELIVERY' | 'POC_TEST' | string;
  projectId?: string;
  contractId?: string;
  customerId?: string;
  customerName: string;
  contractAmount?: number | string;
  isIronTriangle?: boolean;
  serviceProviderType?: string;
  techLeadId?: string;
  techLeadName?: string;
  collaborators?: string[];
  handoverSummary?: Record<string, string>;
  gradeLevel?: string;
  pmpStage?: string;
  ownerId?: string;
  ownerName?: string;
  deptId?: string;
  title?: string;
  vendorBrand?: string;
  brand?: string;
  checklist?: Record<string, boolean>;
  kcpGates?: Record<string, boolean>;
  actualManDays?: number;
  budgetManDays?: number;
  createdAt?: string;
  updatedAt?: string;
  risks?: BackendDeliveryRiskDto[];
  review?: BackendDeliveryReviewDto | null;
  stakeholders?: BackendDeliveryStakeholderDto[];
}

interface BackendMonthlyStatDto {
  month: string;
  orderType: string;
  total: number;
  completed: number;
  activeRisks: number;
  reviewCount: number;
  avgScore: number;
}

const VALID_GRADES = new Set<DeliveryGradeLevel>(['SS', 'S', 'A', '标准']);

function safeNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function hubToBackendOrderType(hub: PmpHubType): 'DELIVERY' | 'POC_TEST' {
  return hub === 'projectDelivery' ? 'DELIVERY' : 'POC_TEST';
}

function shortCustomerName(name: string): string {
  return name
    .replace(/^(深圳市|广州市|上海市|北京市|珠海市|东莞市)/, '')
    .replace(/(生物医疗电子|科技产业集团|数据技术|网络技术|信息技术|微电子|电子|科技|技术|集团|控股|股份)?有限公司$/, '')
    .trim() || name;
}

function inferBrandFromOrder(dto: BackendDeliveryOrderDto): string | undefined {
  const explicit = dto.vendorBrand || dto.brand || dto.handoverSummary?.brand;
  if (explicit) return normalizeVendorName(explicit) || explicit;
  const hay = `${dto.title || ''} ${dto.projectId || ''} ${dto.handoverSummary?.clientGoal || ''} ${dto.handoverSummary?.solutionBoundary || ''}`;
  const lower = hay.toLowerCase();
  if (lower.includes('深信服') || lower.includes('sangfor') || lower.includes('零信任') || lower.includes('atrust') || lower.includes('hci')) {
    return '深信服';
  }
  if (lower.includes('华为') || lower.includes('huawei') || lower.includes('wi-fi')) return '华为';
  if (lower.includes('ip-guard') || lower.includes('ipg')) return 'IP-guard';
  if (lower.includes('长亭') || lower.includes('雷池') || lower.includes('waf')) return '长亭';
  if (lower.includes('天融信')) return '天融信';
  if (lower.includes('安恒')) return '安恒';
  if (lower.includes('华三') || lower.includes('h3c')) return '华三';
  if (lower.includes('文亭')) return '文亭';
  return undefined;
}

function mapBackendRiskToLog(r: BackendDeliveryRiskDto): PmpRiskLog {
  const level: PmpRiskLevel =
    r.riskLevel === '阻塞风险'
      ? '阻塞风险'
      : r.riskLevel === '中风险'
      ? '中风险'
      : r.riskLevel === '一般关注'
      ? '一般关注'
      : '高风险';
  const desc = (r.description || '').trim();
  const plan = (r.mitigationPlan || '').trim();
  return {
    id: r.id,
    level: level as PmpRiskLog['level'],
    title: plan ? `${desc}（应对：${plan}）` : desc || '待核查交付风险',
    impactDays: r.impactDays ?? 0,
    owner: r.owner ?? '',
    status: r.resolved ? '已化解' : '跟进中',
    createdAt: (r.createdAt || '').slice(0, 10) || getTodayStr(),
  };
}

function mapBackendStakeholders(list?: BackendDeliveryStakeholderDto[]): PmpStakeholder[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  const byEmail = new Map<string, PmpStakeholder>();
  for (const st of list) {
    const email = (st.email || '').trim();
    const key = (email || st.id).toLowerCase();
    const isInternal = email.toLowerCase().includes('zhonganoa');
    byEmail.set(key, {
      id: st.id,
      side: isInternal ? '内部' : '客户',
      role: isInternal ? '内部干系人' : '客户接口人',
      name: st.name || '干系人',
      title: isInternal ? '实施协作' : '项目干系人',
      phone: '-',
      email: email || '-',
      notified: st.status === 'queued',
    });
  }
  return Array.from(byEmail.values());
}

function isBackendOrderDto(raw: unknown): raw is BackendDeliveryOrderDto {
  return Boolean(
    raw &&
      typeof raw === 'object' &&
      ('orderNo' in raw || 'pmpStage' in raw || 'orderType' in raw)
  );
}

export function mapBackendOrderToHubRow(
  raw: BackendDeliveryOrderDto | HubRow,
  hub: PmpHubType
): HubRow {
  if (!isBackendOrderDto(raw)) {
    return raw;
  }
  const dto = raw;
  const resolvedHub: PmpHubType =
    dto.orderType === 'POC_TEST' ? 'projectTest' : dto.orderType === 'DELIVERY' ? 'projectDelivery' : hub;
  const isDelivery = resolvedHub === 'projectDelivery';
  const customerName = dto.customerName || '-';
  const shortCus = shortCustomerName(customerName);
  const hs = dto.handoverSummary || {};
  const goal = (hs.clientGoal || '').trim();
  const title =
    (dto.title || hs.title || '').trim() ||
    (goal
      ? `${shortCus} · ${goal}`
      : `${shortCus} ${isDelivery ? '项目交付实施' : '产品测试验证'}`);

  const parsedAmount =
    typeof dto.contractAmount === 'number'
      ? dto.contractAmount
      : typeof dto.contractAmount === 'string' && dto.contractAmount.trim() !== '' && dto.contractAmount !== '***'
      ? Number(dto.contractAmount)
      : undefined;
  const amount =
    parsedAmount !== undefined && Number.isFinite(parsedAmount) && parsedAmount > 0
      ? parsedAmount
      : undefined;

  const gradeLevel: DeliveryGradeLevel =
    dto.gradeLevel && VALID_GRADES.has(dto.gradeLevel as DeliveryGradeLevel)
      ? (dto.gradeLevel as DeliveryGradeLevel)
      : computeDeliveryGrade(amount || 0, Boolean(dto.isIronTriangle));

  if (dto.budgetManDays !== undefined || dto.actualManDays !== undefined) {
    deliveryManDaysCache.set(dto.id, {
      budgetManDays: Math.max(0, safeNum(dto.budgetManDays, getDefaultBudgetManDays(gradeLevel))),
      actualManDays: Math.max(0, safeNum(dto.actualManDays, 0)),
    });
  }

  const pmpChecks: Record<string, boolean> = { ...(dto.checklist || {}) };
  const kcpGates: DeliveryKcpGates = {
    kcp1: Boolean(dto.kcpGates?.kcp1),
    kcp2: Boolean(dto.kcpGates?.kcp2),
    kcp3: Boolean(dto.kcpGates?.kcp3),
    kcp4: Boolean(dto.kcpGates?.kcp4),
  };

  const status = PMP_STEPS.includes((dto.pmpStage || '') as PmpStepName)
    ? (dto.pmpStage as PmpStepName)
    : '启动';

  const summary = summarizePmpChecklist({ pmpChecks }, resolvedHub);
  const progress = status === '完成' ? 100 : Math.min(98, Math.max(15, summary.pct));

  const techOwner = (dto.techLeadName || hs.deliveryOwner || hs.preSalesOwner || '').trim() || undefined;
  const owner =
    (dto.ownerName || hs.deliveryOwner || dto.techLeadName || hs.preSalesOwner || hs.salesOwner || '').trim() ||
    (dto.ownerId && !dto.ownerId.startsWith('user:') ? dto.ownerId : '交付经理');

  const hasHandover = Boolean(hs.clientGoal || hs.solutionBoundary || hs.pocConclusion);
  const handoverSummary = hasHandover
    ? {
        clientGoal: hs.clientGoal || '-',
        solutionBoundary: hs.solutionBoundary || '-',
        pocConclusion: hs.pocConclusion || '已完成测试验证并进入实施',
        salesOwner: hs.salesOwner || '-',
        preSalesOwner: hs.preSalesOwner || techOwner || '-',
        deliveryOwner: hs.deliveryOwner || techOwner || owner,
        signedAt: hs.signedAt || (dto.createdAt || '').slice(0, 10) || undefined,
      }
    : undefined;

  const pmpRisks = Array.isArray(dto.risks)
    ? dto.risks.map(mapBackendRiskToLog)
    : [];

  const pmpStakeholders = mapBackendStakeholders(dto.stakeholders);

  const review = dto.review;
  const pmpReviewScore =
    review && Number.isFinite(Number(review.avgScore)) && Number(review.avgScore) > 0
      ? Number(Number(review.avgScore).toFixed(2))
      : undefined;
  const pmpReviewScores = review
    ? [
        { label: '及时性', score: safeNum(review.timeliness, 5) },
        { label: '推荐度', score: safeNum(review.recommendation, 5) },
        { label: '解决问题', score: safeNum(review.problemSolving, 5) },
        { label: '专业技能', score: safeNum(review.expertise, 5) },
        { label: '服务态度', score: safeNum(review.attitude, 5) },
      ]
    : undefined;

  const deliveryChecks: boolean[] = [
    Boolean(pmpChecks.kickoffMeeting),
    Boolean(pmpChecks.hardwareArrived),
    Boolean(pmpChecks.cutoverVerified || pmpChecks.completionReport),
    Boolean(pmpChecks.acceptanceSigned || kcpGates.kcp4),
  ];

  const date = (dto.createdAt || '').slice(0, 10) || getTodayStr();
  const extraParts = [
    hs.solutionBoundary ? hs.solutionBoundary : '',
    dto.contractId ? `关联合同 ${dto.contractId}` : '',
  ].filter(Boolean);

  return {
    id: dto.id,
    code: dto.orderNo || dto.id,
    title,
    customer: customerName,
    owner,
    pmpTechOwner: techOwner,
    pmpMeetingMode: hs.pmpMeetingMode as HubRow['pmpMeetingMode'],
    pmpMeetingLocation: hs.pmpMeetingLocation,
    pmpStartDate: hs.pmpStartDate,
    pmpEndDate: hs.pmpEndDate,
    amount,
    status,
    subGroup: dto.serviceProviderType || '我司服务',
    brand: inferBrandFromOrder(dto),
    progress,
    date,
    extra: extraParts.length > 0 ? extraParts.join(' · ') : undefined,
    linkedContractCode: dto.contractId || undefined,
    linkedProjectId: dto.projectId || undefined,
    isIronTriangle: Boolean(dto.isIronTriangle),
    deliveryGrade: isDelivery ? gradeLevel : undefined,
    kcpGates,
    handoverSummary,
    deliveryChecks: isDelivery ? deliveryChecks : undefined,
    pmpChecks,
    pmpRisks,
    pmpStakeholders,
    pmpReviewScore,
    pmpReviewScores,
  };
}

function getRequiredChecklistKeysForStage(hub: PmpHubType, stage: string): PmpChecklistItemDef[] {
  const phaseMap: Record<string, PmpChecklistItemDef['phase']> = {
    启动: '1.启动',
    执行: '2.执行',
    收尾: '3.收尾',
  };
  const phase = phaseMap[stage];
  if (!phase) return [];
  return getChecklistItemsForHub(hub).filter((item) => item.phase === phase);
}

/* ============================================================================
 * 公共辅助计算
 * ========================================================================== */

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部' && v !== '总览') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function getErrReason(err: unknown): string {
  return err instanceof Error ? err.message : '远程接口暂不可用，已切换本地数据';
}

export function getChecklistItemsForHub(
  hub: PmpHubType,
  ruleSet?: DeliveryRuleSet | null
): readonly PmpChecklistItemDef[] {
  const base = hub === 'projectDelivery' ? PMP_DELIVERY_CHECK_ITEMS : PMP_TEST_CHECK_ITEMS;
  if (!ruleSet) return base;
  const configured =
    hub === 'projectDelivery' ? ruleSet.deliveryChecklist : ruleSet.testChecklist;
  if (!Array.isArray(configured) || configured.length === 0) return base;
  const kcpByKey = new Map(base.map((item) => [item.key, item.kcpCode]));
  return configured
    .filter((item) => item.required !== false)
    .map((item) => ({
      key: item.key,
      phase: ruleStageToPhase(item.stage),
      label: item.label,
      kcpCode: kcpByKey.get(item.key),
    }));
}

export function resolveDeliveryGrade(
  row: Pick<HubRow, 'deliveryGrade' | 'amount' | 'isIronTriangle'>,
  thresholdsWan?: { ss: number; s: number; a: number }
): DeliveryGradeLevel {
  if (thresholdsWan && typeof row.amount === 'number' && row.amount > 0) {
    const wan = row.amount / 10000;
    if (wan >= thresholdsWan.ss) return 'SS';
    if (wan >= thresholdsWan.s) return 'S';
    if (wan >= thresholdsWan.a) return 'A';
    return row.isIronTriangle ? 'A' : '标准';
  }
  if (row.deliveryGrade) return row.deliveryGrade;
  return computeDeliveryGrade(row.amount || 0, Boolean(row.isIronTriangle));
}

export function isKcpRequiredForOrder(
  row: Pick<HubRow, 'deliveryGrade' | 'amount' | 'isIronTriangle'>,
  ruleSet?: DeliveryRuleSet | null
): boolean {
  const grade = resolveDeliveryGrade(row, ruleSet?.gradeThresholdsWan);
  const grades = ruleSet?.kcpRequiredGrades ?? DEFAULT_DELIVERY_RULE_SET.kcpRequiredGrades;
  return Boolean(row.isIronTriangle) || grades.includes(grade);
}

export function summarizePmpChecklist(
  row: Pick<HubRow, 'pmpChecks'>,
  hub: PmpHubType,
  ruleSet?: DeliveryRuleSet | null
): PmpChecklistSummary {
  const items = getChecklistItemsForHub(hub, ruleSet);
  const checks = row.pmpChecks || {};
  let done = 0;
  let nextPending: PmpChecklistItemDef | null = null;
  for (const item of items) {
    if (checks[item.key]) {
      done += 1;
    } else if (!nextPending) {
      nextPending = item;
    }
  }
  const total = items.length;
  const pending = Math.max(0, total - done);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { done, pending, total, pct, nextPending };
}

export function getRequiredKcpForNextStage(
  row: Pick<HubRow, 'status' | 'isIronTriangle' | 'kcpGates' | 'amount' | 'deliveryGrade'>,
  ironEnabled: boolean,
  ruleSet?: DeliveryRuleSet | null
) {
  if (!ironEnabled || !isKcpRequiredForOrder(row, ruleSet)) return null;
  const idx = PMP_STEPS.indexOf(row.status as PmpStepName);
  if (idx < 0 || idx >= PMP_STEPS.length - 1) return null;
  const nextStatus = PMP_STEPS[idx + 1];
  const gate = IRON_DELIVERY_KCP_LIST.find((k) => k.pmpGateBeforeStage === nextStatus);
  if (!gate) return null;
  return {
    gate,
    passed: Boolean(row.kcpGates?.[gate.key]),
  };
}

function computePmpOrdersMetrics(rows: HubRow[], hub: PmpHubType): PmpOrdersMetrics {
  const activeRisks = rows.reduce(
    (sum, r) => sum + (r.pmpRisks || []).filter((rk) => rk.status === '跟进中').length,
    0
  );
  const summaries = rows.map((r) => summarizePmpChecklist(r, hub));
  const avgChecklistPct = rows.length
    ? Math.round(summaries.reduce((sum, s) => sum + s.pct, 0) / rows.length)
    : 0;
  const avgDoneCount = rows.length
    ? Math.round(summaries.reduce((sum, s) => sum + s.done, 0) / rows.length)
    : 0;
  const rated = rows.filter((r) => typeof r.pmpReviewScore === 'number');
  const avgScore = rated.length
    ? (rated.reduce((sum, r) => sum + (r.pmpReviewScore || 0), 0) / rated.length).toFixed(1)
    : '4.8';
  const doneCount = rows.filter((r) => r.status === '完成').length;

  return {
    total: rows.length,
    doneCount,
    activeRisks,
    avgChecklistPct,
    avgDoneCount,
    avgScore,
  };
}

function filterOrdersLocally(
  baseRows: HubRow[],
  hub: PmpHubType,
  filters: ListPmpOrdersFilters
): Omit<ListPmpOrdersResult, 'source' | 'fallbackReason'> {
  const normalized = baseRows.map((row) =>
    hub === 'projectDelivery'
      ? { ...row, deliveryGrade: resolveDeliveryGrade(row) }
      : row
  );

  const stageCounts: Record<string, number> = { 全部: normalized.length };
  for (const step of PMP_STEPS) {
    stageCounts[step] = 0;
  }
  for (const row of normalized) {
    if (stageCounts[row.status] !== undefined) {
      stageCounts[row.status] += 1;
    }
  }

  const kw = filters.keyword?.trim().toLowerCase() || '';
  const items = normalized.filter((r) => {
    if (
      hub === 'projectDelivery' &&
      filters.serviceMode &&
      filters.serviceMode !== '总览' &&
      filters.serviceMode !== '全部' &&
      r.subGroup &&
      r.subGroup !== filters.serviceMode
    ) {
      return false;
    }
    if (hub === 'projectDelivery' && filters.onlyIron && !r.isIronTriangle) {
      return false;
    }
    if (filters.onlyRisk) {
      const hasOpenRisk = (r.pmpRisks || []).some((rk) => rk.status === '跟进中');
      if (!hasOpenRisk) return false;
    }
    if (
      hub === 'projectDelivery' &&
      filters.grade &&
      filters.grade !== '全部' &&
      resolveDeliveryGrade(r) !== filters.grade
    ) {
      return false;
    }
    if (filters.stage && filters.stage !== '全部' && r.status !== filters.stage) {
      return false;
    }
    if (kw) {
      const hit =
        (r.title || '').toLowerCase().includes(kw) ||
        (r.customer || '').toLowerCase().includes(kw) ||
        (r.code || '').toLowerCase().includes(kw) ||
        (r.owner || '').toLowerCase().includes(kw) ||
        (r.pmpTechOwner || '').toLowerCase().includes(kw) ||
        (r.brand || '').toLowerCase().includes(kw);
      if (!hit) return false;
    }
    return true;
  });

  return {
    items,
    allItems: normalized,
    metrics: computePmpOrdersMetrics(normalized, hub),
    stageCounts,
  };
}

/* ============================================================================
 * 1. 查询 PMP 项目交付 / POC 测试单列表
 * GET /api/v1/delivery/orders?type=DELIVERY|POC_TEST
 * ========================================================================== */

export async function listPmpOrders(
  hub: PmpHubType,
  filters: ListPmpOrdersFilters = {},
  options?: { fallbackRows?: HubRow[]; signal?: AbortSignal }
): Promise<ListPmpOrdersResult> {
  const localBase = options?.fallbackRows ?? INITIAL_HUB_DATA[hub];
  const buildLocal = () => filterOrdersLocally(localBase, hub, filters);

  if (API_MODE !== 'remote') {
    return { ...buildLocal(), source: 'mock' };
  }

  const orderType = hubToBackendOrderType(hub);
  const qs = buildQueryString({
    type: orderType,
    serviceMode: filters.serviceMode,
  });
  const res = await request<
    Partial<ListPmpOrdersResult> | (BackendDeliveryOrderDto | HubRow)[]
  >(`${DELIVERY_API_ENDPOINTS.orders}${qs}`, {
    method: 'GET',
    signal: options?.signal,
  });

  if (Array.isArray(res.data)) {
    const scopedRows = res.data.filter(
      (item) => !isBackendOrderDto(item) || !item.orderType || item.orderType === orderType
    );
    const adapted = scopedRows.map((item) => mapBackendOrderToHubRow(item, hub));
    return { ...filterOrdersLocally(adapted, hub, filters), source: 'remote' };
  }
  if (res.data?.items && Array.isArray(res.data.items)) {
    const adapted = (res.data.items as (BackendDeliveryOrderDto | HubRow)[]).map((item) =>
      mapBackendOrderToHubRow(item, hub)
    );
    return { ...filterOrdersLocally(adapted, hub, filters), source: 'remote' };
  }
  throw new Error('未收到交付清单');
}

/* ============================================================================
 * 2. 勾选 / 取消 PMP 执行核对项
 * POST /api/v1/delivery/orders/:id/checklist
 * ========================================================================== */

export async function toggleChecklistItem(
  id: string,
  key: string,
  options?: { hub?: PmpHubType; currentRow?: HubRow; checked?: boolean }
): Promise<ToggleChecklistItemResult> {
  const hub: PmpHubType = options?.hub ?? 'projectDelivery';
  const row = options?.currentRow;
  const nextChecked =
    typeof options?.checked === 'boolean'
      ? options.checked
      : !Boolean(row?.pmpChecks?.[key]);

  const computeLocal = (
    overrideChecks?: Record<string, boolean>,
    syncKcpInMock = API_MODE !== 'remote'
  ): Omit<ToggleChecklistItemResult, 'source' | 'fallbackReason'> => {
    const pmpChecks = overrideChecks
      ? { ...overrideChecks }
      : { ...(row?.pmpChecks || {}), [key]: nextChecked };
    const summary = summarizePmpChecklist({ pmpChecks }, hub);
    const nextKcp: DeliveryKcpGates | undefined =
      hub === 'projectDelivery'
        ? {
            kcp1: row?.kcpGates?.kcp1 ?? false,
            kcp2: row?.kcpGates?.kcp2 ?? false,
            kcp3: row?.kcpGates?.kcp3 ?? false,
            kcp4: row?.kcpGates?.kcp4 ?? false,
            ...(syncKcpInMock && key === 'kickoffMeeting' ? { kcp1: nextChecked } : {}),
            ...(syncKcpInMock && key === 'hldReviewed' ? { kcp2: nextChecked } : {}),
            ...(syncKcpInMock && key === 'outcomeSelfCheck' ? { kcp3: nextChecked } : {}),
            ...(syncKcpInMock && key === 'acceptanceSigned' ? { kcp4: nextChecked } : {}),
          }
        : row?.kcpGates;

    const deliveryChecks =
      hub === 'projectDelivery'
        ? (() => {
            const arr = [...(row?.deliveryChecks || [false, false, false, false])];
            if (key === 'kickoffMeeting') arr[0] = nextChecked;
            if (key === 'hardwareArrived') arr[1] = nextChecked;
            if (key === 'cutoverVerified' || key === 'completionReport') {
              arr[2] = Boolean(pmpChecks.cutoverVerified || pmpChecks.completionReport);
            }
            if (key === 'acceptanceSigned') arr[3] = nextChecked;
            return arr;
          })()
        : row?.deliveryChecks;

    return {
      id,
      key,
      checked: nextChecked,
      pmpChecks,
      kcpGates: nextKcp,
      deliveryChecks,
      valueConfirmedAt:
        hub === 'projectDelivery' && key === 'outcomeSelfCheck' && nextChecked
          ? getTodayStr()
          : row?.valueConfirmedAt,
      progress: row?.status === '完成' ? 100 : Math.min(98, Math.max(15, summary.pct)),
    };
  };

  if (API_MODE !== 'remote') {
    return { ...computeLocal(), source: 'mock' };
  }

  const res = await request<
    Partial<ToggleChecklistItemResult> & { checklist?: Record<string, boolean> }
  >(DELIVERY_API_ENDPOINTS.checklist(id), {
    method: 'POST',
    body: JSON.stringify({ key, checked: nextChecked }),
  });
  const remoteChecks = res.data?.pmpChecks ?? res.data?.checklist;
  if (remoteChecks?.[key] !== nextChecked) throw new Error('检查项未保存');
  const local = computeLocal(remoteChecks, false);
  return {
    ...local,
    checked: typeof res.data?.checked === 'boolean' ? res.data.checked : local.checked,
    pmpChecks: remoteChecks ?? local.pmpChecks,
    source: 'remote',
  };
}

/* ============================================================================
 * 3. 切换大项目交付控制点 KCP1~KCP4 状态
 * POST /api/v1/delivery/orders/:id/kcp
 * ========================================================================== */

export async function toggleKcpGate(
  id: string,
  kcpCode: KcpGateCode,
  options?: { currentRow?: HubRow; passed?: boolean }
): Promise<ToggleKcpGateResult> {
  const row = options?.currentRow;
  const nextPassed =
    typeof options?.passed === 'boolean'
      ? options.passed
      : !Boolean(row?.kcpGates?.[kcpCode]);

  const computeLocal = (
    overrideKcp?: Partial<DeliveryKcpGates>,
    syncChecklistInMock = API_MODE !== 'remote'
  ): Omit<ToggleKcpGateResult, 'source' | 'fallbackReason'> => {
    const kcpGates: DeliveryKcpGates = {
      kcp1: overrideKcp?.kcp1 ?? row?.kcpGates?.kcp1 ?? false,
      kcp2: overrideKcp?.kcp2 ?? row?.kcpGates?.kcp2 ?? false,
      kcp3: overrideKcp?.kcp3 ?? row?.kcpGates?.kcp3 ?? false,
      kcp4: overrideKcp?.kcp4 ?? row?.kcpGates?.kcp4 ?? false,
      ...(overrideKcp ? {} : { [kcpCode]: nextPassed }),
    };
    const pmpChecks = { ...(row?.pmpChecks || {}) };
    if (syncChecklistInMock) {
      if (kcpCode === 'kcp1') pmpChecks.kickoffMeeting = nextPassed;
      if (kcpCode === 'kcp2') pmpChecks.hldReviewed = nextPassed;
      if (kcpCode === 'kcp3') pmpChecks.outcomeSelfCheck = nextPassed;
      if (kcpCode === 'kcp4') pmpChecks.acceptanceSigned = nextPassed;
    }

    const deliveryChecks = [...(row?.deliveryChecks || [false, false, false, false])];
    if (kcpCode === 'kcp4' && kcpGates.kcp4) {
      deliveryChecks[3] = true;
    }

    return {
      id,
      kcpCode,
      passed: kcpGates[kcpCode],
      kcpGates,
      pmpChecks,
      deliveryChecks,
      valueConfirmedAt:
        kcpCode === 'kcp3' && kcpGates.kcp3 ? getTodayStr() : row?.valueConfirmedAt,
    };
  };

  if (API_MODE !== 'remote') {
    return { ...computeLocal(), source: 'mock' };
  }

  const res = await request<Partial<ToggleKcpGateResult>>(
    DELIVERY_API_ENDPOINTS.kcp(id),
    {
      method: 'POST',
      body: JSON.stringify({ key: kcpCode, passed: nextPassed }),
    }
  );
  if (res.data?.kcpGates?.[kcpCode] !== nextPassed) throw new Error('评审未保存');
  const local = computeLocal(res.data.kcpGates, false);
  return {
    ...local,
    passed: typeof res.data?.passed === 'boolean' ? res.data.passed : local.passed,
    kcpGates: res.data?.kcpGates ?? local.kcpGates,
    source: 'remote',
  };
}

/* ============================================================================
 * 4. 推进 PMP 七步阶段（含清单必做项、KCP1~KCP4 与终验文档校验）
 * POST /api/v1/delivery/orders/:id/advance
 * ========================================================================== */

export async function advancePmpStage(
  id: string,
  options?: { hub?: PmpHubType; currentRow?: HubRow; ironEnabled?: boolean; ruleSet?: DeliveryRuleSet | null }
): Promise<AdvancePmpStageResult> {
  const hub: PmpHubType = options?.hub ?? 'projectDelivery';
  const row = options?.currentRow;
  const ironEnabled = options?.ironEnabled ?? true;
  const ruleSet = options?.ruleSet;

  const evaluateLocal = (): Omit<AdvancePmpStageResult, 'source' | 'fallbackReason'> => {
    const currentStage = row?.status || '启动';
    const idx = PMP_STEPS.indexOf(currentStage as PmpStepName);
    if (idx < 0 || idx >= PMP_STEPS.length - 1) {
      return {
        ok: false,
        id,
        fromStage: currentStage,
        blockedBy: 'terminal',
        message: '该项目已完成全部交付阶段',
      };
    }

    const nextStage = PMP_STEPS[idx + 1];

    if (API_MODE === 'remote' && row) {
      const stageItems = getRequiredChecklistKeysForStage(hub, currentStage);
      const missingItem = stageItems.find((item) => !row.pmpChecks?.[item.key]);
      if (missingItem) {
        return {
          ok: false,
          id,
          fromStage: currentStage,
          toStage: nextStage,
          message: `请先完成「${currentStage}」阶段必做项：${missingItem.label}`,
        };
      }
    }

    const isPriority = row ? isKcpRequiredForOrder(row, ruleSet) : false;
    if (hub === 'projectDelivery' && ironEnabled && isPriority) {
      const requiredKcp = IRON_DELIVERY_KCP_LIST.find((k) => k.pmpGateBeforeStage === nextStage);
      if (requiredKcp && !row?.kcpGates?.[requiredKcp.key]) {
        return {
          ok: false,
          id,
          fromStage: currentStage,
          toStage: nextStage,
          blockedBy: 'kcp',
          missingKcpCode: requiredKcp.code,
          missingKcpTitle: requiredKcp.title,
          message: `请先完成 ${requiredKcp.code}（${requiredKcp.title}），再进入「${nextStage}」`,
        };
      }
    }

    if (hub === 'projectDelivery' && nextStage === '完成' && row) {
      const checks = row.deliveryChecks || [false, false, false, false];
      if (!checks.every(Boolean)) {
        const missingDocs = DELIVERY_CHECK_LABELS.filter((_, i) => !checks[i]);
        return {
          ok: false,
          id,
          fromStage: currentStage,
          toStage: nextStage,
          blockedBy: 'deliveryChecks',
          missingDocs,
          message: `还缺 ${missingDocs.join('、')}，补齐后可终验归档`,
        };
      }
    }

    const isFinal = idx + 1 === PMP_STEPS.length - 1;
    const computedPct = Math.round(((idx + 2) / PMP_STEPS.length) * 100);
    const progress = isFinal ? 100 : Math.min(95, Math.max((row?.progress ?? 0) + 10, computedPct));

    return {
      ok: true,
      id,
      fromStage: currentStage,
      toStage: nextStage,
      progress,
      isFinal,
      message: isFinal ? '项目已终验归档' : `已推进至「${nextStage}」`,
    };
  };

  const localResult = evaluateLocal();
  if (!localResult.ok) {
    return { ...localResult, source: API_MODE === 'remote' ? 'remote' : 'mock' };
  }

  if (API_MODE !== 'remote') {
    return { ...localResult, source: 'mock' };
  }

  try {
    const res = await request<Partial<AdvancePmpStageResult> & { pmpStage?: string }>(
      DELIVERY_API_ENDPOINTS.advanceStage(id),
      {
        method: 'POST',
        body: JSON.stringify({
          hub,
          fromStage: localResult.fromStage,
          toStage: localResult.toStage,
        }),
      }
    );
    const toStage = res.data?.pmpStage || res.data?.toStage;
    if (!res.data?.ok || !toStage || toStage !== localResult.toStage) throw new Error('请刷新阶段');
    const isFinal = toStage === '完成';
    return {
      ...localResult,
      toStage,
      isFinal,
      progress: isFinal ? 100 : localResult.progress,
      message: isFinal ? '项目已终验归档' : `已推进至「${toStage}」`,
      ok: res.data?.ok ?? true,
      source: 'remote',
    };
  } catch (err) {
    return {
      ok: false,
      id,
      fromStage: localResult.fromStage,
      toStage: localResult.toStage,
      message: '未能推进，请刷新并核对清单、评审及风险',
      source: 'remote',
      fallbackReason: getErrReason(err),
    };
  }
}

/* ============================================================================
 * 5. 启动会一键群发干系人通知
 * POST /api/v1/delivery/orders/:id/stakeholders/notify
 * ========================================================================== */

export async function notifyStakeholders(
  id: string,
  payload: NotifyStakeholdersPayload = {}
): Promise<NotifyStakeholdersResult> {
  const sentAt = getNowMinuteStr();
  const baseStakeholders = payload.currentRow?.pmpStakeholders || [];
  const targetSet =
    payload.stakeholderIds && payload.stakeholderIds.length > 0
      ? new Set(payload.stakeholderIds)
      : null;

  const updatedStakeholders: PmpStakeholder[] = baseStakeholders.map((st) =>
    !targetSet || targetSet.has(st.id) ? { ...st, notified: true } : st
  );
  const notifiedCount = targetSet
    ? updatedStakeholders.filter((st) => targetSet.has(st.id)).length
    : updatedStakeholders.length;

  const localResult: Omit<NotifyStakeholdersResult, 'source' | 'fallbackReason'> = {
    id,
    notifiedCount,
    sentAt,
    stakeholders: updatedStakeholders,
  };

  if (API_MODE !== 'remote') {
    return { ...localResult, source: 'mock' };
  }

  const recipients = baseStakeholders
    .filter((st) => (!targetSet || targetSet.has(st.id)) && st.email && st.email.includes('@'))
    .map((st) => ({ name: st.name.trim() || '干系人', email: st.email.trim() }));

  if (!recipients.length || recipients.length !== notifiedCount) {
    throw new Error('请先为干系人填写有效邮箱');
  }

  const res = await request<Partial<NotifyStakeholdersResult> & { count?: number; status?: string }>(
    DELIVERY_API_ENDPOINTS.notifyStakeholders(id),
    {
      method: 'POST',
      body: JSON.stringify({
        stakeholders: recipients,
      }),
    }
  );
  if (res.data?.status !== 'queued' || res.data.count !== recipients.length) throw new Error('通知未排队');
  return {
    ...localResult,
    notifiedCount: res.data?.count ?? res.data?.notifiedCount ?? recipients.length,
    source: 'remote',
  };
}

/* ============================================================================
 * 6. 上报与化解项目交付风险
 * POST /api/v1/delivery/orders/:id/risks
 * ========================================================================== */

export async function reportPmpRisk(
  id: string,
  payload: ReportPmpRiskPayload
): Promise<ReportPmpRiskResult> {
  const localRisk: PmpRiskLog = {
    id: `risk-${Date.now()}`,
    level: payload.level as PmpRiskLog['level'],
    title: payload.title.trim(),
    impactDays: Math.max(1, Math.round(Number(payload.impactDays) || 1)),
    owner: payload.owner.trim() || '交付经理',
    status: '跟进中',
    createdAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { id, risk: localRisk, source: 'mock' };
  }

  const backendLevel =
    payload.level === '阻塞风险'
      ? '阻塞风险'
      : payload.level === '高风险'
      ? '高风险'
      : '中风险';
  const res = await request<BackendDeliveryRiskDto & { risk?: PmpRiskLog }>(
    DELIVERY_API_ENDPOINTS.risks(id),
    {
      method: 'POST',
      body: JSON.stringify({
        riskLevel: backendLevel,
        description: localRisk.title,
        impactDays: localRisk.impactDays,
        owner: localRisk.owner,
      }),
    }
  );
  if (!res.data?.id && !res.data?.risk?.id) throw new Error('风险未保存');
  const mappedRisk = res.data?.risk
    ? res.data.risk
    : res.data?.id
    ? mapBackendRiskToLog(res.data)
    : localRisk;
  return {
    id,
    risk: mappedRisk,
    source: 'remote',
  };
}

export async function resolvePmpRisk(
  orderId: string,
  riskId: string
): Promise<{ id: string; riskId: string; resolved: boolean; source: DataSourceMode; fallbackReason?: string }> {
  if (API_MODE !== 'remote') {
    return { id: orderId, riskId, resolved: true, source: 'mock' };
  }

  const res = await request<BackendDeliveryRiskDto>(DELIVERY_API_ENDPOINTS.risks(orderId), {
    method: 'POST',
    body: JSON.stringify({ riskId, resolved: true }),
  });
  if (res.data?.id !== riskId || !res.data.resolved) throw new Error('风险状态未更新');
  return { id: orderId, riskId, resolved: true, source: 'remote' };
}

/* ============================================================================
 * 7. 指派交付/测试实施技术负责人
 * PATCH /api/v1/delivery/orders/:id/tech-lead
 * ========================================================================== */

export async function assignTechLead(
  id: string,
  techLeadId: string,
  options?: { hub?: PmpHubType; techLeadName?: string }
): Promise<AssignTechLeadResult> {
  const techLeadName = (options?.techLeadName || techLeadId).trim();
  const assignedAt = getNowMinuteStr();

  if (API_MODE !== 'remote') {
    return { id, techLeadId, techLeadName, assignedAt, source: 'mock' };
  }

  const res = await request<Partial<AssignTechLeadResult>>(
    DELIVERY_API_ENDPOINTS.techLead(id),
    {
      method: 'PATCH',
      body: JSON.stringify({
        hub: options?.hub ?? 'projectDelivery',
        techLeadId,
        techLeadName,
      }),
    }
  );
  return {
    id,
    techLeadId: res.data?.techLeadId ?? techLeadId,
    techLeadName: res.data?.techLeadName ?? techLeadName,
    assignedAt: res.data?.assignedAt ?? assignedAt,
    source: 'remote',
  };
}

/* ============================================================================
 * 8. 提交客户五维满意度评价
 * POST /api/v1/delivery/orders/:id/review
 * ========================================================================== */

export async function submitCustomerReview(
  id: string,
  scores: CustomerReviewScoreItem[],
  options?: { hub?: PmpHubType; customerName?: string; linkedContractCode?: string }
): Promise<SubmitCustomerReviewResult> {
  const cleanScores = scores.map((item) => ({
    label: item.label,
    score: Number(Math.min(5, Math.max(1, Number(item.score) || 4.8)).toFixed(1)),
  }));
  const avgScore =
    cleanScores.length > 0
      ? Number(
          (cleanScores.reduce((sum, item) => sum + item.score, 0) / cleanScores.length).toFixed(2)
        )
      : 4.8;
  const warrantyStart = getTodayStr();
  const warrantyEnd = `${Number(warrantyStart.slice(0, 4)) + 1}${warrantyStart.slice(4)}`;
  const submittedAt = getNowMinuteStr();

  const localResult: Omit<SubmitCustomerReviewResult, 'source' | 'fallbackReason'> = {
    id,
    scores: cleanScores,
    avgScore,
    warrantyStart,
    warrantyEnd,
    submittedAt,
  };

  if (API_MODE !== 'remote') {
    return { ...localResult, source: 'mock' };
  }

  const scoreByLabel = (label: string) => {
    const found = cleanScores.find((it) => it.label === label);
    return Math.min(5, Math.max(1, Math.round(found?.score ?? 5)));
  };
  const payload = {
    timeliness: scoreByLabel('及时性'),
    recommendation: scoreByLabel('推荐度'),
    problemSolving: scoreByLabel('解决问题'),
    expertise: scoreByLabel('专业技能'),
    attitude: scoreByLabel('服务态度'),
    comment: '',
  };
  const res = await request<Partial<SubmitCustomerReviewResult> & BackendDeliveryReviewDto>(
    DELIVERY_API_ENDPOINTS.review(id),
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  if (!res.data?.id || typeof res.data.avgScore !== 'number') throw new Error('评价未保存');
  const remoteAvg =
    typeof res.data?.avgScore === 'number' && Number.isFinite(res.data.avgScore)
      ? Number(res.data.avgScore.toFixed(2))
      : Number(
          (
            (payload.timeliness +
              payload.recommendation +
              payload.problemSolving +
              payload.expertise +
              payload.attitude) /
            5
          ).toFixed(2)
        );
  return {
    ...localResult,
    scores: [
      { label: '及时性', score: payload.timeliness },
      { label: '推荐度', score: payload.recommendation },
      { label: '解决问题', score: payload.problemSolving },
      { label: '专业技能', score: payload.expertise },
      { label: '服务态度', score: payload.attitude },
    ],
    avgScore: remoteAvg,
    source: 'remote',
  };
}

/* ============================================================================
 * 9. 交付与技术服务效能分析看板数据
 * GET /api/v1/delivery/analytics
 * ========================================================================== */

const BASE_12M_MONTHS = [
  '1月', '2月', '3月', '4月', '5月', '6月',
  '7月', '8月', '9月', '10月', '11月', '12月',
];

const BASE_12M_SERIES = {
  delivery: [14, 12, 17, 19, 20, 21, 18, 22, 24, 21, 26, 25],
  pocTest: [5, 4, 6, 7, 8, 7, 6, 8, 7, 9, 10, 8],
  inspection: [10, 9, 11, 13, 14, 13, 12, 14, 15, 16, 18, 20],
  ticket400: [16, 14, 18, 17, 19, 16, 15, 19, 17, 22, 18, 17],
  techOnsite: [9, 8, 11, 12, 13, 12, 11, 13, 16, 14, 19, 18],
  techRemote: [18, 16, 20, 22, 24, 22, 21, 24, 20, 26, 28, 25],
};

const SERVICE_SCOPE_RATIO: Record<AnalyticsServiceScope, number> = {
  全部: 1,
  我司服务: 0.62,
  原厂服务: 0.24,
  第三方服务: 0.14,
};

function calcMomPct(vals: number[]): number {
  if (vals.length < 2) return 0;
  const cur = vals[vals.length - 1];
  const prev = vals[vals.length - 2];
  if (prev <= 0) return 0;
  return Number((((cur - prev) / prev) * 100).toFixed(1));
}

function buildLocalAnalytics(
  params: DeliveryServiceAnalyticsParams,
  fallback?: {
    fallbackDeliveryRows?: HubRow[];
    fallbackTestRows?: HubRow[];
    fallbackServiceRows?: HubRow[];
  }
): Omit<DeliveryServiceAnalyticsData, 'source' | 'fallbackReason'> {
  const range: AnalyticsTimeRange = params.range ?? '6m';
  const serviceMode: AnalyticsServiceScope = params.serviceMode ?? '全部';
  const ratio = SERVICE_SCOPE_RATIO[serviceMode] ?? 1;
  const sliceCount = range === 'quarter' ? 3 : range === '12m' ? 12 : 6;
  const startIdx = BASE_12M_MONTHS.length - sliceCount;
  const months = BASE_12M_MONTHS.slice(startIdx);

  const scaleArr = (arr: number[], lastBonus = 0) =>
    arr.slice(startIdx).map((v, idx, list) => {
      const scaled = Math.max(1, Math.round(v * ratio));
      return idx === list.length - 1 ? Math.max(1, scaled + lastBonus) : scaled;
    });

  const deliveryRows = fallback?.fallbackDeliveryRows ?? INITIAL_HUB_DATA.projectDelivery;
  const testRows = fallback?.fallbackTestRows ?? INITIAL_HUB_DATA.projectTest;
  const serviceRows = fallback?.fallbackServiceRows ?? INITIAL_HUB_DATA.serviceManage;

  const extraDeliveries = Math.max(0, deliveryRows.length - INITIAL_HUB_DATA.projectDelivery.length);
  const extraTests = Math.max(0, testRows.length - INITIAL_HUB_DATA.projectTest.length);
  const extraTickets = Math.max(0, serviceRows.length - INITIAL_HUB_DATA.serviceManage.length);

  const delivery = scaleArr(BASE_12M_SERIES.delivery, extraDeliveries);
  const pocTest = scaleArr(BASE_12M_SERIES.pocTest, extraTests);
  const inspection = scaleArr(BASE_12M_SERIES.inspection);
  const ticket400 = scaleArr(BASE_12M_SERIES.ticket400, extraTickets);
  const techOnsite = scaleArr(BASE_12M_SERIES.techOnsite);
  const techRemote = scaleArr(BASE_12M_SERIES.techRemote);
  const techExchange = techOnsite.map((v, i) => v + techRemote[i]);

  const rawMatrix: { key: string; name: string; color: string; vals: number[] }[] = [
    { key: 'delivery', name: '项目交付', color: '#2356D8', vals: delivery },
    { key: 'pocTest', name: 'POC 测试', color: '#4338CA', vals: pocTest },
    { key: 'inspection', name: '客户巡检', color: '#0F8A5F', vals: inspection },
    { key: 'ticket400', name: '400 工单', color: '#0E7490', vals: ticket400 },
    { key: 'techOnsite', name: '技术交流（上门）', color: '#D97706', vals: techOnsite },
    { key: 'techRemote', name: '技术交流（远程）', color: '#0284C7', vals: techRemote },
  ];

  const matrixRows: DeliveryMatrixRow[] = rawMatrix.map((row) => ({
    ...row,
    total: row.vals.reduce((a, b) => a + b, 0),
    momPct: calcMomPct(row.vals),
  }));

  const monthlyTotals = months.map((_, i) =>
    matrixRows.reduce((sum, r) => sum + r.vals[i], 0)
  );
  const totalServices = monthlyTotals.reduce((a, b) => a + b, 0);
  const totalTickets = ticket400.reduce((a, b) => a + b, 0);

  const rawIssues: { name: string; weight: number; avgHours: number; firstFixRate: number; color: string }[] = [
    { name: '策略配置与升级', weight: 0.35, avgHours: 2.6, firstFixRate: 96.4, color: '#2356D8' },
    { name: '硬件 / 光衰故障', weight: 0.24, avgHours: 4.8, firstFixRate: 89.2, color: '#0F8A5F' },
    { name: 'HA / 路由异常', weight: 0.19, avgHours: 3.9, firstFixRate: 92.5, color: '#D97706' },
    { name: '终端加密调优', weight: 0.14, avgHours: 2.1, firstFixRate: 97.1, color: '#0E7490' },
    { name: '巡检告警处置', weight: 0.08, avgHours: 1.5, firstFixRate: 98.8, color: '#94A3B8' },
  ];

  let allocated = 0;
  const rawIssueCounts = rawIssues.map((it, idx) => {
    const val =
      idx === rawIssues.length - 1
        ? Math.max(1, totalTickets - allocated)
        : Math.max(1, Math.round(totalTickets * it.weight));
    allocated += val;
    return val;
  });
  const issueTotal = rawIssueCounts.reduce((a, b) => a + b, 0);
  const issueTypes: ServiceIssueTypeItem[] = rawIssues.map((it, idx) => ({
    name: it.name,
    value: rawIssueCounts[idx],
    sharePct: issueTotal > 0 ? Number(((rawIssueCounts[idx] / issueTotal) * 100).toFixed(1)) : 0,
    avgHours: it.avgHours,
    firstFixRate: it.firstFixRate,
    color: it.color,
  }));

  const scaleFactor = (sliceCount / 6) * ratio;
  const baseBrands: {
    brand: string;
    baseDelivery: number;
    baseTicket: number;
    avgClosureHours: number;
    firstFixRate: number;
    satisfaction: number;
  }[] = [
    { brand: '深信服', baseDelivery: 44, baseTicket: 41, avgClosureHours: 2.9, firstFixRate: 96.8, satisfaction: 4.9 },
    { brand: '华为', baseDelivery: 38, baseTicket: 34, avgClosureHours: 3.4, firstFixRate: 94.5, satisfaction: 4.8 },
    { brand: 'IP-guard', baseDelivery: 24, baseTicket: 19, avgClosureHours: 2.2, firstFixRate: 97.4, satisfaction: 4.9 },
    { brand: '长亭', baseDelivery: 16, baseTicket: 9, avgClosureHours: 3.1, firstFixRate: 95.2, satisfaction: 4.8 },
    { brand: '文亭', baseDelivery: 14, baseTicket: 5, avgClosureHours: 2.5, firstFixRate: 96.0, satisfaction: 4.7 },
  ];

  // 叠加当前活态工单中已识别品牌的增量
  const liveBrandTicketBonus = new Map<string, number>();
  serviceRows.forEach((row) => {
    const canonical = normalizeVendorName(row.brand || '') || '';
    if (canonical) {
      liveBrandTicketBonus.set(canonical, (liveBrandTicketBonus.get(canonical) || 0) + 1);
    }
  });

  const productLines: ProductLineEfficiencyItem[] = baseBrands.map((b) => ({
    brand: b.brand,
    deliveryCount: Math.max(1, Math.round(b.baseDelivery * scaleFactor)),
    ticketCount: Math.max(1, Math.round(b.baseTicket * scaleFactor) + Math.max(0, (liveBrandTicketBonus.get(b.brand) || 0) - 1)),
    avgClosureHours: b.avgClosureHours,
    firstFixRate: b.firstFixRate,
    satisfaction: b.satisfaction,
  }));

  const ratedRows = [...deliveryRows, ...testRows].filter((r) => typeof r.pmpReviewScore === 'number');
  const avgSatisfaction = ratedRows.length
    ? Number(
        (ratedRows.reduce((sum, r) => sum + (r.pmpReviewScore || 0), 0) / ratedRows.length).toFixed(2)
      )
    : 4.85;

  const deliveryTotalCount = delivery.reduce((a, b) => a + b, 0);
  const deliveryCompletedCount = Math.round(deliveryTotalCount * 0.962);
  const firstPassAcceptanceRate = Number(
    (serviceMode === '原厂服务' ? 94.8 : serviceMode === '第三方服务' ? 93.1 : 96.4).toFixed(1)
  );
  const avgClosureHours = Number(
    (serviceMode === '原厂服务' ? 3.8 : serviceMode === '第三方服务' ? 4.2 : 3.1).toFixed(1)
  );
  const slaComplianceRate = Number(
    (serviceMode === '原厂服务' ? 96.8 : serviceMode === '第三方服务' ? 95.4 : 98.3).toFixed(1)
  );

  return {
    range,
    serviceMode,
    months,
    summary: {
      totalServices,
      momGrowthPct: calcMomPct(monthlyTotals),
      firstPassAcceptanceRate,
      deliveryCompletedCount,
      deliveryTotalCount,
      avgClosureHours,
      slaComplianceRate,
      avgSatisfaction,
      totalTickets: issueTotal,
    },
    trendSeries: {
      delivery,
      pocTest,
      inspection,
      ticket400,
      techExchange,
    },
    matrixRows,
    issueTypes,
    productLines,
  };
}

// 月报只包含可见的交付单和测试单，未返回的月份按零计。
function adaptRemoteMonthlyStats(
  stats: BackendMonthlyStatDto[],
  params: DeliveryServiceAnalyticsParams
): DeliveryServiceAnalyticsData {
  const range = params.range ?? '6m';
  const count = range === 'quarter' ? 3 : range === '12m' ? 12 : 6;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
  const [year, month] = today.split('-').map(Number);
  const keys = Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7)
  );
  const delivery = Array<number>(count).fill(0);
  const pocTest = Array<number>(count).fill(0);
  let completed = 0;
  let reviewCount = 0;
  let weightedScore = 0;
  let activeRisks = 0;
  for (const row of stats) {
    const idx = keys.indexOf(row.month);
    if (idx < 0 || !['DELIVERY', 'POC_TEST'].includes(row.orderType) ||
        ![row.total, row.completed, row.reviewCount, row.activeRisks].every(n => Number.isInteger(n) && n >= 0) ||
        row.completed > row.total || row.reviewCount > row.total || !Number.isFinite(row.avgScore)) {
      throw new Error('月报数据异常');
    }
    if (row.orderType === 'DELIVERY') {
      delivery[idx] += row.total;
      completed += row.completed;
    } else {
      pocTest[idx] += row.total;
    }
    activeRisks += row.activeRisks;
    reviewCount += row.reviewCount;
    weightedScore += row.avgScore * row.reviewCount;
  }
  const matrixRows = [
    { key: 'delivery', name: '项目交付', color: '#2356D8', vals: delivery },
    { key: 'pocTest', name: 'POC 测试', color: '#4338CA', vals: pocTest },
  ].map(row => ({
    ...row,
    total: row.vals.reduce((sum, value) => sum + value, 0),
    momPct: calcMomPct(row.vals),
  }));
  const deliveryTotal = matrixRows[0].total;
  const totals = delivery.map((value, i) => value + pocTest[i]);
  return {
    source: 'remote',
    range,
    serviceMode: params.serviceMode ?? '全部',
    months: keys.map(key => Number(key.slice(5)) + '月'),
    summary: {
      totalServices: deliveryTotal + matrixRows[1].total,
      momGrowthPct: calcMomPct(totals),
      deliveryCompletedCount: completed,
      deliveryTotalCount: deliveryTotal,
      firstPassAcceptanceRate: deliveryTotal ? Number((100 * completed / deliveryTotal).toFixed(1)) : 0,
      avgSatisfaction: reviewCount ? weightedScore / reviewCount : 0,
      avgClosureHours: 0,
      slaComplianceRate: 0,
      totalTickets: 0,
    },
    orderStats: { reviewCount, activeRisks },
    trendSeries: { delivery, pocTest, inspection: [], ticket400: [], techExchange: [] },
    matrixRows,
    issueTypes: [],
    productLines: [],
  };
}

export async function getDeliveryServiceAnalytics(
  params: DeliveryServiceAnalyticsParams = {},
  options?: {
    fallbackDeliveryRows?: HubRow[];
    fallbackTestRows?: HubRow[];
    fallbackServiceRows?: HubRow[];
    signal?: AbortSignal;
  }
): Promise<DeliveryServiceAnalyticsData> {
  const buildLocal = () => buildLocalAnalytics(params, options);

  if (API_MODE !== 'remote') {
    return { ...buildLocal(), source: 'mock' };
  }

  const qs = buildQueryString({
    range: params.range ?? '6m',
    serviceMode: params.serviceMode,
  });
  const res = await request<DeliveryServiceAnalyticsData | BackendMonthlyStatDto[]>(
    `${DELIVERY_API_ENDPOINTS.analytics}${qs}`,
    { method: 'GET', signal: options?.signal }
  );
  if (Array.isArray(res.data)) return adaptRemoteMonthlyStats(res.data, params);
  if (res.data?.months && res.data.summary && res.data.matrixRows && res.data.trendSeries &&
      res.data.issueTypes && res.data.productLines) {
    return { ...res.data, source: 'remote' };
  }
  throw new Error('返回数据结构不完整');
}

export async function createPmpOrder(hub: PmpHubType, input: {
  title: string; customerId: string; customerName: string; contractAmount: number; serviceProviderType: string;
}) {
  const orderType = hubToBackendOrderType(hub);
  const { data } = await request<BackendDeliveryOrderDto>(DELIVERY_API_ENDPOINTS.orders, {
    method: 'POST', body: JSON.stringify({ ...input, orderType }),
  });
  if (!data?.id || data.orderType !== orderType) throw new Error('未收到单号');
  return mapBackendOrderToHubRow(data, hub);
}

export async function savePmpSchedule(row: HubRow) {
  const handoverSummary = {
    pmpMeetingMode: row.pmpMeetingMode ?? '现场会议',
    pmpMeetingLocation: row.pmpMeetingLocation ?? '',
    pmpStartDate: row.pmpStartDate ?? row.date,
    pmpEndDate: row.pmpEndDate ?? row.date,
  };
  const { data } = await request<BackendDeliveryOrderDto>(DELIVERY_API_ENDPOINTS.orderById(row.id), {
    method: 'PUT', body: JSON.stringify({ handoverSummary }),
  });
  if (data?.id !== row.id) throw new Error('排期未保存');
}

/* ============================================================================
 * 交付单预算人天与实投人天校准（N05 双模 mock | remote）
 * ========================================================================== */

export interface DeliveryManDaysState {
  budgetManDays: number;
  actualManDays: number;
}

export interface UpdateDeliveryManDaysResult extends DeliveryManDaysState {
  id: string;
  overrunWarning: boolean;
  source: DataSourceMode;
}

const MAN_DAYS_STORAGE_KEY = 'zhonganoa_delivery_man_days_v1';
const deliveryManDaysCache = new Map<string, DeliveryManDaysState>();

export function getDefaultBudgetManDays(gradeLevel?: DeliveryGradeLevel | string): number {
  switch (gradeLevel) {
    case 'SS':
      return 30;
    case 'S':
      return 15;
    case 'A':
      return 8;
    default:
      return 3;
  }
}

function readMockManDaysMap(): Record<string, DeliveryManDaysState> {
  try {
    const raw = localStorage.getItem(MAN_DAYS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, DeliveryManDaysState>;
  } catch {
    return {};
  }
}

function writeMockManDaysMap(map: Record<string, DeliveryManDaysState>) {
  try {
    localStorage.setItem(MAN_DAYS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getDeliveryManDays(
  orderId: string,
  gradeLevel?: DeliveryGradeLevel | string,
  progressPct = 0
): DeliveryManDaysState {
  const cached = deliveryManDaysCache.get(orderId);
  if (cached) return cached;
  const mockMap = readMockManDaysMap();
  if (mockMap[orderId]) return mockMap[orderId];
  const budgetManDays = getDefaultBudgetManDays(gradeLevel);
  const estimatedActual = Number(((budgetManDays * Math.min(100, Math.max(0, progressPct))) / 100).toFixed(1));
  return {
    budgetManDays,
    actualManDays: estimatedActual,
  };
}

export async function updateDeliveryManDays(
  orderId: string,
  payload: DeliveryManDaysState
): Promise<UpdateDeliveryManDaysResult> {
  const budgetManDays = Math.max(0, Number(Number(payload.budgetManDays).toFixed(2)) || 0);
  const actualManDays = Math.max(0, Number(Number(payload.actualManDays).toFixed(2)) || 0);

  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(DELIVERY_API_ENDPOINTS.manDays(orderId), {
      method: 'PUT',
      body: JSON.stringify({ budgetManDays, actualManDays }),
    });
    const d = res.data || {};
    const savedBudget = Math.max(0, safeNum(d.budgetManDays, budgetManDays));
    const savedActual = Math.max(0, safeNum(d.actualManDays, actualManDays));
    deliveryManDaysCache.set(orderId, { budgetManDays: savedBudget, actualManDays: savedActual });
    return {
      id: orderId,
      budgetManDays: savedBudget,
      actualManDays: savedActual,
      overrunWarning: savedBudget > 0 && savedActual > savedBudget,
      source: 'remote',
    };
  }

  const map = readMockManDaysMap();
  map[orderId] = { budgetManDays, actualManDays };
  writeMockManDaysMap(map);
  deliveryManDaysCache.set(orderId, { budgetManDays, actualManDays });
  return {
    id: orderId,
    budgetManDays,
    actualManDays,
    overrunWarning: budgetManDays > 0 && actualManDays > budgetManDays,
    source: 'mock',
  };
}
