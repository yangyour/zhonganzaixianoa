import React from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Sparkline } from '@/components/ui/DataVizKit';

interface KpiCardProps {
  label: string;
  value: string | number;
  unit?: string;
  subLabel?: string;
  trend?: string;
  trendUp?: boolean;
  accent?: 'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'cyan';
  icon?: React.ReactNode;
  progress?: number;
  sparkline?: number[];
  onClick?: () => void;
}

const ACCENT_MAP: Record<
  NonNullable<KpiCardProps['accent']>,
  { bar: string; hex: string; iconBox: string }
> = {
  blue: { bar: 'bg-[#2356D8]', hex: '#2356D8', iconBox: 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70' },
  emerald: { bar: 'bg-[#0F8A5F]', hex: '#0F8A5F', iconBox: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/70' },
  amber: { bar: 'bg-[#D97706]', hex: '#D97706', iconBox: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/70' },
  rose: { bar: 'bg-[#DC2626]', hex: '#DC2626', iconBox: 'bg-rose-50 text-[#BE123C] ring-1 ring-inset ring-rose-200/70' },
  violet: { bar: 'bg-[#4338CA]', hex: '#4338CA', iconBox: 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/70' },
  cyan: { bar: 'bg-[#0E7490]', hex: '#0E7490', iconBox: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/70' },
};

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  unit,
  subLabel,
  trend,
  trendUp = true,
  accent = 'blue',
  icon,
  progress,
  sparkline,
  onClick,
}) => {
  const theme = ACCENT_MAP[accent];

  return (
    <div
      onClick={onClick}
      className={`group relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-white py-3.5 pl-4 pr-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 ${
        onClick ? 'cursor-pointer hover:border-[#9BB8FD] hover:shadow-[0_4px_14px_rgba(35,86,216,0.08)]' : ''
      }`}
    >
      <span
        className={`absolute bottom-3 left-0 top-3 w-[3px] rounded-r-full ${theme.bar}`}
        aria-hidden="true"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-slate-500">{label}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {trend && (
            <span
              className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ring-1 ring-inset ${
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
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${theme.iconBox}`}>
              {icon}
            </span>
          )}
        </div>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate whitespace-nowrap tabular-nums text-[22px] font-bold leading-none tracking-tight text-slate-900 xl:text-[24px]">
            {value}
          </span>
          {unit && <span className="shrink-0 text-xs font-medium text-slate-400">{unit}</span>}
        </div>
        {sparkline && sparkline.length >= 2 && (
          <Sparkline data={sparkline} color={theme.hex} width={72} height={24} />
        )}
      </div>
      {progress !== undefined && (
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${theme.bar}`}
            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
          />
        </div>
      )}
      {subLabel && <div className="mt-1.5 truncate text-[11.5px] text-slate-400">{subLabel}</div>}
    </div>
  );
};
