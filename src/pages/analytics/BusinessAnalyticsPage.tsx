import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  Layers,
  Minus,
  PieChart,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  DonutBreakdown,
  EChart,
  OA_CHART_COLORS,
  computeNicePercentAxis,
  createRichAxisTooltip,
  glowLineStyle,
  hGradient,
  vGradient,
} from '@/components/common/EChart';
import { KpiCard } from '@/components/common/KpiCard';
import { StaffBusinessReportsPanel } from '@/components/analytics/StaffBusinessReportsPanel';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoExportDocIcon, DuoSlidersIcon } from '@/components/common/ArtisanIcons';
import { VendorLogo } from '@/components/common/VendorLogo';
import { BulletBar } from '@/components/ui/DataVizKit';
import {
  AvatarChip,
  EmptyState,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  computeBusinessAnalyticsMatrix,
  getBusinessAnalyticsMatrix,
  getQuarterRatios,
  safePercent,
  safeRound,
  sumWan,
  saveQuarterRatios,
  validateQuarterRatios,
  type AnalyticsBrandSummary,
  type AnalyticsPivotCell,
  type AnalyticsPivotNode,
  type BusinessAnalyticsMatrixData,
  type QuarterRatioConfig,
} from '@/services/api/analyticsKpi.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { useViewport } from '@/hooks/useViewport';
import { exportSafeCsv } from '@/utils/exportCsv';

export type AnalysisMode =
  | 'salesTarget'
  | 'originalTarget'
  | 'strategicTarget'
  | 'customerOp'
  | 'productOp';

interface BusinessAnalyticsPageProps {
  mode: AnalysisMode;
}

type PivotViewMode = 'overview' | 'bullet' | 'gap';

const BRAND_DONUT_COLORS: Record<string, string> = {
  华为: '#2356D8',
  深信服: '#0F8A5F',
  IPG: '#4338CA',
  文亭: '#0E7490',
};

function getRateColorClass(pct: number, hasTarget: boolean): string {
  if (!hasTarget) return 'text-slate-400';
  if (pct >= 100) return 'text-[#0F8A5F]';
  if (pct >= 80) return 'text-[#1D46B8]';
  if (pct >= 60) return 'text-[#B45309]';
  return 'text-[#DC2626]';
}

function getRateBarHex(pct: number, hasTarget: boolean): string {
  if (!hasTarget) return '#CBD5E1';
  if (pct >= 100) return '#0F8A5F';
  if (pct >= 80) return '#2356D8';
  if (pct >= 60) return '#D97706';
  return '#DC2626';
}

function getCellTintClass(pct: number, hasTarget: boolean): string {
  if (!hasTarget) return '';
  if (pct >= 100) return 'bg-emerald-50/45';
  if (pct >= 80) return 'bg-[#EEF3FF]/45';
  if (pct >= 60) return 'bg-amber-50/45';
  return 'bg-rose-50/40';
}

function formatSignedCurrency(val: number, suffix = ''): string {
  const sign = val >= 0 ? '+' : '-';
  return `${sign}¥${Math.abs(val).toLocaleString('zh-CN', { maximumFractionDigits: 6 })}${suffix}`;
}

interface FinancialPivotGridProps {
  title: string;
  nodes: AnalyticsPivotNode[];
  brands: AnalyticsBrandSummary[];
  brandFilterLabel?: string;
  expandedNodes: Record<string, boolean>;
  onToggleNode: (id: string) => void;
  onToggleExpandAll: (expand: boolean) => void;
  layoutIdPrefix: string;
}

const FinancialPivotGrid: React.FC<FinancialPivotGridProps> = ({
  title,
  nodes,
  brands,
  brandFilterLabel,
  expandedNodes,
  onToggleNode,
  onToggleExpandAll,
  layoutIdPrefix,
}) => {
  const { isMobile, isTablet } = useViewport();
  const [viewMode, setViewMode] = useState<PivotViewMode>('overview');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollHints, setScrollHints] = useState({ left: false, right: false });

  const syncScrollHints = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollHints({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    syncScrollHints();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => syncScrollHints());
    ro.observe(el);
    return () => ro.disconnect();
  }, [brands.length, nodes.length, syncScrollHints]);

  const allExpandableIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (list: AnalyticsPivotNode[]) => {
      list.forEach((n) => {
        if (n.children && n.children.length > 0) {
          ids.push(n.id);
          walk(n.children);
        }
      });
    };
    walk(nodes);
    return ids;
  }, [nodes]);

  const isAllExpanded = useMemo(
    () => allExpandableIds.length > 0 && allExpandableIds.every((id) => Boolean(expandedNodes[id])),
    [allExpandableIds, expandedNodes]
  );

  const companyTotals = useMemo(() => {
    const perBrand: Record<string, AnalyticsPivotCell> = {};
    for (const b of brands) perBrand[b.key] = { t: b.target, a: b.actual };
    return {
      total: { t: sumWan(brands, b => b.target), a: sumWan(brands, b => b.actual) },
      perBrand,
    };
  }, [brands]);

  const gridTemplate = isMobile
    ? 'minmax(146px, 154px) minmax(100px, 1fr)' +
      (brands.length ? ` repeat(${brands.length}, minmax(94px, 1fr))` : '')
    : isTablet
    ? 'minmax(142px, 1.15fr) minmax(96px, 0.9fr)' +
      (brands.length ? ` repeat(${brands.length}, minmax(90px, 0.85fr))` : '')
    : 'minmax(220px, 1.45fr) minmax(136px, 1fr)' +
      (brands.length ? ` repeat(${brands.length}, minmax(128px, 1fr))` : '');

  const renderMetricCell = (
    cell: AnalyticsPivotCell,
    opts: { isTotalCol?: boolean; emphasize?: boolean; isFooter?: boolean }
  ) => {
    const hasTarget = cell.t > 0;
    const isEmpty = cell.t <= 0 && cell.a <= 0;
    const pct = safePercent(cell.a, cell.t, 1);
    const gap = safeRound(cell.a - cell.t, 6);
    const tint = opts.isTotalCol
      ? opts.isFooter
        ? 'bg-[#EAF0FF]'
        : 'bg-[#F7FAFF]'
      : viewMode === 'overview' && !opts.isFooter
      ? getCellTintClass(pct, hasTarget)
      : '';

    return (
      <div
        className={`flex flex-col items-end justify-center border-r border-[#EDF2F7] px-2.5 py-2 sm:px-3.5 sm:py-2.5 text-right tabular-nums last:border-r-0 ${
          opts.isTotalCol ? 'border-r-[#DCE3EE]' : ''
        } ${tint}`}
      >
        {isEmpty ? (
          <span className="text-xs text-slate-300">—</span>
        ) : viewMode === 'overview' ? (
          <>
            <div className="flex w-full items-baseline justify-end gap-1 sm:gap-1.5 text-right tabular-nums">
              <span
                className={`text-[12px] sm:text-[13px] font-bold leading-tight ${
                  opts.emphasize ? 'text-[#1D46B8]' : 'text-slate-900'
                }`}
              >
                {cell.a.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}
              </span>
              <span
                className={`text-[10px] sm:text-[10.5px] font-semibold leading-none ${getRateColorClass(
                  pct,
                  hasTarget
                )}`}
              >
                {hasTarget ? `${pct.toFixed(1)}%` : '—'}
              </span>
            </div>
            <div className="mt-0.5 text-[9.5px] sm:text-[10px] leading-none text-slate-400">
              目标 {cell.t.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}
            </div>
          </>
        ) : viewMode === 'bullet' ? (
          <div className="w-full space-y-1.5 text-right tabular-nums">
            <div className="flex items-baseline justify-end gap-1 text-[11px] sm:text-[11.5px]">
              <span className={`font-bold ${opts.emphasize ? 'text-[#1D46B8]' : 'text-slate-900'}`}>
                {cell.a.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}
              </span>
              <span className="text-[10px] sm:text-[10.5px] text-slate-400">
                / {cell.t.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}
              </span>
            </div>
            <BulletBar value={pct} target={100} color={getRateBarHex(pct, hasTarget)} height={5} />
          </div>
        ) : (
          <div className="flex w-full flex-col items-end text-right tabular-nums">
            <span
              className={`text-[12px] sm:text-[12.5px] font-bold leading-tight ${
                gap >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
              }`}
            >
              {gap >= 0 ? '+' : ''}
              {gap.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}
            </span>
            <span className="mt-0.5 text-[9.5px] sm:text-[10px] leading-none text-slate-400">
              实 {cell.a.toLocaleString('zh-CN', { maximumFractionDigits: 6 })} / 标 {cell.t.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderNodeTree = (node: AnalyticsPivotNode): React.ReactNode => {
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isOpen = Boolean(expandedNodes[node.id]);
    const rowTotal: AnalyticsPivotCell = {
      t: sumWan(brands, b => node[b.key]?.t || 0),
      a: sumWan(brands, b => node[b.key]?.a || 0),
    };

    const rowBg =
      node.level === 'dept'
        ? 'bg-white hover:bg-[#F8FAFF]'
        : node.level === 'team'
        ? 'bg-[#FAFBFD] hover:bg-[#F3F7FF]'
        : 'bg-white hover:bg-[#F8FAFF]';

    const stickyBg =
      node.level === 'team'
        ? 'bg-[#FAFBFD] group-hover/row:bg-[#F3F7FF]'
        : 'bg-white group-hover/row:bg-[#F8FAFF]';

    return (
      <div
        key={node.id}
        className={node.level === 'dept' ? 'border-b border-[#E2E8F0] last:border-b-0' : ''}
      >
        <div
          onClick={() => hasChildren && onToggleNode(node.id)}
          className={`group/row grid min-h-[44px] border-b border-[#EDF2F7] transition-colors md:min-h-0 ${
            hasChildren ? 'cursor-pointer' : ''
          } ${rowBg}`}
          style={{ gridTemplateColumns: gridTemplate }}
        >
          <div
            className={`sticky left-0 z-10 flex items-center gap-1.5 sm:gap-2 border-r border-[#E2E8F0] py-2.5 pr-2 sm:pr-3 transition-colors ${
              scrollHints.left ? 'shadow-[4px_0_10px_-4px_rgba(15,23,42,0.12)]' : ''
            } ${stickyBg} ${
              node.level === 'dept'
                ? 'pl-3 md:pl-4'
                : node.level === 'team'
                ? 'pl-5 md:pl-8'
                : 'pl-7 md:pl-12'
            }`}
          >
            {node.level === 'team' && (
              <span aria-hidden="true" className="h-5 w-0.5 shrink-0 rounded-full bg-[#CBD5E1]" />
            )}
            {node.level === 'rep' && (
              <span aria-hidden="true" className="h-4 w-0.5 shrink-0 rounded-full bg-[#E2E8F0]" />
            )}
            {hasChildren ? (
              <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? '收起' : '展开'}${node.name}`} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition group-hover/row:bg-slate-100 focus-visible:ring-2 focus-visible:ring-brand-500 md:h-6 md:w-6">
                <ChevronRight
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                    isOpen
                      ? 'rotate-90 text-[#2356D8]'
                      : 'text-slate-400 group-hover/row:text-slate-700'
                  }`}
                />
              </button>
            ) : (
              <AvatarChip name={node.name} size="sm" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 lg:flex-nowrap">
                <span
                  title={node.name}
                  className={`line-clamp-2 leading-tight lg:truncate ${
                    node.level === 'dept'
                      ? 'text-[12px] font-bold text-slate-900 lg:text-[12.5px]'
                      : node.level === 'team'
                      ? 'text-[11.5px] font-semibold text-slate-800 lg:text-xs'
                      : 'text-[11.5px] font-medium text-slate-700 group-hover/row:text-[#1D46B8] lg:text-xs'
                  }`}
                >
                  {node.name}
                </span>
                {hasChildren && node.children && (
                  <span className="shrink-0 rounded-full bg-[#F1F5F9] px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-slate-500 lg:text-[10px]">
                    {node.children.length}
                    {node.level === 'dept' ? '组' : '人'}
                  </span>
                )}
              </div>
              {node.roleHint && (
                <div className="truncate text-[10px] text-slate-400">{node.roleHint}</div>
              )}
            </div>
          </div>

          {renderMetricCell(rowTotal, { isTotalCol: true, emphasize: node.level === 'dept' })}

          {brands.map((b) => (
            <React.Fragment key={b.key}>
              {renderMetricCell(node[b.key] || { t: 0, a: 0 }, {})}
            </React.Fragment>
          ))}
        </div>

        {hasChildren && node.children && (
          <AnimatePresence initial={false}>
            {isOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
                animate={{
                  height: 'auto',
                  opacity: 1,
                  transitionEnd: { overflow: 'visible' },
                }}
                exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                {node.children.map((child) => renderNodeTree(child))}
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </div>
    );
  };

  return (
    <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E2E8F0] bg-[#FAFBFD] px-3.5 py-2.5 sm:px-5 sm:py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]">
            <Layers className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-[13px] font-semibold text-slate-900 sm:text-[13.5px]">{title}</h2>
          <span className="hidden rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-500 sm:inline-flex">
            单位：万元
          </span>
          {scrollHints.right && (
            <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10px] font-medium text-[#1D46B8] md:hidden">
              横向滑动 <ChevronRight className="h-3 w-3" />
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg bg-[#EEF2F7] p-0.5 text-[11px]">
            {(
              [
                { value: 'overview', label: '达成概览' },
                { value: 'bullet', label: '实绩对比' },
                { value: 'gap', label: '目标缺口' },
              ] as const
            ).map((opt) => {
              const active = viewMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setViewMode(opt.value)}
                  className={`relative rounded-[6px] px-2.5 py-1 transition ${
                    active
                      ? 'font-semibold text-[#1D46B8]'
                      : 'font-medium text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId={`pivot-mode-${layoutIdPrefix}`}
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-0 rounded-[6px] bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {allExpandableIds.length > 0 && (
            <button
              type="button"
              aria-expanded={isAllExpanded}
              onClick={() => onToggleExpandAll(!isAllExpanded)}
              className="inline-flex h-8 sm:h-7 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-[11px] font-medium text-slate-600 transition hover:border-[#BAC6D8] hover:bg-[#F8FAFC] hover:text-slate-900"
            >
              {isAllExpanded ? (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                  <span>全部收起</span>
                </>
              ) : (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                  <span>全部展开</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="relative">
        {scrollHints.right && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-30 w-7 bg-gradient-to-l from-white via-white/75 to-transparent"
          />
        )}
      <div role="region" aria-label={title} tabIndex={0} ref={scrollRef} onScroll={syncScrollHints} className="max-h-[520px] overflow-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500">
        <div className="min-w-fit w-full">
          <div
            className="sticky top-0 z-30 grid border-b border-[#CBD5E1] bg-[#F3F6FA] text-[11px] sm:text-[11.5px] font-semibold text-slate-600 shadow-[0_1px_0_rgba(203,213,225,0.7)]"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            <div
              className={`sticky left-0 z-40 flex items-center border-r border-[#DCE3EE] bg-[#F3F6FA] px-3 py-2.5 text-slate-700 md:px-4 ${
                scrollHints.left ? 'shadow-[4px_0_10px_-4px_rgba(15,23,42,0.12)]' : ''
              }`}
            >
              组织 / 人员
            </div>
            <div className="flex items-center justify-end border-r border-[#DCE3EE] bg-[#EEF3FF] px-2.5 py-2.5 text-right text-[#1D46B8] sm:px-3.5">
              {brandFilterLabel && brandFilterLabel !== '全部品牌'
                ? `${brandFilterLabel}小计`
                : '全品牌合计'}
            </div>
            {brands.map((b) => (
              <div
                key={b.key}
                className="flex items-center justify-end gap-1 sm:gap-1.5 border-r border-[#E2E8F0] px-2.5 py-2.5 text-right sm:px-3.5 last:border-r-0"
              >
                <VendorLogo brand={b.label} size="xs" />
                <span className="truncate">{b.label}</span>
              </div>
            ))}
          </div>

          {nodes.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">暂无匹配的业绩记录</div>
          ) : (
            nodes.map((dept) => renderNodeTree(dept))
          )}

          {nodes.length > 0 && (
            <div
              className="sticky bottom-0 z-20 grid border-t-2 border-[#CBD5E1] bg-[#F3F6FA] shadow-[0_-4px_12px_rgba(15,23,42,0.06)]"
              style={{ gridTemplateColumns: gridTemplate }}
            >
              <div
                className={`sticky left-0 z-30 flex items-center justify-between gap-1 border-r border-[#DCE3EE] bg-[#F3F6FA] px-3 py-2.5 text-xs font-bold text-slate-900 md:px-4 ${
                  scrollHints.left ? 'shadow-[4px_0_10px_-4px_rgba(15,23,42,0.12)]' : ''
                }`}
              >
                <span className="truncate">全司合计</span>
                <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-[#C7D8FE]">
                  {safePercent(companyTotals.total.a, companyTotals.total.t, 1).toFixed(1)}%
                </span>
              </div>
              {renderMetricCell(companyTotals.total, {
                isTotalCol: true,
                emphasize: true,
                isFooter: true,
              })}
              {brands.map((b) => (
                <React.Fragment key={b.key}>
                  {renderMetricCell(companyTotals.perBrand[b.key] || { t: 0, a: 0 }, {
                    isFooter: true,
                  })}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      </div>
      </div>
    </section>
  );
};

export const BusinessAnalyticsPage: React.FC<BusinessAnalyticsPageProps> = ({ mode }) => {
  const {
    user,
    visibleSalesTargets,
    visibleCustomers,
    getVisibleHubRows,
    visibleProjects,
    targetRatios,
    updateTargetRatios,
    hasPermission,
    pushToast,
  } = useOAStore();

  const { isMobile } = useViewport();
  const [year, setYear] = useState<'2026' | '2025'>('2026');
  const [analysisView, setAnalysisView] = useState<'matrix' | 'staff9'>('matrix');
  const [contractType, setContractType] = useState<'全部' | '新购' | '续费'>('全部');
  const [quarter, setQuarter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const brandFilter = selectedBrands.join(',') || '全部品牌';
  const brandLabel = selectedBrands.join('、') || '全部品牌';
  const [availableBrands, setAvailableBrands] = useState<string[]>([]);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [ratioOpen, setRatioOpen] = useState(false);
  const [remoteRatios, setRemoteRatios] = useState<QuarterRatioConfig | null>(null);
  const activeRatios = remoteRatios ?? targetRatios;
  const [ratioDraft, setRatioDraft] = useState<QuarterRatioConfig>(activeRatios);
  const [savingRatio, setSavingRatio] = useState(false);
  const [fetchFailed,setFetchFailed] = useState(false);
  const [revision, reload] = useState(0);
  const [updating, setUpdating] = useState(false);
  const [remoteMatrix, setRemoteMatrix] = useState<BusinessAnalyticsMatrixData | null>(null);

  useEffect(() => {
    setSelectedBrands([]);
    setAvailableBrands([]);
    setExpandedNodes({});
  }, [mode, user?.id]);

  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteRatios(null);
      return;
    }
    const ac = new AbortController();
    setRemoteRatios(null);
    getQuarterRatios(targetRatios, ac.signal, year)
      .then((res) => {
        if (!ac.signal.aborted && res.source === 'remote') setRemoteRatios(res.data);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [targetRatios, year, user?.id, revision]);

  const visibleSalesContracts = useMemo(
    () => getVisibleHubRows('salesContracts'),
    [getVisibleHubRows]
  );

  const localMatrix = useMemo(
    () =>
      computeBusinessAnalyticsMatrix(
        { mode, year, quarter, contractType, brandFilter },
        {
          salesTargets: visibleSalesTargets,
          salesContracts: visibleSalesContracts,
          projects: visibleProjects,
          customers: visibleCustomers,
          quarterRatios: activeRatios,
        }
      ),
    [
      mode,
      year,
      quarter,
      contractType,
      brandFilter,
      visibleSalesTargets,
      visibleSalesContracts,
      visibleProjects,
      visibleCustomers,
      activeRatios,
    ]
  );

  useEffect(() => {
    setRemoteMatrix(null);
    setRatioOpen(false);
  }, [year, user?.id]);

  const matrixCtxRef = useRef({
    salesTargets: visibleSalesTargets,
    salesContracts: visibleSalesContracts,
    projects: visibleProjects,
    customers: visibleCustomers,
    quarterRatios: activeRatios,
  });
  matrixCtxRef.current = {
    salesTargets: visibleSalesTargets,
    salesContracts: visibleSalesContracts,
    projects: visibleProjects,
    customers: visibleCustomers,
    quarterRatios: activeRatios,
  };

  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteMatrix(null);
      return;
    }
    setFetchFailed(false);
    setUpdating(true);
    const ac = new AbortController();
    getBusinessAnalyticsMatrix(
      { mode, year, quarter, contractType, brandFilter },
      matrixCtxRef.current,
      ac.signal
    )
      .then((res) => {
        if (ac.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteMatrix(res.data);
          if (brandFilter === '全部品牌') setAvailableBrands(res.data.brands.map(b => b.label));
        } else setFetchFailed(true);
      })
      .catch(() => { if (!ac.signal.aborted) setFetchFailed(true); })
      .finally(() => { if (!ac.signal.aborted) setUpdating(false); });
    return () => ac.abort();
  }, [
    mode,
    year,
    quarter,
    contractType,
    brandFilter,
    revision,
    activeRatios.q1,
    activeRatios.q2,
    activeRatios.q3,
    activeRatios.q4,
    user?.id,
  ]);

  const matrixData = remoteMatrix ?? localMatrix;
  const {
    nodes: pivotRows,
    brands: allBrandSummaries,
    visibleBrands,
    uniqueCoveredClients,
    totalCustomerBase,
    companyTotal,
  } = matrixData;

  const toggleExpandAll = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    const walk = (list: AnalyticsPivotNode[]) => {
      list.forEach((n) => {
        if (n.children && n.children.length > 0) {
          next[n.id] = expand;
          walk(n.children);
        }
      });
    };
    walk(pivotRows);
    setExpandedNodes(next);
  };

  const flattenedVisibleNodes = useMemo(() => {
    const out: AnalyticsPivotNode[] = [];
    const walk = (list: AnalyticsPivotNode[]) => {
      list.forEach((n) => {
        out.push(n);
        if (n.children && n.children.length > 0 && expandedNodes[n.id]) {
          walk(n.children);
        }
      });
    };
    walk(pivotRows);
    return out;
  }, [pivotRows, expandedNodes]);

  // 品牌目标与实绩组合图（与下方明细表共享同一数据源，100% 达标线坐标轴合理缩放）
  const buildBrandComboOption = (
    rows: AnalyticsBrandSummary[],
    includeOpp: boolean
  ): EChartsOption => {
    const targets = rows.map((b) => b.target);
    const actuals = rows.map((b) => b.actual);
    const opps = rows.map((b) => b.opp);
    const achieveRates = rows.map((b) => b.achievePct);
    const peakRate = Math.max(...achieveRates, 100);
    const { max: rateAxisMax, interval: rateInterval } = computeNicePercentAxis(peakRate, 125);

    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v, name) =>
          name === '达成率'
            ? `${Number(v).toFixed(1)}%`
            : `¥${Number(v).toLocaleString('zh-CN')}万`,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const t = targets[idx] || 0;
          const a = actuals[idx] || 0;
          const pct = safePercent(a, t, 1);
          const delta = safeRound(a - t, 6);
          const ok = pct >= 100;
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">目标差额 (${formatSignedCurrency(delta, '万')})</span>
            <span style="background:${ok ? '#ECFDF5' : '#FFFBEB'};color:${ok ? '#0F8A5F' : '#B45309'};padding:1px 7px;border-radius:999px;font-weight:700;font-variant-numeric:tabular-nums;">${t > 0 ? `${pct.toFixed(1)}%` : '—'}</span>
          </div>`;
        },
      }),
      legend: {
        bottom: 0,
        type: isMobile ? 'scroll' : 'plain',
        itemGap: isMobile ? 10 : 18,
        textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: OA_CHART_COLORS.muted },
      },
      grid: isMobile
        ? { left: 4, right: 8, top: 14, bottom: 34, containLabel: true }
        : { left: 10, right: 20, top: 28, bottom: 34, containLabel: true },
      xAxis: {
        type: 'category',
        data: rows.map((b) => b.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          interval: 0,
          rotate: isMobile && rows.length > 4 ? 22 : 0,
          color: OA_CHART_COLORS.ink,
          fontSize: isMobile ? 10.5 : 12,
          fontWeight: 600,
        },
      },
      yAxis: [
        {
          type: 'value',
          axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: isMobile ? 10 : 11 },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          min: 0,
          max: rateAxisMax,
          interval: rateInterval,
          axisLabel: { formatter: '{value}%', color: OA_CHART_COLORS.muted, fontSize: isMobile ? 9.5 : 10.5 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '目标',
          type: 'bar',
          barMaxWidth: isMobile ? 18 : 26,
          barGap: '20%',
          data: targets,
          itemStyle: { color: '#DCE6F9', borderRadius: [7, 7, 2, 2] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: includeOpp ? '签约' : '实际',
          type: 'bar',
          barMaxWidth: isMobile ? 18 : 26,
          data: actuals,
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [7, 7, 2, 2] },
          emphasis: {
            focus: 'series',
            itemStyle: { shadowBlur: 14, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        ...(includeOpp
          ? [
              {
                name: '商机',
                type: 'bar' as const,
                barMaxWidth: isMobile ? 18 : 26,
                data: opps,
                itemStyle: { color: vGradient('#0E7490', '#22B8CF'), borderRadius: [7, 7, 2, 2] },
                emphasis: {
                  focus: 'series' as const,
                  itemStyle: { shadowBlur: 12, shadowColor: 'rgba(14,116,144,0.26)' },
                },
                blur: { itemStyle: { opacity: 0.25 } },
              },
            ]
          : []),
        {
          name: '达成率',
          type: 'line',
          yAxisIndex: 1,
          z: 10,
          smooth: 0.35,
          showSymbol: true,
          symbol: 'circle',
          symbolSize: 8,
          data: achieveRates,
          lineStyle: glowLineStyle('#0F8A5F', 2.5),
          itemStyle: { color: '#0F8A5F', borderColor: '#FFFFFF', borderWidth: 2, shadowBlur: 7, shadowColor: 'rgba(15,138,95,0.45)' },
          emphasis: { focus: 'series', scale: 1.2 },
          label: {
            show: true,
            position: 'top',
            distance: 6,
            formatter: '{c}%',
            color: '#0F8A5F',
            fontSize: 10.5,
            fontWeight: 700,
            backgroundColor: 'rgba(255,255,255,0.88)',
            borderRadius: 99,
            padding: [1, 5],
          },
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            lineStyle: { color: '#94A3B8', type: 'dashed', width: 1.2 },
            label: {
              position: 'insideEndTop',
              distance: [6, 4],
              formatter: '100% 达标线',
              fontSize: 10.5,
              fontWeight: 600,
              color: '#475569',
              backgroundColor: '#F8FAFC',
              borderColor: '#CBD5E1',
              borderWidth: 1,
              borderRadius: 99,
              padding: [2, 7],
            },
            data: [{ yAxis: 100 }],
          },
        },
      ],
    };
  };

  const brandBarOption = useMemo(
    () => buildBrandComboOption(visibleBrands, mode === 'strategicTarget'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, visibleBrands, isMobile]
  );

  const productBarOption = useMemo(
    () => buildBrandComboOption(visibleBrands, false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleBrands, isMobile]
  );

  if (API_MODE === 'remote' && (fetchFailed || !remoteMatrix)) {
    return <PageShell>
      <div role="status" className="flex items-center justify-center gap-3 py-12 text-sm text-slate-600">
        {fetchFailed ? '分析报表加载失败' : '正在读取数据'}
        {fetchFailed && <button className="oa-btn-ghost" onClick={() => reload(n => n + 1)}>重新加载</button>}
      </div>
    </PageShell>;
  }

  // 客户经营分析视图（优先消费 /api/v1/analytics/bi-matrix?mode=customerOp 远端数据；结构产出与分层合计 100% 严格相等）
  if (mode === 'customerOp') {
    const remoteCo = matrixData.customerOp;
    const tierOrder = ['明星客户', '金牛客户', '潜力客户', '常规客户'] as const;
    const localSatByTier = new Map<string, string>();
    tierOrder.forEach((tier) => {
      const group = visibleCustomers.filter((c) => (c.tier || '常规客户') === tier);
      if (group.length > 0) {
        localSatByTier.set(
          tier,
          (group.reduce((s, c) => s + (c.satisfaction || 4.7), 0) / group.length).toFixed(2)
        );
      }
    });
    const localAvgSat = visibleCustomers.length
      ? (
          visibleCustomers.reduce((s, c) => s + (c.satisfaction || 4.7), 0) / visibleCustomers.length
        ).toFixed(2)
      : '4.70';

    let totalCustomers: number;
    let activeCustomers: number;
    let repeatCustomers: number;
    let signedCustomers: number;
    let avgSat: string;
    let totalOutputWan: number;
    let repeatAmt: number;
    let newAmt: number;
    let renewAmt: number;
    let top8Rows: {
      id: string;
      displayName: string;
      fullName: string;
      industry: string;
      tier: string;
      owner: string;
      targetWan: number;
      signedWan: number;
      sharePct: number;
    }[];
    let tierStats: {
      tier: string;
      count: number;
      sharePct: number;
      sumWan: number;
      avgWan: number;
      sat: string;
    }[];
    let topIndustries: { name: string; wan: number; count: number }[];

    if (remoteCo) {
      totalCustomers = remoteCo.totalCustomers;
      activeCustomers = remoteCo.activeCustomers;
      repeatCustomers = remoteCo.repeatCustomers;
      signedCustomers = remoteCo.signedCustomers;
      avgSat = '—';
      totalOutputWan = remoteCo.totalOutputWan;
      repeatAmt = remoteCo.repeatAmtWan;
      renewAmt = remoteCo.renewAmtWan;
      newAmt = remoteCo.newAmtWan;

      top8Rows = remoteCo.top8.map((it) => {
        const matched = visibleCustomers.find((c) => c.id === it.id || c.name === it.name);
        return {
          id: it.id,
          displayName: matched?.shortName || it.name,
          fullName: it.name,
          industry: it.industry,
          tier: it.tier,
          owner: it.owner,
          targetWan: it.targetWan,
          signedWan: it.signedWan,
          sharePct: totalOutputWan > 0 ? safePercent(it.signedWan, totalOutputWan, 1) : 0,
        };
      });

      const remoteTierMap = new Map(remoteCo.tierStats.map((t) => [t.tier, t]));
      tierStats = tierOrder.map((tier) => {
        const found = remoteTierMap.get(tier);
        const count = found?.count ?? 0;
        const sumWan = found?.sumWan ?? 0;
        const avgWan = found?.avgWan ?? 0;
        return {
          tier,
          count,
          sharePct: safePercent(count, totalCustomers, 1),
          sumWan,
          avgWan,
          sat: '—',
        };
      });

      topIndustries = [...remoteCo.topIndustries].slice(0, 6).reverse();
    } else {
      totalCustomers = visibleCustomers.length;
      activeCustomers = visibleCustomers.filter(
        (c) => c.projectCount > 0 || c.operationStatus === '经营中'
      ).length;
      repeatCustomers = visibleCustomers.filter(
        (c) => c.coopCount >= 2 || c.customerAgeType === '老客户'
      ).length;
      signedCustomers = visibleCustomers.filter(
        (c) => (c.revenueHistory?.y2026 || 0) > 0 || (c.totalAmount || 0) > 0
      ).length;
      avgSat = totalCustomers ? localAvgSat : '0.00';

      const customerRanked = visibleCustomers
        .map((c) => {
          const matchedContracts = visibleSalesContracts.filter((sc) => sc.customer === c.name);
          const contractWan = matchedContracts.reduce((s, sc) => s + (sc.amount || 0) / 10000, 0);
          const signedWan = safeRound(
            contractWan > 0 ? contractWan : c.revenueHistory?.y2026 ?? (c.totalAmount || 0) / 10000,
            1
          );
          const renewContractWan = matchedContracts
            .filter(
              (sc) =>
                sc.subGroup === '续费' ||
                sc.code?.startsWith('XSHT-XF-') ||
                sc.title?.includes('续')
            )
            .reduce((s, sc) => s + (sc.amount || 0) / 10000, 0);
          const renewWan = safeRound(Math.min(signedWan, renewContractWan), 1);
          const tier = (tierOrder as readonly string[]).includes(c.tier) ? c.tier : '常规客户';
          return {
            customer: c,
            tier,
            signedWan,
            renewWan,
            targetWan: safeRound(c.annualTargetWan || 0, 1),
          };
        })
        .sort((a, b) => b.signedWan - a.signedWan);

      totalOutputWan = safeRound(
        customerRanked.reduce((s, item) => s + item.signedWan, 0),
        1
      );
      renewAmt = safeRound(
        customerRanked.reduce((s, r) => s + r.renewWan, 0),
        1
      );
      repeatAmt = safeRound(
        customerRanked
          .filter((r) => r.customer.customerAgeType !== '新客户')
          .reduce((s, r) => s + safeRound(r.signedWan - r.renewWan, 1), 0),
        1
      );
      newAmt = safeRound(Math.max(0, totalOutputWan - repeatAmt - renewAmt), 1);

      top8Rows = customerRanked.slice(0, 8).map((item) => ({
        id: item.customer.id,
        displayName: item.customer.shortName || item.customer.name,
        fullName: item.customer.name,
        industry: item.customer.industry1 || '其他行业',
        tier: item.tier,
        owner: item.customer.salesOwner,
        targetWan: item.targetWan,
        signedWan: item.signedWan,
        sharePct: totalOutputWan > 0 ? safePercent(item.signedWan, totalOutputWan, 1) : 0,
      }));

      tierStats = tierOrder.map((tier) => {
        const group = customerRanked.filter((r) => r.tier === tier);
        const count = group.length;
        const sumWan = safeRound(group.reduce((s, r) => s + r.signedWan, 0), 1);
        const avgWan = count > 0 ? safeRound(sumWan / count, 1) : 0;
        const sat = count
          ? (group.reduce((s, r) => s + (r.customer.satisfaction || 4.7), 0) / count).toFixed(2)
          : '—';
        return {
          tier,
          count,
          sharePct: safePercent(count, totalCustomers, 1),
          sumWan,
          avgWan,
          sat,
        };
      });

      const industryMap = new Map<string, { wan: number; count: number }>();
      customerRanked.forEach((r) => {
        const ind = r.customer.industry1 || '其他行业';
        const cur = industryMap.get(ind) || { wan: 0, count: 0 };
        cur.wan = safeRound(cur.wan + r.signedWan, 1);
        cur.count += 1;
        industryMap.set(ind, cur);
      });
      topIndustries = Array.from(industryMap.entries())
        .map(([name, info]) => ({ name, ...info }))
        .sort((a, b) => b.wan - a.wan)
        .slice(0, 6)
        .reverse();
    }

    const revTotalWan = safeRound(repeatAmt + newAmt + renewAmt, 6);
    const tierTotalWan = sumWan(tierStats, t => t.sumWan);

    const structureDonutData = [
      { name: '老客复购', value: repeatAmt, color: '#2356D8' },
      { name: '新客签约', value: newAmt, color: '#0F8A5F' },
      ...(renewAmt > 0 ? [{ name: '维保续费', value: renewAmt, color: '#D97706' }] : []),
    ];

    const industryBarOption: EChartsOption = {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v) => `¥${Number(v).toLocaleString('zh-CN')}万`,
      }),
      grid: { left: 6, right: isMobile ? 54 : 64, top: 8, bottom: 8, containLabel: true },
      xAxis: { type: 'value', show: false },
      yAxis: {
        type: 'category',
        data: topIndustries.map((i) => i.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.ink, fontSize: isMobile ? 10.5 : 11.5, fontWeight: 600 },
      },
      series: [
        {
          name: '签约产出',
          type: 'bar',
          barMaxWidth: 16,
          showBackground: true,
          backgroundStyle: { color: '#F1F5F9', borderRadius: 6 },
          data: topIndustries.map((i, idx) => ({
            value: i.wan,
            itemStyle: {
              color:
                idx === topIndustries.length - 1
                  ? hGradient('#1B44B0', '#4C7CF3')
                  : hGradient('#2356D8', '#6B95F7'),
              borderRadius: [0, 6, 6, 0],
            },
          })),
          emphasis: {
            focus: 'self',
            itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.3 } },
          label: {
            show: true,
            position: 'right',
            distance: 8,
            formatter: (p: unknown) => {
              const val = Number((p as { value?: unknown })?.value ?? 0);
              return `¥${val.toLocaleString('zh-CN')}万`;
            },
            color: OA_CHART_COLORS.ink,
            fontSize: isMobile ? 10.5 : 11,
            fontWeight: 700,
          },
        },
      ],
    };

    return (
      <PageShell>
        <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            layoutId="ana-view-customerOp"
            value={analysisView}
            onChange={(v) => setAnalysisView(v as 'matrix' | 'staff9')}
            className="shrink-0 flex-nowrap [&>button]:px-2.5"
            options={[
              { value: 'matrix', label: '客户经营分析' },
              { value: 'staff9', label: '人员业务 9 表' },
            ]}
          />
          {analysisView === 'staff9' && (
            <div className="flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto">
              <SegmentedTabs
                layoutId="ana-q-custOp"
                value={quarter}
                onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
                className="shrink-0 !flex-nowrap [&>button]:px-2"
                options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
                  value: q,
                  label: q === 'ALL' ? '全年' : q,
                }))}
              />
              <SegmentedTabs
                layoutId="ana-y-custOp"
                value={year}
                onChange={(v) => setYear(v as '2026' | '2025')}
                className="shrink-0 !flex-nowrap [&>button]:px-2"
                options={[
                  { value: '2026', label: '2026' },
                  { value: '2025', label: '2025' },
                ]}
              />
            </div>
          )}
        </FilterToolbar>
        {updating && <div role="status" aria-label="正在更新分析数据" className="h-0.5 animate-pulse bg-brand-200 motion-reduce:animate-none" />}
        {analysisView === 'staff9' ? (
          <StaffBusinessReportsPanel year={Number(year)} quarter={quarter} />
        ) : (
        <>
        <MetricBand
          cols={4}
          className="max-sm:px-3 max-sm:py-2.5 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
        >
          <KpiCard
            label="客户总家数"
            value={totalCustomers}
            unit="家"
            subLabel={`已签约占比 ${safePercent(signedCustomers, totalCustomers, 1)}%`}
            accent="blue"
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <KpiCard
            label="跟单中客户"
            value={activeCustomers}
            unit="家"
            subLabel={`覆盖 ${safePercent(activeCustomers, totalCustomers, 1)}%`}
            accent="violet"
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <KpiCard
            label="老客复购家数"
            value={repeatCustomers}
            unit="家"
            badge={`复购 ${safePercent(repeatCustomers, totalCustomers, 0)}%`}
            badgeTone="emerald"
            subLabel={`占总客户 ${safePercent(repeatCustomers, totalCustomers, 1)}%`}
            accent="emerald"
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <KpiCard
            label="累计签约客户"
            value={signedCustomers}
            unit="家"
            subLabel={`满意度 ${avgSat} / 5.0`}
            accent="amber"
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
        </MetricBand>

        <div className="space-y-4 px-3 pb-6 pt-1 sm:px-4 lg:px-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <SurfaceCard
              title="核心客户价值贡献 TOP 8"
              icon={<BarChart3 className="h-3.5 w-3.5" />}
              tone="brand"
              noPadding
              className="lg:col-span-7"
            >
              {top8Rows.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">暂无客户产出记录</div>
              ) : (
                <>
                  {/* 手机端 TOP 8 卡片流 (<768px) */}
                  <div className="divide-y divide-[#EDF2F7] md:hidden">
                    {top8Rows.map((item, idx) => (
                      <div key={item.id} className="space-y-2 px-3.5 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-start gap-2">
                            <span
                              className={`mt-0.5 w-5 shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                                idx === 0
                                  ? 'text-[#2356D8]'
                                  : idx < 3
                                  ? 'text-slate-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-bold text-slate-900">
                                {item.displayName}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-400">
                                <StatusBadge value={item.tier} />
                                <span className="truncate">{item.industry}</span>
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-[13.5px] font-bold text-slate-900">
                              ¥{item.signedWan.toLocaleString('zh-CN')}万
                            </div>
                            <div className="text-[10px] text-slate-400">
                              目标 {item.targetWan > 0 ? `¥${item.targetWan.toLocaleString('zh-CN')}万` : '—'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 pl-7">
                          <AvatarChip name={item.owner} showName size="sm" />
                          <div className="flex items-center gap-2">
                            <ProgressBar
                              value={item.sharePct}
                              showLabel={false}
                              widthClass="w-16"
                              tone={idx === 0 ? 'brand' : 'emerald'}
                            />
                            <span className="w-10 text-right text-[11px] font-semibold tabular-nums text-slate-600">
                              {item.sharePct.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* 平板与桌面端表格 (>=768px) */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="oa-table w-full min-w-[540px] text-xs">
                      <thead>
                        <tr>
                          <th className="w-10 whitespace-nowrap pl-3 pr-1.5 py-2.5 text-center">排名</th>
                          <th className="whitespace-nowrap px-2 py-2.5">客户名称</th>
                          <th className="whitespace-nowrap px-2 py-2.5">客户等级</th>
                          <th className="whitespace-nowrap px-2 py-2.5">负责人</th>
                          <th className="whitespace-nowrap px-2 py-2.5 text-right">年度目标</th>
                          <th className="whitespace-nowrap px-2 py-2.5 text-right">本年产出</th>
                          <th className="whitespace-nowrap pl-2 pr-3.5 py-2.5 text-right">占比</th>
                        </tr>
                      </thead>
                      <tbody>
                        {top8Rows.map((item, idx) => (
                          <tr key={item.id} className="oa-row">
                            <td className="whitespace-nowrap pl-3 pr-1.5 py-2.5 text-center font-mono text-[11px] font-bold tabular-nums">
                              <span
                                className={
                                  idx === 0
                                    ? 'text-[#2356D8]'
                                    : idx < 3
                                    ? 'text-slate-700'
                                    : 'text-slate-400'
                                }
                              >
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                            </td>
                            <td className="max-w-[168px] px-2 py-2.5">
                              <div
                                className="max-w-[152px] truncate font-semibold text-slate-900"
                                title={item.fullName}
                              >
                                {item.displayName}
                              </div>
                              <div className="max-w-[152px] truncate text-[10.5px] text-slate-400">
                                {item.industry}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5">
                              <StatusBadge value={item.tier} />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5">
                              <AvatarChip name={item.owner} showName size="sm" />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-slate-500">
                              {item.targetWan > 0 ? `¥${item.targetWan.toLocaleString('zh-CN')}万` : '—'}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right font-bold tabular-nums text-slate-900">
                              ¥{item.signedWan.toLocaleString('zh-CN')}万
                            </td>
                            <td className="whitespace-nowrap pl-2 pr-3.5 py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <ProgressBar
                                  value={item.sharePct}
                                  showLabel={false}
                                  widthClass="w-10"
                                  tone={idx === 0 ? 'brand' : 'emerald'}
                                />
                                <span className="w-10 text-right font-semibold tabular-nums text-slate-600">
                                  {item.sharePct.toFixed(1)}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </SurfaceCard>

            <SurfaceCard
              title="产出结构"
              badge="单位：万元"
              icon={<Sparkles className="h-3.5 w-3.5" />}
              tone="emerald"
              className="lg:col-span-5"
            >
              <div className="flex h-full flex-col justify-between gap-4">
                <div className="flex min-h-[180px] items-center justify-center py-1">
                  <DonutBreakdown
                    data={structureDonutData}
                    centerValue={`¥${revTotalWan.toLocaleString('zh-CN')}`}
                    centerLabel="总产出(万)"
                    unit="万"
                    layout="auto"
                    ringSize={isMobile ? 120 : 136}
                    className="w-full justify-center"
                  />
                </div>
                <div className="border-t border-[#EDF2F7] pt-3.5">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">客户价值分层</span>
                    <span className="text-[11px] tabular-nums text-slate-400">
                      共 {totalCustomers} 家
                    </span>
                  </div>
                  <div className="divide-y divide-[#EDF2F7] text-xs">
                    {tierStats.map((t) => (
                      <div key={t.tier} className="flex items-center justify-between py-2 first:pt-0.5 last:pb-0">
                        <StatusBadge value={t.tier} />
                        <div className="flex items-center gap-3 tabular-nums">
                          <span className="font-bold text-slate-900">{t.count} 家</span>
                          <span className="w-11 text-right text-[11px] text-slate-500">
                            {t.sharePct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </SurfaceCard>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <SurfaceCard
              title="行业产出分布 TOP 6"
              icon={<Building2 className="h-3.5 w-3.5" />}
              tone="brand"
              className="lg:col-span-7"
            >
              {topIndustries.length > 0 ? (
                <EChart option={industryBarOption} height={isMobile ? 220 : 212} dotGrid />
              ) : (
                <div className="flex h-[212px] items-center justify-center text-xs text-slate-400">
                  暂无行业产出记录
                </div>
              )}
            </SurfaceCard>

            <SurfaceCard
              title="分层经营产出明细"
              icon={<Layers className="h-3.5 w-3.5" />}
              tone="emerald"
              noPadding
              className="lg:col-span-5"
            >
              {/* 手机端分层卡片流 (<768px) */}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {tierStats.map((t) => (
                  <div key={t.tier} className="flex items-center justify-between gap-2 px-3.5 py-3 text-xs tabular-nums">
                    <div>
                      <div className="flex items-center gap-2">
                        <StatusBadge value={t.tier} />
                        <span className="font-semibold text-slate-800">{t.count} 家</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        户均 ¥{t.avgWan.toLocaleString('zh-CN')}万 · 满意度{' '}
                        <span className="font-semibold text-[#0F8A5F]">{t.sat}</span>
                      </div>
                    </div>
                    <div className="text-right font-bold text-slate-900">
                      ¥{t.sumWan.toLocaleString('zh-CN')}万
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between bg-[#F6F8FB] px-3.5 py-2.5 text-xs font-bold tabular-nums">
                  <span className="text-slate-900">全部客户（{totalCustomers} 家）</span>
                  <span className="text-[#1D46B8]">¥{tierTotalWan.toLocaleString('zh-CN')}万</span>
                </div>
              </div>

              {/* 平板与桌面端表格 (>=768px) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="oa-table w-full text-xs">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap pl-4 pr-2 py-2.5">客户等级</th>
                      <th className="whitespace-nowrap px-2 py-2.5 text-right">家数</th>
                      <th className="whitespace-nowrap px-2 py-2.5 text-right">累计产出</th>
                      <th className="whitespace-nowrap px-2 py-2.5 text-right">户均产值</th>
                      <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">满意度</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tierStats.map((t) => (
                      <tr key={t.tier} className="oa-row">
                        <td className="whitespace-nowrap pl-4 pr-2 py-2.5">
                          <StatusBadge value={t.tier} />
                        </td>
                        <td className="whitespace-nowrap px-2 py-2.5 text-right font-semibold tabular-nums text-slate-800">
                          {t.count} 家
                        </td>
                        <td className="whitespace-nowrap px-2 py-2.5 text-right font-bold tabular-nums text-slate-900">
                          ¥{t.sumWan.toLocaleString('zh-CN')}万
                        </td>
                        <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-slate-600">
                          ¥{t.avgWan.toLocaleString('zh-CN')}万
                        </td>
                        <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right font-semibold tabular-nums text-[#0F8A5F]">
                          {t.sat}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-[#DCE3EE] bg-[#F6F8FB] font-bold">
                      <td className="pl-4 pr-2 py-2.5 text-slate-900">全部客户</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-slate-900">
                        {totalCustomers} 家
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-[#1D46B8]">
                        ¥{tierTotalWan.toLocaleString('zh-CN')}万
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-slate-600">
                        ¥
                        {totalCustomers > 0
                          ? safeRound(tierTotalWan / totalCustomers, 1).toLocaleString('zh-CN')
                          : 0}
                        万
                      </td>
                      <td className="pl-2 pr-4 py-2.5 text-right tabular-nums text-[#0F8A5F]">
                        {avgSat}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </SurfaceCard>
          </div>
        </div>
        </>
        )}
      </PageShell>
    );
  }

  const brandNames = API_MODE === 'remote' ? availableBrands : allBrandSummaries.map(b => b.label);
  const noBrandResults = (
    <EmptyState
      title="暂无匹配的品牌记录"
      action={selectedBrands.length > 0 && (
        <button type="button" className="oa-btn-ghost h-8" onClick={() => setSelectedBrands([])}>清空品牌筛选</button>
      )}
    />
  );
  const brandPicker = (
    <Select
      aria-label="筛选原厂"
      mode="multiple"
      allowClear
      maxTagCount={1}
      placeholder="全部品牌"
      className="min-w-0 flex-1 sm:w-44 sm:flex-none lg:w-48"
      popupMatchSelectWidth={false}
      optionFilterProp="value"
      value={selectedBrands}
      onChange={setSelectedBrands}
      options={brandNames.map(name => ({
        value: name,
        label: <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          {!['其他', '未分配'].includes(name) && <VendorLogo brand={name} size="xs" />}
          {name}
        </span>,
      }))}
    />
  );

  if (mode === 'productOp') {
    const { target: totalT, actual: totalA, achievePct: totalPct } = companyTotal;
    const newWan = sumWan(visibleBrands, b => b.newWan);
    const renewWan = sumWan(visibleBrands, b => b.renewWan);

    return (
      <PageShell>
        <FilterToolbar className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-2.5">
          {/* 手机端黄金双行 Row 1：视图切换 + 年度下拉，零裁切 */}
          <div className="flex min-w-0 items-center justify-between gap-2 overflow-x-auto md:hidden">
            <SegmentedTabs
              layoutId="ana-view-prodOp-m"
              value={analysisView}
              onChange={(v) => setAnalysisView(v as 'matrix' | 'staff9')}
              className="shrink-0 !flex-nowrap [&>button]:px-2"
              options={[
                { value: 'matrix', label: '产品经营' },
                { value: 'staff9', label: '人员 9 表' },
              ]}
            />
            <select
              aria-label="筛选年度"
              value={year}
              onChange={(e) => setYear(e.target.value as '2026' | '2025')}
              className="oa-input h-8 w-auto shrink-0 py-0 text-xs font-semibold"
            >
              <option value="2026">2026年</option>
              <option value="2025">2025年</option>
            </select>
          </div>
          {/* 手机端黄金双行 Row 2：矩阵筛选项 / 人员 9 表季度筛选 */}
          {analysisView === 'staff9' ? (
            <div className="flex items-center md:hidden">
              <SegmentedTabs
                layoutId="prod-op-q-m-staff9"
                value={quarter}
                onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
                className="shrink-0 !flex-nowrap [&>button]:px-2"
                options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
                  value: q,
                  label: q === 'ALL' ? '全年' : q,
                }))}
              />
            </div>
          ) : (
            <div className="flex items-center gap-1.5 md:hidden">
              <select
                aria-label="筛选合同类型"
                value={contractType}
                onChange={(e) => setContractType(e.target.value as '全部' | '新购' | '续费')}
                className="oa-input h-8 w-auto shrink-0 py-0 text-xs"
              >
                <option value="全部">全部</option>
                <option value="新购">新购</option>
                <option value="续费">续费</option>
              </select>
              {brandPicker}
              <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-slate-500">
                {uniqueCoveredClients}/{totalCustomerBase} 家
              </span>
            </div>
          )}

          {/* 平板与桌面端 (>=768px) */}
          <div className="hidden flex-wrap items-center gap-1.5 md:flex">
            <SegmentedTabs
              layoutId="ana-view-prodOp"
              value={analysisView}
              onChange={(v) => setAnalysisView(v as 'matrix' | 'staff9')}
              className="shrink-0 flex-nowrap [&>button]:px-2.5"
              options={[
                { value: 'matrix', label: '产品经营分析' },
                { value: 'staff9', label: '人员业务 9 表' },
              ]}
            />
            <SegmentedTabs
              layoutId="prod-op-q"
              value={quarter}
              onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
              className="shrink-0 !flex-nowrap [&>button]:px-2"
              options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
                value: q,
                label:
                  q === 'ALL'
                    ? '全年'
                    : API_MODE === 'remote' && !remoteRatios ? q : `${q}·${activeRatios[q.toLowerCase() as keyof QuarterRatioConfig]}%`,
              }))}
            />
            <SegmentedTabs
              layoutId="prod-op-year"
              value={year}
              onChange={(v) => setYear(v as '2026' | '2025')}
              className="shrink-0 !flex-nowrap [&>button]:px-2"
              options={[
                { value: '2026', label: '2026' },
                { value: '2025', label: '2025' },
              ]}
            />
            {analysisView !== 'staff9' && (
              <SegmentedTabs
                layoutId="prod-op-type"
                value={contractType}
                onChange={(v) => setContractType(v as '全部' | '新购' | '续费')}
                className="shrink-0 !flex-nowrap [&>button]:px-2"
                options={[
                  { value: '全部', label: '全部合同' },
                  { value: '新购', label: '新购' },
                  { value: '续费', label: '续费' },
                ]}
              />
            )}
          </div>
          {analysisView !== 'staff9' && (
            <div className="hidden items-center justify-between gap-2 md:flex">
              {brandPicker}
              <span className="shrink-0 text-xs tabular-nums text-slate-500">
                覆盖 {uniqueCoveredClients}/{totalCustomerBase} 家
              </span>
            </div>
          )}
        </FilterToolbar>
        {updating && <div role="status" aria-label="正在更新分析数据" className="h-0.5 animate-pulse bg-brand-200 motion-reduce:animate-none" />}

        {analysisView === 'staff9' ? (
          <StaffBusinessReportsPanel year={Number(year)} quarter={quarter} />
        ) : (
        <>
        <MetricBand
          cols={4}
          className="pb-1 max-sm:px-3 max-sm:py-2.5 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
        >
          <MetricTile
            label="品牌考核目标"
            value={`¥${totalT.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
            unit="万"
            icon={<Target className="h-3.5 w-3.5" />}
            tone="brand"
            highlight
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label="品牌实际完成"
            value={`¥${totalA.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
            unit="万"
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label="综合达成率"
            value={`${totalPct.toFixed(1)}%`}
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            tone={totalPct >= 100 ? 'emerald' : 'amber'}
            progress={totalPct}
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label="去重覆盖客户"
            value={uniqueCoveredClients}
            unit="家"
            subLabel={`库内共 ${totalCustomerBase} 家`}
            icon={<Building2 className="h-3.5 w-3.5" />}
            tone="brand"
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
        </MetricBand>

        <div className="space-y-4 p-3 sm:p-4 lg:p-6">
          {!visibleBrands.length ? noBrandResults : (<>
          <SurfaceCard title="品牌目标与实绩对比" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="brand">
            <EChart option={productBarOption} height={isMobile ? 224 : 248} dotGrid />
          </SurfaceCard>
          <SurfaceCard title="品牌经营明细" icon={<Layers className="h-3.5 w-3.5" />} tone="emerald" noPadding>
            {/* 手机端品牌经营卡片流 (<768px) */}
            <div className="divide-y divide-[#EDF2F7] md:hidden">
              {visibleBrands.map((row) => (
                <div key={row.key} className="space-y-2 px-3.5 py-3 tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <VendorLogo brand={row.label} size="sm" variant="tile" showName />
                      <span className="shrink-0 text-[11px] text-slate-400">{row.clientCount} 家</span>
                    </div>
                    <span
                      className={`text-sm font-bold ${
                        row.achievePct >= 100 ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                      }`}
                    >
                      {row.achievePct.toFixed(1)}%
                    </span>
                  </div>
                  <ProgressBar
                    value={Math.min(100, row.achievePct)}
                    showLabel={false}
                    widthClass="w-full"
                    tone={row.achievePct >= 100 ? 'emerald' : 'amber'}
                  />
                  <div className="grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">考核目标</div>
                      <div className="mt-0.5 truncate font-semibold text-slate-800">
                        ¥{row.target.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}万
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">实际完成</div>
                      <div className="mt-0.5 truncate font-bold text-[#0F8A5F]">
                        ¥{row.actual.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}万
                      </div>
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[10px] text-slate-400">新购 / 续费</div>
                      <div className="mt-0.5 truncate font-medium text-slate-700">
                        {row.newAchievePct.toFixed(0)}% / {row.renewAchievePct.toFixed(0)}%
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F6F8FB] px-3.5 py-2.5 text-xs font-bold tabular-nums">
                <span className="text-slate-900">
                  {selectedBrands.length ? '所选合计' : '全品牌去重合计'}（{uniqueCoveredClients} 家）
                </span>
                <span className="text-[#2356D8]">
                  ¥{totalA.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万 · {totalPct.toFixed(1)}%
                </span>
              </div>
            </div>

            {/* 平板与桌面端表格 (>=768px) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="oa-table w-full min-w-[600px] lg:min-w-[700px] text-xs">
                <thead>
                  <tr>
                    <th className="whitespace-nowrap px-5 py-2.5">原厂品牌</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">覆盖客户</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">考核目标</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">实际完成</th>
                    <th className="hidden whitespace-nowrap px-3 py-2.5 text-right lg:table-cell">新购达成</th>
                    <th className="hidden whitespace-nowrap px-3 py-2.5 text-right lg:table-cell">续费达成</th>
                    <th className="whitespace-nowrap px-5 py-2.5 text-right">综合达成</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleBrands.map((row) => (
                    <tr key={row.key} className="oa-row">
                      <td className="whitespace-nowrap px-5 py-3">
                        <VendorLogo brand={row.label} size="sm" variant="tile" showName />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">
                        {row.clientCount} 家
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">
                        ¥{row.target.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-slate-900">
                        ¥{row.actual.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700 lg:table-cell">
                        {row.newAchievePct.toFixed(1)}%
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700 lg:table-cell">
                        {row.renewAchievePct.toFixed(1)}%
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-2.5">
                          <ProgressBar
                            value={Math.min(100, row.achievePct)}
                            showLabel={false}
                            widthClass="w-16"
                            tone={row.achievePct >= 100 ? 'emerald' : 'amber'}
                          />
                          <span
                            className={`w-12 text-right font-bold tabular-nums ${
                              row.achievePct >= 100 ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                            }`}
                          >
                            {row.achievePct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#DCE3EE] bg-[#F6F8FB] font-bold">
                    <td className="px-5 py-2.5 text-slate-900">{selectedBrands.length ? '所选品牌合计' : '全品牌去重合计'}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">
                      {uniqueCoveredClients} 家
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">
                      ¥{totalT.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">
                      ¥{totalA.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                    </td>
                    <td className="hidden px-3 py-2.5 text-right tabular-nums text-slate-600 lg:table-cell">
                      {safePercent(newWan, totalT).toFixed(1)}%
                    </td>
                    <td className="hidden px-3 py-2.5 text-right tabular-nums text-slate-600 lg:table-cell">
                      {safePercent(renewWan, totalT).toFixed(1)}%
                    </td>
                    <td className="px-5 py-2.5 text-right font-bold tabular-nums text-[#2356D8]">
                      {totalPct.toFixed(1)}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </SurfaceCard>
          </>)}
        </div>
        </>
        )}
      </PageShell>
    );
  }

  const exportPivotCsv = () => {
    if (!hasPermission('data:export')) {
      pushToast('当前账号无数据导出权限', 'warning');
      return;
    }
    const headers = [
      '层级',
      '组织/人员',
      '合计实际(万)',
      '合计目标(万)',
      '综合达成率(%)',
      ...visibleBrands.flatMap((b) => [`${b.label}实际(万)`, `${b.label}目标(万)`]),
    ];
    const rows: (string | number)[][] = flattenedVisibleNodes.map((row) => {
      const sumA = sumWan(visibleBrands, b => row[b.key]?.a || 0);
      const sumT = sumWan(visibleBrands, b => row[b.key]?.t || 0);
      const levelLabel = row.level === 'dept' ? '部门' : row.level === 'team' ? '小组' : '个人';
      return [
        levelLabel,
        row.name,
        sumA,
        sumT,
        safePercent(sumA, sumT, 1),
        ...visibleBrands.flatMap((b) => [row[b.key]?.a || 0, row[b.key]?.t || 0]),
      ];
    });
    rows.push([
      '合计',
      '全司合计',
      companyTotal.actual,
      companyTotal.target,
      companyTotal.achievePct,
      ...visibleBrands.flatMap((b) => [b.actual, b.target]),
    ]);
    exportSafeCsv(`业绩透视_${year}_${quarter}_${contractType}_${brandLabel}`, headers, rows);
    pushToast('已导出业绩透视 CSV', 'success');
  };

  const ratioValidation = validateQuarterRatios(ratioDraft);

  const handleApplyRatios = async () => {
    if (!ratioValidation.ok) {
      pushToast(ratioValidation.message || 'Q1~Q4 季度权重合计必须严格等于 100%', 'warning');
      return;
    }
    setSavingRatio(true);
    try {
      const res = await saveQuarterRatios(ratioDraft, year);
      setRemoteRatios(res.data);
      if (year === String(new Date().getFullYear())) updateTargetRatios(res.data);
      else pushToast('季度权重已保存', 'success');
      setRatioOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '季度比例更新失败', 'error');
    } finally {
      setSavingRatio(false);
    }
  };

  // 原厂目标分析专属视角数据（与销售目标分析形成清晰区分）
  const isOriginalMode = mode === 'originalTarget';
  const hitVendorCount = visibleBrands.filter((b) => b.target > 0 && b.achievePct >= 100).length;
  const topVendor = [...visibleBrands].sort((a, b) => b.actual - a.actual)[0];
  const topVendorShare =
    topVendor && companyTotal.actual > 0
      ? safePercent(topVendor.actual, companyTotal.actual, 1)
      : 0;
  const vendorDonutData = visibleBrands.map((b) => ({
    name: b.label,
    value: b.actual,
    color: BRAND_DONUT_COLORS[b.label] || '#2356D8',
  }));

  return (
    <PageShell>
      <FilterToolbar className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
        {/* 手机端黄金双行 Row 1：季度胶囊 + 年度下拉，零裁切 */}
        <div className="flex min-w-0 items-center justify-between gap-2 overflow-x-auto md:hidden">
          <SegmentedTabs
            layoutId={`ana-q-m-${mode}`}
            value={quarter}
            onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
            className="shrink-0 !flex-nowrap [&>button]:px-2"
            options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
              value: q,
              label: q === 'ALL' ? '全年' : q,
            }))}
          />
          <select
            aria-label="筛选年度"
            value={year}
            onChange={(e) => setYear(e.target.value as '2026' | '2025')}
            className="oa-input h-8 w-auto shrink-0 py-0 text-xs font-semibold"
          >
            <option value="2026">2026年</option>
            <option value="2025">2025年</option>
          </select>
        </div>

        {/* 手机端黄金双行 Row 2：合同类型 + 品牌筛选 + 比例/导出（仅透视经营模式展示） */}
        {analysisView !== 'staff9' && (
          <div className="flex items-center gap-1.5 md:hidden">
            <select
              aria-label="筛选合同类型"
              value={contractType}
              onChange={(e) => setContractType(e.target.value as '全部' | '新购' | '续费')}
              className="oa-input h-8 w-auto shrink-0 py-0 text-xs"
            >
              <option value="全部">全部</option>
              <option value="新购">新购</option>
              <option value="续费">续费</option>
            </select>
            {brandPicker}
            <button
              type="button"
              aria-label="季度比例"
              disabled={API_MODE === 'remote' && (!remoteRatios || !hasPermission('kpi:manage'))}
              onClick={() => {
                setRatioDraft(activeRatios);
                setRatioOpen(true);
              }}
              className="oa-btn-filter h-8 shrink-0 whitespace-nowrap px-2 text-xs"
            >
              <DuoSlidersIcon className="h-3.5 w-3.5" />
              <span className="hidden min-[390px]:inline">比例</span>
            </button>
            <button
              type="button"
              disabled={updating || !flattenedVisibleNodes.length}
              onClick={exportPivotCsv}
              className="oa-btn-export h-8 shrink-0 whitespace-nowrap px-2.5 text-xs"
            >
              <DuoExportDocIcon className="h-3.5 w-3.5" />
              <span>导出</span>
            </button>
          </div>
        )}

        {/* 平板与桌面端 (>=768px) */}
        <div className="hidden min-w-0 flex-wrap items-center gap-1.5 md:flex xl:flex-nowrap xl:overflow-x-auto">
          <SegmentedTabs
            layoutId={`ana-view-${mode}`}
            value={analysisView}
            onChange={(v) => setAnalysisView(v as 'matrix' | 'staff9')}
            className="shrink-0 flex-nowrap [&>button]:px-2.5"
            options={[
              { value: 'matrix', label: '透视经营分析' },
              { value: 'staff9', label: '人员业务 9 表' },
            ]}
          />
          <SegmentedTabs
            layoutId={`ana-q-${mode}`}
            value={quarter}
            onChange={(v) => setQuarter(v as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4')}
            className="shrink-0 !flex-nowrap [&>button]:px-2"
            options={(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => ({
              value: q,
              label:
                q === 'ALL'
                  ? '全年'
                  : API_MODE === 'remote' && !remoteRatios ? q : `${q}·${activeRatios[q.toLowerCase() as keyof QuarterRatioConfig]}%`,
            }))}
          />
          <SegmentedTabs
            layoutId={`ana-year-${mode}`}
            value={year}
            onChange={(v) => setYear(v as '2026' | '2025')}
            className="shrink-0 !flex-nowrap [&>button]:px-2"
            options={[
              { value: '2026', label: '2026' },
              { value: '2025', label: '2025' },
            ]}
          />
          {analysisView !== 'staff9' && (
            <SegmentedTabs
              layoutId={`ana-type-${mode}`}
              value={contractType}
              onChange={(v) => setContractType(v as '全部' | '新购' | '续费')}
              className="shrink-0 !flex-nowrap [&>button]:px-2"
              options={[
                { value: '全部', label: '全部' },
                { value: '新购', label: '新购' },
                { value: '续费', label: '续费' },
              ]}
            />
          )}
        </div>

        {analysisView !== 'staff9' && (
          <div className="hidden items-center gap-1.5 md:flex xl:flex-nowrap">
            {brandPicker}
            <button
              type="button"
              disabled={API_MODE === 'remote' && (!remoteRatios || !hasPermission('kpi:manage'))}
              onClick={() => {
                setRatioDraft(activeRatios);
                setRatioOpen(true);
              }}
              className="oa-btn-filter h-8 shrink-0 whitespace-nowrap px-2.5 text-xs"
            >
              <DuoSlidersIcon className="h-3.5 w-3.5" />
              <span>季度比例</span>
            </button>
            <button
              type="button"
              disabled={updating || !flattenedVisibleNodes.length}
              onClick={exportPivotCsv}
              className="oa-btn-export h-8 shrink-0 whitespace-nowrap px-3 text-xs"
            >
              <DuoExportDocIcon className="h-3.5 w-3.5" />
              <span>导出 CSV</span>
            </button>
          </div>
        )}
      </FilterToolbar>
        {updating && <div role="status" aria-label="正在更新分析数据" className="h-0.5 animate-pulse bg-brand-200 motion-reduce:animate-none" />}

      {/* 手机端视图切换 */}
      <div className="px-3 pt-2 md:hidden">
        <SegmentedTabs
          layoutId={`ana-view-m-${mode}`}
          value={analysisView}
          onChange={(v) => setAnalysisView(v as 'matrix' | 'staff9')}
          className="!flex w-full [&_button]:flex-1 [&_button]:justify-center"
          options={[
            { value: 'matrix', label: '透视经营分析' },
            { value: 'staff9', label: '人员业务 9 表' },
          ]}
        />
      </div>

      {analysisView === 'staff9' ? (
        <StaffBusinessReportsPanel year={Number(year)} quarter={quarter} />
      ) : (
      <>
      {/* 顶部四联指标带：原厂视角突出品牌达标数与头部品牌贡献，销售/战略视角突出总额与差额 */}
      {isOriginalMode ? (
        <MetricBand
          cols={4}
          className="pb-1 max-sm:px-3 max-sm:py-2.5 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
        >
          <MetricTile
            label="原厂考核目标总额"
            value={`¥${companyTotal.target.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
            unit="万"
            subLabel={`覆盖 ${visibleBrands.length} 个原厂品牌`}
            icon={<Target className="h-3.5 w-3.5" />}
            tone="brand"
            highlight
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label="原厂实际签约总额"
            value={`¥${companyTotal.actual.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
            unit="万"
            subLabel={`综合达成 ${companyTotal.achievePct.toFixed(1)}%`}
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
            progress={companyTotal.achievePct}
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label="原厂达标品牌"
            value={`${hitVendorCount} / ${visibleBrands.length}`}
            unit="个"
            subLabel="已达成考核目标"
            icon={<Award className="h-3.5 w-3.5" />}
            tone={hitVendorCount > 0 ? 'emerald' : 'amber'}
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label="头部原厂贡献"
            value={topVendor ? `${topVendorShare.toFixed(1)}%` : '—'}
            subLabel={
              topVendor
                ? `${topVendor.label} · ¥${topVendor.actual.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}万`
                : '暂无签约数据'
            }
            icon={<PieChart className="h-3.5 w-3.5" />}
            tone="brand"
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
        </MetricBand>
      ) : (
        <MetricBand
          cols={4}
          className="pb-1 max-sm:px-3 max-sm:py-2.5 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
        >
          <MetricTile
            label={mode === 'strategicTarget' ? '战略产品考核目标' : '考核目标合计'}
            value={`¥${companyTotal.target.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
            unit="万"
            icon={<Target className="h-3.5 w-3.5" />}
            tone="brand"
            highlight
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label={mode === 'strategicTarget' ? '战略产品签约完成' : '实际签约完成'}
            value={`¥${companyTotal.actual.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
            unit="万"
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label="目标差额"
            value={formatSignedCurrency(companyTotal.gap)}
            unit="万"
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            tone={companyTotal.gap >= 0 ? 'emerald' : 'amber'}
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
          <MetricTile
            label="综合达成率"
            value={`${companyTotal.achievePct.toFixed(1)}%`}
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone={companyTotal.achievePct >= 100 ? 'emerald' : 'brand'}
            progress={companyTotal.achievePct}
            className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
          />
        </MetricBand>
      )}

      <div className="space-y-3.5 px-3 py-3 sm:px-4 sm:py-3.5 lg:px-6 lg:py-4">
        {isOriginalMode && !visibleBrands.length ? noBrandResults : isOriginalMode ? (
          <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <SurfaceCard
                title="各原厂目标与达标率"
                icon={<BarChart3 className="h-3.5 w-3.5" />}
                tone="brand"
                className="lg:col-span-7"
              >
                <EChart option={brandBarOption} height={isMobile ? 224 : 216} dotGrid />
              </SurfaceCard>
              <SurfaceCard
                title="原厂签约占比分布"
                icon={<PieChart className="h-3.5 w-3.5" />}
                tone="emerald"
                className="lg:col-span-5"
              >
                <div className="flex min-h-[216px] items-center justify-center py-1">
                  <DonutBreakdown
                    data={vendorDonutData}
                    centerValue={`¥${companyTotal.actual.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}`}
                    centerLabel="原厂实绩(万)"
                    unit="万"
                    layout="auto"
                    ringSize={isMobile ? 120 : 136}
                    activeName={selectedBrands.length === 1 ? selectedBrands[0] : undefined}
                    onSelect={(name) =>
                      setSelectedBrands((prev) => prev.includes(name) ? prev.filter(item => item !== name) : [...prev, name])
                    }
                    className="w-full justify-center"
                  />
                </div>
              </SurfaceCard>
            </div>

            <SurfaceCard
              title="原厂目标达成明细"
              icon={<Award className="h-3.5 w-3.5" />}
              tone="brand"
              noPadding
            >
              {/* 手机端原厂达成卡片流 (<768px) */}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {visibleBrands.map((b) => {
                  const diff = safeRound(b.actual - b.target, 6);
                  const share = safePercent(b.actual, companyTotal.actual, 1);
                  return (
                    <div key={b.key} className="space-y-2 px-3.5 py-3 tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <VendorLogo brand={b.label} size="sm" variant="tile" showName />
                          <span className="text-[11px] text-slate-400">占 {share.toFixed(1)}%</span>
                        </div>
                        <span
                          className={`text-sm font-bold ${getRateColorClass(
                            b.achievePct,
                            b.target > 0
                          )}`}
                        >
                          {b.target > 0 ? `${b.achievePct.toFixed(1)}%` : '—'}
                        </span>
                      </div>
                      <ProgressBar
                        value={Math.min(100, b.achievePct)}
                        showLabel={false}
                        widthClass="w-full"
                        tone={b.achievePct >= 100 ? 'emerald' : b.achievePct >= 80 ? 'brand' : 'amber'}
                      />
                      <div className="grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2 text-[11px]">
                        <div className="min-w-0">
                          <div className="text-[10px] text-slate-400">原厂目标</div>
                          <div className="mt-0.5 truncate font-semibold text-slate-800">
                            ¥{b.target.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}万
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] text-slate-400">实际签约</div>
                          <div className="mt-0.5 truncate font-bold text-slate-900">
                            ¥{b.actual.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}万
                          </div>
                        </div>
                        <div className="min-w-0 text-right">
                          <div className="text-[10px] text-slate-400">差额 / 在途</div>
                          <div
                            className={`mt-0.5 truncate font-semibold ${
                              diff >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                            }`}
                          >
                            {formatSignedCurrency(diff, '万')}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 平板与桌面端表格 (>=768px) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="oa-table w-full min-w-[600px] lg:min-w-[720px] text-xs">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap pl-5 pr-3 py-2">原厂品牌</th>
                      <th className="whitespace-nowrap px-3 py-2 text-right">原厂目标</th>
                      <th className="whitespace-nowrap px-3 py-2 text-right">实际签约</th>
                      <th className="whitespace-nowrap px-3 py-2 text-right">目标差额</th>
                      <th className="hidden whitespace-nowrap px-3 py-2 text-right lg:table-cell">在途商机</th>
                      <th className="hidden whitespace-nowrap px-3 py-2 text-right lg:table-cell">签约占比</th>
                      <th className="whitespace-nowrap pl-3 pr-5 py-2 text-right">原厂达标率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleBrands.map((b) => {
                      const diff = safeRound(b.actual - b.target, 6);
                      const share = safePercent(b.actual, companyTotal.actual, 1);
                      return (
                        <tr key={b.key} className="oa-row">
                          <td className="whitespace-nowrap pl-5 pr-3 py-2.5">
                            <VendorLogo brand={b.label} size="sm" variant="tile" showName />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-700">
                            ¥{b.target.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums text-slate-900">
                            ¥{b.actual.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                          </td>
                          <td
                            className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${
                              diff >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                            }`}
                          >
                            {formatSignedCurrency(diff, '万')}
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-[#1D46B8] lg:table-cell">
                            ¥{b.opp.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-600 lg:table-cell">
                            {share.toFixed(1)}%
                          </td>
                          <td className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              <ProgressBar
                                value={Math.min(100, b.achievePct)}
                                showLabel={false}
                                widthClass="w-16"
                                tone={b.achievePct >= 100 ? 'emerald' : b.achievePct >= 80 ? 'brand' : 'amber'}
                              />
                              <span
                                className={`w-12 text-right font-bold tabular-nums ${getRateColorClass(
                                  b.achievePct,
                                  b.target > 0
                                )}`}
                              >
                                {b.target > 0 ? `${b.achievePct.toFixed(1)}%` : '—'}
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </SurfaceCard>
          </>
        ) : (
          <SurfaceCard
            title={mode === 'strategicTarget' ? '战略品牌目标 · 签约 · 在途商机对比' : '品牌目标与实绩对比'}
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
          >
            <EChart option={brandBarOption} height={isMobile ? 224 : 236} dotGrid empty={!visibleBrands.length} emptyText="暂无品牌对比数据" />
          </SurfaceCard>
        )}

        <FinancialPivotGrid
          title={`${
            isOriginalMode
              ? '各组织原厂目标分解'
              : mode === 'strategicTarget'
              ? '战略产品组织业绩透视'
              : '组织业绩透视'
          }${brandFilter !== '全部品牌' ? ` · ${brandLabel}` : ''}`}
          nodes={pivotRows}
          brands={visibleBrands}
          brandFilterLabel={brandLabel}
          expandedNodes={expandedNodes}
          onToggleNode={(id) =>
            setExpandedNodes((prev) => ({ ...prev, [id]: !prev[id] }))
          }
          onToggleExpandAll={toggleExpandAll}
          layoutIdPrefix={mode}
        />
      </div>

      {/* 季度权重就地调整弹窗 */}
      <Modal
        open={ratioOpen}
        onClose={() => !savingRatio && setRatioOpen(false)}
        title="调整 Q1~Q4 季度权重比例"
        icon={<SlidersHorizontal className="h-4 w-4" />}
        badge={
          <span
            role="status"
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ring-1 ring-inset ${
              ratioValidation.ok
                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                : 'bg-rose-50 text-[#BE123C] ring-rose-200'
            }`}
          >
            {ratioValidation.ok ? (
              <Check className="h-3 w-3" />
            ) : (
              <AlertTriangle className="h-3 w-3" />
            )}
            合计 {ratioValidation.sum}%
          </span>
        }
        footerLeft={
          !ratioValidation.ok ? (
            <button
              type="button"
              disabled={savingRatio}
              onClick={() => {
                const used = ratioDraft.q1 + ratioDraft.q2 + ratioDraft.q3;
                if (used <= 100) {
                  setRatioDraft((prev) => ({ ...prev, q4: Math.round(100 - used) }));
                } else {
                  pushToast('请先调低前三季度的权重', 'warning');
                }
              }}
              className="oa-btn-ghost h-8 text-xs"
            >
              自动补齐 Q4
            </button>
          ) : undefined
        }
        footer={
          <button
            type="button"
            disabled={!ratioValidation.ok || savingRatio}
            onClick={handleApplyRatios}
            className="oa-btn-brand text-xs disabled:cursor-not-allowed disabled:opacity-45"
          >
            {savingRatio ? '应用中...' : '应用并刷新'}
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          {!ratioValidation.ok && <p role="alert" className="text-rose-700">{ratioValidation.message}</p>}
          {(['q1', 'q2', 'q3', 'q4'] as const).map((k) => (
            <div key={k} className="border-b border-[#EDF2F7] pb-3 last:border-b-0 last:pb-0">
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-semibold uppercase text-slate-700">{k} 季度权重</label>
                <span className="font-mono font-bold tabular-nums text-[#2356D8]">
                  {ratioDraft[k]}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={`降低 ${k} 权重`}
                  disabled={savingRatio || ratioDraft[k] <= 0}
                  onClick={() =>
                    setRatioDraft((prev) => ({
                      ...prev,
                      [k]: Math.max(0, prev[k] - 5),
                    }))
                  }
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] text-slate-600 active:scale-95"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  aria-label={`${k.toUpperCase()} 权重滑块`}
                  aria-valuetext={`${ratioDraft[k]}%`}
                  disabled={savingRatio}
                  min={0}
                  max={100}
                  value={ratioDraft[k]}
                  onChange={(e) =>
                    setRatioDraft((prev) => ({
                      ...prev,
                      [k]: Math.max(0, Math.round(Number(e.target.value) || 0)),
                    }))
                  }
                  className="min-w-0 flex-1 accent-[#2356D8]"
                />
                <button
                  type="button"
                  aria-label={`提高 ${k} 权重`}
                  disabled={savingRatio || ratioDraft[k] >= 100}
                  onClick={() =>
                    setRatioDraft((prev) => ({
                      ...prev,
                      [k]: Math.min(100, prev[k] + 5),
                    }))
                  }
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] text-slate-600 active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="number"
                  aria-label={`${k.toUpperCase()} 权重百分比`}
                  disabled={savingRatio}
                  min={0}
                  max={100}
                  value={ratioDraft[k]}
                  onChange={(e) =>
                    setRatioDraft((prev) => ({
                      ...prev,
                      [k]: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))),
                    }))
                  }
                  className="oa-input h-8 w-16 py-0 text-right tabular-nums"
                />
              </div>
            </div>
          ))}
        </div>
      </Modal>
      </>
      )}
    </PageShell>
  );
};
