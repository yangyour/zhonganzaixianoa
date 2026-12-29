import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileCheck2,
  Headphones,
  PackageCheck,
  RefreshCw,
  Rocket,
  Send,
  ShieldCheck,
  Star,
  Wrench,
} from 'lucide-react';
import { EChart, createRichAxisTooltip, vGradient } from '@/components/common/EChart';
import { VendorLogo } from '@/components/common/VendorLogo';
import { IronTriangleGlyph } from '@/components/common/VisualBadges';
import type { CommandScreenSnapshot } from '@/services/api/commandScreen.api';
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
  toneTextClass,
  useSpotlightProps,
  type DrilldownPayload,
  type FocusWidgetId,
  type ScreenTokens,
} from '../screenTheme';

interface DeliveryServiceSceneProps {
  snap: CommandScreenSnapshot;
  tokens: ScreenTokens;
  onDrilldown: (payload: DrilldownPayload) => void;
  onFocus: (id: FocusWidgetId) => void;
}

const PMP_STAGE_ICONS: Record<string, React.FC<{ className?: string }>> = {
  启动: Rocket,
  执行: Wrench,
  收尾: PackageCheck,
  复核: FileCheck2,
  推送: Send,
  评价: Star,
  完成: CheckCircle2,
};

export const DeliveryServiceScene: React.FC<DeliveryServiceSceneProps> = ({
  snap,
  tokens,
  onDrilldown,
  onFocus,
}) => {
  const { darkMode } = tokens;
  const onRibbonMove = useSpotlightProps();
  const [ticketFilter, setTicketFilter] = useState<'all' | 'open' | 'overdue'>('all');
  const [hoveredStage, setHoveredStage] = useState<string | null>(null);
  const [hoveredDelId, setHoveredDelId] = useState<string | null>(null);
  const [hoveredTicketId, setHoveredTicketId] = useState<string | null>(null);

  const visibleTickets = useMemo(() => {
    if (ticketFilter === 'overdue') return snap.service.items.filter((t) => t.isOverdue);
    if (ticketFilter === 'open') return snap.service.items.filter((t) => !/关闭|闭环|完成/.test(t.status));
    return snap.service.items;
  }, [snap.service.items, ticketFilter]);

  const maxStageCount = Math.max(...snap.delivery.stages.map((s) => s.count), 1);
  const peakInProgressStage = useMemo(() => {
    const candidates = snap.delivery.stages.filter((s) => s.stage !== '完成' && s.count > 0);
    candidates.sort((a, b) => b.count - a.count);
    return candidates[0]?.stage || null;
  }, [snap.delivery.stages]);
  const hoveredStageObj = useMemo(
    () => (hoveredStage ? snap.delivery.stages.find((s) => s.stage === hoveredStage) || null : null),
    [hoveredStage, snap.delivery.stages]
  );
  const deliveryDonePct =
    snap.delivery.totalCount > 0
      ? Math.min(100, (snap.delivery.completedCount / snap.delivery.totalCount) * 100)
      : 0;

  const pmpOption: EChartsOption = useMemo(
    () => ({
      animationDuration: 320,
      tooltip: createRichAxisTooltip({
        unit: ' 个',
        dark: darkMode,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const st = snap.delivery.stages[idx];
          if (!st) return null;
          return `合同总额：¥${formatWan(st.amountWan)}万 · 点击查看项目清单`;
        },
      }),
      grid: { left: 28, right: 12, top: 20, bottom: 24, containLabel: false },
      xAxis: {
        type: 'category',
        data: snap.delivery.stages.map((s) => s.stage),
        axisLabel: { color: tokens.inkSecondary, fontSize: 11, fontWeight: 600 },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        max: Math.max(3, maxStageCount + 1),
        axisLabel: { color: tokens.inkMuted, fontSize: 10.5 },
        splitLine: { lineStyle: { color: tokens.gridLine, type: 'dashed' } },
      },
      series: [
        {
          name: '项目数量',
          type: 'bar',
          barMaxWidth: 28,
          cursor: 'pointer',
          showBackground: true,
          backgroundStyle: {
            color: darkMode ? 'rgba(148,163,184,0.05)' : '#F1F5F9',
            borderRadius: [6, 6, 0, 0],
          },
          data: snap.delivery.stages.map((s) => ({
            value: s.count,
            itemStyle: {
              borderRadius: [6, 6, 0, 0],
              color:
                s.stage === '完成'
                  ? vGradient('#34D399', '#0F8A5F')
                  : s.stage === '执行' || s.stage === '收尾'
                  ? vGradient('#38BDF8', '#2356D8')
                  : vGradient('#818CF8', '#4338CA'),
            },
          })),
          label: {
            show: true,
            position: 'top',
            formatter: (params: unknown) => {
              const v = Number((params as { value?: unknown })?.value ?? 0);
              return v > 0 ? String(v) : '';
            },
            color: darkMode ? '#E2E8F0' : '#0F172A',
            fontSize: 12,
            fontWeight: 700,
          },
        },
      ],
    }),
    [darkMode, maxStageCount, snap.delivery.stages, tokens.gridLine, tokens.inkMuted, tokens.inkSecondary]
  );

  const pmpEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const stage = (params as { name?: string })?.name;
        if (!stage) return;
        onDrilldown({
          type: 'deliveryStage',
          stage,
          items: snap.delivery.items.filter((it) => it.stage === stage),
        });
      },
    }),
    [onDrilldown, snap.delivery.items]
  );

  const npsLabel =
    snap.delivery.npsScore >= 70
      ? { text: '卓越口碑', tone: 'emerald' as const }
      : snap.delivery.npsScore >= 50
      ? { text: '优秀忠诚', tone: 'emerald' as const }
      : snap.delivery.npsScore >= 0
      ? { text: '运行良好', tone: 'sky' as const }
      : { text: '口碑预警', tone: 'rose' as const };

  // 与视窗一统一的精密刻度盘风格 NPS 仪表
  const npsGaugeOption: EChartsOption = useMemo(
    () => ({
      animationDuration: 340,
      series: [
        {
          type: 'gauge',
          startAngle: 210,
          endAngle: -30,
          min: -100,
          max: 100,
          radius: '98%',
          center: ['50%', '60%'],
          axisLine: { show: false },
          pointer: { show: false },
          axisLabel: { show: false },
          detail: { show: false },
          splitNumber: 8,
          splitLine: {
            length: 4.5,
            distance: -2,
            lineStyle: { width: 1, color: darkMode ? 'rgba(148,163,184,0.24)' : 'rgba(15,23,42,0.14)' },
          },
          axisTick: {
            splitNumber: 4,
            length: 2,
            distance: -2,
            lineStyle: { width: 1, color: darkMode ? 'rgba(148,163,184,0.10)' : 'rgba(15,23,42,0.07)' },
          },
        },
        {
          type: 'gauge',
          startAngle: 210,
          endAngle: -30,
          min: -100,
          max: 100,
          radius: '85%',
          center: ['50%', '60%'],
          progress: {
            show: true,
            width: 9,
            roundCap: true,
            itemStyle: {
              color:
                snap.delivery.npsScore >= 50
                  ? vGradient('#34D399', '#0F8A5F')
                  : snap.delivery.npsScore >= 0
                  ? vGradient('#38BDF8', '#2356D8')
                  : '#F43F5E',
              shadowBlur: darkMode ? 12 : 0,
              shadowColor: 'rgba(16, 185, 129, 0.4)',
            },
          },
          axisLine: {
            roundCap: true,
            lineStyle: {
              width: 9,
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
            formatter: '{value}',
            fontSize: 26,
            fontWeight: 800,
            color: tokens.inkPrimary,
          },
          title: {
            offsetCenter: [0, '26%'],
            fontSize: 10.5,
            color: tokens.inkMuted,
          },
          data: [{ value: snap.delivery.npsScore, name: 'NPS 净推荐值' }],
        },
      ],
    }),
    [darkMode, snap.delivery.npsScore, tokens.inkMuted, tokens.inkPrimary]
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 xl:gap-3.5">
      {/* 通栏玻璃服务指标带（手机/平板 2×2 星辉瓷卡 + 桌面通栏） */}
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
            className="pointer-events-none absolute inset-x-16 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/45 to-transparent"
          />
        )}
        <div className="grid grid-cols-2 gap-2.5 lg:flex lg:flex-row lg:items-center lg:gap-0">
          {[
            {
              label: '在途 PMP 交付',
              val: snap.delivery.activeCount,
              decimals: 0,
              suffix: ' 个',
              status: `铁三角 ${snap.delivery.ironTriangleCount}`,
              tone: 'indigo' as const,
              pct: deliveryDonePct,
              barGrad: 'from-[#4338CA] to-[#38BDF8]',
              subLeft: `累计 ${snap.delivery.totalCount} 项`,
              subRight: `完工 ${snap.delivery.completedCount}`,
            },
            {
              label: '验收齐套率',
              val: snap.delivery.checklistReadyRate,
              decimals: 1,
              suffix: '%',
              status: snap.delivery.checklistReadyRate >= 85 ? '良好' : '待补齐',
              tone: (snap.delivery.checklistReadyRate >= 85 ? 'emerald' : 'amber') as 'emerald' | 'amber',
              pct: snap.delivery.checklistReadyRate,
              barGrad:
                snap.delivery.checklistReadyRate >= 85
                  ? 'from-[#0F8A5F] to-[#34D399]'
                  : 'from-[#D97706] to-[#FBBF24]',
              subLeft: `均分 ${snap.delivery.avgReviewScore.toFixed(1)}`,
              subRight: `${snap.delivery.reviewCount} 份评价`,
            },
            {
              label: '服务续费率',
              val: snap.renewal.renewalRate,
              decimals: 1,
              suffix: '%',
              status: snap.renewal.dueSoonCount > 0 ? `${snap.renewal.dueSoonCount} 临期` : '正常',
              tone: (snap.renewal.dueSoonCount > 0 ? 'amber' : 'emerald') as 'amber' | 'emerald',
              pct: snap.renewal.renewalRate,
              barGrad:
                snap.renewal.dueSoonCount > 0
                  ? 'from-[#D97706] to-[#FBBF24]'
                  : 'from-[#0F8A5F] to-[#34D399]',
              subLeft: `已续 ¥${formatWan(snap.renewal.wonWan)}`,
              subRight: `预计 ¥${formatWan(snap.renewal.estimatedWan)}`,
            },
            {
              label: '工单 SLA 达成',
              val: snap.service.slaRate,
              decimals: 1,
              suffix: '%',
              status: snap.service.overdueCount > 0 ? `${snap.service.overdueCount} 超时` : '零超时',
              tone: (snap.service.slaRate < 80
                ? 'rose'
                : snap.service.overdueCount > 0
                ? 'amber'
                : 'emerald') as 'rose' | 'amber' | 'emerald',
              pct: snap.service.slaRate,
              barGrad:
                snap.service.slaRate < 80
                  ? 'from-[#DC2626] to-[#FB7185]'
                  : snap.service.overdueCount > 0
                  ? 'from-[#D97706] to-[#FBBF24]'
                  : 'from-[#0F8A5F] to-[#34D399]',
              markerPct: 90,
              markerTitle: '90% SLA 达标基准',
              subLeft: `处理中 ${snap.service.openCount} 单`,
              subRight: `闭环 ${snap.service.closedCount} 单`,
            },
          ].map((card, idx) => (
            <React.Fragment key={card.label}>
              {idx > 0 && <VerticalHairline darkMode={darkMode} />}
              <div
                className={`flex min-w-0 flex-1 flex-col justify-between rounded-xl border px-3 py-2.5 lg:rounded-none lg:border-0 lg:bg-transparent lg:py-0 ${tokens.innerRowClass} ${
                  idx === 0 ? 'lg:pl-0 lg:pr-5' : idx === 3 ? 'lg:pl-5 lg:pr-0' : 'lg:px-5'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className={`truncate text-[11px] font-medium ${tokens.mutedTextClass}`}>
                    {card.label}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 text-[10px] sm:text-[10.5px] font-semibold tabular-nums ${toneTextClass(
                      card.tone,
                      darkMode
                    )}`}
                  >
                    <GlowDot tone={card.tone} pulse={card.tone === 'rose' || (idx === 3 && snap.service.overdueCount > 0)} />
                    {card.status}
                  </span>
                </div>
                <div className="mt-1.5">
                  <AnimatedNumber
                    value={card.val}
                    decimals={card.decimals}
                    suffix={card.suffix}
                    className={`text-[18px] font-extrabold leading-none tracking-[-0.02em] sm:text-[22px] xl:text-[24px] ${
                      idx === 0
                        ? darkMode
                          ? 'text-white'
                          : 'text-slate-900'
                        : toneTextClass(card.tone, darkMode)
                    }`}
                  />
                </div>
                <div className="mt-2">
                  <PrecisionBar
                    pct={card.pct}
                    gradientClass={card.barGrad}
                    markerPct={card.markerPct}
                    markerTitle={card.markerTitle}
                    heightClass="h-[2px]"
                  />
                  <div className={`mt-1.5 flex items-center justify-between gap-1.5 text-[10px] sm:text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>
                    <span className="truncate">{card.subLeft}</span>
                    <span className="shrink-0">{card.subRight}</span>
                  </div>
                </div>
              </div>
            </React.Fragment>
          ))}
        </div>
      </motion.section>

      {/* 主体：左中 8/12 + 右 4/12 */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-2.5 xl:gap-3.5">
        <div className="flex min-h-0 flex-col gap-3 lg:col-span-8 lg:gap-2.5 xl:gap-3.5">
          {/* PMP 七步交付连接管线 + 柱图 */}
          <ScreenCard
            tokens={tokens}
            delay={0.05}
            title="PMP 七步交付阶段分布"
            icon={<PackageCheck className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />}
            focusId="delivery-pmp"
            onFocus={onFocus}
            className="min-h-0 flex-[1.08]"
            headerRight={
              <span className={`text-[10.5px] tabular-nums ${hoveredStageObj ? toneTextClass('sky', darkMode) : tokens.mutedTextClass}`}>
                {hoveredStageObj
                  ? `${hoveredStageObj.stage}阶段 · ${hoveredStageObj.count} 项 · ¥${formatWan(hoveredStageObj.amountWan)}万`
                  : `在途 ${snap.delivery.activeCount} 项`}
              </span>
            }
          >
            {/* 连接式精密七步管线（带连续流光脉冲 + 手机自适应不折行） */}
            <div
              className="relative mb-2 grid shrink-0 grid-cols-7 items-center py-1 pl-0 pr-0 sm:pl-[28px] sm:pr-[12px]"
              onMouseLeave={() => setHoveredStage(null)}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-[7%] right-[7%] top-[18px] h-px overflow-hidden sm:left-[calc(28px+7%)] sm:right-[calc(12px+7%)]"
                style={{
                  background: darkMode
                    ? 'linear-gradient(90deg, rgba(129,140,248,0.28), rgba(56,189,248,0.45), rgba(16,185,129,0.45))'
                    : 'linear-gradient(90deg, rgba(67,56,202,0.18), rgba(35,86,216,0.28), rgba(15,138,95,0.28))',
                }}
              >
                <span
                  className="cockpit-flow-x absolute top-0 h-full w-16 rounded-full"
                  style={{
                    background: darkMode
                      ? 'linear-gradient(90deg, transparent, #7DD3FC, transparent)'
                      : 'linear-gradient(90deg, transparent, #2356D8, transparent)',
                  }}
                />
              </span>
              {snap.delivery.stages.map((st) => {
                const Icon = PMP_STAGE_ICONS[st.stage] || CheckCircle2;
                const active = st.count > 0;
                const isDone = st.stage === '完成';
                const isPeak = st.stage === peakInProgressStage;
                return (
                  <motion.button
                    key={st.stage}
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    aria-haspopup="dialog"
                    aria-label={`${st.stage}，${st.count} 个项目`}
                    onFocus={() => setHoveredStage(st.stage)}
                    onBlur={() => setHoveredStage(null)}
                    onMouseEnter={() => setHoveredStage(st.stage)}
                    onClick={() =>
                      onDrilldown({
                        type: 'deliveryStage',
                        stage: st.stage,
                        items: snap.delivery.items.filter((it) => it.stage === st.stage),
                      })
                    }
                    className="group/node relative z-10 flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 sm:min-h-0 sm:px-1"
                  >
                    <span className="relative flex h-7 w-7 items-center justify-center">
                      {isPeak && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 animate-ping rounded-full bg-sky-400/25"
                        />
                      )}
                      <span
                        className={`relative flex h-7 w-7 items-center justify-center rounded-full border transition group-hover/node:scale-110 ${
                          active
                            ? isDone
                              ? darkMode
                                ? 'border-emerald-400/50 bg-[#07261E] text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                                : 'border-emerald-300 bg-emerald-50 text-[#0F8A5F]'
                              : darkMode
                              ? 'border-sky-400/50 bg-[#0A2044] text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.28)]'
                              : 'border-[#C7D8FE] bg-[#EEF3FF] text-[#2356D8]'
                            : darkMode
                            ? 'border-white/10 bg-[#071124] text-slate-500'
                            : 'border-[#DCE3EE] bg-white text-slate-400'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                    </span>
                    <div className="flex flex-col items-center gap-0 text-[10px] leading-tight sm:flex-row sm:gap-1 sm:text-[10.5px]">
                      <span className={`whitespace-nowrap ${active ? 'font-semibold' : tokens.mutedTextClass}`}>{st.stage}</span>
                      <span
                        className={`font-mono text-[9.5px] font-bold tabular-nums sm:text-[10px] ${
                          active ? toneTextClass(isDone ? 'emerald' : 'sky', darkMode) : tokens.mutedTextClass
                        }`}
                      >
                        {st.count}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
            <div className="h-[224px] sm:h-[244px] lg:h-auto lg:min-h-0 lg:flex-1">
              <EChart
                option={pmpOption}
                height="100%"
                theme={tokens.chartTheme}
                empty={snap.delivery.totalCount === 0}
                emptyText="暂无交付单据"
                onEvents={pmpEvents}
              />
            </div>
          </ScreenCard>

          {/* 下半：NPS & 续费盘 + 无框重点在途交付清单 */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 md:grid-cols-12 xl:gap-3.5">
            <ScreenCard
              tokens={tokens}
              delay={0.13}
              title="满意度与续费健康度"
              accent="emerald"
              icon={<Star className={`h-3.5 w-3.5 ${toneTextClass('amber', darkMode)}`} />}
              focusId="delivery-nps"
              onFocus={onFocus}
              className="min-h-0 md:col-span-5"
              headerRight={
                <span className={`inline-flex items-center gap-1.5 text-[10.5px] font-semibold ${toneTextClass(npsLabel.tone, darkMode)}`}>
                  <GlowDot tone={npsLabel.tone} pulse={snap.delivery.npsScore >= 50} />
                  {snap.delivery.reviewCount ? npsLabel.text : '暂无评价'}
                </span>
              }
            >
              <div className="relative h-[196px] sm:h-[210px] lg:h-auto lg:min-h-[120px] lg:flex-1">
                {darkMode && (
                  <span
                    aria-hidden="true"
                    className="cockpit-core-glow pointer-events-none absolute left-1/2 top-[58%] h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl"
                    style={{
                      background:
                        snap.delivery.npsScore >= 50
                          ? 'radial-gradient(circle, rgba(16,185,129,0.28), transparent 72%)'
                          : 'radial-gradient(circle, rgba(56,189,248,0.25), transparent 72%)',
                    }}
                  />
                )}
                <OrbitalHaloSvg
                  darkMode={darkMode}
                  accent="emerald"
                  className="absolute left-1/2 top-[60%] h-[152px] w-[152px] -translate-x-1/2 -translate-y-1/2 lg:h-[118px] lg:w-[118px] xl:h-[136px] xl:w-[136px]"
                />
                <EChart option={npsGaugeOption} height="100%" theme={tokens.chartTheme} empty={!snap.delivery.reviewCount} emptyText="暂无客户评价" />
              </div>
              <div className={`mt-1 grid grid-cols-2 gap-2 border-t pt-2 text-[10.5px] tabular-nums ${tokens.dividerClass}`}>
                <div>
                  <div className={tokens.mutedTextClass}>续费赢单 / 总数</div>
                  <div className="mt-0.5 font-bold">
                    {snap.renewal.wonCount} / {snap.renewal.totalCount}
                  </div>
                </div>
                <div className="text-right">
                  <div className={tokens.mutedTextClass}>评价样本</div>
                  <div className="mt-0.5 font-bold">
                    {snap.delivery.reviewCount ? `${snap.delivery.reviewCount} 份 · ${snap.delivery.avgReviewScore.toFixed(1)}分` : '—'}
                  </div>
                </div>
              </div>
            </ScreenCard>

            <ScreenCard
              tokens={tokens}
              delay={0.17}
              title="在途重点交付项目"
              icon={<RefreshCw className={`h-3.5 w-3.5 ${toneTextClass('emerald', darkMode)}`} />}
              className="min-h-0 md:col-span-7"
              headerRight={<span className={`text-[10.5px] tabular-nums ${tokens.mutedTextClass}`}>{snap.delivery.items.length} 项</span>}
            >
              {snap.delivery.items.length === 0 ? (
                <div className={`flex flex-1 items-center justify-center text-xs ${tokens.mutedTextClass}`}>
                  暂无在途交付项目
                </div>
              ) : (
                <div
                  className={`max-h-[340px] min-h-0 flex-1 overflow-y-auto pr-1 lg:max-h-none ${tokens.divideYClass}`}
                  onMouseLeave={() => setHoveredDelId(null)}
                >
                  {snap.delivery.items.slice(0, 6).map((item) => {
                    const readyPct = Math.round((item.checklistDone / Math.max(1, item.checklistTotal)) * 100);
                    const isHover = hoveredDelId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onFocus={() => setHoveredDelId(item.id)}
                        onBlur={() => setHoveredDelId(null)}
                        onMouseEnter={() => setHoveredDelId(item.id)}
                        onClick={() =>
                          onDrilldown({
                            type: 'deliveryStage',
                            stage: item.stage,
                            items: [item],
                          })
                        }
                        className="relative flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-lg px-2 py-2 text-left transition active:scale-[0.994] lg:min-h-0 lg:py-[6px] xl:py-2"
                      >
                        {isHover && (
                          <motion.span
                            layoutId="del-item-hover"
                            transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                            className={`pointer-events-none absolute inset-0 rounded-lg ${
                              darkMode ? 'bg-white/[0.055]' : 'bg-[#EEF3FF]/80'
                            }`}
                          />
                        )}
                        <div className="relative z-10 min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {item.isIronTriangle && (
                              <IronTriangleGlyph className={`h-3 w-3 shrink-0 ${toneTextClass('indigo', darkMode)}`} />
                            )}
                            <span className="truncate text-[11.5px] font-semibold">{item.customerName}</span>
                            <span className={`shrink-0 text-[10px] font-semibold ${toneTextClass(item.stage === '完成' ? 'emerald' : 'sky', darkMode)}`}>
                              · {item.stage}
                            </span>
                          </div>
                          <div className={`mt-0.5 flex items-center gap-1.5 text-[10px] tabular-nums ${tokens.mutedTextClass}`}>
                            <span>{item.orderNo}</span>
                            <span>·</span>
                            <span>{item.techLead || item.owner}</span>
                            <span>·</span>
                            <span>¥{formatWan(item.amountWan)}万</span>
                          </div>
                        </div>
                        <div className="relative z-10 shrink-0 text-right tabular-nums">
                          <div className={`text-[10.5px] font-semibold ${toneTextClass(readyPct >= 100 ? 'emerald' : 'amber', darkMode)}`}>
                            验收 {item.checklistDone}/{item.checklistTotal}
                          </div>
                          <div className="mt-1 w-14">
                            <PrecisionBar
                              pct={readyPct}
                              gradientClass={
                                readyPct >= 100
                                  ? 'from-[#0F8A5F] to-[#34D399]'
                                  : 'from-[#D97706] to-[#FBBF24]'
                              }
                              sheen={readyPct >= 100}
                            />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </ScreenCard>
          </div>
        </div>

        {/* 右列 (4/12)：零嵌套盒子 400 / 企微实时工单池 */}
        <ScreenCard
          tokens={tokens}
          delay={0.11}
          title="400 / 企微实时工单池"
          accent={snap.service.overdueCount > 0 ? 'rose' : 'cobalt'}
          icon={<Headphones className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />}
          focusId="delivery-tickets"
          onFocus={onFocus}
          className="min-h-0 lg:col-span-4"
          headerRight={
            <SegmentedPill
              id="delivery-tickets"
              value={ticketFilter}
              onChange={setTicketFilter}
              tokens={tokens}
              options={[
                { value: 'all', label: '全部' },
                { value: 'open', label: '处理中' },
                { value: 'overdue', label: '超时' },
              ]}
            />
          }
        >
          {visibleTickets.length === 0 ? (
            <div className={`flex flex-1 flex-col items-center justify-center gap-1.5 text-xs ${tokens.mutedTextClass}`}>
              <ShieldCheck className={`h-6 w-6 opacity-70 ${toneTextClass('emerald', darkMode)}`} />
              <span>当前无匹配服务工单</span>
            {ticketFilter !== 'all' && <button type="button" onClick={() => setTicketFilter('all')} className="rounded p-1 underline">查看全部</button>}
            </div>
          ) : (
            <div
              className={`max-h-[380px] min-h-0 flex-1 overflow-y-auto pr-1 lg:max-h-none ${tokens.divideYClass}`}
              onMouseLeave={() => setHoveredTicketId(null)}
            >
              {visibleTickets.map((tk) => {
                const tkTone: 'rose' | 'emerald' | 'sky' = tk.isOverdue
                  ? 'rose'
                  : tk.status === '已关闭' || tk.status === '已闭环'
                  ? 'emerald'
                  : 'sky';
                const isHover = hoveredTicketId === tk.id;
                return (
                  <button
                    key={tk.id}
                    type="button"
                    onFocus={() => setHoveredTicketId(tk.id)}
                    onBlur={() => setHoveredTicketId(null)}
                    onMouseEnter={() => setHoveredTicketId(tk.id)}
                    onClick={() => onDrilldown({ type: 'ticket', item: tk })}
                    className="relative flex min-h-[44px] w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition active:scale-[0.994] lg:min-h-0 xl:py-2.5"
                  >
                    {isHover && (
                      <motion.span
                        layoutId="del-ticket-hover"
                        transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                        className={`pointer-events-none absolute inset-0 rounded-lg ${
                          darkMode ? 'bg-white/[0.055]' : 'bg-[#EEF3FF]/80'
                        }`}
                      />
                    )}
                    <span className="relative z-10 mt-1.5">
                      <GlowDot tone={tkTone} pulse={tk.isOverdue} />
                    </span>
                    {tk.vendorBrand && tk.vendorBrand !== '综合' && tk.vendorBrand !== 'MSP' ? (
                      <span className={`relative z-10 mt-0.5 rounded-md transition ${isHover ? 'ring-1 ring-sky-400/55' : ''}`}>
                        <VendorLogo brand={tk.vendorBrand} size="xs" variant="tile" />
                      </span>
                    ) : null}
                    <div className="relative z-10 min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11.5px] font-semibold">{tk.title}</span>
                        <span className={`shrink-0 text-[10.5px] font-semibold ${toneTextClass(tkTone, darkMode)}`}>
                          {tk.isOverdue ? 'SLA 超时' : tk.status}
                        </span>
                      </div>
                      <div className={`mt-1 flex items-center justify-between gap-2 text-[10px] ${tokens.mutedTextClass}`}>
                        <span className="truncate">
                          {tk.customerName} · {tk.assignee || '待指派'}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                          <Clock3 className="h-2.5 w-2.5" />
                          {tk.ageHours}h
                        </span>
                      </div>
                    </div>
                    <ChevronRight
                      className={`relative z-10 mt-1 h-3.5 w-3.5 shrink-0 transition-all ${
                        isHover ? 'translate-x-0.5 opacity-80' : 'opacity-0'
                      } ${tokens.mutedTextClass}`}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </ScreenCard>
      </div>
    </div>
  );
};
