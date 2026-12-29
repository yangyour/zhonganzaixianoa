import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import {
  DuoStatusDoneIcon,
  DuoStatusErrIcon,
  DuoStatusRunIcon,
  DuoStatusWaitIcon,
} from '@/components/common/ArtisanIcons';
import { useOAStore } from '@/store/OAStoreContext';

export const ToastViewport: React.FC = () => {
  const { toasts, dismissToast } = useOAStore();

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      style={{ top: 'calc(54px + env(safe-area-inset-top, 0px))' }}
      className="pointer-events-none fixed left-1/2 z-[72] flex w-[calc(100vw-24px)] max-w-[380px] -translate-x-1/2 flex-col items-center gap-2 sm:w-auto sm:max-w-[480px]"
    >
      <AnimatePresence mode="popLayout">
        {toasts.map((t) => {
          const style =
            t.type === 'success'
              ? {
                  card: 'border-[#96E0C3] bg-gradient-to-r from-[#F0FDF9] via-white to-white text-slate-800 shadow-[0_10px_28px_-6px_rgba(15,138,95,0.20),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,138,95,0.10)]',
                  bar: 'bg-[#0F8A5F]/45',
                  icon: <DuoStatusDoneIcon className="h-4 w-4 shrink-0" />,
                }
              : t.type === 'warning'
              ? {
                  card: 'border-[#FBC882] bg-gradient-to-r from-[#FFFBEB] via-white to-white text-slate-800 shadow-[0_10px_28px_-6px_rgba(217,119,6,0.20),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(217,119,6,0.10)]',
                  bar: 'bg-[#D97706]/45',
                  icon: <DuoStatusWaitIcon className="h-4 w-4 shrink-0" />,
                }
              : t.type === 'error'
              ? {
                  card: 'border-[#F9B5C4] bg-gradient-to-r from-[#FFF5F7] via-white to-white text-slate-800 shadow-[0_10px_28px_-6px_rgba(190,18,60,0.20),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(190,18,60,0.10)]',
                  bar: 'bg-[#DC2626]/45',
                  icon: <DuoStatusErrIcon className="h-4 w-4 shrink-0" />,
                }
              : {
                  card: 'border-[#B6CEFE] bg-gradient-to-r from-[#F0F7FF] via-white to-white text-slate-800 shadow-[0_10px_28px_-6px_rgba(37,99,235,0.18),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.10)]',
                  bar: 'bg-[#2356D8]/45',
                  icon: <DuoStatusRunIcon className="h-4 w-4 shrink-0" />,
                };

          return (
            <motion.div
              layout
              key={t.id}
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 480, damping: 34 }}
              className={`group pointer-events-auto relative flex max-w-full items-center gap-2 overflow-hidden rounded-[11px] border px-3 py-2 text-[12.5px] font-medium backdrop-blur-md sm:gap-2.5 sm:px-3.5 sm:text-[13px] ${style.card}`}
            >
              <span
                aria-hidden="true"
                className={`oa-toast-timer pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] ${style.bar}`}
              />
              {style.icon}
              <span className="min-w-0 break-words leading-snug [text-wrap:balance]">{t.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-slate-400 opacity-80 transition hover:bg-slate-900/5 hover:text-slate-700 sm:h-5 sm:w-5 sm:opacity-0 sm:group-hover:opacity-100"
                aria-label="关闭"
              >
                <X className="h-3 w-3" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>,
    document.body
  );
};
