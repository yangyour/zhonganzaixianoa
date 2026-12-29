import { listPublicContractTemplates, type ContractTemplateItem } from './businessRules.api';
import type { FeatureKey } from '@/config/editions';
import { INITIAL_HUB_DATA } from '@/mock/hubSeedData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import { API_MODE, downloadBlob, request } from '@/services/http';
import type {
  ApiMeta,
  ContractExecRecord,
  CustomerAssetItem,
  GenericRow,
  HubRow,
} from '@/types/oa';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';

export const CONTRACT_STAGE_NODES = [
  { key: '待审批', label: '待审批', pct: 10 },
  { key: '待采购', label: '待采购', pct: 30 },
  { key: '待入库', label: '待入库', pct: 50 },
  { key: '待出库', label: '待出库', pct: 70 },
  { key: '待交付', label: '待交付', pct: 90 },
  { key: '待核销', label: '待核销', pct: 95 },
  { key: '已完成', label: '已完成', pct: 100 },
] as const;

export type ContractStageNode = (typeof CONTRACT_STAGE_NODES)[number]['key'];

export type ContractSubTab =
  | 'main'
  | 'price'
  | 'payment'
  | 'purchase'
  | 'inbound'
  | 'outbound'
  | 'invoice'
  | 'return'
  | 'files'
  | 'address';

export interface ContractDetailTabDef {
  id: ContractSubTab;
  label: string;
  featureKey?: FeatureKey;
}

/**
 * 销售合同 10 联履约页签定义（严格绑定 FeatureKey）
 */
export const CONTRACT_DETAIL_TABS: readonly ContractDetailTabDef[] = [
  { id: 'main', label: '主信息' },
  { id: 'price', label: '价格审批', featureKey: 'sales.priceApproval' },
  { id: 'payment', label: '收款核销', featureKey: 'commerce.finance' },
  { id: 'purchase', label: '采购订单', featureKey: 'commerce.purchase' },
  { id: 'inbound', label: '入库单', featureKey: 'commerce.purchase' },
  { id: 'outbound', label: '出库单', featureKey: 'commerce.purchase' },
  { id: 'invoice', label: '开票信息', featureKey: 'commerce.finance' },
  { id: 'return', label: '销售退还', featureKey: 'commerce.purchase' },
  { id: 'files', label: '附件与签章' },
  { id: 'address', label: '地址变更' },
] as const;

export interface ApiCallResult<T> {
  data: T;
  source: 'remote' | 'mock' | 'fallback';
  fallbackReason?: string;
}

export interface AmountValidationResult {
  ok: boolean;
  remaining: number;
  excess: number;
  message?: string;
}

export interface ListSalesContractsParams {
  allPages?: boolean;
  tab?: string;
  channelId?: string;
  isAbnormal?: boolean;
  subGroup?: '总览' | '账期合同' | '7天临期/超期预警' | '7天临期与超期预警';
  stageNode?: string;
  businessType?: '全部' | '自产' | '过单';
  erpStatus?: '全部' | '已同步' | '待同步';
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface SalesContractMetrics {
  totalSales: number;
  totalPurchase?: number;
  totalReceived: number;
  unreceived: number;
  invoicedTotal: number;
  collectionRate: number;
  syncedCount: number;
}

export interface SalesContractListResult {
  items: HubRow[];
  stageCounts: Record<ContractStageNode, { count: number; amount: number }>;
  metrics: SalesContractMetrics;
  meta: ApiMeta;
}

export interface ContractSealSnapshot {
  templateSnapshot?: ContractTemplateItem;
  contractId: string;
  contractCode: string;
  sealNo: string;
  templateType: 'sales' | 'service';
  includePerforationSeal: boolean;
  signedAt: string;
  signerName: string;
  verifyCode: string;
  pdfDownloadPath: string;
}

export interface SignStandardContractPayload {
  templateId?: string;
  templateCode?: string;
  templateUpdatedAt?: string;
  contractCode?: string;
  templateType: 'sales' | 'service';
  includePerforationSeal?: boolean;
  signerName?: string;
  deliveryAddress?: string;
  remark?: string;
  idempotencyKey?: string;
}

export interface UrgeContractNodePayload {
  contractCode?: string;
  targetOwner?: string;
  channel?: 'wecom' | 'oa' | 'all';
  note?: string;
}

export interface UrgeContractNodeResult {
  contractId: string;
  node: string;
  targetOwner: string;
  sentAt: string;
  message: string;
}

export interface ContractFulfillmentCheckItem {
  key: string;
  label: string;
  done: boolean;
  owner: string;
  featureKey?: FeatureKey;
}

export interface VerificationRecord {
  id: string;
  amount: number;
  date: string;
  flowId?: string;
  purchaseOrderId?: string;
  operator: string;
  remark: string;
}

export interface CashFlowRecord {
  flowNo?: string;
  verifiedAmount?: number;
  id: string;
  accountName: string;
  counterparty: string;
  contractNo: string;
  tradeDate: string;
  credit: number;
  debit: number;
  verifier: string;
  summary: string;
}

export interface SalesContractFulfillmentAggregate {
  contract: HubRow | null;
  linkedPurchase: HubRow | null;
  purchaseOrders?: HubRow[];
  receiptVerifications?: VerificationRecord[];
  paymentVerifications?: VerificationRecord[];
  inboundRecords: ContractExecRecord[];
  outboundRecords: ContractExecRecord[];
  invoiceRecords: ContractExecRecord[];
  returnRecords: ContractExecRecord[];
  addressRecords: ContractExecRecord[];
  cashFlows: CashFlowRecord[];
  checklist: ContractFulfillmentCheckItem[];
  availableTabs: ContractDetailTabDef[];
  items?: { productName: string; quantity: number; unitPrice: number }[];
  priceApprovals?: { code: string; status: string; amount: number }[];
  purchaseInvoiceRecords?: ContractExecRecord[];
  sealedSnapshot: ContractSealSnapshot | null;
}

export interface FulfillmentFallbackContext {
  salesContracts?: HubRow[];
  purchaseContracts?: HubRow[];
  cashFlowRows?: GenericRow[];
  isFeatureEnabled?: (key: FeatureKey) => boolean;
}

export interface ListPurchaseOrdersParams {
  allPages?: boolean;
  status?: string;
  brand?: string;
  erpStatus?: '全部' | '已同步' | '待同步';
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface PurchaseOrderMetrics {
  totalAmt: number;
  paidAmt: number;
  unpaidAmt: number;
  invAmt: number;
  syncedCount: number;
  payRate: number;
  invRate: number;
}

export interface PurchaseOrderListResult {
  items: HubRow[];
  metrics: PurchaseOrderMetrics;
  meta: ApiMeta;
}

export interface CreatePurchaseOrderPayload {
  expiryDate?: string;
  title: string;
  supplierName: string;
  brand: string;
  amount: number;
  linkedContractCode?: string;
  linkedProjectId?: string;
  owner?: string;
  date?: string;
  remark?: string;
  idempotencyKey?: string;
}

export interface CreateInboundOrderPayload {
  purchaseOrderId?: string;
  contractId: string;
  hub?: 'salesContracts' | 'purchaseContracts';
  contractCode: string;
  customerName: string;
  brand?: string;
  productName?: string;
  warehouse?: string;
  snCodes: string[];
  warrantyYears?: number;
  remark?: string;
  date?: string;
  operator?: string;
  idempotencyKey?: string;
}

export interface InboundOrderResult {
  record: ContractExecRecord;
  warehouse: string;
  warrantyYears: number;
  syncedAssets: Omit<CustomerAssetItem, 'id'>[];
}

export interface CreateOutboundWithSnPayload {
  purchaseOrderId?: string;
  contractId: string;
  hub?: 'salesContracts' | 'purchaseContracts';
  contractCode: string;
  customerName: string;
  brand?: string;
  productName?: string;
  snCodes: string[];
  warrantyYears: number;
  logisticsNo?: string;
  recipient?: string;
  remark?: string;
  date?: string;
  operator?: string;
  idempotencyKey?: string;
}

export interface OutboundWithSnResult {
  record: ContractExecRecord;
  warrantyYears: number;
  serviceStart: string;
  serviceEnd: string;
  syncedAssets: Omit<CustomerAssetItem, 'id'>[];
}

export interface ListCashFlowsParams {
  contractNo?: string;
  counterparty?: string;
  direction?: 'all' | 'credit' | 'debit';
  keyword?: string;
}

export interface CreateReceiptVerificationPayload {
  contractId: string;
  contractCode: string;
  customerName?: string;
  contractTotalAmount: number;
  currentReceivedAmount: number;
  amount: number;
  bankFlowNo?: string;
  remark?: string;
  date?: string;
  operator?: string;
  idempotencyKey?: string;
}

export interface ReceiptVerificationResult {
  docNo: string;
  contractId: string;
  amount: number;
  nextReceivedAmount: number;
  remainingAmount: number;
  verifiedAt: string;
  bankFlowNo?: string;
  remark?: string;
}

export interface CreatePaymentVerificationPayload {
  purchaseOrderId: string;
  purchaseOrderCode: string;
  supplierName?: string;
  orderTotalAmount: number;
  currentPaidAmount: number;
  amount: number;
  bankFlowNo?: string;
  remark?: string;
  date?: string;
  operator?: string;
  idempotencyKey?: string;
}

export interface PaymentVerificationResult {
  docNo: string;
  purchaseOrderId: string;
  amount: number;
  nextPaidAmount: number;
  remainingAmount: number;
  verifiedAt: string;
  bankFlowNo?: string;
  remark?: string;
}

export interface CreateInvoicePayload {
  contractId: string;
  hub?: 'salesContracts' | 'purchaseContracts';
  contractCode: string;
  contractTotalAmount: number;
  currentInvoicedAmount: number;
  amount: number;
  invoiceType?: string;
  invoiceNo?: string;
  taxRate?: number;
  remark?: string;
  date?: string;
  operator?: string;
  idempotencyKey?: string;
}

export interface InvoiceResult {
  record: ContractExecRecord;
  invoiceType: string;
  taxRate: number;
  nextInvoicedAmount: number;
  remainingAmount: number;
}

export const COMMERCE_API_ENDPOINTS = {
  salesContracts: '/commerce/sales-contracts',
  salesContractFulfillment: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/fulfillment`,
  salesContractReturns: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/returns`,
  salesContractReviewDecision: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/review-decision`,
  commerceAnalyticsBoard: '/commerce/analytics-board',
  signStandardContract: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/seal`,
  standardContractPdf: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/pdf`,
  urgeContractNode: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/urge`,
  purchaseOrders: '/commerce/purchase-orders',
  inboundOrders: '/commerce/inbound-orders',
  outboundOrders: '/commerce/outbound-orders',
  cashFlows: '/finance/cash-flows',
  receiptVerifications: '/finance/receipt-verifications',
  paymentVerifications: '/finance/payment-verifications',
  invoices: '/finance/invoices',
} as const;

const SEAL_STORAGE_KEY = 'zhonganoa_contract_seals_v1';
const inFlightMap = new Map<string, Promise<unknown>>();

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== '全部') {
      search.set(k, String(v));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${rand}`;
}

async function runIdempotent<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightMap.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    inFlightMap.delete(key);
  });
  inFlightMap.set(key, promise);
  return promise;
}

function readSealStore(): Record<string, ContractSealSnapshot> {
  try {
    const raw = localStorage.getItem(SEAL_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, ContractSealSnapshot>;
  } catch {
    return {};
  }
}

function writeSealSnapshot(snapshot: ContractSealSnapshot): void {
  try {
    const map = readSealStore();
    map[snapshot.contractId] = snapshot;
    localStorage.setItem(SEAL_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 忽略受限环境存储异常
  }
}

export function getPersistedSealSnapshot(contractId: string): ContractSealSnapshot | null {
  if (API_MODE === 'remote') return null;
  const saved = readSealStore()[contractId];
  if (!saved) return null;
  return {
    ...saved,
    sealNo: saved.sealNo || '4403050892118',
    templateType: saved.templateType === 'service' ? 'service' : 'sales',
    includePerforationSeal: saved.includePerforationSeal !== false,
    signedAt: formatContractDateTime(saved.signedAt, getNowMinuteStr()),
    verifyCode: saved.verifyCode || `ESIGN-${(saved.contractCode || contractId).slice(-6)}`,
  };
}

export function clearPersistedSealSnapshot(contractId: string): void {
  try {
    const map = readSealStore();
    delete map[contractId];
    localStorage.setItem(SEAL_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 忽略
  }
}

/**
 * 统一合同日期格式化：截断/解析任意 ISO/RFC3339（含微秒与时区偏移）为 YYYY-MM-DD 或中文日期
 */
export function formatContractDate(
  value: unknown,
  style: 'iso' | 'zh' = 'iso',
  fallback = ''
): string {
  if (value === null || value === undefined || value === '') return fallback;

  let y = '';
  let m = '';
  let d = '';

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return fallback;
    y = String(value.getFullYear());
    m = String(value.getMonth() + 1).padStart(2, '0');
    d = String(value.getDate()).padStart(2, '0');
  } else {
    const raw = String(value).trim();
    if (!raw) return fallback;
    const match = raw.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
    if (match) {
      y = match[1];
      m = match[2].padStart(2, '0');
      d = match[3].padStart(2, '0');
    } else {
      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) return fallback || raw.slice(0, 10);
      y = String(parsed.getFullYear());
      m = String(parsed.getMonth() + 1).padStart(2, '0');
      d = String(parsed.getDate()).padStart(2, '0');
    }
  }

  return style === 'zh' ? `${y} 年 ${m} 月 ${d} 日` : `${y}-${m}-${d}`;
}

/**
 * 统一合同签章/核销时间格式化：输出 YYYY-MM-DD HH:mm，杜绝微秒与 T/+08:00 泄露
 */
export function formatContractDateTime(value: unknown, fallback = ''): string {
  if (value === null || value === undefined || value === '') return fallback;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return fallback;
    const datePart = formatContractDate(value, 'iso');
    const hh = String(value.getHours()).padStart(2, '0');
    const mm = String(value.getMinutes()).padStart(2, '0');
    return `${datePart} ${hh}:${mm}`;
  }

  const raw = String(value).trim();
  if (!raw) return fallback;
  const match = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2}))?/);
  if (match) {
    const datePart = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
    if (match[4] && match[5]) {
      return `${datePart} ${match[4].padStart(2, '0')}:${match[5].padStart(2, '0')}`;
    }
    return datePart;
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return formatContractDate(raw, 'iso', fallback);
  return formatContractDateTime(parsed, fallback);
}

/**
 * 解析批量输入的设备 SN 序列号（支持中英文逗号、分号、空格与换行分隔并自动去重）
 */
export function parseSnCodes(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，;；\s\n\r]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

/**
 * 根据起始日期与维保年限精确计算维保到期日
 */
export function computeWarrantyEndDate(startDate: string, warrantyYears: number): string {
  const safeYears = Math.max(1, Math.min(10, Math.round(Number(warrantyYears) || 1)));
  const base = /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : getTodayStr();
  const [y, m, d] = base.split('-').map(Number);
  const target = new Date(y + safeYears, (m || 1) - 1, d || 1);
  return getTodayStr(target);
}

/**
 * 金额脱敏格式化（严格配合 field:unmaskAmount 权限）
 */
export function maskMoneyText(
  amount: number | undefined,
  canUnmask: boolean,
  unit: 'yuan' | 'wan' = 'yuan'
): string {
  if (!canUnmask) {
    return unit === 'wan' ? '¥ **.*万' : '¥ ***,***';
  }
  if (amount == null || !Number.isFinite(amount)) return '—';
  const safe = amount;
  if (unit === 'wan') {
    return `¥${(safe / 10000).toFixed(1)}万`;
  }
  return `¥${safe.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
}

/**
 * 收款核销实时超额校验：严禁累计核销额超过合同总额
 */
export function validateReceiptAmount(
  inputAmount: number,
  contractTotal: number,
  alreadyReceived: number
): AmountValidationResult {
  const remaining = Math.max(0, Number((contractTotal - alreadyReceived).toFixed(2)));
  if (Number(inputAmount.toFixed(2)) !== inputAmount) {
    return { ok: false, remaining, excess: 0, message: '金额最多保留两位小数' };
  }
  if (!Number.isFinite(inputAmount) || inputAmount <= 0) {
    return { ok: false, remaining, excess: 0, message: '请输入大于 0 的核销金额' };
  }
  if (remaining <= 0) {
    return { ok: false, remaining: 0, excess: inputAmount, message: '该合同已全额回款，无需继续核销' };
  }
  if (inputAmount > remaining) {
    const excess = Number((inputAmount - remaining).toFixed(2));
    return {
      ok: false,
      remaining,
      excess,
      message: `本次核销超出待收尾款 ¥${excess.toLocaleString('zh-CN')}（最多可核销 ¥${remaining.toLocaleString('zh-CN')}）`,
    };
  }
  return { ok: true, remaining, excess: 0 };
}

/**
 * 采购付款核销实时超额校验：严禁累计付款额超过采购总额
 */
export function validatePaymentAmount(
  inputAmount: number,
  orderTotal: number,
  alreadyPaid: number
): AmountValidationResult {
  const remaining = Math.max(0, Number((orderTotal - alreadyPaid).toFixed(2)));
  if (Number(inputAmount.toFixed(2)) !== inputAmount) {
    return { ok: false, remaining, excess: 0, message: '金额最多保留两位小数' };
  }
  if (!Number.isFinite(inputAmount) || inputAmount <= 0) {
    return { ok: false, remaining, excess: 0, message: '请输入大于 0 的付款金额' };
  }
  if (remaining <= 0) {
    return { ok: false, remaining: 0, excess: inputAmount, message: '该采购单货款已全部付清' };
  }
  if (inputAmount > remaining) {
    const excess = Number((inputAmount - remaining).toFixed(2));
    return {
      ok: false,
      remaining,
      excess,
      message: `本次付款超出剩余应付 ¥${excess.toLocaleString('zh-CN')}（最多可付 ¥${remaining.toLocaleString('zh-CN')}）`,
    };
  }
  return { ok: true, remaining, excess: 0 };
}

/**
 * 销项/进项开票实时超额校验：严禁累计开票额超过合同含税总额
 */
export function validateInvoiceAmount(
  inputAmount: number,
  contractTotal: number,
  alreadyInvoiced: number
): AmountValidationResult {
  const remaining = Math.max(0, Number((contractTotal - alreadyInvoiced).toFixed(2)));
  if (Number(inputAmount.toFixed(2)) !== inputAmount) {
    return { ok: false, remaining, excess: 0, message: '金额最多保留两位小数' };
  }
  if (!Number.isFinite(inputAmount) || inputAmount <= 0) {
    return { ok: false, remaining, excess: 0, message: '请输入大于 0 的开票金额' };
  }
  if (remaining <= 0) {
    return { ok: false, remaining: 0, excess: inputAmount, message: '该合同已全额开票，不可继续开票' };
  }
  if (inputAmount > remaining) {
    const excess = Number((inputAmount - remaining).toFixed(2));
    return {
      ok: false,
      remaining,
      excess,
      message: `本次开票超出待开票余额 ¥${excess.toLocaleString('zh-CN')}（最多可开 ¥${remaining.toLocaleString('zh-CN')}）`,
    };
  }
  return { ok: true, remaining, excess: 0 };
}

/**
 * 根据套餐开关动态裁剪销售合同 9 联详情页签
 */
export function getVisibleContractTabs(
  isFeatureEnabled?: (key: FeatureKey) => boolean
): ContractDetailTabDef[] {
  if (!isFeatureEnabled) return [...CONTRACT_DETAIL_TABS];
  return CONTRACT_DETAIL_TABS.filter((t) => !t.featureKey || isFeatureEnabled(t.featureKey));
}

function normalizeAlertSubGroup(subGroup?: string): string | undefined {
  if (!subGroup || subGroup === '总览') return undefined;
  if (subGroup === '7天临期与超期预警' || subGroup === '7天临期/超期预警') {
    return '7天临期/超期预警';
  }
  return subGroup;
}

function computeStageCounts(rows: HubRow[]): Record<ContractStageNode, { count: number; amount: number }> {
  const map = {} as Record<ContractStageNode, { count: number; amount: number }>;
  for (const n of CONTRACT_STAGE_NODES) {
    map[n.key] = { count: 0, amount: 0 };
  }
  for (const row of rows) {
    const node = (row.contractStageNode || (row.status === '已完成' ? '已完成' : '待采购')) as ContractStageNode;
    if (map[node]) {
      map[node].count += 1;
      map[node].amount += row.amount || 0;
    }
  }
  return map;
}

function computeSalesMetrics(rows: HubRow[]): SalesContractMetrics {
  const totalSales = rows.reduce((s, r) => s + (r.amount || 0), 0);
  const costs = rows.filter(r => r.purchaseAmount != null);
  const totalPurchase = costs.length
    ? costs.reduce((sum, r) => sum + Math.round(r.purchaseAmount! * 100), 0) / 100
    : undefined;
  const totalReceived = rows.reduce((s, r) => s + (r.receivedAmount || 0), 0);
  const unreceived = Math.max(0, totalSales - totalReceived);
  const invoicedTotal = rows.reduce((s, r) => s + (r.invoiceAmount || 0), 0);
  const collectionRate = totalSales > 0 ? Math.round((totalReceived / totalSales) * 100) : 0;
  const syncedCount = rows.filter((r) => r.erpSynced && r.financeSynced).length;
  return {
    totalSales,
    totalPurchase,
    totalReceived,
    unreceived,
    invoicedTotal,
    collectionRate,
    syncedCount,
  };
}

function mapGenericRowsToCashFlows(rows?: GenericRow[]): CashFlowRecord[] {
  const source = rows ?? MODULE_SCHEMAS.lx_receipt_list?.rows ?? [];
  return source.map((r) => ({
    id: String(r.id),
    accountName: String(r.accountName ?? ''),
    counterparty: String(r.counterparty ?? ''),
    contractNo: String(r.contractNo ?? ''),
    tradeDate: String(r.tradeDate ?? ''),
    credit: Number(r.credit ?? 0),
    debit: Number(r.debit ?? 0),
    verifier: String(r.verifier ?? ''),
    summary: String(r.summary ?? ''),
  }));
}

const VALID_STAGE_NODE_SET = new Set<string>(CONTRACT_STAGE_NODES.map((n) => n.key));
const STAGE_PCT_MAP = new Map<ContractStageNode, number>(
  CONTRACT_STAGE_NODES.map((n) => [n.key, n.pct])
);

function toSafeNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed.includes('*')) return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return undefined;
  if (typeof value === 'string' && value.includes('*')) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toDateOnly(value: unknown, fallback = ''): string {
  return formatContractDate(value, 'iso', fallback);
}

function normalizeOwnerName(value: unknown, fallback = '未分配'): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed && trimmed !== '未知' && trimmed !== '未分配') {
      return trimmed;
    }
  }
  return fallback;
}

function normalizeStageNode(raw: unknown, status?: string): ContractStageNode {
  if (typeof raw === 'string' && VALID_STAGE_NODE_SET.has(raw)) {
    return raw as ContractStageNode;
  }
  return status === '已完成' ? '已完成' : '待采购';
}

export type ContractRejectMajorCategory = '厂家原因' | '商务原因' | '渠道原因';

export const CONTRACT_REJECT_MAJOR_CATEGORIES: readonly ContractRejectMajorCategory[] = [
  '厂家原因',
  '商务原因',
  '渠道原因',
] as const;

export const CONTRACT_REJECT_DETAIL_REASONS = [
  '税率修改',
  '渠道更改',
  '价格调整',
  '项目类型',
  '服务类型',
  '业务归属',
  '基础信息',
  '付款方式',
  '服务时间',
] as const;

export type ContractRejectDetailReason = (typeof CONTRACT_REJECT_DETAIL_REASONS)[number];

export interface SalesContractProductItem {
  id: string;
  contractId: string;
  contractCode: string;
  contractTitle: string;
  channelId: string;
  channelName: string;
  channelCategory: string;
  customer: string;
  owner: string;
  brand: string;
  productLine: string;
  productName: string;
  productModel: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  taxRate: number;
  serviceMode: string;
  overallDiscountPct: number;
  isAbnormal: boolean;
  stageNode: ContractStageNode;
  date: string;
}

export interface SalesContractReturnRecord {
  id: string;
  returnNo: string;
  contractId: string;
  contractCode: string;
  productName: string;
  quantity: number;
  refundAmount: number;
  snCodes: string[];
  reason: string;
  status: '已登记' | '已退库' | '已冲销';
  operatorId: string;
  operatorName: string;
  createdAt: string;
}

export interface CreateSalesContractReturnPayload {
  contractCode?: string;
  productName: string;
  quantity: number;
  refundAmount: number;
  snCodes?: string[];
  reason: string;
  operatorId?: string;
  operatorName?: string;
}

export interface ContractRejectionLogRecord {
  id: string;
  contractId: string;
  contractCode: string;
  contractTitle: string;
  channelName: string;
  customer: string;
  majorCategory: ContractRejectMajorCategory;
  detailReason: string;
  comment: string;
  reviewerId: string;
  reviewerName: string;
  createdAt: string;
}

export interface SubmitContractReviewDecisionPayload {
  contractId: string;
  contractCode?: string;
  contractTitle?: string;
  channelName?: string;
  customer?: string;
  decision: 'approve' | 'reject';
  majorCategory?: ContractRejectMajorCategory;
  detailReason?: string;
  comment?: string;
  reviewerId?: string;
  reviewerName?: string;
}

export interface SubmitContractReviewDecisionResult {
  contractId: string;
  decision: 'approve' | 'reject';
  nextStageNode: ContractStageNode;
  rejectionLog?: ContractRejectionLogRecord;
  reviewedAt: string;
}

export type CommerceAnalyticsGranularity = 'WEEK' | 'MONTH' | 'YEAR' | 'CUSTOM';

export interface CommerceAnalyticsBoardParams {
  granularity: CommerceAnalyticsGranularity;
  startDate?: string;
  endDate?: string;
  handlerId?: string;
  channelId?: string;
  customerId?: string;
}

export interface CommerceWorkloadRow {
  userId: string;
  userName: string;
  normalSalesCount: number;
  abnormalSalesCount: number;
  purchaseCount: number;
  loanCount: number;
  totalCount: number;
}

export interface CommerceStageBreakdownItem {
  stage: string;
  count: number;
  amount: number;
}

export interface CommerceAnalyticsBoardData {
  granularity: CommerceAnalyticsGranularity;
  kpis: {
    salesContractCount: number;
    salesContractAmount: number;
    purchaseContractCount: number;
    purchaseContractAmount: number;
    loanOrderCount: number;
    abnormalContractCount: number;
    receivableAmount: number;
  };
  workloadRanking: CommerceWorkloadRow[];
  salesStageBreakdown: CommerceStageBreakdownItem[];
  purchaseStageBreakdown: CommerceStageBreakdownItem[];
  rejectionByCategory: { category: ContractRejectMajorCategory; count: number }[];
  rejectionByDetail: { reason: string; count: number; sharePct: number }[];
  recentRejections: ContractRejectionLogRecord[];
  handlers: { id: string; name: string }[];
  channels: { id: string; name: string }[];
  customers: { id: string; name: string }[];
}

export type NormalizedSalesContractRow = HubRow & {
  fulfillmentMode?: string;
  contractTemplateMode?: string;
  clausePreset?: string;
  countersignedPdfKey?: string;
  paymentTermDays?: number;
  warning?: string;
  sealed?: boolean;
  templateType?: 'sales' | 'service';
  includePerforationSeal?: boolean;
  sealedPdfKey?: string;
  sealedAt?: string;
  signerName?: string;
  channelId?: string;
  channelName?: string;
  channelCategory?: string;
  overallDiscountPct?: number;
  priceApprovalNo?: string;
  vendorOrderNo?: string;
  isSpecialOrder?: boolean;
  isAbnormal?: boolean;
  abnormalType?: string;
  abnormalNote?: string;
  downPaymentAmount?: number;
  tailPaymentAmount?: number;
  trainingFee?: number;
  fundingInterest?: number;
  actualProfit?: number;
  commerceHandlerId?: string;
  commerceHandlerName?: string;
  serviceStartDate?: string;
  serviceEndDate?: string;
  isRenewed?: boolean;
  productItems?: SalesContractProductItem[];
};

export type NormalizedPurchaseOrderRow = HubRow & {
  contractId?: string;
  inboundStatus?: '待到货' | '部分入库' | '已入库';
  inboundProgress?: number;
  inboundBatches?: number;
  inboundSnCount?: number;
  outboundBatches?: number;
};

export function extractRemoteSealSnapshot(row: HubRow | null | undefined): ContractSealSnapshot | null {
  if (!row) return null;
  const ext = row as NormalizedSalesContractRow;
  if (!ext.sealed) return null;
  const code = row.code || row.id;
  const signedAt = ext.sealedAt
    ? formatContractDateTime(ext.sealedAt, getTodayStr())
    : formatContractDate(row.date, 'iso', getTodayStr());
  return {
    contractId: row.id,
    contractCode: code,
    sealNo: '4403050892118',
    templateType: ext.templateType || 'sales',
    includePerforationSeal: ext.includePerforationSeal !== false,
    signedAt,
    signerName: ext.signerName || row.owner || '系统签署',
    verifyCode: ext.sealedPdfKey ? `ESIGN-${ext.sealedPdfKey.replace(/^commerce\/seals\//, '').replace(/\.pdf$/, '')}` : '',
    pdfDownloadPath: COMMERCE_API_ENDPOINTS.standardContractPdf(row.id),
  };
}

export function normalizePurchaseOrderRow(
  raw: unknown,
  fallbackOwner = '未分配'
): NormalizedPurchaseOrderRow {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(r.id ?? r.code ?? r.orderNo ?? '');
  const code = String(r.code ?? r.orderNo ?? r.order_no ?? id);
  const status = String(r.status ?? '待入库').trim() || '待入库';
  const amount = toOptionalNumber(r.amount ?? r.totalAmount ?? r.total_amount);
  const paidAmount = toOptionalNumber(
    r.paidAmount ?? r.paid_amount ?? r.receivedAmount ?? r.received_amount
  );
  const invoiceAmount = toOptionalNumber(r.invoiceAmount ?? r.invoicedAmount ?? r.invoiced_amount);
  const inboundBatches = Math.max(
    0,
    Math.round(toSafeNumber(r.inboundBatches ?? r.inbound_batches, 0))
  );
  const inboundSnCount = Math.max(
    0,
    Math.round(toSafeNumber(r.inboundSnCount ?? r.inbound_sn_count, 0))
  );
  const outboundBatches = Math.max(
    0,
    Math.round(toSafeNumber(r.outboundBatches ?? r.outbound_batches, 0))
  );

  const statusImpliesInboundDone =
    status === '已入库' || status === '待出库' || status === '已出库' || status === '已完成';
  const rawInboundStatus = typeof r.inboundStatus === 'string' ? r.inboundStatus.trim() : '';
  let inboundStatus: '待到货' | '部分入库' | '已入库';
  if (
    rawInboundStatus === '已入库' ||
    statusImpliesInboundDone ||
    outboundBatches > 0
  ) {
    inboundStatus = '已入库';
  } else if (
    rawInboundStatus === '部分入库' ||
    status === '部分入库' ||
    inboundBatches > 0
  ) {
    inboundStatus = '部分入库';
  } else {
    inboundStatus = '待到货';
  }

  const rawInboundProgress = toOptionalNumber(r.inboundProgress ?? r.inbound_progress);
  const inboundProgress =
    inboundStatus === '已入库'
      ? 100
      : inboundStatus === '部分入库'
      ? Math.max(50, Math.min(95, Math.round(rawInboundProgress ?? 60)))
      : 0;

  const rawProgress = toOptionalNumber(r.progress ?? r.progressPct);
  const derivedProgress =
    status === '已完成'
      ? 100
      : status === '已出库'
      ? 90
      : status === '待出库' || status === '已入库'
      ? 75
      : status === '部分入库'
      ? 60
      : status === '待入库'
      ? 45
      : status === '审批中' || status === '待审批'
      ? 20
      : status === '草稿'
      ? 10
      : 50;

  const execRecords = Array.isArray(r.contractExecRecords)
    ? (r.contractExecRecords as ContractExecRecord[]).map((rec) => ({
        ...rec,
        date: toDateOnly(rec.date, getTodayStr()),
      }))
    : undefined;

  return {
    id: id || `po-${code}`,
    code: code || '-',
    contractId:
      typeof r.contractId === 'string' && r.contractId.trim()
        ? r.contractId.trim()
        : typeof r.contract_id === 'string' && r.contract_id.trim()
        ? r.contract_id.trim()
        : undefined,
    title: String(r.title ?? '未命名采购合同'),
    customer: String(r.customer ?? r.supplierName ?? r.supplier_name ?? '上游供应商'),
    owner: normalizeOwnerName(r.owner ?? r.ownerName ?? r.owner_name, fallbackOwner),
    amount,
    receivedAmount: paidAmount,
    invoiceAmount,
    brand: typeof r.brand === 'string' ? r.brand.trim() : '',
    status,
    progress: Math.max(0, Math.min(100, Math.round(rawProgress ?? derivedProgress))),
    date: toDateOnly(r.date ?? r.createdAt ?? r.created_at, ''),
    expiryDate: toDateOnly(r.expiryDate ?? r.dueDate ?? r.due_date, '') || undefined,
    linkedContractCode:
      typeof r.linkedContractCode === 'string' && r.linkedContractCode.trim()
        ? r.linkedContractCode.trim()
        : typeof r.linked_contract_code === 'string' && r.linked_contract_code.trim()
        ? r.linked_contract_code.trim()
        : undefined,
    linkedProjectId:
      typeof r.linkedProjectId === 'string' && r.linkedProjectId.trim()
        ? r.linkedProjectId.trim()
        : undefined,
    erpSynced: Boolean(r.erpSynced ?? r.erp_synced),
    financeSynced: Boolean(r.financeSynced ?? r.finance_synced),
    extra: typeof r.extra === 'string' ? r.extra : undefined,
    contractExecRecords: execRecords,
    inboundStatus,
    inboundProgress,
    inboundBatches,
    inboundSnCount,
    outboundBatches,
  };
}

export function purchaseApproved(row: HubRow) {
  return ['待入库', '部分入库', '已入库', '待出库', '已出库', '已完成'].includes(row.status);
}

function normalizePurchaseOrderListResponse(
  raw: unknown,
  page: number,
  pageSize: number
): PurchaseOrderListResult {
  const buildFromItems = (
    items: NormalizedPurchaseOrderRow[],
    rawMetrics?: Record<string, unknown>,
    metaRaw?: Record<string, unknown>,
    totalHint?: unknown
  ): PurchaseOrderListResult => {
    const approved = items.filter(purchaseApproved);
    const computedTotal = approved.reduce((s, r) => s + (r.amount || 0), 0);
    const computedPaid = approved.reduce((s, r) => s + (r.receivedAmount || 0), 0);
    const computedInv = approved.reduce((s, r) => s + (r.invoiceAmount || 0), 0);
    const syncedCount = items.filter((r) => r.erpSynced).length;
    const totalAmt = toOptionalNumber(rawMetrics?.totalAmt) ?? computedTotal;
    const paidAmt = toOptionalNumber(rawMetrics?.paidAmt) ?? computedPaid;
    const invAmt = toOptionalNumber(rawMetrics?.invAmt) ?? computedInv;
    return {
      items,
      metrics: {
        totalAmt,
        paidAmt,
        unpaidAmt: toOptionalNumber(rawMetrics?.unpaidAmt) ?? Math.max(0, totalAmt - paidAmt),
        invAmt,
        syncedCount: toOptionalNumber(rawMetrics?.syncedCount) ?? syncedCount,
        payRate:
          toOptionalNumber(rawMetrics?.payRate) ??
          (totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0),
        invRate:
          toOptionalNumber(rawMetrics?.invRate) ??
          (totalAmt > 0 ? Math.round((invAmt / totalAmt) * 100) : 0),
      },
      meta: {
        page: Math.max(1, Math.round(toSafeNumber(metaRaw?.page, page))),
        pageSize: Math.max(1, Math.round(toSafeNumber(metaRaw?.pageSize, pageSize))),
        total: Math.max(
          items.length,
          Math.round(toSafeNumber(metaRaw?.total ?? totalHint, items.length))
        ),
      },
    };
  };

  if (Array.isArray(raw)) {
    const items = raw.map((item) => normalizePurchaseOrderRow(item));
    return buildFromItems(items);
  }
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawItems = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.list)
    ? obj.list
    : Array.isArray(obj.rows)
    ? obj.rows
    : [];
  const items = rawItems.map((item) => normalizePurchaseOrderRow(item));
  const rawMetrics =
    obj.metrics && typeof obj.metrics === 'object'
      ? (obj.metrics as Record<string, unknown>)
      : undefined;
  const metaRaw =
    obj.meta && typeof obj.meta === 'object' ? (obj.meta as Record<string, unknown>) : undefined;
  return buildFromItems(items, rawMetrics, metaRaw, obj.total);
}

function normalizeExecRecord(
  raw: unknown,
  defaultKind: ContractExecRecord['kind']
): ContractExecRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? r.code ?? `${defaultKind}-${Date.now()}`);
  const kindRaw = String(r.kind ?? defaultKind);
  const kind: ContractExecRecord['kind'] =
    kindRaw === 'inbound' ||
    kindRaw === 'outbound' ||
    kindRaw === 'invoice' ||
    kindRaw === 'return' ||
    kindRaw === 'address'
      ? kindRaw
      : defaultKind;
  const snRaw = Array.isArray(r.snCodes)
    ? r.snCodes.map((s) => String(s).trim()).filter(Boolean)
    : undefined;
  return {
    id,
    kind,
    ...(r.purchaseOrderId ? { purchaseOrderId: String(r.purchaseOrderId) } : {}),
    code: String(r.code ?? id),
    date: toDateOnly(r.date ?? r.createdAt, getTodayStr()),
    amount: toOptionalNumber(r.amount),
    snCodes: snRaw && snRaw.length > 0 ? snRaw : undefined,
    address: typeof r.address === 'string' ? r.address : undefined,
    remark: [r.invoiceType, r.remark || r.productName].filter(Boolean).join(' · '),
    operator: String(r.operator ?? r.operatorName ?? '系统'),
  };
}

function normalizeExecRecordList(
  raw: unknown,
  defaultKind: ContractExecRecord['kind']
): ContractExecRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizeExecRecord(item, defaultKind))
    .filter((item): item is ContractExecRecord => item !== null);
}

function normalizeCashFlowList(raw: unknown): CashFlowRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((r, idx) => ({
      flowNo: typeof r.flowNo === 'string' ? r.flowNo : undefined,
      verifiedAmount: toOptionalNumber(r.verifiedAmount),
      id: String(r.id ?? r.flowNo ?? `cf-${idx}`),
      accountName: String(r.accountName ?? ''),
      counterparty: String(r.counterparty ?? ''),
      contractNo: String(r.contractNo ?? ''),
      tradeDate: toDateOnly(r.tradeDate ?? r.createdAt, ''),
      credit: toSafeNumber(r.credit, 0),
      debit: toSafeNumber(r.debit, 0),
      verifier: String(r.verifier ?? r.operatorName ?? ''),
      summary: String(r.summary ?? r.direction ?? '对公收款'),
    }));
}

export function normalizeSalesContractRow(raw: unknown): NormalizedSalesContractRow {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(r.id ?? r.code ?? r.contractNo ?? '');
  const code = String(r.code ?? r.contractNo ?? r.contract_no ?? id);
  const status = String(r.status ?? '进行中');
  const stageNode = normalizeStageNode(
    r.contractStageNode ?? r.fulfillmentNode ?? r.fulfillment_node,
    status
  );
  const amount = toSafeNumber(r.amount ?? r.totalAmount ?? r.total_amount, 0);
  const receivedAmount = toSafeNumber(r.receivedAmount ?? r.received_amount, 0);
  const invoiceAmount = toSafeNumber(
    r.invoiceAmount ?? r.invoicedAmount ?? r.invoiced_amount,
    0
  );
  const purchaseAmount = toOptionalNumber(r.purchaseAmount ?? r.purchase_amount);
  const paymentTermDays = toSafeNumber(r.paymentTermDays ?? r.payment_term_days, 0);
  const warning = typeof r.warning === 'string' ? r.warning.trim() : '';
  const daysToExpiry = toOptionalNumber(r.daysToExpiry ?? r.days_to_expiry);
  const businessRaw = String(r.businessType ?? r.contractMode ?? r.contract_mode ?? '自产');
  const businessType: '自产' | '过单' = businessRaw === '过单' ? '过单' : '自产';
  const rawProgress = toOptionalNumber(r.progress ?? r.progressPct ?? r.progress_pct);
  const progress = Math.max(
    0,
    Math.min(100, Math.round(rawProgress ?? STAGE_PCT_MAP.get(stageNode) ?? 10))
  );

  let subGroup = typeof r.subGroup === 'string' && r.subGroup.trim() ? r.subGroup.trim() : undefined;
  if (!subGroup) {
    if (warning || (daysToExpiry !== undefined && daysToExpiry <= 7 && receivedAmount < amount)) {
      subGroup = '7天临期/超期预警';
    } else if (paymentTermDays > 0) {
      subGroup = '账期合同';
    }
  }

  const execRecords = Array.isArray(r.contractExecRecords)
    ? (r.contractExecRecords as ContractExecRecord[])
    : undefined;

  return {
    id: id || `sc-${code}`,
    fulfillmentMode: String(r.fulfillmentMode || 'warehouse'),
    contractTemplateMode: String(r.contractTemplateMode || 'standard'),
    clausePreset: String(r.clausePreset || 'hardware'),
    countersignedPdfKey: String(r.countersignedPdfKey || ''),
    code: code || '-',
    title: String(r.title ?? '未命名销售合同'),
    customer: String(r.customer ?? r.customerName ?? r.customer_name ?? '未知客户'),
    owner: String(r.owner ?? r.ownerName ?? r.owner_name ?? '未分配'),
    amount,
    purchaseAmount,
    receivedAmount,
    invoiceAmount,
    marginRate: toOptionalNumber(r.marginRate ?? r.margin_rate),
    businessType,
    serviceType:
      typeof r.serviceType === 'string' && r.serviceType.trim() ? r.serviceType.trim() : undefined,
    deliveryAddress:
      typeof r.deliveryAddress === 'string' && r.deliveryAddress.trim()
        ? r.deliveryAddress.trim()
        : undefined,
    contractExecRecords: execRecords,
    status,
    subGroup,
    brand: typeof r.brand === 'string' ? r.brand.trim() : '',
    progress,
    date: toDateOnly(r.date ?? r.createdAt ?? r.created_at, ''),
    expiryDate: toDateOnly(r.expiryDate ?? r.dueDate ?? r.due_date, '') || undefined,
    daysToExpiry,
    linkedProjectId:
      typeof r.linkedProjectId === 'string'
        ? r.linkedProjectId
        : typeof r.projectId === 'string'
        ? r.projectId
        : undefined,
    linkedPurchaseCode:
      typeof r.linkedPurchaseCode === 'string' && r.linkedPurchaseCode.trim()
        ? r.linkedPurchaseCode.trim()
        : undefined,
    erpSynced: Boolean(r.erpSynced ?? r.erp_synced),
    financeSynced: Boolean(r.financeSynced ?? r.finance_synced),
    contractStageNode: stageNode,
    paymentTermDays,
    warning: warning || undefined,
    sealed: Boolean(r.sealed),
    templateType: r.templateType === 'service' ? 'service' : 'sales',
    includePerforationSeal: r.includePerforationSeal !== false,
    sealedPdfKey: String(r.sealedPdfKey || ''),
    sealedAt: r.sealedAt ? formatContractDateTime(r.sealedAt, '') || undefined : undefined,
    signerName: typeof r.signerName === 'string' ? r.signerName : undefined,
    channelId: typeof (r.channelId ?? r.channel_id) === 'string' ? String(r.channelId ?? r.channel_id) : undefined,
    channelName: typeof (r.channelName ?? r.channel_name) === 'string' ? String(r.channelName ?? r.channel_name) : undefined,
    channelCategory:
      typeof (r.channelCategory ?? r.channel_category) === 'string'
        ? String(r.channelCategory ?? r.channel_category)
        : undefined,
    overallDiscountPct: toOptionalNumber(r.overallDiscountPct ?? r.overall_discount_pct),
    priceApprovalNo:
      typeof (r.priceApprovalNo ?? r.price_approval_no) === 'string'
        ? String(r.priceApprovalNo ?? r.price_approval_no)
        : undefined,
    vendorOrderNo:
      typeof (r.vendorOrderNo ?? r.vendor_order_no) === 'string'
        ? String(r.vendorOrderNo ?? r.vendor_order_no)
        : undefined,
    isSpecialOrder: Boolean(r.isSpecialOrder ?? r.is_special_order),
    isAbnormal: Boolean(r.isAbnormal ?? r.is_abnormal),
    abnormalType:
      typeof (r.abnormalType ?? r.abnormal_type) === 'string'
        ? String(r.abnormalType ?? r.abnormal_type)
        : undefined,
    abnormalNote:
      typeof (r.abnormalNote ?? r.abnormal_note) === 'string'
        ? String(r.abnormalNote ?? r.abnormal_note)
        : undefined,
    downPaymentAmount: toOptionalNumber(r.downPaymentAmount ?? r.down_payment_amount),
    tailPaymentAmount: toOptionalNumber(r.tailPaymentAmount ?? r.tail_payment_amount),
    trainingFee: toOptionalNumber(r.trainingFee ?? r.training_fee),
    fundingInterest: toOptionalNumber(r.fundingInterest ?? r.funding_interest),
    actualProfit: toOptionalNumber(r.actualProfit ?? r.actual_profit),
    commerceHandlerId:
      typeof (r.commerceHandlerId ?? r.commerce_handler_id) === 'string'
        ? String(r.commerceHandlerId ?? r.commerce_handler_id)
        : undefined,
    commerceHandlerName:
      typeof (r.commerceHandlerName ?? r.commerce_handler_name) === 'string'
        ? String(r.commerceHandlerName ?? r.commerce_handler_name)
        : undefined,
    serviceStartDate: toDateOnly(r.serviceStartDate ?? r.service_start_date, '') || undefined,
    serviceEndDate: toDateOnly(r.serviceEndDate ?? r.service_end_date, '') || undefined,
    isRenewed: Boolean(r.isRenewed ?? r.is_renewed),
  };
}

function normalizeStageCounts(
  rawCounts: unknown,
  rows: HubRow[]
): Record<ContractStageNode, { count: number; amount: number }> {
  const computed = computeStageCounts(rows);
  if (!rawCounts || typeof rawCounts !== 'object' || Array.isArray(rawCounts)) {
    return computed;
  }
  const source = rawCounts as Record<string, unknown>;
  const map = {} as Record<ContractStageNode, { count: number; amount: number }>;
  for (const node of CONTRACT_STAGE_NODES) {
    const entry = source[node.key];
    if (typeof entry === 'number' && Number.isFinite(entry)) {
      map[node.key] = { count: Math.max(0, Math.round(entry)), amount: computed[node.key].amount };
    } else if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      map[node.key] = {
        count: Math.max(0, Math.round(toSafeNumber(obj.count, computed[node.key].count))),
        amount: toSafeNumber(obj.amount, computed[node.key].amount),
      };
    } else {
      map[node.key] = computed[node.key];
    }
  }
  return map;
}

function normalizeSalesMetrics(rawMetrics: unknown, rows: HubRow[]): SalesContractMetrics {
  const computed = computeSalesMetrics(rows);
  if (!rawMetrics || typeof rawMetrics !== 'object' || Array.isArray(rawMetrics)) {
    return computed;
  }
  const m = rawMetrics as Record<string, unknown>;
  const totalSales = toOptionalNumber(m.totalSales) ?? computed.totalSales;
  const totalReceived = toOptionalNumber(m.totalReceived) ?? computed.totalReceived;
  return {
    totalSales,
    totalPurchase: toOptionalNumber(m.totalPurchase) ?? computed.totalPurchase,
    totalReceived,
    unreceived: toOptionalNumber(m.unreceived) ?? Math.max(0, totalSales - totalReceived),
    invoicedTotal: toOptionalNumber(m.invoicedTotal) ?? computed.invoicedTotal,
    collectionRate:
      toOptionalNumber(m.collectionRate) ??
      (totalSales > 0 ? Math.round((totalReceived / totalSales) * 100) : 0),
    syncedCount: toOptionalNumber(m.syncedCount) ?? computed.syncedCount,
  };
}

function normalizeSalesContractListResponse(
  raw: unknown,
  page: number,
  pageSize: number
): SalesContractListResult {
  if (Array.isArray(raw)) {
    const items = raw.map(normalizeSalesContractRow);
    return {
      items,
      stageCounts: computeStageCounts(items),
      metrics: computeSalesMetrics(items),
      meta: { page, pageSize, total: items.length },
    };
  }
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawItems = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.list)
    ? obj.list
    : Array.isArray(obj.rows)
    ? obj.rows
    : [];
  const items = rawItems.map(normalizeSalesContractRow);
  const metaRaw = (obj.meta && typeof obj.meta === 'object' ? obj.meta : {}) as Record<string, unknown>;
  return {
    items,
    stageCounts: normalizeStageCounts(obj.stageCounts ?? obj.nodeCounts, items),
    metrics: normalizeSalesMetrics(obj.metrics, items),
    meta: {
      page: Math.max(1, Math.round(toSafeNumber(metaRaw.page, page))),
      pageSize: Math.max(1, Math.round(toSafeNumber(metaRaw.pageSize, pageSize))),
      total: Math.max(items.length, Math.round(toSafeNumber(metaRaw.total ?? obj.total, items.length))),
    },
  };
}

/**
 * 1. 查询销售合同列表及 7 节点统计聚合
 * GET /api/v1/commerce/sales-contracts
 */
export async function listSalesContracts(
  params: ListSalesContractsParams = {},
  fallbackRows: HubRow[] = INITIAL_HUB_DATA.salesContracts,
  signal?: AbortSignal
): Promise<ApiCallResult<SalesContractListResult>> {
  const page = params.page || 1;
  const pageSize = params.pageSize || 50;

  const buildLocal = (rows: HubRow[]): SalesContractListResult => {
    const normalizedGroup = normalizeAlertSubGroup(params.subGroup);
    const kw = params.keyword?.trim().toLowerCase() || '';
    const filtered = rows.filter((row) => {
      if (normalizedGroup) {
        const rowGroup = normalizeAlertSubGroup(row.subGroup);
        if (rowGroup !== normalizedGroup) return false;
      }
      const node = row.contractStageNode || (row.status === '已完成' ? '已完成' : '待采购');
      if (params.stageNode && params.stageNode !== '全部' && node !== params.stageNode) return false;
      if (params.businessType && params.businessType !== '全部' && (row.businessType || '自产') !== params.businessType) {
        return false;
      }
      if (params.erpStatus === '已同步' && !(row.erpSynced && row.financeSynced)) return false;
      if (params.erpStatus === '待同步' && row.erpSynced && row.financeSynced) return false;
      if (kw) {
        const hit =
          row.title.toLowerCase().includes(kw) ||
          row.customer.toLowerCase().includes(kw) ||
          row.code.toLowerCase().includes(kw) ||
          (row.brand || '').toLowerCase().includes(kw) ||
          (row.linkedPurchaseCode || '').toLowerCase().includes(kw);
        if (!hit) return false;
      }
      return true;
    });
    const start = (page - 1) * pageSize;
    return {
      items: filtered.slice(start, start + pageSize),
      stageCounts: computeStageCounts(rows),
      metrics: computeSalesMetrics(filtered),
      meta: { page, pageSize, total: filtered.length },
    };
  };

  if (API_MODE !== 'remote') {
    return { data: buildLocal(fallbackRows), source: 'mock' };
  }

  const qs = buildQueryString({
    tab: params.tab,
    channelId: params.channelId && params.channelId !== '全部' ? params.channelId : undefined,
    isAbnormal: params.isAbnormal ? '1' : undefined,
    subGroup: normalizeAlertSubGroup(params.subGroup),
    stageNode: params.stageNode,
    businessType: params.businessType,
    erpStatus: params.erpStatus,
    keyword: params.keyword?.trim(),
    page,
    pageSize,
  });
  const res = await request<unknown>(
    `${COMMERCE_API_ENDPOINTS.salesContracts}${qs}`,
    { method: 'GET', signal }
  );
  const data = normalizeSalesContractListResponse(res.data, page, pageSize);
  if (params.allPages) {
    for (let next = page + 1; (next - 1) * pageSize < data.meta.total; next++) {
      const part = await listSalesContracts({ ...params, page: next, allPages: false }, [], signal);
      data.items.push(...part.data.items);
    }
  }
  return {
    data,
    source: 'remote',
  };
}

/**
 * 2. 查询单份销售合同 9 联全周期履约聚合详情
 * GET /api/v1/commerce/sales-contracts/:id/fulfillment
 */
export async function getSalesContractFulfillment(
  id: string,
  fallbackContext: FulfillmentFallbackContext = {},
  signal?: AbortSignal
): Promise<ApiCallResult<SalesContractFulfillmentAggregate>> {
  const buildLocal = (): SalesContractFulfillmentAggregate => {
    const salesList = fallbackContext.salesContracts ?? INITIAL_HUB_DATA.salesContracts;
    const purchaseList = fallbackContext.purchaseContracts ?? INITIAL_HUB_DATA.purchaseContracts;
    const contract = salesList.find((c) => c.id === id || c.code === id) || null;
    const linkedPurchase = contract
      ? purchaseList.find(
          (p) =>
            (contract.linkedPurchaseCode && p.code === contract.linkedPurchaseCode) ||
            p.linkedContractCode === contract.code
        ) || null
      : null;

    const records = contract?.contractExecRecords || [];
    const inboundRecords = records.filter((r) => r.kind === 'inbound');
    const outboundRecords = records.filter((r) => r.kind === 'outbound');
    const invoiceRecords = records.filter((r) => r.kind === 'invoice');
    const returnRecords = records.filter((r) => r.kind === 'return');
    const addressRecords = records.filter((r) => r.kind === 'address');

    const allFlows = mapGenericRowsToCashFlows(fallbackContext.cashFlowRows);
    const cashFlows = contract
      ? allFlows.filter(
          (f) => f.contractNo === contract.code || f.counterparty === contract.customer
        )
      : [];

    const nodeIdx = contract
      ? CONTRACT_STAGE_NODES.findIndex((n) => n.key === (contract.contractStageNode || '待审批'))
      : 0;
    const remaining = contract ? Math.max(0, (contract.amount || 0) - (contract.receivedAmount || 0)) : 0;

    const rawChecklist: ContractFulfillmentCheckItem[] = contract
      ? [
          {
            key: 'purchase',
            label: '下发采购',
            done: Boolean(contract.linkedPurchaseCode) || nodeIdx >= 2,
            owner: '采购商务',
            featureKey: 'commerce.purchase',
          },
          {
            key: 'inbound',
            label: '到货入库',
            done: nodeIdx >= 3 || inboundRecords.length > 0,
            owner: '仓储物流',
            featureKey: 'commerce.purchase',
          },
          {
            key: 'outbound',
            label: '扫码出库',
            done: nodeIdx >= 4 || outboundRecords.length > 0,
            owner: '仓储物流',
            featureKey: 'commerce.purchase',
          },
          {
            key: 'delivery',
            label: '交付签收',
            done: nodeIdx >= 5,
            owner: '售后交付',
            featureKey: 'consign.pmpDelivery',
          },
          {
            key: 'invoice',
            label: '专票开具',
            done: (contract.invoiceAmount || 0) >= (contract.amount || 1) * 0.9,
            owner: '财务开票',
            featureKey: 'commerce.finance',
          },
          {
            key: 'payment',
            label: '尾款核销',
            done: remaining === 0 && (contract.amount || 0) > 0,
            owner: contract.owner,
            featureKey: 'commerce.finance',
          },
        ]
      : [];

    const checker = fallbackContext.isFeatureEnabled;
    const checklist = checker
      ? rawChecklist.filter((item) => !item.featureKey || checker(item.featureKey))
      : rawChecklist;

    return {
      contract,
      linkedPurchase,
      inboundRecords,
      outboundRecords,
      invoiceRecords,
      returnRecords,
      addressRecords,
      cashFlows,
      checklist,
      availableTabs: getVisibleContractTabs(checker),
      sealedSnapshot: contract ? getPersistedSealSnapshot(contract.id) : null,
    };
  };

  if (API_MODE !== 'remote') {
    return { data: buildLocal(), source: 'mock' };
  }

  const res = await request<unknown>(
    COMMERCE_API_ENDPOINTS.salesContractFulfillment(id),
    { method: 'GET', signal }
  );
  const raw = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
  const normalizedContract = raw.contract ? normalizeSalesContractRow(raw.contract) : null;
  const rawLinked =
    raw.linkedPurchase && typeof raw.linkedPurchase === 'object'
      ? (raw.linkedPurchase as Record<string, unknown>)
      : null;
  const normalizedLinkedPurchase: HubRow | null = rawLinked
    ? normalizePurchaseOrderRow(
        {
          ...rawLinked,
          linkedContractCode: rawLinked.linkedContractCode ?? normalizedContract?.code,
          brand: rawLinked.brand ?? normalizedContract?.brand,
        },
        normalizedContract?.owner || '未分配'
      )
    : null;

  const rawSeal =
    raw.sealedSnapshot && typeof raw.sealedSnapshot === 'object'
      ? (raw.sealedSnapshot as Record<string, unknown>)
      : null;
  const normalizedSeal: ContractSealSnapshot | null = rawSeal
    ? {
        contractId: String(rawSeal.contractId ?? id),
        contractCode: String(rawSeal.contractCode ?? normalizedContract?.code ?? id),
        templateSnapshot: rawSeal.templateSnapshot as ContractTemplateItem | undefined,
        sealNo: String(rawSeal.sealNo ?? '4403050892118'),
        templateType: rawSeal.templateType === 'service' ? 'service' : 'sales',
        includePerforationSeal: rawSeal.includePerforationSeal !== false,
        signedAt: formatContractDateTime(rawSeal.signedAt, getTodayStr()),
        signerName: String(rawSeal.signerName ?? normalizedContract?.owner ?? ''),
        verifyCode: String(
          rawSeal.verifyCode ?? `ESIGN-${String(rawSeal.contractCode ?? id).slice(-6)}`
        ),
        pdfDownloadPath: String(
          rawSeal.pdfDownloadPath ?? COMMERCE_API_ENDPOINTS.standardContractPdf(id)
        ),
      }
    : extractRemoteSealSnapshot(normalizedContract);

  return {
    data: {
      items: Array.isArray(raw.items) ? raw.items : [],
      priceApprovals: Array.isArray(raw.priceApprovals) ? raw.priceApprovals : [],
      purchaseInvoiceRecords: normalizeExecRecordList(raw.purchaseInvoiceRecords, 'invoice'),
      contract: normalizedContract,
      linkedPurchase: normalizedLinkedPurchase,
      purchaseOrders: Array.isArray(raw.purchaseOrders)
        ? raw.purchaseOrders.map(order => normalizePurchaseOrderRow(order))
        : normalizedLinkedPurchase ? [normalizedLinkedPurchase] : [],
      receiptVerifications: Array.isArray(raw.receiptVerifications) ? raw.receiptVerifications : [],
      paymentVerifications: Array.isArray(raw.paymentVerifications) ? raw.paymentVerifications : [],
      inboundRecords: normalizeExecRecordList(raw.inboundRecords, 'inbound'),
      outboundRecords: normalizeExecRecordList(raw.outboundRecords, 'outbound'),
      invoiceRecords: normalizeExecRecordList(raw.invoiceRecords, 'invoice'),
      returnRecords: normalizeExecRecordList(raw.returnRecords, 'return'),
      addressRecords: normalizeExecRecordList(raw.addressRecords, 'address'),
      cashFlows: normalizeCashFlowList(raw.cashFlows),
      checklist: Array.isArray(raw.checklist)
        ? (raw.checklist as ContractFulfillmentCheckItem[])
        : [],
      availableTabs: getVisibleContractTabs(fallbackContext.isFeatureEnabled),
      sealedSnapshot: normalizedSeal,
    },
    source: 'remote',
  };
}

/**
 * 3. 标准制式合同电子用印签章确认（落存签章快照与核验码）
 * POST /api/v1/commerce/sales-contracts/:id/seal
 */
export async function signStandardContract(
  id: string,
  payload: SignStandardContractPayload
): Promise<ApiCallResult<ContractSealSnapshot>> {
  const key = payload.idempotencyKey || generateIdempotencyKey('sign');
  return runIdempotent(`sign:${id}:${key}`, async () => {
    const nowStr = getNowMinuteStr();
    const contractCode = payload.contractCode || id;
    const localSnapshot: ContractSealSnapshot = {
      contractId: id,
      contractCode,
      sealNo: '4403050892118',
      templateType: payload.templateType,
      includePerforationSeal: payload.includePerforationSeal !== false,
      signedAt: nowStr,
      signerName: payload.signerName || '向望俊',
      verifyCode: `ESIGN-${contractCode.slice(-6)}-${Date.now().toString(36).slice(-4).toUpperCase()}`,
      pdfDownloadPath: COMMERCE_API_ENDPOINTS.standardContractPdf(id),
    };

    if (API_MODE !== 'remote') {
      localSnapshot.templateSnapshot = (await listPublicContractTemplates()).find(t => t.id === payload.templateId);
      writeSealSnapshot(localSnapshot);
      return { data: localSnapshot, source: 'mock' };
    }

    const res = await request<Record<string, unknown>>(
      COMMERCE_API_ENDPOINTS.signStandardContract(id),
      {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ ...payload, idempotencyKey: key }),
      }
    );
    const raw = res.data && typeof res.data === 'object' ? res.data : {};
    if (raw.contractId !== id || !raw.sealed || !raw.verifyCode || !raw.signedAt) {
      throw new Error('未获取签章记录');
    }
    const snapshot: ContractSealSnapshot = {
      contractId: String(raw.contractId ?? id),
      contractCode: String(raw.contractCode ?? contractCode),
      templateSnapshot: raw.templateSnapshot as ContractTemplateItem | undefined,
      sealNo: String(raw.sealNo ?? localSnapshot.sealNo),
      templateType: raw.templateType === 'service' ? 'service' : 'sales',
      includePerforationSeal: raw.includePerforationSeal !== false,
      signedAt: formatContractDateTime(raw.signedAt, nowStr),
      signerName: String(raw.signerName ?? localSnapshot.signerName),
      verifyCode: String(raw.verifyCode ?? localSnapshot.verifyCode),
      pdfDownloadPath: String(raw.pdfDownloadPath ?? localSnapshot.pdfDownloadPath),
    };

    return { data: snapshot, source: 'remote' };
  });
}

/**
 * 3b. 下载已签章制式合同 PDF（remote 模式直拉文件流，mock 模式交由调用方触发 A4 打印/另存 PDF）
 * GET /api/v1/commerce/sales-contracts/:id/pdf
 */
export async function downloadStandardContractPdf(
  id: string,
  filename: string
): Promise<{ mode: 'blob' | 'print' }> {
  if (API_MODE === 'remote') {
    await downloadBlob(COMMERCE_API_ENDPOINTS.standardContractPdf(id), filename);
    return { mode: 'blob' };
  }
  return { mode: 'print' };
}

/**
 * 4. 合同未完节点一键催办
 * POST /api/v1/commerce/sales-contracts/:id/urge
 */
export async function urgeContractNode(
  id: string,
  node: string,
  payload: UrgeContractNodePayload = {}
): Promise<ApiCallResult<UrgeContractNodeResult>> {
  const targetOwner = payload.targetOwner || '相关负责人';
  const localResult: UrgeContractNodeResult = {
    contractId: id,
    node,
    targetOwner,
    sentAt: getNowMinuteStr(),
    message: `已向 ${targetOwner} 发送「${node}」催办提醒`,
  };

  if (API_MODE !== 'remote') {
    return { data: localResult, source: 'mock' };
  }

  const res = await request<UrgeContractNodeResult>(
    COMMERCE_API_ENDPOINTS.urgeContractNode(id),
    {
      method: 'POST',
      body: JSON.stringify({
        node,
        contractCode: payload.contractCode,
        targetOwner,
        channel: payload.channel || 'wecom',
        note: payload.note?.trim() || '',
      }),
    }
  );
  return { data: res.data, source: 'remote' };
}

/**
 * 5. 查询上游采购订单列表
 * GET /api/v1/commerce/purchase-orders
 */
export async function listPurchaseOrders(
  params: ListPurchaseOrdersParams = {},
  fallbackRows: HubRow[] = INITIAL_HUB_DATA.purchaseContracts,
  signal?: AbortSignal
): Promise<ApiCallResult<PurchaseOrderListResult>> {
  const page = params.page || 1;
  const pageSize = params.pageSize || 50;

  const buildLocal = (rows: HubRow[]): PurchaseOrderListResult => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    const filtered = rows.filter((row) => {
      if (params.status && params.status !== '全部' && row.status !== params.status) return false;
      if (params.brand && params.brand !== '全部' && (row.brand || '') !== params.brand) return false;
      if (params.erpStatus === '已同步' && !row.erpSynced) return false;
      if (params.erpStatus === '待同步' && row.erpSynced) return false;
      if (kw) {
        const hit =
          row.title.toLowerCase().includes(kw) ||
          row.customer.toLowerCase().includes(kw) ||
          row.code.toLowerCase().includes(kw) ||
          (row.brand || '').toLowerCase().includes(kw) ||
          (row.linkedContractCode || '').toLowerCase().includes(kw);
        if (!hit) return false;
      }
      return true;
    });
    const totalAmt = filtered.reduce((s, r) => s + (r.amount || 0), 0);
    const paidAmt = filtered.reduce(
      (s, r) => s + (r.receivedAmount ?? Math.round(((r.amount || 0) * (r.progress || 0)) / 100)),
      0
    );
    const invAmt = filtered.reduce((s, r) => s + (r.invoiceAmount || 0), 0);
    const syncedCount = filtered.filter((r) => r.erpSynced).length;
    const payRate = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0;
    const invRate = totalAmt > 0 ? Math.round((invAmt / totalAmt) * 100) : 0;
    const start = (page - 1) * pageSize;

    return {
      items: filtered.slice(start, start + pageSize),
      metrics: {
        totalAmt,
        paidAmt,
        unpaidAmt: Math.max(0, totalAmt - paidAmt),
        invAmt,
        syncedCount,
        payRate,
        invRate,
      },
      meta: { page, pageSize, total: filtered.length },
    };
  };

  if (API_MODE !== 'remote') {
    return { data: buildLocal(fallbackRows), source: 'mock' };
  }

  const qs = buildQueryString({
    status: params.status,
    brand: params.brand,
    erpStatus: params.erpStatus,
    keyword: params.keyword?.trim(),
    page,
    pageSize,
  });
  const res = await request<unknown>(
    `${COMMERCE_API_ENDPOINTS.purchaseOrders}${qs}`,
    { method: 'GET', signal }
  );
  const data = normalizePurchaseOrderListResponse(res.data, page, pageSize);
  if (params.allPages) {
    for (let next = page + 1; (next - 1) * pageSize < data.meta.total; next++) {
      const part = await listPurchaseOrders({ ...params, page: next, allPages: false }, [], signal);
      data.items.push(...part.data.items);
    }
  }
  return {
    data,
    source: 'remote',
  };
}

/**
 * 6. 下发上游采购订单
 * POST /api/v1/commerce/purchase-orders
 */
export async function createPurchaseOrder(
  payload: CreatePurchaseOrderPayload
): Promise<ApiCallResult<HubRow>> {
  const key = payload.idempotencyKey || generateIdempotencyKey('po');
  return runIdempotent(`po:${key}`, async () => {
    const today = formatContractDate(payload.date, 'iso', getTodayStr());
    const ym = today.slice(0, 7).replace('-', '');
    const localPo: HubRow = {
      id: `pc-${Date.now()}`,
      code: `CGHT-${ym}-${String(Math.floor(Math.random() * 8900 + 1000))}`,
      title: payload.title.trim(),
      customer: payload.supplierName.trim(),
      brand: payload.brand || '深信服',
      owner: normalizeOwnerName(payload.owner, '王海燕'),
      amount: Math.max(0, Number(payload.amount) || 0),
      receivedAmount: 0,
      invoiceAmount: 0,
      status: '待入库',
      progress: 45,
      date: today,
      expiryDate: payload.expiryDate || undefined,
      linkedContractCode: payload.linkedContractCode,
      linkedProjectId: payload.linkedProjectId,
      erpSynced: false,
      financeSynced: false,
      extra: payload.remark?.trim() || '采购订单已下发',
    };

    if (API_MODE !== 'remote') {
      return { data: localPo, source: 'mock' };
    }

    const res = await request<unknown>(COMMERCE_API_ENDPOINTS.purchaseOrders, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ ...payload, idempotencyKey: key }),
    });
    requireApproval(res.data);
    return {
      data: normalizePurchaseOrderRow(res.data),
      source: 'remote',
    };
  });
}

/**
 * 7. 登记采购/销售入库单（含 SN 序列号与仓库）
 * POST /api/v1/commerce/inbound-orders
 */
export async function createInboundOrder(
  payload: CreateInboundOrderPayload
): Promise<ApiCallResult<InboundOrderResult>> {
  const key = payload.idempotencyKey || generateIdempotencyKey('in');
  return runIdempotent(`in:${payload.contractId}:${key}`, async () => {
    const today = payload.date || getTodayStr();
    const warehouse = payload.warehouse?.trim() || '深圳总部主仓';
    const warrantyYears = Math.max(1, Math.min(10, Math.round(Number(payload.warrantyYears) || 1)));
    if (!payload.snCodes.length) throw new Error('请填写设备 SN 码');
    const snCodes = payload.snCodes;
    const serviceEnd = computeWarrantyEndDate(today, warrantyYears);

    const record: ContractExecRecord = {
      id: `in-${Date.now()}`,
      kind: 'inbound',
      code: `RK-${Date.now().toString().slice(-6)}`,
      date: today,
      snCodes,
      remark: `${warehouse}${payload.remark?.trim() ? ` · ${payload.remark.trim()}` : ' · 验货入库'}`,
      operator: payload.operator || '张敏',
    };

    const syncedAssets: Omit<CustomerAssetItem, 'id'>[] = snCodes.map((sn) => ({
      customerName: payload.customerName,
      brand: payload.brand || '深信服',
      productName: (payload.productName || payload.contractCode).slice(0, 24),
      spec: `${warehouse}入库 · ${warrantyYears}年质保`,
      snCode: sn,
      gatewayId: `GW-${sn.slice(-6)}`,
      qty: 1,
      serviceStart: today,
      serviceEnd,
      contractCode: payload.contractCode,
      status: '在使用',
    }));

    const localResult: InboundOrderResult = { record, warehouse, warrantyYears, syncedAssets };

    if (API_MODE !== 'remote') {
      return { data: localResult, source: 'mock' };
    }

    const res = await request<InboundOrderResult>(COMMERCE_API_ENDPOINTS.inboundOrders, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ ...payload, snCodes, warehouse, warrantyYears, idempotencyKey: key }),
    });
    if (!res.data?.record?.id) throw new Error('未收到登记结果');
    return { data: res.data, source: 'remote' };
  });
}

/**
 * 8. 登记出库单（含设备 SN 码与维保年限，同步沉淀客户在保资产）
 * POST /api/v1/commerce/outbound-orders
 */
export async function createOutboundWithSn(
  payload: CreateOutboundWithSnPayload
): Promise<ApiCallResult<OutboundWithSnResult>> {
  const key = payload.idempotencyKey || generateIdempotencyKey('out');
  return runIdempotent(`out:${payload.contractId}:${key}`, async () => {
    const today = payload.date || getTodayStr();
    const warrantyYears = Math.max(1, Math.min(10, Math.round(Number(payload.warrantyYears) || 3)));
    const serviceEnd = computeWarrantyEndDate(today, warrantyYears);
    if (!payload.snCodes.length) throw new Error('请填写设备 SN 码');
    const snCodes = payload.snCodes;

    const detailParts = [
      `维保 ${warrantyYears} 年（至 ${serviceEnd}）`,
      payload.logisticsNo?.trim() ? `物流 ${payload.logisticsNo.trim()}` : '',
      payload.recipient?.trim() ? `签收人 ${payload.recipient.trim()}` : '',
      payload.remark?.trim() || '',
    ].filter(Boolean);

    const record: ContractExecRecord = {
      id: `out-${Date.now()}`,
      kind: 'outbound',
      code: `CK-${Date.now().toString().slice(-6)}`,
      date: today,
      snCodes,
      remark: detailParts.join(' · '),
      operator: payload.operator || '林婉晴',
    };

    const syncedAssets: Omit<CustomerAssetItem, 'id'>[] = snCodes.map((sn) => ({
      customerName: payload.customerName,
      brand: payload.brand || '深信服',
      productName: (payload.productName || payload.contractCode).slice(0, 24),
      spec: `${warrantyYears}年原厂/维保服务`,
      snCode: sn,
      gatewayId: `GW-${sn.slice(-6)}`,
      qty: 1,
      serviceStart: today,
      serviceEnd,
      contractCode: payload.contractCode,
      contractName: payload.productName,
      status: '在使用',
    }));

    const localResult: OutboundWithSnResult = {
      record,
      warrantyYears,
      serviceStart: today,
      serviceEnd,
      syncedAssets,
    };

    if (API_MODE !== 'remote') {
      return { data: localResult, source: 'mock' };
    }

    const res = await request<OutboundWithSnResult>(COMMERCE_API_ENDPOINTS.outboundOrders, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({
        ...payload,
        snCodes,
        warrantyYears,
        serviceStart: today,
        serviceEnd,
        idempotencyKey: key,
      }),
    });
    if (!res.data?.record?.id) throw new Error('未收到登记结果');
    return { data: res.data, source: 'remote' };
  });
}

/**
 * 9. 查询银行对公收付款流水
 * GET /api/v1/finance/cash-flows
 */
export async function listCashFlows(
  params: ListCashFlowsParams = {},
  fallbackRows?: GenericRow[],
  signal?: AbortSignal
): Promise<ApiCallResult<CashFlowRecord[]>> {
  const filterLocal = (rows: CashFlowRecord[]): CashFlowRecord[] => {
    const kw = params.keyword?.trim().toLowerCase() || '';
    return rows.filter((row) => {
      if (params.contractNo && row.contractNo !== params.contractNo) return false;
      if (params.counterparty && !row.counterparty.includes(params.counterparty)) return false;
      if (params.direction === 'credit' && row.credit <= 0) return false;
      if (params.direction === 'debit' && row.debit <= 0) return false;
      if (kw) {
        const hit =
          row.counterparty.toLowerCase().includes(kw) ||
          row.contractNo.toLowerCase().includes(kw) ||
          row.summary.toLowerCase().includes(kw);
        if (!hit) return false;
      }
      return true;
    });
  };

  const base = mapGenericRowsToCashFlows(fallbackRows);
  if (API_MODE !== 'remote') {
    return { data: filterLocal(base), source: 'mock' };
  }

  const qs = buildQueryString({
    contractNo: params.contractNo,
    counterparty: params.counterparty,
    direction: params.direction && params.direction !== 'all' ? params.direction : undefined,
    keyword: params.keyword?.trim(),
  });
  const res = await request<unknown>(`${COMMERCE_API_ENDPOINTS.cashFlows}${qs}`, {
    method: 'GET',
    signal,
  });
  const rawList = Array.isArray(res.data)
    ? res.data
    : res.data && typeof res.data === 'object' && Array.isArray((res.data as Record<string, unknown>).items)
    ? (res.data as Record<string, unknown>).items
    : null;
  return {
    data: rawList ? normalizeCashFlowList(rawList) : [],
    source: 'remote',
  };
}

/**
 * 10. 创建销售收款核销单（前后端双重超额拦截）
 * POST /api/v1/finance/receipt-verifications
 */
export async function createReceiptVerification(
  payload: CreateReceiptVerificationPayload
): Promise<ApiCallResult<ReceiptVerificationResult>> {
  const check = validateReceiptAmount(
    payload.amount,
    payload.contractTotalAmount,
    payload.currentReceivedAmount
  );
  if (!check.ok) {
    throw new Error(check.message || '收款核销金额不合法');
  }

  const key = payload.idempotencyKey || generateIdempotencyKey('rcpt');
  return runIdempotent(`rcpt:${payload.contractId}:${key}`, async () => {
    const today = payload.date || getTodayStr();
    const ym = today.slice(0, 7).replace('-', '');
    const nextReceived = payload.currentReceivedAmount + payload.amount;
    const localResult: ReceiptVerificationResult = {
      docNo: `SKHX-${ym}-${String(Math.floor(Math.random() * 8900 + 1000))}`,
      contractId: payload.contractId,
      amount: payload.amount,
      nextReceivedAmount: nextReceived,
      remainingAmount: Math.max(0, payload.contractTotalAmount - nextReceived),
      verifiedAt: getNowMinuteStr(),
      bankFlowNo: payload.bankFlowNo?.trim(),
      remark: payload.remark?.trim(),
    };

    if (API_MODE !== 'remote') {
      return { data: localResult, source: 'mock' };
    }

    const res = await request<ReceiptVerificationResult>(
      COMMERCE_API_ENDPOINTS.receiptVerifications,
      {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ ...payload, idempotencyKey: key }),
      }
    );
    if (!res.data?.docNo || res.data.contractId !== payload.contractId || res.data.amount !== payload.amount) {
      throw new Error('未确认登记结果，请刷新核对');
    }
    return { data: res.data, source: 'remote' };
  });
}

/**
 * 11. 创建采购付款核销单（前后端双重超额拦截）
 * POST /api/v1/finance/payment-verifications
 */
export async function createPaymentVerification(
  payload: CreatePaymentVerificationPayload
): Promise<ApiCallResult<PaymentVerificationResult>> {
  const check = validatePaymentAmount(
    payload.amount,
    payload.orderTotalAmount,
    payload.currentPaidAmount
  );
  if (!check.ok) {
    throw new Error(check.message || '付款核销金额不合法');
  }

  const key = payload.idempotencyKey || generateIdempotencyKey('pay');
  return runIdempotent(`pay:${payload.purchaseOrderId}:${key}`, async () => {
    const today = payload.date || getTodayStr();
    const ym = today.slice(0, 7).replace('-', '');
    const nextPaid = payload.currentPaidAmount + payload.amount;
    const localResult: PaymentVerificationResult = {
      docNo: `FKHX-${ym}-${String(Math.floor(Math.random() * 8900 + 1000))}`,
      purchaseOrderId: payload.purchaseOrderId,
      amount: payload.amount,
      nextPaidAmount: nextPaid,
      remainingAmount: Math.max(0, payload.orderTotalAmount - nextPaid),
      verifiedAt: getNowMinuteStr(),
      bankFlowNo: payload.bankFlowNo?.trim(),
      remark: payload.remark?.trim(),
    };

    if (API_MODE !== 'remote') {
      return { data: localResult, source: 'mock' };
    }

    const res = await request<PaymentVerificationResult>(
      COMMERCE_API_ENDPOINTS.paymentVerifications,
      {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ ...payload, idempotencyKey: key }),
      }
    );
    if (!res.data?.docNo || res.data.purchaseOrderId !== payload.purchaseOrderId || res.data.amount !== payload.amount) {
      throw new Error('未确认登记结果，请刷新核对');
    }
    return { data: res.data, source: 'remote' };
  });
}

/**
 * 12. 登记销项/进项开票（前后端双重超额拦截）
 * POST /api/v1/finance/invoices
 */
export async function createInvoice(
  payload: CreateInvoicePayload
): Promise<ApiCallResult<InvoiceResult>> {
  const check = validateInvoiceAmount(
    payload.amount,
    payload.contractTotalAmount,
    payload.currentInvoicedAmount
  );
  if (!check.ok) {
    throw new Error(check.message || '开票金额不合法');
  }

  const key = payload.idempotencyKey || generateIdempotencyKey('inv');
  return runIdempotent(`inv:${payload.contractId}:${key}`, async () => {
    const today = payload.date || getTodayStr();
    const invoiceType = payload.invoiceType || '数电专票 13%';
    const taxRate = payload.taxRate ?? (invoiceType.includes('6%') ? 6 : 13);
    const prefix = payload.hub === 'purchaseContracts' ? 'JIN' : 'FP';
    const nextInvoiced = payload.currentInvoicedAmount + payload.amount;

    const record: ContractExecRecord = {
      id: `inv-${Date.now()}`,
      kind: 'invoice',
      code: payload.invoiceNo?.trim() || `${prefix}-${Date.now().toString().slice(-6)}`,
      date: today,
      amount: payload.amount,
      remark: `${invoiceType}${payload.remark?.trim() ? ` · ${payload.remark.trim()}` : ''}`,
      operator: payload.operator || '孙晓梅',
    };

    const localResult: InvoiceResult = {
      record,
      invoiceType,
      taxRate,
      nextInvoicedAmount: nextInvoiced,
      remainingAmount: Math.max(0, payload.contractTotalAmount - nextInvoiced),
    };

    if (API_MODE !== 'remote') {
      return { data: localResult, source: 'mock' };
    }

    const res = await request<InvoiceResult>(COMMERCE_API_ENDPOINTS.invoices, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({
        ...payload,
        invoiceType,
        taxRate,
        idempotencyKey: key,
      }),
    });
    if (!res.data?.record?.code || res.data.record.amount !== payload.amount) {
      throw new Error('未确认登记结果，请刷新核对');
    }
    return { data: res.data, source: 'remote' };
  });
}

export const commerceApi = {
  listSalesContracts,
  listSalesContractItems,
  listSalesContractReturns,
  createSalesContractReturn,
  submitContractReviewDecision,
  getCommerceAnalyticsBoard,
  getSalesContractFulfillment,
  signStandardContract,
  downloadStandardContractPdf,
  urgeContractNode,
  listPurchaseOrders,
  createPurchaseOrder,
  createInboundOrder,
  createOutboundWithSn,
  listCashFlows,
  createReceiptVerification,
  createPaymentVerification,
  createInvoice,
};

export function saleApproved(row: HubRow): boolean {
  return ['履约中', '已审批', '已完成'].includes(row.status) && row.contractStageNode !== '待审批';
}

function requireApproval(data: unknown) {
  const row = data as { id?: string; workflowId?: string };
  if (!row?.id || !row.workflowId) throw new Error('未收到审批单号，请刷新后核对');
}

export async function submitSalesContract(payload: {
  title: string; customerId: string; amount: number; brand: string; businessType: string;
  paymentTermDays: number; idempotencyKey: string;
}) {
  const res = await request<unknown>(COMMERCE_API_ENDPOINTS.salesContracts, {
    method: 'POST',
    headers: { 'Idempotency-Key': payload.idempotencyKey },
    body: JSON.stringify(payload),
  });
  requireApproval(res.data);
}

export async function registerReturn(kind: 'salesContracts' | 'purchaseOrders', id: string, amount: number, remark: string) {
  const res = await request<{ id: string }>(`${COMMERCE_API_ENDPOINTS[kind]}/${encodeURIComponent(id)}/returns`, {
    method: 'POST', body: JSON.stringify({ amount, remark }),
  });
  if (!res.data?.id) throw new Error('未收到退还单号');
}

// ============================================================================
// D08 渠道销售合同全链路扩展（折扣/异常/退货/结构化驳回/商务数据看板）
// ============================================================================

const D08_RETURNS_STORAGE_KEY = 'zhonganoa_d08_sales_returns_v1';
const D08_REJECTIONS_STORAGE_KEY = 'zhonganoa_d08_contract_rejections_v1';
const D08_CONTRACT_OVERRIDES_KEY = 'zhonganoa_d08_contract_overrides_v1';

const SEED_CHANNELS = [
  { id: 'ch-sz-huazhi', name: '深圳华智信安科技', category: '核心金牌代理' },
  { id: 'ch-gz-lingyun', name: '广州凌云数科系统', category: '战略总代渠道' },
  { id: 'ch-zh-haohan', name: '珠海浩瀚集成工程', category: '区域银牌代理' },
  { id: 'ch-dg-jindun', name: '东莞金盾网络安全', category: '核心金牌代理' },
  { id: 'ch-yd-shunfeng', name: '汕头粤东智联信息', category: '区域认证代理' },
  { id: 'ch-hh-dongjiang', name: '惠州东江数字科技', category: '区域银牌代理' },
] as const;

const SEED_COMMERCE_HANDLERS = [
  { id: 'u-com-1', name: '孙晓梅' },
  { id: 'u-com-2', name: '林嘉琪' },
  { id: 'u-com-3', name: '陈思远' },
  { id: 'u-com-4', name: '周雯静' },
] as const;

const BRAND_PRODUCT_CATALOG: Record<
  string,
  readonly { productLine: string; productName: string; productModel: string; serviceMode: string }[]
> = {
  深信服: [
    { productLine: '大安全', productName: '深信服下一代防火墙 AF', productModel: 'AF-1000-FH1600', serviceMode: '原厂维保+渠道交付' },
    { productLine: 'SASE', productName: '深信服安全访问服务边缘 SASE', productModel: 'SASE-ENT-500U', serviceMode: '云端订阅授权' },
    { productLine: '大云', productName: '深信服超融合 HCI 节点', productModel: 'aServer-2205-G3', serviceMode: '现场实施交付' },
    { productLine: 'MSS', productName: '深信服托管安全运营 MSS', productModel: 'MSS-PRO-7x24', serviceMode: '托管运维服务' },
  ],
  华为: [
    { productLine: '大云', productName: '华为数据中心核心交换机', productModel: 'CE6865E-48S8CQ', serviceMode: '原厂发货+集成' },
    { productLine: '大安全', productName: '华为 HiSecEngine 防火墙', productModel: 'USG6635E-AC', serviceMode: '渠道服务' },
    { productLine: '服务续费', productName: '华为原厂 Co-Care 维保续费', productModel: 'HiCare-3Y-7x24', serviceMode: '服务续费' },
  ],
  'IP-guard': [
    { productLine: 'EDS', productName: 'IP-guard 终端安全防泄密系统', productModel: 'IPG-V4-1000P', serviceMode: '软件授权+实施' },
    { productLine: '众安服务包', productName: '终端合规巡检与策略调优包', productModel: 'ZA-SEC-PKG02', serviceMode: '众安原厂服务' },
  ],
  长亭: [
    { productLine: '大安全', productName: '长亭雷池 WAF 应用防火墙', productModel: 'SafeLine-4000G', serviceMode: '渠道服务' },
    { productLine: 'SaaS', productName: '长亭洞鉴安全评估订阅', productModel: 'X-Ray-SaaS-1Y', serviceMode: '云端订阅' },
  ],
  天融信: [
    { productLine: '大安全', productName: '天融信昆仑边界安全网关', productModel: 'NGFW4000-UF-X600', serviceMode: '渠道服务' },
  ],
  阿里云: [
    { productLine: '大云', productName: '阿里云专有云底座资源包', productModel: 'APSARA-ENT-2026', serviceMode: '云资源代购' },
    { productLine: 'SaaS', productName: '阿里云安全中心企业版', productModel: 'SAS-ENT-300', serviceMode: '云端订阅' },
  ],
};

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

interface ContractD08Override {
  isAbnormal?: boolean;
  abnormalType?: string;
  abnormalNote?: string;
  contractStageNode?: ContractStageNode;
  status?: string;
  channelId?: string;
  channelName?: string;
  channelCategory?: string;
  overallDiscountPct?: number;
  priceApprovalNo?: string;
  trainingFee?: number;
  fundingInterest?: number;
  serviceStartDate?: string;
  serviceEndDate?: string;
  lastRejectReason?: string;
}

function readContractOverrides(): Record<string, ContractD08Override> {
  try {
    const raw = localStorage.getItem(D08_CONTRACT_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ContractD08Override>) : {};
  } catch {
    return {};
  }
}

export function saveContractD08Override(contractId: string, patch: ContractD08Override): void {
  try {
    const current = readContractOverrides();
    current[contractId] = { ...(current[contractId] || {}), ...patch };
    localStorage.setItem(D08_CONTRACT_OVERRIDES_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
}

function buildSeedRejectionLogs(): ContractRejectionLogRecord[] {
  const today = getTodayStr();
  const ym = today.slice(0, 7);
  return [
    {
      id: 'rej-seed-1',
      contractId: 'sc-1',
      contractCode: 'XS-2026-0812',
      contractTitle: '深信服全网安全态势感知扩容项目',
      channelName: '深圳华智信安科技',
      customer: '深圳前海智造科技有限公司',
      majorCategory: '渠道原因',
      detailReason: '渠道更改',
      comment: '签约主体与原厂报备下游代理商不一致，需更换为金牌代理主体',
      reviewerId: 'u-com-1',
      reviewerName: '孙晓梅',
      createdAt: `${ym}-04 10:25`,
    },
    {
      id: 'rej-seed-2',
      contractId: 'sc-2',
      contractCode: 'XS-2026-0819',
      contractTitle: '华为数据中心核心网络切换合同',
      channelName: '广州凌云数科系统',
      customer: '广州南沙港务集团有限公司',
      majorCategory: '厂家原因',
      detailReason: '服务类型',
      comment: '原厂特价批复的服务级别与合同配置清单存在差异，需重新核对',
      reviewerId: 'u-com-2',
      reviewerName: '林嘉琪',
      createdAt: `${ym}-08 15:40`,
    },
    {
      id: 'rej-seed-3',
      contractId: 'sc-3',
      contractCode: 'XS-2026-0825',
      contractTitle: 'IP-guard 终端防泄密年度续费',
      channelName: '东莞金盾网络安全',
      customer: '东莞精工电子股份有限公司',
      majorCategory: '商务原因',
      detailReason: '税率修改',
      comment: '纯软件维保服务应按 6% 专票开具，原合同误填为 13% 硬件税率',
      reviewerId: 'u-com-1',
      reviewerName: '孙晓梅',
      createdAt: `${ym}-11 09:18`,
    },
    {
      id: 'rej-seed-4',
      contractId: 'sc-4',
      contractCode: 'XS-2026-0831',
      contractTitle: '长亭雷池 WAF 金融行业集群采购',
      channelName: '珠海浩瀚集成工程',
      customer: '珠海横琴商业银行股份有限公司',
      majorCategory: '渠道原因',
      detailReason: '付款方式',
      comment: '下游渠道要求 90 天账期超出标准授信额度，需补交资金利息承担说明',
      reviewerId: 'u-com-3',
      reviewerName: '陈思远',
      createdAt: `${ym}-15 16:50`,
    },
    {
      id: 'rej-seed-5',
      contractId: 'sc-5',
      contractCode: 'XS-2026-0838',
      contractTitle: '深信服 SASE 零信任分支接入项目',
      channelName: '深圳华智信安科技',
      customer: '深圳市华强数字能源有限公司',
      majorCategory: '厂家原因',
      detailReason: '价格调整',
      comment: '综合折扣低于总代底价 68%，需补附原厂大区特价审批单编号',
      reviewerId: 'u-com-2',
      reviewerName: '林嘉琪',
      createdAt: `${ym}-19 14:12`,
    },
    {
      id: 'rej-seed-6',
      contractId: 'sc-6',
      contractCode: 'XS-2026-0844',
      contractTitle: '天融信边界安全网关升级改造',
      channelName: '惠州东江数字科技',
      customer: '惠州仲恺高新产业园管委会',
      majorCategory: '商务原因',
      detailReason: '基础信息',
      comment: '签约主体与开票抬头信息不一致，缺少附件签字页',
      reviewerId: 'u-com-4',
      reviewerName: '周雯静',
      createdAt: `${ym}-22 11:30`,
    },
    {
      id: 'rej-seed-7',
      contractId: 'sc-7',
      contractCode: 'XS-2026-0849',
      contractTitle: '深信服超融合三节点扩容订单',
      channelName: '汕头粤东智联信息',
      customer: '粤东医科大学附属中心医院',
      majorCategory: '厂家原因',
      detailReason: '项目类型',
      comment: '自产与过单业务属性核对不一致，需更新项目类型与单价',
      reviewerId: 'u-com-3',
      reviewerName: '陈思远',
      createdAt: `${ym}-24 17:05`,
    },
    {
      id: 'rej-seed-8',
      contractId: 'sc-8',
      contractCode: 'XS-2026-0852',
      contractTitle: '阿里云政企云安全年度托管包',
      channelName: '广州凌云数科系统',
      customer: '广东粤海数智水务有限公司',
      majorCategory: '渠道原因',
      detailReason: '服务时间',
      comment: '服务起止时间与原厂订阅周期未对齐，请调整后重提',
      reviewerId: 'u-com-1',
      reviewerName: '孙晓梅',
      createdAt: `${ym}-26 10:08`,
    },
  ];
}

function readRejectionLogs(): ContractRejectionLogRecord[] {
  try {
    const raw = localStorage.getItem(D08_REJECTIONS_STORAGE_KEY);
    if (!raw) {
      const seed = buildSeedRejectionLogs();
      localStorage.setItem(D08_REJECTIONS_STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ContractRejectionLogRecord[]) : buildSeedRejectionLogs();
  } catch {
    return buildSeedRejectionLogs();
  }
}

function writeRejectionLogs(logs: ContractRejectionLogRecord[]): void {
  try {
    localStorage.setItem(D08_REJECTIONS_STORAGE_KEY, JSON.stringify(logs));
  } catch {
    // ignore
  }
}

function readReturnRecordsMap(): Record<string, SalesContractReturnRecord[]> {
  try {
    const raw = localStorage.getItem(D08_RETURNS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, SalesContractReturnRecord[]>)
      : {};
  } catch {
    return {};
  }
}

function writeReturnRecordsMap(map: Record<string, SalesContractReturnRecord[]>): void {
  try {
    localStorage.setItem(D08_RETURNS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/**
 * 为销售合同补齐 D08 总代渠道全链路元数据（确定性派生 + localStorage 持久化叠加）
 */
export function enrichSalesContractRow(row: HubRow): NormalizedSalesContractRow {
  const base = row as NormalizedSalesContractRow;
  if (API_MODE === 'remote') {
    const amount = Number(row.amount || 0);
    const downPaymentAmount = base.downPaymentAmount ?? Math.round(amount * 0.3);
    const tailPaymentAmount = base.tailPaymentAmount ?? Math.max(0, amount - downPaymentAmount);
    const purchaseAmt = row.purchaseAmount != null ? Number(row.purchaseAmount) : undefined;
    const fundingInterest = base.fundingInterest ?? 0;
    const trainingFee = base.trainingFee ?? 0;
    const actualProfit =
      base.actualProfit ??
      (purchaseAmt != null ? Math.max(0, Math.round(amount - purchaseAmt - fundingInterest - trainingFee)) : undefined);
    return {
      ...base,
      isAbnormal: Boolean(base.isAbnormal || base.warning),
      downPaymentAmount,
      tailPaymentAmount,
      fundingInterest,
      trainingFee,
      actualProfit,
      productItems: Array.isArray(base.productItems) ? base.productItems : [],
    };
  }
  const overrides = readContractOverrides();
  const ov = overrides[row.id];
  const h = hashSeed(row.id || row.code || row.title);
  const channel = SEED_CHANNELS[h % SEED_CHANNELS.length];
  const handler = SEED_COMMERCE_HANDLERS[h % SEED_COMMERCE_HANDLERS.length];
  const amount = Number(row.amount || 0);
  const purchaseAmt =
    row.purchaseAmount != null
      ? Number(row.purchaseAmount)
      : Math.round(amount * (0.68 + ((h % 14) / 100)));
  const discountPct =
    ov?.overallDiscountPct ??
    base.overallDiscountPct ??
    Number((66 + (h % 26) + ((h % 9) * 0.1)).toFixed(1));
  const paymentDays = base.paymentTermDays ?? (h % 3 === 0 ? 60 : h % 2 === 0 ? 30 : 0);
  const fundingInterest =
    ov?.fundingInterest ??
    base.fundingInterest ??
    (paymentDays > 30 ? Math.round(amount * 0.008 * (paymentDays / 30)) : Math.round(amount * 0.002));
  const trainingFee = ov?.trainingFee ?? base.trainingFee ?? (h % 4 === 0 ? 3500 : 0);
  const actualProfit =
    base.actualProfit ?? Math.max(0, Math.round(amount - purchaseAmt - fundingInterest - trainingFee));
  const downPaymentAmount = base.downPaymentAmount ?? Math.round(amount * 0.3);
  const tailPaymentAmount = base.tailPaymentAmount ?? Math.max(0, amount - downPaymentAmount);

  const defaultAbnormal =
    Boolean(base.isAbnormal) ||
    Boolean(base.warning) ||
    discountPct < 70 ||
    h % 5 === 1;
  const isAbnormal = ov?.isAbnormal !== undefined ? ov.isAbnormal : defaultAbnormal;
  const abnormalType =
    ov?.abnormalType ||
    base.abnormalType ||
    (discountPct < 70
      ? '超低折扣特批'
      : paymentDays >= 60
      ? '长账期授信异常'
      : isAbnormal
      ? '非标条款/报备差异'
      : '');
  const abnormalNote =
    ov?.abnormalNote ||
    base.abnormalNote ||
    (isAbnormal
      ? discountPct < 70
        ? `综合折扣 ${discountPct}% 低于渠道标准线 70%，需附原厂特价审批`
        : paymentDays >= 60
        ? `账期 ${paymentDays} 天，资金占用利息 ¥${fundingInterest.toLocaleString('zh-CN')}`
        : '渠道签约主体与原厂报备单需商务复核确认'
      : '');

  const brandName = row.brand || '深信服';
  const catalog = BRAND_PRODUCT_CATALOG[brandName] || BRAND_PRODUCT_CATALOG['深信服'];
  const lineCount = amount >= 400000 ? 2 : 1;
  const productItems: SalesContractProductItem[] =
    base.productItems && base.productItems.length > 0
      ? base.productItems
      : Array.from({ length: lineCount }).map((_, idx) => {
          const tpl = catalog[(h + idx) % catalog.length];
          const qty = idx === 0 ? Math.max(1, (h % 4) + 1) : 1;
          const lineAmt =
            lineCount === 1
              ? amount
              : idx === 0
              ? Math.round(amount * 0.72)
              : Math.max(0, amount - Math.round(amount * 0.72));
          const unitPrice = qty > 0 ? Math.round(lineAmt / qty) : lineAmt;
          return {
            id: `${row.id}-item-${idx + 1}`,
            contractId: row.id,
            contractCode: row.code,
            contractTitle: row.title,
            channelId: ov?.channelId || base.channelId || channel.id,
            channelName: ov?.channelName || base.channelName || channel.name,
            channelCategory: ov?.channelCategory || base.channelCategory || channel.category,
            customer: row.customer,
            owner: row.owner,
            brand: brandName,
            productLine: tpl.productLine,
            productName: tpl.productName,
            productModel: tpl.productModel,
            quantity: qty,
            unitPrice,
            totalAmount: lineAmt,
            taxRate: tpl.productLine === '服务续费' || tpl.productLine === 'MSS' ? 0.06 : 0.13,
            serviceMode: tpl.serviceMode,
            overallDiscountPct: discountPct,
            isAbnormal,
            stageNode: (ov?.contractStageNode || row.contractStageNode || '待采购') as ContractStageNode,
            date: row.date || getTodayStr(),
          };
        });

  return {
    ...base,
    channelId: ov?.channelId || base.channelId || channel.id,
    channelName: ov?.channelName || base.channelName || channel.name,
    channelCategory: ov?.channelCategory || base.channelCategory || channel.category,
    overallDiscountPct: discountPct,
    priceApprovalNo:
      ov?.priceApprovalNo ||
      base.priceApprovalNo ||
      `JGSP-${(row.date || '2026-06').slice(0, 7).replace('-', '')}-${String((h % 899) + 100)}`,
    vendorOrderNo: base.vendorOrderNo || `VO-${String((h % 89999) + 10000)}`,
    isSpecialOrder: base.isSpecialOrder ?? discountPct < 72,
    isAbnormal,
    abnormalType,
    abnormalNote,
    downPaymentAmount,
    tailPaymentAmount,
    trainingFee,
    fundingInterest,
    actualProfit,
    commerceHandlerId: base.commerceHandlerId || handler.id,
    commerceHandlerName: base.commerceHandlerName || handler.name,
    contractStageNode: ov?.contractStageNode || base.contractStageNode,
    status: ov?.status || base.status,
    productItems,
  };
}

export async function listSalesContractItems(
  params: { channelId?: string; keyword?: string; onlyAbnormal?: boolean } = {},
  fallbackContracts: HubRow[] = [],
  signal?: AbortSignal
): Promise<ApiCallResult<SalesContractProductItem[]>> {
  const buildLocal = (rows: HubRow[]) => {
    const kw = (params.keyword || '').trim().toLowerCase();
    const list: SalesContractProductItem[] = [];
    rows.forEach((raw) => {
      const enriched = enrichSalesContractRow(raw);
      if (params.channelId && params.channelId !== '全部' && enriched.channelId !== params.channelId) {
        return;
      }
      if (params.onlyAbnormal && !enriched.isAbnormal) return;
      (enriched.productItems || []).forEach((it) => {
        if (kw) {
          const hay = `${it.contractCode} ${it.contractTitle} ${it.channelName} ${it.customer} ${it.brand} ${it.productLine} ${it.productName} ${it.productModel}`.toLowerCase();
          if (!hay.includes(kw)) return;
        }
        list.push(it);
      });
    });
    return list;
  };

  if (API_MODE !== 'remote') {
    const source = fallbackContracts.length > 0 ? fallbackContracts : INITIAL_HUB_DATA.salesContracts;
    return { data: buildLocal(source), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      tab: 'items',
      channelId: params.channelId,
      keyword: params.keyword,
      isAbnormal: params.onlyAbnormal ? 'true' : undefined,
    });
    const res = await request<{ items?: SalesContractProductItem[] }>(
      `${COMMERCE_API_ENDPOINTS.salesContracts}${qs}`,
      { signal }
    );
    if (Array.isArray(res.data?.items)) {
      return { data: res.data.items, source: 'remote' };
    }
    return { data: buildLocal(fallbackContracts), source: 'fallback' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return {
      data: buildLocal(fallbackContracts.length > 0 ? fallbackContracts : INITIAL_HUB_DATA.salesContracts),
      source: 'fallback',
      fallbackReason: err instanceof Error ? err.message : 'fallback',
    };
  }
}

export async function listSalesContractReturns(
  contractId: string,
  signal?: AbortSignal
): Promise<ApiCallResult<SalesContractReturnRecord[]>> {
  const localMap = readReturnRecordsMap();
  const localItems = localMap[contractId] || [];

  if (API_MODE !== 'remote') {
    return { data: localItems, source: 'mock' };
  }

  try {
    const res = await request<{ items?: SalesContractReturnRecord[] } | SalesContractReturnRecord[]>(
      COMMERCE_API_ENDPOINTS.salesContractReturns(contractId),
      { signal }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.items)
      ? res.data.items
      : [];
    return { data: items, source: 'remote' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return { data: localItems, source: 'fallback' };
  }
}

export async function createSalesContractReturn(
  contractId: string,
  payload: CreateSalesContractReturnPayload
): Promise<ApiCallResult<SalesContractReturnRecord>> {
  const nowStr = getNowMinuteStr();
  const ym = getTodayStr().slice(0, 7).replace('-', '');
  const localRecord: SalesContractReturnRecord = {
    id: `sr-${Date.now()}`,
    returnNo: `XSTH-${ym}-${String(Math.floor(Math.random() * 8900 + 1000))}`,
    contractId,
    contractCode: payload.contractCode || contractId,
    productName: payload.productName.trim(),
    quantity: Math.max(1, Math.round(payload.quantity)),
    refundAmount: Number(payload.refundAmount),
    snCodes: payload.snCodes || [],
    reason: payload.reason.trim(),
    status: '已登记',
    operatorId: payload.operatorId || 'u-com-1',
    operatorName: payload.operatorName || '孙晓梅',
    createdAt: nowStr,
  };

  if (API_MODE !== 'remote') {
    const map = readReturnRecordsMap();
    map[contractId] = [localRecord, ...(map[contractId] || [])];
    writeReturnRecordsMap(map);
    return { data: localRecord, source: 'mock' };
  }

  const res = await request<SalesContractReturnRecord>(
    COMMERCE_API_ENDPOINTS.salesContractReturns(contractId),
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return { data: res.data || localRecord, source: 'remote' };
}

export async function submitContractReviewDecision(
  payload: SubmitContractReviewDecisionPayload
): Promise<ApiCallResult<SubmitContractReviewDecisionResult>> {
  if (payload.decision === 'reject' && (!payload.majorCategory || !payload.detailReason)) {
    throw new Error('驳回合同必须选择驳回归属大类与具体细项');
  }
  const reviewedAt = getNowMinuteStr();
  const nextStageNode: ContractStageNode = payload.decision === 'approve' ? '待采购' : '待审批';

  const rejectionLog: ContractRejectionLogRecord | undefined =
    payload.decision === 'reject'
      ? {
          id: `rej-${Date.now()}`,
          contractId: payload.contractId,
          contractCode: payload.contractCode || payload.contractId,
          contractTitle: payload.contractTitle || '销售合同',
          channelName: payload.channelName || '渠道合作方',
          customer: payload.customer || '终端客户',
          majorCategory: payload.majorCategory!,
          detailReason: payload.detailReason!,
          comment: payload.comment?.trim() || `${payload.majorCategory} · ${payload.detailReason}`,
          reviewerId: payload.reviewerId || 'u-com-1',
          reviewerName: payload.reviewerName || '孙晓梅',
          createdAt: reviewedAt,
        }
      : undefined;

  if (API_MODE !== 'remote') {
    if (rejectionLog) {
      const logs = readRejectionLogs();
      writeRejectionLogs([rejectionLog, ...logs]);
      saveContractD08Override(payload.contractId, {
        contractStageNode: '待审批',
        isAbnormal: true,
        abnormalType: `${payload.majorCategory}·${payload.detailReason}`,
        abnormalNote: rejectionLog.comment,
        lastRejectReason: `${payload.majorCategory} / ${payload.detailReason}`,
      });
    } else {
      saveContractD08Override(payload.contractId, {
        contractStageNode: '待采购',
        status: '履约中',
      });
    }
    return {
      data: {
        contractId: payload.contractId,
        decision: payload.decision,
        nextStageNode,
        rejectionLog,
        reviewedAt,
      },
      source: 'mock',
    };
  }

  const res = await request<SubmitContractReviewDecisionResult>(
    COMMERCE_API_ENDPOINTS.salesContractReviewDecision(payload.contractId),
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return {
    data: res.data || {
      contractId: payload.contractId,
      decision: payload.decision,
      nextStageNode,
      rejectionLog,
      reviewedAt,
    },
    source: 'remote',
  };
}

export async function getCommerceAnalyticsBoard(
  params: CommerceAnalyticsBoardParams,
  fallbackContext?: {
    salesContracts?: HubRow[];
    purchaseContracts?: HubRow[];
    loanContracts?: HubRow[];
  },
  signal?: AbortSignal
): Promise<ApiCallResult<CommerceAnalyticsBoardData>> {
  const buildLocal = (): CommerceAnalyticsBoardData => {
    const rawSales =
      fallbackContext?.salesContracts && fallbackContext.salesContracts.length > 0
        ? fallbackContext.salesContracts
        : INITIAL_HUB_DATA.salesContracts;
    const rawPurchases =
      fallbackContext?.purchaseContracts && fallbackContext.purchaseContracts.length > 0
        ? fallbackContext.purchaseContracts
        : INITIAL_HUB_DATA.purchaseContracts;
    const rawLoans =
      fallbackContext?.loanContracts && fallbackContext.loanContracts.length > 0
        ? fallbackContext.loanContracts
        : INITIAL_HUB_DATA.loanContracts || [];

    const allSales = rawSales.map(enrichSalesContractRow);
    const todayIso = getTodayStr();
    const todayDate = new Date(todayIso);
    const weekStartIso = (() => {
      const d = new Date(todayDate);
      d.setDate(d.getDate() - 7);
      return d.toISOString().slice(0, 10);
    })();
    const monthPrefix = todayIso.slice(0, 7);
    const yearPrefix = todayIso.slice(0, 4);
    const inDateWindow = (rawDate?: string): boolean => {
      const d = toDateOnly(rawDate, '');
      if (!d) return params.granularity !== 'CUSTOM';
      if (params.granularity === 'CUSTOM') {
        if (params.startDate && d < params.startDate) return false;
        if (params.endDate && d > params.endDate) return false;
        return true;
      }
      if (params.granularity === 'WEEK') return d >= weekStartIso && d <= todayIso;
      if (params.granularity === 'MONTH') return d.startsWith(monthPrefix);
      return d.startsWith(yearPrefix);
    };

    // 供筛选器使用的全量维度选项
    const handlersMap = new Map<string, string>();
    SEED_COMMERCE_HANDLERS.forEach((h) => handlersMap.set(h.id, h.name));
    allSales.forEach((s) => {
      if (s.commerceHandlerId && s.commerceHandlerName) {
        handlersMap.set(s.commerceHandlerId, s.commerceHandlerName);
      }
    });
    const channelsMap = new Map<string, string>();
    SEED_CHANNELS.forEach((c) => channelsMap.set(c.id, c.name));
    allSales.forEach((s) => {
      if (s.channelId && s.channelName) channelsMap.set(s.channelId, s.channelName);
    });
    const customersSet = new Set<string>();
    allSales.forEach((s) => {
      if (s.customer) customersSet.add(s.customer);
    });

    const filteredSales = allSales.filter((s) => {
      if (!inDateWindow(s.date)) return false;
      if (params.handlerId && params.handlerId !== '全部' && s.commerceHandlerId !== params.handlerId) {
        return false;
      }
      if (params.channelId && params.channelId !== '全部' && s.channelId !== params.channelId) {
        return false;
      }
      if (params.customerId && params.customerId !== '全部' && s.customer !== params.customerId) {
        return false;
      }
      return true;
    });

    const filteredPurchases = rawPurchases.filter((p) => inDateWindow(p.date));
    const filteredLoans = rawLoans.filter((l) => inDateWindow(l.date));

    const salesContractAmount = filteredSales.reduce((s, r) => s + (r.amount || 0), 0);
    const purchaseContractAmount = filteredPurchases.reduce((s, r) => s + (r.amount || 0), 0);
    const abnormalContractCount = filteredSales.filter((r) => r.isAbnormal).length;
    const receivableAmount = filteredSales.reduce(
      (s, r) => s + Math.max(0, (r.amount || 0) - (r.receivedAmount || 0)),
      0
    );

    // 商务部成员工作量排名
    const workloadMap = new Map<string, CommerceWorkloadRow>();
    SEED_COMMERCE_HANDLERS.forEach((h) => {
      if (params.handlerId && params.handlerId !== '全部' && h.id !== params.handlerId) return;
      workloadMap.set(h.id, {
        userId: h.id,
        userName: h.name,
        normalSalesCount: 0,
        abnormalSalesCount: 0,
        purchaseCount: 0,
        loanCount: 0,
        totalCount: 0,
      });
    });

    filteredSales.forEach((s) => {
      const uid = s.commerceHandlerId || 'u-com-1';
      const uname = s.commerceHandlerName || '孙晓梅';
      if (!workloadMap.has(uid)) {
        workloadMap.set(uid, {
          userId: uid,
          userName: uname,
          normalSalesCount: 0,
          abnormalSalesCount: 0,
          purchaseCount: 0,
          loanCount: 0,
          totalCount: 0,
        });
      }
      const row = workloadMap.get(uid)!;
      if (s.isAbnormal) row.abnormalSalesCount += 1;
      else row.normalSalesCount += 1;
    });

    const handlerIds = Array.from(workloadMap.keys());
    if (handlerIds.length > 0) {
      filteredPurchases.forEach((p, i) => {
        const uid = handlerIds[hashSeed(p.id || String(i)) % handlerIds.length];
        workloadMap.get(uid)!.purchaseCount += 1;
      });
      filteredLoans.forEach((l, i) => {
        const uid = handlerIds[hashSeed(l.id || String(i)) % handlerIds.length];
        workloadMap.get(uid)!.loanCount += 1;
      });
    }

    const workloadRanking = Array.from(workloadMap.values())
      .map((r) => ({
        ...r,
        totalCount: r.normalSalesCount + r.abnormalSalesCount + r.purchaseCount + r.loanCount,
      }))
      .sort((a, b) => b.totalCount - a.totalCount);

    // 销售履约阶段分布
    const salesStageMap = new Map<string, { count: number; amount: number }>();
    CONTRACT_STAGE_NODES.forEach((n) => salesStageMap.set(n.key, { count: 0, amount: 0 }));
    filteredSales.forEach((s) => {
      const stage = s.contractStageNode || '待采购';
      const cur = salesStageMap.get(stage) || { count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += s.amount || 0;
      salesStageMap.set(stage, cur);
    });
    const salesStageBreakdown = Array.from(salesStageMap.entries())
      .map(([stage, val]) => ({ stage, count: val.count, amount: val.amount }))
      .filter((x) => x.count > 0);

    // 采购履约阶段分布
    const purchaseStages = ['待审批', '待到货', '部分入库', '待付款', '已完成'];
    const purchaseStageMap = new Map<string, { count: number; amount: number }>();
    purchaseStages.forEach((st) => purchaseStageMap.set(st, { count: 0, amount: 0 }));
    filteredPurchases.forEach((p, idx) => {
      const rawSt = p.status || purchaseStages[idx % purchaseStages.length];
      const normalized =
        rawSt.includes('完成')
          ? '已完成'
          : rawSt.includes('入库')
          ? '部分入库'
          : rawSt.includes('付')
          ? '待付款'
          : rawSt.includes('审')
          ? '待审批'
          : '待到货';
      const cur = purchaseStageMap.get(normalized) || { count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += p.amount || 0;
      purchaseStageMap.set(normalized, cur);
    });
    const purchaseStageBreakdown = Array.from(purchaseStageMap.entries())
      .map(([stage, val]) => ({ stage, count: val.count, amount: val.amount }))
      .filter((x) => x.count > 0);

    // 驳回原因归因统计（与 submitContractReviewDecision 实时联动）
    const allLogs = readRejectionLogs();
    const filteredLogs = allLogs.filter((log) => {
      if (!inDateWindow(log.createdAt.slice(0, 10))) return false;
      if (params.handlerId && params.handlerId !== '全部' && log.reviewerId !== params.handlerId) {
        return false;
      }
      if (params.channelId && params.channelId !== '全部') {
        const chName = channelsMap.get(params.channelId);
        if (chName && log.channelName !== chName) return false;
      }
      if (params.customerId && params.customerId !== '全部' && log.customer !== params.customerId) {
        return false;
      }
      return true;
    });

    const catCounts = new Map<ContractRejectMajorCategory, number>([
      ['厂家原因', 0],
      ['商务原因', 0],
      ['渠道原因', 0],
    ]);
    const detailCounts = new Map<string, number>();
    CONTRACT_REJECT_DETAIL_REASONS.forEach((r) => detailCounts.set(r, 0));

    filteredLogs.forEach((log) => {
      catCounts.set(log.majorCategory, (catCounts.get(log.majorCategory) || 0) + 1);
      detailCounts.set(log.detailReason, (detailCounts.get(log.detailReason) || 0) + 1);
    });

    const totalRejects = filteredLogs.length;
    const rejectionByCategory = CONTRACT_REJECT_MAJOR_CATEGORIES.map((category) => ({
      category,
      count: catCounts.get(category) || 0,
    }));
    const rejectionByDetail = Array.from(detailCounts.entries())
      .map(([reason, count]) => ({
        reason,
        count,
        sharePct: totalRejects > 0 ? Number(((count / totalRejects) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      granularity: params.granularity,
      kpis: {
        salesContractCount: filteredSales.length,
        salesContractAmount,
        purchaseContractCount: filteredPurchases.length,
        purchaseContractAmount,
        loanOrderCount: filteredLoans.length,
        abnormalContractCount,
        receivableAmount,
      },
      workloadRanking,
      salesStageBreakdown,
      purchaseStageBreakdown,
      rejectionByCategory,
      rejectionByDetail,
      recentRejections: filteredLogs.slice(0, 12),
      handlers: Array.from(handlersMap.entries()).map(([id, name]) => ({ id, name })),
      channels: Array.from(channelsMap.entries()).map(([id, name]) => ({ id, name })),
      customers: Array.from(customersSet).map((name) => ({ id: name, name })),
    };
  };

  if (API_MODE !== 'remote') {
    return { data: buildLocal(), source: 'mock' };
  }

  try {
    const qs = buildQueryString({
      granularity: params.granularity,
      startDate: params.startDate,
      endDate: params.endDate,
      handlerId: params.handlerId,
      channelId: params.channelId,
      customerId: params.customerId,
    });
    const res = await request<CommerceAnalyticsBoardData>(
      `${COMMERCE_API_ENDPOINTS.commerceAnalyticsBoard}${qs}`,
      { signal }
    );
    if (res.data?.kpis) {
      return { data: res.data, source: 'remote' };
    }
    return { data: buildLocal(), source: 'fallback' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return {
      data: buildLocal(),
      source: 'fallback',
      fallbackReason: err instanceof Error ? err.message : 'fallback',
    };
  }
}
