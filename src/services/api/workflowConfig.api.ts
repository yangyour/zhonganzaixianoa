import { isFeatureAllowedByProductLine } from '@/config/productLine';
import { INITIAL_WORKFLOW_TASKS, WORKFLOW_TEMPLATES } from '@/mock/workflows';
import { API_MODE, request } from '@/services/http';
import { listStaffOptions, type StaffOptionItem } from '@/services/api/staffDirectory.api';
import { getNowMinuteStr } from '@/utils/date';
import type { WorkflowTemplate } from '@/types/oa';

export type WorkflowAssigneeType =
  | 'USER'
  | 'ROLE'
  | 'POST'
  | 'DEPT_LEAD'
  | 'DIRECT_MANAGER'
  | 'INITIATOR_SELECT';

export type WorkflowTimeoutAction = 'none' | 'remind' | 'auto_escalate';

export interface WorkflowNodeCondition {
  field: 'amount' | 'marginBelowRedline' | 'discountBelowPct' | 'isAbnormal' | 'urgent';
  operator: '>=' | '>' | '<=' | '<' | '==';
  value: number | boolean | string;
}

export interface WorkflowNodeConfig {
  id?: string;
  label: string;
  role?: string;
  type: 'START' | 'SUBMIT' | 'APPROVE' | 'CC' | 'END';
  assigneeType?: WorkflowAssigneeType;
  assignees?: Array<{ id: string; name: string }>;
  roleIds?: string[];
  postNames?: string[];
  signMode?: 'AND' | 'OR';
  condition?: WorkflowNodeCondition | null;
  slaHours?: number;
}

export interface WorkflowFormFieldConfig {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'select' | 'date' | 'switch';
  required?: boolean;
  placeholder?: string;
  options?: string[];
  unit?: string;
}

export interface WorkflowTemplateAdminDTO {
  code: string;
  name: string;
  category: string;
  description: string;
  slaHours: number;
  isHot: boolean;
  sortOrder: number;
  featureKey: string;
  enabled: boolean;
  hidden: boolean;
  isBuiltin: boolean;
  version: number;
  allowSelfSelectCc: boolean;
  timeoutAction: WorkflowTimeoutAction;
  nodes: WorkflowNodeConfig[];
  formSchema: WorkflowFormFieldConfig[];
  instanceCount?: number;
  runningCount?: number;
  updatedBy?: string;
  updatedAt?: string;
}

export interface CreateWorkflowTemplatePayload {
  code: string;
  name: string;
  category: string;
  description?: string;
  slaHours?: number;
  isHot?: boolean;
  sortOrder?: number;
  featureKey?: string;
  enabled?: boolean;
  hidden?: boolean;
  allowSelfSelectCc?: boolean;
  timeoutAction?: WorkflowTimeoutAction;
  nodes: WorkflowNodeConfig[];
  formSchema?: WorkflowFormFieldConfig[];
}

export interface UpdateWorkflowTemplatePayload {
  name?: string;
  category?: string;
  description?: string;
  slaHours?: number;
  isHot?: boolean;
  sortOrder?: number;
  featureKey?: string;
  enabled?: boolean;
  hidden?: boolean;
  allowSelfSelectCc?: boolean;
  timeoutAction?: WorkflowTimeoutAction;
  nodes?: WorkflowNodeConfig[];
  formSchema?: WorkflowFormFieldConfig[];
}

export interface CloneWorkflowTemplatePayload {
  code?: string;
  name?: string;
}

export interface PreviewWorkflowRoutePayload {
  initiatorId: string;
  amount?: number;
  marginBelowRedline?: boolean;
  discountBelowPct?: number;
  isAbnormal?: boolean;
  urgent?: boolean;
}

export interface PreviewWorkflowRouteNode {
  index: number;
  label: string;
  type: string;
  signMode: string;
  skipped: boolean;
  skipReason?: string;
  resolvedAssignees: Array<{ id: string; name: string }>;
}

export interface PreviewWorkflowRouteResult {
  matchedNodes: PreviewWorkflowRouteNode[];
}

export const WORKFLOW_CONFIG_ENDPOINTS = {
  templates: '/admin/workflows/templates',
  templateByCode: (code: string) => `/admin/workflows/templates/${encodeURIComponent(code)}`,
  cloneTemplate: (code: string) => `/admin/workflows/templates/${encodeURIComponent(code)}/clone`,
  previewRoute: (code: string) => `/admin/workflows/templates/${encodeURIComponent(code)}/preview-route`,
} as const;

function parseAvgDaysToSlaHours(avgDays?: string): number {
  if (!avgDays) return 24;
  const num = parseFloat(avgDays);
  if (!Number.isFinite(num) || num <= 0) return 24;
  if (avgDays.includes('小时')) return Math.max(2, Math.round(num));
  return Math.max(4, Math.round(num * 24));
}

function defaultNodesForTemplate(tpl: WorkflowTemplate): WorkflowNodeConfig[] {
  if (tpl.code === 'wf_sales_contract') {
    return [
      { id: 'n-start', label: '开始', role: '系统触发', type: 'START' },
      { id: 'n-submit', label: '填写申请单', role: '发起人', type: 'SUBMIT' },
      {
        id: 'n-biz',
        label: '商务复核',
        role: '商务专员',
        type: 'APPROVE',
        assigneeType: 'POST',
        postNames: ['商务专员'],
        signMode: 'OR',
        slaHours: 12,
      },
      {
        id: 'n-abnormal',
        label: '特价/异常合同风控复核',
        role: '风控总监',
        type: 'APPROVE',
        assigneeType: 'ROLE',
        roleIds: ['ROLE_COMMERCE_MGR'],
        signMode: 'AND',
        condition: { field: 'isAbnormal', operator: '==', value: true },
        slaHours: 12,
      },
      {
        id: 'n-director',
        label: '大额合同总监终审',
        role: '管理层',
        type: 'APPROVE',
        assigneeType: 'USER',
        assignees: [{ id: 'user:zhoumh', name: '周明辉' }],
        signMode: 'AND',
        condition: { field: 'amount', operator: '>=', value: 500000 },
        slaHours: 24,
      },
      {
        id: 'n-cc',
        label: '抄送交付与财务',
        role: '协同知会',
        type: 'CC',
        assigneeType: 'USER',
        assignees: [
          { id: 'user:sunxm', name: '孙晓梅' },
          { id: 'user:zhaojg', name: '赵建国' },
        ],
      },
      { id: 'n-end', label: '归档结束', role: '系统归档', type: 'END' },
    ];
  }

  if (tpl.code === 'wf_project_loan') {
    return [
      { id: 'n-start', label: '开始', role: '系统触发', type: 'START' },
      { id: 'n-submit', label: '提交借测申请', role: '发起人', type: 'SUBMIT' },
      { id: 'n-lead', label: '部门主管审批', role: '部门主管', type: 'APPROVE', assigneeType: 'DEPT_LEAD', signMode: 'OR', slaHours: 8 },
      { id: 'n-presales', label: '售前方案确认', role: '售前经理', type: 'APPROVE', assigneeType: 'ROLE', roleIds: ['ROLE_PRESALES_MGR'], signMode: 'OR', slaHours: 12 },
      { id: 'n-finance', label: '财务押金核销确认', role: '财务专员', type: 'APPROVE', assigneeType: 'ROLE', roleIds: ['ROLE_FINANCE_STAFF'], signMode: 'OR', slaHours: 12 },
      { id: 'n-end', label: '准予出库备货', role: '系统归档', type: 'END' },
    ];
  }

  if (tpl.code === 'wf_channel_change') {
    return [
      { id: 'n-start', label: '开始', role: '系统触发', type: 'START' },
      { id: 'n-submit', label: '发起渠道变更', role: '发起人', type: 'SUBMIT' },
      { id: 'n-lead', label: '区域主管审核', role: '部门主管', type: 'APPROVE', assigneeType: 'DEPT_LEAD', signMode: 'OR', slaHours: 8 },
      { id: 'n-biz', label: '渠道管理部复核', role: '商务经理', type: 'APPROVE', assigneeType: 'ROLE', roleIds: ['ROLE_COMMERCE_MGR'], signMode: 'AND', slaHours: 12 },
      { id: 'n-end', label: '回写项目渠道', role: '系统归档', type: 'END' },
    ];
  }

  if (tpl.code === 'wf_price_approval') {
    return [
      { id: 'n-start', label: '开始', role: '系统触发', type: 'START' },
      { id: 'n-submit', label: '提交报价测算', role: '发起人', type: 'SUBMIT' },
      {
        id: 'n-lead',
        label: '部门负责人初审',
        role: '部门主管',
        type: 'APPROVE',
        assigneeType: 'DEPT_LEAD',
        signMode: 'OR',
        slaHours: 12,
      },
      {
        id: 'n-redline',
        label: '低于毛利红线特批',
        role: '总经理',
        type: 'APPROVE',
        assigneeType: 'USER',
        assignees: [{ id: 'user:admin', name: '向望俊' }],
        signMode: 'AND',
        condition: { field: 'marginBelowRedline', operator: '==', value: true },
        slaHours: 12,
      },
      { id: 'n-end', label: '归档结束', role: '系统归档', type: 'END' },
    ];
  }

  return [
    { id: 'n-start', label: '开始', role: '系统触发', type: 'START' },
    { id: 'n-submit', label: '提交申请', role: '发起人', type: 'SUBMIT' },
    {
      id: 'n-lead',
      label: '直属上级审批',
      role: '部门主管',
      type: 'APPROVE',
      assigneeType: 'DIRECT_MANAGER',
      signMode: 'OR',
      slaHours: 24,
    },
    {
      id: 'n-urgent',
      label: '加急复核通道',
      role: '分管领导',
      type: 'APPROVE',
      assigneeType: 'DEPT_LEAD',
      signMode: 'AND',
      condition: { field: 'urgent', operator: '==', value: true },
      slaHours: 8,
    },
    { id: 'n-end', label: '归档结束', role: '系统归档', type: 'END' },
  ];
}

function defaultFormSchemaForTemplate(code: string): WorkflowFormFieldConfig[] {
  switch (code) {
    case 'wf_training':
      return [
        { key: 'courseTopic', label: '培训主题', type: 'text', required: true, placeholder: '输入课程或认证主题' },
        { key: 'trainerName', label: '主讲人', type: 'text', required: true, placeholder: '填写内外部讲师姓名' },
        { key: 'trainingDate', label: '计划日期', type: 'date', required: true },
        { key: 'hours', label: '计划课时', type: 'number', required: true, unit: '小时', placeholder: '如 4' },
        { key: 'mode', label: '授课形式', type: 'select', required: true, options: ['线下集中', '线上直播', '混合录播'] },
      ];
    case 'wf_client_apply':
      return [
        { key: 'applyType', label: '变更类型', type: 'select', required: true, options: ['新客认领', '接口人调拨', '客户等级升级'] },
        { key: 'targetGrade', label: '目标等级', type: 'select', options: ['战略客户', '明星客户', '重点客户', '普通客户'] },
        { key: 'effectiveDate', label: '期望生效日期', type: 'date' },
      ];
    case 'wf_hr_onboard':
      return [
        { key: 'candidateName', label: '员工姓名', type: 'text', required: true, placeholder: '填写候选人或转正员工姓名' },
        { key: 'bizAction', label: '办理事项', type: 'select', required: true, options: ['新员工入职', '试用期转正'] },
        { key: 'effectiveDate', label: '生效日期', type: 'date', required: true },
        { key: 'hasMentor', label: '已指派带教导师', type: 'switch' },
      ];
    case 'wf_info_release':
      return [
        { key: 'channel', label: '发布栏目', type: 'select', required: true, options: ['公司公告', '规章制度', '案例分享', '产品动态'] },
        { key: 'pinTop', label: '置顶展示', type: 'switch' },
      ];
    default:
      return [];
  }
}

function normalizeNode(node: WorkflowNodeConfig, idx: number): WorkflowNodeConfig {
  const type = node.type || 'APPROVE';
  return {
    id: node.id || `node-${idx + 1}`,
    label: (node.label || '').trim() || (type === 'CC' ? '抄送节点' : '审批节点'),
    role: node.role || '',
    type,
    assigneeType:
      type === 'START' || type === 'SUBMIT' || type === 'END'
        ? undefined
        : node.assigneeType || 'USER',
    assignees: Array.isArray(node.assignees) ? node.assignees : [],
    roleIds: Array.isArray(node.roleIds) ? node.roleIds : [],
    postNames: Array.isArray(node.postNames) ? node.postNames : [],
    signMode: type === 'APPROVE' ? (node.signMode === 'OR' ? 'OR' : 'AND') : undefined,
    condition: node.condition ?? null,
    slaHours: typeof node.slaHours === 'number' && node.slaHours > 0 ? node.slaHours : undefined,
  };
}

function normalizeTemplateDTO(raw: Partial<WorkflowTemplateAdminDTO> & { code: string; name: string }): WorkflowTemplateAdminDTO {
  const timeoutAction: WorkflowTimeoutAction =
    raw.timeoutAction === 'none' || raw.timeoutAction === 'auto_escalate' ? raw.timeoutAction : 'remind';
  const rawNodes = Array.isArray(raw.nodes) && raw.nodes.length > 0 ? raw.nodes : [];
  return {
    code: raw.code,
    name: raw.name,
    category: raw.category || '协同办公',
    description: raw.description || '',
    slaHours: typeof raw.slaHours === 'number' && Number.isFinite(raw.slaHours) ? Math.max(0, raw.slaHours) : 24,
    isHot: Boolean(raw.isHot),
    sortOrder: typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder) ? raw.sortOrder : 100,
    featureKey: raw.featureKey || '',
    enabled: raw.enabled !== false,
    hidden: Boolean(raw.hidden),
    isBuiltin: raw.isBuiltin !== false,
    version: typeof raw.version === 'number' && raw.version > 0 ? raw.version : 1,
    allowSelfSelectCc: raw.allowSelfSelectCc !== false,
    timeoutAction,
    nodes: rawNodes.map(normalizeNode),
    formSchema: Array.isArray(raw.formSchema) ? raw.formSchema : [],
    instanceCount: typeof raw.instanceCount === 'number' ? raw.instanceCount : 0,
    runningCount: typeof raw.runningCount === 'number' ? raw.runningCount : 0,
    updatedBy: raw.updatedBy || '系统管理员',
    updatedAt: raw.updatedAt || '',
  };
}

let mockTemplatesStore: WorkflowTemplateAdminDTO[] | null = null;

function ensureMockStore(): WorkflowTemplateAdminDTO[] {
  if (mockTemplatesStore) return mockTemplatesStore;
  mockTemplatesStore = WORKFLOW_TEMPLATES.map((tpl, idx) => {
    const matchedTasks = INITIAL_WORKFLOW_TASKS.filter((t) => t.templateName === tpl.name);
    const running = matchedTasks.filter((t) => t.workflowStatus === '进行中').length;
    return normalizeTemplateDTO({
      code: tpl.code,
      name: tpl.name,
      category: tpl.category,
      description: tpl.description,
      slaHours: parseAvgDaysToSlaHours(tpl.avgDays),
      isHot: Boolean(tpl.frequent),
      sortOrder: (idx + 1) * 10,
      featureKey: tpl.featureKey || '',
      enabled: true,
      hidden: Boolean(tpl.hidden),
      isBuiltin: true,
      version: 1,
      allowSelfSelectCc: true,
      timeoutAction: 'remind',
      nodes: defaultNodesForTemplate(tpl),
      formSchema: defaultFormSchemaForTemplate(tpl.code),
      instanceCount: matchedTasks.length,
      runningCount: running,
      updatedBy: '向望俊',
      updatedAt: '2026-12-20 10:00',
    });
  });
  return mockTemplatesStore;
}

export function getMockWorkflowTemplateByCode(code: string): WorkflowTemplateAdminDTO | undefined {
  return ensureMockStore().find((t) => t.code === code);
}

export function listMockWorkflowTemplatesSync(): WorkflowTemplateAdminDTO[] {
  return ensureMockStore().map((t) => ({
    ...t,
    nodes: t.nodes.map((n) => ({ ...n })),
    formSchema: t.formSchema.map((f) => ({ ...f, options: f.options ? [...f.options] : undefined })),
  }));
}

function validateNodes(nodes: WorkflowNodeConfig[]) {
  if (!Array.isArray(nodes) || nodes.length < 4 || nodes[0].type !== 'START' || nodes[1].type !== 'SUBMIT' || nodes[nodes.length - 1].type !== 'END') {
    throw new Error('请按开始、提交、审批、结束的顺序配置流程');
  }
  const hasApprove = nodes.some((n) => n.type === 'APPROVE');
  if (!hasApprove) {
    throw new Error('流程至少需要包含 1 个审批节点');
  }
}

export async function listAdminWorkflowTemplates(): Promise<WorkflowTemplateAdminDTO[]> {
  if (API_MODE === 'remote') {
    try {
      const res = await request<WorkflowTemplateAdminDTO[]>(WORKFLOW_CONFIG_ENDPOINTS.templates);
      const list = Array.isArray(res.data) ? res.data : [];
      const normalized = list.map(normalizeTemplateDTO);
      const existing = new Set(normalized.map((t) => t.code));
      const supplemental = listMockWorkflowTemplatesSync().filter(
        (t) => ['wf_project_loan', 'wf_channel_change'].includes(t.code) && !existing.has(t.code)
      );
      return [...normalized, ...supplemental]
        .filter((t) => !t.featureKey || isFeatureAllowedByProductLine(t.featureKey))
        .sort((a, b) => a.sortOrder - b.sortOrder);
    } catch {
      // fallback to local templates if remote is unreachable
    }
  }
  return listMockWorkflowTemplatesSync()
    .filter((t) => !t.featureKey || isFeatureAllowedByProductLine(t.featureKey))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function createAdminWorkflowTemplate(
  payload: CreateWorkflowTemplatePayload
): Promise<WorkflowTemplateAdminDTO> {
  const code = payload.code.trim();
  const name = payload.name.trim();
  if (!code || !/^[a-zA-Z0-9_-]{3,48}$/.test(code)) {
    throw new Error('流程编码仅支持 3–48 位字母、数字、下划线或连字符');
  }
  if (!name) {
    throw new Error('请填写流程名称');
  }
  validateNodes(payload.nodes);

  if (API_MODE === 'remote') {
    const res = await request<WorkflowTemplateAdminDTO>(WORKFLOW_CONFIG_ENDPOINTS.templates, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        code,
        name,
        nodes: payload.nodes.map(normalizeNode),
        formSchema: payload.formSchema || [],
      }),
    });
    if (!res.data?.code) throw new Error('创建流程模板失败');
    return normalizeTemplateDTO(res.data);
  }

  const store = ensureMockStore();
  if (store.some((t) => t.code === code)) {
    throw new Error(`流程编码「${code}」已存在`);
  }
  const created = normalizeTemplateDTO({
    code,
    name,
    category: payload.category || '协同办公',
    description: payload.description || '',
    slaHours: payload.slaHours ?? 24,
    isHot: Boolean(payload.isHot),
    sortOrder: payload.sortOrder ?? (store.length + 1) * 10,
    featureKey: payload.featureKey || '',
    enabled: payload.enabled !== false,
    hidden: Boolean(payload.hidden),
    isBuiltin: false,
    version: 1,
    allowSelfSelectCc: payload.allowSelfSelectCc !== false,
    timeoutAction: payload.timeoutAction || 'remind',
    nodes: payload.nodes.map(normalizeNode),
    formSchema: payload.formSchema || [],
    instanceCount: 0,
    runningCount: 0,
    updatedBy: '当前管理员',
    updatedAt: getNowMinuteStr(),
  });
  store.unshift(created);
  return created;
}

export async function updateAdminWorkflowTemplate(
  code: string,
  payload: UpdateWorkflowTemplatePayload
): Promise<WorkflowTemplateAdminDTO> {
  if (payload.nodes) {
    validateNodes(payload.nodes);
  }
  if (API_MODE === 'remote') {
    const res = await request<WorkflowTemplateAdminDTO>(WORKFLOW_CONFIG_ENDPOINTS.templateByCode(code), {
      method: 'PUT',
      body: JSON.stringify({
        ...payload,
        ...(payload.nodes ? { nodes: payload.nodes.map(normalizeNode) } : {}),
      }),
    });
    if (!res.data?.code) throw new Error('保存流程配置失败');
    return normalizeTemplateDTO(res.data);
  }

  const store = ensureMockStore();
  const idx = store.findIndex((t) => t.code === code);
  if (idx < 0) throw new Error('未找到该流程模板');
  const prev = store[idx];
  const updated = normalizeTemplateDTO({
    ...prev,
    ...payload,
    code: prev.code,
    isBuiltin: prev.isBuiltin,
    nodes: payload.nodes ? payload.nodes.map(normalizeNode) : prev.nodes,
    formSchema: payload.formSchema ?? prev.formSchema,
    version: prev.version + 1,
    updatedBy: '当前管理员',
    updatedAt: getNowMinuteStr(),
  });
  store[idx] = updated;
  return updated;
}

export async function deleteAdminWorkflowTemplate(code: string): Promise<{ deleted: boolean; code: string }> {
  if (API_MODE === 'remote') {
    await request<{ code?: string; deleted?: boolean }>(WORKFLOW_CONFIG_ENDPOINTS.templateByCode(code), {
      method: 'DELETE',
    });
    return { deleted: true, code };
  }

  const store = ensureMockStore();
  const target = store.find((t) => t.code === code);
  if (!target) throw new Error('未找到该流程模板');
  if (target.isBuiltin) {
    throw new Error('内置流程不可删除，可改为停用或隐藏');
  }
  if ((target.runningCount || 0) > 0) {
    throw new Error('该流程仍有运行中实例，无法删除');
  }
  mockTemplatesStore = store.filter((t) => t.code !== code);
  return { deleted: true, code };
}

export async function cloneAdminWorkflowTemplate(
  code: string,
  overrides?: CloneWorkflowTemplatePayload
): Promise<WorkflowTemplateAdminDTO> {
  if (API_MODE === 'remote') {
    const res = await request<WorkflowTemplateAdminDTO>(WORKFLOW_CONFIG_ENDPOINTS.cloneTemplate(code), {
      method: 'POST',
      body: JSON.stringify(overrides || {}),
    });
    if (!res.data?.code) throw new Error('复制模板失败');
    return normalizeTemplateDTO(res.data);
  }

  const store = ensureMockStore();
  const source = store.find((t) => t.code === code);
  if (!source) throw new Error('源流程模板不存在');
  const suffix = Date.now().toString(36).slice(-4);
  const nextCode = overrides?.code?.trim() || `${source.code}_copy_${suffix}`;
  const nextName = overrides?.name?.trim() || `${source.name}（副本）`;
  const cloned = normalizeTemplateDTO({
    ...source,
    code: nextCode,
    name: nextName,
    isBuiltin: false,
    version: 1,
    instanceCount: 0,
    runningCount: 0,
    nodes: source.nodes.map((n, i) => ({ ...n, id: `${n.id || 'n'}-c${i}` })),
    formSchema: source.formSchema.map((f) => ({ ...f, options: f.options ? [...f.options] : undefined })),
    updatedBy: '当前管理员',
    updatedAt: getNowMinuteStr(),
  });
  store.unshift(cloned);
  return cloned;
}

export function evaluateCondition(
  cond: WorkflowNodeCondition | null | undefined,
  payload: PreviewWorkflowRoutePayload
): { matched: boolean; reason?: string } {
  if (!cond) return { matched: true };
  if (cond.field === 'amount') {
    const actual = Number(payload.amount ?? 0);
    const target = Number(cond.value ?? 0);
    let ok = true;
    switch (cond.operator) {
      case '>=':
        ok = actual >= target;
        break;
      case '>':
        ok = actual > target;
        break;
      case '<=':
        ok = actual <= target;
        break;
      case '<':
        ok = actual < target;
        break;
      case '==':
        ok = actual === target;
        break;
    }
    return ok
      ? { matched: true }
      : { matched: false, reason: `金额 ¥${actual.toLocaleString('zh-CN')} 不满足 ${cond.operator} ¥${target.toLocaleString('zh-CN')}` };
  }
  if (cond.field === 'marginBelowRedline') {
    const actual = Boolean(payload.marginBelowRedline);
    const target = cond.value === true || cond.value === 1 || cond.value === 'true' || cond.value === '1';
    return actual === target
      ? { matched: true }
      : { matched: false, reason: target ? '当前未低于毛利红线' : '当前低于毛利红线' };
  }
  if (cond.field === 'discountBelowPct') {
    const actual = Number(payload.discountBelowPct ?? 100);
    const target = Number(cond.value ?? 80);
    let ok = true;
    switch (cond.operator) {
      case '<=':
        ok = actual <= target;
        break;
      case '<':
        ok = actual < target;
        break;
      case '>=':
        ok = actual >= target;
        break;
      case '>':
        ok = actual > target;
        break;
      case '==':
        ok = actual === target;
        break;
    }
    return ok
      ? { matched: true }
      : { matched: false, reason: `综合折扣 ${actual}% 不满足 ${cond.operator} ${target}%` };
  }
  if (cond.field === 'isAbnormal') {
    const actual = Boolean(payload.isAbnormal);
    const target = cond.value === true || cond.value === 1 || cond.value === 'true' || cond.value === '1';
    return actual === target
      ? { matched: true }
      : { matched: false, reason: target ? '当前非异常合同' : '当前为异常合同' };
  }
  if (cond.field === 'urgent') {
    const actual = Boolean(payload.urgent);
    const target = cond.value === true || cond.value === 1 || cond.value === 'true' || cond.value === '1';
    return actual === target
      ? { matched: true }
      : { matched: false, reason: target ? '当前非紧急单' : '当前为紧急单' };
  }
  return { matched: true };
}

function resolveMockAssignees(
  node: WorkflowNodeConfig,
  initiator: StaffOptionItem | undefined,
  allStaff: StaffOptionItem[]
): Array<{ id: string; name: string }> {
  if (node.type === 'START' || node.type === 'END') return [];
  if (node.type === 'SUBMIT') {
    return initiator ? [{ id: initiator.id, name: initiator.name }] : [{ id: 'initiator', name: '发起人' }];
  }
  switch (node.assigneeType) {
    case 'USER':
      return node.assignees && node.assignees.length > 0 ? node.assignees : [];
    case 'ROLE': {
      const ids = node.roleIds || [];
      const matched = allStaff.filter((s) =>
        ids.some((rid) => s.roleName.includes(rid) || rid.includes(s.roleName))
      );
      return matched.length > 0
        ? matched.slice(0, 4).map((s) => ({ id: s.id, name: s.name }))
        : ids.map((rid) => ({ id: rid, name: `角色:${rid}` }));
    }
    case 'POST': {
      const posts = node.postNames || [];
      const matched = allStaff.filter((s) =>
        posts.some((p) => s.title.includes(p) || p.includes(s.title))
      );
      return matched.length > 0
        ? matched.slice(0, 4).map((s) => ({ id: s.id, name: s.name }))
        : posts.map((p) => ({ id: `post:${p}`, name: `岗位:${p}` }));
    }
    case 'DEPT_LEAD': {
      const lead =
        allStaff.find((s) => initiator && s.deptName === initiator.deptName && s.isDeptLead && s.id !== initiator.id) ||
        allStaff.find((s) => s.isDeptLead && s.id !== initiator?.id);
      return lead ? [{ id: lead.id, name: lead.name }] : [{ id: 'dept-lead', name: '部门负责人' }];
    }
    case 'DIRECT_MANAGER': {
      const mgr =
        allStaff.find((s) => initiator && s.deptName === initiator.deptName && s.isDeptLead && s.id !== initiator.id) ||
        allStaff.find((s) => s.name === '周明辉') ||
        allStaff.find((s) => s.id !== initiator?.id);
      return mgr ? [{ id: mgr.id, name: mgr.name }] : [{ id: 'direct-mgr', name: '直属上级' }];
    }
    case 'INITIATOR_SELECT':
      return [{ id: 'initiator-select', name: '由发起人提交时自选' }];
    default:
      return node.assignees || [];
  }
}

export async function previewWorkflowRoute(
  code: string,
  payload: PreviewWorkflowRoutePayload,
  draftNodes?: WorkflowNodeConfig[]
): Promise<PreviewWorkflowRouteResult> {
  if (API_MODE === 'remote') {
    const res = await request<PreviewWorkflowRouteResult>(WORKFLOW_CONFIG_ENDPOINTS.previewRoute(code), {
      method: 'POST',
      body: JSON.stringify({
        initiatorId: payload.initiatorId,
        amount: payload.amount ?? 0,
        marginBelowRedline: Boolean(payload.marginBelowRedline),
        discountBelowPct: payload.discountBelowPct ?? 100,
        isAbnormal: Boolean(payload.isAbnormal),
        urgent: Boolean(payload.urgent),
      }),
    });
    return {
      matchedNodes: Array.isArray(res.data?.matchedNodes) ? res.data.matchedNodes : [],
    };
  }

  const tpl = getMockWorkflowTemplateByCode(code);
  const nodes = draftNodes && draftNodes.length > 0 ? draftNodes : tpl?.nodes || [];
  const allStaff = await listStaffOptions({ onlyActive: true });
  const initiator = allStaff.find(
    (s) => s.id === payload.initiatorId || s.username === payload.initiatorId || s.name === payload.initiatorId
  );

  const matchedNodes: PreviewWorkflowRouteNode[] = nodes.map((node, index) => {
    const isConditional = node.type === 'APPROVE' || node.type === 'CC';
    const condCheck = isConditional ? evaluateCondition(node.condition, payload) : { matched: true };
    const resolvedAssignees = condCheck.matched ? resolveMockAssignees(node, initiator, allStaff) : [];
    return {
      index,
      label: node.label,
      type: node.type,
      signMode: node.signMode || (node.type === 'APPROVE' ? 'AND' : ''),
      skipped: !condCheck.matched,
      skipReason: condCheck.reason,
      resolvedAssignees,
    };
  });

  return { matchedNodes };
}

export const workflowConfigApi = {
  listAdminWorkflowTemplates,
  createAdminWorkflowTemplate,
  updateAdminWorkflowTemplate,
  deleteAdminWorkflowTemplate,
  cloneAdminWorkflowTemplate,
  previewWorkflowRoute,
};
