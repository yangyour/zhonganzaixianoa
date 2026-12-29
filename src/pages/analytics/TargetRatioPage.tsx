import React, { useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Minus,
  Plus,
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
import { useViewport } from '@/hooks/useViewport';
import {
  getQuarterRatios,
  saveQuarterRatios,
  validateQuarterRatios,
  type QuarterRatioConfig,
} from '@/services/api/analyticsKpi.api';
import { API_MODE, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

const RATIO_PRESETS: { label: string; shortLabel: string; ratios: QuarterRatioConfig }[] = [
  { label: '前低后高 15/15/30/40', shortLabel: '前低后高', ratios: { q1: 15, q2: 15, q3: 30, q4: 40 } },
  { label: '四季均衡 25/25/25/25', shortLabel: '四季均衡', ratios: { q1: 25, q2: 25, q3: 25, q4: 25 } },
  { label: '旺季冲刺 15/20/25/40', shortLabel: '旺季冲刺', ratios: { q1: 15, q2: 20, q3: 25, q4: 40 } },
];

export const TargetRatioPage: React.FC = () => {
  const { user, hasPermission, targetRatios, visibleSalesTargets, updateTargetRatios, pushToast } = useOAStore();
  const canManage = API_MODE !== 'remote' || hasPermission('kpi:manage');
  const { isMobile } = useViewport();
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
          barMaxWidth: isMobile ? 34 : 46,
          showBackground: true,
          backgroundStyle: { color: '#F1F5F9', borderRadius: [8, 8, 0, 0] },
          emphasis: {
            focus: 'self',
            itemStyle: { shadowBlur: 14, shadowColor: 'rgba(35,86,216,0.28)' },
          },
          blur: { itemStyle: { opacity: 0.35 } },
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
  }, [annualTargetWan, draft, isMobile]);

  if (loading || loadError) {
    return <PageShell>
      <div className="flex items-center justify-center gap-3 py-12 text-sm text-slate-600" role="status">
        {loading ? '正在读取季度权重' : '季度权重加载失败'}
        {loadError && <button className="oa-btn-ghost" onClick={() => setRevision(v => v + 1)}>重新加载</button>}
      </div>
    </PageShell>;
  }

  const QUARTER_META = [
    { key: 'q1' as const, short: 'Q1', label: '第一季度', color: '#5B87F6' },
    { key: 'q2' as const, short: 'Q2', label: '第二季度', color: '#2356D8' },
    { key: 'q3' as const, short: 'Q3', label: '第三季度', color: '#0F8A5F' },
    { key: 'q4' as const, short: 'Q4', label: '第四季度', color: '#0E7490' },
  ];

  const adjustQuarter = (key: keyof QuarterRatioConfig, delta: number) => {
    setDraft((prev) => ({
      ...prev,
      [key]: Math.max(0, Math.min(100, Math.round((prev[key] + delta) * 10) / 10)),
    }));
  };

  return (
    <PageShell>
      <FilterToolbar className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 md:justify-start">
          <div className="flex min-w-0 items-center gap-2">
            {API_MODE === 'remote' && (
              <select aria-label="目标年度" className="oa-input h-8 w-auto shrink-0 py-1 text-xs" disabled={saving}
                value={year} onChange={(e) => setYear(Number(e.target.value))}>
                {[currentYear + 1, currentYear, currentYear - 1].map(y => <option key={y} value={y}>{y} 年</option>)}
              </select>
            )}
            <span
              role="status"
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ring-inset ${
                validation.ok
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                  : 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
              }`}
            >
              {validation.ok ? (
                <Check className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                合计 {validation.sum}%
                {!validation.ok && validation.diff !== 0 &&
                  ` · ${validation.diff > 0 ? `差 ${validation.diff}%` : `超 ${Math.abs(validation.diff)}%`}`}
              </span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 md:hidden">
            {!validation.ok && (
              <button
                type="button"
                disabled={!canManage || saving}
              onClick={handleAutoBalanceQ4}
                className="oa-btn-ghost h-9 px-2.5 text-xs"
              >
                <Sparkles className="h-3.5 w-3.5" />
                补齐 Q4
              </button>
            )}
            <button
              type="button"
              disabled={!canManage || !validation.ok || saving}
              onClick={handleSave}
              className="oa-btn-brand h-9 px-3.5 text-xs disabled:cursor-not-allowed disabled:opacity-45"
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {RATIO_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={!canManage || saving}
              aria-pressed={QUARTER_META.every(({ key }) => draft[key] === preset.ratios[key])}
              title={preset.label}
              onClick={() => setDraft(preset.ratios)}
              className="min-h-[32px] shrink-0 whitespace-nowrap rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-slate-600 transition aria-pressed:border-[#C7D8FE] aria-pressed:bg-[#EEF3FF] aria-pressed:text-[#1B44B0] hover:border-[#9BB8FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8] md:min-h-0"
            >
              <span className="sm:hidden">{preset.shortLabel}</span>
              <span className="hidden sm:inline">{preset.label}</span>
            </button>
          ))}
        </div>

        <div className="hidden items-center gap-2 md:flex">
          {!validation.ok && (
            <button
              type="button"
              disabled={!canManage || saving}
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

      <div className="grid grid-cols-1 gap-4 p-3 sm:p-4 lg:grid-cols-12 lg:p-6">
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
              <span role="alert">{validation.message}</span>
            </div>
          )}
          <CategoryBar
            className="mb-4"
            height={8}
            unit="%"
            segments={QUARTER_META.map((q) => ({
              label: q.short,
              value: draft[q.key],
              displayValue: `${draft[q.key]}%`,
              color: q.color,
            }))}
          />

          {/* 2×2 季度数字宫格 + 触控友好步进器与滑块（单层细分割线，零卡片套卡片） */}
          <div className="-mx-3.5 -mb-3.5 border-t border-[#EDF2F7] sm:-mx-5 sm:-mb-5">
            <div className="-ml-px -mt-px grid grid-cols-1 min-[400px]:grid-cols-2">
              {QUARTER_META.map((q) => {
                const amt = annualTargetWan === null ? null : (annualTargetWan * draft[q.key]) / 100;
                return (
                  <div
                    key={q.key}
                    className="flex flex-col justify-between border-l border-t border-[#EDF2F7] bg-white px-3.5 py-3.5 sm:px-4 sm:py-4"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: q.color }}
                        />
                        <span>{q.short}</span>
                        <span className="hidden text-[11px] font-normal text-slate-400 sm:inline">
                          {q.label}
                        </span>
                      </span>
                      <span className="text-base font-bold leading-none tabular-nums text-[#1D46B8] sm:text-[17px]">
                        {draft[q.key]}%
                      </span>
                    </div>

                    <div className="mt-1 truncate text-[11px] tabular-nums text-slate-400">
                      {amt === null
                        ? '—'
                        : `¥${amt.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}万`}
                    </div>

                    <div className="mt-2.5 flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`降低 ${q.short} 权重`}
                        disabled={!canManage || saving || draft[q.key] <= 0}
                        onClick={() => adjustQuarter(q.key, -5)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] text-slate-600 transition hover:border-[#9BB8FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8] active:scale-95 disabled:opacity-40 sm:h-8 sm:w-8"
                      >
                        <Minus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      </button>
                      <input
                        type="number"
                        aria-label={`${q.short} 权重百分比`}
                        disabled={!canManage || saving}
                        min={0}
                        max={100}
                        value={draft[q.key]}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            [q.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          }))
                        }
                        className="oa-input h-7 min-w-0 flex-1 px-0.5 py-0 text-center text-xs font-bold tabular-nums sm:h-8 sm:px-1"
                      />
                      <button
                        type="button"
                        aria-label={`提高 ${q.short} 权重`}
                        disabled={!canManage || saving || draft[q.key] >= 100}
                        onClick={() => adjustQuarter(q.key, 5)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] text-slate-600 transition hover:border-[#9BB8FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8] active:scale-95 disabled:opacity-40 sm:h-8 sm:w-8"
                      >
                        <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      </button>
                    </div>

                    <input
                      type="range"
                      aria-label={`${q.short} 权重滑块`}
                      aria-valuetext={`${draft[q.key]}%`}
                      disabled={!canManage || saving}
                      min={0}
                      max={100}
                      value={draft[q.key]}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          [q.key]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="mt-2 h-5 w-full cursor-pointer accent-[#2356D8]"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="季度权重分布"
          icon={<BarChart3 className="h-3.5 w-3.5" />}
          tone="emerald"
          className="lg:col-span-7"
        >
          <EChart option={option} height={isMobile ? 240 : 328} dotGrid />
        </SurfaceCard>
      </div>
    </PageShell>
  );
};
