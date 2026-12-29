import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Clock, Lock, TrendingDown, TrendingUp } from 'lucide-react';
import { ProgressBar } from '@/components/ui/StripeKit';
import {
  getContractTrueProfitability,
  getProjectTrueProfitability,
  type TrueProfitabilityHints,
  type TrueProfitabilityReport,
} from '@/services/api/commerceUpgrade.api';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface TrueMarginWaterfallCardProps {
  targetType: 'contract' | 'project';
  targetId: string;
  redlinePct?: number;
  hints?: TrueProfitabilityHints;
  compact?: boolean;
  className?: string;
}

function formatMoney(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  return abs >= 100_000
    ? `${sign}¥${(abs / 10000).toFixed(2)}万`
    : `${sign}¥${abs.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
}

const fmtDays = (days: number) => Number(days.toFixed(2)).toString();

export const TrueMarginWaterfallCard: React.FC<TrueMarginWaterfallCardProps> = ({
  targetType,
  targetId,
  redlinePct = 15,
  hints,
  compact = false,
  className = '',
}) => {
  const [report, setReport] = useState<TrueProfitabilityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);

  const salesHint = hints?.salesAmount;
  const purchaseHint = hints?.purchaseAmount;
  const marginHint = hints?.marginRate;
  const expenseHint = hints?.expenseEstimate;
  const maskedHint = hints?.masked;

  useEffect(() => {
    const onUpdated = (e: Event) => {
      const key = (e as CustomEvent<{ key?: string }>).detail?.key;
      if (!key || key === 'labor-cost-rates') setReloadTick((n) => n + 1);
    };
    window.addEventListener('zhonganoa:rules-updated', onUpdated);
    return () => window.removeEventListener('zhonganoa:rules-updated', onUpdated);
  }, []);

  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    setLoading(true);
    const resolvedHints: TrueProfitabilityHints = {
      salesAmount: salesHint,
      purchaseAmount: purchaseHint,
      marginRate: marginHint,
      expenseEstimate: expenseHint,
      masked: maskedHint,
    };
    const fetcher =
      targetType === 'contract'
        ? getContractTrueProfitability(targetId, resolvedHints)
        : getProjectTrueProfitability(targetId, resolvedHints);
    fetcher
      .then((res) => {
        if (!cancelled) setReport(res.data);
      })
      .catch(() => {
        if (!cancelled) setReport(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [targetType, targetId, salesHint, purchaseHint, marginHint, expenseHint, maskedHint, reloadTick]);

  if (loading && !report) {
    return (
      <div className={`rounded-xl border border-[#E2E8F0] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${className}`} aria-busy="true">
        <span className="oa-skeleton block h-4 w-36 rounded" />
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <span className="oa-skeleton block h-14 rounded-lg" />
          <span className="oa-skeleton block h-14 rounded-lg" />
          <span className="oa-skeleton block h-14 rounded-lg" />
        </div>
      </div>
    );
  }
  if (!report) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-xs text-slate-600">
        利润明细加载失败
        <button type="button" onClick={() => setReloadTick((n) => n + 1)} className="oa-btn-subtle min-h-8 px-3 text-xs">重试</button>
      </div>
    );
  }

  const isMasked = report.masked || Boolean(maskedHint);
  const { laborSummary } = report;
  const isLoss = !isMasked && report.trueOperatingProfit < 0;
  const isBelowRedline = !isMasked && (isLoss || report.trueOperatingMarginPct < redlinePct);
  const budgetPct =
    laborSummary.budgetManDays > 0
      ? Math.round((laborSummary.totalManDays / laborSummary.budgetManDays) * 100)
      : 0;
  const overrunDays =
    laborSummary.budgetManDays > 0
      ? Number((laborSummary.totalManDays - laborSummary.budgetManDays).toFixed(2))
      : 0;
  const baseMax = Math.max(
    Math.abs(report.grossProfit),
    Math.abs(report.afterExpenseProfit),
    Math.abs(report.trueOperatingProfit),
    1
  );

  const stages = [
    {
      key: 'gross',
      label: '商业毛利',
      profit: report.grossProfit,
      marginPct: report.grossMarginPct,
      deductText: `采购成本 ${formatMoney(report.purchaseCostExclTax)}`,
      barColor: '#2356D8',
      valueColor: 'text-slate-900',
    },
    {
      key: 'afterExpense',
      label: '扣报销净毛利',
      profit: report.afterExpenseProfit,
      marginPct: report.afterExpenseMarginPct,
      deductText: `已批报销 -${formatMoney(report.reimbursedExpense)}`,
      barColor: '#0E7490',
      valueColor: 'text-slate-900',
    },
    {
      key: 'trueProfit',
      label: '含工时真净利',
      profit: report.trueOperatingProfit,
      marginPct: report.trueOperatingMarginPct,
      deductText: `人天成本 -${formatMoney(laborSummary.totalLaborCost)}`,
      barColor: isBelowRedline ? '#DC2626' : '#0F8A5F',
      valueColor: isBelowRedline ? 'text-[#DC2626]' : 'text-[#0F8A5F]',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: EASE_OUT }}
      className={`overflow-hidden rounded-xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
        isBelowRedline ? 'border-rose-200/90' : 'border-[#E2E8F0]'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 sm:px-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-900">三层含工时真净利</span>
          {isMasked ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
              <Lock className="h-3 w-3" />金额已脱敏
            </span>
          ) : isBelowRedline ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-rose-200/90">
              <TrendingDown className="h-3 w-3" />{isLoss ? '亏损警示' : `低于红线 ${redlinePct}%`}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
              <TrendingUp className="h-3 w-3" />净利健康
            </span>
          )}
        </div>
        {!isMasked && (
          <span className="text-[11px] tabular-nums text-slate-500">
            不含税营收 <strong className="font-semibold text-slate-800">{formatMoney(report.revenueExclTax)}</strong>
          </span>
        )}
      </div>

      {isMasked ? (
        <div className="flex items-center gap-2.5 border-b border-[#EDF2F7] px-3.5 py-3 text-xs text-slate-600 sm:px-4">
          <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span>成本与利润已隐藏</span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {stages.map((st, idx) => {
              const barPct = Math.max(4, Math.min(100, Math.round((Math.max(0, st.profit) / baseMax) * 100)));
              const warn = st.key === 'trueProfit' && isBelowRedline;
              return (
                <div key={st.key} className={`min-w-0 ${compact ? 'px-3.5 py-2.5' : 'px-4 py-3'} ${warn ? 'bg-rose-50/35' : ''}`}>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#F1F5F9] font-mono text-[10px] font-bold text-slate-500">
                        {idx + 1}
                      </span>
                      <span>{st.label}</span>
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums ${
                        warn
                          ? 'bg-rose-50 text-[#DC2626]'
                          : st.key === 'trueProfit'
                          ? 'bg-emerald-50 text-[#0F8A5F]'
                          : 'bg-[#EEF3FF] text-[#1D46B8]'
                      }`}
                    >
                      {st.marginPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className={`mt-1.5 text-[16px] font-bold tracking-tight tabular-nums ${st.valueColor}`}>
                    {formatMoney(st.profit)}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${barPct}%` }}
                      transition={{ duration: 0.52, delay: idx * 0.06, ease: EASE_OUT }}
                      className="h-full rounded-full"
                      style={{
                        background: `linear-gradient(90deg, ${st.barColor}C4 0%, ${st.barColor} 100%)`,
                        boxShadow: `0 0 8px ${st.barColor}38`,
                      }}
                    />
                  </div>
                  <div className="mt-1.5 truncate text-[11px] tabular-nums text-slate-500">{st.deductText}</div>
                </div>
              );
            })}
          </div>
          {isBelowRedline && (
            <div className="flex items-start gap-2 border-t border-rose-200/80 bg-rose-50/60 px-3.5 py-2 text-[11.5px] leading-relaxed text-[#DC2626] sm:items-center sm:px-4">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 sm:mt-0" />
              <span className="tabular-nums">
                {isLoss
                  ? `扣除报销与技术人天后已亏损 ${formatMoney(Math.abs(report.trueOperatingProfit))}，请核查交付边界与人天投入。`
                  : `含工时真净利率 ${report.trueOperatingMarginPct.toFixed(1)}% 低于红线 ${redlinePct}%，建议严控现场人天消耗。`}
              </span>
            </div>
          )}
        </>
      )}

      <div className="flex flex-col gap-2 border-t border-[#EDF2F7] bg-[#FAFBFD]/65 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] tabular-nums text-slate-600">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
            <Clock className="h-3.5 w-3.5 text-[#2356D8]" />技术投入
          </span>
          <span>售前驻场 {fmtDays(laborSummary.presalesDays)} 天</span>
          <span className="hidden text-slate-300 sm:inline">+</span>
          <span>交付实施 {fmtDays(laborSummary.deliveryDays)} 天</span>
          <span className="hidden text-slate-300 sm:inline">+</span>
          <span>售后工单 {fmtDays(laborSummary.afterSalesTicketDays)} 天</span>
          <span className="hidden text-slate-300 sm:inline">=</span>
          <strong className={laborSummary.manDayOverrunWarning ? 'text-[#DC2626]' : 'text-slate-900'}>
            合计 {fmtDays(laborSummary.totalManDays)}
            {laborSummary.budgetManDays > 0 ? ` / 预算 ${fmtDays(laborSummary.budgetManDays)} 人天` : ' 人天'}
          </strong>
        </div>
        {laborSummary.budgetManDays > 0 && (
          <div className="flex shrink-0 items-center gap-2">
            <ProgressBar
              value={Math.min(100, budgetPct)}
              widthClass="w-24"
              showLabel={false}
              tone={laborSummary.manDayOverrunWarning ? 'rose' : budgetPct >= 85 ? 'amber' : 'brand'}
            />
            <span className={`text-[11px] font-semibold tabular-nums ${laborSummary.manDayOverrunWarning ? 'text-[#DC2626]' : 'text-slate-600'}`}>
              {laborSummary.manDayOverrunWarning && overrunDays > 0 ? `超预算 +${fmtDays(overrunDays)} 天` : `${budgetPct}%`}
            </span>
          </div>
        )}
      </div>
    </motion.div>
  );
};
