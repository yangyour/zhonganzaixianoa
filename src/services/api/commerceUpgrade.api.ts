import { INITIAL_CUSTOMER_ASSETS } from '@/mock/enhancedSeedData';
import {
  COMMERCE_API_ENDPOINTS,
  computeWarrantyEndDate,
  createPurchaseOrder,
  generateIdempotencyKey,
  normalizePurchaseOrderRow,
  parseSnCodes,
  saveContractD08Override,
  type ApiCallResult,
} from '@/services/api/commerce.api';
import {
  DEFAULT_LABOR_COST_RATES,
  DEFAULT_LEGAL_REDLINE_RULE_SET,
  type LaborCostRateItem,
  type LegalRedlineRuleSet,
} from '@/services/api/businessRules.api';
import { API_MODE, downloadBlob, getAuthToken, API_BASE_URL, request } from '@/services/http';
import type { ContractExecRecord, CustomerAssetItem, HubRow } from '@/types/oa';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';

export type FulfillmentMode =
  | 'warehouse'
  | 'direct_ship'
  | 'software_license'
  | 'pure_service';

export type ContractTemplateMode = 'standard' | 'party_a_custom';
export type ClausePreset = 'hardware' | 'software' | 'service';

export type MilestoneTriggerEvent =
  | 'on_sign'
  | 'on_full_outbound'
  | 'on_pmp_initial'
  | 'on_pmp_final'
  | 'on_warranty_end';

export type MilestoneStatus =
  | 'pending_trigger'
  | 'triggered_due'
  | 'overdue'
  | 'settled';

export interface LegalChecklistState {
  liabilityCap: boolean;
  ipOwnership: boolean;
  paymentTerms: boolean;
  disputeJurisdiction: boolean;
}

export interface SalesContractLineItem {
  id: string;
  brand: string;
  productId?: string;
  productLine?: string;
  productName: string;
  model?: string;
  spec?: string;
  unit?: string;
  serviceMode?: string;
  qty: number;
  unitPrice: number;
  costPrice?: number;
  taxRate?: number;
  warrantyMonths?: number;
  purchasedQty: number;
  deliveredQty: number;
}

export interface DirectShipPayload {
  purchaseOrderId?: string;
  vendorDeliveryNo: string;
  snCodes?: string[];
  warrantyYears: number;
  remark?: string;
  idempotencyKey?: string;
  customerName?: string;
  contractCode?: string;
  brand?: string;
  productName?: string;
  operator?: string;
}

export interface DirectShipResult {
  record: ContractExecRecord;
  vendorDeliveryNo: string;
  warrantyYears: number;
  serviceStart: string;
  serviceEnd: string;
  syncedAssets: Omit<CustomerAssetItem, 'id'>[];
}

export interface LicenseDeliverPayload {
  brand: string;
  productName: string;
  licenseKey: string;
  dongleNo?: string;
  seatCount: number;
  serviceStart: string;
  warrantyYears: number;
  remark?: string;
  idempotencyKey?: string;
  customerName?: string;
  contractCode?: string;
  operator?: string;
}

export interface LicenseDeliverResult {
  record: ContractExecRecord;
  licenseKey: string;
  dongleNo?: string;
  seatCount: number;
  serviceStart: string;
  serviceEnd: string;
  syncedAsset: Omit<CustomerAssetItem, 'id'>;
}

export interface ValidateOutboundSnsPayload {
  contractId: string;
  snCodes: string[];
}

export interface ValidateOutboundSnsResult {
  valid: string[];
  duplicatesInBatch: string[];
  alreadyInAssets: string[];
}

export interface SplitPurchaseGroupItemInput {
  salesItemId: string;
  qty: number;
  unitCost: number;
  productName?: string;
  brand?: string;
}

export interface SplitPurchaseGroupInput {
  supplierId: string;
  supplierName?: string;
  expiryDate?: string;
  items: SplitPurchaseGroupItemInput[];
}

export interface SplitPurchasePayload {
  groups: SplitPurchaseGroupInput[];
  idempotencyKey?: string;
  contractCode?: string;
  contractTitle?: string;
  owner?: string;
}

export interface SplitPurchaseResult {
  createdOrders: HubRow[];
  updatedItems: SalesContractLineItem[];
}

export interface CountersignedArchiveResult {
  contractId: string;
  fileKey: string;
  fileName: string;
  uploadedAt: string;
  legalChecklist: LegalChecklistState;
  previewUrl?: string;
}

export interface ContractMilestoneItem {
  id: string;
  contractId: string;
  seqNo: number;
  stageName: string;
  ratioPct: number;
  plannedAmount: number;
  triggerEvent: MilestoneTriggerEvent;
  graceDays: number;
  triggeredAt?: string;
  dueDate?: string;
  verifiedAmount: number;
  status: MilestoneStatus;
  updatedAt?: string;
}

export interface SaveMilestoneItemInput {
  seqNo: number;
  stageName: string;
  ratioPct: number;
  plannedAmount: number;
  triggerEvent: MilestoneTriggerEvent;
  graceDays: number;
}

export interface ContractUpgradeProfile {
  fulfillmentMode: FulfillmentMode;
  contractTemplateMode: ContractTemplateMode;
  clausePreset: ClausePreset;
  legalChecklist: LegalChecklistState;
  countersignedPdfKey?: string;
  countersignedFileName?: string;
  countersignedUploadedAt?: string;
  lineItems?: SalesContractLineItem[];
  directShipRecords?: ContractExecRecord[];
  licenseRecords?: ContractExecRecord[];
  splitOrders?: HubRow[];
}

export const FULFILLMENT_MODE_META: Record<
  FulfillmentMode,
  { label: string; shortLabel: string; badgeTone: string }
> = {
  warehouse: {
    label: '硬件实物仓配',
    shortLabel: '硬件仓配',
    badgeTone: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
  },
  direct_ship: {
    label: '原厂总代直发',
    shortLabel: '原厂直发',
    badgeTone: 'bg-cyan-50 text-[#0E7490] ring-cyan-200',
  },
  software_license: {
    label: '软件授权 / 云订阅',
    shortLabel: '软件授权',
    badgeTone: 'bg-indigo-50 text-[#4338CA] ring-indigo-200',
  },
  pure_service: {
    label: '纯自研技服',
    shortLabel: '纯技服',
    badgeTone: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200',
  },
};

export const MILESTONE_TRIGGER_LABELS: Record<MilestoneTriggerEvent, string> = {
  on_sign: '签约生效',
  on_full_outbound: '全部出库/直发',
  on_pmp_initial: '项目初验',
  on_pmp_final: '项目终验',
  on_warranty_end: '质保到期',
};

export const DEFAULT_LEGAL_CHECKLIST: LegalChecklistState = {
  liabilityCap: false,
  ipOwnership: false,
  paymentTerms: false,
  disputeJurisdiction: false,
};

export const COMMERCE_UPGRADE_ENDPOINTS = {
  directShip: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/direct-ship`,
  licenseDeliver: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/license-deliver`,
  validateSns: '/commerce/outbound/validate-sns',
  splitPurchases: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/split-purchases`,
  customArchive: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/custom-archive`,
  customArchiveDownload: (id: string) =>
    `/commerce/sales-contracts/${encodeURIComponent(id)}/custom-archive/download`,
  milestones: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/milestones`,
  triggerMilestone: (id: string, seq: number) =>
    `/commerce/sales-contracts/${encodeURIComponent(id)}/milestones/${seq}/trigger`,
  redlineReview: (id: string) => `/commerce/sales-contracts/${encodeURIComponent(id)}/redline-review`,
  redlineReviewLatest: (id: string) =>
    `/commerce/sales-contracts/${encodeURIComponent(id)}/redline-reviews/latest`,
  redlineReviewAck: (id: string, reviewId: string) =>
    `/commerce/sales-contracts/${encodeURIComponent(id)}/redline-reviews/${encodeURIComponent(reviewId)}/ack`,
  contractTrueProfitability: (id: string) =>
    `/commerce/sales-contracts/${encodeURIComponent(id)}/true-profitability`,
  projectTrueProfitability: (id: string) =>
    `/sales/projects/${encodeURIComponent(id)}/true-profitability`,
} as const;

const PROFILE_STORAGE_KEY = 'zhonganoa_contract_upgrade_profiles_v1';
const MILESTONE_STORAGE_KEY = 'zhonganoa_contract_milestones_v1';
const RECORDED_SN_STORAGE_KEY = 'zhonganoa_recorded_sns_v1';
const mockPdfBlobs = new Map<string, { blob: Blob; fileName: string }>();

function readJsonMap<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, T>;
  } catch {
    return {};
  }
}

function writeJsonMap<T>(key: string, data: Record<string, T>): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // 忽略受限环境存储异常
  }
}

function readRecordedSns(): Set<string> {
  const set = new Set<string>(
    INITIAL_CUSTOMER_ASSETS.map((a) => a.snCode.trim().toUpperCase()).filter(Boolean)
  );
  try {
    const raw = localStorage.getItem(RECORDED_SN_STORAGE_KEY);
    if (raw) {
      const list = JSON.parse(raw) as string[];
      list.forEach((s) => set.add(s.trim().toUpperCase()));
    }
  } catch {
    // ignore
  }
  return set;
}

export function rememberRecordedSns(sns: string[]): void {
  if (!sns.length) return;
  try {
    const raw = localStorage.getItem(RECORDED_SN_STORAGE_KEY);
    const prev = raw ? (JSON.parse(raw) as string[]) : [];
    const next = Array.from(new Set([...prev, ...sns.map((s) => s.trim().toUpperCase())]));
    localStorage.setItem(RECORDED_SN_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function addDaysToIso(dateStr: string, days: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : getTodayStr();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysFromToday(targetDate?: string): number | null {
  if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return null;
  const [ty, tm, td] = targetDate.split('-').map(Number);
  const [ny, nm, nd] = getTodayStr().split('-').map(Number);
  const tMs = new Date(ty, tm - 1, td).getTime();
  const nMs = new Date(ny, nm - 1, nd).getTime();
  return Math.round((tMs - nMs) / 86400000);
}

/** 按比例精确到分（0.01元）切分金额，确保分期金额之和 100% 等于总额 */
export function splitAmountByRatiosCents(totalAmount: number, ratios: number[]): number[] {
  const safeTotalCents = Math.max(0, Math.round((Number(totalAmount) || 0) * 100));
  if (ratios.length === 0) return [];
  const results: number[] = [];
  let allocated = 0;
  for (let i = 0; i < ratios.length; i += 1) {
    if (i === ratios.length - 1) {
      results.push(Math.max(0, safeTotalCents - allocated) / 100);
    } else {
      const cents = Math.round((safeTotalCents * ratios[i]) / 100);
      allocated += cents;
      results.push(cents / 100);
    }
  }
  return results;
}

export type MilestonePresetKey = 'full_term' | 'split_5_5' | 'split_3_6_1' | 'split_3_4_2_1';

export const MILESTONE_PRESETS: Array<{
  key: MilestonePresetKey;
  label: string;
  stages: Array<{
    stageName: string;
    ratioPct: number;
    triggerEvent: MilestoneTriggerEvent;
    graceDays: number;
  }>;
}> = [
  {
    key: 'full_term',
    label: '全款账期',
    stages: [{ stageName: '全款账期结算', ratioPct: 100, triggerEvent: 'on_full_outbound', graceDays: 30 }],
  },
  {
    key: 'split_5_5',
    label: '5-5 首尾款',
    stages: [
      { stageName: '签约预付款', ratioPct: 50, triggerEvent: 'on_sign', graceDays: 7 },
      { stageName: '终验尾款', ratioPct: 50, triggerEvent: 'on_pmp_final', graceDays: 15 },
    ],
  },
  {
    key: 'split_3_6_1',
    label: '3-6-1 标准三期',
    stages: [
      { stageName: '签约预付款', ratioPct: 30, triggerEvent: 'on_sign', graceDays: 7 },
      { stageName: '到货交付款', ratioPct: 60, triggerEvent: 'on_full_outbound', graceDays: 15 },
      { stageName: '质保尾款', ratioPct: 10, triggerEvent: 'on_warranty_end', graceDays: 30 },
    ],
  },
  {
    key: 'split_3_4_2_1',
    label: '3-4-2-1 集成四期',
    stages: [
      { stageName: '签约预付款', ratioPct: 30, triggerEvent: 'on_sign', graceDays: 7 },
      { stageName: '到货进度款', ratioPct: 40, triggerEvent: 'on_full_outbound', graceDays: 15 },
      { stageName: '终验结算款', ratioPct: 20, triggerEvent: 'on_pmp_final', graceDays: 15 },
      { stageName: '质保尾款', ratioPct: 10, triggerEvent: 'on_warranty_end', graceDays: 30 },
    ],
  },
];

export function buildMilestonePresetItems(
  presetKey: MilestonePresetKey,
  totalAmount: number,
  paymentTermDays?: number
): SaveMilestoneItemInput[] {
  const preset = MILESTONE_PRESETS.find((p) => p.key === presetKey) || MILESTONE_PRESETS[3];
  const amounts = splitAmountByRatiosCents(
    totalAmount,
    preset.stages.map((s) => s.ratioPct)
  );
  return preset.stages.map((s, idx) => ({
    seqNo: idx + 1,
    stageName: s.stageName,
    ratioPct: s.ratioPct,
    plannedAmount: amounts[idx] ?? 0,
    triggerEvent: s.triggerEvent,
    graceDays:
      presetKey === 'full_term' && paymentTermDays && paymentTermDays > 0
        ? paymentTermDays
        : s.graceDays,
  }));
}

export function inferFulfillmentMode(contract: HubRow | null | undefined): FulfillmentMode {
  if (!contract) return 'warehouse';
  const ext = contract as HubRow & { fulfillmentMode?: string; fulfillment_mode?: string };
  const raw = ext.fulfillmentMode || ext.fulfillment_mode;
  if (raw === 'warehouse' || raw === 'direct_ship' || raw === 'software_license' || raw === 'pure_service') {
    return raw;
  }
  const text = `${contract.title || ''} ${contract.extra || ''} ${contract.serviceType || ''}`;
  if (/授权|订阅|License|SaaS|云服务|IP-guard/i.test(text)) return 'software_license';
  if (/直发|原厂直送|总代直发/i.test(text)) return 'direct_ship';
  if (/纯技服|安全运维|渗透测试|重保|驻场服务|年度维保/i.test(text) && !/防火墙|交换机|硬件|设备/.test(text)) {
    return 'pure_service';
  }
  return 'warehouse';
}

export function resolveContractProfile(contract: HubRow | null | undefined): ContractUpgradeProfile {
  const fallbackMode = inferFulfillmentMode(contract);
  const ext = contract as (HubRow & {
    contractTemplateMode?: ContractTemplateMode;
    clausePreset?: ClausePreset;
    countersignedPdfKey?: string;
    legalChecklist?: Partial<LegalChecklistState>;
  }) | null | undefined;
  const saved = API_MODE !== 'remote' && contract?.id ? readJsonMap<Partial<ContractUpgradeProfile>>(PROFILE_STORAGE_KEY)[contract.id] : undefined;
  const defaultMockTemplateMode: ContractTemplateMode =
    API_MODE !== 'remote' && (contract?.id === 'sc6' || contract?.id === 'sc3')
      ? 'party_a_custom'
      : 'standard';
  const defaultMockChecklist: Partial<LegalChecklistState> =
    API_MODE !== 'remote' && contract?.id === 'sc3'
      ? { liabilityCap: true, ipOwnership: true, paymentTerms: true, disputeJurisdiction: true }
      : API_MODE !== 'remote' && contract?.id === 'sc6'
      ? { liabilityCap: false, ipOwnership: true, paymentTerms: false, disputeJurisdiction: true }
      : {};
  return {
    fulfillmentMode: saved?.fulfillmentMode || fallbackMode,
    contractTemplateMode: saved?.contractTemplateMode || ext?.contractTemplateMode || defaultMockTemplateMode,
    clausePreset:
      saved?.clausePreset ||
      ext?.clausePreset ||
      (fallbackMode === 'software_license'
        ? 'software'
        : fallbackMode === 'pure_service'
        ? 'service'
        : 'hardware'),
    legalChecklist: {
      ...DEFAULT_LEGAL_CHECKLIST,
      ...defaultMockChecklist,
      ...(ext?.legalChecklist || {}),
      ...(saved?.legalChecklist || {}),
    },
    countersignedPdfKey: saved?.countersignedPdfKey || ext?.countersignedPdfKey,
    countersignedFileName: saved?.countersignedFileName,
    countersignedUploadedAt: saved?.countersignedUploadedAt,
    lineItems: saved?.lineItems,
    directShipRecords: saved?.directShipRecords || [],
    licenseRecords: saved?.licenseRecords || [],
    splitOrders: saved?.splitOrders || [],
  };
}

export function saveContractProfile(
  contractId: string,
  patch: Partial<ContractUpgradeProfile>
): ContractUpgradeProfile {
  const map = readJsonMap<ContractUpgradeProfile>(PROFILE_STORAGE_KEY);
  const prev = map[contractId] || {
    fulfillmentMode: 'warehouse' as FulfillmentMode,
    contractTemplateMode: 'standard' as ContractTemplateMode,
    clausePreset: 'hardware' as ClausePreset,
    legalChecklist: { ...DEFAULT_LEGAL_CHECKLIST },
  };
  const next: ContractUpgradeProfile = {
    ...prev,
    ...patch,
    legalChecklist: {
      ...prev.legalChecklist,
      ...(patch.legalChecklist || {}),
    },
  };
  map[contractId] = next;
  writeJsonMap(PROFILE_STORAGE_KEY, map);
  return next;
}

/** 构造销售合同明细行（优先用后端明细或本地保存明细，否则按合同主信息推导可拆单明细） */
export function deriveContractLineItems(
  contract: HubRow,
  remoteItems?: Array<Record<string, unknown>>
): SalesContractLineItem[] {
  const profile = resolveContractProfile(contract);
  if (profile.lineItems && profile.lineItems.length > 0) {
    return profile.lineItems;
  }
  if (remoteItems && remoteItems.length > 0) {
    return remoteItems.map((it, idx) => {
      const qty = Math.max(1, Number(it.quantity ?? it.qty) || 1);
      const unitPrice = Math.max(0, Number(it.unitPrice ?? it.unit_price) || 0);
      const costPrice = Number(it.costPrice ?? it.cost_price ?? 0);
      return {
        id: String(it.id || `${contract.id}-item-${idx + 1}`),
        brand: String(it.brand || contract.brand || '深信服'),
        productId: it.productId ? String(it.productId) : undefined,
        productName: String(it.productName ?? it.product_name ?? `${contract.title} 明细 ${idx + 1}`),
        model: it.model ? String(it.model) : undefined,
        spec: it.spec ? String(it.spec) : undefined,
        unit: String(it.unit || '台'),
        qty,
        unitPrice,
        costPrice,
        purchasedQty: Math.max(0, Number(it.purchasedQty ?? it.purchased_qty) || 0),
        deliveredQty: Math.max(0, Number(it.deliveredQty ?? it.delivered_qty) || 0),
      };
    });
  }

  if (API_MODE === 'remote') return [];
  const total = Math.max(10000, Number(contract.amount) || 100000);
  const primaryBrand = contract.brand || '深信服';
  const secondaryBrand = primaryBrand === '华为' ? '深信服' : '华为';
  const mainCost = Math.round(total * 0.45 * 100) / 100;
  const subCost = Math.round(total * 0.24 * 100) / 100;
  return [
    {
      id: `${contract.id}-line-1`,
      brand: primaryBrand,
      productName: `${primaryBrand} 核心安全网关设备`,
      model: primaryBrand === '华为' ? 'USG6635E' : 'AF-1000-FH',
      unit: '台',
      qty: 2,
      unitPrice: Math.round((total * 0.65) / 2),
      costPrice: Math.round((mainCost / 2) * 100) / 100,
      purchasedQty: contract.linkedPurchaseCode ? 1 : 0,
      deliveredQty: 0,
    },
    {
      id: `${contract.id}-line-2`,
      brand: secondaryBrand,
      productName: `${secondaryBrand} 汇聚交换与终端组件`,
      model: secondaryBrand === '华为' ? 'S5735-L48T4X' : 'aTrust-200',
      unit: '套',
      qty: 3,
      unitPrice: Math.round((total * 0.35) / 3),
      costPrice: Math.round((subCost / 3) * 100) / 100,
      purchasedQty: 0,
      deliveredQty: 0,
    },
  ];
}

function normalizeMilestoneItem(raw: Record<string, unknown>, contractId: string, idx: number): ContractMilestoneItem {
  const plannedAmount = Number(raw.plannedAmount ?? raw.planned_amount ?? 0);
  const verifiedAmount = Number(raw.verifiedAmount ?? raw.verified_amount ?? 0);
  const dueDate = raw.dueDate || raw.due_date ? String(raw.dueDate ?? raw.due_date).slice(0, 10) : undefined;
  const triggeredAt =
    raw.triggeredAt || raw.triggered_at ? String(raw.triggeredAt ?? raw.triggered_at).slice(0, 10) : undefined;
  let status = String(raw.status || '') as MilestoneStatus;
  if (!['pending_trigger', 'triggered_due', 'overdue', 'settled'].includes(status)) {
    if (plannedAmount > 0 && verifiedAmount >= plannedAmount - 0.005) {
      status = 'settled';
    } else if (!triggeredAt) {
      status = 'pending_trigger';
    } else {
      const rem = diffDaysFromToday(dueDate);
      status = rem !== null && rem < 0 ? 'overdue' : 'triggered_due';
    }
  }
  return {
    id: String(raw.id || `${contractId}-ms-${idx + 1}`),
    contractId: String(raw.contractId ?? raw.contract_id ?? contractId),
    seqNo: Number(raw.seqNo ?? raw.seq_no ?? idx + 1),
    stageName: String(raw.stageName ?? raw.stage_name ?? `第 ${idx + 1} 期`),
    ratioPct: Number(raw.ratioPct ?? raw.ratio_pct ?? 0),
    plannedAmount,
    triggerEvent: (raw.triggerEvent ?? raw.trigger_event ?? 'on_sign') as MilestoneTriggerEvent,
    graceDays: Number(raw.graceDays ?? raw.grace_days ?? 7),
    triggeredAt,
    dueDate,
    verifiedAmount,
    status,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

function reconcileMockMilestones(
  items: ContractMilestoneItem[],
  receivedAmount = 0
): ContractMilestoneItem[] {
  let remainingCents = Math.max(0, Math.round(receivedAmount * 100));
  return items.map((item) => {
    const plannedCents = Math.max(0, Math.round(item.plannedAmount * 100));
    const verifiedCents = Math.min(plannedCents, remainingCents);
    remainingCents = Math.max(0, remainingCents - verifiedCents);
    const verifiedAmount = verifiedCents / 100;
    let status: MilestoneStatus = 'pending_trigger';
    if (plannedCents > 0 && verifiedCents >= plannedCents) {
      status = 'settled';
    } else if (item.triggeredAt || item.triggerEvent === 'on_sign') {
      const triggeredAt = item.triggeredAt || getTodayStr();
      const dueDate = item.dueDate || addDaysToIso(triggeredAt, item.graceDays);
      const diff = diffDaysFromToday(dueDate);
      status = diff !== null && diff < 0 ? 'overdue' : 'triggered_due';
      return { ...item, triggeredAt, dueDate, verifiedAmount, status };
    }
    return { ...item, verifiedAmount, status };
  });
}

/* ============================================================================
 * 1. 四态履约交付 API（原厂直发 / 软件授权 / 出库 SN 批量校验）
 * ========================================================================== */

export async function directShipContract(
  contractId: string,
  payload: DirectShipPayload
): Promise<ApiCallResult<DirectShipResult>> {
  const key = payload.idempotencyKey || generateIdempotencyKey('dship');
  const today = getTodayStr();
  const warrantyYears = Math.max(1, Math.min(10, Math.round(Number(payload.warrantyYears) || 3)));
  const serviceEnd = computeWarrantyEndDate(today, warrantyYears);
  const snCodes = (payload.snCodes || []).map((s) => s.trim()).filter(Boolean);

  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.directShip(contractId),
      {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({
          purchaseOrderId: payload.purchaseOrderId || undefined,
          vendorDeliveryNo: payload.vendorDeliveryNo.trim(),
          snCodes: snCodes.length ? snCodes : undefined,
          warrantyYears,
          remark: payload.remark?.trim() || undefined,
          idempotencyKey: key,
        }),
      }
    );
    const data = res.data || {};
    const record: ContractExecRecord = (data.record as ContractExecRecord) || {
      id: String(data.id || `ds-${Date.now()}`),
      kind: 'outbound',
      code: String(data.docNo || `ZF-${Date.now().toString().slice(-6)}`),
      date: today,
      snCodes,
      remark: `原厂直发 · 送货单 ${payload.vendorDeliveryNo.trim()} · 维保 ${warrantyYears} 年`,
      operator: payload.operator || '系统操作',
    };
    return {
      data: {
        record,
        vendorDeliveryNo: payload.vendorDeliveryNo.trim(),
        warrantyYears,
        serviceStart: today,
        serviceEnd,
        syncedAssets: (data.syncedAssets as Omit<CustomerAssetItem, 'id'>[]) || [],
      },
      source: 'remote',
    };
  }

  const record: ContractExecRecord = {
    id: `ds-${Date.now()}`,
    kind: 'outbound',
    code: `ZF-${Date.now().toString().slice(-6)}`,
    date: today,
    snCodes: snCodes.length ? snCodes : undefined,
    remark: [
      '原厂总代直发签收',
      `送货单 ${payload.vendorDeliveryNo.trim()}`,
      `维保 ${warrantyYears} 年（至 ${serviceEnd}）`,
      payload.remark?.trim() || '',
    ]
      .filter(Boolean)
      .join(' · '),
    operator: payload.operator || '林婉晴',
  };
  const syncedAssets: Omit<CustomerAssetItem, 'id'>[] = snCodes.map((sn) => ({
    customerName: payload.customerName || '客户单位',
    brand: payload.brand || '华为',
    productName: (payload.productName || payload.contractCode || '原厂直发设备').slice(0, 28),
    spec: `原厂直发 · ${warrantyYears}年质保`,
    snCode: sn,
    gatewayId: `DS-${sn.slice(-6)}`,
    qty: 1,
    serviceStart: today,
    serviceEnd,
    contractCode: payload.contractCode || '',
    status: '在使用',
  }));
  rememberRecordedSns(snCodes);
  const prof = resolveContractProfile({ id: contractId } as HubRow);
  saveContractProfile(contractId, {
    fulfillmentMode: 'direct_ship',
    directShipRecords: [record, ...(prof.directShipRecords || [])],
  });
  return {
    data: {
      record,
      vendorDeliveryNo: payload.vendorDeliveryNo.trim(),
      warrantyYears,
      serviceStart: today,
      serviceEnd,
      syncedAssets,
    },
    source: 'mock',
  };
}

export async function deliverSoftwareLicense(
  contractId: string,
  payload: LicenseDeliverPayload
): Promise<ApiCallResult<LicenseDeliverResult>> {
  const key = payload.idempotencyKey || generateIdempotencyKey('lic');
  const serviceStart = payload.serviceStart || getTodayStr();
  const warrantyYears = Math.max(1, Math.min(10, Math.round(Number(payload.warrantyYears) || 1)));
  const serviceEnd = computeWarrantyEndDate(serviceStart, warrantyYears);
  const seatCount = Math.max(1, Math.round(Number(payload.seatCount) || 1));

  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.licenseDeliver(contractId),
      {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({
          brand: payload.brand.trim(),
          productName: payload.productName.trim(),
          licenseKey: payload.licenseKey.trim(),
          dongleNo: payload.dongleNo?.trim() || undefined,
          seatCount,
          serviceStart,
          warrantyYears,
          remark: payload.remark?.trim() || undefined,
          idempotencyKey: key,
        }),
      }
    );
    const data = res.data || {};
    const record: ContractExecRecord = (data.record as ContractExecRecord) || {
      id: String(data.id || `lic-${Date.now()}`),
      kind: 'outbound',
      code: String(data.docNo || `LIC-${Date.now().toString().slice(-6)}`),
      date: serviceStart,
      snCodes: [payload.licenseKey.trim()],
      remark: `软件授权交付 · ${payload.brand} ${payload.productName} · ${seatCount} 点 · 至 ${serviceEnd}`,
      operator: payload.operator || '系统操作',
    };
    const syncedAsset: Omit<CustomerAssetItem, 'id'> = (data.syncedAsset as Omit<CustomerAssetItem, 'id'>) || {
      customerName: payload.customerName || '客户单位',
      brand: payload.brand.trim(),
      productName: payload.productName.trim(),
      spec: `软件授权 ${seatCount} 点${payload.dongleNo ? ` · 加密狗 ${payload.dongleNo}` : ''}`,
      snCode: payload.licenseKey.trim(),
      gatewayId: payload.dongleNo?.trim() || `LIC-${payload.licenseKey.trim().slice(-6)}`,
      qty: seatCount,
      serviceStart,
      serviceEnd,
      contractCode: payload.contractCode || contractId,
      status: '在使用',
    };
    return {
      data: {
        record,
        licenseKey: payload.licenseKey.trim(),
        dongleNo: payload.dongleNo?.trim(),
        seatCount,
        serviceStart,
        serviceEnd,
        syncedAsset,
      },
      source: 'remote',
    };
  }

  const record: ContractExecRecord = {
    id: `lic-${Date.now()}`,
    kind: 'outbound',
    code: `LIC-${Date.now().toString().slice(-6)}`,
    date: serviceStart,
    snCodes: [payload.licenseKey.trim(), ...(payload.dongleNo?.trim() ? [`DONGLE:${payload.dongleNo.trim()}`] : [])],
    remark: [
      `软件授权交付 · ${payload.brand.trim()} ${payload.productName.trim()}`,
      `${seatCount} 终端点`,
      `有效期 ${serviceStart} ~ ${serviceEnd}`,
      payload.dongleNo?.trim() ? `加密狗 ${payload.dongleNo.trim()}` : '',
      payload.remark?.trim() || '',
    ]
      .filter(Boolean)
      .join(' · '),
    operator: payload.operator || '林婉晴',
  };
  const syncedAsset: Omit<CustomerAssetItem, 'id'> = {
    customerName: payload.customerName || '客户单位',
    brand: payload.brand.trim(),
    productName: payload.productName.trim(),
    spec: `软件授权 ${seatCount} 点${payload.dongleNo?.trim() ? ` · 加密狗 ${payload.dongleNo.trim()}` : ''}`,
    snCode: payload.licenseKey.trim(),
    gatewayId: payload.dongleNo?.trim() || `LIC-${payload.licenseKey.trim().slice(-6)}`,
    qty: seatCount,
    serviceStart,
    serviceEnd,
    contractCode: payload.contractCode || '',
    status: '在使用',
  };
  rememberRecordedSns([payload.licenseKey.trim()]);
  const prof = resolveContractProfile({ id: contractId } as HubRow);
  saveContractProfile(contractId, {
    fulfillmentMode: 'software_license',
    licenseRecords: [record, ...(prof.licenseRecords || [])],
  });
  return {
    data: {
      record,
      licenseKey: payload.licenseKey.trim(),
      dongleNo: payload.dongleNo?.trim(),
      seatCount,
      serviceStart,
      serviceEnd,
      syncedAsset,
    },
    source: 'mock',
  };
}

export async function validateOutboundSns(
  payload: ValidateOutboundSnsPayload,
  signal?: AbortSignal
): Promise<ApiCallResult<ValidateOutboundSnsResult>> {
  const cleaned = payload.snCodes.map((s) => s.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    return {
      data: { valid: [], duplicatesInBatch: [], alreadyInAssets: [] },
      source: API_MODE === 'remote' ? 'remote' : 'mock',
    };
  }

  if (API_MODE === 'remote') {
    const res = await request<ValidateOutboundSnsResult>(COMMERCE_UPGRADE_ENDPOINTS.validateSns, {
      method: 'POST',
      signal,
      body: JSON.stringify({ contractId: payload.contractId, snCodes: cleaned }),
    });
    return {
      data: {
        valid: res.data?.valid || [],
        duplicatesInBatch: res.data?.duplicatesInBatch || [],
        alreadyInAssets: res.data?.alreadyInAssets || [],
      },
      source: 'remote',
    };
  }

  const seen = new Set<string>();
  const duplicatesInBatch: string[] = [];
  const uniqueBatch: string[] = [];
  cleaned.forEach((sn) => {
    const upper = sn.toUpperCase();
    if (seen.has(upper)) {
      if (!duplicatesInBatch.includes(sn)) duplicatesInBatch.push(sn);
    } else {
      seen.add(upper);
      uniqueBatch.push(sn);
    }
  });
  const assetSet = readRecordedSns();
  const alreadyInAssets: string[] = [];
  const valid: string[] = [];
  uniqueBatch.forEach((sn) => {
    if (assetSet.has(sn.toUpperCase())) {
      alreadyInAssets.push(sn);
    } else {
      valid.push(sn);
    }
  });
  return {
    data: { valid, duplicatesInBatch, alreadyInAssets },
    source: 'mock',
  };
}

/* ============================================================================
 * 2. 1 销拆 N 采（按供应商分组拆出背靠背采购审批单）
 * ========================================================================== */

export async function splitContractToPurchases(
  contractId: string,
  payload: SplitPurchasePayload
): Promise<ApiCallResult<SplitPurchaseResult>> {
  const key = payload.idempotencyKey || generateIdempotencyKey('split-po');
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.splitPurchases(contractId),
      {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({
          groups: payload.groups.map((g) => ({
            supplierId: g.supplierId,
            expiryDate: g.expiryDate || undefined,
            items: g.items.map((it) => ({
              salesItemId: it.salesItemId,
              qty: it.qty,
              unitCost: it.unitCost,
            })),
          })),
          idempotencyKey: key,
        }),
      }
    );
    const rawOrders = Array.isArray(res.data?.createdOrders) ? res.data.createdOrders : Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.purchaseOrders)
      ? (res.data.purchaseOrders as unknown[])
      : Array.isArray(res.data?.orders)
      ? (res.data.orders as unknown[])
      : [];
    return {
      data: {
        createdOrders: rawOrders.map((r) => normalizePurchaseOrderRow(r)),
        updatedItems: Array.isArray(res.data?.updatedItems) ? res.data.updatedItems : [],
      },
      source: 'remote',
    };
  }

  const today = getTodayStr();
  const ym = today.slice(0, 7).replace('-', '');
  const prof = resolveContractProfile({ id: contractId } as HubRow);
  const currentItems = prof.lineItems || [];
  const nextItems = currentItems.map((it) => ({ ...it }));
  const createdOrders: HubRow[] = payload.groups.map((g, idx) => {
    const amount = g.items.reduce((sum, it) => sum + Math.round(it.qty * it.unitCost * 100), 0) / 100;
    const brands = Array.from(new Set(g.items.map((i) => i.brand).filter(Boolean))) as string[];
    g.items.forEach((it) => {
      const target = nextItems.find((row) => row.id === it.salesItemId);
      if (target) target.purchasedQty = Math.min(target.qty, target.purchasedQty + it.qty);
    });
    return {
      id: `pc-split-${Date.now()}-${idx + 1}`,
      code: `CGHT-${ym}-${String(Math.floor(Math.random() * 8000 + 1000) + idx)}`,
      title: `${payload.contractTitle || payload.contractCode || '销售合同'} · 拆单采购(${idx + 1})`,
      customer: g.supplierName || g.supplierId,
      brand: brands[0] || '深信服',
      owner: payload.owner || '王海燕',
      amount,
      receivedAmount: 0,
      invoiceAmount: 0,
      status: '待入库',
      progress: 35,
      date: today,
      expiryDate: g.expiryDate || undefined,
      linkedContractCode: payload.contractCode,
      erpSynced: false,
      financeSynced: false,
      extra: `拆单采购 · 共 ${g.items.reduce((s, i) => s + i.qty, 0)} 件`,
    };
  });

  saveContractProfile(contractId, {
    lineItems: nextItems.length ? nextItems : undefined,
    splitOrders: [...createdOrders, ...(prof.splitOrders || [])],
  });
  return {
    data: { createdOrders, updatedItems: nextItems },
    source: 'mock',
  };
}

/* ============================================================================
 * 3. 甲方非标双章定稿 PDF 上传与下载预览
 * ========================================================================== */

function createMinimalMockPdfBlob(contractId: string, fileName: string): Blob {
  const safeTitle = `${contractId} ${fileName}`.replace(/[^\x20-\x7E]/g, '_');
  const content = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n4 0 obj << /Length 84 >> stream\nBT /F1 14 Tf 50 760 Td (Countersigned Contract Archive: ${safeTitle}) Tj ET\nendstream endobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000375 00000 n \ntrailer << /Size 6 /Root 1 0 R >>\nstartxref\n445\n%%EOF`;
  return new Blob([content], { type: 'application/pdf' });
}

export async function uploadCountersignedPdf(
  contractId: string,
  file: File,
  legalChecklist: LegalChecklistState
): Promise<ApiCallResult<CountersignedArchiveResult>> {
  if (!file.size || file.size > 25 * 1024 * 1024) throw new Error('请上传 25 MB 以内的非空 PDF');
  if (!file.name.toLowerCase().endsWith('.pdf')) {
    throw new Error('请上传 PDF 格式的双章定稿合同文件');
  }
  const uploadedAt = getNowMinuteStr();

  if (API_MODE === 'remote') {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('legalChecklist', JSON.stringify(legalChecklist));
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.customArchive(contractId),
      {
        method: 'POST',
        body: fd,
      }
    );
    const data = res.data || {};
    const fileKey = String(data.countersignedPdfKey ?? data.fileKey ?? `custom/${contractId}/${file.name}`);
    return {
      data: {
        contractId,
        fileKey,
        fileName: String(data.fileName || file.name),
        uploadedAt: String(data.uploadedAt || uploadedAt),
        legalChecklist,
      },
      source: 'remote',
    };
  }

  mockPdfBlobs.set(contractId, { blob: file, fileName: file.name });
  const fileKey = `mock/custom-archives/${contractId}/${file.name}`;
  saveContractProfile(contractId, {
    contractTemplateMode: 'party_a_custom',
    legalChecklist,
    countersignedPdfKey: fileKey,
    countersignedFileName: file.name,
    countersignedUploadedAt: uploadedAt,
  });
  return {
    data: {
      contractId,
      fileKey,
      fileName: file.name,
      uploadedAt,
      legalChecklist,
    },
    source: 'mock',
  };
}

export async function downloadCountersignedPdf(
  contractId: string,
  fileName = '甲方非标双章定稿合同.pdf'
): Promise<void> {
  if (API_MODE === 'remote') {
    await downloadBlob(COMMERCE_UPGRADE_ENDPOINTS.customArchiveDownload(contractId), fileName);
    return;
  }
  const saved = mockPdfBlobs.get(contractId);
  const blob = saved?.blob || createMinimalMockPdfBlob(contractId, fileName);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = saved?.fileName || fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function openCountersignedPdfPreview(contractId: string): Promise<string> {
  if (API_MODE === 'remote') {
    const token = getAuthToken();
    const res = await fetch(`${API_BASE_URL}${COMMERCE_UPGRADE_ENDPOINTS.customArchiveDownload(contractId)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`预览加载失败 (${res.status})`);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }
  const saved = mockPdfBlobs.get(contractId);
  const blob = saved?.blob || createMinimalMockPdfBlob(contractId, '双章定稿合同.pdf');
  return URL.createObjectURL(blob);
}

/* ============================================================================
 * 4. 多期收款里程碑（3-4-2-1 精确到分 + 手动触发旁路）
 * ========================================================================== */

export async function getContractMilestones(
  contractId: string,
  options?: { totalAmount?: number; receivedAmount?: number; contractDate?: string; paymentTermDays?: number },
  signal?: AbortSignal
): Promise<ApiCallResult<ContractMilestoneItem[]>> {
  if (API_MODE === 'remote') {
    const res = await request<unknown>(COMMERCE_UPGRADE_ENDPOINTS.milestones(contractId), {
      method: 'GET',
      signal,
    });
    const list = Array.isArray(res.data)
      ? res.data
      : res.data && typeof res.data === 'object' && Array.isArray((res.data as Record<string, unknown>).items)
      ? ((res.data as Record<string, unknown>).items as unknown[])
      : [];
    return {
      data: list.map((it, idx) => normalizeMilestoneItem((it || {}) as Record<string, unknown>, contractId, idx)),
      source: 'remote',
    };
  }

  const map = readJsonMap<ContractMilestoneItem[]>(MILESTONE_STORAGE_KEY);
  let items = map[contractId];
  if (!items || items.length === 0) {
    const presetItems = buildMilestonePresetItems(
      'split_3_4_2_1',
      options?.totalAmount ?? 100000,
      options?.paymentTermDays
    );
    const signDate = options?.contractDate && /^\d{4}-\d{2}-\d{2}$/.test(options.contractDate)
      ? options.contractDate
      : getTodayStr();
    items = presetItems.map((p) => {
      const triggered = p.triggerEvent === 'on_sign';
      const dueDate = triggered ? addDaysToIso(signDate, p.graceDays) : undefined;
      return {
        id: `${contractId}-ms-${p.seqNo}`,
        contractId,
        ...p,
        triggeredAt: triggered ? signDate : undefined,
        dueDate,
        verifiedAmount: 0,
        status: triggered ? 'triggered_due' : 'pending_trigger',
      };
    });
  }
  const reconciled = reconcileMockMilestones(items, options?.receivedAmount ?? 0);
  return { data: reconciled, source: 'mock' };
}

export async function saveContractMilestones(
  contractId: string,
  items: SaveMilestoneItemInput[],
  options?: { receivedAmount?: number; contractDate?: string }
): Promise<ApiCallResult<ContractMilestoneItem[]>> {
  if (API_MODE === 'remote') {
    const res = await request<unknown>(COMMERCE_UPGRADE_ENDPOINTS.milestones(contractId), {
      method: 'PUT',
      body: JSON.stringify({ items }),
    });
    const list = Array.isArray(res.data)
      ? res.data
      : res.data && typeof res.data === 'object' && Array.isArray((res.data as Record<string, unknown>).items)
      ? ((res.data as Record<string, unknown>).items as unknown[])
      : [];
    return {
      data: list.map((it, idx) => normalizeMilestoneItem((it || {}) as Record<string, unknown>, contractId, idx)),
      source: 'remote',
    };
  }

  const map = readJsonMap<ContractMilestoneItem[]>(MILESTONE_STORAGE_KEY);
  const existing = map[contractId] || [];
  const signDate = options?.contractDate && /^\d{4}-\d{2}-\d{2}$/.test(options.contractDate)
    ? options.contractDate
    : getTodayStr();

  const built: ContractMilestoneItem[] = items.map((item, idx) => {
    const prev = existing.find((e) => e.seqNo === item.seqNo);
    const triggeredAt =
      prev?.triggeredAt || (item.triggerEvent === 'on_sign' ? signDate : undefined);
    const dueDate = triggeredAt ? addDaysToIso(triggeredAt, item.graceDays) : undefined;
    return {
      id: prev?.id || `${contractId}-ms-${idx + 1}`,
      contractId,
      seqNo: idx + 1,
      stageName: item.stageName.trim() || `第 ${idx + 1} 期`,
      ratioPct: item.ratioPct,
      plannedAmount: item.plannedAmount,
      triggerEvent: item.triggerEvent,
      graceDays: Math.max(0, Math.round(item.graceDays)),
      triggeredAt,
      dueDate,
      verifiedAmount: 0,
      status: triggeredAt ? 'triggered_due' : 'pending_trigger',
      updatedAt: getNowMinuteStr(),
    };
  });
  const reconciled = reconcileMockMilestones(built, options?.receivedAmount ?? 0);
  map[contractId] = reconciled;
  writeJsonMap(MILESTONE_STORAGE_KEY, map);
  return { data: reconciled, source: 'mock' };
}

export async function manualTriggerMilestone(
  contractId: string,
  seqNo: number,
  options?: { totalAmount?: number; receivedAmount?: number; contractDate?: string }
): Promise<ApiCallResult<ContractMilestoneItem>> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.triggerMilestone(contractId, seqNo),
      { method: 'POST', body: JSON.stringify({}) }
    );
    return {
      data: normalizeMilestoneItem((res.data || {}) as Record<string, unknown>, contractId, seqNo - 1),
      source: 'remote',
    };
  }

  const current = (await getContractMilestones(contractId, options)).data;
  const today = getTodayStr();
  const next = current.map((item) => {
    if (item.seqNo !== seqNo) return item;
    const dueDate = addDaysToIso(today, item.graceDays);
    return {
      ...item,
      triggeredAt: today,
      dueDate,
      status: (item.verifiedAmount >= item.plannedAmount - 0.005 ? 'settled' : 'triggered_due') as MilestoneStatus,
      updatedAt: getNowMinuteStr(),
    };
  });
  const reconciled = reconcileMockMilestones(next, options?.receivedAmount ?? 0);
  const map = readJsonMap<ContractMilestoneItem[]>(MILESTONE_STORAGE_KEY);
  map[contractId] = reconciled;
  writeJsonMap(MILESTONE_STORAGE_KEY, map);
  const updated = reconciled.find((i) => i.seqNo === seqNo) || reconciled[0];
  return { data: updated, source: 'mock' };
}

/* ============================================================================
 * 5. 升级版新建销售/采购合同提交封装（兼容 mock | remote）
 * ========================================================================== */

export interface UpgradedSalesContractPayload {
  title: string;
  customerId: string;
  customerName?: string;
  channelId?: string;
  channelName?: string;
  overallDiscountPct?: number;
  priceApprovalNo?: string;
  isAbnormal?: boolean;
  abnormalType?: string;
  abnormalNote?: string;
  trainingFee?: number;
  fundingInterest?: number;
  serviceStartDate?: string;
  serviceEndDate?: string;
  amount: number;
  brand: string;
  businessType: string;
  paymentTermDays: number;
  fulfillmentMode: FulfillmentMode;
  contractTemplateMode: ContractTemplateMode;
  clausePreset: ClausePreset;
  items: SalesContractLineItem[];
  idempotencyKey: string;
}

export async function submitUpgradedSalesContract(
  payload: UpgradedSalesContractPayload
): Promise<{ id: string; code: string }> {
  if (API_MODE === 'remote') {
    const res = await request<{ id?: string; code?: string; workflowId?: string }>(
      COMMERCE_API_ENDPOINTS.salesContracts,
      {
        method: 'POST',
        headers: { 'Idempotency-Key': payload.idempotencyKey },
        body: JSON.stringify({
          title: payload.title,
          customerId: payload.customerId,
          channelId: payload.channelId,
          channelName: payload.channelName,
          overallDiscountPct: payload.overallDiscountPct,
          priceApprovalNo: payload.priceApprovalNo,
          isAbnormal: payload.isAbnormal,
          abnormalType: payload.abnormalType,
          abnormalNote: payload.abnormalNote,
          trainingFee: payload.trainingFee,
          fundingInterest: payload.fundingInterest,
          serviceStartDate: payload.serviceStartDate,
          serviceEndDate: payload.serviceEndDate,
          amount: payload.amount,
          brand: payload.brand,
          businessType: payload.businessType,
          paymentTermDays: payload.paymentTermDays,
          fulfillmentMode: payload.fulfillmentMode,
          contractTemplateMode: payload.contractTemplateMode,
          clausePreset: payload.clausePreset,
          items: payload.items.map((it) => ({
            brand: it.brand,
            productLine: it.productLine,
            productName: it.productName,
            model: it.model,
            serviceMode: it.serviceMode,
            unit: it.unit || '台',
            quantity: it.qty,
            unitPrice: it.unitPrice,
            costPrice: it.costPrice,
          })),
          idempotencyKey: payload.idempotencyKey,
        }),
      }
    );
    if (!res.data?.id || !res.data.workflowId) throw new Error('未收到审批单号，请刷新核对');
    return { id: res.data.id, code: res.data.code || res.data.id };
  }

  const today = getTodayStr();
  const id = `sc-up-${Date.now()}`;
  const code = `XSHT-${today.slice(0, 7).replace('-', '')}-${String(Math.floor(Math.random() * 8900 + 1000))}`;
  saveContractProfile(id, {
    fulfillmentMode: payload.fulfillmentMode,
    contractTemplateMode: payload.contractTemplateMode,
    clausePreset: payload.clausePreset,
    lineItems: payload.items,
  });
  saveContractD08Override(id, {
    channelId: payload.channelId,
    channelName: payload.channelName,
    overallDiscountPct: payload.overallDiscountPct,
    priceApprovalNo: payload.priceApprovalNo,
    isAbnormal: payload.isAbnormal,
    abnormalType: payload.abnormalType,
    abnormalNote: payload.abnormalNote,
    trainingFee: payload.trainingFee,
    fundingInterest: payload.fundingInterest,
    serviceStartDate: payload.serviceStartDate,
    serviceEndDate: payload.serviceEndDate,
  });
  return { id, code };
}

export interface UpgradedPurchaseOrderPayload {
  title: string;
  supplierId?: string;
  supplierName: string;
  brand: string;
  amount: number;
  linkedContractCode?: string;
  expiryDate?: string;
  idempotencyKey: string;
}

export async function createUpgradedPurchaseOrder(
  payload: UpgradedPurchaseOrderPayload
): Promise<ApiCallResult<HubRow>> {
  return createPurchaseOrder({
    title: payload.title,
    supplierName: payload.supplierName,
    brand: payload.brand,
    amount: payload.amount,
    linkedContractCode: payload.linkedContractCode,
    expiryDate: payload.expiryDate,
    idempotencyKey: payload.idempotencyKey,
  });
}

/* ============================================================================
 * 6. N04 甲方非标合同 AI 法务 8 大红线审阅（兼容 mock | remote）
 * ========================================================================== */

export type RedlineSeverity = 'high' | 'medium' | 'low';

export interface ContractRedlineFinding {
  ruleCode: string;
  ruleName: string;
  severity: RedlineSeverity;
  locator: string;
  matchedExcerpt: string;
  riskExplain: string;
  suggestedClause: string;
}

export interface ContractRedlineReview {
  id: string;
  contractId: string;
  draftFileName: string;
  overallRiskLevel: RedlineSeverity;
  highRiskCount: number;
  mediumRiskCount: number;
  findings: ContractRedlineFinding[];
  autoChecklist: LegalChecklistState;
  humanAckNote: string;
  acknowledgedBy: string;
  acknowledgedAt?: string;
  createdAt?: string;
}

const REDLINE_REVIEW_STORAGE_KEY = 'zhonganoa_contract_redline_reviews_v1';

function readMockLegalRules(): LegalRedlineRuleSet {
  try {
    const raw = localStorage.getItem('zhonganoa_business_rules_v1_set_legal_redlines');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LegalRedlineRuleSet>;
      if (parsed && Array.isArray(parsed.rules) && parsed.rules.length > 0) {
        return {
          ...DEFAULT_LEGAL_REDLINE_RULE_SET,
          ...parsed,
          rules: parsed.rules,
        };
      }
    }
  } catch {
    // ignore storage read error
  }
  return DEFAULT_LEGAL_REDLINE_RULE_SET;
}

function normalizeRedlineReview(
  raw: Record<string, unknown>,
  fallbackContractId: string
): ContractRedlineReview {
  const rawFindings = Array.isArray(raw.findings) ? raw.findings : [];
  const findings: ContractRedlineFinding[] = rawFindings.map((item, idx) => {
    const obj = (item || {}) as Record<string, unknown>;
    const sev = String(obj.severity || 'medium');
    return {
      ruleCode: String(obj.ruleCode || `RULE_${idx + 1}`),
      ruleName: String(obj.ruleName || '风险条款'),
      severity: sev === 'high' || sev === 'low' ? sev : 'medium',
      locator: String(obj.locator || `第 ${idx + 1} 处`),
      matchedExcerpt: String(obj.matchedExcerpt || ''),
      riskExplain: String(obj.riskExplain || ''),
      suggestedClause: String(obj.suggestedClause || ''),
    };
  });
  const highRiskCount = Number.isFinite(Number(raw.highRiskCount))
    ? Number(raw.highRiskCount)
    : findings.filter((f) => f.severity === 'high').length;
  const mediumRiskCount = Number.isFinite(Number(raw.mediumRiskCount))
    ? Number(raw.mediumRiskCount)
    : findings.filter((f) => f.severity === 'medium').length;
  const levelRaw = String(raw.overallRiskLevel || '');
  const overallRiskLevel: RedlineSeverity =
    levelRaw === 'high' || levelRaw === 'medium' || levelRaw === 'low'
      ? levelRaw
      : highRiskCount > 0
      ? 'high'
      : mediumRiskCount > 0
      ? 'medium'
      : 'low';
  const ac = (raw.autoChecklist || {}) as Partial<LegalChecklistState>;

  return {
    id: String(raw.id || `rl-${Date.now()}`),
    contractId: String(raw.contractId || fallbackContractId),
    draftFileName: String(raw.draftFileName || '甲方非标合同初稿.docx'),
    overallRiskLevel,
    highRiskCount,
    mediumRiskCount,
    findings,
    autoChecklist: {
      liabilityCap: Boolean(ac.liabilityCap),
      ipOwnership: Boolean(ac.ipOwnership),
      paymentTerms: Boolean(ac.paymentTerms),
      disputeJurisdiction: Boolean(ac.disputeJurisdiction),
    },
    humanAckNote: String(raw.humanAckNote || ''),
    acknowledgedBy: String(raw.acknowledgedBy || ''),
    acknowledgedAt: raw.acknowledgedAt ? String(raw.acknowledgedAt) : undefined,
    createdAt: raw.createdAt ? String(raw.createdAt) : getNowMinuteStr(),
  };
}

function runLocalRedlineScan(
  contractId: string,
  text: string,
  draftFileName: string
): ContractRedlineReview {
  const ruleSet = readMockLegalRules();
  const sampleFallbackText =
    '第四条 付款方式：甲方在收到业主最终付款后30日内向乙方支付合同尾款，乙方须先开具全额增值税专用发票。' +
    '\n第六条 验收条款：双方签署终验报告后办理结算，具体验收时间由甲方另行通知。' +
    '\n第九条 违约责任：如发生安全事件或工期延误，乙方应赔偿甲方全部损失并承担一切连带责任。' +
    '\n第十二条 争议解决：因本合同引起的争议由甲方所在地人民法院管辖。';
  const sourceText = text.trim().length >= 8 ? text.trim() : sampleFallbackText;
  const paragraphs = sourceText
    .split(/\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const findings: ContractRedlineFinding[] = [];
  const activeRules = ruleSet.rules.filter((r) => r.enabled !== false);

  for (const rule of activeRules) {
    const matchedParaIdx = paragraphs.findIndex((p) =>
      rule.keywords.some((kw) => kw && p.includes(kw))
    );
    if (matchedParaIdx < 0) continue;

    if (
      Array.isArray(rule.mustAlsoContain) &&
      rule.mustAlsoContain.length > 0 &&
      rule.mustAlsoContain.some((safeKw) => safeKw && sourceText.includes(safeKw))
    ) {
      continue;
    }

    const excerpt = paragraphs[matchedParaIdx];
    const clauseMatch = excerpt.match(/第[一二三四五六七八九十百\d]+[条款章]/);
    const locator = clauseMatch ? `${clauseMatch[0]}（第 ${matchedParaIdx + 1} 段）` : `第 ${matchedParaIdx + 1} 段`;
    const riskExplain =
      rule.mustAlsoContain && rule.mustAlsoContain.length > 0
        ? `命中「${rule.name}」敏感表述，且全文未检测到「${rule.mustAlsoContain.join(' / ')}」等兜底保护条款。`
        : `命中「${rule.name}」红线表述，可能带来回款周期失控或履约责任无限放大。`;

    findings.push({
      ruleCode: rule.code,
      ruleName: rule.name,
      severity: rule.severity,
      locator,
      matchedExcerpt: excerpt.length > 160 ? `${excerpt.slice(0, 160)}...` : excerpt,
      riskExplain,
      suggestedClause: rule.suggestion,
    });
  }

  const hitCodes = new Set(findings.map((f) => f.ruleCode));
  const highRiskCount = findings.filter((f) => f.severity === 'high').length;
  const mediumRiskCount = findings.filter((f) => f.severity === 'medium').length;
  const overallRiskLevel: RedlineSeverity =
    highRiskCount > 0 ? 'high' : mediumRiskCount > 0 ? 'medium' : 'low';

  return {
    id: `rl-${Date.now()}`,
    contractId,
    draftFileName,
    overallRiskLevel,
    highRiskCount,
    mediumRiskCount,
    findings,
    autoChecklist: {
      liabilityCap: !hitCodes.has('UNLIMITED_PENALTY') && !hitCodes.has('SECURITY_SLA_UNBOUNDED'),
      ipOwnership: !hitCodes.has('IP_OWNERSHIP_TRAP'),
      paymentTerms:
        !hitCodes.has('BACK_TO_BACK_PAY') &&
        !hitCodes.has('NO_SILENT_ACCEPT') &&
        !hitCodes.has('INVOICE_BEFORE_ACCEPT'),
      disputeJurisdiction: !hitCodes.has('JURISDICTION_CHECK'),
    },
    humanAckNote: '',
    acknowledgedBy: '',
    createdAt: getNowMinuteStr(),
  };
}

export async function reviewContractRedlines(
  contractId: string,
  payload: { file?: File; rawText?: string; fileName?: string }
): Promise<ApiCallResult<ContractRedlineReview>> {
  if (API_MODE === 'remote') {
    if (payload.file) {
      const fd = new FormData();
      fd.append('file', payload.file);
      if (payload.fileName) fd.append('fileName', payload.fileName);
      const res = await request<Record<string, unknown>>(
        COMMERCE_UPGRADE_ENDPOINTS.redlineReview(contractId),
        { method: 'POST', body: fd, timeoutMs: 30000 }
      );
      return {
        data: normalizeRedlineReview((res.data || {}) as Record<string, unknown>, contractId),
        source: 'remote',
      };
    }
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.redlineReview(contractId),
      {
        method: 'POST',
        body: JSON.stringify({
          rawText: payload.rawText || '',
          fileName: payload.fileName || '粘贴合同条款.txt',
        }),
        timeoutMs: 30000,
      }
    );
    return {
      data: normalizeRedlineReview((res.data || {}) as Record<string, unknown>, contractId),
      source: 'remote',
    };
  }

  let extractedText = payload.rawText || '';
  const draftFileName = payload.file?.name || payload.fileName || '甲方非标合同初稿.docx';
  if (payload.file && !extractedText) {
    const lower = payload.file.name.toLowerCase();
    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      try {
        extractedText = await payload.file.text();
      } catch {
        extractedText = '';
      }
    }
  }
  const review = runLocalRedlineScan(contractId, extractedText, draftFileName);
  const map = readJsonMap<ContractRedlineReview>(REDLINE_REVIEW_STORAGE_KEY);
  map[contractId] = review;
  writeJsonMap(REDLINE_REVIEW_STORAGE_KEY, map);
  return { data: review, source: 'mock' };
}

const DEFAULT_MOCK_REDLINE_REVIEWS: Record<string, ContractRedlineReview> = {
  sc6: {
    id: 'rl-seed-sc6',
    contractId: 'sc6',
    draftFileName: '邦彦技术安全审计与WAF防护合同_甲方非标初稿_v2.docx',
    overallRiskLevel: 'high',
    highRiskCount: 2,
    mediumRiskCount: 1,
    findings: [
      {
        ruleCode: 'BACK_TO_BACK_PAY',
        ruleName: '背靠背付款条款风险',
        severity: 'high',
        locator: '第四条（第 1 段）',
        matchedExcerpt: '甲方在收到最终业主全部项目结算款后 30 日内向乙方支付合同 40% 尾款。',
        riskExplain: '命中「背靠背付款」高危红线，可能导致我司回款周期失控，须明确独立结算时限。',
        suggestedClause: '建议修改为：项目通过甲方初验/终验后 15 个工作日内，甲方应独立向乙方支付合同款项，不以第三方付款为前提。',
      },
      {
        ruleCode: 'UNLIMITED_PENALTY',
        ruleName: '无限违约赔偿责任',
        severity: 'high',
        locator: '第九条（第 3 段）',
        matchedExcerpt: '如因系统部署或设备故障引发业务中断，乙方应赔偿甲方全部直接及间接损失并承担一切连带责任。',
        riskExplain: '命中「无限连带赔偿」高危红线，且全文未检测到违约金封顶比例保护条款。',
        suggestedClause: '建议补充封顶条款：乙方累计违约及赔偿总额不超过本合同总金额的 20%，且不含间接利润损失。',
      },
      {
        ruleCode: 'NO_SILENT_ACCEPT',
        ruleName: '缺失默示验收期限',
        severity: 'medium',
        locator: '第六条（第 2 段）',
        matchedExcerpt: '项目交付完成后由甲方另行安排终验并出具验收报告。',
        riskExplain: '未约定甲方逾期未组织验收的自动视同通过期限，存在长期拖延验收风险。',
        suggestedClause: '建议补充：乙方提交验收申请后 15 个工作日内甲方未提出书面异议的，视为验收合格。',
      },
    ],
    autoChecklist: {
      liabilityCap: false,
      ipOwnership: true,
      paymentTerms: false,
      disputeJurisdiction: true,
    },
    humanAckNote: '',
    acknowledgedBy: '',
    createdAt: '2026-12-25 14:20',
  },
  sc3: {
    id: 'rl-seed-sc3',
    contractId: 'sc3',
    draftFileName: '迈瑞医疗安全态势感知平台合同_定稿.docx',
    overallRiskLevel: 'medium',
    highRiskCount: 0,
    mediumRiskCount: 1,
    findings: [
      {
        ruleCode: 'JURISDICTION_CHECK',
        ruleName: '争议管辖法院核对',
        severity: 'medium',
        locator: '第十二条（第 4 段）',
        matchedExcerpt: '因履行本合同产生争议协商不成的，向甲方所在地人民法院提起诉讼。',
        riskExplain: '合同约定甲方所在地管辖，双方同处深圳南山区，实务风险可控。',
        suggestedClause: '可接受深圳市南山区人民法院管辖，已与法务确认。',
      },
    ],
    autoChecklist: {
      liabilityCap: true,
      ipOwnership: true,
      paymentTerms: true,
      disputeJurisdiction: true,
    },
    humanAckNote: '已与迈瑞医疗法务完成终版核对，付款节点与赔偿上限（20%）已落入补充协议。',
    acknowledgedBy: '孙晓梅',
    acknowledgedAt: '2026-12-18 17:15',
    createdAt: '2026-12-18 15:10',
  },
};

export async function getLatestContractRedline(
  contractId: string
): Promise<ApiCallResult<ContractRedlineReview | null>> {
  if (API_MODE === 'remote') {
    try {
      const res = await request<Record<string, unknown> | null>(
        COMMERCE_UPGRADE_ENDPOINTS.redlineReviewLatest(contractId),
        { method: 'GET' }
      );
      if (!res.data || typeof res.data !== 'object' || !('id' in res.data)) {
        return { data: null, source: 'remote' };
      }
      return {
        data: normalizeRedlineReview(res.data, contractId),
        source: 'remote',
      };
    } catch {
      return { data: null, source: 'remote' };
    }
  }
  const map = readJsonMap<ContractRedlineReview>(REDLINE_REVIEW_STORAGE_KEY);
  return { data: map[contractId] || DEFAULT_MOCK_REDLINE_REVIEWS[contractId] || null, source: 'mock' };
}

export async function acknowledgeContractRedline(
  contractId: string,
  reviewId: string,
  payload: { ackNote: string; syncChecklist?: boolean; acknowledgedBy?: string }
): Promise<ApiCallResult<ContractRedlineReview>> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.redlineReviewAck(contractId, reviewId),
      {
        method: 'POST',
        body: JSON.stringify({
          ackNote: payload.ackNote,
          syncChecklist: payload.syncChecklist !== false,
        }),
      }
    );
    return {
      data: normalizeRedlineReview((res.data || {}) as Record<string, unknown>, contractId),
      source: 'remote',
    };
  }

  const map = readJsonMap<ContractRedlineReview>(REDLINE_REVIEW_STORAGE_KEY);
  const current = map[contractId] || DEFAULT_MOCK_REDLINE_REVIEWS[contractId];
  const updated: ContractRedlineReview = {
    ...(current || {
      id: reviewId,
      contractId,
      draftFileName: '甲方非标合同初稿.docx',
      overallRiskLevel: 'low',
      highRiskCount: 0,
      mediumRiskCount: 0,
      findings: [],
      autoChecklist: {
        liabilityCap: true,
        ipOwnership: true,
        paymentTerms: true,
        disputeJurisdiction: true,
      },
      humanAckNote: '',
      acknowledgedBy: '',
    }),
    humanAckNote: payload.ackNote.trim(),
    acknowledgedBy: payload.acknowledgedBy || '当前经办人',
    acknowledgedAt: getNowMinuteStr(),
  };
  map[contractId] = updated;
  writeJsonMap(REDLINE_REVIEW_STORAGE_KEY, map);

  if (payload.syncChecklist !== false) {
    saveContractProfile(contractId, {
      contractTemplateMode: 'party_a_custom',
      legalChecklist: updated.autoChecklist,
    });
  }
  return { data: updated, source: 'mock' };
}

/* ============================================================================
 * 7. N05 零填表工程师人天成本与三层真净利穿透（兼容 mock | remote）
 * ========================================================================== */

export interface LaborCostSummary {
  presalesDays: number;
  deliveryDays: number;
  afterSalesTicketDays: number;
  totalManDays: number;
  budgetManDays: number;
  manDayOverrunWarning: boolean;
  totalLaborCost: number;
}

export interface TrueProfitabilityReport {
  targetId: string;
  revenueExclTax: number;
  purchaseCostExclTax: number;
  grossProfit: number;
  grossMarginPct: number;
  reimbursedExpense: number;
  afterExpenseProfit: number;
  afterExpenseMarginPct: number;
  laborSummary: LaborCostSummary;
  trueOperatingProfit: number;
  trueOperatingMarginPct: number;
  masked: boolean;
}

export interface TrueProfitabilityHints {
  salesAmount?: number;
  purchaseAmount?: number;
  marginRate?: number;
  expenseEstimate?: number;
  masked?: boolean;
}

function readMockLaborRates(): LaborCostRateItem[] {
  try {
    const raw = localStorage.getItem('zhonganoa_business_rules_v1_labor_cost_rates');
    if (raw) {
      const parsed = JSON.parse(raw) as LaborCostRateItem[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage read error
  }
  return DEFAULT_LABOR_COST_RATES;
}

function safeFinite(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeProfitabilityReport(
  raw: Record<string, unknown>,
  targetId: string
): TrueProfitabilityReport {
  const laborRaw = ((raw.laborSummary || {}) as Record<string, unknown>);
  const presalesDays = Math.max(0, safeFinite(laborRaw.presalesDays, 0));
  const deliveryDays = Math.max(0, safeFinite(laborRaw.deliveryDays, 0));
  const afterSalesTicketDays = Math.max(0, safeFinite(laborRaw.afterSalesTicketDays, 0));
  const totalManDays = safeFinite(
    laborRaw.totalManDays,
    Number((presalesDays + deliveryDays + afterSalesTicketDays).toFixed(2))
  );
  const budgetManDays = Math.max(0, safeFinite(laborRaw.budgetManDays, 0));
  return {
    targetId: String(raw.targetId || targetId),
    revenueExclTax: safeFinite(raw.revenueExclTax, 0),
    purchaseCostExclTax: safeFinite(raw.purchaseCostExclTax, 0),
    grossProfit: safeFinite(raw.grossProfit, 0),
    grossMarginPct: safeFinite(raw.grossMarginPct, 0),
    reimbursedExpense: safeFinite(raw.reimbursedExpense, 0),
    afterExpenseProfit: safeFinite(raw.afterExpenseProfit, 0),
    afterExpenseMarginPct: safeFinite(raw.afterExpenseMarginPct, 0),
    laborSummary: {
      presalesDays,
      deliveryDays,
      afterSalesTicketDays,
      totalManDays,
      budgetManDays,
      manDayOverrunWarning:
        typeof laborRaw.manDayOverrunWarning === 'boolean'
          ? laborRaw.manDayOverrunWarning
          : budgetManDays > 0 && totalManDays > budgetManDays,
      totalLaborCost: safeFinite(laborRaw.totalLaborCost, 0),
    },
    trueOperatingProfit: safeFinite(raw.trueOperatingProfit, 0),
    trueOperatingMarginPct: safeFinite(raw.trueOperatingMarginPct, 0),
    masked: Boolean(raw.masked),
  };
}

function buildMockTrueProfitability(
  targetId: string,
  hints?: TrueProfitabilityHints
): TrueProfitabilityReport {
  const seed = Array.from(targetId).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const salesIncl = Math.max(0, safeFinite(hints?.salesAmount, 680000 + (seed % 9) * 85000));
  const revenueExclTax = Number((salesIncl / 1.13).toFixed(2));
  const purchaseIncl =
    hints?.purchaseAmount !== undefined && Number.isFinite(hints.purchaseAmount)
      ? Math.max(0, hints.purchaseAmount)
      : hints?.marginRate !== undefined && Number.isFinite(hints.marginRate)
      ? Math.max(0, salesIncl * (1 - hints.marginRate / 100))
      : salesIncl * (0.66 + (seed % 11) * 0.015);
  const purchaseCostExclTax = Number((purchaseIncl / 1.13).toFixed(2));
  const grossProfit = Number((revenueExclTax - purchaseCostExclTax).toFixed(2));
  const grossMarginPct =
    revenueExclTax > 0 ? Number(((grossProfit / revenueExclTax) * 100).toFixed(2)) : 0;

  const reimbursedExpense = Number(
    safeFinite(hints?.expenseEstimate, Math.round(revenueExclTax * (0.014 + (seed % 5) * 0.004))).toFixed(2)
  );
  const afterExpenseProfit = Number((grossProfit - reimbursedExpense).toFixed(2));
  const afterExpenseMarginPct =
    revenueExclTax > 0 ? Number(((afterExpenseProfit / revenueExclTax) * 100).toFixed(2)) : 0;

  const rates = readMockLaborRates();
  const findRate = (track: string, fallback: number) =>
    rates.find((r) => r.roleTrack.includes(track))?.dailyCostYuan ?? fallback;
  const preRate = findRate('售前', 1500);
  const delRate = findRate('交付', 1100);
  const srvRate = findRate('售后', 800);

  const presalesDays = Number((2 + (seed % 5) * 1.0).toFixed(1));
  const deliveryDays = Number((6 + (seed % 12) * 1.5).toFixed(1));
  const afterSalesTicketDays = Number((1.25 + (seed % 4) * 0.75).toFixed(2));
  const totalManDays = Number((presalesDays + deliveryDays + afterSalesTicketDays).toFixed(2));
  const budgetManDays = Number(
    (salesIncl >= 1_000_000 ? 25 : salesIncl >= 400_000 ? 15 : 8).toFixed(1)
  );
  const totalLaborCost = Number(
    (presalesDays * preRate + deliveryDays * delRate + afterSalesTicketDays * srvRate).toFixed(2)
  );
  const trueOperatingProfit = Number((afterExpenseProfit - totalLaborCost).toFixed(2));
  const trueOperatingMarginPct =
    revenueExclTax > 0 ? Number(((trueOperatingProfit / revenueExclTax) * 100).toFixed(2)) : 0;

  const masked = Boolean(hints?.masked);
  return {
    targetId,
    revenueExclTax: masked ? 0 : revenueExclTax,
    purchaseCostExclTax: masked ? 0 : purchaseCostExclTax,
    grossProfit: masked ? 0 : grossProfit,
    grossMarginPct: masked ? 0 : grossMarginPct,
    reimbursedExpense: masked ? 0 : reimbursedExpense,
    afterExpenseProfit: masked ? 0 : afterExpenseProfit,
    afterExpenseMarginPct: masked ? 0 : afterExpenseMarginPct,
    laborSummary: {
      presalesDays,
      deliveryDays,
      afterSalesTicketDays,
      totalManDays,
      budgetManDays,
      manDayOverrunWarning: budgetManDays > 0 && totalManDays > budgetManDays,
      totalLaborCost: masked ? 0 : totalLaborCost,
    },
    trueOperatingProfit: masked ? 0 : trueOperatingProfit,
    trueOperatingMarginPct: masked ? 0 : trueOperatingMarginPct,
    masked,
  };
}

export async function getContractTrueProfitability(
  contractId: string,
  hints?: TrueProfitabilityHints
): Promise<ApiCallResult<TrueProfitabilityReport>> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.contractTrueProfitability(contractId),
      { method: 'GET' }
    );
    return {
      data: normalizeProfitabilityReport((res.data || {}) as Record<string, unknown>, contractId),
      source: 'remote',
    };
  }
  return {
    data: buildMockTrueProfitability(contractId, hints),
    source: 'mock',
  };
}

export async function getProjectTrueProfitability(
  projectId: string,
  hints?: TrueProfitabilityHints
): Promise<ApiCallResult<TrueProfitabilityReport>> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(
      COMMERCE_UPGRADE_ENDPOINTS.projectTrueProfitability(projectId),
      { method: 'GET' }
    );
    return {
      data: normalizeProfitabilityReport((res.data || {}) as Record<string, unknown>, projectId),
      source: 'remote',
    };
  }
  return {
    data: buildMockTrueProfitability(projectId, hints),
    source: 'mock',
  };
}

export { parseSnCodes };
