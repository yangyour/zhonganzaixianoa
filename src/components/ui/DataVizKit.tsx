import React, { useId, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeSvgArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const sweep = Math.abs(endDeg - startDeg);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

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
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0.25, opacity: 0.6 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        style={{ filter: `drop-shadow(0 2px 4px ${color}42)` }}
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
                className="h-full cursor-pointer first:rounded-l-full last:rounded-r-full transition-all duration-150"
                style={{
                  background: `linear-gradient(90deg, ${seg.color}E0 0%, ${seg.color} 100%)`,
                  boxShadow:
                    hovered === seg.label ? `0 0 10px ${seg.color}66` : 'none',
                }}
              />
            );
          })}
        </div>

        <AnimatePresence>
          {hoveredSeg && (
            <motion.div
              key={hoveredSeg.label}
              initial={{ opacity: 0, y: 4, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 3, scale: 0.97 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none absolute -top-9 right-0 z-20 flex max-w-full items-center gap-1.5 truncate rounded-xl border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_10px_24px_rgba(15,23,42,0.11)] backdrop-blur-md sm:gap-2"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{
                  backgroundColor: hoveredSeg.color,
                  boxShadow: `0 0 6px ${hoveredSeg.color}80`,
                }}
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
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {showLegend && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] sm:gap-x-3">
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
                className={`inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-0.5 transition-all duration-150 ${
                  active
                    ? 'border-[#C7D8FE] bg-[#EEF3FF]/95 text-slate-900 shadow-[0_3px_10px_rgba(35,86,216,0.08)]'
                    : 'border-transparent bg-transparent text-slate-600 hover:border-[#E8EDF5] hover:bg-white/90'
                } ${dimmed ? 'opacity-40' : ''}`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: seg.color,
                    boxShadow: `0 0 ${active ? 7 : 4}px ${seg.color}70`,
                  }}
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
            boxShadow: fillPct > 4 ? `0 0 8px ${color}38` : 'none',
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

/**
 * EvilCharts 2026 发光单环仪表：
 * - >= 56px：270° 底部开口对称发光弧 + 渐变光泽 + 柔和光学微辉 + 末端精亮点（底部开口自然承接副标签，彻底告别死板灰圈与内虚线）
 * - < 56px：表格/微标紧凑 360° 极简发光环，确保行内数字清晰零裁切
 */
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
  const pct = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const cx = size / 2;
  const cy = size / 2;
  const r = (size - strokeWidth) / 2;
  const isOpenArc = size >= 56;
  const isLarge = size >= 72;
  const displayLabel = label ?? `${Math.round(pct)}%`;

  if (isOpenArc) {
    const startDeg = 135;
    const endDeg = 405;
    const sweepDeg = endDeg - startDeg;
    const trackPath = describeSvgArc(cx, cy, r, startDeg, endDeg);
    const tipDeg = startDeg + (pct / 100) * sweepDeg;
    const tipPt = polarToCartesian(cx, cy, r, tipDeg);

    return (
      <div
        className="relative inline-flex shrink-0 items-center justify-center"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={color} stopOpacity="0.72" />
              <stop offset="100%" stopColor={color} stopOpacity="1" />
            </linearGradient>
          </defs>
          <path
            d={trackPath}
            fill="none"
            stroke="#E8EDF5"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          {pct > 0 && (
            <motion.path
              d={trackPath}
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0.35 }}
              animate={{ pathLength: Math.max(0.015, pct / 100), opacity: 1 }}
              transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
              style={{ filter: `drop-shadow(0 0 ${isLarge ? 5 : 3.5}px ${color}55)` }}
            />
          )}
          {pct >= 4 && (
            <motion.circle
              cx={tipPt.x}
              cy={tipPt.y}
              r={Math.max(1.8, strokeWidth * 0.34)}
              fill="#FFFFFF"
              stroke={color}
              strokeWidth={1.5}
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.45, duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            />
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            className={`font-bold leading-none tracking-tight tabular-nums text-slate-900 ${
              isLarge
                ? displayLabel.length >= 5
                  ? 'text-[14px]'
                  : 'text-[16px]'
                : displayLabel.length >= 5
                ? 'text-[11.5px]'
                : 'text-[13px]'
            }`}
          >
            {displayLabel}
          </span>
          {subLabel && (
            <span className="mt-1 max-w-[82%] truncate text-[9.5px] font-medium leading-none text-slate-400">
              {subLabel}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={color} stopOpacity="0.72" />
            <stop offset="100%" stopColor={color} stopOpacity="1" />
          </linearGradient>
        </defs>
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="#E8EDF5"
          strokeWidth={strokeWidth}
        />
        {pct > 0 && (
          <motion.circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            initial={{ pathLength: 0, opacity: 0.35 }}
            animate={{ pathLength: Math.max(0.02, pct / 100), opacity: 1 }}
            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            style={{ filter: `drop-shadow(0 0 2.5px ${color}42)` }}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          className={`font-bold leading-none tabular-nums text-slate-900 ${
            size <= 38 ? 'text-[9.5px]' : 'text-[10.5px]'
          }`}
        >
          {displayLabel}
        </span>
      </div>
    </div>
  );
};

export interface RadialClusterItem {
  id: string;
  label: string;
  /** 0–100 弧线占比进度 */
  value: number;
  /** 格式化主读数（如 23%、6.8%、112%） */
  displayValue?: string;
  /** 辅助上下文标签（如 金额比、8/13、¥45.7万） */
  subLabel?: string;
  /** 中心短标题（省略时自动去除末尾“率”字以防内环拥挤） */
  shortLabel?: string;
  color: string;
  /** 设为默认中心焦点项 */
  isPrimary?: boolean;
}

interface GlowingRadialClusterProps {
  items: RadialClusterItem[];
  size?: number;
  showDotGrid?: boolean;
  className?: string;
}

/**
 * EvilCharts 2026 点阵发光径向多环集群（270° 嵌套发光弧 + 中心动态焦点读数 + 磨砂浮卡图例双向联动）
 */
export const GlowingRadialCluster: React.FC<GlowingRadialClusterProps> = ({
  items,
  size = 162,
  showDotGrid = true,
  className = '',
}) => {
  const rawId = useId();
  const uid = `grc-${rawId.replace(/:/g, '')}`;
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  React.useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (typeof w === 'number' && w > 0) setContainerWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const defaultIdx = React.useMemo(() => {
    const primary = items.findIndex((it) => it.isPrimary);
    if (primary >= 0) return primary;
    if (!items.length) return 0;
    let best = 0;
    items.forEach((it, idx) => {
      if ((it.value || 0) > (items[best]?.value || 0)) best = idx;
    });
    return best;
  }, [items]);

  const activeIdx = hoveredIdx ?? pinnedIdx;
  const focusItem = items[activeIdx ?? defaultIdx] ?? items[0];

  // 容器宽度自适应：在紧凑卡片中自动微缩环径留足图例文字宽度，超窄屏自动优雅堆叠
  const isStacked = containerWidth !== null && containerWidth < 330;
  const effectiveSize =
    containerWidth !== null && !isStacked && containerWidth < 410
      ? Math.min(size, 140)
      : size;

  const cx = effectiveSize / 2;
  const cy = effectiveSize / 2;
  const count = Math.max(1, items.length);
  const strokeW = count >= 4 ? 7.5 : effectiveSize <= 144 ? 8.5 : 9.5;
  const ringGap = count >= 4 ? 5 : effectiveSize <= 144 ? 5.5 : 6.5;
  const outerR = effectiveSize / 2 - strokeW / 2 - 5;

  const focusDisplay = focusItem
    ? focusItem.displayValue ?? `${Math.round(focusItem.value)}%`
    : '0%';
  const focusShort = focusItem
    ? focusItem.shortLabel ?? focusItem.label.replace(/率$/, '')
    : '';

  return (
    <div
      ref={hostRef}
      className={`relative rounded-xl ${
        showDotGrid ? 'oa-chart-dot-grid px-2.5 py-2 sm:px-3 sm:py-2.5' : ''
      } ${className}`}
    >
      {/* 磨砂玻璃悬浮读数卡（仅悬浮弧线/条目时柔和浮现） */}
      <AnimatePresence>
        {hoveredIdx !== null && items[hoveredIdx] && (
          <motion.div
            key={items[hoveredIdx].id}
            initial={{ opacity: 0, y: 4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute right-2 top-1.5 z-20 hidden items-center gap-2 rounded-xl border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_10px_26px_rgba(15,23,42,0.11)] backdrop-blur-md sm:flex"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: items[hoveredIdx].color,
                boxShadow: `0 0 7px ${items[hoveredIdx].color}88`,
              }}
            />
            <span className="font-semibold text-slate-700">{items[hoveredIdx].label}</span>
            <span
              className="font-bold tabular-nums"
              style={{ color: items[hoveredIdx].color }}
            >
              {items[hoveredIdx].displayValue ?? `${Math.round(items[hoveredIdx].value)}%`}
            </span>
            {items[hoveredIdx].subLabel && (
              <span className="border-l border-[#E2E8F0] pl-1.5 tabular-nums text-slate-400">
                {items[hoveredIdx].subLabel}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className={`flex ${
          isStacked
            ? 'flex-col items-center gap-3.5'
            : 'flex-row items-center gap-3.5 sm:gap-4'
        }`}
      >
        {/* 左侧：270° 嵌套发光径向多环 */}
        <div
          className="relative shrink-0"
          style={{ width: effectiveSize, height: effectiveSize }}
        >
          <svg
            width={effectiveSize}
            height={effectiveSize}
            viewBox={`0 0 ${effectiveSize} ${effectiveSize}`}
            className="overflow-visible"
          >
            <defs>
              {items.map((item, idx) => (
                <linearGradient
                  key={item.id}
                  id={`${uid}-g-${idx}`}
                  x1="0%"
                  y1="0%"
                  x2="100%"
                  y2="100%"
                >
                  <stop offset="0%" stopColor={item.color} stopOpacity="0.74" />
                  <stop offset="100%" stopColor={item.color} stopOpacity="1" />
                </linearGradient>
              ))}
            </defs>

            {items.map((item, idx) => {
              const r = Math.max(22, outerR - idx * (strokeW + ringGap));
              const pct = Number.isFinite(item.value)
                ? Math.min(100, Math.max(0, item.value))
                : 0;
              const pathD = describeSvgArc(cx, cy, r, -90, 180);
              const isHi = activeIdx === idx;
              const isDim = activeIdx !== null && activeIdx !== idx;
              const tipAngle = -90 + (pct / 100) * 270;
              const tipPt = polarToCartesian(cx, cy, r, tipAngle);

              return (
                <g
                  key={item.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setPinnedIdx((prev) => (prev === idx ? null : idx))}
                >
                  {/* 透明加宽命中区，让鼠标更易精准捕捉细弧 */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={strokeW + 5}
                    strokeLinecap="round"
                  />
                  {/* 底轨 */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke="#E2E8F0"
                    strokeOpacity={isDim ? 0.45 : 0.78}
                    strokeWidth={strokeW}
                    strokeLinecap="round"
                    style={{ transition: 'stroke-opacity 180ms ease' }}
                  />
                  {/* 发光进度弧 */}
                  {pct > 0 && (
                    <motion.path
                      d={pathD}
                      fill="none"
                      stroke={`url(#${uid}-g-${idx})`}
                      strokeWidth={isHi ? strokeW + 1.2 : strokeW}
                      strokeLinecap="round"
                      initial={{ pathLength: 0, opacity: 0.3 }}
                      animate={{
                        pathLength: Math.max(0.018, pct / 100),
                        opacity: isDim ? 0.24 : 1,
                      }}
                      transition={{
                        pathLength: {
                          duration: 0.78,
                          delay: idx * 0.08,
                          ease: [0.22, 1, 0.36, 1],
                        },
                        opacity: { duration: 0.18 },
                      }}
                      style={{
                        filter: isHi
                          ? `drop-shadow(0 0 9px ${item.color}99)`
                          : isDim
                          ? 'none'
                          : `drop-shadow(0 0 5px ${item.color}5E)`,
                        transition: 'filter 180ms ease, stroke-width 180ms ease',
                      }}
                    />
                  )}
                  {/* 悬浮高光端点微珠 */}
                  {isHi && pct >= 3 && (
                    <circle
                      cx={tipPt.x}
                      cy={tipPt.y}
                      r={strokeW * 0.34}
                      fill="#FFFFFF"
                      stroke={item.color}
                      strokeWidth={1.8}
                      className="pointer-events-none"
                    />
                  )}
                </g>
              );
            })}
          </svg>

          {/* 中心动态指标焦点 */}
          {focusItem && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2.5 text-center">
              <span
                className={`font-bold leading-none tracking-tight tabular-nums transition-colors duration-150 ${
                  focusDisplay.length >= 5
                    ? 'text-[14px]'
                    : effectiveSize <= 144
                    ? 'text-[16.5px]'
                    : 'text-[19px]'
                }`}
                style={{ color: activeIdx !== null ? focusItem.color : '#0F172A' }}
              >
                {focusDisplay}
              </span>
              <span className="mt-1 max-w-[70px] truncate text-[10px] font-medium text-slate-500">
                {focusShort}
              </span>
            </div>
          )}
        </div>

        {/* 右侧：双行清晰层级磨砂浮卡图例（零截断） */}
        <div className="w-full min-w-0 flex-1 space-y-1.5">
          {items.map((item, idx) => {
            const isHi = activeIdx === idx;
            const isDim = activeIdx !== null && activeIdx !== idx;
            const valText = item.displayValue ?? `${Math.round(item.value)}%`;

            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setPinnedIdx((prev) => (prev === idx ? null : idx))}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left backdrop-blur-sm transition-all duration-150 ${
                  isHi
                    ? 'border-[#C7D8FE] bg-white shadow-[0_6px_18px_rgba(35,86,216,0.09)]'
                    : 'border-[#E6ECF5] bg-white/90 hover:border-[#CBD5E1] hover:bg-white'
                } ${isDim ? 'opacity-40' : 'opacity-100'}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full transition-transform duration-150 ${
                      isHi ? 'scale-125' : ''
                    }`}
                    style={{
                      backgroundColor: item.color,
                      boxShadow: `0 0 ${isHi ? 9 : 6}px ${item.color}80`,
                    }}
                  />
                  <span className="min-w-0">
                    <span
                      className={`block truncate text-xs font-semibold leading-tight transition-colors ${
                        isHi ? 'text-slate-950' : 'text-slate-800'
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.subLabel && (
                      <span className="mt-0.5 block truncate text-[10.5px] font-medium leading-tight tabular-nums text-slate-400">
                        {item.subLabel}
                      </span>
                    )}
                  </span>
                </span>
                <span
                  className="shrink-0 text-sm font-bold leading-none tabular-nums"
                  style={{ color: item.color }}
                >
                  {valText}
                </span>
              </button>
            );
          })}
        </div>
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
 * EvilCharts 2026 点阵发光阶梯商机转化漏斗：
 * - 极细点阵画布 + 渐进发光比例条 + 等宽数值列 + 悬浮磨砂玻璃透视浮层（加权预测金额 & 占总盘比）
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
  const totalAmt = stages.reduce((sum, s) => sum + Math.max(0, Number.isFinite(s.amountWan) ? s.amountWan : 0), 0);
  const hoveredStage = hovered ? stages.find((s) => s.stage === hovered) : null;
  const hoveredWeighted = hoveredStage
    ? Number(((Math.max(0, hoveredStage.amountWan) * hoveredStage.winRate) / 100).toFixed(1))
    : 0;
  const hoveredShare =
    hoveredStage && totalAmt > 0
      ? ((Math.max(0, hoveredStage.amountWan) / totalAmt) * 100).toFixed(1)
      : '0.0';

  return (
    <div className={`relative oa-chart-dot-grid-subtle rounded-xl p-1.5 sm:p-2 ${className}`}>
      <AnimatePresence>
        {hoveredStage && (
          <motion.div
            key={hoveredStage.stage}
            initial={{ opacity: 0, y: 4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute -top-8 right-1.5 z-20 hidden items-center gap-2 rounded-xl border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_10px_24px_rgba(15,23,42,0.11)] backdrop-blur-md sm:flex"
          >
            <span className="font-semibold text-slate-800">{hoveredStage.stage}</span>
            <span className="tabular-nums text-slate-500">
              加权 <strong className="text-[#2356D8]">¥{hoveredWeighted}万</strong>
            </span>
            <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8]">
              占总盘 {hoveredShare}%
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-1.5">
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
          const isHovered = hovered === s.stage;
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
              className={`group flex min-h-[38px] w-full items-center gap-1.5 rounded-xl border px-2 py-1 text-left backdrop-blur-sm transition-all duration-150 sm:gap-2.5 sm:px-2.5 ${
                onSelect ? 'cursor-pointer' : 'cursor-default'
              } ${
                isActive || isHovered
                  ? 'border-[#C7D8FE] bg-white shadow-[0_5px_16px_rgba(35,86,216,0.08)]'
                  : 'border-transparent bg-white/85 hover:border-[#DCE3EE] hover:bg-white'
              } ${isDimmed ? 'opacity-40' : 'opacity-100'}`}
            >
              {/* 阶段序号与名称 */}
              <div className="flex w-[68px] shrink-0 items-center gap-1 sm:w-[84px] sm:gap-1.5">
                <span
                  className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold text-white"
                  style={{
                    background: isEmpty
                      ? '#CBD5E1'
                      : `linear-gradient(135deg, ${from}, ${to})`,
                    boxShadow: isEmpty ? 'none' : `0 2px 6px ${to}48`,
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

              {/* 发光渐进转化条 */}
              <div className="relative h-5 min-w-[28px] flex-1 overflow-hidden rounded-lg bg-[#EDF2F7]/90">
                {!isEmpty && (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${barPct}%` }}
                    transition={{ duration: 0.54, delay: idx * 0.045, ease: [0.22, 1, 0.36, 1] }}
                    className="h-full rounded-lg transition-shadow duration-150"
                    style={{
                      background: `linear-gradient(90deg, ${from} 0%, ${to} 100%)`,
                      boxShadow:
                        isHovered || isActive
                          ? `0 0 12px ${to}66, inset 0 1px 0 rgba(255,255,255,0.28)`
                          : `inset 0 1px 0 rgba(255,255,255,0.22)`,
                    }}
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
    </div>
  );
};

export interface TrackerItem {
  id: string;
  label: string;
  status: 'emerald' | 'brand' | 'amber' | 'rose' | 'slate';
  detail?: string;
}

const TRACKER_HEX: Record<TrackerItem['status'], string> = {
  emerald: '#0F8A5F',
  brand: '#2356D8',
  amber: '#D97706',
  rose: '#DC2626',
  slate: '#CBD5E1',
};

/**
 * EvilCharts 2026 微光状态追踪条（柔和光学渐变胶囊 + 弹簧磨砂悬浮透视）
 */
export const TrackerStrip: React.FC<{
  items: TrackerItem[];
  height?: number;
  className?: string;
}> = ({ items, height = 24, className = '' }) => {
  const [hovered, setHovered] = useState<TrackerItem | null>(null);

  return (
    <div className={`relative ${className}`}>
      <AnimatePresence>
        {hovered && (
          <motion.div
            key={hovered.id}
            initial={{ opacity: 0, y: 4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute -top-9 right-0 z-20 flex max-w-full items-center gap-2 truncate rounded-xl border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_10px_24px_rgba(15,23,42,0.11)] backdrop-blur-md"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: TRACKER_HEX[hovered.status],
                boxShadow: `0 0 6px ${TRACKER_HEX[hovered.status]}80`,
              }}
            />
            <span className="truncate font-semibold text-slate-800">{hovered.label}</span>
            {hovered.detail && (
              <span className="shrink-0 tabular-nums text-slate-500">{hovered.detail}</span>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex w-full items-center gap-[3.5px]" style={{ height }}>
        {items.map((it) => {
          const hex = TRACKER_HEX[it.status];
          const isHi = hovered?.id === it.id;
          const isDim = hovered !== null && !isHi;
          return (
            <div
              key={it.id}
              onMouseEnter={() => setHovered(it)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => setHovered((prev) => (prev?.id === it.id ? null : it))}
              className={`h-full flex-1 cursor-pointer rounded-[4px] transition-all duration-150 ${
                isHi ? 'scale-y-110' : ''
              } ${isDim ? 'opacity-35' : 'opacity-95'}`}
              style={{
                background: `linear-gradient(180deg, ${hex}D4 0%, ${hex} 100%)`,
                boxShadow: isHi ? `0 0 10px ${hex}70` : `0 1px 2px ${hex}24`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
};

export interface ScoreRadarItem {
  label: string;
  score: number;
}

/**
 * EvilCharts 2026 点阵发光五维评分雷达图：
 * - 极细点阵画布 + 发光多边形描边 + 悬停轴线光束高亮 + 顶点脉冲光环 + 磨砂差值浮标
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
  const hoveredDelta = hoveredItem ? Number((hoveredItem.score - benchmark).toFixed(2)) : 0;

  return (
    <div
      className={`relative flex flex-col items-center rounded-xl oa-chart-dot-grid-subtle px-2 py-1.5 ${className}`}
    >
      <AnimatePresence>
        {hoveredItem && (
          <motion.div
            key={hoveredItem.label}
            initial={{ opacity: 0, y: 4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute right-2 top-1.5 z-20 flex items-center gap-2 rounded-xl border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_10px_24px_rgba(15,23,42,0.12)] backdrop-blur-md"
          >
            <span
              className="h-2 w-2 rounded-full bg-[#2356D8]"
              style={{ boxShadow: '0 0 6px rgba(35,86,216,0.75)' }}
            />
            <span className="font-semibold text-slate-800">{hoveredItem.label}</span>
            <span className="font-bold tabular-nums text-[#2356D8]">
              {hoveredItem.score.toFixed(2)}
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                hoveredDelta >= 0
                  ? 'bg-emerald-50 text-[#0F8A5F]'
                  : 'bg-amber-50 text-[#B45309]'
              }`}
            >
              {hoveredDelta >= 0 ? '+' : ''}
              {hoveredDelta.toFixed(2)}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <svg
        viewBox="-14 0 368 226"
        className="h-[212px] w-full max-w-[340px] overflow-visible sm:h-[222px]"
        role="img"
        aria-label="五维服务满意度雷达图"
      >
        <defs>
          <radialGradient id={gradId} cx="50%" cy="50%" r="58%">
            <stop offset="0%" stopColor="#2356D8" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#4C7CF3" stopOpacity="0.08" />
          </radialGradient>
        </defs>

        {/* 4 层柔和蓝铂同心多边形 */}
        {rings.map((r, ri) => (
          <polygon
            key={r}
            points={polyPoints(Array(n).fill(r))}
            fill={ri % 2 === 0 ? 'rgba(255,255,255,0.72)' : 'rgba(248,250,252,0.82)'}
            stroke="#DCE3EE"
            strokeWidth="1"
            strokeDasharray={ri === 0 ? undefined : '2.5 2.5'}
          />
        ))}

        {/* 精密刻度标尺（外圈刻度右移避让顶部顶点圆点） */}
        {[0.5, 1].map((r) => (
          <text
            key={r}
            x={cx + (r === 1 ? 11 : 6)}
            y={cy - radius * r + (r === 1 ? 9 : 3)}
            className="fill-slate-400/75 font-mono text-[8.5px] font-medium"
          >
            {(max * r).toFixed(r === 1 ? 0 : 1)}
          </text>
        ))}

        {/* 辐射坐标轴（悬停轴线发光高亮） */}
        {items.map((it, i) => {
          const outer = pt(i, 1);
          const isHovered = hoveredIdx === i;
          return (
            <line
              key={it.label}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={isHovered ? '#2356D8' : '#E2E8F0'}
              strokeWidth={isHovered ? '1.7' : '1'}
              strokeOpacity={isHovered ? 0.72 : 1}
              style={{ transition: 'stroke 160ms ease, stroke-width 160ms ease' }}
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

        {/* 当前团队光学发光多边形 */}
        <motion.polygon
          initial={{ opacity: 0, scale: 0.72 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.56, ease: [0.22, 1, 0.36, 1] }}
          style={{
            transformOrigin: `${cx}px ${cy}px`,
            filter: 'drop-shadow(0 0 8px rgba(35, 86, 216, 0.36))',
          }}
          points={polyPoints(dataRatios)}
          fill={`url(#${gradId})`}
          stroke="#2356D8"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />

        {/* 交互式发光顶点与精确不裁切维度标签 */}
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
              <circle cx={p.x} cy={p.y} r="16" fill="transparent" />
              {isHovered && (
                <circle cx={p.x} cy={p.y} r="9.5" fill="#2356D8" fillOpacity="0.18" />
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 5 : 3.8}
                fill="#2356D8"
                stroke="#FFFFFF"
                strokeWidth="1.7"
                style={{
                  filter: isHovered ? 'drop-shadow(0 0 6px rgba(35,86,216,0.75))' : 'none',
                }}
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
          <span
            className="h-2 w-2 rounded-full bg-[#2356D8]"
            style={{ boxShadow: '0 0 6px rgba(35,86,216,0.7)' }}
          />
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
