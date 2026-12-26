import React, { useId, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Award } from 'lucide-react';
import { AvatarChip } from '@/components/ui/StripeKit';
import type { AnnualGrowthRecord, HrPayrollSlip, HrPerformanceGrade } from '@/types/hr';
import type { EmployeeTalentRoiRow } from '@/utils/hrAiEngine';

/* ============================================================================
 * 1. 组织人效四象限气泡散点图（年化人力成本 × 关联业务产出 + 团队均效斜率线）
 * ========================================================================== */
const QUAD_COLOR: Record<
  EmployeeTalentRoiRow['quadrant'],
  { fill: string; light: string; badge: string }
> = {
  高产领航标杆: {
    fill: '#0F8A5F',
    light: '#34D399',
    badge: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
  },
  高产低薪洼地: {
    fill: '#D97706',
    light: '#FBBF24',
    badge: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
  },
  新锐蓄力成长: {
    fill: '#2356D8',
    light: '#60A5FA',
    badge: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
  },
  高薪低效关注: {
    fill: '#DC2626',
    light: '#F87171',
    badge: 'bg-rose-50 text-[#BE123C] ring-rose-200/80',
  },
};

export const TalentRoiQuadrantChart: React.FC<{
  rows: EmployeeTalentRoiRow[];
  activeQuadrant: string;
  onSelectEmployee: (empId: string) => void;
}> = ({ rows, activeQuadrant, onSelectEmployee }) => {
  const uid = useId().replace(/:/g, '');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const W = 880;
  const H = 282;
  const pad = { left: 58, right: 24, top: 20, bottom: 38 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { minX, maxX, minY, maxY, avgX, avgY, avgRoi } = useMemo(() => {
    if (rows.length === 0) {
      return { minX: 10, maxX: 60, minY: 50, maxY: 500, avgX: 35, avgY: 250, avgRoi: 7 };
    }
    const xs = rows.map((r) => r.annualCostWan);
    const ys = rows.map((r) => r.attributedOutputWan);
    const aX = xs.reduce((s, v) => s + v, 0) / xs.length;
    const aY = ys.reduce((s, v) => s + v, 0) / ys.length;
    return {
      minX: Math.max(0, Math.floor(Math.min(...xs) * 0.7)),
      maxX: Math.ceil(Math.max(...xs) * 1.15),
      minY: Math.max(0, Math.floor(Math.min(...ys) * 0.45)),
      maxY: Math.ceil(Math.max(...ys) * 1.16),
      avgX: aX,
      avgY: aY,
      avgRoi: Number((aY / Math.max(1, aX)).toFixed(1)),
    };
  }, [rows]);

  const toX = (v: number) =>
    pad.left + ((v - minX) / Math.max(1, maxX - minX)) * plotW;
  const toY = (v: number) =>
    pad.top + plotH - ((v - minY) / Math.max(1, maxY - minY)) * plotH;

  const midX = toX(avgX);
  const midY = toY(avgY);

  // 团队均效斜率参考线（y = avgRoi * x）在图区内的裁剪端点
  const slopeLine = useMemo(() => {
    const x1 = Math.max(minX, minY / Math.max(0.5, avgRoi));
    const y1 = x1 * avgRoi;
    const x2 = Math.min(maxX, maxY / Math.max(0.5, avgRoi));
    const y2 = x2 * avgRoi;
    if (x2 <= x1) return null;
    return { x1: toX(x1), y1: toY(y1), x2: toX(x2), y2: toY(y2) };
  }, [minX, maxX, minY, maxY, avgRoi]);

  const positionedNodes = useMemo(() => {
    const nodes = rows.map((r) => {
      const radius = Math.max(11, Math.min(18, 7.5 + r.roiMultiple * 1.05));
      return {
        row: r,
        radius,
        cx: toX(r.annualCostWan),
        cy: toY(r.attributedOutputWan),
      };
    });

    for (let iter = 0; iter < 7; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const dx = b.cx - a.cx;
          const dy = b.cy - a.cy;
          const dist = Math.hypot(dx, dy) || 0.1;
          const minDist = a.radius + b.radius + 16;
          if (dist < minDist) {
            const push = (minDist - dist) / 2;
            const ux = dx / dist;
            const uy = dy / dist;
            a.cx = Math.max(
              pad.left + a.radius + 12,
              Math.min(pad.left + plotW - a.radius - 12, a.cx - ux * push)
            );
            a.cy = Math.max(
              pad.top + a.radius + 26,
              Math.min(pad.top + plotH - a.radius - 26, a.cy - uy * push)
            );
            b.cx = Math.max(
              pad.left + b.radius + 12,
              Math.min(pad.left + plotW - b.radius - 12, b.cx + ux * push)
            );
            b.cy = Math.max(
              pad.top + b.radius + 26,
              Math.min(pad.top + plotH - b.radius - 26, b.cy + uy * push)
            );
          }
        }
      }
    }

    return nodes.map((n, i) => {
      const nearCrosshairY = Math.abs(n.cy - midY) < 13;
      const rightEdge = n.cx > pad.left + plotW - 82;
      const hasRightNeighbor = nodes.some(
        (o, oi) =>
          oi !== i && o.cx > n.cx && o.cx - n.cx < 72 && Math.abs(o.cy - n.cy) < 18
      );
      let lblX = n.cx + n.radius + 6;
      let lblY = nearCrosshairY ? (n.cy < midY ? n.cy - 4 : n.cy + 10) : n.cy + 3.5;
      let anchor: 'start' | 'end' | 'middle' = 'start';

      if (rightEdge || hasRightNeighbor) {
        const hasLeftNeighbor = nodes.some(
          (o, oi) =>
            oi !== i && o.cx < n.cx && n.cx - o.cx < 72 && Math.abs(o.cy - n.cy) < 18
        );
        if (!hasLeftNeighbor && n.cx > pad.left + 72) {
          lblX = n.cx - n.radius - 6;
          anchor = 'end';
        } else {
          lblX = n.cx;
          lblY = n.cy - n.radius - 6;
          anchor = 'middle';
        }
      }
      return { ...n, lblX, lblY, anchor };
    });
  }, [rows, minX, maxX, minY, maxY, midY, pad.left, pad.top, plotW, plotH]);

  const hoveredRow = rows.find((r) => r.empId === hoveredId) || null;

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-semibold text-slate-800">
          <span>人效四象限分布图（成本 × 产出）</span>
          <span className="rounded-full bg-[#F8FAFC] px-2 py-0.5 font-mono text-[10.5px] font-medium text-slate-500 ring-1 ring-inset ring-[#E2E8F0] tabular-nums">
            均效斜率 {avgRoi}x · 均值 ¥{avgX.toFixed(1)}万 / ¥{avgY.toFixed(0)}万
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          {(['高产低薪洼地', '高产领航标杆', '新锐蓄力成长', '高薪低效关注'] as const).map(
            (q) => (
              <span key={q} className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: QUAD_COLOR[q].fill }}
                />
                {q}
              </span>
            )
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none overflow-visible"
        role="img"
        aria-label="组织人效四象限散点图"
      >
        <defs>
          {(Object.keys(QUAD_COLOR) as EmployeeTalentRoiRow['quadrant'][]).map((q, qi) => (
            <radialGradient key={q} id={`${uid}-q${qi}`} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor={QUAD_COLOR[q].light} />
              <stop offset="100%" stopColor={QUAD_COLOR[q].fill} />
            </radialGradient>
          ))}
        </defs>

        {/* 四象限克制语义底色 */}
        <rect
          x={pad.left}
          y={pad.top}
          width={Math.max(0, midX - pad.left)}
          height={Math.max(0, midY - pad.top)}
          fill="rgba(217,119,6,0.045)"
          rx="4"
        />
        <rect
          x={midX}
          y={pad.top}
          width={Math.max(0, pad.left + plotW - midX)}
          height={Math.max(0, midY - pad.top)}
          fill="rgba(15,138,95,0.045)"
          rx="4"
        />
        <rect
          x={pad.left}
          y={midY}
          width={Math.max(0, midX - pad.left)}
          height={Math.max(0, pad.top + plotH - midY)}
          fill="rgba(248,250,252,0.75)"
          rx="4"
        />
        <rect
          x={midX}
          y={midY}
          width={Math.max(0, pad.left + plotW - midX)}
          height={Math.max(0, pad.top + plotH - midY)}
          fill="rgba(220,38,38,0.035)"
          rx="4"
        />

        {/* 外框与均效对角线 + 均值十字虚线 */}
        <rect
          x={pad.left}
          y={pad.top}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="#DCE3EE"
          strokeWidth="1"
          rx="6"
        />
        {slopeLine && (
          <line
            x1={slopeLine.x1}
            y1={slopeLine.y1}
            x2={slopeLine.x2}
            y2={slopeLine.y2}
            stroke="#2356D8"
            strokeOpacity="0.2"
            strokeWidth="1.2"
            strokeDasharray="3 5"
          />
        )}
        <line
          x1={midX}
          y1={pad.top}
          x2={midX}
          y2={pad.top + plotH}
          stroke="#94A3B8"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <line
          x1={pad.left}
          y1={midY}
          x2={pad.left + plotW}
          y2={midY}
          stroke="#94A3B8"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        {/* 磨砂胶囊四象限角标 */}
        <g transform={`translate(${pad.left + 8}, ${pad.top + 8})`}>
          <rect width="128" height="19" rx="9.5" fill="#FEF3C7" fillOpacity="0.88" />
          <text x="64" y="13" textAnchor="middle" className="fill-[#B45309] text-[10px] font-semibold">
            高产低薪洼地 · 优先激励
          </text>
        </g>
        <g transform={`translate(${pad.left + plotW - 92}, ${pad.top + 8})`}>
          <rect width="84" height="19" rx="9.5" fill="#D1FAE5" fillOpacity="0.88" />
          <text x="42" y="13" textAnchor="middle" className="fill-[#0F8A5F] text-[10px] font-semibold">
            高产领航标杆
          </text>
        </g>
        <g transform={`translate(${pad.left + 8}, ${pad.top + plotH - 27})`}>
          <rect width="82" height="19" rx="9.5" fill="#F1F5F9" fillOpacity="0.92" />
          <text x="41" y="13" textAnchor="middle" className="fill-slate-500 text-[10px] font-medium">
            新锐蓄力成长
          </text>
        </g>
        <g transform={`translate(${pad.left + plotW - 92}, ${pad.top + plotH - 27})`}>
          <rect width="84" height="19" rx="9.5" fill="#FFE4E6" fillOpacity="0.88" />
          <text x="42" y="13" textAnchor="middle" className="fill-[#BE123C] text-[10px] font-semibold">
            效能激活关注
          </text>
        </g>

        {/* 坐标轴刻度 */}
        {[minY, Math.round(avgY), maxY].map((yv) => (
          <text
            key={yv}
            x={pad.left - 8}
            y={toY(yv) + 3.5}
            textAnchor="end"
            className="fill-slate-400 font-mono text-[10px]"
          >
            {yv}万
          </text>
        ))}
        {[minX, Math.round(avgX), maxX].map((xv) => (
          <text
            key={xv}
            x={toX(xv)}
            y={pad.top + plotH + 16}
            textAnchor="middle"
            className="fill-slate-400 font-mono text-[10px]"
          >
            ¥{xv}万
          </text>
        ))}
        <text
          x={pad.left + plotW / 2}
          y={H - 4}
          textAnchor="middle"
          className="fill-slate-500 text-[10.5px] font-medium"
        >
          年化人力综合成本（万元） →
        </text>

        {/* 员工立体光泽气泡节点 */}
        {positionedNodes.map(({ row: r, cx, cy, radius, lblX, lblY, anchor }, idx) => {
          const quadKeys = Object.keys(QUAD_COLOR) as EmployeeTalentRoiRow['quadrant'][];
          const qIdx = quadKeys.indexOf(r.quadrant);
          const col = QUAD_COLOR[r.quadrant];
          const isHovered = hoveredId === r.empId;
          const isDimmed =
            (activeQuadrant !== '全部' && r.quadrant !== activeQuadrant) ||
            (hoveredId !== null && !isHovered);

          return (
            <g
              key={r.empId}
              className="cursor-pointer transition-opacity duration-150"
              style={{ opacity: isDimmed ? 0.22 : 1 }}
              onMouseEnter={() => setHoveredId(r.empId)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => onSelectEmployee(r.empId)}
            >
              {isHovered && (
                <circle cx={cx} cy={cy} r={radius + 7} fill={col.fill} fillOpacity="0.16" />
              )}
              <motion.circle
                initial={{ r: 0, opacity: 0 }}
                animate={{ r: isHovered ? radius + 2 : radius, opacity: 0.96 }}
                transition={{ duration: 0.35, delay: idx * 0.03 }}
                cx={cx}
                cy={cy}
                fill={`url(#${uid}-q${qIdx})`}
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <text
                x={cx}
                y={cy + 3.5}
                textAnchor="middle"
                className="pointer-events-none fill-white font-mono text-[9.5px] font-bold"
              >
                {r.roiMultiple}x
              </text>
              <text
                x={lblX}
                y={lblY}
                textAnchor={anchor}
                paintOrder="stroke"
                stroke="#FFFFFF"
                strokeWidth="3.5"
                className={`pointer-events-none text-[11px] font-semibold ${
                  isHovered ? 'fill-slate-900' : 'fill-slate-700'
                }`}
              >
                {r.name}
              </text>
            </g>
          );
        })}
      </svg>

      {/* 固定高度底部悬停遥测条 */}
      <div className="mt-1.5 flex h-8 items-center justify-between gap-3 rounded-lg bg-[#FAFBFD] px-3 text-[11px] ring-1 ring-inset ring-[#EDF2F7]">
        {hoveredRow ? (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <AvatarChip name={hoveredRow.name} size="sm" />
              <span className="shrink-0 font-semibold text-slate-900">{hoveredRow.name}</span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                  QUAD_COLOR[hoveredRow.quadrant].badge
                }`}
              >
                {hoveredRow.quadrant}
              </span>
              <span className="truncate text-slate-500">{hoveredRow.outputNote}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2.5 font-mono tabular-nums">
              <span className="text-slate-500">成本 ¥{hoveredRow.annualCostWan}万</span>
              <span className="font-semibold text-[#2356D8]">
                产出 ¥{hoveredRow.attributedOutputWan}万
              </span>
              <span className="font-bold text-[#0F8A5F]">{hoveredRow.roiMultiple}x</span>
            </div>
          </>
        ) : (
          <span className="text-slate-400">
            悬停气泡查看个人投入产出明细 · 点击气泡直达员工 360° 档案
          </span>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. 绩效正态分布「实际占比渐变柱 × 基准钟形面积曲线」对照图（全宽零留白）
 * ========================================================================== */
const PERF_BENCHMARKS: {
  grade: HrPerformanceGrade;
  label: string;
  targetPct: number;
  topColor: string;
  bottomColor: string;
}[] = [
  { grade: 'S', label: 'S 卓越', targetPct: 20, topColor: '#2356D8', bottomColor: '#5B87F6' },
  { grade: 'A', label: 'A 优秀', targetPct: 30, topColor: '#0F8A5F', bottomColor: '#34D399' },
  { grade: 'B+', label: 'B+ 良好', targetPct: 35, topColor: '#0E7490', bottomColor: '#22D3EE' },
  { grade: 'B', label: 'B 达标', targetPct: 12, topColor: '#D97706', bottomColor: '#FBBF24' },
  { grade: 'C', label: 'C 改进', targetPct: 3, topColor: '#DC2626', bottomColor: '#F87171' },
];

export const PerfNormalDistChart: React.FC<{
  counts: Record<HrPerformanceGrade, number>;
  total: number;
  selectedGrade: '全部' | HrPerformanceGrade;
  onSelectGrade: (grade: '全部' | HrPerformanceGrade) => void;
}> = ({ counts, total, selectedGrade, onSelectGrade }) => {
  const uid = useId().replace(/:/g, '');
  const [hovered, setHovered] = useState<HrPerformanceGrade | null>(null);

  const W = 640;
  const H = 208;
  const pad = { left: 38, right: 18, top: 36, bottom: 32 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const series = PERF_BENCHMARKS.map((b) => {
    const count = counts[b.grade] || 0;
    const actualPct = total > 0 ? Math.round((count / total) * 100) : 0;
    const overQuota = actualPct > b.targetPct + 5;
    return { ...b, count, actualPct, overQuota };
  });

  const overCount = series.filter((s) => s.overQuota).length;
  const maxPct = Math.max(60, ...series.map((s) => Math.max(s.actualPct, s.targetPct) + 14));
  const colW = plotW / series.length;
  const toY = (pct: number) => pad.top + plotH - (pct / maxPct) * plotH;

  // 平滑基准正态曲线 + 柔和钟形阴影面积
  const curvePoints = series.map((s, idx) => ({
    x: pad.left + colW * idx + colW / 2,
    y: toY(s.targetPct),
  }));
  const curvePath = curvePoints.reduce((acc, p, idx, arr) => {
    if (idx === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    const prev = arr[idx - 1];
    const cpX = (prev.x + p.x) / 2;
    return `${acc} C ${cpX.toFixed(1)} ${prev.y.toFixed(1)}, ${cpX.toFixed(1)} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }, '');
  const curveArea = `${curvePath} L ${curvePoints[curvePoints.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${curvePoints[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`;

  const hoveredItem = series.find((s) => s.grade === hovered) || null;

  return (
    <div className="select-none">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#2356D8]" />
            当前实际占比
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-500" />
            正态建议曲线
          </span>
        </div>
        {hoveredItem ? (
          <span className="rounded-full bg-[#F8FAFC] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700 ring-1 ring-inset ring-[#E2E8F0] tabular-nums">
            {hoveredItem.label}：实际 {hoveredItem.actualPct}%（{hoveredItem.count}人）· 建议{' '}
            {hoveredItem.targetPct}%
          </span>
        ) : overCount > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80 tabular-nums">
            {overCount} 项等级偏宽 · 可点柱体筛选
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
            符合正态分布
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full overflow-visible"
        role="img"
        aria-label="绩效正态分布实际柱状与建议曲线对照图"
      >
        <defs>
          {series.map((s, idx) => (
            <linearGradient key={s.grade} id={`${uid}-bar-${idx}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.topColor} stopOpacity="0.96" />
              <stop offset="100%" stopColor={s.bottomColor} stopOpacity="0.82" />
            </linearGradient>
          ))}
          <linearGradient id={`${uid}-bell`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#64748B" stopOpacity="0.11" />
            <stop offset="100%" stopColor="#64748B" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* 横向网格线 */}
        {[0, 20, 40, 60].map((v) => {
          if (v > maxPct) return null;
          const y = toY(v);
          return (
            <g key={v}>
              <line
                x1={pad.left}
                y1={y}
                x2={W - pad.right}
                y2={y}
                stroke={v === 0 ? '#CBD5E1' : '#EDF2F7'}
                strokeWidth="1"
              />
              <text
                x={pad.left - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 font-mono text-[10px]"
              >
                {v}%
              </text>
            </g>
          );
        })}

        {/* 正态理想钟形柔和阴影面 */}
        <path d={curveArea} fill={`url(#${uid}-bell)`} className="pointer-events-none" />

        {/* 实际分布圆角渐变柱体 */}
        {series.map((s, idx) => {
          const cx = pad.left + colW * idx + colW / 2;
          const barW = 54;
          const isZero = s.actualPct === 0;
          const barH = isZero ? 8 : Math.max(10, (s.actualPct / maxPct) * plotH);
          const barY = pad.top + plotH - barH;
          const isSelected = selectedGrade === s.grade;
          const isDimmed =
            (selectedGrade !== '全部' && !isSelected) ||
            (hovered !== null && hovered !== s.grade);

          const diamondY = curvePoints[idx].y;
          const defaultLblY = barY - 7;
          const safeLblY =
            Math.abs(defaultLblY - diamondY) < 14
              ? Math.min(barY, diamondY) - 12
              : defaultLblY;

          return (
            <g
              key={s.grade}
              className="cursor-pointer transition-opacity duration-150"
              style={{ opacity: isDimmed ? 0.42 : 1 }}
              onMouseEnter={() => setHovered(s.grade)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelectGrade(isSelected ? '全部' : s.grade)}
            >
              {isSelected && (
                <rect
                  x={cx - barW / 2 - 8}
                  y={pad.top - 6}
                  width={barW + 16}
                  height={plotH + 10}
                  rx="10"
                  fill="#EEF3FF"
                  fillOpacity="0.65"
                  stroke="#C7D8FE"
                  strokeWidth="1"
                />
              )}

              {isZero ? (
                <rect
                  x={cx - barW / 2}
                  y={barY}
                  width={barW}
                  height={barH}
                  rx="4"
                  fill="#F8FAFC"
                  stroke="#CBD5E1"
                  strokeWidth="1"
                  strokeDasharray="3 2"
                />
              ) : (
                <motion.rect
                  initial={{ height: 0, y: pad.top + plotH }}
                  animate={{ height: barH, y: barY }}
                  transition={{ duration: 0.44, delay: idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
                  x={cx - barW / 2}
                  width={barW}
                  rx="7"
                  fill={`url(#${uid}-bar-${idx})`}
                />
              )}

              {/* 柱顶数值与超编提示 */}
              <text
                x={cx}
                y={safeLblY}
                textAnchor="middle"
                paintOrder="stroke"
                stroke="#FFFFFF"
                strokeWidth="3"
                className={`font-mono text-[11px] font-bold tabular-nums ${
                  isZero
                    ? 'fill-slate-400 font-medium'
                    : s.overQuota
                    ? 'fill-[#B45309]'
                    : 'fill-slate-800'
                }`}
              >
                {isZero ? '0%' : `${s.actualPct}% (${s.count}人)`}
              </text>
              {s.overQuota && (
                <g transform={`translate(${cx}, ${safeLblY - 17})`}>
                  <rect
                    x="-18"
                    y="-8"
                    width="36"
                    height="15"
                    rx="7.5"
                    fill="#FEF3C7"
                    stroke="#FCD34D"
                    strokeWidth="0.9"
                  />
                  <text
                    x="0"
                    y="3"
                    textAnchor="middle"
                    className="fill-[#B45309] text-[9px] font-bold"
                  >
                    偏宽
                  </text>
                </g>
              )}

              {/* X 轴标签 */}
              <text
                x={cx}
                y={pad.top + plotH + 19}
                textAnchor="middle"
                className={`text-[11.5px] font-semibold ${
                  isSelected ? 'fill-[#2356D8]' : 'fill-slate-700'
                }`}
              >
                {s.label}
              </text>
            </g>
          );
        })}

        {/* 正态建议基准钟形虚线与菱形节点 */}
        <path
          d={curvePath}
          fill="none"
          stroke="#334155"
          strokeWidth="1.9"
          strokeDasharray="4 3"
          className="pointer-events-none"
        />
        {curvePoints.map((p, idx) => (
          <g key={series[idx].grade} className="pointer-events-none">
            <rect
              x={p.x - 4}
              y={p.y - 4}
              width="8"
              height="8"
              transform={`rotate(45 ${p.x} ${p.y})`}
              fill="#FFFFFF"
              stroke="#334155"
              strokeWidth="1.7"
            />
          </g>
        ))}
      </svg>
    </div>
  );
};

/* ============================================================================
 * 3. 员工 360° 历年「月薪 × 绩效」双轨成长趋势图（含 88 分绩优线与荣誉直显）
 * ========================================================================== */
export const EmployeeGrowthDualChart: React.FC<{
  records: AnnualGrowthRecord[];
}> = ({ records }) => {
  const gradId = `growth-area-${useId().replace(/:/g, '')}`;
  const sorted = useMemo(() => [...records].sort((a, b) => a.year - b.year), [records]);
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);

  if (sorted.length === 0) return null;

  const W = 740;
  const H = 168;
  const pad = { left: 48, right: 44, top: 28, bottom: 26 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const salaries = sorted.map((r) => r.salaryMonthlyAfter);
  const minSal = Math.floor((Math.min(...salaries) * 0.85) / 1000) * 1000;
  const maxSal = Math.ceil((Math.max(...salaries) * 1.12) / 1000) * 1000;

  const scores = sorted.map((r) => r.perfScore);
  const minScore = Math.max(60, Math.floor(Math.min(...scores, 84) - 6));
  const maxScore = Math.min(100, Math.ceil(Math.max(...scores, 94) + 4));

  const innerPadX = sorted.length > 1 ? 28 : 0;
  const xAt = (idx: number) =>
    sorted.length === 1
      ? pad.left + plotW / 2
      : pad.left + innerPadX + (idx / (sorted.length - 1)) * (plotW - innerPadX * 2);
  const ySal = (val: number) =>
    pad.top + plotH - ((val - minSal) / Math.max(1000, maxSal - minSal)) * plotH;
  const yScore = (val: number) =>
    pad.top + plotH - ((val - minScore) / Math.max(5, maxScore - minScore)) * plotH;

  const salPts = sorted.map((r, i) => ({ x: xAt(i), y: ySal(r.salaryMonthlyAfter) }));
  const scorePts = sorted.map((r, i) => ({ x: xAt(i), y: yScore(r.perfScore) }));

  const buildSmoothPath = (pts: { x: number; y: number }[]) =>
    pts.reduce((acc, p, i, arr) => {
      if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      const prev = arr[i - 1];
      const cx = (prev.x + p.x) / 2;
      return `${acc} C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }, '');

  const salLine = buildSmoothPath(salPts);
  const salArea =
    salPts.length > 1
      ? `${salLine} L ${salPts[salPts.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${salPts[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`
      : '';
  const scoreLine = buildSmoothPath(scorePts);

  const activeRec =
    sorted.find((r) => r.year === hoveredYear) || sorted[sorted.length - 1];
  const perfBenchY = yScore(88);

  return (
    <div className="mb-3.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-3 text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#2356D8]" />
            月薪趋势 (¥)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 border-t-2 border-dashed border-[#0F8A5F]" />
            年度考核分
          </span>
          <span className="inline-flex items-center gap-1 text-[#B45309]">
            <Award className="h-3 w-3" />
            获荣誉年份
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="font-bold text-slate-800">{activeRec.year}年</span>
          <span className="font-semibold text-[#2356D8]">
            ¥{activeRec.salaryMonthlyAfter.toLocaleString()}
          </span>
          {activeRec.raisePercent > 0 && (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F]">
              +{activeRec.raisePercent}%
            </span>
          )}
          <span className="text-slate-300">|</span>
          <span className="font-semibold text-[#0F8A5F]">
            {activeRec.perfScore.toFixed(1)}分 ({activeRec.perfGrade})
          </span>
          {activeRec.honors[0] && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-sans text-[10px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
              {activeRec.honors[0]}
            </span>
          )}
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2356D8" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#2356D8" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* 水平参考线 */}
        {[0, 0.5, 1].map((t) => {
          const y = pad.top + plotH * (1 - t);
          const salVal = Math.round((minSal + (maxSal - minSal) * t) / 1000);
          const scVal = Math.round(minScore + (maxScore - minScore) * t);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                y1={y}
                x2={W - pad.right}
                y2={y}
                stroke={t === 0 ? '#CBD5E1' : '#E2E8F0'}
                strokeWidth="1"
                strokeDasharray={t === 0 ? undefined : '3 3'}
              />
              <text
                x={pad.left - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-[#2356D8]/75 font-mono text-[10px]"
              >
                {salVal}k
              </text>
              <text
                x={W - pad.right + 8}
                y={y + 3.5}
                textAnchor="start"
                className="fill-[#0F8A5F]/80 font-mono text-[10px]"
              >
                {scVal}分
              </text>
            </g>
          );
        })}

        {/* 88 分绩优参考线 */}
        {perfBenchY > pad.top + 6 && perfBenchY < pad.top + plotH - 6 && (
          <line
            x1={pad.left}
            y1={perfBenchY}
            x2={W - pad.right}
            y2={perfBenchY}
            stroke="#0F8A5F"
            strokeOpacity="0.24"
            strokeWidth="1"
            strokeDasharray="2 4"
          />
        )}

        {salArea && <path d={salArea} fill={`url(#${gradId})`} />}
        {salPts.length > 1 && (
          <path d={salLine} fill="none" stroke="#2356D8" strokeWidth="2.3" strokeLinecap="round" />
        )}
        {scorePts.length > 1 && (
          <path
            d={scoreLine}
            fill="none"
            stroke="#0F8A5F"
            strokeWidth="1.9"
            strokeDasharray="4 3"
          />
        )}

        {/* 年度交互节点 */}
        {sorted.map((r, idx) => {
          const sx = salPts[idx].x;
          const sy = salPts[idx].y;
          const py = scorePts[idx].y;
          const active = activeRec.year === r.year;

          return (
            <g
              key={r.year}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredYear(r.year)}
              onMouseLeave={() => setHoveredYear(null)}
            >
              <rect
                x={sx - 44}
                y={pad.top - 10}
                width="88"
                height={plotH + 34}
                fill="transparent"
              />
              {active && (
                <>
                  <line
                    x1={sx}
                    y1={pad.top}
                    x2={sx}
                    y2={pad.top + plotH}
                    stroke="#2356D8"
                    strokeOpacity="0.3"
                    strokeWidth="1.2"
                    strokeDasharray="2 2"
                  />
                  <circle cx={sx} cy={sy} r="9" fill="#2356D8" fillOpacity="0.14" />
                  <circle cx={sx} cy={py} r="8" fill="#0F8A5F" fillOpacity="0.14" />
                </>
              )}
              <circle
                cx={sx}
                cy={sy}
                r={active ? 5 : 4}
                fill="#2356D8"
                stroke="#FFFFFF"
                strokeWidth="1.8"
              />
              <circle
                cx={sx}
                cy={py}
                r={active ? 4.5 : 3.5}
                fill="#0F8A5F"
                stroke="#FFFFFF"
                strokeWidth="1.6"
              />
              {r.honors.length > 0 && (
                <g transform={`translate(${sx}, ${Math.min(sy, py) - 16})`}>
                  <rect
                    x="-20"
                    y="-7.5"
                    width="40"
                    height="14"
                    rx="7"
                    fill="#FEF3C7"
                    stroke="#FCD34D"
                    strokeWidth="0.9"
                  />
                  <text
                    x="0"
                    y="2.5"
                    textAnchor="middle"
                    className="fill-[#B45309] text-[9px] font-bold"
                  >
                    荣誉·{r.honors.length}
                  </text>
                </g>
              )}
              <text
                x={sx}
                y={pad.top + plotH + 18}
                textAnchor="middle"
                className={`font-mono text-[11px] font-semibold ${
                  active ? 'fill-[#2356D8]' : 'fill-slate-500'
                }`}
              >
                {r.year}年
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

/* ============================================================================
 * 4. 部门薪酬三层堆叠构成图（基本薪 / 绩效奖 / 贡献激励 + 人均与刻度标尺）
 * ========================================================================== */
export const DeptPayrollStackedChart: React.FC<{
  slips: HrPayrollSlip[];
}> = ({ slips }) => {
  const [hoveredDept, setHoveredDept] = useState<string | null>(null);

  const deptStats = useMemo(() => {
    const map = new Map<
      string,
      { dept: string; headcount: number; base: number; perf: number; contrib: number; total: number }
    >();
    slips.forEach((s) => {
      const cur = map.get(s.dept) || {
        dept: s.dept,
        headcount: 0,
        base: 0,
        perf: 0,
        contrib: 0,
        total: 0,
      };
      cur.headcount += 1;
      cur.base += s.basePay;
      cur.perf += s.perfBonus;
      cur.contrib += s.contributionBonus;
      cur.total += s.basePay + s.perfBonus + s.contributionBonus;
      map.set(s.dept, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [slips]);

  const maxTotal = Math.max(1, ...deptStats.map((d) => d.total));
  const hovered = deptStats.find((d) => d.dept === hoveredDept) || null;

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-3 text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-[#2356D8]" />
            基本薪
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-[#0F8A5F]" />
            绩效奖
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-[#D97706]" />
            贡献激励
          </span>
        </div>
        {hovered ? (
          <span className="rounded-full bg-[#F8FAFC] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700 ring-1 ring-inset ring-[#E2E8F0] tabular-nums">
            基本 ¥{(hovered.base / 10000).toFixed(2)}万 · 绩效 ¥{(hovered.perf / 10000).toFixed(2)}万
            {hovered.contrib > 0 ? ` · 贡献 ¥${(hovered.contrib / 10000).toFixed(2)}万` : ''} · 人均 ¥
            {(hovered.total / Math.max(1, hovered.headcount) / 10000).toFixed(2)}万
          </span>
        ) : (
          <span className="text-slate-400">右侧绿标为激励占比 · 悬停查看人均与分项</span>
        )}
      </div>

      <div className="space-y-1.5">
        {deptStats.map((d, idx) => {
          const widthPct = Math.max(18, (d.total / maxTotal) * 100);
          const basePct = (d.base / Math.max(1, d.total)) * 100;
          const perfPct = (d.perf / Math.max(1, d.total)) * 100;
          const contribPct = (d.contrib / Math.max(1, d.total)) * 100;
          const incentiveShare = Math.round(((d.perf + d.contrib) / Math.max(1, d.total)) * 100);
          const dimmed = hoveredDept !== null && hoveredDept !== d.dept;

          return (
            <div
              key={d.dept}
              onMouseEnter={() => setHoveredDept(d.dept)}
              onMouseLeave={() => setHoveredDept(null)}
              className={`group flex items-center gap-3 rounded-lg px-2 py-1.5 transition-all ${
                dimmed ? 'opacity-45' : 'hover:bg-[#F5F8FF]'
              }`}
            >
              <div className="w-44 shrink-0 whitespace-nowrap font-medium text-slate-700">
                {d.dept.replace(/（.*?）/g, '')}
                <span className="ml-1 font-mono text-[10px] text-slate-400">({d.headcount})</span>
              </div>
              <div className="h-[18px] min-w-0 flex-1 overflow-hidden rounded-md bg-[#F1F5F9] ring-1 ring-inset ring-[#E2E8F0]/60">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${widthPct}%` }}
                  transition={{ duration: 0.44, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
                  className="flex h-full overflow-hidden rounded-md shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                >
                  <div
                    style={{
                      width: `${basePct}%`,
                      background: 'linear-gradient(180deg, #2B5FE0 0%, #2356D8 100%)',
                    }}
                    className="h-full"
                  />
                  <div
                    style={{
                      width: `${perfPct}%`,
                      background: 'linear-gradient(180deg, #12A170 0%, #0F8A5F 100%)',
                    }}
                    className="h-full border-l border-white/60"
                  />
                  {contribPct > 0 && (
                    <div
                      style={{
                        width: `${contribPct}%`,
                        background: 'linear-gradient(180deg, #EA8C16 0%, #D97706 100%)',
                      }}
                      className="h-full border-l border-white/60"
                    />
                  )}
                </motion.div>
              </div>
              <div className="flex w-28 shrink-0 items-center justify-end gap-1.5 font-mono text-[11px] tabular-nums">
                <span className="font-bold text-slate-900">
                  ¥{(d.total / 10000).toFixed(2)}万
                </span>
                <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/75">
                  {incentiveShare}%
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 底部极简刻度线 */}
      <div className="flex items-center gap-3 px-2 pt-0.5 text-[10px] font-mono text-slate-400 tabular-nums">
        <div className="w-44 shrink-0" />
        <div className="flex flex-1 items-center justify-between border-t border-[#EDF2F7] pt-1">
          <span>¥0</span>
          <span>¥{(maxTotal / 20000).toFixed(1)}万</span>
          <span>¥{(maxTotal / 10000).toFixed(1)}万</span>
        </div>
        <div className="w-28 shrink-0 text-right">总额 / 激励%</div>
      </div>
    </div>
  );
};
