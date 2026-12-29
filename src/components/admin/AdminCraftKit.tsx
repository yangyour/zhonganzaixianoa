import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronsUpDown,
  CornerDownLeft,
  FileCode2,
  FolderTree,
  KeyRound,
  Minus,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getNavIcon } from '@/config/navIcons';
import type { SysMenuNode } from '@/services/api/adminFoundation.api';
import type { OrgRoleItem } from '@/services/api/org.api';
import type { DataScopeMode } from '@/types/oa';

// ============================================================================
// 1. SpringSwitch — Apple / Linear 触感弹簧开关（取代平淡 AntD Switch）
// ============================================================================

export interface SpringSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}

export const SpringSwitch: React.FC<SpringSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  size = 'sm',
  ariaLabel,
}) => {
  const isSm = size === 'sm';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex shrink-0 cursor-pointer items-center rounded-full p-[2px] transition-colors duration-200 before:absolute before:-inset-2.5 before:content-[''] md:before:-inset-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 disabled:cursor-not-allowed disabled:opacity-45 ${
        isSm ? 'h-[19px] w-[34px]' : 'h-[22px] w-[40px]'
      } ${
        checked
          ? 'bg-[#2356D8] shadow-[inset_0_1px_1px_rgba(0,0,0,0.12)]'
          : 'bg-[#CBD5E1] hover:bg-[#BAC6D8] shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)]'
      }`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 580, damping: 34 }}
        className={`pointer-events-none block rounded-full bg-white shadow-[0_1px_3px_rgba(15,23,42,0.28),0_0.5px_1px_rgba(15,23,42,0.14)] ${
          isSm ? 'h-[15px] w-[15px]' : 'h-[18px] w-[18px]'
        } ${checked ? (isSm ? 'translate-x-[15px]' : 'translate-x-[18px]') : 'translate-x-0'}`}
      />
    </button>
  );
};

// ============================================================================
// 2. TactileStepper — Figma / Linear 软填充数值步进器（取代 AntD InputNumber）
// ============================================================================

export interface TactileStepperProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
}

export const TactileStepper: React.FC<TactileStepperProps> = ({
  value,
  onChange,
  min = 0,
  max = 9999,
  step = 10,
  className = '',
}) => {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  return (
    <div
      className={`group flex h-[30px] items-center rounded-lg border border-transparent bg-[#F3F6FA]/90 px-1 transition hover:border-[#CBD5E1] focus-within:border-[#2356D8] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#2356D8]/12 ${className}`}
    >
      <button
        type="button"
        disabled={value <= min}
        onClick={(e) => onChange(clamp(value - (e.shiftKey ? 1 : step)))}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-800 hover:shadow-xs active:scale-90 disabled:opacity-30"
        title={`减 ${step}（按住 Shift 减 1）`}
        aria-label="减小排序号"
      >
        <Minus className="h-3 w-3" />
      </button>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (!Number.isNaN(parsed)) onChange(clamp(parsed));
        }}
        className="w-full min-w-0 bg-transparent text-center font-mono text-xs font-medium tabular-nums text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        disabled={value >= max}
        onClick={(e) => onChange(clamp(value + (e.shiftKey ? 1 : step)))}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-800 hover:shadow-xs active:scale-90 disabled:opacity-30"
        title={`加 ${step}（按住 Shift 加 1）`}
        aria-label="增大排序号"
      >
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
};

// ============================================================================
// Portal Popover Positioning Hook
// ============================================================================

function useFloatingRect(
  open: boolean,
  anchorRef: React.RefObject<HTMLElement | null>,
  panelWidth: number,
  align: 'left' | 'right' = 'left'
) {
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: panelWidth,
  });

  useEffect(() => {
    if (!open) return;
    const sync = () => {
      const el = anchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const maxW = Math.max(180, window.innerWidth - 16);
      const w = Math.min(Math.max(panelWidth, r.width), maxW);
      let left = align === 'right' ? r.right - w : r.left;
      left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
      const estH = 310;
      const spaceBelow = window.innerHeight - r.bottom - 8;
      const top =
        spaceBelow >= Math.min(estH, 200) || r.top < 220
          ? r.bottom + 6
          : Math.max(8, r.top - estH - 6);
      setPos({ top, left, width: w });
    };
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync, true);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync, true);
    };
  }, [open, anchorRef, panelWidth, align]);

  return pos;
}

// ============================================================================
// 3. CraftCombobox — Raycast / Linear 可搜索富状态下拉选择器（取代 AntD Select）
// ============================================================================

export interface CraftComboboxOption {
  value: string;
  label: string;
  subLabel?: string;
  badge?: string;
  dotColor?: string;
  icon?: React.ReactNode;
  searchText?: string;
  group?: string;
}

export interface CraftComboboxProps {
  value: string;
  options: CraftComboboxOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  leadingIcon?: React.ReactNode;
  activeAccent?: boolean;
  onClear?: () => void;
  align?: 'left' | 'right';
  panelWidth?: number;
  variant?: 'outline' | 'soft';
  className?: string;
}

export const CraftCombobox: React.FC<CraftComboboxProps> = ({
  value,
  options,
  onChange,
  placeholder = '请选择',
  searchPlaceholder = '搜索选项...',
  searchable = true,
  leadingIcon,
  activeAccent = false,
  onClear,
  align = 'left',
  panelWidth = 248,
  variant = 'outline',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pos = useFloatingRect(open, triggerRef, panelWidth, align);

  const selected = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      `${o.label} ${o.subLabel || ''} ${o.badge || ''} ${o.searchText || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [options, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && filtered[activeIdx]) {
        e.preventDefault();
        onChange(filtered[activeIdx].value);
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, filtered, activeIdx, onChange]);

  const baseTrigger =
    variant === 'soft'
      ? 'border-transparent bg-[#F3F6FA]/90 hover:border-[#CBD5E1] hover:bg-[#EEF2F7]/90'
      : activeAccent
      ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8] shadow-[0_1px_2px_rgba(35,86,216,0.1)]'
      : 'border-[#DCE3EE] bg-white text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#BAC6D8] hover:bg-[#FAFBFD]';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-8 items-center justify-between gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition active:scale-[0.99] ${baseTrigger} ${className}`}
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {leadingIcon && <span className="shrink-0">{leadingIcon}</span>}
          {selected?.dotColor && (
            <span
              style={{ backgroundColor: selected.dotColor }}
              className="h-1.5 w-1.5 shrink-0 rounded-full"
            />
          )}
          <span className="truncate">{selected?.label || placeholder}</span>
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          {activeAccent && onClear ? (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onClear();
                setOpen(false);
              }}
              className="flex h-4 w-4 items-center justify-center rounded-full text-[#1D46B8]/70 transition hover:bg-white hover:text-[#1D46B8]"
              title="清除筛选"
            >
              <X className="h-3 w-3" />
            </span>
          ) : (
            <ChevronsUpDown className="h-3.5 w-3.5 text-slate-400" />
          )}
        </span>
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panelRef}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                width: pos.width,
                zIndex: 1200,
              }}
              className="overflow-hidden rounded-xl border border-[#CBD5E1]/90 bg-white shadow-[0_16px_42px_rgba(15,23,42,0.14),0_2px_6px_rgba(15,23,42,0.05)]"
            >
              {searchable && (
                <div className="flex items-center gap-1.5 border-b border-[#EDF2F7] px-2.5 py-2">
                  <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full min-w-0 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}

              <div className="sidebar-scroll max-h-[248px] overflow-y-auto p-1">
                {filtered.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">暂无匹配项</div>
                ) : (
                  filtered.map((opt, idx) => {
                    const isSel = opt.value === value;
                    const isAct = idx === activeIdx;
                    const prevGroup = idx > 0 ? filtered[idx - 1].group : undefined;
                    const showGroup = opt.group && opt.group !== prevGroup;
                    return (
                      <React.Fragment key={opt.value}>
                        {showGroup && (
                          <div className="px-2 pb-1 pt-2 text-[10.5px] font-semibold tracking-wide text-slate-400 first:pt-1">
                            {opt.group}
                          </div>
                        )}
                        <button
                          type="button"
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => {
                            onChange(opt.value);
                            setOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                            isSel
                              ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                              : isAct
                              ? 'bg-[#F3F6FA] text-slate-900'
                              : 'text-slate-700'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {opt.dotColor && (
                              <span
                                style={{ backgroundColor: opt.dotColor }}
                                className="h-1.5 w-1.5 shrink-0 rounded-full"
                              />
                            )}
                            {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                            <div className="min-w-0 leading-tight">
                              <div className="truncate">{opt.label}</div>
                              {opt.subLabel && (
                                <div className="truncate text-[10.5px] font-normal text-slate-400">
                                  {opt.subLabel}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {opt.badge && (
                              <span className="tabular-nums text-[10.5px] font-normal text-slate-400">
                                {opt.badge}
                              </span>
                            )}
                            {isSel && <Check className="h-3.5 w-3.5 text-[#2356D8]" />}
                          </div>
                        </button>
                      </React.Fragment>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

// ============================================================================
// 4. ParentNodePicker — 软填充树形节点选择器（取代 AntD TreeSelect）
// ============================================================================

export interface ParentNodePickerProps {
  value: string;
  rootValue: string;
  menuTree: SysMenuNode[];
  excludeId?: string | null;
  onChange: (nextId: string) => void;
}

interface FlatParentOption {
  id: string;
  title: string;
  icon: string;
  type: 'ROOT' | 'M' | 'C';
  depth: number;
  searchText: string;
}

export const ParentNodePicker: React.FC<ParentNodePickerProps> = ({
  value,
  rootValue,
  menuTree,
  excludeId,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pos = useFloatingRect(open, triggerRef, 286, 'right');

  const options = useMemo<FlatParentOption[]>(() => {
    const out: FlatParentOption[] = [
      {
        id: rootValue,
        title: '顶级目录',
        icon: 'FolderTree',
        type: 'ROOT',
        depth: 0,
        searchText: '顶级目录 root',
      },
    ];
    const walk = (nodes: SysMenuNode[], depth: number) => {
      for (const n of nodes) {
        if (n.id === excludeId || n.menuType === 'F') continue;
        out.push({
          id: n.id,
          title: n.title,
          icon: n.icon || '',
          type: n.menuType,
          depth,
          searchText: `${n.title} ${n.menuKey} ${n.path || ''}`.toLowerCase(),
        });
        if (n.children?.length) walk(n.children, depth + 1);
      }
    };
    walk(menuTree, 1);
    return out;
  }, [menuTree, excludeId, rootValue]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.searchText.includes(q));
  }, [options, query]);

  const selected = useMemo(
    () => options.find((o) => o.id === value) || options[0],
    [options, value]
  );

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const SelIcon = getNavIcon(
    selected?.icon,
    selected?.type === 'C' ? FileCode2 : FolderTree
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-[30px] w-full items-center justify-between gap-2 rounded-lg border border-transparent bg-[#F3F6FA]/90 px-2.5 text-left text-xs text-slate-900 transition hover:border-[#CBD5E1] focus:border-[#2356D8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2356D8]/12"
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          <SelIcon className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
          <span className="truncate font-medium">{selected?.title || '顶级目录'}</span>
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panelRef}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                width: pos.width,
                zIndex: 1200,
              }}
              className="overflow-hidden rounded-xl border border-[#CBD5E1]/90 bg-white shadow-[0_16px_42px_rgba(15,23,42,0.14)]"
            >
              <div className="flex items-center gap-1.5 border-b border-[#EDF2F7] px-2.5 py-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索上级目录或页面..."
                  className="w-full min-w-0 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
                />
              </div>
              <div className="sidebar-scroll max-h-[260px] overflow-y-auto p-1">
                {filtered.map((item) => {
                  const isSel = item.id === value;
                  const Ic = getNavIcon(item.icon, item.type === 'C' ? FileCode2 : FolderTree);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onChange(item.id);
                        setOpen(false);
                      }}
                      style={{ paddingLeft: `${10 + item.depth * 14}px` }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg py-1.5 pr-2.5 text-left text-xs transition ${
                        isSel
                          ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                          : 'text-slate-700 hover:bg-[#F3F6FA]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5 truncate">
                        <Ic
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSel ? 'text-[#2356D8]' : 'text-slate-400'
                          }`}
                        />
                        <span className="truncate">{item.title}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {item.type !== 'ROOT' && (
                          <span className="text-[10px] font-normal text-slate-400">
                            {item.type === 'M' ? '目录' : '页面'}
                          </span>
                        )}
                        {isSel && <Check className="h-3.5 w-3.5 text-[#2356D8]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

// ============================================================================
// 5. IconStudioPicker — Notion / Raycast 分类可搜索图标工作室弹窗
// ============================================================================

const ICON_CATEGORIES: { id: string; label: string; icons: string[] }[] = [
  {
    id: 'nav',
    label: '导航',
    icons: [
      'LayoutDashboard',
      'Home',
      'FolderTree',
      'Layers',
      'Compass',
      'AppWindow',
      'Grid3X3',
      'Bookmark',
      'FileCode2',
      'BookOpen',
    ],
  },
  {
    id: 'biz',
    label: '业务',
    icons: [
      'BriefcaseBusiness',
      'Building2',
      'Users',
      'UsersRound',
      'FolderKanban',
      'FileSignature',
      'Receipt',
      'Target',
      'BarChart3',
      'Award',
      'Rocket',
      'LifeBuoy',
    ],
  },
  {
    id: 'sys',
    label: '系统与安全',
    icons: [
      'Settings',
      'Shield',
      'KeyRound',
      'SlidersHorizontal',
      'Database',
      'Cable',
      'ScrollText',
      'Bot',
      'Bell',
      'Sparkles',
    ],
  },
];

export interface IconStudioPickerProps {
  value: string;
  onChange: (iconName: string) => void;
}

export const IconStudioPicker: React.FC<IconStudioPickerProps> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState<string>('all');
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pos = useFloatingRect(open, triggerRef, 296, 'right');

  const CurrentIcon = getNavIcon(value, FolderTree);

  const visibleIcons = useMemo(() => {
    const pool =
      cat === 'all'
        ? ICON_CATEGORIES.flatMap((c) => c.icons)
        : ICON_CATEGORIES.find((c) => c.id === cat)?.icons || [];
    const q = query.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter((name) => name.toLowerCase().includes(q));
  }, [cat, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-[32px] w-full items-center justify-between gap-2 rounded-lg border border-transparent bg-[#F3F6FA]/90 px-2.5 text-xs transition hover:border-[#CBD5E1] hover:bg-white focus:border-[#2356D8] focus:outline-none"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white text-[#2356D8] shadow-xs ring-1 ring-slate-200/80">
            <CurrentIcon className="h-3.5 w-3.5" />
          </span>
          <span className="truncate font-mono text-[11px] text-slate-600">
            {value || '默认图标'}
          </span>
        </span>
        <span className="shrink-0 text-[11px] font-medium text-[#2356D8]">更换</span>
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panelRef}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                width: pos.width,
                zIndex: 1200,
              }}
              className="overflow-hidden rounded-xl border border-[#CBD5E1]/90 bg-white shadow-[0_16px_42px_rgba(15,23,42,0.14)]"
            >
              <div className="flex items-center gap-1.5 border-b border-[#EDF2F7] px-2.5 py-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索图标名称..."
                  className="w-full min-w-0 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
                />
              </div>

              <div className="flex items-center gap-1 border-b border-[#F1F5F9] px-2.5 py-1.5 text-[11px]">
                {[{ id: 'all', label: '全部' }, ...ICON_CATEGORIES].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCat(c.id)}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      cat === c.id
                        ? 'bg-[#EEF3FF] text-[#1D46B8]'
                        : 'text-slate-500 hover:bg-[#F3F6FA] hover:text-slate-800'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="sidebar-scroll grid max-h-[212px] grid-cols-5 gap-1.5 overflow-y-auto p-2.5 sm:grid-cols-6">
                {visibleIcons.map((iconName) => {
                  const Ic = getNavIcon(iconName);
                  const active = value === iconName;
                  return (
                    <button
                      key={iconName}
                      type="button"
                      title={iconName}
                      onClick={() => {
                        onChange(iconName);
                        setOpen(false);
                      }}
                      className={`flex h-9 items-center justify-center rounded-lg border transition active:scale-95 ${
                        active
                          ? 'border-[#2356D8] bg-[#EEF3FF] text-[#2356D8] shadow-[0_2px_8px_rgba(35,86,216,0.16)]'
                          : 'border-transparent bg-[#FAFBFD] text-slate-600 hover:border-[#CBD5E1] hover:bg-white hover:text-slate-900'
                      }`}
                    >
                      <Ic className="h-4 w-4" />
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

// ============================================================================
// 6. MenuCommandPalette — Linear / Vercel ⌘K 玻璃态命令面板
// ============================================================================

export interface CommandPaletteAction {
  id: string;
  label: string;
  subLabel?: string;
  icon: React.ReactNode;
  shortcut?: string;
  onRun: () => void;
}

export interface MenuCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  nodes: SysMenuNode[];
  quickActions: CommandPaletteAction[];
  onSelectNode: (node: SysMenuNode) => void;
}

export const MenuCommandPalette: React.FC<MenuCommandPaletteProps> = ({
  open,
  onClose,
  nodes,
  quickActions,
  onSelectNode,
}) => {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const commandPanel = useRef<HTMLDivElement>(null);
  const resultList = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) resultList.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, cursor]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<
      | { kind: 'action'; key: string; action: CommandPaletteAction }
      | { kind: 'node'; key: string; node: SysMenuNode }
    > = [];

    if (!q) {
      quickActions.forEach((a) => list.push({ kind: 'action', key: `act:${a.id}`, action: a }));
      nodes.slice(0, 8).forEach((n) => list.push({ kind: 'node', key: `node:${n.id}`, node: n }));
      return list;
    }

    quickActions
      .filter((a) => `${a.label} ${a.subLabel || ''}`.toLowerCase().includes(q))
      .forEach((a) => list.push({ kind: 'action', key: `act:${a.id}`, action: a }));

    nodes
      .filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.menuKey.toLowerCase().includes(q) ||
          (n.path || '').toLowerCase().includes(q) ||
          (n.perms || '').toLowerCase().includes(q)
      )
      .slice(0, 14)
      .forEach((n) => list.push({ kind: 'node', key: `node:${n.id}`, node: n }));

    return list;
  }, [query, nodes, quickActions]);

  useEffect(() => {
    setCursor(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || !commandPanel.current?.contains(e.target as Node)) return;
      if (e.key === 'Tab') {
        const controls = commandPanel.current.querySelectorAll<HTMLElement>('input, button:enabled');
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (e.shiftKey ? e.target === first : e.target === last) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCursor((c) => (items.length > 0 ? (c + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCursor((c) => (items.length > 0 ? (c - 1 + items.length) % items.length : 0));
      } else if (e.key === 'Enter' && e.target === searchField.current && items[cursor]) {
        e.preventDefault();
        const picked = items[cursor];
        if (picked.kind === 'action') picked.action.onRun();
        else onSelectNode(picked.node);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items, cursor, onClose, onSelectNode]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 z-[1300] flex items-start justify-center bg-slate-900/24 px-3 pt-[8vh] backdrop-blur-[2px] sm:px-4 sm:pt-[13vh]"
        >
          <motion.div
            ref={commandPanel}
            role="dialog"
            aria-modal="true"
            aria-label="搜索菜单和指令"
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[80dvh] w-[540px] max-w-full flex-col overflow-hidden rounded-2xl border border-[#CBD5E1]/90 bg-white shadow-[0_24px_64px_rgba(15,23,42,0.22)]"
          >
            {/* Spotlight Search Input */}
            <div className="flex items-center gap-2.5 border-b border-[#EDF2F7] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-[#2356D8]" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                ref={searchField} aria-label="搜索菜单、路由、权限码或指令" placeholder="搜索菜单、路由、权限码或指令"
                className="w-full min-w-0 bg-transparent text-[13.5px] text-slate-900 outline-none placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空菜单搜索"
                  onClick={() => { setQuery(''); searchField.current?.focus(); }}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <kbd className="oa-kbd">ESC</kbd>
            </div>

            {/* Grouped Results */}
            <div ref={resultList} className="sidebar-scroll min-h-0 max-h-[64dvh] overflow-y-auto p-2 sm:max-h-[340px]">
              {items.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  未找到与「{query}」匹配的菜单或指令
                </div>
              ) : (
                items.map((entry, idx) => {
                  const active = idx === cursor;
                  const prevKind = idx > 0 ? items[idx - 1].kind : null;
                  const showHeader = entry.kind !== prevKind;
                  if (entry.kind === 'action') {
                    const a = entry.action;
                    return (
                      <React.Fragment key={entry.key}>
                        {showHeader && (
                          <div className="px-2.5 pb-1 pt-1 text-[10.5px] font-semibold tracking-wide text-slate-400">
                            快捷指令
                          </div>
                        )}
                        <button
                          type="button"
                          data-active={active} onFocus={() => setCursor(idx)} onMouseEnter={() => setCursor(idx)}
                          onClick={() => {
                            a.onRun();
                            onClose();
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                            active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'text-slate-700'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                                active ? 'bg-white text-[#2356D8] shadow-xs' : 'bg-[#F3F6FA] text-slate-500'
                              }`}
                            >
                              {a.icon}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-medium">{a.label}</div>
                              {a.subLabel && (
                                <div className="truncate text-[10.5px] text-slate-400">
                                  {a.subLabel}
                                </div>
                              )}
                            </div>
                          </div>
                          {a.shortcut && <kbd className="oa-kbd">{a.shortcut}</kbd>}
                        </button>
                      </React.Fragment>
                    );
                  }

                  const n = entry.node;
                  const Ic = getNavIcon(
                    n.icon,
                    n.menuType === 'F' ? KeyRound : n.menuType === 'C' ? FileCode2 : FolderTree
                  );
                  return (
                    <React.Fragment key={entry.key}>
                      {showHeader && (
                        <div className="px-2.5 pb-1 pt-2 text-[10.5px] font-semibold tracking-wide text-slate-400">
                          菜单与权限节点
                        </div>
                      )}
                      <button
                        type="button"
                        data-active={active} onFocus={() => setCursor(idx)} onMouseEnter={() => setCursor(idx)}
                        onClick={() => {
                          onSelectNode(n);
                          onClose();
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                          active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'text-slate-700'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                              active ? 'bg-white text-[#2356D8] shadow-xs' : 'bg-[#F3F6FA] text-slate-500'
                            }`}
                          >
                            <Ic className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0 leading-tight">
                            <div className="truncate font-semibold">{n.title}</div>
                            <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
                              {n.path || n.perms || n.menuKey}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 text-[10.5px] font-medium text-slate-400">
                          {n.menuType === 'M' ? '目录' : n.menuType === 'C' ? '页面' : '操作'}
                        </span>
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>

            {/* Footer Hints */}
            <div className="flex items-center justify-between border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2 text-[11px] text-slate-400">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <kbd className="oa-kbd">↑</kbd>
                  <kbd className="oa-kbd">↓</kbd>
                  <span>切换</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="oa-kbd">
                    <CornerDownLeft className="h-2.5 w-2.5" />
                  </kbd>
                  <span>直达</span>
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-slate-400">
                <Sparkles className="h-3 w-3 text-[#2356D8]" />
                <span>共 {nodes.length} 项节点</span>
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

// ============================================================================
// 7. CraftCheckbox — Linear / Stripe 弹簧微动效复选框（取代原生 HTML checkbox）
// ============================================================================

export interface CraftCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  ariaLabel?: string;
  size?: 'sm' | 'md';
}

export const CraftCheckbox: React.FC<CraftCheckboxProps> = ({
  checked,
  indeterminate = false,
  onClick,
  ariaLabel,
  size = 'md',
}) => {
  const active = checked || indeterminate;
  const dim = size === 'sm' ? 'h-3.5 w-3.5 rounded-[4px]' : 'h-4 w-4 rounded-[5px]';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center justify-center border transition-all duration-150 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${dim} ${
        active
          ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-[0_1px_2px_rgba(35,86,216,0.28)]'
          : 'border-[#CBD5E1] bg-white hover:border-[#2356D8]/70 hover:bg-[#F8FAFF]'
      }`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {indeterminate ? (
          <motion.span
            key="indet"
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.5, opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            <Minus className="h-2.5 w-2.5" strokeWidth={3} />
          </motion.span>
        ) : checked ? (
          <motion.span
            key="chk"
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.5, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 620, damping: 32 }}
          >
            <Check className="h-2.5 w-2.5" strokeWidth={3} />
          </motion.span>
        ) : null}
      </AnimatePresence>
    </button>
  );
};

// ============================================================================
// 8. InlineConfirmDelete — Linear / Vercel 两段式内联防误删按钮（取代 AntD Popconfirm）
// ============================================================================

export interface InlineConfirmDeleteProps {
  onConfirm: () => void | Promise<void>;
  variant?: 'icon' | 'text';
  label?: string;
  confirmLabel?: string;
  ariaLabel?: string;
  className?: string;
}

export const InlineConfirmDelete: React.FC<InlineConfirmDeleteProps> = ({
  onConfirm,
  variant = 'text',
  label = '删除',
  confirmLabel = '确认删除',
  ariaLabel = '删除',
  className = '',
}) => {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 3600);
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setArmed(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', onDown);
    };
  }, [armed]);

  const handleConfirm = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try {
      await onConfirm();
      setArmed(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={wrapRef} className={`inline-flex items-center ${className}`}>
      <AnimatePresence mode="wait" initial={false}>
        {armed ? (
          <motion.div
            key="armed"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92 }}
            transition={{ duration: 0.13 }}
            className="inline-flex items-center gap-1"
          >
            <button
              type="button"
              disabled={busy}
              onClick={(e) => void handleConfirm(e)}
              className="inline-flex h-6 items-center gap-1 rounded-md bg-[#DC2626] px-2 text-[11px] font-semibold text-white shadow-[0_1px_3px_rgba(220,38,38,0.3)] transition hover:bg-[#B91C1C] active:scale-95 disabled:opacity-50"
            >
              <span>{busy ? '删除中…' : confirmLabel}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setArmed(false);
              }}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="取消删除"
            >
              <X className="h-3 w-3" />
            </button>
          </motion.div>
        ) : variant === 'icon' ? (
          <motion.button
            key="idle-icon"
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(e) => {
              e.stopPropagation();
              setArmed(true);
            }}
            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] active:scale-90"
            aria-label={ariaLabel}
            title={label}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </motion.button>
        ) : (
          <motion.button
            key="idle-text"
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(e) => {
              e.stopPropagation();
              setArmed(true);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#DC2626] transition hover:bg-rose-50 active:scale-95"
            aria-label={ariaLabel}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{label}</span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
};

// ============================================================================
// 9. ScopeTierPopover — 精致数据视野分层选择浮层（取代角色表头/卡片 AntD Popover）
// ============================================================================

const SCOPE_TIER_OPTIONS: {
  code: DataScopeMode;
  label: string;
  short: string;
  color: string;
  pct: number;
}[] = [
  { code: 'ALL', label: '全公司', short: '查看全公司业务数据', color: '#2356D8', pct: 100 },
  { code: 'DEPT_AND_SUB', label: '本部门及下级', short: '管理本部门与下属团队', color: '#4338CA', pct: 76 },
  { code: 'BUSINESS_RELATED', label: '业务关联', short: '铁三角协作与关联单据', color: '#0E7490', pct: 48 },
  { code: 'SELF_ONLY', label: '仅本人', short: '仅限个人负责数据', color: '#475569', pct: 22 },
];

export interface ScopeTierPopoverProps {
  value: DataScopeMode;
  onChange: (next: DataScopeMode) => void;
  align?: 'left' | 'right';
  triggerClassName?: string;
}

export const ScopeTierPopover: React.FC<ScopeTierPopoverProps> = ({
  value,
  onChange,
  align = 'left',
  triggerClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pos = useFloatingRect(open, triggerRef, 218, align);

  const current =
    SCOPE_TIER_OPTIONS.find((o) => o.code === value) || SCOPE_TIER_OPTIONS[SCOPE_TIER_OPTIONS.length - 1];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 font-medium text-slate-600 transition hover:bg-[#EEF3FF]/80 hover:text-[#1D46B8] ${triggerClassName}`}
      >
        <span style={{ backgroundColor: current.color }} className="h-1.5 w-1.5 rounded-full" />
        <span>{current.label}</span>
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panelRef}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                width: pos.width,
                zIndex: 1200,
              }}
              className="overflow-hidden rounded-xl border border-[#CBD5E1]/90 bg-white p-1.5 shadow-[0_16px_40px_rgba(15,23,42,0.14)]"
            >
              <div className="px-2 pb-1.5 pt-1 text-[10.5px] font-semibold tracking-wide text-slate-400">
                数据范围策略
              </div>
              <div className="space-y-0.5">
                {SCOPE_TIER_OPTIONS.map((opt) => {
                  const act = opt.code === value;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChange(opt.code);
                        setOpen(false);
                      }}
                      className={`flex w-full flex-col gap-1 rounded-lg px-2.5 py-1.5 text-left transition ${
                        act ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'text-slate-700 hover:bg-[#F3F6FA]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <span
                            style={{ backgroundColor: opt.color }}
                            className="h-1.5 w-1.5 rounded-full"
                          />
                          <span>{opt.label}</span>
                        </span>
                        {act && <Check className="h-3.5 w-3.5 text-[#2356D8]" />}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] text-slate-400">{opt.short}</span>
                        <span className="h-1 w-10 overflow-hidden rounded-full bg-[#E2E8F0]">
                          <span
                            style={{ width: `${opt.pct}%`, backgroundColor: opt.color }}
                            className="block h-full rounded-full"
                          />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

// ============================================================================
// 10. RoleMultiPicker — 成员 360 可搜索多选角色浮层（取代无搜索 AntD Popover）
// ============================================================================

export interface RoleMultiPickerProps {
  roles: OrgRoleItem[];
  selectedRoleIds: string[];
  busyRoleId?: string | null;
  onToggleRole: (roleId: string) => void;
}

export const RoleMultiPicker: React.FC<RoleMultiPickerProps> = ({
  roles,
  selectedRoleIds,
  busyRoleId,
  onToggleRole,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pos = useFloatingRect(open, triggerRef, 260, 'right');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter((r) => `${r.name} ${r.code}`.toLowerCase().includes(q));
  }, [roles, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-medium transition active:scale-95 ${
          open
            ? 'bg-[#EEF3FF] text-[#1D46B8]'
            : 'text-[#2356D8] hover:bg-[#EEF3FF]'
        }`}
      >
        <Plus className="h-3 w-3" />
        <span>调整角色</span>
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panelRef}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                width: pos.width,
                zIndex: 1200,
              }}
              className="overflow-hidden rounded-xl border border-[#CBD5E1]/90 bg-white shadow-[0_16px_42px_rgba(15,23,42,0.16)]"
            >
              <div className="flex items-center gap-1.5 border-b border-[#EDF2F7] px-2.5 py-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`搜索 ${roles.length} 个角色...`}
                  className="w-full min-w-0 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="清空角色搜索"
                    onClick={() => { setQuery(''); panelRef.current?.querySelector('input')?.focus(); }}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <div className="sidebar-scroll max-h-60 space-y-0.5 overflow-y-auto p-1">
                {filtered.length === 0 ? (
                  <div className="py-5 text-center text-xs text-slate-400">无匹配角色</div>
                ) : (
                  filtered.map((role) => {
                    const active = selectedRoleIds.includes(role.id);
                    const busy = busyRoleId === role.id;
                    const isHighPriv = role.dataScope === 'ALL' || role.name.includes('总经理');
                    return (
                      <button
                        key={role.id}
                        type="button"
                        disabled={busy}
                        onClick={() => onToggleRole(role.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                          active
                            ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                            : 'text-slate-700 hover:bg-[#F3F6FA]'
                        } disabled:opacity-50`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                          {isHighPriv ? (
                            <ShieldAlert className="h-3 w-3 shrink-0 text-[#DC2626]/75" />
                          ) : (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
                          )}
                          <span className="truncate">{role.name}</span>
                        </span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />}
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};
