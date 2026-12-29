import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Dropdown, Empty, Popconfirm, Popover, Select, Tooltip } from 'antd';
import { copyTextToClipboard } from '@/utils/clipboard';
import type { MenuProps } from 'antd';
import {
  ArrowLeftRight,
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
  Plus,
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
import {
  DeptTreePanel,
  DeptTreeSelect,
  HighlightMatchText,
} from '@/components/ui/OrgEnterprisePickers';
import {
  ActionPill,
  AvatarChip,
  SearchPillInput,
  SegmentedTabs,
  getAvatarTone,
} from '@/components/ui/StripeKit';
import {
  DATA_SCOPE_META,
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
  onRestoreResigned: (user: OrgUserItem) => Promise<void>;
  onQuickUpdateUserRoles: (user: OrgUserItem, nextRoleIds: string[]) => Promise<void>;
  onBatchMoveDept: (userIds: string[], deptId: string) => Promise<void>;
  onBatchAssignRoles: (userIds: string[], roleIds: string[]) => Promise<void>;
  onBatchDisable: (userIds: string[]) => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

type SortKey = 'name' | 'deptName' | 'managerName' | 'primaryRole' | 'status';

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
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [inspectedUserId, setInspectedUserId] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  // Batch dock popover states
  const [batchDeptOpen, setBatchDeptOpen] = useState(false);
  const [batchDeptTarget, setBatchDeptTarget] = useState<string | null>(null);
  const [batchRoleOpen, setBatchRoleOpen] = useState(false);
  const [batchRoleTargets, setBatchRoleTargets] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [savingInlineRoleId, setSavingInlineRoleId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [mobileDeptDrawerOpen, setMobileDeptDrawerOpen] = useState(false);
  const [deptRailCollapsed, setDeptRailCollapsed] = useState(false);
  const lastSelectedIdRef = useRef<string | null>(null);

  const triggerCopy = async (key: string, text: string, msg: string) => {
    const ok = await copyTextToClipboard(text);
    if (!ok) {
      onNotify('复制失败，请手动选中复制', 'warning');
      return;
    }
    setCopiedKey(key);
    onNotify(msg, 'info');
    window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur));
    }, 1400);
  };

  const userById = useMemo(() => new Map(allUsers.map((u) => [u.id, u])), [allUsers]);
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
    if (!inspectedUser?.id) return;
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
  }, [inspectedUser?.id, orgMode]);

  const deptBreadcrumb = useMemo(() => {
    if (!selectedDeptId) return [];
    return getDeptPathNames(depts, selectedDeptId);
  }, [depts, selectedDeptId]);

  const sortedUsers = useMemo(() => {
    const list = [...filteredUsers];
    list.sort((a, b) => {
      const av = (a[sortKey] || '').toString();
      const bv = (b[sortKey] || '').toString();
      const cmp = av.localeCompare(bv, 'zh-CN');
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

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const toggleSelectRow = (id: string, shiftKey = false) => {
    if (shiftKey && lastSelectedIdRef.current && lastSelectedIdRef.current !== id) {
      const a = pagedUsers.findIndex((u) => u.id === lastSelectedIdRef.current);
      const b = pagedUsers.findIndex((u) => u.id === id);
      if (a !== -1 && b !== -1) {
        const [start, end] = a < b ? [a, b] : [b, a];
        const rangeIds = pagedUsers.slice(start, end + 1).map((u) => u.id);
        setSelectedUserIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
        lastSelectedIdRef.current = id;
        return;
      }
    }
    lastSelectedIdRef.current = id;
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // 成员 360 抽屉上下切人与 Esc 快捷键
  const inspectedIndex = useMemo(
    () => (inspectedUserId ? sortedUsers.findIndex((u) => u.id === inspectedUserId) : -1),
    [inspectedUserId, sortedUsers]
  );

  const stepInspectedUser = (delta: -1 | 1) => {
    if (sortedUsers.length === 0 || inspectedIndex < 0) return;
    const nextIdx = (inspectedIndex + delta + sortedUsers.length) % sortedUsers.length;
    setInspectedUserId(sortedUsers[nextIdx].id);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.closest('.ant-select'));
      if (e.key === 'Escape') {
        if (inspectedUserId) {
          setInspectedUserId(null);
        } else if (selectedUserIds.length > 0) {
          setSelectedUserIds([]);
        }
        return;
      }
      if (!inspectedUserId || inEditable) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepInspectedUser(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepInspectedUser(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedUserId, selectedUserIds.length, sortedUsers, inspectedIndex]);

  const toggleSelectPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(pagedUsers.map((u) => u.id));
      setSelectedUserIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      const merged = new Set(selectedUserIds);
      pagedUsers.forEach((u) => merged.add(u.id));
      setSelectedUserIds(Array.from(merged));
    }
  };

  const handleConfirmBatchDept = async () => {
    if (!batchDeptTarget || selectedUserIds.length === 0) return;
    setBatchBusy(true);
    try {
      await onBatchMoveDept(selectedUserIds, batchDeptTarget);
      setBatchDeptOpen(false);
      setBatchDeptTarget(null);
      setSelectedUserIds([]);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleConfirmBatchRoles = async () => {
    if (batchRoleTargets.length === 0 || selectedUserIds.length === 0) return;
    setBatchBusy(true);
    try {
      await onBatchAssignRoles(selectedUserIds, batchRoleTargets);
      setBatchRoleOpen(false);
      setBatchRoleTargets([]);
      setSelectedUserIds([]);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleConfirmBatchDisable = async () => {
    if (selectedUserIds.length === 0) return;
    setBatchBusy(true);
    try {
      await onBatchDisable(selectedUserIds);
      setSelectedUserIds([]);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleToggleInlineRole = async (target: OrgUserItem, roleId: string) => {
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
          label: '完整编辑 / 调岗',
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
          disabled: protectedAdmin,
          onClick: () => void onToggleUserStatus(record, record.status !== 'active'),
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

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[#F7F9FC] md:bg-white">
      {/* 左侧全出血细线组织架构树（平板 200px 可折叠 / 桌面 260px 常驻） */}
      {!deptRailCollapsed && (
        <div className="hidden w-[200px] shrink-0 flex-col overflow-hidden border-r border-[#E2E8F0] bg-[#FAFBFD]/70 md:flex lg:w-[208px] xl:w-[260px]">
          <DeptTreePanel
            depts={depts}
            selectedDeptId={selectedDeptId}
            onSelect={(id) => {
              onSelectDept(id);
              setPage(1);
              setSelectedUserIds([]);
            }}
            totalMemberCount={activeGroupCount}
            loading={loading && depts.length === 0}
            editable
            className="!bg-transparent"
            onAddDept={onAddDept}
            onEditDept={onEditDept}
            onDeleteDept={onDeleteDept}
            onMoveSort={onMoveDeptSort}
            onDropDept={onDropDept}
          />
        </div>
      )}

      {/* 右侧主区：手机端顶部部门选择条 + 黄金双行工具条 + 商业卡片流 / 平板桌面精简表格 */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#F7F9FC] md:bg-white">
        {/* 手机端顶部当前部门选择栏（点击滑出完整部门树抽屉） */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white px-3 py-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileDeptDrawerOpen(true)}
            className="flex min-h-[38px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] px-3 py-1.5 text-left transition active:scale-[0.99] hover:border-[#93B4FD]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8]">
                <Building2 className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold text-slate-900">
                  {selectedDept ? selectedDept.name : '全部部门'}
                </span>
                <span className="block truncate text-[10.5px] tabular-nums text-slate-400">
                  {selectedDept
                    ? `${deptBreadcrumb.length > 1 ? `${deptBreadcrumb[deptBreadcrumb.length - 2]} › ` : ''}${sortedUsers.length} 人`
                    : `共 ${activeGroupCount} 位在职成员`}
                </span>
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[#2356D8]">
              <span>切换</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </span>
          </button>

          {selectedDept && (
            <button
              type="button"
              onClick={onToggleIncludeSubDept}
              className={`min-h-[38px] shrink-0 rounded-xl px-2.5 text-[11px] font-semibold transition ${
                includeSubDept
                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                  : 'border border-[#DCE3EE] bg-white text-slate-600'
              }`}
            >
              {includeSubDept ? '含下级' : '仅本级'}
            </button>
          )}
        </div>

        {/* 手机端黄金双行工具条 */}
        <div className="shrink-0 space-y-2 border-b border-[#E2E8F0] bg-white px-3 py-2.5 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={empKeyword}
              onChange={(v) => {
                onChangeEmpKeyword(v);
                setPage(1);
              }}
              placeholder="搜姓名 / 账号"
              widthClass="flex-1 min-w-0"
            />
            <button
              type="button"
              onClick={() => onOpenHandover()}
              className="oa-btn-soft h-9 shrink-0 px-2.5 text-xs"
              title="工作交接"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-slate-500" />
              <span>交接</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenUserDrawer(null)}
              className="oa-btn-brand h-9 shrink-0 px-3 text-xs"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>新建</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {orgMode && onChangeOrgMode && (
              <SegmentedTabs
                layoutId="admin-org-mode-tab-mobile"
                value={orgMode}
                onChange={(v) => {
                  onChangeOrgMode(v as OrgMode);
                  setPage(1);
                  setSelectedUserIds([]);
                  setInspectedUserId(null);
                }}
                options={[
                  { value: 'distributor', label: distributorLabel.replace(/业务体系$/, '架构') || '总代架构' },
                  { value: 'reseller', label: resellerLabel.replace(/业务体系$/, '架构') || '代理商架构' },
                ]}
              />
            )}
            <SegmentedTabs
              layoutId="admin-org-emp-tab-mobile"
              value={empTab}
              onChange={(v) => {
                onChangeEmpTab(v as 'active' | 'resigned');
                setPage(1);
                setSelectedUserIds([]);
              }}
              options={[
                { value: 'active', label: '在职', count: activeGroupCount },
                { value: 'resigned', label: '离职', count: resignedCount },
              ]}
            />
            {onOpenSharingPolicy && (
              <button
                type="button"
                onClick={onOpenSharingPolicy}
                className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FF]"
              >
                <Share2 className="h-3 w-3" />
                <span>共享配置</span>
              </button>
            )}
            {selectedDept && (
              <button
                type="button"
                onClick={() => {
                  onSelectDept(null);
                  setPage(1);
                }}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[#F3F6FA] px-2.5 text-[11px] font-medium text-slate-600"
              >
                <X className="h-3 w-3" />
                <span>全部部门</span>
              </button>
            )}
          </div>
        </div>

        {/* 平板与桌面端自适应单行命令条（窄屏优雅换行防裁切） */}
        <div className="hidden min-h-[48px] shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white px-4 py-1.5 md:flex xl:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <RailCollapseButton
              collapsed={deptRailCollapsed}
              onToggle={() => setDeptRailCollapsed((v) => !v)}
              label="部门树"
            />

            {orgMode && onChangeOrgMode && (
              <SegmentedTabs
                layoutId="admin-org-mode-tab"
                value={orgMode}
                onChange={(v) => {
                  onChangeOrgMode(v as OrgMode);
                  setPage(1);
                  setSelectedUserIds([]);
                  setInspectedUserId(null);
                }}
                options={[
                  {
                    value: 'distributor',
                    label: distributorLabel.replace(/业务体系$/, '架构') || '总代架构',
                  },
                  {
                    value: 'reseller',
                    label: resellerLabel.replace(/业务体系$/, '架构') || '代理商架构',
                  },
                ]}
              />
            )}

            <SegmentedTabs
              layoutId="admin-org-emp-tab"
              value={empTab}
              onChange={(v) => {
                onChangeEmpTab(v as 'active' | 'resigned');
                setPage(1);
                setSelectedUserIds([]);
              }}
              options={[
                { value: 'active', label: '在职', count: activeGroupCount },
                { value: 'resigned', label: '离职', count: resignedCount },
              ]}
            />

            {/* 部门面包屑上下文胶囊 */}
            {selectedDept && (
              <div className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-[#EEF3FF] py-0.5 pl-2.5 pr-1.5 text-xs font-medium text-[#1D46B8]">
                <Building2 className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                <span className="max-w-[120px] truncate xl:max-w-[200px]" title={deptBreadcrumb.join(' › ')}>
                  {deptBreadcrumb.length > 1
                    ? `${deptBreadcrumb[deptBreadcrumb.length - 2]} › ${selectedDept.name}`
                    : selectedDept.name}
                </span>
                {selectedDept.leaderName && (
                  <span className="hidden items-center gap-1 text-[11px] font-normal text-slate-600 xl:inline-flex">
                    · {selectedDept.leaderName}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onToggleIncludeSubDept}
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold transition ${
                    includeSubDept
                      ? 'bg-[#2356D8] text-white'
                      : 'bg-white text-slate-600 hover:text-slate-900'
                  }`}
                  title="切换是否包含下级部门成员"
                >
                  {includeSubDept ? '含下级' : '仅本级'}
                </button>
                <button
                  type="button"
                  onClick={() => onEditDept(selectedDept)}
                  className="hidden h-5 w-5 items-center justify-center rounded-full text-[#1D46B8]/70 transition hover:bg-white hover:text-[#2356D8] xl:flex"
                  title="编辑当前部门"
                  aria-label="编辑当前部门"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectDept(null);
                    setPage(1);
                  }}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[#1D46B8]/70 transition hover:bg-white hover:text-[#1D46B8]"
                  aria-label="清除部门筛选"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 xl:gap-2">
            <SearchPillInput
              value={empKeyword}
              onChange={(v) => {
                onChangeEmpKeyword(v);
                setPage(1);
              }}
              placeholder="搜姓名 / 账号"
              widthClass="w-32 lg:w-36 xl:w-44"
            />
            {onOpenSharingPolicy && (
              <button
                type="button"
                onClick={onOpenSharingPolicy}
                className="oa-btn-soft h-8 whitespace-nowrap px-2 text-xs xl:px-2.5"
                title="双组织与主数据共享配置"
                aria-label="双组织与主数据共享配置"
              >
                <Share2 className="h-3.5 w-3.5 text-[#2356D8]" />
                <span className="hidden xl:inline">数据共享配置</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenHandover()}
              className="oa-btn-soft h-8 whitespace-nowrap px-2 text-xs xl:px-2.5"
              title="工作交接"
              aria-label="工作交接"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden lg:inline">工作交接</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenUserDrawer(null)}
              className="oa-btn-brand h-8 px-2.5 text-xs xl:px-3.5"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>新建成员</span>
            </button>
          </div>
        </div>

        {/* 手机端商业卡片流 + 平板桌面高密度表格 */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F7F9FC] md:bg-white">
          <div className="sidebar-scroll flex-1 overflow-auto pb-4 md:pb-2">
            {pagedUsers.length === 0 && !loading ? (
              <div className="flex h-full min-h-[260px] items-center justify-center py-10">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    <div className="space-y-2">
                      <div className="text-xs text-slate-500">暂无匹配成员</div>
                      {(empKeyword || selectedDeptId) && (
                        <button
                          type="button"
                          onClick={() => {
                            onChangeEmpKeyword('');
                            onSelectDept(null);
                          }}
                          className="oa-btn-subtle h-8 px-3 text-xs"
                        >
                          清空筛选
                        </button>
                      )}
                    </div>
                  }
                />
              </div>
            ) : (
              <>
                {/* Mobile Commercial Cards (<768px) */}
                <div className="space-y-2.5 p-3 md:hidden">
                  {pagedUsers.map((record) => {
                    const checked = selectedIdSet.has(record.id);
                    const protectedAdmin = isProtectedAdminUser(record);
                    const isDisabledRow = record.status === 'disabled';
                    const primaryRole = record.roleNames[0];
                    const extraRoles = record.roleNames.slice(1);
                    const dotColor =
                      record.status === 'active'
                        ? 'bg-[#0F8A5F]'
                        : isDisabledRow
                        ? 'bg-slate-400'
                        : 'bg-[#DC2626]';

                    return (
                      <div
                        key={record.id}
                        onClick={() => setInspectedUserId(record.id)}
                        className={`rounded-xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-[0.995] ${
                          checked ? 'border-[#93B4FD] bg-[#F8FAFF]' : 'border-[#E2E8F0]'
                        } ${isDisabledRow ? 'opacity-70' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="flex h-8 w-8 -ml-1.5 shrink-0 items-center justify-center"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelectRow(record.id, e.shiftKey);
                              }}
                            >
                              <CraftCheckbox
                                checked={checked}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelectRow(record.id, e.shiftKey);
                                }}
                                ariaLabel={`选择${record.name}`}
                              />
                            </span>
                            <div className="relative shrink-0">
                              <span
                                className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold ${
                                  isDisabledRow
                                    ? 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
                                    : getAvatarTone(record.name)
                                }`}
                              >
                                {record.name.slice(0, 1)}
                              </span>
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${dotColor}`}
                              />
                            </div>
                            <div className="min-w-0 leading-tight">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[13.5px] font-semibold text-slate-900">
                                  <HighlightMatchText text={record.name} query={empKeyword} />
                                </span>
                                {protectedAdmin && (
                                  <span className="shrink-0 whitespace-nowrap rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#1D46B8]">
                                    超管
                                  </span>
                                )}
                                {(record.isConcurrentPosting ||
                                  (record.concurrentOrgModes && record.concurrentOrgModes.length > 1)) && (
                                  <span className="shrink-0 whitespace-nowrap rounded bg-cyan-50 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#0E7490] ring-1 ring-inset ring-cyan-200/70">
                                    兼岗
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                                @{record.username}
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0">
                            {record.status === 'active' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-[#0F8A5F]">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
                                在职
                              </span>
                            ) : record.status === 'disabled' ? (
                              <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                                已停用
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-[#DC2626]">
                                离职
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-xs">
                          <div className="min-w-0">
                            <div className="text-[10.5px] text-slate-400">部门与岗位</div>
                            <div className="mt-0.5 truncate font-medium text-slate-800">
                              {record.deptName}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              {record.title || record.primaryRole || '职员'}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[10.5px] text-slate-400">组织角色与手机</div>
                            <div className="mt-0.5 flex items-center gap-1">
                              <span className="truncate font-medium text-slate-800">
                                {primaryRole || '未分配'}
                              </span>
                              {extraRoles.length > 0 && (
                                <span className="shrink-0 rounded bg-[#EEF3FF] px-1 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8]">
                                  +{extraRoles.length}
                                </span>
                              )}
                            </div>
                            <div className="truncate font-mono text-[11px] tabular-nums text-slate-500">
                              {record.phone || '—'}
                            </div>
                          </div>
                        </div>

                        <div
                          className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="min-w-0 truncate text-[11px] text-slate-400">
                            {record.managerName ? `直属上级：${record.managerName}` : '最高层级'}
                          </div>
                          {record.status === 'resigned' ? (
                            <div className="flex shrink-0 items-center gap-1.5">
                              <ActionPill
                                className="min-h-[34px] !px-3"
                                onClick={() => void onRestoreResigned(record)}
                              >
                                恢复在职
                              </ActionPill>
                              <ActionPill
                                variant="neutral"
                                className="min-h-[34px] !px-3"
                                onClick={() => onOpenHandover([record])}
                              >
                                交接
                              </ActionPill>
                            </div>
                          ) : (
                            <div className="flex shrink-0 items-center gap-1.5">
                              <ActionPill
                                className="min-h-[34px] !px-3"
                                onClick={() => setInspectedUserId(record.id)}
                              >
                                详情
                              </ActionPill>
                              <ActionPill
                                variant="neutral"
                                className="min-h-[34px] !px-3"
                                onClick={() => onOpenHandover([record])}
                              >
                                交接
                              </ActionPill>
                              <Dropdown
                                menu={buildRowMoreMenu(record)}
                                trigger={['click']}
                                placement="bottomRight"
                              >
                                <button
                                  type="button"
                                  className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border border-[#DCE3EE] bg-white text-slate-500 transition hover:border-[#93B4FD] hover:text-[#2356D8]"
                                  aria-label="更多操作"
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </button>
                              </Dropdown>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Tablet & Desktop Table (>=768px) */}
                <table className="oa-table hidden w-full text-xs md:table">
                <thead>
                  <tr>
                    <th className="w-8 py-2.5 pl-3.5 pr-1">
                      <CraftCheckbox
                        checked={allPageSelected}
                        indeterminate={somePageSelected}
                        onClick={() => toggleSelectPage()}
                        ariaLabel="全选当前页成员"
                      />
                    </th>
                    <th className="py-2.5 px-2">
                      <button
                        type="button"
                        onClick={() => toggleSort('name')}
                        className={`group/th inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-900 ${
                          sortKey === 'name' ? 'text-slate-800' : ''
                        }`}
                      >
                        <span>成员</span>
                        <ArrowUpDown
                          className={`h-3 w-3 transition-opacity ${
                            sortKey === 'name'
                              ? 'text-[#2356D8] opacity-100'
                              : 'opacity-0 group-hover/th:opacity-55'
                          }`}
                        />
                      </button>
                    </th>
                    <th className="py-2.5 px-2">
                      <button
                        type="button"
                        onClick={() => toggleSort('deptName')}
                        className={`group/th inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-900 ${
                          sortKey === 'deptName' ? 'text-slate-800' : ''
                        }`}
                      >
                        <span>部门与岗位</span>
                        <ArrowUpDown
                          className={`h-3 w-3 transition-opacity ${
                            sortKey === 'deptName'
                              ? 'text-[#2356D8] opacity-100'
                              : 'opacity-0 group-hover/th:opacity-55'
                          }`}
                        />
                      </button>
                    </th>
                    <th className="hidden py-2.5 px-2 xl:table-cell">
                      <button
                        type="button"
                        onClick={() => toggleSort('managerName')}
                        className={`group/th inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-900 ${
                          sortKey === 'managerName' ? 'text-slate-800' : ''
                        }`}
                      >
                        <span>直属上级</span>
                        <ArrowUpDown
                          className={`h-3 w-3 transition-opacity ${
                            sortKey === 'managerName'
                              ? 'text-[#2356D8] opacity-100'
                              : 'opacity-0 group-hover/th:opacity-55'
                          }`}
                        />
                      </button>
                    </th>
                    <th className="hidden py-2.5 px-2 whitespace-nowrap lg:table-cell">组织角色</th>
                    <th className="hidden py-2.5 px-2 whitespace-nowrap xl:table-cell">手机</th>
                    <th className="w-16 py-2.5 px-2 whitespace-nowrap">状态</th>
                    <th className="w-[96px] py-2.5 pl-1 pr-3 text-right whitespace-nowrap xl:w-[104px] xl:pr-3.5">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedUsers.map((record) => {
                    const checked = selectedIdSet.has(record.id);
                    const focused = inspectedUserId === record.id;
                    const protectedAdmin = isProtectedAdminUser(record);
                    const isDisabledRow = record.status === 'disabled';
                    const primaryRole = record.roleNames[0];
                    const extraRoles = record.roleNames.slice(1);
                    const dotColor =
                      record.status === 'active'
                        ? 'bg-[#0F8A5F]'
                        : isDisabledRow
                        ? 'bg-slate-400'
                        : 'bg-[#DC2626]';

                    return (
                      <tr
                        key={record.id}
                        onClick={() => setInspectedUserId(record.id)}
                        className={`group cursor-pointer ${
                          focused ? 'oa-row-selected' : checked ? 'bg-[#F8FAFF]' : 'oa-row'
                        } ${isDisabledRow ? 'opacity-60' : ''}`}
                      >
                        <td
                          className="py-2.5 pl-3.5 pr-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <CraftCheckbox
                            checked={checked}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSelectRow(record.id, e.shiftKey);
                            }}
                            ariaLabel={`选择${record.name}`}
                          />
                        </td>

                        {/* 成员（去重框化：无边框等宽账号点击即复制，停用成员中性灰头像） */}
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2.5">
                            <div className="relative shrink-0">
                              <span
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold ${
                                  isDisabledRow
                                    ? 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
                                    : getAvatarTone(record.name)
                                }`}
                              >
                                {record.name.slice(0, 1)}
                              </span>
                              <span
                                title={getUserStatusLabel(record.status)}
                                className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${dotColor}`}
                              />
                            </div>
                            <div className="min-w-0 max-w-[116px] leading-tight">
                              <div className="flex items-center gap-1">
                                <span
                                  className={`truncate text-[12.5px] font-semibold ${
                                    isDisabledRow ? 'text-slate-500' : 'text-slate-900'
                                  }`}
                                >
                                  <HighlightMatchText text={record.name} query={empKeyword} />
                                </span>
                                {protectedAdmin && (
                                  <span className="shrink-0 whitespace-nowrap rounded bg-[#EEF3FF] px-1 py-0.5 text-[9.5px] font-semibold leading-none text-[#1D46B8]">
                                    超管
                                  </span>
                                )}
                                {(record.isConcurrentPosting ||
                                  (record.concurrentOrgModes && record.concurrentOrgModes.length > 1)) && (
                                  <span className="shrink-0 whitespace-nowrap rounded bg-cyan-50 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-[#0E7490] ring-1 ring-inset ring-cyan-200/70">
                                    兼岗
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  triggerCopy(
                                    `tbl-user:${record.id}`,
                                    record.username,
                                    `已复制账号 ${record.username}`
                                  );
                                }}
                                title="点击复制登录账号"
                                className={`mt-0.5 inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] transition ${
                                  copiedKey === `tbl-user:${record.id}`
                                    ? 'text-[#0F8A5F]'
                                    : 'text-slate-400 hover:text-[#2356D8]'
                                }`}
                              >
                                <span className="truncate">{record.username}</span>
                                {copiedKey === `tbl-user:${record.id}` && (
                                  <Check className="h-2.5 w-2.5 shrink-0" />
                                )}
                              </button>
                            </div>
                          </div>
                        </td>

                        {/* 部门与岗位（宽敞防裁切） */}
                        <td className="py-2.5 px-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectDept(record.deptId);
                              setPage(1);
                            }}
                            className="block max-w-[128px] truncate text-left text-[12px] font-medium text-slate-800 transition hover:text-[#2356D8] xl:max-w-[178px]"
                            title={record.deptName}
                          >
                            {record.deptName}
                          </button>
                          <div
                            className="mt-0.5 max-w-[128px] truncate text-[11px] text-slate-400 xl:max-w-[178px]"
                            title={record.title || record.primaryRole || '-'}
                          >
                            {record.title || record.primaryRole || '-'}
                          </div>
                        </td>

                        {/* 直属上级（无边框极简头像+姓名，消除胶囊杂讯） */}
                        <td className="hidden py-2.5 px-2 xl:table-cell">
                          {record.managerName ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (record.managerId) setInspectedUserId(record.managerId);
                              }}
                              className="inline-flex items-center gap-1.5 text-slate-700 transition hover:text-[#2356D8]"
                            >
                              <AvatarChip name={record.managerName} size="sm" />
                              <span className="max-w-[60px] truncate text-[12px] font-medium">
                                {record.managerName}
                              </span>
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>

                        {/* 组织角色（去重框化：纯净文字 + 轻量 +N 角标） */}
                        <td className="hidden py-2.5 px-2 lg:table-cell">
                          {primaryRole ? (
                            <div className="flex items-center gap-1.5">
                              <span
                                title={primaryRole}
                                className="max-w-[92px] truncate text-[12px] font-medium text-slate-700"
                              >
                                {primaryRole}
                              </span>
                              {extraRoles.length > 0 && (
                                <Tooltip title={extraRoles.join('、')}>
                                  <span className="inline-flex shrink-0 items-center rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8]">
                                    +{extraRoles.length}
                                  </span>
                                </Tooltip>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300">未分配</span>
                          )}
                        </td>

                        {/* 手机 */}
                        <td className="hidden py-2.5 px-2 xl:table-cell">
                          {record.phone ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerCopy(
                                  `tbl-phone:${record.id}`,
                                  record.phone,
                                  `已复制手机号 ${record.phone}`
                                );
                              }}
                              className={`inline-flex items-center gap-1 whitespace-nowrap font-mono text-[11.5px] tabular-nums transition ${
                                copiedKey === `tbl-phone:${record.id}`
                                  ? 'text-[#0F8A5F]'
                                  : 'text-slate-600 hover:text-[#2356D8]'
                              }`}
                              title="点击复制手机号"
                            >
                              <span>{record.phone}</span>
                              {copiedKey === `tbl-phone:${record.id}` && (
                                <Check className="h-3 w-3 shrink-0" />
                              )}
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>

                        {/* 状态（去重复绿胶囊：常态极简绿点+素字，异常状态突出语义） */}
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          {record.status === 'active' ? (
                            <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
                              <span>在职</span>
                            </span>
                          ) : record.status === 'disabled' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
                              已停用
                            </span>
                          ) : (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-[#DC2626]">
                                离职
                              </span>
                              {record.resignDate && (
                                <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                                  {record.resignDate}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* 轻量克制操作链接（静息无胶囊，悬停优雅显色） */}
                        <td
                          className="py-2.5 pl-1 pr-3.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {record.status === 'resigned' ? (
                            <div className="inline-flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => void onRestoreResigned(record)}
                                className="whitespace-nowrap text-[11.5px] font-semibold text-[#2356D8] hover:underline"
                              >
                                恢复
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenHandover([record])}
                                className="whitespace-nowrap text-[11.5px] font-medium text-slate-500 hover:text-slate-900"
                              >
                                交接
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setInspectedUserId(record.id)}
                                className={`whitespace-nowrap rounded-md px-1.5 py-1 text-[11.5px] font-medium transition ${
                                  focused
                                    ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                                    : 'text-[#2356D8] hover:bg-[#EEF3FF]'
                                }`}
                              >
                                详情
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenHandover([record])}
                                className="whitespace-nowrap rounded-md px-1.5 py-1 text-[11.5px] font-medium text-slate-500 transition hover:bg-[#F1F5F9] hover:text-slate-900"
                              >
                                交接
                              </button>
                              <Dropdown
                                menu={buildRowMoreMenu(record)}
                                trigger={['click']}
                                placement="bottomRight"
                              >
                                <button
                                  type="button"
                                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-[#F1F5F9] hover:text-slate-700"
                                  aria-label="更多操作"
                                >
                                  <MoreHorizontal className="h-3.5 w-3.5" />
                                </button>
                              </Dropdown>
                            </div>
                          )}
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
            className="md:hidden"
            page={safePage}
            pageSize={pageSize}
            total={sortedUsers.length}
            unitLabel="人"
            onChange={setPage}
          />

          {/* 平板与桌面端精简分页页脚 */}
          <div className="hidden flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2 text-xs text-slate-500 tabular-nums md:flex">
            <div className="flex items-center gap-3">
              <span>
                共 <strong className="font-semibold text-slate-900">{sortedUsers.length}</strong> 人
              </span>
              <span className="h-3 w-px bg-[#DCE3EE]" />
              <span>
                启用{' '}
                <strong className="font-semibold text-[#0F8A5F]">
                  {sortedUsers.filter((u) => u.status === 'active').length}
                </strong>
              </span>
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
                className="h-6 w-[86px] !px-2 text-[11.5px]"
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
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-6 rounded-md border border-[#E2E8F0] bg-white px-2 text-xs text-slate-600 transition hover:border-[#C7D8FE] hover:text-[#2356D8] disabled:opacity-40"
                >
                  上一页
                </button>
                <span className="px-1.5 font-medium text-slate-700">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-6 rounded-md border border-[#E2E8F0] bg-white px-2 text-xs text-slate-600 transition hover:border-[#C7D8FE] hover:text-[#2356D8] disabled:opacity-40"
                >
                  下一页
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 底部悬浮批量指令坞（Linear / Stripe 标志性组件） */}
        <AnimatePresence>
          {selectedUserIds.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 18, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 480, damping: 34 }}
              className="pointer-events-none fixed bottom-16 left-0 right-0 z-30 flex justify-center px-3 md:absolute md:bottom-12 md:z-20 md:px-4"
            >
              <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-slate-700/80 bg-[#0F172A]/95 px-2.5 py-2 text-xs text-white shadow-[0_18px_42px_rgba(15,23,42,0.34),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md md:gap-1.5 md:px-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#2356D8] px-2.5 py-0.5 font-semibold tabular-nums">
                  <Users className="h-3 w-3" />
                  已选 {selectedUserIds.length} 人
                </span>
                <span className="mx-1 h-4 w-px bg-slate-700" />

                <Popover
                  open={batchDeptOpen}
                  onOpenChange={setBatchDeptOpen}
                  trigger="click"
                  placement="top"
                  content={
                    <div className="w-64 space-y-2.5 p-1 text-xs">
                      <div className="font-semibold text-slate-800">
                        将 {selectedUserIds.length} 名成员调整至目标部门
                      </div>
                      <DeptTreeSelect
                        depts={depts}
                        value={batchDeptTarget}
                        onChange={(v) => setBatchDeptTarget(typeof v === 'string' ? v : null)}
                        placeholder="选择目标部门"
                        size="small"
                      />
                      <div className="flex justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setBatchDeptOpen(false)}
                          className="oa-btn-ghost h-7 px-2.5 text-xs"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={!batchDeptTarget || batchBusy}
                          onClick={() => void handleConfirmBatchDept()}
                          className="oa-btn-brand h-7 px-3 text-xs"
                        >
                          {batchBusy ? '处理中...' : '确认调岗'}
                        </button>
                      </div>
                    </div>
                  }
                >
                  <button
                    type="button"
                    disabled={batchBusy}
                    className="whitespace-nowrap rounded-lg px-2.5 py-1 font-medium text-slate-100 transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    批量调部门
                  </button>
                </Popover>

                <Popover
                  open={batchRoleOpen}
                  onOpenChange={setBatchRoleOpen}
                  trigger="click"
                  placement="top"
                  content={
                    <div className="w-72 space-y-2.5 p-1 text-xs">
                      <div className="font-semibold text-slate-800">
                        为 {selectedUserIds.length} 名成员批量设置角色
                      </div>
                      <Select
                        mode="multiple"
                        size="small"
                        className="w-full"
                        value={batchRoleTargets}
                        onChange={setBatchRoleTargets}
                        placeholder="选择要分配的组织角色"
                        options={roles.map((r) => ({
                          value: r.id,
                          label: `${r.name} · ${DATA_SCOPE_META[r.dataScope].label}`,
                        }))}
                      />
                      <div className="flex justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setBatchRoleOpen(false)}
                          className="oa-btn-ghost h-7 px-2.5 text-xs"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={batchRoleTargets.length === 0 || batchBusy}
                          onClick={() => void handleConfirmBatchRoles()}
                          className="oa-btn-brand h-7 px-3 text-xs"
                        >
                          {batchBusy ? '处理中...' : '确认分配'}
                        </button>
                      </div>
                    </div>
                  }
                >
                  <button
                    type="button"
                    disabled={batchBusy}
                    className="whitespace-nowrap rounded-lg px-2.5 py-1 font-medium text-slate-100 transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    批量改角色
                  </button>
                </Popover>

                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => {
                    const picked = selectedUserIds
                      .map((id) => userById.get(id))
                      .filter(Boolean) as OrgUserItem[];
                    onOpenHandover(picked);
                  }}
                  className="whitespace-nowrap rounded-lg px-2.5 py-1 font-medium text-slate-100 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  批量交接
                </button>

                {empTab === 'active' && (
                  <Popconfirm
                    title={`确认批量停用所选 ${selectedUserIds.length} 个账号？`}
                    description="停用后成员将无法登录，超管账号会自动跳过"
                    okText="确认停用"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => void handleConfirmBatchDisable()}
                  >
                    <button
                      type="button"
                      disabled={batchBusy}
                      className="whitespace-nowrap rounded-lg px-2.5 py-1 font-medium text-rose-300 transition hover:bg-rose-950/60 hover:text-rose-200 disabled:opacity-50"
                    >
                      批量停用
                    </button>
                  </Popconfirm>
                )}

                <span className="mx-0.5 h-4 w-px bg-slate-700" />
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => setSelectedUserIds([])}
                  className="whitespace-nowrap rounded-lg px-2 py-1 text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
                >
                  取消
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 右侧成员 360 快捷侧滑检查器（含柔和遮罩层 + 无框嵌套 + L 型树连线） */}
        <AnimatePresence>
          {inspectedUser && (
            <>
              <motion.div
                key="member-360-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setInspectedUserId(null)}
                className="fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-[1.5px] md:absolute md:z-20 md:bg-slate-900/12 md:backdrop-blur-[1px]"
              />
              <motion.aside
                key="member-360-inspector"
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 24 }}
                transition={{ type: 'spring', stiffness: 460, damping: 38 }}
                className="fixed inset-0 z-50 flex w-full flex-col overflow-hidden bg-white shadow-[-12px_0_40px_rgba(15,23,42,0.12)] md:absolute md:inset-y-0 md:left-auto md:right-0 md:z-30 md:w-[392px] md:max-w-full md:border-l md:border-[#CBD5E1]"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="relative shrink-0">
                      <span
                        className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold ${
                          inspectedUser.status === 'disabled'
                            ? 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
                            : getAvatarTone(inspectedUser.name)
                        }`}
                      >
                        {inspectedUser.name.slice(0, 1)}
                      </span>
                      <span
                        className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                          inspectedUser.status === 'active'
                            ? 'bg-[#0F8A5F]'
                            : inspectedUser.status === 'disabled'
                            ? 'bg-slate-400'
                            : 'bg-[#DC2626]'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[14.5px] font-semibold text-slate-900">
                          {inspectedUser.name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                            inspectedUser.status === 'active'
                              ? 'text-[#0F8A5F]'
                              : inspectedUser.status === 'disabled'
                              ? 'text-slate-400'
                              : 'text-[#DC2626]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              inspectedUser.status === 'active'
                                ? 'bg-[#0F8A5F]'
                                : inspectedUser.status === 'disabled'
                                ? 'bg-slate-400'
                                : 'bg-[#DC2626]'
                            }`}
                          />
                          {getUserStatusLabel(inspectedUser.status)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-slate-500">
                        <span className="font-mono text-slate-400">{inspectedUser.username}</span>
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
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-[#EDF2F7] hover:text-slate-700"
                            aria-label="上一位成员"
                          >
                            <ChevronUp className="h-4 w-4" />
                          </button>
                        </Tooltip>
                        <Tooltip title="下一位成员 (↓)">
                          <button
                            type="button"
                            onClick={() => stepInspectedUser(1)}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-[#EDF2F7] hover:text-slate-700"
                            aria-label="下一位成员"
                          >
                            <ChevronDown className="h-4 w-4" />
                          </button>
                        </Tooltip>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setInspectedUserId(null)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-[#EDF2F7] hover:text-slate-700"
                      aria-label="关闭成员详情"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* 单层细分割线快捷操作条（无盒子套盒子） */}
                <div className="grid grid-cols-4 divide-x divide-[#EDF2F7] border-b border-[#EDF2F7] bg-white text-[11px]">
                  <button
                    type="button"
                    onClick={() => onOpenUserDrawer(inspectedUser)}
                    className="flex flex-col items-center justify-center gap-1 py-2.5 font-medium text-slate-700 transition hover:bg-[#EEF3FF]/65 hover:text-[#1D46B8]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>编辑调岗</span>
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

                {/* Body（单层清爽分割线 + 切换成员丝滑淡入） */}
                <motion.div
                  key={inspectedUser.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                  className="sidebar-scroll flex-1 divide-y divide-[#EDF2F7] overflow-y-auto px-4 text-xs"
                >
                  {/* 汇报链关系（带连续 L 型连线） */}
                  <div className="py-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-semibold text-slate-700">汇报链关系</span>
                      <span className="tabular-nums text-[11px] text-slate-400">
                        直属下属 {inspectedDirectReports.length} 人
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
                            <span className="w-7 shrink-0 text-[10.5px] font-medium text-slate-400">
                              上级
                            </span>
                            <AvatarChip name={inspectedManager.name} size="sm" />
                            <span className="truncate font-medium text-slate-700 group-hover/rc:text-[#2356D8]">
                              {inspectedManager.name}
                            </span>
                            <span className="truncate text-[11px] text-slate-400">
                              {inspectedManager.title}
                            </span>
                          </div>
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover/rc:text-[#2356D8]" />
                        </button>
                      ) : (
                        <div className="px-1.5 py-0.5 text-[11px] text-slate-400">
                          无直属上级（最高层级）
                        </div>
                      )}

                      <div className="relative ml-4 border-l border-[#CBD5E1] pl-3.5 pt-1">
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-4 h-px w-3 bg-[#CBD5E1]"
                        />
                        <div className="flex items-center gap-2 rounded-lg bg-[#EEF3FF]/80 px-2 py-1.5">
                          <AvatarChip name={inspectedUser.name} size="sm" />
                          <span className="font-semibold text-[#1D46B8]">{inspectedUser.name}</span>
                          <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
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
                                  <span className="truncate text-[11px] text-slate-400">
                                    {rep.title}
                                  </span>
                                </div>
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover/rp:text-[#2356D8]" />
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="ml-4 mt-1 text-[11px] text-slate-400">暂无直属下级</div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 基本归属与联系信息（手机与邮箱统一一键复制） */}
                  <div className="space-y-2 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="shrink-0 text-slate-400">组织路径</span>
                      <span
                        className="truncate font-medium text-slate-800"
                        title={getDeptPathNames(depts, inspectedUser.deptId).join(' › ')}
                      >
                        {getDeptPathNames(depts, inspectedUser.deptId).join(' › ') ||
                          inspectedUser.deptName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Phone className="h-3 w-3" />
                        手机
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!inspectedUser.phone) return;
                          triggerCopy(`d360-phone:${inspectedUser.id}`, inspectedUser.phone, '已复制手机号');
                        }}
                        className={`inline-flex items-center gap-1 font-mono tabular-nums transition ${
                          copiedKey === `d360-phone:${inspectedUser.id}`
                            ? 'text-[#0F8A5F]'
                            : 'text-slate-700 hover:text-[#2356D8]'
                        }`}
                      >
                        <span>{inspectedUser.phone || '—'}</span>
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
                        <span className="inline-flex items-center gap-1 text-slate-400">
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
                          <span className="truncate">{inspectedUser.email}</span>
                          {copiedKey === `d360-email:${inspectedUser.id}` ? (
                            <Check className="h-3 w-3 shrink-0" />
                          ) : (
                            <Copy className="h-3 w-3 shrink-0 opacity-50" />
                          )}
                        </button>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">数据视野</span>
                      <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                        {DATA_SCOPE_META[inspectedUser.dataScope]?.label || '默认'}
                      </span>
                    </div>
                  </div>

                  {/* 跨组织兼岗任职概览 */}
                  {inspectedPostings.length > 1 && (
                    <div className="py-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                          <Building2 className="h-3.5 w-3.5 text-[#0E7490]" />
                          <span>跨组织兼岗</span>
                        </span>
                        <span className="tabular-nums text-[11px] text-slate-400">
                          {inspectedPostings.length} 个体系
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {inspectedPostings.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-[11.5px]"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-800">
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
                  <div className="py-3.5">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                        <Shield className="h-3.5 w-3.5 text-[#2356D8]" />
                        <span>组织角色</span>
                        <span className="tabular-nums text-[11px] font-normal text-slate-400">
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
                      <div className="text-[11.5px] text-slate-400">暂未分配组织角色</div>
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
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF3FF] py-1 pl-2.5 pr-2 text-[11.5px] font-medium text-[#1D46B8]"
                              >
                                {isHighPriv && (
                                  <ShieldAlert className="h-3 w-3 shrink-0 text-[#DC2626]/80" />
                                )}
                                <span>{role.name}</span>
                                {!locked && inspectedUser.status !== 'resigned' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleToggleInlineRole(inspectedUser, role.id)
                                    }
                                    className="rounded-full text-[#1D46B8]/60 transition hover:text-[#DC2626]"
                                    aria-label={`移除${role.name}`}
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
                </motion.div>

                {/* Footer: 账号启停开关 & 离职/复职 */}
                <div className="flex items-center justify-between border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5 text-xs">
                  {inspectedUser.status === 'resigned' ? (
                    <>
                      <span className="text-slate-400">已移入离职名录</span>
                      <button
                        type="button"
                        onClick={() => void onRestoreResigned(inspectedUser)}
                        className="oa-btn-brand h-7 px-3 text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>恢复在职</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="inline-flex items-center gap-2">
                        <SpringSwitch
                          checked={inspectedUser.status === 'active'}
                          disabled={isProtectedAdminUser(inspectedUser)}
                          onChange={(checked) => void onToggleUserStatus(inspectedUser, checked)}
                          ariaLabel={`${inspectedUser.name}账号启停`}
                        />
                        <span className="font-medium text-slate-700">
                          {inspectedUser.status === 'active' ? '账号已启用' : '账号已停用'}
                        </span>
                      </div>
                      {isProtectedAdminUser(inspectedUser) ? (
                        <span className="text-[11px] text-slate-400">超管受保护</span>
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

        {/* 手机端滑出式部门树抽屉 */}
        <Drawer
          open={mobileDeptDrawerOpen}
          onClose={() => setMobileDeptDrawerOpen(false)}
          title="选择部门"
          subtitle={`共 ${activeGroupCount} 位在职成员`}
          widthClass="max-w-sm"
          allowFullscreen={false}
          bodyClassName="!p-0"
        >
          <DeptTreePanel
            depts={depts}
            selectedDeptId={selectedDeptId}
            onSelect={(id) => {
              onSelectDept(id);
              setPage(1);
              setSelectedUserIds([]);
              setMobileDeptDrawerOpen(false);
            }}
            totalMemberCount={activeGroupCount}
            loading={loading && depts.length === 0}
            editable
            onAddDept={(parent) => {
              setMobileDeptDrawerOpen(false);
              onAddDept(parent);
            }}
            onEditDept={(dept) => {
              setMobileDeptDrawerOpen(false);
              onEditDept(dept);
            }}
            onDeleteDept={onDeleteDept}
            onMoveSort={onMoveDeptSort}
            onDropDept={onDropDept}
          />
        </Drawer>
      </div>
    </div>
  );
};
