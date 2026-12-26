import React, { useId, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, ChevronDown } from 'lucide-react';
import { AvatarChip } from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';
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
  const { isMobile } = useViewport();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [tappedId, setTappedId] = useState<string | null>(null);

  const W = isMobile ? 344 : 880;
  const H = isMobile ? 268 : 290;
  const pad = isMobile
    ? { left: 42, right: 18, top: 18, bottom: 40 }
    : { left: 62, right: 48, top: 20, bottom: 44 };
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
      minY: Math.max(0, Math.floor(Math.min(...ys) * (isMobile ? 0.12 : 0.45))),
      maxY: Math.ceil(Math.max(...ys) * 1.16),
      avgX: aX,
      avgY: aY,
      avgRoi: Number((aY / Math.max(1, aX)).toFixed(1)),
    };
  }, [rows, isMobile]);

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
      const radius = isMobile
        ? Math.max(9.5, Math.min(13.5, 6.8 + r.roiMultiple * 0.68))
        : Math.max(11, Math.min(18, 7.5 + r.roiMultiple * 1.05));
      return {
        row: r,
        radius,
        cx: toX(r.annualCostWan),
        cy: toY(r.attributedOutputWan),
      };
    });

    const minPadX = isMobile ? 8 : 12;
    const minPadYTop = isMobile ? 22 : 26;
    const minPadYBot = isMobile ? 32 : 26;
    const gapBetween = isMobile ? 10 : 16;

    for (let iter = 0; iter < 8; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const dx = b.cx - a.cx;
          const dy = b.cy - a.cy;
          const dist = Math.hypot(dx, dy) || 0.1;
          const minDist = a.radius + b.radius + gapBetween;
          if (dist < minDist) {
            const push = (minDist - dist) / 2;
            const ux = dx / dist;
            const uy = dy / dist;
            a.cx = Math.max(
              pad.left + a.radius + minPadX,
              Math.min(pad.left + plotW - a.radius - minPadX, a.cx - ux * push)
            );
            a.cy = Math.max(
              pad.top + a.radius + minPadYTop,
              Math.min(pad.top + plotH - a.radius - minPadYBot, a.cy - uy * push)
            );
            b.cx = Math.max(
              pad.left + b.radius + minPadX,
              Math.min(pad.left + plotW - b.radius - minPadX, b.cx + ux * push)
            );
            b.cy = Math.max(
              pad.top + b.radius + minPadYTop,
              Math.min(pad.top + plotH - b.radius - minPadYBot, b.cy + uy * push)
            );
          }
        }
      }
    }

    const lblGap = isMobile ? 4 : 6;
    const charW = isMobile ? 9.8 : 11.4;
    const lblH = isMobile ? 11.5 : 13.5;

    type Box = { x1: number; y1: number; x2: number; y2: number };
    const pillW = isMobile ? 62 : 128;
    const pillH = isMobile ? 18 : 21;
    const pillBoxes: Box[] = [
      { x1: pad.left + 4, y1: pad.top + 4, x2: pad.left + 6 + pillW, y2: pad.top + 6 + pillH },
      { x1: pad.left + plotW - (isMobile ? 68 : 94), y1: pad.top + 4, x2: pad.left + plotW - 4, y2: pad.top + 6 + pillH },
      { x1: pad.left + 4, y1: pad.top + plotH - (isMobile ? 24 : 29), x2: pad.left + 6 + (isMobile ? 62 : 84), y2: pad.top + plotH - 4 },
      { x1: pad.left + plotW - (isMobile ? 68 : 94), y1: pad.top + plotH - (isMobile ? 24 : 29), x2: pad.left + plotW - 4, y2: pad.top + plotH - 4 },
    ];

    const boxesOverlap = (a: Box, b: Box, margin = 2) =>
      a.x1 - margin < b.x2 && a.x2 + margin > b.x1 && a.y1 - margin < b.y2 && a.y2 + margin > b.y1;

    const circleHitsBox = (cx: number, cy: number, r: number, b: Box) => {
      const closestX = Math.max(b.x1, Math.min(cx, b.x2));
      const closestY = Math.max(b.y1, Math.min(cy, b.y2));
      const dx = cx - closestX;
      const dy = cy - closestY;
      return dx * dx + dy * dy < r * r;
    };

    const placedBoxes: Box[] = [];
    const results: (typeof nodes[number] & { lblX: number; lblY: number; anchor: 'start' | 'end' | 'middle' })[] = new Array(nodes.length);
    const placementOrder = nodes
      .map((n, idx) => ({ idx, cx: n.cx }))
      .sort((a, b) => a.cx - b.cx);

    for (const { idx } of placementOrder) {
      const n = nodes[idx];
      const w = n.row.name.length * charW + 4;
      const r = n.radius;
      const candidates: { lblX: number; lblY: number; anchor: 'start' | 'end' | 'middle'; pref: number }[] = isMobile
        ? [
            { lblX: n.cx, lblY: n.cy - r - 4, anchor: 'middle', pref: 0 },
            { lblX: n.cx + r + lblGap, lblY: n.cy + 3.5, anchor: 'start', pref: 1 },
            { lblX: n.cx, lblY: n.cy + r + lblH - 1, anchor: 'middle', pref: 2 },
            { lblX: n.cx - r - lblGap, lblY: n.cy + 3.5, anchor: 'end', pref: 3 },
            { lblX: n.cx + r * 0.7 + 2, lblY: n.cy - r - 3, anchor: 'start', pref: 4 },
            { lblX: n.cx - r * 0.7 - 2, lblY: n.cy - r - 3, anchor: 'end', pref: 5 },
            { lblX: n.cx + r * 0.7 + 2, lblY: n.cy + r + lblH - 1, anchor: 'start', pref: 6 },
            { lblX: n.cx - r * 0.7 - 2, lblY: n.cy + r + lblH - 1, anchor: 'end', pref: 7 },
          ]
        : [
            { lblX: n.cx + r + lblGap, lblY: n.cy + 3.5, anchor: 'start', pref: 0 },
            { lblX: n.cx - r - lblGap, lblY: n.cy + 3.5, anchor: 'end', pref: 1 },
            { lblX: n.cx, lblY: n.cy - r - 5, anchor: 'middle', pref: 2 },
            { lblX: n.cx, lblY: n.cy + r + lblH, anchor: 'middle', pref: 3 },
            { lblX: n.cx + r * 0.7 + 2, lblY: n.cy - r - 4, anchor: 'start', pref: 4 },
            { lblX: n.cx - r * 0.7 - 2, lblY: n.cy - r - 4, anchor: 'end', pref: 5 },
            { lblX: n.cx + r * 0.7 + 2, lblY: n.cy + r + lblH, anchor: 'start', pref: 6 },
            { lblX: n.cx - r * 0.7 - 2, lblY: n.cy + r + lblH, anchor: 'end', pref: 7 },
          ];

      let best = candidates[0];
      let bestScore = Infinity;
      let bestBox: Box = { x1: 0, y1: 0, x2: 0, y2: 0 };

      for (const c of candidates) {
        const x1 = c.anchor === 'start' ? c.lblX : c.anchor === 'end' ? c.lblX - w : c.lblX - w / 2;
        const x2 = x1 + w;
        const y2 = c.lblY + 2;
        const y1 = y2 - lblH;
        const box: Box = { x1, y1, x2, y2 };

        let score = c.pref;
        if (x1 < pad.left + 2 || x2 > pad.left + plotW - 2 || y1 < pad.top + 2 || y2 > pad.top + plotH - 2) {
          score += 1000;
        }
        for (const pb of placedBoxes) {
          if (boxesOverlap(box, pb, 2.5)) score += 320;
        }
        for (const o of nodes) {
          if (circleHitsBox(o.cx, o.cy, o.radius + 2.5, box)) score += 220;
        }
        for (const pill of pillBoxes) {
          if (boxesOverlap(box, pill, 2)) score += 500;
        }
        if (box.y1 < midY && box.y2 > midY) {
          score += 18;
        }

        if (score < bestScore) {
          bestScore = score;
          best = c;
          bestBox = box;
        }
      }

      placedBoxes.push(bestBox);
      results[idx] = { ...n, lblX: best.lblX, lblY: best.lblY, anchor: best.anchor };
    }

    return results;
  }, [rows, minX, maxX, minY, maxY, midY, pad.left, pad.top, plotW, plotH, isMobile]);

  const activeFocusId = hoveredId ?? tappedId;
  const hoveredRow = rows.find((r) => r.empId === activeFocusId) || null;

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-800">
          <span>人效四象限分布图</span>
          <span className="rounded-full bg-[#F8FAFC] px-2 py-0.5 font-mono text-[10.5px] font-medium text-slate-500 ring-1 ring-inset ring-[#E2E8F0] tabular-nums">
            均效 {avgRoi}x · ¥{avgX.toFixed(1)}万 / ¥{avgY.toFixed(0)}万
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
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

      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full select-none"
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
        <g transform={`translate(${pad.left + 6}, ${pad.top + 6})`}>
          <rect width={isMobile ? 60 : 128} height={isMobile ? 16 : 19} rx="8" fill="#FEF3C7" fillOpacity="0.9" />
          <text
            x={isMobile ? 30 : 64}
            y={isMobile ? 11 : 13}
            textAnchor="middle"
            className={`fill-[#B45309] font-semibold ${isMobile ? 'text-[8.5px]' : 'text-[10px]'}`}
          >
            {isMobile ? '高产低薪' : '高产低薪洼地 · 优先激励'}
          </text>
        </g>
        <g transform={`translate(${pad.left + plotW - (isMobile ? 66 : 92)}, ${pad.top + 6})`}>
          <rect width={isMobile ? 60 : 84} height={isMobile ? 16 : 19} rx="8" fill="#D1FAE5" fillOpacity="0.9" />
          <text
            x={isMobile ? 30 : 42}
            y={isMobile ? 11 : 13}
            textAnchor="middle"
            className={`fill-[#0F8A5F] font-semibold ${isMobile ? 'text-[8.5px]' : 'text-[10px]'}`}
          >
            {isMobile ? '高产领航' : '高产领航标杆'}
          </text>
        </g>
        <g transform={`translate(${pad.left + 6}, ${pad.top + plotH - (isMobile ? 22 : 27)})`}>
          <rect width={isMobile ? 60 : 82} height={isMobile ? 16 : 19} rx="8" fill="#F1F5F9" fillOpacity="0.94" />
          <text
            x={isMobile ? 30 : 41}
            y={isMobile ? 11 : 13}
            textAnchor="middle"
            className={`fill-slate-500 font-medium ${isMobile ? 'text-[8.5px]' : 'text-[10px]'}`}
          >
            {isMobile ? '新锐成长' : '新锐蓄力成长'}
          </text>
        </g>
        <g transform={`translate(${pad.left + plotW - (isMobile ? 66 : 92)}, ${pad.top + plotH - (isMobile ? 22 : 27)})`}>
          <rect width={isMobile ? 60 : 84} height={isMobile ? 16 : 19} rx="8" fill="#FFE4E6" fillOpacity="0.9" />
          <text
            x={isMobile ? 30 : 42}
            y={isMobile ? 11 : 13}
            textAnchor="middle"
            className={`fill-[#BE123C] font-semibold ${isMobile ? 'text-[8.5px]' : 'text-[10px]'}`}
          >
            {isMobile ? '效能关注' : '效能激活关注'}
          </text>
        </g>

        {/* 坐标轴刻度 */}
        {[minY, Math.round(avgY), maxY].map((yv, yi) => (
          <text
            key={yv}
            x={pad.left - (isMobile ? 6 : 10)}
            y={yi === 0 ? toY(yv) - 3 : toY(yv) + 3.5}
            textAnchor="end"
            className={`fill-slate-400 font-mono ${isMobile ? 'text-[8.5px]' : 'text-[10px]'}`}
          >
            {yv}万
          </text>
        ))}
        {[minX, Math.round(avgX), maxX].map((xv, xi) => (
          <text
            key={xv}
            x={xi === 0 ? toX(xv) + (isMobile ? 10 : 12) : xi === 2 ? toX(xv) - (isMobile ? 12 : 10) : toX(xv)}
            y={pad.top + plotH + (isMobile ? 15 : 17)}
            textAnchor="middle"
            className={`fill-slate-400 font-mono ${isMobile ? 'text-[8.5px]' : 'text-[10px]'}`}
          >
            ¥{xv}万
          </text>
        ))}
        <text
          x={pad.left + plotW / 2}
          y={H - 5}
          textAnchor="middle"
          className={`fill-slate-500 font-medium ${isMobile ? 'text-[9.5px]' : 'text-[10.5px]'}`}
        >
          年化人力综合成本（万元） →
        </text>

        {/* 员工立体光泽气泡节点 */}
        {positionedNodes.map(({ row: r, cx, cy, radius, lblX, lblY, anchor }, idx) => {
          const quadKeys = Object.keys(QUAD_COLOR) as EmployeeTalentRoiRow['quadrant'][];
          const qIdx = quadKeys.indexOf(r.quadrant);
          const col = QUAD_COLOR[r.quadrant];
          const isHovered = activeFocusId === r.empId;
          const isDimmed =
            (activeQuadrant !== '全部' && r.quadrant !== activeQuadrant) ||
            (activeFocusId !== null && !isHovered);

          return (
            <g
              key={r.empId}
              className="cursor-pointer transition-opacity duration-150"
              style={{ opacity: isDimmed ? 0.22 : 1 }}
              onMouseEnter={() => setHoveredId(r.empId)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => {
                if (isMobile) {
                  setTappedId((prev) => (prev === r.empId ? null : r.empId));
                } else {
                  onSelectEmployee(r.empId);
                }
              }}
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
                y={cy + 3}
                textAnchor="middle"
                className={`pointer-events-none fill-white font-mono font-bold ${
                  isMobile ? 'text-[8px]' : 'text-[9.5px]'
                }`}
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
                className={`pointer-events-none font-semibold ${
                  isMobile ? 'text-[9.5px]' : 'text-[11px]'
                } ${isHovered ? 'fill-slate-900' : 'fill-slate-700'}`}
              >
                {r.name}
              </text>
            </g>
          );
        })}
      </svg>
      </div>

      {/* 底部交互遥测条（仅在聚焦成员时展示，消除废话占位） */}
      {hoveredRow && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2 text-[11px]">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <AvatarChip name={hoveredRow.name} size="sm" />
            <span className="shrink-0 font-semibold text-slate-900">{hoveredRow.name}</span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                QUAD_COLOR[hoveredRow.quadrant].badge
              }`}
            >
              {hoveredRow.quadrant}
            </span>
            <span className="hidden truncate text-slate-500 sm:inline">{hoveredRow.outputNote}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <span className="text-slate-500">成本 ¥{hoveredRow.annualCostWan}万</span>
            <span className="font-semibold text-[#2356D8]">
              产出 ¥{hoveredRow.attributedOutputWan}万
            </span>
            <span className="font-bold text-[#0F8A5F]">{hoveredRow.roiMultiple}x</span>
            {isMobile && (
              <button
                type="button"
                onClick={() => onSelectEmployee(hoveredRow.empId)}
                className="rounded-md bg-[#EEF3FF] px-2 py-0.5 font-sans text-[11px] font-semibold text-[#1D46B8]"
              >
                360°
              </button>
            )}
          </div>
        </div>
      )}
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
  const { isMobile } = useViewport();
  const [hovered, setHovered] = useState<HrPerformanceGrade | null>(null);

  const W = isMobile ? 410 : 640;
  const H = isMobile ? 212 : 208;
  const pad = isMobile
    ? { left: 32, right: 10, top: 38, bottom: 32 }
    : { left: 38, right: 18, top: 36, bottom: 32 };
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
            {overCount} 项等级偏宽
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
            符合正态分布
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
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
          const barW = isMobile ? 40 : 54;
          const isZero = s.actualPct === 0;
          const barH = isZero ? 8 : Math.max(10, (s.actualPct / maxPct) * plotH);
          const barY = pad.top + plotH - barH;
          const isSelected = selectedGrade === s.grade;
          const isDimmed =
            (selectedGrade !== '全部' && !isSelected) ||
            (hovered !== null && hovered !== s.grade);

          const diamondY = curvePoints[idx].y;
          const defaultLblY = isZero ? pad.top + plotH - 6 : barY - 7;
          const safeLblY = isZero
            ? Math.abs(defaultLblY - diamondY) < 16
              ? Math.min(defaultLblY, diamondY) - 14
              : defaultLblY
            : Math.abs(defaultLblY - diamondY) < 16
            ? Math.min(barY, diamondY) - 14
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
                <line
                  x1={cx - barW / 2 + 6}
                  y1={pad.top + plotH - 1}
                  x2={cx + barW / 2 - 6}
                  y2={pad.top + plotH - 1}
                  stroke="#CBD5E1"
                  strokeWidth="2"
                  strokeLinecap="round"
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
                className={`font-mono ${isMobile ? 'text-[10px]' : 'text-[11px]'} font-bold tabular-nums ${
                  isZero
                    ? 'fill-slate-400 font-medium'
                    : s.overQuota
                    ? 'fill-[#B45309]'
                    : 'fill-slate-800'
                }`}
              >
                {isZero ? '0%' : isMobile ? `${s.actualPct}%` : `${s.actualPct}% (${s.count}人)`}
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
  const { isMobile } = useViewport();
  const sorted = useMemo(() => [...records].sort((a, b) => a.year - b.year), [records]);
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);

  if (sorted.length === 0) return null;

  const W = isMobile ? 420 : 740;
  const H = isMobile ? 172 : 168;
  const pad = isMobile
    ? { left: 38, right: 36, top: 28, bottom: 26 }
    : { left: 48, right: 44, top: 28, bottom: 26 };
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
    <div className="mb-3.5 border-b border-[#EDF2F7] pb-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500">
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

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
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

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none">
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
              onClick={() => setHoveredYear(r.year)}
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
  masked?: boolean;
}> = ({ slips, masked = false }) => {
  const { isMobile } = useViewport();
  const [hoveredDept, setHoveredDept] = useState<string | null>(null);
  const [expandedDept, setExpandedDept] = useState<string | null>(null);
  const fmtWan = (v: number) => (masked ? '¥***' : `¥${(v / 10000).toFixed(2)}万`);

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
        {hovered && (
          <span className="rounded-full bg-[#F8FAFC] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700 ring-1 ring-inset ring-[#E2E8F0] tabular-nums">
            基本 {fmtWan(hovered.base)} · 绩效 {fmtWan(hovered.perf)}
            {hovered.contrib > 0 ? ` · 贡献 ${fmtWan(hovered.contrib)}` : ''} · 人均{' '}
            {fmtWan(hovered.total / Math.max(1, hovered.headcount))}
          </span>
        )}
      </div>

      <div className={isMobile ? 'divide-y divide-[#EDF2F7]' : 'space-y-1.5'}>
        {deptStats.map((d, idx) => {
          const widthPct = Math.max(8, (d.total / maxTotal) * 100);
          const basePct = (d.base / Math.max(1, d.total)) * 100;
          const perfPct = (d.perf / Math.max(1, d.total)) * 100;
          const contribPct = (d.contrib / Math.max(1, d.total)) * 100;
          const incentiveShare = Math.round(((d.perf + d.contrib) / Math.max(1, d.total)) * 100);
          const dimmed = !isMobile && hoveredDept !== null && hoveredDept !== d.dept;
          const expanded = expandedDept === d.dept;
          const shortDept = d.dept.replace(/（.*?）/g, '');

          if (isMobile) {
            return (
              <div
                key={d.dept}
                className="py-2.5 first:pt-0 last:pb-0 transition"
              >
                <button
                  type="button"
                  onClick={() => setExpandedDept((prev) => (prev === d.dept ? null : d.dept))}
                  className="w-full text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate font-semibold text-slate-800">
                      {shortDept}
                      <span className="ml-1 font-mono text-[10.5px] font-normal text-slate-400">
                        ({d.headcount}人)
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11.5px] tabular-nums">
                      <span className="font-bold text-slate-900">{fmtWan(d.total)}</span>
                      <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/75">
                        {incentiveShare}%
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 ${
                          expanded ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-md bg-[#EDF2F7]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${widthPct}%` }}
                      transition={{ duration: 0.4, delay: idx * 0.03, ease: [0.22, 1, 0.36, 1] }}
                      className="flex h-full overflow-hidden rounded-md"
                    >
                      <div style={{ width: `${basePct}%`, background: '#2356D8' }} className="h-full" />
                      <div
                        style={{ width: `${perfPct}%`, background: '#0F8A5F' }}
                        className="h-full border-l border-white/60"
                      />
                      {contribPct > 0 && (
                        <div
                          style={{ width: `${contribPct}%`, background: '#D97706' }}
                          className="h-full border-l border-white/60"
                        />
                      )}
                    </motion.div>
                  </div>
                </button>
                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.16 }}
                      className="overflow-hidden"
                    >
                      <div className="mt-2 grid grid-cols-3 divide-x divide-[#EDF2F7] pt-1 font-mono text-[10.5px] tabular-nums">
                        <div className="pr-2">
                          <div className="font-sans text-[10px] text-slate-400">基本薪</div>
                          <div className="font-semibold text-[#2356D8]">{fmtWan(d.base)}</div>
                        </div>
                        <div className="px-2">
                          <div className="font-sans text-[10px] text-slate-400">绩效+贡献</div>
                          <div className="font-semibold text-[#0F8A5F]">{fmtWan(d.perf + d.contrib)}</div>
                        </div>
                        <div className="pl-2">
                          <div className="font-sans text-[10px] text-slate-400">人均月包</div>
                          <div className="font-semibold text-slate-800">
                            {fmtWan(d.total / Math.max(1, d.headcount))}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          }

          return (
            <div
              key={d.dept}
              onMouseEnter={() => setHoveredDept(d.dept)}
              onMouseLeave={() => setHoveredDept(null)}
              className={`group flex items-center gap-3 rounded-lg px-2 py-1.5 transition-all ${
                dimmed ? 'opacity-45' : 'hover:bg-[#F5F8FF]'
              }`}
            >
              <div className="w-28 shrink-0 truncate font-medium text-slate-700 xl:w-44">
                {shortDept}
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
              <div className="flex w-24 shrink-0 items-center justify-end gap-1 font-mono text-[11px] tabular-nums xl:w-28 xl:gap-1.5">
                <span className="font-bold text-slate-900">{fmtWan(d.total)}</span>
                <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/75">
                  {incentiveShare}%
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 底部极简刻度线（平板/桌面显示，精确对齐最大值） */}
      {!isMobile && (
        <div className="flex items-center gap-3 px-2 pt-0.5 text-[10px] font-mono text-slate-400 tabular-nums">
          <div className="w-28 shrink-0 xl:w-44" />
          <div className="flex flex-1 items-center justify-between border-t border-[#EDF2F7] pt-1">
            <span>{masked ? '¥***' : '¥0'}</span>
            <span className="hidden xl:inline">{masked ? '¥***' : `¥${(maxTotal / 20000).toFixed(2)}万`}</span>
            <span>{fmtWan(maxTotal)}</span>
          </div>
          <div className="w-24 shrink-0 text-right xl:w-28">总额 / 激励%</div>
        </div>
      )}
    </div>
  );
};
