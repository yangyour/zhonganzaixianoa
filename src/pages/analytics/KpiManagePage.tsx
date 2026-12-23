import React, { useMemo, useState } from 'react';
import { Award, Plus, Target, TrendingUp } from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { CategoryBar } from '@/components/ui/DataVizKit';
import {
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
} from '@/components/ui/StripeKit';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';

interface KpiMetricItem {
  id: string;
  type: string;
  kpi: string;
  weight: number;
  baseline: number;
  target: number;
  unit: string;
  capped: boolean;
  actual: number;
  desc: string;
}

export const KpiManagePage: React.FC = () => {
  const { openStartWorkflow, pushToast } = useOAStore();
  const [metrics, setMetrics] = useState<KpiMetricItem[]>([
    { id: 'k1', type: '业绩指标', kpi: '季度销售签约总额', weight: 40, baseline: 1200, target: 1800, unit: '万', capped: false, actual: 2124, desc: '按财务确认签约含税总额统计' },
    { id: 'k2', type: '战略指标', kpi: '战略产品线占比', weight: 25, baseline: 55, target: 75, unit: '%', capped: true, actual: 82, desc: '华为/深信服/IPG 合同额占比' },
    { id: 'k3', type: '回款指标', kpi: '应收回款达成率', weight: 20, baseline: 70, target: 90, unit: '%', capped: true, actual: 86, desc: '按期回款 / 到期应收' },
    { id: 'k4', type: '质量指标', kpi: '客户评价与日报执行', weight: 15, baseline: 85, target: 95, unit: '分', capped: true, actual: 96, desc: '综合五维评分与跟进规范' },
  ]);

  const computed = useMemo(() => {
    const rows = metrics.map((m) => {
      const rawRate = m.target > 0 ? (m.actual / m.target) * 100 : 0;
      const effectiveRate = m.capped ? Math.min(100, rawRate) : Math.min(130, rawRate);
      const score = (effectiveRate / 100) * m.weight;
      return { ...m, rawRate, score };
    });
    const totalScore = rows.reduce((s, r) => s + r.score, 0);
    return { rows, totalScore };
  }, [metrics]);

  const totalWeight = metrics.reduce((s, m) => s + m.weight, 0);
  const avgRate = computed.rows.length
    ? Math.round(computed.rows.reduce((s, r) => s + r.rawRate, 0) / computed.rows.length)
    : 0;

  return (
    <PageShell>
      <MetricBand cols={3}>
        <MetricTile
          label="考核指标项数"
          value={metrics.length}
          unit={`总权重 ${totalWeight}%`}
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="实时综合得分"
          value={computed.totalScore.toFixed(1)}
          unit="分"
          icon={<Award className="h-3.5 w-3.5" />}
          tone="emerald"
          sparkline={[82, 86, 89, 93, 97, Number(computed.totalScore.toFixed(1))]}
          highlight
        />
        <MetricTile
          label="平均指标达成率"
          value={`${avgRate}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={Math.min(100, avgRate)}
        />
      </MetricBand>

      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 text-xs">
          <span className="font-semibold text-slate-900">陈志远 · 2026 Q4</span>
          <StatusBadge value="进行中" />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => pushToast('评分已保存', 'success')}
            className="oa-btn-ghost h-8 text-xs"
          >
            保存
          </button>
          <button
            type="button"
            onClick={() => {
              const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_kpi') || WORKFLOW_TEMPLATES[0];
              openStartWorkflow(tpl);
            }}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            发起审批
          </button>
        </div>
      </FilterToolbar>

      <DataTableCard>
        <div className="border-b border-[#EDF2F7] px-5 py-3.5">
          <CategoryBar
            height={7}
            segments={computed.rows.map((r, i) => ({
              label: r.type,
              value: Number(r.score.toFixed(1)),
              displayValue: `${r.score.toFixed(1)}分`,
              color: ['#2356D8', '#0F8A5F', '#D97706', '#0E7490'][i % 4],
            }))}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[920px] text-[13px]">
            <thead>
              <tr>
                <th className="pl-5 pr-3 py-2.5">分类</th>
                <th className="px-3 py-2.5">KPI 指标</th>
                <th className="px-3 py-2.5 text-right">权重</th>
                <th className="px-3 py-2.5 text-right">基线</th>
                <th className="px-3 py-2.5 text-right">目标</th>
                <th className="px-3 py-2.5 text-center">封顶</th>
                <th className="px-3 py-2.5 text-right">实际值</th>
                <th className="px-3 py-2.5">达成率</th>
                <th className="pl-3 pr-5 py-2.5 text-right text-slate-800">得分</th>
              </tr>
            </thead>
            <tbody>
              {computed.rows.map((row) => (
                <tr key={row.id} className="oa-row">
                  <td className="whitespace-nowrap pl-5 pr-3 py-3 text-xs">
                    <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                      {row.type}
                    </span>
                  </td>
                  <td className="max-w-[260px] px-3 py-3">
                    <div className="font-semibold text-slate-900">{row.kpi}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{row.desc}</div>
                  </td>
                  <td className="px-3 py-3 text-right text-xs font-medium tabular-nums text-slate-700">{row.weight}%</td>
                  <td className="px-3 py-3 text-right text-xs tabular-nums text-slate-400">
                    {row.baseline}{row.unit}
                  </td>
                  <td className="px-3 py-3 text-right text-xs tabular-nums text-slate-700">
                    {row.target}{row.unit}
                  </td>
                  <td className="px-3 py-3 text-center text-xs text-slate-500">
                    {row.capped ? '是' : '否'}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <input
                      type="number"
                      value={row.actual}
                      onChange={(e) =>
                        setMetrics((prev) =>
                          prev.map((m) => (m.id === row.id ? { ...m, actual: Number(e.target.value) || 0 } : m))
                        )
                      }
                      className="oa-input ml-auto h-7 w-20 py-0 text-right font-semibold tabular-nums"
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <div className="flex items-center gap-2">
                      <ProgressBar
                        value={row.rawRate}
                        showLabel={false}
                        widthClass="w-14"
                        tone={row.rawRate >= 100 ? 'emerald' : row.rawRate >= 85 ? 'brand' : 'amber'}
                      />
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          row.rawRate >= 100 ? 'text-[#0F8A5F]' : 'text-slate-700'
                        }`}
                      >
                        {row.rawRate.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                  <td className="pl-3 pr-5 py-3 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                    {row.score.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} className="pl-5 pr-3 py-3 text-slate-900">
                  综合绩效汇总（{computed.rows.length} 项）
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-900">{totalWeight}%</td>
                <td colSpan={4} className="px-3 py-3 text-right text-slate-400">
                  实时按权重加权计算
                </td>
                <td className="px-3 py-3 tabular-nums text-slate-700">均值 {avgRate}%</td>
                <td className="pl-3 pr-5 py-3 text-right text-sm font-bold tabular-nums text-[#2356D8]">
                  {computed.totalScore.toFixed(1)} 分
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </DataTableCard>
    </PageShell>
  );
};
