import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { InputNumber } from 'antd';
import type { EChartsOption } from 'echarts';
import {
  CheckCircle2,
  Download,
  Edit3,
  Lightbulb,
  RefreshCw,
  Save,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { EChart, OA_CHART_COLORS } from '@/components/common/EChart';
import { RingGauge } from '@/components/ui/DataVizKit';
import {
  assetChannelApi,
  type ChannelAiLifecycleReport,
  type LifecycleMatrixRule,
} from '@/services/api/assetChannel.api';
import { exportSafeCsv } from '@/utils/exportCsv';

interface ChannelAiLifecyclePanelProps {
  partnerId: string;
  operatorName: string;
  canManage: boolean;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

const STAGE_STYLE: Record<'引入期' | '成熟期' | '转型期', string> = {
  引入期: 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]',
  成熟期: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200',
  转型期: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200',
};

export const ChannelAiLifecyclePanel: React.FC<ChannelAiLifecyclePanelProps> = ({
  partnerId,
  operatorName,
  canManage,
  onToast,
}) => {
  const [report, setReport] = useState<ChannelAiLifecycleReport | null>(null);
  const [rules, setRules] = useState<LifecycleMatrixRule[]>([]);
  const [draftRules, setDraftRules] = useState<LifecycleMatrixRule[]>([]);
  const [editingMatrix, setEditingMatrix] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const requestSeq = React.useRef(0);

  const loadAll = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError('');
    setReport(null);
    setEditingMatrix(false);
    try {
      const [r, m] = await Promise.all([
        assetChannelApi.evaluateChannelAiLifecycle(partnerId, operatorName, false),
        assetChannelApi.getLifecycleMatrixRules(),
      ]);
      if (seq !== requestSeq.current) return;
      setReport(r);
      setRules(m);
      setDraftRules(m.map((x) => ({ ...x })));
    } catch (err) {
      if (seq !== requestSeq.current) return;
      const msg = err instanceof Error ? err.message : '加载生命周期评估失败';
      setLoadError(msg);
      onToast(msg, 'error');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [partnerId, operatorName, onToast]);

  useEffect(() => {
    void loadAll();
    return () => { requestSeq.current += 1; };
  }, [loadAll]);

  const handleRegenerate = async () => {
    if (evaluating || !canManage) return;
    setEvaluating(true);
    try {
      const next = await assetChannelApi.evaluateChannelAiLifecycle(partnerId, operatorName, true);
      setReport(next);
      onToast('已重新生成渠道生命周期评估报表', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '重新生成评估报表失败', 'error');
    } finally {
      setEvaluating(false);
    }
  };

  const weightSum = useMemo(
    () => (editingMatrix ? draftRules : rules).reduce((s, r) => s + Number(r.weightPct || 0), 0),
    [editingMatrix, draftRules, rules]
  );

  const handleExportReport = () => {
    if (!report) return;
    exportSafeCsv(
      `渠道生命周期评估_${report.lifecycleStage}`,
      ['评估维度', '权重(%)', '阶段判定', '得分', '评估依据'],
      [
        ...report.dimensionScores.map((d) => [
          d.dimensionName,
          d.weightPct,
          d.stageHint,
          d.score,
          d.evidence,
        ]),
        ['综合结论', 100, report.lifecycleStage, report.healthScore, report.executiveSummary],
      ]
    );
    onToast('已导出渠道生命周期评估报表', 'success');
  };

  const handleSaveMatrix = async () => {
    if (savingRules) return;
    if (weightSum !== 100) {
      onToast(`当前 7 维权重合计为 ${weightSum}%，请调整为 100% 后保存`, 'warning');
      return;
    }
    const invalidRule = draftRules.find(
      (r) => !r.introCriteria.trim() || !r.matureCriteria.trim() || !r.transformCriteria.trim()
    );
    if (invalidRule) {
      onToast(`请完善「${invalidRule.dimensionName}」各阶段评估标准`, 'warning');
      return;
    }
    setSavingRules(true);
    let rulesSaved = false;
    try {
      const saved = await assetChannelApi.saveLifecycleMatrixRules(draftRules);
      rulesSaved = true;
      setRules(saved);
      setDraftRules(saved.map((x) => ({ ...x })));
      setEditingMatrix(false);
      const nextReport = await assetChannelApi.evaluateChannelAiLifecycle(partnerId, operatorName, true);
      setReport(nextReport);
      onToast('评估标准已保存', 'success');
    } catch (err) {
      onToast(rulesSaved ? '规则已保存，请重新生成评估报告' : err instanceof Error ? err.message : '保存评估标准失败', 'error');
    } finally {
      setSavingRules(false);
    }
  };

  const radarOption = useMemo<EChartsOption>(() => {
    const dims = report?.dimensionScores ?? [];
    return {
      tooltip: { trigger: 'item', backgroundColor: '#fff', borderColor: '#DCE3EE', textStyle: { color: '#0F172A', fontSize: 11 } },
      radar: {
        radius: '68%',
        splitNumber: 4,
        indicator: dims.map((d) => ({ name: d.dimensionName, max: 100 })),
        axisName: { color: '#475569', fontSize: 11, fontWeight: 600 },
        splitLine: { lineStyle: { color: '#E2E8F0' } },
        splitArea: { areaStyle: { color: ['#FFFFFF', '#F7F9FC'] } },
      },
      series: [
        {
          type: 'radar',
          symbolSize: 5,
          lineStyle: { color: OA_CHART_COLORS.cobalt, width: 2 },
          itemStyle: { color: OA_CHART_COLORS.cobalt },
          areaStyle: { color: 'rgba(35, 86, 216, 0.14)' },
          data: [{ value: dims.map((d) => d.score), name: '维度得分' }],
        },
      ],
    };
  }, [report]);

  const updateDraftRule = (
    idx: number,
    field: keyof Pick<LifecycleMatrixRule, 'weightPct' | 'introCriteria' | 'matureCriteria' | 'transformCriteria'>,
    val: string | number
  ) => {
    setDraftRules((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: val } : item))
    );
  };

  if (loading && !report) {
    return (
      <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
        <div className="h-6 w-48 animate-pulse rounded bg-slate-100" />
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-40 animate-pulse rounded-lg bg-slate-100 lg:col-span-2" />
        </div>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="rounded-xl border border-[#E2E8F0] bg-white py-10 text-center text-xs text-slate-500">
        <div>{loadError || '暂无生命周期评估报表'}</div>
        <button type="button" onClick={() => void loadAll()} className="oa-btn-ghost mt-3 h-8 px-3 text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          重新加载
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {/* 上半部：AI 渠道生命周期评估报表 */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#2356D8]" />
            <span className="text-[13.5px] font-bold text-slate-900">AI 渠道生命周期评估报表</span>
            <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STAGE_STYLE[report.lifecycleStage]}`}>
              {report.lifecycleStage}
            </span>
            <span className="whitespace-nowrap rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
              {report.cooperationIntensity}
            </span>
            <span className="text-[11px] tabular-nums text-slate-400">更新于 {report.createdAt}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportReport}
              className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              导出报表
            </button>
            {canManage && (
              <button
                type="button"
                disabled={evaluating || savingRules}
                onClick={() => void handleRegenerate()}
                className="oa-btn-brand h-8 whitespace-nowrap px-3 text-xs disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${evaluating ? 'animate-spin' : ''}`} />
                {evaluating ? '评估中...' : '重新生成评估报表'}
              </button>
            )}
          </div>
        </div>

        {/* 核心指标与雷达图 */}
        <div className="mt-3.5 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-3 lg:col-span-4">
            <div className="flex items-center gap-4">
              <RingGauge
                value={report.healthScore}
                size={84}
                strokeWidth={7}
                color={report.healthScore >= 80 ? '#0F8A5F' : report.healthScore >= 65 ? '#2356D8' : '#D97706'}
                label="健康分"
              />
              <div className="space-y-1.5 tabular-nums">
                <div className="text-[11px] text-slate-400">2026 同比增速</div>
                <div
                  className={`flex items-center gap-1 text-[18px] font-bold ${
                    report.yoyGrowthPct >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                  }`}
                >
                  {report.yoyGrowthPct >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                  {report.yoyGrowthPct >= 0 ? '+' : ''}
                  {report.yoyGrowthPct}%
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  {report.yearlySales.map((ys) => (
                    <span key={ys.year}>
                      {ys.year}: <strong className="text-slate-800">{ys.amount}万</strong>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <p className="rounded-lg bg-[#F7F9FC] p-3 leading-relaxed text-slate-700">
              {report.executiveSummary}
            </p>
          </div>

          <div className="h-[200px] lg:col-span-4">
            <EChart option={radarOption} height={200} />
          </div>

          <div className="space-y-2 lg:col-span-4">
            {report.dimensionScores.map((d) => (
              <div key={d.dimensionCode} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="font-medium text-slate-700">
                    {d.dimensionName} <span className="text-[10.5px] text-slate-400">({d.weightPct}%)</span>
                  </span>
                  <span className="flex items-center gap-1.5 tabular-nums">
                    <span className="text-[10.5px] text-slate-400">{d.stageHint}</span>
                    <strong className="text-slate-900">{d.score}</strong>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#EDF2F7]">
                  <div
                    className={`h-full rounded-full ${
                      d.score >= 82 ? 'bg-[#0F8A5F]' : d.score >= 68 ? 'bg-[#2356D8]' : 'bg-[#D97706]'
                    }`}
                    style={{ width: `${Math.min(100, d.score)}%` }}
                  />
                </div>
                {d.evidence && (
                  <div className="truncate text-[10.5px] text-slate-400" title={d.evidence}>
                    {d.evidence}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 行动建议 */}
        <div className="mt-4 border-t border-[#EDF2F7] pt-3">
          <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-800">
            <Lightbulb className="h-3.5 w-3.5 text-[#D97706]" />
            <span>合作推进建议</span>
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            {report.actionSuggestions.map((sg, idx) => (
              <div key={idx} className="flex items-start gap-2 rounded-lg bg-[#F7F9FC] px-3 py-2 text-slate-700">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                <span className="leading-relaxed">{sg}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 下半部：可在线编辑的 7 维度 × 3 阶段标准评估矩阵 */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-slate-900">
              7 维度 × 3 阶段标准评估矩阵
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                weightSum === 100
                  ? 'bg-emerald-50 text-[#0F8A5F]'
                  : 'bg-rose-50 text-[#DC2626]'
              }`}
            >
              权重合计 {weightSum}%
            </span>
          </div>
          {canManage && (
            <div className="flex items-center gap-1.5">
              {editingMatrix ? (
                <>
                  <button
                    type="button"
                    disabled={savingRules}
                    onClick={() => {
                      setDraftRules(rules.map((x) => ({ ...x })));
                      setEditingMatrix(false);
                    }}
                    className="oa-btn-ghost h-7 px-2.5 text-xs disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={savingRules || evaluating}
                    onClick={() => void handleSaveMatrix()}
                    className="oa-btn-brand h-7 px-3 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingRules ? '保存中...' : '保存规则'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={evaluating}
                  onClick={() => setEditingMatrix(true)}
                  className="oa-btn-ghost h-7 px-2.5 text-xs"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  编辑矩阵
                </button>
              )}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-[11.5px]">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] font-semibold text-slate-500">
                <th className="w-[82px] px-3 py-2">维度</th>
                <th className="w-[74px] px-2.5 py-2 text-center">权重</th>
                <th className="px-3 py-2 text-[#2356D8]">引入期标准</th>
                <th className="px-3 py-2 text-[#0F8A5F]">成熟期标准</th>
                <th className="px-3 py-2 text-[#B45309]">转型期标准</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {(editingMatrix ? draftRules : rules).map((rule, idx) => (
                <tr key={rule.id} className="align-top hover:bg-[#FAFBFD]">
                  <td className="sticky left-0 bg-white px-3 py-2.5 font-semibold text-slate-900">{rule.dimensionName}</td>
                  <td className="px-2.5 py-2 text-center tabular-nums">
                    {editingMatrix ? (
                      <InputNumber
                        size="small"
                        min={5}
                        max={40}
                        precision={0}
                        aria-label={`${rule.dimensionName}权重`} disabled={savingRules}
                        value={rule.weightPct}
                        onChange={(v) => updateDraftRule(idx, 'weightPct', v === null ? 0 : Math.max(0, Number(v)))}
                        className="!w-16 tabular-nums"
                      />
                    ) : (
                      <span className="font-semibold text-slate-700">{rule.weightPct}%</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    {editingMatrix ? (
                      <textarea
                        rows={2}
                        aria-label={`${rule.dimensionName}引入期标准`} disabled={savingRules}
                        value={rule.introCriteria}
                        onChange={(e) => updateDraftRule(idx, 'introCriteria', e.target.value)}
                        className="oa-input min-h-[48px] resize-none py-1 text-[11px]"
                      />
                    ) : (
                      rule.introCriteria
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    {editingMatrix ? (
                      <textarea
                        rows={2}
                        aria-label={`${rule.dimensionName}成熟期标准`} disabled={savingRules}
                        value={rule.matureCriteria}
                        onChange={(e) => updateDraftRule(idx, 'matureCriteria', e.target.value)}
                        className="oa-input min-h-[48px] resize-none py-1 text-[11px]"
                      />
                    ) : (
                      rule.matureCriteria
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    {editingMatrix ? (
                      <textarea
                        rows={2}
                        aria-label={`${rule.dimensionName}转型期标准`} disabled={savingRules}
                        value={rule.transformCriteria}
                        onChange={(e) => updateDraftRule(idx, 'transformCriteria', e.target.value)}
                        className="oa-input min-h-[48px] resize-none py-1 text-[11px]"
                      />
                    ) : (
                      rule.transformCriteria
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
