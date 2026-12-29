import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ConfigProvider } from 'antd';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { Check, Lock, Maximize2, Minimize2, X } from 'lucide-react';
import { registerOverlay } from '@/utils/overlayStack';
import { useViewport } from '@/hooks/useViewport';

export type DrawerTone = 'brand' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'indigo';

const HEADER_ACCENT_BAR: Record<DrawerTone, string> = {
  brand: 'bg-gradient-to-b from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
  emerald: 'bg-gradient-to-b from-[#10B981] to-[#0D9488]',
  amber: 'bg-gradient-to-b from-[#F59E0B] to-[#EA580C]',
  rose: 'bg-gradient-to-b from-[#F43F5E] to-[#BE123C]',
  cyan: 'bg-gradient-to-b from-[#06B6D4] to-[#0284C7]',
  indigo: 'bg-gradient-to-b from-[#6366F1] to-[#7C3AED]',
};

const SECTION_ICON_CHIP: Record<DrawerTone, string> = {
  brand:
    'border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.12)]',
  emerald:
    'border border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,138,95,0.12)]',
  amber:
    'border border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#B45309] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(217,119,6,0.12)]',
  rose:
    'border border-[#F9B5C4] bg-gradient-to-br from-[#FFF5F7] to-[#FFE4E6] text-[#BE123C] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(190,18,60,0.12)]',
  cyan:
    'border border-[#96DFF2] bg-gradient-to-br from-[#ECFEFF] to-[#CFFAFE] text-[#0E7490] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(14,116,144,0.12)]',
  indigo:
    'border border-[#D5B5FE] bg-gradient-to-br from-[#FAF5FF] to-[#EDE9FE] text-[#5B21B6] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(109,40,217,0.12)]',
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
  const { isMobile } = useViewport();
  const overlayId = useId();
  const popupHostRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setFullscreen(false);
      return;
    }
    const host = popupHostRef.current;
    if (host) return registerOverlay(`drawer-${overlayId}`, host, () => closeRef.current());
  }, [open, overlayId]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div ref={popupHostRef} className={`fixed inset-0 ${zIndexClass} flex justify-end`}>
          <ConfigProvider getPopupContainer={() => popupHostRef.current || document.body}>
          <MotionConfig reducedMotion="user">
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
            tabIndex={-1}
            data-oa-panel="drawer"
            aria-modal="true"
            aria-label={title}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 430, damping: 40 }}
            className={`relative z-10 flex h-full w-full flex-col bg-[#F7F9FC] shadow-[-16px_0_48px_rgba(15,23,42,0.14)] md:border-l md:border-[#DCE3EE] ${
              fullscreen || isMobile ? 'max-w-none' : widthClass
            }`}
          >
            {/* 精工顶部标题与动作条 */}
            <div className="oa-panel-head relative flex shrink-0 items-center justify-between gap-2.5 border-b border-[#E2E8F0] bg-white/95 px-4 pb-3 pt-[calc(12px+env(safe-area-inset-top,0px))] backdrop-blur-md md:gap-4 md:px-6 md:py-3.5">
              <span
                aria-hidden="true"
                className={`hidden md:block absolute bottom-3 left-0 top-3 w-[3.5px] rounded-r-full ${HEADER_ACCENT_BAR[tone]}`}
              />
              <div className="min-w-0 flex-1 md:pl-1">
                <div className="flex flex-wrap items-center gap-1.5 md:gap-2">
                  <h2 title={title} className="line-clamp-2 break-words text-[15px] font-bold tracking-tight text-slate-900 md:text-[16px]">
                    {title}
                  </h2>
                  {badge}
                </div>
                {subtitle && (
                  <p title={subtitle} className="mt-0.5 line-clamp-2 break-words text-[11.5px] text-slate-500 tabular-nums md:text-xs">{subtitle}</p>
                )}
              </div>

              {headerExtra && <div className="oa-panel-extra">{headerExtra}</div>}
              <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
                {allowFullscreen && !isMobile && (
                  <button
                    type="button"
                    onClick={() => setFullscreen((v) => !v)}
                    className="oa-icon-key hidden md:inline-flex"
                    aria-pressed={fullscreen}
                    title={fullscreen ? '还原宽度' : '全屏展开'}
                  >
                    {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="oa-close-key"
                  title="关闭 (Esc)"
                  aria-label="关闭抽屉"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 冷铂浅灰滚动主内容区 */}
            <div className={`oa-panel-content min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-4 md:px-6 md:py-5 ${bodyClassName}`}>{children}</div>

            {/* 固定磨砂操作底栏 */}
            {footer && (
              <div className="oa-panel-footer flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-white/95 px-4 pb-[max(16px,env(safe-area-inset-bottom,0px))] pt-3 shadow-[0_-4px_16px_rgba(15,23,42,0.03)] backdrop-blur-md md:gap-3 md:px-6 md:py-3">
                {footer}
              </div>
            )}
          </motion.div>
          </MotionConfig>
          </ConfigProvider>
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 md:px-4">
        <div className="flex min-w-0 items-center gap-2">
          {icon && (
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] ${SECTION_ICON_CHIP[tone]}`}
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
    <div className={noPadding ? '' : 'p-3.5 md:p-4'}>{children}</div>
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
  const railRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || rail.scrollWidth <= rail.clientWidth) return;
    const active = rail.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      rail.querySelector<HTMLElement>('[aria-current="step"]');
    if (!active) return;
    const delta = active.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    rail.scrollLeft += delta - (rail.clientWidth - active.offsetWidth) / 2;
  }, [activeViewKey, currentIndex, steps.length]);
  const safeIdx = Math.max(0, Math.min(steps.length - 1, currentIndex));
  const fillPct =
    steps.length <= 1
      ? 100
      : completedAll
      ? 100
      : Math.round((safeIdx / (steps.length - 1)) * 100);

  return (
    <div
      ref={railRef}
      className={`overflow-x-auto no-scrollbar rounded-xl border px-3 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4 sm:py-4 ${
        locked ? 'border-rose-200 bg-rose-50/40' : 'border-[#E2E8F0] bg-white'
      } ${className}`}
    >
      <div
        className="relative"
        style={{ minWidth: steps.length > 5 ? `${steps.length * 60}px` : undefined }}
      >
        {/* 背景底轨 + 动态渐变填充轨 */}
        <div
          aria-hidden="true"
          style={{ insetInline: `calc(50% / ${Math.max(1, steps.length)})` }}
          className="absolute top-[15px] h-[2.5px] rounded-full bg-[#E8EDF5]"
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
                aria-current={isCurrent ? 'step' : undefined}
                aria-pressed={clickable && activeViewKey ? isViewing : undefined}
                title={step.label}
                disabled={!clickable}
                onClick={() => onStepClick?.(step.key)}
                className={`group flex min-w-0 flex-col items-center rounded-lg px-1 py-0.5 text-center transition ${
                  clickable ? 'cursor-pointer hover:bg-[#F5F8FF]' : 'cursor-default'
                } ${isViewing ? 'bg-[#EEF3FF]/80 ring-1 ring-[#C7D8FE]' : ''}`}
              >
                <span
                  className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-[9px] text-[11px] font-bold transition-all ${
                    locked
                      ? 'border border-[#F9B5C4] bg-gradient-to-br from-[#FFF5F7] to-[#FFE4E6] text-[#BE123C] shadow-[inset_0_1px_0_#FFFFFF]'
                      : isDone
                      ? 'border border-[#0F766E] bg-gradient-to-br from-[#10B981] to-[#0D9488] text-white shadow-[0_2px_7px_rgba(13,148,136,0.34),inset_0_1px_0_rgba(255,255,255,0.35),inset_0_-1.5px_0_rgba(6,78,59,0.28)]'
                      : isCurrent
                      ? 'border border-[#1D4ED8] bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_0_0_4px_rgba(37,99,235,0.16),0_3px_9px_rgba(37,99,235,0.36),inset_0_1px_0_rgba(255,255,255,0.35)]'
                      : 'border border-[#D2DCE9] bg-gradient-to-b from-white to-[#F3F6FA] text-slate-400 shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.05)] group-hover:border-[#93B4FD]'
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
                  className={`mt-2 max-w-full truncate text-[11.5px] leading-tight ${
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
                  <span className="mt-0.5 max-w-full truncate font-mono text-[10px] tabular-nums text-slate-400">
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
          className={`rounded-[9px] border border-[#E6ECF5] bg-gradient-to-b from-[#FAFBFD] to-[#F5F8FC]/65 px-3.5 py-2.5 shadow-[inset_0_1px_0_#FFFFFF] ${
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
