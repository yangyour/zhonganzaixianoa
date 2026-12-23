import React, { useId } from 'react';
import { motion } from 'framer-motion';

/**
 * 2026 现代企业 BI 微型可视化组件库（借鉴 Tremor / shadcn charts 设计范式）：
 * - Sparkline：极简平滑趋势曲线 + 柔和透明渐变填充 + 端点光环
 * - CategoryBar：分段占比条 + 悬浮交互提示 + 紧凑数值图例
 * - BarList：柔和底色排行条（高信息密度决策列表）
 * - BulletBar：带 100% 目标刻度线的执行达成进度条
 * - RingGauge：圆角 SVG 环形微仪表
 */

interface SparklineProps {
  data: number[];
  color?: string;
  width?: number;
  height?: number;
  showArea?: boolean;
  showEndDot?: boolean;
  className?: string;
}

export const Sparkline: React.FC<SparklineProps> = ({
  data,
  color = '#2356D8',
  width = 84,
  height = 28,
  showArea = true,
  showEndDot = true,
  className = '',
}) => {
  const rawId = useId();
  const gradId = `sp-${rawId.replace(/:/g, '')}`;

  if (!data || data.length < 2) return null;

  const padX = 4;
  const padY = 4;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const pts = data.map((v, i) => ({
    x: padX + (i / (data.length - 1)) * innerW,
    y: padY + (1 - (v - min) / range) * innerH,
  }));

  let linePath = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(2);
    linePath += ` C ${cx} ${p0.y.toFixed(2)}, ${cx} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }

  const last = pts[pts.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${(height - 1).toFixed(2)} L ${pts[0].x.toFixed(2)} ${(height - 1).toFixed(2)} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={`shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
    >
      {showArea && (
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>
      )}
      {showArea && <path d={areaPath} fill={`url(#${gradId})`} />}
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {showEndDot && (
        <>
          <circle cx={last.x} cy={last.y} r="4.5" fill={color} fillOpacity="0.16" />
          <circle cx={last.x} cy={last.y} r="2.2" fill={color} stroke="#FFFFFF" strokeWidth="1.1" />
        </>
      )}
    </svg>
  );
};

export interface CategorySegment {
  label: string;
  value: number;
  color: string;
  displayValue?: string;
}

interface CategoryBarProps {
  segments: CategorySegment[];
  height?: number;
  showLegend?: boolean;
  unit?: string;
  className?: string;
}

export const CategoryBar: React.FC<CategoryBarProps> = ({
  segments,
  height = 8,
  showLegend = true,
  unit = '',
  className = '',
}) => {
  const total = segments.reduce((s, seg) => s + Math.max(0, seg.value), 0);
  const nonZero = segments.filter((s) => s.value > 0);

  return (
    <div className={className}>
      <div
        className="flex w-full gap-[2px] overflow-hidden rounded-full bg-[#EDF2F7]"
        style={{ height }}
      >
        {nonZero.map((seg) => {
          const pct = total > 0 ? (seg.value / total) * 100 : 0;
          return (
            <div
              key={seg.label}
              title={`${seg.label}：${seg.displayValue ?? `${seg.value}${unit}`} (${pct.toFixed(1)}%)`}
              className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-300 hover:opacity-85"
              style={{ width: `${pct}%`, backgroundColor: seg.color }}
            />
          );
        })}
      </div>
      {showLegend && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
          {segments.map((seg) => {
            const pct = total > 0 ? ((seg.value / total) * 100).toFixed(1) : '0.0';
            return (
              <span key={seg.label} className="inline-flex items-center gap-1.5 text-slate-600">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                />
                <span>{seg.label}</span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {seg.displayValue ?? `${seg.value}${unit}`}
                </span>
                <span className="tabular-nums text-slate-400">{pct}%</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface BarListItem {
  label: string;
  value: number;
  displayValue: string;
  badge?: string;
  color?: string;
}

interface BarListProps {
  items: BarListItem[];
  className?: string;
}

export const BarList: React.FC<BarListProps> = ({ items, className = '' }) => {
  const maxVal = Math.max(...items.map((i) => i.value), 1);

  return (
    <div className={`space-y-2.5 ${className}`}>
      {items.map((item) => {
        const pct = Math.min(100, Math.max(6, (item.value / maxVal) * 100));
        const fill = item.color || '#2356D8';
        return (
          <div key={item.label} className="group flex items-center justify-between gap-3 text-xs">
            <div className="relative min-w-0 flex-1 overflow-hidden rounded-lg bg-[#F8FAFC] py-1.5 px-2.5">
              <div
                className="pointer-events-none absolute inset-y-0 left-0 rounded-lg transition-all duration-300 group-hover:opacity-90"
                style={{ width: `${pct}%`, backgroundColor: `${fill}16` }}
              />
              <span
                className="pointer-events-none absolute inset-y-1.5 left-0 w-[2.5px] rounded-r-full"
                style={{ backgroundColor: fill }}
              />
              <span className="relative z-10 block truncate pl-1 font-medium text-slate-800">
                {item.label}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2 tabular-nums">
              <span className="font-bold text-slate-900">{item.displayValue}</span>
              {item.badge && (
                <span className="min-w-[46px] rounded-full bg-[#EEF3FF] px-2 py-0.5 text-center text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70">
                  {item.badge}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface BulletBarProps {
  value: number;
  target?: number;
  color?: string;
  height?: number;
  animateKey?: string;
  className?: string;
}

export const BulletBar: React.FC<BulletBarProps> = ({
  value,
  target = 100,
  color = '#2356D8',
  height = 7,
  animateKey,
  className = '',
}) => {
  const scaleMax = Math.max(target, value, 100);
  const fillPct = Math.min(100, Math.max(0, (value / scaleMax) * 100));
  const targetPct = Math.min(98, Math.max(2, (target / scaleMax) * 100));

  return (
    <div className={`relative w-full ${className}`}>
      <div
        className="w-full overflow-hidden rounded-full bg-[#EDF2F7]"
        style={{ height }}
      >
        <motion.div
          key={animateKey}
          initial={{ width: 0 }}
          animate={{ width: `${fillPct}%` }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="h-full rounded-full"
          style={{
            background: `linear-gradient(90deg, ${color}CC 0%, ${color} 100%)`,
          }}
        />
      </div>
      {scaleMax > target && (
        <span
          title={`目标基准 ${target}%`}
          className="pointer-events-none absolute -top-0.5 bottom-[-2px] w-[2px] -translate-x-1/2 rounded-full bg-slate-800/75 ring-1 ring-white"
          style={{ left: `${targetPct}%` }}
        />
      )}
    </div>
  );
};

interface RingGaugeProps {
  value: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
}

export const RingGauge: React.FC<RingGaugeProps> = ({
  value,
  size = 46,
  strokeWidth = 4.5,
  color = '#2356D8',
  label,
}) => {
  const pct = Math.min(100, Math.max(0, value));
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#E8EDF5"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-all duration-500"
        />
      </svg>
      <span className="absolute text-[10.5px] font-bold tabular-nums text-slate-800">
        {label ?? `${Math.round(pct)}%`}
      </span>
    </div>
  );
};
