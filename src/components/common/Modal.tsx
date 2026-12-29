import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ConfigProvider } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { registerOverlay } from '@/utils/overlayStack';
import { useMediaQuery } from '@/hooks/useViewport';

export type ModalTone = 'brand' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'indigo';

const MODAL_TOP_BAR: Record<ModalTone, string> = {
  brand: 'from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
  emerald: 'from-[#10B981] to-[#0D9488]',
  amber: 'from-[#F59E0B] to-[#EA580C]',
  rose: 'from-[#F43F5E] to-[#BE123C]',
  cyan: 'from-[#06B6D4] to-[#0284C7]',
  indigo: 'from-[#6366F1] to-[#7C3AED]',
};

const MODAL_ICON_CHIP: Record<ModalTone, string> = {
  brand:
    'border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.14)]',
  emerald:
    'border border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,138,95,0.14)]',
  amber:
    'border border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#B45309] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(217,119,6,0.14)]',
  rose:
    'border border-[#F9B5C4] bg-gradient-to-br from-[#FFF5F7] to-[#FFE4E6] text-[#BE123C] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(190,18,60,0.14)]',
  cyan:
    'border border-[#96DFF2] bg-gradient-to-br from-[#ECFEFF] to-[#CFFAFE] text-[#0E7490] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(14,116,144,0.14)]',
  indigo:
    'border border-[#D5B5FE] bg-gradient-to-br from-[#FAF5FF] to-[#EDE9FE] text-[#5B21B6] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(109,40,217,0.14)]',
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  tone?: ModalTone;
  canvas?: boolean;
  maxWidthClass?: string;
  footerLeft?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  badge,
  tone = 'brand',
  canvas = false,
  maxWidthClass = 'max-w-lg',
  footerLeft,
  footer,
  children,
}) => {
  const overlayId = useId();
  const isSheetViewport = useMediaQuery('(max-width: 639px)');
  const popupHostRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    return registerOverlay(`modal-${overlayId}`, () => closeRef.current());
  }, [open, overlayId]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div ref={popupHostRef} className="fixed inset-0 z-[60] flex items-end justify-center p-0 sm:items-center sm:p-4">
          <ConfigProvider getPopupContainer={() => popupHostRef.current || document.body}>
          <motion.div
            data-overlay-backdrop="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={
              isSheetViewport
                ? { opacity: 0, y: 42 }
                : { opacity: 0, scale: 0.96, y: 10 }
            }
            animate={
              isSheetViewport
                ? { opacity: 1, y: 0 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              isSheetViewport
                ? { opacity: 0, y: 28, transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] } }
                : { opacity: 0, scale: 0.975, y: 6, transition: { duration: 0.13, ease: [0.22, 1, 0.36, 1] } }
            }
            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
            className={`relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-b-0 border-[#DCE3EE] bg-white shadow-[0_24px_64px_rgba(15,23,42,0.18)] sm:max-h-[88vh] sm:rounded-2xl sm:border-b ${maxWidthClass}`}
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 z-20 h-[2.5px] bg-gradient-to-r ${MODAL_TOP_BAR[tone]}`}
            />
            {/* 手机端底部 Sheet 拖拽提示条 */}
            <div className="flex shrink-0 justify-center bg-white pb-0.5 pt-2.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-slate-300/85" />
            </div>

            {/* 简洁顶栏 */}
            <div className="relative flex shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 py-3 sm:px-6 sm:py-4">
              <div className="flex min-w-0 items-center gap-2.5">
                {icon && (
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] ${MODAL_ICON_CHIP[tone]}`}
                  >
                    {icon}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-[15px] font-bold tracking-tight text-slate-900 sm:text-[15.5px]">
                      {title}
                    </h3>
                    {badge}
                  </div>
                  {subtitle && (
                    <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="oa-close-key"
                title="关闭 (Esc)"
                aria-label="关闭弹窗"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 内容主画布 */}
            <div
              className={`flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 ${
                canvas ? 'bg-[#F7F9FC]' : 'bg-white'
              }`}
            >
              {children}
            </div>

            {/* 固定磨砂操作底栏 */}
            {(footer || footerLeft) && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[#E2E8F0] bg-[#FAFBFD] px-4 pb-[max(16px,env(safe-area-inset-bottom,0px))] pt-3 sm:gap-3 sm:px-6 sm:py-3.5">
                {footerLeft && <div className="min-w-0 text-xs text-slate-500">{footerLeft}</div>}
                <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{footer}</div>
              </div>
            )}
          </motion.div>
          </ConfigProvider>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
