import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Tooltip } from 'antd';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GitCompare,
  Grid3X3,
  GripVertical,
  Kanban,
  Lock,
  LoaderCircle,
  Network,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CraftCheckbox,
  CraftCombobox,
  ScopeTierPopover,
} from '@/components/admin/AdminCraftKit';
import { EnterprisePeoplePickerModal } from '@/components/admin/EnterprisePeoplePickerModal';
import { Drawer } from '@/components/common/Drawer';
import { useMediaQuery } from '@/hooks/useViewport';
import { matchPinyinQuery } from '@/components/ui/OrgEnterprisePickers';
import {
  EmptyState,
  FilterToolbar,
  SearchPillInput,
  SegmentedTabs,
  getAvatarTone,
} from '@/components/ui/StripeKit';
import {
  getRoleMenuGrants,
  listAdminMenus,
  type RoleMenuGrantSnapshot,
  type SysMenuNode,
} from '@/services/api/adminFoundation.api';
import {
  DATA_SCOPE_META,
  flattenDeptTree,
  type OrgDeptNode,
  type OrgRoleItem,
  type OrgUserItem,
} from '@/services/api/org.api';
import type { DataScopeMode, PermissionCode, UserActionOverride } from '@/types/oa';

export interface OrgRoleGovernanceStudioProps {
  roles: OrgRoleItem[];
  allUsers: OrgUserItem[];
  depts: OrgDeptNode[];
  loading?: boolean;
  userActionOverrides: UserActionOverride[];
  isProtectedAdminUser: (target: OrgUserItem) => boolean;
  onOpenRoleModal: (role: OrgRoleItem | null) => void;
  onSelectRoleScope: (role: OrgRoleItem, nextScope: DataScopeMode) => Promise<void>;
  onAssignRoleMembers: (role: OrgRoleItem, nextMemberIds: string[]) => Promise<void>;
  onOpenOverride: (user: OrgUserItem) => void;
  onNavigateAuthCenter: () => void;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

const SCOPE_TIER: Record<
  DataScopeMode,
  { tier: number; pct: number; color: string; bg: string; border: string; short: string }
> = {
  SELF_ONLY: {
    tier: 1,
    pct: 20,
    color: '#475569',
    bg: '#F1F5F9',
    border: '#CBD5E1',
    short: '仅本人单据',
  },
  BUSINESS_RELATED: {
    tier: 2,
    pct: 48,
    color: '#0E7490',
    bg: '#ECFEFF',
    border: '#A5F3FC',
    short: '铁三角关联协作',
  },
  DEPT_AND_SUB: {
    tier: 3,
    pct: 76,
    color: '#4338CA',
    bg: '#EEF2FF',
    border: '#C7D2FE',
    short: '本部门及下级树',
  },
  ALL: {
    tier: 4,
    pct: 100,
    color: '#2356D8',
    bg: '#EEF3FF',
    border: '#C7D8FE',
    short: '全公司全局视野',
  },
};

const SENSITIVE_PERMS: { code: PermissionCode; label: string }[] = [
  { code: 'data:export', label: '导出 Excel / CSV' },
  { code: 'data:download', label: '下载附件 / PDF' },
  { code: 'data:batchDelete', label: '批量删除单据' },
  { code: 'field:unmaskPhone', label: '查看客户手机明文' },
  { code: 'field:unmaskAmount', label: '查看合同金额明文' },
];

interface DomainBucket {
  id: string;
  title: string;
  sub: string;
  color: string;
  matchKeys: string[];
}

const DOMAIN_BUCKETS: DomainBucket[] = [
  {
    id: 'dom-synergy',
    title: '协同办公域',
    sub: '门户 · 日报 · 报销',
    color: '#0E7490',
    matchKeys: ['synergy', 'portal', 'report', 'expense'],
  },
  {
    id: 'dom-wf',
    title: '流程审批中心',
    sub: '待办 · 转办 · 加签',
    color: '#2356D8',
    matchKeys: ['workflow', 'todo', 'workitem'],
  },
  {
    id: 'dom-crm',
    title: '客户与商机域',
    sub: '客户档案 · 商机看板',
    color: '#0F8A5F',
    matchKeys: ['basics', 'sales', 'crm', 'client', 'lead', 'project'],
  },
  {
    id: 'dom-commerce',
    title: '合同交付与经营',
    sub: '合同 · 交付 · 目标分析',
    color: '#4338CA',
    matchKeys: ['commerce', 'consign', 'operation', 'analytics', 'contract', 'pmp'],
  },
  {
    id: 'dom-sensitive',
    title: '高危敏感操作',
    sub: '导出 · 明文 · 批删',
    color: '#DC2626',
    matchKeys: ['data:export', 'data:batchDelete', 'field:unmaskPhone', 'field:unmaskAmount'],
  },
];

function isSuperRole(role: OrgRoleItem): boolean {
  const s = `${role.id} ${role.code} ${role.name}`.toLowerCase();
  return s.includes('sys_admin') || s.includes('role_gm') || s.includes('总经理');
}

function getRoleSensitivePerms(
  role: OrgRoleItem,
  grant: RoleMenuGrantSnapshot | undefined
): PermissionCode[] {
  if (isSuperRole(role)) return SENSITIVE_PERMS.map((p) => p.code);
  if (grant?.actionPerms?.length) {
    return SENSITIVE_PERMS.filter((p) => grant.actionPerms.includes(p.code)).map((p) => p.code);
  }
  if (role.dataScope === 'ALL') return ['data:export', 'field:unmaskAmount'];
  if (role.dataScope === 'DEPT_AND_SUB') return ['data:export', 'field:unmaskPhone'];
  return [];
}

function getRoleDomainIds(
  role: OrgRoleItem,
  grant: RoleMenuGrantSnapshot | undefined,
  menuTree: SysMenuNode[]
): string[] {
  if (isSuperRole(role)) return DOMAIN_BUCKETS.map((d) => d.id);
  const out = new Set<string>(['dom-synergy', 'dom-wf']);
  const sens = getRoleSensitivePerms(role, grant);
  if (sens.length > 0) out.add('dom-sensitive');

  if (grant && menuTree.length > 0 && grant.menuIds.length > 0) {
    const idSet = new Set(grant.menuIds);
    for (const dir of menuTree) {
      const hasAny = idSet.has(dir.id) || (dir.children || []).some((c) => idSet.has(c.id));
      if (!hasAny) continue;
      const keyLower = `${dir.menuKey} ${dir.title}`.toLowerCase();
      for (const bucket of DOMAIN_BUCKETS) {
        if (bucket.id === 'dom-sensitive') continue;
        if (bucket.matchKeys.some((k) => keyLower.includes(k))) {
          out.add(bucket.id);
        }
      }
    }
  } else {
    const nameLower = `${role.name} ${role.code}`.toLowerCase();
    if (nameLower.includes('销售') || nameLower.includes('售前') || nameLower.includes('客户')) {
      out.add('dom-crm');
    }
    if (
      nameLower.includes('财务') ||
      nameLower.includes('商务') ||
      nameLower.includes('交付') ||
      nameLower.includes('总监') ||
      nameLower.includes('经理')
    ) {
      out.add('dom-commerce');
    }
  }
  return Array.from(out);
}

// ============================================================================
// Draggable Compact Employee Pill + Droppable Role Card (@dnd-kit/core)
// ============================================================================

const DraggableEmployeePill: React.FC<{
  user: OrgUserItem;
  roleCount: number;
  focused?: boolean;
  onToggleFocus?: () => void;
}> = ({ user, roleCount, focused = false, onToggleFocus }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `drag-user:${user.id}`,
    data: { user },
  });

  return (
    <Tooltip
      title={`${user.name} · ${user.deptName}`}
      mouseEnterDelay={0.45}
    >
      <button
        type="button"
        ref={setNodeRef}
        {...listeners}
        {...attributes}
        aria-pressed={focused}
        onClick={() => onToggleFocus?.()}
        className={`group inline-flex shrink-0 cursor-grab items-center gap-1.5 rounded-full border py-1 pl-1.5 pr-2.5 text-xs transition active:cursor-grabbing ${
          focused
            ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8] shadow-[0_2px_8px_rgba(35,86,216,0.16)]'
            : 'border-[#E2E8F0] bg-white hover:border-[#2356D8] hover:shadow-[0_2px_8px_rgba(35,86,216,0.12)]'
        } ${isDragging ? 'opacity-40' : ''}`}
      >
        <GripVertical className="h-3 w-0 overflow-hidden text-slate-300 opacity-0 transition-all duration-150 group-hover:w-3 group-hover:opacity-80" />
        <span
          className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${getAvatarTone(
            user.name
          )}`}
        >
          {user.name.slice(0, 1)}
        </span>
        <span className={`font-medium ${focused ? 'font-semibold text-[#1D46B8]' : 'text-slate-800'}`}>
          {user.name}
        </span>
        {roleCount > 0 && (
          <span
            className={`text-[10.5px] tabular-nums ${
              focused ? 'font-semibold text-[#2356D8]' : 'text-slate-500'
            }`}
          >
            {roleCount}
          </span>
        )}
      </button>
    </Tooltip>
  );
};

const DroppableRoleCard: React.FC<{
  role: OrgRoleItem;
  members: OrgUserItem[];
  grant: RoleMenuGrantSnapshot | undefined;
  maxGrantCount: number;
  sensitivePerms: PermissionCode[];
  busy: boolean;
  dragState?: 'none' | 'already' | 'eligible';
  xrayState?: 'none' | 'matched' | 'dimmed';
  isProtectedAdminUser: (u: OrgUserItem) => boolean;
  onEditRole: () => void;
  onChangeScope: (nextScope: DataScopeMode) => void;
  onOpenPicker: () => void;
  onRemoveMember: (user: OrgUserItem) => void;
  onCompareWith: () => void;
  onNavigateAuth: () => void;
}> = ({
  role,
  members,
  grant,
  maxGrantCount,
  sensitivePerms,
  busy,
  dragState = 'none',
  xrayState = 'none',
  isProtectedAdminUser,
  onEditRole,
  onChangeScope,
  onOpenPicker,
  onRemoveMember,
  onCompareWith,
  onNavigateAuth,
}) => {
  const { setNodeRef, isOver } = useDroppable({
    id: `drop-role:${role.id}`,
    data: { role },
    disabled: dragState === 'already',
  });

  const sc = SCOPE_TIER[role.dataScope];
  const grantCount = grant?.menuIds.length ?? 0;
  const grantPct =
    maxGrantCount > 0 ? Math.max(8, Math.min(100, Math.round((grantCount / maxGrantCount) * 100))) : sc.pct;

  return (
    <div
      ref={setNodeRef}
      className={`group/card flex flex-col justify-between rounded-xl border bg-white p-4 transition-all duration-150 ${
        isOver
          ? 'border-dashed border-[#2356D8] bg-[#F5F8FF] shadow-[0_8px_24px_rgba(35,86,216,0.14)] ring-2 ring-[#2356D8]/20'
          : dragState === 'already'
          ? 'border-emerald-200 bg-emerald-50/25'
          : dragState === 'eligible'
          ? 'border-dashed border-[#93B4FD] bg-white'
          : xrayState === 'matched'
          ? 'border-[#2356D8] bg-[#F8FAFF] shadow-[0_6px_18px_rgba(35,86,216,0.1)] ring-1 ring-[#2356D8]/40'
          : xrayState === 'dimmed'
          ? 'border-[#E2E8F0] opacity-50'
          : 'border-[#E2E8F0] hover:border-[#CBD5E1] hover:shadow-[0_4px_14px_rgba(15,23,42,0.04)]'
      } ${busy ? 'opacity-70' : ''}`}
    >
      <div className="space-y-3">
        {/* Card Header（去重框胶囊、单层极简排布） */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Tooltip title={`编码：${role.code}`}>
                <span className="truncate text-[13.5px] font-semibold text-slate-900">
                  {role.name}
                </span>
              </Tooltip>
              {dragState === 'already' && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                  <Check className="h-2.5 w-2.5" />
                  已拥有
                </span>
              )}
              {sensitivePerms.length > 0 && (
                <Tooltip
                  title={`敏感权限：${sensitivePerms
                    .map((c) => SENSITIVE_PERMS.find((p) => p.code === c)?.label || c)
                    .join('、')}`}
                >
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[10.5px] font-medium tabular-nums text-[#BE123C]">
                    <ShieldAlert className="h-3 w-3" />
                    {sensitivePerms.length}
                  </span>
                </Tooltip>
              )}
            </div>

            <div className="mt-1 flex items-center gap-2 text-[11px]">
              <ScopeTierPopover value={role.dataScope} onChange={onChangeScope} />
              <span className="text-slate-300">·</span>
              <span className="tabular-nums text-slate-500">
                {grant ? `${grantCount} 项授权` : '—'}
              </span>
            </div>
          </div>

          <Tooltip title="编辑角色">
            <button
              type="button"
              onClick={onEditRole}
              aria-label={`编辑角色 ${role.name}`}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>

        {/* 极细一体化授权比例线 */}
        <div className="h-[3px] w-full overflow-hidden rounded-full bg-[#F1F5F9]">
          <div
            style={{ width: `${grantPct}%`, backgroundColor: sc.color }}
            className="h-full rounded-full opacity-80 transition-all duration-300"
          />
        </div>

        {/* 直接落于白卡表面的成员区（彻底消除多余的 54px 内层灰框） */}
        <div className="min-h-[30px]">
          {isOver ? (
            <div className="flex h-[30px] items-center justify-center gap-1.5 rounded-lg bg-[#EEF3FF] text-xs font-semibold text-[#1D46B8]">
              <UserPlus className="h-3.5 w-3.5" />
              <span>松开纳入「{role.name}」</span>
            </div>
          ) : members.length === 0 ? (
            <div className="flex h-[30px] items-center text-[11.5px] text-slate-500">
              暂无成员
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {members.map((u) => {
                const locked = isProtectedAdminUser(u) && isSuperRole(role);
                return (
                  <span
                    key={u.id}
                    className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#F3F6FA] py-0.5 pl-1 pr-2 text-[11.5px] font-medium text-slate-800 transition hover:bg-[#EEF3FF]"
                  >
                    <span
                      className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9.5px] font-semibold ${getAvatarTone(
                        u.name
                      )}`}
                    >
                      {u.name.slice(0, 1)}
                    </span>
                    <span className="truncate" title={u.name}>{u.name}</span>
                    {locked ? (
                      <Lock className="h-2.5 w-2.5 text-[#2356D8]" />
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRemoveMember(u)}
                        className="ml-0.5 rounded-full text-slate-500 transition hover:text-[#DC2626]"
                        aria-label={`将${u.name}移出${role.name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions（清爽底线 + 轻量幽灵按钮） */}
      <div className="mt-3 flex items-center justify-between border-t border-[#F1F5F9] pt-2.5 text-[11.5px]">
        <span className="tabular-nums text-slate-500">{members.length} 人</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={onOpenPicker}
            className="inline-flex h-6 items-center gap-1 rounded-md px-2 font-medium text-[#2356D8] transition hover:bg-[#EEF3FF]"
          >
            <Plus className="h-3 w-3" />
            <span>选人</span>
          </button>
          <Tooltip title="对比角色差异">
            <button
              type="button"
              aria-label={`对比角色 ${role.name}`}
              onClick={onCompareWith}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
            >
              <GitCompare className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <Tooltip title="配置菜单与按钮权限">
            <button
              type="button"
              aria-label="配置菜单与按钮权限"
              onClick={onNavigateAuth}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Main Studio: R2 (Matrix + Drag Board + Diff) + R3 (Policy Flow + Simulator)
// ============================================================================

export const OrgRoleGovernanceStudio: React.FC<OrgRoleGovernanceStudioProps> = ({
  roles,
  allUsers,
  depts,
  loading = false,
  userActionOverrides,
  isProtectedAdminUser,
  onOpenRoleModal,
  onSelectRoleScope,
  onAssignRoleMembers,
  onOpenOverride,
  onNavigateAuthCenter,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'matrix' | 'board' | 'graph'>('matrix');
  const compactTabs = useMediaQuery('(max-width: 839px)');
  const reduceMotion = useReducedMotion();
  const [scopeFilter, setScopeFilter] = useState<'ALL_FILTER' | DataScopeMode>('ALL_FILTER');
  const [keyword, setKeyword] = useState('');
  const [onlyPopulatedRoles, setOnlyPopulatedRoles] = useState(false);

  // 全量角色授权缓存 + 菜单树（保证矩阵 / 棋盘 / Diff / 血缘图谱 100% 同源一致）
  const [grantCache, setGrantCache] = useState<Record<string, RoleMenuGrantSnapshot>>({});
  const [menuTree, setMenuTree] = useState<SysMenuNode[]>([]);

  // Saving & picker modal state
  const [busyRoleId, setBusyRoleId] = useState<string | null>(null);
  const [busyCellKey, setBusyCellKey] = useState<string | null>(null);
  const [pickerRole, setPickerRole] = useState<OrgRoleItem | null>(null);

  // Refs for horizontal scroll polish
  const diffRef = useRef<HTMLElement>(null);
  const matrixScrollRef = useRef<HTMLDivElement | null>(null);
  const dockScrollRef = useRef<HTMLDivElement | null>(null);
  const deptStripRef = useRef<HTMLDivElement | null>(null);

  // Drag Board states
  const [dockDeptFilter, setDockDeptFilter] = useState<string>('ALL');
  const [draggingUser, setDraggingUser] = useState<OrgUserItem | null>(null);

  // Dual-Role Diff Drawer states
  const [diffOpen, setDiffOpen] = useState(false);
  const [diffLeftId, setDiffLeftId] = useState<string>('');
  const [diffRightId, setDiffRightId] = useState<string>('');

  // R3 单一真相源（simUserId 与 graphFocus 强同步，绝无初始错位！）
  const [simUserId, setSimUserId] = useState<string>('');
  const [graphFocus, setGraphFocus] = useState<{
    type: 'user' | 'role' | 'domain';
    id: string;
  } | null>(null);
  const [hoveredGraphNode, setHoveredGraphNode] = useState<{
    type: 'user' | 'role' | 'domain';
    id: string;
  } | null>(null);
  const [hoveredMatrixRoleId, setHoveredMatrixRoleId] = useState<string | null>(null);
  const [focusedDockUserId, setFocusedDockUserId] = useState<string | null>(null);
  const [graphShowAll, setGraphShowAll] = useState(false);
  const graphContainerRef = useRef<HTMLDivElement | null>(null);
  const [graphContainerW, setGraphContainerW] = useState<number>(680);

  // Mobile (<768px) & Tablet (<1024px) dedicated states
  const [mobileSelectedRoleId, setMobileSelectedRoleId] = useState<string>('');
  const [mobileRoleDrawerOpen, setMobileRoleDrawerOpen] = useState(false);
  const roleTrigger = useRef<HTMLButtonElement>(null);
  const [mobileMatrixMode, setMobileMatrixMode] = useState<'cards' | 'grid'>('cards');
  const [mobileSimDrawerOpen, setMobileSimDrawerOpen] = useState(false);

  useEffect(() => {
    if (!diffOpen) return;
    const previous = document.activeElement;
    diffRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [diffOpen]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (pickerRole || mobileRoleDrawerOpen || mobileSimDrawerOpen) return;
    const target = event.target as HTMLElement;
    if (!event.currentTarget.contains(target)) return;
    if (diffOpen) setDiffOpen(false);
    else if (target.tagName === 'INPUT' && keyword) setKeyword('');
    else if (viewMode === 'board') setFocusedDockUserId(null);
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const activeUsers = useMemo(
    () => allUsers.filter((u) => u.status !== 'resigned'),
    [allUsers]
  );
  const activeUserIdSet = useMemo(() => new Set(activeUsers.map((u) => u.id)), [activeUsers]);

  const getRoleActiveMemberIds = (role: OrgRoleItem): string[] =>
    role.memberIds.filter((id) => activeUserIdSet.has(id));

  // 部门层级深度映射（用于矩阵正确缩进子部门）
  const deptDepthMap = useMemo(() => {
    const map = new Map<string, number>();
    const walk = (nodes: OrgDeptNode[], depth: number) => {
      for (const n of nodes) {
        map.set(n.name, depth);
        if (n.children?.length) walk(n.children, depth + 1);
      }
    };
    walk(depts, 0);
    return map;
  }, [depts]);

  // 确定性排序：数据范围降序（全公司 → 部门 → 关联 → 本人），同级按人数降序
  const sortedRoles = useMemo(() => {
    return [...roles].sort((a, b) => {
      const tierDiff = SCOPE_TIER[b.dataScope].tier - SCOPE_TIER[a.dataScope].tier;
      if (tierDiff !== 0) return tierDiff;
      const countDiff = getRoleActiveMemberIds(b).length - getRoleActiveMemberIds(a).length;
      if (countDiff !== 0) return countDiff;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
  }, [roles, activeUserIdSet]);

  // 初始化 Diff 默认角色
  useEffect(() => {
    if (sortedRoles.length === 0) return;
    if (!diffLeftId || !sortedRoles.some((r) => r.id === diffLeftId)) {
      const populated = sortedRoles.filter((r) => getRoleActiveMemberIds(r).length > 0);
      const pool = populated.length >= 2 ? populated : sortedRoles;
      setDiffLeftId(pool[0]?.id || sortedRoles[0].id);
      setDiffRightId(pool[1]?.id || sortedRoles[Math.min(1, sortedRoles.length - 1)].id);
    } else if (sortedRoles.length > 1 && (diffLeftId === diffRightId || !sortedRoles.some((r) => r.id === diffRightId))) {
      setDiffRightId(sortedRoles.find((r) => r.id !== diffLeftId)!.id);
    }
  }, [sortedRoles, diffLeftId, diffRightId]);

  // 单一真相源初始化：默认聚焦第一位在职成员（图谱与右侧有效权限预览首帧 100% 同步）
  useEffect(() => {
    if (activeUsers.length === 0) return;
    if (!simUserId || !activeUsers.some((u) => u.id === simUserId)) {
      const defaultUser = activeUsers[0];
      setSimUserId(defaultUser.id);
      setGraphFocus({ type: 'user', id: defaultUser.id });
    }
  }, [activeUsers, simUserId]);

  // 响应图谱容器真实宽度（支持 1024px–2560px 全桌面分辨率 0 横向裁切）
  useEffect(() => {
    const el = graphContainerRef.current;
    if (!el || viewMode !== 'graph') return;
    const update = () => {
      const w = el.clientWidth - 32;
      if (w >= 360) setGraphContainerW(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  // 全量拉取所有角色授权快照 + 菜单树（100% 同源，消除 94 错数）
  useEffect(() => {
    let cancelled = false;
    void listAdminMenus()
      .then((res) => {
        if (!cancelled) setMenuTree(res.tree);
      })
      .catch(() => {});

    if (roles.length > 0) {
      void Promise.all(
        roles.map((r) =>
          getRoleMenuGrants(r.id)
            .then((snap) => ({ id: r.id, snap }))
            .catch(() => null)
        )
      ).then((results) => {
        if (cancelled) return;
        setGrantCache((prev) => {
          const next = { ...prev };
          for (const item of results) {
            if (item) next[item.id] = item.snap;
          }
          return next;
        });
      });
    }
    return () => {
      cancelled = true;
    };
  }, [roles]);

  const maxGrantCount = useMemo(() => {
    let max = 0;
    for (const r of roles) {
      const cnt = grantCache[r.id]?.menuIds.length ?? 0;
      if (cnt > max) max = cnt;
    }
    return max;
  }, [roles, grantCache]);

  const filteredRoles = useMemo(() => {
    const q = keyword.trim();
    return sortedRoles.filter((r) => {
      if (scopeFilter !== 'ALL_FILTER' && r.dataScope !== scopeFilter) return false;
      if (onlyPopulatedRoles && getRoleActiveMemberIds(r).length === 0) return false;
      if (q) {
        const roleHit = matchPinyinQuery(r.name, q, [r.code, r.group]).matched;
        const memberHit = activeUsers.some(
          (u) =>
            r.memberIds.includes(u.id) &&
            matchPinyinQuery(u.name, q, [u.username, u.deptName, u.title]).matched
        );
        if (!roleHit && !memberHit) return false;
      }
      return true;
    });
  }, [sortedRoles, scopeFilter, onlyPopulatedRoles, keyword, activeUsers]);

  const filteredUsers = useMemo(() => {
    const q = keyword.trim();
    if (!q) return activeUsers;
    const hitUsers = activeUsers.filter(
      (u) => matchPinyinQuery(u.name, q, [u.username, u.deptName, u.title, ...u.roleNames]).matched
    );
    return hitUsers.length > 0 ? hitUsers : activeUsers;
  }, [activeUsers, keyword]);

  // 按组织树顺序分组的成员（保留子部门缩进层级）
  const usersByDept = useMemo(() => {
    const deptOrder = flattenDeptTree(depts).map((d) => d.name);
    const map = new Map<string, OrgUserItem[]>();
    for (const u of filteredUsers) {
      const key = u.deptName || '未分配部门';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(u);
    }
    return Array.from(map.entries())
      .map(([deptName, items]) => ({
        deptName,
        depth: deptDepthMap.get(deptName) ?? 0,
        order: deptOrder.indexOf(deptName),
        items,
      }))
      .sort((a, b) => (a.order === -1 ? 999 : a.order) - (b.order === -1 ? 999 : b.order));
  }, [filteredUsers, depts, deptDepthMap]);

  const handleToggleMembership = async (role: OrgRoleItem, targetUser: OrgUserItem) => {
    if (busyRoleId) {
      onNotify('正在保存角色成员，请稍候', 'info');
      return;
    }
    const currentIds = getRoleActiveMemberIds(role);
    const has = currentIds.includes(targetUser.id);
    if (has && isProtectedAdminUser(targetUser) && isSuperRole(role)) {
      onNotify(`「${targetUser.name}」受保护，无法移出「${role.name}」`, 'warning');
      return;
    }
    const nextIds = has
      ? currentIds.filter((id) => id !== targetUser.id)
      : [...currentIds, targetUser.id];
    const cellKey = `${role.id}:${targetUser.id}`;
    setBusyCellKey(cellKey);
    setBusyRoleId(role.id);
    try {
      await onAssignRoleMembers(role, nextIds);
    } finally {
      setBusyCellKey(null);
      setBusyRoleId(null);
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    const user = event.active.data.current?.user as OrgUserItem | undefined;
    if (user) setDraggingUser(user);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setDraggingUser(null);
    const { active, over } = event;
    if (!over) return;
    const user = active.data.current?.user as OrgUserItem | undefined;
    const role = over.data.current?.role as OrgRoleItem | undefined;
    if (!user || !role) return;
    if (busyRoleId) {
      onNotify('正在保存角色成员，请稍候', 'info');
      return;
    }

    const currentIds = getRoleActiveMemberIds(role);
    if (currentIds.includes(user.id)) {
      onNotify(`${user.name} 已在「${role.name}」中`, 'info');
      return;
    }
    setBusyRoleId(role.id);
    try {
      await onAssignRoleMembers(role, [...currentIds, user.id]);
    } finally {
      setBusyRoleId(null);
    }
  };

  // ============================================================================
  // R3 权限流向图谱：默认呈现焦点子图 / 紧凑全览，5 大业务域永远 100% 首屏居中可见
  // ============================================================================
  const simUser = useMemo(
    () => activeUsers.find((u) => u.id === simUserId) || activeUsers[0] || null,
    [activeUsers, simUserId]
  );

  const { graphUsers, graphRoles } = useMemo(() => {
    const activePopRoles = filteredRoles.filter((r) => getRoleActiveMemberIds(r).length > 0);
    const baseRoles = activePopRoles.length > 0 ? activePopRoles : filteredRoles.slice(0, 8);
    if (!graphShowAll && graphFocus) {
      // 聚焦清晰度：将当前关联的成员与角色优先排在顶部，总行数 ≤ 8，确保 100% 零纵向裁切！
      const relatedRoleIds = new Set<string>();
      const relatedUserIds = new Set<string>();
      if (graphFocus.type === 'user') {
        relatedUserIds.add(graphFocus.id);
        baseRoles.forEach((r) => {
          if (r.memberIds.includes(graphFocus.id)) relatedRoleIds.add(r.id);
        });
      } else if (graphFocus.type === 'role') {
        relatedRoleIds.add(graphFocus.id);
        const r = roles.find((x) => x.id === graphFocus.id);
        r?.memberIds.forEach((uid) => relatedUserIds.add(uid));
      } else if (graphFocus.type === 'domain') {
        baseRoles.forEach((r) => {
          if (getRoleDomainIds(r, grantCache[r.id], menuTree).includes(graphFocus.id)) {
            relatedRoleIds.add(r.id);
            r.memberIds.forEach((uid) => relatedUserIds.add(uid));
          }
        });
      }
      const orderedUsers = [...filteredUsers]
        .sort((a, b) => Number(relatedUserIds.has(b.id)) - Number(relatedUserIds.has(a.id)))
        .slice(0, 8);
      const orderedRoles = [...baseRoles]
        .sort((a, b) => Number(relatedRoleIds.has(b.id)) - Number(relatedRoleIds.has(a.id)))
        .slice(0, 7);
      return { graphUsers: orderedUsers, graphRoles: orderedRoles };
    }
    return {
      graphUsers: filteredUsers.slice(0, 12),
      graphRoles: baseRoles.slice(0, 10),
    };
  }, [filteredUsers, filteredRoles, graphShowAll, graphFocus, roles, grantCache, menuTree]);

  const { litUsers, litRoles, litDomains } = useMemo(() => {
    const uSet = new Set<string>();
    const rSet = new Set<string>();
    const dSet = new Set<string>();
    const activeTarget = hoveredGraphNode || graphFocus;

    if (!activeTarget) {
      graphUsers.forEach((u) => uSet.add(u.id));
      graphRoles.forEach((r) => rSet.add(r.id));
      DOMAIN_BUCKETS.forEach((d) => dSet.add(d.id));
      return { litUsers: uSet, litRoles: rSet, litDomains: dSet };
    }

    if (activeTarget.type === 'role') {
      const r = roles.find((x) => x.id === activeTarget.id);
      if (r) {
        rSet.add(r.id);
        getRoleActiveMemberIds(r).forEach((uid) => uSet.add(uid));
        getRoleDomainIds(r, grantCache[r.id], menuTree).forEach((did) => dSet.add(did));
      }
    } else if (activeTarget.type === 'user') {
      uSet.add(activeTarget.id);
      for (const r of graphRoles) {
        if (r.memberIds.includes(activeTarget.id)) {
          rSet.add(r.id);
          getRoleDomainIds(r, grantCache[r.id], menuTree).forEach((did) => dSet.add(did));
        }
      }
    } else if (activeTarget.type === 'domain') {
      dSet.add(activeTarget.id);
      for (const r of graphRoles) {
        if (getRoleDomainIds(r, grantCache[r.id], menuTree).includes(activeTarget.id)) {
          rSet.add(r.id);
          getRoleActiveMemberIds(r).forEach((uid) => uSet.add(uid));
        }
      }
    }
    return { litUsers: uSet, litRoles: rSet, litDomains: dSet };
  }, [hoveredGraphNode, graphFocus, graphUsers, graphRoles, roles, grantCache, menuTree]);

  const simAggregation = useMemo(() => {
    if (!simUser) return null;
    const heldRoles = roles.filter((r) => r.memberIds.includes(simUser.id));
    let maxScope: DataScopeMode = 'SELF_ONLY';
    let maxScopeSource = '默认规则';
    for (const r of heldRoles) {
      if (SCOPE_TIER[r.dataScope].tier >= SCOPE_TIER[maxScope].tier) {
        maxScope = r.dataScope;
        maxScopeSource = r.name;
      }
    }

    const sensitiveTrace = SENSITIVE_PERMS.map((sp) => {
      const override = userActionOverrides.find(
        (o) =>
          (o.userId === simUser.id || o.userName === simUser.name) && o.permission === sp.code
      );
      const fromRoles = heldRoles
        .filter((r) => getRoleSensitivePerms(r, grantCache[r.id]).includes(sp.code))
        .map((r) => r.name);

      let effective: 'ALLOW' | 'DENY' = fromRoles.length > 0 ? 'ALLOW' : 'DENY';
      let overrideTag: 'ALLOW' | 'DENY' | null = null;
      if (override?.effect === 'ALLOW') {
        effective = 'ALLOW';
        overrideTag = 'ALLOW';
      } else if (override?.effect === 'DENY') {
        effective = 'DENY';
        overrideTag = 'DENY';
      }
      return { ...sp, effective, fromRoles, overrideTag };
    });

    const reachedDomains = new Set<string>();
    heldRoles.forEach((r) => {
      getRoleDomainIds(r, grantCache[r.id], menuTree).forEach((d) => reachedDomains.add(d));
    });

    return { heldRoles, maxScope, maxScopeSource, sensitiveTrace, reachedDomains };
  }, [simUser, roles, userActionOverrides, grantCache, menuTree]);

  // Diff Drawer 计算（100% 与全量 grantCache 同源）
  const diffLeftRole = sortedRoles.find((r) => r.id === diffLeftId) || sortedRoles[0] || null;
  const diffRightRole =
    sortedRoles.find((r) => r.id === diffRightId) || sortedRoles[1] || sortedRoles[0] || null;

  const compareWith = (role: OrgRoleItem) => {
    const other = sortedRoles.find((item) => item.id !== role.id);
    if (!other) {
      onNotify('至少需要两个角色才能对比', 'info');
      return;
    }
    setDiffLeftId(role.id);
    if (role.id === diffRightRole?.id) setDiffRightId(other.id);
    setDiffOpen(true);
  };

  const diffSummary = useMemo(() => {
    if (!diffLeftRole || !diffRightRole) return null;
    const leftSet = new Set(getRoleActiveMemberIds(diffLeftRole));
    const rightSet = new Set(getRoleActiveMemberIds(diffRightRole));
    const common = activeUsers.filter((u) => leftSet.has(u.id) && rightSet.has(u.id));
    const onlyLeft = activeUsers.filter((u) => leftSet.has(u.id) && !rightSet.has(u.id));
    const onlyRight = activeUsers.filter((u) => !leftSet.has(u.id) && rightSet.has(u.id));
    const leftSens = new Set(getRoleSensitivePerms(diffLeftRole, grantCache[diffLeftRole.id]));
    const rightSens = new Set(getRoleSensitivePerms(diffRightRole, grantCache[diffRightRole.id]));
    const diffCount = SENSITIVE_PERMS.filter(
      (sp) => leftSens.has(sp.code) !== rightSens.has(sp.code)
    ).length;
    return {
      common,
      onlyLeft,
      onlyRight,
      leftSens,
      rightSens,
      diffCount,
      leftGrantCount: grantCache[diffLeftRole.id]?.menuIds.length ?? '—',
      rightGrantCount: grantCache[diffRightRole.id]?.menuIds.length ?? '—',
    };
  }, [diffLeftRole, diffRightRole, activeUsers, grantCache]);

  const dockDepts = useMemo(() => {
    const counts = new Map<string, number>();
    activeUsers.forEach((u) => counts.set(u.deptName, (counts.get(u.deptName) || 0) + 1));
    return Array.from(counts.entries());
  }, [activeUsers]);

  const dockUsers = useMemo(
    () => filteredUsers.filter((u) => dockDeptFilter === 'ALL' || u.deptName === dockDeptFilter),
    [filteredUsers, dockDeptFilter]
  );

  // 图谱全流体 3 列 SVG 坐标（无硬编码宽下限，任何桌面宽度下 3 列 + 5 大域 100% 同屏零裁切）
  const graphLayout = useMemo(() => {
    const U_H = 44;
    const U_GAP = 7;
    const R_H = 48;
    const R_GAP = 8;
    const D_H = 56;
    const D_GAP = 10;

    const uTotal = Math.max(1, graphUsers.length) * (U_H + U_GAP) - U_GAP;
    const rTotal = Math.max(1, graphRoles.length) * (R_H + R_GAP) - R_GAP;
    const dTotal = DOMAIN_BUCKETS.length * (D_H + D_GAP) - D_GAP;
    const height = Math.max(396, uTotal + 28, rTotal + 28, dTotal + 28);

    const width = Math.max(500, Math.min(880, graphContainerW));
    const padX = width < 580 ? 12 : 18;
    const colGap = Math.max(40, Math.min(96, Math.floor((width - padX * 2) * 0.125)));
    const colW = Math.floor((width - padX * 2 - colGap * 2) / 3);
    const uX = padX;
    const rX = uX + colW + colGap;
    const dX = rX + colW + colGap;

    const uStartY = Math.max(14, Math.round((height - uTotal) / 2));
    const rStartY = Math.max(14, Math.round((height - rTotal) / 2));
    const dStartY = Math.max(14, Math.round((height - dTotal) / 2));

    return {
      width,
      height,
      uX,
      uW: colW,
      uH: U_H,
      uGap: U_GAP,
      uStartY,
      rX,
      rW: colW,
      rH: R_H,
      rGap: R_GAP,
      rStartY,
      dX,
      dW: colW,
      dH: D_H,
      dGap: D_GAP,
      dStartY,
    };
  }, [graphUsers.length, graphRoles.length, graphContainerW]);

  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
  };

  const fanY = (idx: number, total: number, maxSpan: number) => {
    if (total <= 1) return 0;
    return (idx / (total - 1) - 0.5) * maxSpan;
  };

  // 构建分层 SVG 曲线（先低饱和背景线，再叠绘高清亮线，杜绝重影毛刺）
  const { bgWires, fgWires } = useMemo(() => {
    const bg: React.ReactNode[] = [];
    const fg: React.ReactNode[] = [];

    graphRoles.forEach((role, ri) => {
      const membersInGraph = getRoleActiveMemberIds(role).filter((uid) =>
        graphUsers.some((u) => u.id === uid)
      );
      const rCenterY =
        graphLayout.rStartY + ri * (graphLayout.rH + graphLayout.rGap) + graphLayout.rH / 2;

      membersInGraph.forEach((uid, mi) => {
        const ui = graphUsers.findIndex((u) => u.id === uid);
        if (ui < 0) return;
        const lit = litRoles.has(role.id) && litUsers.has(uid);
        const y1 =
          graphLayout.uStartY + ui * (graphLayout.uH + graphLayout.uGap) + graphLayout.uH / 2;
        const y2 = rCenterY + fanY(mi, membersInGraph.length, 16);
        const strokeCol = lit ? SCOPE_TIER[role.dataScope].color : '#CBD5E1';
        const el = lit ? (
          <g key={`u2r-${uid}-${role.id}`}>
            <path
              d={curve(graphLayout.uX + graphLayout.uW, y1, graphLayout.rX, y2)}
              fill="none"
              stroke={strokeCol}
              strokeWidth={2}
              opacity={0.95}
            />
            <circle cx={graphLayout.uX + graphLayout.uW} cy={y1} r={2.5} fill="#FFFFFF" stroke={strokeCol} strokeWidth={1.6} />
            <circle cx={graphLayout.rX} cy={y2} r={2.5} fill="#FFFFFF" stroke={strokeCol} strokeWidth={1.6} />
          </g>
        ) : (
          <path
            key={`u2r-${uid}-${role.id}`}
            d={curve(graphLayout.uX + graphLayout.uW, y1, graphLayout.rX, y2)}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={1.1}
            opacity={0.38}
          />
        );
        if (lit) fg.push(el);
        else bg.push(el);
      });

      const domIds = getRoleDomainIds(role, grantCache[role.id], menuTree);
      domIds.forEach((domId, diIdx) => {
        const di = DOMAIN_BUCKETS.findIndex((d) => d.id === domId);
        if (di < 0) return;
        const lit = litRoles.has(role.id) && litDomains.has(domId);
        const y1 = rCenterY + fanY(diIdx, domIds.length, 18);
        const y2 =
          graphLayout.dStartY + di * (graphLayout.dH + graphLayout.dGap) + graphLayout.dH / 2;
        const strokeCol = lit ? DOMAIN_BUCKETS[di].color : '#CBD5E1';
        const el = lit ? (
          <g key={`r2d-${role.id}-${domId}`}>
            <path
              d={curve(graphLayout.rX + graphLayout.rW, y1, graphLayout.dX, y2)}
              fill="none"
              stroke={strokeCol}
              strokeWidth={2}
              opacity={0.92}
            />
            <circle cx={graphLayout.rX + graphLayout.rW} cy={y1} r={2.5} fill="#FFFFFF" stroke={strokeCol} strokeWidth={1.6} />
            <circle cx={graphLayout.dX} cy={y2} r={2.5} fill="#FFFFFF" stroke={strokeCol} strokeWidth={1.6} />
          </g>
        ) : (
          <path
            key={`r2d-${role.id}-${domId}`}
            d={curve(graphLayout.rX + graphLayout.rW, y1, graphLayout.dX, y2)}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={1.1}
            opacity={0.32}
          />
        );
        if (lit) fg.push(el);
        else bg.push(el);
      });
    });

    return { bgWires: bg, fgWires: fg };
  }, [graphRoles, graphUsers, graphLayout, litRoles, litUsers, litDomains, grantCache, menuTree]);

  const mobileFocusedRole = useMemo(
    () =>
      filteredRoles.find((r) => r.id === mobileSelectedRoleId) ||
      filteredRoles[0] ||
      null,
    [filteredRoles, mobileSelectedRoleId]
  );

  const mobileFocusedRoleMembers = useMemo(() => {
    if (!mobileFocusedRole) return [];
    const ids = new Set(getRoleActiveMemberIds(mobileFocusedRole));
    return activeUsers.filter((u) => ids.has(u.id));
  }, [mobileFocusedRole, activeUsers, activeUserIdSet]);

  const mobileRoleIndex = filteredRoles.findIndex((item) => item.id === mobileFocusedRole?.id);
  useEffect(() => {
    if (mobileMatrixMode !== 'grid' || mobileRoleIndex < 0 || mobileRoleDrawerOpen || viewMode !== 'matrix') return;
    const grid = matrixScrollRef.current;
    const header = grid?.querySelector('thead tr');
    const columns = header?.querySelectorAll('th');
    if (!grid || !columns?.length) return;
    const column = columns[mobileRoleIndex + 1];
    if (column) {
      const left = grid.scrollLeft + column.getBoundingClientRect().left - columns[0].getBoundingClientRect().right;
      grid.scrollTo({ left, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }, [viewMode, mobileMatrixMode, mobileRoleDrawerOpen, mobileRoleIndex, reduceMotion]);

  const pickerIds = useMemo(
    () => pickerRole ? getRoleActiveMemberIds(pickerRole) : [],
    [pickerRole, activeUserIdSet]
  );

  const resetFilters = () => {
    setKeyword('');
    setScopeFilter('ALL_FILTER');
    setOnlyPopulatedRoles(false);
    setFocusedDockUserId(null);
    setDockDeptFilter('ALL');
  };

  const emptyRoles = (
    <EmptyState
      icon={<Shield className="h-5 w-5" />}
      title={roles.length ? '没有匹配的角色' : '暂无角色'}
      action={roles.length > 0 && (
        <button type="button" onClick={resetFilters} className="oa-btn-ghost h-8 px-3 text-xs">
          清空筛选
        </button>
      )}
    />
  );

  const viewMotion = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 5 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: reduceMotion ? 0 : 0.16, ease: 'easeOut' as const },
  };

  const renderEffectivePermissionBody = () => (
    <>
      <div className="space-y-2.5 border-b border-[#EDF2F7] px-4 py-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-900">
            <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>有效权限预览</span>
          </span>
          {simAggregation && simAggregation.heldRoles.length >= 2 ? (
            <span className="text-[11px] font-semibold text-[#1D46B8]">
              {simAggregation.heldRoles.length} 角色叠加
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">
              {simAggregation?.heldRoles.length === 1 ? '单角色' : '未分配'}
            </span>
          )}
        </div>

        <CraftCombobox
          value={simUser?.id || ''}
          onChange={(val) => {
            setSimUserId(val);
            setGraphFocus({ type: 'user', id: val });
          }}
          variant="soft"
          align="right"
          panelWidth={276}
          searchPlaceholder="搜索成员姓名、部门..."
          className="w-full"
          options={activeUsers.map((u) => {
            const rc = roles.filter((r) => r.memberIds.includes(u.id)).length;
            return {
              value: u.id,
              label: u.name,
              subLabel: `${u.deptName}${u.title ? ` · ${u.title}` : ''}`,
              badge: `${rc} 角色`,
              searchText: `${u.name} ${u.username} ${u.deptName}`,
            };
          })}
        />
      </div>

      {simUser && simAggregation ? (
        <>
          <motion.div
            key={simUser.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="sidebar-scroll flex-1 divide-y divide-[#F1F5F9] overflow-y-auto px-4 text-xs"
          >
            <div className="space-y-2 py-3.5">
              <div className="text-[11px] font-semibold tracking-wide text-slate-500">数据范围</div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  style={{ color: SCOPE_TIER[simAggregation.maxScope].color }}
                  className="text-[15px] font-bold tracking-tight"
                >
                  {DATA_SCOPE_META[simAggregation.maxScope].label}
                </span>
                <span className="text-[11px] text-slate-500">
                  源自 {simAggregation.maxScopeSource}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {simAggregation.heldRoles.length === 0 ? (
                  <span className="text-[11px] text-slate-500">未分配角色</span>
                ) : (
                  simAggregation.heldRoles.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setGraphFocus({ type: 'role', id: r.id });
                        setMobileSimDrawerOpen(false);
                      }}
                      className="rounded-md bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                    >
                      {r.name}
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-2 py-3.5">
              <div className="text-[11px] font-semibold tracking-wide text-slate-500">
                可访问的业务
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {DOMAIN_BUCKETS.filter((d) => d.id !== 'dom-sensitive').map((dom) => {
                  const hit = simAggregation.reachedDomains.has(dom.id);
                  return (
                    <div
                      key={dom.id}
                      className={`inline-flex items-center gap-1.5 truncate text-[12px] ${
                        hit ? 'font-medium text-slate-800' : 'text-slate-500'
                      }`}
                    >
                      {hit ? (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F8A5F]" />
                      ) : (
                        <Lock className="h-3 w-3 shrink-0 text-slate-300" />
                      )}
                      <span className="truncate">{dom.title}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="py-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wide text-slate-500">
                  敏感操作权限
                </span>
                <span className="tabular-nums text-[11px] text-slate-500">
                  {simAggregation.sensitiveTrace.filter((s) => s.effective === 'ALLOW').length} /{' '}
                  {SENSITIVE_PERMS.length} 允许
                </span>
              </div>
              <div className="divide-y divide-[#F1F5F9]">
                {simAggregation.sensitiveTrace.map((item) => {
                  const allowed = item.effective === 'ALLOW';
                  return (
                    <div key={item.code} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0 leading-tight">
                        <div className="truncate text-[12px] font-medium text-slate-800">
                          {item.label}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-slate-500">
                          {item.overrideTag === 'ALLOW' ? (
                            <span className="font-medium text-[#0F8A5F]">个人特批允许</span>
                          ) : item.overrideTag === 'DENY' ? (
                            <span className="font-medium text-[#DC2626]">个人显式禁止</span>
                          ) : item.fromRoles.length > 0 ? (
                            <span>源自 {item.fromRoles.join('、')}</span>
                          ) : (
                            <span>未授予</span>
                          )}
                        </div>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-medium ${
                          allowed ? 'text-[#DC2626]' : 'text-slate-500'
                        }`}
                      >
                        {allowed && <span className="h-1.5 w-1.5 rounded-full bg-[#DC2626]" />}
                        <span>{allowed ? '允许' : '禁止'}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.div>

          <div className="border-t border-[#EDF2F7] bg-[#FAFBFD]/70 px-4 py-2.5">
            <button
              type="button"
              onClick={() => {
                setMobileSimDrawerOpen(false);
                onOpenOverride(simUser);
              }}
              className="oa-btn-ghost min-h-[36px] w-full text-xs md:h-8 md:min-h-0"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>微调 {simUser.name} 个人敏感权限</span>
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-slate-500">
          暂无在职成员
        </div>
      )}
    </>
  );

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#F7F9FC] md:bg-white [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]"
      onKeyDown={handleKeyDown}
    >
      <FilterToolbar className="flex shrink-0 flex-col gap-2 !px-3 md:flex-row md:items-center md:justify-between xl:!px-4">
        <div className="no-scrollbar order-last flex min-w-0 items-center justify-between gap-1 overflow-x-auto py-0.5 md:order-first md:justify-start md:gap-2">
          <SegmentedTabs
            layoutId="org-role-studio-mode"
            className="!flex-nowrap shrink-0 [&_button]:px-2 [&_svg]:hidden xl:[&_svg]:block"
            value={viewMode}
            onChange={(v) => {
              if (v === 'graph') setOnlyPopulatedRoles(false);
              setViewMode(v as 'matrix' | 'board' | 'graph');
            }}
            options={[
              { value: 'matrix', label: compactTabs ? '矩阵' : '角色矩阵', icon: <Grid3X3 className="h-3.5 w-3.5" /> },
              { value: 'board', label: compactTabs ? '看板' : '分配看板', icon: <Kanban className="h-3.5 w-3.5" /> },
              { value: 'graph', label: compactTabs ? '流向' : '权限流向', icon: <Network className="h-3.5 w-3.5" /> },
            ]}
          />
          <CraftCombobox
            value={scopeFilter}
            searchable={false}
            onChange={(v) => setScopeFilter(v as 'ALL_FILTER' | DataScopeMode)}
            activeAccent={scopeFilter !== 'ALL_FILTER'}
            onClear={() => setScopeFilter('ALL_FILTER')}
            align="right"
            panelWidth={196}
            className={`w-[98px] shrink-0 xl:w-[120px] ${viewMode === 'graph' ? 'max-md:!hidden' : ''}`}
            options={[
              { value: 'ALL_FILTER', label: '全部范围' },
              { value: 'ALL', label: '全公司', dotColor: '#2356D8' },
              { value: 'DEPT_AND_SUB', label: '本部门及下级', dotColor: '#4338CA' },
              { value: 'BUSINESS_RELATED', label: '业务关联', dotColor: '#0E7490' },
              { value: 'SELF_ONLY', label: '仅本人', dotColor: '#475569' },
            ]}
          />
          {viewMode !== 'graph' && (
            <div
              onClick={() => setOnlyPopulatedRoles((v) => !v)}
              className="inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-lg px-1 text-xs font-medium text-slate-600 transition hover:bg-[#F3F6FA]"
            >
              <CraftCheckbox
                size="sm"
                checked={onlyPopulatedRoles}
                ariaLabel="仅看有成员的角色"
                onClick={(e) => {
                  e.stopPropagation();
                  setOnlyPopulatedRoles((v) => !v);
                }}
              />
              {compactTabs ? '有人' : '仅看有人'}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1.5 md:gap-1 xl:gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜角色或成员"
            className={`flex-1 md:flex-none ${viewMode === 'graph' ? 'max-md:hidden' : ''}`}
            widthClass="w-full md:w-32 xl:w-48"
          />
          <button
            type="button"
            onClick={() => setDiffOpen(true)}
            disabled={roles.length < 2}
            title={roles.length < 2 ? '至少需要两个角色' : '对比角色权限'}
            aria-label="对比角色权限"
            aria-haspopup="dialog"
            className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs md:h-8"
          >
            <GitCompare className="h-3.5 w-3.5" />
            <span className="hidden min-[410px]:inline">对比</span>
          </button>
          <button
            type="button"
            onClick={onNavigateAuthCenter}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
            title="前往权限套餐"
            aria-label="前往权限套餐"
          >
            <ExternalLink className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onOpenRoleModal(null)}
            className="oa-btn-brand h-9 shrink-0 px-2.5 text-xs md:h-8 xl:px-3"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建角色</span>
          </button>
        </div>
      </FilterToolbar>

      {/* 成员角色矩阵 */}
      {viewMode === 'matrix' && (
        <motion.div {...viewMotion} className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F7F9FC] md:bg-white">
          {/* 手机端顶部当前角色选择栏 + 卡片/矩阵模式切换 (<768px) */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white px-3 py-2 md:hidden">
            <button
              type="button"
              aria-haspopup="dialog"
              ref={roleTrigger}
              disabled={!mobileFocusedRole}
              onClick={() => setMobileRoleDrawerOpen(true)}
              className="flex min-h-[38px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] px-3 py-1.5 text-left transition active:scale-[0.99]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: mobileFocusedRole
                      ? SCOPE_TIER[mobileFocusedRole.dataScope].color
                      : '#2356D8',
                  }}
                />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-slate-900">
                    {mobileFocusedRole?.name || '选择角色'}
                  </span>
                  {mobileFocusedRole && (
                    <span className="block truncate text-[10.5px] tabular-nums text-slate-500">
                      {DATA_SCOPE_META[mobileFocusedRole.dataScope].label} ·{' '}
                      {mobileFocusedRoleMembers.length} 人
                    </span>
                  )}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[#2356D8]">
                <span>切换</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </span>
            </button>

            <div className="inline-flex shrink-0 rounded-lg bg-[#F3F6FA] p-0.5 text-[11px]">
              <button
                type="button"
                aria-pressed={mobileMatrixMode === 'cards'}
                onClick={() => setMobileMatrixMode('cards')}
                className={`h-8 rounded-md px-2.5 font-medium transition ${
                  mobileMatrixMode === 'cards'
                    ? 'bg-white font-semibold text-[#1D46B8] shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                卡片
              </button>
              <button
                type="button"
                aria-pressed={mobileMatrixMode === 'grid'}
                onClick={() => setMobileMatrixMode('grid')}
                className={`h-8 rounded-md px-2.5 font-medium transition ${
                  mobileMatrixMode === 'grid'
                    ? 'bg-white font-semibold text-[#1D46B8] shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                矩阵
              </button>
            </div>
          </div>

          {/* 手机端单角色商业治理卡片流 (默认) */}
          {mobileMatrixMode === 'cards' && (
            <div className="sidebar-scroll flex-1 space-y-3 overflow-y-auto p-3 pb-5 md:hidden">
              {!mobileFocusedRole ? (
                emptyRoles
              ) : (
                <>
                  {/* 当前聚焦角色概览卡 */}
                  <div className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[14px] font-bold text-slate-900">
                            {mobileFocusedRole.name}
                          </span>
                          <span title={mobileFocusedRole.code} className="max-w-[45%] truncate rounded bg-[#F3F6FA] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-500">
                            {mobileFocusedRole.code}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                          <ScopeTierPopover
                            value={mobileFocusedRole.dataScope}
                            onChange={(code) => void onSelectRoleScope(mobileFocusedRole, code)}
                          />
                          <span className="text-slate-300">·</span>
                          <span className="tabular-nums text-slate-500">
                            授权{' '}
                            <strong className="font-semibold text-slate-800">
                              {grantCache[mobileFocusedRole.id]?.menuIds.length ?? '—'}
                            </strong>{' '}
                            项
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenRoleModal(mobileFocusedRole)}
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs font-medium text-slate-700"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>编辑</span>
                      </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#EDF2F7] pt-3">
                      <button
                        type="button"
                        disabled={Boolean(busyRoleId)}
                        onClick={() => setPickerRole(mobileFocusedRole)}
                        className="oa-btn-brand h-9 flex-1 text-xs"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>分配成员 ({mobileFocusedRoleMembers.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={onNavigateAuthCenter}
                        className="oa-btn-soft h-9 px-3 text-xs"
                      >
                        <Shield className="h-3.5 w-3.5 text-[#2356D8]" />
                        <span>配菜单</span>
                      </button>
                    </div>
                  </div>

                  {/* 角色下成员卡片流 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-1 text-xs">
                      <span className="font-semibold text-slate-700">
                        已分配成员 ({mobileFocusedRoleMembers.length})
                      </span>
                      <button
                        type="button"
                        disabled={roles.length < 2}
                        onClick={() => compareWith(mobileFocusedRole)}
                        className="text-[11.5px] font-medium text-[#2356D8]"
                      >
                        对比权限
                      </button>
                    </div>

                    {mobileFocusedRoleMembers.length === 0 ? (
                      <div className="rounded-xl border border-[#E2E8F0] bg-white py-8 text-center text-xs text-slate-500">
                        该角色暂未分配在职成员
                      </div>
                    ) : (
                      mobileFocusedRoleMembers.map((u) => {
                        const locked =
                          isProtectedAdminUser(u) && isSuperRole(mobileFocusedRole);
                        return (
                          <div
                            key={u.id}
                            className="flex items-center justify-between gap-2.5 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${getAvatarTone(
                                  u.name
                                )}`}
                              >
                                {u.name.slice(0, 1)}
                              </span>
                              <div className="min-w-0 leading-tight">
                                <div className="truncate text-[13px] font-semibold text-slate-900">
                                  {u.name}
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-slate-500">
                                  {u.deptName}
                                  {u.title ? ` · ${u.title}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onOpenOverride(u)}
                                className="inline-flex h-8 items-center rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] px-2.5 text-[11px] font-medium text-slate-700"
                              >
                                权限
                              </button>
                              {locked ? (
                                <span className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2 text-[11px] text-slate-500">
                                  <Lock className="h-3 w-3" />
                                  锁定
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={Boolean(busyRoleId)}
                                  aria-label={`将${u.name}移出${mobileFocusedRole.name}`}
                                  onClick={() =>
                                    void handleToggleMembership(mobileFocusedRole, u)
                                  }
                                  className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 text-[11px] font-medium text-[#DC2626]"
                                >
                                  {busyCellKey === `${mobileFocusedRole.id}:${u.id}` ? '移出中…' : '移出'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* 交叉矩阵主体（桌面/平板始终可见，手机端切至“矩阵”时展示） */}
          <div
            className={`min-h-0 flex-1 flex-col overflow-hidden bg-white ${
              mobileMatrixMode === 'grid' ? 'flex' : 'hidden md:flex'
            }`}
          >
          {loading && roles.length === 0 ? (
            <div className="space-y-3 p-6">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="h-9 w-full animate-pulse rounded-lg bg-[#F3F6FA]"
                />
              ))}
            </div>
          ) : filteredRoles.length === 0 || activeUsers.length === 0 ? (
            <div className="flex-1 overflow-auto">
              {!filteredRoles.length ? emptyRoles : <EmptyState icon={<Users className="h-5 w-5" />} title="暂无在职成员" />}
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              <div ref={matrixScrollRef} className="sidebar-scroll flex-1 overflow-auto">
                <table aria-label="成员角色矩阵" aria-busy={Boolean(busyRoleId)} className="w-full border-separate border-spacing-0 text-left text-xs">
                  <thead className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#FAFBFD]">
                    <tr>
                      <th scope="col" className="sticky left-0 z-30 w-[138px] min-w-[138px] border-r border-[#E2E8F0] bg-[#FAFBFD] py-2.5 pl-3 pr-2 text-[11.5px] font-semibold text-slate-500 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.06)] md:w-[232px] md:min-w-[232px] md:pl-5 md:pr-3">
                        成员 · {filteredUsers.length}
                      </th>
                      {filteredRoles.map((role) => {
                        const sc = SCOPE_TIER[role.dataScope];
                        const count = getRoleActiveMemberIds(role).length;
                        const colHov = hoveredMatrixRoleId === role.id;
                        return (
                          <th
                            key={role.id}
                            scope="col"
                            onMouseEnter={() => setHoveredMatrixRoleId(role.id)}
                            onMouseLeave={() =>
                              setHoveredMatrixRoleId((cur) => (cur === role.id ? null : cur))
                            }
                            className={`group/col min-w-[148px] border-b border-r border-[#E2E8F0] px-2 py-2 text-center align-top transition-colors last:border-r-0 md:min-w-[158px] ${
                              colHov ? 'bg-[#EEF3FF]/70' : ''
                            }`}
                          >
                            <div className="flex items-center justify-center gap-0.5">
                              <span
                                title={role.name}
                                className={`max-w-[88px] truncate text-[12px] font-semibold transition-colors ${
                                  colHov ? 'text-[#1D46B8]' : 'text-slate-900'
                                }`}
                              >
                                {role.name}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenRoleModal(role)}
                                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white hover:text-[#2356D8]"
                                aria-label={`编辑角色 ${role.name}`}
                                title="编辑角色"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setGraphFocus({ type: 'role', id: role.id });
                                  setOnlyPopulatedRoles(false);
                                  setViewMode('graph');
                                }}
                                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white hover:text-[#2356D8]"
                                aria-label={`查看${role.name}的权限流向`}
                                title="查看权限流向"
                              >
                                <Network className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="mt-1 flex items-center justify-center gap-1 text-[10.5px]">
                              <ScopeTierPopover
                                value={role.dataScope}
                                onChange={(code) => void onSelectRoleScope(role, code)}
                                triggerClassName="text-[10.5px]"
                              />
                              <span className="text-slate-300">·</span>
                              <span className="whitespace-nowrap tabular-nums font-medium text-slate-500">
                                {count} 人
                              </span>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {usersByDept.map((group) => (
                      <React.Fragment key={group.deptName}>
                        <tr className="border-y border-[#F1F5F9] bg-[#FAFBFD]/85">
                          <td
                            colSpan={filteredRoles.length + 1}
                            style={{ paddingLeft: `${20 + Math.min(group.depth, 2) * 14}px` }}
                            className="border-y border-[#EDF2F7] bg-[#F3F6FA] py-2 text-[11.5px] font-semibold text-slate-600"
                          >
                            <span className="sticky left-4 inline-block max-w-[60vw] truncate align-middle">{group.deptName} · {group.items.length}</span>
                          </td>
                        </tr>
                        {group.items.map((u) => {
                          const userRoleCount = roles.filter((r) => r.memberIds.includes(u.id)).length;
                          return (
                            <tr
                              key={u.id}
                              className="group/row border-b border-[#F1F5F9] transition-colors hover:bg-[#F5F8FF]/65"
                            >
                              <th scope="row" className="sticky left-0 z-10 border-b border-r font-normal border-[#E2E8F0] bg-white py-2 pl-3 pr-2 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.05)] group-hover/row:bg-[#F8FAFF] md:pl-5 md:pr-3">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold ${getAvatarTone(
                                        u.name
                                      )}`}
                                    >
                                      {u.name.slice(0, 1)}
                                    </span>
                                    <div className="min-w-0 leading-tight">
                                      <div className="truncate text-[12px] font-semibold text-slate-900">
                                        {u.name}
                                      </div>
                                      <div className="truncate text-[10.5px] text-slate-500">
                                        {u.title || u.username}
                                      </div>
                                    </div>
                                  </div>
                                  <span className="shrink-0 tabular-nums text-[10.5px] font-medium text-slate-500">
                                    {userRoleCount}
                                  </span>
                                </div>
                              </th>

                              {filteredRoles.map((role) => {
                                const has = role.memberIds.includes(u.id);
                                const locked = has && isProtectedAdminUser(u) && isSuperRole(role);
                                const cellKey = `${role.id}:${u.id}`;
                                const busy = busyCellKey === cellKey;
                                const colHov = hoveredMatrixRoleId === role.id;
                                return (
                                  <td
                                    key={role.id}
                                    onMouseEnter={() => setHoveredMatrixRoleId(role.id)}
                                    onMouseLeave={() =>
                                      setHoveredMatrixRoleId((cur) =>
                                        cur === role.id ? null : cur
                                      )
                                    }
                                    className={`border-b border-r border-[#EDF2F7] px-2 py-1.5 text-center transition-colors last:border-r-0 ${
                                      colHov ? 'bg-[#F5F8FF]/75' : ''
                                    }`}
                                  >
                                    <Tooltip
                                      title={
                                        locked
                                          ? '该账号受保护，无法移出此角色'
                                          : has
                                          ? `取消 ${u.name} 的「${role.name}」`
                                          : `授予 ${u.name}「${role.name}」`
                                      }
                                      mouseEnterDelay={0.45}
                                    >
                                      <button
                                        type="button"
                                        disabled={busy || locked}
                                        aria-pressed={has}
                                        aria-busy={busy}
                                        onClick={() => void handleToggleMembership(role, u)}
                                        className={`group/cell mx-auto flex h-9 w-9 items-center justify-center rounded-lg transition-all duration-150 md:h-7 md:w-7 ${
                                          has
                                            ? 'bg-[#2356D8] text-white shadow-[0_2px_8px_rgba(35,86,216,0.22)] hover:bg-[#1B44B0]'
                                            : 'text-transparent hover:bg-[#EEF3FF] hover:text-[#2356D8]'
                                        } ${busy ? '!bg-[#EEF3FF] !shadow-none' : ''}`}
                                        aria-label={`${u.name}-${role.name}`}
                                      >
                                        {busy ? (
                                          <LoaderCircle className="h-4 w-4 text-[#2356D8] motion-safe:animate-spin" />
                                        ) : has ? (
                                          locked ? (
                                            <Lock className="h-3.5 w-3.5" />
                                          ) : (
                                            <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                                          )
                                        ) : (
                                          <>
                                            <span className="h-1.5 w-1.5 rounded-full bg-[#CBD5E1] transition group-hover/row:bg-slate-400 group-hover/cell:hidden group-focus-visible/cell:hidden" />
                                            <Plus className="hidden h-3.5 w-3.5 text-[#2356D8] group-hover/cell:block group-focus-visible/cell:block" />
                                          </>
                                        )}
                                      </button>
                                    </Tooltip>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2 text-xs text-slate-500 tabular-nums md:px-5">
            <span>
              <strong className="font-semibold text-slate-900">{filteredRoles.length}</strong> 角色 ·{' '}
              <strong className="font-semibold text-slate-900">{filteredUsers.length}</strong> 成员
            </span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  matrixScrollRef.current?.scrollBy({ left: -360, behavior: reduceMotion ? 'auto' : 'smooth' })
                }
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-[#2356D8] md:h-6 md:w-6"
                title="向左查看角色列"
                aria-label="向左查看角色列"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  matrixScrollRef.current?.scrollBy({ left: 360, behavior: reduceMotion ? 'auto' : 'smooth' })
                }
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-[#2356D8] md:h-6 md:w-6"
                title="向右查看角色列"
                aria-label="向右查看角色列"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          </div>
        </motion.div>
      )}

      {/* 角色分配看板 */}
      {viewMode === 'board' && (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragCancel={() => setDraggingUser(null)}
          onDragEnd={(e) => void handleDragEnd(e)}
        >
          <motion.div {...viewMotion} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#F7F9FC]">
            {/* 极简全出血拖拽停靠带（严格 min-w-0 防窄屏顶出 + 悬停才显抓手） */}
            <div className="min-w-0 shrink-0 space-y-2 border-b border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2.5 md:px-5">
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <span className="shrink-0 font-semibold text-slate-600">
                  <span className="md:hidden">成员</span>
                  <span className="hidden md:inline">拖拽分配</span>
                </span>
                {focusedDockUserId && (() => {
                  const focusedUser = activeUsers.find((u) => u.id === focusedDockUserId);
                  if (!focusedUser) return null;
                  const heldCnt = roles.filter((r) => r.memberIds.includes(focusedUser.id)).length;
                  return (
                    <span className="inline-flex max-w-[38%] shrink-0 items-center gap-1.5 rounded-full bg-[#EEF3FF] py-0.5 pl-2 pr-1.5 text-[11px] font-medium text-[#1D46B8]">
                      <span className="truncate">
                        {focusedUser.name} · {heldCnt} 个角色
                      </span>
                      <button
                        type="button"
                        onClick={() => setFocusedDockUserId(null)}
                        className="flex h-4 w-4 items-center justify-center rounded-full text-[#1D46B8]/70 transition hover:bg-white hover:text-[#1D46B8]"
                        aria-label="取消高亮"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })()}
                <span className="h-3 w-px shrink-0 bg-[#E2E8F0]" />
                <div
                  ref={deptStripRef}
                  style={{
                    maskImage:
                      'linear-gradient(to right, black 0%, black calc(100% - 36px), transparent 100%)',
                    WebkitMaskImage:
                      'linear-gradient(to right, black 0%, black calc(100% - 36px), transparent 100%)',
                  }}
                  className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto pr-9"
                >
                  <button
                    type="button"
                    onClick={() => setDockDeptFilter('ALL')}
                    className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      dockDeptFilter === 'ALL'
                        ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                        : 'text-slate-500 hover:bg-slate-200/50 hover:text-slate-800'
                    }`}
                  >
                    全部 {filteredUsers.length}
                  </button>
                  {dockDepts.map(([deptName, cnt]) => (
                    <button
                      key={deptName}
                      type="button"
                      onClick={() => setDockDeptFilter(deptName)}
                      className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                        dockDeptFilter === deptName
                          ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                          : 'text-slate-500 hover:bg-slate-200/50 hover:text-slate-800'
                      }`}
                    >
                      {deptName} {cnt}
                    </button>
                  ))}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      deptStripRef.current?.scrollBy({ left: -200, behavior: reduceMotion ? 'auto' : 'smooth' })
                    }
                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                    aria-label="向左浏览部门"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      deptStripRef.current?.scrollBy({ left: 200, behavior: reduceMotion ? 'auto' : 'smooth' })
                    }
                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                    aria-label="向右浏览部门"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex min-w-0 items-center gap-1.5">
                <div
                  ref={dockScrollRef}
                  style={{
                    maskImage:
                      'linear-gradient(to right, black 0%, black calc(100% - 32px), transparent 100%)',
                    WebkitMaskImage:
                      'linear-gradient(to right, black 0%, black calc(100% - 32px), transparent 100%)',
                  }}
                  className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5 pr-8"
                >
                  {dockUsers.length === 0 && (
                    <span className="py-1.5 text-xs text-slate-500">暂无匹配成员</span>
                  )}
                  {dockUsers.map((u) => (
                    <DraggableEmployeePill
                      key={u.id}
                      user={u}
                      roleCount={roles.filter((r) => r.memberIds.includes(u.id)).length}
                      focused={focusedDockUserId === u.id}
                      onToggleFocus={() =>
                        setFocusedDockUserId((cur) => (cur === u.id ? null : u.id))
                      }
                    />
                  ))}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      dockScrollRef.current?.scrollBy({ left: -240, behavior: reduceMotion ? 'auto' : 'smooth' })
                    }
                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                    aria-label="向左浏览成员"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      dockScrollRef.current?.scrollBy({ left: 240, behavior: reduceMotion ? 'auto' : 'smooth' })
                    }
                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                    aria-label="向右浏览成员"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* 角色泳道卡片网格（单层白卡、宽松呼吸感） */}
            <div className="sidebar-scroll min-w-0 flex-1 overflow-y-auto p-3 md:p-5">
              {!filteredRoles.length && emptyRoles}
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                {filteredRoles.map((role) => {
                  const memberIds = getRoleActiveMemberIds(role);
                  const members = activeUsers.filter((u) => memberIds.includes(u.id));
                  const sens = getRoleSensitivePerms(role, grantCache[role.id]);
                  const dragState: 'none' | 'already' | 'eligible' = draggingUser
                    ? role.memberIds.includes(draggingUser.id)
                      ? 'already'
                      : 'eligible'
                    : 'none';
                  const xrayState: 'none' | 'matched' | 'dimmed' = focusedDockUserId
                    ? role.memberIds.includes(focusedDockUserId)
                      ? 'matched'
                      : 'dimmed'
                    : 'none';
                  return (
                    <DroppableRoleCard
                      key={role.id}
                      role={role}
                      members={members}
                      grant={grantCache[role.id]}
                      maxGrantCount={maxGrantCount}
                      sensitivePerms={sens}
                      busy={busyRoleId === role.id}
                      dragState={dragState}
                      xrayState={xrayState}
                      isProtectedAdminUser={isProtectedAdminUser}
                      onEditRole={() => onOpenRoleModal(role)}
                      onChangeScope={(sc) => void onSelectRoleScope(role, sc)}
                      onOpenPicker={() => setPickerRole(role)}
                      onRemoveMember={(u) => void handleToggleMembership(role, u)}
                      onCompareWith={() => compareWith(role)}
                      onNavigateAuth={onNavigateAuthCenter}
                    />
                  );
                })}
              </div>
            </div>
          </motion.div>

          <DragOverlay>
            {draggingUser ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-[#2356D8] bg-white py-1.5 pl-2 pr-3 text-xs font-semibold text-[#1D46B8] shadow-[0_14px_30px_rgba(35,86,216,0.22)]">
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10.5px] font-semibold ${getAvatarTone(
                    draggingUser.name
                  )}`}
                >
                  {draggingUser.name.slice(0, 1)}
                </span>
                <span>{draggingUser.name}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {/* ===================== 视图 3：三层权限流向图谱 + 去套盒有效权限预览 (R3) ===================== */}
      {viewMode === 'graph' && (
        <motion.div {...viewMotion} className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* 手机端 (<768px)：原生三段纵向权限血缘流（彻底告别 3 列 SVG 截断） */}
          <div className="sidebar-scroll flex-1 space-y-3 overflow-y-auto bg-[#F7F9FC] p-3 pb-6 md:hidden">
            {/* 成员选择器 */}
            <div className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                  <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>查看成员权限</span>
                </span>
                {simAggregation && (
                  <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                    {simAggregation.heldRoles.length} 角色
                  </span>
                )}
              </div>
              <CraftCombobox
                value={simUser?.id || ''}
                onChange={(val) => {
                  setSimUserId(val);
                  setGraphFocus({ type: 'user', id: val });
                }}
                variant="soft"
                panelWidth={320}
                searchPlaceholder="搜索成员姓名、部门..."
                className="w-full"
                options={activeUsers.map((u) => {
                  const rc = roles.filter((r) => r.memberIds.includes(u.id)).length;
                  return {
                    value: u.id,
                    label: u.name,
                    subLabel: `${u.deptName}${u.title ? ` · ${u.title}` : ''}`,
                    badge: `${rc} 角色`,
                    searchText: `${u.name} ${u.username} ${u.deptName}`,
                  };
                })}
              />

              {simUser && simAggregation && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${getAvatarTone(
                        simUser.name
                      )}`}
                    >
                      {simUser.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0 leading-tight">
                      <div className="truncate font-semibold text-slate-900">{simUser.name}</div>
                      <div className="truncate text-[10.5px] text-slate-500">
                        {simUser.deptName}
                        {simUser.title ? ` · ${simUser.title}` : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      backgroundColor: SCOPE_TIER[simAggregation.maxScope].bg,
                      color: SCOPE_TIER[simAggregation.maxScope].color,
                    }}
                    className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  >
                    {DATA_SCOPE_META[simAggregation.maxScope].label}
                  </span>
                </div>
              )}
            </div>

            {simUser && simAggregation && (
              <>
                <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <span className="h-4 w-px bg-[#CBD5E1]" />
                  <span>关联角色 ({simAggregation.heldRoles.length})</span>
                </div>

                {/* 第 2 层：所持角色卡片 */}
                <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#DCE4F0] bg-white">
                  {simAggregation.heldRoles.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500">暂未分配组织角色</div>
                  ) : (
                    simAggregation.heldRoles.map((role) => {
                      const sc = SCOPE_TIER[role.dataScope];
                      const sensCnt = getRoleSensitivePerms(role, grantCache[role.id]).length;
                      return (
                        <div
                          key={role.id}
                          className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: sc.color }}
                            />
                            <span className="truncate font-semibold text-slate-900">
                              {role.name}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span
                              style={{ color: sc.color }}
                              className="text-[11px] font-medium"
                            >
                              {DATA_SCOPE_META[role.dataScope].label}
                            </span>
                            {sensCnt > 0 && (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#BE123C]">
                                {sensCnt} 敏感
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <span className="h-4 w-px bg-[#CBD5E1]" />
                  <span>业务范围与敏感权限</span>
                </div>

                {/* 第 3 层：业务域 + 敏感权限 */}
                <div className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="mb-2 text-[11px] font-semibold text-slate-500">可访问的业务</div>
                  <div className="grid grid-cols-2 gap-2">
                    {DOMAIN_BUCKETS.filter((d) => d.id !== 'dom-sensitive').map((dom) => {
                      const hit = simAggregation.reachedDomains.has(dom.id);
                      return (
                        <div
                          key={dom.id}
                          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-2 ${
                            hit
                              ? 'bg-[#F8FAFC] font-medium text-slate-800'
                              : 'bg-[#FAFBFD] text-slate-500'
                          }`}
                        >
                          {hit ? (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: dom.color }}
                            />
                          ) : (
                            <Lock className="h-3 w-3 shrink-0 text-slate-300" />
                          )}
                          <span className="truncate">{dom.title}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3.5 border-t border-[#EDF2F7] pt-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-500">敏感操作权限</span>
                      <span className="tabular-nums text-[11px] text-slate-500">
                        {simAggregation.sensitiveTrace.filter((s) => s.effective === 'ALLOW').length}{' '}
                        / {SENSITIVE_PERMS.length} 允许
                      </span>
                    </div>
                    <div className="divide-y divide-[#F1F5F9]">
                      {simAggregation.sensitiveTrace.map((item) => {
                        const allowed = item.effective === 'ALLOW';
                        return (
                          <div
                            key={item.code}
                            className="flex items-center justify-between gap-2 py-2"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium text-slate-800">
                                {item.label}
                              </div>
                              <div className="mt-0.5 truncate text-[10.5px] text-slate-500">
                                {item.overrideTag === 'ALLOW'
                                  ? '个人特批允许'
                                  : item.overrideTag === 'DENY'
                                  ? '个人显式禁止'
                                  : item.fromRoles.length > 0
                                  ? `源自 ${item.fromRoles.join('、')}`
                                  : '未授予'}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 text-[11px] font-semibold ${
                                allowed ? 'text-[#DC2626]' : 'text-slate-500'
                              }`}
                            >
                              {allowed ? '允许' : '禁止'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenOverride(simUser)}
                    className="oa-btn-ghost mt-3 h-9 w-full text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                    <span>微调 {simUser.name} 个人敏感权限</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* 平板竖屏 (768px-1023px) 有效权限预览触发条 */}
          <div className="hidden shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white px-4 py-2 md:flex lg:hidden">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
              <span className="truncate font-semibold text-slate-900">
                {simUser?.name || '选择成员'}
              </span>
              {simAggregation && (
                <span
                  style={{ color: SCOPE_TIER[simAggregation.maxScope].color }}
                  className="shrink-0 rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] font-semibold"
                >
                  {DATA_SCOPE_META[simAggregation.maxScope].label}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMobileSimDrawerOpen(true)}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8]"
            >
              <span>有效权限详情</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 平板与桌面端 (>=768px)：全出血三列 SVG 贝塞尔流向画布 */}
          <div className="relative hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#FAFBFD] md:flex">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-white/85 px-3.5 py-2 text-xs backdrop-blur-sm md:px-5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] tabular-nums text-slate-500">
                  成员 ({graphUsers.length}/{activeUsers.length}) · 角色 ({graphRoles.length}/{roles.length})
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={graphShowAll}
                  onClick={() => setGraphShowAll((v) => !v)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                    graphShowAll
                      ? 'bg-[#EEF3FF] text-[#1D46B8]'
                      : 'text-slate-500 hover:bg-[#F3F6FA] hover:text-slate-900'
                  }`}
                >
                  {graphShowAll ? '收起' : '展开更多'}
                </button>
                {graphFocus && (
                  <button
                    type="button"
                    onClick={() => setGraphFocus(null)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>取消聚焦</span>
                  </button>
                )}
              </div>
            </div>

            <div
              ref={graphContainerRef}
              style={{
                backgroundImage: 'radial-gradient(#DCE3EE 1px, transparent 1px)',
                backgroundSize: '22px 22px',
              }}
              className="sidebar-scroll relative flex-1 overflow-auto p-3 md:p-4"
            >
              {!filteredRoles.length && emptyRoles}
              <div
                style={{
                  width: `${graphLayout.width}px`,
                  height: `${graphLayout.height}px`,
                }}
                className={filteredRoles.length ? 'relative mx-auto' : 'hidden'}
              >
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  shapeRendering="geometricPrecision"
                  viewBox={`0 0 ${graphLayout.width} ${graphLayout.height}`}
                >
                  {bgWires}
                  {fgWires}
                </svg>

                {/* Col 1: Members（提升非焦点节点可读对比度，柔化选中态光晕） */}
                {graphUsers.map((u, i) => {
                  const top = graphLayout.uStartY + i * (graphLayout.uH + graphLayout.uGap);
                  const lit = litUsers.has(u.id);
                  const selected = graphFocus?.type === 'user' && graphFocus.id === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setSimUserId(u.id);
                        setGraphFocus({ type: 'user', id: u.id });
                      }}
                      onMouseEnter={() => setHoveredGraphNode({ type: 'user', id: u.id })}
                      onMouseLeave={() =>
                        setHoveredGraphNode((cur) =>
                          cur?.type === 'user' && cur.id === u.id ? null : cur
                        )
                      }
                      style={{
                        left: graphLayout.uX,
                        top,
                        width: graphLayout.uW,
                        height: graphLayout.uH,
                      }}
                      className={`absolute flex items-center gap-2 rounded-xl border bg-white px-2.5 text-left transition ${
                        selected
                          ? 'border-[#2356D8] shadow-[0_6px_18px_rgba(35,86,216,0.14)] ring-1 ring-[#2356D8]'
                          : lit
                          ? 'border-[#93B4FD] shadow-[0_2px_8px_rgba(35,86,216,0.08)]'
                          : 'border-[#E2E8F0] opacity-85 hover:border-[#CBD5E1] hover:opacity-100'
                      }`}
                    >
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold ${getAvatarTone(
                          u.name
                        )}`}
                      >
                        {u.name.slice(0, 1)}
                      </span>
                      <div className="min-w-0 leading-tight" title={`${u.name} · ${u.deptName}`}>
                        <div className="truncate text-xs font-semibold text-slate-900">
                          {u.name}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-slate-500">
                          {u.deptName}
                        </div>
                      </div>
                    </button>
                  );
                })}

                {/* Col 2: Roles */}
                {graphRoles.map((role, i) => {
                  const top = graphLayout.rStartY + i * (graphLayout.rH + graphLayout.rGap);
                  const lit = litRoles.has(role.id);
                  const selected = graphFocus?.type === 'role' && graphFocus.id === role.id;
                  const sc = SCOPE_TIER[role.dataScope];
                  const mCount = getRoleActiveMemberIds(role).length;
                  const sCount = getRoleSensitivePerms(role, grantCache[role.id]).length;
                  return (
                    <div
                      key={role.id}
                      onClick={() => setGraphFocus({ type: 'role', id: role.id })}
                      onMouseEnter={() => setHoveredGraphNode({ type: 'role', id: role.id })}
                      onMouseLeave={() =>
                        setHoveredGraphNode((cur) =>
                          cur?.type === 'role' && cur.id === role.id ? null : cur
                        )
                      }
                      style={{
                        left: graphLayout.rX,
                        top,
                        width: graphLayout.rW,
                        height: graphLayout.rH,
                        borderColor: selected || lit ? sc.color : '#E2E8F0',
                      }}
                      className={`group/gn absolute flex cursor-pointer flex-col justify-between rounded-xl border bg-white px-2.5 py-1.5 transition ${
                        selected
                          ? 'shadow-[0_6px_18px_rgba(35,86,216,0.14)] ring-1 ring-[#2356D8]/70'
                          : lit
                          ? 'shadow-[0_2px_8px_rgba(15,23,42,0.06)]'
                          : 'opacity-85 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {role.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPickerRole(role);
                            }}
                            className="hidden h-4 w-4 items-center justify-center rounded bg-[#EEF3FF] text-[#2356D8] group-hover/gn:flex"
                            title="分配成员"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <span className="tabular-nums text-[10.5px] font-medium text-slate-500">
                            {mCount}人
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span style={{ color: sc.color }} className="font-medium">
                          {DATA_SCOPE_META[role.dataScope].label}
                        </span>
                        {sCount > 0 && (
                          <span className="tabular-nums text-[10px] font-medium text-[#BE123C]">
                            {sCount} 敏感
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Col 3: Business & Sensitive Domains */}
                {DOMAIN_BUCKETS.map((dom, i) => {
                  const top = graphLayout.dStartY + i * (graphLayout.dH + graphLayout.dGap);
                  const lit = litDomains.has(dom.id);
                  const selected = graphFocus?.type === 'domain' && graphFocus.id === dom.id;
                  return (
                    <button
                      key={dom.id}
                      type="button"
                      onClick={() => setGraphFocus({ type: 'domain', id: dom.id })}
                      onMouseEnter={() => setHoveredGraphNode({ type: 'domain', id: dom.id })}
                      onMouseLeave={() =>
                        setHoveredGraphNode((cur) =>
                          cur?.type === 'domain' && cur.id === dom.id ? null : cur
                        )
                      }
                      style={{
                        left: graphLayout.dX,
                        top,
                        width: graphLayout.dW,
                        height: graphLayout.dH,
                        borderColor: selected || lit ? dom.color : '#E2E8F0',
                      }}
                      className={`absolute flex flex-col justify-between rounded-xl border bg-white px-3 py-2 text-left transition ${
                        selected
                          ? 'shadow-[0_6px_18px_rgba(15,23,42,0.1)] ring-1 ring-slate-300'
                          : lit
                          ? 'shadow-[0_2px_8px_rgba(15,23,42,0.05)]'
                          : 'opacity-85 hover:opacity-100'
                      }`}
                    >
                      <div
                        style={{ color: dom.color }}
                        className="flex min-w-0 items-center gap-1.5 text-xs font-semibold"
                        title={dom.title}
                      >
                        <span
                          style={{ backgroundColor: dom.color }}
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                        />
                        <span className="truncate whitespace-nowrap">{dom.title}</span>
                      </div>
                      <div className="truncate text-[10.5px] text-slate-500" title={dom.sub}>
                        {dom.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 右侧：去套盒全出血有效权限预览面板（桌面/平板横屏常驻，窄屏转抽屉） */}
          <aside className="hidden w-[276px] shrink-0 flex-col overflow-hidden border-l border-[#E2E8F0] bg-white lg:flex xl:w-[312px]">
            {renderEffectivePermissionBody()}
          </aside>
        </motion.div>
      )}

      {/* 角色权限对比 */}
      <AnimatePresence>
        {diffOpen && diffLeftRole && diffRightRole && diffSummary && (
          <>
            <motion.div
              key="role-diff-scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setDiffOpen(false)}
              className="fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-[1.5px] md:absolute md:z-20 md:rounded-xl md:bg-slate-900/[0.12] md:backdrop-blur-[1px]"
            />
            <motion.aside
              key="role-diff-drawer"
              ref={diffRef}
              tabIndex={-1}
              role="dialog"
              aria-label="角色权限对比"
              initial={{ opacity: 0, x: reduceMotion ? 0 : 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: reduceMotion ? 0 : 28 }}
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 38 }}
              className="fixed inset-0 z-50 flex w-full flex-col overflow-hidden bg-white outline-none shadow-[0_22px_54px_rgba(15,23,42,0.2)] md:absolute md:inset-auto md:bottom-4 md:right-4 md:top-4 md:z-30 md:w-[460px] md:max-w-[calc(100%-2rem)] md:rounded-2xl md:border md:border-[#CBD5E1]"
            >
              <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <GitCompare className="h-4 w-4 text-[#2356D8]" />
                  <span className="text-[13.5px] font-semibold text-slate-900">角色权限对比</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                      diffSummary.diffCount > 0
                        ? 'bg-amber-50 text-[#B45309]'
                        : 'bg-emerald-50 text-[#0F8A5F]'
                    }`}
                  >
                    {diffSummary.diffCount > 0 ? `${diffSummary.diffCount} 项敏感差异` : '敏感权限一致'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDiffOpen(false)}
                  aria-label="关闭角色权限对比"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-[#EDF2F7] hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* 角色 A（钴蓝）vs 角色 B（深靛）— 富状态可搜索下拉 */}
              <div className="flex items-center gap-2 border-b border-[#EDF2F7] px-4 py-3">
                <CraftCombobox
                  value={diffLeftRole.id}
                  onChange={(id) => {
                    if (id === diffRightRole.id) setDiffRightId(diffLeftRole.id);
                    setDiffLeftId(id);
                  }}
                  variant="soft"
                  panelWidth={228}
                  searchPlaceholder="搜索左侧对比角色..."
                  className="min-w-0 flex-1"
                  options={sortedRoles.map((r) => ({
                    value: r.id,
                    label: r.name,
                    badge: `${getRoleActiveMemberIds(r).length} 人`,
                    dotColor: SCOPE_TIER[r.dataScope].color,
                    searchText: `${r.name} ${r.code}`,
                  }))}
                />
                <button
                  type="button"
                  onClick={() => {
                    const l = diffLeftRole.id;
                    setDiffLeftId(diffRightRole.id);
                    setDiffRightId(l);
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DCE3EE] bg-white text-slate-500 transition hover:border-[#2356D8] hover:text-[#2356D8] active:scale-95"
                  title="交换对比角色"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>
                <CraftCombobox
                  value={diffRightRole.id}
                  onChange={(id) => {
                    if (id === diffLeftRole.id) setDiffLeftId(diffRightRole.id);
                    setDiffRightId(id);
                  }}
                  variant="soft"
                  align="right"
                  panelWidth={228}
                  searchPlaceholder="搜索右侧对比角色..."
                  className="min-w-0 flex-1"
                  options={sortedRoles.map((r) => ({
                    value: r.id,
                    label: r.name,
                    badge: `${getRoleActiveMemberIds(r).length} 人`,
                    dotColor: SCOPE_TIER[r.dataScope].color,
                    searchText: `${r.name} ${r.code}`,
                  }))}
                />
              </div>

              <div className="sidebar-scroll flex-1 divide-y divide-[#EDF2F7] overflow-y-auto px-4 text-xs">
                {/* 数据范围与授权规模双栏卡（顶色条区分 A/B） */}
                <div className="grid grid-cols-2 gap-3 py-3.5">
                  {[diffLeftRole, diffRightRole].map((r, idx) => {
                    const sc = SCOPE_TIER[r.dataScope];
                    const gCount =
                      idx === 0 ? diffSummary.leftGrantCount : diffSummary.rightGrantCount;
                    return (
                      <div
                        key={`${r.id}-${idx}`}
                        className="relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3"
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute left-0 right-0 top-0 h-[2.5px] ${
                            idx === 0 ? 'bg-[#2356D8]' : 'bg-[#4338CA]'
                          }`}
                        />
                        <div className="break-all font-semibold text-slate-900">{r.name}</div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                          <span
                            style={{ backgroundColor: sc.bg, color: sc.color }}
                            className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                          >
                            {DATA_SCOPE_META[r.dataScope].label}
                          </span>
                          <span className="tabular-nums text-[11px] text-slate-500">
                            {getRoleActiveMemberIds(r).length} 人
                          </span>
                        </div>
                        <div className="mt-2 text-[11px] tabular-nums text-slate-500">
                          菜单/操作授权：<strong className="text-slate-900">{gCount}</strong> 项
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 敏感权限逐项细分割线 Diff */}
                <div className="py-3.5">
                  <div className="mb-2 font-semibold text-slate-700">敏感权限对比</div>
                  <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0]">
                    {SENSITIVE_PERMS.map((sp) => {
                      const lHas = diffSummary.leftSens.has(sp.code);
                      const rHas = diffSummary.rightSens.has(sp.code);
                      const divergent = lHas !== rHas;
                      return (
                        <div
                          key={sp.code}
                          className={`relative flex items-center justify-between py-2 pl-3 pr-3 ${
                            divergent ? 'bg-amber-50/55' : 'bg-white'
                          }`}
                        >
                          {divergent && (
                            <span
                              aria-hidden="true"
                              className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r-full bg-[#D97706]"
                            />
                          )}
                          <span className="font-medium text-slate-800">{sp.label}</span>
                          <div className="flex items-center gap-3">
                            <span
                              className={`w-11 rounded-full py-0.5 text-center text-[10.5px] font-semibold ${
                                lHas
                                  ? 'bg-emerald-50 text-[#0F8A5F]'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {lHas ? '允许' : '禁止'}
                            </span>
                            <span className="text-slate-300">/</span>
                            <span
                              className={`w-11 rounded-full py-0.5 text-center text-[10.5px] font-semibold ${
                                rHas
                                  ? 'bg-emerald-50 text-[#0F8A5F]'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {rHas ? '允许' : '禁止'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 成员集合对比（悬停显示同步箭头，无静态说明废话） */}
                <div className="py-3.5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <Users className="h-3.5 w-3.5 text-[#2356D8]" />
                      <span>成员差异</span>
                    </span>
                    <span className="tabular-nums text-[11px] text-slate-500">
                      共同 {diffSummary.common.length} 人
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-slate-500">
                        仅 {diffLeftRole.name} ({diffSummary.onlyLeft.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {diffSummary.onlyLeft.length === 0 ? (
                          <span className="text-[11px] text-slate-500">无独有成员</span>
                        ) : (
                          diffSummary.onlyLeft.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              aria-label={`将${u.name}加入${diffRightRole.name}`}
                              disabled={Boolean(busyRoleId)}
                              onClick={() => void handleToggleMembership(diffRightRole, u)}
                              title={`同步加入「${diffRightRole.name}」`}
                              className="group/sync inline-flex max-w-full items-center gap-1 rounded-full border border-[#D8E0EB] bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:border-[#2356D8] hover:text-[#2356D8]"
                            >
                              <span className="truncate">{u.name}</span>
                              <ArrowRight className="h-2.5 w-2.5 opacity-45 group-hover/sync:opacity-100" />
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-slate-500">
                        仅 {diffRightRole.name} ({diffSummary.onlyRight.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {diffSummary.onlyRight.length === 0 ? (
                          <span className="text-[11px] text-slate-500">无独有成员</span>
                        ) : (
                          diffSummary.onlyRight.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              aria-label={`将${u.name}加入${diffLeftRole.name}`}
                              disabled={Boolean(busyRoleId)}
                              onClick={() => void handleToggleMembership(diffLeftRole, u)}
                              title={`同步加入「${diffLeftRole.name}」`}
                              className="group/sync inline-flex max-w-full items-center gap-1 rounded-full border border-[#D8E0EB] bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:border-[#2356D8] hover:text-[#2356D8]"
                            >
                              <span className="truncate">{u.name}</span>
                              <ArrowRight className="h-2.5 w-2.5 rotate-180 opacity-45 group-hover/sync:opacity-100" />
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5 text-xs">
                <button
                  type="button"
                  onClick={onNavigateAuthCenter}
                  className="oa-btn-subtle h-7 px-3 text-xs"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>前往权限套餐</span>
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* 手机端滑出角色选择抽屉 */}
      <Drawer
        open={mobileRoleDrawerOpen}
        onClose={() => {
          setMobileRoleDrawerOpen(false);
          roleTrigger.current?.focus({ preventScroll: true });
        }}
        title="选择组织角色"
        subtitle={`共 ${filteredRoles.length} 个角色`}
        widthClass="max-w-sm"
        allowFullscreen={false}
        bodyClassName="!p-3"
      >
        <div className="space-y-1.5">
          {filteredRoles.map((role) => {
            const active = mobileFocusedRole?.id === role.id;
            const sc = SCOPE_TIER[role.dataScope];
            const cnt = getRoleActiveMemberIds(role).length;
            return (
              <button
                key={role.id}
                type="button"
                autoFocus={active}
                aria-pressed={active}
                onClick={() => {
                  setMobileSelectedRoleId(role.id);
                  setMobileRoleDrawerOpen(false);
                  roleTrigger.current?.focus({ preventScroll: true });
                }}
                className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
                  active
                    ? 'border-[#2356D8] bg-[#EEF3FF]/75 text-[#1D46B8]'
                    : 'border-[#E2E8F0] bg-white text-slate-800 hover:border-[#C7D8FE]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: sc.color }}
                    />
                    <span className="truncate text-[13px] font-semibold">{role.name}</span>
                  </div>
                  <div className="mt-0.5 pl-4 text-[11px] text-slate-500">
                    {DATA_SCOPE_META[role.dataScope].label}
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600 ring-1 ring-inset ring-[#E2E8F0]">
                  {cnt} 人
                </span>
              </button>
            );
          })}
        </div>
      </Drawer>

      {/* 手机与平板竖屏有效权限预览抽屉 */}
      <Drawer
        open={mobileSimDrawerOpen}
        onClose={() => setMobileSimDrawerOpen(false)}
        title="有效权限预览"
        subtitle={simUser ? `${simUser.name} · ${simUser.deptName}` : undefined}
        widthClass="max-w-sm"
        allowFullscreen={false}
        bodyClassName="!flex !flex-col !p-0"
      >
        {renderEffectivePermissionBody()}
      </Drawer>

      {/* 飞书式三段批量选人弹窗 */}
      <EnterprisePeoplePickerModal
        open={Boolean(pickerRole)}
        onClose={() => setPickerRole(null)}
        title={pickerRole ? `为「${pickerRole.name}」分配成员` : '分配角色成员'}
        users={allUsers}
        depts={depts}
        initialSelectedIds={pickerIds}
        confirmLabel="保存角色成员"
        onConfirm={async (nextIds) => {
          if (!pickerRole) return;
          const protectedInRole = activeUsers.filter(
            (u) =>
              isProtectedAdminUser(u) &&
              isSuperRole(pickerRole) &&
              pickerRole.memberIds.includes(u.id) &&
              !nextIds.includes(u.id)
          );
          if (protectedInRole.length > 0) {
            onNotify('已保留受保护的账号', 'warning');
            const safeIds = Array.from(
              new Set([...nextIds, ...protectedInRole.map((u) => u.id)])
            );
            await onAssignRoleMembers(pickerRole, safeIds);
            return;
          }
          await onAssignRoleMembers(pickerRole, nextIds);
        }}
      />
    </div>
  );
};
