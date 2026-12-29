import React, { useId, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, ChevronDown } from 'lucide-react';
import type { EChartsOption } from 'echarts';
import { EChart } from '@/components/common/EChart';
import { AvatarChip } from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';
import type { AnnualGrowthRecord, HrPayrollSlip, HrPerformanceGrade } from '@/types/hr';
import type { EmployeeTalentRoiRow } from '@/utils/hrAiEngine';

/* ============================================================================
 * 1. 组织人效四象限气泡散点图（Apache ECharts 6.1 精工版：均线象限 + 均效斜率线 + 双向联动）
 * ========================================================================== */
export type TalentRoiQuadrant = EmployeeTalentRoiRow['quadrant'];

export const ROI_QUADRANT_ORDER: TalentRoiQuadrant[] = [
  '高产低薪洼地',
  '高产领航标杆',
  '新锐蓄力成长',
  '高薪低效关注',
];

export const ROI_QUADRANT_META: Record<
  TalentRoiQuadrant,
  {
    shortLabel: string;
    actionHint: string;
    color: string;
    softDot: string;
    shadowRgba: string;
    areaTintActive: string;
    textMuted: string;
    activeSurface: string;
  }
> = {
  高产低薪洼地: {
    shortLabel: '低薪洼地',
    actionHint: '优先激励',
    color: '#D97706',
    softDot: '#F59E0B',
    shadowRgba: 'rgba(217, 119, 6, 0.30)',
    areaTintActive: 'rgba(245, 158, 11, 0.055)',
    textMuted: '#B45309',
    activeSurface: 'bg-[#FFFDF7]',
  },
  高产领航标杆: {
    shortLabel: '领航标杆',
    actionHint: '标杆复制',
    color: '#0F8A5F',
    softDot: '#10B981',
    shadowRgba: 'rgba(15, 138, 95, 0.28)',
    areaTintActive: 'rgba(16, 185, 129, 0.05)',
    textMuted: '#0F8A5F',
    activeSurface: 'bg-[#F5FDF9]',
  },
  新锐蓄力成长: {
    shortLabel: '新锐成长',
    actionHint: '加速培养',
    color: '#2356D8',
    softDot: '#3B82F6',
    shadowRgba: 'rgba(35, 86, 216, 0.26)',
    areaTintActive: 'rgba(35, 86, 216, 0.04)',
    textMuted: '#1D46B8',
    activeSurface: 'bg-[#F6F9FF]',
  },
  高薪低效关注: {
    shortLabel: '效能关注',
    actionHint: '效能复盘',
    color: '#DC2626',
    softDot: '#EF4444',
    shadowRgba: 'rgba(220, 38, 38, 0.26)',
    areaTintActive: 'rgba(220, 38, 38, 0.045)',
    textMuted: '#BE123C',
    activeSurface: 'bg-[#FFF8F8]',
  },
};

function computeNiceAxis(
  rawMin: number,
  rawMax: number,
  opts: { forceZeroMin?: boolean; padLow?: number; padHigh?: number; targetSplits?: number }
): { min: number; max: number; interval: number } {
  const { forceZeroMin = false, padLow = 0.14, padHigh = 0.15, targetSplits = 4 } = opts;
  const span = Math.max(1, rawMax - rawMin);
  const lowBound = forceZeroMin ? 0 : Math.max(0, rawMin - Math.max(span * padLow, 4));
  const highBound = Math.max(
    lowBound + 10,
    rawMax + Math.max(span * padHigh, rawMax * 0.11)
  );
  const rawStep = (highBound - lowBound) / targetSplits;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawStep))));
  const norm = rawStep / mag;
  const niceNorm =
    norm <= 1 ? 1 : norm <= 1.5 ? 1.5 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const interval = niceNorm * mag;
  const snapUnit = interval >= 10 ? interval / 2 : interval;
  const min = forceZeroMin ? 0 : Math.max(0, Math.floor(lowBound / snapUnit) * snapUnit);
  let max = Math.ceil(highBound / snapUnit) * snapUnit;
  const steps = Math.ceil((max - min) / interval);
  max = min + steps * interval;
  if (max < rawMax + interval * 0.25) {
    max += interval;
  }
  return { min, max, interval };
}

function fmtWanPrecise(val: number, decimals = 1): string {
  return Number(val || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function gradeBadgeStyle(grade: string): { bg: string; color: string } {
  switch (grade) {
    case 'S':
      return { bg: '#EEF3FF', color: '#1D46B8' };
    case 'A':
      return { bg: '#ECFDF5', color: '#0F8A5F' };
    case 'B+':
      return { bg: '#ECFEFF', color: '#0E7490' };
    case 'B':
      return { bg: '#FFFBEB', color: '#B45309' };
    case 'C':
      return { bg: '#FFF1F2', color: '#BE123C' };
    default:
      return { bg: '#F1F5F9', color: '#475569' };
  }
}

function escapeTooltipHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const TalentRoiQuadrantChart: React.FC<{
  rows: EmployeeTalentRoiRow[];
  activeQuadrant: string;
  hoveredQuadrant?: TalentRoiQuadrant | null;
  focusedEmpId?: string | null;
  onFocusEmployee?: (empId: string | null) => void;
  onSelectEmployee: (empId: string) => void;
  embedded?: boolean;
}> = ({
  rows,
  activeQuadrant,
  hoveredQuadrant = null,
  focusedEmpId = null,
  onFocusEmployee,
  onSelectEmployee,
  embedded = false,
}) => {
  const { isMobile } = useViewport();
  const [internalFocusId, setInternalFocusId] = useState<string | null>(null);
  const [tappedId, setTappedId] = useState<string | null>(null);

  const effectiveFocusId = focusedEmpId ?? internalFocusId ?? (isMobile ? tappedId : null);

  const stats = useMemo(() => {
    if (rows.length === 0) {
      return {
        xAxis: { min: 0, max: 60, interval: 10 },
        yAxis: { min: 0, max: 500, interval: 100 },
        avgX: 30,
        avgY: 200,
        avgRoi: 6.7,
        maxRoi: 10,
      };
    }
    const xs = rows.map((r) => r.annualCostWan);
    const ys = rows.map((r) => r.attributedOutputWan);
    const totalX = xs.reduce((s, v) => s + v, 0);
    const totalY = ys.reduce((s, v) => s + v, 0);
    const avgX = Number((totalX / rows.length).toFixed(1));
    const avgY = Number((totalY / rows.length).toFixed(1));
    const avgRoi = Number((totalY / Math.max(1, totalX)).toFixed(1));
    const maxRoi = Math.max(6, ...rows.map((r) => r.roiMultiple));

    const xAxis = computeNiceAxis(Math.min(...xs), Math.max(...xs), {
      forceZeroMin: false,
      padLow: 0.14,
      padHigh: 0.14,
      targetSplits: isMobile ? 4 : 5,
    });
    const yAxis = computeNiceAxis(Math.min(...ys), Math.max(...ys), {
      forceZeroMin: true,
      padHigh: 0.14,
      targetSplits: 4,
    });

    return { xAxis, yAxis, avgX, avgY, avgRoi, maxRoi };
  }, [rows, isMobile]);

  const slopeSegment = useMemo(() => {
    const { xAxis, yAxis, avgRoi } = stats;
    if (avgRoi <= 0) return null;
    const x1 = Math.max(xAxis.min, yAxis.min / avgRoi);
    const y1 = x1 * avgRoi;
    const x2 = Math.min(xAxis.max, yAxis.max / avgRoi);
    const y2 = x2 * avgRoi;
    if (x2 <= x1 + 0.5) return null;
    return [
      { coord: [Number(x1.toFixed(2)), Number(y1.toFixed(2))] },
      {
        coord: [Number(x2.toFixed(2)), Number(y2.toFixed(2))],
        label: {
          show: true,
          formatter: `均效线 ${avgRoi.toFixed(1)}x`,
          position: 'insideEndTop' as const,
          distance: 4,
          color: 'rgba(35, 86, 216, 0.72)',
          fontSize: isMobile ? 9.5 : 10.5,
          fontWeight: 500,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        },
      },
    ];
  }, [stats, isMobile]);

  const activeHighlightQuad: TalentRoiQuadrant | null =
    hoveredQuadrant ??
    (activeQuadrant !== '全部' ? (activeQuadrant as TalentRoiQuadrant) : null);

  const option = useMemo<EChartsOption>(() => {
    const { xAxis, yAxis, avgX, avgY, avgRoi, maxRoi } = stats;
    const xSpan = Math.max(1, xAxis.max - xAxis.min);
    const denseMode = rows.length > 16;

    const resolveAreaTint = (q: TalentRoiQuadrant) => {
      if (!activeHighlightQuad) return 'transparent';
      return activeHighlightQuad === q ? ROI_QUADRANT_META[q].areaTintActive : 'transparent';
    };

    const resolveCornerColor = (q: TalentRoiQuadrant) => {
      if (activeHighlightQuad === q) return ROI_QUADRANT_META[q].textMuted;
      if (activeHighlightQuad) return 'rgba(148, 163, 184, 0.35)';
      return 'rgba(100, 116, 139, 0.62)';
    };

    const scatterData = rows.map((r) => {
      const meta = ROI_QUADRANT_META[r.quadrant];
      const isFocused = effectiveFocusId === r.empId;
      const dimmedByQuad = activeHighlightQuad !== null && r.quadrant !== activeHighlightQuad;
      const dimmedByFocus = effectiveFocusId !== null && !isFocused;
      const dimmed = dimmedByQuad || dimmedByFocus;

      const normRatio = Math.min(1, Math.max(0.08, r.roiMultiple / maxRoi));
      const baseSize = isMobile
        ? Math.round(10 + Math.sqrt(normRatio) * 8)
        : Math.round(11 + Math.sqrt(normRatio) * 11);

      const nearRight = r.annualCostWan > xAxis.min + xSpan * 0.72;
      const justLeftOfAvg = r.annualCostWan < avgX && avgX - r.annualCostWan < xSpan * 0.17;
      const labelPos: 'left' | 'right' = nearRight || justLeftOfAvg ? 'left' : 'right';

      return {
        value: [r.annualCostWan, r.attributedOutputWan, r.roiMultiple],
        empId: r.empId,
        row: r,
        symbolSize: isFocused ? baseSize + 4 : baseSize,
        itemStyle: {
          color: meta.color,
          borderColor: '#FFFFFF',
          borderWidth: isFocused ? 3 : 2.2,
          shadowBlur: isFocused ? 18 : 8,
          shadowOffsetY: isFocused ? 4 : 2,
          shadowColor: isFocused ? meta.shadowRgba : 'rgba(15, 23, 42, 0.14)',
          opacity: dimmed ? 0.18 : 0.94,
        },
        label: {
          show: !denseMode || isFocused,
          position: labelPos,
          distance: isMobile ? 6 : 7,
          opacity: dimmed ? 0.2 : 1,
          formatter: isMobile
            ? `{name|${r.name}}`
            : `{name|${r.name}} {roi|${r.roiMultiple.toFixed(1)}x}`,
          rich: {
            name: {
              color: isFocused ? '#0F172A' : '#334155',
              fontSize: isMobile ? 10.5 : 11.5,
              fontWeight: isFocused ? 700 : 600,
              textBorderColor: '#FFFFFF',
              textBorderWidth: 3.5,
            },
            roi: {
              color: isFocused ? meta.textMuted : '#94A3B8',
              fontSize: 10.5,
              fontWeight: isFocused ? 700 : 500,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              textBorderColor: '#FFFFFF',
              textBorderWidth: 3,
              padding: [0, 0, 0, 2],
            },
          },
        },
      };
    });

    const focusedRow = effectiveFocusId
      ? rows.find((r) => r.empId === effectiveFocusId) || null
      : null;

    const focusedPulseData = focusedRow
      ? [
          {
            value: [focusedRow.annualCostWan, focusedRow.attributedOutputWan],
            symbolSize: isMobile ? 16 : 20,
            itemStyle: {
              color: ROI_QUADRANT_META[focusedRow.quadrant].color,
            },
          },
        ]
      : [];

    const markLineData: unknown[] = [
      {
        xAxis: avgX,
        lineStyle: { color: '#CBD5E1', width: 1, type: [4, 4] },
        label: {
          show: true,
          position: 'end',
          rotate: 0,
          distance: 7,
          formatter: `成本均值 ¥${fmtWanPrecise(avgX)}万`,
          color: '#94A3B8',
          fontSize: isMobile ? 9.5 : 10.5,
          fontWeight: 500,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        },
      },
      {
        yAxis: avgY,
        lineStyle: { color: '#CBD5E1', width: 1, type: [4, 4] },
        label: {
          show: true,
          position: 'insideStartTop',
          distance: 4,
          formatter: `产出均值 ¥${Math.round(avgY).toLocaleString('zh-CN')}万`,
          color: '#94A3B8',
          fontSize: isMobile ? 9.5 : 10.5,
          fontWeight: 500,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        },
      },
      ...(slopeSegment ? [[slopeSegment[0], slopeSegment[1]]] : []),
    ];

    return {
      animationDuration: 380,
      animationDurationUpdate: 220,
      animationEasing: 'cubicOut',
      grid: isMobile
        ? { left: 46, right: 16, top: 34, bottom: 40, containLabel: false }
        : { left: 58, right: 24, top: 34, bottom: 44, containLabel: false },
      tooltip: {
        trigger: 'item',
        confine: true,
        enterable: false,
        backgroundColor: 'rgba(255, 255, 255, 0.98)',
        borderColor: '#E2E8F0',
        borderWidth: 1,
        padding: [12, 14],
        extraCssText:
          'border-radius: 12px; backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); box-shadow: 0 18px 40px -10px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.04); min-width: 242px; max-width: 296px;',
        axisPointer: {
          type: 'cross',
          lineStyle: { color: '#E2E8F0', width: 1, type: 'dashed' },
          crossStyle: { color: '#E2E8F0', width: 1, type: 'dashed' },
          label: { show: false },
        },
        formatter: (raw: unknown) => {
          const item = raw as { data?: { row?: EmployeeTalentRoiRow } };
          const r = item?.data?.row;
          if (!r) return '';
          const meta = ROI_QUADRANT_META[r.quadrant];
          const gradeStyle = gradeBadgeStyle(r.perfGrade);
          const deltaRoi = Number((r.roiMultiple - avgRoi).toFixed(1));
          const deltaColor = deltaRoi > 0 ? '#0F8A5F' : deltaRoi < 0 ? '#DC2626' : '#64748B';
          const deltaText =
            deltaRoi === 0
              ? '持平'
              : `${deltaRoi > 0 ? '+' : ''}${deltaRoi.toFixed(1)}x`;
          return `
            <div style="font-family: Figtree, 'PingFang SC', -apple-system, sans-serif;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:8px;border-bottom:1px solid #F1F5F9;">
                <div style="min-width:0;">
                  <div style="display:flex;align-items:center;gap:6px;">
                    <span style="font-size:13px;font-weight:700;color:#0F172A;">${escapeTooltipHtml(r.name)}</span>
                    <span style="font-size:10px;font-weight:700;color:${gradeStyle.color};background:${gradeStyle.bg};border-radius:4px;padding:1px 5px;">${escapeTooltipHtml(r.perfGrade)}</span>
                  </div>
                  <div style="font-size:11px;color:#64748B;margin-top:2px;">${escapeTooltipHtml(r.track)} · ${escapeTooltipHtml(r.dept)}</div>
                </div>
                <span style="flex-shrink:0;display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;color:${meta.textMuted};">
                  <span style="width:6px;height:6px;border-radius:999px;background:${meta.color};display:inline-block;"></span>
                  ${escapeTooltipHtml(meta.shortLabel)}
                </span>
              </div>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:9px 0;border-bottom:1px solid #F1F5F9;font-variant-numeric:tabular-nums;">
                <div>
                  <div style="font-size:10px;color:#94A3B8;">年化成本</div>
                  <div style="font-size:12.5px;font-weight:600;color:#334155;margin-top:2px;">¥${fmtWanPrecise(r.annualCostWan)}万</div>
                </div>
                <div>
                  <div style="font-size:10px;color:#94A3B8;">业务产出</div>
                  <div style="font-size:12.5px;font-weight:700;color:#0F172A;margin-top:2px;">¥${fmtWanPrecise(r.attributedOutputWan)}万</div>
                </div>
                <div>
                  <div style="font-size:10px;color:#94A3B8;">投入产出比</div>
                  <div style="font-size:13px;font-weight:700;color:${meta.color};margin-top:2px;">${r.roiMultiple.toFixed(1)}x</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;padding-top:7px;font-size:11px;font-variant-numeric:tabular-nums;">
                <span style="color:#94A3B8;">对比团队均效 (${avgRoi.toFixed(1)}x)</span>
                <span style="font-weight:700;color:${deltaColor};">${deltaText}</span>
              </div>
              <div style="margin-top:6px;font-size:11px;line-height:1.45;color:#64748B;white-space:normal;">${escapeTooltipHtml(r.outputNote)}</div>
              ${
                !isMobile
                  ? '<div style="margin-top:7px;font-size:10.5px;font-weight:600;color:#2356D8;">点击进入 360° 档案 →</div>'
                  : ''
              }
            </div>
          `;
        },
      },
      xAxis: {
        type: 'value',
        name: '年化人力成本（万元）',
        nameLocation: 'middle',
        nameGap: isMobile ? 25 : 28,
        nameTextStyle: {
          color: '#94A3B8',
          fontSize: isMobile ? 10 : 10.5,
          fontWeight: 500,
        },
        min: xAxis.min,
        max: xAxis.max,
        interval: xAxis.interval,
        axisLine: { show: true, lineStyle: { color: '#E2E8F0', width: 1 } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          color: '#94A3B8',
          fontSize: isMobile ? 10 : 10.5,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          formatter: (v: number) => `¥${v}万`,
        },
      },
      yAxis: {
        type: 'value',
        name: '业务产出（万元）',
        nameLocation: 'end',
        nameGap: 12,
        nameTextStyle: {
          color: '#94A3B8',
          fontSize: isMobile ? 10 : 10.5,
          fontWeight: 500,
          align: 'left',
          padding: [0, 0, 0, isMobile ? -34 : -42],
        },
        min: yAxis.min,
        max: yAxis.max,
        interval: yAxis.interval,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: true, lineStyle: { color: '#F1F5F9', type: 'solid' } },
        axisLabel: {
          color: '#94A3B8',
          fontSize: isMobile ? 10 : 10.5,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          formatter: (v: number) => (v === 0 ? '0' : `${v}万`),
        },
      },
      series: [
        {
          name: '象限背景',
          type: 'scatter',
          silent: true,
          z: 1,
          data: [],
          markArea: {
            silent: true,
            data: [
              [
                {
                  name: isMobile ? '低薪洼地' : '高产低薪洼地',
                  xAxis: xAxis.min,
                  yAxis: avgY,
                  itemStyle: { color: resolveAreaTint('高产低薪洼地') },
                  label: {
                    show: true,
                    position: 'insideTopLeft',
                    distance: 8,
                    color: resolveCornerColor('高产低薪洼地'),
                    fontSize: isMobile ? 9.5 : 10.5,
                    fontWeight: 600,
                  },
                },
                { xAxis: avgX, yAxis: yAxis.max },
              ],
              [
                {
                  name: isMobile ? '领航标杆' : '高产领航标杆',
                  xAxis: avgX,
                  yAxis: avgY,
                  itemStyle: { color: resolveAreaTint('高产领航标杆') },
                  label: {
                    show: true,
                    position: 'insideTopRight',
                    distance: 8,
                    color: resolveCornerColor('高产领航标杆'),
                    fontSize: isMobile ? 9.5 : 10.5,
                    fontWeight: 600,
                  },
                },
                { xAxis: xAxis.max, yAxis: yAxis.max },
              ],
              [
                {
                  name: isMobile ? '新锐成长' : '新锐蓄力成长',
                  xAxis: xAxis.min,
                  yAxis: yAxis.min,
                  itemStyle: { color: resolveAreaTint('新锐蓄力成长') },
                  label: {
                    show: true,
                    position: 'insideBottomLeft',
                    distance: 8,
                    color: resolveCornerColor('新锐蓄力成长'),
                    fontSize: isMobile ? 9.5 : 10.5,
                    fontWeight: 600,
                  },
                },
                { xAxis: avgX, yAxis: avgY },
              ],
              [
                {
                  name: isMobile ? '效能关注' : '高薪低效关注',
                  xAxis: avgX,
                  yAxis: yAxis.min,
                  itemStyle: { color: resolveAreaTint('高薪低效关注') },
                  label: {
                    show: true,
                    position: 'insideBottomRight',
                    distance: 8,
                    color: resolveCornerColor('高薪低效关注'),
                    fontSize: isMobile ? 9.5 : 10.5,
                    fontWeight: 600,
                  },
                },
                { xAxis: xAxis.max, yAxis: avgY },
              ],
            ],
          },
          markLine: {
            silent: true,
            symbol: ['none', 'none'],
            animation: false,
            lineStyle: { color: 'rgba(35, 86, 216, 0.22)', width: 1.15, type: [4, 4] },
            data: markLineData as never,
          },
        },
        {
          name: '聚焦脉动',
          type: 'effectScatter',
          silent: true,
          z: 4,
          showEffectOn: 'render',
          rippleEffect: {
            scale: 2.6,
            period: 3.0,
            brushType: 'stroke',
          },
          data: focusedPulseData,
        },
        {
          name: '组织人效分布',
          type: 'scatter',
          z: 6,
          cursor: 'pointer',
          labelLayout: {
            moveOverlap: 'shiftY',
            hideOverlap: false,
          },
          labelLine: {
            show: true,
            length2: 6,
            lineStyle: { color: '#E2E8F0', width: 1 },
          },
          emphasis: {
            scale: 1.18,
            itemStyle: {
              borderWidth: 3,
              shadowBlur: 18,
              shadowColor: 'rgba(15, 23, 42, 0.22)',
            },
          },
          data: scatterData,
        },
      ],
    };
  }, [rows, stats, slopeSegment, activeHighlightQuad, effectiveFocusId, isMobile]);

  const chartEvents = useMemo(
    () => ({
      mouseover: (params: unknown) => {
        const empId = (params as { data?: { empId?: string } })?.data?.empId;
        if (empId) {
          setInternalFocusId(empId);
          onFocusEmployee?.(empId);
        }
      },
      mouseout: () => {
        setInternalFocusId(null);
        onFocusEmployee?.(null);
      },
      click: (params: unknown) => {
        const empId = (params as { data?: { empId?: string } })?.data?.empId;
        if (!empId) return;
        if (isMobile) {
          setTappedId((prev) => (prev === empId ? null : empId));
        } else {
          onSelectEmployee(empId);
        }
      },
    }),
    [isMobile, onFocusEmployee, onSelectEmployee]
  );

  const tappedRow = isMobile && tappedId ? rows.find((r) => r.empId === tappedId) || null : null;

  const chartBody = (
    <>
      <div className="px-2 pb-1 pt-1 sm:px-3 sm:pt-1.5">
        <EChart
          option={option}
          height={isMobile ? 276 : 320}
          dotGrid
          empty={rows.length === 0}
          emptyText="当前范围内暂无在岗人效数据"
          onEvents={chartEvents}
        />
      </div>

      {/* 移动端点击节点后展示精简聚焦条与 360° 跳转 */}
      {tappedRow && (
        <div className="mx-3 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-2">
            <AvatarChip name={tappedRow.name} size="sm" />
            <span className="font-semibold text-slate-900">{tappedRow.name}</span>
            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-600">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: ROI_QUADRANT_META[tappedRow.quadrant].color }}
              />
              {ROI_QUADRANT_META[tappedRow.quadrant].shortLabel}
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span className="text-slate-500">¥{fmtWanPrecise(tappedRow.annualCostWan)}万</span>
            <span className="font-semibold text-slate-900">
              ¥{fmtWanPrecise(tappedRow.attributedOutputWan)}万
            </span>
            <span
              className="font-bold"
              style={{ color: ROI_QUADRANT_META[tappedRow.quadrant].color }}
            >
              {tappedRow.roiMultiple.toFixed(1)}x
            </span>
            <button
              type="button"
              onClick={() => onSelectEmployee(tappedRow.empId)}
              className="font-sans text-[11px] font-semibold text-[#2356D8]"
            >
              档案 →
            </button>
          </div>
        </div>
      )}
    </>
  );

  if (embedded) {
    return chartBody;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      {chartBody}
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
        className="w-full rounded-xl oa-chart-dot-grid-subtle"
        role="group"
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
              tabIndex={0}
              role="button"
              aria-pressed={isSelected}
              aria-label={`${s.grade} 级 ${s.count} 人，占 ${s.actualPct}%`}
              onFocus={() => setHovered(s.grade)}
              onBlur={() => setHovered(null)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onSelectGrade(isSelected ? '全部' : s.grade);
              }}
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
                  style={{
                    filter:
                      hovered === s.grade || isSelected
                        ? `drop-shadow(0 0 10px ${s.topColor}58)`
                        : 'none',
                    transition: 'filter 160ms ease',
                  }}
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

  if (sorted.length === 0) return <div role="status" className="py-8 text-center text-xs text-slate-500">暂无年度成长记录</div>;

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

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-xl oa-chart-dot-grid-subtle">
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
          <path
            d={salLine}
            fill="none"
            stroke="#2356D8"
            strokeWidth="2.4"
            strokeLinecap="round"
            style={{ filter: 'drop-shadow(0 3px 6px rgba(35,86,216,0.36))' }}
          />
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
              tabIndex={0}
              role="group"
              aria-label={`${r.year} 年，月薪 ${r.salaryMonthlyAfter} 元，绩效 ${r.perfScore} 分`}
              onFocus={() => setHoveredYear(r.year)}
              onBlur={() => setHoveredYear(null)}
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
                  aria-expanded={expanded}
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
              tabIndex={0}
              onFocus={() => setHoveredDept(d.dept)}
              onBlur={() => setHoveredDept(null)}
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
