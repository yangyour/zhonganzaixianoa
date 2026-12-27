import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Building2, CheckCircle2, ChevronDown, CreditCard, Layers, ShoppingCart } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import { listSuppliers, type SupplierMasterRecord } from '@/services/api/assetChannel.api';
import { generateIdempotencyKey } from '@/services/api/commerce.api';
import {
  deriveContractLineItems,
  splitContractToPurchases,
  type SalesContractLineItem,
  type SplitPurchaseGroupInput,
  type SplitPurchaseResult,
} from '@/services/api/commerceUpgrade.api';
import type { HubRow } from '@/types/oa';

interface SplitPurchaseOrdersModalProps {
  open: boolean;
  contract: HubRow | null;
  remoteItems?: Array<Record<string, unknown>>;
  operatorName?: string;
  onClose: () => void;
  onSplitted: (result: SplitPurchaseResult) => void;
}

interface RowAllocation {
  supplierId: string;
  qty: number;
  unitCost: number;
}

export const SplitPurchaseOrdersModal: React.FC<SplitPurchaseOrdersModalProps> = ({
  open, contract, remoteItems, operatorName, onClose, onSplitted,
}) => {
  const [suppliers, setSuppliers] = useState<SupplierMasterRecord[]>([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);
  const [allocMap, setAllocMap] = useState<Record<string, RowAllocation>>({});
  const [groupExpiry, setGroupExpiry] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const lineItems: SalesContractLineItem[] = useMemo(
    () => (contract ? deriveContractLineItems(contract, remoteItems) : []),
    [contract, remoteItems]
  );

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoadingSuppliers(true);
    setError('');
    void listSuppliers({ status: '启用' }, controller.signal)
      .then((res) => { if (!controller.signal.aborted) setSuppliers(res.items); })
      .catch(() => { if (!controller.signal.aborted) setError('供应商档案加载失败'); })
      .finally(() => { if (!controller.signal.aborted) setLoadingSuppliers(false); });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open || !contract) return;
    const next: Record<string, RowAllocation> = {};
    lineItems.forEach((item) => {
      const remain = Math.max(0, item.qty - item.purchasedQty);
      const matched =
        suppliers.find((s) => s.brandLines.some((b) => b.toLowerCase() === item.brand.toLowerCase())) ||
        suppliers[0];
      next[item.id] = {
        supplierId: matched?.id || '',
        qty: remain,
        unitCost: item.costPrice ?? 0,
      };
    });
    setAllocMap(next);
  }, [open, contract, lineItems, suppliers]);

  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);

  const groupedPreview = useMemo(() => {
    const groups = new Map<string, {
      supplier: SupplierMasterRecord;
      items: Array<{ line: SalesContractLineItem; qty: number; unitCost: number }>;
      subtotal: number;
    }>();
    lineItems.forEach((line) => {
      const alloc = allocMap[line.id];
      const remain = Math.max(0, line.qty - line.purchasedQty);
      if (!alloc || alloc.qty <= 0 || remain <= 0 || !alloc.supplierId) return;
      const supplier = supplierMap.get(alloc.supplierId);
      if (!supplier) return;
      const safeQty = Math.min(remain, Math.max(0, Math.round(alloc.qty)));
      const safeCost = Math.max(0, Number(alloc.unitCost) || 0);
      const entry = groups.get(supplier.id) || { supplier, items: [], subtotal: 0 };
      entry.items.push({ line, qty: safeQty, unitCost: safeCost });
      entry.subtotal = Math.round((entry.subtotal + safeQty * safeCost) * 100) / 100;
      groups.set(supplier.id, entry);
    });
    return Array.from(groups.values());
  }, [lineItems, allocMap, supplierMap]);

  const totalOrderAmount = useMemo(
    () => Math.round(groupedPreview.reduce((s, g) => s + g.subtotal, 0) * 100) / 100,
    [groupedPreview]
  );

  const handleSubmit = async () => {
    if (!contract || groupedPreview.length === 0 || busy) return;
    if (groupedPreview.some(g => g.items.some(it => it.unitCost <= 0))) {
      setError('请填写采购单价');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const groups: SplitPurchaseGroupInput[] = groupedPreview.map((g) => ({
        supplierId: g.supplier.id,
        supplierName: g.supplier.name,
        expiryDate: groupExpiry[g.supplier.id] || undefined,
        items: g.items.map((it) => ({
          salesItemId: it.line.id, qty: it.qty, unitCost: it.unitCost,
          productName: it.line.productName, brand: it.line.brand,
        })),
      }));
      const res = await splitContractToPurchases(contract.id, {
        groups, contractCode: contract.code, contractTitle: contract.title,
        owner: operatorName, idempotencyKey: generateIdempotencyKey('split-po'),
      });
      onSplitted(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '拆单采购提交失败，请稍后重试');
    } finally { setBusy(false); }
  };

  const updateRow = (id: string, patch: Partial<RowAllocation>) => {
    setAllocMap((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || { supplierId: '', qty: 0, unitCost: 0 }), ...patch },
    }));
  };

  return (
    <Modal
      open={open && Boolean(contract)}
      onClose={() => { if (!busy) onClose(); }}
      title="拆单下发背靠背采购"
      subtitle={contract ? `${contract.code} · ${contract.customer}` : undefined}
      icon={<Layers className="h-4 w-4" />}
      maxWidthClass="max-w-4xl"
      footerLeft={groupedPreview.length > 0 ? (
        <span className="text-xs font-medium text-slate-600 tabular-nums">
          预计拆分 <strong className="text-[#2356D8]">{groupedPreview.length}</strong> 张采购单 · 合计{' '}
          <strong className="text-slate-900">¥{totalOrderAmount.toLocaleString('zh-CN')}</strong>
        </span>
      ) : null}
      footer={
        <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
          <button type="button" disabled={busy} onClick={onClose} className="oa-btn-ghost min-h-[38px] flex-1 justify-center text-xs sm:min-h-0 sm:flex-none">
            取消
          </button>
          <button type="button" disabled={busy || groupedPreview.length === 0} onClick={handleSubmit} className="oa-btn-brand min-h-[38px] flex-1 justify-center text-xs sm:min-h-0 sm:flex-none">
            <ShoppingCart className="h-3.5 w-3.5" />
            {busy ? '正在拆单...' : `一键生成 ${groupedPreview.length || 0} 张采购审批单`}
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[660px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold text-slate-500">
                <th className="py-2 pr-3">品牌与明细</th>
                <th className="py-2 px-2 text-right">总数 / 已采 / 待采</th>
                <th className="py-2 px-2">指定供应商（带出收款账户）</th>
                <th className="py-2 px-2 text-right">本次采购</th>
                <th className="py-2 pl-2 text-right">采购单价（元）</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {lineItems.map((item) => {
                const remain = Math.max(0, item.qty - item.purchasedQty);
                const alloc = allocMap[item.id] || { supplierId: '', qty: 0, unitCost: 0 };
                const sup = supplierMap.get(alloc.supplierId);
                return (
                  <tr key={item.id} className="align-top">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <VendorLogo brand={item.brand} size="xs" variant="tile" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{item.productName}</div>
                          {item.model && <div className="font-mono text-[11px] text-slate-400">{item.model}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      <span className="text-slate-700">{item.qty}</span>
                      <span className="mx-1 text-slate-300">/</span>
                      <span className="text-[#0F8A5F]">{item.purchasedQty}</span>
                      <span className="mx-1 text-slate-300">/</span>
                      <span className={remain > 0 ? 'font-bold text-[#2356D8]' : 'text-slate-400'}>{remain}</span>
                      <span className="ml-0.5 text-[10.5px] text-slate-400">{item.unit || '台'}</span>
                    </td>
                    <td className="py-2.5 px-2">
                      {remain === 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F8A5F]">
                          <CheckCircle2 className="h-3.5 w-3.5" />已全部采购
                        </span>
                      ) : (
                        <div className="space-y-1">
                          <div className="relative">
                            <select
                              disabled={loadingSuppliers || busy}
                              value={alloc.supplierId}
                              onChange={(e) => updateRow(item.id, { supplierId: e.target.value })}
                              className="oa-input h-8 appearance-none pr-7 text-xs"
                            >
                              <option value="">选择供应商</option>
                              {suppliers.map((s) => (
                                <option key={s.id} value={s.id}>{s.name}（{s.tier}）</option>
                              ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                          </div>
                          {sup && (
                            <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
                              <CreditCard className="h-3 w-3 shrink-0 text-slate-400" />
                              <span className="truncate">{sup.bank} · <span className="font-mono tabular-nums">{sup.account}</span></span>
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <input
                        type="number" min={0} max={remain} disabled={remain === 0 || busy}
                        value={alloc.qty}
                        onChange={(e) => updateRow(item.id, { qty: Math.min(remain, Math.max(0, Number(e.target.value) || 0)) })}
                        className="oa-input h-8 w-20 text-right text-xs tabular-nums"
                      />
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <input
                        type="number" min={0} step="0.01" disabled={remain === 0 || busy}
                        value={alloc.unitCost}
                        onChange={(e) => updateRow(item.id, { unitCost: Math.max(0, Number(e.target.value) || 0) })}
                        className="oa-input h-8 w-28 text-right text-xs tabular-nums"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {groupedPreview.length > 0 && (
          <div className="border-t border-[#E2E8F0] pt-3">
            <div className="mb-2 flex items-center justify-between text-[11.5px] font-semibold text-slate-700">
              <span>按供应商拆单预览（共 {groupedPreview.length} 张采购单）</span>
              <span className="font-normal text-slate-400">可为每张采购单单独设置付款到期日</span>
            </div>
            <div className="divide-y divide-[#EDF2F7]">
              {groupedPreview.map((g, idx) => (
                <div key={g.supplier.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-bold text-[#1D46B8] tabular-nums">
                        采购单 #{idx + 1}
                      </span>
                      <Building2 className="h-3.5 w-3.5 text-slate-400" />
                      <span className="font-semibold text-slate-900">{g.supplier.name}</span>
                      <span className="text-[11px] text-slate-400">{g.supplier.paymentTerm}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {g.supplier.bank} · <span className="font-mono tabular-nums">{g.supplier.account}</span> · {g.items.length} 项明细（共 {g.items.reduce((s, it) => s + it.qty, 0)} 件）
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <input
                      type="date"
                      aria-label={`${g.supplier.name} 付款到期日`}
                      value={groupExpiry[g.supplier.id] || ''}
                      onChange={(e) => setGroupExpiry((prev) => ({ ...prev, [g.supplier.id]: e.target.value }))}
                      className="oa-input h-8 w-36 text-xs tabular-nums"
                    />
                    <div className="w-28 text-right font-bold tabular-nums text-slate-900">
                      ¥{g.subtotal.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </Modal>
  );
};
