import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from 'lucide-react';

/**
 * HR 商业多端响应式共享辅助套件（严守商务蓝铂 #2356D8 / #F7F9FC / #FFFFFF / #E2E8F0 体系）
 * - 手机端 (<768px) 2×2 紧凑指标带、单行横滑状态条、折叠高级筛选抽屉、商业精工卡片流与触控分页
 * - 平板端 (768px–1023px) 优先级列分层
 * - 桌面端 (>=1024px) 100% 保持原貌零退化
 */

/** 4 列 MetricBand 在手机端 (<768px) 紧凑 2×2 网格，平板 2×2 / 桌面 4×1 */
export const HR_METRIC_BAND_4_CLS =
  '!px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-6 [&_.grid]:grid-cols-2 lg:[&_.grid]:grid-cols-4 [&_.grid>div]:min-w-0 [&_.grid>div]:!px-3 [&_.grid>div]:!py-2.5 sm:[&_.grid>div]:!px-4 sm:[&_.grid>div]:!py-3';

/** 单行横滑无滚动条状态/标签条（用于 SegmentedTabs / FilterPillGroup，含移动端右侧柔白渐隐提示） */
export const HR_HSCROLL_TABS_CLS =
  '!flex-nowrap overflow-x-auto max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>button]:shrink-0';

/** ActionPill 单行防折行补丁（修正共享 ActionPill 内部 svg 块级换行问题） */
export const HR_PILL_INLINE_CLS =
  '!whitespace-nowrap [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5 [&>span]:whitespace-nowrap';

/** 抽屉响应式内容区内边距（手机紧凑并预留底部安全余量，平板与桌面舒展） */
export const HR_DRAWER_BODY_CLS = '!px-3.5 !py-3.5 !pb-6 sm:!px-6 sm:!py-5';

/** 手机端单行横滑容器包装器（右侧柔和渐隐遮罩提示可继续横滑） */
export const HrHScrollFade: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div className={`relative min-w-0 max-w-full ${className}`}>
    {children}
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-white/95 to-transparent sm:hidden"
    />
  </div>
);

/** 手机端可折叠分析/图表摘要条（首屏优先露出核心业务列表/看板/日历，按需展开图表） */
export const HrMobileAnalyticsToggle: React.FC<{
  title: string;
  summary: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  icon?: React.ReactNode;
  className?: string;
}> = ({ title, summary, open, onToggle, icon, className = '' }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    className={`flex w-full items-center justify-between gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition active:bg-[#F8FAFF] ${className}`}
  >
    <div className="flex min-w-0 items-center gap-2">
      {icon && (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8]">
          {icon}
        </span>
      )}
      <div className="min-w-0">
        <div className="truncate text-xs font-semibold text-slate-900">{title}</div>
        <div className="truncate text-[11px] text-slate-500 tabular-nums">{summary}</div>
      </div>
    </div>
    <span className="inline-flex h-7 shrink-0 items-center rounded-md bg-[#F3F6FA] px-2 text-[11px] font-semibold text-[#1D46B8]">
      {open ? '收起' : '展开'}
    </span>
  </button>
);

/** 手机端高级筛选/工具箱切换按钮（带已激活钴蓝角标，>=36px 触控热区） */
export const HrFilterToggleButton: React.FC<{
  open: boolean;
  onClick: () => void;
  activeCount?: number;
  label?: string;
  alertDot?: boolean;
}> = ({ open, onClick, activeCount = 0, label = '筛选', alertDot = false }) => (
  <button
    type="button"
    onClick={onClick}
    aria-expanded={open}
    className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[9px] border px-2.5 text-xs font-medium transition active:scale-[0.98] ${
      open || activeCount > 0
        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
        : 'border-[#D2DCE9] bg-white text-slate-700 hover:border-[#94A3B8]'
    }`}
  >
    {open ? <X className="h-3.5 w-3.5 shrink-0" /> : <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />}
    <span>{label}</span>
    {activeCount > 0 && (
      <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2356D8] px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
        {activeCount}
      </span>
    )}
    {alertDot && activeCount === 0 && (
      <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" aria-hidden="true" />
    )}
  </button>
);

/** 手机端工具条平滑折叠扩展面板（空间连续展开/收起） */
export const HrCollapsiblePanel: React.FC<{
  open: boolean;
  children: React.ReactNode;
}> = ({ open, children }) => (
  <AnimatePresence initial={false}>
    {open && (
      <motion.div
        initial={{ height: 0, opacity: 0 }}
        animate={{ height: 'auto', opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="overflow-hidden"
      >
        <div className="mt-2 space-y-2.5 border-t border-[#EDF2F7] pt-2.5">{children}</div>
      </motion.div>
    )}
  </AnimatePresence>
);

/** 手机端卡片内 2~3 格极简细线指标带（零套盒，单层白卡 + #EDF2F7 极细分割线 + tabular-nums） */
export const HrCardMetricStrip: React.FC<{
  cols?: 2 | 3;
  items: {
    label: string;
    value: React.ReactNode;
    sub?: React.ReactNode;
  }[];
  className?: string;
}> = ({ cols = 3, items, className = '' }) => (
  <div
    className={`grid divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] pt-2.5 ${
      cols === 2 ? 'grid-cols-2' : 'grid-cols-3'
    } ${className}`}
  >
    {items.map((it, idx) => (
      <div
        key={it.label}
        className={`min-w-0 ${idx === 0 ? 'pr-2' : idx === items.length - 1 ? 'pl-2.5' : 'px-2.5'}`}
      >
        <div className="truncate text-[10.5px] font-medium text-slate-400">{it.label}</div>
        <div className="mt-0.5 truncate text-xs font-bold text-slate-900 tabular-nums">
          {it.value}
        </div>
        {it.sub && (
          <div className="mt-0.5 truncate text-[10px] text-slate-500 tabular-nums">{it.sub}</div>
        )}
      </div>
    ))}
  </div>
);

/** 手机端单层纯白商业记录卡片 */
export const HrMobileCard: React.FC<{
  onClick?: () => void;
  selected?: boolean;
  dimmed?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ onClick, selected = false, dimmed = false, className = '', children }) => (
  <div
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onClick={onClick}
    onKeyDown={
      onClick
        ? (e) => {
            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onClick();
            }
          }
        : undefined
    }
    className={`rounded-xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors ${
      onClick ? 'cursor-pointer active:bg-[#F8FAFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500' : ''
    } ${
      selected
        ? 'border-[#2356D8] ring-1 ring-[#2356D8]/25'
        : 'border-[#DCE4F0]'
    } ${dimmed ? 'opacity-75' : ''} ${className}`}
  >
    {children}
  </div>
);

/** 手机端精简分页与统计汇总底栏 */
export const HrMobilePager: React.FC<{
  total: number;
  filteredTotal?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (p: number) => void;
  summaryMetrics?: { label: string; value: string; tone?: 'default' | 'brand' | 'emerald' | 'rose' }[];
}> = ({ total, filteredTotal, page, pageSize, onPageChange, summaryMetrics }) => {
  const effectiveTotal = filteredTotal ?? total;
  const hasPagination = Boolean(page && pageSize && onPageChange);
  const totalPages = hasPagination ? Math.max(1, Math.ceil(effectiveTotal / (pageSize || 10))) : 1;

  return (
    <div className="rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5 text-xs text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span>
            {filteredTotal !== undefined && filteredTotal !== total ? (
              <>
                筛选 <strong className="font-semibold text-slate-900">{filteredTotal}</strong> / {total} 条
              </>
            ) : (
              <>
                共 <strong className="font-semibold text-slate-900">{effectiveTotal}</strong> 条
              </>
            )}
          </span>
          {summaryMetrics?.map((m) => (
            <span key={m.label} className="inline-flex items-center gap-1">
              <span className="text-slate-300">·</span>
              <span>{m.label}</span>
              <strong
                className={
                  m.tone === 'brand'
                    ? 'font-semibold text-[#2356D8]'
                    : m.tone === 'emerald'
                    ? 'font-semibold text-[#0F8A5F]'
                    : m.tone === 'rose'
                    ? 'font-semibold text-[#BE123C]'
                    : 'font-semibold text-slate-900'
                }
              >
                {m.value}
              </strong>
            </span>
          ))}
        </div>

        {hasPagination && totalPages > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={(page || 1) <= 1}
              onClick={() => onPageChange?.(Math.max(1, (page || 1) - 1))}
              aria-label="上一页"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D2DCE9] bg-white text-slate-700 transition active:bg-[#F3F6FA] disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="inline-flex h-9 min-w-[52px] items-center justify-center rounded-lg bg-[#F8FAFC] px-2 font-mono text-xs font-semibold text-slate-800">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={(page || 1) >= totalPages}
              onClick={() => onPageChange?.(Math.min(totalPages, (page || 1) + 1))}
              aria-label="下一页"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D2DCE9] bg-white text-slate-700 transition active:bg-[#F3F6FA] disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/** 手机端空状态卡片 */
export const HrMobileEmptyCard: React.FC<{
  title: string;
  onReset?: () => void;
}> = ({ title, onReset }) => (
  <div className="rounded-xl border border-[#DCE4F0] bg-white px-4 py-10 text-center">
    <div className="text-xs font-semibold text-slate-500">{title}</div>
    {onReset && (
      <button
        type="button"
        onClick={onReset}
        className="mt-3 inline-flex h-9 items-center justify-center rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-3.5 text-xs font-semibold text-[#1D46B8] active:scale-[0.98]"
      >
        重置筛选条件
      </button>
    )}
  </div>
);
