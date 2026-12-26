import React, { useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  BarChart3,
  Check,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { CategoryBar } from '@/components/ui/DataVizKit';
import {
  FilterToolbar,
  PageShell,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  getQuarterRatios,
  saveQuarterRatios,
  validateQuarterRatios,
  type QuarterRatioConfig,
} from '@/services/api/analyticsKpi.api';
import { API_MODE, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

const RATIO_PRESETS: { label: string; ratios: QuarterRatioConfig }[] = [
  { label: '前低后高 15/15/30/40', ratios: { q1: 15, q2: 15, q3: 30, q4: 40 } },
  { label: '四季均衡 25/25/25/25', ratios: { q1: 25, q2: 25, q3: 25, q4: 25 } },
  { label: '旺季冲刺 15/20/25/40', ratios: { q1: 15, q2: 20, q3: 25, q4: 40 } },
];

export const TargetRatioPage: React.FC = () => {
  const { user, hasPermission, targetRatios, visibleSalesTargets, updateTargetRatios, pushToast } = useOAStore();
  const canManage = API_MODE !== 'remote' || hasPermission('kpi:manage');
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [draft, setDraft] = useState<QuarterRatioConfig>(targetRatios);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(API_MODE === 'remote');
  const [loadError, setLoadError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [annualTotal, setAnnualTotal] = useState<number | null>(null);

  useEffect(() => {
    if (API_MODE !== 'remote') setDraft(targetRatios);
  }, [targetRatios]);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ac = new AbortController();
    setLoading(true);
    setAnnualTotal(null);
    setLoadError(false);
    getQuarterRatios(targetRatios, ac.signal, String(year)).then((res) => {
      if (ac.signal.aborted) return;
      if (res.source === 'remote') setDraft(res.data);
      else setLoadError(true);
      setLoading(false);
    }).catch(() => {
      if (!ac.signal.aborted) {
        setLoadError(true);
        setLoading(false);
      }
    });
    request<{summary: {totalTargetWan: number}}>('/targets/sales-sandbox?period=YEAR&year=' + year, {signal: ac.signal})
      .then(({data}) => {
        if (!ac.signal.aborted && Number.isFinite(data.summary.totalTargetWan)) setAnnualTotal(data.summary.totalTargetWan);
      }).catch(() => {});
    return () => ac.abort();
  }, [revision, year, user?.id]);

  const annualTargetWan = useMemo(() => {
    if (API_MODE === 'remote') return annualTotal;
    const sum = visibleSalesTargets.reduce(
      (s, t) => s + (t.productTargetWan || 0) + (t.renewTargetWan || 0) + (t.strategicTargetWan || 0),
      0
    );
    return sum;
  }, [visibleSalesTargets, annualTotal]);

  const validation = useMemo(() => validateQuarterRatios(draft), [draft]);

  const handleAutoBalanceQ4 = () => {
    const used = draft.q1 + draft.q2 + draft.q3;
    if (used > 100) {
      pushToast('Q1~Q3 合计已超过 100%，请先调低前三个季度比例', 'warning');
      return;
    }
    setDraft((prev) => ({ ...prev, q4: Number((100 - used).toFixed(1)) }));
  };

  const handleSave = async () => {
    if (!canManage || loading || saving || loadError) return;
    if (!validation.ok) {
      pushToast(validation.message || 'Q1~Q4 季度权重合计必须严格等于 100%', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await saveQuarterRatios(draft, String(year));
      if (year === currentYear) updateTargetRatios(res.data);
      else pushToast('季度权重已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '季度权重保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const option: EChartsOption = useMemo(() => {
    const vals = [draft.q1, draft.q2, draft.q3, draft.q4];
    const gradients = [
      vGradient('#4C7CF3', '#7BA2FA'),
      vGradient('#2356D8', '#4C7CF3'),
      vGradient('#0F8A5F', '#2DB887'),
      vGradient('#0E7490', '#22B8CF'),
    ];

    return {
      tooltip: createRichAxisTooltip({
        unit: '%',
        pointerType: 'shadow',
        valueFormatter: (v) => `${v}%`,
        footerFormatter: (items) => {
          const val = Number(items[0]?.value ?? 0);
          if (annualTargetWan === null) return '';
          const amt = annualTargetWan * val / 100;
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">对应年度拆解 (${annualTargetWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万)</span>
            <span style="font-weight:700;color:#2356D8;font-variant-numeric:tabular-nums;">¥${amt.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万</span>
          </div>`;
        },
      }),
      grid: { left: 8, right: 16, top: 28, bottom: 16, containLabel: true },
      xAxis: {
        type: 'category',
        data: ['Q1', 'Q2', 'Q3', 'Q4'],
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: OA_CHART_COLORS.ink, fontSize: 12, fontWeight: 600 },
      },
      yAxis: {
        type: 'value',
        max: Math.max(60, Math.ceil(Math.max(...vals, 25) / 10) * 10 + 10),
        axisLabel: { formatter: '{value}%', color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        {
          name: '季度占比',
          type: 'bar',
          barMaxWidth: 46,
          showBackground: true,
          backgroundStyle: { color: '#F1F5F9', borderRadius: [8, 8, 0, 0] },
          data: vals.map((v, i) => ({
            value: v,
            itemStyle: { color: gradients[i], borderRadius: [8, 8, 0, 0] },
          })),
          label: {
            show: true,
            position: 'top',
            distance: 6,
            formatter: '{c}%',
            fontWeight: 700,
            color: OA_CHART_COLORS.ink,
            fontSize: 12.5,
          },
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            label: {
              position: 'insideStartTop',
              distance: [8, 4],
              formatter: '均衡线 25%',
              color: '#1D46B8',
              backgroundColor: '#EEF3FF',
              borderColor: '#C7D8FE',
              borderWidth: 1,
              borderRadius: 99,
              padding: [2, 7],
              fontSize: 10.5,
              fontWeight: 600,
            },
            lineStyle: { color: '#94A3B8', type: 'dashed', width: 1.2 },
            data: [{ yAxis: 25 }],
          },
        },
      ],
    };
  }, [annualTargetWan, draft]);

  if (loading || loadError) {
    return <PageShell>
      <div className="flex items-center justify-center gap-3 py-12 text-sm text-slate-600" role="status">
        {loading ? '正在读取季度权重' : '季度权重加载失败'}
        {loadError && <button className="oa-btn-ghost" onClick={() => setRevision(v => v + 1)}>重新加载</button>}
      </div>
    </PageShell>;
  }

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {API_MODE === 'remote' && (
            <select aria-label="目标年度" className="oa-input h-8 w-auto py-1 text-xs" disabled={saving}
              value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {[currentYear + 1, currentYear, currentYear - 1].map(y => <option key={y} value={y}>{y} 年</option>)}
            </select>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ring-inset ${
              validation.ok
                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                : 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
            }`}
          >
            {validation.ok ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" />
            )}
            季度权重合计 {validation.sum}%
            {!validation.ok &&
              ` · ${validation.diff > 0 ? `还差 ${validation.diff}%` : `超出 ${Math.abs(validation.diff)}%`}`}
          </span>

          <div className="hidden items-center gap-1.5 md:flex">
            {RATIO_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={!canManage || saving}
                onClick={() => setDraft(preset.ratios)}
                className="rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-[#9BB8FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!validation.ok && (
            <button
              type="button"
              onClick={handleAutoBalanceQ4}
              className="oa-btn-ghost h-8 px-3 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              自动补齐 Q4
            </button>
          )}
          <button
            type="button"
            disabled={!canManage || !validation.ok || saving}
            onClick={handleSave}
            title={!validation.ok ? validation.message || '四个季度权重合计须为 100%' : undefined}
            className="oa-btn-brand h-8 px-4 text-xs disabled:cursor-not-allowed disabled:opacity-45"
          >
            {saving ? '保存中...' : '保存配置'}
          </button>
        </div>
      </FilterToolbar>

      <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-12 lg:p-6">
        <SurfaceCard
          title="Q1~Q4 季度权重分配"
          badge={annualTargetWan === null ? '目标暂不可用' : `基准 ¥${annualTargetWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万`}
          icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          tone="brand"
          className="lg:col-span-5"
        >
          {!validation.ok && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-[#BE123C]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{validation.message}，调整至 100% 后方可保存。</span>
            </div>
          )}
          <CategoryBar
            className="mb-4"
            height={8}
            unit="%"
            segments={[
              { label: 'Q1', value: draft.q1, displayValue: `${draft.q1}%`, color: '#5B87F6' },
              { label: 'Q2', value: draft.q2, displayValue: `${draft.q2}%`, color: '#2356D8' },
              { label: 'Q3', value: draft.q3, displayValue: `${draft.q3}%`, color: '#0F8A5F' },
              { label: 'Q4', value: draft.q4, displayValue: `${draft.q4}%`, color: '#0E7490' },
            ]}
          />
          <div className="divide-y divide-[#EDF2F7]">
            {(
              [
                ['q1', 'Q1 第一季度'],
                ['q2', 'Q2 第二季度'],
                ['q3', 'Q3 第三季度'],
                ['q4', 'Q4 第四季度'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="py-3.5 first:pt-1 last:pb-0">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">{label}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="mr-1 text-[11px] tabular-nums text-slate-400">
                      {annualTargetWan === null ? '—' : '¥' + (annualTargetWan * draft[key] / 100).toLocaleString('zh-CN', { maximumFractionDigits: 6 }) + '万'}
                    </span>
                    <input
                      type="number"
                      disabled={!canManage || saving}
                      min={0}
                      max={100}
                      value={draft[key]}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          [key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        }))
                      }
                      className="oa-input h-7 w-16 py-0 text-right font-semibold tabular-nums"
                    />
                    <span className="text-slate-400">%</span>
                  </div>
                </div>
                <input
                  type="range"
                  disabled={!canManage || saving}
                  min={0}
                  max={100}
                  value={draft[key]}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, [key]: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="mt-2 w-full accent-[#2356D8]"
                />
              </div>
            ))}
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="季度权重分布"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
          tone="emerald"
          className="lg:col-span-7"
        >
          <EChart option={option} height={328} />
        </SurfaceCard>
      </div>
    </PageShell>
  );
};
