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
  listingKnown?: boolean;
  ownerResigned?: boolean;
  transferableCount?: number;
  wonCount?: number;
  lostCount?: number;
  renewalCount?: number;
  performance?: {
    month: string;
    periods: Record<string, { output: number; pipeline: number; target: number }>;
  };
  salesDept?: string;
  creditCode?: string;
  canRequestTransfer?: boolean;
  followStatus?: string;
};

export interface CustomerStaff {
  id: string;
  name: string;
  dept: string;
  title: string;
  sales: boolean;
}

export async function listCustomerStaff(signal: AbortSignal): Promise<CustomerStaff[]> {
  const { data } = await request<CustomerStaff[]>('/customers/staff', { signal });
  return data;
}

export async function setCustomerFollow(id: string, followed: boolean) {
  const { data } = await request<{ id: string; followed: boolean }>(
    `/customers/${encodeURIComponent(id)}/follow`, { method: 'PUT', body: JSON.stringify({ followed }) }
  );
  if (data?.id !== id || data.followed !== followed) throw new Error('关注状态未确认');
}

export function businessMonth() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit',
  }).format(new Date());
}

export function periodKey(month: string, period: CustomerOpPeriod, offset = 0) {
  const [year, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, m - 1 - offset * (period === 'year' ? 12 : period === 'quarter' ? 3 : 1), 1));
  if (period === 'year') return String(date.getUTCFullYear());
  if (period === 'quarter') return `${date.getUTCFullYear()}-Q${1 + Math.floor(date.getUTCMonth() / 3)}`;
  return date.toISOString().slice(0, 7);
}

export function customerPeriod(c: RemoteCustomerRecord, key: string) {
  const v = c.performance?.periods[key];
  return {
    actual: (v?.output ?? 0) / 10000,
    pipeline: (v?.pipeline ?? 0) / 10000,
    target: (v?.target ?? 0) / 10000,
  };
}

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
  contracts?: (HubRow & { signed?: boolean })[];
  expenses?: (HubRow & { type?: string })[];
  receipts?: { date: string; amount: number }[];
  tests?: HubRow[];
  deliveries?: HubRow[];
  tickets400?: HubRow[];
  mspTickets?: MspSyncedTicket[];
  assets?: CustomerAssetItem[];
  reports?: DailyReportRow[];
}

export type CreateCustomerPayload = Omit<CustomerRecord, 'id' | 'isListed'> & {
  isListed?: CustomerRecord['isListed'];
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
function resolveUserDisplayName(idOrName: unknown, fallback = ''): string {
  const raw = typeof idOrName === 'string' ? idOrName.trim() : '';
  if (!raw) return fallback;
  if (isRemoteApiMode()) return fallback || raw;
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
  return n / 10000;
}

export function normalizeRemoteContact(raw: unknown): CustomerContactItem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const decisionRole = String(r.decisionRole || r.authority || '选型决策');
  const stance = String(r.stance || r.tendency || '中立者');
  const status: '在职' | '离职' = r.status === '离职' ? '离职' : '在职';
  const parentId = typeof r.parentId === 'string' && r.parentId.trim() ? r.parentId.trim() : undefined;
  return {
    id: String(r.id || ''),
    name: String(r.name || '未命名联系人'),
    gender: String(r.gender || '男'),
    dept: String(r.dept || ''),
    title: String(r.title || ''),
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
  const id = String(r.id || '');
  const name = String(r.name || '未命名客户').trim();
  const code =
    typeof r.code === 'string' && r.code.trim()
      ? r.code.trim()
      : id;

  const ownerId = typeof r.ownerId === 'string' ? r.ownerId.trim() : '';
  const salesOwner =
    (typeof r.ownerName === 'string' && r.ownerName.trim()) ||
    (typeof r.salesOwner === 'string' && r.salesOwner.trim()) ||
    resolveUserDisplayName(ownerId, '未分配');


  const salesDept =
    (typeof r.deptName === 'string' && r.deptName.trim()) ||
    (typeof r.salesDept === 'string' && r.salesDept.trim()) ||
    '';

  const preSalesOwner = String(r.preSalesOwner || '');
  const afterSalesOwner = String(r.afterSalesOwner || '');

  const tier = normalizeCustomerTier(r.tier);
  const industry1 =
    (typeof r.industry1 === 'string' && r.industry1.trim()) ||
    (typeof r.industry === 'string' && r.industry.trim()) ||
    '—';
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

  const performance = r.performance as RemoteCustomerRecord['performance'];
  const quarterTargetWan = performance
    ? (performance.periods[periodKey(performance.month, 'quarter')]?.target ?? 0) / 10000
    : 0;
  const totalAmount = safeNumber(r.outputY1, 0);
  const mergedContactsRaw = Array.isArray(contactsRaw)
    ? contactsRaw
    : Array.isArray(r.contacts)
    ? (r.contacts as unknown[])
    : undefined;
  const contacts = mergedContactsRaw?.map(normalizeRemoteContact);

  const lifecycleStatus = r.lifecycleStatus as CustomerRecord['lifecycleStatus'];
  const fields = [r.name, r.industry, r.address, r.scale, r.creditCode, r.isListed, r.source, r.shortName];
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
    projectOwner: afterSalesOwner,
    preSalesOwner,
    afterSalesOwner,
    operationOwner: String(r.operationOwner || ''),
    coopCount: safeNumber(r.coopCount),
    transferableCount: safeNumber(r.transferableCount),
    wonCount: safeNumber(r.wonCount),
    lostCount: safeNumber(r.lostCount),
    renewalCount: safeNumber(r.renewalCount),
    performance,
    visitCount: safeNumber(r.visitCount),
    deliveryCount: safeNumber(r.deliveryCount),
    operationStatus: (r.operationStatus as CustomerRecord['operationStatus']) || '待经营',
    satisfaction: safeNumber(r.satisfaction),
    listingKnown: r.isListed === '是' || r.isListed === '否',
    isListed: r.isListed === '是' ? '是' : '否',
    lastVisitAt: lastVisitDate || '待跟进',
    unfollowedDays,
    profileCompleteness: safeNumber(r.profileCompleteness, Math.round(fields.filter(Boolean).length * 100 / fields.length)),
    projectCount: safeNumber(r.projectCount, 0),
    source: (typeof r.source === 'string' && r.source.trim()) || '企业客户建档',
    scale: typeof r.scale === 'string' ? r.scale.trim() : '',
    address: typeof r.address === 'string' ? r.address.trim() : '',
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
    relationshipLevel: r.relationshipLevel as CustomerRecord['relationshipLevel'],
    lifecycleStatus,
    followed: Boolean(r.followed),
    contacts,
  };
}

export function directoryItemToCustomerRecord(item: CustomerDirectoryItem): RemoteCustomerRecord {

  return {
    id: item.id,
    code: item.code,
    name: item.name,
    shortName: item.shortName || deriveCompanyShortName(item.name),
    tier: item.tier || '常规客户',
    industry1: item.industry1 || '—',
    industry2: item.industry2 || item.industry1 || '—',
    salesOwner: item.salesOwner,
    ownerId: item.ownerId,
    salesDept: item.salesDept,
    ownerResigned: item.ownerResigned,
    creditCode: item.creditCode && !item.creditCode.includes('*') ? item.creditCode : undefined,
    canRequestTransfer: item.canRequestTransfer,
    followStatus: item.followStatus || item.activityLabel,
    projectOwner: '',
    preSalesOwner: '',
    afterSalesOwner: '',
    operationOwner: '',
    coopCount: 0,
    visitCount: 0,
    deliveryCount: 0,
    operationStatus: '经营中',
    satisfaction: 0,
    isListed: '否',
    listingKnown: false,
    lastVisitAt: item.lastVisitAt || '—',
    unfollowedDays: item.unfollowedDays,
    profileCompleteness: 0,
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
  if (isRemoteApiMode()) return;
  creditCodeMemoryMap.set(customerKey, normalized);
  const store = loadCreditCodeStore();
  store[customerKey] = normalized;
  saveCreditCodeStore(store);
}

export function getCustomerCreditCode(customer: Pick<CustomerRecord, 'id' | 'code' | 'name'> & { creditCode?: string }): string {
  if (isRemoteApiMode()) return customer.creditCode || '';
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

  return customer.creditCode || '';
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
 * 客户全称 & 统一社会信用代码防撞单校验（仅使用本次授权的记录）
 */
export function findCustomerCollision(
  input: { name?: string; creditCode?: string; excludeId?: string },
  existingCustomers: CustomerRecord[]
): CustomerCollisionResult | null {
  const normCredit = normalizeCreditCode(input.creditCode);
  const normName = normalizeCompanyName(input.name);

  if (normCredit.length >= 15) {
    for (const c of existingCustomers) {
      if (input.excludeId && c.id === input.excludeId) continue;
      const existingCredit = getCustomerCreditCode(c);
      if (existingCredit === normCredit) {
        return { matchedBy: 'creditCode', customer: c, creditCode: existingCredit };
      }
    }
  }

  if (normName.length >= 4) {
    for (const c of existingCustomers) {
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
  const localHit = isRemoteApiMode() ? null : findCustomerCollision(input, options?.fallbackCustomers ?? INITIAL_CUSTOMERS);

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
      : id;
  const ownerId = typeof r.ownerId === 'string' ? r.ownerId.trim() : '';
  const salesOwner =
    (typeof r.ownerName === 'string' && r.ownerName.trim()) ||
    (typeof r.salesOwner === 'string' && r.salesOwner.trim()) ||
    resolveUserDisplayName(ownerId, '未分配');

  const salesDept =
    (typeof r.deptName === 'string' && r.deptName.trim()) ||
    (typeof r.salesDept === 'string' && r.salesDept.trim()) ||
    '';
  const ownerManager = String(r.ownerManager || '');
  const ownerResigned = r.ownerResigned === true;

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
    '—';

  const canViewDetail = r.canViewDetail === true;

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
    return { data: { items: [], total: 0 }, source: 'fallback', fallbackReason: getErrMessage(err) };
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
    return { data: { items: [], total: 0, period }, source: 'fallback', fallbackReason: getErrMessage(err) };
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
  if (!isRemoteApiMode()) return { data: options?.fallback ?? { customer: null }, source: 'mock' };

  try {
    const res = await request<Record<string, unknown>>(CUSTOMER_API_ENDPOINTS.detail360(id), {
      method: 'GET',
      signal: options?.signal,
    });
    const raw = res.data;
    if (!raw || typeof raw !== 'object') {
      throw new Error('未收到客户资料');
    }
    const rawCustomer = raw.customer as Record<string, unknown> | null;
    if (rawCustomer?.id !== id) throw new Error('客户编号不一致');
    for (const key of ['projects', 'contracts', 'assets', 'renewals', 'tests', 'deliveries', 'contacts']) {
      const rows = raw[key];
      if (rows !== undefined && (!Array.isArray(rows) || rows.some(row => row?.customerId !== id))) {
        throw new Error('客户关联资料不一致');
      }
    }
    const rawContacts = Array.isArray(raw.contacts) ? (raw.contacts as unknown[]) : undefined;
    const adaptedCustomer = rawCustomer
      ? normalizeRemoteCustomer(rawCustomer, rawContacts)
      : null;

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
          fromOwnerName: String(t.fromOwnerName || t.fromOwnerId || ''),
          toOwnerId: String(t.toOwnerId || ''),
          toOwnerName: String(t.toOwnerName || t.toOwnerId || ''),
          createdAt: toDateOnlyStr(t.createdAt) || String(t.createdAt || ''),
        }))
      : undefined;

    return {
      data: {
        ...(raw as Partial<Customer360Payload>),
        customer: adaptedCustomer,
        creditCode,
        transfers: rawTransfers,
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: { customer: null }, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 4. 新建与更新客户：POST /api/v1/customers & PUT /api/v1/customers/:id
// ============================================================================

export async function createCustomer(
  payload: CreateCustomerPayload
): Promise<CustomerApiResult<CustomerRecord>> {
  const { creditCode, ...customerFields } = payload;
  const generatedId = isRemoteApiMode() ? '' : `cus-${Date.now()}`;
  const generatedCode = isRemoteApiMode() ? undefined :
    customerFields.code ||
    `KH-${getTodayStr().slice(0, 4)}-${String(Math.floor(100000 + Math.random() * 899999))}`;

  const localRecord: CustomerRecord = {
    ...customerFields,
    isListed: customerFields.isListed ?? '否',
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
    const res = await requestCustomerJson<Partial<CustomerRecord>>(CUSTOMER_API_ENDPOINTS.list, {
      method: 'POST',
      body: JSON.stringify({
        ...customerFields,
        activeStatus: customerFields.lastVisitAt ? customerFields.activeStatus : undefined,
        creditCode: normalizeCreditCode(creditCode) || undefined,
        ...(customerFields.annualTargetWan !== undefined
          ? { annualTarget: Math.round(Math.max(0, safeNumber(customerFields.annualTargetWan, 0)) * 10000) }
          : {}),
      }),
    });
    if (!res.data?.id) throw new Error('未收到客户编号，请刷新后核对');
    const created = normalizeRemoteCustomer(res.data);
    if (creditCode) {
      registerCustomerCreditCode(created.id, creditCode);
      registerCustomerCreditCode(created.name, creditCode);
    }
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
    if (res.data?.id !== id) throw new Error('未确认客户保存结果');
    return { data: { ...localResult, ...res.data }, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

// ============================================================================
// 5. 工商信息一键补全：GET /api/v1/customers/qixin-lookup
// ============================================================================

export async function queryQixinBusinessInfo(
  keyword: string,
  options?: {
    signal?: AbortSignal;
  }
): Promise<CustomerApiResult<Partial<QixinBusinessInfo> & { name: string }>> {
  if (!isRemoteApiMode()) {
    throw new Error('工商查询未连接');
  }
  const qs = buildQueryString({ keyword: keyword.trim() });
  const res = await requestCustomerJson<Partial<QixinBusinessInfo> & { industry?: string; legalPerson?: string }>(
    `${CUSTOMER_API_ENDPOINTS.qixinLookup}${qs}`,
    { method: 'GET', signal: options?.signal }
  );
  const info = res.data;
  if (!info?.name?.trim()) throw new Error('暂无该企业的工商信息');
  return {
    source: 'remote',
    data: {
      ...info,
      name: info.name.trim(),
      creditCode: normalizeCreditCode(info.creditCode),
      legalRepresentative: info.legalRepresentative || info.legalPerson,
      industry1: info.industry1 || info.industry,
    },
  };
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
    dept: payload.dept?.trim() || '',
    title: payload.title?.trim() || '',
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
    if (!res.data?.id || res.data.customerId !== customerId) throw new Error('未确认联系人保存结果');
    return { data: normalizeRemoteContact(res.data), source: 'remote' };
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
    const res = await request<{ id: string }>(CUSTOMER_API_ENDPOINTS.contactById(customerId, contactId), {
      method: 'DELETE',
    });
    if (res.data?.id !== contactId) throw new Error('未确认联系人删除结果');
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

    if (getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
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
  const ownerEmp = !isRemoteApiMode() && payload.currentOwner
    ? ORG_EMPLOYEES.find((e) => e.name === payload.currentOwner)
    : undefined;
  const resolvedApprover =
    payload.approver?.trim() ||
    (ownerEmp?.manager && ownerEmp.manager !== '-' ? ownerEmp.manager : '');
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
    if (!res.data) throw new Error('未收到保存结果');
    return { data: res.data, source: 'remote' };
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
    if (res.data?.customerId !== customerId) throw new Error('未确认团队保存结果');
    return { data: res.data, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export interface PublicSeaPolicy {
  tier: string;
  enabled: boolean;
  maxUnfollowedDays: number;
  warnBeforeDays: number;
  cooldownDays: number;
}

async function publicSeaPolicies(items?: PublicSeaPolicy[], signal?: AbortSignal) {
  return (await request<PublicSeaPolicy[]>('/admin/crm/public-sea-policies',
    items ? { method: 'PUT', body: JSON.stringify({ items }), signal } : { signal })).data;
}

async function listPublicSea(signal: AbortSignal): Promise<RemoteCustomerRecord[]> {
  type SeaRow = Pick<CustomerDirectoryItem, 'id' | 'code' | 'name' | 'tier' | 'unfollowedDays'> & { industry: string };
  const { data } = await request<SeaRow[]>('/customers/public-sea', { signal });
  return data.map(row => directoryItemToCustomerRecord({
    ...row, industry1: row.industry, creditCode: '', salesOwner: '公海', salesDept: '',
    ownerManager: '', ownerResigned: false, activeStatus: '低活跃', activityLabel: '公海',
    canViewDetail: false, masked: true,
  }));
}

export const customerApi = {
  publicSeaPolicies,
  listPublicSea,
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
