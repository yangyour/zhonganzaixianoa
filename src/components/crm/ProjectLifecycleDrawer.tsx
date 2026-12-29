import { DealTruthCoachPanel } from '@/components/crm/DealTruthCoachPanel';
import { initialQuoteTerms } from '@/components/crm/QuoteTerms';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  FileCheck2,
  GitCompareArrows,
  Lock,
  Plus,
  Power,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { KeyProjectBadge } from '@/components/common/VisualBadges';
import { RingGauge } from '@/components/ui/DataVizKit';
import { AvatarChip, FormattedMetricValue, SegmentedTabs } from '@/components/ui/StripeKit';
import { AmountCell, CodeChip } from '@/components/ui/TableKit';
import { ProjectAnalysisView } from '@/components/crm/ProjectAnalysisView';
import { ChannelChangeModal } from '@/components/crm/ChannelChangeModal';
import {
  getProjectChannelMeta,
  listProjectChannelChanges,
} from '@/services/api/salesProject.api';
import {
  getProjectExpenseBudgetSummary,
  ingestWinCase,
  type ProjectExpenseBudgetSummary,
} from '@/services/api/salesUpgrade.api';
import {
  MethodologyConfigDrawer,
  type MethodologyTabKey,
} from '@/components/crm/MethodologyConfigPanel';
import {
  HIGH_RISK_TYPES,
  SPRINT_RISK_TYPES,
  classifyProjectRisk,
  computeAnalysisWinScore,
  formatStageLabel,
  type SalesMethodologyConfig,
} from '@/config/salesMethodology';
import {
  ACTIVE_PROJECT_STAGES,
  COACH_CRITERIA_ITEMS,
  DECISION_CHAIN_ROLES,
  DECISION_CHAIN_STANCES,
  SALES_SEVEN_STEPS,
  type ProjectStageName,
} from '@/config/salesSevenSteps';
import { API_MODE } from '@/services/http';
import {
  advanceProjectStage as advanceProjectStageApi,
  buildProjectDiagnosisSuggestions,
  submitClosingSummary,
  syncNextPlanToDailyReport,
  syncPriceFromQuotation,
  toggleCheckpoint,
  toggleStageSwitch,
  listProjectReports,
  projectContracts,
  startProjectContract,
  saveProjectFollow,
  validateStageAdvanceGate,
} from '@/services/api/methodology.api';
import {
  DEFAULT_MARGIN_REDLINE,
  calculatePriceFinancials,
  createPriceApproval,
  listPriceApprovals,
} from '@/services/api/pricing.api';
import {
  getProjectAnalysis,
  normalizeStageKey,
  saveProjectFields,
  saveProjectLines,
  type NormalizedProjectRecord,
} from '@/services/api/salesProject.api';
import { getTodayStr } from '@/utils/date';
import { useOAStore } from '@/store/OAStoreContext';
import { useViewport } from '@/hooks/useViewport';
import type {
  EquipmentLineItem,
  HubRow,
  ProjectClosingSummary,
  ProjectProductLine,
  ProjectRecord,
} from '@/types/oa';
import { RemoteProjectAnalysisPanel } from './project-drawer/RemoteProjectAnalysisPanel';
import { ProjectHistoryTab, ProjectReportsTab } from './project-drawer/ProjectReportsAndHistoryTabs';
import { ProjectLinkageTab, type LinkageSubTab } from './project-drawer/ProjectLinkageTab';
import { ProjectProductsSection, ProjectTrackingSection } from './project-drawer/ProjectProductsAndTrackingSection';
import { ProjectQuotesAndClosingSection } from './project-drawer/ProjectQuotesAndClosingSection';
import { ProjectActionModals } from './project-drawer/ProjectActionModals';
import { ProjectPriceApprovalModal } from './project-drawer/ProjectPriceApprovalModal';

interface ProjectLifecycleDrawerProps {
  projectId: string | null;
  projectOverride?: ProjectRecord | null;
  methodologyOverride?: SalesMethodologyConfig;
  remoteProjects?: ProjectRecord[];
  onProjectPatched?: (id: string, patch: Partial<ProjectRecord>) => void;
  onClose: () => void;
  onOpenCustomer?: (customerName: string) => void;
}

type TopDetailTab = 'info' | 'analysis' | 'reports' | 'history' | 'linkage';

function moveTabFocus(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  const index = buttons.findIndex((button) => button === event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next].focus({ preventScroll: true });
  buttons[next].click();
}

export const ProjectLifecycleDrawer: React.FC<ProjectLifecycleDrawerProps> = ({
  projectId,
  projectOverride,
  methodologyOverride,
  remoteProjects,
  onProjectPatched,
  onClose,
  onOpenCustomer,
}) => {
  const {
    projects,
    customers,
    hubData,
    dailyReports,
    genericData,
    methodologyConfig: storedConfig,
    isFeatureEnabled,
    isProjectPriceApproved,
    updateProject,
    updateProjectCheckpoint,
    toggleProjectCoachCriteria,
    addProjectFollowLog,
    syncProjectNextPlanToDailyReport,
    saveProjectClosingSummary,
    closeProjectStageSwitch,
    reopenProjectStageSwitch,
    advanceProjectStage,
    toggleProjectEvidence,
    updateProjectPocMeetings,
    updateProjectDeliveryPreReview,
    updateProjectReviewGate,
    syncDecisionChainToCustomer,
    pushToast,
    user,
  } = useOAStore();

  const methodologyConfig = methodologyOverride ?? storedConfig;
  const { isMobile } = useViewport();
  const stageRailRef = useRef<HTMLDivElement | null>(null);
  const mobileStageRail = useRef<HTMLDivElement>(null);
  const tabRail = useRef<HTMLDivElement>(null);
  const [railCanScrollRight, setRailCanScrollRight] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(projectId);
  const [localOverrides, setLocalOverrides] = useState<Record<string, Partial<ProjectRecord>>>({});

  useEffect(() => {
    setViewingId(projectId);
  }, [projectId]);

  const storeProject = useMemo(
    () => projects.find((p) => p.id === viewingId) || null,
    [projects, viewingId]
  );

  const baseProject = useMemo(() => {
    if (API_MODE !== 'remote' && storeProject) return storeProject;
    if (projectOverride && projectOverride.id === viewingId) return projectOverride;
    if (remoteProjects && viewingId) {
      return remoteProjects.find((p) => p.id === viewingId) || null;
    }
    return null;
  }, [storeProject, projectOverride, remoteProjects, viewingId]);

  const isStoreProject = API_MODE !== 'remote' && Boolean(storeProject);

  const project: ProjectRecord | null = useMemo(() => {
    if (!baseProject) return null;
    const patch = localOverrides[baseProject.id];
    const merged = patch ? { ...baseProject, ...patch } : baseProject;
    return {
      ...merged,
      stage: normalizeStageKey(merged.stage),
    };
  }, [baseProject, localOverrides]);

  const [analysisReady, setAnalysisReady] = useState('');
  const [analysisFailed, setAnalysisFailed] = useState(false);
  const [analysisRetry, setAnalysisRetry] = useState(0);
  // 远程项目打开时拉取真实 C631S 三环分析数据（GET /api/v1/sales/projects/:id/analysis）
  useEffect(() => {
    if (API_MODE !== 'remote' || !baseProject?.id) return;
    const ctrl = new AbortController();
    setAnalysisReady('');
    setAnalysisFailed(false);
    void getProjectAnalysis(baseProject.id, ctrl.signal).then((res) => {
      if (ctrl.signal.aborted) return;
      if (res.source === 'remote') {
        setAnalysisReady(baseProject.id);
        setLocalOverrides((prev) => ({
          ...prev,
          [baseProject.id]: {
            ...(prev[baseProject.id] || {}),
            analysisEntries: res.data,
          },
        }));
      } else {
        setAnalysisFailed(true);
      }
    }).catch(() => { if (!ctrl.signal.aborted) setAnalysisFailed(true); });
    return () => ctrl.abort();
  }, [baseProject?.id, analysisRetry]);

  useEffect(() => {
    if (!baseProject?.id) {
      setExpenseMarginSummary(null);
      return;
    }
    const ctrl = new AbortController();
    const relatedExpTotal = (genericData.lx_expense_account || [])
      .filter(
        (ex) =>
          String(ex.projectName || ex.title || '').includes(baseProject.name.slice(0, 4)) ||
          String(ex.customer || '') === baseProject.customerName
      )
      .reduce((sum, ex) => sum + Number(ex.amount || 0), 0);
    void getProjectExpenseBudgetSummary(
      baseProject.id,
      {
        expectedAmount: baseProject.expectedAmount,
        actualReimbursedTotal: relatedExpTotal,
      },
      ctrl.signal
    ).then((summary) => {
      if (!ctrl.signal.aborted) setExpenseMarginSummary(summary);
    }).catch(() => {
      if (!ctrl.signal.aborted) setExpenseMarginSummary(null);
    });
    return () => ctrl.abort();
  }, [baseProject?.id, baseProject?.expectedAmount, baseProject?.name, baseProject?.customerName]);

  const [topTab, setTopTab] = useState<TopDetailTab>('info');
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [channelMetaVersion, setChannelMetaVersion] = useState(0);
  const [linkageSubTab, setLinkageSubTab] = useState<LinkageSubTab>('contract');
  const [inspectStage, setInspectStage] = useState<Exclude<ProjectStageName, '丢单/取消'> | null>(null);
  const [stageWorkTab, setStageWorkTab] = useState<'checklist' | 'iron'>('checklist');
  const [gateAlert, setGateAlert] = useState<string | null>(null);
  const [gateReason, setGateReason] = useState<string | null>(null);
  const [justSignedBanner, setJustSignedBanner] = useState(false);
  const [savingCheckpointKey, setSavingCheckpointKey] = useState<string | null>(null);
  const [advancingStage, setAdvancingStage] = useState(false);

  // 关联价格审批真实台账与直连发起弹窗（POST /api/v1/sales/price-approvals）
  const [remoteProjectPrices, setRemoteProjectPrices] = useState<HubRow[] | null>(null);
  const [priceListRefreshNonce, setPriceListRefreshNonce] = useState(0);
  const [priceModalOpen, setPriceModalOpen] = useState(false);
  const [priceDraftItems, setPriceDraftItems] = useState<EquipmentLineItem[]>([]);
  const [priceExpenseDraft, setPriceExpenseDraft] = useState('0');
  const [terms, setTerms] = useState(() => initialQuoteTerms());
  const [priceReasonDraft, setPriceReasonDraft] = useState('');
  const [priceSubmitting, setPriceSubmitting] = useState(false);
  const [priceSubmitError, setPriceSubmitError] = useState<string | null>(null);

  // 可折叠诊断块展开态
  const [bgExpanded, setBgExpanded] = useState(true);
  const [riskExpanded, setRiskExpanded] = useState(true);
  const [strategyExpanded, setStrategyExpanded] = useState(true);
  const [planExpanded, setPlanExpanded] = useState(true);

  // 自定义配置抽屉（支持直达当前阶段或当前分析板块）
  const [methodConfigOpen, setMethodConfigOpen] = useState(false);
  const [methodConfigTab, setMethodConfigTab] = useState<MethodologyTabKey>('stages');
  const [methodStageKey, setMethodStageKey] = useState<Exclude<ProjectStageName, '丢单/取消'> | undefined>(undefined);
  const [methodAnalysisSection, setMethodAnalysisSection] = useState<'elements' | 'winForce' | 'strategy' | undefined>(undefined);
  const [showQuoteItems, setShowQuoteItems] = useState(false);
  const [syncingQuote, setSyncingQuote] = useState(false);
  const [planSyncedFlash, setPlanSyncedFlash] = useState(false);

  // 项目诊断助手弹窗
  const [diagAssistantOpen, setDiagAssistantOpen] = useState(false);

  // 产品线明细编辑状态
  const [addingProductLine, setAddingProductLine] = useState(false);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [lineDraft, setLineDraft] = useState<Omit<ProjectProductLine, 'id'>>({
    ownerGroup: methodologyConfig.options.productLineGroups[0] || '网络安全',
    productLine: '',
    brand: '深信服',
    amountWan: 0,
    salesScene: methodologyConfig.options.salesScenes[0] || '等保合规建设',
  });

  // 跟踪记录筛选与新增弹窗
  const [trackerFilter, setTrackerFilter] = useState('全部跟踪人');
  const [followOpen, setFollowOpen] = useState(false);
  const [followStrategy, setFollowStrategy] = useState('');
  const [followPlan, setFollowPlan] = useState('');
  const [followText, setFollowText] = useState('');
  const [syncDaily, setSyncDaily] = useState(true);

  // 报价单搜索
  const [quoteSearch, setQuoteSearch] = useState('');
  const [expenseMarginSummary, setExpenseMarginSummary] =
    useState<ProjectExpenseBudgetSummary | null>(null);
  const [ingestWinToKb, setIngestWinToKb] = useState(true);

  // 赢单/丢单总结草稿
  const [closingDraft, setClosingDraft] = useState<ProjectClosingSummary>({
    result: 'win',
    statusDesc: '已签约',
    actualSignAmountWan: undefined,
    actualSignDate: '',
    lossReason: methodologyConfig.options.lossReasons[0] || '',
    remark: '',
  });

  // 丢单开关弹窗 & 销售预测弹窗
  const [lossOpen, setLossOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [lossReason, setLossReason] = useState<string>(methodologyConfig.options.lossReasons[0] || '');
  const [lossRemark, setLossRemark] = useState('');
  const [forecastOpen, setForecastOpen] = useState(false);
  const [forecastMonthDraft, setForecastMonthDraft] = useState('2026-12');
  const [forecastBucketDraft, setForecastBucketDraft] = useState<'本月冲刺' | '本季必保' | '下季储备'>('本月冲刺');
  const [forecastAmtDraft, setForecastAmtDraft] = useState('');

  const priceGateEnabled = isFeatureEnabled('sales.priceApproval');
  const contractEnabled = isFeatureEnabled('commerce.salesContract');
  const [contracts, setContracts] = useState<HubRow[]>([]);
  const [contractState, setContractState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [contractRefresh, setContractRefresh] = useState(0);
  const [contractOpen, setContractOpen] = useState(false);
  const [contractTitle, setContractTitle] = useState('');
  const [paymentDays, setPaymentDays] = useState('');
  const [startingContract, setStartingContract] = useState(false);
  useEffect(() => {
    if (API_MODE !== 'remote' || !baseProject || !contractEnabled || topTab !== 'linkage') return;
    const controller = new AbortController();
    setContractState('loading');
    void projectContracts(baseProject, controller.signal).then((rows) => {
      if (controller.signal.aborted) return;
      setContracts(rows);
      setContractState('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setContractState('error');
    });
    return () => controller.abort();
  }, [baseProject?.id, baseProject?.customerName, contractEnabled, topTab, contractRefresh]);

  const dailyEnabled = isFeatureEnabled('synergy.dailyReport');
  const [reportRefresh, setReportRefresh] = useState(0);
  const [reports, setReports] = useState<Awaited<ReturnType<typeof listProjectReports>>>([]);
  const [savingFollow, setSavingFollow] = useState(false);
  const [savingLines, setSavingLines] = useState(false);
  const [savingClosing, setSavingClosing] = useState(false);
  const followId = useRef('');
  const writes = useRef(Promise.resolve());
  const [failedFields, setFailedFields] = useState<Partial<ProjectRecord>>({});
  const [savingFields, setSavingFields] = useState(false);
  const [reportState, setReportState] = useState<'loading' | 'ready' | 'error'>('ready');

  useEffect(() => {
    setReports([]);
    if (API_MODE !== 'remote' || !baseProject?.id || !dailyEnabled) return;
    setReportState('loading');
    const controller = new AbortController();
    void listProjectReports(baseProject.id, controller.signal).then((rows) => {
      if (controller.signal.aborted) return;
      setReports(rows);
      setReportState('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setReportState('error');
    });
    return () => controller.abort();
  }, [baseProject?.id, dailyEnabled, reportRefresh, pushToast]);

  // 远程项目加载真实关联价格审批台账（GET /api/v1/sales/price-approvals?linkedProjectId=...）
  useEffect(() => {
    if (API_MODE !== 'remote' || !baseProject?.id || !priceGateEnabled) {
      setRemoteProjectPrices(null);
      return;
    }
    const ctrl = new AbortController();
    setRemoteProjectPrices(null);
    void listPriceApprovals(
      { linkedProjectId: baseProject.id },
      hubData.priceApproval || [],
      ctrl.signal
    )
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteProjectPrices(res.data.remoteHasRows ? res.data.items : []);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [baseProject?.id, priceListRefreshNonce, priceGateEnabled]);

  const costMissing = priceDraftItems.some((item) => item.costPrice == null || !Number.isFinite(item.costPrice));
  const priceDraftPreview = useMemo(
    () => costMissing ? null :
      calculatePriceFinancials(
        priceDraftItems,
        [],
        Math.max(0, Number(priceExpenseDraft) || 0),
        DEFAULT_MARGIN_REDLINE,
        { taxMode: 'incl' }
      ),
    [priceDraftItems, priceExpenseDraft, costMissing]
  );

  useEffect(() => {
    if (!project) return;
    setTopTab('info');
    setFailedFields({});
    setAddingProductLine(false);
    setFollowOpen(false);
    setPlanSyncedFlash(false);
    setStageWorkTab('checklist');
    setInspectStage(null);
    setGateAlert(null);
    setGateReason(null);
    setJustSignedBanner(false);
    setPriceModalOpen(false);
    setPriceSubmitError(null);
    setQuoteSearch('');
    setTrackerFilter('全部跟踪人');
    setClosingDraft(
      project.closingSummary || {
        result: project.projectStatus === '丢单' ? 'loss' : 'win',
        statusDesc: project.projectStatus === '丢单' ? '已丢单' : '已签约',
        actualSignAmountWan: undefined,
        actualSignDate: '',
        lossReason: project.lossReason || methodologyConfig.options.lossReasons[0] || '',
        remark: '',
      }
    );
  }, [project?.id]);

  // 横向定位当前栏目和阶段，不带动抽屉正文上下滚动。
  useEffect(() => {
    const rail = tabRail.current;
    const tab = rail?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!tab || !rail || rail.scrollWidth <= rail.clientWidth) return;
    rail.scrollBy({
      left: tab.getBoundingClientRect().left - rail.getBoundingClientRect().left + (tab.offsetWidth - rail.clientWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [topTab, project?.id]);
  useEffect(() => {
    if (!project || topTab !== 'info') return;
    const syncScrollHint = () => {
      const el = stageRailRef.current;
      if (!el) return;
      setRailCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    const timer = window.setTimeout(() => {
      const container = isMobile ? mobileStageRail.current : stageRailRef.current;
      const activeBtn = container?.querySelector<HTMLElement>('[data-active-stage="true"]');
      if (container && activeBtn) {
        container.scrollBy({
          left: activeBtn.getBoundingClientRect().left - container.getBoundingClientRect().left + (activeBtn.offsetWidth - container.clientWidth) / 2,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      }
      syncScrollHint();
    }, 120);
    syncScrollHint();
    return () => window.clearTimeout(timer);
  }, [project?.id, inspectStage, project?.stage, topTab, isMobile]);

  const channelMeta = useMemo(
    () => project ? getProjectChannelMeta(project) : null,
    [project, channelMetaVersion]
  );
  const pendingChannelChange = useMemo(
    () => project ? listProjectChannelChanges(project.id).find((c) => c.status === 'PENDING') : undefined,
    [project?.id, channelMetaVersion]
  );

  if (!project || !channelMeta) return null;

  const paused = project.stageSwitchOpen === false && project.stage !== '丢单/取消';
  const isClosed = paused || project.stage === '丢单/取消';
  const currentStageName: Exclude<ProjectStageName, '丢单/取消'> =
    project.stage === '丢单/取消' ? '需求挖掘' : project.stage;
  const activeStageKey = inspectStage || currentStageName;

  const actualStageCfg =
    methodologyConfig.stages.find((s) => s.stageKey === currentStageName) ||
    methodologyConfig.stages[0];
  const customStageCfg =
    methodologyConfig.stages.find((s) => s.stageKey === activeStageKey) ||
    methodologyConfig.stages[0];
  const ironStageCfg =
    SALES_SEVEN_STEPS.find((s) => s.stage === activeStageKey) || SALES_SEVEN_STEPS[0];

  const currentStageIdx = ACTIVE_PROJECT_STAGES.indexOf(currentStageName);
  const nextStage =
    !isClosed && currentStageIdx < ACTIVE_PROJECT_STAGES.length - 1
      ? ACTIVE_PROJECT_STAGES[currentStageIdx + 1]
      : null;
  const nextCustomStage = nextStage
    ? methodologyConfig.stages.find((s) => s.stageKey === nextStage)
    : null;

  const coachChecks = project.coachCriteriaChecks || [false, false, false, false, false];
  const coachHitCount = coachChecks.filter(Boolean).length;
  const isIronActive =
    project.operationMode === 'ironTriangle' && isFeatureEnabled('sales.ironTriangle');
  const stageStay = project.stageStayDays ?? project.stagnantDays ?? 0;
  const unupdatedDays = project.stagnantDays ?? 0;

  const matchedCustomer = API_MODE === 'remote' ? undefined : customers.find((c) => c.name === project.customerName);
  const liveCoachCount = (() => {
    const contactCoaches = (matchedCustomer?.contacts || []).filter(
      (ct) => ct.stance === '教练' || ct.tendency === '教练'
    ).length;
    if (contactCoaches > 0) return contactCoaches;
    return coachHitCount >= 3 ? 1 : 0;
  })();
  const liveBrandLines = (() => {
    const set = new Set<string>();
    if (project.brand) set.add(project.brand);
    (project.items || []).forEach((it) => it.brand && set.add(it.brand));
    (project.productLines || []).forEach((pl) => pl.brand && set.add(pl.brand));
    return set.size;
  })();
  const allEvidences = SALES_SEVEN_STEPS.flatMap((s) => s.evidences);
  const archivedEvidencesCount = allEvidences.filter((e) => Boolean(project.evidenceFiles?.[e.key])).length;
  const evidencePct = allEvidences.length
    ? Math.round((archivedEvidencesCount / allEvidences.length) * 100)
    : 0;
  const liveAnnualOutputWan = matchedCustomer?.revenueHistory?.y2026 ?? 0;
  const kaTargetWan = matchedCustomer?.annualTargetWan ?? 0;
  const kaTargetPct = kaTargetWan > 0 ? Math.round((liveAnnualOutputWan / kaTargetWan) * 100) : 0;
  const pocDoneCount = [
    project.pocMeetings?.kickoff,
    project.pocMeetings?.midterm,
    project.pocMeetings?.report,
  ].filter(Boolean).length;

  const stageCheckPassedCount = customStageCfg.checkpoints.filter((cp) => {
    const rec = project.stageChecks?.[cp.id];
    return rec ? rec.passed : currentStageIdx > ACTIVE_PROJECT_STAGES.indexOf(customStageCfg.stageKey);
  }).length;
  const stageEvDoneCount = ironStageCfg.evidences.filter((ev) =>
    Boolean(project.evidenceFiles?.[ev.key])
  ).length;
  const effectiveStageTab = isIronActive ? stageWorkTab : 'checklist';

  // 关联业务数据（remote 模式下优先使用真实后端价格审批台账）
  const relatedPrices =
    API_MODE === 'remote'
      ? remoteProjectPrices ?? []
      : (hubData.priceApproval || []).filter(
          (r) => r.linkedProjectId === project.id || r.customer === project.customerName
        );
  const priceApproved =
    Boolean((project as NormalizedProjectRecord).priceApproved) ||
    (API_MODE !== 'remote' && (relatedPrices.some((r) => r.status === '审批完成' || r.status === '已通过') ||
      isProjectPriceApproved(project.id)));
  const filteredQuotes = relatedPrices.filter((r) => {
    const q = quoteSearch.trim().toLowerCase();
    if (!q) return true;
    return r.code.toLowerCase().includes(q) || r.title.toLowerCase().includes(q);
  });
  const relatedContracts = API_MODE === 'remote' ? contracts.filter((r) => r.linkedProjectId === project.id) : (hubData.salesContracts || []).filter(
    (r) => r.linkedProjectId === project.id || r.customer === project.customerName
  );
  const relatedDeliveries = (hubData.projectDelivery || []).filter(
    (r) => r.linkedProjectId === project.id || r.customer === project.customerName
  );
  const relatedTests = (hubData.projectTest || []).filter(
    (r) => r.linkedProjectId === project.id || r.customer === project.customerName
  );
  const relatedExpenses = (genericData.lx_expense_account || []).filter(
    (r) =>
      String(r.customer || '').includes(project.customerShortName || project.customerName.slice(0, 4)) ||
      String(r.project || '').includes(project.name.slice(0, 6)) ||
      String(r.owner || '') === project.salesOwner
  );
  const relatedServices = (hubData.serviceManage || []).filter(
    (r) => r.customer === project.customerName
  );
  const relatedReports = API_MODE === 'remote' ? reports : dailyReports.filter(
    (r) =>
      project.customerName.includes(r.customerShort) ||
      (project.customerShortName && r.customerShort.includes(project.customerShortName))
  );
  const historicalProjects = (() => {
    const map = new Map<string, ProjectRecord>();
    if (API_MODE !== 'remote') projects.forEach((p) => map.set(p.id, p));
    (remoteProjects || []).forEach((p) => map.set(p.id, p));
    return Array.from(map.values()).filter(
      (p) => p.customerName === project.customerName && p.id !== project.id
    );
  })();

  // 产品线列表（兼容未初始化的存量项目，自动展示主品牌作为首行）
  const productLines: ProjectProductLine[] =
    project.productLines && (API_MODE === 'remote' || project.productLines.length > 0)
      ? project.productLines
      : [
          {
            id: `pl-default-${project.id}`,
            ownerGroup: methodologyConfig.options.productLineGroups[0] || '网络安全',
            productLine: project.brand,
            brand: project.brand,
            amountWan: Number((project.expectedAmount / 10000).toFixed(2)),
            salesScene: project.driver || '',
          },
        ];

  const productLinesTotalWan = productLines.reduce((sum, l) => sum + (Number(l.amountWan) || 0), 0);

  const followLogs = project.followLogs || [];
  const trackers = ['全部跟踪人', ...Array.from(new Set(followLogs.map((f) => f.operator)))];
  const visibleFollowLogs = followLogs.filter((l) =>
    trackerFilter === '全部跟踪人' ? true : l.operator === trackerFilter
  );

  // 分析达成进度角标与统一风险归类（资金/流程/技术=高风险，时间/竞争=冲刺）
  const analysisScore = computeAnalysisWinScore(methodologyConfig, project.analysisEntries || {});
  const analysisScoreBadge = analysisScore.scoreLabel;
  const riskClass = classifyProjectRisk(project.riskType, project.projectStatus, {
    winStatus: project.winStatus,
    wScore: analysisScore.wScore,
    fScore: analysisScore.fScore,
  });

  const configuredRisks = methodologyConfig.options.riskTypes;
  const highRiskOpts = configuredRisks.filter((r) => (HIGH_RISK_TYPES as readonly string[]).includes(r));
  const sprintRiskOpts = configuredRisks.filter((r) => (SPRINT_RISK_TYPES as readonly string[]).includes(r));
  const otherRiskOpts = configuredRisks.filter(
    (r) => !highRiskOpts.includes(r) && !sprintRiskOpts.includes(r)
  );

  const openMethodConfig = (
    tab: MethodologyTabKey,
    opts?: {
      stageKey?: Exclude<ProjectStageName, '丢单/取消'>;
      analysisSection?: 'elements' | 'winForce' | 'strategy';
    }
  ) => {
    setMethodConfigTab(tab);
    setMethodStageKey(opts?.stageKey);
    setMethodAnalysisSection(opts?.analysisSection);
    setMethodConfigOpen(true);
  };

  const setDraft = (patch: Partial<ProjectRecord>) => {
    setLocalOverrides((prev) => ({
      ...prev, [project.id]: { ...prev[project.id], ...patch },
    }));
  };

  const applyProjectPatch = (patch: Partial<ProjectRecord>) => {
    setDraft(patch);
    onProjectPatched?.(project.id, patch);
    if (isStoreProject) updateProject(project.id, patch);
  };

  // 同一项目按操作顺序提交，失败的输入留在抽屉内，确认后才更新看板。
  const persistFields = (patch: Partial<ProjectRecord>) => {
    if (API_MODE !== 'remote') {
      applyProjectPatch(patch);
      return Promise.resolve(true);
    }
    setDraft(patch);
    setSavingFields(true);
    const task = writes.current.then(async () => {
      try {
        const saved = await saveProjectFields(project.id, patch);
        const confirmed = Object.fromEntries(Object.keys(patch).map((key) => [key, saved[key as keyof ProjectRecord]]));
        onProjectPatched?.(project.id, confirmed);
        setFailedFields((prev) => {
          const remaining = { ...prev };
          for (const key of Object.keys(patch)) delete remaining[key as keyof ProjectRecord];
          return remaining;
        });
        return true;
      } catch {
        setFailedFields((prev) => ({ ...prev, ...patch }));
        pushToast('项目信息未保存，请重试', 'warning');
        return false;
      }
    });
    const pending = task.then(() => {
      if (writes.current === pending) setSavingFields(false);
    });
    writes.current = pending;
    return task;
  };

  const editText = (key: 'driver' | 'background' | 'riskDetail' | 'strategyPlan' | 'nextPlan') => ({
    value: project[key] || '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      (isStoreProject ? applyProjectPatch : setDraft)({ [key]: e.currentTarget.value }),
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (API_MODE === 'remote' && e.currentTarget.value !== (baseProject?.[key] || '')) {
        void persistFields({ [key]: e.currentTarget.value });
      }
    },
  });

  const formatCheckpointError = (reason: string | undefined, isIronGate = false): string => {
    if (reason && !/^接口请求失败\s*\(\d+\)$/.test(reason.trim())) {
      return reason;
    }
    if (reason?.includes('403')) {
      return isIronGate
        ? '无权更新铁三角评审状态，需管理员或评审权限'
        : '无权更新此项目推进要点';
    }
    if (isIronGate) {
      return '评审状态保存失败，请确认项目已启用铁三角且处于对应阶段';
    }
    return '推进要点保存失败，请刷新当前阶段后重试';
  };

  const handleToggleCheckpoint = async (
    checkpointId: string,
    passed: boolean,
    note?: string,
    selectedTags?: string[]
  ) => {
    const prevChecks = project.stageChecks || {};
    const existing = prevChecks[checkpointId] || { passed: false, note: '', selectedTags: [] };
    const nextRec = {
      passed,
      note: note !== undefined ? note : existing.note,
      selectedTags: selectedTags !== undefined ? selectedTags : existing.selectedTags,
    };
    const nextChecks = { ...prevChecks, [checkpointId]: nextRec };

    if (API_MODE === 'remote') {
      if (activeStageKey !== currentStageName) {
        pushToast('仅可更新项目当前所处阶段的推进要点', 'warning');
        return;
      }
      if (savingCheckpointKey === checkpointId) return;
      setSavingCheckpointKey(checkpointId);
      try {
        const res = await toggleCheckpoint(project.id, {
          checkpointId,
          passed,
          note: nextRec.note,
          selectedTags: nextRec.selectedTags,
        });
        if (res.source !== 'remote') {
          pushToast(formatCheckpointError(res.fallbackReason, false), 'warning');
          return;
        }
        setLocalOverrides((prev) => ({
          ...prev,
          [project.id]: {
            ...(prev[project.id] || {}),
            stageChecks: nextChecks,
            techApproved: checkpointId === 's2-tech' ? passed : project.techApproved,
          },
        }));
        onProjectPatched?.(project.id, { stageChecks: nextChecks });
        if (isStoreProject) {
          updateProjectCheckpoint(project.id, checkpointId, passed, note, selectedTags);
        }
        setGateAlert(null);
      } finally {
        setSavingCheckpointKey(null);
      }
      return;
    }

    setLocalOverrides((prev) => ({
      ...prev,
      [project.id]: {
        ...(prev[project.id] || {}),
        stageChecks: nextChecks,
        techApproved: checkpointId === 's2-tech' ? passed : project.techApproved,
        lastFollowAt: getTodayStr(),
      },
    }));
    onProjectPatched?.(project.id, { stageChecks: nextChecks });
    if (isStoreProject) {
      updateProjectCheckpoint(project.id, checkpointId, passed, note, selectedTags);
    }
  };

  const handleToggleIronReviewGate = async (
    gateCode: 'ATI' | 'ATB',
    nextStatus: '未触发' | '待评审' | '已通过'
  ) => {
    const gateKey = gateCode === 'ATI' ? 'ati' : 'atb';
    const passed = nextStatus === '已通过';
    const nextGates = {
      ati: project.reviewGates?.ati || '未触发',
      atb: project.reviewGates?.atb || '未触发',
      handoverSigned: Boolean(project.reviewGates?.handoverSigned),
      ...project.reviewGates,
      [gateKey]: nextStatus,
    };

    if (API_MODE === 'remote') {
      if (activeStageKey !== currentStageName) {
        pushToast('仅项目当前所处阶段可更新评审状态', 'warning');
        return;
      }
      if (savingCheckpointKey === gateCode) return;
      setSavingCheckpointKey(gateCode);
      try {
        const res = await toggleCheckpoint(project.id, {
          checkpointId: gateCode,
          passed,
          note: nextStatus,
          selectedTags: [],
        });
        if (res.source !== 'remote') {
          pushToast(formatCheckpointError(res.fallbackReason, true), 'warning');
          return;
        }
        const nextChecks = {
          ...(project.stageChecks || {}),
          [gateCode]: { passed, note: nextStatus, selectedTags: [] },
        };
        applyProjectPatch({ reviewGates: nextGates, stageChecks: nextChecks });
        if (isStoreProject) {
          updateProjectReviewGate(project.id, { [gateKey]: nextStatus });
        }
        setGateAlert(null);
        setGateReason(null);
        pushToast(`${gateCode} 评审状态已更新为「${nextStatus}」`, 'success');
      } finally {
        setSavingCheckpointKey(null);
      }
      return;
    }

    applyProjectPatch({ reviewGates: nextGates });
    if (isStoreProject) {
      updateProjectReviewGate(project.id, { [gateKey]: nextStatus });
    }
  };

  const handleAdvance = async () => {
    if (!nextStage || advancingStage) return;

    if (isStoreProject && API_MODE !== 'remote') {
      const res = advanceProjectStage(project.id, nextStage);
      if (!res.ok) {
        setGateAlert(res.message || '请先完成当前阶段必检项');
        setGateReason(res.reason || null);
        if (res.reason === 'NEED_POC_REPORT') {
          setInspectStage('方案评估');
          setStageWorkTab('iron');
        } else if (res.reason === 'NEED_HANDOVER') {
          setInspectStage('项目中标');
          setStageWorkTab('iron');
        } else if (res.reason === 'NEED_CHECKPOINTS') {
          setInspectStage(currentStageName);
          setStageWorkTab('checklist');
        }
      } else {
        setGateAlert(null);
        setGateReason(null);
        setInspectStage(nextStage);
        if (nextStage === '合同签约') setJustSignedBanner(true);
      }
      return;
    }

    if (API_MODE !== 'remote') {
      const gate = validateStageAdvanceGate({
        project,
        targetStage: nextStage,
        methodologyConfig,
        ironTriangleEnabled: isFeatureEnabled('sales.ironTriangle'),
        priceApprovalEnabled: priceGateEnabled,
        priceApproved,
      });

      if (!gate.ok) {
        setGateAlert(gate.message || '请先完成当前阶段必检项');
        setGateReason(gate.reason || null);
        pushToast(gate.message || '请先完成当前阶段必检项', 'warning');
        if (gate.reason === 'NEED_POC_REPORT') {
          setInspectStage('方案评估');
          setStageWorkTab('iron');
        } else if (gate.reason === 'NEED_HANDOVER') {
          setInspectStage('项目中标');
          setStageWorkTab('iron');
        } else if (gate.reason === 'NEED_CHECKPOINTS') {
          setInspectStage(currentStageName);
          setStageWorkTab('checklist');
        }
        return;
      }
    }

    setAdvancingStage(true);
    try {
      const apiRes = await advanceProjectStageApi(project.id, {
        targetStage: nextStage,
        currentStage: project.stage,
        project,
        methodologyConfig,
        ironTriangleEnabled: isFeatureEnabled('sales.ironTriangle'),
        priceApprovalEnabled: priceGateEnabled,
        priceApproved,
      });

      if (API_MODE === 'remote' && apiRes.source !== 'remote') {
        const rawReason = apiRes.fallbackReason?.trim() || '';
        const hasSpecificMsg = Boolean(rawReason && !/^接口请求失败\s*\(\d+\)$/.test(rawReason));
        const curStageCfg =
          methodologyConfig.stages.find((s) => s.stageKey === currentStageName) || customStageCfg;
        const missingReqs = curStageCfg.checkpoints.filter(
          (cp) => cp.required && !project.stageChecks?.[cp.id]?.passed
        );
        const needAti =
          isIronActive &&
          currentStageName === '需求挖掘' &&
          project.reviewGates?.ati !== '已通过' &&
          !project.stageChecks?.ATI?.passed;
        const needAtb =
          isIronActive &&
          currentStageName === '采购执行' &&
          project.reviewGates?.atb !== '已通过' &&
          !project.stageChecks?.ATB?.passed;
        const needPrice = nextStage === '合同签约' && priceGateEnabled && !priceApproved;

        let errMsg = rawReason;
        if (!hasSpecificMsg) {
          if (/\(5\d\d\)/.test(rawReason)) {
            errMsg = '阶段未更新，请重试';
          } else if (rawReason.includes('403')) {
            errMsg = '无权推进此项目阶段';
          } else if (project.stageSwitchOpen === false) {
            errMsg = '项目已暂停，请先恢复跟进';
          } else if (needPrice) {
            errMsg = '请先完成价格审批，再推进签约';
          } else if (nextStage === '合同签约' && contractEnabled && !missingReqs.length) {
            errMsg = '请核对合同金额，并完成销售合同审批与签章';
            setTopTab('linkage');
          } else if (needAti && missingReqs.length === 0) {
            errMsg = '请先通过铁三角 ATI 评审';
          } else if (needAtb && missingReqs.length === 0) {
            errMsg = '请先通过铁三角 ATB 评审';
          } else if (needAti) {
            errMsg = `请先完成当前阶段必检要点（${missingReqs.map((c) => c.title).join('、')}）并通过铁三角 ATI 评审`;
          } else if (needAtb) {
            errMsg = `请先完成当前阶段必检要点（${missingReqs.map((c) => c.title).join('、')}）并通过铁三角 ATB 评审`;
          } else if (missingReqs.length > 0) {
            errMsg = `请先完成当前阶段必检要点：${missingReqs.map((c) => c.title).join('、')}`;
          } else {
            errMsg = '阶段未更新，请核对推进条件后重试';
          }
        }

        setGateAlert(errMsg);
        if (errMsg.includes('价格审批') || needPrice) {
          setGateReason('NEED_PRICE_APPROVAL');
        } else if (
          errMsg.includes('ATI') ||
          errMsg.includes('ATB') ||
          ((needAti || needAtb) && missingReqs.length === 0)
        ) {
          setGateReason('NEED_CHECKPOINTS');
          setInspectStage(currentStageName);
          setStageWorkTab('iron');
        } else if (errMsg.includes('请先完成') || missingReqs.length > 0) {
          setGateReason('NEED_CHECKPOINTS');
          setInspectStage(currentStageName);
          setStageWorkTab('checklist');
        } else {
          setGateReason(null);
        }
        pushToast(errMsg, 'warning');
        return;
      }

      if (!apiRes.data.ok) {
        const errMsg = apiRes.data.message || '请先完成当前阶段必检项';
        setGateAlert(errMsg);
        setGateReason(apiRes.data.reason || null);
        pushToast(errMsg, 'warning');
        return;
      }

      const today = getTodayStr();
      const stagePatch: Partial<ProjectRecord> = {
        stage: nextStage,
        projectStatus: nextStage === '合同签约' ? '签约' : project.projectStatus,
        winStatus: project.winStatus,
        stageStayDays: 0,
        stageEnteredAt: today,
      };

      setLocalOverrides((prev) => ({
        ...prev,
        [project.id]: { ...(prev[project.id] || {}), ...stagePatch },
      }));
      onProjectPatched?.(project.id, stagePatch);
      if (isStoreProject) {
        advanceProjectStage(project.id, nextStage);
      } else {
        pushToast(
          nextStage === '合同签约' ? '项目已签约' : `已推进至「${nextStage}」`,
          'success'
        );
      }
      setGateAlert(null);
      setGateReason(null);
      setInspectStage(nextStage);
      if (nextStage === '合同签约') {
        setJustSignedBanner(true);
      }
    } finally {
      setAdvancingStage(false);
    }
  };

  const openFollow = () => {
    followId.current = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    setSyncDaily(dailyEnabled);
    setFollowOpen(true);
  };

  const handleSyncPlanToDaily = async (text: string) => {
    if (!dailyEnabled) return;
    setPlanSyncedFlash(false);
    const trimmed = text.trim();
    if (!trimmed) {
      pushToast('请先填写下一步计划再同步至日报', 'warning');
      return;
    }
    if (isStoreProject) syncProjectNextPlanToDailyReport(project.id, trimmed);
    const sync = await syncNextPlanToDailyReport(project.id, {
      planText: trimmed,
      projectName: project.name,
      customerShort: project.customerShortName || project.customerName.slice(0, 6),
      stage: project.stage,
      owner: user?.name,
      dept: user?.department,
    });
    if (sync.source === 'fallback') {
      pushToast('日报未同步，请重试', 'warning');
      return;
    }
    if (!isStoreProject) {
      pushToast('已同步至今日工作日报', 'success');
    }
    if (sync.source === 'remote') setReportRefresh((n) => n + 1);
    setPlanSyncedFlash(true);
    window.setTimeout(() => setPlanSyncedFlash(false), 1800);
  };

  const handleToggleStageSwitch = async (active: boolean, reason?: string, remark?: string) => {
    if (switching) return;
    setSwitching(true);
    const result = await toggleStageSwitch(project.id, active, {
      lossReason: active ? undefined : reason,
      remark,
    });
    setSwitching(false);
    if (result.source === 'fallback' || result.data.active !== active) {
      pushToast('跟进状态未更新，请刷新后重试', 'warning');
      return;
    }
    if (result.source === 'remote') {
      applyProjectPatch({ stageSwitchOpen: active });
      pushToast(active ? '已恢复跟进' : '已暂停跟进', 'success');
      setLossRemark('');
      setLossOpen(false);
      return;
    }
    const patch: Partial<ProjectRecord> = active
      ? {
          stageSwitchOpen: true,
          projectStatus: project.stage === '合同签约' ? '签约' : '跟单中',
          stage: project.stage === '丢单/取消' ? '需求挖掘' : project.stage,
        }
      : {
          stageSwitchOpen: false,
          projectStatus: '丢单',
          stage: '丢单/取消',
          lossReason: reason || lossReason,
        };
    setLocalOverrides((prev) => ({
      ...prev,
      [project.id]: { ...(prev[project.id] || {}), ...patch },
    }));
    onProjectPatched?.(project.id, patch);
    if (isStoreProject) {
      if (active) {
        reopenProjectStageSwitch(project.id);
      } else {
        closeProjectStageSwitch(project.id, reason || lossReason, remark);
      }
    } else {
      pushToast(active ? '已恢复项目跟进' : '已标记为丢单', active ? 'success' : 'warning');
    }
    setLossRemark('');
    setLossOpen(false);
  };

  const handleSubmitClosing = async () => {
    if (savingClosing || project.closingSummary) return;
    if (API_MODE === 'remote' && closingDraft.result === 'win' && project.stage !== '合同签约') {
      pushToast('请先完成合同签约', 'warning');
      return;
    }
    setSavingClosing(true);
    const res = await submitClosingSummary(project.id, closingDraft);
    setSavingClosing(false);
    if (res.source === 'fallback' || !res.data.ok) {
      pushToast(res.data.message || '结项信息未保存，请核对后重试', 'warning');
      return;
    }
    const closingPatch: Partial<ProjectRecord> = {
      closingSummary: res.data.summary,
      ...(res.data.summary.result === 'loss'
        ? { projectStatus: '丢单', stage: '丢单/取消', stageSwitchOpen: false, lossReason: res.data.summary.lossReason }
        : {}),
    };
    setLocalOverrides((prev) => ({
      ...prev,
      [project.id]: { ...(prev[project.id] || {}), ...closingPatch },
    }));
    onProjectPatched?.(project.id, closingPatch);
    if (isStoreProject) {
      saveProjectClosingSummary(project.id, res.data.summary);
    } else {
      pushToast('结项总结已保存', 'success');
    }
    if (res.data.summary.result === 'win' && ingestWinToKb) {
      void ingestWinCase({
        projectId: project.id,
        projectName: project.name,
        customerIndustry: matchedCustomer?.industry1,
        brand: project.brand,
        amountWan:
          res.data.summary.actualSignAmountWan ??
          Math.round((project.expectedAmount / 10000) * 10) / 10,
        summary: res.data.summary.remark || project.strategyPlan || '顺利完成签约结项',
        items: project.items,
        desensitize: true,
      }).then(() => {
        pushToast('已脱敏沉淀至实战经验库', 'success');
      });
    }
  };

  const handleApplyBomItems = (
    nextItems: EquipmentLineItem[],
    mode: 'replace' | 'append',
    sourceLabel: string
  ) => {
    const merged = mode === 'append' ? [...(project.items || []), ...nextItems] : nextItems;
    const patch: Partial<ProjectRecord> = { items: merged };
    setLocalOverrides((prev) => ({
      ...prev,
      [project.id]: { ...(prev[project.id] || {}), ...patch },
    }));
    onProjectPatched?.(project.id, patch);
    if (isStoreProject) {
      updateProject(project.id, patch);
    }
    setShowQuoteItems(true);
    pushToast(`已导入 ${nextItems.length} 项设备清单（${sourceLabel}）`, 'success');
  };

  const launchPriceApproval = () => {
    const initialItems: EquipmentLineItem[] =
      project.items && project.items.length > 0
        ? project.items.map((it, idx) => {
            const unit = Math.max(0, Number(it.unitPrice) || 0);
            const list = it.listPrice ?? unit;
            return {
              ...it,
              id: it.id || `prj-pa-${Date.now()}-${idx}`,
              model: it.model && it.model !== it.productName ? it.model : '',
              qty: Math.max(1, Math.round(Number(it.qty) || 1)),
              listPrice: list,
              unitPrice: unit,
              taxRate: Number.isFinite(Number(it.taxRate)) ? Number(it.taxRate) : 13,
            };
          })
        : productLines.map((pl, idx) => {
            const unit = Math.round(pl.amountWan * 1_000_000) / 100;
            return {
              id: `prj-pa-${Date.now()}-${idx}`,
              brand: pl.brand || project.brand || '深信服',
              productName: pl.productLine || `${project.brand || '安全'}方案`,
              invoiceName: pl.productLine || '信息安全设备',
              model: '',
              spec: pl.salesScene || '标准配置',
              unit: '套',
              qty: 1,
              listPrice: unit,
              unitPrice: unit,
              taxRate: 13,
              isStrategic: true,
              isGift: false,
            };
          });
    setPriceDraftItems(initialItems);
    setPriceExpenseDraft('0');
    setTerms(initialQuoteTerms(project));
    setPriceReasonDraft('');
    setPriceSubmitError(null);
    setPriceModalOpen(true);
  };

  const handleSubmitProjectPriceApproval = async () => {
    if (priceDraftItems.length === 0) {
      setPriceSubmitError('请至少保留一条产品报价明细');
      return;
    }
    if (costMissing) {
      setPriceSubmitError('请填写每项采购成本');
      return;
    }
    const invalidRow = priceDraftItems.find(
      (it) =>
        !(Number(it.qty) > 0) ||
        Number(it.costPrice) < 0 ||
        (!it.isGift && Number(it.unitPrice) < 0)
    );
    if (invalidRow) {
      setPriceSubmitError('请检查产品数量与单价，数量须大于 0 且单价不可为负');
      return;
    }
    setPriceSubmitting(true);
    setPriceSubmitError(null);
    try {
      const res = await createPriceApproval({
        ...terms,
        title: terms.title.trim() || `${project.name}价格审批`,
        customerName: project.customerName,
        owner: project.salesOwner || user?.name || '当前销售',
        linkedProjectId: project.id,
        estimatedExpenseAmount: Math.max(0, Number(priceExpenseDraft) || 0),
        companyMarginRedline: DEFAULT_MARGIN_REDLINE,
        applyReason: priceReasonDraft.trim(),
        items: priceDraftItems,
      });

      if (API_MODE === 'remote' && res.source !== 'remote') {
        const errMsg = res.fallbackReason || '提交价格审批失败，请检查报价明细';
        setPriceSubmitError(errMsg);
        pushToast(errMsg, 'warning');
        return;
      }

      const createdRow = res.data.row;
      setRemoteProjectPrices((prev) => [
        createdRow,
        ...(prev || []).filter((r) => r.id !== createdRow.id),
      ]);
      setPriceModalOpen(false);
      if (API_MODE === 'remote') {
        setPriceListRefreshNonce((n) => n + 1);
      }
      pushToast(`已提交价格审批 ${createdRow.code}`, 'success');
    } finally {
      setPriceSubmitting(false);
    }
  };

  const saveLines = async (lines: ProjectProductLine[]) => {
    if (savingLines) return false;
    setSavingLines(true);
    try {
      const saved = API_MODE === 'remote' ? await saveProjectLines(project, lines) : {
        productLines: lines,
        expectedAmount: Math.round(lines.reduce((sum, line) => sum + line.amountWan, 0) * 10000),
      };
      applyProjectPatch(saved);
      return true;
    } catch (err) {
      pushToast(err instanceof RangeError ? err.message : '产品信息未保存，请重试', 'warning');
      return false;
    } finally {
      setSavingLines(false);
    }
  };

  const saveProductLine = async () => {
    if (API_MODE === 'remote' && !lineDraft.brand?.trim()) {
      pushToast('请输入产品品牌', 'warning');
      return;
    }
    if (!lineDraft.productLine.trim()) {
      pushToast('请输入产品线名称', 'warning');
      return;
    }
    let nextLines: ProjectProductLine[];
    if (editingLineId) {
      nextLines = productLines.map((l) =>
        l.id === editingLineId ? { ...lineDraft, id: editingLineId, amountWan: Number(lineDraft.amountWan) || 0 } : l
      );
    } else {
      nextLines = [
        ...productLines,
        { ...lineDraft, id: `pl-${Date.now()}`, amountWan: Number(lineDraft.amountWan) || 0 },
      ];
    }
    if (!await saveLines(nextLines)) return;

    setAddingProductLine(false);
    setEditingLineId(null);
    setLineDraft({
      ownerGroup: methodologyConfig.options.productLineGroups[0] || '网络安全',
      productLine: '',
      brand: project.brand,
      amountWan: 0,
      salesScene: methodologyConfig.options.salesScenes[0] || '等保合规建设',
    });
    pushToast('产品线与预签金额汇总已更新', 'success');
  };

  const deleteProductLine = async (id: string) => {
    const nextLines = productLines.filter((l) => l.id !== id);
    if (!await saveLines(nextLines)) return;

    pushToast('已移除该产品线行', 'info');
  };

  const syncFromQuoteSystem = async () => {
    setSyncingQuote(true);
    try {
      const res = await syncPriceFromQuotation(project.id, {
        project,
        priceApprovals: hubData.priceApproval,
        productLines,
      });
      if (res.source === 'fallback' || !res.data.matched) {
        pushToast(res.fallbackReason?.startsWith('暂无') ? res.fallbackReason : '报价单未同步，请重试', 'warning');
        return;
      }
      if (res.source === 'remote' && res.data.quotation?.items?.length) {
        setAddingProductLine(false);
        // 项目只保留销售侧明细，不将采购价带入项目记录。
        const items = res.data.quotation.items.map(({ costPrice, ...item }) => item);
        applyProjectPatch({
          items,
          expectedAmount: res.data.syncedAmountYuan,
          brand: items[0].brand,
          productLines: items.map((item) => ({
            id: item.id,
            ownerGroup: '',
            productLine: item.productName,
            brand: item.brand,
            amountWan: item.isGift ? 0 : item.qty * item.unitPrice / 10000,
            salesScene: '',
          })),
        });
      } else if (res.data.updatedProductLines && res.data.updatedProductLines.length > 0) {
        applyProjectPatch({
          productLines: res.data.updatedProductLines,
          expectedAmount: res.data.syncedAmountYuan,
        });
      } else {
        applyProjectPatch({ expectedAmount: res.data.syncedAmountYuan });
      }
      pushToast(res.data.message, 'success');
    } finally {
      setSyncingQuote(false);
    }
  };

  // 项目诊断助手建议（下沉至 methodology.api.ts）
  const diagSuggestions = buildProjectDiagnosisSuggestions(
    project,
    methodologyConfig,
    activeStageKey,
    nextStage
  );

  return (
    <>
      <Drawer
        open={Boolean(project)}
        onClose={onClose}
        title={project.name}
        subtitle={`${project.code} · ${project.customerName}`}
        badge={<StatusBadge value={project.winStatus} />}
        tone={isClosed ? 'rose' : project.isKeyProject || project.operationMode === 'ironTriangle' ? 'indigo' : 'brand'}
        widthClass="max-w-6xl"
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5 [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]"
        footer={
          <div className="flex w-full flex-col gap-2 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-slate-500">
              <span>
                当前阶段：
                <strong className="text-slate-900">
                  {actualStageCfg.locked
                    ? actualStageCfg.title
                    : `${actualStageCfg.code} ${actualStageCfg.title}`}
                </strong>
              </span>
              {project.projectStatus === '跟单中' && (
                <span className="tabular-nums">
                  · 停留{' '}
                  <strong
                    className={
                      stageStay >= methodologyConfig.stageEscalationDays
                        ? 'text-[#DC2626]'
                        : stageStay >= methodologyConfig.stageWarnDays
                        ? 'text-[#B45309]'
                        : 'text-slate-800'
                    }
                  >
                    {stageStay} 天
                  </strong>
                </span>
              )}
              {savingFields ? <span role="status">保存中...</span> : Object.keys(failedFields).length > 0 && (
                <button type="button" className="text-[#DC2626]" onClick={() => void persistFields(failedFields)}>
                  重新保存项目信息
                </button>
              )}
              <span className="tabular-nums">· 评分 {analysisScoreBadge}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isClosed}
                onClick={() => {
                  setFollowStrategy(project.strategyPlan || '');
                  setFollowPlan(project.nextPlan || '');
                  setFollowText('');
                  openFollow();
                }}
                className="oa-btn-ghost min-h-[38px] flex-1 px-2.5 text-xs disabled:opacity-40 sm:h-8 sm:min-h-0 sm:flex-none"
              >
                <Plus className="h-3.5 w-3.5" />
                新增跟踪
              </button>
              {nextStage && !isClosed ? (
                <button
                  type="button"
                  disabled={advancingStage}
                  onClick={() => void handleAdvance()}
                  className="oa-btn-brand min-h-[38px] flex-1 px-3 text-xs disabled:opacity-50 sm:h-8 sm:min-h-0 sm:flex-none sm:px-3.5"
                >
                  <span className="truncate">
                    {advancingStage
                      ? '推进中...'
                      : `推进至「${nextCustomStage?.locked ? nextCustomStage.title : `${nextCustomStage?.code || ''} ${nextCustomStage?.title || nextStage}`}」`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </button>
              ) : paused ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[#DC2626]">
                  <Lock className="h-4 w-4" />
                  已暂停跟进
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-[#0F8A5F]">
                  <CheckCircle2 className="h-4 w-4" />
                  {isClosed ? '项目已归档锁定' : '已签约闭环'}
                </span>
              )}
            </div>
          </div>
        }
        headerExtra={
          isMobile ? undefined : (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => openMethodConfig(topTab === 'analysis' ? 'analysis' : 'stages')}
              className="oa-btn-ghost h-7 px-2.5 text-[11px]"
              title="自定义阶段要点与分析话术"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
              自定义配置
            </button>
            <button
              type="button"
              onClick={() => {
                setForecastMonthDraft(
                  project.forecastMonth || project.expectedSignDate?.slice(0, 7) || new Date().toISOString().slice(0, 7)
                );
                setForecastBucketDraft(project.forecastBucket || '本月冲刺');
                setForecastAmtDraft(
                  project.forecastAmountWan != null
                    ? String(project.forecastAmountWan)
                    : String(Number((project.expectedAmount / 10000).toFixed(1)))
                );
                setForecastOpen(true);
              }}
              className="oa-btn-ghost h-7 px-2.5 text-[11px]"
            >
              <TrendingUp className="h-3.5 w-3.5 text-[#0F8A5F]" />
              销售预测
            </button>
            <button
              type="button"
              onClick={() =>
                API_MODE === 'remote' ? pushToast('请到服务工单页面派单', 'warning') : pushToast(`已向售前 ${project.preSalesOwner} 与交付团队派发项目支持工单`, 'success')
              }
              className="oa-btn-brand h-7 px-2.5 text-[11px]"
            >
              <Send className="h-3 w-3" />
              派发工单
            </button>
            <button
              type="button"
              disabled={switching || (API_MODE === 'remote' && (project.stage === '丢单/取消' || project.stage === '合同签约'))}
              onClick={() => {
                if (isClosed) {
                  void handleToggleStageSwitch(true);
                } else {
                  setLossOpen(true);
                }
              }}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                isClosed
                  ? 'border-rose-300 bg-rose-50 text-[#DC2626] hover:bg-rose-100'
                  : 'border-emerald-200 bg-emerald-50 text-[#0F8A5F] hover:bg-emerald-100'
              }`}
            >
              <Power className="h-3 w-3" />
              {paused ? '已暂停' : isClosed ? '已丢单' : project.stage === '合同签约' ? '已签约' : '跟进中'}
            </button>
          </div>
          )
        }
      >
        <div className="space-y-4 text-xs">
          {/* 渠道 → 终端客户 → 项目 三层穿透链路条 */}
          {isFeatureEnabled('basics.channel') && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
              <span className="inline-flex max-w-[240px] items-center gap-1.5 rounded-md bg-[#EEF3FF] px-2 py-0.5 font-semibold text-[#1D46B8]">
                <Building2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{channelMeta.channelName || '直客'}</span>
                {channelMeta.channelLevel && (
                  <span className="shrink-0 whitespace-nowrap rounded bg-white/80 px-1 text-[10px] font-medium text-[#2356D8]">
                    {channelMeta.channelLevel}
                  </span>
                )}
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {onOpenCustomer ? (
                <button
                  type="button"
                  onClick={() => onOpenCustomer(project.customerName)}
                  className="max-w-[220px] truncate font-semibold text-slate-800 hover:text-[#2356D8] hover:underline"
                >
                  {project.customerName}
                </button>
              ) : (
                <span className="max-w-[220px] truncate font-semibold text-slate-800">
                  {project.customerName}
                </span>
              )}
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="max-w-[260px] truncate font-medium text-slate-600">{project.name}</span>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <span className="whitespace-nowrap rounded bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-medium text-slate-700">
                {channelMeta.bizMode} · {channelMeta.sourceMode}
              </span>
              <span className="hidden rounded bg-[#F3F6FA] px-2 py-0.5 text-[11px] text-slate-600 sm:inline-block">
                {channelMeta.demandScenario}
              </span>
              <button
                type="button"
                disabled={isClosed || project.stage === '合同签约'}
                title={isClosed || project.stage === '合同签约' ? '已结案项目不可变更渠道' : undefined}
                onClick={() => setChannelModalOpen(true)}
                className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                  pendingChannelChange
                    ? 'border-amber-200 bg-amber-50 text-[#B45309] hover:bg-amber-100'
                    : 'border-[#C7D8FE] bg-white text-[#2356D8] hover:bg-[#EEF3FF]'
                }`}
              >
                <GitCompareArrows className="h-3 w-3" />
                {pendingChannelChange ? '渠道变更待审' : '变更渠道'}
              </button>
            </div>
          </div>
          )}

          {/* 手机端快捷动作条（替代抽屉顶栏多按钮，避免 375px 标题被挤碎） */}
          <div className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5 md:hidden">
            <button
              type="button"
              onClick={() => openMethodConfig(topTab === 'analysis' ? 'analysis' : 'stages')}
              className="oa-btn-ghost h-8 shrink-0 px-2.5 text-[11px]"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
              自定义配置
            </button>
            <button
              type="button"
              onClick={() => {
                setForecastMonthDraft(
                  project.forecastMonth || project.expectedSignDate?.slice(0, 7) || new Date().toISOString().slice(0, 7)
                );
                setForecastBucketDraft(project.forecastBucket || '本月冲刺');
                setForecastAmtDraft(
                  project.forecastAmountWan != null
                    ? String(project.forecastAmountWan)
                    : String(Number((project.expectedAmount / 10000).toFixed(1)))
                );
                setForecastOpen(true);
              }}
              className="oa-btn-ghost h-8 shrink-0 px-2.5 text-[11px]"
            >
              <TrendingUp className="h-3.5 w-3.5 text-[#0F8A5F]" />
              销售预测
            </button>
            <button
              type="button"
              onClick={() =>
                API_MODE === 'remote'
                  ? pushToast('请到服务工单页面派单', 'warning')
                  : pushToast(`已向售前 ${project.preSalesOwner} 与交付团队派发项目支持工单`, 'success')
              }
              className="oa-btn-brand h-8 shrink-0 px-2.5 text-[11px]"
            >
              <Send className="h-3 w-3" />
              派发工单
            </button>
            <button
              type="button"
              disabled={switching || (API_MODE === 'remote' && (project.stage === '丢单/取消' || project.stage === '合同签约'))}
              onClick={() => {
                if (isClosed) {
                  void handleToggleStageSwitch(true);
                } else {
                  setLossOpen(true);
                }
              }}
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                isClosed
                  ? 'border-rose-300 bg-rose-50 text-[#DC2626]'
                  : 'border-emerald-200 bg-emerald-50 text-[#0F8A5F]'
              }`}
            >
              <Power className="h-3 w-3" />
              {paused ? '已暂停' : isClosed ? '已丢单' : project.stage === '合同签约' ? '已签约' : '跟进中'}
            </button>
          </div>

          {/* 顶部一级核心页签（手机/平板单行横滑 + 柔和右缘渐隐，桌面端同行对齐） */}
          <div className="flex flex-col gap-2 border-b border-[#E2E8F0] pb-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative min-w-0">
              <div role="group" aria-label="项目栏目" ref={tabRail} onKeyDown={moveTabFocus} className="no-scrollbar -mx-1 flex flex-nowrap items-center gap-1 overflow-x-auto pl-1 pr-10 lg:pr-1">
                {(
                  [
                    { key: 'info', label: '项目信息' },
                    { key: 'analysis', label: `项目分析 (${methodologyConfig.methodologyName})`, badge: analysisScoreBadge },
                    ...(dailyEnabled ? [{ key: 'reports', label: '日报记录', count: relatedReports.length }] : []),
                    { key: 'history', label: '历史项目', count: historicalProjects.length },
                    ...(API_MODE === 'remote'
                      ? (contractEnabled ? [{ key: 'linkage', label: '销售合同' }] : [])
                      : [{ key: 'linkage', label: '合同与交付', count: relatedContracts.length + relatedDeliveries.length + relatedTests.length }]),
                  ] as { key: TopDetailTab; label: string; count?: number; badge?: string }[]
                ).map((t) => {
                  const active = topTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTopTab(t.key)}
                      className={`relative inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 sm:px-3.5 sm:py-2 ${
                        active
                          ? 'bg-[#EEF3FF] text-[#1D46B8]'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="max-w-[15rem] truncate" title={t.label}>{t.label}</span>
                      {t.badge && (
                        <span className="rounded-full bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#2356D8] ring-1 ring-[#C7D8FE]">
                          {t.badge}
                        </span>
                      )}
                      {t.count !== undefined && (
                        <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] tabular-nums text-slate-500 ring-1 ring-[#E2E8F0]">
                          {t.count}
                        </span>
                      )}
                      {active && (
                        <motion.span
                          layoutId="project-drawer-top-tab"
                          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                          className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[#2356D8]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[#F7F9FC] via-[#F7F9FC]/90 to-transparent lg:hidden"
              />
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 text-[11px] text-slate-500">
              {isIronActive && <KeyProjectBadge label="KA 铁三角" iron />}
              <StatusBadge value={paused ? '已暂停' : project.projectStatus} />
              <span className="shrink-0 whitespace-nowrap font-bold tabular-nums text-[#2356D8]">
                ¥{(project.expectedAmount / 10000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}万
              </span>
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={topTab}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
          {/* ==================== TAB 1: 项目信息（图 4、图 5、图 6） ==================== */}
          {topTab === 'info' && (
            <div className="space-y-4">
              {!isClosed && <DealTruthCoachPanel projectId={project.id} salesOwner={project.salesOwner} onNotify={pushToast} />}
              {/* 1. 核心摘要条（单层白卡 + 细分割线，去嵌套盒子） */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <div className="text-[11px] text-slate-400">关联客户</div>
                    <button
                      type="button"
                      onClick={() => onOpenCustomer?.(project.customerName)}
                      className="mt-1 truncate text-left font-semibold text-[#2356D8] hover:underline"
                    >
                      {project.customerName}
                    </button>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">预签日期 / 销售预测</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <input
                        type="date"
                        disabled={isClosed}
                        aria-label="预计签约日"
                        value={project.expectedSignDate}
                        onChange={(e) => void persistFields({ expectedSignDate: e.target.value })}
                        className="oa-input h-7 w-[124px] py-0.5 text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={isClosed}
                        onClick={async () => {
                          if (project.forecastMonth) {
                            setForecastMonthDraft(project.forecastMonth);
                            setForecastBucketDraft(project.forecastBucket || '本月冲刺');
                            setForecastAmtDraft(String(project.forecastAmountWan ?? project.expectedAmount / 10000));
                            setForecastOpen(true);
                          } else {
                            const ym = project.expectedSignDate.slice(0, 7) || getTodayStr().slice(0, 7);
                            if (!await persistFields({
                              forecastMonth: ym,
                              forecastBucket: '本月冲刺',
                            })) return;
                            pushToast(`已纳入 ${ym} 销售预测`, 'success');
                          }
                        }}
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition ${
                          project.forecastMonth
                            ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-500 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                        }`}
                      >
                        {project.forecastMonth ? `预测 ${project.forecastMonth}` : '+ 纳入预测'}
                      </button>
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <label className="block text-[11px] text-slate-400">风险类型</label>
                      {project.riskType !== '无风险' && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-semibold ring-1 ring-inset ${riskClass.badgeClass}`}
                        >
                          {riskClass.category === 'high_risk' && <AlertTriangle className="h-2.5 w-2.5" />}
                          {riskClass.category === 'sprint' && <Zap className="h-2.5 w-2.5" />}
                          {riskClass.shortLabel}
                        </span>
                      )}
                    </div>
                    <Select
                      aria-label="风险类型"
                      size="small"
                      disabled={isClosed}
                      value={project.riskType}
                      onChange={(next) =>
                        void persistFields({ riskType: next as ProjectRecord['riskType'] })
                      }
                      popupMatchSelectWidth={false}
                      className={`oa-antd-select-xs mt-1 w-full ${
                        riskClass.category === 'high_risk'
                          ? 'oa-antd-select-rose'
                          : riskClass.category === 'sprint'
                          ? 'oa-antd-select-active'
                          : project.riskType !== '无风险'
                          ? 'oa-antd-select-amber'
                          : ''
                      }`}
                      styles={{ popup: { root: { minWidth: 210 } } }}
                      options={[
                        ...(otherRiskOpts.length > 0
                          ? [{ label: '常规与无风险', options: otherRiskOpts.map((r) => ({ value: r, label: r })) }]
                          : []),
                        ...(highRiskOpts.length > 0
                          ? [{ label: '高风险（资金 / 流程 / 技术）', options: highRiskOpts.map((r) => ({ value: r, label: r })) }]
                          : []),
                        ...(sprintRiskOpts.length > 0
                          ? [{ label: '冲刺关注（时间 / 竞争）', options: sprintRiskOpts.map((r) => ({ value: r, label: r })) }]
                          : []),
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400">项目驱动力</label>
                    <input
                      disabled={isClosed}
                      {...editText('driver')}

                      className="oa-input mt-0.5 h-7 py-0.5 text-xs"
                    />
                  </div>
                </div>

                {/* 责任人与状态行 */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <AvatarChip name={project.salesOwner} showName size="sm" />
                    <span className="text-slate-300">/</span>
                    <span className="text-[11px] text-slate-600">
                      售前 <strong className="text-slate-900">{project.preSalesOwner}</strong>
                    </span>
                    <span className="text-slate-300">/</span>
                    <span className="text-[11px] text-slate-600">
                      交付 <strong className="text-slate-900">{project.afterSalesOwner || '何志伟'}</strong>
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] text-slate-600">
                      {project.followMode} · {project.projectType}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="tabular-nums text-slate-400">未更新天数：{unupdatedDays} 天</span>
                    {isIronActive && (
                      <div className="flex items-center gap-2 border-l border-[#EDF2F7] pl-2.5">
                        <RingGauge value={evidencePct} size={38} strokeWidth={3.5} color="#2356D8" />
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-[#1D46B8]">
                          留证 {archivedEvidencesCount}/{allEvidences.length}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                </div>

                {/* 项目背景（单层分割线折叠区 + 平滑物理阻尼展开） */}
                <div className="border-t border-[#EDF2F7]">
                  <button
                    type="button"
                    aria-expanded={bgExpanded}
                    onClick={() => setBgExpanded((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 bg-[#F8FAFC] px-4 py-2 text-left transition hover:bg-[#F3F6FA]"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">项目背景</span>
                      <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                        提示
                      </span>
                      <span className="truncate text-[11px] text-slate-500">
                        {methodologyConfig.diagnosisPrompts.backgroundHint}
                      </span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#2356D8]">
                      {bgExpanded ? '收起' : '展开'}
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-200 ${bgExpanded ? 'rotate-180' : ''}`}
                      />
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {bgExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden border-t border-[#EDF2F7]"
                      >
                        <div className="bg-white px-4 py-3">
                          <textarea
                            rows={3}
                            disabled={isClosed}
                            {...editText('background')}
                            aria-label="项目背景"
                            placeholder="请输入项目背景"
                            className="oa-input border-[#E2E8F0] bg-[#FAFBFD] py-2 text-xs leading-relaxed focus:bg-white"
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* 2. 7 步阶段推进板（严格对齐图 4：1-1~3-3 线索/商机/项目 + 第 7 步合同签约不变，各阶段要点可自定义） */}
              <div
                className={`rounded-xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                  isClosed ? 'border-rose-200 bg-rose-50/35' : 'border-[#E2E8F0] bg-white'
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-3.5 w-1 rounded-full bg-[#2356D8]" />
                    <span className="text-[13px] font-bold text-slate-900">销售推进阶段</span>
                    <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                      {methodologyConfig.methodologyName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openMethodConfig('stages', { stageKey: activeStageKey })}
                    className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                  >
                    <Settings2 className="h-3 w-3 text-[#2356D8]" />
                    自定义阶段与要点
                  </button>
                </div>

                {isClosed && (
                  <div className="mb-3 flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[#BE123C]">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Lock className="h-3.5 w-3.5" />
                      {project.stage === '丢单/取消' ? project.lossReason || '已丢单' : '项目已暂停'}
                    </span>
                    <button
                      type="button"
                      disabled={switching || (API_MODE === 'remote' && project.stage === '丢单/取消')}
                      onClick={() => void handleToggleStageSwitch(true)}
                      className="rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-[#DC2626] ring-1 ring-rose-200 hover:bg-rose-100"
                    >
                      重新开启跟进
                    </button>
                  </div>
                )}

                {/* 手机端七步横滑一键切换胶囊轨道 */}
                <div ref={mobileStageRail} role="group" aria-label="项目阶段" onKeyDown={moveTabFocus} className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1 md:hidden">
                  {methodologyConfig.stages.map((st, idx) => {
                    const isPassed = !isClosed && idx < currentStageIdx;
                    const isCurrent = !isClosed && idx === currentStageIdx;
                    const isViewing = activeStageKey === st.stageKey;
                    const railTitle = st.title === '引导采购方式及标准' ? '引导采购标准' : st.title;
                    return (
                      <button
                        key={st.stageKey}
                        type="button"
                        aria-pressed={isViewing} data-active-stage={isViewing ? 'true' : undefined}
                        onClick={() => setInspectStage(st.stageKey)}
                        className={`flex min-w-[116px] shrink-0 flex-col gap-1 rounded-xl border px-2.5 py-2 text-left transition ${
                          isViewing
                            ? 'border-[#2356D8] bg-[#EEF3FF] ring-1 ring-[#C7D8FE]'
                            : isCurrent
                            ? 'border-[#93B4FD] bg-white'
                            : 'border-[#E2E8F0] bg-[#FAFBFD]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`inline-flex h-5 items-center rounded-full px-1.5 text-[10px] font-bold ${
                              isCurrent
                                ? 'bg-[#2356D8] text-white'
                                : isPassed
                                ? 'bg-[#0F8A5F] text-white'
                                : 'bg-slate-200/80 text-slate-600'
                            }`}
                          >
                            {isPassed ? <Check className="inline h-3 w-3" /> : idx + 1} · {st.groupLabel}
                          </span>
                          <span className="font-mono text-[10px] font-semibold tabular-nums text-slate-400">
                            {st.winRate}%
                          </span>
                        </div>
                        <div
                          className={`truncate text-[11.5px] font-bold ${
                            isViewing || isCurrent ? 'text-[#1D46B8]' : 'text-slate-800'
                          }`}
                        >
                          {st.locked ? railTitle : `${st.code} ${railTitle}`}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* 平板与桌面端：贯通式 7 步横向阶梯进度轨（自动定位当前阶段 + 按需渐隐提示） */}
                <div className="relative hidden md:block">
                  <div
                    ref={stageRailRef}
                    role="group" aria-label="项目阶段" onKeyDown={moveTabFocus}
                    onScroll={(e) => {
                      const el = e.currentTarget;
                      setRailCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
                    }}
                    className="no-scrollbar overflow-x-auto pb-1"
                  >
                    <div className="grid min-w-[860px] grid-cols-[minmax(116px,1fr)_minmax(116px,1fr)_minmax(116px,1fr)_minmax(136px,1.16fr)_minmax(124px,1.06fr)_minmax(116px,1fr)_minmax(108px,0.92fr)] divide-x divide-[#F1F5F9] lg:min-w-[920px]">
                      {methodologyConfig.stages.map((st, idx) => {
                        const isPassed = !isClosed && idx < currentStageIdx;
                        const isCurrent = !isClosed && idx === currentStageIdx;
                        const isViewing = activeStageKey === st.stageKey;
                        const stageDays = isCurrent ? stageStay : isPassed ? Math.max(2, (idx + 1) * 3) : 0;
                        const railTitle =
                          st.title === '引导采购方式及标准' ? '引导采购标准' : st.title;
                        const fullStageLabel = st.locked ? st.title : `${st.code} ${st.title}`;
                        const compactStageLabel = st.locked ? railTitle : `${st.code} ${railTitle}`;

                        return (
                          <button
                            key={st.stageKey}
                            type="button"
                            data-active-stage={isViewing ? 'true' : undefined}
                            aria-pressed={isViewing}
                            onClick={() => setInspectStage(st.stageKey)}
                          className={`group relative flex flex-col px-2 py-2.5 text-left transition-colors ${
                            isViewing
                              ? 'bg-[#EEF3FF]/65'
                              : 'bg-white hover:bg-[#FAFBFD]'
                          }`}
                        >
                          {isViewing && (
                            <motion.span
                              layoutId="prj-7step-active-underline"
                              transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                              className="absolute inset-x-0 bottom-0 h-[2.5px] bg-[#2356D8]"
                            />
                          )}

                          {/* 顶部贯通节点：大类圆标 + 连接线 + 停留天数 */}
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition ${
                                isCurrent
                                  ? 'bg-[#2356D8] text-white shadow-[0_2px_8px_rgba(35,86,216,0.32)] ring-2 ring-[#C7D8FE]'
                                  : isPassed
                                  ? 'bg-[#0F8A5F] text-white'
                                  : 'bg-[#F1F5F9] text-slate-500 ring-1 ring-[#DCE3EE]'
                              }`}
                            >
                              {st.groupLabel}
                            </span>

                            <div className="relative flex flex-1 items-center">
                              <span
                                className={`h-[2px] w-full rounded-full ${
                                  idx === methodologyConfig.stages.length - 1
                                    ? 'bg-transparent'
                                    : isPassed
                                    ? 'bg-[#0F8A5F]/60'
                                    : isCurrent
                                    ? 'bg-[#2356D8]/40'
                                    : 'bg-[#E2E8F0]'
                                }`}
                              />
                              <span
                                className={`absolute -top-2.5 right-0 rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums leading-tight ${
                                  isCurrent && stageStay >= methodologyConfig.stageWarnDays
                                    ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200/80'
                                    : isCurrent
                                    ? 'bg-[#EEF3FF] text-[#2356D8]'
                                    : isPassed
                                    ? isViewing
                                      ? 'bg-[#EEF3FF] text-[#0F8A5F]'
                                      : 'bg-white text-[#0F8A5F]'
                                    : isViewing
                                    ? 'bg-[#EEF3FF] text-slate-400'
                                    : 'bg-white text-slate-400'
                                }`}
                              >
                                {stageDays}天
                              </span>
                            </div>
                          </div>

                          {/* 阶段标题与赢率（严格单行基线对齐，完整悬停提示） */}
                          <div className="mt-2 flex items-baseline justify-between gap-1">
                            <span
                              title={fullStageLabel}
                              className={`truncate whitespace-nowrap text-[11px] font-bold leading-snug tracking-[-0.01em] ${
                                isViewing || isCurrent ? 'text-[#1D46B8]' : 'text-slate-800'
                              }`}
                            >
                              {compactStageLabel}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-400">
                              {st.winRate}%
                            </span>
                          </div>

                          {/* 阶段核心推进要点（可自定义，默认直出 3 条） */}
                          <div className="mt-2 space-y-1">
                            {st.checkpoints.slice(0, 3).map((cp) => {
                              const done = project.stageChecks?.[cp.id]?.passed ?? isPassed;
                              return (
                                <div
                                  key={cp.id}
                                  className={`flex items-start gap-1.5 text-[10.5px] leading-snug ${
                                    done ? 'font-medium text-[#0F8A5F]' : 'text-slate-500'
                                  }`}
                                >
                                  <span
                                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                                      done ? 'bg-[#0F8A5F]' : 'bg-slate-300'
                                    }`}
                                  />
                                  <span className="line-clamp-1" title={cp.title}>
                                    {cp.title}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </button>
                      );
                    })}
                    </div>
                  </div>
                  {railCanScrollRight && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white via-white/80 to-transparent xl:hidden"
                    />
                  )}
                </div>

                {/* 选中阶段操作区 */}
                <div className="mt-4 border-t border-[#EDF2F7] pt-3.5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-slate-900">
                        <span>
                          {customStageCfg.locked
                            ? `${customStageCfg.title}（${customStageCfg.winRate}%）`
                            : `${customStageCfg.code} ${customStageCfg.title}（${customStageCfg.winRate}%）`}
                        </span>
                        {customStageCfg.locked && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                            <Lock className="h-2.5 w-2.5" />
                            签约终点
                          </span>
                        )}
                      </span>
                      {isIronActive && (
                        <span className="rounded-full bg-[#2356D8] px-2 py-0.5 text-[10.5px] font-bold text-white">
                          主责：{ironStageCfg.leadRole}
                        </span>
                      )}
                      <span className="hidden text-[11px] text-slate-500 sm:inline">
                        {customStageCfg.shortDesc}
                      </span>
                    </div>

                    {isIronActive && (
                      <SegmentedTabs
                        layoutId="project-stage-work-tab"
                        value={stageWorkTab}
                        onChange={(v) => setStageWorkTab(v as 'checklist' | 'iron')}
                        options={[
                          { value: 'checklist', label: '阶段要点检查', count: stageCheckPassedCount },
                          { value: 'iron', label: '铁三角协同', count: stageEvDoneCount },
                        ]}
                      />
                    )}
                  </div>

                  {/* 签约成功里程碑确认条 */}
                  <AnimatePresence>
                    {(justSignedBanner || project.stage === '合同签约') && !isClosed && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.98, y: -4 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        className="mb-3 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F8A5F] text-white">
                          <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                        </span>
                        <span className="font-bold text-[#0F8A5F]">
                          已进入{formatStageLabel(methodologyConfig, '合同签约')} · ¥
                          {(project.expectedAmount / 10000).toFixed(2)} 万
                        </span>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {gateAlert && (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-[#92400E]">
                      <span className="flex items-center gap-1.5 font-medium">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />
                        {gateAlert}
                      </span>
                      {gateReason === 'NEED_PRICE_APPROVAL' && priceGateEnabled && !priceApproved && (
                        <button
                          type="button"
                          onClick={launchPriceApproval}
                          className="rounded-lg bg-[#2356D8] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1B44B0]"
                        >
                          发起价格审批
                        </button>
                      )}
                      {gateReason === 'NEED_POC_REPORT' && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectStage('方案评估');
                            setStageWorkTab('iron');
                          }}
                          className="rounded-lg bg-[#0F8A5F] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          前往 POC 签字确认
                        </button>
                      )}
                      {gateReason === 'NEED_HANDOVER' && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectStage('项目中标');
                            setStageWorkTab('iron');
                          }}
                          className="rounded-lg bg-[#4338CA] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          前往三方交接签认
                        </button>
                      )}
                    </div>
                  )}

                  {effectiveStageTab === 'checklist' && (
                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                      {customStageCfg.checkpoints.map((cp, idx) => {
                        const stateRec = project.stageChecks?.[cp.id] || {
                          passed: currentStageIdx > ACTIVE_PROJECT_STAGES.indexOf(customStageCfg.stageKey),
                          note: '',
                          selectedTags: [],
                        };

                        return (
                          <div
                            key={cp.id}
                            className={`rounded-xl border p-3.5 transition ${
                              stateRec.passed
                                ? 'border-emerald-200 bg-emerald-50/20'
                                : 'border-[#E2E8F0] bg-[#FAFBFD]'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 basis-44 items-start gap-2">
                                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EEF3FF] text-[10.5px] font-bold text-[#1D46B8]">
                                  {idx + 1}
                                </span>
                                <div>
                                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                                    <span>{cp.title}</span>
                                    {cp.required && <span className="text-[#DC2626]">*</span>}
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-600">{cp.question}</div>
                                </div>
                              </div>

                              <div role="group" aria-label={cp.title} aria-busy={savingCheckpointKey === cp.id} className="ml-auto flex shrink-0 items-center gap-1 rounded-lg bg-white p-0.5 ring-1 ring-[#DCE3EE]">
                                <button
                                  type="button"
                                  disabled={isClosed || savingCheckpointKey === cp.id}
                                  aria-pressed={stateRec.passed}
                                  onClick={() => void handleToggleCheckpoint(cp.id, true)}
                                  className={`rounded-md min-h-8 px-3 text-xs md:min-h-6 font-semibold transition disabled:opacity-50 ${
                                    stateRec.passed ? 'bg-[#0F8A5F] text-white' : 'text-slate-500 hover:text-slate-800'
                                  }`}
                                >
                                  是
                                </button>
                                <button
                                  type="button"
                                  disabled={isClosed || savingCheckpointKey === cp.id}
                                  aria-pressed={!stateRec.passed}
                                  onClick={() => void handleToggleCheckpoint(cp.id, false)}
                                  className={`rounded-md min-h-8 px-3 text-xs md:min-h-6 font-semibold transition disabled:opacity-50 ${
                                    !stateRec.passed ? 'bg-slate-700 text-white' : 'text-slate-500 hover:text-slate-800'
                                  }`}
                                >
                                  否
                                </button>
                              </div>
                            </div>

                            {cp.guideBullets.length > 0 && (
                              <div className="mt-2.5 border-l-2 border-[#C7D8FE] bg-[#EEF3FF]/35 py-1.5 pl-2.5 pr-2">
                                <div className="text-[10.5px] font-bold text-[#1D46B8]">{cp.guideTitle}</div>
                                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] leading-relaxed text-slate-600">
                                  {cp.guideBullets.map((b, bIdx) => (
                                    <li key={bIdx}>{b}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {/* 保留教练 5 条实战核查与决策链 6×4 交互 */}
                            {cp.id === 's4-coach' && (
                              <div className="mt-2.5 border-t border-[#EDF2F7] pt-2.5">
                                <div className="mb-1.5 flex items-center justify-between text-[11px]">
                                  <span className="font-semibold text-slate-800">教练真实度 5 条验证</span>
                                  <span
                                    className={`font-bold tabular-nums ${
                                      coachHitCount >= 3 ? 'text-[#0F8A5F]' : 'text-[#D97706]'
                                    }`}
                                  >
                                    {coachHitCount} / 5 条
                                  </span>
                                </div>
                                <div className="space-y-1">
                                  {COACH_CRITERIA_ITEMS.map((item, cIdx) => (
                                    <label
                                      key={item}
                                      className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-700"
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={isClosed}
                                        checked={Boolean(coachChecks[cIdx])}
                                        onChange={() => {
                                          const nextArr = [...coachChecks];
                                          nextArr[cIdx] = !nextArr[cIdx];
                                          void persistFields({ coachCriteriaChecks: nextArr });
                                          if (isStoreProject) toggleProjectCoachCriteria(project.id, cIdx);
                                        }}
                                        className="rounded border-[#CBD5E1] text-[#0F8A5F]"
                                      />
                                      <span>{item}</span>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            )}

                            {cp.id === 's4-chain' && (() => {
                              const sel = project.decisionChainSelection || [];
                              return (
                                <div className="mt-2.5 space-y-1.5 border-t border-[#EDF2F7] pt-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                                    <span className="font-semibold text-slate-800">
                                      决策链角色立场（已标 {sel.length} 席）
                                    </span>
                                    {isStoreProject && <button
                                      type="button"
                                      disabled={isClosed || sel.length === 0}
                                      onClick={() => syncDecisionChainToCustomer(project.id, sel)}
                                      className="rounded bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#2356D8] hover:text-white disabled:opacity-40"
                                    >
                                      同步至客户决策树
                                    </button>}
                                  </div>
                                  <div className="space-y-1">
                                    {DECISION_CHAIN_ROLES.map((role) => {
                                      const current = sel.find((x) => x.role === role);
                                      return (
                                        <div
                                          key={role}
                                          className="flex flex-wrap items-center justify-between gap-1 rounded bg-[#FAFBFD] px-2 py-1"
                                        >
                                          <span className="text-[11px] font-medium text-slate-700">{role}</span>
                                          <div className="flex items-center gap-1">
                                            {DECISION_CHAIN_STANCES.map((st) => {
                                              const active = current?.stance === st;
                                              return (
                                                <button
                                                  key={st}
                                                  type="button"
                                                  disabled={isClosed}
                                                  onClick={() => {
                                                      const next = active
                                                        ? sel.filter((x) => x.role !== role)
                                                        : [...sel.filter((x) => x.role !== role), { role, stance: st }];
                                                      void persistFields({ decisionChainSelection: next });
                                                      handleToggleCheckpoint(cp.id, next.length >= 2);
                                                  }}
                                                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                                    active
                                                      ? st === '反对者'
                                                        ? 'bg-[#DC2626] text-white'
                                                        : st === '中立者'
                                                        ? 'bg-[#D97706] text-white'
                                                        : 'bg-[#0F8A5F] text-white'
                                                      : 'bg-white text-slate-500 ring-1 ring-[#E2E8F0] hover:text-[#2356D8]'
                                                  }`}
                                                >
                                                  {st}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })()}

                            {cp.quickTags.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {cp.quickTags.map((tag) => {
                                  const active = (stateRec.selectedTags || []).includes(tag);
                                  return (
                                    <button
                                      key={tag}
                                      type="button"
                                      disabled={isClosed}
                                      onClick={() => {
                                        const prev = stateRec.selectedTags || [];
                                        const next = active ? prev.filter((x) => x !== tag) : [...prev, tag];
                                        handleToggleCheckpoint(cp.id, true, stateRec.note || tag, next);
                                      }}
                                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium transition ${
                                        active
                                          ? 'bg-[#2356D8] text-white'
                                          : 'bg-white text-slate-600 ring-1 ring-[#DCE3EE] hover:border-[#2356D8]'
                                      }`}
                                    >
                                      {active ? (
                                        <Check className="h-3 w-3" />
                                      ) : (
                                        <Plus className="h-3 w-3" />
                                      )}
                                      <span>{tag}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            <input
                              disabled={isClosed || (API_MODE === 'remote' && activeStageKey !== currentStageName)}
                              value={stateRec.note}
                              onChange={(e) => {
                                const prevChecks = project.stageChecks || {};
                                const nextChecks = {
                                  ...prevChecks,
                                  [cp.id]: { ...stateRec, note: e.target.value },
                                };
                                setLocalOverrides((prev) => ({
                                  ...prev,
                                  [project.id]: { ...(prev[project.id] || {}), stageChecks: nextChecks },
                                }));
                                if (isStoreProject) {
                                  updateProjectCheckpoint(
                                    project.id,
                                    cp.id,
                                    stateRec.passed,
                                    e.target.value,
                                    stateRec.selectedTags
                                  );
                                }
                              }}
                              onBlur={(e) => {
                                if (activeStageKey === currentStageName && API_MODE === 'remote') {
                                  void toggleCheckpoint(project.id, {
                                    checkpointId: cp.id,
                                    passed: stateRec.passed,
                                    note: e.target.value,
                                    selectedTags: stateRec.selectedTags,
                                  }).then((res) => {
                                    if (res.source !== 'remote') {
                                      pushToast(formatCheckpointError(res.fallbackReason, false), 'warning');
                                    } else {
                                      onProjectPatched?.(project.id, { stageChecks: project.stageChecks });
                                    }
                                  });
                                }
                              }}
                              aria-label="判断依据"
                              placeholder="填写判断依据或关键客户原话..."
                              className="oa-input mt-2 h-8 py-1 text-[11.5px]"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 铁三角三方协同视图 */}
                  {isIronActive && effectiveStageTab === 'iron' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] overflow-hidden rounded-lg border border-[#E2E8F0] md:grid-cols-3 md:divide-x md:divide-y-0">
                        {(
                          [
                            { key: 'sales', role: '销售', owner: project.salesOwner, duty: ironStageCfg.roleMatrix.sales, bar: 'bg-[#2356D8]' },
                            { key: 'presales', role: '售前', owner: project.preSalesOwner, duty: ironStageCfg.roleMatrix.presales, bar: 'bg-[#0F8A5F]' },
                            { key: 'delivery', role: '交付', owner: project.afterSalesOwner || '何志伟', duty: ironStageCfg.roleMatrix.delivery, bar: 'bg-[#D97706]' },
                          ] as const
                        ).map((r) => (
                          <div key={r.key} className={`relative p-3 ${r.duty.isLead ? 'bg-white' : 'bg-[#FAFBFD]'}`}>
                            {r.duty.isLead && <span className={`absolute inset-x-0 top-0 h-[2.5px] ${r.bar}`} />}
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {r.role} · {r.owner}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  r.duty.isLead ? 'bg-[#2356D8] text-white' : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {r.duty.isLead ? '主责' : '协同'}
                              </span>
                            </div>
                            <ul className="mt-2 space-y-1 text-[11px] text-slate-600">
                              {r.duty.tasks.map((t) => (
                                <li key={t} className="flex items-start gap-1.5">
                                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-300" />
                                  <span>{t}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>

                      {/* KA 铁三角专属 ATI / ATB 可选评审门禁卡（仅当 sales.ironTriangle 开启时可见） */}
                      {ironStageCfg.optionalGate &&
                        (ironStageCfg.optionalGate.code === 'ATI' ||
                          ironStageCfg.optionalGate.code === 'ATB') && (() => {
                          const gateCode: 'ATI' | 'ATB' = ironStageCfg.optionalGate.code;
                          const gateKey = gateCode === 'ATI' ? 'ati' : 'atb';
                          const currentStatus =
                            project.reviewGates?.[gateKey] ||
                            (project.stageChecks?.[gateCode]?.passed ? '已通过' : '未触发');
                          return (
                            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-indigo-200 bg-indigo-50/40 px-3.5 py-2.5">
                              <div className="flex items-center gap-2">
                                <ShieldCheck className="h-4 w-4 shrink-0 text-[#4338CA]" />
                                <div>
                                  <div className="font-semibold text-slate-900">
                                    {ironStageCfg.optionalGate.label}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {ironStageCfg.optionalGate.hint}
                                  </div>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {(['未触发', '待评审', '已通过'] as const).map((st) => {
                                  const active = currentStatus === st;
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      disabled={isClosed || savingCheckpointKey === gateCode}
                                      onClick={() => void handleToggleIronReviewGate(gateCode, st)}
                                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                                        active
                                          ? st === '已通过'
                                            ? 'bg-[#0F8A5F] text-white'
                                            : st === '待评审'
                                            ? 'bg-[#D97706] text-white'
                                            : 'bg-slate-700 text-white'
                                          : 'bg-white text-slate-600 ring-1 ring-[#DCE3EE] hover:border-[#4338CA]'
                                      }`}
                                    >
                                      {st}
                                    </button>
                                  );
                                })}
                                {gateKey === 'atb' && priceGateEnabled && !priceApproved && (
                                  <button
                                    type="button"
                                    disabled={isClosed}
                                    onClick={launchPriceApproval}
                                    className="oa-btn-brand h-7 px-2.5 text-[11px]"
                                  >
                                    发起价格审批
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                      {/* 交付前置核查（现网勘查 / 预算覆盖 / SLA 预审） */}
                      {(ironStageCfg.stage === '需求挖掘' ||
                        ironStageCfg.stage === '项目立项' ||
                        ironStageCfg.stage === '采购准备') && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {(
                            [
                              ['siteSurvey', '交付现网勘查'],
                              ['costCoverage', '交付成本覆盖评估'],
                              ['slaPreAudit', '服务 SLA 前置审核'],
                            ] as const
                          ).map(([k, label]) => {
                            const checked = Boolean(project.deliveryPreReviews?.[k]);
                            return (
                              <button
                                key={k}
                                type="button"
                                disabled={isClosed}
                                onClick={() => {
                                  const nextPre = {
                                    siteSurvey: Boolean(project.deliveryPreReviews?.siteSurvey),
                                    costCoverage: Boolean(project.deliveryPreReviews?.costCoverage),
                                    slaPreAudit: Boolean(project.deliveryPreReviews?.slaPreAudit),
                                    [k]: !checked,
                                  };
                                  void persistFields({ deliveryPreReviews: nextPre });
                                  if (isStoreProject) updateProjectDeliveryPreReview(project.id, { [k]: !checked });
                                }}
                                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                                  checked
                                    ? 'border-emerald-200 bg-emerald-50/40 font-semibold text-[#0F8A5F]'
                                    : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#2356D8]'
                                }`}
                              >
                                <span>{label}</span>
                                {checked ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : (
                                  <Circle className="h-3.5 w-3.5 text-slate-300" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {ironStageCfg.stage === '方案评估' && (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {(
                            [
                              ['kickoff', 'POC 启动会'],
                              ['midterm', 'POC 中期评审'],
                              ['report', 'POC 价值汇报'],
                              ['signedReportUploaded', '客户签字报告*'],
                            ] as const
                          ).map(([k, title]) => {
                            const checked = Boolean(project.pocMeetings?.[k]);
                            return (
                              <button
                                key={k}
                                type="button"
                                disabled={isClosed}
                                onClick={() => {
                                  const nextPoc = {
                                    kickoff: Boolean(project.pocMeetings?.kickoff),
                                    midterm: Boolean(project.pocMeetings?.midterm),
                                    report: Boolean(project.pocMeetings?.report),
                                    signedReportUploaded: Boolean(project.pocMeetings?.signedReportUploaded),
                                    [k]: !checked,
                                  };
                                  void persistFields({ pocMeetings: nextPoc });
                                  if (isStoreProject) updateProjectPocMeetings(project.id, { [k]: !checked });
                                }}
                                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                                  checked
                                    ? 'border-emerald-200 bg-emerald-50/40 font-semibold text-[#0F8A5F]'
                                    : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#2356D8]'
                                }`}
                              >
                                <span>{title}</span>
                                {checked ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5 text-slate-300" />}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {(ironStageCfg.stage === '项目中标' || ironStageCfg.stage === '合同签约') && (
                        <div className="rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] p-3">
                          <div className="mb-2 flex items-center justify-between">
                            <span className="font-semibold text-slate-900">三方交接确认</span>
                            <button
                              type="button"
                              disabled={isClosed}
                              onClick={() => {
                                const nextSigned = !project.reviewGates?.handoverSigned;
                                void persistFields({
                                  reviewGates: {
                                    ati: project.reviewGates?.ati || '未触发',
                                    atb: project.reviewGates?.atb || '未触发',
                                    ...project.reviewGates,
                                    handoverSigned: nextSigned,
                                  },
                                });
                                if (isStoreProject) {
                                  updateProjectReviewGate(project.id, { handoverSigned: nextSigned });
                                }
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                project.reviewGates?.handoverSigned
                                  ? 'bg-[#0F8A5F] text-white'
                                  : 'bg-[#2356D8] text-white'
                              }`}
                            >
                              {project.reviewGates?.handoverSigned && <Check className="h-3 w-3" />}
                              <span>
                                {project.reviewGates?.handoverSigned ? '三方已签认' : '确认交接清单'}
                              </span>
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <input
                              disabled={isClosed}
                              value={project.reviewGates?.handoverClientGoal || ''}
                              onBlur={() => { if (API_MODE === 'remote' && project.reviewGates) void persistFields({ reviewGates: project.reviewGates }); }}
                              onChange={(e) => {
                                setDraft({
                                  reviewGates: {
                                    ati: project.reviewGates?.ati || '未触发',
                                    atb: project.reviewGates?.atb || '未触发',
                                    handoverSigned: Boolean(project.reviewGates?.handoverSigned),
                                    ...project.reviewGates,
                                    handoverClientGoal: e.target.value,
                                  },
                                });
                                if (isStoreProject) updateProjectReviewGate(project.id, { handoverClientGoal: e.target.value });
                              }}
                              aria-label="客户核心目标"
                              placeholder="客户核心目标"
                              className="oa-input h-8 bg-white text-[11px]"
                            />
                            <input
                              disabled={isClosed}
                              value={project.reviewGates?.handoverSolutionBoundary || ''}
                              onBlur={() => { if (API_MODE === 'remote' && project.reviewGates) void persistFields({ reviewGates: project.reviewGates }); }}
                              onChange={(e) => {
                                setDraft({
                                  reviewGates: {
                                    ati: project.reviewGates?.ati || '未触发',
                                    atb: project.reviewGates?.atb || '未触发',
                                    handoverSigned: Boolean(project.reviewGates?.handoverSigned),
                                    ...project.reviewGates,
                                    handoverSolutionBoundary: e.target.value,
                                  },
                                });
                                if (isStoreProject) updateProjectReviewGate(project.id, { handoverSolutionBoundary: e.target.value });
                              }}
                              aria-label="方案与实施边界"
                              placeholder="方案与实施边界"
                              className="oa-input h-8 bg-white text-[11px]"
                            />
                            <input
                              disabled={isClosed}
                              value={project.reviewGates?.handoverPocConclusion || ''}
                              onBlur={() => { if (API_MODE === 'remote' && project.reviewGates) void persistFields({ reviewGates: project.reviewGates }); }}
                              onChange={(e) => {
                                setDraft({
                                  reviewGates: {
                                    ati: project.reviewGates?.ati || '未触发',
                                    atb: project.reviewGates?.atb || '未触发',
                                    handoverSigned: Boolean(project.reviewGates?.handoverSigned),
                                    ...project.reviewGates,
                                    handoverPocConclusion: e.target.value,
                                  },
                                });
                                if (isStoreProject) updateProjectReviewGate(project.id, { handoverPocConclusion: e.target.value });
                              }}
                              aria-label="POC 结论要点"
                              placeholder="POC 结论要点"
                              className="oa-input h-8 bg-white text-[11px]"
                            />
                          </div>
                        </div>
                      )}

                      {ironStageCfg.evidences.length > 0 && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {ironStageCfg.evidences.map((ev) => {
                            const done = Boolean(project.evidenceFiles?.[ev.key]);
                            return (
                              <button
                                key={ev.key}
                                type="button"
                                disabled={isClosed}
                                onClick={() => {
                                  void persistFields({
                                    evidenceFiles: {
                                      ...(project.evidenceFiles || {}),
                                      [ev.key]: !done,
                                    },
                                  });
                                  if (isStoreProject) toggleProjectEvidence(project.id, ev.key);
                                }}
                                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-[11px] font-medium ${
                                  done
                                    ? 'border-emerald-200 bg-emerald-50/30 text-slate-800'
                                    : 'border-dashed border-[#CBD5E1] bg-white text-slate-600'
                                }`}
                              >
                                <span className="flex items-center gap-1.5">
                                  <FileCheck2 className={`h-3.5 w-3.5 ${done ? 'text-[#0F8A5F]' : 'text-slate-400'}`} />
                                  {ev.label}
                                </span>
                                <span className={done ? 'font-semibold text-[#0F8A5F]' : 'text-slate-400'}>
                                  {done ? '已归档' : '归档'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 3. 项目诊断单层卡（去嵌套盒子，平滑手风琴展开） */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-3.5 w-1 rounded-full bg-[#2356D8]" />
                    <span className="text-[13px] font-bold text-slate-900">项目诊断</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openMethodConfig('options')}
                      className="oa-btn-ghost h-7 px-2 text-[11px] active:scale-[0.98]"
                    >
                      <Settings2 className="h-3 w-3 text-slate-500" />
                      自定义提示语
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiagAssistantOpen(true)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#2356D8] to-[#4338CA] px-3 text-[11px] font-semibold text-white shadow-sm transition hover:opacity-95 active:scale-[0.98]"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>项目诊断助手</span>
                    </button>
                  </div>
                </div>

                {/* 单层扁平细线分区 */}
                <div className="divide-y divide-[#EDF2F7]">
                  {/* 项目风险 */}
                  <div>
                    <button
                      type="button"
                      aria-expanded={riskExpanded}
                      onClick={() => setRiskExpanded((v) => !v)}
                      className="flex w-full items-center justify-between gap-2 bg-[#F8FAFC] px-4 py-2.5 text-left transition hover:bg-[#F3F6FA]"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">项目风险</span>
                        <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                          提示
                        </span>
                        <span className="truncate text-[11px] text-slate-500">
                          {methodologyConfig.diagnosisPrompts.riskHint}
                        </span>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#2356D8]">
                        {riskExpanded ? '收起' : '展开'}
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${riskExpanded ? 'rotate-180' : ''}`} />
                      </span>
                    </button>
                    <AnimatePresence initial={false}>
                      {riskExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden border-t border-[#EDF2F7]"
                        >
                          <div className="bg-white px-4 py-3">
                            <textarea
                              rows={2}
                              disabled={isClosed}
                              {...editText('riskDetail')}
                              aria-label="项目风险"
                              placeholder="请输入项目风险"
                              className="oa-input border-[#E2E8F0] bg-[#FAFBFD] py-2 text-xs focus:bg-white"
                            />
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* 策略 */}
                  <div>
                    <button
                      type="button"
                      aria-expanded={strategyExpanded}
                      onClick={() => setStrategyExpanded((v) => !v)}
                      className="flex w-full items-center justify-between gap-2 bg-[#F8FAFC] px-4 py-2.5 text-left transition hover:bg-[#F3F6FA]"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">策略</span>
                        <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                          提示
                        </span>
                        <span className="truncate text-[11px] text-slate-500">
                          {methodologyConfig.diagnosisPrompts.strategyHint}
                        </span>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#2356D8]">
                        {strategyExpanded ? '收起' : '展开'}
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${strategyExpanded ? 'rotate-180' : ''}`} />
                      </span>
                    </button>
                    <AnimatePresence initial={false}>
                      {strategyExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden border-t border-[#EDF2F7]"
                        >
                          <div className="bg-white px-4 py-3">
                            <textarea
                              rows={2}
                              disabled={isClosed}
                              {...editText('strategyPlan')}
                              aria-label="打单策略"
                              placeholder="请输入策略"
                              className="oa-input border-[#E2E8F0] bg-[#FAFBFD] py-2 text-xs focus:bg-white"
                            />
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* 下一步计划（带右上角「同步至日报」一键操作） */}
                  <div>
                    <div className="flex w-full flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] px-4 py-2.5">
                      <button
                        type="button"
                        aria-expanded={planExpanded}
                        onClick={() => setPlanExpanded((v) => !v)}
                        className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                      >
                        <span className="font-bold text-slate-900">下一步计划</span>
                        <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                          提示
                        </span>
                        <span className="truncate text-[11px] text-slate-500">
                          {methodologyConfig.diagnosisPrompts.nextPlanHint}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-2.5">
                        {dailyEnabled && (
                          <button
                            type="button"
                            disabled={isClosed || !project.nextPlan?.trim()}
                            onClick={() => void handleSyncPlanToDaily(project.nextPlan || '')}
                            className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] transition hover:bg-[#2356D8] hover:text-white active:scale-[0.98] disabled:opacity-40"
                          >
                            {planSyncedFlash ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <CalendarCheck2 className="h-3 w-3" />
                            )}
                            {planSyncedFlash ? '已同步日报' : '同步至日报'}
                          </button>
                        )}
                        <button
                          type="button"
                          aria-expanded={planExpanded}
                          onClick={() => setPlanExpanded((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#2356D8]"
                        >
                          {planExpanded ? '收起' : '展开'}
                          <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${planExpanded ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </div>
                    <AnimatePresence initial={false}>
                      {planExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden border-t border-[#EDF2F7]"
                        >
                          <div className="bg-white px-4 py-3">
                            <textarea
                              rows={2}
                              disabled={isClosed}
                              {...editText('nextPlan')}
                              aria-label="下一步计划"
                              placeholder="请输入下一步计划"
                              className="oa-input border-[#E2E8F0] bg-[#FAFBFD] py-2 text-xs focus:bg-white"
                            />
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>

              <ProjectProductsSection
                project={project}
                methodologyConfig={methodologyConfig}
                isClosed={isClosed}
                priceGateEnabled={priceGateEnabled}
                syncingQuote={syncingQuote}
                savingLines={savingLines}
                productLines={productLines}
                productLinesTotalWan={productLinesTotalWan}
                addingProductLine={addingProductLine}
                lineDraft={lineDraft}
                onChangeLineDraft={setLineDraft}
                onSyncFromQuoteSystem={() => void syncFromQuoteSystem()}
                onStartAddLine={() => {
                  setEditingLineId(null);
                  setLineDraft({
                    ownerGroup: methodologyConfig.options.productLineGroups[0] || '网络安全',
                    productLine: '',
                    brand: project.brand,
                    amountWan: 0,
                    salesScene: methodologyConfig.options.salesScenes[0] || '等保合规建设',
                  });
                  setAddingProductLine(true);
                }}
                onStartEditLine={(line) => {
                  setEditingLineId(line.id);
                  setLineDraft({
                    ownerGroup: line.ownerGroup,
                    productLine: line.productLine,
                    brand: line.brand,
                    amountWan: line.amountWan,
                    salesScene: line.salesScene,
                  });
                  setAddingProductLine(true);
                }}
                onSaveProductLine={() => void saveProductLine()}
                onCancelProductLine={() => {
                  setAddingProductLine(false);
                  setEditingLineId(null);
                }}
                onDeleteProductLine={deleteProductLine}
              />

              <ProjectTrackingSection
                methodologyConfig={methodologyConfig}
                isClosed={isClosed}
                unupdatedDays={unupdatedDays}
                trackerFilter={trackerFilter}
                trackers={trackers}
                visibleFollowLogs={visibleFollowLogs}
                onChangeTrackerFilter={setTrackerFilter}
                onOpenNewFollow={() => {
                  setFollowStrategy(project.strategyPlan || '');
                  setFollowPlan(project.nextPlan || '');
                  setFollowText('');
                  openFollow();
                }}
              />

              <ProjectQuotesAndClosingSection
                project={project}
                methodologyConfig={methodologyConfig}
                isClosed={isClosed}
                priceGateEnabled={priceGateEnabled}
                quoteSearch={quoteSearch}
                onChangeQuoteSearch={setQuoteSearch}
                showQuoteItems={showQuoteItems}
                onToggleQuoteItems={() => setShowQuoteItems((v) => !v)}
                onLaunchPriceApproval={launchPriceApproval}
                expenseMarginSummary={expenseMarginSummary}
                filteredQuotes={filteredQuotes}
                allProjects={remoteProjects || projects}
                currentUserName={user?.name}
                matchedIndustry={matchedCustomer?.industry1}
                onApplyBomItems={handleApplyBomItems}
                onNotify={(msg, tone) => pushToast(msg, tone || 'info')}
                closingDraft={closingDraft}
                onChangeClosingDraft={setClosingDraft}
                savingClosing={savingClosing}
                ingestWinToKb={ingestWinToKb}
                onChangeIngestWinToKb={setIngestWinToKb}
                onSubmitClosing={() => void handleSubmitClosing()}
                isIronActive={isIronActive}
                liveCoachCount={liveCoachCount}
                liveBrandLines={liveBrandLines}
                archivedEvidencesCount={archivedEvidencesCount}
                allEvidencesCount={allEvidences.length}
                pocDoneCount={pocDoneCount}
                kaTargetWan={kaTargetWan}
                liveAnnualOutputWan={liveAnnualOutputWan}
                kaTargetPct={kaTargetPct}
              />
            </div>
          )}

          {/* ==================== TAB 2: 项目分析（图 7–10 全量自定义方法论） ==================== */}
          {topTab === 'analysis' &&
            (isStoreProject ? (
              <ProjectAnalysisView
                project={project}
                isClosed={isClosed}
                onOpenCustomize={(section) =>
                  openMethodConfig('analysis', { analysisSection: section })
                }
              />
            ) : analysisFailed ? (
              <div role="alert" className="flex items-center justify-center gap-3 rounded-xl bg-white p-6 text-xs text-slate-700">
                项目分析加载失败
                <button type="button" className="oa-btn-ghost h-8" onClick={() => setAnalysisRetry((n) => n + 1)}>重新加载</button>
              </div>
            ) : API_MODE === 'remote' && analysisReady !== project.id ? (
              <div role="status" className="oa-skeleton h-40 rounded-xl"><span className="sr-only">正在加载项目分析</span></div>
            ) : (
              <RemoteProjectAnalysisPanel
                key={project.id}
                project={project}
                methodologyConfig={methodologyConfig}
                isClosed={isClosed || analysisReady !== project.id}
                onSaved={(patch) => onProjectPatched?.(project.id, patch)}
                onUpdateEntries={(nextEntries, extraPatch) => {
                  setDraft({
                    analysisEntries: nextEntries,
                    ...(extraPatch || {}),
                  });
                }}
                onSyncPlanToDaily={(text) => void handleSyncPlanToDaily(text)}
                onOpenCustomize={(section) =>
                  openMethodConfig('analysis', { analysisSection: section })
                }
              />
            ))}

          {dailyEnabled && topTab === 'reports' && (
            reportState === 'loading' ? (
              <div role="status" className="oa-skeleton h-32 rounded-xl"><span className="sr-only">正在加载日报</span></div>
            ) : reportState === 'error' ? (
              <div role="alert" className="flex items-center justify-center gap-3 rounded-xl bg-white p-6 text-xs">
                日报读取失败
                <button type="button" className="oa-btn-ghost h-8" onClick={() => setReportRefresh((n) => n + 1)}>重新加载</button>
              </div>
            ) : (
              <ProjectReportsTab
                relatedReports={relatedReports}
                nextPlan={project.nextPlan || ''}
                isClosed={isClosed}
                onSyncPlanToDaily={(text) => void handleSyncPlanToDaily(text)}
              />
            )
          )}

          {topTab === 'history' && (
            <ProjectHistoryTab
              customerName={project.customerName}
              historicalProjects={historicalProjects}
              methodologyConfig={methodologyConfig}
              onSelectProject={(hpId) => {
                setViewingId(hpId);
                setTopTab('info');
              }}
            />
          )}

          {topTab === 'linkage' && (API_MODE !== 'remote' || contractEnabled) && (
            <ProjectLinkageTab
              project={project}
              isClosed={isClosed}
              linkageSubTab={linkageSubTab}
              onChangeSubTab={setLinkageSubTab}
              contractState={contractState}
              relatedContracts={relatedContracts}
              relatedTests={relatedTests}
              relatedDeliveries={relatedDeliveries}
              relatedExpenses={relatedExpenses}
              relatedServices={relatedServices}
              isFeatureEnabled={isFeatureEnabled}
              onRefreshContracts={() => setContractRefresh((n) => n + 1)}
              onOpenStartContract={() => {
                setContractTitle(project.name + '销售合同');
                setPaymentDays('');
                setContractOpen(true);
              }}
            />
          )}
          </motion.div>
          </AnimatePresence>
        </div>
      </Drawer>

      <ProjectActionModals
        savingFields={savingFields}
        project={project}
        isClosed={isClosed}
        contractEnabled={contractEnabled}
        dailyEnabled={dailyEnabled}
        stageLabel={formatStageLabel(methodologyConfig, customStageCfg.stageKey)}
        lossReasons={methodologyConfig.options.lossReasons}
        contractOpen={contractOpen}
        startingContract={startingContract}
        contractTitle={contractTitle}
        paymentDays={paymentDays}
        onChangeContractTitle={setContractTitle}
        onChangePaymentDays={setPaymentDays}
        onCloseContract={() => setContractOpen(false)}
        onSubmitContract={async () => {
          setStartingContract(true);
          try {
            await startProjectContract(project, contractTitle, Number(paymentDays));
            setContractOpen(false);
            setContractRefresh((n) => n + 1);
            pushToast('已发起合同审批', 'success');
          } catch {
            pushToast('合同未提交，请核对客户、金额和审批状态', 'warning');
          } finally {
            setStartingContract(false);
          }
        }}
        diagAssistantOpen={diagAssistantOpen}
        diagSuggestions={diagSuggestions}
        onCloseDiagAssistant={() => setDiagAssistantOpen(false)}
        onApplyDiagSuggestions={async () => {
          if (!(await persistFields({
            riskDetail: diagSuggestions.riskTxt,
            strategyPlan: diagSuggestions.stratTxt,
            nextPlan: diagSuggestions.planTxt,
          }))) return;
          pushToast('已应用诊断建议至项目风险、策略与下一步计划', 'success');
          setDiagAssistantOpen(false);
        }}
        followOpen={followOpen}
        savingFollow={savingFollow}
        followStrategy={followStrategy}
        followPlan={followPlan}
        followText={followText}
        syncDaily={syncDaily}
        onChangeFollowStrategy={setFollowStrategy}
        onChangeFollowPlan={setFollowPlan}
        onChangeFollowText={setFollowText}
        onChangeSyncDaily={setSyncDaily}
        onCloseFollow={() => setFollowOpen(false)}
        onSubmitFollow={async () => {
          if (!followText.trim() && !followPlan.trim() && !followStrategy.trim()) {
            pushToast('请填写跟踪内容', 'warning');
            return;
          }
          const newLog = {
            id: followId.current,
            strategy: followStrategy.trim(),
            plan: followPlan.trim(),
            content: followText.trim() || followPlan.trim() || followStrategy.trim(),
            syncDailyReport: dailyEnabled && syncDaily,
          };
          if (API_MODE === 'remote') {
            if (savingFollow) return;
            setSavingFollow(true);
            try {
              const log = await saveProjectFollow(project.id, newLog);
              applyProjectPatch({
                strategyPlan: log.strategy || project.strategyPlan,
                nextPlan: log.plan || project.nextPlan,
                lastFollowAt: log.date, stagnantDays: 0,
                followCount: project.followCount + 1,
                followLogs: [log, ...(project.followLogs || [])],
              });
              if (log.syncDailyReport) setReportRefresh((n) => n + 1);
              pushToast(log.syncDailyReport ? '已保存跟踪记录并同步日报' : '已保存跟踪记录', 'success');
              setFollowOpen(false);
            } catch {
              pushToast('跟踪记录未保存，请重试', 'warning');
            } finally {
              setSavingFollow(false);
            }
            return;
          }
          addProjectFollowLog(project.id, followText, dailyEnabled && syncDaily, {
            strategy: followStrategy,
            plan: followPlan,
          });
          setFollowText('');
          setFollowOpen(false);
        }}
        lossOpen={lossOpen}
        switching={switching}
        lossReason={lossReason}
        lossRemark={lossRemark}
        onChangeLossReason={setLossReason}
        onChangeLossRemark={setLossRemark}
        onCloseLoss={() => setLossOpen(false)}
        onConfirmLoss={() => void handleToggleStageSwitch(false, API_MODE === 'remote' ? undefined : lossReason, lossRemark)}
        forecastOpen={forecastOpen}
        forecastBucketDraft={forecastBucketDraft}
        forecastMonthDraft={forecastMonthDraft}
        forecastAmtDraft={forecastAmtDraft}
        onChangeForecastBucket={setForecastBucketDraft}
        onChangeForecastMonth={setForecastMonthDraft}
        onChangeForecastAmt={setForecastAmtDraft}
        onCloseForecast={() => setForecastOpen(false)}
        onSubmitForecast={async () => {
          if (!(await persistFields({
            forecastMonth: forecastMonthDraft,
            forecastBucket: forecastBucketDraft,
            forecastAmountWan: forecastAmtDraft
              ? Number(forecastAmtDraft)
              : Number((project.expectedAmount / 10000).toFixed(1)),
          }))) return;
          pushToast(`已更新销售预测：${forecastBucketDraft}（${forecastMonthDraft}）`, "success");
          setForecastOpen(false);
        }}
      />

      <ProjectPriceApprovalModal
        open={priceModalOpen}
        project={project}
        priceSubmitting={priceSubmitting}
        costMissing={costMissing}
        priceDraftPreview={priceDraftPreview}
        priceSubmitError={priceSubmitError}
        priceExpenseDraft={priceExpenseDraft}
        onChangePriceExpense={setPriceExpenseDraft}
        priceDraftItems={priceDraftItems}
        setPriceDraftItems={setPriceDraftItems}
        terms={terms}
        onChangeTerms={setTerms}
        priceReasonDraft={priceReasonDraft}
        onChangePriceReason={setPriceReasonDraft}
        onClose={() => setPriceModalOpen(false)}
        onSubmit={() => void handleSubmitProjectPriceApproval()}
      />

      {/* 渠道变更申请与审批弹窗 */}
      <ChannelChangeModal
        open={channelModalOpen}
        target={{
          projectId: project.id,
          projectName: project.name,
          customerName: project.customerName,
          fromChannelId: channelMeta.channelId,
          fromChannelName: channelMeta.channelName,
          fromChannelLevel: channelMeta.channelLevel,
        }}
        onClose={() => setChannelModalOpen(false)}
        onChanged={() => {
          setChannelMetaVersion((v) => v + 1);
          onProjectPatched?.(project.id, {});
        }}
      />

      {/* 就地打开方法论与阶段要点自定义抽屉 */}
      <MethodologyConfigDrawer
        open={methodConfigOpen}
        onClose={() => setMethodConfigOpen(false)}
        initialTab={methodConfigTab}
        initialStageKey={methodStageKey}
        initialAnalysisSection={methodAnalysisSection}
      />
    </>
  );
};
