import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Dropdown, Select, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import {
  ArrowLeftRight,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  KeyRound,
  Mail,
  MoreHorizontal,
  Pencil,
  Phone,
  LoaderCircle,
  Power,
  RotateCcw,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CraftCheckbox,
  CraftCombobox,
  RoleMultiPicker,
  SpringSwitch,
} from '@/components/admin/AdminCraftKit';
import {
  MobilePaginationBar,
  RailCollapseButton,
} from '@/components/admin/AdminMobilePrimitives';
import { Drawer } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { copyTextToClipboard } from '@/utils/clipboard';
import { useMediaQuery } from '@/hooks/useViewport';
import styles from './OrgMembersWorkspace.module.css';
import {
  DeptTreePanel,
  DeptTreeSelect,
  HighlightMatchText,
} from '@/components/ui/OrgEnterprisePickers';
import {
  AvatarChip,
  EmptyState,
  FilterToolbar,
  SearchPillInput,
  SegmentedTabs,
  getAvatarTone,
} from '@/components/ui/StripeKit';
import {
  DATA_SCOPE_META,
  flattenDeptTree,
  getDeptPathNames,
  listUserPostings,
  type OrgDeptNode,
  type OrgRoleItem,
  type OrgUserItem,
  type OrgUserStatus,
} from '@/services/api/org.api';
import type { OrgMode, UserOrgPosting } from '@/types/oa';

export interface OrgMembersWorkspaceProps {
  orgMode?: OrgMode;
  distributorLabel?: string;
  resellerLabel?: string;
  onChangeOrgMode?: (mode: OrgMode) => void;
  onOpenSharingPolicy?: () => void;
  depts: OrgDeptNode[];
  allUsers: OrgUserItem[];
  filteredUsers: OrgUserItem[];
  roles: OrgRoleItem[];
  loading: boolean;
  selectedDeptId: string | null;
  selectedDept: OrgDeptNode | null;
  includeSubDept: boolean;
  empTab: 'active' | 'resigned';
  empKeyword: string;
  activeGroupCount: number;
  resignedCount: number;
  isProtectedAdminUser: (target: OrgUserItem) => boolean;
  onSelectDept: (deptId: string | null) => void;
  onToggleIncludeSubDept: () => void;
  onChangeEmpTab: (tab: 'active' | 'resigned') => void;
  onChangeEmpKeyword: (kw: string) => void;
  onAddDept: (parent: OrgDeptNode | null) => void;
  onEditDept: (dept: OrgDeptNode) => void;
  onDeleteDept: (dept: OrgDeptNode) => void;
  onMoveDeptSort: (dept: OrgDeptNode, dir: 'up' | 'down') => void;
  onDropDept: (info: {
    dragId: string;
    targetId: string;
    position: 'inside' | 'before' | 'after';
  }) => void;
  onOpenUserDrawer: (user: OrgUserItem | null) => void;
  onOpenHandover: (preselectedUsers?: OrgUserItem[], opts?: { markResigned?: boolean }) => void;
  onOpenResetPwd: (user: OrgUserItem) => void;
  onOpenOverride: (user: OrgUserItem) => void;
  onOpenResignConfirm: (user: OrgUserItem) => void;
  onToggleUserStatus: (user: OrgUserItem, enabled: boolean) => Promise<void>;
  onRestoreResigned: (user: OrgUserItem) => Promise<boolean>;
  onQuickUpdateUserRoles: (user: OrgUserItem, nextRoleIds: string[]) => Promise<void>;
  onBatchMoveDept: (userIds: string[], deptId: string) => Promise<boolean>;
  onBatchAssignRoles: (userIds: string[], roleIds: string[]) => Promise<boolean>;
  onBatchDisable: (userIds: string[]) => Promise<boolean>;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

type SortKey = 'name' | 'deptName' | 'managerName' | 'primaryRole' | 'status';
type BatchAction = 'dept' | 'roles' | 'disable';

const batchLabels = { dept: '调整部门', roles: '更改角色', disable: '停用账号' };

function getUserStatusLabel(status: OrgUserStatus): string {
  if (status === 'active') return '在职';
  if (status === 'disabled') return '已停用';
  return '已离职';
}

export const OrgMembersWorkspace: React.FC<OrgMembersWorkspaceProps> = ({
  orgMode,
  distributorLabel = '总代组织架构',
  resellerLabel = '代理商组织架构',
  onChangeOrgMode,
  onOpenSharingPolicy,
  depts,
  allUsers,
  filteredUsers,
  roles,
  loading,
  selectedDeptId,
  selectedDept,
  includeSubDept,
  empTab,
  empKeyword,
  activeGroupCount,
  resignedCount,
  isProtectedAdminUser,
  onSelectDept,
  onToggleIncludeSubDept,
  onChangeEmpTab,
  onChangeEmpKeyword,
  onAddDept,
  onEditDept,
  onDeleteDept,
  onMoveDeptSort,
  onDropDept,
  onOpenUserDrawer,
  onOpenHandover,
  onOpenResetPwd,
  onOpenOverride,
  onOpenResignConfirm,
  onToggleUserStatus,
  onRestoreResigned,
  onQuickUpdateUserRoles,
  onBatchMoveDept,
  onBatchAssignRoles,
  onBatchDisable,
  onNotify,
}) => {
  const [selection, setSelection] = useState<string[]>([]);
  const reduceMotion = useReducedMotion();
  const showDeptRail = useMediaQuery('(min-width: 1152px)');
  const mobile = useMediaQuery('(max-width: 767px)');
  const [inspectedUserId, setInspectedUserId] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [stepDirection, setStepDirection] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  const [batchAction, setBatchAction] = useState<BatchAction | null>(null);
  const [batchDeptTarget, setBatchDeptTarget] = useState<string | null>(null);
  const [batchRoleTargets, setBatchRoleTargets] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [savingInlineRoleId, setSavingInlineRoleId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [mobileDeptDrawerOpen, setMobileDeptDrawerOpen] = useState(false);
  const [deptRailCollapsed, setDeptRailCollapsed] = useState(false);
  const lastSelectedIdRef = useRef<string | null>(null);

  const copyTimer = useRef<number>();
  const deptTriggerRef = useRef<HTMLButtonElement>(null);
  const deptDrawerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const batchTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  useLayoutEffect(() => {
    if (!mobileDeptDrawerOpen) return;
    if (showDeptRail) {
      setMobileDeptDrawerOpen(false);
      return;
    }
    const trigger = deptTriggerRef.current;
    deptDrawerRef.current?.focus({ preventScroll: true });
    return () => trigger?.focus({ preventScroll: true });
  }, [mobileDeptDrawerOpen, showDeptRail]);

  const triggerCopy = async (key: string, text: string, msg: string) => {
    const trigger = document.activeElement;
    const copied = await copyTextToClipboard(text);
    if (trigger instanceof HTMLElement && document.activeElement === document.body) {
      trigger.focus({ preventScroll: true });
    }
    if (!copied) {
      onNotify('复制失败，请手动选中复制', 'warning');
      return;
    }
    window.clearTimeout(copyTimer.current);
    setCopiedKey(key);
    onNotify(msg, 'success');
    copyTimer.current = window.setTimeout(() => setCopiedKey(null), 1400);
  };

  const userById = useMemo(() => new Map(allUsers.map((u) => [u.id, u])), [allUsers]);
  // 翻页保留选择，刷新后仅对仍在当前结果中的成员执行批量操作。
  const selectedUserIds = useMemo(() => {
    if (!selection.length) return selection;
    const matches = new Set(filteredUsers.map((member) => member.id));
    return selection.filter((id) => matches.has(id));
  }, [selection, filteredUsers]);
  useEffect(() => {
    if (selectedUserIds.length !== selection.length) setSelection(selectedUserIds);
  }, [selectedUserIds, selection]);

  const selectedMembers = selectedUserIds.map((id) => userById.get(id)!);
  const disableCount = selectedMembers.filter((member) => !isProtectedAdminUser(member)).length;
  const selectedIdSet = useMemo(() => new Set(selectedUserIds), [selectedUserIds]);

  const inspectedUser = useMemo(
    () => (inspectedUserId ? userById.get(inspectedUserId) || null : null),
    [inspectedUserId, userById]
  );

  const inspectedManager = useMemo(
    () => (inspectedUser?.managerId ? userById.get(inspectedUser.managerId) || null : null),
    [inspectedUser, userById]
  );

  const inspectedDirectReports = useMemo(
    () =>
      inspectedUser
        ? allUsers.filter((u) => u.managerId === inspectedUser.id && u.status !== 'resigned')
        : [],
    [inspectedUser, allUsers]
  );

  const [inspectedPostings, setInspectedPostings] = useState<UserOrgPosting[]>([]);

  useEffect(() => {
    setInspectedPostings([]);
    if (!orgMode || !inspectedUser?.id) return;
    let alive = true;
    void listUserPostings(inspectedUser.id)
      .then((list) => {
        if (alive) setInspectedPostings(list.filter((p) => p.status === 'active'));
      })
      .catch(() => {
        if (alive) setInspectedPostings([]);
      });
    return () => {
      alive = false;
    };
  }, [inspectedUser, orgMode]);

  const deptBreadcrumb = useMemo(() => {
    if (!selectedDeptId) return [];
    return getDeptPathNames(depts, selectedDeptId);
  }, [depts, selectedDeptId]);

  const sortedUsers = useMemo(() => {
    const list = [...filteredUsers];
    const value = (member: OrgUserItem) => {
      if (sortKey === 'primaryRole') return member.roleNames[0] || '';
      if (sortKey === 'status') return getUserStatusLabel(member.status);
      return member[sortKey] || '';
    };
    list.sort((a, b) => {
      const cmp = value(a).localeCompare(value(b), 'zh-CN');
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [filteredUsers, sortKey, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(sortedUsers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedUsers = useMemo(
    () => sortedUsers.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedUsers, safePage, pageSize]
  );

  const allPageSelected =
    pagedUsers.length > 0 && pagedUsers.every((u) => selectedIdSet.has(u.id));
  const somePageSelected =
    !allPageSelected && pagedUsers.some((u) => selectedIdSet.has(u.id));

  const clearSelection = () => {
    lastSelectedIdRef.current = null;
    setSelection([]);
  };

  useLayoutEffect(() => {
    clearSelection();
    setPage(1);
  }, [empKeyword, empTab, selectedDeptId, includeSubDept]);

  useLayoutEffect(() => {
    lastSelectedIdRef.current = null;
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [safePage, pageSize, sortKey, sortAsc, empKeyword, empTab, selectedDeptId, includeSubDept]);

  const toggleSort = (key: SortKey) => {
    setPage(1);
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const toggleSelectRow = (id: string, shiftKey = false) => {
    if (batchBusy) return;
    if (shiftKey && lastSelectedIdRef.current && lastSelectedIdRef.current !== id) {
      const a = pagedUsers.findIndex((u) => u.id === lastSelectedIdRef.current);
      const b = pagedUsers.findIndex((u) => u.id === id);
      if (a !== -1 && b !== -1) {
        const [start, end] = a < b ? [a, b] : [b, a];
        const rangeIds = pagedUsers.slice(start, end + 1).map((u) => u.id);
        setSelection((prev) => Array.from(new Set([...prev, ...rangeIds])));
        lastSelectedIdRef.current = id;
        return;
      }
    }
    lastSelectedIdRef.current = id;
    setSelection((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // 成员详情按当前排序切换。
  const inspectedIndex = useMemo(
    () => (inspectedUserId ? sortedUsers.findIndex((u) => u.id === inspectedUserId) : -1),
    [inspectedUserId, sortedUsers]
  );

  const stepInspectedUser = (delta: -1 | 1) => {
    if (sortedUsers.length === 0 || inspectedIndex < 0) return;
    const nextIdx = (inspectedIndex + delta + sortedUsers.length) % sortedUsers.length;
    setStepDirection(delta);
    setPage(Math.floor(nextIdx / pageSize) + 1);
    setInspectedUserId(sortedUsers[nextIdx].id);
  };

  const inspectorOpen = Boolean(inspectedUser);
  useLayoutEffect(() => {
    if (!inspectorOpen) return;
    const previous = document.activeElement;
    inspectorRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected && previous !== document.body) {
        previous.focus({ preventScroll: true });
      } else {
        listRef.current?.focus({ preventScroll: true });
      }
    };
  }, [inspectorOpen]);

  useLayoutEffect(() => {
    if (inspectedUserId && !inspectorRef.current?.contains(document.activeElement)) {
      inspectorRef.current?.focus({ preventScroll: true });
    }
  }, [inspectedUserId]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    // 弹窗和选择器通过 Portal 渲染，由各自的浮层处理快捷键。
    if (batchAction || mobileDeptDrawerOpen || !event.currentTarget.contains(target) ||
      event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && searchRef.current?.contains(target) && empKeyword) {
      onChangeEmpKeyword('');
      return;
    }
    if (target.closest('input, textarea, select, [contenteditable], [aria-expanded="true"]')) return;
    if (event.key === 'Escape') {
      if (inspectorOpen) setInspectedUserId(null);
      else if (!batchBusy && selectedUserIds.length) clearSelection();
      return;
    }
    if (!inspectorRef.current?.contains(target) || inspectedIndex < 0 || sortedUsers.length < 2 ||
      event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      stepInspectedUser(event.key === 'ArrowDown' ? 1 : -1);
    }
  };

  const toggleSelectPage = () => {
    if (batchBusy) return;
    lastSelectedIdRef.current = null;
    if (allPageSelected) {
      const pageSet = new Set(pagedUsers.map((u) => u.id));
      setSelection((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      const merged = new Set(selectedUserIds);
      pagedUsers.forEach((u) => merged.add(u.id));
      setSelection(Array.from(merged));
    }
  };

  const openBatch = (action: BatchAction, trigger: HTMLButtonElement) => {
    batchTriggerRef.current = trigger;
    setBatchAction(action);
  };

  const closeBatch = () => {
    batchTriggerRef.current?.focus({ preventScroll: true });
    setBatchAction(null);
    setBatchDeptTarget(null);
    setBatchRoleTargets([]);
  };

  const handleConfirmBatch = async () => {
    if (batchBusy || !batchAction || !selectedUserIds.length) return;
    setBatchBusy(true);
    try {
      const saved = batchAction === 'dept'
        ? batchDeptTarget && await onBatchMoveDept(selectedUserIds, batchDeptTarget)
        : batchAction === 'roles'
        ? batchRoleTargets.length > 0 && await onBatchAssignRoles(selectedUserIds, batchRoleTargets)
        : await onBatchDisable(selectedUserIds);
      if (saved) {
        closeBatch();
        clearSelection();
        listRef.current?.focus({ preventScroll: true });
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const changeStatus = async (member: OrgUserItem) => {
    if (statusBusyId) return;
    setStatusBusyId(member.id);
    try {
      if (member.status === 'resigned') {
        if (await onRestoreResigned(member)) {
          setInspectedUserId((current) => current === member.id ? null : current);
        }
      } else {
        await onToggleUserStatus(member, member.status !== 'active');
      }
    } finally {
      setStatusBusyId(null);
    }
  };

  const handleToggleInlineRole = async (target: OrgUserItem, roleId: string) => {
    if (savingInlineRoleId) {
      onNotify('角色正在保存，请稍候', 'info');
      return;
    }
    const has = target.roleIds.includes(roleId);
    const nextRoleIds = has
      ? target.roleIds.filter((id) => id !== roleId)
      : [...target.roleIds, roleId];
    setSavingInlineRoleId(roleId);
    try {
      await onQuickUpdateUserRoles(target, nextRoleIds);
    } finally {
      setSavingInlineRoleId(null);
    }
  };

  const buildRowMoreMenu = (record: OrgUserItem): MenuProps => {
    const protectedAdmin = isProtectedAdminUser(record);
    return {
      items: [
        {
          key: 'edit',
          icon: <Pencil className="h-3.5 w-3.5" />,
          label: '编辑与调岗',
          onClick: () => onOpenUserDrawer(record),
        },
        {
          key: 'reset-pwd',
          icon: <KeyRound className="h-3.5 w-3.5" />,
          label: '重置密码',
          onClick: () => onOpenResetPwd(record),
        },
        {
          key: 'override',
          icon: <ShieldCheck className="h-3.5 w-3.5" />,
          label: '个人权限微调',
          onClick: () => onOpenOverride(record),
        },
        { type: 'divider' },
        {
          key: 'toggle-status',
          icon: <Power className="h-3.5 w-3.5" />,
          label: record.status === 'active' ? '停用账号' : '启用账号',
          disabled: protectedAdmin || Boolean(statusBusyId),
          onClick: () => void changeStatus(record),
        },
        {
          key: 'resign',
          icon: <UserMinus className="h-3.5 w-3.5" />,
          label: '办理离职',
          danger: true,
          disabled: protectedAdmin,
          onClick: () => onOpenResignConfirm(record),
        },
      ],
    };
  };

  const orgOptions: { value: OrgMode; label: string }[] = [
    { value: 'distributor', label: distributorLabel.replace(/业务体系$/, '架构') || '总代架构' },
    { value: 'reseller', label: resellerLabel.replace(/业务体系$/, '架构') || '代理商架构' },
  ];
  const currentOrg = orgMode === 'distributor' ? orgOptions[0].label : orgOptions[1].label;
  const hasOrgSwitch = Boolean(orgMode && onChangeOrgMode);

  const switchOrg = (value: string) => {
    if (!onChangeOrgMode || value === orgMode || batchBusy) return;
    if (loading) {
      onNotify('组织信息正在刷新，请稍候', 'info');
      return;
    }
    setPage(1);
    clearSelection();
    setInspectedUserId(null);
    setMobileDeptDrawerOpen(false);
    onChangeOrgMode(value as OrgMode);
  };

  const orgTabs = (placement: 'rail' | 'mobile') => orgMode && onChangeOrgMode && (
    <SegmentedTabs
      layoutId={`admin-org-mode-tab-${placement}`}
      value={orgMode}
      options={orgOptions}
      onChange={switchOrg}
      className={styles.orgTabs}
    />
  );

  const sharingButton = onOpenSharingPolicy && (
    <button
      type="button"
      onClick={onOpenSharingPolicy}
      className="oa-btn-soft h-9 shrink-0 whitespace-nowrap px-2.5 text-xs md:h-8"
      title="双组织与主数据共享配置"
      aria-label="双组织与主数据共享配置"
    >
      <Share2 className="h-3.5 w-3.5 text-[#2356D8]" />
      <span className={styles.sharingLabel}>{mobile ? '共享配置' : '数据共享配置'}</span>
    </button>
  );

  const renderDeptTree = (inDrawer: boolean) => (
    <div
      ref={inDrawer ? deptDrawerRef : undefined}
      tabIndex={inDrawer ? -1 : undefined}
      className="relative flex h-full min-h-0 flex-col outline-none"
    >
      {hasOrgSwitch && !inDrawer && (
        <div className="shrink-0 border-b border-[#E2E8F0] px-3 py-2.5">
          {orgTabs('rail')}
        </div>
      )}
      <select
        aria-label="按部门筛选成员"
        value={selectedDeptId ?? ''}
        className="sr-only focus:not-sr-only focus:m-2 focus:shrink-0 focus:rounded-md focus:border focus:border-[#2356D8] focus:p-2 focus:text-xs"
        onChange={(event) => {
          onSelectDept(event.target.value || null);
          if (inDrawer) setMobileDeptDrawerOpen(false);
        }}
      >
        <option value="">全部部门</option>
        {flattenDeptTree(depts).map((dept) => (
          <option key={dept.id} value={dept.id}>{dept.name}</option>
        ))}
      </select>
      <DeptTreePanel
        depts={depts}
        selectedDeptId={selectedDeptId}
        onSelect={(id) => {
          onSelectDept(id);
          if (inDrawer) setMobileDeptDrawerOpen(false);
        }}
        totalMemberCount={activeGroupCount}
        loading={loading && depts.length === 0}
        editable
        className="min-h-0 !bg-transparent"
        onAddDept={(parent) => {
          if (inDrawer) setMobileDeptDrawerOpen(false);
          onAddDept(parent);
        }}
        onEditDept={(dept) => {
          if (inDrawer) setMobileDeptDrawerOpen(false);
          onEditDept(dept);
        }}
        onDeleteDept={onDeleteDept}
        onMoveSort={onMoveDeptSort}
        onDropDept={onDropDept}
      />
    </div>
  );

  const sortHeader = (key: SortKey, label: string, className = '') => {
    const active = sortKey === key;
    const Icon = active ? (sortAsc ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <th scope="col" aria-sort={active ? (sortAsc ? 'ascending' : 'descending') : undefined} className={className}>
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={`group/th inline-flex h-8 items-center gap-1 whitespace-nowrap rounded transition-colors hover:text-[#2356D8] ${active ? 'text-[#2356D8]' : ''}`}
          title={`按${label}${active && sortAsc ? '降序' : '升序'}排列`}
        >
          {label}
          <Icon aria-hidden className={`h-3 w-3 transition-opacity ${active ? '' : 'opacity-40 group-hover/th:opacity-100'}`} />
        </button>
      </th>
    );
  };

  const memberIdentity = (member: OrgUserItem) => {
    const copied = copiedKey === `account:${member.id}`;
    return (
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold md:h-8 md:w-8 md:text-xs ${member.status === 'active'
            ? getAvatarTone(member.name)
            : 'bg-slate-100 text-slate-500'}`}
        >
          {member.name.slice(0, 1)}
        </span>
        <div className="min-w-0 leading-tight">
          <button
            type="button"
            title={member.name}
            aria-label={`查看${member.name}的详情`}
            onClick={(event) => {
              event.stopPropagation();
              setInspectedUserId(member.id);
            }}
            className="flex max-w-full items-center gap-1 rounded text-left text-[13px] font-semibold text-slate-900 transition-colors hover:text-[#2356D8]"
          >
            <span className="truncate"><HighlightMatchText text={member.name} query={empKeyword} /></span>
            {orgMode && (member.isConcurrentPosting || (member.concurrentOrgModes?.length ?? 0) > 1) && (
              <span className="shrink-0 whitespace-nowrap rounded bg-cyan-50 px-1.5 py-0.5 text-[10.5px] font-medium text-[#0E7490]">
                兼岗
              </span>
            )}
            {isProtectedAdminUser(member) && (
              <ShieldCheck
                className="h-3.5 w-3.5 shrink-0 text-[#2356D8]"
                aria-label={member.username === 'admin' ? '超级管理员' : '当前账号'}
              />
            )}
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              void triggerCopy(`account:${member.id}`, member.username, '已复制登录账号');
            }}
            title={`复制登录账号 ${member.username}`}
            aria-label={`复制登录账号 ${member.username}`}
            className={`group/copy mt-0.5 flex max-w-full items-center gap-1 rounded font-mono text-[11.5px] transition-colors ${copied
              ? 'text-[#0F8A5F]'
              : 'text-slate-500 hover:text-[#2356D8]'}`}
          >
            <span className="truncate"><HighlightMatchText text={member.username} query={empKeyword} /></span>
            {copied ? <Check className="h-3 w-3 shrink-0" /> : (
              <Copy className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover/copy:opacity-100 group-focus-visible/copy:opacity-100" />
            )}
          </button>
        </div>
      </div>
    );
  };

  const memberStatus = (member: OrgUserItem) => (
    <div className="shrink-0">
      <StatusBadge value={getUserStatusLabel(member.status)} />
      {member.status === 'resigned' && member.resignDate && (
        <div className="mt-1 truncate text-[11px] tabular-nums text-slate-500">{member.resignDate}</div>
      )}
    </div>
  );

  const memberRole = (member: OrgUserItem) => {
    const [primary, ...other] = member.roleNames;
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-slate-700">
        <span className="truncate" title={primary}>{primary || '未分配'}</span>
        {other.length > 0 && (
          <Tooltip title={other.join('、')} trigger={['hover', 'focus', 'click']}>
            <button
              type="button"
              onClick={(event) => event.stopPropagation()}
              aria-label={`其他角色 ${other.join('、')}`}
              className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[#2356D8]"
            >
              +{other.length}
            </button>
          </Tooltip>
        )}
      </span>
    );
  };

  const memberActions = (member: OrgUserItem) => {
    const resigned = member.status === 'resigned';
    const busy = statusBusyId === member.id;
    return (
      <div
        className="inline-flex shrink-0 items-center gap-1 text-xs font-medium"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          disabled={resigned && Boolean(statusBusyId)}
          onClick={() => resigned ? void changeStatus(member) : setInspectedUserId(member.id)}
          className="h-9 rounded-lg px-2.5 text-[#2356D8] transition hover:bg-[#EEF3FF] active:bg-[#E1EAFF] disabled:opacity-60 md:h-7 md:rounded-md md:px-1.5"
        >
          {resigned ? (busy ? '恢复中…' : '恢复') : '详情'}
        </button>
        <button
          type="button"
          onClick={() => onOpenHandover([member])}
          className="h-9 rounded-lg px-2.5 text-slate-600 transition hover:bg-[#F3F6FA] hover:text-slate-900 md:h-7 md:rounded-md md:px-1.5"
        >
          交接
        </button>
        {!resigned && (
          <Dropdown menu={buildRowMoreMenu(member)} trigger={['click']} placement="bottomRight">
            <button
              type="button"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8] md:h-7 md:w-7 md:rounded-md"
              aria-label={`${member.name}更多操作`}
              aria-haspopup="menu"
              title="更多操作"
            >
              {busy ? <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
            </button>
          </Dropdown>
        )}
      </div>
    );
  };

  const memberCheckbox = (member: OrgUserItem) => (
    <CraftCheckbox
      checked={selectedIdSet.has(member.id)}
      onClick={(event) => {
        event.stopPropagation();
        toggleSelectRow(member.id, event.shiftKey);
      }}
      ariaLabel={`选择${member.name}`}
    />
  );

  const filtered = Boolean(empKeyword.trim() || selectedDeptId);
  const showOrgMenu = !mobile && hasOrgSwitch && (!showDeptRail || deptRailCollapsed);
  const deptLabel = selectedDept ? deptBreadcrumb.join(' / ') || selectedDept.name : '全部部门';
  const deptTitle = selectedDept?.leaderName ? `${deptLabel} · 负责人 ${selectedDept.leaderName}` : deptLabel;

  return (
    <div
      className={`${styles.workspace} flex min-h-0 min-w-0 flex-1 overflow-hidden bg-white`}
      onKeyDown={handleKeyDown}
    >
      <aside
        className={styles.rail}
        aria-label="部门列表"
        data-collapsed={deptRailCollapsed}
        aria-hidden={deptRailCollapsed}
      >
        <div className={styles.tree}>{showDeptRail && renderDeptTree(false)}</div>
      </aside>

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className={styles.toolbarContainer} data-org-menu={showOrgMenu}>
          <FilterToolbar className="flex flex-wrap items-center gap-2 !border-t-0 !px-3 !py-2 md:flex-nowrap md:!py-2.5 xl:!px-4">
            {mobile && hasOrgSwitch && (
              <div className="flex w-full min-w-0 items-center gap-2">
                <div className="min-w-0 flex-1">{orgTabs('mobile')}</div>
                {sharingButton}
              </div>
            )}
            <div className="flex w-full min-w-0 items-center gap-2 md:w-auto md:flex-1">
              <RailCollapseButton
                collapsed={deptRailCollapsed}
                onToggle={() => setDeptRailCollapsed((v) => !v)}
                label="部门树"
                className="max-[1152px]:hidden"
              />
              {showOrgMenu && (
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: orgOptions.map(({ value, label }) => ({ key: value, label })),
                    selectable: true,
                    selectedKeys: orgMode ? [orgMode] : [],
                    onClick: ({ key }) => switchOrg(key),
                  }}
                >
                  <button
                    type="button"
                    disabled={loading}
                    aria-label={`切换组织，当前${currentOrg}`}
                    title={currentOrg}
                    aria-haspopup="menu"
                    className="inline-flex h-8 max-w-[100px] shrink-0 items-center gap-1 rounded-lg bg-[#EEF3FF] px-2 text-xs font-medium text-[#2356D8] transition hover:bg-[#E1EAFF] xl:max-w-[130px]"
                  >
                    <span className="truncate">{currentOrg}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </Dropdown>
              )}
              <SegmentedTabs
                layoutId="admin-org-emp-tab"
                className={styles.tabs}
                value={empTab}
                onChange={(value) => onChangeEmpTab(value as 'active' | 'resigned')}
                options={[
                  { value: 'active', label: '在职', count: activeGroupCount },
                  { value: 'resigned', label: '离职', count: resignedCount },
                ]}
              />
              <div className={`flex min-w-0 flex-1 items-center justify-end gap-1 md:justify-start ${selectedDept ? '' : 'min-[1152px]:hidden'}`}>
                <button
                  type="button"
                  ref={deptTriggerRef}
                  onClick={() => setMobileDeptDrawerOpen(true)}
                  title={deptTitle}
                  aria-label={`选择部门，当前${selectedDept?.name || '全部部门'}`}
                  aria-haspopup="dialog"
                  className="inline-flex h-9 min-w-0 items-center gap-1 rounded-lg bg-[#F3F6FA] px-2 text-xs font-medium text-slate-700 transition hover:bg-[#EEF3FF] hover:text-[#2356D8] md:h-8 min-[1152px]:hidden"
                >
                  {!showOrgMenu && <Building2 className="hidden h-3.5 w-3.5 shrink-0 sm:block" />}
                  <span className="truncate">{selectedDept?.name || '全部部门'}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                </button>
                {selectedDept && (
                  <>
                    <button
                      type="button"
                      onClick={() => onEditDept(selectedDept)}
                      title={`${deptTitle} · 编辑部门`}
                      aria-label={`编辑部门 ${selectedDept.name}`}
                      className="hidden h-8 min-w-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-slate-700 transition hover:bg-[#EEF3FF] hover:text-[#2356D8] min-[1152px]:inline-flex"
                    >
                      <span className="truncate">{selectedDept.name}</span>
                      <Pencil className="h-3 w-3 shrink-0 text-slate-500" />
                    </button>
                    <button
                      type="button"
                      aria-label="包含下级部门"
                      aria-pressed={includeSubDept}
                      title={includeSubDept ? '仅显示本部门' : '包含下级部门'}
                      onClick={onToggleIncludeSubDept}
                      className={`h-9 shrink-0 rounded-md px-1.5 text-xs font-medium transition md:h-7 ${includeSubDept
                        ? 'bg-[#EEF3FF] text-[#2356D8] hover:bg-[#E1EAFF]'
                        : 'bg-[#F3F6FA] text-slate-600 hover:bg-slate-200'}`}
                    >
                      {includeSubDept ? '含下级' : '仅本级'}
                    </button>
                    <button
                      type="button"
                      aria-label="清除部门筛选"
                      title="全部部门"
                      onClick={() => onSelectDept(null)}
                      className="hidden h-7 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8] sm:flex"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="flex w-full items-center gap-2 md:w-auto md:shrink-0">
              <div ref={searchRef} className={styles.search}>
                <SearchPillInput value={empKeyword} onChange={onChangeEmpKeyword} placeholder="搜姓名 / 账号" widthClass="w-full" />
              </div>
              {(!mobile || !hasOrgSwitch) && sharingButton}
              <button
                type="button"
                onClick={() => onOpenHandover()}
                className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs md:h-8"
                aria-label="工作交接"
                title="工作交接"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span className={styles.handoverLabel}><span className="hidden md:inline">工作</span>交接</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenUserDrawer(null)}
                className="oa-btn-brand h-9 shrink-0 px-3 text-xs md:h-8"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>新建成员</span>
              </button>
            </div>
          </FilterToolbar>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F7F9FC] md:bg-white">
          <div
            ref={listRef}
            className={`${styles.list} sidebar-scroll flex-1 overflow-auto outline-none`}
            tabIndex={-1}
            aria-busy={loading}
          >
            {pagedUsers.length === 0 ? (
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title={filtered ? '暂无匹配成员' : empTab === 'active' ? '暂无在职成员' : '暂无离职成员'}
                action={filtered && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeEmpKeyword('');
                      onSelectDept(null);
                      searchRef.current?.querySelector('input')?.focus();
                    }}
                    className="oa-btn-ghost h-8 px-3 text-xs"
                  >
                    清空筛选
                  </button>
                )}
              />
            ) : (
              <>
                <div className="space-y-2.5 p-3 md:hidden">
                  {pagedUsers.map((member) => (
                    <article
                      key={member.id}
                      onClick={() => setInspectedUserId(member.id)}
                      className={`rounded-xl border p-3 text-xs transition-colors ${selectedIdSet.has(member.id)
                        ? 'border-[#A9C4FE] bg-[#F6F9FF]'
                        : 'border-[#E2E8F0] bg-white'}`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="-ml-2 flex h-9 w-9 shrink-0 items-center justify-center"
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleSelectRow(member.id, event.shiftKey);
                          }}
                        >
                          {memberCheckbox(member)}
                        </span>
                        <div className="min-w-0 flex-1">{memberIdentity(member)}</div>
                        {memberStatus(member)}
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-slate-700">
                        <span className="truncate font-medium">{member.deptName || '未分配部门'}</span>
                        {memberRole(member)}
                        <span className="truncate text-slate-500">{member.title || member.primaryRole || '—'}</span>
                        <span className="truncate font-mono tabular-nums text-slate-500">{member.phone || '—'}</span>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-[#EDF2F7] pt-1.5">
                        <span className="truncate text-slate-500">{member.managerName ? `上级 ${member.managerName}` : '无直属上级'}</span>
                        {memberActions(member)}
                      </div>
                    </article>
                  ))}
                </div>

                <table className={`oa-table hidden w-full text-xs md:table ${styles.table}`} aria-label={empTab === 'active' ? '在职成员' : '离职成员'}>
                  <thead>
                    <tr>
                      <th scope="col">
                        <CraftCheckbox
                          checked={allPageSelected}
                          indeterminate={somePageSelected}
                          onClick={toggleSelectPage}
                          ariaLabel="全选当前页成员"
                        />
                      </th>
                      {sortHeader('name', '成员')}
                      {sortHeader('deptName', '部门与岗位', styles.department)}
                      {sortHeader('managerName', '直属上级', styles.manager)}
                      {sortHeader('primaryRole', '组织角色', styles.role)}
                      <th scope="col" className={styles.phone}>手机</th>
                      {sortHeader('status', '状态', styles.status)}
                      <th scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedUsers.map((member) => {
                      const highlighted = selectedIdSet.has(member.id) || member.id === inspectedUserId;
                      const manager = member.managerId && userById.get(member.managerId);
                      const phoneCopied = copiedKey === `phone:${member.id}`;
                      return (
                        <tr
                          key={member.id}
                          onClick={() => setInspectedUserId(member.id)}
                          className={`cursor-pointer ${highlighted ? 'oa-row-selected' : 'oa-row'}`}
                        >
                          <td onClick={(event) => event.stopPropagation()}>{memberCheckbox(member)}</td>
                          <td>{memberIdentity(member)}</td>
                          <td>
                            <button
                              type="button"
                              disabled={!member.deptId}
                              onClick={(event) => {
                                event.stopPropagation();
                                onSelectDept(member.deptId);
                              }}
                              className="block max-w-full truncate rounded text-left text-[12.5px] font-medium text-slate-800 transition hover:text-[#2356D8]"
                              title={member.deptName}
                            >
                              <HighlightMatchText text={member.deptName || '未分配部门'} query={empKeyword} />
                            </button>
                            <div className="mt-0.5 truncate text-[11.5px] text-slate-500" title={member.title || member.primaryRole}>
                              {member.title || member.primaryRole || '—'}
                            </div>
                          </td>
                          <td className={styles.manager}>
                            {manager ? (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setInspectedUserId(manager.id);
                                }}
                                title={manager.name}
                                className="flex max-w-full items-center gap-1.5 rounded text-slate-700 transition hover:text-[#2356D8]"
                              >
                                <AvatarChip name={manager.name} size="sm" />
                                <span className="truncate">{manager.name}</span>
                              </button>
                            ) : <div className="truncate text-slate-500">{member.managerName || '—'}</div>}
                          </td>
                          <td className={styles.role}>{memberRole(member)}</td>
                          <td className={styles.phone}>
                            {member.phone ? (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void triggerCopy(`phone:${member.id}`, member.phone, '已复制手机号');
                                }}
                                title={`复制手机号 ${member.phone}`}
                                aria-label={`复制手机号 ${member.phone}`}
                                className={`flex max-w-full items-center gap-1 rounded font-mono text-xs tabular-nums transition ${phoneCopied ? 'text-[#0F8A5F]' : 'text-slate-600 hover:text-[#2356D8]'}`}
                              >
                                <span className="truncate">{member.phone}</span>
                                {phoneCopied && <Check className="h-3 w-3 shrink-0" />}
                              </button>
                            ) : <span className="text-slate-500">—</span>}
                          </td>
                          <td className={styles.status}>{memberStatus(member)}</td>
                          <td className="whitespace-nowrap" onClick={(event) => event.stopPropagation()}>
                            {memberActions(member)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>

          {/* 移动端精简分页器 */}
          <MobilePaginationBar
            className="shrink-0 md:hidden"
            page={safePage}
            pageSize={pageSize}
            total={sortedUsers.length}
            unitLabel="人"
            onChange={setPage}
          />

          {/* 平板与桌面端精简分页页脚 */}
          <div className="hidden shrink-0 items-center justify-between gap-2 border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5 text-xs text-slate-600 tabular-nums md:flex">
            <div role="status" className="flex items-center gap-3">
              <span>共 <strong className="font-semibold text-slate-900">{sortedUsers.length}</strong> 人</span>
              {empTab === 'active' && (
                <span className="border-l border-[#DCE3EE] pl-3">
                  已启用 <strong className="font-semibold text-[#0F8A5F]">{sortedUsers.filter((u) => u.status === 'active').length}</strong>
                </span>
              )}
              {loading && <LoaderCircle aria-label="正在刷新" className="h-3.5 w-3.5 text-[#2356D8] motion-safe:animate-spin" />}
            </div>

            <div className="flex items-center gap-2">
              <CraftCombobox
                value={String(pageSize)}
                searchable={false}
                onChange={(val) => {
                  setPageSize(Number(val));
                  setPage(1);
                }}
                align="right"
                panelWidth={112}
                className="h-7 w-[92px] !px-2 text-xs"
                options={[
                  { value: '12', label: '12 条/页' },
                  { value: '24', label: '24 条/页' },
                  { value: '50', label: '50 条/页' },
                ]}
              />
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(safePage - 1)}
                  className="h-7 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-slate-600 transition enabled:hover:border-[#C7D8FE] enabled:hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  上一页
                </button>
                <span className="px-1.5 font-medium text-slate-700">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(safePage + 1)}
                  className="h-7 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-slate-600 transition enabled:hover:border-[#C7D8FE] enabled:hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  下一页
                </button>
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {selectedUserIds.length > 0 && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 440, damping: 38 }}
              className="shrink-0 overflow-hidden"
            >
              <div role="group" aria-label="批量操作" className="flex flex-wrap items-center gap-x-1 gap-y-1 border-t border-[#C7D8FE] bg-[#EEF3FF] px-3 py-2 text-xs font-medium text-slate-700 md:px-4">
                <span role="status" className="mr-auto inline-flex items-center gap-1.5 font-semibold tabular-nums text-[#2356D8]">
                  <Users className="h-4 w-4" />
                  已选 {selectedUserIds.length} 人
                </span>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={clearSelection}
                  className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-slate-600 transition hover:bg-white md:order-last"
                >
                  <X className="h-3.5 w-3.5" />取消选择
                </button>
                <div className="flex w-full items-center justify-between gap-1 md:w-auto">
                  <button type="button" disabled={batchBusy} onClick={(event) => openBatch('dept', event.currentTarget)} className={styles.batchButton}>
                    调整部门
                  </button>
                  <button type="button" disabled={batchBusy} onClick={(event) => openBatch('roles', event.currentTarget)} className={styles.batchButton}>
                    更改角色
                  </button>
                  <button type="button" disabled={batchBusy} onClick={() => onOpenHandover(selectedMembers)} className={styles.batchButton}>
                    批量交接
                  </button>
                  {empTab === 'active' && (
                    <button
                      type="button"
                      disabled={batchBusy || !disableCount}
                      title={!disableCount ? '所选账号受保护' : '批量停用账号'}
                      onClick={(event) => openBatch('disable', event.currentTarget)}
                      className={`${styles.batchButton} text-[#DC2626] disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      批量停用
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <Modal
          open={Boolean(batchAction)}
          onClose={() => !batchBusy && closeBatch()}
          title={batchAction ? batchLabels[batchAction] : ''}
          icon={batchAction === 'disable' ? <Power className="h-4 w-4" /> : <Users className="h-4 w-4" />}
          tone={batchAction === 'disable' ? 'rose' : 'brand'}
          maxWidthClass="max-w-md"
          footer={
            <>
              <button type="button" autoFocus disabled={batchBusy} onClick={closeBatch} className="oa-btn-ghost text-xs">
                取消
              </button>
              <button
                type="button"
                disabled={batchBusy || !selectedUserIds.length || (batchAction === 'dept' && !batchDeptTarget) ||
                  (batchAction === 'roles' && !batchRoleTargets.length) || (batchAction === 'disable' && !disableCount)}
                onClick={() => void handleConfirmBatch()}
                className={batchAction === 'disable' ? 'oa-btn-destroy text-xs' : 'oa-btn-brand text-xs'}
              >
                {batchBusy ? '处理中…' : batchAction === 'disable' ? '确认停用' : '确认更改'}
              </button>
            </>
          }
        >
          <div aria-busy={batchBusy} className="space-y-3 text-[13px] text-slate-700">
            <p className="break-words leading-relaxed">
              {selectedMembers.slice(0, 3).map((member) => member.name).join('、')}
              {selectedMembers.length > 3 ? '等' : '，共'} {selectedMembers.length} 人
            </p>
            {batchAction === 'dept' && (
              <DeptTreeSelect
                depts={depts}
                value={batchDeptTarget}
                disabled={batchBusy}
                onChange={(value) => setBatchDeptTarget(typeof value === 'string' ? value : null)}
                placeholder="选择目标部门"
              />
            )}
            {batchAction === 'roles' && (
              <>
                <Select
                  mode="multiple"
                  className="w-full"
                  value={batchRoleTargets}
                  disabled={batchBusy}
                  onChange={setBatchRoleTargets}
                  optionFilterProp="label"
                  placeholder="选择组织角色"
                  aria-label="选择组织角色"
                  options={roles.map((role) => ({
                    value: role.id,
                    label: `${role.name} · ${DATA_SCOPE_META[role.dataScope].label}`,
                  }))}
                />
                <p className="text-xs text-amber-800">所选角色将替换成员原有的全部角色。</p>
              </>
            )}
            {batchAction === 'disable' && (
              <p className="leading-relaxed">
                确认停用 {disableCount} 个账号？停用后将无法登录。
                {selectedUserIds.length > disableCount && `另有 ${selectedUserIds.length - disableCount} 个受保护账号将跳过。`}
              </p>
            )}
          </div>
        </Modal>

        {/* 成员详情 */}
        <AnimatePresence>
          {inspectedUser && (
            <>
              <motion.div
                key="member-360-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.16 }}
                onClick={() => setInspectedUserId(null)}
                className="fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-[1.5px] md:absolute md:z-20 md:bg-slate-900/[0.12] md:backdrop-blur-[1px]"
              />
              <motion.aside
                key="member-360-inspector"
                ref={inspectorRef}
                role="dialog"
                aria-label="成员详情"
                tabIndex={-1}
                initial={{ opacity: 0, x: reduceMotion ? 0 : 44 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: reduceMotion ? 0 : 44 }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 38 }}
                className="fixed inset-0 z-50 flex w-full flex-col overflow-hidden bg-white shadow-[-12px_0_40px_rgba(15,23,42,0.12)] outline-none md:absolute md:inset-y-0 md:left-auto md:right-0 md:z-30 md:w-[392px] md:max-w-full md:border-l md:border-[#CBD5E1]"
              >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#FAFBFD] px-3 py-3.5 sm:px-4">
                  <div className="flex min-w-0 items-center gap-2.5" aria-live="polite">
                    <AvatarChip name={inspectedUser.name} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span title={inspectedUser.name} className="truncate text-sm font-semibold text-slate-900">
                          {inspectedUser.name}
                        </span>
                        <StatusBadge value={getUserStatusLabel(inspectedUser.status)} className="shrink-0" />
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                        <span className="truncate font-mono">{inspectedUser.username}</span>
                        <span>·</span>
                        <span className="truncate">{inspectedUser.title || '职员'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {sortedUsers.length > 1 && inspectedIndex >= 0 && (
                      <>
                        <Tooltip title="上一位成员 (↑)">
                          <button
                            type="button"
                            onClick={() => stepInspectedUser(-1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-[#EDF2F7] hover:text-slate-900"
                            aria-label="上一位成员"
                            aria-keyshortcuts="ArrowUp"
                          >
                            <ChevronUp className="h-4 w-4" />
                          </button>
                        </Tooltip>
                        <Tooltip title="下一位成员 (↓)">
                          <button
                            type="button"
                            onClick={() => stepInspectedUser(1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-[#EDF2F7] hover:text-slate-900"
                            aria-label="下一位成员"
                            aria-keyshortcuts="ArrowDown"
                          >
                            <ChevronDown className="h-4 w-4" />
                          </button>
                        </Tooltip>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setInspectedUserId(null)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-[#EDF2F7] hover:text-slate-900"
                      aria-label="关闭成员详情"
                      aria-keyshortcuts="Escape"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* 快捷操作 */}
                <div className="grid shrink-0 grid-cols-4 divide-x divide-[#EDF2F7] border-b border-[#EDF2F7] bg-white text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenUserDrawer(inspectedUser)}
                    className="flex flex-col items-center justify-center gap-1 py-2.5 font-medium text-slate-700 transition hover:bg-[#EEF3FF]/65 hover:text-[#1D46B8]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>编辑与调岗</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenHandover([inspectedUser])}
                    className="flex flex-col items-center justify-center gap-1 py-2.5 font-medium text-slate-700 transition hover:bg-[#EEF3FF]/65 hover:text-[#1D46B8]"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    <span>工作交接</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenResetPwd(inspectedUser)}
                    className="flex flex-col items-center justify-center gap-1 py-2.5 font-medium text-slate-700 transition hover:bg-[#EEF3FF]/65 hover:text-[#1D46B8]"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>重置密码</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenOverride(inspectedUser)}
                    className="flex flex-col items-center justify-center gap-1 py-2.5 font-medium text-slate-700 transition hover:bg-[#EEF3FF]/65 hover:text-[#1D46B8]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>权限微调</span>
                  </button>
                </div>

                <motion.div
                  key={inspectedUser.id}
                  initial={{ opacity: 0, y: reduceMotion ? 0 : stepDirection * 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.14, ease: [0.22, 1, 0.36, 1] }}
                  className="sidebar-scroll flex-1 divide-y divide-[#EDF2F7] overflow-y-auto px-4 text-xs"
                >
                  {/* 部门与联系方式 */}
                  <div className="space-y-2 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="shrink-0 text-slate-500">组织路径</span>
                      <span
                        className="break-words text-right font-medium leading-relaxed text-slate-800"
                        title={getDeptPathNames(depts, inspectedUser.deptId).join(' › ')}
                      >
                        {getDeptPathNames(depts, inspectedUser.deptId).join(' › ') ||
                          inspectedUser.deptName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex shrink-0 items-center gap-1 text-slate-500">
                        <Phone className="h-3 w-3" />
                        手机
                      </span>
                      <button
                        type="button"
                        disabled={!inspectedUser.phone}
                        title={inspectedUser.phone ? '复制手机号' : undefined}
                        onClick={() => {
                          if (!inspectedUser.phone) return;
                          triggerCopy(`d360-phone:${inspectedUser.id}`, inspectedUser.phone, '已复制手机号');
                        }}
                        className={`inline-flex min-w-0 items-center gap-1 font-mono tabular-nums transition disabled:cursor-default ${
                          copiedKey === `d360-phone:${inspectedUser.id}`
                            ? 'text-[#0F8A5F]'
                            : 'text-slate-700 hover:text-[#2356D8]'
                        }`}
                      >
                        <span className="truncate">{inspectedUser.phone || '—'}</span>
                        {inspectedUser.phone &&
                          (copiedKey === `d360-phone:${inspectedUser.id}` ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3 opacity-50" />
                          ))}
                      </button>
                    </div>
                    {inspectedUser.email && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex shrink-0 items-center gap-1 text-slate-500">
                          <Mail className="h-3 w-3" />
                          邮箱
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            triggerCopy(`d360-email:${inspectedUser.id}`, inspectedUser.email, '已复制邮箱')
                          }
                          className={`inline-flex min-w-0 items-center gap-1 font-mono transition ${
                            copiedKey === `d360-email:${inspectedUser.id}`
                              ? 'text-[#0F8A5F]'
                              : 'text-slate-700 hover:text-[#2356D8]'
                          }`}
                        >
                          <span className="truncate" title={inspectedUser.email}>{inspectedUser.email}</span>
                          {copiedKey === `d360-email:${inspectedUser.id}` ? (
                            <Check className="h-3 w-3 shrink-0" />
                          ) : (
                            <Copy className="h-3 w-3 shrink-0 opacity-50" />
                          )}
                        </button>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">数据范围</span>
                      <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                        {DATA_SCOPE_META[inspectedUser.dataScope]?.label || '默认'}
                      </span>
                    </div>
                  </div>

                  {/* 跨组织兼岗任职概览 */}
                  {orgMode && inspectedPostings.length > 1 && (
                    <div className="py-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                          <Building2 className="h-3.5 w-3.5 text-[#0E7490]" />
                          <span>跨组织兼岗</span>
                        </span>
                        <span className="tabular-nums text-[11px] text-slate-500">
                          {inspectedPostings.length} 个组织
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {inspectedPostings.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-[11.5px]"
                          >
                            <div className="min-w-0">
                              <span className="block truncate font-semibold text-slate-800">
                                {p.orgMode === 'distributor' ? distributorLabel : resellerLabel}
                              </span>
                              <div className="truncate text-[11px] text-slate-500">
                                {p.deptName} · {p.postTitle || p.roleName}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                p.isPrimary
                                  ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                  : 'bg-cyan-50 text-[#0E7490]'
                              }`}
                            >
                              {p.isPrimary ? '主岗' : '兼岗'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 组织角色（清爽已配角色 + 按需增配浮层，彻底告别 12 枚杂乱带框标签墙） */}
                  {/* 组织角色 */}
                  <div className="py-3.5">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                        <Shield className="h-3.5 w-3.5 text-[#2356D8]" />
                        <span>组织角色</span>
                        <span className="tabular-nums text-[11px] font-normal text-slate-500">
                          {inspectedUser.roleIds.length}
                        </span>
                      </span>

                      {inspectedUser.status !== 'resigned' && (
                        <RoleMultiPicker
                          roles={roles}
                          selectedRoleIds={inspectedUser.roleIds}
                          busyRoleId={savingInlineRoleId}
                          onToggleRole={(roleId) =>
                            void handleToggleInlineRole(inspectedUser, roleId)
                          }
                        />
                      )}
                    </div>

                    {inspectedUser.roleIds.length === 0 ? (
                      <div className="text-[11.5px] text-slate-500">暂未分配组织角色</div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {roles
                          .filter((r) => inspectedUser.roleIds.includes(r.id))
                          .map((role) => {
                            const busy = savingInlineRoleId === role.id;
                            const isHighPriv =
                              role.dataScope === 'ALL' || role.name.includes('总经理');
                            const locked =
                              isProtectedAdminUser(inspectedUser) &&
                              (role.code.toLowerCase().includes('gm') ||
                                role.name.includes('总经理'));
                            return (
                              <span
                                key={role.id}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-[#EEF3FF] py-1 pl-2.5 pr-2 text-xs font-medium text-[#1D46B8]"
                              >
                                {isHighPriv && (
                                  <ShieldAlert className="h-3 w-3 shrink-0 text-[#DC2626]/80" />
                                )}
                                <span className="break-all">{role.name}</span>
                                {!locked && inspectedUser.status !== 'resigned' && (
                                  <button
                                    type="button"
                                    disabled={Boolean(savingInlineRoleId)}
                                    aria-busy={busy}
                                    onClick={() =>
                                      void handleToggleInlineRole(inspectedUser, role.id)
                                    }
                                    className="shrink-0 rounded-full p-0.5 text-[#1D46B8]/80 transition hover:text-[#DC2626] disabled:opacity-60"
                                    aria-label={`移除${role.name}`}
                                  >
                                    {busy ? <LoaderCircle className="h-3.5 w-3.5 motion-safe:animate-spin" /> : <X className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                              </span>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  {/* 汇报关系 */}
                  <div className="py-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-semibold text-slate-700">汇报关系</span>
                      <span className="tabular-nums text-[11px] text-slate-500">
                        直属下级 {inspectedDirectReports.length} 人
                      </span>
                    </div>
                    <div className="space-y-1">
                      {inspectedManager ? (
                        <button
                          type="button"
                          onClick={() => setInspectedUserId(inspectedManager.id)}
                          className="group/rc flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-left transition hover:bg-[#F8FAFC]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="w-7 shrink-0 text-[10.5px] font-medium text-slate-500">
                              上级
                            </span>
                            <AvatarChip name={inspectedManager.name} size="sm" />
                            <span className="truncate font-medium text-slate-700 group-hover/rc:text-[#2356D8]">
                              {inspectedManager.name}
                            </span>
                            <span className="truncate text-[11px] text-slate-500">
                              {inspectedManager.title}
                            </span>
                          </div>
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover/rc:text-[#2356D8]" />
                        </button>
                      ) : (
                        <div className="px-1.5 py-0.5 text-[11px] text-slate-500">
                          {inspectedUser.managerName || '无直属上级'}
                        </div>
                      )}

                      <div className="relative ml-4 border-l border-[#CBD5E1] pl-3.5 pt-1">
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-4 h-px w-3 bg-[#CBD5E1]"
                        />
                        <div className="flex items-center gap-2 rounded-lg bg-[#EEF3FF]/80 px-2 py-1.5">
                          <AvatarChip name={inspectedUser.name} size="sm" />
                          <span className="min-w-0 break-all font-semibold text-[#1D46B8]">{inspectedUser.name}</span>
                          <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                            当前
                          </span>
                        </div>

                        {inspectedDirectReports.length > 0 ? (
                          <div className="relative ml-3 mt-1 space-y-0.5 border-l border-[#CBD5E1] pl-3">
                            {inspectedDirectReports.map((rep) => (
                              <button
                                key={rep.id}
                                type="button"
                                onClick={() => setInspectedUserId(rep.id)}
                                className="group/rp relative flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-left transition hover:bg-[#F8FAFC]"
                              >
                                <span
                                  aria-hidden="true"
                                  className="absolute -left-3 top-1/2 h-px w-2.5 bg-[#CBD5E1]"
                                />
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <AvatarChip name={rep.name} size="sm" />
                                  <span className="truncate font-medium text-slate-700 group-hover/rp:text-[#2356D8]">
                                    {rep.name}
                                  </span>
                                  <span className="truncate text-[11px] text-slate-500">
                                    {rep.title}
                                  </span>
                                </div>
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover/rp:text-[#2356D8]" />
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="ml-4 mt-1 text-[11px] text-slate-500">暂无直属下级</div>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>

                {/* Footer: 账号启停开关 & 离职/复职 */}
                <div className="flex shrink-0 items-center justify-between border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 text-xs">
                  {inspectedUser.status === 'resigned' ? (
                    <>
                      <span className="text-slate-500">已移入离职名录</span>
                      <button
                        type="button"
                        disabled={Boolean(statusBusyId)}
                        onClick={() => void changeStatus(inspectedUser)}
                        className="oa-btn-brand h-7 px-3 text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{statusBusyId === inspectedUser.id ? '恢复中…' : '恢复在职'}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="inline-flex items-center gap-2">
                        <SpringSwitch
                          checked={inspectedUser.status === 'active'}
                          disabled={isProtectedAdminUser(inspectedUser) || Boolean(statusBusyId)}
                          onChange={() => void changeStatus(inspectedUser)}
                          ariaLabel={`${inspectedUser.name}账号启停`}
                        />
                        <span className="font-medium text-slate-700">
                          {statusBusyId === inspectedUser.id ? '处理中…' : inspectedUser.status === 'active' ? '账号已启用' : '账号已停用'}
                        </span>
                      </div>
                      {isProtectedAdminUser(inspectedUser) ? (
                        <span className="text-[11px] text-slate-500">账号受保护</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenResignConfirm(inspectedUser)}
                          className="rounded-md px-2 py-1 font-semibold text-[#DC2626] transition hover:bg-rose-50"
                        >
                          办理离职
                        </button>
                      )}
                    </>
                  )}
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        <Drawer
          open={mobileDeptDrawerOpen}
          onClose={() => setMobileDeptDrawerOpen(false)}
          title="选择部门"
          widthClass="max-w-sm"
          allowFullscreen={false}
          bodyClassName="!p-0"
        >
          {renderDeptTree(true)}
        </Drawer>
      </div>
    </div>
  );
};
