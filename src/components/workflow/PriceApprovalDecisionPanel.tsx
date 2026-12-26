import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileImage,
  Gift,
  Lock,
  Percent,
  ShieldAlert,
  TrendingUp,
  Upload,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { isKnownVendor, VendorLogo } from '@/components/common/VendorLogo';
import { Modal } from '@/components/common/Modal';
import {
  DEFAULT_MARGIN_REDLINE,
  buildDefaultPriceDecisionBundle,
  calculatePriceFinancials,
  previewPriceCalculation,
  summarizePriceApprovals,
  type BackendCalculatedBasis,
  type PriceTaxMode,
} from '@/services/api/pricing.api';
import { API_MODE } from '@/services/http';
import type { EquipmentLineItem, PriceApprovalFinancials, PurchasePaymentLine } from '@/types/oa';

export { calculatePriceFinancials, summarizePriceApprovals, DEFAULT_MARGIN_REDLINE };

export interface PriceApprovalDecisionPanelProps {
  docNo: string;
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

export const PriceApprovalDecisionPanel: React.FC<PriceApprovalDecisionPanelProps> = (props) => {
  const [taxMode, setTaxMode] = useState<PriceTaxMode>('incl');
  const [previewLine, setPreviewLine] = useState<PurchasePaymentLine | null>(null);
  const [uploadedVouchers, setUploadedVouchers] = useState<
    Record<string, { name: string; previewUrl?: string }>
  >({});
  const [serverBasis, setServerBasis] = useState<{
    incl?: BackendCalculatedBasis;
    excl?: BackendCalculatedBasis;
    salesDiscountRate?: number;
    purchaseDiscountRate?: number;
  } | null>(null);
  const [syncingTax, setSyncingTax] = useState(false);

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

  // 切换单据时重置口径与服务端缓存
  useEffect(() => {
    setTaxMode('incl');
    setServerBasis(null);
  }, [props.docNo]);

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

    if (API_MODE !== 'remote' || props.masked || bundle.items.length === 0) return;
    // 若已持有后端返回的对应口径高精度结果则直接复用，否则实时向后端核算接口校验
    if (nextMode === 'incl' && (serverBasis?.incl || props.backendIncl)) return;
    if (nextMode === 'excl' && (serverBasis?.excl || props.backendExcl)) return;

    setSyncingTax(true);
    void previewPriceCalculation({
      items: bundle.items,
      purchaseLines: bundle.purchaseLines,
      expenseEstimate: bundle.expenseEstimate,
      redlineRate: bundle.redlineRate,
      taxMode: nextMode,
    })
      .then((res) => {
        if (res.source === 'remote') {
          setServerBasis({
            incl: res.data.incl,
            excl: res.data.excl,
            salesDiscountRate: res.data.salesDiscountRate,
            purchaseDiscountRate: res.data.purchaseDiscountRate,
          });
        }
      })
      .catch(() => {
        // fallback seamlessly to local deterministic calculation
      })
      .finally(() => {
        setSyncingTax(false);
      });
  };

  // 优先叠加后端高精度算力结果（保持与本地计算结构完全统一）
  const activeBackend =
    taxMode === 'excl'
      ? serverBasis?.excl || props.backendExcl
      : serverBasis?.incl || props.backendIncl;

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
    const salesDiscountRate = serverBasis?.salesDiscountRate ?? localCalc.salesDiscountRate;
    const avgPurchaseDiscountRate =
      serverBasis?.purchaseDiscountRate ?? localCalc.avgPurchaseDiscountRate;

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
      isSpecialPrice: (activeBackend.isSpecial ? '特价单' : '正价单') as '特价单' | '正价单',
      salesDiscountRate,
      avgPurchaseDiscountRate,
      discountSpread: Math.round((salesDiscountRate - avgPurchaseDiscountRate) * 10) / 10,
      purchaseSharePct,
      expenseSharePct,
      profitSharePct,
    };
  }, [activeBackend, localCalc, serverBasis]);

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

  return (
    <div className="space-y-4 text-xs">
      {/* 顶部单行口径与关键商务标签条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge value={calc.isSpecialPrice} />
          <StatusBadge value={meta.serviceType} />
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-medium text-[#1D46B8]">
            {meta.projectType}
          </span>
          {(meta.customerTier || meta.customerPaymentHabit) && (
            <span className="text-[11px] text-slate-500">
              {[meta.customerTier, meta.customerPaymentHabit].filter(Boolean).join(' · ')}
            </span>
          )}
          {!props.masked && calc.giftCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200">
              <Gift className="h-3 w-3" />
              赠品 {calc.giftCount} 项 · 成本 {formatWan(calc.giftCostAmount)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {syncingTax && (
            <span className="text-[11px] text-slate-400">核算中...</span>
          )}
          <div className="inline-flex rounded-lg bg-[#E9EFF7] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => handleTaxModeSwitch('incl')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
                taxMode === 'incl'
                  ? 'bg-white text-[#2356D8] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              含税口径
            </button>
            <button
              type="button"
              onClick={() => handleTaxModeSwitch('excl')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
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

      {props.masked ? (
        <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <Lock className="h-4 w-4" />
            </span>
            <div>
              <div className="font-semibold text-slate-800">采购底价与净毛利已按权限隐藏</div>
              <div className="mt-0.5 text-[11.5px] tabular-nums text-slate-500">
                当前{taxBasisLabel}销售额 {formatCurrency(calc.salesAmount)}
              </div>
            </div>
          </div>
          <StatusBadge value={calc.isSpecialPrice} />
        </div>
      ) : (
        <>
          {/* 管理层首屏四联损益决策卡 */}
          <div
            className={`grid grid-cols-1 gap-3 ${
              props.compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-4'
            }`}
          >
            {/* 卡 1：净赚毛利额 */}
            <div
              className={`rounded-xl border p-3.5 ${
                calc.isHealthy
                  ? 'border-emerald-200/90 bg-emerald-50/40'
                  : 'border-rose-200 bg-rose-50/60'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-slate-700">
                  <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                  净赚毛利额
                </span>
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-[#DCE7FE]">
                  战略 {calc.strategicProductRatio.toFixed(1)}%
                </span>
              </div>
              <div
                className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
                  calc.grossProfitAmount >= 0 && calc.isHealthy
                    ? 'text-[#0F8A5F]'
                    : 'text-[#DC2626]'
                }`}
              >
                {formatWan(calc.grossProfitAmount)}
              </div>
              <div className="mt-2 flex items-center justify-between gap-1 border-t border-black/5 pt-2 text-[11px] tabular-nums text-slate-600">
                <span className="whitespace-nowrap">
                  {taxBasisLabel} {formatCurrency(calc.grossProfitAmount)}
                </span>
                {calc.giftCostAmount > 0 ? (
                  <span className="truncate font-medium text-[#B45309]">
                    赠品 -{formatWan(calc.giftCostAmount)}
                  </span>
                ) : (
                  <span className="whitespace-nowrap text-slate-500">
                    战略 {formatWan(calc.strategicSalesAmount)}
                  </span>
                )}
              </div>
            </div>

            {/* 卡 2：综合毛利率 vs 公司红线预警 */}
            <div
              className={`rounded-xl border p-3.5 ${
                calc.isHealthy
                  ? 'border-[#E2E8F0] bg-white'
                  : 'border-rose-200 bg-rose-50/50'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="shrink-0 whitespace-nowrap font-semibold text-slate-700">
                  综合毛利率
                </span>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums ${
                    calc.isHealthy
                      ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                      : 'bg-[#DC2626] text-white'
                  }`}
                >
                  {calc.isHealthy ? (
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                  ) : (
                    <ShieldAlert className="h-3 w-3 shrink-0" />
                  )}
                  {calc.isHealthy
                    ? `+${calc.marginRedlineDiff.toFixed(1)}%`
                    : `${calc.marginRedlineDiff.toFixed(1)}%`}
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
                <span
                  className={`text-2xl font-bold tracking-tight ${
                    calc.isHealthy ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                  }`}
                >
                  {calc.grossMarginRate.toFixed(1)}%
                </span>
                <span className="whitespace-nowrap text-[11px] font-medium text-slate-500">
                  红线 {calc.companyMarginRedline.toFixed(1)}%
                </span>
              </div>
              {/* 红线对照进度轨 */}
              <div className="relative mt-2.5 h-2 w-full rounded-full bg-[#EDF2F7]">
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
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-slate-700">
                  <Wallet className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                  收支成本瀑布
                </span>
                <span className="whitespace-nowrap font-bold tabular-nums text-[#2356D8]">
                  {formatWan(calc.salesAmount)}
                </span>
              </div>
              <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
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
              <div className="mt-2.5 grid grid-cols-3 gap-1 border-t border-[#EDF2F7] pt-2 text-[10.5px] tabular-nums">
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
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-slate-700">
                  <Percent className="h-3.5 w-3.5 shrink-0 text-[#4338CA]" />
                  双折扣与账期
                </span>
                <span
                  className={`whitespace-nowrap font-mono text-[11px] font-bold tabular-nums ${
                    calc.discountSpread >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                  }`}
                >
                  {calc.discountSpread >= 0
                    ? `+${calc.discountSpread.toFixed(1)}`
                    : calc.discountSpread.toFixed(1)}
                  pt
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 divide-x divide-[#EDF2F7] tabular-nums">
                <div className="pr-2">
                  <div className="whitespace-nowrap text-[10.5px] text-slate-400">对客折扣</div>
                  <div className="text-base font-bold text-slate-900">
                    {calc.salesDiscountRate.toFixed(1)}%
                  </div>
                </div>
                <div className="pl-2.5">
                  <div className="whitespace-nowrap text-[10.5px] text-slate-400">原厂折扣</div>
                  <div className="text-base font-bold text-[#1D46B8]">
                    {calc.avgPurchaseDiscountRate.toFixed(1)}%
                  </div>
                </div>
              </div>
              <div className="mt-2 space-y-1 border-t border-[#EDF2F7] pt-2 text-[10.5px] leading-snug">
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap text-slate-400">收款</span>
                  <span
                    className="truncate font-medium text-slate-700"
                    title={meta.salesPaymentCycle}
                  >
                    {meta.salesPaymentCycle}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap text-slate-400">付款</span>
                  <span
                    className="truncate font-medium text-slate-600"
                    title={calc.primaryPurchaseCycle}
                  >
                    {calc.primaryPurchaseCycle}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {!calc.isHealthy && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
              <span className="tabular-nums">
                {taxBasisLabel}综合毛利率 <strong>{calc.grossMarginRate.toFixed(1)}%</strong> 低于公司红线{' '}
                <strong>{calc.companyMarginRedline.toFixed(1)}%</strong>，需总经理终审并核验原厂特价批复。
              </span>
            </div>
          )}
        </>
      )}

      {meta.applyReason && (
        <div className="flex gap-3 text-slate-700">
          <span className="shrink-0 text-slate-500">申请说明</span>
          <span className="whitespace-pre-wrap break-all">{meta.applyReason}</span>
        </div>
      )}

      {/* 清单 1：报价与单品毛利明细 */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-800">
              报价与单品毛利明细（{calc.lineResults.length} 项）
            </span>
            <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
              {taxBasisLabel}口径
            </span>
          </div>
          <span className="text-[11px] tabular-nums text-slate-500">
            目录总价 {formatCurrency(calc.salesStandardPriceTotal)} · 销售总额{' '}
            {formatCurrency(calc.salesAmount)}
            {!props.masked && ` · 采购成本 ${formatCurrency(calc.purchaseTotalAmount)}`}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-[11.5px]">
            <thead>
              <tr>
                <th className="w-[34px] whitespace-nowrap py-2 pl-2.5 pr-1 text-center">序号</th>
                <th className="min-w-[168px] whitespace-nowrap px-1.5 py-2">品牌 / 产品型号</th>
                <th className="whitespace-nowrap px-1.5 py-2 text-right">数量</th>
                <th className="whitespace-nowrap px-1.5 py-2 text-right">目录单价</th>
                {!props.masked && (
                  <th className="whitespace-nowrap px-1.5 py-2 text-right">采购成本</th>
                )}
                <th className="whitespace-nowrap px-1.5 py-2 text-right">
                  {taxMode === 'incl' ? '含税单价' : '未税单价'}
                </th>
                <th className="whitespace-nowrap px-1.5 py-2 text-right">折扣</th>
                <th className="whitespace-nowrap px-1.5 py-2 text-right">销售小计</th>
                {!props.masked && (
                  <th className="whitespace-nowrap py-2 pl-1.5 pr-2.5 text-right">单品毛利</th>
                )}
              </tr>
            </thead>
            <tbody>
              {calc.lineResults.map((line, idx) => {
                const it = line.item;
                return (
                  <tr
                    key={line.id}
                    className={`oa-row ${line.isGift ? 'bg-amber-50/25' : ''}`}
                  >
                    <td className="whitespace-nowrap py-2 pl-2.5 pr-1 text-center font-mono text-[11px] text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="px-1.5 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <VendorLogo brand={it.brand} size="xs" showName />
                        <span className="font-semibold text-slate-900">{it.productName}</span>
                        <span className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-500">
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
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-slate-700">
                      {line.qty} {it.unit}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-slate-400">
                      {formatCurrency(line.listUnitPrice)}
                    </td>
                    {!props.masked && (
                      <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-slate-600">
                        {formatCurrency(line.costUnitPrice)}
                      </td>
                    )}
                    <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-slate-800">
                      {line.isGift ? (
                        <span className="font-medium text-[#B45309]">¥0</span>
                      ) : (
                        formatCurrency(line.salesUnitPrice)
                      )}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-2 text-right font-semibold tabular-nums text-[#1D46B8]">
                      {line.isGift ? '—' : `${line.lineSalesDiscountRate.toFixed(1)}%`}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-2 text-right font-semibold tabular-nums text-slate-900">
                      {formatCurrency(line.lineSalesTotal)}
                    </td>
                    {!props.masked && (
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
      </div>

      {/* 清单 2：上游供应商采购付款与原厂批复 */}
      {!props.masked && bundle.purchaseLines.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-4 py-2.5">
            <span className="font-semibold text-slate-800">
              上游采购与原厂特价批复（{bundle.purchaseLines.length} 家）
            </span>
            <span className="text-[11px] tabular-nums text-slate-500">
              采购合计 {formatCurrency(calc.paymentsTotalAmount)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="oa-table w-full text-[11.5px]">
              <thead>
                <tr>
                  <th className="whitespace-nowrap py-2 pl-3 pr-2">供应商名称</th>
                  <th className="whitespace-nowrap px-2 py-2">品牌线 / 联系人</th>
                  <th className="whitespace-nowrap px-2 py-2">采购账期</th>
                  <th className="whitespace-nowrap px-2 py-2 text-right">采购折扣</th>
                  <th className="whitespace-nowrap px-2 py-2 text-right">采购金额</th>
                  <th className="whitespace-nowrap py-2 pl-2 pr-3 text-right">原厂批复</th>
                </tr>
              </thead>
              <tbody>
                {bundle.purchaseLines.map((pl) => (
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
                        {pl.supplierContact} · {pl.supplierPhone}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-slate-700">
                      {pl.paymentCycle}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#1D46B8]">
                      {pl.purchaseDiscountRate.toFixed(1)}%
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                      {formatCurrency(pl.purchaseAmount)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-2.5 pr-4 text-right">
                      <button
                        type="button"
                        onClick={() => setPreviewLine(pl)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#2356D8] hover:text-white"
                      >
                        <Eye className="h-3 w-3" />
                        {pl.vendorApprovalNo || '查看凭证'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 原厂批复凭证预览弹窗 */}
      <Modal
        open={Boolean(previewLine)}
        onClose={() => setPreviewLine(null)}
        title={`原厂特价批复 · ${previewLine?.vendorApprovalNo || ''}`}
        subtitle={previewLine?.supplierName || ''}
        maxWidthClass="max-w-xl"
      >
        {previewLine &&
          (() => {
            const uploaded = uploadedVouchers[previewLine.id];
            return (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 border-b border-[#EDF2F7] pb-3 text-slate-600">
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
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F3F6FA] px-3.5 py-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                      <FileImage className="h-3.5 w-3.5 text-[#2356D8]" />
                      {uploaded
                        ? uploaded.name
                        : `原厂特价批复_${previewLine.vendorApprovalNo || 'VDR'}.png`}
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] hover:bg-[#EEF3FF]">
                      <Upload className="h-3 w-3" />
                      替换凭证
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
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
                  ) : (
                    <div className="relative bg-gradient-to-br from-[#F8FAFC] to-[#EEF3FF]/60 p-4">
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
                          供货，下单编号 {previewLine.customOrderNo || 'PO-202612'}，有效期至 2027-01-31。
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
      </Modal>
    </div>
  );
};
