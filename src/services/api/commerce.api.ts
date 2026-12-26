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
 * 销售合同 9 联履约页签定义（严格绑定 FeatureKey，零借测残留）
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
  totalPurchase: number;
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

export interface CashFlowRecord {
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
  inboundRecords: ContractExecRecord[];
  outboundRecords: ContractExecRecord[];
  invoiceRecords: ContractExecRecord[];
  returnRecords: ContractExecRecord[];
  addressRecords: ContractExecRecord[];
  cashFlows: CashFlowRecord[];
  checklist: ContractFulfillmentCheckItem[];
  availableTabs: ContractDetailTabDef[];
  sealedSnapshot: ContractSealSnapshot | null;
}

export interface FulfillmentFallbackContext {
  salesContracts?: HubRow[];
  purchaseContracts?: HubRow[];
  cashFlowRows?: GenericRow[];
  isFeatureEnabled?: (key: FeatureKey) => boolean;
}

export interface ListPurchaseOrdersParams {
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
  signStandardContract: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/sign`,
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

function generateIdempotencyKey(prefix: string): string {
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

function getErrMessage(err: unknown): string {
  return err instanceof Error ? err.message : '服务暂不可用，已使用本地数据';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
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
  return readSealStore()[contractId] || null;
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
  const safe = Number.isFinite(amount) ? Number(amount) : 0;
  if (unit === 'wan') {
    return `¥${(safe / 10000).toFixed(1)}万`;
  }
  return `¥${Math.round(safe).toLocaleString('zh-CN')}`;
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
  const totalPurchase = rows.reduce(
    (s, r) => s + (r.purchaseAmount ?? Math.round((r.amount || 0) * 0.72)),
    0
  );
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

  try {
    const qs = buildQueryString({
      subGroup: normalizeAlertSubGroup(params.subGroup),
      stageNode: params.stageNode,
      businessType: params.businessType,
      erpStatus: params.erpStatus,
      keyword: params.keyword?.trim(),
      page,
      pageSize,
    });
    const res = await request<SalesContractListResult | HubRow[]>(
      `${COMMERCE_API_ENDPOINTS.salesContracts}${qs}`,
      { method: 'GET', signal }
    );
    if (Array.isArray(res.data)) {
      return { data: buildLocal(res.data), source: 'remote' };
    }
    return { data: res.data, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: buildLocal(fallbackRows), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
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

  try {
    const res = await request<SalesContractFulfillmentAggregate>(
      COMMERCE_API_ENDPOINTS.salesContractFulfillment(id),
      { method: 'GET', signal }
    );
    return {
      data: {
        ...res.data,
        availableTabs: getVisibleContractTabs(fallbackContext.isFeatureEnabled),
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: buildLocal(), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 3. 标准制式合同电子用印签章确认（落存签章快照与核验码）
 * POST /api/v1/commerce/sales-contracts/:id/sign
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
      writeSealSnapshot(localSnapshot);
      return { data: localSnapshot, source: 'mock' };
    }

    try {
      const res = await request<ContractSealSnapshot>(
        COMMERCE_API_ENDPOINTS.signStandardContract(id),
        {
          method: 'POST',
          headers: { 'Idempotency-Key': key },
          body: JSON.stringify({ ...payload, idempotencyKey: key }),
        }
      );
      const snapshot = res.data || localSnapshot;
      writeSealSnapshot(snapshot);
      return { data: snapshot, source: 'remote' };
    } catch (err) {
      writeSealSnapshot(localSnapshot);
      return { data: localSnapshot, source: 'fallback', fallbackReason: getErrMessage(err) };
    }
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

  try {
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
    return { data: res.data || localResult, source: 'remote' };
  } catch (err) {
    return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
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

  try {
    const qs = buildQueryString({
      status: params.status,
      brand: params.brand,
      erpStatus: params.erpStatus,
      keyword: params.keyword?.trim(),
      page,
      pageSize,
    });
    const res = await request<PurchaseOrderListResult | HubRow[]>(
      `${COMMERCE_API_ENDPOINTS.purchaseOrders}${qs}`,
      { method: 'GET', signal }
    );
    if (Array.isArray(res.data)) {
      return { data: buildLocal(res.data), source: 'remote' };
    }
    return { data: res.data, source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: buildLocal(fallbackRows), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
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
    const today = payload.date || getTodayStr();
    const ym = today.slice(0, 7).replace('-', '');
    const localPo: HubRow = {
      id: `pc-${Date.now()}`,
      code: `CGHT-${ym}-${String(Math.floor(Math.random() * 8900 + 1000))}`,
      title: payload.title.trim(),
      customer: payload.supplierName.trim(),
      brand: payload.brand || '深信服',
      owner: payload.owner || '张敏',
      amount: Math.max(0, Number(payload.amount) || 0),
      receivedAmount: 0,
      invoiceAmount: 0,
      status: '进行中',
      progress: 15,
      date: today,
      linkedContractCode: payload.linkedContractCode,
      linkedProjectId: payload.linkedProjectId,
      erpSynced: false,
      financeSynced: false,
      extra: payload.remark?.trim() || '采购订单已下发',
    };

    if (API_MODE !== 'remote') {
      return { data: localPo, source: 'mock' };
    }

    try {
      const res = await request<HubRow>(COMMERCE_API_ENDPOINTS.purchaseOrders, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ ...payload, idempotencyKey: key }),
      });
      return { data: res.data || localPo, source: 'remote' };
    } catch (err) {
      return { data: localPo, source: 'fallback', fallbackReason: getErrMessage(err) };
    }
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
    const snCodes = payload.snCodes.length
      ? payload.snCodes
      : [`SN-${payload.contractCode.slice(-4)}-${Date.now().toString().slice(-3)}`];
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

    try {
      const res = await request<InboundOrderResult>(COMMERCE_API_ENDPOINTS.inboundOrders, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ ...payload, snCodes, warehouse, warrantyYears, idempotencyKey: key }),
      });
      return { data: res.data || localResult, source: 'remote' };
    } catch (err) {
      return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
    }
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
    const snCodes = payload.snCodes.length
      ? payload.snCodes
      : [`SN-${payload.contractCode.slice(-4)}-${Date.now().toString().slice(-3)}`];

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

    try {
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
      return { data: res.data || localResult, source: 'remote' };
    } catch (err) {
      return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
    }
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

  try {
    const qs = buildQueryString({
      contractNo: params.contractNo,
      counterparty: params.counterparty,
      direction: params.direction && params.direction !== 'all' ? params.direction : undefined,
      keyword: params.keyword?.trim(),
    });
    const res = await request<CashFlowRecord[]>(`${COMMERCE_API_ENDPOINTS.cashFlows}${qs}`, {
      method: 'GET',
      signal,
    });
    return { data: Array.isArray(res.data) ? res.data : filterLocal(base), source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: filterLocal(base), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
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

    try {
      const res = await request<ReceiptVerificationResult>(
        COMMERCE_API_ENDPOINTS.receiptVerifications,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': key },
          body: JSON.stringify({ ...payload, idempotencyKey: key }),
        }
      );
      return { data: res.data || localResult, source: 'remote' };
    } catch (err) {
      return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
    }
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

    try {
      const res = await request<PaymentVerificationResult>(
        COMMERCE_API_ENDPOINTS.paymentVerifications,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': key },
          body: JSON.stringify({ ...payload, idempotencyKey: key }),
        }
      );
      return { data: res.data || localResult, source: 'remote' };
    } catch (err) {
      return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
    }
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

    try {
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
      return { data: res.data || localResult, source: 'remote' };
    } catch (err) {
      return { data: localResult, source: 'fallback', fallbackReason: getErrMessage(err) };
    }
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
