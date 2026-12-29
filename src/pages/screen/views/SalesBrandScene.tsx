import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  Building2,
  ChevronRight,
  Filter,
  Layers,
  Target,
  Users,
} from 'lucide-react';
import { EChart, createRichAxisTooltip, hGradient } from '@/components/common/EChart';
import { DistributorSalesScreenPanel } from '@/components/analytics/DistributorSalesScreenPanel';
import { VendorLogo } from '@/components/common/VendorLogo';
import { IronTriangleGlyph } from '@/components/common/VisualBadges';
import { useViewport } from '@/hooks/useViewport';
import { useOAStore } from '@/store/OAStoreContext';
import type { CommandScreenSnapshot } from '@/services/api/commandScreen.api';
import {
  AnimatedNumber,
  GlowDot,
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

interface SalesBrandSceneProps {
  snap: CommandScreenSnapshot;
  tokens: ScreenTokens;
  year?: number;
  onDrilldown: (payload: DrilldownPayload) => void;
  onFocus: (id: FocusWidgetId) => void;
}

export const SalesBrandScene: React.FC<SalesBrandSceneProps> = ({
  snap,
  tokens,
  year = 2026,
  onDrilldown,
  onFocus,
}) => {
  const { darkMode } = tokens;
  const { isMobile } = useViewport();
  const { isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const onRibbonMove = useSpotlightProps();
  const [sceneMode, setSceneMode] = useState<'distributor' | 'pipeline'>(
    channelEnabled ? 'distributor' : 'pipeline'
  );
  const effectiveSceneMode = channelEnabled ? sceneMode : 'pipeline';
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'top' | 'alert'>('all');
  const [brandFilter, setBrandFilter] = useState<'all' | 'strategic'>('all');
  const [hoveredFunnelIdx, setHoveredFunnelIdx] = useState<number | null>(null);
  const [hoveredOwnerId, setHoveredOwnerId] = useState<string | null>(null);
  const [hoveredBrand, setHoveredBrand] = useState<string | null>(null);
  const [hoveredKaId, setHoveredKaId] = useState<string | null>(null);

  const strategicBrands = useMemo(
    () => snap.brandStats.filter((b) => b.isStrategic),
    [snap.brandStats]
  );
  const strategicSignedSum = useMemo(
    () => strategicBrands.reduce((s, b) => s + b.signedWan, 0),
    [strategicBrands]
  );
  const strategicSharePct =
    snap.grandTotalWan > 0 ? Math.min(100, (strategicSignedSum / snap.grandTotalWan) * 100) : 0;
  const mustWinSharePct =
    snap.pipelineWan > 0 ? Math.min(100, (snap.mustWinWan / snap.pipelineWan) * 100) : 0;
  const visibleBrands = brandFilter === 'strategic' ? strategicBrands : snap.brandStats;

  const visibleOwners = useMemo(() => {
    if (ownerFilter === 'top') return snap.ownerRanking.slice(0, 5);
    if (ownerFilter === 'alert') {
      return snap.ownerRanking.filter((o) => o.isCoverageAlert || o.achieveRate < 60);
    }
    return snap.ownerRanking;
  }, [ownerFilter, snap.ownerRanking]);

  const ironKaCount = snap.kaClients.filter((k) => k.isIronTriangle).length;
  const kaTargetSum = snap.kaClients.reduce((s, k) => s + k.annualTargetWan, 0);
  const kaSignedSum = snap.kaClients.reduce((s, k) => s + k.signedWan, 0);
  const kaAchieveRate = kaTargetSum > 0 ? Number(((kaSignedSum / kaTargetSum) * 100).toFixed(1)) : 0;

  const funnelOption: EChartsOption = useMemo(() => {
    const palette: [string, string][] = darkMode
      ? [
          ['#1E3A8A', '#2356D8'],
          ['#2356D8', '#3B82F6'],
          ['#0284C7', '#38BDF8'],
          ['#0E7490', '#06B6D4'],
          ['#0F766E', '#14B8A6'],
          ['#047857', '#10B981'],
          ['#0F8A5F', '#34D399'],
        ]
      : [
          ['#1E3A8A', '#2356D8'],
          ['#1D46B8', '#3B82F6'],
          ['#0369A1', '#0284C7'],
          ['#0E7490', '#0891B2'],
          ['#0F766E', '#0D9488'],
          ['#047857', '#059669'],
          ['#0F8A5F', '#10B981'],
        ];
    const reversed = [...snap.funnelStages].reverse();
    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        dark: darkMode,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const st = reversed[idx];
          if (!st) return null;
          return `商机数：${st.count} 个 · 必签：¥${formatWan(st.mustWinWan)}万`;
        },
      }),
      grid: { left: 4, right: isMobile ? 84 : 98, top: 4, bottom: 4, containLabel: true },
      xAxis: { type: 'value', show: false },
      yAxis: {
        type: 'category',
        data: reversed.map((s) => s.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: tokens.inkSecondary, fontSize: isMobile ? 10.5 : 11, fontWeight: 500 },
      },
      series: [
        {
          name: '阶段金额',
          type: 'bar',
          barMaxWidth: 14,
          barMinHeight: 3,
          cursor: 'pointer',
          showBackground: true,
          backgroundStyle: {
            color: darkMode ? 'rgba(148,163,184,0.06)' : '#F1F5F9',
            borderRadius: 6,
          },
          data: reversed.map((s, rIdx) => {
            const cIdx = reversed.length - 1 - rIdx;
            const [c1, c2] = palette[cIdx % palette.length];
            return {
              value: s.amountWan,
              itemStyle: {
                borderRadius: [0, 6, 6, 0],
                color: hGradient(c1, c2),
              },
            };
          }),
          label: {
            show: true,
            position: 'right',
            formatter: (params: unknown) => {
              const p = params as { dataIndex?: number; value?: number };
              const st = reversed[p.dataIndex ?? 0];
              const v = Number(p.value ?? 0);
              return v > 0 || (st?.count ?? 0) > 0
                ? `{val|¥${formatWan(v)}万} {cnt|(${st?.count ?? 0})}`
                : `{zero|¥0万}`;
            },
            rich: {
              val: { color: darkMode ? '#38BDF8' : '#1D46B8', fontSize: 11, fontWeight: 700 },
              cnt: { color: tokens.inkMuted, fontSize: 10 },
              zero: { color: tokens.inkMuted, fontSize: 10 },
            },
          },
        },
      ],
    };
  }, [darkMode, isMobile, snap.funnelStages, tokens.inkMuted, tokens.inkSecondary]);

  const reversedFunnel = useMemo(() => [...snap.funnelStages].reverse(), [snap.funnelStages]);
  const activeFunnelStage = useMemo(() => {
    if (hoveredFunnelIdx !== null && reversedFunnel[hoveredFunnelIdx]) {
      return reversedFunnel[hoveredFunnelIdx];
    }
    return [...snap.funnelStages].sort((a, b) => b.amountWan - a.amountWan)[0] || null;
  }, [hoveredFunnelIdx, reversedFunnel, snap.funnelStages]);

  const funnelEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const name = (params as { name?: string })?.name;
        const found = snap.funnelStages.find((s) => s.label === name);
        if (found) onDrilldown({ type: 'funnel', stage: found });
      },
      mouseover: (params: unknown) => {
        const idx = (params as { dataIndex?: number })?.dataIndex;
        if (typeof idx === 'number') setHoveredFunnelIdx(idx);
      },
      globalout: () => setHoveredFunnelIdx(null),
    }),
    [onDrilldown, snap.funnelStages]
  );

  const maxBrandTotal = Math.max(
    ...visibleBrands.map((b) => Math.max(b.targetWan, b.signedWan + b.pipelineWan)),
    1
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 xl:gap-3.5">
      {channelEnabled && (
        <div className="flex items-center justify-between gap-2">
          <SegmentedPill
            id="sales-scene-mode"
            value={effectiveSceneMode}
            onChange={(v) => setSceneMode(v as 'distributor' | 'pipeline')}
            tokens={tokens}
            options={[
              { value: 'distributor', label: '总代销售业绩大屏' },
              { value: 'pipeline', label: '商机与品牌穿透' },
            ]}
          />
        </div>
      )}

      {effectiveSceneMode === 'distributor' ? (
        <div className="min-h-0 flex-1 overscroll-contain lg:overflow-y-auto lg:pr-1">
          <DistributorSalesScreenPanel darkMode={darkMode} defaultYear={year} />
        </div>
      ) : (
      <>
      {/* 通栏玻璃指标带（手机/平板 2×2 星辉瓷卡 + 桌面通栏） */}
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
            className="pointer-events-none absolute inset-x-16 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/50 to-transparent"
          />
        )}
        <div className="grid grid-cols-2 gap-2.5 lg:flex lg:flex-row lg:items-center lg:gap-0">
          {[
            {
              label: '在跟商机管道',
              val: snap.pipelineWan,
              prefix: '¥',
              suffix: '万',
              decimals: 1,
              status: `${snap.projectCount} 项`,
              tone: 'sky' as const,
              pct: mustWinSharePct,
              barGrad: 'from-[#2356D8] to-[#38BDF8]',
              subLeft: `必签 ¥${formatWan(snap.mustWinWan)}万`,
              subRight: `占 ${Math.round(mustWinSharePct)}%`,
            },
            {
              label: '必签覆盖倍数',
              val: snap.mustWinCoverage,
              prefix: '',
              suffix: 'x',
              decimals: 2,
              status: snap.gapWan <= 0 ? '达标' : snap.isCoverageAlert ? '<1.5x' : '健康',
              tone: (snap.gapWan <= 0 || !snap.isCoverageAlert ? 'emerald' : 'rose') as 'emerald' | 'rose',
              pct: snap.gapWan <= 0 ? 100 : Math.min(100, (snap.mustWinCoverage / 2.2) * 100),
              barGrad: snap.isCoverageAlert ? 'from-[#DC2626] to-[#FB7185]' : 'from-[#0F8A5F] to-[#34D399]',
              markerPct: 68,
              markerTitle: '1.5x 必签警戒线',
              subLeft: `缺口 ¥${formatWan(snap.gapWan)}万`,
              subRight: snap.gapWan <= 0 ? '已覆盖' : '警戒 1.5x',
            },
            {
              label: '战略品牌产出',
              val: strategicSignedSum,
              prefix: '¥',
              suffix: '万',
              decimals: 1,
              status: `${strategicBrands.length} 战略线`,
              tone: 'indigo' as const,
              pct: strategicSharePct,
              barGrad: 'from-[#4338CA] to-[#38BDF8]',
              subLeft: `全品牌 ${snap.brandStats.length} 家`,
              subRight: `占 ${Math.round(strategicSharePct)}%`,
            },
            {
              label: 'KA 铁三角达成',
              val: kaAchieveRate,
              prefix: '',
              suffix: '%',
              decimals: 1,
              status: `${ironKaCount}/${snap.kaClients.length}`,
              tone: (kaAchieveRate >= 75 ? 'emerald' : 'amber') as 'emerald' | 'amber',
              pct: kaAchieveRate,
              barGrad: kaAchieveRate >= 75 ? 'from-[#0F8A5F] to-[#34D399]' : 'from-[#D97706] to-[#FBBF24]',
              subLeft: `签 ¥${formatWan(kaSignedSum)}万`,
              subRight: `标 ¥${formatWan(kaTargetSum)}万`,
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
                    <GlowDot tone={card.tone} pulse={card.tone === 'rose'} />
                    {card.status}
                  </span>
                </div>
                <div className="mt-1.5">
                  <AnimatedNumber
                    value={card.val}
                    decimals={card.decimals}
                    prefix={card.prefix}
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

      {/* 主体网格：手机单列全宽 / 平板 2 列 / 桌面左 4 中 5 右 3 */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-12 lg:gap-2.5 xl:gap-3.5">
        {/* 左列：销售全周期漏斗 + 无框销售达成排行 */}
        <div className="flex min-h-0 flex-col gap-3 md:col-span-2 md:grid md:grid-cols-2 md:gap-3 lg:col-span-4 lg:flex lg:flex-col lg:gap-2.5 xl:gap-3.5">
          <ScreenCard
            tokens={tokens}
            delay={0.05}
            title="销售全周期商机漏斗"
            icon={<Filter className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />}
            focusId="sales-funnel"
            onFocus={onFocus}
            className="min-h-0 flex-[1.06]"
            headerRight={snap.funnelStages.length > 0 && (
              <select
                aria-label="查看商机阶段明细"
                className={`h-8 max-w-[100px] rounded-lg border py-0 pl-2 text-[11px] ${darkMode ? 'border-slate-600 bg-slate-900 text-slate-200' : 'border-slate-200 bg-white text-slate-700'}`}
                value=""
                onChange={(e) => {
                  const stage = snap.funnelStages.find((s) => s.stage === e.target.value);
                  if (stage) onDrilldown({ type: 'funnel', stage });
                }}
              >
                <option value="" disabled>阶段明细</option>
                {snap.funnelStages.map((s) => <option key={s.stage} value={s.stage}>{s.label} · {s.count} 项</option>)}
              </select>
            )}
          >
            {activeFunnelStage && (
              <div className="mb-1 flex shrink-0 items-center justify-between gap-2 text-[10.5px] tabular-nums">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`font-semibold ${tokens.mutedTextClass}`}>
                    {hoveredFunnelIdx !== null ? '焦点' : '主力'} · {activeFunnelStage.label}
                  </span>
                  <strong className={toneTextClass('sky', darkMode)}>
                    ¥{formatWan(activeFunnelStage.amountWan)}万
                  </strong>
                  <span className={tokens.mutedTextClass}>({activeFunnelStage.count} 项)</span>
                </div>
                <span className={`shrink-0 ${tokens.mutedTextClass}`}>
                  必签 ¥{formatWan(activeFunnelStage.mustWinWan)}万
                </span>
              </div>
            )}
            <div className="h-[248px] sm:h-[264px] lg:h-auto lg:min-h-0 lg:flex-1">
              <EChart
                option={funnelOption}
                height="100%"
                theme={tokens.chartTheme}
                empty={snap.funnelStages.every((s) => s.count === 0)}
                emptyText="暂无在途商机"
                onEvents={funnelEvents}
              />
            </div>
          </ScreenCard>

          <ScreenCard
            tokens={tokens}
            delay={0.14}
            title="销售目标达成与覆盖排行"
            icon={<Users className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />}
            focusId="sales-owners"
            onFocus={onFocus}
            className="min-h-0 flex-1"
            headerRight={
              <SegmentedPill
                id="sales-owners"
                value={ownerFilter}
                onChange={setOwnerFilter}
                tokens={tokens}
                options={[
                  { value: 'all', label: '全部' },
                  { value: 'top', label: '领先' },
                  { value: 'alert', label: '预警' },
                ]}
              />
            }
          >
            {visibleOwners.length === 0 ? (
              <div className={`flex flex-1 items-center justify-center text-xs ${tokens.mutedTextClass}`}>
                <span>暂无销售达成数据</span>
                {ownerFilter !== 'all' && <button type="button" className="ml-2 rounded p-1 underline" onClick={() => setOwnerFilter('all')}>查看全部</button>}
              </div>
            ) : (
              <div
                className={`max-h-[340px] min-h-0 flex-1 overflow-y-auto pr-1 lg:max-h-none ${tokens.divideYClass}`}
                onMouseLeave={() => setHoveredOwnerId(null)}
              >
                {visibleOwners.slice(0, 7).map((o, idx) => {
                  const isHover = hoveredOwnerId === o.ownerId;
                  return (
                    <button
                      key={o.ownerId}
                      type="button"
                      onFocus={() => setHoveredOwnerId(o.ownerId)}
                      onBlur={() => setHoveredOwnerId(null)}
                      onMouseEnter={() => setHoveredOwnerId(o.ownerId)}
                      onClick={() => onDrilldown({ type: 'owner', item: o })}
                      className="relative flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-lg px-2 py-2 text-left transition active:scale-[0.994] lg:min-h-0 lg:py-[6px] xl:py-2"
                    >
                      {isHover && (
                        <motion.span
                          layoutId="sales-owner-hover"
                          transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                          className={`pointer-events-none absolute inset-0 rounded-lg ${
                            darkMode ? 'bg-white/[0.055]' : 'bg-[#EEF3FF]/80'
                          }`}
                        />
                      )}
                      <div className="relative z-10 flex min-w-0 items-center gap-2.5">
                        <span
                          className={`w-4 font-mono text-[11px] font-bold tabular-nums ${
                            idx < 3 ? toneTextClass('sky', darkMode) : tokens.mutedTextClass
                          }`}
                        >
                          0{idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="shrink-0 whitespace-nowrap text-xs font-semibold">{o.owner}</span>
                            <span className={`hidden truncate text-[10px] xl:inline ${tokens.mutedTextClass}`}>{o.dept}</span>
                          </div>
                          <div className={`truncate text-[10px] xl:hidden ${tokens.mutedTextClass}`}>{o.dept}</div>
                          <div className="mt-1 w-20 sm:w-24">
                            <PrecisionBar
                              pct={o.achieveRate}
                              gradientClass={
                                o.achieveRate >= 80
                                  ? 'from-[#0F8A5F] to-[#34D399]'
                                  : 'from-[#2356D8] to-[#38BDF8]'
                              }
                              sheen={o.achieveRate > 12}
                            />
                          </div>
                        </div>
                      </div>
                      <div className="relative z-10 flex shrink-0 items-center gap-2 text-right tabular-nums">
                        <div>
                          <div className={`text-xs font-bold ${toneTextClass('sky', darkMode)}`}>
                            {o.achieveRate.toFixed(1)}%
                          </div>
                          <div className={`text-[10px] ${tokens.mutedTextClass}`}>
                            ¥{formatWan(o.signedWan)} / {formatWan(o.targetWan)}万
                          </div>
                        </div>
                        {o.isCoverageAlert && (
                          <span
                            title={`必签覆盖 ${o.mustWinCoverage.toFixed(2)}x`}
                            className={`inline-flex items-center gap-1 text-[10.5px] font-bold ${toneTextClass('rose', darkMode)}`}
                          >
                            <GlowDot tone="rose" />
                            {o.mustWinCoverage.toFixed(1)}x
                          </span>
                        )}
                        <ChevronRight
                          className={`h-3.5 w-3.5 shrink-0 transition-all ${
                            isHover ? 'translate-x-0.5 opacity-80' : 'opacity-0'
                          } ${tokens.mutedTextClass}`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </ScreenCard>
        </div>

        {/* 中列 (5/12)：上游厂家品牌战略矩阵（零嵌套盒子 + 官方 VendorLogo） */}
        <ScreenCard
          tokens={tokens}
          delay={0.09}
          title="上游厂家品牌矩阵"
          icon={<Layers className={`h-3.5 w-3.5 ${toneTextClass('sky', darkMode)}`} />}
          focusId="sales-brands"
          onFocus={onFocus}
          className="min-h-0 md:col-span-1 lg:col-span-5"
          headerRight={
            <SegmentedPill
              id="sales-brands"
              value={brandFilter}
              onChange={setBrandFilter}
              tokens={tokens}
              options={[
                { value: 'all', label: `全品牌 (${snap.brandStats.length})` },
                { value: 'strategic', label: `战略线 (${strategicBrands.length})` },
              ]}
            />
          }
        >
          {visibleBrands.length === 0 ? (
            <div className={`flex flex-1 items-center justify-center text-xs ${tokens.mutedTextClass}`}>
              <span>暂无厂家品牌经营记录</span>
              {brandFilter !== 'all' && <button type="button" className="ml-2 rounded p-1 underline" onClick={() => setBrandFilter('all')}>查看全部</button>}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col" onMouseLeave={() => setHoveredBrand(null)}>
              <div className={`mb-1.5 flex shrink-0 items-center justify-between border-b pb-1.5 text-[10px] ${tokens.dividerClass} ${tokens.mutedTextClass}`}>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-2.5 rounded-full bg-gradient-to-r from-[#2356D8] to-[#38BDF8]" />
                    新购
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-2.5 rounded-full bg-emerald-400" />
                    续费
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-2.5 rounded-full bg-sky-400/40" />
                    在途管道
                  </span>
                </div>
              </div>
              <div className={`max-h-[400px] min-h-0 flex-1 overflow-y-auto pr-1 lg:max-h-none ${tokens.divideYClass}`}>
                {visibleBrands.map((b) => {
                  const newPct = maxBrandTotal > 0 ? Math.round((b.newWan / maxBrandTotal) * 100) : 0;
                  const renewPct = maxBrandTotal > 0 ? Math.round((b.renewWan / maxBrandTotal) * 100) : 0;
                  const pipePct = maxBrandTotal > 0 ? Math.round((b.pipelineWan / maxBrandTotal) * 100) : 0;
                  const isHover = hoveredBrand === b.brand;
                  const sharePct =
                    snap.grandTotalWan > 0 && b.signedWan > 0
                      ? Math.round((b.signedWan / snap.grandTotalWan) * 100)
                      : 0;
                  return (
                    <button
                      key={b.brand}
                      type="button"
                      onFocus={() => setHoveredBrand(b.brand)}
                      onBlur={() => setHoveredBrand(null)}
                      onMouseEnter={() => setHoveredBrand(b.brand)}
                      onClick={() =>
                        onDrilldown({
                          type: 'brand',
                          item: b,
                          contracts: snap.recentContracts.filter((c) => c.brand === b.brand),
                        })
                      }
                      className="relative flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition active:scale-[0.994] xl:py-2.5"
                    >
                      {isHover && (
                        <motion.span
                          layoutId="sales-brand-hover"
                          transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                          className={`pointer-events-none absolute inset-0 rounded-lg ${
                            darkMode ? 'bg-white/[0.055]' : 'bg-[#EEF3FF]/80'
                          }`}
                        />
                      )}
                      <span
                        className={`relative z-10 rounded-lg transition ${
                          isHover ? 'ring-1 ring-sky-400/55' : ''
                        }`}
                      >
                        <VendorLogo brand={b.brand} size="sm" variant="tile" />
                      </span>
                      <div className="relative z-10 min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 whitespace-nowrap text-xs font-bold">{b.brand}</span>
                            {b.isStrategic && (
                              <span className={`shrink-0 whitespace-nowrap text-[10px] font-semibold ${toneTextClass('indigo', darkMode)}`}>
                                · 战略线
                              </span>
                            )}
                            <span className={`hidden text-[10px] tabular-nums xl:inline ${tokens.mutedTextClass}`}>
                              {b.clientCount} 客户{sharePct > 0 ? ` · 占${sharePct}%` : ''}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-baseline gap-2 text-xs tabular-nums">
                            <span className={`whitespace-nowrap font-bold ${toneTextClass('sky', darkMode)}`}>
                              ¥{formatWan(b.signedWan)}万
                            </span>
                            {b.targetWan > 0 && (
                              <span
                                className={`whitespace-nowrap text-[10.5px] font-semibold ${toneTextClass(
                                  b.achieveRate >= 80 ? 'emerald' : 'amber',
                                  darkMode
                                )}`}
                              >
                                {b.achieveRate.toFixed(0)}%
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="mt-1.5 flex h-[4px] w-full overflow-hidden rounded-full bg-slate-500/20">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${newPct}%` }}
                            transition={{ duration: 0.65, ease: SCREEN_EASE }}
                            className={`h-full bg-gradient-to-r from-[#2356D8] to-[#38BDF8] ${newPct > 10 ? 'cockpit-sheen-bar' : ''}`}
                          />
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${renewPct}%` }}
                            transition={{ duration: 0.65, delay: 0.06, ease: SCREEN_EASE }}
                            className="h-full bg-emerald-400"
                          />
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${pipePct}%` }}
                            transition={{ duration: 0.65, delay: 0.12, ease: SCREEN_EASE }}
                            className="h-full bg-sky-400/40"
                          />
                        </div>
                        <div className={`mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] tabular-nums ${tokens.mutedTextClass}`}>
                          <span>
                            新购 ¥{formatWan(b.newWan)}万 · 续费 ¥{formatWan(b.renewWan)}万
                          </span>
                          <span>
                            在途 ¥{formatWan(b.pipelineWan)}万
                            {b.targetWan > 0 ? ` · 目标 ¥${formatWan(b.targetWan)}万` : ''}
                          </span>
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
            </div>
          )}
        </ScreenCard>

        {/* 右列 (3/12)：KA 大客户与铁三角（无框发丝列表） */}
        <ScreenCard
          tokens={tokens}
          delay={0.13}
          title="KA 大客户与铁三角"
          accent="indigo"
          icon={<Building2 className={`h-3.5 w-3.5 ${toneTextClass('indigo', darkMode)}`} />}
          focusId="sales-ka"
          onFocus={onFocus}
          className="min-h-0 md:col-span-1 lg:col-span-3"
          headerRight={
            <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold tabular-nums ${toneTextClass('indigo', darkMode)}`}>
              <IronTriangleGlyph className="h-3 w-3" />
              {ironKaCount} / {snap.kaClients.length}
            </span>
          }
        >
          {snap.kaClients.length === 0 ? (
            <div className={`flex flex-1 items-center justify-center text-xs ${tokens.mutedTextClass}`}>
              暂无 KA 重点客户记录
            </div>
          ) : (
            <div
              className={`max-h-[400px] min-h-0 flex-1 overflow-y-auto pr-1 lg:max-h-none ${tokens.divideYClass}`}
              onMouseLeave={() => setHoveredKaId(null)}
            >
              {snap.kaClients.map((ka) => {
                const isHover = hoveredKaId === ka.customerId;
                return (
                  <button
                    key={ka.customerId}
                    type="button"
                    onFocus={() => setHoveredKaId(ka.customerId)}
                    onBlur={() => setHoveredKaId(null)}
                    onMouseEnter={() => setHoveredKaId(ka.customerId)}
                    onClick={() => onDrilldown({ type: 'ka', item: ka })}
                    className="relative flex w-full flex-col gap-1.5 rounded-lg px-2 py-2 text-left transition active:scale-[0.994]"
                  >
                    {isHover && (
                      <motion.span
                        layoutId="sales-ka-hover"
                        transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                        className={`pointer-events-none absolute inset-0 rounded-lg ${
                          darkMode ? 'bg-white/[0.055]' : 'bg-[#EEF3FF]/80'
                        }`}
                      />
                    )}
                    <div className="relative z-10 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {ka.isIronTriangle && (
                            <IronTriangleGlyph className={`h-3 w-3 shrink-0 ${toneTextClass('indigo', darkMode)}`} />
                          )}
                          <span className="truncate text-[11.5px] font-semibold">{ka.customerName}</span>
                        </div>
                        <div className={`mt-0.5 flex items-center gap-1.5 text-[10px] ${tokens.mutedTextClass}`}>
                          <span>{ka.owner}</span>
                          <span>·</span>
                          <span>{ka.industry || ka.tier}</span>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-bold tabular-nums ${toneTextClass(
                          ka.achieveRate >= 80 ? 'emerald' : ka.achieveRate >= 50 ? 'sky' : 'amber',
                          darkMode
                        )}`}
                      >
                        {ka.achieveRate.toFixed(0)}%
                      </span>
                    </div>
                    <div className="relative z-10">
                      <PrecisionBar
                        pct={ka.achieveRate}
                        gradientClass="from-[#4338CA] to-[#38BDF8]"
                        sheen={ka.achieveRate > 12}
                      />
                    </div>
                    <div className={`relative z-10 flex items-center justify-between text-[10px] tabular-nums ${tokens.mutedTextClass}`}>
                      <span>
                        签 ¥{formatWan(ka.signedWan)} / 目标 ¥{formatWan(ka.annualTargetWan)}万
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Target className="h-2.5 w-2.5" />
                        ¥{formatWan(ka.pipelineWan)}万
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </ScreenCard>
      </div>
      </>
      )}
    </div>
  );
};
