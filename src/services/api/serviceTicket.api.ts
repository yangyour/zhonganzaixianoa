import { normalizeVendorName } from '@/components/common/VendorLogo';
import { INITIAL_CUSTOMER_ASSETS, INITIAL_MSP_TICKETS } from '@/mock/enhancedSeedData';
import { INITIAL_HUB_DATA } from '@/mock/hubSeedData';
import { API_MODE, request } from '@/services/http';
import type {
  ApiMeta,
  CustomerAssetItem,
  HubRow,
  MspSyncedTicket as StoredMspTicket,
  WecomGroupBinding,
  WecomReplyItem,
} from '@/types/oa';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';

/* ============================================================================
 * M12 · 400 售后工单 · 企微群截图智能建单 · 客户巡检 · MSP 平台对接 API（mock | remote）
 * 与 Go 后端 server/internal/modules/serviceticket/routes.go 契约 100% 对齐
 * ========================================================================== */

export type MspServiceMode = '远程' | '上门' | '驻场';

export type MspSyncedTicket = Omit<StoredMspTicket, 'status'> & {
  status: StoredMspTicket['status'] | '待派发';
  channelId?: string;
  channelName?: string;
  contractNo?: string;
  assetSn?: string;
  productLine?: string;
  serviceMode?: MspServiceMode;
  plannedManDays?: number;
  actualManDays?: number;
  sourcePlatform?: string;
};
export type ApiDataSource = 'remote' | 'mock' | 'fallback';

export interface ApiCallResult<T> {
  data: T;
  source: ApiDataSource;
  fallbackReason?: string;
}

export const SERVICE_TICKET_ENDPOINTS = {
  tickets400: '/service-tickets/400',
  ticket400ById: (id: string) => `/service-tickets/400/${encodeURIComponent(id)}`,
  ticketWecomReply: (id: string) => `/service-tickets/400/${encodeURIComponent(id)}/reply-wecom`,
  wecomParseScreenshot: '/service-tickets/wecom/parse-screenshot',
  wecomBindings: '/service-tickets/wecom/bindings',
  inspections: '/service-tickets/inspections',
  inspectionById: (id: string) => `/service-tickets/inspections/${encodeURIComponent(id)}`,
  mspTickets: '/service-tickets/msp',
  mspDispatch: '/service-tickets/msp/dispatch',
  snLookup: '/assets/sn-lookup',
  renewalLeads: '/sales/leads',
  publicRules: '/rules/public/serviceticket',
  entitlements: '/service-tickets/entitlements',
  entitlementConsume: (id: string) => `/service-tickets/entitlements/${encodeURIComponent(id)}/consume`,
  entitlementConvertUpsell: (id: string) =>
    `/service-tickets/entitlements/${encodeURIComponent(id)}/convert-upsell`,
  alertsSimulate: '/service-tickets/alerts/simulate',
} as const;

export type TicketSlaStatus = 'NORMAL' | 'WARNING' | 'OVERDUE' | 'MET';

export interface TicketRunbookItem {
  title: string;
  brand?: string;
  alertCode?: string;
  steps: string[];
  sourceRef?: string;
}

export type Ticket400Row = HubRow & {
  severity?: string;
  responseDeadlineAt?: string;
  resolveDeadlineAt?: string;
  firstRespondedAt?: string;
  slaStatus?: TicketSlaStatus;
  slaRemainingMinutes?: number | null;
  mergedAlertCount?: number;
  lastAlertAt?: string;
  autoRecovered?: boolean;
  aiRunbookJson?: TicketRunbookItem[];
};

export type WecomBindingItem = WecomGroupBinding & {
  chatId?: string;
  defaultAssigneeId?: string;
  defaultAssigneeName?: string;
};

export interface ServiceTicketSlaRule {
  priority: '紧急' | '高优' | '常规';
  responseMinutes: number;
  resolveHours: number;
}

export interface ServiceTicketRuleSet {
  slaByPriority: ServiceTicketSlaRule[];
  categories: string[];
  mspCategories: string[];
  quickReplies: string[];
  defaultAssigneeId: string;
  defaultAssigneeName: string;
  warrantyNoticeDays: number;
}

export const SERVICE_TICKET_RULE_STORAGE_KEY = 'zhonganoa_rule_set_serviceticket_v1';

export const DEFAULT_SERVICE_TICKET_RULE_SET: ServiceTicketRuleSet = {
  slaByPriority: [
    { priority: '紧急', responseMinutes: 15, resolveHours: 4 },
    { priority: '高优', responseMinutes: 30, resolveHours: 8 },
    { priority: '常规', responseMinutes: 120, resolveHours: 24 },
  ],
  categories: ['网络与策略故障', '安全设备告警', '硬件与链路异常', '账号权限与VPN', '版本升级与配置'],
  mspCategories: ['威胁处置', '漏洞修复', '驻场/远程巡检', '安全策略变更', '重保值守'],
  quickReplies: [
    '已收到，正在远程接入排查日志，请稍候。',
    '策略规则已调整放行，请业务侧复测确认。',
    '请补充提供设备当前告警截图与发生时间点。',
  ],
  defaultAssigneeId: '',
  defaultAssigneeName: '何志伟',
  warrantyNoticeDays: 90,
};

export function normalizeServiceTicketRuleSet(raw: unknown): ServiceTicketRuleSet {
  const source =
    raw && typeof raw === 'object' && 'payload' in raw && (raw as { payload?: unknown }).payload && typeof (raw as { payload?: unknown }).payload === 'object'
      ? ((raw as { payload: Record<string, unknown> }).payload)
      : (raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {});

  const rawSla = Array.isArray(source.slaByPriority) ? source.slaByPriority : [];
  const slaByPriority: ServiceTicketSlaRule[] = (['紧急', '高优', '常规'] as const).map((priority) => {
    const fb = DEFAULT_SERVICE_TICKET_RULE_SET.slaByPriority.find((s) => s.priority === priority)!;
    const matched = rawSla.find(
      (item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && (item as Record<string, unknown>).priority === priority)
    );
    const resp = Number(matched?.responseMinutes);
    const resv = Number(matched?.resolveHours);
    return {
      priority,
      responseMinutes: Number.isFinite(resp) && resp > 0 ? Math.round(resp) : fb.responseMinutes,
      resolveHours: Number.isFinite(resv) && resv > 0 ? Number(resv) : fb.resolveHours,
    };
  });

  const parseStringList = (val: unknown, fallback: string[]) => {
    if (!Array.isArray(val)) return fallback;
    const cleaned = val.map((v) => String(v).trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned : fallback;
  };

  const noticeDays = Number(source.warrantyNoticeDays);

  return {
    slaByPriority,
    categories: parseStringList(source.categories, DEFAULT_SERVICE_TICKET_RULE_SET.categories),
    mspCategories: parseStringList(source.mspCategories, DEFAULT_SERVICE_TICKET_RULE_SET.mspCategories),
    quickReplies: parseStringList(source.quickReplies, DEFAULT_SERVICE_TICKET_RULE_SET.quickReplies),
    defaultAssigneeId:
      typeof source.defaultAssigneeId === 'string' ? source.defaultAssigneeId.trim() : '',
    defaultAssigneeName:
      typeof source.defaultAssigneeName === 'string' && source.defaultAssigneeName.trim()
        ? source.defaultAssigneeName.trim()
        : DEFAULT_SERVICE_TICKET_RULE_SET.defaultAssigneeName,
    warrantyNoticeDays:
      Number.isFinite(noticeDays) && noticeDays > 0
        ? Math.round(noticeDays)
        : DEFAULT_SERVICE_TICKET_RULE_SET.warrantyNoticeDays,
  };
}

export async function getPublicServiceTicketRules(
  signal?: AbortSignal
): Promise<ServiceTicketRuleSet> {
  if (API_MODE !== 'remote') {
    try {
      const saved = localStorage.getItem(SERVICE_TICKET_RULE_STORAGE_KEY);
      if (saved) return normalizeServiceTicketRuleSet(JSON.parse(saved));
    } catch {
      // ignore parse errors
    }
    return DEFAULT_SERVICE_TICKET_RULE_SET;
  }
  try {
    const res = await request<unknown>(SERVICE_TICKET_ENDPOINTS.publicRules, {
      method: 'GET',
      signal,
    });
    return normalizeServiceTicketRuleSet(res.data);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return DEFAULT_SERVICE_TICKET_RULE_SET;
  }
}

export const TICKET_400_STAGES = ['启动', '执行', '复核', '完成'] as const;
export const INSPECTION_STAGES = ['启动', '执行', '完成'] as const;

export const WARRANTY_EXPIRING_SOON_DAYS = 90;

export interface WecomScreenshotSample {
  id: string;
  label: string;
  brand: string;
  customerName: string;
  channelName: string;
  groupName: string;
  chatId: string;
  snCode: string;
  issuePoint: string;
  note: string;
}

export const WECOM_SCREENSHOT_SAMPLES: readonly WecomScreenshotSample[] = [
  {
    id: 'sample-af',
    label: '思乐数据 · 防火墙 IPS 阻断',
    brand: '深信服',
    customerName: '深圳市思乐数据技术有限公司',
    channelName: '企微群-MSP托管通道',
    groupName: '【思乐数据】众安 MSP 安全托管群',
    chatId: 'wr_chat_sile_msp',
    snCode: '210235A1H1X17B000167',
    issuePoint: '边界 AF 规则库误杀导致福彩业务接口返回 403',
    note: 'Deny rule #4081 / AF-2000-FH2130B / SN 210235A1H1X17B000167',
  },
  {
    id: 'sample-atrust',
    label: '迈瑞医疗 · 零信任 VPN 并发告警',
    brand: '深信服',
    customerName: '深圳迈瑞生物医疗电子股份有限公司',
    channelName: '企微群-医疗大客 VIP',
    groupName: '【迈瑞医疗】零信任网关运维支持群',
    chatId: 'wr_chat_mindray_vip',
    snCode: '20221109A0000743',
    issuePoint: 'aTrust 并发会话达 92% 阈值触发海外分支登录延迟',
    note: 'aTrust-2200 / Session Utilization 92.4% / Node-SZ-02 / SN 20221109A0000743',
  },
  {
    id: 'sample-ipg',
    label: '比亚迪精密 · IP-guard 策略异常',
    brand: 'IP-guard',
    customerName: '比亚迪精密制造有限公司',
    channelName: '企微群-新能源制造通道',
    groupName: '【比亚迪精密】研发图纸防泄密保障群',
    chatId: 'wr_chat_byd_dlp',
    snCode: 'IPG-882910421',
    issuePoint: '新版 CAD 2026 插件未命中自动加密进程白名单',
    note: 'IPG-DLP-1000 / acad2026.exe / SN IPG-882910421',
  },
  {
    id: 'sample-waf',
    label: '广发证券 · 雷池 WAF 切换告警',
    brand: '长亭',
    customerName: '广发证券股份有限公司',
    channelName: '企微群-金融大客通道',
    groupName: '【广发证券】网络安全保障 VIP 群',
    chatId: 'wr_chat_gf_vip',
    snCode: 'CT-WAF-20250912',
    issuePoint: '互联网出口 WAF 双机心跳抖动触发主备切换',
    note: 'SafeLine-WAF-8000 / VRRP Heartbeat timeout / SN CT-WAF-20250912',
  },
];

const DEFAULT_WECOM_BINDINGS: WecomGroupBinding[] = [
  {
    id: 'wb-1',
    groupName: '【思乐数据】众安 MSP 安全托管群',
    channelName: '企微群-MSP托管通道',
    customerName: '深圳市思乐数据技术有限公司',
    productLine: '深信服 AF/EDR',
    autoCreate: true,
  },
  {
    id: 'wb-2',
    groupName: '【迈瑞医疗】零信任网关运维支持群',
    channelName: '企微群-医疗大客 VIP',
    customerName: '深圳迈瑞生物医疗电子股份有限公司',
    productLine: '深信服 aTrust',
    autoCreate: true,
  },
  {
    id: 'wb-3',
    groupName: '【比亚迪精密】研发图纸防泄密保障群',
    channelName: '企微群-新能源制造通道',
    customerName: '比亚迪精密制造有限公司',
    productLine: 'IP-guard DLP',
    autoCreate: true,
  },
];

/* ---------------- Go 后端 DTO 兼容类型 ---------------- */
interface BackendTicketDto {
  customerId?: string;
  workHours?: number;
  id: string;
  ticketNo?: string;
  code?: string;
  customerName?: string;
  customer?: string;
  channelName?: string;
  vendorBrand?: string;
  brand?: string;
  snCode?: string;
  source?: string;
  ticketSource?: HubRow['ticketSource'];
  severity?: string;
  title: string;
  description?: string;
  assigneeName?: string;
  owner?: string;
  serviceEnd?: string;
  wecomChatId?: string;
  wecomGroupName?: string;
  ocrExtractedJson?: {
    source?: string;
    snCode?: string;
    model?: string;
    errorCode?: string;
    fault?: string;
  };
  status: string;
  progress?: number;
  createdAt?: string;
  date?: string;
  extra?: string;
  wecomReplies?: BackendReplyDto[];
  responseDeadlineAt?: string;
  resolveDeadlineAt?: string;
  firstRespondedAt?: string;
  slaStatus?: TicketSlaStatus;
  slaRemainingMinutes?: number | null;
  mergedAlertCount?: number;
  lastAlertAt?: string;
  autoRecovered?: boolean;
  aiRunbookJson?: unknown;
}

interface BackendBindingDto {
  id: string;
  chatId?: string;
  groupName: string;
  customerName: string;
  channelName?: string;
  productLine?: string;
  defaultAssigneeId?: string;
  defaultAssigneeName?: string;
  active?: boolean;
  autoCreate?: boolean;
}

interface BackendInspectionDto {
  customerId?: string;
  id: string;
  code?: string;
  customerName?: string;
  customer?: string;
  title: string;
  brand?: string;
  snCode?: string;
  scheduledDate?: string;
  date?: string;
  engineerName?: string;
  owner?: string;
  status: string;
  report?: string;
  extra?: string;
  progress?: number;
}

interface BackendMspTicketDto {
  id: string;
  externalTicketId?: string;
  mspTicketNo?: string;
  customerId?: string;
  customerCode?: string;
  customerName: string;
  channelId?: string;
  channelName?: string;
  contractNo?: string;
  assetSn?: string;
  productLine?: string;
  serviceMode?: MspServiceMode;
  plannedManDays?: number;
  actualManDays?: number;
  sourcePlatform?: string;
  title: string;
  eventType?: string;
  category?: MspSyncedTicket['category'];
  severity?: string;
  status?: string;
  engineerName?: string;
  engineer?: string;
  workHours?: number;
  syncedAt?: string;
  createdAt?: string;
  resolvedAt?: string;
}

interface BackendReplyDto {
  senderId?: string;
  pushStatus?: string;
  id: string;
  sender?: string;
  text?: string;
  time?: string;
  createdAt?: string;
  side?: 'customer' | 'oa';
}

export interface List400TicketsParams {
  keyword?: string;
  status?: string;
  ticketSource?: string;
  brand?: string;
  customer?: string;
  page?: number;
  pageSize?: number;
}

export interface Ticket400Metrics {
  total: number;
  openCount: number;
  closedCount: number;
  wecomCount: number;
  avgResponseMinutes: number;
}

export interface Ticket400ListResult {
  items: HubRow[];
  metrics: Ticket400Metrics;
  meta: ApiMeta;
}

export interface Create400TicketPayload {
  mspTicketId?: string;
  customer: string;
  customerId?: string;
  title: string;
  category?: string;
  brand?: string;
  snCode?: string;
  owner?: string;
  ticketSource?: HubRow['ticketSource'];
  fromSnLookup?: boolean;
  priority?: '常规' | '高优' | '紧急';
  extra?: string;
  idempotencyKey?: string;
}

export interface WecomScreenshotPreviewPayload {
  file?: File;
  fileName?: string;
  rawText?: string;
  groupName?: string;
  chatId?: string;
  imageDataUrl?: string;
}

export interface WecomScreenshotParseDraft {
  customerName: string;
  channelName: string;
  groupName: string;
  brand: string;
  snCode: string;
  issuePoint: string;
  note: string;
  confidence: number;
  assistedLabel: string;
  matchedAsset: CustomerAssetItem | null;
  warranty: AssetWarrantyEvaluation | null;
}

export interface ParseWecomScreenshotPayload {
  customerName: string;
  customerId?: string;
  channelName: string;
  groupName: string;
  chatId?: string;
  issuePoint: string;
  note?: string;
  brand?: string;
  snCode?: string;
  owner?: string;
  imageDataUrl?: string;
  file?: File;
  msgId?: string;
  idempotencyKey?: string;
}

export interface ParseWecomScreenshotResult {
  ticket: HubRow;
  deduplicated: boolean;
  msgId: string;
}

export interface ReplyTicketToWecomPayload {
  replyId?: string;
  text: string;
  sender?: string;
  groupName?: string;
  idempotencyKey?: string;
}

export interface ListWecomBindingsParams {
  keyword?: string;
  customerName?: string;
  autoCreateOnly?: boolean;
}

export interface UpsertWecomBindingPayload {
  id?: string;
  groupName: string;
  channelName: string;
  customerName: string;
  customerId?: string;
  productLine: string;
  autoCreate: boolean;
  chatId?: string;
  defaultAssigneeId?: string;
  defaultAssigneeName?: string;
}

export interface ListInspectionsParams {
  keyword?: string;
  status?: string;
  brand?: string;
  customer?: string;
  page?: number;
  pageSize?: number;
}

export interface InspectionMetrics {
  total: number;
  completedCount: number;
  inProgressCount: number;
  completionRate: number;
  avgHealthScore: number;
}

export interface InspectionListResult {
  items: HubRow[];
  metrics: InspectionMetrics;
  meta: ApiMeta;
}

export interface CreateInspectionPayload {
  customer: string;
  customerId?: string;
  title: string;
  brand?: string;
  snCode?: string;
  owner?: string;
  inspectMode: '现场巡检' | '远程巡检';
  inspectDate?: string;
  healthScore?: number;
  summary?: string;
  idempotencyKey?: string;
}

export interface ListMspTicketsParams {
  keyword?: string;
  status?: MspSyncedTicket['status'] | '全部';
  severity?: MspSyncedTicket['severity'] | '全部';
  category?: MspSyncedTicket['category'] | '全部';
  serviceMode?: MspServiceMode | '全部';
  channelId?: string;
  customerName?: string;
  page?: number;
  pageSize?: number;
}

export interface MspTicketMetrics {
  total: number;
  openCount: number;
  closedCount: number;
  totalWorkHours: number;
  highRiskCount: number;
}

export interface MspTicketListResult {
  items: MspSyncedTicket[];
  metrics: MspTicketMetrics;
  meta: ApiMeta;
}

export interface DispatchMspTicketPayload {
  customerName: string;
  customerId?: string;
  customerCode: string;
  channelId?: string;
  channelName?: string;
  contractNo?: string;
  assetSn?: string;
  productLine?: string;
  serviceMode?: MspServiceMode;
  plannedManDays?: number;
  actualManDays?: number;
  title: string;
  category: MspSyncedTicket['category'];
  severity: MspSyncedTicket['severity'];
  engineer?: string;
  source400Code?: string;
  note?: string;
  idempotencyKey?: string;
}

export interface AssetWarrantyEvaluation {
  status: CustomerAssetItem['status'];
  isExpired: boolean;
  isExpiringSoon: boolean;
  remainDays: number | null;
  daysExpired: number;
  serviceEnd: string;
  label: string;
}

export interface SnWarrantyLookupResult {
  query: string;
  asset: CustomerAssetItem | null;
  candidates: CustomerAssetItem[];
  warranty: AssetWarrantyEvaluation | null;
}

export interface PushRenewalLeadPayload {
  customerName: string;
  snCode: string;
  brand: string;
  productName: string;
  serviceEnd: string;
  contractCode?: string;
  ticketRef?: string;
  operator?: string;
}

export interface RenewalLeadPushResult {
  leadCode: string;
  customerName: string;
  snCode: string;
  serviceEnd: string;
  pushedAt: string;
  alreadyPushed?: boolean;
}

/* ============================================================================
 * 内部工具：参数拼装、DTO 映射、本地持久化与幂等防重
 * ========================================================================== */

const LOCAL_INSPECTIONS_KEY = 'zhonganoa_m12_inspections_v1';
const LOCAL_PUSHED_RENEWAL_SNS_KEY = 'zhonganoa_m12_pushed_renewal_sns_v1';

const inFlightRequests = new Map<string, Promise<unknown>>();
const processedWecomMsgMap = new Map<string, HubRow>();
const bindingChatIdById = new Map<string, string>();
const bindingChatIdByGroup = new Map<string, string>();

function rememberBindingChatId(id?: string, groupName?: string, chatId?: string): void {
  const cleanChatId = chatId?.trim();
  if (!cleanChatId) return;
  if (id?.trim()) bindingChatIdById.set(id.trim(), cleanChatId);
  if (groupName?.trim()) bindingChatIdByGroup.set(groupName.trim(), cleanChatId);
}

export function resolveStoredWecomChatId(groupName: string, id?: string): string | undefined {
  if (id && bindingChatIdById.has(id)) return bindingChatIdById.get(id);
  if (groupName && bindingChatIdByGroup.has(groupName.trim())) {
    return bindingChatIdByGroup.get(groupName.trim());
  }
  return undefined;
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export function makeIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function stripDataUrlPrefix(dataUrl?: string): string | undefined {
  if (!dataUrl) return undefined;
  const idx = dataUrl.indexOf('base64,');
  return idx >= 0 ? dataUrl.slice(idx + 7) : dataUrl;
}

function makeStableChatId(groupName: string, provided?: string, bindingId?: string): string {
  if (provided?.trim()) return provided.trim();
  const stored = resolveStoredWecomChatId(groupName, bindingId);
  if (stored) return stored;
  if (API_MODE === 'remote') throw new Error('请填写企微群标识');
  const sample = WECOM_SCREENSHOT_SAMPLES.find((s) => s.groupName === groupName);
  if (sample) return sample.chatId;
  let hash = 0;
  for (let i = 0; i < groupName.length; i += 1) {
    hash = (hash * 31 + groupName.charCodeAt(i)) >>> 0;
  }
  return `wr_chat_${hash.toString(36)}`;
}

async function runIdempotent<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const task = fn().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, task);
  return task;
}

function parseDateMs(dateStr?: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.trim().split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]).getTime();
}

function mapTicketStatusFromBackend(raw: string): { status: string; progress: number } {
  switch (raw) {
    case '待受理':
    case '启动':
      return { status: '启动', progress: 25 };
    case '处理中':
    case '执行':
      return { status: '执行', progress: 50 };
    case '待客户确认':
    case '复核':
    case '评价':
      return { status: '复核', progress: 75 };
    case '已关闭':
    case '完成':
    case '已完成':
      return { status: '完成', progress: 100 };
    default:
      return { status: raw || '启动', progress: 25 };
  }
}

function mapTicketStatusToBackend(nextStatus: string): string {
  switch (nextStatus) {
    case '启动':
      return '待受理';
    case '执行':
      return '处理中';
    case '复核':
    case '评价':
      return '待客户确认';
    case '完成':
      return '已关闭';
    default:
      return nextStatus;
  }
}

function mapInspectionStatusFromBackend(raw: string): { status: string; progress: number } {
  switch (raw) {
    case '待巡检':
    case '启动':
      return { status: '启动', progress: 25 };
    case '巡检中':
    case '执行':
      return { status: '执行', progress: 55 };
    case '复核':
      return { status: '复核', progress: 80 };
    case '已完成':
    case '完成':
      return { status: '完成', progress: 100 };
    default:
      return { status: raw || '启动', progress: 25 };
  }
}

function mapInspectionStatusToBackend(nextStatus: string): string {
  if (nextStatus === '完成' || nextStatus === '已完成') return '已完成';
  if (nextStatus === '执行' || nextStatus === '复核' || nextStatus === '巡检中') return '巡检中';
  return '待巡检';
}

function mapTicketSourceFromBackend(raw?: string): HubRow['ticketSource'] {
  if (!raw) return '400热线';
  if (raw.includes('企微')) return '企业微信群截图';
  if (raw.includes('MSP')) return 'MSP平台联动';
  if (raw.includes('巡检')) return '主动巡检';
  return '400热线';
}

function mapBackendTicketToHubRow(dto: BackendTicketDto): Ticket400Row {
  const mapped = mapTicketStatusFromBackend(dto.status);
  const ocr = dto.ocrExtractedJson;
  const noteParts = [ocr?.model, ocr?.errorCode, ocr?.snCode ? `SN ${ocr.snCode}` : ''].filter(
    Boolean
  );
  const rawDate = dto.date || (dto.createdAt ? dto.createdAt.slice(0, 10) : getTodayStr());

  return {
    id: dto.id,
    code: dto.ticketNo || dto.code || dto.id,
    title: dto.title,
    customer: dto.customerName || dto.customer || '-',
    owner: dto.assigneeName || dto.owner || '未分配',
    status: mapped.status,
    subGroup: '400工单问题',
    brand: dto.vendorBrand || dto.brand || undefined,
    snCode: dto.snCode || ocr?.snCode || undefined,
    progress: dto.progress ?? mapped.progress,
    date: rawDate,
    ticketSource: dto.ticketSource || mapTicketSourceFromBackend(dto.source),
    wecomGroupName: dto.wecomGroupName || (dto.wecomChatId ? `企微群 (${dto.wecomChatId})` : undefined),
    wecomChannelName: dto.channelName || undefined,
    wecomIssuePoint: ocr?.fault || undefined,
    wecomScreenshotNote: [ocr?.source, ...noteParts].filter(Boolean).join(' / ') || undefined,
    wecomReplies: Array.isArray(dto.wecomReplies)
      ? dto.wecomReplies.map((rep) => mapBackendReply(rep, rep.sender || '工程师', rep.text || ''))
      : undefined,
    extra: dto.extra || dto.description || undefined,
    severity: dto.severity || undefined,
    responseDeadlineAt: dto.responseDeadlineAt || undefined,
    resolveDeadlineAt: dto.resolveDeadlineAt || undefined,
    firstRespondedAt: dto.firstRespondedAt || undefined,
    slaStatus: dto.slaStatus || undefined,
    slaRemainingMinutes:
      typeof dto.slaRemainingMinutes === 'number' ? dto.slaRemainingMinutes : undefined,
    mergedAlertCount:
      typeof dto.mergedAlertCount === 'number' && dto.mergedAlertCount > 0
        ? dto.mergedAlertCount
        : undefined,
    lastAlertAt: dto.lastAlertAt || undefined,
    autoRecovered: Boolean(dto.autoRecovered),
    aiRunbookJson: normalizeRunbookItems(dto.aiRunbookJson),
  };
}

function mapBackendBinding(dto: BackendBindingDto): WecomBindingItem {
  rememberBindingChatId(dto.id, dto.groupName, dto.chatId);
  return {
    id: dto.id,
    chatId: dto.chatId,
    groupName: dto.groupName,
    channelName: dto.channelName || '',
    customerName: dto.customerName,
    productLine: dto.productLine || '',
    autoCreate: dto.autoCreate ?? dto.active ?? true,
    defaultAssigneeId: dto.defaultAssigneeId || '',
    defaultAssigneeName: dto.defaultAssigneeName || '',
  };
}

function mapBackendInspectionToHubRow(dto: BackendInspectionDto): HubRow {
  const mapped = mapInspectionStatusFromBackend(dto.status);
  return {
    id: dto.id,
    code: dto.code || `XJ-${(dto.scheduledDate || getTodayStr()).slice(0, 7).replace('-', '')}-${dto.id.slice(0, 4).toUpperCase()}`,
    title: dto.title,
    customer: dto.customerName || dto.customer || '-',
    owner: dto.engineerName || dto.owner || '未分配',
    status: mapped.status,
    subGroup: '客户巡检',
    brand: dto.brand || inferVendorBrandFromText(dto.title),
    snCode: dto.snCode,
    ticketSource: '主动巡检',
    progress: dto.progress ?? mapped.progress,
    date: dto.scheduledDate || dto.date || getTodayStr(),
    extra: dto.extra || dto.report || '定期健康巡检',
  };
}

function mapBackendMspTicket(dto: BackendMspTicketDto): MspSyncedTicket {
  const validCategories: MspSyncedTicket['category'][] = [
    '威胁处置',
    '漏洞修复',
    '驻场/远程巡检',
    '安全策略变更',
    '重保值守',
  ];
  const rawCat = dto.category || dto.eventType || '威胁处置';
  const category = validCategories.includes(rawCat as MspSyncedTicket['category'])
    ? (rawCat as MspSyncedTicket['category'])
    : '威胁处置';

  const validSev: MspSyncedTicket['severity'][] = ['紧急', '高危', '中危', '常规'];
  const severity = validSev.includes((dto.severity || '') as MspSyncedTicket['severity'])
    ? (dto.severity as MspSyncedTicket['severity'])
    : '常规';

  const status: MspSyncedTicket['status'] =
    dto.status === '待派发' || (!dto.externalTicketId && !dto.mspTicketNo)
      ? '待派发'
      : dto.status === '已闭环' || dto.status === '已完成' || dto.status === '已关闭'
      ? '已闭环'
      : dto.status === '待响应' || dto.status === '待受理'
      ? '待响应'
      : '处理中';

  const workHours = Number(dto.workHours || 0);
  const actualManDays =
    dto.actualManDays !== undefined && Number.isFinite(Number(dto.actualManDays))
      ? Number(dto.actualManDays)
      : Number((workHours / 8).toFixed(2));
  const serviceMode: MspServiceMode =
    dto.serviceMode === '上门' || dto.serviceMode === '驻场' ? dto.serviceMode : '远程';

  return {
    id: dto.id,
    mspTicketNo: dto.mspTicketNo || dto.externalTicketId || '',
    customerName: dto.customerName,
    customerCode: dto.customerCode || dto.customerId || 'MSP',
    channelId: dto.channelId || undefined,
    channelName: dto.channelName || undefined,
    contractNo: dto.contractNo || undefined,
    assetSn: dto.assetSn || undefined,
    productLine: dto.productLine || undefined,
    serviceMode,
    plannedManDays: Number(dto.plannedManDays ?? Math.max(0.5, actualManDays)),
    actualManDays,
    sourcePlatform: dto.sourcePlatform || 'zhonganzaixian_mop',
    title: dto.title,
    category,
    severity,
    status,
    engineer: dto.engineerName || dto.engineer || '未分配',
    workHours,
    createdAt:
      dto.createdAt ||
      (dto.syncedAt ? dto.syncedAt.replace('T', ' ').slice(0, 16) : getNowMinuteStr()),
    resolvedAt: dto.resolvedAt,
  };
}

function mapBackendReply(dto: BackendReplyDto, fallbackSender: string, fallbackText: string): WecomReplyItem {
  return {
    id: dto.id || `wr-${Date.now()}`,
    sender: dto.sender || fallbackSender,
    time:
      dto.time ||
      (dto.createdAt ? dto.createdAt.replace('T', ' ').slice(0, 16) : getNowMinuteStr()),
    text: dto.text || fallbackText,
    side: dto.side || 'oa',
    ...(dto.senderId ? { senderId: dto.senderId } : {}),
    ...(dto.pushStatus ? { pushStatus: dto.pushStatus } : {}),
  };
}

function readLocalInspections(): HubRow[] {
  try {
    const raw = localStorage.getItem(LOCAL_INSPECTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HubRow[]) : [];
  } catch {
    return [];
  }
}

function writeLocalInspections(rows: HubRow[]): void {
  try {
    localStorage.setItem(LOCAL_INSPECTIONS_KEY, JSON.stringify(rows.slice(0, 120)));
  } catch {
    // 忽略存储配额异常
  }
}

export function getPushedRenewalSnSet(): Set<string> {
  if (API_MODE === 'remote') return new Set();
  try {
    const raw = localStorage.getItem(LOCAL_PUSHED_RENEWAL_SNS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function markRenewalSnPushed(snCode: string): void {
  try {
    const next = getPushedRenewalSnSet();
    next.add(snCode.trim().toUpperCase());
    localStorage.setItem(LOCAL_PUSHED_RENEWAL_SNS_KEY, JSON.stringify(Array.from(next)));
  } catch {
    // 忽略存储配额异常
  }
}

export function isSnRenewalPushed(snCode?: string): boolean {
  if (!snCode) return false;
  return getPushedRenewalSnSet().has(snCode.trim().toUpperCase());
}

/**
 * 解析文本中的品牌名并归一为 VendorLogo 规范名
 */
export function inferVendorBrandFromText(text: string): string {
  const lower = text.toLowerCase();
  const direct = normalizeVendorName(text);
  if (direct) return direct;

  if (
    lower.includes('深信服') ||
    lower.includes('sangfor') ||
    lower.includes('atrust') ||
    lower.includes('af-') ||
    lower.includes('ac-') ||
    lower.includes('sip-') ||
    lower.includes('edr') ||
    lower.includes('hci')
  ) {
    return '深信服';
  }
  if (
    lower.includes('华为') ||
    lower.includes('huawei') ||
    lower.includes('usg') ||
    lower.includes('ce68') ||
    lower.includes('hw-')
  ) {
    return '华为';
  }
  if (lower.includes('ip-guard') || lower.includes('ipg') || lower.includes('dlp')) {
    return 'IP-guard';
  }
  if (
    lower.includes('长亭') ||
    lower.includes('safeline') ||
    lower.includes('雷池') ||
    lower.includes('ct-waf') ||
    lower.includes('ct-')
  ) {
    return '长亭';
  }
  if (lower.includes('天融信') || lower.includes('topsec')) return '天融信';
  if (lower.includes('安恒') || lower.includes('anheng')) return '安恒';
  if (lower.includes('华三') || lower.includes('h3c')) return '华三';
  if (lower.includes('思科') || lower.includes('cisco')) return '思科';
  if (lower.includes('腾讯云')) return '腾讯云';
  if (lower.includes('阿里云')) return '阿里云';
  if (lower.includes('山石')) return '山石网科';
  if (lower.includes('文亭')) return '文亭';
  return '深信服';
}

/**
 * 同步计算单台资产维保状态（严格比对 serviceEnd 与今日日期，确保过保状态即时准确）
 */
export function evaluateAssetWarranty(
  asset: CustomerAssetItem,
  todayStr: string = getTodayStr(),
  expiringSoonDays: number = WARRANTY_EXPIRING_SOON_DAYS
): AssetWarrantyEvaluation {
  const todayMs = parseDateMs(todayStr) ?? Date.now();
  const endMs = parseDateMs(asset.serviceEnd);

  if (!endMs) {
    const isExpired = asset.status === '已过保';
    const isExpiringSoon = asset.status === '即将过保';
    return {
      status: asset.status,
      isExpired,
      isExpiringSoon,
      remainDays: null,
      daysExpired: isExpired ? 1 : 0,
      serviceEnd: asset.serviceEnd || '-',
      label: isExpired ? '已过保' : isExpiringSoon ? '即将过保' : '在保有效',
    };
  }

  const remainDays = Math.ceil((endMs - todayMs) / 86400000);
  if (remainDays < 0) {
    const daysExpired = Math.max(1, Math.abs(Math.min(0, remainDays)));
    return {
      status: '已过保',
      isExpired: true,
      isExpiringSoon: false,
      remainDays,
      daysExpired,
      serviceEnd: asset.serviceEnd,
      label: `已过保 ${daysExpired} 天`,
    };
  }

  if (remainDays === 0) {
    return {
      status: '即将过保',
      isExpired: false,
      isExpiringSoon: true,
      remainDays: 0,
      daysExpired: 0,
      serviceEnd: asset.serviceEnd,
      label: '今日到期',
    };
  }

  if (remainDays <= expiringSoonDays) {
    return {
      status: '即将过保',
      isExpired: false,
      isExpiringSoon: true,
      remainDays,
      daysExpired: 0,
      serviceEnd: asset.serviceEnd,
      label: `剩余 ${remainDays} 天`,
    };
  }

  return {
    status: '在使用',
    isExpired: false,
    isExpiringSoon: false,
    remainDays,
    daysExpired: 0,
    serviceEnd: asset.serviceEnd,
    label: `在保（剩 ${remainDays} 天）`,
  };
}

/**
 * 同步本地 SN 反查（用于输入框键入时零延迟展示）
 */
export function matchAssetBySnLocal(
  snQuery: string,
  assets: CustomerAssetItem[] = INITIAL_CUSTOMER_ASSETS
): SnWarrantyLookupResult {
  const q = snQuery.trim();
  if (!q) {
    return { query: '', asset: null, candidates: [], warranty: null };
  }
  const lower = q.toLowerCase();
  const exact =
    assets.find(
      (a) => a.snCode.toLowerCase() === lower || a.gatewayId.toLowerCase() === lower
    ) || null;
  const candidates = assets.filter(
    (a) =>
      a.snCode.toLowerCase().includes(lower) ||
      a.gatewayId.toLowerCase().includes(lower) ||
      a.contractCode.toLowerCase().includes(lower)
  );
  const asset = exact || candidates[0] || null;
  return {
    query: q,
    asset,
    candidates: candidates.slice(0, 6),
    warranty: asset ? evaluateAssetWarranty(asset) : null,
  };
}

function parseHealthScoreFromExtra(row: HubRow): number | null {
  const match = (row.extra || '').match(/健康度\s*(\d{2,3})\s*分/);
  if (match) return Math.min(100, Math.max(0, Number(match[1])));
  return null;
}

function build400Metrics(rows: HubRow[]): Ticket400Metrics {
  const closedCount = rows.filter((r) => r.status === '完成').length;
  const wecomCount = rows.filter((r) => r.ticketSource === '企业微信群截图').length;
  return {
    total: rows.length,
    openCount: Math.max(0, rows.length - closedCount),
    closedCount,
    wecomCount,
    avgResponseMinutes: 0,
  };
}

function buildInspectionMetrics(rows: HubRow[]): InspectionMetrics {
  const completedCount = rows.filter((r) => r.status === '完成').length;
  const total = rows.length;
  const completionRate = total > 0 ? Math.round((completedCount / total) * 100) : 0;
  const scores = rows.map(parseHealthScoreFromExtra).filter((value): value is number => value !== null);
  const avgHealthScore = scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : 0;
  return {
    total,
    completedCount,
    inProgressCount: Math.max(0, total - completedCount),
    completionRate,
    avgHealthScore,
  };
}

function buildMspMetrics(tickets: MspSyncedTicket[]): MspTicketMetrics {
  const closedCount = tickets.filter((t) => t.status === '已闭环').length;
  const highRiskCount = tickets.filter(
    (t) => (t.severity === '紧急' || t.severity === '高危') && t.status !== '已闭环'
  ).length;
  const totalWorkHours = Number(
    tickets.reduce((sum, t) => sum + (Number(t.workHours) || 0), 0).toFixed(1)
  );
  return {
    total: tickets.length,
    openCount: Math.max(0, tickets.length - closedCount),
    closedCount,
    totalWorkHours,
    highRiskCount,
  };
}

/* ============================================================================
 * 1. 400 售后工单：查询与创建
 * ========================================================================== */

export async function list400Tickets(
  params: List400TicketsParams = {},
  fallbackRows: HubRow[] = INITIAL_HUB_DATA.serviceManage || [],
  signal?: AbortSignal
): Promise<ApiCallResult<Ticket400ListResult>> {
  const filterItems = (sourceRows: HubRow[]): Ticket400ListResult => {
    const base = sourceRows.filter((r) => r.subGroup !== '客户巡检');
    const kw = (params.keyword || '').trim().toLowerCase();
    const filtered = base.filter((r) => {
      if (params.status && params.status !== '全部') {
        if (params.status === '处理中' && r.status === '完成') return false;
        if (params.status !== '处理中' && r.status !== params.status) return false;
      }
      if (params.ticketSource && params.ticketSource !== '全部') {
        if ((r.ticketSource || '400热线') !== params.ticketSource) return false;
      }
      if (params.brand && params.brand !== '全部' && (r.brand || '') !== params.brand) {
        return false;
      }
      if (params.customer && r.customer !== params.customer) return false;
      if (kw) {
        return (
          r.title.toLowerCase().includes(kw) ||
          r.customer.toLowerCase().includes(kw) ||
          r.code.toLowerCase().includes(kw) ||
          (r.snCode || '').toLowerCase().includes(kw) ||
          (r.wecomGroupName || '').toLowerCase().includes(kw) ||
          (r.brand || '').toLowerCase().includes(kw)
        );
      }
      return true;
    });
    const page = params.page || 1;
    const pageSize = params.pageSize || Math.max(50, filtered.length || 20);
    return {
      items: filtered,
      metrics: build400Metrics(base),
      meta: { page, pageSize, total: filtered.length },
    };
  };

  if (API_MODE !== 'remote') {
    return { data: filterItems(fallbackRows), source: 'mock' };
  }

  const qs = buildQuery({
    keyword: params.keyword,
    status: params.status,
    ticketSource: params.ticketSource,
    brand: params.brand,
    customer: params.customer,
    page: params.page,
    pageSize: params.pageSize,
  });
  const res = await request<BackendTicketDto[] | Ticket400ListResult>(
    `${SERVICE_TICKET_ENDPOINTS.tickets400}${qs}`,
    { method: 'GET', signal }
  );
  if (Array.isArray(res.data)) {
    const mapped = res.data.map(mapBackendTicketToHubRow);
    return { data: filterItems(mapped), source: 'remote' };
  }
  return { data: res.data, source: 'remote' };
}

export async function create400Ticket(
  payload: Create400TicketPayload
): Promise<ApiCallResult<HubRow>> {
  const customer = payload.customer.trim();
  const title = payload.title.trim();
  if (!customer || !title) {
    throw new Error('请填写客户名称与工单标题');
  }

  const key = payload.idempotencyKey || makeIdempotencyKey('t400');
  return runIdempotent(`create400:${key}`, async () => {
    const today = getTodayStr();
    const code = `GD400-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 200)}`;
    const normalizedBrand = payload.brand
      ? normalizeVendorName(payload.brand) || payload.brand.trim()
      : undefined;

    const localRow: Ticket400Row = {
      id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      code,
      title,
      customer,
      owner: payload.owner || '何志伟',
      status: '启动',
      subGroup: '400工单问题',
      brand: normalizedBrand,
      progress: 20,
      date: today,
      snCode: payload.snCode?.trim() || undefined,
      ticketSource: payload.ticketSource || '400热线',
      severity: payload.priority || '常规',
      extra:
        payload.extra?.trim() ||
        `${payload.priority ? `[${payload.priority}] ` : ''}${payload.category ? `${payload.category} · ` : ''}已受理建单，待工程师排查响应`,
    };

    if (API_MODE !== 'remote') {
      let ruleSet = DEFAULT_SERVICE_TICKET_RULE_SET;
      try {
        const saved = localStorage.getItem(SERVICE_TICKET_RULE_STORAGE_KEY);
        if (saved) ruleSet = normalizeServiceTicketRuleSet(JSON.parse(saved));
      } catch {
        // ignore
      }
      const slaRule =
        ruleSet.slaByPriority.find((r) => r.priority === (payload.priority || '常规')) ||
        ruleSet.slaByPriority[2];
      const nowMs = Date.now();
      localRow.responseDeadlineAt = new Date(nowMs + slaRule.responseMinutes * 60_000).toISOString();
      localRow.resolveDeadlineAt = new Date(nowMs + slaRule.resolveHours * 3_600_000).toISOString();
      localRow.slaStatus = 'NORMAL';
      localRow.slaRemainingMinutes = Math.round(slaRule.resolveHours * 60);
      return { data: localRow, source: 'mock' };
    }

    const backendSource =
      payload.fromSnLookup && payload.snCode?.trim()
        ? 'SN反查'
        : payload.ticketSource === '400热线'
        ? '400热线'
        : '人工建单';
    const res = await request<BackendTicketDto>(SERVICE_TICKET_ENDPOINTS.tickets400, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({
        customerId: payload.customerId,
        customerName: customer,
        vendorBrand: normalizedBrand,
        snCode: payload.snCode?.trim() || '',
        source: backendSource,
        category: payload.category || '',
        mspTicketId: payload.mspTicketId,
        severity: payload.priority || '常规',
        title,
        description: localRow.extra,
        assigneeName: localRow.owner,
      }),
    });
    if (!res.data?.id || (payload.customerId && res.data.customerId !== payload.customerId)) {
      throw new Error('未确认工单归属，请刷新核对');
    }
    return { data: mapBackendTicketToHubRow(res.data), source: 'remote' };
  });
}

/* ============================================================================
 * 2. 企微群故障截图识别预览与建单、群回复、群绑定管理
 * ========================================================================== */

export async function previewWecomScreenshotParse(
  payload: WecomScreenshotPreviewPayload,
  context: {
    bindings?: WecomGroupBinding[];
    assets?: CustomerAssetItem[];
  } = {},
  signal?: AbortSignal
): Promise<ApiCallResult<WecomScreenshotParseDraft>> {
  const buildLocal = (): WecomScreenshotParseDraft => {
    const bindings = context.bindings?.length ? context.bindings : DEFAULT_WECOM_BINDINGS;
    const assets = context.assets?.length ? context.assets : INITIAL_CUSTOMER_ASSETS;
    const combinedText = [payload.fileName || '', payload.rawText || '', payload.groupName || ''].join(' ');

    const snMatchAsset =
      assets.find((a) => combinedText.toLowerCase().includes(a.snCode.toLowerCase())) ||
      assets.find((a) => combinedText.includes(a.customerName.slice(0, 4))) ||
      null;

    const bindingMatch =
      bindings.find(
        (b) =>
          (payload.groupName && b.groupName === payload.groupName) ||
          (snMatchAsset && b.customerName === snMatchAsset.customerName) ||
          combinedText.includes(b.customerName.slice(0, 4))
      ) || bindings[0];

    const matchedAsset =
      snMatchAsset ||
      assets.find((a) => a.customerName === bindingMatch?.customerName) ||
      null;

    const brand =
      matchedAsset?.brand ||
      inferVendorBrandFromText(`${combinedText} ${bindingMatch?.productLine || ''}`);

    const fileBase = (payload.fileName || '')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();

    const inferredIssue =
      payload.rawText?.trim() ||
      (fileBase && fileBase.length >= 4
        ? `${matchedAsset?.productName || brand} 截图告警：${fileBase}`
        : `${matchedAsset?.productName || brand} 业务访问异常告警，待排查策略与日志`);

    const noteParts = [
      matchedAsset ? `${matchedAsset.spec} / SN ${matchedAsset.snCode}` : `${brand} 故障截图`,
      payload.fileName ? `来源图片：${payload.fileName}` : '',
      payload.rawText?.trim() || '',
    ].filter(Boolean);

    return {
      customerName:
        matchedAsset?.customerName || bindingMatch?.customerName || '深圳市思乐数据技术有限公司',
      channelName: bindingMatch?.channelName || '企微群-标准售后通道',
      groupName: payload.groupName || bindingMatch?.groupName || '【客户支持】400 售后保障群',
      brand,
      snCode: matchedAsset?.snCode || '',
      issuePoint: inferredIssue,
      note: noteParts.join(' · '),
      confidence: snMatchAsset ? 96 : 89,
      assistedLabel: 'OCR 辅助识别（可手动核对修正）',
      matchedAsset,
      warranty: matchedAsset ? evaluateAssetWarranty(matchedAsset) : null,
    };
  };

  if (API_MODE !== 'remote') {
    return { data: buildLocal(), source: 'mock' };
  }

  const res = await request<BackendTicketDto>(SERVICE_TICKET_ENDPOINTS.wecomParseScreenshot, {
    method: 'POST',
    signal,
    body: JSON.stringify({
      chatId: payload.chatId || (payload.groupName ? makeStableChatId(payload.groupName) : ''),
      text: payload.rawText || payload.fileName || '',
      ocrText: payload.rawText || '',
      imageBase64: stripDataUrlPrefix(payload.imageDataUrl),
    }),
  });
  const t = res.data;
  if (t?.ocrExtractedJson?.source !== '截图辅助识别') throw new Error('截图未识别');
  const assets = context.assets ?? [];
  const snCode = t.snCode || t.ocrExtractedJson?.snCode || '';
  const matchedAsset = snCode
    ? assets.find((a) => a.snCode.toLowerCase() === snCode.toLowerCase()) || null
    : null;

  return {
    data: {
      customerName: t.customerName || '',
      channelName: t.channelName || '',
      groupName: payload.groupName || '',
      brand: t.vendorBrand || matchedAsset?.brand || inferVendorBrandFromText(t.title || ''),
      snCode,
      issuePoint: t.ocrExtractedJson?.fault || t.title || '',
      note: [t.ocrExtractedJson?.model, t.ocrExtractedJson?.errorCode, snCode && `SN ${snCode}`]
        .filter(Boolean)
        .join(' / '),
      confidence: 0,
      assistedLabel: 'OCR 辅助识别（可手动核对修正）',
      matchedAsset,
      warranty: matchedAsset ? evaluateAssetWarranty(matchedAsset) : null,
    },
    source: 'remote',
  };
}

export async function parseWecomScreenshotAndCreate(
  payload: ParseWecomScreenshotPayload
): Promise<ApiCallResult<ParseWecomScreenshotResult>> {
  const customerName = payload.customerName.trim();
  const issuePoint = payload.issuePoint.trim();
  if (!customerName || !issuePoint) {
    throw new Error('请确认识别客户名称与故障描述');
  }

  const msgId = payload.msgId || payload.idempotencyKey || makeIdempotencyKey('wcmsg');

  return runIdempotent(`wecomCreate:${msgId}`, async () => {
    const existed = API_MODE !== 'remote' && processedWecomMsgMap.get(msgId);
    if (existed) {
      return {
        data: { ticket: existed, deduplicated: true, msgId },
        source: API_MODE === 'remote' ? 'remote' : 'mock',
      };
    }

    const today = getTodayStr();
    const now = getNowMinuteStr();
    const code = `GD400-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 200)}`;
    const resolvedBrand = payload.brand
      ? normalizeVendorName(payload.brand) || payload.brand.trim()
      : inferVendorBrandFromText(`${issuePoint} ${payload.note || ''}`);

    const initialCustomerBubble: WecomReplyItem = {
      id: `wr-in-${Date.now()}`,
      sender: payload.groupName || '客户群成员',
      time: now,
      text: `【故障截图报障】${issuePoint}`,
      side: 'customer',
    };

    const localTicket: HubRow = {
      id: `sm-wc-${Date.now()}`,
      code,
      title: `${customerName.slice(0, 6)} · ${issuePoint}`,
      customer: customerName,
      owner: payload.owner || '何志伟',
      status: '执行',
      subGroup: '400工单问题',
      brand: resolvedBrand,
      snCode: payload.snCode?.trim() || undefined,
      progress: 35,
      date: today,
      ticketSource: '企业微信群截图',
      wecomGroupName: payload.groupName.trim() || '客户企微保障群',
      wecomChannelName: payload.channelName.trim() || '企微群-标准售后通道',
      wecomIssuePoint: issuePoint,
      wecomScreenshotNote: payload.note?.trim() || undefined,
      wecomImageDataUrl: payload.imageDataUrl,
      wecomReplies: [initialCustomerBubble],
      extra: `企微群「${payload.groupName.trim() || '客户群'}」截图建单 · ${payload.channelName.trim() || '标准通道'}`,
    };

    if (API_MODE !== 'remote') {
      processedWecomMsgMap.set(msgId, localTicket);
      return {
        data: { ticket: localTicket, deduplicated: false, msgId },
        source: 'mock',
      };
    }

    if (!payload.chatId || !payload.imageDataUrl) throw new Error('请先选择企微群并上传截图');
    const chatId = payload.chatId;
    const res = await request<BackendTicketDto>(SERVICE_TICKET_ENDPOINTS.tickets400, {
      method: 'POST',
      headers: { 'Idempotency-Key': msgId },
      body: JSON.stringify({
        source: '企微群截图',
        customerId: payload.customerId,
        customerName,
        channelName: payload.channelName,
        vendorBrand: resolvedBrand,
        snCode: payload.snCode?.trim() || '',
        title: localTicket.title,
        description: payload.note?.trim() || issuePoint,
        assigneeName: localTicket.owner,
        chatId,
        msgId,
        text: issuePoint,
        ocrText: payload.note?.trim() || issuePoint,
        imageBase64: stripDataUrlPrefix(payload.imageDataUrl),
      }),
    });

    const mapped = {
      ...mapBackendTicketToHubRow(res.data),
      wecomGroupName: res.data.wecomChatId ? payload.groupName.trim() : undefined,
      wecomImageDataUrl: payload.imageDataUrl,
    };

    return {
      data: { ticket: mapped, deduplicated: false, msgId },
      source: 'remote',
    };
  });
}

export async function replyTicketToWecom(
  ticketId: string,
  payload: ReplyTicketToWecomPayload
): Promise<ApiCallResult<WecomReplyItem>> {
  const text = payload.text.trim();
  if (!text) {
    throw new Error('请输入回复内容');
  }

  const key = payload.idempotencyKey || makeIdempotencyKey('wcreply');
  return runIdempotent(`reply:${ticketId}:${key}`, async () => {
    const sender = payload.sender || '何志伟';
    const localReply: WecomReplyItem = {
      id: `wr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      sender,
      time: getNowMinuteStr(),
      text,
      side: 'oa',
    };

    if (API_MODE !== 'remote') {
      return { data: localReply, source: 'mock' };
    }

    const res = await request<BackendReplyDto>(
      SERVICE_TICKET_ENDPOINTS.ticketWecomReply(ticketId),
      {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ text, replyId: payload.replyId }),
      }
    );
    if (!res.data?.id || !['已回推', '已入队', '待投递'].includes(res.data.pushStatus || '')) throw new Error('未确认回复状态');
    return { data: mapBackendReply(res.data, sender, text), source: 'remote' };
  });
}

export async function listWecomBindings(
  params: ListWecomBindingsParams = {},
  fallbackBindings: WecomBindingItem[] = DEFAULT_WECOM_BINDINGS,
  signal?: AbortSignal
): Promise<ApiCallResult<WecomBindingItem[]>> {
  const filterItems = (items: WecomBindingItem[]): WecomBindingItem[] => {
    const kw = (params.keyword || '').trim().toLowerCase();
    return items.filter((b) => {
      if (params.customerName && b.customerName !== params.customerName) return false;
      if (params.autoCreateOnly && !b.autoCreate) return false;
      if (kw) {
        return (
          b.groupName.toLowerCase().includes(kw) ||
          b.customerName.toLowerCase().includes(kw) ||
          b.productLine.toLowerCase().includes(kw) ||
          b.channelName.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  };

  if (API_MODE !== 'remote') {
    return { data: filterItems(fallbackBindings), source: 'mock' };
  }

  const qs = buildQuery({
    keyword: params.keyword,
    customerName: params.customerName,
  });
  const res = await request<BackendBindingDto[]>(
    `${SERVICE_TICKET_ENDPOINTS.wecomBindings}${qs}`,
    { method: 'GET', signal }
  );
  return { data: filterItems(res.data.map(mapBackendBinding)), source: 'remote' };
}

export async function upsertWecomBinding(
  payload: UpsertWecomBindingPayload
): Promise<ApiCallResult<WecomBindingItem>> {
  const groupName = payload.groupName.trim();
  const customerName = payload.customerName.trim();
  if (!groupName || !customerName) {
    throw new Error('请填写企微群名称并选择归属客户');
  }

  const localBinding: WecomBindingItem = {
    id: payload.id || `wb-${Date.now()}`,
    chatId: payload.chatId,
    groupName,
    channelName: payload.channelName.trim() || `企微群-${payload.productLine.trim() || '售后通道'}`,
    customerName,
    productLine: payload.productLine.trim() || '深信服安全产品',
    autoCreate: payload.autoCreate,
    defaultAssigneeId: payload.defaultAssigneeId?.trim() || '',
    defaultAssigneeName: payload.defaultAssigneeName?.trim() || '',
  };

  if (API_MODE !== 'remote') {
    return { data: localBinding, source: 'mock' };
  }

  const chatId = makeStableChatId(groupName, payload.chatId, payload.id);
  const res = await request<BackendBindingDto>(SERVICE_TICKET_ENDPOINTS.wecomBindings, {
    method: 'POST',
    body: JSON.stringify({
      chatId,
      groupName,
      customerId: payload.customerId,
      customerName,
      channelName: payload.channelName.trim(),
      defaultAssigneeId: payload.defaultAssigneeId?.trim() || '',
      active: payload.autoCreate,
    }),
  });
  const mapped = mapBackendBinding(res.data);
  if (!mapped.defaultAssigneeName && payload.defaultAssigneeName) {
    mapped.defaultAssigneeName = payload.defaultAssigneeName;
  }
  return { data: mapped, source: 'remote' };
}

/* ============================================================================
 * 3. 客户定期巡检：查询、创建与阶段推进
 * ========================================================================== */

export function mergeLocalInspections(baseRows: HubRow[]): HubRow[] {
  const persisted = readLocalInspections();
  const seen = new Set<string>();
  const merged: HubRow[] = [];

  for (const row of [...persisted, ...baseRows]) {
    if (row.subGroup !== '客户巡检') continue;
    const key = row.id || row.code;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(row);
  }
  return merged;
}

export async function listInspections(
  params: ListInspectionsParams = {},
  fallbackRows: HubRow[] = INITIAL_HUB_DATA.serviceManage || [],
  signal?: AbortSignal
): Promise<ApiCallResult<InspectionListResult>> {
  const filterItems = (sourceRows: HubRow[]): InspectionListResult => {
    const kw = (params.keyword || '').trim().toLowerCase();
    const filtered = sourceRows.filter((r) => {
      if (params.status && params.status !== '全部') {
        if (params.status === '进行中' && r.status === '完成') return false;
        if (params.status !== '进行中' && r.status !== params.status) return false;
      }
      if (params.brand && params.brand !== '全部' && (r.brand || '') !== params.brand) {
        return false;
      }
      if (params.customer && r.customer !== params.customer) return false;
      if (kw) {
        return (
          r.title.toLowerCase().includes(kw) ||
          r.customer.toLowerCase().includes(kw) ||
          r.code.toLowerCase().includes(kw) ||
          (r.snCode || '').toLowerCase().includes(kw) ||
          (r.brand || '').toLowerCase().includes(kw)
        );
      }
      return true;
    });
    const page = params.page || 1;
    const pageSize = params.pageSize || Math.max(50, filtered.length || 20);
    return {
      items: filtered,
      metrics: buildInspectionMetrics(sourceRows),
      meta: { page, pageSize, total: filtered.length },
    };
  };

  if (API_MODE !== 'remote') {
    return { data: filterItems(mergeLocalInspections(fallbackRows)), source: 'mock' };
  }

  const qs = buildQuery({
    keyword: params.keyword,
    status: params.status,
    customer: params.customer,
  });
  const res = await request<BackendInspectionDto[] | InspectionListResult>(
    `${SERVICE_TICKET_ENDPOINTS.inspections}${qs}`,
    { method: 'GET', signal }
  );
  if (Array.isArray(res.data)) {
    return { data: filterItems(res.data.map(mapBackendInspectionToHubRow)), source: 'remote' };
  }
  return { data: res.data, source: 'remote' };
}

export async function createInspection(
  payload: CreateInspectionPayload
): Promise<ApiCallResult<HubRow>> {
  const customer = payload.customer.trim();
  const title = payload.title.trim();
  if (!customer || !title) {
    throw new Error('请填写客户名称与巡检主题');
  }

  const key = payload.idempotencyKey || makeIdempotencyKey('insp');
  return runIdempotent(`createInspection:${key}`, async () => {
    const dateStr = payload.inspectDate || getTodayStr();
    const code = `XJ-${dateStr.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 800 + 100)}`;
    const normalizedBrand = payload.brand
      ? normalizeVendorName(payload.brand) || payload.brand.trim()
      : '深信服';
    const scoreText =
      payload.healthScore !== undefined ? `健康度 ${payload.healthScore} 分` : '待输出巡检报告';
    const extraParts = [payload.inspectMode, scoreText, payload.summary?.trim() || ''].filter(
      Boolean
    );

    const localRow: HubRow = {
      id: `insp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      code,
      title,
      customer,
      owner: payload.owner || '何志伟',
      status: '启动',
      subGroup: '客户巡检',
      brand: normalizedBrand,
      snCode: payload.snCode?.trim() || undefined,
      ticketSource: '主动巡检',
      progress: 25,
      date: dateStr,
      extra: extraParts.join(' · '),
    };

    if (API_MODE !== 'remote') {
      const existing = readLocalInspections();
      writeLocalInspections([localRow, ...existing]);
      return { data: localRow, source: 'mock' };
    }

    const res = await request<BackendInspectionDto>(SERVICE_TICKET_ENDPOINTS.inspections, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({
        customerId: payload.customerId,
        customerName: customer,
        title,
        scheduledDate: dateStr,
        snCode: payload.snCode?.trim() || '',
        brand: normalizedBrand,
        engineerName: localRow.owner,
        status: '待巡检',
        report: localRow.extra,
      }),
    });
    return {
      data: mapBackendInspectionToHubRow(res.data),
      source: 'remote',
    };
  });
}

export async function advanceLocalOrRemoteTicketStage(
  ticketId: string,
  nextStatus: string,
  nextProgress: number,
  isInspection = false,
  rowContext?: Partial<HubRow>
): Promise<ApiCallResult<{ id: string; status: string; progress: number }>> {
  const updatePersistedInspection = () => {
    if (!isInspection) return;
    const list = readLocalInspections();
    if (!list.some((item) => item.id === ticketId)) return;
    const updated = list.map((item) =>
      item.id === ticketId
        ? {
            ...item,
            status: nextStatus,
            progress: nextProgress,
            extra:
              nextStatus === '完成' && !(item.extra || '').includes('健康度')
                ? `${item.extra ? `${item.extra} · ` : ''}健康度 95 分 · 已归档巡检报告`
                : item.extra,
          }
        : item
    );
    writeLocalInspections(updated);
  };

  if (API_MODE !== 'remote') {
    updatePersistedInspection();
    return {
      data: { id: ticketId, status: nextStatus, progress: nextProgress },
      source: 'mock',
    };
  }

  const endpoint = isInspection ? SERVICE_TICKET_ENDPOINTS.inspectionById(ticketId)
    : SERVICE_TICKET_ENDPOINTS.ticket400ById(ticketId);
  const status = isInspection ? mapInspectionStatusToBackend(nextStatus) : mapTicketStatusToBackend(nextStatus);
  if (isInspection) {
    const current = await request<BackendInspectionDto>(endpoint);
    if (current.data.status !== mapInspectionStatusToBackend(rowContext?.status || '')) {
      throw new Error('巡检阶段已变化，请刷新');
    }
  }
  const { data } = await request<BackendInspectionDto | BackendTicketDto>(endpoint, {
    method: 'PUT', body: JSON.stringify({ status }),
  });
  if (data?.id !== ticketId || data.status !== status) throw new Error('未确认最新阶段');
  const mapped = isInspection ? mapInspectionStatusFromBackend(data.status) : mapTicketStatusFromBackend(data.status);
  return { data: { id: ticketId, ...mapped }, source: 'remote' };
}

/* ============================================================================
 * 4. 外部 MSP 平台托管技服工单：同步查询与派单
 * ========================================================================== */

export async function listMspTickets(
  params: ListMspTicketsParams = {},
  fallbackTickets: MspSyncedTicket[] = INITIAL_MSP_TICKETS,
  signal?: AbortSignal
): Promise<ApiCallResult<MspTicketListResult>> {
  const filterItems = (items: MspSyncedTicket[]): MspTicketListResult => {
    const kw = (params.keyword || '').trim().toLowerCase();
    const filtered = items.filter((t) => {
      if (params.status && params.status !== '全部' && t.status !== params.status) return false;
      if (params.severity && params.severity !== '全部' && t.severity !== params.severity)
        return false;
      if (params.category && params.category !== '全部' && t.category !== params.category)
        return false;
      if (params.customerName && t.customerName !== params.customerName) return false;
      if (kw) {
        return (
          t.title.toLowerCase().includes(kw) ||
          t.customerName.toLowerCase().includes(kw) ||
          t.mspTicketNo.toLowerCase().includes(kw) ||
          t.customerCode.toLowerCase().includes(kw) ||
          t.engineer.toLowerCase().includes(kw)
        );
      }
      return true;
    });
    const page = params.page || 1;
    const pageSize = params.pageSize || Math.max(50, filtered.length || 20);
    return {
      items: filtered,
      metrics: buildMspMetrics(items),
      meta: { page, pageSize, total: filtered.length },
    };
  };

  if (API_MODE !== 'remote') {
    return { data: filterItems(fallbackTickets), source: 'mock' };
  }

  const qs = buildQuery({
    keyword: params.keyword,
    status: params.status,
    customerName: params.customerName,
  });
  const res = await request<BackendMspTicketDto[] | MspTicketListResult>(
    `${SERVICE_TICKET_ENDPOINTS.mspTickets}${qs}`,
    { method: 'GET', signal }
  );
  if (Array.isArray(res.data)) {
    return { data: filterItems(res.data.map(mapBackendMspTicket)), source: 'remote' };
  }
  return { data: res.data, source: 'remote' };
}

export async function retryMspTicket(id: string): Promise<MspSyncedTicket> {
  const res = await request<BackendMspTicketDto>(
    SERVICE_TICKET_ENDPOINTS.mspTickets + '/' + encodeURIComponent(id) + '/retry',
    { method: 'POST' }
  );
  if (!res.data || res.data.id !== id) throw new Error('未确认派发结果，请刷新核对');
  return mapBackendMspTicket(res.data);
}

export async function dispatchMspTicket(
  payload: DispatchMspTicketPayload
): Promise<ApiCallResult<MspSyncedTicket>> {
  const customerName = payload.customerName.trim();
  const title = payload.title.trim();
  if (!customerName || !title) {
    throw new Error('请选择托管客户并填写工单标题');
  }

  const key = payload.idempotencyKey || makeIdempotencyKey('msp');
  return runIdempotent(`dispatchMsp:${key}`, async () => {
    const now = getNowMinuteStr();
    const mspTicketNo = `MSP-${now.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 8000 + 1000)}`;
    const localTicket: MspSyncedTicket = {
      id: `msp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      mspTicketNo,
      customerName,
      customerCode: payload.customerCode || 'KH-2026-002082',
      title,
      category: payload.category,
      severity: payload.severity,
      status: '处理中',
      engineer: payload.engineer || '何志伟',
      workHours: 0.5,
      createdAt: now,
    };

    if (API_MODE !== 'remote') {
      return { data: localTicket, source: 'mock' };
    }

    const res = await request<BackendMspTicketDto>(SERVICE_TICKET_ENDPOINTS.mspDispatch, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({
        customerId: payload.customerId,
        customerName,
        title,
        eventType: payload.category,
        severity: payload.severity,
        engineerName: payload.engineer?.trim() || undefined,
        direction: 'outbound',
      }),
    });
    if (!res.data?.id || (payload.customerId && res.data.customerId !== payload.customerId)) {
      throw new Error('未确认 MSP 工单归属，请刷新核对');
    }
    return { data: mapBackendMspTicket(res.data), source: 'remote' };
  });
}

/* ============================================================================
 * 5. SN 码维保反查与过保续费线索推送
 * ========================================================================== */

interface BackendAssetLookupDto {
  id: string;
  customerId?: string;
  customerName: string;
  contractNo?: string;
  vendorBrand?: string;
  productModel?: string;
  snCode: string;
  gatewayId?: string;
  quantity?: number;
  serviceStart?: string;
  serviceEnd?: string;
  remark?: string;
  remainingDays?: number;
  warrantyStatus?: 'active' | 'expiring90' | 'expired' | string;
  inWarranty?: boolean;
}

function mapBackendAssetLookup(dto: BackendAssetLookupDto, query: string): SnWarrantyLookupResult {
  const status: CustomerAssetItem['status'] =
    dto.warrantyStatus === 'expired'
      ? '已过保'
      : dto.warrantyStatus === 'expiring90'
      ? '即将过保'
      : '在使用';
  const asset: CustomerAssetItem = {
    id: dto.id,
    customerName: dto.customerName,
    brand: normalizeVendorName(dto.vendorBrand || '') || dto.vendorBrand || '深信服',
    productName: dto.productModel || '网络设备',
    spec: dto.remark || dto.productModel || '-',
    snCode: dto.snCode,
    gatewayId: dto.gatewayId || '',
    qty: Number(dto.quantity) > 0 ? Number(dto.quantity) : 1,
    serviceStart: dto.serviceStart || '',
    serviceEnd: dto.serviceEnd || '',
    contractCode: dto.contractNo || '-',
    status,
  };
  return {
    query,
    asset,
    candidates: [asset],
    warranty: evaluateAssetWarranty(asset),
  };
}

export async function lookupSnWarranty(
  snQuery: string,
  fallbackAssets: CustomerAssetItem[] = INITIAL_CUSTOMER_ASSETS,
  signal?: AbortSignal
): Promise<ApiCallResult<SnWarrantyLookupResult>> {
  const local = matchAssetBySnLocal(snQuery, API_MODE === 'remote' ? [] : fallbackAssets);
  const q = snQuery.trim();

  if (API_MODE !== 'remote' || !q) {
    return { data: local, source: 'mock' };
  }

  const qs = buildQuery({ q });
  const res = await request<SnWarrantyLookupResult | BackendAssetLookupDto>(
    `${SERVICE_TICKET_ENDPOINTS.snLookup}${qs}`,
    { method: 'GET', signal }
  );
  if (res.data && 'snCode' in res.data && !('asset' in res.data)) {
    return { data: mapBackendAssetLookup(res.data, q), source: 'remote' };
  }
  return { data: res.data as SnWarrantyLookupResult, source: 'remote' };
}

export async function pushWarrantyRenewalLead(
  payload: PushRenewalLeadPayload
): Promise<ApiCallResult<RenewalLeadPushResult>> {
  const snCode = payload.snCode.trim();
  if (!payload.customerName.trim() || !snCode) {
    throw new Error('缺少客户或设备 SN 信息');
  }

  const key = `renewal:${snCode.toUpperCase()}`;
  return runIdempotent(key, async () => {
    const alreadyPushed = isSnRenewalPushed(snCode);
    const today = getTodayStr();
    const localResult: RenewalLeadPushResult = {
      leadCode: `XS-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 200)}`,
      customerName: payload.customerName,
      snCode,
      serviceEnd: payload.serviceEnd,
      pushedAt: getNowMinuteStr(),
      alreadyPushed,
    };

    if (API_MODE !== 'remote') {
      markRenewalSnPushed(snCode);
      return { data: localResult, source: 'mock' };
    }

    const res = await request<RenewalLeadPushResult | { code?: string; leadNo?: string }>(
      SERVICE_TICKET_ENDPOINTS.renewalLeads,
      {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({
          title: `${payload.customerName} ${payload.brand} 维保续费提醒`,
          customerName: payload.customerName,
          customer: payload.customerName,
          source: '售后过保续费提醒',
          vendorBrand: payload.brand,
          note: `设备 ${payload.brand} ${payload.productName}（SN: ${snCode}）维保已于 ${payload.serviceEnd} 到期${payload.ticketRef ? `，关联工单 ${payload.ticketRef}` : ''}`,
        }),
      }
    );
    const leadCode =
      'leadNo' in res.data && res.data.leadNo
        ? res.data.leadNo
        : 'leadCode' in res.data && res.data.leadCode
        ? res.data.leadCode
        : 'code' in res.data && res.data.code
        ? res.data.code
        : '';
    if (!leadCode) throw new Error('未确认线索编号，请刷新核对');
    return { data: { ...localResult, leadCode }, source: 'remote' };
  });
}

export interface CustomerServiceHistory {
  customerId: string;
  tickets: (HubRow & { workHours?: number })[];
  msp: MspSyncedTicket[];
  ticketHours: number;
}

export async function getCustomerServiceHistory(
  customerId: string, includeMsp: boolean, signal: AbortSignal
): Promise<CustomerServiceHistory> {
  if (!customerId.trim()) throw new Error('请选择客户');
  const query = buildQuery({ customerId });
  async function scopedRows<T extends { customerId?: string }>(path: string): Promise<T[]> {
    const { data } = await request<T[]>(path + query, { signal });
    if (!Array.isArray(data) || data.some(row => row.customerId !== customerId)) {
      throw new Error('客户信息不一致');
    }
    return data;
  }
  const [tickets, inspections, msp] = await Promise.all([
    scopedRows<BackendTicketDto>(SERVICE_TICKET_ENDPOINTS.tickets400),
    scopedRows<BackendInspectionDto>(SERVICE_TICKET_ENDPOINTS.inspections),
    includeMsp ? scopedRows<BackendMspTicketDto>(SERVICE_TICKET_ENDPOINTS.mspTickets) : [],
  ]);
  return {
    customerId,
    tickets: [...tickets.map(t => ({ ...mapBackendTicketToHubRow(t), workHours: t.workHours })), ...inspections.map(mapBackendInspectionToHubRow)]
      .sort((left, right) => right.date.localeCompare(left.date)),
    msp: msp.map(mapBackendMspTicket),
    ticketHours: tickets.reduce((sum, ticket) => sum + Number(ticket.workHours ?? 0), 0),
  };
}

/* ============================================================================
 * 6. N08 · MSP 托管服务包权益额度账本（mock | remote 双模）
 * ========================================================================== */

export type EntitlementItemType =
  | 'inspection_visits'
  | 'onsite_mandays'
  | 'support_hours'
  | 'endpoint_seats';

export type EntitlementStatus = 'active' | 'low_balance' | 'exhausted' | 'expired';

export type EntitlementUsageSourceType =
  | 'inspection'
  | 'ticket_400'
  | 'msp_ticket'
  | 'manual_adjust';

export interface EntitlementUsage {
  id: string;
  entitlementId: string;
  sourceType: EntitlementUsageSourceType;
  sourceBizId: string;
  deductQty: number;
  operatorId?: string;
  operatorName: string;
  remark: string;
  createdAt: string;
}

export interface ServiceEntitlement {
  id: string;
  customerId: string;
  customerName: string;
  contractId?: string;
  contractNo: string;
  packageName: string;
  itemType: EntitlementItemType;
  unitLabel: string;
  totalQuota: number;
  usedQuota: number;
  serviceStart: string;
  serviceEnd: string;
  upsellLeadId: string;
  upsellLeadNo?: string;
  ownerId?: string;
  status: EntitlementStatus;
  usages: EntitlementUsage[];
}

export interface ListEntitlementsParams {
  customerId?: string;
  status?: EntitlementStatus | 'all';
}

export interface CreateEntitlementPayload {
  customerId: string;
  customerName: string;
  contractNo?: string;
  packageName: string;
  itemType: EntitlementItemType;
  unitLabel: string;
  totalQuota: number;
  serviceStart: string;
  serviceEnd: string;
}

export interface ConsumeEntitlementPayload {
  sourceType: EntitlementUsageSourceType;
  sourceBizId: string;
  deductQty: number;
  remark?: string;
  operatorName?: string;
}

export interface ConvertEntitlementUpsellResult {
  leadId: string;
  leadNo: string;
}

const LOCAL_ENTITLEMENTS_KEY = 'zhonganoa_n08_entitlements_v2';

const DEFAULT_MOCK_ENTITLEMENTS: ServiceEntitlement[] = [
  {
    id: 'ent-hq-05',
    customerId: 'cus-01',
    customerName: '深圳华强智造集团有限公司',
    contractNo: 'XSHT-202612-0194',
    packageName: '2026 年度园区核心网重保与季度巡检包',
    itemType: 'inspection_visits',
    unitLabel: '次',
    totalQuota: 6,
    usedQuota: 5,
    serviceStart: '2026-01-01',
    serviceEnd: '2026-12-31',
    upsellLeadId: '',
    status: 'low_balance',
    usages: [
      {
        id: 'eu-501',
        entitlementId: 'ent-hq-05',
        sourceType: 'inspection',
        sourceBizId: 'XJ-202604-008',
        deductQty: 2,
        operatorName: '赵建国',
        remark: '总部核心双活交换机与边界防火墙季度巡检',
        createdAt: '2026-04-16 14:30',
      },
      {
        id: 'eu-502',
        entitlementId: 'ent-hq-05',
        sourceType: 'msp_ticket',
        sourceBizId: 'MSP-202612-8745',
        deductQty: 3,
        operatorName: '赵建国',
        remark: '年终产线重保值守与态势感知联调巡查',
        createdAt: '2026-12-22 18:10',
      },
    ],
  },
  {
    id: 'ent-sile-01',
    customerId: 'cus-03',
    customerName: '深圳市思乐数据技术有限公司',
    contractNo: 'XSHT-2026-0082',
    packageName: '2026 年度核心网 7×24 安全托管与巡检包',
    itemType: 'inspection_visits',
    unitLabel: '次',
    totalQuota: 4,
    usedQuota: 4,
    serviceStart: '2026-01-01',
    serviceEnd: '2026-12-31',
    upsellLeadId: '',
    status: 'exhausted',
    usages: [
      {
        id: 'eu-101',
        entitlementId: 'ent-sile-01',
        sourceType: 'inspection',
        sourceBizId: 'XJ-202603-011',
        deductQty: 1,
        operatorName: '何志伟',
        remark: 'Q1 边界防火墙与核心交换巡检',
        createdAt: '2026-03-18 15:20',
      },
      {
        id: 'eu-102',
        entitlementId: 'ent-sile-01',
        sourceType: 'inspection',
        sourceBizId: 'XJ-202606-024',
        deductQty: 1,
        operatorName: '何志伟',
        remark: 'Q2 等保复测前安全加固巡检',
        createdAt: '2026-06-21 16:40',
      },
      {
        id: 'eu-103',
        entitlementId: 'ent-sile-01',
        sourceType: 'inspection',
        sourceBizId: 'XJ-202609-037',
        deductQty: 1,
        operatorName: '林俊杰',
        remark: 'Q3 节前重保巡检',
        createdAt: '2026-09-25 14:10',
      },
      {
        id: 'eu-104',
        entitlementId: 'ent-sile-01',
        sourceType: 'inspection',
        sourceBizId: 'XJ-202612-009',
        deductQty: 1,
        operatorName: '何志伟',
        remark: 'Q4 年终安全基线复核巡检',
        createdAt: '2026-12-12 17:05',
      },
    ],
  },
  {
    id: 'ent-mindray-02',
    customerId: 'cus-02',
    customerName: '深圳迈瑞生物医疗电子股份有限公司',
    contractNo: 'XSHT-2026-0105',
    packageName: '零信任网关应急驻场服务包',
    itemType: 'onsite_mandays',
    unitLabel: '人天',
    totalQuota: 10,
    usedQuota: 9,
    serviceStart: '2026-02-01',
    serviceEnd: '2027-01-31',
    upsellLeadId: '',
    status: 'low_balance',
    usages: [
      {
        id: 'eu-201',
        entitlementId: 'ent-mindray-02',
        sourceType: 'ticket_400',
        sourceBizId: 'GD400-202608-219',
        deductQty: 5,
        operatorName: '何志伟',
        remark: '海外分支零信任集群扩容调优驻场',
        createdAt: '2026-08-14 18:00',
      },
      {
        id: 'eu-202',
        entitlementId: 'ent-mindray-02',
        sourceType: 'msp_ticket',
        sourceBizId: 'MSP-202611-4091',
        deductQty: 4,
        operatorName: '陈志强',
        remark: 'aTrust 双活切换应急保障',
        createdAt: '2026-11-19 19:30',
      },
    ],
  },
  {
    id: 'ent-byd-03',
    customerId: 'cus-05',
    customerName: '比亚迪精密制造有限公司',
    contractNo: 'XSHT-2026-0148',
    packageName: '研发终端防泄密年度技术支持包',
    itemType: 'support_hours',
    unitLabel: '小时',
    totalQuota: 80,
    usedQuota: 36,
    serviceStart: '2026-03-01',
    serviceEnd: '2027-02-28',
    upsellLeadId: '',
    status: 'active',
    usages: [
      {
        id: 'eu-301',
        entitlementId: 'ent-byd-03',
        sourceType: 'ticket_400',
        sourceBizId: 'GD400-202610-312',
        deductQty: 16,
        operatorName: '林俊杰',
        remark: 'CAD 2026 插件加密策略白名单适配',
        createdAt: '2026-10-20 11:45',
      },
      {
        id: 'eu-302',
        entitlementId: 'ent-byd-03',
        sourceType: 'msp_ticket',
        sourceBizId: 'MSP-202612-1182',
        deductQty: 20,
        operatorName: '何志伟',
        remark: '终端策略巡检与日志审计优化',
        createdAt: '2026-12-03 16:20',
      },
    ],
  },
  {
    id: 'ent-gf-04',
    customerId: 'cus-07',
    customerName: '广发证券股份有限公司',
    contractNo: 'XSHT-2026-0163',
    packageName: '金融终端托管席位与重保包',
    itemType: 'endpoint_seats',
    unitLabel: '终端',
    totalQuota: 500,
    usedQuota: 465,
    serviceStart: '2026-01-15',
    serviceEnd: '2027-01-14',
    upsellLeadId: '',
    status: 'low_balance',
    usages: [
      {
        id: 'eu-401',
        entitlementId: 'ent-gf-04',
        sourceType: 'manual_adjust',
        sourceBizId: 'INIT-2026-01',
        deductQty: 465,
        operatorName: '项目交付组',
        remark: '首批投研与分支机构终端纳管激活',
        createdAt: '2026-02-08 10:00',
      },
    ],
  },
];

function computeEntitlementStatus(total: number, used: number, serviceEnd: string): EntitlementStatus {
  const today = getTodayStr();
  if (serviceEnd && serviceEnd < today) return 'expired';
  const remain = total - used;
  if (remain <= 0) return 'exhausted';
  if (total > 0 && remain / total <= 0.15) return 'low_balance';
  return 'active';
}

function normalizeEntitlement(raw: Partial<ServiceEntitlement>): ServiceEntitlement {
  const totalQuota = Number(raw.totalQuota || 0);
  const usedQuota = Number(raw.usedQuota || 0);
  const serviceEnd = raw.serviceEnd || '';
  return {
    id: raw.id || `ent-${Date.now()}`,
    customerId: raw.customerId || '',
    customerName: raw.customerName || '-',
    contractId: raw.contractId || '',
    contractNo: raw.contractNo || '-',
    packageName: raw.packageName || '年度托管服务包',
    itemType: raw.itemType || 'inspection_visits',
    unitLabel: raw.unitLabel || '次',
    totalQuota,
    usedQuota,
    serviceStart: raw.serviceStart || '',
    serviceEnd,
    upsellLeadId: raw.upsellLeadId || '',
    upsellLeadNo: raw.upsellLeadNo || '',
    ownerId: raw.ownerId || '',
    status: raw.status || computeEntitlementStatus(totalQuota, usedQuota, serviceEnd),
    usages: Array.isArray(raw.usages) ? raw.usages : [],
  };
}

function readLocalEntitlements(): ServiceEntitlement[] {
  try {
    const raw = localStorage.getItem(LOCAL_ENTITLEMENTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((i) => normalizeEntitlement(i));
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MOCK_ENTITLEMENTS.map((e) => ({ ...e, usages: e.usages.map((u) => ({ ...u })) }));
}

function writeLocalEntitlements(list: ServiceEntitlement[]): void {
  try {
    localStorage.setItem(LOCAL_ENTITLEMENTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export async function listServiceEntitlements(
  params: ListEntitlementsParams = {},
  signal?: AbortSignal
): Promise<ServiceEntitlement[]> {
  const filterItems = (items: ServiceEntitlement[]) =>
    items.filter((e) => {
      if (params.customerId && e.customerId !== params.customerId) return false;
      if (params.status && params.status !== 'all' && e.status !== params.status) return false;
      return true;
    });

  if (API_MODE !== 'remote') {
    return filterItems(readLocalEntitlements());
  }

  const qs = buildQuery({
    customerId: params.customerId,
    status: params.status === 'all' ? undefined : params.status,
  });
  const res = await request<Partial<ServiceEntitlement>[]>(
    `${SERVICE_TICKET_ENDPOINTS.entitlements}${qs}`,
    { method: 'GET', signal }
  );
  return filterItems((Array.isArray(res.data) ? res.data : []).map(normalizeEntitlement));
}

export async function createServiceEntitlement(
  payload: CreateEntitlementPayload
): Promise<ServiceEntitlement> {
  const packageName = payload.packageName.trim();
  const totalQuota = Number(payload.totalQuota);
  if (!payload.customerName.trim() || !packageName || !Number.isFinite(totalQuota) || totalQuota <= 0) {
    throw new Error('请填写客户、服务包名称与大于 0 的总额度');
  }

  if (API_MODE !== 'remote') {
    const list = readLocalEntitlements();
    const created = normalizeEntitlement({
      id: `ent-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      customerId: payload.customerId || `cust-${Date.now()}`,
      customerName: payload.customerName.trim(),
      contractNo: payload.contractNo?.trim() || '-',
      packageName,
      itemType: payload.itemType,
      unitLabel: payload.unitLabel,
      totalQuota,
      usedQuota: 0,
      serviceStart: payload.serviceStart || getTodayStr(),
      serviceEnd: payload.serviceEnd || '2027-12-31',
      upsellLeadId: '',
      usages: [],
    });
    writeLocalEntitlements([created, ...list]);
    return created;
  }

  const res = await request<Partial<ServiceEntitlement>>(SERVICE_TICKET_ENDPOINTS.entitlements, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return normalizeEntitlement(res.data);
}

export async function consumeServiceEntitlement(
  entitlementId: string,
  payload: ConsumeEntitlementPayload
): Promise<ServiceEntitlement> {
  const qty = Number(payload.deductQty);
  if (!entitlementId.trim() || !payload.sourceBizId.trim() || !Number.isFinite(qty) || qty <= 0) {
    throw new Error('请填写关联单号与大于 0 的扣减数量');
  }

  if (API_MODE !== 'remote') {
    const list = readLocalEntitlements();
    const target = list.find((e) => e.id === entitlementId);
    if (!target) throw new Error('未找到对应的服务包记录');
    const dup = target.usages.some(
      (u) => u.sourceType === payload.sourceType && u.sourceBizId === payload.sourceBizId.trim()
    );
    if (dup) return target;
    const nextUsed = Number((target.usedQuota + qty).toFixed(2));
    const usage: EntitlementUsage = {
      id: `eu-${Date.now()}`,
      entitlementId,
      sourceType: payload.sourceType,
      sourceBizId: payload.sourceBizId.trim(),
      deductQty: qty,
      operatorName: payload.operatorName || '值班工程师',
      remark: payload.remark?.trim() || '工单服务核销',
      createdAt: getNowMinuteStr(),
    };
    const updatedItem: ServiceEntitlement = {
      ...target,
      usedQuota: nextUsed,
      status: computeEntitlementStatus(target.totalQuota, nextUsed, target.serviceEnd),
      usages: [usage, ...target.usages],
    };
    writeLocalEntitlements(list.map((e) => (e.id === entitlementId ? updatedItem : e)));
    return updatedItem;
  }

  const res = await request<Partial<ServiceEntitlement>>(
    SERVICE_TICKET_ENDPOINTS.entitlementConsume(entitlementId),
    {
      method: 'POST',
      body: JSON.stringify({
        sourceType: payload.sourceType,
        sourceBizId: payload.sourceBizId.trim(),
        deductQty: qty,
        remark: payload.remark?.trim() || '',
      }),
    }
  );
  return normalizeEntitlement(res.data);
}

export async function convertEntitlementToUpsell(
  entitlementId: string
): Promise<ConvertEntitlementUpsellResult> {
  if (API_MODE !== 'remote') {
    const list = readLocalEntitlements();
    const target = list.find((e) => e.id === entitlementId);
    if (!target) throw new Error('未找到对应的服务包记录');
    if (target.upsellLeadId) {
      return { leadId: target.upsellLeadId, leadNo: target.upsellLeadNo || target.upsellLeadId };
    }
    const today = getTodayStr();
    const leadNo = `XS-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 200)}`;
    const leadId = `lead-upsell-${Date.now()}`;
    writeLocalEntitlements(
      list.map((e) =>
        e.id === entitlementId ? { ...e, upsellLeadId: leadId, upsellLeadNo: leadNo } : e
      )
    );
    return { leadId, leadNo };
  }

  const res = await request<ConvertEntitlementUpsellResult>(
    SERVICE_TICKET_ENDPOINTS.entitlementConvertUpsell(entitlementId),
    { method: 'POST' }
  );
  return res.data;
}

/* ============================================================================
 * 7. N09 · 监控告警风暴 15 分钟滑动窗口收敛与历史排障卡（mock | remote 双模）
 * ========================================================================== */

export interface SimulateMonitorAlertPayload {
  snCode?: string;
  gatewayId?: string;
  customerName?: string;
  vendorBrand?: string;
  alertCode: string;
  severity: 'P1' | 'P2' | 'P3' | 'P4';
  title: string;
  detail?: string;
  status: 'firing' | 'resolved';
}

export interface SimulateMonitorAlertResult {
  action: 'created' | 'merged' | 'auto_recovered' | 'ignored_resolved';
  ticketId: string;
  ticketNo: string;
  mergedAlertCount: number;
  ticket?: Ticket400Row;
}

function normalizeRunbookItems(raw: unknown): TicketRunbookItem[] | undefined {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      return undefined;
    }
  }
  if (arr.length === 0) return undefined;
  const items: TicketRunbookItem[] = [];
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const title = String(obj.title || obj.caseTitle || '历史同类排障参考').trim();
    let steps: string[] = [];
    if (Array.isArray(obj.steps)) {
      steps = obj.steps.map((s) => String(s).trim()).filter(Boolean);
    } else if (typeof obj.content === 'string' && obj.content.trim()) {
      steps = obj.content
        .split(/\r?\n|；|;/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (steps.length === 0) continue;
    items.push({
      title,
      brand: typeof obj.brand === 'string' ? obj.brand : undefined,
      alertCode: typeof obj.alertCode === 'string' ? obj.alertCode : undefined,
      steps,
      sourceRef: typeof obj.sourceRef === 'string' ? obj.sourceRef : undefined,
    });
  }
  return items.length > 0 ? items : undefined;
}

const LOCAL_ALERT_TICKETS_KEY = 'zhonganoa_n09_alert_tickets_v1';

const DEFAULT_RUNBOOKS_BY_CODE: Record<string, TicketRunbookItem[]> = {
  AF_IPS_DROP: [
    {
      title: '深信服 AF 边界防火墙 IPS 策略误拦排障步骤',
      brand: '深信服',
      alertCode: 'AF_IPS_DROP',
      steps: [
        '登录 AF 控制台查看「安全日志 → 入侵防御」，定位命中的规则 ID 与源/目的 IP。',
        '核对业务接口报文特征，确认非恶意载荷后将该业务段加入该规则例外白名单。',
        '业务侧复测返回 200 后观察 10 分钟，确认丢包率归零并归档规则变更记录。',
      ],
      sourceRef: '排障库 #KB-AF-4081',
    },
  ],
  ATRUST_SESS_HIGH: [
    {
      title: '深信服 aTrust 零信任并发会话逼近上限处置指引',
      brand: '深信服',
      alertCode: 'ATRUST_SESS_HIGH',
      steps: [
        '检查节点 CPU/内存及并发在线会话分布，排查异常客户端短时重连风暴。',
        '临时将僵尸会话空闲超时由 60 分钟下调至 20 分钟并释放异常句柄。',
        '评估主备集群负载，若日常峰值持续超 80%，向客户提出扩容授权建议。',
      ],
      sourceRef: '排障库 #KB-AT-9204',
    },
  ],
  WAF_VRRP_FLAP: [
    {
      title: '长亭雷池 WAF 双机 VRRP 心跳抖动主备切换排查',
      brand: '长亭',
      alertCode: 'WAF_VRRP_FLAP',
      steps: [
        '登录主备节点执行网口丢包统计，检查 HA 心跳直连光纤与光模块光衰值。',
        '核对上联核心交换机 STP/端口安全策略，避免短暂环路或广播抑制阻断心跳包。',
        '稳定后确认主备配置同步一致，观察 15 分钟无二次切换即通知客户复核。',
      ],
      sourceRef: '排障库 #KB-WAF-3102',
    },
  ],
};

function readMockAlertTickets(): Ticket400Row[] {
  try {
    const raw = localStorage.getItem(LOCAL_ALERT_TICKETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as Ticket400Row[];
    }
  } catch {
    // ignore
  }
  return [];
}

function writeMockAlertTickets(rows: Ticket400Row[]): void {
  try {
    localStorage.setItem(LOCAL_ALERT_TICKETS_KEY, JSON.stringify(rows.slice(0, 60)));
  } catch {
    // ignore
  }
}

export function getMockAlertTickets(): Ticket400Row[] {
  return readMockAlertTickets();
}

export function enrichMockTicketAlertMeta(row: HubRow): Ticket400Row {
  const existing = row as Ticket400Row;
  if (existing.mergedAlertCount || existing.autoRecovered || existing.aiRunbookJson?.length) {
    return existing;
  }
  if (row.subGroup === '客户巡检') return existing;
  const text = `${row.title} ${row.extra || ''}`;
  if (text.includes('AF') || text.includes('防火墙') || text.includes('403')) {
    return {
      ...existing,
      mergedAlertCount: 14,
      lastAlertAt: `${row.date} 10:42`,
      autoRecovered: false,
      aiRunbookJson: DEFAULT_RUNBOOKS_BY_CODE.AF_IPS_DROP,
    };
  }
  if (text.includes('aTrust') || text.includes('零信任') || text.includes('VPN')) {
    return {
      ...existing,
      mergedAlertCount: 9,
      lastAlertAt: `${row.date} 11:15`,
      autoRecovered: row.status !== '完成',
      aiRunbookJson: DEFAULT_RUNBOOKS_BY_CODE.ATRUST_SESS_HIGH,
    };
  }
  if (text.includes('WAF') || text.includes('雷池') || text.includes('切换')) {
    return {
      ...existing,
      mergedAlertCount: 6,
      lastAlertAt: `${row.date} 09:50`,
      autoRecovered: row.status !== '完成',
      aiRunbookJson: DEFAULT_RUNBOOKS_BY_CODE.WAF_VRRP_FLAP,
    };
  }
  return existing;
}

export async function simulateMonitorAlert(
  payload: SimulateMonitorAlertPayload
): Promise<SimulateMonitorAlertResult> {
  if (!payload.alertCode.trim() || !payload.title.trim()) {
    throw new Error('请填写告警编码与告警标题');
  }

  if (API_MODE !== 'remote') {
    const nowStr = getNowMinuteStr();
    const today = getTodayStr();
    const fp = `${(payload.snCode || payload.customerName || 'default').trim().toUpperCase()}::${payload.alertCode.trim().toUpperCase()}`;
    const stored = readMockAlertTickets();
    const idx = stored.findIndex(
      (t) =>
        t.status !== '完成' &&
        (t.extra || '').includes(`[FP:${fp}]`)
    );

    if (payload.status === 'resolved') {
      if (idx < 0) {
        return { action: 'ignored_resolved', ticketId: '', ticketNo: '', mergedAlertCount: 0 };
      }
      const target = {
        ...stored[idx],
        autoRecovered: true,
        lastAlertAt: nowStr,
      };
      stored[idx] = target;
      writeMockAlertTickets(stored);
      return {
        action: 'auto_recovered',
        ticketId: target.id,
        ticketNo: target.code,
        mergedAlertCount: target.mergedAlertCount || 1,
        ticket: target,
      };
    }

    if (idx >= 0) {
      const nextCount = (stored[idx].mergedAlertCount || 1) + 1;
      const target: Ticket400Row = {
        ...stored[idx],
        mergedAlertCount: nextCount,
        lastAlertAt: nowStr,
        autoRecovered: false,
      };
      stored[idx] = target;
      writeMockAlertTickets(stored);
      return {
        action: 'merged',
        ticketId: target.id,
        ticketNo: target.code,
        mergedAlertCount: nextCount,
        ticket: target,
      };
    }

    const matchedAsset = payload.snCode
      ? matchAssetBySnLocal(payload.snCode).asset
      : null;
    const brand =
      normalizeVendorName(payload.vendorBrand || matchedAsset?.brand || '') ||
      inferVendorBrandFromText(payload.title);
    const customer =
      payload.customerName?.trim() ||
      matchedAsset?.customerName ||
      '深圳市思乐数据技术有限公司';
    const runbooks = DEFAULT_RUNBOOKS_BY_CODE[payload.alertCode.trim().toUpperCase()] || [
      {
        title: `${brand} 同类设备告警快速排查步骤`,
        brand,
        alertCode: payload.alertCode.trim(),
        steps: [
          '核对设备接口状态、CPU/内存负载及近 15 分钟系统告警日志。',
          '排查上联链路与安全策略最近变更记录，确认是否触发限流或阻断。',
          '处置恢复后持续观察 10 分钟确认无重复告警，再通知客户复核关单。',
        ],
        sourceRef: '排障经验库',
      },
    ];
    const code = `GD400-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 200)}`;
    const created: Ticket400Row = {
      id: `alt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      code,
      title: payload.title.trim(),
      customer,
      owner: '何志伟',
      status: '启动',
      subGroup: '400工单问题',
      brand,
      snCode: payload.snCode?.trim() || matchedAsset?.snCode || undefined,
      progress: 25,
      date: today,
      ticketSource: 'MSP平台联动',
      severity: payload.severity === 'P1' ? '紧急' : payload.severity === 'P2' ? '高优' : '常规',
      mergedAlertCount: 1,
      lastAlertAt: nowStr,
      autoRecovered: false,
      aiRunbookJson: runbooks,
      extra: `${payload.detail?.trim() || '监控告警自动收敛建单'} [FP:${fp}]`,
    };
    writeMockAlertTickets([created, ...stored]);
    return {
      action: 'created',
      ticketId: created.id,
      ticketNo: created.code,
      mergedAlertCount: 1,
      ticket: created,
    };
  }

  const res = await request<SimulateMonitorAlertResult>(SERVICE_TICKET_ENDPOINTS.alertsSimulate, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export function updateMockAlertTicketStatus(ticketId: string, nextStatus: string, nextProgress: number): void {
  const list = readMockAlertTickets();
  if (!list.some((t) => t.id === ticketId)) return;
  writeMockAlertTickets(
    list.map((t) =>
      t.id === ticketId
        ? { ...t, status: nextStatus, progress: nextProgress }
        : t
    )
  );
}

/* ============================================================================
 * 8. D09 · 众安在线 MOP 运维平台对接、连通检测与渠道技术支持工单派发（mock | remote）
 * ========================================================================== */

const MOP_TICKETS_STORAGE_KEY = 'zhonganoa_mop_support_tickets_v1';
const MOP_CONFIG_STORAGE_KEY = 'zhonganoa_mop_integration_config_v1';

export interface MopIntegrationConfig {
  endpoint: string;
  signingSecretMasked: string;
  signingSecretPlain?: string;
  autoBindChannelBySn: boolean;
  enabled: boolean;
  lastTestedAt: string;
  lastSyncAt: string;
  latencyMs: number;
  connected: boolean;
  syncedCount: number;
}

export interface MopConnectivityTestResult {
  ok: boolean;
  latencyMs: number;
  checkedAt: string;
  platformName: string;
  syncedCount: number;
  message: string;
  config: MopIntegrationConfig;
}

const DEFAULT_MOP_CONFIG: MopIntegrationConfig = {
  endpoint: 'https://mop.zhonganzaixian.cn/api/v1/health/live',
  signingSecretMasked: 'mop_hmac_••••••••8f2a',
  autoBindChannelBySn: true,
  enabled: true,
  lastTestedAt: '2026-12-27 17:40',
  lastSyncAt: '2026-12-28 09:15',
  latencyMs: 34,
  connected: true,
  syncedCount: 18,
};

const SEED_MOP_META_BY_ID: Record<
  string,
  Pick<
    MspSyncedTicket,
    'channelId' | 'channelName' | 'contractNo' | 'assetSn' | 'productLine' | 'serviceMode' | 'plannedManDays' | 'actualManDays' | 'sourcePlatform'
  >
> = {
  'msp-1': {
    channelId: 'ch1',
    channelName: '神州数码（深圳）系统集成有限公司',
    contractNo: 'XSHT-2026-0108',
    assetSn: '210235A1H1X17B000167',
    productLine: '深信服 AF',
    serviceMode: '远程',
    plannedManDays: 0.5,
    actualManDays: 0.3,
    sourcePlatform: 'zhonganzaixian_mop',
  },
  'msp-2': {
    channelId: 'ch1',
    channelName: '神州数码（深圳）系统集成有限公司',
    contractNo: 'XSHT-2026-0108',
    assetSn: '210235A1H1X17B000188',
    productLine: '深信服 EDR',
    serviceMode: '远程',
    plannedManDays: 0.5,
    actualManDays: 0.2,
    sourcePlatform: 'zhonganzaixian_mop',
  },
  'msp-3': {
    channelId: 'ch1',
    channelName: '神州数码（深圳）系统集成有限公司',
    contractNo: 'XSHT-2026-0115',
    assetSn: '20221109A0000743',
    productLine: '深信服 aTrust',
    serviceMode: '上门',
    plannedManDays: 1.0,
    actualManDays: 0.5,
    sourcePlatform: 'zhonganzaixian_mop',
  },
  'msp-4': {
    channelId: 'ch3',
    channelName: '上海华信智联网络科技有限公司',
    contractNo: 'XSHT-2026-0092',
    assetSn: 'HW-CE6881-20260411',
    productLine: '华为数通',
    serviceMode: '驻场',
    plannedManDays: 1.5,
    actualManDays: 1.0,
    sourcePlatform: 'zhonganzaixian_mop',
  },
  'msp-5': {
    channelId: 'ch2',
    channelName: '广州云帆数科信息技术有限公司',
    contractNo: 'XSHT-2026-0124',
    assetSn: 'DAS-2026038810',
    productLine: '深信服 DAS',
    serviceMode: '上门',
    plannedManDays: 0.5,
    actualManDays: 0.4,
    sourcePlatform: 'zhonganzaixian_mop',
  },
};

export function enrichMspTicketWithMopMeta(ticket: MspSyncedTicket): MspSyncedTicket {
  const preset = SEED_MOP_META_BY_ID[ticket.id];
  const actualManDays =
    ticket.actualManDays !== undefined
      ? ticket.actualManDays
      : preset?.actualManDays ?? Number((Math.max(0.5, ticket.workHours) / 8).toFixed(2));
  return {
    ...ticket,
    channelId: ticket.channelId || preset?.channelId || 'ch1',
    channelName: ticket.channelName || preset?.channelName || '神州数码（深圳）系统集成有限公司',
    contractNo: ticket.contractNo || preset?.contractNo || 'XSHT-2026-0108',
    assetSn: ticket.assetSn || preset?.assetSn || 'SN-2026-009128',
    productLine: ticket.productLine || preset?.productLine || '深信服安全网关',
    serviceMode: ticket.serviceMode || preset?.serviceMode || '远程',
    plannedManDays: ticket.plannedManDays ?? preset?.plannedManDays ?? Math.max(0.5, actualManDays),
    actualManDays,
    sourcePlatform: ticket.sourcePlatform || 'zhonganzaixian_mop',
  };
}

export function getLocalMopSupportTickets(): MspSyncedTicket[] {
  try {
    const raw = localStorage.getItem(MOP_TICKETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MspSyncedTicket[]).map(enrichMspTicketWithMopMeta) : [];
  } catch {
    return [];
  }
}

function saveLocalMopSupportTickets(items: MspSyncedTicket[]): void {
  try {
    localStorage.setItem(MOP_TICKETS_STORAGE_KEY, JSON.stringify(items.slice(0, 80)));
  } catch {
    // ignore quota errors
  }
}

export function getMopIntegrationConfig(): MopIntegrationConfig {
  try {
    const raw = localStorage.getItem(MOP_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MopIntegrationConfig>;
      return { ...DEFAULT_MOP_CONFIG, ...parsed };
    }
  } catch {
    // ignore parse errors
  }
  return { ...DEFAULT_MOP_CONFIG };
}

export function saveMopIntegrationConfig(patch: Partial<MopIntegrationConfig>): MopIntegrationConfig {
  const prev = getMopIntegrationConfig();
  const nextSecretMasked =
    patch.signingSecretPlain && patch.signingSecretPlain.trim().length >= 4
      ? `${patch.signingSecretPlain.trim().slice(0, 4)}••••${patch.signingSecretPlain.trim().slice(-4)}`
      : prev.signingSecretMasked;
  const next: MopIntegrationConfig = {
    ...prev,
    ...patch,
    signingSecretMasked: nextSecretMasked,
    signingSecretPlain: undefined,
  };
  try {
    localStorage.setItem(MOP_CONFIG_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export async function dispatchMspSupportTicket(
  payload: DispatchMspTicketPayload
): Promise<ApiCallResult<MspSyncedTicket>> {
  const customerName = payload.customerName.trim();
  const title = payload.title.trim();
  if (!customerName || !title) {
    throw new Error('请选择客户并填写技术支持工单标题');
  }
  const plannedManDays = Math.max(0.25, Number(payload.plannedManDays ?? 0.5) || 0.5);
  const actualManDays = Math.max(0, Number(payload.actualManDays ?? 0) || 0);
  const serviceMode: MspServiceMode = payload.serviceMode || '远程';

  if (API_MODE === 'remote') {
    const res = await request<BackendMspTicketDto>(SERVICE_TICKET_ENDPOINTS.mspDispatch, {
      method: 'POST',
      body: JSON.stringify({
        customerId: payload.customerId,
        customerName,
        channelId: payload.channelId,
        channelName: payload.channelName,
        contractNo: payload.contractNo,
        assetSn: payload.assetSn,
        productLine: payload.productLine,
        serviceMode,
        plannedManDays,
        actualManDays,
        title,
        eventType: payload.category,
        severity: payload.severity,
        engineerName: payload.engineer?.trim() || undefined,
        sourcePlatform: 'zhonganzaixian_mop',
        direction: 'outbound',
      }),
    });
    return { data: mapBackendMspTicket(res.data), source: 'remote' };
  }

  const matchedAsset = payload.assetSn ? matchAssetBySnLocal(payload.assetSn).asset : null;
  const now = getNowMinuteStr();
  const ticket: MspSyncedTicket = enrichMspTicketWithMopMeta({
    id: `mop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    mspTicketNo: `MOP-${now.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 8000 + 1000)}`,
    customerName: customerName || matchedAsset?.customerName || '深圳市思乐数据技术有限公司',
    customerCode: payload.customerCode || 'KH-2026-002082',
    channelId: payload.channelId || 'ch1',
    channelName: payload.channelName?.trim() || '神州数码（深圳）系统集成有限公司',
    contractNo: payload.contractNo?.trim() || matchedAsset?.contractCode || 'XSHT-2026-0108',
    assetSn: payload.assetSn?.trim() || matchedAsset?.snCode || '',
    productLine: payload.productLine?.trim() || matchedAsset?.brand || '深信服',
    serviceMode,
    plannedManDays,
    actualManDays,
    sourcePlatform: 'zhonganzaixian_mop',
    title,
    category: payload.category,
    severity: payload.severity,
    status: '处理中',
    engineer: payload.engineer?.trim() || '何志伟',
    workHours: Number((actualManDays > 0 ? actualManDays * 8 : plannedManDays * 4).toFixed(1)),
    createdAt: now,
  });
  const stored = getLocalMopSupportTickets();
  saveLocalMopSupportTickets([ticket, ...stored]);
  const cfg = getMopIntegrationConfig();
  saveMopIntegrationConfig({
    lastSyncAt: now,
    syncedCount: cfg.syncedCount + 1,
  });
  return { data: ticket, source: 'mock' };
}

export async function testMopConnectivity(
  override?: Partial<MopIntegrationConfig>
): Promise<MopConnectivityTestResult> {
  const cfg = override ? saveMopIntegrationConfig(override) : getMopIntegrationConfig();
  const checkedAt = getNowMinuteStr();

  if (API_MODE === 'remote') {
    const start = performance.now();
    try {
      const res = await request<{ ok?: boolean; latencyMs?: number; message?: string }>(
        '/admin/system/external-configs/mop_zhonganzaixian/test',
        { method: 'POST', body: JSON.stringify({ endpoint: cfg.endpoint }) }
      );
      const latencyMs = Number(res.data?.latencyMs || Math.max(12, Math.round(performance.now() - start)));
      const ok = res.data?.ok !== false;
      const saved = saveMopIntegrationConfig({ connected: ok, latencyMs, lastTestedAt: checkedAt });
      return {
        ok,
        latencyMs,
        checkedAt,
        platformName: '众安在线 MOP 运维平台',
        syncedCount: saved.syncedCount,
        message: res.data?.message || (ok ? '接口连通正常，签名验权通过' : '连接异常，请核对地址与密钥'),
        config: saved,
      };
    } catch (err) {
      const saved = saveMopIntegrationConfig({ connected: false, latencyMs: 0, lastTestedAt: checkedAt });
      return {
        ok: false,
        latencyMs: 0,
        checkedAt,
        platformName: '众安在线 MOP 运维平台',
        syncedCount: saved.syncedCount,
        message: err instanceof Error ? err.message : '连接检测失败，请核对地址与签名密钥',
        config: saved,
      };
    }
  }

  const validUrl = /^https?:\/\/.+/.test(cfg.endpoint.trim());
  const latencyMs = validUrl ? Math.floor(24 + Math.random() * 28) : 0;
  const ok = validUrl && cfg.enabled;
  const saved = saveMopIntegrationConfig({
    connected: ok,
    latencyMs,
    lastTestedAt: checkedAt,
    lastSyncAt: ok ? checkedAt : cfg.lastSyncAt,
  });
  return {
    ok,
    latencyMs,
    checkedAt,
    platformName: '众安在线 MOP 运维平台',
    syncedCount: saved.syncedCount,
    message: !cfg.enabled
      ? '对接通道已停用，请先开启后再检测'
      : ok
      ? `连通正常（${latencyMs} ms），工单与人天通道就绪`
      : '请填写有效的 HTTP/HTTPS 接口地址',
    config: saved,
  };
}
