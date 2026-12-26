import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Lock, Maximize2, Minimize2, X } from 'lucide-react';
import { registerOverlay } from '@/utils/overlayStack';

export type DrawerTone = 'brand' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'indigo';

const HEADER_ACCENT_BAR: Record<DrawerTone, string> = {
  brand: 'bg-[#2356D8]',
  emerald: 'bg-[#0F8A5F]',
  amber: 'bg-[#D97706]',
  rose: 'bg-[#DC2626]',
  cyan: 'bg-[#0E7490]',
  indigo: 'bg-[#4338CA]',
};

const SECTION_ICON_CHIP: Record<DrawerTone, string> = {
  brand: 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/75',
  emerald: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/75',
  amber: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/75',
  rose: 'bg-rose-50 text-[#BE123C] ring-1 ring-inset ring-rose-200/75',
  cyan: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/75',
  indigo: 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/75',
};

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  tone?: DrawerTone;
  widthClass?: string;
  zIndexClass?: string;
  headerExtra?: React.ReactNode;
  footer?: React.ReactNode;
  allowFullscreen?: boolean;
  bodyClassName?: string;
  children: React.ReactNode;
}

/**
 * 2026 商业化企业 OA 侧滑工作台抽屉：
 * - 磨砂白顶栏（左侧 3px 语意指示条 + 标题徽标 + 动作区与窗控分隔线）
 * - 冷铂淡青灰画布（#F7F9FC）托起纯白卡片层次，杜绝白底压白块的平淡感
 * - 固定磨砂底栏（操作按钮层次清晰）
 */
export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  badge,
  tone = 'brand',
  widthClass = 'max-w-3xl',
  zIndexClass = 'z-50',
  headerExtra,
  footer,
  allowFullscreen = true,
  bodyClassName = '',
  children,
}) => {
  const [fullscreen, setFullscreen] = useState(false);
  const overlayId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setFullscreen(false);
      return;
    }
    return registerOverlay(`drawer-${overlayId}`, () => closeRef.current());
  }, [open, overlayId]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={`fixed inset-0 ${zIndexClass} flex justify-end`}>
          <motion.div
            data-overlay-backdrop="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 430, damping: 40 }}
            className={`relative z-10 flex h-full w-full flex-col border-l border-[#DCE3EE] bg-[#F7F9FC] shadow-[-16px_0_48px_rgba(15,23,42,0.14)] ${
              fullscreen ? 'max-w-none' : widthClass
            }`}
          >
            {/* 精工顶部标题与动作条 */}
            <div className="relative flex shrink-0 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white/95 px-6 py-3.5 backdrop-blur-md">
              <span
                aria-hidden="true"
                className={`absolute bottom-3 left-0 top-3 w-[3.5px] rounded-r-full ${HEADER_ACCENT_BAR[tone]}`}
              />
              <div className="min-w-0 flex-1 pl-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-[16px] font-bold tracking-tight text-slate-900">
                    {title}
                  </h2>
                  {badge}
                </div>
                {subtitle && (
                  <p className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">{subtitle}</p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {headerExtra}
                {headerExtra && <span className="mx-1 h-4 w-px bg-[#E2E8F0]" aria-hidden="true" />}
                {allowFullscreen && (
                  <button
                    type="button"
                    onClick={() => setFullscreen((v) => !v)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-slate-500 transition hover:border-[#E2E8F0] hover:bg-[#F3F6FA] hover:text-slate-900"
                    title={fullscreen ? '还原宽度' : '全屏展开'}
                  >
                    {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-slate-500 transition hover:border-[#E2E8F0] hover:bg-[#F3F6FA] hover:text-slate-900"
                  title="关闭 (Esc)"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 冷铂浅灰滚动主内容区 */}
            <div className={`flex-1 overflow-y-auto px-6 py-5 ${bodyClassName}`}>{children}</div>

            {/* 固定磨砂操作底栏 */}
            {footer && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-white/95 px-6 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.03)] backdrop-blur-md">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

/** 抽屉内统一纯白浮卡分区 */
export const DrawerSection: React.FC<{
  title?: string;
  icon?: React.ReactNode;
  tone?: DrawerTone;
  badge?: React.ReactNode;
  extra?: React.ReactNode;
  noPadding?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ title, icon, tone = 'brand', badge, extra, noPadding = false, className = '', children }) => (
  <section
    className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${className}`}
  >
    {(title || extra) && (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {icon && (
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${SECTION_ICON_CHIP[tone]}`}
            >
              {icon}
            </span>
          )}
          {title && <h3 className="truncate text-[13px] font-semibold text-slate-900">{title}</h3>}
          {badge}
        </div>
        {extra && <div className="flex shrink-0 items-center gap-2">{extra}</div>}
      </div>
    )}
    <div className={noPadding ? '' : 'p-4'}>{children}</div>
  </section>
);

export interface StepRailNode {
  key: string;
  label: string;
  subLabel?: string;
}

/**
 * 2026 贯通式渐变节点进度轨（用于 PMP 7 步 / 合同 7 节点 / 工单 5 步 / 销售七步法）
 */
export const DrawerStepRail: React.FC<{
  steps: StepRailNode[];
  currentIndex: number;
  completedAll?: boolean;
  locked?: boolean;
  activeViewKey?: string;
  onStepClick?: (key: string) => void;
  className?: string;
}> = ({
  steps,
  currentIndex,
  completedAll = false,
  locked = false,
  activeViewKey,
  onStepClick,
  className = '',
}) => {
  const safeIdx = Math.max(0, Math.min(steps.length - 1, currentIndex));
  const fillPct =
    steps.length <= 1
      ? 100
      : completedAll
      ? 100
      : Math.round((safeIdx / (steps.length - 1)) * 100);

  return (
    <div
      className={`rounded-xl border px-4 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
        locked ? 'border-rose-200 bg-rose-50/40' : 'border-[#E2E8F0] bg-white'
      } ${className}`}
    >
      <div className="relative">
        {/* 背景底轨 + 动态渐变填充轨 */}
        <div
          aria-hidden="true"
          className="absolute left-6 right-6 top-[13px] h-[2.5px] rounded-full bg-[#E8EDF5]"
        >
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${fillPct}%` }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="h-full rounded-full"
            style={{
              background: locked
                ? '#DC2626'
                : 'linear-gradient(90deg, #0F8A5F 0%, #2356D8 100%)',
            }}
          />
        </div>

        {/* 均匀排布节点 */}
        <div
          className="relative grid gap-1"
          style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
        >
          {steps.map((step, idx) => {
            const isDone = !locked && (completedAll || idx < safeIdx);
            const isCurrent = !locked && !completedAll && idx === safeIdx;
            const isViewing = activeViewKey === step.key;
            const clickable = Boolean(onStepClick);

            return (
              <button
                key={step.key}
                type="button"
                disabled={!clickable}
                onClick={() => onStepClick?.(step.key)}
                className={`group flex flex-col items-center rounded-lg px-1 py-0.5 text-center transition ${
                  clickable ? 'cursor-pointer hover:bg-[#F5F8FF]' : 'cursor-default'
                } ${isViewing ? 'bg-[#EEF3FF]/80 ring-1 ring-[#C7D8FE]' : ''}`}
              >
                <span
                  className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold transition-all ${
                    locked
                      ? 'border-2 border-rose-300 bg-white text-[#DC2626]'
                      : isDone
                      ? 'bg-[#0F8A5F] text-white shadow-[0_2px_6px_rgba(15,138,95,0.28)]'
                      : isCurrent
                      ? 'bg-[#2356D8] text-white shadow-[0_0_0_4px_rgba(35,86,216,0.16)]'
                      : 'border-2 border-[#DCE3EE] bg-white text-slate-400 group-hover:border-[#9BB8FD]'
                  }`}
                >
                  {locked ? (
                    <Lock className="h-3 w-3" />
                  ) : isDone ? (
                    <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                  ) : (
                    idx + 1
                  )}
                </span>
                <span
                  className={`mt-2 truncate text-[11.5px] leading-tight ${
                    locked
                      ? 'font-semibold text-[#DC2626]'
                      : isCurrent || isViewing
                      ? 'font-bold text-[#1D46B8]'
                      : isDone
                      ? 'font-semibold text-slate-800'
                      : 'font-medium text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
                {step.subLabel && (
                  <span className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                    {step.subLabel}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/** 抽屉内键值信息网格 */
export const DrawerKvGrid: React.FC<{
  items: { label: string; value: React.ReactNode; span2?: boolean }[];
  cols?: 2 | 3 | 4;
  className?: string;
}> = ({ items, cols = 3, className = '' }) => {
  const colCls =
    cols === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : cols === 4
      ? 'grid-cols-2 sm:grid-cols-4'
      : 'grid-cols-2 sm:grid-cols-3';
  return (
    <div className={`grid gap-3 ${colCls} ${className}`}>
      {items.map((it) => (
        <div
          key={it.label}
          className={`rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 ${
            it.span2 ? 'sm:col-span-2' : ''
          }`}
        >
          <div className="text-[11px] font-medium text-slate-400">{it.label}</div>
          <div className="mt-1 text-xs font-semibold text-slate-900">{it.value}</div>
        </div>
      ))}
    </div>
  );
};
