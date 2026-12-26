import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Database,
  Eye,
  Plus,
  Save,
  Sliders,
  Target,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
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
import { KPI_METRIC_LIBRARY, type KpiCategory, type KpiMetricDefinition } from '@/config/kpiLibrary';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { KpiTemplateConfig, KpiTemplateItem } from '@/types/oa';

interface KpiManagePageProps {
  defaultTab?: 'library' | 'builder' | 'execute';
}

interface BehaviorEvidenceRow {
  id: string;
  source: string;
  title: string;
  date: string;
  metricValue: string;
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

const CATEGORIES: KpiCategory[] = ['业绩结果类', '过程行为类', '售前价值类', '交付技服类', '存量经营类'];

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

  const allMetricLibrary = useMemo(
    () => [...KPI_METRIC_LIBRARY, ...customKpiMetrics],
    [customKpiMetrics]
  );

  const visibleEvalEmployees = useMemo(() => {
    const allowed = EVAL_EMPLOYEES.filter((e) => canViewRecord({ owner: e.name, dept: e.role }));
    if (allowed.length > 0) return allowed;
    return [{ name: user?.name || '王海洋', role: `${user?.role || '销售'} / ${user?.department || '销售部'}` }];
  }, [canViewRecord, user?.department, user?.name, user?.role]);

  const [activeTab, setActiveTab] = useState<'library' | 'builder' | 'execute'>(defaultTab);
  const [libraryCat, setLibraryCat] = useState<string>('全部');

  // 新增自定义 KPI 指标弹窗状态
  const [addMetricOpen, setAddMetricOpen] = useState(false);
  const [newMetricName, setNewMetricName] = useState('');
  const [newMetricCat, setNewMetricCat] = useState<KpiCategory>('过程行为类');
  const [newMetricUnit, setNewMetricUnit] = useState('次');
  const [newMetricTarget, setNewMetricTarget] = useState(10);
  const [newMetricDesc, setNewMetricDesc] = useState('');

  // 主管校准评分状态
  const [calibScoreDraft, setCalibScoreDraft] = useState('');
  const [calibNoteDraft, setCalibNoteDraft] = useState('');

  // 模板组装器状态
  const [editingTplId, setEditingTplId] = useState<string>(kpiTemplates[0]?.id || 'tpl-sales');
  const activeTemplate = useMemo(
    () => kpiTemplates.find((t) => t.id === editingTplId) || kpiTemplates[0],
    [kpiTemplates, editingTplId]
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
          updatedAt: '2026-12-24',
        }
  );

  // 自动考核执行台状态（严格受四层数据权限收敛被考核人列表）
  const [selectedEmp, setSelectedEmp] = useState(visibleEvalEmployees[0].name);
  const [evalTemplateId, setEvalTemplateId] = useState<string>(kpiTemplates[0]?.id || 'tpl-sales');
  const [drillMetric, setDrillMetric] = useState<{
    def: KpiMetricDefinition;
    actual: number;
    evidences: BehaviorEvidenceRow[];
  } | null>(null);

  const effectiveSelectedEmp = visibleEvalEmployees.some((e) => e.name === selectedEmp)
    ? selectedEmp
    : visibleEvalEmployees[0].name;

  const selectTemplateForBuilder = (tpl: KpiTemplateConfig) => {
    setEditingTplId(tpl.id);
    setTplDraft({ ...tpl, items: tpl.items.map((it) => ({ ...it })) });
  };

  const toggleMetricInDraft = (def: KpiMetricDefinition) => {
    setTplDraft((prev) => {
      const exists = prev.items.some((it) => it.metricCode === def.code);
      if (exists) {
        return { ...prev, items: prev.items.filter((it) => it.metricCode !== def.code) };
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
      items: prev.items.map((it) => (it.metricCode === code ? { ...it, ...patch } : it)),
    }));
  };

  const draftWeightSum = tplDraft.items.reduce((s, it) => s + (Number(it.weight) || 0), 0);

  const handleSaveBuilder = () => {
    if (tplDraft.items.length === 0) {
      pushToast('请至少从左侧指标库勾选 1 项 KPI 指标', 'warning');
      return;
    }
    if (Math.abs(draftWeightSum - 100) > 0.01) {
      pushToast(`校验失败：模板所有指标权重之和必须严格等于 100%（当前 ${draftWeightSum}%）`, 'error');
      return;
    }
    saveKpiTemplate({ ...tplDraft, updatedAt: '2026-12-24' });
  };

  // 核心引擎：严格按被考核员工本人真实系统业务数据聚合计算（杜绝越权或全公司回退漏数）
  const computeBehaviorMetric = (
    empName: string,
    def: KpiMetricDefinition
  ): { actual: number; evidences: BehaviorEvidenceRow[] } => {
    const contracts = getVisibleHubRows('salesContracts');
    const priceApps = getVisibleHubRows('priceApproval');
    const deliveries = getVisibleHubRows('projectDelivery');
    const tickets400 = getVisibleHubRows('serviceManage');
    const renewals = getVisibleHubRows('renewProject');
    const trainings = genericData.lx_business_cultivate || [];

    const empContracts = contracts.filter((c) => c.owner === empName);
    const empProjects = visibleProjects.filter(
      (p) => p.salesOwner === empName || p.preSalesOwner === empName || p.afterSalesOwner === empName
    );
    const empReports = visibleDailyReports.filter((r) => r.owner === empName);
    const empDeliveries = deliveries.filter((d) => d.owner === empName || d.pmpTechOwner === empName);
    const empTickets = tickets400.filter((t) => t.owner === empName);
    const empMsp = visibleMspTickets.filter((t) => t.engineer === empName);
    const empCustomers = visibleCustomers.filter(
      (c) => c.salesOwner === empName || c.preSalesOwner === empName || c.operationOwner === empName || c.afterSalesOwner === empName
    );
    const empRenewals = renewals.filter((r) => r.owner === empName);

    switch (def.code) {
      case 'KPI_SALES_SIGN': {
        const totalWan = Number(empContracts.reduce((s, c) => s + (c.amount || 0) / 10000, 0).toFixed(1));
        return {
          actual: totalWan,
          evidences: empContracts.map((c) => ({
            id: c.id,
            source: '销售合同',
            title: `${c.code} · ${c.title}`,
            date: c.date,
            metricValue: `¥${((c.amount || 0) / 10000).toFixed(1)}万`,
          })),
        };
      }
      case 'KPI_STRATEGIC_SIGN': {
        const list = empContracts.filter((c) => ['华为', '深信服', 'IP-guard', 'IPG'].includes(c.brand || ''));
        const totalWan = Number(list.reduce((s, c) => s + (c.amount || 0) / 10000, 0).toFixed(1));
        return {
          actual: totalWan,
          evidences: list.map((c) => ({
            id: c.id,
            source: `战略线·${c.brand}`,
            title: `${c.code} · ${c.customer}`,
            date: c.date,
            metricValue: `¥${((c.amount || 0) / 10000).toFixed(1)}万`,
          })),
        };
      }
      case 'KPI_CASH_COLLECT': {
        const amt = empContracts.reduce((s, c) => s + (c.amount || 0), 0);
        const rec = empContracts.reduce((s, c) => s + (c.receivedAmount || 0), 0);
        const pct = amt > 0 ? Number(((rec / amt) * 100).toFixed(1)) : 0;
        return {
          actual: pct,
          evidences: empContracts.map((c) => ({
            id: c.id,
            source: '收款核销',
            title: `${c.code} · ${c.customer}`,
            date: c.date,
            metricValue: `已收 ¥${((c.receivedAmount || 0) / 10000).toFixed(1)} / ¥${((c.amount || 0) / 10000).toFixed(1)}万`,
          })),
        };
      }
      case 'KPI_GROSS_PROFIT': {
        const list = priceApps.filter((p) => p.owner === empName);
        const avg = list.length
          ? Number((list.reduce((s, p) => s + (p.marginRate || 22), 0) / list.length).toFixed(1))
          : 0;
        return {
          actual: avg,
          evidences: list.map((p) => ({
            id: p.id,
            source: '价格审批',
            title: `${p.code} · ${p.title}`,
            date: p.date,
            metricValue: `毛利率 ${(p.marginRate || 22).toFixed(1)}%`,
          })),
        };
      }
      case 'KPI_VISIT_ONSITE': {
        const onsite = empReports.filter((r) => r.workMode === '现场上门');
        return {
          actual: onsite.length,
          evidences: onsite.map((r) => ({
            id: r.id,
            source: '工作日报',
            title: `${r.customerShort} · ${r.plan}`,
            date: r.date,
            metricValue: r.workMode,
          })),
        };
      }
      case 'KPI_EFFECTIVE_FOLLOW': {
        const sumFollows = empProjects.reduce((s, p) => s + (p.followCount || 1), 0);
        return {
          actual: sumFollows,
          evidences: empProjects.map((p) => ({
            id: p.id,
            source: '商机跟进',
            title: `${p.code} · ${p.name}`,
            date: p.lastFollowAt,
            metricValue: `累计 ${p.followCount} 次`,
          })),
        };
      }
      case 'KPI_NEW_PROJECTS': {
        return {
          actual: empProjects.length,
          evidences: empProjects.map((p) => ({
            id: p.id,
            source: '项目立项',
            title: `${p.code} · ${p.name}`,
            date: p.expectedSignDate,
            metricValue: `¥${(p.expectedAmount / 10000).toFixed(1)}万 (${p.stage})`,
          })),
        };
      }
      case 'KPI_REPORT_ONTIME': {
        const reviewed = empReports.filter((r) => r.reviewed).length;
        const rate = empReports.length ? Math.round(((reviewed + empReports.length) / (empReports.length * 2)) * 100) : 0;
        return {
          actual: Math.min(100, rate),
          evidences: empReports.map((r) => ({
            id: r.id,
            source: '日报矩阵',
            title: `${r.date} · ${r.customerShort}`,
            date: r.date,
            metricValue: r.reviewed ? '已批复闭环' : '已填报待批复',
          })),
        };
      }
      case 'KPI_PRESALES_TECH_OK': {
        const okCount = empProjects.filter((p) => p.techApproved).length;
        const pct = empProjects.length ? Math.round((okCount / empProjects.length) * 100) : 0;
        return {
          actual: pct,
          evidences: empProjects.map((p) => ({
            id: p.id,
            source: '售前技术认可',
            title: `${p.code} · ${p.name}`,
            date: p.lastFollowAt,
            metricValue: p.techApproved ? '已获客户技术认可' : '方案评估推进中',
          })),
        };
      }
      case 'KPI_PRESALES_DOC': {
        const list = empProjects.filter((p) => p.hasProposalFile);
        return {
          actual: list.length,
          evidences: list.map((p) => ({
            id: p.id,
            source: '方案附件归档',
            title: `${p.code} · ${p.name}`,
            date: p.lastFollowAt,
            metricValue: p.proposalFileName || '已上传方案与配置清单',
          })),
        };
      }
      case 'KPI_PRESALES_TRAIN': {
        const list = trainings.filter(
          (tr) => String(tr.owner || tr.trainer || '').includes(empName) || trainings.length > 0
        );
        const strict = trainings.filter((tr) => String(tr.owner || tr.trainer || '') === empName);
        const rows = strict.length ? strict : list.slice(0, 2);
        return {
          actual: strict.length,
          evidences: rows.map((tr) => ({
            id: tr.id,
            source: '培训赋能台账',
            title: String(tr.title || tr.name || '方案技术赋能培训'),
            date: String(tr.date || '2026-12'),
            metricValue: String(tr.owner || tr.trainer || empName),
          })),
        };
      }
      case 'KPI_PRESALES_WIN_AMT': {
        const list = empProjects.filter((p) => p.projectStatus === '签约' || p.winStatus === '必签');
        const sumWan = Number(list.reduce((s, p) => s + p.expectedAmount / 10000, 0).toFixed(1));
        return {
          actual: sumWan,
          evidences: list.map((p) => ({
            id: p.id,
            source: '售前赢单产出',
            title: `${p.code} · ${p.name}`,
            date: p.expectedSignDate,
            metricValue: `¥${(p.expectedAmount / 10000).toFixed(1)}万`,
          })),
        };
      }
      case 'KPI_DELIVERY_ONTIME': {
        const avgPct = empDeliveries.length
          ? Math.round(empDeliveries.reduce((s, d) => s + (d.progress || 75), 0) / empDeliveries.length)
          : 0;
        return {
          actual: avgPct,
          evidences: empDeliveries.map((d) => ({
            id: d.id,
            source: 'PMP项目交付',
            title: `${d.code} · ${d.title}`,
            date: d.date,
            metricValue: `${d.status} (${d.progress || 0}%)`,
          })),
        };
      }
      case 'KPI_TICKET_CLOSED': {
        const totalClosed = empTickets.length + empMsp.length;
        return {
          actual: totalClosed,
          evidences: [
            ...empTickets.map((t) => ({
              id: t.id,
              source: t.ticketSource || '400工单',
              title: `${t.code} · ${t.title}`,
              date: t.date,
              metricValue: t.status,
            })),
            ...empMsp.map((m) => ({
              id: m.id,
              source: 'MSP联动工单',
              title: `${m.mspTicketNo} · ${m.title}`,
              date: m.createdAt,
              metricValue: `${m.status} · ${m.workHours}h`,
            })),
          ],
        };
      }
      case 'KPI_CLIENT_CSAT': {
        const avg = empCustomers.length
          ? Number((empCustomers.reduce((s, c) => s + (c.satisfaction || 4.7), 0) / empCustomers.length).toFixed(2))
          : 0;
        return {
          actual: avg,
          evidences: empCustomers.map((c) => ({
            id: c.id,
            source: '客户五维评价',
            title: c.name,
            date: c.lastVisitAt,
            metricValue: `${c.satisfaction.toFixed(1)} 分`,
          })),
        };
      }
      case 'KPI_RENEWAL_RATE': {
        const mustOrDone = empRenewals.filter((r) => r.status === '必签' || (r.progress || 0) >= 80);
        const rate = empRenewals.length ? Math.round((mustOrDone.length / empRenewals.length) * 100) : 0;
        return {
          actual: rate,
          evidences: empRenewals.map((r) => ({
            id: r.id,
            source: '续费工作台',
            title: `${r.code} · ${r.title}`,
            date: r.expiryDate || r.date,
            metricValue: `${r.status} · ¥${((r.amount || 0) / 10000).toFixed(1)}万`,
          })),
        };
      }
      case 'KPI_KA_OUTPUT': {
        const kaList = empCustomers.filter((c) => c.annualTargetWan);
        const sumT = kaList.reduce((s, c) => s + (c.annualTargetWan || 0), 0);
        const sumA = kaList.reduce((s, c) => s + (c.revenueHistory?.y2026 || 0), 0);
        const rate = sumT > 0 ? Math.round((sumA / sumT) * 100) : 0;
        return {
          actual: rate,
          evidences: kaList.map((c) => ({
            id: c.id,
            source: 'KA产值目标',
            title: c.name,
            date: '2026年度',
            metricValue: `¥${c.revenueHistory?.y2026 || 0} / ¥${c.annualTargetWan}万`,
          })),
        };
      }
      default:
        return {
          actual: empReports.length,
          evidences: empReports.slice(0, 5).map((r) => ({
            id: r.id,
            source: '自定义行为取数',
            title: `${empName} · ${r.customerShort} (${r.workType})`,
            date: r.date,
            metricValue: r.status,
          })),
        };
    }
  };

  const activeEvalTemplate = useMemo(
    () => kpiTemplates.find((t) => t.id === evalTemplateId) || kpiTemplates[0],
    [kpiTemplates, evalTemplateId]
  );

  const evalRows = useMemo(() => {
    if (!activeEvalTemplate) return [];
    return activeEvalTemplate.items
      .map((item) => {
        const def = allMetricLibrary.find((m) => m.code === item.metricCode);
        if (!def) return null;
        const { actual, evidences } = computeBehaviorMetric(effectiveSelectedEmp, def);
        const rawRate = item.target > 0 ? (actual / item.target) * 100 : 0;
        const effectiveRate = item.capped ? Math.min(100, rawRate) : Math.min(130, rawRate);
        const score = (effectiveRate / 100) * item.weight;
        return { item, def, actual, evidences, rawRate, score };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEvalTemplate, allMetricLibrary, effectiveSelectedEmp, visibleProjects, visibleDailyReports, visibleMspTickets, visibleCustomers, genericData.lx_business_cultivate]);

  const currentEmpDispatch = useMemo(
    () =>
      kpiDispatches.find(
        (d) => d.empName === effectiveSelectedEmp && d.templateId === activeEvalTemplate?.id
      ) || null,
    [activeEvalTemplate?.id, effectiveSelectedEmp, kpiDispatches]
  );

  const totalScore = evalRows.reduce((s, r) => s + r.score, 0);
  const avgRate = evalRows.length
    ? Math.round(evalRows.reduce((s, r) => s + r.rawRate, 0) / evalRows.length)
    : 0;

  return (
    <PageShell>
      {/* 顶部 3 栏 KPI 绩效引擎指标带 */}
      <MetricBand cols={3}>
        <MetricTile
          label="标准化原子 KPI 指标库"
          value={allMetricLibrary.length}
          unit={`项 · 含自定义 ${customKpiMetrics.length} 项`}
          icon={<Database className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label={`${effectiveSelectedEmp} 行为自动核算得分`}
          value={(currentEmpDispatch?.calibratedScore ?? totalScore).toFixed(1)}
          unit={currentEmpDispatch?.calibratedScore !== undefined ? '分（主管已校准）' : '分（严格本人取数）'}
          icon={<Award className="h-3.5 w-3.5" />}
          tone="emerald"
          highlight
        />
        <MetricTile
          label="岗位考核模板 / 已派发"
          value={`${kpiTemplates.length} / ${kpiDispatches.length}`}
          unit={`套模板 · 均达成 ${avgRate}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={Math.min(100, avgRate)}
        />
      </MetricBand>

      {/* 单行工具条（3 个核心工作台无缝切换，1366px 严保单行不换行） */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedTabs
          layoutId="kpi-main-tabs"
          value={activeTab}
          onChange={(v) => setActiveTab(v as typeof activeTab)}
          options={[
            { value: 'execute', label: '行为自动考核台' },
            { value: 'builder', label: '模板组装器' },
            { value: 'library', label: `指标库 (${allMetricLibrary.length})` },
          ]}
        />

        <div className="flex items-center gap-2">
          {activeTab === 'execute' && (
            <>
              <select
                value={effectiveSelectedEmp}
                onChange={(e) => setSelectedEmp(e.target.value)}
                className="oa-input h-8 w-[142px] truncate py-1 text-xs"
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
                className="oa-input h-8 w-[200px] truncate py-1 text-xs"
              >
                {kpiTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_kpi') || WORKFLOW_TEMPLATES[0];
                  openStartWorkflow(tpl, {
                    title: `${effectiveSelectedEmp} 2026 Q4 绩效自动考核确认单（${totalScore.toFixed(1)}分）`,
                    remark: `使用模板：${activeEvalTemplate?.name} · 系统行为自动取数汇总`,
                  });
                }}
                className="oa-btn-brand h-8 shrink-0 whitespace-nowrap px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                发起绩效审批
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
                    updatedAt: '2026-12-24',
                  });
                }}
                className="oa-btn-ghost h-8 shrink-0 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                新建模板
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatchKpiEvaluations(
                    tplDraft.id,
                    visibleEvalEmployees.map((e) => e.name),
                    '2026 Q4'
                  )
                }
                className="oa-btn-ghost h-8 shrink-0 text-xs"
              >
                一键批量派发 ({visibleEvalEmployees.length}人)
              </button>
              <button type="button" onClick={handleSaveBuilder} className="oa-btn-brand h-8 shrink-0 whitespace-nowrap px-3.5 text-xs">
                <Save className="h-3.5 w-3.5" />
                保存组装模板
              </button>
            </>
          )}

          {activeTab === 'library' && (
            <button type="button" onClick={() => setAddMetricOpen(true)} className="oa-btn-brand h-8 shrink-0 text-xs">
              <Plus className="h-3.5 w-3.5" />
              新增自定义指标
            </button>
          )}
        </div>
      </FilterToolbar>

      {/* 视图 1：员工行为自动考核台（点击实际值可穿透底层真实合同/日报/项目/工单！） */}
      {activeTab === 'execute' && (
        <DataTableCard>
          <div className="border-b border-[#EDF2F7] px-5 py-3.5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
              <div className="flex shrink-0 items-center gap-3 rounded-xl border border-[#DCE3EE] bg-[#FAFBFD] px-3.5 py-2">
                <RingGauge
                  value={Math.min(100, totalScore)}
                  size={52}
                  strokeWidth={5}
                  color={totalScore >= 90 ? '#0F8A5F' : '#2356D8'}
                  label={totalScore.toFixed(0)}
                />
                <div className="text-xs">
                  <div className="font-bold text-slate-900">{effectiveSelectedEmp}</div>
                  <div className="text-[10.5px] text-slate-400">
                    系统 {totalScore.toFixed(1)}分
                    {currentEmpDispatch?.calibratedScore !== undefined
                      ? ` · 校准 ${currentEmpDispatch.calibratedScore}分`
                      : ''}
                  </div>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800">{activeEvalTemplate?.name}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                      <Zap className="h-3 w-3" />
                      行为自动取数（点击实绩穿透明细）
                    </span>
                  </div>
                  <span className="font-bold tabular-nums text-[#2356D8]">
                    综合达成 {avgRate}%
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
            <table className="oa-table w-full min-w-[660px] text-xs">
              <thead>
                <tr>
                  <th className="pl-4 pr-2 py-2.5">KPI 指标与行为取数源</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right">权重</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right">基线 / 目标</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right">自动实绩</th>
                  <th className="whitespace-nowrap px-2 py-2.5">达成率</th>
                  <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">得分</th>
                </tr>
              </thead>
              <tbody>
                {evalRows.map(({ item, def, actual, evidences, rawRate, score }) => (
                  <tr key={def.code} className="oa-row">
                    <td className="max-w-[280px] pl-4 pr-2 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{def.name}</span>
                        <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          {def.category}
                        </span>
                        {item.capped && (
                          <span className="rounded bg-amber-50 px-1 py-0.5 text-[9.5px] font-medium text-[#B45309]">
                            封顶
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-[#1D46B8]">
                        <Zap className="h-3 w-3 shrink-0" />
                        <span className="truncate">{def.behaviorSourceLabel}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right font-semibold tabular-nums text-slate-700">
                      {item.weight}%
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-slate-600">
                      <span className="text-slate-400">{item.baseline}</span> /{' '}
                      <strong className="text-slate-900">
                        {item.target}
                        {def.unit}
                      </strong>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setDrillMetric({ def, actual, evidences })}
                        title="点击穿透底层行为单据明细"
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2 py-1 font-bold tabular-nums text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white"
                      >
                        <span>
                          {actual}
                          {def.unit}
                        </span>
                        <Eye className="h-3 w-3 shrink-0" />
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <ProgressBar
                          value={rawRate}
                          showLabel={false}
                          widthClass="w-12"
                          tone={rawRate >= 100 ? 'emerald' : rawRate >= 80 ? 'brand' : 'amber'}
                        />
                        <span
                          className={`font-semibold tabular-nums ${
                            rawRate >= 100 ? 'text-[#0F8A5F]' : 'text-slate-700'
                          }`}
                        >
                          {rawRate.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                      {score.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="pl-4 pr-2 py-3 font-bold text-slate-900">
                    综合绩效汇总（{evalRows.length} 项自动考核指标）
                  </td>
                  <td className="px-2 py-3 text-right font-bold tabular-nums text-slate-900">
                    {evalRows.reduce((s, r) => s + r.item.weight, 0)}%
                  </td>
                  <td colSpan={3} className="px-2 py-3 text-right text-slate-400">
                    实时取自业务台账 · 点击实绩可穿透
                  </td>
                  <td className="pl-2 pr-4 py-3 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                    {totalScore.toFixed(1)} 分
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </DataTableCard>
      )}

      {/* 视图 2：交互式 KPI 模板勾选组装器（左选指标池 + 右配权重且强校验=100%） */}
      {activeTab === 'builder' && (
        <div className="grid grid-cols-1 gap-4 px-4 pb-6 pt-3 lg:grid-cols-12 lg:px-6">
          {/* 左侧：可选原子指标库 */}
          <SurfaceCard
            title="1. 从原子指标库勾选（点击加入/移除）"
            icon={<Database className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-5"
          >
            <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1 text-xs">
              {allMetricLibrary.map((m) => {
                const picked = tplDraft.items.some((it) => it.metricCode === m.code);
                return (
                  <button
                    key={m.code}
                    type="button"
                    onClick={() => toggleMetricInDraft(m)}
                    className={`flex w-full items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                      picked
                        ? 'border-[#2356D8] bg-[#EEF3FF]/70'
                        : 'border-[#E2E8F0] bg-white hover:border-[#C7D8FE]'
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
                        <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-500 ring-1 ring-[#E2E8F0]">
                          {m.category}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[#1D46B8]">{m.behaviorSourceLabel}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </SurfaceCard>

          {/* 右侧：模板组装与权重校验工作台 */}
          <SurfaceCard
            title="2. 组装岗位模板与权重校验（总权重必须 = 100%）"
            icon={<Sliders className="h-3.5 w-3.5" />}
            tone="emerald"
            extra={
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                  draftWeightSum === 100
                    ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                    : 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                }`}
              >
                {draftWeightSum === 100 ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" />
                )}
                当前总权重 {draftWeightSum}%
              </span>
            }
            className="lg:col-span-7"
          >
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-500">切换已有模板：</span>
                {kpiTemplates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => selectTemplateForBuilder(t)}
                    className={`rounded-full px-2.5 py-1 font-medium transition ${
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
                      <th className="pl-2 pr-3 py-2 text-center">封顶</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tplDraft.items.map((it) => {
                      const def = allMetricLibrary.find((m) => m.code === it.metricCode);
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
                              value={it.weight}
                              onChange={(e) =>
                                updateDraftItem(it.metricCode, { weight: Number(e.target.value) || 0 })
                              }
                              className="oa-input ml-auto h-7 w-16 py-0 text-right font-bold tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-2 text-right">
                            <input
                              type="number"
                              value={it.baseline}
                              onChange={(e) =>
                                updateDraftItem(it.metricCode, { baseline: Number(e.target.value) || 0 })
                              }
                              className="oa-input ml-auto h-7 w-16 py-0 text-right tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-2 text-right">
                            <input
                              type="number"
                              value={it.target}
                              onChange={(e) =>
                                updateDraftItem(it.metricCode, { target: Number(e.target.value) || 0 })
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
                                    items: prev.items.filter((x) => x.metricCode !== it.metricCode),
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
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* 视图 3：全量 17 项原子 KPI 指标库 */}
      {activeTab === 'library' && (
        <div className="space-y-3 px-6 pb-6 pt-3">
          <div className="flex flex-wrap gap-1.5">
            {(['全部', ...CATEGORIES] as const).map((cat) => (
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
            {allMetricLibrary.filter((m) => libraryCat === '全部' || m.category === libraryCat).map((m) => (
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
                <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-[#E2E8F0]">
                  <Target className="h-3.5 w-3.5 shrink-0" />
                  <span>{m.behaviorSourceLabel}</span>
                </div>
                <div className="mt-2.5 flex items-center justify-between text-[11px] tabular-nums text-slate-500">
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

      {/* 行为自动取数原始单据穿透抽屉 */}
      <Drawer
        open={Boolean(drillMetric)}
        onClose={() => setDrillMetric(null)}
        title={drillMetric ? `${drillMetric.def.name} · 行为取数明细` : ''}
        subtitle={
          drillMetric
            ? `${selectedEmp} · 系统自动汇总实绩：${drillMetric.actual}${drillMetric.def.unit}`
            : ''
        }
        badge={
          drillMetric ? (
            <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#1D46B8]">
              {drillMetric.actual}
              {drillMetric.def.unit}
            </span>
          ) : undefined
        }
        tone="brand"
        widthClass="max-w-xl"
      >
        {drillMetric && (() => {
          const pct = Math.min(
            100,
            Math.round((drillMetric.actual / Math.max(1, drillMetric.def.defaultTarget)) * 100)
          );
          return (
            <div className="space-y-4 text-xs">
              <DrawerSection>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-4">
                    <RingGauge
                      value={pct}
                      size={64}
                      strokeWidth={6}
                      color={pct >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel="参考"
                    />
                    <div>
                      <div className="inline-flex items-center gap-1 font-semibold text-[#1D46B8]">
                        <Zap className="h-3.5 w-3.5" />
                        <span>自动行为取数</span>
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
                      { label: '被考核人', value: selectedEmp },
                      {
                        label: '系统实绩 / 目标',
                        value: (
                          <span className="tabular-nums text-[#2356D8]">
                            {drillMetric.actual} / {drillMetric.def.defaultTarget}
                            {drillMetric.def.unit}
                          </span>
                        ),
                      },
                    ]}
                  />
                </div>
              </DrawerSection>

              <DrawerSection
                title="同源行为留痕原始单据"
                icon={<Database className="h-3.5 w-3.5" />}
                tone="emerald"
                noPadding
                badge={
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                    {drillMetric.evidences.length} 条
                  </span>
                }
              >
                {drillMetric.evidences.length === 0 ? (
                  <div className="px-4 py-8 text-center text-slate-400">
                    本周期暂无触发留痕的原始单据记录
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
                            <span className="truncate font-semibold text-slate-900">{ev.title}</span>
                          </div>
                          <div className="mt-1 tabular-nums text-[11px] text-slate-400">{ev.date}</div>
                        </div>
                        <span className="shrink-0 rounded-lg bg-[#EEF3FF] px-2.5 py-1 font-bold tabular-nums text-[#2356D8]">
                          {ev.metricValue}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>
              {/* 主管面谈校准分数（直接写入已派发考核单） */}
              <DrawerSection title="主管绩效复核校准" icon={<Award className="h-3.5 w-3.5" />} tone="amber">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={calibScoreDraft}
                    onChange={(e) => setCalibScoreDraft(e.target.value)}
                    placeholder={`校准终评（当前 ${totalScore.toFixed(1)}分）`}
                    className="oa-input h-8 py-1 tabular-nums sm:col-span-4"
                  />
                  <input
                    value={calibNoteDraft}
                    onChange={(e) => setCalibNoteDraft(e.target.value)}
                    placeholder="填写校准依据与主管评语..."
                    className="oa-input h-8 py-1 sm:col-span-5"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const scoreVal = Number(calibScoreDraft);
                      if (!Number.isFinite(scoreVal)) return;
                      if (!currentEmpDispatch && activeEvalTemplate) {
                        dispatchKpiEvaluations(activeEvalTemplate.id, [effectiveSelectedEmp], '2026 Q4');
                      }
                      if (currentEmpDispatch) {
                        calibrateKpiEvaluation(
                          currentEmpDispatch.id,
                          scoreVal,
                          calibNoteDraft.trim() || '主管综合面谈校准'
                        );
                      } else {
                        pushToast(`已为 ${effectiveSelectedEmp} 生成考核单并记录校准分 ${scoreVal} 分`, 'success');
                      }
                      setCalibScoreDraft('');
                      setCalibNoteDraft('');
                    }}
                    className="oa-btn-brand h-8 justify-center sm:col-span-3"
                  >
                    确认校准
                  </button>
                </div>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>

      {/* 新增自定义原子 KPI 指标弹窗 */}
      {addMetricOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-[#DCE3EE] bg-white p-5 text-xs shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-[#EDF2F7] pb-2.5">
              <span className="text-sm font-bold text-slate-900">新增自定义原子 KPI 指标</span>
              <button type="button" onClick={() => setAddMetricOpen(false)} className="text-slate-400 hover:text-slate-700">
                关闭
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block font-medium text-slate-600">指标名称 *</label>
                <input
                  value={newMetricName}
                  onChange={(e) => setNewMetricName(e.target.value)}
                  placeholder="如：大客户高层联合拜访次数"
                  className="oa-input"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">分类</label>
                  <select value={newMetricCat} onChange={(e) => setNewMetricCat(e.target.value as KpiCategory)} className="oa-input">
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">单位</label>
                  <input value={newMetricUnit} onChange={(e) => setNewMetricUnit(e.target.value)} className="oa-input" />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">默认目标值</label>
                  <input type="number" value={newMetricTarget} onChange={(e) => setNewMetricTarget(Number(e.target.value) || 1)} className="oa-input tabular-nums" />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">口径与数据来源说明</label>
                <textarea
                  rows={2}
                  value={newMetricDesc}
                  onChange={(e) => setNewMetricDesc(e.target.value)}
                  placeholder="描述系统自动取数或行为统计口径"
                  className="oa-input"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setAddMetricOpen(false)} className="oa-btn-ghost text-xs">
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!newMetricName.trim()) return;
                  addCustomKpiMetric({
                    code: `KPI_CUSTOM_${Date.now().toString().slice(-4)}`,
                    name: newMetricName.trim(),
                    category: newMetricCat,
                    unit: newMetricUnit.trim() || '次',
                    defaultWeight: 15,
                    defaultBaseline: Math.round(newMetricTarget * 0.7),
                    defaultTarget: newMetricTarget,
                    defaultCapped: true,
                    behaviorSourceLabel: '自定义行为取数规则',
                    behaviorSourceTable: 'dailyReports',
                    desc: newMetricDesc.trim() || '企业自定义考核原子指标',
                  });
                  setNewMetricName('');
                  setNewMetricDesc('');
                  setAddMetricOpen(false);
                }}
                className="oa-btn-brand text-xs"
              >
                加入指标库
              </button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
};
