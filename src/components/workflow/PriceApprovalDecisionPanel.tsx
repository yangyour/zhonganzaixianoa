import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  FileImage,
  Gift,
  Lock,
  Percent,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
} from 'lucide-react';
import { useViewport } from '@/hooks/useViewport';
import { StatusBadge } from '@/components/common/StatusBadge';
import { isKnownVendor, VendorLogo } from '@/components/common/VendorLogo';
import { PriceVoucherCell } from '@/components/crm/PriceVoucher';
import { TrueMarginWaterfallCard } from '@/components/commerce/TrueMarginWaterfallCard';
import { Modal } from '@/components/common/Modal';
import {
  DEFAULT_MARGIN_REDLINE,
  buildDefaultPriceDecisionBundle,
  calculatePriceFinancials,
  summarizePriceApprovals,
  type BackendCalculatedBasis,
  type PriceTaxMode,
} from '@/services/api/pricing.api';
import { API_MODE } from '@/services/http';
import {
  diffCalendarDays,
  fetchHistoricalPriceAnchors,
  resolvePriceAnchor,
  type HistoricalPriceAnchor,
} from '@/services/api/salesUpgrade.api';
import { getTodayStr } from '@/utils/date';
import type { EquipmentLineItem, PriceApprovalFinancials, PurchasePaymentLine } from '@/types/oa';

export { calculatePriceFinancials, summarizePriceApprovals, DEFAULT_MARGIN_REDLINE };

export interface PriceApprovalDecisionPanelProps {
  docNo: string;
  contractId?: string;
  projectId?: string;
  customerName: string;
  projectName: string;
  brand?: string;
  salesAmount: number;
  purchaseAmount?: number;
  marginRate?: number;
  salesDiscountRate?: number;
  purchaseDiscountRate?: number;
  expenseEstimate?: number;
  redlineRate?: number;
  financials?: PriceApprovalFinancials;
  items?: EquipmentLineItem[];
  backendIncl?: BackendCalculatedBasis;
  backendExcl?: BackendCalculatedBasis;
  masked?: boolean;
  compact?: boolean;
  hideTrueMargin?: boolean;
  onTaxModeChange?: (mode: PriceTaxMode) => void;
}

function formatWan(amount: number): string {
  if (Math.abs(amount) < 10000) return formatCurrency(amount);
  const sign = amount < 0 ? '-' : '';
  return `${sign}¥${(Math.abs(amount) / 10000).toFixed(2)}万`;
}

function formatCurrency(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}¥${Math.abs(amount).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
}

type VoucherDateAwareLine = PurchasePaymentLine & {
  validUntil?: string;
  voucher?: { validUntil?: string };
};

function resolveVoucherValidUntil(line: PurchasePaymentLine, index: number): string | undefined {
  const typed = line as VoucherDateAwareLine;
  const explicit = typed.validUntil || typed.voucher?.validUntil;
  if (explicit) return explicit.slice(0, 10);
  if (API_MODE === 'remote') return undefined;
  const today = getTodayStr();
  const [y, m, d] = today.split('-').map(Number);
  const offsetDays = line.isSpecialPurchase ? (index % 2 === 0 ? 4 : 16) : 28;
  return getTodayStr(new Date(y, (m || 1) - 1, (d || 1) + offsetDays));
}

export const PriceApprovalDecisionPanel: React.FC<PriceApprovalDecisionPanelProps> = (props) => {
  const { isMobile } = useViewport();
  const [taxMode, setTaxMode] = useState<PriceTaxMode>('incl');
  const [previewTarget, setPreviewTarget] = useState<{ line: PurchasePaymentLine; index: number } | null>(null);
  const [itemsOpen, setItemsOpen] = useState<boolean>(() => !isMobile);
  const [purchaseOpen, setPurchaseOpen] = useState<boolean>(() => !isMobile);
  const itemsSectionRef = useRef<HTMLDivElement>(null);
  const purchaseSectionRef = useRef<HTMLDivElement>(null);

  const toggleItemsOpen = () => setItemsOpen((prev) => !prev);
  const togglePurchaseOpen = () => setPurchaseOpen((prev) => !prev);
  const revealSection = (section: HTMLDivElement | null) => {
    if (!isMobile || !section) return;
    section.scrollIntoView({
      block: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };
  const [uploadedVouchers, setUploadedVouchers] = useState<
    Record<string, { name: string; previewUrl?: string }>
  >({});
  const [priceAnchors, setPriceAnchors] = useState<Record<string, HistoricalPriceAnchor>>({});
  const masked = props.masked || (API_MODE === 'remote' && !props.backendIncl);
  const showLineCosts = !masked && (API_MODE !== 'remote' || Boolean(props.items?.every(it => Number.isFinite(it.costPrice))));

  const bundle = useMemo(
    () =>
      buildDefaultPriceDecisionBundle({
        docNo: props.docNo,
        projectName: props.projectName,
        brand: props.brand,
        salesAmount: props.salesAmount,
        purchaseAmount: props.purchaseAmount,
        marginRate: props.marginRate,
        salesDiscountRate: props.salesDiscountRate,
        purchaseDiscountRate: props.purchaseDiscountRate,
        expenseEstimate: props.expenseEstimate,
        redlineRate: props.redlineRate,
        financials: props.financials,
        items: props.items,
      }),
    [
      props.docNo,
      props.projectName,
      props.brand,
      props.salesAmount,
      props.purchaseAmount,
      props.marginRate,
      props.salesDiscountRate,
      props.purchaseDiscountRate,
      props.expenseEstimate,
      props.redlineRate,
      props.financials,
      props.items,
    ]
  );

  // 切换单据时重置口径与凭证；端型切换时同步默认折叠态（手机端折叠明细、平板/桌面展开）
  useEffect(() => {
    setTaxMode('incl');
    setPreviewTarget(null);
    setUploadedVouchers({});
  }, [props.docNo]);

  useEffect(() => {
    setItemsOpen(!isMobile);
    setPurchaseOpen(!isMobile);
  }, [isMobile, props.docNo]);

  const localCalc = useMemo(
    () =>
      calculatePriceFinancials(
        bundle.items,
        bundle.purchaseLines,
        bundle.expenseEstimate,
        bundle.redlineRate,
        { taxMode }
      ),
    [bundle, taxMode]
  );

  const handleTaxModeSwitch = (nextMode: PriceTaxMode) => {
    if (nextMode === taxMode) return;
    setTaxMode(nextMode);
    props.onTaxModeChange?.(nextMode);
  };

  const activeBackend = taxMode === 'excl' ? props.backendExcl : props.backendIncl;

  const calc = useMemo(() => {
    if (!activeBackend) return localCalc;
    const waterfallBase = Math.max(
      activeBackend.salesAmount,
      activeBackend.purchaseTotalAmount + activeBackend.estimatedExpenseAmount,
      1
    );
    const purchaseSharePct = Math.min(
      100,
      Math.max(0, Math.round((activeBackend.purchaseTotalAmount / waterfallBase) * 100))
    );
    const expenseSharePct = Math.min(
      100 - purchaseSharePct,
      Math.max(0, Math.round((activeBackend.estimatedExpenseAmount / waterfallBase) * 100))
    );
    const profitSharePct =
      activeBackend.grossProfitAmount > 0
        ? Math.max(0, 100 - purchaseSharePct - expenseSharePct)
        : 0;
    const salesDiscountRate = props.financials?.salesDiscountRate ?? props.salesDiscountRate ?? localCalc.salesDiscountRate;
    const avgPurchaseDiscountRate =
      props.financials?.avgPurchaseDiscountRate ?? props.purchaseDiscountRate ?? localCalc.avgPurchaseDiscountRate;

    return {
      ...localCalc,
      salesAmount: activeBackend.salesAmount,
      purchaseTotalAmount: activeBackend.purchaseTotalAmount,
      estimatedExpenseAmount: activeBackend.estimatedExpenseAmount,
      grossProfitAmount: activeBackend.grossProfitAmount,
      grossMarginRate: activeBackend.grossMarginRate,
      companyMarginRedline: activeBackend.companyMarginRedline,
      marginRedlineDiff: activeBackend.marginRedlineDiff,
      strategicSalesAmount: activeBackend.strategicSalesAmount,
      strategicProductRatio: activeBackend.strategicProductRatio,
      isHealthy: activeBackend.salesAmount > 0 && !activeBackend.belowRedline,
      requiresExecutiveApproval: activeBackend.belowRedline,
      isSpecialPrice: ((props.backendIncl?.isSpecial ?? activeBackend.isSpecial) ? '特价单' : '正价单') as '特价单' | '正价单',
      salesDiscountRate,
      avgPurchaseDiscountRate,
      discountSpread: Math.round((salesDiscountRate - avgPurchaseDiscountRate) * 10) / 10,
      purchaseSharePct,
      expenseSharePct,
      profitSharePct,
    };
  }, [activeBackend, localCalc, props.backendIncl, props.financials, props.salesDiscountRate, props.purchaseDiscountRate]);

  const { meta } = bundle;
  const redlineMarkerPct = Math.min(
    92,
    Math.max(12, Math.round((calc.companyMarginRedline / 40) * 100))
  );
  const marginBarPct = Math.min(
    100,
    Math.max(0, Math.round((Math.max(0, calc.grossMarginRate) / 40) * 100))
  );
  const taxBasisLabel = taxMode === 'incl' ? '含税' : '不含税';
  const hasSalesCycle = Boolean(meta.salesPaymentCycle && meta.salesPaymentCycle !== '—' && meta.salesPaymentCycle !== '-');
  const hasPurchaseCycle = Boolean(calc.primaryPurchaseCycle && calc.primaryPurchaseCycle !== '—' && calc.primaryPurchaseCycle !== '-');

  const anchorQueryItems = useMemo(
    () =>
      calc.lineResults.map((line) => ({
        brand: line.item.brand || '',
        model: line.item.model || '',
        productName: line.item.productName || '',
      })),
    [calc.lineResults]
  );

  useEffect(() => {
    if (masked || anchorQueryItems.length === 0) {
      setPriceAnchors({});
      return;
    }
    const controller = new AbortController();
    void fetchHistoricalPriceAnchors(anchorQueryItems, controller.signal).then((anchors) => {
      if (!controller.signal.aborted) setPriceAnchors(anchors);
    });
    return () => controller.abort();
  }, [masked, anchorQueryItems]);

  const getLineAnchorInfo = (line: (typeof calc.lineResults)[number]) => {
    if (masked) {
      return { anchor: undefined, belowFloorPct: 0, avgDeviationPct: null as number | null };
    }
    const anchor = resolvePriceAnchor(priceAnchors, {
      brand: line.item.brand || '',
      model: line.item.model || '',
      productName: line.item.productName || '',
    });
    if (!anchor || line.isGift || line.salesUnitPrice <= 0) {
      return { anchor, belowFloorPct: 0, avgDeviationPct: null as number | null };
    }
    const belowFloorPct =
      anchor.minUnitPrice > 0 && line.salesUnitPrice < anchor.minUnitPrice
        ? Math.round(((anchor.minUnitPrice - line.salesUnitPrice) / anchor.minUnitPrice) * 1000) / 10
        : 0;
    const avgDeviationPct =
      anchor.avgUnitPrice > 0
        ? Math.round(((line.salesUnitPrice - anchor.avgUnitPrice) / anchor.avgUnitPrice) * 1000) / 10
        : null;
    return { anchor, belowFloorPct, avgDeviationPct };
  };

  const belowFloorCount = useMemo(() => {
    if (masked) return 0;
    return calc.lineResults.reduce((acc, line) => {
      const anchor = resolvePriceAnchor(priceAnchors, {
        brand: line.item.brand || '',
        model: line.item.model || '',
        productName: line.item.productName || '',
      });
      if (!anchor || line.isGift || line.salesUnitPrice <= 0 || anchor.minUnitPrice <= 0) return acc;
      return line.salesUnitPrice < anchor.minUnitPrice ? acc + 1 : acc;
    }, 0);
  }, [masked, calc.lineResults, priceAnchors]);

  const voucherExpiryStats = useMemo(() => {
    if (masked) return { expiredCount: 0, expiringSoonCount: 0 };
    let expiredCount = 0;
    let expiringSoonCount = 0;
    bundle.purchaseLines.forEach((pl, idx) => {
      const validUntil = resolveVoucherValidUntil(pl, idx);
      const daysLeft = validUntil ? diffCalendarDays(validUntil) : null;
      if (daysLeft === null) return;
      if (daysLeft < 0) expiredCount += 1;
      else if (daysLeft <= 7) expiringSoonCount += 1;
    });
    return { expiredCount, expiringSoonCount };
  }, [masked, bundle.purchaseLines]);

  return (
    <div className="space-y-3 text-xs sm:space-y-4">
      {/* 顶部单行口径与关键商务标签条 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#EDF2F7] pb-2 sm:gap-2 sm:pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {!masked && <StatusBadge value={calc.isSpecialPrice} />}
          {(!masked || props.financials) && <StatusBadge value={meta.serviceType} />}
          {(!masked || props.financials) && (
            <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8]">
              {meta.projectType}
            </span>
          )}
          {(meta.customerTier || meta.customerPaymentHabit) && (
            <span className="text-[11px] text-slate-500">
              {[meta.customerTier, meta.customerPaymentHabit].filter(Boolean).join(' · ')}
            </span>
          )}
          {showLineCosts && calc.giftCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200">
              <Gift className="h-3 w-3" />
              赠品 {calc.giftCount} 项 · 成本 {formatWan(calc.giftCostAmount)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div role="group" aria-label="金额口径" className="inline-flex rounded-lg bg-[#E9EFF7] p-0.5 text-[11px]">
            <button
              type="button"
              aria-pressed={taxMode === 'incl'}
              onClick={() => handleTaxModeSwitch('incl')}
              className={`min-h-9 whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition sm:min-h-7 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
                taxMode === 'incl'
                  ? 'bg-white text-[#2356D8] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              含税口径
            </button>
            <button
              type="button"
              disabled={API_MODE === 'remote' && (!props.backendExcl || masked)}
              aria-pressed={taxMode === 'excl'}
              title={API_MODE === 'remote' && (!props.backendExcl || masked) ? '暂无可用的不含税金额' : undefined}
              onClick={() => handleTaxModeSwitch('excl')}
              className={`disabled:cursor-not-allowed disabled:opacity-50 min-h-9 whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition sm:min-h-7 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 disabled:cursor-not-allowed disabled:opacity-45 ${
                taxMode === 'excl'
                  ? 'bg-white text-[#2356D8] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              不含税口径
            </button>
          </div>
        </div>
      </div>

      {masked ? (
        <div className="flex flex-wrap items-center gap-2 justify-between rounded-xl border border-[#E2E8F0] bg-white px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <Lock className="h-4 w-4" />
            </span>
            <div>
              <div className="font-semibold text-slate-800">采购底价与净毛利已按权限隐藏</div>
              <div className="mt-0.5 text-[11.5px] tabular-nums text-slate-500">
                当前{taxBasisLabel}销售额 {formatCurrency(masked ? props.salesAmount : calc.salesAmount)}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* 管理层首屏四联损益决策卡（统一单层白卡四格带 + 呼吸留白，口径切换柔滑过渡） */}
          <motion.div
            key={taxMode}
            initial={{ opacity: 0.72, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white grid grid-cols-2 divide-x divide-y divide-[#EDF2F7] ${
              props.compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-4 xl:divide-y-0'
            }`}
          >
            {/* 卡 1：净赚毛利额 */}
            <div
              className={`min-w-0 p-3 sm:p-3.5 ${
                calc.isHealthy ? 'bg-emerald-50/25' : 'bg-rose-50/45'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-semibold text-slate-700 sm:text-xs">
                  <TrendingUp className="hidden h-3.5 w-3.5 shrink-0 text-[#0F8A5F] sm:inline-block" />
                  <span className="truncate">净赚毛利额</span>
                </span>
                <span className="hidden shrink-0 items-center whitespace-nowrap rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-[#DCE7FE] sm:inline-flex">
                  战略 {calc.strategicProductRatio.toFixed(1)}%
                </span>
              </div>
              <div
                className={`mt-1.5 truncate text-[18px] font-bold tracking-tight tabular-nums sm:mt-2 sm:text-2xl ${
                  calc.grossProfitAmount >= 0 && calc.isHealthy
                    ? 'text-[#0F8A5F]'
                    : 'text-[#DC2626]'
                }`}
              >
                {formatWan(calc.grossProfitAmount)}
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-black/5 pt-1.5 text-[10.5px] tabular-nums text-slate-600 sm:mt-2 sm:pt-2 sm:text-[11px]">
                <span className="truncate sm:hidden">
                  战略 {calc.strategicProductRatio.toFixed(1)}%
                </span>
                <span className="hidden whitespace-nowrap sm:inline">
                  {taxBasisLabel} {formatCurrency(calc.grossProfitAmount)}
                </span>
                {showLineCosts && calc.giftCostAmount > 0 ? (
                  <span className="shrink-0 truncate font-medium text-[#B45309]">
                    赠品 -{formatWan(calc.giftCostAmount)}
                  </span>
                ) : (
                  <span className="hidden whitespace-nowrap text-slate-500 sm:inline">
                    战略 {formatWan(calc.strategicSalesAmount)}
                  </span>
                )}
              </div>
            </div>

            {/* 卡 2：综合毛利率 vs 公司红线预警 */}
            <div
              className={`min-w-0 p-3 sm:p-3.5 ${
                calc.isHealthy ? 'bg-white' : 'bg-rose-50/35'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-[11px] font-semibold text-slate-700 sm:text-xs">
                  综合毛利率
                </span>
                <span
                  className={`inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums sm:gap-1 sm:px-2 sm:text-[10.5px] ${
                    calc.isHealthy
                      ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                      : 'bg-[#DC2626] text-white'
                  }`}
                >
                  {calc.isHealthy ? (
                    <CheckCircle2 className="hidden h-3 w-3 shrink-0 sm:inline-block" />
                  ) : (
                    <ShieldAlert className="h-2.5 w-2.5 shrink-0 sm:h-3 sm:w-3" />
                  )}
                  {calc.isHealthy
                    ? `+${calc.marginRedlineDiff.toFixed(1)}%`
                    : `${calc.marginRedlineDiff.toFixed(1)}%`}
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-1 tabular-nums sm:mt-2 sm:gap-2">
                <span
                  className={`text-[18px] font-bold tracking-tight sm:text-2xl ${
                    calc.isHealthy ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                  }`}
                >
                  {calc.grossMarginRate.toFixed(1)}%
                </span>
                <span className="whitespace-nowrap text-[10.5px] font-medium text-slate-500 sm:text-[11px]">
                  红线 {calc.companyMarginRedline.toFixed(0)}%
                </span>
              </div>
              {/* 红线对照进度轨 */}
              <div className="relative mt-2 h-2 w-full rounded-full bg-[#EDF2F7] sm:mt-2.5">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    calc.isHealthy ? 'bg-[#0F8A5F]' : 'bg-[#DC2626]'
                  }`}
                  style={{ width: `${marginBarPct}%` }}
                />
                <span
                  className="absolute -top-0.5 h-3 w-[2px] rounded-full bg-slate-800"
                  style={{ left: `${redlineMarkerPct}%` }}
                  title={`公司红线 ${calc.companyMarginRedline}%`}
                />
              </div>
            </div>

            {/* 卡 3：销售额 vs 采购成本 + 报销瀑布 */}
            <div className="min-w-0 bg-white p-3 sm:p-3.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-semibold text-slate-700 sm:text-xs">
                  <Wallet className="hidden h-3.5 w-3.5 shrink-0 text-[#2356D8] sm:inline-block" />
                  <span className="truncate sm:hidden">成本瀑布</span>
                  <span className="hidden truncate sm:inline">收支成本瀑布</span>
                </span>
                <span className="shrink-0 whitespace-nowrap text-[11.5px] font-bold tabular-nums text-[#2356D8] sm:text-xs">
                  {formatWan(calc.salesAmount)}
                </span>
              </div>
              <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-[#EDF2F7] sm:mt-3 sm:h-2.5">
                <div
                  className="bg-slate-600 transition-all duration-300"
                  style={{ width: `${calc.purchaseSharePct}%` }}
                  title={`采购成本 ${calc.purchaseSharePct}%`}
                />
                <div
                  className="bg-[#D97706] transition-all duration-300"
                  style={{ width: `${calc.expenseSharePct}%` }}
                  title={`预估费用 ${calc.expenseSharePct}%`}
                />
                <div
                  className={`transition-all duration-300 ${
                    calc.isHealthy ? 'bg-[#0F8A5F]' : 'bg-[#DC2626]'
                  }`}
                  style={{ width: `${calc.profitSharePct}%` }}
                  title={`净毛利 ${calc.profitSharePct}%`}
                />
              </div>
              {/* 手机端 2 列精炼读数，标明采购与含费总占比 */}
              <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-[#EDF2F7] pt-1.5 text-[10.5px] tabular-nums sm:hidden">
                <div className="min-w-0">
                  <div className="text-slate-400">采购成本</div>
                  <div className="truncate font-semibold text-slate-800">
                    {formatWan(calc.purchaseTotalAmount)}
                  </div>
                </div>
                <div className="min-w-0 text-right">
                  <div className="text-slate-400">
                    {calc.estimatedExpenseAmount > 0 ? '含费成本' : '成本占比'}
                  </div>
                  <div className="font-semibold text-slate-800">
                    {Math.min(100, calc.purchaseSharePct + calc.expenseSharePct)}%
                  </div>
                </div>
              </div>
              <div className="mt-2.5 hidden grid-cols-3 gap-1 border-t border-[#EDF2F7] pt-2 text-[10.5px] tabular-nums sm:grid">
                <div>
                  <div className="whitespace-nowrap text-slate-400">采购成本</div>
                  <div className="whitespace-nowrap font-semibold text-slate-800">
                    {formatWan(calc.purchaseTotalAmount)}
                  </div>
                </div>
                <div>
                  <div className="whitespace-nowrap text-slate-400">预估报销</div>
                  <div className="whitespace-nowrap font-semibold text-[#B45309]">
                    {formatWan(calc.estimatedExpenseAmount)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="whitespace-nowrap text-slate-400">成本占比</div>
                  <div className="whitespace-nowrap font-semibold text-slate-800">
                    {Math.min(100, calc.purchaseSharePct + calc.expenseSharePct)}%
                  </div>
                </div>
              </div>
            </div>

            {/* 卡 4：对客折扣 vs 原厂折扣 & 账期对照 */}
            <div
              className={`min-w-0 p-3 sm:p-3.5 ${
                Number.isFinite(calc.discountSpread) && calc.discountSpread < 0
                  ? 'bg-amber-50/35'
                  : 'bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-semibold text-slate-700 sm:text-xs">
                  <Percent className="hidden h-3.5 w-3.5 shrink-0 text-[#4338CA] sm:inline-block" />
                  <span className="truncate sm:hidden">双折扣</span>
                  <span className="hidden truncate sm:inline">双折扣与账期</span>
                </span>
                <span
                  className={`shrink-0 whitespace-nowrap rounded px-1 py-0.5 font-mono text-[10.5px] font-bold tabular-nums sm:text-[11px] ${
                    calc.discountSpread >= 0
                      ? 'text-[#0F8A5F]'
                      : 'bg-rose-100 text-[#DC2626]'
                  }`}
                >
                  {Number.isFinite(calc.discountSpread) && (
                    <>
                      {calc.discountSpread >= 0
                        ? `+${calc.discountSpread.toFixed(1)}`
                        : calc.discountSpread.toFixed(1)}
                      pt
                    </>
                  )}
                </span>
              </div>
              <div className="mt-1.5 grid grid-cols-2 divide-x divide-[#EDF2F7] tabular-nums sm:mt-2">
                <div className="min-w-0 pr-1.5 sm:pr-2">
                  <div className="whitespace-nowrap text-[10px] text-slate-400 sm:text-[10.5px]">对客折扣</div>
                  <div className="truncate text-[14px] font-bold text-slate-900 sm:text-base">
                    {Number.isFinite(calc.salesDiscountRate) ? calc.salesDiscountRate.toFixed(1) + '%' : '—'}
                  </div>
                </div>
                <div className="min-w-0 pl-2 sm:pl-2.5">
                  <div className="whitespace-nowrap text-[10px] text-slate-400 sm:text-[10.5px]">原厂折扣</div>
                  <div className="truncate text-[14px] font-bold text-[#1D46B8] sm:text-base">
                    {Number.isFinite(calc.avgPurchaseDiscountRate) ? calc.avgPurchaseDiscountRate.toFixed(1) + '%' : '—'}
                  </div>
                </div>
              </div>
              {(hasSalesCycle || hasPurchaseCycle) && (
                <div className="mt-1.5 space-y-0.5 border-t border-[#EDF2F7] pt-1.5 text-[10px] leading-snug sm:mt-2 sm:space-y-1 sm:pt-2 sm:text-[10.5px]">
                  {hasSalesCycle && (
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="shrink-0 whitespace-nowrap text-slate-400">收款</span>
                      <span
                        className="min-w-0 truncate font-medium text-slate-700"
                        title={meta.salesPaymentCycle}
                      >
                        {meta.salesPaymentCycle}
                      </span>
                    </div>
                  )}
                  {hasPurchaseCycle && (
                    <div className="hidden items-center justify-between gap-2 sm:flex">
                      <span className="shrink-0 whitespace-nowrap text-slate-400">付款</span>
                      <span
                        className="min-w-0 truncate font-medium text-slate-600"
                        title={calc.primaryPurchaseCycle}
                      >
                        {calc.primaryPurchaseCycle}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>

          {(!calc.isHealthy ||
            (Number.isFinite(calc.discountSpread) && calc.discountSpread < 0) ||
            belowFloorCount > 0 ||
            voucherExpiryStats.expiredCount > 0 ||
            voucherExpiryStats.expiringSoonCount > 0) && (
            <div className="space-y-1.5">
              {!calc.isHealthy && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200/90 bg-rose-50/80 px-3 py-2 text-[11.5px] leading-relaxed text-rose-800 sm:items-center sm:px-3.5 sm:text-xs">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626] sm:mt-0" />
                  <span className="tabular-nums">
                    {taxBasisLabel}综合毛利率 <strong>{calc.grossMarginRate.toFixed(1)}%</strong> 低于公司红线{' '}
                    <strong>{calc.companyMarginRedline.toFixed(1)}%</strong>，需总经理终审并核验原厂特价批复。
                  </span>
                </div>
              )}
              {Number.isFinite(calc.discountSpread) && calc.discountSpread < 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200/90 bg-amber-50/80 px-3 py-2 text-[11.5px] leading-relaxed text-amber-900 sm:items-center sm:px-3.5 sm:text-xs">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706] sm:mt-0" />
                  <span className="tabular-nums">
                    对客折扣低于原厂采购折扣 <strong>{Math.abs(calc.discountSpread).toFixed(1)}pt</strong>，存在折扣倒挂，请复核单品底价。
                  </span>
                </div>
              )}
              {belowFloorCount > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200/80 bg-rose-50/60 px-3 py-2 text-[11.5px] leading-relaxed text-rose-800 sm:items-center sm:px-3.5 sm:text-xs">
                  <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626] sm:mt-0" />
                  <span className="tabular-nums">
                    有 <strong>{belowFloorCount}</strong> 项产品报价低于近 12 月历史成交底价，请结合下方偏离度重点核定。
                  </span>
                </div>
              )}
              {(voucherExpiryStats.expiredCount > 0 || voucherExpiryStats.expiringSoonCount > 0) && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200/80 bg-amber-50/65 px-3 py-2 text-[11.5px] leading-relaxed text-amber-900 sm:items-center sm:px-3.5 sm:text-xs">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706] sm:mt-0" />
                  <span className="tabular-nums">
                    原厂特价批文提醒：
                    {voucherExpiryStats.expiredCount > 0 && (
                      <strong className="text-[#DC2626]">
                        {voucherExpiryStats.expiredCount} 份已过期
                      </strong>
                    )}
                    {voucherExpiryStats.expiredCount > 0 && voucherExpiryStats.expiringSoonCount > 0 && '，'}
                    {voucherExpiryStats.expiringSoonCount > 0 && (
                      <strong>{voucherExpiryStats.expiringSoonCount} 份 7 天内到期</strong>
                    )}
                    ，请确认签约节点或申请原厂延期。
                  </span>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {!props.hideTrueMargin && (
        <TrueMarginWaterfallCard
          targetType={props.contractId ? 'contract' : 'project'}
          targetId={props.contractId || props.projectId || props.docNo}
          redlinePct={calc.companyMarginRedline}
          hints={{
            salesAmount: props.salesAmount,
            purchaseAmount: props.purchaseAmount,
            marginRate: props.marginRate,
            expenseEstimate: props.expenseEstimate,
            masked,
          }}
          compact={props.compact}
        />
      )}

      {meta.applyReason && (
        <div className="flex gap-3 rounded-r-lg border-l-2 border-[#C7D8FE] bg-[#F8FAFC] px-3 py-2 text-slate-700">
          <span className="shrink-0 font-medium text-slate-500">申请说明</span>
          <span className="whitespace-pre-wrap break-words">{meta.applyReason}</span>
        </div>
      )}

      {/* 清单 1：报价与单品毛利明细（手机端默认折叠，零嵌套极细分割线列表，展开自动柔滑滚入视口） */}
      <div ref={itemsSectionRef} className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <button
          type="button"
          aria-expanded={itemsOpen}
          onClick={toggleItemsOpen}
          className="flex flex-wrap sm:flex-nowrap min-h-[42px] w-full items-center justify-between gap-2 bg-[#F8FAFC] px-3.5 py-2.5 text-left transition hover:bg-[#F3F6FA] sm:px-4"
        >
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <span className="truncate font-semibold text-slate-800">
              报价与单品毛利明细（{calc.lineResults.length} 项）
            </span>
            <span className="hidden shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D46B8] sm:inline-block">
              {taxBasisLabel}口径
            </span>
            {belowFloorCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-rose-200/80">
                <TrendingDown className="h-2.5 w-2.5" />
                {belowFloorCount} 项破底价
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className="whitespace-nowrap text-[11px] font-medium tabular-nums text-slate-600 sm:font-normal sm:text-slate-500">
              <span className="sm:hidden">
                {formatWan(masked ? props.salesAmount : calc.salesAmount)}
              </span>
              <span className="hidden sm:inline">
                目录总价 {formatCurrency(calc.salesStandardPriceTotal)} · 销售总额{' '}
                {formatCurrency(masked ? props.salesAmount : calc.salesAmount)}
                {!masked && ` · 采购成本 ${formatCurrency(calc.purchaseTotalAmount)}`}
              </span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                itemsOpen ? 'rotate-180 text-[#2356D8]' : ''
              }`}
            />
          </div>
        </button>

        <AnimatePresence initial={false}>
          {itemsOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onAnimationComplete={() => itemsOpen && revealSection(itemsSectionRef.current)}
              className="overflow-hidden border-t border-[#EDF2F7]"
            >
              {!calc.lineResults.length && <div className="py-7 text-center text-xs text-slate-500">暂无报价明细</div>}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {calc.lineResults.map((line, idx) => {
                  const it = line.item;
                  const { anchor, belowFloorPct, avgDeviationPct } = getLineAnchorInfo(line);
                  return (
                    <div
                      key={line.id}
                      className={`space-y-2 px-3.5 py-3 ${line.isGift ? 'bg-amber-50/25' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10.5px] text-slate-400">#{idx + 1}</span>
                            <VendorLogo brand={it.brand} size="xs" showName />
                            {line.isStrategic && !line.isGift && (
                              <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                                战略
                              </span>
                            )}
                            {line.isGift && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                                <Gift className="h-2.5 w-2.5" />
                                赠送
                              </span>
                            )}
                            {belowFloorPct > 0 && (
                              <span
                                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                  belowFloorPct >= 5
                                    ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                    : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                }`}
                              >
                                <TrendingDown className="h-2.5 w-2.5" />
                                低于底价 {belowFloorPct.toFixed(1)}%
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[12.5px] font-semibold leading-snug text-slate-900">
                            {it.productName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-slate-400">
                            <span>{it.model}</span>
                            {it.spec && <span>· {it.spec}</span>}
                            <span className="whitespace-nowrap">· {line.taxRate}%税</span>
                          </div>
                          {anchor && (
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] tabular-nums text-slate-500">
                              <span>
                                均价 <strong className="font-medium text-slate-700">{formatCurrency(anchor.avgUnitPrice)}</strong>
                                {avgDeviationPct !== null && (
                                  <span
                                    className={`ml-1 font-semibold ${
                                      avgDeviationPct < -5
                                        ? 'text-[#DC2626]'
                                        : avgDeviationPct < 0
                                        ? 'text-[#B45309]'
                                        : 'text-[#0F8A5F]'
                                    }`}
                                  >
                                    ({avgDeviationPct > 0 ? '+' : ''}
                                    {avgDeviationPct.toFixed(1)}%)
                                  </span>
                                )}
                              </span>
                              <span>
                                底价 <strong className="font-medium text-slate-700">{formatCurrency(anchor.minUnitPrice)}</strong>
                              </span>
                            </div>
                          )}
                        </div>
                        {showLineCosts && (
                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-[10px] text-slate-400">单品毛利</div>
                            {line.isGift ? (
                              <div className="text-xs font-bold text-[#DC2626]">
                                {formatCurrency(line.lineGrossProfit)}
                              </div>
                            ) : (
                              <div
                                className={`text-sm font-bold ${
                                  line.lineMarginRate >= calc.companyMarginRedline
                                    ? 'text-[#0F8A5F]'
                                    : 'text-[#DC2626]'
                                }`}
                              >
                                {line.lineMarginRate.toFixed(1)}%
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2 text-[10.5px] tabular-nums">
                        <div>
                          <div className="text-slate-400">数量 / 折扣</div>
                          <div className="mt-0.5 font-semibold text-slate-800">
                            {line.qty} {it.unit} ·{' '}
                            <span className="text-[#1D46B8]">
                              {line.isGift || line.listUnitPrice <= 0
                                ? '—'
                                : `${line.lineSalesDiscountRate.toFixed(1)}%`}
                            </span>
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">
                            {taxMode === 'incl' ? '含税单价' : '未税单价'}
                          </div>
                          <div className="mt-0.5 font-semibold text-slate-800">
                            {line.isGift ? (
                              <span className="text-[#B45309]">¥0</span>
                            ) : (
                              formatCurrency(line.salesUnitPrice)
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-slate-400">销售小计</div>
                          <div className="mt-0.5 font-bold text-slate-900">
                            {formatCurrency(line.lineSalesTotal)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 平板与桌面端完整表格 */}
              <div className={calc.lineResults.length ? 'hidden overflow-x-auto md:block' : 'hidden'}>
                <table className="oa-table w-full text-[11.5px]">
                  <thead>
                    <tr>
                      <th className="w-[34px] whitespace-nowrap py-2 pl-2.5 pr-1 text-center">序号</th>
                      <th className="min-w-[168px] whitespace-nowrap px-1.5 py-2">品牌 / 产品型号</th>
                      <th className="whitespace-nowrap px-1.5 py-2 text-right">数量</th>
                      <th className="hidden whitespace-nowrap px-1.5 py-2 text-right lg:table-cell">目录单价</th>
                      {showLineCosts && (
                        <th className="hidden whitespace-nowrap px-1.5 py-2 text-right lg:table-cell">采购成本</th>
                      )}
                      <th className="whitespace-nowrap px-1.5 py-2 text-right">
                        {taxMode === 'incl' ? '含税单价' : '未税单价'}
                      </th>
                      <th className="whitespace-nowrap px-1.5 py-2 text-right">折扣</th>
                      <th className="whitespace-nowrap px-1.5 py-2 text-right">销售小计</th>
                      {showLineCosts && (
                        <th className="whitespace-nowrap py-2 pl-1.5 pr-2.5 text-right">单品毛利</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {calc.lineResults.map((line, idx) => {
                      const it = line.item;
                      const { anchor, belowFloorPct, avgDeviationPct } = getLineAnchorInfo(line);
                      return (
                        <tr
                          key={line.id}
                          className={`oa-row ${line.isGift ? 'bg-amber-50/25' : ''}`}
                        >
                          <td className="whitespace-nowrap py-2 pl-2.5 pr-1 text-center font-mono text-[11px] tabular-nums text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="px-1.5 py-2">
                            <div className="flex flex-wrap items-center gap-1">
                              <VendorLogo brand={it.brand} size="xs" showName />
                              <span className="font-semibold text-slate-900">{it.productName}</span>
                              <span className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] tabular-nums text-slate-500">
                                {line.taxRate}%
                              </span>
                              {line.isStrategic && !line.isGift && (
                                <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                                  战略
                                </span>
                              )}
                              {line.isGift && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                                  <Gift className="h-2.5 w-2.5" />
                                  赠送
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[10.5px] leading-snug text-slate-400">
                              {it.model} · {it.spec}
                            </div>
                            {anchor && (
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] tabular-nums text-slate-500">
                                <span>
                                  近12月均价{' '}
                                  <strong className="font-medium text-slate-700">
                                    {formatCurrency(anchor.avgUnitPrice)}
                                  </strong>
                                </span>
                                <span>
                                  历史底价{' '}
                                  <strong className="font-medium text-slate-700">
                                    {formatCurrency(anchor.minUnitPrice)}
                                  </strong>
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-slate-700">
                            {line.qty} {it.unit}
                          </td>
                          <td className="hidden whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-slate-400 lg:table-cell">
                            {formatCurrency(line.listUnitPrice)}
                          </td>
                          {showLineCosts && (
                            <td className="hidden whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-slate-600 lg:table-cell">
                              {formatCurrency(line.costUnitPrice)}
                            </td>
                          )}
                          <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-slate-800">
                            {line.isGift ? (
                              <span className="font-medium text-[#B45309]">¥0</span>
                            ) : (
                              <div className="flex flex-col items-end gap-0.5">
                                <span className="font-semibold text-slate-900">
                                  {formatCurrency(line.salesUnitPrice)}
                                </span>
                                {belowFloorPct > 0 ? (
                                  <span
                                    className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                      belowFloorPct >= 5
                                        ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                        : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                    }`}
                                  >
                                    <TrendingDown className="h-2.5 w-2.5" />
                                    破底价 -{belowFloorPct.toFixed(1)}%
                                  </span>
                                ) : avgDeviationPct !== null ? (
                                  <span
                                    className={`text-[10px] font-medium tabular-nums ${
                                      avgDeviationPct < -5
                                        ? 'text-[#B45309]'
                                        : avgDeviationPct < 0
                                        ? 'text-slate-500'
                                        : 'text-[#0F8A5F]'
                                    }`}
                                  >
                                    较均价 {avgDeviationPct > 0 ? '+' : ''}
                                    {avgDeviationPct.toFixed(1)}%
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-1.5 py-2 text-right font-semibold tabular-nums text-[#1D46B8]">
                            {line.isGift || line.listUnitPrice <= 0 ? '—' : `${line.lineSalesDiscountRate.toFixed(1)}%`}
                          </td>
                          <td className="whitespace-nowrap px-1.5 py-2 text-right font-semibold tabular-nums text-slate-900">
                            {formatCurrency(line.lineSalesTotal)}
                          </td>
                          {showLineCosts && (
                            <td className="whitespace-nowrap py-2 pl-1.5 pr-2.5 text-right font-bold tabular-nums">
                              {line.isGift ? (
                                <span className="text-[#DC2626]">
                                  {formatCurrency(line.lineGrossProfit)}
                                </span>
                              ) : (
                                <span
                                  className={
                                    line.lineMarginRate >= calc.companyMarginRedline
                                      ? 'text-[#0F8A5F]'
                                      : 'text-[#DC2626]'
                                  }
                                >
                                  {line.lineMarginRate.toFixed(1)}%
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 清单 2：上游供应商采购付款与原厂批复（手机端默认折叠，极细分割线列表，展开自动柔滑滚入视口） */}
      {!masked && bundle.purchaseLines.length > 0 && (
        <div ref={purchaseSectionRef} className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          <button
            type="button"
            aria-expanded={purchaseOpen}
            onClick={togglePurchaseOpen}
            className="flex flex-wrap sm:flex-nowrap min-h-[42px] w-full items-center justify-between gap-2 bg-[#F8FAFC] px-3.5 py-2.5 text-left transition hover:bg-[#F3F6FA] sm:px-4"
          >
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <span className="truncate font-semibold text-slate-800">
                上游采购与原厂特价批复（{bundle.purchaseLines.length} 条）
              </span>
              {voucherExpiryStats.expiredCount > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-rose-200/80">
                  <Clock className="h-2.5 w-2.5" />
                  {voucherExpiryStats.expiredCount} 份已过期
                </span>
              ) : voucherExpiryStats.expiringSoonCount > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#B45309] ring-1 ring-amber-200/80">
                  <Clock className="h-2.5 w-2.5" />
                  {voucherExpiryStats.expiringSoonCount} 份临期
                </span>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <span className="whitespace-nowrap text-[11px] font-medium tabular-nums text-slate-600 sm:font-normal sm:text-slate-500">
                付款{' '}
                {bundle.purchaseLines.every((line) => Number.isFinite(line.purchaseAmount))
                  ? formatWan(calc.paymentsTotalAmount)
                  : '—'}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                  purchaseOpen ? 'rotate-180 text-[#2356D8]' : ''
                }`}
              />
            </div>
          </button>

          <AnimatePresence initial={false}>
            {purchaseOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                onAnimationComplete={() => purchaseOpen && revealSection(purchaseSectionRef.current)}
                className="overflow-hidden border-t border-[#EDF2F7]"
              >
                {/* 手机端上游采购与批复扁平列表 */}
                <div className="divide-y divide-[#EDF2F7] md:hidden">
                  {bundle.purchaseLines.map((pl, plIdx) => {
                    const validUntil = resolveVoucherValidUntil(pl, plIdx);
                    const daysLeft = validUntil ? diffCalendarDays(validUntil) : null;
                    return (
                    <div key={pl.id} className="space-y-2 px-3.5 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-900">{pl.supplierName}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            {isKnownVendor(pl.brandLine) ? (
                              <VendorLogo brand={pl.brandLine} size="xs" showName />
                            ) : (
                              <span>{pl.brandLine}</span>
                            )}
                            {pl.customOrderNo && (
                              <span className="font-mono text-[10.5px] text-slate-400">
                                {pl.customOrderNo}
                              </span>
                            )}
                          </div>
                          {validUntil && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums text-slate-500">
                              <span>批文有效至 {validUntil}</span>
                              {daysLeft !== null && daysLeft <= 7 && (
                                <span
                                  className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                    daysLeft <= 0
                                      ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                      : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                  }`}
                                >
                                  <Clock className="h-2.5 w-2.5" />
                                  {daysLeft < 0
                                    ? `已过期 ${Math.abs(daysLeft)} 天`
                                    : daysLeft === 0
                                    ? '今日到期'
                                    : `剩 ${daysLeft} 天到期`}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0">
                          {API_MODE === 'remote' ? (
                            <PriceVoucherCell line={pl} />
                          ) : (
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              aria-label={`查看凭证 ${pl.vendorApprovalNo || pl.supplierName}`}
                              onClick={() => setPreviewTarget({ line: pl, index: plIdx })}
                              className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-lg bg-[#EEF3FF] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#2356D8] hover:text-white active:scale-[0.98]"
                            >
                              <Eye className="h-3 w-3" />
                              凭证
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2 text-[10.5px] tabular-nums">
                        <div className="min-w-0">
                          <div className="text-slate-400">采购账期</div>
                          <div className="mt-0.5 truncate font-medium text-slate-700">
                            {pl.paymentCycle || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">采购折扣</div>
                          <div className="mt-0.5 font-semibold text-[#1D46B8]">
                            {Number.isFinite(pl.purchaseDiscountRate)
                              ? pl.purchaseDiscountRate.toFixed(1) + '%'
                              : '—'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-slate-400">采购金额</div>
                          <div className="mt-0.5 font-bold text-slate-900">
                            {Number.isFinite(pl.purchaseAmount)
                              ? formatWan(pl.purchaseAmount)
                              : '—'}
                          </div>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>

                {/* 平板与桌面端完整表格 */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="oa-table w-full text-[11.5px]">
                    <thead>
                      <tr>
                        <th className="whitespace-nowrap py-2 pl-3 pr-2">供应商名称</th>
                        <th className="whitespace-nowrap px-2 py-2">品牌线 / 联系人</th>
                        <th className="hidden whitespace-nowrap px-2 py-2 lg:table-cell">采购账期</th>
                        <th className="whitespace-nowrap px-2 py-2 text-right">采购折扣</th>
                        <th className="whitespace-nowrap px-2 py-2 text-right">采购金额</th>
                        <th className="whitespace-nowrap py-2 pl-2 pr-3 text-right">原厂批复 / 有效期</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bundle.purchaseLines.map((pl, plIdx) => {
                        const validUntil = resolveVoucherValidUntil(pl, plIdx);
                        const daysLeft = validUntil ? diffCalendarDays(validUntil) : null;
                        return (
                        <tr key={pl.id} className="oa-row">
                          <td className="py-2.5 pl-4 pr-2.5 font-semibold text-slate-900">
                            <div>{pl.supplierName}</div>
                            {pl.customOrderNo && (
                              <div className="font-mono text-[10.5px] font-normal text-slate-400">
                                {pl.customOrderNo}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-slate-600">
                            <div className="flex items-center gap-1.5">
                              {isKnownVendor(pl.brandLine) ? (
                                <VendorLogo brand={pl.brandLine} size="xs" showName />
                              ) : (
                                <span>{pl.brandLine}</span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {[pl.supplierContact, pl.supplierPhone].filter(Boolean).join(' · ')}
                            </div>
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-2.5 text-slate-700 lg:table-cell">
                            {pl.paymentCycle || '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#1D46B8]">
                            {Number.isFinite(pl.purchaseDiscountRate) ? pl.purchaseDiscountRate.toFixed(1) + '%' : '—'}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                            {Number.isFinite(pl.purchaseAmount) ? formatCurrency(pl.purchaseAmount) : '—'}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pl-2.5 pr-4 text-right">
                            <div className="flex flex-col items-end gap-1">
                              {API_MODE === 'remote' ? <PriceVoucherCell line={pl} /> : (
                              <button
                                type="button"
                                aria-haspopup="dialog"
                                onClick={() => setPreviewTarget({ line: pl, index: plIdx })}
                                className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#2356D8] hover:text-white active:scale-[0.98]"
                              >
                                <Eye className="h-3 w-3" />
                                {pl.vendorApprovalNo || '查看凭证'}
                              </button>)}
                              {validUntil && (
                                <div className="flex items-center justify-end gap-1.5 text-[10.5px] tabular-nums text-slate-500">
                                  <span>有效至 {validUntil}</span>
                                  {daysLeft !== null && daysLeft <= 7 ? (
                                    <span
                                      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                        daysLeft <= 0
                                          ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                          : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                      }`}
                                    >
                                      <Clock className="h-2.5 w-2.5" />
                                      {daysLeft < 0
                                        ? `已过期 ${Math.abs(daysLeft)} 天`
                                        : daysLeft === 0
                                        ? '今日到期'
                                        : `剩 ${daysLeft} 天`}
                                    </span>
                                  ) : daysLeft !== null ? (
                                    <span className="text-[10px] text-slate-400">余 {daysLeft} 天</span>
                                  ) : null}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {!masked && API_MODE === 'remote' && bundle.purchaseLines.length === 0 && (
        <div className="py-2 text-center text-slate-500">暂无采购付款明细</div>
      )}

      {/* 原厂批复凭证预览弹窗 */}
      {API_MODE !== 'remote' && <Modal
        open={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        title={`原厂特价批复 · ${previewTarget?.line.vendorApprovalNo || ''}`}
        subtitle={previewTarget?.line.supplierName || ''}
        maxWidthClass="max-w-xl"
      >
        {previewTarget &&
          (() => {
            const { line: previewLine, index: previewIdx } = previewTarget;
            const uploaded = uploadedVouchers[previewLine.id];
            return (
              <div className="space-y-3 [overflow-wrap:anywhere] text-xs">
                <div className="grid grid-cols-1 gap-x-6 gap-y-2 border-b border-[#EDF2F7] pb-3 text-slate-600 sm:grid-cols-2 sm:gap-y-2.5">
                  <div>
                    客户：<strong className="text-slate-900">{props.customerName}</strong>
                  </div>
                  <div className="text-right">
                    <StatusBadge value={previewLine.isSpecialPurchase ? '特价单' : '正价单'} />
                  </div>
                  <div>项目：{props.projectName}</div>
                  <div>品牌线：{previewLine.brandLine}</div>
                  <div>
                    采购折扣：
                    <strong className="tabular-nums text-[#1D46B8]">
                      {previewLine.purchaseDiscountRate.toFixed(1)}%
                    </strong>
                  </div>
                  <div>
                    采购金额：
                    <strong className="tabular-nums text-slate-900">
                      {formatCurrency(previewLine.purchaseAmount)}
                    </strong>
                  </div>
                  <div>采购账期：{previewLine.paymentCycle}</div>
                  <div>
                    联系人：{previewLine.supplierContact} ({previewLine.supplierPhone})
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-[#CBD5E1] bg-white">
                  <div className="flex flex-wrap items-center gap-2 justify-between border-b border-[#EDF2F7] bg-[#F3F6FA] px-3.5 py-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-slate-700">
                      <FileImage className="h-3.5 w-3.5 text-[#2356D8]" />
                      {uploaded
                        ? uploaded.name
                        : `原厂特价批复_${previewLine.vendorApprovalNo || 'VDR'}.png`}
                    </span>
                    <label className="inline-flex min-h-9 focus-within:ring-2 focus-within:ring-[#2356D8] cursor-pointer items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] hover:bg-[#EEF3FF]">
                      <Upload className="h-3 w-3" />
                      替换凭证
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          e.target.value = '';
                          if (file.type.startsWith('image/')) {
                            const reader = new FileReader();
                            reader.onload = () => {
                              setUploadedVouchers((prev) => ({
                                ...prev,
                                [previewLine.id]: {
                                  name: file.name,
                                  previewUrl:
                                    typeof reader.result === 'string' ? reader.result : undefined,
                                },
                              }));
                            };
                            reader.readAsDataURL(file);
                          } else {
                            setUploadedVouchers((prev) => ({
                              ...prev,
                              [previewLine.id]: { name: file.name },
                            }));
                          }
                        }}
                      />
                    </label>
                  </div>
                  {uploaded?.previewUrl ? (
                    <div className="bg-slate-50 p-3 text-center">
                      <img
                        src={uploaded.previewUrl}
                        alt={uploaded.name}
                        className="mx-auto max-h-56 rounded-lg border border-[#E2E8F0] object-contain"
                      />
                    </div>
                  ) : uploaded ? (
                    <div className="px-4 py-6 text-center text-sm text-slate-600">已选择 {uploaded.name}</div>
                  ) : (
                    <div className="relative bg-gradient-to-br from-[#F8FAFC] to-[#EEF3FF]/60 p-4 pb-14">
                      <div className="space-y-1.5 font-mono text-[11px] text-slate-600">
                        <div>From: channel-pricing@vendor-partner.com</div>
                        <div>
                          Subject: [特价批复通过] {previewLine.vendorApprovalNo || 'VDR-202612'} ·{' '}
                          {props.customerName}
                        </div>
                        <div className="pt-1 font-sans text-slate-700">
                          同意按目录价{' '}
                          <strong className="tabular-nums text-[#2356D8]">
                            {previewLine.purchaseDiscountRate.toFixed(1)}%
                          </strong>{' '}
                          供货，下单编号 {previewLine.customOrderNo || 'PO-202612'}，有效期至{' '}
                          <span className="tabular-nums">
                            {resolveVoucherValidUntil(previewLine, previewIdx) || '—'}
                          </span>
                          。
                        </div>
                      </div>
                      <div className="pointer-events-none absolute bottom-3 right-4 -rotate-6 rounded border-2 border-[#0F8A5F]/70 px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#0F8A5F]">
                        原厂已批复
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
      </Modal>}
    </div>
  );
};
