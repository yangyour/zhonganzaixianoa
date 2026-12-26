import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { listScopedCustomers } from '@/services/api/customer.api';
import {
  createPurchaseOrder, generateIdempotencyKey, listSalesContracts, saleApproved, submitSalesContract,
} from '@/services/api/commerce.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { HubRow } from '@/types/oa';

interface Props {
  purchase: boolean;
  sale?: HubRow;
  onClose: () => void;
  onSubmitted: () => void;
}

export const ContractApprovalModal: React.FC<Props> = ({ purchase, sale, onClose, onSubmitted }) => {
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
        return result.data.items.filter(r => saleApproved(r) && r.status !== '已完成')
          .map(r => ({ id: r.code, name: r.code + ' · ' + r.title }));
      }
      const result = await listScopedCustomers({ pageSize: 200 }, { signal, fallbackCustomers: [] });
      if (result.source !== 'remote') throw new Error();
      return result.data.items;
    }
    void load().then(rows => {
      if (!signal.aborted) setOptions(rows);
    }).catch(() => {
      if (!signal.aborted) setError(purchase ? '销售合同加载失败' : '客户加载失败');
    });
    return () => controller.abort();
  }, [purchase, sale]);

  const valid = title.trim() && party && (!purchase || supplier.trim()) &&
    /^[0-9]{1,12}([.][0-9]{1,2})?$/.test(amount) && Number(amount) > 0 && /^[0-9]{1,5}$/.test(term);
  const submit = async () => {
    if (!valid || busy || dueInput.current?.reportValidity() === false) return;
    setBusy(true);
    setError('');
    const fields = { title: title.trim(), brand: brand.trim(), amount: Number(amount) };
    const body = JSON.stringify([fields, party, supplier, businessType, term, expiryDate]);
    if (attempt.current.body !== body) attempt.current = { body, key: generateIdempotencyKey('contract') };
    const idempotencyKey = attempt.current.key;
    try {
      if (purchase) {
        await createPurchaseOrder({ ...fields, supplierName: supplier.trim(), linkedContractCode: party, expiryDate: expiryDate || undefined, idempotencyKey });
      } else {
        await submitSalesContract({ ...fields, customerId: party, businessType, paymentTermDays: Number(term), idempotencyKey });
      }
      pushToast('已提交审批', 'success');
      onSubmitted();
    } catch (err) {
      setError(purchase && err instanceof Error && err.message.includes('403')
        ? '请由有采购权限的销售合同负责人提交' : '未确认提交结果，请核对合同后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title={purchase ? '新增采购合同' : '新增销售合同'}
      footer={<>
        <button className="oa-btn-ghost" disabled={busy} onClick={onClose}>取消</button>
        <button className="oa-btn-brand" disabled={!valid || busy} onClick={submit}>{busy ? '提交中' : '提交审批'}</button>
      </>}>
      <fieldset disabled={busy} className="grid grid-cols-2 gap-4 text-xs text-slate-700">
        <label className="col-span-2">合同名称<input className="oa-input mt-1" value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label className="col-span-2">{purchase ? '关联销售合同' : '合同客户'}
          <select className="oa-input mt-1" value={party} onChange={e => setParty(e.target.value)}>
            <option value="">请选择</option>
            {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        {purchase && <>
          <label>供应商<input className="oa-input mt-1" value={supplier} onChange={e => setSupplier(e.target.value)} /></label>
          <label>付款到期日<input className="oa-input mt-1 tabular-nums" type="date" ref={dueInput} max="9999-12-31" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} /></label>
        </>}
        <label>合同金额（元）<input className="oa-input mt-1 tabular-nums" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <label>品牌<input className="oa-input mt-1" value={brand} onChange={e => setBrand(e.target.value)} /></label>
        {!purchase && <>
          <label>业务类型<select className="oa-input mt-1" value={businessType} onChange={e => setBusinessType(e.target.value)}>
            <option>自产</option><option>过单</option>
          </select></label>
          <label>账期（天）<input className="oa-input mt-1" type="number" min={0} value={term} onChange={e => setTerm(e.target.value)} /></label>
        </>}
        {error && <div role="alert" className="col-span-2 text-[#DC2626]">{error}</div>}
      </fieldset>
    </Modal>
  );
};
