import React from 'react';
import { AlertTriangle, Check, Clock } from 'lucide-react';
import type { WorkflowNode } from '@/types/oa';

interface WorkflowFlowchartProps {
  nodes: WorkflowNode[];
}

export const WorkflowFlowchart: React.FC<WorkflowFlowchartProps> = ({ nodes }) => {
  return (
    <div className="space-y-6 py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-[13px] font-semibold text-slate-900">流转节点</div>
        <div className="flex items-center gap-4 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#0F8A5F]" />
            已办
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#2356D8]" />
            进行中
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
            异常
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-300" />
            未开始
          </span>
        </div>
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="flex min-w-max items-start">
          {nodes.map((node, index) => {
            const isLast = index === nodes.length - 1;
            const ringStyle = {
              done: 'border-[#0F8A5F] bg-[#0F8A5F] text-white',
              active: 'border-[#2356D8] bg-[#2356D8] text-white ring-4 ring-[#EEF3FF]',
              error: 'border-[#DC2626] bg-[#DC2626] text-white',
              pending: 'border-[#CBD5E1] bg-white text-slate-400',
            }[node.status];

            return (
              <div key={node.id} className="flex items-start">
                <div className="w-36 shrink-0">
                  <div className="flex items-center">
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${ringStyle}`}
                    >
                      {node.status === 'done' ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : node.status === 'active' ? (
                        <Clock className="h-3 w-3" />
                      ) : node.status === 'error' ? (
                        <AlertTriangle className="h-3 w-3" />
                      ) : (
                        index + 1
                      )}
                    </span>
                    {!isLast && (
                      <div
                        className={`h-px flex-1 ${
                          node.status === 'done' ? 'bg-emerald-400' : 'bg-[#DCE3EE]'
                        }`}
                      />
                    )}
                  </div>
                  <div className="mt-3 pr-3">
                    <div
                      className={`text-xs font-semibold ${
                        node.status === 'pending' ? 'text-slate-400' : 'text-slate-900'
                      }`}
                    >
                      {node.label}
                    </div>
                    {node.assignee && (
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">{node.assignee}</div>
                    )}
                    <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                      {node.completedAt || (node.status === 'active' ? '当前处理中' : '')}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
