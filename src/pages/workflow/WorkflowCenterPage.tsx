import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { getTodayStr } from '@/utils/date';
import { DatePicker, Select } from 'antd';
import {
  AlertTriangle,
  CheckCheck,
  Clock,
  FileCheck2,
  Filter,
  GitPullRequestArrow,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import { BRAND_CONFIG } from '@/config/brand';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { API_MODE } from '@/services/http';
import {
  WORKFLOW_MUTATED_EVENT,
  detectDelegationCycle,
  generateIdempotencyKey,
  notifyWorkflowMutated,
  resolveCanonicalUserId,
  sanitizeOfficialTemplates,
  workflowApi,
  type WorkflowViewMode,
} from '@/services/api/workflow.api';
import type { WorkflowDelegation, WorkflowTaskItem } from '@/types/oa';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Modal } from '@/components/common/Modal';
import {
  EmptyState,
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import {
  AmountCell,
  CodeChip,
  DensityToggle,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  rowPadY,
  type SortState,
  type TableDensity,
} from '@/components/ui/TableKit';

export type { WorkflowViewMode };

interface WorkflowCenterPageProps {
  mode: WorkflowViewMode;
}

type RangePickerValue = React.ComponentProps<typeof DatePicker.RangePicker>['value'];

const VIEW_TITLE: Record<WorkflowViewMode, string> = {
  todo: '我的待办',
  unread: '我的待阅',
  finished: '我的已办',
  read: '我的已阅',
  mine: '我的流程',
  delegation: '流程委托',
  'query-instance': '流程实例查询',
  'query-task': '任务查询',
};

const KPI_COUNT_LABEL: Record<WorkflowViewMode, string> = {
  todo: '当前我的待办',
  unread: '当前我的待阅',
  finished: '当前我的已办',
  read: '当前我的已阅',
  mine: '当前我的流程',
  delegation: '生效委托规则',
  'query-instance': '流程实例总数',
  'query-task': '任务记录总数',
};

const EMPTY_LIST_TITLE: Record<WorkflowViewMode, string> = {
  todo: '暂无待办流程',
  unread: '暂无待阅流程',
  finished: '暂无已办流程',
  read: '暂无已阅流程',
  mine: '暂无发起的流程',
  delegation: '暂无委托规则',
  'query-instance': '暂无流程实例',
  'query-task': '暂无任务记录',
};

const ACTIVE_EMPLOYEES = ORG_EMPLOYEES.filter((emp) => emp.status === '在职');

function shortDept(dept: string): string {
  return dept.split('（')[0].split('/')[0].trim();
}

function formatWorkflowAmountMetric(amount: number): { value: string; unit: string } {
  const safeAmount = Math.round(amount * 100) / 100;
  if (safeAmount >= 10000) {
    return {
      value: `¥${(safeAmount / 10000).toLocaleString('zh-CN', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })}`,
      unit: '万元',
    };
  }
  return {
    value: `¥${safeAmount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`,
    unit: '元',
  };
}

export const WorkflowCenterPage: React.FC<WorkflowCenterPageProps> = ({ mode }) => {
  const navigate = useNavigate();
  const {
    tasks,
    delegations,
    openTaskDetail,
    markUnreadAsRead,
    batchApproveTasks,
    urgeTask,
    withdrawTask,
    hasPermission,
    addDelegation,
    deleteDelegation,
    isFeatureEnabled,
    pushToast,
    user,
  } = useOAStore();

  const currentUserName = user?.name || '向望俊';
  const canBatchApprove = hasPermission('workflow:batchApprove');
  const showSelectionCol = mode === 'unread' || (mode === 'todo' && canBatchApprove);

  const [subFilter, setSubFilter] = useState('全部');
  const [keyword, setKeyword] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [filterTemplate, setFilterTemplate] = useState('');
  const [filterInitiator, setFilterInitiator] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // 远程模式同步快照与加载状态
  const [remoteSnapshot, setRemoteSnapshot] = useState<{
    mode: WorkflowViewMode;
    items: WorkflowTaskItem[];
  } | null>(null);
  const [remoteDelegations, setRemoteDelegations] = useState<WorkflowDelegation[] | null>(null);
  const latestRequest = useRef(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const skipNextMutatedRef = useRef(false);

  // 批量处理与防连点状态
  const [batchBusy, setBatchBusy] = useState<'approve' | 'transfer' | 'read' | null>(null);
  const [batchTransferOpen, setBatchTransferOpen] = useState(false);
  const [batchTransferTo, setBatchTransferTo] = useState<string>(API_MODE === 'remote' ? '' : '周明辉');
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  // 流程委托筛选与新建弹窗状态
  const [delStatusFilter, setDelStatusFilter] = useState('全部');
  const [delKeyword, setDelKeyword] = useState('');
  const [delModalOpen, setDelModalOpen] = useState(false);
  const [delDelegatee, setDelDelegatee] = useState<string | undefined>(undefined);
  const [delType, setDelType] = useState<WorkflowDelegation['type']>('指定模板委托');
  const [delDateRange, setDelDateRange] = useState<RangePickerValue>(null);
  const [delStart, setDelStart] = useState('');
  const [delEnd, setDelEnd] = useState('');
  const [delScopeCodes, setDelScopeCodes] = useState<string[]>([]);
  const delegationRequest = useRef<{ payload: string; key: string } | null>(null);
  const [delSaving, setDelSaving] = useState(false);

  // 切换 8 大视图时自动复位筛选与勾选状态，并同步准确页面标题
  useEffect(() => {
    setSubFilter('全部');
    setKeyword('');
    setFilterTemplate('');
    setFilterInitiator('');
    setSelectedIds([]);
    setDelModalOpen(false);
    setPage(1);
    setBatchTransferOpen(false);
    const title = `${VIEW_TITLE[mode]} · ${BRAND_CONFIG.shortName}`;
    document.title = title;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) document.title = title;
    });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const syncRemoteView = useCallback(
    async (silent = true) => {
      if (API_MODE !== 'remote') {
        if (!silent) {
          setRefreshing(true);
          window.setTimeout(() => {
            setRefreshing(false);
            pushToast('列表已刷新', 'info');
          }, 220);
        }
        return;
      }
      const requestId = ++latestRequest.current;
      setRefreshing(true);
      setLoadFailed(false);
      try {
        if (mode === 'delegation') {
          const list = await workflowApi.listDelegations(delegations);
          if (requestId !== latestRequest.current) return;
          setRemoteDelegations(list);
        } else {
          const res = await workflowApi.listTasks(
            mode,
            { page: 1, pageSize: 200 },
            { localTasks: tasks, currentUserName }
          );
          const items = [...res.items];
          for (let next = 2; items.length < res.meta.total; next++) {
            if (requestId !== latestRequest.current) return;
            const more = await workflowApi.listTasks(mode, { page: next, pageSize: 200 });
            if (!more.items.length) break;
            items.push(...more.items);
          }
          if (requestId !== latestRequest.current) return;
          setRemoteSnapshot({ mode, items: Array.from(new Map(items.map((item) => [item.id, item])).values()) });
          setSelectedIds([]);
        }
        if (!silent) pushToast('数据已同步', 'info');
      } catch {
        if (requestId !== latestRequest.current) return;
        setRemoteSnapshot(null);
        setRemoteDelegations(null);
        setSelectedIds([]);
        setLoadFailed(true);
      } finally {
        if (requestId === latestRequest.current) setRefreshing(false);
      }
    },
    [mode, delegations, tasks, currentUserName, pushToast]
  );

  const emitWorkflowMutated = useCallback((skipSelfRefresh: boolean) => {
    if (skipSelfRefresh) {
      skipNextMutatedRef.current = true;
    }
    notifyWorkflowMutated();
  }, []);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    void syncRemoteView(true);
    const onMutated = () => {
      if (skipNextMutatedRef.current) {
        skipNextMutatedRef.current = false;
        return;
      }
      void syncRemoteView(true);
    };
    window.addEventListener(WORKFLOW_MUTATED_EVENT, onMutated);
    return () => {
      latestRequest.current++;
      window.removeEventListener(WORKFLOW_MUTATED_EVENT, onMutated);
    };
  }, [mode, syncRemoteView]);

  const effectiveTasks =
    API_MODE === 'remote'
      ? remoteSnapshot && remoteSnapshot.mode === mode
        ? remoteSnapshot.items
        : []
      : tasks;
  const effectiveDelegations =
    API_MODE === 'remote' ? remoteDelegations || [] : delegations;

  const officialTemplates = useMemo(
    () => sanitizeOfficialTemplates(WORKFLOW_TEMPLATES, isFeatureEnabled),
    [isFeatureEnabled]
  );

  const employeeOptions = useMemo(
    () =>
      ACTIVE_EMPLOYEES.map((emp) => ({
        value: emp.name,
        label: emp.name,
        userId: resolveCanonicalUserId(emp.username, emp.id),
        dept: shortDept(emp.dept),
        title: emp.title,
        role: emp.role,
        disabled: emp.name === currentUserName,
        searchText: `${emp.name} ${emp.username} ${emp.dept} ${emp.title} ${emp.role}`,
      })),
    [currentUserName]
  );

  const groupedTemplateOptions = useMemo(() => {
    const groups = new Map<string, { label: string; value: string; searchText: string }[]>();
    for (const tpl of officialTemplates) {
      const list = groups.get(tpl.category) || [];
      list.push({
        label: tpl.name,
        value: tpl.code,
        searchText: `${tpl.name} ${tpl.category} ${tpl.subCategory || ''} ${tpl.code}`,
      });
      groups.set(tpl.category, list);
    }
    return Array.from(groups.entries()).map(([label, options]) => ({
      label,
      options,
    }));
  }, [officialTemplates]);

  const baseTasks = useMemo(() => {
    switch (mode) {
      case 'todo':
        return effectiveTasks.filter((t) => !t.isUnread && !t.isRead && t.result === '待处理');
      case 'unread':
        return effectiveTasks.filter((t) => t.isUnread);
      case 'finished':
        return effectiveTasks.filter((t) => !t.isUnread && !t.isRead && t.result !== '待处理');
      case 'read':
        return effectiveTasks.filter((t) => t.isRead);
      case 'mine':
        return effectiveTasks.filter((t) => t.isMyInitiated || t.initiator === currentUserName);
      case 'query-instance':
      case 'query-task':
        return effectiveTasks;
      default:
        return [];
    }
  }, [effectiveTasks, mode, currentUserName]);

  const tabOptions = useMemo(() => {
    if (mode === 'todo') {
      return [
        { value: '全部', label: '全部', count: baseTasks.length },
        { value: '系统转办', label: '系统转办', count: baseTasks.filter((t) => t.source === '系统转办').length },
        { value: '已超时', label: '已超时', count: baseTasks.filter((t) => t.isOverdue).length },
      ];
    }
    if (mode === 'mine') {
      return ['全部', '进行中', '已完成', '已作废'].map((st) => ({
        value: st,
        label: st,
        count: st === '全部' ? baseTasks.length : baseTasks.filter((t) => t.workflowStatus === st).length,
      }));
    }
    if (mode === 'query-instance') {
      return ['全部', '进行中', '已完成', '已作废', '流程异常'].map((st) => ({
        value: st,
        label: st,
        count: st === '全部' ? baseTasks.length : baseTasks.filter((t) => t.workflowStatus === st).length,
      }));
    }
    if (mode === 'query-task') {
      return ['全部', '未打开', '处理中', '已完成', '被取消'].map((st) => ({
        value: st,
        label: st,
        count: st === '全部' ? baseTasks.length : baseTasks.filter((t) => t.taskState === st).length,
      }));
    }
    return [];
  }, [mode, baseTasks]);

  const filteredTasks = useMemo(() => {
    const list = baseTasks.filter((t) => {
      if (subFilter !== '全部') {
        if (mode === 'todo') {
          if (subFilter === '系统转办' && t.source !== '系统转办') return false;
          if (subFilter === '已超时' && !t.isOverdue) return false;
        } else if (mode === 'mine' || mode === 'query-instance') {
          if (t.workflowStatus !== subFilter) return false;
        } else if (mode === 'query-task') {
          if (t.taskState !== subFilter) return false;
        }
      }
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        const hit =
          t.title.toLowerCase().includes(kw) ||
          t.docNo.toLowerCase().includes(kw) ||
          t.templateName.toLowerCase().includes(kw) ||
          t.initiator.toLowerCase().includes(kw) ||
          (t.customerName || '').toLowerCase().includes(kw);
        if (!hit) return false;
      }
      if (filterTemplate && t.templateName !== filterTemplate) return false;
      if (filterInitiator && t.initiator !== filterInitiator) return false;
      return true;
    });
    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      if (key === 'amount') {
        const av = a.summaryAmount || 0;
        const bv = b.summaryAmount || 0;
        return dir === 'asc' ? av - bv : bv - av;
      }
      const av = String(a[key as keyof typeof a] ?? '');
      const bv = String(b[key as keyof typeof b] ?? '');
      return dir === 'asc' ? av.localeCompare(bv, 'zh-CN') : bv.localeCompare(av, 'zh-CN');
    });
  }, [baseTasks, subFilter, mode, keyword, filterTemplate, filterInitiator, sortState]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedTasks = useMemo(
    () => filteredTasks.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredTasks, safePage, pageSize]
  );
  const cellPy = rowPadY(density);

  const templatesInData = useMemo(
    () => Array.from(new Set(effectiveTasks.map((t) => t.templateName))),
    [effectiveTasks]
  );

  const initiatorsInData = useMemo(
    () => Array.from(new Set(effectiveTasks.map((t) => t.initiator))),
    [effectiveTasks]
  );

  const summary = useMemo(() => {
    const overdueCount = filteredTasks.filter((t) => t.isOverdue).length;
    const totalAmount = filteredTasks.reduce((sum, t) => sum + (t.summaryAmount || 0), 0);
    const baseTotalAmount = baseTasks.reduce((sum, t) => sum + (t.summaryAmount || 0), 0);
    const doneCount = filteredTasks.filter((t) => t.workflowStatus === '已完成' || t.result === '同意').length;
    const selectedAmount = filteredTasks
      .filter((t) => selectedIds.includes(t.id))
      .reduce((sum, t) => sum + (t.summaryAmount || 0), 0);
    return { overdueCount, totalAmount, baseTotalAmount, doneCount, selectedAmount };
  }, [baseTasks, filteredTasks, selectedIds]);

  useEffect(() => {
    setSelectedIds([]);
    setBatchTransferOpen(false);
  }, [subFilter, filterTemplate, filterInitiator, keyword]);

  const activeAdvancedCount = (filterTemplate ? 1 : 0) + (filterInitiator ? 1 : 0);

  // 实时循环委托校验
  const cycleCheck = useMemo(() => {
    if (!delDelegatee) return { hasCycle: false };
    return detectDelegationCycle(currentUserName, delDelegatee, effectiveDelegations, {
      startDate: delStart || undefined,
      endDate: delEnd || undefined,
    });
  }, [currentUserName, delDelegatee, effectiveDelegations, delStart, delEnd]);

  const delegationStatus = (rule: WorkflowDelegation) =>
    rule.status === '生效中' && rule.startDate > getTodayStr() ? '未生效' : rule.status;

  const filteredDelegations = useMemo(() => {
    return effectiveDelegations.filter((d) => {
      if (delStatusFilter !== '全部' && delegationStatus(d) !== delStatusFilter) return false;
      if (delKeyword.trim()) {
        const kw = delKeyword.trim().toLowerCase();
        const hit =
          d.delegator.toLowerCase().includes(kw) ||
          d.delegatee.toLowerCase().includes(kw) ||
          d.type.toLowerCase().includes(kw) ||
          d.scope.toLowerCase().includes(kw);
        if (!hit) return false;
      }
      return true;
    });
  }, [effectiveDelegations, delStatusFilter, delKeyword]);

  const openNewDelegationModal = () => {
    const fallbackDelegatee =
      ACTIVE_EMPLOYEES.find((e) => e.name !== currentUserName && e.name === '周明辉')?.name ||
      ACTIVE_EMPLOYEES.find((e) => e.name !== currentUserName)?.name;
    delegationRequest.current = null;
    setDelDelegatee(API_MODE === 'remote' ? undefined : fallbackDelegatee);
    setDelType('指定模板委托');
    setDelDateRange(null);
    setDelStart('');
    setDelEnd('');
    setDelScopeCodes(['wf_expense', 'wf_sales_contract', 'wf_purchase_contract']);
    setDelModalOpen(true);
  };

  const handleCreateDelegation = async () => {
    if (delSaving) return;
    if (!delDelegatee) {
      pushToast('请选择受托人', 'warning');
      return;
    }
    if (!delStart || !delEnd) {
      pushToast('请选择委托有效期', 'warning');
      return;
    }
    if (delType === '指定模板委托' && !delScopeCodes.length) {
      pushToast('请选择适用流程', 'warning');
      return;
    }
    if (cycleCheck.hasCycle) {
      pushToast(cycleCheck.reason || '检测到循环委托，无法保存', 'warning');
      return;
    }
    const targetEmp = ACTIVE_EMPLOYEES.find((e) => e.name === delDelegatee);
    const scopeNames = delScopeCodes.map(
      (code) => officialTemplates.find((t) => t.code === code)?.name || code
    );
    const scopeText =
      delType === '全权代理委托' || scopeNames.length === 0
        ? '全部业务流程'
        : scopeNames.join('、');

    setDelSaving(true);
    try {
      const payload = {
        delegator: currentUserName,
        delegatorId: user?.id,
        delegatee: delDelegatee,
        delegateeId: resolveCanonicalUserId(targetEmp?.username, targetEmp?.id),
        type: delType,
        startDate: delStart,
        endDate: delEnd,
        scope: scopeText,
        templateCodes: delType === '全权代理委托' ? [] : delScopeCodes,
      };
      const serialized = JSON.stringify(payload);
      if (delegationRequest.current?.payload !== serialized) {
        delegationRequest.current = { payload: serialized, key: generateIdempotencyKey('del') };
      }
      const res = await workflowApi.createDelegation(
        { ...payload, idempotencyKey: delegationRequest.current.key },
        effectiveDelegations
      );
      if (API_MODE === 'remote') {
        setRemoteDelegations((prev) => [res.delegation, ...(prev || []).filter((d) => d.id !== res.delegation.id)]);
        emitWorkflowMutated(true);
        pushToast('已新增流程委托规则', 'success');
      } else {
        addDelegation({
          delegator: res.delegation.delegator,
          delegatee: res.delegation.delegatee,
          type: res.delegation.type,
          startDate: res.delegation.startDate,
          endDate: res.delegation.endDate,
          status: res.delegation.status,
          scope: res.delegation.scope,
        });
      }
      setDelModalOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存委托失败', 'error');
    } finally {
      setDelSaving(false);
    }
  };

  const handleDeleteDelegation = async (id: string) => {
    if (rowBusyId) return;
    setRowBusyId(id);
    try {
      await workflowApi.deleteDelegation(id);
      if (API_MODE === 'remote') {
        setRemoteDelegations((prev) => (prev || []).filter((d) => d.id !== id));
        emitWorkflowMutated(true);
        pushToast('已删除委托规则', 'info');
      } else {
        deleteDelegation(id);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setRowBusyId(null);
    }
  };

  const handleBatchApprove = async () => {
    if (!selectedIds.length || batchBusy) return;
    if (selectedIds.length > 100) {
      pushToast('每次最多处理 100 条，请分批选择', 'warning');
      return;
    }
    setBatchBusy('approve');
    try {
      await workflowApi.batchApprove(selectedIds, '同意，按流程执行', {
        action: 'approve',
        idempotencyKey: generateIdempotencyKey('batch-ok'),
      });
      if (API_MODE === 'remote') {
        await syncRemoteView(true);
        emitWorkflowMutated(true);
        pushToast(`已批量同意 ${selectedIds.length} 条待办`, 'success');
      } else {
        batchApproveTasks(selectedIds, '同意');
        emitWorkflowMutated(false);
      }
      setSelectedIds([]);
      setBatchTransferOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '批量审批失败', 'error');
    } finally {
      setBatchBusy(null);
    }
  };

  const handleBatchTransfer = async () => {
    if (!selectedIds.length || !batchTransferTo || batchBusy) return;
    if (selectedIds.length > 100) {
      pushToast('每次最多处理 100 条，请分批选择', 'warning');
      return;
    }
    const emp = ACTIVE_EMPLOYEES.find((e) => e.name === batchTransferTo);
    setBatchBusy('transfer');
    try {
      await workflowApi.batchApprove(selectedIds, `批量转办给 ${batchTransferTo}`, {
        action: 'transfer',
        targetUserId: resolveCanonicalUserId(emp?.username, emp?.id),
        targetUserName: batchTransferTo,
        idempotencyKey: generateIdempotencyKey('batch-tr'),
      });
      if (API_MODE === 'remote') {
        await syncRemoteView(true);
        emitWorkflowMutated(true);
        pushToast(`已批量转办 ${selectedIds.length} 条待办给 ${batchTransferTo}`, 'success');
      } else {
        batchApproveTasks(selectedIds, '转办', batchTransferTo);
        emitWorkflowMutated(false);
      }
      setSelectedIds([]);
      setBatchTransferOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '批量转办失败', 'error');
    } finally {
      setBatchBusy(null);
    }
  };

  const handleBatchRead = async (ids: string[]) => {
    if (!ids.length || batchBusy) return;
    if (ids.length > 100) {
      pushToast('每次最多处理 100 条，请分批选择', 'warning');
      return;
    }
    setBatchBusy('read');
    try {
      await workflowApi.batchMarkRead(ids, generateIdempotencyKey('batch-read'));
      if (API_MODE === 'remote') {
        await syncRemoteView(true);
        emitWorkflowMutated(true);
        pushToast(`已将 ${ids.length} 条待阅标记为已阅`, 'success');
      } else {
        markUnreadAsRead(ids);
        emitWorkflowMutated(false);
      }
      setSelectedIds([]);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setBatchBusy(null);
    }
  };

  const handleUrge = async (taskId: string) => {
    if (rowBusyId) return;
    setRowBusyId(taskId);
    try {
      await workflowApi.actOnTask(taskId, {
        action: 'urge',
        version: effectiveTasks.find((item) => item.id === taskId)?.version,
        idempotencyKey: generateIdempotencyKey('urge'),
      });
      if (API_MODE === 'remote') {
        pushToast('已发送催办提醒', 'info');
      } else {
        urgeTask(taskId);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '催办失败', 'error');
    } finally {
      setRowBusyId(null);
    }
  };

  const handleWithdraw = async (taskId: string) => {
    if (rowBusyId) return;
    setRowBusyId(taskId);
    try {
      await workflowApi.actOnTask(taskId, {
        action: 'withdraw',
        version: effectiveTasks.find((item) => item.id === taskId)?.version,
        idempotencyKey: generateIdempotencyKey('withdraw'),
      });
      if (API_MODE === 'remote') {
        await syncRemoteView(true);
        emitWorkflowMutated(true);
        pushToast('已撤回流程', 'warning');
      } else {
        withdrawTask(taskId);
        emitWorkflowMutated(false);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '撤回失败', 'error');
    } finally {
      setRowBusyId(null);
    }
  };

  if (API_MODE === 'remote' && (mode === 'delegation' ? !remoteDelegations : remoteSnapshot?.mode !== mode)) {
    return (
      <PageShell>
        <EmptyState
          title={loadFailed ? '流程加载失败' : '加载中…'}
          action={loadFailed && (
            <button type="button" className="oa-btn-ghost" onClick={() => void syncRemoteView()}>
              重试
            </button>
          )}
        />
      </PageShell>
    );
  }

  // ==================== 流程委托视图 ====================
  if (mode === 'delegation') {
    const activeCount = effectiveDelegations.filter((d) => delegationStatus(d) === '生效中').length;
    const activeRatio = effectiveDelegations.length
      ? Math.round((activeCount / effectiveDelegations.length) * 100)
      : 0;

    return (
      <PageShell>
        <MetricBand cols={3}>
          <MetricTile
            label="委托规则总数"
            value={effectiveDelegations.length}
            unit="条"
            icon={<GitPullRequestArrow className="h-3.5 w-3.5" />}
            tone="brand"
          />
          <MetricTile
            label="生效中规则"
            value={activeCount}
            unit="条"
            icon={<FileCheck2 className="h-3.5 w-3.5" />}
            tone="emerald"
            highlight
            onClick={() => setDelStatusFilter((prev) => (prev === '生效中' ? '全部' : '生效中'))}
          />
          <MetricTile
            label="规则生效占比"
            value={`${activeRatio}%`}
            icon={<Clock className="h-3.5 w-3.5" />}
            tone="amber"
            progress={activeRatio}
          />
        </MetricBand>

        <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
          <SegmentedTabs
            layoutId="wf-del-status"
            value={delStatusFilter}
            onChange={setDelStatusFilter}
            options={[
              { value: '全部', label: '全部', count: effectiveDelegations.length },
              { value: '生效中', label: '生效中', count: activeCount },
              {
                value: '已到期',
                label: '已到期',
                count: effectiveDelegations.filter((d) => d.status === '已到期').length,
              },
            ]}
          />
          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput
              value={delKeyword}
              onChange={setDelKeyword}
              placeholder="搜索委托人、受托人或流程"
              widthClass="w-64"
            />
            <button
              type="button"
              onClick={() => void syncRemoteView(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8]"
              title="刷新"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={openNewDelegationModal}
              className="oa-btn-primary h-8 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增委托
            </button>
          </div>
        </FilterToolbar>

        <DataTableCard>
          <div className="overflow-x-auto">
            <table className="oa-table min-w-[780px] text-[13px]">
              <thead>
                <tr>
                  <th className="pl-5 pr-3 py-2.5">委托人</th>
                  <th className="px-4 py-2.5">受托人</th>
                  <th className="px-4 py-2.5">委托类型</th>
                  <th className="px-4 py-2.5">委托有效期</th>
                  <th className="px-4 py-2.5">适用流程范围</th>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="pl-3 pr-5 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredDelegations.length === 0 ? (
                  <TableEmptyState
                    colSpan={7}
                    title="暂无委托规则"
                    onReset={
                      delStatusFilter !== '全部' || delKeyword
                        ? () => {
                            setDelStatusFilter('全部');
                            setDelKeyword('');
                          }
                        : undefined
                    }
                  />
                ) : (
                  filteredDelegations.map((d) => {
                    const emp = ACTIVE_EMPLOYEES.find((e) => e.name === d.delegatee);
                    const scopeTokens = (d.scope || '全部业务流程')
                      .split(/[、,，]/)
                      .map((s) => s.trim())
                      .filter(Boolean);
                    return (
                      <tr key={d.id} className="oa-row group">
                        <td className="pl-5 pr-3 py-3">
                          <AvatarChip name={d.delegator} showName />
                        </td>
                        <td className="px-4 py-3">
                          <div className="inline-flex items-center gap-2">
                            <AvatarChip name={d.delegatee} />
                            <div>
                              <div className="text-xs font-semibold text-[#1D46B8]">{d.delegatee}</div>
                              {emp && (
                                <div className="text-[11px] text-slate-400">
                                  {shortDept(emp.dept)} · {emp.title}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{d.type}</td>
                        <td className="px-4 py-3 text-xs tabular-nums text-slate-600">
                          {d.startDate} ~ {d.endDate}
                        </td>
                        <td className="max-w-[280px] px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            {scopeTokens.slice(0, 3).map((token) => (
                              <span
                                key={token}
                                className="inline-flex rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                              >
                                {token}
                              </span>
                            ))}
                            {scopeTokens.length > 3 && (
                              <span
                                title={scopeTokens.slice(3).join('、')}
                                className="inline-flex rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[11px] font-semibold text-[#1D46B8]"
                              >
                                +{scopeTokens.length - 3}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge value={delegationStatus(d)} />
                        </td>
                        <td className="pl-3 pr-5 py-3 text-right">
                          {(user?.isAdmin || d.delegator === currentUserName) && <ActionPill
                            disabled={!!rowBusyId}
                            variant="danger"
                            onClick={() => void handleDeleteDelegation(d.id)}
                          >
                            {rowBusyId === d.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Trash2 className="h-3 w-3" />
                            )}
                            删除
                          </ActionPill>}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={effectiveDelegations.length}
            filteredTotal={filteredDelegations.length}
            summaryMetrics={[
              {
                label: '生效中',
                value: `${activeCount} 条`,
                tone: 'emerald',
              },
            ]}
          />
        </DataTableCard>

        <Modal
          open={delModalOpen}
          onClose={() => !delSaving && setDelModalOpen(false)}
          title="新增流程委托"
          icon={<GitPullRequestArrow className="h-4 w-4" />}
          maxWidthClass="max-w-xl"
          footer={
            <>
              <button
                type="button"
                disabled={delSaving}
                onClick={() => setDelModalOpen(false)}
                className="oa-btn-ghost text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={delSaving || cycleCheck.hasCycle || !delDelegatee || !delStart || !delEnd ||
                  (delType === '指定模板委托' && !delScopeCodes.length)}
                onClick={() => void handleCreateDelegation()}
                className="oa-btn-primary text-xs"
              >
                {delSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                保存委托
              </button>
            </>
          }
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block font-medium text-slate-700">受托人 *</label>
                <Select
                  className="w-full"
                  showSearch
                  value={delDelegatee}
                  onChange={(val) => setDelDelegatee(val)}
                  placeholder="搜索姓名、部门或岗位"
                  optionFilterProp="searchText"
                  options={employeeOptions}
                  status={cycleCheck.hasCycle ? 'error' : undefined}
                  optionRender={(oriOption) => {
                    const data = oriOption.data as (typeof employeeOptions)[number];
                    return (
                      <div className="flex items-center justify-between gap-2 py-0.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <AvatarChip name={data.label} size="sm" />
                          <span className="truncate font-medium text-slate-900">{data.label}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] text-slate-600">
                            {data.dept}
                          </span>
                          <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                            {data.title}
                          </span>
                        </div>
                      </div>
                    );
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-700">委托类型 *</label>
                <Select
                  className="w-full"
                  value={delType}
                  onChange={(val) => setDelType(val)}
                  options={[
                    { value: '指定模板委托', label: '指定模板委托' },
                    { value: '流程审批委托', label: '流程审批委托' },
                    { value: '全权代理委托', label: '全权代理委托' },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-700">委托有效期 *</label>
              <DatePicker.RangePicker
                className="w-full"
                format="YYYY-MM-DD"
                placeholder={['开始日期', '结束日期']}
                value={delDateRange}
                onChange={(dates, dateStrings) => {
                  setDelDateRange(dates);
                  setDelStart(dateStrings[0] || '');
                  setDelEnd(dateStrings[1] || '');
                }}
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-700">适用流程范围</label>
              {delType === '全权代理委托' ? (
                <div className="flex h-[34px] items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-slate-500">
                  全部业务流程（全权代理生效期间覆盖所有审批流）
                </div>
              ) : (
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  className="w-full"
                  maxTagCount="responsive"
                  placeholder={delType === '指定模板委托' ? '请选择适用流程' : '留空表示全部流程'}
                  optionFilterProp="searchText"
                  value={delScopeCodes}
                  onChange={(vals) => setDelScopeCodes(vals)}
                  options={groupedTemplateOptions}
                />
              )}
            </div>

            <AnimatePresence>
              {cycleCheck.hasCycle && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-[#BE123C]"
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                  <div>
                    <div className="font-semibold">委托关系冲突</div>
                    <div className="mt-0.5 leading-relaxed">{cycleCheck.reason}</div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </Modal>
      </PageShell>
    );
  }

  // ==================== 其余 7 大任务/实例视图 ====================
  const overdueRatio = filteredTasks.length
    ? Math.round((summary.overdueCount / filteredTasks.length) * 100)
    : 0;
  const showAmountMetric = summary.baseTotalAmount > 0 || summary.totalAmount > 0;
  const amountMetric = formatWorkflowAmountMetric(summary.totalAmount);
  const hasActiveFilters = Boolean(
    subFilter !== '全部' || keyword.trim() || filterTemplate || filterInitiator
  );

  return (
    <PageShell>
      {/* 流程概览指标带 */}
      <MetricBand cols={3}>
        <MetricTile
          label={KPI_COUNT_LABEL[mode]}
          value={filteredTasks.length}
          unit={`共 ${baseTasks.length} 条`}
          icon={<GitPullRequestArrow className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label={showAmountMetric ? '涉及审批金额' : '已办结 / 通过'}
          value={showAmountMetric ? amountMetric.value : summary.doneCount}
          unit={showAmountMetric ? amountMetric.unit : '条'}
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
          highlight
        />
        <MetricTile
          label={mode === 'todo' ? '超期提醒单据' : '筛选覆盖占比'}
          value={
            mode === 'todo'
              ? summary.overdueCount
              : `${baseTasks.length ? Math.round((filteredTasks.length / baseTasks.length) * 100) : 0}%`
          }
          unit={mode === 'todo' ? '项需优先处理' : undefined}
          icon={mode === 'todo' ? <AlertTriangle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
          tone={mode === 'todo' ? (summary.overdueCount > 0 ? 'rose' : 'emerald') : 'brand'}
          progress={
            mode === 'todo'
              ? overdueRatio
              : baseTasks.length
              ? Math.round((filteredTasks.length / baseTasks.length) * 100)
              : 0
          }
          onClick={
            mode === 'todo' && summary.overdueCount > 0
              ? () => {
                  setSubFilter((prev) => (prev === '已超时' ? '全部' : '已超时'));
                  setPage(1);
                }
              : undefined
          }
        />
      </MetricBand>

      {/* 单行筛选与主行动工具条 */}
      <FilterToolbar className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {tabOptions.length > 0 ? (
              <SegmentedTabs
                layoutId={`wf-subtab-${mode}`}
                value={subFilter}
                onChange={(v) => {
                  setSubFilter(v);
                  setPage(1);
                }}
                options={tabOptions}
              />
            ) : (
              <span className="text-xs font-medium tabular-nums text-slate-500">
                共 {filteredTasks.length} 条{VIEW_TITLE[mode]}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={(v) => {
                setKeyword(v);
                setPage(1);
              }}
              placeholder="搜索标题、单号、客户或发起人"
              widthClass="w-64 sm:w-72"
            />
            <DensityToggle value={density} onChange={setDensity} />
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                showAdvanced || activeAdvancedCount > 0
                  ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm'
                  : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-700 hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
              }`}
            >
              <Filter className="h-3 w-3" />
              筛选
              {activeAdvancedCount > 0 && (
                <span className="rounded-full bg-white/20 px-1.5 text-[10.5px] font-semibold tabular-nums">
                  {activeAdvancedCount}
                </span>
              )}
            </button>
            {mode === 'unread' && filteredTasks.length > 0 && selectedIds.length === 0 && (
              <button
                type="button"
                disabled={batchBusy !== null}
                onClick={() => void handleBatchRead(filteredTasks.map((t) => t.id))}
                className="oa-btn-ghost h-8 text-xs"
              >
                {batchBusy === 'read' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5" />
                )}
                全部已阅
              </button>
            )}
            <button
              type="button"
              onClick={() => void syncRemoteView(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8]"
              title="刷新"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => navigate('/workflow-center/start-workflow')}
              className="oa-btn-primary h-8 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              发起流程
            </button>
          </div>
        </div>

        {(filterTemplate || filterInitiator) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {filterTemplate && (
              <span className="ax-filter-chip">
                <span className="text-[#2356D8]/70">模板:</span>
                <span>{filterTemplate}</span>
                <button
                  type="button"
                  onClick={() => setFilterTemplate('')}
                  className="rounded-full p-0.5 text-[#2356D8]/70 hover:bg-[#2356D8]/10 hover:text-[#2356D8]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {filterInitiator && (
              <span className="ax-filter-chip">
                <span className="text-[#2356D8]/70">发起人:</span>
                <span>{filterInitiator}</span>
                <button
                  type="button"
                  onClick={() => setFilterInitiator('')}
                  className="rounded-full p-0.5 text-[#2356D8]/70 hover:bg-[#2356D8]/10 hover:text-[#2356D8]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>
        )}
      </FilterToolbar>

      {/* 按需展开的二级折叠筛选 */}
      <AnimatePresence initial={false}>
        {showAdvanced && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-b border-[#E2E8F0] bg-[#F3F6FA]/70"
          >
            <div className="grid grid-cols-1 gap-3 px-4 py-3 sm:grid-cols-3 lg:px-6">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">流程模板</label>
                <Select
                  allowClear
                  showSearch
                  size="small"
                  className="w-full"
                  placeholder="全部模板"
                  value={filterTemplate || undefined}
                  onChange={(v) => {
                    setFilterTemplate(v || '');
                    setPage(1);
                  }}
                  options={templatesInData.map((name) => ({ value: name, label: name }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">发起人</label>
                <Select
                  allowClear
                  showSearch
                  size="small"
                  className="w-full"
                  placeholder="全部发起人"
                  value={filterInitiator || undefined}
                  onChange={(v) => {
                    setFilterInitiator(v || '');
                    setPage(1);
                  }}
                  options={initiatorsInData.map((name) => ({ value: name, label: name }))}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setFilterTemplate('');
                    setFilterInitiator('');
                    setKeyword('');
                    setSubFilter('全部');
                    setPage(1);
                  }}
                  className="oa-btn-ghost h-[30px] text-xs"
                >
                  重置筛选
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 主审批表格浮卡 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[900px] text-[13px]">
            <thead>
              <tr>
                {showSelectionCol && (
                  <th className="w-10 pl-5 pr-2 py-2.5">
                    <input
                      type="checkbox"
                      checked={pagedTasks.length > 0 && pagedTasks.every((t) => selectedIds.includes(t.id))}
                      onChange={() => {
                        const pageIds = pagedTasks.map((t) => t.id);
                        const allOnPage = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
                        setSelectedIds((prev) =>
                          allOnPage
                            ? prev.filter((id) => !pageIds.includes(id))
                            : Array.from(new Set([...prev, ...pageIds]))
                        );
                      }}
                      className="rounded border-[#CBD5E1]"
                    />
                  </th>
                )}
                <SortableTh
                  label="流程标题"
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className={showSelectionCol ? 'px-3' : 'pl-5 pr-3'}
                />
                <SortableTh
                  label="模板"
                  sortKey="templateName"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <SortableTh
                  label="单据号"
                  sortKey="docNo"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap px-3 py-2.5">
                  {mode === 'unread' || mode === 'read' ? '来源' : '当前节点'}
                </th>
                <th className="whitespace-nowrap px-3 py-2.5">
                  {mode === 'finished' ? '结果' : '时效 / 状态'}
                </th>
                <SortableTh
                  label="发起人"
                  sortKey="initiator"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {pagedTasks.length === 0 ? (
                <TableEmptyState
                  colSpan={showSelectionCol ? 8 : 7}
                  title={hasActiveFilters ? '暂无匹配流程' : EMPTY_LIST_TITLE[mode]}
                  onReset={
                    hasActiveFilters
                      ? () => {
                          setSubFilter('全部');
                          setKeyword('');
                          setFilterTemplate('');
                          setFilterInitiator('');
                          setPage(1);
                        }
                      : undefined
                  }
                />
              ) : (
                pagedTasks.map((task) => {
                  const highlightOverdue = mode === 'todo' && task.isOverdue;
                  const selected = selectedIds.includes(task.id);
                  return (
                    <tr
                      key={task.id}
                      onClick={() => openTaskDetail(task)}
                      className={`group cursor-pointer ${
                        selected ? 'oa-row-selected' : highlightOverdue ? 'oa-row-danger' : 'oa-row'
                      }`}
                    >
                      {showSelectionCol && (
                        <td className={`pl-5 pr-2 ${cellPy}`} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() =>
                              setSelectedIds((prev) =>
                                prev.includes(task.id)
                                  ? prev.filter((id) => id !== task.id)
                                  : [...prev, task.id]
                              )
                            }
                            className="rounded border-[#CBD5E1]"
                          />
                        </td>
                      )}
                      <td className={`max-w-[340px] ${showSelectionCol ? 'px-3' : 'pl-5 pr-3'} ${cellPy}`}>
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                            {task.title.replace(/POC(?:\s+POC)+/gi, 'POC')}
                          </span>
                          {mode === 'todo' && task.source === '系统转办' && (
                            <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                              转办
                            </span>
                          )}
                        </div>
                        {(task.summaryAmount !== undefined || task.customerName) && (
                          <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                            {task.summaryAmount !== undefined && (
                              <AmountCell value={task.summaryAmount} tone="brand" />
                            )}
                            {task.customerName && (
                              <span className="truncate text-slate-400">{task.customerName}</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy} text-xs text-slate-600`}>
                        {task.templateName}
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy}`}>
                        <CodeChip value={task.docNo} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy} text-xs text-slate-600`}>
                        {mode === 'unread' || mode === 'read' ? task.source || '传阅' : task.currentNode}
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy}`}>
                        {mode === 'finished' ? (
                          <StatusBadge value={task.result} />
                        ) : mode === 'mine' || mode === 'query-instance' ? (
                          <StatusBadge value={task.workflowStatus} />
                        ) : mode === 'query-task' ? (
                          <div className="flex items-center gap-1.5">
                            <StatusBadge value={task.taskState} />
                            {task.isOverdue && task.taskState !== '已完成' && (
                              <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#BE123C] ring-1 ring-inset ring-rose-200">
                                超时
                              </span>
                            )}
                          </div>
                        ) : task.isOverdue ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-inset ring-rose-200/90 tabular-nums">
                              <AlertTriangle className="h-3 w-3 shrink-0 text-[#DC2626]" />
                              已超时 · {task.stayDuration}
                            </span>
                            {task.dueDate && task.dueDate !== '-' && (
                              <div className="text-[10.5px] tabular-nums text-rose-500/80">
                                截止 {task.dueDate.slice(5)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 text-xs tabular-nums text-slate-600">
                              <Clock className="h-3 w-3 text-slate-400" />
                              {task.stayDuration}
                            </span>
                            {task.dueDate && task.dueDate !== '-' && (
                              <div className="text-[10.5px] tabular-nums text-slate-400">
                                截止 {task.dueDate.slice(5)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy}`}>
                        <div className="inline-flex items-center gap-2">
                          <AvatarChip name={task.initiator} />
                          <div>
                            <div className="text-xs font-medium text-slate-900">{task.initiator}</div>
                            <div className="text-[11px] text-slate-400">{task.initiatorOrg}</div>
                          </div>
                        </div>
                      </td>
                      <td
                        className={`whitespace-nowrap pl-3 pr-5 ${cellPy} text-right`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {mode === 'mine' && task.workflowStatus === '进行中' && (
                            <>
                              <ActionPill onClick={() => void handleUrge(task.id)}>催办</ActionPill>
                              <ActionPill variant="danger" onClick={() => void handleWithdraw(task.id)}>
                                撤回
                              </ActionPill>
                            </>
                          )}
                          <ActionPill onClick={() => openTaskDetail(task)}>
                            {mode === 'todo' ? '审批' : '查看'}
                          </ActionPill>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 空间连续的批量勾选底栏 */}
        <AnimatePresence initial={false}>
          {showSelectionCol && selectedIds.length > 0 && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden border-t border-[#C7D8FE] bg-[#EEF3FF]/90"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  <span className="font-semibold text-[#1D46B8]">
                    已勾选 {selectedIds.length} 项
                  </span>
                  {summary.selectedAmount > 0 && (
                    <span className="text-slate-600">
                      合计金额{' '}
                      <strong className="text-[#2356D8]">
                        ¥
                        {(Math.round(summary.selectedAmount * 100) / 100).toLocaleString('zh-CN', {
                          maximumFractionDigits: 2,
                        })}
                      </strong>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds([]);
                      setBatchTransferOpen(false);
                    }}
                    className="text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline"
                  >
                    取消勾选
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {mode === 'todo' && canBatchApprove && (
                    <>
                      {batchTransferOpen && (
                        <div className="flex items-center gap-1.5">
                          <Select
                            size="small"
                            showSearch
                            className="w-52"
                            value={batchTransferTo}
                            onChange={(val) => setBatchTransferTo(val)}
                            placeholder="选择转办接收人"
                            optionFilterProp="searchText"
                            options={employeeOptions}
                            optionRender={(oriOption) => {
                              const data = oriOption.data as (typeof employeeOptions)[number];
                              return (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-slate-900">{data.label}</span>
                                  <span className="text-[10.5px] text-slate-400">
                                    {data.dept} · {data.title}
                                  </span>
                                </div>
                              );
                            }}
                          />
                          <button
                            type="button"
                            disabled={batchBusy !== null || !batchTransferTo}
                            onClick={() => void handleBatchTransfer()}
                            className="oa-btn-primary h-[30px] px-3 text-xs"
                          >
                            {batchBusy === 'transfer' && <Loader2 className="h-3 w-3 animate-spin" />}
                            确认转办
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={batchBusy !== null}
                        onClick={() => setBatchTransferOpen((v) => !v)}
                        className="oa-btn-ghost h-[30px] px-3 text-xs"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {batchTransferOpen ? '收起转办' : '批量转办'}
                      </button>
                      <button
                        type="button"
                        disabled={batchBusy !== null}
                        onClick={() => void handleBatchApprove()}
                        className="oa-btn-primary h-[30px] px-3.5 text-xs"
                      >
                        {batchBusy === 'approve' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCheck className="h-3.5 w-3.5" />
                        )}
                        批量同意 ({selectedIds.length})
                      </button>
                    </>
                  )}
                  {mode === 'unread' && (
                    <button
                      type="button"
                      disabled={batchBusy !== null}
                      onClick={() => void handleBatchRead(selectedIds)}
                      className="oa-btn-primary h-[30px] px-3.5 text-xs"
                    >
                      {batchBusy === 'read' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCheck className="h-3.5 w-3.5" />
                      )}
                      批量标记已阅 ({selectedIds.length})
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <TableFooter
          total={baseTasks.length}
          filteredTotal={filteredTasks.length}
          selectedCount={selectedIds.length}
          summaryMetrics={[
            ...(summary.totalAmount > 0
              ? [
                  {
                    label: '涉及金额',
                    value: `¥${(Math.round(summary.totalAmount * 100) / 100).toLocaleString('zh-CN', {
                      maximumFractionDigits: 2,
                    })}`,
                    tone: 'brand' as const,
                  },
                ]
              : []),
            ...(mode === 'todo' && summary.overdueCount > 0
              ? [{ label: '超期提醒', value: `${summary.overdueCount} 项`, tone: 'rose' as const }]
              : []),
          ]}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
        />
      </DataTableCard>
    </PageShell>
  );
};
