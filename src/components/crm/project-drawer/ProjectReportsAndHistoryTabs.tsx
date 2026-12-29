import React from 'react';
import { CalendarCheck2, History } from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { AvatarChip } from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { formatStageLabel, type SalesMethodologyConfig } from '@/config/salesMethodology';
import type { ProjectRecord } from '@/types/oa';

export interface ProjectReportSummaryItem {
  id: string;
  date: string;
  owner: string;
  workType: string;
  plan: string;
  result: string;
}

export interface ProjectReportsTabProps {
  relatedReports: ProjectReportSummaryItem[];
  nextPlan: string;
  isClosed: boolean;
  onSyncPlanToDaily: (planText: string) => void;
}

export const ProjectReportsTab: React.FC<ProjectReportsTabProps> = ({
  relatedReports,
  nextPlan,
  isClosed,
  onSyncPlanToDaily,
}) => (
  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
    <div className="mb-3 flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span className="h-3.5 w-1 rounded-full bg-[#2356D8]" />
        <span className="text-[13px] font-bold text-slate-900">
          关联日报记录（{relatedReports.length} 条）
        </span>
      </div>
      <button
        type="button"
        disabled={isClosed}
        onClick={() => onSyncPlanToDaily(nextPlan)}
        className="oa-btn-brand h-7 px-2.5 text-[11px]"
      >
        <CalendarCheck2 className="h-3 w-3" />
        同步当前计划到今日日报
      </button>
    </div>
    <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
      {relatedReports.length === 0 ? (
        <div className="py-10 text-center text-slate-400">暂无关联日报记录</div>
      ) : (
        relatedReports.map((r) => (
          <div key={r.id} className="py-3">
            <div className="flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-2">
                <AvatarChip name={r.owner} showName size="sm" />
                <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                  {r.workType}
                </span>
              </div>
              <span className="tabular-nums text-slate-400">{r.date}</span>
            </div>
            <div className="mt-1.5 font-medium text-slate-800">{r.plan}</div>
            <div className="mt-1 text-slate-600">{r.result}</div>
          </div>
        ))
      )}
    </div>
  </div>
);

export interface ProjectHistoryTabProps {
  customerName: string;
  historicalProjects: ProjectRecord[];
  methodologyConfig: SalesMethodologyConfig;
  onSelectProject: (projectId: string) => void;
}

export const ProjectHistoryTab: React.FC<ProjectHistoryTabProps> = ({
  customerName,
  historicalProjects,
  methodologyConfig,
  onSelectProject,
}) => (
  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
    <div className="mb-3 flex items-center gap-2">
      <History className="h-4 w-4 text-[#2356D8]" />
      <span className="text-[13px] font-bold text-slate-900">
        {customerName} · 历史及关联项目（{historicalProjects.length} 个）
      </span>
    </div>
    {historicalProjects.length === 0 ? (
      <div className="py-10 text-center text-slate-400">该客户暂无其他历史项目</div>
    ) : (
      <>
        <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-lg border border-[#EDF2F7] md:hidden">
          {historicalProjects.map((hp) => (
            <button
              key={hp.id}
              type="button"
              onClick={() => onSelectProject(hp.id)}
              className="flex w-full flex-col gap-1.5 px-3 py-3 text-left transition active:bg-[#F5F8FF]"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words font-semibold text-slate-900">{hp.name}</span>
                <StatusBadge value={hp.projectStatus} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                <div className="flex items-center gap-1.5">
                  <CodeChip value={hp.code} copyable={false} />
                  <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                    {formatStageLabel(methodologyConfig, hp.stage)}
                  </span>
                </div>
                <span className="font-bold text-slate-900">
                  ¥{(hp.expectedAmount / 10000).toFixed(1)}万 · {hp.salesOwner}
                </span>
              </div>
            </button>
          ))}
        </div>
        <div className="hidden overflow-x-auto rounded-lg border border-[#EDF2F7] md:block">
          <table className="oa-table w-full text-xs">
            <thead>
              <tr>
                <th className="px-3 py-2">项目编号</th>
                <th className="px-3 py-2">项目名称</th>
                <th className="px-3 py-2">阶段</th>
                <th className="px-3 py-2 text-right">金额(万)</th>
                <th className="px-3 py-2">负责人</th>
                <th className="px-3 py-2 text-right">状态</th>
              </tr>
            </thead>
            <tbody>
              {historicalProjects.map((hp) => (
                <tr key={hp.id} onClick={() => onSelectProject(hp.id)} className="oa-row cursor-pointer">
                  <td className="px-3 py-2.5">
                    <CodeChip value={hp.code} copyable={false} />
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-slate-900 hover:text-[#2356D8]"><button type="button" className="break-words rounded text-left hover:underline">{hp.name}</button></td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                      {formatStageLabel(methodologyConfig, hp.stage)}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                    {(hp.expectedAmount / 10000).toFixed(1)}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{hp.salesOwner}</td>
                  <td className="px-3 py-2.5 text-right">
                    <StatusBadge value={hp.projectStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    )}
  </div>
);
