import { API_MODE, request } from '@/services/http';

/* ============================================================================
 * 单元 N10 · KA 客户长效品牌服务空间（/client-space/:spaceToken）
 * 外部访客请求强制 skipAuth: true，绝不附带内部员工 Authorization，
 * 核验手机后 4 位与 6 位访问口令后仅以独立 X-Client-Space-Token 通信。
 * ========================================================================== */

export const CLIENT_SPACE_ENDPOINTS = {
  createGrant: (customerId: string) =>
    `/customers/${encodeURIComponent(customerId)}/client-space-grant`,
  listGrants: (customerId: string) =>
    `/customers/${encodeURIComponent(customerId)}/client-space-grants`,
  revokeGrant: (customerId: string, grantId: string) =>
    `/customers/${encodeURIComponent(customerId)}/client-space-grants/${encodeURIComponent(grantId)}`,
  verifyPublic: (spaceToken: string) =>
    `/public/client-space/${encodeURIComponent(spaceToken)}/verify`,
  overviewPublic: '/public/client-space/overview',
  inquiriesPublic: '/public/client-space/inquiries',
} as const;

export interface CreateClientSpaceGrantPayload {
  contactId?: string;
  contactName?: string;
  contactPhoneTail: string;
  expiresInDays?: number;
}

export interface ClientSpaceGrantResult {
  grantId: string;
  token: string;
  url: string;
  accessPin: string;
  contactPhoneTail: string;
  contactName?: string;
  expiresAt: string;
  revoked?: boolean;
  lastAccessedAt?: string | null;
  createdAt?: string;
}

export interface ClientSpaceSession {
  sessionToken: string;
  customerName: string;
  expiresAt: string;
}

export interface ClientSpaceMilestone {
  label: string;
  completedAt?: string;
  done: boolean;
}

export interface ClientSpaceDeliveryItem {
  id: string;
  projectName: string;
  vendor?: string;
  currentStage: string;
  progressPct: number;
  projectManagerName: string;
  targetDate?: string;
  milestones?: ClientSpaceMilestone[];
}

export interface ClientSpaceAssetItem {
  id: string;
  name: string;
  brand?: string;
  model?: string;
  snCode?: string;
  location?: string;
  warrantyEndDate: string;
  status: '在保' | '临期' | '已过保';
}

export interface ClientSpaceEntitlementItem {
  id: string;
  packageName: string;
  serviceType: string;
  totalQuota: number;
  usedQuota: number;
  remainingQuota: number;
  unit: string;
  validUntil: string;
}

export interface ClientSpaceTicketItem {
  id: string;
  ticketNo: string;
  title: string;
  severity: '常规' | '紧急' | '特急';
  status: string;
  engineerName?: string;
  updatedAt: string;
}

export interface ClientSpaceOverview {
  customerName: string;
  serviceManagerName: string;
  activeDeliveries: ClientSpaceDeliveryItem[];
  coveredAssets: ClientSpaceAssetItem[];
  entitlements: ClientSpaceEntitlementItem[];
  recentTickets: ClientSpaceTicketItem[];
}

export type ClientSpaceInquiryType = 'renewal' | 'expansion' | 'new_service';

export interface SubmitClientSpaceInquiryPayload {
  inquiryType: ClientSpaceInquiryType;
  assetIds?: string[];
  contactName: string;
  requirementNote: string;
}

export interface SubmitClientSpaceInquiryResult {
  inquiryId: string;
  submittedAt: string;
}

interface StoredMockGrant extends ClientSpaceGrantResult {
  customerId: string;
  customerName: string;
}

const MOCK_GRANTS_KEY = 'zhonganoa_mock_client_space_grants_v1';
const MOCK_FAIL_KEY = 'zhonganoa_mock_client_space_fails_v1';
const SESSION_KEY_PREFIX = 'zhonganoa_client_space_session_';

function makeRandomToken(len = 24): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function makeSixDigitPin(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function buildSpaceUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/client-space/${encodeURIComponent(token)}`;
}

function readMockGrants(): StoredMockGrant[] {
  try {
    const raw = localStorage.getItem(MOCK_GRANTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as StoredMockGrant[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeMockGrants(list: StoredMockGrant[]): void {
  try {
    localStorage.setItem(MOCK_GRANTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

const DEMO_KA_GRANT: StoredMockGrant = {
  grantId: 'grant-demo-ka',
  customerId: 'cust-demo-ka',
  customerName: '华东新能源科技股份有限公司',
  token: 'demo-ka',
  url: buildSpaceUrl('demo-ka'),
  accessPin: '826419',
  contactPhoneTail: '6688',
  contactName: '周明远',
  expiresAt: addDaysIso(90),
  revoked: false,
  createdAt: '2026-12-01T09:00:00.000Z',
};

function sanitizeOverview(raw: Partial<ClientSpaceOverview>): ClientSpaceOverview {
  const activeDeliveries = Array.isArray(raw.activeDeliveries)
    ? raw.activeDeliveries.map((d) => ({
        id: String(d.id || ''),
        projectName: String(d.projectName || ''),
        vendor: d.vendor ? String(d.vendor) : undefined,
        currentStage: String(d.currentStage || ''),
        progressPct: Math.max(0, Math.min(100, Number(d.progressPct) || 0)),
        projectManagerName: String(d.projectManagerName || ''),
        targetDate: d.targetDate ? String(d.targetDate) : undefined,
        milestones: Array.isArray(d.milestones)
          ? d.milestones.map((m) => ({
              label: String(m.label || ''),
              completedAt: m.completedAt ? String(m.completedAt) : undefined,
              done: Boolean(m.done),
            }))
          : undefined,
      }))
    : [];

  const coveredAssets = Array.isArray(raw.coveredAssets)
    ? raw.coveredAssets.map((a) => ({
        id: String(a.id || ''),
        name: String(a.name || ''),
        brand: a.brand ? String(a.brand) : undefined,
        model: a.model ? String(a.model) : undefined,
        snCode: a.snCode ? String(a.snCode) : undefined,
        location: a.location ? String(a.location) : undefined,
        warrantyEndDate: String(a.warrantyEndDate || ''),
        status: (a.status === '临期' || a.status === '已过保' ? a.status : '在保') as
          | '在保'
          | '临期'
          | '已过保',
      }))
    : [];

  const entitlements = Array.isArray(raw.entitlements)
    ? raw.entitlements.map((e) => ({
        id: String(e.id || ''),
        packageName: String(e.packageName || ''),
        serviceType: ({ inspection_visits: '现场巡检', onsite_mandays: '驻场服务', support_hours: '技术支持', endpoint_seats: '终端保障' } as Record<string, string>)[e.serviceType] || String(e.serviceType || ''),
        totalQuota: Number(e.totalQuota) || 0,
        usedQuota: Number(e.usedQuota) || 0,
        remainingQuota: Number(e.remainingQuota) || 0,
        unit: String(e.unit || '次'),
        validUntil: String(e.validUntil || ''),
      }))
    : [];

  const recentTickets = Array.isArray(raw.recentTickets)
    ? raw.recentTickets.map((t) => ({
        id: String(t.id || ''),
        ticketNo: String(t.ticketNo || ''),
        title: String(t.title || ''),
        severity: (t.severity === '特急' || t.severity === '紧急' ? t.severity : '常规') as
          | '常规'
          | '紧急'
          | '特急',
        status: String(t.status || ''),
        engineerName: t.engineerName ? String(t.engineerName) : undefined,
        updatedAt: String(t.updatedAt || ''),
      }))
    : [];

  return {
    customerName: String(raw.customerName || ''),
    serviceManagerName: String(raw.serviceManagerName || ''),
    activeDeliveries,
    coveredAssets,
    entitlements,
    recentTickets,
  };
}

function buildMockOverview(customerName: string): ClientSpaceOverview {
  return sanitizeOverview({
    customerName,
    serviceManagerName: '陈建国',
    activeDeliveries: [
      {
        id: 'dlv-ka-01',
        projectName: '总部及三大生产基地零信任安全接入网升级',
        vendor: '深信服',
        currentStage: '全量联调与试运行',
        progressPct: 78,
        projectManagerName: '陈建国',
        targetDate: '2027-01-18',
        milestones: [
          { label: '架构评审与方案定稿', completedAt: '2026-10-18', done: true },
          { label: '核心节点设备上架割接', completedAt: '2026-11-12', done: true },
          { label: '业务系统联调与试运行', completedAt: '2026-12-20', done: true },
          { label: '运维移交与终验签收', done: false },
        ],
      },
      {
        id: 'dlv-ka-02',
        projectName: '研发网终端防泄密与文档水印全覆盖',
        vendor: 'IP-guard',
        currentStage: '终端策略灰度发布',
        progressPct: 52,
        projectManagerName: '林致远',
        targetDate: '2027-02-10',
        milestones: [
          { label: '策略基线调研确认', completedAt: '2026-11-22', done: true },
          { label: '核心研发部 300 终端试点', completedAt: '2026-12-15', done: true },
          { label: '全集团分批推装与策略收敛', done: false },
          { label: '管理员培训与验收归档', done: false },
        ],
      },
    ],
    coveredAssets: [
      {
        id: 'ast-ka-01',
        name: '总部互联网出口下一代防火墙（双机热备）',
        brand: '华为',
        model: 'USG6635E-AC',
        snCode: 'HW2024USG99021A',
        location: '总部核心机房 A04 机柜',
        warrantyEndDate: '2027-01-24',
        status: '临期',
      },
      {
        id: 'ast-ka-02',
        name: '全网行为管理与上网审计网关',
        brand: '深信服',
        model: 'AC-1000-F4200',
        snCode: 'SF2025AC77102B',
        location: '总部核心机房 A05 机柜',
        warrantyEndDate: '2027-02-16',
        status: '临期',
      },
      {
        id: 'ast-ka-03',
        name: '核心业务区 Web 应用防火墙',
        brand: '安恒',
        model: '明御 WAF-W8000',
        snCode: 'AH2025WAF33018C',
        location: '华东容灾中心 B12 机柜',
        warrantyEndDate: '2027-08-30',
        status: '在保',
      },
      {
        id: 'ast-ka-04',
        name: '终端安全与文档加密管理平台',
        brand: 'IP-guard',
        model: 'V4.86 企业版（800点）',
        snCode: 'IPG2025LIC80021',
        location: '虚拟化集群区',
        warrantyEndDate: '2027-11-15',
        status: '在保',
      },
    ],
    entitlements: [
      {
        id: 'ent-ka-01',
        packageName: '年度安全巡检与健康体检包',
        serviceType: '现场 / 远程巡检',
        totalQuota: 12,
        usedQuota: 9,
        remainingQuota: 3,
        unit: '次',
        validUntil: '2027-03-31',
      },
      {
        id: 'ent-ka-02',
        packageName: '7×24 重保值守与应急响应人天包',
        serviceType: '专家驻场 / 远程应急',
        totalQuota: 20,
        usedQuota: 17,
        remainingQuota: 3,
        unit: '人天',
        validUntil: '2027-03-31',
      },
      {
        id: 'ent-ka-03',
        packageName: '季度漏洞扫描与基线加固服务',
        serviceType: '合规加固',
        totalQuota: 4,
        usedQuota: 2,
        remainingQuota: 2,
        unit: '次',
        validUntil: '2027-06-30',
      },
    ],
    recentTickets: [
      {
        id: 'tk-ka-01',
        ticketNo: '400-20261224-018',
        title: '总部出口防火墙双机 HA 心跳抖动排查与固件微调',
        severity: '紧急',
        status: '处理中',
        engineerName: '周明',
        updatedAt: '2026-12-26 16:40',
      },
      {
        id: 'tk-ka-02',
        ticketNo: '400-20261219-007',
        title: '研发网新增 45 台工作站加密策略白名单下发',
        severity: '常规',
        status: '已完成',
        engineerName: '林致远',
        updatedAt: '2026-12-20 11:15',
      },
      {
        id: 'tk-ka-03',
        ticketNo: '400-20261208-031',
        title: 'Q4 全网边界策略合规巡检与冗余规则清理',
        severity: '常规',
        status: '已完成',
        engineerName: '陈建国',
        updatedAt: '2026-12-10 17:50',
      },
    ],
  });
}

/* ============================================================================
 * 1. 访客会话本地隔离存储（独立于内部员工 localStorage JWT）
 * ========================================================================== */

export function getClientSpaceSession(spaceToken: string): ClientSpaceSession | null {
  try {
    const raw = sessionStorage.getItem(`${SESSION_KEY_PREFIX}${spaceToken}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ClientSpaceSession;
    if (!parsed?.sessionToken) return null;
    if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now()) {
      sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${spaceToken}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveClientSpaceSession(spaceToken: string, session: ClientSpaceSession): void {
  try {
    sessionStorage.setItem(`${SESSION_KEY_PREFIX}${spaceToken}`, JSON.stringify(session));
  } catch {
    // ignore storage quota
  }
}

export function clearClientSpaceSession(spaceToken: string): void {
  try {
    sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${spaceToken}`);
  } catch {
    // ignore
  }
}

/* ============================================================================
 * 2. 内部员工侧接口：签发 / 查询 / 吊销客户专属服务空间
 * ========================================================================== */

export async function createClientSpaceGrant(
  customerId: string,
  payload: CreateClientSpaceGrantPayload,
  customerName?: string
): Promise<ClientSpaceGrantResult> {
  if (API_MODE !== 'remote') {
    const token = makeRandomToken(20);
    const grant: StoredMockGrant = {
      grantId: `grant-${Date.now().toString(36)}`,
      customerId,
      customerName: customerName || '重点服务客户',
      token,
      url: buildSpaceUrl(token),
      accessPin: makeSixDigitPin(),
      contactPhoneTail: payload.contactPhoneTail,
      contactName: payload.contactName,
      expiresAt: addDaysIso(payload.expiresInDays || 90),
      revoked: false,
      createdAt: new Date().toISOString(),
    };
    const next = [grant, ...readMockGrants()];
    writeMockGrants(next);
    return grant;
  }

  const res = await request<ClientSpaceGrantResult>(CLIENT_SPACE_ENDPOINTS.createGrant(customerId), {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return {
    ...res.data,
    url: res.data.url || buildSpaceUrl(res.data.token),
  };
}

export async function listClientSpaceGrants(customerId: string): Promise<ClientSpaceGrantResult[]> {
  if (API_MODE !== 'remote') {
    return readMockGrants().filter((g) => g.customerId === customerId);
  }
  const res = await request<ClientSpaceGrantResult[]>(CLIENT_SPACE_ENDPOINTS.listGrants(customerId));
  return Array.isArray(res.data)
    ? res.data.map((g) => ({ ...g, url: g.url || (g.token ? buildSpaceUrl(g.token) : '') }))
    : [];
}

export async function revokeClientSpaceGrant(customerId: string, grantId: string): Promise<void> {
  if (API_MODE !== 'remote') {
    const next = readMockGrants().map((g) =>
      g.grantId === grantId && g.customerId === customerId ? { ...g, revoked: true } : g
    );
    writeMockGrants(next);
    return;
  }
  await request<unknown>(CLIENT_SPACE_ENDPOINTS.revokeGrant(customerId, grantId), {
    method: 'DELETE',
  });
}

/* ============================================================================
 * 3. 外部访客公开接口（强制 skipAuth: true，仅用 X-Client-Space-Token）
 * ========================================================================== */

export async function verifyClientSpaceAccess(
  spaceToken: string,
  payload: { phoneTail: string; accessPin: string }
): Promise<ClientSpaceSession> {
  if (API_MODE !== 'remote') {
    const failKey = `${MOCK_FAIL_KEY}_${spaceToken}`;
    const failRec = (() => {
      try {
        return JSON.parse(sessionStorage.getItem(failKey) || '{"count":0,"lockUntil":0}') as {
          count: number;
          lockUntil: number;
        };
      } catch {
        return { count: 0, lockUntil: 0 };
      }
    })();

    if (failRec.lockUntil > Date.now()) {
      throw new Error('连续验证失败次数过多，请 15 分钟后再试');
    }

    const grants = readMockGrants();
    const matched =
      spaceToken === 'demo-ka'
        ? DEMO_KA_GRANT
        : grants.find((g) => g.token === spaceToken);

    if (!matched || matched.revoked) {
      throw new Error('服务空间访问链接已失效或已吊销，请联系专属服务经理重新获取');
    }
    if (new Date(matched.expiresAt).getTime() <= Date.now()) {
      throw new Error('服务空间访问链接已过期，请联系专属服务经理续期');
    }
    if (
      payload.phoneTail.trim() !== matched.contactPhoneTail ||
      payload.accessPin.trim() !== matched.accessPin
    ) {
      const nextCount = failRec.count + 1;
      const lockUntil = nextCount >= 5 ? Date.now() + 15 * 60 * 1000 : 0;
      sessionStorage.setItem(failKey, JSON.stringify({ count: nextCount, lockUntil }));
      if (lockUntil > 0) {
        throw new Error('连续验证失败已达 5 次，该访问码已临时锁定 15 分钟');
      }
      throw new Error('手机后 4 位或 6 位访问口令不匹配，请核对后重试');
    }

    sessionStorage.removeItem(failKey);
    return {
      sessionToken: `mock-cspace::${matched.customerName}::${makeRandomToken(12)}`,
      customerName: matched.customerName,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    };
  }

  const res = await request<ClientSpaceSession>(CLIENT_SPACE_ENDPOINTS.verifyPublic(spaceToken), {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify({
      phoneTail: payload.phoneTail.trim(),
      accessPin: payload.accessPin.trim(),
    }),
  });
  return res.data;
}

export async function getClientSpaceOverview(
  sessionToken: string,
  signal?: AbortSignal
): Promise<ClientSpaceOverview> {
  if (API_MODE !== 'remote') {
    const parts = sessionToken.split('::');
    const customerName = parts[1] || DEMO_KA_GRANT.customerName;
    return buildMockOverview(customerName);
  }

  const res = await request<Partial<ClientSpaceOverview>>(CLIENT_SPACE_ENDPOINTS.overviewPublic, {
    skipAuth: true,
    signal,
    headers: { 'X-Client-Space-Token': sessionToken },
  });
  return sanitizeOverview(res.data || {});
}

export async function submitClientSpaceInquiry(
  sessionToken: string,
  payload: SubmitClientSpaceInquiryPayload
): Promise<SubmitClientSpaceInquiryResult> {
  if (API_MODE !== 'remote') {
    return {
      inquiryId: `INQ-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
        1000 + Math.random() * 9000
      )}`,
      submittedAt: new Date().toISOString(),
    };
  }

  const res = await request<SubmitClientSpaceInquiryResult>(
    CLIENT_SPACE_ENDPOINTS.inquiriesPublic,
    {
      method: 'POST',
      skipAuth: true,
      headers: { 'X-Client-Space-Token': sessionToken },
      body: JSON.stringify(payload),
    }
  );
  return res.data;
}
