import React, { useEffect, useMemo, useState } from 'react';
import { InputNumber } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowRightCircle,
  CheckCircle2,
  Mail,
  MessageSquare,
  Plus,
  Wrench,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { EmptyState, FilterPillGroup } from '@/components/ui/StripeKit';
import {
  assetChannelApi,
  type ChannelBriefingRecord,
  type ChannelCustomerContractRecord,
  type ChannelTabItemRecord,
} from '@/services/api/assetChannel.api';

interface BriefingsTabProps {
  partnerId: string;
  partnerName: string;
  defaultTarget: number;
  defaultCompleted: number;
  reporterName: string;
  briefings: ChannelBriefingRecord[];
  canManage?: boolean;
  onCreated: () => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

export const ChannelBriefingsTab: React.FC<BriefingsTabProps> = ({
  partnerId,
  defaultTarget,
  defaultCompleted,
  reporterName,
  briefings,
  canManage = true,
  onCreated,
  onToast,
}) => {
  const [adding, setAdding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [senderName, setSenderName] = useState('渠道高层负责人');
  const [oppPipe, setOppPipe] = useState(0);
  const [renPipe, setRenPipe] = useState(0);
  const [lostCnt, setLostCnt] = useState(0);

  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replying, setReplying] = useState(false);

  useEffect(() => {
    setAdding(false);
    setSenderName('渠道高层负责人');
    setOppPipe(0);
    setRenPipe(0);
    setLostCnt(0);
    setReplyTargetId(null);
    setReplyDraft('');
  }, [partnerId]);

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await assetChannelApi.createChannelBriefing(partnerId, {
        reporterName,
        senderName: senderName.trim() || '渠道负责人',
        targetAmount: defaultTarget,
        completedAmount: defaultCompleted,
        oppPipelineAmount: oppPipe,
        renewalPipelineAmount: renPipe,
        lostCustomerCount: lostCnt,
      });
      setAdding(false);
      onToast('已新增项目汇报记录', 'success');
      onCreated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '提交汇报失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplySubmit = async (briefingId: string) => {
    if (!replyDraft.trim() || replying) return;
    setReplying(true);
    try {
      await assetChannelApi.replyChannelBriefing(partnerId, briefingId, replyDraft.trim(), reporterName);
      setReplyTargetId(null);
      setReplyDraft('');
      onToast('已完成汇报批复', 'success');
      onCreated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '批复提交失败', 'error');
    } finally {
      setReplying(false);
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-800">渠道项目汇报记录</span>
          <span className="rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-slate-500">
            {briefings.length}
          </span>
        </div>
        {canManage && (
          <button type="button" aria-expanded={adding} disabled={submitting} onClick={() => setAdding((v) => !v)} className="oa-btn-brand h-8 px-3 text-xs">
            <Plus className="h-3.5 w-3.5" />
            {adding ? '收起表单' : '新建汇报'}
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {adding && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden"
          >
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#C7D8FE] bg-white p-3.5 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">发送对象</label>
                <input aria-label="汇报人" value={senderName} onChange={(e) => setSenderName(e.target.value)} className="oa-input h-8" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">商机储备 · 万</label>
                <InputNumber aria-label="商机储备" min={0} precision={0} value={oppPipe} onChange={(v) => setOppPipe(Math.max(0, Number(v) || 0))} className="w-full tabular-nums" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">续费储备 · 万</label>
                <InputNumber aria-label="续费储备" min={0} precision={0} value={renPipe} onChange={(v) => setRenPipe(Math.max(0, Number(v) || 0))} className="w-full tabular-nums" />
              </div>
              <div className="flex items-end gap-1.5">
                <div className="flex-1">
                  <label className="mb-1 block text-[11px] text-slate-500">流失客户数</label>
                  <InputNumber aria-label="流失客户数" min={0} precision={0} value={lostCnt} onChange={(v) => setLostCnt(Math.max(0, Math.round(Number(v) || 0)))} className="w-full tabular-nums" />
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setAdding(false)}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className="oa-btn-primary h-8 px-3 text-xs disabled:opacity-50"
                >
                  {submitting ? '提交中...' : '提交'}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {briefings.length === 0 ? (
          <EmptyState title="暂无项目汇报记录" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] text-slate-500">
                  <th className="px-3.5 py-2.5">汇报单号</th>
                  <th className="px-3 py-2.5">汇报人 / 发送对象</th>
                  <th className="px-3 py-2.5">汇报时间</th>
                  <th className="px-3 py-2.5 text-right">已完成 / 目标</th>
                  <th className="px-3 py-2.5 text-right">商机 / 续费储备</th>
                  <th className="px-2.5 py-2.5 text-center">流失客户</th>
                  <th className="px-2.5 py-2.5">批复</th>
                  <th className="px-3 py-2.5">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {briefings.map((b) => (
                  <React.Fragment key={b.id}>
                    <tr className="hover:bg-[#FAFBFD]">
                      <td className="px-3.5 py-2.5 font-mono font-medium text-slate-800">{b.briefingNo}</td>
                      <td className="px-3 py-2.5 text-slate-700">
                        <span className="inline-flex items-center gap-1">
                          <span>{b.reporterName}</span>
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          <span>{b.senderName}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-500">{b.reportTime}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                        ¥{b.completedAmount}/{b.targetAmount}万
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                        ¥{b.oppPipelineAmount} / ¥{b.renewalPipelineAmount}万
                      </td>
                      <td className="px-2.5 py-2.5 text-center tabular-nums">
                        <span className={b.lostCustomerCount > 0 ? 'font-semibold text-[#DC2626]' : 'text-slate-500'}>
                          {b.lostCustomerCount} 家
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5">
                        {b.managerReply ? (
                          <div className="max-w-[180px] truncate text-slate-600" title={b.managerReply}>
                            {b.managerReply}
                          </div>
                        ) : canManage ? (
                          <button
                            type="button"
                            aria-expanded={replyTargetId === b.id} disabled={replying}
                            onClick={() => {
                              setReplyTargetId(replyTargetId === b.id ? null : b.id);
                              setReplyDraft('');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2356D8] hover:underline"
                          >
                            <MessageSquare className="h-3 w-3" />
                            批复
                          </button>
                        ) : (
                          <span className="text-slate-400">待批复</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge value={b.sendStatus === '已批复' ? '已批复' : '已发送'} />
                      </td>
                    </tr>
                    {replyTargetId === b.id && (
                      <tr className="bg-[#F7F9FC]">
                        <td colSpan={8} className="px-4 py-2.5">
                          <div className="flex max-w-[calc(100vw-104px)] flex-wrap items-center sm:max-w-none gap-2">
                            <input
                              aria-label="管理层批复意见" disabled={replying}
                              value={replyDraft}
                              onChange={(e) => setReplyDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.nativeEvent.isComposing) return;
                                if (e.key === 'Enter') void handleReplySubmit(b.id);
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setReplyTargetId(null);
                                }
                              }}
                              placeholder="输入管理层批复意见..."
                              className="oa-input h-9 min-w-0 basis-full sm:flex-1 text-xs"
                              autoFocus
                            />
                            <button
                              type="button"
                              disabled={!replyDraft.trim() || replying}
                              onClick={() => void handleReplySubmit(b.id)}
                              className="oa-btn-brand h-8 px-3 text-xs disabled:opacity-45"
                            >
                              {replying ? '提交中...' : '确认批复'}
                            </button>
                            <button
                              type="button"
                              disabled={replying}
                              onClick={() => setReplyTargetId(null)}
                              className="oa-btn-ghost h-8 px-2.5 text-xs"
                            >
                              取消
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

interface SalesContractsTabProps {
  partnerId: string;
  contracts: ChannelCustomerContractRecord[];
  operatorName: string;
  canManage?: boolean;
  onConverted: () => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

export const ChannelSalesContractsTab: React.FC<SalesContractsTabProps> = ({
  partnerId,
  contracts,
  operatorName,
  canManage = true,
  onConverted,
  onToast,
}) => {
  const [typeFilter, setTypeFilter] = useState<'全部' | '销售合同' | '服务合同' | '众安服务'>('全部');
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (typeFilter === '全部') return contracts;
    return contracts.filter((c) => c.contractType.includes(typeFilter) || c.serviceType.includes(typeFilter));
  }, [contracts, typeFilter]);

  const totalAmount = filtered.reduce((s, c) => s + c.amount, 0);

  const handleConvert = async (ct: ChannelCustomerContractRecord) => {
    if (convertingId) return;
    setConvertingId(ct.id);
    try {
      await assetChannelApi.convertChannelContractToRenewal(partnerId, ct, operatorName);
      onToast(`合同 ${ct.contractNo} 已转入营销商机`, 'success');
      onConverted();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '转换失败', 'error');
    } finally {
      setConvertingId(null);
    }
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2">
        <FilterPillGroup
          layoutId="ch360-contracts-type"
          value={typeFilter}
          onChange={(v) => setTypeFilter(v as typeof typeFilter)}
          options={[
            { value: '全部', label: '全部合同', count: contracts.length },
            { value: '销售合同', label: '销售合同' },
            { value: '服务合同', label: '服务合同' },
            { value: '众安服务', label: '众安服务' },
          ]}
        />
        <span className="font-semibold tabular-nums text-slate-700">
          合计 <span className="text-[#2356D8]">¥{totalAmount.toLocaleString('zh-CN')} 万</span>
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {filtered.length === 0 ? (
          <EmptyState title="暂无符合条件的销售合同" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] text-slate-500">
                  <th className="px-3.5 py-2.5">合同编号</th>
                  <th className="px-3 py-2.5">终端客户</th>
                  <th className="px-2.5 py-2.5">原厂</th>
                  <th className="px-2.5 py-2.5">合同 / 项目类型</th>
                  <th className="px-2.5 py-2.5 text-right">合同金额</th>
                  <th className="px-2.5 py-2.5">服务起止</th>
                  <th className="px-2.5 py-2.5 text-center">续保</th>
                  <th className="px-2.5 py-2.5">状态</th>
                  <th className="px-3 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {filtered.map((ct) => (
                  <tr key={ct.id} className="hover:bg-[#FAFBFD]">
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-800">{ct.contractNo}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{ct.customerName}</td>
                    <td className="px-2.5 py-2.5"><VendorLogo brand={ct.brand} size="xs" variant="pill" /></td>
                    <td className="px-2.5 py-2.5 text-slate-600">{ct.contractType} · {ct.projectType}</td>
                    <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                      ¥{ct.amount.toLocaleString('zh-CN')}万
                    </td>
                    <td className="px-2.5 py-2.5 tabular-nums text-slate-600">
                      {ct.signDate} ~ {ct.serviceEnd}
                    </td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums text-slate-600">
                      {ct.isRenewed ? '1 次' : '0 次'}
                    </td>
                    <td className="px-2.5 py-2.5"><StatusBadge value={ct.isRenewed ? '已完成' : '待跟进'} /></td>
                    <td className="px-3 py-2.5 text-right">
                      {ct.convertedRenewal ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F8A5F]">
                          <CheckCircle2 className="h-3 w-3" />
                          已转商机
                        </span>
                      ) : canManage ? (
                        <button
                          type="button"
                          disabled={Boolean(convertingId)}
                          onClick={() => void handleConvert(ct)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#C7D8FE] bg-[#EEF3FF] px-2 py-1 text-[11px] font-semibold text-[#2356D8] hover:bg-[#DCE7FE] disabled:opacity-50"
                        >
                          <ArrowRightCircle className="h-3 w-3" />
                          {convertingId === ct.id ? '流转中...' : '转营销商机'}
                        </button>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5 text-[12px] tabular-nums">
          <span className="text-slate-500">共 {filtered.length} 份销售合同</span>
          <span className="font-bold text-slate-900">
            合同合计金额：<span className="text-[#2356D8]">¥{totalAmount.toLocaleString('zh-CN')} 万</span>
          </span>
        </div>
      </div>
    </div>
  );
};

export const ChannelDomainTabView: React.FC<{
  partnerId: string;
  tab: 'opportunities' | 'renewals' | 'loans' | 'deliveries' | 'supports';
  items: ChannelTabItemRecord[];
  loading?: boolean;
  canManage?: boolean;
  operatorName: string;
  onDispatchSupport: () => void;
  onReload: () => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}> = ({ partnerId, tab, items, loading = false, canManage = true, operatorName, onDispatchSupport, onReload, onToast }) => {
  const [oppFilter, setOppFilter] = useState('全部');
  const [renWindow, setRenWindow] = useState('全部');
  const [pushingId, setPushingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setOppFilter('全部');
    setRenWindow('全部');
    setSentIds({});
  }, [partnerId]);

  const filtered = useMemo(() => {
    if (tab === 'opportunities' && oppFilter !== '全部') {
      if (oppFilter === '线索') return items.filter((i) => i.subType?.includes('线索') || i.stage === '需求挖掘');
      if (oppFilter === '商机') return items.filter((i) => i.stage === '方案评估' || i.stage === '商务谈判');
      if (oppFilter === '项目') return items.filter((i) => i.stage === '项目立项');
      if (oppFilter === '成功') return items.filter((i) => i.stage === '机会成交' || i.stage === '合同签约');
      if (oppFilter === '失败') return items.filter((i) => i.stage === '机会丢单' || i.stage === '丢单');
    }
    if (tab === 'renewals' && renWindow !== '全部') {
      return items.filter((i) => i.expiryBucket === renWindow);
    }
    return items;
  }, [tab, items, oppFilter, renWindow]);

  const totalAmount = filtered.reduce((s, i) => s + (i.amount || 0), 0);
  const totalPlannedDays = filtered.reduce((s, i) => s + (i.plannedManDays || 0), 0);
  const totalActualDays = filtered.reduce((s, i) => s + (i.actualManDays || 0), 0);

  const handlePushMail = async (it: ChannelTabItemRecord) => {
    if (pushingId) return;
    setPushingId(it.id);
    try {
      await assetChannelApi.pushChannelRenewalMail(partnerId, it.id, operatorName);
      setSentIds((prev) => ({ ...prev, [it.id]: true }));
      onToast(`已向渠道推送「${it.title}」到期清单邮件`, 'success');
      onReload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '邮件推送失败', 'error');
    } finally {
      setPushingId(null);
    }
  };

  return (
    <div className="space-y-2.5 text-xs">
      {tab === 'opportunities' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2">
          <FilterPillGroup
            layoutId="ch360-opp-stage"
            value={oppFilter}
            onChange={setOppFilter}
            options={['全部', '线索', '商机', '项目', '成功', '失败'].map((v) => ({ value: v, label: v }))}
          />
          <span className="font-semibold tabular-nums text-slate-700">
            合计 <span className="text-[#2356D8]">¥{totalAmount.toLocaleString('zh-CN')}万</span>
          </span>
        </div>
      )}

      {tab === 'renewals' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2">
          <FilterPillGroup
            layoutId="ch360-ren-win"
            value={renWindow}
            onChange={setRenWindow}
            options={[
              { value: '全部', label: '全部' },
              { value: '30d', label: '30天内' },
              { value: '60d', label: '60天内' },
              { value: '90d', label: '90天内' },
            ]}
          />
          <span className="font-semibold tabular-nums text-slate-700">
            续费合计 <span className="text-[#0F8A5F]">¥{totalAmount.toLocaleString('zh-CN')}万</span>
          </span>
        </div>
      )}

      {tab === 'supports' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2">
          <div className="flex items-center gap-2">
            <StatusBadge value="MSP平台联动" />
            <span className="tabular-nums text-slate-600">
              累计投入 <strong className="text-[#2356D8]">{totalActualDays.toFixed(1)}</strong> / 计划 {totalPlannedDays.toFixed(1)} 人天
            </span>
          </div>
          {canManage && (
            <button type="button" onClick={onDispatchSupport} className="oa-btn-brand h-7 whitespace-nowrap px-2.5 text-xs">
              <Wrench className="h-3.5 w-3.5" />
              派发支持工单
            </button>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {loading && filtered.length === 0 ? (
          <div className="space-y-2 p-4">
            <div className="h-8 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-8 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-8 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="暂无匹配的业务记录"
            action={((tab === 'opportunities' && oppFilter !== '全部') || (tab === 'renewals' && renWindow !== '全部')) && (
              <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => {
                setOppFilter('全部');
                setRenWindow('全部');
              }}>清空筛选</button>
            )}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] text-slate-500">
                  <th className="px-3.5 py-2.5">编号</th>
                  <th className="px-3 py-2.5">名称 / 主题</th>
                  <th className="px-3 py-2.5">终端客户</th>
                  <th className="px-2.5 py-2.5">原厂</th>
                  {tab === 'opportunities' && (
                    <>
                      <th className="px-2.5 py-2.5">商机类型 / 借测</th>
                      <th className="px-2.5 py-2.5 text-right">金额（万）</th>
                      <th className="px-2.5 py-2.5">销售 / 售前</th>
                      <th className="px-2.5 py-2.5">预签日期</th>
                    </>
                  )}
                  {tab === 'renewals' && (
                    <>
                      <th className="px-2.5 py-2.5 text-right">金额（万）</th>
                      <th className="px-2.5 py-2.5">负责人</th>
                      <th className="px-2.5 py-2.5">到期日</th>
                      <th className="px-2.5 py-2.5 text-right">清单推送</th>
                    </>
                  )}
                  {tab === 'loans' && (
                    <>
                      <th className="px-2.5 py-2.5">起止日期</th>
                      <th className="px-2.5 py-2.5">测试结果</th>
                      <th className="px-2.5 py-2.5 text-center">超期</th>
                    </>
                  )}
                  {tab === 'deliveries' && (
                    <>
                      <th className="px-2.5 py-2.5">服务类型 / 产品线</th>
                      <th className="px-2.5 py-2.5">接口 / 技术 / 销售</th>
                      <th className="px-2.5 py-2.5">分派时间</th>
                    </>
                  )}
                  {tab === 'supports' && (
                    <>
                      <th className="px-2.5 py-2.5">服务方式</th>
                      <th className="px-2.5 py-2.5">计划 / 实际起止</th>
                      <th className="px-2.5 py-2.5 text-right">人天（实/计）</th>
                      <th className="px-2.5 py-2.5">工程师</th>
                    </>
                  )}
                  <th className="px-2.5 py-2.5">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {filtered.map((it) => {
                  const mailed = Boolean(it.mailSent || sentIds[it.id]);
                  return (
                    <tr key={it.id} className="hover:bg-[#FAFBFD]">
                      <td className="px-3.5 py-2.5 font-mono text-slate-700">{it.code}</td>
                      <td className="px-3 py-2.5">
                        <div className="min-w-28 break-words font-medium text-slate-900">{it.title}</div>
                        {it.extra && <div className="text-[10.5px] text-slate-400">{it.extra}</div>}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{it.customerName}</td>
                      <td className="px-2.5 py-2.5"><VendorLogo brand={it.brand} size="xs" variant="pill" /></td>

                      {tab === 'opportunities' && (
                        <>
                          <td className="px-2.5 py-2.5 text-slate-600">
                            <div>{it.subType || '渠道商机'}</div>
                            <div className="text-[10.5px] text-slate-400">借测：{it.loanStatus || '未借测'}</div>
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                            ¥{it.amount.toLocaleString('zh-CN')}万
                          </td>
                          <td className="px-2.5 py-2.5 text-slate-600">
                            {it.ownerName} / {it.presalesName || '-'}
                          </td>
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-500">{it.date}</td>
                        </>
                      )}

                      {tab === 'renewals' && (
                        <>
                          <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#0F8A5F]">
                            ¥{it.amount.toLocaleString('zh-CN')}万
                          </td>
                          <td className="px-2.5 py-2.5 text-slate-600">{it.ownerName}</td>
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-500">{it.date}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                            {mailed ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F8A5F]">
                                <CheckCircle2 className="h-3 w-3" />
                                已推送
                              </span>
                            ) : canManage ? (
                              <button
                                type="button"
                                disabled={Boolean(pushingId)}
                                onClick={() => void handlePushMail(it)}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#C7D8FE] bg-[#EEF3FF] px-2 min-h-8 py-1 text-[11px] font-semibold text-[#2356D8] transition hover:bg-[#DCE7FE] disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <Mail className="h-3 w-3" />
                                {pushingId === it.id ? '推送中...' : '邮件推送'}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">未推送</span>
                            )}
                          </td>
                        </>
                      )}

                      {tab === 'loans' && (
                        <>
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-600">
                            {it.plannedStart || it.date} ~ {it.plannedEnd || '-'}
                          </td>
                          <td className="px-2.5 py-2.5">
                            <StatusBadge value={it.testResult || '待测试'} />
                          </td>
                          <td className="px-2.5 py-2.5 text-center tabular-nums">
                            {it.overdueDays && it.overdueDays > 0 ? (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#DC2626]">
                                超期 {it.overdueDays} 天
                              </span>
                            ) : (
                              <span className="text-slate-400">正常</span>
                            )}
                          </td>
                        </>
                      )}

                      {tab === 'deliveries' && (
                        <>
                          <td className="px-2.5 py-2.5 text-slate-600">
                            <div>{it.extra || '总代服务'}</div>
                            <div className="text-[10.5px] text-slate-400">{it.productLine || it.brand}</div>
                          </td>
                          <td className="px-2.5 py-2.5 text-slate-600">
                            {it.contactName || '-'} · {it.presalesName || '-'} / {it.ownerName}
                          </td>
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-500">{it.date}</td>
                        </>
                      )}

                      {tab === 'supports' && (
                        <>
                          <td className="px-2.5 py-2.5 text-slate-700">{it.serviceMode || '远程'}</td>
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-500">
                            <div>计：{it.plannedStart || it.date} ~ {it.plannedEnd || it.date}</div>
                            <div>实：{it.actualStart || it.date} ~ {it.actualEnd || '-'}</div>
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                            {(it.actualManDays ?? 0).toFixed(1)} / {(it.plannedManDays ?? 0).toFixed(1)} 天
                          </td>
                          <td className="px-2.5 py-2.5 text-slate-600">{it.ownerName}</td>
                        </>
                      )}

                      <td className="px-2.5 py-2.5"><StatusBadge value={it.stage} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export const ChannelGenericTabTable: React.FC<{
  items: ChannelTabItemRecord[];
  amountLabel?: string;
}> = ({ items, amountLabel = '金额（万）' }) => (
  <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white text-xs">
    {items.length === 0 ? (
      <EmptyState title="暂无关联记录" />
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-left">
          <thead>
            <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] text-slate-500">
              <th className="px-3.5 py-2.5">编号</th>
              <th className="px-3 py-2.5">名称 / 主题</th>
              <th className="px-3 py-2.5">终端客户</th>
              <th className="px-2.5 py-2.5">原厂</th>
              {amountLabel && <th className="px-2.5 py-2.5 text-right">{amountLabel}</th>}
              <th className="px-2.5 py-2.5">负责人</th>
              <th className="px-2.5 py-2.5">日期</th>
              <th className="px-2.5 py-2.5">状态</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDF2F7]">
            {items.map((it) => (
              <tr key={it.id} className="hover:bg-[#FAFBFD]">
                <td className="px-3.5 py-2.5 font-mono text-slate-700">{it.code}</td>
                <td className="px-3 py-2.5">
                  <div className="min-w-28 break-words font-medium text-slate-900">{it.title}</div>
                  {it.extra && <div className="text-[10.5px] text-slate-400">{it.extra}</div>}
                </td>
                <td className="px-3 py-2.5 text-slate-700">{it.customerName}</td>
                <td className="px-2.5 py-2.5"><VendorLogo brand={it.brand} size="xs" variant="pill" /></td>
                {amountLabel && (
                  <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                    {it.amount > 0 ? `¥${it.amount.toLocaleString('zh-CN')}万` : '-'}
                  </td>
                )}
                <td className="px-2.5 py-2.5 text-slate-600">{it.ownerName}</td>
                <td className="px-2.5 py-2.5 tabular-nums text-slate-500">{it.date}</td>
                <td className="px-2.5 py-2.5"><StatusBadge value={it.stage} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
);
