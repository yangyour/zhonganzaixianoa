import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlignJustify,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Copy,
  Inbox,
  RotateCcw,
  Rows3,
} from 'lucide-react';

export type TableDensity = 'comfortable' | 'compact';

export function rowPadY(density: TableDensity): string {
  return density === 'compact' ? 'py-2' : 'py-3';
}

/** 表格行距密度切换器（舒适 / 紧凑，弹性滑块过渡） */
export const DensityToggle: React.FC<{
  value: TableDensity;
  onChange: (next: TableDensity) => void;
  className?: string;
}> = ({ value, onChange, className = '' }) => {
  const layoutId = `density-toggle-${useId()}`;
  return (
    <div
      className={`ax-segmented h-8 !p-[2.5px] ${className}`}
      role="group"
      aria-label="表格行距"
    >
      {(
        [
          { id: 'comfortable' as const, title: '舒适行距', Icon: Rows3 },
          { id: 'compact' as const, title: '紧凑行距', Icon: AlignJustify },
        ] as const
      ).map(({ id, title, Icon }) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            title={title}
            className={`relative flex h-[25px] w-7 items-center justify-center rounded-[6.5px] transition-colors ${
              active ? 'text-[#1D4ED8]' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 560, damping: 38 }}
                className="absolute inset-0 rounded-[6.5px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#FAFBFD] shadow-[0_1px_2.5px_rgba(15,23,42,0.08),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.05)]"
              />
            )}
            <Icon className="relative z-10 h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
};

export interface SortState {
  key: string;
  dir: 'asc' | 'desc';
}

export function cycleSort(prev: SortState | null, key: string): SortState | null {
  if (!prev || prev.key !== key) return { key, dir: 'asc' };
  if (prev.dir === 'asc') return { key, dir: 'desc' };
  return null;
}

/** 统一可排序表头单元格（常驻微弱双向排序提示，激活态钴蓝高亮） */
export const SortableTh: React.FC<{
  label: string;
  sortKey: string;
  sortState: SortState | null;
  onSort: (key: string) => void;
  align?: 'left' | 'right' | 'center';
  className?: string;
}> = ({ label, sortKey, sortState, onSort, align = 'left', className = '' }) => {
  const active = sortState?.key === sortKey;
  const justify =
    align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start';
  const textAlign =
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';

  return (
    <th className={`whitespace-nowrap py-2.5 ${textAlign} ${className}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`group/th inline-flex w-full items-center gap-1 transition hover:text-[#2356D8] ${justify} ${
          active ? 'font-semibold text-[#2356D8]' : 'text-slate-500'
        }`}
      >
        <span>{label}</span>
        {active ? (
          sortState.dir === 'asc' ? (
            <ArrowUp className="h-3 w-3 shrink-0 text-[#2356D8]" />
          ) : (
            <ArrowDown className="h-3 w-3 shrink-0 text-[#2356D8]" />
          )
        ) : (
          <ChevronsUpDown className="h-3 w-3 shrink-0 text-slate-300 transition group-hover/th:text-slate-500" />
        )}
      </button>
    </th>
  );
};

/** 等宽单据/编码微胶囊（支持悬停一键复制且不触发行点击） */
export const CodeChip: React.FC<{
  value: string;
  copyable?: boolean;
  onCopied?: (val: string) => void;
  className?: string;
}> = ({ value, copyable = true, onCopied, className = '' }) => {
  const [copied, setCopied] = useState(false);
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopied(true);
    onCopied?.(value);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1200);
  };

  if (!copyable) {
    return (
      <span
        className={`inline-flex max-w-full min-w-0 items-center whitespace-nowrap rounded-[6px] border border-[#DCE3EE] bg-gradient-to-b from-[#FAFBFD] to-[#EEF2F7] px-1.5 py-[2px] font-mono text-[11px] font-medium text-slate-600 shadow-[inset_0_1px_0_#FFFFFF] ${className}`}
      >
        <span className="min-w-0 truncate">{value}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? '已复制' : `复制 ${value}`}
      className={`group/code relative inline-flex max-w-full min-w-0 items-center whitespace-nowrap rounded-[6px] border px-1.5 py-[2px] font-mono text-[11px] font-medium shadow-[inset_0_1px_0_#FFFFFF] transition ${
        copied
          ? 'border-[#86DFBE] bg-gradient-to-b from-[#F0FDF9] to-[#D1FAE5] text-[#047857]'
          : 'border-[#DCE3EE] bg-gradient-to-b from-[#FAFBFD] to-[#EEF2F7] text-slate-600 hover:border-[#A8C4FC] hover:from-[#F2F7FF] hover:to-[#E5EEFF] hover:text-[#1D46B8]'
      } ${className}`}
    >
      <span className="min-w-0 truncate">{value}</span>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 items-center rounded-[4px] pl-1 transition-opacity ${
          copied
            ? 'bg-[#D1FAE5] text-[#047857] opacity-100'
            : 'bg-[#E5EEFF] text-[#1D4ED8] opacity-0 group-hover/code:opacity-100 group-focus-visible/code:opacity-100'
        }`}
      >
        {copied ? <Check className="h-2.5 w-2.5 stroke-[2.8]" /> : <Copy className="h-2.5 w-2.5" />}
      </span>
    </button>
  );
};

/** 商业财务金额单元格（等宽对齐 + 柔和货币前缀 + 语义色阶） */
export const AmountCell: React.FC<{
  value?: number | null;
  unit?: string;
  prefix?: string;
  tone?: 'default' | 'brand' | 'emerald' | 'muted';
  decimals?: number;
  className?: string;
}> = ({ value, unit = '', prefix = '¥', tone = 'default', decimals, className = '' }) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return <span className="text-slate-300">-</span>;
  }
  const num = Number(value);
  const formatted =
    decimals !== undefined
      ? num.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
      : num.toLocaleString('zh-CN');
  const toneCls =
    tone === 'brand'
      ? 'text-[#2356D8]'
      : tone === 'emerald'
      ? 'text-[#0F8A5F]'
      : tone === 'muted'
      ? 'text-slate-500'
      : 'text-slate-900';

  return (
    <span className={`inline-flex items-baseline font-semibold tabular-nums ${toneCls} ${className}`}>
      {prefix && <span className="mr-0.5 text-[11px] font-medium opacity-60">{prefix}</span>}
      <span>{formatted}</span>
      {unit && <span className="ml-0.5 text-[11px] font-medium opacity-65">{unit}</span>}
    </span>
  );
};

export interface TableSummaryMetric {
  label: string;
  value: string;
  tone?: 'default' | 'brand' | 'emerald' | 'rose';
}

interface TableFooterProps {
  total: number;
  filteredTotal?: number;
  selectedCount?: number;
  summaryMetrics?: TableSummaryMetric[];
  page?: number;
  pageSize?: number;
  pageSizeOptions?: number[];
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  extraRight?: React.ReactNode;
}

const PageSizeSelector: React.FC<{
  value: number;
  options: number[];
  onChange: (size: number) => void;
}> = ({ value, options, onChange }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative hidden sm:inline-flex">
      <button
        type="button"
        aria-label="每页条数"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[7px] border px-2.5 text-[11.5px] font-medium shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1px_0_rgba(15,23,42,0.04)] transition ${
          open
            ? 'border-[#2356D8] bg-white text-[#1D46B8] ring-2 ring-[#2356D8]/15'
            : 'border-[#D2DCE9] bg-gradient-to-b from-white to-[#F6F8FC] text-slate-600 hover:border-[#94A3B8] hover:text-slate-900'
        }`}
      >
        <span className="tabular-nums">{value} 条/页</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#2356D8]' : ''
          }`}
        />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.96 }}
            transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
            className="absolute bottom-full right-0 z-40 mb-1.5 min-w-[96px] overflow-hidden rounded-[9px] border border-[#DCE3EE] bg-white p-1 shadow-ax-high"
          >
            {options.map((sz) => {
              const active = sz === value;
              return (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    onChange(sz);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-[6px] px-2.5 py-1.5 text-left text-[11.5px] tabular-nums transition ${
                    active
                      ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                      : 'font-medium text-slate-600 hover:bg-[#F3F6FA] hover:text-slate-900'
                  }`}
                >
                  <span>{sz} 条/页</span>
                  {active && <Check className="h-3 w-3 shrink-0 text-[#2356D8]" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

/** 统一商业表格底栏（汇总指标 + 分页控制 + 自定义拓展槽） */
export const TableFooter: React.FC<TableFooterProps> = ({
  total,
  filteredTotal,
  selectedCount = 0,
  summaryMetrics,
  page,
  pageSize,
  pageSizeOptions = [10, 20, 50],
  onPageChange,
  onPageSizeChange,
  extraRight,
}) => {
  const effectiveTotal = filteredTotal ?? total;
  const hasPagination = Boolean(page && pageSize && onPageChange);
  const totalPages = hasPagination ? Math.max(1, Math.ceil(effectiveTotal / (pageSize || 10))) : 1;
  const startIdx = hasPagination && effectiveTotal > 0 ? ((page || 1) - 1) * (pageSize || 10) + 1 : 0;
  const endIdx = hasPagination ? Math.min(effectiveTotal, (page || 1) * (pageSize || 10)) : effectiveTotal;

  return (
    <div className="flex flex-col gap-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC]/85 px-3.5 py-2.5 text-xs text-slate-500 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums sm:gap-3">
        <span>
          {filteredTotal !== undefined && filteredTotal !== total ? (
            <>
              筛选 <strong className="font-semibold text-slate-900">{filteredTotal}</strong> / 共 {total} 条
            </>
          ) : (
            <>
              共 <strong className="font-semibold text-slate-900">{effectiveTotal}</strong> 条记录
            </>
          )}
        </span>

        {selectedCount > 0 && (
          <span className="rounded-[6px] border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#E1ECFF] px-2 py-[2.5px] text-[11px] font-semibold leading-none text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF]">
            已选 {selectedCount} 项
          </span>
        )}

        {summaryMetrics &&
          summaryMetrics.map((m) => {
            const cls =
              m.tone === 'brand'
                ? 'text-[#2356D8]'
                : m.tone === 'emerald'
                ? 'text-[#0F8A5F]'
                : m.tone === 'rose'
                ? 'text-[#BE123C]'
                : 'text-slate-900';
            return (
              <span key={m.label} className="inline-flex items-center gap-1.5">
                <span className="h-3 w-px bg-[#D8E0EB]" />
                <span>{m.label}</span>
                <strong className={`font-semibold ${cls}`}>{m.value}</strong>
              </span>
            );
          })}
      </div>

      <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end sm:gap-2.5">
        {extraRight}
        {hasPagination && (
          <div className="flex w-full items-center justify-between gap-2 tabular-nums sm:w-auto sm:justify-end">
            {onPageSizeChange && (
              <PageSizeSelector
                value={pageSize || 10}
                options={pageSizeOptions}
                onChange={onPageSizeChange}
              />
            )}
            <span className="hidden text-[11.5px] text-slate-400 sm:inline">
              {effectiveTotal > 0 ? `${startIdx}–${endIdx} / ${effectiveTotal}` : '0 条'}
            </span>
            <div className="flex w-full items-center justify-between gap-1.5 sm:inline-flex sm:w-auto sm:gap-1">
              <button
                type="button"
                disabled={(page || 1) <= 1}
                onClick={() => onPageChange?.(Math.max(1, (page || 1) - 1))}
                className="oa-btn-ghost h-9 min-w-[78px] !rounded-[8px] px-2.5 text-xs sm:h-7 sm:w-7 sm:min-w-0 sm:!rounded-[7px] sm:!p-0"
                aria-label="上一页"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span className="sm:hidden">上一页</span>
              </button>
              <span className="inline-flex h-9 min-w-[60px] items-center justify-center rounded-[8px] border border-[#DDE5F0] bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1px_0_rgba(15,23,42,0.04)] sm:h-7 sm:min-w-[46px] sm:rounded-[7px] sm:px-2 sm:text-[11.5px]">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={(page || 1) >= totalPages}
                onClick={() => onPageChange?.(Math.min(totalPages, (page || 1) + 1))}
                className="oa-btn-ghost h-9 min-w-[78px] !rounded-[8px] px-2.5 text-xs sm:h-7 sm:w-7 sm:min-w-0 sm:!rounded-[7px] sm:!p-0"
                aria-label="下一页"
              >
                <span className="sm:hidden">下一页</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/** 商业化表格空状态行（支持一键重置筛选与柔和入场） */
export const TableEmptyState: React.FC<{
  colSpan: number;
  title?: string;
  onReset?: () => void;
  resetLabel?: string;
  action?: React.ReactNode;
}> = ({ colSpan, title = '暂无匹配数据', onReset, resetLabel = '清空筛选条件', action }) => (
  <tr>
    <td colSpan={colSpan} className="py-16 text-center">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col items-center justify-center"
      >
        <div className="relative mb-3 flex items-center justify-center">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-[16px] border border-[#DCE5F2]/80 bg-gradient-to-b from-[#EEF3FF]/45 to-transparent"
          />
          <span className="oa-plinth relative z-10">
            <Inbox className="h-4.5 w-4.5" />
          </span>
        </div>
        <div className="text-xs font-semibold text-slate-600">{title}</div>
        {(onReset || action) && (
          <div className="mt-3 flex items-center gap-2">
            {onReset && (
              <button
                type="button"
                onClick={onReset}
                className="oa-rk oa-rk-approve px-3"
              >
                <RotateCcw className="h-3 w-3" />
                {resetLabel}
              </button>
            )}
            {action}
          </div>
        )}
      </motion.div>
    </td>
  </tr>
);
