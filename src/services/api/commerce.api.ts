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
  | 'files';

export interface ContractDetailTabDef {
  id: ContractSubTab;
  label: string;
  featureKey?: FeatureKey;
}

/**
 * 销售合同 9 联履约页签定义（严格绑定 FeatureKey）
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
  { id: 'files', label: '附件与变更' },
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
