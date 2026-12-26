import type { ApiResponse } from '@/types/oa';

/**
 * Go 后端统一 HTTP 封装
 * 默认运行在 mock 模式；当 Go 后端就绪后将 .env 中 VITE_API_MODE 改为 remote 即可直接切换真实接口。
 */
export const API_MODE = (import.meta.env.VITE_API_MODE as 'mock' | 'remote') || 'mock';
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string) || '/api/v1';

const TOKEN_KEY = 'zhonganoa_jwt_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export interface HttpRequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function request<T>(
  path: string,
  options: HttpRequestOptions = {}
): Promise<ApiResponse<T>> {
  const { timeoutMs = 15000, signal: externalSignal, ...fetchOpts } = options;
  externalSignal?.throwIfAborted();
  const token = getAuthToken();
  const isFormData = typeof FormData !== 'undefined' && fetchOpts.body instanceof FormData;
  const headers: HeadersInit = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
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

    // A late response for the previous account must never sign out or populate the next account.
    if (getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
    if (response.status === 401) {
      setAuthToken(null);
      window.dispatchEvent(new CustomEvent('oa:auth-expired'));
      throw new Error('登录状态已过期，请重新登录');
    }

    if (!response.ok) {
      throw new Error(`接口请求失败 (${response.status})`);
    }

    const payload = (await response.json()) as ApiResponse<T>;
    if (getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
    if (payload.code !== 0) {
      throw new Error(payload.message || '业务请求异常');
    }
    return payload;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function downloadBlob(path: string, filename: string): Promise<void> {
  const token = getAuthToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) throw new Error(`下载失败 (${response.status})`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * 标准 Go 后端 API 路由契约映射，便于前后端联调查阅
 */
export const GO_API_ENDPOINTS = {
  auth: {
    login: '/auth/login',
    me: '/auth/me',
    changePassword: '/auth/password',
  },
  workflows: {
    todos: '/workflows/tasks/unfinished',
    unread: '/workflows/tasks/unread',
    finished: '/workflows/tasks/finished',
    read: '/workflows/tasks/read',
    myWorkflows: '/workflows/instances/mine',
    delegations: '/workflows/delegations',
    instances: '/workflows/instances',
    tasks: '/workflows/tasks',
    templates: '/workflows/templates',
    action: (id: string) => `/workflows/tasks/${id}/action`,
  },
  customers: '/customers',
  projects: '/sales/projects',
  contracts: '/commerce/sales-contracts',
  analytics: '/analytics',
  admin: '/admin',
} as const;
