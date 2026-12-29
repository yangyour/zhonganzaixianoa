import { copyTextToClipboard } from '@/utils/clipboard';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Tooltip } from 'antd';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  FolderTree,
  GripVertical,
  KeyRound,
  Lock,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { getNavIcon } from '@/config/navIcons';
import {
  IconStudioPicker,
  InlineConfirmDelete,
  ParentNodePicker,
  SpringSwitch,
  TactileStepper,
} from '@/components/admin/AdminCraftKit';
import type {
  RoleMenuGrantSnapshot,
  SysMenuNode,
  SysMenuType,
  UpsertSysMenuPayload,
} from '@/services/api/adminFoundation.api';

function selectFromKeyboard(event: React.KeyboardEvent<HTMLElement>, select: () => void) {
  if (event.currentTarget !== event.target || event.nativeEvent.isComposing) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  select();
}

export const ROOT_PARENT_VALUE = '__ROOT__';

export const MENU_TYPE_META: Record<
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

export const PICKER_ICON_NAMES: string[] = [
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

export interface MenuTreeSelectOption {
  value: string;
  label: string;
  title: React.ReactNode;
  children?: MenuTreeSelectOption[];
}

export interface MenuAuditIssue {
  id: string;
  code: 'HIDDEN_ACTIVE' | 'MISSING_PATH' | 'MISSING_PERMS' | 'DUPLICATE_SORT';
  node: SysMenuNode;
  dirId: string | null;
  pageId: string | null;
  summary: string;
  fixable: boolean;
}

export function isSensitivePerm(title: string, perms: string): boolean {
  const combined = `${title} ${perms}`.toLowerCase();
  return (
    combined.includes('export') ||
    combined.includes('unmask') ||
    combined.includes('batchdelete') ||
    combined.includes('delete') ||
    combined.includes('导出') ||
    combined.includes('明文') ||
    combined.includes('批量删除') ||
    combined.includes('作废')
  );
}

/**
 * 收集任意目录下的所有 C 类页面菜单（兼容 M -> M -> C 嵌套结构）
 */
export function collectDirPages(dir: SysMenuNode): SysMenuNode[] {
  const out: SysMenuNode[] = [];
  const walk = (list: SysMenuNode[]) => {
    for (const item of list) {
      if (item.menuType === 'C') out.push(item);
      else if (item.menuType === 'M' && item.children?.length) walk(item.children);
    }
  };
  if (dir.children?.length) walk(dir.children);
  return out;
}

export function getPageButtons(page: SysMenuNode | null | undefined): SysMenuNode[] {
  if (!page?.children?.length) return [];
  return page.children.filter((c) => c.menuType === 'F');
}

/**
 * 实时巡检整棵菜单树，识别隐藏仍生效、缺路由、缺权限码、同级排序重复等异常
 */
export function auditMenuTree(tree: SysMenuNode[]): MenuAuditIssue[] {
  const issues: MenuAuditIssue[] = [];

  const inspectSiblings = (
    siblings: SysMenuNode[],
    dirId: string | null,
    pageId: string | null
  ) => {
    const sortSeen = new Map<number, SysMenuNode>();
    for (const node of siblings) {
      const nextDirId = node.menuType === 'M' ? (dirId || node.id) : dirId;
      const nextPageId = node.menuType === 'C' ? node.id : pageId;

      if (node.menuType !== 'F' && !node.visible && node.status === 'active') {
        issues.push({
          id: `hidden:${node.id}`,
          code: 'HIDDEN_ACTIVE',
          node,
          dirId: nextDirId,
          pageId: nextPageId,
          summary: '导航已隐藏但仍为启用态',
          fixable: true,
        });
      }

      if (node.menuType === 'C' && !node.path?.trim()) {
        issues.push({
          id: `path:${node.id}`,
          code: 'MISSING_PATH',
          node,
          dirId: nextDirId,
          pageId: nextPageId,
          summary: '页面缺少路由路径',
          fixable: false,
        });
      }

      if (node.menuType === 'F' && !node.perms?.trim()) {
        issues.push({
          id: `perms:${node.id}`,
          code: 'MISSING_PERMS',
          node,
          dirId: nextDirId,
          pageId: nextPageId,
          summary: '按钮缺少权限标识',
          fixable: false,
        });
      }

      if (node.menuType !== 'F') {
        const prev = sortSeen.get(node.sortOrder);
        if (prev) {
          issues.push({
            id: `sort:${node.id}`,
            code: 'DUPLICATE_SORT',
            node,
            dirId: nextDirId,
            pageId: nextPageId,
            summary: `与「${prev.title}」同级排序号重复 (${node.sortOrder})`,
            fixable: true,
          });
        } else {
          sortSeen.set(node.sortOrder, node);
        }
      }

      if (node.children?.length) {
        inspectSiblings(node.children, nextDirId, nextPageId);
      }
    }
  };

  inspectSiblings(tree, null, null);
  return issues;
}

/**
 * 判断某个菜单节点在指定「角色视角」下是否可见/已授权
 */
export function isNodeGrantedInRoleLens(
  node: SysMenuNode,
  grant: RoleMenuGrantSnapshot | null,
  isSuperRole: boolean
): boolean {
  if (!grant) return true;
  if (node.status === 'disabled') return false;
  if (node.menuType !== 'F' && !node.visible) return false;
  if (isSuperRole) return true;

  if (node.menuType === 'F') {
    if (grant.menuIds.includes(node.id)) return true;
    if (node.perms && grant.actionPerms.includes(node.perms)) return true;
    return false;
  }

  if (grant.menuIds.length > 0) {
    if (grant.menuIds.includes(node.id)) return true;
    if (node.menuType === 'M') {
      return collectDirPages(node).some((p) => grant.menuIds.includes(p.id));
    }
    return false;
  }

  return !grant.deniedMenuKeys.includes(node.menuKey);
}

// ============================================================================
// M1 Sortable Live Shell Primitives (@dnd-kit/sortable)
// ============================================================================

export const SortableDirPill: React.FC<{
  dir: SysMenuNode;
  active: boolean;
  granted: boolean;
  isLensMode: boolean;
  hasIssue: boolean;
  onSelect: () => void;
}> = ({ dir, active, granted, isLensMode, hasIssue, onSelect }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: dir.id,
    disabled: isLensMode,
  });

  const Icon = getNavIcon(dir.icon, FolderTree);
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.45 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      data-dir-id={dir.id}
      style={style}
      tabIndex={0}
      aria-current={active ? 'true' : undefined}
      onKeyDown={(event) => selectFromKeyboard(event, onSelect)}
      onClick={onSelect}
      className={`group relative flex h-10 shrink-0 cursor-pointer items-center gap-1.5 px-2.5 text-[12.5px] transition-colors ${
        active
          ? 'font-semibold text-slate-900'
          : 'font-medium text-slate-500 hover:text-slate-900'
      } ${!granted && isLensMode ? 'opacity-40' : ''} ${!dir.visible ? 'opacity-50' : ''}`}
    >
      {!isLensMode && (
        <span
          {...attributes}
          {...listeners}
          onClick={(e) => e.stopPropagation()}
          className="w-0 cursor-grab overflow-hidden text-slate-500 opacity-0 focus-visible:w-4 focus-visible:opacity-100 transition-all duration-150 group-hover:w-3 group-hover:opacity-80 hover:text-[#2356D8] active:cursor-grabbing"
          title="拖拽调整顶栏目录顺序"
        >
          <GripVertical className="h-3 w-3 shrink-0" />
        </span>
      )}
      <Icon
        className={`h-3.5 w-3.5 shrink-0 transition-colors ${
          active ? 'text-[#2356D8]' : 'text-slate-400 group-hover:text-slate-600'
        }`}
        strokeWidth={active ? 2.1 : 1.75}
      />
      <span className="whitespace-nowrap">{dir.title}</span>
      {hasIssue && (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#D97706]" title="存在巡检提示" />
      )}
      {isLensMode && !granted && <Lock className="h-3 w-3 shrink-0 text-slate-400" />}
      {active && (
        <motion.span
          layoutId="menu-dir-underline"
          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
          aria-hidden="true"
          className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full bg-[#2356D8]"
        />
      )}
    </div>
  );
};

export const SortablePageRow: React.FC<{
  page: SysMenuNode;
  active: boolean;
  granted: boolean;
  isLensMode: boolean;
  hasIssue: boolean;
  togglingVis: boolean;
  onSelect: () => void;
  onToggleVisible: () => void;
}> = ({
  page,
  active,
  granted,
  isLensMode,
  hasIssue,
  togglingVis,
  onSelect,
  onToggleVisible,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.id,
    disabled: isLensMode,
  });

  const Icon = getNavIcon(page.icon, FileCode2);
  const btnCount = getPageButtons(page).length;
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.45 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      data-page-id={page.id}
      style={style}
      tabIndex={0}
      aria-current={active ? 'true' : undefined}
      onKeyDown={(event) => selectFromKeyboard(event, onSelect)}
      onClick={onSelect}
      className={`group relative flex h-8 cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2.5 text-[12.5px] transition-colors ${
        active
          ? 'bg-[#EEF3FF]/90 font-semibold text-[#1D46B8]'
          : 'font-medium text-slate-600 hover:bg-slate-200/50 hover:text-slate-900'
      } ${!page.visible || (isLensMode && !granted) ? 'opacity-65' : ''}`}
    >
      {active && (
        <motion.span
          layoutId="menu-page-active-bar"
          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
          className="absolute left-0 top-1/2 h-4 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[#2356D8]"
        />
      )}

      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {!isLensMode && (
          <span
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
            className="w-0 cursor-grab overflow-hidden text-slate-500 opacity-0 focus-visible:w-4 focus-visible:opacity-100 transition-all duration-150 group-hover:w-3 group-hover:opacity-75 hover:text-[#2356D8] active:cursor-grabbing"
            title="拖拽调整菜单顺序"
          >
            <GripVertical className="h-3 w-3 shrink-0" />
          </span>
        )}
        <Icon
          className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#2356D8]' : 'text-slate-400'}`}
          strokeWidth={active ? 2.1 : 1.75}
        />
        <span className="truncate">{page.title}</span>
        {hasIssue && (
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#D97706]" title="存在巡检提示" />
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {!isLensMode ? (
          <Tooltip title={page.visible ? '在导航中隐藏' : '在导航中显示'}>
            <button
              type="button"
              disabled={togglingVis}
              onClick={(e) => {
                e.stopPropagation();
                onToggleVisible();
              }}
              className={`flex h-5 w-5 items-center justify-center rounded transition hover:bg-white hover:text-[#2356D8] ${
                page.visible
                  ? 'text-slate-500 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(pointer:coarse)]:opacity-100'
                  : 'text-amber-600 opacity-100'
              }`}
              aria-label={`切换${page.title}显隐`}
            >
              {page.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            </button>
          </Tooltip>
        ) : !granted ? (
          <Lock className="h-3 w-3 text-slate-400" />
        ) : null}
        <span
          className={`min-w-[14px] text-right text-[11px] tabular-nums ${
            active ? 'font-semibold text-[#1D46B8]' : 'text-slate-400'
          }`}
        >
          {btnCount}
        </span>
      </div>
    </div>
  );
};

// ============================================================================
// M2 Pan & Zoom Spatial Topology Blueprint (Interactive SVG Bézier Graph)
// ============================================================================

export interface MenuSpatialTopologyCanvasProps {
  menuTree: SysMenuNode[];
  activeDir: SysMenuNode | null;
  activePage: SysMenuNode | null;
  selectedNodeId: string | null;
  roleGrant: RoleMenuGrantSnapshot | null;
  roleLensName?: string | null;
  isSuperRole: boolean;
  issueNodeIds: Set<string>;
  creatingCrud: boolean;
  onExitRoleLens?: () => void;
  onSelectDir: (dir: SysMenuNode) => void;
  onSelectPage: (page: SysMenuNode) => void;
  onSelectButton: (btn: SysMenuNode) => void;
  onToggleButtonStatus: (btn: SysMenuNode) => void;
  onTogglePageVisible?: (page: SysMenuNode) => void;
  onCopyPath?: (path: string) => void;
  onAddChild: (parent: SysMenuNode) => void;
  onGrowCrud: (page: SysMenuNode) => void;
}

export const MenuSpatialTopologyCanvas: React.FC<MenuSpatialTopologyCanvasProps> = ({
  menuTree,
  activeDir,
  activePage,
  selectedNodeId,
  roleGrant,
  roleLensName,
  isSuperRole,
  issueNodeIds,
  creatingCrud,
  onExitRoleLens,
  onSelectDir,
  onSelectPage,
  onSelectButton,
  onToggleButtonStatus,
  onTogglePageVisible,
  onCopyPath,
  onAddChild,
  onGrowCrud,
}) => {
  const [zoom, setZoom] = useState(100);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [userAdjustedZoom, setUserAdjustedZoom] = useState(false);
  const [containerSize, setContainerSize] = useState({ w: 980, h: 720 });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const [isPanning, setIsPanning] = useState(false);

  const isLensMode = Boolean(roleGrant);
  const dirList = useMemo(() => menuTree, [menuTree]);
  const pageList = useMemo(() => (activeDir ? collectDirPages(activeDir) : []), [activeDir]);
  const buttonList = useMemo(() => getPageButtons(activePage), [activePage]);

  const totalCounts = useMemo(() => {
    let pages = 0;
    let buttons = 0;
    for (const d of dirList) {
      const ps = collectDirPages(d);
      pages += ps.length;
      for (const p of ps) buttons += getPageButtons(p).length;
    }
    return { dirs: dirList.length, pages, buttons };
  }, [dirList]);

  // 优雅疏朗 4 列空间拓扑：铺满可用宽度（杜绝右侧大面积空点阵）且保持 90%–100% 锐利可读字号
  const DIR_H = 44;
  const DIR_GAP = 8;
  const PAGE_H = 54;
  const PAGE_GAP = 8;
  const BTN_H = 50;
  const BTN_GAP = 8;

  const dirTotalH = Math.max(1, dirList.length) * (DIR_H + DIR_GAP) - DIR_GAP;
  const pageTotalH = Math.max(1, pageList.length) * (PAGE_H + PAGE_GAP) - PAGE_GAP;
  const btnTotalH = (buttonList.length + 1) * (BTN_H + BTN_GAP) - BTN_GAP;
  const topPad = 56;
  const bottomPad = 48;
  const canvasHeight = Math.max(520, dirTotalH + topPad + bottomPad, pageTotalH + topPad + bottomPad, btnTotalH + topPad + bottomPad);
  const canvasWidth = Math.max(880, Math.min(1140, containerSize.w - 24));

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const syncFit = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 300 && h > 260) {
        setContainerSize((prev) =>
          Math.abs(prev.w - w) > 8 || Math.abs(prev.h - h) > 8 ? { w, h } : prev
        );
        if (!userAdjustedZoom) {
          const targetW = Math.max(880, Math.min(1140, w - 24));
          const wPct = Math.floor(((w - 16) / targetW) * 100);
          const hPct = Math.floor(((h - 16) / canvasHeight) * 100);
          const fitPct = Math.min(100, Math.max(76, Math.min(wPct, hPct)));
          setZoom(fitPct);
        }
      }
    };
    syncFit();
    const ro = new ResizeObserver(syncFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [userAdjustedZoom, canvasHeight]);

  const padX = 28;
  const rootW = 124;
  const dirW = Math.round(Math.min(176, Math.max(146, canvasWidth * 0.165)));
  const pageW = Math.round(Math.min(228, Math.max(192, canvasWidth * 0.215)));
  const btnW = Math.round(Math.min(228, Math.max(196, canvasWidth * 0.215)));
  const gapX = Math.max(46, Math.floor((canvasWidth - padX * 2 - rootW - dirW - pageW - btnW) / 3));

  const rootX = padX;
  const dirX = rootX + rootW + gapX;
  const pageX = dirX + dirW + gapX;
  const btnX = pageX + pageW + gapX;

  const dirStartY = Math.max(topPad, Math.round((canvasHeight - dirTotalH) / 2));
  const pageStartY = Math.max(topPad, Math.round((canvasHeight - pageTotalH) / 2));
  const btnStartY = Math.max(topPad, Math.round((canvasHeight - btnTotalH) / 2));
  const rootY = Math.max(topPad, Math.round(canvasHeight / 2 - 44));

  const activeDirIdx = Math.max(
    0,
    dirList.findIndex((d) => d.id === activeDir?.id)
  );
  const activeDirAnchorY = dirStartY + activeDirIdx * (DIR_H + DIR_GAP) + DIR_H / 2;

  const activePageIdx = Math.max(
    0,
    pageList.findIndex((p) => p.id === activePage?.id)
  );
  const activePageAnchorY = pageStartY + activePageIdx * (PAGE_H + PAGE_GAP) + PAGE_H / 2;

  // 均匀扇形 Y 锚点偏移，杜绝多条曲线在单点打结粘连
  const spreadOffset = (idx: number, total: number, maxSpan: number) => {
    if (total <= 1) return 0;
    const ratio = idx / (total - 1) - 0.5;
    return ratio * maxSpan;
  };

  const bezier = (x1: number, y1: number, x2: number, y2: number) => {
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
  };

  const handlePointerDownCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-topo-node="true"]')) return;
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
    setIsPanning(true);
  };

  const handlePointerMoveCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panDragRef.current) return;
    setPan({
      x: panDragRef.current.origX + (e.clientX - panDragRef.current.startX),
      y: panDragRef.current.origY + (e.clientY - panDragRef.current.startY),
    });
  };

  const handlePointerUpCanvas = () => {
    panDragRef.current = null;
    setIsPanning(false);
  };

  const resetAutoFit = () => {
    setUserAdjustedZoom(false);
    setPan({ x: 0, y: 0 });
    const el = containerRef.current;
    if (el) {
      const targetW = Math.max(880, Math.min(1140, el.clientWidth - 24));
      const wPct = Math.floor(((el.clientWidth - 16) / targetW) * 100);
      const hPct = Math.floor(((el.clientHeight - 16) / canvasHeight) * 100);
      setZoom(Math.min(100, Math.max(76, Math.min(wPct, hPct))));
    } else {
      setZoom(100);
    }
  };

  const handleWheelCanvas = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setUserAdjustedZoom(true);
    setZoom((z) => Math.min(125, Math.max(65, z + (e.deltaY < 0 ? 6 : -6))));
  };

  const handleDoubleClickCanvas = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-topo-node="true"]')) return;
    resetAutoFit();
  };

  const scale = zoom / 100;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#FAFBFD]">
      {/* Figma / Linear 式悬浮透明面包屑胶囊（带当前页微操作按钮与角色视角态，零遮挡节点） */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center gap-1.5 sm:left-4 sm:right-4 sm:top-3.5 sm:gap-2">
        <div className="no-scrollbar pointer-events-auto inline-flex max-w-full items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-full border border-[#E2E8F0]/90 bg-white/90 px-3 py-1 text-[11.5px] text-slate-600 shadow-[0_2px_10px_rgba(15,23,42,0.05)] backdrop-blur-md">
          <span className="font-medium text-slate-400">根导航</span>
          <span className="text-slate-300">/</span>
          <span className="font-medium text-slate-700">{activeDir?.title || '未选目录'}</span>
          {activePage && (
            <>
              <span className="text-slate-300">/</span>
              <span className="font-semibold text-[#1D46B8]">{activePage.title}</span>
              <span className="text-[11px] tabular-nums text-slate-400">
                · {buttonList.length} 项操作
              </span>
              {!isLensMode && (
                <>
                  <span className="mx-1 h-3 w-px bg-[#E2E8F0]" />
                  <div className="inline-flex items-center gap-0.5">
                    {onTogglePageVisible && (
                      <Tooltip title={activePage.visible ? '隐藏当前页面' : '显示当前页面'}>
                        <button
                          type="button"
                          onClick={() => onTogglePageVisible(activePage)}
                          className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                          aria-label={activePage.visible ? '隐藏当前页面' : '显示当前页面'}
                        >
                          {activePage.visible ? (
                            <Eye className="h-3 w-3" />
                          ) : (
                            <EyeOff className="h-3 w-3 text-amber-600" />
                          )}
                        </button>
                      </Tooltip>
                    )}
                    {activePage.path && onCopyPath && (
                      <Tooltip title="复制当前页路由">
                        <button
                          type="button"
                          onClick={() => onCopyPath(activePage.path)}
                          className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                          aria-label="复制当前页路由"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </Tooltip>
                    )}
                    <Tooltip title="为当前页新增操作">
                      <button
                        type="button"
                        onClick={() => onAddChild(activePage)}
                        className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                        aria-label="为当前页新增操作"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </Tooltip>
                  </div>
                </>
              )}
            </>
          )}
        </div>
        {isLensMode && roleLensName && (
          <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[#C7D8FE] bg-[#EEF3FF]/95 px-2.5 py-1 text-[11px] font-medium text-[#1D46B8] shadow-[0_2px_8px_rgba(35,86,216,0.1)] backdrop-blur-md">
            <span>{roleLensName}视角</span>
            {onExitRoleLens && (
              <button
                type="button"
                onClick={onExitRoleLens}
                className="underline hover:opacity-80"
              >
                退出
              </button>
            )}
          </div>
        )}
      </div>

      {/* Figma 式右下悬浮缩放浮岛（点击百分比弹出快捷倍率预设） */}
      <div className="absolute bottom-4 right-4 z-10 inline-flex items-center gap-1 rounded-full border border-[#E2E8F0]/90 bg-white/92 p-1 text-xs shadow-[0_6px_20px_rgba(15,23,42,0.08)] backdrop-blur-md">
        <button
          type="button"
          onClick={() => {
            setUserAdjustedZoom(true);
            setZoom((z) => Math.max(65, z - 10));
          }}
          className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#F1F5F9] hover:text-slate-900 active:scale-90"
          title="缩小"
          aria-label="缩小画布"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <div className="relative">
          <button
            type="button"
            aria-expanded={zoomMenuOpen}
            onClick={() => setZoomMenuOpen((v) => !v)}
            className="flex h-6 w-11 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums text-slate-700 transition hover:bg-[#F1F5F9] hover:text-[#2356D8]"
            title="点击选择缩放倍率"
          >
            {zoom}%
          </button>
          {zoomMenuOpen && (
            <div className="absolute bottom-8 left-1/2 w-24 -translate-x-1/2 overflow-hidden rounded-xl border border-[#CBD5E1] bg-white p-1 shadow-[0_12px_28px_rgba(15,23,42,0.14)]">
              {[75, 90, 100, 115].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    setUserAdjustedZoom(true);
                    setZoom(pct);
                    setZoomMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2 py-1 font-mono text-[11px] transition ${
                    zoom === pct
                      ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                      : 'text-slate-600 hover:bg-[#F3F6FA]'
                  }`}
                >
                  <span>{pct}%</span>
                  {zoom === pct && <Check className="h-3 w-3" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setUserAdjustedZoom(true);
            setZoom((z) => Math.min(125, z + 10));
          }}
          className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#F1F5F9] hover:text-slate-900 active:scale-90"
          title="放大"
          aria-label="放大画布"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <span className="mx-0.5 h-3.5 w-px bg-[#E2E8F0]" />
        <button
          type="button"
          onClick={resetAutoFit}
          className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-slate-600 transition hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
          title="双击画布空白处也可重置适配"
        >
          <Maximize2 className="h-3 w-3" />
          <span>自适应</span>
        </button>
      </div>

      {/* Interactive Dot-Grid Spatial Canvas（支持拖拽平移、Ctrl+滚轮缩放、双击归位） */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDownCanvas}
        onPointerMove={handlePointerMoveCanvas}
        onPointerUp={handlePointerUpCanvas}
        onPointerLeave={handlePointerUpCanvas}
        onWheel={handleWheelCanvas}
        onDoubleClick={handleDoubleClickCanvas}
        style={{
          backgroundImage: 'radial-gradient(#DCE3EE 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
        className={`sidebar-scroll relative flex-1 overflow-auto ${
          isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'
        }`}
      >
        <div
          style={{
            width: `${canvasWidth}px`,
            height: `${canvasHeight}px`,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
            transformOrigin: 'top center',
          }}
          className={`relative mx-auto ${
            isPanning ? '' : 'transition-transform duration-150 ease-out'
          }`}
        >
          {/* SVG Cubic Bézier Wiring Layer（底层虚线 + 悬停预览线 + 精锐激活主路径 + 端点连接锚点） */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            shapeRendering="geometricPrecision"
            viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
          >
            {/* Inactive / Hover-preview wires */}
            {dirList.map((dir, i) => {
              if (dir.id === activeDir?.id) return null;
              const isHov = hoveredNodeId === dir.id;
              const targetY = dirStartY + i * (DIR_H + DIR_GAP) + DIR_H / 2;
              const srcY = rootY + 42 + spreadOffset(i, dirList.length, 26);
              return (
                <path
                  key={`w-root-${dir.id}`}
                  d={bezier(rootX + rootW, srcY, dirX, targetY)}
                  fill="none"
                  stroke={isHov ? '#6088EA' : '#94A3B8'}
                  strokeWidth={isHov ? 1.7 : 1.1}
                  strokeDasharray={isHov ? undefined : '4 4'}
                  opacity={isHov ? 0.8 : 0.3}
                />
              );
            })}
            {activeDir &&
              pageList.map((pg, i) => {
                if (pg.id === activePage?.id) return null;
                const isHov = hoveredNodeId === pg.id;
                const targetY = pageStartY + i * (PAGE_H + PAGE_GAP) + PAGE_H / 2;
                const srcY = activeDirAnchorY + spreadOffset(i, pageList.length, 22);
                return (
                  <path
                    key={`w-dir-${pg.id}`}
                    d={bezier(dirX + dirW, srcY, pageX, targetY)}
                    fill="none"
                    stroke={isHov ? '#6088EA' : '#94A3B8'}
                    strokeWidth={isHov ? 1.7 : 1.1}
                    strokeDasharray={isHov ? undefined : '4 4'}
                    opacity={isHov ? 0.8 : 0.3}
                  />
                );
              })}

            {/* Active illuminated wires + crisp SVG port dots */}
            {activeDir && (() => {
              const sy = rootY + 42 + spreadOffset(activeDirIdx, dirList.length, 26);
              return (
                <g>
                  <path
                    d={bezier(rootX + rootW, sy, dirX, activeDirAnchorY)}
                    fill="none"
                    stroke="#2356D8"
                    strokeWidth={2}
                  />
                  <circle cx={rootX + rootW} cy={sy} r={2.8} fill="#FFFFFF" stroke="#2356D8" strokeWidth={1.6} />
                  <circle cx={dirX} cy={activeDirAnchorY} r={2.8} fill="#FFFFFF" stroke="#2356D8" strokeWidth={1.6} />
                </g>
              );
            })()}
            {activeDir && activePage && (() => {
              const sy = activeDirAnchorY + spreadOffset(activePageIdx, pageList.length, 22);
              return (
                <g>
                  <path
                    d={bezier(dirX + dirW, sy, pageX, activePageAnchorY)}
                    fill="none"
                    stroke="#2356D8"
                    strokeWidth={2}
                  />
                  <circle cx={dirX + dirW} cy={sy} r={2.8} fill="#FFFFFF" stroke="#2356D8" strokeWidth={1.6} />
                  <circle cx={pageX} cy={activePageAnchorY} r={2.8} fill="#FFFFFF" stroke="#2356D8" strokeWidth={1.6} />
                </g>
              );
            })()}

            {/* Active Page -> Button Nodes (staggered Y anchors + crisp port dots) */}
            {activePage &&
              buttonList.map((btn, i) => {
                const targetY = btnStartY + i * (BTN_H + BTN_GAP) + BTN_H / 2;
                const srcY = activePageAnchorY + spreadOffset(i, buttonList.length + 1, 24);
                const sens = isSensitivePerm(btn.title, btn.perms);
                const enabled = btn.status === 'active';
                const isHovOrSel = hoveredNodeId === btn.id || selectedNodeId === btn.id;
                const strokeColor = !enabled ? '#CBD5E1' : sens ? '#D97706' : '#2356D8';
                return (
                  <g key={`w-page-${btn.id}`}>
                    <path
                      d={bezier(pageX + pageW, srcY, btnX, targetY)}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isHovOrSel ? 2.2 : enabled ? 1.7 : 1.1}
                      strokeDasharray={enabled ? undefined : '4 4'}
                      opacity={enabled ? (isHovOrSel ? 1 : 0.85) : 0.45}
                    />
                    {enabled && (
                      <circle
                        cx={btnX}
                        cy={targetY}
                        r={2.6}
                        fill="#FFFFFF"
                        stroke={strokeColor}
                        strokeWidth={1.6}
                      />
                    )}
                  </g>
                );
              })}
            {activePage && (
              <path
                d={bezier(
                  pageX + pageW,
                  activePageAnchorY + spreadOffset(buttonList.length, buttonList.length + 1, 24),
                  btnX,
                  btnStartY + buttonList.length * (BTN_H + BTN_GAP) + BTN_H / 2
                )}
                fill="none"
                stroke="#93B4FD"
                strokeWidth={1.3}
                strokeDasharray="4 4"
                opacity={0.75}
              />
            )}
          </svg>

          {/* Col 0: Root Hub Node（克制冷铂白卡，绝不压过选中态钴蓝节点） */}
          <div
            data-topo-node="true"
            style={{ left: rootX, top: rootY, width: rootW }}
            className="absolute rounded-xl border border-[#CBD5E1] bg-white p-3 text-center shadow-[0_4px_14px_rgba(15,23,42,0.06)]"
          >
            <div className="mx-auto mb-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8]">
              <FolderTree className="h-4 w-4" />
            </div>
            <div className="text-xs font-semibold text-slate-900">导航架构</div>
            <div className="mt-1 text-[10.5px] leading-tight tabular-nums text-slate-500">
              {totalCounts.dirs} 模块 · {totalCounts.pages} 页
            </div>
            <div className="text-[10px] tabular-nums text-slate-400">
              {totalCounts.buttons} 项权限
            </div>
          </div>

          {/* Col 1: Directory Nodes（去除 #10 与蓝胶囊噪点，极简优雅） */}
          {dirList.map((dir, i) => {
            const top = dirStartY + i * (DIR_H + DIR_GAP);
            const isAct = dir.id === activeDir?.id;
            const isSel = dir.id === selectedNodeId;
            const granted = isNodeGrantedInRoleLens(dir, roleGrant, isSuperRole);
            const Icon = getNavIcon(dir.icon, FolderTree);
            const pagesCount = collectDirPages(dir).length;

            return (
              <div
                key={dir.id}
                data-topo-node="true"
                tabIndex={0}
                aria-label={`查看${dir.title}属性`}
                onKeyDown={(event) => selectFromKeyboard(event, () => onSelectDir(dir))}
                onClick={() => onSelectDir(dir)}
                onMouseEnter={() => setHoveredNodeId(dir.id)}
                onMouseLeave={() => setHoveredNodeId((prev) => (prev === dir.id ? null : prev))}
                style={{ left: dirX, top, width: dirW, height: DIR_H }}
                className={`absolute flex cursor-pointer items-center justify-between gap-2 rounded-xl border bg-white px-3 transition ${
                  isSel
                    ? 'border-[#2356D8] shadow-[0_6px_20px_rgba(35,86,216,0.14)] ring-1 ring-[#2356D8]'
                    : isAct
                    ? 'border-[#93B4FD] shadow-[0_4px_14px_rgba(35,86,216,0.09)]'
                    : 'border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#CBD5E1]'
                } ${isLensMode && !granted ? 'opacity-45' : ''}`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                      isAct ? 'bg-[#2356D8] text-white' : 'bg-[#F3F6FA] text-slate-500'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span
                    className={`truncate text-[12.5px] ${
                      isAct ? 'font-semibold text-slate-900' : 'font-medium text-slate-700'
                    }`}
                  >
                    {dir.title}
                  </span>
                </div>
                <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                  {pagesCount}
                </span>
              </div>
            );
          })}

          {/* Col 2: Page Cards（去 Visio #10 / 胶囊杂讯，清爽双行卡片） */}
          {pageList.map((pg, i) => {
            const top = pageStartY + i * (PAGE_H + PAGE_GAP);
            const isAct = pg.id === activePage?.id;
            const isSel = pg.id === selectedNodeId;
            const granted = isNodeGrantedInRoleLens(pg, roleGrant, isSuperRole);
            const hasIssue = issueNodeIds.has(pg.id);
            const Icon = getNavIcon(pg.icon, FileCode2);
            const bCount = getPageButtons(pg).length;

            const tailSlug = pg.path
              ? pg.path.split('/').filter(Boolean).slice(-1)[0] || pg.path
              : '未配置路由';

            return (
              <div
                key={pg.id}
                data-topo-node="true"
                tabIndex={0}
                aria-label={`查看${pg.title}属性`}
                onKeyDown={(event) => selectFromKeyboard(event, () => onSelectPage(pg))}
                onClick={() => onSelectPage(pg)}
                onMouseEnter={() => setHoveredNodeId(pg.id)}
                onMouseLeave={() => setHoveredNodeId((prev) => (prev === pg.id ? null : prev))}
                style={{ left: pageX, top, width: pageW, height: PAGE_H }}
                className={`absolute flex cursor-pointer flex-col justify-center gap-1 rounded-xl border bg-white px-3 transition ${
                  isSel
                    ? 'border-[#2356D8] shadow-[0_8px_22px_rgba(35,86,216,0.14)] ring-1 ring-[#2356D8]'
                    : isAct
                    ? 'border-[#93B4FD] shadow-[0_4px_14px_rgba(35,86,216,0.09)]'
                    : 'border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#CBD5E1]'
                } ${!pg.visible || (isLensMode && !granted) ? 'opacity-72' : ''}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isAct ? 'text-[#2356D8]' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate text-[12.5px] font-semibold text-slate-900">
                      {pg.title}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {hasIssue && <AlertTriangle className="h-3 w-3 text-[#D97706]" />}
                    {isLensMode && !granted ? (
                      <Lock className="h-3 w-3 text-slate-400" />
                    ) : (
                      <span className="text-[10.5px] tabular-nums text-slate-400">{bCount}</span>
                    )}
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        pg.visible && pg.status === 'active' ? 'bg-[#0F8A5F]' : 'bg-slate-300'
                      }`}
                    />
                  </div>
                </div>
                <div
                  title={pg.path || '未配置路由'}
                  className="truncate pl-5 font-mono text-[10.5px] text-slate-500"
                >
                  /{tailSlug}
                </div>
              </div>
            );
          })}

          {/* Col 3: Fanned Button Permission Satellite Nodes */}
          {activePage &&
            buttonList.map((btn, i) => {
              const top = btnStartY + i * (BTN_H + BTN_GAP);
              const isSel = btn.id === selectedNodeId;
              const enabled = btn.status === 'active';
              const sens = isSensitivePerm(btn.title, btn.perms);
              const granted = isNodeGrantedInRoleLens(btn, roleGrant, isSuperRole);

              return (
                <motion.div
                  key={btn.id}
                  data-topo-node="true"
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: isLensMode && !granted ? 0.45 : enabled ? 1 : 0.6, x: 0 }}
                  transition={{ duration: 0.16, delay: Math.min(i * 0.025, 0.15) }}
                  tabIndex={0}
                  aria-label={`查看${btn.title}属性`}
                  onKeyDown={(event) => selectFromKeyboard(event, () => onSelectButton(btn))}
                  onClick={() => onSelectButton(btn)}
                  onMouseEnter={() => setHoveredNodeId(btn.id)}
                  onMouseLeave={() => setHoveredNodeId((prev) => (prev === btn.id ? null : prev))}
                  style={{ left: btnX, top, width: btnW, height: BTN_H }}
                  className={`absolute flex cursor-pointer flex-col justify-center gap-0.5 rounded-xl border px-3 transition hover:-translate-y-0.5 ${
                    isSel
                      ? 'border-[#2356D8] bg-white shadow-[0_8px_20px_rgba(35,86,216,0.14)] ring-1 ring-[#2356D8]'
                      : sens && enabled
                      ? 'border-amber-200 bg-[#FFFDF7] shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
                      : enabled
                      ? 'border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#93B4FD]'
                      : 'border-dashed border-[#CBD5E1] bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {sens ? (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                      ) : (
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            enabled ? 'bg-[#0F8A5F]' : 'bg-slate-300'
                          }`}
                        />
                      )}
                      <span className="truncate text-[12px] font-semibold text-slate-800">
                        {btn.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleButtonStatus(btn);
                      }}
                      className={`shrink-0 text-[10.5px] font-medium transition ${
                        enabled
                          ? 'text-[#0F8A5F] hover:text-slate-600'
                          : 'text-slate-400 hover:text-[#2356D8]'
                      }`}
                    >
                      {enabled ? '启用' : '已停用'}
                    </button>
                  </div>
                  <div className="truncate font-mono text-[10.5px] text-slate-400">
                    {btn.perms || '未填权限标识'}
                  </div>
                </motion.div>
              );
            })}

          {/* Col 3 Bottom: Quiet Dashed Action Node（克制虚线幽灵操作，不抢选中态焦点） */}
          {activePage && (
            <div
              data-topo-node="true"
              style={{
                left: btnX,
                top: btnStartY + buttonList.length * (BTN_H + BTN_GAP),
                width: btnW,
                height: BTN_H,
              }}
              className="absolute flex items-center divide-x divide-[#E2E8F0] rounded-xl border border-dashed border-[#CBD5E1] bg-white/80 backdrop-blur-xs"
            >
              <button
                type="button"
                onClick={() => onAddChild(activePage)}
                className="flex h-full flex-1 items-center justify-center gap-1 rounded-l-xl text-[11.5px] font-medium text-slate-600 transition hover:bg-[#EEF3FF]/70 hover:text-[#1D46B8]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新增操作</span>
              </button>
              <button
                type="button"
                disabled={creatingCrud}
                onClick={() => onGrowCrud(activePage)}
                className="flex h-full flex-1 items-center justify-center gap-1 rounded-r-xl text-[11.5px] font-medium text-slate-600 transition hover:bg-[#EEF3FF]/70 hover:text-[#1D46B8] disabled:opacity-50"
              >
                <Sparkles className="h-3 w-3 text-[#2356D8]" />
                <span>{creatingCrud ? '补全中…' : '补全常用'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Shared Right Glass Property Inspector (Inline Live Editing for M / C / F)
// ============================================================================

export interface MenuNodePropertyInspectorProps {
  node: SysMenuNode | null;
  menuTree: SysMenuNode[];
  nodeIssue: MenuAuditIssue | null;
  saving: boolean;
  embeddedInDrawer?: boolean;
  className?: string;
  onSave: (nodeId: string, payload: Partial<UpsertSysMenuPayload>) => Promise<void>;
  onDelete: (node: SysMenuNode) => Promise<void>;
  onAddChild: (parent: SysMenuNode) => void;
  onFixIssue: (issue: MenuAuditIssue) => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const MenuNodePropertyInspector: React.FC<MenuNodePropertyInspectorProps> = ({
  node,
  menuTree,
  nodeIssue,
  saving,
  embeddedInDrawer = false,
  className = '',
  onSave,
  onDelete,
  onAddChild,
  onFixIssue,
  onNotify,
}) => {
  const [title, setTitle] = useState('');
  const [menuKey, setMenuKey] = useState('');
  const [parentId, setParentId] = useState<string>(ROOT_PARENT_VALUE);
  const [path, setPath] = useState('');
  const [component, setComponent] = useState('');
  const [perms, setPerms] = useState('');
  const [featureKey, setFeatureKey] = useState('');
  const [icon, setIcon] = useState('');
  const [sortOrder, setSortOrder] = useState(10);
  const [visible, setVisible] = useState(true);
  const [status, setStatus] = useState<'active' | 'disabled'>('active');
  const [copiedField, setCopiedField] = useState<'path' | 'perms' | null>(null);

  const inspectorRef = useRef<HTMLElement>(null);
  const copyTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const handleCopyField = async (field: 'path' | 'perms', text: string, msg: string) => {
    if (!await copyTextToClipboard(text)) {
      onNotify('复制失败，请手动复制', 'warning');
      return;
    }
    window.clearTimeout(copyTimer.current);
    setCopiedField(field);
    onNotify(msg, 'info');
    copyTimer.current = window.setTimeout(() => {
      setCopiedField((cur) => (cur === field ? null : cur));
    }, 1400);
  };

  useEffect(() => {
    if (!node) return;
    setTitle(node.title);
    setMenuKey(node.menuKey);
    setParentId(node.parentId || ROOT_PARENT_VALUE);
    setPath(node.path || '');
    setComponent(node.component || '');
    setPerms(node.perms || '');
    setFeatureKey(node.featureKey || '');
    setIcon(node.icon || '');
    setSortOrder(node.sortOrder ?? 10);
    setVisible(Boolean(node.visible));
    setStatus(node.status || 'active');
  }, [node]);

  const isDirty = useMemo(() => {
    if (!node) return false;
    return (
      title !== node.title ||
      menuKey !== node.menuKey ||
      parentId !== (node.parentId || ROOT_PARENT_VALUE) ||
      path !== (node.path || '') ||
      component !== (node.component || '') ||
      perms !== (node.perms || '') ||
      featureKey !== (node.featureKey || '') ||
      icon !== (node.icon || '') ||
      sortOrder !== (node.sortOrder ?? 10) ||
      visible !== Boolean(node.visible) ||
      status !== (node.status || 'active')
    );
  }, [node, title, menuKey, parentId, path, component, perms, featureKey, icon, sortOrder, visible, status]);

  const handleSubmit = async () => {
    if (!node || saving) return;
    if (!title.trim()) {
      onNotify('请输入名称', 'warning');
      return;
    }
    if (node.menuType === 'C' && !path.trim()) {
      onNotify('页面菜单请填写路由路径', 'warning');
      return;
    }
    if (node.menuType === 'F' && !perms.trim()) {
      onNotify('按钮权限请填写权限标识', 'warning');
      return;
    }
    await onSave(node.id, {
      parentId: parentId === ROOT_PARENT_VALUE ? null : parentId,
      menuKey: menuKey.trim(),
      menuType: node.menuType,
      title: title.trim(),
      path: node.menuType === 'F' ? '' : path.trim(),
      component: node.menuType === 'C' ? component.trim() : '',
      icon: node.menuType === 'F' ? '' : icon.trim(),
      perms: perms.trim(),
      featureKey: featureKey.trim(),
      sortOrder: Number(sortOrder) || 0,
      visible: node.menuType === 'F' ? node.visible : visible,
      status,
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (!node || !isDirty || saving || e.defaultPrevented || e.isComposing) return;
        const panel = inspectorRef.current;
        if (!panel?.getClientRects().length || !panel.contains(e.target as Node)) return;
        e.preventDefault();
        void handleSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!node) {
    return (
      <div
        className={
          embeddedInDrawer
            ? `flex h-full w-full flex-col items-center justify-center bg-[#FAFBFD]/60 p-6 text-center text-xs text-slate-400 ${className}`
            : `flex w-[280px] shrink-0 flex-col items-center justify-center border-l border-[#E2E8F0] bg-[#FAFBFD]/60 p-6 text-center text-xs text-slate-400 xl:w-[320px] ${className}`
        }
      >
        <FolderTree className="mb-2 h-6 w-6 text-slate-300" />
        <span>选择左侧节点查看属性</span>
      </div>
    );
  }

  const meta = MENU_TYPE_META[node.menuType];
  const CurrentIcon = getNavIcon(
    icon,
    node.menuType === 'F' ? KeyRound : node.menuType === 'C' ? FileCode2 : FolderTree
  );
  const softInputCls =
    'w-full rounded-lg border border-transparent bg-[#F3F6FA]/90 px-2.5 py-1.5 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-[#CBD5E1] focus:border-[#2356D8] focus:bg-white focus:ring-2 focus:ring-[#2356D8]/12';

  const handleReset = () => {
    setTitle(node.title);
    setMenuKey(node.menuKey);
    setParentId(node.parentId || ROOT_PARENT_VALUE);
    setPath(node.path || '');
    setComponent(node.component || '');
    setPerms(node.perms || '');
    setFeatureKey(node.featureKey || '');
    setIcon(node.icon || '');
    setSortOrder(node.sortOrder ?? 10);
    setVisible(Boolean(node.visible));
    setStatus(node.status || 'active');
  };

  return (
    <aside
      ref={inspectorRef}
      className={
        embeddedInDrawer
          ? `flex h-full w-full flex-col overflow-hidden bg-white ${className}`
          : `flex w-[280px] shrink-0 flex-col overflow-hidden border-l border-[#E2E8F0] bg-white xl:w-[324px] ${className}`
      }
    >
      {/* 极简节点头（无厚底色块、无多余主色竞争按钮） */}
      <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${meta.iconChipClass}`}
          >
            <CurrentIcon className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-semibold text-slate-900">
                {node.title}
              </span>
              {isDirty ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[#D97706]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                  未保存
                </span>
              ) : (
                <span className="shrink-0 text-[10.5px] font-medium text-slate-400">
                  {meta.label}
                </span>
              )}
            </div>
            <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
              {node.menuKey}
            </div>
          </div>
        </div>

        {node.menuType !== 'F' && (
          <button
            type="button"
            onClick={() => onAddChild(node)}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11.5px] font-medium text-[#2356D8] transition hover:bg-[#EEF3FF]"
          >
            <Plus className="h-3 w-3" />
            <span>{node.menuType === 'M' ? '加页面' : '加操作'}</span>
          </button>
        )}
      </div>

      {/* Linear / Figma 分区式软填充属性区（无 AntD 密排白框表单感、无重复胶囊状态） */}
      <div className="sidebar-scroll flex-1 divide-y divide-[#F1F5F9] overflow-y-auto px-4 text-xs">
        {nodeIssue && (
          <div className="py-3">
            <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50/90 px-2.5 py-2 text-[#B45309]">
              <div className="flex min-w-0 items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-medium">{nodeIssue.summary}</span>
              </div>
              {nodeIssue.fixable && (
                <button
                  type="button"
                  onClick={() => void onFixIssue(nodeIssue)}
                  className="shrink-0 rounded-md bg-[#D97706] px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-[#B45309]"
                >
                  修复
                </button>
              )}
            </div>
          </div>
        )}

        {/* Group 1: 基础信息 */}
        <div className="space-y-3 py-3.5">
          <div className="text-[11px] font-semibold tracking-wide text-slate-400">基础信息</div>

          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-slate-600">
              {node.menuType === 'F' ? '权限名称' : '菜单名称'}
            </label>
            <input
              aria-label="节点名称" value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={softInputCls}
            />
          </div>

          <div className="grid grid-cols-5 gap-2">
            <div className="col-span-3">
              <label className="mb-1 block text-[11.5px] font-medium text-slate-600">
                节点编码
              </label>
              <input
                aria-label="节点编码" value={menuKey}
                disabled={node.isSystem}
                onChange={(e) => setMenuKey(e.target.value)}
                className={`${softInputCls} font-mono disabled:cursor-not-allowed disabled:opacity-60`}
              />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-[11.5px] font-medium text-slate-600">排序号</label>
              <TactileStepper value={sortOrder} onChange={setSortOrder} min={0} max={9999} step={10} />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-slate-600">上级节点</label>
            <ParentNodePicker
              value={parentId}
              rootValue={ROOT_PARENT_VALUE}
              menuTree={menuTree}
              excludeId={node.id}
              onChange={setParentId}
            />
          </div>

          {node.menuType !== 'F' && (
            <div>
              <label className="mb-1 block text-[11.5px] font-medium text-slate-600">节点图标</label>
              <IconStudioPicker value={icon} onChange={setIcon} />
            </div>
          )}
        </div>

        {/* Group 2: 路由与鉴权 */}
        <div className="space-y-3 py-3.5">
          <div className="text-[11px] font-semibold tracking-wide text-slate-400">路由与鉴权</div>

          {node.menuType !== 'F' && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11.5px] font-medium text-slate-600">路由路径</label>
                {path && (
                  <button
                    type="button"
                    onClick={() => handleCopyField('path', path, '已复制路由路径')}
                    className={`inline-flex items-center gap-0.5 text-[11px] transition ${
                      copiedField === 'path'
                        ? 'font-medium text-[#0F8A5F]'
                        : 'text-slate-400 hover:text-[#2356D8]'
                    }`}
                  >
                    {copiedField === 'path' ? (
                      <>
                        <Check className="h-3 w-3" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        复制
                      </>
                    )}
                  </button>
                )}
              </div>
              <input
                aria-label="路由路径" value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="/application/..."
                className={`${softInputCls} font-mono`}
              />
            </div>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11.5px] font-medium text-slate-600">
                {node.menuType === 'F' ? '权限标识' : '访问权限码'}
              </label>
              {perms && (
                <button
                  type="button"
                  onClick={() => handleCopyField('perms', perms, '已复制权限标识')}
                  className={`inline-flex items-center gap-0.5 text-[11px] transition ${
                    copiedField === 'perms'
                      ? 'font-medium text-[#0F8A5F]'
                      : 'text-slate-400 hover:text-[#2356D8]'
                  }`}
                >
                  {copiedField === 'perms' ? (
                    <>
                      <Check className="h-3 w-3" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      复制
                    </>
                  )}
                </button>
              )}
            </div>
            <input
              aria-label="权限标识" value={perms}
              onChange={(e) => setPerms(e.target.value)}
              placeholder="如：crm:customer:export"
              className={`${softInputCls} font-mono ${
                node.menuType === 'F' ? 'bg-[#EEF3FF]/65 text-[#1D46B8]' : ''
              }`}
            />
          </div>

          {node.menuType === 'C' && (
            <>
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-slate-600">
                  前端组件
                </label>
                <input
                  aria-label="前端组件" value={component}
                  title={component}
                  onChange={(e) => setComponent(e.target.value)}
                  placeholder="如：synergy/EnterprisePortalPage"
                  className={`${softInputCls} font-mono`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-slate-600">
                  模块标识
                </label>
                <input
                  aria-label="功能标识" value={featureKey}
                  title={featureKey}
                  onChange={(e) => setFeatureKey(e.target.value)}
                  placeholder="如：synergy.portal"
                  className={`${softInputCls} font-mono`}
                />
              </div>
            </>
          )}
        </div>

        {/* Group 3: 可见与状态（Apple / Linear 触感弹簧开关） */}
        <div className="space-y-2.5 py-3.5">
          <div className="text-[11px] font-semibold tracking-wide text-slate-400">可见与状态</div>
          {node.menuType !== 'F' && (
            <div className="flex items-center justify-between py-0.5">
              <span className="font-medium text-slate-700">导航栏显示</span>
              <SpringSwitch checked={visible} onChange={setVisible} ariaLabel="导航栏显示" />
            </div>
          )}
          <div className="flex items-center justify-between py-0.5">
            <span className="font-medium text-slate-700">节点启用</span>
            <SpringSwitch
              checked={status === 'active'}
              onChange={(checked) => setStatus(checked ? 'active' : 'disabled')}
              ariaLabel="节点启用"
            />
          </div>
        </div>
      </div>

      {/* Clean Flush Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-[#EDF2F7] bg-[#FAFBFD]/70 px-4 py-2.5">
        {node.isSystem ? (
          <Tooltip title="内置节点受保护，不可删除">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <Lock className="h-3 w-3" />
              内置锁定
            </span>
          </Tooltip>
        ) : (
          <InlineConfirmDelete
            variant="text"
            label="删除"
            confirmLabel="确认删除"
            ariaLabel={`删除${node.title}`}
            onConfirm={() => onDelete(node)}
          />
        )}

        <div className="flex items-center gap-1.5">
          {isDirty ? (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={handleReset}
                className="oa-btn-ghost h-7 px-2 text-xs"
                title="还原未保存修改"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={saving}
                aria-keyshortcuts="Control+S Meta+S"
                onClick={() => void handleSubmit()}
                className="oa-btn-brand h-7 px-3 text-xs"
              >
                <Save className="h-3 w-3" />
                <span>{saving ? '保存中…' : '保存修改'}</span>
                {!saving && (
                  <kbd className="ml-0.5 hidden rounded bg-white/20 px-1 py-0.5 font-sans text-[9.5px] font-medium leading-none text-white/90 sm:inline">
                    {/Mac/.test(navigator.platform) ? '⌘S' : 'Ctrl+S'}
                  </kbd>
                )}
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F8A5F]">
              <Check className="h-3 w-3" />
              <span>已同步</span>
            </span>
          )}
        </div>
      </div>
    </aside>
  );
};
