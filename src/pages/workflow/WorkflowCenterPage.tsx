import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { getTodayStr } from '@/utils/date';
import { copyText } from '@/utils/copyText';
import { Select } from 'antd';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FileCheck2,
  GitPullRequestArrow,
  Loader2,
  Pencil,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useViewport } from '@/hooks/useViewport';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import { BRAND_CONFIG } from '@/config/brand';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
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
import { SlaBadge } from '@/components/common/VisualBadges';
import {
  DuoApproveSealIcon,
  DuoOrbitRefreshIcon,
  DuoPaperJetIcon,
  DuoPlusStarIcon,
  DuoSlidersIcon,
} from '@/components/common/ArtisanIcons';
import { Modal } from '@/components/common/Modal';
import {
  EmptyState,
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  FormattedMetricValue,
  MetricBand,
  MetricTile,
  PageShell,
  PageSkeleton,
  SearchPillInput,
  SegmentedTabs,
  STRIPE_TONE_BAR,
  STRIPE_TONE_CHIP,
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
  todo: '我的待办',
  unread: '我的待阅',
  finished: '我的已办',
  read: '我的已阅',
  mine: '我的流程',
  delegation: '生效委托',
  'query-instance': '流程实例',
  'query-task': '任务记录',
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

function shortDept(dept: string): string {
  return (dept || '').split('（')[0].split('/')[0].trim();
}

function formatWorkflowAmountMetric(amount: number): { value: string; unit: string } {
  const safeAmount = Math.round(amount * 100) / 100;
  if (safeAmount >= 10000) {
    return {
      value: `¥${(safeAmount / 10000).toLocaleString('zh-CN', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })}`,
      unit: '万',
    };
  }
  return {
    value: `¥${safeAmount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`,
    unit: '元',
  };
}

export const WorkflowCenterPage: React.FC<WorkflowCenterPageProps> = ({ mode }) => {
  const navigate = useNavigate();
  const { isMobile } = useViewport();
  const { staff: activeStaff } = useStaffDirectory(true);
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

  // 流程委托筛选与新建/编辑弹窗状态
  const [delStatusFilter, setDelStatusFilter] = useState('全部');
  const [delKeyword, setDelKeyword] = useState('');
  const [delModalOpen, setDelModalOpen] = useState(false);
  const [editingDelegationId, setEditingDelegationId] = useState<string | null>(null);
  const [mockDelegationEdits, setMockDelegationEdits] = useState<Record<string, WorkflowDelegation>>({});
  const [delDelegatee, setDelDelegatee] = useState<string | undefined>(undefined);
  const [delType, setDelType] = useState<WorkflowDelegation['type']>('指定模板委托');
  const [delStart, setDelStart] = useState('');
  const [delEnd, setDelEnd] = useState('');
  const [delScopeCodes, setDelScopeCodes] = useState<string[]>([]);
  const delegationRequest = useRef<{ payload: string; key: string } | null>(null);
  const [delSaving, setDelSaving] = useState(false);

  // 切换 8 大视图时自动复位筛选与勾选状态，并同步准确页面标题
  useEffect(() => {
    setShowAdvanced(false);
    setSortState(null);
    setDelStatusFilter('全部');
    setDelKeyword('');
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
        if (!silent) pushToast('已刷新', 'info');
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
    API_MODE === 'remote'
      ? remoteDelegations || []
      : delegations.map((d) => mockDelegationEdits[d.id] || d);

  const officialTemplates = useMemo(
    () => sanitizeOfficialTemplates(WORKFLOW_TEMPLATES, isFeatureEnabled),
    [isFeatureEnabled]
  );

  const employeeOptions = useMemo(
    () =>
      activeStaff.map((emp) => ({
        value: emp.name,
        label: emp.name,
        userId: emp.id || resolveCanonicalUserId(emp.username, emp.id),
        dept: shortDept(emp.deptName),
        title: emp.title,
        role: emp.roleName,
        disabled: emp.name === currentUserName,
        searchText: `${emp.name} ${emp.username} ${emp.deptName} ${emp.title} ${emp.roleName}`,
      })),
    [activeStaff, currentUserName]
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

  // 仅从当前用户在本视图可见的单据中定位分享链接。
  const location = useLocation();
  const openedLink = useRef<string | null>(null);
  useEffect(() => {
    if (!location.hash.startsWith('#workflow=') || openedLink.current === location.key) return;
    if (API_MODE === 'remote' && remoteSnapshot?.mode !== mode) return;
    const id = new URLSearchParams(location.hash.slice(1)).get('workflow');
    const linked = baseTasks.find((item) => item.id === id);
    openedLink.current = location.key;
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    if (linked) openTaskDetail(linked);
    else pushToast('当前列表中未找到这条流程', 'info');
  }, [baseTasks, location, mode, navigate, openTaskDetail, pushToast, remoteSnapshot]);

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

  const checkedOnPage = pagedTasks.filter((task) => selectedIds.includes(task.id)).length;
  const pageSelection = {
    checked: pagedTasks.length > 0 && checkedOnPage === pagedTasks.length,
    disabled: batchBusy !== null || !pagedTasks.length,
    ref: (element: HTMLInputElement | null) => {
      if (element) element.indeterminate = checkedOnPage > 0 && checkedOnPage < pagedTasks.length;
    },
    onChange: () => {
      const pageIds = pagedTasks.map((task) => task.id);
      setSelectedIds((prev) => checkedOnPage === pageIds.length
        ? prev.filter((id) => !pageIds.includes(id))
        : Array.from(new Set([...prev, ...pageIds]))
      );
    },
  };

  const copyDocNo = async (event: React.MouseEvent, docNo: string) => {
    event.stopPropagation();
    try {
      await copyText(docNo);
      pushToast(`已复制 ${docNo}`, 'info');
    } catch {
      pushToast('复制失败，请手动复制单号', 'error');
    }
  };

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
    const amountTaskCount = filteredTasks.filter((t) => (t.summaryAmount || 0) > 0).length;
    const baseTotalAmount = baseTasks.reduce((sum, t) => sum + (t.summaryAmount || 0), 0);
    const doneCount = filteredTasks.filter((t) => t.workflowStatus === '已完成' || t.result === '同意').length;
    const runningCount = filteredTasks.filter((t) => t.workflowStatus === '进行中').length;
    const activeTaskCount = filteredTasks.filter(
      (t) => t.taskState === '处理中' || t.taskState === '未打开'
    ).length;
    const selectedAmount = filteredTasks
      .filter((t) => selectedIds.includes(t.id))
      .reduce((sum, t) => sum + (t.summaryAmount || 0), 0);
    return {
      overdueCount,
      totalAmount,
      amountTaskCount,
      baseTotalAmount,
      doneCount,
      runningCount,
      activeTaskCount,
      selectedAmount,
    };
  }, [baseTasks, filteredTasks, selectedIds]);

  useEffect(() => {
    setSelectedIds([]);
    setBatchTransferOpen(false);
  }, [subFilter, filterTemplate, filterInitiator, keyword]);

  const activeAdvancedCount = (filterTemplate ? 1 : 0) + (filterInitiator ? 1 : 0);

  // 实时循环委托校验
  const cycleCheck = useMemo(() => {
    if (!delDelegatee) return { hasCycle: false };
    return detectDelegationCycle(
      currentUserName,
      delDelegatee,
      effectiveDelegations,
      {
        startDate: delStart || undefined,
        endDate: delEnd || undefined,
      },
      editingDelegationId || undefined
    );
  }, [currentUserName, delDelegatee, effectiveDelegations, delStart, delEnd, editingDelegationId]);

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
      activeStaff.find((e) => e.name !== currentUserName && e.name === '周明辉')?.name ||
      activeStaff.find((e) => e.name !== currentUserName)?.name;
    delegationRequest.current = null;
    setEditingDelegationId(null);
    setDelDelegatee(API_MODE === 'remote' ? undefined : fallbackDelegatee);
    setDelType('指定模板委托');
    setDelStart('');
    setDelEnd('');
    setDelScopeCodes(['wf_expense', 'wf_sales_contract', 'wf_purchase_contract']);
    setDelModalOpen(true);
  };

  const openEditDelegationModal = (rule: WorkflowDelegation) => {
    delegationRequest.current = null;
    setEditingDelegationId(rule.id);
    setDelDelegatee(rule.delegatee);
    setDelType(rule.type);
    setDelStart(rule.startDate || '');
    setDelEnd(rule.endDate || '');
    const tokens = (rule.scope || '')
      .split(/[、,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const matchedCodes =
      rule.type === '全权代理委托' || rule.scope === '全部业务流程'
        ? []
        : tokens
            .map((tok) => officialTemplates.find((t) => t.name === tok || t.code === tok)?.code)
            .filter((code): code is string => Boolean(code));
    setDelScopeCodes(matchedCodes);
    setDelModalOpen(true);
  };

  const handleSaveDelegation = async () => {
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
    const targetEmp = activeStaff.find((e) => e.name === delDelegatee);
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
        delegateeId: targetEmp?.id || resolveCanonicalUserId(targetEmp?.username, targetEmp?.id),
        type: delType,
        startDate: delStart,
        endDate: delEnd,
        scope: scopeText,
        templateCodes: delType === '全权代理委托' ? [] : delScopeCodes,
      };
      if (editingDelegationId) {
        const res = await workflowApi.updateWorkflowDelegation(
          editingDelegationId,
          payload,
          effectiveDelegations
        );
        if (API_MODE === 'remote') {
          setRemoteDelegations((prev) =>
            (prev || []).map((d) => (d.id === editingDelegationId ? res.delegation : d))
          );
          emitWorkflowMutated(true);
        } else {
          setMockDelegationEdits((prev) => ({ ...prev, [editingDelegationId]: res.delegation }));
        }
        pushToast('已更新流程委托规则', 'success');
        setDelModalOpen(false);
        setEditingDelegationId(null);
        return;
      }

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
    const emp = activeStaff.find((e) => e.name === batchTransferTo);
    setBatchBusy('transfer');
    try {
      await workflowApi.batchApprove(selectedIds, `批量转办给 ${batchTransferTo}`, {
        action: 'transfer',
        targetUserId: emp?.id || resolveCanonicalUserId(emp?.username, emp?.id),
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
        {loadFailed ? (
          <EmptyState
            icon={<GitPullRequestArrow className="h-5 w-5" />}
            title="流程加载失败"
            action={
              <button type="button" className="oa-btn-ghost" onClick={() => void syncRemoteView()}>
                重试
              </button>
            }
          />
        ) : (
          <PageSkeleton variant="table" />
        )}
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
        {/* 手机端紧凑 2 列 + 汇总条 KPI，平板/桌面复用标准 MetricBand */}
        <div className="px-3 pb-1.5 pt-2.5 sm:hidden">
          <div className="overflow-hidden rounded-xl border border-[#D8E1EE] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="-ml-px -mt-px grid grid-cols-2">
              <div className="min-w-0 border-l border-t border-[#E8EEF5] px-3 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${STRIPE_TONE_CHIP.brand}`}>
                    <GitPullRequestArrow className="h-3 w-3" />
                  </span>
                  <span className="truncate">委托规则总数</span>
                </div>
                <div className="mt-1.5 flex items-baseline gap-1 tabular-nums">
                  <span className="text-[19px] font-semibold leading-none text-slate-900">
                    <FormattedMetricValue value={effectiveDelegations.length} />
                  </span>
                  <span className="text-[11px] text-slate-400">条</span>
                </div>
              </div>
              <button
                type="button"
                aria-pressed={delStatusFilter === '生效中'}
                onClick={() => setDelStatusFilter((prev) => (prev === '生效中' ? '全部' : '生效中'))}
                className={`relative min-w-0 border-l border-t border-[#E8EEF5] px-3 py-2.5 text-left transition ${
                  delStatusFilter === '生效中' ? 'bg-emerald-50/70' : 'bg-white active:bg-[#F3F6FA]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-500">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${STRIPE_TONE_CHIP.emerald}`}>
                      <FileCheck2 className="h-3 w-3" />
                    </span>
                    <span className="truncate">生效中规则</span>
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline gap-1 tabular-nums">
                  <span
                    className={`text-[19px] font-semibold leading-none ${
                      delStatusFilter === '生效中' ? 'text-[#0F8A5F]' : 'text-slate-900'
                    }`}
                  >
                    <FormattedMetricValue value={activeCount} />
                  </span>
                  <span className="text-[11px] text-slate-400">条</span>
                </div>
              </button>
              <div className="relative col-span-2 flex items-center justify-between gap-2 border-l border-t border-[#E8EEF5] px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${STRIPE_TONE_CHIP.amber}`}>
                    <Clock className="h-3 w-3" />
                  </span>
                  <span>规则生效占比</span>
                </div>
                <span className="text-[15px] font-bold tabular-nums text-[#B45309]">{activeRatio}%</span>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#EDF2F7]">
                  <div
                    className={`h-full transition-[width] duration-500 ${STRIPE_TONE_BAR.amber}`}
                    style={{ width: `${activeRatio}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="hidden sm:block">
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
              active={delStatusFilter === '生效中'}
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
        </div>

        {/* 黄金双行工具条：手机端顶行搜索+刷新+新增，二行横滑状态切换 */}
        <FilterToolbar>
          <div className="flex flex-col gap-2 md:hidden">
            <div className="flex items-center gap-2">
              <SearchPillInput
                value={delKeyword}
                onChange={setDelKeyword}
                placeholder="搜索委托人、受托人或流程"
                widthClass="w-full h-9"
                className="min-w-0 flex-1"
              />
              <button
                type="button"
                disabled={refreshing}
                aria-busy={refreshing}
                onClick={() => void syncRemoteView(false)}
                className="oa-btn-refresh h-9 w-9 shrink-0 p-0"
                title="刷新"
              >
                <DuoOrbitRefreshIcon spinning={refreshing} className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="新增委托"
                onClick={openNewDelegationModal}
                className="oa-btn-create h-9 shrink-0 text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                <span>新增</span>
              </button>
            </div>
            <div className="no-scrollbar -mx-1 overflow-x-auto px-1">
              <SegmentedTabs
                layoutId="wf-del-status-mobile"
                value={delStatusFilter}
                onChange={setDelStatusFilter}
                className="!flex-nowrap w-max"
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
            </div>
          </div>

          <div className="hidden flex-wrap items-center justify-between gap-2.5 md:flex">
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
                widthClass="w-52 lg:w-64"
              />
              <button
                type="button"
                disabled={refreshing}
                aria-busy={refreshing}
                onClick={() => void syncRemoteView(false)}
                className="oa-btn-refresh h-8 w-8 p-0"
                title="刷新"
              >
                <DuoOrbitRefreshIcon spinning={refreshing} className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={openNewDelegationModal}
                className="oa-btn-create h-8 text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                新增委托
              </button>
            </div>
          </div>
        </FilterToolbar>

        {/* 手机端委托规则卡片流 */}
        <div className="space-y-2.5 px-3 py-3 md:hidden">
          {filteredDelegations.length === 0 ? (
            <div className="rounded-xl border border-[#DCE4F0] bg-white">
              <EmptyState
                title="暂无委托规则"
                action={
                  delStatusFilter !== '全部' || delKeyword ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDelStatusFilter('全部');
                        setDelKeyword('');
                      }}
                      className="oa-btn-ghost min-h-[36px] text-xs"
                    >
                      清空筛选条件
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            filteredDelegations.map((d) => {
              const emp = activeStaff.find((e) => e.name === d.delegatee);
              const scopeTokens = (d.scope || '全部业务流程')
                .split(/[、,，]/)
                .map((s) => s.trim())
                .filter(Boolean);
              const canDel = user?.isAdmin || d.delegator === currentUserName;
              return (
                <div
                  key={d.id}
                  className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.045)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <AvatarChip name={d.delegator} size="sm" />
                      <span className="text-xs font-semibold text-slate-800">{d.delegator}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                      <AvatarChip name={d.delegatee} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[#1D46B8]">{d.delegatee}</div>
                        {emp && (
                          <div className="truncate text-[10.5px] text-slate-400">
                            {shortDept(emp.deptName)} · {emp.title}
                          </div>
                        )}
                      </div>
                    </div>
                    <StatusBadge value={delegationStatus(d)} />
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">委托类型</div>
                      <div className="mt-0.5 truncate font-semibold text-slate-700">{d.type}</div>
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[10px] text-slate-400">委托有效期</div>
                      <div className="mt-0.5 flex flex-wrap gap-x-1 font-medium tabular-nums text-slate-700">
                        <time>{d.startDate}</time><span>至</span><time>{d.endDate}</time>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1">
                    {scopeTokens.slice(0, 4).map((token) => (
                      <span
                        key={token}
                        className="inline-flex max-w-full [overflow-wrap:anywhere] rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600"
                      >
                        {token}
                      </span>
                    ))}
                    {scopeTokens.length > 4 && (
                      <details className="w-full text-xs">
                        <summary className="cursor-pointer py-1.5 font-medium text-[#2356D8]">另有 {scopeTokens.length - 4} 个流程</summary>
                        <div className="pb-1 leading-5 text-slate-600 [overflow-wrap:anywhere]">{scopeTokens.slice(4).join('、')}</div>
                      </details>

                    )}
                  </div>

                  {canDel && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5">
                      <span className="text-[11px] tabular-nums text-slate-400">
                        {d.type === '全权代理委托' ? '覆盖全部业务流程' : `适用 ${scopeTokens.length} 项流程`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!!rowBusyId}
                          onClick={() => openEditDelegationModal(d)}
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-3 text-xs font-semibold text-[#1D46B8] transition hover:bg-[#E0EAFF] disabled:opacity-50"
                        >
                          <Pencil className="h-3.5 w-3.5 shrink-0" />
                          <span>编辑</span>
                        </button>
                        <button
                          type="button"
                          disabled={!!rowBusyId}
                          onClick={() => void handleDeleteDelegation(d.id)}
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50/75 px-3 text-xs font-semibold text-[#BE123C] transition hover:border-rose-300 hover:bg-rose-100/80 disabled:opacity-50"
                        >
                          {rowBusyId === d.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>删除</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div className="flex items-center justify-between rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5 text-xs tabular-nums text-slate-500">
            <span>
              共 <strong className="font-semibold text-slate-900">{filteredDelegations.length}</strong> 条规则
            </span>
            <span>
              生效中 <strong className="font-semibold text-[#0F8A5F]">{activeCount} 条</strong>
            </span>
          </div>
        </div>

        {/* 平板与桌面端委托规则表（平板至 1279px 隐藏委托类型并叠放有效期，彻底杜绝列挤压与按钮折行） */}
        <DataTableCard className="hidden md:block">
          <div className="overflow-x-auto">
            <table className="oa-table w-full min-w-[720px] text-[13px]">
              <thead>
                <tr>
                  <th className="whitespace-nowrap py-2.5 pl-4 pr-2.5 xl:pl-5">委托人</th>
                  <th className="min-w-[144px] whitespace-nowrap px-2.5 py-2.5 xl:px-4">受托人</th>
                  <th className="hidden whitespace-nowrap px-4 py-2.5 xl:table-cell">委托类型</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 xl:px-4">委托有效期</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 xl:px-4">适用流程范围</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 xl:px-4">状态</th>
                  <th className="w-[152px] whitespace-nowrap py-2.5 pl-2.5 pr-4 text-right xl:pr-5">操作</th>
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
                    const emp = activeStaff.find((e) => e.name === d.delegatee);
                    const scopeTokens = (d.scope || '全部业务流程')
                      .split(/[、,，]/)
                      .map((s) => s.trim())
                      .filter(Boolean);
                    return (
                      <tr key={d.id} className="oa-row group">
                        <td className="whitespace-nowrap py-3 pl-4 pr-2.5 xl:pl-5">
                          <AvatarChip name={d.delegator} showName />
                        </td>
                        <td className="min-w-[144px] px-2.5 py-3 xl:px-4">
                          <div className="inline-flex min-w-0 items-center gap-2">
                            <AvatarChip name={d.delegatee} />
                            <div className="min-w-0">
                              <div className="whitespace-nowrap text-xs font-semibold text-[#1D46B8]">
                                {d.delegatee}
                              </div>
                              {emp && (
                                <div className="max-w-[150px] truncate text-[11px] text-slate-400">
                                  {shortDept(emp.deptName)} · {emp.title}
                                </div>
                              )}
                              <div className="whitespace-nowrap text-[10.5px] text-slate-400 xl:hidden">
                                {d.type}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden whitespace-nowrap px-4 py-3 text-xs text-slate-600 xl:table-cell">
                          {d.type}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-xs tabular-nums text-slate-600 xl:px-4">
                          <div className="xl:hidden">
                            <div>{d.startDate}</div>
                            <div className="text-[11px] text-slate-400">至 {d.endDate}</div>
                          </div>
                          <span className="hidden xl:inline">
                            {d.startDate} ~ {d.endDate}
                          </span>
                        </td>
                        <td className="max-w-[190px] px-2.5 py-3 xl:max-w-[280px] xl:px-4">
                          <div className="flex flex-wrap items-center gap-1">
                            {scopeTokens.slice(0, 3).map((token) => (
                              <span
                                key={token}
                                className="inline-flex max-w-full [overflow-wrap:anywhere] rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                              >
                                {token}
                              </span>
                            ))}
                            {scopeTokens.length > 3 && (
                              <details className="w-full text-xs">
                                <summary className="cursor-pointer py-1.5 font-medium text-[#2356D8]">另有 {scopeTokens.length - 3} 个流程</summary>
                                <div className="pb-1 leading-5 text-slate-600 [overflow-wrap:anywhere]">{scopeTokens.slice(3).join('、')}</div>
                              </details>

                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 xl:px-4">
                          <StatusBadge value={delegationStatus(d)} />
                        </td>
                        <td className="w-[152px] whitespace-nowrap py-3 pl-2.5 pr-4 text-right xl:pr-5">
                          {(user?.isAdmin || d.delegator === currentUserName) && (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={!!rowBusyId}
                                onClick={() => openEditDelegationModal(d)}
                                className="inline-flex h-7 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8] transition hover:bg-[#E1EBFF] disabled:opacity-50"
                              >
                                <Pencil className="h-3 w-3 shrink-0" />
                                <span>编辑</span>
                              </button>
                              <button
                                type="button"
                                disabled={!!rowBusyId}
                                onClick={() => void handleDeleteDelegation(d.id)}
                                className="inline-flex h-7 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50/75 px-2.5 text-xs font-semibold text-[#BE123C] transition hover:border-rose-300 hover:bg-rose-100/80 disabled:opacity-50"
                              >
                                {rowBusyId === d.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3 w-3 shrink-0" />
                                )}
                                <span>删除</span>
                              </button>
                            </div>
                          )}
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
          onClose={() => {
            if (delSaving) return;
            setDelModalOpen(false);
            setEditingDelegationId(null);
          }}
          title={editingDelegationId ? '编辑流程委托' : '新增流程委托'}
          icon={<GitPullRequestArrow className="h-4 w-4" />}
          maxWidthClass="max-w-xl"
          footer={
            <>
              <button
                type="button"
                disabled={delSaving}
                onClick={() => {
                  setDelModalOpen(false);
                  setEditingDelegationId(null);
                }}
                className="oa-btn-ghost h-9 text-xs sm:h-8"
              >
                取消
              </button>
              <button
                type="button"
                disabled={
                  delSaving ||
                  cycleCheck.hasCycle ||
                  !delDelegatee ||
                  !delStart ||
                  !delEnd ||
                  delEnd < delStart ||
                  (delType === '指定模板委托' && !delScopeCodes.length)
                }
                onClick={() => void handleSaveDelegation()}
                className="oa-btn-primary h-9 text-xs sm:h-8"
              >
                {delSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingDelegationId ? '保存修改' : '保存委托'}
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
                  aria-label="受托人"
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
                  aria-label="委托类型"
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
              <div className="grid grid-cols-1 gap-2.5 min-[400px]:grid-cols-2">
                <div>
                  <span className="mb-1 block text-[10.5px] text-slate-400">开始日期</span>
                  <input
                    aria-label="开始日期"
                    type="date"
                    value={delStart}
                    onChange={(e) => setDelStart(e.target.value)}
                    className="oa-input h-9 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <span className="mb-1 block text-[10.5px] text-slate-400">结束日期</span>
                  <input
                    aria-label="结束日期"
                    aria-invalid={!!delStart && !!delEnd && delEnd < delStart}
                    type="date"
                    min={delStart || undefined}
                    value={delEnd}
                    onChange={(e) => setDelEnd(e.target.value)}
                    className={`oa-input h-9 text-xs tabular-nums ${
                      delStart && delEnd && delEnd < delStart ? 'oa-input-error' : ''
                    }`}
                  />
                </div>
              </div>
              {delStart && delEnd && delEnd < delStart && (
                <div role="alert" className="mt-1.5 text-[11px] font-medium text-[#DC2626]">
                  结束日期不能早于开始日期
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-700">适用流程范围{delType === '指定模板委托' && ' *'}</label>
              {delType === '全权代理委托' ? (
                <div className="flex h-[34px] items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-slate-500">
                  全部审批流程
                </div>
              ) : (
                <Select
                  aria-label="适用流程范围"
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
                  role="alert"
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

  const thirdMetric = (() => {
    if (mode === 'todo') {
      return {
        label: '超期提醒单据',
        value: summary.overdueCount,
        unit: '项' as string | undefined,
        badge: summary.overdueCount > 0 ? '优先处理' : '全部正常',
        tone: (summary.overdueCount > 0 ? 'rose' : 'emerald') as 'rose' | 'emerald' | 'brand',
        progress: overdueRatio,
        clickable: summary.overdueCount > 0,
      };
    }
    if (mode === 'finished') {
      const passPct = filteredTasks.length
        ? Math.round((summary.doneCount / filteredTasks.length) * 100)
        : 0;
      return {
        label: '审批通过率',
        value: `${passPct}%`,
        unit: undefined,
        badge: undefined,
        tone: 'emerald' as const,
        progress: passPct,
        clickable: false,
      };
    }
    if (mode === 'mine' || mode === 'query-instance') {
      const pct = filteredTasks.length
        ? Math.round((summary.runningCount / filteredTasks.length) * 100)
        : 0;
      return {
        label: mode === 'mine' ? '审批进行中' : '进行中实例',
        value: summary.runningCount,
        unit: '条' as string | undefined,
        badge: undefined,
        tone: 'brand' as const,
        progress: pct,
        clickable: false,
      };
    }
    if (mode === 'query-task') {
      const pct = filteredTasks.length
        ? Math.round((summary.activeTaskCount / filteredTasks.length) * 100)
        : 0;
      return {
        label: '待处理任务',
        value: summary.activeTaskCount,
        unit: '项' as string | undefined,
        badge: undefined,
        tone: 'brand' as const,
        progress: pct,
        clickable: false,
      };
    }
    const pct = filteredTasks.length
      ? Math.round((summary.amountTaskCount / filteredTasks.length) * 100)
      : 0;
    return {
      label: mode === 'unread' ? '含金额待阅' : '含金额已阅',
      value: summary.amountTaskCount,
      unit: '笔' as string | undefined,
      badge: undefined,
      tone: 'brand' as const,
      progress: pct,
      clickable: false,
    };
  })();

  const activateMetric = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      event.currentTarget.click();
    }
  };
  const showMobileThirdMetric = mode === 'todo' || hasActiveFilters;

  return (
    <PageShell>
      {/* 手机端紧凑 2 列 KPI（仅待办超期或筛选激活时展示第 3 通栏条，绝无冗余占位） */}
      <div className="px-3 pb-1.5 pt-2.5 sm:hidden">
        <div className="overflow-hidden rounded-xl border border-[#D8E1EE] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="-ml-px -mt-px grid grid-cols-2">
            {/* KPI 1：条数 */}
            <div
              role={subFilter !== '全部' ? 'button' : undefined}
              tabIndex={subFilter !== '全部' ? 0 : undefined}
              onKeyDown={activateMetric}
              onClick={
                subFilter !== '全部'
                  ? () => {
                      setSubFilter('全部');
                      setPage(1);
                    }
                  : undefined
              }
              className="min-w-0 border-l border-t border-[#E8EEF5] px-3 py-2.5"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-500">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${STRIPE_TONE_CHIP.brand}`}>
                    <GitPullRequestArrow className="h-3 w-3" />
                  </span>
                  <span className="truncate">{KPI_COUNT_LABEL[mode]}</span>
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-1 tabular-nums">
                <div className="flex min-w-0 items-baseline gap-1">
                  <span className="text-[19px] font-semibold leading-none text-slate-900">
                    <FormattedMetricValue value={filteredTasks.length} />
                  </span>
                  <span className="text-[11px] text-slate-400">条</span>
                </div>
                {filteredTasks.length !== baseTasks.length && (
                  <span className="shrink-0 text-[10.5px] text-slate-400">/{baseTasks.length}</span>
                )}
              </div>
            </div>

            {/* KPI 2：金额或已办结 */}
            <div className="min-w-0 border-l border-t border-[#E8EEF5] px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${STRIPE_TONE_CHIP.emerald}`}>
                  <Wallet className="h-3 w-3" />
                </span>
                <span className="truncate">{showAmountMetric ? '涉及审批金额' : '已办结 / 通过'}</span>
              </div>
              <div className="mt-1.5 flex min-w-0 items-baseline gap-1 tabular-nums">
                <span className="truncate text-[19px] font-semibold leading-none text-slate-900">
                  <FormattedMetricValue value={showAmountMetric ? amountMetric.value : summary.doneCount} />
                </span>
                <span className="shrink-0 text-[11px] text-slate-400">
                  {showAmountMetric ? amountMetric.unit : '条'}
                </span>
              </div>
            </div>

            {/* KPI 3：仅待办超期预警或筛选激活时展示，纯商务蓝铂实色进度轨 */}
            {showMobileThirdMetric && (
              <div
                role={mode === 'todo' && summary.overdueCount > 0 ? 'button' : undefined}
                tabIndex={mode === 'todo' && summary.overdueCount > 0 ? 0 : undefined}
                aria-pressed={mode === 'todo' && summary.overdueCount > 0 ? subFilter === '已超时' : undefined}
                onKeyDown={activateMetric}
                onClick={
                  mode === 'todo' && summary.overdueCount > 0
                    ? () => {
                        setSubFilter((prev) => (prev === '已超时' ? '全部' : '已超时'));
                        setPage(1);
                      }
                    : undefined
                }
                className={`relative col-span-2 flex items-center justify-between gap-2 border-l border-t border-[#E8EEF5] px-3 py-2 transition ${
                  mode === 'todo' && subFilter === '已超时'
                    ? 'bg-rose-50/75'
                    : mode === 'todo' && summary.overdueCount > 0
                    ? 'cursor-pointer active:bg-rose-50/40'
                    : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${
                      mode === 'todo'
                        ? summary.overdueCount > 0
                          ? STRIPE_TONE_CHIP.rose
                          : STRIPE_TONE_CHIP.emerald
                        : STRIPE_TONE_CHIP.brand
                    }`}
                  >
                    {mode === 'todo' ? (
                      <AlertTriangle className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                  </span>
                  <span className="truncate">
                    {mode === 'todo' ? '超期提醒单据' : `已筛选 ${filteredTasks.length} / ${baseTasks.length} 条`}
                  </span>
                  {mode === 'todo' && (
                    <span
                      className={`shrink-0 rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                        summary.overdueCount > 0 ? STRIPE_TONE_CHIP.rose : STRIPE_TONE_CHIP.emerald
                      }`}
                    >
                      {summary.overdueCount > 0 ? '优先处理' : '全部正常'}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-baseline gap-1 tabular-nums">
                  {mode === 'todo' ? (
                    <>
                      <span
                        className={`text-[15px] font-bold leading-none ${
                          summary.overdueCount > 0 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'
                        }`}
                      >
                        {summary.overdueCount}
                      </span>
                      <span className="text-[11px] text-slate-400">项</span>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSubFilter('全部');
                        setKeyword('');
                        setFilterTemplate('');
                        setFilterInitiator('');
                        setPage(1);
                      }}
                      className="text-[11.5px] font-semibold text-[#2356D8]"
                    >
                      重置
                    </button>
                  )}
                </div>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#EDF2F7]">
                  <div
                    className={`h-full transition-[width] duration-500 ${
                      mode === 'todo'
                        ? summary.overdueCount > 0
                          ? 'bg-[#DC2626]'
                          : 'bg-[#0F8A5F]'
                        : 'bg-[#2356D8]'
                    }`}
                    style={{
                      width: `${
                        mode === 'todo'
                          ? overdueRatio
                          : baseTasks.length
                          ? Math.round((filteredTasks.length / baseTasks.length) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 平板与桌面端：标准 3 列业务指标带 */}
      <div className="hidden sm:block">
        <MetricBand cols={3}>
          <MetricTile
            label={KPI_COUNT_LABEL[mode]}
            value={filteredTasks.length}
            unit="条"
            badge={selectedIds.length > 0 ? `已选 ${selectedIds.length} 条` : undefined}
            meta={
              filteredTasks.length !== baseTasks.length
                ? `全量 ${baseTasks.length} 条`
                : undefined
            }
            icon={<GitPullRequestArrow className="h-3.5 w-3.5" />}
            tone="brand"
            onClick={
              subFilter !== '全部'
                ? () => {
                    setSubFilter('全部');
                    setPage(1);
                  }
                : undefined
            }
          />
          <MetricTile
            label={showAmountMetric ? '涉及审批金额' : '已办结 / 通过'}
            value={showAmountMetric ? amountMetric.value : summary.doneCount}
            unit={showAmountMetric ? amountMetric.unit : '条'}
            badge={
              showAmountMetric && summary.selectedAmount > 0
                ? `已选 ${formatWorkflowAmountMetric(summary.selectedAmount).value}${formatWorkflowAmountMetric(summary.selectedAmount).unit}`
                : undefined
            }
            meta={
              showAmountMetric && summary.amountTaskCount > 0
                ? `含金额 ${summary.amountTaskCount} 笔`
                : undefined
            }
            icon={<Wallet className="h-3.5 w-3.5" />}
            tone="emerald"
          />
          <MetricTile
            label={thirdMetric.label}
            value={thirdMetric.value}
            unit={thirdMetric.unit}
            badge={thirdMetric.badge}
            icon={mode === 'todo' ? <AlertTriangle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
            tone={thirdMetric.tone}
            highlight={mode === 'todo' && summary.overdueCount > 0}
            active={mode === 'todo' && subFilter === '已超时'}
            progress={thirdMetric.progress}
            onClick={
              thirdMetric.clickable
                ? () => {
                    setSubFilter((prev) => (prev === '已超时' ? '全部' : '已超时'));
                    setPage(1);
                  }
                : undefined
            }
          />
        </MetricBand>
      </div>

      {/* 黄金双行筛选与主行动工具条 */}
      <FilterToolbar className="space-y-2">
        {/* 手机端黄金双行法则：首行搜索+筛选+发起（无子标签视图零冗余二行）；有子标签视图二行带柔边淡出横滑 */}
        <div className="flex flex-col gap-2 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={(v) => {
                setKeyword(v);
                setPage(1);
              }}
              placeholder="搜索标题或单号"
              widthClass="w-full h-9"
              className="min-w-0 flex-1"
            />
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((v) => !v)}
              className={`oa-btn-filter h-9 shrink-0 px-2.5 text-xs ${
                showAdvanced || activeAdvancedCount > 0 ? 'is-on' : ''
              }`}
            >
              <DuoSlidersIcon className="h-3.5 w-3.5" />
              <span>筛选</span>
              {activeAdvancedCount > 0 && (
                <span className="oa-filter-cnt">{activeAdvancedCount}</span>
              )}
            </button>
            {tabOptions.length === 0 && (
              <button
                type="button"
                disabled={refreshing}
                aria-busy={refreshing}
                onClick={() => void syncRemoteView(false)}
                className="oa-btn-refresh h-9 w-9 shrink-0 p-0"
                title="刷新"
              >
                <DuoOrbitRefreshIcon spinning={refreshing} className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/workflow-center/start-workflow')}
              className="oa-btn-create h-9 shrink-0 text-xs"
            >
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              <span className="min-[410px]:hidden">发起</span>
              <span className="hidden min-[410px]:inline">发起流程</span>
            </button>
          </div>

          {tabOptions.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <div className="no-scrollbar -mx-1 overflow-x-auto px-1 pr-7">
                  <SegmentedTabs
                    layoutId={`wf-subtab-mobile-${mode}`}
                    value={subFilter}
                    onChange={(v) => {
                      setSubFilter(v);
                      setPage(1);
                    }}
                    className="!flex-nowrap w-max"
                    options={tabOptions}
                  />
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white via-white/85 to-transparent"
                />
              </div>
              <button
                type="button"
                disabled={refreshing}
                aria-busy={refreshing}
                onClick={() => void syncRemoteView(false)}
                className="oa-btn-refresh h-8 w-8 shrink-0 p-0"
                title="刷新"
              >
                <DuoOrbitRefreshIcon spinning={refreshing} className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* 平板与桌面端均衡工具条（右组不折行原子换排，绝不出现阶梯式散落按钮） */}
        <div className="hidden flex-wrap items-center justify-between gap-2.5 md:flex">
          <div className="no-scrollbar flex max-w-full shrink-0 items-center gap-2 overflow-x-auto">
            {tabOptions.length > 0 ? (
              <SegmentedTabs
                layoutId={`wf-subtab-${mode}`}
                value={subFilter}
                onChange={(v) => {
                  setSubFilter(v);
                  setPage(1);
                }}
                className="!flex-nowrap w-max"
                options={tabOptions}
              />
            ) : (
              <span className="whitespace-nowrap text-xs font-medium tabular-nums text-slate-500">
                共 {filteredTasks.length} 条
              </span>
            )}
          </div>

          <div className="ml-auto flex min-w-[320px] flex-1 flex-nowrap items-center justify-end gap-2 xl:min-w-0 xl:flex-none">
            <SearchPillInput
              value={keyword}
              onChange={(v) => {
                setKeyword(v);
                setPage(1);
              }}
              placeholder="搜索标题、单号或客户"
              widthClass="w-full xl:w-60"
              className="min-w-[148px] max-w-[240px] flex-1 xl:flex-none"
            />
            <DensityToggle value={density} onChange={setDensity} className="hidden shrink-0 xl:inline-flex" />
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((v) => !v)}
              className={`oa-btn-filter h-8 shrink-0 px-3 text-xs ${
                showAdvanced || activeAdvancedCount > 0 ? 'is-on' : ''
              }`}
            >
              <DuoSlidersIcon className="h-3.5 w-3.5" />
              <span>筛选</span>
              {activeAdvancedCount > 0 && (
                <span className="oa-filter-cnt">{activeAdvancedCount}</span>
              )}
            </button>
            {mode === 'unread' && filteredTasks.length > 0 && selectedIds.length === 0 && (
              <button
                type="button"
                disabled={batchBusy !== null}
                onClick={() => void handleBatchRead(filteredTasks.map((t) => t.id))}
                className="oa-btn-approve h-8 shrink-0 px-3 text-xs"
              >
                {batchBusy === 'read' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <DuoApproveSealIcon className="h-3.5 w-3.5" />
                )}
                全部已阅
              </button>
            )}
            <button
              type="button"
              disabled={refreshing}
              aria-busy={refreshing}
              onClick={() => void syncRemoteView(false)}
              className="oa-btn-refresh shrink-0"
              title="刷新"
            >
              <DuoOrbitRefreshIcon spinning={refreshing} className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/workflow-center/start-workflow')}
              className="oa-btn-create h-8 shrink-0 text-xs"
            >
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              发起流程
            </button>
          </div>
        </div>

        {(filterTemplate || filterInitiator) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {filterTemplate && (
              <span className="ax-filter-chip max-w-full">
                <span className="text-[#2356D8]/70">模板:</span>
                <span className="min-w-0 truncate" title={filterTemplate}>{filterTemplate}</span>
                <button
                  type="button"
                  aria-label="清除模板筛选"
                  onClick={() => { setFilterTemplate(''); setPage(1); }}
                  className="-my-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#2356D8] hover:bg-[#2356D8]/10 hover:text-[#2356D8]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {filterInitiator && (
              <span className="ax-filter-chip max-w-full">
                <span className="text-[#2356D8]/70">发起人:</span>
                <span className="min-w-0 truncate" title={filterInitiator}>{filterInitiator}</span>
                <button
                  type="button"
                  aria-label="清除发起人筛选"
                  onClick={() => { setFilterInitiator(''); setPage(1); }}
                  className="-my-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#2356D8] hover:bg-[#2356D8]/10 hover:text-[#2356D8]"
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
                  size={isMobile ? 'middle' : 'small'}
                  className="w-full"
                  aria-label="流程模板"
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
                  size={isMobile ? 'middle' : 'small'}
                  className="w-full"
                  aria-label="发起人"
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
                  className="oa-btn-ghost h-9 text-xs sm:h-8"
                >
                  重置筛选
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 手机端（<768px）：掌上审批动作卡流（整卡点开抽屉 + 右下角高触控商务蓝铂动作键） */}
      <div className="space-y-2 px-3 py-2.5 md:hidden">
        {showSelectionCol && pagedTasks.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-0.5 text-xs text-slate-500">
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                aria-label="全选本页"
                {...pageSelection}

                className="h-4 w-4 rounded border-[#CBD5E1]"
              />
              <span className="font-medium text-slate-600">全选本页</span>
            </label>
            <div className="flex items-center gap-2">
              {mode === 'unread' && filteredTasks.length > 0 && selectedIds.length === 0 ? (
                <button
                  type="button"
                  disabled={batchBusy !== null}
                  onClick={() => void handleBatchRead(filteredTasks.map((t) => t.id))}
                  className="oa-btn-approve h-9 px-3 text-xs"
                >
                  {batchBusy === 'read' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCheck className="h-3.5 w-3.5" />
                  )}
                  全部已阅
                </button>
              ) : (
                <span className="tabular-nums text-[11.5px] text-slate-400">
                  {selectedIds.length > 0
                    ? `已选 ${selectedIds.length} 条`
                    : `第 ${safePage}/${totalPages} 页 · 共 ${filteredTasks.length} 条`}
                </span>
              )}
            </div>
          </div>
        )}

        {pagedTasks.length === 0 ? (
          <div className="rounded-xl border border-[#DCE4F0] bg-white">
            <EmptyState
              icon={<FileCheck2 className="h-5 w-5" />}
              title={hasActiveFilters ? '暂无匹配流程' : EMPTY_LIST_TITLE[mode]}
              action={
                hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSubFilter('全部');
                      setKeyword('');
                      setFilterTemplate('');
                      setFilterInitiator('');
                      setPage(1);
                    }}
                    className="oa-btn-ghost min-h-[36px] text-xs"
                  >
                    清空筛选条件
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          pagedTasks.map((task) => {
            const highlightOverdue = mode === 'todo' && task.isOverdue;
            const selected = selectedIds.includes(task.id);
            const cleanTitle = task.title.replace(/POC(?:\s+POC)+/gi, 'POC');
            const isMineRunning = mode === 'mine' && task.workflowStatus === '进行中';

            return (
              <div
                key={task.id}
                onClick={() => openTaskDetail(task)}
                className={`relative overflow-hidden rounded-xl border bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.045)] transition active:scale-[0.992] ${
                  selected
                    ? 'border-[#2356D8] ring-1 ring-[#C7D8FE]'
                    : highlightOverdue
                    ? 'border-rose-200/90'
                    : 'border-[#DCE4F0]'
                }`}
              >
                {highlightOverdue && (
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[#DC2626]" />
                )}

                {/* 顶行：勾选 + 流程标题 + 紧急/SLA/状态徽标 */}
                <div className="flex items-start gap-2.5">
                  {showSelectionCol && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="-ml-1 -mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center"
                    >
                      <input
                        type="checkbox"
                        disabled={batchBusy !== null}
                        checked={selected}
                        aria-label={`选择 ${cleanTitle}`}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(task.id)
                              ? prev.filter((id) => id !== task.id)
                              : [...prev, task.id]
                          )
                        }
                        className="h-4 w-4 rounded border-[#CBD5E1]"
                      />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 min-w-0 flex-1 text-[13.5px] font-semibold leading-snug text-slate-900 [text-wrap:balance]">
                        {cleanTitle}
                      </h3>
                      <div className="shrink-0">
                        {mode === 'finished' ? (
                          <StatusBadge value={task.result} />
                        ) : mode === 'mine' || mode === 'query-instance' ? (
                          <StatusBadge value={task.workflowStatus} />
                        ) : mode === 'query-task' ? (
                          <StatusBadge value={task.taskState} />
                        ) : task.isOverdue ? (
                          <SlaBadge tone="overdue" label="已超时" compact />
                        ) : (
                          <SlaBadge tone="normal" label="办理中" compact />
                        )}
                      </div>
                    </div>

                    {/* 次行：模板标签 + 完整单据编号（无悬浮遮字） + 转办标记 */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="max-w-full break-all rounded bg-[#F3F6FA] px-1.5 py-0.5 font-medium text-slate-600">
                        {task.templateName}
                      </span>
                      <button
                        type="button"
                        aria-label={`复制单号 ${task.docNo}`}
                        onClick={(event) => void copyDocNo(event, task.docNo)}

                        className="inline-flex max-w-full items-center break-all rounded-[6px] border border-[#DCE3EE] bg-[#FAFBFD] px-1.5 py-[2px] font-mono text-[11px] font-medium tabular-nums text-slate-600 active:border-[#93B4FD] active:bg-[#EEF3FF] active:text-[#1D46B8]"
                      >
                        {task.docNo}
                      </button>
                      {mode === 'todo' && task.source === '系统转办' && (
                        <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                          转办
                        </span>
                      )}
                      {mode === 'query-task' && task.isOverdue && task.taskState !== '已完成' && (
                        <SlaBadge tone="overdue" label="已超时" compact />
                      )}
                    </div>
                  </div>
                </div>

                {/* 中区：2 格核心数据微条（节点/来源 + 核心金额/时效） */}
                <div className="mt-2.5 rounded-lg bg-[#F8FAFC] px-2.5 py-2">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">
                        {mode === 'unread' || mode === 'read' ? '来源' : '当前节点'}
                      </div>
                      <div className="mt-0.5 truncate text-xs font-semibold text-slate-800">
                        {mode === 'unread' || mode === 'read' ? task.source || '传阅' : task.currentNode}
                      </div>
                    </div>
                    <div className="min-w-0 text-right">
                      {task.summaryAmount !== undefined ? (
                        <>
                          <div className="text-[10px] text-slate-400">涉及金额</div>
                          <div className="mt-0.5">
                            <AmountCell value={task.summaryAmount} tone="brand" className="text-[13px]" />
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-[10px] text-slate-400">停留时长</div>
                          <div
                            className={`mt-0.5 truncate text-xs font-semibold tabular-nums ${
                              task.isOverdue ? 'text-[#DC2626]' : 'text-slate-700'
                            }`}
                          >
                            {task.stayDuration}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {(task.customerName ||
                    (task.summaryAmount !== undefined && (mode === 'todo' || task.isOverdue))) && (
                    <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[#E8EEF5] pt-1.5 text-[10.5px] tabular-nums">
                      <span className="min-w-0 truncate text-slate-500">
                        {task.customerName || `${task.initiatorOrg}`}
                      </span>
                      {(mode === 'todo' || task.isOverdue) && (
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 font-medium ${
                            task.isOverdue ? 'text-[#DC2626]' : 'text-slate-500'
                          }`}
                        >
                          <Clock className="h-3 w-3" />
                          {task.stayDuration}
                          {task.dueDate && task.dueDate !== '-' ? ` · 止 ${task.dueDate.slice(5, 10)}` : ''}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 底行：左侧发起人头像 + 右下角主次分明商务蓝铂高触控动作键 */}
                <div
                  className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <AvatarChip name={task.initiator} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-slate-900">{task.initiator}</div>
                      {!isMineRunning && (
                        <div className="truncate text-[10.5px] text-slate-400">{task.initiatorOrg}</div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isMineRunning && (
                      <>
                        <button
                          type="button"
                          disabled={!!rowBusyId}
                          onClick={() => void handleUrge(task.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 text-xs font-semibold text-[#B45309] transition active:bg-amber-100/80 disabled:opacity-50"
                        >
                          <BellRing className="h-3.5 w-3.5 shrink-0" />
                          <span>催办</span>
                        </button>
                        <button
                          type="button"
                          disabled={!!rowBusyId}
                          onClick={() => void handleWithdraw(task.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 text-xs font-semibold text-[#BE123C] transition active:bg-rose-100/80 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                          <span>撤回</span>
                        </button>
                      </>
                    )}
                    {mode === 'unread' && (
                      <button
                        type="button"
                        disabled={batchBusy !== null}
                        onClick={() => void handleBatchRead([task.id])}
                        className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-3 text-xs font-semibold text-[#1D46B8] transition active:bg-[#DCE7FE] disabled:opacity-50"
                      >
                        <CheckCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>已阅</span>
                      </button>
                    )}
                    {mode === 'todo' ? (
                      <ActionPill
                        variant="approve"
                        className="!min-h-[36px] !px-3.5 !text-xs"
                        onClick={() => openTaskDetail(task)}
                      >
                        审批
                      </ActionPill>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openTaskDetail(task)}
                        className={`inline-flex min-h-[36px] items-center gap-0.5 whitespace-nowrap rounded-lg border border-[#DCE4F0] bg-white text-xs font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition active:border-[#93B4FD] active:bg-[#F5F8FF] active:text-[#1D46B8] ${
                          isMineRunning ? 'px-2.5' : 'px-3'
                        }`}
                      >
                        <span>查看</span>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* 手机端批量勾选浮条 */}
        <AnimatePresence initial={false}>
          {showSelectionCol && selectedIds.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="rounded-xl border border-[#C7D8FE] bg-[#EEF3FF] p-3 text-xs shadow-[0_6px_20px_-6px_rgba(35,86,216,0.22)]"
            >
              <div className="flex items-center justify-between gap-2 tabular-nums">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#1D46B8]">已选 {selectedIds.length} 项</span>
                  {summary.selectedAmount > 0 && (
                    <span className="font-semibold text-[#2356D8]">
                      ¥
                      {(Math.round(summary.selectedAmount * 100) / 100).toLocaleString('zh-CN', {
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds([]);
                    setBatchTransferOpen(false);
                  }}
                  className="text-slate-500 hover:text-slate-800"
                >
                  取消选择
                </button>
              </div>

              {mode === 'todo' && canBatchApprove && batchTransferOpen && (
                <div className="mt-2.5 flex flex-col gap-2">
                  <Select
                    size="middle"
                    showSearch
                    className="w-full"
                    aria-label="转办接收人"
                    disabled={!!batchBusy}
                    value={batchTransferTo || undefined}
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
                    className="oa-btn-primary h-9 w-full text-xs"
                  >
                    {batchBusy === 'transfer' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    确认批量转办
                  </button>
                </div>
              )}

              <div className="mt-2.5 flex items-center gap-2">
                {mode === 'todo' && canBatchApprove && (
                  <>
                    <button
                      type="button"
                      disabled={batchBusy !== null}
                      aria-expanded={batchTransferOpen}
                      onClick={() => setBatchTransferOpen((v) => !v)}
                      className="oa-btn-transfer h-9 flex-1 text-xs"
                    >
                      <DuoPaperJetIcon className="h-3.5 w-3.5" />
                      {batchTransferOpen ? '收起转办' : '批量转办'}
                    </button>
                    <button
                      type="button"
                      disabled={batchBusy !== null}
                      onClick={() => void handleBatchApprove()}
                      className="oa-btn-approve h-9 flex-[1.3] text-xs"
                    >
                      {batchBusy === 'approve' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <DuoApproveSealIcon className="h-3.5 w-3.5" />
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
                    className="oa-btn-primary h-9 w-full text-xs"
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
            </motion.div>
          )}
        </AnimatePresence>

        {/* 手机端精简分页器 */}
        {filteredTasks.length > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5 text-xs tabular-nums text-slate-500">
            <span>
              共 <strong className="font-semibold text-slate-900">{filteredTasks.length}</strong> 条
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
                className="oa-btn-ghost h-9 w-9 !rounded-lg !p-0"
                aria-label="上一页"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="inline-flex h-9 min-w-[54px] items-center justify-center rounded-lg border border-[#DDE5F0] bg-[#FAFBFD] px-2 font-semibold text-slate-700">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage(safePage + 1)}
                className="oa-btn-ghost h-9 w-9 !rounded-lg !p-0"
                aria-label="下一页"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 平板与桌面端（>=768px）：侧栏感知优先级列分层（768/1024 零横向溢断，1440 完整 8 列零右缘裁切） */}
      <DataTableCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-[720px] text-[13px]">
            <thead>
              <tr>
                {showSelectionCol && (
                  <th className="w-9 py-2.5 pl-4 pr-1.5 xl:pl-4">
                    <input
                      type="checkbox"
                      aria-label="全选本页"
                      {...pageSelection}

                      className="rounded border-[#CBD5E1]"
                    />
                  </th>
                )}
                <th className={showSelectionCol ? 'px-2.5' : 'pl-4 pr-2.5 xl:pl-5'}>
                  <div className="flex items-center gap-2">
                    {(['title', 'amount'] as const).map((key) => {
                      const dir = sortState?.key === key ? sortState.dir : null;
                      const Icon = !dir ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
                      const label = key === 'title' ? '流程标题' : '金额';
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setSortState((prev) => cycleSort(prev, key));
                            setPage(1);
                          }}
                          aria-label={`${label}排序${dir ? dir === 'asc' ? '，当前升序' : '，当前降序' : ''}`}
                          className={`inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded hover:text-[#2356D8] ${dir ? 'text-[#2356D8]' : ''}`}
                        >
                          {label}<Icon className="h-3 w-3" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </th>

                <SortableTh
                  label="模板"
                  sortKey="templateName"
                  sortState={sortState}
                  onSort={(k) => { setSortState((p) => cycleSort(p, k)); setPage(1); }}
                  className="hidden px-2.5 xl:table-cell"
                />
                <SortableTh
                  label="单据号"
                  sortKey="docNo"
                  sortState={sortState}
                  onSort={(k) => { setSortState((p) => cycleSort(p, k)); setPage(1); }}
                  className="hidden px-2.5 xl:table-cell"
                />
                <th
                  className={`whitespace-nowrap px-2.5 py-2.5 ${
                    mode === 'unread' || mode === 'read' ? 'hidden xl:table-cell' : ''
                  }`}
                >
                  {mode === 'unread' || mode === 'read' ? '来源' : '当前节点'}
                </th>
                <th className="whitespace-nowrap px-2.5 py-2.5">
                  {mode === 'finished' ? '结果' : '时效 / 状态'}
                </th>
                <SortableTh
                  label="发起人"
                  sortKey="initiator"
                  sortState={sortState}
                  onSort={(k) => { setSortState((p) => cycleSort(p, k)); setPage(1); }}
                  className="hidden px-2.5 xl:table-cell"
                />
                <th className="whitespace-nowrap py-2.5 pl-2.5 pr-4 text-right xl:pr-5">操作</th>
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
                        <td className={`w-9 py-2 pl-4 pr-1.5 ${cellPy}`} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`选择 ${task.title}`}
                            disabled={batchBusy !== null}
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
                      <td className={`${showSelectionCol ? 'px-2.5' : 'pl-4 pr-2.5 xl:pl-5'} ${cellPy}`}>
                        <div className="max-w-[195px] lg:max-w-[255px] xl:max-w-[250px] 2xl:max-w-[330px]">
                          <div className="flex items-center gap-1.5">
                            <button type="button" aria-haspopup="dialog" title={task.title} className="truncate rounded-sm text-left font-semibold text-slate-900 group-hover:text-[#2356D8] focus-visible:outline-[#2356D8]">
                              {task.title.replace(/POC(?:\s+POC)+/gi, 'POC')}
                            </button>
                            {mode === 'todo' && task.source === '系统转办' && (
                              <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                                转办
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 overflow-hidden text-[11px]">
                            {task.summaryAmount !== undefined && (
                              <AmountCell value={task.summaryAmount} tone="brand" className="shrink-0" />
                            )}
                            <span className="shrink-0 rounded bg-[#F3F6FA] px-1.5 py-px text-[10.5px] font-medium text-slate-500 xl:hidden">
                              {task.templateName}
                            </span>
                            {mode !== 'mine' && (
                              <span className="shrink-0 text-[10.5px] text-slate-500 xl:hidden">
                                · {task.initiator}
                              </span>
                            )}
                            <button type="button" aria-label={`复制单号 ${task.docNo}`} title={task.docNo} onClick={(event) => void copyDocNo(event, task.docNo)} className="min-w-0 truncate rounded font-mono text-[11px] text-slate-500 hover:text-[#2356D8] xl:hidden">
                              {task.docNo}
                            </button>
                            {task.customerName && (
                              <span className="hidden min-w-0 truncate text-slate-400 xl:inline">
                                {task.customerName}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className={`hidden whitespace-nowrap px-2.5 ${cellPy} text-xs text-slate-600 xl:table-cell`}>
                        {task.templateName}
                      </td>
                      <td className={`hidden whitespace-nowrap px-2.5 ${cellPy} xl:table-cell`}>
                        <button type="button" aria-label={`复制单号 ${task.docNo}`} onClick={(event) => void copyDocNo(event, task.docNo)} className="max-w-[160px] rounded-md align-middle focus-visible:outline-[#2356D8]">
                          <CodeChip value={task.docNo} copyable={false} />
                        </button>
                      </td>
                      <td
                        className={`whitespace-nowrap px-2.5 ${cellPy} text-xs text-slate-600 ${
                          mode === 'unread' || mode === 'read' ? 'hidden xl:table-cell' : ''
                        }`}
                      >
                        {mode === 'unread' || mode === 'read' ? task.source || '传阅' : task.currentNode}
                      </td>
                      <td className={`whitespace-nowrap px-2.5 ${cellPy}`}>
                        {mode === 'finished' ? (
                          <StatusBadge value={task.result} />
                        ) : mode === 'mine' || mode === 'query-instance' ? (
                          <StatusBadge value={task.workflowStatus} />
                        ) : mode === 'query-task' ? (
                          <div className="flex flex-col items-start gap-1 xl:flex-row xl:items-center xl:gap-1.5">
                            <StatusBadge value={task.taskState} />
                            {task.isOverdue && task.taskState !== '已完成' && (
                              <SlaBadge tone="overdue" label="已超时" compact />
                            )}
                          </div>
                        ) : task.isOverdue ? (
                          <SlaBadge
                            tone="overdue"
                            label="已超时"
                            value={task.stayDuration}
                            dueText={task.dueDate && task.dueDate !== '-' ? task.dueDate.slice(5) : undefined}
                            compact
                          />
                        ) : (
                          <SlaBadge
                            tone="normal"
                            label="办理中"
                            value={task.stayDuration}
                            dueText={task.dueDate && task.dueDate !== '-' ? task.dueDate.slice(5) : undefined}
                            compact
                          />
                        )}
                      </td>
                      <td className={`hidden whitespace-nowrap px-2.5 ${cellPy} xl:table-cell`}>
                        <div className="inline-flex items-center gap-1.5">
                          <AvatarChip name={task.initiator} />
                          <div>
                            <div className="text-xs font-medium text-slate-900">{task.initiator}</div>
                            <div className="hidden text-[11px] text-slate-400 2xl:block">{task.initiatorOrg}</div>
                          </div>
                        </div>
                      </td>
                      <td
                        className={`whitespace-nowrap pl-2.5 pr-4 xl:pr-5 ${cellPy} text-right`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {mode === 'mine' && task.workflowStatus === '进行中' && (
                            <>
                              <ActionPill
                                variant="urge"
                                disabled={!!rowBusyId}
                                onClick={() => void handleUrge(task.id)}
                              >
                                {rowBusyId === task.id ? '处理中' : '催办'}
                              </ActionPill>
                              <ActionPill
                                variant="withdraw"
                                disabled={!!rowBusyId}
                                onClick={() => void handleWithdraw(task.id)}
                              >
                                撤回
                              </ActionPill>
                            </>
                          )}
                          <ActionPill
                            variant={mode === 'todo' ? 'approve' : 'detail'}
                            onClick={() => openTaskDetail(task)}
                          >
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
                            aria-label="转办接收人"
                            disabled={!!batchBusy}
                            value={batchTransferTo || undefined}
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
                        aria-expanded={batchTransferOpen}
                        onClick={() => setBatchTransferOpen((v) => !v)}
                        className="oa-btn-transfer h-[30px] px-3 text-xs"
                      >
                        <DuoPaperJetIcon className="h-3.5 w-3.5" />
                        {batchTransferOpen ? '收起转办' : '批量转办'}
                      </button>
                      <button
                        type="button"
                        disabled={batchBusy !== null}
                        onClick={() => void handleBatchApprove()}
                        className="oa-btn-approve h-[30px] px-3.5 text-xs"
                      >
                        {batchBusy === 'approve' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <DuoApproveSealIcon className="h-3.5 w-3.5" />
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
