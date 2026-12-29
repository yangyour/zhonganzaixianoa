import { copyTextToClipboard } from '@/utils/clipboard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Empty, Popover, Tooltip } from 'antd';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  FileCode2,
  FolderTree,
  KeyRound,
  LayoutPanelTop,
  Lock,
  Network,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  createAdminMenu,
  deleteAdminMenu,
  flattenMenuTree,
  getRoleMenuGrants,
  listAdminMenus,
  updateAdminMenu,
  type RoleMenuGrantSnapshot,
  type SysMenuNode,
  type SysMenuType,
  type UpsertSysMenuPayload,
} from '@/services/api/adminFoundation.api';
import { listOrgRoles, type OrgRoleItem } from '@/services/api/org.api';
import { getNavIcon } from '@/config/navIcons';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoOrbitRefreshIcon, DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import { SegmentedTabs } from '@/components/ui/StripeKit';
import {
  CraftCombobox,
  IconStudioPicker,
  InlineConfirmDelete,
  MenuCommandPalette,
  ParentNodePicker,
  SpringSwitch,
  TactileStepper,
  type CommandPaletteAction,
  type CraftComboboxOption,
} from '@/components/admin/AdminCraftKit';
import {
  MENU_TYPE_META,
  MenuNodePropertyInspector,
  MenuSpatialTopologyCanvas,
  ROOT_PARENT_VALUE,
  SortableDirPill,
  SortablePageRow,
  auditMenuTree,
  collectDirPages,
  getPageButtons,
  isNodeGrantedInRoleLens,
  isSensitivePerm,
  type MenuAuditIssue,
} from '@/components/admin/MenuStudioComponents';
import { useOAStore } from '@/store/OAStoreContext';

function normalizeMenuTree(nodes: SysMenuNode[]): SysMenuNode[] {
  return [...nodes]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((node) => ({
      ...node,
      children:
        node.children && node.children.length > 0 ? normalizeMenuTree(node.children) : undefined,
    }));
}

function isSuperAdminRoleItem(role: OrgRoleItem | null | undefined): boolean {
  if (!role) return false;
  const text = `${role.id} ${role.code} ${role.name}`.toLowerCase();
  return text.includes('admin') || text.includes('role_gm') || text.includes('总经理');
}

export const AdminMenuManagePage: React.FC = () => {
  const { pushToast, refreshRuntimeConfig } = useOAStore();

  const [menuTree, setMenuTree] = useState<SysMenuNode[]>([]);
  const [roles, setRoles] = useState<OrgRoleItem[]>([]);
  const [roleGrantsCache, setRoleGrantsCache] = useState<Record<string, RoleMenuGrantSnapshot>>({});
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const studioRef = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  // M1 (导航画布) + M2 (空间拓扑) 融合模式
  const [studioMode, setStudioMode] = useState<'canvas' | 'topology'>('canvas');
  const [roleLensId, setRoleLensId] = useState<string>('EDIT');
  const [auditOpen, setAuditOpen] = useState(false);
  const [mobileAuditDrawerOpen, setMobileAuditDrawerOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  // 当前聚焦导航上下文
  const [activeDirId, setActiveDirId] = useState<string | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [savingInspector, setSavingInspector] = useState(false);
  const [togglingVisId, setTogglingVisId] = useState<string | null>(null);
  const [creatingCrud, setCreatingCrud] = useState(false);

  // 精细微交互状态：悬停角色交叉高亮、内联快速新增操作、双击改名、复制反馈态、批量巡检修复
  const [hoveredRoleId, setHoveredRoleId] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [inlineAddOpen, setInlineAddOpen] = useState(false);
  const [inlineBtnTitle, setInlineBtnTitle] = useState('');
  const [inlineBtnPerms, setInlineBtnPerms] = useState('');
  const [savingInlineBtn, setSavingInlineBtn] = useState(false);
  const [renamingBtnId, setRenamingBtnId] = useState<string | null>(null);
  const [renamingTitle, setRenamingTitle] = useState('');
  const [fixingAllIssues, setFixingAllIssues] = useState(false);

  const triggerCopy = useCallback(
    async (key: string, text: string, msg: string) => {
      if (!await copyTextToClipboard(text)) {
        pushToast('复制失败，请手动复制', 'warning');
        return;
      }
      window.clearTimeout(copyTimer.current);
      setCopiedToken(key);
      pushToast(msg, 'info');
      copyTimer.current = window.setTimeout(() => {
        setCopiedToken((cur) => (cur === key ? null : cur));
      }, 1400);
    },
    [pushToast]
  );

  // Drag overlay state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const topDirScrollRef = useRef<HTMLDivElement | null>(null);

  // 新建菜单抽屉状态 & 移动端/平板端属性抽屉状态
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [savingCreate, setSavingCreate] = useState(false);
  const [formParentId, setFormParentId] = useState<string>(ROOT_PARENT_VALUE);
  const [formType, setFormType] = useState<SysMenuType>('C');
  const [formTitle, setFormTitle] = useState('');
  const [formMenuKey, setFormMenuKey] = useState('');
  const [formIcon, setFormIcon] = useState('FileCode2');
  const [formPath, setFormPath] = useState('');
  const [formComponent, setFormComponent] = useState('');
  const [formPerms, setFormPerms] = useState('');
  const [formFeatureKey, setFormFeatureKey] = useState('');
  const [formSortOrder, setFormSortOrder] = useState<number>(10);
  const [formVisible, setFormVisible] = useState(true);
  const [formStatus, setFormStatus] = useState<'active' | 'disabled'>('active');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const loadMenusAndRoles = useCallback(async () => {
    setLoading(true);
    try {
      const [menuRes, roleList] = await Promise.all([
        listAdminMenus(),
        listOrgRoles().catch(() => [] as OrgRoleItem[]),
      ]);
      const normalized = normalizeMenuTree(menuRes.tree);
      setMenuTree(normalized);
      setLoadFailed(false);
      setRoles(roleList);

      // 全量加载所有角色授权快照，保证页面授权覆盖与角色总数 100% 一致
      if (roleList.length > 0) {
        void Promise.all(
          roleList.map((r) =>
            getRoleMenuGrants(r.id)
              .then((snap) => ({ id: r.id, snap }))
              .catch(() => null)
          )
        ).then((entries) => {
          setRoleGrantsCache((prev) => {
            const next = { ...prev };
            for (const entry of entries) {
              if (entry) next[entry.id] = entry.snap;
            }
            return next;
          });
        });
      }

      if (normalized.length > 0) {
        const firstDir = normalized[0];
        const firstPage = collectDirPages(firstDir)[0] || null;
        setActiveDirId((prev) =>
          prev && normalized.some((d) => d.id === prev) ? prev : firstDir.id
        );
        if (firstPage) {
          setActivePageId((prev) => prev || firstPage.id);
          setSelectedNodeId((prev) => prev || firstPage.id);
        } else {
          setSelectedNodeId((prev) => prev || firstDir.id);
        }
      }
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载菜单树失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadMenusAndRoles();
  }, [loadMenusAndRoles]);

  // 切换角色视角时按需拉取真实角色授权快照
  const handleChangeRoleLens = useCallback(
    async (nextLensId: string) => {
      setRoleLensId(nextLensId);
      if (nextLensId === 'EDIT' || roleGrantsCache[nextLensId]) return;
      try {
        const snap = await getRoleMenuGrants(nextLensId);
        setRoleGrantsCache((prev) => ({ ...prev, [nextLensId]: snap }));
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '加载角色权限快照失败', 'error');
      }
    },
    [roleGrantsCache, pushToast]
  );

  const flatMenus = useMemo(() => flattenMenuTree(menuTree), [menuTree]);
  const nodeById = useMemo(() => new Map(flatMenus.map((n) => [n.id, n])), [flatMenus]);

  const activeDir = useMemo(
    () => menuTree.find((d) => d.id === activeDirId) || menuTree[0] || null,
    [menuTree, activeDirId]
  );

  const activeDirPages = useMemo(
    () => (activeDir ? collectDirPages(activeDir) : []),
    [activeDir]
  );

  useEffect(() => {
    if (!activeDir) return;
    const pages = collectDirPages(activeDir);
    if (pages.length === 0) {
      setActivePageId(null);
      if (!selectedNodeId || !nodeById.has(selectedNodeId)) {
        setSelectedNodeId(activeDir.id);
      }
      return;
    }
    setActivePageId((prev) => {
      if (prev && pages.some((p) => p.id === prev)) return prev;
      return pages[0].id;
    });
  }, [activeDir, nodeById, selectedNodeId]);

  const activePage = useMemo(
    () => activeDirPages.find((p) => p.id === activePageId) || activeDirPages[0] || null,
    [activeDirPages, activePageId]
  );

  useEffect(() => {
    if (!selectedNodeId && activePage) {
      setSelectedNodeId(activePage.id);
    }
  }, [selectedNodeId, activePage]);

  const selectedNode = useMemo(
    () => (selectedNodeId ? nodeById.get(selectedNodeId) || null : activePage || activeDir),
    [selectedNodeId, nodeById, activePage, activeDir]
  );

  // 智能巡检引擎
  const auditIssues = useMemo(() => auditMenuTree(menuTree), [menuTree]);
  const issueNodeIdSet = useMemo(() => new Set(auditIssues.map((i) => i.node.id)), [auditIssues]);
  const selectedNodeIssue = useMemo(
    () => (selectedNode ? auditIssues.find((i) => i.node.id === selectedNode.id) || null : null),
    [auditIssues, selectedNode]
  );

  // 角色视角上下文
  const activeLensRole = useMemo(
    () => (roleLensId === 'EDIT' ? null : roles.find((r) => r.id === roleLensId) || null),
    [roleLensId, roles]
  );
  const activeLensGrant = roleLensId === 'EDIT' ? null : roleGrantsCache[roleLensId] || null;
  const activeLensIsSuper = isSuperAdminRoleItem(activeLensRole);
  const isLensMode = roleLensId !== 'EDIT';

  // 角色视角富下拉选项（带数据视野色点 + 人数 + 分组）
  const roleLensOptions = useMemo<CraftComboboxOption[]>(() => {
    const scopeDot: Record<string, string> = {
      ALL: '#2356D8',
      DEPT_AND_SUB: '#0E7490',
      BUSINESS_RELATED: '#4338CA',
      SELF_ONLY: '#64748B',
    };
    return [
      {
        value: 'EDIT',
        label: '全量视角',
        subLabel: '查看与编排完整导航结构',
        group: '默认视图',
      },
      ...roles.map((r) => ({
        value: r.id,
        label: `${r.name}视角`,
        badge: `${r.memberIds.length} 人`,
        dotColor: scopeDot[r.dataScope] || '#64748B',
        searchText: `${r.name} ${r.code}`,
        group: '按角色透视',
      })),
    ];
  }, [roles]);

  // 定位任意节点到画布/拓扑上下文
  const focusAnyNode = useCallback(
    (target: SysMenuNode) => {
      if (target.menuType === 'M') {
        const rootDir = menuTree.find(
          (d) => d.id === target.id || collectDirPages(d).some((p) => p.parentId === target.id)
        );
        if (rootDir) setActiveDirId(rootDir.id);
        setSelectedNodeId(target.id);
      } else if (target.menuType === 'C') {
        const ownerDir = menuTree.find((d) =>
          collectDirPages(d).some((p) => p.id === target.id)
        );
        if (ownerDir) setActiveDirId(ownerDir.id);
        setActivePageId(target.id);
        setSelectedNodeId(target.id);
      } else {
        const ownerPage = flatMenus.find(
          (p) => p.menuType === 'C' && p.children?.some((b) => b.id === target.id)
        );
        if (ownerPage) {
          const ownerDir = menuTree.find((d) =>
            collectDirPages(d).some((p) => p.id === ownerPage.id)
          );
          if (ownerDir) setActiveDirId(ownerDir.id);
          setActivePageId(ownerPage.id);
        }
        setSelectedNodeId(target.id);
      }
    },
    [menuTree, flatMenus]
  );

  // @dnd-kit 拖拽排序落库（同时支持顶栏 M 目录与侧栏 C 页面）
  const handleDragStart = (event: DragStartEvent) => {
    setDraggingId(String(event.active.id));
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setDraggingId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    // 1. 检查是否为顶栏目录重排
    const dirOldIdx = menuTree.findIndex((d) => d.id === activeId);
    const dirNewIdx = menuTree.findIndex((d) => d.id === overId);
    if (dirOldIdx !== -1 && dirNewIdx !== -1) {
      const reordered = arrayMove(menuTree, dirOldIdx, dirNewIdx).map((item, idx) => ({
        ...item,
        sortOrder: (idx + 1) * 10,
      }));
      setMenuTree(reordered);
      try {
        await Promise.all(
          reordered.map((item) => updateAdminMenu(item.id, { sortOrder: item.sortOrder }))
        );
        pushToast('顶栏目录顺序已保存', 'success');
        void refreshRuntimeConfig();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '排序保存失败', 'error');
        await loadMenusAndRoles();
      }
      return;
    }

    // 2. 检查是否为当前目录下页面重排
    const pageOldIdx = activeDirPages.findIndex((p) => p.id === activeId);
    const pageNewIdx = activeDirPages.findIndex((p) => p.id === overId);
    if (pageOldIdx !== -1 && pageNewIdx !== -1 && activeDir) {
      const reorderedPages = arrayMove(activeDirPages, pageOldIdx, pageNewIdx).map((item, idx) => ({
        ...item,
        sortOrder: (idx + 1) * 10,
      }));
      const sortMap = new Map(reorderedPages.map((p) => [p.id, p.sortOrder]));
      setMenuTree((prev) =>
        normalizeMenuTree(
          prev.map((d) =>
            d.id !== activeDir.id
              ? d
              : {
                  ...d,
                  children: (d.children || []).map((c) =>
                    sortMap.has(c.id) ? { ...c, sortOrder: sortMap.get(c.id)! } : c
                  ),
                }
          )
        )
      );
      try {
        await Promise.all(
          reorderedPages.map((p) => updateAdminMenu(p.id, { sortOrder: p.sortOrder }))
        );
        pushToast('页面菜单顺序已保存', 'success');
        void refreshRuntimeConfig();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '页面排序保存失败', 'error');
        await loadMenusAndRoles();
      }
    }
  };

  // 内联保存检查器属性
  const handleSaveNodeProps = async (
    nodeId: string,
    payload: Partial<UpsertSysMenuPayload>,
    closeOnSuccess = false
  ) => {
    if (savingInspector) return;
    setSavingInspector(true);
    try {
      await updateAdminMenu(nodeId, payload);
      if (closeOnSuccess) setMobileInspectorOpen(false);
      pushToast(`已保存「${payload.title || '节点'}」`, 'success');
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSavingInspector(false);
    }
  };

  const handleToggleVisible = async (node: SysMenuNode) => {
    setTogglingVisId(node.id);
    const nextVis = !node.visible;
    try {
      await updateAdminMenu(node.id, { visible: nextVis });
      pushToast(`「${node.title}」已${nextVis ? '设为显示' : '在导航隐藏'}`, 'success');
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '显隐切换失败', 'error');
    } finally {
      setTogglingVisId(null);
    }
  };

  const handleToggleButtonStatus = async (btn: SysMenuNode) => {
    const nextStatus = btn.status === 'active' ? 'disabled' : 'active';
    try {
      await updateAdminMenu(btn.id, { status: nextStatus });
      pushToast(`权限「${btn.title}」已${nextStatus === 'active' ? '启用' : '停用'}`, 'success');
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新状态失败', 'error');
    }
  };

  const handleDeleteNode = async (node: SysMenuNode, closeOnSuccess = false) => {
    try {
      await deleteAdminMenu(node.id);
      if (closeOnSuccess) setMobileInspectorOpen(false);
      pushToast(`已删除「${node.title}」`, 'success');
      if (selectedNodeId === node.id) setSelectedNodeId(null);
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  // 一键修复单项或全部可自动修复巡检项
  const handleFixAuditIssue = async (issue: MenuAuditIssue) => {
    try {
      if (issue.code === 'HIDDEN_ACTIVE') {
        await updateAdminMenu(issue.node.id, { visible: true });
        pushToast(`已恢复「${issue.node.title}」导航显示`, 'success');
      } else if (issue.code === 'DUPLICATE_SORT') {
        await updateAdminMenu(issue.node.id, { sortOrder: issue.node.sortOrder + 5 });
        pushToast(`已调整「${issue.node.title}」排序号消除冲突`, 'success');
      }
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '自动修复失败', 'error');
    }
  };

  const handleFixAllAuditIssues = async () => {
    const fixable = auditIssues.filter((i) => i.fixable);
    if (fixable.length === 0) return;
    setFixingAllIssues(true);
    try {
      for (const issue of fixable) {
        if (issue.code === 'HIDDEN_ACTIVE') {
          await updateAdminMenu(issue.node.id, { visible: true });
        } else if (issue.code === 'DUPLICATE_SORT') {
          await updateAdminMenu(issue.node.id, { sortOrder: issue.node.sortOrder + 5 });
        }
      }
      pushToast(`已一键修复 ${fixable.length} 项结构提示`, 'success');
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '批量修复失败', 'error');
    } finally {
      setFixingAllIssues(false);
    }
  };

  const handleCommitInlineRename = async (btn: SysMenuNode) => {
    const next = renamingTitle.trim();
    setRenamingBtnId(null);
    if (!next || next === btn.title) return;
    try {
      await updateAdminMenu(btn.id, { title: next });
      pushToast(`已重命名为「${next}」`, 'success');
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '重命名失败', 'error');
    }
  };

  // 一键补全标准 CRUD 按钮权限
  const handleGrowCrudButtons = async (page: SysMenuNode) => {
    const existing = getPageButtons(page);
    const prefix = page.featureKey?.replace(/\./g, ':') || page.menuKey;
    const templates = [
      { key: 'view', title: '查看列表', perms: `${prefix}:view` },
      { key: 'create', title: '新建记录', perms: `${prefix}:create` },
      { key: 'edit', title: '编辑修改', perms: `${prefix}:edit` },
      { key: 'delete', title: '删除记录', perms: `${prefix}:delete` },
      { key: 'export', title: '导出数据', perms: `${prefix}:export` },
    ];
    const missing = templates.filter(
      (t) =>
        !existing.some(
          (b) => b.perms === t.perms || b.menuKey.endsWith(`_${t.key}`) || b.title.includes(t.title.slice(0, 2))
        )
    );
    if (missing.length === 0) {
      pushToast('该页面标准 CRUD 权限点已齐全', 'info');
      return;
    }
    setCreatingCrud(true);
    try {
      let baseSort = (existing.length + 1) * 10;
      for (const tpl of missing) {
        await createAdminMenu({
          parentId: page.id,
          menuKey: `${page.menuKey}_${tpl.key}_${Date.now().toString().slice(-3)}`,
          menuType: 'F',
          title: tpl.title,
          perms: tpl.perms,
          featureKey: page.featureKey || '',
          sortOrder: baseSort,
          visible: false,
          status: 'active',
        });
        baseSort += 10;
      }
      pushToast(`已为「${page.title}」补全 ${missing.length} 项标准按钮权限`, 'success');
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '补全权限失败', 'error');
    } finally {
      setCreatingCrud(false);
    }
  };

  // 打开新建抽屉
  const openCreateDrawer = useCallback(
    (parentNode: SysMenuNode | null = null) => {
      if (parentNode) {
        setFormParentId(parentNode.id);
        setFormType(parentNode.menuType === 'M' ? 'C' : 'F');
        setFormSortOrder(((parentNode.children?.length ?? 0) + 1) * 10);
        setFormIcon(parentNode.menuType === 'M' ? 'FileCode2' : '');
        setFormFeatureKey(parentNode.featureKey || '');
      } else {
        setFormParentId(ROOT_PARENT_VALUE);
        setFormType('M');
        setFormSortOrder((menuTree.length + 1) * 10);
        setFormIcon('LayoutDashboard');
        setFormFeatureKey('');
      }
      setFormTitle('');
      setFormMenuKey('');
      setFormPath('');
      setFormComponent('');
      setFormPerms('');
      setFormVisible(true);
      setFormStatus('active');
      setCreateDrawerOpen(true);
    },
    [menuTree.length]
  );

  const handleConfirmCreate = async () => {
    if (savingCreate) return;
    if (!formTitle.trim() || !formMenuKey.trim()) {
      document.getElementById(formTitle.trim() ? 'menu-new-key' : 'menu-new-title')?.focus();
      pushToast('请填写名称与节点编码', 'warning');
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
    setSavingCreate(true);
    try {
      const created = await createAdminMenu({
        parentId: formParentId === ROOT_PARENT_VALUE ? null : formParentId,
        menuKey: formMenuKey.trim(),
        menuType: formType,
        title: formTitle.trim(),
        path: formType === 'F' ? '' : formPath.trim(),
        component: formType === 'C' ? formComponent.trim() : '',
        icon: formType === 'F' ? '' : formIcon.trim(),
        perms: formPerms.trim(),
        featureKey: formFeatureKey.trim(),
        sortOrder: Number(formSortOrder) || 10,
        visible: formType === 'F' ? false : formVisible,
        status: formStatus,
      });
      setCreateDrawerOpen(false);
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
      setSelectedNodeId(created.id);
      if (created.menuType === 'M') setActiveDirId(created.id);
      if (created.menuType === 'C') setActivePageId(created.id);
      pushToast(`已创建「${created.title}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '创建菜单失败', 'error');
    } finally {
      setSavingCreate(false);
    }
  };

  const activePageButtons = useMemo(() => getPageButtons(activePage), [activePage]);
  const draggingNode = draggingId ? nodeById.get(draggingId) || null : null;

  // 切换页面时自动收起内联编辑，并平滑滚动激活目录与页卡进入视口（配合 ⌘K 与 ↑↓ 导航）
  useEffect(() => {
    setInlineAddOpen(false);
    setInlineBtnTitle('');
    setInlineBtnPerms('');
    setRenamingBtnId(null);
  }, [activePage?.id]);

  useEffect(() => {
    if (!activeDir?.id || studioMode !== 'canvas') return;
    const dirEl = document.querySelector(`[data-dir-id="${activeDir.id}"]`);
    dirEl?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeDir?.id, studioMode]);

  useEffect(() => {
    if (!activePage?.id || studioMode !== 'canvas') return;
    const pageEl = document.querySelector(`[data-page-id="${activePage.id}"]`);
    pageEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activePage?.id, studioMode]);

  // 键盘效率快捷键：⌘K 打开命令面板，↑/↓ 切换同目录页面，Esc 退出角色视角 / 取消内联新增
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || mobileInspectorOpen || mobileAuditDrawerOpen || createDrawerOpen || draggingId) return;
      if (e.target !== document.body && !studioRef.current?.contains(e.target as Node)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.closest('.ant-select'));

      if (e.key === 'Escape') {
        if (cmdOpen) {
          setCmdOpen(false);
          return;
        }
        if (inlineAddOpen) {
          setInlineAddOpen(false);
          return;
        }
        if (roleLensId !== 'EDIT') {
          void handleChangeRoleLens('EDIT');
        }
        return;
      }

      if (inEditable || createDrawerOpen || cmdOpen || activeDirPages.length <= 1) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = activeDirPages.findIndex((p) => p.id === activePage?.id);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (curIdx + 1) % activeDirPages.length
            : (curIdx - 1 + activeDirPages.length) % activeDirPages.length;
        const nextPage = activeDirPages[nextIdx];
        if (nextPage) {
          setActivePageId(nextPage.id);
          setSelectedNodeId(nextPage.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    mobileInspectorOpen,
    mobileAuditDrawerOpen,
    draggingId,
    activeDirPages,
    activePage?.id,
    cmdOpen,
    createDrawerOpen,
    handleChangeRoleLens,
    inlineAddOpen,
    roleLensId,
  ]);

  const commandQuickActions = useMemo<CommandPaletteAction[]>(
    () => [
      {
        id: 'toggle-mode',
        label: studioMode === 'canvas' ? '切换至空间拓扑视图' : '切换至导航画布视图',
        subLabel: studioMode === 'canvas' ? '4 列贝塞尔全景架构蓝图' : '1:1 实时导航壳编排',
        icon: studioMode === 'canvas' ? <Network className="h-3.5 w-3.5" /> : <LayoutPanelTop className="h-3.5 w-3.5" />,
        onRun: () => setStudioMode((m) => (m === 'canvas' ? 'topology' : 'canvas')),
      },
      {
        id: 'new-menu',
        label: '新建菜单或目录节点',
        subLabel: '创建顶级目录、业务页面或操作权限',
        icon: <Plus className="h-3.5 w-3.5" />,
        onRun: () => openCreateDrawer(null),
      },
      {
        id: 'open-audit',
        label: auditIssues.length > 0 ? `查看结构巡检（${auditIssues.length} 项提示）` : '打开菜单结构巡检',
        subLabel: '快速定位隐藏生效项与排序冲突',
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
        onRun: () => setAuditOpen(true),
      },
      ...(activePage && !isLensMode
        ? [
            {
              id: 'grow-crud',
              label: `为「${activePage.title}」补全常用操作权限`,
              subLabel: '一键补齐查看 / 新建 / 编辑 / 删除 / 导出',
              icon: <Sparkles className="h-3.5 w-3.5" />,
              onRun: () => void handleGrowCrudButtons(activePage),
            },
          ]
        : []),
    ],
    [studioMode, auditIssues.length, activePage, isLensMode, openCreateDrawer]
  );

  // 内联快速新增按钮权限（输入名称自动推导权限标识，回车即存）
  const suggestPermSlug = (titleText: string) => {
    const t = titleText.trim();
    if (t.includes('导出')) return 'export';
    if (t.includes('导入')) return 'import';
    if (t.includes('删除') || t.includes('作废')) return 'delete';
    if (t.includes('新建') || t.includes('新增') || t.includes('创建')) return 'create';
    if (t.includes('编辑') || t.includes('修改')) return 'edit';
    if (t.includes('审批') || t.includes('审核')) return 'approve';
    if (t.includes('查看') || t.includes('详情')) return 'view';
    if (t.includes('打印')) return 'print';
    if (t.includes('分享') || t.includes('分配')) return 'assign';
    return 'action';
  };

  const handleQuickAddButton = async () => {
    if (!activePage || savingInlineBtn) return;
    const titleTrim = inlineBtnTitle.trim();
    if (!titleTrim) {
      pushToast('请输入操作名称', 'warning');
      return;
    }
    const prefix = activePage.featureKey?.replace(/\./g, ':') || activePage.menuKey;
    const finalPerms = inlineBtnPerms.trim() || `${prefix}:${suggestPermSlug(titleTrim)}`;
    setSavingInlineBtn(true);
    try {
      const created = await createAdminMenu({
        parentId: activePage.id,
        menuKey: `${activePage.menuKey}_${suggestPermSlug(titleTrim)}_${Date.now().toString().slice(-3)}`,
        menuType: 'F',
        title: titleTrim,
        perms: finalPerms,
        featureKey: activePage.featureKey || '',
        sortOrder: (activePageButtons.length + 1) * 10,
        visible: false,
        status: 'active',
      });
      setInlineBtnTitle('');
      setInlineBtnPerms('');
      setInlineAddOpen(false);
      await loadMenusAndRoles();
      void refreshRuntimeConfig();
      setSelectedNodeId(created.id);
      pushToast(`已新增操作「${created.title}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '新增操作失败', 'error');
    } finally {
      setSavingInlineBtn(false);
    }
  };

  const openNodeInspectorDrawer = (node: SysMenuNode) => {
    setSelectedNodeId(node.id);
    setMobileInspectorOpen(true);
  };

  return (
    <div ref={studioRef} className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-white">
      {loadFailed && (
        <div role="alert" className="flex items-center justify-between gap-2 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          {menuTree.length ? '刷新失败，当前显示上次加载的菜单' : '菜单加载失败'}
          <button type="button" disabled={loading} onClick={() => void loadMenusAndRoles()} className="oa-btn-ghost h-8 px-3">重新加载</button>
        </div>
      )}
      {/* 手机与平板竖屏 (<1024px) 黄金双行命令条 */}
      <div className="shrink-0 space-y-2 border-b border-[#E2E8F0] bg-white px-3 py-2 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <SegmentedTabs
            layoutId="admin-menu-studio-mode-m"
            className="!flex-nowrap shrink-0"
            value={studioMode}
            onChange={(v) => setStudioMode(v as 'canvas' | 'topology')}
            options={[
              {
                value: 'canvas',
                label: '导航画布',
                icon: <LayoutPanelTop className="h-3.5 w-3.5" />,
              },
              {
                value: 'topology',
                label: '空间拓扑',
                icon: <Network className="h-3.5 w-3.5" />,
              },
            ]}
          />

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE3EE] bg-[#FAFBFD] text-slate-500 transition hover:border-[#93B4FD] hover:text-[#2356D8]"
              title="搜索菜单、路由或指令"
              aria-label="搜索菜单"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadMenusAndRoles()}
              className="oa-btn-refresh h-9 w-9 p-0"
              title="刷新菜单树"
              aria-label="刷新菜单树"
            >
              <DuoOrbitRefreshIcon spinning={loading} className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => openCreateDrawer(null)}
              className="oa-btn-create h-9 text-xs"
            >
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              <span>新建</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <CraftCombobox
            value={roleLensId}
            options={roleLensOptions}
            onChange={(val) => void handleChangeRoleLens(val)}
            leadingIcon={
              <Eye
                className={`h-3.5 w-3.5 ${isLensMode ? 'text-[#2356D8]' : 'text-slate-400'}`}
              />
            }
            activeAccent={isLensMode}
            onClear={() => void handleChangeRoleLens('EDIT')}
            searchPlaceholder="搜索角色视角..."
            panelWidth={244}
            className="min-w-0 flex-1"
          />

          <button
            type="button"
            onClick={() => setMobileAuditDrawerOpen(true)}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              auditIssues.length > 0
                ? 'border-amber-200 bg-amber-50/80 text-[#B45309]'
                : 'border-emerald-200/80 bg-emerald-50/70 text-[#0F8A5F]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                auditIssues.length > 0 ? 'bg-[#D97706]' : 'bg-[#0F8A5F]'
              }`}
            />
            <span className="tabular-nums">
              {auditIssues.length > 0 ? `巡检 ${auditIssues.length} 项` : '结构健康'}
            </span>
          </button>
        </div>
      </div>

      {/* 桌面与平板横屏 (>=1024px) 全出血 48px 极简顶部命令条 */}
      <div className="hidden h-12 shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 lg:flex xl:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <SegmentedTabs
            layoutId="admin-menu-studio-mode"
            value={studioMode}
            onChange={(v) => setStudioMode(v as 'canvas' | 'topology')}
            options={[
              {
                value: 'canvas',
                label: '导航画布',
                icon: <LayoutPanelTop className="h-3.5 w-3.5" />,
              },
              {
                value: 'topology',
                label: '空间拓扑',
                icon: <Network className="h-3.5 w-3.5" />,
              },
            ]}
          />

          <span className="hidden h-4 w-px bg-[#E2E8F0] sm:block" />

          {/* Role Lens 富状态角色视角选择器（可搜索、带视野色点与人数、一键清除） */}
          <CraftCombobox
            value={roleLensId}
            options={roleLensOptions}
            onChange={(val) => void handleChangeRoleLens(val)}
            leadingIcon={
              <Eye
                className={`h-3.5 w-3.5 ${isLensMode ? 'text-[#2356D8]' : 'text-slate-400'}`}
              />
            }
            activeAccent={isLensMode}
            onClear={() => void handleChangeRoleLens('EDIT')}
            searchPlaceholder="搜索角色视角..."
            panelWidth={244}
            className="w-[152px]"
          />

          {/* 轻量智能巡检触发器（去重框化） */}
          <Popover
            open={auditOpen}
            onOpenChange={setAuditOpen}
            trigger="click"
            placement="bottomLeft"
            content={
              <div className="w-[340px] space-y-2 p-1 text-xs">
                <div className="flex items-center justify-between border-b border-[#EDF2F7] pb-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-800">菜单结构巡检</span>
                    <span className="tabular-nums text-[11px] text-slate-400">
                      {auditIssues.length} 项
                    </span>
                  </div>
                  {auditIssues.some((i) => i.fixable) && (
                    <button
                      type="button"
                      disabled={fixingAllIssues}
                      onClick={() => void handleFixAllAuditIssues()}
                      className="inline-flex items-center gap-1 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FF] disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{fixingAllIssues ? '修复中…' : '一键修复全部'}</span>
                    </button>
                  )}
                </div>
                {auditIssues.length === 0 ? (
                  <div className="flex items-center gap-2 py-4 text-[#0F8A5F]">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>全部 {flatMenus.length} 项菜单结构均健康</span>
                  </div>
                ) : (
                  <div className="sidebar-scroll max-h-64 divide-y divide-[#F1F5F9] overflow-y-auto">
                    {auditIssues.map((issue) => (
                      <div
                        key={issue.id}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            focusAnyNode(issue.node);
                            setAuditOpen(false);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-semibold text-slate-800 hover:text-[#2356D8]">
                            {issue.node.title}
                          </div>
                          <div className="truncate text-[11px] text-[#B45309]">{issue.summary}</div>
                        </button>
                        {issue.fixable && (
                          <button
                            type="button"
                            onClick={() => void handleFixAuditIssue(issue)}
                            className="shrink-0 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-semibold text-[#B45309] transition hover:bg-amber-100"
                          >
                            修复
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            }
          >
            <button
              type="button"
              className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition ${
                auditIssues.length > 0
                  ? 'text-[#B45309] hover:bg-amber-50'
                  : 'text-[#0F8A5F] hover:bg-emerald-50'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  auditIssues.length > 0 ? 'bg-[#D97706]' : 'bg-[#0F8A5F]'
                }`}
              />
              <span className="tabular-nums">
                {auditIssues.length > 0 ? `巡检 ${auditIssues.length} 项` : '结构健康'}
              </span>
            </button>
          </Popover>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* Raycast / Linear 式 ⌘K 玻璃态命令面板触发按钮 */}
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="group inline-flex h-8 w-44 items-center justify-between gap-2 rounded-lg border border-[#DCE3EE] bg-[#FAFBFD] px-2.5 text-xs text-slate-400 transition hover:border-[#BAC6D8] hover:bg-white hover:text-slate-600 active:scale-[0.99] xl:w-52"
            title="搜索菜单、路由、权限码或指令 (⌘K)"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
              <Search className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:text-[#2356D8]" />
              <span className="truncate">快搜菜单 / 指令</span>
            </span>
            <kbd className="oa-kbd shrink-0">⌘K</kbd>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadMenusAndRoles()}
            className="oa-btn-refresh h-8 w-8 p-0"
            title="刷新菜单树"
            aria-label="刷新菜单树"
          >
            <DuoOrbitRefreshIcon spinning={loading} className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => openCreateDrawer(null)}
            className="oa-btn-create h-8 text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            <span>新建菜单</span>
          </button>
        </div>
      </div>

      {/* 主工作区：全出血 1px 细线分栏（彻底消除 5 层盒中盒嵌套） */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {studioMode === 'canvas' ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragCancel={() => setDraggingId(null)}
            onDragEnd={(e) => void handleDragEnd(e)}
          >
            {/* M1：全出血极简实时导航画布 */}
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
              {/* Vercel / Linear 式底线一级目录栏（去框化、悬停才显拖拽手势、9+ 目录完整铺展） */}
              <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#FAFBFD] px-3">
                <div className="relative flex min-w-0 flex-1 items-center">
                  <div
                    ref={topDirScrollRef}
                    style={{
                      maskImage:
                        'linear-gradient(to right, black 0%, black calc(100% - 36px), transparent 100%)',
                      WebkitMaskImage:
                        'linear-gradient(to right, black 0%, black calc(100% - 36px), transparent 100%)',
                    }}
                    className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto pr-8"
                  >
                    <SortableContext
                      items={menuTree.map((d) => d.id)}
                      strategy={horizontalListSortingStrategy}
                    >
                      {menuTree.map((dir) => {
                        const dirHasIssue =
                          issueNodeIdSet.has(dir.id) ||
                          collectDirPages(dir).some((p) => issueNodeIdSet.has(p.id));
                        return (
                          <SortableDirPill
                            key={dir.id}
                            dir={dir}
                            active={activeDir?.id === dir.id}
                            granted={isNodeGrantedInRoleLens(dir, activeLensGrant, activeLensIsSuper)}
                            isLensMode={isLensMode}
                            hasIssue={dirHasIssue}
                            onSelect={() => {
                              setActiveDirId(dir.id);
                              setSelectedNodeId(dir.id);
                            }}
                          />
                        );
                      })}
                    </SortableContext>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      topDirScrollRef.current?.scrollBy({ left: -180, behavior: 'smooth' })
                    }
                    className="flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-white hover:text-slate-700"
                    title="向左滚动目录"
                    aria-label="向左滚动目录"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      topDirScrollRef.current?.scrollBy({ left: 180, behavior: 'smooth' })
                    }
                    className="flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-white hover:text-slate-700"
                    title="向右滚动目录"
                    aria-label="向右滚动目录"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  {!isLensMode && (
                    <Tooltip title="新增一级目录">
                      <button
                        type="button"
                        onClick={() => openCreateDrawer(null)}
                        className="ml-0.5 flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                        aria-label="新增一级目录"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>

              {/* 手机端 (<768px) 菜单列表 → 点击弹出属性配置抽屉（彻底告别左右挤压） */}
              <div className="sidebar-scroll flex-1 space-y-2.5 overflow-y-auto bg-[#F7F9FC] p-3 pb-6 md:hidden">
                {activeDir && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <FolderTree className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {activeDir.title}
                        </span>
                        <span className="rounded-full bg-[#F3F6FA] px-1.5 py-0.5 text-[10.5px] tabular-nums text-slate-500">
                          {activeDirPages.length} 页
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openNodeInspectorDrawer(activeDir)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-[#FAFBFD] px-2.5 text-[11.5px] font-medium text-slate-700"
                      >
                        <SlidersHorizontal className="h-3 w-3 text-[#2356D8]" />
                        <span>目录属性</span>
                      </button>
                      {!isLensMode && (
                        <button
                          type="button"
                          onClick={() => openCreateDrawer(activeDir)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 text-[11.5px] font-semibold text-[#1D46B8]"
                        >
                          <Plus className="h-3 w-3" />
                          <span>页面</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {activeDirPages.length === 0 ? (
                  <div className="rounded-xl border border-[#E2E8F0] bg-white py-10 text-center text-xs text-slate-400">
                    该目录下暂无页面菜单
                  </div>
                ) : (
                  activeDirPages.map((pg) => {
                    const isExpanded = activePage?.id === pg.id;
                    const PgIcon = getNavIcon(pg.icon, FileCode2);
                    const pgButtons = getPageButtons(pg);
                    const granted = isNodeGrantedInRoleLens(pg, activeLensGrant, activeLensIsSuper);

                    return (
                      <div
                        key={pg.id}
                        className={`overflow-hidden rounded-xl border bg-white transition ${
                          isExpanded ? 'border-[#93B4FD] shadow-[0_2px_10px_rgba(35,86,216,0.07)]' : 'border-[#DCE4F0]'
                        } ${isLensMode && !granted ? 'opacity-50' : ''}`}
                      >
                        <div
                          onClick={() => {
                            setActivePageId(pg.id);
                            setSelectedNodeId(pg.id);
                          }}
                          className="flex cursor-pointer items-center justify-between gap-2.5 px-3.5 py-3"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                isExpanded
                                  ? 'bg-[#2356D8] text-white'
                                  : 'bg-[#EEF3FF] text-[#2356D8]'
                              }`}
                            >
                              <PgIcon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[13px] font-semibold text-slate-900">
                                  {pg.title}
                                </span>
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                    pg.visible && pg.status === 'active'
                                      ? 'bg-[#0F8A5F]'
                                      : 'bg-slate-300'
                                  }`}
                                />
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                                <span className="truncate font-mono" title={pg.path || '未配置路由'}>
                                  {pg.path
                                    ? `/${pg.path.split('/').filter(Boolean).slice(-2).join('/')}`
                                    : '未配置路由'}
                                </span>
                                <span>·</span>
                                <span className="shrink-0 tabular-nums">{pgButtons.length} 项操作</span>
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex shrink-0 items-center gap-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {!isLensMode && (
                              <SpringSwitch
                                checked={Boolean(pg.visible)}
                                disabled={togglingVisId === pg.id}
                                onChange={() => void handleToggleVisible(pg)}
                                ariaLabel={`切换${pg.title}可见性`}
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => openNodeInspectorDrawer(pg)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/75 px-2.5 text-[11.5px] font-semibold text-[#1D46B8]"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>配置</span>
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="border-t border-[#EDF2F7] bg-[#FAFBFD]/85 px-3.5 py-2.5">
                            <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-700">
                                页面操作权限 ({pgButtons.length})
                              </span>
                              {!isLensMode && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={creatingCrud}
                                    onClick={() => void handleGrowCrudButtons(pg)}
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#DCE3EE] bg-white px-2 text-[11px] font-medium text-slate-600"
                                  >
                                    <Sparkles className="h-3 w-3 text-[#2356D8]" />
                                    <span>补全常用</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openCreateDrawer(pg)}
                                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[#EEF3FF] px-2 text-[11px] font-semibold text-[#1D46B8]"
                                  >
                                    <Plus className="h-3 w-3" />
                                    <span>加操作</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            {pgButtons.length === 0 ? (
                              <div className="py-2 text-[11.5px] text-slate-400">
                                暂无独立按钮权限
                              </div>
                            ) : (
                              <div className="-mx-3.5 divide-y divide-[#EDF2F7] border-t border-[#EDF2F7] bg-white">
                                {pgButtons.map((btn) => {
                                  const enabled = btn.status === 'active';
                                  const sens = isSensitivePerm(btn.title, btn.perms);
                                  return (
                                    <div
                                      key={btn.id}
                                      onClick={() => openNodeInspectorDrawer(btn)}
                                      className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 px-3.5 py-2 text-xs transition active:bg-[#F8FAFF]"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                          {sens ? (
                                            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                                          ) : (
                                            <span
                                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                                enabled ? 'bg-[#0F8A5F]' : 'bg-slate-300'
                                              }`}
                                            />
                                          )}
                                          <span className="truncate font-medium text-slate-900">
                                            {btn.title}
                                          </span>
                                        </div>
                                        {btn.perms && (
                                          <div className="mt-0.5 truncate pl-3 font-mono text-[10.5px] text-slate-400">
                                            {btn.perms}
                                          </div>
                                        )}
                                      </div>
                                      <div
                                        className="flex shrink-0 items-center gap-2"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {!isLensMode && (
                                          <SpringSwitch
                                            checked={enabled}
                                            onChange={() => void handleToggleButtonStatus(btn)}
                                            ariaLabel={`切换${btn.title}状态`}
                                          />
                                        )}
                                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* 平板与桌面端 (>=768px)：左侧页面菜单栏 + 中央编辑式权限明细画布 */}
              <div className="hidden min-h-0 flex-1 overflow-hidden md:flex">
                {/* 左侧页面菜单栏（平板 196px / 桌面 224px） */}
                <div className="flex w-[196px] shrink-0 flex-col border-r border-[#E2E8F0] bg-[#FAFBFD]/70 xl:w-[224px]">
                  <div className="flex items-center justify-between px-3.5 py-2.5 text-[11px]">
                    <span className="truncate font-semibold text-slate-500">
                      {activeDir?.title || '目录'} · {activeDirPages.length}
                    </span>
                    {activeDir && !isLensMode && (
                      <button
                        type="button"
                        onClick={() => openCreateDrawer(activeDir)}
                        className="font-medium text-[#2356D8] hover:underline"
                      >
                        + 页面
                      </button>
                    )}
                  </div>

                  <div className="sidebar-scroll flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
                    {loading && menuTree.length === 0 ? (
                      <div className="space-y-1.5 pt-1">
                        {[1, 2, 3, 4, 5].map((i) => (
                          <div key={i} className="flex items-center gap-2 rounded-lg px-2 py-2">
                            <span className="oa-skeleton h-5 w-5 shrink-0 rounded-md" />
                            <span className="oa-skeleton h-3.5 flex-1 rounded" />
                          </div>
                        ))}
                      </div>
                    ) : activeDirPages.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-400">
                        该目录下暂无页面菜单
                      </div>
                    ) : (
                      <SortableContext
                        items={activeDirPages.map((p) => p.id)}
                        strategy={verticalListSortingStrategy}
                      >
                        {activeDirPages.map((pg) => (
                          <SortablePageRow
                            key={pg.id}
                            page={pg}
                            active={activePage?.id === pg.id}
                            granted={isNodeGrantedInRoleLens(pg, activeLensGrant, activeLensIsSuper)}
                            isLensMode={isLensMode}
                            hasIssue={issueNodeIdSet.has(pg.id)}
                            togglingVis={togglingVisId === pg.id}
                            onSelect={() => {
                              setActivePageId(pg.id);
                              setSelectedNodeId(pg.id);
                            }}
                            onToggleVisible={() => void handleToggleVisible(pg)}
                          />
                        ))}
                      </SortableContext>
                    )}
                  </div>
                </div>

                {/* 中央画布：编辑排版风格 */}
                <div className="sidebar-scroll flex min-w-0 flex-1 flex-col overflow-y-auto bg-white px-5 py-4 xl:px-7 xl:py-5">
                  {activePage ? (
                    (() => {
                      const ActivePageIcon = getNavIcon(activePage.icon, FileCode2);
                      const grantedRoles = roles.filter((r) => {
                        const snap = roleGrantsCache[r.id] || null;
                        return snap
                          ? isNodeGrantedInRoleLens(activePage, snap, isSuperAdminRoleItem(r))
                          : isSuperAdminRoleItem(r);
                      });
                      const coveragePct =
                        roles.length > 0
                          ? Math.round((grantedRoles.length / roles.length) * 100)
                          : 0;
                      const scopeGroups = [
                        { code: 'ALL', label: '全公司', dot: '#2356D8' },
                        { code: 'DEPT_AND_SUB', label: '本部门及下级', dot: '#0E7490' },
                        { code: 'BUSINESS_RELATED', label: '业务关联', dot: '#4338CA' },
                        { code: 'SELF_ONLY', label: '仅本人', dot: '#64748B' },
                      ].map((g) => {
                        const groupRoles = roles.filter((r) => r.dataScope === g.code);
                        const groupGranted = groupRoles.filter((r) =>
                          grantedRoles.some((gr) => gr.id === r.id)
                        );
                        return { ...g, all: groupRoles, granted: groupGranted };
                      }).filter((g) => g.all.length > 0);

                      const hoveredRole = hoveredRoleId
                        ? roles.find((r) => r.id === hoveredRoleId) || null
                        : null;
                      const hoveredRoleGrant = hoveredRoleId
                        ? roleGrantsCache[hoveredRoleId] || null
                        : null;
                      const hoveredRoleIsSuper = isSuperAdminRoleItem(hoveredRole);

                      return (
                        <motion.div
                          key={activePage.id}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                          className="space-y-6"
                        >
                          {/* 页面极简标题上下文（无盒中盒） */}
                          <div className="flex items-start justify-between gap-4 border-b border-[#EDF2F7] pb-4">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2.5">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8]">
                                  <ActivePageIcon className="h-4 w-4" />
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <h2 className="truncate text-[16px] font-semibold tracking-tight text-slate-900">
                                      {activePage.title}
                                    </h2>
                                    <span
                                      className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                        activePage.visible && activePage.status === 'active'
                                          ? 'text-[#0F8A5F]'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full ${
                                          activePage.visible && activePage.status === 'active'
                                            ? 'bg-[#0F8A5F]'
                                            : 'bg-slate-300'
                                        }`}
                                      />
                                      {activePage.status !== 'active'
                                        ? '已停用'
                                        : activePage.visible
                                        ? '导航可见'
                                        : '导航隐藏'}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-slate-400">
                                    {activePage.path && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          triggerCopy(
                                            `page-path:${activePage.id}`,
                                            activePage.path,
                                            `已复制路由 ${activePage.path}`
                                          )
                                        }
                                        className={`inline-flex items-center gap-1 font-mono transition ${
                                          copiedToken === `page-path:${activePage.id}`
                                            ? 'text-[#0F8A5F]'
                                            : 'hover:text-[#2356D8]'
                                        }`}
                                        title="点击复制路由"
                                      >
                                        <span>{activePage.path}</span>
                                        {copiedToken === `page-path:${activePage.id}` ? (
                                          <Check className="h-3 w-3" />
                                        ) : (
                                          <Copy className="h-3 w-3 opacity-60" />
                                        )}
                                      </button>
                                    )}
                                    <span>·</span>
                                    <span className="tabular-nums">
                                      {activePageButtons.length} 项操作
                                    </span>
                                    <span>·</span>
                                    <span className="tabular-nums">
                                      {grantedRoles.length}/{roles.length} 角色可访问
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openNodeInspectorDrawer(activePage)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/75 px-3 text-xs font-semibold text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white lg:hidden"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                                <span>属性配置</span>
                              </button>
                              {isLensMode && (
                                <div className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-medium text-[#1D46B8]">
                                  <span>{activeLensRole?.name || ''}视角</span>
                                  <button
                                    type="button"
                                    onClick={() => void handleChangeRoleLens('EDIT')}
                                    className="text-[11px] underline hover:opacity-80"
                                  >
                                    退出
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Section 1: 页面操作权限（悬停角色实时交叉高亮 + 内联极速新增操作） */}
                          <div>
                            <div className="mb-2.5 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-[12.5px] font-semibold text-slate-900">
                                  页面操作权限
                                </span>
                                <span className="text-xs tabular-nums text-slate-400">
                                  {activePageButtons.length}
                                </span>
                                {activePageButtons.some((b) => b.perms) && (
                                  <Tooltip title="复制本页全部权限标识">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const allPerms = activePageButtons
                                          .map((b) => b.perms)
                                          .filter(Boolean)
                                          .join('\n');
                                        triggerCopy(
                                          `all-perms:${activePage.id}`,
                                          allPerms,
                                          `已复制 ${activePageButtons.filter((b) => b.perms).length} 项权限标识`
                                        );
                                      }}
                                      className={`inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] transition ${
                                        copiedToken === `all-perms:${activePage.id}`
                                          ? 'bg-emerald-50 font-medium text-[#0F8A5F]'
                                          : 'text-slate-400 hover:bg-[#F3F6FA] hover:text-slate-700'
                                      }`}
                                    >
                                      {copiedToken === `all-perms:${activePage.id}` ? (
                                        <>
                                          <Check className="h-3 w-3" />
                                          <span>已复制</span>
                                        </>
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                  </Tooltip>
                                )}
                                {hoveredRole && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                                    <Eye className="h-3 w-3" />
                                    <span>正在高亮「{hoveredRole.name}」权限</span>
                                  </span>
                                )}
                              </div>
                              {!isLensMode && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={creatingCrud}
                                    onClick={() => void handleGrowCrudButtons(activePage)}
                                    className="oa-btn-soft h-7 px-2.5 text-[11.5px]"
                                  >
                                    <Sparkles className="h-3 w-3 text-[#2356D8]" />
                                    <span>{creatingCrud ? '补全中…' : '补全常用'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setInlineAddOpen((v) => !v)}
                                    className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-semibold transition active:scale-[0.98] ${
                                      inlineAddOpen
                                        ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                                        : 'border-[#C7D8FE] bg-[#EEF3FF]/70 text-[#1D46B8] hover:border-[#93B4FD] hover:bg-[#EEF3FF]'
                                    }`}
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    <span>新增操作</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            {activePageButtons.length === 0 && !inlineAddOpen ? (
                              <div className="flex items-center justify-between border-y border-[#EDF2F7] py-5 text-xs text-slate-400">
                                <span>该页面暂未配置独立操作权限</span>
                                {!isLensMode && (
                                  <button
                                    type="button"
                                    onClick={() => void handleGrowCrudButtons(activePage)}
                                    className="inline-flex items-center gap-1 font-medium text-[#2356D8] hover:underline"
                                  >
                                    <span>一键生成常用操作</span>
                                    <ArrowRight className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="divide-y divide-[#F1F5F9] border-y border-[#EDF2F7]">
                                {activePageButtons.map((btn) => {
                                  const isSel = selectedNode?.id === btn.id;
                                  const enabled = btn.status === 'active';
                                  const sens = isSensitivePerm(btn.title, btn.perms);
                                  const granted = isNodeGrantedInRoleLens(
                                    btn,
                                    activeLensGrant,
                                    activeLensIsSuper
                                  );
                                  const hoverGranted = hoveredRole
                                    ? hoveredRoleGrant
                                      ? isNodeGrantedInRoleLens(
                                          btn,
                                          hoveredRoleGrant,
                                          hoveredRoleIsSuper
                                        )
                                      : hoveredRoleIsSuper
                                    : null;
                                  const btnRoleCount = roles.filter((r) => {
                                    const snap = roleGrantsCache[r.id] || null;
                                    return snap
                                      ? isNodeGrantedInRoleLens(btn, snap, isSuperAdminRoleItem(r))
                                      : isSuperAdminRoleItem(r);
                                  }).length;

                                  return (
                                    <div
                                      key={btn.id}
                                      tabIndex={0}
                                      aria-label={`查看${btn.title}属性`}
                                      onKeyDown={(event) => {
                                        if (event.target !== event.currentTarget) return;
                                        if (event.key === 'Enter' || event.key === ' ') {
                                          event.preventDefault();
                                          setSelectedNodeId(btn.id);
                                        }
                                      }}
                                      onClick={() => setSelectedNodeId(btn.id)}
                                      className={`group flex cursor-pointer items-center justify-between gap-3 px-2.5 py-2.5 text-xs transition-all duration-150 ${
                                        hoverGranted === true
                                          ? 'bg-[#EEF3FF]/80'
                                          : isSel
                                          ? 'bg-[#F5F8FF]'
                                          : 'hover:bg-[#FAFBFD]'
                                      } ${
                                        hoverGranted === false
                                          ? 'opacity-35'
                                          : isLensMode && !granted
                                          ? 'opacity-40'
                                          : ''
                                      }`}
                                    >
                                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                        {sens ? (
                                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                                        ) : (
                                          <span
                                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                              enabled ? 'bg-[#0F8A5F]' : 'bg-slate-300'
                                            }`}
                                          />
                                        )}
                                        {renamingBtnId === btn.id ? (
                                          <input
                                            autoFocus
                                            aria-label="重命名操作"
                                            value={renamingTitle}
                                            onClick={(e) => e.stopPropagation()}
                                            onChange={(e) => setRenamingTitle(e.target.value)}
                                            onBlur={() => void handleCommitInlineRename(btn)}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                                e.preventDefault();
                                                e.currentTarget.blur();
                                              } else if (e.key === 'Escape') {
                                                e.stopPropagation();
                                                setRenamingBtnId(null);
                                              }
                                            }}
                                            className="h-6 w-36 rounded-md border border-[#2356D8] bg-white px-2 text-xs font-medium text-slate-900 outline-none ring-2 ring-[#2356D8]/15"
                                          />
                                        ) : (
                                          <span
                                            onDoubleClick={(e) => {
                                              if (isLensMode) return;
                                              e.stopPropagation();
                                              setRenamingBtnId(btn.id);
                                              setRenamingTitle(btn.title);
                                            }}
                                            title={isLensMode ? btn.title : '双击可快速重命名'}
                                            className={`truncate text-[12.5px] font-medium ${
                                              isSel || hoverGranted === true
                                                ? 'font-semibold text-[#1D46B8]'
                                                : enabled
                                                ? 'text-slate-900'
                                                : 'text-slate-400 line-through'
                                            }`}
                                          >
                                            {btn.title}
                                          </span>
                                        )}
                                        {sens && (
                                          <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                                            敏感
                                          </span>
                                        )}
                                        {btn.perms && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              triggerCopy(
                                                `btn-perm:${btn.id}`,
                                                btn.perms,
                                                `已复制 ${btn.perms}`
                                              );
                                            }}
                                            className={`hidden items-center gap-1 truncate font-mono text-[11px] transition sm:inline-flex ${
                                              copiedToken === `btn-perm:${btn.id}`
                                                ? 'text-[#0F8A5F]'
                                                : 'text-slate-400 hover:text-[#2356D8]'
                                            }`}
                                            title="点击复制权限标识"
                                          >
                                            <span className="truncate">{btn.perms}</span>
                                            {copiedToken === `btn-perm:${btn.id}` && (
                                              <Check className="h-3 w-3 shrink-0" />
                                            )}
                                          </button>
                                        )}
                                      </div>

                                      <div
                                        className="flex shrink-0 items-center gap-2.5"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <span className="tabular-nums text-[11px] text-slate-400">
                                          {btnRoleCount}/{roles.length} 角色
                                        </span>
                                        {!isLensMode && !btn.isSystem && (
                                          <InlineConfirmDelete
                                            variant="icon"
                                            label="删除操作"
                                            confirmLabel="确认删除"
                                            ariaLabel={`删除${btn.title}`}
                                            onConfirm={() => handleDeleteNode(btn)}
                                            className="opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
                                          />
                                        )}
                                        {isLensMode ? (
                                          granted ? (
                                            <span className="text-[11px] font-medium text-[#0F8A5F]">
                                              可用
                                            </span>
                                          ) : (
                                            <Lock className="h-3.5 w-3.5 text-slate-400" />
                                          )
                                        ) : (
                                          <SpringSwitch
                                            checked={enabled}
                                            onChange={() => void handleToggleButtonStatus(btn)}
                                            ariaLabel={`切换${btn.title}状态`}
                                          />
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}

                                {/* 内联极速新增行（平滑展开，回车直落库） */}
                                <AnimatePresence initial={false}>
                                  {inlineAddOpen && !isLensMode && (
                                    <motion.div
                                      initial={{ opacity: 0, height: 0 }}
                                      animate={{ opacity: 1, height: 'auto' }}
                                      exit={{ opacity: 0, height: 0 }}
                                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                                      className="overflow-hidden"
                                    >
                                      <div className="flex flex-wrap items-center gap-2 bg-[#F8FAFF] px-2.5 py-2 text-xs">
                                        <input
                                          autoFocus
                                          value={inlineBtnTitle}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setInlineBtnTitle(val);
                                            if (!inlineBtnPerms) {
                                              const pfx =
                                                activePage.featureKey?.replace(/\./g, ':') ||
                                                activePage.menuKey;
                                              if (val.trim()) {
                                                setInlineBtnPerms(`${pfx}:${suggestPermSlug(val)}`);
                                              }
                                            }
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                              e.preventDefault();
                                              void handleQuickAddButton();
                                            }
                                          }}
                                          placeholder="操作名称，如：导出台账"
                                          className="h-7 w-40 rounded-md border border-[#C7D8FE] bg-white px-2 text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                                        />
                                        <input
                                          value={inlineBtnPerms}
                                          onChange={(e) => setInlineBtnPerms(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                              e.preventDefault();
                                              void handleQuickAddButton();
                                            }
                                          }}
                                          placeholder="权限标识（可自动生成）"
                                          className="h-7 min-w-[160px] flex-1 rounded-md border border-[#E2E8F0] bg-white px-2 font-mono text-[11px] text-slate-700 outline-none focus:border-[#2356D8]"
                                        />
                                        <div className="flex shrink-0 items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={savingInlineBtn}
                                            onClick={() => void handleQuickAddButton()}
                                            className="oa-btn-brand h-7 px-2.5 text-[11px]"
                                          >
                                            {savingInlineBtn ? '保存中…' : '回车保存'}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setInlineAddOpen(false)}
                                            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-700"
                                            aria-label="取消新增操作"
                                          >
                                            <X className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    </motion.div>
                                  )}
                                </AnimatePresence>
                              </div>
                            )}
                          </div>

                          {/* Section 2: 按数据视野分层的角色访问分布（悬停任意角色实时透视上方操作权限） */}
                          <div>
                            <div className="mb-2.5 flex items-center gap-3 text-xs">
                              <span className="text-[12.5px] font-semibold text-slate-900">
                                角色访问分布
                              </span>
                              <span className="tabular-nums text-[11.5px] font-medium text-[#1D46B8]">
                                {grantedRoles.length} / {roles.length} ({coveragePct}%)
                              </span>
                              <div className="h-1 w-24 overflow-hidden rounded-full bg-[#EDF2F7]">
                                <div
                                  style={{ width: `${coveragePct}%` }}
                                  className="h-full rounded-full bg-[#2356D8] transition-all duration-300"
                                />
                              </div>
                            </div>

                            <div className="divide-y divide-[#F1F5F9] border-y border-[#EDF2F7]">
                              {scopeGroups.map((group) => (
                                <div
                                  key={group.code}
                                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
                                >
                                  <div className="flex w-[124px] shrink-0 items-center justify-between pt-0.5 text-xs">
                                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                                      <span
                                        style={{ backgroundColor: group.dot }}
                                        className="h-1.5 w-1.5 rounded-full"
                                      />
                                      <span>{group.label}</span>
                                    </span>
                                    <span className="tabular-nums text-[11px] text-slate-400">
                                      {group.granted.length}/{group.all.length}
                                    </span>
                                  </div>

                                  <div className="flex min-w-0 flex-1 flex-wrap gap-x-1 gap-y-1">
                                    {group.all.map((r) => {
                                      const isGranted = group.granted.some((g) => g.id === r.id);
                                      const isLens = roleLensId === r.id;
                                      return (
                                        <button
                                          key={r.id}
                                          type="button"
                                          onMouseEnter={() => setHoveredRoleId(r.id)}
                                          onMouseLeave={() =>
                                            setHoveredRoleId((cur) => (cur === r.id ? null : cur))
                                          }
                                          onClick={() =>
                                            void handleChangeRoleLens(isLens ? 'EDIT' : r.id)
                                          }
                                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[12px] transition ${
                                            isLens
                                              ? 'bg-[#2356D8] font-medium text-white'
                                              : isGranted
                                              ? 'font-medium text-slate-700 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                                              : 'text-slate-400 line-through hover:bg-[#F3F6FA] hover:text-slate-600'
                                          }`}
                                          title={
                                            isLens
                                              ? '点击退出角色视角'
                                              : `点击切换至「${r.name}」视角`
                                          }
                                        >
                                          {!isGranted && !isLens && (
                                            <Lock className="h-2.5 w-2.5 shrink-0 opacity-70" />
                                          )}
                                          <span>{r.name}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })()
                  ) : loading && menuTree.length === 0 ? (
                    <div className="space-y-4 py-2">
                      <div className="flex items-center gap-3 border-b border-[#EDF2F7] pb-4">
                        <span className="oa-skeleton h-8 w-8 rounded-lg" />
                        <div className="space-y-1.5">
                          <span className="oa-skeleton block h-4 w-36 rounded" />
                          <span className="oa-skeleton block h-3 w-52 rounded" />
                        </div>
                      </div>
                      {[1, 2, 3].map((row) => (
                        <div key={row} className="flex items-center justify-between py-2">
                          <span className="oa-skeleton h-3.5 w-48 rounded" />
                          <span className="oa-skeleton h-5 w-12 rounded-full" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={<span className="text-xs text-slate-400">暂无页面菜单</span>}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            <DragOverlay>
              {draggingNode ? (
                <div className="flex items-center gap-1.5 rounded-lg border border-[#2356D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#1D46B8] shadow-[0_12px_28px_rgba(35,86,216,0.22)]">
                  <FolderTree className="h-3.5 w-3.5" />
                  <span>{draggingNode.title}</span>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        ) : (
          /* M2：全宽均衡空间拓扑导航蓝图 */
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <MenuSpatialTopologyCanvas
              menuTree={menuTree}
              activeDir={activeDir}
              activePage={activePage}
              selectedNodeId={selectedNode?.id || null}
              roleGrant={activeLensGrant}
              roleLensName={activeLensRole?.name || null}
              isSuperRole={activeLensIsSuper}
              issueNodeIds={issueNodeIdSet}
              creatingCrud={creatingCrud}
              onExitRoleLens={() => void handleChangeRoleLens('EDIT')}
              onSelectDir={(dir) => {
                setActiveDirId(dir.id);
                setSelectedNodeId(dir.id);
              }}
              onSelectPage={(pg) => {
                setActivePageId(pg.id);
                setSelectedNodeId(pg.id);
              }}
              onSelectButton={(btn) => setSelectedNodeId(btn.id)}
              onToggleButtonStatus={(btn) => void handleToggleButtonStatus(btn)}
              onTogglePageVisible={(pg) => void handleToggleVisible(pg)}
              onCopyPath={(p) => triggerCopy(`m2-path:${p}`, p, `已复制路由 ${p}`)}
              onAddChild={(parent) => openCreateDrawer(parent)}
              onGrowCrud={(pg) => void handleGrowCrudButtons(pg)}
            />
            {selectedNode && (
              <div className="pointer-events-none absolute bottom-14 left-3 right-3 z-20 flex justify-start sm:bottom-4 sm:right-auto lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileInspectorOpen(true)}
                  className="pointer-events-auto inline-flex h-9 max-w-full items-center gap-2 rounded-full border border-[#C7D8FE] bg-white/95 px-3.5 text-xs font-semibold text-[#1D46B8] shadow-[0_8px_24px_rgba(35,86,216,0.16)] backdrop-blur-md"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">配置「{selectedNode.title}」属性</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* 右侧全出血属性检查器（桌面/平板横屏 >=1024px 常驻，窄屏走抽屉） */}
        <div className="hidden shrink-0 lg:flex">
          <MenuNodePropertyInspector
            node={selectedNode}
            menuTree={menuTree}
            nodeIssue={selectedNodeIssue}
            saving={savingInspector}
            onSave={handleSaveNodeProps}
            onDelete={handleDeleteNode}
            onAddChild={openCreateDrawer}
            onFixIssue={handleFixAuditIssue}
            onNotify={pushToast}
          />
        </div>
      </div>

      {/* 手机与平板竖屏 (<1024px) 节点属性配置抽屉 */}
      <Drawer
        open={mobileInspectorOpen}
        onClose={() => !savingInspector && setMobileInspectorOpen(false)}
        title={selectedNode ? `属性配置 · ${selectedNode.title}` : '节点属性配置'}
        widthClass="max-w-md"
        allowFullscreen={false}
        bodyClassName="!p-0"
      >
        <MenuNodePropertyInspector
          embeddedInDrawer
          node={selectedNode}
          menuTree={menuTree}
          nodeIssue={selectedNodeIssue}
          saving={savingInspector}
          onSave={(id, payload) => handleSaveNodeProps(id, payload, true)}
          onDelete={(node) => handleDeleteNode(node, true)}
          onAddChild={(parent) => {
            setMobileInspectorOpen(false);
            openCreateDrawer(parent);
          }}
          onFixIssue={handleFixAuditIssue}
          onNotify={pushToast}
        />
      </Drawer>

      {/* 手机与平板竖屏 (<1024px) 菜单巡检抽屉 */}
      <Drawer
        open={mobileAuditDrawerOpen}
        onClose={() => setMobileAuditDrawerOpen(false)}
        title="菜单结构巡检"
        subtitle={`${auditIssues.length} 项待处理`}
        widthClass="max-w-md"
        allowFullscreen={false}
        headerExtra={
          auditIssues.some((i) => i.fixable) ? (
            <button
              type="button"
              disabled={fixingAllIssues}
              onClick={() => void handleFixAllAuditIssues()}
              className="inline-flex items-center gap-1 rounded-md bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FF] disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3" />
              <span>{fixingAllIssues ? '修复中…' : '一键修复'}</span>
            </button>
          ) : undefined
        }
      >
        {auditIssues.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-4 text-xs font-medium text-[#0F8A5F]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>全部 {flatMenus.length} 项菜单结构均健康</span>
          </div>
        ) : (
          <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0] bg-white">
            {auditIssues.map((issue) => (
              <div
                key={issue.id}
                className="flex items-center justify-between gap-2.5 px-3.5 py-3 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    focusAnyNode(issue.node);
                    setMobileAuditDrawerOpen(false);
                    setMobileInspectorOpen(true);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate font-semibold text-slate-900">{issue.node.title}</div>
                  <div className="mt-0.5 truncate text-[11px] text-[#B45309]">{issue.summary}</div>
                </button>
                {issue.fixable && (
                  <button
                    type="button"
                    onClick={() => void handleFixAuditIssue(issue)}
                    className="h-8 shrink-0 rounded-lg bg-amber-50 px-3 text-xs font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200"
                  >
                    修复
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Drawer>

      {/* Linear / Vercel 式 ⌘K 玻璃态命令面板 */}
      <MenuCommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        nodes={flatMenus}
        quickActions={commandQuickActions}
        onSelectNode={focusAnyNode}
      />

      {/* 新建菜单 / 按钮权限抽屉 */}
      <Drawer
        open={createDrawerOpen}
        onClose={() => !savingCreate && setCreateDrawerOpen(false)}
        title="新建菜单节点"
        badge={
          <span
            className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${MENU_TYPE_META[formType].pillClass}`}
          >
            {MENU_TYPE_META[formType].label}
          </span>
        }
        widthClass="max-w-xl"
        allowFullscreen={false}
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <button
              type="button"
              disabled={savingCreate}
              onClick={() => setCreateDrawerOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={savingCreate}
              onClick={() => void handleConfirmCreate()}
              className="oa-btn-brand text-xs"
            >
              {savingCreate ? '创建中...' : '创建节点'}
            </button>
          </div>
        }
      >
        <div className="space-y-3.5 text-xs">
          <DrawerSection title="节点类型与位置" icon={<FolderTree className="h-3.5 w-3.5" />}>
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: 'M', label: '目录', icon: FolderTree },
                    { value: 'C', label: '页面菜单', icon: FileCode2 },
                    { value: 'F', label: '按钮权限', icon: KeyRound },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const act = formType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={formType === opt.value}
                      onClick={() => setFormType(opt.value)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-semibold transition ${
                        act
                          ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                          : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#CBD5E1]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-600">上级节点</label>
                <ParentNodePicker
                  value={formParentId}
                  rootValue={ROOT_PARENT_VALUE}
                  menuTree={menuTree}
                  onChange={setFormParentId}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">
                    {formType === 'F' ? '权限名称 *' : '菜单名称 *'}
                  </label>
                  <input
                    id="menu-new-title" autoFocus aria-required="true" aria-label="节点名称"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder={formType === 'F' ? '如：导出台账' : '如：客户档案'}
                    className="oa-input py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">节点编码 *</label>
                  <input
                    id="menu-new-key" aria-required="true" aria-label="节点编码"
                    value={formMenuKey}
                    onChange={(e) => setFormMenuKey(e.target.value)}
                    placeholder={formType === 'F' ? 'crm_customer_export' : 'crm_customer'}
                    className="oa-input py-1.5 font-mono"
                  />
                </div>
              </div>
            </div>
          </DrawerSection>

          <DrawerSection
            title={formType === 'F' ? '权限标识' : '路由与图标'}
            icon={formType === 'F' ? <KeyRound className="h-3.5 w-3.5" /> : <FileCode2 className="h-3.5 w-3.5" />}
            tone="indigo"
          >
            <div className="space-y-3">
              {formType === 'F' ? (
                <div>
                  <label className="mb-1 block font-semibold text-[#1D46B8]">权限标识 *</label>
                  <input
                    aria-label="权限标识" value={formPerms}
                    onChange={(e) => setFormPerms(e.target.value)}
                    placeholder="如：crm:customer:export"
                    className="oa-input py-1.5 font-mono"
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
                        aria-label="路由路径"
                    onChange={(e) => setFormPath(e.target.value)}
                        placeholder="/basics/clients"
                        className="oa-input py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">访问权限码</label>
                      <input
                        aria-label="权限标识" value={formPerms}
                        onChange={(e) => setFormPerms(e.target.value)}
                        placeholder="crm:customer:view"
                        className="oa-input py-1.5 font-mono"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {formType === 'C' && (
                      <div>
                        <label className="mb-1 block font-medium text-slate-600">前端组件</label>
                        <input
                          aria-label="前端组件" value={formComponent}
                          onChange={(e) => setFormComponent(e.target.value)}
                          placeholder="crm/CustomerArchivePage"
                          className="oa-input py-1.5 font-mono"
                        />
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">同级排序号</label>
                      <TactileStepper
                        value={formSortOrder}
                        onChange={setFormSortOrder}
                        min={0}
                        max={9999}
                        step={10}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-600">节点图标</label>
                    <IconStudioPicker value={formIcon} onChange={setFormIcon} />
                  </div>
                </>
              )}

              <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2.5">
                {formType !== 'F' && (
                  <div className="inline-flex items-center gap-2 font-medium text-slate-700">
                    <SpringSwitch checked={formVisible} onChange={setFormVisible} ariaLabel="导航显示" />
                    <span>导航显示</span>
                  </div>
                )}
                <div className="inline-flex items-center gap-2 font-medium text-slate-700">
                  <SpringSwitch
                    checked={formStatus === 'active'}
                    onChange={(c) => setFormStatus(c ? 'active' : 'disabled')}
                    ariaLabel="节点状态"
                  />
                  <StatusBadge value={formStatus === 'active' ? '生效中' : '已停用'} />
                </div>
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </div>
  );
};
