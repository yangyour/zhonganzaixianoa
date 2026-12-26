import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Layers,
} from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import { BulletBar } from '@/components/ui/DataVizKit';
import { AvatarChip } from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';

export interface OrgPivotCell {
  t: number;
  a: number;
}

export interface OrgBrandCol {
  key: 'huawei' | 'sangfor' | 'ipg' | 'wenting';
  label: string;
}

export interface OrgPivotNode {
  id: string;
  name: string;
  level: 'dept' | 'team' | 'rep';
  roleHint?: string;
  huawei: OrgPivotCell;
  sangfor: OrgPivotCell;
  ipg: OrgPivotCell;
  wenting: OrgPivotCell;
  children?: OrgPivotNode[];
}

type MatrixViewMode = 'heat' | 'bullet' | 'gap';

interface TipState {
  nodeName: string;
  nodeLevel: 'dept' | 'team' | 'rep' | 'total';
  colLabel: string;
  isTotalCol: boolean;
  actual: number;
  target: number;
  sharePct: number | null;
  rect: DOMRect;
}

interface OrgPerformanceMatrixProps {
  title: string;
  nodes: OrgPivotNode[];
  brands: OrgBrandCol[];
  brandFilterLabel?: string;
  expandedNodes: Record<string, boolean>;
  onToggleNode: (id: string) => void;
  onToggleExpandAll: (expand: boolean) => void;
  headerActions?: React.ReactNode;
}

function safeRate(actual: number, target: number): number {
  const a = Number.isFinite(actual) ? Math.max(0, actual) : 0;
  const t = Number.isFinite(target) ? target : 0;
  if (t <= 0) return a > 0 ? 100 : 0;
  return (a / t) * 100;
}

function getAttainmentTone(actual: number, target: number) {
  if (target <= 0 && actual <= 0) {
    return {
      bg: 'bg-transparent',
      pill: 'bg-slate-100 text-slate-400 ring-slate-200/70',
      bar: '#CBD5E1',
      text: 'text-slate-300',
    };
  }
  const pct = safeRate(actual, target);
  if (pct >= 100) {
    return {
      bg: 'bg-emerald-50/75 hover:bg-emerald-50',
      pill: 'bg-emerald-100/90 text-[#0F8A5F] ring-emerald-200/90',
      bar: '#0F8A5F',
      text: 'text-[#0F8A5F]',
    };
  }
  if (pct >= 80) {
    return {
      bg: 'bg-[#EEF3FF]/65 hover:bg-[#EEF3FF]',
      pill: 'bg-[#E0E9FF] text-[#1D46B8] ring-[#C7D8FE]',
      bar: '#2356D8',
      text: 'text-[#1D46B8]',
    };
  }
  if (pct >= 60) {
    return {
      bg: 'bg-amber-50/70 hover:bg-amber-50',
      pill: 'bg-amber-100/85 text-[#B45309] ring-amber-200/90',
      bar: '#D97706',
      text: 'text-[#B45309]',
    };
  }
  return {
    bg: 'bg-rose-50/65 hover:bg-rose-50',
    pill: 'bg-rose-100/85 text-[#BE123C] ring-rose-200/90',
    bar: '#DC2626',
    text: 'text-[#DC2626]',
  };
}

const MatrixHoverTip: React.FC<{ tip: TipState }> = ({ tip }) => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const width = Math.min(240, vw - 24);
  const left = Math.max(
    12,
    Math.min(vw - width - 12, tip.rect.left + tip.rect.width / 2 - width / 2)
  );
  const placeBelow = tip.rect.top < 164;
  const top = placeBelow ? tip.rect.bottom + 8 : tip.rect.top - 8;

  const pct = safeRate(tip.actual, tip.target);
  const gap = tip.actual - tip.target;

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
      className="pointer-events-none rounded-xl border border-[#DCE3EE] bg-white/95 p-3 shadow-[0_14px_34px_rgba(15,23,42,0.13)] backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {!tip.isTotalCol && <VendorLogo brand={tip.colLabel} size="xs" />}
          <span className="truncate text-xs font-semibold text-slate-900">
            {tip.nodeName} · {tip.colLabel}
          </span>
        </div>
        <span
          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums ring-1 ring-inset ${
            pct >= 100
              ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
              : pct >= 80
              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
              : 'bg-amber-50 text-[#B45309] ring-amber-200/80'
          }`}
        >
          {pct.toFixed(1)}%
        </span>
      </div>

      <div className="mt-2 space-y-1.5 text-[11.5px] tabular-nums">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">实际完成</span>
          <span className="font-bold text-slate-900">{tip.actual.toLocaleString('zh-CN')} 万</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">考核目标</span>
          <span className="font-medium text-slate-700">{tip.target.toLocaleString('zh-CN')} 万</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">{gap >= 0 ? '超额完成' : '距离目标'}</span>
          <span className={`font-bold ${gap >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}`}>
            {gap >= 0 ? '+' : ''}
            {gap.toLocaleString('zh-CN')} 万
          </span>
        </div>
        {tip.sharePct !== null && (
          <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-1.5">
            <span className="text-slate-400">占该组织实绩</span>
            <span className="font-semibold text-[#2356D8]">{tip.sharePct.toFixed(1)}%</span>
          </div>
        )}
      </div>
    </motion.div>,
    document.body
  );
};

export const OrgPerformanceMatrix: React.FC<OrgPerformanceMatrixProps> = ({
  title,
  nodes,
  brands,
  brandFilterLabel,
  expandedNodes,
  onToggleNode,
  onToggleExpandAll,
  headerActions,
}) => {
  const { isMobile, isTablet, isTouch } = useViewport();
  const [viewMode, setViewMode] = useState<MatrixViewMode>('heat');
  const [tip, setTip] = useState<TipState | null>(null);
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
    const clear = () => setTip(null);
    window.addEventListener('scroll', clear, true);
    return () => window.removeEventListener('scroll', clear, true);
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
    const walk = (list: OrgPivotNode[]) => {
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

  const gridTemplate = isMobile
    ? `minmax(136px, 148px) minmax(106px, 1fr) repeat(${brands.length}, minmax(100px, 1fr))`
    : isTablet
    ? `minmax(184px, 1.2fr) minmax(126px, 1fr) repeat(${brands.length}, minmax(114px, 1fr))`
    : `minmax(224px, 1.4fr) minmax(144px, 1fr) repeat(${brands.length}, minmax(132px, 1fr))`;

  const companyTotals = useMemo(() => {
    const perBrand: Record<string, OrgPivotCell> = {};
    let totalA = 0;
    let totalT = 0;
    brands.forEach((b) => {
      const t = nodes.reduce((s, n) => s + (n[b.key]?.t || 0), 0);
      const a = nodes.reduce((s, n) => s + (n[b.key]?.a || 0), 0);
      perBrand[b.key] = { t, a };
      totalT += t;
      totalA += a;
    });
    return { total: { t: totalT, a: totalA }, perBrand };
  }, [brands, nodes]);

  const renderMetricCell = (
    cell: OrgPivotCell,
    opts: {
      nodeName: string;
      nodeLevel: 'dept' | 'team' | 'rep' | 'total';
      colLabel: string;
      isTotalCol: boolean;
      rowTotalActual: number;
      emphasize?: boolean;
      isFooter?: boolean;
    }
  ) => {
    const isEmpty = cell.t <= 0 && cell.a <= 0;
    const pct = safeRate(cell.a, cell.t);
    const gap = cell.a - cell.t;
    const tone = getAttainmentTone(cell.a, cell.t);
    const sharePct =
      !opts.isTotalCol && opts.rowTotalActual > 0 ? (cell.a / opts.rowTotalActual) * 100 : null;

    return (
      <div
        onMouseEnter={(e) => {
          if (isEmpty || isTouch) return;
          setTip({
            nodeName: opts.nodeName,
            nodeLevel: opts.nodeLevel,
            colLabel: opts.colLabel,
            isTotalCol: opts.isTotalCol,
            actual: cell.a,
            target: cell.t,
            sharePct,
            rect: e.currentTarget.getBoundingClientRect(),
          });
        }}
        onMouseLeave={() => setTip(null)}
        className={`flex items-center justify-end border-r border-[#F1F5F9] px-2 py-2 sm:px-3 last:border-r-0 transition-colors ${
          opts.isTotalCol
            ? opts.isFooter
              ? 'border-r-[#DCE3EE] bg-[#EAF0FF]'
              : 'border-r-[#E2E8F0] bg-[#F7FAFF]'
            : ''
        }`}
      >
        {isEmpty ? (
          <span className="text-xs tabular-nums text-slate-300">—</span>
        ) : viewMode === 'heat' ? (
          <div
            className={`flex w-full items-center justify-end gap-1 sm:gap-2 rounded-lg px-1.5 py-1.5 sm:px-2.5 text-right tabular-nums transition-colors ${tone.bg}`}
          >
            <span
              className={`text-[11.5px] sm:text-[12.5px] font-bold ${
                opts.emphasize ? 'text-[#1D46B8]' : 'text-slate-900'
              }`}
            >
              {cell.a.toLocaleString('zh-CN')}
            </span>
            <span
              className={`min-w-[34px] sm:min-w-[40px] rounded-full px-1 sm:px-1.5 py-0.5 text-center text-[9.5px] sm:text-[10px] font-semibold leading-none ring-1 ring-inset ${tone.pill}`}
            >
              {pct.toFixed(0)}%
            </span>
          </div>
        ) : viewMode === 'bullet' ? (
          <div className="w-full space-y-1.5 text-right tabular-nums">
            <div className="flex items-baseline justify-end gap-1 text-[11px] sm:text-[11.5px]">
              <span
                className={`font-bold ${opts.emphasize ? 'text-[#2356D8]' : 'text-slate-900'}`}
              >
                {cell.a.toLocaleString('zh-CN')}
              </span>
              <span className="text-[10px] sm:text-[10.5px] text-slate-400">
                / {cell.t.toLocaleString('zh-CN')}
              </span>
            </div>
            <BulletBar value={pct} target={100} color={tone.bar} height={6} />
          </div>
        ) : (
          <div className="flex flex-col items-end text-right tabular-nums">
            <span
              className={`inline-flex rounded-full px-1.5 sm:px-2 py-0.5 text-[10.5px] sm:text-[11px] font-bold ring-1 ring-inset ${
                gap >= 0
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                  : 'bg-rose-50 text-[#DC2626] ring-rose-200/80'
              }`}
            >
              {gap >= 0 ? '+' : ''}
              {gap.toLocaleString('zh-CN')}
            </span>
            <span className="mt-0.5 text-[9.5px] sm:text-[10px] text-slate-400">
              实 {cell.a.toLocaleString('zh-CN')} / 标 {cell.t.toLocaleString('zh-CN')}
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderNodeTree = (node: OrgPivotNode): React.ReactNode => {
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isOpen = Boolean(expandedNodes[node.id]);
    const rowTotal = {
      t: brands.reduce((s, b) => s + (node[b.key]?.t || 0), 0),
      a: brands.reduce((s, b) => s + (node[b.key]?.a || 0), 0),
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
          className={`group/row grid min-h-[44px] border-b border-[#F1F5F9] transition-colors md:min-h-0 ${
            hasChildren ? 'cursor-pointer' : ''
          } ${rowBg}`}
          style={{ gridTemplateColumns: gridTemplate }}
        >
          {/* 组织 / 成员层级左列（吸左固定） */}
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
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition group-hover/row:bg-slate-100 md:h-4 md:w-4">
                <ChevronRight
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                    isOpen
                      ? 'rotate-90 text-[#2356D8]'
                      : 'text-slate-400 group-hover/row:text-slate-700'
                  }`}
                />
              </span>
            ) : (
              <AvatarChip name={node.name} size="sm" />
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  title={node.name}
                  className={`truncate ${
                    node.level === 'dept'
                      ? 'text-[12.5px] font-bold text-slate-900'
                      : node.level === 'team'
                      ? 'text-xs font-semibold text-slate-800'
                      : 'text-xs font-medium text-slate-700 group-hover/row:text-[#1D46B8]'
                  }`}
                >
                  {node.name}
                </span>
                {hasChildren && node.children && (
                  <span className="shrink-0 rounded-full bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-slate-500">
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

          {/* 总业绩小计列 */}
          {renderMetricCell(rowTotal, {
            nodeName: node.name,
            nodeLevel: node.level,
            colLabel:
              brandFilterLabel && brandFilterLabel !== '全部品牌'
                ? `${brandFilterLabel}小计`
                : '总业绩',
            isTotalCol: true,
            rowTotalActual: rowTotal.a,
            emphasize: node.level === 'dept',
          })}

          {/* 各品牌列 */}
          {brands.map((b) => (
            <React.Fragment key={b.key}>
              {renderMetricCell(node[b.key] || { t: 0, a: 0 }, {
                nodeName: node.name,
                nodeLevel: node.level,
                colLabel: b.label,
                isTotalCol: false,
                rowTotalActual: rowTotal.a,
              })}
            </React.Fragment>
          ))}
        </div>

        {/* 子层级平滑折叠展开 */}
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
      {/* 矩阵顶栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E2E8F0] bg-[#FAFBFD] px-3.5 py-2.5 sm:px-5 sm:py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]">
            <Layers className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-[13px] font-semibold text-slate-900 sm:text-[13.5px]">{title}</h2>
          <span className="hidden rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-500 sm:inline-flex">
            万元 · 部门 / 小组 / 个人
          </span>
          {scrollHints.right && (
            <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10px] font-medium text-[#1D46B8] md:hidden">
              左右滑看品牌 →
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {viewMode === 'heat' && (
            <div className="hidden items-center gap-2 text-[10.5px] text-slate-500 xl:flex">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-100 ring-1 ring-emerald-300" />
                ≥100%
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-[#E0E9FF] ring-1 ring-[#9BB8FD]" />
                80–99%
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-amber-100 ring-1 ring-amber-300" />
                60–79%
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-rose-100 ring-1 ring-rose-300" />
                &lt;60%
              </span>
            </div>
          )}

          {/* 网格视图切换 */}
          <div className="inline-flex items-center rounded-lg bg-[#EEF2F7] p-0.5 text-[11px]">
            {(
              [
                { value: 'heat', label: '热力达成' },
                { value: 'bullet', label: '实绩对比' },
                { value: 'gap', label: '目标缺口' },
              ] as const
            ).map((opt) => {
              const active = viewMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setViewMode(opt.value)}
                  className={`relative rounded-[6px] px-2.5 py-1 transition ${
                    active
                      ? 'font-semibold text-[#1D46B8]'
                      : 'font-medium text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="org-matrix-mode"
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
              onClick={() => onToggleExpandAll(!isAllExpanded)}
              className="inline-flex h-8 sm:h-7 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 sm:px-2 text-[11px] font-medium text-slate-600 transition hover:border-[#BAC6D8] hover:bg-[#F8FAFC] hover:text-slate-900"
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

          {headerActions}
        </div>
      </div>

      {/* 金融报表级滚动网格：吸顶表头 + 吸左组织列 + 吸底全司合计行 + 右缘滑出渐变提示 */}
      <div className="relative">
        {scrollHints.right && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-30 w-7 bg-gradient-to-l from-white via-white/75 to-transparent"
          />
        )}
      <div
        ref={scrollRef}
        className="max-h-[540px] overflow-auto"
        onScroll={() => {
          setTip(null);
          syncScrollHints();
        }}
        onMouseLeave={() => setTip(null)}
      >
        <div className="min-w-fit w-full">
          {/* 吸顶表头（商务蓝铂冷灰，零高饱和黄蓝拼色） */}
          <div
            className="sticky top-0 z-30 grid border-b border-[#CBD5E1] bg-[#F3F6FA] text-[11px] sm:text-[11.5px] font-semibold text-slate-600 shadow-[0_1px_0_rgba(203,213,225,0.7)]"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            <div
              className={`sticky left-0 z-40 flex items-center border-r border-[#DCE3EE] bg-[#F3F6FA] px-3 py-2.5 text-slate-700 md:px-4 ${
                scrollHints.left ? 'shadow-[4px_0_10px_-4px_rgba(15,23,42,0.12)]' : ''
              }`}
            >
              组织 / 业务员
            </div>
            <div className="flex items-center justify-end border-r border-[#DCE3EE] bg-[#EEF3FF] px-2 py-2.5 text-[#1D46B8] sm:px-3">
              {brandFilterLabel && brandFilterLabel !== '全部品牌'
                ? `${brandFilterLabel}小计`
                : '全品牌合计'}
            </div>
            {brands.map((b) => (
              <div
                key={b.key}
                className="flex items-center justify-end gap-1 sm:gap-1.5 border-r border-[#E2E8F0] px-2 py-2.5 sm:px-3 last:border-r-0"
              >
                <VendorLogo brand={b.label} size="xs" />
                <span className="truncate">{b.label}</span>
              </div>
            ))}
          </div>

          {/* 部门 → 小组 → 个人三级折叠树体 */}
          {nodes.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              当前筛选条件下暂无业绩数据
            </div>
          ) : (
            nodes.map((dept) => renderNodeTree(dept))
          )}

          {/* 吸底全公司合计行 */}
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
                  {safeRate(companyTotals.total.a, companyTotals.total.t).toFixed(1)}%
                </span>
              </div>
              {renderMetricCell(companyTotals.total, {
                nodeName: '全公司',
                nodeLevel: 'total',
                colLabel: '全品牌合计',
                isTotalCol: true,
                rowTotalActual: companyTotals.total.a,
                emphasize: true,
                isFooter: true,
              })}
              {brands.map((b) => (
                <React.Fragment key={b.key}>
                  {renderMetricCell(companyTotals.perBrand[b.key] || { t: 0, a: 0 }, {
                    nodeName: '全公司',
                    nodeLevel: 'total',
                    colLabel: b.label,
                    isTotalCol: false,
                    rowTotalActual: companyTotals.total.a,
                    isFooter: true,
                  })}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      </div>
      </div>

      <AnimatePresence>{tip && <MatrixHoverTip tip={tip} />}</AnimatePresence>
    </section>
  );
};
