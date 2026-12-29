import { listOrgUsers } from '@/services/api/org.api';
import { listScopedCustomers } from '@/services/api/customer.api';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardCheck,
  Clock,
  Copy,
  FileText,
  Layers,
  Loader2,
  Lock,
  Mail,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Drawer, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  DeliveryGradeBadge,
  IronTriangleGlyph,
  KcpProgressBadge,
  PmpStepTrack,
  StarRatingChip,
} from '@/components/common/VisualBadges';
import { RingGauge, ScoreRadar } from '@/components/ui/DataVizKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { IRON_DELIVERY_KCP_LIST } from '@/config/salesSevenSteps';
import { DELIVERY_CHECK_LABELS } from '@/mock/hubSeedData';
import {
  advancePmpStage,
  createPmpOrder,
  DEFAULT_DELIVERY_RULE_SET,
  getChecklistItemsForHub,
  getDeliveryManDays,
  getDeliveryReviewApproval,
  getPublicDeliveryRules,
  getRequiredKcpForNextStage,
  isKcpRequiredForOrder,
  listPmpOrders,
  notifyStakeholders,
  PMP_EXEC_SWITCHES,
  PMP_REVIEW_DIMENSIONS,
  PMP_STEPS,
  reportPmpRisk,
  resolveDeliveryGrade,
  resolvePmpRisk,
  savePmpSchedule,
  startDeliveryReviewApproval,
  submitCustomerReview,
  summarizePmpChecklist,
  toggleChecklistItem,
  toggleKcpGate,
  updateDeliveryManDays,
  assignTechLead,
  type DeliveryApprovalStatus,
  type DeliveryRuleSet,
  type KcpGateCode,
  type PmpHubType,
  type PmpRiskLevel,
  type PmpStepName,
} from '@/services/api/delivery.api';
import { QrMatrixSvg } from '@/components/common/QrMatrixSvg';
import { TechTestWorkorderPanel } from '@/components/consign/TechTestWorkorderPanel';
import { DeliveryStageTemplateModal } from '@/components/consign/DeliveryStageTemplateModal';
import { createPublicPortalToken, pocLoans, type PocLoan } from '@/services/api/portalRenewUpgrade.api';
import { diffCalendarDays } from '@/services/api/salesUpgrade.api';
import { API_MODE } from '@/services/http';
import { useViewport } from '@/hooks/useViewport';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { HubRow, PmpRiskLog, PmpStakeholder } from '@/types/oa';
import { getTodayStr } from '@/utils/date';
import { recommendDeliveryTechDispatch } from '@/utils/hrAiEngine';

interface PmpDeliveryBoardPageProps {
  hub: PmpHubType;
}

type DrawerTabKey = 'checklist' | 'handover' | 'kickoff' | 'review' | 'loans';
type ChecklistFilterMode = 'all' | 'pending' | 'done';

const PHASE_GROUPS: readonly { phase: '1.启动' | '2.执行' | '3.收尾'; label: string }[] = [
  { phase: '1.启动', label: '启动准备' },
  { phase: '2.执行', label: '现场实施' },
  { phase: '3.收尾', label: '验收收尾' },
];

const DEFAULT_REVIEW_SCORES: Record<string, number> = {
  及时性: 5,
  推荐度: 5,
  解决问题: 5,
  专业技能: 4,
  服务态度: 5,
};

function buildInitialReviewDraft(row: HubRow | null): Record<string, number> {
  if (!row) return { ...DEFAULT_REVIEW_SCORES };
  if (row.pmpReviewScores && row.pmpReviewScores.length > 0) {
    const map: Record<string, number> = { ...DEFAULT_REVIEW_SCORES };
    row.pmpReviewScores.forEach((item) => {
      map[item.label] = Math.min(5, Math.max(1, Math.round(item.score)));
    });
    return map;
  }
  const base =
    typeof row.pmpReviewScore === 'number'
      ? Math.min(5, Math.max(1, Math.round(row.pmpReviewScore)))
      : 5;
  return PMP_REVIEW_DIMENSIONS.reduce<Record<string, number>>((acc, label) => {
    acc[label] = base;
    return acc;
  }, {});
}

export const PmpDeliveryBoardPage: React.FC<PmpDeliveryBoardPageProps> = ({ hub }) => {
  if (hub !== 'projectDelivery') {
    return (
      <PageShell>
        <TechTestWorkorderPanel />
      </PageShell>
    );
  }
  return <PmpDeliveryWorkspace hub={hub} />;
};

const PmpDeliveryWorkspace: React.FC<PmpDeliveryBoardPageProps> = ({ hub }) => {
  const { isMobile } = useViewport();
  const {
    user,
    getVisibleHubRows,
    openStartWorkflow,
    advanceHubStage,
    addPmpRisk,
    togglePmpCheck,
    notifyPmpStakeholders,
    toggleDeliveryCheck,
    toggleDeliveryKcp,
    addPmpFollowLog,
    submitPmpReview,
    isFeatureEnabled,
    updateHubRow,
    pushToast,
  } = useOAStore();
  const { employees: hrEmployees, attendanceList: hrAttendance } = useHRStore();

  const isDelivery = hub === 'projectDelivery';
  const storeRows = getVisibleHubRows(hub);
  const storeRowsRef = useRef(storeRows);
  storeRowsRef.current = storeRows;
  const [deliveryRules, setDeliveryRules] = useState<DeliveryRuleSet>(DEFAULT_DELIVERY_RULE_SET);
  const checklistItems = useMemo(
    () => getChecklistItemsForHub(hub, deliveryRules),
    [hub, deliveryRules]
  );
  const channelEnabled = isFeatureEnabled('basics.channel');
  const loanEnabled = isFeatureEnabled('commerce.loan');
  const ironEnabled = isFeatureEnabled('sales.ironTriangle');
  const hrEnabled = isFeatureEnabled('hr.core');

  useEffect(() => {
    const controller = new AbortController();
    void getPublicDeliveryRules(controller.signal)
      .then((rules) => {
        if (!controller.signal.aborted) setDeliveryRules(rules);
      })
      .catch(() => {
        // fallback to default rules
      });
    return () => controller.abort();
  }, []);

  // 筛选与工作台状态
  const [serviceMode, setServiceMode] = useState('全部');
  const [stageTab, setStageTab] = useState('全部');
  const [onlyIronDelivery, setOnlyIronDelivery] = useState(false);
  const [onlyRisk, setOnlyRisk] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // 服务端真实数据覆盖层（remote 模式 HTTP 200 后完全消费后端数据）
  const [remoteOrders, setRemoteOrders] = useState<HubRow[] | null>(null);
  const [ordersFailed, setOrdersFailed] = useState(false);
  const [remoteLoading, setRemoteLoading] = useState(API_MODE === 'remote');

  // 抽屉与弹窗状态
  const [activeId, setActiveId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTabKey>('checklist');
  const [checkFilter, setCheckFilter] = useState<ChecklistFilterMode>('all');
  const [execPanelOpen, setExecPanelOpen] = useState(false);
  const [openKcpKey, setOpenKcpKey] = useState<KcpGateCode | null>('kcp1');
  const [openPhaseMap, setOpenPhaseMap] = useState<Record<string, boolean>>({
    '1.启动': true,
    '2.执行': true,
    '3.收尾': false,
  });
  const [followDraft, setFollowDraft] = useState('');
  const [techLeadDraft, setTechLeadDraft] = useState('');
  const [budgetManDaysInput, setBudgetManDaysInput] = useState('0');
  const [actualManDaysInput, setActualManDaysInput] = useState('0');

  // 启动会新增干系人轻量折叠表单
  const [addStakeholderOpen, setAddStakeholderOpen] = useState(false);
  const [newShSide, setNewShSide] = useState<'客户' | '内部'>('客户');
  const [newShRole, setNewShRole] = useState('');
  const [newShName, setNewShName] = useState('');
  const [newShPhone, setNewShPhone] = useState('');
  const [newShEmail, setNewShEmail] = useState('');

  // 风险上报弹窗
  const [riskModalOpen, setRiskModalOpen] = useState(false);
  const [riskLevel, setRiskLevel] = useState<PmpRiskLevel>('高风险');
  const [riskTitle, setRiskTitle] = useState('');
  const [riskDays, setRiskDays] = useState(3);
  const [riskOwner, setRiskOwner] = useState('');

  // 交付复核审批状态
  const [reviewApproval, setReviewApproval] = useState<DeliveryApprovalStatus | null>(null);
  const [approvalLoading, setApprovalLoading] = useState(false);
  const [stageTemplateOpen, setStageTemplateOpen] = useState(false);

  // 五维满意度评价与扫码弹窗
  const [reviewDraftScores, setReviewDraftScores] = useState<Record<string, number>>({
    ...DEFAULT_REVIEW_SCORES,
  });
  const [qrReviewOpen, setQrReviewOpen] = useState(false);

  // 异步提交防重复
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);

  const [assignees, setAssignees] = useState<{ id: string; name: string }[]>([]);
  const [creating, setCreating] = useState(false);
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState('');
  const [clientId, setClientId] = useState('');
  const [amount, setAmount] = useState('0');
  const [provider, setProvider] = useState('总代服务');
  const remote = API_MODE === 'remote';
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!creating) return;
    const controller = new AbortController();
    listScopedCustomers({ pageSize: 200 }, { signal: controller.signal, fallbackCustomers: [] })
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.source !== 'remote') throw new Error();
        setClients(result.data.items);
      }).catch(() => {
        if (!controller.signal.aborted) pushToast('客户加载失败', 'error');
      });
    return () => controller.abort();
  }, [creating]);

  useEffect(() => {
    if (!remote || drawerTab !== 'kickoff' || !activeId) return;
    let alive = true;
    setAssignees([]);
    listOrgUsers({ status: 'active', pageSize: 200 }).then(result => {
      if (alive) setAssignees(result.items.filter(person => person.status === 'active'));
    }).catch(() => {
      if (alive) pushToast('暂时无法选择技术负责人', 'warning');
    });
    return () => { alive = false; };
  }, [activeId, drawerTab, remote]);

  const handleCreate = async () => {
    const client = clients.find(item => item.id === clientId);
    if (!client || !name.trim() || submittingKey) return;
    setSubmittingKey('create');
    try {
      await createPmpOrder(hub, { title: name.trim(), customerId: client.id, customerName: client.name,
        contractAmount: Number(amount), serviceProviderType: provider });
      setCreating(false);
      setOnlyRisk(false);
      setOnlyIronDelivery(false);
      setStageTab('全部');
      setServiceMode('全部');
      setKeyword('');
      setRevision(n => n + 1);
      pushToast(isDelivery ? '已创建交付单' : '已创建测试单', 'success');
    } catch {
      pushToast('未确认创建结果，请刷新核对', 'error');
    } finally {
      setSubmittingKey(null);
    }
  };

  // 切换 hub（项目交付 / POC 测试）时重置状态
  useEffect(() => {
    setQrReviewOpen(false);
    setActiveId(null);
    setServiceMode('全部');
    setStageTab('全部');
    setOnlyIronDelivery(false);
    setOnlyRisk(false);
    setKeyword('');
    setDrawerTab('checklist');
    setCheckFilter('all');
    setExecPanelOpen(false);
    if (API_MODE === 'remote') {
      setRemoteOrders(null);
      setRemoteLoading(true);
    }
  }, [hub]);

  // 当 sales.ironTriangle 开关关闭时，自动重置相关筛选与交接页签
  useEffect(() => {
    if (!ironEnabled) {
      setOnlyIronDelivery(false);
      setDrawerTab((cur) => (cur === 'handover' ? 'checklist' : cur));
    }
  }, [ironEnabled]);

  // 远程拉取当前工作台真实工单（严格按 type=DELIVERY|POC_TEST 隔离）
  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteOrders(null);
      setRemoteLoading(false);
      return;
    }
    const controller = new AbortController();
    let alive = true;
    setOrdersFailed(false);
    setRemoteLoading(true);

    listPmpOrders(hub, {}, { fallbackRows: storeRowsRef.current, signal: controller.signal })
      .then((res) => {
        if (!alive) return;
        if (res.source === 'remote') {
          setRemoteOrders(res.allItems ?? res.items);
        } else {
          setRemoteOrders(null);
        }
      })
      .catch(() => {
        if (alive) {
          setRemoteOrders([]);
          setOrdersFailed(true);
        }
      })
      .finally(() => {
        if (alive) setRemoteLoading(false);
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [hub, revision]);

  const sourceRows = useMemo(() => {
    const raw =
      remoteOrders !== null
        ? remoteOrders
        : API_MODE === 'remote'
        ? []
        : storeRows;
    return raw.map((row) =>
      isDelivery
        ? { ...row, deliveryGrade: resolveDeliveryGrade(row, deliveryRules.gradeThresholdsWan) }
        : row
    );
  }, [remoteOrders, remoteLoading, storeRows, isDelivery, deliveryRules.gradeThresholdsWan]);

  const { filteredRows, stageCounts, metrics } = useMemo(() => {
    const counts: Record<string, number> = { 全部: sourceRows.length };
    for (const step of PMP_STEPS) counts[step] = 0;
    for (const row of sourceRows) {
      if (counts[row.status] !== undefined) counts[row.status] += 1;
    }

    const kw = keyword.trim().toLowerCase();
    const items = sourceRows.filter((r) => {
      if (isDelivery && serviceMode !== '全部' && serviceMode !== '总览') {
        const rawMode = r.subGroup || '总代服务';
        const mapped =
          rawMode === '我司服务'
            ? '总代服务'
            : rawMode === '第三方服务'
            ? '渠道服务'
            : rawMode;
        if (mapped !== serviceMode && rawMode !== serviceMode) {
          return false;
        }
      }
      if (isDelivery && ironEnabled && onlyIronDelivery && !isKcpRequiredForOrder(r, deliveryRules)) {
        return false;
      }
      if (onlyRisk) {
        const hasOpenRisk = (r.pmpRisks || []).some((rk) => rk.status === '跟进中');
        if (!hasOpenRisk) return false;
      }
      if (stageTab !== '全部' && r.status !== stageTab) {
        return false;
      }
      if (kw) {
        const hit =
          (r.title || '').toLowerCase().includes(kw) ||
          (r.customer || '').toLowerCase().includes(kw) ||
          (r.code || '').toLowerCase().includes(kw) ||
          (r.owner || '').toLowerCase().includes(kw) ||
          (r.pmpTechOwner || '').toLowerCase().includes(kw) ||
          (r.brand || '').toLowerCase().includes(kw);
        if (!hit) return false;
      }
      return true;
    });

    const activeRisks = sourceRows.reduce(
      (sum, r) => sum + (r.pmpRisks || []).filter((rk) => rk.status === '跟进中').length,
      0
    );
    const summaries = sourceRows.map((r) => summarizePmpChecklist(r, hub, deliveryRules));
    const avgChecklistPct = sourceRows.length
      ? Math.round(summaries.reduce((sum, s) => sum + s.pct, 0) / sourceRows.length)
      : 0;
    const avgDoneCount = sourceRows.length
      ? Math.round(summaries.reduce((sum, s) => sum + s.done, 0) / sourceRows.length)
      : 0;
    const rated = sourceRows.filter((r) => typeof r.pmpReviewScore === 'number');
    const avgScore = rated.length
      ? (rated.reduce((sum, r) => sum + (r.pmpReviewScore || 0), 0) / rated.length).toFixed(1)
      : '—';
    const doneCount = sourceRows.filter((r) => r.status === '完成').length;

    return {
      filteredRows: items,
      stageCounts: counts,
      metrics: {
        total: sourceRows.length,
        doneCount,
        activeRisks,
        avgChecklistPct,
        avgDoneCount,
        avgScore,
      },
    };
  }, [sourceRows, hub, isDelivery, serviceMode, stageTab, onlyIronDelivery, ironEnabled, onlyRisk, keyword, deliveryRules]);

  const activeRow = useMemo(
    () => sourceRows.find((r) => r.id === activeId) || null,
    [sourceRows, activeId]
  );

  const patchOrderRow = useCallback(
    (rowId: string, patch: Partial<HubRow>) => {
      if (remoteOrders !== null) {
        setRemoteOrders((prev) =>
          prev ? prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)) : prev
        );
      } else {
        updateHubRow(hub, rowId, patch);
      }
    },
    [remoteOrders, hub, updateHubRow]
  );

  // 切换当前项目时同步表单草稿与手机端手风琴默认展开项
  useEffect(() => {
    if (!activeRow) return;
    setReviewDraftScores(buildInitialReviewDraft(activeRow));
    setTechLeadDraft(activeRow.pmpTechOwner || activeRow.owner);
    setRiskOwner(activeRow.pmpTechOwner || activeRow.owner);
    setCheckFilter('all');
    setRiskTitle('');
    setNewShRole('');
    setNewShEmail('');
    setNewShName('');
    setNewShPhone('');
    setAddStakeholderOpen(false);
    const firstPendingKcp = IRON_DELIVERY_KCP_LIST.find(
      (k) => !Boolean(activeRow.kcpGates?.[k.key])
    );
    setOpenKcpKey(firstPendingKcp ? firstPendingKcp.key : 'kcp1');
    const st = activeRow.status;
    setOpenPhaseMap({
      '1.启动': st === '启动',
      '2.执行': st === '执行' || st === '启动',
      '3.收尾': st !== '启动' && st !== '执行',
    });
  }, [activeRow?.id]);

  const activeStepIdx = activeRow
    ? Math.max(0, PMP_STEPS.indexOf(activeRow.status as PmpStepName))
    : 0;

  const nextGateInfo = useMemo(
    () =>
      activeRow && isDelivery
        ? getRequiredKcpForNextStage(activeRow, ironEnabled, deliveryRules)
        : null,
    [activeRow, isDelivery, ironEnabled, deliveryRules]
  );

  useEffect(() => {
    if (!isDelivery || !activeRow?.id) {
      setReviewApproval(null);
      return;
    }
    const controller = new AbortController();
    setApprovalLoading(true);
    void getDeliveryReviewApproval(activeRow.id, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setReviewApproval(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setReviewApproval({
            orderId: activeRow.id,
            orderNo: activeRow.code,
            pmpStage: activeRow.status,
            approvalStatus: '',
          });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setApprovalLoading(false);
      });
    return () => controller.abort();
  }, [isDelivery, activeRow?.id, activeRow?.status]);

  const handleStartDeliveryApproval = useCallback(async () => {
    if (!activeRow || !isDelivery || submittingKey) return;
    if (activeRow.status !== '复核') {
      pushToast('项目进入「复核」阶段后方可发起交付复核审批', 'warning');
      return;
    }
    const chkSummary = summarizePmpChecklist(activeRow, hub, deliveryRules);
    if (chkSummary.pending > 0) {
      pushToast(`还有 ${chkSummary.pending} 项核对清单未完成，补齐后可发起复核审批`, 'warning');
      return;
    }
    setSubmittingKey('deliveryApproval');
    try {
      const res = await startDeliveryReviewApproval(activeRow);
      setReviewApproval(res);
      pushToast('已发起交付复核审批（wf_delivery）', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '发起交付复核审批失败', 'warning');
    } finally {
      setSubmittingKey(null);
    }
  }, [activeRow, isDelivery, submittingKey, hub, deliveryRules, pushToast]);

  const dispatchRecs = useMemo(() => {
    if (!activeRow || !hrEnabled) return [];
    return recommendDeliveryTechDispatch({
      brand: activeRow.brand,
      title: activeRow.title,
      isDelivery,
      employees: hrEmployees,
      attendanceList: hrAttendance,
      deliveries: sourceRows,
    });
  }, [activeRow, hrEnabled, isDelivery, hrEmployees, hrAttendance, sourceRows]);

  const openWorkspace = useCallback((rowId: string, tab: DrawerTabKey = 'checklist') => {
    setActiveId(rowId);
    setDrawerTab(tab);
  }, []);

  useEffect(() => {
    if (!activeRow) return;
    const state = getDeliveryManDays(
      activeRow.id,
      resolveDeliveryGrade(activeRow),
      activeRow.progress || 0
    );
    setBudgetManDaysInput(String(state.budgetManDays));
    setActualManDaysInput(String(state.actualManDays));
  }, [activeRow?.id, activeRow?.deliveryGrade, activeRow?.progress]);

  const handleSaveManDays = useCallback(async () => {
    if (!activeRow || submittingKey) return;
    const budget = Number(budgetManDaysInput);
    const actual = Number(actualManDaysInput);
    if (!Number.isFinite(budget) || budget < 0 || !Number.isFinite(actual) || actual < 0) {
      pushToast('请输入不小于 0 的人天数值', 'warning');
      return;
    }
    setSubmittingKey('manDays');
    try {
      const res = await updateDeliveryManDays(activeRow.id, {
        budgetManDays: budget,
        actualManDays: actual,
      });
      setBudgetManDaysInput(String(res.budgetManDays));
      setActualManDaysInput(String(res.actualManDays));
      pushToast(
        res.overrunWarning ? '人天已保存，实投已超出预算人天' : '预算与实投人天已保存',
        res.overrunWarning ? 'warning' : 'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '人天保存失败', 'error');
    } finally {
      setSubmittingKey(null);
    }
  }, [activeRow, submittingKey, budgetManDaysInput, actualManDaysInput, pushToast]);

  const launchWorkflow = useCallback(
    (templateCode: string, row?: HubRow) => {
      const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === templateCode) || WORKFLOW_TEMPLATES[0];
      openStartWorkflow(
        tpl,
        row
          ? {
              title: row.title,
              customerName: row.customer,
              amount: row.amount,
              remark: `源自 PMP ${isDelivery ? '项目交付' : 'POC 测试'}：${row.code}`,
            }
          : undefined
      );
    },
    [openStartWorkflow, isDelivery]
  );

  const handleToggleChecklist = useCallback(
    async (row: HubRow, key: string) => {
      if (submittingKey) return;
      setSubmittingKey('handleToggleChecklist');
      try {
        const res = await toggleChecklistItem(row.id, key, { hub, currentRow: row });
        if (remoteOrders !== null) {
          patchOrderRow(row.id, {
            pmpChecks: res.pmpChecks,
            deliveryChecks: res.deliveryChecks ?? row.deliveryChecks,
            valueConfirmedAt: res.valueConfirmedAt ?? row.valueConfirmedAt,
            progress: res.progress,
          });
        } else {
          togglePmpCheck(hub, row.id, key);
        }
      } catch {
        pushToast('检查项未保存，请刷新核对', 'error');
      } finally {
        setSubmittingKey(null);
      }
    },
    [submittingKey, hub, remoteOrders, patchOrderRow, togglePmpCheck, pushToast]
  );

  const handleToggleKcp = useCallback(
    async (row: HubRow, kcpCode: KcpGateCode) => {
      if (submittingKey) return;
      setSubmittingKey('handleToggleKcp');
      try {
        const res = await toggleKcpGate(row.id, kcpCode, { currentRow: row });
        if (remoteOrders !== null) {
          patchOrderRow(row.id, {
            kcpGates: res.kcpGates,
            deliveryChecks: res.deliveryChecks ?? row.deliveryChecks,
            valueConfirmedAt: res.valueConfirmedAt ?? row.valueConfirmedAt,
          });
          pushToast(`已更新 ${kcpCode.toUpperCase()} 评审状态`, 'success');
        } else {
          toggleDeliveryKcp(row.id, kcpCode);
        }
      } catch {
        pushToast('评审未保存，请刷新核对', 'error');
      } finally {
        setSubmittingKey(null);
      }
    },
    [submittingKey, remoteOrders, patchOrderRow, toggleDeliveryKcp, pushToast]
  );

  const handleAdvanceStage = useCallback(async () => {
    if (!activeRow || submittingKey) return;
    setSubmittingKey('advance');
    try {
      const res = await advancePmpStage(activeRow.id, {
        hub,
        currentRow: activeRow,
        ironEnabled,
        ruleSet: deliveryRules,
      });
      if (!res.ok) {
        pushToast(res.message, 'warning');
        if (res.blockedBy === 'deliveryChecks') {
          setDrawerTab('review');
        }
        return;
      }
      if (remoteOrders !== null) {
        patchOrderRow(activeRow.id, {
          status: res.toStage || activeRow.status,
          progress: res.progress ?? activeRow.progress,
        });
        pushToast(res.message, 'success');
      } else {
        advanceHubStage(hub, activeRow.id, [...PMP_STEPS]);
      }
    } finally {
      setSubmittingKey(null);
    }
  }, [activeRow, submittingKey, hub, ironEnabled, remoteOrders, patchOrderRow, pushToast, advanceHubStage, deliveryRules]);

  const handleNotifyStakeholders = useCallback(async () => {
    if (!activeRow || submittingKey) return;
    const stakeholders = activeRow.pmpStakeholders || [];
    if (stakeholders.length === 0) {
      pushToast('请先添加至少 1 位项目干系人', 'warning');
      setAddStakeholderOpen(true);
      return;
    }
    setSubmittingKey('notify');
    try {
      const res = await notifyStakeholders(activeRow.id, {
        hub,
        mode: activeRow.pmpMeetingMode || '现场会议',
        location: activeRow.pmpMeetingLocation || '客户会议室',
        startDate: activeRow.pmpStartDate || activeRow.date,
        endDate: activeRow.pmpEndDate || activeRow.date,
        subject: `${activeRow.title} 启动会通知`,
        currentRow: activeRow,
      });
      if (remoteOrders !== null) {
        patchOrderRow(activeRow.id, { pmpStakeholders: res.stakeholders });
        pushToast(`${res.notifiedCount} 封通知待发送`, 'info');
      } else {
        notifyPmpStakeholders(hub, activeRow.id);
        updateHubRow(hub, activeRow.id, {
          pmpChecks: { ...(activeRow.pmpChecks || {}), stakeholderNotified: true },
          pmpExecSwitches: { ...(activeRow.pmpExecSwitches || {}), emailSentAt: res.sentAt },
        });
      }
    } catch {
      pushToast('通知未发送，请检查邮箱和邮件服务', 'error');
    } finally {
      setSubmittingKey(null);
    }
  }, [activeRow, submittingKey, hub, remoteOrders, patchOrderRow, pushToast, notifyPmpStakeholders, updateHubRow]);

  const handleAddStakeholder = useCallback(() => {
    if (!activeRow) return;
    if (remote && !/^[^ @]+@[^ @]+[.][^ @]+$/.test(newShEmail.trim())) {
      pushToast('请填写有效邮箱', 'warning');
      return;
    }
    if (!newShName.trim() || !newShRole.trim()) {
      pushToast('请填写干系人角色与姓名', 'warning');
      return;
    }
    const created: PmpStakeholder = {
      id: `sh-${Date.now()}`,
      side: newShSide,
      role: newShRole.trim(),
      name: newShName.trim(),
      title: newShRole.trim(),
      phone: newShPhone.trim() || '-',
      email: newShEmail.trim() || '-',
      notified: false,
    };
    patchOrderRow(activeRow.id, {
      pmpStakeholders: [...(activeRow.pmpStakeholders || []), created],
    });
    setNewShRole('');
    setNewShName('');
    setNewShPhone('');
    setNewShEmail('');
    setAddStakeholderOpen(false);
    pushToast(remote ? '已加入收件人列表' : `已添加干系人 ${created.name}`, 'info');
  }, [
    activeRow,
    newShSide,
    newShRole,
    newShName,
    newShPhone,
    newShEmail,
    patchOrderRow,
    pushToast,
  ]);

  const handleAssignTechLead = useCallback(
    async (techLeadId: string, techLeadName: string) => {
      if (submittingKey) return;
      setSubmittingKey('handleAssignTechLead');
      try {
        if (!activeRow) return;
        const cleanName = techLeadName.trim();
        if (!cleanName || cleanName === activeRow.pmpTechOwner) return;
        setTechLeadDraft(cleanName);
        const res = await assignTechLead(activeRow.id, techLeadId, {
          hub,
          techLeadName: cleanName,
        });
        patchOrderRow(activeRow.id, { pmpTechOwner: res.techLeadName });
        pushToast(`已指派 ${res.techLeadName} 为技术负责人`, 'success');
      } catch {
        pushToast('指派失败，请刷新核对', 'error');
      } finally {
        setSubmittingKey(null);
      }
    },
    [submittingKey, activeRow, hub, patchOrderRow, pushToast]
  );

  const handleSaveSchedule = async () => {
    if (!activeRow || submittingKey) return;
    const start = activeRow.pmpStartDate ?? activeRow.date;
    const end = activeRow.pmpEndDate ?? activeRow.date;
    if (!start || !end || end < start) {
      pushToast('请核对开始和验收日期', 'warning');
      return;
    }
    setSubmittingKey('schedule');
    try {
      await savePmpSchedule(activeRow);
      pushToast('已保存排期', 'success');
    } catch {
      setRevision(n => n + 1);
      pushToast('排期未保存，请刷新核对', 'error');
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleReportRisk = useCallback(async () => {
    if (!activeRow || submittingKey) return;
    if (!riskTitle.trim()) {
      pushToast('请填写风险具体描述', 'warning');
      return;
    }
    setSubmittingKey('risk');
    try {
      const ownerName = riskOwner.trim() || activeRow.pmpTechOwner || activeRow.owner;
      if (!Number.isInteger(riskDays) || riskDays < 1 || riskDays > 2147483647) {
        pushToast('预计影响工期须为正整数', 'warning');
        return;
      }
      const days = riskDays;
      const res = await reportPmpRisk(activeRow.id, {
        hub,
        level: riskLevel,
        title: riskTitle.trim(),
        impactDays: days,
        owner: ownerName,
      });
      if (remoteOrders !== null) {
        patchOrderRow(activeRow.id, {
          pmpRisks: [res.risk, ...(activeRow.pmpRisks || [])],
        });
        pushToast(`已上报风险「${res.risk.title}」`, 'warning');
      } else {
        addPmpRisk(hub, activeRow.id, {
          level: riskLevel as PmpRiskLog['level'],
          title: riskTitle.trim(),
          impactDays: days,
          owner: ownerName,
        });
      }
      setRiskTitle('');
      setRiskDays(3);
      setRiskModalOpen(false);
    } catch {
      pushToast('风险未保存，请刷新核对', 'error');
    } finally {
      setSubmittingKey(null);
    }
  }, [activeRow, submittingKey, riskTitle, riskOwner, riskDays, riskLevel, hub, remoteOrders, patchOrderRow, pushToast, addPmpRisk]);

  const resolveRisk = useCallback(
    async (row: HubRow, riskId: string) => {
      if (submittingKey) return;
      setSubmittingKey('resolveRisk');
      try {
        await resolvePmpRisk(row.id, riskId);
        const nextRisks = (row.pmpRisks || []).map((rk) =>
          rk.id === riskId ? { ...rk, status: '已化解' as const } : rk
        );
        patchOrderRow(row.id, { pmpRisks: nextRisks });
        pushToast('已标记风险化解', 'success');
      } catch {
        pushToast('风险状态未更新，请刷新核对', 'error');
      } finally {
        setSubmittingKey(null);
      }
    },
    [submittingKey, patchOrderRow, pushToast]
  );

  const handleSubmitReview = useCallback(async () => {
    if (!activeRow || submittingKey) return;
    setSubmittingKey('review');
    try {
      const scores = PMP_REVIEW_DIMENSIONS.map((label) => ({
        label,
        score: Math.min(5, Math.max(1, Math.round(reviewDraftScores[label] ?? 5))),
      }));
      const res = await submitCustomerReview(activeRow.id, scores, {
        hub,
        customerName: activeRow.customer,
        linkedContractCode: activeRow.linkedContractCode,
      });
      if (remoteOrders !== null) {
        patchOrderRow(activeRow.id, {
          pmpReviewScores: res.scores,
          pmpReviewScore: res.avgScore,
        });
        pushToast(
          res.source === 'remote'
            ? `客户满意度评价（${res.avgScore.toFixed(1)} 分）已提交`
            : res.fallbackReason || `满意度评价（${res.avgScore.toFixed(1)} 分）已记录`,
          'success'
        );
      } else {
        submitPmpReview(hub, activeRow.id, scores);
      }
    } catch {
      pushToast('评价未保存，请刷新核对', 'error');
    } finally {
      setSubmittingKey(null);
    }
  }, [activeRow, submittingKey, reviewDraftScores, hub, remoteOrders, patchOrderRow, submitPmpReview, pushToast]);

  const draftReviewList = useMemo(
    () =>
      PMP_REVIEW_DIMENSIONS.map((label) => ({
        label,
        score: reviewDraftScores[label] ?? 4.8,
      })),
    [reviewDraftScores]
  );

  const draftAvgScore = useMemo(() => {
    const sum = draftReviewList.reduce((acc, item) => acc + item.score, 0);
    return Number((sum / draftReviewList.length).toFixed(2));
  }, [draftReviewList]);

  const stageFilterOptions = useMemo(
    () => [
      { value: '全部', label: '全部', count: stageCounts['全部'] ?? sourceRows.length },
      ...PMP_STEPS.map((step) => ({
        value: step,
        label: step,
        count: stageCounts[step] || undefined,
      })),
    ],
    [stageCounts, sourceRows.length]
  );

  const mobileExtraFilterCount =
    (isDelivery && serviceMode !== '全部' ? 1 : 0) +
    (isDelivery && ironEnabled && onlyIronDelivery ? 1 : 0) +
    (onlyRisk ? 1 : 0);

  const retryOrders = () => setRevision((v) => v + 1);
  const hasProjectFilter = Boolean(mobileExtraFilterCount || keyword.trim() || stageTab !== '全部');
  const clearProjectFilters = () => {
    setServiceMode('全部');
    setStageTab('全部');
    setOnlyIronDelivery(false);
    setOnlyRisk(false);
    setKeyword('');
  };
  return (
    <PageShell>
      {/* 顶部 4 栏交付 / 测试全景指标带（手机/平板竖屏 2×2 紧凑矩阵） */}
      <MetricBand cols={4} className="[&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4">
        <MetricTile
          label={isDelivery ? '交付项目' : 'POC 测试项目'}
          value={metrics.total}
          unit="个"
          subLabel={`已完成 ${metrics.doneCount} 个`}
          icon={<ClipboardCheck className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
          onClick={() => {
            setStageTab('全部');
            setOnlyRisk(false);
          }}
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="活跃风险"
          value={metrics.activeRisks}
          unit="项"
          subLabel={metrics.activeRisks > 0 ? '跟进处理中' : '当前无风险'}
          icon={<ShieldAlert className="h-3.5 w-3.5" />}
          tone={metrics.activeRisks > 0 ? 'rose' : 'emerald'}
          highlight={metrics.activeRisks > 0}
          active={onlyRisk}
          onClick={() => setOnlyRisk((v) => !v)}
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="清单完成率"
          value={`${metrics.avgChecklistPct}%`}
          subLabel={`平均完成 ${metrics.avgDoneCount}/${checklistItems.length} 项`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={metrics.avgChecklistPct}
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="客户满意度"
          value={metrics.avgScore}
          unit="/ 5.0"
          subLabel="交付评价均分"
          icon={<Star className="h-3.5 w-3.5" />}
          tone="amber"
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
      </MetricBand>

      {/* 手机黄金双行 / 平板桌面单行筛选与主行动工具条 */}
      <FilterToolbar>
        {/* 手机端（<768px）黄金双行工具条 */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜单号 / 项目 / 客户"
              widthClass="w-full"
              className="min-w-0 flex-1"
            />
            {isDelivery && (
              <button
                type="button"
                aria-expanded={mobileFilterOpen}
                onClick={() => setMobileFilterOpen((v) => !v)}
                className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[9px] border px-2.5 text-xs font-semibold transition ${
                  mobileFilterOpen || mobileExtraFilterCount > 0
                    ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                    : 'border-[#D2DCE9] bg-white text-slate-600'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>筛选</span>
                {mobileExtraFilterCount > 0 && (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2356D8] px-1 text-[10px] font-bold leading-none text-white tabular-nums">
                    {mobileExtraFilterCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!remote) return launchWorkflow(isDelivery ? 'wf_delivery' : 'wf_test');
                setName('');
                setClientId('');
                setClients([]);
                setProvider('我司服务');
                setAmount('0');
                setCreating(true);
              }}
              className="oa-btn-create h-9 shrink-0 whitespace-nowrap px-3 text-xs"
            >
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              <span>{isDelivery ? '新增' : '新建'}</span>
            </button>
          </div>

          <AnimatePresence initial={false}>
            {isDelivery && mobileFilterOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                  <select
                    aria-label="服务模式"
                    value={serviceMode}
                    onChange={(e) => setServiceMode(e.target.value)}
                    className="h-8 flex-1 rounded-lg border border-[#D8E1EE] bg-white px-2 text-xs font-medium text-slate-700 outline-none focus:border-[#2356D8]"
                  >
                    <option value="全部">全部服务模式</option>
                    {channelEnabled && <option value="总代服务">总代服务</option>}
                    <option value="服务中心">服务中心</option>
                    {channelEnabled && <option value="渠道服务">渠道服务</option>}
                    <option value="原厂服务">原厂服务</option>
                    <option value="无服务">无服务</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setStageTemplateOpen(true)}
                    className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-[#D8E1EE] bg-white px-2.5 text-xs font-semibold text-slate-700"
                  >
                    <SlidersHorizontal className="h-3 w-3 text-[#2356D8]" />
                    <span>阶段配置</span>
                  </button>
                  {ironEnabled && (
                    <button
                      type="button"
                      aria-pressed={onlyIronDelivery}
                      onClick={() => setOnlyIronDelivery((v) => !v)}
                      className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition ${
                        onlyIronDelivery
                          ? 'bg-[#4338CA] text-white'
                          : 'bg-white text-[#3730A3] ring-1 ring-inset ring-indigo-200'
                      }`}
                    >
                      <IronTriangleGlyph className="h-3 w-3" />
                      <span>重点大项目</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-pressed={onlyRisk}
                    onClick={() => setOnlyRisk((v) => !v)}
                    className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition ${
                      onlyRisk
                        ? 'bg-[#DC2626] text-white'
                        : 'bg-white text-[#DC2626] ring-1 ring-inset ring-rose-200'
                    }`}
                  >
                    <AlertTriangle className="h-3 w-3" />
                    <span>仅看有风险</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="oa-scroll-fade-r no-scrollbar overflow-x-auto pr-7">
            <FilterPillGroup
              layoutId={`pmp-stages-mobile-${hub}`}
              value={stageTab}
              onChange={setStageTab}
              options={stageFilterOptions}
              className="!flex-nowrap w-max"
            />
          </div>
        </div>

        {/* 平板两行对齐 / 桌面单行完整工具条（零孤立换行、零退化） */}
        <div className="hidden flex-col gap-2 md:flex xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 xl:flex-nowrap">
            <FilterPillGroup
              layoutId={`pmp-stages-${hub}`}
              value={stageTab}
              onChange={setStageTab}
              options={stageFilterOptions}
            />

            {isDelivery && (
              <select
                aria-label="服务模式"
                value={serviceMode}
                onChange={(e) => setServiceMode(e.target.value)}
                className="hidden h-8 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs font-medium text-slate-700 outline-none transition hover:border-[#CBD5E1] focus:border-[#2356D8] focus:bg-white xl:block"
              >
                <option value="全部">全部服务</option>
                {channelEnabled && <option value="总代服务">总代服务</option>}
                <option value="服务中心">服务中心</option>
                {channelEnabled && <option value="渠道服务">渠道服务</option>}
                <option value="原厂服务">原厂服务</option>
                <option value="无服务">无服务</option>
              </select>
            )}

            {isDelivery && ironEnabled && (
              <button
                type="button"
                aria-pressed={onlyIronDelivery}
                onClick={() => setOnlyIronDelivery((v) => !v)}
                className={`hidden h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition xl:inline-flex ${
                  onlyIronDelivery
                    ? 'bg-[#4338CA] text-white shadow-sm'
                    : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] hover:bg-[#DCE7FF]'
                }`}
              >
                <IronTriangleGlyph className="h-3 w-3" />
                <span>重点大项目</span>
              </button>
            )}

            {onlyRisk && (
              <button
                type="button"
                onClick={() => setOnlyRisk(false)}
                className="hidden h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-rose-50 px-2.5 text-xs font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200 transition hover:bg-rose-100 xl:inline-flex"
              >
                <AlertTriangle className="h-3 w-3" />
                <span>有风险</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex w-full items-center justify-between gap-2 xl:w-auto xl:shrink-0">
            {/* 平板端次级筛选置左与搜索/新增左右齐平 */}
            <div className="flex items-center gap-1.5 xl:hidden">
              {isDelivery && (
                <select
                  aria-label="服务模式"
                  value={serviceMode}
                  onChange={(e) => setServiceMode(e.target.value)}
                  className="h-8 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs font-medium text-slate-700 outline-none transition hover:border-[#CBD5E1] focus:border-[#2356D8] focus:bg-white"
                >
                  <option value="全部">全部服务</option>
                  {channelEnabled && <option value="总代服务">总代服务</option>}
                  <option value="服务中心">服务中心</option>
                  {channelEnabled && <option value="渠道服务">渠道服务</option>}
                  <option value="原厂服务">原厂服务</option>
                  <option value="无服务">无服务</option>
                </select>
              )}
              {isDelivery && ironEnabled && (
                <button
                  type="button"
                  aria-pressed={onlyIronDelivery}
                  onClick={() => setOnlyIronDelivery((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition ${
                    onlyIronDelivery
                      ? 'bg-[#4338CA] text-white shadow-sm'
                      : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] hover:bg-[#DCE7FF]'
                  }`}
                >
                  <IronTriangleGlyph className="h-3 w-3" />
                  <span>重点大项目</span>
                </button>
              )}
              {onlyRisk && (
                <button
                  type="button"
                  onClick={() => setOnlyRisk(false)}
                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-rose-50 px-2.5 text-xs font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200 transition hover:bg-rose-100"
                >
                  <AlertTriangle className="h-3 w-3" />
                  <span>有风险</span>
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="ml-auto flex items-center gap-2">
              <SearchPillInput
                value={keyword}
                onChange={setKeyword}
                placeholder="单号 / 项目 / 客户"
                widthClass="w-48 lg:w-52 xl:w-48"
              />
              {isDelivery && (
                <button
                  type="button"
                  onClick={() => setStageTemplateOpen(true)}
                  className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>流程阶段配置</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!remote) return launchWorkflow(isDelivery ? 'wf_delivery' : 'wf_test');
                  setName('');
                  setClientId('');
                  setClients([]);
                  setProvider('我司服务');
                  setAmount('0');
                  setCreating(true);
                }}
                className="oa-btn-create h-8 whitespace-nowrap text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                <span>{isDelivery ? '新增交付' : '新增测试'}</span>
              </button>
            </div>
          </div>
        </div>
      </FilterToolbar>

      {/* PMP 七步可视化工作台（手机端精工交付卡片流 + 平板/桌面高密度主表） */}
      <DataTableCard>
        {/* 手机端（<768px）精工交付卡片流 */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {filteredRows.length === 0 ? (
            remote && (remoteOrders === null || !remoteOrders.length) && remoteLoading ? (
              <div className="divide-y divide-[#EDF2F7]" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="space-y-2.5 bg-white px-3.5 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 space-y-1.5">
                        <span className="oa-skeleton block h-4 w-3/4 rounded" />
                        <span className="oa-skeleton block h-3 w-1/2 rounded" />
                      </div>
                      <span className="oa-skeleton h-5 w-14 rounded-full" />
                    </div>
                    <span className="oa-skeleton block h-14 w-full rounded-lg" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-4 py-12 text-center text-xs text-slate-400">
            <div role="status">{ordersFailed ? '交付项目加载失败' : '暂无匹配的交付项目'}</div>
            {(ordersFailed || hasProjectFilter) && (
              <button type="button" onClick={ordersFailed ? retryOrders : clearProjectFilters} className="oa-btn-ghost mt-3 min-h-9 px-3 text-xs">
                {ordersFailed ? '重新加载' : '清空筛选条件'}
              </button>
            )}
              </div>
            )
          ) : (
            isMobile && filteredRows.map((row) => {
              const chk = summarizePmpChecklist(row, hub, deliveryRules);
              const openRisks = (row.pmpRisks || []).filter((rk) => rk.status === '跟进中');
              const grade = isDelivery ? resolveDeliveryGrade(row, deliveryRules.gradeThresholdsWan) : null;
              const stepIdx = Math.max(0, PMP_STEPS.indexOf(row.status as PmpStepName));
              const kcpDone = Object.values(row.kcpGates || {}).filter(Boolean).length;
              const showKcp =
                isDelivery && ironEnabled && isKcpRequiredForOrder(row, deliveryRules);

              return (
                <div
                  key={row.id}
                  onClick={() => openWorkspace(row.id, 'checklist')}
                  className="bg-white px-3.5 py-3.5 text-xs transition-colors active:bg-[#F5F8FF]"
                >
                  {/* 顶行：项目名 + SS/S/A/标准定级徽章 */}
                  <div className="flex items-start justify-between gap-2">
                    <button type="button" aria-haspopup="dialog" className="max-w-full rounded text-left min-w-0 flex-1 line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900">
                      {row.title}
                    </button>
                    <div className="shrink-0">
                      {grade ? (
                        <DeliveryGradeBadge grade={grade} />
                      ) : (
                        <StatusBadge value={row.status} />
                      )}
                    </div>
                  </div>

                  {/* 全宽元信息标签行（杜绝 KCP 孤立换行） */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <CodeChip
                      value={row.code}
                      onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                    />
                    {row.brand && <VendorLogo brand={row.brand} size="xs" variant="pill" />}
                    {row.subGroup && <StatusBadge value={row.subGroup} />}
                    {showKcp && <KcpProgressBadge done={kcpDone} />}
                    {openRisks.length > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                        <AlertTriangle className="h-2.5 w-2.5" />
                        <span>{openRisks.length} 风险</span>
                      </span>
                    )}
                  </div>

                  {/* 中区：紧凑 7 步进度轨 + 清单与门禁摘要微条 */}
                  <div className="mt-2.5 space-y-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 overflow-x-auto no-scrollbar">
                        <PmpStepTrack status={row.status} />
                      </div>
                      <span className="shrink-0 font-mono text-[10.5px] font-semibold tabular-nums text-slate-500">
                        {stepIdx + 1}/{PMP_STEPS.length}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#E8EEF5] pt-1.5 tabular-nums">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <div className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className={`h-full rounded-full ${
                              chk.pending === 0
                                ? 'bg-[#0F8A5F]'
                                : openRisks.length > 0
                                ? 'bg-[#D97706]'
                                : 'bg-[#2356D8]'
                            }`}
                            style={{ width: `${chk.pct}%` }}
                          />
                        </div>
                        <span className="truncate text-[11px] text-slate-600">
                          清单 <strong className="text-slate-900">{chk.done}/{chk.total}</strong>
                          {chk.nextPending ? ` · ${chk.nextPending.label}` : ' · 全项完成'}
                        </span>
                      </div>
                      {typeof row.pmpReviewScore === 'number' ? (
                        <StarRatingChip
                          score={row.pmpReviewScore}
                          className="shrink-0 text-[10.5px] font-semibold text-[#B45309]"
                        />
                      ) : (
                        <span className="shrink-0 text-[10.5px] text-slate-400">
                          {row.date.slice(5)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 底行：客户 + 交付工程师头像 + 工作台入口 */}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-medium text-slate-700">
                        {row.customer}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <AvatarChip name={row.owner} showName size="sm" />
                        {row.pmpTechOwner && row.pmpTechOwner !== row.owner && (
                          <span className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            技术 {row.pmpTechOwner}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                      <ActionPill
                        onClick={() => openWorkspace(row.id, 'checklist')}
                        className="min-h-[34px] px-3"
                      >
                        工作台
                      </ActionPill>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 平板与桌面主表（零退化） */}
        <div className="hidden overflow-x-auto md:block">
          <table className="oa-table w-full text-xs">
            <thead>
              <tr>
                <th className="whitespace-nowrap py-2.5 pl-4 pr-2 md:min-w-[210px] xl:min-w-[300px]">
                  {isDelivery ? '项目与定级' : '测试项目'}
                </th>
                <th className="whitespace-nowrap px-1.5 py-2.5 lg:px-2">客户与负责人</th>
                <th className="whitespace-nowrap px-1.5 py-2.5 lg:px-2">PMP 七步</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">清单进度</th>
                <th className="whitespace-nowrap py-2.5 pl-1.5 pr-4 text-right lg:pl-2">操作</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                remote && (remoteOrders === null || !remoteOrders.length) && remoteLoading ? (
                  <TableSkeletonRows cols={5} rows={6} />
                ) : (
                  <TableEmptyState
                    colSpan={5}
                    title={ordersFailed ? '交付项目加载失败' : '暂无匹配的交付项目'}
                    onReset={ordersFailed ? retryOrders : hasProjectFilter ? clearProjectFilters : undefined}
                    resetLabel={ordersFailed ? '重新加载' : '清空筛选条件'}
                  />
                )
              ) : (
                !isMobile && filteredRows.map((row) => {
                  const chk = summarizePmpChecklist(row, hub, deliveryRules);
                  const openRisks = (row.pmpRisks || []).filter((rk) => rk.status === '跟进中');
                  const grade = isDelivery ? resolveDeliveryGrade(row, deliveryRules.gradeThresholdsWan) : null;
                  const stepIdx = Math.max(0, PMP_STEPS.indexOf(row.status as PmpStepName));
                  const kcpDone = Object.values(row.kcpGates || {}).filter(Boolean).length;

                  return (
                    <tr
                      key={row.id}
                      onClick={() => openWorkspace(row.id, 'checklist')}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[270px] py-2.5 pl-4 pr-2 xl:max-w-[360px]">
                        <button type="button" aria-haspopup="dialog"
                          className="max-w-full rounded text-left truncate font-semibold text-slate-900 transition-colors group-hover:text-[#2356D8]"
                          title={row.title}
                        >
                          {row.title}
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          {row.brand && <VendorLogo brand={row.brand} size="xs" variant="pill" />}
                          {row.subGroup && <StatusBadge value={row.subGroup} />}
                          {grade && <DeliveryGradeBadge grade={grade} />}
                          {isDelivery && ironEnabled && isKcpRequiredForOrder(row, deliveryRules) && (
                            kcpDone <= 1 ? (
                              <span
                                title={`交付关卡已完成 ${kcpDone}/4`}
                                className="inline-flex h-[21px] items-center gap-1 rounded-[6px] border border-amber-200 bg-amber-50 px-1.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#B45309]"
                              >
                                <ShieldAlert className="h-3 w-3 shrink-0" />
                                <span>KCP {kcpDone}/4</span>
                              </span>
                            ) : (
                              <KcpProgressBadge done={kcpDone} />
                            )
                          )}
                        </div>
                      </td>

                      <td className="max-w-[140px] px-1.5 py-2.5 text-slate-700 lg:max-w-[165px] lg:px-2">
                        <div className="truncate font-medium text-slate-800" title={row.customer}>
                          {row.customer}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-slate-500">
                          <AvatarChip name={row.owner} showName size="sm" />
                          {row.pmpTechOwner && row.pmpTechOwner !== row.owner && (
                            <span className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                              技术 {row.pmpTechOwner}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-2 py-2.5">
                        <PmpStepTrack status={row.status} />
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums text-slate-400">
                          <span>第 {stepIdx + 1}/{PMP_STEPS.length} 步</span>
                          <span className="text-slate-300">·</span>
                          <span>计划 {row.date}</span>
                          <span className="font-semibold text-[#0F8A5F] xl:hidden">
                            · 清单 {chk.done}/{chk.total}
                          </span>
                          {openRisks.length > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626] ring-1 ring-inset ring-rose-200 xl:hidden">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              <span>{openRisks.length} 风险</span>
                            </span>
                          )}
                          {typeof row.pmpReviewScore === 'number' && (
                            <StarRatingChip
                              score={row.pmpReviewScore}
                              className="text-[10px] font-semibold text-[#B45309] xl:hidden"
                            />
                          )}
                        </div>
                      </td>

                      <td className="hidden max-w-[220px] px-2 py-2.5 xl:table-cell">
                        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                            <Check className="h-2.5 w-2.5 stroke-[2.8]" />
                            <span>已完 {chk.done}</span>
                          </span>
                          {chk.pending > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                              <Circle className="h-2 w-2" />
                              <span>未完 {chk.pending}</span>
                            </span>
                          ) : (
                            <span className="text-[10.5px] font-semibold text-[#0F8A5F]">全项完成</span>
                          )}
                          {openRisks.length > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-bold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              <span>{openRisks.length} 风险</span>
                            </span>
                          )}
                          {typeof row.pmpReviewScore === 'number' && (
                            <StarRatingChip
                              score={row.pmpReviewScore}
                              className="text-[10.5px] font-semibold text-[#B45309]"
                            />
                          )}
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[#EDF2F7]">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                chk.pending === 0
                                  ? 'bg-[#0F8A5F]'
                                  : openRisks.length > 0
                                  ? 'bg-[#D97706]'
                                  : 'bg-[#2356D8]'
                              }`}
                              style={{ width: `${chk.pct}%` }}
                            />
                          </div>
                          <span
                            className="truncate text-[10.5px] text-slate-500"
                            title={chk.nextPending ? chk.nextPending.label : '所有动作已完成'}
                          >
                            {chk.nextPending ? `下项：${chk.nextPending.label}` : '全部核对完成'}
                          </span>
                        </div>
                      </td>

                      <td
                        className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ActionPill onClick={() => openWorkspace(row.id, 'checklist')}>
                          工作台
                        </ActionPill>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter total={sourceRows.length} filteredTotal={filteredRows.length} />
      </DataTableCard>

      {/* PMP 七步极简交付工作台抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => {
          setQrReviewOpen(false);
          setActiveId(null);
          if (remote) setRevision(n => n + 1);
        }}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        badge={activeRow ? <StatusBadge value={activeRow.status} /> : undefined}
        tone={
          (activeRow?.pmpRisks || []).some((rk) => rk.status === '跟进中')
            ? 'rose'
            : activeRow?.status === '完成'
            ? 'emerald'
            : 'brand'
        }
        widthClass="max-w-4xl"
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
        headerExtra={
          activeRow && (!remote || activeRow.status !== '完成') ? (
            <div className="hidden items-center gap-1.5 sm:flex">
              <button
                type="button"
                onClick={() => {
                  setRiskOwner(activeRow.pmpTechOwner || activeRow.owner);
                  setRiskModalOpen(true);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#DC2626] px-2.5 text-[11.5px] font-semibold text-white shadow-sm transition hover:bg-[#B91C1C]"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>上报风险</span>
              </button>
              {!remote && (
              <button
                type="button"
                onClick={() =>
                  pushToast(`已将 ${activeRow.code} 升级至交付主管协调处理`, 'warning')
                }
                className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
              >
                升级协调
              </button>
              )}
              <button
                type="button"
                onClick={() => launchWorkflow('wf_client_op', activeRow)}
                className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
              >
                <Send className="h-3 w-3" />
                <span>转商机</span>
              </button>
            </div>
          ) : null
        }
        footer={
          activeRow ? (
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                <span>
                  第 <strong className="text-slate-900">{activeStepIdx + 1}/7</strong> 步 ·{' '}
                  <strong className="text-slate-900">{activeRow.status}</strong>
                </span>
                <span className="text-slate-300">|</span>
                <span>
                  已完成{' '}
                  <strong className="text-[#0F8A5F]">
                    {summarizePmpChecklist(activeRow, hub, deliveryRules).done}
                  </strong>{' '}
                  · 未完成{' '}
                  <strong className="text-[#2356D8]">
                    {summarizePmpChecklist(activeRow, hub, deliveryRules).pending}
                  </strong>
                </span>
                {nextGateInfo && !nextGateInfo.passed && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200">
                    <Lock className="h-3 w-3" />
                    <span>需先通过 {nextGateInfo.gate.code}</span>
                  </span>
                )}
              </div>

              {activeStepIdx < PMP_STEPS.length - 1 ? (
                <button
                  type="button"
                  disabled={!!submittingKey}
                  onClick={handleAdvanceStage}
                  className={
                    nextGateInfo && !nextGateInfo.passed
                      ? 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[9px] border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-[#B45309] transition hover:bg-amber-100/70 disabled:opacity-60 sm:h-8 sm:w-auto'
                      : 'oa-btn-brand h-9 w-full justify-center text-xs disabled:opacity-60 sm:h-8 sm:w-auto'
                  }
                >
                  {nextGateInfo && !nextGateInfo.passed ? (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      <span>先通过 {nextGateInfo.gate.code} 后推进</span>
                    </>
                  ) : (
                    <>
                      <span>推进至「{PMP_STEPS[activeStepIdx + 1]}」</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F8A5F]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>已终验归档</span>
                </span>
              )}
            </div>
          ) : null
        }
      >
        {activeRow && (() => {
          const reviewLocked = remote && (activeStepIdx < 5 || !!activeRow.pmpReviewScore);
          const chk = summarizePmpChecklist(activeRow, hub, deliveryRules);
          const openRisks = (activeRow.pmpRisks || []).filter((rk) => rk.status === '跟进中');
          const grade = isDelivery ? resolveDeliveryGrade(activeRow, deliveryRules.gradeThresholdsWan) : null;
          const kcpDone = IRON_DELIVERY_KCP_LIST.filter((k) =>
            Boolean(activeRow.kcpGates?.[k.key])
          ).length;
          const approvalState = (reviewApproval?.approvalStatus || '').toUpperCase();
          const approvalLabel =
            approvalState === 'APPROVED'
              ? '已通过'
              : approvalState === 'RUNNING'
              ? '审批中'
              : approvalState === 'REJECTED'
              ? '已驳回'
              : approvalState === 'CANCELLED'
              ? '已撤回'
              : '未发起';
          const approvalBadgeClass =
            approvalState === 'APPROVED'
              ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
              : approvalState === 'RUNNING'
              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
              : approvalState === 'REJECTED'
              ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
              : 'bg-slate-100 text-slate-600 ring-slate-200';
          const canStartReviewApproval =
            isDelivery &&
            activeRow.status === '复核' &&
            approvalState !== 'RUNNING' &&
            approvalState !== 'APPROVED';
          const execSwitchDone = PMP_EXEC_SWITCHES.filter((sw) =>
            Boolean(activeRow.pmpExecSwitches?.[sw.key])
          ).length;
          const stakeholders = activeRow.pmpStakeholders || [];
          const notifiedCount = stakeholders.filter((st) => st.notified).length;
          const showHandoverTab = isDelivery && ironEnabled && Boolean(activeRow.handoverSummary);

          return (
            <div className="space-y-4 text-xs">
              {/* 手机端快捷动作条（克制柔色语义按钮，一键上报风险 / 升级 / 转商机） */}
              {(!remote || activeRow.status !== '完成') && (
                <div className="flex flex-wrap items-center gap-2 sm:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setRiskOwner(activeRow.pmpTechOwner || activeRow.owner);
                      setRiskModalOpen(true);
                    }}
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-[9px] border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-[#DC2626] transition active:bg-rose-100"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>上报风险</span>
                  </button>
                  {!remote && (
                    <button
                      type="button"
                      onClick={() =>
                        pushToast(`已将 ${activeRow.code} 升级至交付主管协调处理`, 'warning')
                      }
                      className="oa-btn-ghost h-9 flex-1 px-2 text-xs"
                    >
                      升级协调
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => launchWorkflow('wf_client_op', activeRow)}
                    className="oa-btn-ghost h-9 flex-1 px-2 text-xs"
                  >
                    <Send className="h-3 w-3" />
                    <span>转商机</span>
                  </button>
                </div>
              )}

              {/* 顶部单层核心概览（零卡片套卡片，2×2 扁平极细分割网格） */}
              <DrawerSection>
                <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                    <RingGauge
                      value={chk.pct}
                      size={60}
                      strokeWidth={5.5}
                      color={
                        chk.pct >= 100
                          ? '#0F8A5F'
                          : openRisks.length > 0
                          ? '#D97706'
                          : '#2356D8'
                      }
                      subLabel="清单"
                    />
                    <div>
                      <div className="text-[11px] font-medium text-slate-400">动作进度</div>
                      <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                        <span className="text-base font-bold text-[#0F8A5F]">{chk.done}</span>
                        <span className="text-[11px] text-slate-400">已完成</span>
                        <span className="text-slate-300">/</span>
                        <span className="text-base font-bold text-[#2356D8]">{chk.pending}</span>
                        <span className="text-[11px] text-slate-400">未完成</span>
                      </div>
                      <div className="mt-1">
                        {openRisks.length > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
                            <AlertTriangle className="h-3 w-3" />
                            <span>{openRisks.length} 项风险跟进中</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>进度正常</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2.5 border-t border-[#EDF2F7] pt-3 sm:grid-cols-4 sm:border-t-0 sm:pt-0">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-400">负责人 / 技术</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <AvatarChip name={activeRow.owner} showName size="sm" />
                        {activeRow.pmpTechOwner && activeRow.pmpTechOwner !== activeRow.owner && (
                          <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {activeRow.pmpTechOwner}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-400">服务模式 / 定级</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="font-semibold text-slate-800">
                          {activeRow.subGroup || (isDelivery ? '标准交付' : 'POC 测试')}
                        </span>
                        {grade && <DeliveryGradeBadge grade={grade} />}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-400">合同额 / 计划</div>
                      <div className="mt-1 flex flex-wrap items-baseline gap-1.5 tabular-nums">
                        {activeRow.amount ? (
                          <span className="font-bold text-[#2356D8]">
                            ¥{(activeRow.amount / 10000).toFixed(1)}万
                          </span>
                        ) : null}
                        <span className="text-[11px] font-medium text-slate-500">
                          {activeRow.date}
                        </span>
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-400">客户满意度</div>
                      <div className="mt-1 font-semibold text-slate-800">
                        {activeRow.pmpReviewScore ? (
                          <StarRatingChip
                            score={activeRow.pmpReviewScore || 0}
                            suffix=" / 5.0"
                            className="font-bold text-[#D97706]"
                          />
                        ) : (
                          <span className="text-slate-400">未评价</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </DrawerSection>

              {/* 预算人天与实投人天校准条 */}
              {(() => {
                const budgetVal = Math.max(0, Number(budgetManDaysInput) || 0);
                const actualVal = Math.max(0, Number(actualManDaysInput) || 0);
                const isOver = budgetVal > 0 && actualVal > budgetVal;
                const ratioPct = budgetVal > 0 ? Math.round((actualVal / budgetVal) * 100) : 0;
                return (
                  <div
                    className={`flex flex-col gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:flex-row sm:items-center sm:justify-between ${
                      isOver
                        ? 'border-rose-200/90 bg-rose-50/40'
                        : 'border-[#E2E8F0] bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                        <Clock className="h-3.5 w-3.5 text-[#2356D8]" />
                        人天校准
                      </span>
                      {budgetVal > 0 && (
                        <ProgressBar
                          value={Math.min(100, ratioPct)}
                          showLabel={false}
                          widthClass="w-16"
                          tone={isOver ? 'rose' : ratioPct >= 85 ? 'amber' : 'brand'}
                        />
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ring-1 ring-inset ${
                          isOver
                            ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                            : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                        }`}
                      >
                        {budgetVal > 0
                          ? isOver
                            ? `超预算 +${Number((actualVal - budgetVal).toFixed(1))} 天`
                            : `消耗 ${ratioPct}%`
                          : '未设预算'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-600">
                        <span>预算</span>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={budgetManDaysInput}
                          onChange={(e) => setBudgetManDaysInput(e.target.value)}
                          className="oa-input h-7 w-16 px-2 py-0 text-right text-xs font-semibold tabular-nums"
                        />
                        <span className="text-slate-400">人天</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-600">
                        <span>实投</span>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={actualManDaysInput}
                          onChange={(e) => setActualManDaysInput(e.target.value)}
                          className="oa-input h-7 w-16 px-2 py-0 text-right text-xs font-semibold tabular-nums"
                        />
                        <span className="text-slate-400">人天</span>
                      </label>
                      <button
                        type="button"
                        disabled={submittingKey === 'manDays'}
                        onClick={() => void handleSaveManDays()}
                        className="oa-btn-brand h-7 px-2.5 text-[11px] active:scale-[0.98]"
                      >
                        {submittingKey === 'manDays' ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Save className="h-3 w-3" />
                        )}
                        <span>{submittingKey === 'manDays' ? '保存中' : '保存'}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* 七步贯通进度轨（手机端专属 7 等分紧凑轨零裁切，平板/桌面保持 DrawerStepRail） */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white px-2 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:hidden">
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="absolute left-3.5 right-3.5 top-[11px] h-[2px] rounded-full bg-[#E8EDF5]"
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${
                          activeRow.status === '完成'
                            ? 100
                            : Math.round((activeStepIdx / (PMP_STEPS.length - 1)) * 100)
                        }%`,
                        background: 'linear-gradient(90deg, #0F8A5F 0%, #2356D8 100%)',
                      }}
                    />
                  </div>
                  <div className="relative grid grid-cols-7 gap-0.5">
                    {PMP_STEPS.map((step, idx) => {
                      const isDone = activeRow.status === '完成' || idx < activeStepIdx;
                      const isCurrent = activeRow.status !== '完成' && idx === activeStepIdx;
                      return (
                        <div key={step} className="flex min-w-0 flex-col items-center text-center">
                          <span
                            className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-[7px] text-[10px] font-bold ${
                              isDone
                                ? 'bg-[#0F8A5F] text-white'
                                : isCurrent
                                ? 'bg-[#2356D8] text-white ring-4 ring-[#2356D8]/15'
                                : 'border border-[#D2DCE9] bg-white text-slate-400'
                            }`}
                          >
                            {isDone ? <Check className="h-3 w-3 stroke-[2.8]" /> : idx + 1}
                          </span>
                          <span
                            className={`mt-1.5 text-[10.5px] leading-none ${
                              isCurrent
                                ? 'font-bold text-[#1D46B8]'
                                : isDone
                                ? 'font-semibold text-slate-800'
                                : 'font-medium text-slate-400'
                            }`}
                          >
                            {step}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="hidden sm:block">
                <DrawerStepRail
                  steps={PMP_STEPS.map((s) => ({ key: s, label: s }))}
                  currentIndex={activeStepIdx}
                  completedAll={activeRow.status === '完成'}
                />
              </div>

              {/* 终验完成里程碑反馈 */}
              <AnimatePresence>
                {activeRow.status === '完成' && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.98, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0F8A5F] text-white shadow-[0_2px_10px_rgba(15,138,95,0.28)]">
                        <Check className="h-4 w-4 stroke-[2.8]" />
                      </span>
                      <div>
                        <div className="font-bold text-[#0F8A5F]">项目已终验归档</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-emerald-800/80">
                          <span>客户满意度</span>
                          {activeRow.pmpReviewScore ? <StarRatingChip
                            score={activeRow.pmpReviewScore || 0}
                            className="font-semibold text-[#B45309]"
                          /> : <span>未评价</span>}
                        </div>
                      </div>
                    </div>
                    {grade && <DeliveryGradeBadge grade={grade} />}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 交付复核审批状态栏（对接 GET /workflows/delivery-orders/:id/approval 与 wf_delivery） */}
              {isDelivery && (activeRow.status === '复核' || activeStepIdx >= 3 || Boolean(approvalState)) && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#DCE4F0] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-800">交付复核审批</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${approvalBadgeClass}`}
                    >
                      {approvalLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                      {approvalLoading ? '读取中' : approvalLabel}
                    </span>
                    {reviewApproval?.workflowId && (
                      <CodeChip
                        value={reviewApproval.workflowId}
                        onCopied={(v) => pushToast(`已复制流程单号 ${v}`, 'info')}
                      />
                    )}
                    {deliveryRules.requireReviewApprovalBeforePush &&
                      activeRow.status === '复核' &&
                      approvalState !== 'APPROVED' && (
                        <span className="text-[11px] text-amber-700">
                          审批通过后可推进至「推送」
                        </span>
                      )}
                  </div>
                  {canStartReviewApproval && (
                    <button
                      type="button"
                      disabled={submittingKey === 'deliveryApproval'}
                      onClick={() => void handleStartDeliveryApproval()}
                      className="oa-btn-brand h-7 px-3 text-[11.5px] disabled:opacity-60"
                    >
                      <Send className="h-3 w-3" />
                      <span>
                        {submittingKey === 'deliveryApproval'
                          ? '发起中...'
                          : approvalState === 'REJECTED'
                          ? '重新发起复核审批'
                          : '发起交付复核审批'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* KCP1~KCP4 交付控制点（手机端单层无嵌套手风琴，平板/桌面 4 栏卡片） */}
              {isDelivery && ironEnabled && isKcpRequiredForOrder(activeRow, deliveryRules) && (
                <DrawerSection
                  title="交付控制点（KCP1–KCP4）"
                  icon={<ShieldAlert className="h-3.5 w-3.5" />}
                  tone="indigo"
                  badge={<KcpProgressBadge done={kcpDone} />}
                  noPadding={isMobile}
                  extra={
                    showHandoverTab ? (
                      <button
                        type="button"
                        onClick={() => setDrawerTab('handover')}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3730A3] hover:underline"
                      >
                        <span>三方交接</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    ) : undefined
                  }
                >
                  {/* 手机端单层极细分割手风琴（零嵌套卡片） */}
                  <div className="divide-y divide-[#EDF2F7] sm:hidden">
                    {IRON_DELIVERY_KCP_LIST.map((kcp) => {
                      const passed = Boolean(activeRow.kcpGates?.[kcp.key]);
                      const isBlockingNext = nextGateInfo?.gate.key === kcp.key && !passed;
                      const expanded = openKcpKey === kcp.key;
                      const disabled =
                        !!submittingKey || (remote && nextGateInfo?.gate.key !== kcp.key);

                      return (
                        <div key={kcp.key} className="bg-white">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() =>
                              setOpenKcpKey((cur) => (cur === kcp.key ? null : kcp.key))
                            }
                            className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition ${
                              passed
                                ? 'bg-emerald-50/35'
                                : isBlockingNext
                                ? 'bg-amber-50/40'
                                : 'bg-white'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                  passed
                                    ? 'bg-[#0F8A5F] text-white'
                                    : isBlockingNext
                                    ? 'bg-[#D97706] text-white'
                                    : 'bg-[#2356D8] text-white'
                                }`}
                              >
                                {kcp.code}
                              </span>
                              <span className="truncate text-xs font-bold text-slate-900">
                                {kcp.title}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold ${
                                  passed ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                                }`}
                              >
                                {passed ? (
                                  <>
                                    <Check className="h-3 w-3 stroke-[2.6]" />
                                    <span>已通过</span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-2.5 w-2.5" />
                                    <span>进「{kcp.pmpGateBeforeStage}」前</span>
                                  </>
                                )}
                              </span>
                              <ChevronDown
                                className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                                  expanded ? 'rotate-180' : ''
                                }`}
                              />
                            </div>
                          </button>

                          <AnimatePresence initial={false}>
                            {expanded && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                                className="overflow-hidden border-t border-[#EDF2F7] bg-[#FAFBFD]"
                              >
                                <div className="space-y-2 px-3 py-2.5 text-[11.5px]">
                                  <div className="text-slate-700">{kcp.criteria}</div>
                                  <div className="text-[11px] text-slate-500">
                                    留证要求：{kcp.evidence}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={disabled}
                                    aria-pressed={passed}
                                    onClick={() => handleToggleKcp(activeRow, kcp.key)}
                                    className={`mt-1 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-50 ${
                                      passed
                                        ? 'border border-emerald-200 bg-white text-[#0F8A5F]'
                                        : 'bg-[#2356D8] text-white active:bg-[#1B44B0]'
                                    }`}
                                  >
                                    {passed ? (
                                      <>
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        <span>评审已通过（点击撤销）</span>
                                      </>
                                    ) : (
                                      <>
                                        <ShieldAlert className="h-3.5 w-3.5" />
                                        <span>确认通过 {kcp.code} 评审</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      );
                    })}
                  </div>

                  {/* 平板与桌面 4 列卡片 */}
                  <div className="hidden grid-cols-2 gap-2 sm:grid md:grid-cols-4">
                    {IRON_DELIVERY_KCP_LIST.map((kcp) => {
                      const passed = Boolean(activeRow.kcpGates?.[kcp.key]);
                      const isBlockingNext = nextGateInfo?.gate.key === kcp.key && !passed;
                      return (
                        <button
                          key={kcp.key}
                          type="button"
                          disabled={!!submittingKey || (remote && nextGateInfo?.gate.key !== kcp.key)}
                          aria-pressed={passed}
                          onClick={() => handleToggleKcp(activeRow, kcp.key)}
                          title={`${kcp.criteria}（留证：${kcp.evidence}）`}
                          className={`group rounded-xl border p-2.5 text-left transition ${
                            passed
                              ? 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-300'
                              : isBlockingNext
                              ? 'border-amber-300 bg-amber-50/40 hover:border-[#2356D8] hover:bg-white'
                              : 'border-[#DCE7FE] bg-[#FAFBFD] hover:border-[#2356D8] hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                passed
                                  ? 'bg-[#0F8A5F] text-white'
                                  : isBlockingNext
                                  ? 'bg-[#D97706] text-white'
                                  : 'bg-[#2356D8] text-white'
                              }`}
                            >
                              {kcp.code}
                            </span>
                            <span
                              className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${
                                passed ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                              }`}
                            >
                              {passed ? (
                                <>
                                  <Check className="h-3 w-3 stroke-[2.6]" />
                                  <span>已通过</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="h-2.5 w-2.5" />
                                  <span>进「{kcp.pmpGateBeforeStage}」前</span>
                                </>
                              )}
                            </span>
                          </div>
                          <div className="mt-1.5 truncate font-bold text-slate-900">{kcp.title}</div>
                          <div className="mt-0.5 truncate text-[10px] text-slate-500">
                            {kcp.evidence}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {activeRow.kcpGates?.kcp3 && !activeRow.kcpGates?.kcp4 && (
                    <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-[#92400E]">
                      上线成效已确认（{activeRow.valueConfirmedAt || getTodayStr()}），请在 1 个月内完成 KCP4 终验签字
                    </div>
                  )}
                </DrawerSection>
              )}

              {/* 抽屉内页签（手机单行无滚动条横滑） */}
              <div className="-mx-0.5 min-w-0 overflow-x-auto px-0.5">
                <SegmentedTabs
                  layoutId="pmp-drawer-tabs"
                  value={drawerTab}
                  onChange={(v) => setDrawerTab(v as DrawerTabKey)}
                  className="!flex-nowrap max-w-full [&_button]:min-h-8 [&_button]:focus-visible:ring-inset"
                  options={[
                    { value: 'checklist', label: `执行清单 (${chk.done}/${chk.total})` },
                    ...(showHandoverTab ? [{ value: 'handover', label: '三方交接' }] : []),
                    { value: 'kickoff', label: `启动会与干系人 (${stakeholders.length})` },
                    { value: 'review', label: '验收与评价' },
                    ...(!isDelivery && loanEnabled ? [{ value: 'loans', label: '借测记录' }] : []),
                  ]}
                />
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={drawerTab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                >
                  {!isDelivery && loanEnabled && drawerTab === 'loans' && <PocLoans key={activeRow.id} id={activeRow.id} />}
                  {/* 页签一：执行清单与风险 */}
                  {drawerTab === 'checklist' && (
                    <div className="space-y-4">
                      {/* 风险阻塞记录 */}
                      {(activeRow.pmpRisks || []).length > 0 && (
                        <DrawerSection
                          title="风险与阻塞"
                          icon={<AlertTriangle className="h-3.5 w-3.5" />}
                          tone="rose"
                          badge={
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-inset ring-rose-200">
                              {openRisks.length} 跟进中 / {(activeRow.pmpRisks || []).length} 总计
                            </span>
                          }
                          extra={
                            <button
                              type="button"
                              onClick={() => {
                                setRiskOwner(activeRow.pmpTechOwner || activeRow.owner);
                                setRiskModalOpen(true);
                              }}
                              className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                            >
                              + 上报新风险
                            </button>
                          }
                        >
                          <div className="divide-y divide-[#F1F5F9]">
                            {(activeRow.pmpRisks || []).map((rk) => (
                              <div
                                key={rk.id}
                                className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {(rk.level as string) === '阻塞风险' ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-[#DC2626] px-2 py-0.5 text-[10.5px] font-semibold text-white">
                                        <AlertTriangle className="h-3 w-3" />
                                        <span>阻塞风险</span>
                                      </span>
                                    ) : (
                                      <StatusBadge value={rk.level} />
                                    )}
                                    <span
                                      className={`font-semibold ${
                                        rk.status === '跟进中'
                                          ? 'text-slate-900'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {rk.title}
                                    </span>
                                  </div>
                                  <div className="mt-1 text-[11px] tabular-nums text-slate-500">
                                    {rk.impactDays > 0 && `影响 ${rk.impactDays} 天 · `}
                                    {rk.owner && `责任人 ${rk.owner} · `}{rk.createdAt}
                                  </div>
                                </div>
                                {rk.status === '跟进中' ? (
                                  <button
                                    type="button"
                                    onClick={() => resolveRisk(activeRow, rk.id)}
                                    className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200 transition hover:bg-emerald-100"
                                  >
                                    标记已化解
                                  </button>
                                ) : (
                                  <StatusBadge value="已化解" />
                                )}
                              </div>
                            ))}
                          </div>
                        </DrawerSection>
                      )}

                      {/* 精简核对清单（支持 全部 / 未完成 / 已完成 一键切换） */}
                      <DrawerSection
                        title="执行核对清单"
                        icon={<ClipboardCheck className="h-3.5 w-3.5" />}
                        tone="brand"
                        badge={
                          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#1D46B8]">
                            {chk.pct}%
                          </span>
                        }
                        extra={
                          <div className="inline-flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-0.5 text-[11px] tabular-nums">
                            {(
                              [
                                ['all', `全部 ${chk.total}`],
                                ['pending', `未完成 ${chk.pending}`],
                                ['done', `已完成 ${chk.done}`],
                              ] as const
                            ).map(([mode, label]) => (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={checkFilter === mode}
                                onClick={() => setCheckFilter(mode)}
                                className={`min-h-8 rounded-md px-2 py-0.5 font-semibold transition ${
                                  checkFilter === mode
                                    ? 'bg-white text-[#1D46B8] shadow-sm'
                                    : 'text-slate-500 hover:text-slate-800'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        }
                      >
                        {checkFilter === 'pending' && chk.pending === 0 ? (
                          <div className="flex items-center justify-center gap-2 py-6 text-xs font-medium text-[#0F8A5F]">
                            <CheckCircle2 className="h-4 w-4" />
                            <span>所有执行动作已全部完成</span>
                          </div>
                        ) : checkFilter === 'done' && chk.done === 0 ? (
                          <div className="py-6 text-center text-xs text-slate-400">
                            暂未勾选已完成项
                          </div>
                        ) : (
                          <div className="divide-y divide-[#EDF2F7] sm:divide-y-0 sm:space-y-4">
                            {PHASE_GROUPS.map((group) => {
                              const allGroupItems = checklistItems.filter(
                                (it) => it.phase === group.phase
                              );
                              const groupDone = allGroupItems.filter((it) =>
                                Boolean(activeRow.pmpChecks?.[it.key])
                              ).length;
                              const visibleItems = allGroupItems.filter((it) => {
                                const checked = Boolean(activeRow.pmpChecks?.[it.key]);
                                if (checkFilter === 'pending') return !checked;
                                if (checkFilter === 'done') return checked;
                                return true;
                              });
                              if (visibleItems.length === 0) return null;
                              const phaseOpen =
                                !isMobile ||
                                checkFilter !== 'all' ||
                                Boolean(openPhaseMap[group.phase]);

                              return (
                                <div key={group.phase} className="first:pt-0 sm:border-0">
                                  <button
                                    type="button"
                                    aria-expanded={phaseOpen}
                                    disabled={!isMobile || checkFilter !== 'all'}
                                    onClick={() => {
                                      if (!isMobile) return;
                                      setOpenPhaseMap((prev) => ({
                                        ...prev,
                                        [group.phase]: !prev[group.phase],
                                      }));
                                    }}
                                    className="flex min-h-[42px] w-full items-center justify-between gap-2 py-2.5 text-left sm:mb-2 sm:min-h-0 sm:cursor-default sm:p-0"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1D46B8] sm:bg-[#F1F5F9] sm:text-slate-600">
                                        {group.phase}
                                      </span>
                                      <span className="text-[12px] font-semibold text-slate-800">
                                        {group.label}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`font-mono text-[11px] font-semibold tabular-nums ${
                                          groupDone === allGroupItems.length
                                            ? 'text-[#0F8A5F]'
                                            : 'text-slate-500'
                                        }`}
                                      >
                                        {groupDone}/{allGroupItems.length}
                                      </span>
                        {isMobile && checkFilter === 'all' && (
                          <ChevronDown className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-200 ${phaseOpen ? 'rotate-180' : ''}`} />
                        )}
                                    </div>
                                  </button>

                                  <AnimatePresence initial={false}>
                                    {phaseOpen && (
                                      <motion.div
                                        initial={isMobile ? { height: 0, opacity: 0 } : false}
                                        animate={{ height: 'auto', opacity: 1 }}
                                        exit={isMobile ? { height: 0, opacity: 0 } : undefined}
                                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                                        className="overflow-hidden border-t border-[#EDF2F7] p-2 sm:border-0 sm:p-0"
                                      >
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                          {visibleItems.map((item) => {
                                            const checked = Boolean(activeRow.pmpChecks?.[item.key]);
                                            return (
                                              <button
                                                key={item.key}
                                                type="button"
                                                role="checkbox"
                                                aria-checked={checked}
                                                disabled={
                                                  !!submittingKey ||
                                                  (remote && !group.phase.endsWith(activeRow.status))
                                                }
                                                onClick={() => handleToggleChecklist(activeRow, item.key)}
                                                className={`group flex min-h-[42px] items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition sm:min-h-0 ${
                                                  checked
                                                    ? 'border-emerald-200/90 bg-emerald-50/35 hover:border-emerald-300'
                                                    : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD] hover:bg-[#F8FAFF]'
                                                }`}
                                              >
                                                <div className="flex min-w-0 items-center gap-2.5">
                                                  <span
                                                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
                                                      checked
                                                        ? 'bg-[#0F8A5F] text-white shadow-[0_2px_6px_rgba(15,138,95,0.22)]'
                                                        : 'border-2 border-[#CBD5E1] bg-white text-transparent group-hover:border-[#2356D8]'
                                                    }`}
                                                  >
                                                    {checked ? (
                                                      <Check className="h-3 w-3 stroke-[3]" />
                                                    ) : (
                                                      <Circle className="h-2 w-2" />
                                                    )}
                                                  </span>
                                                  <span className="truncate font-medium text-slate-800">
                                                    {item.label}
                                                  </span>
                                                </div>
                                                <span
                                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                                    checked
                                                      ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80'
                                                      : 'bg-slate-100 text-slate-500'
                                                  }`}
                                                >
                                                  {checked ? '已完成' : '未完成'}
                                                </span>
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </motion.div>
                                    )}
                                  </AnimatePresence>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </DrawerSection>

                      {!remote && <>
                      {/* 二级辅助能力按需展开：现场开关、实际人天与实施进展 */}
                      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                        <button
                          type="button"
                          aria-expanded={execPanelOpen}
                          onClick={() => setExecPanelOpen((v) => !v)}
                          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-[#FAFBFD]"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-800">现场开关与实施进展</span>
                            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#1D46B8]">
                              开关 {execSwitchDone}/{PMP_EXEC_SWITCHES.length}
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-slate-600 tabular-nums">
                              实耗 {activeRow.pmpActualDays ?? 3} 人天
                            </span>
                            {(activeRow.pmpFollowLogs || []).length > 0 && (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#0F8A5F]">
                                {(activeRow.pmpFollowLogs || []).length} 条进展
                              </span>
                            )}
                          </div>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                              execPanelOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        <AnimatePresence initial={false}>
                          {execPanelOpen && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                              className="overflow-hidden border-t border-[#EDF2F7]"
                            >
                              <div className="space-y-3 p-4">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-medium text-slate-500">
                                    现场核对项
                                  </span>
                                  <div className="flex items-center gap-1.5 text-[11px]">
                                    <span className="text-slate-500">实际耗用</span>
                                    <input aria-label="实际投入人天"
                                      type="number"
                                      min={0}
                                      step={0.5}
                                      value={activeRow.pmpActualDays ?? 3}
                                      onChange={(e) =>
                                        patchOrderRow(activeRow.id, {
                                          pmpActualDays: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="oa-input h-6 w-16 px-1.5 py-0 text-right font-mono text-xs tabular-nums"
                                    />
                                    <span className="text-slate-400">人天</span>
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                  {PMP_EXEC_SWITCHES.map(({ key, label }) => {
                                    const on = Boolean(activeRow.pmpExecSwitches?.[key]);
                                    return (
                                      <button
                                        key={key}
                                        type="button"
                                        aria-pressed={on}
                                        onClick={() =>
                                          patchOrderRow(activeRow.id, {
                                            pmpExecSwitches: {
                                              ...(activeRow.pmpExecSwitches || {}),
                                              [key]: !on,
                                            },
                                          })
                                        }
                                        className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs transition ${
                                          on
                                            ? 'border-emerald-200 bg-emerald-50/50 text-[#0F8A5F]'
                                            : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#C7D8FE]'
                                        }`}
                                      >
                                        <span className="font-medium">{label}</span>
                                        <span
                                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                            on
                                              ? 'bg-[#0F8A5F] text-white'
                                              : 'bg-slate-100 text-slate-400'
                                          }`}
                                        >
                                          {on ? '是' : '否'}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>

                                <div className="border-t border-[#EDF2F7] pt-3">
                                  <div className="flex gap-2">
                                    <input aria-label="今日实施进展"
                                      value={followDraft}
                                      onChange={(e) => setFollowDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.nativeEvent.isComposing) return;
                                        if (e.key === 'Enter' && followDraft.trim()) {
                                          const text = followDraft.trim();
                                          if (remoteOrders !== null) {
                                            patchOrderRow(activeRow.id, {
                                              pmpFollowLogs: [
                                                {
                                                  id: `fl-${Date.now()}`,
                                                  date: getTodayStr(),
                                                  operator: activeRow.pmpTechOwner || activeRow.owner,
                                                  content: text,
                                                },
                                                ...(activeRow.pmpFollowLogs || []),
                                              ],
                                            });
                                            pushToast('已记录实施进展', 'success');
                                          } else {
                                            addPmpFollowLog(hub, activeRow.id, text);
                                          }
                                          setFollowDraft('');
                                        }
                                      }}
                                      placeholder="输入今日实施进展、上线结果或遗留事项"
                                      className="oa-input h-8 flex-1 py-1 text-xs"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!followDraft.trim()) return;
                                        const text = followDraft.trim();
                                        if (remoteOrders !== null) {
                                          patchOrderRow(activeRow.id, {
                                            pmpFollowLogs: [
                                              {
                                                id: `fl-${Date.now()}`,
                                                date: getTodayStr(),
                                                operator: activeRow.pmpTechOwner || activeRow.owner,
                                                content: text,
                                              },
                                              ...(activeRow.pmpFollowLogs || []),
                                            ],
                                          });
                                          pushToast('已记录实施进展', 'success');
                                        } else {
                                          addPmpFollowLog(hub, activeRow.id, text);
                                        }
                                        setFollowDraft('');
                                      }}
                                      className="oa-btn-brand h-8 px-3 text-xs"
                                    >
                                      记录进展
                                    </button>
                                  </div>
                                  {(activeRow.pmpFollowLogs || []).length > 0 && (
                                    <div className="mt-2.5 divide-y divide-[#EDF2F7]">
                                      {(activeRow.pmpFollowLogs || []).map((lg) => (
                                        <div
                                          key={lg.id}
                                          className="flex items-start justify-between gap-2 py-2 text-[11.5px]"
                                        >
                                          <div className="min-w-0">
                                            <span className="font-semibold text-slate-800">
                                              {lg.operator}：
                                            </span>
                                            <span className="text-slate-600">{lg.content}</span>
                                          </div>
                                          <span className="shrink-0 tabular-nums text-slate-400">
                                            {lg.date}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      </>}
                      {activeRow.extra && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-slate-600">
                          <span>{activeRow.extra}</span>
                          <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                            计划 {activeRow.date}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 页签二：三方交接清单（仅 ironEnabled 开启且有交接数据时可见） */}
                  {drawerTab === 'handover' && showHandoverTab && activeRow.handoverSummary && (
                    <DrawerSection
                      title="三方交接清单"
                      icon={<Users className="h-3.5 w-3.5" />}
                      tone="indigo"
                      badge={grade ? <DeliveryGradeBadge grade={grade} /> : undefined}
                      extra={
                        activeRow.handoverSummary.signedAt ? (
                          <span className="text-[11px] tabular-nums text-slate-400">
                            签认于 {activeRow.handoverSummary.signedAt}
                          </span>
                        ) : undefined
                      }
                    >
                      <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                        <div className="pb-3 sm:pb-0 sm:pr-4">
                          <div className="text-[11px] font-medium text-slate-400">客户目标</div>
                          <div className="mt-1.5 leading-relaxed text-slate-800">
                            {activeRow.handoverSummary.clientGoal}
                          </div>
                        </div>
                        <div className="py-3 sm:px-4 sm:py-0">
                          <div className="text-[11px] font-medium text-slate-400">方案与边界</div>
                          <div className="mt-1.5 leading-relaxed text-slate-800">
                            {activeRow.handoverSummary.solutionBoundary}
                          </div>
                        </div>
                        <div className="pt-3 sm:pl-4 sm:pt-0">
                          <div className="text-[11px] font-medium text-slate-400">POC 结论</div>
                          <div className="mt-1.5 leading-relaxed text-slate-800">
                            {activeRow.handoverSummary.pocConclusion}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#EDF2F7] pt-3 text-[11.5px] text-slate-600">
                        <span>
                          销售 <strong className="text-slate-900">{activeRow.handoverSummary.salesOwner}</strong>
                        </span>
                        <span className="text-slate-300">/</span>
                        <span>
                          售前 <strong className="text-slate-900">{activeRow.handoverSummary.preSalesOwner}</strong>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#2356D8]" />
                        <span>
                          交付 <strong className="text-slate-900">{activeRow.handoverSummary.deliveryOwner}</strong>
                        </span>
                      </div>
                    </DrawerSection>
                  )}

                  {/* 页签三：启动会、技术派工与干系人一键通知 */}
                  {drawerTab === 'kickoff' && (
                    <div className="space-y-4">
                      <DrawerSection
                        title="启动会排期与技术负责人"
                        extra={remote && activeRow.status !== '完成' ? (
                          <button type="button" aria-busy={submittingKey === 'schedule'} className="oa-btn-brand text-xs" disabled={!!submittingKey} onClick={handleSaveSchedule}>{submittingKey === 'schedule' ? '保存中' : '保存排期'}</button>
                        ) : undefined}
                        icon={<Layers className="h-3.5 w-3.5" />}
                        tone="brand"
                      >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-500">会议方式</label>
                            <select aria-label="会议方式"
                              value={activeRow.pmpMeetingMode || '现场会议'}
                              onChange={(e) =>
                                patchOrderRow(activeRow.id, {
                                  pmpMeetingMode: e.target.value as HubRow['pmpMeetingMode'],
                                })
                              }
                              className="oa-input h-8 py-1 text-xs"
                            >
                              <option value="现场会议">现场会议</option>
                              <option value="视频会议">视频会议</option>
                              <option value="电话沟通">电话沟通</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-500">计划开始</label>
                            <input aria-label="计划开始"
                              type="date"
                              value={activeRow.pmpStartDate || activeRow.date}
                              onChange={(e) =>
                                patchOrderRow(activeRow.id, { pmpStartDate: e.target.value })
                              }
                              className="oa-input h-8 py-1 text-xs tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-500">计划验收</label>
                            <input aria-label="计划验收"
                              type="date"
                              min={activeRow.pmpStartDate || activeRow.date}
                              value={activeRow.pmpEndDate || activeRow.date}
                              onChange={(e) =>
                                patchOrderRow(activeRow.id, { pmpEndDate: e.target.value })
                              }
                              className="oa-input h-8 py-1 text-xs tabular-nums"
                            />
                            {(activeRow.pmpEndDate || activeRow.date) < (activeRow.pmpStartDate || activeRow.date) && (
                              <div role="alert" className="mt-1 text-xs text-[#DC2626]">验收日期不能早于开始日期</div>
                            )}
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-[11px] text-slate-500">
                              会议地点 / 会议号
                            </label>
                            <input
                              aria-label="会议地点" value={activeRow.pmpMeetingLocation ?? (remote ? '' : '客户会议室')}
                              onChange={(e) =>
                                patchOrderRow(activeRow.id, {
                                  pmpMeetingLocation: e.target.value,
                                })
                              }
                              className="oa-input h-8 py-1 text-xs"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-500">
                              技术负责人
                            </label>
                            {remote ? (
                              <select className="oa-input h-8 py-1 text-xs" aria-label="技术负责人"
                                disabled={!assignees.length || !!submittingKey || activeRow.status === '完成'}
                                value={assignees.find(person => person.name === activeRow.pmpTechOwner)?.id || ''}
                                onChange={e => {
                                  const person = assignees.find(item => item.id === e.target.value);
                                  if (person) void handleAssignTechLead(person.id, person.name);
                                }}>
                                <option value="">{activeRow.pmpTechOwner || '请选择'}</option>
                                {assignees.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
                              </select>
                            ) : (
                            <input
                              aria-label="技术负责人"
                              value={techLeadDraft}
                              onChange={(e) => setTechLeadDraft(e.target.value)}
                              onBlur={() => handleAssignTechLead(techLeadDraft, techLeadDraft)}
                              onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            e.currentTarget.blur();
                          }
                              }}
                              className="oa-input h-8 py-1 text-xs"
                            />
                            )}
                          </div>
                        </div>

                        {/* 智能派工推荐条（hr.core 关闭时自动隐藏） */}
                        {!remote && hrEnabled && dispatchRecs.length > 0 && (
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#EDF2F7] pt-3 text-[11px]">
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                              <Sparkles className="h-3 w-3 text-[#2356D8]" />
                              <span>推荐派工</span>
                            </span>
                            {dispatchRecs.map((rec) => {
                              const currentLead = activeRow.pmpTechOwner || activeRow.owner;
                              const selected = currentLead === rec.name;
                              return (
                                <button
                                  key={rec.empId}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => handleAssignTechLead(rec.empId, rec.name)}
                                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition ${
                                    selected
                                      ? 'bg-[#2356D8] font-semibold text-white'
                                      : rec.isHeavyLoad
                                      ? 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80 hover:bg-amber-100/70'
                                      : 'bg-[#F8FAFC] text-slate-700 ring-1 ring-inset ring-[#DCE3EE] hover:border-[#2356D8] hover:text-[#2356D8]'
                                  }`}
                                >
                                  {selected && <Check className="h-2.5 w-2.5 stroke-[2.8]" />}
                                  <span>{rec.name}</span>
                                  <span className="opacity-75">· {rec.matchedCertText}</span>
                                  <span className="opacity-75 tabular-nums">({rec.loadText})</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                      {!remote && <>
                        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-[#EDF2F7] pt-3 sm:grid-cols-2">
                          <label className="flex cursor-pointer focus-within:ring-2 focus-within:ring-[#2356D8] items-center justify-between gap-2 rounded-lg border border-dashed border-[#C7D8FE] bg-[#F8FAFF] px-3 py-2 transition hover:bg-[#EEF3FF]">
                            <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-slate-700">
                              {activeRow.pmpTopologyFile ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                              ) : (
                                <Upload className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                              )}
                              <span className="truncate">
                                现网拓扑图：{activeRow.pmpTopologyFile || '选择文件'}
                              </span>
                            </span>
                            <span className="shrink-0 rounded bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE]">
                              {activeRow.pmpTopologyFile ? '替换' : '上传'}
                            </span>
                            <input aria-label="选择现网拓扑图"
                              type="file"
                              className="sr-only"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.currentTarget.value = '';
                                if (!f) return;
                                patchOrderRow(activeRow.id, {
                                  pmpTopologyFile: f.name,
                                  pmpChecks: { ...(activeRow.pmpChecks || {}), topoUploaded: true },
                                });
                                if (remoteOrders !== null) {
                                  void toggleChecklistItem(activeRow.id, 'topoUploaded', {
                                    hub,
                                    currentRow: activeRow,
                                    checked: true,
                                  });
                                }
                                pushToast(`已选择现网拓扑图：${f.name}`, 'success');
                              }}
                            />
                          </label>
                          <label className="flex cursor-pointer focus-within:ring-2 focus-within:ring-[#2356D8] items-center justify-between gap-2 rounded-lg border border-dashed border-[#C7D8FE] bg-[#F8FAFF] px-3 py-2 transition hover:bg-[#EEF3FF]">
                            <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-slate-700">
                              {activeRow.pmpPlanFile ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                              ) : (
                                <Upload className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                              )}
                              <span className="truncate">
                                实施方案书：{activeRow.pmpPlanFile || '选择文件'}
                              </span>
                            </span>
                            <span className="shrink-0 rounded bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE]">
                              {activeRow.pmpPlanFile ? '替换' : '上传'}
                            </span>
                            <input aria-label="选择实施方案"
                              type="file"
                              className="sr-only"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.currentTarget.value = '';
                                if (!f) return;
                                patchOrderRow(activeRow.id, {
                                  pmpPlanFile: f.name,
                                  pmpChecks: { ...(activeRow.pmpChecks || {}), topoUploaded: true },
                                });
                                if (remoteOrders !== null) {
                                  void toggleChecklistItem(activeRow.id, 'topoUploaded', {
                                    hub,
                                    currentRow: activeRow,
                                    checked: true,
                                  });
                                }
                                pushToast(`已选择实施方案：${f.name}`, 'success');
                              }}
                            />
                          </label>
                        </div>
                      </>}
                      </DrawerSection>

                      <DrawerSection
                        title="项目干系人"
                        icon={<Users className="h-3.5 w-3.5" />}
                        tone="indigo"
                        noPadding
                        badge={
                          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#1D46B8]">
                            {remote ? '已排队' : '已通知'} {notifiedCount}/{stakeholders.length}
                          </span>
                        }
                        extra={
                          <div className="flex flex-wrap items-center gap-2">
                            {activeRow.pmpExecSwitches?.emailSentAt && (
                              <span className="text-[10.5px] tabular-nums text-slate-400">
                                最近群发 {activeRow.pmpExecSwitches.emailSentAt}
                              </span>
                            )}
                            <button
                              type="button"
                              aria-expanded={addStakeholderOpen}
                              onClick={() => setAddStakeholderOpen((v) => !v)}
                              className="oa-btn-ghost h-7 px-2 text-[11px]"
                            >
                              <UserPlus className="h-3 w-3" />
                              <span>添加</span>
                            </button>
                            <button
                              type="button"
                              disabled={!!submittingKey || activeRow.status === '完成'}
                              onClick={handleNotifyStakeholders}
                              className="oa-btn-brand h-7 px-3 text-[11.5px] disabled:opacity-60"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              <span>
                                {notifiedCount === stakeholders.length && stakeholders.length > 0
                                  ? '再次群发通知'
                                  : '一键群发干系人'}
                              </span>
                            </button>
                          </div>
                        }
                      >
                        <AnimatePresence initial={false}>
                          {addStakeholderOpen && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.16 }}
                              className="overflow-hidden border-b border-[#EDF2F7] bg-[#FAFBFD]"
                            >
                              <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-3">
                                <select aria-label="干系人所属方"
                                  value={newShSide}
                                  onChange={(e) => setNewShSide(e.target.value as '客户' | '内部')}
                                  className="oa-input h-9 py-1 text-xs sm:h-8"
                                >
                                  <option value="客户">客户</option>
                                  <option value="内部">内部</option>
                                </select>
                                <input aria-label="项目角色"
                                  value={newShRole}
                                  onChange={(e) => setNewShRole(e.target.value)}
                                  placeholder="角色（如客户PM）"
                                  className="oa-input h-9 py-1 text-xs sm:h-8"
                                />
                                <input aria-label="干系人姓名"
                                  value={newShName}
                                  onChange={(e) => setNewShName(e.target.value)}
                                  placeholder="姓名"
                                  className="oa-input h-9 py-1 text-xs sm:h-8"
                                />
                                <input aria-label="干系人手机号"
                                  inputMode="tel"
                                  value={newShPhone}
                                  onChange={(e) => setNewShPhone(e.target.value)}
                                  placeholder="手机号"
                                  className="oa-input h-9 py-1 text-xs sm:h-8"
                                />
                                <input aria-label="干系人邮箱"
                                  inputMode="email"
                                  value={newShEmail}
                                  onChange={(e) => setNewShEmail(e.target.value)}
                                  placeholder="邮箱"
                                  className="oa-input h-9 py-1 text-xs sm:h-8"
                                />
                                <button
                                  type="button"
                                  onClick={handleAddStakeholder}
                                  className="oa-btn-brand h-9 justify-center text-xs sm:h-8"
                                >
                                  确认添加
                                </button>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* 手机端干系人卡片流 */}
                        <div className="divide-y divide-[#EDF2F7] sm:hidden">
                          {stakeholders.length === 0 ? (
                            <div className="py-6 text-center text-slate-400">
                              暂无干系人，点击右上角添加
                            </div>
                          ) : (
                            stakeholders.map((sh) => (
                              <div key={sh.id} className="space-y-1.5 px-3.5 py-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span
                                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                        sh.side === '客户'
                                          ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                          : 'bg-[#F1F5F9] text-slate-600'
                                      }`}
                                    >
                                      {sh.side}
                                    </span>
                                    <span className="truncate font-semibold text-slate-900">
                                      {sh.name}
                                    </span>
                                    <span className="truncate text-[11px] text-slate-500">
                                      {sh.role}
                                    </span>
                                  </div>
                                  <span
                                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      sh.notified
                                        ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200'
                                        : 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200'
                                    }`}
                                  >
                                    {sh.notified ? (
                                      <>
                                        <Check className="h-2.5 w-2.5 stroke-[2.8]" />
                                        <span>{remote ? '已排队' : '已通知'}</span>
                                      </>
                                    ) : (
                                      <span>待通知</span>
                                    )}
                                  </span>
                                </div>
                                <div className="truncate font-mono text-[11px] text-slate-500">
                                  {sh.phone} · {sh.email}
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        {/* 平板与桌面干系人表格 */}
                        <div className="hidden overflow-x-auto sm:block">
                        <table className="oa-table min-w-[570px] text-xs">
                          <thead>
                            <tr>
                              <th className="py-2 pl-4 pr-2.5">归属 / 角色</th>
                              <th className="px-2.5 py-2">姓名与职务</th>
                              <th className="px-2.5 py-2">联系方式</th>
                              <th className="py-2 pl-2.5 pr-4 text-right">状态</th>
                            </tr>
                          </thead>
                          <tbody>
                            {stakeholders.length === 0 ? (
                              <tr>
                                <td colSpan={4} className="py-6 text-center text-slate-400">
                                  暂无干系人，点击右上角添加
                                </td>
                              </tr>
                            ) : (
                              stakeholders.map((sh) => (
                                <tr key={sh.id} className="oa-row">
                                  <td className="py-2.5 pl-4 pr-2.5">
                                    <span
                                      className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                        sh.side === '客户'
                                          ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                          : 'bg-[#F1F5F9] text-slate-600'
                                      }`}
                                    >
                                      {sh.side}
                                    </span>
                                    <span className="font-medium text-slate-800">{sh.role}</span>
                                  </td>
                                  <td className="px-2.5 py-2.5">
                                    <span className="font-semibold text-slate-900">{sh.name}</span>
                                    {sh.title && (
                                      <span className="ml-1.5 text-[11px] text-slate-400">
                                        {sh.title}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-2.5 font-mono text-[11px] text-slate-600">
                                    {sh.phone} · {sh.email}
                                  </td>
                                  <td className="py-2.5 pl-2.5 pr-4 text-right">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                        sh.notified
                                          ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200'
                                          : 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200'
                                      }`}
                                    >
                                      {sh.notified ? (
                                        <>
                                          <Check className="h-2.5 w-2.5 stroke-[2.8]" />
                                          <span>{remote ? '已排队' : '已通知'}</span>
                                        </>
                                      ) : (
                                        <span>待通知</span>
                                      )}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                        </div>
                      </DrawerSection>
                    </div>
                  )}

                  {/* 页签四：验收文档与五维满意度评价 */}
                  {drawerTab === 'review' && (
                    <div className="space-y-4">
                      {isDelivery && !remote && (
                        <DrawerSection
                          title="终验文档"
                          icon={<FileText className="h-3.5 w-3.5" />}
                          tone="emerald"
                          badge={
                            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-bold text-[#2356D8]">
                              {(activeRow.deliveryChecks || [false, false, false, false]).filter(Boolean).length}/
                              {DELIVERY_CHECK_LABELS.length}
                            </span>
                          }
                        >
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {DELIVERY_CHECK_LABELS.map((doc, idx) => {
                              const checked = Boolean(activeRow.deliveryChecks?.[idx]);
                              return (
                                <button
                                  key={doc}
                                  type="button"
                                  aria-pressed={checked}
                                  onClick={() => {
                                    if (remoteOrders !== null) {
                                      const next = [...(activeRow.deliveryChecks || [false, false, false, false])];
                                      next[idx] = !next[idx];
                                      patchOrderRow(activeRow.id, { deliveryChecks: next });
                                    } else {
                                      toggleDeliveryCheck(activeRow.id, idx);
                                    }
                                  }}
                                  className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
                                    checked
                                      ? 'border-emerald-200 bg-emerald-50/45 text-slate-900'
                                      : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#C7D8FE]'
                                  }`}
                                >
                                  <span className="flex items-center gap-2.5">
                                    <span
                                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded ${
                                        checked
                                          ? 'bg-[#0F8A5F] text-white'
                                          : 'border border-[#CBD5E1] bg-white'
                                      }`}
                                    >
                                      {checked && <Check className="h-3 w-3 stroke-[3]" />}
                                    </span>
                                    <span className="font-medium">{doc}</span>
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      checked
                                        ? 'bg-emerald-50 text-[#0F8A5F]'
                                        : 'bg-slate-100 text-slate-400'
                                    }`}
                                  >
                                    {checked ? '已归档' : '待归档'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </DrawerSection>
                      )}

                      {!remote && <>
                      {/* 收尾三联报告归档 */}
                      <DrawerSection
                        title="收尾报告归档"
                        icon={<FileText className="h-3.5 w-3.5" />}
                        tone="brand"
                      >
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          {(
                            [
                              ['completion', '竣工 / POC 报告'],
                              ['acceptance', '客户终验签字件'],
                              ['archive', '运维移交与资产清册'],
                            ] as const
                          ).map(([slot, label]) => {
                            const fileVal = activeRow.pmpClosureFiles?.[slot];
                            return (
                              <label
                                key={slot}
                                className={`flex cursor-pointer focus-within:ring-2 focus-within:ring-[#2356D8] flex-col justify-between rounded-xl border p-3 transition ${
                                  fileVal
                                    ? 'border-emerald-200 bg-emerald-50/40'
                                    : 'border-dashed border-[#CBD5E1] bg-[#FAFBFD] hover:border-[#2356D8]'
                                }`}
                              >
                                <span className="font-semibold text-slate-800">{label}</span>
                                <span className="mt-1.5 flex items-center gap-1 truncate text-[11px] text-slate-500">
                                  {fileVal ? (
                                    <>
                                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                                      <span className="truncate text-[#0F8A5F]">{fileVal}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Upload className="h-3 w-3 shrink-0 text-slate-400" />
                                      <span>选择归档文件</span>
                                    </>
                                  )}
                                </span>
                                <input
                                  aria-label={`选择${label}`}
                                  type="file"
                                  className="sr-only"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.currentTarget.value = '';
                                    if (!f) return;
                                    patchOrderRow(activeRow.id, {
                                      pmpClosureFiles: {
                                        ...(activeRow.pmpClosureFiles || {}),
                                        [slot]: f.name,
                                        signDate: activeRow.pmpClosureFiles?.signDate || getTodayStr(),
                                      },
                                    });
                                    pushToast(`已选择「${label}」：${f.name}`, 'success');
                                  }}
                                />
                              </label>
                            );
                          })}
                        </div>
                      </DrawerSection>

                      </>}
                      {/* 客户五维满意度评价 */}
                      <DrawerSection
                        title="客户五维满意度评价"
                        icon={<Star className="h-3.5 w-3.5" />}
                        tone="amber"
                        extra={
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setQrReviewOpen(true)}
                              className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] transition hover:bg-[#EEF3FF]"
                            >
                              <QrCode className="h-3 w-3" />
                              <span>扫码签字与评价</span>
                            </button>
                            <StarRatingChip
                              score={draftAvgScore}
                              suffix=" / 5.0"
                              className="rounded-full bg-amber-50 px-2.5 py-0.5 text-sm font-bold text-[#D97706] ring-1 ring-inset ring-amber-200/80"
                            />
                          </div>
                        }
                      >
                        <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-12">
                          <div className="md:col-span-6">
                            <ScoreRadar items={draftReviewList} benchmark={4.5} />
                          </div>
                          <div className="space-y-2.5 md:col-span-6">
                            <div className="divide-y divide-[#EDF2F7]">
                              {draftReviewList.map((dim) => (
                                <div key={dim.label} className="py-2 first:pt-0 last:pb-0">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-medium text-slate-700">{dim.label}</span>
                                    <span className="font-bold tabular-nums text-slate-900">
                                      {dim.score.toFixed(1)} / 5.0
                                    </span>
                                  </div>
                                  <input
                                    aria-label={dim.label}
                                    aria-valuetext={`${dim.score} 分`}
                                    type="range" disabled={reviewLocked}
                                    min={1}
                                    max={5}
                                    step={1}
                                    value={dim.score}
                                    onChange={(e) =>
                                      setReviewDraftScores((prev) => ({
                                        ...prev,
                                        [dim.label]: Number(e.target.value),
                                      }))
                                    }
                                    className="mt-1 w-full accent-[#2356D8]"
                                  />
                                </div>
                              ))}
                            </div>
                            <button
                              type="button"
                              disabled={!!submittingKey || reviewLocked}
                              onClick={handleSubmitReview}
                              className="oa-btn-brand w-full justify-center text-xs disabled:opacity-60"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{activeRow.pmpReviewScore ? '已提交评价' : '提交满意度评价'}</span>
                            </button>
                          </div>
                        </div>
                      </DrawerSection>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          );
        })()}
      </Drawer>

      <Modal open={creating} title={isDelivery ? '新增交付' : '新增测试'}
        onClose={() => { if (!submittingKey) setCreating(false); }}
        footer={<>
          <button type="button" className="oa-btn-ghost" disabled={!!submittingKey} onClick={() => setCreating(false)}>取消</button>
          <button type="button" className="oa-btn-brand" onClick={handleCreate}
            disabled={!!submittingKey || !name.trim() || !clientId || !/^[0-9]{1,12}([.][0-9]{1,2})?$/.test(amount)}>
            {submittingKey === 'create' ? '创建中' : '创建'}
          </button>
        </>}>
        <fieldset className="grid grid-cols-1 gap-3.5 text-xs text-slate-700 sm:grid-cols-2 sm:gap-4" disabled={!!submittingKey}>
          <label className="sm:col-span-2">项目名称<input className="oa-input mt-1" value={name} onChange={e => setName(e.target.value)} /></label>
          <label className="sm:col-span-2">客户<select className="oa-input mt-1" value={clientId} onChange={e => setClientId(e.target.value)}>
            <option value="">请选择</option>
            {clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
          </select></label>
          <label>合同金额（元）<input aria-invalid={Boolean(amount && !/^[0-9]{1,12}([.][0-9]{1,2})?$/.test(amount))} className="oa-input mt-1" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
          <label>服务方式<select className="oa-input mt-1" value={provider} onChange={e => setProvider(e.target.value)}>
            <option value="我司服务">我司服务</option>
            {channelEnabled && <option>总代服务</option>}<option>服务中心</option>{channelEnabled && <option>渠道服务</option>}<option>原厂服务</option><option>无服务</option>
          </select></label>
          {amount && !/^[0-9]{1,12}([.][0-9]{1,2})?$/.test(amount) && (
            <div role="alert" className="text-xs text-[#DC2626] sm:col-span-2">合同金额最多 12 位整数、2 位小数</div>
          )}
        </fieldset>
      </Modal>

      {activeRow && (
        <Modal open={qrReviewOpen} onClose={() => setQrReviewOpen(false)}
          title="客户扫码" subtitle={activeRow.code} maxWidthClass="max-w-sm">
          {qrReviewOpen && <PortalCode key={activeRow.id} row={activeRow} />}
        </Modal>
      )}

      {/* 上报交付风险弹窗 */}
      <Modal
        open={riskModalOpen}
        onClose={() => setRiskModalOpen(false)}
        title="上报项目风险"
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.title}` : ''}
        maxWidthClass="max-w-md"
        footer={
          <button
            type="button"
            disabled={submittingKey === 'risk'}
            onClick={handleReportRisk}
            className="oa-btn-brand bg-[#DC2626] text-xs hover:bg-[#B91C1C] disabled:opacity-60"
          >
            提交风险上报
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">风险等级</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(['阻塞风险', '高风险', '中风险', '一般关注'] as const).map((lv) => (
                <button
                  key={lv}
                  type="button"
                  aria-pressed={riskLevel === lv}
                  onClick={() => setRiskLevel(lv)}
                  className={`rounded-lg border py-1.5 font-semibold transition ${
                    riskLevel === lv
                      ? lv === '阻塞风险'
                        ? 'border-[#991B1B] bg-[#DC2626] text-white'
                        : 'border-[#DC2626] bg-rose-50 text-[#DC2626]'
                      : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-slate-300'
                  }`}
                >
                  {lv}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">风险描述</label>
            <textarea aria-label="风险描述"
              rows={3}
              value={riskTitle}
              onChange={(e) => setRiskTitle(e.target.value)}
              placeholder="描述异常原因、受影响范围或需协调事项"
              className="oa-input"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">预计影响工期（天）</label>
              <input aria-label="预计影响工期（天）"
                type="number"
                min={1}
                value={riskDays}
                onChange={(e) => setRiskDays(Math.max(1, Number(e.target.value) || 1))}
                className="oa-input tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">责任人</label>
              <input aria-label="风险责任人"
                value={riskOwner}
                onChange={(e) => setRiskOwner(e.target.value)}
                className="oa-input"
              />
            </div>
          </div>
        </div>
      </Modal>

      <DeliveryStageTemplateModal
        open={stageTemplateOpen}
        channelEnabled={channelEnabled}
        onClose={() => setStageTemplateOpen(false)}
        operatorName={user?.name || '管理员'}
        onSaved={() => {
          setRevision((r) => r + 1);
        }}
        onNotify={pushToast}
      />
    </PageShell>
  );
};


type PmpScene = 'pmp_accept' | 'pmp_review';

function PortalCode({ row }: { row: HubRow }) {
  const { pushToast } = useOAStore();
  const [scene, setScene] = useState<PmpScene>(row.status === '收尾' ? 'pmp_accept' : 'pmp_review');
  const [revision, setRevision] = useState(0);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const accepting = scene === 'pmp_accept';
  const available =
    API_MODE !== 'remote' ||
    (accepting
      ? row.status === '收尾' && !row.pmpChecks?.acceptanceSigned
      : ['评价', '完成'].includes(row.status) && !row.pmpReviewScore);

  useEffect(() => {
    if (!available) return;
    let cancelled = false;
    // 延至本轮挂载稳定，避免严格模式二次签发。
    const timer = window.setTimeout(() => {
      void createPublicPortalToken({
        scene,
        bizId: row.id,
        bizNo: row.code,
        customerName: row.customer,
      })
        .then(({ data }) => {
          if (!data.token) throw new Error('未生成链接，请重试');
          if (!cancelled) setUrl(`${window.location.origin}/p/${data.token}`);
        })
        .catch((e) => {
          if (!cancelled) setError(e.message || '生成失败，请重试');
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [scene, revision, available, row.id, row.code, row.customer]);

  function refresh(next: PmpScene) {
    setUrl('');
    setError('');
    setCopied(false);
    setScene(next);
    setRevision((v) => v + 1);
  }

  const link = useRef<HTMLInputElement>(null);
  async function copy() {
    if (!url) return;
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(url);
      else {
        link.current?.select();
        if (!document.execCommand('copy')) throw new Error();
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      pushToast('链接已复制', 'success');
    } catch {
      link.current?.select();
      pushToast('请长按链接复制', 'warning');
    }
  }

  return (
    <div className="flex flex-col items-center gap-3.5 text-xs">
      <SegmentedTabs
        layoutId="pmp-portal"
        value={scene}
        options={[
          { value: 'pmp_accept', label: '验收签字码' },
          { value: 'pmp_review', label: '满意度评价码' },
        ]}
        onChange={(v) => {
          if (v !== scene) refresh(v as PmpScene);
        }}
      />

      <div className="w-full rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-4">
        <div className="mb-2.5 text-center">
          <div className="truncate font-semibold text-slate-900">{row.customer}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {accepting ? '请客户扫码确认终验签字' : '请客户扫码提交满意度评价'}
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${scene}-${revision}-${url ? 'ready' : error ? 'err' : available ? 'load' : 'na'}`}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            className="mx-auto flex min-h-[224px] w-[224px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-white p-2 shadow-[0_2px_8px_rgba(15,23,42,0.04)]"
          >
            {!available ? (
              <div className="flex flex-col items-center gap-2 px-4 text-center text-slate-500">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                  <Lock className="h-4 w-4" />
                </span>
                <span className="leading-relaxed">
                  {accepting
                    ? '仅收尾阶段待签字的项目可签发'
                    : '进入评价阶段后可邀请客户评分，每单限一次'}
                </span>
              </div>
            ) : url ? (
              <QrMatrixSvg value={url} size={204} />
            ) : error ? (
              <div className="flex flex-col items-center gap-2 px-4 text-center text-[#DC2626]">
                <AlertTriangle className="h-5 w-5" />
                <span>{error}</span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2.5" aria-busy="true">
                <span className="oa-skeleton h-[168px] w-[168px] rounded-lg" />
                <span className="text-[11px] text-slate-400">正在签发二维码</span>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {available && url && (
        <div className="flex w-full items-center gap-1.5">
          <input
            ref={link}
            readOnly
            aria-label="客户链接"
            value={url}
            onFocus={(e) => e.target.select()}
            className="oa-input h-8 min-w-0 flex-1 bg-[#F8FAFC] font-mono text-[11px] text-slate-600"
          />
          <button
            type="button"
            onClick={copy}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition active:scale-[0.98] ${
              copied
                ? 'bg-[#0F8A5F] text-white'
                : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#2356D8] hover:text-white'
            }`}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? '已复制' : '复制'}
          </button>
        </div>
      )}

      {available && (
        <div className="flex w-full items-center justify-center gap-2">
          <button
            type="button"
            disabled={!url && !error}
            onClick={() => refresh(scene)}
            className="oa-btn-ghost h-8 flex-1 justify-center text-xs active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${!url && !error ? 'animate-spin text-[#2356D8]' : ''}`} />
            {error ? '重试签发' : '刷新重签'}
          </button>
          <button
            type="button"
            disabled={!url}
            onClick={copy}
            className="oa-btn-brand h-8 flex-1 justify-center text-xs active:scale-[0.98] disabled:opacity-50"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? '链接已复制' : '复制客户链接'}
          </button>
        </div>
      )}
    </div>
  );
}

function PocLoans({ id }: { id: string }) {
  const { pushToast } = useOAStore();
  const [items, setItems] = useState<PocLoan[]>();
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setDirty(false);
    void pocLoans(id, undefined, controller.signal)
      .then(setItems)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message || '读取失败');
      });
    return () => controller.abort();
  }, [id, retry]);

  const loanStats = useMemo(() => {
    const list = items || [];
    let overdue = 0;
    let soon = 0;
    let returned = 0;
    for (const item of list) {
      if (item.returned) {
        returned += 1;
        continue;
      }
      const d = diffCalendarDays(item.expiryDate);
      if (d !== null && d < 0) overdue += 1;
      else if (d !== null && d <= 7) soon += 1;
    }
    return { total: list.length, overdue, soon, returned };
  }, [items]);

  if (!items) {
    return (
      <DrawerSection
        title="样机与临时授权借测台账"
        icon={<Package className="h-3.5 w-3.5" />}
        tone="brand"
      >
        {error ? (
          <div className="flex items-center justify-between gap-3 py-3 text-xs text-[#DC2626]">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setRetry((v) => v + 1)}
              className="oa-btn-ghost h-7 px-2.5 text-[11px]"
            >
              重试
            </button>
          </div>
        ) : (
          <div className="space-y-2 py-2" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="oa-skeleton block h-9 w-full rounded-lg" />
            ))}
          </div>
        )}
      </DrawerSection>
    );
  }

  const update = (i: number, patch: Partial<PocLoan>) => {
    setDirty(true);
    setItems(items.map((item, k) => (k === i ? { ...item, ...patch } : item)));
  };

  const addRow = () => {
    setDirty(true);
    setItems([...items, { expiryDate: '', returned: false }]);
  };

  const removeRow = (i: number) => {
    setDirty(true);
    setItems(items.filter((_, k) => k !== i));
  };

  const save = async () => {
    if (saving) return;
    if (
      items.some(
        (item) => !item.expiryDate || !(item.snCode?.trim() || item.licenseKey?.trim())
      )
    ) {
      pushToast('请填写序列号或授权码及到期日', 'warning');
      return;
    }
    setSaving(true);
    try {
      setItems(await pocLoans(id, items));
      setDirty(false);
      pushToast('借测记录已保存', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const renderExpiryTag = (item: PocLoan) => {
    if (item.returned) {
      return (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
          <Check className="h-2.5 w-2.5" />
          已归还
        </span>
      );
    }
    const days = diffCalendarDays(item.expiryDate);
    if (days === null) return null;
    if (days < 0) {
      return (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#DC2626] ring-1 ring-rose-200">
          <AlertTriangle className="h-2.5 w-2.5" />
          超期 {Math.abs(days)} 天
        </span>
      );
    }
    if (days === 0) {
      return (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-[#DC2626] ring-1 ring-rose-200">
          今日到期
        </span>
      );
    }
    if (days <= 7) {
      return (
        <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#B45309] ring-1 ring-amber-200">
          剩 {days} 天到期
        </span>
      );
    }
    return <span className="text-[10.5px] tabular-nums text-slate-400">余 {days} 天</span>;
  };

  return (
    <DrawerSection
      title="样机与临时授权借测台账"
      icon={<Package className="h-3.5 w-3.5" />}
      tone="brand"
      noPadding
      badge={
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
            共 {loanStats.total} 项
          </span>
          {loanStats.overdue > 0 && (
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-rose-200">
              超期 {loanStats.overdue}
            </span>
          )}
          {loanStats.soon > 0 && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-amber-200">
              临期 {loanStats.soon}
            </span>
          )}
          {dirty && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-[#B45309]">
              未保存
            </span>
          )}
        </div>
      }
      extra={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={saving || items.length >= 100}
            onClick={addRow}
            className="oa-btn-ghost h-7 px-2.5 text-[11px] active:scale-[0.98]"
          >
            <Plus className="h-3 w-3" />
            登记设备
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="oa-btn-brand h-7 px-2.5 text-[11px] active:scale-[0.98]"
          >
            {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
            {saving ? '保存中...' : '保存台账'}
          </button>
        </div>
      }
    >
      <fieldset disabled={saving} className="text-xs tabular-nums">
        {!items.length ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-slate-400">
            <span>暂无借测样机或临时授权记录</span>
            <button
              type="button"
              onClick={addRow}
              className="oa-btn-ghost h-7 px-3 text-[11px] text-[#2356D8]"
            >
              <Plus className="h-3 w-3" />
              添加首条借测记录
            </button>
          </div>
        ) : (
          <>
            {/* 手机端堆叠登记卡 */}
            <div className="divide-y divide-[#EDF2F7] md:hidden">
              {items.map((item, i) => {
                const days = !item.returned ? diffCalendarDays(item.expiryDate) : null;
                const isOverdue = days !== null && days < 0;
                return (
                  <div
                    key={i}
                    className={`space-y-2.5 px-3.5 py-3 ${isOverdue ? 'bg-rose-50/35' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-slate-400">
                          #{i + 1}
                        </span>
                        {renderExpiryTag(item)}
                      </div>
                      <div className="flex items-center gap-2.5">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={item.returned}
                            onChange={(e) => update(i, { returned: e.target.checked })}
                            className="h-4 w-4 rounded border-slate-300 text-[#0F8A5F]"
                          />
                          已归还
                        </label>
                        <button
                          type="button"
                          aria-label="移除借测记录"
                          onClick={() => removeRow(i)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <label className="block">
                        <span className="mb-1 block text-[10.5px] text-slate-500">样机序列号 (SN)</span>
                        <input
                          className="oa-input h-8 font-mono text-xs"
                          placeholder="输入样机 SN"
                          aria-label="样机序列号"
                          value={item.snCode || ''}
                          onChange={(e) => update(i, { snCode: e.target.value })}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10.5px] text-slate-500">临时授权码</span>
                        <input
                          className="oa-input h-8 font-mono text-xs"
                          placeholder="输入临时 License"
                          aria-label="临时授权码"
                          value={item.licenseKey || ''}
                          onChange={(e) => update(i, { licenseKey: e.target.value })}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10.5px] text-slate-500">借测到期日 *</span>
                        <input
                          className="oa-input h-8 text-xs tabular-nums"
                          type="date"
                          aria-label="到期日"
                          value={item.expiryDate}
                          onChange={(e) => update(i, { expiryDate: e.target.value })}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 桌面端标准化借测台账表格 */}
            <div className="hidden overflow-x-auto md:block">
              <table className="oa-table w-full min-w-[600px] text-xs">
                <thead>
                  <tr>
                    <th className="py-2 pl-4 pr-2">样机序列号 (SN)</th>
                    <th className="px-2 py-2">临时授权码</th>
                    <th className="w-[152px] px-2 py-2">到期日</th>
                    <th className="w-[116px] px-2 py-2">到期提醒</th>
                    <th className="w-[82px] px-2 py-2 text-center">归还</th>
                    <th className="w-[46px] py-2 pl-1 pr-3 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, i) => {
                    const days = !item.returned ? diffCalendarDays(item.expiryDate) : null;
                    const isOverdue = days !== null && days < 0;
                    return (
                      <tr
                        key={i}
                        className={`oa-row ${isOverdue ? 'bg-rose-50/35' : ''}`}
                      >
                        <td className="py-2 pl-4 pr-2">
                          <input
                            className="oa-input h-7 px-2 font-mono text-[11.5px]"
                            placeholder="样机序列号"
                            aria-label="样机序列号"
                            value={item.snCode || ''}
                            onChange={(e) => update(i, { snCode: e.target.value })}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            className="oa-input h-7 px-2 font-mono text-[11.5px]"
                            placeholder="临时授权码"
                            aria-label="临时授权码"
                            value={item.licenseKey || ''}
                            onChange={(e) => update(i, { licenseKey: e.target.value })}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            className="oa-input h-7 px-2 text-[11.5px] tabular-nums"
                            type="date"
                            aria-label="到期日"
                            value={item.expiryDate}
                            onChange={(e) => update(i, { expiryDate: e.target.value })}
                          />
                        </td>
                        <td className="whitespace-nowrap px-2 py-2">
                          {renderExpiryTag(item) || <span className="text-slate-300">—</span>}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-center">
                          <label className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] text-slate-700">
                            <input
                              type="checkbox"
                              checked={item.returned}
                              onChange={(e) => update(i, { returned: e.target.checked })}
                              className="h-4 w-4 rounded border-slate-300 text-[#0F8A5F]"
                            />
                            已归还
                          </label>
                        </td>
                        <td className="py-2 pl-1 pr-3 text-right">
                          <button
                            type="button"
                            aria-label="移除借测记录"
                            title="移除"
                            onClick={() => removeRow(i)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </fieldset>
    </DrawerSection>
  );
}
