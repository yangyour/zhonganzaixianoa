import React, { useEffect, useRef } from 'react';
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
              <span style="width:7px;height:7px;border-radius:999px;background:${dot};flex-shrink:0;"></span>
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
      axisLabel: { color: OA_CHART_COLORS.muted, fontSize: 11.5 },
      splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
    },
    line: {
      smooth: 0.3,
      symbol: 'circle',
      symbolSize: 6,
      showSymbol: false,
      lineStyle: { width: 2.4 },
    },
    bar: {
      barMaxWidth: 26,
      itemStyle: { borderRadius: [6, 6, 0, 0] },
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
  onEvents?: Record<string, (params: unknown) => void>;
  onChartReady?: (instance: echarts.ECharts) => void;
}

/**
 * 深度合并 tooltip.confine = true，防止手机与平板窄屏下浮层被裁切或撑破视口。
 */
function withConfinedTooltip(option: EChartsOption): EChartsOption {
  if (!option || typeof option !== 'object') return option;
  const rawTooltip = option.tooltip;
  if (rawTooltip === undefined) {
    return option;
  }
  if (Array.isArray(rawTooltip)) {
    return {
      ...option,
      tooltip: rawTooltip.map((item) =>
        item && typeof item === 'object' ? { confine: true, ...item } : item
      ),
    };
  }
  if (typeof rawTooltip === 'object' && rawTooltip !== null) {
    return {
      ...option,
      tooltip: { confine: true, ...rawTooltip },
    };
  }
  return option;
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
      const mergedOption = withConfinedTooltip(option);
      chart.setOption(mergedOption as Parameters<echarts.ECharts['setOption']>[0], { notMerge: true });
    }
  }, [option, empty]);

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
      className={`relative w-full min-w-0 overflow-hidden ${className}`}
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
  layout?: 'side' | 'stacked';
  ringSize?: number;
  activeName?: string;
  onSelect?: (name: string) => void;
  className?: string;
}

/**
 * 2026 零重叠商业环形图 2.0（Tremor / Stripe 级双向悬浮联动）：
 * - 悬浮图例项 ↔ 实时高亮对应环段并动态切换中心 KPI 读数
 * - 悬浮环段 ↔ 同步点亮对应 HTML 图例行
 * - 独立居中 ECharts 环 + 内圈精致虚线装饰环 + HTML 弹性图例，任意屏宽零重叠
 */
export const DonutBreakdown: React.FC<DonutBreakdownProps> = ({
  data,
  centerValue,
  centerLabel = '总计',
  unit = '',
  layout = 'side',
  ringSize = 148,
  activeName,
  onSelect,
  className = '',
}) => {
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);
  const chartInstRef = React.useRef<echarts.ECharts | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);

  const hoveredItem = hoveredIndex !== null ? data[hoveredIndex] : null;
  const hoveredPct =
    hoveredItem && total > 0 ? Math.round((hoveredItem.value / total) * 100) : null;

  const displayCenter = hoveredItem
    ? `${hoveredItem.value.toLocaleString('zh-CN')}${unit}`
    : centerValue !== undefined
    ? String(centerValue)
    : total.toLocaleString('zh-CN');
  const displaySubLabel = hoveredItem
    ? `${hoveredItem.name} · ${hoveredPct ?? 0}%`
    : centerLabel;

  const ringOption: EChartsOption = React.useMemo(
    () => ({
      animationDuration: 480,
      animationEasing: 'cubicOut',
      tooltip: { show: false },
      series: [
        {
          type: 'pie',
          radius: ['66%', '88%'],
          center: ['50%', '50%'],
          padAngle: data.filter((d) => d.value > 0).length > 1 ? 3.2 : 0,
          avoidLabelOverlap: false,
          itemStyle: {
            borderRadius: 6,
            borderColor: '#FFFFFF',
            borderWidth: 2,
          },
          label: { show: false },
          labelLine: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 4.5,
            itemStyle: {
              shadowBlur: 14,
              shadowColor: 'rgba(15, 23, 42, 0.16)',
            },
          },
          data: data.map((d, idx) => {
            const dimmedByHover = hoveredIndex !== null && hoveredIndex !== idx;
            const dimmedByFilter =
              hoveredIndex === null && Boolean(activeName && activeName !== '全部' && activeName !== d.name);
            return {
              name: d.name,
              value: d.value,
              itemStyle: {
                color: d.color,
                opacity: dimmedByHover || dimmedByFilter ? 0.28 : 1,
              },
            };
          }),
        },
      ],
    }),
    [data, activeName, hoveredIndex]
  );

  const ringEvents = React.useMemo(
    () => ({
      mouseover: (params: unknown) => {
        const idx = (params as { dataIndex?: number })?.dataIndex;
        if (typeof idx === 'number') setHoveredIndex(idx);
      },
      mouseout: () => setHoveredIndex(null),
      ...(onSelect
        ? {
            click: (params: unknown) => {
              const name = (params as { name?: string })?.name;
              if (name) onSelect(name);
            },
          }
        : {}),
    }),
    [onSelect]
  );

  const handleLegendEnter = (idx: number) => {
    setHoveredIndex(idx);
    const inst = chartInstRef.current;
    if (inst && !inst.isDisposed()) {
      inst.dispatchAction({ type: 'highlight', seriesIndex: 0, dataIndex: idx });
    }
  };

  const handleLegendLeave = (idx: number) => {
    setHoveredIndex(null);
    const inst = chartInstRef.current;
    if (inst && !inst.isDisposed()) {
      inst.dispatchAction({ type: 'downplay', seriesIndex: 0, dataIndex: idx });
    }
  };

  const isStacked = layout === 'stacked';
  const innerGuideSize = Math.round(ringSize * 0.58);

  return (
    <div
      className={`flex ${
        isStacked
          ? 'flex-col items-center gap-3'
          : 'flex-col items-center gap-4 sm:flex-row sm:items-center sm:gap-5'
      } ${className}`}
    >
      {/* 独立居中环形图（内嵌精致虚线环 + 动态联动中心指标） */}
      <div
        className="relative shrink-0"
        style={{ width: `${ringSize}px`, height: `${ringSize}px` }}
      >
        <EChart
          option={ringOption}
          height={ringSize}
          onEvents={ringEvents}
          onChartReady={(inst) => {
            chartInstRef.current = inst;
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-[#DCE3EE]"
          style={{ width: `${innerGuideSize}px`, height: `${innerGuideSize}px` }}
        />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
          <span
            className={`font-bold leading-none tracking-tight tabular-nums transition-colors ${
              hoveredItem ? 'text-[#2356D8]' : 'text-slate-900'
            } ${displayCenter.length >= 6 ? 'text-[14px]' : displayCenter.length >= 5 ? 'text-[16px]' : 'text-[20px]'}`}
          >
            {displayCenter}
          </span>
          <span className="mt-1 max-w-[90%] truncate text-[10.5px] font-medium text-slate-400">
            {displaySubLabel}
          </span>
        </div>
      </div>

      {/* 双向悬浮联动的结构化 HTML 图例列表 */}
      <div className={`w-full min-w-0 flex-1 space-y-1 ${isStacked ? '' : 'max-w-[260px]'}`}>
        {data.map((d, idx) => {
          const pct = total > 0 ? Math.round((d.value / total) * 100) : 0;
          const isHovered = hoveredIndex === idx;
          const isActive = Boolean(activeName && activeName !== '全部' && activeName === d.name);
          const isDimmed =
            (hoveredIndex !== null && hoveredIndex !== idx) ||
            (hoveredIndex === null && Boolean(activeName && activeName !== '全部' && activeName !== d.name));
          return (
            <button
              key={d.name}
              type="button"
              onMouseEnter={() => handleLegendEnter(idx)}
              onMouseLeave={() => handleLegendLeave(idx)}
              onClick={() => onSelect?.(d.name)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs transition-all duration-150 ${
                onSelect ? 'cursor-pointer' : 'cursor-default'
              } ${
                isHovered || isActive
                  ? 'bg-[#EEF3FF] ring-1 ring-[#C7D8FE]'
                  : 'hover:bg-[#F1F5F9]'
              } ${isDimmed ? 'opacity-45' : ''}`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full transition-transform ${
                    isHovered ? 'scale-125' : ''
                  }`}
                  style={{ backgroundColor: d.color }}
                />
                <span className={`truncate font-medium ${isHovered ? 'text-[#1D46B8]' : 'text-slate-700'}`}>
                  {d.name}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 tabular-nums">
                <span className="font-semibold text-slate-900">
                  {d.value.toLocaleString('zh-CN')}
                  {unit && <span className="ml-0.5 text-[10.5px] font-normal text-slate-400">{unit}</span>}
                </span>
                <span
                  className={`inline-block w-9 rounded-full py-0.5 text-center text-[10.5px] font-semibold ${
                    isHovered ? 'bg-[#2356D8] text-white' : 'bg-[#F3F6FA] text-slate-500'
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
  );
};
