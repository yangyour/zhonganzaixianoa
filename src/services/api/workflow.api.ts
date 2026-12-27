import type { FeatureKey } from '@/config/editions';
import { INITIAL_DELEGATIONS, INITIAL_WORKFLOW_TASKS, WORKFLOW_TEMPLATES } from '@/mock/workflows';
import { API_MODE, GO_API_ENDPOINTS, request } from '@/services/http';
import {
  getMockWorkflowTemplateByCode,
  listMockWorkflowTemplatesSync,
  type WorkflowFormFieldConfig,
  type WorkflowNodeConfig,
  type WorkflowTimeoutAction,
} from '@/services/api/workflowConfig.api';
import type {
  ApiMeta,
  ApprovalLogEntry,
  EquipmentLineItem,
  TaskState,
  WorkflowDelegation,
  WorkflowNode,
  WorkflowStatus,
  WorkflowTaskItem,
  WorkflowTemplate,
  WorkItemResult,
} from '@/types/oa';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';

export type WorkflowTemplateWithConfig = WorkflowTemplate & {
  enabled?: boolean;
  slaHours?: number;
  version?: number;
  allowSelfSelectCc?: boolean;
  timeoutAction?: WorkflowTimeoutAction;
  nodes?: WorkflowNodeConfig[];
  formSchema?: WorkflowFormFieldConfig[];
};

export type WorkflowViewMode =
  | 'todo'
  | 'unread'
  | 'finished'
  | 'read'
  | 'mine'
  | 'delegation'
  | 'query-instance'
  | 'query-task';

export interface WorkflowTaskFilters {
  subFilter?: string;
  keyword?: string;
  templateName?: string;
  initiator?: string;
  overdueOnly?: boolean;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export interface WorkflowTaskListResult {
  items: WorkflowTaskItem[];
  meta: ApiMeta;
}

export type WorkflowTaskActionType =
  | 'approve'
  | 'reject'
  | 'transfer'
  | 'addSign'
  | 'withdraw'
  | 'urge'
  | 'forwardRead'
  | 'forceComplete';

export interface ActOnTaskPayload {
  version?: string;
  action: WorkflowTaskActionType;
  comment?: string;
  targetUserId?: string;
  targetUserName?: string;
  rejectNodeName?: string;
  idempotencyKey?: string;
}

export interface ActOnTaskResult {
  ok: boolean;
  taskId: string;
  action: WorkflowTaskActionType;
  idempotencyKey: string;
  handledAt: string;
  message: string;
  task?: WorkflowTaskItem;
}

export interface BatchMarkReadResult {
  updatedCount: number;
  taskIds: string[];
  idempotencyKey: string;
}

export interface BatchApproveOptions {
  action?: 'approve' | 'transfer';
  targetUserId?: string;
  targetUserName?: string;
  idempotencyKey?: string;
}

export interface BatchApproveResult {
  processedCount: number;
  taskIds: string[];
  action: 'approve' | 'transfer';
  idempotencyKey: string;
}

export interface StartInstancePayload {
  templateId?: string;
  templateCode: string;
  templateName: string;
  title: string;
  customerName?: string;
  amount?: number;
  linkedProjectId?: string;
  marginRate?: number;
  items?: EquipmentLineItem[];
  urgency?: string;
  remark?: string;
  formData?: Record<string, unknown>;
  ccUserIds?: string[];
  idempotencyKey?: string;
}

export interface StartInstanceResult {
  id: string;
  instanceId: string;
  docNo: string;
  idempotencyKey: string;
  createdAt: string;
  task?: WorkflowTaskItem;
}

export interface CreateDelegationPayload {
  delegator: string;
  delegatorId?: string;
  delegatee: string;
  delegateeId?: string;
  type: WorkflowDelegation['type'];
  startDate: string;
  endDate: string;
  scope: string;
  templateCodes?: string[];
  status?: WorkflowDelegation['status'];
  idempotencyKey?: string;
}

export interface CreateDelegationResult {
  delegation: WorkflowDelegation;
  idempotencyKey: string;
}

export interface UpdateDelegationPayload {
  delegator?: string;
  delegatorId?: string;
  delegatee: string;
  delegateeId?: string;
  type: WorkflowDelegation['type'];
  startDate: string;
  endDate: string;
  scope: string;
  templateCodes?: string[];
  status?: WorkflowDelegation['status'];
}

export interface UpdateDelegationResult {
  delegation: WorkflowDelegation;
}

export interface DelegationCycleCheckResult {
  hasCycle: boolean;
  reason?: string;
  chain?: string[];
}

export interface ListTasksOptions {
  localTasks?: WorkflowTaskItem[];
  currentUserName?: string;
}

export interface ListTemplatesOptions {
  isFeatureEnabled?: (key: FeatureKey) => boolean;
  includeDisabled?: boolean;
}

const TEST_GARBAGE_PATTERN = /^(test_|测试应用|测试-|111$|ceshi)/i;

export const WORKFLOW_MUTATED_EVENT = 'oa:workflow-mutated';

let remoteTemplatesCache: Map<string, WorkflowTemplateWithConfig> = new Map();

export function getCachedTemplateConfig(code: string): WorkflowTemplateWithConfig | undefined {
  if (API_MODE !== 'remote') {
    const mockTpl = getMockWorkflowTemplateByCode(code);
    if (!mockTpl) return undefined;
    const base = TEMPLATE_BY_CODE.get(code);
    return {
      id: base?.id || mockTpl.code,
      code: mockTpl.code,
      name: mockTpl.name,
      category: mockTpl.category,
      subCategory: base?.subCategory,
      description: mockTpl.description,
      iconColor: base?.iconColor || 'bg-blue-600',
      avgDays: formatSlaHoursToAvgDays(mockTpl.slaHours),
      frequent: mockTpl.isHot,
      featureKey: (mockTpl.featureKey || base?.featureKey) as FeatureKey | undefined,
      hidden: mockTpl.hidden,
      enabled: mockTpl.enabled,
      slaHours: mockTpl.slaHours,
      version: mockTpl.version,
      allowSelfSelectCc: mockTpl.allowSelfSelectCc,
      timeoutAction: mockTpl.timeoutAction,
      nodes: mockTpl.nodes,
      formSchema: mockTpl.formSchema,
    };
  }
  return remoteTemplatesCache.get(code);
}

export function notifyWorkflowMutated(): void {
  remoteTemplatesCache = new Map();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WORKFLOW_MUTATED_EVENT));
  }
}

const USERNAME_ALIAS_MAP: Record<string, string> = {
  wusiqi: 'wusq',
};

export function resolveCanonicalUserId(username?: string, fallbackId?: string): string {
  const raw = (username || fallbackId || '').trim();
  if (!raw) return '';
  if (raw.startsWith('user:')) return raw;
  const mapped = USERNAME_ALIAS_MAP[raw] || raw;
  return `user:${mapped}`;
}

export function formatSlaHoursToAvgDays(slaHours?: number | null): string {
  if (typeof slaHours === 'number' && slaHours <= 0) return '系统默认';
  if (typeof slaHours !== 'number' || !Number.isFinite(slaHours) || slaHours <= 0) {
    return '1.0天';
  }
  if (slaHours >= 24) {
    return `${(slaHours / 24).toFixed(1)}天`;
  }
  return `${Math.round(slaHours)}小时`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateTime(raw?: string | null): string {
  if (!raw || raw === '-') return '-';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDateOnly(raw?: string | null): string {
  if (!raw || raw === '-') return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed.slice(0, 10);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatStayDuration(createdAt?: string | null, actedAt?: string | null): string {
  if (!createdAt) return '-';
  const startMs = Date.parse(createdAt);
  if (Number.isNaN(startMs)) return '-';
  const endMs = actedAt ? Date.parse(actedAt) : Date.now();
  const diffMs = Math.max(0, (Number.isNaN(endMs) ? Date.now() : endMs) - startMs);
  const totalMinutes = Math.floor(diffMs / 60000);
  if (totalMinutes < 1) return '刚刚';
  if (totalMinutes < 60) return `${totalMinutes}分钟`;
  const totalHours = Math.floor(totalMinutes / 60);
  const remMins = totalMinutes % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `${totalHours}小时${remMins}分` : `${totalHours}小时`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}天${remHours}小时` : `${days}天`;
}

function mapBackendWorkflowStatus(status?: string | null): WorkflowStatus {
  switch ((status || '').trim()) {
    case 'RUNNING':
    case '进行中':
      return '进行中';
    case 'APPROVED':
    case '已完成':
      return '已完成';
    case 'REJECTED':
    case '流程异常':
    case '已驳回':
      return '流程异常';
    case 'WITHDRAWN':
    case 'CANCELLED':
    case '已作废':
      return '已作废';
    case 'DRAFT':
    case '审批草稿':
      return '审批草稿';
    default:
      return '进行中';
  }
}

function mapBackendTaskState(
  state?: string | null,
  taskType?: string | null,
  isRead?: boolean,
  instanceStatus?: string | null
): TaskState {
  switch ((state || '').trim()) {
    case 'DONE':
    case '已完成':
      return '已完成';
    case 'CANCELLED':
    case '被取消':
      return '被取消';
    case 'PENDING':
      return taskType === 'CC' && !isRead ? '未打开' : '处理中';
    case '未打开':
      return '未打开';
    case '处理中':
      return '处理中';
    default:
      if (instanceStatus === 'APPROVED' || instanceStatus === 'REJECTED') return '已完成';
      if (instanceStatus === 'WITHDRAWN' || instanceStatus === 'CANCELLED') return '被取消';
      return '处理中';
  }
}

function mapBackendResult(
  rawResult?: string | null,
  state?: string | null,
  instanceStatus?: string | null
): WorkItemResult {
  if (state === 'CANCELLED') return '被取消';
  const trimmed = (rawResult || '').trim();
  if (
    trimmed === '待处理' ||
    trimmed === '同意' ||
    trimmed === '驳回' ||
    trimmed === '转办' ||
    trimmed === '被取消'
  ) {
    return trimmed;
  }
  if (trimmed === '已阅') {
    return '已阅' as unknown as WorkItemResult;
  }
  switch ((instanceStatus || '').trim()) {
    case 'APPROVED':
      return '同意';
    case 'REJECTED':
      return '驳回';
    case 'WITHDRAWN':
    case 'CANCELLED':
      return '被取消';
    default:
      return '待处理';
  }
}

interface BackendPerson {
  id?: string;
  name?: string;
}

interface BackendNode {
  id?: string;
  label?: string;
  role?: string;
  type?: string;
  assignee?: string;
  assignees?: BackendPerson[];
  status?: string;
  completedAt?: string;
}

interface BackendApprovalLog {
  id?: number | string;
  instanceId?: string;
  taskId?: string | null;
  nodeIndex?: number;
  nodeName?: string;
  actorId?: string;
  actorName?: string;
  operator?: string;
  department?: string;
  action?: string;
  comment?: string;
  targetId?: string;
  targetName?: string;
  createdAt?: string;
  timestamp?: string;
}

interface BackendTaskRecord {
  id?: string;
  instanceId?: string;
  docNo?: string;
  instanceNo?: string;
  templateCode?: string;
  templateName?: string;
  category?: string;
  title?: string;
  nodeIndex?: number;
  nodeName?: string;
  currentNode?: string;
  assigneeId?: string;
  assigneeName?: string;
  assignee?: string;
  initiatorId?: string;
  initiatorName?: string;
  initiator?: string;
  deptName?: string;
  initiatorOrg?: string;
  taskType?: string;
  state?: string;
  taskState?: string;
  status?: string;
  workflowStatus?: string;
  result?: string;
  comment?: string;
  isRead?: boolean;
  isUnread?: boolean;
  isMyInitiated?: boolean;
  delegatedFrom?: string;
  source?: WorkflowTaskItem['source'];
  version?: number | string;
  amount?: number | string;
  summaryAmount?: number;
  customerName?: string;
  slaDeadline?: string;
  dueDate?: string;
  isOverdue?: boolean;
  actedAt?: string | null;
  handledAt?: string;
  createdAt?: string;
  receivedAt?: string;
  stayDuration?: string;
  nodes?: BackendNode[];
  logs?: BackendApprovalLog[];
}

interface BackendInstanceDetail {
  instance?: BackendTaskRecord & {
    currentNodeIndex?: number;
    formData?: Record<string, unknown> | string;
    nodes?: BackendNode[];
    relatedBizId?: string;
    relatedBizType?: string;
  };
  nodes?: BackendNode[];
  tasks?: BackendTaskRecord[];
  logs?: BackendApprovalLog[];
}

interface BackendTemplateRecord {
  id?: string;
  code: string;
  name: string;
  category: string;
  subCategory?: string;
  description?: string;
  iconColor?: string;
  slaHours?: number;
  avgDays?: string;
  isHot?: boolean;
  frequent?: boolean;
  featureKey?: string;
  enabled?: boolean;
  hidden?: boolean;
  version?: number;
  allowSelfSelectCc?: boolean;
  timeoutAction?: WorkflowTimeoutAction;
  nodes?: WorkflowNodeConfig[];
  formSchema?: WorkflowFormFieldConfig[];
}

interface BackendDelegationRecord {
  id: string;
  delegator?: string;
  delegatorId?: string;
  delegatorName?: string;
  delegatee?: string;
  delegateeId?: string;
  delegateeName?: string;
  type?: WorkflowDelegation['type'];
  delegationType?: string;
  scope?: string;
  scopeTemplates?: string[];
  startDate?: string;
  endDate?: string;
  status?: WorkflowDelegation['status'];
  active?: boolean;
}

const TEMPLATE_BY_CODE = new Map(WORKFLOW_TEMPLATES.map((t) => [t.code, t]));

function mapBackendLogAction(action?: string): ApprovalLogEntry['action'] {
  switch ((action || '').trim()) {
    case 'start':
    case '发起申请':
      return '发起申请';
    case 'approve':
    case 'force_complete':
    case '同意':
      return '同意';
    case 'reject':
    case '驳回':
      return '驳回';
    case 'transfer':
    case '转办':
      return '转办';
    case 'add_sign':
    case 'addSign':
    case '加签':
      return '加签';
    case 'read':
    case 'forward_read':
    case 'forwardRead':
    case '传阅':
      return '传阅';
    case 'urge':
    case '催办':
      return '催办';
    case 'withdraw':
    case '撤回':
      return '撤回';
    case '批量同意':
      return '批量同意';
    default:
      return '评论';
  }
}

function defaultLogComment(l: BackendApprovalLog): string {
  switch ((l.action || '').trim()) {
    case 'start':
      return '发起流程申请';
    case 'approve':
      return '同意，审批通过';
    case 'force_complete':
      return '终审放行，流转归档';
    case 'reject':
      return '退回修订';
    case 'transfer':
      return l.targetName ? `转办给 ${l.targetName} 继续处理` : '转办处理';
    case 'add_sign':
    case 'addSign':
      return l.targetName ? `加签 ${l.targetName} 会签审批` : '发起加签会签';
    case 'read':
      return '已阅知';
    case 'forward_read':
    case 'forwardRead':
      return l.targetName ? `二次传阅给 ${l.targetName}` : '发起传阅';
    case 'urge':
      return '发送催办提醒';
    case 'withdraw':
      return '撤回流程';
    default:
      return '已处理';
  }
}

function mapBackendNodes(
  rawNodes: BackendNode[] | undefined,
  rawLogs: BackendApprovalLog[] = [],
  instanceCreatedAt?: string
): WorkflowNode[] {
  if (!Array.isArray(rawNodes)) return [];
  return rawNodes.map((n, idx) => {
    const rawStatus = (n.status || 'pending').trim().toLowerCase();
    const status: WorkflowNode['status'] =
      rawStatus === 'done'
        ? 'done'
        : rawStatus === 'active'
        ? 'active'
        : rawStatus === 'rejected' || rawStatus === 'error'
        ? 'error'
        : 'pending';

    const assignee =
      n.assignee ||
      (Array.isArray(n.assignees) && n.assignees.length > 0
        ? n.assignees.map((p) => p.name || p.id || '').filter(Boolean).join('、')
        : n.type === 'START' || n.type === 'END'
        ? '系统'
        : undefined);

    let completedAt = n.completedAt;
    if (!completedAt && status === 'done') {
      const nodeLogs = rawLogs.filter((l) => l.nodeIndex === idx && l.createdAt);
      const lastLog = nodeLogs[nodeLogs.length - 1];
      if (lastLog?.createdAt) {
        completedAt = formatDateTime(lastLog.createdAt);
      } else if (idx === 0 && instanceCreatedAt) {
        completedAt = formatDateTime(instanceCreatedAt);
      }
    }

    return {
      id: n.id || `node-${idx}`,
      label: n.label || `节点 ${idx + 1}`,
      role: n.role || '审批节点',
      assignee,
      status,
      completedAt,
    };
  });
}

function mapBackendLogs(
  rawLogs: BackendApprovalLog[] | undefined,
  nodes: WorkflowNode[],
  defaultDept = ''
): ApprovalLogEntry[] {
  if (!Array.isArray(rawLogs)) return [];
  return rawLogs.map((l, idx) => {
    const nodeName =
      l.nodeName ||
      (typeof l.nodeIndex === 'number' && nodes[l.nodeIndex]?.label) ||
      (l.action === 'start' ? '提交申请' : '审批节点');
    return {
      id: l.id !== undefined ? String(l.id) : `log-${idx}`,
      nodeName,
      operator: l.operator || l.actorName || l.actorId || '系统',
      department: l.department || (l.action === 'start' ? defaultDept : ''),
      action: mapBackendLogAction(l.action),
      comment: l.action === 'reject' && l.targetName
        ? [`退回至${l.targetName}`, l.comment?.trim()].filter(Boolean).join(' · ')
        : (l.comment || '').trim() || defaultLogComment(l),
      timestamp: l.timestamp || formatDateTime(l.createdAt),
    };
  });
}

function parseAmount(raw?: number | string | null): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function mapBackendTaskItem(raw: BackendTaskRecord, mode?: WorkflowViewMode): WorkflowTaskItem {
  const workflowStatus = mapBackendWorkflowStatus(raw.workflowStatus || raw.status);
  const isUnread =
    raw.isUnread !== undefined
      ? Boolean(raw.isUnread)
      : (raw.taskType === 'CC' && raw.state === 'PENDING' && !raw.isRead) || mode === 'unread';
  const isRead =
    raw.isRead !== undefined
      ? raw.taskType === 'CC'
        ? Boolean(raw.isRead) || raw.state === 'DONE'
        : Boolean(raw.isRead)
      : mode === 'read';
  const taskState = mapBackendTaskState(raw.taskState || raw.state, raw.taskType, isRead, raw.status);
  const result = mapBackendResult(raw.result, raw.state, raw.status);
  const source: WorkflowTaskItem['source'] =
    raw.source ||
    (raw.delegatedFrom ? '系统转办' : raw.taskType === 'CC' || isUnread || isRead ? '传阅' : '正常流转');
  const nodes = mapBackendNodes(raw.nodes, raw.logs || [], raw.createdAt);
  const logs = mapBackendLogs(raw.logs, nodes, raw.deptName || raw.initiatorOrg || '');

  const rawDocNo = raw.docNo || raw.instanceNo || raw.id || '-';
  const cleanDocNo = rawDocNo.replace(/^XSJC-/i, 'POC-');
  const cleanTitle = (raw.title || raw.templateName || '未命名流程')
    .replace(/\bPOC\s+POC\b/gi, 'POC')
    .replace(/销售借测申请/g, 'POC 测试审批');

  return {
    id: raw.id || raw.instanceId || '',
    instanceId: raw.instanceId || raw.id || '',
    docNo: cleanDocNo,
    title: cleanTitle,
    templateName: raw.templateName || '业务流程',
    category: raw.category || TEMPLATE_BY_CODE.get(raw.templateCode || '')?.category || '业务流程',
    currentNode: raw.currentNode || raw.nodeName || (workflowStatus === '已完成' ? '已归档' : '审批中'),
    stayDuration: raw.stayDuration || formatStayDuration(raw.createdAt, raw.actedAt),
    isOverdue: Boolean(raw.isOverdue),
    dueDate: raw.dueDate || formatDateTime(raw.slaDeadline),
    initiator: raw.initiator || raw.initiatorName || '系统',
    initiatorOrg: raw.initiatorOrg || raw.deptName || '',
    assignee: !raw.taskType && ['已完成', '已作废', '流程异常'].includes(workflowStatus)
      ? '-' : raw.assignee || raw.assigneeName || '-',
    source,
    receivedAt: raw.receivedAt || formatDateTime(raw.createdAt),
    handledAt: raw.handledAt || (raw.actedAt ? formatDateTime(raw.actedAt) : undefined),
    result,
    workflowStatus,
    taskState,
    isUnread,
    isRead,
    isMyInitiated: raw.isMyInitiated !== undefined ? Boolean(raw.isMyInitiated) : mode === 'mine',
    summaryAmount: parseAmount(raw.summaryAmount ?? raw.amount),
    customerName: raw.customerName || undefined,
    version: raw.version !== undefined && raw.version !== null ? String(raw.version) : undefined,
    nodes,
    logs,
  };
}

export type WorkflowDetail = WorkflowTaskItem & {
  priceApprovalId?: string;
  returnNodes?: string[];
  applicationFields?: { label: string; value: string }[];
};

const KNOWN_SYSTEM_FORM_KEYS = new Set([
  'date',
  'supplierName',
  'linkedContractCode',
  'customerName',
  'customerId',
  'brand',
  'businessType',
  'paymentTermDays',
  'expiryDate',
  'items',
  'urgency',
  'remark',
  'linkedProjectId',
  'projectId',
  'marginRate',
  'ccUserIds',
  'selectedApprovers',
]);

function applicationFields(form: Record<string, unknown>, templateCode?: string) {
  const fields: { label: string; value: string }[] = [];
  const add = (label: string, value: unknown) => {
    if (typeof value === 'string' && value.trim()) fields.push({ label, value });
  };
  add('报销日期', form.date);
  add('供应商', form.supplierName);
  add('销售合同', form.linkedContractCode);
  if (!form.customerName) add('客户编号', form.customerId);
  add('品牌', form.brand);
  add('业务类型', form.businessType);
  if (typeof form.paymentTermDays === 'number' && !form.supplierName) add('账期', `${form.paymentTermDays} 天`);
  add('到期日期', form.expiryDate);
  if (Array.isArray(form.items)) {
    for (const row of form.items) {
      if (!row || typeof row !== 'object') continue;
      if (typeof row.category === 'string' && typeof row.amount === 'number') {
        add(row.category, [`¥${row.amount.toFixed(2)}`, typeof row.remark === 'string' && row.remark !== form.remark ? row.remark : ''].filter(Boolean).join(' · '));
      } else if (typeof row.productName === 'string') {
        const quantity = row.qty ?? row.quantity;
        const price = row.unitPrice;
        if (typeof quantity !== 'number') continue;
        const amount = (typeof price === 'number' || typeof price === 'string') && Number.isFinite(Number(price))
          ? ` × ¥${Number(price).toFixed(2)}` : '';
        add(row.productName, `${quantity}${amount}`);
      }
    }
  }
  const schema = templateCode ? getCachedTemplateConfig(templateCode)?.formSchema || [] : [];
  const labelByKey = new Map(schema.map((f) => [f.key, f]));
  for (const [k, rawVal] of Object.entries(form)) {
    if (KNOWN_SYSTEM_FORM_KEYS.has(k) || rawVal === undefined || rawVal === null || rawVal === '') continue;
    if (typeof rawVal === 'object') continue;
    const def = labelByKey.get(k);
    const label = def?.label || k;
    const formatted =
      typeof rawVal === 'boolean'
        ? rawVal
          ? '是'
          : '否'
        : def?.unit
        ? `${String(rawVal)} ${def.unit}`
        : String(rawVal);
    if (formatted.trim()) fields.push({ label, value: formatted });
  }
  return fields;
}

function mapBackendInstanceDetail(payload: BackendInstanceDetail | BackendTaskRecord): WorkflowDetail | null {
  if (!payload) return null;
  if ('instance' in payload && payload.instance) {
    const inst = payload.instance;
    const rawNodes = Array.isArray(payload.nodes)
      ? payload.nodes
      : Array.isArray(inst.nodes)
      ? inst.nodes
      : [];
    const rawLogs = Array.isArray(payload.logs) ? payload.logs : [];
    const rawTasks = Array.isArray(payload.tasks) ? payload.tasks : [];

    const nodes = mapBackendNodes(rawNodes, rawLogs, inst.createdAt);
    const logs = mapBackendLogs(rawLogs, nodes, inst.deptName || '');

    let formObj: Record<string, unknown> = {};
    if (inst.formData && typeof inst.formData === 'object') {
      formObj = inst.formData;
    } else if (typeof inst.formData === 'string') {
      try {
        const parsed = JSON.parse(inst.formData);
        if (parsed && typeof parsed === 'object') formObj = parsed;
      } catch {
        // ignore malformed formData
      }
    }

    const activeIdx = typeof inst.currentNodeIndex === 'number' ? inst.currentNodeIndex : -1;
    const currentNodeObj = activeIdx >= 0 && activeIdx < nodes.length ? nodes[activeIdx] : undefined;
    const pendingTasks = rawTasks.filter((t) => t.state === 'PENDING' && t.taskType === 'APPROVE');
    const assigneeNames = pendingTasks
      .map((t) => t.assigneeName || t.assigneeId || '')
      .filter(Boolean);
    const activeAssignee =
      assigneeNames.length > 0
        ? Array.from(new Set(assigneeNames)).join('、')
        : currentNodeObj?.assignee || (inst.status === 'APPROVED' ? '已归档' : '-');

    const remark = typeof formObj.remark === 'string' ? formObj.remark.trim() : '';
    if (remark && logs.length > 0 && logs[0].comment === '发起流程申请') {
      logs[0] = { ...logs[0], comment: remark };
    }

    const customerName =
      typeof formObj.customerName === 'string' && formObj.customerName.trim()
        ? formObj.customerName.trim()
        : inst.customerName || undefined;
    const marginRate =
      typeof formObj.marginRate === 'number' && Number.isFinite(formObj.marginRate)
        ? formObj.marginRate
        : undefined;
    const linkedProjectId =
      (typeof formObj.linkedProjectId === 'string' && formObj.linkedProjectId) ||
      (typeof formObj.projectId === 'string' && formObj.projectId) ||
      (inst.relatedBizType === 'project' && inst.relatedBizId) ||
      undefined;

    const base = mapBackendTaskItem({
      ...inst,
      instanceId: inst.id,
      nodeName: currentNodeObj?.label || inst.nodeName,
      assigneeName: activeAssignee,
      customerName,
    });

    return {
      ...base,
      customerName,
      marginRate,
      linkedProjectId,
      applicationFields: applicationFields(formObj, inst.templateCode),
      returnNodes: rawNodes.flatMap((node, index) =>
        index < activeIdx && node.label && (node.type === 'SUBMIT' || (node.type === 'APPROVE' &&
          rawNodes.filter((n) => n.label === node.label).length === 1 &&
          rawTasks.some((t) => t.nodeIndex === index && t.state === 'DONE' && t.result === '同意')))
          ? [node.label] : []),
      nodes,
      logs,
    };
  }

  return mapBackendTaskItem(payload as BackendTaskRecord);
}

export function mapBackendTemplate(raw: BackendTemplateRecord): WorkflowTemplateWithConfig {
  const fallback = TEMPLATE_BY_CODE.get(raw.code);
  return {
    id: raw.id || raw.code,
    code: raw.code,
    name: raw.name,
    category: raw.category,
    subCategory: raw.subCategory || fallback?.subCategory,
    description: raw.description || fallback?.description || '',
    iconColor: raw.iconColor || fallback?.iconColor || 'bg-blue-600',
    avgDays: raw.avgDays || formatSlaHoursToAvgDays(raw.slaHours),
    frequent: Boolean(raw.frequent ?? raw.isHot),
    featureKey: (raw.featureKey || fallback?.featureKey) as FeatureKey | undefined,
    enabled: raw.enabled !== false,
    hidden: Boolean(raw.hidden),
    slaHours: raw.slaHours,
    version: raw.version,
    allowSelfSelectCc: raw.allowSelfSelectCc !== false,
    timeoutAction: raw.timeoutAction,
    nodes: Array.isArray(raw.nodes) ? raw.nodes : undefined,
    formSchema: Array.isArray(raw.formSchema) ? raw.formSchema : [],
  };
}

function mapBackendDelegation(raw: BackendDelegationRecord): WorkflowDelegation {
  const startDate = formatDateOnly(raw.startDate);
  const endDate = formatDateOnly(raw.endDate);
  const today = getTodayStr();
  let status: WorkflowDelegation['status'];
  if (raw.status === '生效中' || raw.status === '已到期' || raw.status === '已停用') {
    status = raw.status;
  } else if (raw.active === false) {
    status = '已停用';
  } else if (endDate && endDate < today) {
    status = '已到期';
  } else {
    status = '生效中';
  }

  const rawType = (raw.type || raw.delegationType || '').trim();
  const type: WorkflowDelegation['type'] =
    rawType === 'ALL' || rawType === '全权代理委托'
      ? '全权代理委托'
      : rawType === 'TEMPLATE' || rawType === '指定模板委托'
      ? '指定模板委托'
      : '流程审批委托';

  const scope =
    (raw.scope && raw.scope.trim()) ||
    (Array.isArray(raw.scopeTemplates) && raw.scopeTemplates.length > 0
      ? raw.scopeTemplates.map((code) => TEMPLATE_BY_CODE.get(code)?.name || code).join('、')
      : '全部业务流程');

  return {
    id: raw.id,
    delegator: raw.delegator || raw.delegatorName || raw.delegatorId || '-',
    delegatee: raw.delegatee || raw.delegateeName || raw.delegateeId || '-',
    type,
    startDate,
    endDate,
    status,
    scope,
  };
}

/** 正在执行中的幂等请求去重表，防并发双击 */
const inFlightRequests = new Map<string, Promise<unknown>>();

export function generateIdempotencyKey(prefix = 'wf'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${rand}`;
}

async function runIdempotent<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== null) {
      search.set(k, String(v));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

/**
 * 过滤测试垃圾模板，确保目录始终保持纯净正式流程
 */
export function isTestGarbageTemplate(tpl: Pick<WorkflowTemplate, 'code' | 'name' | 'category'>): boolean {
  return (
    TEST_GARBAGE_PATTERN.test(tpl.code.trim()) ||
    TEST_GARBAGE_PATTERN.test(tpl.name.trim()) ||
    tpl.category.includes('测试')
  );
}

export function sanitizeOfficialTemplates<T extends WorkflowTemplateWithConfig>(
  templates: T[],
  isFeatureEnabled?: (key: FeatureKey) => boolean
): T[] {
  return templates.filter((tpl) => {
    if (tpl.enabled === false || tpl.hidden || isTestGarbageTemplate(tpl)) return false;
    if (isFeatureEnabled && tpl.featureKey && !isFeatureEnabled(tpl.featureKey)) {
      return false;
    }
    return true;
  });
}

function datesOverlap(startA?: string, endA?: string, startB?: string, endB?: string): boolean {
  if (!startA || !endA || !startB || !endB) return true;
  return startA <= endB && startB <= endA;
}

/**
 * 流程委托循环链路检测（拦截本人委托本人 A→A，以及直接/间接环路 A→B→A、A→B→C→A）
 */
export function detectDelegationCycle(
  delegator: string,
  delegatee: string,
  existingDelegations: WorkflowDelegation[],
  dateRange?: { startDate?: string; endDate?: string },
  excludeId?: string
): DelegationCycleCheckResult {
  const from = delegator.trim();
  const to = delegatee.trim();

  if (!from || !to) {
    return { hasCycle: false };
  }

  if (from === to) {
    return {
      hasCycle: true,
      chain: [from, to],
      reason: '不能将流程委托给自己，请选择其他受托人',
    };
  }

  if (dateRange?.startDate && dateRange?.endDate && dateRange.startDate > dateRange.endDate) {
    return {
      hasCycle: true,
      reason: '委托开始日期不能晚于结束日期',
    };
  }

  // 构建生效中且时间段重叠的有向图
  const graph = new Map<string, string[]>();
  for (const rule of existingDelegations) {
    if (excludeId && rule.id === excludeId) continue;
    if (rule.status === '已停用' || rule.status === '已到期') continue;
    if (!datesOverlap(dateRange?.startDate, dateRange?.endDate, rule.startDate, rule.endDate)) {
      continue;
    }
    const nextList = graph.get(rule.delegator) || [];
    if (!nextList.includes(rule.delegatee)) {
      nextList.push(rule.delegatee);
      graph.set(rule.delegator, nextList);
    }
  }

  // BFS 检查从 delegatee 出发是否能回到 delegator
  const queue: string[][] = [[from, to]];
  const visited = new Set<string>([to]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const current = path[path.length - 1];
    const neighbors = graph.get(current) || [];
    for (const next of neighbors) {
      if (next === from) {
        const cycleChain = [...path, from];
        return {
          hasCycle: true,
          chain: cycleChain,
          reason: `检测到循环委托链路（${cycleChain.join(' → ')}），请更换受托人或错开委托时段`,
        };
      }
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([...path, next]);
      }
    }
  }

  return { hasCycle: false };
}

function filterLocalTasksByMode(
  tasks: WorkflowTaskItem[],
  mode: WorkflowViewMode,
  currentUserName = '向望俊'
): WorkflowTaskItem[] {
  switch (mode) {
    case 'todo':
      return tasks.filter((t) => !t.isUnread && !t.isRead && t.result === '待处理');
    case 'unread':
      return tasks.filter((t) => Boolean(t.isUnread));
    case 'finished':
      return tasks.filter((t) => !t.isUnread && !t.isRead && t.result !== '待处理');
    case 'read':
      return tasks.filter((t) => Boolean(t.isRead));
    case 'mine':
      return tasks.filter((t) => t.isMyInitiated || t.initiator === currentUserName);
    case 'query-instance':
    case 'query-task':
      return tasks;
    default:
      return [];
  }
}

/**
 * 1. 查询 8 大视图任务/实例列表
 */
export async function listTasks(
  mode: WorkflowViewMode,
  filters: WorkflowTaskFilters = {},
  options: ListTasksOptions = {}
): Promise<WorkflowTaskListResult> {
  const page = filters.page || 1;
  const pageSize = filters.pageSize || 20;

  if (mode === 'delegation') {
    return { items: [], meta: { page, pageSize, total: 0 } };
  }

  if (API_MODE === 'remote') {
    const qs = buildQueryString({
      mode,
      subFilter: filters.subFilter && filters.subFilter !== '全部' ? filters.subFilter : undefined,
      keyword: filters.keyword?.trim(),
      templateName: filters.templateName,
      initiator: filters.initiator?.trim(),
      overdueOnly: filters.overdueOnly ? 'true' : undefined,
      page,
      pageSize,
      sortBy: filters.sortBy,
      sortDir: filters.sortDir,
    });
    const res = await request<BackendTaskRecord[] | { items: BackendTaskRecord[]; total?: number }>(
      `${GO_API_ENDPOINTS.workflows.tasks}${qs}`
    );
    const rawItems = Array.isArray(res.data) ? res.data : res.data?.items || [];
    const items = rawItems.map((item) => mapBackendTaskItem(item, mode));
    const total = res.meta?.total ?? (Array.isArray(res.data) ? items.length : res.data?.total ?? items.length);
    return {
      items,
      meta: { page: res.meta?.page ?? page, pageSize: res.meta?.pageSize ?? pageSize, total },
    };
  }

  const source = options.localTasks || INITIAL_WORKFLOW_TASKS;
  const base = filterLocalTasksByMode(source, mode, options.currentUserName);
  const filtered = base.filter((t) => {
    if (filters.subFilter && filters.subFilter !== '全部') {
      if (mode === 'todo') {
        if (filters.subFilter === '系统转办' && t.source !== '系统转办') return false;
        if (filters.subFilter === '已超时' && !t.isOverdue) return false;
      } else if (mode === 'mine' || mode === 'query-instance') {
        if (t.workflowStatus !== filters.subFilter) return false;
      } else if (mode === 'query-task') {
        if (t.taskState !== filters.subFilter) return false;
      }
    }
    if (filters.overdueOnly && !t.isOverdue) return false;
    if (filters.keyword?.trim()) {
      const kw = filters.keyword.trim().toLowerCase();
      const hit =
        t.title.toLowerCase().includes(kw) ||
        t.docNo.toLowerCase().includes(kw) ||
        t.templateName.toLowerCase().includes(kw) ||
        t.initiator.toLowerCase().includes(kw) ||
        (t.customerName || '').toLowerCase().includes(kw);
      if (!hit) return false;
    }
    if (filters.templateName && t.templateName !== filters.templateName) return false;
    if (filters.initiator?.trim() && !t.initiator.includes(filters.initiator.trim())) return false;
    return true;
  });

  const start = (page - 1) * pageSize;
  return {
    items: filtered.slice(start, start + pageSize),
    meta: { page, pageSize, total: filtered.length },
  };
}

/**
 * 2. 查询单条任务/实例详情
 */
export async function getTaskDetail(
  id: string,
  fallbackTasks?: WorkflowTaskItem[],
  taskId?: string
): Promise<WorkflowDetail | null> {
  if (API_MODE === 'remote') {
    const res = await request<BackendInstanceDetail | BackendTaskRecord>(
      `${GO_API_ENDPOINTS.workflows.instances}/${encodeURIComponent(id)}`
    );
    const mapped = res.data ? mapBackendInstanceDetail(res.data) : null;
    if (!mapped) return null;
    const instance = 'instance' in res.data ? res.data.instance : undefined;
    const detail = {
      ...mapped,
      priceApprovalId: instance?.relatedBizType === 'priceApproval' ? instance.relatedBizId : undefined,
    };
    if (!taskId || taskId === detail.instanceId) return detail;
    // 实例可能已经流转。当前办理权和版本必须取自点开的那条任务。
    const task = 'tasks' in res.data && res.data.tasks?.find((item) => item.id === taskId);
    if (!task || task.instanceId !== detail.instanceId) return null;
    const latest = mapBackendTaskItem({ ...task, workflowStatus: detail.workflowStatus });
    return {
      ...detail,
      id: taskId,
      version: latest.version,
      taskState: latest.taskState,
      result: latest.result,
      isRead: latest.isRead,
      isUnread: latest.isUnread,
      source: latest.source,
      receivedAt: latest.receivedAt,
      handledAt: latest.handledAt,
      stayDuration: latest.stayDuration,
    };
  }
  const source = fallbackTasks || INITIAL_WORKFLOW_TASKS;
  return source.find((t) => t.id === id || t.instanceId === id) || null;
}

/**
 * 3. 执行单条审批/流转动作（同意/驳回/转办/加签/撤回/催办/二次传阅/终审放行），内置防重 Idempotency-Key
 */
export async function actOnTask(id: string, payload: ActOnTaskPayload): Promise<ActOnTaskResult> {
  const idempotencyKey = payload.idempotencyKey || generateIdempotencyKey(`act-${payload.action}`);
  const dedupeKey = `act:${id}:${payload.action}:${idempotencyKey}`;

  return runIdempotent(dedupeKey, async () => {
    if (API_MODE === 'remote') {
      const res = await request<ActOnTaskResult>(GO_API_ENDPOINTS.workflows.action(encodeURIComponent(id)), {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          action: payload.action,
          version: payload.version ? Number(payload.version) : undefined,
          comment: payload.comment?.trim() || '',
          targetUserId: payload.targetUserId,
          targetUserName: payload.targetUserName,
          rejectNodeName: payload.rejectNodeName,
          idempotencyKey,
        }),
      });
      if (res.data?.taskId !== id) throw new Error('未收到任务处理结果');
      return {
        ...res.data,
        ok: true,
        taskId: id,
        action: payload.action,
        idempotencyKey,
        handledAt: res.data?.handledAt || getNowMinuteStr(),
        message: res.data?.message || res.message || '操作已提交',
      };
    }

    return {
      ok: true,
      taskId: id,
      action: payload.action,
      idempotencyKey,
      handledAt: getNowMinuteStr(),
      message: '操作成功',
    };
  });
}

/**
 * 4. 待阅任务批量标记已阅
 */
export async function batchMarkRead(ids: string[], idempotencyKey?: string): Promise<BatchMarkReadResult> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const key = idempotencyKey || generateIdempotencyKey('batch-read');
  if (uniqueIds.length === 0) {
    return { updatedCount: 0, taskIds: [], idempotencyKey: key };
  }

  return runIdempotent(`batch-read:${key}`, async () => {
    if (API_MODE === 'remote') {
      const res = await request<{ updatedCount?: number }>(`${GO_API_ENDPOINTS.workflows.tasks}/batch-read`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ taskIds: uniqueIds, idempotencyKey: key }),
      });
      if (res.data?.updatedCount !== uniqueIds.length) throw new Error('处理数量不一致，请刷新后确认');
      return {
        updatedCount: res.data.updatedCount,
        taskIds: uniqueIds,
        idempotencyKey: key,
      };
    }
    return { updatedCount: uniqueIds.length, taskIds: uniqueIds, idempotencyKey: key };
  });
}

/**
 * 5. 待办批量审批（批量同意 / 批量转办）
 */
export async function batchApprove(
  ids: string[],
  comment = '',
  options: BatchApproveOptions = {}
): Promise<BatchApproveResult> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const action = options.action || 'approve';
  const key = options.idempotencyKey || generateIdempotencyKey(`batch-${action}`);
  if (uniqueIds.length === 0) {
    return { processedCount: 0, taskIds: [], action, idempotencyKey: key };
  }

  return runIdempotent(`batch-${action}:${key}`, async () => {
    if (API_MODE === 'remote') {
      const res = await request<{ processedCount?: number }>(`${GO_API_ENDPOINTS.workflows.tasks}/batch-approve`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({
          taskIds: uniqueIds,
          action,
          comment: comment.trim(),
          targetUserId: options.targetUserId,
          targetUserName: options.targetUserName,
          idempotencyKey: key,
        }),
      });
      if (res.data?.processedCount !== uniqueIds.length) throw new Error('处理数量不一致，请刷新后确认');
      return {
        processedCount: res.data.processedCount,
        taskIds: uniqueIds,
        action,
        idempotencyKey: key,
      };
    }
    return {
      processedCount: uniqueIds.length,
      taskIds: uniqueIds,
      action,
      idempotencyKey: key,
    };
  });
}

/**
 * 6. 获取 33 条正式业务流程模板目录（自动清洗测试垃圾模板并遵守 FeatureGate）
 */
export async function listTemplates(options: ListTemplatesOptions = {}): Promise<WorkflowTemplateWithConfig[]> {
  const checker = options.includeDisabled ? undefined : options.isFeatureEnabled;
  if (API_MODE === 'remote') {
    const res = await request<BackendTemplateRecord[]>(GO_API_ENDPOINTS.workflows.templates);
    const mapped = (Array.isArray(res.data) ? res.data : []).map(mapBackendTemplate);
    remoteTemplatesCache = new Map(mapped.map((tpl) => [tpl.code, tpl]));
    return sanitizeOfficialTemplates(mapped, checker);
  }
  const mockTemplates: WorkflowTemplateWithConfig[] = listMockWorkflowTemplatesSync().map((item) => {
    const base = TEMPLATE_BY_CODE.get(item.code);
    return {
      id: base?.id || item.code,
      code: item.code,
      name: item.name,
      category: item.category,
      subCategory: base?.subCategory,
      description: item.description,
      iconColor: base?.iconColor || 'bg-blue-600',
      avgDays: formatSlaHoursToAvgDays(item.slaHours),
      frequent: item.isHot,
      featureKey: (item.featureKey || base?.featureKey) as FeatureKey | undefined,
      enabled: item.enabled,
      hidden: item.hidden,
      slaHours: item.slaHours,
      version: item.version,
      allowSelfSelectCc: item.allowSelfSelectCc,
      timeoutAction: item.timeoutAction,
      nodes: item.nodes,
      formSchema: item.formSchema,
    };
  });
  return sanitizeOfficialTemplates(mockTemplates, checker);
}

/**
 * 7. 发起业务流程实例
 */
export async function startInstance(payload: StartInstancePayload): Promise<StartInstanceResult> {
  const key = payload.idempotencyKey || generateIdempotencyKey('start-wf');
  return runIdempotent(`start:${key}`, async () => {
    if (API_MODE === 'remote') {
      const formData: Record<string, unknown> = {
        ...(payload.formData || {}),
        urgency: payload.urgency || '常规',
        ...(payload.customerName ? { customerName: payload.customerName } : {}),
        ...(payload.linkedProjectId ? { linkedProjectId: payload.linkedProjectId } : {}),
        ...(payload.marginRate !== undefined ? { marginRate: payload.marginRate } : {}),
        ...(payload.items && payload.items.length > 0 ? { items: payload.items } : {}),
        ...(payload.remark ? { remark: payload.remark } : {}),
      };
      const res = await request<{
        id?: string;
        instanceId?: string;
        instanceNo?: string;
        docNo?: string;
        createdAt?: string;
      }>(GO_API_ENDPOINTS.workflows.instances, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({
          templateCode: payload.templateCode,
          title: payload.title,
          amount:
            payload.amount !== undefined && Number.isFinite(payload.amount)
              ? Number(payload.amount.toFixed(2))
              : 0,
          relatedBizType: payload.linkedProjectId ? 'project' : '',
          relatedBizId: payload.linkedProjectId || '',
          formData,
          ...(Array.isArray(payload.ccUserIds) && payload.ccUserIds.length > 0
            ? { ccUserIds: payload.ccUserIds }
            : {}),
          idempotencyKey: key,
        }),
      });
      const id = res.data?.id || res.data?.instanceId || '';
      if (!id) throw new Error('未收到流程编号，请重试');
      const docNo = res.data?.instanceNo || res.data?.docNo || id;
      return {
        id,
        instanceId: res.data?.instanceId || id,
        docNo,
        idempotencyKey: key,
        createdAt: res.data?.createdAt ? formatDateTime(res.data.createdAt) : getNowMinuteStr(),
      };
    }

    const stamp = getNowMinuteStr().slice(0, 7).replace('-', '');
    const seq = String(Math.floor(Math.random() * 900) + 100);
    return {
      id: `wf-new-${Date.now()}`,
      instanceId: `INS-${stamp}-${seq}`,
      docNo: `${payload.templateCode.slice(3, 7).toUpperCase()}-${stamp}-0${seq}`,
      idempotencyKey: key,
      createdAt: getNowMinuteStr(),
    };
  });
}

/**
 * 8. 查询流程委托规则列表
 */
export async function listDelegations(
  fallbackDelegations?: WorkflowDelegation[]
): Promise<WorkflowDelegation[]> {
  if (API_MODE === 'remote') {
    const res = await request<BackendDelegationRecord[]>(GO_API_ENDPOINTS.workflows.delegations);
    return (Array.isArray(res.data) ? res.data : []).map(mapBackendDelegation);
  }
  return fallbackDelegations || INITIAL_DELEGATIONS;
}

/**
 * 9. 创建流程委托规则（前端 + 后端双重防循环委托校验）
 */
export async function createDelegation(
  payload: CreateDelegationPayload,
  existingDelegations: WorkflowDelegation[] = INITIAL_DELEGATIONS
): Promise<CreateDelegationResult> {
  const cycleCheck = detectDelegationCycle(payload.delegator, payload.delegatee, existingDelegations, {
    startDate: payload.startDate,
    endDate: payload.endDate,
  });
  if (cycleCheck.hasCycle) {
    throw new Error(cycleCheck.reason || '检测到循环委托规则，无法保存');
  }

  const key = payload.idempotencyKey || generateIdempotencyKey('del-create');
  return runIdempotent(`delegation:${key}`, async () => {
    if (API_MODE === 'remote') {
      const res = await request<BackendDelegationRecord>(GO_API_ENDPOINTS.workflows.delegations, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({
          delegator: payload.delegator,
          delegatorId: payload.delegatorId,
          delegatee: payload.delegatee,
          delegateeId: payload.delegateeId,
          type: payload.type,
          startDate: payload.startDate,
          endDate: payload.endDate,
          scope: payload.scope,
          templateCodes: payload.templateCodes,
          idempotencyKey: key,
        }),
      });
      if (!res.data?.id) throw new Error('未收到委托编号，请重试');
      return { delegation: mapBackendDelegation(res.data), idempotencyKey: key };
    }

    const delegation: WorkflowDelegation = {
      id: `del-${Date.now()}`,
      delegator: payload.delegator,
      delegatee: payload.delegatee,
      type: payload.type,
      startDate: payload.startDate,
      endDate: payload.endDate,
      status: payload.status || '生效中',
      scope: payload.scope,
    };
    return { delegation, idempotencyKey: key };
  });
}

/**
 * 10. 编辑更新流程委托规则（对接 PUT /workflows/delegations/:id）
 */
export async function updateWorkflowDelegation(
  id: string,
  payload: UpdateDelegationPayload,
  existingDelegations: WorkflowDelegation[] = INITIAL_DELEGATIONS
): Promise<UpdateDelegationResult> {
  const delegatorName = payload.delegator || existingDelegations.find((d) => d.id === id)?.delegator || '';
  if (delegatorName) {
    const cycleCheck = detectDelegationCycle(
      delegatorName,
      payload.delegatee,
      existingDelegations,
      { startDate: payload.startDate, endDate: payload.endDate },
      id
    );
    if (cycleCheck.hasCycle) {
      throw new Error(cycleCheck.reason || '检测到循环委托规则，无法保存');
    }
  }

  if (API_MODE === 'remote') {
    const res = await request<BackendDelegationRecord>(
      `${GO_API_ENDPOINTS.workflows.delegations}/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          delegator: payload.delegator,
          delegatorId: payload.delegatorId,
          delegatee: payload.delegatee,
          delegateeId: payload.delegateeId,
          type: payload.type,
          startDate: payload.startDate,
          endDate: payload.endDate,
          scope: payload.scope,
          templateCodes: payload.templateCodes,
          status: payload.status,
        }),
      }
    );
    if (!res.data?.id) throw new Error('未收到更新结果，请刷新后确认');
    return { delegation: mapBackendDelegation(res.data) };
  }

  const today = getTodayStr();
  const status: WorkflowDelegation['status'] =
    payload.status || (payload.endDate && payload.endDate < today ? '已到期' : '生效中');
  return {
    delegation: {
      id,
      delegator: delegatorName || '-',
      delegatee: payload.delegatee,
      type: payload.type,
      startDate: payload.startDate,
      endDate: payload.endDate,
      status,
      scope: payload.scope,
    },
  };
}

/**
 * 11. 删除流程委托规则
 */
export async function deleteDelegation(id: string): Promise<{ deleted: boolean; id: string }> {
  if (API_MODE === 'remote') {
    const res = await request<{ id: string }>(`${GO_API_ENDPOINTS.workflows.delegations}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.data?.id !== id) throw new Error('未收到删除结果，请刷新后确认');
  }
  return { deleted: true, id };
}

export const workflowApi = {
  listTasks,
  getTaskDetail,
  actOnTask,
  batchMarkRead,
  batchApprove,
  listTemplates,
  startInstance,
  listDelegations,
  createDelegation,
  updateWorkflowDelegation,
  deleteDelegation,
  detectDelegationCycle,
  sanitizeOfficialTemplates,
  generateIdempotencyKey,
};
