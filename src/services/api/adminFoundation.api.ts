import { request } from '@/services/http';
import type { DataScopeMode } from '@/types/oa';

/**
 * 企业级后台基础配套 API（菜单管理 / 角色菜单与按钮授权 / 岗位管理 / 参数配置）
 * 100% 对接 Go 后端 PostgreSQL 真实持久化接口（/api/v1/admin/*）
 */
export const ADMIN_FOUNDATION_ENDPOINTS = {
  menus: '/admin/menus',
  menuById: (id: string) => `/admin/menus/${encodeURIComponent(id)}`,
  roleMenuGrants: (roleId: string) => `/admin/roles/${encodeURIComponent(roleId)}/menu-grants`,
  posts: '/admin/posts',
  postById: (id: string) => `/admin/posts/${encodeURIComponent(id)}`,
  configs: '/admin/configs',
  configById: (id: string) => `/admin/configs/${encodeURIComponent(id)}`,
} as const;

export type SysMenuType = 'M' | 'C' | 'F'; // M=目录, C=页面菜单, F=按钮/字段权限

export interface SysMenuNode {
  id: string;
  parentId: string | null;
  menuKey: string;
  menuType: SysMenuType;
  title: string;
  path: string;
  component: string;
  icon: string;
  perms: string;
  featureKey: string;
  sortOrder: number;
  visible: boolean;
  status: 'active' | 'disabled';
  isSystem: boolean;
  updatedAt?: string;
  children?: SysMenuNode[];
}

export interface UpsertSysMenuPayload {
  parentId: string | null;
  menuKey: string;
  menuType: SysMenuType;
  title: string;
  path?: string;
  component?: string;
  icon?: string;
  perms?: string;
  featureKey?: string;
  sortOrder?: number;
  visible?: boolean;
  status?: 'active' | 'disabled';
}

export interface RoleMenuGrantSnapshot {
  roleId: string;
  roleCode: string;
  roleName: string;
  dataScope: DataScopeMode;
  menuIds: string[];
  deniedMenuKeys: string[];
  actionPerms: string[];
  updatedAt?: string;
}

export interface SaveRoleMenuGrantsPayload {
  dataScope?: DataScopeMode;
  menuIds: string[];
  deniedMenuKeys?: string[];
  actionPerms?: string[];
}

export interface SysPostItem {
  id: string;
  code: string;
  name: string;
  category: string;
  levelBand: string;
  sortOrder: number;
  memberCount: number;
  status: 'active' | 'disabled';
  remark: string;
  updatedAt?: string;
}

export interface UpsertSysPostPayload {
  code: string;
  name: string;
  category: string;
  levelBand?: string;
  sortOrder?: number;
  status?: 'active' | 'disabled';
  remark?: string;
}

export type SysConfigValueType = 'string' | 'number' | 'boolean' | 'json';

export interface SysConfigItem {
  id: string;
  configKey: string;
  configName: string;
  configGroup: string;
  configValue: string;
  valueType: SysConfigValueType;
  isBuiltin: boolean;
  remark: string;
  updatedBy: string;
  updatedAt: string;
}

export interface UpsertSysConfigPayload {
  configKey: string;
  configName: string;
  configGroup: string;
  configValue: string;
  valueType?: SysConfigValueType;
  remark?: string;
}

export interface SysMenuListResponse {
  tree: SysMenuNode[];
  flat: SysMenuNode[];
  total: number;
}

export async function listAdminMenus(params?: {
  keyword?: string;
  menuType?: SysMenuType | 'ALL';
  status?: 'active' | 'disabled' | 'ALL';
}): Promise<SysMenuListResponse> {
  const qs = new URLSearchParams();
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim());
  if (params?.menuType && params.menuType !== 'ALL') qs.set('menuType', params.menuType);
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await request<SysMenuListResponse | SysMenuNode[]>(
    `${ADMIN_FOUNDATION_ENDPOINTS.menus}${suffix}`
  );
  const raw = res.data;
  if (Array.isArray(raw)) {
    return { tree: raw, flat: flattenMenuTree(raw), total: flattenMenuTree(raw).length };
  }
  const tree = Array.isArray(raw?.tree) ? raw.tree : [];
  const flat = Array.isArray(raw?.flat) ? raw.flat : flattenMenuTree(tree);
  return { tree, flat, total: typeof raw?.total === 'number' ? raw.total : flat.length };
}

export function flattenMenuTree(nodes: SysMenuNode[]): SysMenuNode[] {
  const out: SysMenuNode[] = [];
  const walk = (list: SysMenuNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.children && n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

export async function createAdminMenu(payload: UpsertSysMenuPayload): Promise<SysMenuNode> {
  const res = await request<SysMenuNode>(ADMIN_FOUNDATION_ENDPOINTS.menus, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function updateAdminMenu(
  id: string,
  payload: Partial<UpsertSysMenuPayload>
): Promise<SysMenuNode> {
  const res = await request<SysMenuNode>(ADMIN_FOUNDATION_ENDPOINTS.menuById(id), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function deleteAdminMenu(id: string): Promise<void> {
  await request<unknown>(ADMIN_FOUNDATION_ENDPOINTS.menuById(id), {
    method: 'DELETE',
  });
}

export async function getRoleMenuGrants(roleId: string): Promise<RoleMenuGrantSnapshot> {
  const res = await request<RoleMenuGrantSnapshot>(
    ADMIN_FOUNDATION_ENDPOINTS.roleMenuGrants(roleId)
  );
  return res.data;
}

export async function saveRoleMenuGrants(
  roleId: string,
  payload: SaveRoleMenuGrantsPayload
): Promise<RoleMenuGrantSnapshot> {
  const res = await request<RoleMenuGrantSnapshot>(
    ADMIN_FOUNDATION_ENDPOINTS.roleMenuGrants(roleId),
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  return res.data;
}

export async function listAdminPosts(params?: {
  keyword?: string;
  category?: string;
  status?: 'active' | 'disabled' | 'ALL';
}): Promise<SysPostItem[]> {
  const qs = new URLSearchParams();
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim());
  if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await request<SysPostItem[] | { items: SysPostItem[] }>(
    `${ADMIN_FOUNDATION_ENDPOINTS.posts}${suffix}`
  );
  return Array.isArray(res.data) ? res.data : Array.isArray(res.data?.items) ? res.data.items : [];
}

export async function createAdminPost(payload: UpsertSysPostPayload): Promise<SysPostItem> {
  const res = await request<SysPostItem>(ADMIN_FOUNDATION_ENDPOINTS.posts, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function updateAdminPost(
  id: string,
  payload: Partial<UpsertSysPostPayload>
): Promise<SysPostItem> {
  const res = await request<SysPostItem>(ADMIN_FOUNDATION_ENDPOINTS.postById(id), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function deleteAdminPost(id: string): Promise<void> {
  await request<unknown>(ADMIN_FOUNDATION_ENDPOINTS.postById(id), {
    method: 'DELETE',
  });
}

export async function listAdminConfigs(params?: {
  keyword?: string;
  group?: string;
}): Promise<SysConfigItem[]> {
  const qs = new URLSearchParams();
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim());
  if (params?.group && params.group !== 'ALL') qs.set('group', params.group);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await request<SysConfigItem[] | { items: SysConfigItem[] }>(
    `${ADMIN_FOUNDATION_ENDPOINTS.configs}${suffix}`
  );
  return Array.isArray(res.data) ? res.data : Array.isArray(res.data?.items) ? res.data.items : [];
}

export async function createAdminConfig(payload: UpsertSysConfigPayload): Promise<SysConfigItem> {
  const res = await request<SysConfigItem>(ADMIN_FOUNDATION_ENDPOINTS.configs, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function updateAdminConfig(
  id: string,
  payload: Partial<UpsertSysConfigPayload>
): Promise<SysConfigItem> {
  const res = await request<SysConfigItem>(ADMIN_FOUNDATION_ENDPOINTS.configById(id), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function deleteAdminConfig(id: string): Promise<void> {
  await request<unknown>(ADMIN_FOUNDATION_ENDPOINTS.configById(id), {
    method: 'DELETE',
  });
}
