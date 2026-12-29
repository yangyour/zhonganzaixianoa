import { normalizeVendorName } from '@/components/common/VendorLogo';
import { API_MODE, request } from '@/services/http';
import { getTodayStr } from '@/utils/date';

/* ============================================================================
 * N06 · 20 家原厂阶梯返点抵扣池与总代授信水位 API（mock | remote 双模）
 * 严格对齐 docs/nextgen-ai-upgrade-contract.md §3.6
 * ========================================================================== */

export const VENDOR_REBATE_ENDPOINTS = {
  overview: '/operation/vendor-rebates/overview',
  policies: '/operation/vendor-rebates/policies',
  vouchers: '/operation/vendor-rebates/vouchers',
  applyPurchaseRebate: (purchaseOrderId: string) =>
    `/commerce/purchase-orders/${encodeURIComponent(purchaseOrderId)}/apply-rebate`,
  creditWaterline: '/commerce/suppliers/credit-waterline',
} as const;

export interface RebateTierRule {
  thresholdYuan: number;
  rebatePct: number;
}

export interface VendorRebateOverviewItem {
  vendorCode: string;
  brand: string;
  periodLabel?: string;
  signedAmount: number;
  currentTierPct: number;
  strategicBonusPct?: number;
  estimatedRebateAmount: number;
  nextTierThreshold: number;
  nextTierPct: number;
  nextTierGapAmount: number;
  nextTierExtraGain: number;
  availableVoucherBalance: number;
  masked: boolean;
  progressPct?: number;
  tiers?: RebateTierRule[];
}

export interface SaveVendorRebatePolicyPayload {
  vendorCode: string;
  brand?: string;
  periodLabel: string;
  tiers: RebateTierRule[];
  strategicBonusPct?: number;
}

export interface VendorRebateVoucher {
  id: string;
  vendorCode: string;
  vendorName: string;
  voucherNo: string;
  periodLabel: string;
  grantedAmount: number;
  usedAmount: number;
  remainingAmount: number;
  expireDate: string;
  status: 'available' | 'exhausted' | 'expired';
  remark: string;
  createdBy?: string;
  createdAt?: string;
}

export interface CreateRebateVoucherPayload {
  vendorCode: string;
  vendorName: string;
  voucherNo: string;
  periodLabel: string;
  grantedAmount: number;
  expireDate: string;
  remark?: string;
}

export interface ApplyPurchaseRebatePayload {
  voucherId: string;
  deductAmount: number;
  idempotencyKey: string;
}

export interface ApplyPurchaseRebateResult {
  deductionId?: string;
  voucherId: string;
  purchaseOrderId: string;
  deductAmount: number;
  voucherRemainingAmount: number;
  orderPaidAmount?: number;
}

export interface SupplierCreditWaterline {
  masked?: boolean;
  supplierId: string;
  supplierName: string;
  creditLimit: number;
  interestFreeDays: number;
  occupiedUnpaidAmount: number;
  availableCredit: number;
  utilizationPct: number;
  expiringIn7DaysAmount: number;
}

export const VENDOR_CODE_MAP: Record<string, string> = {
  深信服: 'SANGFOR',
  华为: 'HUAWEI',
  'IP-guard': 'IPGUARD',
  长亭: 'CHAITIN',
  天融信: 'TOPSEC',
  安恒: 'ANHENG',
  华三: 'H3C',
  阿里云: 'ALIYUN',
  腾讯云: 'TENCENTCLOUD',
  山石网科: 'HILLSTONE',
  青藤云: 'QINGTENG',
  思科: 'CISCO',
  科士达: 'KSTAR',
  闪捷: 'SECSMART',
  昂楷: 'ANKKI',
  吉大正元: 'JIT',
  派拉: 'PARAVIEW',
  大疆: 'DJI',
  瀚特云: 'HANTEYUN',
  文亭: 'WENTING',
};

export function resolveVendorCode(brand: string): string {
  const canonical = normalizeVendorName(brand) || brand.trim();
  return VENDOR_CODE_MAP[canonical] || canonical.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'VENDOR';
}

export function isRebateSprintBrand(item: VendorRebateOverviewItem): boolean {
  if (item.nextTierGapAmount <= 0 || item.nextTierThreshold <= 0) return false;
  return item.nextTierGapAmount / item.nextTierThreshold <= 0.2;
}

export function getRebateProgressPct(item: VendorRebateOverviewItem): number {
  if (typeof item.progressPct === 'number' && Number.isFinite(item.progressPct)) {
    return Math.max(0, Math.min(100, Math.round(item.progressPct)));
  }
  if (item.nextTierThreshold <= 0) return item.currentTierPct > 0 ? 100 : 0;
  const pct = Math.round((item.signedAmount / item.nextTierThreshold) * 100);
  return Math.max(0, Math.min(100, pct));
}

export function formatWanAmount(yuan: number, digits = 1): string {
  if (!Number.isFinite(yuan)) return '0';
  const wan = yuan / 10000;
  return wan.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/* ============================================================================
 * Mock 持久化存储与确定性阶梯计算引擎
 * ========================================================================== */

const STORAGE_POLICIES_KEY = 'zhonganoa_n06_rebate_policies_v1';
const STORAGE_VOUCHERS_KEY = 'zhonganoa_n06_rebate_vouchers_v1';
const STORAGE_DEDUCTIONS_KEY = 'zhonganoa_n06_rebate_deductions_v1';

interface MockPolicyRecord {
  vendorCode: string;
  brand: string;
  periodLabel: string;
  signedAmount: number;
  strategicBonusPct: number;
  tiers: RebateTierRule[];
}

const DEFAULT_MOCK_POLICIES: MockPolicyRecord[] = [
  {
    vendorCode: 'SANGFOR',
    brand: '深信服',
    periodLabel: '2026-Annual',
    signedAmount: 7_620_000,
    strategicBonusPct: 1.5,
    tiers: [
      { thresholdYuan: 5_000_000, rebatePct: 5 },
      { thresholdYuan: 8_000_000, rebatePct: 8 },
      { thresholdYuan: 12_000_000, rebatePct: 10 },
    ],
  },
  {
    vendorCode: 'HUAWEI',
    brand: '华为',
    periodLabel: '2026-Annual',
    signedAmount: 4_350_000,
    strategicBonusPct: 1,
    tiers: [
      { thresholdYuan: 3_000_000, rebatePct: 4 },
      { thresholdYuan: 5_000_000, rebatePct: 7 },
      { thresholdYuan: 9_000_000, rebatePct: 9.5 },
    ],
  },
  {
    vendorCode: 'IPGUARD',
    brand: 'IP-guard',
    periodLabel: '2026-Annual',
    signedAmount: 1_720_000,
    strategicBonusPct: 1,
    tiers: [
      { thresholdYuan: 1_000_000, rebatePct: 6 },
      { thresholdYuan: 2_000_000, rebatePct: 9 },
    ],
  },
  {
    vendorCode: 'CHAITIN',
    brand: '长亭',
    periodLabel: '2026-Annual',
    signedAmount: 1_260_000,
    strategicBonusPct: 0.5,
    tiers: [
      { thresholdYuan: 800_000, rebatePct: 5 },
      { thresholdYuan: 1_500_000, rebatePct: 8 },
    ],
  },
  {
    vendorCode: 'TOPSEC',
    brand: '天融信',
    periodLabel: '2026-Annual',
    signedAmount: 1_680_000,
    strategicBonusPct: 0,
    tiers: [
      { thresholdYuan: 1_500_000, rebatePct: 4.5 },
      { thresholdYuan: 3_000_000, rebatePct: 7 },
    ],
  },
  {
    vendorCode: 'ANHENG',
    brand: '安恒',
    periodLabel: '2026-Annual',
    signedAmount: 1_120_000,
    strategicBonusPct: 0.5,
    tiers: [
      { thresholdYuan: 1_000_000, rebatePct: 5 },
      { thresholdYuan: 2_000_000, rebatePct: 7.5 },
    ],
  },
  {
    vendorCode: 'H3C',
    brand: '华三',
    periodLabel: '2026-Annual',
    signedAmount: 2_180_000,
    strategicBonusPct: 0,
    tiers: [
      { thresholdYuan: 2_000_000, rebatePct: 4 },
      { thresholdYuan: 4_000_000, rebatePct: 6.5 },
    ],
  },
  {
    vendorCode: 'ALIYUN',
    brand: '阿里云',
    periodLabel: '2026-Annual',
    signedAmount: 1_450_000,
    strategicBonusPct: 1,
    tiers: [
      { thresholdYuan: 1_000_000, rebatePct: 5 },
      { thresholdYuan: 2_500_000, rebatePct: 8 },
    ],
  },
  {
    vendorCode: 'TENCENTCLOUD',
    brand: '腾讯云',
    periodLabel: '2026-Annual',
    signedAmount: 1_360_000,
    strategicBonusPct: 0.5,
    tiers: [
      { thresholdYuan: 1_000_000, rebatePct: 4.5 },
      { thresholdYuan: 2_000_000, rebatePct: 7 },
    ],
  },
  {
    vendorCode: 'HILLSTONE',
    brand: '山石网科',
    periodLabel: '2026-Annual',
    signedAmount: 680_000,
    strategicBonusPct: 0,
    tiers: [
      { thresholdYuan: 800_000, rebatePct: 5 },
      { thresholdYuan: 1_600_000, rebatePct: 7.5 },
    ],
  },
  {
    vendorCode: 'QINGTENG',
    brand: '青藤云',
    periodLabel: '2026-Annual',
    signedAmount: 920_000,
    strategicBonusPct: 0.5,
    tiers: [
      { thresholdYuan: 800_000, rebatePct: 5 },
      { thresholdYuan: 1_200_000, rebatePct: 8 },
    ],
  },
  {
    vendorCode: 'CISCO',
    brand: '思科',
    periodLabel: '2026-Annual',
    signedAmount: 1_150_000,
    strategicBonusPct: 0,
    tiers: [
      { thresholdYuan: 1_000_000, rebatePct: 4 },
      { thresholdYuan: 2_000_000, rebatePct: 6.5 },
    ],
  },
];

const DEFAULT_MOCK_VOUCHERS: VendorRebateVoucher[] = [
  {
    id: 'rv-2026-sf-01',
    vendorCode: 'SANGFOR',
    vendorName: '深信服',
    voucherNo: 'SF-REB-2026Q3-018',
    periodLabel: '2026-Q3',
    grantedAmount: 280_000,
    usedAmount: 95_000,
    remainingAmount: 185_000,
    expireDate: '2027-03-31',
    status: 'available',
    remark: '深信服 2026 Q3 黄金代理业绩达标返点确认单',
    createdBy: '财务商务组',
    createdAt: '2026-10-18',
  },
  {
    id: 'rv-2026-hw-01',
    vendorCode: 'HUAWEI',
    vendorName: '华为',
    voucherNo: 'HW-REB-2026Q3-009',
    periodLabel: '2026-Q3',
    grantedAmount: 160_000,
    usedAmount: 40_000,
    remainingAmount: 120_000,
    expireDate: '2027-04-30',
    status: 'available',
    remark: '华为数通安全产品线季度激励返点券',
    createdBy: '财务商务组',
    createdAt: '2026-10-22',
  },
  {
    id: 'rv-2026-ipg-01',
    vendorCode: 'IPGUARD',
    vendorName: 'IP-guard',
    voucherNo: 'IPG-REB-2026Q3-004',
    periodLabel: '2026-Q3',
    grantedAmount: 78_000,
    usedAmount: 0,
    remainingAmount: 78_000,
    expireDate: '2027-02-28',
    status: 'available',
    remark: 'IP-guard 终端安全季度渠道返点',
    createdBy: '财务商务组',
    createdAt: '2026-11-05',
  },
  {
    id: 'rv-2026-tx-01',
    vendorCode: 'TENCENTCLOUD',
    vendorName: '腾讯云',
    voucherNo: 'TX-REB-2026Q3-007',
    periodLabel: '2026-Q3',
    grantedAmount: 85_000,
    usedAmount: 20_000,
    remainingAmount: 65_000,
    expireDate: '2027-03-31',
    status: 'available',
    remark: '腾讯云安全订阅年度渠道返点抵扣单',
    createdBy: '财务商务组',
    createdAt: '2026-11-12',
  },
  {
    id: 'rv-2026-ah-01',
    vendorCode: 'ANHENG',
    vendorName: '安恒',
    voucherNo: 'AH-REB-2026Q3-005',
    periodLabel: '2026-Q3',
    grantedAmount: 48_000,
    usedAmount: 0,
    remainingAmount: 48_000,
    expireDate: '2027-05-31',
    status: 'available',
    remark: '安恒明御安全审计季度激励返点券',
    createdBy: '财务商务组',
    createdAt: '2026-11-18',
  },
  {
    id: 'rv-2026-ct-01',
    vendorCode: 'CHAITIN',
    vendorName: '长亭',
    voucherNo: 'CT-REB-2026Q2-012',
    periodLabel: '2026-Q2',
    grantedAmount: 52_000,
    usedAmount: 52_000,
    remainingAmount: 0,
    expireDate: '2026-12-31',
    status: 'exhausted',
    remark: '雷池 WAF 季度返点（已抵扣完毕）',
    createdBy: '财务商务组',
    createdAt: '2026-07-15',
  },
];

const DEFAULT_MOCK_CREDIT_WATERLINE: SupplierCreditWaterline[] = [
  {
    supplierId: 'sup-dc-01',
    supplierName: '神州数码（中国）有限公司',
    creditLimit: 8_000_000,
    interestFreeDays: 45,
    occupiedUnpaidAmount: 6_640_000,
    availableCredit: 1_360_000,
    utilizationPct: 83,
    expiringIn7DaysAmount: 920_000,
  },
  {
    supplierId: 'sup-vst-02',
    supplierName: '伟仕佳杰（北京）信息技术有限公司',
    creditLimit: 6_000_000,
    interestFreeDays: 30,
    occupiedUnpaidAmount: 4_380_000,
    availableCredit: 1_620_000,
    utilizationPct: 73,
    expiringIn7DaysAmount: 480_000,
  },
  {
    supplierId: 'sup-synnex-03',
    supplierName: '联强国际贸易（中国）有限公司',
    creditLimit: 4_500_000,
    interestFreeDays: 30,
    occupiedUnpaidAmount: 2_150_000,
    availableCredit: 2_350_000,
    utilizationPct: 48,
    expiringIn7DaysAmount: 0,
  },
  {
    supplierId: 'sup-ingram-04',
    supplierName: '英迈（中国）投资有限公司',
    creditLimit: 3_000_000,
    interestFreeDays: 45,
    occupiedUnpaidAmount: 1_180_000,
    availableCredit: 1_820_000,
    utilizationPct: 39,
    expiringIn7DaysAmount: 0,
  },
];

function readLocalPolicies(): MockPolicyRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_POLICIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return (parsed as MockPolicyRecord[]).map((p) =>
          p.vendorCode === 'TENCENT' ? { ...p, vendorCode: 'TENCENTCLOUD' } : p
        );
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MOCK_POLICIES.map((p) => ({ ...p, tiers: p.tiers.map((t) => ({ ...t })) }));
}

function writeLocalPolicies(list: MockPolicyRecord[]): void {
  try {
    localStorage.setItem(STORAGE_POLICIES_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

function normalizeVoucher(v: Partial<VendorRebateVoucher>): VendorRebateVoucher {
  const granted = Number(v.grantedAmount || 0);
  const used = Number(v.usedAmount || 0);
  const remaining =
    typeof v.remainingAmount === 'number' && Number.isFinite(v.remainingAmount)
      ? Math.max(0, v.remainingAmount)
      : Math.max(0, Number((granted - used).toFixed(2)));
  const today = getTodayStr();
  const expired = Boolean(v.expireDate && v.expireDate < today && remaining > 0);
  const status: VendorRebateVoucher['status'] =
    v.status === 'expired' || expired
      ? 'expired'
      : remaining <= 0 || v.status === 'exhausted'
      ? 'exhausted'
      : 'available';
  const brand = normalizeVendorName(v.vendorName || '') || v.vendorName || '深信服';
  return {
    id: v.id || `rv-${Date.now()}`,
    vendorCode: v.vendorCode || resolveVendorCode(brand),
    vendorName: brand,
    voucherNo: v.voucherNo || '-',
    periodLabel: v.periodLabel || '2026-Annual',
    grantedAmount: granted,
    usedAmount: used,
    remainingAmount: remaining,
    expireDate: v.expireDate || '',
    status,
    remark: v.remark || '',
    createdBy: v.createdBy || '',
    createdAt: v.createdAt || '',
  };
}

function readLocalVouchers(): VendorRebateVoucher[] {
  try {
    const raw = localStorage.getItem(STORAGE_VOUCHERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((item) => normalizeVoucher(item));
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MOCK_VOUCHERS.map((v) => ({ ...v }));
}

function writeLocalVouchers(list: VendorRebateVoucher[]): void {
  try {
    localStorage.setItem(STORAGE_VOUCHERS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

function computeOverviewItem(
  policy: MockPolicyRecord,
  vouchers: VendorRebateVoucher[],
  masked: boolean
): VendorRebateOverviewItem {
  const sortedTiers = [...policy.tiers]
    .filter((t) => t.thresholdYuan > 0 && t.rebatePct >= 0)
    .sort((a, b) => a.thresholdYuan - b.thresholdYuan);

  let currentTierPct = 0;
  let nextTier: RebateTierRule | null = null;
  for (const tier of sortedTiers) {
    if (policy.signedAmount >= tier.thresholdYuan) {
      currentTierPct = tier.rebatePct;
    } else if (!nextTier) {
      nextTier = tier;
    }
  }

  const bonus = Number(policy.strategicBonusPct || 0);
  const effectivePct = currentTierPct > 0 ? currentTierPct + bonus : 0;
  const estimatedRebateAmount = Number(((policy.signedAmount * effectivePct) / 100).toFixed(2));
  const nextTierThreshold = nextTier ? nextTier.thresholdYuan : 0;
  const nextTierPct = nextTier ? nextTier.rebatePct : currentTierPct;
  const nextTierGapAmount = nextTier ? Math.max(0, nextTier.thresholdYuan - policy.signedAmount) : 0;
  const nextTierTotal = nextTier
    ? (nextTier.thresholdYuan * (nextTier.rebatePct + bonus)) / 100
    : estimatedRebateAmount;
  const nextTierExtraGain = nextTier ? Math.max(0, Number((nextTierTotal - estimatedRebateAmount).toFixed(2))) : 0;
  const availableVoucherBalance = vouchers
    .filter(
      (v) =>
        v.status === 'available' &&
        (v.vendorCode === policy.vendorCode || normalizeVendorName(v.vendorName) === policy.brand)
    )
    .reduce((sum, v) => sum + v.remainingAmount, 0);

  const progressPct =
    nextTierThreshold > 0
      ? Math.max(0, Math.min(100, Math.round((policy.signedAmount / nextTierThreshold) * 100)))
      : currentTierPct > 0
      ? 100
      : 0;

  if (masked) {
    return {
      vendorCode: policy.vendorCode,
      brand: policy.brand,
      periodLabel: policy.periodLabel,
      signedAmount: 0,
      currentTierPct,
      strategicBonusPct: bonus,
      estimatedRebateAmount: 0,
      nextTierThreshold: 0,
      nextTierPct,
      nextTierGapAmount: 0,
      nextTierExtraGain: 0,
      availableVoucherBalance: 0,
      masked: true,
      progressPct,
      tiers: sortedTiers,
    };
  }

  return {
    vendorCode: policy.vendorCode,
    brand: policy.brand,
    periodLabel: policy.periodLabel,
    signedAmount: policy.signedAmount,
    currentTierPct,
    strategicBonusPct: bonus,
    estimatedRebateAmount,
    nextTierThreshold,
    nextTierPct,
    nextTierGapAmount,
    nextTierExtraGain,
    availableVoucherBalance: Number(availableVoucherBalance.toFixed(2)),
    masked: false,
    progressPct,
    tiers: sortedTiers,
  };
}

/* ============================================================================
 * 对外 API 函数（严格双模 remote | mock）
 * ========================================================================== */

export async function getVendorRebateOverview(
  period = '2026-Annual',
  options: { masked?: boolean; signal?: AbortSignal } = {}
): Promise<VendorRebateOverviewItem[]> {
  if (API_MODE !== 'remote') {
    const policies = readLocalPolicies();
    const vouchers = readLocalVouchers();
    const factor = period.includes('Q') ? 0.32 : 1;
    return policies.map((p) =>
      computeOverviewItem(
        {
          ...p,
          periodLabel: period,
          signedAmount: Math.round(p.signedAmount * factor),
          tiers: p.tiers.map((t) => ({
            thresholdYuan: Math.round(t.thresholdYuan * factor),
            rebatePct: t.rebatePct,
          })),
        },
        vouchers,
        Boolean(options.masked)
      )
    );
  }

  const qs = `?period=${encodeURIComponent(period)}`;
  const res = await request<VendorRebateOverviewItem[]>(
    `${VENDOR_REBATE_ENDPOINTS.overview}${qs}`,
    { method: 'GET', signal: options.signal }
  );
  return (Array.isArray(res.data) ? res.data : []).map((item) => ({
    ...item,
    brand: normalizeVendorName(item.brand) || item.brand,
    signedAmount: Number(item.signedAmount || 0),
    currentTierPct: Number(item.currentTierPct || 0),
    estimatedRebateAmount: Number(item.estimatedRebateAmount || 0),
    nextTierThreshold: Number(item.nextTierThreshold || 0),
    nextTierPct: Number(item.nextTierPct || 0),
    nextTierGapAmount: Number(item.nextTierGapAmount || 0),
    nextTierExtraGain: Number(item.nextTierExtraGain || 0),
    availableVoucherBalance: Number(item.availableVoucherBalance || 0),
    masked: Boolean(item.masked),
  }));
}

export async function saveVendorRebatePolicy(
  payload: SaveVendorRebatePolicyPayload
): Promise<void> {
  if (!payload.vendorCode.trim() || !Array.isArray(payload.tiers) || payload.tiers.length === 0) {
    throw new Error('请填写原厂与至少一条有效返点阶梯');
  }
  const cleanTiers = payload.tiers
    .map((t) => ({
      thresholdYuan: Number(t.thresholdYuan),
      rebatePct: Number(t.rebatePct),
    }))
    .filter((t) => Number.isFinite(t.thresholdYuan) && t.thresholdYuan > 0 && Number.isFinite(t.rebatePct) && t.rebatePct >= 0)
    .sort((a, b) => a.thresholdYuan - b.thresholdYuan);

  if (cleanTiers.length === 0) {
    throw new Error('阶梯门槛需大于 0 且返点比例有效');
  }

  if (API_MODE !== 'remote') {
    const policies = readLocalPolicies();
    const brand = normalizeVendorName(payload.brand || '') || payload.brand || payload.vendorCode;
    const idx = policies.findIndex(
      (p) => p.vendorCode === payload.vendorCode || p.brand === brand
    );
    if (idx >= 0) {
      policies[idx] = {
        ...policies[idx],
        periodLabel: payload.periodLabel || policies[idx].periodLabel,
        tiers: cleanTiers,
        strategicBonusPct: Number(payload.strategicBonusPct || 0),
      };
    } else {
      policies.push({
        vendorCode: payload.vendorCode,
        brand,
        periodLabel: payload.periodLabel || '2026-Annual',
        signedAmount: 0,
        strategicBonusPct: Number(payload.strategicBonusPct || 0),
        tiers: cleanTiers,
      });
    }
    writeLocalPolicies(policies);
    return;
  }

  await request<unknown>(VENDOR_REBATE_ENDPOINTS.policies, {
    method: 'PUT',
    body: JSON.stringify({
      vendorCode: payload.vendorCode,
      periodLabel: payload.periodLabel || '2026-Annual',
      tiers: cleanTiers,
      strategicBonusPct: Number(payload.strategicBonusPct || 0),
    }),
  });
}

export async function listVendorRebateVouchers(
  params: { vendorCode?: string; status?: VendorRebateVoucher['status'] | 'all' } = {},
  signal?: AbortSignal
): Promise<VendorRebateVoucher[]> {
  const filterList = (items: VendorRebateVoucher[]) =>
    items.filter((v) => {
      if (params.vendorCode && v.vendorCode.toLowerCase() !== params.vendorCode.toLowerCase()) return false;
      if (params.status && params.status !== 'all' && v.status !== params.status) return false;
      return true;
    });

  if (API_MODE !== 'remote') {
    return filterList(readLocalVouchers());
  }

  const sp = new URLSearchParams();
  if (params.vendorCode) sp.set('vendorCode', params.vendorCode);
  if (params.status && params.status !== 'all') sp.set('status', params.status);
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  const res = await request<Partial<VendorRebateVoucher>[]>(
    `${VENDOR_REBATE_ENDPOINTS.vouchers}${qs}`,
    { method: 'GET', signal }
  );
  return filterList((Array.isArray(res.data) ? res.data : []).map(normalizeVoucher));
}

export async function createVendorRebateVoucher(
  payload: CreateRebateVoucherPayload
): Promise<VendorRebateVoucher> {
  const voucherNo = payload.voucherNo.trim();
  const grantedAmount = Number(payload.grantedAmount);
  if (!voucherNo || !Number.isFinite(grantedAmount) || grantedAmount <= 0) {
    throw new Error('请填写返点单号与大于 0 的核发金额');
  }
  const brand = normalizeVendorName(payload.vendorName) || payload.vendorName.trim();
  const vendorCode = payload.vendorCode.trim() || resolveVendorCode(brand);

  if (API_MODE !== 'remote') {
    const list = readLocalVouchers();
    if (list.some((v) => v.voucherNo.toLowerCase() === voucherNo.toLowerCase())) {
      throw new Error(`返点单号 ${voucherNo} 已登记，请勿重复录入`);
    }
    const created = normalizeVoucher({
      id: `rv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      vendorCode,
      vendorName: brand,
      voucherNo,
      periodLabel: payload.periodLabel || '2026-Q4',
      grantedAmount,
      usedAmount: 0,
      remainingAmount: grantedAmount,
      expireDate: payload.expireDate || '2027-06-30',
      status: 'available',
      remark: payload.remark?.trim() || '',
      createdBy: '当前用户',
      createdAt: getTodayStr(),
    });
    writeLocalVouchers([created, ...list]);
    return created;
  }

  const res = await request<Partial<VendorRebateVoucher>>(VENDOR_REBATE_ENDPOINTS.vouchers, {
    method: 'POST',
    body: JSON.stringify({
      vendorCode,
      vendorName: brand,
      voucherNo,
      periodLabel: payload.periodLabel || '2026-Q4',
      grantedAmount,
      expireDate: payload.expireDate || '',
      remark: payload.remark?.trim() || '',
    }),
  });
  return normalizeVoucher(res.data);
}

export async function applyPurchaseOrderRebate(
  purchaseOrderId: string,
  payload: ApplyPurchaseRebatePayload
): Promise<ApplyPurchaseRebateResult> {
  const deductAmount = Number(payload.deductAmount);
  if (!purchaseOrderId.trim() || !payload.voucherId.trim() || !Number.isFinite(deductAmount) || deductAmount <= 0) {
    throw new Error('请选择返点券并填写大于 0 的抵扣金额');
  }

  if (API_MODE !== 'remote') {
    const seenRaw = localStorage.getItem(STORAGE_DEDUCTIONS_KEY);
    const seenMap: Record<string, ApplyPurchaseRebateResult> = seenRaw ? JSON.parse(seenRaw) : {};
    if (seenMap[payload.idempotencyKey]) {
      return seenMap[payload.idempotencyKey];
    }
    const list = readLocalVouchers();
    const target = list.find((v) => v.id === payload.voucherId);
    if (!target || target.status !== 'available') {
      throw new Error('该返点券已用完或已过期');
    }
    if (deductAmount > target.remainingAmount + 0.001) {
      throw new Error(`抵扣金额超出可用余额 ¥${target.remainingAmount.toLocaleString('zh-CN')}`);
    }
    const nextUsed = Number((target.usedAmount + deductAmount).toFixed(2));
    const nextRemain = Math.max(0, Number((target.grantedAmount - nextUsed).toFixed(2)));
    const updated = list.map((v) =>
      v.id === target.id
        ? normalizeVoucher({
            ...v,
            usedAmount: nextUsed,
            remainingAmount: nextRemain,
            status: nextRemain <= 0 ? 'exhausted' : 'available',
          })
        : v
    );
    writeLocalVouchers(updated);
    const result: ApplyPurchaseRebateResult = {
      deductionId: `rd-${Date.now()}`,
      voucherId: target.id,
      purchaseOrderId,
      deductAmount,
      voucherRemainingAmount: nextRemain,
    };
    try {
      seenMap[payload.idempotencyKey] = result;
      localStorage.setItem(STORAGE_DEDUCTIONS_KEY, JSON.stringify(seenMap));
    } catch {
      // ignore storage errors
    }
    return result;
  }

  const res = await request<ApplyPurchaseRebateResult>(
    VENDOR_REBATE_ENDPOINTS.applyPurchaseRebate(purchaseOrderId),
    {
      method: 'POST',
      headers: { 'Idempotency-Key': payload.idempotencyKey },
      body: JSON.stringify({
        voucherId: payload.voucherId,
        deductAmount,
        idempotencyKey: payload.idempotencyKey,
      }),
    }
  );
  return res.data;
}

export async function getSupplierCreditWaterline(
  signal?: AbortSignal
): Promise<SupplierCreditWaterline[]> {
  if (API_MODE !== 'remote') {
    return DEFAULT_MOCK_CREDIT_WATERLINE.map((s) => ({ ...s }));
  }

  const res = await request<SupplierCreditWaterline[]>(VENDOR_REBATE_ENDPOINTS.creditWaterline, {
    method: 'GET',
    signal,
  });
  return (Array.isArray(res.data) ? res.data : []).map((s) => ({
    masked: Boolean(s.masked),
    supplierId: s.supplierId,
    supplierName: s.supplierName,
    creditLimit: Number(s.creditLimit || 0),
    interestFreeDays: Number(s.interestFreeDays || 0),
    occupiedUnpaidAmount: Number(s.occupiedUnpaidAmount || 0),
    availableCredit: Number(s.availableCredit || 0),
    utilizationPct: Number(s.utilizationPct || 0),
    expiringIn7DaysAmount: Number(s.expiringIn7DaysAmount || 0),
  }));
}
