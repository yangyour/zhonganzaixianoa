import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Layers,
  MapPin,
  PieChart,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Target,
} from 'lucide-react';
import {
  EChart,
  areaFade,
  createRichAxisTooltip,
  createRichItemTooltip,
  vGradient,
} from '@/components/common/EChart';
import { VendorLogo } from '@/components/common/VendorLogo';
import { useViewport } from '@/hooks/useViewport';
import type {
  CommandScreenScene,
  CommandScreenSnapshot,
} from '@/services/api/commandScreen.api';
import {
  AnimatedNumber,
  GlowDot,
  OrbitalHaloSvg,
  PrecisionBar,
  SCREEN_EASE,
  ScreenCard,
  SegmentedPill,
  VerticalHairline,
  formatWan,
  highlightNumericText,
  toneTextClass,
  useSpotlightProps,
  type DrilldownPayload,
  type FocusWidgetId,
  type ScreenTokens,
} from '../screenTheme';

interface OverviewSceneProps {
  snap: CommandScreenSnapshot;
  tokens: ScreenTokens;
  activeRegion: string;
  onSelectRegion: (region: string) => void;
  onSwitchScene: (scene: CommandScreenScene) => void;
  onDrilldown: (payload: DrilldownPayload) => void;
  onFocus: (id: FocusWidgetId) => void;
  pulseIndex: number;
}

const PERIOD_LABELS: Record<string, string> = {
  YEAR: '年度',
  Q1: 'Q1 季度',
  Q2: 'Q2 季度',
  Q3: 'Q3 季度',
  Q4: 'Q4 季度',
  MONTH: '本月',
};

function cumulative(arr: number[]): number[] {
  let acc = 0;
  return arr.map((v) => {
    acc += Number.isFinite(v) ? v : 0;
    return Number(acc.toFixed(1));
  });
}

export const OverviewScene: React.FC<OverviewSceneProps> = ({
  snap,
  tokens,
  activeRegion,
  onSelectRegion,
  onSwitchScene,
  onDrilldown,
  onFocus,
  pulseIndex,
}) => {
  const { darkMode } = tokens;
  const { isMobile, width } = useViewport();
  const onRibbonMove = useSpotlightProps();
  const [trendMode, setTrendMode] = useState<'cumulative' | 'monthly' | 'rate'>('cumulative');
  const [structMode, setStructMode] = useState<'donut' | 'quarter'>('donut');
  const [rankTab, setRankTab] = useState<'brand' | 'region'>(() =>
    snap.brandStats.length >= 2 ? 'brand' : 'region'
  );
  const [riskFilter, setRiskFilter] = useState<'all' | 'contract' | 'sales' | 'ops'>('all');
  const [streamFilter, setStreamFilter] = useState<'全部' | '签约' | '交付' | '渠道'>('全部');
  const [hoveredSlice, setHoveredSlice] = useState<number | null>(null);
  const [hoveredRankKey, setHoveredRankKey] = useState<string | null>(null);
  const [hoveredRiskId, setHoveredRiskId] = useState<string | null>(null);
  const [hoveredEventIdx, setHoveredEventIdx] = useState<number | null>(null);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [compactHeight, setCompactHeight] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight <= 780 : false
  );

  useEffect(() => {
    const onResize = () => setCompactHeight(window.innerHeight <= 780);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const riskLimit = compactHeight ? 3 : isMobile ? 4 : 5;
  const eventLimit = compactHeight ? 4 : 5;
  const brandLimit = compactHeight ? 5 : 6;

  const periodLabel = PERIOD_LABELS[snap.period] || '年度';
  const pacingDelta = Number((snap.achieveRate - snap.timePacingPct).toFixed(1));
  const isAhead = pacingDelta >= 0;

  const cumSigned = useMemo(() => cumulative(snap.monthlySigned), [snap.monthlySigned]);
  const cumCollected = useMemo(() => cumulative(snap.monthlyCollected), [snap.monthlyCollected]);
  const cumTarget = useMemo(() => cumulative(snap.monthlyTarget), [snap.monthlyTarget]);

  const cumAchieveRates = useMemo(
    () =>
      cumSigned.map((v) =>
        snap.targetTotalWan > 0 ? Number(((v / snap.targetTotalWan) * 100).toFixed(1)) : 0
      ),
    [cumSigned, snap.targetTotalWan]
  );

  const cumPacingRates = useMemo(
    () =>
      cumTarget.map((v, idx) =>
        snap.targetTotalWan > 0
          ? Number(((v / snap.targetTotalWan) * 100).toFixed(1))
          : Number((((idx + 1) / 12) * 100).toFixed(1))
      ),
    [cumTarget, snap.targetTotalWan]
  );

  const latestActiveMonthIdx = useMemo(() => {
    for (let i = snap.monthlySigned.length - 1; i >= 0; i--) {
      if (snap.monthlySigned[i] > 0) return i;
    }
    return Math.min(11, new Date().getMonth());
  }, [snap.monthlySigned]);

  const activeTelemetryIdx = hoveredMonthIdx ?? latestActiveMonthIdx;

  // Hero 柔光累计火花线（末端带实时脉冲信标）
  const heroSparkOption: EChartsOption = useMemo(() => {
    const data = cumSigned.some((v) => v > 0) ? cumSigned : snap.monthlySigned;
    const months = data.map((_, i) => `${i + 1}月`);
    const tipVal = data[latestActiveMonthIdx] ?? 0;
    return {
      animationDuration: 520,
      grid: { left: 4, right: 8, top: 8, bottom: 4 },
      xAxis: { type: 'category', show: false, data: months },
      yAxis: { type: 'value', show: false, min: 0 },
      tooltip: { show: false },
      series: [
        {
          type: 'line',
          data,
          smooth: 0.45,
          showSymbol: false,
          lineStyle: {
            width: 2,
            color: darkMode ? '#38BDF8' : '#2356D8',
            shadowBlur: darkMode ? 12 : 0,
            shadowColor: 'rgba(56, 189, 248, 0.55)',
          },
          areaStyle: {
            color: areaFade(darkMode ? '56, 189, 248' : '35, 86, 216', darkMode ? 0.32 : 0.16, 0.01),
          },
        },
        ...(tipVal > 0
          ? [
              {
                type: 'effectScatter' as const,
                coordinateSystem: 'cartesian2d' as const,
                data: [[months[latestActiveMonthIdx], tipVal]],
                symbolSize: 5,
                rippleEffect: { scale: 3.4, brushType: 'stroke' as const, period: 3.2 },
                itemStyle: {
                  color: darkMode ? '#7DD3FC' : '#2356D8',
                  shadowBlur: 10,
                  shadowColor: '#38BDF8',
                },
                silent: true,
              },
            ]
          : []),
      ],
    };
  }, [cumSigned, darkMode, latestActiveMonthIdx, snap.monthlySigned]);

  // 精密腕表级双环序时达成仪（外环 60 刻度 + 柔光弧 + 内圈序时）
  const gaugeOption: EChartsOption = useMemo(() => {
    const safeAchieve = Number.isFinite(snap.achieveRate) ? Math.max(0, snap.achieveRate) : 0;
    const safePacing = Number.isFinite(snap.timePacingPct)
      ? Math.max(0, Math.min(100, snap.timePacingPct))
      : 0;
    const maxScale = Math.max(100, Math.ceil(safeAchieve / 20) * 20);
    return {
      animationDuration: 520,
      animationDurationUpdate: 180,
      series: [
        {
          type: 'gauge',
          startAngle: 215,
          endAngle: -35,
          min: 0,
          max: maxScale,
          radius: '94%',
          center: ['50%', '56%'],
          axisLine: { show: false },
          pointer: { show: false },
          axisLabel: { show: false },
          detail: { show: false },
          splitNumber: 10,
          splitLine: {
            length: 5,
            distance: -2,
            lineStyle: {
              width: 1,
              color: darkMode ? 'rgba(148,163,184,0.32)' : 'rgba(15,23,42,0.18)',
            },
          },
          axisTick: {
            splitNumber: 5,
            length: 2.5,
            distance: -2,
            lineStyle: {
              width: 1,
              color: darkMode ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.08)',
            },
          },
        },
        {
          name: '实际达成率',
          type: 'gauge',
          startAngle: 215,
          endAngle: -35,
          min: 0,
          max: maxScale,
          radius: '82%',
          center: ['50%', '56%'],
          progress: {
            show: true,
            width: 10,
            roundCap: true,
            itemStyle: {
              color: isAhead ? vGradient('#34D399', '#0F8A5F') : vGradient('#38BDF8', '#2356D8'),
              shadowBlur: darkMode ? 16 : 0,
              shadowColor: isAhead ? 'rgba(16, 185, 129, 0.52)' : 'rgba(56, 189, 248, 0.55)',
            },
          },
          axisLine: {
            roundCap: true,
            lineStyle: {
              width: 10,
              color: [[1, darkMode ? 'rgba(148,163,184,0.10)' : '#E8EDF5']],
            },
          },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          detail: {
            valueAnimation: false,
            offsetCenter: [0, '-8%'],
            formatter: '{value}%',
            fontSize: 27,
            fontWeight: 800,
            color: darkMode ? '#F8FAFC' : '#0F172A',
          },
          title: {
            offsetCenter: [0, '25%'],
            fontSize: 10.5,
            color: tokens.inkMuted,
          },
          data: [{ value: Number(safeAchieve.toFixed(1)), name: `序时基准 ${safePacing.toFixed(1)}%` }],
        },
        {
          name: '序时基准',
          type: 'gauge',
          startAngle: 215,
          endAngle: -35,
          min: 0,
          max: maxScale,
          radius: '63%',
          center: ['50%', '56%'],
          progress: {
            show: true,
            width: 2.5,
            roundCap: true,
            itemStyle: {
              color: darkMode ? 'rgba(245, 158, 11, 0.85)' : 'rgba(217, 119, 6, 0.82)',
            },
          },
          axisLine: {
            roundCap: true,
            lineStyle: {
              width: 2.5,
              color: [[1, darkMode ? 'rgba(148,163,184,0.06)' : '#F1F5F9']],
            },
          },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          detail: { show: false },
          data: [{ value: safePacing }],
        },
      ],
    };
  }, [darkMode, isAhead, snap.achieveRate, snap.timePacingPct, tokens.inkMuted]);

  // 业务结构精密环形数据（支持图例 ⇄ 环段双向联动 + 点击钻取）
  const structItems = useMemo(() => {
    const otherPipe = Math.max(0, Number((snap.pipelineWan - snap.mustWinWan).toFixed(1)));
    return [
      { key: 'direct', name: '已签直签', value: snap.directTotalWan, color: '#2356D8' },
      ...(snap.channelEnabled && snap.channelTotalWan > 0
        ? [{ key: 'channel', name: '渠道贡献', value: snap.channelTotalWan, color: '#10B981' }]
        : []),
      { key: 'mustWin', name: '必签管道', value: snap.mustWinWan, color: '#38BDF8' },
      { key: 'reserve', name: '在途储备', value: otherPipe, color: darkMode ? '#6366F1' : '#4338CA' },
    ].filter((it) => it.value > 0);
  }, [darkMode, snap.channelEnabled, snap.channelTotalWan, snap.directTotalWan, snap.mustWinWan, snap.pipelineWan]);

  const structTotal = useMemo(
    () => Number(structItems.reduce((s, i) => s + i.value, 0).toFixed(1)),
    [structItems]
  );

  const activeSlice = hoveredSlice !== null ? structItems[hoveredSlice] : null;
  const activeSlicePct =
    activeSlice && structTotal > 0 ? Math.round((activeSlice.value / structTotal) * 100) : null;

  const handleStructClick = (sliceKey?: string) => {
    if (sliceKey === 'mustWin' || sliceKey === 'reserve') {
      onSwitchScene('sales');
      return;
    }
    const month = latestActiveMonthIdx + 1;
    onDrilldown({
      type: 'month',
      month,
      signedWan: snap.monthlySigned[latestActiveMonthIdx] || 0,
      collectedWan: snap.monthlyCollected[latestActiveMonthIdx] || 0,
      targetWan: snap.monthlyTarget[latestActiveMonthIdx] || 0,
      contracts: snap.recentContracts.filter((c) => c.month === month),
    });
  };

  const structDonutOption: EChartsOption = useMemo(
    () => ({
      animationDuration: 460,
      tooltip: createRichItemTooltip({ unit: '万', total: structTotal }),
      series: [
        {
          type: 'pie',
          radius: ['64%', '86%'],
          center: ['50%', '50%'],
          padAngle: structItems.length > 1 ? 3.5 : 0,
          avoidLabelOverlap: false,
          cursor: 'pointer',
          itemStyle: {
            borderRadius: 6,
            borderColor: darkMode ? '#071022' : '#FFFFFF',
            borderWidth: 2,
          },
          label: { show: false },
          labelLine: { show: false },
          emphasis: { scale: true, scaleSize: 4 },
          data: structItems.map((d, idx) => ({
            name: d.name,
            value: d.value,
            itemStyle: {
              color: d.color,
              opacity: hoveredSlice !== null && hoveredSlice !== idx ? 0.28 : 1,
            },
          })),
        },
      ],
    }),
    [darkMode, hoveredSlice, structItems, structTotal]
  );

  const structDonutEvents = useMemo(
    () => ({
      mouseover: (p: unknown) => {
        const idx = (p as { dataIndex?: number })?.dataIndex;
        if (typeof idx === 'number') setHoveredSlice(idx);
      },
      mouseout: () => setHoveredSlice(null),
      click: (p: unknown) => {
        const idx = (p as { dataIndex?: number })?.dataIndex;
        if (typeof idx === 'number' && structItems[idx]) {
          handleStructClick(structItems[idx].key);
        }
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [structItems, latestActiveMonthIdx]
  );

  // 季度产出横向精柱
  const quarterOption: EChartsOption = useMemo(() => {
    const showChannel = snap.channelEnabled && snap.quarterChannel.some((v) => v > 0);
    const s1Name = showChannel ? '直签大客户' : '新购签约';
    const s2Name = showChannel ? '渠道伙伴' : '服务续费';
    const d1 = showChannel ? snap.quarterDirect : snap.quarterNew;
    const d2 = showChannel ? snap.quarterChannel : snap.quarterRenew;
    return {
      animationDuration: 480,
      tooltip: createRichAxisTooltip({
        unit: '万',
        dark: darkMode,
        showTotal: true,
        totalLabel: '季度合计',
      }),
      legend: { bottom: 0, itemWidth: 7, itemHeight: 7, textStyle: { color: tokens.inkMuted, fontSize: 10.5 } },
      grid: { left: 4, right: 12, top: 6, bottom: 24, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: { color: tokens.inkMuted, fontSize: 10 },
        splitLine: { lineStyle: { color: tokens.gridLine, type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: ['Q1', 'Q2', 'Q3', 'Q4'],
        axisLabel: { color: tokens.inkSecondary, fontSize: 11, fontWeight: 600 },
      },
      series: [
        {
          name: s1Name,
          type: 'bar',
          stack: 'q',
          barMaxWidth: 13,
          showBackground: true,
          backgroundStyle: {
            color: darkMode ? 'rgba(148,163,184,0.06)' : '#F1F5F9',
            borderRadius: 6,
          },
          data: d1,
          itemStyle: { color: '#2356D8', borderRadius: [0, 4, 4, 0] },
        },
        {
          name: s2Name,
          type: 'bar',
          stack: 'q',
          barMaxWidth: 13,
          data: d2,
          itemStyle: { color: showChannel ? '#38BDF8' : '#10B981', borderRadius: [0, 4, 4, 0] },
        },
      ],
    };
  }, [
    darkMode,
    snap.channelEnabled,
    snap.quarterChannel,
    snap.quarterDirect,
    snap.quarterNew,
    snap.quarterRenew,
    tokens.gridLine,
    tokens.inkMuted,
    tokens.inkSecondary,
  ]);

  // 战略态势主舞台图表（3 模式：累计曲线 / 月度分布 / 达成率）
  const trendOption: EChartsOption = useMemo(() => {
    const months = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
    const activeMonthLabel = months[latestActiveMonthIdx];

    if (trendMode === 'rate') {
      const tipRate = cumAchieveRates[latestActiveMonthIdx] ?? 0;
      return {
        animationDuration: 540,
        tooltip: createRichAxisTooltip({
          unit: '%',
          dark: darkMode,
          pointerType: 'line',
          footerFormatter: () =>
            `<span style="color:${darkMode ? '#38BDF8' : '#2356D8'};">点击任意月份节点查合同明细</span>`,
        }),
        legend: {
          top: 0,
          right: isMobile ? 0 : 4,
          type: isMobile ? 'scroll' : 'plain',
          itemWidth: 8,
          itemHeight: 8,
          data: ['累计达成率', '时间序时斜线'],
          textStyle: { color: tokens.inkMuted, fontSize: isMobile ? 10.5 : 11 },
        },
        grid: isMobile
          ? { left: 4, right: 12, top: 30, bottom: 8, containLabel: true }
          : { left: 6, right: 20, top: 30, bottom: 8, containLabel: true },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: months,
          axisLabel: { color: tokens.inkMuted, fontSize: 10.5, interval: isMobile ? 1 : 0 },
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: Math.max(100, Math.ceil(Math.max(...cumAchieveRates, 100) / 20) * 20),
          axisLabel: { color: tokens.inkMuted, fontSize: 10.5, formatter: '{value}%' },
          splitLine: { lineStyle: { color: tokens.gridLine, type: 'dashed' } },
        },
        series: [
          {
            name: '累计达成率',
            type: 'line',
            smooth: 0.36,
            symbol: 'circle',
            symbolSize: 5,
            showSymbol: false,
            cursor: 'pointer',
            data: cumAchieveRates,
            lineStyle: {
              width: 2.6,
              color: darkMode ? '#38BDF8' : '#2356D8',
              shadowBlur: darkMode ? 14 : 0,
              shadowColor: 'rgba(56, 189, 248, 0.5)',
            },
            itemStyle: { color: darkMode ? '#38BDF8' : '#2356D8' },
            areaStyle: {
              color: areaFade(darkMode ? '56, 189, 248' : '35, 86, 216', darkMode ? 0.28 : 0.16, 0.01),
            },
          },
          {
            name: '时间序时斜线',
            type: 'line',
            smooth: 0.2,
            symbol: 'none',
            data: cumPacingRates,
            lineStyle: { width: 1.6, type: 'dashed', color: darkMode ? '#F59E0B' : '#D97706' },
            itemStyle: { color: darkMode ? '#F59E0B' : '#D97706' },
            areaStyle: { color: areaFade('245, 158, 11', darkMode ? 0.06 : 0.04, 0) },
          },
          {
            name: '最新达成',
            type: 'effectScatter',
            coordinateSystem: 'cartesian2d',
            data: [[activeMonthLabel, tipRate]],
            symbolSize: 7,
            rippleEffect: { scale: 3.6, brushType: 'stroke', period: 3.2 },
            itemStyle: { color: darkMode ? '#7DD3FC' : '#2356D8', shadowBlur: 12, shadowColor: '#38BDF8' },
            tooltip: { show: false },
            z: 6,
          },
        ],
      };
    }

    const isCum = trendMode === 'cumulative';
    const signedData = isCum ? cumSigned : snap.monthlySigned;
    const collectedData = isCum ? cumCollected : snap.monthlyCollected;
    const targetData = isCum ? cumTarget : snap.monthlyTarget;
    const hasTargetLine = targetData.some((v) => v > 0);
    const activeSignedVal = signedData[latestActiveMonthIdx] ?? 0;

    const series: EChartsOption['series'] = isCum
      ? [
          {
            name: snap.contractEnabled ? '累计签约' : '累计赢单',
            type: 'line',
            smooth: 0.38,
            symbol: 'circle',
            symbolSize: 5,
            showSymbol: false,
            cursor: 'pointer',
            data: signedData,
            lineStyle: {
              width: 2.6,
              color: darkMode ? '#38BDF8' : '#2356D8',
              shadowBlur: darkMode ? 14 : 0,
              shadowColor: 'rgba(56, 189, 248, 0.5)',
            },
            itemStyle: { color: darkMode ? '#38BDF8' : '#2356D8' },
            areaStyle: {
              color: areaFade(darkMode ? '56, 189, 248' : '35, 86, 216', darkMode ? 0.28 : 0.16, 0.01),
            },
          },
        ]
      : [
          {
            name: snap.contractEnabled ? '月度签约' : '商机赢单',
            type: 'bar',
            barMaxWidth: 16,
            cursor: 'pointer',
            data: signedData,
            itemStyle: {
              borderRadius: [5, 5, 0, 0],
              color: darkMode ? vGradient('#38BDF8', '#2356D8') : vGradient('#4C7CF3', '#2356D8'),
            },
          },
        ];

    if (snap.financeEnabled) {
      series.push({
        name: isCum ? '累计回款' : '实际回款',
        type: 'line',
        smooth: 0.38,
        symbol: 'circle',
        symbolSize: 5,
        showSymbol: false,
        cursor: 'pointer',
        data: collectedData,
        lineStyle: { width: 2.2, color: tokens.accentEmerald },
        itemStyle: { color: tokens.accentEmerald },
        areaStyle: isCum
          ? {
              color: areaFade(darkMode ? '16, 185, 129' : '15, 138, 95', darkMode ? 0.18 : 0.1, 0.01),
            }
          : undefined,
      });
    }

    if (hasTargetLine) {
      series.push({
        name: isCum ? '序时目标线' : '月度目标',
        type: 'line',
        smooth: 0.25,
        symbol: 'none',
        data: targetData,
        lineStyle: { width: 1.6, type: 'dashed', color: darkMode ? '#F59E0B' : '#D97706' },
        itemStyle: { color: darkMode ? '#F59E0B' : '#D97706' },
        areaStyle: isCum
          ? {
              color: areaFade('245, 158, 11', darkMode ? 0.065 : 0.045, 0.0),
            }
          : undefined,
      });
    }

    if (isCum && activeSignedVal > 0) {
      series.push({
        name: '最新节点',
        type: 'effectScatter',
        coordinateSystem: 'cartesian2d',
        data: [[activeMonthLabel, activeSignedVal]],
        symbolSize: 7,
        rippleEffect: { scale: 3.6, brushType: 'stroke', period: 3.2 },
        itemStyle: {
          color: darkMode ? '#7DD3FC' : '#2356D8',
          shadowBlur: 12,
          shadowColor: '#38BDF8',
        },
        label: {
          show: true,
          position: 'top',
          align: latestActiveMonthIdx >= 9 ? 'right' : 'center',
          distance: 10,
          formatter: () => `${activeMonthLabel} · ¥${formatWan(activeSignedVal)}万`,
          color: darkMode ? '#E0F2FE' : '#1D46B8',
          backgroundColor: darkMode ? 'rgba(9, 25, 52, 0.92)' : 'rgba(238, 243, 255, 0.96)',
          borderColor: darkMode ? 'rgba(56, 189, 248, 0.48)' : '#C7D8FE',
          borderWidth: 1,
          borderRadius: 6,
          padding: [3, 7],
          fontSize: 10.5,
          fontWeight: 700,
        },
        tooltip: { show: false },
        z: 6,
      });
    }

    return {
      animationDuration: 580,
      tooltip: createRichAxisTooltip({
        unit: '万',
        dark: darkMode,
        pointerType: isCum ? 'line' : 'shadow',
        footerFormatter: () =>
          `<span style="color:${darkMode ? '#38BDF8' : '#2356D8'};">点击任意月份节点查合同明细</span>`,
      }),
      legend: {
        top: 0,
        right: isMobile ? 0 : 4,
        type: isMobile ? 'scroll' : 'plain',
        itemWidth: 8,
        itemHeight: 8,
        data: [
          isCum ? (snap.contractEnabled ? '累计签约' : '累计赢单') : snap.contractEnabled ? '月度签约' : '商机赢单',
          ...(snap.financeEnabled ? [isCum ? '累计回款' : '实际回款'] : []),
          ...(hasTargetLine ? [isCum ? '序时目标线' : '月度目标'] : []),
        ],
        textStyle: { color: tokens.inkMuted, fontSize: isMobile ? 10.5 : 11 },
      },
      grid: isMobile
        ? { left: 4, right: 12, top: 30, bottom: 8, containLabel: true }
        : { left: 6, right: 20, top: 30, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: !isCum,
        data: months,
        axisLabel: { color: tokens.inkMuted, fontSize: 10.5, interval: isMobile ? 1 : 0 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: tokens.inkMuted, fontSize: 10.5, formatter: '{value}万' },
        splitLine: { lineStyle: { color: tokens.gridLine, type: 'dashed' } },
      },
      series,
    };
  }, [
    cumAchieveRates,
    cumCollected,
    cumPacingRates,
    cumSigned,
    cumTarget,
    darkMode,
    isMobile,
    latestActiveMonthIdx,
    snap.contractEnabled,
    snap.financeEnabled,
    snap.monthlyCollected,
    snap.monthlySigned,
    snap.monthlyTarget,
    tokens.accentEmerald,
    tokens.gridLine,
    tokens.inkMuted,
    trendMode,
  ]);

  const trendEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const idx = (params as { dataIndex?: number })?.dataIndex;
        if (typeof idx === 'number' && idx >= 0 && idx < 12) {
          const month = idx + 1;
          onDrilldown({
            type: 'month',
            month,
            signedWan: snap.monthlySigned[idx] || 0,
            collectedWan: snap.monthlyCollected[idx] || 0,
            targetWan: snap.monthlyTarget[idx] || 0,
            contracts: snap.recentContracts.filter((c) => c.month === month),
          });
        }
      },
      mouseover: (params: unknown) => {
        const idx = (params as { dataIndex?: number })?.dataIndex;
        if (typeof idx === 'number' && idx >= 0 && idx < 12) {
          setHoveredMonthIdx(idx);
        }
      },
      globalout: () => setHoveredMonthIdx(null),
    }),
    [onDrilldown, snap.monthlyCollected, snap.monthlySigned, snap.monthlyTarget, snap.recentContracts]
  );

  const filteredRisks = useMemo(() => {
    if (riskFilter === 'all') return snap.riskAlerts;
    if (riskFilter === 'contract') return snap.riskAlerts.filter((r) => r.module === 'contract');
    if (riskFilter === 'sales') return snap.riskAlerts.filter((r) => r.module === 'sales');
    return snap.riskAlerts.filter((r) => r.module === 'delivery' || r.module === 'ticket' || r.module === 'channel');
  }, [riskFilter, snap.riskAlerts]);

  const filteredEvents = useMemo(() => {
    if (streamFilter === '全部') return snap.visibleEvents;
    return snap.visibleEvents.filter((e) =>
      streamFilter === '签约' ? e.tag === '签约' || e.tag === '续费' || e.tag === '回款' : e.tag === streamFilter
    );
  }, [snap.visibleEvents, streamFilter]);

  const maxRegionWan = Math.max(...snap.regionRanking.map((r) => r.amountWan), 1);
  const maxBrandWan = Math.max(...snap.brandStats.map((b) => b.signedWan + b.pipelineWan), 1);

  const directSharePct = snap.channelEnabled
    ? snap.directRatio
    : snap.directTotalWan > 0
    ? (snap.newTotalWan / snap.directTotalWan) * 100
    : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 xl:gap-3.5">
      {/* 顶带：手机/平板 2 列星辉瓷卡 + 桌面通栏玻璃指标带 */}
      <motion.section
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: SCREEN_EASE }}
        onMouseMove={onRibbonMove}
        className={`relative shrink-0 overflow-hidden rounded-2xl border p-3 sm:px-4 sm:py-3 ${tokens.ribbonClass}`}
      >
        {darkMode && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-16 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/60 to-transparent"
          />
        )}
        <div className="relative z-10 grid grid-cols-2 gap-2.5 lg:flex lg:flex-row lg:items-center lg:gap-0">
          {/* 槽位 1：Hero 主指标（手机/平板占满双列星辉主卡） */}
          <div className={`col-span-2 flex min-w-0 items-center justify-between gap-3 border-b pb-2.5 lg:flex-[1.85] lg:border-b-0 lg:pb-0 lg:pr-5 ${tokens.dividerClass}`}>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 whitespace-nowrap lg:justify-start">
                <span className={`truncate text-[11px] font-medium tracking-wide ${tokens.mutedTextClass}`}>
                  {snap.activeRegion} · {periodLabel}签约
                </span>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-semibold tabular-nums ${toneTextClass(
                    snap.yoyPct !== null ? (snap.yoyPct >= 0 ? 'emerald' : 'rose') : isAhead ? 'emerald' : 'amber',
                    darkMode
                  )}`}
                >
                  {snap.yoyPct !== null ? (
                    <>
                      {snap.yoyPct >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                      同比 {snap.yoyPct >= 0 ? '+' : ''}
                      {snap.yoyPct}%
                    </>
                  ) : (
                    <>
                      <GlowDot tone={isAhead ? 'emerald' : 'amber'} pulse={!isAhead} />
                      {isAhead ? `超序时 +${pacingDelta}%` : `滞后 ${pacingDelta}%`}
                    </>
                  )}
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <AnimatedNumber
                  value={snap.grandTotalWan}
                  prefix="¥"
                  className={`text-[26px] font-extrabold leading-none tracking-[-0.03em] sm:text-[29px] xl:text-[31px] ${
                    darkMode
                      ? 'bg-gradient-to-b from-white via-slate-100 to-slate-300 bg-clip-text text-transparent'
                      : 'text-[#0F172A]'
                  }`}
                />
                <span className={`text-xs font-medium ${tokens.mutedTextClass}`}>万元</span>
              </div>
              <div className="mt-2 flex items-center gap-2.5 sm:gap-3">
                <div className="flex-1">
                  <PrecisionBar
                    pct={snap.achieveRate}
                    gradientClass={isAhead ? 'from-[#0F8A5F] to-[#34D399]' : 'from-[#2356D8] to-[#38BDF8]'}
                    markerPct={snap.timePacingPct}
                    markerTitle={`当前时间序时基准 ${snap.timePacingPct}%`}
                  />
                </div>
                <span className={`shrink-0 text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>
                  达成 <strong className={toneTextClass('sky', darkMode)}>{snap.achieveRate.toFixed(1)}%</strong>
                  <span className="mx-1 opacity-40">/</span>
                  ¥{formatWan(snap.targetTotalWan)}万
                </span>
              </div>
            </div>
            {width >= 1280 && (
              <div className="h-[52px] w-[104px] shrink-0">
                <EChart option={heroSparkOption} height={52} theme={tokens.chartTheme} />
              </div>
            )}
          </div>

          <VerticalHairline darkMode={darkMode} />

          {/* 槽位 2：直签 / 渠道（或新购 / 续费） */}
          <div className={`flex min-w-0 flex-1 flex-col justify-between rounded-xl border px-3 py-2.5 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-4 lg:py-0 xl:px-5 ${tokens.innerRowClass}`}>
            <div className="flex items-center justify-between gap-1.5">
              <span className={`truncate text-[11px] font-medium ${tokens.mutedTextClass}`}>
                {snap.channelEnabled ? '直签 / 渠道' : '新购 / 续费'}
              </span>
              <span className={`shrink-0 text-[10px] sm:text-[10.5px] font-semibold tabular-nums ${toneTextClass('sky', darkMode)}`}>
                {snap.channelEnabled
                  ? `${Math.round(snap.directRatio)}:${Math.round(snap.channelRatio)}`
                  : `${Math.round(directSharePct)}%`}
              </span>
            </div>
            <div className="mt-1.5">
              <AnimatedNumber
                value={snap.channelEnabled ? snap.directTotalWan : snap.newTotalWan}
                prefix="¥"
                suffix="万"
                className={`text-[18px] font-bold leading-none tracking-[-0.02em] sm:text-[21px] xl:text-[22px] ${
                  darkMode ? 'text-slate-100' : 'text-slate-900'
                }`}
              />
            </div>
            <div className="mt-2">
              <PrecisionBar pct={directSharePct} gradientClass="from-[#2356D8] to-[#38BDF8]" heightClass="h-[2px]" />
              <div className={`mt-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>
                <span className="truncate">
                  {snap.channelEnabled
                    ? `渠道 ¥${formatWan(snap.channelTotalWan)}万`
                    : `续费 ¥${formatWan(snap.renewTotalWan)}万`}
                </span>
                <span className="shrink-0">{snap.channelEnabled ? `${snap.activeChannelCount}家` : `${snap.projectCount}项`}</span>
              </div>
            </div>
          </div>

          <VerticalHairline darkMode={darkMode} />

          {/* 槽位 3：合同回款达成率 */}
          <div className={`flex min-w-0 flex-1 flex-col justify-between rounded-xl border px-3 py-2.5 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-4 lg:py-0 xl:px-5 ${tokens.innerRowClass}`}>
            <div className="flex items-center justify-between gap-1.5">
              <span className={`truncate text-[11px] font-medium ${tokens.mutedTextClass}`}>
                {snap.financeEnabled ? '合同回款率' : '待审单据'}
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-1 text-[10px] sm:text-[10.5px] font-semibold tabular-nums ${toneTextClass(
                  snap.overdueCount > 0 ? 'rose' : 'emerald',
                  darkMode
                )}`}
              >
                <GlowDot tone={snap.overdueCount > 0 ? 'rose' : 'emerald'} pulse={snap.overdueCount > 0} />
                {snap.financeEnabled ? (snap.overdueCount > 0 ? `${snap.overdueCount}逾期` : '正常') : `${snap.todoCount}待办`}
              </span>
            </div>
            <div className="mt-1.5">
              {snap.financeEnabled ? (
                <AnimatedNumber
                  value={snap.collectRate}
                  suffix="%"
                  className={`text-[18px] font-bold leading-none tracking-[-0.02em] sm:text-[21px] xl:text-[22px] ${toneTextClass('emerald', darkMode)}`}
                />
              ) : (
                <span className="text-[18px] font-bold leading-none tabular-nums sm:text-[21px] xl:text-[22px]">{snap.todoCount}</span>
              )}
            </div>
            <div className="mt-2">
              <PrecisionBar
                pct={snap.financeEnabled ? snap.collectRate : 0}
                gradientClass="from-[#0F8A5F] to-[#34D399]"
                heightClass="h-[2px]"
              />
              <div className={`mt-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>
                <span className="truncate">
                  {snap.financeEnabled ? `待收 ¥${formatWan(snap.uncollectedWan)}万` : '实时监测'}
                </span>
                {snap.overdueWan > 0 && (
                  <span className={`shrink-0 font-semibold ${toneTextClass('rose', darkMode)}`}>
                    逾 ¥{formatWan(snap.overdueWan)}万
                  </span>
                )}
              </div>
            </div>
          </div>

          <VerticalHairline darkMode={darkMode} />

          {/* 槽位 4：必签商机覆盖倍数（点击直达品牌与漏斗） */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.985 }}
            onClick={() => onSwitchScene('sales')}
            className={`group/slot flex min-w-0 flex-1 flex-col justify-between rounded-xl border px-3 py-2.5 text-left transition-colors lg:-my-1 lg:mx-2 lg:border-0 lg:bg-transparent lg:px-2.5 lg:py-1 xl:mx-2.5 xl:px-3 ${tokens.innerRowClass} ${
              darkMode ? 'hover:bg-white/[0.045]' : 'hover:bg-[#EEF3FF]/65'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className={`inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-medium ${tokens.mutedTextClass}`}>
                <span className="truncate">必签覆盖</span>
                <ArrowUpRight className="hidden h-3 w-3 shrink-0 opacity-0 transition-all duration-150 group-hover/slot:translate-x-0.5 group-hover/slot:-translate-y-0.5 group-hover/slot:opacity-75 lg:inline" />
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-1 text-[10px] sm:text-[10.5px] font-semibold ${toneTextClass(
                  snap.gapWan <= 0 || !snap.isCoverageAlert ? 'emerald' : 'rose',
                  darkMode
                )}`}
              >
                <GlowDot tone={snap.gapWan <= 0 || !snap.isCoverageAlert ? 'emerald' : 'rose'} pulse={snap.isCoverageAlert} />
                {snap.gapWan <= 0 ? '达标' : snap.isCoverageAlert ? '<1.5x' : '健康'}
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span
                className={`text-[18px] font-bold leading-none tracking-[-0.02em] tabular-nums sm:text-[21px] xl:text-[22px] ${
                  snap.isCoverageAlert ? toneTextClass('rose', darkMode) : toneTextClass('sky', darkMode)
                }`}
              >
                {snap.gapWan <= 0 ? '达标' : `${snap.mustWinCoverage.toFixed(2)}x`}
              </span>
              <span className={`truncate text-[10px] sm:text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>{snap.projectCount} 在跟</span>
            </div>
            <div className="mt-2">
              <PrecisionBar
                pct={snap.gapWan <= 0 ? 100 : Math.min(100, (snap.mustWinCoverage / 2.2) * 100)}
                gradientClass={snap.isCoverageAlert ? 'from-[#DC2626] to-[#FB7185]' : 'from-[#2356D8] to-[#38BDF8]'}
                markerPct={68}
                markerTitle="1.5x 必签警戒线"
                heightClass="h-[2px]"
              />
              <div className={`mt-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>
                <span className="truncate">必签 ¥{formatWan(snap.mustWinWan)}万</span>
                <span className="shrink-0">缺 ¥{formatWan(snap.gapWan)}万</span>
              </div>
            </div>
          </motion.button>

          <VerticalHairline darkMode={darkMode} />

          {/* 槽位 5：交付与服务 SLA（点击直达交付与服务） */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.985 }}
            onClick={() => onSwitchScene('delivery')}
            className={`group/slot flex min-w-0 flex-1 flex-col justify-between rounded-xl border px-3 py-2.5 text-left transition-colors lg:-my-1 lg:ml-2 lg:border-0 lg:bg-transparent lg:pl-2.5 lg:pr-2 lg:py-1 xl:ml-2.5 xl:pl-3 ${tokens.innerRowClass} ${
              darkMode ? 'hover:bg-white/[0.045]' : 'hover:bg-[#EEF3FF]/65'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className={`inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-medium ${tokens.mutedTextClass}`}>
                <span className="truncate">交付 · SLA</span>
                <ArrowUpRight className="hidden h-3 w-3 shrink-0 opacity-0 transition-all duration-150 group-hover/slot:translate-x-0.5 group-hover/slot:-translate-y-0.5 group-hover/slot:opacity-75 lg:inline" />
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-1 text-[10px] sm:text-[10.5px] font-semibold tabular-nums ${toneTextClass(
                  snap.service.overdueCount > 0 ? 'amber' : 'emerald',
                  darkMode
                )}`}
              >
                <GlowDot tone={snap.service.overdueCount > 0 ? 'amber' : 'emerald'} pulse={snap.service.overdueCount > 0} />
                {snap.service.overdueCount > 0 ? `${snap.service.overdueCount}超时` : '正常'}
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <AnimatedNumber
                value={snap.delivery.checklistReadyRate}
                suffix="%"
                className={`text-[18px] font-bold leading-none tracking-[-0.02em] sm:text-[21px] xl:text-[22px] ${toneTextClass('indigo', darkMode)}`}
              />
              <span className={`truncate text-[10px] sm:text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>
                SLA {snap.service.slaRate.toFixed(0)}%
              </span>
            </div>
            <div className="mt-2">
              <PrecisionBar
                pct={snap.delivery.checklistReadyRate}
                gradientClass="from-[#4338CA] to-[#818CF8]"
                heightClass="h-[2px]"
              />
              <div className={`mt-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>
                <span className="truncate">在途 {snap.delivery.activeCount} 项</span>
                <span className="shrink-0">待审 {snap.todoCount}</span>
              </div>
            </div>
          </motion.button>
        </div>
      </motion.section>

      {/* 主体网格：手机全宽纵排 / 平板 2 列沉浸 / 桌面左 3 中 5 右 4 */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-12 lg:gap-2.5 xl:gap-3.5">
        {/* 左列 (3/12)：呼吸光核序时仪 + 可点击联动盘面环图 */}
        <div className="flex min-h-0 flex-col gap-3 md:col-span-2 md:grid md:grid-cols-2 md:gap-3 lg:col-span-3 lg:flex lg:flex-col lg:gap-2.5 xl:gap-3.5">
          <ScreenCard
            tokens={tokens}
            delay={0.05}
            title="目标达成与序时对照"
            icon={<Target className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />}
            focusId="overview-gauge"
            onFocus={onFocus}
            className="shrink-0"
            headerRight={
              <span className={`text-[11px] font-semibold tabular-nums ${toneTextClass(isAhead ? 'emerald' : 'amber', darkMode)}`}>
                {isAhead ? `+${pacingDelta}%` : `${pacingDelta}%`}
              </span>
            }
          >
            <div className="relative h-[188px] sm:h-[200px] lg:h-[126px] xl:h-[154px]">
              {/* 中央呼吸光核 */}
              {darkMode && (
                <span
                  aria-hidden="true"
                  className="cockpit-core-glow pointer-events-none absolute left-1/2 top-[54%] h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl"
                  style={{
                    background: isAhead
                      ? 'radial-gradient(circle, rgba(16,185,129,0.28), transparent 72%)'
                      : 'radial-gradient(circle, rgba(56,189,248,0.26), transparent 72%)',
                  }}
                />
              )}
              <OrbitalHaloSvg
                darkMode={darkMode}
                accent={isAhead ? 'emerald' : 'sky'}
                className="absolute left-1/2 top-[56%] h-[156px] w-[156px] -translate-x-1/2 -translate-y-1/2 lg:h-[124px] lg:w-[124px] xl:h-[148px] xl:w-[148px]"
              />
              <EChart option={gaugeOption} height="100%" theme={tokens.chartTheme} />
            </div>
            <div className={`mt-1 grid grid-cols-3 divide-x border-t pt-2 text-[10.5px] ${tokens.dividerClass} ${darkMode ? 'divide-white/[0.07]' : 'divide-[#EDF2F7]'}`}>
              <div className="pr-2">
                <div className={tokens.mutedTextClass}>年度目标</div>
                <div className="mt-0.5 font-bold tabular-nums">¥{formatWan(snap.targetTotalWan)}万</div>
              </div>
              <div className="px-2 text-center">
                <div className={tokens.mutedTextClass}>已签约</div>
                <div className={`mt-0.5 font-bold tabular-nums ${toneTextClass('sky', darkMode)}`}>
                  ¥{formatWan(snap.grandTotalWan)}万
                </div>
              </div>
              <div className="pl-2 text-right">
                <div className={tokens.mutedTextClass}>目标差额</div>
                <div
                  className={`mt-0.5 font-bold tabular-nums ${toneTextClass(
                    snap.grandTotalWan >= snap.targetTotalWan ? 'emerald' : 'amber',
                    darkMode
                  )}`}
                >
                  {snap.grandTotalWan >= snap.targetTotalWan ? '+' : '-'}¥
                  {formatWan(Math.abs(snap.grandTotalWan - snap.targetTotalWan))}万
                </div>
              </div>
            </div>
          </ScreenCard>

          <ScreenCard
            tokens={tokens}
            delay={0.13}
            title={structMode === 'donut' ? '签约与商机盘面结构' : '季度产出结构'}
            icon={<PieChart className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />}
            focusId="overview-quarter"
            onFocus={onFocus}
            className="min-h-0 flex-1"
            headerRight={
              <SegmentedPill
                id="overview-struct"
                value={structMode}
                onChange={setStructMode}
                tokens={tokens}
                options={[
                  { value: 'donut', label: '盘面' },
                  { value: 'quarter', label: '季度' },
                ]}
              />
            }
          >
            {structMode === 'donut' ? (
              <div className="flex min-h-0 flex-1 flex-col justify-between gap-2">
                <div className={`grid shrink-0 grid-cols-2 gap-2 border-b pb-1.5 text-[10.5px] ${tokens.dividerClass}`}>
                  <div>
                    <span className={tokens.mutedTextClass}>已签占比</span>
                    <span className={`ml-1.5 font-bold tabular-nums ${toneTextClass('sky', darkMode)}`}>
                      {structTotal > 0 ? Math.round((snap.grandTotalWan / structTotal) * 100) : 0}%
                    </span>
                  </div>
                  <div className="text-right">
                    <span className={tokens.mutedTextClass}>在途管道</span>
                    <span className="ml-1.5 font-bold tabular-nums">¥{formatWan(snap.pipelineWan)}万</span>
                  </div>
                </div>

                <div className="my-auto flex min-h-0 items-center gap-3 py-1 xl:gap-3.5">
                  <div className="relative h-[128px] w-[128px] shrink-0 sm:h-[136px] sm:w-[136px] lg:h-[106px] lg:w-[106px] xl:h-[132px] xl:w-[132px]">
                    {/* 随悬浮切片变色的中心柔和光晕 */}
                    {darkMode && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-4 rounded-full blur-xl transition-colors duration-300"
                        style={{
                          background: `radial-gradient(circle, ${activeSlice ? activeSlice.color : '#38BDF8'}33, transparent 72%)`,
                        }}
                      />
                    )}
                    <OrbitalHaloSvg
                      darkMode={darkMode}
                      className="absolute -inset-1.5 h-[calc(100%+12px)] w-[calc(100%+12px)] opacity-75"
                    />
                    <EChart
                      option={structDonutOption}
                      height="100%"
                      theme={tokens.chartTheme}
                      empty={structTotal <= 0}
                      emptyText="暂无盘面"
                      onEvents={structDonutEvents}
                    />
                    {structTotal > 0 && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                        <AnimatePresence mode="wait">
                          <motion.div
                            key={activeSlice ? activeSlice.key : 'total'}
                            initial={{ opacity: 0, scale: 0.92 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.92 }}
                            transition={{ duration: 0.14 }}
                            className="flex flex-col items-center"
                          >
                            <span
                              className={`text-[13px] font-extrabold leading-none tracking-tight tabular-nums xl:text-[15px] ${
                                activeSlice ? toneTextClass('sky', darkMode) : ''
                              }`}
                            >
                              ¥{formatWan(activeSlice ? activeSlice.value : structTotal)}
                            </span>
                            <span className={`mt-1 text-[9.5px] ${tokens.mutedTextClass}`}>
                              {activeSlice ? `${activeSlice.name} ${activeSlicePct}%` : '总盘(万)'}
                            </span>
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                  <div className={`min-w-0 flex-1 ${tokens.divideYClass}`}>
                    {structItems.map((it, idx) => {
                      const pct = structTotal > 0 ? Math.round((it.value / structTotal) * 100) : 0;
                      const isHot = hoveredSlice === idx;
                      return (
                        <button
                          key={it.name}
                          type="button"
                          onFocus={() => setHoveredSlice(idx)}
                          onBlur={() => setHoveredSlice(null)}
                          onMouseEnter={() => setHoveredSlice(idx)}
                          onMouseLeave={() => setHoveredSlice(null)}
                          onClick={() => handleStructClick(it.key)}
                          className={`flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-md px-1 py-1.5 text-left text-[11px] transition-colors ${
                            isHot
                              ? darkMode
                                ? 'bg-white/[0.065]'
                                : 'bg-[#EEF3FF]'
                              : ''
                          }`}
                        >
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full transition-transform ${
                                isHot ? 'scale-125' : ''
                              }`}
                              style={{ backgroundColor: it.color }}
                            />
                            <span className={`whitespace-nowrap ${tokens.subTextClass}`}>{it.name}</span>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">
                            ¥{formatWan(it.value)}万
                            <span className={`ml-1 hidden text-[10px] font-normal xl:inline ${tokens.mutedTextClass}`}>
                              {pct}%
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex h-[3px] w-full shrink-0 overflow-hidden rounded-full bg-slate-500/20">
                  {structItems.map((it) => (
                    <motion.div
                      key={it.name}
                      initial={{ width: 0 }}
                      animate={{ width: `${structTotal > 0 ? (it.value / structTotal) * 100 : 0}%` }}
                      transition={{ duration: 0.65, ease: SCREEN_EASE }}
                      className="h-full"
                      style={{ backgroundColor: it.color }}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className="h-[224px] lg:h-auto lg:min-h-0 lg:flex-1">
                <EChart option={quarterOption} height="100%" theme={tokens.chartTheme} />
              </div>
            )}
          </ScreenCard>
        </div>

        {/* 中列 (5/12)：三模式战略态势主舞台 + Raycast 级悬停滑动榜单 */}
        <div className="flex min-h-0 flex-col gap-3 md:col-span-2 lg:col-span-5 lg:gap-2.5 xl:gap-3.5">
          <ScreenCard
            tokens={tokens}
            delay={0.09}
            title={`${snap.year} 签约、回款与序时走势`}
            icon={<Activity className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />}
            focusId="overview-trend"
            onFocus={onFocus}
            className="min-h-0 flex-[1.08]"
            headerRight={
              <SegmentedPill
                id="overview-trend"
                value={trendMode}
                onChange={setTrendMode}
                tokens={tokens}
                options={[
                  { value: 'cumulative', label: '累计曲线' },
                  { value: 'monthly', label: '月度分布' },
                  { value: 'rate', label: '达成率' },
                ]}
              />
            }
          >
            {/* 顶部内嵌实时悬停遥测读数带 */}
            <div className="mb-1 flex shrink-0 items-center justify-between gap-2 text-[10.5px] tabular-nums">
              <div className="flex items-center gap-3">
                <span className={`font-semibold ${tokens.mutedTextClass}`}>
                  {activeTelemetryIdx + 1}月{hoveredMonthIdx !== null ? ' · 焦点' : ' · 最新'}
                </span>
                <span>
                  <span className={tokens.mutedTextClass}>{trendMode === 'monthly' ? '当月签约 ' : '累计签约 '}</span>
                  <strong className={toneTextClass('sky', darkMode)}>
                    ¥{formatWan(trendMode === 'monthly' ? snap.monthlySigned[activeTelemetryIdx] : cumSigned[activeTelemetryIdx])}万
                  </strong>
                </span>
                {snap.financeEnabled && (
                  <span className="hidden sm:inline">
                    <span className={tokens.mutedTextClass}>{trendMode === 'monthly' ? '回款 ' : '累计回款 '}</span>
                    <strong className={toneTextClass('emerald', darkMode)}>
                      ¥{formatWan(trendMode === 'monthly' ? snap.monthlyCollected[activeTelemetryIdx] : cumCollected[activeTelemetryIdx])}万
                    </strong>
                  </span>
                )}
              </div>
              <span className={`hidden text-[10px] xl:inline ${tokens.mutedTextClass}`}>
                达成 {cumAchieveRates[activeTelemetryIdx]?.toFixed(1)}%
              </span>
            </div>
            <div className="h-[244px] sm:h-[264px] lg:h-auto lg:min-h-0 lg:flex-1">
              <EChart
                option={trendOption}
                height="100%"
                theme={tokens.chartTheme}
                onEvents={trendEvents}
              />
            </div>
          </ScreenCard>

          <ScreenCard
            tokens={tokens}
            delay={0.17}
            title={rankTab === 'brand' ? '原厂品牌业绩' : '大区业绩'}
            icon={
              rankTab === 'brand' ? (
                <Layers className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />
              ) : (
                <MapPin className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />
              )
            }
            focusId="overview-ranking"
            onFocus={onFocus}
            className="min-h-0 flex-1"
            headerRight={
              <SegmentedPill
                id="overview-rank"
                value={rankTab}
                onChange={setRankTab}
                tokens={tokens}
                options={[
                  { value: 'brand', label: '厂家品牌' },
                  { value: 'region', label: '大区排行' },
                ]}
              />
            }
          >
            {rankTab === 'brand' ? (
              snap.brandStats.length === 0 ? (
                <div className={`flex flex-1 items-center justify-center text-xs ${tokens.mutedTextClass}`}>
                  当前筛选下暂无品牌产出数据
                </div>
              ) : (
                <div
                  className="flex min-h-0 flex-1 flex-col"
                  onMouseLeave={() => setHoveredRankKey(null)}
                >
                  <div className={`max-h-[340px] min-h-0 flex-1 overflow-y-auto pr-1 lg:max-h-none ${tokens.divideYClass}`}>
                    {snap.brandStats.slice(0, brandLimit).map((b, idx) => {
                      const signedW = maxBrandWan > 0 ? Math.round((b.signedWan / maxBrandWan) * 100) : 0;
                      const pipeW = maxBrandWan > 0 ? Math.round((b.pipelineWan / maxBrandWan) * 100) : 0;
                      const isHover = hoveredRankKey === `b-${b.brand}`;
                      const sharePct =
                        snap.grandTotalWan > 0 && b.signedWan > 0
                          ? Math.round((b.signedWan / snap.grandTotalWan) * 100)
                          : 0;
                      return (
                        <button
                          key={b.brand}
                          type="button"
                          onFocus={() => setHoveredRankKey(`b-${b.brand}`)}
                          onBlur={() => setHoveredRankKey(null)}
                          onMouseEnter={() => setHoveredRankKey(`b-${b.brand}`)}
                          onClick={() =>
                            onDrilldown({
                              type: 'brand',
                              item: b,
                              contracts: snap.recentContracts.filter((c) => c.brand === b.brand),
                            })
                          }
                          className="relative flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition active:scale-[0.994] lg:min-h-0 lg:py-[5px] xl:py-[6.5px]"
                        >
                          {isHover && (
                            <motion.span
                              layoutId="rank-hover-pill"
                              transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                              className={`pointer-events-none absolute inset-0 rounded-lg ${
                                darkMode ? 'bg-white/[0.055]' : 'bg-[#EEF3FF]/80'
                              }`}
                            />
                          )}
                          <span
                            className={`relative z-10 w-4 shrink-0 font-mono text-[10.5px] font-bold tabular-nums ${
                              idx < 3 ? toneTextClass('sky', darkMode) : tokens.mutedTextClass
                            }`}
                          >
                            0{idx + 1}
                          </span>
                          <span
                            className={`relative z-10 rounded-md transition ${
                              isHover ? 'ring-1 ring-sky-400/55' : ''
                            }`}
                          >
                            <VendorLogo brand={b.brand} size="xs" variant="tile" />
                          </span>
                          <div className="relative z-10 min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5 text-xs sm:gap-2">
                              <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
                                <span className="shrink-0 whitespace-nowrap font-semibold">{b.brand}</span>
                                {b.isStrategic && (
                                  <span className={`shrink-0 whitespace-nowrap text-[10px] font-semibold ${toneTextClass('indigo', darkMode)}`}>
                                    <span className="sm:hidden">· 战略</span>
                                    <span className="hidden sm:inline">· 战略线</span>
                                  </span>
                                )}
                                <span className={`hidden text-[10px] tabular-nums xl:inline ${tokens.mutedTextClass}`}>
                                  {b.clientCount} 客户{sharePct > 0 ? ` · 占${sharePct}%` : ''}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-baseline gap-1.5 sm:gap-2.5 tabular-nums">
                                <span className={`whitespace-nowrap text-xs font-bold ${toneTextClass('sky', darkMode)}`}>
                                  ¥{formatWan(b.signedWan)}万
                                </span>
                                {b.pipelineWan > 0 && (
                                  <span className={`whitespace-nowrap text-[10px] sm:text-[10.5px] ${tokens.mutedTextClass}`}>
                                    在途 ¥{formatWan(b.pipelineWan)}万
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="mt-1 flex h-[3px] w-full overflow-hidden rounded-full bg-slate-500/20">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${signedW}%` }}
                                transition={{ duration: 0.65, delay: idx * 0.04, ease: SCREEN_EASE }}
                                className={`h-full bg-gradient-to-r from-[#2356D8] to-[#38BDF8] ${
                                  signedW > 8 ? 'cockpit-sheen-bar' : ''
                                }`}
                              />
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${pipeW}%` }}
                                transition={{ duration: 0.65, delay: idx * 0.04 + 0.08, ease: SCREEN_EASE }}
                                className="h-full bg-sky-400/35"
                              />
                            </div>
                          </div>
                          <ChevronRight
                            className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-all ${
                              isHover ? 'translate-x-0.5 opacity-80' : 'opacity-0'
                            } ${tokens.mutedTextClass}`}
                          />
                        </button>
                      );
                    })}
                  </div>
                  {snap.brandStats.length > brandLimit && (
                    <button
                      type="button"
                      onClick={() => onSwitchScene('sales')}
                      className={`group/foot mt-1 flex shrink-0 items-center justify-between rounded-lg border-t px-1.5 pb-0.5 pt-1.5 text-[10.5px] font-medium transition-colors ${tokens.dividerClass} ${tokens.mutedTextClass} ${
                        darkMode ? 'hover:bg-white/[0.04] hover:text-sky-300' : 'hover:bg-[#EEF3FF]/70 hover:text-[#1D46B8]'
                      }`}
                    >
                      <span>共覆盖 {snap.brandStats.length} 个上游厂家品牌</span>
                      <span className="inline-flex items-center gap-0.5 font-semibold">
                        进入品牌矩阵
                        <ChevronRight className="h-3 w-3 transition-transform duration-150 group-hover/foot:translate-x-0.5" />
                      </span>
                    </button>
                  )}
                </div>
              )
            ) : (
              <div
                className="flex min-h-0 flex-1 flex-col gap-2"
                onMouseLeave={() => setHoveredRankKey(null)}
              >
                {/* 四大区空间快捷锁定微胶囊 */}
                {!snap.regionRanking.length && (
                  <p role="status" className={`py-8 text-center text-xs ${tokens.mutedTextClass}`}>暂无大区业绩</p>
                )}
                <div className="grid shrink-0 grid-cols-4 gap-1.5">
                  {snap.regionRanking.map((r) => {
                    const selected = activeRegion === r.region;
                    const active = r.amountWan > 0 || r.projectCount > 0;
                    return (
                      <motion.button
                        key={`pill-${r.region}`}
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        aria-pressed={selected}
                        aria-label={r.region}
                        onClick={() => onSelectRegion(selected ? '全部大区' : r.region)}
                        className={`flex items-center justify-center gap-1.5 rounded-lg py-1 text-[10.5px] font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                          selected
                            ? 'cockpit-btn-primary text-white'
                            : darkMode
                            ? 'cockpit-btn-glass-dark text-slate-300 hover:text-white'
                            : 'cockpit-btn-glass-light text-slate-700 hover:text-[#1D46B8]'
                        }`}
                      >
                        <GlowDot tone={active ? 'sky' : 'indigo'} pulse={selected} />
                        <span>{r.region.replace('大区', '')}</span>
                      </motion.button>
                    );
                  })}
                </div>
                <div className={`min-h-0 flex-1 overflow-y-auto pr-1 ${tokens.divideYClass}`}>
                  {snap.regionRanking.map((r, idx) => {
                    const selected = activeRegion === r.region;
                    const isHover = hoveredRankKey === `r-${r.region}`;
                    const pct = maxRegionWan > 0 ? Math.round((r.amountWan / maxRegionWan) * 100) : 0;
                    return (
                      <div key={r.region} className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-pressed={selected}
                          onFocus={() => setHoveredRankKey(`r-${r.region}`)}
                          onBlur={() => setHoveredRankKey(null)}
                          onMouseEnter={() => setHoveredRankKey(`r-${r.region}`)}
                          onClick={() => onSelectRegion(selected ? '全部大区' : r.region)}
                          className={`relative flex min-w-0 flex-1 flex-col gap-1.5 rounded-lg px-2 py-2 text-left transition ${
                            selected
                              ? darkMode
                                ? 'bg-[#2356D8]/20'
                                : 'bg-[#EEF3FF]'
                              : ''
                          }`}
                        >
                          {isHover && !selected && (
                            <motion.span
                              layoutId="rank-hover-pill"
                              transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                              className={`pointer-events-none absolute inset-0 rounded-lg ${
                                darkMode ? 'bg-white/[0.055]' : 'bg-[#EEF3FF]/80'
                              }`}
                            />
                          )}
                          <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`w-4 text-center font-mono text-[11px] font-bold tabular-nums ${
                                  idx === 0 ? toneTextClass('sky', darkMode) : tokens.mutedTextClass
                                }`}
                              >
                                0{idx + 1}
                              </span>
                              <span className="font-semibold">{r.region}</span>
                              <span className={`truncate text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>
                                在跟 {r.projectCount} 项
                                {snap.channelEnabled ? ` · 渠道 ${r.channelCount} 家` : ''}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
                              <span className={`text-xs font-bold ${r.amountWan > 0 ? toneTextClass('sky', darkMode) : tokens.mutedTextClass}`}>
                                ¥{formatWan(r.amountWan)}万
                              </span>
                              {r.targetWan > 0 && (
                                <span className={`text-[10.5px] font-semibold ${toneTextClass(r.achieveRate >= 80 ? 'emerald' : 'amber', darkMode)}`}>
                                  {r.achieveRate.toFixed(0)}%
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="relative z-10 ml-6">
                            <PrecisionBar
                              pct={r.amountWan > 0 ? Math.max(4, pct) : 0}
                              sheen={r.amountWan > 0}
                            />
                          </div>
                        </button>
                        <button
                          type="button"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:ring-sky-400 hover:bg-sky-400/10"
                          onClick={() => onDrilldown({
                            type: 'region', item: r,
                            contracts: snap.recentContracts.filter((c) => c.region === r.region),
                          })}
                          aria-haspopup="dialog"
                          aria-label={`查看${r.region}明细`}
                          title="查看大区明细"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </ScreenCard>
        </div>

        {/* 右列 (4/12)：可分级过滤预警清单 + 悬停锁定流光时间轴 */}
        <div className="flex min-h-0 flex-col gap-3 md:col-span-2 md:grid md:grid-cols-2 md:gap-3 lg:col-span-4 lg:flex lg:flex-col lg:gap-2.5 xl:gap-3.5">
          <ScreenCard
            tokens={tokens}
            delay={0.12}
            title="风险预警与处置"
            accent={snap.riskAlerts.length > 0 ? 'rose' : 'emerald'}
            icon={
              snap.riskAlerts.length > 0 ? (
                <ShieldAlert className={`h-3.5 w-3.5 ${toneTextClass('rose', darkMode)}`} />
              ) : (
                <ShieldCheck className={`h-3.5 w-3.5 ${toneTextClass('emerald', darkMode)}`} />
              )
            }
            focusId="overview-risks"
            onFocus={onFocus}
            className="min-h-0 flex-[1.06]"
            headerRight={
              snap.riskAlerts.length > 0 ? (
                <SegmentedPill
                  id="overview-risk-filter"
                  value={riskFilter}
                  onChange={setRiskFilter}
                  tokens={tokens}
                  options={[
                    { value: 'all', label: `全部 ${snap.riskAlerts.length}` },
                    { value: 'contract', label: '逾期' },
                    { value: 'sales', label: '缺口' },
                    { value: 'ops', label: '运维' },
                  ]}
                />
              ) : (
                <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${toneTextClass('emerald', darkMode)}`}>
                  <GlowDot tone="emerald" />
                  运行正常
                </span>
              )
            }
          >
            {filteredRisks.length === 0 ? (
              <div className={`flex flex-1 flex-col items-center justify-center gap-1.5 text-xs ${tokens.mutedTextClass}`}>
                <ShieldCheck className={`h-6 w-6 opacity-70 ${toneTextClass('emerald', darkMode)}`} />
                <span>当前分类无异常经营风险</span>
              {riskFilter !== 'all' && <button type="button" className="rounded px-2 py-1 font-medium underline" onClick={() => setRiskFilter('all')}>查看全部</button>}
              </div>
            ) : (
              <div
                className="flex min-h-0 flex-1 flex-col"
                onMouseLeave={() => setHoveredRiskId(null)}
              >
                <div className={`min-h-0 flex-1 overflow-y-auto pr-1 ${tokens.divideYClass}`}>
                  {filteredRisks.slice(0, riskLimit).map((item) => {
                    const isHover = hoveredRiskId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onFocus={() => setHoveredRiskId(item.id)}
                        onBlur={() => setHoveredRiskId(null)}
                        onMouseEnter={() => setHoveredRiskId(item.id)}
                        onClick={() => onDrilldown({ type: 'risk', item })}
                        className={`relative flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-2 text-left transition active:scale-[0.994] lg:min-h-0 ${
                          compactHeight ? 'py-[3.5px]' : 'py-2 lg:py-[4px] xl:py-[7px]'
                        }`}
                      >
                        {isHover && (
                          <motion.span
                            layoutId="risk-hover-pill"
                            transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                            className={`pointer-events-none absolute inset-0 rounded-lg ${
                              darkMode ? 'bg-white/[0.06]' : 'bg-[#EEF3FF]/80'
                            }`}
                          />
                        )}
                        <div className="relative z-10 flex min-w-0 flex-1 items-start gap-2.5">
                          <span className="mt-1.5">
                            <GlowDot tone={item.tone} pulse={item.severity === 'high'} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[11.5px] font-semibold leading-snug xl:text-[12px]">
                              {item.name}
                            </div>
                            {item.detail && (
                              <div className={`mt-0.5 truncate text-[10px] xl:text-[10.5px] ${tokens.mutedTextClass}`}>
                                {item.owner ? `${item.owner} · ` : ''}
                                {item.detail}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="relative z-10 flex shrink-0 items-center gap-1.5">
                          <span className={`whitespace-nowrap text-[11px] font-bold tabular-nums xl:text-[11.5px] ${toneTextClass(item.tone, darkMode)}`}>
                            {item.status}
                          </span>
                          <ChevronRight
                            className={`h-3.5 w-3.5 transition-all ${
                              isHover ? 'translate-x-0.5 opacity-80' : 'opacity-0'
                            } ${tokens.mutedTextClass}`}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
                {filteredRisks.length > riskLimit && (
                  <button
                    type="button"
                    onClick={() => onFocus('overview-risks')}
                    className={`group/foot mt-1 flex shrink-0 items-center justify-between rounded-lg border-t px-1.5 pb-0.5 pt-1.5 text-[10.5px] font-medium transition-colors ${tokens.dividerClass} ${tokens.mutedTextClass} ${
                      darkMode ? 'hover:bg-white/[0.04] hover:text-sky-300' : 'hover:bg-[#EEF3FF]/70 hover:text-[#1D46B8]'
                    }`}
                  >
                    <span>其余 {filteredRisks.length - riskLimit} 项风险预警</span>
                    <span className="inline-flex items-center gap-0.5 font-semibold">
                      查看全部
                      <ChevronRight className="h-3 w-3 transition-transform duration-150 group-hover/foot:translate-x-0.5" />
                    </span>
                  </button>
                )}
              </div>
            )}
          </ScreenCard>

          <ScreenCard
            tokens={tokens}
            delay={0.2}
            title="实时经营动态"
            accent="emerald"
            icon={<Radio className={`h-3.5 w-3.5 ${toneTextClass('emerald', darkMode)}`} />}
            focusId="overview-stream"
            onFocus={onFocus}
            className="min-h-0 flex-1"
            headerRight={
              <SegmentedPill
                id="overview-stream"
                value={streamFilter}
                onChange={setStreamFilter}
                tokens={tokens}
                options={(['全部', '签约', '交付', '渠道'] as const)
                  .filter((t) => t !== '渠道' || snap.channelEnabled)
                  .map((t) => ({ value: t, label: t }))}
              />
            }
          >
            {filteredEvents.length === 0 ? (
              <div className={`flex flex-1 flex-col items-center justify-center gap-1 text-xs ${tokens.mutedTextClass}`}>
                暂无匹配经营动态
              {streamFilter !== '全部' && <button type="button" className="rounded px-2 py-1 font-medium underline" onClick={() => setStreamFilter('全部')}>查看全部</button>}
              </div>
            ) : (
              /* 垂直遥测时间轴：悬停自动锁定阅读焦点 + 点击下钻 + 流光光滴 */
              <div
                className="relative max-h-[320px] min-h-0 flex-1 overflow-y-auto pl-4 pr-1 lg:max-h-none"
                onMouseLeave={() => setHoveredEventIdx(null)}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-2 left-[5px] top-2 w-px overflow-hidden"
                  style={{
                    background: darkMode
                      ? 'linear-gradient(180deg, rgba(56,189,248,0.35) 0%, rgba(148,163,184,0.14) 70%, transparent 100%)'
                      : 'linear-gradient(180deg, rgba(35,86,216,0.28) 0%, rgba(15,23,42,0.08) 70%, transparent 100%)',
                  }}
                >
                  <span
                    className="cockpit-flow-y absolute left-0 h-8 w-full rounded-full"
                    style={{
                      background: darkMode
                        ? 'linear-gradient(180deg, transparent, #38BDF8, transparent)'
                        : 'linear-gradient(180deg, transparent, #2356D8, transparent)',
                    }}
                  />
                </span>
                <div className="space-y-1 py-0.5 xl:space-y-1.5">
                  {filteredEvents.slice(0, eventLimit).map((ev, idx) => {
                    const poolLen = Math.min(eventLimit, filteredEvents.length);
                    const isFocused =
                      hoveredEventIdx !== null
                        ? hoveredEventIdx === idx
                        : poolLen > 0 && idx === pulseIndex % poolLen;
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onFocus={() => setHoveredEventIdx(idx)}
                        onBlur={() => setHoveredEventIdx(null)}
                        onMouseEnter={() => setHoveredEventIdx(idx)}
                        onClick={() => {
                          if (ev.tag === '交付') onSwitchScene('delivery');
                          else if (ev.tag === '商机') onSwitchScene('sales');
                          else onFocus('overview-stream');
                        }}
                        className="relative block w-full rounded-lg px-2 py-1 text-left transition active:scale-[0.995]"
                      >
                        {isFocused && (
                          <motion.span
                            layoutId="stream-focus-pill"
                            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                            className={`pointer-events-none absolute inset-0 rounded-lg ${
                              darkMode
                                ? 'bg-sky-400/[0.09] ring-1 ring-inset ring-sky-400/20'
                                : 'bg-[#EEF3FF]/85 ring-1 ring-inset ring-[#C7D8FE]/70'
                            }`}
                          />
                        )}
                        <span className="absolute -left-[13px] top-2 z-10">
                          <GlowDot tone={ev.tone} pulse={isFocused} />
                        </span>
                        <div className="relative z-10 flex items-center justify-between gap-2 text-[10px] leading-none xl:text-[10.5px]">
                          <div className="flex items-center gap-1.5">
                            <span className={`font-semibold ${toneTextClass(ev.tone, darkMode)}`}>{ev.tag}</span>
                            <span className={tokens.mutedTextClass}>· {ev.region}</span>
                          </div>
                          <span className={`font-mono text-[10px] tabular-nums ${tokens.mutedTextClass}`}>
                            {ev.time}
                          </span>
                        </div>
                        <p className={`relative z-10 mt-1 truncate text-[11px] leading-4 xl:text-[11.5px] ${tokens.subTextClass}`}>
                          {highlightNumericText(ev.text, darkMode)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </ScreenCard>
        </div>
      </div>
    </div>
  );
};
