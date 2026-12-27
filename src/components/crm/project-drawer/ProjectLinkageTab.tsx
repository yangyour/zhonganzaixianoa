import React from 'react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SegmentedTabs, TableSkeletonRows } from '@/components/ui/StripeKit';
import { AmountCell, CodeChip } from '@/components/ui/TableKit';
import { API_MODE } from '@/services/http';
import type { FeatureKey } from '@/config/editions';
import type { GenericRow, HubRow, ProjectRecord } from '@/types/oa';

export type LinkageSubTab = 'contract' | 'test' | 'delivery' | 'expense' | 'service';

export interface ProjectLinkageTabProps {
  project: ProjectRecord;
  isClosed: boolean;
  linkageSubTab: LinkageSubTab;
  onChangeSubTab: (tab: LinkageSubTab) => void;
  contractState: 'idle' | 'loading' | 'ready' | 'error';
  relatedContracts: HubRow[];
  relatedTests: HubRow[];
  relatedDeliveries: HubRow[];
  relatedExpenses: GenericRow[];
  relatedServices: HubRow[];
  isFeatureEnabled: (key: FeatureKey) => boolean;
  onRefreshContracts: () => void;
  onOpenStartContract: () => void;
}

export const ProjectLinkageTab: React.FC<ProjectLinkageTabProps> = ({
  project,
  isClosed,
  linkageSubTab,
  onChangeSubTab,
  contractState,
  relatedContracts,
  relatedTests,
  relatedDeliveries,
  relatedExpenses,
  relatedServices,
  isFeatureEnabled,
  onRefreshContracts,
  onOpenStartContract,
}) => (
  <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
    {API_MODE === 'remote' ? (
      <div className="flex flex-wrap items-center gap-2">
        <Link className="oa-btn-ghost h-8 text-xs" to="/application/commerce/contractsOverview">
          合同台账
        </Link>
        {isFeatureEnabled('consign.pmpDelivery') && (
          <>
            <Link className="oa-btn-ghost h-8 text-xs" to="/application/consign/projectTestOverview">
              项目测试
            </Link>
            <Link className="oa-btn-ghost h-8 text-xs" to="/application/consign/projectDeliveryOverview">
              项目交付
            </Link>
          </>
        )}
        {isFeatureEnabled('synergy.expense') && (
          <Link className="oa-btn-ghost h-8 text-xs" to="/application/synergy/application-list/lx_expense_account">
            费用报销
          </Link>
        )}
        {isFeatureEnabled('consign.ticket400') && (
          <Link className="oa-btn-ghost h-8 text-xs" to="/application/consign/serviceManagementOverview">
            服务工单
          </Link>
        )}
        <button type="button" className="oa-btn-ghost ml-auto h-8 text-xs" onClick={onRefreshContracts}>
          刷新
        </button>
        {project.stage === '项目中标' && !isClosed && contractState === 'ready' && !relatedContracts.length && (
          <button type="button" className="oa-btn-brand h-8 text-xs" onClick={onOpenStartContract}>
            发起合同审批
          </button>
        )}
      </div>
    ) : (
      <div className="no-scrollbar -mx-1 overflow-x-auto px-1">
        <SegmentedTabs
          layoutId="prj-linkage-subtab"
          value={linkageSubTab}
          onChange={(v) => onChangeSubTab(v as LinkageSubTab)}
          className="!flex-nowrap w-max"
          options={[
            { value: 'contract', label: '销售合同', count: relatedContracts.length },
            { value: 'test', label: '项目测试', count: relatedTests.length },
            { value: 'delivery', label: '项目交付', count: relatedDeliveries.length },
            { value: 'expense', label: '费用报销', count: relatedExpenses.length },
            { value: 'service', label: '服务工单', count: relatedServices.length },
          ]}
        />
      </div>
    )}

    {linkageSubTab === 'contract' && (
      <div className="overflow-x-auto rounded-lg border border-[#EDF2F7]">
        <table className="oa-table min-w-[460px] text-xs">
          <thead>
            <tr>
              <th className="px-3 py-2">合同号</th>
              <th className="px-3 py-2">标题</th>
              <th className="px-3 py-2 text-right">金额</th>
              <th className="px-3 py-2 text-right">状态</th>
            </tr>
          </thead>
          <tbody>
            {API_MODE === 'remote' && contractState === 'loading' ? (
              <TableSkeletonRows cols={4} rows={3} />
            ) : API_MODE === 'remote' && contractState !== 'ready' ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-500">
                  合同读取失败，请点击右上角刷新重试
                </td>
              </tr>
            ) : relatedContracts.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-400">
                  暂无关联销售合同
                </td>
              </tr>
            ) : (
              relatedContracts.map((c) => (
                <tr key={c.id} className="oa-row">
                  <td className="px-3 py-2">
                    <CodeChip value={c.code} copyable={false} />
                  </td>
                  <td className="px-3 py-2 font-medium">{c.title}</td>
                  <td className="px-3 py-2 text-right">
                    <AmountCell value={c.amount || 0} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <StatusBadge value={c.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    )}

    {linkageSubTab === 'test' && (
      <div className="overflow-x-auto rounded-lg border border-[#EDF2F7]">
        <table className="oa-table min-w-[460px] text-xs">
          <thead>
            <tr>
              <th className="px-3 py-2">测试单号</th>
              <th className="px-3 py-2">POC / 测试名称</th>
              <th className="px-3 py-2 text-right">进度</th>
              <th className="px-3 py-2 text-right">状态</th>
            </tr>
          </thead>
          <tbody>
            {relatedTests.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-400">
                  暂无关联项目测试记录
                </td>
              </tr>
            ) : (
              relatedTests.map((t) => (
                <tr key={t.id} className="oa-row">
                  <td className="px-3 py-2">
                    <CodeChip value={t.code} copyable={false} />
                  </td>
                  <td className="px-3 py-2 font-medium">{t.title}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{t.progress || 0}%</td>
                  <td className="px-3 py-2 text-right">
                    <StatusBadge value={t.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    )}

    {linkageSubTab === 'delivery' && (
      <div className="overflow-x-auto rounded-lg border border-[#EDF2F7]">
        <table className="oa-table min-w-[460px] text-xs">
          <thead>
            <tr>
              <th className="px-3 py-2">交付单号</th>
              <th className="px-3 py-2">名称</th>
              <th className="px-3 py-2 text-right">完成度</th>
              <th className="px-3 py-2 text-right">状态</th>
            </tr>
          </thead>
          <tbody>
            {relatedDeliveries.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-400">
                  暂无关联 PMP 交付任务
                </td>
              </tr>
            ) : (
              relatedDeliveries.map((d) => (
                <tr key={d.id} className="oa-row">
                  <td className="px-3 py-2">
                    <CodeChip value={d.code} copyable={false} />
                  </td>
                  <td className="px-3 py-2 font-medium">{d.title}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{d.progress || 0}%</td>
                  <td className="px-3 py-2 text-right">
                    <StatusBadge value={d.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    )}

    {linkageSubTab === 'expense' && (
      <div className="overflow-x-auto rounded-lg border border-[#EDF2F7]">
        <table className="oa-table min-w-[460px] text-xs">
          <thead>
            <tr>
              <th className="px-3 py-2">报销单号</th>
              <th className="px-3 py-2">费用事由</th>
              <th className="px-3 py-2 text-right">金额</th>
              <th className="px-3 py-2 text-right">状态</th>
            </tr>
          </thead>
          <tbody>
            {relatedExpenses.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-400">
                  暂无关联项目费用报销
                </td>
              </tr>
            ) : (
              relatedExpenses.map((ex) => (
                <tr key={ex.id} className="oa-row">
                  <td className="px-3 py-2 font-mono text-[11px] text-[#1D46B8]">{String(ex.code || ex.id)}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">
                    {String(ex.title || ex.type || '项目差旅与招待')}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <AmountCell value={Number(ex.amount || 0)} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <StatusBadge value={String(ex.status || '审批完成')} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    )}

    {linkageSubTab === 'service' && (
      <div className="overflow-x-auto rounded-lg border border-[#EDF2F7]">
        <table className="oa-table min-w-[460px] text-xs">
          <thead>
            <tr>
              <th className="px-3 py-2">工单号</th>
              <th className="px-3 py-2">问题标题</th>
              <th className="px-3 py-2">来源</th>
              <th className="px-3 py-2 text-right">状态</th>
            </tr>
          </thead>
          <tbody>
            {relatedServices.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-400">
                  暂无关联服务工单
                </td>
              </tr>
            ) : (
              relatedServices.map((sv) => (
                <tr key={sv.id} className="oa-row">
                  <td className="px-3 py-2">
                    <CodeChip value={sv.code} copyable={false} />
                  </td>
                  <td className="px-3 py-2 font-medium">{sv.title}</td>
                  <td className="px-3 py-2 text-slate-500">{sv.ticketSource || '400热线'}</td>
                  <td className="px-3 py-2 text-right">
                    <StatusBadge value={sv.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    )}
  </div>
);
