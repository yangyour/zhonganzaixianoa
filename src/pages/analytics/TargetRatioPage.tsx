import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { BarChart3, Check, SlidersHorizontal } from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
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

const ANNUAL_TARGET_WAN = 6200;

export const TargetRatioPage: React.FC = () => {
  const { targetRatios, updateTargetRatios, pushToast } = useOAStore();
  const [draft, setDraft] = useState(targetRatios);

  const sum = draft.q1 + draft.q2 + draft.q3 + draft.q4;
  const isValid = Math.abs(sum - 100) < 0.01;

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
          const amt = Math.round((ANNUAL_TARGET_WAN * val) / 100);
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">对应年度拆解 (6,200万)</span>
            <span style="font-weight:700;color:#2356D8;font-variant-numeric:tabular-nums;">¥${amt.toLocaleString('zh-CN')}万</span>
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
        max: 60,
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
              position: 'insideEndTop',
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
  }, [draft]);

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ring-inset ${
            isValid
              ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
              : 'bg-rose-50 text-[#BE123C] ring-rose-200/80'
          }`}
        >
          {isValid && <Check className="h-3.5 w-3.5" />}
          季度权重合计 {sum}%{isValid ? '' : '（需等于 100%）'}
        </span>
        <button
          type="button"
          onClick={() => {
            if (!isValid) {
              pushToast(`四个季度权重合计需为 100%（当前 ${sum}%）`, 'warning');
              return;
            }
            updateTargetRatios(draft);
          }}
          className="oa-btn-brand h-8 px-4 text-xs"
        >
          保存配置
        </button>
      </FilterToolbar>

      <div className="grid grid-cols-1 gap-4 p-6 lg:grid-cols-12">
        <SurfaceCard title="季度权重滑块" icon={<SlidersHorizontal className="h-3.5 w-3.5" />} tone="brand" className="lg:col-span-5">
          <CategoryBar
            className="mb-4"
            height={8}
            unit="%"
            segments={[
              { label: 'Q1', value: draft.q1, color: '#5B87F6' },
              { label: 'Q2', value: draft.q2, color: '#2356D8' },
              { label: 'Q3', value: draft.q3, color: '#0F8A5F' },
              { label: 'Q4', value: draft.q4, color: '#0E7490' },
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
                      ¥{Math.round((ANNUAL_TARGET_WAN * draft[key]) / 100).toLocaleString('zh-CN')}万
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={draft[key]}
                      onChange={(e) => setDraft((prev) => ({ ...prev, [key]: Number(e.target.value) || 0 }))}
                      className="oa-input h-7 w-16 py-0 text-right font-semibold tabular-nums"
                    />
                    <span className="text-slate-400">%</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={draft[key]}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [key]: Number(e.target.value) || 0 }))}
                  className="mt-2 w-full accent-[#2356D8]"
                />
              </div>
            ))}
          </div>
        </SurfaceCard>

        <SurfaceCard title="季度权重分布" icon={<BarChart3 className="h-3.5 w-3.5" />} tone="emerald" className="lg:col-span-7">
          <EChart option={option} height={328} />
        </SurfaceCard>
      </div>
    </PageShell>
  );
};
