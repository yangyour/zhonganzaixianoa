import { API_MODE, request } from '@/services/http';
import { INITIAL_ADMIN_ROLES } from '@/mock/adminData';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import type { DataScopeMode } from '@/types/oa';

/**
 * 组织架构、成员与角色管理双模 API（mock | remote）
 * 对接 Go 后端 /api/v1/admin/org/* 契约
 */
export const ORG_API_ENDPOINTS = {
  depts: '/admin/org/depts',
  deptById: (id: string) => `/admin/org/depts/${encodeURIComponent(id)}`,
  users: '/admin/org/users',
  userById: (id: string) => `/admin/org/users/${encodeURIComponent(id)}`,
  resetPassword: (id: string) => `/admin/org/users/${encodeURIComponent(id)}/reset-password`,
  handover: (id: string) => `/admin/org/users/${encodeURIComponent(id)}/handover`,
  roles: '/admin/org/roles',
  roleById: (id: string) => `/admin/org/roles/${encodeURIComponent(id)}`,
  roleMembers: (id: string) => `/admin/org/roles/${encodeURIComponent(id)}/members`,
} as const;

export interface OrgDeptNode {
  id: string;
  parentId: string | null;
  name: string;
  code: string;
  leaderId: string | null;
  leaderName: string;
  sortOrder: number;
  memberCount: number;
  directMemberCount: number;
  status: 'active' | 'disabled';
  children?: OrgDeptNode[];
}

export interface UpsertOrgDeptPayload {
  parentId: string | null;
  name: string;
  code?: string;
  leaderId?: string | null;
  leaderName?: string;
  sortOrder?: number;
  status?: 'active' | 'disabled';
}

export type OrgUserStatus = 'active' | 'disabled' | 'resigned';

export interface OrgUserItem {
  id: string;
  name: string;
  username: string;
  phone: string;
  email: string;
  deptId: string;
  deptName: string;
  title: string;
  roleIds: string[];
  roleNames: string[];
  primaryRole: string;
  managerId: string | null;
  managerName: string;
  dataScope: DataScopeMode;
  status: OrgUserStatus;
  joinDate?: string;
  resignDate?: string;
}

export interface OrgUserQuery {
  deptId?: string | null;
  includeSub?: boolean;
  status?: 'all' | 'active_group' | OrgUserStatus;
  keyword?: string;
  roleId?: string;
  page?: number;
  pageSize?: number;
}

export interface OrgUserListResult {
  items: OrgUserItem[];
  total: number;
  activeCount: number;
  disabledCount: number;
  resignedCount: number;
}

export interface CreateOrgUserPayload {
  name: string;
  username: string;
  phone: string;
  email?: string;
  deptId: string;
  title: string;
  roleIds: string[];
  managerId?: string | null;
  status?: OrgUserStatus;
  initialPassword?: string;
}

export interface UpdateOrgUserPayload {
  name?: string;
  phone?: string;
  email?: string;
  deptId?: string;
  title?: string;
  roleIds?: string[];
  managerId?: string | null;
  status?: OrgUserStatus;
  resignDate?: string;
}

export interface ResetPasswordResult {
  userId: string;
  username: string;
  temporaryPassword: string;
  mustChangeOnNextLogin: boolean;
  resetAt: string;
}

export type HandoverScopeKey =
  | 'customers'
  | 'opportunities'
  | 'contracts'
  | 'workOrders'
  | 'pendingWorkflows';

export interface OrgUserHandoverPayload {
  targetUserId: string;
  scopes: HandoverScopeKey[];
  freezeSourceAccount?: boolean;
  markResigned?: boolean;
  remark?: string;
}

export interface OrgUserHandoverResult {
  sourceUserId: string;
  targetUserId: string;
  transferredCounts: Record<HandoverScopeKey, number>;
  totalTransferred: number;
  completedAt: string;
}

export type OrgRoleGroup = '企业核心角色' | '系统角色' | (string & {});

export interface OrgRoleItem {
  id: string;
  code: string;
  name: string;
  group: OrgRoleGroup;
  dataScope: DataScopeMode;
  scopeLabel: string;
  memberIds: string[];
  memberCount: number;
  builtIn?: boolean;
}

export interface UpsertOrgRolePayload {
  name: string;
  code?: string;
  group?: OrgRoleGroup;
  dataScope: DataScopeMode;
}

export interface DataScopeMeta {
  code: DataScopeMode;
  label: string;
  tone: 'brand' | 'indigo' | 'cyan' | 'slate';
}

export const DATA_SCOPE_META: Record<DataScopeMode, DataScopeMeta> = {
  ALL: { code: 'ALL', label: '全公司', tone: 'brand' },
  DEPT_AND_SUB: { code: 'DEPT_AND_SUB', label: '本部门及下级', tone: 'indigo' },
  BUSINESS_RELATED: { code: 'BUSINESS_RELATED', label: '业务关联', tone: 'cyan' },
  SELF_ONLY: { code: 'SELF_ONLY', label: '仅本人', tone: 'slate' },
};

export const DATA_SCOPE_OPTIONS: DataScopeMeta[] = [
  DATA_SCOPE_META.ALL,
  DATA_SCOPE_META.DEPT_AND_SUB,
  DATA_SCOPE_META.BUSINESS_RELATED,
  DATA_SCOPE_META.SELF_ONLY,
];

export const HANDOVER_SCOPE_OPTIONS: { key: HandoverScopeKey; label: string }[] = [
  { key: 'customers', label: '负责客户' },
  { key: 'opportunities', label: '在途商机' },
  { key: 'contracts', label: '销售与采购合同' },
  { key: 'pendingWorkflows', label: '待办审批流程' },
  { key: 'workOrders', label: '交付与售后工单' },
];

// ============================================================================
// 树形结构通用工具函数（供全站组织架构组件复用）
// ============================================================================

export function flattenDeptTree(nodes: OrgDeptNode[]): OrgDeptNode[] {
  const result: OrgDeptNode[] = [];
  const walk = (list: OrgDeptNode[]) => {
    for (const item of list) {
      result.push(item);
      if (item.children && item.children.length > 0) {
        walk(item.children);
      }
    }
  };
  walk(nodes);
  return result;
}

export function findDeptById(nodes: OrgDeptNode[], id: string | null | undefined): OrgDeptNode | undefined {
  if (!id) return undefined;
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.children?.length) {
      const found = findDeptById(node.children, id);
      if (found) return found;
    }
  }
  return undefined;
}

export function collectDescendantDeptIds(nodes: OrgDeptNode[], targetId: string): Set<string> {
  const ids = new Set<string>();
  const target = findDeptById(nodes, targetId);
  if (!target) {
    ids.add(targetId);
    return ids;
  }
  const walk = (node: OrgDeptNode) => {
    ids.add(node.id);
    if (node.children?.length) {
      node.children.forEach(walk);
    }
  };
  walk(target);
  return ids;
}

export function getDeptPathNames(nodes: OrgDeptNode[], targetId: string): string[] {
  const dfs = (list: OrgDeptNode[], trail: string[]): string[] | null => {
    for (const node of list) {
      const next = [...trail, node.name];
      if (node.id === targetId) return next;
      if (node.children?.length) {
        const res = dfs(node.children, next);
        if (res) return res;
      }
    }
    return null;
  };
  return dfs(nodes, []) || [];
}

export function normalizeDeptTree(raw: OrgDeptNode[]): OrgDeptNode[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const hasNestedChildren = raw.some((item) => Array.isArray(item.children) && item.children.length > 0);
  const flat: OrgDeptNode[] = hasNestedChildren
    ? flattenDeptTree(raw).map((n) => ({ ...n, children: [] }))
    : raw.map((n) => ({ ...n, children: [] }));

  const map = new Map<string, OrgDeptNode>();
  flat.forEach((node) => {
    map.set(node.id, {
      ...node,
      parentId: node.parentId || null,
      code: node.code || node.id.toUpperCase(),
      leaderId: node.leaderId ?? null,
      leaderName: node.leaderName || '',
      sortOrder: Number.isFinite(node.sortOrder) ? node.sortOrder : 0,
      memberCount: Number.isFinite(node.memberCount) ? node.memberCount : 0,
      directMemberCount: Number.isFinite(node.directMemberCount)
        ? node.directMemberCount
        : Number.isFinite(node.memberCount)
        ? node.memberCount
        : 0,
      status: node.status || 'active',
      children: [],
    });
  });

  const roots: OrgDeptNode[] = [];
  map.forEach((node) => {
    if (node.parentId && map.has(node.parentId) && node.parentId !== node.id) {
      map.get(node.parentId)!.children!.push(node);
    } else {
      roots.push(node);
    }
  });

  const sortTree = (list: OrgDeptNode[]) => {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'));
    list.forEach((item) => {
      if (item.children?.length) {
        sortTree(item.children);
      } else {
        delete item.children;
      }
    });
  };
  sortTree(roots);
  return roots;
}

// ============================================================================
// Mock 模式本地状态仓（自动统计树人数与角色关联，刷新不丢失）
// ============================================================================

const MOCK_STORAGE_KEY = 'zhonganoa_fe2_org_store_v1';

interface MockOrgState {
  depts: Omit<OrgDeptNode, 'children' | 'memberCount' | 'directMemberCount'>[];
  users: OrgUserItem[];
  roles: OrgRoleItem[];
}

function mapLegacyScopeToMode(scopeText: string): DataScopeMode {
  if (scopeText.includes('全公司') || scopeText.includes('全销售')) return 'ALL';
  if (
    scopeText.includes('部门') ||
    scopeText.includes('小组') ||
    scopeText.includes('中心') ||
    scopeText.includes('技术售前') ||
    scopeText.includes('交付组') ||
    scopeText.includes('财务部')
  ) {
    return 'DEPT_AND_SUB';
  }
  if (
    scopeText.includes('协同') ||
    scopeText.includes('关联') ||
    scopeText.includes('支撑') ||
    scopeText.includes('工单') ||
    scopeText.includes('大区') ||
    scopeText.includes('核销') ||
    scopeText.includes('流水') ||
    scopeText.includes('续费') ||
    scopeText.includes('研发')
  ) {
    return 'BUSINESS_RELATED';
  }
  return 'SELF_ONLY';
}

function buildSeedMockState(): MockOrgState {
  const depts: MockOrgState['depts'] = [
    { id: 'org-root', parentId: null, name: '企业总部', code: 'ORG_HQ', leaderId: 'u-admin', leaderName: '向望俊', sortOrder: 1, status: 'active' },
    { id: 'org-exec', parentId: 'org-root', name: '总经办 / 战略运营中心', code: 'DEPT_EXEC', leaderId: 'u-admin', leaderName: '向望俊', sortOrder: 10, status: 'active' },
    { id: 'org-sales1', parentId: 'org-root', name: '销售一部（政企与制造）', code: 'DEPT_SALES_1', leaderId: 'u-director', leaderName: '陈志远', sortOrder: 20, status: 'active' },
    { id: 'org-sales1-gov', parentId: 'org-sales1', name: '政企大客户一组', code: 'TEAM_SALES_GOV', leaderId: 'u-sales', leaderName: '王海洋', sortOrder: 21, status: 'active' },
    { id: 'org-sales1-mfg', parentId: 'org-sales1', name: '智能制造二组', code: 'TEAM_SALES_MFG', leaderId: 'u-sales_peer', leaderName: '方明', sortOrder: 22, status: 'active' },
    { id: 'org-sales2', parentId: 'org-root', name: '销售二部（金融与大客户）', code: 'DEPT_SALES_2', leaderId: 'u4', leaderName: '刘思远', sortOrder: 30, status: 'active' },
    { id: 'org-presales', parentId: 'org-root', name: '技术售前与解决方案部', code: 'DEPT_PRESALES', leaderId: 'u-presales', leaderName: '李嘉豪', sortOrder: 40, status: 'active' },
    { id: 'org-presales-sec', parentId: 'org-presales', name: '安全架构组', code: 'TEAM_PRE_SEC', leaderId: 'u-presales', leaderName: '李嘉豪', sortOrder: 41, status: 'active' },
    { id: 'org-presales-sol', parentId: 'org-presales', name: '行业方案组', code: 'TEAM_PRE_SOL', leaderId: 'u6', leaderName: '周宇航', sortOrder: 42, status: 'active' },
    { id: 'org-commerce', parentId: 'org-root', name: '商务与供应链部', code: 'DEPT_COMMERCE', leaderId: 'u7', leaderName: '周明辉', sortOrder: 50, status: 'active' },
    { id: 'org-commerce-pur', parentId: 'org-commerce', name: '采购供应组', code: 'TEAM_PURCHASE', leaderId: 'u9', leaderName: '张敏', sortOrder: 51, status: 'active' },
    { id: 'org-delivery', parentId: 'org-root', name: '交付工程与售后服务中心', code: 'DEPT_DELIVERY', leaderId: 'u10', leaderName: '赵建国', sortOrder: 60, status: 'active' },
    { id: 'org-delivery-msp', parentId: 'org-delivery', name: '400 与 MSP 运维组', code: 'TEAM_MSP', leaderId: 'u11', leaderName: '何志伟', sortOrder: 61, status: 'active' },
    { id: 'org-finance', parentId: 'org-root', name: '财务与综合管理部', code: 'DEPT_FINANCE', leaderId: 'u-finance', leaderName: '孙晓梅', sortOrder: 70, status: 'active' },
    { id: 'org-rd', parentId: 'org-root', name: '数字化与软件研发部', code: 'DEPT_RD', leaderId: 'u-rd1', leaderName: '唐文亭', sortOrder: 80, status: 'active' },
  ];

  const deptByName = new Map(depts.map((d) => [d.name, d]));

  const roleIdByLegacyRole: Record<string, string[]> = {
    超级管理员: ['r1'],
    销售主管: ['r2', 'r3'],
    销售专员: ['r5'],
    售前主管: ['r6'],
    售前工程师: ['r8'],
    商务主管: ['r9'],
    商务专员: ['r10'],
    采购专员: ['r11'],
    交付主管: ['r12'],
    售后工程师: ['r14'],
    经营专员: ['r19'],
    财务主管: ['r15'],
  };

  const roleNameMap = new Map(INITIAL_ADMIN_ROLES.map((r) => [r.id, r.name]));

  const deptOverrideByUserId: Record<string, string> = {
    'u-sales': 'org-sales1-gov',
    'u-sales_peer': 'org-sales1-mfg',
    u6: 'org-presales-sol',
    u9: 'org-commerce-pur',
    u11: 'org-delivery-msp',
  };

  const idByName = new Map<string, string>();
  ORG_EMPLOYEES.forEach((e) => idByName.set(e.name, e.id));

  const seededFromBusiness: OrgUserItem[] = ORG_EMPLOYEES.map((emp, idx) => {
    const deptId = deptOverrideByUserId[emp.id] || deptByName.get(emp.dept)?.id || 'org-exec';
    const deptObj = depts.find((d) => d.id === deptId)!;
    const roleIds = roleIdByLegacyRole[emp.role] || ['r5'];
    const roleNames = roleIds.map((rid) => roleNameMap.get(rid) || emp.role);
    const managerId = emp.manager && emp.manager !== '-' ? idByName.get(emp.manager) || null : null;
    const status: OrgUserStatus = emp.status === '已离职' ? 'resigned' : 'active';
    return {
      id: emp.id,
      name: emp.name,
      username: emp.username,
      phone: emp.phone,
      email: `${emp.username}@zhonganoa.cn`,
      deptId,
      deptName: deptObj.name,
      title: emp.title,
      roleIds,
      roleNames,
      primaryRole: roleNames[0] || emp.role,
      managerId,
      managerName: emp.manager && emp.manager !== '-' ? emp.manager : '',
      dataScope: mapLegacyScopeToMode(emp.dataScope),
      status,
      joinDate: `2024-0${(idx % 9) + 1}-15`,
      resignDate: status === 'resigned' ? '2026-10-31' : undefined,
    };
  });

  const extraStaff: OrgUserItem[] = [
    {
      id: 'u-sales-lead',
      name: '许嘉诚',
      username: 'xujiacheng',
      phone: '13823110945',
      email: 'xujiacheng@zhonganoa.cn',
      deptId: 'org-sales1-gov',
      deptName: '政企大客户一组',
      title: '政企销售组长',
      roleIds: ['r4'],
      roleNames: ['销售组长'],
      primaryRole: '销售组长',
      managerId: 'u-director',
      managerName: '陈志远',
      dataScope: 'DEPT_AND_SUB',
      status: 'active',
      joinDate: '2024-05-12',
    },
    {
      id: 'u-presales-lead',
      name: '沈逸飞',
      username: 'shenyifei',
      phone: '13798442016',
      email: 'shenyifei@zhonganoa.cn',
      deptId: 'org-presales-sec',
      deptName: '安全架构组',
      title: '售前方案组长',
      roleIds: ['r7'],
      roleNames: ['售前组长'],
      primaryRole: '售前组长',
      managerId: 'u-presales',
      managerName: '李嘉豪',
      dataScope: 'DEPT_AND_SUB',
      status: 'active',
      joinDate: '2024-07-08',
    },
    {
      id: 'u-delivery-lead',
      name: '陆志华',
      username: 'luzhihua',
      phone: '17688920423',
      email: 'luzhihua@zhonganoa.cn',
      deptId: 'org-delivery-msp',
      deptName: '400 与 MSP 运维组',
      title: '交付实施组长',
      roleIds: ['r13'],
      roleNames: ['售后组长'],
      primaryRole: '售后组长',
      managerId: 'u10',
      managerName: '赵建国',
      dataScope: 'DEPT_AND_SUB',
      status: 'active',
      joinDate: '2024-08-19',
    },
    {
      id: 'u-fin-lead',
      name: '李翠蛾',
      username: 'licuie',
      phone: '15012777859',
      email: 'licuie@zhonganoa.cn',
      deptId: 'org-finance',
      deptName: '财务与综合管理部',
      title: '总账会计组长',
      roleIds: ['r16', 'r17'],
      roleNames: ['财务组长', '财务职员'],
      primaryRole: '财务组长',
      managerId: 'u-finance',
      managerName: '孙晓梅',
      dataScope: 'DEPT_AND_SUB',
      status: 'active',
      joinDate: '2023-11-01',
    },
    {
      id: 'u-cashier',
      name: '赖柳珊',
      username: 'lailiushan',
      phone: '15710838086',
      email: 'lailiushan@zhonganoa.cn',
      deptId: 'org-finance',
      deptName: '财务与综合管理部',
      title: '资金出纳专员',
      roleIds: ['r18'],
      roleNames: ['出纳职员'],
      primaryRole: '出纳职员',
      managerId: 'u-finance',
      managerName: '孙晓梅',
      dataScope: 'BUSINESS_RELATED',
      status: 'active',
      joinDate: '2024-03-18',
    },
    {
      id: 'u-rd1',
      name: '唐文亭',
      username: 'tangwenting',
      phone: '13265821888',
      email: 'tangwenting@zhonganoa.cn',
      deptId: 'org-rd',
      deptName: '数字化与软件研发部',
      title: '平台架构师',
      roleIds: ['r20'],
      roleNames: ['技术开发'],
      primaryRole: '技术开发',
      managerId: 'u-admin',
      managerName: '向望俊',
      dataScope: 'ALL',
      status: 'active',
      joinDate: '2024-02-01',
    },
    {
      id: 'u-rd2',
      name: '刘文波',
      username: 'liuwenbo',
      phone: '17521696288',
      email: 'liuwenbo@zhonganoa.cn',
      deptId: 'org-rd',
      deptName: '数字化与软件研发部',
      title: '全栈开发工程师',
      roleIds: ['r20'],
      roleNames: ['技术开发'],
      primaryRole: '技术开发',
      managerId: 'u-rd1',
      managerName: '唐文亭',
      dataScope: 'BUSINESS_RELATED',
      status: 'disabled',
      joinDate: '2025-04-02',
    },
    {
      id: 'res-2',
      name: '李浩然',
      username: 'lihaoran',
      phone: '13922410982',
      email: 'lihaoran@zhonganoa.cn',
      deptId: 'org-delivery',
      deptName: '交付工程与售后服务中心',
      title: '实施工程师',
      roleIds: ['r14'],
      roleNames: ['售后职员'],
      primaryRole: '售后职员',
      managerId: 'u10',
      managerName: '赵建国',
      dataScope: 'SELF_ONLY',
      status: 'resigned',
      joinDate: '2024-04-10',
      resignDate: '2026-11-15',
    },
  ];

  const users = [...seededFromBusiness, ...extraStaff];

  const roles: OrgRoleItem[] = INITIAL_ADMIN_ROLES.map((item) => {
    const scopeMode = mapLegacyScopeToMode(item.scope);
    const memberIds = users
      .filter((u) => u.status !== 'resigned' && u.roleIds.includes(item.id))
      .map((u) => u.id);
    return {
      id: item.id,
      code: item.code,
      name: item.name,
      group: item.group,
      dataScope: scopeMode,
      scopeLabel: DATA_SCOPE_META[scopeMode].label,
      memberIds,
      memberCount: memberIds.length,
      builtIn: item.id === 'r1' || item.id === 'r20',
    };
  });

  return { depts, users, roles };
}

function loadMockState(): MockOrgState {
  try {
    const raw = window.localStorage.getItem(MOCK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockOrgState;
      if (Array.isArray(parsed.depts) && Array.isArray(parsed.users) && Array.isArray(parsed.roles)) {
        return parsed;
      }
    }
  } catch {
    // 忽略损坏缓存，回退至种子数据
  }
  const seed = buildSeedMockState();
  saveMockState(seed);
  return seed;
}

function saveMockState(state: MockOrgState) {
  try {
    window.localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 忽略存储配额限制
  }
}

function buildComputedMockDeptTree(state: MockOrgState): OrgDeptNode[] {
  const directCountMap = new Map<string, number>();
  for (const user of state.users) {
    if (user.status === 'resigned') continue;
    directCountMap.set(user.deptId, (directCountMap.get(user.deptId) || 0) + 1);
  }

  const userNameMap = new Map(state.users.map((u) => [u.id, u.name]));

  const nodes: OrgDeptNode[] = state.depts.map((d) => ({
    ...d,
    leaderName: d.leaderId ? userNameMap.get(d.leaderId) || d.leaderName : '',
    directMemberCount: directCountMap.get(d.id) || 0,
    memberCount: directCountMap.get(d.id) || 0,
  }));

  const tree = normalizeDeptTree(nodes);

  const rollup = (node: OrgDeptNode): number => {
    let total = node.directMemberCount;
    if (node.children?.length) {
      for (const child of node.children) {
        total += rollup(child);
      }
    }
    node.memberCount = total;
    return total;
  };
  tree.forEach(rollup);
  return tree;
}

function syncRoleDerivedFields(state: MockOrgState): MockOrgState {
  const roleMap = new Map(state.roles.map((r) => [r.id, r]));
  const deptMap = new Map(state.depts.map((d) => [d.id, d]));
  const userMap = new Map(state.users.map((u) => [u.id, u]));

  const nextUsers = state.users.map((user) => {
    const validRoleIds = user.roleIds.filter((rid) => roleMap.has(rid));
    const roleNames = validRoleIds.map((rid) => roleMap.get(rid)!.name);
    const deptName = deptMap.get(user.deptId)?.name || user.deptName;
    const managerName = user.managerId ? userMap.get(user.managerId)?.name || user.managerName : '';
    return {
      ...user,
      deptName,
      managerName,
      roleIds: validRoleIds,
      roleNames,
      primaryRole: roleNames[0] || user.primaryRole || '普通成员',
    };
  });

  const nextRoles = state.roles.map((role) => {
    const memberIds = nextUsers
      .filter((u) => u.status !== 'resigned' && u.roleIds.includes(role.id))
      .map((u) => u.id);
    return {
      ...role,
      scopeLabel: DATA_SCOPE_META[role.dataScope]?.label || '仅本人',
      memberIds,
      memberCount: memberIds.length,
    };
  });

  return {
    ...state,
    users: nextUsers,
    roles: nextRoles,
  };
}

// ============================================================================
// 1. 树形部门 CRUD API
// ============================================================================

export async function listOrgDepts(): Promise<OrgDeptNode[]> {
  if (API_MODE === 'remote') {
    const res = await request<OrgDeptNode[]>(ORG_API_ENDPOINTS.depts, { method: 'GET' });
    return normalizeDeptTree(res.data || []);
  }
  const state = loadMockState();
  return buildComputedMockDeptTree(state);
}

export async function createOrgDept(payload: UpsertOrgDeptPayload): Promise<OrgDeptNode> {
  if (API_MODE === 'remote') {
    const res = await request<OrgDeptNode>(ORG_API_ENDPOINTS.depts, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  const state = loadMockState();
  const siblings = state.depts.filter((d) => (d.parentId || null) === (payload.parentId || null));
  const maxSort = siblings.reduce((max, item) => Math.max(max, item.sortOrder), 0);
  const leader = payload.leaderId ? state.users.find((u) => u.id === payload.leaderId) : undefined;
  const newDept: MockOrgState['depts'][number] = {
    id: `dept-${Date.now()}`,
    parentId: payload.parentId || null,
    name: payload.name.trim(),
    code:
      payload.code?.trim().toUpperCase() ||
      `DEPT_${Date.now().toString().slice(-4)}`,
    leaderId: payload.leaderId ?? null,
    leaderName: leader?.name || payload.leaderName || '',
    sortOrder: payload.sortOrder ?? maxSort + 10,
    status: payload.status || 'active',
  };

  state.depts.push(newDept);
  saveMockState(state);

  return {
    ...newDept,
    memberCount: 0,
    directMemberCount: 0,
  };
}

export async function updateOrgDept(
  id: string,
  payload: Partial<UpsertOrgDeptPayload>
): Promise<OrgDeptNode> {
  if (API_MODE === 'remote') {
    const res = await request<OrgDeptNode>(ORG_API_ENDPOINTS.deptById(id), {
      method: 'PUT',
      body: JSON.stringify({ id, ...payload }),
    });
    return res.data;
  }

  const state = loadMockState();
  const tree = buildComputedMockDeptTree(state);
  const idx = state.depts.findIndex((d) => d.id === id);
  if (idx === -1) throw new Error('部门不存在');

  if (payload.parentId !== undefined && payload.parentId !== null) {
    const descendants = collectDescendantDeptIds(tree, id);
    if (descendants.has(payload.parentId)) {
      throw new Error('不能将部门移动至自身或下级部门下');
    }
  }

  const current = state.depts[idx];
  const nextLeaderId = payload.leaderId !== undefined ? payload.leaderId : current.leaderId;
  const leaderUser = nextLeaderId ? state.users.find((u) => u.id === nextLeaderId) : undefined;

  const updated = {
    ...current,
    parentId: payload.parentId !== undefined ? payload.parentId : current.parentId,
    name: payload.name !== undefined ? payload.name.trim() : current.name,
    code: payload.code !== undefined ? payload.code.trim().toUpperCase() : current.code,
    leaderId: nextLeaderId ?? null,
    leaderName: leaderUser?.name ?? (nextLeaderId ? payload.leaderName || current.leaderName : ''),
    sortOrder: payload.sortOrder !== undefined ? payload.sortOrder : current.sortOrder,
    status: payload.status !== undefined ? payload.status : current.status,
  };

  state.depts[idx] = updated;
  const synced = syncRoleDerivedFields(state);
  saveMockState(synced);

  const rebuilt = buildComputedMockDeptTree(synced);
  return findDeptById(rebuilt, id) || { ...updated, memberCount: 0, directMemberCount: 0 };
}

export async function deleteOrgDept(id: string): Promise<void> {
  if (API_MODE === 'remote') {
    await request<void>(ORG_API_ENDPOINTS.deptById(id), { method: 'DELETE' });
    return;
  }

  const state = loadMockState();
  const hasChild = state.depts.some((d) => d.parentId === id);
  if (hasChild) {
    throw new Error('请先删除或移出下级部门');
  }
  const hasMembers = state.users.some((u) => u.deptId === id && u.status !== 'resigned');
  if (hasMembers) {
    throw new Error('该部门下仍有在职成员，请先调岗后再删除');
  }

  state.depts = state.depts.filter((d) => d.id !== id);
  saveMockState(state);
}

export async function reorderOrgDept(
  dragId: string,
  targetId: string,
  position: 'inside' | 'before' | 'after'
): Promise<OrgDeptNode[]> {
  const currentTree = await listOrgDepts();
  const targetNode = findDeptById(currentTree, targetId);
  if (!targetNode) return currentTree;

  const descendants = collectDescendantDeptIds(currentTree, dragId);
  if (descendants.has(targetId)) {
    throw new Error('不能将部门拖拽至自身或下级部门下');
  }

  const nextParentId = position === 'inside' ? targetNode.id : targetNode.parentId;

  if (API_MODE === 'remote') {
    const flat = flattenDeptTree(currentTree);
    const siblings = flat
      .filter((d) => (d.parentId || null) === (nextParentId || null) && d.id !== dragId)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    let sortOrder = (siblings[siblings.length - 1]?.sortOrder || 0) + 10;
    if (position !== 'inside') {
      const targetIdx = siblings.findIndex((s) => s.id === targetId);
      const insertIdx = position === 'before' ? Math.max(0, targetIdx) : targetIdx + 1;
      const prevSort = insertIdx > 0 ? siblings[insertIdx - 1].sortOrder : 0;
      const nextSort = insertIdx < siblings.length ? siblings[insertIdx].sortOrder : prevSort + 20;
      sortOrder = Math.round((prevSort + nextSort) / 2);
    }

    await updateOrgDept(dragId, { parentId: nextParentId, sortOrder });
    return listOrgDepts();
  }

  const state = loadMockState();
  const dragEntry = state.depts.find((d) => d.id === dragId);
  if (!dragEntry) return currentTree;

  dragEntry.parentId = nextParentId;

  const siblings = state.depts
    .filter((d) => (d.parentId || null) === (nextParentId || null) && d.id !== dragId)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  if (position === 'inside') {
    siblings.push(dragEntry);
  } else {
    const targetIdx = siblings.findIndex((s) => s.id === targetId);
    const insertIdx = targetIdx === -1 ? siblings.length : position === 'before' ? targetIdx : targetIdx + 1;
    siblings.splice(insertIdx, 0, dragEntry);
  }

  siblings.forEach((sib, idx) => {
    sib.sortOrder = (idx + 1) * 10;
  });

  const synced = syncRoleDerivedFields(state);
  saveMockState(synced);
  return buildComputedMockDeptTree(synced);
}

export async function moveOrgDeptOrder(
  deptId: string,
  direction: 'up' | 'down'
): Promise<OrgDeptNode[]> {
  const tree = await listOrgDepts();
  const flat = flattenDeptTree(tree);
  const current = flat.find((d) => d.id === deptId);
  if (!current) return tree;

  const siblings = flat
    .filter((d) => (d.parentId || null) === (current.parentId || null))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'));

  const idx = siblings.findIndex((s) => s.id === deptId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx === -1 || swapIdx < 0 || swapIdx >= siblings.length) {
    return tree;
  }

  return reorderOrgDept(deptId, siblings[swapIdx].id, direction === 'up' ? 'before' : 'after');
}

// ============================================================================
// 2. 成员 CRUD、启停、调岗改上级、重置密码与工作交接 API
// ============================================================================

function normalizeDataScope(scope: unknown): DataScopeMode {
  if (
    scope === 'ALL' ||
    scope === 'DEPT_AND_SUB' ||
    scope === 'BUSINESS_RELATED' ||
    scope === 'SELF_ONLY'
  ) {
    return scope;
  }
  return 'SELF_ONLY';
}

function normalizeOrgUser(raw: Partial<OrgUserItem> & Record<string, unknown>): OrgUserItem {
  const roleIds = Array.isArray(raw.roleIds) ? raw.roleIds.map(String) : [];
  const rawRoleNames = Array.isArray(raw.roleNames)
    ? raw.roleNames.map(String).filter(Boolean)
    : [];
  const primaryRole =
    rawRoleNames[0] ||
    (typeof raw.primaryRole === 'string' ? raw.primaryRole.trim() : '') ||
    (typeof raw.roleName === 'string' ? raw.roleName.trim() : '');
  const roleNames = rawRoleNames.length > 0 ? rawRoleNames : primaryRole ? [primaryRole] : [];
  const rawStatus = raw.status;
  const status: OrgUserStatus =
    rawStatus === 'disabled' || rawStatus === 'resigned' ? rawStatus : 'active';
  const rawManagerId = raw.managerId ? String(raw.managerId).trim() : '';

  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    username: String(raw.username || ''),
    phone: String(raw.phone || ''),
    email: String(raw.email || ''),
    deptId: String(raw.deptId || ''),
    deptName: String(raw.deptName || ''),
    title: typeof raw.title === 'string' ? raw.title.trim() : '',
    roleIds,
    roleNames,
    primaryRole,
    managerId: rawManagerId || null,
    managerName: typeof raw.managerName === 'string' ? raw.managerName.trim() : '',
    dataScope: normalizeDataScope(raw.dataScope),
    status,
    joinDate: typeof raw.joinDate === 'string' ? raw.joinDate : undefined,
    resignDate: typeof raw.resignDate === 'string' ? raw.resignDate : undefined,
  };
}

function normalizeOrgRole(raw: Partial<OrgRoleItem> & Record<string, unknown>): OrgRoleItem {
  const dataScope = normalizeDataScope(raw.dataScope);
  const memberIds = Array.isArray(raw.memberIds) ? raw.memberIds.map(String) : [];
  const rawGroup =
    (typeof raw.group === 'string' && raw.group.trim()) ||
    (typeof raw.groupName === 'string' && raw.groupName.trim()) ||
    '企业核心角色';

  return {
    id: String(raw.id || ''),
    code: String(raw.code || raw.id || ''),
    name: String(raw.name || ''),
    group: rawGroup,
    dataScope,
    scopeLabel:
      (typeof raw.scopeLabel === 'string' && raw.scopeLabel.trim()) ||
      DATA_SCOPE_META[dataScope].label,
    memberIds,
    memberCount: typeof raw.memberCount === 'number' ? raw.memberCount : memberIds.length,
    builtIn: Boolean(raw.builtIn),
  };
}

export async function listOrgUsers(query: OrgUserQuery = {}): Promise<OrgUserListResult> {
  if (API_MODE === 'remote') {
    const params = new URLSearchParams();
    if (query.deptId) params.set('deptId', query.deptId);
    if (query.includeSub !== undefined) params.set('includeSub', String(query.includeSub));
    if (query.status && query.status !== 'all') params.set('status', query.status);
    if (query.keyword?.trim()) params.set('keyword', query.keyword.trim());
    if (query.roleId) params.set('roleId', query.roleId);
    if (query.page) params.set('page', String(query.page));
    if (query.pageSize) params.set('pageSize', String(query.pageSize));
    const qs = params.toString();
    const res = await request<OrgUserItem[] | OrgUserListResult>(
      `${ORG_API_ENDPOINTS.users}${qs ? `?${qs}` : ''}`,
      { method: 'GET' }
    );
    const data = res.data;
    const rawList = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
    const normalized = rawList.map((item) =>
      normalizeOrgUser(item as Partial<OrgUserItem> & Record<string, unknown>)
    );
    const nameById = new Map(normalized.map((u) => [u.id, u.name]));
    const items = normalized.map((u) => ({
      ...u,
      managerName: u.managerName || (u.managerId ? nameById.get(u.managerId) || '' : ''),
    }));
    const activeCount = items.filter((u) => u.status === 'active').length;
    const disabledCount = items.filter((u) => u.status === 'disabled').length;
    const resignedCount = items.filter((u) => u.status === 'resigned').length;
    return {
      items,
      total: Array.isArray(data) ? (res.meta?.total ?? items.length) : (data?.total ?? items.length),
      activeCount: !Array.isArray(data) && typeof data?.activeCount === 'number' ? data.activeCount : activeCount,
      disabledCount: !Array.isArray(data) && typeof data?.disabledCount === 'number' ? data.disabledCount : disabledCount,
      resignedCount: !Array.isArray(data) && typeof data?.resignedCount === 'number' ? data.resignedCount : resignedCount,
    };
  }

  const state = syncRoleDerivedFields(loadMockState());
  const tree = buildComputedMockDeptTree(state);
  const allUsers = state.users;

  const activeCount = allUsers.filter((u) => u.status === 'active').length;
  const disabledCount = allUsers.filter((u) => u.status === 'disabled').length;
  const resignedCount = allUsers.filter((u) => u.status === 'resigned').length;

  let filtered = allUsers;

  if (query.status === 'active_group') {
    filtered = filtered.filter((u) => u.status !== 'resigned');
  } else if (query.status && query.status !== 'all') {
    filtered = filtered.filter((u) => u.status === query.status);
  }

  if (query.deptId) {
    const includeSub = query.includeSub !== false;
    const deptIds = includeSub
      ? collectDescendantDeptIds(tree, query.deptId)
      : new Set([query.deptId]);
    filtered = filtered.filter((u) => deptIds.has(u.deptId));
  }

  if (query.roleId) {
    filtered = filtered.filter((u) => u.roleIds.includes(query.roleId!));
  }

  if (query.keyword?.trim()) {
    const kw = query.keyword.trim().toLowerCase();
    filtered = filtered.filter(
      (u) =>
        u.name.toLowerCase().includes(kw) ||
        u.username.toLowerCase().includes(kw) ||
        u.phone.includes(kw) ||
        u.deptName.toLowerCase().includes(kw) ||
        u.title.toLowerCase().includes(kw) ||
        u.roleNames.some((rn) => rn.toLowerCase().includes(kw))
    );
  }

  const total = filtered.length;
  if (query.page && query.pageSize) {
    const start = (query.page - 1) * query.pageSize;
    filtered = filtered.slice(start, start + query.pageSize);
  }

  return {
    items: filtered,
    total,
    activeCount,
    disabledCount,
    resignedCount,
  };
}

export async function createOrgUser(payload: CreateOrgUserPayload): Promise<OrgUserItem> {
  if (API_MODE === 'remote') {
    const res = await request<OrgUserItem>(ORG_API_ENDPOINTS.users, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return normalizeOrgUser(res.data as Partial<OrgUserItem> & Record<string, unknown>);
  }

  const state = loadMockState();
  const normalizedUsername = payload.username.trim();
  if (state.users.some((u) => u.username.toLowerCase() === normalizedUsername.toLowerCase())) {
    throw new Error(`账号 ${normalizedUsername} 已存在`);
  }

  const dept = state.depts.find((d) => d.id === payload.deptId) || state.depts[0];
  const manager = payload.managerId
    ? state.users.find((u) => u.id === payload.managerId)
    : undefined;
  const roleIds = payload.roleIds.length > 0 ? payload.roleIds : ['r5'];
  const roleNames = roleIds
    .map((rid) => state.roles.find((r) => r.id === rid)?.name)
    .filter((v): v is string => Boolean(v));

  const primaryRoleObj = state.roles.find((r) => r.id === roleIds[0]);

  const created: OrgUserItem = {
    id: `u-${Date.now()}`,
    name: payload.name.trim(),
    username: normalizedUsername,
    phone: payload.phone.trim() || '13800138000',
    email: payload.email?.trim() || `${normalizedUsername}@zhonganoa.cn`,
    deptId: dept.id,
    deptName: dept.name,
    title: payload.title.trim() || roleNames[0] || '职员',
    roleIds,
    roleNames,
    primaryRole: roleNames[0] || '销售职员',
    managerId: manager?.id ?? null,
    managerName: manager?.name ?? '',
    dataScope: primaryRoleObj?.dataScope || 'SELF_ONLY',
    status: payload.status || 'active',
    joinDate: new Date().toISOString().slice(0, 10),
  };

  state.users.unshift(created);
  const synced = syncRoleDerivedFields(state);
  saveMockState(synced);
  return synced.users.find((u) => u.id === created.id) || created;
}

export async function updateOrgUser(
  id: string,
  payload: UpdateOrgUserPayload
): Promise<OrgUserItem> {
  if (API_MODE === 'remote') {
    const res = await request<OrgUserItem>(ORG_API_ENDPOINTS.userById(id), {
      method: 'PUT',
      body: JSON.stringify({ id, ...payload }),
    });
    return normalizeOrgUser(res.data as Partial<OrgUserItem> & Record<string, unknown>);
  }

  const state = loadMockState();
  const idx = state.users.findIndex((u) => u.id === id);
  if (idx === -1) throw new Error('成员不存在');

  if (payload.managerId && payload.managerId === id) {
    throw new Error('直属上级不能设置为本人');
  }

  const current = state.users[idx];
  const nextDeptId = payload.deptId ?? current.deptId;
  const nextDept = state.depts.find((d) => d.id === nextDeptId);
  const nextManagerId = payload.managerId !== undefined ? payload.managerId : current.managerId;
  const nextManager = nextManagerId ? state.users.find((u) => u.id === nextManagerId) : undefined;
  const nextRoleIds = payload.roleIds !== undefined ? payload.roleIds : current.roleIds;
  const nextStatus = payload.status ?? current.status;
  const primaryRoleObj = state.roles.find((r) => r.id === nextRoleIds[0]);

  state.users[idx] = {
    ...current,
    name: payload.name !== undefined ? payload.name.trim() : current.name,
    phone: payload.phone !== undefined ? payload.phone.trim() : current.phone,
    email: payload.email !== undefined ? payload.email.trim() : current.email,
    deptId: nextDeptId,
    deptName: nextDept?.name || current.deptName,
    title: payload.title !== undefined ? payload.title.trim() : current.title,
    roleIds: nextRoleIds,
    managerId: nextManagerId ?? null,
    managerName: nextManager?.name ?? '',
    dataScope: primaryRoleObj?.dataScope || current.dataScope,
    status: nextStatus,
    resignDate:
      nextStatus === 'resigned'
        ? payload.resignDate || current.resignDate || new Date().toISOString().slice(0, 10)
        : undefined,
  };

  const synced = syncRoleDerivedFields(state);
  saveMockState(synced);
  return synced.users[idx];
}

export async function resetOrgUserPassword(
  id: string,
  customPassword?: string
): Promise<ResetPasswordResult> {
  if (API_MODE === 'remote') {
    const res = await request<ResetPasswordResult>(ORG_API_ENDPOINTS.resetPassword(id), {
      method: 'POST',
      body: JSON.stringify(customPassword ? { password: customPassword } : {}),
    });
    return res.data;
  }

  const state = loadMockState();
  const user = state.users.find((u) => u.id === id);
  if (!user) throw new Error('成员不存在');

  const rand = Math.floor(1000 + Math.random() * 9000);
  const temporaryPassword = customPassword?.trim() || `Za@${rand}oa`;

  return {
    userId: user.id,
    username: user.username,
    temporaryPassword,
    mustChangeOnNextLogin: true,
    resetAt: new Date().toISOString(),
  };
}

export async function handoverOrgUser(
  id: string,
  payload: OrgUserHandoverPayload
): Promise<OrgUserHandoverResult> {
  if (API_MODE === 'remote') {
    const res = await request<Partial<OrgUserHandoverResult>>(ORG_API_ENDPOINTS.handover(id), {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const d = res.data || {};
    return {
      sourceUserId: d.sourceUserId || id,
      targetUserId: d.targetUserId || payload.targetUserId,
      transferredCounts: d.transferredCounts || {
        customers: 0,
        opportunities: 0,
        contracts: 0,
        workOrders: 0,
        pendingWorkflows: 0,
      },
      totalTransferred: typeof d.totalTransferred === 'number' ? d.totalTransferred : 0,
      completedAt: d.completedAt || new Date().toISOString(),
    };
  }

  const state = loadMockState();
  const sourceIdx = state.users.findIndex((u) => u.id === id);
  if (sourceIdx === -1) throw new Error('待交接成员不存在');
  const targetUser = state.users.find((u) => u.id === payload.targetUserId);
  if (!targetUser) throw new Error('请选择有效的接收成员');
  if (id === payload.targetUserId) throw new Error('交接人与接收人不能为同一人');

  // 将该成员下属的直属汇报线及部门负责人同步交接给接收人
  state.users = state.users.map((u) =>
    u.managerId === id ? { ...u, managerId: targetUser.id, managerName: targetUser.name } : u
  );
  state.depts = state.depts.map((d) =>
    d.leaderId === id ? { ...d, leaderId: targetUser.id, leaderName: targetUser.name } : d
  );

  if (payload.markResigned) {
    state.users[sourceIdx] = {
      ...state.users[sourceIdx],
      status: 'resigned',
      resignDate: new Date().toISOString().slice(0, 10),
    };
  } else if (payload.freezeSourceAccount) {
    state.users[sourceIdx] = {
      ...state.users[sourceIdx],
      status: 'disabled',
    };
  }

  const synced = syncRoleDerivedFields(state);
  saveMockState(synced);

  const hash = id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const counts: Record<HandoverScopeKey, number> = {
    customers: payload.scopes.includes('customers') ? (hash % 7) + 2 : 0,
    opportunities: payload.scopes.includes('opportunities') ? (hash % 4) + 1 : 0,
    contracts: payload.scopes.includes('contracts') ? (hash % 3) + 1 : 0,
    pendingWorkflows: payload.scopes.includes('pendingWorkflows') ? (hash % 3) : 0,
    workOrders: payload.scopes.includes('workOrders') ? (hash % 5) + 1 : 0,
  };
  const totalTransferred = Object.values(counts).reduce((sum, n) => sum + n, 0);

  return {
    sourceUserId: id,
    targetUserId: payload.targetUserId,
    transferredCounts: counts,
    totalTransferred,
    completedAt: new Date().toISOString(),
  };
}

// ============================================================================
// 3. 20 项业务角色维护与成员批量分配 API
// ============================================================================

export async function listOrgRoles(): Promise<OrgRoleItem[]> {
  if (API_MODE === 'remote') {
    const res = await request<OrgRoleItem[]>(ORG_API_ENDPOINTS.roles, { method: 'GET' });
    return (res.data || []).map((r) =>
      normalizeOrgRole(r as Partial<OrgRoleItem> & Record<string, unknown>)
    );
  }

  const state = syncRoleDerivedFields(loadMockState());
  saveMockState(state);
  return state.roles;
}

export async function createOrgRole(payload: UpsertOrgRolePayload): Promise<OrgRoleItem> {
  if (API_MODE === 'remote') {
    const res = await request<OrgRoleItem>(ORG_API_ENDPOINTS.roles, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        groupName: payload.group,
      }),
    });
    return normalizeOrgRole(res.data as Partial<OrgRoleItem> & Record<string, unknown>);
  }

  const state = loadMockState();
  const created: OrgRoleItem = {
    id: `r-${Date.now()}`,
    code:
      payload.code?.trim().toUpperCase() ||
      `ROLE_${Date.now().toString().slice(-4)}`,
    name: payload.name.trim(),
    group: payload.group || '企业核心角色',
    dataScope: payload.dataScope || 'DEPT_AND_SUB',
    scopeLabel: DATA_SCOPE_META[payload.dataScope || 'DEPT_AND_SUB'].label,
    memberIds: [],
    memberCount: 0,
    builtIn: false,
  };

  state.roles.push(created);
  saveMockState(state);
  return created;
}

export async function updateOrgRole(
  id: string,
  payload: Partial<UpsertOrgRolePayload>
): Promise<OrgRoleItem> {
  if (API_MODE === 'remote') {
    const res = await request<OrgRoleItem>(ORG_API_ENDPOINTS.roleById(id), {
      method: 'PUT',
      body: JSON.stringify({
        id,
        ...payload,
        ...(payload.group ? { groupName: payload.group } : {}),
      }),
    });
    return normalizeOrgRole(res.data as Partial<OrgRoleItem> & Record<string, unknown>);
  }

  const state = loadMockState();
  const idx = state.roles.findIndex((r) => r.id === id);
  if (idx === -1) throw new Error('角色不存在');

  const current = state.roles[idx];
  const nextScope = payload.dataScope ?? current.dataScope;
  state.roles[idx] = {
    ...current,
    name: payload.name !== undefined ? payload.name.trim() : current.name,
    code: payload.code !== undefined ? payload.code.trim().toUpperCase() : current.code,
    group: payload.group ?? current.group,
    dataScope: nextScope,
    scopeLabel: DATA_SCOPE_META[nextScope].label,
  };

  const synced = syncRoleDerivedFields(state);
  saveMockState(synced);
  return synced.roles[idx];
}

export async function assignOrgRoleMembers(
  roleId: string,
  memberIds: string[]
): Promise<OrgRoleItem> {
  if (API_MODE === 'remote') {
    const res = await request<OrgRoleItem>(ORG_API_ENDPOINTS.roleMembers(roleId), {
      method: 'PUT',
      body: JSON.stringify({ memberIds }),
    });
    return normalizeOrgRole(res.data as Partial<OrgRoleItem> & Record<string, unknown>);
  }

  const state = loadMockState();
  const roleIdx = state.roles.findIndex((r) => r.id === roleId);
  if (roleIdx === -1) throw new Error('角色不存在');

  const targetSet = new Set(memberIds);
  state.users = state.users.map((user) => {
    if (user.status === 'resigned') return user;
    const hasRole = user.roleIds.includes(roleId);
    const shouldHave = targetSet.has(user.id);
    if (hasRole === shouldHave) return user;
    const nextRoleIds = shouldHave
      ? [...user.roleIds, roleId]
      : user.roleIds.filter((rid) => rid !== roleId);
    return { ...user, roleIds: nextRoleIds };
  });

  const synced = syncRoleDerivedFields(state);
  saveMockState(synced);
  return synced.roles[roleIdx];
}
