import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Popconfirm, Select, Tooltip, message } from 'antd';
import {
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe2,
  Loader2,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import type { FeatureFlagsMap, FeatureKey } from '@/config/editions';
import { getModuleAccent, getNavIcon } from '@/config/navIcons';
import { APP_MODULES, isNavGroup } from '@/config/navigation';
import { INITIAL_ADMIN_ROLES } from '@/mock/adminData';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { Drawer } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { RailCollapseButton } from '@/components/admin/AdminMobilePrimitives';
import { AvatarChip, EmptyState, SegmentedTabs } from '@/components/ui/StripeKit';
import {
  getRoleMenuGrants,
  listAdminMenus,
  saveRoleMenuGrants,
  type RoleMenuGrantSnapshot,
  type SysMenuNode,
} from '@/services/api/adminFoundation.api';
import {
  assignOrgRoleMembers,
  listOrgRoles,
  listOrgUsers,
  type OrgRoleItem,
  type OrgUserItem,
} from '@/services/api/org.api';
import { API_MODE } from '@/services/http';
import type {
  DataScopeMode,
  PermissionCode,
  RolePersonaId,
  UserActionOverride,
} from '@/types/oa';

/* ============================================================================
 * 公开 Props
 * ========================================================================== */

type OverridePolicy = 'CLEAR' | 'ALLOW' | 'DENY';

export interface PermissionMatrixStudioProps {
  currentPersonaId?: RolePersonaId;
  editionFeatures?: FeatureFlagsMap;
  roleDataScopes: Record<string, DataScopeMode>;
  userActionOverrides: UserActionOverride[];
  roleDeniedMenus: Record<string, string[]>;
  onRoleGrantsSaved: (roleId: string, denied: string[], scope?: DataScopeMode) => void;
  onSetUserActionOverride: (
    userId: string,
    userName: string,
    permission: PermissionCode,
    effect: OverridePolicy,
    reason?: string
  ) => Promise<boolean>;
  onSwitchPersona?: (personaId: RolePersonaId) => void;
  onRolesLoaded?: (count: number) => void;
  onNotify?: (text: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

/* ============================================================================
 * 内部领域模型与常量
 * ========================================================================== */

interface ActionPermItem {
  key: string; // 远程按钮按节点 ID 区分，同一权限码可对应多个按钮。
  menuId?: string; // 真实数据库 sys_menus.id（仅 F 节点）
  permCode: string;
  label: string;
  sensitive?: boolean;
}

interface MenuPageRow {
  id: string;
  menuKey: string;
  title: string;
  icon?: string;
  featureKey?: string;
  isRealNode: boolean;
  actions: ActionPermItem[];
}

interface MenuGroupNode {
  id: string;
  menuKey: string;
  title: string;
  icon?: string;
  featureKey?: string;
  isRealNode: boolean;
  pages: MenuPageRow[];
}

interface MenuModuleNode {
  id: string;
  menuKey: string;
  title: string;
  icon?: string;
  featureKey?: string;
  isRealNode: boolean;
  groups: MenuGroupNode[];
  directPages: MenuPageRow[];
}

interface RoleGrantDraft {
  dataScope: DataScopeMode;
  checkedPageKeys: Set<string>;
  checkedActionKeys: Set<string>;
  clearAll?: boolean;
}

interface ActionOverrideMeta {
  code: PermissionCode;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}

const LOCAL_GRANTS_CACHE_KEY = 'zhonganoa_role_menu_grants_cache_v2';

const ACTION_OVERRIDE_LIST: ActionOverrideMeta[] = [
  {
    code: 'data:export',
    label: '导出报表与明细',
    shortLabel: '导出数据',
    icon: <FileSpreadsheet className="h-3.5 w-3.5 text-[#2356D8]" />,
  },
  {
    code: 'data:download',
    label: '下载附件与原件',
    shortLabel: '下载附件',
    icon: <Download className="h-3.5 w-3.5 text-[#0E7490]" />,
  },
  {
    code: 'field:unmaskPhone',
    label: '客户手机号明文',
    shortLabel: '手机明文',
    icon: <Smartphone className="h-3.5 w-3.5 text-[#0F8A5F]" />,
  },
  {
    code: 'field:unmaskAmount',
    label: '底价与毛利明文',
    shortLabel: '金额明文',
    icon: <Wallet className="h-3.5 w-3.5 text-[#D97706]" />,
  },
  {
    code: 'workflow:batchApprove',
    label: '待办批量审批',
    shortLabel: '批量审批',
    icon: <ShieldCheck className="h-3.5 w-3.5 text-[#4338CA]" />,
  },
  {
    code: 'data:batchDelete',
    label: '单据批量删除',
    shortLabel: '批量删除',
    icon: <Trash2 className="h-3.5 w-3.5 text-[#DC2626]" />,
  },
];

const ACTION_OVERRIDE_MAP = new Map<PermissionCode, ActionOverrideMeta>(
  ACTION_OVERRIDE_LIST.map((item) => [item.code, item])
);

const DATA_SCOPE_CARDS: {
  value: DataScopeMode;
  label: string;
  shortLabel: string;
  brief: string;
  dotColor: string;
  badgeClass: string;
  icon: React.ReactNode;
}[] = [
  {
    value: 'ALL',
    label: '全公司数据',
    shortLabel: '全司',
    brief: '查看全部门业务记录',
    dotColor: '#2356D8',
    badgeClass: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    icon: <Globe2 className="h-4 w-4 text-[#2356D8]" />,
  },
  {
    value: 'DEPT_AND_SUB',
    label: '本部门及下属',
    shortLabel: '部门',
    brief: '查看本部门及下级团队数据',
    dotColor: '#0F8A5F',
    badgeClass: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
    icon: <Users className="h-4 w-4 text-[#0F8A5F]" />,
  },
  {
    value: 'BUSINESS_RELATED',
    label: '按业务关联',
    shortLabel: '关联',
    brief: '查看参与协同的客户与项目',
    dotColor: '#4338CA',
    badgeClass: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
    icon: <UserCheck className="h-4 w-4 text-[#4338CA]" />,
  },
  {
    value: 'SELF_ONLY',
    label: '仅本人可见',
    shortLabel: '本人',
    brief: '仅查看本人负责的记录',
    dotColor: '#D97706',
    badgeClass: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
    icon: <Lock className="h-4 w-4 text-[#D97706]" />,
  },
];

const DATA_SCOPE_CARD_MAP = new Map(DATA_SCOPE_CARDS.map((item) => [item.value, item]));

/* ============================================================================
 * 角色、菜单树与权限状态纯函数工具
 * ========================================================================== */

function isSuperAdminRole(role: OrgRoleItem | null | undefined): boolean {
  if (!role) return false;
  const id = (role.id || '').trim().toLowerCase();
  const code = (role.code || '').trim().toUpperCase();
  const name = (role.name || '').trim();
  const isSystemFlag = Boolean(
    role.builtIn || (role as OrgRoleItem & { isSystem?: boolean }).isSystem
  );
  return (
    id === 'role:admin' ||
    id === 'admin' ||
    (API_MODE === 'mock' && id === 'r1') ||
    code === 'SYS_ADMIN' ||
    code === 'SUPER_ADMIN' ||
    code === 'ROLE_SUPER_ADMIN' ||
    code === 'ROLE_ADMIN' ||
    name.includes('超级管理员') ||
    ((name === '总经理' || name === '系统管理员') && (isSystemFlag || code.includes('ADMIN')))
  );
}

function isPrimaryAdminAccount(user: OrgUserItem): boolean {
  return user.id === 'user:admin' || (user.username || '').trim().toLowerCase() === 'admin';
}

function resolveMappedPersonaId(role: OrgRoleItem): RolePersonaId | null {
  if (API_MODE === 'remote') return null;
  const code = (role.code || '').toUpperCase();
  if (isSuperAdminRole(role)) return 'admin';
  if (code === 'ROLE_SALES_DIR' || code === 'ROLE_SALES_MGR') return 'director';
  if (code === 'ROLE_SALES_STAFF' || code === 'ROLE_SALES_LEAD') return 'sales';
  if (code.startsWith('ROLE_PRESALES')) return 'presales';
  if (code === 'ROLE_DELIVERY_MGR') return 'delivery';
  if (code.startsWith('ROLE_DELIVERY')) return 'aftersales';
  if (code === 'ROLE_RENEW') return 'operation';
  if (code.startsWith('ROLE_FINANCE') || code === 'ROLE_CASHIER') return 'finance';
  if (role.name.includes('人事') || role.name.includes('HR')) return 'hr';
  if (role.name.includes('续费') || role.name.includes('经营')) return 'operation';
  if (role.name.includes('售后经理') || role.name.includes('交付总监')) return 'delivery';
  if (role.name.includes('售后') || role.name.includes('交付')) return 'aftersales';
  if (role.name.includes('财务') || role.name.includes('出纳')) return 'finance';
  if (role.name.includes('售前')) return 'presales';
  if (role.name.includes('销售总监') || role.name.includes('销售经理')) return 'director';
  if (role.name.includes('销售')) return 'sales';
  return null;
}

function mapLegacyScopeText(scope: string): DataScopeMode {
  if (scope.includes('全公司') || scope.includes('全销售')) return 'ALL';
  if (scope.includes('部门') || scope.includes('小组') || scope.includes('中心') || scope.includes('财务部')) {
    return 'DEPT_AND_SUB';
  }
  if (scope.includes('协同') || scope.includes('支撑') || scope.includes('大区') || scope.includes('工单') || scope.includes('核销') || scope.includes('流水') || scope.includes('续费') || scope.includes('研发')) {
    return 'BUSINESS_RELATED';
  }
  return 'SELF_ONLY';
}

function buildFallbackRoles(): OrgRoleItem[] {
  return INITIAL_ADMIN_ROLES.map((item) => {
    const dataScope = mapLegacyScopeText(item.scope);
    return {
      id: item.id,
      code: item.code,
      name: item.name,
      group: item.group,
      dataScope,
      scopeLabel: DATA_SCOPE_CARD_MAP.get(dataScope)?.label || '仅本人可见',
      memberIds: [],
      memberCount: item.memberCount,
      builtIn: item.id === 'r1' || item.id === 'r20',
    };
  });
}

function buildFallbackUsers(): OrgUserItem[] {
  const map = new Map<string, OrgUserItem>();
  for (const persona of BRAND_CONFIG.demoPersonas) {
    map.set(persona.username.toLowerCase(), {
      id: `u-${persona.id}`,
      name: persona.name,
      username: persona.username,
      phone: persona.phone,
      email: persona.email,
      deptId: persona.department,
      deptName: persona.department,
      title: persona.role.split('（')[0],
      roleIds: [],
      roleNames: [persona.role.split('（')[0]],
      primaryRole: persona.role.split('（')[0],
      managerId: null,
      managerName: persona.managerName || '',
      dataScope: persona.dataScope,
      status: 'active',
    });
  }
  for (const emp of ORG_EMPLOYEES) {
    if (emp.status === '已离职') continue;
    const key = emp.username.toLowerCase();
    if (map.has(key)) continue;
    map.set(key, {
      id: emp.id,
      name: emp.name,
      username: emp.username,
      phone: emp.phone,
      email: `${emp.username}@zhonganoa.cn`,
      deptId: emp.dept,
      deptName: emp.dept,
      title: emp.title,
      roleIds: [],
      roleNames: [emp.role],
      primaryRole: emp.role,
      managerId: null,
      managerName: emp.manager && emp.manager !== '-' ? emp.manager : '',
      dataScope: mapLegacyScopeText(emp.dataScope),
      status: 'active',
    });
  }
  return Array.from(map.values());
}

function isSensitiveActionLabel(label: string, permCode = ''): boolean {
  const s = `${label} ${permCode}`.toLowerCase();
  return (
    s.includes('删除') ||
    s.includes('delete') ||
    s.includes('明文') ||
    s.includes('unmask') ||
    s.includes('phone') ||
    s.includes('amount')
  );
}

function makeAction(
  pageKey: string,
  suffix: string,
  label: string,
  sensitive = false
): ActionPermItem {
  const permCode = `${pageKey}:${suffix}`;
  return {
    key: `${pageKey}::${permCode}`,
    permCode,
    label,
    sensitive,
  };
}

function buildDefaultActionsForPage(
  pageKey: string,
  title: string,
  moduleKey: string
): ActionPermItem[] {
  const k = pageKey.toLowerCase();

  if (moduleKey === 'workflow-center' || k.startsWith('wf-')) {
    if (k.includes('todo')) {
      return [
        makeAction(pageKey, 'view', '查看'),
        makeAction(pageKey, 'approve', '审批'),
        makeAction(pageKey, 'transfer', '驳回/转办'),
        makeAction(pageKey, 'batch_approve', '批量审批'),
      ];
    }
    if (k.includes('start')) {
      return [makeAction(pageKey, 'view', '查看'), makeAction(pageKey, 'create', '发起流程')];
    }
    if (k.includes('delegation')) {
      return [
        makeAction(pageKey, 'view', '查看'),
        makeAction(pageKey, 'edit', '新建/编辑'),
        makeAction(pageKey, 'delete', '停用', true),
      ];
    }
    return [makeAction(pageKey, 'view', '查看'), makeAction(pageKey, 'export', '导出')];
  }

  // 门户、看板与统计分析页
  if (
    k.includes('portal') ||
    k.includes('dashboard') ||
    k.includes('board') ||
    k.includes('statistics') ||
    k.includes('analytics') ||
    k.includes('realtimeprogress') ||
    k.includes('productoperation') ||
    k.includes('targetstep') ||
    k.includes('distributionwarn') ||
    k.includes('serviceoverview') ||
    k.includes('aiassistant')
  ) {
    const actions: ActionPermItem[] = [makeAction(pageKey, 'view', '查看')];
    if (k.includes('workreport')) {
      actions.push(makeAction(pageKey, 'edit', '填报'), makeAction(pageKey, 'approve', '批复'));
    }
    if (!k.includes('aiassistant')) {
      actions.push(makeAction(pageKey, 'export', '导出'));
    }
    return actions;
  }

  // 客户、渠道与联系人相关
  if (
    k.includes('customer') ||
    k.includes('client') ||
    k.includes('channel')
  ) {
    return [
      makeAction(pageKey, 'view', '查看'),
      makeAction(pageKey, 'edit', '新建/编辑'),
      makeAction(pageKey, 'delete', '删除', true),
      makeAction(pageKey, 'export', '导出'),
      makeAction(pageKey, 'unmask_phone', '手机明文', true),
    ];
  }

  // 销售商机、价格审批、合同、采购、资金、薪酬、续费
  if (
    moduleKey === 'sales' ||
    moduleKey === 'commerce' ||
    k.includes('contract') ||
    k.includes('price') ||
    k.includes('receipt') ||
    k.includes('pay') ||
    k.includes('invoice') ||
    k.includes('expense') ||
    k.includes('compensation') ||
    k.includes('renew')
  ) {
    const actions: ActionPermItem[] = [
      makeAction(pageKey, 'view', '查看'),
      makeAction(pageKey, 'edit', '新建/编辑'),
      makeAction(pageKey, 'delete', '删除', true),
      makeAction(pageKey, 'export', '导出'),
    ];
    if (k.includes('project') || k.includes('clue') || k.includes('renew')) {
      actions.push(makeAction(pageKey, 'unmask_phone', '手机明文', true));
    }
    actions.push(makeAction(pageKey, 'unmask_amount', '金额明文', true));
    return actions;
  }

  // 交付、工单、资产、产品、目标、人事等标准页面
  if (title.includes('工单') || title.includes('交付') || title.includes('测试')) {
    return [
      makeAction(pageKey, 'view', '查看'),
      makeAction(pageKey, 'edit', '新建/编辑'),
      makeAction(pageKey, 'dispatch', '派工/流转'),
      makeAction(pageKey, 'export', '导出'),
    ];
  }

  return [
    makeAction(pageKey, 'view', '查看'),
    makeAction(pageKey, 'edit', '新建/编辑'),
    makeAction(pageKey, 'delete', '删除', true),
    makeAction(pageKey, 'export', '导出'),
  ];
}

function buildFallbackMenuTree(): MenuModuleNode[] {
  return APP_MODULES.map((mod) => {
    const groups: MenuGroupNode[] = [];
    const directPages: MenuPageRow[] = [];

    for (const node of mod.sidebar) {
      if (isNavGroup(node)) {
        groups.push({
          id: node.key,
          menuKey: node.key,
          title: node.label,
          icon: node.icon,
          featureKey: node.featureKey,
          isRealNode: false,
          pages: node.children.map((leaf) => ({
            id: leaf.key,
            menuKey: leaf.key,
            title: leaf.label,
            icon: leaf.icon,
            featureKey: leaf.featureKey || node.featureKey || mod.featureKey,
            isRealNode: false,
            actions: buildDefaultActionsForPage(leaf.key, leaf.label, mod.id),
          })),
        });
      } else {
        directPages.push({
          id: node.key,
          menuKey: node.key,
          title: node.label,
          icon: node.icon,
          featureKey: node.featureKey || mod.featureKey,
          isRealNode: false,
          actions: buildDefaultActionsForPage(node.key, node.label, mod.id),
        });
      }
    }

    return {
      id: mod.id,
      menuKey: mod.id,
      title: mod.name,
      icon: mod.icon,
      featureKey: mod.featureKey,
      isRealNode: false,
      groups,
      directPages,
    };
  });
}

function buildMenuTreeFromRemote(nodes: SysMenuNode[]): MenuModuleNode[] {
  const activeRoots = nodes.filter((n) => n.status !== 'disabled');
  if (activeRoots.length === 0) return [];

  const convertPage = (
    pageNode: SysMenuNode,
    inheritedFeatureKey?: string
  ): MenuPageRow => {
    const fChildren = (pageNode.children || []).filter(
      (c) => c.menuType === 'F' && c.status !== 'disabled'
    );
    const actions: ActionPermItem[] = fChildren.map((f) => {
      const permCode = (f.perms || f.menuKey || f.id).trim();
      return {
        key: f.id,
        menuId: f.id,
        permCode,
        label: f.title,
        sensitive: isSensitiveActionLabel(f.title, permCode),
      };
    });

    return {
      id: pageNode.id,
      menuKey: pageNode.menuKey,
      title: pageNode.title,
      icon: pageNode.icon || undefined,
      featureKey: pageNode.featureKey || inheritedFeatureKey || undefined,
      isRealNode: true,
      actions,
    };
  };

  const collectPagesFromDir = (
    dirNode: SysMenuNode,
    inheritedFeatureKey?: string
  ): MenuPageRow[] => {
    const out: MenuPageRow[] = [];
    for (const child of dirNode.children || []) {
      if (child.status === 'disabled') continue;
      if (child.menuType === 'C') {
        out.push(convertPage(child, dirNode.featureKey || inheritedFeatureKey));
      } else if (child.menuType === 'M') {
        out.push(...collectPagesFromDir(child, dirNode.featureKey || inheritedFeatureKey));
      }
    }
    return out;
  };

  const modules: MenuModuleNode[] = [];
  const orphanPages: MenuPageRow[] = [];

  for (const root of activeRoots) {
    if (root.menuType === 'M') {
      const groups: MenuGroupNode[] = [];
      const directPages: MenuPageRow[] = [];

      for (const child of root.children || []) {
        if (child.status === 'disabled') continue;
        if (child.menuType === 'M') {
          const pages = collectPagesFromDir(child, root.featureKey);
          if (pages.length > 0) {
            groups.push({
              id: child.id,
              menuKey: child.menuKey,
              title: child.title,
              icon: child.icon || undefined,
              featureKey: child.featureKey || root.featureKey || undefined,
              isRealNode: true,
              pages,
            });
          }
        } else if (child.menuType === 'C') {
          directPages.push(convertPage(child, root.featureKey));
        }
      }

      if (groups.length > 0 || directPages.length > 0) {
        modules.push({
          id: root.id,
          menuKey: root.menuKey,
          title: root.title,
          icon: root.icon || undefined,
          featureKey: root.featureKey || undefined,
          isRealNode: true,
          groups,
          directPages,
        });
      }
    } else if (root.menuType === 'C') {
      orphanPages.push(convertPage(root, root.featureKey));
    }
  }

  if (orphanPages.length > 0) {
    modules.push({
      id: 'general-pages',
      menuKey: 'general',
      title: '其他功能菜单',
      icon: 'LayoutGrid',
      isRealNode: false,
      groups: [],
      directPages: orphanPages,
    });
  }

  return modules;
}

function getModuleAllPages(mod: MenuModuleNode): MenuPageRow[] {
  return [...mod.directPages, ...mod.groups.flatMap((g) => g.pages)];
}

function getAllPages(modules: MenuModuleNode[]): MenuPageRow[] {
  return modules.flatMap(getModuleAllPages);
}

function inferDefaultDeniedModulesForRole(role: OrgRoleItem): Set<string> {
  if (isSuperAdminRole(role)) return new Set();
  const code = (role.code || '').toUpperCase();
  if (code === 'ROLE_DEV') return new Set();
  if (code.startsWith('ROLE_SALES')) {
    if (code === 'ROLE_SALES_DIR' || code === 'ROLE_SALES_MGR') return new Set(['hr']);
    return new Set(['consign', 'commerce', 'hr']);
  }
  if (code.startsWith('ROLE_PRESALES')) return new Set(['commerce', 'operation', 'hr']);
  if (code.startsWith('ROLE_COMMERCE') || code === 'ROLE_PURCHASE') {
    return new Set(['consign', 'hr']);
  }
  if (code.startsWith('ROLE_DELIVERY')) return new Set(['commerce', 'sales', 'hr']);
  if (code.startsWith('ROLE_FINANCE') || code === 'ROLE_CASHIER') {
    return new Set(['sales', 'consign', 'operation']);
  }
  if (code === 'ROLE_RENEW') return new Set(['commerce', 'consign', 'hr']);
  return new Set(['hr']);
}

function isManagerRole(role: OrgRoleItem): boolean {
  const code = (role.code || '').toUpperCase();
  return (
    isSuperAdminRole(role) ||
    code.includes('_DIR') ||
    code.includes('_MGR') ||
    code.includes('_LEAD') ||
    role.name.includes('总监') ||
    role.name.includes('经理') ||
    role.name.includes('主管') ||
    role.name.includes('组长')
  );
}

function buildDefaultDraftForRole(
  role: OrgRoleItem,
  modules: MenuModuleNode[],
  roleDeniedMenus: Record<string, string[]>,
  roleDataScopes: Record<string, DataScopeMode>
): RoleGrantDraft {
  const allPages = getAllPages(modules);
  const checkedPageKeys = new Set<string>();
  const checkedActionKeys = new Set<string>();

  if (isSuperAdminRole(role)) {
    for (const p of allPages) {
      checkedPageKeys.add(p.menuKey);
      for (const a of p.actions) checkedActionKeys.add(a.key);
    }
    return { dataScope: 'ALL', checkedPageKeys, checkedActionKeys };
  }

  const personaId = resolveMappedPersonaId(role);
  const existingDenied =
    roleDeniedMenus[role.id] ?? (personaId ? roleDeniedMenus[personaId] : undefined);
  const deniedSet = existingDenied
    ? new Set(existingDenied)
    : inferDefaultDeniedModulesForRole(role);

  const manager = isManagerRole(role);
  const code = (role.code || '').toUpperCase();
  const isFinanceOrCommerce =
    code.startsWith('ROLE_FINANCE') ||
    code === 'ROLE_CASHIER' ||
    code.startsWith('ROLE_COMMERCE') ||
    code === 'ROLE_PURCHASE';

  for (const mod of modules) {
    if (deniedSet.has(mod.menuKey)) continue;
    for (const page of mod.directPages) {
      if (deniedSet.has(page.menuKey)) continue;
      checkedPageKeys.add(page.menuKey);
      for (const a of page.actions) {
        if (shouldDefaultCheckAction(a, manager, isFinanceOrCommerce)) {
          checkedActionKeys.add(a.key);
        }
      }
    }
    for (const grp of mod.groups) {
      if (deniedSet.has(grp.menuKey)) continue;
      for (const page of grp.pages) {
        if (deniedSet.has(page.menuKey)) continue;
        checkedPageKeys.add(page.menuKey);
        for (const a of page.actions) {
          if (shouldDefaultCheckAction(a, manager, isFinanceOrCommerce)) {
            checkedActionKeys.add(a.key);
          }
        }
      }
    }
  }

  const dataScope =
    roleDataScopes[role.id] ||
    (personaId ? roleDataScopes[personaId] : undefined) ||
    role.dataScope ||
    'SELF_ONLY';

  return { dataScope, checkedPageKeys, checkedActionKeys };
}

function shouldDefaultCheckAction(
  action: ActionPermItem,
  isManager: boolean,
  isFinanceOrCommerce: boolean
): boolean {
  const s = `${action.label} ${action.permCode}`.toLowerCase();
  if (s.includes('delete') || s.includes('删除')) return isManager;
  if (s.includes('unmask_amount') || s.includes('金额明文')) {
    return isManager || isFinanceOrCommerce;
  }
  if (s.includes('unmask_phone') || s.includes('手机明文')) return isManager;
  if (s.includes('batch_approve') || s.includes('批量审批')) return isManager;
  return true;
}

function hydrateDraftFromSnapshot(
  snapshot: RoleMenuGrantSnapshot,
  role: OrgRoleItem,
  modules: MenuModuleNode[]
): RoleGrantDraft {
  // 空数组也是明确的授权结果。只有旧接口缺少 ID 或本地演示菜单时才按权限码还原。
  const hasMenuIds = Array.isArray(snapshot.menuIds);
  const menuIds = hasMenuIds ? snapshot.menuIds : [];
  const deniedMenuKeys = snapshot.deniedMenuKeys || [];
  const actionPerms = snapshot.actionPerms || [];
  const idSet = new Set(menuIds);
  const deniedSet = new Set(deniedMenuKeys);
  const permSet = new Set(actionPerms);
  const checkedPageKeys = new Set<string>();
  const checkedActionKeys = new Set<string>();

  for (const mod of modules) {
    const checkPage = (page: MenuPageRow, groupKey?: string) => {
      const pageChecked =
        hasMenuIds && page.isRealNode
          ? idSet.has(page.id) || page.actions.some((a) => a.menuId && idSet.has(a.menuId))
          : !deniedSet.has(mod.menuKey) &&
            !(groupKey && deniedSet.has(groupKey)) &&
            !deniedSet.has(page.menuKey);

      if (!pageChecked) return;
      checkedPageKeys.add(page.menuKey);

      for (const action of page.actions) {
        const checked = hasMenuIds && action.menuId
          ? idSet.has(action.menuId)
          : permSet.has(action.permCode);
        if (checked) checkedActionKeys.add(action.key);
      }
    };

    for (const p of mod.directPages) checkPage(p);
    for (const g of mod.groups) {
      for (const p of g.pages) checkPage(p, g.menuKey);
    }
  }

  return {
    dataScope: snapshot.dataScope || role.dataScope || 'SELF_ONLY',
    checkedPageKeys,
    checkedActionKeys,
  };
}

function serializeDraftForSave(
  draft: RoleGrantDraft,
  modules: MenuModuleNode[],
  savedSnapshot: RoleMenuGrantSnapshot | null
) {
  const menuIdSet = new Set<string>();
  const deniedMenuKeys: string[] = [];
  const actionPermSet = new Set<string>();

  for (const mod of modules) {
    const modPages = getModuleAllPages(mod);
    const anyModChecked = modPages.some((p) => draft.checkedPageKeys.has(p.menuKey));

    if (!anyModChecked) {
      deniedMenuKeys.push(mod.menuKey);
      continue;
    }

    if (mod.isRealNode) menuIdSet.add(mod.id);

    for (const page of mod.directPages) {
      if (draft.checkedPageKeys.has(page.menuKey)) {
        if (page.isRealNode) menuIdSet.add(page.id);
        for (const a of page.actions) {
          if (draft.checkedActionKeys.has(a.key)) {
            if (a.menuId) menuIdSet.add(a.menuId);
            actionPermSet.add(a.permCode);
          }
        }
      } else {
        deniedMenuKeys.push(page.menuKey);
      }
    }

    for (const grp of mod.groups) {
      const anyGrpChecked = grp.pages.some((p) => draft.checkedPageKeys.has(p.menuKey));
      if (!anyGrpChecked) {
        deniedMenuKeys.push(grp.menuKey);
        continue;
      }
      if (grp.isRealNode) menuIdSet.add(grp.id);
      for (const page of grp.pages) {
        if (draft.checkedPageKeys.has(page.menuKey)) {
          if (page.isRealNode) menuIdSet.add(page.id);
          for (const a of page.actions) {
            if (draft.checkedActionKeys.has(a.key)) {
              if (a.menuId) menuIdSet.add(a.menuId);
              actionPermSet.add(a.permCode);
            }
          }
        } else {
          deniedMenuKeys.push(page.menuKey);
        }
      }
    }
  }

  // 显式清空也撤销隐藏动作，其后重新勾选的按钮从空授权开始计算。
  const snapshot = draft.clearAll ? null : savedSnapshot;
  // 只增删本次变更的动作。保留隐藏授权，避免单改范围时把默认查看节点提升为新策略。
  const originalIds = new Set(snapshot?.menuIds);
  const actions = new Set(snapshot?.actionPerms);
  let pagesChanged = false;
  for (const page of getAllPages(modules)) {
    if (originalIds.has(page.id) !== menuIdSet.has(page.id)) pagesChanged = true;
    for (const action of page.actions) {
      const before = action.menuId && Array.isArray(snapshot?.menuIds)
        ? originalIds.has(action.menuId)
        : snapshot?.actionPerms?.includes(action.permCode);
      if (!before && actionPermSet.has(action.permCode) && draft.checkedActionKeys.has(action.key)) {
        actions.add(action.permCode);
      } else if (before && !actionPermSet.has(action.permCode)) {
        actions.delete(action.permCode);
      }
    }
  }
  return {
    dataScope: draft.dataScope,
    menuIds: Array.from(menuIdSet),
    deniedMenuKeys: snapshot && !pagesChanged && Array.isArray(snapshot.menuIds) && API_MODE === 'remote'
      ? snapshot.deniedMenuKeys
      : Array.from(new Set(deniedMenuKeys)),
    actionPerms: Array.from(actions),
  };
}

function fingerprintDraft(draft: RoleGrantDraft): string {
  const pages = Array.from(draft.checkedPageKeys).sort().join(',');
  const actions = Array.from(draft.checkedActionKeys).sort().join(',');
  return `${draft.dataScope}|${pages}|${actions}|${Boolean(draft.clearAll)}`;
}

function cloneDraft(draft: RoleGrantDraft): RoleGrantDraft {
  return {
    dataScope: draft.dataScope,
    clearAll: draft.clearAll,
    checkedPageKeys: new Set(draft.checkedPageKeys),
    checkedActionKeys: new Set(draft.checkedActionKeys),
  };
}

function readLocalGrantCache(roleId: string): RoleMenuGrantSnapshot | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_GRANTS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, RoleMenuGrantSnapshot>;
    return parsed[roleId] || null;
  } catch {
    return null;
  }
}

function writeLocalGrantCache(roleId: string, snapshot: RoleMenuGrantSnapshot) {
  try {
    const raw = window.localStorage.getItem(LOCAL_GRANTS_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, RoleMenuGrantSnapshot>) : {};
    parsed[roleId] = snapshot;
    window.localStorage.setItem(LOCAL_GRANTS_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // 忽略本地缓存异常
  }
}

/* ============================================================================
 * 原子视觉组件：精工三态复选框
 * ========================================================================== */

type TriState = 'checked' | 'indeterminate' | 'unchecked';

const MatrixCheckbox: React.FC<{
  state: TriState;
  disabled?: boolean;
  onChange: () => void;
  ariaLabel?: string;
}> = ({ state, disabled = false, onChange, ariaLabel }) => (
  <button
    type="button"
    role="checkbox"
    aria-label={ariaLabel}
    aria-checked={state === 'indeterminate' ? 'mixed' : state === 'checked'}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      if (!disabled) onChange();
    }}
    className={`inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[4px] border transition-all ${
      state === 'checked'
        ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-[0_1px_2px_rgba(35,86,216,0.22)]'
        : state === 'indeterminate'
        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#2356D8]'
        : 'border-[#CBD5E1] bg-white text-transparent hover:border-[#2356D8]'
    } ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
  >
    {state === 'checked' && <Check className="h-3 w-3" strokeWidth={2.75} />}
    {state === 'indeterminate' && <Minus className="h-3 w-3" strokeWidth={2.75} />}
  </button>
);

/* ============================================================================
 * 主工作台组件：左右分栏「角色权限工作台」
 * ========================================================================== */

export const PermissionMatrixStudio: React.FC<PermissionMatrixStudioProps> = ({
  editionFeatures,
  roleDataScopes,
  userActionOverrides,
  roleDeniedMenus,
  onRoleGrantsSaved,
  onSetUserActionOverride,
  onRolesLoaded,
  onNotify,
}) => {
  const navigate = useNavigate();

  // 基础数据：真实 20 角色、在职成员、菜单树
  const [roles, setRoles] = useState<OrgRoleItem[]>([]);
  const [orgUsers, setOrgUsers] = useState<OrgUserItem[]>([]);
  const [menuModules, setMenuModules] = useState<MenuModuleNode[]>(() => buildFallbackMenuTree());
  const [bootLoading, setBootLoading] = useState(true);

  // 左栏角色搜索与选中状态
  const [roleKeyword, setRoleKeyword] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [mobileRoleDrawerOpen, setMobileRoleDrawerOpen] = useState(false);
  const [roleRailCollapsed, setRoleRailCollapsed] = useState(false);

  // 右栏内部 3 个页签
  const [activeSubTab, setActiveSubTab] = useState<'menus' | 'scope' | 'overrides'>('menus');

  // 当前角色权限草稿与基准态（用于精准脏态判断与一键重置）
  const [grantLoading, setGrantLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<RoleGrantDraft>(() => ({
    dataScope: 'ALL',
    checkedPageKeys: new Set(),
    checkedActionKeys: new Set(),
  }));
  const [baseline, setBaseline] = useState<RoleGrantDraft>(() => ({
    dataScope: 'ALL',
    checkedPageKeys: new Set(),
    checkedActionKeys: new Set(),
  }));

  // 菜单矩阵过滤与折叠控制
  const [menuKeyword, setMenuKeyword] = useState('');
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() => new Set());

  // 页签 2：角色成员搜索 & 管理成员弹窗
  const [memberKeyword, setMemberKeyword] = useState('');
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [memberInitialIds, setMemberInitialIds] = useState<Set<string>>(() => new Set());
  const [memberDraftIds, setMemberDraftIds] = useState<Set<string>>(() => new Set());
  const [memberModalSearch, setMemberModalSearch] = useState('');
  const [memberSaving, setMemberSaving] = useState(false);

  // 页签 3：个人特例搜索筛选 & 新增特例弹窗
  const [overrideKeyword, setOverrideKeyword] = useState('');
  const [overrideEffectFilter, setOverrideEffectFilter] = useState<'ALL' | 'ALLOW' | 'DENY'>('ALL');
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [overrideUserId, setOverrideUserId] = useState<string>('');
  const [overridePerm, setOverridePerm] = useState<PermissionCode>('data:export');
  const [overrideEffect, setOverrideEffect] = useState<'ALLOW' | 'DENY'>('DENY');
  const [overrideReason, setOverrideReason] = useState('');

  // 保存时使用当前角色的原始快照，防止切换角色期间串用授权。
  const [grantSnapshot, setGrantSnapshot] = useState<RoleMenuGrantSnapshot | null>(null);
  const grantReqSeqRef = useRef(0);

  const notify = useCallback(
    (text: string, tone: 'success' | 'warning' | 'error' | 'info' = 'success') => {
      if (onNotify) {
        onNotify(text, tone);
      } else if (tone === 'error') {
        void message.error(text);
      } else if (tone === 'warning') {
        void message.warning(text);
      } else {
        void message.success(text);
      }
    },
    [onNotify]
  );

  // 远程模式只允许使用服务端返回的角色和菜单。
  useEffect(() => {
    let active = true;
    setBootLoading(true);

    const loadAll = async () => {
      const [rolesRes, usersRes, menusRes] = await Promise.allSettled([
        listOrgRoles(),
        listOrgUsers({ status: 'active_group', pageSize: 500 }),
        API_MODE === 'remote' ? listAdminMenus({ status: 'active' }) : null,
      ]);

      if (!active) return;

      const resolvedRoles =
        rolesRes.status === 'fulfilled' && rolesRes.value.length > 0
          ? rolesRes.value
          : API_MODE === 'mock' ? buildFallbackRoles() : [];

      const resolvedUsers =
        usersRes.status === 'fulfilled' && usersRes.value.items.length > 0
          ? usersRes.value.items
          : API_MODE === 'mock' ? buildFallbackUsers() : [];

      const resolvedModules = API_MODE === 'mock'
        ? buildFallbackMenuTree()
        : menusRes.status === 'fulfilled' && menusRes.value ? buildMenuTreeFromRemote(menusRes.value.tree) : [];
      if (API_MODE === 'remote' && (!resolvedRoles.length || !resolvedModules.length)) {
        notify('角色或菜单加载失败，请刷新重试', 'error');
      }

      setRoles(resolvedRoles);
      setOrgUsers(resolvedUsers);
      setMenuModules(resolvedModules);
      onRolesLoaded?.(resolvedRoles.length);

      setSelectedRoleId((prev) => {
        if (prev && resolvedRoles.some((r) => r.id === prev)) return prev;
        return resolvedRoles[0]?.id || '';
      });
      setBootLoading(false);
    };

    void loadAll();
    return () => {
      active = false;
    };
  }, [onRolesLoaded]);

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || roles[0] || null,
    [roles, selectedRoleId]
  );

  const selectedIsSuperAdmin = useMemo(() => isSuperAdminRole(selectedRole), [selectedRole]);

  // 2. 切换角色时拉取真实授权快照 getRoleMenuGrants(roleId)
  useEffect(() => {
    if (!selectedRole || menuModules.length === 0) return;

    const reqSeq = ++grantReqSeqRef.current;
    const roleId = selectedRole.id;

    // 超级管理员直接满权限展示，无需网络等待
    if (isSuperAdminRole(selectedRole)) {
      const full = buildDefaultDraftForRole(
        selectedRole,
        menuModules,
        roleDeniedMenus,
        roleDataScopes
      );
      setDraft(cloneDraft(full));
      setBaseline(cloneDraft(full));
      setGrantLoading(false);
      return;
    }

    setGrantSnapshot(null);
    setGrantLoading(true);
    const fetchGrant = async () => {
      try {
        const snap = API_MODE === 'remote'
          ? await getRoleMenuGrants(roleId)
          : readLocalGrantCache(roleId);
        if (reqSeq !== grantReqSeqRef.current) return;
        if (API_MODE === 'remote' && snap?.roleId !== roleId) throw new Error('角色授权加载失败');
        const resolved = snap
          ? hydrateDraftFromSnapshot(snap, selectedRole, menuModules)
          : buildDefaultDraftForRole(selectedRole, menuModules, roleDeniedMenus, roleDataScopes);
        setGrantSnapshot(snap);
        setDraft(cloneDraft(resolved));
        setBaseline(cloneDraft(resolved));
      } catch {
        if (reqSeq !== grantReqSeqRef.current) return;
        const empty = {
          dataScope: selectedRole.dataScope,
          checkedPageKeys: new Set<string>(),
          checkedActionKeys: new Set<string>(),
        };
        setDraft(empty);
        setBaseline(cloneDraft(empty));
        notify('角色授权加载失败，请重新选择角色', 'error');
      } finally {
        if (reqSeq === grantReqSeqRef.current) {
          setGrantLoading(false);
        }
      }
    };

    void fetchGrant();
    // 仅在切换角色或菜单树结构变更时重新拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRole?.id, menuModules]);

  // 脏态判定
  const isDirty = useMemo(() => {
    if (selectedIsSuperAdmin) return false;
    return fingerprintDraft(draft) !== fingerprintDraft(baseline);
  }, [draft, baseline, selectedIsSuperAdmin]);

  // 左栏按分组组织角色（企业核心角色 / 系统角色）
  const groupedRoles = useMemo(() => {
    const kw = roleKeyword.trim().toLowerCase();
    const filtered = kw
      ? roles.filter(
          (r) =>
            r.name.toLowerCase().includes(kw) ||
            r.code.toLowerCase().includes(kw) ||
            r.group.toLowerCase().includes(kw)
        )
      : roles;

    const order = ['企业核心角色', '系统角色'];
    const map = new Map<string, OrgRoleItem[]>();
    for (const r of filtered) {
      const grp = r.group || '企业核心角色';
      const list = map.get(grp) || [];
      list.push(r);
      map.set(grp, list);
    }

    return Array.from(map.entries()).sort(([a], [b]) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b, 'zh-CN');
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [roles, roleKeyword]);

  // 计算真实在职成员与当前角色的匹配关系
  const userMapById = useMemo(() => {
    const m = new Map<string, OrgUserItem>();
    for (const u of orgUsers) m.set(u.id, u);
    return m;
  }, [orgUsers]);

  const userMapByName = useMemo(() => {
    const m = new Map<string, OrgUserItem>();
    for (const u of orgUsers) m.set(u.name, u);
    return m;
  }, [orgUsers]);

  const getRoleMembers = useCallback(
    (role: OrgRoleItem | null): OrgUserItem[] => {
      if (!role) return [];
      const memberIdSet = new Set(role.memberIds || []);
      return orgUsers.filter(
        (u) =>
          u.status !== 'resigned' &&
          (memberIdSet.has(u.id) ||
            u.roleIds.includes(role.id) ||
            u.roleNames.includes(role.name))
      );
    },
    [orgUsers]
  );

  const selectedRoleMembers = useMemo(
    () => getRoleMembers(selectedRole),
    [getRoleMembers, selectedRole]
  );

  const filteredRoleMembers = useMemo(() => {
    const kw = memberKeyword.trim().toLowerCase();
    if (!kw) return selectedRoleMembers;
    return selectedRoleMembers.filter(
      (u) =>
        u.name.toLowerCase().includes(kw) ||
        u.username.toLowerCase().includes(kw) ||
        u.deptName.toLowerCase().includes(kw) ||
        u.title.toLowerCase().includes(kw)
    );
  }, [selectedRoleMembers, memberKeyword]);

  // 菜单与操作统计
  const permissionCounts = useMemo(() => {
    const allPages = getAllPages(menuModules);
    let totalActions = 0;
    let checkedActions = 0;
    let checkedPages = 0;

    for (const p of allPages) {
      if (draft.checkedPageKeys.has(p.menuKey)) checkedPages += 1;
      totalActions += p.actions.length;
      for (const a of p.actions) {
        if (draft.checkedActionKeys.has(a.key)) checkedActions += 1;
      }
    }

    return {
      checkedPages,
      totalPages: allPages.length,
      checkedActions,
      totalActions,
    };
  }, [menuModules, draft]);

  // 按搜索词过滤菜单矩阵
  const visibleModules = useMemo(() => {
    const kw = menuKeyword.trim().toLowerCase();
    if (!kw) return menuModules;

    const matchPage = (p: MenuPageRow) =>
      p.title.toLowerCase().includes(kw) ||
      p.menuKey.toLowerCase().includes(kw) ||
      p.actions.some(
        (a) => a.label.toLowerCase().includes(kw) || a.permCode.toLowerCase().includes(kw)
      );

    const out: MenuModuleNode[] = [];
    for (const mod of menuModules) {
      const modMatched = mod.title.toLowerCase().includes(kw);
      if (modMatched) {
        out.push(mod);
        continue;
      }
      const directPages = mod.directPages.filter(matchPage);
      const groups: MenuGroupNode[] = [];
      for (const grp of mod.groups) {
        if (grp.title.toLowerCase().includes(kw)) {
          groups.push(grp);
        } else {
          const pages = grp.pages.filter(matchPage);
          if (pages.length > 0) groups.push({ ...grp, pages });
        }
      }
      if (directPages.length > 0 || groups.length > 0) {
        out.push({ ...mod, directPages, groups });
      }
    }
    return out;
  }, [menuModules, menuKeyword]);

  const allCollapsibleKeys = useMemo(() => {
    const keys: string[] = [];
    for (const mod of menuModules) {
      keys.push(`mod:${mod.menuKey}`);
      for (const g of mod.groups) keys.push(`grp:${g.menuKey}`);
    }
    return keys;
  }, [menuModules]);

  const allCollapsed = useMemo(
    () =>
      allCollapsibleKeys.length > 0 &&
      allCollapsibleKeys.every((k) => collapsedKeys.has(k)),
    [allCollapsibleKeys, collapsedKeys]
  );

  // 判断功能开关是否启用
  const isFeatureDisabled = useCallback(
    (featureKey?: string): boolean => {
      if (!featureKey || !editionFeatures) return false;
      if (featureKey in editionFeatures) {
        return !editionFeatures[featureKey as FeatureKey];
      }
      return false;
    },
    [editionFeatures]
  );

  // 三态状态计算函数
  const getPageTriState = useCallback(
    (page: MenuPageRow): TriState => {
      const pageChecked = draft.checkedPageKeys.has(page.menuKey);
      if (page.actions.length === 0) return pageChecked ? 'checked' : 'unchecked';
      let count = 0;
      for (const a of page.actions) {
        if (draft.checkedActionKeys.has(a.key)) count += 1;
      }
      if (pageChecked && count === page.actions.length) return 'checked';
      if (pageChecked || count > 0) return 'indeterminate';
      return 'unchecked';
    },
    [draft]
  );

  const getPagesTriState = useCallback(
    (pages: MenuPageRow[]): TriState => {
      if (pages.length === 0) return 'unchecked';
      let checkedCount = 0;
      let partialCount = 0;
      for (const p of pages) {
        const s = getPageTriState(p);
        if (s === 'checked') checkedCount += 1;
        else if (s === 'indeterminate') partialCount += 1;
      }
      if (checkedCount === pages.length) return 'checked';
      if (checkedCount > 0 || partialCount > 0) return 'indeterminate';
      return 'unchecked';
    },
    [getPageTriState]
  );

  // 勾选交互操作
  const togglePage = useCallback(
    (page: MenuPageRow) => {
      if (selectedIsSuperAdmin) return;
      setDraft((prev) => {
        const nextPages = new Set(prev.checkedPageKeys);
        const nextActions = new Set(prev.checkedActionKeys);
        const curState = (() => {
          const pc = nextPages.has(page.menuKey);
          if (page.actions.length === 0) return pc ? 'checked' : 'unchecked';
          const ac = page.actions.filter((a) => nextActions.has(a.key)).length;
          if (pc && ac === page.actions.length) return 'checked';
          if (pc || ac > 0) return 'indeterminate';
          return 'unchecked';
        })();

        if (curState === 'checked') {
          nextPages.delete(page.menuKey);
          for (const a of page.actions) nextActions.delete(a.key);
        } else {
          nextPages.add(page.menuKey);
          for (const a of page.actions) nextActions.add(a.key);
        }
        return { ...prev, checkedPageKeys: nextPages, checkedActionKeys: nextActions };
      });
    },
    [selectedIsSuperAdmin]
  );

  const togglePagesBatch = useCallback(
    (pages: MenuPageRow[]) => {
      if (selectedIsSuperAdmin || pages.length === 0) return;
      const curState = getPagesTriState(pages);
      const shouldCheck = curState !== 'checked';
      setDraft((prev) => {
        const nextPages = new Set(prev.checkedPageKeys);
        const nextActions = new Set(prev.checkedActionKeys);
        for (const p of pages) {
          if (shouldCheck) {
            nextPages.add(p.menuKey);
            for (const a of p.actions) nextActions.add(a.key);
          } else {
            nextPages.delete(p.menuKey);
            for (const a of p.actions) nextActions.delete(a.key);
          }
        }
        return { ...prev, checkedPageKeys: nextPages, checkedActionKeys: nextActions };
      });
    },
    [selectedIsSuperAdmin, getPagesTriState]
  );

  const toggleAction = useCallback(
    (page: MenuPageRow, action: ActionPermItem) => {
      if (selectedIsSuperAdmin) return;
      setDraft((prev) => {
        const nextPages = new Set(prev.checkedPageKeys);
        const nextActions = new Set(prev.checkedActionKeys);
        const currentlyChecked = nextActions.has(action.key);
        const isViewAction =
          action.label === '查看' || action.permCode.toLowerCase().endsWith(':view');

        if (currentlyChecked) {
          if (isViewAction) {
            nextPages.delete(page.menuKey);
            for (const a of page.actions) nextActions.delete(a.key);
          } else {
            nextActions.delete(action.key);
            const stillHasAny = page.actions.some((a) => nextActions.has(a.key));
            if (!stillHasAny) nextPages.delete(page.menuKey);
          }
        } else {
          nextPages.add(page.menuKey);
          nextActions.add(action.key);
          // 勾选任意写/敏感权限时，若存在「查看」权限自动联动勾选
          const viewAct = page.actions.find(
            (a) => a.label === '查看' || a.permCode.toLowerCase().endsWith(':view')
          );
          if (viewAct) nextActions.add(viewAct.key);
        }
        return { ...prev, checkedPageKeys: nextPages, checkedActionKeys: nextActions };
      });
    },
    [selectedIsSuperAdmin]
  );

  const handleSelectAllMenus = () => {
    if (selectedIsSuperAdmin) return;
    const allPages = getAllPages(menuModules);
    const nextPages = new Set<string>();
    const nextActions = new Set<string>();
    for (const p of allPages) {
      nextPages.add(p.menuKey);
      for (const a of p.actions) nextActions.add(a.key);
    }
    setDraft((prev) => ({
      ...prev,
      checkedPageKeys: nextPages,
      checkedActionKeys: nextActions,
    }));
  };

  const handleClearAllMenus = () => {
    if (selectedIsSuperAdmin) return;
    setDraft((prev) => ({
      ...prev,
      clearAll: true,
      checkedPageKeys: new Set(),
      checkedActionKeys: new Set(),
    }));
  };

  const handleResetDraft = () => {
    setDraft(cloneDraft(baseline));
    notify('已还原未保存的更改', 'info');
  };

  const handleToggleCollapse = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleToggleExpandAll = () => {
    if (allCollapsed) {
      setCollapsedKeys(new Set());
    } else {
      setCollapsedKeys(new Set(allCollapsibleKeys));
    }
  };

  const canSaveGrants = isDirty && menuModules.length > 0 && !selectedIsSuperAdmin && !saving && !bootLoading && !grantLoading &&
    (API_MODE === 'mock' || (grantSnapshot !== null && grantSnapshot.roleId === selectedRole?.id));

  const handleSaveGrants = async () => {
    if (!selectedRole || !canSaveGrants) return;
    const reqSeq = grantReqSeqRef.current;
    const roleId = selectedRole.id;
    const payload = serializeDraftForSave(draft, menuModules, grantSnapshot);
    setSaving(true);
    try {
      const saved = API_MODE === 'remote'
        ? await saveRoleMenuGrants(roleId, payload)
        : { ...payload, roleId, roleCode: selectedRole.code, roleName: selectedRole.name };
      if (saved?.roleId !== roleId) throw new Error('角色授权保存失败');
      if (API_MODE === 'mock') writeLocalGrantCache(roleId, saved);

      const scopeChanged = saved.dataScope !== baseline.dataScope;
      if (scopeChanged) {
        setRoles((prev) => prev.map((r) => r.id === roleId
          ? { ...r, dataScope: saved.dataScope, scopeLabel: DATA_SCOPE_CARD_MAP.get(saved.dataScope)?.label || r.scopeLabel }
          : r
        ));
      }
      if (reqSeq === grantReqSeqRef.current) {
        const committed = hydrateDraftFromSnapshot(saved, selectedRole, menuModules);
        setGrantSnapshot(saved);
        setBaseline(cloneDraft(committed));
        setDraft((current) => current === draft ? committed : current);
      }
      onRoleGrantsSaved(roleId, saved.deniedMenuKeys, scopeChanged ? saved.dataScope : undefined);
      notify(`已保存「${selectedRole.name}」权限配置`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '角色授权保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  // 管理成员弹窗操作
  const openMemberModal = () => {
    if (!selectedRole) return;
    const initialIds = new Set(selectedRoleMembers.map((m) => m.id));
    setMemberInitialIds(initialIds);
    setMemberDraftIds(new Set(initialIds));
    setMemberModalSearch('');
    setMemberModalOpen(true);
  };

  const memberDirty = useMemo(() => {
    if (memberDraftIds.size !== memberInitialIds.size) return true;
    for (const id of memberDraftIds) {
      if (!memberInitialIds.has(id)) return true;
    }
    return false;
  }, [memberDraftIds, memberInitialIds]);

  const handleSaveRoleMembers = async () => {
    if (!selectedRole || memberSaving || !memberDirty) return;
    if (selectedIsSuperAdmin && memberDraftIds.size === 0) {
      notify('超级管理员至少需保留 1 位成员', 'warning');
      return;
    }
    setMemberSaving(true);
    const nextIds = Array.from(memberDraftIds);
    try {
      const updatedRole = await assignOrgRoleMembers(selectedRole.id, nextIds);
      setRoles((prev) =>
        prev.map((r) =>
          r.id === selectedRole.id
            ? { ...r, memberIds: updatedRole.memberIds || nextIds, memberCount: nextIds.length }
            : r
        )
      );
      setOrgUsers((prev) =>
        prev.map((u) => {
          const shouldHave = memberDraftIds.has(u.id);
          const has = u.roleIds.includes(selectedRole.id);
          if (shouldHave === has) return u;
          const nextRoleIds = shouldHave
            ? [...u.roleIds, selectedRole.id]
            : u.roleIds.filter((id) => id !== selectedRole.id);
          const nextRoleNames = shouldHave
            ? Array.from(new Set([...u.roleNames, selectedRole.name]))
            : u.roleNames.filter((n) => n !== selectedRole.name);
          return { ...u, roleIds: nextRoleIds, roleNames: nextRoleNames };
        })
      );
      setMemberModalOpen(false);
      notify(`已更新「${selectedRole.name}」成员（${nextIds.length} 人）`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '成员保存失败', 'error');
    } finally {
      setMemberSaving(false);
    }
  };

  const filteredModalUsers = useMemo(() => {
    const kw = memberModalSearch.trim().toLowerCase();
    return orgUsers.filter((u) => {
      if (u.status === 'resigned') return false;
      if (!kw) return true;
      return (
        u.name.toLowerCase().includes(kw) ||
        u.username.toLowerCase().includes(kw) ||
        u.deptName.toLowerCase().includes(kw) ||
        u.title.toLowerCase().includes(kw)
      );
    });
  }, [orgUsers, memberModalSearch]);

  // 页签 3：个人特例列表过滤
  const filteredOverrides = useMemo(() => {
    const kw = overrideKeyword.trim().toLowerCase();
    return userActionOverrides.filter((item) => {
      if (overrideEffectFilter !== 'ALL' && item.effect !== overrideEffectFilter) return false;
      if (!kw) return true;
      const meta = ACTION_OVERRIDE_MAP.get(item.permission);
      const userObj = userMapById.get(item.userId) || userMapByName.get(item.userName);
      return (
        item.userName.toLowerCase().includes(kw) ||
        (userObj?.deptName.toLowerCase().includes(kw) ?? false) ||
        (meta?.label.toLowerCase().includes(kw) ?? false) ||
        (item.reason?.toLowerCase().includes(kw) ?? false)
      );
    });
  }, [userActionOverrides, overrideKeyword, overrideEffectFilter, userMapById, userMapByName]);

  const openAddOverrideModal = () => {
    setOverrideUserId('');
    setOverridePerm('data:export');
    setOverrideEffect('DENY');
    setOverrideReason('');
    setOverrideModalOpen(true);
  };

  const [overrideSaving, setOverrideSaving] = useState(false);
  const handleSubmitOverride = async () => {
    if (overrideSaving) return;
    const target = orgUsers.find((u) => u.id === overrideUserId);
    if (!target) {
      notify('请选择员工', 'warning');
      return;
    }
    setOverrideSaving(true);
    const saved = await onSetUserActionOverride(
      target.id,
      target.name,
      overridePerm,
      overrideEffect,
      overrideReason.trim() || undefined
    );
    setOverrideSaving(false);
    if (saved) setOverrideModalOpen(false);
  };

  const activeScopeMeta = DATA_SCOPE_CARD_MAP.get(draft.dataScope) || DATA_SCOPE_CARDS[0];

  /* ============================================================================
   * 渲染单行菜单 × 按钮权限矩阵
   * ========================================================================== */

  const renderPageRow = (page: MenuPageRow, indentClass: string) => {
    const pageTri = getPageTriState(page);
    const disabledByEdition = isFeatureDisabled(page.featureKey);
    const PageIcon = getNavIcon(page.icon);

    return (
      <div
        key={page.menuKey}
        className={`grid grid-cols-1 border-b border-[#EDF2F7] bg-white transition-colors hover:bg-[#F8FAFC] md:grid-cols-[204px_minmax(0,1fr)] lg:grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)] ${
          disabledByEdition ? 'opacity-65' : ''
        }`}
      >
        {/* 左列：页面勾选与名称 */}
        <div
          onClick={() => togglePage(page)}
          className={`flex min-h-[42px] cursor-pointer items-center gap-2 border-b border-[#EDF2F7] py-2 pr-3 md:min-h-0 md:border-b-0 md:border-r md:py-2.5 ${indentClass} ${
            selectedIsSuperAdmin ? 'cursor-default' : ''
          }`}
        >
          <MatrixCheckbox
            state={pageTri}
            disabled={selectedIsSuperAdmin}
            onChange={() => togglePage(page)}
            ariaLabel={`勾选页面 ${page.title}`}
          />
          <PageIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={1.85} />
          <span
            className={`truncate text-[12.5px] font-medium ${
              disabledByEdition
                ? 'text-slate-400'
                : pageTri !== 'unchecked'
                ? 'text-slate-900'
                : 'text-slate-600'
            }`}
            title={page.title}
          >
            {page.title}
          </span>
          {disabledByEdition && (
            <span className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
              未启用
            </span>
          )}
        </div>

        {/* 右列：横向操作与字段权限复选框胶囊组（手机端 >=36px 触控热区） */}
        <div className="flex flex-wrap items-center gap-1.5 px-3.5 py-2.5 md:px-5 md:py-2">
          {page.actions.length === 0 ? (
            <span className="text-[11.5px] text-slate-400">仅页面访问</span>
          ) : (
            page.actions.map((action) => {
              const checked = draft.checkedActionKeys.has(action.key);
              return (
                <button
                  key={action.key}
                  type="button"
                  disabled={selectedIsSuperAdmin}
                  onClick={() => toggleAction(page, action)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-all select-none active:scale-[0.98] md:h-[26px] md:min-h-0 md:rounded-md md:px-2 md:text-[11.5px] ${
                    checked
                      ? 'border-[#C7D8FE] bg-[#EEF3FF]/85 font-medium text-[#1D46B8]'
                      : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#93B4FD] hover:bg-[#F8FAFF] hover:text-slate-900'
                  } ${selectedIsSuperAdmin ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
                >
                  <span
                    className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border transition-colors ${
                      checked
                        ? 'border-[#2356D8] bg-[#2356D8] text-white'
                        : 'border-[#CBD5E1] bg-white text-transparent'
                    }`}
                  >
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                  <span className="whitespace-nowrap">{action.label}</span>
                  {action.sensitive && (
                    <span
                      title="敏感操作"
                      className={`h-1.5 w-1.5 rounded-full ${
                        checked ? 'bg-[#D97706]' : 'bg-[#D97706]/50'
                      }`}
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const renderRoleDirectoryContent = (isDrawer = false) => (
    <>
      <div className="shrink-0 border-b border-[#EDF2F7] p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={roleKeyword}
            onChange={(e) => setRoleKeyword(e.target.value)}
            placeholder="搜角色名"
            className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-7 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-[#CBD5E1] focus:border-[#2356D8] focus:bg-white focus:ring-2 focus:ring-[#2356D8]/15 md:h-8"
          />
          {roleKeyword && (
            <button
              type="button"
              onClick={() => setRoleKeyword('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              aria-label="清空搜索"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-1.5 pb-6">
        {bootLoading ? (
          <div className="space-y-2 px-3 py-3">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="h-8 animate-pulse rounded-md bg-[#F3F6FA]" />
            ))}
          </div>
        ) : groupedRoles.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-slate-400">未找到匹配角色</div>
        ) : (
          groupedRoles.map(([groupName, items]) => (
            <div key={groupName} className="mb-1.5">
              <div className="flex items-center justify-between px-3.5 pb-1 pt-2 text-[11px] font-semibold text-slate-400">
                <span>{groupName}</span>
                <span className="px-1.5 tabular-nums">{items.length}</span>
              </div>
              <div>
                {items.map((role) => {
                  const active = selectedRole?.id === role.id;
                  const scopeMeta =
                    DATA_SCOPE_CARD_MAP.get(role.dataScope) || DATA_SCOPE_CARDS[3];
                  const roleSuper = isSuperAdminRole(role);
                  const liveMemberCount = getRoleMembers(role).length || role.memberCount;

                  return (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => {
                        setSelectedRoleId(role.id);
                        if (isDrawer) setMobileRoleDrawerOpen(false);
                      }}
                      className={`group relative flex w-full items-center justify-between gap-2 px-3.5 text-left transition-colors ${
                        isDrawer ? 'min-h-[44px]' : 'h-9'
                      } ${
                        active
                          ? 'bg-[#EEF3FF]/75 font-semibold text-[#1D46B8]'
                          : 'text-slate-700 hover:bg-[#F8FAFC] hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={isDrawer ? 'perm-role-active-bar-m' : 'perm-role-active-bar'}
                          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                          className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r-full bg-[#2356D8]"
                        />
                      )}
                      <span className="flex min-w-0 items-center gap-2">
                        <Tooltip title={scopeMeta.label} placement="right">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: scopeMeta.dotColor }}
                          />
                        </Tooltip>
                        <span className="truncate text-[12.5px]">{role.name}</span>
                        {roleSuper && (
                          <ShieldCheck className="h-3 w-3 shrink-0 text-[#2356D8]" />
                        )}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[10.5px] font-medium leading-none tabular-nums ${
                          active
                            ? 'bg-white text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                            : 'text-slate-400'
                        }`}
                      >
                        {liveMemberCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="relative z-10 shrink-0 space-y-1.5 border-t border-[#E2E8F0] bg-[#FAFBFD] px-3.5 py-2 text-[10.5px] text-slate-500 shadow-[0_-6px_14px_-6px_rgba(15,23,42,0.08)]">
        <div className="flex items-center justify-between text-slate-400">
          <span className="tabular-nums">共 {roles.length} 个角色</span>
          <span>数据范围</span>
        </div>
        <div className="flex items-center justify-between gap-1.5">
          {DATA_SCOPE_CARDS.map((item) => (
            <Tooltip key={item.value} title={item.label}>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.dotColor }}
                />
                <span>{item.shortLabel}</span>
              </span>
            </Tooltip>
          ))}
        </div>
      </div>
    </>
  );

  /* ============================================================================
   * 主体渲染
   * ========================================================================== */

  return (
    <div className="flex min-h-[540px] flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] md:h-[calc(100vh-140px)] md:max-h-[880px] md:flex-row">
      {/* ======================== 手机端顶部当前角色选择栏 (<768px) ======================== */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3 py-2.5 md:hidden">
        <button
          type="button"
          onClick={() => setMobileRoleDrawerOpen(true)}
          className="flex min-h-[42px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-[#DCE3EE] bg-white px-3 py-1.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition active:scale-[0.99]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: activeScopeMeta.dotColor }}
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-slate-900">
                <span className="truncate">{selectedRole?.name || '请选择角色'}</span>
                {selectedIsSuperAdmin && (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                )}
              </span>
              <span className="block truncate text-[10.5px] tabular-nums text-slate-400">
                {activeScopeMeta.label} · {selectedRoleMembers.length} 人 · 共 {roles.length} 个角色
              </span>
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-[#2356D8]">
            <span>切换</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>
      </div>

      {/* ======================== 左栏：角色目录（平板 208px 可折叠 / 桌面 244px） ======================== */}
      {!roleRailCollapsed && (
        <aside className="hidden shrink-0 flex-col border-r border-[#EDF2F7] bg-white md:flex md:w-[208px] lg:w-[224px] xl:w-[244px]">
          {renderRoleDirectoryContent(false)}
        </aside>
      )}

      {/* ======================== 右栏：单层白卡主工作区 ======================== */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
        {!selectedRole ? (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState icon={<ShieldCheck className="h-5 w-5" />} title="请选择角色" />
          </div>
        ) : (
          <>
            {/* 1. 顶部角色操作条 */}
            <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-white px-3.5 py-2 md:px-5">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <RailCollapseButton
                  collapsed={roleRailCollapsed}
                  onToggle={() => setRoleRailCollapsed((v) => !v)}
                  label="角色目录"
                  className="hidden md:inline-flex"
                />
                <span
                  className="hidden truncate text-[14px] font-semibold text-slate-900 md:inline"
                  title={
                    selectedRole.code
                      ? `${selectedRole.name}（${selectedRole.code}）`
                      : selectedRole.name
                  }
                >
                  {selectedRole.name}
                </span>
                <span className="hidden items-center gap-1 text-xs tabular-nums text-slate-500 md:inline-flex">
                  <Users className="h-3.5 w-3.5 text-slate-400" />
                  {selectedRoleMembers.length} 人
                </span>
                {selectedIsSuperAdmin ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                    <ShieldCheck className="h-3 w-3 text-[#2356D8]" />
                    <span>内置超管 · 全部权限</span>
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${activeScopeMeta.badgeClass}`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: activeScopeMeta.dotColor }}
                    />
                    {activeScopeMeta.label}
                  </span>
                )}
              </div>

              {activeSubTab !== 'overrides' ? (
                <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
                  {isDirty && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                      未保存
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!isDirty || saving || selectedIsSuperAdmin}
                    onClick={handleResetDraft}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-transparent px-2.5 text-xs font-medium text-slate-600 transition hover:border-[#E2E8F0] hover:bg-[#F3F6FA] hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 md:h-8"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    重置
                  </button>
                  <button
                    type="button"
                    disabled={!canSaveGrants}
                    onClick={() => void handleSaveGrants()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2356D8] px-3.5 text-xs font-semibold text-white shadow-[0_1px_2px_rgba(35,86,216,0.22)] transition hover:bg-[#1B44B0] disabled:cursor-not-allowed disabled:bg-[#F1F5F9] disabled:text-slate-400 disabled:ring-1 disabled:ring-inset disabled:ring-[#E2E8F0] disabled:shadow-none md:h-8"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>保存配置</span>
                  </button>
                </div>
              ) : (
                isDirty && (
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('menus')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80 transition hover:bg-amber-100/70"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                    角色权限有未保存修改
                  </button>
                )
              )}
            </header>

            {/* 2. 内部 3 个分段页签条（单行横滑无折行） */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD]/80 px-3.5 py-1.5 md:px-5 md:py-2">
              <div
                style={{
                  maskImage:
                    'linear-gradient(to right, black 0%, black calc(100% - 14px), transparent 100%)',
                  WebkitMaskImage:
                    'linear-gradient(to right, black 0%, black calc(100% - 14px), transparent 100%)',
                }}
                className="no-scrollbar max-w-full overflow-x-auto pr-3"
              >
                <SegmentedTabs
                  layoutId="perm-studio-subtabs"
                  className="!flex-nowrap shrink-0"
                  value={activeSubTab}
                  onChange={(v) => setActiveSubTab(v as typeof activeSubTab)}
                  options={[
                    { value: 'menus', label: '菜单与操作权限' },
                    {
                      value: 'scope',
                      label: '数据范围与成员',
                      count: selectedRoleMembers.length,
                    },
                    {
                      value: 'overrides',
                      label: '个人特例',
                      count: userActionOverrides.length,
                    },
                  ]}
                />
              </div>

              {activeSubTab === 'menus' && (
                <div className="flex items-center gap-2 text-[11.5px] tabular-nums text-slate-500">
                  <span>
                    菜单{' '}
                    <strong className="font-semibold text-slate-800">
                      {permissionCounts.checkedPages}
                    </strong>
                    /{permissionCounts.totalPages}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    按钮{' '}
                    <strong className="font-semibold text-slate-800">
                      {permissionCounts.checkedActions}
                    </strong>
                    /{permissionCounts.totalActions}
                  </span>
                </div>
              )}

              {activeSubTab === 'overrides' && (
                <button
                  type="button"
                  onClick={openAddOverrideModal}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2356D8] px-3 text-xs font-semibold text-white transition hover:bg-[#1B44B0] md:h-8"
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加个人特例
                </button>
              )}
            </div>

            {/* 3. 页签内容画布（角色与页签切换平滑淡入） */}
            <motion.div
              key={`${selectedRole.id}-${activeSubTab}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              {/* ======================== 页签 1：菜单与操作权限 ======================== */}
              {activeSubTab === 'menus' && (
                <>
                  {/* 精简控制行 */}
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-white px-3.5 py-2.5 md:px-5">
                    <div className="relative w-full sm:w-60">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={menuKeyword}
                        onChange={(e) => setMenuKeyword(e.target.value)}
                        placeholder="搜索菜单或操作权限"
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-7 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-[#CBD5E1] focus:border-[#2356D8] focus:bg-white focus:ring-2 focus:ring-[#2356D8]/15 md:h-8"
                      />
                      {menuKeyword && (
                        <button
                          type="button"
                          onClick={() => setMenuKeyword('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          aria-label="清空菜单搜索"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] text-slate-500">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                        敏感操作
                      </span>
                      <span className="h-3.5 w-px bg-[#E2E8F0]" />
                      <button
                        type="button"
                        onClick={handleToggleExpandAll}
                        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-slate-600 transition hover:bg-[#F3F6FA] hover:text-slate-900"
                      >
                        {allCollapsed ? (
                          <>
                            <ChevronsUpDown className="h-3.5 w-3.5" />
                            展开全部
                          </>
                        ) : (
                          <>
                            <ChevronsDownUp className="h-3.5 w-3.5" />
                            收起全部
                          </>
                        )}
                      </button>

                      {!selectedIsSuperAdmin && (
                        <>
                          <span className="h-3.5 w-px bg-[#E2E8F0]" />
                          <button
                            type="button"
                            onClick={handleSelectAllMenus}
                            className="inline-flex h-7 items-center rounded-md px-2 font-medium text-[#2356D8] transition hover:bg-[#EEF3FF]"
                          >
                            全选
                          </button>
                          <button
                            type="button"
                            onClick={handleClearAllMenus}
                            className="inline-flex h-7 items-center rounded-md px-2 text-slate-500 transition hover:bg-[#F3F6FA] hover:text-slate-800"
                          >
                            清空
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 两列结构化「菜单 × 按钮权限矩阵表」 */}
                  <div className="relative flex-1 overflow-y-auto">
                    {grantLoading && (
                      <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 backdrop-blur-[1px]">
                        <span className="inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" />
                          加载权限中
                        </span>
                      </div>
                    )}

                    {/* 固定表头 */}
                    <div className="sticky top-0 z-10 hidden grid-cols-[204px_minmax(0,1fr)] border-b border-[#E2E8F0] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500 md:grid lg:grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)]">
                      <div className="border-r border-[#EDF2F7] px-5 py-2">菜单模块</div>
                      <div className="px-5 py-2">操作与字段权限</div>
                    </div>

                    {visibleModules.length === 0 ? (
                      <EmptyState
                        icon={<Search className="h-5 w-5" />}
                        title="未找到匹配的菜单或权限"
                        action={
                          <button
                            type="button"
                            onClick={() => setMenuKeyword('')}
                            className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#F8FAFC]"
                          >
                            清除筛选
                          </button>
                        }
                      />
                    ) : (
                      <div>
                        {visibleModules.map((mod) => {
                          const modPages = getModuleAllPages(mod);
                          const modTri = getPagesTriState(modPages);
                          const modCollapseKey = `mod:${mod.menuKey}`;
                          const isModCollapsed =
                            !menuKeyword.trim() && collapsedKeys.has(modCollapseKey);
                          const modDisabled = isFeatureDisabled(mod.featureKey);
                          const ModIcon = getNavIcon(mod.icon);
                          const accent = getModuleAccent(mod.menuKey);

                          const modCheckedPages = modPages.filter((p) =>
                            draft.checkedPageKeys.has(p.menuKey)
                          ).length;
                          const modTotalActions = modPages.reduce(
                            (sum, p) => sum + p.actions.length,
                            0
                          );
                          const modCheckedActions = modPages.reduce(
                            (sum, p) =>
                              sum +
                              p.actions.filter((a) => draft.checkedActionKeys.has(a.key)).length,
                            0
                          );

                          return (
                            <React.Fragment key={mod.menuKey}>
                              {/* 一级模块目录行 */}
                              <div
                                className={`grid grid-cols-1 border-b border-[#EDF2F7] bg-[#F8FAFC]/85 transition-colors hover:bg-[#F3F6FA] md:grid-cols-[204px_minmax(0,1fr)] lg:grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)] ${
                                  modDisabled ? 'opacity-65' : ''
                                }`}
                              >
                                <div className="flex min-h-[44px] items-center gap-2 border-b border-[#EDF2F7] px-3.5 py-2 md:min-h-0 md:border-b-0 md:border-r md:py-2.5">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleCollapse(modCollapseKey)}
                                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-white hover:text-slate-700"
                                    aria-label={isModCollapsed ? '展开模块' : '收起模块'}
                                  >
                                    {isModCollapsed ? (
                                      <ChevronRight className="h-3.5 w-3.5" />
                                    ) : (
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <MatrixCheckbox
                                    state={modTri}
                                    disabled={selectedIsSuperAdmin}
                                    onChange={() => togglePagesBatch(modPages)}
                                    ariaLabel={`勾选模块 ${mod.title}`}
                                  />
                                  <span
                                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${accent.softBg} ${accent.softText}`}
                                  >
                                    <ModIcon className="h-3 w-3" strokeWidth={2} />
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleCollapse(modCollapseKey)}
                                    className="min-w-0 flex-1 truncate text-left text-[12.5px] font-semibold text-slate-900"
                                  >
                                    {mod.title}
                                  </button>
                                  {modDisabled && (
                                    <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                      未启用
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center justify-between gap-2 px-4 py-2 md:px-5">
                                  <span className="text-[11.5px] tabular-nums text-slate-400">
                                    已选 {modCheckedPages}/{modPages.length} 页 ·{' '}
                                    {modCheckedActions}/{modTotalActions} 项操作
                                  </span>
                                  {!selectedIsSuperAdmin && (
                                    <button
                                      type="button"
                                      onClick={() => togglePagesBatch(modPages)}
                                      className="text-[11.5px] font-medium text-[#2356D8] transition hover:underline"
                                    >
                                      {modTri === 'checked' ? '取消本模块' : '全选本模块'}
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* 展开后的子分组与页面行 */}
                              {!isModCollapsed && (
                                <>
                                  {mod.directPages.map((page) =>
                                    renderPageRow(page, 'pl-4 md:pl-10')
                                  )}

                                  {mod.groups.map((grp) => {
                                    const grpTri = getPagesTriState(grp.pages);
                                    const grpCollapseKey = `grp:${grp.menuKey}`;
                                    const isGrpCollapsed =
                                      !menuKeyword.trim() && collapsedKeys.has(grpCollapseKey);
                                    const grpDisabled = isFeatureDisabled(grp.featureKey);

                                    return (
                                      <React.Fragment key={grp.menuKey}>
                                        <div
                                          className={`grid grid-cols-1 border-b border-[#EDF2F7] bg-[#FCFDFE] transition-colors hover:bg-[#F8FAFC] md:grid-cols-[204px_minmax(0,1fr)] lg:grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)] ${
                                            grpDisabled ? 'opacity-65' : ''
                                          }`}
                                        >
                                          <div className="flex min-h-[40px] items-center gap-2 border-b border-[#EDF2F7] py-2 pl-4 pr-3 md:min-h-0 md:border-b-0 md:border-r md:pl-7">
                                            <button
                                              type="button"
                                              onClick={() => handleToggleCollapse(grpCollapseKey)}
                                              className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 hover:text-slate-700"
                                              aria-label={isGrpCollapsed ? '展开分组' : '收起分组'}
                                            >
                                              {isGrpCollapsed ? (
                                                <ChevronRight className="h-3 w-3" />
                                              ) : (
                                                <ChevronDown className="h-3 w-3" />
                                              )}
                                            </button>
                                            <MatrixCheckbox
                                              state={grpTri}
                                              disabled={selectedIsSuperAdmin}
                                              onChange={() => togglePagesBatch(grp.pages)}
                                              ariaLabel={`勾选分组 ${grp.title}`}
                                            />
                                            <button
                                              type="button"
                                              onClick={() => handleToggleCollapse(grpCollapseKey)}
                                              className="min-w-0 flex-1 truncate text-left text-[12px] font-semibold text-slate-600"
                                            >
                                              {grp.title}
                                            </button>
                                            {grpDisabled && (
                                              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                                                未启用
                                              </span>
                                            )}
                                          </div>

                                          <div className="flex items-center justify-between px-4 py-1.5 md:px-5">
                                            <span className="text-[11px] tabular-nums text-slate-400">
                                              {
                                                grp.pages.filter((p) =>
                                                  draft.checkedPageKeys.has(p.menuKey)
                                                ).length
                                              }
                                              /{grp.pages.length} 项页面
                                            </span>
                                            {!selectedIsSuperAdmin && (
                                              <button
                                                type="button"
                                                onClick={() => togglePagesBatch(grp.pages)}
                                                className="text-[11px] text-slate-500 transition hover:text-[#2356D8]"
                                              >
                                                {grpTri === 'checked' ? '取消本组' : '全选本组'}
                                              </button>
                                            )}
                                          </div>
                                        </div>

                                        {!isGrpCollapsed &&
                                          grp.pages.map((page) =>
                                            renderPageRow(page, 'pl-5 md:pl-12')
                                          )}
                                      </React.Fragment>
                                    );
                                  })}
                                </>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* ======================== 页签 2：数据范围与成员 ======================== */}
              {activeSubTab === 'scope' && (
                <div className="flex-1 overflow-y-auto px-3.5 py-4 md:px-5">
                  {/* 上半区：4 格数据权限范围选择器（手机 2x2，桌面 4 列） */}
                  <div>
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">数据权限范围</span>
                      {selectedIsSuperAdmin && (
                        <span className="text-[11px] text-slate-400">
                          超级管理员固定全公司可见
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
                      {DATA_SCOPE_CARDS.map((opt) => {
                        const selected = draft.dataScope === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={selectedIsSuperAdmin}
                            onClick={() =>
                              setDraft((prev) => ({ ...prev, dataScope: opt.value }))
                            }
                            className={`relative flex flex-col items-start rounded-xl border p-3.5 text-left transition-all ${
                              selected
                                ? 'border-[#2356D8] bg-[#EEF3FF]/40 ring-2 ring-[#2356D8]'
                                : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD] hover:bg-[#FAFBFD]'
                            } ${selectedIsSuperAdmin ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F3F6FA]">
                                {opt.icon}
                              </span>
                              <span
                                className={`flex h-4 w-4 items-center justify-center rounded-full border transition-colors ${
                                  selected
                                    ? 'border-[#2356D8] bg-[#2356D8] text-white'
                                    : 'border-[#CBD5E1] bg-white'
                                }`}
                              >
                                {selected && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                              </span>
                            </div>
                            <div className="mt-2.5 text-[13px] font-semibold text-slate-900">
                              {opt.label}
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-slate-500">{opt.brief}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 下半区：该角色真实在职成员列表 */}
                  <div className="mt-6 border-t border-[#EDF2F7] pt-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-700">角色成员</span>
                        <span className="rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                          {selectedRoleMembers.length} 人
                        </span>
                      </div>

                      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                        <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
                          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={memberKeyword}
                            onChange={(e) => setMemberKeyword(e.target.value)}
                            placeholder="搜姓名、部门或职务"
                            className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-7 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#2356D8] focus:bg-white focus:ring-2 focus:ring-[#2356D8]/15 md:h-8"
                          />
                          {memberKeyword && (
                            <button
                              type="button"
                              onClick={() => setMemberKeyword('')}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                              aria-label="清空成员搜索"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={openMemberModal}
                          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-3 text-xs font-semibold text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white md:h-8"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          管理成员
                        </button>
                      </div>
                    </div>

                    {filteredRoleMembers.length === 0 ? (
                      <div className="rounded-lg border border-[#EDF2F7] py-10">
                        <EmptyState
                          icon={<Users className="h-5 w-5" />}
                          title={memberKeyword ? '未找到匹配成员' : '该角色暂未分配在职成员'}
                          action={
                            !memberKeyword ? (
                              <button
                                type="button"
                                onClick={openMemberModal}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2356D8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1B44B0]"
                              >
                                <UserPlus className="h-3.5 w-3.5" />
                                分配成员
                              </button>
                            ) : undefined
                          }
                        />
                      </div>
                    ) : (
                      <>
                        {/* 手机端角色成员卡片列表 (<768px) */}
                        <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#EDF2F7] bg-white md:hidden">
                          {filteredRoleMembers.map((member) => (
                            <div
                              key={member.id}
                              className="flex items-center justify-between gap-2.5 px-3.5 py-3"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <AvatarChip name={member.name} size="sm" />
                                <div className="min-w-0 leading-tight">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-[13px] font-semibold text-slate-900">
                                      {member.name}
                                    </span>
                                    <span className="truncate font-mono text-[10.5px] text-slate-400">
                                      @{member.username}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 truncate text-[11px] text-slate-500">
                                    {[member.deptName, member.title || member.primaryRole]
                                      .filter(Boolean)
                                      .join(' · ') || '-'}
                                  </div>
                                </div>
                              </div>
                              <StatusBadge
                                value={member.status === 'disabled' ? '已停用' : '在职'}
                              />
                            </div>
                          ))}
                        </div>

                        {/* 平板与桌面端成员表 (>=768px) */}
                        <div className="hidden overflow-x-auto rounded-lg border border-[#EDF2F7] md:block">
                        <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500">
                              <th className="px-4 py-2.5">成员</th>
                              <th className="px-4 py-2.5">所属部门</th>
                              <th className="px-4 py-2.5">职务</th>
                              <th className="px-4 py-2.5 text-right">状态</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EDF2F7] bg-white">
                            {filteredRoleMembers.map((member) => (
                              <tr
                                key={member.id}
                                className="transition-colors hover:bg-[#F8FAFC]"
                              >
                                <td className="px-4 py-2.5">
                                  <div className="flex items-center gap-2.5">
                                    <AvatarChip name={member.name} size="sm" />
                                    <div className="min-w-0">
                                      <div className="font-semibold text-slate-900">
                                        {member.name}
                                      </div>
                                      <div className="font-mono text-[11px] text-slate-400">
                                        @{member.username}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-4 py-2.5 text-slate-600">
                                  {member.deptName || '-'}
                                </td>
                                <td className="px-4 py-2.5 text-slate-700">
                                  {member.title || member.primaryRole || '-'}
                                </td>
                                <td className="px-4 py-2.5 text-right">
                                  <StatusBadge
                                    value={member.status === 'disabled' ? '已停用' : '在职'}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* ======================== 页签 3：个人特例授权 ======================== */}
              {activeSubTab === 'overrides' && (
                <>
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-white px-3.5 py-2.5 md:px-5">
                    <div className="relative w-full sm:w-60">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={overrideKeyword}
                        onChange={(e) => setOverrideKeyword(e.target.value)}
                        placeholder={API_MODE === 'mock' ? '搜员工、权限或原因' : '搜员工或权限'}
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-7 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#2356D8] focus:bg-white focus:ring-2 focus:ring-[#2356D8]/15 md:h-8"
                      />
                      {overrideKeyword && (
                        <button
                          type="button"
                          onClick={() => setOverrideKeyword('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          aria-label="清空特例搜索"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1 rounded-lg bg-[#F3F6FA] p-0.5 text-[11.5px]">
                      {(
                        [
                          { value: 'ALL', label: '全部' },
                          { value: 'ALLOW', label: '特例允许' },
                          { value: 'DENY', label: '特例禁止' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setOverrideEffectFilter(opt.value)}
                          className={`rounded-md px-2.5 py-1 font-medium transition ${
                            overrideEffectFilter === opt.value
                              ? 'bg-white text-[#1D46B8] shadow-sm'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto">
                    {filteredOverrides.length === 0 ? (
                      <EmptyState
                        icon={<UserCheck className="h-5 w-5" />}
                        title={
                          userActionOverrides.length === 0
                            ? '暂未配置个人特例授权'
                            : '未找到匹配的个人特例'
                        }
                        action={
                          userActionOverrides.length === 0 ? (
                            <button
                              type="button"
                              onClick={openAddOverrideModal}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2356D8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1B44B0]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              添加个人特例
                            </button>
                          ) : undefined
                        }
                      />
                    ) : (
                      <>
                        {/* 手机端个人特例操作卡片流 (<768px) */}
                        <div className="divide-y divide-[#EDF2F7] md:hidden">
                          {filteredOverrides.map((item) => {
                            const meta = ACTION_OVERRIDE_MAP.get(item.permission);
                            const userObj =
                              userMapById.get(item.userId) || userMapByName.get(item.userName);
                            const isAllow = item.effect === 'ALLOW';
                            return (
                              <div
                                key={`${item.userId}-${item.permission}`}
                                className="space-y-2.5 px-3.5 py-3.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <AvatarChip name={item.userName} size="sm" />
                                    <div className="min-w-0 leading-tight">
                                      <div className="truncate text-[13px] font-semibold text-slate-900">
                                        {item.userName}
                                      </div>
                                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                                        {[userObj?.deptName, userObj?.title]
                                          .filter(Boolean)
                                          .join(' · ') || '-'}
                                      </div>
                                    </div>
                                  </div>
                                  {isAllow ? (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                                      <CheckCircle2 className="h-3 w-3" />
                                      特例允许
                                    </span>
                                  ) : (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-inset ring-rose-200/80">
                                      <Ban className="h-3 w-3" />
                                      特例禁止
                                    </span>
                                  )}
                                </div>

                                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs">
                                  <div className="flex items-center gap-1.5 font-medium text-slate-800">
                                    {meta?.icon}
                                    <span>{meta?.label || item.permission}</span>
                                  </div>
                                  {API_MODE === 'mock' && item.reason && (
                                    <div className="mt-1 text-[11px] text-slate-500">
                                      {item.reason}
                                    </div>
                                  )}
                                </div>

                                <div className="flex justify-end">
                                  <Popconfirm
                                    title={`恢复 ${item.userName} 的默认角色权限？`}
                                    okText="确认恢复"
                                    cancelText="取消"
                                    onConfirm={() =>
                                      onSetUserActionOverride(
                                        item.userId,
                                        item.userName,
                                        item.permission,
                                        'CLEAR'
                                      )
                                    }
                                  >
                                    <button
                                      type="button"
                                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DCE3EE] bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-[#93B4FD] hover:text-[#2356D8]"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" />
                                      <span>恢复继承</span>
                                    </button>
                                  </Popconfirm>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* 平板与桌面端个人特例表 (>=768px) */}
                        <div className="hidden overflow-x-auto md:block">
                        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                          <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500">
                            <tr>
                              <th className="px-5 py-2.5">员工</th>
                              <th className="px-4 py-2.5">部门</th>
                              <th className="px-4 py-2.5">权限动作</th>
                              <th className="px-4 py-2.5">状态</th>
                              {API_MODE === 'mock' && <th className="px-4 py-2.5">原因</th>}
                              <th className="px-5 py-2.5 text-right">操作</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EDF2F7] bg-white">
                            {filteredOverrides.map((item) => {
                              const meta = ACTION_OVERRIDE_MAP.get(item.permission);
                              const userObj =
                                userMapById.get(item.userId) || userMapByName.get(item.userName);
                              const isAllow = item.effect === 'ALLOW';
                              return (
                                <tr
                                  key={`${item.userId}-${item.permission}`}
                                  className="transition-colors hover:bg-[#F8FAFC]"
                                >
                                  <td className="px-5 py-3">
                                    <div className="flex items-center gap-2.5">
                                      <AvatarChip name={item.userName} size="sm" />
                                      <div className="min-w-0">
                                        <div className="font-semibold text-slate-900">
                                          {item.userName}
                                        </div>
                                        {userObj?.title && (
                                          <div className="text-[11px] text-slate-400">
                                            {userObj.title}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-slate-600">
                                    {userObj?.deptName || '-'}
                                  </td>
                                  <td className="px-4 py-3">
                                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                                      {meta?.icon}
                                      {meta?.label || item.permission}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3">
                                    {isAllow ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                                        <CheckCircle2 className="h-3 w-3" />
                                        特例允许
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-inset ring-rose-200/80">
                                        <Ban className="h-3 w-3" />
                                        特例禁止
                                      </span>
                                    )}
                                  </td>
                                  {API_MODE === 'mock' && <td className="max-w-[240px] truncate px-4 py-3 text-slate-500">
                                    {item.reason || '-'}
                                  </td>}
                                  <td className="px-5 py-3 text-right">
                                    <Popconfirm
                                      title={`恢复 ${item.userName} 的默认角色权限？`}
                                      okText="确认恢复"
                                      cancelText="取消"
                                      onConfirm={() =>
                                        onSetUserActionOverride(
                                          item.userId,
                                          item.userName,
                                          item.permission,
                                          'CLEAR'
                                        )
                                      }
                                    >
                                      <button
                                        type="button"
                                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                        恢复继承
                                      </button>
                                    </Popconfirm>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      </>
                    )}
                  </div>
                </>
              )}
            </motion.div>
          </>
        )}
      </section>

      {/* ======================== 手机端角色目录滑出抽屉 ======================== */}
      <Drawer
        open={mobileRoleDrawerOpen}
        onClose={() => setMobileRoleDrawerOpen(false)}
        title="选择角色"
        subtitle={`共 ${roles.length} 个角色`}
        widthClass="max-w-sm"
        allowFullscreen={false}
        bodyClassName="!flex !flex-col !p-0"
      >
        {renderRoleDirectoryContent(true)}
      </Drawer>

      {/* ======================== 弹窗 1：添加个人特例 ======================== */}
      <Modal
        open={overrideModalOpen}
        onClose={() => !overrideSaving && setOverrideModalOpen(false)}
        title="添加个人特例授权"
        icon={<UserCheck className="h-4 w-4" />}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              disabled={overrideSaving}
              onClick={() => setOverrideModalOpen(false)}
              className="h-8 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-xs font-medium text-slate-600 transition hover:bg-[#F8FAFC]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!overrideUserId || overrideSaving}
              onClick={handleSubmitOverride}
              className="h-8 rounded-lg bg-[#2356D8] px-4 text-xs font-semibold text-white transition hover:bg-[#1B44B0] disabled:cursor-not-allowed disabled:bg-[#F1F5F9] disabled:text-slate-400 disabled:ring-1 disabled:ring-inset disabled:ring-[#E2E8F0]"
            >
              {overrideSaving ? '保存中…' : '确认保存'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {/* 选择在职员工 */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">选择员工</label>
            <Select
              showSearch
              aria-label="选择员工"
              disabled={overrideSaving}
              value={overrideUserId || undefined}
              onChange={(val) => setOverrideUserId(val)}
              placeholder="搜索姓名、账号或部门"
              optionFilterProp="label"
              className="w-full"
              options={orgUsers
                .filter((u) => u.status !== 'resigned')
                .map((u) => ({
                  value: u.id,
                  label: `${u.name} · ${u.deptName || '未分配部门'}${u.title ? ` (${u.title})` : ''}`,
                }))}
            />
          </div>

          {/* 选择权限动作 */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">权限动作</label>
            <div className="grid grid-cols-2 gap-2">
              {ACTION_OVERRIDE_LIST.map((act) => {
                const active = overridePerm === act.code;
                return (
                  <button
                    key={act.code}
                    type="button"
                    disabled={overrideSaving}
                    aria-pressed={active}
                    onClick={() => setOverridePerm(act.code)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF]/60 font-semibold text-[#1D46B8] ring-1 ring-[#2356D8]'
                        : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#9BB8FD]'
                    }`}
                  >
                    {act.icon}
                    <span className="truncate">{act.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 特例策略 */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">授权策略</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={overrideSaving}
                aria-pressed={overrideEffect === 'ALLOW'}
                onClick={() => setOverrideEffect('ALLOW')}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2.5 text-xs font-semibold transition ${
                  overrideEffect === 'ALLOW'
                    ? 'border-[#0F8A5F] bg-emerald-50 text-[#0F8A5F] ring-1 ring-[#0F8A5F]'
                    : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-emerald-300'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                特例允许
              </button>
              <button
                type="button"
                disabled={overrideSaving}
                aria-pressed={overrideEffect === 'DENY'}
                onClick={() => setOverrideEffect('DENY')}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2.5 text-xs font-semibold transition ${
                  overrideEffect === 'DENY'
                    ? 'border-[#DC2626] bg-rose-50 text-[#BE123C] ring-1 ring-[#DC2626]'
                    : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-rose-300'
                }`}
              >
                <Ban className="h-3.5 w-3.5" />
                特例禁止
              </button>
            </div>
          </div>

          {/* 远端个人特例接口不保存原因 */}
          {API_MODE === 'mock' && <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              原因说明（选填）
            </label>
            <input
              type="text"
              aria-label="原因说明"
              disabled={overrideSaving}
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="例如：专项审计临时开放导出"
              className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
            />
          </div>}
        </div>
      </Modal>

      {/* ======================== 弹窗 2：管理角色成员 ======================== */}
      <Modal
        open={memberModalOpen}
        onClose={() => { if (!memberSaving) setMemberModalOpen(false); }}
        title={`管理成员 · ${selectedRole?.name || ''}`}
        icon={<Users className="h-4 w-4" />}
        badge={
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
            已选 {memberDraftIds.size} 人
          </span>
        }
        maxWidthClass="max-w-lg"
        footerLeft={
          <button
            type="button"
            onClick={() => {
              if (memberSaving) return;
              setMemberModalOpen(false);
              navigate('/admin/organization/orgrole');
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#2356D8] hover:underline"
          >
            前往组织角色页
            <ExternalLink className="h-3 w-3" />
          </button>
        }
        footer={
          <>
            <button
              type="button"
              disabled={memberSaving}
              onClick={() => setMemberModalOpen(false)}
              className="h-8 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-xs font-medium text-slate-600 transition hover:bg-[#F8FAFC]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!memberDirty || memberSaving || (selectedIsSuperAdmin && memberDraftIds.size === 0)}
              onClick={() => void handleSaveRoleMembers()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#2356D8] px-4 text-xs font-semibold text-white transition hover:bg-[#1B44B0] disabled:cursor-not-allowed disabled:bg-[#F1F5F9] disabled:text-slate-400 disabled:ring-1 disabled:ring-inset disabled:ring-[#E2E8F0]"
            >
              {memberSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存成员
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              aria-label="搜索在职员工"
              value={memberModalSearch}
              onChange={(e) => setMemberModalSearch(e.target.value)}
              placeholder="搜索姓名、账号、部门或职务"
              className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-7 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#2356D8] focus:bg-white focus:ring-2 focus:ring-[#2356D8]/15"
            />
            {memberModalSearch && (
              <button
                type="button"
                aria-label="清空员工搜索"
                onClick={() => setMemberModalSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-[282px] divide-y divide-[#EDF2F7] overflow-y-auto rounded-lg border border-[#E2E8F0]">
            {filteredModalUsers.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">未找到在职员工</div>
            ) : (
              filteredModalUsers.map((u) => {
                const checked = memberDraftIds.has(u.id);
                const lockedPrimary = selectedIsSuperAdmin && checked && isPrimaryAdminAccount(u);
                const lockedLastSuper = selectedIsSuperAdmin && checked && memberDraftIds.size <= 1;
                const isLockedSuperMember = lockedPrimary || lockedLastSuper;
                const lockReason = lockedPrimary
                  ? '内置主管理员不可移出'
                  : '超级管理员至少需保留 1 位成员';
                const toggleUser = () => {
                  if (memberSaving) return;
                  if (isLockedSuperMember) {
                    notify(lockReason, 'warning');
                    return;
                  }
                  setMemberDraftIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(u.id)) next.delete(u.id);
                    else next.add(u.id);
                    return next;
                  });
                };
                return (
                  <div
                    key={u.id}
                    onClick={toggleUser}
                    title={isLockedSuperMember ? lockReason : undefined}
                    className={`flex h-[56px] items-center justify-between gap-3 px-3.5 transition-colors ${
                      isLockedSuperMember
                        ? 'cursor-not-allowed bg-[#F8FAFC] opacity-80'
                        : checked
                        ? 'cursor-pointer bg-[#EEF3FF]/45'
                        : 'cursor-pointer bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MatrixCheckbox
                        state={checked ? 'checked' : 'unchecked'}
                        disabled={isLockedSuperMember || memberSaving}
                        onChange={toggleUser}
                        ariaLabel={`选择成员 ${u.name}`}
                      />
                      <AvatarChip name={u.name} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold leading-4 text-slate-900">
                          {u.name}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] leading-4 text-slate-400">
                          {u.deptName || '未分配部门'}
                          {u.title ? ` · ${u.title}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {isLockedSuperMember && (
                        <Tooltip title={lockReason}>
                          <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-500 ring-1 ring-inset ring-slate-200/80">
                            <Lock className="h-2.5 w-2.5" />
                            不可移除
                          </span>
                        </Tooltip>
                      )}
                      <span className="font-mono text-[11px] text-slate-400">@{u.username}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};
