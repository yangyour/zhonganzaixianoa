import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  FileSignature,
  KeyRound,
  Loader2,
  Package,
  PackageCheck,
  Plus,
  Settings2,
  ShoppingCart,
  Trash2,
  Truck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import { useMediaQuery } from '@/hooks/useViewport';
import {
  DEFAULT_VENDOR_BRANDS,
  FormField,
  FormGroup,
  MoneyInput,
  SegmentedSwitch,
  VendorSelect,
} from '@/components/ui/OverlayFormKit';
import { listChannels, listSuppliers, type SupplierMasterRecord } from '@/services/api/assetChannel.api';
import { listDictionaries } from '@/services/api/adminSystem.api';
import { listScopedCustomers } from '@/services/api/customer.api';
import {
  CONTRACT_REJECT_DETAIL_REASONS,
  CONTRACT_REJECT_MAJOR_CATEGORIES,
  enrichSalesContractRow,
  generateIdempotencyKey,
  listSalesContracts,
  saleApproved,
  submitContractReviewDecision,
  type ContractRejectMajorCategory,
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

const BUSINESS_TYPE_OPTIONS = [
  { value: '自产', label: '自产' },
  { value: '过单', label: '过单' },
] as const;

const CLAUSE_PRESET_OPTIONS: ReadonlyArray<{ value: ClausePreset; label: string }> = [
  { value: 'hardware', label: '硬件购销' },
  { value: 'software', label: '软件授权' },
  { value: 'service', label: '技术服务' },
];

const MODE_ICON_MAP: Record<FulfillmentMode, React.FC<{ className?: string }>> = {
  warehouse: PackageCheck,
  direct_ship: Truck,
  software_license: KeyRound,
  pure_service: Wrench,
};

interface DraftLine {
  id: string;
  brand: string;
  productLine: string;
  productName: string;
  model: string;
  serviceMode: string;
  qty: string;
  unitPrice: string;
}

interface Props {
  purchase: boolean;
  sale?: HubRow;
  mode?: 'create' | 'review';
  reviewContract?: HubRow;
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
  mode = 'create',
  reviewContract,
  onClose,
  onSubmitted,
}) => {
  const navigate = useNavigate();
  const tplLayoutId = `approval-tpl-${useId()}`;
  const isCompactViewport = useMediaQuery('(max-width: 639px)');
  const { user, customers, getVisibleHubRows, isFeatureEnabled, pushToast } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const serviceModeOptions = channelEnabled
    ? ['总代服务', '服务中心', '渠道服务', '原厂服务', '无服务']
    : ['服务中心', '原厂服务', '自营交付', '无服务'];
  const visibleRejectCategories: ContractRejectMajorCategory[] = channelEnabled
    ? [...CONTRACT_REJECT_MAJOR_CATEGORIES]
    : CONTRACT_REJECT_MAJOR_CATEGORIES.filter((c) => c !== '渠道原因');
  const [reviewDecision, setReviewDecision] = useState<'approve' | 'reject'>('approve');
  const [majorCategory, setMajorCategory] = useState<ContractRejectMajorCategory>(
    channelEnabled ? '渠道原因' : '商务原因'
  );
  const defaultRejectReasons = channelEnabled
    ? [...CONTRACT_REJECT_DETAIL_REASONS]
    : CONTRACT_REJECT_DETAIL_REASONS.filter((r) => !r.includes('渠道'));
  const [rejectReasonOptions, setRejectReasonOptions] = useState<string[]>(defaultRejectReasons);
  const [detailReason, setDetailReason] = useState<string>(defaultRejectReasons[0] || CONTRACT_REJECT_DETAIL_REASONS[0]);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');

  const [title, setTitle] = useState(sale?.title || '');
  const [party, setParty] = useState(sale?.code || '');
  const [channelId, setChannelId] = useState('');
  const [channelList, setChannelList] = useState<{ id: string; name: string }[]>([]);
  const [overallDiscountPct, setOverallDiscountPct] = useState('78');
  const [priceApprovalNo, setPriceApprovalNo] = useState('');
  const [trainingFee, setTrainingFee] = useState('0');
  const [fundingInterest, setFundingInterest] = useState('0');
  const [serviceStartDate, setServiceStartDate] = useState('');
  const [serviceEndDate, setServiceEndDate] = useState('');
  const [isAbnormal, setIsAbnormal] = useState(false);
  const [abnormalNote, setAbnormalNote] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [customSupplier, setCustomSupplier] = useState('');
  const [suppliers, setSuppliers] = useState<SupplierMasterRecord[]>([]);
  const [brand, setBrand] = useState(sale?.brand || '深信服');
  const [amount, setAmount] = useState('');
  const newLineRef = useRef<HTMLInputElement>(null);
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
      productLine: '大安全',
      productName: '',
      model: '',
      serviceMode: channelEnabled ? '总代服务' : '服务中心',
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

    if (mode === 'review') {
      void listDictionaries({ keyword: 'com_reject_reason' })
        .then((dicts) => {
          if (signal.aborted) return;
          const matched = dicts.find((d) => d.code === 'com_reject_reason');
          const labels = (matched?.entries || [])
            .filter((e) => e.enabled !== false)
            .map((e) => e.label)
            .filter(Boolean);
          if (labels.length > 0) {
            setRejectReasonOptions(labels);
            setDetailReason((cur) => (labels.includes(cur) ? cur : labels[0]));
          }
        })
        .catch(() => {});
    }

    if (!purchase) {
      void listChannels({ pageSize: 200 }, undefined, signal)
        .then((res) => {
          if (!signal.aborted && res.items.length > 0) {
            setChannelList(res.items.map((c) => ({ id: c.id, name: c.name })));
          }
        })
        .catch(() => {});
    }

    return () => controller.abort();
  }, [purchase, sale, mode]);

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
    window.requestAnimationFrame(() => newLineRef.current?.focus());
    setLines((prev) => [
      ...prev,
      {
        id: `ln-${Date.now()}-${prev.length + 1}`,
        brand: prev[prev.length - 1]?.brand || '华为',
        productLine: '大安全',
        productName: '',
        model: '',
        serviceMode: channelEnabled ? '总代服务' : '服务中心',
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
        productLine: l.productLine.trim() || '大安全',
        productName: l.productName.trim() || `${l.brand} 设备/服务明细 ${idx + 1}`,
        model: l.model.trim() || undefined,
        serviceMode: l.serviceMode.trim() || '总代服务',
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
      channelId, overallDiscountPct, priceApprovalNo, isAbnormal, abnormalNote,
      trainingFee, fundingInterest, serviceStartDate, serviceEndDate,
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
        if (serviceStartDate && serviceEndDate && serviceStartDate > serviceEndDate) {
          setError('服务开始日期不能晚于结束日期');
          setBusy(false);
          return;
        }
        const customerName = options.find((o) => o.id === party)?.name;
        const selectedChannel = channelList.find((c) => c.id === channelId);
        const rawDiscount = overallDiscountPct.trim() === '' ? 100 : Number(overallDiscountPct);
        const parsedDiscount = Number.isFinite(rawDiscount) ? Math.min(100, Math.max(0, rawDiscount)) : 100;
        await submitUpgradedSalesContract({
          title: title.trim(),
          brand: primaryBrand,
          amount: effectiveAmount,
          customerId: party,
          customerName,
          channelId: selectedChannel?.id,
          channelName: selectedChannel?.name,
          overallDiscountPct: parsedDiscount,
          priceApprovalNo: priceApprovalNo.trim() || undefined,
          isAbnormal: isAbnormal || parsedDiscount < 70,
          abnormalType: isAbnormal || parsedDiscount < 70 ? (parsedDiscount < 70 ? '超低折扣特批' : '非标条款/异常标记') : undefined,
          abnormalNote: abnormalNote.trim() || undefined,
          trainingFee: Math.max(0, Number(trainingFee) || 0),
          fundingInterest: Math.max(0, Number(fundingInterest) || 0),
          serviceStartDate: serviceStartDate || undefined,
          serviceEndDate: serviceEndDate || undefined,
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

  const enrichedReviewContract = useMemo(
    () => (reviewContract ? enrichSalesContractRow(reviewContract) : null),
    [reviewContract]
  );

  const submitReview = async () => {
    if (!enrichedReviewContract || reviewBusy) return;
    if (reviewDecision === 'reject' && (!majorCategory || !detailReason)) {
      setReviewError('请选择驳回归属与具体细项');
      return;
    }
    setReviewBusy(true);
    setReviewError('');
    try {
      const { data } = await submitContractReviewDecision({
        contractId: enrichedReviewContract.id,
        contractCode: enrichedReviewContract.code,
        contractTitle: enrichedReviewContract.title,
        channelName: enrichedReviewContract.channelName,
        customer: enrichedReviewContract.customer,
        decision: reviewDecision,
        majorCategory: reviewDecision === 'reject' ? majorCategory : undefined,
        detailReason: reviewDecision === 'reject' ? detailReason : undefined,
        comment: reviewComment.trim(),
        reviewerId: user?.id || 'u-com-1',
        reviewerName: user?.name || '孙晓梅',
      });
      pushToast(
        reviewDecision === 'approve'
          ? data.nextStageNode === '待审批' ? '已同意，等待后续审批' : `已通过，当前阶段为${data.nextStageNode}`
          : `已驳回（${majorCategory} · ${detailReason}），已记入商务看板`,
        reviewDecision === 'approve' ? 'success' : 'info'
      );
      onSubmitted();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : '审核提交失败，请重试');
    } finally {
      setReviewBusy(false);
    }
  };

  if (mode === 'review' && enrichedReviewContract) {
    return (
      <Modal
        open
        onClose={() => {
          if (!reviewBusy) onClose();
        }}
        title="合同审核与结构化驳回"
        icon={<FileSignature className="h-4 w-4" />}
        maxWidthClass="max-w-2xl"
        footerLeft={
          <button
            type="button"
            disabled={reviewBusy}
            onClick={() => {
              onClose();
              navigate('/admin/system/workflow-studio');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2356D8] hover:underline"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>流程配置中心</span>
          </button>
        }
        footer={
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <button
              type="button"
              disabled={reviewBusy}
              onClick={onClose}
              className="oa-btn-ghost h-9 px-3.5 text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={reviewBusy}
              onClick={submitReview}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white transition active:scale-[0.98] ${
                reviewDecision === 'approve'
                  ? 'bg-[#2356D8] hover:bg-[#1B44B0]'
                  : 'bg-[#DC2626] hover:bg-[#B91C1C]'
              }`}
            >
              {reviewBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{reviewDecision === 'approve' ? '确认通过' : '确认驳回'}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs text-slate-700">
          {/* 合同链路摘要 */}
          <div className="rounded-xl border border-[#DCE4F0] bg-[#F8FAFD] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold text-[#1D46B8]">
                  {enrichedReviewContract.code}
                </span>
                {enrichedReviewContract.brand && (
                  <VendorLogo brand={enrichedReviewContract.brand} size="xs" variant="pill" />
                )}
                {enrichedReviewContract.isAbnormal && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-rose-200">
                    <AlertTriangle className="h-3 w-3" />
                    {enrichedReviewContract.abnormalType || '异常合同'}
                  </span>
                )}
              </div>
              <span className="font-bold tabular-nums text-slate-900">
                ¥{(enrichedReviewContract.amount || 0).toLocaleString('zh-CN')}
              </span>
            </div>
            <div className="mt-1.5 font-semibold text-slate-900">{enrichedReviewContract.title}</div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-500">
              {channelEnabled && enrichedReviewContract.channelName && (
                <span>
                  下游渠道：<strong className="text-slate-800">{enrichedReviewContract.channelName}</strong>
                </span>
              )}
              <span>
                {channelEnabled ? '终端客户：' : '客户名称：'}
                <strong className="text-slate-800">{enrichedReviewContract.customer}</strong>
              </span>
              <span>
                综合折扣：
                <strong
                  className={`tabular-nums ${
                    (enrichedReviewContract.overallDiscountPct || 100) < 70
                      ? 'text-[#DC2626]'
                      : 'text-[#0F8A5F]'
                  }`}
                >
                  {enrichedReviewContract.overallDiscountPct ?? 100}%
                </strong>
              </span>
            </div>
          </div>

          {/* 审核结论切换 */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={reviewBusy}
              aria-pressed={reviewDecision === 'approve'}
              onClick={() => setReviewDecision('approve')}
              className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition ${
                reviewDecision === 'approve'
                  ? 'border-[#0F8A5F] bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                  : 'border-[#DCE4F0] bg-white text-slate-600 hover:bg-[#F8FAFC]'
              }`}
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>审核通过</span>
            </button>
            <button
              type="button"
              disabled={reviewBusy}
              aria-pressed={reviewDecision === 'reject'}
              onClick={() => setReviewDecision('reject')}
              className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition ${
                reviewDecision === 'reject'
                  ? 'border-[#DC2626] bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                  : 'border-[#DCE4F0] bg-white text-slate-600 hover:bg-[#F8FAFC]'
              }`}
            >
              <XCircle className="h-4 w-4" />
              <span>驳回修改</span>
            </button>
          </div>

          {/* 结构化驳回归属 + 9 类细项胶囊 */}
          <AnimatePresence initial={false}>
            {reviewDecision === 'reject' && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className="space-y-3.5 rounded-xl border border-rose-200/80 bg-rose-50/35 p-3.5"
              >
                <div>
                  <div className="mb-2 text-[11.5px] font-semibold text-slate-700">
                    驳回归属 <span className="text-[#DC2626]">*</span>
                  </div>
                  <div className={`grid gap-2 ${visibleRejectCategories.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                    {visibleRejectCategories.map((cat) => {
                      const active = majorCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          disabled={reviewBusy}
                          aria-pressed={active}
                          onClick={() => setMajorCategory(cat)}
                          className={`rounded-lg border py-2 text-xs font-semibold transition ${
                            active
                              ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                              : 'border-[#DCE4F0] bg-white text-slate-600 hover:border-[#93B4FD]'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-[11.5px] font-semibold text-slate-700">
                    具体细项（{rejectReasonOptions.length} 类） <span className="text-[#DC2626]">*</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {rejectReasonOptions.map((reason) => {
                      const active = detailReason === reason;
                      return (
                        <button
                          key={reason}
                          type="button"
                          disabled={reviewBusy}
                          aria-pressed={active}
                          onClick={() => setDetailReason(reason)}
                          className={`min-h-8 rounded-lg border px-3 py-1 text-[11.5px] font-medium transition ${
                            active
                              ? 'border-[#DC2626] bg-[#DC2626] font-semibold text-white'
                              : 'border-[#DCE4F0] bg-white text-slate-600 hover:border-rose-300 hover:text-[#DC2626]'
                          }`}
                        >
                          {reason}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div>
            <div className="mb-1.5 text-[11.5px] font-semibold text-slate-700">
              {reviewDecision === 'approve' ? '审批意见（选填）' : '驳回说明'}
            </div>
            <textarea
              disabled={reviewBusy}
              aria-label={reviewDecision === 'approve' ? '审批意见' : '驳回说明'}
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder={
                reviewDecision === 'approve'
                  ? '填写复核确认要点'
                  : '说明需修改的条款、折扣或附件要求'
              }
              className="oa-input w-full py-2 text-xs"
            />
          </div>

          {reviewError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{reviewError}</span>
            </div>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={purchase ? '新增采购合同' : '新增销售合同'}
      icon={purchase ? <ShoppingCart className="h-4 w-4" /> : <FileSignature className="h-4 w-4" />}
      maxWidthClass={purchase ? 'max-w-2xl' : 'max-w-3xl'}
      footerLeft={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-600 tabular-nums">
          {effectiveAmount > 0 && !amountDecimalInvalid && (
            <>
              <span>
                含税总额{' '}
                <strong className="text-[14px] font-bold text-[#2356D8]">
                  ¥{effectiveAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                </strong>
              </span>
              {!purchase && (
                <span className="hidden text-[11px] text-slate-400 sm:inline">
                  不含税约 ¥{estimatedExclTax.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}（{Math.round(estimatedTaxRate * 100)}%）
                </span>
              )}
            </>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onClose();
              navigate('/admin/system/workflow-studio');
            }}
            className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#2356D8] hover:underline"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>流程配置</span>
          </button>
        </div>
      }
      footer={
        <div className="flex w-full items-center justify-end gap-2 pb-[env(safe-area-inset-bottom)] sm:w-auto">
          <button
            type="button"
            className="oa-btn-ghost min-h-[40px] flex-1 justify-center text-xs active:scale-[0.98] sm:min-h-[34px] sm:flex-none"
            disabled={busy}
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="button"
            className="oa-btn-brand min-h-[40px] flex-1 justify-center text-xs active:scale-[0.98] sm:min-h-[34px] sm:flex-none"
            disabled={!valid || busy}
            onClick={submit}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{busy ? '提交中' : '提交审批'}</span>
          </button>
        </div>
      }
    >
      <fieldset disabled={busy} className="space-y-5 text-xs text-slate-700">
        <FormGroup
          title={purchase ? '采购主体与结算' : '合同主体与条款'}
          icon={purchase ? <Building2 className="h-3.5 w-3.5" /> : <FileSignature className="h-3.5 w-3.5" />}
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FormField label="合同名称" required className="sm:col-span-2">
              <input
                aria-label="合同名称"
                className="oa-input h-[34px] py-0 text-[12.5px] font-medium"
                placeholder="请输入合同完整名称"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </FormField>

            <FormField label={purchase ? '关联销售合同' : '合同客户'} required className="sm:col-span-2">
              <Select
                aria-label={purchase ? '关联销售合同' : '合同客户'}
                showSearch
                disabled={busy}
                className="w-full"
                placeholder={purchase ? '搜索并选择关联销售合同' : '搜索并选择合同客户'}
                value={party || undefined}
                onChange={(val) => setParty(val || '')}
                optionFilterProp="label"
                options={options.map((o) => ({ value: o.id, label: o.name }))}
                notFoundContent={
                  <div className="py-3 text-center text-xs text-slate-400">
                    {purchase ? '暂无可关联的已审销售合同' : '暂无可选客户'}
                  </div>
                }
              />
            </FormField>

            {purchase ? (
              <>
                <div className="sm:col-span-2">
                  <FormField
                    label="上游供应商"
                    required
                    rightSlot={
                      selectedSupplier ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                          <CreditCard className="h-3 w-3 text-[#2356D8]" />
                          <span>{selectedSupplier.bank}</span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {selectedSupplier.account}
                          </span>
                        </span>
                      ) : undefined
                    }
                  >
                    {suppliers.length > 0 ? (
                      <Select
                        aria-label="上游供应商"
                        showSearch
                        disabled={busy}
                        className="w-full"
                        placeholder="搜索并选择供应商"
                        value={supplierId || undefined}
                        onChange={(val) => setSupplierId(val || '')}
                        optionFilterProp="searchText"
                        options={suppliers.map((s) => ({
                          value: s.id,
                          label: s.name,
                          searchText: `${s.name} ${s.tier} ${s.paymentTerm} ${s.bank}`.toLowerCase(),
                          supplier: s,
                        }))}
                        optionRender={(oriOption) => {
                          const s = (oriOption.data as { supplier: SupplierMasterRecord }).supplier;
                          return (
                            <div className="flex items-center justify-between gap-2 py-0.5">
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-slate-900">
                                  {s.name}
                                </div>
                                <div className="truncate text-[10.5px] text-slate-400">
                                  {s.bank} · {s.paymentTerm}
                                </div>
                              </div>
                              <span className="shrink-0 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                                {s.tier}
                              </span>
                            </div>
                          );
                        }}
                      />
                    ) : (
                      <input
                        aria-label="上游供应商"
                        className="oa-input h-[34px] py-0 text-xs"
                        placeholder="请输入供应商全称"
                        value={customSupplier}
                        onChange={(e) => setCustomSupplier(e.target.value)}
                      />
                    )}
                  </FormField>
                </div>

                <FormField label="采购合同金额（元）" required>
                  <MoneyInput
                    ariaLabel="采购合同金额"
                    disabled={busy}
                    status={amountDecimalInvalid ? 'error' : 'default'}
                    placeholder="0.00"
                    value={amount}
                    onChange={setAmount}
                  />
                </FormField>

                <FormField label="付款到期日">
                  <input
                    aria-label="付款到期日"
                    className="oa-input h-[34px] py-0 text-xs tabular-nums"
                    type="date"
                    ref={dueInput}
                    max="9999-12-31"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                  />
                </FormField>

                <FormField label="主原厂品牌" className="sm:col-span-2">
                  <VendorSelect
                    ariaLabel="主原厂品牌"
                    disabled={busy}
                    value={brand}
                    brands={DEFAULT_VENDOR_BRANDS}
                    onChange={setBrand}
                  />
                </FormField>
              </>
            ) : (
              <>
                {/* 履约形态 */}
                <FormField label="履约形态" className="sm:col-span-2">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      ['warehouse', 'direct_ship', 'software_license', 'pure_service'] as FulfillmentMode[]
                    ).map((m) => {
                      const Icon = MODE_ICON_MAP[m];
                      const active = fulfillmentMode === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={active}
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
                          className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] border px-2.5 py-2 text-[11.5px] font-medium transition active:scale-[0.98] ${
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
                </FormField>

                {/* 合同文本模式与制式条款预设 */}
                <FormField label="合同文本模式">
                  <div className="grid h-[34px] grid-cols-2 gap-1 rounded-[9px] border border-[#DCE4F0] bg-[#F1F5F9]/90 p-[3px]">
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
                          aria-pressed={active}
                          onClick={() => setTemplateMode(val)}
                          className={`relative rounded-[6.5px] px-2 text-xs transition-colors active:scale-[0.98] ${
                            active
                              ? 'font-semibold text-[#1D46B8]'
                              : 'font-medium text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId={tplLayoutId}
                              transition={{ duration: 0.2, ease: EASE_OUT }}
                              className="absolute inset-0 rounded-[6.5px] border border-[#C7D8FE] bg-white shadow-[0_1px_2.5px_rgba(15,23,42,0.08)]"
                            />
                          )}
                          <span className="relative z-10">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </FormField>

                <AnimatePresence mode="wait">
                  {templateMode === 'standard' ? (
                    <motion.div
                      key="std-preset"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16, ease: EASE_OUT }}
                    >
                      <FormField label="制式条款预设">
                        <SegmentedSwitch
                          ariaLabel="制式条款预设"
                          disabled={busy}
                          value={clausePreset}
                          onChange={setClausePreset}
                          options={CLAUSE_PRESET_OPTIONS}
                        />
                      </FormField>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="custom-hint"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16, ease: EASE_OUT }}
                      className="flex items-end pb-1.5 text-[11px] font-medium text-[#B45309]"
                    >
                      审批通过后在附件页完成核对并上传双章 PDF
                    </motion.div>
                  )}
                </AnimatePresence>

                <FormField label="业务类型">
                  <SegmentedSwitch
                    ariaLabel="业务类型"
                    disabled={busy}
                    value={businessType}
                    onChange={setBusinessType}
                    options={BUSINESS_TYPE_OPTIONS}
                  />
                </FormField>

                <FormField label="账期（天）">
                  <MoneyInput
                    ariaLabel="账期（天）"
                    prefix=""
                    suffix="天"
                    step="1"
                    min={0}
                    disabled={busy}
                    value={term}
                    onChange={setTerm}
                  />
                </FormField>

                {channelEnabled && (
                  <FormField label="下游渠道伙伴">
                    <Select
                      aria-label="下游渠道伙伴"
                      disabled={busy}
                      size="middle"
                      showSearch
                      allowClear
                      optionFilterProp="label"
                      placeholder="选择下游代理渠道（直客留空）"
                      value={channelId || undefined}
                      onChange={(v) => setChannelId(v || '')}
                      className="w-full"
                      options={channelList.map((c) => ({ value: c.id, label: c.name }))}
                    />
                  </FormField>
                )}

                <FormField label="综合折扣 (%) / 价格审批单号">
                  <div className="grid grid-cols-12 gap-1.5">
                    <input aria-label="综合折扣（%）"
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={overallDiscountPct}
                      onChange={(e) => setOverallDiscountPct(e.target.value)}
                      placeholder="折扣%"
                      className="oa-input col-span-5 h-[34px] py-0 text-xs tabular-nums"
                    />
                    <input aria-label="价格审批单号"
                      value={priceApprovalNo}
                      onChange={(e) => setPriceApprovalNo(e.target.value)}
                      placeholder="价格审批单号（选填）"
                      className="oa-input col-span-7 h-[34px] py-0 font-mono text-xs"
                    />
                  </div>
                </FormField>

                <FormField label="培训费 / 资金利息（元）">
                  <div className="grid grid-cols-2 gap-1.5">
                    <input aria-label="培训费（元）"
                      type="number"
                      min={0}
                      value={trainingFee}
                      onChange={(e) => setTrainingFee(e.target.value)}
                      placeholder="培训费"
                      className="oa-input h-[34px] py-0 text-xs tabular-nums"
                    />
                    <input aria-label="资金利息（元）"
                      type="number"
                      min={0}
                      value={fundingInterest}
                      onChange={(e) => setFundingInterest(e.target.value)}
                      placeholder="资金利息"
                      className="oa-input h-[34px] py-0 text-xs tabular-nums"
                    />
                  </div>
                </FormField>

                <FormField label="维保 / 服务起止期">
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="date"
                      aria-label="服务开始日期"
                      max={serviceEndDate || undefined}
                      value={serviceStartDate}
                      onChange={(e) => setServiceStartDate(e.target.value)}
                      className="oa-input h-[34px] py-0 text-xs tabular-nums"
                    />
                    <input
                      type="date"
                      aria-label="服务结束日期"
                      min={serviceStartDate || undefined}
                      value={serviceEndDate}
                      onChange={(e) => setServiceEndDate(e.target.value)}
                      className="oa-input h-[34px] py-0 text-xs tabular-nums"
                    />
                  </div>
                </FormField>

                <div className="sm:col-span-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2 text-xs">
                  {(() => {
                    const lowDiscount =
                      overallDiscountPct.trim() !== '' &&
                      Number.isFinite(Number(overallDiscountPct)) &&
                      Number(overallDiscountPct) < 70;
                    return (
                      <>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={isAbnormal || lowDiscount}
                            disabled={lowDiscount}
                            onChange={(e) => setIsAbnormal(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-[#DC2626]"
                          />
                          <span>{lowDiscount ? '折扣低于 70%，已自动标记异常' : '标记异常合同'}</span>
                        </label>
                        {(isAbnormal || lowDiscount) && (
                          <input aria-label="异常原因"
                            value={abnormalNote}
                            onChange={(e) => setAbnormalNote(e.target.value)}
                            placeholder="说明异常原因，如特价折扣或特殊账期"
                            className="oa-input h-7 min-w-[220px] flex-1 bg-white py-0 text-xs"
                          />
                        )}
                      </>
                    );
                  })()}
                </div>
              </>
            )}
          </div>
        </FormGroup>

        {/* 多品牌产品与服务明细行（仅销售合同） */}
        {!purchase && (
          <FormGroup
            title={`产品 / 服务明细（${lines.length} 项）`}
            icon={<Package className="h-3.5 w-3.5" />}
            extra={
              <button
                type="button"
                onClick={addLine}
                className="oa-btn-subtle min-h-8 px-2.5 text-[11.5px]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>添加明细行</span>
              </button>
            }
          >
            {/* 桌面端清爽财务明细表 / 手机端堆叠明细卡（按端型单套挂载，避免重复输入节点） */}
            {!isCompactViewport ? (
            <div role="region" aria-label="产品与服务明细" tabIndex={0} className="overflow-x-auto rounded-xl border border-[#DCE4F0] bg-white">
              <table className="oa-table w-full min-w-[600px] text-xs">
                <thead>
                  <tr>
                    <th className="w-[132px] py-2 pl-3 pr-1.5">原厂品牌</th>
                    <th className="px-1.5 py-2">产品 / 服务名称与型号</th>
                    <th className="w-[74px] px-1.5 py-2 text-right">数量</th>
                    <th className="w-[126px] px-1.5 py-2 text-right">含税单价</th>
                    <th className="w-[106px] px-2 py-2 text-right">行小计</th>
                    <th className="w-[36px] py-2 pr-2" />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((ln, idx) => {
                    const rowAmt =
                      Math.round(
                        Math.max(0, Number(ln.qty) || 0) * Math.max(0, Number(ln.unitPrice) || 0) * 100
                      ) / 100;
                    const priceErr =
                      ln.unitPrice.trim() !== '' && !hasValidMoneyDecimals(ln.unitPrice);
                    return (
                      <tr key={ln.id} className="group/row align-top hover:bg-[#F8FAFF]/75">
                        <td className="py-2 pl-3 pr-1.5">
                          <VendorSelect
                            ariaLabel="品牌"
                            size="small"
                            surface="ghost"
                            disabled={busy}
                            value={ln.brand}
                            brands={DEFAULT_VENDOR_BRANDS}
                            onChange={(brandVal) => updateLine(ln.id, { brand: brandVal })}
                          />
                        </td>
                        <td className="px-1.5 py-2">
                          <div className="space-y-1">
                            <input
                              ref={idx === lines.length - 1 ? newLineRef : undefined}
                              aria-label={`第 ${idx + 1} 行产品或服务名称`}
                              value={ln.productName}
                              onChange={(e) => updateLine(ln.id, { productName: e.target.value })}
                              placeholder="产品或服务名称"
                              className="oa-cell-input h-7 font-medium text-slate-900"
                            />
                            <input
                              aria-label={`第 ${idx + 1} 行规格型号`}
                              value={ln.model}
                              onChange={(e) => updateLine(ln.id, { model: e.target.value })}
                              placeholder="规格型号（选填）"
                              className="oa-cell-input h-6 font-mono text-[11px] text-slate-500"
                            />
                            <div className="grid grid-cols-2 gap-1">
                              <input
                                aria-label={`第 ${idx + 1} 行产品线`}
                                value={ln.productLine}
                                onChange={(e) => updateLine(ln.id, { productLine: e.target.value })}
                                placeholder="产品线（如 大安全）"
                                className="oa-cell-input h-6 text-[11px] text-slate-600"
                              />
                              <select
                                aria-label="行服务方式"
                                value={ln.serviceMode}
                                onChange={(e) => updateLine(ln.id, { serviceMode: e.target.value })}
                                className="h-6 rounded border border-[#E2E8F0] bg-[#FAFBFD] px-1 text-[11px] text-slate-600 outline-none"
                              >
                                {serviceModeOptions.map((m) => (
                                  <option key={m} value={m}>{m}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </td>
                        <td className="border-r border-[#F1F5F9] px-2 py-2">
                          <MoneyInput
                            ariaLabel={`第 ${idx + 1} 行数量`}
                            surface="cell"
                            prefix=""
                            step="1"
                            min={1}
                            placeholder="数量"
                            disabled={busy}
                            value={ln.qty}
                            onChange={(raw) => updateLine(ln.id, { qty: raw })}
                          />
                        </td>
                        <td className="py-2 pl-2.5 pr-1.5">
                          <MoneyInput
                            ariaLabel={`第 ${idx + 1} 行含税单价`}
                            surface="cell"
                            placeholder="含税单价"
                            disabled={busy}
                            status={priceErr ? 'error' : 'default'}
                            value={ln.unitPrice}
                            onChange={(raw) => updateLine(ln.id, { unitPrice: raw })}
                            inputClassName="font-semibold"
                          />
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-slate-800">
                          {rowAmt > 0 ? `¥${rowAmt.toLocaleString('zh-CN')}` : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="py-2 pr-2 text-center">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              aria-label={`删除第 ${idx + 1} 行明细`}
                              onClick={() =>
                                setLines((prev) => prev.filter((item) => item.id !== ln.id))
                              }
                              className="mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 opacity-80 focus-visible:opacity-100 transition hover:bg-rose-50 hover:text-[#DC2626] group-hover/row:opacity-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            ) : (
            <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#DCE4F0] bg-white">
              {lines.map((ln, idx) => {
                const rowAmt =
                  Math.round(
                    Math.max(0, Number(ln.qty) || 0) * Math.max(0, Number(ln.unitPrice) || 0) * 100
                  ) / 100;
                const priceErr =
                  ln.unitPrice.trim() !== '' && !hasValidMoneyDecimals(ln.unitPrice);
                return (
                  <div key={ln.id} className="space-y-2.5 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        #{idx + 1} · {rowAmt > 0 ? `¥${rowAmt.toLocaleString('zh-CN')}` : '待填金额'}
                      </span>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          aria-label={`删除第 ${idx + 1} 行明细`}
                          onClick={() =>
                            setLines((prev) => prev.filter((item) => item.id !== ln.id))
                          }
                          className="min-h-9 min-w-9 rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <VendorSelect
                      ariaLabel="品牌"
                      size="small"
                      disabled={busy}
                      value={ln.brand}
                      brands={DEFAULT_VENDOR_BRANDS}
                      onChange={(brandVal) => updateLine(ln.id, { brand: brandVal })}
                    />
                    <input
                      ref={idx === lines.length - 1 ? newLineRef : undefined}
                      aria-label={`第 ${idx + 1} 行产品或服务名称`}
                      value={ln.productName}
                      onChange={(e) => updateLine(ln.id, { productName: e.target.value })}
                      placeholder="产品或服务名称"
                      className="oa-input h-8 py-0 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        aria-label={`第 ${idx + 1} 行规格型号`}
                        value={ln.model || ''}
                        onChange={(e) => updateLine(ln.id, { model: e.target.value })}
                        placeholder="规格型号"
                        className="oa-input h-8 py-0 font-mono text-xs"
                      />
                      <input
                        aria-label={`第 ${idx + 1} 行产品线`}
                        value={ln.productLine || ''}
                        onChange={(e) => updateLine(ln.id, { productLine: e.target.value })}
                        placeholder="产品线"
                        className="oa-input h-8 py-0 text-xs"
                      />
                    </div>
                    <select
                      aria-label="服务模式"
                      disabled={busy}
                      value={ln.serviceMode || serviceModeOptions[0]}
                      onChange={(e) => updateLine(ln.id, { serviceMode: e.target.value })}
                      className="oa-input h-8 py-0 text-xs"
                    >
                      {serviceModeOptions.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <MoneyInput
                        ariaLabel={`第 ${idx + 1} 行数量`}
                        prefix=""
                        step="1"
                        min={1}
                        placeholder="数量"
                        disabled={busy}
                        value={ln.qty}
                        onChange={(raw) => updateLine(ln.id, { qty: raw })}
                      />
                      <MoneyInput
                        ariaLabel={`第 ${idx + 1} 行含税单价`}
                        placeholder="含税单价"
                        disabled={busy}
                        status={priceErr ? 'error' : 'default'}
                        value={ln.unitPrice}
                        onChange={(raw) => updateLine(ln.id, { unitPrice: raw })}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            )}

            {usingDirectAmount && (
              <FormField label="合同金额（元）" required className="pt-1">
                <MoneyInput
                  ariaLabel="合同金额"
                  disabled={busy}
                  status={amountDecimalInvalid ? 'error' : 'default'}
                  placeholder="0.00"
                  value={amount}
                  onChange={setAmount}
                />
              </FormField>
            )}
          </FormGroup>
        )}

        {term.trim() && !/^[0-9]{1,5}$/.test(term) && (
          <div role="alert" className="text-xs font-medium text-[#B45309]">账期请填写 0 至 99999 之间的整数</div>
        )}
        {quantityInvalid && (
          <div role="alert" className="text-xs font-medium text-[#B45309]">
            数量须为正整数
          </div>
        )}
        {amountDecimalInvalid && (
          <div role="alert" className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] font-medium text-[#B45309] ring-1 ring-amber-200">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>金额最多保留两位小数</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </fieldset>
    </Modal>
  );
};
