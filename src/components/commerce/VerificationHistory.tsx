import React from 'react';
import type { CashFlowRecord, VerificationRecord } from '@/services/api/commerce.api';

interface Props {
  records?: VerificationRecord[];
  flows: CashFlowRecord[];
}

export const VerificationHistory: React.FC<Props> = ({ records, flows }) => {
  if (!records?.length) return null;
  const numbers = new Map(flows.map(flow => [flow.id, flow.flowNo]));
  return (
    <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
      <div className="py-2 font-semibold text-slate-700">核销记录</div>
      {records.map(record => (
        <div key={record.id} className="flex items-center justify-between gap-3 py-2">
          <div className="min-w-0">
            <div className="break-all font-mono text-slate-800">{record.id}</div>
            <div className="mt-1 break-all text-slate-500">
              {[record.date, record.operator, record.flowId ? numbers.get(record.flowId) || record.flowId : '未关联流水', record.remark].filter(Boolean).join(' · ')}
            </div>
          </div>
          <strong className="shrink-0 tabular-nums text-slate-900">¥{record.amount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</strong>
        </div>
      ))}
    </div>
  );
};
