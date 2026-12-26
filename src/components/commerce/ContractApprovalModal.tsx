import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, FileSignature, ShoppingCart } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { listScopedCustomers } from '@/services/api/customer.api';
import {
  createPurchaseOrder,
  generateIdempotencyKey,
  listSalesContracts,
  saleApproved,
  submitSalesContract,
} from '@/services/api/commerce.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { HubRow } from '@/types/oa';

interface Props {
  purchase: boolean;
  sale?: HubRow;
  onClose: () => void;
  onSubmitted: () => void;
}

export const ContractApprovalModal: React.FC<Props> = ({
  purchase,
  sale,
  onClose,
  onSubmitted,
}) => {
  const { pushToast } = useOAStore();
  const [title, setTitle] = useState(sale?.title || '');
  const [party, setParty] = useState(sale?.code || '');
  const [supplier, setSupplier] = useState('');
  const [brand, setBrand] = useState(sale?.brand || '');
  const [amount, setAmount] = useState('');
  const dueInput = useRef<HTMLInputElement>(null);
  const [expiryDate, setExpiryDate] = useState('');
  const [term, setTerm] = useState('0');
  const [businessType, setBusinessType] = useState('自产');
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef({ body: '', key: '' });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      if (sale) return [{ id: sale.code, name: sale.code + ' · ' + sale.title }];
      if (purchase) {
        const result = await listSalesContracts({ pageSize: 200, allPages: true }, [], signal);
        return result.data.items
          .filter((r) => saleApproved(r) && r.status !== '已完成')
          .map((r) => ({ id: r.code, name: r.code + ' · ' + r.title }));
      }
      const result = await listScopedCustomers(
        { pageSize: 200 },
        { signal, fallbackCustomers: [] }
      );
      if (result.source !== 'remote') throw new Error();
      return result.data.items;
    }
    void load()
      .then((rows) => {
        if (!signal.aborted) setOptions(rows);
      })
      .catch(() => {
        if (!signal.aborted) setError(purchase ? '销售合同加载失败' : '客户加载失败');
      });
    return () => controller.abort();
  }, [purchase, sale]);

  const valid =
    title.trim() &&
    party &&
    (!purchase || supplier.trim()) &&
    /^[0-9]{1,12}([.][0-9]{1,2})?$/.test(amount) &&
    Number(amount) > 0 &&
    /^[0-9]{1,5}$/.test(term);

  const submit = async () => {
    if (!valid || busy || dueInput.current?.reportValidity() === false) return;
    setBusy(true);
    setError('');
    const fields = { title: title.trim(), brand: brand.trim(), amount: Number(amount) };
    const body = JSON.stringify([fields, party, supplier, businessType, term, expiryDate]);
    if (attempt.current.body !== body) {
      attempt.current = { body, key: generateIdempotencyKey('contract') };
    }
    const idempotencyKey = attempt.current.key;
    try {
      if (purchase) {
        await createPurchaseOrder({
          ...fields,
          supplierName: supplier.trim(),
          linkedContractCode: party,
          expiryDate: expiryDate || undefined,
          idempotencyKey,
        });
      } else {
        await submitSalesContract({
          ...fields,
          customerId: party,
          businessType,
          paymentTermDays: Number(term),
          idempotencyKey,
        });
      }
      pushToast('已提交审批', 'success');
      onSubmitted();
    } catch (err) {
      setError(
        purchase && err instanceof Error && err.message.includes('403')
          ? '请由有采购权限的销售合同负责人提交'
          : '未确认提交结果，请核对合同后重试'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={purchase ? '新增采购合同' : '新增销售合同'}
      icon={
        purchase ? (
          <ShoppingCart className="h-4 w-4" />
        ) : (
          <FileSignature className="h-4 w-4" />
        )
      }
      maxWidthClass="max-w-xl"
      footer={
        <div className="flex w-full items-center justify-end gap-2 pb-[env(safe-area-inset-bottom)] sm:w-auto">
          <button
            type="button"
            className="oa-btn-ghost min-h-[40px] flex-1 justify-center text-xs sm:min-h-0 sm:flex-none"
            disabled={busy}
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="button"
            className="oa-btn-brand min-h-[40px] flex-1 justify-center text-xs sm:min-h-0 sm:flex-none"
            disabled={!valid || busy}
            onClick={submit}
          >
            {busy ? '提交中...' : '提交审批'}
          </button>
        </div>
      }
    >
      <fieldset
        disabled={busy}
        className="grid grid-cols-1 gap-3.5 text-xs text-slate-700 sm:grid-cols-2 sm:gap-4"
      >
        <label className="block min-w-0 sm:col-span-2">
          <span className="font-medium text-slate-700">
            合同名称 <span className="text-[#DC2626]">*</span>
          </span>
          <input
            className="oa-input mt-1.5 min-h-[40px] text-[13px] sm:min-h-0 sm:text-xs"
            placeholder="请输入合同完整名称"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <label className="block min-w-0 sm:col-span-2">
          <span className="font-medium text-slate-700">
            {purchase ? '关联销售合同' : '合同客户'} <span className="text-[#DC2626]">*</span>
          </span>
          <div className="relative mt-1.5">
            <select
              className="oa-input min-h-[40px] appearance-none pr-8 text-[13px] sm:min-h-0 sm:text-xs"
              value={party}
              onChange={(e) => setParty(e.target.value)}
            >
              <option value="">请选择</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          </div>
        </label>

        {purchase && (
          <>
            <label className="block min-w-0">
              <span className="font-medium text-slate-700">
                供应商 <span className="text-[#DC2626]">*</span>
              </span>
              <input
                className="oa-input mt-1.5 min-h-[40px] text-[13px] sm:min-h-0 sm:text-xs"
                placeholder="供应商全称"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
              />
            </label>
            <label className="block min-w-0">
              <span className="font-medium text-slate-700">付款到期日</span>
              <input
                className="oa-input mt-1.5 min-h-[40px] text-[13px] tabular-nums sm:min-h-0 sm:text-xs"
                type="date"
                ref={dueInput}
                max="9999-12-31"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
            </label>
          </>
        )}

        <label className="block min-w-0">
          <span className="font-medium text-slate-700">
            合同金额（元） <span className="text-[#DC2626]">*</span>
          </span>
          <input
            className="oa-input mt-1.5 min-h-[40px] text-[13px] tabular-nums sm:min-h-0 sm:text-xs"
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>

        <label className="block min-w-0">
          <span className="font-medium text-slate-700">品牌</span>
          <input
            className="oa-input mt-1.5 min-h-[40px] text-[13px] sm:min-h-0 sm:text-xs"
            placeholder="如 华为 / 深信服"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
          />
        </label>

        {!purchase && (
          <>
            <label className="block min-w-0">
              <span className="font-medium text-slate-700">业务类型</span>
              <div className="relative mt-1.5">
                <select
                  className="oa-input min-h-[40px] appearance-none pr-8 text-[13px] sm:min-h-0 sm:text-xs"
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value)}
                >
                  <option>自产</option>
                  <option>过单</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              </div>
            </label>
            <label className="block min-w-0">
              <span className="font-medium text-slate-700">账期（天）</span>
              <input
                className="oa-input mt-1.5 min-h-[40px] text-[13px] tabular-nums sm:min-h-0 sm:text-xs"
                type="number"
                min={0}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
          </>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200 sm:col-span-2"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </fieldset>
    </Modal>
  );
};
