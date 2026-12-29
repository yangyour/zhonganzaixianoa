import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, CalendarRange, CheckCircle2, GitMerge, Loader2 } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import type { RenewalItemView } from '@/services/api/operation.api';
import {
  confirmCotermMerge,
  previewCotermMerge,
  type CotermMergeConfirmResult,
  type CotermMergePreviewResult,
  type CotermSourceRenewal,
} from '@/services/api/portalRenewUpgrade.api';

export interface CotermMergeModalProps {
  open: boolean;
  items: RenewalItemView[];
  amountMasked: boolean;
  onClose: () => void;
  onMerged: (result: CotermMergeConfirmResult) => void;
}

function getLatestExpiryYear(items: RenewalItemView[]): number {
  let maxYear = new Date().getFullYear();
  items.forEach((it) => {
    const ms = new Date(it.expiryDate).getTime();
    if (!Number.isNaN(ms)) {
      const y = new Date(ms).getFullYear();
      if (y > maxYear) maxYear = y;
    }
  });
  return maxYear;
}

function defaultTargetAlignDate(items: RenewalItemView[]): string {
  const year = getLatestExpiryYear(items) + 1;
  return `${year}-12-31`;
}

function buildQuickDates(items: RenewalItemView[]): Array<{ label: string; value: string }> {
  const baseYear = getLatestExpiryYear(items);
  return [
    { label: `${baseYear + 1}年中`, value: `${baseYear + 1}-06-30` },
    { label: `${baseYear + 1}年底`, value: `${baseYear + 1}-12-31` },
    { label: `${baseYear + 2}年底`, value: `${baseYear + 2}-12-31` },
  ];
}

export const CotermMergeModal: React.FC<CotermMergeModalProps> = ({
  open,
  items,
  amountMasked,
  onClose,
  onMerged,
}) => {
  const hideAmounts = amountMasked || items.some((item) => item.amountMasked);
  const [previewRetry, setPreviewRetry] = useState(0);
  const [targetAlignDate, setTargetAlignDate] = useState('');
  const [preview, setPreview] = useState<CotermMergePreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const uniqueCustomers = useMemo(
    () => Array.from(new Set(items.map((i) => i.customer))),
    [items]
  );
  const isSameCustomer = uniqueCustomers.length === 1;
  const primaryCustomer = uniqueCustomers[0] || '';
  const primaryCustomerId = items[0]?.customerId;

  const sources: CotermSourceRenewal[] = useMemo(
    () =>
      items.map((it) => ({
        id: it.id,
        code: it.code,
        title: it.title,
        customerId: it.customerId,
        customerName: it.customer,
        brand: it.brand,
        snCode: it.snCode,
        expiryDate: it.expiryDate,
        amount: it.amount,
      })),
    [items]
  );

  const quickDates = useMemo(() => buildQuickDates(items), [items]);

  useEffect(() => {
    if (!open || items.length === 0) return;
    setTargetAlignDate(defaultTargetAlignDate(items));
    setErrorMsg(null);
  }, [open, items.map((i) => i.id).join(',')]);

  useEffect(() => {
    if (!open || !targetAlignDate || items.length < 2 || !isSameCustomer) {
      setLoadingPreview(false);
      setErrorMsg(null);
      setPreview(null);
      return;
    }
    const controller = new AbortController();
    setPreview(null);
    setLoadingPreview(true);
    setErrorMsg(null);
    previewCotermMerge(
      {
        customerId: primaryCustomerId,
        customerName: primaryCustomer,
        renewalIds: items.map((i) => i.id),
        targetAlignDate,
      },
      sources,
      controller.signal
    )
      .then((res) => {
        if (!controller.signal.aborted) setPreview(res.data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setErrorMsg(err instanceof Error ? err.message : '折算预览加载失败');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingPreview(false);
      });
    return () => controller.abort();
  }, [open, previewRetry, targetAlignDate, items, isSameCustomer, primaryCustomerId, primaryCustomer, sources]);

  const hasZeroDaysLine = Boolean(preview?.lines.some((l) => l.prorateDays <= 0));

  const handleConfirm = async () => {
    if (!preview || preview.targetAlignDate !== targetAlignDate || !isSameCustomer || items.length < 2 || !targetAlignDate || submitting) return;
    if (hasZeroDaysLine) {
      setErrorMsg('目标到期日必须晚于所有选中续费单的原到期日');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await confirmCotermMerge(
        {
          customerId: primaryCustomerId,
          customerName: primaryCustomer,
          renewalIds: items.map((i) => i.id),
          targetAlignDate,
        },
        sources
      );
      onMerged(res.data);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '拉齐合并提交失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!submitting) onClose(); }}
      title="合并续费"
      subtitle={primaryCustomer ? `${primaryCustomer} · 共 ${items.length} 项待合并` : ''}
      icon={<GitMerge className="h-4 w-4" />}
      tone="brand"
      maxWidthClass="max-w-2xl"
      footerLeft={
        preview ? (
          <span className="text-xs font-medium text-slate-600 tabular-nums">
            合并折算总额{' '}
            <strong className="text-sm font-bold text-[#2356D8]">
              {hideAmounts ? '已隐藏' : `¥${preview.mergedTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`}
            </strong>
          </span>
        ) : undefined
      }
      footer={
        <>
          <button disabled={submitting} type="button" onClick={onClose} className="oa-btn-ghost text-xs active:scale-[0.98]">
            取消
          </button>
          <button
            type="button"
            disabled={!preview || preview.targetAlignDate !== targetAlignDate || submitting || loadingPreview || !isSameCustomer || items.length < 2 || hasZeroDaysLine}
            onClick={handleConfirm}
            className="oa-btn-brand text-xs active:scale-[0.98] disabled:opacity-45"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {submitting ? '生成合同中...' : '确认合并生成续约合同'}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {!isSameCustomer && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-medium text-[#DC2626]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>仅支持同一客户的续费单拉齐合并，当前勾选跨 {uniqueCustomers.length} 家客户。</span>
          </div>
        )}

        {/* 统一目标到期日选择 */}
        <div className="flex flex-col gap-2.5 border-b border-[#EDF2F7] pb-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarRange className="h-4 w-4 shrink-0 text-[#2356D8]" />
            <label htmlFor="coterm-target-date" className="font-semibold text-slate-800">
              目标对齐日期
            </label>
            <input
              id="coterm-target-date"
              type="date"
              disabled={submitting}
              aria-invalid={hasZeroDaysLine}
              value={targetAlignDate}
              onChange={(e) => setTargetAlignDate(e.target.value)}
              className="oa-input h-8 w-36 font-mono text-xs tabular-nums"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {quickDates.map((d) => (
              <button
                key={d.value}
                type="button"
                disabled={submitting}
                aria-pressed={targetAlignDate === d.value}
                onClick={() => setTargetAlignDate(d.value)}
                className={`min-h-8 rounded-full px-2.5 text-[11px] font-medium transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/35 ${
                  targetAlignDate === d.value
                    ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD]'
                    : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E6ECF5] hover:text-slate-900'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        {hasZeroDaysLine && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-[#B45309]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>请选择晚于所有原到期日的日期</span>
          </div>
        )}

        {!targetAlignDate && <div role="status" className="text-xs text-[#B45309]">请选择目标对齐日期</div>}
        {/* 逐项按天折算明细（桌面表格 + 手机清爽单层列表） */}
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white tabular-nums">
          {/* 桌面端表格 */}
          <div role="region" tabIndex={0} aria-label="续费折算明细" className="hidden overflow-x-auto sm:block">
            <table className="oa-table w-full min-w-[580px] text-xs">
              <thead>
                <tr>
                  <th className="px-3.5 py-2.5">维保资产与原厂</th>
                  <th className="px-2.5 py-2.5">到期对齐</th>
                  <th className="px-2.5 py-2.5 text-right">折算天数</th>
                  <th className="px-2.5 py-2.5 text-right">年标准费</th>
                  <th className="px-3.5 py-2.5 text-right">折算金额</th>
                </tr>
              </thead>
              <tbody>
                {loadingPreview ? (
                  Array.from({ length: Math.max(2, Math.min(items.length, 4)) }).map((_, idx) => (
                    <tr key={`sk-${idx}`} className="border-t border-[#EDF2F7]">
                      <td className="px-3.5 py-3">
                        <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
                        <div className="mt-1.5 h-3 w-24 animate-pulse rounded bg-slate-100" />
                      </td>
                      <td className="px-2.5 py-3">
                        <div className="h-3.5 w-32 animate-pulse rounded bg-slate-100" />
                      </td>
                      <td className="px-2.5 py-3">
                        <div className="ml-auto h-3.5 w-12 animate-pulse rounded bg-slate-100" />
                      </td>
                      <td className="px-2.5 py-3">
                        <div className="ml-auto h-3.5 w-16 animate-pulse rounded bg-slate-100" />
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="ml-auto h-4 w-20 animate-pulse rounded bg-slate-200/75" />
                      </td>
                    </tr>
                  ))
                ) : (
                  (preview?.lines || []).map((line) => (
                    <tr key={line.renewalId} className="oa-row">
                      <td className="px-3.5 py-2.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <VendorLogo brand={line.brand} size="xs" />
                          <span
                            className="max-w-[190px] truncate font-semibold text-slate-900"
                            title={line.title}
                          >
                            {line.title}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
                          {line.code}
                          {line.snCode ? ` · SN ${line.snCode}` : ''}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 font-mono text-[11px] tabular-nums">
                        <span className="inline-flex items-center gap-1 text-slate-600">
                          <span>{line.originalExpiryDate}</span>
                          <ArrowRight className="h-3 w-3 text-slate-300" />
                          <span className="font-semibold text-[#1D46B8]">
                            {preview?.targetAlignDate || targetAlignDate}
                          </span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums">
                        <span
                          className={
                            line.prorateDays <= 0 ? 'text-[#DC2626]' : 'text-slate-700'
                          }
                        >
                          {line.prorateDays} 天
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-slate-500">
                        {hideAmounts ? '已隐藏' : `¥${line.annualAmount.toLocaleString('zh-CN')}`}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-bold tabular-nums text-[#2356D8]">
                        {hideAmounts ? '已隐藏' : `¥${line.proratedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* 手机端无横向滚动卡片流 */}
          <div className="divide-y divide-[#EDF2F7] sm:hidden">
            {loadingPreview ? (
              Array.from({ length: Math.max(2, Math.min(items.length, 3)) }).map((_, idx) => (
                <div key={`msk-${idx}`} className="space-y-2 p-3">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200/80" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                </div>
              ))
            ) : (
              (preview?.lines || []).map((line) => (
                <div key={line.renewalId} className="space-y-1.5 px-3.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <VendorLogo brand={line.brand} size="xs" />
                      <span className="truncate font-semibold text-slate-900">{line.title}</span>
                    </div>
                    <span className="shrink-0 font-bold text-[#2356D8] tabular-nums">
                      {hideAmounts ? '已隐藏' : `¥${line.proratedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-500 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <span>{line.originalExpiryDate}</span>
                      <ArrowRight className="h-3 w-3 text-slate-300" />
                      <span className="font-semibold text-[#1D46B8]">
                        {preview?.targetAlignDate || targetAlignDate}
                      </span>
                    </span>
                    <span
                      className={`font-semibold ${
                        line.prorateDays <= 0 ? 'text-[#DC2626]' : 'text-slate-700'
                      }`}
                    >
                      {line.prorateDays} 天
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          {preview && !loadingPreview && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] bg-[#F7F9FC] px-3.5 py-2.5 text-[11.5px] tabular-nums"
            >
              <span className="text-slate-500">
                合计 {preview.sourceCount} 项资产 · 平均折算 {preview.avgDays} 天
              </span>
              {!hideAmounts && (
                <span className="font-semibold text-slate-700">
                  年费合计 ¥{preview.annualTotalAmount.toLocaleString('zh-CN')} ·{' '}
                  <strong className="text-[#0F8A5F]">
                    折算实签 ¥{preview.mergedTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                  </strong>
                </span>
              )}
            </motion.div>
          )}
        </div>

        {errorMsg && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
            {!preview && !loadingPreview && (
              <button type="button" onClick={() => setPreviewRetry((v) => v + 1)} className="oa-btn-subtle ml-auto min-h-8 text-xs">重试预览</button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
