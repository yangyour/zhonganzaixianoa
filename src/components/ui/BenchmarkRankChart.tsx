import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { AvatarChip } from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';

export interface BenchmarkRankItem {
  id: string;
  name: string;
  subtitle?: string;
  value: number;
  actualWan?: number;
  targetWan?: number;
  metaTag?: string;
}

interface BenchmarkRankChartProps {
  items: BenchmarkRankItem[];
  variant: 'attainment' | 'amount';
  showAvatar?: boolean;
  compact?: boolean;
  targetThreshold?: number;
  unit?: string;
  thresholdLabel?: string;
  qualifiedLabel?: string;
  decimals?: number;
  warnOnExceed?: boolean;
  animateKey?: string;
  onItemClick?: (item: BenchmarkRankItem) => void;
  className?: string;
}

interface RankTipState {
  item: BenchmarkRankItem;
  rank: number;
  mean: number;
  total: number;
  rect: DOMRect;
}

function formatWan(val: number): string {
  const rounded = Math.abs(val) >= 100 ? Math.round(val) : Number(val.toFixed(1));
  return `¥${rounded.toLocaleString('zh-CN')}万`;
}

const FloatingRankTooltip: React.FC<{
  tip: RankTipState;
  variant: 'attainment' | 'amount';
  targetThreshold: number;
  unit: string;
  thresholdLabel: string;
  decimals: number;
  warnOnExceed: boolean;
}> = ({ tip, variant, targetThreshold, unit, thresholdLabel, decimals, warnOnExceed }) => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const width = Math.min(246, vw - 24);
  const left = Math.max(12, Math.min(vw - width - 12, tip.rect.left + tip.rect.width * 0.55 - width / 2));
  const placeBelow = tip.rect.top < 176;
  const top = placeBelow ? tip.rect.bottom + 8 : tip.rect.top - 8;

  const diffMean = tip.item.value - tip.mean;
  const diffTarget = tip.item.value - targetThreshold;
  const sharePct = tip.total > 0 ? (tip.item.value / tip.total) * 100 : 0;
  const fmtUnit = (v: number) => `${v.toFixed(decimals)}${unit}`;

  return createPortal(
    <motion.div
      initial={{ opacity: 0, y: placeBelow ? -4 : 4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: placeBelow ? -3 : 3, scale: 0.98 }}
      transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
      style={{
        position: 'fixed',
        left,
        top,
        width,
        transform: placeBelow ? 'none' : 'translateY(-100%)',
        zIndex: 90,
      }}
      className="pointer-events-none rounded-xl border border-[#DCE3EE] bg-white/95 p-3 shadow-[0_14px_34px_rgba(15,23,42,0.12)] backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-mono text-[11px] font-bold text-[#2356D8]">
            #{String(tip.rank).padStart(2, '0')}
          </span>
          <span className="truncate text-xs font-semibold text-slate-900">{tip.item.name}</span>
        </div>
        <span className="shrink-0 text-xs font-bold tabular-nums text-slate-900">
          {variant === 'attainment' ? fmtUnit(tip.item.value) : formatWan(tip.item.value)}
        </span>
      </div>

      <div className="mt-2 space-y-1.5 text-[11px] tabular-nums">
        {tip.item.actualWan !== undefined && tip.item.targetWan !== undefined && (
          <>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">实际完成</span>
              <span className="font-semibold text-slate-900">{formatWan(tip.item.actualWan)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">考核目标</span>
              <span className="font-medium text-slate-600">{formatWan(tip.item.targetWan)}</span>
            </div>
          </>
        )}

        {variant === 'attainment' ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">
                对比 {targetThreshold}
                {unit} {thresholdLabel}
              </span>
              <span
                className={`font-semibold ${
                  diffTarget >= 0
                    ? warnOnExceed
                      ? 'text-[#B45309]'
                      : 'text-[#0F8A5F]'
                    : 'text-slate-600'
                }`}
              >
                {diffTarget >= 0 ? '+' : ''}
                {fmtUnit(diffTarget)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-1.5">
              <span className="text-slate-500">对比均值 ({fmtUnit(tip.mean)})</span>
              <span className={`font-semibold ${diffMean >= 0 ? 'text-[#2356D8]' : 'text-slate-500'}`}>
                {diffMean >= 0 ? '+' : ''}
                {fmtUnit(diffMean)}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">占本榜总产出</span>
              <span className="font-semibold text-[#2356D8]">{sharePct.toFixed(1)}%</span>
            </div>
            <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-1.5">
              <span className="text-slate-500">对比均值 ({formatWan(tip.mean)})</span>
              <span className={`font-semibold ${diffMean >= 0 ? 'text-[#0F8A5F]' : 'text-slate-500'}`}>
                {diffMean >= 0 ? '+' : ''}
                {formatWan(diffMean)}
              </span>
            </div>
          </>
        )}
      </div>
    </motion.div>,
    document.body
  );
};

/**
 * 2026 Stripe / Vercel / Linear 极简全幅数据条排行榜组件：
 * - 告别杂乱网格线、双基准叠线与彩色标签堆砌，以整行柔和渐变数据面作为视觉主角
 * - 克制的钴蓝铂金单主色体系 + 底部精密进度细轨 + 单一轻盈基准虚线 + 悬浮聚焦透视
 */
export const BenchmarkRankChart: React.FC<BenchmarkRankChartProps> = ({
  items,
  variant,
  showAvatar = false,
  compact = false,
  targetThreshold = 100,
  unit = '%',
  thresholdLabel = '达标线',
  qualifiedLabel = '达标',
  decimals = 1,
  warnOnExceed = false,
  animateKey,
  onItemClick,
  className = '',
}) => {
  const { isMobile, isTouch } = useViewport();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [tip, setTip] = useState<RankTipState | null>(null);

  useEffect(() => {
    const clear = () => setTip(null);
    window.addEventListener('scroll', clear, true);
    return () => window.removeEventListener('scroll', clear, true);
  }, []);

  const { mean, total, scaleMax, hitCount } = useMemo(() => {
    const sum = items.reduce((s, it) => s + Math.max(0, it.value), 0);
    const avg = items.length > 0 ? sum / items.length : 0;
    const maxV = Math.max(
      ...items.map((it) => it.value),
      avg,
      variant === 'attainment' ? targetThreshold : 0,
      1
    );
    const niceMax = maxV * 1.06;
    const hits = items.filter((it) => it.value >= targetThreshold).length;
    return {
      mean: avg,
      total: sum,
      scaleMax: niceMax,
      hitCount: hits,
    };
  }, [items, targetThreshold, variant]);

  if (items.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-slate-400">
        暂无排名数据
      </div>
    );
  }

  // 单一克制基准线：attainment 模式显示目标/预警线，amount 模式显示均值线
  const refValue = variant === 'attainment' ? targetThreshold : mean;
  const refPct = Math.min(86, Math.max(16, (refValue / scaleMax) * 100));
  const refLabel =
    variant === 'attainment' ? `${targetThreshold}${unit} ${thresholdLabel}` : `均值 ${formatWan(mean)}`;

  const dense = compact || items.length > 6;

  return (
    <div
      className={`select-none ${className}`}
      onMouseLeave={() => {
        setHoveredId(null);
        setTip(null);
      }}
    >
      {/* 极简编辑式摘要顶栏（零彩色药丸堆砌） */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] sm:text-[11.5px]">
        <div className="flex items-center gap-2.5 sm:gap-3 tabular-nums text-slate-400">
          {variant === 'attainment' ? (
            <>
              <span>
                均值{' '}
                <strong className="ml-0.5 font-semibold text-slate-800">
                  {mean.toFixed(decimals)}
                  {unit}
                </strong>
              </span>
              <span className="h-3 w-px bg-[#E2E8F0]" aria-hidden="true" />
              <span>
                {qualifiedLabel}{' '}
                <strong
                  className={`ml-0.5 font-semibold ${
                    warnOnExceed && hitCount > 0 ? 'text-[#B45309]' : 'text-[#0F8A5F]'
                  }`}
                >
                  {hitCount} / {items.length}
                </strong>
              </span>
            </>
          ) : (
            <>
              <span>
                合计 <strong className="ml-0.5 font-semibold text-slate-800">{formatWan(total)}</strong>
              </span>
              <span className="h-3 w-px bg-[#E2E8F0]" aria-hidden="true" />
              <span>
                共 <strong className="ml-0.5 font-semibold text-slate-700">{items.length}</strong> 项
              </span>
            </>
          )}
        </div>

        <span className="inline-flex items-center gap-1.5 text-[11px] tabular-nums text-slate-400">
          <span className="h-3 border-l border-dashed border-[#2356D8]/50" aria-hidden="true" />
          <span>{refLabel}</span>
        </span>
      </div>

      {/* 全幅柔和渐变数据行容器 + 单一轻盈基准虚线 */}
      <div className="relative">
        {/* 贯穿全幅数据区的单一轻盈基准虚线（置于数据面之上 z-[3]、前景文字 z-10 之下） */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 top-0 z-[3] border-l border-dashed border-[#2356D8]/28"
          style={{ left: `${refPct}%` }}
        />

        <div className={dense ? 'space-y-1.5' : 'space-y-2'}>
          {items.map((item, idx) => {
            const rank = idx + 1;
            const fillPct =
              item.value > 0 ? Math.min(100, Math.max(3, (item.value / scaleMax) * 100)) : 0;
            const isHovered = hoveredId === item.id;
            const isDimmed = hoveredId !== null && !isHovered;
            const sharePct = total > 0 ? (item.value / total) * 100 : 0;

            const isQualified =
              variant === 'attainment' ? item.value >= targetThreshold : idx < 3;
            const isLeader = rank === 1 && item.value > 0;

            // 高度克制的商务钴蓝 + 冷铂双阶色系
            const fillBg = isLeader
              ? 'linear-gradient(90deg, rgba(35,86,216,0.14) 0%, rgba(76,124,243,0.06) 72%, rgba(76,124,243,0.025) 100%)'
              : isQualified
              ? 'linear-gradient(90deg, rgba(35,86,216,0.10) 0%, rgba(76,124,243,0.04) 76%, rgba(76,124,243,0.015) 100%)'
              : 'linear-gradient(90deg, rgba(100,116,139,0.10) 0%, rgba(148,163,184,0.035) 100%)';

            const accentColor = isLeader
              ? '#2356D8'
              : isQualified
              ? '#4C7CF3'
              : item.value > 0
              ? '#94A3B8'
              : 'transparent';

            const bottomRail = isLeader
              ? 'linear-gradient(90deg, #2356D8 0%, #5B87F6 100%)'
              : isQualified
              ? 'linear-gradient(90deg, #3B70F2 0%, #7EA4FA 100%)'
              : 'linear-gradient(90deg, #94A3B8 0%, #CBD5E1 100%)';

            return (
              <div
                key={`${animateKey || ''}-${item.id}`}
                onClick={() => onItemClick?.(item)}
                onMouseEnter={(e) => {
                  if (isTouch) return;
                  setHoveredId(item.id);
                  setTip({
                    item,
                    rank,
                    mean,
                    total,
                    rect: e.currentTarget.getBoundingClientRect(),
                  });
                }}
                onMouseLeave={() => {
                  setHoveredId(null);
                  setTip(null);
                }}
                className={`group relative overflow-hidden rounded-[10px] border transition-all duration-150 ${
                  dense ? 'min-h-[40px] h-[40px]' : 'min-h-[44px] h-[46px]'
                } ${onItemClick ? 'cursor-pointer' : 'cursor-default'} ${
                  isHovered
                    ? 'border-[#C7D8FE] bg-white shadow-[0_4px_14px_rgba(35,86,216,0.08)]'
                    : 'border-[#EDF2F7] bg-[#F8FAFC]/85 hover:border-[#DCE3EE]'
                } ${isDimmed ? 'opacity-45' : 'opacity-100'}`}
              >
                {/* 全幅比例柔和渐变数据面 */}
                {fillPct > 0 && (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${fillPct}%` }}
                    transition={{
                      duration: 0.56,
                      delay: idx * 0.045,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="pointer-events-none absolute inset-y-0 left-0 z-[1]"
                    style={{ background: fillBg }}
                  >
                    {/* 底部精密 2px 进度光轨 */}
                    <span
                      className="absolute bottom-0 left-0 right-0 h-[2px] opacity-85"
                      style={{ background: bottomRail }}
                    />
                  </motion.div>
                )}

                {/* 左侧 3px 秩序色条 */}
                {item.value > 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2 left-0 top-2 z-[2] w-[3px] rounded-r-full transition-transform duration-150 group-hover:scale-y-110"
                    style={{ backgroundColor: accentColor }}
                  />
                )}

                {/* 前景信息层（z-10，永远锐利清晰） */}
                <div className="relative z-10 flex h-full items-center justify-between gap-2 px-2.5 sm:gap-3 sm:px-3.5">
                  {/* 左侧：极简等宽序号 + 头像 + 名称 */}
                  <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
                    <span
                      className={`w-4 sm:w-5 shrink-0 text-center font-mono text-[10.5px] sm:text-[11px] tabular-nums ${
                        rank === 1
                          ? 'font-bold text-[#2356D8]'
                          : rank <= 3
                          ? 'font-semibold text-slate-600'
                          : 'font-medium text-slate-400'
                      }`}
                    >
                      {String(rank).padStart(2, '0')}
                    </span>

                    {showAvatar && <AvatarChip name={item.name} size="sm" />}

                    <div className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span
                        title={item.name}
                        className={`truncate font-semibold transition-colors ${
                          dense || isMobile ? 'text-xs' : 'text-[13px]'
                        } ${
                          isHovered
                            ? 'text-[#1D46B8]'
                            : item.value === 0
                            ? 'text-slate-500'
                            : 'text-slate-900'
                        }`}
                      >
                        {item.name}
                      </span>
                      {item.subtitle && !compact && (
                        <span className="hidden truncate text-[11px] tabular-nums text-slate-400 sm:inline">
                          {item.subtitle}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 右侧：雕塑感主数值 + 克制达标微标 / 占比 */}
                  <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 tabular-nums">
                    {variant === 'attainment' ? (
                      <>
                        <span
                          className={`whitespace-nowrap font-bold tracking-tight ${
                            dense ? 'text-[12.5px] sm:text-[13px]' : 'text-[13.5px] sm:text-[14.5px]'
                          } ${
                            warnOnExceed && item.value >= targetThreshold
                              ? 'text-[#B45309]'
                              : isLeader
                              ? 'text-[#1D46B8]'
                              : isQualified
                              ? 'text-[#2356D8]'
                              : item.value > 0
                              ? 'text-slate-800'
                              : 'text-slate-400'
                          }`}
                        >
                          {item.value.toFixed(decimals)}
                          {unit}
                        </span>
                        <span className="flex w-4 shrink-0 items-center justify-center">
                          {item.value >= targetThreshold ? (
                            warnOnExceed ? (
                              <AlertTriangle
                                className="h-3.5 w-3.5 text-[#D97706]"
                                aria-label="超出预警线"
                              />
                            ) : (
                              <CheckCircle2
                                className="h-3.5 w-3.5 text-[#0F8A5F]"
                                aria-label="已达标"
                              />
                            )
                          ) : null}
                        </span>
                      </>
                    ) : (
                      <>
                        <span
                          className={`whitespace-nowrap font-bold tracking-tight ${
                            dense ? 'text-[12px] sm:text-[12.5px]' : 'text-[13px] sm:text-[14px]'
                          } ${isLeader ? 'text-[#1D46B8]' : 'text-slate-900'}`}
                        >
                          {formatWan(item.value)}
                        </span>
                        <span className="min-w-[30px] sm:w-9 text-right text-[10.5px] sm:text-[11px] font-medium text-slate-400">
                          {sharePct.toFixed(0)}%
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <AnimatePresence>
        {tip && (
          <FloatingRankTooltip
            tip={tip}
            variant={variant}
            targetThreshold={targetThreshold}
            unit={unit}
            thresholdLabel={thresholdLabel}
            decimals={decimals}
            warnOnExceed={warnOnExceed}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
