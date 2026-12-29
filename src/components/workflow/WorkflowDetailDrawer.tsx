import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useHref, useLocation } from 'react-router-dom';
import { copyText } from '@/utils/copyText';
import { registerOverlay } from '@/utils/overlayStack';
import { AnimatePresence, motion } from 'framer-motion';
import { Select } from 'antd';
import {
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  Loader2,
  MoreHorizontal,
  Paperclip,
  Printer,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useViewport } from '@/hooks/useViewport';
import { useOAStore } from '@/store/OAStoreContext';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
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
import { isKnownVendor, VendorLogo } from '@/components/common/VendorLogo';
import { SlaBadge } from '@/components/common/VisualBadges';
import {
  DuoAddSignerIcon,
  DuoApproveSealIcon,
  DuoChopSealIcon,
  DuoGoldBellIcon,
  DuoPaperJetIcon,
  DuoRecallArcIcon,
  DuoReturnRibbonIcon,
} from '@/components/common/ArtisanIcons';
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

function shortDept(dept: string): string {
  return (dept || '').split('（')[0].split('/')[0].trim();
}

type ActiveSubPanel = 'none' | 'transfer' | 'addSign' | 'reject' | 'forward';

export const WorkflowDetailDrawer: React.FC = () => {
  const { isMobile } = useViewport();
  const { staff: activeStaff } = useStaffDirectory(true);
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
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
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
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = React.useId();
  const { pathname } = useLocation();
  const listHref = useHref({ pathname });
  const onWorkflowList = pathname.startsWith('/workflow-center/') && !pathname.endsWith('/start-workflow');

  useEffect(() => {
    if (!isMobile) setMoreMenuOpen(false);
    if (!isMobile || !moreMenuOpen) return;
    const host = menuRef.current;
    if (host) return registerOverlay(menuId, host, () => setMoreMenuOpen(false));
  }, [isMobile, moreMenuOpen, menuId]);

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
    setPreviewAttachment(null);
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
    setMoreMenuOpen(false);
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
      activeStaff.map((emp) => ({
        value: emp.name,
        label: emp.name,
        userId: emp.id || resolveCanonicalUserId(emp.username, emp.id),
        dept: shortDept(emp.deptName),
        title: emp.title,
        disabled: emp.name === currentUserName,
        searchText: `${emp.name} ${emp.username} ${emp.deptName} ${emp.title}`,
      })),
    [activeStaff, currentUserName]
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
    if (submittingAction || approvingOverlay) return;
    setComment('');
    setActivePanel('none');
    setMoreMenuOpen(false);
    setSealStamped(false);
    setSubmittingAction(null);
    setApprovingOverlay(false);
    openTaskDetail(null);
  };

  const togglePanel = (panel: ActiveSubPanel) => {
    setMoreMenuOpen(false);
    setActivePanel((prev) => (prev === panel ? 'none' : panel));
  };

  const handleCopyDocLink = async () => {
    if (!task) return;
    try {
      const url = new URL(listHref, window.location.origin);
      url.hash = new URLSearchParams({ workflow: task.id }).toString();
      await copyText(onWorkflowList ? url.href : task.docNo);
      pushToast(onWorkflowList ? '已复制链接' : '已复制单号', 'info');
    } catch {
      pushToast('复制失败', 'error');
    }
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
    const emp = activeStaff.find((e) => e.name === transferTo);
    setSubmittingAction('transfer');
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: 'transfer',
        comment,
        targetUserId: emp?.id || resolveCanonicalUserId(emp?.username, emp?.id),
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
    const emp = activeStaff.find((e) => e.name === addSigner);
    setSubmittingAction('addSign');
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: 'addSign',
        comment,
        targetUserId: emp?.id || resolveCanonicalUserId(emp?.username, emp?.id),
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
    const emp = activeStaff.find((e) => e.name === forwardUser);
    setSubmittingAction('forward');
    try {
      await workflowApi.actOnTask(task.id, {
        version: task.version,
        action: 'forwardRead',
        comment,
        targetUserId: emp?.id || resolveCanonicalUserId(emp?.username, emp?.id),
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
      allowFullscreen={!isMobile}
      bodyClassName="!px-3.5 !py-3.5 overscroll-contain [overflow-wrap:anywhere] sm:!px-6 sm:!py-5"
      headerExtra={
        task ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleCopyDocLink()}
              className="oa-icon-key"
              title={onWorkflowList ? '复制链接' : '复制单号'}
              aria-label={onWorkflowList ? '复制链接' : '复制单号'}
            >
              <Copy className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="oa-icon-key !hidden md:!inline-flex"
              title="打印"
              aria-label="打印"
            >
              <Printer className="h-4 w-4" />
            </button>
          </div>
        ) : undefined
      }
      footer={
        API_MODE === 'remote' && (detailFailed || !hydratedTask || hydratedTask.id !== task?.id) ? (
          <div role="status" className="flex w-full items-center justify-end gap-2 text-xs text-slate-600">
            {detailFailed ? (
              <>
                <span>流程详情加载失败</span>
                <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => setRetry((n) => n + 1)}>
                  重试
                </button>
              </>
            ) : (
              <div className="flex w-full items-center justify-between gap-3">
                <span className="oa-skeleton h-8 flex-1 rounded-lg" />
                <div className="flex items-center gap-2">
                  <span className="oa-skeleton h-8 w-16 rounded-lg" />
                  <span className="oa-skeleton h-8 w-20 rounded-lg" />
                </div>
              </div>
            )}
          </div>
        ) : task && isPending ? (
          <div className="flex max-h-[55dvh] w-full flex-col gap-2 overflow-y-auto overscroll-contain px-0.5 py-0.5 sm:gap-2.5">
            {/* 二级指派面板（转办 / 加签 / 退回节点），空间连续平滑展开 */}
            <AnimatePresence initial={false}>
              {activePanel !== 'none' && activePanel !== 'forward' && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="shrink-0 overflow-hidden"
                >
                  <div
                    className={`flex flex-col gap-2 rounded-lg border px-3 py-2.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2.5 sm:py-2 ${
                      activePanel === 'reject'
                        ? 'border-rose-200 bg-rose-50/70'
                        : 'border-[#C7D8FE] bg-[#EEF3FF]/70'
                    }`}
                  >
                    <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
                      <div className="flex items-center justify-between gap-2">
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
                        <button
                          type="button"
                          aria-label="收起操作面板"
                          disabled={isBusy}
                          onClick={() => setActivePanel('none')}
                          className="rounded-md p-2 text-slate-500 hover:bg-white hover:text-slate-700 sm:hidden"
                          title="收起"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {activePanel === 'transfer' && (
                        <Select
                          size={isMobile ? 'middle' : 'small'}
                          aria-label="转办接收人"
                          disabled={isBusy}
                          showSearch
                          className="w-full sm:min-w-[240px] sm:max-w-xs sm:flex-1"
                          value={transferTo || undefined}
                          onChange={(val) => setTransferTo(val)}
                          placeholder="搜索接收人姓名或部门"
                          optionFilterProp="searchText"
                          options={employeeOptions}
                          optionRender={renderEmployeeOption}
                        />
                      )}

                      {activePanel === 'addSign' && (
                        <Select
                          size={isMobile ? 'middle' : 'small'}
                          aria-label="加签会签人"
                          disabled={isBusy}
                          showSearch
                          className="w-full sm:min-w-[240px] sm:max-w-xs sm:flex-1"
                          value={addSigner || undefined}
                          onChange={(val) => setAddSigner(val)}
                          placeholder="搜索加签人姓名或岗位"
                          optionFilterProp="searchText"
                          options={employeeOptions}
                          optionRender={renderEmployeeOption}
                        />
                      )}

                      {activePanel === 'reject' && (
                        <Select
                          size={isMobile ? 'middle' : 'small'}
                          className="w-full sm:min-w-[220px] sm:max-w-xs sm:flex-1"
                          aria-label="退回至节点"
                          disabled={isBusy}
                          value={rejectNode || undefined}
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
                          className="oa-btn-primary h-9 flex-1 px-3 text-xs sm:h-7 sm:flex-none"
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
                          className="oa-btn-primary h-9 flex-1 px-3 text-xs sm:h-7 sm:flex-none"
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
                          className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-lg bg-[#DC2626] px-3 text-xs font-medium text-white transition hover:bg-[#B91C1C] disabled:opacity-50 sm:h-7 sm:flex-none"
                        >
                          {submittingAction === 'reject' && <Loader2 className="h-3 w-3 animate-spin" />}
                          确认退回
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="收起操作面板"
                        disabled={isBusy}
                        onClick={() => setActivePanel('none')}
                        className="hidden rounded-md p-2 text-slate-500 hover:bg-white hover:text-slate-700 sm:inline-flex"
                        title="收起"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 快捷审批常用语胶囊（手机端单行横滑真遮罩渐隐，大屏自动换排） */}
            <div className="oa-scroll-fade-r sm:oa-scroll-fade-none no-scrollbar shrink-0 -mx-1 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-1 pr-7 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pr-0">
              {QUICK_COMMENTS.map((phrase) => {
                const active = comment === phrase;
                return (
                  <button
                    key={phrase}
                    type="button"
                    aria-pressed={active}
                    disabled={isBusy}
                    onClick={() => setComment(active ? '' : phrase)}
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[7px] border px-2.5 py-1 text-[11px] font-medium transition active:scale-[0.98] ${
                      active
                        ? 'border-[#93B4FD] bg-gradient-to-r from-[#EFF6FF] to-[#EEF2FF] text-[#1D46B8] shadow-[inset_0_1px_0_#fff]'
                        : 'border-[#D8E0EB] bg-white text-slate-600 hover:border-[#93B4FD] hover:bg-[#F5F8FF] hover:text-[#1D46B8]'
                    }`}
                  >
                    {active && <Check className="h-3 w-3 shrink-0 text-[#2356D8]" />}
                    <span>{phrase}</span>
                  </button>
                );
              })}
            </div>

            {/* 意见输入框与主次分层动作栏 */}
            {isMobile ? (
              <div className="space-y-2">
                <input
                  aria-label="审批意见"
                  readOnly={isBusy}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="填写审批意见（选填）"
                  className="oa-input h-9 w-full py-1.5 text-xs"
                />
                {/* 手机端主次分层：更多（上滑菜单）+ 核心双动作（退回 / 同意），严禁 5 键挤成两行 */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-haspopup="dialog"
                    aria-expanded={moreMenuOpen}
                    onClick={() => setMoreMenuOpen(true)}
                    className="oa-btn-ghost h-10 shrink-0 px-3 text-xs"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                    <span>更多</span>
                    {(sealStamped || activePanel === 'addSign' || activePanel === 'transfer') && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-expanded={activePanel === 'reject'}
                    onClick={() => togglePanel('reject')}
                    className={`oa-btn-reject h-10 flex-1 text-xs ${activePanel === 'reject' ? 'is-on' : ''}`}
                  >
                    <DuoReturnRibbonIcon className="h-3.5 w-3.5" />
                    退回
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerCeremonialApprove()}
                    disabled={isBusy || activePanel !== 'none'}
                    className="oa-btn-approve h-10 flex-[1.35] px-4 text-xs"
                  >
                    {submittingAction === 'approve' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <DuoApproveSealIcon className="h-3.5 w-3.5" />
                    )}
                    {submittingAction === 'approve' ? '提交中' : '同意'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <input
                  aria-label="审批意见"
                  readOnly={isBusy}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  onKeyDown={(e) => {
                    if (!e.nativeEvent.isComposing && !e.repeat && (e.ctrlKey || e.metaKey) && e.key === 'Enter' && activePanel === 'none' && !isBusy) {
                      e.preventDefault();
                      void triggerCeremonialApprove();
                    }
                  }}
                  placeholder="填写审批意见（选填，Ctrl+Enter 同意）"
                  className="oa-input min-w-[220px] flex-1 py-1.5 text-xs"
                />
                <div className="flex flex-wrap items-center gap-2">
                  {API_MODE !== 'remote' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={sealStamped}
                      onClick={() => setSealStamped((v) => !v)}
                      className={`oa-btn-seal h-8 text-xs ${sealStamped ? 'is-stamped' : ''}`}
                    >
                      <span className="oa-btn-chop">
                        <DuoChopSealIcon className="h-3 w-3" />
                      </span>
                      {sealStamped ? '已落章' : '盖章'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-expanded={activePanel === 'addSign'}
                    onClick={() => togglePanel('addSign')}
                    className={`oa-btn-addsign h-8 text-xs ${activePanel === 'addSign' ? 'is-on' : ''}`}
                  >
                    <DuoAddSignerIcon className="h-3.5 w-3.5" />
                    加签
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-expanded={activePanel === 'transfer'}
                    onClick={() => togglePanel('transfer')}
                    className={`oa-btn-transfer h-8 text-xs ${activePanel === 'transfer' ? 'is-on' : ''}`}
                  >
                    <DuoPaperJetIcon className="h-3.5 w-3.5" />
                    转办
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-expanded={activePanel === 'reject'}
                    onClick={() => togglePanel('reject')}
                    className={`oa-btn-reject h-8 text-xs ${activePanel === 'reject' ? 'is-on' : ''}`}
                  >
                    <DuoReturnRibbonIcon className="h-3.5 w-3.5" />
                    退回
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerCeremonialApprove()}
                    disabled={isBusy || activePanel !== 'none'}
                    className="oa-btn-approve h-8 px-4 text-xs"
                  >
                    {submittingAction === 'approve' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <DuoApproveSealIcon className="h-3.5 w-3.5" />
                    )}
                    {submittingAction === 'approve' ? '提交中' : '同意'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : task ? (
          <div className="flex max-h-[55dvh] w-full flex-col gap-2 overflow-y-auto overscroll-contain px-0.5 py-0.5">
            <AnimatePresence initial={false}>
              {activePanel === 'forward' && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="shrink-0 overflow-hidden"
                >
                  <div className="flex flex-col gap-2 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/70 px-3 py-2.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:py-2">
                    <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#1D46B8]">传阅给</span>
                        <button
                          type="button"
                          aria-label="收起操作面板"
                          disabled={isBusy}
                          onClick={() => setActivePanel('none')}
                          className="rounded-md p-2 text-slate-500 hover:bg-white hover:text-slate-700 sm:hidden"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <Select
                        aria-label="传阅接收人"
                        disabled={isBusy}
                        size={isMobile ? 'middle' : 'small'}
                        showSearch
                        className="w-full sm:min-w-[220px] sm:max-w-xs sm:flex-1"
                        value={forwardUser || undefined}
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
                        className="oa-btn-primary h-9 flex-1 px-3 text-xs sm:h-7 sm:flex-none"
                      >
                        {submittingAction === 'forward' && <Loader2 className="h-3 w-3 animate-spin" />}
                        确认传阅
                      </button>
                      <button
                        type="button"
                        aria-label="收起操作面板"
                        disabled={isBusy}
                        onClick={() => setActivePanel('none')}
                        className="hidden rounded-md p-2 text-slate-500 hover:bg-white hover:text-slate-700 sm:inline-flex"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {isMobile ? (
              <div className="flex items-center gap-2">
                {(task.isUnread || (canManageInstance && task.workflowStatus === '进行中')) && (
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-haspopup="dialog"
                    aria-expanded={moreMenuOpen}
                    onClick={() => setMoreMenuOpen(true)}
                    className="oa-btn-ghost h-10 shrink-0 px-3 text-xs"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                    <span>更多</span>
                  </button>
                )}
                {task.isUnread ? (
                  <>
                    <button type="button" onClick={resetAndClose} className="oa-btn-ghost h-10 px-4 text-xs">
                      关闭
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleMarkSingleRead()}
                      className="oa-btn-brand h-10 flex-1 text-xs"
                    >
                      {submittingAction === 'read' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      标记已阅
                    </button>
                  </>
                ) : canManageInstance && task.workflowStatus === '进行中' ? (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSimpleAction('urge')}
                      className="oa-btn-urge h-10 flex-1 text-xs"
                    >
                      {submittingAction === 'urge' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <DuoGoldBellIcon className="h-3.5 w-3.5" />
                      )}
                      催办
                    </button>
                    <button type="button" onClick={resetAndClose} className="oa-btn-ghost h-10 px-4 text-xs">
                      关闭
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-expanded={activePanel === 'forward'}
                      onClick={() => togglePanel('forward')}
                      className="oa-btn-transfer h-10 flex-1 text-xs"
                    >
                      <DuoPaperJetIcon className="h-3.5 w-3.5" />
                      二次传阅
                    </button>
                    <button type="button" onClick={resetAndClose} className="oa-btn-ghost h-10 px-5 text-xs">
                      关闭
                    </button>
                  </>
                )}
              </div>
            ) : (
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
                    aria-expanded={activePanel === 'forward'}
                    onClick={() => togglePanel('forward')}
                    className="oa-btn-transfer h-8 px-3 text-xs"
                  >
                    <DuoPaperJetIcon className="h-3.5 w-3.5" />
                    二次传阅
                  </button>
                  {canManageInstance && task.workflowStatus === '进行中' && (
                    <>
                      {(user?.isAdmin || (API_MODE !== 'remote' && user?.personaId === 'director')) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSimpleAction('forceComplete')}
                          className="oa-btn-approve h-8 px-3 text-xs"
                        >
                          {submittingAction === 'forceComplete' ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <DuoApproveSealIcon className="h-3.5 w-3.5" />
                          )}
                          终审放行
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSimpleAction('urge')}
                        className="oa-btn-urge h-8 px-3 text-xs"
                      >
                        {submittingAction === 'urge' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <DuoGoldBellIcon className="h-3.5 w-3.5" />
                        )}
                        催办
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSimpleAction('withdraw')}
                        className="oa-btn-withdraw h-8 px-3 text-xs"
                      >
                        <DuoRecallArcIcon className="h-3.5 w-3.5" />
                        撤回
                      </button>
                    </>
                  )}
                  <button type="button" onClick={resetAndClose} className="oa-btn-ghost py-1 text-xs">
                    关闭
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : null
      }
    >
      {task && (
        <div className="relative space-y-3.5 sm:space-y-4">
          {/* 关键时刻的克制仪式感：审批通过与电子落章动态确认层（全视口居中比例完美） */}
          <AnimatePresence>
            {approvingOverlay && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                role="status" className="fixed inset-0 z-[80] flex items-center justify-center bg-white/85 px-6 backdrop-blur-sm"
              >
                <motion.div
                  initial={{ scale: 0.86, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  className="flex max-w-[260px] flex-col items-center gap-3 text-center"
                >
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-[#0F8A5F] text-white shadow-[0_10px_28px_-6px_rgba(15,138,95,0.45)] sm:h-[72px] sm:w-[72px]">
                    <Check className="h-8 w-8 stroke-[2.5] sm:h-9 sm:w-9" />
                    {sealStamped && (
                      <motion.span
                        initial={{ scale: 1.6, opacity: 0, rotate: -26 }}
                        animate={{ scale: 1, opacity: 1, rotate: -14 }}
                        transition={{ type: 'spring', stiffness: 380, damping: 20, delay: 0.08 }}
                        className="absolute -bottom-2 -right-3 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#DC2626] bg-rose-50 text-[#DC2626] shadow-sm"
                      >
                        <ShieldCheck className="h-4 w-4" />
                      </motion.span>
                    )}
                  </div>
                  <div className="text-base font-semibold text-slate-900">
                    {sealStamped ? '已落章并同意' : '已同意'}
                  </div>
                  <div className="text-xs text-slate-400">正在流转至下一节点</div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 单据核心摘要浮卡（手机端扁平无套盒、零重复徽标，释放首屏空间给表单/价格面板/流程图） */}
          <div className="relative rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-5">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4">
              <div className={`min-w-0 flex-1 ${sealStamped ? 'pr-[72px] sm:pr-0' : ''}`}>
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">

                  {task.isOverdue && (
                    <SlaBadge tone="overdue" label="已超时" value={task.stayDuration} compact />
                  )}
                  <span className="rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {task.category}
                  </span>
                </div>
                <h3 className="mt-1.5 text-[15px] font-bold leading-snug tracking-tight text-slate-900 [text-wrap:balance] sm:mt-2 sm:text-[17px]">
                  {task.title}
                </h3>
              </div>
              {task.summaryAmount !== undefined && (
                <div className="flex w-full shrink-0 items-center justify-between rounded-lg bg-[#EEF3FF]/60 px-3 py-1.5 sm:block sm:w-auto sm:rounded-xl sm:border sm:border-[#C7D8FE]/70 sm:bg-[#EEF3FF]/50 sm:px-4 sm:py-2 sm:text-right">
                  <div className="text-[11px] font-medium text-[#1D46B8]">单据含税金额</div>
                  <div className="tabular-nums text-[17px] font-bold text-[#2356D8] sm:mt-0.5 sm:text-xl">
                    ¥{task.summaryAmount.toLocaleString('zh-CN')}
                  </div>
                </div>
              )}
            </div>

            {/* 手机端无边框极细分割 2×2 元数据网格（告别 4 个嵌套小卡片） */}
            <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#EDF2F7] pt-2.5 text-xs sm:hidden">
              <div className="min-w-0">
                <div className="text-[10.5px] text-slate-400">当前节点</div>
                <div className="mt-0.5 break-words font-semibold text-slate-800">{task.currentNode}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[10.5px] text-slate-400">当前处理人</div>
                <div className="mt-0.5 break-words font-semibold text-slate-800">{task.assignee}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[10.5px] text-slate-400">节点停留时间</div>
                <div
                  className={`mt-0.5 inline-flex max-w-full items-center gap-1 font-semibold tabular-nums ${
                    task.isOverdue ? 'text-[#DC2626]' : 'text-slate-800'
                  }`}
                >
                  <Clock className="h-3 w-3 shrink-0" />
                  <span className="truncate">{task.stayDuration}</span>
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10.5px] text-slate-400">接收时间</div>
                <div className="mt-0.5 break-words font-medium tabular-nums text-slate-600">{task.receivedAt}</div>
              </div>
            </div>

            {/* 平板与桌面端键值网格 */}
            <DrawerKvGrid
              cols={4}
              className="mt-4 hidden sm:grid"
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
                      <Clock className="h-3 w-3 shrink-0" />
                      <span className="truncate">{task.stayDuration}</span>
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
                  className="pointer-events-none absolute right-3 top-2.5 flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-[#DC2626]/80 bg-rose-50/85 text-[#DC2626] shadow-xs sm:right-40 sm:top-4 sm:h-20 sm:w-20 sm:bg-rose-50/30"
                >
                  <ShieldCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  <span className="text-[8px] font-bold tracking-wider sm:text-[9px]">电子业务章</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 空间连续页签与主体内容浮卡（细分割线 + SegmentedTabs，零容器套容器） */}
          <DrawerSection noPadding>
            <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 sm:px-5">
              <div className="no-scrollbar w-full overflow-x-auto sm:w-auto">
                <SegmentedTabs
                  layoutId="wf-detail-main-tab"
                  value={mainTab}
                  onChange={(val) => setMainTab(val as typeof mainTab)}
                  className="grid w-full grid-cols-3 !flex-nowrap sm:inline-flex sm:w-max [&>button]:justify-center"
                  options={[
                    { value: 'form', label: '申请表单' },
                    { value: 'track', label: '流程跟踪图' },
                    { value: 'logs', label: '审批记录', count: safeLogs.length },
                  ]}
                />
              </div>
              {task.dueDate && task.dueDate !== '-' && (
                <span className="hidden shrink-0 text-[11px] tabular-nums text-slate-400 sm:inline">
                  截止时间 {task.dueDate}
                </span>
              )}
            </div>

            <div className="p-3.5 sm:p-5">
              <AnimatePresence mode="wait" initial={false}>
              {mainTab === 'form' && (
                <motion.div
                  key="wf-tab-form"
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-6"
                >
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

                      {/* 子清单切换（手机端单行横滑，设备清单卡片化） */}
                      <div className="border-t border-[#EDF2F7] pt-4 sm:pt-5">
                        <div className="no-scrollbar -mx-1 mb-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                          {[
                            { id: 'purchase', label: `设备清单 (${safeContractItems.length})` },
                            { id: 'credit', label: `账期计划 (${safePaymentPlan.length})` },
                            { id: 'invoice', label: '开票与毛利' },
                            { id: 'delivery', label: `附件 (${safeAttachments.length})` },
                          ].map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              aria-pressed={subTab === st.id}
                              onClick={(event) => {
                                setSubTab(st.id as typeof subTab);
                                event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                              }}
                              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition sm:py-1 ${
                                subTab === st.id
                                  ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                  : 'text-slate-500 hover:bg-[#F3F6FA] hover:text-slate-900'
                              }`}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>

                        {subTab === 'purchase' && !safeContractItems.length && (
                          <div className="py-6 text-center text-xs text-slate-500">暂无设备明细</div>
                        )}
                        {subTab === 'purchase' && safeContractItems.length > 0 && (
                          <>
                            {/* 手机端设备清单卡片流 */}
                            <div className="divide-y divide-[#EDF2F7] border-y border-[#EDF2F7] md:hidden">
                              {safeContractItems.map((item) => (
                                <div key={item.id} className="space-y-2 py-3">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {isKnownVendor(item.brand) ? (
                                          <VendorLogo brand={item.brand} size="xs" showName />
                                        ) : (
                                          <StatusBadge value={item.brand} />
                                        )}
                                        <span className="font-mono text-[10.5px] text-slate-400">
                                          {item.model}
                                        </span>
                                      </div>
                                      <div className="mt-1 text-xs font-semibold leading-snug text-slate-900">
                                        {item.productName}
                                      </div>
                                      {item.spec && (
                                        <div className="mt-0.5 text-[11px] text-slate-400">{item.spec}</div>
                                      )}
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] tabular-nums">
                                    <div>
                                      <div className="text-[10px] text-slate-400">数量</div>
                                      <div className="font-semibold text-slate-700">
                                        {item.qty} {item.unit}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-[10px] text-slate-400">含税单价</div>
                                      <div className="font-medium text-slate-700">
                                        ¥{item.unitPrice.toLocaleString()}
                                      </div>
                                    </div>
                                    <div className="text-right">
                                      <div className="text-[10px] text-slate-400">含税小计</div>
                                      <div className="font-bold text-slate-900">
                                        ¥{(item.qty * item.unitPrice).toLocaleString()}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              ))}
                              <div className="flex items-center justify-between py-2.5 text-xs">
                                <span className="font-medium text-slate-500">含税合计</span>
                                <span className="text-sm font-bold tabular-nums text-[#2356D8]">
                                  ¥{equipmentTotal.toLocaleString('zh-CN')}
                                </span>
                              </div>
                            </div>

                            {/* 平板与桌面端设备清单表 */}
                            <div className="hidden overflow-x-auto border-y border-[#EDF2F7] md:block">
                              <table className="oa-table min-w-[640px] text-xs">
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
                                        {isKnownVendor(item.brand) ? (
                                          <VendorLogo brand={item.brand} size="xs" showName />
                                        ) : (
                                          <StatusBadge value={item.brand} />
                                        )}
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
                          </>
                        )}

                        {subTab === 'credit' && (
                          <div className="divide-y divide-[#EDF2F7] text-xs">
                            {safePaymentPlan.length === 0 ? (
                              <div className="py-6 text-center text-xs text-slate-400">暂无账期计划</div>
                            ) : safePaymentPlan.map((plan) => (
                              <div
                                key={plan.stage}
                                className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                              >
                                <div className="min-w-0">
                                  <div className="font-medium text-slate-900">{plan.stage}</div>
                                  <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                                    到期日 {plan.dueDate} · {plan.ratio}
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-4 sm:justify-end">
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
                            {safeAttachments.length === 0 ? (
                              <div className="py-6 text-center text-xs text-slate-400">暂无合同附件</div>
                            ) : safeAttachments.map((att) => (
                              <div key={att.name} className="flex items-center justify-between gap-2 py-2.5">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  <span title={att.name} className="truncate font-medium text-slate-800">{att.name}</span>
                                  <span className="shrink-0 text-[11px] text-slate-400">{att.size}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachment(att)}
                                  className="min-h-9 shrink-0 rounded-lg px-2 font-medium text-[#2356D8] hover:bg-[#EEF3FF]"
                                >
                                  查看摘要
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-x-8 gap-y-2.5 text-xs sm:grid-cols-3 sm:gap-y-3">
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
                            <div key={index} className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-5">
                              <dt className="break-words text-slate-500">{label}</dt>
                              <dd className="whitespace-pre-wrap font-medium tabular-nums text-slate-800 sm:text-right">{value}</dd>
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
                </motion.div>
              )}

              {mainTab === 'track' && (
                <motion.div
                  key="wf-tab-track"
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                >
                  {safeNodes.length > 0 ? (
                    <WorkflowFlowchart nodes={safeNodes} logs={safeLogs} />
                  ) : detailLoading ? (
                    <div className="space-y-3 py-4">
                      {[1, 2, 3].map((step) => (
                        <div key={step} className="flex items-center gap-3">
                          <span className="oa-skeleton h-7 w-7 shrink-0 rounded-full" />
                          <div className="flex-1 space-y-1.5">
                            <span className="oa-skeleton block h-3.5 w-36 rounded" />
                            <span className="oa-skeleton block h-3 w-52 rounded" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-10 text-center text-xs text-slate-400">暂无流程节点信息</div>
                  )}
                </motion.div>
              )}

              {mainTab === 'logs' && (
                <motion.div
                  key="wf-tab-logs"
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-4"
                >
                  {detailLoading && safeLogs.length === 0 ? (
                    <div className="space-y-4 py-2">
                      {[1, 2, 3].map((row) => (
                        <div key={row} className="flex items-start gap-3">
                          <span className="oa-skeleton h-6 w-6 shrink-0 rounded-full" />
                          <div className="flex-1 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="oa-skeleton h-3.5 w-40 rounded" />
                              <span className="oa-skeleton h-3 w-24 rounded" />
                            </div>
                            <span className="oa-skeleton block h-3 w-4/5 rounded" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : safeLogs.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">暂无审批记录</div>
                  ) : (
                    <div className="relative space-y-4 pl-5 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-[#DCE3EE]">
                      {safeLogs.map((log) => {
                        const act = String(log.action || '');
                        const dotCls =
                          act.includes('同意') || act.includes('通过') || act.includes('归档') || act.includes('放行')
                            ? 'bg-[#0F8A5F]'
                            : act.includes('驳回') || act.includes('退回') || act.includes('作废')
                            ? 'bg-[#DC2626]'
                            : act.includes('催办') || act.includes('撤回')
                            ? 'bg-[#D97706]'
                            : 'bg-[#2356D8]';
                        return (
                          <div key={log.id} className="relative text-xs">
                            <span
                              className={`absolute -left-[20px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(15,23,42,0.08)] ${dotCls}`}
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <AvatarChip name={log.operator} size="sm" />
                                <span className="font-semibold text-slate-900">{log.operator}</span>
                                <span className="text-slate-400">{log.nodeName}</span>
                                <StatusBadge value={log.action} />
                              </div>
                              <span className="tabular-nums text-[11px] text-slate-400">{log.timestamp}</span>
                            </div>
                            {log.comment && (
                              <p className="mt-1.5 border-l-2 border-[#DCE4F0] pl-2.5 leading-relaxed text-slate-600">
                                {log.comment}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              )}
              </AnimatePresence>
            </div>
          </DrawerSection>
        </div>
      )}

      {/* 附件在线预览弹窗 */}
      <Modal
        open={Boolean(previewAttachment)}
        onClose={() => setPreviewAttachment(null)}
        title="附件摘要"
        subtitle={previewAttachment?.size}
        maxWidthClass="max-w-xl"
        footer={
          previewAttachment ? (
            <button
              type="button"
              disabled={!canDownloadFile}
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
                pushToast('已下载摘要', 'success');
              }}
              className={canDownloadFile ? 'oa-btn-brand text-xs' : 'oa-btn-ghost cursor-not-allowed text-xs opacity-60'}
            >
              <Download className="h-3.5 w-3.5" />
              {canDownloadFile ? '下载摘要' : '无下载权限'}
            </button>
          ) : null
        }
      >
        {previewAttachment && contract && (
          <div className="space-y-3 text-xs [overflow-wrap:anywhere]">
            <p className="text-sm font-semibold text-slate-900">{previewAttachment.name}</p>
            <div className="flex items-center gap-2 border-b border-[#EDF2F7] pb-2.5 text-slate-800">
              <FileText className="h-4 w-4 text-[#2356D8]" />
              <span className="font-semibold">{contract.projectName}</span>
            </div>
            <div className="grid grid-cols-1 gap-2 text-slate-600 sm:grid-cols-2 sm:gap-2.5">
              <div>签约客户：{contract.customerName}</div>
              <div>含税总额：<span className="tabular-nums">¥{equipmentTotal.toLocaleString('zh-CN')}</span></div>
              <div>付款周期：{contract.paymentCycle}</div>
              <div>服务到期：<span className="tabular-nums">{contract.serviceEndDate}</span></div>
            </div>
            <div className="border-t border-[#EDF2F7] pt-2.5 leading-relaxed text-slate-600">
              {contract.contractRemark}
            </div>
          </div>
        )}
      </Modal>

      {/* 手机端次要审批操作上滑菜单（Portal 渲染，确保覆盖抽屉顶层且具备空间连续性） */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isMobile && moreMenuOpen && task && (
              <div ref={menuRef} className="fixed inset-0 z-[75] flex items-end justify-center">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  onClick={() => setMoreMenuOpen(false)}
                  className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
                />
                <motion.div
                  role="dialog"
                  tabIndex={-1}
                aria-modal="true"
                  aria-label="更多操作"
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 440, damping: 38 }}
                  className="relative z-10 max-h-[86dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border-t border-[#DCE3EE] bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-16px_40px_rgba(15,23,42,0.16)]"
                >
                  <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-slate-200" />
                  <div className="mb-2 flex items-center justify-between px-1">
                    <span className="text-[13.5px] font-semibold text-slate-900">更多操作</span>
                    <button
                      type="button"
                      onClick={() => setMoreMenuOpen(false)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      aria-label="关闭菜单"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#FAFBFD]">
                    {isPending ? (
                      <>
                        {API_MODE !== 'remote' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setSealStamped((v) => !v);
                              setMoreMenuOpen(false);
                            }}
                            className="flex min-h-[54px] w-full items-center justify-between gap-3 bg-white px-3.5 py-2.5 text-left transition active:bg-[#F3F6FA]"
                          >
                            <div className="flex items-center gap-3">
                              <span className="oa-btn-chop">
                                <DuoChopSealIcon className="h-3 w-3" />
                              </span>
                              <div>
                                <div className="text-[13px] font-semibold text-slate-900">
                                  {sealStamped ? '取消电子落章' : '加盖电子业务章'}
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {sealStamped ? '当前单据已落章' : '同意审批时同步展示电子印章'}
                                </div>
                              </div>
                            </div>
                            {sealStamped && (
                              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#BE123C]">
                                已落章
                              </span>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-expanded={activePanel === 'addSign'}
                          onClick={() => togglePanel('addSign')}
                          className="flex min-h-[54px] w-full items-center gap-3 bg-white px-3.5 py-2.5 text-left transition active:bg-[#F3F6FA]"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#4338CA]">
                            <UserPlus className="h-4 w-4" />
                          </span>
                          <div>
                            <div className="text-[13px] font-semibold text-slate-900">加签会签</div>
                            <div className="text-[11px] text-slate-400">增加协同审批人会签核对</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-expanded={activePanel === 'transfer'}
                          onClick={() => togglePanel('transfer')}
                          className="flex min-h-[54px] w-full items-center gap-3 bg-white px-3.5 py-2.5 text-left transition active:bg-[#F3F6FA]"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E8F8FD] text-[#0B5874]">
                            <DuoPaperJetIcon className="h-4 w-4" />
                          </span>
                          <div>
                            <div className="text-[13px] font-semibold text-slate-900">转办他人</div>
                            <div className="text-[11px] text-slate-400">将当前审批任务移交同事处理</div>
                          </div>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-expanded={activePanel === 'forward'}
                          onClick={() => togglePanel('forward')}
                          className="flex min-h-[48px] w-full items-center gap-3 bg-white px-3.5 py-2.5 text-left transition active:bg-[#F3F6FA]"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E8F8FD] text-[#0B5874]">
                            <DuoPaperJetIcon className="h-4 w-4" />
                          </span>
                          <div>
                            <div className="text-[13px] font-semibold text-slate-900">二次传阅</div>
                            <div className="text-[11px] text-slate-400">抄送相关同事知悉审批进展</div>
                          </div>
                        </button>
                        {canManageInstance && task.workflowStatus === '进行中' && (
                          <>
                            {(user?.isAdmin || (API_MODE !== 'remote' && user?.personaId === 'director')) && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  void handleSimpleAction('forceComplete');
                                }}
                                className="flex min-h-[48px] w-full items-center gap-3 bg-white px-3.5 py-2.5 text-left transition active:bg-[#F3F6FA]"
                              >
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[#0F8A5F]">
                                  <DuoApproveSealIcon className="h-4 w-4" />
                                </span>
                                <div>
                                  <div className="text-[13px] font-semibold text-slate-900">终审放行</div>
                                  <div className="text-[11px] text-slate-400">特批直接归档生效</div>
                                </div>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setMoreMenuOpen(false);
                                void handleSimpleAction('withdraw');
                              }}
                              className="flex min-h-[48px] w-full items-center gap-3 bg-white px-3.5 py-2.5 text-left transition active:bg-[#F3F6FA]"
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-[#C2410C]">
                                <DuoRecallArcIcon className="h-4 w-4" />
                              </span>
                              <div>
                                <div className="text-[13px] font-semibold text-slate-900">撤回流程</div>
                                <div className="text-[11px] text-slate-400">收回当前审批单并终止流转</div>
                              </div>
                            </button>
                          </>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        void handleCopyDocLink();
                      }}
                      className="flex min-h-[54px] w-full items-center gap-3 bg-white px-3.5 py-2.5 text-left transition active:bg-[#F3F6FA]"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F3F6FA] text-slate-600">
                        <Copy className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="text-[13px] font-semibold text-slate-800">复制单据链接</div>
                        <div className="text-[11px] text-slate-400">复制当前流程访问地址分享同事</div>
                      </div>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen(false)}
                    className="oa-btn-ghost mt-3 h-10 w-full text-xs"
                  >
                    取消
                  </button>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </Drawer>
  );
};
