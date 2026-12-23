import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { registerOverlay } from '@/utils/overlayStack';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  headerExtra?: React.ReactNode;
  footer?: React.ReactNode;
  allowFullscreen?: boolean;
  children: React.ReactNode;
}

/**
 * Astryx 侧滑抽屉：克制暗幕、发丝线边缘、纯白通透主体与圆角头部。
 */
export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-3xl',
  headerExtra,
  footer,
  allowFullscreen = true,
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
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            data-overlay-backdrop="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 440, damping: 40 }}
            className={`relative z-10 flex h-full w-full flex-col border-l border-[#E2E8F0] bg-white shadow-drawer ${
              fullscreen ? 'max-w-none' : widthClass
            }`}
          >
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-[#F8FAFC] px-6 py-3.5">
              <div className="min-w-0">
                <h2 className="truncate text-[16px] font-semibold tracking-tight text-slate-900">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">{subtitle}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {headerExtra}
                {allowFullscreen && (
                  <button
                    type="button"
                    onClick={() => setFullscreen((v) => !v)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-slate-900"
                    title={fullscreen ? '还原' : '全屏'}
                  >
                    {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-slate-900"
                  title="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto bg-white px-6 py-5">{children}</div>

            {footer && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-3">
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
