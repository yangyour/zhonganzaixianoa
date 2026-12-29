import React from 'react';
import { Select } from 'antd';
import { FormField, SegmentedSwitch } from '@/components/ui/OverlayFormKit';
import type { CreatePriceApprovalPayload } from '@/services/api/pricing.api';
import type { ProjectRecord } from '@/types/oa';

export type QuoteTermsValue = Required<
  Pick<CreatePriceApprovalPayload, 'title' | 'businessType' | 'serviceType' | 'salesPaymentCycle'>
>;

const BUSINESS_TYPE_OPTIONS: ReadonlyArray<{ value: QuoteTermsValue['businessType']; label: string }> = [
  { value: '自产', label: '自产' },
  { value: '过单', label: '过单' },
];

const SERVICE_TYPE_OPTIONS: Array<{
  value: QuoteTermsValue['serviceType'];
  label: string;
  hint: string;
}> = [
  { value: '我司服务', label: '我司服务', hint: '自有交付团队实施维保' },
  { value: '原厂服务', label: '原厂服务', hint: '由上游原厂提供实施与质保' },
  { value: '总代服务', label: '总代服务', hint: '由总代理商协同履约' },
  { value: '第三方服务', label: '第三方服务', hint: '委外合作伙伴交付' },
  { value: '无服务', label: '无服务', hint: '纯硬件/软件供货' },
];

const PAYMENT_CYCLE_PRESETS = ['验收后 30 日内', '月结 60 天', '预付 30% / 到货 60% / 验收 10%'] as const;

export function initialQuoteTerms(project?: ProjectRecord | null): QuoteTermsValue {
  return {
    title: project ? `${project.name}价格审批` : '',
    businessType: project?.projectType === '过单' ? '过单' : '自产',
    serviceType: '我司服务',
    salesPaymentCycle: '',
  };
}

export function QuoteTerms({
  value,
  onChange,
  disabled = false,
  extraSlot,
}: {
  value: QuoteTermsValue;
  onChange: (terms: QuoteTermsValue) => void;
  disabled?: boolean;
  extraSlot?: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-x-3.5 gap-y-3 text-xs sm:grid-cols-12">
      <FormField label="报价标题" className="sm:col-span-12 md:col-span-6">
        <input
          aria-label="报价标题"
          disabled={disabled}
          className="oa-input h-[34px] py-0 text-[12.5px] font-medium"
          placeholder="请输入报价标题"
          value={value.title}
          onChange={(e) => onChange({ ...value, title: e.target.value })}
        />
      </FormField>

      <FormField label="业务类型" className="sm:col-span-6 md:col-span-3">
        <SegmentedSwitch
          ariaLabel="业务类型"
          disabled={disabled}
          value={value.businessType}
          onChange={(next) => onChange({ ...value, businessType: next })}
          options={BUSINESS_TYPE_OPTIONS}
        />
      </FormField>

      <FormField label="服务类型" className="sm:col-span-6 md:col-span-3">
        <Select
          aria-label="服务类型"
          disabled={disabled}
          className="w-full"
          listHeight={340}
          value={value.serviceType}
          onChange={(next) => onChange({ ...value, serviceType: next })}
          options={SERVICE_TYPE_OPTIONS}
          styles={{ popup: { root: { minWidth: 224 } } }}
          optionRender={(oriOption) => {
            const item = oriOption.data as (typeof SERVICE_TYPE_OPTIONS)[number];
            return (
              <div className="py-0.5">
                <div className="text-xs font-semibold text-slate-800">{item.label}</div>
                <div className="text-[10.5px] text-slate-400">{item.hint}</div>
              </div>
            );
          }}
        />
      </FormField>

      <FormField
        label="对客收款账期"
        className={extraSlot ? 'sm:col-span-7' : 'sm:col-span-12'}
        rightSlot={
          <div className="flex flex-wrap justify-end gap-1">
            {PAYMENT_CYCLE_PRESETS.map((preset) => {
              const active = value.salesPaymentCycle === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => onChange({ ...value, salesPaymentCycle: preset })}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                      : 'text-slate-400 hover:bg-[#F1F5F9] hover:text-slate-700'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        }
      >
        <input
          aria-label="对客收款账期"
          disabled={disabled}
          className="oa-input h-[34px] py-0 text-xs"
          placeholder="如：验收后 30 日内"
          value={value.salesPaymentCycle}
          onChange={(e) => onChange({ ...value, salesPaymentCycle: e.target.value })}
        />
      </FormField>

      {extraSlot && <div className="sm:col-span-5">{extraSlot}</div>}
    </div>
  );
}
