import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CreditCard,
  FileSignature,
  KeyRound,
  Loader2,
  PackageCheck,
  Plus,
  ShoppingCart,
  Trash2,
  Truck,
  Wrench,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import { listSuppliers, type SupplierMasterRecord } from '@/services/api/assetChannel.api';
import { listScopedCustomers } from '@/services/api/customer.api';
import {
  generateIdempotencyKey,
  listSalesContracts,
  saleApproved,
} from '@/services/api/commerce.api';
import {
  createUpgradedPurchaseOrder,
  FULFILLMENT_MODE_META,
  submitUpgradedSalesContract,
  type ClausePreset,
  type ContractTemplateMode,
  type FulfillmentMode,
  type SalesContractLineItem,
} from '@/services/api/commerceUpgrade.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type { HubRow } from '@/types/oa';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const BRAND_CHOICES = [
  '深信服',
  '华为',
  'IP-guard',
  '长亭',
  '安恒',
  '天融信',
  '阿里云',
  '腾讯云',
  '华三',
  '思科',
  '山石网科',
  '文亭',
] as const;

const MODE_ICON_MAP: Record<FulfillmentMode, React.FC<{ className?: string }>> = {
  warehouse: PackageCheck,
  direct_ship: Truck,
  software_license: KeyRound,
  pure_service: Wrench,
};

interface DraftLine {
  id: string;
  brand: string;
  productName: string;
  model: string;
  qty: string;
  unitPrice: string;
}

interface Props {
  purchase: boolean;
  sale?: HubRow;
  onClose: () => void;
  onSubmitted: () => void;
}

function hasValidMoneyDecimals(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return /^\d+(\.\d{1,2})?$/.test(trimmed);
}

export const ContractApprovalModal: React.FC<Props> = ({
  purchase,
  sale,
  onClose,
  onSubmitted,
}) => {
  const tplLayoutId = `approval-tpl-${useId()}`;
  const { customers, getVisibleHubRows, pushToast } = useOAStore();
  const [title, setTitle] = useState(sale?.title || '');
  const [party, setParty] = useState(sale?.code || '');
  const [supplierId, setSupplierId] = useState('');
  const [customSupplier, setCustomSupplier] = useState('');
  const [suppliers, setSuppliers] = useState<SupplierMasterRecord[]>([]);
  const [brand, setBrand] = useState(sale?.brand || '深信服');
  const [amount, setAmount] = useState('');
  const dueInput = useRef<HTMLInputElement>(null);
  const [expiryDate, setExpiryDate] = useState('');
  const [term, setTerm] = useState('0');
  const [businessType, setBusinessType] = useState('自产');
  const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>('warehouse');
  const [templateMode, setTemplateMode] = useState<ContractTemplateMode>('standard');
  const [clausePreset, setClausePreset] = useState<ClausePreset>('hardware');
  const [lines, setLines] = useState<DraftLine[]>([
    {
      id: 'ln-1',
      brand: sale?.brand || '深信服',
      productName: '',
      model: '',
      qty: '1',
      unitPrice: '',
    },
  ]);
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef({ body: '', key: '' });

  const salesRowsRef = useRef(getVisibleHubRows('salesContracts'));
  salesRowsRef.current = getVisibleHubRows('salesContracts');
  const customersRef = useRef(customers);
  customersRef.current = customers;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function loadOptions() {
      if (sale) return [{ id: sale.code, name: `${sale.code} · ${sale.title}` }];
      if (purchase) {
        if (API_MODE !== 'remote') {
          return salesRowsRef.current
            .filter((r) => r.status !== '已完成')
            .map((r) => ({ id: r.code, name: `${r.code} · ${r.title}` }));
        }
        const result = await listSalesContracts({ pageSize: 200, allPages: true }, [], signal);
        return result.data.items
          .filter((r) => saleApproved(r) && r.status !== '已完成')
          .map((r) => ({ id: r.code, name: `${r.code} · ${r.title}` }));
      }
      const result = await listScopedCustomers(
        { pageSize: 200 },
        { signal, fallbackCustomers: customersRef.current }
      );
      if (API_MODE === 'remote' && result.source !== 'remote') throw new Error();
      return result.data.items.map((c) => ({ id: c.id, name: c.name }));
    }
    void loadOptions()
      .then((rows) => {
        if (!signal.aborted) setOptions(rows);
      })
      .catch(() => {
        if (!signal.aborted) setError(purchase ? '销售合同加载失败' : '客户加载失败');
      });

    if (purchase) {
      void listSuppliers({ status: '启用' }, signal)
        .then((res) => {
          if (!signal.aborted) {
            setSuppliers(res.items);
            if (res.items.length > 0) setSupplierId(res.items[0].id);
          }
        })
        .catch(() => {
          // 档案未返回时支持手填供应商全称
        });
    }

    return () => controller.abort();
  }, [purchase, sale]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === supplierId) || null,
    [suppliers, supplierId]
  );

  const items = lines.filter(line => line.productName.trim() || line.unitPrice.trim());
  const usingDirectAmount = purchase || items.length === 0;
  const quantityInvalid = items.some(line =>
    !/^\d+$/.test(line.qty) || Number(line.qty) < 1 || Number(line.qty) > 2147483647
  );
  const amountDecimalInvalid = usingDirectAmount
    ? !hasValidMoneyDecimals(amount)
    : items.some(line => !hasValidMoneyDecimals(line.unitPrice));
  const linesTotal = items.reduce((cents, line) =>
    cents + Number(line.qty) * Math.round(Number(line.unitPrice) * 100), 0) / 100;
  const effectiveAmount = usingDirectAmount ? Number(amount) : linesTotal;
  const resolvedSupplierName = selectedSupplier?.name || customSupplier.trim();
  const estimatedTaxRate =
    !purchase && (fulfillmentMode === 'pure_service' || clausePreset === 'service') ? 0.06 : 0.13;
  const estimatedExclTax =
    effectiveAmount > 0 ? Math.round((effectiveAmount / (1 + estimatedTaxRate)) * 100) / 100 : 0;

  const valid =
    Boolean(title.trim()) &&
    Boolean(party) &&
    (!purchase || Boolean(resolvedSupplierName)) &&
    !amountDecimalInvalid &&
    !quantityInvalid &&
    (usingDirectAmount || items.every(line => line.unitPrice.trim() !== '')) &&
    Number.isSafeInteger(Math.round(effectiveAmount * 100)) &&
    effectiveAmount > 0 &&
    /^[0-9]{1,5}$/.test(term);

  const updateLine = (id: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((ln) => (ln.id === id ? { ...ln, ...patch } : ln)));
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        id: `ln-${Date.now()}-${prev.length + 1}`,
        brand: prev[prev.length - 1]?.brand || '华为',
        productName: '',
        model: '',
        qty: '1',
        unitPrice: '',
      },
    ]);
  };

  const submit = async () => {
    if (!valid || busy || dueInput.current?.reportValidity() === false) return;
    setBusy(true);
    setError('');
    const primaryBrand = purchase
      ? brand.trim()
      : lines.find((l) => l.brand.trim())?.brand.trim() || brand.trim();
    const normalizedItems: SalesContractLineItem[] = items
      .map((l, idx) => ({
        id: `item-${idx + 1}`,
        brand: l.brand.trim() || primaryBrand || '深信服',
        productName: l.productName.trim() || `${l.brand} 设备/服务明细 ${idx + 1}`,
        model: l.model.trim() || undefined,
        unit: fulfillmentMode === 'software_license' ? '套' : '台',
        qty: Number(l.qty),
        unitPrice: Number(l.unitPrice),
        purchasedQty: 0,
        deliveredQty: 0,
      }));

    const body = JSON.stringify([
      title.trim(),
      primaryBrand,
      effectiveAmount,
      party,
      resolvedSupplierName,
      businessType,
      term,
      expiryDate,
      fulfillmentMode,
      templateMode,
      clausePreset,
      normalizedItems,
    ]);
    if (attempt.current.body !== body) {
      attempt.current = { body, key: generateIdempotencyKey('contract') };
    }
    const idempotencyKey = attempt.current.key;
    try {
      if (purchase) {
        await createUpgradedPurchaseOrder({
          title: title.trim(),
          brand: primaryBrand,
          amount: effectiveAmount,
          supplierId: selectedSupplier?.id,
          supplierName: resolvedSupplierName,
          linkedContractCode: party,
          expiryDate: expiryDate || undefined,
          idempotencyKey,
        });
      } else {
        const customerName = options.find((o) => o.id === party)?.name;
        await submitUpgradedSalesContract({
          title: title.trim(),
          brand: primaryBrand,
          amount: effectiveAmount,
          customerId: party,
          customerName,
          businessType,
          paymentTermDays: Number(term),
          fulfillmentMode,
          contractTemplateMode: templateMode,
          clausePreset,
          items: normalizedItems,
          idempotencyKey,
        });
      }
      pushToast('已提交审批', 'success');
      onSubmitted();
    } catch (err) {
      setError(
        purchase && err instanceof Error && (('status' in err && err.status === 403) || err.message.includes('403'))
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
      icon={purchase ? <ShoppingCart className="h-4 w-4" /> : <FileSignature className="h-4 w-4" />}
      maxWidthClass={purchase ? 'max-w-xl' : 'max-w-2xl'}
      footerLeft={
        effectiveAmount > 0 && !amountDecimalInvalid ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-medium text-slate-600 tabular-nums">
            <span>
              含税总额{' '}
              <strong className="text-[#2356D8]">
                ¥{effectiveAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
              </strong>
            </span>
            {!purchase && (
              <>
                <span className="hidden text-slate-300 sm:inline">·</span>
                <span className="hidden text-[11px] text-slate-400 sm:inline">
                  不含税约 ¥{estimatedExclTax.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}（{Math.round(estimatedTaxRate * 100)}%）
                </span>
              </>
            )}
          </div>
        ) : null
      }
      footer={
        <div className="flex w-full items-center justify-end gap-2 pb-[env(safe-area-inset-bottom)] sm:w-auto">
          <button
            type="button"
            className="oa-btn-ghost min-h-[40px] flex-1 justify-center text-xs active:scale-[0.98] sm:min-h-0 sm:flex-none"
            disabled={busy}
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="button"
            className="oa-btn-brand min-h-[40px] flex-1 justify-center text-xs active:scale-[0.98] sm:min-h-0 sm:flex-none"
            disabled={!valid || busy}
            onClick={submit}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{busy ? '提交中' : '提交审批'}</span>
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
          <select
            className="oa-input mt-1.5 min-h-[40px] text-[13px] sm:min-h-0 sm:text-xs"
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
        </label>

        {purchase ? (
          <>
            <div className="block min-w-0 sm:col-span-2">
              <label className="block">
                <span className="font-medium text-slate-700">
                  上游供应商 <span className="text-[#DC2626]">*</span>
                </span>
                {suppliers.length > 0 ? (
                  <select
                    className="oa-input mt-1.5 min-h-[40px] text-[13px] sm:min-h-0 sm:text-xs"
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                  >
                    <option value="">请选择供应商</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {s.tier}（{s.paymentTerm}）
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="oa-input mt-1.5 min-h-[40px] text-[13px] sm:min-h-0 sm:text-xs"
                    placeholder="请输入供应商全称"
                    value={customSupplier}
                    onChange={(e) => setCustomSupplier(e.target.value)}
                  />
                )}
              </label>
              {selectedSupplier && (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <CreditCard className="h-3 w-3 text-[#2356D8]" />
                    {selectedSupplier.bank}
                  </span>
                  <span className="font-mono tabular-nums text-slate-700">
                    {selectedSupplier.account}
                  </span>
                </div>
              )}
            </div>

            <label className="block min-w-0">
              <span className="font-medium text-slate-700">
                采购合同金额（元） <span className="text-[#DC2626]">*</span>
              </span>
              <input
                className={`oa-input mt-1.5 min-h-[40px] text-right text-[13px] tabular-nums sm:min-h-0 sm:text-xs ${
                  amountDecimalInvalid ? 'border-[#DC2626] focus:border-[#DC2626]' : ''
                }`}
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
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

            <div className="block min-w-0 sm:col-span-2">
              <span className="font-medium text-slate-700">主原厂品牌</span>
              <div className="mt-1.5 flex items-center gap-2">
                <VendorLogo brand={brand} size="sm" variant="tile" />
                <select
                  aria-label="主原厂品牌"
                  className="oa-input min-h-[40px] flex-1 text-[13px] sm:min-h-0 sm:text-xs"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                >
                  {Array.from(new Set([brand, ...BRAND_CHOICES].filter(Boolean))).map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* 履约形态分段选择 */}
            <div className="border-t border-[#EDF2F7] pt-3 sm:col-span-2">
              <span className="font-semibold text-slate-800">履约形态</span>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  ['warehouse', 'direct_ship', 'software_license', 'pure_service'] as FulfillmentMode[]
                ).map((m) => {
                  const Icon = MODE_ICON_MAP[m];
                  const active = fulfillmentMode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setFulfillmentMode(m);
                        setClausePreset(
                          m === 'software_license'
                            ? 'software'
                            : m === 'pure_service'
                            ? 'service'
                            : 'hardware'
                        );
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11.5px] font-medium transition active:scale-[0.98] ${
                        active
                          ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8] shadow-[inset_0_1px_0_#FFFFFF]'
                          : 'border-[#DCE4F0] bg-[#FAFBFD] text-slate-600 hover:border-[#B8C7DC] hover:bg-white'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#2356D8]' : 'text-slate-400'}`} />
                      <span>{FULFILLMENT_MODE_META[m].shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 合同文本模式与条款预设 */}
            <div>
              <span className="font-medium text-slate-700">合同文本模式</span>
              <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-[9px] bg-[#F3F6FA] p-1">
                {(
                  [
                    ['standard', '我司标准制式'],
                    ['party_a_custom', '甲方非标合同'],
                  ] as const
                ).map(([val, label]) => {
                  const active = templateMode === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTemplateMode(val)}
                      className={`relative rounded-[7px] px-2.5 py-1.5 text-xs transition-colors active:scale-[0.98] ${
                        active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={tplLayoutId}
                          transition={{ duration: 0.2, ease: EASE_OUT }}
                          className="absolute inset-0 rounded-[7px] bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                        />
                      )}
                      <span className="relative z-10">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <AnimatePresence mode="wait">
              {templateMode === 'standard' ? (
                <motion.label
                  key="std-preset"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="block min-w-0"
                >
                  <span className="font-medium text-slate-700">制式条款预设</span>
                  <select
                    className="oa-input mt-1.5 min-h-[38px] text-xs"
                    value={clausePreset}
                    onChange={(e) => setClausePreset(e.target.value as ClausePreset)}
                  >
                    <option value="hardware">硬件购销条款</option>
                    <option value="software">软件授权条款</option>
                    <option value="service">技术服务条款</option>
                  </select>
                </motion.label>
              ) : (
                <motion.div
                  key="custom-hint"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="flex items-end pb-1.5 text-[11px] font-medium text-[#B45309]"
                >
                  审批通过后在附件页完成核对并上传双章 PDF
                </motion.div>
              )}
            </AnimatePresence>

            <label className="block min-w-0">
              <span className="font-medium text-slate-700">业务类型</span>
              <select
                className="oa-input mt-1.5 min-h-[38px] text-xs"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
              >
                <option>自产</option>
                <option>过单</option>
              </select>
            </label>

            <label className="block min-w-0">
              <span className="font-medium text-slate-700">账期（天）</span>
              <input
                className="oa-input mt-1.5 min-h-[38px] text-right text-xs tabular-nums"
                type="number"
                min={0}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>

            {/* 多品牌产品与服务明细行 */}
            <div className="space-y-2.5 border-t border-[#EDF2F7] pt-3.5 sm:col-span-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">
                  产品 / 服务明细
                  <span className="ml-1.5 text-[11px] font-normal text-slate-400">支持多品牌</span>
                </span>
                <button
                  type="button"
                  onClick={addLine}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-semibold text-[#2356D8] transition hover:bg-[#EEF3FF] active:scale-[0.98]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>添加明细行</span>
                </button>
              </div>

              <div className="space-y-2">
                <AnimatePresence initial={false}>
                  {lines.map((ln) => {
                    const rowAmt =
                      Math.round(
                        Math.max(0, Number(ln.qty) || 0) * Math.max(0, Number(ln.unitPrice) || 0) * 100
                      ) / 100;
                    const priceErr =
                      ln.unitPrice.trim() !== '' && !hasValidMoneyDecimals(ln.unitPrice);
                    return (
                      <motion.div
                        key={ln.id}
                        layout
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.18, ease: EASE_OUT }}
                        className="grid grid-cols-1 gap-1.5 border-b border-[#EDF2F7] pb-2.5 sm:grid-cols-12 sm:items-center sm:border-b-0 sm:pb-0"
                      >
                        <div className="flex items-center gap-1.5 sm:col-span-3">
                          <VendorLogo brand={ln.brand} size="xs" variant="tile" />
                          <select
                            aria-label="品牌"
                            value={ln.brand}
                            onChange={(e) => updateLine(ln.id, { brand: e.target.value })}
                            className="oa-input h-8 flex-1 text-xs"
                          >
                            {BRAND_CHOICES.map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        </div>
                        <input
                          value={ln.productName}
                          onChange={(e) => updateLine(ln.id, { productName: e.target.value })}
                          placeholder="产品或服务名称"
                          className="oa-input h-8 text-xs sm:col-span-4"
                        />
                        <input
                          type="number"
                          min={1}
                          value={ln.qty}
                          onChange={(e) => updateLine(ln.id, { qty: e.target.value })}
                          placeholder="数量"
                          className="oa-input h-8 text-right text-xs tabular-nums sm:col-span-1"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={ln.unitPrice}
                          onChange={(e) => updateLine(ln.id, { unitPrice: e.target.value })}
                          placeholder="含税单价"
                          className={`oa-input h-8 text-right text-xs tabular-nums sm:col-span-2 ${
                            priceErr ? 'border-[#DC2626]' : ''
                          }`}
                        />
                        <div className="flex items-center justify-between gap-1 sm:col-span-2 sm:justify-end">
                          <span className="truncate text-[11px] font-semibold tabular-nums text-slate-600">
                            {rowAmt > 0 ? `¥${rowAmt.toLocaleString('zh-CN')}` : '—'}
                          </span>
                          {lines.length > 1 && (
                            <button
                              type="button"
                              aria-label="删除明细行"
                              onClick={() =>
                                setLines((prev) => prev.filter((item) => item.id !== ln.id))
                              }
                              className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] active:scale-95"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>

              {usingDirectAmount && (
                <label className="block min-w-0 pt-1">
                  <span className="font-medium text-slate-700">
                    合同金额（元） <span className="text-[#DC2626]">*</span>
                  </span>
                  <input
                    className={`oa-input mt-1 h-9 text-right text-xs tabular-nums sm:h-8 ${
                      amountDecimalInvalid ? 'border-[#DC2626] focus:border-[#DC2626]' : ''
                    }`}
                    inputMode="decimal"
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
              )}
            </div>
          </>
        )}

        {quantityInvalid && (
          <div role="alert" className="text-xs text-[#B45309] sm:col-span-2">数量须为正整数</div>
        )}
        {amountDecimalInvalid && (
          <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] font-medium text-[#B45309] ring-1 ring-amber-200 sm:col-span-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>金额最多保留两位小数</span>
          </div>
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
