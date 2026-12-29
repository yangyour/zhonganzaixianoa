import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  Check,
  CheckCircle2,
  Database,
  Edit3,
  Eye,
  History,
  Loader2,
  Lock,
  Minus,
  Plus,
  Save,
  Sliders,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { GradedKpiPanel } from '@/components/analytics/GradedKpiPanel';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { CategoryBar, RingGauge } from '@/components/ui/DataVizKit';
import {
  DataTableCard,
  EmptyState,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  PageSkeleton,
  ProgressBar,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  KPI_CATEGORIES,
  KPI_METRIC_LIBRARY,
  computeKpiItemScore,
  type KpiCategory,
  type KpiMetricDefinition,
} from '@/config/kpiLibrary';
import {
  DEFAULT_KPI_RULE_SET,
  calibrateKpiScore,
  computeKpiEvidence,
  createKpiMetric,
  deleteKpiMetric,
  deleteKpiTemplate,
  dispatchKpiTemplate,
  getKpiEvidenceRecords,
  getPublicKpiRules,
  isBuiltinKpiMetric,
  isSameKpiMetricCode,
  listKpiEvaluations,
  listKpiMetrics,
  listKpiTemplates,
  listRemoteKpiEvaluationsRaw,
  normalizeWeightsTo100,
  readKpiCalibrationAudits,
  resolveKpiBackendUserId,
  resolveKpiMetricDefinition,
  resolveKpiPeriodRange,
  resolveKpiScoreGrade,
  saveKpiTemplate as saveKpiTemplateApi,
  updateKpiMetric,
  validateKpiTemplateWeights,
  type KpiCalibrationAuditLog,
  type KpiEvalMetricRow,
  type KpiEvidenceContext,
  type KpiEvidenceRecord,
  type KpiRuleSet,
} from '@/services/api/analyticsKpi.api';
import { getTodayStr } from '@/utils/date';
import { API_MODE, GO_API_ENDPOINTS, request } from '@/services/http';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { KpiTemplateConfig, KpiTemplateItem, UserProfile } from '@/types/oa';

interface KpiManagePageProps {
  defaultTab?: 'library' | 'builder' | 'execute';
}

interface EvalEmployeeOption {
  id?: string;
  name: string;
  role: string;
}

const EVAL_EMPLOYEES: EvalEmployeeOption[] = [
  { id: 'user:chenzy', name: '陈志远', role: '销售总监 / 销售一部' },
  { id: 'user:wanghy', name: '王海洋', role: '大客户销售 / 销售一部' },
  { id: 'user:fangm', name: '方明', role: '大客户销售 / 销售一部' },
  { id: 'user:lijh', name: '李嘉豪', role: '售前架构师 / 技术售前部' },
  { name: '赵建国', role: '交付经理 / 工程交付部' },
  { name: '何志伟', role: '售后与 MSP 工程师 / 技服部' },
  { id: 'user:wusq', name: '吴思琪', role: '客户经营主管 / 经营部' },
];

const CORE_USER_PRIORITY = [
  'user:chenzy',
  'user:wanghy',
  'user:fangm',
  'user:lijh',
  'user:wusq',
  'user:sunxm',
];

const customMetricSources = [
  { table: 'dailyReports', label: '工作日报条数', unit: '次' },
  { table: 'projects', label: '新增有效立项数', unit: '个' },
  { table: 'salesContracts', label: '签约合同金额', unit: '元' },
  { table: 'serviceManage', label: '400 与 MSP 闭环工单数', unit: '单' },
  { table: 'projectDelivery', label: 'PMP 按期交付率', unit: '%' },
  { table: 'renewProject', label: '到期续签金额占比', unit: '%' },
  { table: 'genericData', label: '主讲培训场次', unit: '场' },
];

export const KpiManagePage: React.FC<KpiManagePageProps> = ({ defaultTab = 'execute' }) => {
  const {
    kpiTemplates,
    customKpiMetrics,
    kpiDispatches,
    saveKpiTemplate,
    addCustomKpiMetric,
    dispatchKpiEvaluations,
    calibrateKpiEvaluation,
    getVisibleHubRows,
    visibleProjects,
    visibleDailyReports,
    visibleMspTickets,
    visibleCustomers,
    genericData,
    canViewRecord,
    user,
    openStartWorkflow,
    pushToast,
  } = useOAStore();

  const remote = API_MODE === 'remote';
  const [viewer, setViewer] = useState<{ id: string; canManage: boolean } | null>(null);
  const canManage = !remote || !!viewer?.canManage;
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [remoteMetrics, setRemoteMetrics] = useState<KpiMetricDefinition[] | null>(null);
  const [remoteTemplates, setRemoteTemplates] = useState<KpiTemplateConfig[] | null>(null);
  const [remoteEmployees, setRemoteEmployees] = useState<EvalEmployeeOption[]>([]);
  const [evalRefreshNonce, setEvalRefreshNonce] = useState(0);
  const [dispatching, setDispatching] = useState(false);
  const [kpiRules, setKpiRules] = useState<KpiRuleSet>(DEFAULT_KPI_RULE_SET);
  const [localMetricEdits, setLocalMetricEdits] = useState<Record<string, KpiMetricDefinition>>({});
  const [localDeletedMetrics, setLocalDeletedMetrics] = useState<string[]>([]);
  const [localDeletedTemplates, setLocalDeletedTemplates] = useState<string[]>([]);
  const [editingMetricCode, setEditingMetricCode] = useState<string | null>(null);
  const [confirmDeleteMetric, setConfirmDeleteMetric] = useState<KpiMetricDefinition | null>(null);
  const [deletingMetric, setDeletingMetric] = useState(false);
  const [confirmDeleteTpl, setConfirmDeleteTpl] = useState<KpiTemplateConfig | null>(null);
  const [deletingTpl, setDeletingTpl] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    getPublicKpiRules(ac.signal)
      .then((res) => {
        if (!ac.signal.aborted) setKpiRules(res.data);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [user?.id, catalogRetry]);

  useEffect(() => {
    if (!remote || !user) return;
    const ac = new AbortController();
    setCatalogFailed(false);
    setRemoteTemplates(null);
    setRemoteMetrics(null);
    setRemoteEmployees([]);
    setViewer(null);
    setAssessment(null);
    setSelectedEmp('');
    const loadEmployees = async (): Promise<EvalEmployeeOption[]> => {
      const { data: profile } = await request<UserProfile>(GO_API_ENDPOINTS.auth.me, { signal: ac.signal });
      if (ac.signal.aborted || !profile?.id) throw new Error('无法读取考核权限');
      const manage = !!profile.isAdmin || !!profile.permissions?.includes('kpi:manage');
      setViewer({ id: profile.id, canManage: manage });
      const self = { id: profile.id, name: profile.name, role: profile.role };
      if (!manage) return [self];
      const { data } = await request<EvalEmployeeOption[]>('/kpi/assignees', { signal: ac.signal });
      const staff = data.filter(u => u.id && u.id !== profile.id)
        .sort((a, b) => {
          const ia = CORE_USER_PRIORITY.indexOf(a.id ?? '');
          const ib = CORE_USER_PRIORITY.indexOf(b.id ?? '');
          return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib) || a.name.localeCompare(b.name, 'zh-CN');
        });
      return profile.isAdmin ? staff : [self, ...staff];
    };
    Promise.all([listKpiMetrics({}, [], ac.signal), listKpiTemplates([], ac.signal), loadEmployees()])
      .then(([metrics, templates, employees]) => {
        if (ac.signal.aborted) return;
        if (metrics.source !== 'remote' || templates.source !== 'remote') {
          setCatalogFailed(true);
          return;
        }
        setRemoteMetrics(metrics.data);
        setRemoteTemplates(templates.data);
        setRemoteEmployees(employees);
        const first = templates.data.find((t) => t.id === 'ktpl-sales') ?? templates.data[0];
        if (first) {
          setEvalTemplateId(first.id);
          setEditingTplId(first.id);
          setTplDraft(first);
        }
      })
      .catch(() => { if (!ac.signal.aborted) setCatalogFailed(true); });
    return () => ac.abort();
  }, [user?.id, user?.username, catalogRetry, remote]);

  const allMetricLibrary = useMemo(() => {
    const base = remote ? remoteMetrics ?? [] : [...KPI_METRIC_LIBRARY, ...customKpiMetrics];
    if (remote) return base;
    return base
      .filter((m) => !localDeletedMetrics.includes(m.code))
      .map((m) => localMetricEdits[m.code] || m);
  }, [remote, remoteMetrics, customKpiMetrics, localDeletedMetrics, localMetricEdits]);

  const effectiveTemplates = useMemo(() => {
    const base = remote ? remoteTemplates ?? [] : kpiTemplates;
    return remote ? base : base.filter((t) => !localDeletedTemplates.includes(t.id));
  }, [remote, remoteTemplates, kpiTemplates, localDeletedTemplates]);

  const visibleEvalEmployees = useMemo<EvalEmployeeOption[]>(() => {
    if (remote) return remoteEmployees;
    const allowed = EVAL_EMPLOYEES.filter((e) => canViewRecord({ owner: e.name, dept: e.role }));
    return allowed.length ? allowed : [{ id: user?.id, name: user?.name || '', role: user?.role || '' }];
  }, [remote, remoteEmployees, canViewRecord, user?.id, user?.name, user?.role]);

  const [activeTab, setActiveTab] = useState<'graded' | 'library' | 'builder' | 'execute'>(
    defaultTab === 'execute' ? 'graded' : defaultTab
  );
  useEffect(() => {
    setActiveTab(defaultTab === 'execute' ? 'graded' : defaultTab);
  }, [defaultTab]);
  const [libraryCat, setLibraryCat] = useState<string>('全部');
  const [builderCat, setBuilderCat] = useState<string>('全部');

  // 新增自定义指标弹窗
  const [addMetricOpen, setAddMetricOpen] = useState(false);
  const [newMetricName, setNewMetricName] = useState('');
  const [newMetricCat, setNewMetricCat] = useState<KpiCategory>('过程行为类');
  const [metricSource, setMetricSource] = useState(customMetricSources[0]);
  const [newMetricUnit, setNewMetricUnit] = useState('次');
  const [newMetricTarget, setNewMetricTarget] = useState(10);
  const [newMetricDesc, setNewMetricDesc] = useState('');
  const [creatingMetric, setCreatingMetric] = useState(false);

  // 模板组装器状态
  const [editingTplId, setEditingTplId] = useState<string>(effectiveTemplates[0]?.id || 'ktpl-sales');
  const activeTemplate = useMemo(
    () => effectiveTemplates.find((t) => t.id === editingTplId) || effectiveTemplates[0],
    [effectiveTemplates, editingTplId]
  );
  const [tplDraft, setTplDraft] = useState<KpiTemplateConfig>(() =>
    activeTemplate
      ? { ...activeTemplate, items: activeTemplate.items.map((it) => ({ ...it })) }
      : {
          id: 'tpl-custom',
          name: '标准岗位 KPI 模板',
          targetRole: '大客户销售',
          cycle: '季度',
          items: remote ? [] : KPI_METRIC_LIBRARY.slice(0, 4).map((m) => ({
            metricCode: m.code,
            weight: m.defaultWeight,
            baseline: m.defaultBaseline,
            target: m.defaultTarget,
            capped: m.defaultCapped,
          })),
          updatedAt: getTodayStr(),
        }
  );
  const [savingTpl, setSavingTpl] = useState(false);

  // 自动取数考核台状态
  const [selectedEmp, setSelectedEmp] = useState('');
  const [evalTemplateId, setEvalTemplateId] = useState<string>(effectiveTemplates[0]?.id || 'ktpl-sales');
  const [drillMetric, setDrillMetric] = useState<{
    evaluationId?: string;
    def: KpiMetricDefinition;
    item: KpiTemplateItem;
    target: number;
    actual: number;
    rawRate: number;
    score: number;
    evidences: KpiEvidenceRecord[];
    loading?: boolean;
    failed?: boolean;
  } | null>(null);
  const [calibDrawerOpen, setCalibDrawerOpen] = useState(false);
  const [calibScoreDraft, setCalibScoreDraft] = useState('');
  const [calibNoteDraft, setCalibNoteDraft] = useState('');
  const [calibError, setCalibError] = useState('');
  const [savingCalib, setSavingCalib] = useState(false);
  const [auditLogs, setAuditLogs] = useState<KpiCalibrationAuditLog[]>(() => remote ? [] : readKpiCalibrationAudits());

  const effectiveSelectedEmpObj = useMemo(
    () =>
      visibleEvalEmployees.find((e) => (e.id || e.name) === selectedEmp) || visibleEvalEmployees[0],
    [visibleEvalEmployees, selectedEmp]
  );
  const effectiveSelectedEmp = effectiveSelectedEmpObj?.name ?? '';
  const effectiveSelectedEmpId =
    effectiveSelectedEmpObj?.id ?? (remote ? undefined : resolveKpiBackendUserId(effectiveSelectedEmp));

  const activeEvalTemplate = useMemo(
    () => effectiveTemplates.find((t) => t.id === evalTemplateId) || effectiveTemplates[0] || null,
    [effectiveTemplates, evalTemplateId]
  );

  const activeEvalPeriod = useMemo(
    () => resolveKpiPeriodRange(activeEvalTemplate?.cycle),
    [activeEvalTemplate?.cycle]
  );

  const salesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const priceApprovals = useMemo(() => getVisibleHubRows('priceApproval'), [getVisibleHubRows]);
  const deliveries = useMemo(() => getVisibleHubRows('projectDelivery'), [getVisibleHubRows]);
  const serviceTickets = useMemo(() => getVisibleHubRows('serviceManage'), [getVisibleHubRows]);
  const renewals = useMemo(() => getVisibleHubRows('renewProject'), [getVisibleHubRows]);
  const trainings = genericData.lx_business_cultivate || [];

  const evidenceCtx: KpiEvidenceContext = useMemo(
    () => ({
      salesContracts,
      priceApprovals,
      deliveries,
      serviceTickets,
      renewals,
      projects: visibleProjects,
      dailyReports: visibleDailyReports,
      mspTickets: visibleMspTickets,
      customers: visibleCustomers,
      trainings,
    }),
    [
      salesContracts,
      priceApprovals,
      deliveries,
      serviceTickets,
      renewals,
      visibleProjects,
      visibleDailyReports,
      visibleMspTickets,
      visibleCustomers,
      trainings,
    ]
  );

  const [assessment, setAssessment] = useState<{
    key: string;
    rows: KpiEvalMetricRow[];
    logs: KpiCalibrationAuditLog[];
    failed?: boolean;
  } | null>(null);

  const localEvalRows: KpiEvalMetricRow[] = useMemo(() => {
    if (remote || !activeEvalTemplate) return [];
    return activeEvalTemplate.items
      .map((item) => {
        const def = resolveKpiMetricDefinition(item.metricCode, allMetricLibrary);
        if (!def) return null;
        const { actual, evidences } = computeKpiEvidence(effectiveSelectedEmp, def, evidenceCtx);
        const rawCalc = computeKpiItemScore({
          actual,
          target: item.target,
          weight: item.weight,
          capped: item.capped,
          maxUncappedRate: kpiRules.maxUncappedRatePct,
        });
        const belowBaseline =
          kpiRules.enforceBaselineFloor && item.baseline > 0 && actual < item.baseline;
        return {
          item,
          def,
          actual,
          evidences,
          rawRate: rawCalc.rawRate,
          effectiveRate: belowBaseline ? 0 : rawCalc.effectiveRate,
          score: belowBaseline ? 0 : rawCalc.score,
        };
      })
      .filter((x): x is KpiEvalMetricRow => Boolean(x));
  }, [activeEvalTemplate, allMetricLibrary, effectiveSelectedEmp, evidenceCtx, kpiRules, remote]);

  const assessmentKey = [viewer?.id, effectiveSelectedEmpId, activeEvalTemplate?.id,
    activeEvalTemplate?.updatedAt, activeEvalPeriod.periodStart, evalRefreshNonce].join('|');
  const current = assessment?.key === assessmentKey ? assessment : null;
  const evidenceRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    setDrillMetric(null);
    setCalibDrawerOpen(false);
    setCalibScoreDraft('');
    setCalibNoteDraft('');
    setCalibError('');
    if (!remote || !activeEvalTemplate || !effectiveSelectedEmpId) return;
    const ac = new AbortController();
    const fail = () => {
      if (!ac.signal.aborted) setAssessment({ key: assessmentKey, rows: [], logs: [], failed: true });
    };
    listKpiEvaluations({
      userId: effectiveSelectedEmpId, empName: effectiveSelectedEmp,
      template: activeEvalTemplate, period: activeEvalPeriod.periodLabel,
      allMetrics: allMetricLibrary, dispatches: [],
    }, evidenceCtx, ac.signal)
      .then((res) => {
        if (ac.signal.aborted) return;
        if (res.source !== 'remote') return fail();
        setAssessment({ key: assessmentKey, rows: res.data.rows, logs: res.data.calibrationLogs });
      })
      .catch(fail);
    return () => {
      ac.abort();
      evidenceRequest.current?.abort();
    };
    // 远程请求只随人员、模板和考核周期更新，不依赖演示台账。
  }, [remote, assessmentKey, activeEvalTemplate, allMetricLibrary]);

  const evalRows = remote ? current?.rows ?? [] : localEvalRows;
  const hasResults = evalRows.length > 0;
  const currentEmpDispatch = remote ? null : kpiDispatches.find(
    (d) => d.empName === effectiveSelectedEmp && d.templateId === activeEvalTemplate?.id
  );
  const currentAuditLogs = remote ? current?.logs ?? [] : auditLogs.filter(
    (log) => log.empName === effectiveSelectedEmp && log.templateId === activeEvalTemplate?.id
  );

  const latestAuditLog = currentAuditLogs[0] || null;
  const totalWeight = useMemo(
    () => evalRows.reduce((s, r) => s + r.item.weight, 0),
    [evalRows]
  );
  const autoScore = useMemo(
    () => Number(evalRows.reduce((s, r) => s + r.score, 0).toFixed(1)),
    [evalRows]
  );
  const finalScore =
    latestAuditLog?.calibratedScore ?? currentEmpDispatch?.calibratedScore ?? autoScore;
  const finalGradeBand = useMemo(
    () => resolveKpiScoreGrade(finalScore, kpiRules.gradeBands),
    [finalScore, kpiRules.gradeBands]
  );
  const isCalibrated =
    latestAuditLog !== null || currentEmpDispatch?.calibratedScore !== undefined;
  const avgRate = useMemo(() => {
    if (totalWeight <= 0) return 0;
    return Number(
      (evalRows.reduce((s, r) => s + r.rawRate * r.item.weight, 0) / totalWeight).toFixed(1)
    );
  }, [evalRows, totalWeight]);

  const selectTemplateForBuilder = (tpl: KpiTemplateConfig) => {
    setEditingTplId(tpl.id);
    setTplDraft(tpl);
  };

  const toggleMetricInDraft = (def: KpiMetricDefinition) => {
    setTplDraft((prev) => {
      const exists = prev.items.some((it) => isSameKpiMetricCode(it.metricCode, def.code));
      if (exists) {
        return {
          ...prev,
          items: prev.items.filter((it) => !isSameKpiMetricCode(it.metricCode, def.code)),
        };
      }
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            metricCode: def.code,
            weight: def.defaultWeight,
            baseline: def.defaultBaseline,
            target: def.defaultTarget,
            capped: def.defaultCapped,
          },
        ],
      };
    });
  };

  const updateDraftItem = (code: string, patch: Partial<KpiTemplateItem>) => {
    setTplDraft((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        isSameKpiMetricCode(it.metricCode, code) ? { ...it, ...patch } : it
      ),
    }));
  };

  const moveDraftItem = (idx: number, dir: -1 | 1) => {
    setTplDraft((prev) => {
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= prev.items.length) return prev;
      const items = [...prev.items];
      const [moved] = items.splice(idx, 1);
      items.splice(nextIdx, 0, moved);
      return { ...prev, items };
    });
  };

  const weightValidation = useMemo(() => {
    const weights = tplDraft.items.map((it) => it.weight);
    if (!weights.every((w) => Number.isInteger(w) && w > 0 && w <= 100)) {
      const sum = weights.reduce((total, w) => total + w, 0);
      return { ok: false, sum, diff: Number((100 - sum).toFixed(4)), message: '权重须为 1 至 100 的整数' };
    }
    return validateKpiTemplateWeights(tplDraft.items);
  }, [tplDraft.items]);
  const canSave = canManage && weightValidation.ok && !!tplDraft.name.trim() &&
    tplDraft.items.every((it) => Number.isFinite(it.target) && it.target > 0);
  // 草稿编辑始终生成新对象。派发仅允许使用已保存的模板。
  const savedDraft = !remote || activeTemplate === tplDraft;
  const recipients = visibleEvalEmployees.filter((e) => !remote || (e.id && e.id !== viewer?.id));

  const handleSaveBuilder = async () => {
    if (savingTpl || dispatching || !canSave) {
      pushToast(weightValidation.message || '模板指标权重之和必须严格等于 100%', 'error');
      return;
    }
    setSavingTpl(true);
    try {
      const res = await saveKpiTemplateApi(tplDraft);
      if (API_MODE === 'remote' && res.source !== 'remote') {
        const denied = res.forbidden;
        pushToast(denied ? '无权保存考核模板' : '模板保存失败，请重试', 'error');
        if (denied) setCatalogRetry((value) => value + 1);
        return;
      }
      if (remote) {
        setRemoteTemplates((prev) => [...(prev ?? []).filter((t) => t.id !== res.data.id), res.data]);
        setEvalTemplateId(res.data.id);
        setEvalRefreshNonce((n) => n + 1);
        pushToast('模板已保存', 'success');
      } else {
        saveKpiTemplate(res.data);
      }
      selectTemplateForBuilder(res.data);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '模板保存失败', 'error');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleBatchDispatch = async () => {
    if (dispatching || savingTpl || !canSave || !savedDraft) return;
    setDispatching(true);
    try {
      const periodRange = resolveKpiPeriodRange(tplDraft.cycle);

      if (API_MODE !== 'remote') {
        const empNames = visibleEvalEmployees.map((e) => e.name);
        await dispatchKpiTemplate({
          templateId: tplDraft.id,
          templateName: tplDraft.name,
          cycle: tplDraft.cycle,
          empNames,
          period: periodRange.periodLabel,
          periodStart: periodRange.periodStart,
          periodEnd: periodRange.periodEnd,
        });
        dispatchKpiEvaluations(tplDraft.id, empNames, periodRange.periodLabel);
        return;
      }

      const targetTemplateId = tplDraft.id;
      const dedupById = Array.from(new Map(recipients.flatMap((e) =>
        e.id ? [[e.id, { id: e.id, name: e.name }] as const] : []
      )).values());
      if (dedupById.length === 0) {
        pushToast('未匹配到可派发的在职员工账号', 'warning');
        return;
      }

      // 过滤同周期已派发人员，避免重复派发触发唯一键冲突
      const existingRows = await listRemoteKpiEvaluationsRaw({
        templateId: targetTemplateId,
        periodStart: periodRange.periodStart,
        periodEnd: periodRange.periodEnd,
      });
      const existingUserSet = new Set(existingRows.map((r) => r.userId));
      const pendingTargets = dedupById.filter((t) => !existingUserSet.has(t.id));

      if (pendingTargets.length === 0) {
        pushToast(
          `${periodRange.periodLabel} 周期已向全部 ${dedupById.length} 人派发《${tplDraft.name}》`,
          'info'
        );
        setEvalTemplateId(targetTemplateId);
        setEvalRefreshNonce((n) => n + 1);
        return;
      }

      const pendingIds = pendingTargets.map((t) => t.id);
      const pendingNames = pendingTargets.map((t) => t.name);
      const dispatchRes = await dispatchKpiTemplate({
        templateId: targetTemplateId,
        templateName: tplDraft.name,
        cycle: tplDraft.cycle,
        empNames: pendingNames,
        userIds: pendingIds,
        period: periodRange.periodLabel,
        periodStart: periodRange.periodStart,
        periodEnd: periodRange.periodEnd,
      });

      if (dispatchRes.source !== 'remote') {
        pushToast(dispatchRes.fallbackReason?.includes('403') ? '无权派发考核模板' : '派发失败，请重试', 'error');
        return;
      }

      pushToast('已派发 ' + dispatchRes.data.dispatches.length + ' 人', 'success');
      setEvalTemplateId(targetTemplateId);
      setEvalRefreshNonce((n) => n + 1);
    } catch (err) {
      pushToast('派发失败，请重试', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const openEvidenceDrawer = async (row: KpiEvalMetricRow) => {
    setDrillMetric({
      evaluationId: row.evaluationId,
      def: row.def,
      item: row.item,
      target: row.item.target,
      actual: row.actual,
      rawRate: row.rawRate,
      score: row.score,
      evidences: row.evidences,
      loading: API_MODE === 'remote',
    });
    setCalibError('');
    if (!remote) return;
    evidenceRequest.current?.abort();
    const ac = new AbortController();
    evidenceRequest.current = ac;
    try {
      const res = await getKpiEvidenceRecords({
        evaluationId: row.evaluationId, empName: effectiveSelectedEmp,
        metric: row.def, period: activeEvalPeriod.periodLabel,
      }, evidenceCtx, ac.signal);
      if (ac.signal.aborted) return;
      if (res.source !== 'remote' || res.data.actual !== row.actual) {
        throw new Error('请重新核验考核记录');
      }
      setDrillMetric((prev) => prev && { ...prev, evidences: res.data.evidences, loading: false });
    } catch {
      if (!ac.signal.aborted) setDrillMetric((prev) => prev && { ...prev, loading: false, failed: true });
    }
  };

  const canCalibrate = canManage && hasResults && (!remote || effectiveSelectedEmpId !== viewer?.id);

  const handleSubmitCalibration = async () => {
    const scoreVal = Number(calibScoreDraft);
    const noteText = calibNoteDraft.trim();

    if (!calibScoreDraft.trim() || !Number.isFinite(scoreVal) || scoreVal < 0 || scoreVal > 150) {
      setCalibError('请输入 0 ~ 150 之间的有效校准分数');
      return;
    }
    if (noteText.length < 2) {
      setCalibError('请填写校准说明（至少 2 个字）后方可保存');
      return;
    }
    if (!activeEvalTemplate || savingCalib || !canSubmitCalib) return;

    setCalibError('');
    setSavingCalib(true);
    try {
      // 校准仅作用于当前周期已派发的记录，不在校准时新建考核单。
      const resolvedEvalId = remote
        ? latestAuditLog?.evaluationId ?? drillMetric?.evaluationId ?? evalRows[0]?.evaluationId
        : currentEmpDispatch?.id || 'eval-' + activeEvalTemplate.id + '-' + effectiveSelectedEmp;
      if (!resolvedEvalId || !canCalibrate) {
        setCalibError('请选择已有考核记录的员工');
        return;
      }

      const res = await calibrateKpiScore({
        evaluationId: resolvedEvalId,
        empName: effectiveSelectedEmp,
        templateId: activeEvalTemplate.id,
        templateName: activeEvalTemplate.name,
        period: activeEvalPeriod.periodLabel,
        autoScore,
        calibratedScore: scoreVal,
        note: noteText,
        calibratorName: user?.name || '主管',
      });

      if (API_MODE === 'remote' && res.source !== 'remote') {
        setCalibError(res.fallbackReason?.includes('403') ? '无权校准该员工' : '校准提交失败，请重试');
        return;
      }

      if (!remote) setAuditLogs((prev) => [res.data, ...prev]);

      if (currentEmpDispatch) {
        calibrateKpiEvaluation(currentEmpDispatch.id, scoreVal, noteText);
      } else {
        if (API_MODE !== 'remote') {
          dispatchKpiEvaluations(
            activeEvalTemplate.id,
            [effectiveSelectedEmp],
            activeEvalPeriod.periodLabel
          );
        }
        pushToast(`已保存 ${effectiveSelectedEmp} 主管校准终评 ${scoreVal.toFixed(1)} 分`, 'success');
      }

      if (API_MODE === 'remote') {
        setEvalRefreshNonce((n) => n + 1);
      }

      setCalibScoreDraft('');
      setCalibNoteDraft('');
    } catch (err) {
      setCalibError(err instanceof Error ? err.message : '校准提交失败');
    } finally {
      setSavingCalib(false);
    }
  };

  const openCreateMetricModal = () => {
    setEditingMetricCode(null);
    setNewMetricName('');
    setNewMetricCat('过程行为类');
    setMetricSource(customMetricSources[0]);
    setNewMetricUnit('次');
    setNewMetricTarget(10);
    setNewMetricDesc('');
    setAddMetricOpen(true);
  };

  const openEditMetricModal = (m: KpiMetricDefinition) => {
    setEditingMetricCode(m.code);
    setNewMetricName(m.name);
    setNewMetricCat(m.category);
    const matchedSrc =
      customMetricSources.find((s) => s.table === m.behaviorSourceTable) || customMetricSources[0];
    setMetricSource(matchedSrc);
    setNewMetricUnit(m.unit);
    setNewMetricTarget(m.defaultTarget);
    setNewMetricDesc(m.desc);
    setAddMetricOpen(true);
  };

  const handleSaveCustomMetric = async () => {
    if (!canManage || creatingMetric) return;
    if (!newMetricName.trim()) {
      pushToast('请填写指标名称', 'warning');
      return;
    }
    setCreatingMetric(true);
    try {
      const payload = {
        name: newMetricName,
        category: newMetricCat,
        unit: remote ? metricSource.unit : newMetricUnit,
        behaviorSourceLabel: remote ? metricSource.label : undefined,
        behaviorSourceTable: remote ? metricSource.table : undefined,
        defaultTarget: newMetricTarget,
        desc: newMetricDesc,
      };
      if (editingMetricCode) {
        const res = await updateKpiMetric(editingMetricCode, payload);
        if (API_MODE === 'remote' && res.source !== 'remote') {
          pushToast(res.fallbackReason?.includes('403') ? '无权编辑指标' : '指标保存失败，请重试', 'error');
          return;
        }
        if (remote) {
          setRemoteMetrics((prev) =>
            (prev ?? []).map((item) => (item.code === editingMetricCode ? res.data : item))
          );
        } else {
          setLocalMetricEdits((prev) => ({ ...prev, [editingMetricCode]: res.data }));
        }
        pushToast('指标已更新', 'success');
      } else {
        const res = await createKpiMetric(payload);
        if (API_MODE === 'remote' && res.source !== 'remote') {
          pushToast(res.fallbackReason?.includes('403') ? '无权新增指标' : '新增指标失败，请重试', 'error');
          return;
        }
        if (!remote) addCustomKpiMetric(res.data);
        if (API_MODE === 'remote') {
          setRemoteMetrics((prev) => [...(prev ?? []), res.data]);
          pushToast('指标已新增', 'success');
        }
      }
      setEditingMetricCode(null);
      setMetricSource(customMetricSources[0]);
      setNewMetricName('');
      setNewMetricDesc('');
      setAddMetricOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存指标失败', 'error');
    } finally {
      setCreatingMetric(false);
    }
  };

  const handleConfirmDeleteMetric = async () => {
    if (!confirmDeleteMetric || deletingMetric) return;
    setDeletingMetric(true);
    try {
      const code = confirmDeleteMetric.code;
      const res = await deleteKpiMetric(code);
      if (API_MODE === 'remote' && res.source !== 'remote') {
        pushToast(res.fallbackReason?.includes('403') ? '无权删除指标' : '删除指标失败，请重试', 'error');
        return;
      }
      if (remote) {
        setRemoteMetrics((prev) => (prev ?? []).filter((m) => m.code !== code));
      } else {
        setLocalDeletedMetrics((prev) => [...prev, code]);
      }
      setTplDraft((prev) => ({
        ...prev,
        items: prev.items.filter((it) => !isSameKpiMetricCode(it.metricCode, code)),
      }));
      pushToast(`已删除自定义指标「${confirmDeleteMetric.name}」`, 'success');
      setConfirmDeleteMetric(null);
    } catch {
      pushToast('删除指标失败，请重试', 'error');
    } finally {
      setDeletingMetric(false);
    }
  };

  const handleConfirmDeleteTemplate = async () => {
    if (!confirmDeleteTpl || deletingTpl) return;
    setDeletingTpl(true);
    try {
      const targetId = confirmDeleteTpl.id;
      const res = await deleteKpiTemplate(targetId);
      if (API_MODE === 'remote' && res.source !== 'remote') {
        pushToast(res.fallbackReason?.includes('403') ? '无权删除模板' : '删除模板失败，请重试', 'error');
        return;
      }
      const remaining = effectiveTemplates.filter((t) => t.id !== targetId);
      if (remote) {
        setRemoteTemplates(remaining);
      } else {
        setLocalDeletedTemplates((prev) => [...prev, targetId]);
      }
      const nextTpl = remaining[0];
      if (nextTpl) {
        setEditingTplId(nextTpl.id);
        setTplDraft(nextTpl);
        if (evalTemplateId === targetId) setEvalTemplateId(nextTpl.id);
      }
      pushToast(`已删除模板「${confirmDeleteTpl.name}」`, 'success');
      setConfirmDeleteTpl(null);
    } catch {
      pushToast('删除模板失败，请重试', 'error');
    } finally {
      setDeletingTpl(false);
    }
  };

  const canSubmitCalib =
    canCalibrate && !drillMetric?.loading && !drillMetric?.failed &&
    calibScoreDraft.trim() !== '' &&
    Number.isFinite(Number(calibScoreDraft)) &&
    Number(calibScoreDraft) >= 0 &&
    Number(calibScoreDraft) <= 150 &&
    calibNoteDraft.trim().length >= 2 &&
    !savingCalib;

  const renderCalibrationBox = () => (
    <DrawerSection
      title="主管复核校准"
      icon={<Award className="h-3.5 w-3.5" />}
      tone="amber"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2.5 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <Lock className="h-3 w-3 text-[#2356D8]" />
            系统自动得分：<strong className="tabular-nums text-slate-900">{autoScore.toFixed(1)} 分</strong>
          </span>
          {isCalibrated && (
            <span className="font-semibold tabular-nums text-[#0F8A5F]">
              当前终评：{finalScore.toFixed(1)} 分
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <input
              aria-label="校准终评"
              disabled={savingCalib}
              type="number"
              min={0}
              max={150}
              step="0.5"
              value={calibScoreDraft}
              onChange={(e) => {
                setCalibScoreDraft(e.target.value);
                if (calibError) setCalibError('');
              }}
              placeholder="校准终评（0~150）"
              className="oa-input h-9 py-1 text-right tabular-nums sm:h-8"
            />
          </div>
          <div className="sm:col-span-5">
            <input
              aria-label="校准说明"
              disabled={savingCalib}
              value={calibNoteDraft}
              onChange={(e) => {
                setCalibNoteDraft(e.target.value);
                if (calibError) setCalibError('');
              }}
              placeholder="填写校准说明"
              className="oa-input h-9 py-1 sm:h-8"
            />
          </div>
          <button
            type="button"
            disabled={!canSubmitCalib}
            onClick={handleSubmitCalibration}
            className="oa-btn-brand h-9 justify-center active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:col-span-3 sm:h-8"
          >
            {savingCalib && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {savingCalib ? '提交中...' : '确认校准'}
          </button>
        </div>

        {calibError && (
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#DC2626]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span role="alert">{calibError}</span>
          </div>
        )}

        {currentAuditLogs.length > 0 && (
          <div className="space-y-1.5 border-t border-[#EDF2F7] pt-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <History className="h-3 w-3 text-[#2356D8]" />
              <span>校准记录（{currentAuditLogs.length}）</span>
            </div>
            <div className="max-h-36 divide-y divide-[#EDF2F7] overflow-y-auto pr-0.5">
              {currentAuditLogs.map((log) => (
                <div key={log.id} className="py-2 text-[11px] first:pt-0.5 last:pb-0">
                  <div className="flex items-center justify-between gap-2 tabular-nums">
                    <span className="font-semibold text-slate-800">
                      {log.autoScore.toFixed(1)} →{' '}
                      <span className="text-[#2356D8]">{log.calibratedScore.toFixed(1)} 分</span>
                      <span
                        className={`ml-1.5 rounded px-1 py-0.5 text-[10px] font-bold ${
                          log.delta >= 0
                            ? 'bg-emerald-50 text-[#0F8A5F]'
                            : 'bg-rose-50 text-[#DC2626]'
                        }`}
                      >
                        {log.delta >= 0 ? '+' : ''}
                        {log.delta.toFixed(1)}
                      </span>
                    </span>
                    <span className="text-[10.5px] text-slate-400">
                      {log.calibratedAt ? [log.calibratorName, log.calibratedAt].join(' · ') : log.period}
                    </span>
                  </div>
                  <div className="mt-1 text-slate-600">{log.note}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </DrawerSection>
  );

  if (remote && (!remoteMetrics || !remoteTemplates)) {
    return (
      <PageShell>
        {catalogFailed ? (
          <EmptyState
            icon={<Award className="h-5 w-5" />}
            title="考核配置加载失败"
            action={
              <button type="button" className="oa-btn-ghost" onClick={() => setCatalogRetry((n) => n + 1)}>
                重试
              </button>
            }
          />
        ) : (
          <PageSkeleton variant="dashboard" />
        )}
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 顶部三联 KPI 指标带（仅非多岗位分级考核模式展示，避免与多岗位榜单指标语义冲突） */}
      {activeTab !== 'graded' && (
      <MetricBand
        cols={3}
        className="max-sm:px-3 max-sm:py-2.5 [&>div>div]:grid-cols-2 sm:[&>div>div]:grid-cols-3"
      >
        <MetricTile
          label="标准 KPI 指标库"
          value={allMetricLibrary.length}
          unit="项"
          subLabel={remote ? '内置标准指标' : `含自定义 ${customKpiMetrics.length} 项`}
          icon={<Database className="h-3.5 w-3.5" />}
          tone="brand"
          className="col-span-2 min-w-0 sm:col-span-1 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[19px]"
        />
        <MetricTile
          label={`${effectiveSelectedEmp} 终评得分`}
          value={hasResults ? finalScore.toFixed(1) : '—'}
          unit={hasResults ? '分' : undefined}
          badge={hasResults ? `${finalGradeBand.grade} 级` : undefined}
          subLabel={
            !hasResults
              ? '暂无考核结果'
              : isCalibrated
              ? `原始 ${autoScore.toFixed(1)} 分已校准`
              : '按个人实绩计算'
          }
          icon={<Award className="h-3.5 w-3.5" />}
          tone="emerald"
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[19px]"
        />
        <MetricTile
          label="加权综合达成率"
          value={hasResults ? avgRate.toFixed(1) + '%' : '—'}
          subLabel={
            remote
              ? `${effectiveTemplates.length} 套考核模板`
              : `${effectiveTemplates.length} 套模板 · 已派发 ${kpiDispatches.length} 人次`
          }
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={Math.min(100, avgRate)}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[19px]"
        />
      </MetricBand>
      )}

      {/* 单行/移动双行切换与操作工具条 */}
      <FilterToolbar className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
        <div className="flex items-center overflow-x-auto no-scrollbar -mx-1 px-1 md:mx-0 md:px-0">
          <SegmentedTabs
            layoutId="kpi-main-tabs"
            value={activeTab}
            onChange={(v) => setActiveTab(v as typeof activeTab)}
            className="shrink-0 !flex-nowrap"
            options={[
              { value: 'graded', label: '多岗位分级考核' },
              { value: 'execute', label: '单人实绩核验' },
              { value: 'builder', label: '考核模板配置' },
              { value: 'library', label: '基础指标库', count: allMetricLibrary.length },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'execute' && (
            <>
              <select
                aria-label="被考核员工"
                value={effectiveSelectedEmpId || effectiveSelectedEmp}
                onChange={(e) => setSelectedEmp(e.target.value)}
                className="oa-input h-9 min-w-0 flex-1 py-1 text-xs sm:h-8 sm:w-auto sm:min-w-[160px] sm:flex-none"
              >
                {visibleEvalEmployees.map((e) => (
                  <option key={e.id || e.name} value={e.id || e.name}>
                    {e.name}{e.role && ' · ' + e.role.split(' / ')[0]}
                  </option>
                ))}
              </select>
              <select
                aria-label="考核模板"
                value={activeEvalTemplate?.id || evalTemplateId}
                onChange={(e) => setEvalTemplateId(e.target.value)}
                className="oa-input h-9 w-full min-w-0 py-1 text-xs sm:h-8 sm:w-auto sm:min-w-[220px] sm:max-w-[320px]"
              >
                {effectiveTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <button
                  type="button"
                  disabled={!canCalibrate}
                  onClick={() => {
                    setCalibError('');
                    setCalibDrawerOpen(true);
                  }}
                  className="oa-btn-ghost h-9 flex-1 shrink-0 justify-center text-xs sm:h-8 sm:flex-none"
                >
                  <Award className="h-3.5 w-3.5" />
                  主管校准
                </button>
                <button
                  type="button"
                  disabled={!hasResults}
                  onClick={() => {
                    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_kpi') || WORKFLOW_TEMPLATES[0];
                    openStartWorkflow(tpl, {
                      title: `${effectiveSelectedEmp} ${activeEvalPeriod.periodLabel} 绩效考核确认单（${finalScore.toFixed(1)}分）`,
                      remark: `模板：${activeEvalTemplate?.name} · 原始 ${autoScore.toFixed(1)} 分 / 终评 ${finalScore.toFixed(1)} 分`,
                    });
                  }}
                  className="oa-btn-brand h-9 flex-1 shrink-0 justify-center whitespace-nowrap px-3 text-xs sm:h-8 sm:flex-none"
                >
                  <Plus className="h-3.5 w-3.5" />
                  发起考核审批
                </button>
              </div>
            </>
          )}

          {activeTab === 'builder' && (
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <button
                type="button"
                disabled={!canManage || savingTpl || dispatching}
                onClick={() => {
                  const newId = `tpl-custom-${Date.now()}`;
                  setEditingTplId(newId);
                  setTplDraft({
                    id: newId,
                    name: '新建自定义岗位 KPI 模板',
                    targetRole: '自定义岗位',
                    cycle: '季度',
                    items: allMetricLibrary.slice(0, 2).map((m) => ({
                      metricCode: m.code,
                      weight: 50,
                      baseline: m.defaultBaseline,
                      target: m.defaultTarget,
                      capped: m.defaultCapped,
                    })),
                    updatedAt: getTodayStr(),
                  });
                }}
                className="oa-btn-ghost h-9 shrink-0 text-xs sm:h-8"
              >
                <Plus className="h-3.5 w-3.5" />
                新建模板
              </button>
              <button
                type="button"
                disabled={!canSave || !savedDraft || !recipients.length || dispatching || savingTpl}
                title={!savedDraft ? '请先保存模板' : !recipients.length ? '暂无可派发的员工' : undefined}
                onClick={handleBatchDispatch}
                className="oa-btn-ghost h-9 shrink-0 text-xs active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8"
              >
                {dispatching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {dispatching ? '派发中...' : `派发 (${recipients.length}人)`}
              </button>
              <button
                type="button"
                disabled={!canManage || !activeTemplate || effectiveTemplates.length <= 1 || savingTpl || dispatching}
                onClick={() => activeTemplate && setConfirmDeleteTpl(activeTemplate)}
                className="oa-btn-ghost h-9 shrink-0 text-xs text-[#DC2626] hover:bg-rose-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:h-8"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除模板
              </button>
              <button
                type="button"
                disabled={!canSave || savingTpl || dispatching}
                title={!tplDraft.name.trim() ? '请输入模板名称' : !weightValidation.ok ? weightValidation.message : undefined}
                onClick={handleSaveBuilder}
                className="oa-btn-brand ml-auto h-9 shrink-0 whitespace-nowrap px-3.5 text-xs active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:ml-0 sm:h-8"
              >
                {savingTpl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {savingTpl ? '保存中...' : '保存模板'}
              </button>
            </div>
          )}

          {activeTab === 'library' && (
            <button
              type="button"
              disabled={!canManage}
              onClick={openCreateMetricModal}
              className="oa-btn-brand h-9 shrink-0 text-xs sm:h-8"
            >
              <Plus className="h-3.5 w-3.5" />
              新增自定义指标
            </button>
          )}
        </div>
      </FilterToolbar>

      {/* 视图 0：多岗位初/中/高级考核与自定义 KPI 指标库 */}
      {activeTab === 'graded' && (
        <div className="pt-2 pb-6">
          <GradedKpiPanel />
        </div>
      )}

      {/* 视图 1：行为自动取数考核台 */}
      <AnimatePresence mode="wait">
      {activeTab === 'execute' && !hasResults && (
        <motion.div
          key="kpi-exec-empty"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          {remote && !current && activeEvalTemplate && effectiveSelectedEmpId ? (
            <DataTableCard className="max-sm:mx-3">
              <div className="space-y-3 p-4 sm:p-5" aria-busy="true">
                <div className="flex items-center gap-4">
                  <div className="h-14 w-14 animate-pulse rounded-full bg-slate-200/80" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-48 animate-pulse rounded bg-slate-200/80" />
                    <div className="h-2.5 w-full animate-pulse rounded-full bg-slate-100" />
                  </div>
                </div>
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="flex items-center justify-between gap-4 border-t border-[#EDF2F7] pt-3">
                    <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
                    <div className="h-4 w-16 animate-pulse rounded bg-slate-100" />
                    <div className="h-6 w-20 animate-pulse rounded-lg bg-slate-100" />
                  </div>
                ))}
              </div>
            </DataTableCard>
          ) : (
            <EmptyState
              title={current?.failed ? '考核记录加载失败' : '本周期暂无考核记录'}
              action={current?.failed && (
                <button type="button" className="oa-btn-ghost" onClick={() => setEvalRefreshNonce((n) => n + 1)}>
                  重试
                </button>
              )}
            />
          )}
        </motion.div>
      )}
      {activeTab === 'execute' && hasResults && (
        <motion.div
          key="kpi-exec-table"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
        <DataTableCard className="max-sm:mx-3">
          <div className="border-b border-[#EDF2F7] px-3.5 py-3.5 sm:px-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
              <div className="flex shrink-0 items-center gap-3 rounded-xl border border-[#DCE3EE] bg-[#FAFBFD] px-3.5 py-2">
                <RingGauge
                  value={Math.min(100, finalScore)}
                  size={52}
                  strokeWidth={5}
                  color={finalGradeBand.color || (finalScore >= 90 ? '#0F8A5F' : '#2356D8')}
                  label={finalScore.toFixed(0)}
                />
                <div className="text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                    <span>{effectiveSelectedEmp}</span>
                    <span
                      style={{
                        color: finalGradeBand.color,
                        backgroundColor: `${finalGradeBand.color}18`,
                        borderColor: `${finalGradeBand.color}45`,
                      }}
                      className="inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-bold leading-none"
                    >
                      {finalGradeBand.grade} 级
                    </span>
                  </div>
                  <div className="tabular-nums text-[10.5px] text-slate-500">
                    原始 {autoScore.toFixed(1)} 分
                    {isCalibrated ? ` · 校准 ${finalScore.toFixed(1)} 分` : ''}
                  </div>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-800">{activeEvalTemplate?.name}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                      <Lock className="h-3 w-3" />
                      个人实绩取数
                    </span>
                    {latestAuditLog && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-amber-200">
                        <History className="h-3 w-3" />
                        已校准：{latestAuditLog.note}
                      </span>
                    )}
                  </div>
                  <span className="font-bold tabular-nums text-[#2356D8]">
                    加权达成 {avgRate.toFixed(1)}%
                  </span>
                </div>
                <CategoryBar
                  height={8}
                  segments={evalRows.map((r, i) => ({
                    label: r.def.name,
                    value: Number(r.score.toFixed(1)),
                    displayValue: `${r.score.toFixed(1)}分`,
                    color: ['#2356D8', '#0F8A5F', '#D97706', '#0E7490', '#4338CA'][i % 5],
                  }))}
                />
              </div>
            </div>

            {/* KPI 评级色带与基线归零规则条 */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-400">评级标准</span>
                {[...kpiRules.gradeBands]
                  .sort((a, b) => b.minScore - a.minScore)
                  .map((band) => {
                    const isCurrent = band.grade === finalGradeBand.grade;
                    return (
                      <span
                        key={band.grade}
                        style={
                          isCurrent
                            ? {
                                color: band.color,
                                backgroundColor: `${band.color}16`,
                                borderColor: `${band.color}55`,
                              }
                            : undefined
                        }
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 tabular-nums transition ${
                          isCurrent
                            ? 'font-bold'
                            : 'border-[#E2E8F0] bg-[#FAFBFD] font-medium text-slate-500'
                        }`}
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: band.color }}
                        />
                        <span>{band.grade}</span>
                        <span className="font-mono text-[10px] opacity-80">
                          {band.minScore > 0 ? `≥${band.minScore}` : '<60'}
                        </span>
                      </span>
                    );
                  })}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-slate-500">
                {kpiRules.enforceBaselineFloor && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    低于基线单项归零
                  </span>
                )}
                <span>超额上限 {kpiRules.maxUncappedRatePct}%</span>
              </div>
            </div>
          </div>

          {/* 手机端 KPI 考核协议卡片流 (<768px) */}
          <div className="divide-y divide-[#EDF2F7] md:hidden">
            {evalRows.map((row) => {
              const belowBaseline =
                kpiRules.enforceBaselineFloor && row.item.baseline > 0 && row.actual < row.item.baseline;
              return (
              <div key={row.def.code} className="space-y-2.5 px-3.5 py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-bold text-slate-900">{row.def.name}</span>
                      <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                        {row.def.category}
                      </span>
                      {row.item.capped && (
                        <span className="rounded bg-amber-50 px-1 py-0.5 text-[9.5px] font-medium text-[#B45309]">
                          封顶
                        </span>
                      )}
                      {belowBaseline && (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                          未达基线归零
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-[#1D46B8]">
                      <Zap className="h-3 w-3 shrink-0" />
                      <span className="truncate">{row.def.behaviorSourceLabel}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className={`text-base font-bold leading-none ${belowBaseline ? 'text-[#DC2626]' : 'text-[#2356D8]'}`}>
                      {row.score.toFixed(1)}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">得分</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 items-center gap-1.5 border-t border-[#EDF2F7] pt-2.5 tabular-nums">
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400">权重</div>
                    <div className="mt-0.5 text-xs font-bold text-slate-800">{row.item.weight}%</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400">基线 / 目标</div>
                    <div className="mt-0.5 truncate text-xs font-semibold text-slate-800">
                      {row.item.baseline} / {row.item.target}
                      {row.def.unit}
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`查看${row.def.name}实绩明细，${row.actual}${row.def.unit}`}
                      onClick={() => openEvidenceDrawer(row)}
                      className="inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 text-xs font-bold tabular-nums text-[#1D46B8] transition active:scale-95"
                    >
                      <Lock className="h-2.5 w-2.5 shrink-0 opacity-75" />
                      <span>
                        {row.actual}
                        {row.def.unit}
                      </span>
                      <Eye className="h-3 w-3 shrink-0" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <ProgressBar
                    value={Math.min(100, row.rawRate)}
                    showLabel={false}
                    widthClass="flex-1"
                    tone={belowBaseline ? 'rose' : row.rawRate >= 100 ? 'emerald' : row.rawRate >= 80 ? 'brand' : 'amber'}
                  />
                  <span
                    className={`shrink-0 text-xs font-bold tabular-nums ${
                      belowBaseline ? 'text-[#DC2626]' : row.rawRate >= 100 ? 'text-[#0F8A5F]' : 'text-slate-700'
                    }`}
                  >
                    {row.rawRate.toFixed(1)}%
                  </span>
                </div>
              </div>
              );
            })}
            <div className="flex items-center justify-between gap-2 bg-[#F6F8FB] px-3.5 py-3 text-xs font-bold tabular-nums text-slate-900">
              <span>考核汇总 · {evalRows.length} 项（权重 {totalWeight}%）</span>
              <span className="inline-flex items-center gap-1.5 text-sm text-[#2356D8]">
                <span>{finalScore.toFixed(1)} 分</span>
                <span
                  style={{
                    color: finalGradeBand.color,
                    backgroundColor: `${finalGradeBand.color}18`,
                    borderColor: `${finalGradeBand.color}45`,
                  }}
                  className="rounded-full border px-2 py-0.5 text-[10.5px] font-bold"
                >
                  {finalGradeBand.grade}
                </span>
              </span>
            </div>
          </div>

          {/* 平板与桌面端表格 (>=768px) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="oa-table w-full min-w-[660px] text-xs">
              <thead>
                <tr>
                  <th className="pl-4 pr-2 py-2.5">KPI 指标与取数来源</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right">权重</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right">基线 / 目标</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right">行为实绩</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right">达成率</th>
                  <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">得分</th>
                </tr>
              </thead>
              <tbody>
                {evalRows.map((row) => {
                  const belowBaseline =
                    kpiRules.enforceBaselineFloor && row.item.baseline > 0 && row.actual < row.item.baseline;
                  return (
                  <tr key={row.def.code} className="oa-row">
                    <td className="max-w-[300px] pl-4 pr-2 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{row.def.name}</span>
                        <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          {row.def.category}
                        </span>
                        {row.item.capped && (
                          <span className="rounded bg-amber-50 px-1 py-0.5 text-[9.5px] font-medium text-[#B45309]">
                            封顶
                          </span>
                        )}
                        {belowBaseline && (
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                            未达基线归零
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-[#1D46B8]">
                        <Zap className="h-3 w-3 shrink-0" />
                        <span className="truncate">{row.def.behaviorSourceLabel}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums text-slate-700">
                      {row.item.weight}%
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-slate-600">
                      <span className={belowBaseline ? 'font-semibold text-[#DC2626]' : 'text-slate-400'}>
                        {row.item.baseline}
                        {row.def.unit === '%' ? '%' : ''}
                      </span>{' '}
                      /{' '}
                      <strong className="text-slate-900">
                        {row.item.target}
                        {row.def.unit}
                      </strong>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => openEvidenceDrawer(row)}
                        title="查看行为实绩原始明细"
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 font-bold tabular-nums text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white active:scale-[0.98]"
                      >
                        <Lock className="h-2.5 w-2.5 shrink-0 opacity-75" />
                        <span>
                          {row.actual}
                          {row.def.unit}
                        </span>
                        <Eye className="h-3 w-3 shrink-0" />
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <ProgressBar
                          value={Math.min(100, row.rawRate)}
                          showLabel={false}
                          widthClass="w-12"
                          tone={belowBaseline ? 'rose' : row.rawRate >= 100 ? 'emerald' : row.rawRate >= 80 ? 'brand' : 'amber'}
                        />
                        <span
                          className={`w-12 text-right font-semibold tabular-nums ${
                            belowBaseline ? 'text-[#DC2626]' : row.rawRate >= 100 ? 'text-[#0F8A5F]' : 'text-slate-700'
                          }`}
                        >
                          {row.rawRate.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td
                      className={`whitespace-nowrap pl-2 pr-4 py-2.5 text-right text-sm font-bold tabular-nums ${
                        belowBaseline ? 'text-[#DC2626]' : 'text-[#2356D8]'
                      }`}
                    >
                      {row.score.toFixed(1)}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#DCE3EE] bg-[#F6F8FB]">
                  <td className="pl-4 pr-2 py-3 font-bold text-slate-900">
                    考核汇总 · {evalRows.length} 项
                  </td>
                  <td className="px-2.5 py-3 text-right font-bold tabular-nums text-slate-900">
                    {totalWeight}%
                  </td>
                  <td colSpan={3} className="px-2.5 py-3 text-right text-[11px] text-slate-500">
                    {isCalibrated
                      ? `系统得分 ${autoScore.toFixed(1)} 分 · 主管校准终评 ${finalScore.toFixed(1)} 分`
                      : '点击实绩数字查看原始明细'}
                  </td>
                  <td className="whitespace-nowrap pl-2 pr-4 py-3 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                    <span className="inline-flex items-center gap-1.5">
                      <span>{finalScore.toFixed(1)} 分</span>
                      <span
                        style={{
                          color: finalGradeBand.color,
                          backgroundColor: `${finalGradeBand.color}18`,
                          borderColor: `${finalGradeBand.color}45`,
                        }}
                        className="rounded-full border px-2 py-0.5 text-[10.5px] font-bold leading-none"
                      >
                        {finalGradeBand.grade}
                      </span>
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </DataTableCard>
        </motion.div>
      )}

      {/* 视图 2：考核模板配置 */}
      {activeTab === 'builder' && (
        <motion.div
          key="kpi-builder"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="grid grid-cols-1 gap-4 px-3 pb-6 pt-3 sm:px-4 lg:grid-cols-12 lg:px-6"
        >
          <SurfaceCard
            title="1. 选择考核指标"
            badge={`已选 ${tplDraft.items.length} 项`}
            icon={<Database className="h-3.5 w-3.5" />}
            tone="brand"
            noPadding
            className="lg:col-span-5"
          >
            <div className="flex flex-wrap gap-1.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-4">
              {(['全部', ...KPI_CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={builderCat === cat}
                  onClick={() => setBuilderCat(cat)}
                  className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium transition sm:min-h-0 ${
                    builderCat === cat
                      ? 'bg-[#2356D8] text-white'
                      : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E7EDF5]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="max-h-[500px] divide-y divide-[#EDF2F7] overflow-y-auto text-xs">
              {allMetricLibrary
                .filter((m) => builderCat === '全部' || m.category === builderCat)
                .map((m) => {
                  const picked = tplDraft.items.some((it) =>
                    isSameKpiMetricCode(it.metricCode, m.code)
                  );
                  return (
                    <button
                      key={m.code}
                      type="button"
                      aria-pressed={picked}
                      onClick={() => toggleMetricInDraft(m)}
                      className={`flex w-full items-start gap-2.5 border-l-[3px] px-4 py-3 text-left transition ${
                        picked
                          ? 'border-l-[#2356D8] bg-[#EEF3FF]/55'
                          : 'border-l-transparent bg-white hover:bg-[#FAFBFD]'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded ${
                          picked ? 'bg-[#2356D8] text-white' : 'border border-[#CBD5E1] bg-white'
                        }`}
                      >
                        {picked && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{m.name}</span>
                          <span className="shrink-0 text-[10.5px] text-slate-400">
                            {m.category}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {m.behaviorSourceLabel}
                        </div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="2. 模板指标与权重配置"
            icon={<Sliders className="h-3.5 w-3.5" />}
            tone="emerald"
            extra={
              <div className="flex items-center gap-2">
                {!weightValidation.ok && tplDraft.items.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setTplDraft((prev) => ({
                        ...prev,
                        items: normalizeWeightsTo100(prev.items),
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white"
                  >
                    <Sparkles className="h-3 w-3" />
                    自动配平
                  </button>
                )}
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ring-1 ring-inset ${
                    weightValidation.ok
                      ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                      : 'bg-rose-50 text-[#DC2626] ring-rose-200'
                  }`}
                >
                  {weightValidation.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  )}
                  总权重 {Number(weightValidation.sum.toFixed(4))}%
                  {!weightValidation.ok && weightValidation.diff === 0 && ' · ' + weightValidation.message}
                  {!weightValidation.ok && weightValidation.diff !== 0 &&
                    ` · ${weightValidation.diff > 0 ? `差 ${weightValidation.diff}%` : `超 ${Math.abs(weightValidation.diff)}%`}`}
                </span>
              </div>
            }
            className="lg:col-span-7"
          >
            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5 sm:flex-wrap sm:overflow-visible">
                <span className="shrink-0 whitespace-nowrap text-slate-500">已有模板：</span>
                {effectiveTemplates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={editingTplId === t.id}
                    onClick={() => selectTemplateForBuilder(t)}
                    className={`min-h-[32px] shrink-0 whitespace-nowrap rounded-full px-3 py-1 font-medium transition sm:min-h-0 ${
                      editingTplId === t.id
                        ? 'bg-[#2356D8] text-white'
                        : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E7EDF5]'
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-slate-500">模板名称</label>
                  <input aria-label="模板名称"
                    value={tplDraft.name}
                    onChange={(e) => setTplDraft({ ...tplDraft, name: e.target.value })}
                    className="oa-input h-9 py-1 sm:h-8"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-500">适用岗位</label>
                  <input aria-label="适用岗位"
                    value={tplDraft.targetRole}
                    onChange={(e) => setTplDraft({ ...tplDraft, targetRole: e.target.value })}
                    className="oa-input h-9 py-1 sm:h-8"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-500">考核周期</label>
                  <select aria-label="考核周期"
                    value={tplDraft.cycle}
                    onChange={(e) =>
                      setTplDraft({ ...tplDraft, cycle: e.target.value as KpiTemplateConfig['cycle'] })
                    }
                    className="oa-input h-9 py-1 sm:h-8"
                  >
                    <option value="月度">月度</option>
                    <option value="季度">季度</option>
                    <option value="年度">年度</option>
                  </select>
                </div>
              </div>

              {/* 实时 100% 权重校验进度条 */}
              <div className="rounded-xl bg-[#F8FAFC] px-3.5 py-2.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] tabular-nums">
                  <span className="font-semibold text-slate-700">
                    权重合计
                    <strong
                      className={
                        weightValidation.ok
                          ? 'text-[#0F8A5F]'
                          : weightValidation.sum > 100
                          ? 'text-[#DC2626]'
                          : 'text-[#2356D8]'
                      }
                    >
                      {Number(weightValidation.sum.toFixed(1))}%
                    </strong>{' '}
                    / 100%
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-medium ${
                        weightValidation.ok ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                      }`}
                    >
                      {weightValidation.ok
                        ? '已配平可保存'
                        : weightValidation.diff > 0
                        ? `还差 ${weightValidation.diff}%`
                        : weightValidation.diff < 0
                        ? `超出 ${Math.abs(weightValidation.diff)}%`
                        : weightValidation.message}
                    </span>
                    {!weightValidation.ok && tplDraft.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setTplDraft((prev) => ({
                            ...prev,
                            items: normalizeWeightsTo100(prev.items),
                          }))
                        }
                        className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#2356D8] hover:text-white"
                      >
                        <Sparkles className="h-3 w-3" />
                        一键配平
                      </button>
                    )}
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      weightValidation.ok
                        ? 'bg-[#0F8A5F]'
                        : weightValidation.sum > 100
                        ? 'bg-[#DC2626]'
                        : 'bg-[#2356D8]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, weightValidation.sum))}%` }}
                  />
                </div>
              </div>

              {/* 手机端单列权重组装与调序流 (<768px) */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:hidden">
                {tplDraft.items.length === 0 ? (
                  <div className="py-8 text-center text-slate-400">请先在上方勾选考核指标</div>
                ) : (
                  <div className="divide-y divide-[#EDF2F7]">
                    {tplDraft.items.map((it, idx) => {
                      const def = resolveKpiMetricDefinition(it.metricCode, allMetricLibrary);
                      if (!def) return null;
                      return (
                        <div key={it.metricCode} className="space-y-2.5 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <span className="font-bold text-slate-900">{def.name}</span>
                              <span className="ml-1 text-slate-400">({def.unit})</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                aria-label="上移指标"
                                disabled={idx === 0}
                                onClick={() => moveDraftItem(idx, -1)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] text-slate-600 disabled:opacity-35"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="下移指标"
                                disabled={idx === tplDraft.items.length - 1}
                                onClick={() => moveDraftItem(idx, 1)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] text-slate-600 disabled:opacity-35"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setTplDraft((prev) => ({
                                    ...prev,
                                    items: prev.items.filter(
                                      (x) => !isSameKpiMetricCode(x.metricCode, it.metricCode)
                                    ),
                                  }))
                                }
                                className="min-h-[32px] rounded-lg px-2 text-[11px] font-medium text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                              >
                                移除
                              </button>
                            </div>
                          </div>

                          {/* 权重步进器 + 滑块 */}
                          <div className="space-y-1.5 rounded-lg bg-[#F8FAFC] p-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-slate-600">权重占比</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label="权重减5"
                                  onClick={() =>
                                    updateDraftItem(it.metricCode, {
                                      weight: Math.max(1, it.weight - 5),
                                    })
                                  }
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3EE] bg-white text-slate-600 active:scale-95"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <input
                                  type="number"
                                  min={1}
                                  max={100}
                                  aria-label={`${def.name}权重百分比`} value={it.weight}
                                  onChange={(e) =>
                                    updateDraftItem(it.metricCode, {
                                      weight: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                    })
                                  }
                                  className="oa-input h-8 w-16 py-0 text-center font-bold tabular-nums"
                                />
                                <button
                                  type="button"
                                  aria-label="权重加5"
                                  onClick={() =>
                                    updateDraftItem(it.metricCode, {
                                      weight: Math.min(100, it.weight + 5),
                                    })
                                  }
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3EE] bg-white text-slate-600 active:scale-95"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                                <span className="text-slate-400">%</span>
                              </div>
                            </div>
                            <input
                              type="range"
                              min={1}
                              max={100}
                              aria-label={`${def.name}权重滑块`}
                              aria-valuetext={`${it.weight}%`}
                              value={Math.min(100, Math.max(1, it.weight))}
                              onChange={(e) =>
                                updateDraftItem(it.metricCode, {
                                  weight: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                                })
                              }
                              className="h-5 w-full cursor-pointer accent-[#2356D8]"
                            />
                          </div>

                          {/* 基线 / 目标 / 封顶 */}
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="mb-1 block text-[10.5px] text-slate-500">基线值</label>
                              <input
                                type="number"
                                min={0}
                                aria-label={`${def.name}基线`} value={it.baseline}
                                onChange={(e) =>
                                  updateDraftItem(it.metricCode, {
                                    baseline: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="oa-input h-9 text-right tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[10.5px] text-slate-500">目标值</label>
                              <input
                                type="number"
                                min={0}
                                aria-label={`${def.name}目标`} value={it.target}
                                onChange={(e) =>
                                  updateDraftItem(it.metricCode, {
                                    target: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="oa-input h-9 text-right tabular-nums"
                              />
                            </div>
                          </div>

                          <label className="inline-flex min-h-[30px] cursor-pointer items-center gap-2 text-[11.5px] text-slate-600">
                            <input
                              type="checkbox"
                              checked={it.capped}
                              onChange={(e) =>
                                updateDraftItem(it.metricCode, { capped: e.target.checked })
                              }
                            />
                            <span>封顶得分（超出 100% 不额外加分）</span>
                          </label>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 平板与桌面端表格 (>=768px) */}
              <div className="hidden overflow-x-auto rounded-xl border border-[#E2E8F0] md:block">
                <table className="oa-table min-w-[520px] text-xs">
                  <thead>
                    <tr>
                      <th className="pl-3 pr-2 py-2">已选指标</th>
                      <th className="px-2 py-2 text-right">权重(%)</th>
                      <th className="px-2 py-2 text-right">基线</th>
                      <th className="px-2 py-2 text-right">目标</th>
                      <th className="pl-2 pr-3 py-2 text-center">封顶 / 操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tplDraft.items.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400">
                          请选择考核指标
                        </td>
                      </tr>
                    ) : (
                      tplDraft.items.map((it) => {
                        const def = resolveKpiMetricDefinition(it.metricCode, allMetricLibrary);
                        if (!def) return null;
                        return (
                          <tr key={it.metricCode} className="oa-row">
                            <td className="pl-3 pr-2 py-2 font-semibold text-slate-900">
                              {def.name}
                              <span className="ml-1 font-normal text-slate-400">({def.unit})</span>
                            </td>
                            <td className="px-2 py-2 text-right">
                              <input
                                type="number"
                                min={1}
                                max={100}
                                aria-label={`${def.name}权重百分比`} value={it.weight}
                                onChange={(e) =>
                                  updateDraftItem(it.metricCode, {
                                    weight: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="oa-input ml-auto h-7 w-16 py-0 text-right font-bold tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2 text-right">
                              <input
                                type="number"
                                min={0}
                                aria-label={`${def.name}基线`} value={it.baseline}
                                onChange={(e) =>
                                  updateDraftItem(it.metricCode, {
                                    baseline: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="oa-input ml-auto h-7 w-16 py-0 text-right tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2 text-right">
                              <input
                                type="number"
                                min={0}
                                aria-label={`${def.name}目标`} value={it.target}
                                onChange={(e) =>
                                  updateDraftItem(it.metricCode, {
                                    target: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="oa-input ml-auto h-7 w-16 py-0 text-right tabular-nums"
                              />
                            </td>
                            <td className="pl-2 pr-3 py-2 text-center">
                              <div className="inline-flex items-center gap-2">
                                <input
                                  aria-label={`${def.name}封顶`}
                                  type="checkbox"
                                  checked={it.capped}
                                  onChange={(e) =>
                                    updateDraftItem(it.metricCode, { capped: e.target.checked })
                                  }
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTplDraft((prev) => ({
                                      ...prev,
                                      items: prev.items.filter(
                                        (x) => !isSameKpiMetricCode(x.metricCode, it.metricCode)
                                      ),
                                    }))
                                  }
                                  className="rounded px-1.5 py-0.5 text-[10.5px] text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                                >
                                  移除
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {tplDraft.items.length > 0 && (
                    <tfoot>
                      <tr className="border-t border-[#DCE3EE] bg-[#F6F8FB] font-bold">
                        <td className="pl-3 pr-2 py-2 text-slate-700">权重合计</td>
                        <td
                          className={`px-2 py-2 text-right tabular-nums ${
                            weightValidation.ok ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                          }`}
                        >
                          {weightValidation.sum}%
                        </td>
                        <td colSpan={3} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          </SurfaceCard>
        </motion.div>
      )}

      {/* 视图 3：标准 KPI 指标库 */}
      {activeTab === 'library' && (
        <motion.div
          key="kpi-library"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3 px-3 pb-6 pt-3 sm:px-4 lg:px-6"
        >
          <div className="flex flex-wrap gap-1.5 pb-0.5">
            {(['全部', ...KPI_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={libraryCat === cat}
                onClick={() => setLibraryCat(cat)}
                className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition sm:min-h-0 ${
                  libraryCat === cat
                    ? 'bg-[#2356D8] text-white'
                    : 'border border-[#DCE3EE] bg-white text-slate-600 hover:bg-[#F3F6FA]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {allMetricLibrary
              .filter((m) => libraryCat === '全部' || m.category === libraryCat)
              .map((m) => {
                const customMetric = !isBuiltinKpiMetric(m);
                return (
                <div
                  key={m.code}
                  className="rounded-xl border border-[#E2E8F0] bg-white p-4 text-xs shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                        {m.category}
                      </span>
                      {customMetric && (
                        <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                          自定义
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-[10.5px] text-slate-400">{m.code}</span>
                      {canManage && customMetric && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditMetricModal(m)}
                            title="编辑指标"
                            className="rounded-md p-1 text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMetric(m)}
                            title="删除指标"
                            className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 text-sm font-bold text-slate-900">{m.name}</div>
                  <p className="mt-1 leading-relaxed text-slate-500">{m.desc}</p>
                  <div className="mt-3 flex items-center gap-1.5 border-t border-[#EDF2F7] pt-2.5 text-[11px] font-medium text-[#0F8A5F]">
                    <Target className="h-3.5 w-3.5 shrink-0" />
                    <span>{m.behaviorSourceLabel}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-slate-500">
                    <span>建议权重 {m.defaultWeight}%</span>
                    <span>
                      基线 {m.defaultBaseline}
                      {m.unit === '%' ? '%' : ''} / 目标 {m.defaultTarget}
                      {m.unit}
                    </span>
                  </div>
                </div>
                );
              })}
          </div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* 右侧实绩明细抽屉：展示行为实绩原始明细与主管校准 */}
      <Drawer
        open={Boolean(drillMetric)}
        onClose={() => {
          if (savingCalib) return;
          evidenceRequest.current?.abort();
          setDrillMetric(null);
          setCalibScoreDraft('');
          setCalibNoteDraft('');
        }}
        title={drillMetric ? `${drillMetric.def.name} · 行为实绩原始明细` : ''}
        subtitle={
          drillMetric
            ? `${effectiveSelectedEmp} · 系统实绩 ${drillMetric.actual}${drillMetric.def.unit}`
            : ''
        }
        badge={
          drillMetric ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#1D46B8]">
              <Lock className="h-3 w-3" />
              {drillMetric.actual}
              {drillMetric.def.unit}
            </span>
          ) : undefined
        }
        tone="brand"
        widthClass="max-w-xl"
      >
        {drillMetric && (
          <div className="space-y-4 text-xs">
            <DrawerSection>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-4">
                  <RingGauge
                    value={Math.min(100, drillMetric.rawRate)}
                    size={64}
                    strokeWidth={6}
                    color={drillMetric.rawRate >= 100 ? '#0F8A5F' : '#2356D8'}
                    label={`${drillMetric.rawRate.toFixed(1)}%`}
                    subLabel="达成"
                  />
                  <div>
                    <div className="inline-flex items-center gap-1 font-semibold text-[#1D46B8]">
                      <Lock className="h-3.5 w-3.5" />
                      <span>个人实绩取数</span>
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-slate-500">
                      {drillMetric.def.behaviorSourceLabel}
                    </div>
                  </div>
                </div>
                <DrawerKvGrid
                  cols={2}
                  className="flex-1"
                  items={[
                    { label: '被考核人', value: effectiveSelectedEmp },
                    {
                      label: '系统实绩 / 目标',
                      value: (
                        <span className="tabular-nums text-[#2356D8]">
                          {drillMetric.actual} / {drillMetric.target}
                          {drillMetric.def.unit}
                        </span>
                      ),
                    },
                    {
                      label: '当前达成率',
                      value: (
                        <span className="font-bold tabular-nums text-slate-900">
                          {drillMetric.rawRate.toFixed(1)}%
                        </span>
                      ),
                    },
                    {
                      label: '核算得分',
                      value: (
                        <span className="inline-flex flex-wrap items-baseline gap-x-0.5 font-bold tabular-nums text-[#0F8A5F]">
                          <span className="whitespace-nowrap">
                            {drillMetric.score.toFixed(1)} 分
                          </span>
                          <span className="whitespace-nowrap">
                            （权重 {drillMetric.item.weight}%）
                          </span>
                        </span>
                      ),
                    },
                  ]}
                />
              </div>
            </DrawerSection>

            <DrawerSection
              title="行为实绩原始明细"
              icon={<Database className="h-3.5 w-3.5" />}
              tone="emerald"
              noPadding
              badge={
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                  {drillMetric.evidences.length} 条
                </span>
              }
            >
              {drillMetric.loading ? (
                <div className="divide-y divide-[#EDF2F7] px-4" aria-busy="true">
                  {[0, 1, 2].map((idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3.5 w-3/5 animate-pulse rounded bg-slate-200/80" />
                        <div className="h-3 w-24 animate-pulse rounded bg-slate-100" />
                      </div>
                      <div className="h-6 w-16 animate-pulse rounded-lg bg-slate-100" />
                    </div>
                  ))}
                </div>
              ) : drillMetric.failed ? (
                <div role="alert" className="px-4 py-8 text-center text-slate-600">
                  <span>实绩明细加载失败</span>
                  <button
                    className="oa-btn-ghost ml-2" type="button"
                    onClick={() => {
                      const row = evalRows.find((item) => item.evaluationId === drillMetric.evaluationId);
                      if (row) void openEvidenceDrawer(row);
                    }}
                  >重试</button>
                </div>
              ) : drillMetric.evidences.length === 0 ? (
                <div className="px-4 py-8 text-center text-slate-400">
                  本周期暂无对应的业务单据记录
                </div>
              ) : (
                <div className="divide-y divide-[#EDF2F7]">
                  {drillMetric.evidences.map((ev) => (
                    <div
                      key={ev.source + '/' + ev.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#FAFBFD]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <StatusBadge value={ev.source} />
                          <span className="break-all font-semibold text-slate-900">
                            {ev.docCode && !ev.title.includes(ev.docCode)
                              ? `${ev.docCode} · ${ev.title}`
                              : ev.title}
                          </span>
                        </div>
                        <div className="mt-1 tabular-nums text-[11px] text-slate-400">
                          {ev.date}
                        </div>
                      </div>
                      <span className="shrink-0 whitespace-nowrap rounded-lg bg-[#EEF3FF] px-2.5 py-1 font-bold tabular-nums text-[#2356D8]">
                        {ev.metricValue}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </DrawerSection>

            {canCalibrate && renderCalibrationBox()}
          </div>
        )}
      </Drawer>

      {/* 主管直接校准抽屉 */}
      <Drawer
        open={calibDrawerOpen}
        onClose={() => {
          if (savingCalib) return;
          setCalibDrawerOpen(false);
          setCalibScoreDraft('');
          setCalibNoteDraft('');
        }}
        title={`主管绩效校准 · ${effectiveSelectedEmp}`}
        subtitle={`${activeEvalTemplate?.name || ''} · 原始分 ${autoScore.toFixed(1)} 分`}
        tone="amber"
        widthClass="max-w-xl"
      >
        <div className="space-y-4 text-xs">{renderCalibrationBox()}</div>
      </Drawer>

      {/* 新增 / 编辑自定义 KPI 指标弹窗 */}
      <Modal
        open={addMetricOpen}
        onClose={() => !creatingMetric && setAddMetricOpen(false)}
        title={editingMetricCode ? '编辑自定义 KPI 指标' : '新增自定义 KPI 指标'}
        icon={<Database className="h-4 w-4" />}
        maxWidthClass="max-w-md"
        footer={
          <button
            type="button"
            disabled={creatingMetric}
            onClick={handleSaveCustomMetric}
            className="oa-btn-brand text-xs disabled:opacity-60"
          >
            {creatingMetric ? '保存中...' : editingMetricCode ? '保存修改' : '加入指标库'}
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">指标名称</label>
            <input aria-label="指标名称"
              value={newMetricName}
              onChange={(e) => setNewMetricName(e.target.value)}
              placeholder="例如：大客户高层联合拜访次数"
              className="oa-input"
            />
          </div>
          {remote && (
            <label className="block">
              <span className="mb-1 block font-medium text-slate-600">取数来源</span>
              <select className="oa-input" value={metricSource.table}
                onChange={(e) => setMetricSource(customMetricSources[e.target.selectedIndex])}>
                {customMetricSources.map(s => <option key={s.table} value={s.table}>{s.label}</option>)}
              </select>
            </label>
          )}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">分类</label>
              <select aria-label="分类"
                value={newMetricCat}
                onChange={(e) => setNewMetricCat(e.target.value as KpiCategory)}
                className="oa-input h-9 sm:h-8"
              >
                {KPI_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">单位</label>
              <input aria-label="单位"
                readOnly={remote}
                value={remote ? metricSource.unit : newMetricUnit}
                onChange={(e) => setNewMetricUnit(e.target.value)}
                className="oa-input h-9 sm:h-8"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">默认目标值</label>
              <input aria-label="默认目标值"
                type="number"
                min={1}
                value={newMetricTarget}
                onChange={(e) => setNewMetricTarget(Math.max(1, Number(e.target.value) || 1))}
                className="oa-input h-9 text-right tabular-nums sm:h-8"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">统计口径说明</label>
            <textarea aria-label="统计口径说明"
              rows={2}
              value={newMetricDesc}
              onChange={(e) => setNewMetricDesc(e.target.value)}
              placeholder="填写指标统计口径"
              className="oa-input"
            />
          </div>
        </div>
      </Modal>

      {/* 删除自定义指标确认弹窗 */}
      <Modal
        open={Boolean(confirmDeleteMetric)}
        onClose={() => !deletingMetric && setConfirmDeleteMetric(null)}
        title="确认删除自定义指标"
        icon={<Trash2 className="h-4 w-4" />}
        maxWidthClass="max-w-sm"
        footer={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deletingMetric}
              onClick={() => setConfirmDeleteMetric(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={deletingMetric}
              onClick={() => void handleConfirmDeleteMetric()}
              className="rounded-lg bg-[#DC2626] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
            >
              {deletingMetric ? '删除中...' : '确认删除'}
            </button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          确定删除自定义指标「<strong className="text-slate-900">{confirmDeleteMetric?.name}</strong>」？删除后将从指标库移除。
        </p>
      </Modal>

      {/* 删除考核模板确认弹窗 */}
      <Modal
        open={Boolean(confirmDeleteTpl)}
        onClose={() => !deletingTpl && setConfirmDeleteTpl(null)}
        title="确认删除考核模板"
        icon={<Trash2 className="h-4 w-4" />}
        maxWidthClass="max-w-sm"
        footer={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deletingTpl}
              onClick={() => setConfirmDeleteTpl(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={deletingTpl}
              onClick={() => void handleConfirmDeleteTemplate()}
              className="rounded-lg bg-[#DC2626] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
            >
              {deletingTpl ? '删除中...' : '确认删除'}
            </button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          确定删除考核模板「<strong className="text-slate-900">{confirmDeleteTpl?.name}</strong>」？此操作不可撤销。
        </p>
      </Modal>
    </PageShell>
  );
};
