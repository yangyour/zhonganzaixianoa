import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import {
  isNavGroup,
  type AppModuleConfig,
  type NavLeafItem,
  type SidebarNode,
} from '@/config/navigation';
import { getLeafChipStyle, getModuleAccent, getNavIcon } from '@/config/navIcons';
import { NavTooltip } from '@/components/layout/NavTooltip';

interface WorkspaceSidebarProps {
  activeModule: AppModuleConfig;
  collapsed: boolean;
  onToggleCollapse: () => void;
  todoCount: number;
  unreadCount: number;
  isAdmin?: boolean;
  onOpenCommand: () => void;
  mobileMode?: boolean;
  onNavigate?: () => void;
  onCloseMobile?: () => void;
}

function countLeaves(nodes: SidebarNode[]): number {
  return nodes.reduce((sum, node) => sum + (isNavGroup(node) ? node.children.length : 1), 0);
}

function isNavPathActive(currentPath: string, itemPath: string): boolean {
  const normalize = (p: string) => p.replace(/\/+$/, '');
  const current = normalize(currentPath);
  const target = normalize(itemPath);
  return current === target || current.toLowerCase() === target.toLowerCase();
}

function findActiveLeaf(nodes: SidebarNode[], pathname: string): NavLeafItem | null {
  for (const node of nodes) {
    if (isNavGroup(node)) {
      const hit = node.children.find((c) => isNavPathActive(pathname, c.path));
      if (hit) return hit;
    } else if (isNavPathActive(pathname, node.path)) {
      return node;
    }
  }
  return null;
}

function buildInitialCollapsedGroups(
  sidebar: SidebarNode[],
  pathname: string
): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const node of sidebar) {
    if (!isNavGroup(node)) continue;
    const hasActive = node.children.some((c) => isNavPathActive(pathname, c.path));
    if (hasActive) {
      map[node.key] = false;
    } else if (node.defaultCollapsed) {
      map[node.key] = true;
    }
  }
  return map;
}

/**
 * 商业化企业 OA 左侧二/三级菜单栏（搭配顶部一级菜单横排使用）：
 * - 冷铂浅灰底色 (#F3F6FA) + 结构化冷灰边框 (#E2E8F0)
 * - 顶部仅保留 38px 极简标题与工具行（不与顶栏重复堆砌）
 * - 克制商务微图标芯片 + 左侧 3px 钴蓝选中指示条与纯白浮卡
 */
export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  activeModule,
  collapsed,
  onToggleCollapse,
  todoCount,
  unreadCount,
  isAdmin = true,
  onOpenCommand,
  mobileMode = false,
  onNavigate,
  onCloseMobile,
}) => {
  const effectiveCollapsed = mobileMode ? false : collapsed;
  const activeCardLayoutId = mobileMode
    ? 'stripe-sidebar-active-card-mobile'
    : 'stripe-sidebar-active-card';
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() =>
    buildInitialCollapsedGroups(activeModule.sidebar, location.pathname)
  );
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const filterInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFilterText('');
    setFilterOpen(false);
  }, [activeModule.id]);

  // 自动应用分组 defaultCollapsed，但若当前路由落在该分组内则自动展开
  useEffect(() => {
    setCollapsedGroups((prev) => {
      const next = { ...prev };
      for (const node of activeModule.sidebar) {
        if (!isNavGroup(node)) continue;
        const hasActive = node.children.some((c) => isNavPathActive(location.pathname, c.path));
        if (hasActive) {
          next[node.key] = false;
        } else if (node.defaultCollapsed && next[node.key] === undefined) {
          next[node.key] = true;
        }
      }
      return next;
    });
  }, [activeModule, location.pathname]);

  // 兜底同步浏览器标题，兼容大小写/尾斜杠等路由别名（如 query-participant-workItem）
  const activeLeaf = useMemo(
    () => findActiveLeaf(activeModule.sidebar, location.pathname),
    [activeModule.sidebar, location.pathname]
  );

  useEffect(() => {
    if (activeLeaf) {
      document.title = `${activeLeaf.label} · ${BRAND_CONFIG.shortName}`;
    }
  }, [activeLeaf]);

  useEffect(() => {
    if (!filterOpen) return;
    const timer = window.setTimeout(() => filterInputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [filterOpen]);

  const totalLeaves = useMemo(() => countLeaves(activeModule.sidebar), [activeModule.sidebar]);
  const canFilter = !effectiveCollapsed && totalLeaves >= 7;
  const activeAccent = getModuleAccent(activeModule.id);

  const query = filterText.trim().toLowerCase();
  const filteredSidebar = useMemo<SidebarNode[]>(() => {
    if (!query) return activeModule.sidebar;
    const result: SidebarNode[] = [];
    for (const node of activeModule.sidebar) {
      if (isNavGroup(node)) {
        const directMatches = node.children.filter((c) => c.label.toLowerCase().includes(query));
        if (directMatches.length > 0) {
          result.push({ ...node, children: directMatches });
        } else if (node.label.toLowerCase().includes(query)) {
          result.push(node);
        }
      } else if (node.label.toLowerCase().includes(query)) {
        result.push(node);
      }
    }
    return result;
  }, [activeModule.sidebar, query]);

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const getBadgeValue = (leaf: NavLeafItem) => {
    if (leaf.badgeKey === 'todoCount') return todoCount;
    if (leaf.badgeKey === 'unreadCount') return unreadCount;
    return 0;
  };

  const renderLeaf = (leaf: NavLeafItem, groupLabel?: string) => {
    const active = isNavPathActive(location.pathname, leaf.path);
    const LeafIcon = getNavIcon(leaf.icon);
    const badgeVal = getBadgeValue(leaf);
    const isTodo = leaf.badgeKey === 'todoCount';
    const chipCls = getLeafChipStyle(leaf.key);

    if (effectiveCollapsed) {
      return (
        <NavTooltip
          key={leaf.key}
          label={leaf.label}
          subtitle={groupLabel}
          badge={badgeVal > 0 ? badgeVal : leaf.tag}
        >
          <Link
            to={leaf.path}
            onClick={() => onNavigate?.()}
            aria-label={leaf.label}
            aria-current={active ? 'page' : undefined}
            className={`group relative flex h-9 w-9 items-center justify-center rounded-[9px] transition-all duration-150 ${
              active
                ? 'border border-[#B8D0FE] bg-gradient-to-b from-white to-[#F5F9FF] shadow-[0_1px_3px_rgba(15,23,42,0.08),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.12)]'
                : 'hover:bg-white/85'
            }`}
          >
            {active && (
              <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]" />
            )}
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-[6.5px] transition-colors ${
                active
                  ? 'bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_1.5px_4px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                  : chipCls
              }`}
            >
              <LeafIcon className="h-[14px] w-[14px]" strokeWidth={active ? 2.1 : 1.9} />
            </span>
            {badgeVal > 0 && (
              <span
                className={`absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-[5px] px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[#F3F6FA] tabular-nums ${
                  isTodo
                    ? 'bg-gradient-to-br from-[#F43F5E] to-[#BE123C]'
                    : 'bg-gradient-to-br from-[#0EA5E9] to-[#2563EB]'
                }`}
              >
                {badgeVal > 99 ? '99+' : badgeVal}
              </span>
            )}
          </Link>
        </NavTooltip>
      );
    }

    return (
      <Link
        key={leaf.key}
        to={leaf.path}
        onClick={() => onNavigate?.()}
        aria-current={active ? 'page' : undefined}
        className={`group relative flex items-center justify-between gap-2 rounded-[8px] pl-2.5 pr-2 transition-colors duration-150 ${
          mobileMode ? 'h-10 text-[13.5px]' : 'h-[34px] text-[12.5px]'
        } ${
          active
            ? 'font-semibold text-[#1D46B8]'
            : 'font-medium text-slate-600 hover:bg-white/80 hover:text-slate-900'
        }`}
      >
        {active && (
          <motion.span
            layoutId={activeCardLayoutId}
            transition={{ type: 'spring', stiffness: 520, damping: 38 }}
            className="absolute inset-0 rounded-[8.5px] border border-[#B8D0FE] bg-gradient-to-b from-white to-[#F6FAFF] shadow-[0_1px_3px_rgba(15,23,42,0.07),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.11)]"
          >
            <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]" />
          </motion.span>
        )}

        <span className="relative z-10 flex min-w-0 items-center gap-2">
          <span
            className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6.5px] transition-colors duration-150 ${
              active
                ? 'bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_1.5px_4px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                : chipCls
            }`}
          >
            <LeafIcon className="h-[13px] w-[13px]" strokeWidth={active ? 2.15 : 1.9} />
          </span>
          <span className="truncate leading-snug">{leaf.label}</span>
        </span>

        {badgeVal > 0 ? (
          <span
            className={`relative z-10 inline-flex h-[17px] min-w-[18px] shrink-0 items-center justify-center rounded-[5.5px] px-1.5 text-[10px] font-bold leading-none tabular-nums shadow-[inset_0_1px_0_#FFFFFF] ${
              isTodo
                ? 'border border-[#F9B5C4] bg-gradient-to-br from-[#FFF5F7] to-[#FFE4E6] text-[#BE123C]'
                : 'border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8]'
            }`}
          >
            {badgeVal > 99 ? '99+' : badgeVal}
          </span>
        ) : leaf.tag ? (
          <span
            className={`relative z-10 inline-flex h-[17px] shrink-0 items-center justify-center rounded-[5.5px] px-1.5 text-[10px] font-semibold leading-none tabular-nums ${
              active
                ? 'border border-[#B6CEFE] bg-[#EEF3FF] text-[#1D46B8]'
                : 'border border-[#DCE3EE] bg-[#EDF2F8] text-slate-500'
            }`}
          >
            {leaf.tag}
          </span>
        ) : null}
      </Link>
    );
  };

  return (
    <aside
      className={`relative flex shrink-0 flex-col bg-[#F3F6FA] select-none ${
        mobileMode
          ? 'min-h-0 flex-1 w-full'
          : `border-r border-[#E2E8F0] transition-[width] duration-200 ease-out ${
              effectiveCollapsed ? 'w-[58px] min-w-[58px]' : 'w-[216px] min-w-[216px]'
            }`
      }`}
    >
      {/* 极简 38px 模块标题与工具条（不重复大卡片，首条菜单直接呈现） */}
      <div
        className={`flex shrink-0 items-center border-b border-[#E5EBF3] ${
          mobileMode
            ? 'h-11 justify-between gap-2 px-3.5'
            : effectiveCollapsed
            ? 'h-[38px] justify-center px-1.5'
            : 'h-[38px] justify-between gap-1 px-3'
        }`}
      >
        {effectiveCollapsed ? (
          <NavTooltip label="展开侧边栏" subtitle={`${activeModule.name} · Ctrl+B`}>
            <button
              type="button"
              onClick={onToggleCollapse}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
              aria-label="展开侧边栏"
            >
              <PanelLeftOpen className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>
          </NavTooltip>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-1.5">
              <span className={`h-2 w-2 shrink-0 rounded-full ${activeAccent.dot}`} />
              <span className={`truncate font-semibold text-slate-700 ${mobileMode ? 'text-[13px]' : 'text-xs'}`}>
                {activeModule.name}
              </span>
              <span className="rounded bg-[#E7EDF5] px-1.5 py-0.2 font-mono text-[10px] font-medium tabular-nums text-slate-500">
                {totalLeaves}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canFilter && (
                <button
                  type="button"
                  onClick={() => {
                    if (filterOpen) {
                      setFilterText('');
                      setFilterOpen(false);
                    } else {
                      setFilterOpen(true);
                    }
                  }}
                  className={`flex items-center justify-center rounded-md transition ${
                    mobileMode ? 'h-8 w-8' : 'h-6 w-6'
                  } ${
                    filterOpen || filterText
                      ? 'bg-[#2356D8] text-white'
                      : 'text-slate-400 hover:bg-white hover:text-slate-800'
                  }`}
                  title="筛选菜单"
                  aria-label="筛选菜单"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              )}
              {mobileMode ? (
                onCloseMobile && (
                  <button
                    type="button"
                    onClick={onCloseMobile}
                    className="oa-close-key !h-8 !w-8"
                    aria-label="关闭菜单抽屉"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-800"
                  title="收起侧边栏 (Ctrl+B)"
                  aria-label="收起侧边栏"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={1.9} />
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* 按需展开的紧凑快筛栏 */}
      <AnimatePresence initial={false}>
        {canFilter && filterOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="shrink-0 overflow-hidden px-2.5 pt-2 pb-1"
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
              <input
                ref={filterInputRef}
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="筛选当前菜单..."
                className="h-7 w-full rounded-lg border border-[#CBD5E1] bg-white pl-7 pr-6 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
              />
              <button
                type="button"
                onClick={() => {
                  setFilterText('');
                  setFilterOpen(false);
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                aria-label="关闭筛选"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 二/三级菜单滚动区 */}
      <nav
        aria-label={`${activeModule.name} 侧边导航`}
        className={`sidebar-scroll flex-1 overflow-y-auto ${
          effectiveCollapsed ? 'space-y-1 px-1.5 py-2' : mobileMode ? 'space-y-1 px-2.5 py-2.5' : 'space-y-0.5 px-2 py-2'
        }`}
      >
        {filteredSidebar.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white/70 px-2.5 py-6 text-center">
            <p className="text-xs font-medium text-slate-500">未找到「{filterText}」</p>
            <button
              type="button"
              onClick={() => setFilterText('')}
              className="mt-1.5 rounded-md bg-white px-2.5 py-1 text-[11px] font-medium text-[#2356D8] ring-1 ring-[#C7D8FE]"
            >
              清空
            </button>
          </div>
        ) : (
          filteredSidebar.map((node, idx) => {
            if (isNavGroup(node)) {
              const isClosed = !query && Boolean(collapsedGroups[node.key]);
              const hasActiveChild = node.children.some((c) => isNavPathActive(location.pathname, c.path));

              if (effectiveCollapsed) {
                return (
                  <div key={node.key} className="space-y-1">
                    {idx > 0 && <div className="mx-2 my-1.5 h-px bg-[#DCE3EE]" />}
                    {node.children.map((leaf) => renderLeaf(leaf, node.label))}
                  </div>
                );
              }

              return (
                <div
                  key={node.key}
                  className={idx > 0 ? 'mt-2 border-t border-[#E4EAF2] pt-2.5' : 'pt-0.5'}
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(node.key)}
                    className="group mb-1 flex w-full items-center justify-between rounded-md px-2 py-0.5 text-left transition hover:bg-[#E7EDF5]/80"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[11px] font-semibold tracking-wide text-slate-400 group-hover:text-slate-700">
                        {node.label}
                      </span>
                      {isClosed && (
                        <span className="rounded bg-[#E5EBF3] px-1 text-[9.5px] font-medium tabular-nums text-slate-500">
                          {node.children.length}
                        </span>
                      )}
                      {isClosed && hasActiveChild && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" />
                      )}
                    </span>
                    <ChevronDown
                      className={`h-3 w-3 shrink-0 text-slate-400 transition-transform duration-150 ${
                        isClosed ? '-rotate-90' : 'rotate-0'
                      }`}
                    />
                  </button>

                  <AnimatePresence initial={false}>
                    {!isClosed && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.15, ease: 'easeInOut' }}
                        className="overflow-hidden"
                      >
                        <div className="space-y-0.5 py-0.5">
                          {node.children.map((leaf) => renderLeaf(leaf, node.label))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            }

            return renderLeaf(node);
          })
        )}
      </nav>

      {/* 底部极简快捷条（管理后台仅管理员可见，普通岗位直达全局命令面板） */}
      <div className="shrink-0 border-t border-[#E2E8F0] px-2 py-1.5">
        {effectiveCollapsed ? (
          <div className="flex justify-center">
            {isAdmin ? (
              <NavTooltip label="管理后台" subtitle="组织机构与系统管理">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate?.();
                    navigate('/admin/organization/orguser');
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                  aria-label="进入管理后台"
                >
                  <Settings className="h-4 w-4" strokeWidth={1.85} />
                </button>
              </NavTooltip>
            ) : (
              <NavTooltip label="快速搜索跳转" subtitle="⌘K">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate?.();
                    onOpenCommand();
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                  aria-label="打开全局命令面板"
                >
                  <Search className="h-4 w-4" strokeWidth={1.85} />
                </button>
              </NavTooltip>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1">
            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate?.();
                    navigate('/admin/organization/orguser');
                  }}
                  className={`group flex flex-1 items-center gap-1.5 rounded-lg px-2 font-medium text-slate-600 transition hover:bg-white/85 hover:text-[#2356D8] ${
                    mobileMode ? 'min-h-[40px] py-2 text-xs' : 'py-1 text-[11.5px] text-slate-500'
                  }`}
                >
                  <Settings
                    className="h-3.5 w-3.5 text-slate-400 transition-transform duration-300 group-hover:rotate-45 group-hover:text-[#2356D8]"
                    strokeWidth={1.9}
                  />
                  <span>管理后台</span>
                </button>
                {!mobileMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate?.();
                      onOpenCommand();
                    }}
                    className="flex items-center gap-1 rounded-md border border-[#D8E0EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-slate-500 transition hover:border-[#2356D8]/45 hover:text-[#2356D8]"
                    title="打开全局命令面板"
                  >
                    <Search className="h-3 w-3" />
                    <kbd className="font-sans">⌘K</kbd>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onNavigate?.();
                  onOpenCommand();
                }}
                className={`flex flex-1 items-center justify-between rounded-lg border border-[#D8E0EB] bg-white px-2.5 font-medium text-slate-500 transition hover:border-[#2356D8]/45 hover:text-[#2356D8] ${
                  mobileMode ? 'min-h-[38px] py-2 text-xs' : 'py-1 text-[11px]'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Search className="h-3 w-3" />
                  <span>快速跳转页面</span>
                </span>
                <kbd className="font-sans text-[10px] text-slate-400">⌘K</kbd>
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
