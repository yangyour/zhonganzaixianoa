import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { registerOverlay } from '@/utils/overlayStack';

export type ModalTone = 'brand' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'indigo';

const MODAL_ACCENT_BAR: Record<ModalTone, string> = {
  brand: 'bg-[#2356D8]',
  emerald: 'bg-[#0F8A5F]',
  amber: 'bg-[#D97706]',
  rose: 'bg-[#DC2626]',
  cyan: 'bg-[#0E7490]',
  indigo: 'bg-[#4338CA]',
};

const MODAL_ICON_CHIP: Record<ModalTone, string> = {
  brand: 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/80',
  emerald: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80',
  amber: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80',
  rose: 'bg-rose-50 text-[#BE123C] ring-1 ring-inset ring-rose-200/80',
  cyan: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/80',
  indigo: 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/80',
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
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    return registerOverlay(`modal-${overlayId}`, () => closeRef.current());
  }, [open, overlayId]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <motion.div
            data-overlay-backdrop="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2.5px]"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
            className={`relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-2xl border border-[#DCE3EE] bg-white shadow-[0_24px_64px_rgba(15,23,42,0.18)] ${maxWidthClass}`}
          >
            {/* 精工语义顶栏（与 Drawer 一致的 3.5px 左侧语义指示条 + 图标芯片） */}
            <div className="relative flex shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-6 py-4">
              <span
                aria-hidden="true"
                className={`absolute bottom-3 left-0 top-3 w-[3.5px] rounded-r-full ${MODAL_ACCENT_BAR[tone]}`}
              />
              <div className="flex min-w-0 items-center gap-3 pl-0.5">
                {icon && (
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${MODAL_ICON_CHIP[tone]}`}
                  >
                    {icon}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-[15.5px] font-bold tracking-tight text-slate-900">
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
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-slate-400 transition hover:border-[#E2E8F0] hover:bg-[#F3F6FA] hover:text-slate-900"
                title="关闭 (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 内容主画布 */}
            <div
              className={`flex-1 overflow-y-auto px-6 py-5 ${
                canvas ? 'bg-[#F7F9FC]' : 'bg-white'
              }`}
            >
              {children}
            </div>

            {/* 固定磨砂操作底栏 */}
            {(footer || footerLeft) && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#FAFBFD] px-6 py-3.5">
                <div className="min-w-0 text-xs text-slate-500">{footerLeft}</div>
                <div className="ml-auto flex items-center gap-2">{footer}</div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
