import { isRemoteApiMode } from '@/services/api/auth.api';
import { API_BASE_URL, getAuthToken, request, setAuthToken } from '@/services/http';
import { INITIAL_CUSTOMERS, ORG_EMPLOYEES, type DailyReportRow } from '@/mock/businessData';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';
import type {
  ApiResponse,
  CustomerAssetItem,
  CustomerClaimRequest,
  CustomerContactItem,
  CustomerRecord,
  CustomerTransferRecord,
  HubRow,
  MspSyncedTicket,
  ProjectRecord,
} from '@/types/oa';

/**
 * 客户总库、分层运营与 360° 档案双模 API（mock | remote）
 * 对接 Go 后端 /api/v1/customers/* 契约
 */
export const CUSTOMER_API_ENDPOINTS = {
  directory: '/customers/directory',
  list: '/customers',
  byId: (id: string) => `/customers/${encodeURIComponent(id)}`,
  detail360: (id: string) => `/customers/${encodeURIComponent(id)}/360`,
  qixinLookup: '/customers/qixin-lookup',
  contacts: (customerId: string) => `/customers/${encodeURIComponent(customerId)}/contacts`,
  contactById: (customerId: string, contactId: string) =>
    `/customers/${encodeURIComponent(customerId)}/contacts/${encodeURIComponent(contactId)}`,
  claimRequests: '/customers/claim-requests',
  reviewClaimRequest: (id: string) =>
    `/customers/claim-requests/${encodeURIComponent(id)}/review`,
  transfer: '/customers/transfer',
  ironTriangle: (customerId: string) =>
    `/customers/${encodeURIComponent(customerId)}/iron-triangle`,
} as const;

export interface CustomerApiResult<T> {
  data: T;
  source: 'remote' | 'mock' | 'fallback';
  fallbackReason?: string;
}

export type CustomerDirectoryScope = 'all' | 'mine' | 'others' | 'pendingHandover';
export type CustomerOpPeriod = 'year' | 'quarter' | 'month';

export type RemoteCustomerRecord = CustomerRecord & {
  ownerId?: string;
  salesDept?: string;
  creditCode?: string;
  canRequestTransfer?: boolean;
  followStatus?: string;
};

export interface CustomerDirectoryParams {
  keyword?: string;
  scope?: CustomerDirectoryScope;
  dept?: string;
  owner?: string;
  creditCode?: string;
  currentUserName?: string;
  page?: number;
  pageSize?: number;
}

export interface CustomerDirectoryItem {
  id: string;
  code: string;
  name: string;
  shortName?: string;
  creditCode: string;
  industry1: string;
  industry2?: string;
  tier?: CustomerRecord['tier'];
  ownerId?: string;
  salesOwner: string;
  salesDept: string;
  ownerManager: string;
  ownerResigned: boolean;
  activeStatus: '高活跃' | '正常' | '低活跃';
  followStatus?: string;
  activityLabel: string;
  lastVisitAt?: string;
  unfollowedDays: number;
  isIronTriangle?: boolean;
  isMspClient?: boolean;
  canRequestTransfer?: boolean;
  canViewDetail: boolean;
  masked: boolean;
}

export interface CustomerDirectoryResult {
  items: CustomerDirectoryItem[];
  total: number;
}

export interface ScopedCustomerParams {
  dept?: string;
  owner?: string;
  tier?: string;
  period?: CustomerOpPeriod | 'all';
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface ScopedCustomerListResult {
  items: RemoteCustomerRecord[];
  total: number;
  period: CustomerOpPeriod | 'all';
}

export interface Customer360Summary {
  contractAmtWan: number;
  contractCount: number;
  activePrjWan: number;
  activePrjCount: number;
  serviceCount: number;
  serviceHours: number;
  receivedAmtWan: number;
}

export interface Customer360TransferEvent {
  fromOwnerId: string;
  fromOwnerName?: string;
  toOwnerId: string;
  toOwnerName?: string;
  createdAt: string;
}

export interface Customer360Payload {
  customer: RemoteCustomerRecord | null;
  creditCode?: string;
  summary?: Customer360Summary;
  transfers?: Customer360TransferEvent[];
  projects?: ProjectRecord[];
  renewals?: HubRow[];
  contracts?: HubRow[];
  tests?: HubRow[];
  deliveries?: HubRow[];
  tickets400?: HubRow[];
  mspTickets?: MspSyncedTicket[];
  assets?: CustomerAssetItem[];
  reports?: DailyReportRow[];
}

export type CreateCustomerPayload = Omit<CustomerRecord, 'id'> & {
  creditCode?: string;
};

export type UpdateCustomerPayload = Partial<CustomerRecord> & {
  creditCode?: string;
};

export interface QixinBusinessInfo {
  name: string;
  shortName: string;
  creditCode: string;
  legalRepresentative: string;
  registeredCapital: string;
  establishedDate: string;
  regStatus: '存续' | '在业' | '开业';
  isListed: '是' | '否';
  scale: string;
  industry1: string;
  industry2: string;
  address: string;
}

export interface CustomerCollisionResult {
  matchedBy: 'name' | 'creditCode';
  customer: CustomerRecord;
  creditCode: string;
}

export interface UpsertContactNodePayload {
  id?: string;
  name: string;
  gender?: string;
  dept?: string;
  title?: string;
  tendency?: string;
  authority?: string;
  phone?: string;
  email?: string;
  status?: '在职' | '离职';
  parentId?: string | null;
  stance?: CustomerContactItem['stance'];
  decisionRole?: CustomerContactItem['decisionRole'];
}

export interface SubmitClaimRequestPayload {
  customerId: string;
  customerName?: string;
  currentOwner?: string;
  applicant?: string;
  applicantDept?: string;
  approver?: string;
  reasonType: CustomerClaimRequest['reasonType'];
  relationDesc: string;
}

export interface ReviewClaimRequestResult {
  id: string;
  action: 'approve' | 'reject';
  status: '已同意' | '已驳回';
  comment?: string;
  handledAt: string;
}

export interface TransferCustomersPayload {
  customerIds: string[];
  fromOwner: string;
  toOwner: string;
  reasonType: CustomerTransferRecord['reasonType'];
  syncActiveProjects: boolean;
  remark?: string;
}

export interface TransferCustomersResult {
  transferredCount: number;
  customerIds: string[];
  toOwner: string;
  transferredAt: string;
}

export interface PromoteIronTrianglePayload {
  salesOwner?: string;
  preSalesOwner: string;
  afterSalesOwner: string;
  annualTargetWan?: number;
  admissionNote: string;
}

// ============================================================================
// 数值安全工具与信用代码映射（本地兜底防撞单）
// ============================================================================

const CREDIT_CODE_STORAGE_KEY = 'zhonganoa_customer_credit_codes_v1';

const creditCodeMemoryMap = new Map<string, string>();
const remoteCustomerCache = new Map<string, RemoteCustomerRecord>();

const OWNER_ID_TO_NAME: Record<string, string> = {
  'user:admin': '向望俊',
  'user:xiangwangjun': '向望俊',
  'user:chenzy': '陈志远',
  'user:wanghy': '王海洋',
  'user:fangm': '方明',
  'user:lijh': '李嘉豪',
  'user:wusq': '吴思琪',
  'user:sunxm': '孙晓梅',
  ...Object.fromEntries(ORG_EMPLOYEES.map((e) => [e.id, e.name])),
  ...Object.fromEntries(ORG_EMPLOYEES.map((e) => [`user:${e.username}`, e.name])),
};

function resolveUserDisplayName(idOrName: unknown, fallback = ''): string {
  const raw = typeof idOrName === 'string' ? idOrName.trim() : '';
  if (!raw) return fallback;
  if (OWNER_ID_TO_NAME[raw]) return OWNER_ID_TO_NAME[raw];
  if (raw.startsWith('user:')) return fallback || raw.slice(5);
  return raw;
}

function normalizeCustomerTier(raw: unknown): CustomerRecord['tier'] {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (val === '明星客户' || val === '金牛客户' || val === '潜力客户' || val === '常规客户') {
    return val;
  }
  return '常规客户';
}

function deriveCompanyShortName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/^(深圳市|深圳|广东省|广东|广州市|广州|北京市|北京|上海市|上海|中国)/, '')
    .replace(/(股份)?(集团)?(有限)?(责任)?公司$/, '')
    .replace(/[（()）]/g, '')
    .trim();
  return cleaned.slice(0, 8) || name.slice(0, 6);
}

function toDateOnlyStr(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const m = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : trimmed.slice(0, 10);
}

function computeDaysSinceDate(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetMs = new Date(y, (m || 1) - 1, d || 1).getTime();
  const [ty, tm, td] = getTodayStr().split('-').map(Number);
  const todayMs = new Date(ty, (tm || 1) - 1, td || 1).getTime();
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return null;
  return Math.max(0, Math.floor((todayMs - targetMs) / 86400000));
}

function parseFiniteOptional(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function yuanToWanRounded(value: unknown): number {
  const n = parseFiniteOptional(value);
  if (n === null) return 0;
  return Number((n / 10000).toFixed(1));
}

function cacheRemoteCustomers(records: RemoteCustomerRecord[]): void {
  records.forEach((rec) => {
    if (rec?.id) {
      remoteCustomerCache.set(rec.id, rec);
    }
  });
}

export function normalizeRemoteContact(raw: unknown): CustomerContactItem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const decisionRole = String(r.decisionRole || r.authority || '选型决策');
  const stance = String(r.stance || r.tendency || '中立者');
  const status: '在职' | '离职' = r.status === '离职' ? '离职' : '在职';
  const parentId = typeof r.parentId === 'string' && r.parentId.trim() ? r.parentId.trim() : undefined;
  return {
    id: String(r.id || `ct-${Math.random().toString(36).slice(2, 8)}`),
    name: String(r.name || '未命名联系人'),
    gender: String(r.gender || '男'),
    dept: String(r.dept || '信息中心'),
    title: String(r.title || '负责人'),
    tendency: stance,
    authority: decisionRole,
    decisionRole: decisionRole as CustomerContactItem['decisionRole'],
    stance: stance as CustomerContactItem['stance'],
    phone: String(r.phone || ''),
    email: String(r.email || ''),
    status,
    parentId,
  };
}

export function normalizeRemoteCustomer(
  raw: unknown,
  contactsRaw?: unknown[]
): RemoteCustomerRecord {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(r.id || `crm-${Math.random().toString(36).slice(2, 8)}`);
  const name = String(r.name || '未命名客户').trim();
  const code =
    typeof r.code === 'string' && r.code.trim()
      ? r.code.trim()
      : id.startsWith('crm:')
      ? `KH-2026-${id.slice(4)}`
      : id.toUpperCase();

  const ownerId = typeof r.ownerId === 'string' ? r.ownerId.trim() : '';
  const salesOwner =
    (typeof r.ownerName === 'string' && r.ownerName.trim()) ||
    (typeof r.salesOwner === 'string' && r.salesOwner.trim()) ||
    resolveUserDisplayName(ownerId, '未分配');

  const emp = ORG_EMPLOYEES.find((e) => e.name === salesOwner);
  const salesDept =
    (typeof r.deptName === 'string' && r.deptName.trim()) ||
    (typeof r.salesDept === 'string' && r.salesDept.trim()) ||
    emp?.dept ||
    '销售一部（政企与制造）';

  const preSalesOwner =
    (typeof r.preSalesOwner === 'string' && r.preSalesOwner.trim()) ||
    resolveUserDisplayName(r.preSalesOwnerId, '李嘉豪');
  const afterSalesOwner =
    (typeof r.afterSalesOwner === 'string' && r.afterSalesOwner.trim()) ||
    resolveUserDisplayName(r.deliveryOwnerId, '何志伟');

  const tier = normalizeCustomerTier(r.tier);
  const industry1 =
    (typeof r.industry1 === 'string' && r.industry1.trim()) ||
    (typeof r.industry === 'string' && r.industry.trim()) ||
    '信息技术';
  const industry2 =
    (typeof r.industry2 === 'string' && r.industry2.trim()) || industry1;

  const creditCodeRaw =
    typeof r.creditCode === 'string' ? normalizeCreditCode(r.creditCode) : '';
  if (creditCodeRaw) {
    registerCustomerCreditCode(id, creditCodeRaw);
    registerCustomerCreditCode(name, creditCodeRaw);
  }

  const rawFollowStatus = typeof r.followStatus === 'string' ? r.followStatus.trim() : '';
  const lastVisitDate = toDateOnlyStr(r.lastVisitAt ?? r.lastFollowAt);
  const computedDays = lastVisitDate ? computeDaysSinceDate(lastVisitDate) : null;
  const explicitUnfollowed = parseFiniteOptional(r.unfollowedDays);
  const unfollowedDays =
    explicitUnfollowed !== null
      ? Math.max(0, Math.round(explicitUnfollowed))
      : computedDays !== null
      ? computedDays
      : rawFollowStatus === '高活跃'
      ? 2
      : rawFollowStatus === '正常'
      ? 8
      : rawFollowStatus === '低活跃'
      ? 35
      : rawFollowStatus === '待跟进'
      ? 32
      : 0;

  const activeStatus: '高活跃' | '正常' | '低活跃' =
    r.activeStatus === '高活跃' || r.activeStatus === '正常' || r.activeStatus === '低活跃'
      ? r.activeStatus
      : rawFollowStatus === '高活跃'
      ? '高活跃'
      : rawFollowStatus === '低活跃' || rawFollowStatus === '待跟进' || unfollowedDays >= 30
      ? '低活跃'
      : '正常';

  // 经营金额（后端为元；前端展示与分析统一万元）
  const explicitTargetWan = parseFiniteOptional(r.annualTargetWan);
  const remoteTargetYuan = parseFiniteOptional(r.annualTarget);
  const annualTargetWan =
    explicitTargetWan !== null
      ? Number(explicitTargetWan.toFixed(1))
      : remoteTargetYuan !== null
      ? yuanToWanRounded(remoteTargetYuan)
      : 0;

  const explicitQuarterWan = parseFiniteOptional(r.quarterTargetWan);
  const quarterTargetWan =
    explicitQuarterWan !== null
      ? Number(explicitQuarterWan.toFixed(1))
      : annualTargetWan > 0
      ? Number((annualTargetWan * 0.25).toFixed(1))
      : 0;

  const existingRev =
    r.revenueHistory && typeof r.revenueHistory === 'object'
      ? (r.revenueHistory as Record<string, unknown>)
      : null;
  const hasRemoteOutputs =
    parseFiniteOptional(r.outputY1) !== null ||
    parseFiniteOptional(r.outputY2) !== null ||
    parseFiniteOptional(r.outputY3) !== null;

  let y2026 = 0;
  let y2025 = 0;
  let y2024 = 0;
  let yoyRate = 0;
  if (existingRev) {
    y2024 = safeNumber(existingRev.y2024, 0);
    y2025 = safeNumber(existingRev.y2025, 0);
    y2026 = safeNumber(existingRev.y2026, 0);
    yoyRate = safeNumber(existingRev.yoyRate, 0);
  } else if (hasRemoteOutputs) {
    y2026 = yuanToWanRounded(r.outputY1);
    y2025 = yuanToWanRounded(r.outputY2);
    y2024 = yuanToWanRounded(r.outputY3);
    yoyRate =
      y2025 > 0
        ? Number((((y2026 - y2025) / y2025) * 100).toFixed(1))
        : y2026 > 0
        ? 100
        : 0;
  } else if (parseFiniteOptional(r.totalAmount) !== null) {
    y2026 = yuanToWanRounded(r.totalAmount);
  }

  const totalAmount = Math.round(y2026 * 10000);
  const mergedContactsRaw = Array.isArray(contactsRaw)
    ? contactsRaw
    : Array.isArray(r.contacts)
    ? (r.contacts as unknown[])
    : undefined;
  const contacts = mergedContactsRaw?.map(normalizeRemoteContact);

  const lifecycleStatus: CustomerRecord['lifecycleStatus'] =
    (r.lifecycleStatus as CustomerRecord['lifecycleStatus']) ||
    (rawFollowStatus === '待跟进'
      ? '初始'
      : activeStatus === '低活跃'
      ? '沉默'
      : y2026 >= 200
      ? '成熟'
      : y2026 > 0
      ? '成长'
      : '激活');

  return {
    id,
    code,
    name,
    shortName:
      (typeof r.shortName === 'string' && r.shortName.trim()) || deriveCompanyShortName(name),
    tier,
    industry1,
    industry2,
    salesOwner,
    ownerId: ownerId || undefined,
    salesDept,
    creditCode: creditCodeRaw || undefined,
    canRequestTransfer:
      typeof r.canRequestTransfer === 'boolean' ? r.canRequestTransfer : undefined,
    followStatus: rawFollowStatus || activeStatus,
    projectOwner:
      (typeof r.projectOwner === 'string' && r.projectOwner.trim()) ||
      resolveUserDisplayName(r.deliveryOwnerId, '赵建国'),
    preSalesOwner,
    afterSalesOwner,
    operationOwner: (typeof r.operationOwner === 'string' && r.operationOwner.trim()) || '吴思琪',
    coopCount: safeNumber(r.coopCount, y2026 > 0 ? Math.max(1, Math.round(y2026 / 80)) : 0),
    visitCount: safeNumber(r.visitCount, activeStatus === '高活跃' ? 12 : activeStatus === '正常' ? 6 : 1),
    deliveryCount: safeNumber(r.deliveryCount, y2026 > 0 ? 1 : 0),
    operationStatus:
      (r.operationStatus as CustomerRecord['operationStatus']) ||
      (y2026 > 0 ? '经营中' : '待经营'),
    satisfaction: safeNumber(r.satisfaction, 4.8),
    isListed: r.isListed === '否' ? '否' : '是',
    lastVisitAt: lastVisitDate || '待跟进',
    unfollowedDays,
    profileCompleteness: safeNumber(r.profileCompleteness, creditCodeRaw ? 90 : 82),
    projectCount: safeNumber(r.projectCount, 0),
    source: (typeof r.source === 'string' && r.source.trim()) || '企业客户建档',
    scale: (typeof r.scale === 'string' && r.scale.trim()) || '1000-5000人',
    address: (typeof r.address === 'string' && r.address.trim()) || '深圳市南山区',
    activeStatus,
    totalAmount,
    isIronTriangle: Boolean(r.isIronTriangle),
    ironTriangleAdmissionNote:
      typeof r.ironTriangleAdmissionNote === 'string' ? r.ironTriangleAdmissionNote : undefined,
    isMspClient: Boolean(r.isMspClient),
    mspTenantCode: typeof r.mspTenantCode === 'string' ? r.mspTenantCode : undefined,
    annualTargetWan,
    quarterTargetWan,
    workPlanSummary: typeof r.workPlanSummary === 'string' ? r.workPlanSummary : undefined,
    relationshipLevel:
      (r.relationshipLevel as CustomerRecord['relationshipLevel']) ||
      (y2026 > 0 ? '有合作' as CustomerRecord['relationshipLevel'] : '无教练无合作'),
    lifecycleStatus,
    followed: Boolean(r.followed),
    revenueHistory: {
      y2024,
      y2025,
      y2026,
      yoyRate,
    },
    contacts,
  };
}

export function directoryItemToCustomerRecord(item: CustomerDirectoryItem): RemoteCustomerRecord {
  const emp = ORG_EMPLOYEES.find((e) => e.name === item.salesOwner);
  return {
    id: item.id,
    code: item.code,
    name: item.name,
    shortName: item.shortName || deriveCompanyShortName(item.name),
    tier: item.tier || '常规客户',
    industry1: item.industry1 || '信息技术',
    industry2: item.industry2 || item.industry1 || '企业服务',
    salesOwner: item.salesOwner,
    ownerId: item.ownerId,
    salesDept: item.salesDept || emp?.dept || '销售一部（政企与制造）',
    creditCode: item.creditCode && !item.creditCode.includes('*') ? item.creditCode : undefined,
    canRequestTransfer: item.canRequestTransfer,
    followStatus: item.followStatus || item.activityLabel,
    projectOwner: '赵建国',
    preSalesOwner: '李嘉豪',
    afterSalesOwner: '何志伟',
    operationOwner: '吴思琪',
    coopCount: 0,
    visitCount: 0,
    deliveryCount: 0,
    operationStatus: '经营中',
    satisfaction: 4.8,
    isListed: '是',
    lastVisitAt: item.lastVisitAt || '—',
    unfollowedDays: item.unfollowedDays,
    profileCompleteness: 82,
    projectCount: 0,
    activeStatus: item.activeStatus,
    isIronTriangle: item.isIronTriangle,
    isMspClient: item.isMspClient,
  };
}

function loadCreditCodeStore(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(CREDIT_CODE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // 忽略本地存储读取异常
  }
  return {};
}

function saveCreditCodeStore(mapObj: Record<string, string>) {
  try {
    window.localStorage.setItem(CREDIT_CODE_STORAGE_KEY, JSON.stringify(mapObj));
  } catch {
    // 忽略本地存储写入异常
  }
}

export function normalizeCreditCode(code?: string): string {
  return (code || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 18);
}

export function isValidCreditCode(code?: string): boolean {
  const normalized = normalizeCreditCode(code);
  return /^[0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10}$/.test(normalized);
}

export function registerCustomerCreditCode(customerKey: string, creditCode?: string): void {
  const normalized = normalizeCreditCode(creditCode);
  if (!customerKey || !normalized) return;
  creditCodeMemoryMap.set(customerKey, normalized);
  const store = loadCreditCodeStore();
  store[customerKey] = normalized;
  saveCreditCodeStore(store);
}

/**
 * 为客户档案生成稳定的 18 位统一社会信用代码（仅在远端未返回独立字段时兜底使用）
 */
export function getCustomerCreditCode(customer: Pick<CustomerRecord, 'id' | 'code' | 'name'>): string {
  const cachedById = creditCodeMemoryMap.get(customer.id);
  if (cachedById) return cachedById;
  const cachedByName = creditCodeMemoryMap.get(customer.name);
  if (cachedByName) return cachedByName;

  const store = loadCreditCodeStore();
  if (store[customer.id]) {
    creditCodeMemoryMap.set(customer.id, store[customer.id]);
    return store[customer.id];
  }
  if (store[customer.name]) {
    creditCodeMemoryMap.set(customer.name, store[customer.name]);
    return store[customer.name];
  }

  const seed = `${customer.code || ''}|${customer.name}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const alphabet = '0123456789ABCDEFGHJKLMNPQRTUWXY';
  let suffix = '';
  let state = Math.abs(hash) || 13579246;
  for (let i = 0; i < 8; i += 1) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    suffix += alphabet[state % alphabet.length];
  }
  const code = `91440300MA${suffix}`;
  creditCodeMemoryMap.set(customer.id, code);
  return code;
}

export function maskCreditCode(code: string, unmask = false): string {
  const clean = normalizeCreditCode(code);
  if (!clean) return '—';
  if (unmask || clean.length < 12) return clean;
  return `${clean.slice(0, 8)}******${clean.slice(-4)}`;
}

export function normalizeCompanyName(name?: string): string {
  return (name || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[（）()·・\-—]/g, '')
    .toLowerCase();
}

/**
 * 客户全称 & 统一社会信用代码防撞单校验（自动合并远端目录缓存，防止 mock/remote 双源漏判）
 */
export function findCustomerCollision(
  input: { name?: string; creditCode?: string; excludeId?: string },
  existingCustomers: CustomerRecord[]
): CustomerCollisionResult | null {
  const normCredit = normalizeCreditCode(input.creditCode);
  const normName = normalizeCompanyName(input.name);

  // 合并远端缓存 + 传入列表（remote 模式下远端真实记录优先）
  const merged: CustomerRecord[] = [];
  const seenNames = new Set<string>();
  const addPool = (list: Iterable<CustomerRecord>) => {
    for (const c of list) {
      const key = normalizeCompanyName(c.name);
      if (!key || seenNames.has(key)) continue;
      seenNames.add(key);
      merged.push(c);
    }
  };
  if (isRemoteApiMode() && remoteCustomerCache.size > 0) {
    addPool(remoteCustomerCache.values());
  }
  addPool(existingCustomers);

  if (normCredit.length >= 15) {
    for (const c of merged) {
      if (input.excludeId && c.id === input.excludeId) continue;
      const existingCredit = getCustomerCreditCode(c);
      if (existingCredit === normCredit) {
        return { matchedBy: 'creditCode', customer: c, creditCode: existingCredit };
      }
    }
  }

  if (normName.length >= 4) {
    for (const c of merged) {
      if (input.excludeId && c.id === input.excludeId) continue;
      if (normalizeCompanyName(c.name) === normName) {
        return { matchedBy: 'name', customer: c, creditCode: getCustomerCreditCode(c) };
      }
    }
  }

  return null;
}

/**
 * 实时远程撞单查重：通过 GET /api/v1/customers/directory?keyword=... / creditCode=... 校验真实库记录
 */
export async function checkCustomerDuplicate(
  input: { name?: string; creditCode?: string; excludeId?: string },
  options?: {
    fallbackCustomers?: CustomerRecord[];
    signal?: AbortSignal;
  }
): Promise<CustomerApiResult<CustomerCollisionResult | null>> {
  const trimmedName = (input.name || '').trim();
  const normCredit = normalizeCreditCode(input.creditCode);
  const localHit = findCustomerCollision(input, options?.fallbackCustomers ?? INITIAL_CUSTOMERS);

  if (!isRemoteApiMode() || (!trimmedName && normCredit.length < 10)) {
    return { data: localHit, source: isRemoteApiMode() ? 'remote' : 'mock' };
  }

  try {
    const res = await searchCustomerDirectory(
      {
        keyword: trimmedName || undefined,
        creditCode: normCredit.length >= 10 ? normCredit : undefined,
      },
      {
        fallbackCustomers: options?.fallbackCustomers,
        signal: options?.signal,
      }
    );
    const remoteRecords = res.data.items.map(directoryItemToCustomerRecord);
    cacheRemoteCustomers(remoteRecords);
    const hit = findCustomerCollision(input, remoteRecords);
    return { data: hit, source: res.source };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localHit, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 除零安全百分比计算（恒返回有限数值，杜绝 NaN% / Infinity%）
 */
export function safePercent(
  numerator: number,
  denominator: number,
  options?: { decimals?: number; max?: number }
): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  const raw = (Math.max(0, numerator) / denominator) * 100;
  if (!Number.isFinite(raw)) return 0;
  const clamped = options?.max !== undefined ? Math.min(options.max, raw) : raw;
  const decimals = options?.decimals ?? 0;
  return Number(clamped.toFixed(decimals));
}

export function safeNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

// ============================================================================
// 内部辅助函数
// ============================================================================

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (
      val !== undefined &&
      val !== '' &&
      val !== '全部' &&
      val !== '全公司' &&
      val !== '全部部门' &&
      val !== '全部负责人' &&
      val !== '全部人员'
    ) {
      search.set(key, String(val));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function getErrMessage(err: unknown): string {
  return err instanceof Error ? err.message : '远程接口暂不可用，已切换本地数据';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function projectDirectoryItem(
  c: CustomerRecord,
  canViewDetail: boolean
): CustomerDirectoryItem {
  const emp = ORG_EMPLOYEES.find((e) => e.name === c.salesOwner);
  const ownerResigned = emp?.status === '已离职';
  const unfollowedDays = safeNumber(c.unfollowedDays, 0);
  const creditCode = getCustomerCreditCode(c);
  const activityLabel = ownerResigned
    ? '待交接'
    : unfollowedDays >= 30
    ? `沉默 ${unfollowedDays} 天`
    : c.activeStatus || '跟进中';

  return {
    id: c.id,
    code: c.code || c.id.toUpperCase(),
    name: c.name,
    shortName: c.shortName,
    creditCode: canViewDetail ? creditCode : maskCreditCode(creditCode, false),
    industry1: c.industry1,
    industry2: canViewDetail ? c.industry2 : undefined,
    tier: canViewDetail ? c.tier : undefined,
    salesOwner: c.salesOwner,
    salesDept: (c as RemoteCustomerRecord).salesDept || emp?.dept || '销售一部',
    ownerManager: emp?.manager && emp.manager !== '-' ? emp.manager : '陈志远',
    ownerResigned,
    activeStatus: c.activeStatus || (unfollowedDays >= 30 ? '低活跃' : '正常'),
    followStatus: (c as RemoteCustomerRecord).followStatus || c.activeStatus,
    activityLabel,
    lastVisitAt: canViewDetail ? c.lastVisitAt : undefined,
    unfollowedDays,
    isIronTriangle: canViewDetail ? c.isIronTriangle : undefined,
    isMspClient: canViewDetail ? c.isMspClient : undefined,
    canViewDetail,
    masked: !canViewDetail,
  };
}

function normalizeRemoteDirectoryItem(
  raw: unknown,
  canViewFn: (c: CustomerRecord) => boolean
): CustomerDirectoryItem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(r.id || '');
  const name = String(r.name || '未命名客户').trim();
  const code =
    typeof r.code === 'string' && r.code.trim()
      ? r.code.trim()
      : id.startsWith('crm:')
      ? `KH-2026-${id.slice(4)}`
      : id.toUpperCase();
  const ownerId = typeof r.ownerId === 'string' ? r.ownerId.trim() : '';
  const salesOwner =
    (typeof r.ownerName === 'string' && r.ownerName.trim()) ||
    (typeof r.salesOwner === 'string' && r.salesOwner.trim()) ||
    resolveUserDisplayName(ownerId, '未分配');
  const emp = ORG_EMPLOYEES.find((e) => e.name === salesOwner);
  const salesDept =
    (typeof r.deptName === 'string' && r.deptName.trim()) ||
    (typeof r.salesDept === 'string' && r.salesDept.trim()) ||
    emp?.dept ||
    '销售一部（政企与制造）';
  const ownerManager =
    (typeof r.ownerManager === 'string' && r.ownerManager.trim()) ||
    (emp?.manager && emp.manager !== '-' ? emp.manager : '陈志远');
  const ownerResigned =
    typeof r.ownerResigned === 'boolean'
      ? r.ownerResigned
      : emp?.status === '已离职' || !salesOwner || salesOwner === '未分配';

  const followStatus =
    typeof r.followStatus === 'string' && r.followStatus.trim()
      ? r.followStatus.trim()
      : typeof r.activeStatus === 'string' && r.activeStatus.trim()
      ? r.activeStatus.trim()
      : '正常';
  const lastVisitDate = toDateOnlyStr(r.lastVisitAt ?? r.lastFollowAt);
  const computedDays = lastVisitDate ? computeDaysSinceDate(lastVisitDate) : null;
  const explicitUnfollowed = parseFiniteOptional(r.unfollowedDays);
  const unfollowedDays =
    explicitUnfollowed !== null
      ? Math.max(0, Math.round(explicitUnfollowed))
      : computedDays !== null
      ? computedDays
      : followStatus === '高活跃'
      ? 2
      : followStatus === '正常'
      ? 8
      : followStatus === '低活跃'
      ? 35
      : followStatus === '待跟进'
      ? 32
      : 0;

  const activeStatus: '高活跃' | '正常' | '低活跃' =
    followStatus === '高活跃'
      ? '高活跃'
      : followStatus === '低活跃' || followStatus === '待跟进' || unfollowedDays >= 30
      ? '低活跃'
      : '正常';

  const tier = normalizeCustomerTier(r.tier);
  const industry1 =
    (typeof r.industry1 === 'string' && r.industry1.trim()) ||
    (typeof r.industry === 'string' && r.industry.trim()) ||
    '信息技术';

  const probeRecord = {
    id,
    code,
    name,
    tier,
    industry1,
    industry2: industry1,
    salesOwner,
    projectOwner: '',
    preSalesOwner: '',
    afterSalesOwner: '',
    operationOwner: '',
    coopCount: 0,
    visitCount: 0,
    deliveryCount: 0,
    operationStatus: '经营中' as const,
    satisfaction: 5,
    isListed: '是' as const,
    lastVisitAt: lastVisitDate || '',
    projectCount: 0,
  };
  const canViewDetail =
    typeof r.canViewDetail === 'boolean' ? r.canViewDetail : canViewFn(probeRecord);

  const rawCredit = typeof r.creditCode === 'string' ? normalizeCreditCode(r.creditCode) : '';
  if (rawCredit) {
    registerCustomerCreditCode(id, rawCredit);
    registerCustomerCreditCode(name, rawCredit);
  }
  const resolvedCredit = rawCredit || getCustomerCreditCode({ id, code, name });
  const activityLabel = ownerResigned
    ? '待交接'
    : followStatus === '待跟进'
    ? '待跟进'
    : unfollowedDays >= 30
    ? `沉默 ${unfollowedDays} 天`
    : followStatus;

  return {
    id,
    code,
    name,
    shortName:
      (typeof r.shortName === 'string' && r.shortName.trim()) || deriveCompanyShortName(name),
    creditCode: canViewDetail ? resolvedCredit : maskCreditCode(resolvedCredit, false),
    industry1,
    industry2: typeof r.industry2 === 'string' ? r.industry2 : industry1,
    tier,
    ownerId: ownerId || undefined,
    salesOwner,
    salesDept,
    ownerManager,
    ownerResigned,
    activeStatus,
    followStatus,
    activityLabel,
    lastVisitAt: lastVisitDate || undefined,
    unfollowedDays,
    isIronTriangle: typeof r.isIronTriangle === 'boolean' ? r.isIronTriangle : undefined,
    isMspClient: typeof r.isMspClient === 'boolean' ? r.isMspClient : undefined,
    canRequestTransfer:
      typeof r.canRequestTransfer === 'boolean' ? r.canRequestTransfer : undefined,
    canViewDetail,
    masked: !canViewDetail,
  };
}

// ============================================================================
// 1. 全司查重脱敏目录：GET /api/v1/customers/directory
// ============================================================================

export async function searchCustomerDirectory(
  params: CustomerDirectoryParams = {},
  options?: {
    fallbackCustomers?: CustomerRecord[];
    canViewRecord?: (c: CustomerRecord) => boolean;
    signal?: AbortSignal;
  }
): Promise<CustomerApiResult<CustomerDirectoryResult>> {
  const sourceCustomers = options?.fallbackCustomers ?? INITIAL_CUSTOMERS;
  const canViewFn = options?.canViewRecord ?? (() => true);

  const buildLocal = (): CustomerDirectoryResult => {
    const kw = (params.keyword || '').trim().toLowerCase();
    const creditKw = normalizeCreditCode(params.creditCode);
    const me = params.currentUserName || '';

    const filtered = sourceCustomers.filter((c) => {
      const emp = ORG_EMPLOYEES.find((e) => e.name === c.salesOwner);
      const resigned = emp?.status === '已离职';
      const dormant = safeNumber(c.unfollowedDays, 0) >= 30 || resigned;

      if (params.scope === 'mine' && me && c.salesOwner !== me) return false;
      if (params.scope === 'others' && me && c.salesOwner === me) return false;
      if (params.scope === 'pendingHandover' && !dormant) return false;

      if (params.dept && params.dept !== '全部部门' && params.dept !== '全公司') {
        if ((emp?.dept || '') !== params.dept) return false;
      }
      if (
        params.owner &&
        params.owner !== '全部负责人' &&
        params.owner !== '全部人员' &&
        c.salesOwner !== params.owner
      ) {
        return false;
      }

      const credit = getCustomerCreditCode(c);
      if (creditKw && !credit.includes(creditKw)) return false;

      if (kw) {
        const hit =
          c.name.toLowerCase().includes(kw) ||
          (c.shortName || '').toLowerCase().includes(kw) ||
          (c.code || '').toLowerCase().includes(kw) ||
          c.salesOwner.toLowerCase().includes(kw) ||
          credit.toLowerCase().includes(kw);
        if (!hit) return false;
      }

      return true;
    });

    const items = filtered.map((c) => projectDirectoryItem(c, canViewFn(c)));
    return { items, total: items.length };
  };

  if (!isRemoteApiMode()) {
    return { data: buildLocal(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      keyword: params.keyword?.trim(),
      scope: params.scope === 'all' ? undefined : params.scope,
      dept: params.dept,
      owner: params.owner,
      creditCode: normalizeCreditCode(params.creditCode) || undefined,
      page: params.page,
      pageSize: params.pageSize,
    });
    const res = await request<unknown>(
      `${CUSTOMER_API_ENDPOINTS.directory}${qs}`,
      { method: 'GET', signal: options?.signal }
    );
    const raw = res.data;
    const rawList: unknown[] = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
      ? (raw as { items: unknown[] }).items
      : [];
    const items = rawList.map((entry) => normalizeRemoteDirectoryItem(entry, canViewFn));
    cacheRemoteCustomers(items.map(directoryItemToCustomerRecord));
    const totalVal =
      !Array.isArray(raw) && raw && typeof raw === 'object'
        ? safeNumber((raw as { total?: unknown }).total, items.length)
        : items.length;
    const normalized: CustomerDirectoryResult = {
      items,
      total: totalVal,
    };
    return { data: normalized, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: buildLocal(), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 2. 权限内客户列表（分层运营/部门个人对焦）：GET /api/v1/customers
// ============================================================================

export async function listScopedCustomers(
  params: ScopedCustomerParams = {},
  options?: {
    fallbackCustomers?: CustomerRecord[];
    signal?: AbortSignal;
  }
): Promise<CustomerApiResult<ScopedCustomerListResult>> {
  const base = options?.fallbackCustomers ?? INITIAL_CUSTOMERS;
  const period: CustomerOpPeriod | 'all' = params.period ?? 'all';

  const buildLocal = (): ScopedCustomerListResult => {
    const kw = (params.keyword || '').trim().toLowerCase();
    const empDept = new Map<string, string>();
    ORG_EMPLOYEES.forEach((e) => empDept.set(e.name, e.dept));

    const items: RemoteCustomerRecord[] = base.filter((c) => {
      if (params.dept && params.dept !== '全公司' && params.dept !== '全部部门') {
        const dept = (c as RemoteCustomerRecord).salesDept || empDept.get(c.salesOwner);
        if (dept !== params.dept) return false;
      }
      if (
        params.owner &&
        params.owner !== '全部人员' &&
        params.owner !== '全部负责人' &&
        c.salesOwner !== params.owner
      ) {
        return false;
      }
      if (params.tier && params.tier !== '全部' && c.tier !== params.tier) {
        return false;
      }
      if (
        kw &&
        !c.name.toLowerCase().includes(kw) &&
        !(c.shortName || '').toLowerCase().includes(kw) &&
        !c.salesOwner.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });

    return { items, total: items.length, period };
  };

  if (!isRemoteApiMode()) {
    return { data: buildLocal(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      dept: params.dept,
      owner: params.owner,
      tier: params.tier,
      period: params.period && params.period !== 'all' ? params.period : undefined,
      keyword: params.keyword?.trim(),
      page: params.page,
      pageSize: params.pageSize,
    });
    const res = await request<unknown>(
      `${CUSTOMER_API_ENDPOINTS.list}${qs}`,
      { method: 'GET', signal: options?.signal }
    );
    const raw = res.data;
    const rawList: unknown[] = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
      ? (raw as { items: unknown[] }).items
      : [];
    const items = rawList.map((entry) => normalizeRemoteCustomer(entry));
    cacheRemoteCustomers(items);
    const totalVal =
      !Array.isArray(raw) && raw && typeof raw === 'object'
        ? safeNumber((raw as { total?: unknown }).total, items.length)
        : items.length;
    const rawPeriod =
      !Array.isArray(raw) && raw && typeof raw === 'object'
        ? ((raw as { period?: CustomerOpPeriod | 'all' }).period || period)
        : period;
    return {
      data: { items, total: totalVal, period: rawPeriod },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: buildLocal(), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 3. 客户 360° 全景档案：GET /api/v1/customers/:id/360
// ============================================================================

export async function getCustomer360(
  id: string,
  options?: {
    fallback?: Customer360Payload;
    signal?: AbortSignal;
  }
): Promise<CustomerApiResult<Customer360Payload>> {
  const localCustomer =
    options?.fallback?.customer ??
    remoteCustomerCache.get(id) ??
    INITIAL_CUSTOMERS.find((c) => c.id === id) ??
    null;
  const fallbackData: Customer360Payload = options?.fallback ?? {
    customer: localCustomer,
    creditCode: localCustomer ? getCustomerCreditCode(localCustomer) : undefined,
  };

  if (!isRemoteApiMode()) {
    return { data: fallbackData, source: 'mock' };
  }

  try {
    const res = await request<Record<string, unknown>>(CUSTOMER_API_ENDPOINTS.detail360(id), {
      method: 'GET',
      signal: options?.signal,
    });
    const raw = res.data;
    if (!raw || typeof raw !== 'object') {
      return { data: fallbackData, source: 'remote' };
    }
    const rawCustomer = (raw.customer ?? (raw.id ? raw : null)) as Record<string, unknown> | null;
    const rawContacts = Array.isArray(raw.contacts) ? (raw.contacts as unknown[]) : undefined;
    const adaptedCustomer = rawCustomer
      ? normalizeRemoteCustomer(rawCustomer, rawContacts)
      : fallbackData.customer;

    if (adaptedCustomer) {
      cacheRemoteCustomers([adaptedCustomer]);
    }
    const creditCode =
      (typeof raw.creditCode === 'string' && normalizeCreditCode(raw.creditCode)) ||
      adaptedCustomer?.creditCode ||
      (adaptedCustomer ? getCustomerCreditCode(adaptedCustomer) : undefined);

    if (adaptedCustomer && creditCode) {
      registerCustomerCreditCode(adaptedCustomer.id, creditCode);
    }

    const rawTransfers = Array.isArray(raw.transfers)
      ? (raw.transfers as Record<string, unknown>[]).map((t) => ({
          fromOwnerId: String(t.fromOwnerId || ''),
          fromOwnerName: resolveUserDisplayName(t.fromOwnerId, String(t.fromOwnerId || '')),
          toOwnerId: String(t.toOwnerId || ''),
          toOwnerName: resolveUserDisplayName(t.toOwnerId, String(t.toOwnerId || '')),
          createdAt: toDateOnlyStr(t.createdAt) || String(t.createdAt || ''),
        }))
      : undefined;

    return {
      data: {
        ...fallbackData,
        ...(raw as Partial<Customer360Payload>),
        customer: adaptedCustomer,
        creditCode,
        transfers: rawTransfers,
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallbackData, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 4. 新建与更新客户：POST /api/v1/customers & PUT /api/v1/customers/:id
// ============================================================================

export async function createCustomer(
  payload: CreateCustomerPayload
): Promise<CustomerApiResult<CustomerRecord>> {
  const { creditCode, ...customerFields } = payload;
  const generatedId = `cus-${Date.now()}`;
  const generatedCode =
    customerFields.code ||
    `KH-${getTodayStr().slice(0, 4)}-${String(Math.floor(100000 + Math.random() * 899999))}`;

  const localRecord: CustomerRecord = {
    ...customerFields,
    id: generatedId,
    code: generatedCode,
    lastVisitAt: customerFields.lastVisitAt || getTodayStr(),
  };

  if (creditCode) {
    registerCustomerCreditCode(localRecord.id, creditCode);
    registerCustomerCreditCode(localRecord.name, creditCode);
  }

  if (!isRemoteApiMode()) {
    return { data: localRecord, source: 'mock' };
  }

  try {
    const res = await request<Partial<CustomerRecord>>(CUSTOMER_API_ENDPOINTS.list, {
      method: 'POST',
      body: JSON.stringify({
        ...customerFields,
        code: generatedCode,
        creditCode: normalizeCreditCode(creditCode) || undefined,
        ...(customerFields.annualTargetWan !== undefined
          ? { annualTarget: Math.round(Math.max(0, safeNumber(customerFields.annualTargetWan, 0)) * 10000) }
          : {}),
      }),
    });
    const created: CustomerRecord = {
      ...localRecord,
      ...(res.data || {}),
      id: res.data?.id || localRecord.id,
      code: res.data?.code || localRecord.code,
    };
    if (creditCode) {
      registerCustomerCreditCode(created.id, creditCode);
      registerCustomerCreditCode(created.name, creditCode);
    }
    cacheRemoteCustomers([created]);
    return { data: created, source: 'remote' };
  } catch (err) {
    return { data: localRecord, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function updateCustomer(
  id: string,
  payload: UpdateCustomerPayload
): Promise<CustomerApiResult<UpdateCustomerPayload & { id: string }>> {
  const { creditCode, ...patch } = payload;
  if (creditCode) {
    registerCustomerCreditCode(id, creditCode);
    if (patch.name) registerCustomerCreditCode(patch.name, creditCode);
  }

  const localResult = { id, ...patch, ...(creditCode ? { creditCode } : {}) };

  if (!isRemoteApiMode()) {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<CustomerRecord>(CUSTOMER_API_ENDPOINTS.byId(id), {
      method: 'PUT',
      body: JSON.stringify({
        ...patch,
        ...(creditCode ? { creditCode: normalizeCreditCode(creditCode) } : {}),
        ...(patch.annualTargetWan !== undefined
          ? { annualTarget: Math.round(Math.max(0, safeNumber(patch.annualTargetWan, 0)) * 10000) }
          : {}),
      }),
    });
    return { data: { ...localResult, ...(res.data || {}) }, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 5. 工商信息一键补全：GET /api/v1/customers/qixin-lookup
// ============================================================================

const QIXIN_MOCK_PRESETS: QixinBusinessInfo[] = [
  {
    name: '深圳汇川技术股份有限公司',
    shortName: '汇川技术',
    creditCode: '914403007488656882',
    legalRepresentative: '朱兴明',
    registeredCapital: '266,245 万元人民币',
    establishedDate: '2003-04-10',
    regStatus: '存续',
    isListed: '是',
    scale: '10000人以上',
    industry1: '先进制造',
    industry2: '工业自动化与驱动控制',
    address: '深圳市龙华区观澜高新技术产业园汇川技术总部大厦',
  },
  {
    name: '广州广电运通金融电子股份有限公司',
    shortName: '广电运通',
    creditCode: '91440101716340147K',
    legalRepresentative: '陈建良',
    registeredCapital: '248,338 万元人民币',
    establishedDate: '1999-07-08',
    regStatus: '存续',
    isListed: '是',
    scale: '10000人以上',
    industry1: '金融证券',
    industry2: '金融科技与智能设备',
    address: '广州市高新技术产业开发区科学城科林路 9 号',
  },
  {
    name: '深圳欣旺达电子股份有限公司',
    shortName: '欣旺达',
    creditCode: '91440300279446505E',
    legalRepresentative: '王威',
    registeredCapital: '186,221 万元人民币',
    establishedDate: '1997-12-09',
    regStatus: '存续',
    isListed: '是',
    scale: '10000人以上',
    industry1: '新能源与汽车',
    industry2: '动力电池与储能系统',
    address: '深圳市宝安区石岩街道石龙社区颐和路 2 号',
  },
  {
    name: '广东东鹏控股股份有限公司',
    shortName: '东鹏控股',
    creditCode: '91440600584718936M',
    legalRepresentative: '何新明',
    registeredCapital: '117,300 万元人民币',
    establishedDate: '2011-11-04',
    regStatus: '存续',
    isListed: '是',
    scale: '5000人以上',
    industry1: '先进制造',
    industry2: '家居建材与智能工厂',
    address: '佛山市禅城区江湾三路 8 号东鹏总部大厦',
  },
];

function synthesizeQixinInfo(keyword: string, existingCustomers?: CustomerRecord[]): QixinBusinessInfo {
  const trimmed = keyword.trim();
  const normKw = normalizeCompanyName(trimmed);
  const normCredit = normalizeCreditCode(trimmed);

  // 1. 若命中已有客户，直接返回该客户真实信息便于前端立即触发防撞单提示
  if (existingCustomers?.length) {
    const hitExisting = existingCustomers.find(
      (c) =>
        (normKw.length >= 2 &&
          (normalizeCompanyName(c.name).includes(normKw) ||
            normalizeCompanyName(c.shortName).includes(normKw))) ||
        (normCredit.length >= 10 && getCustomerCreditCode(c) === normCredit)
    );
    if (hitExisting) {
      return {
        name: hitExisting.name,
        shortName: hitExisting.shortName || hitExisting.name.slice(0, 4),
        creditCode: getCustomerCreditCode(hitExisting),
        legalRepresentative: '企业法定代表人',
        registeredCapital: hitExisting.isListed === '是' ? '50,000 万元人民币' : '5,000 万元人民币',
        establishedDate: '2012-06-18',
        regStatus: '存续',
        isListed: hitExisting.isListed,
        scale: hitExisting.scale || '2000-5000人',
        industry1: hitExisting.industry1,
        industry2: hitExisting.industry2,
        address: hitExisting.address || '深圳市南山区高新技术产业园',
      };
    }
  }

  // 2. 命中内置典型企业样本
  const preset = QIXIN_MOCK_PRESETS.find(
    (item) =>
      (normKw.length >= 2 &&
        (normalizeCompanyName(item.name).includes(normKw) ||
          normalizeCompanyName(item.shortName).includes(normKw))) ||
      (normCredit.length >= 10 && item.creditCode === normCredit)
  );
  if (preset) return preset;

  // 3. 按关键词智能推断行业、区域与 18 位信用代码
  const fullName = /公司|集团|中心|医院|银行|学院/.test(trimmed)
    ? trimmed
    : `${trimmed}科技有限公司`;
  const shortName = fullName
    .replace(/^(深圳|深圳市|广东|广东省|广州|广州市|北京|北京市|上海|上海市)/, '')
    .replace(/(股份)?(集团)?(有限)?(责任)?公司$/, '')
    .slice(0, 6) || trimmed.slice(0, 6);

  const industry1 = /医疗|生物|医院|药/.test(fullName)
    ? '医疗健康'
    : /银行|证券|金融|保险|基金/.test(fullName)
    ? '金融证券'
    : /能源|电力|光伏|电池|汽车/.test(fullName)
    ? '新能源与汽车'
    : /物流|供应链|快递|港/.test(fullName)
    ? '现代物流'
    : '先进制造';

  const industry2 =
    industry1 === '医疗健康'
      ? '医疗器械与智慧医院'
      : industry1 === '金融证券'
      ? '金融科技与数字化风控'
      : industry1 === '新能源与汽车'
      ? '智能网联与新能源装备'
      : industry1 === '现代物流'
      ? '智慧仓储与跨境物流'
      : '智能装备与信息化';

  const creditCode = isValidCreditCode(trimmed)
    ? normalizeCreditCode(trimmed)
    : getCustomerCreditCode({ id: `qixin-${normKw}`, name: fullName });

  return {
    name: fullName,
    shortName,
    creditCode,
    legalRepresentative: '张明远',
    registeredCapital: /集团|股份/.test(fullName) ? '18,000 万元人民币' : '3,000 万元人民币',
    establishedDate: '2016-05-12',
    regStatus: '存续',
    isListed: /股份/.test(fullName) ? '是' : '否',
    scale: /集团|股份/.test(fullName) ? '2000-5000人' : '500-2000人',
    industry1,
    industry2,
    address: /广州/.test(fullName)
      ? '广州市黄埔区科学城开源大道 11 号科技企业加速器 A3 栋'
      : '深圳市南山区高新技术产业园区科技中二路 A 栋 18F',
  };
}

export async function queryQixinBusinessInfo(
  keyword: string,
  options?: {
    existingCustomers?: CustomerRecord[];
    signal?: AbortSignal;
  }
): Promise<CustomerApiResult<QixinBusinessInfo>> {
  const localInfo = synthesizeQixinInfo(keyword, options?.existingCustomers);

  if (!isRemoteApiMode()) {
    return { data: localInfo, source: 'mock' };
  }

  try {
    const qs = buildQueryString({ keyword: keyword.trim() });
    // 同步通过全司目录查重接口预热缓存，确保撞单查重覆盖真实库记录
    void searchCustomerDirectory(
      { keyword: keyword.trim() },
      { fallbackCustomers: options?.existingCustomers, signal: options?.signal }
    ).catch(() => {});

    const res = await request<Partial<QixinBusinessInfo> & { industry?: string; legalPerson?: string }>(
      `${CUSTOMER_API_ENDPOINTS.qixinLookup}${qs}`,
      { method: 'GET', signal: options?.signal }
    );
    const remote = res.data;
    if (!remote || !remote.name) {
      return { data: localInfo, source: 'remote' };
    }
    const merged: QixinBusinessInfo = {
      ...localInfo,
      ...remote,
      name: remote.name,
      shortName: remote.shortName || deriveCompanyShortName(remote.name),
      creditCode:
        (remote.creditCode && normalizeCreditCode(remote.creditCode)) ||
        getCustomerCreditCode({ id: `qixin-${normalizeCompanyName(remote.name)}`, name: remote.name }),
      legalRepresentative:
        remote.legalRepresentative || remote.legalPerson || localInfo.legalRepresentative,
      industry1: remote.industry1 || remote.industry || localInfo.industry1,
      industry2: remote.industry2 || remote.industry || localInfo.industry2,
    };
    return { data: merged, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localInfo, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 6. 联系人决策树节点增删改：POST / DELETE /api/v1/customers/:id/contacts
// ============================================================================

export async function upsertContactNode(
  customerId: string,
  payload: UpsertContactNodePayload
): Promise<CustomerApiResult<CustomerContactItem>> {
  const localNode: CustomerContactItem = {
    id: payload.id || `ct-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    name: payload.name.trim(),
    gender: payload.gender || '男',
    dept: payload.dept?.trim() || '信息中心',
    title: payload.title?.trim() || '负责人',
    tendency: payload.stance || payload.tendency || '支持者',
    authority: payload.decisionRole || payload.authority || '选型决策',
    decisionRole: payload.decisionRole || '选型决策',
    stance: payload.stance || '支持者',
    phone: payload.phone?.trim() || '',
    email: payload.email?.trim() || '',
    status: payload.status || '在职',
    parentId: payload.parentId || undefined,
  };

  if (!isRemoteApiMode()) {
    return { data: localNode, source: 'mock' };
  }

  try {
    const res = await request<Record<string, unknown>>(CUSTOMER_API_ENDPOINTS.contacts(customerId), {
      method: 'POST',
      body: JSON.stringify(localNode),
    });
    const merged: CustomerContactItem = res.data
      ? {
          ...localNode,
          ...normalizeRemoteContact(res.data),
          dept:
            typeof res.data.dept === 'string' && res.data.dept.trim()
              ? res.data.dept.trim()
              : localNode.dept,
          status: res.data.status === '离职' ? '离职' : localNode.status,
          email:
            typeof res.data.email === 'string' && res.data.email.trim()
              ? res.data.email.trim()
              : localNode.email,
        }
      : localNode;
    return { data: merged, source: 'remote' };
  } catch (err) {
    return { data: localNode, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function deleteContactNode(
  customerId: string,
  contactId: string
): Promise<CustomerApiResult<{ id: string }>> {
  const localResult = { id: contactId };

  if (!isRemoteApiMode()) {
    return { data: localResult, source: 'mock' };
  }

  try {
    await request<void>(CUSTOMER_API_ENDPOINTS.contactById(customerId, contactId), {
      method: 'DELETE',
    });
    return { data: localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 7. 客户归属认领/划转申请与审批：POST /api/v1/customers/claim-requests
// ============================================================================

const REMOTE_CLAIM_REQUESTS_STORAGE_KEY = 'zhonganoa_remote_claim_requests_v1';
export const CLAIM_REQUESTS_UPDATED_EVENT = 'zhonganoa:claim-requests-updated';

async function requestCustomerJson<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<ApiResponse<T>> {
  const { timeoutMs = 15000, signal: externalSignal, ...fetchOpts } = options;
  const token = getAuthToken();
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOpts.headers || {}),
  };

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOpts,
      headers,
      signal: controller.signal,
    });

    if (response.status === 401) {
      setAuthToken(null);
      window.dispatchEvent(new CustomEvent('oa:auth-expired'));
      throw new Error('登录状态已过期，请重新登录');
    }

    let payload: Partial<ApiResponse<T>> | null = null;
    try {
      payload = (await response.json()) as Partial<ApiResponse<T>>;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const msg =
        payload && typeof payload.message === 'string' && payload.message.trim()
          ? payload.message.trim()
          : `接口请求失败 (${response.status})`;
      throw new Error(msg);
    }

    if (!payload || payload.code !== 0) {
      throw new Error(payload?.message?.trim() || '业务请求异常');
    }
    return payload as ApiResponse<T>;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

function isRealClaimRequestId(id: unknown): id is string {
  return typeof id === 'string' && id.trim().length > 0 && !id.trim().startsWith('ccr-');
}

export function listStoredRemoteClaimRequests(): CustomerClaimRequest[] {
  try {
    const raw = localStorage.getItem(REMOTE_CLAIM_REQUESTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomerClaimRequest =>
        Boolean(item && typeof item === 'object' && isRealClaimRequestId((item as CustomerClaimRequest).id))
    );
  } catch {
    return [];
  }
}

function persistStoredRemoteClaimRequests(list: CustomerClaimRequest[]): CustomerClaimRequest[] {
  try {
    localStorage.setItem(REMOTE_CLAIM_REQUESTS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLAIM_REQUESTS_UPDATED_EVENT));
  }
  return list;
}

export function saveStoredRemoteClaimRequest(record: CustomerClaimRequest): CustomerClaimRequest[] {
  if (!isRealClaimRequestId(record.id)) return listStoredRemoteClaimRequests();
  const current = listStoredRemoteClaimRequests();
  const next = [record, ...current.filter((item) => item.id !== record.id)];
  return persistStoredRemoteClaimRequests(next);
}

export function updateStoredRemoteClaimRequestStatus(
  id: string,
  status: '已同意' | '已驳回',
  handledAt = getNowMinuteStr()
): CustomerClaimRequest[] {
  const current = listStoredRemoteClaimRequests();
  const next = current.map((item) =>
    item.id === id ? { ...item, status, handledAt } : item
  );
  return persistStoredRemoteClaimRequests(next);
}

function mapBackendClaimStatus(raw: unknown): CustomerClaimRequest['status'] {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val === 'approved' || val === '已同意') return '已同意';
  if (val === 'rejected' || val === '已驳回') return '已驳回';
  return '待审批';
}

export async function submitClaimOrTransferRequest(
  payload: SubmitClaimRequestPayload
): Promise<CustomerApiResult<CustomerClaimRequest>> {
  const ownerEmp = payload.currentOwner
    ? ORG_EMPLOYEES.find((e) => e.name === payload.currentOwner)
    : undefined;
  const resolvedApprover =
    payload.approver?.trim() ||
    (ownerEmp?.manager && ownerEmp.manager !== '-' ? ownerEmp.manager : '陈志远');
  const code = `KHGS-${getTodayStr().slice(0, 7).replace('-', '')}-${String(Math.floor(Math.random() * 899 + 100))}`;
  const localResult: CustomerClaimRequest = {
    id: `ccr-${Date.now()}`,
    code,
    customerId: payload.customerId,
    customerName: payload.customerName || '',
    currentOwner: payload.currentOwner || '',
    applicant: payload.applicant?.trim() || '当前销售',
    applicantDept: payload.applicantDept?.trim() || '销售部',
    approver: resolvedApprover,
    reasonType: payload.reasonType,
    relationDesc: payload.relationDesc.trim(),
    status: '待审批',
    createdAt: getNowMinuteStr(),
  };

  if (!isRemoteApiMode()) {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await requestCustomerJson<{ id?: string; code?: string; status?: string }>(
      CUSTOMER_API_ENDPOINTS.claimRequests,
      {
        method: 'POST',
        body: JSON.stringify({
          customerId: payload.customerId,
          customerName: payload.customerName,
          currentOwner: payload.currentOwner,
          reasonType: payload.reasonType,
          relationDesc: payload.relationDesc.trim(),
          requestType: 'transfer',
          reason: `${payload.reasonType} ${payload.relationDesc.trim()}`.trim(),
        }),
      }
    );
    const remoteId = typeof res.data?.id === 'string' ? res.data.id.trim() : '';
    if (!isRealClaimRequestId(remoteId)) {
      return {
        data: localResult,
        source: 'fallback',
        fallbackReason: '服务端未返回有效的划转申请编号',
      };
    }
    const remoteRecord: CustomerClaimRequest = {
      ...localResult,
      id: remoteId,
      code:
        typeof res.data?.code === 'string' && res.data.code.trim()
          ? res.data.code.trim()
          : localResult.code,
      status: mapBackendClaimStatus(res.data?.status),
    };
    saveStoredRemoteClaimRequest(remoteRecord);
    return { data: remoteRecord, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export async function reviewClaimRequest(
  id: string,
  action: 'approve' | 'reject' | '已同意' | '已驳回',
  comment?: string
): Promise<CustomerApiResult<ReviewClaimRequestResult>> {
  const normalizedAction: 'approve' | 'reject' =
    action === 'approve' || action === '已同意' ? 'approve' : 'reject';
  const targetStatus: '已同意' | '已驳回' =
    normalizedAction === 'approve' ? '已同意' : '已驳回';
  const localResult: ReviewClaimRequestResult = {
    id,
    action: normalizedAction,
    status: targetStatus,
    comment: comment?.trim() || undefined,
    handledAt: getNowMinuteStr(),
  };

  if (!isRemoteApiMode()) {
    return { data: localResult, source: 'mock' };
  }

  const cleanId = id?.trim() || '';
  if (!isRealClaimRequestId(cleanId)) {
    return {
      data: localResult,
      source: 'fallback',
      fallbackReason: '该申请单编号无效，请重新发起归属划转申请',
    };
  }

  try {
    const res = await requestCustomerJson<{ id?: string; status?: string }>(
      CUSTOMER_API_ENDPOINTS.reviewClaimRequest(cleanId),
      {
        method: 'POST',
        body: JSON.stringify({
          action: normalizedAction,
          approved: normalizedAction === 'approve',
          comment: comment?.trim() || undefined,
          reviewComment: comment?.trim() || undefined,
        }),
      }
    );
    const resolvedId =
      typeof res.data?.id === 'string' && res.data.id.trim() ? res.data.id.trim() : cleanId;
    const resolvedStatus: '已同意' | '已驳回' =
      res.data?.status === 'rejected' || res.data?.status === '已驳回'
        ? '已驳回'
        : res.data?.status === 'approved' || res.data?.status === '已同意'
        ? '已同意'
        : targetStatus;
    const handledAt = getNowMinuteStr();
    updateStoredRemoteClaimRequestStatus(resolvedId, resolvedStatus, handledAt);
    return {
      data: {
        id: resolvedId,
        action: normalizedAction,
        status: resolvedStatus,
        comment: comment?.trim() || undefined,
        handledAt,
      },
      source: 'remote',
    };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 8. 客户批量交接：POST /api/v1/customers/transfer
// ============================================================================

export async function transferCustomers(
  payload: TransferCustomersPayload
): Promise<CustomerApiResult<TransferCustomersResult>> {
  const localResult: TransferCustomersResult = {
    transferredCount: payload.customerIds.length,
    customerIds: payload.customerIds,
    toOwner: payload.toOwner,
    transferredAt: getNowMinuteStr(),
  };

  if (!isRemoteApiMode()) {
    return { data: localResult, source: 'mock' };
  }

  try {
    const idempotencyKey = `transfer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const res = await request<TransferCustomersResult>(CUSTOMER_API_ENDPOINTS.transfer, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({
        ...payload,
        reason: payload.remark?.trim() || payload.reasonType,
      }),
    });
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 9. 转入 KA 铁三角运营池：POST /api/v1/customers/:id/iron-triangle
// ============================================================================

export async function promoteToIronTriangle(
  customerId: string,
  payload: PromoteIronTrianglePayload
): Promise<CustomerApiResult<{ customerId: string; promotedAt: string }>> {
  const localResult = {
    customerId,
    promotedAt: getNowMinuteStr(),
  };

  if (!isRemoteApiMode()) {
    return { data: localResult, source: 'mock' };
  }

  try {
    const res = await request<{ customerId: string; promotedAt: string }>(
      CUSTOMER_API_ENDPOINTS.ironTriangle(customerId),
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export const customerApi = {
  searchCustomerDirectory,
  checkCustomerDuplicate,
  listScopedCustomers,
  getCustomer360,
  createCustomer,
  updateCustomer,
  queryQixinBusinessInfo,
  upsertContactNode,
  deleteContactNode,
  submitClaimOrTransferRequest,
  reviewClaimRequest,
  listStoredRemoteClaimRequests,
  transferCustomers,
  promoteToIronTriangle,
};
