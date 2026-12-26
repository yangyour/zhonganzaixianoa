import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Empty,
  Input,
  Popconfirm,
  Select,
  Switch,
  Table,
  Tooltip,
  Tree,
  type TableProps,
  type TreeDataNode,
  type TreeProps,
} from 'antd';
import {
  CheckSquareOutlined,
  ExpandAltOutlined,
  SearchOutlined,
  ShrinkOutlined,
  SwapOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import {
  Ban,
  Check,
  Download,
  FileSpreadsheet,
  GitFork,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import type { FeatureFlagsMap } from '@/config/editions';
import { APP_MODULES, isNavGroup } from '@/config/navigation';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { AvatarChip } from '@/components/ui/StripeKit';
import type { DataScopeMode, PermissionCode, RolePersonaId, UserActionOverride } from '@/types/oa';

type OverridePolicy = 'CLEAR' | 'ALLOW' | 'DENY';

interface EmployeeDirectoryItem {
  id: string;
  name: string;
  username: string;
  department: string;
  role: string;
  title: string;
  isAdmin: boolean;
  personaId?: RolePersonaId;
  defaultPermissions: PermissionCode[];
}

interface ActionMeta {
  code: PermissionCode;
  label: string;
  shortLabel: string;
  desc: string;
  primary: boolean;
  icon: React.ReactNode;
}

const ACTION_META_LIST: ActionMeta[] = [
  {
    code: 'data:export',
    label: '导出报表与明细',
    shortLabel: '导出数据',
    desc: '客户、项目、合同及经营报表导出 Excel/CSV',
    primary: true,
    icon: <FileSpreadsheet className="h-3.5 w-3.5 text-[#2356D8]" />,
  },
  {
    code: 'data:download',
    label: '下载附件与原件',
    shortLabel: '下载附件',
    desc: '报价清单、合同盖章件及项目交付文档下载',
    primary: true,
    icon: <Download className="h-3.5 w-3.5 text-[#0E7490]" />,
  },
  {
    code: 'field:unmaskPhone',
    label: '客户手机号明文',
    shortLabel: '手机明文',
    desc: '列表与客户详情中完整显示联系人 11 位手机号',
    primary: true,
    icon: <Smartphone className="h-3.5 w-3.5 text-[#0F8A5F]" />,
  },
  {
    code: 'field:unmaskAmount',
    label: '底价与毛利明文',
    shortLabel: '底价明文',
    desc: '查看采购底价、核算毛利及合同敏感金额',
    primary: true,
    icon: <Wallet className="h-3.5 w-3.5 text-[#D97706]" />,
  },
  {
    code: 'workflow:batchApprove',
    label: '待办批量审批',
    shortLabel: '批量审批',
    desc: '流程中心勾选多条待办单据一次同意或转办',
    primary: false,
    icon: <ShieldCheck className="h-3.5 w-3.5 text-[#4338CA]" />,
  },
  {
    code: 'data:batchDelete',
    label: '单据批量删除',
    shortLabel: '批量删除',
    desc: '客户与台账列表中多选批量移除记录',
    primary: false,
    icon: <Trash2 className="h-3.5 w-3.5 text-[#DC2626]" />,
  },
];

const ACTION_META_MAP = new Map<PermissionCode, ActionMeta>(
  ACTION_META_LIST.map((item) => [item.code, item])
);

const DEFAULT_ROLE_DENIED_MENUS: Record<string, string[]> = {
  admin: [],
  director: [],
  sales: ['consign', 'commerce'],
  sales_peer: ['consign', 'commerce'],
  presales: ['commerce', 'operation'],
  finance: ['sales', 'consign'],
};

const SCOPE_OPTIONS: {
  value: DataScopeMode;
  label: string;
  desc: string;
  dotColor: string;
}[] = [
  { value: 'ALL', label: '全公司数据', desc: '查看全公司全部业务记录', dotColor: '#2356D8' },
  { value: 'DEPT_AND_SUB', label: '本部门及下属', desc: '上级可穿透查看下级数据', dotColor: '#0F8A5F' },
  { value: 'SELF_ONLY', label: '仅本人可见', desc: '同级成员之间严格互不可见', dotColor: '#D97706' },
  { value: 'BUSINESS_RELATED', label: '按业务关联', desc: '仅见本人参与协同的客户与项目', dotColor: '#4338CA' },
];

const QUICK_COMPARE_USER_IDS = ['u-sales_peer', 'u-sales', 'u-presales', 'u-finance'];

function inferDefaultPermissions(role: string): PermissionCode[] {
  if (role.includes('超级管理员') || role.includes('管理员')) {
    return [
      'admin:access',
      'data:export',
      'data:download',
      'data:batchDelete',
      'field:unmaskPhone',
      'field:unmaskAmount',
      'workflow:batchApprove',
      'screen:view',
    ];
  }
  if (role.includes('财务')) {
    return ['data:export', 'data:download', 'field:unmaskAmount', 'workflow:batchApprove', 'screen:view'];
  }
  if (role.includes('主管') || role.includes('总监') || role.includes('经理')) {
    return [
      'data:export',
      'data:download',
      'field:unmaskPhone',
      'field:unmaskAmount',
      'workflow:batchApprove',
      'screen:view',
    ];
  }
  if (role.includes('售前') || role.includes('售后')) {
    return ['data:download', 'screen:view'];
  }
  return ['data:export', 'data:download', 'screen:view'];
}

function buildEmployeeDirectory(): EmployeeDirectoryItem[] {
  const byKey = new Map<string, EmployeeDirectoryItem>();

  for (const persona of BRAND_CONFIG.demoPersonas) {
    const id = `u-${persona.id}`;
    byKey.set(persona.username.toLowerCase(), {
      id,
      name: persona.name,
      username: persona.username,
      department: persona.department,
      role: persona.role,
      title: persona.role.split('（')[0],
      isAdmin: persona.isAdmin,
      personaId: persona.id,
      defaultPermissions: [...persona.permissions],
    });
  }

  for (const emp of ORG_EMPLOYEES) {
    if (emp.status === '已离职') continue;
    const key = emp.username.toLowerCase();
    if (byKey.has(key)) continue;
    byKey.set(key, {
      id: emp.id,
      name: emp.name,
      username: emp.username,
      department: emp.dept,
      role: emp.role,
      title: emp.title,
      isAdmin: emp.role.includes('管理员'),
      defaultPermissions: inferDefaultPermissions(emp.role),
    });
  }

  return Array.from(byKey.values());
}

function renderHighlight(text: string, keyword: string): React.ReactNode {
  const kw = keyword.trim();
  if (!kw) return text;
  const lowerText = text.toLowerCase();
  const lowerKw = kw.toLowerCase();
  const idx = lowerText.indexOf(lowerKw);
  if (idx < 0) return text;
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + kw.length);
  const after = text.slice(idx + kw.length);
  return (
    <>
      {before}
      <mark className="rounded bg-[#EEF3FF] px-0.5 font-semibold text-[#2356D8]">{match}</mark>
      {after}
    </>
  );
}

function deniedToCheckedLeaves(deniedMenus: string[]): string[] {
  const denied = new Set(deniedMenus);
  const checked: string[] = [];
  for (const mod of APP_MODULES) {
    if (denied.has(mod.id)) continue;
    for (const node of mod.sidebar) {
      if (denied.has(node.key)) continue;
      if (isNavGroup(node)) {
        for (const child of node.children) {
          if (!denied.has(child.key)) checked.push(child.key);
        }
      } else {
        checked.push(node.key);
      }
    }
  }
  return checked;
}

function checkedLeavesToDenied(checkedSet: Set<string>): string[] {
  const denied: string[] = [];
  for (const mod of APP_MODULES) {
    const modLeaves = mod.sidebar.flatMap((n) => (isNavGroup(n) ? n.children : [n]));
    const anyModChecked = modLeaves.some((lf) => checkedSet.has(lf.key));
    if (!anyModChecked) {
      denied.push(mod.id);
      continue;
    }
    for (const node of mod.sidebar) {
      if (isNavGroup(node)) {
        const anyGroupChecked = node.children.some((c) => checkedSet.has(c.key));
        if (!anyGroupChecked) {
          denied.push(node.key);
        } else {
          for (const child of node.children) {
            if (!checkedSet.has(child.key)) denied.push(child.key);
          }
        }
      } else if (!checkedSet.has(node.key)) {
        denied.push(node.key);
      }
    }
  }
  return denied;
}

export interface PermissionMatrixStudioProps {
  currentPersonaId?: RolePersonaId;
  editionFeatures?: FeatureFlagsMap;
  roleDataScopes: Record<string, DataScopeMode>;
  userActionOverrides: UserActionOverride[];
  roleDeniedMenus: Record<string, string[]>;
  onSetRoleDataScope: (personaId: RolePersonaId, scope: DataScopeMode) => void;
  onSetUserActionOverride: (
    userId: string,
    userName: string,
    permission: PermissionCode,
    effect: OverridePolicy,
    reason?: string
  ) => void;
  onSwitchPersona?: (personaId: RolePersonaId) => void;
  onSaveRoleMenus?: (roleId: string, deniedMenus: string[]) => void;
  onToggleRoleMenuAccess?: (roleId: string, menuKey: string) => void;
}

export const PermissionMatrixStudio: React.FC<PermissionMatrixStudioProps> = ({
  currentPersonaId,
  editionFeatures,
  roleDataScopes,
  userActionOverrides,
  roleDeniedMenus,
  onSetRoleDataScope,
  onSetUserActionOverride,
  onSaveRoleMenus,
  onToggleRoleMenuAccess,
}) => {
  const employees = useMemo(() => buildEmployeeDirectory(), []);
  const configurablePersonas = useMemo(
    () => BRAND_CONFIG.demoPersonas.filter((p) => !p.isAdmin),
    []
  );

  // 个人差异化覆盖状态
  const overrideCardRef = useRef<HTMLElement>(null);
  const menuTreeCardRef = useRef<HTMLElement>(null);
  const [selectedEmpId, setSelectedEmpId] = useState<string>('u-sales_peer');
  const [overrideReason, setOverrideReason] = useState<string>('');
  const [showExtendedActions, setShowExtendedActions] = useState<boolean>(false);
  const [onlySelectedInTable, setOnlySelectedInTable] = useState<boolean>(false);
  const [overrideTableSearch, setOverrideTableSearch] = useState<string>('');

  // 角色菜单权限树状态
  const [menuRoleId, setMenuRoleId] = useState<string>(configurablePersonas[0]?.id || 'sales');
  const [treeSearch, setTreeSearch] = useState<string>('');
  const [expandedKeys, setExpandedKeys] = useState<React.Key[]>(() =>
    APP_MODULES.slice(0, 4).map((m) => m.id)
  );
  const [autoExpandParent, setAutoExpandParent] = useState<boolean>(true);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmpId) || employees[0],
    [employees, selectedEmpId]
  );

  // 静态树元数据索引
  const treeMeta = useMemo(() => {
    const allLeafKeys: string[] = [];
    const allExpandableKeys: string[] = [];
    const moduleLeafMap = new Map<string, string[]>();
    const ancestorsByKey = new Map<string, string[]>();

    for (const mod of APP_MODULES) {
      allExpandableKeys.push(mod.id);
      const modLeaves: string[] = [];
      for (const node of mod.sidebar) {
        if (isNavGroup(node)) {
          allExpandableKeys.push(node.key);
          ancestorsByKey.set(node.key, [mod.id]);
          for (const child of node.children) {
            allLeafKeys.push(child.key);
            modLeaves.push(child.key);
            ancestorsByKey.set(child.key, [mod.id, node.key]);
          }
        } else {
          allLeafKeys.push(node.key);
          modLeaves.push(node.key);
          ancestorsByKey.set(node.key, [mod.id]);
        }
      }
      moduleLeafMap.set(mod.id, modLeaves);
    }

    return {
      allLeafKeys,
      leafKeySet: new Set(allLeafKeys),
      allExpandableKeys,
      moduleLeafMap,
      ancestorsByKey,
    };
  }, []);

  const deniedForRole = roleDeniedMenus[menuRoleId] || [];
  const checkedLeafKeys = useMemo(() => deniedToCheckedLeaves(deniedForRole), [deniedForRole]);
  const checkedLeafSet = useMemo(() => new Set(checkedLeafKeys), [checkedLeafKeys]);

  // 搜索菜单树自动展开命中分支
  const { filteredTreeData, visibleLeafKeys, matchedExpandKeys } = useMemo(() => {
    const kw = treeSearch.trim().toLowerCase();
    const visibleLeaves: string[] = [];
    const expandSet = new Set<string>();
    const nodes: TreeDataNode[] = [];

    for (const mod of APP_MODULES) {
      const modMatch = !kw || mod.name.toLowerCase().includes(kw);
      const modLeaves = treeMeta.moduleLeafMap.get(mod.id) || [];
      const modCheckedCount = modLeaves.filter((k) => checkedLeafSet.has(k)).length;
      const modFeatureOff = Boolean(editionFeatures && mod.featureKey && !editionFeatures[mod.featureKey]);

      const childNodes: TreeDataNode[] = [];
      for (const entry of mod.sidebar) {
        if (isNavGroup(entry)) {
          const grpMatch = modMatch || entry.label.toLowerCase().includes(kw);
          const grpFeatureOff = Boolean(
            editionFeatures && entry.featureKey && !editionFeatures[entry.featureKey]
          );
          const leafNodes: TreeDataNode[] = [];
          for (const leaf of entry.children) {
            const leafMatch = grpMatch || leaf.label.toLowerCase().includes(kw);
            if (!leafMatch) continue;
            visibleLeaves.push(leaf.key);
            const leafFeatureOff =
              modFeatureOff ||
              grpFeatureOff ||
              Boolean(editionFeatures && leaf.featureKey && !editionFeatures[leaf.featureKey]);

            leafNodes.push({
              key: leaf.key,
              title: (
                <div className="flex items-center justify-between gap-2 pr-1 text-[12.5px]">
                  <span className={leafFeatureOff ? 'text-slate-400' : 'text-slate-700'}>
                    {renderHighlight(leaf.label, treeSearch)}
                  </span>
                  {leafFeatureOff && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                      套餐未启
                    </span>
                  )}
                </div>
              ),
            });
          }

          if (leafNodes.length > 0) {
            if (kw) {
              expandSet.add(mod.id);
              expandSet.add(entry.key);
            }
            const grpCheckedCount = entry.children.filter((c) => checkedLeafSet.has(c.key)).length;
            childNodes.push({
              key: entry.key,
              title: (
                <div className="flex items-center justify-between gap-2 pr-1 text-xs">
                  <span className="font-medium text-slate-700">
                    {renderHighlight(entry.label, treeSearch)}
                  </span>
                  <span className="text-[10.5px] tabular-nums text-slate-400">
                    {grpCheckedCount}/{entry.children.length}
                  </span>
                </div>
              ),
              children: leafNodes,
            });
          }
        } else {
          const leafMatch = modMatch || entry.label.toLowerCase().includes(kw);
          if (!leafMatch) continue;
          if (kw) expandSet.add(mod.id);
          visibleLeaves.push(entry.key);
          const leafFeatureOff =
            modFeatureOff ||
            Boolean(editionFeatures && entry.featureKey && !editionFeatures[entry.featureKey]);

          childNodes.push({
            key: entry.key,
            title: (
              <div className="flex items-center justify-between gap-2 pr-1 text-[12.5px]">
                <span className={leafFeatureOff ? 'text-slate-400' : 'text-slate-700'}>
                  {renderHighlight(entry.label, treeSearch)}
                </span>
                {leafFeatureOff && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                    套餐未启
                  </span>
                )}
              </div>
            ),
          });
        }
      }

      if (childNodes.length > 0) {
        const statusCls =
          modCheckedCount === modLeaves.length
            ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
            : modCheckedCount > 0
            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
            : 'bg-slate-100 text-slate-500 ring-slate-200/80';
        const statusLabel =
          modCheckedCount === modLeaves.length
            ? '全开'
            : modCheckedCount > 0
            ? '部分'
            : '隐藏';

        nodes.push({
          key: mod.id,
          title: (
            <div className="flex items-center justify-between gap-2 pr-1">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-slate-900">
                  {renderHighlight(mod.name, treeSearch)}
                </span>
                {modFeatureOff && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                    套餐未启
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] tabular-nums text-slate-400">
                  {modCheckedCount}/{modLeaves.length}
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusCls}`}
                >
                  {statusLabel}
                </span>
              </div>
            </div>
          ),
          children: childNodes,
        });
      }
    }

    return {
      filteredTreeData: nodes,
      visibleLeafKeys: visibleLeaves,
      matchedExpandKeys: Array.from(expandSet),
    };
  }, [treeSearch, treeMeta, checkedLeafSet, editionFeatures]);

  useEffect(() => {
    if (treeSearch.trim()) {
      setExpandedKeys(matchedExpandKeys);
      setAutoExpandParent(true);
    }
  }, [treeSearch, matchedExpandKeys]);

  const commitCheckedLeaves = (nextCheckedSet: Set<string>) => {
    const nextDenied = checkedLeavesToDenied(nextCheckedSet);
    if (onSaveRoleMenus) {
      onSaveRoleMenus(menuRoleId, nextDenied);
      return;
    }
    if (onToggleRoleMenuAccess) {
      const curSet = new Set(deniedForRole);
      const nextSet = new Set(nextDenied);
      for (const k of new Set([...curSet, ...nextSet])) {
        if (curSet.has(k) !== nextSet.has(k)) {
          onToggleRoleMenuAccess(menuRoleId, k);
        }
      }
    }
  };

  const handleTreeCheck: TreeProps['onCheck'] = (checked) => {
    const rawKeys = (Array.isArray(checked) ? checked : checked.checked).map(String);
    const checkedVisibleLeaves = new Set(rawKeys.filter((k) => treeMeta.leafKeySet.has(k)));
    if (treeSearch.trim()) {
      const visibleSet = new Set(visibleLeafKeys);
      const merged = new Set(checkedLeafKeys);
      for (const k of visibleSet) merged.delete(k);
      for (const k of checkedVisibleLeaves) merged.add(k);
      commitCheckedLeaves(merged);
    } else {
      commitCheckedLeaves(checkedVisibleLeaves);
    }
  };

  const handleSelectAllMenus = () => {
    if (treeSearch.trim()) {
      const merged = new Set(checkedLeafKeys);
      for (const k of visibleLeafKeys) merged.add(k);
      commitCheckedLeaves(merged);
    } else {
      commitCheckedLeaves(new Set(treeMeta.allLeafKeys));
    }
  };

  const handleInvertMenus = () => {
    const targetPool = treeSearch.trim() ? visibleLeafKeys : treeMeta.allLeafKeys;
    const merged = new Set(checkedLeafKeys);
    for (const k of targetPool) {
      if (merged.has(k)) merged.delete(k);
      else merged.add(k);
    }
    commitCheckedLeaves(merged);
  };

  const handleResetDefaultMenus = () => {
    const defaultDenied = DEFAULT_ROLE_DENIED_MENUS[menuRoleId] || [];
    commitCheckedLeaves(new Set(deniedToCheckedLeaves(defaultDenied)));
  };

  // 查找某员工在某动作上的个人覆盖
  const findOverride = (emp: EmployeeDirectoryItem, perm: PermissionCode) =>
    userActionOverrides.find(
      (o) => (o.userId === emp.id || o.userName === emp.name) && o.permission === perm
    );

  const countEmployeeOverrides = (emp: EmployeeDirectoryItem) =>
    userActionOverrides.filter((o) => o.userId === emp.id || o.userName === emp.name).length;

  const focusEmployeeOverride = (empId: string) => {
    setSelectedEmpId(empId);
    overrideCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const focusRoleMenuTree = (roleId: string) => {
    setMenuRoleId(roleId);
    menuTreeCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleEmployeeActionChange = (perm: PermissionCode, policy: OverridePolicy) => {
    if (!selectedEmployee || selectedEmployee.isAdmin) return;
    const actionLabel = ACTION_META_MAP.get(perm)?.shortLabel || perm;
    const defaultReason =
      policy === 'DENY'
        ? `个人权限限制：禁止「${actionLabel}」`
        : policy === 'ALLOW'
        ? `个人权限授权：允许「${actionLabel}」`
        : undefined;
    onSetUserActionOverride(
      selectedEmployee.id,
      selectedEmployee.name,
      perm,
      policy,
      overrideReason.trim() || defaultReason
    );
  };

  const handleClearSelectedEmployeeOverrides = () => {
    if (!selectedEmployee) return;
    const empOverrides = userActionOverrides.filter(
      (o) => o.userId === selectedEmployee.id || o.userName === selectedEmployee.name
    );
    for (const ov of empOverrides) {
      onSetUserActionOverride(selectedEmployee.id, selectedEmployee.name, ov.permission, 'CLEAR');
    }
  };

  // 1. 角色数据范围与基线权限表格列
  type PersonaRow = (typeof BRAND_CONFIG.demoPersonas)[number];
  const roleColumns: TableProps<PersonaRow>['columns'] = [
    {
      title: '人员与岗位',
      key: 'person',
      width: 228,
      render: (_, persona) => (
        <div className="flex items-center gap-2.5">
          <AvatarChip name={persona.name} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-semibold text-slate-900">{persona.name}</span>
              <span className="truncate text-[11px] font-medium text-slate-500">
                {persona.role.split('（')[0]}
              </span>
            </div>
            <div className="truncate text-[10.5px] text-slate-400">{persona.department}</div>
          </div>
        </div>
      ),
    },
    {
      title: '数据可见范围',
      key: 'scope',
      width: 196,
      render: (_, persona) => {
        const effectiveScope = (roleDataScopes[persona.id] || persona.dataScope) as DataScopeMode;
        return (
          <Select<DataScopeMode>
            size="small"
            value={effectiveScope}
            disabled={persona.isAdmin}
            style={{ width: 168 }}
            onChange={(val) => onSetRoleDataScope(persona.id, val)}
            optionLabelProp="label"
            options={SCOPE_OPTIONS.map((opt) => ({
              value: opt.value,
              label: (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: opt.dotColor }}
                  />
                  {opt.label}
                </span>
              ),
              desc: opt.desc,
              dotColor: opt.dotColor,
              shortText: opt.label,
            }))}
            optionRender={(option) => (
              <div className="py-0.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: option.data.dotColor }}
                  />
                  {option.data.shortText}
                </div>
                <div className="pl-3 text-[11px] text-slate-400">{option.data.desc}</div>
              </div>
            )}
          />
        );
      },
    },
    {
      title: '关键操作权限',
      key: 'actions',
      render: (_, persona) => {
        const emp = employees.find((e) => e.id === `u-${persona.id}`);
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {ACTION_META_LIST.filter((a) => a.primary).map((act) => {
              const ov = emp ? findOverride(emp, act.code) : undefined;
              const roleDefault = persona.isAdmin || persona.permissions.includes(act.code);
              const effective = ov ? ov.effect === 'ALLOW' : roleDefault;
              const isOverridden = Boolean(ov && !persona.isAdmin);
              return (
                <Tooltip
                  key={act.code}
                  title={
                    isOverridden
                      ? `个人覆盖：${ov?.effect === 'DENY' ? '强制禁止' : '强制允许'}${
                          ov?.reason ? `（${ov.reason}）` : ''
                        }`
                      : `角色默认：${roleDefault ? '允许' : '禁止'}`
                  }
                >
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                      effective
                        ? isOverridden
                          ? 'bg-[#0F8A5F] text-white ring-[#0F8A5F]'
                          : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                        : ov?.effect === 'DENY'
                        ? 'bg-rose-50 text-[#DC2626] ring-rose-200/90'
                        : 'bg-slate-50 text-slate-400 ring-slate-200/80'
                    }`}
                  >
                    {effective ? (
                      <Check className="h-3 w-3" />
                    ) : ov?.effect === 'DENY' ? (
                      <Ban className="h-3 w-3" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                    )}
                    <span>{act.shortLabel}</span>
                    {isOverridden && (
                      <span
                        className={`ml-0.5 rounded px-1 text-[9.5px] font-semibold ${
                          ov?.effect === 'DENY'
                            ? 'bg-rose-100 text-[#DC2626]'
                            : 'bg-white/20 text-white'
                        }`}
                      >
                        特例
                      </span>
                    )}
                  </span>
                </Tooltip>
              );
            })}
          </div>
        );
      },
    },
    {
      title: '操作',
      key: 'ops',
      width: 176,
      align: 'right',
      render: (_, persona) => {
        if (persona.isAdmin) {
          return <span className="text-[11.5px] text-slate-400">系统内置</span>;
        }
        return (
          <div className="inline-flex items-center gap-1">
            <Button
              size="small"
              type="text"
              onClick={() => focusEmployeeOverride(`u-${persona.id}`)}
              className="text-xs font-medium text-[#2356D8]"
            >
              个人特例
            </Button>
            <Button
              size="small"
              type="text"
              onClick={() => focusRoleMenuTree(persona.id)}
              className="text-xs font-medium text-slate-600"
            >
              菜单范围
            </Button>
          </div>
        );
      },
    },
  ];

  // 2. 个人差异化覆盖清单表格数据与列
  const filteredOverrideRows = useMemo(() => {
    const kw = overrideTableSearch.trim().toLowerCase();
    return userActionOverrides.filter((item) => {
      if (
        onlySelectedInTable &&
        selectedEmployee &&
        item.userId !== selectedEmployee.id &&
        item.userName !== selectedEmployee.name
      ) {
        return false;
      }
      if (!kw) return true;
      const emp = employees.find((e) => e.id === item.userId || e.name === item.userName);
      const act = ACTION_META_MAP.get(item.permission);
      return (
        item.userName.toLowerCase().includes(kw) ||
        (emp?.username.toLowerCase().includes(kw) ?? false) ||
        (emp?.department.toLowerCase().includes(kw) ?? false) ||
        (act?.label.toLowerCase().includes(kw) ?? false) ||
        (item.reason?.toLowerCase().includes(kw) ?? false)
      );
    });
  }, [userActionOverrides, onlySelectedInTable, selectedEmployee, overrideTableSearch, employees]);

  const overrideColumns: TableProps<UserActionOverride>['columns'] = [
    {
      title: '员工',
      key: 'employee',
      width: 220,
      render: (_, rec) => {
        const emp = employees.find((e) => e.id === rec.userId || e.name === rec.userName);
        return (
          <div className="flex items-center gap-2">
            <AvatarChip name={rec.userName} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-900">{rec.userName}</span>
                {emp && <span className="font-mono text-[11px] text-slate-400">@{emp.username}</span>}
              </div>
              <div className="truncate text-[11px] text-slate-400">
                {emp?.department || '企业成员'}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      title: '受控动作',
      key: 'permission',
      width: 170,
      render: (_, rec) => {
        const meta = ACTION_META_MAP.get(rec.permission);
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[#F8FAFC] px-2 py-1 text-xs font-medium text-slate-800 ring-1 ring-inset ring-[#E2E8F0]">
            {meta?.icon}
            <span>{meta?.shortLabel || rec.permission}</span>
          </span>
        );
      },
    },
    {
      title: '个人策略',
      key: 'effect',
      width: 144,
      render: (_, rec) => (
        <div
          role="radiogroup"
          aria-label={`${rec.userName} 个人策略`}
          className="inline-flex items-center rounded-lg bg-[#EEF2F7] p-0.5 ring-1 ring-inset ring-[#E2E8F0]/80"
        >
          <button
            type="button"
            role="radio"
            aria-checked={rec.effect === 'ALLOW'}
            onClick={() =>
              onSetUserActionOverride(rec.userId, rec.userName, rec.permission, 'ALLOW', rec.reason)
            }
            className={`rounded-md px-2.5 py-0.5 text-[11.5px] transition ${
              rec.effect === 'ALLOW'
                ? 'bg-emerald-50 font-semibold text-[#0F8A5F] shadow-sm ring-1 ring-emerald-300/90'
                : 'text-slate-500 hover:text-[#0F8A5F]'
            }`}
          >
            允许
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={rec.effect === 'DENY'}
            onClick={() =>
              onSetUserActionOverride(rec.userId, rec.userName, rec.permission, 'DENY', rec.reason)
            }
            className={`rounded-md px-2.5 py-0.5 text-[11.5px] transition ${
              rec.effect === 'DENY'
                ? 'bg-rose-50 font-semibold text-[#DC2626] shadow-sm ring-1 ring-rose-300/90'
                : 'text-slate-500 hover:text-[#DC2626]'
            }`}
          >
            禁止
          </button>
        </div>
      ),
    },
    {
      title: '管控说明',
      dataIndex: 'reason',
      key: 'reason',
      render: (reason: string | undefined) => (
        <span className="text-xs text-slate-500">{reason || '后台个人差异化调整'}</span>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 148,
      align: 'right',
      render: (_, rec) => {
        const emp = employees.find((e) => e.id === rec.userId || e.name === rec.userName);
        return (
          <div className="inline-flex items-center gap-1">
            {emp && (
              <Button
                size="small"
                type="text"
                onClick={() => setSelectedEmpId(emp.id)}
                className="text-xs text-[#2356D8]"
              >
                定位
              </Button>
            )}
            <Popconfirm
              title={`恢复 ${rec.userName} 该动作的角色默认策略？`}
              okText="恢复"
              cancelText="取消"
              onConfirm={() =>
                onSetUserActionOverride(rec.userId, rec.userName, rec.permission, 'CLEAR')
              }
            >
              <Button size="small" type="text" danger className="text-xs">
                恢复继承
              </Button>
            </Popconfirm>
          </div>
        );
      },
    },
  ];

  // 角色菜单域统计（右侧实时概览）
  const domainSummaries = useMemo(
    () =>
      APP_MODULES.map((mod) => {
        const leaves = treeMeta.moduleLeafMap.get(mod.id) || [];
        const openCount = leaves.filter((k) => checkedLeafSet.has(k)).length;
        return {
          id: mod.id,
          name: mod.name,
          total: leaves.length,
          open: openCount,
          ratio: leaves.length > 0 ? Math.round((openCount / leaves.length) * 100) : 0,
        };
      }),
    [treeMeta, checkedLeafSet]
  );

  const visibleDomainCount = domainSummaries.filter((d) => d.open > 0).length;
  const visibleActions = showExtendedActions
    ? ACTION_META_LIST
    : ACTION_META_LIST.filter((a) => a.primary);
  const selectedEmpOverrideCount = selectedEmployee ? countEmployeeOverrides(selectedEmployee) : 0;

  return (
    <div className="space-y-4">
      {/* 1. 角色数据范围与高频动作生效概览 */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70">
              <Users className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-[13.5px] font-semibold text-slate-900">角色数据范围与默认权限</h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200">
                <Check className="h-2.5 w-2.5" />
              </span>
              已授权
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200">
                <Ban className="h-2.5 w-2.5" />
              </span>
              个人禁控
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
              默认未授
            </span>
          </div>
        </div>

        <Table<PersonaRow>
          size="small"
          rowKey="id"
          pagination={false}
          columns={roleColumns}
          dataSource={BRAND_CONFIG.demoPersonas}
          scroll={{ x: 840 }}
          rowClassName={(record) =>
            record.id === currentPersonaId ? 'bg-[#EEF3FF]/50' : ''
          }
        />
      </section>

      {/* 2. 同级个人差异化动作覆盖工作台（3 秒极速定位任意员工） */}
      <section
        ref={overrideCardRef}
        className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80">
              <UserCheck className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-[13.5px] font-semibold text-slate-900">个人差异化权限覆盖</h2>
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
              已配置个人特例 {userActionOverrides.length} 条
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>扩展动作</span>
            <Switch
              size="small"
              checked={showExtendedActions}
              onChange={setShowExtendedActions}
            />
          </div>
        </div>

        {/* 员工 3 秒检索条 + 快捷对比人员 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Select<string>
              showSearch
              value={selectedEmpId}
              onChange={(val) => {
                setSelectedEmpId(val);
                setOverrideReason('');
              }}
              placeholder="搜索姓名、账号或部门快速定位员工"
              style={{ width: 300 }}
              optionLabelProp="shortLabel"
              filterOption={(input, option) => {
                const kw = input.trim().toLowerCase();
                if (!kw) return true;
                const searchText = String(option?.searchText || '').toLowerCase();
                return searchText.includes(kw);
              }}
              options={employees.map((emp) => {
                const cnt = countEmployeeOverrides(emp);
                return {
                  value: emp.id,
                  shortLabel: `${emp.name}（${emp.username} · ${emp.title}）`,
                  searchText: `${emp.name} ${emp.username} ${emp.department} ${emp.role} ${emp.title}`,
                  emp,
                  cnt,
                };
              })}
              optionRender={(option) => {
                const emp = option.data.emp as EmployeeDirectoryItem;
                const cnt = option.data.cnt as number;
                return (
                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-semibold text-slate-900">{emp.name}</span>
                        <span className="font-mono text-[11px] text-slate-400">@{emp.username}</span>
                        <span className="text-[11px] text-slate-500">{emp.title}</span>
                      </div>
                      <div className="truncate text-[10.5px] text-slate-400">{emp.department}</div>
                    </div>
                    {cnt > 0 && (
                      <span className="shrink-0 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
                        {cnt} 项特例
                      </span>
                    )}
                  </div>
                );
              }}
            />

            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_COMPARE_USER_IDS.map((uid) => {
                const emp = employees.find((e) => e.id === uid);
                if (!emp) return null;
                const active = selectedEmpId === uid;
                const cnt = countEmployeeOverrides(emp);
                return (
                  <button
                    key={uid}
                    type="button"
                    onClick={() => setSelectedEmpId(uid)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                      active
                        ? 'bg-[#2356D8] text-white shadow-sm'
                        : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E5EBF3] hover:text-slate-900'
                    }`}
                  >
                    <span>{emp.name}</span>
                    {cnt > 0 && (
                      <span
                        className={`rounded-full px-1 text-[10px] tabular-nums ${
                          active ? 'bg-white/20 text-white' : 'bg-rose-100 text-[#DC2626]'
                        }`}
                      >
                        {cnt}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <Input
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            placeholder="变更原因（选填，留空自动生成）"
            allowClear
            style={{ width: 320, maxWidth: '100%' }}
          />
        </div>

        {/* 选中员工的三态动作配置面板 */}
        {selectedEmployee && (
          <div className="border-b border-[#EDF2F7] px-5 py-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <AvatarChip name={selectedEmployee.name} size="sm" />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-bold text-slate-900">
                    {selectedEmployee.name}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    @{selectedEmployee.username}
                  </span>
                  <span className="rounded bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {selectedEmployee.department}
                  </span>
                  <span className="text-xs text-slate-500">{selectedEmployee.title}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {selectedEmpOverrideCount > 0 && !selectedEmployee.isAdmin && (
                  <Popconfirm
                    title={`清除 ${selectedEmployee.name} 的全部个人差异规则？`}
                    okText="清除"
                    cancelText="取消"
                    onConfirm={handleClearSelectedEmployeeOverrides}
                  >
                    <Button size="small" danger icon={<UndoOutlined />}>
                      全部恢复继承 ({selectedEmpOverrideCount})
                    </Button>
                  </Popconfirm>
                )}
              </div>
            </div>

            {selectedEmployee.isAdmin ? (
              <div className="rounded-lg bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-slate-500">
                系统管理员默认拥有全部业务操作与查看权限，不支持降权限制。
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
                {visibleActions.map((act, idx) => {
                  const ov = findOverride(selectedEmployee, act.code);
                  const policy: OverridePolicy =
                    ov && (ov.effect === 'ALLOW' || ov.effect === 'DENY') ? ov.effect : 'CLEAR';
                  const roleDefault = selectedEmployee.defaultPermissions.includes(act.code);
                  const isLastRow =
                    idx >= visibleActions.length - (visibleActions.length % 2 === 0 ? 2 : 1);

                  return (
                    <div
                      key={act.code}
                      className={`flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] py-3 last:border-b-0 ${
                        isLastRow ? 'lg:border-b-0' : ''
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F8FAFC]">
                          {act.icon}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {act.label}
                            </span>
                            {policy === 'CLEAR' ? (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                                沿用角色默认
                              </span>
                            ) : policy === 'ALLOW' ? (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                                个人允许
                              </span>
                            ) : (
                              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
                                个人禁止
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {act.desc} · 角色默认{roleDefault ? '允许' : '禁止'}
                          </div>
                        </div>
                      </div>

                      <div
                        role="radiogroup"
                        aria-label={`${selectedEmployee.name} ${act.label}`}
                        className="inline-flex shrink-0 items-center rounded-lg bg-[#EEF2F7] p-0.5 ring-1 ring-inset ring-[#E2E8F0]/80"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={policy === 'CLEAR'}
                          onClick={() => handleEmployeeActionChange(act.code, 'CLEAR')}
                          className={`rounded-md px-2.5 py-1 text-[11.5px] transition ${
                            policy === 'CLEAR'
                              ? 'bg-white font-semibold text-[#1D46B8] shadow-[0_1px_2px_rgba(15,23,42,0.08)] ring-1 ring-[#C7D8FE]'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          继承角色
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={policy === 'ALLOW'}
                          onClick={() => handleEmployeeActionChange(act.code, 'ALLOW')}
                          className={`rounded-md px-2.5 py-1 text-[11.5px] transition ${
                            policy === 'ALLOW'
                              ? 'bg-emerald-50 font-semibold text-[#0F8A5F] shadow-[0_1px_2px_rgba(15,138,95,0.12)] ring-1 ring-emerald-300/90'
                              : 'text-slate-500 hover:text-[#0F8A5F]'
                          }`}
                        >
                          允许
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={policy === 'DENY'}
                          onClick={() => handleEmployeeActionChange(act.code, 'DENY')}
                          className={`rounded-md px-2.5 py-1 text-[11.5px] transition ${
                            policy === 'DENY'
                              ? 'bg-rose-50 font-semibold text-[#DC2626] shadow-[0_1px_2px_rgba(220,38,38,0.12)] ring-1 ring-rose-300/90'
                              : 'text-slate-500 hover:text-[#DC2626]'
                          }`}
                        >
                          禁止
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 已生效个人规则总表 */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAFBFD]/70 px-5 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-700">已配置个人特例</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                {filteredOverrideRows.length} 条
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <span>仅看当前员工</span>
                <Switch
                  size="small"
                  checked={onlySelectedInTable}
                  onChange={setOnlySelectedInTable}
                />
              </div>
              <Input
                size="small"
                allowClear
                prefix={<SearchOutlined className="text-slate-400" />}
                placeholder="筛选姓名、动作或说明..."
                value={overrideTableSearch}
                onChange={(e) => setOverrideTableSearch(e.target.value)}
                style={{ width: 224 }}
              />
            </div>
          </div>

          <Table<UserActionOverride>
            size="small"
            rowKey={(r) => `${r.userId}-${r.permission}`}
            columns={overrideColumns}
            dataSource={filteredOverrideRows}
            pagination={filteredOverrideRows.length > 8 ? { pageSize: 8, size: 'small' } : false}
            scroll={{ x: 760 }}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无个人特例规则，当前均按角色默认策略执行"
                />
              ),
            }}
          />
        </div>
      </section>

      {/* 3. 角色菜单权限树 */}
      <section
        ref={menuTreeCardRef}
        className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/70">
              <GitFork className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-[13.5px] font-semibold text-slate-900">角色菜单权限树</h2>
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
              已授 {checkedLeafKeys.length} / {treeMeta.allLeafKeys.length} 项
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {configurablePersonas.map((p) => {
              const active = menuRoleId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setMenuRoleId(p.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                    active
                      ? 'bg-[#2356D8] text-white shadow-sm'
                      : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E5EBF3] hover:text-slate-900'
                  }`}
                >
                  <span>{p.name}</span>
                  <span className={active ? 'text-white/75' : 'text-slate-400'}>
                    {p.role.split('（')[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 单行树控制工具条 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              allowClear
              prefix={<SearchOutlined className="text-slate-400" />}
              placeholder="搜索业务域或菜单名称..."
              value={treeSearch}
              onChange={(e) => setTreeSearch(e.target.value)}
              style={{ width: 256 }}
            />
            <Button size="small" icon={<CheckSquareOutlined />} onClick={handleSelectAllMenus}>
              全选
            </Button>
            <Button size="small" icon={<SwapOutlined />} onClick={handleInvertMenus}>
              反选
            </Button>
            <Button
              size="small"
              icon={<ExpandAltOutlined />}
              onClick={() => {
                setExpandedKeys(treeMeta.allExpandableKeys);
                setAutoExpandParent(false);
              }}
            >
              展开全部
            </Button>
            <Button
              size="small"
              icon={<ShrinkOutlined />}
              onClick={() => {
                setExpandedKeys([]);
                setAutoExpandParent(false);
              }}
            >
              折叠全部
            </Button>
            <Button size="small" icon={<UndoOutlined />} onClick={handleResetDefaultMenus}>
              恢复默认
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] xl:grid-cols-[1fr_296px] xl:divide-x xl:divide-y-0">
          {/* 左侧：菜单权限树 */}
          <div className="max-h-[490px] overflow-y-auto px-4 py-3.5">
            {filteredTreeData.length > 0 ? (
              <Tree
                checkable
                blockNode
                selectable={false}
                showLine={{ showLeafIcon: false }}
                expandedKeys={expandedKeys}
                autoExpandParent={autoExpandParent}
                onExpand={(keys) => {
                  setExpandedKeys(keys);
                  setAutoExpandParent(false);
                }}
                checkedKeys={checkedLeafKeys}
                onCheck={handleTreeCheck}
                treeData={filteredTreeData}
              />
            ) : (
              <div className="py-10">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={`未找到包含「${treeSearch}」的菜单项`}
                />
              </div>
            )}
          </div>

          {/* 右侧：业务域授权分布 */}
          <div className="bg-[#FAFBFD]/70 p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Sliders className="h-3.5 w-3.5 text-[#2356D8]" />
                业务域授权分布
              </span>
              <span className="text-[11px] tabular-nums text-slate-500">
                已开 {visibleDomainCount} / {APP_MODULES.length}
              </span>
            </div>

            <div className="space-y-2">
              {domainSummaries.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setTreeSearch('');
                    setExpandedKeys((prev) =>
                      prev.includes(d.id) ? prev : [...prev, d.id]
                    );
                    setAutoExpandParent(false);
                  }}
                  className="group w-full rounded-lg px-2 py-1.5 text-left transition hover:bg-white"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={`font-medium ${
                        d.open > 0
                          ? 'text-slate-800 group-hover:text-[#2356D8]'
                          : 'text-slate-400'
                      }`}
                    >
                      {d.name}
                    </span>
                    <span className="text-[11px] tabular-nums text-slate-500">
                      {d.open}/{d.total}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${d.ratio}%`,
                        backgroundColor:
                          d.open === d.total
                            ? '#0F8A5F'
                            : d.open > 0
                            ? '#2356D8'
                            : '#CBD5E1',
                      }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
