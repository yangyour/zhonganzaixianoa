import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { getLeafChipStyle, getNavIcon } from '@/config/navIcons';
import { useViewport } from '@/hooks/useViewport';
import { NavTooltip } from '@/components/layout/NavTooltip';
import { useAdminLayout } from '@/components/layout/adminLayoutContext';

export interface AdminSidebarItem {
  id: string;
  label: string;
  icon?: string;
  count?: number;
}

interface AdminSidebarProps {
  title: string;
  subtitle?: string;
  icon?: string;
  accentGradient?: string;
  backTo?: string;
  headerAction?: React.ReactNode;
  items: AdminSidebarItem[];
  activeId: string;
  onSelect: (id: string) => void;
  layoutId?: string;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  title,
  icon = 'Settings',
  backTo,
  headerAction,
  items,
  activeId,
  onSelect,
  layoutId = 'admin-sidebar-active',
}) => {
  const navigate = useNavigate();
  const { isMobile, isTablet } = useViewport();
  const adminLayout = useAdminLayout();
  const [tabletExpanded, setTabletExpanded] = useState(false);
  const HeaderIcon = getNavIcon(icon);

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const setSidebar = adminLayout?.setSidebar;
  const itemsSignature = items
    .map((it) => `${it.id}:${it.label}:${it.icon ?? ''}:${it.count ?? ''}`)
    .join('|');
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const headerActionRef = useRef(headerAction);
  headerActionRef.current = headerAction;

  // 同步当前子导航配置至 AdminShell，用于手机端抽屉与顶部快捷子栏（仅稳定依赖，防止渲染循环）
  useEffect(() => {
    if (!setSidebar) return;
    setSidebar({
      title,
      icon,
      backTo,
      headerAction: headerActionRef.current,
      items: itemsRef.current,
      activeId,
      onSelect: (id) => onSelectRef.current(id),
    });
  }, [setSidebar, title, icon, backTo, activeId, itemsSignature]);

  useEffect(() => {
    if (!setSidebar) return undefined;
    return () => setSidebar(null);
  }, [setSidebar]);

  useEffect(() => {
    if (!isTablet) setTabletExpanded(false);
  }, [isTablet]);

  // 手机端 (<768px) 隐藏固定 216px 左侧栏，由 AdminShell 顶部上下文栏 + 滑出抽屉承接，释放 100% 画布宽度
  if (isMobile) {
    return null;
  }

  const renderExpandedList = (onItemPicked?: () => void, showCollapseBtn?: boolean) => (
    <>
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#E5EBF3] px-3">
        <div className="flex min-w-0 items-center gap-2">
          {backTo ? (
            <button
              type="button"
              onClick={() => {
                onItemPicked?.();
                navigate(backTo);
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#D8E0EB] bg-white text-slate-500 transition hover:border-[#2356D8]/50 hover:text-[#2356D8]"
              title="返回上级"
              aria-label="返回上级"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          ) : (
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-[#1D4ED8] bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_2px_6px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]">
              <HeaderIcon className="h-3.5 w-3.5" strokeWidth={2} />
            </div>
          )}
          <span className="truncate text-[13px] font-semibold text-slate-900">{title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {headerAction}
          {showCollapseBtn && (
            <button
              type="button"
              onClick={() => setTabletExpanded(false)}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-800"
              title="收起导航"
              aria-label="收起导航"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <nav className="sidebar-scroll flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
        {items.map((item) => {
          const active = item.id === activeId;
          const ItemIcon = getNavIcon(item.icon);
          const chipCls = getLeafChipStyle(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onItemPicked?.();
              }}
              className={`group relative flex h-[34px] w-full items-center justify-between gap-2 rounded-[8px] pl-2.5 pr-2 text-left text-[12.5px] transition-colors duration-150 ${
                active
                  ? 'font-semibold text-[#1D46B8]'
                  : 'font-medium text-slate-600 hover:bg-white/80 hover:text-slate-900'
              }`}
            >
              {active && (
                <motion.span
                  layoutId={layoutId}
                  transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                  className="absolute inset-0 rounded-[8.5px] border border-[#B8D0FE] bg-gradient-to-b from-white to-[#F6FAFF] shadow-[0_1px_3px_rgba(15,23,42,0.07),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.11)]"
                >
                  <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]" />
                </motion.span>
              )}
              <span className="relative z-10 flex min-w-0 items-center gap-2">
                <span
                  className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6.5px] transition-colors ${
                    active
                      ? 'bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_1.5px_4px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                      : chipCls
                  }`}
                >
                  <ItemIcon className="h-[13px] w-[13px]" strokeWidth={active ? 2.15 : 1.9} />
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.count !== undefined && (
                <span
                  className={`relative z-10 inline-flex h-[18px] min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[10.5px] font-semibold leading-none tabular-nums ${
                    active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'bg-[#E6ECF4] text-slate-600'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </>
  );

  // 平板竖屏 (768px - 1023px)：默认 58px 图标轨，点击展开为浮层抽屉不挤压业务内容区
  if (isTablet) {
    return (
      <>
        <aside className="relative flex w-[58px] min-w-[58px] shrink-0 flex-col border-r border-[#E2E8F0] bg-[#F3F6FA] select-none">
          <div className="flex h-11 shrink-0 items-center justify-center border-b border-[#E5EBF3] px-1.5">
            <NavTooltip label="展开管理菜单" subtitle={title}>
              <button
                type="button"
                onClick={() => setTabletExpanded(true)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                aria-label="展开管理菜单"
              >
                <PanelLeftOpen className="h-3.5 w-3.5" strokeWidth={1.9} />
              </button>
            </NavTooltip>
          </div>
          <nav className="sidebar-scroll flex-1 space-y-1.5 overflow-y-auto px-1.5 py-2">
            {items.map((item) => {
              const active = item.id === activeId;
              const ItemIcon = getNavIcon(item.icon);
              const chipCls = getLeafChipStyle(item.id);
              return (
                <NavTooltip key={item.id} label={item.label} subtitle={title} badge={item.count}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-label={item.label}
                    className={`relative flex h-9 w-9 items-center justify-center rounded-[9px] transition-all duration-150 ${
                      active
                        ? 'border border-[#B8D0FE] bg-gradient-to-b from-white to-[#F5F9FF] shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                        : 'hover:bg-white/85'
                    }`}
                  >
                    {active && (
                      <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2356D8]" />
                    )}
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-[6px] ${
                        active ? 'bg-[#2356D8] text-white' : chipCls
                      }`}
                    >
                      <ItemIcon className="h-[14px] w-[14px]" strokeWidth={active ? 2.1 : 1.9} />
                    </span>
                  </button>
                </NavTooltip>
              );
            })}
          </nav>
        </aside>

        <AnimatePresence>
          {tabletExpanded && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setTabletExpanded(false)}
                className="fixed inset-0 top-12 z-40 bg-slate-900/25 backdrop-blur-[1.5px]"
              />
              <motion.aside
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ type: 'spring', stiffness: 450, damping: 38 }}
                className="fixed bottom-0 left-0 top-12 z-50 flex w-[232px] flex-col border-r border-[#D4DFEE] bg-[#F3F6FA] shadow-[14px_0_36px_rgba(15,23,42,0.14)] select-none"
              >
                {renderExpandedList(() => setTabletExpanded(false), true)}
              </motion.aside>
            </>
          )}
        </AnimatePresence>
      </>
    );
  }

  return (
    <aside className="flex w-[216px] shrink-0 flex-col border-r border-[#E2E8F0] bg-[#F3F6FA] select-none">
      {renderExpandedList()}
    </aside>
  );
};
