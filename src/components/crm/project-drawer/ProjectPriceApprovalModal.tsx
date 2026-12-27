import React from 'react';
import { AlertTriangle, Calculator, Check, Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { QuoteTerms } from '@/components/crm/QuoteTerms';
import { DEFAULT_MARGIN_REDLINE, calculatePriceFinancials } from '@/services/api/pricing.api';
import type { EquipmentLineItem, ProjectRecord } from '@/types/oa';

export interface ProjectPriceApprovalModalProps {
  open: boolean;
  project: ProjectRecord;
  priceSubmitting: boolean;
  costMissing: boolean;
  priceDraftPreview: ReturnType<typeof calculatePriceFinancials> | null;
  priceSubmitError: string | null;
  priceExpenseDraft: string;
  onChangePriceExpense: (val: string) => void;
  priceDraftItems: EquipmentLineItem[];
  setPriceDraftItems: React.Dispatch<React.SetStateAction<EquipmentLineItem[]>>;
  terms: Parameters<typeof QuoteTerms>[0]['value'];
  onChangeTerms: Parameters<typeof QuoteTerms>[0]['onChange'];
  priceReasonDraft: string;
  onChangePriceReason: (val: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

const DEFAULT_BRANDS = [
  '深信服', '华为', 'IP-guard', '腾讯云', '阿里云', '长亭', '天融信', '安恒', '华三', '思科', '文亭',
];

export const ProjectPriceApprovalModal: React.FC<ProjectPriceApprovalModalProps> = ({
  open,
  project,
  priceSubmitting,
  costMissing,
  priceDraftPreview,
  priceSubmitError,
  priceExpenseDraft,
  onChangePriceExpense,
  priceDraftItems,
  setPriceDraftItems,
  terms,
  onChangeTerms,
  priceReasonDraft,
  onChangePriceReason,
  onClose,
  onSubmit,
}) => {
  const updateRow = (id: string, patch: Partial<EquipmentLineItem>) => {
    setPriceDraftItems((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!priceSubmitting) onClose(); }}
      title="发起价格审批"
      subtitle={`${project.name} · ${project.customerName}`}
      icon={<Calculator className="h-4 w-4" />}
      tone="brand"
      maxWidthClass="max-w-4xl"
      footerLeft={
        !priceDraftPreview ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
            请填写每项含税采购单价以核算毛利
          </span>
        ) : (
          <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums sm:w-auto">
            <span className="text-slate-500">
              含税总额 <strong className="text-slate-900">¥{priceDraftPreview.salesAmount.toLocaleString('zh-CN')}</strong>
            </span>
            <span className="text-slate-500">
              净毛利{' '}
              <strong className={priceDraftPreview.grossProfitAmount < 0 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}>
                ¥{priceDraftPreview.grossProfitAmount.toLocaleString('zh-CN')}
              </strong>
            </span>
            <span
              className={`rounded-full px-2 py-0.5 font-bold ${
                priceDraftPreview.isHealthy
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                  : 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
              }`}
            >
              毛利率 {priceDraftPreview.grossMarginRate.toFixed(1)}%
              {!priceDraftPreview.isHealthy ? `（低于 ${DEFAULT_MARGIN_REDLINE}% 红线）` : ''}
            </span>
          </div>
        )
      }
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <button
            type="button"
            disabled={priceSubmitting}
            onClick={onClose}
            className="oa-btn-ghost min-h-[36px] justify-center text-xs sm:min-h-[32px]"
          >
            取消
          </button>
          <button
            type="button"
            disabled={priceSubmitting || costMissing}
            onClick={onSubmit}
            className="oa-btn-brand min-h-[36px] justify-center text-xs disabled:opacity-50 sm:min-h-[32px]"
          >
            <Check className="h-3.5 w-3.5" />
            {priceSubmitting ? '提交中...' : '提交价格审批'}
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {priceSubmitError && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[#BE123C]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{priceSubmitError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-8">
            <div className="space-y-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[11.5px] text-slate-600">
              <div className="truncate">
                项目：<strong className="text-slate-900">{project.name}</strong>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <span>
                  负责人：<strong className="text-slate-900">{project.salesOwner}</strong>
                </span>
                <span>
                  单据类型：
                  <strong className={priceDraftPreview?.isSpecialPrice === '特价单' ? 'text-[#B45309]' : 'text-[#0F8A5F]'}>
                    {priceDraftPreview?.isSpecialPrice || '待核算'}
                  </strong>
                </span>
              </div>
            </div>
          </div>
          <div className="sm:col-span-4">
            <label className="mb-1 block font-semibold text-slate-700">预估项目费用（元）</label>
            <input
              type="number"
              min={0}
              step="100"
              value={priceExpenseDraft}
              onChange={(e) => onChangePriceExpense(e.target.value)}
              className="oa-input h-8 text-right text-xs tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-slate-800">产品报价明细（{priceDraftItems.length} 项）</span>
            <button
              type="button"
              onClick={() =>
                setPriceDraftItems((prev) => [
                  ...prev,
                  {
                    id: `prj-pa-${Date.now()}-${prev.length}`,
                    brand: project.brand || '深信服',
                    productName: '',
                    invoiceName: '信息安全设备',
                    model: '',
                    spec: '标准配置',
                    unit: '台',
                    qty: 1,
                    listPrice: 0,
                    unitPrice: 0,
                    taxRate: 13,
                    isStrategic: false,
                    isGift: false,
                  },
                ])
              }
              className="oa-btn-ghost h-7 px-2.5 text-[11px]"
            >
              <Plus className="h-3 w-3" />新增明细行
            </button>
          </div>

          <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white lg:hidden">
            {priceDraftItems.map((it, idx) => {
              const lineTotal = it.isGift ? 0 : (Number(it.qty) || 0) * (Number(it.unitPrice) || 0);
              return (
                <div key={it.id} className="space-y-2.5 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#EEF3FF] font-mono text-[10.5px] font-bold text-[#1D46B8]">
                        {idx + 1}
                      </span>
                      <span className="font-semibold tabular-nums text-slate-800">
                        ¥{lineTotal.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateRow(it.id, { isStrategic: !it.isStrategic })}
                        className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition ${
                          it.isStrategic ? 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]' : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        战略
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRow(it.id, { isGift: !it.isGift })}
                        className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition ${
                          it.isGift ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200' : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        赠送
                      </button>
                      {priceDraftItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPriceDraftItems((prev) => prev.filter((row) => row.id !== it.id))}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                          title="移除该行"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div>
                      <label className="mb-0.5 block text-[10.5px] text-slate-500">原厂品牌</label>
                      <select
                        value={it.brand}
                        onChange={(e) => updateRow(it.id, { brand: e.target.value })}
                        className="oa-input h-8 py-0 px-2 text-xs leading-normal"
                      >
                        {Array.from(new Set([it.brand, ...DEFAULT_BRANDS].filter(Boolean))).map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10.5px] text-slate-500">税率</label>
                      <select
                        value={it.taxRate ?? 13}
                        onChange={(e) => updateRow(it.id, { taxRate: Number(e.target.value) })}
                        className="oa-input h-8 py-0 px-2 text-left text-xs leading-normal tabular-nums"
                      >
                        <option value={13}>13%</option>
                        <option value={9}>9%</option>
                        <option value={6}>6%</option>
                        <option value={0}>0%</option>
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="mb-0.5 block text-[10.5px] text-slate-500">产品名称</label>
                      <input value={it.productName} onChange={(e) => updateRow(it.id, { productName: e.target.value })} placeholder="产品名称" className="oa-input h-8 px-2.5 py-0 text-xs" />
                    </div>
                    <div className="col-span-2">
                      <label className="mb-0.5 block text-[10.5px] text-slate-500">规格型号</label>
                      <input value={it.model} onChange={(e) => updateRow(it.id, { model: e.target.value })} placeholder="规格型号" className="oa-input h-8 px-2.5 py-0 text-xs" />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10.5px] text-slate-500">数量</label>
                      <input type="number" min={1} value={it.qty} onChange={(e) => updateRow(it.id, { qty: Math.max(1, Math.round(Number(e.target.value) || 1)) })} className="oa-input h-8 px-2 py-0 text-right text-xs tabular-nums" />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10.5px] text-slate-500">目录单价 (元)</label>
                      <input type="number" min={0} value={it.listPrice ?? 0} onChange={(e) => updateRow(it.id, { listPrice: Math.max(0, Number(e.target.value) || 0) })} className="oa-input h-8 px-2 py-0 text-right text-xs tabular-nums" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-0.5 block text-[10.5px] text-slate-500">含税售单价 (元)</label>
                      <input type="number" min={0} disabled={Boolean(it.isGift)} value={it.isGift ? 0 : it.unitPrice} onChange={(e) => updateRow(it.id, { unitPrice: Math.max(0, Number(e.target.value) || 0) })} className="oa-input h-8 px-2 py-0 text-right text-xs tabular-nums disabled:bg-slate-100" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-0.5 block text-[10.5px] font-medium text-[#B45309]">含税采单价 (元) *</label>
                      <input type="number" min={0} aria-label="采购成本" placeholder="请填写" step="0.01" value={it.costPrice ?? ''} onChange={(e) => updateRow(it.id, { costPrice: e.target.value === '' ? undefined : Number(e.target.value) })} className={`oa-input h-8 px-2 py-0 text-right text-xs tabular-nums ${it.costPrice == null ? 'border-amber-300 bg-amber-50/40' : ''}`} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden overflow-x-auto rounded-xl border border-[#E2E8F0] lg:block">
            <table className="oa-table w-full min-w-[700px] text-[11.5px]">
              <thead>
                <tr>
                  <th className="w-[100px] px-2.5 py-2">原厂品牌</th>
                  <th className="px-2.5 py-2">产品线 / 型号</th>
                  <th className="w-[64px] px-2 py-2 text-right">数量</th>
                  <th className="w-[92px] px-2 py-2 text-right">目录单价</th>
                  <th className="w-[92px] px-2 py-2 text-right">含税售单价</th>
                  <th className="w-[92px] px-2 py-2 text-right">含税采单价</th>
                  <th className="w-[66px] px-2 py-2 text-right">税率</th>
                  <th className="w-[90px] px-2 py-2 text-center">标记</th>
                  <th className="w-[40px] px-2 py-2 text-center" />
                </tr>
              </thead>
              <tbody>
                {priceDraftItems.map((it) => (
                  <tr key={it.id} className="border-t border-[#EDF2F7]">
                    <td className="px-2 py-2">
                      <input value={it.brand} onChange={(e) => updateRow(it.id, { brand: e.target.value })} className="oa-input h-7 px-2 py-0 text-[11px]" />
                    </td>
                    <td className="px-2 py-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        <input value={it.productName} onChange={(e) => updateRow(it.id, { productName: e.target.value })} placeholder="产品名称" className="oa-input h-7 px-2 py-0 text-[11px]" />
                        <input value={it.model} onChange={(e) => updateRow(it.id, { model: e.target.value })} placeholder="型号" className="oa-input h-7 px-2 py-0 text-[11px]" />
                      </div>
                    </td>
                    <td className="px-1.5 py-2">
                      <input type="number" min={1} value={it.qty} onChange={(e) => updateRow(it.id, { qty: Math.max(1, Math.round(Number(e.target.value) || 1)) })} className="oa-input h-7 px-1.5 py-0 text-right text-[11px] tabular-nums" />
                    </td>
                    <td className="px-1.5 py-2">
                      <input type="number" min={0} value={it.listPrice ?? 0} onChange={(e) => updateRow(it.id, { listPrice: Math.max(0, Number(e.target.value) || 0) })} className="oa-input h-7 px-1.5 py-0 text-right text-[11px] tabular-nums" />
                    </td>
                    <td className="px-1.5 py-2">
                      <input type="number" min={0} disabled={Boolean(it.isGift)} value={it.isGift ? 0 : it.unitPrice} onChange={(e) => updateRow(it.id, { unitPrice: Math.max(0, Number(e.target.value) || 0) })} className="oa-input h-7 px-1.5 py-0 text-right text-[11px] tabular-nums disabled:bg-slate-100" />
                    </td>
                    <td className="px-1.5 py-2">
                      <input type="number" min={0} aria-label="采购成本" placeholder="请填写" step="0.01" value={it.costPrice ?? ''} onChange={(e) => updateRow(it.id, { costPrice: e.target.value === '' ? undefined : Number(e.target.value) })} className="oa-input h-7 px-1.5 py-0 text-right text-[11px] tabular-nums" />
                    </td>
                    <td className="px-1.5 py-2">
                      <select value={it.taxRate ?? 13} onChange={(e) => updateRow(it.id, { taxRate: Number(e.target.value) })} className="oa-input h-7 px-1 py-0 text-right text-[11px] tabular-nums">
                        <option value={13}>13%</option>
                        <option value={9}>9%</option>
                        <option value={6}>6%</option>
                        <option value={0}>0%</option>
                      </select>
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => updateRow(it.id, { isStrategic: !it.isStrategic })} className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${it.isStrategic ? 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]' : 'bg-slate-100 text-slate-400'}`}>战略</button>
                        <button type="button" onClick={() => updateRow(it.id, { isGift: !it.isGift })} className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${it.isGift ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200' : 'bg-slate-100 text-slate-400'}`}>赠送</button>
                      </div>
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      {priceDraftItems.length > 1 && (
                        <button type="button" onClick={() => setPriceDraftItems((prev) => prev.filter((row) => row.id !== it.id))} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]" title="移除该行">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <QuoteTerms value={terms} onChange={onChangeTerms} />
        <div>
          <label className="mb-1 block font-semibold text-slate-700">申请说明</label>
          <textarea rows={2} value={priceReasonDraft} onChange={(e) => onChangePriceReason(e.target.value)} placeholder="填写特价背景或商务条款说明（选填）" className="oa-input text-xs" />
        </div>
      </div>
    </Modal>
  );
};
