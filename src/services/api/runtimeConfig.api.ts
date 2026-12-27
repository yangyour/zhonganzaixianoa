import { BRAND_CONFIG } from '@/config/brand';
import {
  isNavGroup,
  type AppModuleConfig,
  type NavLeafItem,
  type SidebarNode,
} from '@/config/navigation';
import { API_MODE, request } from '@/services/http';

/* ============================================================================
 * 全员只读运行时配置 / 菜单 / 站内通知 / 队列与集成监控 API
 * 契约对齐：docs/config-platform-contract.md §1.2 – §1.4
 * ========================================================================== */

export interface RuntimeMenuItem {
  id: string;
  parentId: string | null;
  menuKey: string;
  name: string;
  path: string;
  icon: string;
  sortOrder: number;
  visible: boolean;
  menuType: 'M' | 'C' | 'F';
}

export interface RuntimePublicSettings {
  watermarkEnabled: boolean;
  companyName: string;
  maxFileSizeMb: number;
  renewalNoticeDays: number;
  defaultMarginRedlinePct: number;
  kcpRequiredGrades: string[];
  contractPrefix: string;
  defaultWorkflowSlaHours: number;
  poolRecycleDays: number;
}

export type NotificationCategory = 'workflow' | 'urge' | 'alert' | 'system';

export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  title: string;
  content: string;
  bizType: string;
  bizId: string;
  linkPath: string;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationListResponse {
  unreadCount: number;
  items: NotificationItem[];
}

export interface ListNotificationsParams {
  category?: '' | NotificationCategory;
  unreadOnly?: boolean;
  limit?: number;
}

export interface ErpOutboxItem {
  id: string;
  bizType: string;
  bizId: string;
  status: 'pending' | 'sent' | 'failed' | string;
  retryCount: number;
  nextRetryAt: string;
  lastError: string;
  createdAt: string;
}

export interface MonitorEventItem {
  id: string;
  source: 'workflow' | 'notification' | string;
  eventType: string;
  channel: string;
  target: string;
  instanceId?: string;
  bizType?: string;
  bizId?: string;
  status: 'sent' | 'delivered' | 'success' | 'pending' | 'failed' | string;
  retryCount: number;
  lastError: string;
  createdAt: string;
  updatedAt?: string;
}

export interface MonitorEventsSummary {
  total: number;
  successCount: number;
  failedCount: number;
  pendingCount: number;
  successRate: number;
}

export interface MonitorEventsResponse {
  items: MonitorEventItem[];
  summary: MonitorEventsSummary;
}

export interface ConfigBindingStatusItem {
  configKey: string;
  bound: boolean;
  consumers: string[];
  note?: string;
}

export const DEFAULT_RUNTIME_SETTINGS: RuntimePublicSettings = {
  watermarkEnabled: BRAND_CONFIG.defaultWatermarkEnabled,
  companyName: '',
  maxFileSizeMb: 50,
  renewalNoticeDays: 90,
  defaultMarginRedlinePct: 18,
  kcpRequiredGrades: ['SS', 'S', 'A'],
  contractPrefix: 'ZA-XS',
  defaultWorkflowSlaHours: 24,
  poolRecycleDays: 30,
};

export const RUNTIME_CONFIG_ENDPOINTS = {
  menus: '/runtime/menus',
  settings: '/runtime/settings',
  notifications: '/notifications',
  notificationRead: (id: string) => `/notifications/${encodeURIComponent(id)}/read`,
  notificationsReadAll: '/notifications/read-all',
  erpOutbox: '/integrations/erp/outbox',
  erpRetry: (id: string) => `/integrations/erp/retry/${encodeURIComponent(id)}`,
  monitorEvents: '/admin/monitor/events',
  retryWorkflowEvent: (instanceId: string) =>
    `/admin/monitor/workflow-events/${encodeURIComponent(instanceId)}/retry`,
  configBindingStatus: '/admin/configs/binding-status',
} as const;

const MOCK_MENUS_KEY = 'zhonganoa_mock_sys_menus_v1';
const MOCK_RUNTIME_SETTINGS_KEY = 'zhonganoa_mock_runtime_settings_v1';
const MOCK_NOTIFICATIONS_KEY = 'zhonganoa_mock_notifications_v1';

const INITIAL_MOCK_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'ntf-101',
    category: 'workflow',
    title: '价格审批待处理：华南智造零信任一期扩容',
    content: '王海洋提交的特价审批单毛利率 16.5% 触发红线复核，请及时处理。',
    bizType: 'workflow',
    bizId: 'wf-price-202612-01',
    linkPath: '/workflow-center/my-unfinished-workitem',
    isRead: false,
    createdAt: '2026-12-27 09:42',
  },
  {
    id: 'ntf-102',
    category: 'urge',
    title: '审批超时催办：深信服年度框架采购合同',
    content: '该流程已在当前节点停留超过 24 小时，发起人孙晓梅提醒您尽快批复。',
    bizType: 'workflow_urge',
    bizId: 'wf-po-202612-09',
    linkPath: '/workflow-center/my-unfinished-workitem',
    isRead: false,
    createdAt: '2026-12-27 08:55',
  },
  {
    id: 'ntf-103',
    category: 'alert',
    title: '客户维保临期预警：深圳高新投集团',
    content: '2 项核心防火墙维保服务将在 45 天内到期，建议尽快启动续费商机跟进。',
    bizType: 'renewal',
    bizId: 'ren-2026-08',
    linkPath: '/application/operation/renewProjectManage',
    isRead: false,
    createdAt: '2026-12-26 17:30',
  },
  {
    id: 'ntf-104',
    category: 'urge',
    title: '日报批复提醒：陈志远批复了您的工作日报',
    content: '「华南能源二期 POC 推进节奏清晰，建议下周二前锁定验收时间。」',
    bizType: 'daily_report',
    bizId: 'dr-20261226-01',
    linkPath: '/application/synergy/workReportDashboard',
    isRead: false,
    createdAt: '2026-12-26 19:15',
  },
  {
    id: 'ntf-105',
    category: 'alert',
    title: '交付 KCP 复核提醒：大湾区政务云安全加固',
    content: 'S 级项目已进入方案评审阶段，请在实施前完成技术交底与 KCP 评审。',
    bizType: 'delivery',
    bizId: 'dlv-2026-04',
    linkPath: '/application/consign/projectDeliveryOverview',
    isRead: true,
    createdAt: '2026-12-25 16:08',
  },
  {
    id: 'ntf-106',
    category: 'system',
    title: '全员公告：2026 年第四季度费用报销截止通知',
    content: '请各部门于本月 29 日 18:00 前完成差旅与项目招待票据提交。',
    bizType: 'article',
    bizId: 'art-01',
    linkPath: '/application/synergy/application-list/lx_info_release',
    isRead: true,
    createdAt: '2026-12-24 10:20',
  },
];

let mockErpOutboxStore: ErpOutboxItem[] = [
  {
    id: 'erp-ob-20261227-01',
    bizType: 'sales_contract',
    bizId: 'ZA-XS-20261227-0018',
    status: 'failed',
    retryCount: 3,
    nextRetryAt: '2026-12-27 10:35',
    lastError: 'ERP 接口响应超时 (504 Gateway Timeout)：金蝶云星空单据写入锁冲突',
    createdAt: '2026-12-27 09:12',
  },
  {
    id: 'erp-ob-20261227-02',
    bizType: 'purchase',
    bizId: 'ZA-CG-20261227-0041',
    status: 'pending',
    retryCount: 0,
    nextRetryAt: '2026-12-27 10:22',
    lastError: '',
    createdAt: '2026-12-27 10:15',
  },
  {
    id: 'erp-ob-20261226-09',
    bizType: 'sales_contract',
    bizId: 'ZA-XS-20261226-0015',
    status: 'failed',
    retryCount: 2,
    nextRetryAt: '2026-12-27 10:40',
    lastError: 'ERP 校验失败：客户编码 CUST-SZ092 尚未在用友档案完成建档',
    createdAt: '2026-12-26 17:48',
  },
  {
    id: 'erp-ob-20261226-07',
    bizType: 'sales_contract',
    bizId: 'ZA-XS-20261226-0014',
    status: 'sent',
    retryCount: 0,
    nextRetryAt: '',
    lastError: '',
    createdAt: '2026-12-26 15:20',
  },
  {
    id: 'erp-ob-20261226-05',
    bizType: 'purchase',
    bizId: 'ZA-CG-20261226-0038',
    status: 'sent',
    retryCount: 1,
    nextRetryAt: '',
    lastError: '',
    createdAt: '2026-12-26 11:06',
  },
  {
    id: 'erp-ob-20261225-03',
    bizType: 'sales_contract',
    bizId: 'ZA-XS-20261225-0011',
    status: 'sent',
    retryCount: 0,
    nextRetryAt: '',
    lastError: '',
    createdAt: '2026-12-25 16:40',
  },
];

let mockMonitorEventsStore: MonitorEventItem[] = [
  {
    id: 'evt-wf-901',
    source: 'workflow',
    eventType: 'workflow.approved.writeback',
    channel: '业务回写',
    target: '销售合同 ZA-XS-20261227-0018',
    instanceId: 'wf-inst-20261227-18',
    bizType: 'sales_contract',
    bizId: 'ZA-XS-20261227-0018',
    status: 'failed',
    retryCount: 2,
    lastError: '目标业务单据状态锁定，等待重推回写',
    createdAt: '2026-12-27 09:50',
  },
  {
    id: 'evt-ntf-902',
    source: 'notification',
    eventType: 'workflow.sla.overdue_remind',
    channel: '企业微信',
    target: '孙晓梅 (sunxm)',
    instanceId: 'wf-inst-20261227-09',
    bizType: 'workflow',
    bizId: 'wf-inst-20261227-09',
    status: 'delivered',
    retryCount: 0,
    lastError: '',
    createdAt: '2026-12-27 09:30',
  },
  {
    id: 'evt-wf-903',
    source: 'workflow',
    eventType: 'workflow.price.approved',
    channel: '业务回写',
    target: '价格审批 PRJ-2026-082',
    instanceId: 'wf-inst-20261226-44',
    bizType: 'price_approval',
    bizId: 'PRJ-2026-082',
    status: 'sent',
    retryCount: 0,
    lastError: '',
    createdAt: '2026-12-26 18:14',
  },
  {
    id: 'evt-ntf-904',
    source: 'notification',
    eventType: 'renewal.expiring.alert',
    channel: '站内信',
    target: '王海洋 (wanghy)',
    bizType: 'renewal',
    bizId: 'ren-2026-08',
    status: 'delivered',
    retryCount: 0,
    lastError: '',
    createdAt: '2026-12-26 17:30',
  },
  {
    id: 'evt-ntf-905',
    source: 'notification',
    eventType: 'workflow.task.assigned',
    channel: '邮件通知',
    target: '陈志远 (chenzy)',
    instanceId: 'wf-inst-20261226-39',
    bizType: 'workflow',
    bizId: 'wf-inst-20261226-39',
    status: 'pending',
    retryCount: 1,
    lastError: 'SMTP 连接池繁忙，等待下一次投递窗口',
    createdAt: '2026-12-26 16:45',
  },
  {
    id: 'evt-wf-906',
    source: 'workflow',
    eventType: 'workflow.delivery.review_passed',
    channel: '业务回写',
    target: '项目交付 DLV-2026-019',
    instanceId: 'wf-inst-20261226-21',
    bizType: 'delivery',
    bizId: 'DLV-2026-019',
    status: 'sent',
    retryCount: 0,
    lastError: '',
    createdAt: '2026-12-26 14:12',
  },
];

const MOCK_CONFIG_BINDINGS: Record<string, ConfigBindingStatusItem> = {
  'sales.margin.redline_pct': {
    configKey: 'sales.margin.redline_pct',
    bound: true,
    consumers: ['价格审批', '报价计算器'],
  },
  'sales.discount.max_pct': {
    configKey: 'sales.discount.max_pct',
    bound: true,
    consumers: ['价格审批', '特价判定'],
  },
  'sales.pool.recycle_days': {
    configKey: 'sales.pool.recycle_days',
    bound: true,
    consumers: ['线索公海', '超期回收预警'],
  },
  'security.watermark.enabled': {
    configKey: 'security.watermark.enabled',
    bound: true,
    consumers: ['全站工作台暗水印'],
  },
  'security.session.timeout_min': {
    configKey: 'security.session.timeout_min',
    bound: true,
    consumers: ['登录鉴权会话'],
  },
  'security.export.mask_phone': {
    configKey: 'security.export.mask_phone',
    bound: true,
    consumers: ['报表导出脱敏'],
  },
  'contract.seal.auto_archive': {
    configKey: 'contract.seal.auto_archive',
    bound: true,
    consumers: ['制式合同生成', '资产台账归档'],
  },
  'contract.prefix': {
    configKey: 'contract.prefix',
    bound: true,
    consumers: ['合同编号生成'],
  },
  'workflow.default_sla_hours': {
    configKey: 'workflow.default_sla_hours',
    bound: true,
    consumers: ['流程中心 SLA', '超时催办扫描'],
  },
  'delivery.kcp.required_grades': {
    configKey: 'delivery.kcp.required_grades',
    bound: true,
    consumers: ['交付 KCP 评审'],
  },
  'operation.renewal.notice_days': {
    configKey: 'operation.renewal.notice_days',
    bound: true,
    consumers: ['维保续费预警'],
  },
  'ai.agent.rag_policy': {
    configKey: 'ai.agent.rag_policy',
    bound: true,
    consumers: ['AI 数字助理检索'],
  },
};

function asString(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return fallback;
}

function asNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function asBool(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    if (low === 'true' || low === '1') return true;
    if (low === 'false' || low === '0') return false;
  }
  return fallback;
}

function normalizePath(p: string): string {
  return (p || '').trim().replace(/\/+$/, '').toLowerCase();
}

function normalizeRuntimeMenu(raw: Record<string, unknown>): RuntimeMenuItem {
  const menuTypeRaw = asString(raw.menuType ?? raw.menu_type, 'C').toUpperCase();
  const menuType: 'M' | 'C' | 'F' =
    menuTypeRaw === 'M' || menuTypeRaw === 'F' ? menuTypeRaw : 'C';
  return {
    id: asString(raw.id),
    parentId: raw.parentId != null ? asString(raw.parentId) : raw.parent_id != null ? asString(raw.parent_id) : null,
    menuKey: asString(raw.menuKey ?? raw.menu_key),
    name: asString(raw.name ?? raw.title),
    path: asString(raw.path),
    icon: asString(raw.icon),
    sortOrder: asNumber(raw.sortOrder ?? raw.sort_order, 0),
    visible: asBool(raw.visible, true),
    menuType,
  };
}

function normalizeRuntimeSettings(raw?: Record<string, unknown> | null): RuntimePublicSettings {
  if (!raw) return { ...DEFAULT_RUNTIME_SETTINGS };
  const gradesRaw = raw.kcpRequiredGrades ?? raw.kcp_required_grades;
  const kcpRequiredGrades = Array.isArray(gradesRaw)
    ? gradesRaw.map((g) => asString(g).trim()).filter(Boolean)
    : DEFAULT_RUNTIME_SETTINGS.kcpRequiredGrades;
  return {
    watermarkEnabled: asBool(
      raw.watermarkEnabled ?? raw.watermark_enabled,
      DEFAULT_RUNTIME_SETTINGS.watermarkEnabled
    ),
    companyName: asString(raw.companyName ?? raw.company_name, '').trim(),
    maxFileSizeMb: asNumber(raw.maxFileSizeMb ?? raw.max_file_size_mb, DEFAULT_RUNTIME_SETTINGS.maxFileSizeMb),
    renewalNoticeDays: asNumber(
      raw.renewalNoticeDays ?? raw.renewal_notice_days,
      DEFAULT_RUNTIME_SETTINGS.renewalNoticeDays
    ),
    defaultMarginRedlinePct: asNumber(
      raw.defaultMarginRedlinePct ?? raw.default_margin_redline_pct,
      DEFAULT_RUNTIME_SETTINGS.defaultMarginRedlinePct
    ),
    kcpRequiredGrades: kcpRequiredGrades.length > 0 ? kcpRequiredGrades : DEFAULT_RUNTIME_SETTINGS.kcpRequiredGrades,
    contractPrefix: asString(raw.contractPrefix ?? raw.contract_prefix, DEFAULT_RUNTIME_SETTINGS.contractPrefix),
    defaultWorkflowSlaHours: asNumber(
      raw.defaultWorkflowSlaHours ?? raw.default_workflow_sla_hours,
      DEFAULT_RUNTIME_SETTINGS.defaultWorkflowSlaHours
    ),
    poolRecycleDays: asNumber(
      raw.poolRecycleDays ?? raw.pool_recycle_days,
      DEFAULT_RUNTIME_SETTINGS.poolRecycleDays
    ),
  };
}

function normalizeNotification(raw: Record<string, unknown>): NotificationItem {
  const catRaw = asString(raw.category, 'system').toLowerCase();
  const category: NotificationCategory =
    catRaw === 'workflow' || catRaw === 'urge' || catRaw === 'alert' || catRaw === 'system'
      ? catRaw
      : 'system';
  return {
    id: asString(raw.id),
    category,
    title: asString(raw.title),
    content: asString(raw.content),
    bizType: asString(raw.bizType ?? raw.biz_type),
    bizId: asString(raw.bizId ?? raw.biz_id),
    linkPath: asString(raw.linkPath ?? raw.link_path),
    isRead: asBool(raw.isRead ?? raw.is_read, false),
    createdAt: asString(raw.createdAt ?? raw.created_at),
  };
}

function normalizeErpOutboxItem(raw: Record<string, unknown>): ErpOutboxItem {
  return {
    id: asString(raw.id),
    bizType: asString(raw.bizType ?? raw.biz_type),
    bizId: asString(raw.bizId ?? raw.biz_id),
    status: asString(raw.status, 'pending').toLowerCase(),
    retryCount: asNumber(raw.retryCount ?? raw.retry_count, 0),
    nextRetryAt: asString(raw.nextRetryAt ?? raw.next_retry_at),
    lastError: asString(raw.lastError ?? raw.last_error),
    createdAt: asString(raw.createdAt ?? raw.created_at),
  };
}

function normalizeMonitorEvent(raw: Record<string, unknown>): MonitorEventItem {
  return {
    id: asString(raw.id),
    source: asString(raw.source ?? raw.eventSource ?? raw.event_source, 'workflow'),
    eventType: asString(raw.eventType ?? raw.event_type ?? raw.type, 'event'),
    channel: asString(raw.channel ?? raw.deliveryChannel ?? raw.delivery_channel, '站内信'),
    target: asString(
      raw.target ?? raw.recipient ?? raw.receiver ?? raw.bizTitle ?? raw.bizId ?? raw.biz_id,
      '—'
    ),
    instanceId: asString(raw.instanceId ?? raw.instance_id) || undefined,
    bizType: asString(raw.bizType ?? raw.biz_type) || undefined,
    bizId: asString(raw.bizId ?? raw.biz_id) || undefined,
    status: asString(raw.status ?? raw.result, 'pending').toLowerCase(),
    retryCount: asNumber(raw.retryCount ?? raw.retry_count, 0),
    lastError: asString(raw.lastError ?? raw.last_error ?? raw.errorMessage ?? raw.error_message),
    createdAt: asString(raw.createdAt ?? raw.created_at),
    updatedAt: asString(raw.updatedAt ?? raw.updated_at) || undefined,
  };
}

export function isMonitorEventSuccess(status: string): boolean {
  const s = (status || '').toLowerCase();
  return s === 'sent' || s === 'delivered' || s === 'success' || s === 'ok' || s === 'completed';
}

export function isMonitorEventFailed(status: string): boolean {
  const s = (status || '').toLowerCase();
  return s === 'failed' || s === 'error' || s === 'dead';
}

function computeMonitorSummary(items: MonitorEventItem[]): MonitorEventsSummary {
  const total = items.length;
  const successCount = items.filter((i) => isMonitorEventSuccess(i.status)).length;
  const failedCount = items.filter((i) => isMonitorEventFailed(i.status)).length;
  const pendingCount = Math.max(0, total - successCount - failedCount);
  const successRate = total > 0 ? Number(((successCount / total) * 100).toFixed(1)) : 100;
  return { total, successCount, failedCount, pendingCount, successRate };
}

function loadMockRuntimeSettings(): RuntimePublicSettings {
  try {
    const raw = localStorage.getItem(MOCK_RUNTIME_SETTINGS_KEY);
    if (raw) {
      return normalizeRuntimeSettings(JSON.parse(raw) as Record<string, unknown>);
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_RUNTIME_SETTINGS };
}

export function patchMockRuntimeSettings(patch: Partial<RuntimePublicSettings>): RuntimePublicSettings {
  const next = { ...loadMockRuntimeSettings(), ...patch };
  try {
    localStorage.setItem(MOCK_RUNTIME_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function loadMockNotifications(): NotificationItem[] {
  try {
    const raw = localStorage.getItem(MOCK_NOTIFICATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as NotificationItem[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return INITIAL_MOCK_NOTIFICATIONS.map((item) => ({ ...item }));
}

function saveMockNotifications(items: NotificationItem[]): void {
  try {
    localStorage.setItem(MOCK_NOTIFICATIONS_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

function readMockRuntimeMenus(): RuntimeMenuItem[] {
  try {
    const raw = localStorage.getItem(MOCK_MENUS_KEY);
    if (!raw) return [];
    const tree = JSON.parse(raw) as Array<{
      id: string;
      parentId: string | null;
      menuKey: string;
      menuType: 'M' | 'C' | 'F';
      title: string;
      path?: string;
      icon?: string;
      sortOrder?: number;
      visible?: boolean;
      status?: string;
      children?: unknown[];
    }>;
    if (!Array.isArray(tree)) return [];
    const flat: RuntimeMenuItem[] = [];
    const walk = (nodes: typeof tree) => {
      for (const n of nodes) {
        if (!n || n.status === 'disabled') continue;
        if (n.menuType === 'M' || n.menuType === 'C') {
          flat.push({
            id: n.id,
            parentId: n.parentId ?? null,
            menuKey: n.menuKey,
            name: n.title,
            path: n.path || '',
            icon: n.icon || '',
            sortOrder: Number(n.sortOrder) || 0,
            visible: n.visible !== false,
            menuType: n.menuType,
          });
        }
        if (Array.isArray(n.children)) {
          walk(n.children as typeof tree);
        }
      }
    };
    walk(tree);
    return flat.sort((a, b) => a.sortOrder - b.sortOrder);
  } catch {
    return [];
  }
}

/* ============================================================================
 * 1.2 全员只读运行时菜单与配置
 * ========================================================================== */

export async function getRuntimeMenus(): Promise<RuntimeMenuItem[]> {
  if (API_MODE !== 'remote') {
    return readMockRuntimeMenus();
  }
  const res = await request<unknown>(RUNTIME_CONFIG_ENDPOINTS.menus);
  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as { items?: unknown[] } | null)?.items)
      ? ((res.data as { items: unknown[] }).items)
      : [];
  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map(normalizeRuntimeMenu)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function getRuntimeSettings(): Promise<RuntimePublicSettings> {
  if (API_MODE !== 'remote') {
    return loadMockRuntimeSettings();
  }
  const res = await request<Record<string, unknown>>(RUNTIME_CONFIG_ENDPOINTS.settings);
  return normalizeRuntimeSettings(res.data);
}

/**
 * 将 sys_menus 运行时配置（名称、排序、显隐）安全叠加到前端静态 APP_MODULES。
 * 保证任意缺字段或关模块时优雅回落不断链。
 */
export function applyRuntimeMenusToModules(
  baseModules: AppModuleConfig[],
  runtimeMenus: RuntimeMenuItem[]
): AppModuleConfig[] {
  if (!runtimeMenus || runtimeMenus.length === 0) {
    return baseModules;
  }

  const dirByKey = new Map<string, RuntimeMenuItem>();
  const pageByKey = new Map<string, RuntimeMenuItem>();
  const pageByPath = new Map<string, RuntimeMenuItem>();

  for (const item of runtimeMenus) {
    if (item.menuType === 'M') {
      if (item.menuKey) dirByKey.set(item.menuKey, item);
    } else if (item.menuType === 'C') {
      if (item.menuKey) pageByKey.set(item.menuKey, item);
      if (item.path) pageByPath.set(normalizePath(item.path), item);
    }
  }

  const findLeafOverride = (leaf: NavLeafItem): RuntimeMenuItem | undefined =>
    pageByKey.get(leaf.key) || pageByPath.get(normalizePath(leaf.path));

  const decorated = baseModules
    .map((mod, modIdx) => {
      const dirOverride = dirByKey.get(mod.id);
      if (dirOverride && dirOverride.visible === false) {
        return null;
      }

      const nextSidebar: Array<{ node: SidebarNode; order: number; origIdx: number }> = [];

      mod.sidebar.forEach((node, nodeIdx) => {
        if (isNavGroup(node)) {
          const groupOverride = dirByKey.get(node.key) || pageByKey.get(node.key);
          if (groupOverride && groupOverride.visible === false) return;

          const visibleChildren = node.children
            .map((child, childIdx) => {
              const ov = findLeafOverride(child);
              if (ov && ov.visible === false) return null;
              return {
                leaf: {
                  ...child,
                  label: ov?.name?.trim() || child.label,
                },
                order: ov ? ov.sortOrder : (childIdx + 1) * 1000,
                origIdx: childIdx,
              };
            })
            .filter((x): x is NonNullable<typeof x> => Boolean(x))
            .sort((a, b) => a.order - b.order || a.origIdx - b.origIdx)
            .map((x) => x.leaf);

          if (visibleChildren.length === 0) return;

          const firstChildOverride = findLeafOverride(visibleChildren[0]);
          nextSidebar.push({
            node: {
              ...node,
              label: groupOverride?.name?.trim() || node.label,
              children: visibleChildren,
            },
            order: groupOverride
              ? groupOverride.sortOrder
              : firstChildOverride
                ? firstChildOverride.sortOrder
                : (nodeIdx + 1) * 1000,
            origIdx: nodeIdx,
          });
        } else {
          const ov = findLeafOverride(node);
          if (ov && ov.visible === false) return;
          nextSidebar.push({
            node: {
              ...node,
              label: ov?.name?.trim() || node.label,
            },
            order: ov ? ov.sortOrder : (nodeIdx + 1) * 1000,
            origIdx: nodeIdx,
          });
        }
      });

      if (nextSidebar.length === 0) return null;

      nextSidebar.sort((a, b) => a.order - b.order || a.origIdx - b.origIdx);
      const sidebar = nextSidebar.map((entry) => entry.node);
      const allPaths = sidebar.flatMap((n) =>
        isNavGroup(n) ? n.children.map((c) => c.path) : [n.path]
      );
      const firstLeaf = isNavGroup(sidebar[0]) ? sidebar[0].children[0] : sidebar[0];
      const safeDefault = allPaths.includes(mod.defaultPath) ? mod.defaultPath : firstLeaf.path;

      return {
        mod: {
          ...mod,
          name: dirOverride?.name?.trim() || mod.name,
          defaultPath: safeDefault,
          sidebar,
        },
        order: dirOverride ? dirOverride.sortOrder : (modIdx + 1) * 1000,
        origIdx: modIdx,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => a.order - b.order || a.origIdx - b.origIdx)
    .map((x) => x.mod);

  return decorated.length > 0 ? decorated : baseModules;
}

/* ============================================================================
 * 1.3 站内通知收件箱
 * ========================================================================== */

export async function listNotifications(
  params: ListNotificationsParams = {}
): Promise<NotificationListResponse> {
  if (API_MODE !== 'remote') {
    const all = loadMockNotifications();
    const unreadCount = all.filter((n) => !n.isRead).length;
    const filtered = all
      .filter((item) => {
        if (params.category && item.category !== params.category) return false;
        if (params.unreadOnly && item.isRead) return false;
        return true;
      })
      .slice(0, params.limit || 50);
    return { unreadCount, items: filtered };
  }

  const qs = new URLSearchParams();
  if (params.category) qs.set('category', params.category);
  if (params.unreadOnly) qs.set('unreadOnly', 'true');
  if (params.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';

  const res = await request<Record<string, unknown>>(
    `${RUNTIME_CONFIG_ENDPOINTS.notifications}${suffix}`
  );
  const data = res.data || {};
  const rawItems = Array.isArray(data.items)
    ? data.items
    : Array.isArray(data)
      ? (data as unknown[])
      : [];
  const items = rawItems
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map(normalizeNotification);
  const unreadCount =
    typeof data.unreadCount === 'number'
      ? data.unreadCount
      : typeof data.unread_count === 'number'
        ? data.unread_count
        : items.filter((i) => !i.isRead).length;
  return { unreadCount, items };
}

export async function markNotificationRead(id: string): Promise<void> {
  if (API_MODE !== 'remote') {
    const next = loadMockNotifications().map((item) =>
      item.id === id ? { ...item, isRead: true } : item
    );
    saveMockNotifications(next);
    return;
  }
  await request<unknown>(RUNTIME_CONFIG_ENDPOINTS.notificationRead(id), {
    method: 'POST',
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  if (API_MODE !== 'remote') {
    const next = loadMockNotifications().map((item) => ({ ...item, isRead: true }));
    saveMockNotifications(next);
    return;
  }
  await request<unknown>(RUNTIME_CONFIG_ENDPOINTS.notificationsReadAll, {
    method: 'POST',
  });
}

/* ============================================================================
 * 1.4 ERP 同步队列、流程与消息事件监控、参数消费绑定状态
 * ========================================================================== */

export async function listErpOutbox(status?: string): Promise<ErpOutboxItem[]> {
  if (API_MODE !== 'remote') {
    return mockErpOutboxStore
      .filter((item) => (!status || status === 'all' ? true : item.status === status))
      .map((item) => ({ ...item }));
  }
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  const res = await request<unknown>(`${RUNTIME_CONFIG_ENDPOINTS.erpOutbox}${qs}`);
  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as { items?: unknown[] } | null)?.items)
      ? ((res.data as { items: unknown[] }).items)
      : [];
  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map(normalizeErpOutboxItem);
}

export async function retryErpOutbox(id: string): Promise<{ id: string; status: string }> {
  if (API_MODE !== 'remote') {
    mockErpOutboxStore = mockErpOutboxStore.map((item) =>
      item.id === id
        ? {
            ...item,
            status: 'sent',
            retryCount: item.retryCount + 1,
            nextRetryAt: '',
            lastError: '',
          }
        : item
    );
    return { id, status: 'sent' };
  }
  const res = await request<Record<string, unknown>>(RUNTIME_CONFIG_ENDPOINTS.erpRetry(id), {
    method: 'POST',
  });
  return {
    id: asString(res.data?.id, id),
    status: asString(res.data?.status, 'pending'),
  };
}

export async function listMonitorEvents(limit = 80): Promise<MonitorEventsResponse> {
  if (API_MODE !== 'remote') {
    const items = mockMonitorEventsStore.slice(0, limit).map((item) => ({ ...item }));
    return { items, summary: computeMonitorSummary(items) };
  }

  const res = await request<unknown>(
    `${RUNTIME_CONFIG_ENDPOINTS.monitorEvents}?limit=${encodeURIComponent(String(limit))}`
  );
  const data = res.data as Record<string, unknown> | unknown[] | null;
  let rawItems: unknown[] = [];
  let rawSummary: Record<string, unknown> | null = null;

  if (Array.isArray(data)) {
    rawItems = data;
  } else if (data && typeof data === 'object') {
    rawItems = Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.events)
        ? data.events
        : [];
    rawSummary =
      (data.summary as Record<string, unknown> | undefined) ||
      (data.stats as Record<string, unknown> | undefined) ||
      null;
  }

  const items = rawItems
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map(normalizeMonitorEvent);

  const computed = computeMonitorSummary(items);
  if (rawSummary) {
    const total = asNumber(rawSummary.total ?? rawSummary.totalCount, computed.total);
    const successCount = asNumber(
      rawSummary.successCount ?? rawSummary.sentCount ?? rawSummary.deliveredCount,
      computed.successCount
    );
    const failedCount = asNumber(rawSummary.failedCount, computed.failedCount);
    const pendingCount = asNumber(
      rawSummary.pendingCount,
      Math.max(0, total - successCount - failedCount)
    );
    const successRate =
      typeof rawSummary.successRate === 'number'
        ? Number(rawSummary.successRate.toFixed(1))
        : total > 0
          ? Number(((successCount / total) * 100).toFixed(1))
          : 100;
    return {
      items,
      summary: { total, successCount, failedCount, pendingCount, successRate },
    };
  }

  return { items, summary: computed };
}

export async function retryWorkflowEvent(instanceId: string): Promise<void> {
  if (API_MODE !== 'remote') {
    mockMonitorEventsStore = mockMonitorEventsStore.map((item) =>
      item.instanceId === instanceId
        ? { ...item, status: 'sent', retryCount: item.retryCount + 1, lastError: '' }
        : item
    );
    return;
  }
  await request<unknown>(RUNTIME_CONFIG_ENDPOINTS.retryWorkflowEvent(instanceId), {
    method: 'POST',
  });
}

export async function getConfigBindingStatus(): Promise<Record<string, ConfigBindingStatusItem>> {
  if (API_MODE !== 'remote') {
    return { ...MOCK_CONFIG_BINDINGS };
  }

  const res = await request<unknown>(RUNTIME_CONFIG_ENDPOINTS.configBindingStatus);
  const data = res.data;
  const map: Record<string, ConfigBindingStatusItem> = {};

  const putEntry = (key: string, val: Record<string, unknown>) => {
    const configKey = asString(val.configKey ?? val.config_key, key).trim();
    if (!configKey) return;
    const consumersRaw = val.consumers ?? val.modules;
    const consumers = Array.isArray(consumersRaw)
      ? consumersRaw.map((c) => asString(c).trim()).filter(Boolean)
      : [];
    map[configKey] = {
      configKey,
      bound: asBool(val.bound, consumers.length > 0),
      consumers,
      note: asString(val.note ?? val.remark) || undefined,
    };
  };

  if (Array.isArray(data)) {
    for (const item of data) {
      if (item && typeof item === 'object') {
        putEntry('', item as Record<string, unknown>);
      }
    }
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      for (const item of obj.items) {
        if (item && typeof item === 'object') {
          putEntry('', item as Record<string, unknown>);
        }
      }
    } else {
      for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === 'object') {
          putEntry(k, v as Record<string, unknown>);
        }
      }
    }
  }

  return map;
}
