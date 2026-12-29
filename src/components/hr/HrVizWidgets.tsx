import React, { useId, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, CheckCircle2, FileSearch, Handshake, MessageSquare, UserCheck, Users } from 'lucide-react';
import { useViewport } from '@/hooks/useViewport';
import type { HrCandidateStage, HrRoleTrack } from '@/types/hr';

export interface DualRadarAxis {
  label: string;
  primary: number;
  secondary: number;
}

/**
 * Retina 级纯 SVG 双系列五维能力/画像对比雷达图：
 * - 绝对居中无裁切，无 Canvas 缩放发虚
 * - 支持实时滑块拖拽平滑形变与悬停差值浮层（当前 vs 标杆/均值）
 */
export const DualPortraitRadar: React.FC<{
  axes: DualRadarAxis[];
  primaryLabel?: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  height?: number;
  className?: string;
}> = ({
  axes,
  primaryLabel = '当前评分',
  secondaryLabel = '标杆画像',
  primaryColor = '#2356D8',
  secondaryColor = '#0F8A5F',
  height = 228,
  className = '',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const { isMobile } = useViewport();
  const gradId = `hr-radar-${useId().replace(/:/g, '')}`;
  const effectiveHeight = isMobile ? Math.min(height, 212) : height;

  const cx = 190;
  const cy = 116;
  const radius = 69;
  const n = Math.max(3, axes.length);

  const pt = (idx: number, ratio: number) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    return {
      x: cx + Math.cos(angle) * radius * ratio,
      y: cy + Math.sin(angle) * radius * ratio,
    };
  };

  const polyPoints = (ratios: number[]) =>
    ratios
      .map((r, i) => {
        const p = pt(i, Math.min(1, Math.max(0.08, r)));
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');

  const rings = [1, 0.75, 0.5, 0.25];
  const primaryRatios = axes.map((a) => a.primary / 100);
  const secondaryRatios = axes.map((a) => a.secondary / 100);
  const hoveredAxis = hoveredIdx !== null ? axes[hoveredIdx] : null;

  return (
    <div className={`relative flex w-full max-w-full flex-col items-center overflow-hidden rounded-xl oa-chart-dot-grid-subtle px-2 py-1.5 select-none ${className}`}>
      <svg
        viewBox="0 0 380 232"
        style={{ height: effectiveHeight }}
        className="w-full max-w-[380px] overflow-visible"
        role="group"
        aria-label="五维能力与画像对比雷达图"
      >
        <defs>
          <radialGradient id={gradId} cx="50%" cy="50%" r="58%">
            <stop offset="0%" stopColor={primaryColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0.08" />
          </radialGradient>
        </defs>

        {/* 同心五边形网格 */}
        {rings.map((r, ri) => (
          <polygon
            key={r}
            points={polyPoints(Array(n).fill(r))}
            fill={ri % 2 === 0 ? 'rgba(35,86,216,0.025)' : 'rgba(248,250,252,0.9)'}
            stroke="#DCE3EE"
            strokeWidth="1"
            strokeDasharray={ri === 0 ? undefined : '2.5 2.5'}
          />
        ))}

        {/* 精密刻度值（50 / 75，100 偏移至右上方避免与顶部顶点圆点碰撞） */}
        {[0.5, 0.75, 1].map((r) => (
          <text
            key={r}
            x={r === 1 ? cx + 9 : cx + 4}
            y={r === 1 ? cy - radius * r + 7 : cy - radius * r + 3}
            className="fill-slate-400/70 font-mono text-[8.5px] font-medium"
          >
            {Math.round(r * 100)}
          </text>
        ))}

        {/* 辐射轴线（悬停高亮光束） */}
        {axes.map((a, i) => {
          const outer = pt(i, 1);
          const isHovered = hoveredIdx === i;
          return (
            <line
              key={a.label}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={isHovered ? primaryColor : '#E2E8F0'}
              strokeWidth={isHovered ? '1.6' : '1'}
              strokeOpacity={isHovered ? 0.75 : 1}
            />
          );
        })}

        {/* 对比基准多边形（虚线） */}
        <polygon
          points={polyPoints(secondaryRatios)}
          fill={`${secondaryColor}12`}
          stroke={secondaryColor}
          strokeWidth="1.5"
          strokeDasharray="4 3"
          strokeLinejoin="round"
        />

        {/* 主数据发光多边形 */}
        <motion.polygon
          initial={{ opacity: 0, scale: 0.82 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.44, ease: [0.22, 1, 0.36, 1] }}
          style={{
            transformOrigin: `${cx}px ${cy}px`,
            filter: `drop-shadow(0 0 8px ${primaryColor}48)`,
          }}
          points={polyPoints(primaryRatios)}
          fill={`url(#${gradId})`}
          stroke={primaryColor}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />

        {/* 顶点与不裁切维度标签 */}
        {axes.map((a, i) => {
          const p = pt(i, Math.min(1, Math.max(0.08, primaryRatios[i])));
          const s = pt(i, Math.min(1, Math.max(0.08, secondaryRatios[i])));
          const lbl = pt(i, 1.27);
          const isHovered = hoveredIdx === i;
          const anchor =
            Math.abs(lbl.x - cx) < 14 ? 'middle' : lbl.x > cx ? 'start' : 'end';
          const dy = lbl.y < cy - 52 ? -3 : lbl.y > cy + 52 ? 10 : 4;

          return (
            <g
              key={a.label}
              className="cursor-pointer"
              tabIndex={0}
              role="group"
              aria-label={`${a.label}，${primaryLabel} ${a.primary}，${secondaryLabel} ${a.secondary}`}
              onFocus={() => setHoveredIdx(i)}
              onBlur={() => setHoveredIdx(null)}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => setHoveredIdx((prev) => (prev === i ? null : i))}
            >
              {/* 扩大顶点隐形交互热区，让悬停/点触切换差值更跟手 */}
              <circle cx={p.x} cy={p.y} r="18" fill="transparent" />
              <circle cx={s.x} cy={s.y} r="2.5" fill={secondaryColor} fillOpacity="0.85" />
              {isHovered && (
                <circle cx={p.x} cy={p.y} r="8.5" fill={primaryColor} fillOpacity="0.16" />
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 4.8 : 3.5}
                fill={primaryColor}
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
                {a.label}
              </text>
            </g>
          );
        })}
      </svg>

      {/* 固定高度底栏：默认居中图例，悬停/点触维度无缝切换为差值浮标（绝不遮挡任何轴标签） */}
      <div className="mt-1 flex min-h-[28px] max-w-full flex-wrap items-center justify-center px-1">
        {hoveredAxis ? (
          <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-[#DCE3EE] bg-[#F8FAFC] px-3 py-1 text-[11px] shadow-[0_2px_8px_rgba(15,23,42,0.06)]">
            <span className="font-semibold text-slate-800">{hoveredAxis.label}</span>
            <span className="font-bold tabular-nums" style={{ color: primaryColor }}>
              {hoveredAxis.primary}
            </span>
            <span className="text-slate-300">/</span>
            <span className="font-medium tabular-nums text-slate-500">
              {secondaryLabel.slice(0, 2)} {hoveredAxis.secondary}
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                hoveredAxis.primary >= hoveredAxis.secondary
                  ? 'bg-emerald-50 text-[#0F8A5F]'
                  : 'bg-amber-50 text-[#B45309]'
              }`}
            >
              {hoveredAxis.primary >= hoveredAxis.secondary ? '+' : ''}
              {hoveredAxis.primary - hoveredAxis.secondary}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: primaryColor }} />
              {primaryLabel}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-0.5 w-3.5 border-t-2 border-dashed"
                style={{ borderColor: secondaryColor }}
              />
              {secondaryLabel}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * 岗位序列 + 职级一体化精致徽章
 */
const TRACK_STYLE: Record<HrRoleTrack, string> = {
  销售序列: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/80',
  售前方案: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
  交付售后: 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80',
  技术开发: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
  商务职能: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
};

export const TrackLevelChip: React.FC<{
  track: HrRoleTrack;
  level?: string;
  compact?: boolean;
}> = ({ track, level, compact = false }) => (
  <span
    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md font-semibold ring-1 ring-inset ${
      TRACK_STYLE[track]
    } ${compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'}`}
  >
    <span>{track}</span>
    {level && (
      <>
        <span className="opacity-40">·</span>
        <span className="font-mono tabular-nums">{level}</span>
      </>
    )}
  </span>
);

/**
 * 招聘 6 阶行内矢量轨迹条（对标 PmpStepTrack 工艺）
 */
const RECRUIT_NODES: {
  key: HrCandidateStage;
  short: string;
  Icon: React.FC<{ className?: string }>;
}[] = [
  { key: '简历初筛', short: '初筛', Icon: FileSearch },
  { key: 'HR沟通', short: 'HR', Icon: MessageSquare },
  { key: '业务一面', short: '一面', Icon: Users },
  { key: '业务二面', short: '二面', Icon: UserCheck },
  { key: 'Offer待入职', short: 'Offer', Icon: Handshake },
  { key: '已入职', short: '入职', Icon: CheckCircle2 },
];

export const RecruitStageTrack: React.FC<{ stage: HrCandidateStage; compact?: boolean }> = ({
  stage,
  compact = false,
}) => {
  const isDoneAll = stage === '已入职';
  const curIdx = Math.max(
    0,
    RECRUIT_NODES.findIndex((n) => n.key === stage)
  );

  if (compact) {
    const activeNode = RECRUIT_NODES[curIdx] || RECRUIT_NODES[0];
    const ActiveIcon = activeNode.Icon;
    return (
      <div className="inline-flex items-center gap-1.5" aria-label={`招聘进度：${stage}`}>
        <span
          className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] font-semibold leading-none ${
            isDoneAll
              ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/90'
              : 'bg-[#2356D8] text-white'
          }`}
        >
          <ActiveIcon className="h-3 w-3 shrink-0" />
          <span>{stage}</span>
        </span>
        <span className="font-mono text-[10px] font-semibold text-slate-400 tabular-nums">
          {curIdx + 1}/{RECRUIT_NODES.length}
        </span>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center" aria-label={`招聘进度：${stage}`}>
      {RECRUIT_NODES.map((node, idx) => {
        const done = isDoneAll ? idx < RECRUIT_NODES.length - 1 : idx < curIdx;
        const active = isDoneAll ? idx === RECRUIT_NODES.length - 1 : idx === curIdx;
        const Icon = node.Icon;

        return (
          <React.Fragment key={node.key}>
            {idx > 0 && (
              <span
                className={`h-[1.5px] w-1.5 shrink-0 ${
                  done || active ? (isDoneAll ? 'bg-emerald-300' : 'bg-[#93B4FD]') : 'bg-[#E2E8F0]'
                }`}
              />
            )}
            {active ? (
              <span
                title={node.key}
                className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] font-semibold leading-none ${
                  isDoneAll
                    ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/90'
                    : 'bg-[#2356D8] text-white shadow-[0_1px_4px_rgba(35,86,216,0.28)]'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span>{node.short}</span>
              </span>
            ) : done ? (
              <span
                title={`${node.key}（已通过）`}
                className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/90"
              >
                <Check className="h-2.5 w-2.5 stroke-[2.8]" />
              </span>
            ) : (
              <span
                title={`${node.key}（待进入）`}
                className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#F8FAFC] text-slate-400 ring-1 ring-inset ring-[#E2E8F0]"
              >
                <Icon className="h-2.5 w-2.5" />
              </span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};
