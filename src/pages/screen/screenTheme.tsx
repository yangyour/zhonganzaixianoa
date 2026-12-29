import { sanitizeCsvCell } from '@/utils/exportCsv';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Expand } from 'lucide-react';
import type {
  CommandScreenBrandItem,
  CommandScreenContractBrief,
  CommandScreenDeliveryItem,
  CommandScreenFunnelStage,
  CommandScreenKaClient,
  CommandScreenOwnerRank,
  CommandScreenRegionItem,
  CommandScreenRiskItem,
  CommandScreenTicketItem,
} from '@/services/api/commandScreen.api';

/**
 * 大屏统一原位下钻目标联合类型
 */
export type DrilldownPayload =
  | { type: 'month'; month: number; signedWan: number; collectedWan: number; targetWan: number; contracts: CommandScreenContractBrief[] }
  | { type: 'region'; item: CommandScreenRegionItem; contracts: CommandScreenContractBrief[] }
  | { type: 'brand'; item: CommandScreenBrandItem; contracts: CommandScreenContractBrief[] }
  | { type: 'risk'; item: CommandScreenRiskItem }
  | { type: 'funnel'; stage: CommandScreenFunnelStage }
  | { type: 'owner'; item: CommandScreenOwnerRank }
  | { type: 'ka'; item: CommandScreenKaClient }
  | { type: 'deliveryStage'; stage: string; items: CommandScreenDeliveryItem[] }
  | { type: 'ticket'; item: CommandScreenTicketItem };

export type FocusWidgetId =
  | 'overview-gauge'
  | 'overview-quarter'
  | 'overview-trend'
  | 'overview-ranking'
  | 'overview-risks'
  | 'overview-stream'
  | 'sales-funnel'
  | 'sales-owners'
  | 'sales-brands'
  | 'sales-ka'
  | 'delivery-pmp'
  | 'delivery-nps'
  | 'delivery-tickets';

export const SCREEN_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface ScreenTokens {
  darkMode: boolean;
  chartTheme: 'dark-command' | 'commercial-oa-2026';
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  gridLine: string;
  panelClass: string;
  ribbonClass: string;
  hairlineRowClass: string;
  innerRowClass: string;
  innerRowHoverClass: string;
  dividerClass: string;
  divideYClass: string;
  subTextClass: string;
  mutedTextClass: string;
  badgeNeutralClass: string;
  segShellClass: string;
  accentCobalt: string;
  accentSky: string;
  accentEmerald: string;
  accentAmber: string;
  accentCrimson: string;
  accentIndigo: string;
}

export function getScreenTokens(darkMode: boolean): ScreenTokens {
  return {
    darkMode,
    chartTheme: darkMode ? 'dark-command' : 'commercial-oa-2026',
    inkPrimary: darkMode ? '#F8FAFC' : '#0F172A',
    inkSecondary: darkMode ? '#CBD5E1' : '#334155',
    inkMuted: darkMode ? '#7C93B8' : '#64748B',
    gridLine: darkMode ? 'rgba(148,163,184,0.10)' : 'rgba(15,23,42,0.07)',
    panelClass: darkMode
      ? 'cockpit-glass-dark cockpit-spotlight backdrop-blur-xl'
      : 'cockpit-glass-light cockpit-spotlight cockpit-spotlight-light backdrop-blur-md',
    ribbonClass: darkMode
      ? 'cockpit-glass-dark cockpit-spotlight backdrop-blur-xl'
      : 'cockpit-glass-light cockpit-spotlight cockpit-spotlight-light backdrop-blur-md',
    hairlineRowClass: darkMode
      ? 'transition-all duration-150 hover:bg-white/[0.048] active:scale-[0.994]'
      : 'transition-all duration-150 hover:bg-[#EEF3FF]/70 active:scale-[0.994]',
    innerRowClass: darkMode
      ? 'border-white/[0.07] bg-white/[0.03]'
      : 'border-[#E6ECF5] bg-[#F7F9FC]/90',
    innerRowHoverClass: darkMode
      ? 'hover:border-sky-400/35 hover:bg-white/[0.055]'
      : 'hover:border-[#C7D8FE] hover:bg-[#EEF3FF]/75',
    dividerClass: darkMode ? 'border-white/[0.08]' : 'border-[#E6ECF5]',
    divideYClass: darkMode ? 'divide-y divide-white/[0.065]' : 'divide-y divide-[#EDF2F7]',
    subTextClass: darkMode ? 'text-slate-200' : 'text-slate-700',
    mutedTextClass: darkMode ? 'text-[#7C93B8]' : 'text-slate-500',
    badgeNeutralClass: darkMode
      ? 'bg-white/[0.06] text-slate-300 ring-1 ring-inset ring-white/[0.08]'
      : 'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-[#DCE3EE]',
    segShellClass: darkMode ? 'cockpit-recessed-dark' : 'cockpit-recessed-light',
    accentCobalt: '#2356D8',
    accentSky: darkMode ? '#38BDF8' : '#0284C7',
    accentEmerald: darkMode ? '#10B981' : '#0F8A5F',
    accentAmber: darkMode ? '#F59E0B' : '#B45309',
    accentCrimson: darkMode ? '#F43F5E' : '#DC2626',
    accentIndigo: darkMode ? '#818CF8' : '#4338CA',
  };
}

export function tonePillClass(
  tone: 'rose' | 'amber' | 'sky' | 'emerald' | 'indigo',
  darkMode: boolean
): string {
  if (darkMode) {
    switch (tone) {
      case 'rose':
        return 'bg-rose-500/15 text-rose-300 ring-1 ring-inset ring-rose-400/25';
      case 'amber':
        return 'bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-400/25';
      case 'emerald':
        return 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/25';
      case 'indigo':
        return 'bg-indigo-500/15 text-indigo-300 ring-1 ring-inset ring-indigo-400/25';
      default:
        return 'bg-sky-500/15 text-sky-300 ring-1 ring-inset ring-sky-400/25';
    }
  }
  switch (tone) {
    case 'rose':
      return 'bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200/80';
    case 'amber':
      return 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80';
    case 'emerald':
      return 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80';
    case 'indigo':
      return 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/80';
    default:
      return 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/90';
  }
}

export function toneTextClass(
  tone: 'rose' | 'amber' | 'sky' | 'emerald' | 'indigo',
  darkMode: boolean
): string {
  if (darkMode) {
    switch (tone) {
      case 'rose':
        return 'text-rose-400';
      case 'amber':
        return 'text-amber-300';
      case 'emerald':
        return 'text-emerald-400';
      case 'indigo':
        return 'text-indigo-300';
      default:
        return 'text-sky-300';
    }
  }
  switch (tone) {
    case 'rose':
      return 'text-[#DC2626]';
    case 'amber':
      return 'text-[#B45309]';
    case 'emerald':
      return 'text-[#0F8A5F]';
    case 'indigo':
      return 'text-[#3730A3]';
    default:
      return 'text-[#1D46B8]';
  }
}

/** 极简语义发光状态圆点（呼吸微光，零视觉噪音） */
export const GlowDot: React.FC<{
  tone: 'rose' | 'amber' | 'sky' | 'emerald' | 'indigo';
  pulse?: boolean;
  size?: 'sm' | 'md';
}> = ({ tone, pulse = false, size = 'sm' }) => {
  const colorMap = {
    rose: 'bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.85)]',
    amber: 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.85)]',
    emerald: 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.85)]',
    indigo: 'bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.85)]',
    sky: 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]',
  };
  const dim = size === 'md' ? 'h-2 w-2' : 'h-1.5 w-1.5';
  return (
    <span className={`relative inline-flex shrink-0 ${dim}`}>
      {pulse && (
        <span
          className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-65 ${colorMap[tone].split(' ')[0]}`}
        />
      )}
      <span className={`relative inline-flex rounded-full ${dim} ${colorMap[tone]}`} />
    </span>
  );
};

/** 精致垂直发丝分割线（用于通栏指标带内部） */
export const VerticalHairline: React.FC<{ darkMode: boolean; className?: string }> = ({
  darkMode,
  className = '',
}) => (
  <span
    aria-hidden="true"
    className={`hidden w-px self-stretch lg:block ${className}`}
    style={{
      background: darkMode
        ? 'linear-gradient(180deg, transparent 0%, rgba(148,163,184,0.18) 25%, rgba(148,163,184,0.18) 75%, transparent 100%)'
        : 'linear-gradient(180deg, transparent 0%, rgba(15,23,42,0.10) 25%, rgba(15,23,42,0.10) 75%, transparent 100%)',
    }}
  />
);

/**
 * 指针跟随镜面高光 Hook（零 React 重渲染，纯 CSS 变量 60fps 更新）
 */
export function useSpotlightProps() {
  return useCallback((e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${Math.round(e.clientX - rect.left)}px`);
    e.currentTarget.style.setProperty('--my', `${Math.round(e.clientY - rect.top)}px`);
  }, []);
}

/**
 * 即时磨砂微提示气泡（替代生硬原生 title 气泡，支持快捷键键帽展示）
 */
export const ScreenTooltip: React.FC<{
  label: string;
  shortcut?: string;
  darkMode: boolean;
  side?: 'bottom' | 'top';
  align?: 'center' | 'end' | 'start';
  children: React.ReactNode;
}> = ({ label, shortcut, darkMode, side = 'bottom', align = 'center', children }) => {
  const [visible, setVisible] = useState(false);
  const posY = side === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2';
  const posX =
    align === 'end'
      ? 'right-0'
      : align === 'start'
      ? 'left-0'
      : 'left-1/2 -translate-x-1/2';

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
      onClick={() => setVisible(false)}
    >
      {children}
      <AnimatePresence>
        {visible && (
          <motion.span
            role="tooltip"
            initial={{ opacity: 0, y: side === 'bottom' ? -4 : 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: side === 'bottom' ? -2 : 2, scale: 0.97 }}
            transition={{ duration: 0.13, ease: SCREEN_EASE }}
            className={`pointer-events-none absolute z-50 flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1 text-[10.5px] font-medium shadow-[0_12px_28px_rgba(0,0,0,0.45)] backdrop-blur-xl ${posY} ${posX} ${
              darkMode
                ? 'border-white/[0.14] bg-[#071226]/95 text-slate-100'
                : 'border-[#CBD5E1] bg-white/95 text-slate-800 shadow-[0_8px_20px_rgba(15,23,42,0.12)]'
            }`}
          >
            <span>{label}</span>
            {shortcut && (
              <kbd
                className={`rounded border px-1 py-px font-mono text-[9.5px] font-semibold leading-none ${
                  darkMode
                    ? 'border-white/[0.16] bg-white/[0.08] text-sky-300'
                    : 'border-[#CBD5E1] bg-[#F1F5F9] text-slate-600'
                }`}
              >
                {shortcut}
              </kbd>
            )}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
};

export type ScreenButtonVariant = 'primary' | 'ai' | 'glass' | 'ghost' | 'success';
export type ScreenButtonSize = 'xs' | 'sm' | 'md';

/**
 * 旗舰级触感交互按钮（高光斜边 + 扫光动效 + 物理回弹 + 无障碍焦点环）
 */
export const ScreenButton: React.FC<{
  variant?: ScreenButtonVariant;
  size?: ScreenButtonSize;
  darkMode: boolean;
  active?: boolean;
  iconOnly?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  title?: string;
  ariaLabel?: string;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
}> = ({
  variant = 'glass',
  size = 'sm',
  darkMode,
  active = false,
  iconOnly = false,
  disabled = false,
  type = 'button',
  title,
  ariaLabel,
  className = '',
  onClick,
  children,
}) => {
  const sizeClass = iconOnly
    ? size === 'xs'
      ? 'h-6 w-6 rounded-lg'
      : size === 'md'
      ? 'h-8 w-8 rounded-xl'
      : 'h-7 w-7 rounded-lg'
    : size === 'xs'
    ? 'h-6 gap-1 rounded-lg px-2 text-[11px]'
    : size === 'md'
    ? 'h-8 gap-1.5 rounded-xl px-3.5 text-[12px]'
    : 'h-7 gap-1.5 rounded-lg px-2.5 text-[11.5px]';

  const variantClass =
    variant === 'primary'
      ? 'cockpit-btn-primary cockpit-btn-sheen font-semibold text-white'
      : variant === 'ai'
      ? darkMode
        ? 'cockpit-btn-ai-dark cockpit-btn-sheen font-semibold text-sky-100 hover:text-white'
        : 'cockpit-btn-ai-light cockpit-btn-sheen font-semibold text-[#1D46B8]'
      : variant === 'success'
      ? darkMode
        ? 'border border-emerald-400/45 bg-emerald-500/15 font-semibold text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.22),inset_0_1px_0_rgba(167,243,208,0.18)]'
        : 'border border-emerald-300 bg-emerald-50 font-semibold text-[#0F8A5F] shadow-[0_2px_8px_rgba(15,138,95,0.12)]'
      : variant === 'ghost'
      ? active
        ? 'cockpit-btn-primary font-semibold text-white'
        : darkMode
        ? 'font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white'
        : 'font-medium text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-[0_1px_3px_rgba(15,23,42,0.06)]'
      : active
      ? 'cockpit-btn-primary font-semibold text-white'
      : darkMode
      ? 'cockpit-btn-glass-dark font-medium text-slate-200 hover:text-white'
      : 'cockpit-btn-glass-light font-medium text-slate-700 hover:text-[#1D46B8]';

  return (
    <motion.button
      type={type}
      title={title}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 520, damping: 32 }}
      className={`group/btn inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 disabled:cursor-not-allowed disabled:opacity-45 ${sizeClass} ${variantClass} ${className}`}
    >
      {children}
    </motion.button>
  );
};

/**
 * 弹簧物理滑块分段切换器（凹槽导轨 + 悬停游标 + 斜边镜面激活胶囊）
 */
export function SegmentedPill<T extends string>({
  id,
  value,
  options,
  onChange,
  tokens,
}: {
  id: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
  tokens: ScreenTokens;
}) {
  const [hovered, setHovered] = useState<T | null>(null);
  return (
    <div
      onMouseLeave={() => setHovered(null)}
      className={`inline-flex items-center gap-0.5 rounded-[9px] p-[2.5px] text-[10.5px] font-semibold ${tokens.segShellClass}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const isHover = hovered === opt.value && !active;
        return (
          <motion.button
            key={opt.value}
            type="button"
            whileTap={{ scale: 0.96 }}
            onMouseEnter={() => setHovered(opt.value)}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`relative min-h-[26px] rounded-[6.5px] px-2 py-[3px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 sm:min-h-0 ${
              active
                ? 'text-white'
                : tokens.darkMode
                ? 'text-slate-400 hover:text-slate-100'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            {isHover && (
              <motion.span
                layoutId={`seg-hover-${id}`}
                transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                className={`pointer-events-none absolute inset-0 rounded-[6.5px] ${
                  tokens.darkMode ? 'bg-white/[0.065]' : 'bg-white/75'
                }`}
              />
            )}
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="pointer-events-none absolute inset-0 rounded-[6.5px] bg-gradient-to-b from-[#2F68F2] to-[#2050CB] shadow-[0_2px_10px_rgba(35,86,216,0.48),inset_0_1px_0_rgba(255,255,255,0.28)]"
              />
            )}
            <span className="relative z-10 whitespace-nowrap">{opt.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

/**
 * 精密 2.5px 柔光微进度条（带流光扫影与可选警戒/序时游标）
 */
export const PrecisionBar: React.FC<{
  pct: number;
  gradientClass?: string;
  markerPct?: number;
  markerTitle?: string;
  sheen?: boolean;
  heightClass?: string;
}> = ({
  pct,
  gradientClass = 'from-[#2356D8] to-[#38BDF8]',
  markerPct,
  markerTitle,
  sheen = true,
  heightClass = 'h-[3px]',
}) => {
  const safePct = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
  return (
    <div className={`relative w-full overflow-visible rounded-full bg-slate-500/20 ${heightClass}`}>
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${safePct}%` }}
        transition={{ duration: 0.72, ease: SCREEN_EASE }}
        className={`h-full rounded-full bg-gradient-to-r ${gradientClass} ${
          sheen && safePct > 4 ? 'cockpit-sheen-bar' : ''
        }`}
      />
      {markerPct !== undefined && markerPct > 0 && markerPct < 100 && (
        <span
          title={markerTitle}
          className="absolute -top-[3px] h-[9px] w-[2px] rounded-full bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.9)]"
          style={{ left: `${markerPct}%` }}
        />
      )}
    </div>
  );
};

// 大屏浮层独立于 OA 布局，打开时保持键盘焦点在当前视图中，退出后回到触发项。
export function useScreenDialog<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const trigger = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.focus({ preventScroll: true });
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>('button:enabled, a[href], [tabindex="0"]'))
        .filter((el) => el.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      if (document.activeElement === panel || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    panel.addEventListener('keydown', keepFocus);
    return () => {
      panel.removeEventListener('keydown', keepFocus);
      document.body.style.overflow = previousOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open]);
  return ref;
}

export function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]) {
  const csv = '\uFEFF' + [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((row) => row.map((cell) => typeof cell === 'number' ? String(cell) : sanitizeCsvCell(cell)).join(',')),
  ].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 精密腕表级慢速旋转轨道装饰 SVG（无廉价霓虹，60fps 纯 GPU 旋转）
 */
export const OrbitalHaloSvg: React.FC<{
  darkMode: boolean;
  accent?: 'sky' | 'emerald';
  className?: string;
}> = ({ darkMode, accent = 'sky', className = '' }) => {
  const strokeMain =
    accent === 'emerald'
      ? darkMode
        ? 'rgba(52, 211, 153, 0.42)'
        : 'rgba(15, 138, 95, 0.28)'
      : darkMode
      ? 'rgba(56, 189, 248, 0.42)'
      : 'rgba(35, 86, 216, 0.26)';
  const strokeDim = darkMode ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)';
  return (
    <svg
      viewBox="0 0 160 160"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    >
      <circle
        cx="80"
        cy="80"
        r="74"
        stroke={strokeDim}
        strokeWidth="0.9"
        strokeDasharray="2 5"
        className="cockpit-orbit-ccw"
      />
      <path
        d="M 80 6 A 74 74 0 0 1 154 80"
        stroke={strokeMain}
        strokeWidth="1.4"
        strokeLinecap="round"
        className="cockpit-orbit-cw"
      />
      <path
        d="M 80 154 A 74 74 0 0 1 16 117"
        stroke={strokeMain}
        strokeOpacity="0.5"
        strokeWidth="1.1"
        strokeLinecap="round"
        className="cockpit-orbit-cw"
      />
    </svg>
  );
};

export function formatWan(val: number, decimals = 1): string {
  const safe = Number.isFinite(val) ? val : 0;
  if (Math.abs(safe) >= 1000) {
    return Math.round(safe).toLocaleString('zh-CN');
  }
  return safe.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

const AMOUNT_SPLIT_RE = /(¥?\d[\d,.]*\s*(?:万元|万|元|%))/g;
const AMOUNT_EXACT_RE = /^¥?\d[\d,.]*\s*(?:万元|万|元|%)$/;

export function highlightNumericText(text: string, darkMode: boolean): React.ReactNode {
  const parts = text.split(AMOUNT_SPLIT_RE);
  return parts.map((part, i) =>
    AMOUNT_EXACT_RE.test(part) ? (
      <span
        key={i}
        className={`whitespace-nowrap font-semibold tabular-nums ${
          darkMode ? 'text-sky-300' : 'text-[#1D46B8]'
        }`}
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

/**
 * 620ms 指数阻尼滚动数字（首次入场从 0 丝滑攀升，后续切换平滑过渡）
 */
export const AnimatedNumber: React.FC<{
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}> = ({ value, decimals = 1, prefix = '', suffix = '', className = '' }) => {
  const target = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState(0);
  const prevRef = useRef(0);

  useEffect(() => {
    const startVal = prevRef.current;
    const diff = target - startVal;
    if (Math.abs(diff) < 0.001) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }
    let frameId = 0;
    const startTs = performance.now();
    const duration = startVal === 0 ? 640 : 380;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setDisplay(startVal + diff * eased);
      if (t < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        setDisplay(target);
        prevRef.current = target;
      }
    };
    frameId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frameId);
      prevRef.current = target;
    };
  }, [target]);

  const formatted =
    decimals === 0
      ? Math.round(display).toLocaleString('zh-CN')
      : Math.abs(target) >= 1000 && decimals === 1
      ? Math.round(display).toLocaleString('zh-CN')
      : display.toLocaleString('zh-CN', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

/**
 * 9.9 分旗舰级磨砂玻璃面板：指针镜面聚光 + 级联入场动效 + 顶边精雕微光
 */
export const ScreenCard: React.FC<{
  tokens: ScreenTokens;
  title: React.ReactNode;
  icon?: React.ReactNode;
  accent?: 'cobalt' | 'emerald' | 'rose' | 'indigo' | 'none';
  delay?: number;
  headerRight?: React.ReactNode;
  focusId?: FocusWidgetId;
  onFocus?: (id: FocusWidgetId) => void;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}> = ({
  tokens,
  title,
  icon,
  accent = 'cobalt',
  delay = 0,
  headerRight,
  focusId,
  onFocus,
  className = '',
  bodyClassName = '',
  children,
}) => {
  const onMouseMove = useSpotlightProps();
  const rimGrad =
    accent === 'emerald'
      ? 'via-emerald-400/50'
      : accent === 'rose'
      ? 'via-rose-400/50'
      : accent === 'indigo'
      ? 'via-indigo-400/50'
      : accent === 'none'
      ? ''
      : 'via-sky-400/45';

  return (
    <motion.section
      initial={{ opacity: 0, y: 12, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.38, delay, ease: SCREEN_EASE }}
      onMouseMove={onMouseMove}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border px-3 py-2.5 transition-colors duration-200 sm:px-3.5 xl:px-4 xl:py-3.5 ${tokens.panelClass} ${className}`}
    >
      {tokens.darkMode && rimGrad && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent ${rimGrad} to-transparent`}
        />
      )}
      <div className="relative z-20 mb-2 flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 sm:flex-nowrap xl:mb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {icon}
          <span
            className={`truncate text-[13px] font-semibold tracking-[-0.01em] ${
              tokens.darkMode ? 'text-slate-100' : 'text-slate-900'
            }`}
          >
            {title}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {headerRight}
          {focusId && onFocus && (
            <ScreenTooltip label="放大聚焦" darkMode={tokens.darkMode} align="end">
              <motion.button
                type="button"
                aria-label={typeof title === 'string' ? `放大聚焦 · ${title}` : '放大聚焦'}
                aria-haspopup="dialog"
                whileTap={{ scale: 0.92 }}
                onClick={() => onFocus(focusId)}
                className={`group/exp inline-flex h-7 w-7 items-center justify-center rounded-lg transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 sm:h-6 sm:w-6 ${
                  tokens.darkMode
                    ? 'border border-white/[0.08] bg-white/[0.04] text-slate-300 opacity-90 sm:opacity-75 group-hover:opacity-100 hover:border-sky-400/50 hover:bg-sky-400/15 hover:text-sky-200 hover:shadow-[0_0_14px_rgba(56,189,248,0.28)]'
                    : 'border border-[#DCE3EE]/90 bg-[#F8FAFC] text-slate-500 hover:border-[#2356D8] hover:bg-[#EEF3FF] hover:text-[#2356D8] hover:shadow-[0_2px_8px_rgba(35,86,216,0.16)]'
                }`}
              >
                <Expand className="h-3 w-3 transition-transform duration-150 group-hover/exp:scale-110" />
              </motion.button>
            </ScreenTooltip>
          )}
        </div>
      </div>
      <div className={`relative z-10 flex min-h-0 flex-1 flex-col ${bodyClassName}`}>{children}</div>
    </motion.section>
  );
};
