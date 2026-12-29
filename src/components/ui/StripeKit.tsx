import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Search, X } from 'lucide-react';
import { Sparkline } from '@/components/ui/DataVizKit';
import {
  DuoRowBellIcon,
  DuoRowCardIcon,
  DuoRowCheckIcon,
  DuoRowChevronIcon,
  DuoRowRocketIcon,
  DuoRowUndoIcon,
} from '@/components/common/ArtisanIcons';

export type StripeTone =
  | 'brand'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'teal'
  | 'orange'
  | 'stone'
  | 'slate';

export const STRIPE_TONE_CHIP: Record<StripeTone, string> = {
  brand:
    'border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#E1ECFF] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF]',
  emerald:
    'border border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#065F46] shadow-[inset_0_1px_0_#FFFFFF]',
  amber:
    'border border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#9A3412] shadow-[inset_0_1px_0_#FFFFFF]',
  rose:
    'border border-[#F9B5C4] bg-gradient-to-br from-[#FFF5F7] to-[#FFE4E6] text-[#BE123C] shadow-[inset_0_1px_0_#FFFFFF]',
  violet:
    'border border-[#D5B5FE] bg-gradient-to-br from-[#FAF5FF] to-[#EDE9FE] text-[#5B21B6] shadow-[inset_0_1px_0_#FFFFFF]',
  teal:
    'border border-[#96DFF2] bg-gradient-to-br from-[#ECFEFF] to-[#CFFAFE] text-[#0E5A78] shadow-[inset_0_1px_0_#FFFFFF]',
  orange:
    'border border-[#FDBA8C] bg-gradient-to-br from-[#FFF7ED] to-[#FFEDD5] text-[#C2410C] shadow-[inset_0_1px_0_#FFFFFF]',
  stone:
    'border border-[#CBD5E1] bg-gradient-to-b from-white to-[#EEF2F7] text-slate-600 shadow-[inset_0_1px_0_#FFFFFF]',
  slate:
    'border border-[#CBD5E1] bg-gradient-to-b from-white to-[#EEF2F7] text-slate-600 shadow-[inset_0_1px_0_#FFFFFF]',
};

export const STRIPE_TONE_BAR: Record<StripeTone, string> = {
  brand: 'bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
  emerald: 'bg-gradient-to-r from-[#10B981] to-[#0D9488]',
  amber: 'bg-gradient-to-r from-[#F59E0B] to-[#EA580C]',
  rose: 'bg-gradient-to-r from-[#F43F5E] to-[#BE123C]',
  violet: 'bg-gradient-to-r from-[#6366F1] to-[#7C3AED]',
  teal: 'bg-gradient-to-r from-[#06B6D4] to-[#0284C7]',
  orange: 'bg-gradient-to-r from-[#FB923C] to-[#EA580C]',
  stone: 'bg-gradient-to-r from-slate-400 to-slate-600',
  slate: 'bg-gradient-to-r from-slate-400 to-slate-600',
};

export const STRIPE_TONE_HEX: Record<StripeTone, string> = {
  brand: '#2356D8',
  emerald: '#0F8A5F',
  amber: '#D97706',
  rose: '#DC2626',
  violet: '#4338CA',
  teal: '#0E7490',
  orange: '#EA580C',
  stone: '#64748B',
  slate: '#64748B',
};

const AVATAR_TONES = [
  'border border-[#B6CEFE] bg-gradient-to-br from-[#EFF6FF] to-[#DBEAFE] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF,0_1px_2px_rgba(37,99,235,0.10)]',
  'border border-[#96E0C3] bg-gradient-to-br from-[#ECFDF5] to-[#D1FAE5] text-[#047857] shadow-[inset_0_1px_0_#FFFFFF,0_1px_2px_rgba(15,138,95,0.10)]',
  'border border-[#D5B5FE] bg-gradient-to-br from-[#F5F3FF] to-[#EDE9FE] text-[#5B21B6] shadow-[inset_0_1px_0_#FFFFFF,0_1px_2px_rgba(109,40,217,0.10)]',
  'border border-[#FBC882] bg-gradient-to-br from-[#FFFBEB] to-[#FEF3C7] text-[#B45309] shadow-[inset_0_1px_0_#FFFFFF,0_1px_2px_rgba(217,119,6,0.10)]',
  'border border-[#96DFF2] bg-gradient-to-br from-[#ECFEFF] to-[#CFFAFE] text-[#0E7490] shadow-[inset_0_1px_0_#FFFFFF,0_1px_2px_rgba(14,116,144,0.10)]',
  'border border-[#F9B5C4] bg-gradient-to-br from-[#FFF1F2] to-[#FFE4E6] text-[#BE123C] shadow-[inset_0_1px_0_#FFFFFF,0_1px_2px_rgba(190,18,60,0.10)]',
];

export function getAvatarTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % AVATAR_TONES.length;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export const PageShell: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => <div className={`min-h-full bg-[#F7F9FC] text-slate-900 ${className}`}>{children}</div>;

export const DataTableCard: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div
    className={`oa-surface-enter-d1 mx-3 my-3 overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_-6px_rgba(15,23,42,0.055),inset_0_1px_0_#FFFFFF] transition-[border-color,box-shadow] duration-200 hover:border-[#CFD9E8] sm:mx-4 sm:my-4 lg:mx-6 ${className}`}
  >
    {children}
  </div>
);

export const STRIPE_TONE_VALUE: Record<StripeTone, string> = {
  brand: 'text-[#1D46B8]',
  emerald: 'text-[#0F8A5F]',
  amber: 'text-[#B45309]',
  rose: 'text-[#DC2626]',
  violet: 'text-[#3730A3]',
  teal: 'text-[#0E7490]',
  orange: 'text-[#C2410C]',
  stone: 'text-slate-900',
  slate: 'text-slate-900',
};

interface ParsedMetricToken {
  prefix: string;
  num: number;
  decimals: number;
  useComma: boolean;
  suffix: string;
}

const SINGLE_METRIC_RE = /^\s*([+-]?\s*¥\s*|[+-])?(\d[\d,]*(?:\.\d+)?)(%|x)?\s*$/;
const RATIO_METRIC_RE = /^\s*(\d[\d,.]*)\s*\/\s*(\d[\d,.]*)\s*$/;

function parseMetricToken(raw: string | number): ParsedMetricToken | null {
  const str = String(raw);
  const m = SINGLE_METRIC_RE.exec(str);
  if (!m) return null;
  const prefix = (m[1] || '').replace(/\s+/g, '');
  const rawNum = m[2];
  const suffix = m[3] || '';
  const num = Number(rawNum.replace(/,/g, ''));
  if (!Number.isFinite(num)) return null;
  const dotIdx = rawNum.indexOf('.');
  const decimals = dotIdx >= 0 ? rawNum.length - dotIdx - 1 : 0;
  const useComma = rawNum.includes(',');
  return { prefix, num, decimals, useComma, suffix };
}

function formatNumericPart(num: number, decimals: number, useComma: boolean): string {
  const safe = Object.is(num, -0) ? 0 : num;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: useComma,
  });
}

export const FormattedMetricValue: React.FC<{
  value: string | number;
  animate?: boolean;
}> = ({ value, animate = true }) => {
  const rawStr = String(value);
  const parsed = parseMetricToken(value);
  const [displayNum, setDisplayNum] = useState<number | null>(() => (parsed ? parsed.num : null));
  const lastMetaRef = useRef<{ prefix: string; suffix: string; num: number } | null>(
    parsed ? { prefix: parsed.prefix, suffix: parsed.suffix, num: parsed.num } : null
  );
  const currentNumRef = useRef<number | null>(parsed ? parsed.num : null);

  useEffect(() => {
    if (!parsed) {
      lastMetaRef.current = null;
      currentNumRef.current = null;
      setDisplayNum(null);
      return;
    }

    const prev = lastMetaRef.current;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (
      !animate ||
      reducedMotion ||
      !prev ||
      prev.prefix !== parsed.prefix ||
      prev.suffix !== parsed.suffix ||
      prev.num === parsed.num
    ) {
      lastMetaRef.current = { prefix: parsed.prefix, suffix: parsed.suffix, num: parsed.num };
      currentNumRef.current = parsed.num;
      setDisplayNum(parsed.num);
      return;
    }

    const from = currentNumRef.current ?? prev.num;
    const to = parsed.num;
    lastMetaRef.current = { prefix: parsed.prefix, suffix: parsed.suffix, num: to };

    let rafId = 0;
    const duration = 300;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      const next = from + (to - from) * eased;
      currentNumRef.current = next;
      setDisplayNum(next);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentNumRef.current = to;
        setDisplayNum(to);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [animate, parsed?.num, parsed?.prefix, parsed?.suffix]);

  if (parsed) {
    const shown = displayNum !== null ? displayNum : parsed.num;
    const signChar = parsed.prefix.startsWith('-') || parsed.prefix.startsWith('+') ? parsed.prefix[0] : '';
    const currencyChar = signChar ? parsed.prefix.slice(1) : parsed.prefix;
    return (
      <>
        {signChar && (
          <span className="mr-[1px] text-[0.88em] font-semibold opacity-90">{signChar}</span>
        )}
        {currencyChar && (
          <span className="mr-[2px] text-[0.62em] font-medium opacity-60">{currencyChar}</span>
        )}
        <span>{formatNumericPart(shown, parsed.decimals, parsed.useComma)}</span>
        {parsed.suffix && (
          <span className="ml-[1.5px] text-[0.6em] font-semibold opacity-65">{parsed.suffix}</span>
        )}
      </>
    );
  }

  const ratioMatch = RATIO_METRIC_RE.exec(rawStr);
  if (ratioMatch) {
    return (
      <>
        <span>{ratioMatch[1]}</span>
        <span className="mx-[3px] text-[0.72em] font-normal text-slate-300">/</span>
        <span className="text-[0.76em] font-medium text-slate-400">{ratioMatch[2]}</span>
      </>
    );
  }

  if (rawStr.startsWith('¥ ')) {
    return (
      <>
        <span className="mr-[2px] text-[0.62em] font-medium opacity-55">¥</span>
        <span>{rawStr.slice(2)}</span>
      </>
    );
  }

  return <>{rawStr}</>;
};

const METRIC_TONE_META: Record<
  StripeTone,
  {
    icon: string;
    iconActiveRing: string;
    activeBg: string;
    activeRing: string;
  }
> = {
  brand: {
    icon: 'border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.12)]',
    iconActiveRing: 'border-[#7DA8FA]',
    activeBg: 'bg-gradient-to-b from-[#F4F8FF] to-[#EAF1FF]/70',
    activeRing: 'ring-[#93B4FD]/75',
  },
  emerald: {
    icon: 'border border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,138,95,0.12)]',
    iconActiveRing: 'border-[#6EE7B7]',
    activeBg: 'bg-gradient-to-b from-emerald-50/80 to-emerald-50/35',
    activeRing: 'ring-emerald-300/80',
  },
  amber: {
    icon: 'border border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#B45309] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(217,119,6,0.12)]',
    iconActiveRing: 'border-[#F59E0B]',
    activeBg: 'bg-gradient-to-b from-amber-50/80 to-amber-50/35',
    activeRing: 'ring-amber-300/80',
  },
  rose: {
    icon: 'border border-[#F9B5C4] bg-gradient-to-br from-[#FFF5F7] to-[#FFE4E6] text-[#BE123C] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(190,18,60,0.12)]',
    iconActiveRing: 'border-[#FB7185]',
    activeBg: 'bg-gradient-to-b from-rose-50/80 to-rose-50/35',
    activeRing: 'ring-rose-300/80',
  },
  violet: {
    icon: 'border border-[#D5B5FE] bg-gradient-to-br from-[#FAF5FF] to-[#EDE9FE] text-[#5B21B6] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(109,40,217,0.12)]',
    iconActiveRing: 'border-[#A78BFA]',
    activeBg: 'bg-gradient-to-b from-indigo-50/75 to-indigo-50/30',
    activeRing: 'ring-indigo-300/75',
  },
  teal: {
    icon: 'border border-[#96DFF2] bg-gradient-to-br from-[#ECFEFF] to-[#CFFAFE] text-[#0E7490] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(14,116,144,0.12)]',
    iconActiveRing: 'border-[#38BDF8]',
    activeBg: 'bg-gradient-to-b from-cyan-50/75 to-cyan-50/30',
    activeRing: 'ring-cyan-300/75',
  },
  orange: {
    icon: 'border border-[#FDBA8C] bg-gradient-to-br from-[#FFF7ED] to-[#FFEDD5] text-[#C2410C] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(234,88,12,0.12)]',
    iconActiveRing: 'border-[#FB923C]',
    activeBg: 'bg-gradient-to-b from-orange-50/75 to-orange-50/30',
    activeRing: 'ring-orange-300/75',
  },
  stone: {
    icon: 'border border-[#CBD5E1] bg-gradient-to-b from-white to-[#EEF2F7] text-slate-600 shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.06)]',
    iconActiveRing: 'border-slate-300',
    activeBg: 'bg-slate-50/90',
    activeRing: 'ring-slate-300/80',
  },
  slate: {
    icon: 'border border-[#CBD5E1] bg-gradient-to-b from-white to-[#EEF2F7] text-slate-600 shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.06)]',
    iconActiveRing: 'border-slate-300',
    activeBg: 'bg-slate-50/90',
    activeRing: 'ring-slate-300/80',
  },
};

const MetricBandContext = createContext(false);

interface MetricBandProps {
  cols?: 2 | 3 | 4 | 5;
  children: React.ReactNode;
  className?: string;
}

const GRID_COLS_MAP: Record<NonNullable<MetricBandProps['cols']>, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1',
  4: 'grid-cols-2 lg:grid-cols-4 [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1',
  5: 'grid-cols-2 md:grid-cols-3 lg:grid-cols-5 [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1',
};

export const MetricBand: React.FC<MetricBandProps> = ({ cols = 4, children, className = '' }) => (
  <MetricBandContext.Provider value={true}>
    <div className={`oa-surface-enter px-3 py-2.5 sm:px-4 sm:py-3 lg:px-6 ${className}`}>
      <div className="overflow-hidden rounded-xl border border-[#D8E1EE] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_5px_16px_-6px_rgba(15,23,42,0.055),inset_0_1px_0_#FFFFFF]">
        <div className={`-ml-px -mt-px grid ${GRID_COLS_MAP[cols]}`}>{children}</div>
      </div>
    </div>
  </MetricBandContext.Provider>
);

const DIRECTIONAL_TREND_RE = /^[+-]|同比|环比|增长|下降|上升|降低|较上/;

export interface MetricTileProps {
  label: string;
  value: string | number;
  unit?: string;
  subLabel?: string;
  meta?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: StripeTone;
  highlight?: boolean;
  active?: boolean;
  badge?: string;
  badgeTone?: StripeTone;
  progress?: number;
  sparkline?: number[];
  trend?: string;
  trendUp?: boolean;
  onClick?: () => void;
  className?: string;
}

export const MetricTile: React.FC<MetricTileProps> = ({
  label,
  value,
  unit,
  subLabel,
  meta,
  icon,
  tone = 'brand',
  highlight = false,
  active = false,
  badge,
  badgeTone,
  progress,
  sparkline,
  trend,
  trendUp = true,
  onClick,
  className = '',
}) => {
  const inBand = useContext(MetricBandContext);
  const toneMeta = METRIC_TONE_META[tone];
  const isClickable = Boolean(onClick);
  const clampedProgress =
    progress !== undefined && Number.isFinite(progress)
      ? Math.min(100, Math.max(0, Math.round(progress)))
      : undefined;
  const valueStr = String(value);
  const isPlaceholderValue = valueStr === '—' || valueStr === '-';
  const hasSparkline = Boolean(sparkline && sparkline.length >= 2);
  const showProgressPct =
    clampedProgress !== undefined && !valueStr.includes('%') && unit !== '%';
  const showProgressInSubRow = Boolean(showProgressPct && subLabel);
  const showProgressInValueRow = Boolean(showProgressPct && !subLabel && !hasSparkline && !meta);
  const showProgressInHeader = Boolean(
    showProgressPct && !showProgressInSubRow && !showProgressInValueRow && !badge && !trend
  );
  const isDirectionalTrend = Boolean(trend && DIRECTIONAL_TREND_RE.test(trend.trim()));

  const valueColorClass = isPlaceholderValue
    ? 'text-slate-400'
    : active || highlight
    ? STRIPE_TONE_VALUE[tone]
    : 'text-slate-900';

  const handleKeyDown = isClickable
    ? (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }
    : undefined;

  return (
    <div
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      aria-pressed={isClickable && active ? true : undefined}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      className={`group relative flex min-w-0 flex-col justify-between px-3 py-2.5 transition-[background-color,box-shadow] duration-200 ease-[cubic-bezier(0.24,1,0.4,1)] sm:px-4 sm:py-3 lg:px-5 lg:py-3.5 ${
        inBand
          ? 'border-l border-t border-[#E8EEF5]'
          : 'overflow-hidden rounded-xl border border-[#D8E1EE] shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
      } ${
        active
          ? `${isClickable ? 'oa-metric-interactive ' : ''}${toneMeta.activeBg} ring-1 ring-inset ${toneMeta.activeRing}`
          : isClickable
          ? 'oa-metric-interactive cursor-pointer bg-gradient-to-b from-white via-white to-[#FCFDFE] hover:from-[#F9FBFF] hover:to-[#F4F8FF] active:from-[#F1F5FB] active:to-[#EDF3FB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2356D8]/35'
          : 'bg-gradient-to-b from-white via-white to-[#FCFDFE]'
      } ${className}`}
    >
      {/* 顶部极细高光线：选中常亮，可点击悬浮自中心丝滑舒展 */}
      {(active || isClickable) && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] origin-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            STRIPE_TONE_BAR[tone]
          } ${active ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-85 group-hover:scale-x-100'}`}
        />
      )}

      {/* 顶部行：柔和图标/语义锚点 + 指标标题 + 右侧趋势/状态微标 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {icon ? (
            <span
              className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[7px] transition-transform duration-150 ${
                toneMeta.icon
              } ${active ? toneMeta.iconActiveRing : ''} [&>svg]:h-3 [&>svg]:w-3 ${
                isClickable ? 'group-hover:scale-105' : ''
              }`}
            >
              {icon}
            </span>
          ) : (
            <span
              className={`h-2 w-2 shrink-0 rounded-[3px] transition-transform duration-150 ${
                STRIPE_TONE_BAR[tone]
              } ${active || isClickable ? 'group-hover:scale-125' : ''}`}
              aria-hidden="true"
            />
          )}
          <span
            className={`truncate text-[12px] font-medium leading-4 transition-colors ${
              active ? 'text-slate-800' : 'text-slate-500 group-hover:text-slate-700'
            }`}
          >
            {label}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {badge && (
            <span
              className={`inline-flex items-center rounded-[6px] px-1.5 py-[2.5px] text-[10.5px] font-semibold leading-none tabular-nums ${
                STRIPE_TONE_CHIP[badgeTone ?? tone]
              }`}
            >
              {badge}
            </span>
          )}
          {trend &&
            (isDirectionalTrend ? (
              <span
                className={`inline-flex items-center gap-0.5 rounded-[6px] px-1.5 py-[2.5px] text-[10.5px] font-semibold leading-none tabular-nums ${
                  trendUp
                    ? STRIPE_TONE_CHIP.emerald
                    : STRIPE_TONE_CHIP.rose
                }`}
              >
                {trendUp ? (
                  <ArrowUpRight className="h-2.5 w-2.5" />
                ) : (
                  <ArrowDownRight className="h-2.5 w-2.5" />
                )}
                {trend}
              </span>
            ) : (
              <span
                className={`inline-flex items-center rounded-[6px] px-1.5 py-[2.5px] text-[10.5px] font-semibold leading-none tabular-nums ${
                  trendUp
                    ? STRIPE_TONE_CHIP[tone]
                    : STRIPE_TONE_CHIP.rose
                }`}
              >
                {trend}
              </span>
            ))}
          {showProgressInHeader && (
            <span className="text-[11px] font-medium leading-none tabular-nums text-slate-400">
              {clampedProgress}%
            </span>
          )}
          {isClickable && (
            <ChevronRight
              className={`h-3.5 w-3.5 shrink-0 transition-all duration-150 ${
                active
                  ? `${STRIPE_TONE_VALUE[tone]} translate-x-0.5`
                  : 'text-slate-300 group-hover:translate-x-0.5 group-hover:text-[#2356D8]'
              }`}
              aria-hidden="true"
            />
          )}
        </div>
      </div>

      {/* 主数值行（金融级光学排版 + 60fps 数值缓动）+ 可选微折线 / 右侧辅助读数 */}
      <div className="mt-2 flex min-w-0 items-end justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1 sm:gap-1.5">
          <span
            className={`oa-metric-val inline-flex min-w-0 items-baseline truncate whitespace-nowrap text-[19px] font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-[22px] xl:text-[25px] ${valueColorClass}`}
          >
            <FormattedMetricValue value={value} />
          </span>
          {unit && (
            <span className="shrink-0 truncate text-[11px] font-medium leading-none text-slate-400 sm:text-[12px]">
              {unit}
            </span>
          )}
        </div>
        {hasSparkline && sparkline ? (
          <Sparkline
            data={sparkline}
            color={STRIPE_TONE_HEX[tone]}
            width={74}
            height={24}
            className="-mb-0.5 hidden sm:block"
          />
        ) : meta ? (
          <div className="mb-[1px] shrink-0 text-[10.5px] font-medium leading-none tabular-nums text-slate-400 sm:text-[11px]">
            {meta}
          </div>
        ) : showProgressInValueRow ? (
          <span className="mb-[1px] shrink-0 text-[11px] font-semibold leading-none tabular-nums text-slate-400 transition-colors group-hover:text-slate-600">
            {clampedProgress}%
          </span>
        ) : null}
      </div>

      {/* 可选单行次级说明 + 贴底进度百分比对齐 */}
      {subLabel && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] leading-4 tabular-nums">
          <span className="truncate text-slate-400">{subLabel}</span>
          {showProgressInSubRow && (
            <span className="shrink-0 text-[11px] font-semibold text-slate-400 transition-colors group-hover:text-slate-600">
              {clampedProgress}%
            </span>
          )}
        </div>
      )}

      {/* 贴底 3px 精密进度轨（整数像素零模糊，零额外撑高，保持同行基准线绝对齐平） */}
      {clampedProgress !== undefined && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#EDF2F7]/95"
          aria-hidden="true"
        >
          <div
            className={`h-full rounded-r-full transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${STRIPE_TONE_BAR[tone]}`}
            style={{ width: `${clampedProgress}%` }}
          />
        </div>
      )}
    </div>
  );
};

export const FilterToolbar: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div
    className={`border-y border-[#E2E8F0] bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.02)] first:border-t-0 sm:px-4 sm:py-2.5 lg:px-6 ${className}`}
  >
    {children}
  </div>
);

export interface TabOption {
  value: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

function navigateOptions(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)'));
  const current = buttons.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : event.key === 'ArrowRight' ? (current + 1) % buttons.length
    : event.key === 'ArrowLeft' ? (current + buttons.length - 1) % buttons.length : null;
  if (next === null) return;
  event.preventDefault();
  buttons[next].focus();
  buttons[next].click();
}

interface SegmentedTabsProps {
  options: TabOption[];
  value: string;
  onChange: (value: string) => void;
  layoutId: string;
  className?: string;
}

export const SegmentedTabs: React.FC<SegmentedTabsProps> = ({
  options,
  value,
  onChange,
  layoutId,
  className = '',
}) => (
  <div role="group" onKeyDown={navigateOptions} className={`ax-segmented no-scrollbar max-w-full flex-nowrap overflow-x-auto md:flex-wrap ${className}`}>
    {options.map((opt) => {
      const active = value === opt.value;
      return (
        <button
          key={opt.value}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(opt.value)}
          className={`relative shrink-0 whitespace-nowrap rounded-[7px] px-2.5 py-1.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/45 md:py-1 ${
            active ? 'font-semibold text-slate-900' : 'font-medium text-slate-500 hover:text-slate-800'
          }`}
        >
          {active && (
            <motion.span
              layoutId={layoutId}
              transition={{ type: 'spring', stiffness: 540, damping: 38 }}
              className="absolute inset-0 rounded-[7px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#FAFBFD] shadow-[0_1px_3px_rgba(15,23,42,0.09),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.06)]"
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5">
            {opt.icon && (
              <span className={active ? 'text-[#2356D8]' : 'text-slate-400'}>{opt.icon}</span>
            )}
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`rounded-[5px] px-1.5 py-[2px] text-[10px] leading-none tabular-nums ${
                  active
                    ? 'border border-[#BFD5FE] bg-[#EEF3FF] font-bold text-[#1D46B8]'
                    : 'bg-slate-200/75 text-slate-500'
                }`}
              >
                {opt.count}
              </span>
            )}
          </span>
        </button>
      );
    })}
  </div>
);

interface FilterPillGroupProps {
  options: TabOption[];
  value: string;
  onChange: (value: string) => void;
  layoutId: string;
  className?: string;
}

export const FilterPillGroup: React.FC<FilterPillGroupProps> = ({
  options,
  value,
  onChange,
  layoutId,
  className = '',
}) => (
  <div role="group" onKeyDown={navigateOptions} className={`no-scrollbar flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto md:flex-wrap ${className}`}>
    {options.map((opt) => {
      const active = value === opt.value;
      return (
        <button
          key={opt.value}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(opt.value)}
          className={`relative inline-flex h-[34px] shrink-0 items-center whitespace-nowrap rounded-[8.5px] px-2.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/45 md:h-[30px] ${
            active
              ? 'font-semibold text-[#1D4ED8]'
              : 'border border-[#D8E1EE] bg-gradient-to-b from-white to-[#F4F7FB] font-medium text-slate-600 shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.04)] hover:border-[#B6C8E2] hover:text-slate-900'
          }`}
        >
          {active && (
            <motion.span
              layoutId={layoutId}
              transition={{ type: 'spring', stiffness: 520, damping: 38 }}
              className="absolute inset-0 rounded-[8.5px] border border-[#7DA8FA] bg-gradient-to-b from-[#F0F7FF] to-[#E2EEFF] shadow-[0_2px_6px_-2px_rgba(35,86,216,0.22),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(29,78,216,0.14)]"
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5 leading-none">
            {opt.icon}
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`rounded-[4.5px] px-1 py-[1.5px] text-[10px] leading-none tabular-nums ${
                  active ? 'bg-white/80 font-bold text-[#1D4ED8]' : 'bg-slate-200/70 text-slate-500'
                }`}
              >
                {opt.count}
              </span>
            )}
          </span>
        </button>
      );
    })}
  </div>
);

interface SearchPillInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  widthClass?: string;
  className?: string;
}

export const SearchPillInput: React.FC<SearchPillInputProps> = ({
  value,
  onChange,
  placeholder = '搜索关键词...',
  widthClass = 'w-full sm:w-52',
  className = '',
}) => (
  <div className={`group relative max-w-full min-w-0 ${className}`}>
    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-[#2356D8]" />
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder.replace(/\.{3}$/, '')}
      enterKeyHint="search"
      className={`h-9 max-w-full min-w-0 md:h-8 ${widthClass} rounded-[9px] border border-[#D2DCE9] bg-gradient-to-b from-[#FAFBFD] to-white pl-8 ${
        value ? 'pr-7' : 'pr-2.5'
      } text-xs text-slate-900 shadow-[inset_0_1.5px_2px_rgba(15,23,42,0.035),0_1px_0_rgba(255,255,255,0.85)] outline-none transition placeholder:text-slate-400 hover:border-[#A8B8CF] focus:border-[#2356D8] focus:bg-white focus:shadow-[0_0_0_3px_rgba(35,86,216,0.12)]`}
    />
    {value && (
      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.parentElement?.querySelector('input')?.focus();
          onChange('');
        }}
        className="absolute right-0.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-[5px] text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
        aria-label="清空搜索"
      >
        <X className="h-3 w-3" />
      </button>
    )}
  </div>
);

interface SurfaceCardProps {
  title?: string;
  subtitle?: string;
  badge?: React.ReactNode;
  badgeTone?: StripeTone;
  icon?: React.ReactNode;
  tone?: StripeTone;
  extra?: React.ReactNode;
  noPadding?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  title,
  subtitle,
  badge,
  badgeTone = 'brand',
  icon,
  tone = 'brand',
  extra,
  noPadding = false,
  children,
  className = '',
}) => (
  <section
    className={`oa-surface-enter-d1 overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_-6px_rgba(15,23,42,0.05),inset_0_1px_0_#FFFFFF] transition-[border-color,box-shadow] duration-200 hover:border-[#CDD9EA] hover:shadow-[0_4px_16px_-6px_rgba(15,23,42,0.07),0_1px_3px_rgba(35,86,216,0.04)] ${className}`}
  >
    {(title || extra) && (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-gradient-to-b from-[#FAFBFD] to-[#F5F8FC]/75 px-3.5 py-2.5 sm:px-5 sm:py-3">
        <div className="flex min-w-0 items-center gap-2">
          {icon && (
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] ${STRIPE_TONE_CHIP[tone]}`}
            >
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {title && <h2 className="truncate text-[13.5px] font-semibold text-slate-900">{title}</h2>}
              {badge !== undefined && badge !== null && (
                <span
                  className={`shrink-0 whitespace-nowrap rounded-[6px] px-2 py-[2.5px] text-[10.5px] font-semibold leading-none tabular-nums ${
                    STRIPE_TONE_CHIP[badgeTone]
                  }`}
                >
                  {badge}
                </span>
              )}
            </div>
            {subtitle && <p className="mt-0.5 truncate text-[11.5px] text-slate-400">{subtitle}</p>}
          </div>
        </div>
        {extra && <div className="flex shrink-0 items-center gap-2">{extra}</div>}
      </div>
    )}
    <div className={noPadding ? '' : 'p-3.5 sm:p-5'}>{children}</div>
  </section>
);

export const AvatarChip: React.FC<{ name: string; size?: 'sm' | 'md'; showName?: boolean }> = ({
  name,
  size = 'sm',
  showName = false,
}) => {
  const safeName = name || '未知';
  const boxCls = size === 'sm' ? 'h-6 w-6 text-[11px]' : 'h-7 w-7 text-xs';
  const chip = (
    <span
      className={`inline-flex ${boxCls} shrink-0 items-center justify-center rounded-full font-semibold ${getAvatarTone(
        safeName
      )}`}
    >
      {safeName.slice(0, 1)}
    </span>
  );
  if (!showName) return chip;
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
      {chip}
      <span className="truncate">{safeName}</span>
    </span>
  );
};

export const ProgressBar: React.FC<{
  value: number;
  showLabel?: boolean;
  widthClass?: string;
  tone?: StripeTone;
}> = ({ value, showLabel = true, widthClass = 'w-16', tone }) => {
  const pct = Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
  const resolvedTone: StripeTone = tone || (pct >= 100 ? 'emerald' : 'brand');
  return (
    <div className="inline-flex items-center gap-2">
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-label="完成进度"
        className={`h-[6.5px] ${widthClass} overflow-hidden rounded-full bg-[#E8EEF6] shadow-[inset_0_1px_1.5px_rgba(15,23,42,0.09)]`}
      >
        <div
          className={`h-full rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,0.38)] transition-all duration-300 ${STRIPE_TONE_BAR[resolvedTone]}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {showLabel && (
        <span className="text-[11.5px] font-semibold tabular-nums text-slate-600">{pct}%</span>
      )}
    </div>
  );
};

export type ActionPillVariant =
  | 'brand'
  | 'neutral'
  | 'danger'
  | 'approve'
  | 'advance'
  | 'urge'
  | 'detail'
  | 'withdraw';

function resolveRowActionPresentation(
  variant: ActionPillVariant,
  children: React.ReactNode
): { cls: string; leadIcon: React.ReactNode; trailIcon: React.ReactNode } {
  const plainText = typeof children === 'string' ? children.trim() : '';

  if (variant === 'approve') {
    return {
      cls: 'oa-rk-approve',
      leadIcon: plainText ? <DuoRowCheckIcon /> : null,
      trailIcon: plainText ? <DuoRowChevronIcon /> : null,
    };
  }
  if (variant === 'advance') {
    return {
      cls: 'oa-rk-advance',
      leadIcon: plainText ? <DuoRowRocketIcon /> : null,
      trailIcon: null,
    };
  }
  if (variant === 'urge') {
    return {
      cls: 'oa-rk-urge',
      leadIcon: plainText ? <DuoRowBellIcon /> : null,
      trailIcon: null,
    };
  }
  if (variant === 'detail') {
    return {
      cls: 'oa-rk-detail',
      leadIcon: plainText ? <DuoRowCardIcon /> : null,
      trailIcon: null,
    };
  }
  if (variant === 'withdraw') {
    return {
      cls: 'oa-rk-withdraw',
      leadIcon: plainText ? <DuoRowUndoIcon /> : null,
      trailIcon: null,
    };
  }
  if (variant === 'danger') {
    if (plainText && /撤回|撤销/.test(plainText)) {
      return {
        cls: 'oa-rk-withdraw',
        leadIcon: <DuoRowUndoIcon />,
        trailIcon: null,
      };
    }
    return { cls: 'oa-rk-danger', leadIcon: null, trailIcon: null };
  }
  if (variant === 'neutral') {
    if (plainText && /详情|查看|档案|预览/.test(plainText)) {
      return { cls: 'oa-rk-detail', leadIcon: <DuoRowCardIcon />, trailIcon: null };
    }
    if (plainText && /推进|进入|转/.test(plainText)) {
      return { cls: 'oa-rk-advance', leadIcon: <DuoRowRocketIcon />, trailIcon: null };
    }
    return { cls: 'oa-rk-neutral', leadIcon: null, trailIcon: null };
  }

  if (plainText) {
    if (/^(审批|审核|批复|处理)$/.test(plainText)) {
      return {
        cls: 'oa-rk-approve',
        leadIcon: <DuoRowCheckIcon />,
        trailIcon: <DuoRowChevronIcon />,
      };
    }
    if (/催办|提醒/.test(plainText)) {
      return { cls: 'oa-rk-urge', leadIcon: <DuoRowBellIcon />, trailIcon: null };
    }
    if (/撤回|撤销/.test(plainText)) {
      return { cls: 'oa-rk-withdraw', leadIcon: <DuoRowUndoIcon />, trailIcon: null };
    }
    if (/推进|签约|入职|认领|发单|续费|转项目/.test(plainText)) {
      return { cls: 'oa-rk-advance', leadIcon: <DuoRowRocketIcon />, trailIcon: null };
    }
    if (/查看|详情|档案|预览|360/.test(plainText)) {
      return { cls: 'oa-rk-detail', leadIcon: <DuoRowCardIcon />, trailIcon: null };
    }
  }
  return {
    cls: 'oa-rk-approve',
    leadIcon: null,
    trailIcon: plainText ? <DuoRowChevronIcon /> : null,
  };
}

export const ActionPill: React.FC<{
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
  variant?: ActionPillVariant;
  disabled?: boolean;
  title?: string;
  className?: string;
}> = ({ onClick, children, variant = 'brand', disabled = false, title, className = '' }) => {
  const { cls, leadIcon, trailIcon } = resolveRowActionPresentation(variant, children);

  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={disabled ? undefined : onClick}
      className={`oa-rk ${cls} ${className}`}
    >
      {leadIcon}
      <span>{children}</span>
      {trailIcon}
    </button>
  );
};

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <motion.div
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
    className="flex flex-col items-center justify-center px-6 py-16 text-center"
  >
    {icon && (
      <div className="relative mb-3.5 flex items-center justify-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-2.5 rounded-[18px] border border-[#DCE5F2]/80 bg-gradient-to-b from-[#EEF3FF]/40 to-transparent"
        />
        <span className="oa-plinth relative z-10">{icon}</span>
      </div>
    )}
    <div className="text-[13.5px] font-semibold text-slate-800">{title}</div>
    {description && (
      <div className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-400">{description}</div>
    )}
    {action && <div className="mt-4">{action}</div>}
  </motion.div>
);

/** 商务蓝铂统一骨架加载视图（消除白屏与生硬「加载中…」占位） */
export const PageSkeleton: React.FC<{
  variant?: 'portal' | 'cards' | 'table' | 'dashboard';
}> = ({ variant = 'dashboard' }) => (
  <motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    transition={{ duration: 0.18 }}
    className="min-h-full bg-[#F7F9FC]"
    aria-busy="true"
    aria-label="页面加载中"
  >
    {/* 顶部工具栏骨架 */}
    <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 py-2.5 lg:px-6">
      <div className="flex items-center gap-2">
        <span className="oa-skeleton h-7 w-20 rounded-lg" />
        <span className="oa-skeleton h-7 w-20 rounded-lg" />
        <span className="oa-skeleton hidden h-7 w-24 rounded-lg sm:inline-block" />
      </div>
      <div className="flex items-center gap-2">
        <span className="oa-skeleton h-7 w-32 rounded-lg" />
        <span className="oa-skeleton h-7 w-20 rounded-lg" />
      </div>
    </div>

    {variant === 'cards' ? (
      <div className="space-y-6 p-4 lg:p-6">
        <div className="rounded-xl border border-[#DCE4F0] bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <span className="oa-skeleton h-4 w-24 rounded" />
            <span className="oa-skeleton h-3.5 w-28 rounded" />
          </div>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <span key={i} className="oa-skeleton h-8 w-28 rounded-lg" />
            ))}
          </div>
        </div>
        {[0, 1].map((grp) => (
          <div key={grp} className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="oa-skeleton h-4 w-20 rounded" />
              <span className="oa-skeleton h-5 w-7 rounded-md" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((card) => (
                <div
                  key={card}
                  className="rounded-xl border border-[#DCE4F0] bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start gap-3">
                    <span className="oa-skeleton h-8 w-8 shrink-0 rounded-lg" />
                    <div className="flex-1 space-y-2">
                      <span className="oa-skeleton block h-4 w-3/5 rounded" />
                      <span className="oa-skeleton block h-3 w-4/5 rounded" />
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-[#EDF2F7] pt-2.5">
                    <span className="oa-skeleton h-3 w-16 rounded" />
                    <span className="oa-skeleton h-3 w-12 rounded" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    ) : (
      <>
        {/* 指标带骨架 */}
        <div className="px-3 py-2.5 sm:px-4 sm:py-3 lg:px-6">
          <div className="overflow-hidden rounded-xl border border-[#D8E1EE] bg-white shadow-xs">
            <div
              className={`-ml-px -mt-px grid ${
                variant === 'portal'
                  ? 'grid-cols-2 md:grid-cols-3 [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1'
                  : 'grid-cols-2 lg:grid-cols-4'
              }`}
            >
              {(variant === 'portal' ? [1, 2, 3] : [1, 2, 3, 4]).map((i) => (
                <div key={i} className="border-l border-t border-[#E8EEF5] px-5 py-4">
                  <div className="flex items-center justify-between">
                    <span className="oa-skeleton h-3.5 w-24 rounded" />
                    <span className="oa-skeleton h-5 w-16 rounded-full" />
                  </div>
                  <div className="mt-3 flex items-end justify-between">
                    <span className="oa-skeleton h-7 w-24 rounded-md" />
                    <span className="oa-skeleton h-6 w-20 rounded" />
                  </div>
                  <span className="oa-skeleton mt-3 block h-1.5 w-full rounded-full" />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 主画布骨架 */}
        {variant === 'table' ? (
          <div className="mx-4 my-4 overflow-hidden rounded-xl border border-[#DCE4F0] bg-white p-5 lg:mx-6">
            <div className="space-y-3">
              {[1, 2, 3, 4, 5, 6].map((r) => (
                <div key={r} className="flex items-center gap-4 border-b border-[#EDF2F7] pb-3 last:border-b-0 last:pb-0">
                  <span className="oa-skeleton h-4 w-16 rounded" />
                  <span className="oa-skeleton h-4 flex-1 rounded" />
                  <span className="oa-skeleton h-5 w-20 rounded-full" />
                  <span className="oa-skeleton h-4 w-24 rounded" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-4 pt-2 lg:p-6 lg:pt-2">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-xl border border-[#DCE4F0] bg-white p-5 lg:col-span-7">
                <div className="mb-4 flex items-center justify-between">
                  <span className="oa-skeleton h-4 w-28 rounded" />
                  <span className="oa-skeleton h-6 w-24 rounded-lg" />
                </div>
                <div className="space-y-3.5 pt-2">
                  {[86, 74, 65, 58, 49].map((w, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <span className="oa-skeleton h-3.5 w-14 shrink-0 rounded" />
                      <span className="oa-skeleton h-4 rounded-r-md" style={{ width: `${w}%` }} />
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-[#DCE4F0] bg-white p-5 lg:col-span-5">
                <div className="mb-4 flex items-center justify-between">
                  <span className="oa-skeleton h-4 w-28 rounded" />
                  <span className="oa-skeleton h-4 w-12 rounded" />
                </div>
                <div className="space-y-3.5">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="space-y-1.5 border-b border-[#EDF2F7] pb-3 last:border-b-0 last:pb-0">
                      <span className="oa-skeleton block h-3 w-20 rounded" />
                      <span className="oa-skeleton block h-4 w-4/5 rounded" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </>
    )}
  </motion.div>
);

/** 表格内平滑骨架行（用于台账/列表初次远端拉取） */
export const TableSkeletonRows: React.FC<{ cols: number; rows?: number }> = ({
  cols,
  rows = 6,
}) => (
  <>
    {Array.from({ length: rows }).map((_, rIdx) => (
      <tr key={rIdx} className="border-b border-[#EDF2F7] last:border-b-0">
        {Array.from({ length: cols }).map((__, cIdx) => (
          <td key={cIdx} className="px-3 py-3.5 first:pl-5 last:pr-5">
            <span
              className="oa-skeleton block h-3.5 rounded"
              style={{
                width:
                  cIdx === 0
                    ? '64%'
                    : cIdx === cols - 1
                    ? '52%'
                    : `${54 + ((rIdx * 17 + cIdx * 23) % 34)}%`,
                marginLeft: cIdx === cols - 1 ? 'auto' : undefined,
              }}
            />
          </td>
        ))}
      </tr>
    ))}
  </>
);
