import React, { useMemo } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Briefcase,
  Calculator,
  Check,
  CreditCard,
  FileText,
  Gift,
  Package,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import { useMediaQuery } from '@/hooks/useViewport';
import { PriceVoucherInput } from '@/components/crm/PriceVoucher';
import { QuoteTerms, type QuoteTermsValue } from '@/components/crm/QuoteTerms';
import {
  DEFAULT_VENDOR_BRANDS,
  FormField,
  FormGroup,
  MoneyInput,
  TaxRateSelect,
  VendorSelect,
} from '@/components/ui/OverlayFormKit';
import { DEFAULT_MARGIN_REDLINE, calculatePriceFinancials } from '@/services/api/pricing.api';
import { API_MODE } from '@/services/http';
import type { EquipmentLineItem, ProjectRecord, PurchasePaymentLine } from '@/types/oa';

export type PurchasePaymentDraft = PurchasePaymentLine & { scan?: File };

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const fmtMoney = (v: number) =>
  `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export interface PriceApprovalCreateModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  submitting: boolean;
  submitError: string | null;
  /** 传入 projectOptions 时允许切换关联项目（价格审批总览入口）；否则锁定固定 project（项目详情抽屉入口） */
  projectOptions?: ProjectRecord[];
  selectedProjectId?: string;
  onSelectProject?: (projectId: string) => void;
  project: ProjectRecord | null;
  items: EquipmentLineItem[];
  onUpdateItem: (id: string, patch: Partial<EquipmentLineItem>) => void;
  onAddItem: () => void;
  onRemoveItem: (id: string) => void;
  expenseInput: string;
  onChangeExpense: (val: string) => void;
  terms: QuoteTermsValue;
  onChangeTerms: (terms: QuoteTermsValue) => void;
  reason: string;
  onChangeReason: (val: string) => void;
  reasonPlaceholder?: string;
  costMissing: boolean;
  preview: ReturnType<typeof calculatePriceFinancials> | null;
  /** 仅在价格审批总览入口启用采购付款明细录入 */
  payments?: PurchasePaymentDraft[];
  onAddPayment?: () => void;
  onUpdatePayment?: (id: string, patch: Partial<PurchasePaymentDraft>) => void;
  onRemovePayment?: (id: string) => void;
  canUploadVoucher?: boolean;
  onVoucherError?: (msg: string) => void;
  /** 可选自定义表单字段可访问名称，兼容两端入口语义 */
  costAriaLabel?: string;
  disableSubmitWhenMissingCost?: boolean;
  missingCostHint?: string;
}

export const PriceApprovalCreateModal: React.FC<PriceApprovalCreateModalProps> = ({
  open,
  onClose,
  onSubmit,
  submitting,
  submitError,
  projectOptions,
  selectedProjectId,
  onSelectProject,
  project,
  items,
  onUpdateItem,
  onAddItem,
  onRemoveItem,
  expenseInput,
  onChangeExpense,
  terms,
  onChangeTerms,
  reason,
  onChangeReason,
  reasonPlaceholder = '填写特价背景、竞争态势或付款条款说明（选填）',
  costMissing,
  preview,
  payments,
  onAddPayment,
  onUpdatePayment,
  onRemovePayment,
  canUploadVoucher = false,
  onVoucherError,
  costAriaLabel = '含税采购单价',
  disableSubmitWhenMissingCost = false,
  missingCostHint = '请填写每项含税采购单价以核算毛利',
}) => {
  const isCompactTable = useMediaQuery('(max-width: 959px)');
  const errorRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (open && submitError && !submitting) {
      errorRef.current?.focus({ preventScroll: true });
      errorRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [open, submitError, submitting]);
  const selectableProjects = Boolean(projectOptions && onSelectProject);
  const redline = preview?.companyMarginRedline ?? DEFAULT_MARGIN_REDLINE;
  const expenseNum = Math.max(0, Number(expenseInput) || 0);

  const projectSelectOptions = useMemo(
    () =>
      (projectOptions || []).map((p) => ({
        value: p.id,
        label: p.name,
        searchText: `${p.name} ${p.customerName} ${p.salesOwner} ${p.brand} ${p.stage}`.toLowerCase(),
        project: p,
      })),
    [projectOptions]
  );

  const tableTotals = useMemo(() => {
    let totalQty = 0;
    let totalSales = 0;
    let totalCost = 0;
    let allCostFilled = items.length > 0;
    for (const it of items) {
      const qty = Math.max(0, Number(it.qty) || 0);
      totalQty += qty;
      if (!it.isGift) {
        totalSales += qty * Math.max(0, Number(it.unitPrice) || 0);
      }
      if (it.costPrice != null && Number.isFinite(it.costPrice)) {
        totalCost += qty * Math.max(0, Number(it.costPrice));
      } else {
        allCostFilled = false;
      }
    }
    return {
      totalQty,
      totalSales: Math.round(totalSales * 100) / 100,
      totalCost: Math.round(totalCost * 100) / 100,
      allCostFilled,
    };
  }, [items]);

  const expenseRatioPct =
    preview && preview.salesAmount > 0 && expenseNum > 0
      ? ((expenseNum / preview.salesAmount) * 100).toFixed(1)
      : null;

  const isSpecial = preview?.isSpecialPrice === '特价单';
  const showPaymentsSection = Boolean(payments && onAddPayment && onUpdatePayment && onRemovePayment);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title="发起价格审批"
      subtitle={!selectableProjects && project ? `${project.name} · ${project.customerName}` : undefined}
      icon={<Calculator className="h-4 w-4" />}
      badge={
        preview && !costMissing ? (
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
              isSpecial
                ? 'bg-amber-50 text-[#B45309] ring-amber-200/80'
                : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
            }`}
          >
            {preview.isSpecialPrice}
          </span>
        ) : undefined
      }
      tone="brand"
      maxWidthClass="max-w-[1080px]"
      footerLeft={
        costMissing || !preview ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
            <span className="text-slate-500">
              含税总额{' '}
              <strong className="font-bold text-slate-900">{fmtMoney(tableTotals.totalSales)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80">
              <AlertTriangle className="h-3 w-3 shrink-0 text-[#D97706]" />
              {!project ? '请先选择关联项目' : missingCostHint}
            </span>
          </div>
        ) : (
          <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums sm:w-auto">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] text-slate-400">含税总额</span>
              <strong className="text-[14px] font-bold text-slate-900">
                {fmtMoney(preview.salesAmount)}
              </strong>
            </div>
            <span className="hidden h-3.5 w-px bg-[#DCE4F0] sm:inline-block" aria-hidden="true" />
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] text-slate-400">采购成本</span>
              <strong className="font-semibold text-slate-700">
                {fmtMoney(preview.purchaseTotalAmount)}
              </strong>
            </div>
            <span className="hidden h-3.5 w-px bg-[#DCE4F0] sm:inline-block" aria-hidden="true" />
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] text-slate-400">净毛利</span>
              <strong
                className={`text-[13.5px] font-bold ${
                  preview.grossProfitAmount < 0 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'
                }`}
              >
                {fmtMoney(preview.grossProfitAmount)}
              </strong>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ring-1 ring-inset ${
                API_MODE === 'remote' && selectableProjects
                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                  : preview.isHealthy
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/90'
                  : 'bg-rose-50 text-[#DC2626] ring-rose-200/90'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  API_MODE === 'remote' && selectableProjects
                    ? 'bg-[#2356D8]'
                    : preview.isHealthy
                    ? 'bg-[#0F8A5F]'
                    : 'bg-[#DC2626]'
                }`}
              />
              预估毛利率 {preview.grossMarginRate.toFixed(1)}%
              {!(API_MODE === 'remote' && selectableProjects) && !preview.isHealthy
                ? `（低于 ${redline}% 红线）`
                : ''}
            </span>
          </div>
        )
      }
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="oa-btn-ghost min-h-[36px] justify-center text-xs sm:min-h-[34px]"
          >
            取消
          </button>
          <button
            type="button"
            disabled={
              submitting ||
              !project ||
              (disableSubmitWhenMissingCost && costMissing)
            }
            onClick={onSubmit}
            className="oa-btn-brand min-h-[36px] justify-center text-xs disabled:opacity-50 sm:min-h-[34px]"
          >
            <Check className="h-3.5 w-3.5" />
            {submitting ? '提交中...' : '提交价格审批'}
          </button>
        </div>
      }
    >
      <div className="space-y-5 text-xs [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
        <AnimatePresence initial={false}>
          {submitError && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              ref={errorRef} tabIndex={-1}
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/90 px-3.5 py-2.5 text-[#BE123C]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words font-medium">{submitError}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 第一段：关联项目与基础条款 */}
        <FormGroup
          title={selectableProjects ? '关联项目与报价条款' : '报价条款与费用'}
          icon={<Briefcase className="h-3.5 w-3.5" />}
          extra={
            project && (
              <div className="hidden flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 sm:flex">
                <span>
                  负责人 <strong className="font-semibold text-slate-800">{project.salesOwner}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  阶段 <strong className="font-semibold text-[#1D46B8]">{project.stage}</strong>
                </span>
              </div>
            )
          }
        >
          {selectableProjects && (
            <div className="space-y-2">
              <FormField label="关联销售项目" required>
                <Select
                  aria-label="关联销售项目"
                  showSearch
                  disabled={submitting}
                  className="w-full"
                  placeholder="搜索项目名称、客户或负责人"
                  value={selectedProjectId || undefined}
                  onChange={(nextId) => onSelectProject?.(nextId)}
                  optionFilterProp="searchText"
                  options={projectSelectOptions}
                  notFoundContent={
                    <div className="py-4 text-center text-xs text-slate-400">
                      暂无可关联的在跟项目
                    </div>
                  }
                  labelRender={(props) => {
                    const matched = (projectOptions || []).find((p) => p.id === props.value);
                    if (!matched) return props.label;
                    return (
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <VendorLogo brand={matched.brand} size="xs" variant="glyph" />
                          <span className="truncate font-semibold text-slate-900">{matched.name}</span>
                          <span className="hidden truncate text-[11.5px] text-slate-400 md:inline">
                            {matched.customerName}
                          </span>
                        </div>
                        <span className="shrink-0 rounded-md bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                          {matched.stage} · ¥{(matched.expectedAmount / 10000).toFixed(1)}万
                        </span>
                      </div>
                    );
                  }}
                  optionRender={(oriOption) => {
                    const p = (oriOption.data as (typeof projectSelectOptions)[number]).project;
                    return (
                      <div className="flex items-center justify-between gap-3 py-1">
                        <div className="flex min-w-0 items-center gap-2">
                          <VendorLogo brand={p.brand} size="xs" variant="glyph" />
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-semibold text-slate-900">
                              {p.name}
                            </div>
                            <div className="truncate text-[11px] text-slate-400">
                              {p.customerName} · {p.salesOwner}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="text-[11.5px] font-bold text-[#1D46B8]">
                            ¥{(p.expectedAmount / 10000).toFixed(1)}万
                          </div>
                          <div className="text-[10.5px] text-slate-400">{p.stage}</div>
                        </div>
                      </div>
                    );
                  }}
                />
              </FormField>

              {project && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 text-[11.5px] text-slate-500">
                  <span className="truncate">
                    客户：<strong className="font-semibold text-slate-800">{project.customerName}</strong>
                  </span>
                  <span className="text-slate-300 sm:hidden">·</span>
                  <span className="sm:hidden">
                    负责人：<strong className="font-semibold text-slate-800">{project.salesOwner}</strong>
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    预签金额：
                    <strong className="font-semibold tabular-nums text-slate-800">
                      {fmtMoney(project.expectedAmount)}
                    </strong>
                  </span>
                </div>
              )}
            </div>
          )}

          <QuoteTerms
            value={terms}
            onChange={onChangeTerms}
            disabled={submitting}
            extraSlot={
              <FormField
                label="预估项目费用（元）"
                rightSlot={
                  expenseRatioPct ? (
                    <span className="font-mono text-[10.5px] font-medium tabular-nums text-slate-500">
                      占报价 {expenseRatioPct}%
                    </span>
                  ) : undefined
                }
              >
                <MoneyInput
                  ariaLabel="预估项目费用（元）"
                  disabled={submitting}
                  value={expenseInput}
                  onChange={onChangeExpense}
                  placeholder="0"
                />
              </FormField>
            }
          />
        </FormGroup>

        {/* 第二段：产品报价明细（宽敞双行主列 + 无嵌套清爽财务表格） */}
        <FormGroup
          title={`产品报价明细（${items.length} 项）`}
          icon={<Package className="h-3.5 w-3.5" />}
          extra={
            <button
              type="button"
              disabled={submitting}
              onClick={onAddItem}
              className="oa-btn-subtle h-7 px-2.5 text-[11.5px]"
            >
              <Plus className="h-3.5 w-3.5" />
              新增明细行
            </button>
          }
        >
          {/* 移动端与平板竖屏（<1024px）：精致堆叠式报价行卡；桌面端：专业财务报价单表格 */}
          {isCompactTable ? (
          <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#DCE4F0] bg-white">
            {items.map((it, idx) => {
              const qty = Math.max(0, Number(it.qty) || 0);
              const lineSales = it.isGift ? 0 : qty * (Number(it.unitPrice) || 0);
              const hasCost = it.costPrice != null && Number.isFinite(it.costPrice);
              const lineCost = hasCost ? qty * Number(it.costPrice) : 0;
              const lineMargin =
                !it.isGift && hasCost && lineSales > 0
                  ? ((lineSales - lineCost) / lineSales) * 100
                  : null;
              return (
                <div key={it.id} className="space-y-3 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#EEF3FF] font-mono text-[10.5px] font-bold text-[#1D46B8]">
                        {idx + 1}
                      </span>
                      <span className="text-[13px] font-bold text-slate-900">
                        {fmtMoney(lineSales)}
                      </span>
                      {lineMargin !== null && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
                            lineMargin < redline
                              ? 'bg-rose-50 text-[#DC2626]'
                              : 'bg-emerald-50 text-[#0F8A5F]'
                          }`}
                        >
                          毛利 {lineMargin.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={submitting}
                        aria-pressed={Boolean(it.isStrategic)}
                        onClick={() => onUpdateItem(it.id, { isStrategic: !it.isStrategic })}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold transition ${
                          it.isStrategic
                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                            : 'bg-[#F3F6FA] text-slate-400 hover:text-slate-600'
                        }`}
                      >
                        <Sparkles className="h-2.5 w-2.5" />
                        战略
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        aria-pressed={Boolean(it.isGift)}
                        onClick={() => onUpdateItem(it.id, { isGift: !it.isGift })}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold transition ${
                          it.isGift
                            ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                            : 'bg-[#F3F6FA] text-slate-400 hover:text-slate-600'
                        }`}
                      >
                        <Gift className="h-2.5 w-2.5" />
                        赠送
                      </button>
                      {items.length > 1 && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => onRemoveItem(it.id)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          title="移除该行"
                          aria-label="移除该行"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[10.5px] font-medium text-slate-500">原厂品牌</label>
                      <VendorSelect
                        size="small"
                        disabled={submitting}
                        value={it.brand}
                        brands={DEFAULT_VENDOR_BRANDS}
                        onChange={(brand) => onUpdateItem(it.id, { brand })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10.5px] font-medium text-slate-500">税率</label>
                      <TaxRateSelect
                        size="small"
                        surface="default"
                        disabled={submitting}
                        value={it.taxRate ?? 13}
                        onChange={(taxRate) => onUpdateItem(it.id, { taxRate })}
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="mb-1 block text-[10.5px] font-medium text-slate-500">产品名称</label>
                      <input
                        disabled={submitting}
                        value={it.productName}
                        onChange={(e) => onUpdateItem(it.id, { productName: e.target.value })}
                        aria-label="产品名称"
                        placeholder="产品名称"
                        className="oa-input h-8 px-2.5 py-0 text-xs"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="mb-1 block text-[10.5px] font-medium text-slate-500">规格型号</label>
                      <input
                        disabled={submitting}
                        value={it.model}
                        onChange={(e) => onUpdateItem(it.id, { model: e.target.value })}
                        aria-label="规格型号"
                        placeholder="规格型号（选填）"
                        className="oa-input h-8 px-2.5 py-0 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10.5px] font-medium text-slate-500">数量</label>
                      <MoneyInput
                        prefix=""
                        suffix={it.unit || '台'}
                        step="1"
                        min={1}
                        ariaLabel="数量"
                        disabled={submitting}
                        value={it.qty}
                        onChange={(raw) =>
                          onUpdateItem(it.id, { qty: Math.max(1, Math.round(Number(raw) || 1)) })
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10.5px] font-medium text-slate-500">目录单价</label>
                      <MoneyInput
                        ariaLabel="目录单价"
                        disabled={submitting}
                        value={it.listPrice ?? 0}
                        onChange={(raw) =>
                          onUpdateItem(it.id, { listPrice: Math.max(0, Number(raw) || 0) })
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[10.5px] font-medium text-slate-500">含税售单价</label>
                      <MoneyInput
                        ariaLabel="含税售单价"
                        disabled={submitting || Boolean(it.isGift)}
                        value={it.isGift ? 0 : it.unitPrice}
                        onChange={(raw) =>
                          onUpdateItem(it.id, { unitPrice: Math.max(0, Number(raw) || 0) })
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[10.5px] font-medium text-[#B45309]">
                        含税采单价 *
                      </label>
                      <MoneyInput
                        ariaLabel={costAriaLabel}
                        placeholder="待填写"
                        disabled={submitting}
                        status={!hasCost ? 'warning' : 'default'}
                        value={it.costPrice ?? ''}
                        onChange={(raw) =>
                          onUpdateItem(it.id, { costPrice: raw === '' ? undefined : Number(raw) })
                        }
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          ) : (
          <div tabIndex={0} role="region" aria-label="报价明细" className="overflow-x-auto rounded-xl border border-[#DCE4F0] bg-white">
            <table className="oa-table w-full min-w-[880px] text-xs">
              <thead>
                <tr>
                  <th className="py-2.5 pl-3 pr-2">原厂与产品配置</th>
                  <th className="w-[64px] px-1.5 py-2.5 text-right">数量</th>
                  <th className="w-[104px] px-1.5 py-2.5 text-right">目录单价</th>
                  <th className="w-[110px] px-1.5 py-2.5 text-right">含税售单价</th>
                  <th className="w-[110px] px-1.5 py-2.5 text-right">
                    含税采单价 <span className="text-[#DC2626]">*</span>
                  </th>
                  <th className="w-[66px] px-1.5 py-2.5 text-right">税率</th>
                  <th className="w-[104px] px-2 py-2.5 text-right">行小计</th>
                  <th className="w-[34px] py-2.5 pr-2 text-center" />
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => {
                  const qty = Math.max(0, Number(it.qty) || 0);
                  const listUnit = Math.max(0, Number(it.listPrice) || 0);
                  const sellUnit = it.isGift ? 0 : Math.max(0, Number(it.unitPrice) || 0);
                  const hasCost = it.costPrice != null && Number.isFinite(it.costPrice);
                  const costUnit = hasCost ? Math.max(0, Number(it.costPrice)) : 0;
                  const lineSales = Math.round(qty * sellUnit * 100) / 100;
                  const lineCost = Math.round(qty * costUnit * 100) / 100;
                  const discountRatio =
                    !it.isGift && listUnit > 0 && sellUnit > 0 ? (sellUnit / listUnit) * 10 : null;
                  const lineMargin =
                    !it.isGift && hasCost && lineSales > 0
                      ? ((lineSales - lineCost) / lineSales) * 100
                      : null;

                  return (
                    <tr
                      key={it.id}
                      className={`group/row align-top transition-colors hover:bg-[#F8FAFF]/75 ${
                        it.isGift ? 'bg-amber-50/25' : ''
                      }`}
                    >
                      <td className="py-2.5 pl-3 pr-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F1F5F9] font-mono text-[10px] font-semibold text-slate-500">
                              {idx + 1}
                            </span>
                            <div className="w-[96px] shrink-0">
                              <VendorSelect
                                size="small"
                                surface="ghost"
                                disabled={submitting}
                                value={it.brand}
                                brands={DEFAULT_VENDOR_BRANDS}
                                onChange={(brand) => onUpdateItem(it.id, { brand })}
                              />
                            </div>
                            <input
                              disabled={submitting}
                              value={it.productName}
                              onChange={(e) => onUpdateItem(it.id, { productName: e.target.value })}
                              aria-label="产品名称"
                              placeholder="产品名称"
                              className="oa-cell-input h-7 flex-1 font-semibold text-slate-900"
                            />
                          </div>
                          <div className="flex items-center gap-1.5 pl-[26px]">
                            <input
                              disabled={submitting}
                              value={it.model}
                              onChange={(e) => onUpdateItem(it.id, { model: e.target.value })}
                              aria-label="规格型号"
                              placeholder="型号"
                              className="oa-cell-input h-6 flex-1 font-mono text-[11px] text-slate-500"
                            />
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={submitting}
                                aria-pressed={Boolean(it.isStrategic)}
                                onClick={() => onUpdateItem(it.id, { isStrategic: !it.isStrategic })}
                                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                  it.isStrategic
                                    ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                    : 'bg-[#F3F6FA] text-slate-400 hover:bg-[#E8EEF6] hover:text-slate-600'
                                }`}
                              >
                                战略
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                aria-pressed={Boolean(it.isGift)}
                                onClick={() => onUpdateItem(it.id, { isGift: !it.isGift })}
                                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                  it.isGift
                                    ? 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200'
                                    : 'bg-[#F3F6FA] text-slate-400 hover:bg-[#E8EEF6] hover:text-slate-600'
                                }`}
                              >
                                赠送
                              </button>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="border-r border-[#F1F5F9] px-2 py-2.5">
                        <MoneyInput
                          surface="cell"
                          prefix=""
                          step="1"
                          min={1}
                          ariaLabel="数量"
                          disabled={submitting}
                          value={it.qty}
                          onChange={(raw) =>
                            onUpdateItem(it.id, { qty: Math.max(1, Math.round(Number(raw) || 1)) })
                          }
                        />
                        <div className="mt-1 pr-1.5 text-right text-[10px] text-slate-400">
                          {it.unit || '台'}
                        </div>
                      </td>

                      <td className="pl-2.5 pr-1.5 py-2.5">
                        <MoneyInput
                          surface="cell"
                          ariaLabel="目录单价"
                          disabled={submitting}
                          value={it.listPrice ?? 0}
                          onChange={(raw) =>
                            onUpdateItem(it.id, { listPrice: Math.max(0, Number(raw) || 0) })
                          }
                          inputClassName="text-slate-600"
                        />
                      </td>

                      <td className="px-1.5 py-2.5">
                        <MoneyInput
                          surface="cell"
                          ariaLabel="含税售单价"
                          disabled={submitting || Boolean(it.isGift)}
                          value={it.isGift ? 0 : it.unitPrice}
                          onChange={(raw) =>
                            onUpdateItem(it.id, { unitPrice: Math.max(0, Number(raw) || 0) })
                          }
                          inputClassName="font-semibold text-slate-900"
                        />
                        <div className="mt-1 pr-1.5 text-right text-[10px] tabular-nums">
                          {it.isGift ? (
                            <span className="font-medium text-[#B45309]">赠品免收</span>
                          ) : discountRatio !== null ? (
                            <span
                              className={
                                discountRatio < 8 ? 'font-medium text-[#B45309]' : 'text-slate-400'
                              }
                            >
                              {discountRatio >= 9.95 ? '正价' : `${discountRatio.toFixed(1)} 折`}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-1.5 py-2.5">
                        <MoneyInput
                          surface="cell"
                          ariaLabel={costAriaLabel}
                          placeholder="待填写"
                          disabled={submitting}
                          status={!hasCost ? 'warning' : 'default'}
                          value={it.costPrice ?? ''}
                          onChange={(raw) =>
                            onUpdateItem(it.id, { costPrice: raw === '' ? undefined : Number(raw) })
                          }
                        />
                        <div className="mt-1 pr-1.5 text-right text-[10px] tabular-nums">
                          {lineMargin !== null ? (
                            <span
                              className={`font-semibold ${
                                lineMargin < redline ? 'text-[#DC2626]' : 'text-[#0F8A5F]'
                              }`}
                            >
                              毛利 {lineMargin.toFixed(1)}%
                            </span>
                          ) : !hasCost ? (
                            <span className="font-medium text-[#D97706]">必填</span>
                          ) : it.isGift ? (
                            <span className="text-slate-400">计入成本</span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-1.5 py-2.5">
                        <TaxRateSelect
                          size="small"
                          surface="ghost"
                          disabled={submitting}
                          value={it.taxRate ?? 13}
                          onChange={(taxRate) => onUpdateItem(it.id, { taxRate })}
                        />
                      </td>

                      <td className="px-2 py-2.5 text-right tabular-nums">
                        <div className="pt-1 text-[12.5px] font-bold text-slate-900">
                          {fmtMoney(lineSales)}
                        </div>
                        {hasCost && (
                          <div className="mt-1 text-[10px] text-slate-400">
                            采 {fmtMoney(lineCost)}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 pr-2 text-center">
                        {items.length > 1 && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => onRemoveItem(it.id)}
                            className="mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 opacity-65 transition hover:bg-rose-50 hover:text-[#DC2626] group-hover/row:opacity-100"
                            title="移除该行"
                            aria-label="移除该行"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="py-2.5 pl-3 pr-2 text-xs font-semibold text-slate-600">
                    明细合计（{items.length} 项）
                  </td>
                  <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-slate-700">
                    {tableTotals.totalQty}
                  </td>
                  <td className="px-2 py-2.5 text-right text-slate-400">—</td>
                  <td className="px-2 py-2.5 text-right font-bold tabular-nums text-[#1D46B8]">
                    {fmtMoney(tableTotals.totalSales)}
                  </td>
                  <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-slate-700">
                    {tableTotals.allCostFilled ? fmtMoney(tableTotals.totalCost) : '—'}
                  </td>
                  <td className="px-2 py-2.5" />
                  <td className="px-2 py-2.5 text-right font-bold tabular-nums text-slate-900">
                    {fmtMoney(tableTotals.totalSales)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          )}
        </FormGroup>

        {/* 第三段：采购付款明细（按需展开，零冗余占位） */}
        {showPaymentsSection && (
          <fieldset disabled={submitting}>
            <FormGroup
              title={
                payments!.length > 0
                  ? `采购付款明细（${payments!.length} 笔）`
                  : '采购付款明细'
              }
              icon={<CreditCard className="h-3.5 w-3.5" />}
              extra={
                <button
                  type="button"
                  onClick={onAddPayment}
                  className="oa-btn-subtle h-7 px-2.5 text-[11.5px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加采购付款明细
                </button>
              }
            >
              <AnimatePresence initial={false}>
                {payments!.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2, ease: EASE_OUT }}
                    className="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#DCE4F0] bg-[#FAFBFD]/70"
                  >
                    {payments!.map((row, pIdx) => (
                      <div key={row.id} className="space-y-2.5 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-5 items-center rounded-md bg-white px-1.5 font-mono text-[10.5px] font-semibold text-slate-600 ring-1 ring-[#DCE4F0]">
                              #{pIdx + 1}
                            </span>
                            <label
                              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                                row.isSpecialPurchase
                                  ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                  : 'bg-white text-slate-500 ring-1 ring-[#DCE4F0] hover:text-slate-800'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={row.isSpecialPurchase}
                                onChange={(e) =>
                                  onUpdatePayment!(row.id, {
                                    isSpecialPurchase: e.target.checked,
                                  })
                                }
                                className="h-4 w-4 rounded accent-[#D97706]"
                              />
                              特价采购
                            </label>
                          </div>
                          <button
                            type="button"
                            aria-label="移除采购付款明细"
                            onClick={() => onRemovePayment!(row.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-6">
                          <div className="md:col-span-2">
                            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                              供应商 <span className="text-[#DC2626]">*</span>
                            </label>
                            <input
                              className="oa-input h-8 py-0 text-xs"
                              placeholder="供应商全称"
                              aria-label="供应商"
                              value={row.supplierName}
                              onChange={(e) =>
                                onUpdatePayment!(row.id, { supplierName: e.target.value })
                              }
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                              品牌线
                            </label>
                            <input
                              className="oa-input h-8 py-0 text-xs"
                              placeholder="如：深信服"
                              aria-label="品牌线"
                              value={row.brandLine}
                              onChange={(e) =>
                                onUpdatePayment!(row.id, { brandLine: e.target.value })
                              }
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                              采购金额（元） <span className="text-[#DC2626]">*</span>
                            </label>
                            <input
                              className="oa-input h-8 py-0 text-right text-xs tabular-nums"
                              type="number"
                              min={0}
                              step="0.01"
                              placeholder="0.00"
                              aria-label="采购金额"
                              value={Number.isFinite(row.purchaseAmount) ? row.purchaseAmount : ''}
                              onChange={(e) =>
                                onUpdatePayment!(row.id, { purchaseAmount: e.target.valueAsNumber })
                              }
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                              采购折扣（%） <span className="text-[#DC2626]">*</span>
                            </label>
                            <input
                              className="oa-input h-8 py-0 text-right text-xs tabular-nums"
                              type="number"
                              min={0}
                              max={100}
                              step="0.01"
                              placeholder="如 75"
                              aria-label="采购折扣"
                              value={
                                Number.isFinite(row.purchaseDiscountRate)
                                  ? row.purchaseDiscountRate
                                  : ''
                              }
                              onChange={(e) =>
                                onUpdatePayment!(row.id, {
                                  purchaseDiscountRate: e.target.valueAsNumber,
                                })
                              }
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                              付款账期
                            </label>
                            <input
                              className="oa-input h-8 py-0 text-xs"
                              placeholder="如：货到 15 天"
                              aria-label="付款账期"
                              value={row.paymentCycle}
                              onChange={(e) =>
                                onUpdatePayment!(row.id, { paymentCycle: e.target.value })
                              }
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                              原厂批复编号
                            </label>
                            <input
                              className="oa-input h-8 py-0 font-mono text-xs"
                              placeholder="特价批复号（选填）"
                              aria-label="原厂批复编号"
                              value={row.vendorApprovalNo ?? ''}
                              onChange={(e) =>
                                onUpdatePayment!(row.id, { vendorApprovalNo: e.target.value })
                              }
                            />
                          </div>
                          {canUploadVoucher && (
                            <div className="flex min-w-0 flex-wrap items-end gap-2 sm:col-span-2 md:col-span-4">
                              {row.scan && (
                                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                                  <span className="shrink-0">有效至</span>
                                  <input
                                    type="date"
                                    className="oa-input h-8 w-[134px] py-0 text-xs tabular-nums"
                                    value={row.validUntil || ''}
                                    onChange={(e) =>
                                      onUpdatePayment!(row.id, { validUntil: e.target.value })
                                    }
                                  />
                                </label>
                              )}
                              <div className="flex min-w-[136px] flex-1 flex-wrap items-center gap-2 pt-1">
                                <PriceVoucherInput
                                  file={row.scan}
                                  disabled={submitting}
                                  onChange={(scan) => onUpdatePayment!(row.id, { scan })}
                                  onError={(msg) => onVoucherError?.(msg)}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </FormGroup>
          </fieldset>
        )}

        {/* 第四段：申请说明 */}
        <FormGroup title="申请说明" icon={<FileText className="h-3.5 w-3.5" />}>
          <textarea
            rows={2}
            disabled={submitting}
            value={reason}
            onChange={(e) => onChangeReason(e.target.value)}
            aria-label="申请说明"
            placeholder={reasonPlaceholder}
            className="oa-input min-h-[68px] resize-y text-xs leading-relaxed"
          />
        </FormGroup>
      </div>
    </Modal>
  );
};
