import type { FeatureKey } from '@/config/editions';
import { INITIAL_DELEGATIONS, INITIAL_WORKFLOW_TASKS, WORKFLOW_TEMPLATES } from '@/mock/workflows';
import { API_MODE, GO_API_ENDPOINTS, request } from '@/services/http';
import type {
  ApiMeta,
  EquipmentLineItem,
  WorkflowDelegation,
  WorkflowTaskItem,
  WorkflowTemplate,
} from '@/types/oa';
import { getNowMinuteStr } from '@/utils/date';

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

const MODE_ENDPOINT_MAP: Record<Exclude<WorkflowViewMode, 'delegation'>, string> = {
  todo: GO_API_ENDPOINTS.workflows.todos,
  unread: GO_API_ENDPOINTS.workflows.unread,
  finished: GO_API_ENDPOINTS.workflows.finished,
  read: GO_API_ENDPOINTS.workflows.read,
  mine: GO_API_ENDPOINTS.workflows.myWorkflows,
  'query-instance': GO_API_ENDPOINTS.workflows.instances,
  'query-task': GO_API_ENDPOINTS.workflows.tasks,
};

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

export function sanitizeOfficialTemplates(
  templates: WorkflowTemplate[],
  isFeatureEnabled?: (key: FeatureKey) => boolean
): WorkflowTemplate[] {
  return templates.filter((tpl) => {
    if (isTestGarbageTemplate(tpl)) return false;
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
  dateRange?: { startDate?: string; endDate?: string }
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
    const endpoint = MODE_ENDPOINT_MAP[mode];
    const qs = buildQueryString({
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
    const res = await request<WorkflowTaskItem[] | { items: WorkflowTaskItem[]; total?: number }>(
      `${endpoint}${qs}`
    );
    const items = Array.isArray(res.data) ? res.data : res.data?.items || [];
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
  fallbackTasks?: WorkflowTaskItem[]
): Promise<WorkflowTaskItem | null> {
  if (API_MODE === 'remote') {
    const res = await request<WorkflowTaskItem>(`${GO_API_ENDPOINTS.workflows.tasks}/${encodeURIComponent(id)}`);
    return res.data || null;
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
          comment: payload.comment?.trim() || '',
          targetUserId: payload.targetUserId,
          targetUserName: payload.targetUserName,
          rejectNodeName: payload.rejectNodeName,
          idempotencyKey,
        }),
      });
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
      const res = await request<{ updatedCount?: number }>(`${GO_API_ENDPOINTS.workflows.unread}/batch-read`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ taskIds: uniqueIds, idempotencyKey: key }),
      });
      return {
        updatedCount: res.data?.updatedCount ?? uniqueIds.length,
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
      const res = await request<{ processedCount?: number }>(`${GO_API_ENDPOINTS.workflows.tasks}/batch-action`, {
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
      return {
        processedCount: res.data?.processedCount ?? uniqueIds.length,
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
export async function listTemplates(options: ListTemplatesOptions = {}): Promise<WorkflowTemplate[]> {
  const checker = options.includeDisabled ? undefined : options.isFeatureEnabled;
  if (API_MODE === 'remote') {
    const res = await request<WorkflowTemplate[]>(GO_API_ENDPOINTS.workflows.templates);
    return sanitizeOfficialTemplates(res.data || [], checker);
  }
  return sanitizeOfficialTemplates(WORKFLOW_TEMPLATES, checker);
}

/**
 * 7. 发起业务流程实例
 */
export async function startInstance(payload: StartInstancePayload): Promise<StartInstanceResult> {
  const key = payload.idempotencyKey || generateIdempotencyKey('start-wf');
  return runIdempotent(`start:${key}`, async () => {
    if (API_MODE === 'remote') {
      const res = await request<StartInstanceResult>(GO_API_ENDPOINTS.workflows.instances, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({
          ...payload,
          idempotencyKey: key,
        }),
      });
      return {
        ...res.data,
        idempotencyKey: key,
        createdAt: res.data?.createdAt || getNowMinuteStr(),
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
    const res = await request<WorkflowDelegation[]>(GO_API_ENDPOINTS.workflows.delegations);
    return res.data || [];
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
      const res = await request<WorkflowDelegation>(GO_API_ENDPOINTS.workflows.delegations, {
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
      return { delegation: res.data, idempotencyKey: key };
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
 * 10. 删除流程委托规则
 */
export async function deleteDelegation(id: string): Promise<{ deleted: boolean; id: string }> {
  if (API_MODE === 'remote') {
    await request<unknown>(`${GO_API_ENDPOINTS.workflows.delegations}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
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
  deleteDelegation,
  detectDelegationCycle,
  sanitizeOfficialTemplates,
  generateIdempotencyKey,
};
