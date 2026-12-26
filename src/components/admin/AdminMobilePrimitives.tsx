import React from 'react';
import { ChevronLeft, ChevronRight, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { getNavIcon } from '@/config/navIcons';

export interface AdminMobileSubNavItem {
  id: string;
  label: string;
  icon?: string;
  count?: number;
}

/**
 * 手机与平板竖屏 (<1024px) 后台二级横向导航条（替代 216px 左侧 AdminSidebar，彻底消除挤压）
 */
export const AdminMobileSubNav: React.FC<{
  items: AdminMobileSubNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  className?: string;
}> = ({ items, activeId, onSelect, className = '' }) => (
  <div
    className={`lg:hidden shrink-0 border-b border-[#E2E8F0] bg-[#F3F6FA]/95 px-3 py-1.5 backdrop-blur-sm ${className}`}
  >
    <nav
      aria-label="后台子菜单"
      className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1"
    >
      {items.map((item) => {
        const active = item.id === activeId;
        const Icon = getNavIcon(item.icon);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs transition-all duration-150 active:scale-[0.98] ${
              active
                ? 'bg-white font-semibold text-[#1D46B8] shadow-[0_1px_3px_rgba(35,86,216,0.12)] ring-1 ring-[#C7D8FE]'
                : 'font-medium text-slate-600 hover:bg-white/75 hover:text-slate-900'
            }`}
          >
            <Icon
              className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#2356D8]' : 'text-slate-400'}`}
              strokeWidth={active ? 2.1 : 1.8}
            />
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={`inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10.5px] font-semibold leading-none tabular-nums ${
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
  </div>
);

/**
 * 移动端商业卡片流底部精简分页器（>=36px 触控热区 + tabular-nums）
 */
export const MobilePaginationBar: React.FC<{
  page: number;
  pageSize: number;
  total: number;
  unitLabel?: string;
  onChange: (nextPage: number) => void;
  className?: string;
}> = ({ page, pageSize, total, unitLabel = '条', onChange, className = '' }) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  return (
    <div
      className={`flex items-center justify-between gap-2 border-t border-[#EDF2F7] bg-white px-3.5 py-2.5 text-xs text-slate-500 tabular-nums ${className}`}
    >
      <span className="truncate">
        共 <strong className="font-semibold text-slate-900">{total}</strong> {unitLabel}
      </span>
      <div className="inline-flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onChange(Math.max(1, safePage - 1))}
          className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs font-medium text-slate-700 transition active:scale-[0.98] hover:border-[#93B4FD] hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>上一页</span>
        </button>
        <span className="min-w-[44px] text-center font-semibold text-slate-700">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onChange(Math.min(totalPages, safePage + 1))}
          className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs font-medium text-slate-700 transition active:scale-[0.98] hover:border-[#93B4FD] hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>下一页</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

/**
 * 平板端左侧栏折叠切换按钮
 */
export const RailCollapseButton: React.FC<{
  collapsed: boolean;
  onToggle: () => void;
  label?: string;
  className?: string;
}> = ({ collapsed, onToggle, label = '侧栏', className = '' }) => (
  <button
    type="button"
    onClick={onToggle}
    title={collapsed ? `展开${label}` : `收起${label}`}
    aria-label={collapsed ? `展开${label}` : `收起${label}`}
    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-500 transition hover:border-[#93B4FD] hover:bg-[#EEF3FF]/60 hover:text-[#2356D8] active:scale-[0.97] ${className}`}
  >
    {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
  </button>
);
