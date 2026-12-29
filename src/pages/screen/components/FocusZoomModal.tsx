import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import { Check, Download, Minimize2, X } from 'lucide-react';
import { EChart, areaFade, createRichAxisTooltip, vGradient } from '@/components/common/EChart';
import { VendorLogo } from '@/components/common/VendorLogo';
import { useViewport } from '@/hooks/useViewport';
import type { CommandScreenSnapshot } from '@/services/api/commandScreen.api';
import {
  useScreenDialog,
  SCREEN_EASE,
  ScreenButton,
  SegmentedPill,
  downloadCsvFile,
  formatWan,
  tonePillClass,
  type FocusWidgetId,
  type ScreenTokens,
} from '../screenTheme';

interface FocusZoomModalProps {
  focusId: FocusWidgetId | null;
  snap: CommandScreenSnapshot;
  tokens: ScreenTokens;
  onClose: () => void;
}

const FOCUS_TITLES: Record<FocusWidgetId, string> = {
  'overview-gauge': '目标达成与序时对照 · 全景视图',
  'overview-quarter': '季度双轨与新续产出对比 · 全景视图',
  'overview-trend': '年度签约、回款与目标趋势 · 全景视图',
  'overview-ranking': '大区与品牌业绩排行',
  'overview-risks': '风险预警与处置',
  'overview-stream': '实时经营动态',
  'sales-funnel': '销售全周期商机漏斗明细',
  'sales-owners': '销售目标达成与必签覆盖全员榜',
  'sales-brands': '上游厂家品牌全量战略矩阵',
  'sales-ka': 'KA 大客户与铁三角全量清单',
  'delivery-pmp': 'PMP 七步交付流水线全景',
  'delivery-nps': '客户满意度与续费转化透视',
  'delivery-tickets': '400 / 企微实时工单全量池',
};

export const FocusZoomModal: React.FC<FocusZoomModalProps> = ({
  focusId,
  snap,
  tokens,
  onClose,
}) => {
  const { darkMode } = tokens;
  const { isMobile } = useViewport();
  const [trendMode, setTrendMode] = useState<'cumulative' | 'monthly' | 'rate'>('cumulative');
  const [exported, setExported] = useState(false);
const dialogRef = useScreenDialog<HTMLDivElement>(!!focusId);
React.useEffect(() => {
  setExported(false);
}, [focusId]);
React.useEffect(() => {
  if (!exported) return;
  const timer = window.setTimeout(() => setExported(false), 1800);
  return () => window.clearTimeout(timer);
}, [exported]);

const exportCounts: Record<FocusWidgetId, number> = {
  'overview-trend': snap.monthlySigned.length,
  'overview-gauge': snap.monthlySigned.length,
  'overview-quarter': snap.quarterDirect.length,
  'overview-ranking': snap.regionRanking.length,
  'overview-risks': snap.riskAlerts.length,
  'overview-stream': snap.visibleEvents.length,
  'sales-funnel': snap.funnelStages.length,
  'sales-owners': snap.ownerRanking.length,
  'sales-brands': snap.brandStats.length,
  'sales-ka': snap.kaClients.length,
  'delivery-pmp': snap.delivery.totalCount,
  'delivery-nps': snap.delivery.reviewCount + snap.renewal.totalCount,
  'delivery-tickets': snap.service.items.length,
};

  const cumSeries = useMemo(() => {
    const cum = (arr: number[]) => {
      let acc = 0;
      return arr.map((v) => {
        acc += Number.isFinite(v) ? v : 0;
        return Number(acc.toFixed(1));
      });
    };
    const signed = cum(snap.monthlySigned);
    const collected = cum(snap.monthlyCollected);
    const target = cum(snap.monthlyTarget);
    const rates = signed.map((v) =>
      snap.targetTotalWan > 0 ? Number(((v / snap.targetTotalWan) * 100).toFixed(1)) : 0
    );
    const pacing = target.map((v, i) =>
      snap.targetTotalWan > 0
        ? Number(((v / snap.targetTotalWan) * 100).toFixed(1))
        : Number((((i + 1) / 12) * 100).toFixed(1))
    );
    return { signed, collected, target, rates, pacing };
  }, [snap.monthlyCollected, snap.monthlySigned, snap.monthlyTarget, snap.targetTotalWan]);

  const handleExportCsv = () => {
    if (!focusId) return;
    const prefix = `经营指挥大屏_${snap.year}_${snap.activeRegion}`;
    if (focusId === 'overview-trend' || focusId === 'overview-gauge') {
      downloadCsvFile(
        `${prefix}_月度趋势.csv`,
        ['月份', '月度签约(万)', ...(snap.financeEnabled ? ['月度回款(万)'] : []), '月度目标(万)', '累计签约(万)', '累计达成率(%)'],
        snap.monthlySigned.map((v, i) => [
          `${i + 1}月`,
          v,
          ...(snap.financeEnabled ? [snap.monthlyCollected[i] || 0] : []),
          snap.monthlyTarget[i] || 0,
          cumSeries.signed[i] || 0,
          cumSeries.rates[i] || 0,
        ])
      );
    } else if (focusId === 'overview-quarter') {
      downloadCsvFile(
        `${prefix}_季度结构.csv`,
        ['季度', '直签大客户(万)', ...(snap.channelEnabled ? ['渠道伙伴(万)'] : []), '新购(万)', '续费(万)'],
        ['Q1', 'Q2', 'Q3', 'Q4'].map((q, i) => [
          q,
          snap.quarterDirect[i] || 0,
          ...(snap.channelEnabled ? [snap.quarterChannel[i] || 0] : []),
          snap.quarterNew[i] || 0,
          snap.quarterRenew[i] || 0,
        ])
      );
    } else if (focusId === 'overview-ranking') {
      downloadCsvFile(
        `${prefix}_大区业绩.csv`,
        ['大区', '签约(万)', '达成率(%)', '直签(万)', ...(snap.channelEnabled ? ['渠道(万)'] : []), '在跟项目数'],
        snap.regionRanking.map((r) => [
          r.region, r.amountWan, r.achieveRate, r.directWan, ...(snap.channelEnabled ? [r.channelWan] : []), r.projectCount,
        ])
      );
    } else if (focusId === 'sales-brands') {
      downloadCsvFile(
        `${prefix}_厂家品牌矩阵.csv`,
        ['厂家品牌', '已签(万)', '新购(万)', '续费(万)', '在途管道(万)', '目标(万)', '达成率(%)', '客户数'],
        snap.brandStats.map((b) => [
          b.brand,
          b.signedWan,
          b.newWan,
          b.renewWan,
          b.pipelineWan,
          b.targetWan,
          b.achieveRate,
          b.clientCount,
        ])
      );
    } else if (focusId === 'overview-risks') {
      downloadCsvFile(
        `${prefix}_风险预警清单.csv`,
        ['预警项目', '当前状态', '级别', '责任人', '详情'],
        snap.riskAlerts.map((r) => [r.name, r.status, r.severity, r.owner || '', r.detail || ''])
      );
    } else if (focusId === 'overview-stream') {
      downloadCsvFile(
        `${prefix}_实时动态流.csv`,
        ['时间', '类型', '大区', '内容'],
        snap.visibleEvents.map((e) => [e.time, e.tag, e.region, e.text])
      );
    } else if (focusId === 'sales-funnel') {
      downloadCsvFile(
        `${prefix}_商机漏斗.csv`,
        ['阶段', '商机数', '商机金额(万)', '必签(万)'],
        snap.funnelStages.map((s) => [s.label, s.count, s.amountWan, s.mustWinWan])
      );
    } else if (focusId === 'sales-ka') {
      downloadCsvFile(
        `${prefix}_KA客户.csv`,
        ['客户', '负责人', '目标(万)', '已签(万)', '达成率(%)', '在途(万)'],
        snap.kaClients.map((c) => [c.customerName, c.owner, c.annualTargetWan, c.signedWan, c.achieveRate, c.pipelineWan])
      );
    } else if (focusId === 'sales-owners') {
      downloadCsvFile(
        `${prefix}_销售达成与覆盖.csv`,
        ['销售', '部门', '已签(万)', '目标(万)', '达成率(%)', '必签(万)', '缺口(万)', '覆盖倍数'],
        snap.ownerRanking.map((o) => [
          o.owner,
          o.dept,
          o.signedWan,
          o.targetWan,
          o.achieveRate,
          o.mustWinWan,
          o.gapWan,
          o.mustWinCoverage,
        ])
      );
    } else if (focusId === 'delivery-pmp') {
      downloadCsvFile(
        `${prefix}_交付阶段.csv`,
        ['交付阶段', '项目数'],
        snap.delivery.stages.map((s) => [s.stage, s.count])
      );
    } else if (focusId === 'delivery-nps') {
      downloadCsvFile(
        `${prefix}_满意度与续费.csv`,
        ['评价数', '平均评分', '净推荐值', '已续费', '续费总数', '续费率(%)', '30 天内到期'],
        [[snap.delivery.reviewCount, snap.delivery.reviewCount ? snap.delivery.avgReviewScore : '',
          snap.delivery.reviewCount ? snap.delivery.npsScore : '', snap.renewal.wonCount, snap.renewal.totalCount,
          snap.renewal.totalCount ? snap.renewal.renewalRate : '', snap.renewal.dueSoonCount]]
      );
    } else {
      downloadCsvFile(
        `${prefix}_服务工单池.csv`,
        ['工单标题', '客户', '厂家', '责任人', '状态', '耗时(h)', 'SLA超时'],
        snap.service.items.map((t) => [
          t.title,
          t.customerName,
          t.vendorBrand || '',
          t.assignee || '',
          t.status,
          t.ageHours,
          t.isOverdue ? '是' : '否',
        ])
      );
    }
    setExported(true);
  };

  const trendOption: EChartsOption = useMemo(() => {
    const months = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
    if (trendMode === 'rate') {
      return {
        tooltip: createRichAxisTooltip({ unit: '%', dark: darkMode, pointerType: 'line' }),
        legend: { top: 0, right: isMobile ? 0 : 12, type: isMobile ? 'scroll' : 'plain', textStyle: { color: tokens.inkMuted, fontSize: isMobile ? 11 : 12 } },
        grid: isMobile
          ? { left: 6, right: 12, top: 32, bottom: 10, containLabel: true }
          : { left: 16, right: 20, top: 36, bottom: 16, containLabel: true },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: months,
          axisLabel: { color: tokens.inkSecondary, fontSize: isMobile ? 10.5 : 12, interval: isMobile ? 1 : 0 },
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: Math.max(100, Math.ceil(Math.max(...cumSeries.rates, 100) / 20) * 20),
          axisLabel: { color: tokens.inkMuted, fontSize: 12, formatter: '{value}%' },
          splitLine: { lineStyle: { color: tokens.gridLine, type: 'dashed' } },
        },
        series: [
          {
            name: '累计达成率',
            type: 'line',
            smooth: 0.36,
            data: cumSeries.rates,
            lineStyle: { width: 2.8, color: darkMode ? '#38BDF8' : '#2356D8' },
            itemStyle: { color: darkMode ? '#38BDF8' : '#2356D8' },
            areaStyle: { color: areaFade(darkMode ? '56, 189, 248' : '35, 86, 216', 0.24, 0.01) },
          },
          {
            name: '时间序时斜线',
            type: 'line',
            smooth: 0.2,
            symbol: 'none',
            data: cumSeries.pacing,
            lineStyle: { width: 1.8, type: 'dashed', color: '#F59E0B' },
            itemStyle: { color: '#F59E0B' },
          },
        ],
      };
    }

    const isCum = trendMode === 'cumulative';
    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        dark: darkMode,
        showTotal: false,
        pointerType: isCum ? 'line' : 'shadow',
      }),
      legend: { top: 0, right: isMobile ? 0 : 12, type: isMobile ? 'scroll' : 'plain', textStyle: { color: tokens.inkMuted, fontSize: isMobile ? 11 : 12 } },
      grid: isMobile
        ? { left: 6, right: 12, top: 32, bottom: 10, containLabel: true }
        : { left: 16, right: 20, top: 36, bottom: 16, containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: !isCum,
        data: months,
        axisLabel: { color: tokens.inkSecondary, fontSize: isMobile ? 10.5 : 12, interval: isMobile ? 1 : 0 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: tokens.inkMuted, fontSize: 12, formatter: '{value}万' },
        splitLine: { lineStyle: { color: tokens.gridLine, type: 'dashed' } },
      },
      series: [
        isCum
          ? {
              name: '累计签约',
              type: 'line',
              smooth: 0.36,
              data: cumSeries.signed,
              lineStyle: { width: 2.8, color: darkMode ? '#38BDF8' : '#2356D8' },
              itemStyle: { color: darkMode ? '#38BDF8' : '#2356D8' },
              areaStyle: { color: areaFade(darkMode ? '56, 189, 248' : '35, 86, 216', 0.24, 0.01) },
            }
          : {
              name: '月度签约',
              type: 'bar',
              barMaxWidth: 28,
              data: snap.monthlySigned,
              itemStyle: { borderRadius: [6, 6, 0, 0], color: vGradient('#38BDF8', '#2356D8') },
            },
        ...(snap.financeEnabled
          ? [
              {
                name: isCum ? '累计回款' : '实际回款',
                type: 'line' as const,
                smooth: 0.35,
                data: isCum ? cumSeries.collected : snap.monthlyCollected,
                lineStyle: { width: 2.6, color: tokens.accentEmerald },
                itemStyle: { color: tokens.accentEmerald },
                areaStyle: { color: areaFade(darkMode ? '16, 185, 129' : '15, 138, 95', 0.18, 0.01) },
              },
            ]
          : []),
        {
          name: isCum ? '序时目标线' : '目标基准',
          type: 'line',
          smooth: 0.2,
          symbol: 'none',
          data: isCum ? cumSeries.target : snap.monthlyTarget,
          lineStyle: { width: 1.8, type: 'dashed', color: '#F59E0B' },
          itemStyle: { color: '#F59E0B' },
        },
      ],
    };
  }, [
    cumSeries.collected,
    cumSeries.pacing,
    cumSeries.rates,
    cumSeries.signed,
    cumSeries.target,
    darkMode,
    isMobile,
    snap.financeEnabled,
    snap.monthlyCollected,
    snap.monthlySigned,
    snap.monthlyTarget,
    tokens,
    trendMode,
  ]);

  const quarterOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({ unit: '万', dark: darkMode, showTotal: true }),
      legend: { top: 0, right: 12, textStyle: { color: tokens.inkMuted, fontSize: 12 } },
      grid: { left: 16, right: 20, top: 36, bottom: 16, containLabel: true },
      xAxis: { type: 'category', data: ['Q1', 'Q2', 'Q3', 'Q4'], axisLabel: { color: tokens.inkSecondary, fontSize: 12 } },
      yAxis: {
        type: 'value',
        axisLabel: { color: tokens.inkMuted, fontSize: 12, formatter: '{value}万' },
        splitLine: { lineStyle: { color: tokens.gridLine, type: 'dashed' } },
      },
      series: [
        { name: '直签大客户', type: 'bar', barMaxWidth: 32, data: snap.quarterDirect, itemStyle: { color: '#2356D8', borderRadius: [6, 6, 0, 0] } },
        ...(snap.channelEnabled
          ? [{ name: '渠道伙伴', type: 'bar' as const, barMaxWidth: 32, data: snap.quarterChannel, itemStyle: { color: '#38BDF8', borderRadius: [6, 6, 0, 0] } }]
          : []),
        { name: '服务续费', type: 'bar', barMaxWidth: 32, data: snap.quarterRenew, itemStyle: { color: '#10B981', borderRadius: [6, 6, 0, 0] } },
      ],
    }),
    [darkMode, snap.channelEnabled, snap.quarterChannel, snap.quarterDirect, snap.quarterRenew, tokens]
  );

  const pmpOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({ unit: ' 个', dark: darkMode }),
      grid: { left: 16, right: 20, top: 28, bottom: 16, containLabel: true },
      xAxis: { type: 'category', data: snap.delivery.stages.map((s) => s.stage), axisLabel: { color: tokens.inkSecondary, fontSize: 12 } },
      yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: tokens.gridLine, type: 'dashed' } } },
      series: [
        {
          name: '项目数量',
          type: 'bar',
          barMaxWidth: 42,
          data: snap.delivery.stages.map((s) => s.count),
          itemStyle: { borderRadius: [8, 8, 0, 0], color: vGradient('#38BDF8', '#2356D8') },
          label: { show: true, position: 'top', color: tokens.inkPrimary, fontWeight: 700 },
        },
      ],
    }),
    [darkMode, snap.delivery.stages, tokens]
  );

  return (
    <AnimatePresence>
      {focusId && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4 lg:p-8"
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={FOCUS_TITLES[focusId]}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={{ duration: 0.22, ease: [0.24, 1, 0.4, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[92dvh] w-full max-w-[1160px] flex-col overflow-hidden rounded-t-2xl border pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[88vh] sm:rounded-2xl sm:pb-0 ${
              darkMode
                ? 'border-white/[0.14] bg-[#050D1E]/95 text-slate-100 backdrop-blur-2xl'
                : 'border-[#DCE3EE] bg-white text-slate-900'
            }`}
          >
            <div className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5 sm:py-3.5 ${tokens.dividerClass}`}>
              <div className="flex min-w-0 items-center gap-2">
                <Minimize2 className={`h-4 w-4 shrink-0 ${darkMode ? 'text-sky-400' : 'text-[#2356D8]'}`} />
                <h2 className="truncate text-[13.5px] font-bold sm:text-sm">{FOCUS_TITLES[focusId]}</h2>
                <span className={`hidden shrink-0 rounded-full px-2 py-0.5 text-[10.5px] sm:inline-flex ${tokens.badgeNeutralClass}`}>
                  {snap.activeRegion} · {snap.year}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {(focusId === 'overview-trend' || focusId === 'overview-gauge') && (
                  <SegmentedPill
                    id="focus-trend-mode"
                    value={trendMode}
                    onChange={setTrendMode}
                    tokens={tokens}
                    options={[
                      { value: 'cumulative', label: '累计曲线' },
                      { value: 'monthly', label: '月度分布' },
                      { value: 'rate', label: '达成率' },
                    ]}
                  />
                )}
                <ScreenButton
                  variant={exported ? 'success' : 'glass'}
                  size="sm"
                  darkMode={darkMode}
                  disabled={!exportCounts[focusId] || exported}
                  title={!exportCounts[focusId] ? '暂无可导出的记录' : FOCUS_TITLES[focusId]}
                  onClick={handleExportCsv}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={exported ? 'ok' : 'dl'}
                      initial={{ opacity: 0, scale: 0.6 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.6 }}
                      transition={{ duration: 0.14, ease: SCREEN_EASE }}
                      className="inline-flex"
                    >
                      {exported ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Download className="h-3.5 w-3.5 transition-transform duration-150 group-hover/btn:translate-y-0.5" />
                      )}
                    </motion.span>
                  </AnimatePresence>
                  <span>{exported ? '已导出' : focusId === 'overview-ranking' ? '导出大区' : focusId === 'sales-brands' ? '导出品牌' : '导出'}</span>
                </ScreenButton>
                <ScreenButton
                  variant="glass"
                  size="sm"
                  darkMode={darkMode}
                  ariaLabel="退出聚焦"
                  onClick={onClose}
                >
                  <kbd
                    className={`hidden rounded border px-1 py-px font-mono text-[9.5px] font-semibold leading-none sm:inline ${
                      darkMode
                        ? 'border-white/[0.14] bg-white/[0.06] text-slate-300'
                        : 'border-[#CBD5E1] bg-[#F1F5F9] text-slate-600'
                    }`}
                  >
                    Esc
                  </kbd>
                  <span className="hidden sm:inline">退出聚焦</span>
                  <X className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:rotate-90" />
                </ScreenButton>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              {(focusId === 'overview-trend' || focusId === 'overview-gauge') && (
                <div className="space-y-4">
                  <EChart option={trendOption} height={isMobile ? 250 : 360} theme={tokens.chartTheme} />
                  <div className="grid grid-cols-2 gap-2 break-words min-[420px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-6">
                    {snap.monthlySigned.map((val, idx) => (
                      <div key={idx} className={`rounded-lg border p-2.5 text-xs tabular-nums ${tokens.innerRowClass}`}>
                        <div className={tokens.mutedTextClass}>{idx + 1} 月</div>
                        <div className={`mt-1 font-bold ${darkMode ? 'text-sky-300' : 'text-[#1D46B8]'}`}>
                          签 ¥{formatWan(val)}万
                        </div>
                        {snap.financeEnabled && (
                          <div className={`mt-0.5 text-[11px] ${darkMode ? 'text-emerald-300' : 'text-[#0F8A5F]'}`}>
                            回 ¥{formatWan(snap.monthlyCollected[idx] || 0)}万
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {focusId === 'overview-quarter' && (
                <EChart option={quarterOption} height={isMobile ? 260 : 380} theme={tokens.chartTheme} />
              )}

              {(focusId === 'overview-ranking' || focusId === 'sales-brands') && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="space-y-2">
                    <div className="text-xs font-bold">大区业绩</div>
                    {!snap.regionRanking.length && <p className={`py-8 text-center text-xs ${tokens.mutedTextClass}`}>暂无大区业绩</p>}
                    {snap.regionRanking.map((r) => (
                      <div key={r.region} className={`flex items-center justify-between rounded-xl border p-3 text-xs ${tokens.innerRowClass}`}>
                        <div>
                          <div className="font-bold">{r.region}</div>
                          <div className={`mt-0.5 text-[11px] ${tokens.mutedTextClass}`}>
                            直签 ¥{formatWan(r.directWan)}万{snap.channelEnabled && ` · 渠道 ¥${formatWan(r.channelWan)}万`} · 在跟 {r.projectCount} 项
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className={`text-sm font-bold ${darkMode ? 'text-sky-300' : 'text-[#1D46B8]'}`}>
                            ¥{formatWan(r.amountWan)}万
                          </div>
                          <div className={`text-[11px] ${tokens.mutedTextClass}`}>达成 {r.achieveRate.toFixed(1)}%</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2">
                    <div className="text-xs font-bold">厂家品牌矩阵</div>
                    {!snap.brandStats.length && <p className={`py-8 text-center text-xs ${tokens.mutedTextClass}`}>暂无品牌业绩</p>}
                    {snap.brandStats.map((b) => (
                      <div key={b.brand} className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs ${tokens.innerRowClass}`}>
                        <div className="flex items-center gap-2.5">
                          <VendorLogo brand={b.brand} size="sm" variant="tile" />
                          <div>
                            <div className="font-bold">{b.brand}</div>
                            <div className={`text-[11px] ${tokens.mutedTextClass}`}>
                              新购 ¥{formatWan(b.newWan)}万 · 续费 ¥{formatWan(b.renewWan)}万 · 在途 ¥{formatWan(b.pipelineWan)}万
                            </div>
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className={`font-bold ${darkMode ? 'text-sky-300' : 'text-[#1D46B8]'}`}>
                            ¥{formatWan(b.signedWan)}万
                          </div>
                          <div className={`text-[11px] ${tokens.mutedTextClass}`}>{b.clientCount} 客户</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {focusId === 'overview-risks' && (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {snap.riskAlerts.map((item) => (
                    <div key={item.id} className={`rounded-xl border p-3.5 ${tokens.innerRowClass}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">{item.name}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${tonePillClass(item.tone, darkMode)}`}>
                          {item.status}
                        </span>
                      </div>
                      <p className={`mt-1.5 text-xs ${tokens.mutedTextClass}`}>
                        {item.owner ? `责任人：${item.owner} · ` : ''}
                        {item.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {focusId === 'overview-stream' && (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {snap.visibleEvents.map((ev) => (
                    <div key={ev.id} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={`rounded px-1.5 py-0.5 font-semibold ${tonePillClass(ev.tone, darkMode)}`}>
                          {ev.tag} · {ev.region}
                        </span>
                        <span className={`font-mono ${tokens.mutedTextClass}`}>{ev.time}</span>
                      </div>
                      <p className={`mt-1.5 text-xs ${tokens.subTextClass}`}>{ev.text}</p>
                    </div>
                  ))}
                </div>
              )}

              {!exportCounts[focusId] && focusId !== 'overview-ranking' && focusId !== 'sales-brands' && focusId !== 'delivery-pmp' && (
                <p role="status" className={`py-10 text-center text-sm ${tokens.mutedTextClass}`}>当前筛选下暂无记录</p>
              )}

              {focusId === 'sales-ka' && (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {snap.kaClients.map((client) => (
                    <div key={client.customerId} className={`rounded-xl border p-3 text-xs tabular-nums ${tokens.innerRowClass}`}>
                      <div className="flex items-start justify-between gap-3">
                        <strong className="min-w-0 break-all">{client.customerName}</strong>
                        <span className="shrink-0 font-semibold">{client.achieveRate.toFixed(1)}%</span>
                      </div>
                      <p className={`mt-1 ${tokens.mutedTextClass}`}>
                        {client.owner} · {client.industry || client.tier}{client.isIronTriangle ? ' · 铁三角' : ''}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
                        <span>已签 ¥{formatWan(client.signedWan)}万</span>
                        <span>目标 ¥{formatWan(client.annualTargetWan)}万</span>
                        <span>在途 ¥{formatWan(client.pipelineWan)}万</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(focusId === 'sales-funnel' || focusId === 'sales-owners') && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                    {snap.funnelStages.map((s) => (
                      <div key={s.stage} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                        <div className={`text-[11px] ${tokens.mutedTextClass}`}>{s.label}</div>
                        <div className={`mt-1 text-base font-bold tabular-nums ${darkMode ? 'text-sky-300' : 'text-[#1D46B8]'}`}>
                          ¥{formatWan(s.amountWan)}万
                        </div>
                        <div className={`mt-0.5 text-[11px] ${tokens.mutedTextClass}`}>
                          {s.count} 项 · 必签 ¥{formatWan(s.mustWinWan)}万
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {snap.ownerRanking.map((o) => (
                      <div key={o.ownerId} className={`flex items-center justify-between rounded-xl border p-3 text-xs ${tokens.innerRowClass}`}>
                        <div>
                          <div className="font-bold">
                            {o.owner} <span className={`font-normal ${tokens.mutedTextClass}`}>({o.dept})</span>
                          </div>
                          <div className={`mt-0.5 text-[11px] ${tokens.mutedTextClass}`}>
                            已签 ¥{formatWan(o.signedWan)}万 / 目标 ¥{formatWan(o.targetWan)}万 · 必签覆盖 {o.mustWinCoverage.toFixed(2)}x
                          </div>
                        </div>
                        <span className={`rounded-full px-2 py-0.5 font-bold tabular-nums ${tonePillClass(o.isCoverageAlert ? 'rose' : 'emerald', darkMode)}`}>
                          {o.achieveRate.toFixed(1)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {focusId === 'delivery-nps' && exportCounts[focusId] > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {[
                    ['客户评价', `${snap.delivery.reviewCount} 份`],
                    ['平均评分', snap.delivery.reviewCount ? snap.delivery.avgReviewScore.toFixed(1) : '—'],
                    ['净推荐值', snap.delivery.reviewCount ? snap.delivery.npsScore : '—'],
                    ['已续费', `${snap.renewal.wonCount} / ${snap.renewal.totalCount}`],
                    ['续费率', snap.renewal.totalCount ? `${snap.renewal.renewalRate}%` : '—'],
                    ['30 天内到期', `${snap.renewal.dueSoonCount} 项`],
                  ].map(([name, value]) => (
                    <div key={name} className={`rounded-xl border p-4 ${tokens.innerRowClass}`}>
                      <div className={`text-xs ${tokens.mutedTextClass}`}>{name}</div>
                      <div className="mt-2 text-lg font-bold tabular-nums">{value}</div>
                    </div>
                  ))}
                </div>
              )}

              {focusId === 'delivery-pmp' && (
                <EChart option={pmpOption} height={isMobile ? 240 : 280} theme={tokens.chartTheme} empty={!snap.delivery.totalCount} emptyText="暂无交付项目" />
              )}
              {focusId === 'delivery-tickets' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {snap.service.items.map((tk) => (
                      <div key={tk.id} className={`flex items-center justify-between rounded-xl border p-3 text-xs ${tokens.innerRowClass}`}>
                        <div className="min-w-0 pr-2">
                          <div className="truncate font-semibold">{tk.title}</div>
                          <div className={`mt-0.5 text-[11px] ${tokens.mutedTextClass}`}>
                            {tk.customerName} · {tk.assignee || '待指派'} · {tk.ageHours}h
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${tonePillClass(tk.isOverdue ? 'rose' : 'sky', darkMode)}`}>
                          {tk.isOverdue ? 'SLA 超时' : tk.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
