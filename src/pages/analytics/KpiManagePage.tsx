import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Database,
  Eye,
  History,
  Lock,
  Plus,
  Save,
  Sliders,
  Sparkles,
  Target,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { CategoryBar, RingGauge } from '@/components/ui/DataVizKit';
import {
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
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
  calibrateKpiScore,
  computeKpiEvidence,
  createKpiMetric,
  dispatchKpiTemplate,
  getKpiEvidenceRecords,
  isSameKpiMetricCode,
  listKpiEvaluations,
  listKpiMetrics,
  listKpiTemplates,
  normalizeWeightsTo100,
  readKpiCalibrationAudits,
  resolveKpiMetricDefinition,
  saveKpiTemplate as saveKpiTemplateApi,
  validateKpiTemplateWeights,
  type KpiCalibrationAuditLog,
  type KpiEvalMetricRow,
  type KpiEvidenceContext,
  type KpiEvidenceRecord,
} from '@/services/api/analyticsKpi.api';
import { API_MODE } from '@/services/http';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { KpiTemplateConfig, KpiTemplateItem } from '@/types/oa';

interface KpiManagePageProps {
  defaultTab?: 'library' | 'builder' | 'execute';
}

const EVAL_EMPLOYEES = [
  { name: '陈志远', role: '销售总监 / 销售一部' },
  { name: '王海洋', role: '大客户销售 / 销售一部' },
  { name: '方明', role: '大客户销售 / 销售一部' },
  { name: '李嘉豪', role: '售前架构师 / 技术售前部' },
  { name: '赵建国', role: '交付经理 / 工程交付部' },
  { name: '何志伟', role: '售后与 MSP 工程师 / 技服部' },
  { name: '吴思琪', role: '客户经营主管 / 经营部' },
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

  const [remoteMetrics, setRemoteMetrics] = useState<KpiMetricDefinition[] | null>(null);
  const [remoteTemplates, setRemoteTemplates] = useState<KpiTemplateConfig[] | null>(null);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ac = new AbortController();
    Promise.all([
      listKpiMetrics({}, customKpiMetrics, ac.signal),
      listKpiTemplates(kpiTemplates, ac.signal),
    ])
      .then(([mRes, tRes]) => {
        if (mRes.source === 'remote') setRemoteMetrics(mRes.data);
        if (tRes.source === 'remote') setRemoteTemplates(tRes.data);
      })
      .catch(() => {});
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allMetricLibrary = useMemo(
    () => remoteMetrics ?? [...KPI_METRIC_LIBRARY, ...customKpiMetrics],
    [remoteMetrics, customKpiMetrics]
  );

  const effectiveTemplates = useMemo(
    () => remoteTemplates ?? kpiTemplates,
    [remoteTemplates, kpiTemplates]
  );

  const visibleEvalEmployees = useMemo(() => {
    const allowed = EVAL_EMPLOYEES.filter((e) => canViewRecord({ owner: e.name, dept: e.role }));
    if (allowed.length > 0) return allowed;
    return [
      {
        name: user?.name || '王海洋',
        role: `${user?.role || '销售'} / ${user?.department || '销售部'}`,
      },
    ];
  }, [canViewRecord, user?.department, user?.name, user?.role]);

  const [activeTab, setActiveTab] = useState<'library' | 'builder' | 'execute'>(defaultTab);
  const [libraryCat, setLibraryCat] = useState<string>('全部');
  const [builderCat, setBuilderCat] = useState<string>('全部');

  // 新增自定义指标弹窗
  const [addMetricOpen, setAddMetricOpen] = useState(false);
  const [newMetricName, setNewMetricName] = useState('');
  const [newMetricCat, setNewMetricCat] = useState<KpiCategory>('过程行为类');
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
          items: KPI_METRIC_LIBRARY.slice(0, 4).map((m) => ({
            metricCode: m.code,
            weight: m.defaultWeight,
            baseline: m.defaultBaseline,
            target: m.defaultTarget,
            capped: m.defaultCapped,
          })),
          updatedAt: '2026-12-26',
        }
  );
  const [savingTpl, setSavingTpl] = useState(false);

  // 自动取数考核台状态
  const [selectedEmp, setSelectedEmp] = useState(visibleEvalEmployees[0].name);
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
  } | null>(null);
  const [calibDrawerOpen, setCalibDrawerOpen] = useState(false);
  const [calibScoreDraft, setCalibScoreDraft] = useState('');
  const [calibNoteDraft, setCalibNoteDraft] = useState('');
  const [calibError, setCalibError] = useState('');
  const [savingCalib, setSavingCalib] = useState(false);
  const [auditLogs, setAuditLogs] = useState<KpiCalibrationAuditLog[]>(() => readKpiCalibrationAudits());

  const effectiveSelectedEmp = visibleEvalEmployees.some((e) => e.name === selectedEmp)
    ? selectedEmp
    : visibleEvalEmployees[0].name;

  const activeEvalTemplate = useMemo(
    () => effectiveTemplates.find((t) => t.id === evalTemplateId) || effectiveTemplates[0] || null,
    [effectiveTemplates, evalTemplateId]
  );

  const salesContracts = getVisibleHubRows('salesContracts');
  const priceApprovals = getVisibleHubRows('priceApproval');
  const deliveries = getVisibleHubRows('projectDelivery');
  const serviceTickets = getVisibleHubRows('serviceManage');
  const renewals = getVisibleHubRows('renewProject');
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

  const [remoteEvalRows, setRemoteEvalRows] = useState<KpiEvalMetricRow[] | null>(null);

  const localEvalRows: KpiEvalMetricRow[] = useMemo(() => {
    if (!activeEvalTemplate) return [];
    return activeEvalTemplate.items
      .map((item) => {
        const def = resolveKpiMetricDefinition(item.metricCode, allMetricLibrary);
        if (!def) return null;
        const { actual, evidences } = computeKpiEvidence(effectiveSelectedEmp, def, evidenceCtx);
        const { rawRate, effectiveRate, score } = computeKpiItemScore({
          actual,
          target: item.target,
          weight: item.weight,
          capped: item.capped,
        });
        return { item, def, actual, evidences, rawRate, effectiveRate, score };
      })
      .filter((x): x is KpiEvalMetricRow => Boolean(x));
  }, [activeEvalTemplate, allMetricLibrary, effectiveSelectedEmp, evidenceCtx]);

  useEffect(() => {
    if (API_MODE !== 'remote' || !activeEvalTemplate) {
      setRemoteEvalRows(null);
      return;
    }
    const ac = new AbortController();
    listKpiEvaluations(
      {
        empName: effectiveSelectedEmp,
        template: activeEvalTemplate,
        period: '2026 Q4',
        allMetrics: allMetricLibrary,
        dispatches: kpiDispatches,
      },
      evidenceCtx,
      ac.signal
    )
      .then((res) => {
        if (res.source === 'remote') {
          setRemoteEvalRows(res.data.rows);
          if (res.data.calibrationLogs.length > 0) {
            setAuditLogs(res.data.calibrationLogs);
          }
        }
      })
      .catch(() => {});
    return () => ac.abort();
  }, [activeEvalTemplate, allMetricLibrary, effectiveSelectedEmp, evidenceCtx, kpiDispatches]);

  const evalRows = remoteEvalRows ?? localEvalRows;

  const currentEmpDispatch = useMemo(
    () =>
      kpiDispatches.find(
        (d) => d.empName === effectiveSelectedEmp && d.templateId === activeEvalTemplate?.id
      ) || null,
    [activeEvalTemplate?.id, effectiveSelectedEmp, kpiDispatches]
  );

  const currentAuditLogs = useMemo(
    () =>
      auditLogs.filter(
        (log) =>
          log.empName === effectiveSelectedEmp &&
          (!activeEvalTemplate || log.templateId === activeEvalTemplate.id)
      ),
    [activeEvalTemplate, auditLogs, effectiveSelectedEmp]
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
    setTplDraft({ ...tpl, items: tpl.items.map((it) => ({ ...it })) });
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

  const weightValidation = useMemo(
    () => validateKpiTemplateWeights(tplDraft.items),
    [tplDraft.items]
  );

  const handleSaveBuilder = async () => {
    if (!weightValidation.ok) {
      pushToast(weightValidation.message || '模板指标权重之和必须严格等于 100%', 'error');
      return;
    }
    setSavingTpl(true);
    try {
      const res = await saveKpiTemplateApi(tplDraft);
      saveKpiTemplate(res.data);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '模板保存失败', 'error');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleBatchDispatch = async () => {
    if (!weightValidation.ok) {
      pushToast('请先将模板权重调整至 100% 再派发', 'warning');
      return;
    }
    const empNames = visibleEvalEmployees.map((e) => e.name);
    await dispatchKpiTemplate({
      templateId: tplDraft.id,
      templateName: tplDraft.name,
      cycle: tplDraft.cycle,
      empNames,
      period: '2026 Q4',
    });
    dispatchKpiEvaluations(tplDraft.id, empNames, '2026 Q4');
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
    if (API_MODE === 'remote') {
      try {
        const res = await getKpiEvidenceRecords(
          {
            evaluationId: row.evaluationId,
            empName: effectiveSelectedEmp,
            metric: row.def,
            period: '2026 Q4',
          },
          evidenceCtx
        );
        setDrillMetric((prev) => {
          if (!prev || prev.def.code !== row.def.code) return prev;
          const nextActual = row.evaluationId ? res.data.actual : prev.actual;
          const nextCalc = computeKpiItemScore({
            actual: nextActual,
            target: prev.target,
            weight: prev.item.weight,
            capped: prev.item.capped,
          });
          return {
            ...prev,
            actual: nextActual,
            rawRate: row.evaluationId ? nextCalc.rawRate : prev.rawRate,
            score: row.evaluationId ? nextCalc.score : prev.score,
            evidences: res.data.evidences.length > 0 ? res.data.evidences : prev.evidences,
            loading: false,
          };
        });
      } catch {
        setDrillMetric((prev) => (prev ? { ...prev, loading: false } : prev));
      }
    }
  };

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
    if (!activeEvalTemplate) return;

    setCalibError('');
    setSavingCalib(true);
    try {
      const evalId = currentEmpDispatch?.id || `eval-${activeEvalTemplate.id}-${effectiveSelectedEmp}`;
      const res = await calibrateKpiScore({
        evaluationId: evalId,
        empName: effectiveSelectedEmp,
        templateId: activeEvalTemplate.id,
        templateName: activeEvalTemplate.name,
        period: '2026 Q4',
        autoScore,
        calibratedScore: scoreVal,
        note: noteText,
        calibratorName: user?.name || '主管',
      });

      setAuditLogs((prev) => [res.data, ...prev]);

      if (currentEmpDispatch) {
        calibrateKpiEvaluation(currentEmpDispatch.id, scoreVal, noteText);
      } else {
        dispatchKpiEvaluations(activeEvalTemplate.id, [effectiveSelectedEmp], '2026 Q4');
        pushToast(`已保存 ${effectiveSelectedEmp} 主管校准终评 ${scoreVal.toFixed(1)} 分`, 'success');
      }

      setCalibScoreDraft('');
      setCalibNoteDraft('');
    } catch (err) {
      setCalibError(err instanceof Error ? err.message : '校准提交失败');
    } finally {
      setSavingCalib(false);
    }
  };

  const handleCreateCustomMetric = async () => {
    if (!newMetricName.trim() || creatingMetric) {
      pushToast('请填写指标名称', 'warning');
      return;
    }
    setCreatingMetric(true);
    try {
      const res = await createKpiMetric({
        name: newMetricName,
        category: newMetricCat,
        unit: newMetricUnit,
        defaultTarget: newMetricTarget,
        desc: newMetricDesc,
      });
      addCustomKpiMetric(res.data);
      setNewMetricName('');
      setNewMetricDesc('');
      setAddMetricOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '新增指标失败', 'error');
    } finally {
      setCreatingMetric(false);
    }
  };

  const canSubmitCalib =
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
              className="oa-input h-8 py-1 text-right tabular-nums"
            />
          </div>
          <div className="sm:col-span-5">
            <input
              value={calibNoteDraft}
              onChange={(e) => {
                setCalibNoteDraft(e.target.value);
                if (calibError) setCalibError('');
              }}
              placeholder="填写校准说明"
              className="oa-input h-8 py-1"
            />
          </div>
          <button
            type="button"
            disabled={!canSubmitCalib}
            onClick={handleSubmitCalibration}
            className="oa-btn-brand h-8 justify-center disabled:cursor-not-allowed disabled:opacity-45 sm:col-span-3"
          >
            {savingCalib ? '提交中...' : '确认校准'}
          </button>
        </div>

        {calibError && (
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#DC2626]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{calibError}</span>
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
                      {log.calibratorName} · {log.calibratedAt}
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

  return (
    <PageShell>
      {/* 顶部三联 KPI 指标带 */}
      <MetricBand cols={3}>
        <MetricTile
          label="标准 KPI 指标库"
          value={allMetricLibrary.length}
          unit={`项 · 自定义 ${customKpiMetrics.length} 项`}
          icon={<Database className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label={`${effectiveSelectedEmp} 考核终评得分`}
          value={finalScore.toFixed(1)}
          unit={isCalibrated ? `分 · 原始 ${autoScore.toFixed(1)} 分已校准` : '分 · 个人实绩取数'}
          icon={<Award className="h-3.5 w-3.5" />}
          tone="emerald"
          highlight
        />
        <MetricTile
          label="加权达成率 / 模板"
          value={`${avgRate.toFixed(1)}%`}
          unit={`${effectiveTemplates.length} 套模板 · 已派发 ${kpiDispatches.length} 人次`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={Math.min(100, avgRate)}
        />
      </MetricBand>

      {/* 单行切换与操作工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedTabs
          layoutId="kpi-main-tabs"
          value={activeTab}
          onChange={(v) => setActiveTab(v as typeof activeTab)}
          options={[
            { value: 'execute', label: '绩效考核台' },
            { value: 'builder', label: '考核模板配置' },
            { value: 'library', label: `指标库 (${allMetricLibrary.length})` },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'execute' && (
            <>
              <select
                value={effectiveSelectedEmp}
                onChange={(e) => setSelectedEmp(e.target.value)}
                className="oa-input h-8 min-w-[168px] w-auto py-1 text-xs"
              >
                {visibleEvalEmployees.map((e) => (
                  <option key={e.name} value={e.name}>
                    {e.name} · {e.role.split(' / ')[0]}
                  </option>
                ))}
              </select>
              <select
                value={evalTemplateId}
                onChange={(e) => setEvalTemplateId(e.target.value)}
                className="oa-input h-8 min-w-[260px] w-auto max-w-[340px] py-1 text-xs"
              >
                {effectiveTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setCalibError('');
                  setCalibDrawerOpen(true);
                }}
                className="oa-btn-ghost h-8 shrink-0 text-xs"
              >
                <Award className="h-3.5 w-3.5" />
                主管校准
              </button>
              <button
                type="button"
                onClick={() => {
                  const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_kpi') || WORKFLOW_TEMPLATES[0];
                  openStartWorkflow(tpl, {
                    title: `${effectiveSelectedEmp} 2026 Q4 绩效考核确认单（${finalScore.toFixed(1)}分）`,
                    remark: `模板：${activeEvalTemplate?.name} · 原始 ${autoScore.toFixed(1)} 分 / 终评 ${finalScore.toFixed(1)} 分`,
                  });
                }}
                className="oa-btn-brand h-8 shrink-0 whitespace-nowrap px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                发起考核审批
              </button>
            </>
          )}

          {activeTab === 'builder' && (
            <>
              <button
                type="button"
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
                    updatedAt: '2026-12-26',
                  });
                }}
                className="oa-btn-ghost h-8 shrink-0 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                新建模板
              </button>
              <button
                type="button"
                disabled={!weightValidation.ok}
                onClick={handleBatchDispatch}
                className="oa-btn-ghost h-8 shrink-0 text-xs disabled:cursor-not-allowed disabled:opacity-45"
              >
                批量派发 ({visibleEvalEmployees.length}人)
              </button>
              <button
                type="button"
                disabled={!weightValidation.ok || savingTpl}
                onClick={handleSaveBuilder}
                className="oa-btn-brand h-8 shrink-0 whitespace-nowrap px-3.5 text-xs disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Save className="h-3.5 w-3.5" />
                {savingTpl ? '保存中...' : '保存模板'}
              </button>
            </>
          )}

          {activeTab === 'library' && (
            <button
              type="button"
              onClick={() => setAddMetricOpen(true)}
              className="oa-btn-brand h-8 shrink-0 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增自定义指标
            </button>
          )}
        </div>
      </FilterToolbar>

      {/* 视图 1：行为自动取数考核台 */}
      {activeTab === 'execute' && (
        <DataTableCard>
          <div className="border-b border-[#EDF2F7] px-5 py-3.5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
              <div className="flex shrink-0 items-center gap-3 rounded-xl border border-[#DCE3EE] bg-[#FAFBFD] px-3.5 py-2">
                <RingGauge
                  value={Math.min(100, finalScore)}
                  size={52}
                  strokeWidth={5}
                  color={finalScore >= 90 ? '#0F8A5F' : '#2356D8'}
                  label={finalScore.toFixed(0)}
                />
                <div className="text-xs">
                  <div className="font-bold text-slate-900">{effectiveSelectedEmp}</div>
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
          </div>

          <div className="overflow-x-auto">
            <table className="oa-table w-full min-w-[700px] text-xs">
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
                {evalRows.map((row) => (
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
                      <span className="text-slate-400">{row.item.baseline}</span> /{' '}
                      <strong className="text-slate-900">
                        {row.item.target}
                        {row.def.unit}
                      </strong>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openEvidenceDrawer(row)}
                        title="查看行为实绩原始明细"
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 font-bold tabular-nums text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white"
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
                          tone={row.rawRate >= 100 ? 'emerald' : row.rawRate >= 80 ? 'brand' : 'amber'}
                        />
                        <span
                          className={`w-11 text-right font-semibold tabular-nums ${
                            row.rawRate >= 100 ? 'text-[#0F8A5F]' : 'text-slate-700'
                          }`}
                        >
                          {row.rawRate.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                      {row.score.toFixed(1)}
                    </td>
                  </tr>
                ))}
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
                  <td className="pl-2 pr-4 py-3 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                    {finalScore.toFixed(1)} 分
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </DataTableCard>
      )}

      {/* 视图 2：考核模板配置 */}
      {activeTab === 'builder' && (
        <div className="grid grid-cols-1 gap-4 px-4 pb-6 pt-3 lg:grid-cols-12 lg:px-6">
          <SurfaceCard
            title="1. 选择考核指标"
            badge={`已选 ${tplDraft.items.length} 项`}
            icon={<Database className="h-3.5 w-3.5" />}
            tone="brand"
            noPadding
            className="lg:col-span-5"
          >
            <div className="flex flex-wrap gap-1.5 border-b border-[#EDF2F7] px-4 py-2.5">
              {(['全部', ...KPI_CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setBuilderCat(cat)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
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
                  总权重 {weightValidation.sum}%
                  {!weightValidation.ok &&
                    ` · ${weightValidation.diff > 0 ? `差 ${weightValidation.diff}%` : `超 ${Math.abs(weightValidation.diff)}%`}`}
                </span>
              </div>
            }
            className="lg:col-span-7"
          >
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="shrink-0 whitespace-nowrap text-slate-500">已有模板：</span>
                {effectiveTemplates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => selectTemplateForBuilder(t)}
                    className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 font-medium transition ${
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
                  <input
                    value={tplDraft.name}
                    onChange={(e) => setTplDraft({ ...tplDraft, name: e.target.value })}
                    className="oa-input h-8 py-1"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-500">适用岗位</label>
                  <input
                    value={tplDraft.targetRole}
                    onChange={(e) => setTplDraft({ ...tplDraft, targetRole: e.target.value })}
                    className="oa-input h-8 py-1"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-500">考核周期</label>
                  <select
                    value={tplDraft.cycle}
                    onChange={(e) =>
                      setTplDraft({ ...tplDraft, cycle: e.target.value as KpiTemplateConfig['cycle'] })
                    }
                    className="oa-input h-8 py-1"
                  >
                    <option value="月度">月度</option>
                    <option value="季度">季度</option>
                    <option value="年度">年度</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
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
                          请从左侧指标库勾选考核项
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
                                value={it.weight}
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
                                value={it.baseline}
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
                                value={it.target}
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
        </div>
      )}

      {/* 视图 3：标准 KPI 指标库 */}
      {activeTab === 'library' && (
        <div className="space-y-3 px-4 pb-6 pt-3 lg:px-6">
          <div className="flex flex-wrap gap-1.5">
            {(['全部', ...KPI_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setLibraryCat(cat)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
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
              .map((m) => (
                <div
                  key={m.code}
                  className="rounded-xl border border-[#E2E8F0] bg-white p-4 text-xs shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                      {m.category}
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-400">{m.code}</span>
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
                      基线 {m.defaultBaseline} / 目标 {m.defaultTarget}
                      {m.unit}
                    </span>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* 右侧实绩明细抽屉：展示行为实绩原始明细与主管校准 */}
      <Drawer
        open={Boolean(drillMetric)}
        onClose={() => setDrillMetric(null)}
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
                <div className="px-4 py-8 text-center text-slate-400">正在加载实绩明细...</div>
              ) : drillMetric.evidences.length === 0 ? (
                <div className="px-4 py-8 text-center text-slate-400">
                  本周期暂无对应的业务单据记录
                </div>
              ) : (
                <div className="divide-y divide-[#EDF2F7]">
                  {drillMetric.evidences.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#FAFBFD]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <StatusBadge value={ev.source} />
                          <span className="truncate font-semibold text-slate-900">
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

            {renderCalibrationBox()}
          </div>
        )}
      </Drawer>

      {/* 主管直接校准抽屉 */}
      <Drawer
        open={calibDrawerOpen}
        onClose={() => setCalibDrawerOpen(false)}
        title={`主管绩效校准 · ${effectiveSelectedEmp}`}
        subtitle={`${activeEvalTemplate?.name || ''} · 原始分 ${autoScore.toFixed(1)} 分`}
        tone="amber"
        widthClass="max-w-xl"
      >
        <div className="space-y-4 text-xs">{renderCalibrationBox()}</div>
      </Drawer>

      {/* 新增自定义 KPI 指标弹窗 */}
      <Modal
        open={addMetricOpen}
        onClose={() => setAddMetricOpen(false)}
        title="新增自定义 KPI 指标"
        icon={<Database className="h-4 w-4" />}
        maxWidthClass="max-w-md"
        footer={
          <button
            type="button"
            disabled={creatingMetric}
            onClick={handleCreateCustomMetric}
            className="oa-btn-brand text-xs disabled:opacity-60"
          >
            {creatingMetric ? '保存中...' : '加入指标库'}
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">指标名称</label>
            <input
              value={newMetricName}
              onChange={(e) => setNewMetricName(e.target.value)}
              placeholder="例如：大客户高层联合拜访次数"
              className="oa-input"
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block font-medium text-slate-600">分类</label>
              <select
                value={newMetricCat}
                onChange={(e) => setNewMetricCat(e.target.value as KpiCategory)}
                className="oa-input"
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
              <input
                value={newMetricUnit}
                onChange={(e) => setNewMetricUnit(e.target.value)}
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">默认目标值</label>
              <input
                type="number"
                min={1}
                value={newMetricTarget}
                onChange={(e) => setNewMetricTarget(Math.max(1, Number(e.target.value) || 1))}
                className="oa-input text-right tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">统计口径说明</label>
            <textarea
              rows={2}
              value={newMetricDesc}
              onChange={(e) => setNewMetricDesc(e.target.value)}
              placeholder="填写指标统计口径"
              className="oa-input"
            />
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
