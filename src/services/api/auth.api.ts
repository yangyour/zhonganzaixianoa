import { BRAND_CONFIG } from '@/config/brand';
import {
  API_BASE_URL,
  API_MODE,
  GO_API_ENDPOINTS,
  getAuthToken,
  request,
  setAuthToken,
} from '@/services/http';
import type { FeatureFlagsMap } from '@/config/editions';
import type {
  ApiResponse,
  DataScopeMode,
  OrgMode,
  OrgSharingPolicy,
  PermissionCode,
  RolePersonaId,
  UserOrgPosting,
  UserProfile,
} from '@/types/oa';
import { getUserPostingsSync } from '@/services/api/org.api';
import {
  getActiveOrgMode,
  getCachedOrgSharingPolicy,
  setActiveOrgMode,
  setCachedOrgSharingPolicy,
} from '@/utils/orgModeStore';

const OA_STORAGE_KEY = 'zhonganoa_refined_state_v13';
const MOCK_SESSIONS_STORAGE_KEY = 'zhonganoa_online_sessions_v1';

export interface OnlineSessionRecord {
  id: string;
  userId?: string;
  user: string;
  username?: string;
  department?: string;
  role: string;
  method: string;
  ip: string;
  device: string;
  loginAt: string;
  isCurrent?: boolean;
}

export interface LoginResponseData {
  token: string;
  expiresIn?: number;
  sessionId?: string;
  user: UserProfile;
  source: 'remote' | 'local';
}

export interface ChangePasswordPayload {
  oldPassword: string;
  newPassword: string;
}

export interface SwitchOrgModeResult {
  activeOrgMode: OrgMode;
  activePosting?: UserOrgPosting;
  user: UserProfile;
  featureFlags?: Partial<FeatureFlagsMap>;
}

const DEFAULT_ONLINE_SESSIONS: OnlineSessionRecord[] = [
  { id: 's1', userId: 'u-admin', user: '向望俊', username: 'admin', department: '总经办 / 战略运营中心', role: '系统管理员', method: '账号密码', ip: '10.18.24.102', device: 'Chrome 131 · Windows 11', loginAt: '今天 09:02', isCurrent: true },
  { id: 's2', userId: 'u-director', user: '陈志远', username: 'chenzy', department: '销售一部（政企与制造）', role: '销售总监（主管）', method: '企业微信 SSO', ip: '10.18.24.145', device: 'Edge 131 · Windows 11', loginAt: '今天 09:15' },
  { id: 's3', userId: 'u-sales', user: '王海洋', username: 'wanghy', department: '销售一部（政企与制造）', role: '客户经理（可下载）', method: 'LDAP 域控', ip: '10.18.29.77', device: 'Chrome 131 · Windows 10', loginAt: '今天 09:34' },
  { id: 's4', userId: 'u-sales_peer', user: '方明', username: 'fangm', department: '销售一部（政企与制造）', role: '客户经理（禁下载）', method: '企业微信 SSO', ip: '10.18.29.88', device: 'Chrome 131 · Windows 11', loginAt: '今天 09:41' },
  { id: 's5', userId: 'u-presales', user: '李嘉豪', username: 'lijh', department: '技术售前与解决方案部', role: '售前架构师', method: '钉钉统一认证', ip: '10.18.26.38', device: 'Chrome 130 · macOS', loginAt: '今天 10:04' },
  { id: 's6', userId: 'u-finance', user: '孙晓梅', username: 'sunxm', department: '商务与财务中心', role: '商务财务主管', method: '账号密码', ip: '10.18.25.63', device: 'Chrome 131 · Windows 11', loginAt: '今天 10:18' },
];

export function isRemoteApiMode(): boolean {
  return API_MODE === 'remote';
}

function hasRemoteAuthToken(): boolean {
  const token = getAuthToken()?.trim();
  return Boolean(
    token && token !== 'null' && token !== 'undefined' && !token.startsWith('local-session-')
  );
}

function okResponse<T>(data: T, message = 'ok'): ApiResponse<T> {
  return { code: 0, message, data };
}

function resolvePersonaId(raw: {
  personaId?: string;
  username?: string;
  isAdmin?: boolean;
  dataScope?: string;
}): RolePersonaId {
  if (raw.personaId) {
    const matched = BRAND_CONFIG.demoPersonas.find((p) => p.id === raw.personaId);
    if (matched) return matched.id;
  }
  if (raw.username) {
    const lower = raw.username.trim().toLowerCase();
    const matched = BRAND_CONFIG.demoPersonas.find((p) => p.username === lower);
    if (matched) return matched.id;
  }
  if (raw.isAdmin) return 'admin';
  if (raw.dataScope === 'DEPT_AND_SUB') return 'director';
  if (raw.dataScope === 'BUSINESS_RELATED') return 'presales';
  if (raw.dataScope === 'ALL') return 'finance';
  return 'sales';
}

function normalizeUserProfile(raw: Record<string, unknown> | null | undefined): UserProfile {
  if (!raw?.id || !raw.username || !raw.name || typeof raw.isAdmin !== 'boolean') {
    throw new Error('账号信息不完整，请重新登录');
  }
  const username = String(raw.username);
  const personaId = resolvePersonaId({
    personaId: raw?.personaId ? String(raw.personaId) : undefined,
    username,
    isAdmin: Boolean(raw?.isAdmin),
    dataScope: raw?.dataScope ? String(raw.dataScope) : undefined,
  });
  const name = String(raw.name);
  return {
    id: String(raw.id),
    tenantId: String(raw.tenantId || 'default'),
    tenantName: raw.tenantName ? String(raw.tenantName) : undefined,
    username,
    name,
    phone: String(raw.phone || ''),
    email: String(raw.email || ''),
    department: String(raw.department || ''),
    role: String(raw.role || ''),
    avatarText: name.slice(0, 1),
    isAdmin: raw.isAdmin,
    personaId,
    dataScope: (raw.dataScope as DataScopeMode) || 'SELF_ONLY',
    managerName: raw.managerName ? String(raw.managerName) : undefined,
    authMethod: '账号密码',
    permissions: Array.isArray(raw.permissions) ? (raw.permissions as PermissionCode[]) : [],
    activeOrgMode:
      raw.activeOrgMode === 'distributor' || raw.activeOrgMode === 'reseller'
        ? raw.activeOrgMode
        : getActiveOrgMode(),
    availablePostings: Array.isArray(raw.availablePostings)
      ? (raw.availablePostings as UserOrgPosting[])
      : undefined,
    orgSharingPolicy:
      raw.orgSharingPolicy && typeof raw.orgSharingPolicy === 'object'
        ? (raw.orgSharingPolicy as OrgSharingPolicy)
        : undefined,
  };
}

function buildLocalUser(personaId: RolePersonaId): UserProfile {
  const persona =
    BRAND_CONFIG.demoPersonas.find((p) => p.id === personaId) || BRAND_CONFIG.demoPersonas[0];
  const userId = `u-${persona.id}`;
  const postings = getUserPostingsSync(userId);
  const policy = getCachedOrgSharingPolicy();
  const preferredMode = getActiveOrgMode();
  const matchedPosting =
    postings.find((p) => p.orgMode === preferredMode) ||
    postings.find((p) => p.isPrimary) ||
    postings[0];
  const activeOrgMode: OrgMode = persona.isAdmin
    ? preferredMode
    : matchedPosting?.orgMode || 'reseller';
  return {
    id: userId,
    username: persona.username,
    name: persona.name,
    phone: persona.phone,
    email: persona.email,
    department: matchedPosting?.deptName || persona.department,
    role: matchedPosting?.roleName || persona.role,
    avatarText: persona.avatarText,
    isAdmin: persona.isAdmin,
    personaId: persona.id,
    dataScope: matchedPosting?.dataScope || persona.dataScope,
    managerName: matchedPosting?.managerName || persona.managerName,
    authMethod: '账号密码',
    permissions: [...persona.permissions],
    activeOrgMode,
    availablePostings: postings,
    orgSharingPolicy: policy,
  };
}

function readLocalSessions(): OnlineSessionRecord[] {
  try {
    const raw = localStorage.getItem(MOCK_SESSIONS_STORAGE_KEY);
    if (!raw) return DEFAULT_ONLINE_SESSIONS.map((s) => ({ ...s }));
    const parsed = JSON.parse(raw) as OnlineSessionRecord[];
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // ignore storage parse failure
  }
  return DEFAULT_ONLINE_SESSIONS.map((s) => ({ ...s }));
}

function writeLocalSessions(list: OnlineSessionRecord[]) {
  try {
    localStorage.setItem(MOCK_SESSIONS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage write failure
  }
}

function readStoredUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(OA_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { user?: UserProfile | null };
    return parsed?.user || null;
  } catch {
    return null;
  }
}

function normalizeRemoteSessions(payload: unknown): OnlineSessionRecord[] {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { items?: unknown[] })?.items)
    ? (payload as { items: unknown[] }).items
    : Array.isArray((payload as { list?: unknown[] })?.list)
    ? (payload as { list: unknown[] }).list
    : Array.isArray((payload as { sessions?: unknown[] })?.sessions)
    ? (payload as { sessions: unknown[] }).sessions
    : [];

  return list.map((item, index) => {
    const row = (item || {}) as Record<string, unknown>;
    return {
      id: String(row.id || row.sessionId || `sess-${index + 1}`),
      userId: row.userId ? String(row.userId) : undefined,
      user: String(row.user || row.userName || row.name || '未知用户'),
      username: row.username ? String(row.username) : undefined,
      department: row.department ? String(row.department) : undefined,
      role: String(row.role || row.roleName || '企业成员'),
      method: String(row.method || row.authMethod || '账号密码'),
      ip: String(row.ip || row.clientIp || '127.0.0.1'),
      device: String(row.device || row.userAgent || '桌面浏览器'),
      loginAt: String(row.loginAt || row.createdAt || '刚刚'),
      isCurrent: Boolean(row.isCurrent),
    };
  });
}

function runLocalLogin(username: string, password: string): ApiResponse<LoginResponseData> {
  const normalized = username.trim().toLowerCase();
  const matched = BRAND_CONFIG.demoPersonas.find((p) => p.username === normalized);
  const validPwd = password === '123' || password === 'zazx@2026' || password === '123456';
  if (!matched || !validPwd) {
    throw new Error('账号或密码错误，请核对后重新输入');
  }
  const user = buildLocalUser(matched.id);
  const localToken = `local-session-${matched.id}-${Date.now()}`;
  if (API_MODE === 'mock') {
    setAuthToken(localToken);
  }
  return okResponse({ token: localToken, user, source: 'local' });
}

/**
 * 账号密码登录（remote 对接 POST /api/v1/auth/login 并保存 JWT）
 */
export async function login(
  username: string,
  password: string,
  tenantCode?: string
): Promise<ApiResponse<LoginResponseData>> {
  const trimmedUser = username.trim();
  if (!trimmedUser || !password.trim()) {
    throw new Error('请输入账号和密码');
  }

  if (API_MODE === 'remote') {
    try {
      const res = await request<Record<string, unknown>>(GO_API_ENDPOINTS.auth.login, {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ username: trimmedUser, password, tenantCode: tenantCode?.trim().toLowerCase() || undefined }),
      });
      const data = res.data || {};
      const token = String(data.token || data.accessToken || data.access_token || '');
      if (!token.trim()) throw new Error('登录凭证缺失，请重试');
      const rawUser =
        (data.user as Record<string, unknown> | undefined) ||
        (data.profile as Record<string, unknown> | undefined) ||
        data;
      const user = normalizeUserProfile({ ...rawUser, username: rawUser?.username || trimmedUser });
      setAuthToken(token);
      if (user.orgSharingPolicy) setCachedOrgSharingPolicy(user.orgSharingPolicy);
      if (user.activeOrgMode) setActiveOrgMode(user.activeOrgMode, { deptName: user.department });
      return okResponse({
        token,
        expiresIn: typeof data.expiresIn === 'number' ? data.expiresIn : undefined,
        sessionId: data.sessionId ? String(data.sessionId) : undefined,
        user,
        source: 'remote',
      });
    } catch (err) {
      if (err instanceof TypeError || (err instanceof Error && err.name === 'AbortError')) {
        throw new Error('无法连接认证服务，请稍后重试');
      }
      if (err instanceof Error && err.message === '登录状态已过期，请重新登录') {
        throw new Error('账号或密码错误，请核对后重新输入');
      }
      throw err;
    }
  }

  return runLocalLogin(trimmedUser, password);
}

/** 退出登录并清理本地 JWT Token（POST /api/v1/auth/logout） */
export async function logout(): Promise<ApiResponse<{ loggedOut: boolean }>> {
  if (API_MODE === 'remote' && hasRemoteAuthToken()) {
    try {
      await request<unknown>('/auth/logout', { method: 'POST' });
    } catch {
      // 忽略网络不可达或已失效会话，确保本地态一定清理
    }
  }
  setAuthToken(null);
  return okResponse({ loggedOut: true });
}

/** 获取当前登录用户及权限快照（GET /api/v1/auth/me） */
export async function getMe(): Promise<ApiResponse<UserProfile | null>> {
  if (API_MODE === 'remote') {
    if (!hasRemoteAuthToken()) return okResponse(null);
    const res = await request<Record<string, unknown>>(GO_API_ENDPOINTS.auth.me);
    const user = normalizeUserProfile(res.data);
    if (user.orgSharingPolicy) setCachedOrgSharingPolicy(user.orgSharingPolicy);
    if (user.activeOrgMode) setActiveOrgMode(user.activeOrgMode, { deptName: user.department });
    return okResponse(user);
  }
  return okResponse(readStoredUser());
}

/** 修改当前账号密码（PUT /api/v1/auth/password） */
export async function changePassword(
  payload: ChangePasswordPayload
): Promise<ApiResponse<{ updated: boolean }>>;
export async function changePassword(
  oldPassword: string,
  newPassword: string
): Promise<ApiResponse<{ updated: boolean }>>;
export async function changePassword(
  oldOrPayload: string | ChangePasswordPayload,
  newPasswordArg?: string
): Promise<ApiResponse<{ updated: boolean }>> {
  const oldPassword =
    typeof oldOrPayload === 'string' ? oldOrPayload : oldOrPayload.oldPassword;
  const newPassword =
    typeof oldOrPayload === 'string' ? newPasswordArg || '' : oldOrPayload.newPassword;

  if (!oldPassword.trim()) {
    throw new Error('请输入当前密码');
  }
  if (newPassword.trim().length < 6) {
    throw new Error('新密码长度至少 6 位');
  }
  if (newPassword.length > 72) {
    throw new Error('新密码长度不能超过 72 位');
  }
  if (oldPassword === newPassword) {
    throw new Error('新密码不能与原密码相同');
  }

  if (API_MODE === 'remote') {
    if (!hasRemoteAuthToken()) {
      throw new Error('登录状态已失效，请重新登录后再修改密码');
    }
    const token = getAuthToken()!.trim();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`${API_BASE_URL}${GO_API_ENDPOINTS.auth.changePassword}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ oldPassword, newPassword }),
        signal: controller.signal,
      });

      let payload: ApiResponse<{ updated?: boolean }> | null = null;
      try {
        payload = (await response.json()) as ApiResponse<{ updated?: boolean }>;
      } catch {
        payload = null;
      }

      if (getAuthToken()?.trim() !== token) throw new DOMException('账号已切换', 'AbortError');
      if (response.status === 401) {
        setAuthToken(null);
        window.dispatchEvent(new CustomEvent('oa:auth-expired'));
        throw new Error(payload?.message || '登录状态已过期，请重新登录');
      }

      if (!response.ok || !payload || payload.code !== 0) {
        throw new Error(payload?.message || `密码修改失败 (${response.status})`);
      }

      return okResponse({ updated: true }, payload.message || 'ok');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('密码修改请求超时，请稍后重试');
      }
      if (err instanceof TypeError) {
        throw new Error('无法连接认证服务，请稍后重试');
      }
      throw err instanceof Error ? err : new Error('密码修改失败，请稍后重试');
    } finally {
      window.clearTimeout(timer);
    }
  }

  return okResponse({ updated: true });
}

/** 查询当前在线会话列表（GET /api/v1/auth/sessions） */
export async function listOnlineSessions(): Promise<ApiResponse<OnlineSessionRecord[]>> {
  if (API_MODE === 'remote') {
    const res = await request<unknown>('/auth/sessions');
    return okResponse(normalizeRemoteSessions(res.data));
  }
  return okResponse(readLocalSessions());
}

/** 强制下线指定在线会话（DELETE /api/v1/auth/sessions/:id） */
export async function kickSession(
  id: string
): Promise<ApiResponse<{ sessionId: string; kicked: boolean }>> {
  if (API_MODE === 'remote') {
    const res = await request<{ sessionId: string }>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.data?.sessionId !== id) throw new Error('下线结果异常，请刷新会话列表');
    return okResponse({ sessionId: id, kicked: true });
  }
  const next = readLocalSessions().filter((item) => item.id !== id);
  writeLocalSessions(next);
  return okResponse({ sessionId: id, kicked: true });
}

/** 切换当前活跃组织架构模式（POST /api/v1/auth/switch-org-mode） */
export async function switchOrgMode(
  orgMode: OrgMode,
  deptId?: string
): Promise<ApiResponse<SwitchOrgModeResult>> {
  if (API_MODE === 'remote') {
    const res = await request<Record<string, unknown>>(GO_API_ENDPOINTS.auth.switchOrgMode, {
      method: 'POST',
      body: JSON.stringify({ orgMode, deptId }),
    });
    const data = res.data || {};
    const rawUser = (data.user as Record<string, unknown> | undefined) || data;
    const user = normalizeUserProfile(rawUser);
    if (user.orgSharingPolicy) setCachedOrgSharingPolicy(user.orgSharingPolicy);
    setActiveOrgMode(orgMode, {
      deptId: deptId || undefined,
      deptName: user.department,
    });
    return okResponse({
      activeOrgMode: orgMode,
      activePosting: user.availablePostings?.find((p) => p.orgMode === orgMode),
      user,
      featureFlags: data.featureFlags as Partial<FeatureFlagsMap> | undefined,
    });
  }

  const stored = readStoredUser() || buildLocalUser('admin');
  const postings = getUserPostingsSync(stored.id);
  const targetPosting = postings.find(
    (p) => p.orgMode === orgMode && (!deptId || p.deptId === deptId)
  );
  if (!stored.isAdmin && !targetPosting) {
    throw new Error('当前账号尚未配置该组织的兼岗权限');
  }

  const nextUser: UserProfile = {
    ...stored,
    activeOrgMode: orgMode,
    department: targetPosting?.deptName || (orgMode === 'distributor' ? '总代业务总部' : stored.department),
    role: targetPosting?.roleName || stored.role,
    dataScope: targetPosting?.dataScope || stored.dataScope,
    managerName: targetPosting?.managerName || stored.managerName,
    availablePostings: postings,
    orgSharingPolicy: getCachedOrgSharingPolicy(),
  };

  setActiveOrgMode(orgMode, {
    deptId: targetPosting?.deptId,
    deptName: nextUser.department,
    postTitle: targetPosting?.postTitle,
  });

  return okResponse({
    activeOrgMode: orgMode,
    activePosting: targetPosting,
    user: nextUser,
    featureFlags:
      orgMode === 'distributor'
        ? { 'basics.channel': true, 'commerce.loan': true }
        : undefined,
  });
}

export const authApi = {
  login,
  logout,
  getMe,
  changePassword,
  listOnlineSessions,
  kickSession,
  switchOrgMode,
};
