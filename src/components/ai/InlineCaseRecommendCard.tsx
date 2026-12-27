import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, Check, ChevronDown, Copy, Sparkles } from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import { recommendCases, type RecommendedWinCase } from '@/services/api/salesUpgrade.api';
import type { EquipmentLineItem } from '@/types/oa';

export interface InlineCaseRecommendCardProps {
  projectId: string;
  brand: string;
  industry?: string;
  projectName?: string;
  onApplyBom?: (items: EquipmentLineItem[], caseTitle: string) => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const InlineCaseRecommendCard: React.FC<InlineCaseRecommendCardProps> = ({
  projectId,
  brand,
  industry,
  projectName,
  onApplyBom,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [cases, setCases] = useState<RecommendedWinCase[]>([]);
  const [loading, setLoading] = useState(false);
  const [previewCaseId, setPreviewCaseId] = useState<string | null>(null);
  const [appliedCaseId, setAppliedCaseId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void recommendCases({ projectId, brand, industry, query: projectName, limit: 3 }, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setCases(list);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, brand, industry, projectName]);

  const handleApply = (item: RecommendedWinCase) => {
    if (!onApplyBom || item.referenceItems.length === 0) return;
    const cloned = item.referenceItems.map((row, idx) => ({ ...row, id: `case-bom-${Date.now()}-${idx}` }));
    onApplyBom(cloned, item.title);
    setAppliedCaseId(item.id);
    window.setTimeout(() => setAppliedCaseId(null), 1800);
  };

  return (
    <div className="overflow-hidden border-t border-[#EDF2F7] tabular-nums">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition hover:bg-[#F8FAFC] focus-visible:bg-[#EEF3FF]/40 focus-visible:outline-none"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-3.5 w-1 shrink-0 rounded-full bg-[#4338CA]" />
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#4338CA]" />
          <span className="truncate text-[13px] font-bold text-slate-900">同类赢单参考</span>
          {loading ? (
            <span className="oa-skeleton h-4 w-12 rounded-full" />
          ) : cases.length > 0 ? (
            <span className="shrink-0 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
              Top {cases.length}
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-400">
              暂无匹配
            </span>
          )}
          {!expanded && !loading && cases[0] && (
            <span className="hidden truncate text-[11.5px] text-slate-500 sm:inline">{cases[0].title}</span>
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
            expanded ? 'rotate-180 text-[#2356D8]' : ''
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden border-t border-[#EDF2F7]"
          >
            {loading ? (
              <div className="divide-y divide-[#EDF2F7] px-4" aria-busy="true">
                {[0, 1].map((idx) => (
                  <div key={idx} className="space-y-2 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="oa-skeleton h-4 w-2/5 rounded" />
                      <span className="oa-skeleton h-4 w-16 rounded" />
                    </div>
                    <span className="oa-skeleton block h-3.5 w-4/5 rounded" />
                    <div className="flex items-center gap-2">
                      <span className="oa-skeleton h-5 w-20 rounded-md" />
                      <span className="oa-skeleton h-5 w-24 rounded-md" />
                    </div>
                  </div>
                ))}
              </div>
            ) : cases.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-400">
                暂无同行业同品牌历史赢单记录
              </div>
            ) : (
              <div className="divide-y divide-[#EDF2F7]">
                {cases.map((c) => {
                  const isPreviewing = previewCaseId === c.id;
                  const isApplied = appliedCaseId === c.id;
                  const refTotal = c.referenceItems.reduce((sum, it) => sum + it.qty * it.unitPrice, 0);
                  return (
                    <div key={c.id} className="space-y-2 px-4 py-3 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <VendorLogo brand={c.brand} size="xs" showName />
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600">
                              {c.industry}
                            </span>
                            {c.signedQuarter && (
                              <span className="text-[10.5px] tabular-nums text-slate-400">
                                {c.signedQuarter}
                              </span>
                            )}
                            <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#4338CA]">
                              匹配 {c.similarityPct}%
                            </span>
                          </div>
                          <div className="mt-1 font-semibold text-slate-900">{c.title}</div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-bold text-slate-900">¥{c.amountWan.toFixed(1)}万</div>
                          {c.marginPct !== undefined && (
                            <div className="text-[10.5px] font-medium text-[#0F8A5F]">
                              毛利 {c.marginPct.toFixed(1)}%
                            </div>
                          )}
                        </div>
                      </div>

                      <p className="text-[11.5px] leading-relaxed text-slate-600">{c.summary}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {c.winKeyPoints.slice(0, 3).map((pt) => (
                            <span
                              key={pt}
                              className="rounded-md bg-[#F7F9FC] px-2 py-0.5 text-[10.5px] text-slate-600 ring-1 ring-[#E2E8F0]"
                            >
                              {pt}
                            </span>
                          ))}
                        </div>
                        {c.referenceItems.length > 0 && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewCaseId(isPreviewing ? null : c.id)}
                              className="oa-btn-ghost h-7 px-2 text-[11px] active:scale-[0.98]"
                            >
                              <BookOpen className="h-3 w-3 text-[#2356D8]" />
                              参考清单（{c.referenceItems.length}）
                            </button>
                            {onApplyBom && (
                              <button
                                type="button"
                                onClick={() => handleApply(c)}
                                className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
                                  isApplied
                                    ? 'bg-[#0F8A5F] text-white'
                                    : 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE] hover:bg-[#2356D8] hover:text-white'
                                }`}
                              >
                                {isApplied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                {isApplied ? '已套用' : '套用 BOM'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <AnimatePresence initial={false}>
                        {isPreviewing && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.18, ease: EASE_OUT }}
                            className="overflow-hidden pt-1"
                          >
                            <div className="overflow-x-auto border-t border-[#EDF2F7] pt-2">
                              <table className="oa-table min-w-[440px] w-full text-[11px]">
                                <thead>
                                  <tr>
                                    <th className="px-2 py-1.5">产品与型号</th>
                                    <th className="px-2 py-1.5 text-right">数量</th>
                                    <th className="px-2 py-1.5 text-right">参考单价</th>
                                    <th className="px-2 py-1.5 text-right">参考小计</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {c.referenceItems.map((it) => (
                                    <tr key={it.id} className="oa-row">
                                      <td className="px-2 py-1.5">
                                        <span className="font-medium text-slate-800">{it.productName}</span>
                                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                          {it.model}
                                        </span>
                                      </td>
                                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-600">
                                        {it.qty} {it.unit}
                                      </td>
                                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-700">
                                        ¥{it.unitPrice.toLocaleString('zh-CN')}
                                      </td>
                                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900">
                                        ¥{(it.qty * it.unitPrice).toLocaleString('zh-CN')}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot>
                                  <tr className="bg-[#FAFBFD]">
                                    <td colSpan={3} className="px-2 py-1.5 text-right text-[10.5px] font-medium text-slate-500">
                                      参考配置合计
                                    </td>
                                    <td className="whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums text-[#2356D8]">
                                      ¥{refTotal.toLocaleString('zh-CN')}
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export interface WinCaseIngestCheckboxProps {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export const WinCaseIngestCheckbox: React.FC<WinCaseIngestCheckboxProps> = ({
  checked,
  disabled,
  onChange,
}) => (
  <label
    className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-xs transition active:scale-[0.99] ${
      checked
        ? 'bg-[#EEF3FF]/70 text-[#1D46B8] ring-1 ring-[#C7D8FE]'
        : 'bg-[#F7F9FC] text-slate-700 ring-1 ring-[#E2E8F0] hover:ring-[#C7D8FE]'
    }`}
  >
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8] focus:ring-[#2356D8]"
    />
    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#4338CA]" />
    <span className="font-medium text-slate-800">脱敏沉淀至实战经验库</span>
  </label>
);
