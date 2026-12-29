import React, { useEffect, useMemo, useState } from 'react';
import { Popconfirm, Select, Switch } from 'antd';
import {
  Award,
  Check,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  Sliders,
  Trash2,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  AvatarChip,
  DataTableCard,
  EmptyState,
  FilterToolbar,
  ProgressBar,
  SegmentedTabs,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import {
  KPI_GRADE_LEVELS,
  KPI_PERIOD_TYPES,
  KPI_POST_CATEGORIES,
  createGradedKpiEvaluation,
  deleteCustomKpiMetric,
  listCustomKpiMetrics,
  listGradedKpiEvaluations,
  saveKpiMetric,
  type CustomKpiMetricItem,
  type GradedKpiEvaluationRow,
  type KpiGradeLevel,
  type KpiPeriodType,
  type KpiPostCategory,
} from '@/services/api/analyticsKpi.api';
import { useOAStore } from '@/store/OAStoreContext';
import { getTodayStr } from '@/utils/date';

const DEFAULT_DEPT_BY_POST: Record<KpiPostCategory, string> = {
  销售: '销售一部',
  售前: '技术售前部',
  售后: '工程交付部',
  服务专员: '客户经营部',
  商务: '商务运营部',
};

interface GradedKpiPanelProps {
  initialSubView?: 'ranking' | 'library';
}

export const GradedKpiPanel: React.FC<GradedKpiPanelProps> = ({
  initialSubView = 'ranking',
}) => {
  const { pushToast } = useOAStore();
  const [subView, setSubView] = useState<'ranking' | 'library'>(initialSubView);
  const [postCategory, setPostCategory] = useState<KpiPostCategory>('销售');
  const [gradeFilter, setGradeFilter] = useState<'全部' | KpiGradeLevel>('全部');
  const [periodType, setPeriodType] = useState<KpiPeriodType>('季度');
  const [metrics, setMetrics] = useState<CustomKpiMetricItem[]>([]);
  const [draftPostMetrics, setDraftPostMetrics] = useState<CustomKpiMetricItem[]>([]);
  const [evals, setEvals] = useState<GradedKpiEvaluationRow[]>([]);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [inspectRow, setInspectRow] = useState<GradedKpiEvaluationRow | null>(null);
  const [savingMetric, setSavingMetric] = useState(false);
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busyMetricId, setBusyMetricId] = useState<string | null>(null);

  // 自定义 KPI 指标弹窗
  const [metricModalOpen, setMetricModalOpen] = useState(false);
  const [editingMetricId, setEditingMetricId] = useState<string | undefined>(undefined);
  const [mName, setMName] = useState('');
  const [mCode, setMCode] = useState('');
  const [mCategory, setMCategory] = useState('业绩指标');
  const [mPost, setMPost] = useState<KpiPostCategory | '通用'>('销售');
  const [mGrades, setMGrades] = useState<KpiGradeLevel[]>(['初级', '中级', '高级', '组长']);
  const [mUnit, setMUnit] = useState('%');
  const [mWeight, setMWeight] = useState('25');
  const [mSource, setMSource] = useState<'自动取数' | '主管评分'>('自动取数');
  const [mFormula, setMFormula] = useState('');

  // + 绩效拟定抽屉
  const [draftDrawerOpen, setDraftDrawerOpen] = useState(false);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftFailed, setDraftFailed] = useState(false);
  const [draftRetry, setDraftRetry] = useState(0);
  const [draftEmpName, setDraftEmpName] = useState('');
  const [draftDept, setDraftDept] = useState('销售一部');
  const [draftPost, setDraftPost] = useState<KpiPostCategory>('销售');
  const [draftGrade, setDraftGrade] = useState<KpiGradeLevel>('中级');
  const [draftPeriod, setDraftPeriod] = useState<KpiPeriodType>('季度');
  const [draftDeadline, setDraftDeadline] = useState(getTodayStr());
  const [draftApprover, setDraftApprover] = useState('向总');
  const [selectedMetricMap, setSelectedMetricMap] = useState<
    Record<string, { checked: boolean; weight: number; target: number; actual: number }>
  >({});

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void Promise.all([
      listCustomKpiMetrics(postCategory, controller.signal),
      listGradedKpiEvaluations(
        { postCategory, gradeLevel: gradeFilter, periodType: '全部' },
        controller.signal
      ),
    ])
      .then(([mRes, eRes]) => {
        if (controller.signal.aborted) return;
        setMetrics(mRes.data);
        setEvals(eRes.data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : '加载考核数据失败');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [postCategory, gradeFilter, reloadSeq]);

  const filteredEvals = useMemo(
    () =>
      evals.filter((e) => {
        if (periodType && e.periodType !== periodType) {
          return false;
        }
        return true;
      }),
    [evals, periodType]
  );

  // 绩效拟定抽屉内切换岗位时，实时加载该岗位对应指标库，避免候选指标被清空
  useEffect(() => {
    if (!draftDrawerOpen) return;
    setDraftLoading(true);
    setDraftFailed(false);
    setDraftPostMetrics([]);
    const ctrl = new AbortController();
    void listCustomKpiMetrics(draftPost, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        const active = res.data.filter((m) => m.enabled);
        setDraftPostMetrics(active);
        setSelectedMetricMap((prev) => {
          const next = { ...prev };
          let checkedCount = 0;
          active.forEach((m) => {
            if (!next[m.id]) {
              next[m.id] = {
                checked: checkedCount < 3,
                weight: m.defaultWeight,
                target: m.unit === '万元' ? 800 : 90,
                actual: m.unit === '万元' ? 760 : 86,
              };
            }
            if (next[m.id]?.checked) checkedCount += 1;
          });
          return next;
        });
      })
      .catch(() => { if (!ctrl.signal.aborted) setDraftFailed(true); })
      .finally(() => { if (!ctrl.signal.aborted) setDraftLoading(false); });
    return () => ctrl.abort();
  }, [draftDrawerOpen, draftPost, draftRetry]);

  const openMetricModal = (item?: CustomKpiMetricItem) => {
    if (item) {
      setEditingMetricId(item.id);
      setMName(item.name);
      setMCode(item.code);
      setMCategory(item.category);
      setMPost(item.postCategory);
      setMGrades(item.applicableGrades);
      setMUnit(item.unit);
      setMWeight(String(item.defaultWeight));
      setMSource(item.sourceType);
      setMFormula(item.formulaDesc);
    } else {
      setEditingMetricId(undefined);
      setMName('');
      setMCode('');
      setMCategory('业绩指标');
      setMPost(postCategory);
      setMGrades(['初级', '中级', '高级']);
      setMUnit('%');
      setMWeight('20');
      setMSource('自动取数');
      setMFormula('');
    }
    setMetricModalOpen(true);
  };

  const handleSaveMetric = async () => {
    if (savingMetric) return;
    const cleanName = mName.trim();
    const cleanCode = (mCode.trim() || `CUSTOM_${Date.now().toString().slice(-4)}`).toUpperCase();
    if (!cleanName) {
      pushToast('请输入 KPI 指标名称', 'error');
      return;
    }
    setSavingMetric(true);
    try {
      await saveKpiMetric({
        id: editingMetricId,
        code: cleanCode,
        name: cleanName,
        category: mCategory.trim() || '自定义指标',
        postCategory: mPost,
        applicableGrades: mGrades.length > 0 ? mGrades : ['初级', '中级', '高级'],
        unit: mUnit.trim() || '%',
        defaultWeight: Math.max(1, Math.min(100, Number(mWeight) || 20)),
        formulaDesc: mFormula.trim() || '按考核周期实际达成核算',
        sourceType: mSource,
        isCustom: true,
        enabled: true,
      });
      setMetricModalOpen(false);
      setReloadSeq((n) => n + 1);
      pushToast(editingMetricId ? '已更新 KPI 指标' : `已新增自定义指标「${cleanName}」`, 'success');
    } catch {
      pushToast('保存 KPI 指标失败，请重试', 'error');
    } finally {
      setSavingMetric(false);
    }
  };

  const handleToggleMetricEnabled = async (m: CustomKpiMetricItem, nextEnabled: boolean) => {
    if (busyMetricId) return;
    setBusyMetricId(m.id);
    try {
      await saveKpiMetric({ ...m, enabled: nextEnabled });
      setReloadSeq((n) => n + 1);
      pushToast(`已${nextEnabled ? '启用' : '停用'}指标「${m.name}」`, 'info');
    } catch {
      pushToast('切换指标状态失败', 'error');
    } finally {
      setBusyMetricId(null);
    }
  };

  const openDraftDrawer = () => {
    setDraftLoading(true);
    setDraftFailed(false);
    setDraftPost(postCategory);
    setDraftGrade(gradeFilter === '全部' ? '中级' : gradeFilter);
    setDraftPeriod(periodType);
    setDraftEmpName('');
    setDraftDept(DEFAULT_DEPT_BY_POST[postCategory]);
    setSelectedMetricMap({});
    setDraftDrawerOpen(true);
  };

  const draftCandidateMetrics = useMemo(
    () =>
      draftPostMetrics.filter(
        (m) =>
          m.enabled &&
          (m.postCategory === draftPost || m.postCategory === '通用') &&
          m.applicableGrades.includes(draftGrade)
      ),
    [draftPostMetrics, draftPost, draftGrade]
  );

  const handleSubmitDraft = async () => {
    if (submittingDraft || draftLoading || draftFailed) return;
    if (!draftEmpName.trim()) {
      pushToast('请输入被考核人姓名', 'error');
      return;
    }
    const chosen = draftCandidateMetrics
      .filter((m) => selectedMetricMap[m.id]?.checked)
      .map((m) => {
        const cfg = selectedMetricMap[m.id];
        return {
          metricId: m.id,
          metricName: m.name,
          weight: Math.max(1, Number(cfg?.weight ?? m.defaultWeight) || 1),
          target: Math.max(0, Number(cfg?.target ?? 100) || 0),
          actual: Math.max(0, Number(cfg?.actual ?? 0) || 0),
          unit: m.unit,
        };
      });
    if (chosen.length === 0) {
      pushToast('请至少勾选 1 项 KPI 考核指标', 'error');
      return;
    }
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = String(now.getMonth() + 1).padStart(2, '0');
    const curQuarter = Math.ceil((now.getMonth() + 1) / 3);
    const curHalf = now.getMonth() < 6 ? 1 : 2;
    setSubmittingDraft(true);
    try {
      const res = await createGradedKpiEvaluation({
        empId: `emp-${Date.now()}`,
        empName: draftEmpName.trim(),
        deptName: draftDept.trim() || '业务部门',
        postCategory: draftPost,
        gradeLevel: draftGrade,
        periodType: draftPeriod,
        periodValue:
          draftPeriod === '月度'
            ? `${curYear}-${curMonth}`
            : draftPeriod === '季度'
            ? `${curYear}-Q${curQuarter}`
            : draftPeriod === '半年'
            ? `${curYear}-H${curHalf}`
            : String(curYear),
        supervisorName: '部门主管',
        approverName: draftApprover.trim() || '向总',
        deadlineDate: draftDeadline || getTodayStr(),
        items: chosen,
      });
      setDraftDrawerOpen(false);
      setPostCategory(draftPost);
      setPeriodType(draftPeriod);
      setReloadSeq((n) => n + 1);
      pushToast(
        `已生成 ${res.data.empName}（${res.data.gradeLevel}）考核单，得分 ${res.data.score} 分，组内第 ${res.data.rankNo} 名`,
        'success'
      );
    } catch {
      pushToast('生成考核单失败，请重试', 'error');
    } finally {
      setSubmittingDraft(false);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* 单行岗位 × 职级 × 周期筛选与操作条 */}
      <FilterToolbar className="px-3.5 py-2.5 sm:px-4 lg:px-6">
        <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              layoutId="d10-kpi-post-tabs"
              value={postCategory}
              onChange={(v) => setPostCategory(v as KpiPostCategory)}
              options={KPI_POST_CATEGORIES.map((p) => ({ value: p, label: p }))}
            />
            {subView === 'ranking' && (<>
            <Select
              size="small"
              aria-label="职级筛选"
              value={gradeFilter}
              onChange={(v) => setGradeFilter(v as '全部' | KpiGradeLevel)}
              className="oa-antd-select-xs w-[104px]"
              options={[
                { value: '全部', label: '全部职级' },
                ...KPI_GRADE_LEVELS.map((g) => ({ value: g, label: g })),
              ]}
            />
            <Select
              size="small"
              aria-label="考核周期"
              value={periodType}
              onChange={(v) => setPeriodType(v as KpiPeriodType)}
              className="oa-antd-select-xs w-[96px]"
              options={KPI_PERIOD_TYPES.map((p) => ({ value: p, label: p }))}
            />
            </>)}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              layoutId="d10-kpi-subview"
              value={subView}
              onChange={(v) => setSubView(v as 'ranking' | 'library')}
              options={[
                { value: 'ranking', label: '考核排名', count: loading || loadError ? undefined : filteredEvals.length },
                { value: 'library', label: 'KPI 指标库', count: loading || loadError ? undefined : metrics.length },
              ]}
            />
            <button
              type="button"
              onClick={() => openMetricModal()}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增自定义指标</span>
            </button>
            <button
              type="button"
              onClick={openDraftDrawer}
              className="oa-btn-brand h-8 px-3 text-xs"
            >
              <Award className="h-3.5 w-3.5" />
              <span>绩效拟定</span>
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 视图 A：多岗位初/中/高级考核排名表 */}
      {subView === 'ranking' && (
        <div className="px-3.5 sm:px-4 lg:px-6">
          <DataTableCard className="!mx-0 !my-0">
            <div className="overflow-x-auto">
              <table className="oa-table w-full min-w-[840px] text-xs [&_tr>:nth-child(2)]:sticky [&_tr>:nth-child(2)]:left-0 [&_tr>:nth-child(2)]:bg-white">
                <thead>
                  <tr>
                    <th className="w-16 py-2.5 pl-4 pr-2">排名</th>
                    <th className="px-2 py-2.5">被考核人 / 部门</th>
                    <th className="px-2 py-2.5">岗位 / 职级</th>
                    <th className="px-2 py-2.5">考核周期</th>
                    <th className="px-2 py-2.5 text-right">综合得分</th>
                    <th className="px-2 py-2.5">截止日期</th>
                    <th className="px-2 py-2.5">审批人</th>
                    <th className="py-2.5 pl-2 pr-4 text-right">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <TableSkeletonRows cols={8} rows={5} />
                  ) : loadError ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                        <div role="alert">{loadError}</div>
                        <button type="button" onClick={() => setReloadSeq((n) => n + 1)} className="oa-btn-ghost mt-2 h-7 px-3 text-xs">
                          <RefreshCw className="h-3 w-3" />重试
                        </button>
                      </td>
                    </tr>
                  ) : filteredEvals.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8">
                        <EmptyState title="当前筛选条件下暂无考核记录" />
                      </td>
                    </tr>
                  ) : (
                    filteredEvals.map((row) => (
                      <tr
                        key={row.id}
                        onClick={() => setInspectRow(row)}
                        className="oa-row cursor-pointer"
                      >
                        <td className="py-2.5 pl-4 pr-2">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                              row.rankNo === 1
                                ? 'bg-[#EEF3FF] text-[#2356D8]'
                                : row.rankNo === 2
                                ? 'bg-emerald-50 text-[#0F8A5F]'
                                : 'bg-[#F1F5F9] text-slate-500'
                            }`}
                          >
                            {row.rankNo}
                          </span>
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex items-center gap-2">
                            <button type="button" aria-haspopup="dialog" title="查看考核明细" className="rounded-md text-left focus-visible:ring-2 focus-visible:ring-brand-500">
                              <AvatarChip name={row.empName} showName size="sm" />
                            </button>
                            <span className="text-[11px] text-slate-400">{row.deptName}</span>
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <span className="font-medium text-slate-800">{row.postCategory}</span>
                          <span className="ml-1.5 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                            {row.gradeLevel}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 tabular-nums text-slate-600">
                          {row.periodType} · {row.periodValue}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <div className="hidden w-16 sm:block">
                              <ProgressBar
                                value={Math.min(100, row.score)}
                                showLabel={false}
                                widthClass="w-full"
                                tone={row.score >= 90 ? 'emerald' : row.score >= 80 ? 'brand' : 'amber'}
                              />
                            </div>
                            <span className="font-bold tabular-nums text-slate-900">
                              {row.score.toFixed(1)}
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-2.5 tabular-nums text-slate-500">{row.deadlineDate}</td>
                        <td className="px-2 py-2.5 text-slate-700">{row.approverName}</td>
                        <td className="py-2.5 pl-2 pr-4 text-right">
                          <StatusBadge value={row.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </DataTableCard>
        </div>
      )}

      {/* 视图 B：自定义 KPI 指标库 */}
      {subView === 'library' && (
        <div className="px-3.5 sm:px-4 lg:px-6">
          <DataTableCard className="!mx-0 !my-0">
            <div className="overflow-x-auto">
              <table className="oa-table w-full min-w-[820px] text-xs">
                <thead>
                  <tr>
                    <th className="py-2.5 pl-4 pr-2">指标名称 / 编码</th>
                    <th className="px-2 py-2.5">岗位与适用职级</th>
                    <th className="px-2 py-2.5">取数口径</th>
                    <th className="px-2 py-2.5 text-right">默认权重</th>
                    <th className="px-2 py-2.5">方式</th>
                    <th className="px-2 py-2.5 text-center">启停</th>
                    <th className="py-2.5 pl-2 pr-4 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <TableSkeletonRows cols={7} rows={5} />
                  ) : loadError ? (
                    <tr><td colSpan={7} className="py-8 text-center">
                      <p role="alert">{loadError}</p>
                      <button type="button" onClick={() => setReloadSeq((n) => n + 1)} className="oa-btn-ghost mt-2 h-8">重试</button>
                    </td></tr>
                  ) : metrics.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8">
                        <EmptyState title="该岗位暂无指标" />
                      </td>
                    </tr>
                  ) : (
                  metrics.map((m) => (
                    <tr key={m.id} className={`oa-row ${m.enabled ? '' : 'opacity-60'}`}>
                      <td className="py-2.5 pl-4 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{m.name}</span>
                          {m.isCustom && (
                            <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                              自定义
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">
                          {m.code} · {m.category}
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-700">
                            {m.postCategory}
                          </span>
                          {m.applicableGrades.map((g) => (
                            <span
                              key={g}
                              className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D46B8]"
                            >
                              {g}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="max-w-[260px] px-2 py-2.5 text-slate-600">{m.formulaDesc}</td>
                      <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                        {m.defaultWeight}%
                      </td>
                      <td className="px-2 py-2.5 text-slate-600">{m.sourceType}</td>
                      <td className="px-2 py-2.5 text-center">
                        <Switch
                          aria-label={`${m.enabled ? '停用' : '启用'}${m.name}`}
                          size="small"
                          disabled={busyMetricId === m.id}
                          checked={m.enabled}
                          onChange={(checked) => void handleToggleMetricEnabled(m, checked)}
                        />
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={Boolean(busyMetricId)}
                            onClick={() => openMetricModal(m)}
                            className="rounded p-2 text-slate-500 hover:bg-[#EEF3FF] hover:text-[#2356D8] disabled:opacity-40"
                            aria-label="编辑指标"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <Popconfirm
                            title={`确认删除指标「${m.name}」？`}
                            okText="确认删除"
                            cancelText="取消"
                            okButtonProps={{ danger: true }}
                            disabled={Boolean(busyMetricId)}
                            onConfirm={async () => {
                              setBusyMetricId(m.id);
                              try {
                                await deleteCustomKpiMetric(m.id);
                                setReloadSeq((n) => n + 1);
                                pushToast(`已删除指标「${m.name}」`, 'info');
                              } catch {
                                pushToast('删除指标失败', 'error');
                              } finally {
                                setBusyMetricId(null);
                              }
                            }}
                          >
                            <button
                              type="button"
                              disabled={Boolean(busyMetricId)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626] disabled:opacity-40"
                              aria-label="删除指标"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </Popconfirm>
                        </div>
                      </td>
                    </tr>
                  ))
                  )}
                </tbody>
              </table>
            </div>
          </DataTableCard>
        </div>
      )}

      {/* 新增/编辑自定义 KPI 指标弹窗 */}
      <Modal
        open={metricModalOpen}
        onClose={() => !savingMetric && setMetricModalOpen(false)}
        title={editingMetricId ? '编辑 KPI 指标' : '新增自定义 KPI 指标'}
        icon={<Sliders className="h-4 w-4" />}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button type="button" disabled={savingMetric} onClick={() => setMetricModalOpen(false)} className="oa-btn-ghost h-8 px-3 text-xs">
              取消
            </button>
            <button type="button" disabled={savingMetric} onClick={() => void handleSaveMetric()} className="oa-btn-brand h-8 px-4 text-xs">
              {savingMetric && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{savingMetric ? '保存中...' : '保存指标'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">指标名称</label>
              <input aria-label="指标名称"
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="如：战略产品线签约占比"
                className="oa-input h-8 w-full text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">指标编码</label>
              <input aria-label="指标编码"
                value={mCode}
                onChange={(e) => setMCode(e.target.value)}
                placeholder="如：STRAT_SHARE"
                className="oa-input h-8 w-full font-mono text-xs uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">归属岗位</label>
              <select aria-label="归属岗位"
                value={mPost}
                onChange={(e) => setMPost(e.target.value as KpiPostCategory | '通用')}
                className="oa-input h-8 w-full text-xs"
              >
                {KPI_POST_CATEGORIES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
                <option value="通用">通用</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">默认权重(%)</label>
                <input aria-label="默认权重(%)"
                  type="number"
                  min={1}
                  max={100}
                  value={mWeight}
                  onChange={(e) => setMWeight(e.target.value)}
                  className="oa-input h-8 w-full text-right text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">单位</label>
                <input aria-label="单位"
                  value={mUnit}
                  onChange={(e) => setMUnit(e.target.value)}
                  className="oa-input h-8 w-full text-xs"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">适用职级</label>
            <div className="flex flex-wrap gap-1.5">
              {KPI_GRADE_LEVELS.map((g) => {
                const active = mGrades.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setMGrades((prev) =>
                        active ? prev.filter((x) => x !== g) : [...prev, g]
                      )
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                        : 'border-[#DCE4F0] bg-white text-slate-600'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">考核分类</label>
              <input aria-label="考核分类"
                value={mCategory}
                onChange={(e) => setMCategory(e.target.value)}
                className="oa-input h-8 w-full text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">评分来源</label>
              <select aria-label="评分来源"
                value={mSource}
                onChange={(e) => setMSource(e.target.value as '自动取数' | '主管评分')}
                className="oa-input h-8 w-full text-xs"
              >
                <option value="自动取数">自动取数</option>
                <option value="主管评分">主管评分</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">取数口径与评分规则</label>
            <textarea aria-label="取数口径与评分规则"
              rows={2}
              value={mFormula}
              onChange={(e) => setMFormula(e.target.value)}
              placeholder="说明统计口径、计算方式或扣分规则"
              className="oa-input w-full py-1.5 text-xs"
            />
          </div>
        </div>
      </Modal>

      {/* + 绩效拟定抽屉 */}
      <Drawer
        open={draftDrawerOpen}
        onClose={() => !submittingDraft && setDraftDrawerOpen(false)}
        title="绩效拟定"
        widthClass="max-w-2xl"
        footer={
          <div className="flex w-full justify-end gap-2">
            <button type="button" disabled={submittingDraft} onClick={() => setDraftDrawerOpen(false)} className="oa-btn-ghost h-8 px-3 text-xs">
              取消
            </button>
            <button type="button" disabled={submittingDraft || draftLoading || draftFailed || !draftCandidateMetrics.length} onClick={() => void handleSubmitDraft()} className="oa-btn-brand h-8 px-4 text-xs">
              {submittingDraft && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{submittingDraft ? '生成中...' : '生成考核单并排名'}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 min-[600px]:grid-cols-3 [&>div]:min-w-0">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">被考核人</label>
              <input aria-label="被考核人"
                value={draftEmpName}
                onChange={(e) => setDraftEmpName(e.target.value)}
                placeholder="输入员工姓名"
                className="oa-input h-8 w-full text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">所属部门</label>
              <input aria-label="所属部门"
                value={draftDept}
                onChange={(e) => setDraftDept(e.target.value)}
                className="oa-input h-8 w-full text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">考核岗位</label>
              <select aria-label="考核岗位"
                value={draftPost}
                onChange={(e) => {
                  const nextPost = e.target.value as KpiPostCategory;
                  const prevDefault = DEFAULT_DEPT_BY_POST[draftPost];
                  setDraftPost(nextPost);
                  if (!draftDept.trim() || draftDept === prevDefault) {
                    setDraftDept(DEFAULT_DEPT_BY_POST[nextPost]);
                  }
                }}
                className="oa-input h-8 w-full text-xs"
              >
                {KPI_POST_CATEGORIES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">考核职级</label>
              <select aria-label="考核职级"
                value={draftGrade}
                onChange={(e) => setDraftGrade(e.target.value as KpiGradeLevel)}
                className="oa-input h-8 w-full text-xs"
              >
                {KPI_GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">考核周期</label>
              <select aria-label="考核周期"
                value={draftPeriod}
                onChange={(e) => setDraftPeriod(e.target.value as KpiPeriodType)}
                className="oa-input h-8 w-full text-xs"
              >
                {KPI_PERIOD_TYPES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label className="mb-1 block font-semibold text-slate-700">审批人 / 截止日</label>
              <div className="flex gap-1.5">
                <input
                  aria-label="审批人"
                  value={draftApprover}
                  onChange={(e) => setDraftApprover(e.target.value)}
                  className="oa-input h-8 w-20 text-xs"
                />
                <input
                  aria-label="截止日"
                  type="date"
                  value={draftDeadline}
                  onChange={(e) => setDraftDeadline(e.target.value)}
                  className="oa-input h-8 min-w-0 flex-1 text-xs tabular-nums"
                />
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 font-semibold text-slate-700">
              从指标库勾选考核项 · {draftPost} · {draftGrade}
            </div>
            <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#DCE4F0] bg-white">
              {draftLoading ? (
                <div role="status" className="px-3 py-6 text-center text-slate-500">正在加载指标…</div>
              ) : draftFailed ? (
                <div role="alert" className="flex items-center justify-center gap-3 py-5">
                  指标加载失败
                  <button type="button" className="oa-btn-ghost h-8" onClick={() => setDraftRetry((n) => n + 1)}>重试</button>
                </div>
              ) : draftCandidateMetrics.length === 0 ? (
                <div className="py-6 text-center text-slate-400">
                  该岗位与职级暂无可用指标
                </div>
              ) : (
                draftCandidateMetrics.map((m) => {
                const state = selectedMetricMap[m.id] || {
                  checked: false,
                  weight: m.defaultWeight,
                  target: 100,
                  actual: 88,
                };
                return (
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                    <button
                      type="button"
                      aria-pressed={state.checked}
                      onClick={() =>
                        setSelectedMetricMap((prev) => ({
                          ...prev,
                          [m.id]: { ...state, checked: !state.checked },
                        }))
                      }
                      className="flex min-w-0 basis-full items-center gap-2 text-left sm:flex-1"
                    >
                      <span
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          state.checked
                            ? 'border-[#2356D8] bg-[#2356D8] text-white'
                            : 'border-[#CBD5E1] bg-white'
                        }`}
                      >
                        {state.checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className="truncate font-semibold text-slate-900">{m.name}</span>
                      <span className="text-[10.5px] text-slate-400">({m.unit})</span>
                    </button>
                    {state.checked && (
                      <div className="grid w-full grid-cols-3 gap-1.5 tabular-nums sm:flex sm:w-auto sm:items-center [&>span]:max-sm:row-start-1 [&>input]:max-sm:w-full [&>input]:min-w-0 [&>input]:px-1.5">
                        <span className="text-[10.5px] text-slate-400">权重</span>
                        <input
                          aria-label={`${m.name}权重`}
                          type="number"
                          min={5}
                          max={100}
                          value={state.weight}
                          onChange={(e) =>
                            setSelectedMetricMap((prev) => ({
                              ...prev,
                              [m.id]: { ...state, weight: Number(e.target.value) || 0 },
                            }))
                          }
                          className="oa-input h-7 w-14 text-right text-xs"
                        />
                        <span className="text-[10.5px] text-slate-400">目标</span>
                        <input
                          aria-label={`${m.name}目标`}
                          type="number"
                          min={0}
                          value={state.target}
                          onChange={(e) =>
                            setSelectedMetricMap((prev) => ({
                              ...prev,
                              [m.id]: { ...state, target: Math.max(0, Number(e.target.value) || 0) },
                            }))
                          }
                          className="oa-input h-7 w-16 text-right text-xs"
                        />
                        <span className="text-[10.5px] text-slate-400">实绩</span>
                        <input
                          aria-label={`${m.name}实绩`}
                          type="number"
                          min={0}
                          value={state.actual}
                          onChange={(e) =>
                            setSelectedMetricMap((prev) => ({
                              ...prev,
                              [m.id]: { ...state, actual: Math.max(0, Number(e.target.value) || 0) },
                            }))
                          }
                          className="oa-input h-7 w-16 text-right text-xs"
                        />
                      </div>
                    )}
                  </div>
                );
              })
              )}
            </div>
          </div>
        </div>
      </Drawer>

      {/* 考核明细查看抽屉 */}
      <Drawer
        open={Boolean(inspectRow)}
        onClose={() => setInspectRow(null)}
        title={inspectRow ? `${inspectRow.empName} · ${inspectRow.postCategory} · ${inspectRow.gradeLevel}` : ''}
        subtitle={inspectRow ? `${inspectRow.deptName} · ${inspectRow.periodType} ${inspectRow.periodValue}` : ''}
        badge={inspectRow ? <StatusBadge value={inspectRow.status} /> : undefined}
        widthClass="max-w-xl"
      >
        {inspectRow && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-[#DCE4F0] bg-[#F8FAFD] px-4 py-3">
              <div>
                <div className="text-[11px] text-slate-400">综合评分</div>
                <div className="text-2xl font-bold tabular-nums text-[#2356D8]">
                  {inspectRow.score.toFixed(1)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-400">同岗位组内排名</div>
                <div className="text-xl font-bold tabular-nums text-[#0F8A5F]">
                  第 {inspectRow.rankNo} 名
                </div>
              </div>
            </div>
            <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#DCE4F0] bg-white">
              {!inspectRow.items.length && <EmptyState title="暂无考核明细" />}
              {inspectRow.items.map((it) => (
                <div key={it.metricId} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="min-w-0 break-words">
                    <div className="font-semibold text-slate-900">{it.metricName}</div>
                    <div className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                      权重 {it.weight}% · 目标 {it.target}{it.unit} · 实际 {it.actual}{it.unit}
                    </div>
                  </div>
                  <span className="shrink-0 font-bold tabular-nums text-[#2356D8]">{it.score.toFixed(1)} 分</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
