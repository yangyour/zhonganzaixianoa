import { API_MODE, request } from '@/services/http';
import { APP_MODULES, isNavGroup } from '@/config/navigation';
import { INITIAL_ADMIN_ROLES } from '@/mock/adminData';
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

// ============================================================================
// Mock 模式本地菜单/权限状态（仅 API_MODE === 'mock' 生效，remote 模式严格走 Go 接口）
// ============================================================================
const MOCK_MENUS_KEY = 'zhonganoa_mock_sys_menus_v1';
const MOCK_ROLE_GRANTS_KEY = 'zhonganoa_mock_role_grants_v1';

function buildInitialMockMenus(): SysMenuNode[] {
  let sortDir = 10;
  return APP_MODULES.map((mod) => {
    const dirId = `menu:dir:${mod.id}`;
    const pages: SysMenuNode[] = [];
    let sortPage = 10;
    const pushLeaf = (leaf: {
      key: string;
      label: string;
      path: string;
      icon?: string;
      featureKey?: string;
    }) => {
      const pageId = `menu:page:${leaf.key}`;
      const prefix = `${mod.id}:${leaf.key}`;
      const buttons: SysMenuNode[] = [
        {
          id: `menu:btn:${leaf.key}:view`,
          parentId: pageId,
          menuKey: `${leaf.key}_view`,
          menuType: 'F',
          title: '查看列表',
          path: '',
          component: '',
          icon: '',
          perms: `${prefix}:view`,
          featureKey: leaf.featureKey || mod.featureKey || '',
          sortOrder: 10,
          visible: false,
          status: 'active',
          isSystem: true,
        },
        {
          id: `menu:btn:${leaf.key}:create`,
          parentId: pageId,
          menuKey: `${leaf.key}_create`,
          menuType: 'F',
          title: '新建记录',
          path: '',
          component: '',
          icon: '',
          perms: `${prefix}:create`,
          featureKey: leaf.featureKey || mod.featureKey || '',
          sortOrder: 20,
          visible: false,
          status: 'active',
          isSystem: true,
        },
        {
          id: `menu:btn:${leaf.key}:export`,
          parentId: pageId,
          menuKey: `${leaf.key}_export`,
          menuType: 'F',
          title: '导出台账',
          path: '',
          component: '',
          icon: '',
          perms: 'data:export',
          featureKey: leaf.featureKey || mod.featureKey || '',
          sortOrder: 30,
          visible: false,
          status: 'active',
          isSystem: false,
        },
      ];
      if (mod.id === 'crm' || mod.id === 'basics' || mod.id === 'sales') {
        buttons.push({
          id: `menu:btn:${leaf.key}:unmaskPhone`,
          parentId: pageId,
          menuKey: `${leaf.key}_unmask_phone`,
          menuType: 'F',
          title: '查看手机明文',
          path: '',
          component: '',
          icon: '',
          perms: 'field:unmaskPhone',
          featureKey: leaf.featureKey || mod.featureKey || '',
          sortOrder: 40,
          visible: false,
          status: 'active',
          isSystem: true,
        });
      }
      if (mod.id === 'commerce' || mod.id === 'sales' || mod.id === 'analytics') {
        buttons.push({
          id: `menu:btn:${leaf.key}:unmaskAmount`,
          parentId: pageId,
          menuKey: `${leaf.key}_unmask_amount`,
          menuType: 'F',
          title: '查看金额明文',
          path: '',
          component: '',
          icon: '',
          perms: 'field:unmaskAmount',
          featureKey: leaf.featureKey || mod.featureKey || '',
          sortOrder: 50,
          visible: false,
          status: 'active',
          isSystem: true,
        });
      }
      pages.push({
        id: pageId,
        parentId: dirId,
        menuKey: leaf.key,
        menuType: 'C',
        title: leaf.label,
        path: leaf.path,
        component: `${mod.id}/${leaf.key}`,
        icon: leaf.icon || 'FileCode2',
        perms: `${prefix}:view`,
        featureKey: leaf.featureKey || mod.featureKey || '',
        sortOrder: sortPage,
        visible: leaf.key !== 'lx_info_release',
        status: 'active',
        isSystem: true,
        children: buttons,
      });
      sortPage += 10;
    };
    for (const node of mod.sidebar) {
      if (isNavGroup(node)) {
        node.children.forEach(pushLeaf);
      } else {
        pushLeaf(node);
      }
    }
    const dirNode: SysMenuNode = {
      id: dirId,
      parentId: null,
      menuKey: mod.id,
      menuType: 'M',
      title: mod.name,
      path: mod.defaultPath,
      component: '',
      icon: mod.icon,
      perms: `${mod.id}:access`,
      featureKey: mod.featureKey || '',
      sortOrder: sortDir,
      visible: true,
      status: 'active',
      isSystem: true,
      children: pages,
    };
    sortDir += 10;
    return dirNode;
  });
}

function loadMockMenus(): SysMenuNode[] {
  try {
    const raw = localStorage.getItem(MOCK_MENUS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SysMenuNode[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  const initial = buildInitialMockMenus();
  try {
    localStorage.setItem(MOCK_MENUS_KEY, JSON.stringify(initial));
  } catch {
    // ignore
  }
  return initial;
}

function saveMockMenus(tree: SysMenuNode[]): void {
  try {
    localStorage.setItem(MOCK_MENUS_KEY, JSON.stringify(tree));
  } catch {
    // ignore
  }
}

function removeMenuNode(nodes: SysMenuNode[], id: string): SysMenuNode[] {
  return nodes
    .filter((n) => n.id !== id)
    .map((n) => ({
      ...n,
      children: n.children ? removeMenuNode(n.children, id) : undefined,
    }));
}

function insertMenuNode(
  nodes: SysMenuNode[],
  parentId: string | null,
  item: SysMenuNode
): SysMenuNode[] {
  if (!parentId) return [...nodes, item];
  return nodes.map((n) => {
    if (n.id === parentId) {
      return { ...n, children: [...(n.children || []), item] };
    }
    if (n.children?.length) {
      return { ...n, children: insertMenuNode(n.children, parentId, item) };
    }
    return n;
  });
}

function loadMockGrantMap(): Record<string, RoleMenuGrantSnapshot> {
  try {
    const raw = localStorage.getItem(MOCK_ROLE_GRANTS_KEY);
    if (raw) return JSON.parse(raw) as Record<string, RoleMenuGrantSnapshot>;
  } catch {
    // ignore
  }
  return {};
}

export async function listAdminMenus(params?: {
  keyword?: string;
  menuType?: SysMenuType | 'ALL';
  status?: 'active' | 'disabled' | 'ALL';
}): Promise<SysMenuListResponse> {
  if (API_MODE === 'mock') {
    const tree = loadMockMenus();
    const flat = flattenMenuTree(tree);
    return { tree, flat, total: flat.length };
  }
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
  if (API_MODE === 'mock') {
    const tree = loadMockMenus();
    const created: SysMenuNode = {
      id: `menu:custom:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      parentId: payload.parentId || null,
      menuKey: payload.menuKey,
      menuType: payload.menuType,
      title: payload.title,
      path: payload.path || '',
      component: payload.component || '',
      icon: payload.icon || '',
      perms: payload.perms || '',
      featureKey: payload.featureKey || '',
      sortOrder: payload.sortOrder ?? 10,
      visible: payload.visible ?? true,
      status: payload.status || 'active',
      isSystem: false,
      updatedAt: new Date().toISOString(),
    };
    const nextTree = insertMenuNode(tree, created.parentId, created);
    saveMockMenus(nextTree);
    return created;
  }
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
  if (API_MODE === 'mock') {
    const tree = loadMockMenus();
    const flat = flattenMenuTree(tree);
    const existing = flat.find((n) => n.id === id);
    if (!existing) throw new Error('菜单节点不存在');
    const updated: SysMenuNode = {
      ...existing,
      ...payload,
      parentId: payload.parentId !== undefined ? payload.parentId : existing.parentId,
      updatedAt: new Date().toISOString(),
    };
    let nextTree: SysMenuNode[];
    if (payload.parentId !== undefined && payload.parentId !== existing.parentId) {
      const pruned = removeMenuNode(tree, id);
      nextTree = insertMenuNode(pruned, updated.parentId, updated);
    } else {
      const replace = (list: SysMenuNode[]): SysMenuNode[] =>
        list.map((n) =>
          n.id === id
            ? { ...updated, children: n.children }
            : { ...n, children: n.children ? replace(n.children) : undefined }
        );
      nextTree = replace(tree);
    }
    saveMockMenus(nextTree);
    return updated;
  }
  const res = await request<SysMenuNode>(ADMIN_FOUNDATION_ENDPOINTS.menuById(id), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function deleteAdminMenu(id: string): Promise<void> {
  if (API_MODE === 'mock') {
    const tree = loadMockMenus();
    saveMockMenus(removeMenuNode(tree, id));
    return;
  }
  await request<unknown>(ADMIN_FOUNDATION_ENDPOINTS.menuById(id), {
    method: 'DELETE',
  });
}

export async function getRoleMenuGrants(roleId: string): Promise<RoleMenuGrantSnapshot> {
  if (API_MODE === 'mock') {
    const saved = loadMockGrantMap()[roleId];
    if (saved) return saved;
    const flat = flattenMenuTree(loadMockMenus());
    const metaRole = INITIAL_ADMIN_ROLES.find((r) => r.id === roleId || r.code === roleId);
    const sig = `${roleId} ${metaRole?.code || ''} ${metaRole?.name || ''} ${metaRole?.scope || ''}`.toLowerCase();
    const isAdmin =
      sig.includes('sys_admin') ||
      sig.includes('role_gm') ||
      sig.includes('总经理') ||
      sig.includes('admin');
    const isSalesDir = sig.includes('sales_dir') || sig.includes('销售总监');
    const isMgr =
      sig.includes('_mgr') ||
      sig.includes('经理') ||
      sig.includes('组长') ||
      sig.includes('_lead');
    const isFinance =
      sig.includes('finance') ||
      sig.includes('财务') ||
      sig.includes('出纳') ||
      sig.includes('cashier');
    const isCommerce = sig.includes('commerce') || sig.includes('商务') || sig.includes('采购');
    const isPresales = sig.includes('presales') || sig.includes('售前');
    const isDelivery = sig.includes('delivery') || sig.includes('售后') || sig.includes('交付');

    const allowedDirs = new Set<string>(['synergy', 'workflow-center']);
    if (isAdmin) {
      APP_MODULES.forEach((m) => allowedDirs.add(m.id));
    } else if (isSalesDir) {
      ['basics', 'sales', 'commerce', 'operation', 'analytics', 'crm'].forEach((k) =>
        allowedDirs.add(k)
      );
    } else if (isFinance) {
      ['commerce', 'operation', 'analytics'].forEach((k) => allowedDirs.add(k));
    } else if (isCommerce) {
      ['basics', 'commerce', 'operation'].forEach((k) => allowedDirs.add(k));
    } else if (isPresales) {
      ['basics', 'sales', 'consign', 'crm'].forEach((k) => allowedDirs.add(k));
    } else if (isDelivery) {
      ['basics', 'consign', 'operation'].forEach((k) => allowedDirs.add(k));
    } else if (isMgr) {
      ['basics', 'sales', 'analytics', 'crm'].forEach((k) => allowedDirs.add(k));
    } else {
      ['basics', 'sales', 'crm'].forEach((k) => allowedDirs.add(k));
    }

    const grantedIds: string[] = [];
    const actionPerms = new Set<string>();
    const tree = loadMockMenus();
    for (const dir of tree) {
      if (!allowedDirs.has(dir.menuKey)) continue;
      grantedIds.push(dir.id);
      const dirPages = dir.children || [];
      const pageLimit =
        isAdmin || isSalesDir
          ? dirPages.length
          : isMgr || isFinance || isCommerce
          ? Math.max(1, Math.ceil(dirPages.length * 0.85))
          : Math.max(1, Math.ceil(dirPages.length * 0.65));

      for (const page of dirPages.slice(0, pageLimit)) {
        grantedIds.push(page.id);
        for (const btn of page.children || []) {
          const isSens =
            btn.perms === 'data:export' ||
            btn.perms === 'field:unmaskPhone' ||
            btn.perms === 'field:unmaskAmount' ||
            btn.perms === 'data:batchDelete';
          const allowSens =
            isAdmin ||
            (isSalesDir && btn.perms !== 'data:batchDelete') ||
            ((isFinance || isCommerce) &&
              (btn.perms === 'data:export' || btn.perms === 'field:unmaskAmount')) ||
            (isMgr && btn.perms === 'field:unmaskPhone');
          if (!isSens || allowSens) {
            grantedIds.push(btn.id);
            if (btn.perms) actionPerms.add(btn.perms);
          }
        }
      }
    }
    if (isAdmin) {
      actionPerms.add('data:download');
      actionPerms.add('data:batchDelete');
    } else if (isSalesDir || isFinance || isCommerce) {
      actionPerms.add('data:download');
    }
    const deniedMenuKeys = flat
      .filter((n) => n.menuType !== 'F' && !grantedIds.includes(n.id))
      .map((n) => n.menuKey);
    return {
      roleId,
      roleCode: metaRole?.code || roleId.toUpperCase(),
      roleName: metaRole?.name || roleId,
      dataScope:
        isAdmin || isFinance
          ? 'ALL'
          : isSalesDir || isMgr
          ? 'DEPT_AND_SUB'
          : isPresales || isDelivery || isCommerce
          ? 'BUSINESS_RELATED'
          : 'SELF_ONLY',
      menuIds: grantedIds,
      deniedMenuKeys,
      actionPerms: Array.from(actionPerms),
    };
  }
  const res = await request<RoleMenuGrantSnapshot>(
    ADMIN_FOUNDATION_ENDPOINTS.roleMenuGrants(roleId)
  );
  return res.data;
}

export async function saveRoleMenuGrants(
  roleId: string,
  payload: SaveRoleMenuGrantsPayload
): Promise<RoleMenuGrantSnapshot> {
  if (API_MODE === 'mock') {
    const map = loadMockGrantMap();
    const next: RoleMenuGrantSnapshot = {
      roleId,
      roleCode: roleId.toUpperCase(),
      roleName: roleId,
      dataScope: payload.dataScope || 'DEPT_AND_SUB',
      menuIds: payload.menuIds,
      deniedMenuKeys: payload.deniedMenuKeys || [],
      actionPerms: payload.actionPerms || [],
      updatedAt: new Date().toISOString(),
    };
    map[roleId] = next;
    try {
      localStorage.setItem(MOCK_ROLE_GRANTS_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
    return next;
  }
  const res = await request<RoleMenuGrantSnapshot>(
    ADMIN_FOUNDATION_ENDPOINTS.roleMenuGrants(roleId),
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  return res.data;
}

const MOCK_POSTS_KEY = 'zhonganoa_mock_sys_posts_v1';

const DEFAULT_MOCK_POSTS: SysPostItem[] = [
  { id: 'post-1', code: 'POST_GM', name: '总经理', category: '管理序列', levelBand: 'M3', sortOrder: 10, memberCount: 1, status: 'active', remark: '企业经营总负责' },
  { id: 'post-2', code: 'POST_SALES_DIR', name: '销售总监', category: '管理序列', levelBand: 'M2–M3', sortOrder: 20, memberCount: 1, status: 'active', remark: '负责全销售体系业绩' },
  { id: 'post-3', code: 'POST_KA_MGR', name: '高级客户经理', category: '销售序列', levelBand: 'P7–P8', sortOrder: 30, memberCount: 3, status: 'active', remark: '政企与金融大客户攻坚' },
  { id: 'post-4', code: 'POST_SALES', name: '客户经理', category: '销售序列', levelBand: 'P5–P7', sortOrder: 40, memberCount: 6, status: 'active', remark: '商机拓展与续费跟进' },
  { id: 'post-5', code: 'POST_PRESALES', name: '售前架构师', category: '技术售前', levelBand: 'P6–P8', sortOrder: 50, memberCount: 3, status: 'active', remark: '方案设计、POC 与投标支撑' },
  { id: 'post-6', code: 'POST_DELIVERY', name: '高级交付工程师', category: '交付售后', levelBand: 'P6–P7', sortOrder: 60, memberCount: 3, status: 'active', remark: 'PMP 实施与验收交付' },
  { id: 'post-7', code: 'POST_BIZ_FIN', name: '商务财务主管', category: '商务财务', levelBand: 'P6–P7', sortOrder: 70, memberCount: 2, status: 'active', remark: '合同审核与开票回款' },
  { id: 'post-8', code: 'POST_OPS', name: '运维值班工程师', category: '交付售后', levelBand: 'P5–P6', sortOrder: 80, memberCount: 2, status: 'active', remark: 'MSP 工单响应与巡检' },
];

function loadMockPosts(): SysPostItem[] {
  try {
    const raw = localStorage.getItem(MOCK_POSTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SysPostItem[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return DEFAULT_MOCK_POSTS;
}

function saveMockPosts(items: SysPostItem[]): void {
  try {
    localStorage.setItem(MOCK_POSTS_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export async function listAdminPosts(params?: {
  keyword?: string;
  category?: string;
  status?: 'active' | 'disabled' | 'ALL';
}): Promise<SysPostItem[]> {
  if (API_MODE === 'mock') {
    return loadMockPosts();
  }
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
  if (API_MODE === 'mock') {
    const items = loadMockPosts();
    const created: SysPostItem = {
      id: `post-${Date.now()}`,
      code: payload.code,
      name: payload.name,
      category: payload.category,
      levelBand: payload.levelBand || '',
      sortOrder: payload.sortOrder ?? (items.length + 1) * 10,
      memberCount: 0,
      status: payload.status || 'active',
      remark: payload.remark || '',
      updatedAt: new Date().toISOString(),
    };
    saveMockPosts([...items, created]);
    return created;
  }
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
  if (API_MODE === 'mock') {
    const items = loadMockPosts();
    let target: SysPostItem | null = null;
    const next = items.map((item) => {
      if (item.id !== id) return item;
      target = { ...item, ...payload, updatedAt: new Date().toISOString() };
      return target;
    });
    if (!target) throw new Error('岗位不存在');
    saveMockPosts(next);
    return target;
  }
  const res = await request<SysPostItem>(ADMIN_FOUNDATION_ENDPOINTS.postById(id), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function deleteAdminPost(id: string): Promise<void> {
  if (API_MODE === 'mock') {
    saveMockPosts(loadMockPosts().filter((item) => item.id !== id));
    return;
  }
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
