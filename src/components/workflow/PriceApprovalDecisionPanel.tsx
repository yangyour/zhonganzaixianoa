import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileImage,
  Percent,
  ShieldAlert,
  TrendingUp,
  Upload,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Modal } from '@/components/common/Modal';
import type { EquipmentLineItem, PriceApprovalFinancials, PurchasePaymentLine } from '@/types/oa';

interface PriceApprovalDecisionPanelProps {
  docNo: string;
  customerName: string;
  projectName: string;
  salesAmount: number;
  purchaseAmount?: number;
  marginRate?: number;
  salesDiscountRate?: number;
  purchaseDiscountRate?: number;
  financials?: PriceApprovalFinancials;
  items?: EquipmentLineItem[];
  compact?: boolean;
}

const DEFAULT_REDLINE = 18;

function deriveFinancials(props: PriceApprovalDecisionPanelProps): PriceApprovalFinancials {
  if (props.financials) return props.financials;

  const salesAmt = Math.max(1, props.salesAmount || 928000);
  const margin = props.marginRate ?? 24.5;
  const estExpense = Math.round(salesAmt * 0.025);
  const purchaseAmt =
    props.purchaseAmount ?? Math.max(0, Math.round(salesAmt * (1 - margin / 100) - estExpense));
  const grossProfit = Math.max(0, salesAmt - purchaseAmt - estExpense);
  const actualMargin = Number(((grossProfit / salesAmt) * 100).toFixed(1));
  const salesDiscount = props.salesDiscountRate ?? 78.5;
  const purchaseDiscount = props.purchaseDiscountRate ?? 56.8;
  const standardTotal = Math.round(salesAmt / (salesDiscount / 100));

  const purchaseLines: PurchasePaymentLine[] = [
    {
      id: 'pl-auto-1',
      supplierName: '深信服科技股份有限公司 / 总代渠道',
      supplierContact: '林经理',
      supplierPhone: '13823118890',
      brandLine: props.items?.[0]?.brand || '深信服 / 华为',
      paymentCycle: '货到 15 天电汇',
      isSpecialPurchase: purchaseDiscount < 65,
      purchaseDiscountRate: purchaseDiscount,
      purchaseAmount: Math.round(purchaseAmt * 0.72),
      vendorApprovalNo: `VDR-${props.docNo.slice(-6)}-A`,
      customOrderNo: `PO-${props.docNo.slice(-6)}-01`,
    },
    {
      id: 'pl-auto-2',
      supplierName: '神州数码（深圳）有限公司',
      supplierContact: '周总监',
      supplierPhone: '13922886612',
      brandLine: '配件与原厂维保服务',
      paymentCycle: '月结 30 天',
      isSpecialPurchase: false,
      purchaseDiscountRate: Number(Math.min(72, purchaseDiscount + 4.5).toFixed(1)),
      purchaseAmount: Math.max(0, purchaseAmt - Math.round(purchaseAmt * 0.72)),
      vendorApprovalNo: `VDR-${props.docNo.slice(-6)}-B`,
      customOrderNo: `PO-${props.docNo.slice(-6)}-02`,
    },
  ];

  return {
    projectType: props.projectName.includes('续') ? '续费维保' : '新签销售',
    salesStandardPriceTotal: standardTotal,
    salesAmount: salesAmt,
    salesDiscountRate: salesDiscount,
    isSpecialPrice: salesDiscount < 80 ? '特价单' : '正价单',
    purchaseTotalAmount: purchaseAmt,
    avgPurchaseDiscountRate: purchaseDiscount,
    estimatedExpenseAmount: estExpense,
    grossProfitAmount: grossProfit,
    grossMarginRate: actualMargin,
    companyMarginRedline: DEFAULT_REDLINE,
    customerTier: '明星客户',
    customerPaymentHabit: '准时兑付',
    salesPaymentCycle: '签约 30% / 到货 60% / 验收 10%（账期 30 天）',
    serviceType: '我司服务',
    applyReason: '核心存量 KA 客户年度集采扩容，已同步申请原厂项目特价批复，确保整体毛利高于公司基准线。',
    purchaseLines,
  };
}

export const PriceApprovalDecisionPanel: React.FC<PriceApprovalDecisionPanelProps> = (props) => {
  const rawF = deriveFinancials(props);
  const [taxMode, setTaxMode] = useState<'incl' | 'excl'>('incl');
  const [previewLine, setPreviewLine] = useState<PurchasePaymentLine | null>(null);
  const [uploadedVouchers, setUploadedVouchers] = useState<Record<string, { name: string; previewUrl?: string }>>({});

  const baseItems: EquipmentLineItem[] =
    props.items && props.items.length > 0
      ? props.items
      : [
          {
            id: 'eq-1',
            brand: '深信服',
            productName: '下一代应用防火墙 / 核心安全网关',
            invoiceName: '网络安全硬件设备',
            model: 'AF-1000-FH2800',
            spec: '万兆光口*8 / 含3年规则库',
            unit: '台',
            qty: 2,
            listPrice: Math.round((rawF.salesStandardPriceTotal * 0.65) / 2),
            costPrice: Math.round((rawF.purchaseTotalAmount * 0.65) / 2),
            unitPrice: Math.round((rawF.salesAmount * 0.65) / 2),
            taxRate: 13,
            isStrategic: true,
          },
          {
            id: 'eq-2',
            brand: '华为',
            productName: '原厂标准安装调测与 3 年金牌维保服务',
            invoiceName: '技术服务费',
            model: 'SVC-GOLD-3Y',
            spec: '7×24 响应 / 季度健康巡检',
            unit: '项',
            qty: 1,
            listPrice: Math.round(rawF.salesStandardPriceTotal * 0.35),
            costPrice: Math.round(rawF.purchaseTotalAmount * 0.35),
            unitPrice: Math.round(rawF.salesAmount * 0.35),
            taxRate: 6,
            isStrategic: false,
          },
        ];

  const stripTax = (amt: number, rate = 13) =>
    taxMode === 'excl' ? Math.round(amt / (1 + rate / 100)) : amt;

  // 加权综合税率折算（硬件 13% / 服务 6%）
  const weightedTaxDivisor = (() => {
    const totalIncl = baseItems.reduce((s, it) => s + it.qty * it.unitPrice, 0);
    const totalExcl = baseItems.reduce(
      (s, it) => s + (it.qty * it.unitPrice) / (1 + (it.taxRate || 13) / 100),
      0
    );
    return totalExcl > 0 ? totalIncl / totalExcl : 1.11;
  })();

  const salesAmount = taxMode === 'excl' ? Math.round(rawF.salesAmount / weightedTaxDivisor) : rawF.salesAmount;
  const salesStandardPriceTotal =
    taxMode === 'excl'
      ? Math.round(rawF.salesStandardPriceTotal / weightedTaxDivisor)
      : rawF.salesStandardPriceTotal;
  const purchaseTotalAmount =
    taxMode === 'excl' ? Math.round(rawF.purchaseTotalAmount / 1.13) : rawF.purchaseTotalAmount;
  const estimatedExpenseAmount = rawF.estimatedExpenseAmount;
  const grossProfitAmount = Math.max(0, salesAmount - purchaseTotalAmount - estimatedExpenseAmount);
  const grossMarginRate = salesAmount > 0 ? Number(((grossProfitAmount / salesAmount) * 100).toFixed(1)) : 0;

  const f = {
    ...rawF,
    salesAmount,
    salesStandardPriceTotal,
    purchaseTotalAmount,
    estimatedExpenseAmount,
    grossProfitAmount,
    grossMarginRate,
  };

  const isHealthy = f.grossMarginRate >= f.companyMarginRedline;
  const marginDiff = Number((f.grossMarginRate - f.companyMarginRedline).toFixed(1));
  const purchaseShare = Math.min(100, Math.round((f.purchaseTotalAmount / Math.max(1, f.salesAmount)) * 100));
  const expenseShare = Math.min(
    100 - purchaseShare,
    Math.round((f.estimatedExpenseAmount / Math.max(1, f.salesAmount)) * 100)
  );
  const profitShare = Math.max(0, 100 - purchaseShare - expenseShare);
  const discountSpread = Number((f.salesDiscountRate - f.avgPurchaseDiscountRate).toFixed(1));
  const displayItems = baseItems;

  return (
    <div className="space-y-4 text-xs">
      {/* 含税 / 不含税双口径实时切换控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] px-3.5 py-2">
        <div className="flex items-center gap-2 text-[11.5px] text-slate-600">
          <span className="font-semibold text-slate-800">核算口径：</span>
          <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-[#1D46B8] ring-1 ring-[#C7D8FE]">
            {taxMode === 'incl' ? '含税口径（硬件13% / 服务6%）' : '不含税净价口径（已剔除销项/进项增值税）'}
          </span>
        </div>
        <div className="inline-flex rounded-lg bg-[#E9EFF7] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setTaxMode('incl')}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
              taxMode === 'incl' ? 'bg-white text-[#2356D8] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            含税口径
          </button>
          <button
            type="button"
            onClick={() => setTaxMode('excl')}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
              taxMode === 'excl' ? 'bg-white text-[#2356D8] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            不含税口径
          </button>
        </div>
      </div>
      {/* 顶部 4 格管理层毛利决策舱（一屏看清赚多少钱、毛利率是否破红线、折扣差、账期） */}
      <div className={`grid grid-cols-1 gap-3 ${props.compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-4'}`}>
        {/* 卡片 1：预估毛利额 & 毛利率红线预警 */}
        <div
          className={`rounded-xl border p-3.5 ${
            isHealthy
              ? 'border-emerald-200/90 bg-emerald-50/45'
              : 'border-rose-200 bg-rose-50/70'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-700">项目预估毛利</span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                isHealthy
                  ? 'bg-white text-[#0F8A5F] ring-1 ring-emerald-200'
                  : 'bg-[#DC2626] text-white'
              }`}
            >
              {isHealthy ? <CheckCircle2 className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
              {isHealthy ? `高于红线 +${marginDiff}%` : `低于18%红线 ${marginDiff}%`}
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <div
              className={`text-xl font-bold tabular-nums ${
                isHealthy ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
              }`}
            >
              ¥{(f.grossProfitAmount / 10000).toFixed(2)}万
            </div>
            <div
              className={`text-base font-extrabold tabular-nums ${
                isHealthy ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
              }`}
            >
              {f.grossMarginRate.toFixed(1)}%
            </div>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>实赚 ¥{f.grossProfitAmount.toLocaleString('zh-CN')}</span>
            <span>公司红线 {f.companyMarginRedline}%</span>
          </div>
        </div>

        {/* 卡片 2：销售额 vs 采购成本 + 费用结构条 */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
          <div className="flex items-center justify-between text-slate-600">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
              <Wallet className="h-3.5 w-3.5 text-[#2356D8]" />
              收支成本构成
            </span>
            <span className="font-bold tabular-nums text-[#2356D8]">
              卖 ¥{(f.salesAmount / 10000).toFixed(1)}万
            </span>
          </div>
          <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
            <div
              className="bg-[#64748B]"
              style={{ width: `${purchaseShare}%` }}
              title={`采购成本 ${purchaseShare}%`}
            />
            <div
              className="bg-[#D97706]"
              style={{ width: `${expenseShare}%` }}
              title={`预计费用 ${expenseShare}%`}
            />
            <div
              className={isHealthy ? 'bg-[#0F8A5F]' : 'bg-[#DC2626]'}
              style={{ width: `${profitShare}%` }}
              title={`预估毛利 ${profitShare}%`}
            />
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1 text-[10.5px] tabular-nums">
            <div>
              <span className="text-slate-400">采购 </span>
              <span className="font-semibold text-slate-700">¥{(f.purchaseTotalAmount / 10000).toFixed(1)}万</span>
            </div>
            <div>
              <span className="text-slate-400">费用 </span>
              <span className="font-semibold text-[#B45309]">¥{(f.estimatedExpenseAmount / 10000).toFixed(1)}万</span>
            </div>
            <div className="text-right">
              <span className="text-slate-400">毛利 </span>
              <span className={`font-semibold ${isHealthy ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}`}>
                {profitShare}%
              </span>
            </div>
          </div>
        </div>

        {/* 卡片 3：销售折扣 vs 上游采购折扣剪刀差 */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
              <Percent className="h-3.5 w-3.5 text-[#4338CA]" />
              销采折扣剪刀差
            </span>
            <StatusBadge value={f.isSpecialPrice} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-lg bg-[#F8FAFC] px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">销售折扣</div>
              <div className="font-bold text-slate-900">{f.salesDiscountRate.toFixed(1)}%</div>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">采购折扣</div>
              <div className="font-bold text-[#1D46B8]">{f.avgPurchaseDiscountRate.toFixed(1)}%</div>
            </div>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
            <span>目录标准价 ¥{(f.salesStandardPriceTotal / 10000).toFixed(1)}万</span>
            <span className="font-semibold text-[#0F8A5F]">差值 +{discountSpread}pt</span>
          </div>
        </div>

        {/* 卡片 4：账期、付款习惯与服务类型 */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
              <TrendingUp className="h-3.5 w-3.5 text-[#0E7490]" />
              商务风控与服务
            </span>
            <StatusBadge value={f.serviceType} />
          </div>
          <div className="mt-2 space-y-1 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">客户等级 / 付款信用</span>
              <span className="font-semibold text-slate-800">
                {f.customerTier} · {f.customerPaymentHabit}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-slate-400">销售账期</span>
              <span className="truncate font-medium text-slate-700" title={f.salesPaymentCycle}>
                {f.salesPaymentCycle}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">项目性质</span>
              <span className="font-medium text-[#1D46B8]">{f.projectType}</span>
            </div>
          </div>
        </div>
      </div>

      {!isHealthy && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
          <span>
            风险提示：当前测算毛利率 <strong className="tabular-nums">{f.grossMarginRate.toFixed(1)}%</strong> 低于公司基准红线（{f.companyMarginRedline}%），系统已自动加签总经理终审节点并要求上传原厂特价批复截图。
          </span>
        </div>
      )}

      {/* 清单 1：设备报价与成本明细（已修复老系统重复“序号”列缺陷） */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-4 py-2.5">
          <span className="font-semibold text-slate-800">
            销售报价与单品毛利核算明细（{displayItems.length} 项 · 单一序号列）
          </span>
          <span className="text-[11px] tabular-nums text-slate-500">
            销售总额 ¥{f.salesAmount.toLocaleString('zh-CN')} · 采购成本 ¥{f.purchaseTotalAmount.toLocaleString('zh-CN')}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[780px] text-xs">
            <thead>
              <tr>
                <th className="w-10 py-2 pl-4 pr-2 text-center">序号</th>
                <th className="px-2.5 py-2">品牌 / 产品与型号</th>
                <th className="px-2.5 py-2 text-right">数量</th>
                <th className="px-2.5 py-2 text-right">目录 LIST 单价</th>
                <th className="px-2.5 py-2 text-right">采购成本单价</th>
                <th className="px-2.5 py-2 text-right">
                  {taxMode === 'incl' ? '销售含税单价' : '销售未税单价'}
                </th>
                <th className="px-2.5 py-2 text-right">销售折扣</th>
                <th className="px-2.5 py-2 text-right">销售小计</th>
                <th className="py-2 pl-2.5 pr-4 text-right">单品毛利率</th>
              </tr>
            </thead>
            <tbody>
              {displayItems.map((it, idx) => {
                const rate = it.taxRate || 13;
                const listP = stripTax(it.listPrice ?? Math.round(it.unitPrice / 0.78), rate);
                const cost = stripTax(it.costPrice ?? Math.round(it.unitPrice * (1 - rawF.grossMarginRate / 100)), 13);
                const unitP = stripTax(it.unitPrice, rate);
                const discPct = listP > 0 ? Number(((unitP / listP) * 100).toFixed(1)) : 100;
                const subtotal = it.qty * unitP;
                const itemMargin = unitP > 0 ? ((unitP - cost) / unitP) * 100 : 0;
                return (
                  <tr key={it.id} className="oa-row">
                    <td className="py-2.5 pl-4 pr-2 text-center font-mono text-[11px] text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="px-2.5 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge value={it.brand} />
                        <span className="font-semibold text-slate-900">{it.productName}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                          {rate}%税
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {it.model} · {it.spec}
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-700">
                      {it.qty} {it.unit}
                    </td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-400">
                      ¥{listP.toLocaleString('zh-CN')}
                    </td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-500">
                      ¥{cost.toLocaleString('zh-CN')}
                    </td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-800">
                      ¥{unitP.toLocaleString('zh-CN')}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#1D46B8]">
                      {discPct}%
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                      ¥{subtotal.toLocaleString('zh-CN')}
                    </td>
                    <td className="py-2.5 pl-2.5 pr-4 text-right font-bold tabular-nums">
                      <span className={itemMargin >= f.companyMarginRedline ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}>
                        {itemMargin.toFixed(1)}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 清单 2：上游供应商采购付款与原厂特价批复明细 */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-4 py-2.5">
          <span className="font-semibold text-slate-800">
            上游采购付款与原厂特价批复（{f.purchaseLines.length} 家供应商）
          </span>
          <span className="text-[11px] text-slate-400">点击批复号核验原厂邮件/系统凭证</span>
        </div>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[660px] text-xs">
            <thead>
              <tr>
                <th className="py-2 pl-4 pr-2.5">供应商名称</th>
                <th className="px-2.5 py-2">品牌线 / 联系人</th>
                <th className="px-2.5 py-2">采购账期</th>
                <th className="px-2.5 py-2 text-right">采购折扣</th>
                <th className="px-2.5 py-2 text-right">采购金额</th>
                <th className="py-2 pl-2.5 pr-4 text-right">原厂特价批复</th>
              </tr>
            </thead>
            <tbody>
              {f.purchaseLines.map((pl) => (
                <tr key={pl.id} className="oa-row">
                  <td className="py-2.5 pl-4 pr-2.5 font-semibold text-slate-900">
                    <div>{pl.supplierName}</div>
                    {pl.customOrderNo && (
                      <div className="font-mono text-[10.5px] font-normal text-slate-400">{pl.customOrderNo}</div>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 text-slate-600">
                    <div>{pl.brandLine}</div>
                    <div className="text-[11px] text-slate-400">
                      {pl.supplierContact} · {pl.supplierPhone}
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 text-slate-700">{pl.paymentCycle}</td>
                  <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#1D46B8]">
                    {pl.purchaseDiscountRate.toFixed(1)}%
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                    ¥{pl.purchaseAmount.toLocaleString('zh-CN')}
                  </td>
                  <td className="py-2.5 pl-2.5 pr-4 text-right">
                    <button
                      type="button"
                      onClick={() => setPreviewLine(pl)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#2356D8] hover:text-white"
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

      {/* 原厂批复凭证预览弹窗（含可视化凭证图与替换上传） */}
      <Modal
        open={Boolean(previewLine)}
        onClose={() => setPreviewLine(null)}
        title={`原厂特价批复凭证 · ${previewLine?.vendorApprovalNo || ''}`}
        subtitle={previewLine?.supplierName || ''}
        maxWidthClass="max-w-xl"
      >
        {previewLine && (() => {
          const uploaded = uploadedVouchers[previewLine.id];
          return (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] p-4">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
                  <span className="font-semibold text-slate-900">{props.customerName}</span>
                  <StatusBadge value={previewLine.isSpecialPurchase ? '特价单' : '正价单'} />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-slate-600">
                  <div>项目名称：{props.projectName}</div>
                  <div>品牌产品线：{previewLine.brandLine}</div>
                  <div>获批采购折扣：<strong className="tabular-nums text-[#1D46B8]">{previewLine.purchaseDiscountRate}%</strong></div>
                  <div>采购金额：<strong className="tabular-nums text-slate-900">¥{previewLine.purchaseAmount.toLocaleString('zh-CN')}</strong></div>
                  <div>采购账期：{previewLine.paymentCycle}</div>
                  <div>供应商接口：{previewLine.supplierContact} ({previewLine.supplierPhone})</div>
                </div>
              </div>

              {/* 凭证影像预览卡 */}
              <div className="overflow-hidden rounded-xl border border-[#CBD5E1] bg-white">
                <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F3F6FA] px-3.5 py-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <FileImage className="h-3.5 w-3.5 text-[#2356D8]" />
                    {uploaded ? `已上传凭证：${uploaded.name}` : `原厂渠道特价邮件批复截图_${previewLine.vendorApprovalNo || 'VDR'}.png`}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] hover:bg-[#EEF3FF]">
                    <Upload className="h-3 w-3" />
                    上传/替换凭证截图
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
                                previewUrl: typeof reader.result === 'string' ? reader.result : undefined,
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
                      <div>Subject: [特价批复通过] {previewLine.vendorApprovalNo || 'VDR-202612'} · {props.customerName}</div>
                      <div className="pt-1 font-sans text-slate-700">
                        经华南区渠道商务审批，同意该项目按目录价 <strong className="text-[#2356D8]">{previewLine.purchaseDiscountRate}%</strong> 执行特价供货，对应下单编号 {previewLine.customOrderNo || 'PO-202612'}，有效期至 2027-01-31。
                      </div>
                    </div>
                    <div className="pointer-events-none absolute bottom-3 right-4 -rotate-6 rounded border-2 border-[#0F8A5F]/70 px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#0F8A5F]">
                      VENDOR APPROVED
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[#0F8A5F]">
                原厂渠道系统已校验通过该报备特价单，价格有效期至 2027-01-31。
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
