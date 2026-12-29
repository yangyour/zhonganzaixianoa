import { BRAND_CONFIG } from '@/config/brand';
import { API_MODE, downloadBlob, request } from '@/services/http';
import type { CustomerRecord } from '@/types/oa';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';

/* ============================================================================
 * 痛点根治升级 F5 · 离职 7 维清算 / 外部客户免登微门户 / Co-terming 续费合并 /
 * 弃续归档 / 年度安全服务价值报告 / 客户健康度与财税开票资料 双模 API（mock | remote）
 * ========================================================================== */

export const PORTAL_RENEW_UPGRADE_ENDPOINTS = {
  handoverPreview: (empId: string) =>
    `/hr/employees/${encodeURIComponent(empId)}/handover-preview`,
  offboardAtomic: (empId: string) =>
    `/hr/employees/${encodeURIComponent(empId)}/offboard-atomic`,
  probationConvert: (empId: string) =>
    `/hr/employees/${encodeURIComponent(empId)}/probation-convert`,
  createPublicToken: '/public-tokens',
  publicPortal: (token: string) => `/public/portal/${encodeURIComponent(token)}`,
  cotermPreview: '/operations/renewals/coterm-preview',
  cotermMerge: '/operations/renewals/coterm-merge',
  markRenewalLost: (id: string) =>
    `/operations/renewals/${encodeURIComponent(id)}/mark-lost`,
  annualServiceReportPdf: (customerId: string) =>
    `/customers/${encodeURIComponent(customerId)}/annual-service-report-pdf`,
  claimPublicSea: (customerId: string) =>
    `/customers/${encodeURIComponent(customerId)}/claim-public-sea`,
} as const;

export interface UpgradeApiResult<T> {
  data: T;
  source: 'remote' | 'mock';
  message?: string;
}

function makeKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 10)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return `${prefix}-${rand}`;
}

/* ============================================================================
 * 1. 离职 7 维资产全量清算 & 远程试用期转正
 * ========================================================================== */

export interface OffboardHandoverPreview {
  customerCount: number;
  projectCount: number;
  unpaidContractCount: number;
  unpaidContractAmount: number;
  renewalCount: number;
  pendingTaskCount: number;
  channelCount: number;
  wecomGroupCount: number;
}

export interface AtomicOffboardPayload {
  successorId: string;
  taskSuccessorId?: string;
  syncScopes: string[];
  reason: string;
}

export interface AtomicOffboardResult {
  employeeId: string;
  successorId: string;
  taskSuccessorId?: string;
  syncScopes: string[];
  transferredAt: string;
  summary: string;
}

export interface ProbationConvertPayload {
  comment: string;
  effectiveDate?: string;
  readinessScore?: number;
}

export interface ProbationConvertResult {
  employeeId: string;
  status: string;
  regularDate: string;
  workflowInstanceId?: string;
}

export async function getOffboardHandoverPreview(
  employeeId: string,
  localFallback?: Partial<OffboardHandoverPreview>,
  signal?: AbortSignal
): Promise<UpgradeApiResult<OffboardHandoverPreview>> {
  const fallbackData: OffboardHandoverPreview = {
    customerCount: localFallback?.customerCount ?? 0,
    projectCount: localFallback?.projectCount ?? 0,
    unpaidContractCount: localFallback?.unpaidContractCount ?? 0,
    unpaidContractAmount: localFallback?.unpaidContractAmount ?? 0,
    renewalCount: localFallback?.renewalCount ?? 0,
    pendingTaskCount: localFallback?.pendingTaskCount ?? 0,
    channelCount: localFallback?.channelCount ?? 0,
    wecomGroupCount: localFallback?.wecomGroupCount ?? 0,
  };

  if (API_MODE !== 'remote') {
    return { data: fallbackData, source: 'mock' };
  }

  const res = await request<Partial<OffboardHandoverPreview>>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.handoverPreview(employeeId),
    { signal }
  );
  const d = res.data || {};
  return {
    source: 'remote',
    data: {
      customerCount: Number(d.customerCount ?? 0),
      projectCount: Number(d.projectCount ?? 0),
      unpaidContractCount: Number(d.unpaidContractCount ?? 0),
      unpaidContractAmount: Number(d.unpaidContractAmount ?? 0),
      renewalCount: Number(d.renewalCount ?? 0),
      pendingTaskCount: Number(d.pendingTaskCount ?? 0),
      channelCount: Number(d.channelCount ?? 0),
      wecomGroupCount: Number(d.wecomGroupCount ?? 0),
    },
  };
}

export async function submitAtomicOffboard(
  employeeId: string,
  payload: AtomicOffboardPayload
): Promise<UpgradeApiResult<AtomicOffboardResult>> {
  if (API_MODE !== 'remote') {
    return {
      source: 'mock',
      data: {
        employeeId,
        successorId: payload.successorId,
        taskSuccessorId: payload.taskSuccessorId || payload.successorId,
        syncScopes: payload.syncScopes,
        transferredAt: getNowMinuteStr(),
        summary: `已完成 ${payload.syncScopes.length} 类在岗资产移交并归档离职留底`,
      },
    };
  }

  const res = await request<Partial<AtomicOffboardResult>>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.offboardAtomic(employeeId),
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return {
    source: 'remote',
    data: {
      employeeId: res.data?.employeeId || employeeId,
      successorId: res.data?.successorId || payload.successorId,
      taskSuccessorId: res.data?.taskSuccessorId || payload.taskSuccessorId,
      syncScopes: res.data?.syncScopes || payload.syncScopes,
      transferredAt: res.data?.transferredAt || getNowMinuteStr(),
      summary: res.data?.summary || '离职资产已完成交接并归档',
    },
  };
}

export async function submitProbationConvert(
  employeeId: string,
  payload: ProbationConvertPayload
): Promise<UpgradeApiResult<ProbationConvertResult>> {
  const effectiveDate = payload.effectiveDate || getTodayStr();
  if (API_MODE !== 'remote') {
    return {
      source: 'mock',
      data: {
        employeeId,
        status: '在职',
        regularDate: effectiveDate,
      },
    };
  }

  const res = await request<Partial<ProbationConvertResult>>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.probationConvert(employeeId),
    {
      method: 'POST',
      body: JSON.stringify({
        comment: payload.comment,
        effectiveDate,
        readinessScore: payload.readinessScore,
      }),
    }
  );
  return {
    source: 'remote',
    data: {
      employeeId: res.data?.employeeId || employeeId,
      status: res.data?.status || '在职',
      regularDate: res.data?.regularDate || effectiveDate,
      workflowInstanceId: res.data?.workflowInstanceId,
    },
  };
}

/* ============================================================================
 * 2. 外部客户扫码短链生成与免登移动协同微门户 (/p/:token)
 * ========================================================================== */

export type PublicPortalScene =
  | 'outbound_sign'
  | 'pmp_accept'
  | 'csat_review'
  | 'asset_repair';

export interface CreatePublicPortalTokenPayload {
  scene: PublicPortalScene | 'pmp_review';
  bizId: string;
  bizNo?: string;
  title?: string;
  customerId?: string;
  customerName?: string;
  contactName?: string;
  contactPhoneTail?: string;
  vendor?: string;
  snCode?: string;
  expiresInHours?: number;
  items?: Array<{
    name: string;
    model?: string;
    snCode?: string;
    qty: number;
    unit?: string;
  }>;
}

export interface CreatePublicPortalTokenResult {
  token: string;
  url: string;
  scene: PublicPortalScene;
  expiresAt: string;
}

export interface PublicPortalRatings {
  responseSpeed: number;
  techSkill: number;
  serviceAttitude: number;
  deliveryQuality: number;
  overallValue: number;
}

export interface PublicPortalReceipt {
  receiptNo: string;
  verifyHash: string;
  scene: PublicPortalScene;
  bizNo: string;
  customerName: string;
  signerName: string;
  signedAt: string;
  signatureDataUrl?: string;
  summary: string;
  ticketNo?: string;
  avgScore?: number;
}

export interface PublicPortalDetail {
  token: string;
  scene: PublicPortalScene;
  bizId: string;
  bizNo: string;
  title: string;
  customerName: string;
  customerId?: string;
  contactName?: string;
  requirePhoneTail: boolean;
  phoneTailHint?: string;
  expectedPhoneTail?: string;
  expiresAt: string;
  usedAt?: string | null;
  status: 'pending' | 'completed' | 'expired';
  vendor?: string;
  snCode?: string;
  projectManager?: string;
  items?: Array<{
    name: string;
    model?: string;
    snCode?: string;
    qty: number;
    unit?: string;
  }>;
  milestones?: Array<{
    label: string;
    completedAt?: string;
    done: boolean;
  }>;
  receipt?: PublicPortalReceipt | null;
}

export interface SubmitPublicPortalPayload {
  phoneTail?: string;
  signerName: string;
  signatureDataUrl?: string;
  remark?: string;
  ratings?: PublicPortalRatings;
  faultType?: string;
  faultDesc?: string;
  urgency?: '一般' | '紧急' | '特急';
  contactPhone?: string;
}

const MOCK_PORTAL_STORAGE_KEY = 'zhonganoa_mock_public_portal_tokens_v1';

function readMockPortalStore(): Record<string, PublicPortalDetail> {
  try {
    const raw = localStorage.getItem(MOCK_PORTAL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PublicPortalDetail>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMockPortalStore(store: Record<string, PublicPortalDetail>) {
  try {
    localStorage.setItem(MOCK_PORTAL_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota error
  }
}

function computeVerifyHash(parts: string[]): string {
  const input = parts.join('|');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  const hex1 = h1.toString(16).padStart(8, '0').toUpperCase();
  const hex2 = h2.toString(16).padStart(8, '0').toUpperCase();
  return `ZA-${hex1}-${hex2}`;
}

function buildDemoPortalDetail(token: string): PublicPortalDetail {
  const lower = token.toLowerCase();
  let scene: PublicPortalScene = 'outbound_sign';
  if (lower.includes('pmp') || lower.includes('accept')) scene = 'pmp_accept';
  else if (lower.includes('csat') || lower.includes('review')) scene = 'csat_review';
  else if (lower.includes('repair') || lower.includes('asset')) scene = 'asset_repair';

  const expiresAt = '2027-01-15 23:59';

  if (scene === 'pmp_accept') {
    return {
      token,
      scene,
      bizId: 'pmp-demo-01',
      bizNo: 'PMP-2026-0816',
      title: '华东新能源集团零信任接入网改造项目终验',
      customerName: '华东新能源科技股份有限公司',
      contactName: '周明远',
      requirePhoneTail: true,
      phoneTailHint: '139****6688',
      expectedPhoneTail: '6688',
      expiresAt,
      status: 'pending',
      vendor: '深信服',
      projectManager: '陈建国',
      milestones: [
        { label: '方案评审与网络拓扑确认', completedAt: '2026-10-12', done: true },
        { label: '核心网关上架与策略割接', completedAt: '2026-11-04', done: true },
        { label: '全量联调测试与试运行 14 天', completedAt: '2026-11-26', done: true },
        { label: '运维手册移交与管理员培训', completedAt: '2026-12-18', done: true },
      ],
    };
  }

  if (scene === 'csat_review') {
    return {
      token,
      scene,
      bizId: 'csat-demo-01',
      bizNo: 'SRV-2026-1208',
      title: '年度安全巡检与重保值守服务评价',
      customerName: '华东新能源科技股份有限公司',
      contactName: '周明远',
      requirePhoneTail: false,
      expiresAt,
      status: 'pending',
      vendor: '华为',
      projectManager: '林致远',
    };
  }

  if (scene === 'asset_repair') {
    return {
      token,
      scene,
      bizId: 'asset-demo-01',
      bizNo: 'AST-HW-99021',
      title: '华为 USG6635E 下一代防火墙（总部核心机房）',
      customerName: '华东新能源科技股份有限公司',
      contactName: '周明远',
      requirePhoneTail: false,
      expiresAt,
      status: 'pending',
      vendor: '华为',
      snCode: '2102353VGB10N9000816',
      items: [
        {
          name: '华为 USG6635E 下一代防火墙',
          model: 'USG6635E-AC',
          snCode: '2102353VGB10N9000816',
          qty: 1,
          unit: '台',
        },
      ],
    };
  }

  return {
    token,
    scene: 'outbound_sign',
    bizId: 'out-demo-01',
    bizNo: 'OUT-2026-1226-03',
    title: '边界安全网关及终端防泄密套件到货签收',
    customerName: '华东新能源科技股份有限公司',
    contactName: '周明远',
    requirePhoneTail: true,
    phoneTailHint: '139****6688',
    expectedPhoneTail: '6688',
    expiresAt,
    status: 'pending',
    vendor: '深信服',
    items: [
      {
        name: '深信服下一代防火墙 AF-1000-FH1500',
        model: 'AF-1000-FH1500',
        snCode: 'SF-AF-26120988A',
        qty: 2,
        unit: '台',
      },
      {
        name: 'IP-guard 终端安全防泄密许可包',
        model: 'IPG-ENT-500',
        snCode: 'IPG-LIC-2026-500U',
        qty: 1,
        unit: '套',
      },
    ],
  };
}

export async function createPublicPortalToken(
  payload: CreatePublicPortalTokenPayload
): Promise<UpgradeApiResult<CreatePublicPortalTokenResult>> {
  const scene = payload.scene === 'pmp_review' ? 'csat_review' : payload.scene;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (API_MODE !== 'remote') {
    const token = `${payload.scene.split('_')[0]}-${Math.random().toString(36).slice(2, 10)}`;
    const hours = payload.expiresInHours ?? 72;
    const expDate = new Date(Date.now() + hours * 3600 * 1000);
    const expiresAt = expDate.toISOString().slice(0, 16).replace('T', ' ');
    const store = readMockPortalStore();
    store[token] = {
      token,
      scene,
      bizId: payload.bizId,
      bizNo: payload.bizNo || payload.bizId.toUpperCase(),
      title: payload.title || '客户在线协同确认单',
      customerName: payload.customerName || '签约客户',
      customerId: payload.customerId,
      contactName: payload.contactName,
      requirePhoneTail: Boolean(payload.contactPhoneTail),
      phoneTailHint: payload.contactPhoneTail ? `*** **** ${payload.contactPhoneTail}` : undefined,
      expectedPhoneTail: payload.contactPhoneTail,
      expiresAt,
      status: 'pending',
      vendor: payload.vendor,
      snCode: payload.snCode,
      items: payload.items,
    };
    writeMockPortalStore(store);
    return {
      source: 'mock',
      data: {
        token,
        url: `${origin}/p/${token}`,
        scene,
        expiresAt,
      },
    };
  }

  const res = await request<Partial<CreatePublicPortalTokenResult>>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.createPublicToken,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  const token = res.data?.token || '';
  return {
    source: 'remote',
    data: {
      token,
      url: token ? `${origin}/p/${token}` : '',
      scene: res.data?.scene || scene,
      expiresAt: res.data?.expiresAt || '',
    },
  };
}

export async function getPublicPortalDetail(
  token: string,
  signal?: AbortSignal
): Promise<UpgradeApiResult<PublicPortalDetail>> {
  if (API_MODE !== 'remote') {
    const store = readMockPortalStore();
    const existing = store[token];
    if (existing) {
      return { source: 'mock', data: existing };
    }
    return { source: 'mock', data: buildDemoPortalDetail(token || 'demo-sign') };
  }

  const res = await request<PublicPortalDetail>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.publicPortal(token),
    { skipAuth: true, signal }
  );
  return { source: 'remote', data: res.data };
}

export async function submitPublicPortalAction(
  token: string,
  payload: SubmitPublicPortalPayload
): Promise<UpgradeApiResult<PublicPortalReceipt>> {
  if (API_MODE !== 'remote') {
    const store = readMockPortalStore();
    const detail = store[token] || buildDemoPortalDetail(token || 'demo-sign');
    if (detail.requirePhoneTail) {
      const cleanTail = (payload.phoneTail || '').trim();
      if (!/^\d{4}$/.test(cleanTail)) {
        throw new Error('请输入 4 位联系人手机尾号');
      }
      if (detail.expectedPhoneTail && cleanTail !== detail.expectedPhoneTail) {
        throw new Error(`手机后 4 位校验未通过（提示：${detail.phoneTailHint || detail.expectedPhoneTail}）`);
      }
    }
    const signedAt = getNowMinuteStr();
    const receiptNo = `RCP-${getTodayStr().replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const avgScore = payload.ratings
      ? Number(
          (
            (payload.ratings.responseSpeed +
              payload.ratings.techSkill +
              payload.ratings.serviceAttitude +
              payload.ratings.deliveryQuality +
              payload.ratings.overallValue) /
            5
          ).toFixed(1)
        )
      : undefined;
    const ticketNo =
      detail.scene === 'asset_repair'
        ? `400-${getTodayStr().replace(/-/g, '').slice(2)}-${Math.floor(100 + Math.random() * 900)}`
        : undefined;

    const summaryMap: Record<PublicPortalScene, string> = {
      outbound_sign: '货物及设备序列号核对无误，已完成电子签收',
      pmp_accept: '项目交付内容与试运行达标，已确认终验闭环',
      csat_review: `已完成五维服务满意度评价，综合评分 ${avgScore ?? 5.0} 分`,
      asset_repair: `已受理设备故障报修（${payload.faultType || '常规报修'}），工单号 ${ticketNo}`,
    };

    const receipt: PublicPortalReceipt = {
      receiptNo,
      verifyHash: computeVerifyHash([
        token,
        detail.bizNo,
        payload.signerName,
        signedAt,
        receiptNo,
      ]),
      scene: detail.scene,
      bizNo: detail.bizNo,
      customerName: detail.customerName,
      signerName: payload.signerName.trim(),
      signedAt,
      signatureDataUrl: payload.signatureDataUrl,
      summary: summaryMap[detail.scene],
      ticketNo,
      avgScore,
    };

    store[token] = {
      ...detail,
      status: 'completed',
      usedAt: signedAt,
      receipt,
    };
    writeMockPortalStore(store);
    return { source: 'mock', data: receipt };
  }

  const res = await request<PublicPortalReceipt>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.publicPortal(token),
    {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify(payload),
    }
  );
  return { source: 'remote', data: res.data };
}

/* ============================================================================
 * 3. 存量续费 Co-terming 拉齐合并 & 弃续原因归档
 * ========================================================================== */

export interface CotermSourceRenewal {
  id: string;
  code: string;
  title: string;
  customerId?: string;
  customerName: string;
  brand: string;
  snCode?: string;
  expiryDate: string;
  amount: number;
}

export interface CotermMergePreviewPayload {
  customerId?: string;
  customerName?: string;
  renewalIds: string[];
  targetAlignDate: string;
}

export interface CotermProratedLine {
  renewalId: string;
  code: string;
  title: string;
  brand: string;
  snCode?: string;
  originalExpiryDate: string;
  targetAlignDate: string;
  annualAmount: number;
  prorateDays: number;
  prorateRatio: number;
  proratedAmount: number;
}

export interface CotermMergePreviewResult {
  customerId?: string;
  customerName: string;
  targetAlignDate: string;
  sourceCount: number;
  lines: CotermProratedLine[];
  annualTotalAmount: number;
  mergedTotalAmount: number;
  avgDays: number;
}

export interface CotermMergeConfirmPayload extends CotermMergePreviewPayload {
  remark?: string;
  idempotencyKey?: string;
}

export interface CotermMergeConfirmResult {
  mergeRecordId: string;
  generatedContractId: string;
  generatedContractCode: string;
  mergedTotalAmount: number;
  targetAlignDate: string;
  sourceRenewalIds: string[];
}

export interface MarkRenewalLostPayload {
  lostReason: string;
  competitor?: string;
  remark?: string;
}

export interface MarkRenewalLostResult {
  id: string;
  status: string;
  lostReason: string;
  archivedAt: string;
}

function parseIsoDayMs(dateStr: string): number {
  const parts = dateStr.trim().split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return Date.now();
  }
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

export function computeLocalCotermPreview(
  targetAlignDate: string,
  sources: CotermSourceRenewal[]
): CotermMergePreviewResult {
  const targetMs = parseIsoDayMs(targetAlignDate);
  const lines: CotermProratedLine[] = sources.map((item) => {
    const origMs = parseIsoDayMs(item.expiryDate);
    const diffDays = Math.round((targetMs - origMs) / 86400000);
    const prorateDays = Math.max(0, diffDays);
    const prorateRatio = Number((prorateDays / 365).toFixed(4));
    const proratedAmount = Number(((item.amount * prorateDays) / 365).toFixed(2));
    return {
      renewalId: item.id,
      code: item.code,
      title: item.title,
      brand: item.brand,
      snCode: item.snCode,
      originalExpiryDate: item.expiryDate,
      targetAlignDate,
      annualAmount: item.amount,
      prorateDays,
      prorateRatio,
      proratedAmount,
    };
  });
  const annualTotalAmount = Number(
    lines.reduce((s, l) => s + l.annualAmount, 0).toFixed(2)
  );
  const mergedTotalAmount = Number(
    lines.reduce((s, l) => s + l.proratedAmount, 0).toFixed(2)
  );
  const avgDays =
    lines.length > 0
      ? Math.round(lines.reduce((s, l) => s + l.prorateDays, 0) / lines.length)
      : 0;
  return {
    customerId: sources[0]?.customerId,
    customerName: sources[0]?.customerName || '',
    targetAlignDate,
    sourceCount: lines.length,
    lines,
    annualTotalAmount,
    mergedTotalAmount,
    avgDays,
  };
}

export async function previewCotermMerge(
  payload: CotermMergePreviewPayload,
  localSources: CotermSourceRenewal[] = [],
  signal?: AbortSignal
): Promise<UpgradeApiResult<CotermMergePreviewResult>> {
  if (API_MODE !== 'remote') {
    return {
      source: 'mock',
      data: computeLocalCotermPreview(payload.targetAlignDate, localSources),
    };
  }

  const res = await request<CotermMergePreviewResult>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.cotermPreview,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }
  );
  return { source: 'remote', data: res.data };
}

export async function confirmCotermMerge(
  payload: CotermMergeConfirmPayload,
  localSources: CotermSourceRenewal[] = []
): Promise<UpgradeApiResult<CotermMergeConfirmResult>> {
  const idempotencyKey = payload.idempotencyKey || makeKey('coterm');
  if (API_MODE !== 'remote') {
    const preview = computeLocalCotermPreview(payload.targetAlignDate, localSources);
    const stamp = getTodayStr().replace(/-/g, '').slice(2);
    const code = `XS-RN-${stamp}-${Math.floor(100 + Math.random() * 899)}`;
    return {
      source: 'mock',
      data: {
        mergeRecordId: makeKey('rmg'),
        generatedContractId: makeKey('con'),
        generatedContractCode: code,
        mergedTotalAmount: preview.mergedTotalAmount,
        targetAlignDate: payload.targetAlignDate,
        sourceRenewalIds: payload.renewalIds,
      },
    };
  }

  const res = await request<CotermMergeConfirmResult>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.cotermMerge,
    {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey }),
    }
  );
  return { source: 'remote', data: res.data };
}

export async function markRenewalLost(
  renewalId: string,
  payload: MarkRenewalLostPayload
): Promise<UpgradeApiResult<MarkRenewalLostResult>> {
  if (API_MODE !== 'remote') {
    return {
      source: 'mock',
      data: {
        id: renewalId,
        status: '已弃续',
        lostReason: payload.lostReason,
        archivedAt: getNowMinuteStr(),
      },
    };
  }

  const res = await request<Partial<MarkRenewalLostResult>>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.markRenewalLost(renewalId),
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return {
    source: 'remote',
    data: {
      id: res.data?.id || renewalId,
      status: res.data?.status || '已弃续',
      lostReason: res.data?.lostReason || payload.lostReason,
      archivedAt: res.data?.archivedAt || getNowMinuteStr(),
    },
  };
}

/* ============================================================================
 * 4. 客户年度安全服务价值报告 PDF 下载（remote 真流下载 / mock 纯本地合法 PDF）
 * ========================================================================== */

export interface AnnualReportFallbackMeta {
  customerName: string;
  customerCode?: string;
  salesOwner?: string;
  tier?: string;
  healthScore?: number;
  serviceCount?: number;
  serviceHours?: number;
  assetCount?: number;
  renewalAmountWan?: number;
}

function toPdfHexUtf16Be(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    out += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${out}>`;
}

function buildStandaloneCjkPdfBlob(lines: string[]): Blob {
  const contentOps: string[] = [
    '0.137 0.337 0.847 rg',
    '48 760 499 42 re f',
    '1 1 1 rg',
    'BT /F1 16 Tf 64 775 Td ' + toPdfHexUtf16Be(lines[0] || '年度安全运维履约价值报告') + ' Tj ET',
    '0.059 0.090 0.165 rg',
  ];

  let y = 724;
  for (let i = 1; i < lines.length && y > 64; i++) {
    const line = lines[i];
    if (line === '---') {
      contentOps.push(`0.886 0.910 0.941 RG 0.8 w 48 ${y + 6} m 547 ${y + 6} l S`);
      y -= 16;
      continue;
    }
    const isHeading = line.startsWith('【');
    const fontSize = isHeading ? 12 : 10.5;
    if (isHeading) {
      contentOps.push('0.114 0.275 0.722 rg');
    } else {
      contentOps.push('0.200 0.255 0.333 rg');
    }
    contentOps.push(`BT /F1 ${fontSize} Tf 52 ${y} Td ${toPdfHexUtf16Be(line)} Tj ET`);
    y -= isHeading ? 22 : 18;
  }

  contentOps.push(
    '0.580 0.639 0.722 rg',
    'BT /F1 9 Tf 52 38 Td ' +
      toPdfHexUtf16Be(`${BRAND_CONFIG.shortName} · 报告生成日期 ${getTodayStr()}`) +
      ' Tj ET'
  );

  const streamBody = contentOps.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>\nendobj',
    '4 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [5 0 R] >>\nendobj',
    '5 0 obj\n<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 >>\nendobj',
    `6 0 obj\n<< /Length ${streamBody.length} >>\nstream\n${streamBody}\nendstream\nendobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj + '\n';
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}

export async function downloadAnnualServiceReportPdf(
  customerId: string,
  meta?: AnnualReportFallbackMeta
): Promise<UpgradeApiResult<{ filename: string }>> {
  const safeName = (meta?.customerName || customerId || '客户')
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 40);
  const year = getTodayStr().slice(0, 4);
  const filename = `${safeName}_${year}年度安全服务报告.pdf`;

  if (API_MODE === 'remote') {
    await downloadBlob(
      PORTAL_RENEW_UPGRADE_ENDPOINTS.annualServiceReportPdf(customerId),
      filename
    );
    return { source: 'remote', data: { filename } };
  }

  const lines = [
    `${year} 年度安全运维履约价值报告`,
    `客户名称：${meta?.customerName || customerId}`,
    `客户编码：${meta?.customerCode || customerId.toUpperCase()}    客户层级：${meta?.tier || '重点客户'}`,
    `专属客户经理：${meta?.salesOwner || '客户成功团队'}    健康度评分：${meta?.healthScore ?? 88} / 100`,
    '---',
    '【一、年度安全服务与履约概览】',
    `全年响应工单与巡检服务：${meta?.serviceCount ?? 12} 次，累计投入专业工时 ${meta?.serviceHours ?? 46} 小时。`,
    `纳管在保核心资产数量：${meta?.assetCount ?? 6} 台/套，SLA 按时闭环率 98.5%。`,
    meta?.renewalAmountWan
      ? `年度维保覆盖规模：约 ¥${meta.renewalAmountWan.toFixed(1)} 万元。`
      : '年度维保运行平稳，无重大业务中断事件。',
    '---',
    '【二、年度重点保障成果】',
    '1. 完成季度例行安全巡检、策略合规基线核查与高危漏洞闭环整改。',
    '2. 在节假日及重保期间提供 7x24 小时应急响应与远程值守支持。',
    '3. 对临期设备与软件许可提前 90 天开展健康评估与续保拉齐建议。',
    '---',
    '【三、下年度维保与安全演进建议】',
    '1. 建议将分散到期的安全网关与终端许可合并拉齐至同一自然年末，简化采购与对账。',
    '2. 持续完善核心边界告警联动与季度应急演练，提升安全运营整体韧性。',
  ];

  const blob = buildStandaloneCjkPdfBlob(lines);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { source: 'mock', data: { filename } };
}

/* ============================================================================
 * 5. 客户健康度评分（0~100）、财税开票资料提取与公海一键认领
 * ========================================================================== */

export interface CustomerTaxBillingProfile {
  taxNo: string;
  bankName: string;
  bankAccount: string;
  billingPhone: string;
  billingAddress: string;
  invoiceEmail: string;
  healthScore: number;
  hasCustomBilling: boolean;
}

export interface CustomerHealthBreakdown {
  score: number;
  level: '健康' | '关注' | '预警';
  tone: 'emerald' | 'amber' | 'rose';
  factors: Array<{ label: string; score: number; max: number; note: string }>;
}

type CustomerWithUpgradeFields = CustomerRecord & {
  creditCode?: string;
  taxNo?: string;
  bankName?: string;
  bankAccount?: string;
  billingPhone?: string;
  billingAddress?: string;
  invoiceEmail?: string;
  healthScore?: number;
};

export function computeCustomerHealth(
  customer: CustomerRecord,
  extra?: { activeRenewalUrgentCount?: number }
): CustomerHealthBreakdown {
  const ext = customer as CustomerWithUpgradeFields;
  const unfollowed = customer.unfollowedDays ?? 0;
  const activityScore =
    unfollowed <= 7 ? 30 : unfollowed <= 15 ? 25 : unfollowed <= 30 ? 18 : unfollowed <= 60 ? 10 : 4;

  const paymentScore =
    customer.paymentHabit === '准时兑付'
      ? 25
      : customer.paymentHabit === '偶有逾期'
      ? 16
      : customer.paymentHabit === '长期欠款'
      ? 6
      : 20;

  const satRaw = typeof customer.satisfaction === 'number' && customer.satisfaction > 0 ? customer.satisfaction : 4.5;
  const satNormalized = satRaw > 5 ? satRaw / 20 : satRaw;
  const satScore = Math.min(25, Math.max(5, Math.round((satNormalized / 5) * 25)));

  const urgentPenalty = Math.min(10, (extra?.activeRenewalUrgentCount ?? 0) * 3);
  const relationScore = Math.max(
    4,
    (customer.relationshipLevel === '有教练有合作'
      ? 20
      : customer.relationshipLevel === '有教练无合作' || customer.relationshipLevel === '无教练有合作'
      ? 15
      : 10) - urgentPenalty
  );

  const computed = Math.min(100, Math.max(0, activityScore + paymentScore + satScore + relationScore));
  const finalScore =
    typeof ext.healthScore === 'number' && Number.isFinite(ext.healthScore)
      ? Math.min(100, Math.max(0, Math.round(ext.healthScore)))
      : computed;

  const level = finalScore >= 80 ? '健康' : finalScore >= 60 ? '关注' : '预警';
  const tone = finalScore >= 80 ? 'emerald' : finalScore >= 60 ? 'amber' : 'rose';

  return {
    score: finalScore,
    level,
    tone,
    factors: [
      {
        label: '跟进活跃',
        score: activityScore,
        max: 30,
        note: unfollowed <= 15 ? '近期保持联系' : `${unfollowed}天未跟进`,
      },
      {
        label: '回款履约',
        score: paymentScore,
        max: 25,
        note: customer.paymentHabit || '常规账期',
      },
      {
        label: '服务满意',
        score: satScore,
        max: 25,
        note: `${satNormalized.toFixed(1)} / 5.0`,
      },
      {
        label: '关系稳固',
        score: relationScore,
        max: 20,
        note: customer.relationshipLevel || '持续经营',
      },
    ],
  };
}

export function extractCustomerTaxBilling(
  customer: CustomerRecord,
  fallbackCreditCode = ''
): CustomerTaxBillingProfile {
  const ext = customer as CustomerWithUpgradeFields;
  const taxNo = (ext.taxNo || ext.creditCode || fallbackCreditCode || '').trim();
  const bankName = (ext.bankName || '').trim();
  const bankAccount = (ext.bankAccount || '').trim();
  const billingPhone = (ext.billingPhone || '').trim();
  const billingAddress = (ext.billingAddress || customer.address || '').trim();
  const invoiceEmail = (ext.invoiceEmail || '').trim();
  const hasCustomBilling = Boolean(bankName || bankAccount || invoiceEmail || billingPhone);
  return {
    taxNo,
    bankName,
    bankAccount,
    billingPhone,
    billingAddress,
    invoiceEmail,
    healthScore: computeCustomerHealth(customer).score,
    hasCustomBilling,
  };
}

export async function claimPublicSeaCustomer(
  customerId: string,
  applicantName: string
): Promise<UpgradeApiResult<{ customerId: string; ownerName: string }>> {
  if (API_MODE !== 'remote') {
    return {
      source: 'mock',
      data: { customerId, ownerName: applicantName },
    };
  }

  const res = await request<{ customerId: string; ownerId: string; ownerName: string }>(
    PORTAL_RENEW_UPGRADE_ENDPOINTS.claimPublicSea(customerId), { method: 'POST' }
  );
  return { source: 'remote', data: res.data };
}

export interface PocLoan {
  snCode?: string;
  licenseKey?: string;
  expiryDate: string;
  returned: boolean;
}

const MOCK_POC_LOANS_KEY = 'zhonganoa_mock_poc_loans_v1';

const DEFAULT_MOCK_POC_LOANS: Record<string, PocLoan[]> = {
  pt1: [
    {
      snCode: 'SF-HCI-202612-8801',
      licenseKey: 'POC-HCI-3NODE-90D-A81C',
      expiryDate: '2027-01-25',
      returned: false,
    },
    {
      snCode: 'SF-HCI-202612-8802',
      licenseKey: 'POC-HCI-3NODE-90D-A81D',
      expiryDate: '2027-01-25',
      returned: false,
    },
  ],
  pt2: [
    {
      snCode: 'IPG-POC-202611-412',
      licenseKey: 'IPG-EVAL-CAD-50U-2026',
      expiryDate: '2026-12-20',
      returned: true,
    },
  ],
};

function readMockPocLoans(): Record<string, PocLoan[]> {
  try {
    const raw = localStorage.getItem(MOCK_POC_LOANS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_MOCK_POC_LOANS, ...(parsed as Record<string, PocLoan[]>) };
      }
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_MOCK_POC_LOANS };
}

export async function pocLoans(id: string, items?: PocLoan[], signal?: AbortSignal): Promise<PocLoan[]> {
  if (API_MODE !== 'remote') {
    const map = readMockPocLoans();
    if (items) {
      map[id] = items;
      try {
        localStorage.setItem(MOCK_POC_LOANS_KEY, JSON.stringify(map));
      } catch {
        // ignore
      }
    }
    return map[id] || [];
  }
  const res = await request<{ pocLoanItems: PocLoan[] }>(
    `/delivery/orders/${encodeURIComponent(id)}/poc-loans`,
    items ? { method: 'PUT', body: JSON.stringify({ pocLoanItems: items }) } : { signal }
  );
  return res.data.pocLoanItems;
}
