import { IS_ECP, PRODUCT_LINE } from '@/config/productLine';
import type { ApiResponse, LicenseDegradationStage } from '@/types/oa';
import { getActiveOrgMode, setGlobalLicenseStage } from '@/utils/orgModeStore';

/**
 * Go 后端统一 HTTP 封装
 * 默认运行在 mock 模式；当 Go 后端就绪后将 .env 中 VITE_API_MODE 改为 remote 即可直接切换真实接口。
 */
export const API_MODE = (import.meta.env.VITE_API_MODE as 'mock' | 'remote') || 'mock';
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string) || '/api/v1';

const TOKEN_KEY = IS_ECP ? 'zhonganoa_ecp_jwt_token' : 'zhonganoa_jwt_token';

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
  skipAuth?: boolean;
}

export async function request<T>(
  path: string,
  options: HttpRequestOptions = {}
): Promise<ApiResponse<T>> {
  const { timeoutMs = 15000, signal: externalSignal, skipAuth = false, ...fetchOpts } = options;
  externalSignal?.throwIfAborted();
  const token = skipAuth ? null : getAuthToken();
  const isFormData = typeof FormData !== 'undefined' && fetchOpts.body instanceof FormData;
  const headers: HeadersInit = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    'X-Product-Line': PRODUCT_LINE,
    'X-Org-Mode': IS_ECP ? 'reseller' : getActiveOrgMode(),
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
    if (!skipAuth && getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
    const licenseStageHeader = response.headers.get('X-License-Stage');
    if (licenseStageHeader !== null) {
      const parsedStage = Number(licenseStageHeader);
      if (
        parsedStage === 0 ||
        parsedStage === 1 ||
        parsedStage === 2 ||
        parsedStage === 3 ||
        parsedStage === 4
      ) {
        setGlobalLicenseStage(parsedStage as LicenseDegradationStage);
      }
    }

    if (response.status === 401) {
      if (skipAuth) {
        let message = '';
        try {
          const errBody = (await response.json()) as Partial<ApiResponse<T>>;
          if (typeof errBody?.message === 'string') message = errBody.message.trim();
        } catch {
          // ignore non-json 401 body
        }
        throw new Error(message || '账号或密码错误，请核对后重新输入');
      }
      setAuthToken(null);
      window.dispatchEvent(new CustomEvent('oa:auth-expired'));
      throw new Error('登录状态已过期，请重新登录');
    }

    if (!response.ok) {
      let message = '';
      try {
        const errBody = (await response.json()) as Partial<ApiResponse<T>> & {
          error?: unknown;
          msg?: unknown;
        };
        if (typeof errBody?.message === 'string' && errBody.message.trim()) {
          message = errBody.message.trim();
        } else if (typeof errBody?.msg === 'string' && errBody.msg.trim()) {
          message = errBody.msg.trim();
        } else if (typeof errBody?.error === 'string' && errBody.error.trim()) {
          message = errBody.error.trim();
        }
      } catch {
        // ignore non-json error body
      }
      if (message) {
        throw Object.assign(new Error(message), { status: response.status });
      }
      if (response.status === 502 || response.status === 503 || response.status === 504) {
        throw new Error('服务暂时繁忙，请稍后重试');
      }
      if (response.status === 403) {
        throw Object.assign(new Error('当前账号无权执行该操作'), { status: response.status });
      }
      throw new Error(`接口请求失败 (${response.status})`);
    }

    const payload = (await response.json()) as ApiResponse<T>;
    if (!skipAuth && getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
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
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'X-Product-Line': PRODUCT_LINE,
      'X-Org-Mode': IS_ECP ? 'reseller' : getActiveOrgMode(),
    },
  });
  if (getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
  const licenseStageHeader = response.headers.get('X-License-Stage');
  if (licenseStageHeader !== null) {
    const parsedStage = Number(licenseStageHeader);
    if (
      parsedStage === 0 ||
      parsedStage === 1 ||
      parsedStage === 2 ||
      parsedStage === 3 ||
      parsedStage === 4
    ) {
      setGlobalLicenseStage(parsedStage as LicenseDegradationStage);
    }
  }
  if (!response.ok) {
    let message = '';
    try {
      const errBody = (await response.json()) as { message?: unknown };
      if (typeof errBody?.message === 'string' && errBody.message.trim()) {
        message = errBody.message.trim();
      }
    } catch {
      // ignore non-json error body
    }
    if (message) throw new Error(message);
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error('服务暂时繁忙，请稍后重试');
    }
    if (response.status === 403) {
      throw new Error('当前账号无权执行该操作');
    }
    throw new Error(`下载失败 (${response.status})`);
  }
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
    switchOrgMode: '/auth/switch-org-mode',
    licenseStatus: '/auth/license/status',
    licenseActivate: '/auth/license/activate',
  },
  localUpdate: {
    status: '/admin/local-update/status',
    trigger: '/admin/local-update/trigger',
  },
  workflows: {
    todos: '/workflows/tasks?mode=todo',
    unread: '/workflows/tasks?mode=unread',
    finished: '/workflows/tasks?mode=finished',
    read: '/workflows/tasks?mode=read',
    myWorkflows: '/workflows/tasks?mode=mine',
    delegations: '/workflows/delegations',
    instances: '/workflows/instances',
    tasks: '/workflows/tasks',
    templates: '/workflows/templates',
    action: (id: string) => `/workflows/tasks/${id}/action`,
  },
  customers: '/customers',
  projects: '/sales/projects',
  contracts: '/commerce/sales-contracts',
  searchPalette: '/search/palette',
  savedViews: '/user-preferences/saved-views',
  hrOaMetrics: '/hr/employees/oa-metrics',
  analytics: '/analytics',
  admin: '/admin',
} as const;
