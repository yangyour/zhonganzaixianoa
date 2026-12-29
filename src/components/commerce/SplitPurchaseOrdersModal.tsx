import React, { useEffect, useMemo, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  Layers,
  Loader2,
  RotateCcw,
  ShoppingCart,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import { MoneyInput } from '@/components/ui/OverlayFormKit';
import { useMediaQuery } from '@/hooks/useViewport';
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

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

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

const fmtMoney = (v: number) =>
  `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const SplitPurchaseOrdersModal: React.FC<SplitPurchaseOrdersModalProps> = ({
  open,
  contract,
  remoteItems,
  operatorName,
  onClose,
  onSplitted,
}) => {
  const [suppliers, setSuppliers] = useState<SupplierMasterRecord[]>([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);
  const [allocMap, setAllocMap] = useState<Record<string, RowAllocation>>({});
  const [groupExpiry, setGroupExpiry] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isMobileTable = useMediaQuery('(max-width: 767px)');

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
      .then((res) => {
        if (!controller.signal.aborted) setSuppliers(res.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('供应商档案加载失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSuppliers(false);
      });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open || !contract) return;
    const next: Record<string, RowAllocation> = {};
    lineItems.forEach((item) => {
      const remain = Math.max(0, item.qty - item.purchasedQty);
      const matched =
        suppliers.find((s) =>
          s.brandLines.some((b) => b.toLowerCase() === item.brand.toLowerCase())
        ) || suppliers[0];
      next[item.id] = {
        supplierId: matched?.id || '',
        qty: remain,
        unitCost: item.costPrice ?? 0,
      };
    });
    setAllocMap(next);
  }, [open, contract, lineItems, suppliers]);

  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const supplierSelectOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        label: s.name,
        searchText: `${s.name} ${s.tier} ${s.paymentTerm} ${s.bank}`.toLowerCase(),
        supplier: s,
      })),
    [suppliers]
  );

  const allocationSummary = useMemo(() => {
    let totalRemaining = 0;
    let totalAllocated = 0;
    let missingSupplierRows = 0;
    let missingCostRows = 0;

    lineItems.forEach((line) => {
      const remain = Math.max(0, line.qty - line.purchasedQty);
      totalRemaining += remain;
      if (remain <= 0) return;
      const alloc = allocMap[line.id];
      const safeQty = Math.min(remain, Math.max(0, Math.round(alloc?.qty || 0)));
      totalAllocated += safeQty;
      if (safeQty > 0) {
        if (!alloc?.supplierId) missingSupplierRows += 1;
        if ((Number(alloc?.unitCost) || 0) <= 0) missingCostRows += 1;
      }
    });

    return {
      totalRemaining,
      totalAllocated,
      unallocated: Math.max(0, totalRemaining - totalAllocated),
      missingSupplierRows,
      missingCostRows,
    };
  }, [lineItems, allocMap]);

  const groupedPreview = useMemo(() => {
    const groups = new Map<
      string,
      {
        supplier: SupplierMasterRecord;
        items: Array<{ line: SalesContractLineItem; qty: number; unitCost: number }>;
        subtotal: number;
      }
    >();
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

  const handleFillAllRemaining = () => {
    setError('');
    setAllocMap((prev) => {
      const next = { ...prev };
      lineItems.forEach((item) => {
        const remain = Math.max(0, item.qty - item.purchasedQty);
        const cur = next[item.id] || { supplierId: suppliers[0]?.id || '', qty: 0, unitCost: item.costPrice ?? 0 };
        next[item.id] = { ...cur, qty: remain };
      });
      return next;
    });
  };

  const handleClearAllQty = () => {
    setError('');
    setAllocMap((prev) => {
      const next = { ...prev };
      lineItems.forEach((item) => {
        if (next[item.id]) next[item.id] = { ...next[item.id], qty: 0 };
      });
      return next;
    });
  };

  const handleSubmit = async () => {
    if (!contract || groupedPreview.length === 0 || busy) return;
    if (groupedPreview.some((g) => g.items.some((it) => it.unitCost <= 0))) {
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
          salesItemId: it.line.id,
          qty: it.qty,
          unitCost: it.unitCost,
          productName: it.line.productName,
          brand: it.line.brand,
        })),
      }));
      const res = await splitContractToPurchases(contract.id, {
        groups,
        contractCode: contract.code,
        contractTitle: contract.title,
        owner: operatorName,
        idempotencyKey: generateIdempotencyKey('split-po'),
      });
      onSplitted(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '拆单采购提交失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  const updateRow = (id: string, patch: Partial<RowAllocation>) => {
    setError('');
    setAllocMap((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || { supplierId: '', qty: 0, unitCost: 0 }), ...patch },
    }));
  };

  const allDone = allocationSummary.totalRemaining === 0;

  return (
    <Modal
      open={open && Boolean(contract)}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="拆单下发采购"
      subtitle={contract ? `${contract.code} · ${contract.customer}` : undefined}
      icon={<Layers className="h-4 w-4" />}
      maxWidthClass="max-w-4xl"
      footerLeft={
        groupedPreview.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-medium text-slate-600 tabular-nums">
            <span>
              生成 <strong className="text-[#2356D8]">{groupedPreview.length}</strong> 张采购单
            </span>
            <span className="text-slate-300">·</span>
            <span>
              合计 <strong className="text-slate-900">{fmtMoney(totalOrderAmount)}</strong>
            </span>
          </div>
        ) : (
          <span className="text-xs text-slate-400">{allDone ? '没有待采购的产品' : '请分配采购数量并填写供应商和单价'}</span>
        )
      }
      footer={
        <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="oa-btn-ghost min-h-[38px] flex-1 justify-center text-xs active:scale-[0.98] sm:min-h-0 sm:flex-none"
          >
            取消
          </button>
          <button
            type="button"
            disabled={
              busy ||
              groupedPreview.length === 0 ||
              allocationSummary.missingCostRows > 0 ||
              allocationSummary.missingSupplierRows > 0
            }
            onClick={handleSubmit}
            className="oa-btn-brand min-h-[38px] flex-1 justify-center text-xs active:scale-[0.98] sm:min-h-0 sm:flex-none"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShoppingCart className="h-3.5 w-3.5" />
            )}
            <span>
              {busy ? '拆单提交中' : groupedPreview.length ? `生成 ${groupedPreview.length} 张采购审批单` : '生成采购审批单'}
            </span>
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {/* 顶部待采分配状态条 */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8FAFD] px-3.5 py-2.5 ring-1 ring-[#E2E8F0]">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 tabular-nums">
            <span className="text-slate-500">
              待采总数{' '}
              <strong className="font-semibold text-slate-900">
                {allocationSummary.totalRemaining}
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-500">
              本次分配{' '}
              <strong className="font-semibold text-[#2356D8]">
                {allocationSummary.totalAllocated}
              </strong>
            </span>
            {allDone ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                <CheckCircle2 className="h-3 w-3" />
                已分配完毕
              </span>
            ) : allocationSummary.unallocated === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                <CheckCircle2 className="h-3 w-3" />
                已全部分配
              </span>
            ) : (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200/80">
                尚余 {allocationSummary.unallocated} 件未分配
              </span>
            )}
          </div>

          {!allDone && (
            <div className="flex items-center gap-1.5">
              {allocationSummary.unallocated > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleFillAllRemaining}
                  className="rounded-md bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FE] active:scale-[0.98]"
                >
                  全部填满
                </button>
              )}
              {allocationSummary.totalAllocated > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleClearAllQty}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-200/60 hover:text-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  清零
                </button>
              )}
            </div>
          )}
        </div>

        {/* 商品行分配区：桌面/平板表格视图 vs 手机端单层分割视图 */}
        {!isMobileTable ? (
        <div className="overflow-x-auto rounded-xl border border-[#DCE4F0] bg-white">
          <table className="oa-table w-full min-w-[740px] text-left text-xs">
            <thead>
              <tr>
                <th className="py-2.5 pl-3 pr-2">品牌与明细</th>
                <th className="px-2 py-2.5 text-right">总数 / 已采 / 待采</th>
                <th className="w-[240px] px-2 py-2.5">指定供应商</th>
                <th className="w-24 px-2 py-2.5 text-right">本次采购</th>
                <th className="w-32 px-2 py-2.5 text-right">采购单价</th>
                <th className="w-28 py-2.5 pl-2 pr-3 text-right">行小计</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {lineItems.map((item) => {
                const remain = Math.max(0, item.qty - item.purchasedQty);
                const alloc = allocMap[item.id] || { supplierId: '', qty: 0, unitCost: 0 };
                const sup = supplierMap.get(alloc.supplierId);
                const rowSubtotal = Math.round((alloc.qty || 0) * (alloc.unitCost || 0) * 100) / 100;
                const needSupplier = remain > 0 && alloc.qty > 0 && !alloc.supplierId;
                const needCost = remain > 0 && alloc.qty > 0 && alloc.unitCost <= 0;

                return (
                  <tr key={item.id} className="align-top transition-colors hover:bg-[#F8FAFF]/75">
                    <td className="py-2.5 pl-3 pr-2">
                      <div className="flex items-start gap-2">
                        <VendorLogo brand={item.brand} size="xs" variant="tile" className="mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{item.productName}</div>
                          {item.model && (
                            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                              {item.model}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
                      <span className="text-slate-700">{item.qty}</span>
                      <span className="mx-1 text-slate-300">/</span>
                      <span className="text-[#0F8A5F]">{item.purchasedQty}</span>
                      <span className="mx-1 text-slate-300">/</span>
                      <span className={remain > 0 ? 'font-bold text-[#2356D8]' : 'text-slate-400'}>
                        {remain}
                      </span>
                      <span className="ml-0.5 text-[10.5px] text-slate-400">
                        {item.unit || '台'}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      {remain === 0 ? (
                        <span className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-[#0F8A5F]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          已全部采购
                        </span>
                      ) : loadingSuppliers ? (
                        <span className="oa-skeleton block h-7 w-full rounded-lg" />
                      ) : (
                        <div className="space-y-1">
                          <Select
                            aria-label={`${item.productName} 供应商`}
                            size="small"
                            showSearch
                            disabled={busy}
                            popupMatchSelectWidth={false}
                            status={needSupplier ? 'warning' : undefined}
                            placeholder="选择供应商"
                            value={alloc.supplierId || undefined}
                            onChange={(val) => updateRow(item.id, { supplierId: val || '' })}
                            optionFilterProp="searchText"
                            options={supplierSelectOptions}
                            className="oa-antd-select-xs w-full"
                            styles={{ popup: { root: { minWidth: 260, maxWidth: 'calc(100vw - 24px)' } } }}
                            optionRender={(oriOption) => {
                              const s = (oriOption.data as (typeof supplierSelectOptions)[number]).supplier;
                              return (
                                <div className="flex items-center justify-between gap-2 py-0.5">
                                  <div className="min-w-0">
                                    <div className="truncate text-xs font-semibold text-slate-900">
                                      {s.name}
                                    </div>
                                    <div className="truncate text-[10.5px] text-slate-400">
                                      {s.paymentTerm} · {s.bank}
                                    </div>
                                  </div>
                                  <span className="shrink-0 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                                    {s.tier}
                                  </span>
                                </div>
                              );
                            }}
                          />
                          {sup && (
                            <div className="flex items-center gap-1.5 pl-0.5 text-[10.5px] text-slate-500">
                              <CreditCard className="h-3 w-3 shrink-0 text-slate-400" />
                              <span className="truncate">
                                {sup.bank} ·{' '}
                                <span className="font-mono tabular-nums">{sup.account}</span>
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <MoneyInput
                        ariaLabel={`${item.productName} 采购数量`}
                        surface="cell"
                        prefix=""
                        step="1"
                        min={0}
                        max={remain}
                        disabled={remain === 0 || busy}
                        value={alloc.qty}
                        onChange={(raw) =>
                          updateRow(item.id, {
                            qty: Math.min(remain, Math.max(0, Math.round(Number(raw) || 0))),
                          })
                        }
                      />
                    </td>
                    <td className="px-2 py-2 text-right">
                      <MoneyInput
                        ariaLabel={`${item.productName} 采购单价`}
                        surface="cell"
                        disabled={remain === 0 || busy}
                        status={needCost ? 'error' : 'default'}
                        value={alloc.unitCost}
                        onChange={(raw) =>
                          updateRow(item.id, {
                            unitCost: Math.max(0, Number(raw) || 0),
                          })
                        }
                      />
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-2 pr-3 text-right font-semibold tabular-nums text-slate-900">
                      {alloc.qty > 0 ? fmtMoney(rowSubtotal) : <span className="text-slate-300">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        ) : (
        <div className="divide-y divide-[#EDF2F7]">
          {lineItems.map((item) => {
            const remain = Math.max(0, item.qty - item.purchasedQty);
            const alloc = allocMap[item.id] || { supplierId: '', qty: 0, unitCost: 0 };
            const rowSubtotal = Math.round((alloc.qty || 0) * (alloc.unitCost || 0) * 100) / 100;
            const needCost = remain > 0 && alloc.qty > 0 && alloc.unitCost <= 0;

            return (
              <div key={item.id} className="space-y-2.5 py-3 first:pt-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <VendorLogo brand={item.brand} size="xs" variant="tile" className="mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{item.productName}</div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                        总 {item.qty} · 已采 {item.purchasedQty} ·{' '}
                        <strong className={remain > 0 ? 'text-[#2356D8]' : 'text-slate-400'}>
                          待采 {remain}
                        </strong>
                      </div>
                    </div>
                  </div>
                  {alloc.qty > 0 && (
                    <span className="shrink-0 font-bold tabular-nums text-slate-900">
                      {fmtMoney(rowSubtotal)}
                    </span>
                  )}
                </div>

                {remain === 0 ? (
                  <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F8A5F]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    已全部采购
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Select
                      aria-label={`${item.productName} 供应商`}
                      showSearch
                      disabled={loadingSuppliers || busy}
                      status={alloc.qty > 0 && !alloc.supplierId ? 'warning' : undefined}
                      placeholder="选择供应商"
                      value={alloc.supplierId || undefined}
                      onChange={(val) => updateRow(item.id, { supplierId: val || '' })}
                      optionFilterProp="searchText"
                      options={supplierSelectOptions}
                      className="w-full"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="mb-1 block text-[11px] text-slate-500">本次采购数</span>
                        <MoneyInput
                          ariaLabel={`${item.productName} 采购数量`}
                          prefix=""
                          step="1"
                          min={0}
                          max={remain}
                          disabled={busy}
                          value={alloc.qty}
                          onChange={(raw) =>
                            updateRow(item.id, {
                              qty: Math.min(remain, Math.max(0, Math.round(Number(raw) || 0))),
                            })
                          }
                        />
                      </div>
                      <div>
                        <span className="mb-1 block text-[11px] text-slate-500">采购单价（元）</span>
                        <MoneyInput
                          ariaLabel={`${item.productName} 采购单价`}
                          disabled={busy}
                          status={needCost ? 'error' : 'default'}
                          value={alloc.unitCost}
                          onChange={(raw) =>
                            updateRow(item.id, {
                              unitCost: Math.max(0, Number(raw) || 0),
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        )}

        {/* 按供应商自动合并的采购单预览 */}
        <AnimatePresence initial={false}>
          {groupedPreview.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="border-t border-[#E2E8F0] pt-3.5"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <span className="font-semibold text-slate-800">
                  按供应商合并预览（{groupedPreview.length} 张采购单）
                </span>
                <span className="text-[11px] text-slate-400">可单独设定付款到期日</span>
              </div>

              <div className="divide-y divide-[#EDF2F7]">
                <AnimatePresence initial={false}>
                  {groupedPreview.map((g, idx) => (
                    <motion.div
                      key={g.supplier.id}
                      layout
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18, ease: EASE_OUT }}
                      className="flex flex-col gap-2.5 py-3 first:pt-1.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums text-[#1D46B8]">
                            采购单 #{idx + 1}
                          </span>
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="truncate font-semibold text-slate-900">
                            {g.supplier.name}
                          </span>
                          <span className="rounded-full bg-[#F3F6FA] px-2 py-px text-[10.5px] font-medium text-slate-500">
                            {g.supplier.paymentTerm}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                          <span>
                            {g.supplier.bank} ·{' '}
                            <span className="font-mono tabular-nums">{g.supplier.account}</span>
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="tabular-nums">
                            {g.items.length} 项（共 {g.items.reduce((s, it) => s + it.qty, 0)} 件）
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 sm:justify-end">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                          <Calendar className="h-3.5 w-3.5 text-slate-400" />
                          <input
                            disabled={busy}
                            type="date"
                            aria-label={`${g.supplier.name} 付款到期日`}
                            value={groupExpiry[g.supplier.id] || ''}
                            onChange={(e) =>
                              setGroupExpiry((prev) => ({
                                ...prev,
                                [g.supplier.id]: e.target.value,
                              }))
                            }
                            className="oa-input h-8 w-36 text-xs tabular-nums"
                          />
                        </label>
                        <div className="min-w-[100px] text-right text-[13px] font-bold tabular-nums text-slate-900">
                          {fmtMoney(g.subtotal)}
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 校验与错误提示 */}
        {(error || allocationSummary.missingSupplierRows > 0 || allocationSummary.missingCostRows > 0) && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>
                {error || [
                  allocationSummary.missingSupplierRows > 0 && `${allocationSummary.missingSupplierRows} 项未选供应商`,
                  allocationSummary.missingCostRows > 0 && `${allocationSummary.missingCostRows} 项未填单价`,
                ].filter(Boolean).join('，')}
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
};
