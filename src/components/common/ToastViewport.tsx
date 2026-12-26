import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, AlertTriangle, Check, Info, X } from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';

export const ToastViewport: React.FC = () => {
  const { toasts, dismissToast } = useOAStore();

  return createPortal(
    <div className="pointer-events-none fixed bottom-3 left-1/2 z-[80] flex -translate-x-1/2 flex-col-reverse items-center gap-2">
      <AnimatePresence mode="popLayout">
        {toasts.map((t) => {
          const badge =
            t.type === 'success'
              ? { bg: 'bg-[#0F8A5F]', Icon: Check }
              : t.type === 'warning'
              ? { bg: 'bg-[#D97706]', Icon: AlertTriangle }
              : t.type === 'error'
              ? { bg: 'bg-[#DC2626]', Icon: AlertCircle }
              : { bg: 'bg-[#2356D8]', Icon: Info };
          const IconComp = badge.Icon;

          return (
            <motion.div
              layout
              key={t.id}
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 480, damping: 34 }}
              className="group pointer-events-auto flex items-center gap-2.5 rounded-full border border-[#DCE3EE] bg-white px-4 py-2 text-[13px] font-medium text-slate-800 shadow-[0_8px_24px_rgba(15,23,42,0.10)]"
            >
              <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${badge.bg}`}>
                <IconComp className="h-2.5 w-2.5 text-white stroke-[2.5]" />
              </span>
              <span>{t.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="ml-0.5 rounded-full p-0.5 text-slate-400 opacity-0 transition hover:bg-[#F3F6FA] hover:text-slate-700 group-hover:opacity-100"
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
