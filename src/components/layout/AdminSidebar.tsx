import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { getLeafChipStyle, getNavIcon } from '@/config/navIcons';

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
  const HeaderIcon = getNavIcon(icon);

  return (
    <aside className="flex w-[216px] shrink-0 flex-col border-r border-[#E2E8F0] bg-[#F3F6FA] select-none">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#E5EBF3] px-3">
        <div className="flex min-w-0 items-center gap-2">
          {backTo ? (
            <button
              type="button"
              onClick={() => navigate(backTo)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#D8E0EB] bg-white text-slate-500 transition hover:border-[#2356D8]/50 hover:text-[#2356D8]"
              title="返回上级"
              aria-label="返回上级"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          ) : (
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[#2356D8] text-white shadow-sm">
              <HeaderIcon className="h-3.5 w-3.5" strokeWidth={2} />
            </div>
          )}
          <span className="truncate text-[13px] font-semibold text-slate-900">{title}</span>
        </div>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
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
              onClick={() => onSelect(item.id)}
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
                  className="absolute inset-0 rounded-[8px] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-[#C7D8FE]/90"
                >
                  <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2356D8]" />
                </motion.span>
              )}
              <span className="relative z-10 flex min-w-0 items-center gap-2">
                <span
                  className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] transition-colors ${
                    active ? 'bg-[#2356D8] text-white' : chipCls
                  }`}
                >
                  <ItemIcon className="h-[13px] w-[13px]" strokeWidth={active ? 2.15 : 1.9} />
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.count !== undefined && (
                <span
                  className={`relative z-10 inline-flex h-[17px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-medium leading-none tabular-nums ${
                    active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'bg-[#E5EBF3] text-slate-500'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </aside>
  );
};
