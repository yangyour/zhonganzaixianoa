import { API_BASE_URL, API_MODE, downloadBlob, getAuthToken } from '@/services/http';
import { remoteJsonRequest, type ApiCallResult } from '@/services/api/synergy.api';
import { generateIdempotencyKey, listSalesContracts } from '@/services/api/commerce.api';
import { INITIAL_CUSTOMERS, INITIAL_DAILY_REPORTS, INITIAL_PROJECTS, type DailyReportRow } from '@/mock/businessData';
import { INITIAL_HUB_DATA } from '@/mock/hubSeedData';
import { getCurrentYearMonth, getNowMinuteStr, getTodayStr } from '@/utils/date';

export const FINANCE_WORKSPACE_ENDPOINTS = {
  bankPool: '/finance/bank-pool',
  bankPoolAllocate: (id: string) => `/finance/bank-pool/${encodeURIComponent(id)}/allocate`,
  parseEinvoice: '/finance/invoices/parse-einvoice',
  invoiceLedger: '/finance/invoices/ledger',
  arAging: '/finance/ar-aging',
  dunningPdf: (contractId: string) => `/finance/ar-aging/${encodeURIComponent(contractId)}/dunning-pdf`,
  exportErpVouchers: '/finance/vouchers/export-erp',
  commissions: '/finance/commissions',
  generateCommissions: '/finance/commissions/generate',
  syncPayroll: (id: string) => `/finance/commissions/${encodeURIComponent(id)}/sync-payroll`,
  reimbursableDailyReports: '/synergy/daily-reports/reimbursable',
  expensesFromDailyReports: '/synergy/expenses/from-daily-reports',
  fieldMemoExtract: '/synergy/field-memo/extract',
  fieldMemoCommit: '/synergy/field-memo/commit',
  parseLicenseText: '/customers/parse-license-text',
} as const;

export type BankReceiptStatus = 'pending' | 'partial' | 'allocated';

export interface BankReceiptAllocationRecord {
  id: string;
  contractId: string;
  contractNo: string;
  contractTitle?: string;
  customerName: string;
  amount: number;
  remark?: string;
  allocatedAt: string;
}

export interface BankReceiptRecord {
  id: string;
  bankFlowNo: string;
  payerName: string;
  bankAccountName: string;
  totalAmount: number;
  allocatedAmount: number;
  remainingAmount: number;
  tradeDate: string;
  summary: string;
  status: BankReceiptStatus;
  importedBy?: string;
  createdAt?: string;
  allocations: BankReceiptAllocationRecord[];
}

export interface CreateBankReceiptInput {
  bankFlowNo: string;
  payerName: string;
  bankAccountName: string;
  totalAmount: number;
  tradeDate: string;
  summary?: string;
}

export interface BankReceiptAllocationLine {
  contractId: string;
  amount: number;
  remark?: string;
}

export interface AllocateBankReceiptInput {
  allocations: BankReceiptAllocationLine[];
  idempotencyKey?: string;
}

export interface AllocatableContractOption {
  id: string;
  contractNo: string;
  title: string;
  customerName: string;
  totalAmount: number;
  receivedAmount: number;
  unpaidAmount: number;
  salesOwner?: string;
}

export interface ParsedEinvoiceResult {
  invoiceNo: string;
  issueDate: string;
  buyerName: string;
  buyerTaxNo: string;
  sellerName: string;
  taxRate: number;
  amountExclTax: number;
  taxAmount: number;
  totalAmount: number;
}

export interface InvoiceLedgerItem {
  id: string;
  invoiceNo: string;
  direction: 'sales' | 'purchase';
  issueDate: string;
  counterpartyName: string;
  buyerName: string;
  sellerName: string;
  buyerTaxNo?: string;
  contractNo?: string;
  taxRate: number;
  amountExclTax: number;
  taxAmount: number;
  totalAmount: number;
  status: string;
  sourceFileName?: string;
}

export type ArAgingBucketKey = 'notDue' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90Plus';

export interface ArAgingItem {
  contractId: string;
  contractNo: string;
  contractTitle: string;
  customerName: string;
  salesOwner: string;
  totalAmount: number;
  receivedAmount: number;
  unpaidAmount: number;
  dueDate: string;
  overdueDays: number;
  bucket: ArAgingBucketKey;
  notDue: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d90Plus: number;
  stageName?: string;
}

export interface ArAgingSummary {
  totalUnpaid: number;
  notDue: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d90Plus: number;
  overdueCount: number;
}

export interface ArAgingResponse {
  summary: ArAgingSummary;
  items: ArAgingItem[];
}

export interface CommissionEvidenceItem {
  receiptFlowNo: string;
  contractNo: string;
  customerName: string;
  collectedDate: string;
  collectedAmount: number;
  purchaseCost: number;
  expenseDeduction: number;
  agingFactor: number;
  agingLabel: string;
  netProfit: number;
  commissionAmount: number;
}

export interface CommissionStatementItem {
  id: string;
  periodMonth: string;
  employeeId: string;
  employeeName: string;
  deptName?: string;
  roleTrack: string;
  collectedAmount: number;
  realizedNetProfit: number;
  commissionRate: number;
  commissionAmount: number;
  status: 'draft' | 'locked' | 'synced' | string;
  evidence: CommissionEvidenceItem[];
  lockedBy?: string;
  lockedAt?: string;
}

export interface ReimbursableDailyReportItem {
  id: string;
  code: string;
  date: string;
  customerId?: string;
  customerShort: string;
  workType: string;
  workMode: string;
  plan: string;
  result: string;
  projectId?: string;
  projectName?: string;
  suggestedCategory: string;
  suggestedAmount: number;
}

export interface CreateExpenseFromReportsInput {
  reportIds: string[];
  projectId?: string;
  items: Array<{
    reportId: string;
    category: string;
    amount: number;
    remark: string;
  }>;
}

export interface CreateExpenseFromReportsResult {
  id: string;
  docNo: string;
  totalAmount: number;
  reportCount: number;
  status: string;
}

export interface FieldMemoDraft {
  dailyReportDraft: {
    date: string;
    customerShort: string;
    customerId?: string;
    workType: DailyReportRow['workType'];
    workMode: DailyReportRow['workMode'];
    plan: string;
    result: string;
    status: DailyReportRow['status'];
  };
  customerFollowDraft: {
    customerName: string;
    customerId?: string;
    contactName: string;
    followType: string;
    content: string;
    nextFollowDate: string;
  };
  projectPatch: {
    projectId?: string;
    projectName: string;
    stageHint: string;
    progressNote: string;
    nextStep: string;
    expectedSignDate?: string;
    riskNote?: string;
  };
}

export interface CommitFieldMemoInput {
  rawText?: string;
  dailyReportDraft: FieldMemoDraft['dailyReportDraft'];
  customerFollowDraft: FieldMemoDraft['customerFollowDraft'];
  projectPatch: FieldMemoDraft['projectPatch'];
}

export interface CommitFieldMemoResult {
  dailyReportId: string;
  customerFollowId: string;
  projectId?: string;
  dailyReport?: DailyReportRow;
}

export interface ParsedLicenseInfo {
  name: string;
  shortName?: string;
  creditCode: string;
  address: string;
  industry1: string;
  scale: string;
  legalRep: string;
  registeredCapital?: string;
  establishedDate?: string;
}

// ============================================================================
// 工具与规范化函数
// ============================================================================

function toMoney(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

function buildQuery(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v && v !== 'all' && v !== '全部') qs.set(k, v);
  });
  const s = qs.toString();
  return s ? `?${s}` : '';
}

function normalizeReceiptStatus(raw: unknown, total: number, allocated: number): BankReceiptStatus {
  const s = String(raw || '').toLowerCase();
  if (s === 'allocated' || s === '已核销' || s === '已全额核销') return 'allocated';
  if (s === 'partial' || s === '部分认领' || s === '部分核销') return 'partial';
  if (s === 'pending' || s === '待认领' || s === '未认领') return 'pending';
  if (total > 0 && allocated >= total - 0.01) return 'allocated';
  if (allocated > 0.01) return 'partial';
  return 'pending';
}

function normalizeBankReceipt(raw: unknown): BankReceiptRecord {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const totalAmount = toMoney(r.totalAmount ?? r.amount ?? 0);
  const allocatedAmount = toMoney(r.allocatedAmount ?? 0);
  const remainingAmount = Math.max(0, toMoney(r.remainingAmount ?? totalAmount - allocatedAmount));
  const rawAllocs = Array.isArray(r.allocations) ? r.allocations : [];
  const allocations: BankReceiptAllocationRecord[] = rawAllocs.map((a, idx) => {
    const item = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
    return {
      id: String(item.id ?? `alloc-${idx}`),
      contractId: String(item.contractId ?? ''),
      contractNo: String(item.contractNo ?? item.contractId ?? ''),
      contractTitle: typeof item.contractTitle === 'string' ? item.contractTitle : undefined,
      customerName: String(item.customerName ?? ''),
      amount: toMoney(item.amount ?? 0),
      remark: typeof item.remark === 'string' ? item.remark : undefined,
      allocatedAt: String(item.allocatedAt ?? item.createdAt ?? '').slice(0, 16) || getNowMinuteStr(),
    };
  });
  return {
    id: String(r.id ?? ''),
    bankFlowNo: String(r.bankFlowNo ?? r.flowNo ?? ''),
    payerName: String(r.payerName ?? r.counterparty ?? ''),
    bankAccountName: String(r.bankAccountName ?? r.accountName ?? '招商银行深圳高新支行基本户'),
    totalAmount,
    allocatedAmount,
    remainingAmount,
    tradeDate: String(r.tradeDate ?? '').slice(0, 10) || getTodayStr(),
    summary: String(r.summary ?? ''),
    status: normalizeReceiptStatus(r.status, totalAmount, allocatedAmount),
    importedBy: typeof r.importedBy === 'string' ? r.importedBy : undefined,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : undefined,
    allocations,
  };
}

function normalizeInvoiceItem(raw: unknown): InvoiceLedgerItem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const dirRaw = String(r.direction ?? 'sales').toLowerCase();
  const direction: 'sales' | 'purchase' =
    dirRaw === 'purchase' || dirRaw === '进项' || dirRaw === 'in' ? 'purchase' : 'sales';
  const buyerName = String(r.buyerName ?? (direction === 'sales' ? r.counterpartyName ?? '' : '众安信息科技有限公司'));
  const sellerName = String(r.sellerName ?? (direction === 'purchase' ? r.counterpartyName ?? '' : '众安信息科技有限公司'));
  const totalAmount = toMoney(r.totalAmount ?? r.amount ?? 0);
  const taxRate = Number(r.taxRate ?? 13);
  const amountExclTax = toMoney(
    r.amountExclTax ?? (taxRate > 0 ? totalAmount / (1 + taxRate / 100) : totalAmount)
  );
  const taxAmount = toMoney(r.taxAmount ?? totalAmount - amountExclTax);
  return {
    id: String(r.id ?? `inv-${Date.now()}`),
    invoiceNo: String(r.invoiceNo ?? ''),
    direction,
    issueDate: String(r.issueDate ?? '').slice(0, 10) || getTodayStr(),
    counterpartyName: String(r.counterpartyName ?? (direction === 'sales' ? buyerName : sellerName)),
    buyerName,
    sellerName,
    buyerTaxNo: typeof r.buyerTaxNo === 'string' ? r.buyerTaxNo : undefined,
    contractNo: typeof r.contractNo === 'string' ? r.contractNo : undefined,
    taxRate: Number.isFinite(taxRate) ? taxRate : 13,
    amountExclTax,
    taxAmount,
    totalAmount,
    status: String(r.status ?? '已开具'),
    sourceFileName: typeof r.sourceFileName === 'string' ? r.sourceFileName : undefined,
  };
}

function normalizeArAging(raw: unknown): ArAgingResponse {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawItems = Array.isArray(raw)
    ? raw
    : Array.isArray(obj.items)
    ? obj.items
    : [];
  const items: ArAgingItem[] = rawItems.map((it, idx) => {
    const r = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    const overdueDays = Math.max(0, Math.round(Number(r.overdueDays ?? 0)));
    const unpaidAmount = toMoney(r.unpaidAmount ?? Math.max(0, Number(r.totalAmount ?? 0) - Number(r.receivedAmount ?? 0)));
    const bucket: ArAgingBucketKey =
      overdueDays <= 0
        ? 'notDue'
        : overdueDays <= 30
        ? 'd1_30'
        : overdueDays <= 60
        ? 'd31_60'
        : overdueDays <= 90
        ? 'd61_90'
        : 'd90Plus';
    return {
      contractId: String(r.contractId ?? r.id ?? `ar-${idx}`),
      contractNo: String(r.contractNo ?? r.code ?? ''),
      contractTitle: String(r.contractTitle ?? r.title ?? ''),
      customerName: String(r.customerName ?? ''),
      salesOwner: String(r.salesOwner ?? r.owner ?? ''),
      totalAmount: toMoney(r.totalAmount ?? 0),
      receivedAmount: toMoney(r.receivedAmount ?? 0),
      unpaidAmount,
      dueDate: String(r.dueDate ?? '').slice(0, 10) || '—',
      overdueDays,
      bucket: (r.bucket as ArAgingBucketKey) || bucket,
      notDue: toMoney(r.notDue ?? (bucket === 'notDue' ? unpaidAmount : 0)),
      d1_30: toMoney(r.d1_30 ?? (bucket === 'd1_30' ? unpaidAmount : 0)),
      d31_60: toMoney(r.d31_60 ?? (bucket === 'd31_60' ? unpaidAmount : 0)),
      d61_90: toMoney(r.d61_90 ?? (bucket === 'd61_90' ? unpaidAmount : 0)),
      d90Plus: toMoney(r.d90Plus ?? (bucket === 'd90Plus' ? unpaidAmount : 0)),
      stageName: typeof r.stageName === 'string' ? r.stageName : undefined,
    };
  });

  const computedSummary: ArAgingSummary = items.reduce(
    (acc, item) => {
      acc.totalUnpaid = toMoney(acc.totalUnpaid + item.unpaidAmount);
      acc.notDue = toMoney(acc.notDue + item.notDue);
      acc.d1_30 = toMoney(acc.d1_30 + item.d1_30);
      acc.d31_60 = toMoney(acc.d31_60 + item.d31_60);
      acc.d61_90 = toMoney(acc.d61_90 + item.d61_90);
      acc.d90Plus = toMoney(acc.d90Plus + item.d90Plus);
      if (item.overdueDays > 0) acc.overdueCount += 1;
      return acc;
    },
    { totalUnpaid: 0, notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90Plus: 0, overdueCount: 0 }
  );

  return {
    summary: (obj.summary as ArAgingSummary) || computedSummary,
    items,
  };
}

function normalizeCommissionItem(raw: unknown): CommissionStatementItem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let evidenceRaw = r.evidence ?? r.evidenceJson;
  if (typeof evidenceRaw === 'string') {
    try {
      evidenceRaw = JSON.parse(evidenceRaw);
    } catch {
      evidenceRaw = [];
    }
  }
  const evidenceArr = Array.isArray(evidenceRaw) ? evidenceRaw : [];
  const evidence: CommissionEvidenceItem[] = evidenceArr.map((ev) => {
    const e = (ev && typeof ev === 'object' ? ev : {}) as Record<string, unknown>;
    return {
      receiptFlowNo: String(e.receiptFlowNo ?? e.bankFlowNo ?? ''),
      contractNo: String(e.contractNo ?? ''),
      customerName: String(e.customerName ?? ''),
      collectedDate: String(e.collectedDate ?? '').slice(0, 10) || getTodayStr(),
      collectedAmount: toMoney(e.collectedAmount ?? 0),
      purchaseCost: toMoney(e.purchaseCost ?? 0),
      expenseDeduction: toMoney(e.expenseDeduction ?? 0),
      agingFactor: Number(e.agingFactor ?? 1),
      agingLabel: String(e.agingLabel ?? '按期回款 (1.0x)'),
      netProfit: toMoney(e.netProfit ?? 0),
      commissionAmount: toMoney(e.commissionAmount ?? 0),
    };
  });

  return {
    id: String(r.id ?? ''),
    periodMonth: String(r.periodMonth ?? getCurrentYearMonth()),
    employeeId: String(r.employeeId ?? ''),
    employeeName: String(r.employeeName ?? ''),
    deptName: typeof r.deptName === 'string' ? r.deptName : undefined,
    roleTrack: String(r.roleTrack ?? '直销铁军'),
    collectedAmount: toMoney(r.collectedAmount ?? 0),
    realizedNetProfit: toMoney(r.realizedNetProfit ?? 0),
    commissionRate: Number(r.commissionRate ?? 0.12),
    commissionAmount: toMoney(r.commissionAmount ?? 0),
    status: String(r.status ?? 'draft'),
    evidence,
    lockedBy: typeof r.lockedBy === 'string' ? r.lockedBy : undefined,
    lockedAt: typeof r.lockedAt === 'string' ? r.lockedAt : undefined,
  };
}

// ============================================================================
// 本地 Mock 内存态存储（双模交互完全真实联动）
// ============================================================================

const SEED_CONTRACTS: AllocatableContractOption[] = (() => {
  const fromHub = (INITIAL_HUB_DATA.salesContracts || []).map((row) => {
    const total = toMoney(row.amount || 0);
    const received = toMoney(row.receivedAmount || 0);
    return {
      id: row.id,
      contractNo: row.code,
      title: row.title,
      customerName: row.customer,
      totalAmount: total,
      receivedAmount: received,
      unpaidAmount: Math.max(0, toMoney(total - received)),
      salesOwner: row.owner,
    };
  });
  if (fromHub.length > 0) return fromHub;
  return [
    {
      id: 'sc-1',
      contractNo: 'ZA-XS-2026-101',
      title: '核心数据中心双活网络扩容合同',
      customerName: '深圳华强智造集团有限公司',
      totalAmount: 1280000,
      receivedAmount: 640000,
      unpaidAmount: 640000,
      salesOwner: '陈志远',
    },
    {
      id: 'sc-2',
      contractNo: 'ZA-XS-2026-104',
      title: '零信任安全接入平台二期合同',
      customerName: '深圳迈瑞生物医疗电子股份有限公司',
      totalAmount: 960000,
      receivedAmount: 480000,
      unpaidAmount: 480000,
      salesOwner: '王海洋',
    },
    {
      id: 'sc-3',
      contractNo: 'ZA-XS-2026-108',
      title: '研发终端防泄密与行为审计扩容',
      customerName: '比亚迪精密制造有限公司',
      totalAmount: 780000,
      receivedAmount: 234000,
      unpaidAmount: 546000,
      salesOwner: '刘思远',
    },
  ];
})();

let mockBankPool: BankReceiptRecord[] = [
  {
    id: 'br-1001',
    bankFlowNo: 'CMB20261224008912',
    payerName: '深圳华强智造集团有限公司',
    bankAccountName: '招商银行深圳高新支行基本户',
    totalAmount: 520000,
    allocatedAmount: 0,
    remainingAmount: 520000,
    tradeDate: '2026-12-24',
    summary: '货款及二期网络设备进度款',
    status: 'pending',
    importedBy: '林晓敏',
    createdAt: '2026-12-24 10:12',
    allocations: [],
  },
  {
    id: 'br-1002',
    bankFlowNo: 'ICBC20261223004519',
    payerName: '深圳迈瑞生物医疗电子股份有限公司',
    bankAccountName: '工商银行科技园支行一般户',
    totalAmount: 480000,
    allocatedAmount: 300000,
    remainingAmount: 180000,
    tradeDate: '2026-12-23',
    summary: '零信任项目二期阶段款与年度维保合并汇款',
    status: 'partial',
    importedBy: '林晓敏',
    createdAt: '2026-12-23 15:40',
    allocations: [
      {
        id: 'al-1',
        contractId: SEED_CONTRACTS[1]?.id || 'sc-2',
        contractNo: SEED_CONTRACTS[1]?.contractNo || 'ZA-XS-2026-104',
        contractTitle: SEED_CONTRACTS[1]?.title,
        customerName: '深圳迈瑞生物医疗电子股份有限公司',
        amount: 300000,
        remark: '首期到货款核销',
        allocatedAt: '2026-12-23 16:05',
      },
    ],
  },
  {
    id: 'br-1003',
    bankFlowNo: 'CMB20261221007304',
    payerName: '深圳市思乐数据技术有限公司',
    bankAccountName: '招商银行深圳高新支行基本户',
    totalAmount: 215000,
    allocatedAmount: 0,
    remainingAmount: 215000,
    tradeDate: '2026-12-21',
    summary: 'MSP年度安全托管及防火墙续费',
    status: 'pending',
    importedBy: '林晓敏',
    createdAt: '2026-12-21 14:22',
    allocations: [],
  },
  {
    id: 'br-1004',
    bankFlowNo: 'CCB20261218002190',
    payerName: '比亚迪精密制造有限公司',
    bankAccountName: '招商银行深圳高新支行基本户',
    totalAmount: 360000,
    allocatedAmount: 360000,
    remainingAmount: 0,
    tradeDate: '2026-12-18',
    summary: '防泄密系统验收款',
    status: 'allocated',
    importedBy: '林晓敏',
    createdAt: '2026-12-18 11:08',
    allocations: [
      {
        id: 'al-2',
        contractId: SEED_CONTRACTS[2]?.id || 'sc-3',
        contractNo: SEED_CONTRACTS[2]?.contractNo || 'ZA-XS-2026-108',
        contractTitle: SEED_CONTRACTS[2]?.title,
        customerName: '比亚迪精密制造有限公司',
        amount: 360000,
        remark: '终验回款全额认领',
        allocatedAt: '2026-12-18 16:30',
      },
    ],
  },
];

let mockInvoiceLedger: InvoiceLedgerItem[] = [
  {
    id: 'inv-2001',
    invoiceNo: '26442000000189234512',
    direction: 'sales',
    issueDate: '2026-12-22',
    counterpartyName: '深圳华强智造集团有限公司',
    buyerName: '深圳华强智造集团有限公司',
    sellerName: '众安信息科技有限公司',
    buyerTaxNo: '91440300754289103X',
    contractNo: SEED_CONTRACTS[0]?.contractNo || 'ZA-XS-2026-101',
    taxRate: 13,
    amountExclTax: 566371.68,
    taxAmount: 73628.32,
    totalAmount: 640000,
    status: '已开具',
    sourceFileName: '数电专票_华强智造_640000.pdf',
  },
  {
    id: 'inv-2002',
    invoiceNo: '26442000000189230188',
    direction: 'sales',
    issueDate: '2026-12-19',
    counterpartyName: '深圳迈瑞生物医疗电子股份有限公司',
    buyerName: '深圳迈瑞生物医疗电子股份有限公司',
    sellerName: '众安信息科技有限公司',
    buyerTaxNo: '914403007084678371',
    contractNo: SEED_CONTRACTS[1]?.contractNo || 'ZA-XS-2026-104',
    taxRate: 13,
    amountExclTax: 424778.76,
    taxAmount: 55221.24,
    totalAmount: 480000,
    status: '已开具',
    sourceFileName: '数电专票_迈瑞医疗_480000.xml',
  },
  {
    id: 'inv-2003',
    invoiceNo: '26442000000188114029',
    direction: 'purchase',
    issueDate: '2026-12-16',
    counterpartyName: '神州数码（深圳）有限公司',
    buyerName: '众安信息科技有限公司',
    sellerName: '神州数码（深圳）有限公司',
    buyerTaxNo: '91440300MA5D99281K',
    contractNo: 'ZA-CG-2026-089',
    taxRate: 13,
    amountExclTax: 371681.42,
    taxAmount: 48318.58,
    totalAmount: 420000,
    status: '已认证抵扣',
    sourceFileName: '进项数电_神州数码_420000.xml',
  },
  {
    id: 'inv-2004',
    invoiceNo: '26442000000187059310',
    direction: 'purchase',
    issueDate: '2026-12-11',
    counterpartyName: '深信服科技股份有限公司',
    buyerName: '众安信息科技有限公司',
    sellerName: '深信服科技股份有限公司',
    buyerTaxNo: '91440300MA5D99281K',
    contractNo: 'ZA-CG-2026-084',
    taxRate: 6,
    amountExclTax: 188679.25,
    taxAmount: 11320.75,
    totalAmount: 200000,
    status: '已认证抵扣',
    sourceFileName: '进项数电_深信服_200000.pdf',
  },
];

let mockArAgingItems: ArAgingItem[] = [
  {
    contractId: SEED_CONTRACTS[0]?.id || 'sc-1',
    contractNo: SEED_CONTRACTS[0]?.contractNo || 'ZA-XS-2026-101',
    contractTitle: SEED_CONTRACTS[0]?.title || '核心数据中心双活网络扩容合同',
    customerName: '深圳华强智造集团有限公司',
    salesOwner: '陈志远',
    totalAmount: 1280000,
    receivedAmount: 640000,
    unpaidAmount: 640000,
    dueDate: '2027-01-15',
    overdueDays: 0,
    bucket: 'notDue',
    notDue: 640000,
    d1_30: 0,
    d31_60: 0,
    d61_90: 0,
    d90Plus: 0,
    stageName: '终验回款',
  },
  {
    contractId: SEED_CONTRACTS[1]?.id || 'sc-2',
    contractNo: SEED_CONTRACTS[1]?.contractNo || 'ZA-XS-2026-104',
    contractTitle: SEED_CONTRACTS[1]?.title || '零信任安全接入平台二期合同',
    customerName: '深圳迈瑞生物医疗电子股份有限公司',
    salesOwner: '王海洋',
    totalAmount: 960000,
    receivedAmount: 620000,
    unpaidAmount: 340000,
    dueDate: '2026-12-08',
    overdueDays: 19,
    bucket: 'd1_30',
    notDue: 0,
    d1_30: 340000,
    d31_60: 0,
    d61_90: 0,
    d90Plus: 0,
    stageName: '初验回款',
  },
  {
    contractId: SEED_CONTRACTS[2]?.id || 'sc-3',
    contractNo: SEED_CONTRACTS[2]?.contractNo || 'ZA-XS-2026-108',
    contractTitle: SEED_CONTRACTS[2]?.title || '研发终端防泄密与行为审计扩容',
    customerName: '比亚迪精密制造有限公司',
    salesOwner: '刘思远',
    totalAmount: 780000,
    receivedAmount: 540000,
    unpaidAmount: 240000,
    dueDate: '2026-11-12',
    overdueDays: 45,
    bucket: 'd31_60',
    notDue: 0,
    d1_30: 0,
    d31_60: 240000,
    d61_90: 0,
    d90Plus: 0,
    stageName: '质保前尾款',
  },
  {
    contractId: 'sc-ar-4',
    contractNo: 'ZA-XS-2026-079',
    contractTitle: '园区无线网络改造与安全审计合同',
    customerName: '深圳市元征科技股份有限公司',
    salesOwner: '方明',
    totalAmount: 420000,
    receivedAmount: 260000,
    unpaidAmount: 160000,
    dueDate: '2026-10-14',
    overdueDays: 74,
    bucket: 'd61_90',
    notDue: 0,
    d1_30: 0,
    d31_60: 0,
    d61_90: 160000,
    d90Plus: 0,
    stageName: '验收尾款',
  },
  {
    contractId: 'sc-ar-5',
    contractNo: 'ZA-XS-2026-052',
    contractTitle: '分支机构下一代防火墙年度维保',
    customerName: '立讯精密工业股份有限公司',
    salesOwner: '王海洋',
    totalAmount: 310000,
    receivedAmount: 190000,
    unpaidAmount: 120000,
    dueDate: '2026-09-10',
    overdueDays: 108,
    bucket: 'd90Plus',
    notDue: 0,
    d1_30: 0,
    d31_60: 0,
    d61_90: 0,
    d90Plus: 120000,
    stageName: '维保尾款',
  },
];

let mockCommissions: CommissionStatementItem[] = [
  {
    id: 'comm-202612-1',
    periodMonth: '2026-12',
    employeeId: 'emp-02',
    employeeName: '王海洋',
    deptName: '销售一部（政企与制造）',
    roleTrack: '高级客户经理',
    collectedAmount: 780000,
    realizedNetProfit: 196200,
    commissionRate: 0.15,
    commissionAmount: 29430,
    status: 'draft',
    evidence: [
      {
        receiptFlowNo: 'ICBC20261223004519',
        contractNo: 'ZA-XS-2026-104',
        customerName: '深圳迈瑞生物医疗电子股份有限公司',
        collectedDate: '2026-12-23',
        collectedAmount: 480000,
        purchaseCost: 342000,
        expenseDeduction: 4800,
        agingFactor: 1.0,
        agingLabel: '账期内回款 (1.0x)',
        netProfit: 133200,
        commissionAmount: 19980,
      },
      {
        receiptFlowNo: 'CMB20261215003108',
        contractNo: 'ZA-XS-2026-091',
        customerName: '立讯精密工业股份有限公司',
        collectedDate: '2026-12-15',
        collectedAmount: 300000,
        purchaseCost: 222000,
        expenseDeduction: 3882.35,
        agingFactor: 0.85,
        agingLabel: '逾期31-60天 (0.85x)',
        netProfit: 63000,
        commissionAmount: 9450,
      },
    ],
  },
  {
    id: 'comm-202612-2',
    periodMonth: '2026-12',
    employeeId: 'emp-01',
    employeeName: '陈志远',
    deptName: '销售一部（政企与制造）',
    roleTrack: '销售总监',
    collectedAmount: 640000,
    realizedNetProfit: 168500,
    commissionRate: 0.12,
    commissionAmount: 20220,
    status: 'synced',
    lockedBy: '林晓敏',
    lockedAt: '2026-12-24 17:30',
    evidence: [
      {
        receiptFlowNo: 'CMB20261219001822',
        contractNo: 'ZA-XS-2026-101',
        customerName: '深圳华强智造集团有限公司',
        collectedDate: '2026-12-19',
        collectedAmount: 640000,
        purchaseCost: 465000,
        expenseDeduction: 6500,
        agingFactor: 1.0,
        agingLabel: '账期内回款 (1.0x)',
        netProfit: 168500,
        commissionAmount: 20220,
      },
    ],
  },
  {
    id: 'comm-202612-3',
    periodMonth: '2026-12',
    employeeId: 'emp-03',
    employeeName: '刘思远',
    deptName: '销售二部（金融与大客户）',
    roleTrack: '大客户经理',
    collectedAmount: 360000,
    realizedNetProfit: 88400,
    commissionRate: 0.14,
    commissionAmount: 12376,
    status: 'draft',
    evidence: [
      {
        receiptFlowNo: 'CCB20261218002190',
        contractNo: 'ZA-XS-2026-108',
        customerName: '比亚迪精密制造有限公司',
        collectedDate: '2026-12-18',
        collectedAmount: 360000,
        purchaseCost: 268000,
        expenseDeduction: 3600,
        agingFactor: 1.0,
        agingLabel: '账期内回款 (1.0x)',
        netProfit: 88400,
        commissionAmount: 12376,
      },
    ],
  },
];

const mockClaimedReportIds = new Set<string>();

// ============================================================================
// 1. 公户水单池 CRUD 与一拆多核销
// ============================================================================

export async function listBankReceipts(
  params: { status?: string; keyword?: string } = {},
  signal?: AbortSignal
): Promise<ApiCallResult<BankReceiptRecord[]>> {
  const filterLocal = (items: BankReceiptRecord[]) => {
    const kw = (params.keyword || '').trim().toLowerCase();
    return items.filter((it) => {
      if (params.status && params.status !== 'all' && params.status !== '全部' && it.status !== params.status) {
        return false;
      }
      if (
        kw &&
        !it.bankFlowNo.toLowerCase().includes(kw) &&
        !it.payerName.toLowerCase().includes(kw) &&
        !it.summary.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  };

  if (API_MODE !== 'remote') {
    return { data: filterLocal(mockBankPool), source: 'mock', ok: true };
  }

  const qs = buildQuery({ status: params.status, keyword: params.keyword?.trim() });
  const res = await remoteJsonRequest<BankReceiptRecord[] | { items?: BankReceiptRecord[] }>(
    `${FINANCE_WORKSPACE_ENDPOINTS.bankPool}${qs}`,
    { method: 'GET', signal }
  );
  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.items)
    ? res.data.items
    : [];
  return { data: rawList.map(normalizeBankReceipt), source: 'remote', ok: true };
}

export async function createBankReceipts(
  input: CreateBankReceiptInput | CreateBankReceiptInput[]
): Promise<ApiCallResult<BankReceiptRecord[]>> {
  const list = Array.isArray(input) ? input : [input];

  if (API_MODE !== 'remote') {
    const created: BankReceiptRecord[] = list.map((item, i) => {
      const amt = toMoney(item.totalAmount);
      return {
        id: `br-${Date.now()}-${i}`,
        bankFlowNo: item.bankFlowNo.trim() || `BANK${Date.now().toString().slice(-8)}${i}`,
        payerName: item.payerName.trim(),
        bankAccountName: item.bankAccountName.trim() || '招商银行深圳高新支行基本户',
        totalAmount: amt,
        allocatedAmount: 0,
        remainingAmount: amt,
        tradeDate: item.tradeDate || getTodayStr(),
        summary: (item.summary || '').trim() || '银行对公来款',
        status: 'pending',
        importedBy: '当前财务',
        createdAt: getNowMinuteStr(),
        allocations: [],
      };
    });
    mockBankPool = [...created, ...mockBankPool];
    return { data: created, source: 'mock', ok: true };
  }

  const body = Array.isArray(input) ? { items: list } : list[0];
  const res = await remoteJsonRequest<BankReceiptRecord | BankReceiptRecord[] | { items?: BankReceiptRecord[] }>(
    FINANCE_WORKSPACE_ENDPOINTS.bankPool,
    { method: 'POST', body: JSON.stringify(body) }
  );
  const rows = Array.isArray(res.data)
    ? res.data
    : res.data && typeof res.data === 'object' && 'items' in res.data && Array.isArray(res.data.items)
    ? res.data.items
    : [res.data as BankReceiptRecord];
  return { data: rows.map(normalizeBankReceipt), source: 'remote', ok: true };
}

export async function allocateBankReceipt(
  receiptId: string,
  payload: AllocateBankReceiptInput,
  contractCatalog: AllocatableContractOption[] = SEED_CONTRACTS
): Promise<ApiCallResult<BankReceiptRecord>> {
  const idempotencyKey = payload.idempotencyKey || generateIdempotencyKey('bank-alloc');
  const cleanAllocs = payload.allocations
    .map((line) => ({
      contractId: line.contractId,
      amount: toMoney(line.amount),
      remark: line.remark?.trim() || undefined,
    }))
    .filter((line) => line.contractId && line.amount > 0);

  if (cleanAllocs.length === 0) {
    throw new Error('请至少填写一条有效合同核销金额');
  }

  if (API_MODE !== 'remote') {
    const idx = mockBankPool.findIndex((item) => item.id === receiptId);
    if (idx < 0) throw new Error('未找到对应水单记录');
    const target = mockBankPool[idx];
    const sum = toMoney(cleanAllocs.reduce((acc, a) => acc + a.amount, 0));
    if (sum > target.remainingAmount + 0.01) {
      throw new Error('本次拆分合计不能超过水单剩余可分配余额');
    }
    const newAllocs: BankReceiptAllocationRecord[] = cleanAllocs.map((a, i) => {
      const c = contractCatalog.find((opt) => opt.id === a.contractId);
      return {
        id: `al-${Date.now()}-${i}`,
        contractId: a.contractId,
        contractNo: c?.contractNo || a.contractId,
        contractTitle: c?.title,
        customerName: c?.customerName || target.payerName,
        amount: a.amount,
        remark: a.remark,
        allocatedAt: getNowMinuteStr(),
      };
    });
    const nextAllocated = toMoney(target.allocatedAmount + sum);
    const nextRemaining = Math.max(0, toMoney(target.totalAmount - nextAllocated));
    const updated: BankReceiptRecord = {
      ...target,
      allocatedAmount: nextAllocated,
      remainingAmount: nextRemaining,
      status: normalizeReceiptStatus('', target.totalAmount, nextAllocated),
      allocations: [...target.allocations, ...newAllocs],
    };
    mockBankPool = mockBankPool.map((item) => (item.id === receiptId ? updated : item));

    // 同步减少本地应收账龄里的未收余额
    mockArAgingItems = mockArAgingItems.map((ar) => {
      const hit = cleanAllocs.find((a) => a.contractId === ar.contractId);
      if (!hit) return ar;
      const nextReceived = toMoney(ar.receivedAmount + hit.amount);
      const nextUnpaid = Math.max(0, toMoney(ar.totalAmount - nextReceived));
      return {
        ...ar,
        receivedAmount: nextReceived,
        unpaidAmount: nextUnpaid,
        notDue: ar.bucket === 'notDue' ? nextUnpaid : 0,
        d1_30: ar.bucket === 'd1_30' ? nextUnpaid : 0,
        d31_60: ar.bucket === 'd31_60' ? nextUnpaid : 0,
        d61_90: ar.bucket === 'd61_90' ? nextUnpaid : 0,
        d90Plus: ar.bucket === 'd90Plus' ? nextUnpaid : 0,
      };
    });

    return { data: updated, source: 'mock', ok: true };
  }

  const res = await remoteJsonRequest<BankReceiptRecord>(
    FINANCE_WORKSPACE_ENDPOINTS.bankPoolAllocate(receiptId),
    {
      method: 'POST',
      body: JSON.stringify({ allocations: cleanAllocs, idempotencyKey }),
    }
  );
  return { data: normalizeBankReceipt(res.data), source: 'remote', ok: true };
}

export async function listAllocatableContracts(
  signal?: AbortSignal
): Promise<AllocatableContractOption[]> {
  if (API_MODE !== 'remote') {
    return SEED_CONTRACTS;
  }
  try {
    const res = await listSalesContracts({ pageSize: 100 }, undefined, signal);
    return res.data.items.map((row) => {
      const total = toMoney(row.amount || 0);
      const received = toMoney(row.receivedAmount || 0);
      return {
        id: row.id,
        contractNo: row.code,
        title: row.title,
        customerName: row.customer,
        totalAmount: total,
        receivedAmount: received,
        unpaidAmount: Math.max(0, toMoney(total - received)),
        salesOwner: row.owner,
      };
    });
  } catch {
    return [];
  }
}

// ============================================================================
// 2. 数电发票原生解析 & 全局发票台账
// ============================================================================

function readTagValue(xml: string, tags: string[]): string {
  for (const tag of tags) {
    const m = xml.match(new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`, 'i'));
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return '';
}

async function parseEinvoiceLocally(file: File): Promise<ParsedEinvoiceResult> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xml')) {
    try {
      const text = await file.text();
      const invoiceNo =
        readTagValue(text, ['InvoiceNum', 'EInvoiceNumber', 'Fphm', 'InvoiceCode']) ||
        `26442000${Date.now().toString().slice(-12)}`;
      const issueDateRaw = readTagValue(text, ['IssueTime', 'Kprq', 'IssueDate']);
      const issueDate = issueDateRaw.slice(0, 10).replace(/\//g, '-') || getTodayStr();
      const buyerName =
        readTagValue(text, ['BuyerName', 'GmfMc', 'PurchaserName']) || '深圳华强智造集团有限公司';
      const buyerTaxNo =
        readTagValue(text, ['BuyerTaxID', 'GmfNsrsbh', 'PurchaserTaxNo']) || '91440300754289103X';
      const sellerName =
        readTagValue(text, ['SellerName', 'XsfMc']) || '众安信息科技有限公司';
      const totalRaw = Number(
        readTagValue(text, ['TotalTaxIncludedAmount', 'Jshj', 'AmountInFiguers'])
      );
      const exclRaw = Number(readTagValue(text, ['TotalAmount', 'Hjje', 'AmountExclTax']));
      const taxRaw = Number(readTagValue(text, ['TotalTax', 'Hjse', 'TaxAmount']));
      const rateRaw = Number(readTagValue(text, ['TaxRate', 'Slv']).replace('%', ''));

      const totalAmount = Number.isFinite(totalRaw) && totalRaw > 0
        ? toMoney(totalRaw)
        : Number.isFinite(exclRaw) && exclRaw > 0
        ? toMoney(exclRaw + (Number.isFinite(taxRaw) ? taxRaw : exclRaw * 0.13))
        : 113000;
      const taxRate = Number.isFinite(rateRaw) && rateRaw > 0 ? (rateRaw < 1 ? Math.round(rateRaw * 100) : rateRaw) : 13;
      const amountExclTax = Number.isFinite(exclRaw) && exclRaw > 0
        ? toMoney(exclRaw)
        : toMoney(totalAmount / (1 + taxRate / 100));
      const taxAmount = Number.isFinite(taxRaw) && taxRaw >= 0
        ? toMoney(taxRaw)
        : toMoney(totalAmount - amountExclTax);

      return {
        invoiceNo,
        issueDate,
        buyerName,
        buyerTaxNo,
        sellerName,
        taxRate,
        amountExclTax,
        taxAmount,
        totalAmount,
      };
    } catch {
      // fall through to deterministic preview
    }
  }

  // .pdf 或无 XML 结构时基于文件名线索提取
  const numMatch = file.name.match(/(\d{5,8})/);
  const totalAmount = numMatch ? toMoney(Number(numMatch[1])) : 158000;
  const taxRate = 13;
  const amountExclTax = toMoney(totalAmount / 1.13);
  const taxAmount = toMoney(totalAmount - amountExclTax);
  const matchedCustomer = INITIAL_CUSTOMERS.find(
    (c) => file.name.includes(c.shortName || '') || file.name.includes(c.name.slice(0, 4))
  );
  return {
    invoiceNo: `26442000${Date.now().toString().slice(-12)}`,
    issueDate: getTodayStr(),
    buyerName: matchedCustomer?.name || '深圳华强智造集团有限公司',
    buyerTaxNo: '91440300754289103X',
    sellerName: '众安信息科技有限公司',
    taxRate,
    amountExclTax,
    taxAmount,
    totalAmount,
  };
}

export async function parseEinvoiceFile(file: File): Promise<ApiCallResult<ParsedEinvoiceResult>> {
  if (API_MODE !== 'remote') {
    const parsed = await parseEinvoiceLocally(file);
    return { data: parsed, source: 'mock', ok: true };
  }

  if (!file.size || file.size > 25 * 1024 * 1024 || !/[.](pdf|xml)$/i.test(file.name)) {
    throw new Error('请上传 25 MB 以内的 PDF 或 XML 发票');
  }
  const form = new FormData();
  form.append('file', file);
  const res = await remoteJsonRequest<ParsedEinvoiceResult>(
    FINANCE_WORKSPACE_ENDPOINTS.parseEinvoice,
    { method: 'POST', body: form }
  );
  const d = res.data;
  return {
    data: {
      invoiceNo: String(d?.invoiceNo || ''),
      issueDate: String(d?.issueDate || getTodayStr()).slice(0, 10),
      buyerName: String(d?.buyerName || ''),
      buyerTaxNo: String(d?.buyerTaxNo || ''),
      sellerName: String(d?.sellerName || ''),
      taxRate: Number(d?.taxRate ?? 13),
      amountExclTax: toMoney(d?.amountExclTax ?? 0),
      taxAmount: toMoney(d?.taxAmount ?? 0),
      totalAmount: toMoney(d?.totalAmount ?? 0),
    },
    source: 'remote',
    ok: true,
  };
}

export async function listInvoiceLedger(
  params: { month?: string; direction?: 'sales' | 'purchase' | 'all' } = {},
  signal?: AbortSignal
): Promise<ApiCallResult<InvoiceLedgerItem[]>> {
  const filterLocal = (items: InvoiceLedgerItem[]) =>
    items.filter((item) => {
      if (params.month && !item.issueDate.startsWith(params.month)) return false;
      if (params.direction && params.direction !== 'all' && item.direction !== params.direction) {
        return false;
      }
      return true;
    });

  if (API_MODE !== 'remote') {
    return { data: filterLocal(mockInvoiceLedger), source: 'mock', ok: true };
  }

  const qs = buildQuery({
    month: params.month,
    direction: params.direction === 'all' ? undefined : params.direction,
  });
  const res = await remoteJsonRequest<InvoiceLedgerItem[] | { items?: InvoiceLedgerItem[] }>(
    `${FINANCE_WORKSPACE_ENDPOINTS.invoiceLedger}${qs}`,
    { method: 'GET', signal }
  );
  const list = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.items)
    ? res.data.items
    : [];
  return { data: list.map(normalizeInvoiceItem), source: 'remote', ok: true };
}

export function appendLocalInvoiceLedger(
  parsed: ParsedEinvoiceResult,
  options: { direction: 'sales' | 'purchase'; contractNo?: string; sourceFileName?: string }
): InvoiceLedgerItem {
  const item: InvoiceLedgerItem = {
    id: `inv-${Date.now()}`,
    invoiceNo: parsed.invoiceNo,
    direction: options.direction,
    issueDate: parsed.issueDate,
    counterpartyName: options.direction === 'sales' ? parsed.buyerName : parsed.sellerName,
    buyerName: parsed.buyerName,
    sellerName: parsed.sellerName,
    buyerTaxNo: parsed.buyerTaxNo,
    contractNo: options.contractNo?.trim() || undefined,
    taxRate: parsed.taxRate,
    amountExclTax: parsed.amountExclTax,
    taxAmount: parsed.taxAmount,
    totalAmount: parsed.totalAmount,
    status: options.direction === 'sales' ? '已开具' : '已认证抵扣',
    sourceFileName: options.sourceFileName,
  };
  mockInvoiceLedger = [item, ...mockInvoiceLedger];
  return item;
}

// ============================================================================
// 3. 应收账龄分析、催款函 PDF 下载与金蝶/用友凭证导出
// ============================================================================

export async function getArAging(signal?: AbortSignal): Promise<ApiCallResult<ArAgingResponse>> {
  if (API_MODE !== 'remote') {
    return { data: normalizeArAging(mockArAgingItems), source: 'mock', ok: true };
  }
  const res = await remoteJsonRequest<unknown>(FINANCE_WORKSPACE_ENDPOINTS.arAging, {
    method: 'GET',
    signal,
  });
  return { data: normalizeArAging(res.data), source: 'remote', ok: true };
}

function triggerLocalBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadDunningPdf(item: ArAgingItem): Promise<void> {
  const safeNo = (item.contractNo || item.contractId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `对账催款函_${safeNo}.pdf`;

  if (API_MODE === 'remote') {
    await downloadBlob(FINANCE_WORKSPACE_ENDPOINTS.dunningPdf(item.contractId), filename);
    return;
  }

  // Mock 模式下生成标准可读催款对账文档（打印级排版 HTML 或文本 PDF 载荷）
  const lines = [
    '对账与催款通知函',
    `生成日期：${getTodayStr()}`,
    `致：${item.customerName}`,
    `合同编号：${item.contractNo}（${item.contractTitle}）`,
    `合同总额：RMB ${item.totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
    `累计已收：RMB ${item.receivedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
    `当前应收余额：RMB ${item.unpaidAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
    `约定到期日：${item.dueDate}（${item.overdueDays > 0 ? `已逾期 ${item.overdueDays} 天` : '尚未到期'}）`,
    `我司对接人：${item.salesOwner}`,
    '请贵司财务部门核对上述账款并于 5 个工作日内安排对公汇款。',
  ];
  // 极简合法 PDF 1.4 骨架（ASCII 摘要 + 兼容查看）
  const asciiSummary = `Dunning Notice | Contract: ${item.contractNo} | Unpaid: CNY ${item.unpaidAmount.toFixed(2)} | Due: ${item.dueDate} | OverdueDays: ${item.overdueDays}`;
  const pdfContent = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${asciiSummary.length + 72} >> stream`,
    'BT /F1 12 Tf 48 760 Td (' + asciiSummary.replace(/[()\\]/g, '') + ') Tj ET',
    'endstream endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    'xref',
    '0 6',
    '0000000000 65535 f ',
    'trailer << /Size 6 /Root 1 0 R >>',
    'startxref',
    '0',
    '%%EOF',
    `% ${lines.join(' | ')}`,
  ].join('\n');
  triggerLocalBlobDownload(new Blob([pdfContent], { type: 'application/pdf' }), filename);
}

export async function exportErpVouchers(
  month: string,
  template: 'kingdee' | 'yonyou'
): Promise<void> {
  const vendorLabel = template === 'kingdee' ? '金蝶标准凭证' : '用友标准凭证';
  const filename = `${vendorLabel}_${month}.csv`;

  if (API_MODE === 'remote') {
    const qs = buildQuery({ month, template });
    await downloadBlob(`${FINANCE_WORKSPACE_ENDPOINTS.exportErpVouchers}${qs}`, filename);
    return;
  }

  const headers =
    template === 'kingdee'
      ? ['日期', '凭证字', '凭证号', '摘要', '科目代码', '科目名称', '核算项目', '借方金额', '贷方金额', '制单人']
      : ['制单日期', '凭证类别', '凭证编号', '摘要', '科目编码', '科目名称', '客商辅助核算', '借方本币', '贷方本币', '制单员'];

  const rows: string[][] = [];
  let seq = 1;
  for (const r of mockBankPool) {
    if (!r.tradeDate.startsWith(month) && mockBankPool.length > 0) {
      // 保留当月或当前水单池演示数据
    }
    const vNo = String(seq).padStart(4, '0');
    const summary = `收${r.payerName}货款（${r.bankFlowNo}）`;
    rows.push([
      r.tradeDate,
      '收',
      vNo,
      summary,
      '1002.01',
      `银行存款-${r.bankAccountName}`,
      '',
      r.totalAmount.toFixed(2),
      '0.00',
      '财务部',
    ]);
    rows.push([
      r.tradeDate,
      '收',
      vNo,
      summary,
      '1122',
      '应收账款',
      r.payerName,
      '0.00',
      r.totalAmount.toFixed(2),
      '财务部',
    ]);
    seq += 1;
  }

  const csvText =
    '\uFEFF' +
    [headers, ...rows]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');

  triggerLocalBlobDownload(new Blob([csvText], { type: 'text/csv;charset=utf-8;' }), filename);
}

// ============================================================================
// 4. 回款净毛利提成核算与同步工资条
// ============================================================================

export async function listCommissions(
  month: string,
  signal?: AbortSignal
): Promise<ApiCallResult<CommissionStatementItem[]>> {
  if (API_MODE !== 'remote') {
    const matched = mockCommissions.filter((c) => c.periodMonth === month);
    return {
      data: matched.length > 0 ? matched : mockCommissions.map((c) => ({ ...c, periodMonth: month })),
      source: 'mock',
      ok: true,
    };
  }

  const qs = buildQuery({ month });
  const res = await remoteJsonRequest<CommissionStatementItem[] | { items?: CommissionStatementItem[] }>(
    `${FINANCE_WORKSPACE_ENDPOINTS.commissions}${qs}`,
    { method: 'GET', signal }
  );
  const list = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.items)
    ? res.data.items
    : [];
  return { data: list.map(normalizeCommissionItem), source: 'remote', ok: true };
}

export async function generateCommissions(
  month: string
): Promise<ApiCallResult<CommissionStatementItem[]>> {
  if (API_MODE !== 'remote') {
    const existing = mockCommissions.filter((c) => c.periodMonth === month);
    if (existing.length > 0) {
      return { data: existing, source: 'mock', ok: true };
    }
    const cloned = mockCommissions.slice(0, 3).map((c, idx) => ({
      ...c,
      id: `comm-${month.replace('-', '')}-${idx + 1}`,
      periodMonth: month,
      status: 'draft' as const,
      lockedBy: undefined,
      lockedAt: undefined,
    }));
    mockCommissions = [...cloned, ...mockCommissions];
    return { data: cloned, source: 'mock', ok: true };
  }

  const res = await remoteJsonRequest<CommissionStatementItem[] | { items?: CommissionStatementItem[] }>(
    FINANCE_WORKSPACE_ENDPOINTS.generateCommissions,
    { method: 'POST', body: JSON.stringify({ month }) }
  );
  const list = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.items)
    ? res.data.items
    : [];
  return { data: list.map(normalizeCommissionItem), source: 'remote', ok: true };
}

export async function syncCommissionToPayroll(
  id: string,
  operatorName = '当前财务'
): Promise<ApiCallResult<CommissionStatementItem>> {
  if (API_MODE !== 'remote') {
    const target = mockCommissions.find((c) => c.id === id);
    if (!target) throw new Error('未找到对应提成单');
    const updated: CommissionStatementItem = {
      ...target,
      status: 'synced',
      lockedBy: operatorName,
      lockedAt: getNowMinuteStr(),
    };
    mockCommissions = mockCommissions.map((c) => (c.id === id ? updated : c));
    return { data: updated, source: 'mock', ok: true };
  }

  const res = await remoteJsonRequest<CommissionStatementItem>(
    FINANCE_WORKSPACE_ENDPOINTS.syncPayroll(id),
    { method: 'POST' }
  );
  return { data: normalizeCommissionItem(res.data), source: 'remote', ok: true };
}

// ============================================================================
// 5. 日常协同减负：外勤日报转报销 & 15 秒外勤速记
// ============================================================================

export async function listReimbursableDailyReports(
  month: string,
  fallbackReports: DailyReportRow[] = INITIAL_DAILY_REPORTS,
  signal?: AbortSignal
): Promise<ApiCallResult<ReimbursableDailyReportItem[]>> {
  if (API_MODE !== 'remote') {
    const pool = fallbackReports.filter(
      (r) =>
        r.date.startsWith(month) &&
        (r.workMode === '现场上门' || r.workMode === '驻场实施') &&
        !mockClaimedReportIds.has(r.id)
    );
    const items: ReimbursableDailyReportItem[] = pool.map((r) => {
      const matchedProject = INITIAL_PROJECTS.find(
        (p) => p.customerName.includes(r.customerShort) || r.customerShort.includes(p.customerName.slice(0, 4))
      );
      return {
        id: r.id,
        code: r.code,
        date: r.date,
        customerShort: r.customerShort,
        workType: r.workType,
        workMode: r.workMode,
        plan: r.plan,
        result: r.result,
        projectId: matchedProject?.id,
        projectName: matchedProject?.name,
        suggestedCategory: r.workMode === '驻场实施' ? '差旅住宿费' : '市内交通费',
        suggestedAmount: r.workMode === '驻场实施' ? 260 : 85,
      };
    });
    return { data: items, source: 'mock', ok: true };
  }

  const qs = buildQuery({ month });
  const res = await remoteJsonRequest<ReimbursableDailyReportItem[] | { items?: ReimbursableDailyReportItem[] }>(
    `${FINANCE_WORKSPACE_ENDPOINTS.reimbursableDailyReports}${qs}`,
    { method: 'GET', signal }
  );
  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.items)
    ? res.data.items
    : [];
  const items: ReimbursableDailyReportItem[] = rawList.map((r) => ({
    id: String(r.id),
    code: String(r.code || r.id),
    date: String(r.date || '').slice(0, 10),
    customerId: r.customerId,
    customerShort: String(r.customerShort || '客户拜访'),
    workType: String(r.workType || '客户拜访'),
    workMode: String(r.workMode || '现场上门'),
    plan: String(r.plan || ''),
    result: String(r.result || ''),
    projectId: r.projectId,
    projectName: r.projectName,
    suggestedCategory: r.suggestedCategory || (r.workMode === '驻场实施' ? '差旅住宿费' : '市内交通费'),
    suggestedAmount: toMoney(r.suggestedAmount ?? 80),
  }));
  return { data: items, source: 'remote', ok: true };
}

export async function createExpenseFromDailyReports(
  payload: CreateExpenseFromReportsInput
): Promise<ApiCallResult<CreateExpenseFromReportsResult>> {
  const totalAmount = toMoney(payload.items.reduce((acc, it) => acc + Number(it.amount || 0), 0));

  if (API_MODE !== 'remote') {
    payload.reportIds.forEach((id) => mockClaimedReportIds.add(id));
    return {
      data: {
        id: `exp-dr-${Date.now()}`,
        docNo: `FYBX-${getTodayStr().replace(/-/g, '').slice(0, 6)}-${String(Math.floor(Math.random() * 899 + 100))}`,
        totalAmount,
        reportCount: payload.reportIds.length,
        status: '审批中',
      },
      source: 'mock',
      ok: true,
    };
  }

  const res = await remoteJsonRequest<CreateExpenseFromReportsResult>(
    FINANCE_WORKSPACE_ENDPOINTS.expensesFromDailyReports,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return {
    data: {
      id: String(res.data?.id || ''),
      docNo: String(res.data?.docNo || ''),
      totalAmount: toMoney(res.data?.totalAmount ?? totalAmount),
      reportCount: Number(res.data?.reportCount ?? payload.reportIds.length),
      status: String(res.data?.status || '审批中'),
    },
    source: 'remote',
    ok: true,
  };
}

function extractFieldMemoLocally(
  rawText: string,
  knownCustomers: Array<{ id: string; name: string; shortName?: string }> = INITIAL_CUSTOMERS,
  knownProjects: Array<{ id: string; name: string; customerName: string; stage: string }> = INITIAL_PROJECTS
): FieldMemoDraft {
  const text = rawText.trim();
  const today = getTodayStr();
  const nextWeekDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return getTodayStr(d);
  })();

  const matchedCustomer = knownCustomers.find(
    (c) =>
      (c.shortName && text.includes(c.shortName)) ||
      text.includes(c.name) ||
      text.includes(c.name.replace(/深圳|深圳市|有限公司|股份|集团|技术|科技/g, '').slice(0, 4))
  );

  const fallbackCustMatch = text.match(/(?:去|拜访了?|见了|跟进|在)([\u4e00-\u9fa5A-Za-z0-9]{2,14}?)(?:公司|集团|科技|医疗|电子|制造|数据|信息|的|张|李|王|陈|刘|梁|唐|赵)/);
  const customerShort =
    matchedCustomer?.shortName ||
    matchedCustomer?.name.slice(0, 8) ||
    fallbackCustMatch?.[1] ||
    '重点客户';
  const customerName = matchedCustomer?.name || customerShort;

  const contactMatch = text.match(/([\u4e00-\u9fa5]{1,2}(?:总|经理|主任|总监|处长|科长|老师|工))/);
  const contactName = contactMatch?.[1] || '信息中心负责人';

  const workMode: DailyReportRow['workMode'] = /电话|致电|通话/.test(text)
    ? '电话沟通'
    : /线上|腾讯会议|视频|远程/.test(text)
    ? '远程会议'
    : /驻场|部署|割接|上架/.test(text)
    ? '驻场实施'
    : '现场上门';

  const workType: DailyReportRow['workType'] = /报价|谈判|合同|商务|砍价|回款|签约/.test(text)
    ? '商务谈判'
    : /方案|测试|POC|架构|交流|演示/.test(text)
    ? '方案交流'
    : /部署|实施|交付|验收|上架/.test(text)
    ? '项目交付'
    : '客户拜访';

  const nextMatch = text.match(/(?:下一步|接下来|下周|明天|后续|计划|约定)[^。！!；;]{3,60}/);
  const nextStep = nextMatch?.[0] || '整理会议纪要并在3个工作日内提交正式方案与报价单';

  const matchedProject =
    knownProjects.find(
      (p) =>
        (matchedCustomer && p.customerName === matchedCustomer.name) ||
        text.includes(p.name.slice(0, 5))
    ) || undefined;

  const stageHint = /签约|合同|盖章/.test(text)
    ? '合同签约'
    : /报价|商务|预算|采购/.test(text)
    ? '方案评估'
    : /测试|POC|演示/.test(text)
    ? '项目测试'
    : matchedProject?.stage || '机会推进';

  const riskNote = /竞品|友商|预算紧|压价|延期|审批慢/.test(text)
    ? '存在商务或竞品压力，需同步售前与主管重点支撑'
    : '';

  return {
    dailyReportDraft: {
      date: today,
      customerShort,
      customerId: matchedCustomer?.id,
      workType,
      workMode,
      plan: `${workMode}对接${customerShort}（${contactName}），推进${workType}`,
      result: text.length > 120 ? `${text.slice(0, 120)}…` : text,
      status: /待确认|下周|跟进|还没|尚未/.test(text) ? '存在未闭环' : '已闭环',
    },
    customerFollowDraft: {
      customerName,
      customerId: matchedCustomer?.id,
      contactName,
      followType: workMode,
      content: text,
      nextFollowDate: nextWeekDate,
    },
    projectPatch: {
      projectId: matchedProject?.id,
      projectName: matchedProject?.name || `${customerShort}安全与网络建设项目`,
      stageHint,
      progressNote: `已与${contactName}完成沟通：${text.slice(0, 72)}`,
      nextStep,
      riskNote,
    },
  };
}

export async function extractFieldMemo(
  rawText: string,
  context?: {
    customers?: Array<{ id: string; name: string; shortName?: string }>;
    projects?: Array<{ id: string; name: string; customerName: string; stage: string }>;
  }
): Promise<ApiCallResult<FieldMemoDraft>> {
  const localDraft = extractFieldMemoLocally(rawText, context?.customers, context?.projects);

  if (API_MODE !== 'remote' || !navigator.onLine) {
    return { data: localDraft, source: 'mock', ok: true };
  }

  try {
    const res = await remoteJsonRequest<Partial<FieldMemoDraft>>(
      FINANCE_WORKSPACE_ENDPOINTS.fieldMemoExtract,
      {
        method: 'POST',
        body: JSON.stringify({ rawText: rawText.trim() }),
      }
    );
    const d = res.data || {};
    return {
      data: {
        dailyReportDraft: { ...localDraft.dailyReportDraft, ...(d.dailyReportDraft || {}) },
        customerFollowDraft: { ...localDraft.customerFollowDraft, ...(d.customerFollowDraft || {}) },
        projectPatch: { ...localDraft.projectPatch, ...(d.projectPatch || {}) },
      },
      source: 'remote',
      ok: true,
    };
  } catch (err) {
    return {
      data: localDraft,
      source: 'fallback',
      ok: false,
      fallbackReason: err instanceof Error ? err.message : '已启用本地纪要整理',
    };
  }
}

export async function commitFieldMemo(
  payload: CommitFieldMemoInput
): Promise<ApiCallResult<CommitFieldMemoResult>> {
  if (API_MODE !== 'remote') {
    const today = payload.dailyReportDraft.date || getTodayStr();
    const day = Number(today.slice(8, 10)) || new Date().getDate();
    return {
      data: {
        dailyReportId: `dr-memo-${Date.now()}`,
        customerFollowId: `cf-memo-${Date.now()}`,
        projectId: payload.projectPatch.projectId,
        dailyReport: {
          id: `dr-memo-${Date.now()}`,
          code: `RB-${today.replace(/-/g, '')}-${String(Math.floor(Math.random() * 89 + 10))}`,
          day,
          date: today,
          owner: '',
          dept: '',
          workType: payload.dailyReportDraft.workType,
          workMode: payload.dailyReportDraft.workMode,
          customerShort: payload.dailyReportDraft.customerShort,
          plan: payload.dailyReportDraft.plan,
          result: payload.dailyReportDraft.result,
          status: payload.dailyReportDraft.status,
          reviewed: false,
          readByOwner: false,
        },
      },
      source: 'mock',
      ok: true,
    };
  }

  const res = await remoteJsonRequest<CommitFieldMemoResult>(
    FINANCE_WORKSPACE_ENDPOINTS.fieldMemoCommit,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return { data: res.data, source: 'remote', ok: true };
}

// ============================================================================
// 6. 零依赖粘贴工商/营业执照文本解析
// ============================================================================

const INDUSTRY_KEYWORDS: Array<{ industry: string; pattern: RegExp }> = [
  { industry: '医疗健康', pattern: /医疗|医药|生物|医院|器械|健康|制药/ },
  { industry: '新能源与汽车', pattern: /新能源|汽车|电池|光伏|储能|充电|动力/ },
  { industry: '金融证券', pattern: /银行|证券|基金|保险|金融|信托|期货/ },
  { industry: '能源电力', pattern: /电力|能源|电网|石油|化工|燃气|矿业/ },
  { industry: '现代物流', pattern: /物流|供应链|航运|港口|快递|仓储|货运/ },
  { industry: '信息服务', pattern: /软件|互联网|数据|信息|网络|通信|云|电子政务|科技/ },
  { industry: '政企事业', pattern: /政府|政务|委员会|医院|大学|学院|研究院|事业单位|国资/ },
  { industry: '先进制造', pattern: /制造|工业|精密|装备|电子|半导体|芯片|机械|自动化|材料/ },
];

export function parseLicenseTextLocal(rawText: string): ParsedLicenseInfo {
  const cleaned = rawText.replace(/\r/g, '\n').trim();
  const compact = cleaned.replace(/[ \t]+/g, ' ');

  // 1. 统一社会信用代码（18位标准编码）
  const creditMatch = compact.toUpperCase().match(/\b([0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10})\b/);
  const creditCode = creditMatch?.[1] || '';

  // 2. 企业全称
  let name = '';
  const nameLabelMatch = cleaned.match(
    /(?:企业名称|公司名称|名称|单位名称|抬头)[：:\s]+([^\n,，;；]{4,48})/
  );
  if (nameLabelMatch?.[1]) {
    name = nameLabelMatch[1].trim();
  } else {
    const companyRegexMatch = compact.match(
      /([\u4e00-\u9fa5（）()]{2,36}(?:股份有限公司|有限责任公司|集团有限公司|有限公司|研究院|医院))/
    );
    if (companyRegexMatch?.[1]) {
      name = companyRegexMatch[1].trim();
    }
  }
  name = name.replace(/^(名称|企业名称|公司名称)[：:\s]*/, '').trim();

  // 3. 法定代表人
  const legalMatch = cleaned.match(
    /(?:法定代表人|法人代表|法人|负责人)[：:\s]+([\u4e00-\u9fa5·]{2,10})/
  );
  const legalRep = legalMatch?.[1]?.trim() || '';

  // 4. 注册地址 / 住所
  const addrMatch = cleaned.match(
    /(?:住所|注册地址|经营场所|企业地址|办公地址|地址)[：:\s]+([^\n]{6,120})/
  );
  const address = addrMatch?.[1]?.trim().replace(/[。；;]$/, '') || '';

  // 5. 注册资本与成立日期
  const capMatch = cleaned.match(/(?:注册资本)[：:\s]+([^\n,，;；]{2,28})/);
  const registeredCapital = capMatch?.[1]?.trim() || '';
  const estMatch = cleaned.match(/(?:成立日期)[：:\s]+(\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?)/);
  const establishedDate = estMatch?.[1]
    ? estMatch[1].replace(/[年月]/g, '-').replace(/日$/, '')
    : '';

  // 6. 行业推断
  let industry1 = '';
  const industryLabelMatch = cleaned.match(/(?:所属行业|行业)[：:\s]+([^\n,，;；]{2,24})/);
  const industrySource = `${industryLabelMatch?.[1] || ''} ${name} ${cleaned.slice(0, 300)}`;
  for (const rule of INDUSTRY_KEYWORDS) {
    if (rule.pattern.test(industrySource)) {
      industry1 = rule.industry;
      break;
    }
  }
  if (!industry1 && name) industry1 = '先进制造';

  // 7. 规模推断
  let scale = '';
  const staffMatch = cleaned.match(/(?:参保人数|人员规模|员工人数)[：:\s]*(\d{1,6})/);
  if (staffMatch?.[1]) {
    const n = Number(staffMatch[1]);
    scale =
      n >= 10000
        ? '10000人以上'
        : n >= 5000
        ? '5000人以上'
        : n >= 2000
        ? '2000-5000人'
        : n >= 500
        ? '500-2000人'
        : '500人以下';
  } else if (registeredCapital) {
    const wanMatch = registeredCapital.match(/([\d.]+)\s*万/);
    const yiMatch = registeredCapital.match(/([\d.]+)\s*亿/);
    const wan = yiMatch ? Number(yiMatch[1]) * 10000 : wanMatch ? Number(wanMatch[1]) : 0;
    if (wan >= 10000) scale = '2000-5000人';
    else if (wan >= 2000) scale = '500-2000人';
    else if (wan > 0) scale = '500人以下';
  }

  // 8. 简称推断
  const shortName = name
    ? name
        .replace(/^(?:中国|广东省|深圳市|北京市|上海市|广州市|苏州市|杭州市|南京市|武汉市|成都市|重庆市|深圳|北京|上海|广州)/, '')
        .replace(/(?:股份有限公司|有限责任公司|集团有限公司|有限公司|技术|科技|信息|电子|工业|生物|精密).*$/, '')
        .slice(0, 6) || name.slice(0, 6)
    : '';

  return {
    name,
    shortName,
    creditCode,
    address,
    industry1,
    scale,
    legalRep,
    registeredCapital,
    establishedDate,
  };
}

export async function parseLicenseText(
  text: string
): Promise<ApiCallResult<ParsedLicenseInfo>> {
  const local = parseLicenseTextLocal(text);

  if (API_MODE !== 'remote') {
    return { data: local, source: 'mock', ok: true };
  }

  try {
    const res = await remoteJsonRequest<Partial<ParsedLicenseInfo>>(
      FINANCE_WORKSPACE_ENDPOINTS.parseLicenseText,
      {
        method: 'POST',
        body: JSON.stringify({ text: text.trim() }),
      }
    );
    const d = res.data || {};
    return {
      data: {
        name: d.name || local.name,
        shortName: d.shortName || local.shortName,
        creditCode: d.creditCode || local.creditCode,
        address: d.address || local.address,
        industry1: d.industry1 || local.industry1,
        scale: d.scale || local.scale,
        legalRep: d.legalRep || local.legalRep,
        registeredCapital: d.registeredCapital || local.registeredCapital,
        establishedDate: d.establishedDate || local.establishedDate,
      },
      source: 'remote',
      ok: true,
    };
  } catch {
    return { data: local, source: 'fallback', ok: true };
  }
}

/** 远程增强日报提交（支持附带 customerId / projectId，不越界修改 dailyReport.api.ts） */
export async function submitEnhancedDailyReport(payload: {
  date: string;
  workType: DailyReportRow['workType'];
  workMode: DailyReportRow['workMode'];
  customerId?: string;
  projectId?: string;
  customerShort: string;
  plan: string;
  result: string;
  status: DailyReportRow['status'];
}): Promise<DailyReportRow> {
  const token = getAuthToken();
  const res = await fetch(`${API_BASE_URL}/synergy/daily-reports`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  const parsed = await res.json();
  if (!res.ok || parsed?.code !== 0 || !parsed?.data?.id) {
    throw new Error(parsed?.message || '日报提交失败');
  }
  return parsed.data as DailyReportRow;
}

/** 远程增强工作计划提交（支持附带 collaboratorIds，不越界修改 dailyReport.api.ts） */
export async function submitEnhancedWorkPlan(payload: {
  title: string;
  owner: string;
  dept: string;
  progress: number;
  targetMonth: string;
  collaboratorIds?: string[];
}) {
  const res = await remoteJsonRequest<{
    id: string;
    docNo?: string;
    title: string;
    owner: string;
    dept: string;
    progress: number;
    status?: '已完成' | '跟进中';
    createdAt?: string;
    targetMonth?: string;
  }>('/synergy/work-plans', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export const financeWorkspaceApi = {
  listBankReceipts,
  createBankReceipts,
  allocateBankReceipt,
  listAllocatableContracts,
  parseEinvoiceFile,
  listInvoiceLedger,
  appendLocalInvoiceLedger,
  getArAging,
  downloadDunningPdf,
  exportErpVouchers,
  listCommissions,
  generateCommissions,
  syncCommissionToPayroll,
  listReimbursableDailyReports,
  createExpenseFromDailyReports,
  extractFieldMemo,
  commitFieldMemo,
  parseLicenseText,
  parseLicenseTextLocal,
};
