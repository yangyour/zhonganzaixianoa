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
  { key: 'hldReviewed', phase: '2.执行', label: '完成 HLD 建设方案评审并闭环整改（KCP2）', kcpCode: 'kcp2' },
  { key: 'hardwareArrived', phase: '2.执行', label: '硬件/授权到货开箱与 SN 验货签收' },
  { key: 'envReady', phase: '2.执行', label: '客户机房供电、网络与安全策略就绪' },
  { key: 'rackMounted', phase: '2.执行', label: '核心设备上架加电与管理口连通测试' },
  { key: 'configBaseline', phase: '2.执行', label: '实施配置与安全基线核查通过' },
  { key: 'cutoverVerified', phase: '2.执行', label: '核心业务割接与故障切换验证通过' },
  { key: 'clientTrained', phase: '2.执行', label: '完成客户管理员操作培训与应急手册移交' },
  { key: 'outcomeSelfCheck', phase: '3.收尾', label: '完成上线成效自检并达成客户原始目标（KCP3）', kcpCode: 'kcp3' },
  { key: 'completionReport', phase: '3.收尾', label: '提交竣工报告、拓扑文档与 SN 资产清册' },
  { key: 'supportHandover', phase: '3.收尾', label: '移交 400 客服与企微维保保障通道' },
  { key: 'acceptanceSigned', phase: '3.收尾', label: '价值认可 1 个月内客户终验签字（KCP4）', kcpCode: 'kcp4' },
];

export const PMP_TEST_CHECK_ITEMS: readonly PmpChecklistItemDef[] = [
  { key: 'kickoffMeeting', phase: '1.启动', label: '召开 POC 测试启动会并确认成功标准' },
  { key: 'stakeholderNotified', phase: '1.启动', label: '确认客户测试环境、接口人与测试样机发运' },
  { key: 'topoUploaded', phase: '1.启动', label: '输出 POC 旁路/串联接入拓扑与回退预案' },
  { key: 'hardwareArrived', phase: '2.执行', label: '测试样机/云授权就绪并完成初始化部署' },
  { key: 'envReady', phase: '2.执行', label: '完成测试流量镜像/策略接入配置' },
  { key: 'configBaseline', phase: '2.执行', label: '逐项执行核心功能与性能压测用例' },
  { key: 'cutoverVerified', phase: '2.执行', label: '召开 POC 中期复盘会并补齐竞品对比短板' },
  { key: 'outcomeSelfCheck', phase: '3.收尾', label: '整理漏洞检出与性能对比实测图表' },
  { key: 'completionReport', phase: '3.收尾', label: '提交正式 POC 测试报告并汇报评审' },
  { key: 'acceptanceSigned', phase: '3.收尾', label: '获取客户技术认可签字报告并安排样机退库' },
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
  checklistToggle: (id: string, key: string) =>
    `/delivery/orders/${encodeURIComponent(id)}/checklist/${encodeURIComponent(key)}`,
  kcpToggle: (id: string, kcpCode: string) =>
    `/delivery/orders/${encodeURIComponent(id)}/kcp/${encodeURIComponent(kcpCode)}`,
  advanceStage: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/advance`,
  notifyStakeholders: (id: string) =>
    `/delivery/orders/${encodeURIComponent(id)}/stakeholders/notify`,
  risks: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/risks`,
  techLead: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/tech-lead`,
  review: (id: string) => `/delivery/orders/${encodeURIComponent(id)}/review`,
  analytics: '/delivery/analytics',
} as const;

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
  level: PmpRiskLog['level'];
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
  issueTypes: ServiceIssueTypeItem[];
  productLines: ProductLineEfficiencyItem[];
  source: DataSourceMode;
  fallbackReason?: string;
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

export function getChecklistItemsForHub(hub: PmpHubType): readonly PmpChecklistItemDef[] {
  return hub === 'projectDelivery' ? PMP_DELIVERY_CHECK_ITEMS : PMP_TEST_CHECK_ITEMS;
}

export function resolveDeliveryGrade(row: Pick<HubRow, 'deliveryGrade' | 'amount' | 'isIronTriangle'>): DeliveryGradeLevel {
  if (row.deliveryGrade) return row.deliveryGrade;
  return computeDeliveryGrade(row.amount || 0, Boolean(row.isIronTriangle));
}

export function summarizePmpChecklist(row: Pick<HubRow, 'pmpChecks'>, hub: PmpHubType): PmpChecklistSummary {
  const items = getChecklistItemsForHub(hub);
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
  row: Pick<HubRow, 'status' | 'isIronTriangle' | 'kcpGates'>,
  ironEnabled: boolean
) {
  if (!ironEnabled || !row.isIronTriangle) return null;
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
        r.title.toLowerCase().includes(kw) ||
        r.customer.toLowerCase().includes(kw) ||
        r.code.toLowerCase().includes(kw) ||
        r.owner.toLowerCase().includes(kw) ||
        (r.pmpTechOwner || '').toLowerCase().includes(kw) ||
        (r.brand || '').toLowerCase().includes(kw);
      if (!hit) return false;
    }
    return true;
  });

  return {
    items,
    metrics: computePmpOrdersMetrics(normalized, hub),
    stageCounts,
  };
}

/* ============================================================================
 * 1. 查询 PMP 项目交付 / POC 测试单列表
 * GET /api/v1/delivery/orders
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

  try {
    const qs = buildQueryString({
      hub,
      serviceMode: filters.serviceMode,
      stage: filters.stage,
      onlyIron: filters.onlyIron ? true : undefined,
      onlyRisk: filters.onlyRisk ? true : undefined,
      grade: filters.grade,
      keyword: filters.keyword?.trim(),
    });
    const res = await request<Partial<ListPmpOrdersResult> | HubRow[]>(
      `${DELIVERY_API_ENDPOINTS.orders}${qs}`,
      { method: 'GET', signal: options?.signal }
    );
    if (Array.isArray(res.data)) {
      return { ...filterOrdersLocally(res.data, hub, filters), source: 'remote' };
    }
    if (res.data?.items && Array.isArray(res.data.items)) {
      const localStats = filterOrdersLocally(res.data.items, hub, {});
      return {
        items: res.data.items,
        metrics: res.data.metrics ?? localStats.metrics,
        stageCounts: res.data.stageCounts ?? localStats.stageCounts,
        source: 'remote',
      };
    }
    return { ...buildLocal(), source: 'fallback', fallbackReason: '返回数据结构不完整' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { ...buildLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/* ============================================================================
 * 2. 勾选 / 取消 PMP 执行核对项（与 KCP1~KCP4 保持一致）
 * PATCH /api/v1/delivery/orders/:id/checklist/:key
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

  const computeLocal = (): Omit<ToggleChecklistItemResult, 'source' | 'fallbackReason'> => {
    const pmpChecks = { ...(row?.pmpChecks || {}), [key]: nextChecked };
    const summary = summarizePmpChecklist({ pmpChecks }, hub);
    const nextKcp: DeliveryKcpGates | undefined =
      hub === 'projectDelivery'
        ? {
            kcp1: row?.kcpGates?.kcp1 ?? false,
            kcp2: row?.kcpGates?.kcp2 ?? false,
            kcp3: row?.kcpGates?.kcp3 ?? false,
            kcp4: row?.kcpGates?.kcp4 ?? false,
            ...(key === 'kickoffMeeting' ? { kcp1: nextChecked } : {}),
            ...(key === 'hldReviewed' ? { kcp2: nextChecked } : {}),
            ...(key === 'outcomeSelfCheck' ? { kcp3: nextChecked } : {}),
            ...(key === 'acceptanceSigned' ? { kcp4: nextChecked } : {}),
          }
        : row?.kcpGates;

    const deliveryChecks =
      hub === 'projectDelivery'
        ? (() => {
            const arr = [...(row?.deliveryChecks || [false, false, false, false])];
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

  try {
    const res = await request<Partial<ToggleChecklistItemResult>>(
      DELIVERY_API_ENDPOINTS.checklistToggle(id, key),
      {
        method: 'PATCH',
        body: JSON.stringify({ hub, checked: nextChecked }),
      }
    );
    const local = computeLocal();
    return {
      ...local,
      ...res.data,
      source: 'remote',
    };
  } catch (err) {
    return { ...computeLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/* ============================================================================
 * 3. 切换大项目交付控制点 KCP1~KCP4 状态
 * PATCH /api/v1/delivery/orders/:id/kcp/:kcpCode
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

  const computeLocal = (): Omit<ToggleKcpGateResult, 'source' | 'fallbackReason'> => {
    const kcpGates: DeliveryKcpGates = {
      kcp1: row?.kcpGates?.kcp1 ?? false,
      kcp2: row?.kcpGates?.kcp2 ?? false,
      kcp3: row?.kcpGates?.kcp3 ?? false,
      kcp4: row?.kcpGates?.kcp4 ?? false,
      [kcpCode]: nextPassed,
    };
    const pmpChecks = { ...(row?.pmpChecks || {}) };
    if (kcpCode === 'kcp1') pmpChecks.kickoffMeeting = nextPassed;
    if (kcpCode === 'kcp2') pmpChecks.hldReviewed = nextPassed;
    if (kcpCode === 'kcp3') pmpChecks.outcomeSelfCheck = nextPassed;
    if (kcpCode === 'kcp4') pmpChecks.acceptanceSigned = nextPassed;

    const deliveryChecks = [...(row?.deliveryChecks || [false, false, false, false])];
    if (kcpCode === 'kcp4' && nextPassed) {
      deliveryChecks[3] = true;
    }

    return {
      id,
      kcpCode,
      passed: nextPassed,
      kcpGates,
      pmpChecks,
      deliveryChecks,
      valueConfirmedAt:
        kcpCode === 'kcp3' && nextPassed ? getTodayStr() : row?.valueConfirmedAt,
    };
  };

  if (API_MODE !== 'remote') {
    return { ...computeLocal(), source: 'mock' };
  }

  try {
    const res = await request<Partial<ToggleKcpGateResult>>(
      DELIVERY_API_ENDPOINTS.kcpToggle(id, kcpCode),
      {
        method: 'PATCH',
        body: JSON.stringify({ passed: nextPassed }),
      }
    );
    const local = computeLocal();
    return { ...local, ...res.data, source: 'remote' };
  } catch (err) {
    return { ...computeLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/* ============================================================================
 * 4. 推进 PMP 七步阶段（含 KCP1~KCP4 与终验文档校验）
 * POST /api/v1/delivery/orders/:id/advance
 * ========================================================================== */

export async function advancePmpStage(
  id: string,
  options?: { hub?: PmpHubType; currentRow?: HubRow; ironEnabled?: boolean }
): Promise<AdvancePmpStageResult> {
  const hub: PmpHubType = options?.hub ?? 'projectDelivery';
  const row = options?.currentRow;
  const ironEnabled = options?.ironEnabled ?? true;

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

    if (hub === 'projectDelivery' && ironEnabled && row?.isIronTriangle) {
      const requiredKcp = IRON_DELIVERY_KCP_LIST.find((k) => k.pmpGateBeforeStage === nextStage);
      if (requiredKcp && !row.kcpGates?.[requiredKcp.key]) {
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
    const res = await request<Partial<AdvancePmpStageResult>>(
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
    return {
      ...localResult,
      ...res.data,
      ok: res.data?.ok ?? true,
      source: 'remote',
    };
  } catch (err) {
    return { ...localResult, source: 'fallback', fallbackReason: getErrReason(err) };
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

  try {
    const res = await request<Partial<NotifyStakeholdersResult>>(
      DELIVERY_API_ENDPOINTS.notifyStakeholders(id),
      {
        method: 'POST',
        body: JSON.stringify({
          hub: payload.hub ?? 'projectDelivery',
          mode: payload.mode,
          location: payload.location,
          startDate: payload.startDate,
          endDate: payload.endDate,
          stakeholderIds: payload.stakeholderIds,
          subject: payload.subject,
        }),
      }
    );
    return { ...localResult, ...res.data, source: 'remote' };
  } catch (err) {
    return { ...localResult, source: 'fallback', fallbackReason: getErrReason(err) };
  }
}

/* ============================================================================
 * 6. 上报项目交付风险与阻塞
 * POST /api/v1/delivery/orders/:id/risks
 * ========================================================================== */

export async function reportPmpRisk(
  id: string,
  payload: ReportPmpRiskPayload
): Promise<ReportPmpRiskResult> {
  const localRisk: PmpRiskLog = {
    id: `risk-${Date.now()}`,
    level: payload.level,
    title: payload.title.trim(),
    impactDays: Math.max(1, Math.round(Number(payload.impactDays) || 1)),
    owner: payload.owner.trim() || '交付经理',
    status: '跟进中',
    createdAt: getTodayStr(),
  };

  if (API_MODE !== 'remote') {
    return { id, risk: localRisk, source: 'mock' };
  }

  try {
    const res = await request<Partial<ReportPmpRiskResult> & { risk?: PmpRiskLog }>(
      DELIVERY_API_ENDPOINTS.risks(id),
      {
        method: 'POST',
        body: JSON.stringify({
          hub: payload.hub ?? 'projectDelivery',
          level: localRisk.level,
          title: localRisk.title,
          impactDays: localRisk.impactDays,
          owner: localRisk.owner,
        }),
      }
    );
    return {
      id,
      risk: res.data?.risk ?? localRisk,
      source: 'remote',
    };
  } catch (err) {
    return { id, risk: localRisk, source: 'fallback', fallbackReason: getErrReason(err) };
  }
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

  try {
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
  } catch (err) {
    return {
      id,
      techLeadId,
      techLeadName,
      assignedAt,
      source: 'fallback',
      fallbackReason: getErrReason(err),
    };
  }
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

  try {
    const res = await request<Partial<SubmitCustomerReviewResult>>(
      DELIVERY_API_ENDPOINTS.review(id),
      {
        method: 'POST',
        body: JSON.stringify({
          hub: options?.hub ?? 'projectDelivery',
          scores: cleanScores,
          avgScore,
          customerName: options?.customerName,
          linkedContractCode: options?.linkedContractCode,
        }),
      }
    );
    return { ...localResult, ...res.data, source: 'remote' };
  } catch (err) {
    return { ...localResult, source: 'fallback', fallbackReason: getErrReason(err) };
  }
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
  const issueTypes: ServiceIssueTypeItem[] = rawIssues.map((it, idx) => {
    const val =
      idx === rawIssues.length - 1
        ? Math.max(1, totalTickets - allocated)
        : Math.max(1, Math.round(totalTickets * it.weight));
    allocated += val;
    return {
      name: it.name,
      value: val,
      sharePct: totalTickets > 0 ? Number(((val / totalTickets) * 100).toFixed(1)) : 0,
      avgHours: it.avgHours,
      firstFixRate: it.firstFixRate,
      color: it.color,
    };
  });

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
      totalTickets,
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

  try {
    const qs = buildQueryString({
      range: params.range ?? '6m',
      serviceMode: params.serviceMode,
    });
    const res = await request<Partial<DeliveryServiceAnalyticsData>>(
      `${DELIVERY_API_ENDPOINTS.analytics}${qs}`,
      { method: 'GET', signal: options?.signal }
    );
    if (res.data?.months && res.data?.summary && res.data?.matrixRows) {
      return {
        ...buildLocal(),
        ...res.data,
        source: 'remote',
      };
    }
    return { ...buildLocal(), source: 'fallback', fallbackReason: '返回数据结构不完整' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { ...buildLocal(), source: 'fallback', fallbackReason: getErrReason(err) };
  }
}
