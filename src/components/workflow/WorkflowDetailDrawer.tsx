import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Select } from 'antd';
import {
  AlertTriangle,
  BellRing,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  Forward,
  Loader2,
  Paperclip,
  Printer,
  RotateCcw,
  Send,
  ShieldCheck,
  Stamp,
  UserPlus,
  X,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { API_MODE } from '@/services/http';
import {
  generateIdempotencyKey,
  notifyWorkflowMutated,
  resolveCanonicalUserId,
  workflowApi,
  type WorkflowDetail,
} from '@/services/api/workflow.api';
import { getPriceApprovalDetail, type PriceApprovalRecordMeta } from '@/services/api/pricing.api';
import type { WorkflowTaskItem } from '@/types/oa';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { AvatarChip, SegmentedTabs } from '@/components/ui/StripeKit';
import { WorkflowFlowchart } from './WorkflowFlowchart';
import { PriceApprovalDecisionPanel } from './PriceApprovalDecisionPanel';

const QUICK_COMMENTS = [
  '同意，按流程执行',
  '已核对金额与毛利，同意推进',
  '请补充报价明细',
  '请补充原厂批复凭证',
  '账期无误，同意用印',
];

const ACTIVE_EMPLOYEES = ORG_EMPLOYEES.filter((emp) => emp.status === '在职');

function shortDept(dept: string): string {
  return dept.split('（')[0].split('/')[0].trim();
}

type ActiveSubPanel = 'none' | 'transfer' | 'addSign' | 'reject' | 'forward';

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
  const currentUserName = user?.name || '向望俊';

  const [mainTab, setMainTab] = useState<'form' | 'track' | 'logs'>('form');
  const [subTab, setSubTab] = useState<'purchase' | 'credit' | 'invoice' | 'delivery'>('purchase');
  const [comment, setComment] = useState('');
  const [activePanel, setActivePanel] = useState<ActiveSubPanel>('none');
  const [transferTo, setTransferTo] = useState<string>('周明辉');
  const [addSigner, setAddSigner] = useState<string>('林婉晴');
  const [rejectNode, setRejectNode] = useState<string>('');
  const [forwardUser, setForwardUser] = useState<string>('孙晓梅');
  const [sealStamped, setSealStamped] = useState(false);
  const [submittingAction, setSubmittingAction] = useState<string | null>(null);
  const [approvingOverlay, setApprovingOverlay] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<{ name: string; size: string } | null>(null);
  const [hydratedTask, setHydratedTask] = useState<WorkflowDetail | null>(null);
  const [pricing, setPricing] = useState<PriceApprovalRecordMeta | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const approveTimerRef = useRef<number | null>(null);

  const task: WorkflowDetail | null = hydratedTask && activeTaskModal && hydratedTask.id === activeTaskModal.id
    ? hydratedTask
    : activeTaskModal;

  const safeNodes = useMemo(() => (Array.isArray(task?.nodes) ? task.nodes : []), [task?.nodes]);
  const safeLogs = useMemo(() => (Array.isArray(task?.logs) ? task.logs : []), [task?.logs]);

  useEffect(() => {
    return () => {
      if (approveTimerRef.current !== null) window.clearTimeout(approveTimerRef.current);
    };
  }, []);

  // 切换单据时重置交互状态，并在 remote 模式下补全完整节点与审批记录
  useEffect(() => {
    setDetailFailed(false);
    setPricing(null);
    if (!activeTaskModal) {
      setHydratedTask(null);
      setDetailLoading(false);
      return;
    }
    if (API_MODE === 'remote') {
      setTransferTo('');
      setAddSigner('');
      setForwardUser('');
    }
    setMainTab('form');
    setSubTab('purchase');
    setComment('');
    setActivePanel('none');
    setSealStamped(false);
    setSubmittingAction(null);
    setApprovingOverlay(false);
    setHydratedTask(null);

    const initialNodes = Array.isArray(activeTaskModal.nodes) ? activeTaskModal.nodes : [];
    const defaultReturnNode =
      initialNodes.find((n) => n.label.includes('申请') || n.role.includes('发起'))?.label ||
      initialNodes[0]?.label ||
      '提交申请';
    setRejectNode(defaultReturnNode);

    if (API_MODE !== 'remote') return;

    let cancelled = false;
    setDetailLoading(true);
    const targetId = activeTaskModal.instanceId || activeTaskModal.id;
    workflowApi
      .getTaskDetail(targetId, undefined, activeTaskModal.id)
      .then(async (detail) => {
        if (cancelled) return;
        if (!detail) throw new Error('未找到流程详情');
        const merged = { ...detail, isMyInitiated: activeTaskModal.isMyInitiated };
        if (detail.priceApprovalId) {
          const { data: { meta, row } } = await getPriceApprovalDetail(detail.priceApprovalId);
          if (cancelled) return;
          if (meta.source !== 'remote' || meta.id !== detail.priceApprovalId ||
              meta.workflowId !== detail.instanceId || !row || !meta.items?.length) {
            throw new Error('未取得对应报价');
          }
          setPricing(meta);
          merged.customerName = row.customer;
        }
        setHydratedTask(merged);
        if (detail.version !== activeTaskModal.version || detail.result !== activeTaskModal.result) {
          notifyWorkflowMutated();
        }
        const returnNode =
          merged.nodes.find((n) => n.label.includes('申请') || n.role.includes('发起'))?.label ||
          merged.nodes[0]?.label ||
          '提交申请';
        setRejectNode(detail.returnNodes?.[0] ?? returnNode);
      })
      .catch(() => {
        if (!cancelled) setDetailFailed(true);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTaskModal?.id, activeTaskModal?.instanceId, retry]);

  const employeeOptions = useMemo(
    () =>
      ACTIVE_EMPLOYEES.map((emp) => ({
        value: emp.name,
        label: emp.name,
        userId: resolveCanonicalUserId(emp.username, emp.id),
        dept: shortDept(emp.dept),
        title: emp.title,
        disabled: emp.name === currentUserName,
        searchText: `${emp.name} ${emp.username} ${emp.dept} ${emp.title}`,
      })),
    [currentUserName]
  );

  const rejectNodeOptions = useMemo(() => {
    if (task?.returnNodes) {
      return task.returnNodes.map((value, index) => ({ value, label: `${index + 1}. ${value}` }));
    }
    if (!task || safeNodes.length === 0) {
      return [{ value: '提交申请', label: '1. 提交申请' }];
    }
    const activeIdx = safeNodes.findIndex((n) => n.status === 'active');
    const candidates =
      activeIdx > 0
        ? safeNodes.filter((_, idx) => idx < activeIdx && idx > 0)
        : safeNodes.filter((n) => n.role !== '系统' && !n.label.includes('结束'));
    const list = candidates.length > 0 ? candidates : safeNodes;
    return list.map((n, idx) => ({
      value: n.label,
      label: `${idx + 1}. ${n.label}${n.assignee ? `（${n.assignee}）` : ''}`,
    }));
  }, [task, safeNodes]);

  const refreshDetailAfterSubAction = async (current: WorkflowTaskItem) => {
    if (API_MODE !== 'remote') return;
    try {
      const detail = await workflowApi.getTaskDetail(current.instanceId || current.id, undefined, current.id);
      if (!detail) throw new Error('未找到流程详情');
      setHydratedTask({ ...detail, isMyInitiated: current.isMyInitiated });
      if (detail.version !== current.version || detail.result !== current.result) {
        notifyWorkflowMutated();
      }
    } catch {
      setDetailFailed(true);
    }
  };

  const resetAndClose = () => {
    if (submittingAction && !approvingOverlay) return;
    if (approveTimerRef.current !== null) {
      window.clearTimeout(approveTimerRef.current);
      approveTimerRef.current = null;
    }
    setComment('');
    setActivePanel('none');
    setSealStamped(false);
    setSubmittingAction(null);
    setApprovingOverlay(false);
    openTaskDetail(null);
  };

  const togglePanel = (panel: ActiveSubPanel) => {
    setActivePanel((prev) => (prev === panel ? 'none' : panel));
  };

  const triggerCeremonialApprove = async () => {
    if (!task || submittingAction !== null || approvingOverlay) return;
    setSubmittingAction('approve');
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: 'approve',
        comment,
        idempotencyKey: generateIdempotencyKey(`approve-${task.id}`),
      });
      if (API_MODE === 'remote') notifyWorkflowMutated();
      setApprovingOverlay(true);
      approveTimerRef.current = window.setTimeout(() => {
        if (API_MODE === 'remote') {
          pushToast('已同意', 'success');
          openTaskDetail(null);
        } else {
          handleTaskAction(task.id, '同意', comment);
        }
        setApprovingOverlay(false);
        setSubmittingAction(null);
        setComment('');
        setSealStamped(false);
        approveTimerRef.current = null;
      }, 760);
    } catch {
      await refreshDetailAfterSubAction(task);
      setSubmittingAction(null);
      pushToast(API_MODE === 'remote' ? '请核对最新审批状态' : '审批提交失败', 'error');
    }
  };

  const handleConfirmTransfer = async () => {
    if (!task || !transferTo || submittingAction !== null) return;
    const emp = ACTIVE_EMPLOYEES.find((e) => e.name === transferTo);
    setSubmittingAction('transfer');
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: 'transfer',
        comment,
        targetUserId: resolveCanonicalUserId(emp?.username, emp?.id),
        targetUserName: transferTo,
        idempotencyKey: generateIdempotencyKey(`transfer-${task.id}`),
      });
      if (API_MODE === 'remote') {
        notifyWorkflowMutated();
        pushToast(`已转办给 ${transferTo}`, 'success');
        openTaskDetail(null);
      } else {
        handleTaskAction(task.id, '转办', comment, transferTo);
      }
      setActivePanel('none');
    } catch (err) {
      await refreshDetailAfterSubAction(task);
      pushToast(err instanceof Error ? err.message : '转办失败', 'error');
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleConfirmAddSign = async () => {
    if (!task || !addSigner || submittingAction !== null) return;
    const emp = ACTIVE_EMPLOYEES.find((e) => e.name === addSigner);
    setSubmittingAction('addSign');
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: 'addSign',
        comment,
        targetUserId: resolveCanonicalUserId(emp?.username, emp?.id),
        targetUserName: addSigner,
        idempotencyKey: generateIdempotencyKey(`addsign-${task.id}`),
      });
      if (API_MODE === 'remote') {
        notifyWorkflowMutated();
        pushToast(`已加签 ${addSigner}`, 'success');
        await refreshDetailAfterSubAction(task);
      } else {
        addSignTask(task.id, addSigner, comment);
      }
      setActivePanel('none');
    } catch (err) {
      await refreshDetailAfterSubAction(task);
      pushToast(err instanceof Error ? err.message : '加签失败', 'error');
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!task || !rejectNode || submittingAction !== null) return;
    setSubmittingAction('reject');
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: 'reject',
        comment,
        rejectNodeName: rejectNode,
        idempotencyKey: generateIdempotencyKey(`reject-${task.id}`),
      });
      if (API_MODE === 'remote') {
        notifyWorkflowMutated();
        pushToast('已退回流程', 'warning');
        openTaskDetail(null);
      } else {
        handleTaskAction(task.id, '驳回', comment, undefined, rejectNode);
      }
      setActivePanel('none');
    } catch (err) {
      await refreshDetailAfterSubAction(task);
      pushToast(err instanceof Error ? err.message : '退回失败', 'error');
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleConfirmForward = async () => {
    if (!task || !forwardUser || submittingAction !== null) return;
    const emp = ACTIVE_EMPLOYEES.find((e) => e.name === forwardUser);
    setSubmittingAction('forward');
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: 'forwardRead',
        comment,
        targetUserId: resolveCanonicalUserId(emp?.username, emp?.id),
        targetUserName: forwardUser,
        idempotencyKey: generateIdempotencyKey(`fwd-${task.id}`),
      });
      if (API_MODE === 'remote') {
        notifyWorkflowMutated();
        pushToast(`已传阅给 ${forwardUser}`, 'success');
        await refreshDetailAfterSubAction(task);
      } else {
        forwardReadTask(task.id, forwardUser, comment);
      }
      setActivePanel('none');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '传阅失败', 'error');
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleSimpleAction = async (kind: 'urge' | 'withdraw' | 'forceComplete') => {
    if (!task || submittingAction !== null) return;
    setSubmittingAction(kind);
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: kind,
        comment: kind === 'forceComplete' ? comment || '终审放行，流转归档。' : comment,
        idempotencyKey: generateIdempotencyKey(`${kind}-${task.id}`),
      });
      if (API_MODE === 'remote') {
        notifyWorkflowMutated();
        if (kind === 'urge') {
          pushToast('已发送催办提醒', 'info');
          await refreshDetailAfterSubAction(task);
        } else if (kind === 'withdraw') {
          pushToast('已撤回流程', 'warning');
          openTaskDetail(null);
        } else {
          pushToast('已终审放行并归档', 'success');
          openTaskDetail(null);
        }
      } else {
        if (kind === 'urge') urgeTask(task.id);
        if (kind === 'withdraw') withdrawTask(task.id);
        if (kind === 'forceComplete') forceCompleteWorkflow(task.id, comment || '终审放行，流转归档。');
      }
    } catch (err) {
      await refreshDetailAfterSubAction(task);
      pushToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleMarkSingleRead = async () => {
    if (!task || submittingAction !== null) return;
    setSubmittingAction('read');
    try {
      await workflowApi.batchMarkRead([task.id], generateIdempotencyKey(`read-${task.id}`));
      notifyWorkflowMutated();
      pushToast('已标记为已阅', 'success');
      openTaskDetail(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '标记已阅失败', 'error');
    } finally {
      setSubmittingAction(null);
    }
  };

  const renderEmployeeOption = (oriOption: { data: unknown }) => {
    const data = oriOption.data as (typeof employeeOptions)[number];
    return (
      <div className="flex items-center justify-between gap-2 py-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <AvatarChip name={data.label} size="sm" />
          <span className="truncate font-medium text-slate-900">{data.label}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] text-slate-500">
            {data.dept}
          </span>
          <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
            {data.title}
          </span>
        </div>
      </div>
    );
  };

  const isInstanceRow = Boolean(task && task.id === task.instanceId);
  const isPending = task
    ? !isInstanceRow && (API_MODE !== 'remote' || task.taskState === '处理中') && !task.isUnread && !task.isRead && task.result === '待处理' && task.workflowStatus === '进行中'
    : false;
  const contract = task?.contractDetails;
  const safeContractItems = Array.isArray(contract?.items) ? contract.items : [];
  const safePaymentPlan = Array.isArray(contract?.paymentPlan) ? contract.paymentPlan : [];
  const safeAttachments = Array.isArray(contract?.attachments) ? contract.attachments : [];
  const equipmentTotal = safeContractItems.reduce((acc, item) => acc + item.qty * item.unitPrice, 0);
  const computedMarginRate = (() => {
    if (task?.marginRate !== undefined) return task.marginRate;
    if (safeContractItems.some((it) => it.costPrice !== undefined)) {
      const costSum = safeContractItems.reduce(
        (acc, it) => acc + it.qty * (it.costPrice ?? it.unitPrice * 0.74),
        0
      );
      return equipmentTotal > 0 ? Number((((equipmentTotal - costSum) / equipmentTotal) * 100).toFixed(1)) : 0;
    }
    return API_MODE === 'remote' ? 0 : 26.4;
  })();

  const canManageInstance = API_MODE === 'remote'
    ? isInstanceRow && (user?.isAdmin || task?.isMyInitiated)
    : user?.isAdmin || task?.initiator === currentUserName;
  const isBusy = submittingAction !== null || approvingOverlay;
  const resolvedFooterResult = (() => {
    if (!task) return '';
    const statusText = String(task.workflowStatus || '');
    const isTerminal =
      statusText === '已完成' ||
      statusText === '已归档' ||
      statusText === '已作废' ||
      statusText === '已驳回' ||
      statusText === '已撤回';
    if (isTerminal) {
      if (task.result && task.result !== '待处理') {
        return task.result === '同意' ? '已通过' : task.result;
      }
      if (task.isRead) return '已阅';
      if (statusText === '已作废') return '已作废';
      if (statusText === '已驳回') return '已驳回';
      if (statusText === '已撤回') return '已撤回';
      return '已归档';
    }
    if (task.isRead && (!task.result || task.result === '待处理')) return '已阅';
    if (task.isUnread && (!task.result || task.result === '待处理')) return '待查阅';
    return task.result || '处理中';
  })();

  return (
    <Drawer
      open={Boolean(task)}
      onClose={resetAndClose}
      title={task ? `${task.templateName}` : ''}
      subtitle={
        task
          ? `${task.docNo || '-'} · ${task.initiator || '系统'}${task.initiatorOrg ? `（${task.initiatorOrg}）` : ''}`
          : ''
      }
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
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.href);
                  pushToast('已复制链接', 'info');
                } catch {
                  pushToast('复制失败', 'error');
                }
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
        API_MODE === 'remote' && (detailFailed || !hydratedTask || hydratedTask.id !== task?.id) ? (
          <div className="flex w-full items-center justify-end gap-2 text-xs text-slate-600">
            {detailFailed ? (
              <>
                流程详情加载失败
                <button type="button" className="oa-btn-ghost" onClick={() => setRetry((n) => n + 1)}>重试</button>
              </>
            ) : '加载中…'}
          </div>
        ) : task && isPending ? (
          <div className="flex w-full flex-col gap-2.5">
            {/* 二级指派面板（转办 / 加签 / 退回节点），空间连续平滑展开 */}
            <AnimatePresence initial={false}>
              {activePanel !== 'none' && activePanel !== 'forward' && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-xs ${
                      activePanel === 'reject'
                        ? 'border-rose-200 bg-rose-50/70'
                        : 'border-[#C7D8FE] bg-[#EEF3FF]/70'
                    }`}
                  >
                    <div className="flex flex-1 flex-wrap items-center gap-2.5">
                      <span
                        className={`shrink-0 font-semibold ${
                          activePanel === 'reject' ? 'text-[#BE123C]' : 'text-[#1D46B8]'
                        }`}
                      >
                        {activePanel === 'transfer'
                          ? '转办给'
                          : activePanel === 'addSign'
                          ? '加签会签人'
                          : '退回至节点'}
                      </span>

                      {activePanel === 'transfer' && (
                        <Select
                          size="small"
                          showSearch
                          className="min-w-[240px] flex-1 sm:max-w-xs"
                          value={transferTo}
                          onChange={(val) => setTransferTo(val)}
                          placeholder="搜索接收人姓名或部门"
                          optionFilterProp="searchText"
                          options={employeeOptions}
                          optionRender={renderEmployeeOption}
                        />
                      )}

                      {activePanel === 'addSign' && (
                        <Select
                          size="small"
                          showSearch
                          className="min-w-[240px] flex-1 sm:max-w-xs"
                          value={addSigner}
                          onChange={(val) => setAddSigner(val)}
                          placeholder="搜索加签人姓名或岗位"
                          optionFilterProp="searchText"
                          options={employeeOptions}
                          optionRender={renderEmployeeOption}
                        />
                      )}

                      {activePanel === 'reject' && (
                        <Select
                          size="small"
                          className="min-w-[220px] flex-1 sm:max-w-xs"
                          value={rejectNode}
                          onChange={(val) => setRejectNode(val)}
                          options={rejectNodeOptions}
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {activePanel === 'transfer' && (
                        <button
                          type="button"
                          disabled={isBusy || !transferTo}
                          onClick={() => void handleConfirmTransfer()}
                          className="oa-btn-primary h-7 px-3 text-xs"
                        >
                          {submittingAction === 'transfer' && <Loader2 className="h-3 w-3 animate-spin" />}
                          确认转办
                        </button>
                      )}
                      {activePanel === 'addSign' && (
                        <button
                          type="button"
                          disabled={isBusy || !addSigner}
                          onClick={() => void handleConfirmAddSign()}
                          className="oa-btn-primary h-7 px-3 text-xs"
                        >
                          {submittingAction === 'addSign' && <Loader2 className="h-3 w-3 animate-spin" />}
                          确认加签
                        </button>
                      )}
                      {activePanel === 'reject' && (
                        <button
                          type="button"
                          disabled={isBusy || !rejectNode}
                          onClick={() => void handleConfirmReject()}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#DC2626] px-3 text-xs font-medium text-white transition hover:bg-[#B91C1C] disabled:opacity-50"
                        >
                          {submittingAction === 'reject' && <Loader2 className="h-3 w-3 animate-spin" />}
                          确认退回
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActivePanel('none')}
                        className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                        title="收起"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 快捷审批常用语胶囊 */}
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_COMMENTS.map((phrase) => {
                const active = comment === phrase;
                return (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => setComment(active ? '' : phrase)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF] font-medium text-[#1D46B8]'
                        : 'border-[#D8E0EB] bg-white text-slate-600 hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                    }`}
                  >
                    {phrase}
                  </button>
                );
              })}
            </div>

            {/* 意见输入框与主动作栏 */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="填写审批意见（选填）"
                className="oa-input min-w-[220px] flex-1 py-1.5 text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                {API_MODE !== 'remote' && <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setSealStamped((v) => !v)}
                  className={`oa-btn-ghost py-1.5 text-xs ${sealStamped ? 'border-rose-200 text-[#BE123C]' : ''}`}
                >
                  <Stamp className="h-3.5 w-3.5" />
                  {sealStamped ? '撤章' : '盖章'}
                </button>}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => togglePanel('addSign')}
                  className={`oa-btn-ghost py-1.5 text-xs ${
                    activePanel === 'addSign' ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]' : ''
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  加签
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => togglePanel('transfer')}
                  className={`oa-btn-ghost py-1.5 text-xs ${
                    activePanel === 'transfer' ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]' : ''
                  }`}
                >
                  <Send className="h-3.5 w-3.5" />
                  转办
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => togglePanel('reject')}
                  className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium transition ${
                    activePanel === 'reject'
                      ? 'border-[#DC2626] bg-rose-50 text-[#BE123C]'
                      : 'border-rose-200 bg-white text-[#DC2626] hover:bg-rose-50'
                  }`}
                >
                  退回
                </button>
                <button
                  type="button"
                  onClick={() => void triggerCeremonialApprove()}
                  disabled={isBusy}
                  className="oa-btn-brand px-4 py-1.5 text-xs"
                >
                  {submittingAction === 'approve' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {submittingAction === 'approve' ? '提交中' : '同意'}
                </button>
              </div>
            </div>
          </div>
        ) : task ? (
          <div className="flex w-full flex-col gap-2">
            <AnimatePresence initial={false}>
              {activePanel === 'forward' && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/70 px-3 py-2 text-xs">
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#1D46B8]">传阅给</span>
                      <Select
                        size="small"
                        showSearch
                        className="min-w-[220px] flex-1 sm:max-w-xs"
                        value={forwardUser}
                        onChange={(val) => setForwardUser(val)}
                        placeholder="搜索同事姓名或部门"
                        optionFilterProp="searchText"
                        options={employeeOptions}
                        optionRender={renderEmployeeOption}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy || !forwardUser}
                        onClick={() => void handleConfirmForward()}
                        className="oa-btn-primary h-7 px-3 text-xs"
                      >
                        {submittingAction === 'forward' && <Loader2 className="h-3 w-3 animate-spin" />}
                        确认传阅
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivePanel('none')}
                        className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex items-center gap-3">
                <StatusBadge value={task.workflowStatus} />
                <span>结果：{resolvedFooterResult}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {task.isUnread && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleMarkSingleRead()}
                    className="oa-btn-brand py-1 text-xs"
                  >
                    {submittingAction === 'read' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    标记已阅
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => togglePanel('forward')}
                  className="oa-btn-ghost py-1 text-xs"
                >
                  <Forward className="h-3.5 w-3.5" />
                  二次传阅
                </button>
                {canManageInstance && task.workflowStatus === '进行中' && (
                  <>
                    {(user?.isAdmin || (API_MODE !== 'remote' && user?.personaId === 'director')) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSimpleAction('forceComplete')}
                        className="oa-btn-brand py-1 text-xs"
                      >
                        {submittingAction === 'forceComplete' && <Loader2 className="h-3 w-3 animate-spin" />}
                        终审放行
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSimpleAction('urge')}
                      className="oa-btn-ghost py-1 text-xs"
                    >
                      {submittingAction === 'urge' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <BellRing className="h-3.5 w-3.5" />
                      )}
                      催办
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSimpleAction('withdraw')}
                      className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-[#DC2626] hover:bg-rose-50 disabled:opacity-50"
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
                  initial={{ scale: 0.86, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  className="flex flex-col items-center gap-3"
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#0F8A5F] text-white shadow-md">
                    <Check className="h-8 w-8 stroke-[2.5]" />
                  </div>
                  <div className="text-base font-semibold text-slate-900">已同意</div>
                  <div className="text-xs text-slate-400">正在流转至下一节点</div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 单据核心摘要浮卡 */}
          <div className="relative rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={task.workflowStatus} />
                  {task.isOverdue && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-inset ring-rose-200">
                      <AlertTriangle className="h-3 w-3 text-[#DC2626]" />
                      已超时
                    </span>
                  )}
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

          {/* 空间连续页签与主体内容浮卡（细分割线 + SegmentedTabs，零容器套容器） */}
          <DrawerSection noPadding>
            <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-2.5">
              <SegmentedTabs
                layoutId="wf-detail-main-tab"
                value={mainTab}
                onChange={(val) => setMainTab(val as typeof mainTab)}
                options={[
                  { value: 'form', label: '申请表单' },
                  { value: 'track', label: '流程跟踪图' },
                  { value: 'logs', label: '审批记录', count: safeLogs.length },
                ]}
              />
              {task.dueDate && task.dueDate !== '-' && (
                <span className="hidden text-[11px] tabular-nums text-slate-400 sm:inline">
                  截止时间 {task.dueDate}
                </span>
              )}
            </div>

            <div className="p-5">
              {mainTab === 'form' && (
                <div className="space-y-6">
                  {/* 《项目价格审批》损益决策头部 */}
                  {task.templateName.includes('价格审批') &&
                    (API_MODE !== 'remote' || pricing) && (
                    <PriceApprovalDecisionPanel
                      docNo={task.docNo}
                      customerName={contract?.customerName || task.customerName || '—'}
                      projectName={contract?.projectName || task.title}
                      salesAmount={task.summaryAmount ?? contract?.salesAmount ?? equipmentTotal}
                      marginRate={pricing ? pricing.backendIncl?.grossMarginRate : computedMarginRate}
                      financials={pricing?.financials ?? task.priceApprovalFinancials}
                      items={pricing?.items ?? contract?.items}
                      masked={pricing?.masked}
                      backendIncl={pricing?.backendIncl}
                      backendExcl={pricing?.backendExcl}
                      redlineRate={pricing?.redlineRate}
                      expenseEstimate={pricing?.expenseEstimate}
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
                            [
                              '首付 / 尾款',
                              `¥${contract.downPayment.toLocaleString()} / ¥${contract.balancePayment.toLocaleString()}`,
                            ],
                          ].map(([k, v]) => (
                            <div key={k} className="border-b border-[#EDF2F7] pb-2.5">
                              <div className="text-[11px] text-slate-400">{k}</div>
                              <div className="mt-1 font-medium text-slate-800">{v}</div>
                            </div>
                          ))}
                        </div>
                        <div className="mt-4 grid grid-cols-1 gap-6 border-t border-[#EDF2F7] pt-3.5 text-xs md:grid-cols-2">
                          <div>
                            <div className="text-[11px] font-medium text-slate-400">合同备注</div>
                            <p className="mt-1 leading-relaxed text-slate-600">{contract.contractRemark}</p>
                          </div>
                          <div>
                            <div className="text-[11px] font-semibold text-[#1D46B8]">审批要点</div>
                            <p className="mt-1 leading-relaxed text-slate-700">{contract.approvalRemark}</p>
                          </div>
                        </div>
                      </div>

                      {/* 子清单切换 */}
                      <div className="border-t border-[#EDF2F7] pt-5">
                        <div className="mb-3 flex flex-wrap items-center gap-1.5">
                          {[
                            { id: 'purchase', label: `设备清单 (${safeContractItems.length})` },
                            { id: 'credit', label: `账期计划 (${safePaymentPlan.length})` },
                            { id: 'invoice', label: '开票与毛利' },
                            { id: 'delivery', label: `附件 (${safeAttachments.length})` },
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
                          <div className="overflow-x-auto border-y border-[#EDF2F7]">
                            <table className="oa-table min-w-[680px] text-xs">
                              <thead>
                                <tr>
                                  <th className="py-2 pl-2 pr-3">品牌</th>
                                  <th className="px-3 py-2">产品与规格</th>
                                  <th className="px-3 py-2">型号</th>
                                  <th className="px-3 py-2 text-right">数量</th>
                                  <th className="px-3 py-2 text-right">含税单价</th>
                                  <th className="py-2 pl-3 pr-2 text-right">含税小计</th>
                                </tr>
                              </thead>
                              <tbody>
                                {safeContractItems.map((item) => (
                                  <tr key={item.id} className="oa-row">
                                    <td className="py-2.5 pl-2 pr-3">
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
                                    <td className="py-2.5 pl-3 pr-2 text-right font-semibold tabular-nums text-slate-900">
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
                                  <td className="py-2.5 pl-3 pr-2 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                                    ¥{equipmentTotal.toLocaleString('zh-CN')}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}

                        {subTab === 'credit' && (
                          <div className="divide-y divide-[#EDF2F7] text-xs">
                            {safePaymentPlan.map((plan) => (
                              <div key={plan.stage} className="flex items-center justify-between py-3">
                                <div>
                                  <div className="font-medium text-slate-900">{plan.stage}</div>
                                  <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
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
                          <div className="grid grid-cols-1 gap-6 border-y border-[#EDF2F7] py-3.5 text-xs sm:grid-cols-3">
                            <div>
                              <div className="text-[11px] text-slate-400">开票类型</div>
                              <div className="mt-1 font-semibold text-slate-900">{contract.needInvoice}</div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-400">测算毛利率</div>
                              <div
                                className={`mt-1 font-bold tabular-nums ${
                                  computedMarginRate < 18 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'
                                }`}
                              >
                                {computedMarginRate.toFixed(1)}%
                                {computedMarginRate < 18 && (
                                  <span className="ml-1 text-[10px]">（低于18%红线）</span>
                                )}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-400">尾款到期</div>
                              <div className="mt-1 font-semibold tabular-nums text-slate-900">
                                {contract.balanceDueDate}
                              </div>
                            </div>
                          </div>
                        )}

                        {subTab === 'delivery' && (
                          <div className="divide-y divide-[#EDF2F7] text-xs">
                            {safeAttachments.map((att) => (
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
                          <div className="mt-1 font-medium text-slate-900">{task.customerName || '—'}</div>
                        </div>
                        <div className="border-b border-[#EDF2F7] pb-2.5">
                          <div className="text-slate-400">到期时间</div>
                          <div className="mt-1 tabular-nums text-slate-700">{task.dueDate}</div>
                        </div>
                      </div>
                      {!!task.applicationFields?.length && (
                        <dl className="divide-y divide-[#EDF2F7] text-xs">
                          {task.applicationFields.map(({ label, value }, index) => (
                            <div key={index} className="flex justify-between gap-6 py-2.5">
                              <dt className="break-words text-slate-500">{label}</dt>
                              <dd className="text-right font-medium tabular-nums text-slate-800">{value}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {safeLogs[0] && (
                        <div className="border-t border-[#EDF2F7] pt-3 text-xs">
                          <div className="text-[11px] text-slate-400">申请说明</div>
                          <p className="mt-1 leading-relaxed text-slate-700">{safeLogs[0].comment}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {mainTab === 'track' &&
                (safeNodes.length > 0 ? (
                  <WorkflowFlowchart nodes={safeNodes} logs={safeLogs} />
                ) : detailLoading ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2356D8]" />
                    正在加载流程节点...
                  </div>
                ) : (
                  <div className="py-10 text-center text-xs text-slate-400">暂无流程节点信息</div>
                ))}

              {mainTab === 'logs' && (
                <div className="space-y-4">
                  {detailLoading && safeLogs.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin text-[#2356D8]" />
                      正在加载审批记录...
                    </div>
                  ) : safeLogs.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">暂无审批记录</div>
                  ) : (
                    <div className="relative space-y-5 pl-5 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-[#DCE3EE]">
                      {safeLogs.map((log) => (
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

      {/* 附件在线预览弹窗 */}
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
                  pushToast('当前账号未开通文件下载权限，请联系管理员处理', 'warning');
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
              {canDownloadFile ? '下载附件' : '无下载权限'}
            </button>
          ) : null
        }
      >
        {previewAttachment && contract && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-2 border-b border-[#EDF2F7] pb-2.5 text-slate-800">
              <FileText className="h-4 w-4 text-[#2356D8]" />
              <span className="font-semibold">{contract.projectName}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-slate-600">
              <div>签约客户：{contract.customerName}</div>
              <div>含税总额：¥{equipmentTotal.toLocaleString('zh-CN')}</div>
              <div>付款周期：{contract.paymentCycle}</div>
              <div>服务到期：{contract.serviceEndDate}</div>
            </div>
            <div className="border-t border-[#EDF2F7] pt-2.5 leading-relaxed text-slate-600">
              {contract.contractRemark}
            </div>
          </div>
        )}
      </Modal>
    </Drawer>
  );
};
