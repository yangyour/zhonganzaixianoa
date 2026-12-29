import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Popconfirm } from 'antd';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Loader2,
  Pencil,
  Plus,
  Save,
  Target,
  Trash2,
} from 'lucide-react';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import { Modal } from '@/components/common/Modal';
import {
  FilterPillGroup,
  MetricBand,
  MetricTile,
  STRIPE_TONE_CHIP,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  KPI_GRADE_LEVELS,
  KPI_POST_CATEGORIES,
  deleteCustomKpiMetric,
  deleteCustomTargetProductLine,
  listCustomKpiMetrics,
  listCustomTargetProductLines,
  reorderCustomTargetProductLines,
  saveCustomTargetProductLine,
  saveKpiMetric,
  type CustomKpiMetricItem,
  type CustomTargetProductLine,
  type KpiGradeLevel,
  type KpiPostCategory,
} from '@/services/api/analyticsKpi.api';
import { useOAStore } from '@/store/OAStoreContext';

type SubTabKey = 'product_lines' | 'kpi_library';

export const TargetAndKpiRulesTab: React.FC = () => {
  const { pushToast } = useOAStore();
  const [subTab, setSubTab] = useState<SubTabKey>('product_lines');
  const [loading, setLoading] = useState(true);

  const [lines, setLines] = useState<CustomTargetProductLine[]>([]);
  const [lineNameDrafts, setLineNameDrafts] = useState<Record<string, string>>({});
  const [newLineCode, setNewLineCode] = useState('');
  const [newLineName, setNewLineName] = useState('');
  const [newLineUnit, setNewLineUnit] = useState('万元');
  const [lineBusy, setLineBusy] = useState(false);
  const [sortingLines, setSortingLines] = useState(false);

  const [metrics, setMetrics] = useState<CustomKpiMetricItem[]>([]);
  const [postFilter, setPostFilter] = useState<string>('全部');
  const [metricKw, setMetricKw] = useState('');
  const [metricModalOpen, setMetricModalOpen] = useState(false);
  const [editingMetric, setEditingMetric] = useState<CustomKpiMetricItem | null>(null);
  const [mCode, setMCode] = useState('');
  const [mName, setMName] = useState('');
  const [mCategory, setMCategory] = useState('业绩结果');
  const [mPost, setMPost] = useState<KpiPostCategory | '通用'>('销售');
  const [mGrades, setMGrades] = useState<KpiGradeLevel[]>(['初级', '中级', '高级', '组长']);
  const [mUnit, setMUnit] = useState('万元');
  const [mWeight, setMWeight] = useState(20);
  const [mSourceType, setMSourceType] = useState<'自动取数' | '主管评分'>('自动取数');
  const [mFormula, setMFormula] = useState('');
  const [metricSaving, setMetricSaving] = useState(false);

  const syncLineDrafts = useCallback((list: CustomTargetProductLine[]) => {
    const map: Record<string, string> = {};
    list.forEach((l) => {
      map[l.id] = l.name;
    });
    setLineNameDrafts(map);
  }, []);

  const [loadFailed, setLoadFailed] = useState(false);
  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [lineRes, kpiRes] = await Promise.all([
        listCustomTargetProductLines(),
        listCustomKpiMetrics('全部'),
      ]);
      setLines(lineRes.data);
      syncLineDrafts(lineRes.data);
      setMetrics(kpiRes.data);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载目标与 KPI 配置失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast, syncLineDrafts]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const enabledLineCount = useMemo(() => lines.filter((l) => l.enabled).length, [lines]);
  const enabledMetricCount = useMemo(() => metrics.filter((m) => m.enabled).length, [metrics]);

  const postFilterOptions = useMemo(
    () =>
      (['全部', ...KPI_POST_CATEGORIES, '通用'] as const).map((post) => ({
        value: post,
        label: post,
        count:
          post === '全部'
            ? metrics.length
            : metrics.filter((m) => m.postCategory === post || (post !== '通用' && m.postCategory === '通用')).length,
      })),
    [metrics]
  );

  const filteredMetrics = useMemo(() => {
    const kw = metricKw.trim().toLowerCase();
    return metrics.filter((m) => {
      if (postFilter !== '全部' && m.postCategory !== postFilter && m.postCategory !== '通用') {
        return false;
      }
      if (!kw) return true;
      return `${m.name} ${m.code} ${m.category} ${m.formulaDesc}`.toLowerCase().includes(kw);
    });
  }, [metrics, postFilter, metricKw]);

  const handleAddLine = async () => {
    const code = newLineCode.trim().toUpperCase();
    const name = newLineName.trim();
    if (!code || !name || lineBusy) {
      if (!code || !name) pushToast('请填写产品线编码和显示名称', 'warning');
      return;
    }
    setLineBusy(true);
    try {
      await saveCustomTargetProductLine({
        code,
        name,
        unit: newLineUnit.trim() || '万元',
        enabled: true,
      });
      const refreshed = await listCustomTargetProductLines();
      setLines(refreshed.data);
      syncLineDrafts(refreshed.data);
      setNewLineCode('');
      setNewLineName('');
      pushToast(`已新增产品线列「${name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '新增失败', 'error');
    } finally {
      setLineBusy(false);
    }
  };

  const handleToggleLine = async (item: CustomTargetProductLine, enabled: boolean) => {
    try {
      await saveCustomTargetProductLine({ ...item, enabled });
      setLines((prev) => prev.map((x) => (x.id === item.id ? { ...x, enabled } : x)));
      pushToast(enabled ? `已启用「${item.name}」` : `已停用「${item.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新失败', 'error');
    }
  };

  const handleRenameLine = async (item: CustomTargetProductLine) => {
    if (sortingLines) return;
    const trimmed = (lineNameDrafts[item.id] ?? item.name).trim();
    if (!trimmed) {
      setLineNameDrafts((prev) => ({ ...prev, [item.id]: item.name }));
      return;
    }
    if (trimmed === item.name) return;
    try {
      await saveCustomTargetProductLine({ ...item, name: trimmed });
      setLines((prev) => prev.map((x) => (x.id === item.id ? { ...x, name: trimmed } : x)));
      pushToast('已更新产品线名称', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新失败', 'error');
    }
  };

  const handleMoveLine = async (idx: number, dir: -1 | 1) => {
    if (sortingLines) return;
    const target = idx + dir;
    if (target < 0 || target >= lines.length) return;
    setSortingLines(true);
    const next = [...lines];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setLines(next.map((item, i) => ({ ...item, sortOrder: i + 1 })));
    try {
      await reorderCustomTargetProductLines(next.map((x) => x.id));
    } catch {
      setLines(lines);
      pushToast('排序保存失败，已还原', 'error');
    } finally {
      setSortingLines(false);
    }
  };

  const handleDeleteLine = async (item: CustomTargetProductLine) => {
    if (lines.length <= 1) {
      pushToast('至少保留 1 个产品线指标列', 'warning');
      return;
    }
    try {
      await deleteCustomTargetProductLine(item.id);
      setLines((prev) => prev.filter((x) => x.id !== item.id));
      pushToast(`已删除「${item.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const openMetricModal = (item?: CustomKpiMetricItem) => {
    if (item) {
      setEditingMetric(item);
      setMCode(item.code);
      setMName(item.name);
      setMCategory(item.category);
      setMPost(item.postCategory);
      setMGrades([...item.applicableGrades]);
      setMUnit(item.unit);
      setMWeight(item.defaultWeight);
      setMSourceType(item.sourceType);
      setMFormula(item.formulaDesc);
    } else {
      setEditingMetric(null);
      setMCode(`KPI_${Date.now().toString(36).slice(-4).toUpperCase()}`);
      setMName('');
      setMCategory('业绩结果');
      setMPost(postFilter !== '全部' ? (postFilter as KpiPostCategory | '通用') : '销售');
      setMGrades(['初级', '中级', '高级', '组长']);
      setMUnit('万元');
      setMWeight(20);
      setMSourceType('自动取数');
      setMFormula('');
    }
    setMetricModalOpen(true);
  };

  const toggleGrade = (grade: KpiGradeLevel) => {
    setMGrades((prev) =>
      prev.includes(grade)
        ? prev.length > 1
          ? prev.filter((g) => g !== grade)
          : prev
        : [...prev, grade]
    );
  };

  const handleSaveMetric = async () => {
    if (metricSaving) return;
    if (!mCode.trim() || !mName.trim() || metricSaving) {
      if (!mCode.trim() || !mName.trim()) pushToast('请填写指标编码和指标名称', 'warning');
      return;
    }
    setMetricSaving(true);
    try {
      await saveKpiMetric({
        id: editingMetric?.id,
        code: mCode.trim().toUpperCase(),
        name: mName.trim(),
        category: mCategory.trim() || '业绩结果',
        postCategory: mPost,
        applicableGrades: mGrades,
        unit: mUnit.trim() || '分',
        defaultWeight: Math.max(1, Math.min(100, Number(mWeight) || 20)),
        formulaDesc: mFormula.trim() || '按周期实绩与目标核算',
        sourceType: mSourceType,
        isCustom: editingMetric ? editingMetric.isCustom : true,
        enabled: editingMetric ? editingMetric.enabled : true,
      });
      const refreshed = await listCustomKpiMetrics('全部');
      setMetrics(refreshed.data);
      setMetricModalOpen(false);
      pushToast(editingMetric ? '指标已更新' : '已新增自定义 KPI 指标', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存指标失败', 'error');
    } finally {
      setMetricSaving(false);
    }
  };

  const handleToggleMetric = async (item: CustomKpiMetricItem, enabled: boolean) => {
    try {
      await saveKpiMetric({ ...item, enabled });
      setMetrics((prev) => prev.map((x) => (x.id === item.id ? { ...x, enabled } : x)));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新状态失败', 'error');
    }
  };

  const handleDeleteMetric = async (item: CustomKpiMetricItem) => {
    try {
      await deleteCustomKpiMetric(item.id);
      setMetrics((prev) => prev.filter((x) => x.id !== item.id));
      pushToast(`已删除指标「${item.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  if (loadFailed && !loading) {
    return (
      <div role="alert" className="flex flex-col items-center gap-4 py-14 text-sm text-slate-600">
        目标与 KPI 配置加载失败
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => void loadAll()}>重新加载</button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4 px-3 pb-6 pt-3 sm:px-4 lg:px-6" aria-busy="true">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <span key={i} className="oa-skeleton h-[84px] rounded-xl" />
          ))}
        </div>
        <span className="oa-skeleton block h-72 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <MetricBand cols={3}>
        <MetricTile
          label="目标产品线指标列"
          value={`${enabledLineCount} / ${lines.length}`}
          unit="列启用"
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          progress={lines.length ? Math.round((enabledLineCount / lines.length) * 100) : 0}
          active={subTab === 'product_lines'}
          onClick={() => setSubTab('product_lines')}
        />
        <MetricTile
          label="自定义 KPI 指标库"
          value={`${enabledMetricCount} / ${metrics.length}`}
          unit="项启用"
          icon={<Award className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={metrics.length ? Math.round((enabledMetricCount / metrics.length) * 100) : 0}
          active={subTab === 'kpi_library'}
          onClick={() => setSubTab('kpi_library')}
        />
        <MetricTile
          label="多岗位分级矩阵"
          value={`${KPI_POST_CATEGORIES.length} × ${KPI_GRADE_LEVELS.length}`}
          unit="岗位·职级"
          icon={<Award className="h-3.5 w-3.5" />}
          tone="teal"
          active={subTab === 'kpi_library'}
          onClick={() => setSubTab('kpi_library')}
        />
      </MetricBand>

      <div className="space-y-4 px-3 sm:px-4 lg:px-6">
        <SegmentedTabs
          value={subTab}
          onChange={(v) => setSubTab(v as SubTabKey)}
          layoutId="target-kpi-rules-subtabs"
          options={[
            { value: 'product_lines', label: '目标产品线列配置', count: lines.length },
            { value: 'kpi_library', label: '多岗位分级 KPI 指标库', count: metrics.length },
          ]}
        />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={subTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            {subTab === 'product_lines' && (
              <SurfaceCard
                title="目标管理 · 自定义产品线指标列"
                icon={<Target className="h-3.5 w-3.5" />}
                tone="brand"
                badge={`${enabledLineCount} 列生效`}
                badgeTone="brand"
              >
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap items-center gap-2 border-b border-[#EDF2F7] pb-4">
                    <input
                      value={newLineCode}
                      onChange={(e) => setNewLineCode(e.target.value)}
                      placeholder="编码，如 XDR"
                      className="oa-input h-8 w-32 py-0 font-mono text-xs uppercase"
                    />
                    <input
                      value={newLineName}
                      onChange={(e) => setNewLineName(e.target.value)}
                      onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === 'Enter') void handleAddLine(); }}
                      placeholder="产品线名称，如 XDR 扩展检测"
                      className="oa-input h-8 min-w-[200px] flex-1 max-w-xs py-0 text-xs"
                    />
                    <input
                      value={newLineUnit}
                      onChange={(e) => setNewLineUnit(e.target.value)}
                      placeholder="单位"
                      className="oa-input h-8 w-20 py-0 text-center text-xs"
                    />
                    <button
                      type="button"
                      disabled={sortingLines || lineBusy || !newLineCode.trim() || !newLineName.trim()}
                      onClick={() => void handleAddLine()}
                      className="oa-btn-brand h-8 px-3.5 text-xs active:scale-[0.98] disabled:opacity-45"
                    >
                      {lineBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      新增产品线列
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <th className="w-16 py-2.5 text-left">序号</th>
                          <th className="w-36 py-2.5 text-left">产品线编码</th>
                          <th className="py-2.5 text-left">显示名称</th>
                          <th className="w-24 py-2.5 text-left">计量单位</th>
                          <th className="w-24 py-2.5 text-center">启用</th>
                          <th className="w-28 py-2.5 text-right">排序与操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {lines.map((line, idx) => (
                          <tr
                            key={line.id}
                            className={`transition-colors hover:bg-[#FAFBFD] ${line.enabled ? '' : 'opacity-55'}`}
                          >
                            <td className="py-2.5">
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#F3F6FA] font-mono text-[10.5px] font-bold tabular-nums text-slate-500">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                            </td>
                            <td className="py-2.5">
                              <span className="rounded-md border border-[#E2E8F0] bg-[#FAFBFD] px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                                {line.code}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3">
                              <input
                                type="text"
                                aria-label={`编辑${line.code}产品线名称`} disabled={sortingLines} value={lineNameDrafts[line.id] ?? line.name}
                                onChange={(e) =>
                                  setLineNameDrafts((prev) => ({ ...prev, [line.id]: e.target.value }))
                                }
                                onBlur={() => void handleRenameLine(line)}
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing) return;
                              if (e.key === 'Enter') e.currentTarget.blur();
                              if (e.key === 'Escape') {
                                e.stopPropagation();
                                setLineNameDrafts((prev) => ({ ...prev, [line.id]: line.name }));
                              }
                                }}
                                className="oa-input h-8 max-w-xs py-0 text-xs font-semibold"
                              />
                            </td>
                            <td className="py-2.5 text-slate-600">{line.unit}</td>
                            <td className="py-2.5 text-center">
                              <SpringSwitch
                                disabled={sortingLines} checked={line.enabled}
                                onChange={(checked) => void handleToggleLine(line, checked)}
                                ariaLabel={`启用 ${line.name}`}
                              />
                            </td>
                            <td className="py-2.5 text-right">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={sortingLines || idx === 0}
                                  onClick={() => void handleMoveLine(idx, -1)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                                  title="上移"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={sortingLines || idx === lines.length - 1}
                                  onClick={() => void handleMoveLine(idx, 1)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                                  title="下移"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <Popconfirm
                                  title={`删除产品线「${line.name}」？`}
                                  okText="删除"
                                  cancelText="取消"
                                  okButtonProps={{ danger: true }}
                                  disabled={sortingLines || lines.length <= 1}
                                  onConfirm={() => handleDeleteLine(line)}
                                >
                                  <button
                                    type="button"
                                    disabled={sortingLines || lines.length <= 1}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-25"
                                    title="删除"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </Popconfirm>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </SurfaceCard>
            )}

            {subTab === 'kpi_library' && (
              <SurfaceCard
                title="多岗位 × 分职级自定义 KPI 指标库"
                icon={<Award className="h-3.5 w-3.5" />}
                tone="emerald"
                badge={`${filteredMetrics.length} / ${metrics.length} 项`}
                badgeTone="emerald"
                extra={
                  <div className="flex flex-wrap items-center gap-2">
                    <SearchPillInput
                      value={metricKw}
                      onChange={setMetricKw}
                      placeholder="搜索指标名称或编码"
                      widthClass="w-44 sm:w-52"
                    />
                    <button
                      type="button"
                      onClick={() => openMetricModal()}
                      className="oa-btn-brand h-8 px-3 text-xs active:scale-[0.98]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      新增指标
                    </button>
                  </div>
                }
              >
                <div className="space-y-3.5 text-xs">
                  <div className="border-b border-[#EDF2F7] pb-3">
                    <FilterPillGroup
                      options={postFilterOptions}
                      value={postFilter}
                      onChange={setPostFilter}
                      layoutId="kpi-lib-post-pills"
                    />
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <th className="py-2.5 pr-3 text-left">指标名称与口径</th>
                          <th className="w-24 py-2.5 pr-3 text-left">适用岗位</th>
                          <th className="w-44 py-2.5 pr-3 text-left">适用职级</th>
                          <th className="w-28 py-2.5 pr-3 text-left">取数方式</th>
                          <th className="w-28 py-2.5 pr-3 text-left">默认权重</th>
                          <th className="w-16 py-2.5 text-center">启用</th>
                          <th className="w-20 py-2.5 text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {filteredMetrics.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-500">
                            {metricKw || postFilter !== '全部' ? (
                              <div className="flex items-center justify-center gap-2">
                                没有匹配的指标
                                <button type="button" className="oa-btn-ghost h-8 px-3" onClick={() => { setMetricKw(''); setPostFilter('全部'); }}>清空筛选</button>
                              </div>
                            ) : '暂无指标'}
                          </td>
                        </tr>
                      )}
                      {filteredMetrics.map((m) => (
                          <tr
                            key={m.id}
                            className={`transition-colors hover:bg-[#FAFBFD] ${m.enabled ? '' : 'opacity-55'}`}
                          >
                            <td className="py-3 pr-3">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-slate-900">{m.name}</span>
                                <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
                                  {m.code}
                                </span>
                                <span className="text-[11px] text-slate-400">{m.category}</span>
                              </div>
                              {m.formulaDesc && (
                                <div className="mt-0.5 max-w-[360px] truncate text-[11px] text-slate-500">
                                  {m.formulaDesc}
                                </div>
                              )}
                            </td>
                            <td className="py-3 pr-3">
                              <span className="inline-flex rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                {m.postCategory}
                              </span>
                            </td>
                            <td className="py-3 pr-3">
                              <div className="flex flex-wrap gap-1">
                                {m.applicableGrades.map((g) => (
                                  <span
                                    key={g}
                                    className="rounded-md border border-[#C7D8FE] bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]"
                                  >
                                    {g}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="py-3 pr-3">
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10.5px] font-semibold ${
                                  m.sourceType === '自动取数'
                                    ? STRIPE_TONE_CHIP.emerald
                                    : STRIPE_TONE_CHIP.amber
                                }`}
                              >
                                {m.sourceType}
                              </span>
                            </td>
                            <td className="py-3 pr-3">
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#E2E8F0]">
                                  <div
                                    className="h-full rounded-full bg-[#2356D8]"
                                    style={{ width: `${Math.min(100, m.defaultWeight)}%` }}
                                  />
                                </div>
                                <span className="font-mono font-semibold tabular-nums text-slate-800">
                                  {m.defaultWeight}%
                                </span>
                              </div>
                            </td>
                            <td className="py-3 text-center">
                              <SpringSwitch
                                checked={m.enabled}
                                onChange={(checked) => void handleToggleMetric(m, checked)}
                                ariaLabel={`启用指标 ${m.name}`}
                              />
                            </td>
                            <td className="py-3 text-right">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => openMetricModal(m)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                                  title="编辑指标"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <Popconfirm
                                  title={`删除指标「${m.name}」？`}
                                  okText="删除"
                                  cancelText="取消"
                                  okButtonProps={{ danger: true }}
                                  onConfirm={() => handleDeleteMetric(m)}
                                >
                                  <button
                                    type="button"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                                    title="删除指标"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </Popconfirm>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </SurfaceCard>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <Modal
        open={metricModalOpen}
        onClose={() => !metricSaving && setMetricModalOpen(false)}
        title={editingMetric ? `编辑 KPI 指标 · ${editingMetric.name}` : '新增自定义 KPI 指标'}
        icon={<Award className="h-4 w-4" />}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={metricSaving}
              onClick={() => setMetricModalOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={metricSaving}
              onClick={() => void handleSaveMetric()}
              className="oa-btn-brand text-xs active:scale-[0.98]"
            >
              {metricSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              保存指标
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="block font-medium text-slate-600">指标编码 *</span>
              <input
                autoFocus aria-required="true" value={mCode}
                onChange={(e) => setMCode(e.target.value)}
                className="oa-input h-9 py-0 font-mono text-xs uppercase"
              />
            </label>
            <label className="space-y-1.5">
              <span className="block font-medium text-slate-600">指标名称 *</span>
              <input
                aria-required="true" value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="如 新产品线突破额"
                className="oa-input h-9 py-0 text-xs"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1.5">
              <span className="block font-medium text-slate-600">适用岗位</span>
              <select
                value={mPost}
                onChange={(e) => setMPost(e.target.value as KpiPostCategory | '通用')}
                className="oa-input h-9 py-0 text-xs"
              >
                {KPI_POST_CATEGORIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
                <option value="通用">通用</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="block font-medium text-slate-600">考核分类</span>
              <input
                value={mCategory}
                onChange={(e) => setMCategory(e.target.value)}
                className="oa-input h-9 py-0 text-xs"
              />
            </label>
            <label className="space-y-1.5">
              <span className="block font-medium text-slate-600">取数方式</span>
              <select
                value={mSourceType}
                onChange={(e) => setMSourceType(e.target.value as '自动取数' | '主管评分')}
                className="oa-input h-9 py-0 text-xs"
              >
                <option value="自动取数">自动取数</option>
                <option value="主管评分">主管评分</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="block font-medium text-slate-600">默认权重</span>
              <div className="relative">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={mWeight}
                  onChange={(e) => setMWeight(Number(e.target.value) || 10)}
                  className="oa-input h-9 py-0 pr-7 text-xs font-semibold tabular-nums"
                />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400">
                  %
                </span>
              </div>
            </label>
            <label className="space-y-1.5">
              <span className="block font-medium text-slate-600">计量单位</span>
              <input
                value={mUnit}
                onChange={(e) => setMUnit(e.target.value)}
                placeholder="万元 / % / 家 / 分"
                className="oa-input h-9 py-0 text-xs"
              />
            </label>
          </div>
          <div className="space-y-1.5">
            <span className="block font-medium text-slate-600">适用职级</span>
            <div className="flex flex-wrap gap-2">
              {KPI_GRADE_LEVELS.map((g) => {
                const active = mGrades.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={active} onClick={() => toggleGrade(g)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition active:scale-[0.98] ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                        : 'border-[#DCE4F0] bg-white text-slate-600 hover:border-[#B6C8E2]'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block space-y-1.5">
            <span className="block font-medium text-slate-600">口径与评分说明</span>
            <textarea
              rows={2}
              value={mFormula}
              onChange={(e) => setMFormula(e.target.value)}
              placeholder="输入指标取数口径或评分规则"
              className="oa-input px-3 py-2 text-xs leading-relaxed"
            />
          </label>
        </div>
      </Modal>
    </div>
  );
};
