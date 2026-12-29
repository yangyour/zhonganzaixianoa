import React from 'react';
import { ReceiptText } from 'lucide-react';
import type { CashFlowRecord, VerificationRecord } from '@/services/api/commerce.api';

interface Props {
  records?: VerificationRecord[];
  flows: CashFlowRecord[];
}

export const VerificationHistory: React.FC<Props> = ({ records, flows }) => {
  if (!records?.length) return null;
  const numbers = new Map(flows.map((flow) => [flow.id, flow.flowNo]));
  const totalAmount = records.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  return (
    <div className="border-t border-[#EDF2F7] pt-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
          <ReceiptText className="h-3.5 w-3.5 text-[#2356D8]" />
          <span>核销记录</span>
          <span className="rounded-md bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
            {records.length} 笔
          </span>
        </div>
        <span className="text-[11.5px] text-slate-500 tabular-nums">
          累计{' '}
          <strong className="font-semibold text-[#0F8A5F]">
            ¥{totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
          </strong>
        </span>
      </div>

      <ol aria-label="核销记录" className="relative space-y-2.5 pl-4 before:absolute before:bottom-3 before:left-[5px] before:top-2.5 before:w-px before:bg-[#DCE4F0]">
        {records.map((record, idx) => {
          const flowLabel = record.flowId
            ? numbers.get(record.flowId) || record.flowId
            : '未关联流水';
          return (
            <li
              key={record.id}
              className="relative rounded-lg bg-[#F8FAFC] px-3 py-2.5 sm:rounded-none sm:border-b sm:border-[#EDF2F7] sm:bg-transparent sm:px-0 sm:py-2 sm:last:border-b-0"
            >
              <span
                aria-hidden="true"
                className={`absolute -left-[15px] top-3.5 h-2.5 w-2.5 rounded-full ring-2 ring-white sm:top-3 ${
                  idx === 0 ? 'bg-[#0F8A5F]' : 'bg-[#94A3B8]'
                }`}
              />

              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <div className="min-w-0 basis-full sm:flex-1">
                  <div className="break-all font-mono text-[11.5px] font-semibold leading-snug text-slate-800">
                    {record.id}
                  </div>
                </div>
                <strong className="shrink-0 whitespace-nowrap text-[13px] font-bold tabular-nums text-[#0F8A5F]">
                  ¥{record.amount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                </strong>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                {record.date && (
                  <span className="whitespace-nowrap tabular-nums">{record.date}</span>
                )}
                {record.operator && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="break-words text-slate-600">{record.operator}</span>
                  </>
                )}
                <span className="inline-flex max-w-full items-center break-all rounded bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-slate-600 ring-1 ring-[#E2E8F0] sm:bg-[#F3F6FA] sm:ring-0">
                  {flowLabel}
                </span>
              </div>

              {record.remark && (
                <div className="mt-1.5 break-words text-[11.5px] leading-relaxed text-slate-600">
                  {record.remark}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
};
