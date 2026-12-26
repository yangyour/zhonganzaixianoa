import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Empty,
  InputNumber,
  Popconfirm,
  Switch,
  Table,
  Tooltip,
  TreeSelect,
  type TableColumnsType,
} from 'antd';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  FileCode2,
  FolderTree,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  createAdminMenu,
  deleteAdminMenu,
  flattenMenuTree,
  listAdminMenus,
  updateAdminMenu,
  type SysMenuNode,
  type SysMenuType,
  type UpsertSysMenuPayload,
} from '@/services/api/adminFoundation.api';
import { getNavIcon } from '@/config/navIcons';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  ActionPill,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';

const ROOT_PARENT_VALUE = '__ROOT__';

const MENU_TYPE_META: Record<
  SysMenuType,
  { label: string; pillClass: string; iconChipClass: string }
> = {
  M: {
    label: '目录',
    pillClass: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
    iconChipClass: 'bg-[#EEF3FF] text-[#2356D8]',
  },
  C: {
    label: '页面菜单',
    pillClass: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/80',
    iconChipClass: 'bg-cyan-50 text-[#0E7490]',
  },
  F: {
    label: '按钮权限',
    pillClass: 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/80',
    iconChipClass: 'bg-indigo-50 text-[#4338CA]',
  },
};

const PICKER_ICON_NAMES: string[] = [
  'LayoutDashboard',
  'Home',
  'Users',
  'UsersRound',
  'Building2',
  'BriefcaseBusiness',
  'FolderKanban',
  'FileSignature',
  'Receipt',
  'Rocket',
  'LifeBuoy',
  'BarChart3',
  'Target',
  'Award',
  'Bot',
  'Database',
  'BookOpen',
  'Settings',
  'Shield',
  'KeyRound',
  'SlidersHorizontal',
  'Cable',
  'ScrollText',
  'Layers',
];

interface MenuTreeSelectOption {
  value: string;
  label: string;
  title: React.ReactNode;
  children?: MenuTreeSelectOption[];
}

function normalizeMenuTree(nodes: SysMenuNode[]): SysMenuNode[] {
  return [...nodes]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((node) => {
      const normalizedChildren =
        node.children && node.children.length > 0 ? normalizeMenuTree(node.children) : undefined;
      return {
        ...node,
        children: normalizedChildren,
      };
    });
}

function collectExpandableIds(nodes: SysMenuNode[]): string[] {
  const ids: string[] = [];
  const walk = (list: SysMenuNode[]) => {
    for (const node of list) {
      if (node.children && node.children.length > 0) {
        ids.push(node.id);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

function filterMenuTree(
  nodes: SysMenuNode[],
  predicate: (node: SysMenuNode) => boolean
): SysMenuNode[] {
  const result: SysMenuNode[] = [];
  for (const node of nodes) {
    const filteredChildren = node.children ? filterMenuTree(node.children, predicate) : [];
    const selfMatched = predicate(node);
    if (selfMatched || filteredChildren.length > 0) {
      result.push({
        ...node,
        children: filteredChildren.length > 0 ? filteredChildren : undefined,
      });
    }
  }
  return result;
}

function updateNodeInTree(
  nodes: SysMenuNode[],
  id: string,
  updater: (node: SysMenuNode) => SysMenuNode
): SysMenuNode[] {
  return nodes.map((node) => {
    const updatedSelf = node.id === id ? updater(node) : node;
    if (updatedSelf.children && updatedSelf.children.length > 0) {
      return {
        ...updatedSelf,
        children: updateNodeInTree(updatedSelf.children, id, updater),
      };
    }
    return updatedSelf;
  });
}

function buildParentSelectTree(
  nodes: SysMenuNode[],
  excludeId?: string | null
): MenuTreeSelectOption[] {
  const result: MenuTreeSelectOption[] = [];
  for (const node of nodes) {
    if (node.id === excludeId) continue;
    if (node.menuType === 'F') continue;
    const Icon = getNavIcon(node.icon, node.menuType === 'M' ? FolderTree : FileCode2);
    const children = node.children ? buildParentSelectTree(node.children, excludeId) : [];
    result.push({
      value: node.id,
      label: `${node.title} ${node.menuKey}`,
      title: (
        <span className="inline-flex items-center gap-1.5 text-xs">
          <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span className="font-medium text-slate-800">{node.title}</span>
          <span className="rounded bg-[#F1F5F9] px-1 py-0.5 text-[10px] text-slate-500">
            {MENU_TYPE_META[node.menuType].label}
          </span>
        </span>
      ),
      children: children.length > 0 ? children : undefined,
    });
  }
  return result;
}

export const AdminMenuManagePage: React.FC = () => {
  const { pushToast } = useOAStore();

  const [menuTree, setMenuTree] = useState<SysMenuNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'ALL' | SysMenuType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'disabled'>('ALL');
  const [keyword, setKeyword] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [initializedExpand, setInitializedExpand] = useState(false);
  const [togglingVisibleId, setTogglingVisibleId] = useState<string | null>(null);
  const tableHostRef = useRef<HTMLDivElement | null>(null);

  // 新建 / 编辑抽屉状态
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingMenu, setEditingMenu] = useState<SysMenuNode | null>(null);
  const [saving, setSaving] = useState(false);
  const [formParentId, setFormParentId] = useState<string>(ROOT_PARENT_VALUE);
  const [formType, setFormType] = useState<SysMenuType>('M');
  const [formTitle, setFormTitle] = useState('');
  const [formMenuKey, setFormMenuKey] = useState('');
  const [formIcon, setFormIcon] = useState('LayoutDashboard');
  const [formPath, setFormPath] = useState('');
  const [formComponent, setFormComponent] = useState('');
  const [formPerms, setFormPerms] = useState('');
  const [formFeatureKey, setFormFeatureKey] = useState('');
  const [formSortOrder, setFormSortOrder] = useState<number>(10);
  const [formVisible, setFormVisible] = useState(true);
  const [formStatus, setFormStatus] = useState<'active' | 'disabled'>('active');

  const loadMenus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAdminMenus();
      const normalized = normalizeMenuTree(res.tree);
      setMenuTree(normalized);
      setInitializedExpand((alreadyInit) => {
        if (!alreadyInit) {
          setExpandedKeys(normalized.filter((n) => n.children && n.children.length > 0).map((n) => n.id));
        }
        return true;
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '加载菜单树失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadMenus();
  }, [loadMenus]);

  const flatMenus = useMemo(() => flattenMenuTree(menuTree), [menuTree]);

  const typeCounts = useMemo(() => {
    let m = 0;
    let c = 0;
    let f = 0;
    for (const item of flatMenus) {
      if (item.menuType === 'M') m += 1;
      else if (item.menuType === 'C') c += 1;
      else if (item.menuType === 'F') f += 1;
    }
    return { all: flatMenus.length, M: m, C: c, F: f };
  }, [flatMenus]);

  const isFiltering = typeFilter !== 'ALL' || statusFilter !== 'ALL' || keyword.trim().length > 0;

  const displayedTree = useMemo(() => {
    if (!isFiltering) return menuTree;
    const kw = keyword.trim().toLowerCase();
    return filterMenuTree(menuTree, (node) => {
      if (typeFilter !== 'ALL' && node.menuType !== typeFilter) return false;
      if (statusFilter !== 'ALL' && node.status !== statusFilter) return false;
      if (kw) {
        return (
          node.title.toLowerCase().includes(kw) ||
          node.menuKey.toLowerCase().includes(kw) ||
          (node.path || '').toLowerCase().includes(kw) ||
          (node.perms || '').toLowerCase().includes(kw) ||
          (node.featureKey || '').toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [menuTree, isFiltering, typeFilter, statusFilter, keyword]);

  const allExpandableIds = useMemo(() => collectExpandableIds(displayedTree), [displayedTree]);

  useEffect(() => {
    if (isFiltering) {
      setExpandedKeys(allExpandableIds);
    }
  }, [isFiltering, allExpandableIds]);

  const allExpanded = useMemo(() => {
    if (allExpandableIds.length === 0) return false;
    const expandedSet = new Set(expandedKeys);
    return allExpandableIds.every((id) => expandedSet.has(id));
  }, [allExpandableIds, expandedKeys]);

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedKeys([]);
    } else {
      setExpandedKeys(allExpandableIds);
    }
  };

  const parentSelectOptions = useMemo<MenuTreeSelectOption[]>(() => {
    return [
      {
        value: ROOT_PARENT_VALUE,
        label: '顶级目录',
        title: (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D46B8]">
            <FolderTree className="h-3.5 w-3.5" />
            <span>顶级目录</span>
          </span>
        ),
        children: buildParentSelectTree(menuTree, editingMenu?.id),
      },
    ];
  }, [menuTree, editingMenu?.id]);

  const openCreateDrawer = useCallback(
    (parentNode: SysMenuNode | null = null) => {
      setEditingMenu(null);
      if (parentNode) {
        setFormParentId(parentNode.id);
        setFormType(parentNode.menuType === 'M' ? 'C' : 'F');
        setFormSortOrder(((parentNode.children?.length ?? 0) + 1) * 10);
        setFormIcon(parentNode.menuType === 'M' ? 'FileCode2' : '');
      } else {
        setFormParentId(ROOT_PARENT_VALUE);
        setFormType('M');
        setFormSortOrder((menuTree.length + 1) * 10);
        setFormIcon('LayoutDashboard');
      }
      setFormTitle('');
      setFormMenuKey('');
      setFormPath('');
      setFormComponent('');
      setFormPerms('');
      setFormFeatureKey('');
      setFormVisible(true);
      setFormStatus('active');
      setDrawerOpen(true);
    },
    [menuTree.length]
  );

  const openEditDrawer = useCallback((node: SysMenuNode) => {
    setEditingMenu(node);
    setFormParentId(node.parentId || ROOT_PARENT_VALUE);
    setFormType(node.menuType);
    setFormTitle(node.title);
    setFormMenuKey(node.menuKey);
    setFormIcon(node.icon || '');
    setFormPath(node.path || '');
    setFormComponent(node.component || '');
    setFormPerms(node.perms || '');
    setFormFeatureKey(node.featureKey || '');
    setFormSortOrder(node.sortOrder ?? 10);
    setFormVisible(Boolean(node.visible));
    setFormStatus(node.status || 'active');
    setDrawerOpen(true);
  }, []);

  const handleToggleVisible = useCallback(
    async (node: SysMenuNode, checked: boolean) => {
      setTogglingVisibleId(node.id);
      try {
        await updateAdminMenu(node.id, { visible: checked });
        setMenuTree((prev) =>
          updateNodeInTree(prev, node.id, (item) => ({ ...item, visible: checked }))
        );
        pushToast(`「${node.title}」已${checked ? '设为显示' : '设为隐藏'}`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '更新显示状态失败', 'error');
      } finally {
        setTogglingVisibleId(null);
      }
    },
    [pushToast]
  );

  const handleDeleteMenu = useCallback(
    async (node: SysMenuNode) => {
      try {
        await deleteAdminMenu(node.id);
        pushToast(`已删除「${node.title}」`, 'success');
        await loadMenus();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '删除菜单失败', 'error');
      }
    },
    [loadMenus, pushToast]
  );

  const handleSaveMenu = async () => {
    if (!formTitle.trim()) {
      pushToast(formType === 'F' ? '请输入权限名称' : '请输入菜单名称', 'warning');
      return;
    }
    if (!formMenuKey.trim()) {
      pushToast(formType === 'F' ? '请输入按钮编码' : '请输入菜单编码', 'warning');
      return;
    }
    if (formType === 'C' && !formPath.trim()) {
      pushToast('页面菜单请填写路由路径', 'warning');
      return;
    }
    if (formType === 'F' && !formPerms.trim()) {
      pushToast('按钮权限请填写权限标识', 'warning');
      return;
    }

    const payload: UpsertSysMenuPayload = {
      parentId: formParentId === ROOT_PARENT_VALUE ? null : formParentId,
      menuKey: formMenuKey.trim(),
      menuType: formType,
      title: formTitle.trim(),
      path: formType === 'F' ? '' : formPath.trim(),
      component: formType === 'C' ? formComponent.trim() : '',
      icon: formType === 'F' ? '' : formIcon.trim(),
      perms: formPerms.trim(),
      featureKey: formFeatureKey.trim(),
      sortOrder: Number(formSortOrder) || 0,
      visible: formType === 'F' ? (editingMenu ? editingMenu.visible : false) : formVisible,
      status: formStatus,
    };

    setSaving(true);
    try {
      if (editingMenu) {
        await updateAdminMenu(editingMenu.id, payload);
        pushToast(`已更新「${payload.title}」`, 'success');
      } else {
        await createAdminMenu(payload);
        if (payload.parentId) {
          setExpandedKeys((prev) =>
            prev.includes(payload.parentId!) ? prev : [...prev, payload.parentId!]
          );
        }
        pushToast(`已创建「${payload.title}」`, 'success');
      }
      setDrawerOpen(false);
      await loadMenus();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存菜单失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumnsType<SysMenuNode> = useMemo(
    () => [
      {
        title: '菜单名称',
        dataIndex: 'title',
        key: 'title',
        width: 248,
        fixed: 'left',
        render: (title: string, record) => {
          const meta = MENU_TYPE_META[record.menuType];
          const Icon = getNavIcon(
            record.icon,
            record.menuType === 'F'
              ? KeyRound
              : record.menuType === 'C'
              ? FileCode2
              : FolderTree
          );
          return (
            <span className="inline-flex max-w-[calc(100%-28px)] items-center gap-2 align-middle">
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${meta.iconChipClass}`}
              >
                <Icon className="h-3 w-3" strokeWidth={2} />
              </span>
              <span
                className={`truncate text-[12.5px] ${
                  record.menuType === 'M'
                    ? 'font-semibold text-slate-900'
                    : record.menuType === 'C'
                    ? 'font-medium text-slate-800'
                    : 'text-slate-700'
                }`}
                title={title}
              >
                {title}
              </span>
              {record.isSystem && (
                <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                  内置
                </span>
              )}
            </span>
          );
        },
      },
      {
        title: '类型',
        dataIndex: 'menuType',
        key: 'menuType',
        width: 84,
        render: (menuType: SysMenuType) => {
          const meta = MENU_TYPE_META[menuType];
          return (
            <span
              className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ${meta.pillClass}`}
            >
              {meta.label}
            </span>
          );
        },
      },
      {
        title: '排序',
        dataIndex: 'sortOrder',
        key: 'sortOrder',
        width: 56,
        align: 'center',
        render: (val: number) => (
          <span className="font-mono text-xs font-medium tabular-nums text-slate-600">{val}</span>
        ),
      },
      {
        title: '路由路径',
        dataIndex: 'path',
        key: 'path',
        width: 364,
        render: (val: string, record) =>
          val ? (
            <Tooltip title={record.path}>
              <span className="block w-fit max-w-full" title={record.path}>
                <CodeChip
                  value={val}
                  className="max-w-full [&>span]:min-w-0 [&>span]:truncate"
                  onCopied={(v) => pushToast(`已复制路由 ${v}`, 'info')}
                />
              </span>
            </Tooltip>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          ),
      },
      {
        title: '权限标识',
        dataIndex: 'perms',
        key: 'perms',
        width: 196,
        render: (val: string, record) =>
          val ? (
            <Tooltip title={record.perms}>
              <span className="block w-fit max-w-full" title={record.perms}>
                <CodeChip
                  value={val}
                  className="max-w-full [&>span]:min-w-0 [&>span]:truncate"
                  onCopied={(v) => pushToast(`已复制权限标识 ${v}`, 'info')}
                />
              </span>
            </Tooltip>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          ),
      },
      {
        title: '显示',
        dataIndex: 'visible',
        key: 'visible',
        width: 64,
        align: 'center',
        render: (visible: boolean, record) =>
          record.menuType === 'F' ? (
            <span className="text-xs text-slate-300">—</span>
          ) : (
            <Switch
              size="small"
              checked={visible}
              loading={togglingVisibleId === record.id}
              onChange={(checked) => void handleToggleVisible(record, checked)}
              aria-label={`${record.title}显示开关`}
            />
          ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 88,
        render: (status: 'active' | 'disabled') => (
          <StatusBadge value={status === 'active' ? '生效中' : '已停用'} />
        ),
      },
      {
        title: '操作',
        key: 'actions',
        width: 200,
        fixed: 'right',
        align: 'right',
        render: (_, record) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            {record.menuType !== 'F' && (
              <ActionPill
                variant="neutral"
                className="!px-2 !py-0.5 !text-[11.5px]"
                onClick={() => openCreateDrawer(record)}
              >
                新增下级
              </ActionPill>
            )}
            <ActionPill
              className="!px-2.5 !py-0.5 !text-[11.5px]"
              onClick={() => openEditDrawer(record)}
            >
              编辑
            </ActionPill>
            {record.isSystem ? (
              <ActionPill
                variant="danger"
                disabled
                title="内置菜单不可删除"
                className="!px-2.5 !py-0.5 !text-[11.5px]"
              >
                删除
              </ActionPill>
            ) : (
              <Popconfirm
                title={`确认删除「${record.title}」？`}
                description={
                  record.children && record.children.length > 0
                    ? `该菜单下包含 ${record.children.length} 个下级菜单`
                    : undefined
                }
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true }}
                onConfirm={() => handleDeleteMenu(record)}
              >
                <span className="inline-flex">
                  <ActionPill variant="danger" className="!px-2.5 !py-0.5 !text-[11.5px]">
                    删除
                  </ActionPill>
                </span>
              </Popconfirm>
            )}
          </div>
        ),
      },
    ],
    [handleDeleteMenu, handleToggleVisible, openCreateDrawer, openEditDrawer, pushToast, togglingVisibleId]
  );

  const visibleCount = useMemo(() => flattenMenuTree(displayedTree).length, [displayedTree]);

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5 xl:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-center gap-2 xl:flex-nowrap">
          <SegmentedTabs
            layoutId="admin-menu-type-tab"
            value={typeFilter}
            onChange={(v) => setTypeFilter(v as 'ALL' | SysMenuType)}
            options={[
              { value: 'ALL', label: '全部', count: typeCounts.all },
              { value: 'M', label: MENU_TYPE_META.M.label, count: typeCounts.M },
              { value: 'C', label: MENU_TYPE_META.C.label, count: typeCounts.C },
              { value: 'F', label: MENU_TYPE_META.F.label, count: typeCounts.F },
            ]}
          />

          <FilterPillGroup
            layoutId="admin-menu-status-pill"
            value={statusFilter}
            onChange={(v) => setStatusFilter(v as 'ALL' | 'active' | 'disabled')}
            options={[
              { value: 'ALL', label: '全部' },
              { value: 'active', label: '启用' },
              { value: 'disabled', label: '停用' },
            ]}
          />

          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜菜单名、路由或权限标识"
            widthClass="w-60"
          />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={allExpandableIds.length === 0}
            onClick={handleToggleExpandAll}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
          >
            {allExpanded ? (
              <>
                <ChevronsDownUp className="h-3.5 w-3.5 text-slate-500" />
                <span>收起全部</span>
              </>
            ) : (
              <>
                <ChevronsUpDown className="h-3.5 w-3.5 text-slate-500" />
                <span>展开全部</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadMenus()}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
            title="刷新菜单树"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateDrawer(null)}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建菜单</span>
          </button>
        </div>
      </FilterToolbar>

      <DataTableCard className="!overflow-clip [&_.ant-table-thead_th::before]:!hidden [&_.ant-table-sticky-holder]:!bg-[#F8FAFC] [&_.ant-table-sticky-holder]:shadow-[0_1px_2px_rgba(15,23,42,0.05)] [&_.ant-table-cell-fix-left]:!bg-white [&_.ant-table-thead_.ant-table-cell-fix-left]:!bg-[#F8FAFC] [&_.ant-table-row:hover>td.ant-table-cell-fix-left]:!bg-[#F8FAFC] [&_.ant-table-cell-fix-right]:!bg-white [&_.ant-table-thead_.ant-table-cell-fix-right]:!bg-[#F8FAFC] [&_.ant-table-row:hover>td.ant-table-cell-fix-right]:!bg-[#F8FAFC]">
        <div ref={tableHostRef}>
          <Table<SysMenuNode>
            rowKey="id"
            size="small"
            loading={loading}
            columns={columns}
            dataSource={displayedTree}
            pagination={false}
            scroll={{ x: 1300 }}
            sticky={{
              offsetHeader: 0,
              getContainer: () =>
                (tableHostRef.current?.closest('.overflow-y-auto') as HTMLElement | null) ?? window,
            }}
            expandable={{
              expandedRowKeys: expandedKeys,
              onExpandedRowsChange: (keys) => {
                setExpandedKeys(keys.map(String));
              },
              indentSize: 20,
            }}
            locale={{
              emptyText: (
                <div className="py-10">
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      <div className="space-y-2">
                        <div className="text-xs text-slate-500">暂无匹配菜单项</div>
                        {isFiltering && (
                          <button
                            type="button"
                            onClick={() => {
                              setTypeFilter('ALL');
                              setStatusFilter('ALL');
                              setKeyword('');
                            }}
                            className="oa-btn-subtle h-7 px-3 text-xs"
                          >
                            清空筛选
                          </button>
                        )}
                      </div>
                    }
                  />
                </div>
              ),
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] bg-[#F8FAFC]/85 px-5 py-2.5 text-xs text-slate-500 tabular-nums">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {isFiltering ? (
                <>
                  匹配 <strong className="font-semibold text-slate-900">{visibleCount}</strong> / 共{' '}
                  {typeCounts.all} 项
                </>
              ) : (
                <>
                  共 <strong className="font-semibold text-slate-900">{typeCounts.all}</strong> 项菜单
                </>
              )}
            </span>
            <span className="h-3 w-px bg-[#D8E0EB]" />
            <span>目录 {typeCounts.M}</span>
            <span>页面菜单 {typeCounts.C}</span>
            <span>按钮权限 {typeCounts.F}</span>
          </div>
          {initializedExpand && (
            <span className="text-[11.5px] text-slate-400">
              已展开 {expandedKeys.filter((id) => allExpandableIds.includes(id)).length} / {allExpandableIds.length} 组
            </span>
          )}
        </div>
      </DataTableCard>

      {/* 新建 / 编辑菜单抽屉 */}
      <Drawer
        open={drawerOpen}
        onClose={() => !saving && setDrawerOpen(false)}
        title={editingMenu ? `编辑菜单 · ${editingMenu.title}` : '新建菜单'}
        badge={
          <span
            className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${MENU_TYPE_META[formType].pillClass}`}
          >
            {MENU_TYPE_META[formType].label}
          </span>
        }
        widthClass="max-w-xl"
        allowFullscreen={false}
        bodyClassName="!py-3.5"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs text-slate-400">
              {editingMenu?.isSystem ? '内置菜单编码已锁定，不可删除' : '保存后立即生效'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setDrawerOpen(false)}
                className="oa-btn-ghost text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveMenu()}
                className="oa-btn-brand text-xs"
              >
                {saving ? '保存中...' : editingMenu ? '保存修改' : '创建菜单'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <DrawerSection
            title="菜单类型与层级"
            icon={<FolderTree className="h-3.5 w-3.5" />}
            noPadding
          >
            <div className="space-y-2.5 px-4 py-3">
              <div>
                <label className="mb-1 block font-medium text-slate-600">菜单类型 *</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'M', label: MENU_TYPE_META.M.label, icon: FolderTree },
                      { value: 'C', label: MENU_TYPE_META.C.label, icon: FileCode2 },
                      { value: 'F', label: MENU_TYPE_META.F.label, icon: KeyRound },
                    ] as const
                  ).map((opt) => {
                    const active = formType === opt.value;
                    const TypeIcon = opt.icon;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setFormType(opt.value)}
                        className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8] shadow-[0_1px_3px_rgba(35,86,216,0.12)]'
                            : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#BAC6D8] hover:text-slate-900'
                        }`}
                      >
                        <TypeIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-600">上级菜单</label>
                <TreeSelect
                  className="w-full"
                  showSearch
                  treeDefaultExpandAll
                  treeNodeFilterProp="label"
                  value={formParentId}
                  onChange={(val) => setFormParentId(val || ROOT_PARENT_VALUE)}
                  treeData={parentSelectOptions}
                  placeholder="选择上级目录或菜单"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">
                    {formType === 'F' ? '权限名称 *' : '菜单名称 *'}
                  </label>
                  <input
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder={formType === 'F' ? '如：导出客户台账' : '如：客户档案'}
                    className="oa-input py-1.5"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="font-medium text-slate-600">
                      {formType === 'F' ? '按钮编码 *' : '菜单编码 *'}
                    </label>
                    {editingMenu?.isSystem && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-400">
                        <Lock className="h-3 w-3" />
                        内置已锁定
                      </span>
                    )}
                  </div>
                  <input
                    value={formMenuKey}
                    disabled={Boolean(editingMenu?.isSystem)}
                    readOnly={Boolean(editingMenu?.isSystem)}
                    onChange={(e) => setFormMenuKey(e.target.value)}
                    placeholder={formType === 'F' ? '如：crm_customer_export' : '如：crm_customer_list'}
                    className="oa-input py-1.5 font-mono disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:text-slate-500"
                  />
                </div>
              </div>
            </div>
          </DrawerSection>

          <DrawerSection
            title={formType === 'F' ? '权限标识配置' : '路由、权限与图标'}
            icon={formType === 'F' ? <KeyRound className="h-3.5 w-3.5" /> : <FileCode2 className="h-3.5 w-3.5" />}
            tone={formType === 'F' ? 'indigo' : 'cyan'}
            noPadding
          >
            <div className="space-y-2.5 px-4 py-3">
              {formType === 'F' ? (
                <div>
                  <label className="mb-1 block font-semibold text-[#1D46B8]">
                    权限标识 *
                  </label>
                  <input
                    value={formPerms}
                    onChange={(e) => setFormPerms(e.target.value)}
                    placeholder="如：crm:customer:export"
                    className="oa-input border-[#93B4FD] bg-[#F8FAFF] py-1.5 font-mono focus:bg-white"
                  />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">
                        {formType === 'C' ? '路由路径 *' : '路由路径'}
                      </label>
                      <input
                        value={formPath}
                        onChange={(e) => setFormPath(e.target.value)}
                        placeholder="如：/basics/clients"
                        className="oa-input py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">访问权限码</label>
                      <input
                        value={formPerms}
                        onChange={(e) => setFormPerms(e.target.value)}
                        placeholder="如：crm:customer:view"
                        className="oa-input py-1.5 font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {formType === 'C' && (
                      <div>
                        <label className="mb-1 block font-medium text-slate-600">页面组件</label>
                        <input
                          value={formComponent}
                          onChange={(e) => setFormComponent(e.target.value)}
                          placeholder="如：crm/CustomerPage"
                          className="oa-input py-1.5 font-mono"
                        />
                      </div>
                    )}
                    <div className={formType === 'M' ? 'sm:col-span-2' : ''}>
                      <label className="mb-1 block font-medium text-slate-600">所属功能模块</label>
                      <input
                        value={formFeatureKey}
                        onChange={(e) => setFormFeatureKey(e.target.value)}
                        placeholder="如：basics.customer"
                        className="oa-input py-1.5 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="font-medium text-slate-600">菜单图标</label>
                      {formIcon && (
                        <button
                          type="button"
                          onClick={() => setFormIcon('')}
                          className="text-[11px] font-medium text-slate-400 hover:text-[#2356D8]"
                        >
                          清除图标
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-8 gap-1.5">
                      {PICKER_ICON_NAMES.map((iconName) => {
                        const IconComp = getNavIcon(iconName);
                        const selected = formIcon === iconName;
                        return (
                          <Tooltip key={iconName} title={iconName}>
                            <button
                              type="button"
                              onClick={() => setFormIcon(iconName)}
                              className={`flex h-7 items-center justify-center rounded-md border transition ${
                                selected
                                  ? 'border-[#2356D8] bg-[#EEF3FF] text-[#2356D8] shadow-[0_1px_2px_rgba(35,86,216,0.16)]'
                                  : 'border-[#E2E8F0] bg-white text-slate-500 hover:border-[#9BB8FD] hover:bg-[#FAFBFD] hover:text-slate-900'
                              }`}
                              aria-label={iconName}
                            >
                              <IconComp className="h-3.5 w-3.5" strokeWidth={selected ? 2.15 : 1.85} />
                            </button>
                          </Tooltip>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-2 border-t border-[#EDF2F7] pt-2.5">
                <div className="flex items-center justify-between gap-4">
                  <label className="font-medium text-slate-700">排序号</label>
                  <InputNumber
                    min={0}
                    max={9999}
                    value={formSortOrder}
                    onChange={(v) => setFormSortOrder(Number(v ?? 0))}
                    className="w-32 tabular-nums"
                  />
                </div>

                {formType !== 'F' && (
                  <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2">
                    <span className="font-medium text-slate-700">导航显示</span>
                    <div className="inline-flex items-center gap-2">
                      <Switch size="small" checked={formVisible} onChange={setFormVisible} />
                      <span className="inline-flex w-[76px] shrink-0 justify-end">
                        <span
                          className={`inline-flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium leading-tight ring-1 ring-inset ${
                            formVisible
                              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                              : 'bg-[#F1F5F9] text-slate-500 ring-slate-200/90'
                          }`}
                        >
                          {formVisible ? (
                            <Eye className="h-3 w-3 shrink-0" />
                          ) : (
                            <EyeOff className="h-3 w-3 shrink-0" />
                          )}
                          <span>{formVisible ? '显示' : '隐藏'}</span>
                        </span>
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2">
                  <span className="font-medium text-slate-700">启用状态</span>
                  <div className="inline-flex items-center gap-2">
                    <Switch
                      size="small"
                      checked={formStatus === 'active'}
                      onChange={(checked) => setFormStatus(checked ? 'active' : 'disabled')}
                    />
                    <span className="inline-flex w-[76px] shrink-0 justify-end">
                      <StatusBadge
                        value={formStatus === 'active' ? '生效中' : '已停用'}
                        className="w-full justify-center"
                      />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </PageShell>
  );
};
