import React, { useId, useState } from 'react';
import { motion } from 'framer-motion';

/**
 * 2026 现代企业 BI 可视化组件体系（融合 Stripe / Tremor Raw / Linear / shadcn charts 范式）：
 * - Sparkline：平滑三次贝塞尔曲线 + 柔光渐变面 + 动态端点光环
 * - CategoryBar：交互式分段占比条（悬浮高亮联动 + 磨砂浮层提示 + 兄弟段降噪）
 * - BarList：高密决策排行条（柔和底色进度轨 + 排名徽标 + 悬浮微光）
 * - BulletBar：带 100% 基准针的动效达成进度条
 * - RingGauge：SVG 渐变光弧环形仪表（支持 Framer Motion 缓动绘制）
 * - PipelineFunnel：2026 现代 Linear/Stripe 阶梯转化漏斗（替代传统生硬梯形）
 * - TrackerStrip：Tremor 风格状态追踪条（30 日健康度/SLA 悬浮透视）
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
      className={`max-w-full shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
    >
      {showArea && (
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.26" />
            <stop offset="65%" stopColor={color} stopOpacity="0.06" />
            <stop offset="100%" stopColor={color} stopOpacity="0.0" />
          </linearGradient>
        </defs>
      )}
      {showArea && <path d={areaPath} fill={`url(#${gradId})`} />}
      <motion.path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0.25, opacity: 0.6 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      />
      {showEndDot && (
        <>
          <circle cx={last.x} cy={last.y} r="5" fill={color} fillOpacity="0.16" />
          <circle cx={last.x} cy={last.y} r="2.3" fill={color} stroke="#FFFFFF" strokeWidth="1.2" />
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
  height = 9,
  showLegend = true,
  unit = '',
  className = '',
}) => {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = segments.reduce((s, seg) => s + Math.max(0, seg.value), 0);
  const nonZero = segments.filter((s) => s.value > 0);
  const hoveredSeg = hovered ? segments.find((s) => s.label === hovered) : null;
  const hasPercentValue = (seg: CategorySegment) =>
    unit.trim() === '%' || (typeof seg.displayValue === 'string' && seg.displayValue.includes('%'));

  return (
    <div className={`relative ${className}`}>
      {/* 顶部微交互悬浮提示条 */}
      <div className="relative">
        <div
          className="flex w-full gap-[2.5px] overflow-hidden rounded-full bg-[#EDF2F7] p-[1px]"
          style={{ height: height + 2 }}
        >
          {nonZero.map((seg) => {
            const pct = total > 0 ? (seg.value / total) * 100 : 0;
            const dimmed = hovered !== null && hovered !== seg.label;
            return (
              <motion.div
                key={seg.label}
                initial={{ width: 0 }}
                animate={{ width: `${pct}%`, opacity: dimmed ? 0.32 : 1 }}
                transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                onMouseEnter={() => setHovered(seg.label)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => setHovered((prev) => (prev === seg.label ? null : seg.label))}
                className="h-full cursor-pointer first:rounded-l-full last:rounded-r-full transition-opacity duration-150"
                style={{
                  background: `linear-gradient(90deg, ${seg.color}E6 0%, ${seg.color} 100%)`,
                }}
              />
            );
          })}
        </div>

        {hoveredSeg && (
          <div className="pointer-events-none absolute -top-9 right-0 z-20 flex max-w-full items-center gap-1.5 sm:gap-2 truncate rounded-lg border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_6px_18px_rgba(15,23,42,0.1)] backdrop-blur-md">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: hoveredSeg.color }}
            />
            <span className="truncate font-medium text-slate-600">{hoveredSeg.label}</span>
            <span className="shrink-0 font-bold tabular-nums text-slate-900">
              {hoveredSeg.displayValue ?? `${hoveredSeg.value}${unit}`}
            </span>
            {!hasPercentValue(hoveredSeg) && (
              <span className="shrink-0 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8]">
                {total > 0 ? ((hoveredSeg.value / total) * 100).toFixed(1) : '0.0'}%
              </span>
            )}
          </div>
        )}
      </div>

      {showLegend && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px] sm:gap-x-3.5">
          {segments.map((seg) => {
            const pct = total > 0 ? ((seg.value / total) * 100).toFixed(1) : '0.0';
            const active = hovered === seg.label;
            const dimmed = hovered !== null && hovered !== seg.label;
            const hidePct = hasPercentValue(seg);
            return (
              <span
                key={seg.label}
                onMouseEnter={() => setHovered(seg.label)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => setHovered((prev) => (prev === seg.label ? null : seg.label))}
                className={`inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 transition ${
                  active ? 'bg-[#EEF3FF] text-slate-900 ring-1 ring-[#C7D8FE]' : 'text-slate-600'
                } ${dimmed ? 'opacity-45' : ''}`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="truncate">{seg.label}</span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                  {seg.displayValue ?? `${seg.value}${unit}`}
                </span>
                {!hidePct && <span className="shrink-0 tabular-nums text-slate-400">{pct}%</span>}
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
  showRank?: boolean;
  className?: string;
}

export const BarList: React.FC<BarListProps> = ({ items, showRank = false, className = '' }) => {
  const maxVal = Math.max(...items.map((i) => i.value), 1);

  return (
    <div className={`space-y-2 ${className}`}>
      {items.map((item, idx) => {
        const pct = Math.min(100, Math.max(8, (item.value / maxVal) * 100));
        const fill = item.color || '#2356D8';
        return (
          <div key={item.label} className="group flex items-center justify-between gap-2 text-xs sm:gap-3">
            <div className="relative min-w-0 flex-1 overflow-hidden rounded-lg border border-transparent bg-[#F8FAFC] px-2 py-1.5 transition group-hover:border-[#DCE3EE] group-hover:bg-white sm:px-2.5">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${pct}%` }}
                transition={{ duration: 0.48, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
                className="pointer-events-none absolute inset-y-0 left-0 rounded-lg"
                style={{
                  background: `linear-gradient(90deg, ${fill}24 0%, ${fill}0D 100%)`,
                }}
              />
              <span
                className="pointer-events-none absolute inset-y-1.5 left-0 w-[3px] rounded-r-full"
                style={{ backgroundColor: fill }}
              />
              <div className="relative z-10 flex items-center gap-2 pl-1">
                {showRank && (
                  <span
                    className={`inline-flex h-4 w-5 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold ${
                      idx === 0
                        ? 'bg-[#2356D8] text-white'
                        : idx < 3
                        ? 'bg-[#EEF3FF] text-[#1D46B8]'
                        : 'bg-slate-200/70 text-slate-500'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                )}
                <span className="block truncate font-medium text-slate-800">{item.label}</span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 tabular-nums sm:gap-2">
              <span className="whitespace-nowrap font-bold text-slate-900">{item.displayValue}</span>
              {item.badge && (
                <span className="min-w-[40px] whitespace-nowrap rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-center text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70 sm:min-w-[46px] sm:px-2">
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
  height = 8,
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
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="h-full rounded-full"
          style={{
            background: `linear-gradient(90deg, ${color}B8 0%, ${color} 100%)`,
          }}
        />
      </div>
      {scaleMax > target && (
        <span
          title={`目标基准 ${target}%`}
          className="pointer-events-none absolute -top-0.5 bottom-[-2px] w-[2px] -translate-x-1/2 rounded-full bg-slate-800/80 ring-1 ring-white"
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
  subLabel?: string;
}

export const RingGauge: React.FC<RingGaugeProps> = ({
  value,
  size = 46,
  strokeWidth = 4.5,
  color = '#2356D8',
  label,
  subLabel,
}) => {
  const rawId = useId();
  const gradId = `rg-${rawId.replace(/:/g, '')}`;
  const pct = Math.min(100, Math.max(0, value));
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;
  const isLarge = size >= 76;

  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={color} stopOpacity="0.72" />
            <stop offset="100%" stopColor={color} stopOpacity="1" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#E8EDF5"
          strokeWidth={strokeWidth}
        />
        {isLarge && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r - strokeWidth - 3}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth="1"
            strokeDasharray="2 3"
          />
        )}
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={strokeWidth}
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute flex flex-col items-center justify-center text-center">
        <span
          className={`font-bold leading-none tabular-nums text-slate-900 ${
            isLarge ? 'text-[15px]' : 'text-[10.5px]'
          }`}
        >
          {label ?? `${Math.round(pct)}%`}
        </span>
        {subLabel && isLarge && (
          <span className="mt-0.5 text-[9.5px] font-medium text-slate-400">{subLabel}</span>
        )}
      </div>
    </div>
  );
};

export interface PipelineFunnelStage {
  stage: string;
  count: number;
  amountWan: number;
  winRate: number;
}

interface PipelineFunnelProps {
  stages: PipelineFunnelStage[];
  activeStage?: string;
  onSelect?: (stage: string) => void;
  className?: string;
}

const FUNNEL_GRADIENTS = [
  ['#4F80F5', '#2E62E2'],
  ['#3E71EE', '#2356D8'],
  ['#2F60E0', '#1D46B8'],
  ['#2554C9', '#193D9E'],
  ['#1E5FA8', '#0E7490'],
  ['#10847E', '#0D9488'],
  ['#129C6B', '#0F8A5F'],
];

/**
 * 2026 Linear / Stripe 风格阶梯商机转化漏斗组件
 * 告别生硬梯形文字挤压，采用平滑渐进色阶条 + 等宽指标列 + 悬浮聚焦 + 点击下钻。
 */
export const PipelineFunnel: React.FC<PipelineFunnelProps> = ({
  stages,
  activeStage,
  onSelect,
  className = '',
}) => {
  const [hovered, setHovered] = useState<string | null>(null);
  const maxAmt = Math.max(...stages.map((s) => Math.max(0, s.amountWan)), 0);
  const maxCount = Math.max(...stages.map((s) => Math.max(0, s.count)), 0);

  return (
    <div className={`space-y-2 ${className}`}>
      {stages.map((s, idx) => {
        const [from, to] = FUNNEL_GRADIENTS[idx % FUNNEL_GRADIENTS.length];
        const safeAmt = Math.max(0, Number.isFinite(s.amountWan) ? s.amountWan : 0);
        const safeCount = Math.max(0, Number.isFinite(s.count) ? s.count : 0);
        const isEmpty = safeAmt <= 0 && safeCount <= 0;
        const barPct = isEmpty
          ? 0
          : safeAmt > 0 && maxAmt > 0
          ? Math.min(100, Math.max(12, (safeAmt / maxAmt) * 100))
          : maxCount > 0
          ? Math.min(100, Math.max(12, (safeCount / maxCount) * 100))
          : 0;
        const amtText =
          safeAmt > 0 && safeAmt < 10 ? safeAmt.toFixed(1) : safeAmt.toFixed(0);
        const isActive = activeStage === s.stage;
        const isDimmed =
          (hovered !== null && hovered !== s.stage) ||
          (activeStage && activeStage !== '全部' && activeStage !== s.stage);

        return (
          <button
            key={s.stage}
            type="button"
            onMouseEnter={() => setHovered(s.stage)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => onSelect?.(s.stage)}
            className={`group flex min-h-[38px] w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left transition-all duration-150 sm:gap-2.5 sm:px-2 ${
              onSelect ? 'cursor-pointer hover:bg-[#F5F8FF]' : 'cursor-default'
            } ${isActive ? 'bg-[#EEF3FF] ring-1 ring-[#C7D8FE]' : ''} ${
              isDimmed ? 'opacity-45' : 'opacity-100'
            }`}
          >
            {/* 阶段序号与名称 */}
            <div className="flex w-[68px] shrink-0 items-center gap-1 sm:w-[84px] sm:gap-1.5">
              <span
                className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold text-white shadow-sm"
                style={{
                  background: isEmpty
                    ? '#CBD5E1'
                    : `linear-gradient(135deg, ${from}, ${to})`,
                }}
              >
                {idx + 1}
              </span>
              <span
                className={`truncate text-[11.5px] font-semibold sm:text-xs ${
                  isEmpty
                    ? 'text-slate-400 group-hover:text-slate-600'
                    : 'text-slate-800 group-hover:text-[#1D46B8]'
                }`}
              >
                {s.stage}
              </span>
            </div>

            {/* 渐进转化条（纯视觉比例条，配合右侧对齐指标列实现全阶统一排布） */}
            <div className="relative h-5 min-w-[28px] flex-1 overflow-hidden rounded-md bg-[#F1F5F9]">
              {!isEmpty && (
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${barPct}%` }}
                  transition={{ duration: 0.52, delay: idx * 0.045, ease: [0.22, 1, 0.36, 1] }}
                  className="h-full rounded-md shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                  style={{ background: `linear-gradient(90deg, ${from} 0%, ${to} 100%)` }}
                />
              )}
            </div>

            {/* 统一右对齐等宽指标列（数量 + 金额） */}
            <span
              className={`w-[30px] shrink-0 whitespace-nowrap text-right text-[10.5px] font-semibold tabular-nums sm:w-[36px] sm:text-[11px] ${
                isEmpty ? 'text-slate-400' : 'text-slate-700'
              }`}
            >
              {safeCount}个
            </span>
            <span
              className={`w-[54px] shrink-0 whitespace-nowrap text-right text-[11px] font-bold tabular-nums sm:w-[62px] sm:text-[11.5px] ${
                isEmpty ? 'text-slate-400 font-medium' : 'text-slate-900'
              }`}
            >
              ¥{amtText}万
            </span>

            {/* 右侧赢率权重徽标 */}
            <span
              className={`w-[38px] shrink-0 rounded-full py-0.5 text-center font-mono text-[10px] font-bold tabular-nums ring-1 ring-inset sm:w-[44px] sm:text-[10.5px] ${
                s.winRate >= 90
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                  : s.winRate >= 60
                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                  : 'bg-[#F8FAFC] text-slate-500 ring-[#E2E8F0]'
              }`}
            >
              {s.winRate}%
            </span>
          </button>
        );
      })}
    </div>
  );
};

export interface TrackerItem {
  id: string;
  label: string;
  status: 'emerald' | 'brand' | 'amber' | 'rose' | 'slate';
  detail?: string;
}

const TRACKER_TONE: Record<TrackerItem['status'], string> = {
  emerald: 'bg-[#0F8A5F]',
  brand: 'bg-[#2356D8]',
  amber: 'bg-[#D97706]',
  rose: 'bg-[#DC2626]',
  slate: 'bg-[#CBD5E1]',
};

/**
 * Tremor 风格高密状态追踪条（用于 SLA 健康度 / 交付及时率 / 回款履约日历条）
 */
export const TrackerStrip: React.FC<{
  items: TrackerItem[];
  height?: number;
  className?: string;
}> = ({ items, height = 24, className = '' }) => {
  const [hovered, setHovered] = useState<TrackerItem | null>(null);

  return (
    <div className={`relative ${className}`}>
      {hovered && (
        <div className="pointer-events-none absolute -top-9 right-0 z-20 flex max-w-full items-center gap-2 truncate rounded-lg border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_6px_18px_rgba(15,23,42,0.1)] backdrop-blur-md">
          <span className={`h-2 w-2 shrink-0 rounded-full ${TRACKER_TONE[hovered.status]}`} />
          <span className="truncate font-semibold text-slate-800">{hovered.label}</span>
          {hovered.detail && <span className="shrink-0 tabular-nums text-slate-500">{hovered.detail}</span>}
        </div>
      )}
      <div className="flex w-full items-center gap-[3px]" style={{ height }}>
        {items.map((it) => (
          <div
            key={it.id}
            onMouseEnter={() => setHovered(it)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => setHovered((prev) => (prev?.id === it.id ? null : it))}
            className={`h-full flex-1 cursor-pointer rounded-[3px] transition-all duration-150 hover:scale-y-110 hover:brightness-110 ${TRACKER_TONE[it.status]} ${
              hovered && hovered.id !== it.id ? 'opacity-50' : 'opacity-90'
            }`}
          />
        ))}
      </div>
    </div>
  );
};

export interface ScoreRadarItem {
  label: string;
  score: number;
}

/**
 * 2026 Retina 级居中五维评分雷达图（纯 SVG 精确坐标系，绝对居中零偏移、零裁切）
 */
export const ScoreRadar: React.FC<{
  items: ScoreRadarItem[];
  max?: number;
  benchmark?: number;
  className?: string;
}> = ({ items, max = 5, benchmark = 4.5, className = '' }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradId = `radar-${useId().replace(/:/g, '')}`;

  const cx = 170;
  const cy = 114;
  const radius = 74;
  const n = items.length || 5;

  const pt = (idx: number, ratio: number) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    return {
      x: cx + Math.cos(angle) * radius * ratio,
      y: cy + Math.sin(angle) * radius * ratio,
      angle,
    };
  };

  const polyPoints = (ratios: number[]) =>
    ratios
      .map((r, i) => {
        const p = pt(i, r);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');

  const rings = [1, 0.75, 0.5, 0.25];
  const benchRatio = Math.min(1, benchmark / max);
  const dataRatios = items.map((it) => Math.min(1, Math.max(0.08, it.score / max)));
  const hoveredItem = hoveredIdx !== null ? items[hoveredIdx] : null;

  return (
    <div className={`relative flex flex-col items-center ${className}`}>
      {hoveredItem && (
        <div className="pointer-events-none absolute right-2 top-0 z-20 flex items-center gap-2 rounded-lg border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_6px_18px_rgba(15,23,42,0.1)] backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-[#2356D8]" />
          <span className="font-semibold text-slate-800">{hoveredItem.label}</span>
          <span className="font-bold tabular-nums text-[#2356D8]">{hoveredItem.score.toFixed(2)}</span>
          <span className="text-[10px] text-slate-400">标杆 {benchmark}</span>
        </div>
      )}

      <svg
        viewBox="-14 0 368 226"
        className="h-[212px] w-full max-w-[340px] sm:h-[222px]"
        role="img"
        aria-label="五维服务满意度雷达图"
      >
        <defs>
          <radialGradient id={gradId} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#2356D8" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#4C7CF3" stopOpacity="0.10" />
          </radialGradient>
        </defs>

        {/* 4 层柔和蓝铂同心多边形 */}
        {rings.map((r, ri) => (
          <polygon
            key={r}
            points={polyPoints(Array(n).fill(r))}
            fill={ri % 2 === 0 ? 'rgba(35,86,216,0.03)' : 'rgba(248,250,252,0.85)'}
            stroke="#DCE3EE"
            strokeWidth="1"
            strokeDasharray={ri === 0 ? undefined : '2.5 2.5'}
          />
        ))}

        {/* 辐射坐标轴 */}
        {items.map((it, i) => {
          const outer = pt(i, 1);
          return (
            <line
              key={it.label}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke="#E2E8F0"
              strokeWidth="1"
            />
          );
        })}

        {/* 行业标杆虚线多边形 */}
        <polygon
          points={polyPoints(Array(n).fill(benchRatio))}
          fill="rgba(148,163,184,0.06)"
          stroke="#94A3B8"
          strokeWidth="1.4"
          strokeDasharray="4 3"
        />

        {/* 当前团队发光多边形 */}
        <motion.polygon
          initial={{ opacity: 0, scale: 0.72 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          style={{ transformOrigin: `${cx}px ${cy}px` }}
          points={polyPoints(dataRatios)}
          fill={`url(#${gradId})`}
          stroke="#2356D8"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />

        {/* 交互式顶点圆点与精确不裁切维度标签 */}
        {items.map((it, i) => {
          const p = pt(i, dataRatios[i]);
          const lbl = pt(i, 1.24);
          const isHovered = hoveredIdx === i;
          const anchor =
            Math.abs(lbl.x - cx) < 12 ? 'middle' : lbl.x > cx ? 'start' : 'end';
          const dy = lbl.y < cy - 50 ? -2 : lbl.y > cy + 50 ? 9 : 4;
          return (
            <g
              key={it.label}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => setHoveredIdx((prev) => (prev === i ? null : i))}
            >
              {isHovered && (
                <circle cx={p.x} cy={p.y} r="8" fill="#2356D8" fillOpacity="0.16" />
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 4.8 : 3.6}
                fill="#2356D8"
                stroke="#FFFFFF"
                strokeWidth="1.6"
              />
              <text
                x={lbl.x}
                y={lbl.y + dy}
                textAnchor={anchor}
                className={`text-[11px] font-semibold transition-colors ${
                  isHovered ? 'fill-[#2356D8]' : 'fill-slate-700'
                }`}
              >
                {it.label}
              </text>
            </g>
          );
        })}
      </svg>

      {/* 居中紧凑图例 */}
      <div className="flex items-center justify-center gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#2356D8]" />
          技服团队实绩
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-3 border-t-2 border-dashed border-slate-400" />
          行业标杆 ({benchmark})
        </span>
      </div>
    </div>
  );
};
