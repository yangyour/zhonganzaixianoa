import type { CreatePriceApprovalPayload } from '@/services/api/pricing.api';
import type { ProjectRecord } from '@/types/oa';

type Terms = Required<Pick<CreatePriceApprovalPayload, 'title' | 'businessType' | 'serviceType' | 'salesPaymentCycle'>>;

export function initialQuoteTerms(project?: ProjectRecord | null): Terms {
  return {
    title: project ? `${project.name}价格审批` : '',
    businessType: project?.projectType === '过单' ? '过单' : '自产',
    serviceType: '我司服务',
    salesPaymentCycle: '',
  };
}

export function QuoteTerms({ value, onChange }: { value: Terms; onChange: (terms: Terms) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
      <label className="col-span-2 font-medium text-slate-700">
        报价标题
        <input className="oa-input mt-1" value={value.title}
          onChange={(e) => onChange({ ...value, title: e.target.value })} />
      </label>
      <label className="font-medium text-slate-700">
        业务类型
        <select className="oa-input mt-1" value={value.businessType}
          onChange={(e) => onChange({ ...value, businessType: e.target.value as Terms['businessType'] })}>
          <option>自产</option>
          <option>过单</option>
        </select>
      </label>
      <label className="font-medium text-slate-700">
        服务类型
        <select className="oa-input mt-1" value={value.serviceType}
          onChange={(e) => onChange({ ...value, serviceType: e.target.value as Terms['serviceType'] })}>
          {['我司服务', '原厂服务', '总代服务', '第三方服务', '无服务'].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <label className="col-span-2 font-medium text-slate-700">
        对客收款账期
        <input className="oa-input mt-1" value={value.salesPaymentCycle}
          onChange={(e) => onChange({ ...value, salesPaymentCycle: e.target.value })} />
      </label>
    </div>
  );
}
