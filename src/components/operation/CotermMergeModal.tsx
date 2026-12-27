import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CalendarRange, CheckCircle2, GitMerge } from 'lucide-react';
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
  onClose: () => void;
  onMerged: (result: CotermMergeConfirmResult) => void;
}

function defaultTargetAlignDate(items: RenewalItemView[]): string {
  let maxMs = Date.now();
  items.forEach((it) => {
    const ms = new Date(it.expiryDate).getTime();
    if (!Number.isNaN(ms) && ms > maxMs) maxMs = ms;
  });
  const base = new Date(maxMs);
  const year = base.getFullYear() + 1;
  return `${year}-12-31`;
}

function buildQuickDates(): Array<{ label: string; value: string }> {
  const nowYear = new Date().getFullYear();
  return [
    { label: `${nowYear + 1}年底`, value: `${nowYear + 1}-12-31` },
    { label: `${nowYear + 2}年中`, value: `${nowYear + 2}-06-30` },
    { label: `${nowYear + 2}年底`, value: `${nowYear + 2}-12-31` },
  ];
}

export const CotermMergeModal: React.FC<CotermMergeModalProps> = ({
  open,
  items,
  onClose,
  onMerged,
}) => {
  const [targetAlignDate, setTargetAlignDate] = useState('');
  const [remark, setRemark] = useState('');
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

  const quickDates = useMemo(() => buildQuickDates(), []);

  useEffect(() => {
    if (!open || items.length === 0) return;
    setTargetAlignDate(defaultTargetAlignDate(items));
    setRemark('');
    setErrorMsg(null);
  }, [open, items.map((i) => i.id).join(',')]);

  useEffect(() => {
    if (!open || !targetAlignDate || items.length < 2 || !isSameCustomer) {
      setPreview(null);
      return;
    }
    const controller = new AbortController();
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
  }, [open, targetAlignDate, items, isSameCustomer, primaryCustomerId, primaryCustomer, sources]);

  const hasZeroDaysLine = Boolean(preview?.lines.some((l) => l.prorateDays <= 0));

  const handleConfirm = async () => {
    if (!isSameCustomer || items.length < 2 || !targetAlignDate || submitting) return;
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
          remark: remark.trim() || undefined,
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
      onClose={onClose}
      title="续费拉齐合并续签"
      subtitle={primaryCustomer ? `${primaryCustomer} · 共 ${items.length} 项待合并` : ''}
      icon={<GitMerge className="h-4 w-4" />}
      tone="brand"
      maxWidthClass="max-w-2xl"
      footerLeft={
        preview ? (
          <span className="text-xs font-medium text-slate-600 tabular-nums">
            合并折算总额{' '}
            <strong className="text-sm font-bold text-[#2356D8]">
              ¥{preview.mergedTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
            </strong>
          </span>
        ) : undefined
      }
      footer={
        <>
          <button type="button" onClick={onClose} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button
            type="button"
            disabled={submitting || loadingPreview || !isSameCustomer || items.length < 2 || hasZeroDaysLine}
            onClick={handleConfirm}
            className="oa-btn-brand text-xs disabled:opacity-45"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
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
          <div className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4 text-[#2356D8]" />
            <label htmlFor="coterm-target-date" className="font-semibold text-slate-800">
              统一拉齐到期日
            </label>
            <input
              id="coterm-target-date"
              type="date"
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
                onClick={() => setTargetAlignDate(d.value)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  targetAlignDate === d.value
                    ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD]'
                    : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E6ECF5]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        {/* 逐项按天折算明细表 */}
        <div className="overflow-hidden border-t border-[#EDF2F7] tabular-nums">
          <div className="overflow-x-auto">
            <table className="oa-table w-full text-xs">
              <thead>
                <tr>
                  <th className="px-3.5 py-2">维保资产与原厂</th>
                  <th className="px-2.5 py-2">原到期日</th>
                  <th className="px-2.5 py-2 text-right">拉齐天数</th>
                  <th className="px-2.5 py-2 text-right">年标准费</th>
                  <th className="px-3.5 py-2 text-right">折算金额</th>
                </tr>
              </thead>
              <tbody>
                {loadingPreview ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                      正在按天折算续费金额...
                    </td>
                  </tr>
                ) : (preview?.lines || []).map((line) => (
                  <tr key={line.renewalId} className="oa-row">
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <VendorLogo brand={line.brand} size="xs" />
                        <span className="max-w-[200px] truncate font-semibold text-slate-900">
                          {line.title}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">
                        {line.code}
                        {line.snCode ? ` · SN ${line.snCode}` : ''}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 font-mono text-[11px] tabular-nums text-slate-600">
                      {line.originalExpiryDate}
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
                      ¥{line.annualAmount.toLocaleString('zh-CN')}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-bold tabular-nums text-[#2356D8]">
                      ¥{line.proratedAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {preview && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 text-[11.5px] tabular-nums">
              <span className="text-slate-500">
                合计 {preview.sourceCount} 项资产 · 平均拉齐周期 {preview.avgDays} 天
              </span>
              <span className="font-semibold text-slate-700">
                年费基数 ¥{preview.annualTotalAmount.toLocaleString('zh-CN')} →{' '}
                <strong className="text-[#0F8A5F]">
                  实签 ¥{preview.mergedTotalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                </strong>
              </span>
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block font-medium text-slate-600">合并签约备注（选填）</label>
          <input
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            placeholder="如：统一对齐至自然年底，便于客户一次性预算立项"
            className="oa-input w-full text-xs"
          />
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-[#DC2626]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    </Modal>
  );
};
