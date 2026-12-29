import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { registerOverlay } from '@/utils/overlayStack';
import { Bot, X } from 'lucide-react';
import { AiAssistantWorkspace } from '@/components/ai/AiAssistantWorkspace';
import { useOAStore } from '@/store/OAStoreContext';

export const AiAssistantDrawer: React.FC = () => {
  const { aiDrawerOpen, setAiDrawerOpen, aiPlatformConfig } = useOAStore();

  const hostRef = React.useRef<HTMLDivElement>(null);
  const overlayId = React.useId();

  useEffect(() => {
    if (!aiDrawerOpen || !hostRef.current) return;
    return registerOverlay(overlayId, hostRef.current, () => setAiDrawerOpen(false));
  }, [aiDrawerOpen, overlayId, setAiDrawerOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        setAiDrawerOpen(!aiDrawerOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aiDrawerOpen, setAiDrawerOpen]);

  return createPortal(
    <MotionConfig reducedMotion="user">
    <AnimatePresence>
      {aiDrawerOpen && (
        <div ref={hostRef} className="fixed inset-0 z-[70] flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setAiDrawerOpen(false)}
            className="fixed inset-0 bg-slate-900/25 backdrop-blur-[1px]"
          />

          <motion.aside
            role="dialog"
            aria-label={aiPlatformConfig.assistantBrandName || 'AI 数字助理'}
            aria-modal="true"
            tabIndex={-1}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 38 }}
            className="relative z-10 flex h-[100dvh] outline-none w-full max-w-full flex-col border-l border-[#DCE3EE] bg-white pt-[env(safe-area-inset-top)] shadow-[-16px_0_44px_rgba(15,23,42,0.14)] sm:max-w-[548px]"
          >
            <div className="h-[2px] w-full shrink-0 bg-gradient-to-r from-[#2356D8] via-[#4338CA] to-[#0E7490]" />
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#E2E8F0] bg-[#F3F6FA]/95 px-3.5 backdrop-blur-sm sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8]">
                  <Bot className="h-4 w-4" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#10B981] ring-2 ring-[#F3F6FA]" />
                </span>
                <span className="truncate text-[13.5px] font-bold text-slate-900">
                  {aiPlatformConfig.assistantBrandName}
                </span>
                <span className="hidden shrink-0 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] sm:inline">
                  个人 + 部门
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <kbd className="hidden rounded-md border border-[#DCE3EE] bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:inline">
                  {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘J' : 'Ctrl + J'}
                </kbd>
                <button
                  type="button"
                  onClick={() => setAiDrawerOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white hover:text-slate-700 active:scale-95 sm:h-7 sm:w-7"
                  aria-label="关闭 AI 助理"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              <AiAssistantWorkspace
                mode="drawer"
                onCloseDrawer={() => setAiDrawerOpen(false)}
              />
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
    </MotionConfig>,
    document.body
  );
};
