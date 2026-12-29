import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as echarts from 'echarts/core';
import {
  BarChart,
  EffectScatterChart,
  FunnelChart,
  GaugeChart,
  LineChart,
  PieChart,
  RadarChart,
  ScatterChart,
} from 'echarts/charts';
import {
  DataZoomComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  PolarComponent,
  RadarComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption, TooltipComponentOption } from 'echarts';

echarts.use([
  BarChart,
  EffectScatterChart,
  LineChart,
  PieChart,
  FunnelChart,
  RadarChart,
  GaugeChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  GraphicComponent,
  DataZoomComponent,
  RadarComponent,
  PolarComponent,
  CanvasRenderer,
]);

/**
 * 2026 商业化企业 OA · 商务蓝铂数据可视化色阶与设计 Token
 */
export const OA_CHART_COLORS = {
  cobalt: '#2356D8',
  cobaltLight: '#4C7CF3',
  cobaltDeep: '#1B44B0',
  cobaltSoft: '#C7D8FE',
  emerald: '#0F8A5F',
  emeraldLight: '#22B07D',
  amber: '#D97706',
  amberLight: '#F59E0B',
  teal: '#0E7490',
  tealLight: '#06B6D4',
  crimson: '#DC2626',
  indigo: '#4338CA',
  sky: '#0284C7',
  slate: '#94A3B8',
  slateLight: '#CBD5E1',
  track: '#F1F5F9',
  grid: '#E8EDF5',
  border: '#DCE3EE',
  ink: '#0F172A',
  inkSecondary: '#475569',
  muted: '#64748B',
} as const;

export const OA_CATEGORICAL_PALETTE = [
  OA_CHART_COLORS.cobalt,
  OA_CHART_COLORS.emerald,
  OA_CHART_COLORS.amber,
  OA_CHART_COLORS.teal,
  OA_CHART_COLORS.indigo,
  OA_CHART_COLORS.sky,
  OA_CHART_COLORS.crimson,
  '#0D9488',
  '#B45309',
  '#64748B',
];

/** 垂直柔和渐变（用于柱状图顶部光泽层次） */
export function vGradient(topColor: string, bottomColor: string) {
  return new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: topColor },
    { offset: 1, color: bottomColor },
  ]);
}

/** 水平柔和渐变（用于横向排行柱图） */
export function hGradient(leftColor: string, rightColor: string) {
  return new echarts.graphic.LinearGradient(0, 0, 1, 0, [
    { offset: 0, color: leftColor },
    { offset: 1, color: rightColor },
  ]);
}

/** 2026 现代 BI 面积图垂直透明衰减渐变（0–26% 柔和层次） */
export function areaFade(rgb: string, topAlpha = 0.24, bottomAlpha = 0.01) {
  return new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: `rgba(${rgb}, ${topAlpha})` },
    { offset: 0.72, color: `rgba(${rgb}, ${Math.max(bottomAlpha, topAlpha * 0.22)})` },
    { offset: 1, color: `rgba(${rgb}, ${bottomAlpha})` },
  ]);
}

/** EvilCharts 2026 光学发光折线样式（柔和投影光晕，让趋势曲线与发光环视觉同源） */
export function glowLineStyle(color: string, width = 2.4) {
  const shadowColor =
    color.startsWith('#') && color.length === 7 ? `${color}52` : 'rgba(35, 86, 216, 0.32)';
  return {
    color,
    width,
    shadowBlur: 10,
    shadowOffsetY: 4,
    shadowColor,
  };
}

/** 百分比右 Y 轴均匀刻度计算（确保 100% 达标线始终严丝合缝落在整数网格线上，杜绝 0/30/60/90/120/140 不均断档） */
export function computeNicePercentAxis(peakPct: number, minMax = 125) {
  const safePeak = Math.max(100, Number.isFinite(peakPct) ? peakPct : 100);
  const rawMax = Math.max(minMax, safePeak + 18);
  const interval = rawMax <= 150 ? 25 : rawMax <= 300 ? 50 : 100;
  const max = Math.ceil(rawMax / interval) * interval;
  return { max, interval };
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveMarkerColor(color: unknown): string {
  if (typeof color === 'string') return color;
  if (color && typeof color === 'object' && 'colorStops' in color) {
    const stops = (color as { colorStops?: { color: string }[] }).colorStops;
    if (stops && stops.length > 0) return stops[0].color;
  }
  return OA_CHART_COLORS.cobalt;
}

interface AxisTooltipItem {
  seriesName?: string;
  name?: string;
  value?: unknown;
  color?: unknown;
  dataIndex?: number;
}

/**
 * 2026 商业化磨砂玻璃多维悬停卡片 Tooltip（类轴图表）
 */
export function createRichAxisTooltip(opts?: {
  unit?: string;
  pointerType?: 'shadow' | 'line' | 'none';
  showTotal?: boolean;
  totalLabel?: string;
  dark?: boolean;
  valueFormatter?: (value: number, seriesName: string) => string;
  footerFormatter?: (items: AxisTooltipItem[]) => string | null;
}): TooltipComponentOption {
  const unit = opts?.unit ?? '';
  const pointerType = opts?.pointerType ?? 'shadow';
  const isDark = Boolean(opts?.dark);
  const fmt = (val: number, seriesName: string) =>
    opts?.valueFormatter
      ? opts.valueFormatter(val, seriesName)
      : `${Number.isFinite(val) ? val.toLocaleString('zh-CN') : val}${unit}`;

  const titleColor = isDark ? '#F8FAFC' : '#0F172A';
  const labelColor = isDark ? '#94A3B8' : '#475569';
  const valColor = isDark ? '#F8FAFC' : '#0F172A';
  const divColor = isDark ? 'rgba(148,163,184,0.16)' : '#EDF2F7';
  const totalColor = isDark ? '#38BDF8' : '#2356D8';

  return {
    trigger: 'axis',
    confine: true,
    axisPointer:
      pointerType === 'shadow'
        ? {
            type: 'shadow',
            shadowStyle: { color: isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(35, 86, 216, 0.045)' },
          }
        : pointerType === 'line'
        ? {
            type: 'line',
            lineStyle: { color: isDark ? 'rgba(148, 163, 184, 0.45)' : '#94A3B8', width: 1, type: 'dashed' },
          }
        : { type: 'none' },
    backgroundColor: isDark ? 'rgba(7, 17, 36, 0.92)' : 'rgba(255, 255, 255, 0.96)',
    borderColor: isDark ? 'rgba(148, 163, 184, 0.22)' : '#DCE3EE',
    borderWidth: 1,
    padding: [10, 13],
    extraCssText: isDark
      ? 'border-radius: 12px; backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); box-shadow: 0 16px 36px rgba(2, 6, 23, 0.62); min-width: 164px;'
      : 'border-radius: 12px; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: 0 12px 30px rgba(15, 23, 42, 0.11); min-width: 156px;',
    formatter: (raw: unknown) => {
      const items = (Array.isArray(raw) ? raw : [raw]).filter(Boolean) as AxisTooltipItem[];
      if (!items.length) return '';
      const title = escapeHtml(items[0].name ?? '');
      let numericSum = 0;

      const rowsHtml = items
        .map((it) => {
          const v = Number(it.value);
          if (Number.isFinite(v)) numericSum += v;
          const dot = resolveMarkerColor(it.color);
          const sName = escapeHtml(it.seriesName || '');
          const display = escapeHtml(fmt(v, it.seriesName || ''));
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;margin-top:5px;font-size:12px;line-height:1.35;">
            <span style="display:inline-flex;align-items:center;gap:6px;color:${labelColor};">
              <span style="width:7px;height:7px;border-radius:999px;background:${dot};box-shadow:0 0 6px ${dot}66;flex-shrink:0;"></span>
              <span>${sName}</span>
            </span>
            <span style="font-weight:600;color:${valColor};font-variant-numeric:tabular-nums;">${display}</span>
          </div>`;
        })
        .join('');

      let footerHtml = '';
      if (opts?.footerFormatter) {
        const custom = opts.footerFormatter(items);
        if (custom) {
          footerHtml = `<div style="margin-top:7px;padding-top:6px;border-top:1px solid ${divColor};font-size:11.5px;color:${labelColor};">${custom}</div>`;
        }
      } else if (opts?.showTotal && items.length > 1) {
        footerHtml = `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:7px;padding-top:6px;border-top:1px solid ${divColor};font-size:11.5px;">
          <span style="color:${labelColor};font-weight:500;">${escapeHtml(opts.totalLabel || '合计')}</span>
          <span style="font-weight:700;color:${totalColor};font-variant-numeric:tabular-nums;">${escapeHtml(fmt(numericSum, '合计'))}</span>
        </div>`;
      }

      return `<div style="font-family:Figtree,'PingFang SC',sans-serif;">
        <div style="font-size:12px;font-weight:600;color:${titleColor};padding-bottom:5px;border-bottom:1px solid ${divColor};">${title}</div>
        ${rowsHtml}
        ${footerHtml}
      </div>`;
    },
  };
}

/**
 * 2026 商业化单点悬停卡片 Tooltip（环形图/漏斗图等）
 */
export function createRichItemTooltip(opts?: {
  unit?: string;
  total?: number;
  extraFormatter?: (name: string, value: number, percent?: number) => string | null;
}): TooltipComponentOption {
  const unit = opts?.unit ?? '';
  return {
    trigger: 'item',
    confine: true,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderColor: '#DCE3EE',
    borderWidth: 1,
    padding: [10, 13],
    extraCssText:
      'border-radius: 12px; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: 0 12px 30px rgba(15, 23, 42, 0.11); min-width: 144px;',
    formatter: (raw: unknown) => {
      const it = raw as { name?: string; value?: unknown; percent?: number; color?: unknown };
      const name = escapeHtml(it?.name ?? '');
      const val = Number(it?.value ?? 0);
      const dot = resolveMarkerColor(it?.color);
      const pct =
        typeof it?.percent === 'number'
          ? it.percent
          : opts?.total && opts.total > 0
          ? Number(((val / opts.total) * 100).toFixed(1))
          : undefined;
      const extra = opts?.extraFormatter ? opts.extraFormatter(String(it?.name ?? ''), val, pct) : null;

      return `<div style="font-family:Figtree,'PingFang SC',sans-serif;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
          <span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#0F172A;">
            <span style="width:8px;height:8px;border-radius:999px;background:${dot};"></span>
            ${name}
          </span>
          ${
            pct !== undefined
              ? `<span style="background:#EEF3FF;color:#1D46B8;padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums;">${pct}%</span>`
              : ''
          }
        </div>
        <div style="margin-top:6px;font-size:15px;font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">
          ${val.toLocaleString('zh-CN')}<span style="font-size:11px;font-weight:500;color:#64748B;margin-left:2px;">${escapeHtml(unit)}</span>
        </div>
        ${
          extra
            ? `<div style="margin-top:5px;padding-top:5px;border-top:1px solid #EDF2F7;font-size:11px;color:#64748B;">${extra}</div>`
            : ''
        }
      </div>`;
    },
  };
}

export interface DonutDatum {
  name: string;
  value: number;
  color: string;
}

/**
 * 2026 分段圆角环形图工厂（padAngle 呼吸间隙 + 中心核心指标 + 右侧结构化图例）
 */
export function createDonutOption(opts: {
  data: DonutDatum[];
  centerValue?: string | number;
  centerLabel?: string;
  unit?: string;
}): EChartsOption {
  const total = opts.data.reduce((s, d) => s + d.value, 0);
  const unit = opts.unit ?? '';
  const dataMap = new Map(opts.data.map((d) => [d.name, d.value]));
  const maxNameLen = Math.max(...opts.data.map((d) => d.name.length), 4);
  const isLongName = maxNameLen >= 6;
  const nameWidth = isLongName ? Math.min(104, maxNameLen * 12 + 6) : 68;
  const centerX = isLongName ? '24%' : '28%';
  const titleLeft = isLongName ? '23%' : '27%';

  return {
    animationDuration: 420,
    tooltip: createRichItemTooltip({ unit, total }),
    title: {
      text: String(opts.centerValue ?? total),
      subtext: opts.centerLabel ?? '总计',
      left: titleLeft,
      top: '39%',
      textAlign: 'center',
      itemGap: 3,
      textStyle: {
        fontSize: 21,
        fontWeight: 700,
        color: OA_CHART_COLORS.ink,
        fontFamily: 'Figtree, "PingFang SC", sans-serif',
      },
      subtextStyle: {
        fontSize: 11,
        fontWeight: 500,
        color: OA_CHART_COLORS.muted,
      },
    },
    legend: {
      orient: 'vertical',
      right: '3%',
      top: 'middle',
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      itemGap: 11,
      formatter: (name: string) => {
        const v = dataMap.get(name) ?? 0;
        const pct = total > 0 ? Math.round((v / total) * 100) : 0;
        return `{name|${name}}{val|${v}${unit}}{pct|${pct}%}`;
      },
      textStyle: {
        rich: {
          name: { color: '#334155', fontSize: 12, fontWeight: 500, width: nameWidth, padding: [0, 8, 0, 0] },
          val: { color: '#0F172A', fontSize: 12, fontWeight: 600, align: 'right', width: 44, padding: [0, 6, 0, 0] },
          pct: { color: '#64748B', fontSize: 11, align: 'right', width: 32 },
        },
      },
    },
    series: [
      {
        type: 'pie',
        radius: ['52%', '74%'],
        center: [centerX, '50%'],
        padAngle: 3,
        animationDuration: 420,
        avoidLabelOverlap: true,
        itemStyle: {
          borderRadius: 6,
          borderColor: '#FFFFFF',
          borderWidth: 2,
        },
        label: { show: false },
        labelLine: { show: false },
        emphasis: {
          scale: true,
          scaleSize: 5,
          itemStyle: {
            shadowBlur: 14,
            shadowColor: 'rgba(15, 23, 42, 0.14)',
          },
        },
        data: opts.data.map((d) => ({
          name: d.name,
          value: d.value,
          itemStyle: { color: d.color },
        })),
      },
    ],
  };
}

let themeRegistered = false;
function ensureCommercialTheme() {
  if (themeRegistered) return;
  echarts.registerTheme('commercial-oa-2026', {
    color: OA_CATEGORICAL_PALETTE,
    backgroundColor: 'transparent',
    animationDuration: 520,
    animationEasing: 'cubicOut',
    textStyle: {
      fontFamily:
        'Figtree, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, sans-serif',
      color: OA_CHART_COLORS.inkSecondary,
    },
    title: {
      textStyle: { color: OA_CHART_COLORS.ink, fontWeight: 600, fontSize: 14 },
      subtextStyle: { color: OA_CHART_COLORS.muted, fontSize: 12 },
    },
    legend: {
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      itemGap: 16,
      textStyle: { color: OA_CHART_COLORS.inkSecondary, fontSize: 11.5, fontWeight: 500 },
    },
    tooltip: {
      confine: true,
      backgroundColor: 'rgba(255, 255, 255, 0.96)',
      borderColor: OA_CHART_COLORS.border,
      borderWidth: 1,
      padding: [10, 13],
      textStyle: { color: OA_CHART_COLORS.ink, fontSize: 12 },
      extraCssText:
        'border-radius: 12px; backdrop-filter: blur(12px); box-shadow: 0 12px 30px rgba(15, 23, 42, 0.11);',
    },
    categoryAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11.5, margin: 10 },
      splitLine: { show: false },
    },
    valueAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: 'rgba(226, 232, 240, 0.62)', width: 1 } },
    },
    line: {
      smooth: 0.34,
      symbol: 'circle',
      symbolSize: 6.5,
      showSymbol: true,
      lineStyle: { width: 2.4 },
    },
    bar: {
      barMaxWidth: 26,
      itemStyle: { borderRadius: [7, 7, 2, 2] },
    },
  });

  echarts.registerTheme('dark-command', {
    color: [
      '#38BDF8',
      '#2356D8',
      '#10B981',
      '#F59E0B',
      '#818CF8',
      '#06B6D4',
      '#F43F5E',
      '#14B8A6',
    ],
    backgroundColor: 'transparent',
    animationDuration: 460,
    animationEasing: 'cubicOut',
    textStyle: {
      fontFamily:
        'Figtree, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, sans-serif',
      color: '#CBD5E1',
    },
    title: {
      textStyle: { color: '#F8FAFC', fontWeight: 600, fontSize: 13.5 },
      subtextStyle: { color: '#8BA3C7', fontSize: 11.5 },
    },
    legend: {
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      itemGap: 14,
      textStyle: { color: '#94A3B8', fontSize: 11, fontWeight: 500 },
    },
    tooltip: {
      confine: true,
      backgroundColor: 'rgba(6, 13, 28, 0.94)',
      borderColor: 'rgba(148, 163, 184, 0.18)',
      borderWidth: 1,
      padding: [10, 14],
      textStyle: { color: '#F8FAFC', fontSize: 12 },
      extraCssText:
        'border-radius: 12px; backdrop-filter: blur(18px); box-shadow: 0 20px 44px rgba(2, 6, 23, 0.72);',
    },
    categoryAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#8BA3C7', fontSize: 11, margin: 9 },
      splitLine: { show: false },
    },
    valueAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#8BA3C7', fontSize: 11 },
      splitLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.11)', type: 'dashed' } },
    },
    line: {
      smooth: 0.34,
      symbol: 'circle',
      symbolSize: 5,
      showSymbol: false,
      lineStyle: { width: 2.3 },
    },
    bar: {
      barMaxWidth: 24,
      itemStyle: { borderRadius: [6, 6, 0, 0] },
    },
  });
  themeRegistered = true;
}

interface EChartProps {
  option: EChartsOption;
  height?: number | string;
  className?: string;
  loading?: boolean;
  empty?: boolean;
  emptyText?: string;
  theme?: 'commercial-oa-2026' | 'dark-command';
  /** 开启 EvilCharts 极细点阵画布（仅浅色主题生效） */
  dotGrid?: boolean;
  onEvents?: Record<string, (params: unknown) => void>;
  onChartReady?: (instance: echarts.ECharts) => void;
}

/**
 * 统一增强 ECharts 配置：
 * - 强制 tooltip.confine = true，防止窄屏浮层裁切
 * - 开启 dotGrid（浅色商业主题）时，自动将杂乱重虚线网格柔化为极细呼吸横线，避免与点阵画布双网格打架，并统一精致圆点图例与清爽底轴线
 */
function enhanceChartOption(
  option: EChartsOption,
  opts: { dotGrid: boolean; isDark: boolean }
): EChartsOption {
  if (!option || typeof option !== 'object') return option;
  let next: EChartsOption = { ...option };

  // 1. Confine tooltip
  const rawTooltip = next.tooltip;
  if (Array.isArray(rawTooltip)) {
    next.tooltip = rawTooltip.map((item) =>
      item && typeof item === 'object' ? { confine: true, ...item } : item
    );
  } else if (typeof rawTooltip === 'object' && rawTooltip !== null) {
    next.tooltip = { confine: true, ...rawTooltip };
  }

  // 2. EvilCharts 浅色点阵画布去噪精修
  if (opts.dotGrid && !opts.isDark) {
    const softenAxis = (ax: unknown) => {
      if (!ax || typeof ax !== 'object') return ax;
      const obj = ax as Record<string, unknown>;
      const sl = obj.splitLine as Record<string, unknown> | undefined;
      if (sl && sl.show === false) return ax;
      if (obj.type === 'category') {
        return {
          ...obj,
          axisTick: { show: false },
          axisLine: { show: true, lineStyle: { color: '#E2E8F0', width: 1 } },
        };
      }
      return {
        ...obj,
        splitLine: {
          ...(sl || {}),
          lineStyle: {
            color: 'rgba(226, 232, 240, 0.56)',
            width: 1,
            type: 'solid',
          },
        },
      };
    };

    if (Array.isArray(next.yAxis)) {
      next.yAxis = next.yAxis.map(softenAxis) as EChartsOption['yAxis'];
    } else if (next.yAxis && typeof next.yAxis === 'object') {
      next.yAxis = softenAxis(next.yAxis) as EChartsOption['yAxis'];
    }

    if (
      next.xAxis &&
      typeof next.xAxis === 'object' &&
      !Array.isArray(next.xAxis) &&
      (next.xAxis as Record<string, unknown>).type === 'category'
    ) {
      const xObj = next.xAxis as Record<string, unknown>;
      next.xAxis = {
        ...xObj,
        axisTick: { show: false },
        axisLine: { show: true, lineStyle: { color: '#E2E8F0', width: 1 } },
      } as EChartsOption['xAxis'];
    }

    if (next.legend && typeof next.legend === 'object' && !Array.isArray(next.legend)) {
      const lg = next.legend as Record<string, unknown>;
      if (lg.show !== false) {
        next.legend = {
          icon: 'circle',
          itemWidth: 8,
          itemHeight: 8,
          itemGap: 16,
          ...lg,
          textStyle: {
            color: '#475569',
            fontWeight: 500,
            ...((lg.textStyle as Record<string, unknown>) || {}),
          },
        } as EChartsOption['legend'];
      }
    }
  }

  return next;
}

/**
 * Apache ECharts 6.1 按需树摇 React 容器（支持 rAF 节流自适应、默认 tooltip.confine、加载态、空态与事件下钻）。
 */
export const EChart: React.FC<EChartProps> = ({
  option,
  height = 280,
  className = '',
  loading = false,
  empty = false,
  emptyText = '暂无可视化数据',
  theme = 'commercial-oa-2026',
  dotGrid = false,
  onEvents,
  onChartReady,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const eventsRef = useRef(onEvents);
  eventsRef.current = onEvents;
  const readyRef = useRef(onChartReady);
  readyRef.current = onChartReady;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    ensureCommercialTheme();
    const instance = echarts.init(el, theme === 'dark-command' ? 'dark-command' : 'commercial-oa-2026', {
      renderer: 'canvas',
      devicePixelRatio: Math.min(window.devicePixelRatio || 2, 2),
    });
    chartRef.current = instance;
    readyRef.current?.(instance);

    let rafId: number | null = null;
    const scheduleResize = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        if (chartRef.current && !chartRef.current.isDisposed()) {
          chartRef.current.resize();
        }
        rafId = null;
      });
    };

    const observer = new ResizeObserver(scheduleResize);
    observer.observe(el);
    window.addEventListener('orientationchange', scheduleResize, { passive: true });
    scheduleResize();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('orientationchange', scheduleResize);
      if (chartRef.current && !chartRef.current.isDisposed()) {
        chartRef.current.dispose();
      }
      chartRef.current = null;
    };
  }, [theme]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || chart.isDisposed()) return;
    if (loading) {
      const isDark = theme === 'dark-command';
      chart.showLoading('default', {
        text: '数据加载中...',
        color: isDark ? '#38BDF8' : '#2356D8',
        textColor: isDark ? '#CBD5E1' : '#475569',
        maskColor: isDark ? 'rgba(4, 11, 23, 0.72)' : 'rgba(255,255,255,0.72)',
      });
    } else {
      chart.hideLoading();
    }
  }, [loading, theme]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || chart.isDisposed()) return;
    if (empty) {
      chart.clear();
    } else {
      const mergedOption = enhanceChartOption(option, {
        dotGrid,
        isDark: theme === 'dark-command',
      });
      chart.setOption(mergedOption as Parameters<echarts.ECharts['setOption']>[0], { notMerge: true });
    }
  }, [option, empty, dotGrid, theme]);

  useEffect(() => {
    const chart = chartRef.current;
    const handlers = eventsRef.current;
    if (!chart || chart.isDisposed() || !handlers) return;
    const boundEntries = Object.entries(handlers);
    boundEntries.forEach(([ev, fn]) => {
      chart.on(ev, fn as never);
    });
    return () => {
      if (chart.isDisposed()) return;
      boundEntries.forEach(([ev, fn]) => {
        chart.off(ev, fn as never);
      });
    };
  }, [onEvents]);

  return (
    <div
      className={`relative w-full min-w-0 overflow-hidden ${
        dotGrid && theme !== 'dark-command' ? 'oa-chart-dot-grid-subtle rounded-xl' : ''
      } ${className}`}
      style={{ height: typeof height === 'number' ? `${height}px` : height }}
    >
      <div ref={containerRef} className="h-full w-full" />
      {empty && (
        <div
          className={`absolute inset-0 z-10 flex items-center justify-center rounded-lg text-xs ${
            theme === 'dark-command'
              ? 'bg-[#071428]/70 text-slate-400'
              : 'bg-[#F8FAFC] text-slate-400'
          }`}
        >
          {emptyText}
        </div>
      )}
    </div>
  );
};

interface DonutBreakdownProps {
  data: DonutDatum[];
  centerValue?: string | number;
  centerLabel?: string;
  unit?: string;
  layout?: 'side' | 'stacked' | 'auto';
  ringSize?: number;
  activeName?: string;
  /** 外部联动高亮名称（支持与相邻明细行双向悬停聚焦） */
  hoveredName?: string | null;
  onHoverChange?: (name: string | null) => void;
  onSelect?: (name: string) => void;
  showDotGrid?: boolean;
  className?: string;
}

function donutPolar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function donutArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const start = donutPolar(cx, cy, r, startDeg);
  const end = donutPolar(cx, cy, r, endDeg);
  const sweep = Math.abs(endDeg - startDeg);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * EvilCharts 2026 点阵发光圆角环（Retina SVG 发光弧 + 磨砂浮卡图例 + 悬浮玻璃浮层 + 自适应容器宽度）
 */
export const DonutBreakdown: React.FC<DonutBreakdownProps> = ({
  data,
  centerValue,
  centerLabel = '总计',
  unit = '',
  layout = 'side',
  ringSize = 140,
  activeName,
  hoveredName,
  onHoverChange,
  onSelect,
  showDotGrid = true,
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = React.useState<number | null>(null);
  const [internalHoveredIndex, setInternalHoveredIndex] = React.useState<number | null>(null);
  const [arcHovered, setArcHovered] = React.useState(false);

  const externalHoveredIndex = React.useMemo(() => {
    if (!hoveredName) return null;
    const idx = data.findIndex((d) => d.name === hoveredName);
    return idx >= 0 ? idx : null;
  }, [data, hoveredName]);

  const hoveredIndex = internalHoveredIndex ?? externalHoveredIndex;

  const setHover = React.useCallback(
    (idx: number | null, fromArc = false) => {
      setInternalHoveredIndex(idx);
      setArcHovered(fromArc && idx !== null);
      onHoverChange?.(idx !== null ? data[idx]?.name ?? null : null);
    },
    [data, onHoverChange]
  );

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (typeof w === 'number' && w > 0) setContainerWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const nonZeroCount = data.filter((d) => d.value > 0).length;

  const hoveredItem = hoveredIndex !== null ? data[hoveredIndex] : null;
  const hoveredPct =
    hoveredItem && total > 0 ? Math.round((hoveredItem.value / total) * 100) : null;

  const displayCenter = hoveredItem
    ? `${hoveredItem.value.toLocaleString('zh-CN')}${unit}`
    : centerValue !== undefined
    ? String(centerValue)
    : total.toLocaleString('zh-CN');
  const displaySubLabel = hoveredItem ? hoveredItem.name : centerLabel;

  // 容器宽度自适应：当指定 auto，或 side 模式在超窄容器(< ringSize + 136)中自动优雅切换为堆叠，彻底消除挤压
  const minSideWidth = Math.max(252, ringSize + 134);
  const isStacked =
    layout === 'stacked'
      ? true
      : containerWidth !== null && containerWidth < minSideWidth;

  const visualSize = isStacked ? Math.min(ringSize, 134) : ringSize;
  const strokeW = Math.max(8.5, Math.min(11.5, Number((visualSize * 0.088).toFixed(1))));
  const cx = visualSize / 2;
  const cy = visualSize / 2;
  const r = visualSize / 2 - strokeW / 2 - 5;

  const arcs = React.useMemo(() => {
    if (total <= 0) return [];
    const basePad = nonZeroCount > 1 ? 7 : 0;
    let cursor = -90;
    return data.map((d, idx) => {
      const val = Math.max(0, d.value);
      if (val <= 0) {
        return { idx, datum: d, isFull: false, pathD: '', pct: 0 };
      }
      const share = val / total;
      const rawDeg = share * 360;
      const pct = Math.round(share * 100);
      if (nonZeroCount === 1 || rawDeg >= 359.2) {
        cursor += rawDeg;
        return { idx, datum: d, isFull: true, pathD: '', pct };
      }
      const effPad = Math.min(basePad, rawDeg * 0.44);
      const sweep = Math.max(1.8, rawDeg - effPad);
      const startA = cursor + effPad / 2;
      const endA = startA + sweep;
      cursor += rawDeg;
      return {
        idx,
        datum: d,
        isFull: false,
        pathD: donutArcPath(cx, cy, r, startA, endA),
        pct,
      };
    });
  }, [data, total, nonZeroCount, cx, cy, r]);

  const activeColor = hoveredItem?.color || '#2356D8';

  return (
    <div
      ref={hostRef}
      className={`relative w-full min-w-0 ${
        showDotGrid ? 'oa-chart-dot-grid-subtle rounded-xl px-2.5 py-2 sm:px-3 sm:py-2.5' : ''
      } ${className}`}
    >
      {/* 悬浮环段时的磨砂玻璃浮层 */}
      <AnimatePresence>
        {arcHovered && hoveredItem && (
          <motion.div
            key={hoveredItem.name}
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.96 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute right-2 top-1.5 z-20 flex items-center gap-2 rounded-xl border border-[#DCE3EE] bg-white/95 px-2.5 py-1 text-[11px] shadow-[0_10px_26px_rgba(15,23,42,0.12)] backdrop-blur-md"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: hoveredItem.color,
                boxShadow: `0 0 7px ${hoveredItem.color}88`,
              }}
            />
            <span className="max-w-[110px] truncate font-semibold text-slate-800">
              {hoveredItem.name}
            </span>
            <span className="font-bold tabular-nums text-slate-950">
              {hoveredItem.value.toLocaleString('zh-CN')}
              {unit}
            </span>
            <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8]">
              {hoveredPct ?? 0}%
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className={`flex ${
          isStacked
            ? 'flex-col items-center gap-3'
            : 'flex-row items-center justify-center gap-4 sm:gap-5'
        }`}
      >
        {/* 发光圆角 SVG 环形主体（零内圈虚线噪点） */}
        <div
          className="relative shrink-0"
          style={{ width: `${visualSize}px`, height: `${visualSize}px` }}
        >
          <svg
            width={visualSize}
            height={visualSize}
            viewBox={`0 0 ${visualSize} ${visualSize}`}
            className="overflow-visible"
          >
            {/* 极浅底环 */}
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="#EDF2F7"
              strokeWidth={strokeW}
            />

            {total > 0 &&
              arcs.map((seg) => {
                if (seg.datum.value <= 0) return null;
                const isHovered = hoveredIndex === seg.idx;
                const isActive = Boolean(
                  activeName && activeName !== '全部' && activeName === seg.datum.name
                );
                const isDimmed =
                  (hoveredIndex !== null && hoveredIndex !== seg.idx) ||
                  (hoveredIndex === null &&
                    Boolean(activeName && activeName !== '全部' && activeName !== seg.datum.name));
                const glowStyle = isDimmed
                  ? 'none'
                  : isHovered || isActive
                  ? `drop-shadow(0 0 10px ${seg.datum.color}88)`
                  : `drop-shadow(0 2px 6px ${seg.datum.color}4A)`;

                const commonHandlers = {
                  onMouseEnter: () => setHover(seg.idx, true),
                  onMouseLeave: () => setHover(null, false),
                  onClick: () => onSelect?.(seg.datum.name),
                };

                if (seg.isFull) {
                  return (
                    <motion.circle
                      key={seg.datum.name}
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill="none"
                      stroke={seg.datum.color}
                      strokeWidth={isHovered || isActive ? strokeW + 1.5 : strokeW}
                      strokeLinecap="round"
                      transform={`rotate(-90 ${cx} ${cy})`}
                      className={onSelect ? 'cursor-pointer' : 'cursor-default'}
                      initial={{ pathLength: 0, opacity: 0.35 }}
                      animate={{ pathLength: 1, opacity: isDimmed ? 0.24 : 1 }}
                      transition={{
                        pathLength: { duration: 0.72, ease: [0.22, 1, 0.36, 1] },
                        opacity: { duration: 0.18 },
                      }}
                      style={{
                        filter: glowStyle,
                        transition: 'filter 180ms ease, stroke-width 180ms ease',
                      }}
                      {...commonHandlers}
                    />
                  );
                }

                return (
                  <g key={seg.datum.name} {...commonHandlers} className="cursor-pointer">
                    <motion.path
                      d={seg.pathD}
                      fill="none"
                      stroke={seg.datum.color}
                      strokeWidth={isHovered || isActive ? strokeW + 1.8 : strokeW}
                      strokeLinecap="round"
                      initial={{ pathLength: 0, opacity: 0.35 }}
                      animate={{ pathLength: 1, opacity: isDimmed ? 0.24 : 1 }}
                      transition={{
                        pathLength: {
                          duration: 0.68,
                          delay: seg.idx * 0.055,
                          ease: [0.22, 1, 0.36, 1],
                        },
                        opacity: { duration: 0.18 },
                      }}
                      style={{
                        filter: glowStyle,
                        transition: 'filter 180ms ease, stroke-width 180ms ease',
                      }}
                    />
                  </g>
                );
              })}
          </svg>

          {/* 居中动态核心 KPI */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
            <span
              className={`font-bold leading-none tracking-tight tabular-nums transition-colors duration-150 ${
                displayCenter.length >= 6
                  ? 'text-[13.5px]'
                  : displayCenter.length >= 5
                  ? 'text-[15.5px]'
                  : visualSize <= 108
                  ? 'text-[17px]'
                  : 'text-[20px]'
              }`}
              style={{ color: hoveredItem ? activeColor : '#0F172A' }}
            >
              {displayCenter}
            </span>
            <span className="mt-1 max-w-[82%] truncate text-[10px] font-medium leading-tight text-slate-400">
              {displaySubLabel}
            </span>
            {hoveredItem && hoveredPct !== null && visualSize >= 112 && (
              <span
                className="mt-0.5 rounded-full px-1.5 py-[1px] text-[9.5px] font-bold leading-none tabular-nums"
                style={{
                  backgroundColor: `${activeColor}18`,
                  color: activeColor,
                }}
              >
                {hoveredPct}%
              </span>
            )}
          </div>
        </div>

        {/* 磨砂微卡片图例列表（双向悬浮联动） */}
        <div
          className={`w-full min-w-0 flex-1 space-y-1.5 ${
            isStacked ? '' : 'max-w-[272px]'
          }`}
        >
          {data.map((d, idx) => {
            const pct = total > 0 ? Math.round((Math.max(0, d.value) / total) * 100) : 0;
            const isHovered = hoveredIndex === idx;
            const isActive = Boolean(activeName && activeName !== '全部' && activeName === d.name);
            const isDimmed =
              (hoveredIndex !== null && hoveredIndex !== idx) ||
              (hoveredIndex === null &&
                Boolean(activeName && activeName !== '全部' && activeName !== d.name));

            return (
              <button
                key={d.name}
                type="button"
                onMouseEnter={() => setHover(idx, false)}
                onMouseLeave={() => setHover(null, false)}
                onClick={() => onSelect?.(d.name)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs backdrop-blur-sm transition-all duration-150 ${
                  onSelect ? 'cursor-pointer' : 'cursor-default'
                } ${
                  isHovered || isActive
                    ? 'border-[#C7D8FE] bg-[#EEF3FF]/95 shadow-[0_4px_12px_rgba(35,86,216,0.08)]'
                    : 'border-[#E8EDF5] bg-white/90 hover:border-[#CBD5E1] hover:bg-white'
                } ${isDimmed ? 'opacity-40' : 'opacity-100'}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full transition-transform duration-150 ${
                      isHovered || isActive ? 'scale-125' : ''
                    }`}
                    style={{
                      backgroundColor: d.color,
                      boxShadow: `0 0 ${isHovered || isActive ? 8 : 5}px ${d.color}78`,
                    }}
                  />
                  <span
                    className={`truncate font-medium ${
                      isHovered || isActive ? 'text-[#1D46B8]' : 'text-slate-700'
                    }`}
                  >
                    {d.name}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                  <span className="font-bold text-slate-900">
                    {d.value.toLocaleString('zh-CN')}
                    {unit && (
                      <span className="ml-0.5 text-[10.5px] font-normal text-slate-400">
                        {unit}
                      </span>
                    )}
                  </span>
                  <span
                    className={`inline-block min-w-[32px] text-right text-[11px] font-medium transition-colors ${
                      isHovered || isActive ? 'font-semibold text-[#1D46B8]' : 'text-slate-400'
                    }`}
                  >
                    {pct}%
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
