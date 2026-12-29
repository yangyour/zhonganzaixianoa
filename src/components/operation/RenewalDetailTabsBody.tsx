import React, { useEffect, useState } from 'react';
import { Building2, Copy, Mail, Send } from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { EmptyState } from '@/components/ui/StripeKit';
import { useOAStore } from '@/store/OAStoreContext';
import type { RenewalDetailTabsData, RenewalItemView } from '@/services/api/operation.api';
import type { RenewalDrawerTab } from '@/components/operation/RenewalDetailLifecycleDrawer';

interface RenewalDetailTabsBodyProps {
  activeTab: RenewalDrawerTab;
  item: RenewalItemView;
  tabsData: RenewalDetailTabsData | null;
  amountMasked?: boolean;
  pushingMail: boolean;
  onCopyServiceSummary: () => void;
  onAddFollow: (text: string) => void;
  onPushMail: () => void;
}

export const RenewalDetailTabsBody: React.FC<RenewalDetailTabsBodyProps> = ({
  activeTab,
  item,
  tabsData,
  amountMasked,
  pushingMail,
  onCopyServiceSummary,
  onAddFollow,
  onPushMail,
}) => {
  const { isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const [followInput, setFollowInput] = useState('');

  useEffect(() => {
    setFollowInput('');
  }, [item.id]);

  const submitFollow = () => {
    if (!followInput.trim()) return;
    onAddFollow(followInput.trim());
    setFollowInput('');
  };

  if (activeTab !== 'info' && !tabsData) {
    return (
      <div aria-busy="true" aria-label="加载续费明细" className="space-y-2 py-2">
        <div className="h-8 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-8 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-8 animate-pulse rounded-lg bg-slate-100" />
      </div>
    );
  }

  if (activeTab === 'info') {
    const infoRows = [
      ...(channelEnabled
        ? [
            { label: '渠道伙伴', value: item.channelName, cls: 'font-semibold text-slate-900' },
            { label: '渠道等级', value: item.channelLevel, cls: 'font-medium text-[#1D46B8]' },
          ]
        : []),
      { label: channelEnabled ? '终端客户' : '客户名称', value: item.customer, cls: 'font-semibold text-slate-900' },
      { label: '原合同号', value: item.origContractNo, cls: 'font-mono font-medium text-slate-800' },
      { label: '原厂订单号', value: item.vendorOrderNo, cls: 'font-mono text-slate-700' },
      { label: '设备 SN 码', value: item.snCode || '—', cls: 'font-mono text-slate-700' },
      { label: '产品线 / 续费次数', value: `${item.productLine} · 第 ${item.renewalCount} 次续费`, cls: 'text-slate-800' },
      { label: '去年是否续费', value: item.renewedLastYear ? '是' : '否', cls: 'text-slate-800' },
      { label: '客户归属状态', value: `${item.isOrphanCustomer ? '孤儿客户' : '正常绑定'} · ${item.owner}`, cls: 'text-slate-800' },
    ];
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {infoRows.map((row) => (
          <div key={row.label}>
            <div className="text-[11px] text-slate-400">{row.label}</div>
            <div className={`mt-0.5 truncate ${row.cls}`} title={row.value}>{row.value}</div>
          </div>
        ))}
      </div>
    );
  }

  if (activeTab === 'contracts') {
    const contracts = tabsData?.originalContracts || [];
    if (contracts.length === 0) {
      return <EmptyState title="暂无关联原销售合同记录" />;
    }
    return (
      <div role="region" tabIndex={0} aria-label="原销售合同" className="overflow-x-auto">
        <table className="w-full min-w-[600px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#EDF2F7] text-[11px] text-slate-500">
              <th className="py-2 pr-3">原合同号</th>
              <th className="px-2 py-2">合作品牌</th>
              <th className="px-2 py-2">合同类别</th>
              <th className="px-2 py-2 text-right">续费次数</th>
              <th className="px-2 py-2 text-right">原合同金额</th>
              <th className="py-2 pl-2">服务起止期</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDF2F7]">
            {contracts.map((c) => (
              <tr key={c.id}>
                <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">
                  {c.origContractNo}
                  {c.mergedFrom && (
                    <span className="ml-1.5 rounded bg-[#EEF3FF] px-1.5 text-[10px] font-sans text-[#1D46B8]">合并溯源</span>
                  )}
                </td>
                <td className="px-2 py-2.5"><VendorLogo brand={c.brand} size="xs" variant="pill" /></td>
                <td className="px-2 py-2.5 text-slate-700">{c.contractType}</td>
                <td className="px-2 py-2.5 text-right tabular-nums text-slate-700">{c.renewCount} 次</td>
                <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                  {amountMasked ? '—' : `¥${(c.totalAmount / 10000).toFixed(1)}万`}
                </td>
                <td className="py-2.5 pl-2 tabular-nums text-slate-500">{c.serviceStart} ~ {c.serviceEnd}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (activeTab === 'service') {
    const records = tabsData?.serviceRecords || [];
    const totalHours = records.reduce((s, r) => s + (Number(r.workHours) || 0), 0);
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-slate-600 tabular-nums">
            维保期内 <strong className="text-[#0F8A5F]">{records.length}</strong> 次技术服务支撑 · 累计 <strong className="text-[#2356D8]">{totalHours}</strong> 工时
          </span>
          {records.length > 0 && (
            <button type="button" onClick={onCopyServiceSummary} className="oa-btn-brand min-h-8 whitespace-nowrap px-2.5 text-[11px]">
              <Copy className="h-3 w-3" />复制服务摘要
            </button>
          )}
        </div>
        {records.length === 0 ? (
          <EmptyState title="维保期内暂无关联服务支撑工单" />
        ) : (
          <div role="region" tabIndex={0} aria-label="技术服务明细" className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#EDF2F7] text-[11px] text-slate-500">
                  <th className="py-2 pr-3">单据号</th>
                  <th className="px-2 py-2">日期</th>
                  <th className="px-2 py-2">方式</th>
                  <th className="px-2 py-2">服务类型</th>
                  <th className="px-2 py-2">技术主持人</th>
                  <th className="px-2 py-2 text-right">工时</th>
                  <th className="py-2 pl-2">支撑内容</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {records.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#2356D8]">{s.docNo}</td>
                    <td className="px-2 py-2.5 tabular-nums text-slate-600">{s.serviceTime}</td>
                    <td className="px-2 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${s.handleMode === '上门' ? 'bg-amber-50 text-[#B45309]' : 'bg-[#EEF3FF] text-[#1D46B8]'}`}>
                        {s.handleMode}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 font-medium text-slate-800">{s.serviceType}</td>
                    <td className="px-2 py-2.5 text-slate-700">{s.techLeadName}</td>
                    <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-slate-700">{s.workHours}h</td>
                    <td className="py-2.5 pl-2 text-slate-600">{s.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'follow') {
    const follows = tabsData?.followLogs || [];
    return (
      <div className="space-y-3">
        <div className="flex gap-2">
          <input
            aria-label="新增跟进内容"
            value={followInput}
            onChange={(e) => setFollowInput(e.target.value)}
            onKeyDown={(e) => !e.nativeEvent.isComposing && e.key === 'Enter' && submitFollow()}
            placeholder={channelEnabled ? '录入最新渠道沟通或客户预算进展...' : '录入最新客户沟通或预算进展...'}
            className="oa-input min-w-0 flex-1 h-9 text-xs"
          />
          <button type="button" disabled={!followInput.trim()} onClick={submitFollow} className="oa-btn-brand min-h-9 whitespace-nowrap px-3 text-xs disabled:opacity-45">
            <Send className="h-3 w-3" />记录跟进
          </button>
        </div>
        {follows.length === 0 ? (
          <EmptyState title="暂无销售跟进记录" />
        ) : (
          <div className="divide-y divide-[#EDF2F7]">
            {follows.map((f) => (
              <div key={f.id} className="py-2.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                  <span><strong className="text-slate-700">{f.operator}</strong> · {f.stage}</span>
                  <span>{f.date}</span>
                </div>
                <div className="mt-1 text-slate-700">{f.content}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'price') {
    const prices = tabsData?.priceApprovals || [];
    if (prices.length === 0) {
      return <EmptyState title="暂无关联价格审批单" />;
    }
    return (
      <div className="divide-y divide-[#EDF2F7]">
        {prices.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div>
              <div className="font-mono font-semibold text-slate-900">{p.docNo}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">申请人：{p.applicant} · 审批人：{p.approver} · {p.submitDate}</div>
            </div>
            <div className="flex items-center gap-3 tabular-nums">
              <span className="text-slate-500">目录价 {amountMasked ? '—' : `¥${(p.listPrice / 10000).toFixed(1)}万`}</span>
              <span className="font-bold text-[#2356D8]">报价 {amountMasked ? '—' : `¥${(p.quoteAmount / 10000).toFixed(1)}万`} ({p.discountRate})</span>
              <StatusBadge value={p.status} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  const mailLogs = tabsData?.mailLogs || [];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-slate-500">到期清单邮件发送留痕</span>
        <button type="button" disabled={pushingMail} onClick={onPushMail} className="oa-btn-brand h-7 whitespace-nowrap px-2.5 text-[11px] disabled:opacity-50">
          <Mail className="h-3 w-3" />{pushingMail ? '推送中...' : mailLogs.length > 0 ? '再次推送到期清单' : '推送到期清单'}
        </button>
      </div>
      <div className="divide-y divide-[#EDF2F7]">
        {mailLogs.length === 0 ? (
          <EmptyState title="暂无邮件推送记录" />
        ) : (
          mailLogs.map((m) => (
            <div key={m.id} className="space-y-1 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{m.subject}</span>
                <StatusBadge value={m.sendStatus} />
              </div>
              <div className="text-[11px] text-slate-600">{m.bomSummary}</div>
              <div className="flex items-center justify-between text-[10.5px] text-slate-400 tabular-nums">
                <span><Building2 className="mr-1 inline h-3 w-3" />收件人：{m.recipientName} ({m.recipientEmail}) · 清单 {m.bomCount} 项</span>
                <span>{m.sentAt}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
