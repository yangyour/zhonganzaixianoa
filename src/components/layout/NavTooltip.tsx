import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';

interface NavTooltipProps {
  label: string;
  subtitle?: string;
  badge?: number | string;
  disabled?: boolean;
  side?: 'right' | 'bottom';
  children: React.ReactNode;
}

export const NavTooltip: React.FC<NavTooltipProps> = ({
  label,
  subtitle,
  badge,
  disabled = false,
  side = 'right',
  children,
}) => {
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (side === 'right') {
      setPos({
        top: rect.top + rect.height / 2,
        left: rect.right + 10,
      });
    } else {
      setPos({
        top: rect.bottom + 8,
        left: rect.left + rect.width / 2,
      });
    }
  }, [side]);

  const handleOpen = () => {
    if (disabled) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) return;
    updatePosition();
    setOpen(true);
  };

  const handleClose = () => {
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  return (
    <div
      ref={triggerRef}
      onMouseEnter={handleOpen}
      onMouseLeave={handleClose}
      onFocus={handleOpen}
      onBlur={handleClose}
      className="inline-flex w-full justify-center"
    >
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && !disabled && (
              <motion.div
                initial={
                  side === 'right'
                    ? { opacity: 0, x: -4, scale: 0.96 }
                    : { opacity: 0, y: -4, scale: 0.96 }
                }
                animate={
                  side === 'right'
                    ? { opacity: 1, x: 0, scale: 1 }
                    : { opacity: 1, y: 0, scale: 1 }
                }
                exit={
                  side === 'right'
                    ? { opacity: 0, x: -3, scale: 0.96 }
                    : { opacity: 0, y: -3, scale: 0.96 }
                }
                transition={{ duration: 0.12, ease: 'easeOut' }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  left: pos.left,
                  transform: side === 'right' ? 'translateY(-50%)' : 'translateX(-50%)',
                }}
                className="pointer-events-none z-[120] flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#0F172A] px-2.5 py-1.5 text-white shadow-[0_10px_28px_rgba(15,23,42,0.32)] ring-1 ring-white/10"
              >
                {side === 'right' && (
                  <span
                    className="absolute -left-1 top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 bg-[#0F172A]"
                    aria-hidden="true"
                  />
                )}
                <div className="flex flex-col">
                  <span className="text-xs font-medium leading-tight text-white">{label}</span>
                  {subtitle && (
                    <span className="mt-0.5 text-[10px] leading-tight text-slate-400">{subtitle}</span>
                  )}
                </div>
                {badge !== undefined && badge !== 0 && badge !== '' && (
                  <span className="inline-flex h-4 min-w-[18px] items-center justify-center rounded-full bg-[#2356D8] px-1.5 text-[10px] font-semibold leading-none text-white tabular-nums">
                    {badge}
                  </span>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
