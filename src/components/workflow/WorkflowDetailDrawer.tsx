import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BellRing,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  Forward,
  Paperclip,
  Printer,
  RotateCcw,
  Send,
  ShieldCheck,
  Stamp,
  UserPlus,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { WorkflowFlowchart } from './WorkflowFlowchart';
import { PriceApprovalDecisionPanel } from './PriceApprovalDecisionPanel';

const QUICK_COMMENTS = ['同意', '价格与毛利已核对，同意用印', '账期无误，同意推进'];

export const WorkflowDetailDrawer: React.FC = () => {
  const {
    user,
    activeTaskModal,
    openTaskDetail,
    handleTaskAction,
    forceCompleteWorkflow,
    addSignTask,
    urgeTask,
    withdrawTask,
    forwardReadTask,
    hasPermission,
    pushToast,
  } = useOAStore();
  const canDownloadFile = hasPermission('data:download');
  const [mainTab, setMainTab] = useState<'form' | 'track' | 'logs'>('form');
  const [subTab, setSubTab] = useState<'purchase' | 'credit' | 'invoice' | 'delivery'>('purchase');
  const [comment, setComment] = useState('');
  const [transferTo, setTransferTo] = useState('周明辉');
  const [showTransfer, setShowTransfer] = useState(false);
  const [showRejectPicker, setShowRejectPicker] = useState(false);
  const [rejectNode, setRejectNode] = useState('发起申请');
  const [showAddSign, setShowAddSign] = useState(false);
  const [addSigner, setAddSigner] = useState('林婉晴');
  const [showForward, setShowForward] = useState(false);
  const [forwardUser, setForwardUser] = useState('孙晓梅');
  const [sealStamped, setSealStamped] = useState(false);
  const [approvingOverlay, setApprovingOverlay] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<{ name: string; size: string } | null>(null);
  const approveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (approveTimerRef.current !== null) window.clearTimeout(approveTimerRef.current);
    };
  }, []);

  const task = activeTaskModal;

  const resetAndClose = () => {
    if (approveTimerRef.current !== null) {
      window.clearTimeout(approveTimerRef.current);
      approveTimerRef.current = null;
    }
    setComment('');
    setShowTransfer(false);
    setShowRejectPicker(false);
    setShowAddSign(false);
    setShowForward(false);
    setSealStamped(false);
    setApprovingOverlay(false);
    openTaskDetail(null);
  };

  const triggerCeremonialApprove = () => {
    if (!task) return;
    setApprovingOverlay(true);
    approveTimerRef.current = window.setTimeout(() => {
      handleTaskAction(task.id, '同意', comment);
      setApprovingOverlay(false);
      setComment('');
      setSealStamped(false);
      approveTimerRef.current = null;
    }, 820);
  };

  const isPending = task ? !task.isUnread && !task.isRead && task.result === '待处理' : false;
  const contract = task?.contractDetails;
  const equipmentTotal = contract
    ? contract.items.reduce((acc, item) => acc + item.qty * item.unitPrice, 0)
    : 0;
  const computedMarginRate = (() => {
    if (task?.marginRate !== undefined) return task.marginRate;
    if (contract && contract.items.some((it) => it.costPrice !== undefined)) {
      const costSum = contract.items.reduce((acc, it) => acc + it.qty * (it.costPrice ?? it.unitPrice * 0.74), 0);
      return equipmentTotal > 0 ? Number((((equipmentTotal - costSum) / equipmentTotal) * 100).toFixed(1)) : 0;
    }
    return 26.4;
  })();

  return (
    <Drawer
      open={Boolean(task)}
      onClose={resetAndClose}
      title={task ? `${task.templateName}` : ''}
      subtitle={task ? `${task.docNo} · ${task.initiator}（${task.initiatorOrg}）` : ''}
      badge={task ? <StatusBadge value={task.workflowStatus} /> : undefined}
      tone={
        task?.isOverdue
          ? 'rose'
          : task?.workflowStatus === '已完成'
          ? 'emerald'
          : 'brand'
      }
      widthClass="max-w-4xl"
      headerExtra={
        task ? (
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(window.location.href).catch(() => {});
                pushToast('已复制链接', 'info');
              }}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700"
              title="复制链接"
            >
              <Copy className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700"
              title="打印"
            >
              <Printer className="h-4 w-4" />
            </button>
          </div>
        ) : null
      }
      footer={
        task && isPending ? (
          <div className="flex w-full flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_COMMENTS.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => setComment(phrase)}
                  className="rounded-full border border-[#D8E0EB] bg-white px-2.5 py-0.5 text-[11px] text-slate-600 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                >
                  {phrase}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="填写审批意见（选填）"
                className="oa-input min-w-[220px] flex-1 py-1.5 text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                {showTransfer && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2 py-1">
                    <select
                      value={transferTo}
                      onChange={(e) => setTransferTo(e.target.value)}
                      className="bg-transparent text-xs text-slate-700 outline-none"
                    >
                      <option value="周明辉">周明辉</option>
                      <option value="林婉晴">林婉晴</option>
                      <option value="孙晓梅">孙晓梅</option>
                      <option value="赵建国">赵建国</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleTaskAction(task.id, '转办', comment, transferTo)}
                      className="rounded-md bg-[#2356D8] px-2 py-0.5 text-[11px] font-medium text-white"
                    >
                      确认
                    </button>
                  </div>
                )}
                {showAddSign && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2 py-1">
                    <select
                      value={addSigner}
                      onChange={(e) => setAddSigner(e.target.value)}
                      className="bg-transparent text-xs text-slate-700 outline-none"
                    >
                      <option value="林婉晴">林婉晴（法务）</option>
                      <option value="孙晓梅">孙晓梅（商务）</option>
                      <option value="赵建国">赵建国（交付）</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        addSignTask(task.id, addSigner, comment);
                        setShowAddSign(false);
                      }}
                      className="rounded-md bg-[#2356D8] px-2 py-0.5 text-[11px] font-medium text-white"
                    >
                      加签
                    </button>
                  </div>
                )}
                {showRejectPicker && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1">
                    <select
                      value={rejectNode}
                      onChange={(e) => setRejectNode(e.target.value)}
                      className="bg-transparent text-xs text-rose-700 outline-none"
                    >
                      {task.nodes.map((n) => (
                        <option key={n.id} value={n.label}>
                          退回至：{n.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        handleTaskAction(task.id, '驳回', comment, undefined, rejectNode);
                        setShowRejectPicker(false);
                      }}
                      className="rounded-md bg-[#DC2626] px-2 py-0.5 text-[11px] font-medium text-white"
                    >
                      确认退回
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSealStamped((v) => !v)}
                  className={`oa-btn-ghost py-1.5 text-xs ${sealStamped ? 'border-rose-200 text-[#BE123C]' : ''}`}
                >
                  <Stamp className="h-3.5 w-3.5" />
                  {sealStamped ? '撤章' : '盖章'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddSign((v) => !v);
                    setShowTransfer(false);
                    setShowRejectPicker(false);
                  }}
                  className="oa-btn-ghost py-1.5 text-xs"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  加签
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowTransfer((v) => !v);
                    setShowAddSign(false);
                    setShowRejectPicker(false);
                  }}
                  className="oa-btn-ghost py-1.5 text-xs"
                >
                  <Send className="h-3.5 w-3.5" />
                  转办
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowRejectPicker((v) => !v);
                    setShowTransfer(false);
                    setShowAddSign(false);
                  }}
                  className="rounded-lg border border-rose-200 bg-white px-3.5 py-1.5 text-xs font-medium text-[#DC2626] transition hover:bg-rose-50"
                >
                  退回节点
                </button>
                <button
                  type="button"
                  onClick={triggerCeremonialApprove}
                  disabled={approvingOverlay}
                  className="oa-btn-brand px-4 py-1.5 text-xs"
                >
                  同意
                </button>
              </div>
            </div>
          </div>
        ) : task ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex items-center gap-3">
              <StatusBadge value={task.workflowStatus} />
              <span>结果：{task.result}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {showForward && (
                <div className="flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2 py-1">
                  <select
                    value={forwardUser}
                    onChange={(e) => setForwardUser(e.target.value)}
                    className="bg-transparent text-xs text-slate-700 outline-none"
                  >
                    <option value="孙晓梅">孙晓梅</option>
                    <option value="陈志远">陈志远</option>
                    <option value="王海洋">王海洋</option>
                    <option value="赵建国">赵建国</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      forwardReadTask(task.id, forwardUser, comment);
                      setShowForward(false);
                    }}
                    className="rounded-md bg-[#2356D8] px-2 py-0.5 text-[11px] font-medium text-white"
                  >
                    确认传阅
                  </button>
                </div>
              )}
              <button type="button" onClick={() => setShowForward((v) => !v)} className="oa-btn-ghost py-1 text-xs">
                <Forward className="h-3.5 w-3.5" />
                二次传阅
              </button>
              {task.workflowStatus === '进行中' && (
                <>
                  {(user?.isAdmin || user?.personaId === 'director') && (
                    <button
                      type="button"
                      onClick={() => forceCompleteWorkflow(task.id, comment || '管理终审放行，自动回写业务台账。')}
                      className="oa-btn-brand py-1 text-xs"
                    >
                      终审放行并回写
                    </button>
                  )}
                  <button type="button" onClick={() => urgeTask(task.id)} className="oa-btn-ghost py-1 text-xs">
                    <BellRing className="h-3.5 w-3.5" />
                    催办
                  </button>
                  <button
                    type="button"
                    onClick={() => withdrawTask(task.id)}
                    className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-[#DC2626] hover:bg-rose-50"
                  >
                    <RotateCcw className="mr-1 inline h-3 w-3" />
                    撤回
                  </button>
                </>
              )}
              <button type="button" onClick={resetAndClose} className="oa-btn-ghost py-1 text-xs">
                关闭
              </button>
            </div>
          </div>
        ) : null
      }
    >
      {task && (
        <div className="relative space-y-4">
          {/* 关键时刻的克制仪式感：审批通过动态确认层 */}
          <AnimatePresence>
            {approvingOverlay && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-sm"
              >
                <motion.div
                  initial={{ scale: 0.85, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  className="flex flex-col items-center gap-3"
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#0F8A5F] text-white shadow-ax-low">
                    <Check className="h-8 w-8 stroke-[2.5]" />
                  </div>
                  <div className="text-base font-semibold text-slate-900">已审批通过</div>
                  <div className="text-xs text-slate-400">正在流转至下一节点</div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 顶部单据核心摘要浮卡 */}
          <div className="relative rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={task.workflowStatus} />
                  {task.isOverdue && <StatusBadge value="已超时" />}
                  <span className="rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                    {task.category}
                  </span>
                </div>
                <h3 className="mt-2 text-[17px] font-bold leading-snug tracking-tight text-slate-900">
                  {task.title}
                </h3>
              </div>
              {task.summaryAmount !== undefined && (
                <div className="shrink-0 rounded-xl border border-[#C7D8FE]/70 bg-[#EEF3FF]/50 px-4 py-2 text-right">
                  <div className="text-[11px] font-medium text-[#1D46B8]">单据含税金额</div>
                  <div className="mt-0.5 tabular-nums text-xl font-bold text-[#2356D8]">
                    ¥{task.summaryAmount.toLocaleString('zh-CN')}
                  </div>
                </div>
              )}
            </div>

            <DrawerKvGrid
              cols={4}
              className="mt-4"
              items={[
                { label: '当前节点', value: task.currentNode },
                { label: '当前处理人', value: task.assignee },
                {
                  label: '节点停留时间',
                  value: (
                    <span
                      className={`inline-flex items-center gap-1 tabular-nums ${
                        task.isOverdue ? 'text-[#DC2626]' : 'text-slate-800'
                      }`}
                    >
                      <Clock className="h-3 w-3" />
                      {task.stayDuration}
                    </span>
                  ),
                },
                {
                  label: '接收时间',
                  value: <span className="tabular-nums text-slate-600">{task.receivedAt}</span>,
                },
              ]}
            />

            <AnimatePresence>
              {sealStamped && (
                <motion.div
                  initial={{ scale: 1.5, opacity: 0, rotate: -26 }}
                  animate={{ scale: 1, opacity: 1, rotate: -14 }}
                  exit={{ scale: 0.9, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                  className="pointer-events-none absolute right-40 top-4 flex h-20 w-20 flex-col items-center justify-center rounded-full border-2 border-[#DC2626]/80 bg-rose-50/30 text-[#DC2626]"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span className="text-[9px] font-bold tracking-wider">电子业务章</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 空间连续页签与主体内容浮卡 */}
          <DrawerSection noPadding>
            <div className="flex items-center gap-6 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 pt-3">
              {[
                { id: 'form', label: '单据详情' },
                { id: 'track', label: '流程图' },
                { id: 'logs', label: `审批记录 (${task.logs.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMainTab(tab.id as typeof mainTab)}
                  className={`relative pb-2.5 text-[13px] transition ${
                    mainTab === tab.id ? 'font-semibold text-[#2356D8]' : 'font-medium text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                  {mainTab === tab.id && (
                    <motion.span
                      layoutId="wf-detail-tab-line"
                      transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                      className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#2356D8]"
                    />
                  )}
                </button>
              ))}
            </div>

            <div className="p-5">

          {mainTab === 'form' && (
            <div className="space-y-6">
              {task.templateName.includes('价格审批') && (
                <PriceApprovalDecisionPanel
                  docNo={task.docNo}
                  customerName={contract?.customerName || task.customerName || '重点政企客户'}
                  projectName={contract?.projectName || task.title}
                  salesAmount={task.summaryAmount || contract?.salesAmount || equipmentTotal || 928000}
                  marginRate={computedMarginRate}
                  financials={task.priceApprovalFinancials}
                  items={contract?.items}
                />
              )}
              {contract ? (
                <>
                  <div>
                    <div className="mb-3 text-[13px] font-semibold text-slate-900">基本信息</div>
                    <div className="grid grid-cols-1 gap-x-8 gap-y-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                      {[
                        ['销售类型', contract.salesType],
                        ['合同类型', contract.contractType],
                        ['项目类型', contract.projectType],
                        ['销售项目', contract.projectName],
                        ['客户名称', contract.customerName],
                        ['联系人', `${contract.contactName} · ${contract.contactPhone}`],
                        ['折扣率', contract.discountRate],
                        ['付款周期', contract.paymentCycle],
                        ['签约日期', contract.signDate],
                        ['服务类型', contract.serviceType],
                        ['定制合同号', contract.customContractNo],
                        ['服务到期', contract.serviceEndDate],
                        ['销售 / 商务', `${contract.salesOwner} / ${contract.businessOwner}`],
                        ['售前 / 采购', `${contract.preSalesOwner} / ${contract.purchaseOwner}`],
                        ['首付 / 尾款', `¥${contract.downPayment.toLocaleString()} / ¥${contract.balancePayment.toLocaleString()}`],
                      ].map(([k, v]) => (
                        <div key={k} className="border-b border-[#EDF2F7] pb-2.5">
                          <div className="text-[11px] text-slate-400">{k}</div>
                          <div className="mt-1 font-medium text-slate-800">{v}</div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
                      <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
                        <div className="text-[11px] font-medium text-slate-400">合同备注</div>
                        <p className="mt-1 leading-relaxed text-slate-600">{contract.contractRemark}</p>
                      </div>
                      <div className="rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/60 px-3.5 py-2.5">
                        <div className="text-[11px] font-semibold text-[#1D46B8]">审批要点</div>
                        <p className="mt-1 leading-relaxed text-slate-700">{contract.approvalRemark}</p>
                      </div>
                    </div>
                  </div>

                  {/* 子清单切换 */}
                  <div className="border-t border-[#E2E8F0] pt-5">
                    <div className="mb-3 flex flex-wrap items-center gap-1.5">
                      {[
                        { id: 'purchase', label: `设备清单 (${contract.items.length})` },
                        { id: 'credit', label: `账期计划 (${contract.paymentPlan.length})` },
                        { id: 'invoice', label: '开票与毛利' },
                        { id: 'delivery', label: `附件 (${contract.attachments.length})` },
                      ].map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setSubTab(st.id as typeof subTab)}
                          className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                            subTab === st.id
                              ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                              : 'text-slate-500 hover:bg-[#F3F6FA] hover:text-slate-900'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>

                    {subTab === 'purchase' && (
                      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                        <table className="oa-table min-w-[680px] text-xs">
                          <thead>
                            <tr>
                              <th className="py-2 pl-3 pr-3">品牌</th>
                              <th className="px-3 py-2">产品与规格</th>
                              <th className="px-3 py-2">型号</th>
                              <th className="px-3 py-2 text-right">数量</th>
                              <th className="px-3 py-2 text-right">含税单价</th>
                              <th className="py-2 pl-3 pr-3 text-right">含税小计</th>
                            </tr>
                          </thead>
                          <tbody>
                            {contract.items.map((item) => (
                              <tr key={item.id} className="oa-row">
                                <td className="py-2.5 pl-3 pr-3">
                                  <StatusBadge value={item.brand} />
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="font-semibold text-slate-900">{item.productName}</div>
                                  <div className="text-[11px] text-slate-400">{item.spec}</div>
                                </td>
                                <td className="px-3 py-2.5 font-mono text-slate-500">{item.model}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                                  {item.qty} {item.unit}
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                                  ¥{item.unitPrice.toLocaleString()}
                                </td>
                                <td className="py-2.5 pl-3 pr-3 text-right font-semibold tabular-nums text-slate-900">
                                  ¥{(item.qty * item.unitPrice).toLocaleString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td colSpan={5} className="py-2.5 text-right text-slate-500">
                                含税合计
                              </td>
                              <td className="py-2.5 pl-3 pr-3 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                                ¥{equipmentTotal.toLocaleString('zh-CN')}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}

                    {subTab === 'credit' && (
                      <div className="divide-y divide-[#EDF2F7] text-xs">
                        {contract.paymentPlan.map((plan) => (
                          <div key={plan.stage} className="flex items-center justify-between py-3">
                            <div>
                              <div className="font-medium text-slate-900">{plan.stage}</div>
                              <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                                到期日 {plan.dueDate} · {plan.ratio}
                              </div>
                            </div>
                            <div className="flex items-center gap-4">
                              <span className="font-semibold tabular-nums text-slate-900">
                                ¥{plan.amount.toLocaleString()}
                              </span>
                              <StatusBadge value={plan.status} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {subTab === 'invoice' && (
                      <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-3">
                        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                          <div className="text-slate-400">开票类型</div>
                          <div className="mt-1 font-semibold text-slate-900">{contract.needInvoice}</div>
                        </div>
                        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                          <div className="text-slate-400">测算毛利率</div>
                          <div
                            className={`mt-1 font-bold tabular-nums ${
                              computedMarginRate < 18 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'
                            }`}
                          >
                            {computedMarginRate.toFixed(1)}%
                            {computedMarginRate < 18 && <span className="ml-1 text-[10px]">（低于18%红线）</span>}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                          <div className="text-slate-400">尾款到期</div>
                          <div className="mt-1 font-semibold tabular-nums text-slate-900">
                            {contract.balanceDueDate}
                          </div>
                        </div>
                      </div>
                    )}

                    {subTab === 'delivery' && (
                      <div className="divide-y divide-[#EDF2F7] text-xs">
                        {contract.attachments.map((att) => (
                          <div key={att.name} className="flex items-center justify-between py-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              <span className="truncate font-medium text-slate-800">{att.name}</span>
                              <span className="shrink-0 text-[11px] text-slate-400">{att.size}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment(att)}
                              className="shrink-0 font-medium text-[#2356D8] hover:underline"
                            >
                              预览
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-x-8 gap-y-3 text-xs sm:grid-cols-3">
                    <div className="border-b border-[#EDF2F7] pb-2.5">
                      <div className="text-slate-400">流程模板</div>
                      <div className="mt-1 font-medium text-slate-900">{task.templateName}</div>
                    </div>
                    <div className="border-b border-[#EDF2F7] pb-2.5">
                      <div className="text-slate-400">关联客户</div>
                      <div className="mt-1 font-medium text-slate-900">{task.customerName || '内部事项'}</div>
                    </div>
                    <div className="border-b border-[#EDF2F7] pb-2.5">
                      <div className="text-slate-400">到期时间</div>
                      <div className="mt-1 tabular-nums text-slate-700">{task.dueDate}</div>
                    </div>
                  </div>
                  {task.logs[0] && (
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
                      <div className="text-[11px] text-slate-400">申请说明</div>
                      <p className="mt-1 leading-relaxed text-slate-700">{task.logs[0].comment}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {mainTab === 'track' && <WorkflowFlowchart nodes={task.nodes} logs={task.logs} />}

          {mainTab === 'logs' && (
            <div className="space-y-4">
              {task.logs.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">暂无审批记录</div>
              ) : (
                <div className="relative space-y-5 pl-5 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-[#DCE3EE]">
                  {task.logs.map((log) => (
                    <div key={log.id} className="relative text-xs">
                      <span className="absolute -left-[20px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#2356D8]" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{log.operator}</span>
                          <span className="text-slate-400">{log.nodeName}</span>
                          <StatusBadge value={log.action} />
                        </div>
                        <span className="tabular-nums text-[11px] text-slate-400">{log.timestamp}</span>
                      </div>
                      <p className="mt-1 leading-relaxed text-slate-600">{log.comment}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
            </div>
          </DrawerSection>
        </div>
      )}

      {/* 附件真实在线预览弹窗 */}
      <Modal
        open={Boolean(previewAttachment)}
        onClose={() => setPreviewAttachment(null)}
        title={previewAttachment?.name || '附件预览'}
        subtitle={previewAttachment ? `${previewAttachment.size} · 只读预览` : ''}
        maxWidthClass="max-w-xl"
        footer={
          previewAttachment ? (
            <button
              type="button"
              onClick={() => {
                if (!canDownloadFile) {
                  pushToast('权限拦截：您的个人权限配置已禁止文件下载操作，请联系管理员授权', 'warning');
                  return;
                }
                const body = `文件：${previewAttachment.name}\n单据号：${task?.docNo || ''}\n标题：${task?.title || ''}\n客户：${contract?.customerName || task?.customerName || ''}\n含税金额：¥${(task?.summaryAmount || 0).toLocaleString('zh-CN')}\n`;
                const blob = new Blob(['\uFEFF' + body], { type: 'text/plain;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${previewAttachment.name.replace(/\.[^.]+$/, '')}_摘要.txt`;
                a.click();
                URL.revokeObjectURL(url);
                pushToast('已下载附件', 'success');
              }}
              className={canDownloadFile ? 'oa-btn-brand text-xs' : 'oa-btn-ghost cursor-not-allowed text-xs opacity-60'}
            >
              <Download className="h-3.5 w-3.5" />
              {canDownloadFile ? '下载附件' : '已禁止下载'}
            </button>
          ) : null
        }
      >
        {previewAttachment && contract && (
          <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs">
            <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-2.5 text-slate-800">
              <FileText className="h-4 w-4 text-[#2356D8]" />
              <span className="font-semibold">{contract.projectName}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-slate-600">
              <div>签约客户：{contract.customerName}</div>
              <div>含税总额：¥{equipmentTotal.toLocaleString('zh-CN')}</div>
              <div>付款周期：{contract.paymentCycle}</div>
              <div>服务到期：{contract.serviceEndDate}</div>
            </div>
            <div className="border-t border-[#E2E8F0] pt-2.5 leading-relaxed text-slate-600">
              {contract.contractRemark}
            </div>
          </div>
        )}
      </Modal>
    </Drawer>
  );
};
