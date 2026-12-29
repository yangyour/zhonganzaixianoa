import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileDown,
  FileText,
  Mail,
  MailCheck,
  RotateCcw,
  Send,
  Upload,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { RenewalDetailTabsBody } from '@/components/operation/RenewalDetailTabsBody';
import { RenewalLostModal } from '@/components/operation/RenewalLostModal';
import { SegmentedTabs } from '@/components/ui/StripeKit';
import {
  addRenewalFollowLog,
  advanceRenewalSubStep,
  getRenewalDetailTabs,
  pushRenewalChannelMail,
  type RenewalAutoStage,
  type RenewalDetailTabsData,
  type RenewalItemView,
  type RenewalPoolKey,
  type RenewalSubSteps,
} from '@/services/api/operation.api';
import { useOAStore } from '@/store/OAStoreContext';
import { copyTextToClipboard } from '@/utils/clipboard';

export type RenewalDrawerTab = 'info' | 'contracts' | 'service' | 'follow' | 'price' | 'mail';

const STAGE_NODES: { key: RenewalAutoStage; pct: number; label: string }[] = [
  { key: '商机覆盖', pct: 20, label: '商机覆盖' },
  { key: '项目报价', pct: 50, label: '项目报价' },
  { key: '合同签约', pct: 100, label: '合同签约' },
  { key: '输单', pct: 0, label: '输单' },
];

const STAGE_STEPS: Record<
  Exclude<RenewalAutoStage, '输单'>,
  { key: keyof Omit<RenewalSubSteps, 'quoteFileName'>; label: string }[]
> = {
  商机覆盖: [
    { key: 'budgetConfirmed', label: '预算确认' },
    { key: 'demandConfirmed', label: '需求确认' },
    { key: 'dealRegistered', label: '商机报备' },
    { key: 'bomSynced', label: '清单同步' },
  ],
  项目报价: [
    { key: 'priceConfirmed', label: '确认价格' },
    { key: 'quotePushed', label: '报价推送' },
  ],
  合同签约: [
    { key: 'vendorOrdered', label: '原厂下单' },
    { key: 'contractSigned', label: '合同签定' },
  ],
};

interface RenewalDetailLifecycleDrawerProps {
  open: boolean;
  item: RenewalItemView | null;
  initialTab?: RenewalDrawerTab;
  amountMasked?: boolean;
  downloadingReport?: boolean;
  onClose: () => void;
  onMovePool: (item: RenewalItemView, pool: RenewalPoolKey) => void;
  onConvertToOpportunity?: (item: RenewalItemView) => void;
  onDispatchTicket: (item: RenewalItemView) => void;
  onDownloadReport: (item: RenewalItemView) => void;
  onConfirmWin: (item: RenewalItemView) => void;
  onMutated: () => void;
}

export const RenewalDetailLifecycleDrawer: React.FC<RenewalDetailLifecycleDrawerProps> = ({
  open,
  item,
  initialTab = 'info',
  amountMasked,
  downloadingReport,
  onClose,
  onMovePool,
  onConvertToOpportunity,
  onDispatchTicket,
  onDownloadReport,
  onConfirmWin,
  onMutated,
}) => {
  const { user, isFeatureEnabled, pushToast } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const [activeTab, setActiveTab] = useState<RenewalDrawerTab>(initialTab);
  const [inspectStage, setInspectStage] = useState<Exclude<RenewalAutoStage, '输单'>>('商机覆盖');
  const [tabsData, setTabsData] = useState<RenewalDetailTabsData | null>(null);
  const [busyStep, setBusyStep] = useState(false);
  const [pushingMail, setPushingMail] = useState(false);
  const [lostModalOpen, setLostModalOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabNote, setCollabNote] = useState('');
  const [detailsFailed, setDetailsFailed] = useState(false);
  const [localTick, setLocalTick] = useState(0);

  useEffect(() => {
    if (!open || !item) return;
    setActiveTab(initialTab);
    setInspectStage(item.autoStage === '输单' ? '商机覆盖' : item.autoStage);
    setCollabOpen(false);
    setCollabNote('');
    setTabsData(null);
  }, [open, item?.id, initialTab]);

  useEffect(() => {
    if (!open || !item) return;
    const ctrl = new AbortController();
    setDetailsFailed(false);
    void getRenewalDetailTabs(item, ctrl.signal).then((res) => {
      if (!ctrl.signal.aborted) setTabsData(res.data);
    }).catch(() => {
      if (!ctrl.signal.aborted) setDetailsFailed(true);
    });
    return () => ctrl.abort();
  }, [open, item?.id, item?.coverageCount, item?.stagePct, localTick]);

  if (!item) return null;

  const handleToggleSubStep = async (key: keyof Omit<RenewalSubSteps, 'quoteFileName'>) => {
    if (busyStep) return;
    const nextVal = !item.subSteps[key];
    setBusyStep(true);
    try {
      const res = await advanceRenewalSubStep(item, { stepKey: key, checked: nextVal, operator: user?.name || item.owner });
      setLocalTick((n) => n + 1);
      onMutated();
      pushToast(
        `已更新子步骤，当前阶段「${res.data.autoStage} (${res.data.stagePct}%)」${key === 'bomSynced' && nextVal ? ` · 已覆盖 ${res.data.coverageCount} 次` : ''}`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新推进状态失败', 'error');
    } finally {
      setBusyStep(false);
    }
  };

  const handleUploadQuote = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busyStep) return;
    const fileName = file.name;
    setBusyStep(true);
    try {
      const res = await advanceRenewalSubStep(item, { quoteFileName: fileName, operator: user?.name || item.owner });
      setLocalTick((n) => n + 1);
      onMutated();
      pushToast(`已上传「${fileName}」，推进至「${res.data.autoStage} ${res.data.stagePct}%」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '上传报价清单失败', 'error');
    } finally {
      setBusyStep(false);
    }
  };

  const handlePushMail = async () => {
    if (pushingMail) return;
    setPushingMail(true);
    try {
      const res = await pushRenewalChannelMail(item, { operator: user?.name || item.owner });
      setLocalTick((n) => n + 1);
      onMutated();
      pushToast(
        channelEnabled
          ? `已向渠道接口人 ${res.data.mailLog.recipientName} 推送到期清单邮件（已覆盖 ${res.data.coverageCount} 次）`
          : `已向客户接口人 ${res.data.mailLog.recipientName} 推送到期提醒邮件（已覆盖 ${res.data.coverageCount} 次）`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '邮件推送失败', 'error');
    } finally {
      setPushingMail(false);
    }
  };

  const handleConfirmLost = async (payload: { lostType: string; lostContactName: string; lostRemark: string }) => {
    if (busyStep) return;
    setBusyStep(true);
    try {
      await advanceRenewalSubStep(item, { action: 'mark_lost', ...payload, operator: user?.name || item.owner });
      setLostModalOpen(false);
      setLocalTick((n) => n + 1);
      onMutated();
      pushToast(`已登记输单（${payload.lostType}）`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '登记输单失败', 'error');
    } finally {
      setBusyStep(false);
    }
  };

  const handleReactivate = async () => {
    if (busyStep) return;
    setBusyStep(true);
    try {
      const res = await advanceRenewalSubStep(item, { action: 'reactivate', operator: user?.name || item.owner });
      setLocalTick((n) => n + 1);
      onMutated();
      pushToast(`已重新激活续费商机至「${res.data.autoStage} (${res.data.stagePct}%)」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '重新激活失败', 'error');
    } finally {
      setBusyStep(false);
    }
  };

  const handleCopyServiceSummary = async () => {
    if (!tabsData) return;
    const lines = [
      `【${item.customer} · 年度维保服务支撑摘要】`,
      `合作品牌：${item.brand} ｜ 原合同号：${item.origContractNo} ｜ 累计服务：${tabsData.serviceRecords.length} 次`,
      ...tabsData.serviceRecords.map(
        (s, idx) => `${idx + 1}. ${s.serviceTime} [${s.handleMode}·${s.serviceType}] ${s.docNo}（主责：${s.techLeadName} · ${s.workHours}h）- ${s.summary}`
      ),
    ];
    const ok = await copyTextToClipboard(lines.join('\n'));
    pushToast(
      ok
        ? `已复制 ${tabsData.serviceRecords.length} 条服务支撑摘要${channelEnabled ? '，可直接发送渠道' : ''}`
        : '复制失败，请手动选中复制',
      ok ? 'success' : 'warning'
    );
  };

  const handleSubmitCollab = () => {
    const content = collabNote.trim();
    if (!content) {
      pushToast('请输入需要协同配合的具体事项', 'warning');
      return;
    }
    addRenewalFollowLog(
      item.id,
      `[@${item.serviceSpecialistName} / 售前协同] ${content}`,
      user?.name || item.owner,
      `${item.autoStage} ${item.stagePct}%`
    );
    setCollabNote('');
    setCollabOpen(false);
    setActiveTab('follow');
    setLocalTick((n) => n + 1);
    onMutated();
    pushToast(`已向 ${item.serviceSpecialistName} 发送协同请求并写入跟进记录`, 'success');
  };

  const handleAddFollow = (text: string) => {
    addRenewalFollowLog(item.id, text, user?.name || item.owner, `${item.autoStage} ${item.stagePct}%`);
    setLocalTick((n) => n + 1);
    onMutated();
    pushToast('已登记销售跟进记录', 'success');
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={item.title}
        subtitle={channelEnabled ? `${item.code} · ${item.channelName} → ${item.customer}` : `${item.code} · ${item.customer}`}
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <VendorLogo brand={item.brand} size="xs" variant="pill" />
            <StatusBadge value={item.autoStage === '合同签约' ? '合同签约' : item.autoStage === '输单' ? '丢单' : item.pool} />
          </div>
        }
        tone={item.autoStage === '合同签约' ? 'emerald' : item.autoStage === '输单' || item.daysToExpiry < 0 ? 'rose' : 'brand'}
        widthClass="max-w-4xl"
        headerExtra={
          <div className="hidden items-center gap-1.5 md:flex">
            <button
              type="button"
              onClick={() => {
                if (onConvertToOpportunity) {
                  onConvertToOpportunity(item);
                } else {
                  addRenewalFollowLog(item.id, '发起续费扩容转商机跟进', user?.name || item.owner, `${item.autoStage} ${item.stagePct}%`);
                  setLocalTick((n) => n + 1);
                  onMutated();
                  pushToast(`已登记「${item.customer}」转商机记录`, 'success');
                }
              }}
              className="oa-btn-ghost h-7 px-2.5 text-[11px]"
            >
              <ArrowRight className="h-3 w-3 text-[#2356D8]" />转商机
            </button>
            <button type="button" onClick={() => onDispatchTicket(item)} className="oa-btn-ghost h-7 px-2.5 text-[11px]">
              <Wrench className="h-3 w-3 text-[#0F8A5F]" />派发工单
            </button>
            <button type="button" disabled={pushingMail} onClick={() => void handlePushMail()} className="oa-btn-brand h-7 px-2.5 text-[11px]">
              <Mail className="h-3 w-3" />{pushingMail ? '推送中...' : '推送到期清单邮件'}
            </button>
            <button type="button" aria-expanded={collabOpen} onClick={() => setCollabOpen((v) => !v)} className={`oa-btn-ghost h-7 px-2.5 text-[11px] ${collabOpen ? '!bg-[#EEF3FF] !text-[#1D46B8]' : ''}`}>
              <Users className="h-3 w-3 text-[#4338CA]" />协同
            </button>
          </div>
        }
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {(['必签', '可控', '参与'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  disabled={item.isWon || item.autoStage === '输单'}
                  aria-pressed={item.pool === tier}
                  onClick={() => onMovePool(item, tier)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    item.pool === tier ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]' : 'border-[#E2E8F0] bg-white text-slate-600'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={downloadingReport} onClick={() => onDownloadReport(item)} className="oa-btn-ghost h-8 px-2.5 text-xs">
                <FileDown className="h-3.5 w-3.5 text-[#2356D8]" />{downloadingReport ? '生成中...' : '年度服务报告'}
              </button>
              {!item.isWon && item.autoStage !== '输单' && (
                <button type="button" onClick={() => onConfirmWin(item)} className="oa-btn-brand h-8 px-3 text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5" />确认续约赢单
                </button>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 md:hidden">
            <button
              type="button"
              onClick={() => {
                if (onConvertToOpportunity) {
                  onConvertToOpportunity(item);
                } else {
                  addRenewalFollowLog(item.id, '发起续费扩容转商机跟进', user?.name || item.owner, `${item.autoStage} ${item.stagePct}%`);
                  setLocalTick((n) => n + 1);
                  onMutated();
                  pushToast(`已登记「${item.customer}」转商机记录`, 'success');
                }
              }}
              className="oa-btn-ghost h-7 px-2.5 text-[11px]"
            >
              <ArrowRight className="h-3 w-3 text-[#2356D8]" />转商机
            </button>
            <button type="button" onClick={() => onDispatchTicket(item)} className="oa-btn-ghost h-7 px-2.5 text-[11px]">
              <Wrench className="h-3 w-3 text-[#0F8A5F]" />派发工单
            </button>
            <button type="button" disabled={pushingMail} onClick={() => void handlePushMail()} className="oa-btn-brand h-7 px-2.5 text-[11px]">
              <Mail className="h-3 w-3" />{pushingMail ? '推送中...' : '推送邮件'}
            </button>
            <button type="button" aria-expanded={collabOpen} onClick={() => setCollabOpen((v) => !v)} className={`oa-btn-ghost h-7 px-2.5 text-[11px] ${collabOpen ? '!bg-[#EEF3FF] !text-[#1D46B8]' : ''}`}>
              <Users className="h-3 w-3 text-[#4338CA]" />协同
            </button>
          </div>

          {collabOpen && (
            <div className="rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/60 p-3">
              <div className="mb-1.5 flex items-center justify-between text-[11.5px] font-semibold text-[#1D46B8]">
                <span>发起内部协同（@{item.serviceSpecialistName} · 售前支持）</span>
                <button type="button" onClick={() => setCollabOpen(false)} className="min-h-8 shrink-0 px-2 text-slate-600 hover:text-slate-700">收起</button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label="协同事项"
                  value={collabNote}
                  onChange={(e) => setCollabNote(e.target.value)}
                  onKeyDown={(e) => !e.nativeEvent.isComposing && e.key === 'Enter' && handleSubmitCollab()}
                  placeholder="填写需要协助核对的配置清单、价格特批或巡检需求..."
                  className="oa-input h-8 min-w-0 basis-full sm:basis-[200px] flex-1 bg-white text-xs"
                />
                <button type="button" onClick={handleSubmitCollab} className="oa-btn-brand h-8 px-3 text-xs">
                  <Send className="h-3 w-3" />发送协同
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                <MailCheck className="h-3 w-3" />已覆盖 {item.coverageCount} 次
              </span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${item.mailNotifiedAt ? 'bg-emerald-50 text-[#0F8A5F]' : 'bg-slate-100 text-slate-500'}`}>
                <Mail className="h-3 w-3" />{item.mailNotifiedAt ? `邮件已通知 (${item.mailNotifiedAt})` : '待发送到期邮件'}
              </span>
              {item.staleDays >= 7 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#DC2626]">
                  <AlertTriangle className="h-3 w-3" />未更新 {item.staleDays} 天
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-3 tabular-nums">
              <span className="text-slate-500">原合同 <strong className="break-all font-mono text-slate-800">{item.origContractNo}</strong></span>
              <span className="font-bold text-[#2356D8]">{amountMasked ? '—' : `¥${(item.amount / 10000).toFixed(2)}万`}</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STAGE_NODES.map((node) => {
                const isCurrent = item.autoStage === node.key;
                const isDone = item.autoStage !== '输单' && node.key !== '输单' && item.stagePct >= node.pct;
                const isSelected = node.key !== '输单' && inspectStage === node.key;
                return (
                  <button
                    key={node.key}
                    type="button"
                    disabled={node.key === '输单' && item.isWon}
                    aria-pressed={node.key !== '输单' ? isSelected : undefined}
                    aria-haspopup={node.key === '输单' ? 'dialog' : undefined}
                    onClick={() => (node.key === '输单' ? setLostModalOpen(true) : setInspectStage(node.key))}
                    className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                      node.key === '输单'
                        ? isCurrent ? 'border-rose-400 bg-rose-50 text-[#DC2626]' : 'border-[#E2E8F0] bg-[#FAFBFD] text-slate-600 hover:border-rose-300 hover:text-[#DC2626]'
                        : isSelected ? 'border-[#2356D8] bg-[#EEF3FF]/70 text-[#1D46B8]'
                        : isDone ? 'border-emerald-200 bg-emerald-50/40 text-[#0F8A5F]'
                        : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#CBD5E1]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="font-semibold">{node.label}</span>
                      <span className="text-[11px] font-bold tabular-nums">{node.pct}%</span>
                    </div>
                    <span className="mt-0.5 text-[10.5px] opacity-80">
                      {isCurrent ? '当前阶段' : isDone ? '已完成' : node.key === '输单' ? '点击登记输单' : '待推进'}
                    </span>
                  </button>
                );
              })}
            </div>

            {item.autoStage === '输单' && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/60 px-3 py-2 text-xs text-[#BE123C]">
                <div>
                  <XCircle className="mr-1 inline h-3.5 w-3.5" />
                  输单类型：<strong>{item.lostType || '已弃续'}</strong> · 联系人：{item.lostContactName || '—'} · 说明：{item.lostRemark || '—'}
                </div>
                <button
                  type="button"
                  disabled={busyStep}
                  onClick={() => void handleReactivate()}
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-rose-300 bg-white px-2.5 text-[11px] font-semibold text-[#BE123C] transition hover:bg-rose-50 disabled:opacity-45"
                >
                  <RotateCcw className="h-3 w-3" />{busyStep ? '激活中...' : '重新激活'}
                </button>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                {STAGE_STEPS[inspectStage].map((st) => {
                  const checked = Boolean(item.subSteps[st.key]);
                  const locked = item.autoStage === '输单';
                  return (
                    <label
                      key={st.key}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                        locked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                      } ${
                        checked ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]' : 'border-[#E2E8F0] bg-[#FAFBFD] text-slate-700 hover:border-[#CBD5E1]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={busyStep || locked}
                        checked={checked}
                        onChange={() => void handleToggleSubStep(st.key)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8]"
                      />
                      <span>{st.label}</span>
                    </label>
                  );
                })}
              </div>
              {inspectStage === '项目报价' && item.autoStage !== '输单' && (
                <label className="oa-btn-brand inline-flex h-8 cursor-pointer focus-within:ring-2 focus-within:ring-[#2356D8] items-center gap-1.5 px-3 text-xs">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{item.subSteps.quoteFileName ? '更新报价清单' : '上传报价清单'}</span>
                  <input type="file" disabled={busyStep} className="sr-only" onChange={(e) => void handleUploadQuote(e)} />
                </label>
              )}
            </div>
            {item.subSteps.quoteFileName && (
              <div className="mt-2 break-all text-[11px] text-[#0F8A5F]">
                <FileText className="mr-1 inline h-3 w-3" />已上传报价清单：{item.subSteps.quoteFileName}
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <div className="overflow-x-auto border-b border-[#EDF2F7] px-3 py-2">
              <SegmentedTabs
                className="!flex-nowrap [&_button]:min-h-8 [&_button]:focus-visible:ring-inset"
                layoutId="renew-detail-6tabs"
                value={activeTab}
                onChange={(v) => setActiveTab(v as RenewalDrawerTab)}
                options={[
                  { value: 'info', label: '主信息' },
                  { value: 'contracts', label: '原销售合同', count: tabsData?.originalContracts.length },
                  { value: 'service', label: '服务次数', count: tabsData ? tabsData.serviceRecords.length : item.serviceCount },
                  { value: 'follow', label: '销售跟进', count: tabsData?.followLogs.length },
                  { value: 'price', label: '价格审批', count: tabsData?.priceApprovals.length },
                  { value: 'mail', label: '邮件推送', count: tabsData?.mailLogs.length },
                ]}
              />
            </div>
            <div className="p-4">
                {detailsFailed && activeTab !== 'info' && (
                  <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[#B45309]">
                    续费明细加载失败
                    <button type="button" className="oa-btn-subtle min-h-8" onClick={() => setLocalTick((v) => v + 1)}>重试</button>
                  </div>
                )}
                {(!detailsFailed || tabsData || activeTab === 'info') && (
                <RenewalDetailTabsBody
                  activeTab={activeTab}
                  item={item}
                  tabsData={tabsData}
                  amountMasked={amountMasked}
                  pushingMail={pushingMail}
                  onCopyServiceSummary={() => void handleCopyServiceSummary()}
                  onAddFollow={handleAddFollow}
                  onPushMail={() => void handlePushMail()}
                />
                )}
            </div>
          </div>
        </div>
      </Drawer>

      <RenewalLostModal
        open={lostModalOpen}
        code={item.code}
        customer={item.customer}
        submitting={busyStep}
        onClose={() => setLostModalOpen(false)}
        onConfirm={(payload) => void handleConfirmLost(payload)}
      />
    </>
  );
};
