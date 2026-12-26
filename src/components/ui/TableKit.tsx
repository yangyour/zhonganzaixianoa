import React, { useState } from 'react';
import {
  AlignJustify,
  ArrowDown,
  ArrowUp,
  Check,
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

/** 表格行距密度切换器（舒适 / 紧凑） */
export const DensityToggle: React.FC<{
  value: TableDensity;
  onChange: (next: TableDensity) => void;
  className?: string;
}> = ({ value, onChange, className = '' }) => (
  <div
    className={`inline-flex h-8 items-center rounded-full border border-[#D8E0EB] bg-[#F8FAFC] p-0.5 ${className}`}
    role="group"
    aria-label="表格行距"
  >
    <button
      type="button"
      onClick={() => onChange('comfortable')}
      title="舒适行距"
      className={`flex h-[26px] w-7 items-center justify-center rounded-full transition ${
        value === 'comfortable'
          ? 'bg-white text-[#2356D8] shadow-sm ring-1 ring-[#C7D8FE]'
          : 'text-slate-400 hover:text-slate-700'
      }`}
    >
      <Rows3 className="h-3.5 w-3.5" />
    </button>
    <button
      type="button"
      onClick={() => onChange('compact')}
      title="紧凑行距"
      className={`flex h-[26px] w-7 items-center justify-center rounded-full transition ${
        value === 'compact'
          ? 'bg-white text-[#2356D8] shadow-sm ring-1 ring-[#C7D8FE]'
          : 'text-slate-400 hover:text-slate-700'
      }`}
    >
      <AlignJustify className="h-3.5 w-3.5" />
    </button>
  </div>
);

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
        className={`inline-flex max-w-full min-w-0 items-center whitespace-nowrap rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/70 ${className}`}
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
      className={`group/code relative inline-flex max-w-full min-w-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[11px] font-medium ring-1 ring-inset transition ${
        copied
          ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
          : 'bg-[#F1F5F9] text-slate-600 ring-slate-200/70 hover:bg-[#EEF3FF] hover:text-[#1D46B8] hover:ring-[#C7D8FE]'
      } ${className}`}
    >
      <span className="min-w-0 truncate">{value}</span>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 items-center rounded bg-[#EEF3FF] pl-1 transition-opacity ${
          copied
            ? 'text-[#0F8A5F] opacity-100'
            : 'text-[#2356D8] opacity-0 group-hover/code:opacity-100 group-focus-visible/code:opacity-100'
        }`}
      >
        {copied ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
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
    <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC]/85 px-5 py-2.5 text-xs text-slate-500">
      <div className="flex flex-wrap items-center gap-3 tabular-nums">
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
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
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

      <div className="flex flex-wrap items-center gap-2.5">
        {extraRight}
        {hasPagination && (
          <div className="flex items-center gap-2 tabular-nums">
            {onPageSizeChange && (
              <select
                value={pageSize}
                onChange={(e) => onPageSizeChange(Number(e.target.value))}
                aria-label="每页条数"
                className="h-7 rounded-md border border-[#D8E0EB] bg-white px-2 py-0 text-[11.5px] font-medium leading-none text-slate-600 outline-none transition hover:border-[#94A3B8] focus:border-[#2356D8]"
              >
                {pageSizeOptions.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz} 条/页
                  </option>
                ))}
              </select>
            )}
            <span className="hidden text-[11.5px] text-slate-400 sm:inline">
              {effectiveTotal > 0 ? `${startIdx}–${endIdx} / ${effectiveTotal}` : '0 条'}
            </span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={(page || 1) <= 1}
                onClick={() => onPageChange?.(Math.max(1, (page || 1) - 1))}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-[#D8E0EB] bg-white text-slate-600 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="上一页"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[44px] text-center text-[11.5px] font-semibold text-slate-700">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={(page || 1) >= totalPages}
                onClick={() => onPageChange?.(Math.min(totalPages, (page || 1) + 1))}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-[#D8E0EB] bg-white text-slate-600 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="下一页"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/** 商业化表格空状态行（支持一键重置筛选） */
export const TableEmptyState: React.FC<{
  colSpan: number;
  title?: string;
  onReset?: () => void;
  resetLabel?: string;
  action?: React.ReactNode;
}> = ({ colSpan, title = '暂无匹配数据', onReset, resetLabel = '清空筛选条件', action }) => (
  <tr>
    <td colSpan={colSpan} className="py-14 text-center">
      <div className="flex flex-col items-center justify-center">
        <span className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3F6FA] text-slate-400 ring-1 ring-[#E2E8F0]">
          <Inbox className="h-4 w-4" />
        </span>
        <div className="text-xs font-medium text-slate-500">{title}</div>
        {(onReset || action) && (
          <div className="mt-3 flex items-center gap-2">
            {onReset && (
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-3 py-1 text-xs font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#2356D8] hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                {resetLabel}
              </button>
            )}
            {action}
          </div>
        )}
      </div>
    </td>
  </tr>
);
