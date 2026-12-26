import { BRAND_CONFIG } from '@/config/brand';
import {
  EDITION_PACKAGES,
  type EditionId,
  type FeatureFlagsMap,
  type FeatureKey,
} from '@/config/editions';
import { INITIAL_USER_ACTION_OVERRIDES } from '@/mock/enhancedSeedData';
import { API_MODE, getAuthToken, request } from '@/services/http';
import type {
  ApiResponse,
  DataScopeMode,
  EditionStateConfig,
  PermissionCode,
  UserActionOverride,
} from '@/types/oa';

const OA_STORAGE_KEY = 'zhonganoa_refined_state_v13';

export interface RbacMatrixSnapshot {
  edition: EditionStateConfig;
  roleDataScopes: Record<string, DataScopeMode>;
  roleDeniedMenus: Record<string, string[]>;
  userActionOverrides: UserActionOverride[];
}

export interface UpsertUserActionOverridePayload {
  userId: string;
  userName: string;
  permission: PermissionCode;
  effect: 'ALLOW' | 'DENY' | 'CLEAR';
  reason?: string;
}

const DEFAULT_ROLE_DATA_SCOPES: Record<string, DataScopeMode> = Object.fromEntries(
  BRAND_CONFIG.demoPersonas.map((p) => [p.id, p.dataScope])
);

const DEFAULT_ROLE_DENIED_MENUS: Record<string, string[]> = {
  admin: [],
  director: [],
  sales: ['consign', 'commerce'],
  sales_peer: ['consign', 'commerce'],
  presales: ['commerce', 'operation'],
  finance: ['sales', 'consign'],
};

function okResponse<T>(data: T, message = 'ok'): ApiResponse<T> {
  return { code: 0, message, data };
}

function isBackendUnavailableError(err: unknown): boolean {
  if (!(err instanceof Error)) return true;
  const msg = err.message || '';
  return (
    err.name === 'AbortError' ||
    err.name === 'TypeError' ||
    /Failed to fetch|NetworkError|Load failed|fetch|ECONNREFUSED/i.test(msg) ||
    /接口请求失败 \((404|405|502|503|504)\)/.test(msg) ||
    /Unexpected token|is not valid JSON/i.test(msg)
  );
}

function canCallRemote(): boolean {
  return API_MODE === 'remote' && Boolean(getAuthToken());
}

function readLocalRbacSnapshot(): RbacMatrixSnapshot {
  const fallback: RbacMatrixSnapshot = {
    edition: {
      editionId: 'enterprise',
      features: { ...EDITION_PACKAGES.enterprise.features },
    },
    roleDataScopes: { ...DEFAULT_ROLE_DATA_SCOPES },
    roleDeniedMenus: { ...DEFAULT_ROLE_DENIED_MENUS },
    userActionOverrides: [...INITIAL_USER_ACTION_OVERRIDES],
  };

  try {
    const raw = localStorage.getItem(OA_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<{
      editionConfig: EditionStateConfig;
      roleDataScopes: Record<string, DataScopeMode>;
      roleDeniedMenus: Record<string, string[]>;
      userActionOverrides: UserActionOverride[];
    }>;

    const editionId: EditionId =
      parsed.editionConfig?.editionId && EDITION_PACKAGES[parsed.editionConfig.editionId]
        ? parsed.editionConfig.editionId
        : 'enterprise';

    return {
      edition: {
        editionId,
        features: {
          ...EDITION_PACKAGES[editionId].features,
          ...(parsed.editionConfig?.features || {}),
        },
      },
      roleDataScopes: {
        ...DEFAULT_ROLE_DATA_SCOPES,
        ...(parsed.roleDataScopes || {}),
      },
      roleDeniedMenus: {
        ...DEFAULT_ROLE_DENIED_MENUS,
        ...(parsed.roleDeniedMenus || {}),
      },
      userActionOverrides: Array.isArray(parsed.userActionOverrides)
        ? parsed.userActionOverrides
        : fallback.userActionOverrides,
    };
  } catch {
    return fallback;
  }
}

/**
 * 获取当前激活的商业版本与特性开关状态（GET /api/v1/admin/rbac/edition）
 */
export async function getEditionState(): Promise<ApiResponse<EditionStateConfig>> {
  if (canCallRemote()) {
    try {
      const res = await request<Partial<EditionStateConfig>>('/admin/rbac/edition', {
        method: 'GET',
      });
      const editionId: EditionId =
        res.data?.editionId && EDITION_PACKAGES[res.data.editionId]
          ? res.data.editionId
          : 'enterprise';
      return okResponse({
        editionId,
        features: {
          ...EDITION_PACKAGES[editionId].features,
          ...(res.data?.features || {}),
        },
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        throw err;
      }
    }
  }

  return okResponse(readLocalRbacSnapshot().edition);
}

/**
 * 切换商业套餐版本（PUT /api/v1/admin/rbac/edition）
 */
export async function switchEdition(
  editionId: EditionId
): Promise<ApiResponse<EditionStateConfig>> {
  const pkg = EDITION_PACKAGES[editionId] || EDITION_PACKAGES.enterprise;
  const nextState: EditionStateConfig = {
    editionId: pkg.id,
    features: { ...pkg.features },
  };

  if (canCallRemote()) {
    try {
      const res = await request<Partial<EditionStateConfig>>('/admin/rbac/edition', {
        method: 'PUT',
        body: JSON.stringify({ editionId: pkg.id }),
      });
      return okResponse({
        editionId: res.data?.editionId || pkg.id,
        features: {
          ...pkg.features,
          ...(res.data?.features || {}),
        },
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        throw err;
      }
    }
  }

  return okResponse(nextState);
}

/**
 * 单独开启/关闭指定业务模块特性开关（PUT /api/v1/admin/rbac/features）
 */
export async function toggleFeature(
  key: FeatureKey,
  enabled: boolean
): Promise<ApiResponse<{ key: FeatureKey; enabled: boolean; features?: FeatureFlagsMap }>> {
  if (canCallRemote()) {
    try {
      const res = await request<{ features?: FeatureFlagsMap }>('/admin/rbac/features', {
        method: 'PUT',
        body: JSON.stringify({
          key,
          enabled,
          features: { [key]: enabled },
        }),
      });
      return okResponse({
        key,
        enabled,
        features: res.data?.features,
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        throw err;
      }
    }
  }

  return okResponse({ key, enabled });
}

/**
 * 拉取完整 RBAC 权限矩阵快照（GET /api/v1/admin/rbac/matrix）
 */
export async function getRbacMatrix(): Promise<ApiResponse<RbacMatrixSnapshot>> {
  if (canCallRemote()) {
    try {
      const res = await request<Partial<RbacMatrixSnapshot>>('/admin/rbac/matrix', {
        method: 'GET',
      });
      const local = readLocalRbacSnapshot();
      const editionId: EditionId =
        res.data?.edition?.editionId && EDITION_PACKAGES[res.data.edition.editionId]
          ? res.data.edition.editionId
          : local.edition.editionId;
      return okResponse({
        edition: {
          editionId,
          features: {
            ...EDITION_PACKAGES[editionId].features,
            ...(res.data?.edition?.features || local.edition.features),
          },
        },
        roleDataScopes: {
          ...local.roleDataScopes,
          ...(res.data?.roleDataScopes || {}),
        },
        roleDeniedMenus: {
          ...local.roleDeniedMenus,
          ...(res.data?.roleDeniedMenus || {}),
        },
        userActionOverrides: Array.isArray(res.data?.userActionOverrides)
          ? res.data.userActionOverrides
          : local.userActionOverrides,
      });
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        throw err;
      }
    }
  }

  return okResponse(readLocalRbacSnapshot());
}

/**
 * 保存指定角色的禁用菜单集合（PUT /api/v1/admin/rbac/roles/:roleId/menus）
 */
export async function saveRoleMenus(
  roleId: string,
  deniedMenus: string[]
): Promise<ApiResponse<{ roleId: string; deniedMenus: string[] }>> {
  const uniqueDenied = Array.from(new Set(deniedMenus));

  if (canCallRemote()) {
    try {
      await request<unknown>(`/admin/rbac/roles/${encodeURIComponent(roleId)}/menus`, {
        method: 'PUT',
        body: JSON.stringify({ roleId, deniedMenus: uniqueDenied }),
      });
      return okResponse({ roleId, deniedMenus: uniqueDenied });
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        throw err;
      }
    }
  }

  return okResponse({ roleId, deniedMenus: uniqueDenied });
}

/**
 * 保存指定角色的行级数据范围策略（PUT /api/v1/admin/rbac/roles/:roleId/data-scope）
 */
export async function saveRoleDataScope(
  roleId: string,
  scope: DataScopeMode
): Promise<ApiResponse<{ roleId: string; scope: DataScopeMode }>> {
  if (canCallRemote()) {
    try {
      await request<unknown>(`/admin/rbac/roles/${encodeURIComponent(roleId)}/data-scope`, {
        method: 'PUT',
        body: JSON.stringify({ roleId, scope }),
      });
      return okResponse({ roleId, scope });
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        throw err;
      }
    }
  }

  return okResponse({ roleId, scope });
}

/**
 * 新增/更新/清除员工个人级动作权限覆盖（PUT /api/v1/admin/rbac/user-overrides）
 */
export async function upsertUserActionOverride(
  override: UpsertUserActionOverridePayload
): Promise<ApiResponse<UpsertUserActionOverridePayload>> {
  if (canCallRemote()) {
    try {
      await request<unknown>('/admin/rbac/user-overrides', {
        method: 'PUT',
        body: JSON.stringify(override),
      });
      return okResponse(override);
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        throw err;
      }
    }
  }

  return okResponse(override);
}

export const editionApi = {
  getEditionState,
  switchEdition,
  toggleFeature,
  getRbacMatrix,
  saveRoleMenus,
  saveRoleDataScope,
  upsertUserActionOverride,
};
