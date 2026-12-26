import React from 'react';
import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Search, X } from 'lucide-react';
import { Sparkline } from '@/components/ui/DataVizKit';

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
  brand: 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70',
  emerald: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/70',
  amber: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/70',
  rose: 'bg-rose-50 text-[#BE123C] ring-1 ring-inset ring-rose-200/70',
  violet: 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/70',
  teal: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/70',
  orange: 'bg-amber-50 text-[#C2410C] ring-1 ring-inset ring-amber-200/70',
  stone: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200/80',
  slate: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200/80',
};

export const STRIPE_TONE_BAR: Record<StripeTone, string> = {
  brand: 'bg-[#2356D8]',
  emerald: 'bg-[#0F8A5F]',
  amber: 'bg-[#D97706]',
  rose: 'bg-[#DC2626]',
  violet: 'bg-[#4338CA]',
  teal: 'bg-[#0E7490]',
  orange: 'bg-[#EA580C]',
  stone: 'bg-slate-500',
  slate: 'bg-slate-500',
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
  'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]/90',
  'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200/80',
  'bg-indigo-50 text-[#3730A3] ring-1 ring-indigo-200/80',
  'bg-amber-50 text-[#B45309] ring-1 ring-amber-200/80',
  'bg-cyan-50 text-[#0E7490] ring-1 ring-cyan-200/80',
  'bg-rose-50 text-[#BE123C] ring-1 ring-rose-200/80',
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
    className={`mx-4 my-4 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] lg:mx-6 ${className}`}
  >
    {children}
  </div>
);

interface MetricBandProps {
  cols?: 2 | 3 | 4 | 5;
  children: React.ReactNode;
  className?: string;
}

const GRID_COLS_MAP: Record<NonNullable<MetricBandProps['cols']>, string> = {
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-5',
};

export const MetricBand: React.FC<MetricBandProps> = ({ cols = 4, children, className = '' }) => (
  <div
    className={`grid gap-3.5 px-4 py-4 lg:px-6 ${GRID_COLS_MAP[cols]} ${className}`}
  >
    {children}
  </div>
);

interface MetricTileProps {
  label: string;
  value: string | number;
  unit?: string;
  subLabel?: string;
  icon?: React.ReactNode;
  tone?: StripeTone;
  highlight?: boolean;
  progress?: number;
  sparkline?: number[];
  trend?: string;
  trendUp?: boolean;
  onClick?: () => void;
}

export const MetricTile: React.FC<MetricTileProps> = ({
  label,
  value,
  unit,
  subLabel,
  icon,
  tone = 'brand',
  highlight = false,
  progress,
  sparkline,
  trend,
  trendUp = true,
  onClick,
}) => (
  <div
    onClick={onClick}
    className={`relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-white py-3.5 pl-4 pr-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 ${
      onClick
        ? 'cursor-pointer hover:border-[#9BB8FD] hover:shadow-[0_4px_14px_rgba(35,86,216,0.08)]'
        : ''
    }`}
  >
    <span
      className={`absolute bottom-3 left-0 top-3 w-[3px] rounded-r-full ${STRIPE_TONE_BAR[tone]}`}
      aria-hidden="true"
    />
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-xs font-medium text-slate-500">{label}</span>
      <div className="flex shrink-0 items-center gap-1.5">
        {trend && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ring-1 ring-inset ${
              trendUp
                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                : 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
            }`}
          >
            {trendUp ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {trend}
          </span>
        )}
        {icon && (
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${STRIPE_TONE_CHIP[tone]}`}
          >
            {icon}
          </span>
        )}
      </div>
    </div>
    <div className="mt-2 flex items-end justify-between gap-2">
      <div className="flex min-w-0 items-baseline gap-1.5">
        <span
          className={`text-[24px] font-bold leading-none tracking-tight tabular-nums ${
            highlight ? 'text-[#2356D8]' : 'text-slate-900'
          }`}
        >
          {value}
        </span>
        {unit && <span className="text-xs font-medium text-slate-400">{unit}</span>}
      </div>
      {sparkline && sparkline.length >= 2 && (
        <Sparkline data={sparkline} color={STRIPE_TONE_HEX[tone]} width={76} height={24} />
      )}
    </div>
    {progress !== undefined && (
      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${STRIPE_TONE_BAR[tone]}`}
          style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
        />
      </div>
    )}
    {subLabel && <div className="mt-1.5 truncate text-[11.5px] text-slate-400">{subLabel}</div>}
  </div>
);

export const FilterToolbar: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div
    className={`border-y border-[#E2E8F0] bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.02)] first:border-t-0 lg:px-6 ${className}`}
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
  <div className={`ax-segmented flex-wrap ${className}`}>
    {options.map((opt) => {
      const active = value === opt.value;
      return (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`relative whitespace-nowrap rounded-[7px] px-3 py-1 text-xs transition ${
            active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-600 hover:text-slate-900'
          }`}
        >
          {active && (
            <motion.span
              layoutId={layoutId}
              transition={{ type: 'spring', stiffness: 520, damping: 38 }}
              className="absolute inset-0 rounded-[7px] bg-white shadow-sm ring-1 ring-[#C7D8FE]"
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5">
            {opt.icon}
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums ${
                  active ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'bg-slate-200/80 text-slate-500'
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
  <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
    {options.map((opt) => {
      const active = value === opt.value;
      return (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`relative inline-flex h-[30px] items-center rounded-lg px-2.5 text-xs transition ${
            active
              ? 'font-semibold text-[#1D46B8]'
              : 'bg-[#F8FAFC] font-medium text-slate-600 ring-1 ring-inset ring-[#E2E8F0]/90 hover:bg-[#F1F5F9] hover:text-slate-900'
          }`}
        >
          {active && (
            <motion.span
              layoutId={layoutId}
              transition={{ type: 'spring', stiffness: 520, damping: 38 }}
              className="absolute inset-0 rounded-lg bg-[#EEF3FF] ring-1 ring-inset ring-[#93B4FD] shadow-[0_1px_2px_rgba(35,86,216,0.08)]"
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5 leading-none">
            {opt.icon}
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span className="text-[10.5px] opacity-75 tabular-nums">{opt.count}</span>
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
  widthClass = 'w-52',
  className = '',
}) => (
  <div className={`relative ${className}`}>
    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`h-8 ${widthClass} rounded-full border border-[#D8E0EB] bg-[#F8FAFC] pl-8 pr-7 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-[#BAC6D8] focus:border-[#2356D8] focus:bg-white focus:ring-2 focus:ring-[#2356D8]/15`}
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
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
    className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${className}`}
  >
    {(title || extra) && (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC]/80 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {icon && (
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${STRIPE_TONE_CHIP[tone]}`}
            >
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {title && <h2 className="truncate text-[13.5px] font-semibold text-slate-900">{title}</h2>}
              {badge !== undefined && badge !== null && (
                <span
                  className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset tabular-nums ${
                    badgeTone === 'amber'
                      ? 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                      : badgeTone === 'emerald'
                      ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                      : badgeTone === 'rose'
                      ? 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
                      : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/70'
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
    <div className={noPadding ? '' : 'p-5'}>{children}</div>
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
  const pct = Math.min(100, Math.max(0, Math.round(value)));
  const resolvedTone: StripeTone = tone || (pct >= 100 ? 'emerald' : 'brand');
  return (
    <div className="inline-flex items-center gap-2">
      <div className={`h-1.5 ${widthClass} overflow-hidden rounded-full bg-[#EDF2F7]`}>
        <div
          className={`h-full rounded-full transition-all duration-300 ${STRIPE_TONE_BAR[resolvedTone]}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {showLabel && (
        <span className="text-[11.5px] font-medium tabular-nums text-slate-500">{pct}%</span>
      )}
    </div>
  );
};

export const ActionPill: React.FC<{
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
  variant?: 'brand' | 'neutral' | 'danger';
  disabled?: boolean;
  title?: string;
  className?: string;
}> = ({ onClick, children, variant = 'brand', disabled = false, title, className = '' }) => {
  const cls = disabled
    ? 'cursor-not-allowed bg-[#F1F5F9] text-slate-400 ring-1 ring-inset ring-[#E2E8F0]'
    : variant === 'brand'
    ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/90 hover:bg-[#2356D8] hover:text-white hover:ring-[#2356D8]'
    : variant === 'danger'
    ? 'bg-rose-50 text-[#BE123C] ring-rose-200/80 hover:bg-[#DC2626] hover:text-white hover:ring-[#DC2626]'
    : 'bg-[#F3F6FA] text-slate-700 ring-[#D8E0EB] hover:bg-[#E7EDF5] hover:text-slate-900';

  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={disabled ? undefined : onClick}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition ${cls} ${className}`}
    >
      {children}
    </button>
  );
};

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
    {icon && (
      <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#F3F6FA] text-slate-400 ring-1 ring-[#E2E8F0]">
        {icon}
      </span>
    )}
    <div className="text-sm font-semibold text-slate-700">{title}</div>
    {description && <div className="mt-1 max-w-sm text-xs text-slate-400">{description}</div>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);
