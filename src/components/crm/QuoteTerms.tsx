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
    <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-6">
      <label className="block min-w-0 font-medium text-slate-700 sm:col-span-2 lg:col-span-2">
        报价标题
        <input
          className="oa-input mt-1 h-9 sm:h-8"
          placeholder="请输入报价标题"
          value={value.title}
          onChange={(e) => onChange({ ...value, title: e.target.value })}
        />
      </label>
      <div className="grid grid-cols-2 gap-3 sm:contents">
        <label className="block min-w-0 font-medium text-slate-700 lg:col-span-1">
          业务类型
          <select
            className="oa-input mt-1 h-9 py-0 leading-normal sm:h-8"
            value={value.businessType}
            onChange={(e) => onChange({ ...value, businessType: e.target.value as Terms['businessType'] })}
          >
            <option>自产</option>
            <option>过单</option>
          </select>
        </label>
        <label className="block min-w-0 font-medium text-slate-700 lg:col-span-1">
          服务类型
          <select
            className="oa-input mt-1 h-9 py-0 leading-normal sm:h-8"
            value={value.serviceType}
            onChange={(e) => onChange({ ...value, serviceType: e.target.value as Terms['serviceType'] })}
          >
            {['我司服务', '原厂服务', '总代服务', '第三方服务', '无服务'].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="block min-w-0 font-medium text-slate-700 sm:col-span-2 lg:col-span-2">
        对客收款账期
        <input
          className="oa-input mt-1 h-9 sm:h-8"
          placeholder="如：验收后 30 日内"
          value={value.salesPaymentCycle}
          onChange={(e) => onChange({ ...value, salesPaymentCycle: e.target.value })}
        />
      </label>
    </div>
  );
}
